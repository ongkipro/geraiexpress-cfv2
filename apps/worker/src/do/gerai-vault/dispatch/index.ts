// Checkout and dispatch (TASK-304, ADR-0004 §1, spec 03 §1, spec 02 §3.3). Synchronous SQL helpers used by the vault
// RPCs inside `transactionSync`; the network call happens between two transactions:
//   1. journal `in_flight` + shipment `issuing_in_flight` (commit)
//   2. Mengantar `POST /order` with `idempotencyKey` (15 s timeout)
//   3. record the outcome (commit): issued / provider_unpaid_hold / failed / reconciliation_needed (ambiguous)
// An ambiguous outcome is never retried blindly: `reconcileDispatch` reads back by `destinationMark` (the INV).
import { labelAddress, labelName, labelTooLong } from "@gx/domain/contacts"
import { isQuoteDrift } from "@gx/domain/money"
import { redactString } from "@gx/telemetry"
import { type CreateOrderInput, type OrderItem, type PickupVolume } from "@gx/mengantar-sdk"
import { readShipment, setDispatchStatus, setTimer, markIssued, type ShipmentRow } from "../status"
import { usableRecipient, usableSender, type RecipientRow, type SenderRow } from "../contacts"
import { acceptBatchPay, ACCESS_COPY, isAccessCode, REJECTED_PREFIX, RELEASED_COPY, UNRECOGNIZED_COPY } from "./cause"

export type DispatchError = { status: number; code: string; message: string; fields?: Record<string, string> }

export type QuoteRow = {
  id: string
  shipment_slug: string
  origin_area_id: string
  destination_area_id: string
  cod_fee_mode: string
  actual_weight_gram: number
  length_cm: number | null
  width_cm: number | null
  height_cm: number | null
  billable_weight_gram: number
  provider_weight_kg_text: string
  courier_code: string
  service_code: string
  service_class: string
  publish_shipping_idr: number
  provider_net_shipping_idr: number
  effective_gerai_cost_idr: number
  insurance_fee_idr: number | null
  declared_value_idr: number
  is_dangerous_goods: number
  cod_fee_idr: number
  cod_goods_amount_idr: number
  cod_collection_total_idr: number
  counter_due_idr: number
  sender_cod_payable_idr: number
  expected_provider_cod_credit_idr: number
  packing_addon_idr: number
  estimated_margin_idr: number
  counter_service_fee_idr: number
  promo_discount_idr: number
  quoted_at: number
  expires_at: number
}

/**
 * The quote an INV is bound to: the shipment's `quote_snapshot_id` once the draft exists (authoritative even when an
 * older quote finished freezing last), otherwise the newest frozen quote for the slug (draft creation). A quote read for
 * another pickup area is over as well: the owner moved the outlet, and the parcel would leave the new area at the old
 * price. Every age check then asks for a re-quote, before any money.
 */
export function latestQuote(sql: SqlStorage, slug: string): QuoteRow | null {
  const q =
    sql.exec<QuoteRow>("SELECT q.* FROM shipments s JOIN quote_snapshots q ON q.id = s.quote_snapshot_id WHERE s.slug = ?", slug).toArray()[0] ??
    sql.exec<QuoteRow>("SELECT * FROM quote_snapshots WHERE shipment_slug = ? ORDER BY quoted_at DESC, rowid DESC LIMIT 1", slug).toArray()[0]
  if (!q) return null
  return movedOrigin(sql, q.origin_area_id) ? { ...q, expires_at: Math.min(q.expires_at, q.quoted_at) } : q
}

export const QUOTE_EXPIRED: DispatchError = { status: 409, code: "QUOTE_EXPIRED", message: "Ongkir sudah kedaluwarsa. Cek ongkir lagi." }

