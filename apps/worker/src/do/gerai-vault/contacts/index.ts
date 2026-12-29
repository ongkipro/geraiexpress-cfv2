// Contacts inside the tenant object (TASK-302, spec 01 §2.2, DEC-212). Synchronous SQL helpers; the vault RPCs wrap
// them in `transactionSync`. Validation lives here so every entry point (UI, API keys later) gets the same rules.
import { cleanText, normalizePhone08, riskBadge, validStreet, type RiskBadge } from "@gx/domain/contacts"

export type ContactError = { field: string; message: string }
export type ContactResult<T> = { ok: true; value: T } | { ok: false; errors: ContactError[] }

export type SenderRow = {
  id: string
  sender_kind: "walk_in" | "reseller_dropship"
  true_name: string
  true_phone: string
  wa_verified_at: number | null
  wa_verified_by: string | null
  true_street: string | null
  true_area_id: string | null
  true_area_label: string | null
  true_postal_code: string | null
  display_brand_name: string | null
  display_brand_phone: string | null
  hide_gerai_branding: number
  default_mask_preset: string | null
  shipments_count: number
  is_archived: number
  created_at: number
  updated_at: number
}

export type RecipientRow = {
  id: string
  linked_sender_id: string | null
  name: string
  phone: string
  mengantar_area_id: string | null
  province_name: string | null
  city_name: string | null
  district_name: string | null
  subdistrict_name: string | null
  postal_code: string | null
  street_address: string
  address_note: string | null
  cod_delivered_count: number
  cod_rts_count: number
  risk_version: number
  is_archived: number
  created_at: number
  updated_at: number
  /** Derived live count of non-draft shipments addressed to this recipient. */
  shipments_count?: number
}

export type ContactShipmentRow = {
  slug: string
  created_at: number
  issued_at: number | null
  courier_code: string
  service_code: string
  awb_number: string | null
  status: string
  dispatch_state: string
  cod_fee_mode: string
  counter_due_idr: number
  cod_collection_total_idr: number
  counter_payment_status: string
  counter_payment_method: string | null
  counterparty_id: string | null
  counterparty_name: string | null
  counterparty_area: string | null
  latest_event_category: string | null
  latest_event_status: string | null
  latest_event_text: string | null
  latest_event_at: number | null
}

export interface ContactHistorySummary {
  total: number
  in_progress: number
  delivered: number
  rts: number
  cancelled: number
  lost: number
  failed: number
  total_due_idr: number
  last_shipment_at: number | null
}

export interface SenderInput {
  senderKind?: unknown
  name?: unknown
  phone?: unknown
  street?: unknown
  areaId?: unknown
  areaLabel?: unknown
  postalCode?: unknown
  brandName?: unknown
  brandPhone?: unknown
  hideGeraiBranding?: unknown
}

export interface RecipientInput {
  name?: unknown
  phone?: unknown
  street?: unknown
  areaId?: unknown
  areaLabel?: unknown
  postalCode?: unknown
  note?: unknown
  linkedSenderId?: unknown
}

/** Name of an erased contact (`Hapus Data Pribadi`, ./erase.ts); its phone is empty, which no other contact can have. */
export const ERASED_NAME = "Data dihapus"
const ERASED_ERROR: ContactError = { field: "id", message: "Data pribadi kontak ini sudah dihapus, jadi tidak bisa diubah lagi. Buat kontak baru." }

/** A contact that may go on a new parcel: an erased one has nothing to print. */
export function usableSender(sql: SqlStorage, id: string): SenderRow | null {
  const r = readSender(sql, id)
  return r?.true_phone ? r : null
}
export function usableRecipient(sql: SqlStorage, id: string): RecipientRow | null {
  const r = readRecipient(sql, id)
  return r?.phone ? r : null
}

// A finished shipment keeps the party data frozen at issue; it is read only once the contact itself was erased.
/** Party names over `shipments s`, `sender_contacts c`, `recipient_contacts r`. */
export const SENDER_NAME_SQL = "CASE WHEN c.true_phone = '' THEN COALESCE(json_extract(s.true_sender_json, '$.name'), c.true_name) ELSE c.true_name END"
export const SENDER_BRAND_SQL = "CASE WHEN c.true_phone = '' THEN json_extract(s.true_sender_json, '$.brand') ELSE c.display_brand_name END"
export const RECIPIENT_NAME_SQL = "CASE WHEN r.phone = '' THEN COALESCE(json_extract(s.true_recipient_json, '$.name'), r.name) ELSE r.name END"
export const RECIPIENT_AREA_SQL = "CASE WHEN r.phone = '' THEN json_extract(s.true_recipient_json, '$.area') ELSE r.subdistrict_name END"

