// What the issue RPCs of the vault do (TASK-304, ADR-0004 §1): journal, one create at Mengantar, outcome, read-back.
// The fences (`dispatching`, `createTurns`) are fields of the class, reached through the host.
import { publicClient } from "../../../mengantar/factory"
import { CAP_REACHED, releaseApiSpend, reserveApiSpend, spendAmount, type ApiSpend } from "../api-spend"
import { MengantarError, posCodRefusal } from "@gx/mengantar-sdk"
import { emit } from "@gx/telemetry"
import { dispatchKey, ensureDraft, isClosedDestination, latestQuote, movedOrigin, orderPayload, outcomeOf, providerReason, QUOTE_EXPIRED, readyToDispatch, recordOutcome, cancelOnly, ORDER_DELETED_COPY, REFUSED_ORDER_OPEN, refusedOrderOpen, refusalText, rejectedMessage, rejectionCopy, type OrderOutcome } from "./index"
import { causeFields, isAccessCode } from "./cause"
import { posCodMessage } from "../../../pricing/quote/messages"
import { claimPreset, printedIdentity, readSettings, releasePreset, type Platform } from "../masking"
import { isSenderMasked, maskPhone, type MaskPreset } from "@gx/domain/masking"
import { readShipment, setDispatchStatus, type ShipmentRow } from "../status"
import type { VaultHost } from "../core/host"
import { accessRefusal, keyRefusal } from "../core/refusals"
import { aboutIdempotency, answerCode, carriesData, findIssued, ownEnvelope, resendCreate, unknownCreate, type Found, releaseIssueClaims, recordRefused } from "./read-back"
import type { IssueResult } from "../types"
import { pickupOutlet, dropshipperFor } from "./pickup"
import { bookedPickup } from "../pickup"

/** Issue rate limit per gerai (spec 10 §4.4). */
export const ISSUES_PER_MINUTE = 20
/** Paket Massal stops earlier in the same minute, so a sender at the counter is never refused because of it (spec 03 §1.3). */
export const BULK_ISSUES_PER_MINUTE = 15
/** Account-wide or passing refusals: a Paket Massal row that got one is sent again later, so it keeps its cap reservation. */
const RESUMABLE = ["KEY_REJECTED", "ACCESS_BLOCKED", "PROVIDER_BUSY"]

/**
 * Issue the INV at Mengantar (ADR-0004 §1): fence + journal before the call, one call with `idempotencyKey`, record
 * the outcome; ambiguous → `reconciliation_needed` (read back, never re-send blindly). A second call while one is in
 * flight returns `DISPATCH_IN_PROGRESS`; a call after issue returns the issued shipment (double submit → one order).
 */
export async function dispatchShipment(host: VaultHost, tenantId: string, slug: string, actorId: string, now: number, platform: Platform, apiSpend: ApiSpend | null, perMinute: number): Promise<IssueResult> {
  const r = withCause(host, slug, await dispatchGuarded(host, tenantId, slug, actorId, now, platform, apiSpend, perMinute))
  return r.ok && r.value.state === "issued" ? { ok: true, value: { ...r.value, pickup: bookedPickup(host.storage.sql, slug) } } : r
}

/** An answer without a resi says why (spec 09 §3.2), from the state it left behind. */
export function withCause(host: VaultHost, slug: string, r: IssueResult): IssueResult {
  return r.ok ? { ok: true, value: { ...r.value, ...causeFields(host.storage.sql, slug) } } : r
}

