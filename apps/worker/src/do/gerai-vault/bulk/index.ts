// `Paket Massal` storage inside the tenant object (spec 03 §1.3, spec 01 §2.5, DEC-229). Pure SQL helpers; callers
// run them inside `transactionSync`. Rows move pending → needs_fix | ready → created (one INV each) | removed.
import { rowTooLong, type ValidRow } from "@gx/domain/bulk"
import { labelAddress, labelTooLong, normalizePhone08 } from "@gx/domain/contacts"
import type { PayMethod, PaymentError } from "../payment"
import { markPaid, payableWhere } from "../payment"

export type BulkState = "draft" | "checking" | "ready" | "dispatching" | "done" | "partially_failed" | "cancelled"
export type RowState = "pending" | "needs_fix" | "ready" | "created" | "removed"

export type BatchRow = {
  id: string
  sender_contact_id: string
  source: string
  file_name: string | null
  mask_preset: string
  cod_fee_mode: string
  service_code: string | null
  row_count: number
  ready_count: number
  failed_count: number
  state: BulkState
  counter_payment_status: string
  payment_idempotency_key: string | null
  cash_received_idr: number | null
  change_idr: number | null
  dispatch_lease_until: number | null
  created_by: string
  created_at: number
  updated_at: number
}

export type BulkRow = {
  batch_id: string
  row_no: number
  raw_json: string
  recipient_name: string | null
  recipient_phone: string | null
  street: string | null
  area_text: string | null
  area_id: string | null
  area_label: string | null
  postal_code: string | null
  content: string | null
  weight_gram: number | null
  length_cm: number | null
  width_cm: number | null
  height_cm: number | null
  cod_goods_idr: number
  declared_value_idr: number
  note: string | null
  errors_json: string | null
  candidates_json: string | null
  publish_shipping_idr: number | null
  cod_fee_idr: number | null
  counter_due_idr: number | null
  cod_collection_total_idr: number | null
  sender_cod_payable_idr: number | null
  estimated_margin_idr: number | null
  quote_json: string | null
  quoted_at: number | null
  service_code: string | null
  dispatch_attempted_at: number | null
  dispatch_error: string | null
  state: RowState
  shipment_slug: string | null
}

export type BulkError = { status: number; code: string; message: string; fields?: Record<string, string> }
const err = (status: number, code: string, message: string): { ok: false; error: BulkError } => ({ ok: false, error: { status, code, message } })

export function readBatch(sql: SqlStorage, id: string): BatchRow | null {
  return sql.exec<BatchRow>("SELECT * FROM bulk_import_batches WHERE id = ?", id).toArray()[0] ?? null
}

/** Without a settled row for this long a step's message is lost: longer than its three 30 s retries, so never a second live chain. */
const STEP_LOST_MS = 300_000
/** Past two scheduled resumes (every 15 min) without a settled row: the batch does not get on by itself. */
export const BATCH_STUCK_MS = 45 * 60_000

/**
 * Batches whose step was started by an operator and then lost, claimed for whoever asks: the open screen (`batchId`) or
 * the schedule. The claim lasts 5 minutes and is shared, so both together still queue one step. It leaves `updated_at`
 * alone, which keeps saying when the batch last moved (`stuckBatches`).
 */
export function claimLostSteps(sql: SqlStorage, now: number, batchId: string | null = null): Array<{ id: string; kind: "check" | "dispatch" }> {
  return sql
    .exec<{ id: string; state: string }>(
      `UPDATE bulk_import_batches SET dispatch_lease_until = ?1 WHERE state IN ('checking','dispatching') AND updated_at < ?2
         AND COALESCE(dispatch_lease_until, 0) <= ?3 AND (?4 IS NULL OR id = ?4) RETURNING id, state`,
      now + STEP_LOST_MS,
      now - STEP_LOST_MS,
      now,
      batchId,
    )
    .toArray()
    .map((b) => ({ id: b.id, kind: b.state === "checking" ? ("check" as const) : ("dispatch" as const) }))
}

export function stuckBatches(sql: SqlStorage, now: number): number {
  return sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_import_batches WHERE state IN ('checking','dispatching') AND updated_at < ?", now - BATCH_STUCK_MS).one().n
}

