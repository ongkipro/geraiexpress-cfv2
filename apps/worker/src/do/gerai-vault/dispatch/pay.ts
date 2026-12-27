// Paying held orders at Mengantar (`provider_unpaid_hold`, spec 09 §3): one `pay-unpaid` per batch, journaled, and the
// recovery after a finance sync. A batch with an unresolved attempt is only read back, never paid again (ADR-0004).
import { publicClient } from "../../../mengantar/factory"
import { CAP_REACHED, reserveApiSpend, spendAmount, type ApiSpend } from "../api-spend"
import type { Courier, OrderItem } from "@gx/mengantar-sdk"
import { latestQuote, outcomeOf, recordOutcome, type OrderOutcome } from "./index"
import { acceptBatchPay, halfPaidBatch, PAY_FAILED_COPY, payAttempt, payRead, payVerdict, unresolvedBatchPay, UNKNOWN_COPY, waitingForResi, type PayRead } from "./cause"
import { readShipment, type ShipmentRow } from "../status"
import type { VaultHost } from "../core/host"
import { accessRefusal, keyRefusal } from "../core/refusals"
import { codOf, fencePaidBatch, recordRefused, stillHeld } from "./read-back"
import type { IssueResult } from "../types"
import { withCause } from "./actions"

/** `provider_unpaid_hold` → `POST /order/pay-unpaid` (shared primitive, journaled) → read back the AWB. */
export async function payUnpaid(host: VaultHost, tenantId: string, slug: string, actorId: string, now: number, apiSpend: ApiSpend | null): Promise<IssueResult> {
  return withCause(host, slug, await payGuarded(host, tenantId, slug, actorId, now, apiSpend))
}