async function dispatchGuarded(host: VaultHost, tenantId: string, slug: string, actorId: string, now: number, platform: Platform, apiSpend: ApiSpend | null, perMinute: number): Promise<IssueResult> {
  const sql = host.storage.sql
  await host.adoptInterrupted(now)
  const cur = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
  if (cur && ["issued", "provider_unpaid_hold", "cancelled"].includes(cur.dispatch_state)) return { ok: true, value: { state: cur.dispatch_state, awb: cur.awb_number } }
  if (cur && cur.dispatch_state === "reconciliation_needed") return host.reconcileDispatch(tenantId, slug, now)
  if (host.dispatching.has(slug) || cur?.dispatch_state === "issuing_in_flight") return { ok: false, error: { status: 409, code: "DISPATCH_IN_PROGRESS", message: "Kiriman sedang diproses. Tunggu sebentar." } }
  if (!cur) host.storage.transactionSync(() => void ensureDraft(sql, tenantId, slug, actorId, now))
  const ready = readyToDispatch(sql, slug, now)
  if (!ready.ok) return { ok: false, error: ready.error }
  // Per-tenant issue rate limit (spec 10 §4.4).
  if (!host.allowRate("issue", perMinute, now)) return { ok: false, error: { status: 429, code: "ISSUE_RATE_LIMITED", message: "Terlalu banyak kiriman diterbitkan dalam semenit. Coba lagi sebentar lagi." } }
  // Own the INV before the first await: a concurrent re-quote is refused (SHIPMENT_LOCKED) and a second dispatch
  // answers DISPATCH_IN_PROGRESS, so the quote read above is the one that gets journaled and sent.
  host.dispatching.add(slug)
  try {
    return await dispatchOwned(host, tenantId, slug, actorId, now, platform, ready, apiSpend)
  } finally {
    host.dispatching.delete(slug)
  }
}