export function senderOfShipment(sql: SqlStorage, id: string, frozen: string | null): SenderRow | null {
  const r = readSender(sql, id)
  if (!r || r.true_phone || !frozen) return r
  const f = JSON.parse(frozen) as { name: string; phone: string; brand?: string | null }
  return { ...r, true_name: f.name, true_phone: f.phone, display_brand_name: f.brand ?? null }
}
export function recipientOfShipment(sql: SqlStorage, id: string, frozen: string | null): RecipientRow | null {
  const r = readRecipient(sql, id)
  if (!r || r.phone || !frozen) return r
  const f = JSON.parse(frozen) as { name: string; phone: string; street: string; area?: string | null }
  return { ...r, name: f.name, phone: f.phone, street_address: f.street, subdistrict_name: f.area ?? null }
}

const AREA_ID = /^[0-9a-f]{24}$/
const POSTAL = /^\d{5}$/

function parseSender(i: SenderInput): ContactResult<Omit<SenderRow, "id" | "wa_verified_at" | "wa_verified_by" | "default_mask_preset" | "shipments_count" | "is_archived" | "created_at" | "updated_at">> {
  const errors: ContactError[] = []
  const name = cleanText(i.name, 80)
  if (!name) errors.push({ field: "name", message: "Isi nama pengirim (maks. 80 huruf)." })
  const phone = normalizePhone08(i.phone)
  if (!phone) errors.push({ field: "phone", message: "Nomor WhatsApp tidak valid. Contoh: 0812-3456-7890." })
  const kind = i.senderKind === "reseller_dropship" ? "reseller_dropship" : "walk_in"
  const street = i.street === undefined || i.street === "" || i.street === null ? null : validStreet(i.street)
  if (street === null && i.street) errors.push({ field: "street", message: "Alamat minimal dua kata dan tanpa tautan." })
  const areaId = typeof i.areaId === "string" && AREA_ID.test(i.areaId) ? i.areaId : null
  if (i.areaId && !areaId) errors.push({ field: "areaId", message: "Pilih kecamatan dari daftar." })
  const postal = typeof i.postalCode === "string" && POSTAL.test(i.postalCode) ? i.postalCode : null
  if (i.postalCode && !postal) errors.push({ field: "postalCode", message: "Kode pos 5 angka." })
  const brandName = i.brandName ? cleanText(i.brandName, 60) : null
  if (i.brandName && !brandName) errors.push({ field: "brandName", message: "Nama toko maks. 60 huruf." })
  const brandPhone = i.brandPhone ? normalizePhone08(i.brandPhone) : null
  if (i.brandPhone && !brandPhone) errors.push({ field: "brandPhone", message: "Nomor HP label tidak valid." })
  if (kind === "reseller_dropship" && !brandName) errors.push({ field: "brandName", message: "Toko reseller wajib punya nama toko untuk label." })
  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    value: {
      sender_kind: kind,
      true_name: name!,
      true_phone: phone!,
      true_street: street,
      true_area_id: areaId,
      true_area_label: areaId ? cleanText(i.areaLabel, 200) : null,
      true_postal_code: postal,
      display_brand_name: brandName,
      display_brand_phone: brandPhone,
      hide_gerai_branding: i.hideGeraiBranding === true ? 1 : 0,
    },
  }
}