/** Recomputes the batch counters and lifecycle state from its rows. */
export function refreshCounts(sql: SqlStorage, id: string, now: number): BatchRow | null {
  const c = sql
    .exec<{ total: number; ready: number; fix: number; pending: number; created: number }>(
      `SELECT COUNT(*) AS total, SUM(state = 'ready') AS ready, SUM(state = 'needs_fix') AS fix, SUM(state = 'pending') AS pending, SUM(state = 'created') AS created
       FROM bulk_import_rows WHERE batch_id = ? AND state != 'removed'`,
      id,
    )
    .one()
  const b = readBatch(sql, id)
  if (!b) return null
  let state: BulkState = b.state
  if (["draft", "checking", "ready"].includes(b.state)) state = (c.pending ?? 0) > 0 ? "checking" : (c.ready ?? 0) > 0 ? "ready" : "draft"
  sql.exec("UPDATE bulk_import_batches SET row_count = ?, ready_count = ?, failed_count = ?, state = ?, updated_at = ? WHERE id = ?", c.total ?? 0, (c.ready ?? 0) + (c.created ?? 0), c.fix ?? 0, state, now, id)
  return readBatch(sql, id)
}

export function createBatch(
  sql: SqlStorage,
  tenantId: string,
  p: { senderId: string; source: "manual" | "csv"; fileName: string | null; maskPreset: string; codFeeMode: string; serviceCode: string; actorId: string },
  rows: Array<{ raw: Record<string, string>; valid: ValidRow | null; errors: string[]; area?: { id: string; label: string } | null }>,
  now: number,
): BatchRow {
  const id = crypto.randomUUID()
  sql.exec(
    `INSERT INTO bulk_import_batches (id, tenant_id, sender_contact_id, source, file_name, mask_preset, cod_fee_mode, service_code, state, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'checking', ?, ?, ?)`,
    id,
    tenantId,
    p.senderId,
    p.source,
    p.fileName,
    p.maskPreset,
    p.codFeeMode,
    p.serviceCode,
    p.actorId,
    now,
    now,
  )
  rows.forEach((r, i) => insertRow(sql, id, i + 1, r, r.area ?? null))
  return refreshCounts(sql, id, now)!
}

function insertRow(sql: SqlStorage, batchId: string, rowNo: number, r: { raw: Record<string, string>; valid: ValidRow | null; errors: string[] }, area: { id: string; label: string } | null): void {
  const v = r.valid
  sql.exec(
    `INSERT INTO bulk_import_rows (batch_id, row_no, raw_json, recipient_name, recipient_phone, street, area_text, postal_code, content, weight_gram, length_cm, width_cm, height_cm,
       cod_goods_idr, declared_value_idr, note, errors_json, state)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(batch_id, row_no) DO UPDATE SET raw_json = excluded.raw_json, recipient_name = excluded.recipient_name, recipient_phone = excluded.recipient_phone,
       street = excluded.street, area_text = excluded.area_text, postal_code = excluded.postal_code, content = excluded.content, weight_gram = excluded.weight_gram,
       length_cm = excluded.length_cm, width_cm = excluded.width_cm, height_cm = excluded.height_cm, cod_goods_idr = excluded.cod_goods_idr,
       declared_value_idr = excluded.declared_value_idr, note = excluded.note, errors_json = excluded.errors_json, state = excluded.state,
       area_id = NULL, area_label = NULL, candidates_json = NULL, publish_shipping_idr = NULL, cod_fee_idr = NULL, counter_due_idr = NULL,
       cod_collection_total_idr = NULL, sender_cod_payable_idr = NULL, estimated_margin_idr = NULL,
       quote_json = NULL, quoted_at = NULL, service_code = NULL`,
    batchId,
    rowNo,
    JSON.stringify(r.raw),
    v?.name ?? r.raw.name ?? null,
    // Stored as contacts store it, also while the row still needs fixing: the 24-hour duplicate check joins on it.
    v?.phone ?? normalizePhone08(r.raw.phone) ?? r.raw.phone ?? null,
    v?.street ?? r.raw.street ?? null,
    v?.areaText ?? r.raw.areaText ?? null,
    v?.postalCode ?? null,
    v?.content ?? null,
    v?.weightGram ?? null,
    v?.dims?.lengthCm ?? null,
    v?.dims?.widthCm ?? null,
    v?.dims?.heightCm ?? null,
    v?.codGoodsIdr ?? 0,
    v?.declaredIdr ?? 0,
    v?.note ?? null,
    r.errors.length ? JSON.stringify(r.errors) : null,
    r.errors.length ? "needs_fix" : "pending",
  )
  // Kept on a row that still needs fixing too: its district is not chosen twice.
  if (area) sql.exec("UPDATE bulk_import_rows SET area_id = ?, area_label = ? WHERE batch_id = ? AND row_no = ?", area.id, area.label, batchId, rowNo)
}