/** True when the gerai's pickup point is now in another area than the one the price was read for. */
export function movedOrigin(sql: SqlStorage, originAreaId: string): boolean {
  const area = sql.exec<{ a: string | null }>("SELECT mengantar_area_id AS a FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]?.a
  return Boolean(area) && area !== originAreaId
}

/** Creates the INV draft from its frozen quote (idempotent: an existing draft is returned). */
export function ensureDraft(sql: SqlStorage, tenantId: string, slug: string, actorId: string, now: number): { ok: true; value: ShipmentRow } | { ok: false; error: DispatchError } {
  const cur = readShipment(sql, slug)
  if (cur) return { ok: true, value: cur }
  const q = latestQuote(sql, slug)
  if (!q) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
  sql.exec(
    `INSERT INTO shipments (tenant_id, slug, courier_code, service_code, is_cargo, cod_fee_mode, status, dispatch_state, quote_snapshot_id, created_by_user_id,
       publish_shipping_idr, gerai_shipping_cost_idr, packing_addon_idr, insurance_fee_idr, cod_goods_amount_idr, cod_service_fee_idr, cod_collection_total_idr,
       counter_due_idr, expected_provider_cod_credit_idr, sender_cod_payable_idr, actual_weight_gram, billable_weight_gram, counter_payment_status, index_version, created_at, updated_at,
       counter_service_fee_idr, promo_discount_idr)
     VALUES (?, ?, ?, ?, ?, ?, 'draft', 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    tenantId,
    slug,
    q.courier_code,
    q.service_code,
    q.service_class === "cargo" ? 1 : 0,
    q.cod_fee_mode,
    q.id,
    actorId,
    q.publish_shipping_idr,
    q.effective_gerai_cost_idr,
    q.packing_addon_idr,
    q.insurance_fee_idr,
    q.cod_goods_amount_idr,
    q.cod_fee_idr,
    q.cod_collection_total_idr,
    q.counter_due_idr,
    q.expected_provider_cod_credit_idr,
    q.sender_cod_payable_idr,
    q.actual_weight_gram,
    q.billable_weight_gram,
    q.counter_due_idr === 0 ? "not_required" : "unpaid",
    now,
    now,
    q.counter_service_fee_idr ?? 0,
    q.promo_discount_idr ?? 0,
  )
  // An INV that started as a mini-site QR pre-booking or Partner API / MCP call keeps its entry channel (dashboard "Sumber order").
  sql.exec("UPDATE shipments SET entry_channel = 'minisite_qr' WHERE slug = ? AND EXISTS (SELECT 1 FROM minisite_drafts WHERE slug = ?)", slug, slug)
  sql.exec("UPDATE shipments SET entry_channel = 'api_mcp' WHERE slug = ? AND entry_channel = 'counter_pos' AND EXISTS (SELECT 1 FROM inv_slugs WHERE slug = ? AND purpose = 'api')", slug, slug)
  return { ok: true, value: readShipment(sql, slug)! }
}

const RECENT_INV_MS = 24 * 3_600_000
/**
 * An INV that may make a new parcel a repeat: made in the last 24 hours, not cancelled, and not a quote left behind at
 * the counter (an unpaid draft outside Paket Massal). An issued masked INV matches whoever its sender is, so the answer
 * never tells who really sent it (ADR-0005 §2). Binds: since, sender contact id.
 */
const RECENT_INV = `s.created_at > ? AND s.dispatch_state != 'cancelled' AND s.status != 'cancelled'
  AND NOT (s.dispatch_state = 'draft' AND s.bulk_batch_id IS NULL AND s.counter_payment_status != 'paid')
  AND (s.sender_contact_id = ? OR (s.mask_preset IS NOT NULL AND s.mask_preset != 'standar_gerai' AND s.dispatch_state NOT IN ('draft','failed')))`

/** Counter: newest INVs for this recipient's phone. A few, so the screen can leave out the INV it is making itself. */
export function recentInvs(sql: SqlStorage, senderId: string, recipientId: string, now: number): string[] {
  return sql
    .exec<{ slug: string }>(
      `SELECT s.slug FROM recipient_contacts c CROSS JOIN shipments s ON s.recipient_contact_id = c.id
       WHERE c.phone = (SELECT phone FROM recipient_contacts WHERE id = ?) AND c.phone != '' AND ${RECENT_INV} ORDER BY s.created_at DESC LIMIT 3`,
      recipientId,
      now - RECENT_INV_MS,
      senderId,
    )
    .toArray()
    .map((r) => r.slug)
}

/** Paket Massal: row number → newest such INV of another batch or the counter, for the rows that have no INV yet. */
export function recentInvsOfBatch(sql: SqlStorage, batchId: string, senderId: string, now: number): Map<number, string> {
  const rows = sql
    .exec<{ row_no: number; slug: string; at: number }>(
      `SELECT r.row_no, s.slug, MAX(s.created_at) AS at FROM bulk_import_rows r CROSS JOIN recipient_contacts c ON c.phone = r.recipient_phone CROSS JOIN shipments s ON s.recipient_contact_id = c.id
       WHERE r.batch_id = ? AND r.state IN ('pending','needs_fix','ready') AND s.bulk_batch_id IS NOT ? AND c.phone != '' AND ${RECENT_INV} GROUP BY r.row_no`,
      batchId,
      batchId,
      now - RECENT_INV_MS,
      senderId,
    )
    .toArray()
  return new Map(rows.map((r) => [r.row_no, r.slug]))
}

/**
 * Attaches sender/recipient/contents to a draft; immutable identity snapshots are taken at dispatch. `counter`: the
 * outlet app, which refuses a new recipient whose name or address is longer than the label. One already on the draft stays
 * (an INV made before the limit or by the public API can still be issued).
 */
export function setParties(sql: SqlStorage, slug: string, p: { senderId?: unknown; recipientId?: unknown; content?: unknown; prohibitedAck?: unknown; maskPreset?: unknown; quantity?: unknown; deliveryInstruction?: unknown }, now: number, counter = false): DispatchError | null {
  const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; recipient_contact_id?: string | null }) | null
  if (!s) return { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." }
  if (s.dispatch_state !== "draft" && s.dispatch_state !== "failed") return { status: 409, code: "ALREADY_ISSUED", message: "Kiriman sudah diproses; data tidak bisa diubah." }
  // An order exists (or existed) at Mengantar under this INV with these parties: it can only be cancelled.
  const lock = s as ShipmentRow & { mengantar_order_code?: string | null; dispatch_error?: string | null }
  if (lock.mengantar_order_code || cancelOnly(lock)) return refusedOrderOpen(lock.dispatch_error)
  const fields: Record<string, string> = {}
  const sender = typeof p.senderId === "string" ? usableSender(sql, p.senderId) : null
  if (p.senderId !== undefined && !sender) fields.senderId = "Pilih pengirim dari Kontak."
  const recipient = typeof p.recipientId === "string" ? usableRecipient(sql, p.recipientId) : null
  if (p.recipientId !== undefined && !recipient) fields.recipientId = "Pilih penerima dari Kontak."
  // DEC-251 Sol R2-1: the recipient must live in the quoted district — checked here, before any counter payment, so a
  // recipient whose area changed while the quote was being frozen is refused at `/parties`, not after the money.
  if (recipient) {
    const q = latestQuote(sql, slug)
    if (q && recipient.mengantar_area_id !== q.destination_area_id) fields.recipientId = "Kecamatan penerima berbeda dengan tujuan ongkir. Cek ongkir lagi."
    if (counter && recipient.id !== s.recipient_contact_id) {
      const name = labelName(recipient.name).over
      const over = name || labelAddress(recipient.street_address, recipient.address_note).over
      if (over) fields.recipientId = `${labelTooLong(over, name ? "Nama penerima" : "Alamat penerima")} Ubah di Kontak.`
    }
  }
  const content = typeof p.content === "string" ? p.content.trim().replace(/\s+/g, " ") : undefined
  if (content !== undefined && (content.length < 3 || content.length > 100 || /<|>|https?:\/\//i.test(content))) fields.content = "Isi paket 3–100 huruf, tanpa tautan."
  const preset = p.maskPreset === undefined ? undefined : ["standar_gerai", "dropship_toko", "privasi_penerima_cod", "full_nama_gerai"].includes(String(p.maskPreset)) ? String(p.maskPreset) : null
  if (preset === null) fields.maskPreset = "Preset label tidak dikenal."
  // DEC-238: `orders[].quantity` (items in the parcel) and `orders[].deliveryInstruction` (note for the courier).
  const qty = p.quantity === undefined || p.quantity === null || p.quantity === "" ? undefined : Number(p.quantity)
  if (qty !== undefined && (!Number.isSafeInteger(qty) || qty < 1 || qty > 999)) fields.quantity = "Jumlah barang 1–999."
  const note = typeof p.deliveryInstruction === "string" ? p.deliveryInstruction.trim().replace(/\s+/g, " ") : p.deliveryInstruction == null ? undefined : null
  if (note === null || (note !== undefined && (note.length > 120 || /<|>|https?:\/\//i.test(note)))) fields.deliveryInstruction = "Instruksi kurir maksimal 120 huruf, tanpa tautan."
  if (Object.keys(fields).length) return { status: 422, code: "INVALID_PARTIES", message: Object.values(fields)[0]!, fields }
  sql.exec(
    `UPDATE shipments SET sender_contact_id = COALESCE(?, sender_contact_id), recipient_contact_id = COALESCE(?, recipient_contact_id),
       content_declaration_text = COALESCE(?, content_declaration_text), mask_preset = COALESCE(?, mask_preset),
       item_quantity = COALESCE(?, item_quantity), delivery_instruction = CASE WHEN ? THEN NULLIF(?, '') ELSE delivery_instruction END,
       prohibited_ack_at = CASE WHEN ? THEN ? ELSE prohibited_ack_at END, updated_at = ? WHERE slug = ?`,
    sender?.id ?? null,
    recipient?.id ?? null,
    content ?? null,
    preset ?? null,
    qty ?? null,
    note !== undefined ? 1 : 0,
    note ?? null,
    p.prohibitedAck === true ? 1 : 0,
    now,
    now,
    slug,
  )
  return null
}

export const REFUSED_ORDER_OPEN: DispatchError = { status: 409, code: "REFUSED_ORDER_OPEN", message: "Kurir sudah menolak INV ini. Batalkan INV ini, lalu buat kiriman baru dengan kurir lain." }
/** Stored as `dispatch_error` on an INV whose recorded order was deleted at Mengantar (DEC-337); its refusals say the same. */
export const ORDER_DELETED_COPY = "Kiriman ini sudah dihapus di Mengantar. Batalkan INV ini, lalu buat kiriman baru."
export { RELEASED_COPY }
/**
 * A failed INV that can only be cancelled: it keeps the order number of a refused or deleted order, or the owner
 * released it. No issue (its key may have created an order nobody found), no payment, no new quote, no new parties.
 */
export const cancelOnly = (s: { dispatch_state?: unknown; mengantar_order_code?: unknown; dispatch_error?: unknown } | null | undefined): boolean =>
  s?.dispatch_state === "failed" && (!!s.mengantar_order_code || s.dispatch_error === RELEASED_COPY)
/** `cancelOnly` as SQL over the shipment alias `a`. */
export const cancelOnlyWhere = (a: string) => `(${a}.dispatch_state = 'failed' AND (${a}.mengantar_order_code IS NOT NULL OR IFNULL(${a}.dispatch_error, '') = '${RELEASED_COPY}'))`
/** Why a cancel-only INV takes no issue, payment, quote or parties: by the reason stored on it. */
export const refusedOrderOpen = (dispatchError: unknown): DispatchError =>
  dispatchError === ORDER_DELETED_COPY || dispatchError === RELEASED_COPY ? { ...REFUSED_ORDER_OPEN, message: dispatchError } : REFUSED_ORDER_OPEN

export const NO_BRAND = "Dropship Toko butuh nama toko di data pengirim."

/** Everything dispatch needs, or the first Indonesian reason it cannot run yet. */
export function readyToDispatch(sql: SqlStorage, slug: string, now: number): { ok: true; s: ShipmentRow & Record<string, SqlStorageValue>; q: QuoteRow; sender: SenderRow; recipient: RecipientRow } | { ok: false; error: DispatchError } {
  const s = readShipment(sql, slug) as (ShipmentRow & Record<string, SqlStorageValue>) | null
  if (!s) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
  // The order may still exist at Mengantar, and a refused cancel puts the INV back to `failed`: settled first.
  if (s.dispatch_state === "cancel_in_flight" || s.dispatch_state === "cancel_unknown") return { ok: false, error: { status: 409, code: "CANCEL_UNRESOLVED", message: "Pembatalan INV ini belum pasti, jadi resinya tidak diterbitkan. Buka halaman kiriman dan selesaikan pembatalannya dulu." } }
  // The refused order still exists at Mengantar under this INV: a second one would make every read-back ambiguous.
  if (s.mengantar_order_code || cancelOnly(s)) return { ok: false, error: refusedOrderOpen(s.dispatch_error) }
  const q = latestQuote(sql, slug)
  if (!q) return { ok: false, error: { status: 409, code: "NO_QUOTE", message: "Ongkir belum dihitung." } }
  if (q.expires_at < now) return { ok: false, error: QUOTE_EXPIRED }
  const sender = s.sender_contact_id ? usableSender(sql, String(s.sender_contact_id)) : null
  const recipient = s.recipient_contact_id ? usableRecipient(sql, String(s.recipient_contact_id)) : null
  const fields: Record<string, string> = {}
  if (!sender) fields.senderId = "Pilih pengirim."
  if (!recipient) fields.recipientId = "Pilih penerima."
  if (!s.content_declaration_text) fields.content = "Isi paket wajib diisi."
  if (!s.prohibited_ack_at) fields.prohibitedAck = "Pastikan isi paket bukan barang terlarang."
  if (recipient && recipient.mengantar_area_id !== q.destination_area_id) fields.recipientId = "Kecamatan penerima berbeda dengan tujuan ongkir. Cek ongkir lagi."
  // COD and masked sends need a sender WhatsApp confirmed at the counter (spec 03 §1 Path B step 2, ADR-0005).
  if (sender && q.cod_fee_mode !== "none" && !sender.wa_verified_at) fields.senderId = "Kiriman COD butuh WhatsApp pengirim yang sudah diverifikasi."
  else if (sender && s.mask_preset !== "standar_gerai" && !sender.wa_verified_at) fields.senderId = "Label masking butuh WhatsApp pengirim yang sudah diverifikasi."
  if (s.mask_preset === "dropship_toko" && sender && !sender.display_brand_name) fields.maskPreset = NO_BRAND
  if (Object.keys(fields).length) return { ok: false, error: { status: 422, code: "NOT_READY", message: Object.values(fields)[0]!, fields } }
  return { ok: true, s, q, sender: sender!, recipient: recipient! }
}

export type PickupRef = { addressId: string; type: "scheduledPickup"; timeId: string; /** When that slot starts. */ slotAt: number; volume: PickupVolume } | { addressId: string; type: "dropOff" }

/**
 * Mengantar `POST /order` body for one INV (destinationMark = INV, COD = frozen C, weight = frozen provider kg) in the
 * v2.0.0 shape: `scheduledPickup` carries `time_id` + `volume`, `dropOff` neither; non-COD sends the declared
 * `goodsValue`; J&T ECO books `courier: "JT"` + `eco: true`; DG is a JSON boolean.
 */
export function orderPayload(q: QuoteRow, recipient: RecipientRow, ship: { content: string; quantity: number; instruction: string | null }, slug: string, pickup: PickupRef): CreateOrderInput {
  const cod = q.cod_fee_mode !== "none"
  const order: Record<string, unknown> = {
    customerName: recipient.name,
    customerPhone: recipient.phone,
    customerAddress: [recipient.street_address, recipient.address_note].filter(Boolean).join(" · "),
    customerAddressDataId: recipient.mengantar_area_id,
    weight: Number(q.provider_weight_kg_text),
    quantity: ship.quantity,
    parcelContent: ship.content,
    destinationMark: slug.toUpperCase(),
    ...(ship.instruction ? { deliveryInstruction: ship.instruction } : {}),
    ...(cod ? { COD: q.cod_collection_total_idr } : { goodsValue: q.declared_value_idr }),
    ...(q.service_class === "cargo" ? { cargo: true } : {}),
    ...(q.service_code === "JTEco" ? { eco: true } : {}),
    ...(q.is_dangerous_goods === 1 ? { isDangerousGoods: true } : {}),
  }
  return {
    courier: q.courier_code as CreateOrderInput["courier"],
    pickup: pickup.type === "scheduledPickup" ? { type: "scheduledPickup", address_id: pickup.addressId, time_id: pickup.timeId, volume: pickup.volume } : { type: "dropOff", address_id: pickup.addressId },
    orders: [order],
  }
}

export type OrderOutcome =
  | { kind: "issued"; item: OrderItem; batchId: string | null; batchCode: string | null }
  | { kind: "unpaid"; item: OrderItem; batchId: string | null; batchCode: string | null }
  /** `order` is set when Mengantar created the order and the courier refused it: it must be deleted there. */
  | { kind: "rejected"; code: string; message: string; detail?: string; order?: { item: OrderItem; batchId: string | null; batchCode: string | null } }
  | { kind: "ambiguous"; reason: string }

/**
 * What one Mengantar order says about the issue (docs "Read the result"): an AWB = issued; `status: "error"` = the
 * courier refused it (never charged, a top-up cannot issue it); `isPaid: false` on a Non-COD order = waiting for
 * balance. A COD order is not charged at creation, so its `isPaid: false` says nothing about the balance: like anything
 * else without an AWB it is not known yet and is read back.
 */
export function outcomeOf(item: OrderItem, batchId: string | null, batchCode: string | null, cod: boolean): OrderOutcome {
  if (item.cnote_no) return { kind: "issued", item, batchId, batchCode }
  if ([item.status, item.statusCategory].some((v) => v?.trim().toLowerCase() === "error")) {
    const reason = typeof item.error === "string" ? providerReason({ message: item.error }) : ""
    return { kind: "rejected", code: "COURIER_REFUSED", message: "kurir menolak kiriman ini sehingga resi tidak terbit. Batalkan INV ini, lalu buat kiriman baru dengan kurir lain.", detail: `HTTP_200 status=error ${reason}`.trim(), order: { item, batchId, batchCode } }
  }
  if (item.isPaid === false && !cod) return { kind: "unpaid", item, batchId, batchCode }
  return { kind: "ambiguous", reason: cod ? "COD order exists without an AWB" : "order exists without an AWB and is not reported unpaid" }
}

/** Operator text of a refusal: a reason in lower case follows the prefix, a whole sentence (account access, a busy Mengantar) stands alone. */
export const rejectedMessage = (out: { code: string; message: string }) => (isAccessCode(out.code) || out.message.startsWith("Mengantar ") ? out.message : REJECTED_PREFIX + out.message)

/** Records a known outcome on the shipment + journal (inside `transactionSync`). */
export function recordOutcome(sql: SqlStorage, slug: string, key: string, out: OrderOutcome, frozenCodFee: number, now: number): void {
  if (out.kind === "issued" || out.kind === "unpaid") {
    const it = out.item
    const drift = isQuoteDrift(frozenCodFee, it.COD_FEE === undefined || it.COD_FEE === null ? null : String(it.COD_FEE)) ? 1 : 0
    const extra: Record<string, SqlStorageValue> = {
      dispatch_state: out.kind === "issued" ? "issued" : "provider_unpaid_hold",
      mengantar_order_item_id: it._id ?? null,
      mengantar_order_code: it.ORDER_ID ?? null,
      mengantar_batch_object_id: out.batchId,
      mengantar_batch_code: out.batchCode,
      awb_number: it.cnote_no ?? null,
      sorting_code: it.DESTINATION_CODE ?? null,
      provider_echoed_weight_kg_text: it.WEIGHT === undefined || it.WEIGHT === null ? null : String(it.WEIGHT),
      provider_cod_fee_raw_text: it.COD_FEE === undefined || it.COD_FEE === null ? null : String(it.COD_FEE),
      quote_drift: drift,
      payment_sync_state: out.kind === "issued" ? "provider_paid_estimated" : "provider_unpaid",
      issued_at: out.kind === "issued" ? now : null,
      dispatch_error: null,
    }
    if (out.kind === "issued") {
      setDispatchStatus(sql, slug, "issuing_in_flight", now, extra)
      markIssued(sql, slug, now)
    } else setDispatchStatus(sql, slug, "provider_unpaid_hold", now, extra)
    sql.exec("UPDATE dispatch_journal SET state = 'done', result_json = ?, updated_at = ? WHERE idempotency_key = ?", JSON.stringify({ kind: out.kind, orderCode: it.ORDER_ID ?? null, awb: it.cnote_no ?? null, batchId: out.batchId }), now, key)
    // An AWB of a Non-COD order proves its batch paid (a COD order gets one without a payment).
    if (out.kind === "issued" && sql.exec("SELECT 1 FROM shipments WHERE slug = ? AND COALESCE(cod_fee_mode, 'none') = 'none'", slug).toArray().length) acceptBatchPay(sql, out.batchId)
    return
  }
  if (out.kind === "rejected") {
    // The shipment shows Indonesian copy only (AGENTS §2); the English code and provider text stay in the journal.
    setDispatchStatus(sql, slug, "draft", now, {
      dispatch_state: "failed",
      dispatch_error: rejectedMessage(out).slice(0, 300),
      ...(out.order
        ? { mengantar_order_item_id: out.order.item._id ?? null, mengantar_order_code: out.order.item.ORDER_ID ?? null, mengantar_batch_object_id: out.order.batchId, mengantar_batch_code: out.order.batchCode, payment_sync_state: "unissued" }
        : {}),
    })
    sql.exec("UPDATE dispatch_journal SET state = 'failed', error = ?, updated_at = ? WHERE idempotency_key = ?", `${out.code}: ${out.detail ?? out.message}`.slice(0, 300), now, key)
    return
  }
  // The reason (provider text, internal note) is journal-only; the shipment shows Indonesian copy (AGENTS §2).
  setDispatchStatus(sql, slug, "reconciliation_needed", now, { dispatch_state: "reconciliation_needed", dispatch_error: "Hasil penerbitan belum pasti; sedang dicocokkan dengan Mengantar. Jangan terbitkan ulang." })
  sql.exec("UPDATE dispatch_journal SET state = 'unknown', error = ?, updated_at = ? WHERE idempotency_key = ?", out.reason.slice(0, 300), now, key)
  // The follow-up must come while Mengantar still remembers the key (the same-key resend stops at 23 h): the status
  // poll re-checks in a minute, then at the pace of `unknownIssueWait` (every minute for an hour, hourly after).
  setTimer(sql, "status_poll", now + 60_000, "earliest")
}

/** What the refused request was. `pickup`, `dropShipper` and `closed` are given only for a 400. */
export type RefusedOrder = {
  dg?: boolean
  cod?: boolean
  courier?: string
  pickup?: PickupRef["type"]
  /** The request named a saved dropshipper. */
  dropShipper?: boolean
  /** The answer lists orders in `ordersClosedDestination`: true in any account language. */
  closed?: boolean
}

/**
 * Indonesian copy for a create-order refusal (AGENTS §2): Mengantar answers in English (or the account language) and
 * since docs 2.0.7 also refuses a request where no order can be created with a 400. The provider text stays in the
 * journal only. Lower-case: the route prefixes `Mengantar menolak kiriman: `, like `PICKUP_TIME_REJECTED`.
 */
export function rejectionCopy(providerMessage: string | null | undefined, ship: RefusedOrder = {}): { code: string; message: string } {
  const m = providerMessage ?? ""
  if (/double coverage/i.test(m)) return { code: "AREA_RESTRICTED", message: "area tujuan dibatasi pengaturan Double Coverage Area di akun Mengantar gerai." }
  // Mengantar 2.0.8 (create-order "Pickup address validation"): a pickup address with a separate return address needs
  // both locations on Java Island; otherwise every courier is refused before any order or balance deduction.
  if (/different return address outside java/i.test(m)) return { code: "PICKUP_RETURN_ADDRESS", message: "alamat jemput gerai di Mengantar memakai alamat retur terpisah, jadi alamat jemput dan alamat retur harus sama-sama di Pulau Jawa. Pemilik bisa menekan Kembalikan Retur ke Gerai di Pengaturan › Mengantar atau memakai alamat jemput lain, lalu coba lagi." }
  // `Ekspedisi Anteraja tidak mendukung penjemputan pada hari Minggu`: slots already skip the documented days.
  if (/tidak mendukung penjemputan pada hari/i.test(m)) return { code: "PICKUP_DAY_CLOSED", message: "kurir ini tidak menjemput paket pada hari yang dijadwalkan. Pilih kurir lain atau terbitkan lagi setelah hari itu lewat." }
  if (ship.pickup === "scheduledPickup" && isPickupTimeRefusal(m, ship.courier)) return { code: "PICKUP_TIME_REJECTED", message: "jadwal jemput ditolak. Tekan sekali lagi untuk memesan jadwal baru." }
  if (/pickup address not found/i.test(m)) return { code: "PICKUP_ADDRESS_REJECTED", message: "alamat jemput gerai tidak ditemukan di akun Mengantar. Tekan sekali lagi untuk mendaftarkan ulang alamat gerai." }
  if (/pickup address has no area/i.test(m)) return { code: "PICKUP_ADDRESS_REJECTED", message: "alamat jemput gerai di akun Mengantar belum punya wilayah. Tekan sekali lagi untuk mendaftarkan ulang alamat gerai." }
  // By field (`errors[].path`), or by the documented message: the saved dropshipper is gone or was renamed in Seller Web.
  if (ship.dropShipper && /\.dropShipper["'.]|invalid dropshipper data/i.test(m)) return { code: "DROPSHIPPER_REJECTED", message: "data toko reseller di Mengantar berubah. Tekan sekali lagi untuk mendaftarkannya ulang." }
  // Only the documented destination reason; any other "No order was created: …" cause stays generic.
  // Mengantar 2.0.9: a Dangerous Goods order on a route the courier serves but does not cover for DG (or for DG with
  // COD) is not created and comes back in `ordersClosedDestination` like a closed destination, so "the courier does not
  // serve this address" would be wrong for it. Which of the two it was is not told; the copy names both.
  if (ship.closed || /cannot ship any of the orders to their destination/i.test(m)) {
    if (!ship.dg) return { code: "DESTINATION_CLOSED", message: "kurir ini tidak melayani alamat tujuan. Pilih kurir lain lalu cek ongkir lagi." }
    return ship.cod
      ? { code: "DESTINATION_CLOSED", message: "kurir ini tidak bisa mengantar barang berbahaya (DG) dengan COD ke alamat tujuan ini. Pilih kurir lain atau cek ongkir tanpa COD." }
      : { code: "DESTINATION_CLOSED", message: "kurir ini tidak bisa mengantar barang berbahaya (DG) ke alamat tujuan ini. Pilih kurir lain lalu cek ongkir lagi." }
  }
  // Documented DG 400: the courier does not serve the destination at all (create-order "Dangerous Goods").
  if (/dangerous goods service is not available for destination/i.test(m)) return { code: "DESTINATION_CLOSED", message: "kurir ini tidak melayani alamat tujuan. Pilih kurir lain lalu cek ongkir lagi." }
  // Live Mengantar's bare refusal of a replaced, invalid or disabled seller key (`isKeyRejected`).
  if (/^not allowed\.?$/i.test(m.trim())) return { code: "KEY_REJECTED", message: ACCESS_COPY.KEY_REJECTED }
  // Request validation (400 `Error in orders`): the reason sits in `errors` / `errorsFront`. Matched here, never displayed.
  if (/(customerPhone|(?<!pic )\bphone\b)[^|]{0,60}(10\s*(-|–|to)\s*15|not valid|invalid)|(nomor|no\.?)\s*(hp|telepon|telp)[^|]{0,60}(10\s*(-|–|sampai)\s*15|tidak valid)/i.test(m)) return { code: "PHONE_INVALID", message: "nomor HP penerima ditolak. Mengantar butuh 10 sampai 15 angka. Perbaiki nomornya di Kontak, lalu terbitkan lagi." }
  if (/(COD value is less than|nilai COD kurang dari)/i.test(m)) return { code: "COD_BELOW_MIN", message: "total COD di bawah batas minimal. Ubah nilai COD, lalu terbitkan lagi." }
  if (/(COD value is more than|nilai COD[^|]{0,30}(lebih dari|melebihi))/i.test(m)) return { code: "COD_ABOVE_MAX", message: "total COD melebihi batas maksimal kurir ini. Pilih kurir lain atau ubah nilai COD." }
  if (/weight max is|(berat|weight)[^|]{0,40}(maks|melebihi|exceed)/i.test(m)) return { code: "WEIGHT_LIMIT", message: "berat paket melebihi batas kurir ini. Pilih kurir lain atau layanan kargo." }
  // The field is named, its rule is not known: say which value to look at (never the provider text; a name in
  // `orders[<receiver>]` is not a field).
  if (/^error in orders/i.test(m)) {
    const fields = m.replace(/orders\[[^\]]*\]/g, "")
    if (/customerPhone|(?<!pic )\bphone\b|(nomor|no\.?)\s*(hp|telepon|telp)/i.test(fields)) return { code: "PHONE_INVALID", message: "nomor HP penerima ditolak Mengantar. Periksa nomornya lalu coba lagi." }
    if (ship.cod && /\bCOD\b/.test(fields)) return { code: "COD_REJECTED", message: "nilai COD ditolak Mengantar. Periksa nilainya lalu cek ongkir lagi." }
    if (/\bweight\b|\bberat\b/i.test(fields)) return { code: "WEIGHT_REJECTED", message: "berat paket ditolak Mengantar. Periksa beratnya lalu cek ongkir lagi." }
  } else if (ship.pickup === "dropOff" && ["JNE", "spx"].includes(ship.courier ?? "") && !/orders\[|fields? (not allowed|in request)/i.test(m)) {
    // Drop Off for these two must be enabled per account; the refusal text is not documented, so the copy says "kemungkinan".
    return { code: "DROP_OFF_REFUSED", message: "Mengantar menolak kiriman antar ke agen ini. Kemungkinan fitur Drop Off belum aktif di akun Mengantar gerai. Pemilik bisa memintanya ke admin Mengantar, atau pilih kurir lain." }
  }
  // Any other refusal: the reason is not known here, so the copy must not blame the recipient data (TASK-748: an
  // account-level refusal read as "periksa data penerima" made the counter retry the same order five times).
  return { code: "ORDER_REJECTED", message: UNRECOGNIZED_COPY }
}

/**
 * Journal-only summary of a Mengantar refusal: `message` plus the narrow hint fields of the body (`errors`, `error`,
 * `ordersClosedDestination[].message`), never the whole body (it can echo the order's recipient). Redacted and bounded;
 * the caller keeps it out of anything a gerai user sees.
 */
export function providerReason(e: { message?: string; body?: unknown }): string {
  const b = (e.body && typeof e.body === "object" ? e.body : {}) as { errors?: unknown; error?: unknown; ordersClosedDestination?: Array<{ message?: unknown }> }
  const hints = [
    b.errors === undefined ? null : JSON.stringify(b.errors),
    typeof b.error === "string" ? b.error : null,
    ...(Array.isArray(b.ordersClosedDestination) ? b.ordersClosedDestination.map((x) => (typeof x?.message === "string" ? x.message : null)) : []),
  ].filter((x): x is string => !!x && x !== e.message)
  return redactString([e.message ?? "", ...new Set(hints)].filter(Boolean).join(" | ")).slice(0, 240)
}

/** Everything a refusal says, for matching only: `message`, `errors` (English), `errorsFront` (Indonesian) and the closed orders' reasons. */
export function refusalText(e: { message?: string; body?: unknown }): string {
  const b = (e.body && typeof e.body === "object" ? e.body : {}) as { errors?: unknown; errorsFront?: unknown; ordersClosedDestination?: unknown }
  const closed = Array.isArray(b.ordersClosedDestination) ? b.ordersClosedDestination.map((x: { message?: unknown } | null) => (typeof x?.message === "string" ? x.message : "")) : []
  return [e.message ?? "", ...[b.errors, b.errorsFront].map((x) => (x === undefined ? "" : JSON.stringify(x))), ...closed].filter(Boolean).join(" | ")
}

/** No order was created because of its destination: told by the filled list, not by the text (which follows the account language). */
export const isClosedDestination = (body: unknown) => {
  const list = (body as { ordersClosedDestination?: unknown } | null)?.ordersClosedDestination
  return Array.isArray(list) && list.length > 0
}

/**
 * The refused pickup slot: `time_id` unknown or taken, closer than 90 minutes, or outside the courier's open windows
 * (SPX lists its open slots; that text is not documented, so a time range is enough there).
 */
export const isPickupTimeRefusal = (text: string, courier?: string) =>
  /\b90\b[^|]{0,20}(menit|minute)/i.test(text) ||
  (courier === "spx" && /\bslots?\b|\d{1,2}[:.]\d{2}\s*(-|–|to|sampai)\s*\d{1,2}[:.]\d{2}/i.test(text)) ||
  /invalid pickup time|pickup\.time_id is invalid|waktu penjemputan harus|(pickup|penjemputan)[^|]{0,60}(slot|schedule|jadwal)|(slot|schedule|jadwal)[^|]{0,60}(pickup|penjemputan|jemput)/i.test(text)

export const dispatchKey = (slug: string, attempt: number) => `gx-${slug}-${attempt}`
