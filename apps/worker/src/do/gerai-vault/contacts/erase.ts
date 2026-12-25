// `Hapus Data Pribadi` (IAM-11, spec 05 §5): the owner erases the personal data of an archived contact for good. The row
// keeps its id and counts; finished shipments keep their own copy (`true_sender_json`, `true_recipient_json`). An empty
// phone is the erased mark: `normalizePhone08` never returns one, so no migration and no extra column are needed.
import { normalizePhone08 } from "@gx/domain/contacts"
import { enqueueOutbox } from "../core/outbox"
import { CLOSED_ELSEWHERE_SQL } from "../returns"
import { TICKET_IN_PROCESS_SQL } from "../tickets"
import { ERASED_NAME, readRecipient, readSender } from "./index"

export type ContactKind = "sender" | "recipient"
export type EraseResult = { ok: true; already: boolean } | { ok: false; error: { status: number; code: string; message: string } }

const err = (status: number, code: string, message: string): EraseResult => ({ ok: false, error: { status, code, message } })

/** The stored phone: null = no such contact, "" = already erased. */
export function contactPhone(sql: SqlStorage, kind: ContactKind, id: string): string | null {
  return (kind === "sender" ? readSender(sql, id)?.true_phone : readRecipient(sql, id)?.phone) ?? null
}

/**
 * What still needs the contact, checked in this order (alias `s`). A counter draft nobody paid for does not: it can never
 * be issued with an erased contact (`setParties`, `readyToDispatch`). A Paket Massal draft is cancelled from its batch;
 * a batch without INVs yet does not refuse either: it can no longer be created (`bulkMaterialize`).
 */
const BLOCKERS: Array<{ code: string; where: string; message: (inv: string) => string }> = [
  {
    code: "RETURN_OPEN",
    where: `((s.dispatch_state != 'cancelled' AND s.status IN ('rts_in_transit','provider_returned','rts_at_gerai') AND NOT ${CLOSED_ELSEWHERE_SQL}) OR s.slug IN (SELECT slug FROM return_intakes WHERE handback_at IS NULL))`,
    message: (inv) => `Retur ${inv} belum selesai. Selesaikan returnya dulu, lalu hapus data kontak ini.`,
  },
  {
    code: "SHIPMENT_ACTIVE",
    where: `(s.dispatch_state IN ('issuing_in_flight','reconciliation_needed','provider_unpaid_hold','failed','cancel_in_flight','cancel_unknown')
      OR (s.dispatch_state = 'draft' AND (s.counter_payment_status = 'paid' OR s.bulk_batch_id IS NOT NULL))
      OR (s.dispatch_state = 'issued' AND s.status NOT IN ('delivered','lost','cancelled','rts_returned_to_sender') AND NOT ${CLOSED_ELSEWHERE_SQL}))`,
    message: (inv) => `Kiriman ${inv} belum selesai. Tunggu sampai selesai atau batalkan dulu, lalu hapus data kontak ini.`,
  },
  {
    code: "CLAIM_OPEN",
    where: `(s.slug IN (SELECT shipment_slug FROM shipment_claims WHERE status IN ('draft','submitted','approved'))
      OR s.slug IN (SELECT shipment_slug FROM mengantar_tickets WHERE type IN ('rts','damaged') AND shipment_slug IS NOT NULL AND COALESCE(claim_result, '') NOT IN ('Approved','Disapproved') AND (status = 'Replied' OR ${TICKET_IN_PROCESS_SQL})))`,
    message: (inv) => `Klaim ${inv} masih berjalan. Selesaikan klaimnya dulu, lalu hapus data kontak ini.`,
  },
  {
    code: "COD_PAYOUT_OPEN",
    where: "s.dispatch_state = 'issued' AND s.status = 'delivered' AND s.cod_fee_mode != 'none' AND s.sender_cod_payable_idr > COALESCE(s.sender_cod_paid_idr, 0)",
    message: (inv) => `Uang COD ${inv} belum dibayarkan ke pengirim. Bayarkan dulu, lalu hapus data kontak ini.`,
  },
]

/** Overwrites every personal value of one contact row, and the cached Mengantar score of its phone. */
export function wipeContact(sql: SqlStorage, kind: ContactKind, id: string, now: number): void {
  const phone = contactPhone(sql, kind, id)
  if (phone === null) return
  const cached = normalizePhone08(phone)
  if (cached) sql.exec("DELETE FROM receiver_score_cache WHERE phone = ?", cached)
  if (kind === "sender") {
    sql.exec(
      `UPDATE sender_contacts SET true_name = ?, true_phone = '', wa_verified_at = NULL, wa_verified_by = NULL, wa_verify_method = NULL,
         true_street = NULL, true_area_id = NULL, true_area_label = NULL, true_postal_code = NULL, display_brand_name = NULL, display_brand_phone = NULL,
         mengantar_dropshipper_id = NULL, mengantar_dropshipper_key = NULL, is_archived = 1, updated_at = ? WHERE id = ?`,
      ERASED_NAME,
      now,
      id,
    )
  } else {
    sql.exec(
      `UPDATE recipient_contacts SET name = ?, phone = '', linked_sender_id = NULL, mengantar_area_id = NULL, province_name = NULL, city_name = NULL,
         district_name = NULL, subdistrict_name = NULL, postal_code = NULL, street_address = '', address_note = NULL, is_archived = 1, updated_at = ? WHERE id = ?`,
      ERASED_NAME,
      now,
      id,
    )
  }
}