/** Inline edit of one row (re-validated by the caller); a picked area skips matching. */
export function editRow(sql: SqlStorage, batchId: string, rowNo: number, r: { raw: Record<string, string>; valid: ValidRow | null; errors: string[] }, area: { id: string; label: string } | null, now: number): { ok: true } | { ok: false; error: BulkError } {
  const b = readBatch(sql, batchId)
  if (!b) return err(404, "BATCH_NOT_FOUND", "Paket Massal tidak ditemukan.")
  if (!["draft", "checking", "ready"].includes(b.state)) return err(409, "BATCH_LOCKED", "Kiriman Paket Massal ini sudah dibuat; baris tidak bisa diubah.")
  const cur = sql.exec<{ state: string; area_id: string | null; postal_code: string | null; raw_json: string; candidates_json: string | null }>("SELECT state, area_id, postal_code, raw_json, candidates_json FROM bulk_import_rows WHERE batch_id = ? AND row_no = ?", batchId, rowNo).toArray()[0]
  if (!cur || cur.state === "created" || cur.state === "removed") return err(404, "ROW_NOT_FOUND", "Baris tidak ditemukan.")
  insertRow(sql, batchId, rowNo, r, area)
  // The form sends the cells of the file: a postal code the district brought is not among them and stays with it. One that
  // was typed and is now cleared does not come back. A district picked from the list brings its own.
  const typed = Boolean((JSON.parse(cur.raw_json) as { postalCode?: string }).postalCode)
  const listed = area && area.id !== cur.area_id ? (JSON.parse(cur.candidates_json ?? "[]") as Array<{ id: string; postalCode: string | null }>).find((c) => c.id === area.id)?.postalCode : null
  const zip = area?.id === cur.area_id ? (typed ? null : cur.postal_code) : /^\d{5}$/.test(listed ?? "") ? listed : null
  if (area && zip) sql.exec("UPDATE bulk_import_rows SET postal_code = COALESCE(postal_code, ?) WHERE batch_id = ? AND row_no = ?", zip, batchId, rowNo)
  refreshCounts(sql, batchId, now)
  return { ok: true }
}

export function removeRow(sql: SqlStorage, batchId: string, rowNo: number, now: number): { ok: true } | { ok: false; error: BulkError } {
  const b = readBatch(sql, batchId)
  if (!b) return err(404, "BATCH_NOT_FOUND", "Paket Massal tidak ditemukan.")
  if (!["draft", "checking", "ready"].includes(b.state)) return err(409, "BATCH_LOCKED", "Kiriman Paket Massal ini sudah dibuat; baris tidak bisa diubah.")
  sql.exec("UPDATE bulk_import_rows SET state = 'removed' WHERE batch_id = ? AND row_no = ? AND state IN ('pending','needs_fix','ready')", batchId, rowNo)
  refreshCounts(sql, batchId, now)
  return { ok: true }
}

/** The saved contact a row becomes. The label prints the contact's name, so another name at the same phone and address is another contact. */
export function rowContact(sql: SqlStorage, r: Pick<BulkRow, "recipient_phone" | "recipient_name" | "street">, areaId: string | null): { id: string; address_note: string | null } | undefined {
  return sql
    .exec<{ id: string; address_note: string | null }>("SELECT id, address_note FROM recipient_contacts WHERE phone = ? AND name = ? COLLATE NOCASE AND mengantar_area_id = ? AND street_address = ? AND is_archived = 0 LIMIT 1", r.recipient_phone, r.recipient_name, areaId, r.street)
    .toArray()[0]
}

/**
 * The label prints the street with the patokan of the saved contact. In a batch of the outlet app a row that is then
 * longer than the label is fixed before its INV exists; a batch of the public API (`apikey:`, `mcp:`) keeps its own limits.
 */
