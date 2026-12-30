// What the Paket Massal RPCs of the vault do (TASK-308): create, show, `Buat n Kiriman`, issue, pay and cancel a batch.
// Runs of `bulkDispatchRun` are chained by the class (`bulkChain`), so two batches never interleave.
import { allocateSlug } from "../slug"
import { CAP_REACHED, releaseApiSpend, reserveApiSpend, spendAmount, type ApiSpend } from "../api-spend"
import { createRecipient, readSender, usableSender } from "../contacts"
import { ensureDraft, latestQuote, movedOrigin, NO_BRAND, recentInvsOfBatch, setParties } from "../dispatch"
import { causeFields, isAccessCode, openPays, type CauseFields } from "../dispatch/cause"
import { payableWhere } from "../payment"
import { openShiftOf } from "../shift"
import { BatchPaymentAbort, claimLostSteps, createBatch, payBatch, readBatch, refreshCounts, repeatedRows, shownSender, totalsOf, type BulkError, type BulkRow } from "./index"
import { BULK_NOTE_ERROR, bulkNote, type ValidRow } from "@gx/domain/bulk"
import { QUOTE_TTL_MS } from "../../../pricing/quote/engine"
import { checkPreset, type Platform } from "../masking"
import { isSenderMasked, type MaskPreset } from "@gx/domain/masking"
import type { VaultHost } from "../core/host"
import type { FrozenQuote, BulkRun, BulkSummary, BulkBalance, VaultRefusal, VaultResult, BulkView } from "../types"
import { BULK_ISSUES_PER_MINUTE } from "../dispatch/actions"

/** Busy answers one Paket Massal row takes before it counts as failed (30 s apart), so a stuck account ends the batch. */
const BULK_BUSY_TRIES = 5
/** Thrown inside a materialization transaction to roll it back whole when the API key's cap would be exceeded. */
class CapReached extends Error {}

function summaryOf(rows: Array<{ shipment_slug: string | null; dispatch_state: string | null; awb_number: string | null; dispatch_attempted_at: number | null } & CauseFields>): BulkSummary {
  const n: BulkSummary = { issued: 0, waiting_balance: 0, rejected: 0, unknown: 0, not_sent: 0, cancelled: 0 }
  for (const r of rows) {
    if (!r.shipment_slug) continue
    if (r.dispatch_state === "cancelled") n.cancelled++
    else if (r.dispatch_state === "cancel_unknown") n.unknown++
    else if (r.awb_number) n.issued++
    else if (r.cause === "balance") n.waiting_balance++
    else if (r.cause === "unknown" || r.cause === "awb_pending") n.unknown++
    // Refused for the account or a busy Mengantar and still in the queue: it is sent again, so it was not rejected.
    else if (r.cause === "not_issued" || r.cause === "in_progress" || r.dispatch_attempted_at === null) n.not_sent++
    else n.rejected++
  }
  return n
}

/**
 * Sender-masked parcels of batches already being issued that hold no quota slot yet (a slot is taken at issue and
 * given back on a rejection): they are ahead in the queue, so the next batch is measured against what they leave.
 * A parcel whose price ran out is not issued as it stands (`QUOTE_EXPIRED`), so it holds no place; priced again while
 * still unattempted, it is counted again. `latestQuote` is the one reading of "ran out" (a moved pickup point too).
 */
function maskedQueued(sql: SqlStorage, now: number): number {
  return sql
    .exec<{ preset: string; kind: string | null; slug: string }>(
      "SELECT b.mask_preset AS preset, c.sender_kind AS kind, r.shipment_slug AS slug FROM bulk_import_batches b JOIN bulk_import_rows r ON r.batch_id = b.id JOIN shipments s ON s.slug = r.shipment_slug LEFT JOIN sender_contacts c ON c.id = b.sender_contact_id WHERE b.state = 'dispatching' AND r.state = 'created' AND r.dispatch_attempted_at IS NULL AND s.dispatch_state IN ('draft', 'failed')",
    )
    .toArray()
    .filter((x) => isSenderMasked(x.preset as MaskPreset, x.kind === "reseller_dropship") && (latestQuote(sql, x.slug)?.expires_at ?? 0) >= now).length
}

