// Counter payment record (DEC-220, spec 03 §1.1). The outlet collects the money itself; this only records it.
// Every monetary event appends a `counter_receipts` row in the same transaction as the shipment projection; an
// idempotency key makes a double tap return the first receipt.
import { cancelOnly, cancelOnlyWhere, latestQuote, refusedOrderOpen } from "../dispatch"

/** Counter payment methods the server accepts (spec 03 §1.1). */
const PAY_METHODS = ["qris", "tunai", "transfer"] as const
export type PayMethod = (typeof PAY_METHODS)[number]
/** `deposit` is retired: a receipt recorded before the removal still counts, prints and can be voided. */
export type ReceiptMethod = PayMethod | "deposit"
export type PaymentError = { code: string; message: string; status: number }

export interface Receipt {
  id: string
  shipment_slug: string
  event: "mark_paid" | "void_payment" | "sender_cod_payout" | "void_sender_payout"
  direction: "in" | "out"
  amount_idr: number
  method: ReceiptMethod
  cash_received_idr: number | null
  change_idr: number | null
  shift_id: string | null
  actor_user_id: string
  reason: string | null
  voids_receipt_id: string | null
  idempotency_key: string
  created_at: number
}

const err = (status: number, code: string, message: string): { ok: false; error: PaymentError } => ({ ok: false, error: { status, code, message } })

/** The INV has an order at Mengantar, or may have one. Back in draft it keeps the `provider_status` of an order that is gone. */
const HAS_ORDER = ["issued", "provider_unpaid_hold", "reconciliation_needed"]
/** The INV can only be cancelled (`cancelOnly`), or the courier cancelled its order (alias `a`): no parcel leaves under it, so nothing is owed. */
export const courierRefusedWhere = (a: string) =>
  `(${cancelOnlyWhere(a)} OR (${a}.dispatch_state IN (${HAS_ORDER.map((s) => `'${s}'`).join(",")}) AND ${a}.provider_status IS 'cancelled'))`
/**
 * What a payment at the counter may be recorded for (alias `a`; `markPaid` enforces it, lists and batch bills use it):
 * not a cancelled INV, not one whose cancel or issue is still running or unknown, not one that can only be cancelled
 * (`cancelOnly`: refused by the courier, its order deleted, or released by the owner) or that the courier cancelled.
 * An INV paid before its issue became unknown keeps its receipt: this only decides what is still collected.
 */
export const payableWhere = (a: string) =>
  `(${a}.dispatch_state NOT IN ('cancelled','cancel_in_flight','cancel_unknown','issuing_in_flight','reconciliation_needed') AND NOT ${courierRefusedWhere(a)})`

function existing(sql: SqlStorage, key: string): Receipt | null {
  return (sql.exec("SELECT * FROM counter_receipts WHERE idempotency_key = ?", key).toArray()[0] as unknown as Receipt) ?? null
}