function tooLongForLabel(sql: SqlStorage, batchId: string, rowNo: number, areaId: string): string[] {
  if (/^(?:apikey|mcp):/.test(readBatch(sql, batchId)?.created_by ?? "")) return []
  const r = sql.exec<BulkRow>("SELECT * FROM bulk_import_rows WHERE batch_id = ? AND row_no = ?", batchId, rowNo).one()
  const alone = rowTooLong(r.recipient_name, r.street)
  if (alone.length) return alone
  const { over } = labelAddress(r.street, rowContact(sql, r, areaId)?.address_note)
  return over ? [labelTooLong(over, "Alamat dan patokan di Kontak").replace(/\.$/, "")] : []
}

/** Result of server-side area match + quote for one pending row. */
export type RowCheck =
  | { kind: "ready"; areaId: string; areaLabel: string; postalCode?: string | null; serviceCode: string; P: number; F: number; due: number; C: number; payable: number; margin: number; quoteJson: string; quotedAt: number }
  | { kind: "needs_fix"; errors: string[]; candidates?: Array<{ id: string; label: string; postalCode: string | null }> }

export function applyCheck(sql: SqlStorage, batchId: string, rowNo: number, c: RowCheck, seen: Pick<BulkRow, "raw_json" | "area_id">, now: number): void {
  // A second answer for the same row (a message delivered twice) settles nothing: the batch did not move. Nor does an
  // answer about the row as it was before an edit: its price is not the price of what is stored now.
  if (!sql.exec("SELECT 1 FROM bulk_import_rows WHERE batch_id = ? AND row_no = ? AND state = 'pending' AND raw_json = ? AND area_id IS ?", batchId, rowNo, seen.raw_json, seen.area_id).toArray().length) return
  const long = c.kind === "ready" ? tooLongForLabel(sql, batchId, rowNo, c.areaId) : []
  if (long.length) c = { kind: "needs_fix", errors: long }
  if (c.kind === "ready") {
    sql.exec(
      `UPDATE bulk_import_rows SET state = 'ready', errors_json = NULL, candidates_json = NULL, area_id = ?, area_label = ?, postal_code = COALESCE(postal_code, ?), service_code = ?, publish_shipping_idr = ?, cod_fee_idr = ?,
         counter_due_idr = ?, cod_collection_total_idr = ?, sender_cod_payable_idr = ?, estimated_margin_idr = ?, quote_json = ?, quoted_at = ? WHERE batch_id = ? AND row_no = ? AND state = 'pending'`,
      c.areaId,
      c.areaLabel,
      c.postalCode ?? null,
      c.serviceCode,
      c.P,
      c.F,
      c.due,
      c.C,
      c.payable,
      c.margin,
      c.quoteJson,
      c.quotedAt,
      batchId,
      rowNo,
    )
  } else {
    sql.exec(
      "UPDATE bulk_import_rows SET state = 'needs_fix', errors_json = ?, candidates_json = ? WHERE batch_id = ? AND row_no = ? AND state = 'pending'",
      JSON.stringify(c.errors),
      c.candidates?.length ? JSON.stringify(c.candidates) : null,
      batchId,
      rowNo,
    )
  }
  refreshCounts(sql, batchId, now)
}

/** Row number → the first earlier row to the same recipient phone, among the rows that have no INV yet. */
export function repeatedRows(rows: Array<Pick<BulkRow, "row_no" | "recipient_phone" | "state">>): Map<number, number> {
  const first = new Map<string, number>()
  const out = new Map<number, number>()
  for (const r of rows) {
    const phone = r.state === "created" || r.state === "removed" ? null : normalizePhone08(r.recipient_phone)
    if (!phone) continue
    const at = first.get(phone)
    if (at === undefined) first.set(phone, r.row_no)
    else out.set(r.row_no, at)
  }
  return out
}