async function dispatchOwned(
  host: VaultHost,
  tenantId: string,
  slug: string,
  actorId: string,
  now: number,
  platform: Platform,
  ready: Extract<ReturnType<typeof readyToDispatch>, { ok: true }>,
  apiSpend: ApiSpend | null,
): Promise<IssueResult> {
  const sql = host.storage.sql
  const started = Date.now()
  const key = await host.keyForDispatch(tenantId)
  if (!key.ok) return { ok: false, error: keyRefusal(key.refused) }
  const pickup = await host.pickupFor(tenantId, ready.q, key.key, now)
  if (!pickup.ok) return { ok: false, error: pickup.error }
  const attempt = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM dispatch_journal WHERE slug = ? AND op = 'create_order'", slug).one().n + 1
  const idem = dispatchKey(slug, attempt)
  const payload = orderPayload(ready.q, ready.recipient, { content: String(ready.s.content_declaration_text), quantity: Number(ready.s.item_quantity ?? 1), instruction: (ready.s.delivery_instruction as string | null) ?? null }, slug, pickup.value)
  const preset = (ready.s.mask_preset ?? "standar_gerai") as MaskPreset
  const reseller = ready.sender.sender_kind === "reseller_dropship"
  const outlet = sql.exec<{ name: string; pic_phone: string | null; street_address: string | null; subdistrict_name: string | null }>("SELECT name, COALESCE(whatsapp, pic_phone) AS pic_phone, street_address, subdistrict_name FROM tenant_outlets WHERE id = ?", pickup.value.outletId).toArray()[0]
  const printed = printedIdentity(preset, {
    trueSender: { name: ready.sender.true_name, phone: ready.sender.true_phone },
    brand: { name: ready.sender.display_brand_name, phone: ready.sender.display_brand_phone, hideOutlet: ready.sender.hide_gerai_branding === 1 },
    outlet: { name: outlet?.name ?? "", phone: outlet?.pic_phone ?? null },
    recipientPhone: ready.recipient.phone,
    senderIsReseller: reseller,
  })
  // `Samarkan HP penerima untuk kiriman COD` (DEC-231): COD labels print the masked recipient phone under any preset.
  const maskCfg = readSettings(sql, platform)
  if (ready.q.cod_fee_mode !== "none" && maskCfg.maskRecipientOnCod) printed.recipientPhonePrinted = maskPhone(ready.recipient.phone)
  // DEC-238 opt-in: a printed reseller brand is also sent to Mengantar as a saved dropshipper, so the courier's own
  // label and tracking show the brand. A 403 (feature off on the seller account) falls back to the local label.
  if (maskCfg.dropshipperSync && maskCfg.dropshipperState !== "disabled" && isSenderMasked(preset, reseller) && printed.sender.phone && printed.sender.name !== outlet?.name) {
    const ds = await dropshipperFor(host, tenantId, key.key, ready.sender.id, printed.sender.name, printed.sender.phone)
    if (ds) payload.orders[0]!.dropShipper = ds
  }
  const release = await host.createTurn(ready.q.courier_code)
  try {
    // The lookups and the wait above can take a minute: a gerai suspended or restricted meanwhile, a replaced key or a
    // price that ran out sends no order, and nothing is journaled.
    if (await host.suspended(tenantId)) return { ok: false, error: { status: 403, code: "TENANT_SUSPENDED", message: "Gerai ini sedang dibekukan. Kiriman belum diterbitkan." } }
    if (host.restricted()) return { ok: false, error: keyRefusal("KEY_REJECTED") }
    if (!host.keyVersionCurrent(key.version)) return { ok: false, error: keyRefusal("KEY_ROTATING") }
    if (ready.q.expires_at < now + (Date.now() - started) || movedOrigin(sql, ready.q.origin_area_id)) return { ok: false, error: QUOTE_EXPIRED }
    // The owner moved the outlet, or another parcel learned that Mengantar no longer has the address.
    if (pickupOutlet(host)?.mengantar_address_id !== pickup.value.addressId) return { ok: false, error: { status: 409, code: "PICKUP_CHANGED", message: "Alamat jemput gerai baru saja berubah. Kiriman belum diterbitkan; terbitkan sekali lagi." } }
    const claim = host.storage.transactionSync((): ReturnType<typeof claimPreset> | { ok: false; status: number; code: string; message: string } => {
      // Re-checked at journal time: the INV is still the draft bound to the quote that built this payload.
      const now2 = sql.exec<{ dispatch_state: string; quote_snapshot_id: string | null; mengantar_order_code: string | null; dispatch_error: string | null }>("SELECT dispatch_state, quote_snapshot_id, mengantar_order_code, dispatch_error FROM shipments WHERE slug = ?", slug).toArray()[0]
      if ((now2?.mengantar_order_code && ["draft", "failed"].includes(now2.dispatch_state)) || cancelOnly(now2)) return { ok: false, ...refusedOrderOpen(now2!.dispatch_error) }
      if (!now2 || !["draft", "failed"].includes(now2.dispatch_state) || now2.quote_snapshot_id !== ready.q.id) return { ok: false, status: 409, code: "QUOTE_CHANGED", message: "Ongkir kiriman ini baru saja berubah. Periksa lagi lalu terbitkan." }
      // An API key spends its daily cap here, atomically with the journal (spec 08 §2).
      if (apiSpend && reserveApiSpend(sql, apiSpend, [{ slug, amount: spendAmount(ready.q) }], now) === "cap") return { ok: false, ...CAP_REACHED }
      const c = claimPreset(sql, platform, preset, reseller, now)
      if (!c.ok) {
        if (apiSpend) releaseApiSpend(sql, slug)
        return c
      }
      // Stamped now, not at the start of the call: the pickup and dropshipper lookups above can take a minute, and
      // `adoptInterrupted` measures its 90 s from this row.
      const claimedAt = Math.max(now, Date.now())
      sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES (?, ?, 'create_order', 'in_flight', ?, ?, ?)", idem, slug, JSON.stringify(payload), claimedAt, claimedAt)
      setDispatchStatus(sql, slug, "issuing_in_flight", claimedAt, {
        dispatch_state: "issuing_in_flight",
        true_sender_json: JSON.stringify({ id: ready.sender.id, name: ready.sender.true_name, phone: ready.sender.true_phone, brand: ready.sender.display_brand_name }),
        true_recipient_json: JSON.stringify({ id: ready.recipient.id, name: ready.recipient.name, phone: ready.recipient.phone, street: ready.recipient.street_address, note: ready.recipient.address_note, area: ready.recipient.subdistrict_name, postal: ready.recipient.postal_code }),
        outlet_id: pickup.value.outletId,
        mask_snapshot_json: JSON.stringify({ preset, ...printed }),
        pickup_snapshot_json: JSON.stringify({ outletId: pickup.value.outletId, name: outlet?.name ?? null, phone: outlet?.pic_phone ?? null, street: outlet?.street_address ?? null, area: outlet?.subdistrict_name ?? null, addressId: pickup.value.addressId, slotAt: pickup.value.type === "scheduledPickup" ? pickup.value.slotAt : null }),
      })
      return c
    })
    if (!claim.ok) return { ok: false, error: { status: claim.status, code: claim.code, message: claim.message, ...(["QUOTE_CHANGED", "DAILY_CAP_REACHED", REFUSED_ORDER_OPEN.code].includes(claim.code) ? {} : { fields: { maskPreset: claim.message } }) } }
    // Should the object stop before the answer is recorded, the alarm still adopts the row.
    host.maybeInFlight = true
    await host.armAlarm()
    let outcome: OrderOutcome
    let posBlock: ReturnType<typeof posCodRefusal> = null
    const cod = ready.q.cod_fee_mode !== "none"
    const ship = { dg: ready.q.is_dangerous_goods === 1, cod }
    const dropShipper = payload.orders[0]!.dropShipper !== undefined
    try {
      const res = await publicClient(host.env, key.key, tenantId).createOrder(payload, idem)
      const item = res.data[0]
      // A replay is a copy of an earlier answer, not proof of what exists now (its order may be deleted since): read
      // back, with or without an order id, never issue from it and never retry blind.
      if (res.idempotentReplayed) outcome = { kind: "ambiguous", reason: item?.ORDER_ID ? "replayed answer" : "replayed without order" }
      // Success without an order and without a closed destination is no refusal Mengantar documents: the list may be
      // missing from the answer while the order exists.
      else if (res.success && !item && !isClosedDestination(res)) outcome = { kind: "ambiguous", reason: "HTTP_200 success=true data=0" }
      // `success: false` with an order in the same answer contradicts itself. The order is neither dropped (a failed
      // INV would get a new key) nor issued from this answer: the read-back records what Mengantar lists.
      // The same for a 2xx `success: false` about the idempotency key: an earlier request under this key exists.
      else if (!res.success && (item || aboutIdempotency(answerCode(res)))) outcome = { kind: "ambiguous", reason: `${answerCode(res) ?? ""} HTTP_200 success=false data=${res.data.length}`.trim() }
      else if (!res.success || !item) outcome = { kind: "rejected", ...rejectionCopy(refusalText({ message: typeof res.message === "string" ? res.message : "", body: res }), { ...ship, closed: isClosedDestination(res) }), detail: `HTTP_200 success=${res.success} data=0 closed=${res.ordersClosedDestination?.length ?? 0}` }
      else outcome = outcomeOf(item, res.batch_id ?? null, res.batch ?? null, cod)
    } catch (err) {
      const e = err as { ambiguous?: boolean; code?: string | null; message?: string; status?: number | null; idempotentReplayed?: boolean }
      const pos = ready.q.courier_code === "pos" && cod ? posCodRefusal(err) : null
      // Journal-only provider diagnostics (code, status, text); the shipment and the API answer get Indonesian copy.
      const detail = `${e.code ? `${e.code} ` : ""}HTTP_${e.status ?? 0} ${providerReason(err as { message?: string; body?: unknown })}`.slice(0, 280)
      // Unknown or replayed answers are read back first: a copy of an earlier answer never frees a slot or a retry.
      // Only a 4xx in Mengantar's own envelope (`ownEnvelope`) is a refusal. Anything else may hide a created order,
      // and a failed INV would get a new key: no status, an error of our own after the request left, an empty body,
      // a page or the JSON of a gateway (whatever its status), a 408 or 499 (the request was cut, not judged), and
      // every `IDEMPOTENCY_*` code (an earlier request under this key exists, running or done), and an envelope that
      // still carries `data` (it may name the order).
      const text = refusalText(err as { message?: string; body?: unknown })
      const access = accessRefusal(err)
      const read = err instanceof MengantarError && err.kind === "http"
      const refusedByAnswer = ownEnvelope(err) && typeof e.status === "number" && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 499 && !aboutIdempotency(e.code) && !carriesData((err as { body?: unknown }).body)
      if (e.ambiguous || !refusedByAnswer || e.idempotentReplayed) outcome = { kind: "ambiguous", reason: detail }
      else if (pos) {
        posBlock = pos
        outcome = { kind: "rejected", code: "POS_COD_NOT_ELIGIBLE", message: posCodMessage(pos.status, pos.deliveredRate), detail }
      } else if (access) outcome = { kind: "rejected", ...access, detail }
      else if (e.status === 429) outcome = { kind: "rejected", code: "PROVIDER_BUSY", message: "Mengantar sedang memproses permintaan lain. Tunggu sebentar, lalu terbitkan lagi.", detail }
      // Another create of this courier runs on the same account (another app, or Seller Web itself).
      else if (e.status === 409 && !e.code) outcome = { kind: "rejected", code: "PROVIDER_BUSY", message: "Mengantar masih memproses resi lain untuk kurir ini. Tekan lagi sebentar lagi.", detail }
      // Create-order answers 403 when the feature is off (text not documented); the next issue goes without it.
      else if (e.status === 403 && read && dropShipper) outcome = { kind: "rejected", code: "DROPSHIPPER_OFF", message: "fitur Dropshipper sedang tidak aktif di akun Mengantar. Tekan sekali lagi; label gerai tetap memakai nama toko.", detail }
      else outcome = { kind: "rejected", ...rejectionCopy(text, e.status === 400 && read ? { ...ship, courier: ready.q.courier_code, pickup: pickup.value.type, dropShipper, closed: isClosedDestination((err as { body?: unknown }).body) } : ship), detail }
      // What the refusal proves stale is forgotten, so the next issue registers it again instead of failing the same way.
      if (outcome.kind === "rejected") {
        const { code } = outcome
        // The slot was taken, expired, made on another account, or falls on a day the courier does not pick up.
        if ((code === "PICKUP_TIME_REJECTED" || code === "PICKUP_DAY_CLOSED") && pickup.value.type === "scheduledPickup") sql.exec("DELETE FROM pickup_time_slots WHERE time_id = ?", pickup.value.timeId)
        else if (code === "PICKUP_ADDRESS_REJECTED") {
          // Deleted or emptied in Seller Web, or the key now belongs to another account. A drop-off or a cached slot
          // never calls `POST /time`, so its 404 recovery does not run.
          sql.exec("DELETE FROM pickup_time_slots WHERE address_id = ?", pickup.value.addressId)
          sql.exec("UPDATE tenant_outlets SET mengantar_address_id = NULL WHERE mengantar_address_id = ?", pickup.value.addressId)
          if (!outlet?.street_address || !outlet.pic_phone) outcome.message = "alamat jemput gerai belum lengkap. Pemilik gerai perlu melengkapi alamat dan nomor WhatsApp di Pengaturan › Profil Gerai."
        } else if (code === "DROPSHIPPER_REJECTED") sql.exec("UPDATE sender_contacts SET mengantar_dropshipper_id = NULL, mengantar_dropshipper_key = NULL WHERE id = ?", ready.sender.id)
        else if (code === "DROPSHIPPER_OFF") sql.exec("UPDATE tenant_settings SET mengantar_dropshipper_state = 'disabled'")
      }
    }
    release()
    // A rotation that started during the call makes the recorded outcome unsafe to trust: read back instead.
    if (!host.keyVersionCurrent(key.version) && outcome.kind !== "rejected") outcome = { kind: "ambiguous", reason: outcome.kind === "ambiguous" ? `key rotated during dispatch; ${outcome.reason}`.slice(0, 300) : "key rotated during dispatch" }
    const at = Date.now()
    host.storage.transactionSync(() => {
      recordOutcome(sql, slug, idem, outcome, ready.q.cod_fee_idr, at)
      // A rejected issue never happened: give the masking slot and any API cap reservation back.
      if (outcome.kind === "rejected") {
        releasePreset(sql, preset, reseller, now)
        if (!(ready.s.bulk_batch_id && RESUMABLE.includes(outcome.code))) releaseApiSpend(sql, slug)
      }
      // Pos Indonesia refused COD for this account: hide COD Pos from quotes for 24 h (non-COD Pos stays on).
      if (posBlock) {
        sql.exec(
          `INSERT INTO tenant_courier_prefs (tenant_id, courier_code, enabled, pickup_mode, updated_at, updated_by, cod_blocked_at, cod_blocked_status, cod_delivered_rate)
           VALUES (?, 'pos', 1, 'scheduled_pickup', ?, 'system', ?, ?, ?)
           ON CONFLICT(tenant_id, courier_code) DO UPDATE SET cod_blocked_at = excluded.cod_blocked_at, cod_blocked_status = excluded.cod_blocked_status, cod_delivered_rate = excluded.cod_delivered_rate`,
          tenantId,
          at,
          at,
          posBlock.status,
          posBlock.deliveredRate === null ? null : Math.round(posBlock.deliveredRate),
        )
        host.audit(tenantId, at, "system", null, "courier.pos_cod_blocked", { status: posBlock.status, deliveredRate: posBlock.deliveredRate })
      }
      else host.scheduleFinanceSync(at)
      host.audit(tenantId, at, "user", actorId, "shipment.dispatch", { slug, outcome: outcome.kind, preset })
    })
    await host.armOutbox()
    // OBSERVABILITY.md "Are counters able to issue?": one event per known outcome; the provider reason (redacted,
    // journal copy) is an attribute for the operator, never a label and never shown to the gerai.
    const issueOutcome = { issued: "issued", unpaid: "unpaid_hold", ambiguous: "reconciliation_needed", rejected: "failed" } as const
    emit(
      "shipment.issue",
      { outcome: issueOutcome[outcome.kind], courier: ready.q.courier_code },
      { tenantId, slug, latencyMs: at - now, ...(outcome.kind === "rejected" ? { code: outcome.code, reason: outcome.detail ?? null } : outcome.kind === "ambiguous" ? { reason: outcome.reason } : {}) },
      { env: host.env.GX_ENV, severity: outcome.kind === "rejected" || outcome.kind === "ambiguous" ? "warn" : "info" },
    )
    if (outcome.kind === "ambiguous") return reconcileNow(host, tenantId, slug, at)
    if (posBlock) return { ok: false, error: { status: 422, code: "POS_COD_NOT_ELIGIBLE", message: posCodMessage(posBlock.status, posBlock.deliveredRate) } }
    if (outcome.kind === "rejected") {
      const busy = outcome.code === "PROVIDER_BUSY"
      return { ok: false, error: { status: busy || isAccessCode(outcome.code) ? 409 : 422, code: busy || isAccessCode(outcome.code) ? outcome.code : "PROVIDER_REJECTED", message: rejectedMessage(outcome) } }
    }
    // The hold says the balance is short: read it once, so the owner sees the current one next to it.
    if (outcome.kind === "unpaid") host.waitUntil(host.shortBalance(tenantId, slug))
    const after = readShipment(sql, slug)!
    return { ok: true, value: { state: outcome.kind === "issued" ? "issued" : "provider_unpaid_hold", awb: after.awb_number } }
  } finally {
    release()
  }
}