async function payGuarded(host: VaultHost, tenantId: string, slug: string, actorId: string, now: number, apiSpend: ApiSpend | null): Promise<IssueResult> {
  const sql = host.storage.sql
  const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; mengantar_batch_object_id: string | null; mengantar_order_code: string | null }) | null
  if (!s) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
  if (s.dispatch_state !== "provider_unpaid_hold" || !s.mengantar_batch_object_id) return { ok: false, error: { status: 409, code: "NOT_UNPAID_HOLD", message: "Kiriman ini tidak menunggu saldo." } }
  // Mengantar does not charge a COD order at creation: there is nothing to pay, only a result to read back.
  if (((s as unknown as { cod_fee_mode: string | null }).cod_fee_mode ?? "none") !== "none") return { ok: false, error: { status: 409, code: "COD_NOT_PAYABLE", message: `Kiriman COD tidak memakai saldo Mengantar. ${UNKNOWN_COPY}` } }
  // One call per batch at a time, and after an unknown outcome the order is read back first instead of paying again
  // (ADR-0004). Each call also carries its journal key as Mengantar's `idempotencyKey` (v2.1.0), so a request
  // Mengantar is still running is refused instead of paying the batch a second time.
  const busy = host.takeTurn("pay", s.mengantar_batch_object_id)
  if (busy) return { ok: false, error: busy }
  try {
    // After an unresolved attempt the batch is only read back, which a restricted seller's key may still do.
    const key = await host.keyForDispatch(tenantId, unresolvedBatchPay(sql, s.mengantar_batch_object_id))
    if (!key.ok) return { ok: false, error: keyRefusal(key.refused) }
    // Any unresolved attempt for ANY INV of this batch (pay-unpaid settles the whole batch) → read back, never pay.
    const unresolved = unresolvedBatchPay(sql, s.mengantar_batch_object_id)
    // At most 50 characters (Mengantar's key limit): `gx-pay-` + a UUID.
    const idem = `gx-pay-${crypto.randomUUID()}`
    // The key Mengantar remembers (24 h from its first use): after an attempt whose answer never arrived and that was
    // later closed as unpaid (by a read-back, manual or `recoverUnpaid`), the next payment sends that same key again, so
    // Mengantar replays its answer or refuses while it still runs, instead of running a second payment. A key Mengantar
    // answered for certain (a 4xx it decided, a replay, `UNRESOLVED`) is retired: the next payment uses a new one.
    const providerKey = unresolved
      ? idem
      : (sql
          .exec<{ k: string }>(
            `SELECT j.idempotency_key AS k FROM dispatch_journal j WHERE j.op = 'pay_unpaid' AND j.state = 'failed'
               AND json_extract(j.request_json, '$.providerKey') = j.idempotency_key AND j.created_at > ?2
               AND (json_extract(j.request_json, '$.batch_id') = ?1 OR j.slug IN (SELECT slug FROM shipments WHERE mengantar_batch_object_id = ?1))
               AND NOT EXISTS (SELECT 1 FROM dispatch_journal x WHERE x.op = 'pay_unpaid' AND json_extract(x.request_json, '$.providerKey') = j.idempotency_key AND json_extract(x.request_json, '$.retired') = 1)
             ORDER BY j.created_at DESC LIMIT 1`,
            s.mengantar_batch_object_id,
            now - 23 * 3_600_000,
          )
          .toArray()[0]?.k ?? idem)
    // An API key pays the whole held batch: every held INV of it counts once against its daily cap.
    const capped = host.storage.transactionSync((): "cap" | "reserved" | "already" | "moved" | "KEY_ROTATING" | "KEY_REJECTED" | null => {
      // The key lookup yields: pay only what still waits, with the key that is still the current one.
      if (!stillHeld(host, slug)) return "moved"
      if (!host.keyVersionCurrent(key.version)) return "KEY_ROTATING"
      if (!unresolved && host.restricted()) return "KEY_REJECTED"
      let r: "cap" | "reserved" | "already" | null = null
      if (apiSpend) {
        const held = sql.exec<{ slug: string }>("SELECT slug FROM shipments WHERE mengantar_batch_object_id = ? AND dispatch_state = 'provider_unpaid_hold'", s.mengantar_batch_object_id).toArray()
        r = reserveApiSpend(sql, apiSpend, held.map((h) => ({ slug: h.slug, amount: spendAmount(latestQuote(sql, h.slug)) })), now)
        if (r === "cap") return r
      }
      // A read-back of a batch whose run failed midway says so from its first row: a crash after this line must not
      // leave an attempt that looks like a whole payment.
      sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES (?, ?, 'pay_unpaid', 'in_flight', ?, ?, ?)", idem, slug, JSON.stringify({ batch_id: s.mengantar_batch_object_id, readBackOnly: unresolved, providerKey: unresolved ? null : providerKey, ...(halfPaidBatch(sql, s.mengantar_batch_object_id) ? { partial: 1 } : {}) }), now, now)
      return r
    })
    if (capped === "cap") return { ok: false, error: CAP_REACHED }
    if (capped === "moved") return { ok: false, error: { status: 409, code: "NOT_UNPAID_HOLD", message: "Kiriman ini tidak menunggu saldo." } }
    if (capped === "KEY_ROTATING" || capped === "KEY_REJECTED") return { ok: false, error: keyRefusal(capped) }
    return await payUnpaidFenced(host, tenantId, slug, actorId, s, publicClient(host.env, key.key, tenantId), idem, unresolved, providerKey)
  } finally {
    host.dispatching.delete(`pay:${s.mengantar_batch_object_id}`)
  }
}