function parseRecipient(i: RecipientInput): ContactResult<Pick<RecipientRow, "name" | "phone" | "mengantar_area_id" | "subdistrict_name" | "postal_code" | "street_address" | "address_note" | "linked_sender_id">> {
  const errors: ContactError[] = []
  const name = cleanText(i.name, 80)
  if (!name) errors.push({ field: "name", message: "Isi nama penerima (maks. 80 huruf)." })
  const phone = normalizePhone08(i.phone)
  if (!phone) errors.push({ field: "phone", message: "Nomor HP penerima tidak valid. Contoh: 0857-1234-5678." })
  const street = validStreet(i.street)
  if (!street) errors.push({ field: "street", message: "Alamat minimal dua kata dan tanpa tautan." })
  const areaId = typeof i.areaId === "string" && AREA_ID.test(i.areaId) ? i.areaId : null
  if (!areaId) errors.push({ field: "areaId", message: "Pilih kecamatan tujuan dari daftar." })
  const postal = typeof i.postalCode === "string" && POSTAL.test(i.postalCode) ? i.postalCode : null
  if (i.postalCode && !postal) errors.push({ field: "postalCode", message: "Kode pos 5 angka." })
  const note = i.note ? cleanText(i.note, 200) : null
  if (typeof i.note === "string" && i.note.trim() && !note) errors.push({ field: "note", message: "Patokan maksimal 200 huruf, tanpa tautan." })
  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    value: { name: name!, phone: phone!, mengantar_area_id: areaId, subdistrict_name: cleanText(i.areaLabel, 200), postal_code: postal, street_address: street!, address_note: note, linked_sender_id: typeof i.linkedSenderId === "string" ? i.linkedSenderId : null },
  }
}