/**
 * `reconciliation_needed` → read back, then settle. Found and not deleted → record. Otherwise, while Mengantar still
 * remembers the key (resent only in its first 23 of 24 h) and no order number is on record, the same request goes out
 * again under the same key (a replay names the order, a fresh create makes the only one).
 *
 * Fail-safe (DEC-337): one INV is never issued twice. It leaves `reconciliation_needed` without an order in two ways
 * only, both the read by an order number that lists the order with `isDeleted: true`:
 * 1. the number the resend names → `draft`, a new key at the next issue;
 * 2. the number already on the INV → `failed`, number kept: it can only be cancelled.
 * Nothing else frees it. An order that is merely not listed, a read without an answer, a refused resend (the docs do
 * not say that the key is looked up before the body is validated, so the first send may still have created the
 * order), any other answer to the resend, or an attempt older than the key: the INV stays `reconciliation_needed`
 * (Perlu Tindakan, the bell).
 */
export async function reconcileDispatch(host: VaultHost, tenantId: string, slug: string, now: number): Promise<IssueResult> {
  // Never while this object is still awaiting `POST /order` for the INV (the dispatch path reconciles itself).
  if (host.dispatching.has(slug)) return { ok: false, error: { status: 409, code: "DISPATCH_IN_PROGRESS", message: "Penerbitan masih berjalan. Tunggu sebentar." } }
  // Owned while it reads back and may send the same request again.
  host.dispatching.add(slug)
  try {
    return withCause(host, slug, await reconcileNow(host, tenantId, slug, now))
  } finally {
    host.dispatching.delete(slug)
  }
}