async function payUnpaidFenced(
  host: VaultHost,
  tenantId: string,
  slug: string,
  actorId: string,
  s: ShipmentRow & { dispatch_state: string; mengantar_batch_object_id: string | null; mengantar_order_code: string | null },
  client: ReturnType<typeof publicClient>,
  idem: string,
  unresolved: boolean,
  providerKey: string = idem,
): Promise<IssueResult> {
  const sql = host.storage.sql
  let payError: string | null = unresolved ? "previous attempt unresolved" : null
  let accepted = false
  let partial = false
  try {
    if (!unresolved) {
      await client.payUnpaid(s.courier_code as Courier, s.mengantar_batch_object_id!, providerKey)
      accepted = true
    }
  } catch (err) {
    const e = err as { ambiguous?: boolean; code?: string | null; message?: string; status?: number | null; idempotentReplayed?: boolean }
    // Only a 4xx answer proves nothing was paid — except "no unpaid orders in this batch" (lion, anteraja, pos, spx),
    // which says the batch is already paid: the read-back below records it. Read by `code` (docs "Pay unpaid", error
    // responses); the message counts only on an answer without a code. Another code, or a 5xx, with the same words
    // is not that answer: taken as paid, a batch still unpaid would wait for a resi that never comes.
    const answered4xx = !e.ambiguous && typeof e.status === "number" && e.status >= 400 && e.status < 500
    const nothingToPay = answered4xx && (e.code === "NO_UNPAID_ORDERS" || (!e.code && /no unpaid orders/i.test(e.message ?? "")))
    // The same key still running, or a first run that never finished (it may have paid part of the batch): unknown.
    const unknownRun = e.code === "IDEMPOTENCY_REQUEST_IN_PROGRESS" || e.code === "IDEMPOTENCY_REQUEST_UNRESOLVED"
    // The run ended with an error, but orders paid before it keep their AWB: the read-back below tells which.
    partial = e.status === 400 && (e.code === "PAY_UNPAID_FAILED" || (!e.code && /^error on payunpaid/i.test(e.message ?? "")))
    // Mengantar answered this key for certain (an unresolved key is never run again; a decided 4xx, e.g. a low balance,
    // would be replayed to every retry): retire it. 401/403/408/429 are refused before the key is looked at.
    const decided = e.code === "IDEMPOTENCY_REQUEST_UNRESOLVED" || e.idempotentReplayed === true || (!e.ambiguous && !unknownRun && typeof e.status === "number" && e.status >= 400 && e.status < 500 && ![401, 403, 408, 429].includes(e.status))
    if (decided) sql.exec("UPDATE dispatch_journal SET request_json = json_set(request_json, '$.retired', 1) WHERE idempotency_key = ?", idem)
    if (partial) sql.exec("UPDATE dispatch_journal SET request_json = json_set(request_json, '$.partial', 1) WHERE idempotency_key = ?", idem)
    if (!nothingToPay && !unknownRun && !partial && !e.ambiguous && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
      host.storage.transactionSync(() => sql.exec("UPDATE dispatch_journal SET state = 'failed', request_json = json_set(request_json, '$.refused', 1), error = ?, updated_at = ? WHERE idempotency_key = ?", `${e.code}: ${e.message}`.slice(0, 300), Date.now(), idem))
      // Live Mengantar production returns HTTP 400 `{"success":false,"message":"balance is not enough"}` with no `code` (TASK-604).
      const access = accessRefusal(err)
      if (access) return { ok: false, error: { status: 409, ...access } }
      // `INSUFFICIENT_BALANCE` also came back for a batch with nothing unpaid (sandbox, 2026-12-27; the docs promise
      // a 200 with `data: 0`): it stays a low balance, never "nothing to pay" (spec 09 §5.4).
      const lowBal = e.code === "INSUFFICIENT_BALANCE" || (!e.code && /balance.*not.*enough|insufficient.*balance|saldo.*tidak.*cukup/i.test(e.message ?? ""))
      if (lowBal) await host.shortBalance(tenantId, slug)
      return {
        ok: false,
        error: {
          status: 402,
          code: lowBal ? "INSUFFICIENT_BALANCE" : (e.code ?? "PAY_UNPAID_FAILED"),
          message: lowBal ? "Saldo Mengantar belum cukup. Isi saldo dulu, lalu coba lagi." : PAY_FAILED_COPY,
        },
      }
    }
    // "No unpaid orders" means Mengantar holds the batch as paid: an accepted payment, never paid again.
    if (nothingToPay) accepted = true
    else payError = e.code ?? "ambiguous"
  }
  // Whatever happened, the truth is the order itself: read it back.
  let item: OrderItem | null = null
  try {
    item = await client.getOrder({ orderId: String(s.mengantar_order_code) })
  } catch {
    item = null
  }
  // `pay-unpaid` settles the whole batch: read back the other INVs of the same batch too (no repeat pay later).
  const siblings = sql.exec<{ slug: string; mengantar_order_code: string | null }>("SELECT slug, mengantar_order_code FROM shipments WHERE mengantar_batch_object_id = ? AND slug != ? AND dispatch_state = 'provider_unpaid_hold'", s.mengantar_batch_object_id, slug).toArray()
  const siblingItems: Array<{ slug: string; item: OrderItem }> = []
  const siblingRefused: Array<{ slug: string; outcome: Extract<OrderOutcome, { kind: "rejected" }> }> = []
  const own = item ? outcomeOf(item, s.mengantar_batch_object_id, item.batch ?? null, false) : null
  const reads: PayRead[] = own?.kind === "rejected" ? [] : [payRead(item)]
  // This run or an earlier open one stopped midway; this attempt may outlive the earlier one, so it says so too.
  if (halfPaidBatch(sql, s.mengantar_batch_object_id)) sql.exec("UPDATE dispatch_journal SET request_json = json_set(request_json, '$.partial', 1) WHERE idempotency_key = ?", idem)
  // An answer lost just now proves nothing yet: the payment may still run. Only a later read-back, or Mengantar's own
  // word that the run failed, lets the rest of the batch be read as unpaid.
  const conclusive = unresolved || partial
  for (const sib of siblings) {
    const it = (item?.cnote_no || conclusive) && sib.mengantar_order_code ? await client.getOrder({ orderId: sib.mengantar_order_code }).catch(() => null) : null
    const cod = codOf(sql, sib.slug)
    const o = it ? outcomeOf(it, s.mengantar_batch_object_id, it.batch ?? null, cod) : null
    if (it?.cnote_no) siblingItems.push({ slug: sib.slug, item: it })
    if (o?.kind === "rejected") siblingRefused.push({ slug: sib.slug, outcome: o })
    else if (!cod) reads.push(payRead(it))
  }
  for (const w of waitingForResi(sql, s.mengantar_batch_object_id)) if (w.slug !== slug && w.dispatch_state !== "provider_unpaid_hold") reads.push("cancelling")
  const at = Date.now()
  const batchSlugs = "SELECT slug FROM shipments WHERE mengantar_batch_object_id = ?"
  const verdict = host.storage.transactionSync(() => {
    // Read here, not before the call: a poll may have marked the batch paid while the payment ran.
    const v = payVerdict(payAttempt(sql, s.mengantar_batch_object_id, accepted), reads)
    const verdict = v === "unpaid" && !conclusive ? "open" : v
    for (const sib of siblingRefused) if (stillHeld(host, sib.slug)) recordRefused(host, sib.slug, "", sib.outcome, at)
    for (const sib of siblingItems) if (stillHeld(host, sib.slug)) recordOutcome(sql, sib.slug, idem, { kind: "issued", item: sib.item, batchId: s.mengantar_batch_object_id, batchCode: sib.item.batch ?? null }, latestQuote(sql, sib.slug)?.cod_fee_idr ?? 0, at)
    if (own?.kind === "rejected" && stillHeld(host, slug)) recordRefused(host, slug, idem, own, at)
    if (item?.cnote_no) {
      if (stillHeld(host, slug)) recordOutcome(sql, slug, idem, { kind: "issued", item, batchId: s.mengantar_batch_object_id, batchCode: item.batch ?? null }, latestQuote(sql, slug)?.cod_fee_idr ?? 0, at)
      host.audit(tenantId, at, "user", actorId, "shipment.pay_unpaid", { slug })
    }
    if (verdict === "settled" || verdict === "unpaid") {
      // Every open attempt of the batch closes with this read-back; after `unpaid` the next click may pay.
      const error = item?.cnote_no ? null : own?.kind === "rejected" ? "courier refused the order" : unresolved ? "read back: still unpaid" : payError
      sql.exec(`UPDATE dispatch_journal SET state = ?, error = COALESCE(?, error), updated_at = ? WHERE slug IN (${batchSlugs}) AND op = 'pay_unpaid' AND (state IN ('in_flight','unknown') OR idempotency_key = ?)`, item?.cnote_no ? "done" : "failed", error, at, s.mengantar_batch_object_id, idem)
    } else {
      // This attempt keeps the fence: from now on the batch is only read back.
      const error = payError && !unresolved ? payError : verdict === "accepted" ? "batch paid; resi pending on read-back" : "batch read-back incomplete"
      sql.exec("UPDATE dispatch_journal SET state = 'unknown', error = ?, updated_at = ? WHERE idempotency_key = ?", error, at, idem)
      if (verdict === "accepted") acceptBatchPay(sql, s.mengantar_batch_object_id)
    }
    return verdict
  })
  const stillUnpaid = partial && verdict === "unpaid" && own?.kind === "unpaid"
  // Nothing was paid: no sync (it would pay again every minute while the provider error lasts).
  if (!stillUnpaid || siblingItems.length) host.scheduleFinanceSync(Date.now())
  await host.armOutbox()
  const after = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
  if (own?.kind === "rejected") return { ok: false, error: { status: 422, code: "PROVIDER_REJECTED", message: `Mengantar menolak kiriman: ${own.message}` } }
  if (after?.dispatch_state !== "issued") {
    if (stillUnpaid) return { ok: false, error: { status: 402, code: "PAY_UNPAID_FAILED", message: PAY_FAILED_COPY } }
    if (verdict === "accepted" || item?.isPaid === true) return { ok: false, error: { status: 409, code: "AWB_PENDING", message: "Mengantar sudah menerima pembayaran, tetapi resi belum terbit. Sistem memeriksa ulang otomatis; jangan bayar lagi." } }
    return { ok: false, error: { status: 409, code: "STILL_UNPAID", message: "Resi belum terbit dan pembayarannya belum tercatat di Mengantar. Coba lagi sebentar lagi." } }
  }
  return { ok: true, value: { state: "issued", awb: after.awb_number } }
}