export function createSender(sql: SqlStorage, tenantId: string, input: SenderInput, now: number): ContactResult<SenderRow> {
  const p = parseSender(input)
  if (!p.ok) return p
  const dup = sql.exec<{ id: string }>("SELECT id FROM sender_contacts WHERE true_phone = ? AND is_archived = 0 LIMIT 1", p.value.true_phone).toArray()[0]
  if (dup && p.value.sender_kind === "walk_in") return { ok: false, errors: [{ field: "phone", message: "Nomor ini sudah terdaftar sebagai pengirim." }] }
  const id = crypto.randomUUID()
  sql.exec(
    `INSERT INTO sender_contacts (id, tenant_id, sender_kind, true_name, true_phone, true_street, true_area_id, true_area_label, true_postal_code,
       display_brand_name, display_brand_phone, hide_gerai_branding, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    tenantId,
    p.value.sender_kind,
    p.value.true_name,
    p.value.true_phone,
    p.value.true_street,
    p.value.true_area_id,
    p.value.true_area_label,
    p.value.true_postal_code,
    p.value.display_brand_name,
    p.value.display_brand_phone,
    p.value.hide_gerai_branding,
    now,
    now,
  )
  return { ok: true, value: readSender(sql, id)! }
}

/** Updates a sender; a changed WhatsApp number clears the verification (spec 01 §2.2). */
export function updateSender(sql: SqlStorage, id: string, input: SenderInput, now: number): ContactResult<SenderRow> {
  const cur = readSender(sql, id)
  if (!cur) return { ok: false, errors: [{ field: "id", message: "Pengirim tidak ditemukan." }] }
  if (!cur.true_phone) return { ok: false, errors: [ERASED_ERROR] }
  const p = parseSender({ senderKind: cur.sender_kind, name: cur.true_name, phone: cur.true_phone, street: cur.true_street, areaId: cur.true_area_id, areaLabel: cur.true_area_label, postalCode: cur.true_postal_code, brandName: cur.display_brand_name, brandPhone: cur.display_brand_phone, hideGeraiBranding: cur.hide_gerai_branding === 1, ...movedArea(cur.true_area_id, input), ...defined(input) })
  if (!p.ok) return p
  const phoneChanged = p.value.true_phone !== cur.true_phone
  sql.exec(
    `UPDATE sender_contacts SET sender_kind = ?, true_name = ?, true_phone = ?, true_street = ?, true_area_id = ?, true_area_label = ?, true_postal_code = ?,
       display_brand_name = ?, display_brand_phone = ?, hide_gerai_branding = ?, updated_at = ?,
       wa_verified_at = CASE WHEN ? THEN NULL ELSE wa_verified_at END, wa_verified_by = CASE WHEN ? THEN NULL ELSE wa_verified_by END,
       wa_verify_method = CASE WHEN ? THEN NULL ELSE wa_verify_method END
     WHERE id = ?`,
    p.value.sender_kind,
    p.value.true_name,
    p.value.true_phone,
    p.value.true_street,
    p.value.true_area_id,
    p.value.true_area_label,
    p.value.true_postal_code,
    p.value.display_brand_name,
    p.value.display_brand_phone,
    p.value.hide_gerai_branding,
    now,
    phoneChanged ? 1 : 0,
    phoneChanged ? 1 : 0,
    phoneChanged ? 1 : 0,
    id,
  )
  return { ok: true, value: readSender(sql, id)! }
}

/** Operator confirmed at the counter that the sender received the click-to-chat test message (never by API keys). */
export function markWaVerified(sql: SqlStorage, id: string, actorId: string, now: number): SenderRow | null {
  sql.exec("UPDATE sender_contacts SET wa_verified_at = ?, wa_verified_by = ?, wa_verify_method = 'operator_confirmed', updated_at = ? WHERE id = ? AND true_phone != ''", now, actorId, now, id)
  return usableSender(sql, id)
}

/** `deposit_balance_idr` is an unused column (Deposit Reseller was removed): it never leaves the object. */
function withoutDeposit(row: SenderRow & { deposit_balance_idr?: number }): SenderRow {
  const { deposit_balance_idr: _unused, ...sender } = row
  return sender
}

export function readSender(sql: SqlStorage, id: string): SenderRow | null {
  const row = sql.exec<SenderRow>("SELECT * FROM sender_contacts WHERE id = ?", id).toArray()[0]
  return row ? withoutDeposit(row) : null
}

export function createRecipient(sql: SqlStorage, tenantId: string, input: RecipientInput, now: number): ContactResult<RecipientRow> {
  const p = parseRecipient(input)
  if (!p.ok) return p
  const id = crypto.randomUUID()
  sql.exec(
    `INSERT INTO recipient_contacts (id, tenant_id, linked_sender_id, name, phone, mengantar_area_id, subdistrict_name, postal_code, street_address, address_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    tenantId,
    p.value.linked_sender_id,
    p.value.name,
    p.value.phone,
    p.value.mengantar_area_id,
    p.value.subdistrict_name,
    p.value.postal_code,
    p.value.street_address,
    p.value.address_note,
    now,
    now,
  )
  return { ok: true, value: readRecipient(sql, id)! }
}

export function updateRecipient(sql: SqlStorage, id: string, input: RecipientInput, now: number): ContactResult<RecipientRow> {
  const cur = readRecipient(sql, id)
  if (!cur) return { ok: false, errors: [{ field: "id", message: "Penerima tidak ditemukan." }] }
  if (!cur.phone) return { ok: false, errors: [ERASED_ERROR] }
  const p = parseRecipient({ name: cur.name, phone: cur.phone, street: cur.street_address, areaId: cur.mengantar_area_id, areaLabel: cur.subdistrict_name, postalCode: cur.postal_code, note: cur.address_note, linkedSenderId: cur.linked_sender_id, ...movedArea(cur.mengantar_area_id, input), ...defined(input) })
  if (!p.ok) return p
  sql.exec(
    "UPDATE recipient_contacts SET name = ?, phone = ?, mengantar_area_id = ?, subdistrict_name = ?, postal_code = ?, street_address = ?, address_note = ?, linked_sender_id = ?, updated_at = ? WHERE id = ?",
    p.value.name,
    p.value.phone,
    p.value.mengantar_area_id,
    p.value.subdistrict_name,
    p.value.postal_code,
    p.value.street_address,
    p.value.address_note,
    p.value.linked_sender_id,
    now,
    id,
  )
  return { ok: true, value: readRecipient(sql, id)! }
}

export function readRecipient(sql: SqlStorage, id: string): RecipientRow | null {
  return sql.exec<RecipientRow>("SELECT * FROM recipient_contacts WHERE id = ?", id).toArray()[0] ?? null
}

export function archiveContact(sql: SqlStorage, kind: "sender" | "recipient", id: string, now: number): boolean {
  const table = kind === "sender" ? "sender_contacts" : "recipient_contacts"
  return sql.exec(`UPDATE ${table} SET is_archived = 1, updated_at = ? WHERE id = ? AND is_archived = 0 RETURNING id`, now, id).toArray().length > 0
}

export type UnarchiveResult = { ok: true; already: boolean } | { ok: false; error: { status: number; code: string; message: string } }

/** Undoes `archiveContact` (`Pulihkan`), unless the contact was erased or its phone is on an active contact of the same list. */
export function unarchiveContact(sql: SqlStorage, kind: "sender" | "recipient", id: string, now: number): UnarchiveResult {
  const refuse = (status: number, code: string, message: string): UnarchiveResult => ({ ok: false, error: { status, code, message } })
  const [table, column] = kind === "sender" ? (["sender_contacts", "true_phone"] as const) : (["recipient_contacts", "phone"] as const)
  const row = sql.exec<{ phone: string; is_archived: number }>(`SELECT ${column} AS phone, is_archived FROM ${table} WHERE id = ?`, id).toArray()[0]
  if (!row) return refuse(404, "CONTACT_NOT_FOUND", "Kontak tidak ditemukan.")
  if (!row.phone) return refuse(409, "CONTACT_ERASED", "Data pribadi kontak ini sudah dihapus, jadi tidak bisa dipulihkan. Buat kontak baru.")
  if (row.is_archived === 0) return { ok: true, already: true }
  if (sql.exec(`SELECT 1 FROM ${table} WHERE ${column} = ? AND is_archived = 0 LIMIT 1`, row.phone).toArray().length)
    return refuse(409, "PHONE_IN_USE", `Nomor ini sudah dipakai ${kind === "sender" ? "pengirim" : "penerima"} lain yang aktif. Pakai kontak itu, atau arsipkan dulu.`)
  sql.exec(`UPDATE ${table} SET is_archived = 0, updated_at = ? WHERE id = ?`, now, id)
  return { ok: true, already: false }
}

/** Search by name or phone (any format); newest first; `archived` lists the archived contacts instead (never erased ones); live shipment counts + numbered pagination. */
export function searchSenders(
  sql: SqlStorage,
  q: string,
  kind: "all" | "walk_in" | "reseller_dropship",
  limit = 50,
  page = 1,
  archived = false,
): { items: SenderRow[]; total: number; page: number; pageSize: number; totalPages: number } {
  const phone = normalizePhone08(q)
  const like = `%${q.trim().replace(/[%_]/g, "")}%`
  const pageSize = Math.min(200, Math.max(1, limit))
  const params = [kind, kind, q.trim(), like, like, `%${q.replace(/\D/g, "") || "~"}%`, phone ?? ""] as const
  const where = `is_archived = ${archived ? 1 : 0} AND true_phone != '' AND (? = 'all' OR sender_kind = ?)
    AND (? = '' OR true_name LIKE ? OR display_brand_name LIKE ? OR true_phone LIKE ? OR true_phone = ?)`
  const total = sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM sender_contacts WHERE ${where}`, ...params).one().n
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const cur = Math.min(Math.max(1, Math.floor(page)), totalPages)
  const offset = (cur - 1) * pageSize
  const items = sql
    .exec<SenderRow>(
      `SELECT c.*,
              (SELECT COUNT(*) FROM shipments s WHERE s.sender_contact_id = c.id AND s.dispatch_state != 'draft') AS shipments_count
         FROM sender_contacts c
        WHERE ${where}
        ORDER BY c.updated_at DESC
        LIMIT ? OFFSET ?`,
      ...params,
      pageSize,
      offset,
    )
    .toArray()
    .map(withoutDeposit)
  return { items, total, page: cur, pageSize, totalPages }
}

export function searchRecipients(
  sql: SqlStorage,
  q: string,
  limit = 50,
  page = 1,
  archived = false,
): { items: RecipientRow[]; total: number; page: number; pageSize: number; totalPages: number } {
  const phone = normalizePhone08(q)
  const like = `%${q.trim().replace(/[%_]/g, "")}%`
  const pageSize = Math.min(200, Math.max(1, limit))
  const params = [q.trim(), like, like, `%${q.replace(/\D/g, "") || "~"}%`, phone ?? ""] as const
  const where = `is_archived = ${archived ? 1 : 0} AND phone != ''
    AND (? = '' OR name LIKE ? OR subdistrict_name LIKE ? OR phone LIKE ? OR phone = ?)`
  const total = sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM recipient_contacts WHERE ${where}`, ...params).one().n
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const cur = Math.min(Math.max(1, Math.floor(page)), totalPages)
  const offset = (cur - 1) * pageSize
  const items = sql
    .exec<RecipientRow>(
      `SELECT c.*,
              (SELECT COUNT(*) FROM shipments s WHERE s.recipient_contact_id = c.id AND s.dispatch_state != 'draft') AS shipments_count
         FROM recipient_contacts c
        WHERE ${where}
        ORDER BY c.updated_at DESC
        LIMIT ? OFFSET ?`,
      ...params,
      pageSize,
      offset,
    )
    .toArray()
  return { items, total, page: cur, pageSize, totalPages }
}