/**
 * What the counter refuses for a whole batch: a preset that is off or over today's quota, a store label without a shop
 * name, and COD rows (a CSV row with a COD amount becomes COD even when the batch default is Non-COD) or masked labels
 * without a verified sender WhatsApp. Asked up front and again before any INV exists, instead of failing every row at dispatch.
 */
function bulkSendError(host: VaultHost, platform: Platform, sender: NonNullable<ReturnType<typeof usableSender>>, maskPreset: string, cod: boolean, parcels: number, now: number): BulkError | null {
  const preset = checkPreset(host.storage.sql, platform, maskPreset as MaskPreset, sender.sender_kind === "reseller_dropship", parcels, now, () => maskedQueued(host.storage.sql, now))
  if (!preset.ok) return { status: preset.status, code: preset.code, message: preset.message, fields: { maskPreset: preset.message } }
  if (maskPreset === "dropship_toko" && !sender.display_brand_name) return { status: 422, code: "BRAND_REQUIRED", message: NO_BRAND, fields: { maskPreset: NO_BRAND } }
  if ((cod || maskPreset !== "standar_gerai") && !sender.wa_verified_at) return { status: 422, code: "SENDER_NOT_VERIFIED", message: cod ? "Kiriman COD butuh WhatsApp pengirim yang sudah diverifikasi." : "Label masking butuh WhatsApp pengirim yang sudah diverifikasi.", fields: { senderId: "Verifikasi WhatsApp pengirim dulu." } }
  return null
}

export async function bulkCreate(host: VaultHost, tenantId: string, p: { senderId: string; source: "manual" | "csv"; fileName: string | null; maskPreset: string; codFeeMode: string; serviceCode: string; actorId: string }, rows: Array<{ raw: Record<string, string>; valid: ValidRow | null; errors: string[] }>, platform: Platform): Promise<{ ok: true; value: { id: string } } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
  const sql = host.storage.sql
  const sender = usableSender(sql, p.senderId)
  if (!sender || sender.is_archived) return { ok: false, error: { status: 422, code: "INVALID_SENDER", message: "Pilih pengirim dari Kontak.", fields: { senderId: "Pilih pengirim dari Kontak." } } }
  const now = Date.now()
  const error = bulkSendError(host, platform, sender, p.maskPreset, p.codFeeMode !== "none" || rows.some((r) => (r.valid?.codGoodsIdr ?? 0) > 0), rows.length, now)
  if (error) return { ok: false, error }
  const b = host.storage.transactionSync(() => createBatch(sql, tenantId, p, rows, now))
  host.storage.transactionSync(() => host.audit(tenantId, now, "user", p.actorId, "bulk.create", { batchId: b.id, rows: rows.length, source: p.source }))
  return { ok: true, value: { id: b.id } }
}