/**
 * Erases one contact inside the caller's transaction. `phone` and `phoneHmac` were read before it (the HMAC is async);
 * `dispatching` are the INVs being issued right now, whose request already holds the contact in memory.
 */
export function eraseContact(sql: SqlStorage, p: { kind: ContactKind; id: string; phone: string; phoneHmac: string; dispatching: ReadonlySet<string> }, now: number): EraseResult {
  const { kind, id } = p
  const row = kind === "sender" ? readSender(sql, id) : readRecipient(sql, id)
  const phone = contactPhone(sql, kind, id)
  if (!row || phone === null) return err(404, "CONTACT_NOT_FOUND", "Kontak tidak ditemukan.")
  if (phone === "") return { ok: true, already: true }
  if (phone !== p.phone) return err(409, "CONTACT_CHANGED", "Data kontak ini baru saja berubah. Muat ulang halaman, lalu coba lagi.")
  if (row.is_archived !== 1) return err(409, "CONTACT_NOT_ARCHIVED", "Arsipkan kontak ini dulu, lalu hapus datanya.")
  const column = kind === "sender" ? "s.sender_contact_id" : "s.recipient_contact_id"
  const inv = (slug: string) => `INV ${slug.toUpperCase()}`
  for (const b of BLOCKERS) {
    const hit = sql.exec<{ slug: string }>(`SELECT s.slug FROM shipments s WHERE ${column} = ? AND ${b.where} ORDER BY s.created_at DESC LIMIT 1`, id).toArray()[0]
    if (hit) return err(409, b.code, b.message(inv(hit.slug)))
  }
  for (const slug of p.dispatching) {
    if (sql.exec(`SELECT 1 FROM shipments s WHERE s.slug = ? AND ${column} = ?`, slug, id).toArray().length) return err(409, "SHIPMENT_ACTIVE", BLOCKERS[1]!.message(inv(slug)))
  }
  wipeContact(sql, kind, id, now)
  if (kind === "recipient") unpublishRisk(sql, phone, p.phoneHmac, (row as { risk_version: number }).risk_version, now)
  return { ok: true, already: false }
}

// ---- D1 `recipient_risk_index`: one row per phone HMAC, the sum of this gerai's contacts with that phone -------------

/**
 * Publishes the counts of every contact with this phone, above the version D1 may hold: the sum of the row versions, or
 * `floor` when contacts left the phone (one row carries the lift, as in restore/merge). A removal still waiting for D1 is
 * replaced: it would otherwise run after these counts and delete them. Null = no contact has the phone.
 */
export function publishRisk(sql: SqlStorage, phone: string, hmac: string, floor: number, now: number): number | null {
  const r = sql
    .exec<{ id: string | null; d: number; t: number; v: number }>("SELECT MIN(id) AS id, COALESCE(SUM(cod_delivered_count), 0) AS d, COALESCE(SUM(cod_rts_count), 0) AS t, COALESCE(SUM(risk_version), 0) AS v FROM recipient_contacts WHERE phone = ?", phone)
    .one()
  if (r.id === null) return null
  const removal = sql.exec<{ v: number | null }>("SELECT MAX(version) AS v FROM outbox WHERE topic = 'recipient_risk_index' AND entity_key = ? AND json_extract(payload_json, '$.erased') = 1", hmac).one().v
  if (removal !== null) sql.exec("DELETE FROM outbox WHERE topic = 'recipient_risk_index' AND entity_key = ?", hmac)
  const version = Math.max(r.v, floor + 1, (removal ?? 0) + 1)
  if (version > r.v) sql.exec("UPDATE recipient_contacts SET risk_version = risk_version + ? WHERE id = ?", version - r.v, r.id)
  enqueueOutbox(sql, "recipient_risk_index", hmac, version, { delivered_count: r.d, rts_count: r.t, last_event_at: now }, now)
  return version
}

/** A contact of `leftVersion` no longer has this phone: its counts leave D1, and the row goes with the last contact. */
function unpublishRisk(sql: SqlStorage, phone: string, hmac: string, leftVersion: number, now: number): void {
  if (leftVersion === 0) return
  const rest = sql.exec<{ v: number }>("SELECT COALESCE(SUM(risk_version), 0) AS v FROM recipient_contacts WHERE phone = ?", phone).one().v
  if (publishRisk(sql, phone, hmac, rest + leftVersion, now) === null) withdrawRisk(sql, hmac, leftVersion, now)
}

export type PhoneKey = { phone: string; hmac: string }
/** After an edit gave a recipient another phone: its counts follow to the new number and leave the old one. */
export function moveRisk(sql: SqlStorage, recipientId: string, from: PhoneKey, to: PhoneKey, now: number): void {
  const version = readRecipient(sql, recipientId)?.risk_version ?? 0
  // No COD outcome yet, so nothing was ever published for this contact.
  if (version === 0) return
  unpublishRisk(sql, from.phone, from.hmac, version, now)
  publishRisk(sql, to.phone, to.hmac, 0, now)
}

/** Takes a phone out of `recipient_risk_index`. A count still waiting for a retry would otherwise come back after it. */
export function withdrawRisk(sql: SqlStorage, hmac: string, version: number, now: number): void {
  sql.exec("DELETE FROM outbox WHERE topic = 'recipient_risk_index' AND entity_key = ?", hmac)
  enqueueOutbox(sql, "recipient_risk_index", hmac, version + 1, { erased: true }, now)
}