/**
 * Actual shipment history for a sender or recipient contact (excluding abandoned counter drafts), joined with
 * counterparty info and the latest checkpoint from `shipment_events`. Respects ADR-0005 masking when reading a
 * recipient's history (masked shipments expose the printed sender label name, never the true sender contact id/name).
 */
export function contactShipmentHistory(
  sql: SqlStorage,
  kind: "sender" | "recipient",
  id: string,
  page = 1,
  limit = 20,
): { items: ContactShipmentRow[]; summary: ContactHistorySummary; total: number; page: number; pageSize: number; totalPages: number } {
  const col = kind === "sender" ? "s.sender_contact_id" : "s.recipient_contact_id"
  const where = `${col} = ? AND s.dispatch_state != 'draft'`
  // Every parcel falls in exactly one group, so the groups add up to the total; what is not finished is in progress.
  const agg = sql
    .exec<{ total: number; in_progress: number | null; delivered: number | null; rts: number | null; cancelled: number | null; lost: number | null; failed: number | null; total_due_idr: number | null; last_shipment_at: number | null }>(
      `SELECT COUNT(*) AS total,
              SUM(g = 'in_progress') AS in_progress,
              SUM(g = 'delivered') AS delivered,
              SUM(g = 'rts') AS rts,
              SUM(g = 'cancelled') AS cancelled,
              SUM(g = 'lost') AS lost,
              SUM(g = 'failed') AS failed,
              SUM(due) AS total_due_idr,
              MAX(created_at) AS last_shipment_at
         FROM (SELECT s.created_at,
                      CASE WHEN s.dispatch_state != 'cancelled' THEN s.counter_due_idr ELSE 0 END AS due,
                      CASE WHEN s.dispatch_state = 'cancelled' OR s.status = 'cancelled' THEN 'cancelled'
                           WHEN s.dispatch_state = 'failed' THEN 'failed'
                           WHEN s.status IN ('delivered','lost') THEN s.status
                           WHEN s.status IN ('rts_in_transit','provider_returned','rts_at_gerai','rts_returned_to_sender') THEN 'rts'
                           ELSE 'in_progress' END AS g
                 FROM shipments s
                WHERE ${where})`,
      id,
    )
    .one()
  const pageSize = Math.min(100, Math.max(1, limit))
  const total = agg.total
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const cur = Math.min(Math.max(1, Math.floor(page)), totalPages)
  const offset = (cur - 1) * pageSize
  const counterpartyCols =
    kind === "sender"
      ? `s.recipient_contact_id AS counterparty_id,
         ${RECIPIENT_NAME_SQL} AS counterparty_name,
         ${RECIPIENT_AREA_SQL} AS counterparty_area`
      : `CASE WHEN s.mask_preset IS NOT NULL AND s.mask_preset != 'standar_gerai' AND s.dispatch_state NOT IN ('draft','failed')
              THEN NULL ELSE s.sender_contact_id END AS counterparty_id,
         CASE WHEN s.mask_preset IS NOT NULL AND s.mask_preset != 'standar_gerai' AND s.dispatch_state NOT IN ('draft','failed')
              THEN json_extract(s.mask_snapshot_json, '$.sender.name') ELSE COALESCE(${SENDER_BRAND_SQL}, ${SENDER_NAME_SQL}) END AS counterparty_name,
         CASE WHEN s.mask_preset IS NOT NULL AND s.mask_preset != 'standar_gerai' AND s.dispatch_state NOT IN ('draft','failed')
              THEN NULL ELSE c.true_area_label END AS counterparty_area`
  const items = sql
    .exec<ContactShipmentRow>(
      `SELECT s.slug, s.created_at, s.issued_at, s.courier_code, s.service_code, s.awb_number, s.status, s.dispatch_state,
              s.cod_fee_mode, s.counter_due_idr, s.cod_collection_total_idr, s.counter_payment_status, s.counter_payment_method,
              ${counterpartyCols},
              (SELECT e.raw_category FROM shipment_events e WHERE e.slug = s.slug ORDER BY e.event_at DESC, e.recorded_at DESC LIMIT 1) AS latest_event_category,
              (SELECT e.mapped_status FROM shipment_events e WHERE e.slug = s.slug ORDER BY e.event_at DESC, e.recorded_at DESC LIMIT 1) AS latest_event_status,
              (SELECT e.status_text FROM shipment_events e WHERE e.slug = s.slug ORDER BY e.event_at DESC, e.recorded_at DESC LIMIT 1) AS latest_event_text,
              (SELECT e.event_at FROM shipment_events e WHERE e.slug = s.slug ORDER BY e.event_at DESC, e.recorded_at DESC LIMIT 1) AS latest_event_at
         FROM shipments s
         LEFT JOIN recipient_contacts r ON r.id = s.recipient_contact_id
         LEFT JOIN sender_contacts c ON c.id = s.sender_contact_id
        WHERE ${where}
        ORDER BY s.created_at DESC, s.slug DESC
        LIMIT ? OFFSET ?`,
      id,
      pageSize,
      offset,
    )
    .toArray()
  return {
    items,
    summary: {
      total,
      in_progress: agg.in_progress ?? 0,
      delivered: agg.delivered ?? 0,
      rts: agg.rts ?? 0,
      cancelled: agg.cancelled ?? 0,
      lost: agg.lost ?? 0,
      failed: agg.failed ?? 0,
      total_due_idr: agg.total_due_idr ?? 0,
      last_shipment_at: agg.last_shipment_at ?? null,
    },
    total,
    page: cur,
    pageSize,
    totalPages,
  }
}