export async function bulkView(host: VaultHost, tenantId: string, batchId: string): Promise<VaultResult<BulkView | null>> {
  const sql = host.storage.sql
  const batch = readBatch(sql, batchId)
  if (!batch) return { ok: true, value: null }
  // Only while the batch waits for `Buat n Kiriman`: the page does not poll then, and nothing was sent yet.
  const balance = batch.state === "ready" ? await bulkBalance(host, tenantId, batchId) : null
  // A step whose queue message was lost (send failed, retries spent) is picked up again by whoever is watching:
  // the claim keeps the 2.5 s poll and the schedule (`bulkResume`) from asking twice.
  const now = Date.now()
  const nudge = claimLostSteps(sql, now, batchId)[0]?.kind ?? null
  const sender = readSender(sql, batch.sender_contact_id)
  const rows = sql
    .exec<BulkRow & { dispatch_state: string | null; awb_number: string | null; counter_payment_status: string | null; print_count: number | null; not_owed: number | null; inv_reason: string | null }>(
      `SELECT r.*, s.dispatch_state, s.awb_number, s.counter_payment_status, s.print_count, s.dispatch_error AS inv_reason,
              (s.counter_payment_status = 'unpaid' AND NOT ${payableWhere("s")}) AS not_owed FROM bulk_import_rows r LEFT JOIN shipments s ON s.slug = r.shipment_slug
       WHERE r.batch_id = ? AND r.state != 'removed' ORDER BY r.row_no`,
      batchId,
    )
    .toArray()
  // A parcel that looks already issued or listed twice: only a mark for the operator, never a block.
  const recent = recentInvsOfBatch(sql, batchId, batch.sender_contact_id, now)
  const repeated = repeatedRows(rows)
  const pays = rows.some((r) => r.dispatch_state === "provider_unpaid_hold") ? openPays(sql) : []
  const marked = rows.map(({ inv_reason: invReason, ...r }) => {
    const why = r.shipment_slug ? causeFields(sql, r.shipment_slug, pays) : { cause: null, cause_message: null }
    // What this system refused before sending left the INV a draft: its reason is stored on the row only. On a row
    // still in the queue it is the refused account that stopped the run. A row that was tried and whose INV a later
    // read-back freed shows the reason of that read-back, not the one stored when it was tried.
    if (why.cause === "not_issued" && r.dispatch_error && !(invReason && r.dispatch_attempted_at !== null)) {
      why.cause_message = r.dispatch_error
      if (r.dispatch_attempted_at === null) why.cause = "access"
    }
    return { ...r, ...why, recent_slug: recent.get(r.row_no) ?? null, same_as_row: repeated.get(r.row_no) ?? null }
  })
  return { ok: true, value: { ...shownSender(sql, batch, sender), rows: marked, totals: totalsOf(rows), summary: summaryOf(marked), balance, nudge } }
}

/** What the Non-COD rows about to be created will debit, against the balance (spec 09 §3.1). An unknown cost is not 0. */
async function bulkBalance(host: VaultHost, tenantId: string, batchId: string): Promise<BulkBalance> {
  const quotes = host.storage.sql
    .exec<{ q: string | null }>("SELECT quote_json AS q FROM bulk_import_rows WHERE batch_id = ? AND state = 'ready'", batchId)
    .toArray()
    .map((r) => (r.q ? (JSON.parse(r.q) as { cod_fee_mode?: string; provider_net_shipping_idr?: number | null; insurance_fee_idr?: number | null }) : null))
    .filter((q) => (q?.cod_fee_mode ?? "none") === "none")
  if (quotes.length === 0) return { non_cod_count: 0, estimated_debit_idr: null, synced_balance_idr: null, balance_at: null, balance_note: null, balance_sufficient: null }
  const debit = quotes.reduce<number | null>((a, q) => (a === null || typeof q?.provider_net_shipping_idr !== "number" ? null : a + q.provider_net_shipping_idr + (q.insurance_fee_idr ?? 0)), 0)
  const { sufficient, ...b } = await host.coverage(tenantId, [debit])
  return { ...b, non_cod_count: quotes.length, estimated_debit_idr: debit, balance_sufficient: sufficient[0]! }
}

/**
 * `Buat n Kiriman`: one INV per ready row (own slug + frozen quote + recipient contact), in one transaction. An
 * expired row quote sends those rows back to `pending` and refuses the whole create (the caller re-checks).
 */