/** `unpaid` → `paid` with a `mark_paid` receipt (spec 03 §1.1). Call inside `transactionSync`. */
export function markPaid(
  sql: SqlStorage,
  tenantId: string,
  p: { slug: string; method: unknown; cashReceivedIdr?: unknown; expectedDueIdr?: unknown; note?: unknown; idempotencyKey: string; actorId: string; shiftId: string | null },
  now: number,
): { ok: true; value: Receipt; replayed: boolean } | { ok: false; error: PaymentError } {
  const prior = existing(sql, p.idempotencyKey)
  if (prior) {
    if (prior.shipment_slug !== p.slug || prior.event !== "mark_paid") return err(409, "IDEMPOTENCY_KEY_REUSED", "Permintaan ini sudah dipakai untuk transaksi lain.")
    // A late retry of a payment that was voided meanwhile records nothing, so it must not answer as paid.
    if (sql.exec("SELECT 1 FROM counter_receipts WHERE voids_receipt_id = ?", prior.id).toArray().length > 0) return err(409, "PAYMENT_VOIDED", "Pembayaran ini sudah dibatalkan. Muat ulang halaman, lalu catat pembayaran baru.")
    return { ok: true, value: prior, replayed: true }
  }
  const s = sql.exec<{ counter_payment_status: string; counter_due_idr: number; dispatch_state: string; mengantar_order_code: string | null; dispatch_error: string | null; provider_status: string | null }>("SELECT counter_payment_status, counter_due_idr, dispatch_state, mengantar_order_code, dispatch_error, provider_status FROM shipments WHERE slug = ?", p.slug).toArray()[0]
  if (!s) return err(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
  if (s.dispatch_state === "cancelled") return err(409, "SHIPMENT_CANCELLED", "Kiriman sudah dibatalkan.")
  // The parcel may already be deleted at Mengantar: no money is taken until the cancel is settled one way or the other.
  if (s.dispatch_state === "cancel_in_flight" || s.dispatch_state === "cancel_unknown") return err(409, "CANCEL_UNRESOLVED", `Pembatalan INV ${p.slug.toUpperCase()} belum pasti, pembayaran belum dicatat. Buka halaman kiriman dan selesaikan pembatalannya dulu.`)
  // Whether a parcel leaves under this INV is not known yet (the issue runs, or its answer is being read back): no
  // money is taken until it is, like `cancelShipment` refuses the cancel. A retry of a payment recorded before is
  // answered above.
  // An INV paid before says so (`NOT_UNPAID` below), not that its payment was not recorded.
  if (s.counter_payment_status === "unpaid" && (s.dispatch_state === "issuing_in_flight" || s.dispatch_state === "reconciliation_needed")) return err(409, "DISPATCH_UNRESOLVED", `Penerbitan resi INV ${p.slug.toUpperCase()} belum pasti, pembayaran belum dicatat. Tunggu pemeriksaan selesai, lalu catat pembayarannya.`)
  // The courier refused this INV for good (spec 01 §3), or its order was deleted at Mengantar: no money is taken for a
  // parcel that cannot leave under it.
  if (cancelOnly(s)) return { ok: false, error: refusedOrderOpen(s.dispatch_error) }
  // Money is never recorded for an INV that cannot be issued as priced: an unissued INV whose quote expired is re-quoted
  // first (`requote`). Once the order exists at Mengantar the quote is settled and its age no longer matters.
  if (s.counter_payment_status === "unpaid" && ["draft", "failed"].includes(s.dispatch_state)) {
    const q = latestQuote(sql, p.slug)
    if (q && q.expires_at < now) return err(409, "QUOTE_EXPIRED", `Ongkir INV ${p.slug.toUpperCase()} sudah kedaluwarsa, pembayaran belum dicatat. Buka halaman kiriman dan hitung ulang ongkir dulu.`)
  }
  if (s.counter_payment_status !== "unpaid") return err(409, "NOT_UNPAID", s.counter_payment_status === "paid" ? "Kiriman ini sudah lunas." : "Kiriman ini tidak perlu dibayar di loket.")
  // The parcel will not travel under this resi, so nothing is owed for it.
  if (HAS_ORDER.includes(s.dispatch_state) && s.provider_status === "cancelled") return err(409, "COURIER_CANCELLED", "Ekspedisi sudah membatalkan kiriman ini. Pembayaran tidak dicatat.")
  // The amount the operator saw and collected: a re-quote from another screen may have changed the bill meanwhile.
  if (p.expectedDueIdr !== undefined && p.expectedDueIdr !== s.counter_due_idr) return err(409, "AMOUNT_CHANGED", `Tagihan INV ${p.slug.toUpperCase()} sudah berubah, pembayaran belum dicatat. Buka halaman kiriman dan periksa tagihan terbaru.`)
  const method = p.method as PayMethod
  if (!PAY_METHODS.includes(method)) return err(422, "INVALID_METHOD", "Pilih cara bayar: QRIS gerai, Tunai, atau Transfer.")
  let cash: number | null = null
  let change: number | null = null
  if (method === "tunai") {
    cash = typeof p.cashReceivedIdr === "number" ? p.cashReceivedIdr : Number(p.cashReceivedIdr)
    if (!Number.isSafeInteger(cash) || cash < s.counter_due_idr) return err(422, "CASH_TOO_LOW", "Uang diterima kurang dari total tagihan.")
    change = cash - s.counter_due_idr
  }
  const id = crypto.randomUUID()
  sql.exec(
    `INSERT INTO counter_receipts (id, tenant_id, shipment_slug, event, direction, amount_idr, method, cash_received_idr, change_idr, shift_id, actor_user_id, idempotency_key, created_at)
     VALUES (?, ?, ?, 'mark_paid', 'in', ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    tenantId,
    p.slug,
    s.counter_due_idr,
    method,
    cash,
    change,
    p.shiftId,
    p.actorId,
    p.idempotencyKey,
    now,
  )
  const note = typeof p.note === "string" ? p.note.trim().slice(0, 120) || null : null
  sql.exec(
    "UPDATE shipments SET counter_payment_status = 'paid', counter_payment_method = ?, counter_paid_at = ?, counter_paid_by = ?, counter_paid_shift_id = ?, counter_payment_note = ?, counter_total_paid_idr = counter_total_paid_idr + ?, updated_at = ? WHERE slug = ?",
    method,
    now,
    p.actorId,
    p.shiftId,
    note,
    s.counter_due_idr,
    now,
    p.slug,
  )
  return { ok: true, value: existing(sql, p.idempotencyKey)!, replayed: false }
}

/** `paid` → `unpaid` with a negative receipt in the current shift (owner; Kasir only in the same open shift). */
export function voidPayment(
  sql: SqlStorage,
  tenantId: string,
  p: { slug: string; reason: unknown; idempotencyKey: string; actorId: string; role: "gerai_admin" | "cashier"; shiftId: string | null },
  now: number,
): { ok: true; value: Receipt; replayed: boolean } | { ok: false; error: PaymentError } {
  const prior = existing(sql, p.idempotencyKey)
  if (prior) return prior.shipment_slug === p.slug && prior.event === "void_payment" ? { ok: true, value: prior, replayed: true } : err(409, "IDEMPOTENCY_KEY_REUSED", "Permintaan ini sudah dipakai untuk transaksi lain.")
  const reason = typeof p.reason === "string" ? p.reason.trim() : ""
  if (reason.length < 3 || reason.length > 200) return err(422, "REASON_REQUIRED", "Tulis alasan pembatalan pembayaran.")
  const s = sql.exec<{ counter_payment_status: string }>("SELECT counter_payment_status FROM shipments WHERE slug = ?", p.slug).toArray()[0]
  if (!s) return err(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
  if (s.counter_payment_status !== "paid") return err(409, "NOT_PAID", "Kiriman ini belum lunas.")
  const paid = sql.exec<Receipt & Record<string, SqlStorageValue>>("SELECT * FROM counter_receipts WHERE shipment_slug = ? AND event = 'mark_paid' AND id NOT IN (SELECT voids_receipt_id FROM counter_receipts WHERE voids_receipt_id IS NOT NULL) ORDER BY created_at DESC LIMIT 1", p.slug).toArray()[0]
  if (!paid) return err(409, "NOT_PAID", "Kiriman ini belum lunas.")
  if (p.role === "cashier" && (!p.shiftId || paid.shift_id !== p.shiftId)) return err(403, "OWNER_REQUIRED", "Hanya pemilik gerai yang bisa membatalkan pembayaran ini. Minta pemilik membuka INV ini lalu menekan Batalkan Pembayaran.")
  const id = crypto.randomUUID()
  sql.exec(
    `INSERT INTO counter_receipts (id, tenant_id, shipment_slug, event, direction, amount_idr, method, shift_id, actor_user_id, reason, voids_receipt_id, idempotency_key, created_at)
     VALUES (?, ?, ?, 'void_payment', 'out', ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    tenantId,
    p.slug,
    paid.amount_idr,
    paid.method,
    p.shiftId,
    p.actorId,
    reason,
    paid.id,
    p.idempotencyKey,
    now,
  )
  sql.exec(
    "UPDATE shipments SET counter_payment_status = 'unpaid', counter_payment_method = NULL, counter_paid_at = NULL, counter_paid_by = NULL, counter_paid_shift_id = NULL, counter_total_paid_idr = counter_total_paid_idr - ?, updated_at = ? WHERE slug = ?",
    paid.amount_idr,
    now,
    p.slug,
  )
  return { ok: true, value: existing(sql, p.idempotencyKey)!, replayed: false }
}

export function receiptsFor(sql: SqlStorage, slug: string): Receipt[] {
  return sql.exec("SELECT * FROM counter_receipts WHERE shipment_slug = ? ORDER BY created_at", slug).toArray() as unknown as Receipt[]
}