export function senderCounts(sql: SqlStorage): { all: number; reseller_dropship: number; walk_in: number } {
  const r = sql.exec<{ all_n: number; res: number; walk: number }>(
    "SELECT COUNT(*) AS all_n, SUM(CASE WHEN sender_kind = 'reseller_dropship' THEN 1 ELSE 0 END) AS res, SUM(CASE WHEN sender_kind = 'walk_in' THEN 1 ELSE 0 END) AS walk FROM sender_contacts WHERE is_archived = 0",
  ).one()
  return { all: r.all_n, reseller_dropship: r.res ?? 0, walk_in: r.walk ?? 0 }
}

export function badgeOf(r: Pick<RecipientRow, "cod_delivered_count" | "cod_rts_count">): { badge: RiskBadge; rtsBps: number | null } {
  return riskBadge(r.cod_delivered_count, r.cod_rts_count)
}

/** The local badge for a phone at the counter: sums every recipient row with that phone in this gerai. */
export function badgeForPhone(sql: SqlStorage, raw: unknown): { phone: string | null; delivered: number; rts: number; badge: RiskBadge; rtsBps: number | null } {
  const phone = normalizePhone08(raw)
  if (!phone) return { phone: null, delivered: 0, rts: 0, badge: "baru", rtsBps: null }
  const r = sql.exec<{ d: number | null; t: number | null }>("SELECT SUM(cod_delivered_count) AS d, SUM(cod_rts_count) AS t FROM recipient_contacts WHERE phone = ?", phone).one()
  const delivered = r.d ?? 0
  const rts = r.t ?? 0
  return { phone, delivered, rts, ...riskBadge(delivered, rts) }
}