export async function bulkMaterialize(host: VaultHost, tenantId: string, batchId: string, actorId: string, prohibitedAck: boolean, apiSpend: ApiSpend | null, platform: Platform): Promise<{ ok: true; value: { created: number } } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
  if (!prohibitedAck) return { ok: false, error: { status: 422, code: "PROHIBITED_ACK_REQUIRED", message: "Pastikan isi semua paket bukan barang terlarang.", fields: { prohibitedAck: "Wajib dicentang." } } }
  const sql = host.storage.sql
  const now = Date.now()
  const b = readBatch(sql, batchId)
  if (!b) return { ok: false, error: { status: 404, code: "BATCH_NOT_FOUND", message: "Paket Massal tidak ditemukan." } }
  if (b.state !== "ready") return { ok: false, error: { status: 409, code: "BATCH_NOT_READY", message: b.state === "checking" ? "Masih memeriksa baris. Tunggu sebentar." : "Paket Massal ini tidak bisa dibuat lagi." } }
  // Its sender was erased while the batch waited (`Hapus Data Pribadi`): refused before any INV exists.
  const sender = usableSender(sql, b.sender_contact_id)
  if (!sender) return { ok: false, error: { status: 422, code: "INVALID_SENDER", message: "Data pengirim Paket Massal ini sudah dihapus. Buat Paket Massal baru dengan pengirim lain." } }
  try {
    return bulkMaterializeTx(host, tenantId, batchId, actorId, b, sender, platform, now, apiSpend)
  } catch (e) {
    if (e instanceof CapReached) return { ok: false, error: { ...CAP_REACHED, message: "Batas nilai kiriman harian kunci API ini tidak cukup untuk Paket Massal ini." } }
    throw e
  }
}