/** `outstanding` is what the batch payment records: INVs already paid on their own page are never collected again. */
export function totalsOf(rows: Array<BulkRow & { dispatch_state?: string | null; counter_payment_status?: string | null; not_owed?: number | null }>): { ongkir: number; codCollected: number; codFee: number; senderPayable: number; due: number; outstanding: number; estimated_margin_idr: number } {
  // Cancelled INVs (`Batalkan yang Belum Terbit`) and unpaid ones that take no counter payment (`payableWhere`) are not owed.
  const live = rows.filter((r) => (r.state === "ready" || r.state === "created") && r.dispatch_state !== "cancelled" && !r.not_owed)
  const sum = (f: (r: BulkRow) => number | null) => live.reduce((a, r) => a + (f(r) ?? 0), 0)
  return { ongkir: sum((r) => r.publish_shipping_idr), codCollected: sum((r) => r.cod_collection_total_idr), codFee: sum((r) => r.cod_fee_idr), senderPayable: sum((r) => r.sender_cod_payable_idr), due: sum((r) => r.counter_due_idr), outstanding: live.reduce((a, r) => a + (r.counter_payment_status === "unpaid" ? (r.counter_due_idr ?? 0) : 0), 0), estimated_margin_idr: sum((r) => r.estimated_margin_idr) }
}

/**
 * Atomic batch payment (spec 01 §2.5): one `mark_paid` per unpaid INV, idempotency key `<batch key>:<slug>`, all in
 * the caller's transaction — any refusal throws, so either every row commits or none does.
 */
export function payBatch(
  sql: SqlStorage,
  tenantId: string,
  p: { batchId: string; method: unknown; cashReceivedIdr?: unknown; expectedTotalIdr?: unknown; idempotencyKey: string; actorId: string; shiftId: string | null },
  now: number,
): { ok: true; value: { paid: number; totalIdr: number; changeIdr: number | null; replayed: boolean } } | { ok: false; error: BulkError | PaymentError } {
  const b = readBatch(sql, p.batchId)
  if (!b) return err(404, "BATCH_NOT_FOUND", "Paket Massal tidak ditemukan.")
  if (b.counter_payment_status === "paid") {
    if (b.payment_idempotency_key === p.idempotencyKey) return { ok: true, value: { paid: 0, totalIdr: 0, changeIdr: b.change_idr, replayed: true } }
    return err(409, "NOT_UNPAID", "Paket Massal ini sudah lunas.")
  }
  const slugs = sql
    .exec<{ slug: string; counter_due_idr: number }>(
      "SELECT s.slug, s.counter_due_idr FROM shipments s JOIN bulk_import_rows r ON r.shipment_slug = s.slug WHERE r.batch_id = ? AND s.counter_payment_status = 'unpaid' AND " + payableWhere("s") + " ORDER BY r.row_no",
      p.batchId,
    )
    .toArray()
  if (slugs.length === 0) return err(409, "NOTHING_TO_PAY", "Tidak ada kiriman yang perlu dibayar di Paket Massal ini.")
  const total = slugs.reduce((a, s) => a + s.counter_due_idr, 0)
  // One INV of the batch may have been re-quoted since the total was shown: never record another amount than that one.
  if (p.expectedTotalIdr !== undefined && p.expectedTotalIdr !== total) return err(409, "AMOUNT_CHANGED", "Total tagihan Paket Massal sudah berubah, pembayaran belum dicatat. Periksa total terbaru lalu tekan lagi.")
  const method = p.method as PayMethod
  let change: number | null = null
  let cash: number | null = null
  if (method === "tunai") {
    cash = typeof p.cashReceivedIdr === "number" ? p.cashReceivedIdr : Number(p.cashReceivedIdr)
    if (!Number.isSafeInteger(cash) || cash < total) return err(422, "CASH_TOO_LOW", "Uang diterima kurang dari total tagihan Paket Massal.")
    change = cash - total
  }
  for (const s of slugs) {
    // Per-INV receipts carry no cash/change (the batch holds those); tunai `cashReceivedIdr` = the row's due.
    const r = markPaid(sql, tenantId, { slug: s.slug, method, cashReceivedIdr: s.counter_due_idr, idempotencyKey: `${p.idempotencyKey}:${s.slug}`, actorId: p.actorId, shiftId: p.shiftId }, now)
    if (!r.ok) throw new BatchPaymentAbort(r.error)
    sql.exec("UPDATE counter_receipts SET bulk_batch_id = ?, cash_received_idr = NULL, change_idr = NULL WHERE id = ?", p.batchId, r.value.id)
  }
  sql.exec("UPDATE bulk_import_batches SET counter_payment_status = 'paid', payment_idempotency_key = ?, cash_received_idr = ?, change_idr = ?, updated_at = ? WHERE id = ?", p.idempotencyKey, cash, change, now, p.batchId)
  return { ok: true, value: { paid: slugs.length, totalIdr: total, changeIdr: change, replayed: false } }
}