/**
 * Records a terminal COD outcome for a recipient (called by the status projection when a COD shipment ends) and
 * returns the counts of its phone; the caller publishes them to D1 (`publishRisk`). Null when there is nothing to publish.
 */
export function recordCodOutcome(sql: SqlStorage, recipientId: string, outcome: "delivered" | "rts", now: number): { phone: string; delivered: number; rts: number } | null {
  const row = readRecipient(sql, recipientId)
  if (!row) return null
  sql.exec(
    `UPDATE recipient_contacts SET cod_delivered_count = cod_delivered_count + ?, cod_rts_count = cod_rts_count + ?, risk_version = risk_version + 1, updated_at = ? WHERE id = ?`,
    outcome === "delivered" ? 1 : 0,
    outcome === "rts" ? 1 : 0,
    now,
    recipientId,
  )
  // An erased contact counts locally only: there is no phone left to publish under.
  if (!row.phone) return null
  const totals = sql.exec<{ d: number; t: number }>("SELECT SUM(cod_delivered_count) AS d, SUM(cod_rts_count) AS t FROM recipient_contacts WHERE phone = ?", row.phone).one()
  return { phone: row.phone, delivered: totals.d, rts: totals.t }
}

/** The postal code belongs to the old area: an update that moves the contact without sending a new one clears it. */
const movedArea = (current: string | null, input: { areaId?: unknown }) => (input.areaId !== undefined && input.areaId !== current ? { postalCode: null } : {})

/** Only the fields the caller actually sent: an omitted field keeps its stored value (never becomes empty). */
function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>
}