function bulkMaterializeTx(host: VaultHost, tenantId: string, batchId: string, actorId: string, b: NonNullable<ReturnType<typeof readBatch>>, sender: NonNullable<ReturnType<typeof usableSender>>, platform: Platform, now: number, apiSpend: ApiSpend | null): { ok: true; value: { created: number } } | { ok: false; error: BulkError } {
  const sql = host.storage.sql
  return host.storage.transactionSync((): { ok: true; value: { created: number } } | { ok: false; error: BulkError } => {
    const rows = sql.exec<BulkRow>("SELECT * FROM bulk_import_rows WHERE batch_id = ? AND state = 'ready' ORDER BY row_no", batchId).toArray()
    // Issuing is limited to BULK_ISSUES_PER_MINUTE, so a quote must also outlive the queue ahead of it (plus queue delays):
    // otherwise the last rows of a large batch become INVs that can no longer be issued.
    const issueMs = (Math.ceil(rows.length / BULK_ISSUES_PER_MINUTE) + 2) * 60_000
    const expired = rows.filter((r) => !r.quote_json || (r.quoted_at ?? 0) + QUOTE_TTL_MS < now + issueMs || movedOrigin(sql, (JSON.parse(r.quote_json) as FrozenQuote).origin_area_id))
    if (expired.length) {
      for (const r of expired) sql.exec("UPDATE bulk_import_rows SET state = 'pending' WHERE batch_id = ? AND row_no = ?", batchId, r.row_no)
      refreshCounts(sql, batchId, now)
      return { ok: false, error: { status: 409, code: "QUOTE_EXPIRED", message: "Ongkir sebagian baris sudah atau hampir kedaluwarsa dan sedang dihitung ulang. Tunggu sebentar lalu coba lagi." } }
    }
    // Quota, preset, shop name and verification may have changed since the batch was made, and an edited row may have become COD.
    const error = rows.length ? bulkSendError(host, platform, sender, b.mask_preset, b.cod_fee_mode !== "none" || rows.some((r) => (r.cod_goods_idr ?? 0) > 0), rows.length, now) : null
    // The preset belongs to the batch, so "pilih Standar Gerai" means a new one.
    if (error) return { ok: false, error: error.fields?.maskPreset ? { ...error, message: `${error.message} Untuk mengganti preset, buat Paket Massal baru.` } : error }
    let created = 0
    const createdSlugs: Array<{ slug: string; amount: number }> = []
    for (const r of rows) {
      // The label prints the contact's name, so another name at the same phone and address is another contact.
      const existing = sql
        .exec<{ id: string; address_note: string | null }>("SELECT id, address_note FROM recipient_contacts WHERE phone = ? AND name = ? COLLATE NOCASE AND mengantar_area_id = ? AND street_address = ? AND is_archived = 0 LIMIT 1", r.recipient_phone, r.recipient_name, r.area_id, r.street)
        .toArray()[0]
      if (existing && r.postal_code) sql.exec("UPDATE recipient_contacts SET postal_code = ?, updated_at = ? WHERE id = ? AND postal_code IS NULL", r.postal_code, now, existing.id)
      const contact = existing ? { ok: true as const, value: { id: existing.id } } : createRecipient(sql, tenantId, { name: r.recipient_name, phone: r.recipient_phone, street: r.street, areaId: r.area_id, areaLabel: r.area_label, postalCode: r.postal_code }, now)
      // `Catatan` is this parcel's courier instruction, for a new and a known recipient alike. It is checked again
      // here for rows stored before the 120-character limit.
      const errors = !contact.ok ? contact.errors.map((e) => e.message) : r.note && !bulkNote(r.note) ? [BULK_NOTE_ERROR] : []
      if (!contact.ok || errors.length) {
        sql.exec("UPDATE bulk_import_rows SET state = 'needs_fix', errors_json = ? WHERE batch_id = ? AND row_no = ?", JSON.stringify(errors), batchId, r.row_no)
        continue
      }
      const slug = allocateSlug(host.storage, "draft", now)
      const snap = { ...(JSON.parse(r.quote_json!) as FrozenQuote), shipment_slug: slug }
      const cols = Object.keys(snap) as (keyof FrozenQuote)[]
      sql.exec(`INSERT INTO quote_snapshots (id, tenant_id, ${cols.join(", ")}) VALUES (?, ?, ${cols.map(() => "?").join(", ")})`, crypto.randomUUID(), tenantId, ...cols.map((c) => snap[c] as SqlStorageValue))
      const d = ensureDraft(sql, tenantId, slug, actorId, now)
      if (!d.ok) throw new Error(d.error.code)
      const e = setParties(sql, slug, { senderId: b.sender_contact_id, recipientId: contact.value.id, content: r.content ?? "Paket", prohibitedAck: true, maskPreset: b.mask_preset, deliveryInstruction: r.note === existing?.address_note ? null : r.note }, now)
      if (e) throw new Error(e.code)
      sql.exec("UPDATE shipments SET bulk_batch_id = ?, entry_channel = 'counter_multi' WHERE slug = ?", batchId, slug)
      sql.exec("UPDATE bulk_import_rows SET state = 'created', shipment_slug = ? WHERE batch_id = ? AND row_no = ?", slug, batchId, r.row_no)
      createdSlugs.push({ slug, amount: spendAmount(snap) })
      created++
    }
    // The rows that just moved to `needs_fix` count at once, so the batch is not left `ready` without a ready row.
    if (created === 0) refreshCounts(sql, batchId, now)
    if (created === 0) return { ok: false, error: { status: 409, code: "NOTHING_READY", message: "Tidak ada baris yang siap dibuat." } }
    // An API key spends its daily cap for the whole batch in this same transaction: all rows or nothing (a throw
    // rolls back every INV created above). Concurrent commits cannot both pass: the batch leaves `ready` here.
    if (apiSpend && reserveApiSpend(sql, apiSpend, createdSlugs, now) === "cap") throw new CapReached()
    refreshCounts(sql, batchId, now)
    // A batch with nothing to collect at the counter (all COD) needs no payment step.
    const owed = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE bulk_batch_id = ? AND counter_payment_status = 'unpaid'", batchId).one().n
    sql.exec("UPDATE bulk_import_batches SET state = 'dispatching', counter_payment_status = CASE WHEN ? = 0 AND counter_payment_status = 'unpaid' THEN 'not_required' ELSE counter_payment_status END, updated_at = ? WHERE id = ?", owed, now, batchId)
    host.audit(tenantId, now, "user", actorId, "bulk.materialize", { batchId, created })
    return { ok: true, value: { created } }
  })
}