/**
 * Unpaid recovery (TASK-402, spec 09 §3): after a sync, settle `pay_unpaid` journal rows a crash left `in_flight` /
 * `unknown` by reading the order back (never re-calling), then — when the synced balance covers it — pay the oldest
 * held batches once each as the system actor. A batch the balance cannot cover is left for the next top-up.
 */
export async function recoverUnpaid(host: VaultHost, tenantId: string, now: number): Promise<{ resolved: number; paid: number; skipped: number }> {
  const sql = host.storage.sql
  const out = { resolved: 0, paid: 0, skipped: 0 }
  const key = await host.keyForDispatch(tenantId, true)
  if (!key.ok) return out
  const client = publicClient(host.env, key.key, tenantId)
  // 1. Crash between call and record: the journal says in_flight/unknown; the order itself says whether it was paid.
  const stale = sql
    .exec<{ k: string }>("SELECT idempotency_key AS k FROM dispatch_journal WHERE op = 'pay_unpaid' AND state IN ('in_flight','unknown') AND updated_at < ?", now - 60_000)
    .toArray()
  const settlePay = async (j: { idempotency_key: string; slug: string; accepted: number | null }, s: ShipmentRow & { dispatch_state: string; mengantar_order_code: string | null; mengantar_batch_object_id: string | null }): Promise<void> => {
    // Read back every held INV of the batch (pay-unpaid pays them together); the journal resolves only when all do.
    const members = s.mengantar_batch_object_id
      ? sql.exec<{ slug: string; mengantar_order_code: string | null }>("SELECT slug, mengantar_order_code FROM shipments WHERE mengantar_batch_object_id = ? AND dispatch_state = 'provider_unpaid_hold'", s.mengantar_batch_object_id).toArray()
      : s.dispatch_state === "provider_unpaid_hold" ? [{ slug: j.slug, mengantar_order_code: s.mengantar_order_code }] : []
    const seen: Array<{ slug: string; item: OrderItem | null }> = []
    let readFailed = false
    for (const m of members) {
      if (!m.mengantar_order_code) {
        readFailed = true
        continue
      }
      try {
        seen.push({ slug: m.slug, item: await client.getOrder({ orderId: m.mengantar_order_code }) })
      } catch {
        readFailed = true
      }
    }
    let primary: OrderItem | null = null
    if (s.dispatch_state !== "provider_unpaid_hold") {
      try {
        primary = await client.getOrder({ orderId: s.mengantar_order_code! })
      } catch {
        return
      }
    }
    // A COD order gets its AWB without a payment: it proves nothing for the batch.
    const paid = seen.some((x) => x.item?.cnote_no && !codOf(sql, x.slug)) || (!!primary?.cnote_no && !codOf(sql, j.slug))
    const at = Date.now()
    const leftSlugs = new Set<string>()
    host.storage.transactionSync(() => {
      // An INV that left the hold (issued, or its cancel is unknown) proves the payment too, unless the run failed
      // midway. Read before a resi is recorded: that closes this attempt for a moment.
      const attempt = payAttempt(sql, s.mengantar_batch_object_id, j.accepted === 1 || paid || (primary?.isPaid === true && !codOf(sql, j.slug)))
      for (const x of seen) {
        if (!stillHeld(host, x.slug)) {
          leftSlugs.add(x.slug)
          continue
        }
        const cod = codOf(sql, x.slug)
        const o = x.item ? outcomeOf(x.item, s.mengantar_batch_object_id, x.item.batch ?? null, cod) : null
        if (o?.kind === "rejected") {
          recordRefused(host, x.slug, "", o, at)
          leftSlugs.add(x.slug)
        } else if (o?.kind === "ambiguous" && cod) {
          // A COD hold from before COD was known to need no balance: it is an unknown issue, not a payment.
          recordOutcome(sql, x.slug, "", o, 0, at)
          leftSlugs.add(x.slug)
        }
        if (!x.item?.cnote_no) continue
        recordOutcome(sql, x.slug, j.idempotency_key, { kind: "issued", item: x.item, batchId: s.mengantar_batch_object_id, batchCode: x.item.batch ?? null }, latestQuote(sql, x.slug)?.cod_fee_idr ?? 0, at)
        host.audit(tenantId, at, "system", null, "shipment.pay_unpaid_recovered", { slug: x.slug })
      }
      const reads: PayRead[] = members.filter((m) => !leftSlugs.has(m.slug) && !codOf(sql, m.slug)).map((m) => payRead(seen.find((x) => x.slug === m.slug)?.item ?? null))
      for (const w of waitingForResi(sql, s.mengantar_batch_object_id)) if (w.dispatch_state !== "provider_unpaid_hold") reads.push("cancelling")
      const verdict = payVerdict(attempt, reads)
      const closes = verdict === "settled" || verdict === "unpaid"
      sql.exec("UPDATE dispatch_journal SET state = ?, updated_at = ? WHERE idempotency_key = ?", closes ? (paid ? "done" : "failed") : "unknown", at, j.idempotency_key)
      // The other open attempts of the batch are read-backs of the same payment: this answer closes them too.
      if (closes && s.mengantar_batch_object_id)
        sql.exec(
          "UPDATE dispatch_journal SET state = 'failed', error = COALESCE(error, 'closed by the read-back of the batch'), updated_at = ? WHERE slug IN (SELECT slug FROM shipments WHERE mengantar_batch_object_id = ?) AND op = 'pay_unpaid' AND state IN ('in_flight','unknown')",
          at,
          s.mengantar_batch_object_id,
        )
      if (verdict === "accepted") acceptBatchPay(sql, s.mengantar_batch_object_id)
    })
    if (!readFailed) out.resolved++
  }
  for (const { k } of stale) {
    // Read now, not with the list: while an earlier batch was read, a payment may have settled this attempt or
    // Mengantar may have accepted it, and an accepted payment is never closed as unpaid.
    const j = sql.exec<Parameters<typeof settlePay>[0]>("SELECT idempotency_key, slug, json_extract(result_json, '$.accepted') AS accepted FROM dispatch_journal WHERE idempotency_key = ? AND state IN ('in_flight','unknown')", k).toArray()[0]
    const s = j ? (readShipment(sql, j.slug) as Parameters<typeof settlePay>[1] | null) : null
    if (!j || !s?.mengantar_order_code) continue
    const batch = s.mengantar_batch_object_id ?? s.slug
    // Being paid or cancelled right now: that call records the answer itself.
    if (host.takeTurn("read", batch)) continue
    await settlePay(j, s).finally(() => host.dispatching.delete(`read:${batch}`))
  }
  // 2. Read held INVs back whatever the balance: the batch may have been paid in Mengantar's own dashboard, a COD order
  // gets its AWB without a payment, and the courier may have refused it. At most 20 a run, least recently read first.
  const unresolvedBatch = `SELECT s2.mengantar_batch_object_id FROM dispatch_journal j JOIN shipments s2 ON s2.slug = j.slug
           WHERE j.op = 'pay_unpaid' AND j.state IN ('in_flight','unknown') AND s2.mengantar_batch_object_id IS NOT NULL`
  const heldRows = sql
    .exec<{ slug: string; code: string; batch: string | null }>(
      `SELECT slug, mengantar_order_code AS code, mengantar_batch_object_id AS batch FROM shipments
       WHERE dispatch_state = 'provider_unpaid_hold' AND mengantar_order_code IS NOT NULL
         AND (mengantar_batch_object_id IS NULL OR mengantar_batch_object_id NOT IN (${unresolvedBatch}))
       ORDER BY COALESCE(last_polled_at, 0), created_at LIMIT 20`,
    )
    .toArray()
  const confirmedUnpaid = new Set<string>()
  let adopted = 0
  const readHeld = async (h: { slug: string; code: string; batch: string | null }): Promise<void> => {
    const batch = h.batch ?? h.slug
    if (host.takeTurn("read", batch)) return
    let item: OrderItem | null
    try {
      item = await client.getOrder({ orderId: h.code })
    } catch {
      item = null
    } finally {
      host.dispatching.delete(`read:${batch}`)
    }
    const at = Date.now()
    host.storage.transactionSync(() => {
      sql.exec("UPDATE shipments SET last_polled_at = ? WHERE slug = ?", at, h.slug)
      // A cancel or a payment may have moved it while the read was awaited.
      if (!item || !stillHeld(host, h.slug)) return
      const cod = codOf(sql, h.slug)
      const o = outcomeOf(item, h.batch, item.batch ?? null, cod)
      if (o.kind === "issued") {
        recordOutcome(sql, h.slug, "", o, latestQuote(sql, h.slug)?.cod_fee_idr ?? 0, at)
        host.audit(tenantId, at, "system", null, "shipment.pay_unpaid_recovered", { slug: h.slug })
        adopted++
        fencePaidBatch(host, h.slug, h.batch, item, at)
      } else if (o.kind === "rejected") recordRefused(host, h.slug, "", o, at)
      else if (o.kind === "unpaid") confirmedUnpaid.add(h.slug)
      else if (cod) recordOutcome(sql, h.slug, "", o, 0, at)
      // Paid at Mengantar, AWB still pending: recorded as an accepted payment, so no click and no later run pays it.
      else fencePaidBatch(host, h.slug, h.batch, item, at)
    })
  }
  for (const h of heldRows) await readHeld(h)
  // 3. Pay held batches the synced balance can cover (oldest first, one call per batch), only when this run read every
  // held INV of the batch back as unpaid: what step 2's limit left out is read here, right before its payment. COD
  // orders are not charged at creation (docs "Unpaid orders"), so they never count here; the owner can still pay one.
  const balance = sql.exec<{ b: number | null }>("SELECT synced_balance_idr AS b FROM mengantar_connections LIMIT 1").toArray()[0]?.b ?? null
  const batches = balance === null ? [] : sql
    .exec<{ batch: string; slug: string; need: number }>(
      // Mengantar debits the provider net + insurance (N + I0, spec 02 §2), not the gerai cost M. A batch with any
      // unresolved pay-unpaid attempt is left to the read-back above (never paid twice).
      `SELECT s.mengantar_batch_object_id AS batch, MIN(s.slug) AS slug,
              SUM(COALESCE(q.provider_net_shipping_idr, s.gerai_shipping_cost_idr, 0) + COALESCE(s.insurance_fee_idr, 0)) AS need
       FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id
       WHERE s.dispatch_state = 'provider_unpaid_hold' AND s.mengantar_batch_object_id IS NOT NULL
         AND COALESCE(s.cod_fee_mode, 'none') = 'none'
         AND s.mengantar_batch_object_id NOT IN (${unresolvedBatch})
       GROUP BY s.mengantar_batch_object_id ORDER BY MIN(s.created_at)`,
    )
    .toArray()
  let left = balance ?? 0
  for (const b of batches) {
    if (b.need > left) {
      out.skipped++
      continue
    }
    const members = sql.exec<{ slug: string; code: string | null }>("SELECT slug, mengantar_order_code AS code FROM shipments WHERE mengantar_batch_object_id = ? AND dispatch_state = 'provider_unpaid_hold'", b.batch).toArray()
    for (const m of members) if (m.code && !confirmedUnpaid.has(m.slug)) await readHeld({ slug: m.slug, code: m.code, batch: b.batch })
    if (!members.every((m) => confirmedUnpaid.has(m.slug))) {
      out.skipped++
      continue
    }
    // No automatic payment for a restricted seller or a suspended gerai (TASK-770); an unreadable status waits for the next sync.
    if (host.restricted() || (await host.suspended(tenantId).catch(() => true))) break
    const r = await host.payUnpaid(tenantId, b.slug, "system", Date.now())
    if (r.ok) {
      out.paid++
      left -= b.need
    } else out.skipped++
  }
  if (adopted) await notifyRecovered(host, tenantId, adopted, "read", now)
  if (out.paid) await notifyRecovered(host, tenantId, out.paid, "paid", now)
  return out
}

function notifyRecovered(host: VaultHost, tenantId: string, n: number, how: "read" | "paid", now: number) {
  return host.addNotification(tenantId, { kind: "system", audience: "owner", title: `${n} kiriman yang menunggu saldo sudah terbit resinya`, link: "/kiriman?tab=pickup", dedupeKey: `recovered:${how}:${Math.floor(now / 60_000)}` }, now)
}