/** Thrown inside the batch-payment transaction to roll every receipt back. */
export class BatchPaymentAbort extends Error {
  constructor(readonly error: PaymentError) {
    super(error.code)
  }
}

/** A batch in `Riwayat Massal`; paid and unpaid count its INVs, because one paid singly never touches the batch flag. */
export type ShownBatch = Omit<BatchRow, "sender_contact_id"> & { sender_contact_id: string | null }
export type ShownSender = { id: string | null; name: string | null; phone: string | null; brand: string | null }
export type BatchListRow = ShownBatch & { sender_name: string | null; total_due_idr: number; paid_count: number; unpaid_count: number }

export type BatchList = { items: BatchListRow[]; total: number }

/** An INV `s` of a masked batch that left the counter (the same rule as `listing`): only its printed sender may be shown (ADR-0005). */
const MASKED_INV = "s.mask_preset IS NOT NULL AND s.mask_preset != 'standar_gerai' AND s.dispatch_state NOT IN ('draft','failed')"
const PRINTED_NAME = "json_extract(s.mask_snapshot_json, '$.sender.name')"
/** `{"name": …}` of the sender printed on such an INV of the batch (`null` when it has none); NULL while the true sender may be shown. */
const printedSender = (batchId: string) => `(SELECT json_object('name', ${PRINTED_NAME}) FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug WHERE r.batch_id = ${batchId} AND ${MASKED_INV} ORDER BY ${PRINTED_NAME} IS NULL LIMIT 1)`
const printedName = (json: string) => (JSON.parse(json) as { name: string | null }).name

/**
 * The batch and its sender as the screens may show them. Once an INV of a masked batch is issued, the true sender is
 * read only through the audited `Lihat Pengirim Asli` of that INV: no contact id, name or phone here.
 */
export function shownSender(sql: SqlStorage, batch: BatchRow, sender: { id: string; true_name: string; true_phone: string; display_brand_name: string | null } | null): { batch: ShownBatch; sender: ShownSender | null } {
  const { printed } = sql.exec<{ printed: string | null }>(`SELECT ${printedSender("?")} AS printed`, batch.id).one()
  if (printed) return { batch: { ...batch, sender_contact_id: null }, sender: { id: null, name: printedName(printed), phone: null, brand: null } }
  return { batch, sender: sender ? { id: sender.id, name: sender.true_name, phone: sender.true_phone, brand: sender.display_brand_name } : null }
}

/** The newest batches and how many there are, so the screen can say when older ones are left out. */
export function listBatches(sql: SqlStorage, limit = 200): BatchList {
  const items = sql
    .exec<BatchRow & Omit<BatchListRow, keyof BatchRow> & { printed: string | null }>(
      `SELECT b.*, s.true_name AS sender_name, ${printedSender("b.id")} AS printed,
         (SELECT COALESCE(SUM(r.counter_due_idr), 0) FROM bulk_import_rows r LEFT JOIN shipments s2 ON s2.slug = r.shipment_slug
           WHERE r.batch_id = b.id AND r.state IN ('ready','created') AND COALESCE(s2.dispatch_state, '') != 'cancelled'
             AND NOT COALESCE(s2.counter_payment_status = 'unpaid' AND NOT ${payableWhere("s2")}, 0)) AS total_due_idr,
         (SELECT COUNT(*) FROM bulk_import_rows r JOIN shipments s3 ON s3.slug = r.shipment_slug WHERE r.batch_id = b.id AND s3.dispatch_state != 'cancelled' AND s3.counter_payment_status = 'paid') AS paid_count,
         (SELECT COUNT(*) FROM bulk_import_rows r JOIN shipments s4 ON s4.slug = r.shipment_slug WHERE r.batch_id = b.id AND s4.counter_payment_status = 'unpaid' AND ${payableWhere("s4")}) AS unpaid_count
       FROM bulk_import_batches b LEFT JOIN sender_contacts s ON s.id = b.sender_contact_id ORDER BY b.created_at DESC LIMIT ?`,
      Math.min(200, limit),
    )
    .toArray()
    .map(({ printed, ...b }) => (printed ? { ...b, sender_contact_id: null, sender_name: printedName(printed) } : b))
  return { items, total: sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_import_batches").one().n }
}