/** Why an INV has no order after its read-back (stored as `dispatch_error`, shown on the INV). */
const NOT_ISSUED_COPY = {
  deleted: "Kiriman ini sudah dihapus di Mengantar sehingga resinya tidak berlaku. Resi dapat diterbitkan lagi.",
  // Its order number stays on the INV, which is `failed`: it can only be cancelled, like one the courier refused.
  deletedOnRecord: ORDER_DELETED_COPY,
}

export async function reconcileNow(host: VaultHost, tenantId: string, slug: string, now: number): Promise<IssueResult> {
  const sql = host.storage.sql
  // Only an unresolved issue is reconciled.
  const cur = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; mask_preset: string | null; sender_contact_id: string | null; true_recipient_json: string | null; mengantar_order_code: string | null }) | null
  if (!cur) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
  if (cur.dispatch_state !== "reconciliation_needed") return { ok: true, value: { state: cur.dispatch_state, awb: cur.awb_number } }
  const key = await host.keyForDispatch(tenantId, true)
  if (!key.ok) return { ok: false, error: keyRefusal(key.refused) }
  const q = latestQuote(sql, slug)
  const pending = { ok: false as const, error: { status: 503, code: "RECONCILIATION_PENDING", message: "Status kiriman belum pasti. Sistem akan memeriksa lagi; jangan buat ulang kiriman ini." } }
  const journal = unknownCreate(sql, slug, !!cur.mengantar_order_code)
  const client = publicClient(host.env, key.key, tenantId)
  let found: Found | null = null
  // Mengantar's own word that the order of this INV is deleted (see above). Without it the INV is never freed.
  let gone: "deleted" | null = null
  try {
    // An order number on record (a COD hold moved here) finds the order for certain; the search by name may not.
    const known = cur.mengantar_order_code ? await client.readOrder({ orderId: cur.mengantar_order_code }) : null
    if (known?.isDeleted === true) gone = "deleted"
    else {
      const item = known ?? (await findIssued(client, slug, journal, cur.true_recipient_json, now))
      if (item) found = { item, batchId: item.batch_id ?? null, batchCode: item.batch ?? null }
    }
  } catch {
    return pending
  }
  if (!found && !gone) {
    // Past the key's memory a resend would be a new create: nothing more can be asked, so nothing is concluded.
    if (!journal?.request_json || now - journal.created_at >= 23 * 3600_000) return pending
    // The order number is known and its read did not list it: only that read can settle it, never another create.
    if (cur.mengantar_order_code) return pending
    const release = await host.createTurn(cur.courier_code ?? "")
    try {
      // The resend may create the order: not for a suspended gerai (TASK-770) or a restricted
      // seller, nor with a key replaced while waiting.
      // It stays unknown and is read back again.
      if ((await host.suspended(tenantId).catch(() => true)) || host.restricted() || !host.keyVersionCurrent(key.version)) return pending
      // When this key was last sent: the owner's release waits for it (`releaseUnknownIssue`).
      sql.exec("UPDATE dispatch_journal SET updated_at = ?, attempts = attempts + 1 WHERE idempotency_key = ? AND state = 'unknown'", Math.max(now, Date.now()), journal.idempotency_key)
      const again = await resendCreate(client, journal.idempotency_key, journal.request_json)
      if (again === "pending") return pending
      if (again === "refused") {
        // A refusal frees nothing. Read once more: an order of this INV that is listed now is the one to record.
        let late: Found["item"] | null
        try {
          late = await findIssued(client, slug, journal, cur.true_recipient_json, Math.max(now, Date.now()))
        } catch {
          return pending
        }
        if (!late) return pending
        found = { item: late, batchId: late.batch_id ?? null, batchCode: late.batch ?? null }
      } else if (again === "deleted") gone = again
      else found = again
    } finally {
      release()
    }
  }
  const outcome = found ? outcomeOf(found.item, found.batchId, found.batchCode, (q?.cod_fee_mode ?? "none") !== "none") : null
  // The order exists but says neither AWB, unpaid nor refused (or it is a COD order without a resi): keep reading it back, never send it again.
  if (outcome?.kind === "ambiguous") return pending
  host.storage.transactionSync(() => {
    // The state may have moved while the read-back was awaited (another request resolved it): re-check.
    const again = sql.exec<{ dispatch_state: string }>("SELECT dispatch_state FROM shipments WHERE slug = ?", slug).toArray()[0]
    if (again?.dispatch_state !== "reconciliation_needed") return
    if (outcome?.kind === "rejected") recordRefused(host, slug, journal?.idempotency_key ?? "", outcome, now)
    else if (outcome) recordOutcome(sql, slug, journal?.idempotency_key ?? "", outcome, q?.cod_fee_idr ?? 0, now)
    else if (gone === "deleted" && cur.mengantar_order_code) {
      // The order number stays on record, so the INV is a failed one (journal code `ORDER_DELETED`, which `noResi`
      // answers with the stored reason): every guard of an INV whose order exists and
      // cannot leave (no payment, no new quote, no second issue; `Perlu Tindakan`; cancel only) already applies.
      setDispatchStatus(sql, slug, "draft", now, { dispatch_state: "failed", dispatch_error: NOT_ISSUED_COPY.deletedOnRecord, payment_sync_state: "unissued" })
      if (journal) sql.exec("UPDATE dispatch_journal SET state = 'failed', error = ?, updated_at = ? WHERE idempotency_key = ?", "ORDER_DELETED: deleted at Mengantar", now, journal.idempotency_key)
      releaseIssueClaims(host, slug, now)
    } else if (gone) {
      setDispatchStatus(sql, slug, "draft", now, { dispatch_state: "draft", dispatch_error: NOT_ISSUED_COPY.deleted })
      if (journal) sql.exec("UPDATE dispatch_journal SET state = 'failed', error = 'order deleted at Mengantar', updated_at = ? WHERE idempotency_key = ?", now, journal.idempotency_key)
      // No parcel leaves under this attempt: give back the masking slot and the API cap claimed for it.
      releaseIssueClaims(host, slug, now)
    }
  })
  await host.armOutbox()
  if (outcome?.kind === "rejected") return { ok: false, error: { status: 422, code: "PROVIDER_REJECTED", message: `Mengantar menolak kiriman: ${outcome.message}` } }
  const after = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
  return { ok: true, value: { state: after?.dispatch_state ?? "draft", awb: after?.awb_number ?? null } }
}