export async function bulkDispatchRun(host: VaultHost, tenantId: string, batchId: string, platform: Platform): Promise<BulkRun> {
  const sql = host.storage.sql
  let issued = 0
  let held = 0
  let failed = 0
  // A new run: what stopped the last one is not known to be true any more.
  sql.exec("UPDATE bulk_import_rows SET dispatch_error = NULL WHERE batch_id = ? AND dispatch_attempted_at IS NULL AND dispatch_error IS NOT NULL", batchId)
  for (;;) {
    const row = sql
      .exec<{ row_no: number; shipment_slug: string; created_by: string }>(
        "SELECT r.row_no, r.shipment_slug, b.created_by FROM bulk_import_rows r JOIN bulk_import_batches b ON b.id = r.batch_id WHERE r.batch_id = ? AND r.state = 'created' AND r.dispatch_attempted_at IS NULL AND b.state = 'dispatching' ORDER BY r.row_no LIMIT 1",
        batchId,
      )
      .toArray()[0]
    if (!row) break
    // Suspended: stop before this row and leave the batch `dispatching`, so `bulkView` nudges it on once active.
    if (await host.suspended(tenantId)) return { issued, held, failed, more: false }
    const r = await host.dispatchShipment(tenantId, row.shipment_slug, row.created_by, Date.now(), platform, null, BULK_ISSUES_PER_MINUTE)
    if (!r.ok && r.error && ["ISSUE_RATE_LIMITED", "KEY_ROTATING", "DISPATCH_IN_PROGRESS", "PICKUP_CHANGED"].includes(r.error.code)) return { issued, held, failed, more: true }
    // Each busy answer is journaled, so the count survives the pause; past the limit the row fails like any other.
    if (!r.ok && r.error?.code === "PROVIDER_BUSY") {
      const busy = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM dispatch_journal WHERE slug = ? AND op = 'create_order' AND error LIKE 'PROVIDER_BUSY:%'", row.shipment_slug).one().n
      if (busy < BULK_BUSY_TRIES) return { issued, held, failed, more: true, busy: true }
    }
    // Suspended or put on hold meanwhile: the row was not tried, so it is not marked as tried.
    if (!r.ok && (r.refused || r.error?.code === "TENANT_SUSPENDED")) return { issued, held, failed, more: false }
    // The account is refused, so every further row would be too: this row and the rest stay unattempted (nothing was
    // created for it) and the batch stays `dispatching`, resumed by the queue after a key heal or by `bulkView`.
    // The reason goes to the row: a refusal on the pickup lookup leaves the INV a draft that says nothing.
    if (!r.ok && r.error && isAccessCode(r.error.code)) {
      sql.exec("UPDATE bulk_import_rows SET dispatch_error = ? WHERE batch_id = ? AND row_no = ?", r.error.message, batchId, row.row_no)
      return { issued, held, failed, more: false, stopped: r.error.code }
    }
    // An answer that left the INV a draft issued nothing (its read-back found the order deleted, or never created):
    // a failed row with that reason, never a held one.
    const notIssued = r.ok && r.value.state === "draft"
    const error = notIssued ? (r.value.cause_message ?? "Resi belum terbit.") : r.ok ? null : (r.error?.message ?? "Gerai sedang diperbarui.")
    host.storage.transactionSync(() => {
      sql.exec("UPDATE bulk_import_rows SET dispatch_attempted_at = ?, dispatch_error = ? WHERE batch_id = ? AND row_no = ?", Date.now(), error, batchId, row.row_no)
      sql.exec("UPDATE bulk_import_batches SET updated_at = ? WHERE id = ?", Date.now(), batchId)
      // A definitive refusal before anything reached Mengantar (still a draft or failed): the row's API-key cap
      // reservation is given back. Held, in-flight and ambiguous rows keep theirs.
      const st = sql.exec<{ d: string }>("SELECT dispatch_state AS d FROM shipments WHERE slug = ?", row.shipment_slug).toArray()[0]?.d
      if (!r.ok && (st === "draft" || st === "failed")) releaseApiSpend(sql, row.shipment_slug)
    })
    if (r.ok && r.value.awb) issued++
    else if (r.ok && !notIssued) held++
    else failed++
  }
  const left = sql
    .exec<{ bad: number }>(
      "SELECT COUNT(*) AS bad FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug WHERE r.batch_id = ? AND r.state = 'created' AND s.dispatch_state NOT IN ('issued','provider_unpaid_hold','cancelled')",
      batchId,
    )
    .one().bad
  sql.exec("UPDATE bulk_import_batches SET state = ?, updated_at = ? WHERE id = ? AND state = 'dispatching'", left > 0 ? "partially_failed" : "done", Date.now(), batchId)
  return { issued, held, failed, more: false }
}

/** One counter payment for the whole batch (spec 01 §2.5): every INV receipt commits, or none does. */
export async function bulkPay(host: VaultHost, tenantId: string, p: { batchId: string; method: unknown; cashReceivedIdr?: unknown; expectedTotalIdr?: unknown; idempotencyKey: string; actorId: string }): Promise<{ ok: true; value: { paid: number; totalIdr: number; changeIdr: number | null; replayed: boolean } } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
  const sql = host.storage.sql
  const now = Date.now()
  try {
    return host.storage.transactionSync(() => {
      const shiftId = openShiftOf(sql, p.actorId)?.id ?? null
      const r = payBatch(sql, tenantId, { ...p, shiftId }, now)
      if (r.ok && !r.value.replayed) host.audit(tenantId, now, "user", p.actorId, "bulk.pay", { batchId: p.batchId, paid: r.value.paid, total: r.value.totalIdr, shiftId })
      return r
    })
  } catch (e) {
    if (e instanceof BatchPaymentAbort) return { ok: false, error: e.error }
    throw e
  }
}

/** `Batalkan yang Belum Terbit`: cancels batch INVs without an AWB (issued ones follow the normal cancel rules). */
export async function bulkCancelUnissued(host: VaultHost, tenantId: string, batchId: string, actorId: string): Promise<{ ok: true; value: { cancelled: number; skipped: number; paid: number; failed: number } } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
  const sql = host.storage.sql
  const b = readBatch(sql, batchId)
  if (!b) return { ok: false, error: { status: 404, code: "BATCH_NOT_FOUND", message: "Paket Massal tidak ditemukan." } }
  const now = Date.now()
  if (["draft", "checking", "ready"].includes(b.state)) {
    host.storage.transactionSync(() => {
      sql.exec("UPDATE bulk_import_batches SET state = 'cancelled', updated_at = ? WHERE id = ?", now, batchId)
      host.audit(tenantId, now, "user", actorId, "bulk.cancel", { batchId, cancelled: 0 })
    })
    return { ok: true, value: { cancelled: 0, skipped: 0, paid: 0, failed: 0 } }
  }
  const rows = sql
    .exec<{ slug: string; dispatch_state: string; awb_number: string | null; counter_payment_status: string }>(
      "SELECT s.slug, s.dispatch_state, s.awb_number, s.counter_payment_status FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug WHERE r.batch_id = ? AND r.state = 'created'",
      batchId,
    )
    .toArray()
  let cancelled = 0
  let paid = 0
  let failed = 0
  for (const r of rows) {
    if (r.awb_number || !["draft", "failed"].includes(r.dispatch_state)) continue
    if (r.counter_payment_status === "paid") {
      paid++
      continue
    }
    const c = await host.cancelShipment(tenantId, r.slug, actorId, "Batalkan yang belum terbit (Paket Massal)")
    if (c.ok) cancelled++
    else failed++
  }
  const skipped = paid + failed
  const open = sql
    .exec<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug WHERE r.batch_id = ? AND r.state = 'created' AND s.dispatch_state != 'cancelled'", batchId)
    .one().n
  // What could not be cancelled (already paid) is left to its own INV page: no later step may issue it after this.
  sql.exec("UPDATE bulk_import_batches SET state = CASE WHEN ?1 = 0 THEN 'cancelled' WHEN ?2 > 0 AND state = 'dispatching' THEN 'partially_failed' ELSE state END, updated_at = ?3 WHERE id = ?4", open, skipped, now, batchId)
  return { ok: true, value: { cancelled, skipped, paid, failed } }
}
