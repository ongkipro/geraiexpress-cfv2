// Meja Retur (TASK-404, spec 04 §2, ADR-0005, DEC-206). Intake records condition + photo and custody `rts_at_gerai`;
// the true sender is revealed with an audit row; a 4-digit `Kode Ambil` is shown once to the counter for the WhatsApp
// message and stored only as a salted SHA-256; the condition can be corrected until handback; handback by code (5 wrong → 15 min lock) or owner ID override with a
// reason records custody `rts_returned_to_sender`. Contradicting provider data surfaces as `Status Bertentangan`.
import { isReturnFinished } from "@gx/domain/claims"
import { normalizeSlug } from "@gx/domain/slug"
import { SENDER_COLUMNS } from "../listing"
import { recordCustody } from "../status"
import { ticketsOf, type TicketRef } from "../tickets"

export type ReturnError = { status: number; code: string; message: string; fields?: Record<string, string> }
const err = (status: number, code: string, message: string, fields?: Record<string, string>): { ok: false; error: ReturnError } => ({ ok: false, error: { status, code, message, fields } })

export const STORAGE_DAYS = 14
export const CODE_MAX_WRONG = 5
export const CODE_LOCK_MS = 15 * 60_000
const CONDITIONS = ["baik", "penyok_rusak", "terbuka"] as const
export type Condition = (typeof CONDITIONS)[number]

async function hashCode(code: string, salt: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${code}`))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** CSPRNG 4-digit code, uniform over 0000..9999 (rejection sampling). */
export function newPickupCode(): string {
  const buf = new Uint16Array(1)
  for (;;) {
    crypto.getRandomValues(buf)
    if (buf[0]! < 60000) return String(buf[0]! % 10000).padStart(4, "0")
  }
}

export type IntakeRow = {
  slug: string
  condition: Condition
  photo_r2_key: string | null
  note: string | null
  intake_at: number
  code_issued_at: number | null
  code_attempts: number
  code_locked_until: number | null
  storage_deadline_at: number
  handback_at: number | null
  handback_method: string | null
  claim_offered: number
}

type ShipRow = { slug: string; awb_number: string | null; courier_code: string; status: string; provider_status: string | null; custody_stage: string; true_sender_json: string | null; mask_preset: string | null; provider_status_conflict_at: number | null }

export function findForIntake(sql: SqlStorage, code: string): ShipRow | null {
  const raw = code.trim()
  const slug = normalizeSlug(raw)
  return (
    sql
      .exec<ShipRow>(
        "SELECT slug, awb_number, courier_code, status, provider_status, custody_stage, true_sender_json, mask_preset, provider_status_conflict_at FROM shipments WHERE slug = ? OR UPPER(awb_number) = ? LIMIT 1",
        slug ?? "~",
        raw.replace(/\s+/g, "").toUpperCase(),
      )
      .toArray()[0] ?? null
  )
}

const conditionOf = (v: unknown): Condition | null => CONDITIONS.find((c) => c === v) ?? null
const noteOf = (v: unknown): string | null => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 200) || null : null)
const INVALID_CONDITION = err(422, "INVALID_CONDITION", "Pilih kondisi paket.", { condition: "Pilih kondisi paket." })
const PHOTO_REQUIRED = err(422, "PHOTO_REQUIRED", "Foto paket wajib untuk paket rusak atau terbuka.", { photo: "Ambil foto paket." })

/** Step 1: intake. Allowed only for a parcel that left the outlet (custody handed or provider in transit/return). */
export function intake(sql: SqlStorage, tenantId: string, p: { code: string; condition: unknown; photoKey: string | null; note: unknown; actorId: string }, now: number): { ok: true; value: { slug: string; conflict: boolean } } | { ok: false; error: ReturnError } {
  const s = findForIntake(sql, p.code)
  if (!s) return err(404, "NOT_FOUND", "Paket ini tidak terdaftar di gerai ini.")
  if (!s.awb_number || (s.custody_stage === "none" && (!s.provider_status || s.provider_status === "ready_for_pickup"))) return err(409, "NOT_SENT", "Kiriman ini belum pernah diserahkan ke kurir; tidak bisa diterima sebagai retur.")
  if (s.custody_stage === "rts_returned_to_sender" || s.custody_stage === "cancelled_local") return err(409, "CLOSED", "Kiriman ini sudah selesai; tidak bisa diterima sebagai retur.")
  const condition = conditionOf(p.condition)
  if (!condition) return INVALID_CONDITION
  if (condition !== "baik" && !p.photoKey) return PHOTO_REQUIRED
  const prior = sql.exec<{ slug: string }>("SELECT slug FROM return_intakes WHERE slug = ?", s.slug).toArray()[0]
  if (prior) return err(409, "ALREADY_INTAKEN", "Paket retur ini sudah diterima sebelumnya.")
  const note = noteOf(p.note)
  sql.exec(
    `INSERT INTO return_intakes (slug, tenant_id, condition, photo_r2_key, note, intake_by, intake_at, storage_deadline_at, claim_offered) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    s.slug,
    tenantId,
    condition,
    p.photoKey,
    note,
    p.actorId,
    now,
    now + STORAGE_DAYS * 86_400_000,
    condition === "baik" ? 0 : 1,
  )
  recordCustody(sql, { slug: s.slug, stage: "rts_at_gerai", eventKey: `custody:retur:${s.slug}` }, now)
  // Provider says delivered/lost while the parcel is physically here → `Status Bertentangan` (spec 01 §3).
  const conflict = sql.exec<{ c: number | null }>("SELECT CASE WHEN conflict_resolved_at IS NULL THEN provider_status_conflict_at END AS c FROM shipments WHERE slug = ?", s.slug).one().c !== null
  return { ok: true, value: { slug: s.slug, conflict } }
}

/**
 * Corrects condition, note or photo while the parcel is at the gerai. A photo already on the intake is enough for a
 * damaged one. `Baik` is refused once a claim exists: a local one, or a `damaged` ticket at Mengantar.
 */
export function changeCondition(sql: SqlStorage, p: { slug: string; condition: unknown; photoKey: string | null; note: unknown }): { ok: true; value: { slug: string; from: Condition; to: Condition } } | { ok: false; error: ReturnError } {
  const r = sql.exec<{ condition: Condition; photo_r2_key: string | null; note: string | null; handback_at: number | null; custody_stage: string }>("SELECT r.condition, r.photo_r2_key, r.note, r.handback_at, s.custody_stage FROM return_intakes r JOIN shipments s ON s.slug = r.slug WHERE r.slug = ?", p.slug).toArray()[0]
  if (!r) return err(404, "NOT_INTAKEN", "Paket ini belum diterima di Meja Retur.")
  if (r.handback_at !== null || r.custody_stage !== "rts_at_gerai") return err(409, "ALREADY_RETURNED", "Paket ini sudah diserahkan ke pengirim.")
  const condition = conditionOf(p.condition)
  if (!condition) return INVALID_CONDITION
  const photo = p.photoKey ?? r.photo_r2_key
  if (condition !== "baik" && !photo) return PHOTO_REQUIRED
  if (condition === "baik" && r.condition !== "baik") {
    const claimed = sql.exec("SELECT 1 FROM shipment_claims WHERE shipment_slug = ?1 UNION ALL SELECT 1 FROM mengantar_tickets WHERE shipment_slug = ?1 AND type = 'damaged' LIMIT 1", p.slug).toArray().length > 0
    if (claimed) return err(409, "CLAIM_EXISTS", "Klaim untuk kiriman ini sudah dibuat, jadi kondisi tidak bisa diubah menjadi Baik.")
  }
  sql.exec("UPDATE return_intakes SET condition = ?, photo_r2_key = ?, note = ?, claim_offered = ? WHERE slug = ?", condition, photo, p.note === undefined ? r.note : noteOf(p.note), condition === "baik" ? 0 : 1, p.slug)
  return { ok: true, value: { slug: p.slug, from: r.condition, to: condition } }
}

/** The `Retur` block of the INV detail: what the desk recorded, never a storage key, code hash or salt. */
export type ReturnRecord = { condition: Condition; note: string | null; intake_at: number; has_photo: boolean; handback_at: number | null; handback_method: string | null; handback_reason: string | null }
export function returnRecord(sql: SqlStorage, slug: string): ReturnRecord | null {
  const r = sql.exec<Omit<ReturnRecord, "has_photo"> & { photo: number }>("SELECT condition, note, intake_at, photo_r2_key IS NOT NULL AS photo, handback_at, handback_method, handback_reason FROM return_intakes WHERE slug = ?", slug).toArray()[0]
  if (!r) return null
  const { photo, ...rest } = r
  return { ...rest, has_photo: photo === 1 }
}

/** Step 2: (re)issue the 4-digit code; the plain code is returned once for the WhatsApp message, never stored. */
export async function issueCode(sql: SqlStorage, slug: string, now: number): Promise<{ ok: true; value: { code: string } } | { ok: false; error: ReturnError }> {
  const r = sql.exec<IntakeRow>("SELECT * FROM return_intakes WHERE slug = ?", slug).toArray()[0]
  if (!r) return err(404, "NOT_INTAKEN", "Paket ini belum diterima di Meja Retur.")
  if (r.handback_at) return err(409, "ALREADY_RETURNED", "Paket ini sudah diserahkan ke pengirim.")
  const code = newPickupCode()
  const salt = crypto.randomUUID()
  sql.exec("UPDATE return_intakes SET code_hash = ?, code_salt = ?, code_issued_at = ?, code_attempts = 0, code_locked_until = NULL WHERE slug = ?", await hashCode(code, salt), salt, now, slug)
  return { ok: true, value: { code } }
}

/** Step 3: handback by code (constant-length compare on hashes; 5 wrong → 15 min lock) or owner ID override. */
export async function handback(
  sql: SqlStorage,
  p: { slug: string; code?: unknown; override?: { reason: unknown }; role: "gerai_admin" | "cashier"; actorId: string; storage: DurableObjectStorage },
  now: number,
): Promise<{ ok: true; value: { method: "code" | "id_override" } } | { ok: false; error: ReturnError }> {
  const r = sql.exec<IntakeRow & { code_hash: string | null; code_salt: string | null }>("SELECT * FROM return_intakes WHERE slug = ?", p.slug).toArray()[0]
  if (!r) return err(404, "NOT_INTAKEN", "Paket ini belum diterima di Meja Retur.")
  if (r.handback_at) return err(409, "ALREADY_RETURNED", "Paket ini sudah diserahkan ke pengirim.")
  let method: "code" | "id_override"
  let reason: string | null = null
  if (p.override) {
    if (p.role !== "gerai_admin") return err(403, "OWNER_ONLY", "Serah tanpa kode hanya bisa dilakukan pemilik gerai.")
    reason = typeof p.override.reason === "string" ? p.override.reason.replace(/\s+/g, " ").trim() : ""
    if (reason.length < 5 || reason.length > 200) return err(422, "REASON_REQUIRED", "Tulis alasan dan identitas yang dicek (min. 5 huruf).", { reason: "Wajib diisi." })
    method = "id_override"
  } else {
    if (r.code_locked_until && r.code_locked_until > now) return err(429, "CODE_LOCKED", "Terlalu banyak kode salah. Coba lagi dalam 15 menit atau kirim kode baru.")
    if (!r.code_hash || !r.code_salt) return err(409, "NO_CODE", "Kirim Kode Ambil ke pengirim dulu.")
    const code = typeof p.code === "string" ? p.code.trim() : ""
    if (!/^\d{4}$/.test(code) || (await hashCode(code, r.code_salt)) !== r.code_hash) {
      const attempts = r.code_attempts + 1
      sql.exec("UPDATE return_intakes SET code_attempts = ?, code_locked_until = ? WHERE slug = ?", attempts, attempts >= CODE_MAX_WRONG ? now + CODE_LOCK_MS : null, p.slug)
      return attempts >= CODE_MAX_WRONG ? err(429, "CODE_LOCKED", "Terlalu banyak kode salah. Coba lagi dalam 15 menit atau kirim kode baru.") : err(400, "CODE_WRONG", "Kode Ambil salah.", { code: "Kode tidak cocok." })
    }
    method = "code"
  }
  // The hash was awaited: commit only if nothing changed meanwhile (not handed back, same code), in one step.
  const res = p.storage.transactionSync(() => {
    const done = sql.exec("UPDATE return_intakes SET handback_at = ?, handback_by = ?, handback_method = ?, handback_reason = ?, code_hash = NULL, code_salt = NULL WHERE slug = ? AND handback_at IS NULL AND (? = 'id_override' OR code_hash IS ?)", now, p.actorId, method, reason, p.slug, method, r.code_hash).rowsWritten
    if (!done) return false
    recordCustody(sql, { slug: p.slug, stage: "rts_returned_to_sender", eventKey: `custody:handback:${p.slug}` }, now)
    return true
  })
  if (!res) return err(409, "ALREADY_RETURNED", "Paket ini baru saja diproses. Muat ulang halaman.")
  return { ok: true, value: { method } }
}

/** Mengantar reports the return as finished: its own status, or the last category that courier uses (`isReturnFinished`). */
function returnFinished(sql: SqlStorage, s: { slug: string; status: string; courier_code: string }): boolean {
  if (s.status !== "rts_in_transit") return s.status === "provider_returned"
  return sql
    .exec<{ mapped: string | null; category: string | null; text: string | null }>("SELECT mapped_status AS mapped, raw_category AS category, status_text AS text FROM shipment_events WHERE slug = ? AND source != 'local'", s.slug)
    .toArray()
    .some((e) => isReturnFinished(s.courier_code, e))
}

/**
 * `Diterima di Alamat Retur Lain` (owner): a return Mengantar reports as finished that never came to the gerai leaves
 * the list. Status, custody and claims stay as they are, and a later Meja Retur scan is still accepted.
 */
export function closeElsewhere(sql: SqlStorage, slug: string, reason: unknown, now: number): { ok: true; value: { reason: string } } | { ok: false; error: ReturnError } {
  const s = sql.exec<{ slug: string; status: string; courier_code: string; closed: number | null; intake: number }>("SELECT slug, status, courier_code, return_closed_elsewhere_at AS closed, slug IN (SELECT slug FROM return_intakes) AS intake FROM shipments WHERE slug = ?", slug).toArray()[0]
  if (!s) return err(404, "NOT_FOUND", "Paket ini tidak terdaftar di gerai ini.")
  const why = typeof reason === "string" ? reason.replace(/\s+/g, " ").trim() : ""
  if (why.length < 5 || why.length > 200) return err(422, "REASON_REQUIRED", "Tulis alasannya, 5 sampai 200 karakter.", { reason: "Tulis alasannya, 5 sampai 200 karakter." })
  if (s.intake) return err(409, "ALREADY_INTAKEN", "Paket retur ini sudah diterima di gerai.")
  if (!returnFinished(sql, s)) return err(409, "RETURN_NOT_FINISHED", "Mengantar belum mencatat retur ini selesai, jadi belum bisa ditutup.")
  if (s.closed !== null) return err(409, "ALREADY_CLOSED", "Retur ini sudah ditutup sebelumnya.")
  sql.exec("UPDATE shipments SET return_closed_elsewhere_at = ? WHERE slug = ?", now, slug)
  return { ok: true, value: { reason: why } }
}

export type DeskRow = IntakeRow & { awb_number: string | null; courier_code: string; status: string; provider_status: string | null; conflict: number; cod: number; tickets: TicketRef[] } & Parties
/** Who the parcel belongs to, masking-safe: a masked INV carries only its printed sender (ADR-0005). */
type Parties = { sender: string | null; sender_brand: string | null; recipient: string | null }
/** `finished`: `closeElsewhere` accepts it. */
type IncomingRow = { slug: string; awb_number: string | null; courier_code: string; status: string; finished: boolean } & Parties
const PARTIES = `${SENDER_COLUMNS}, json_extract(s.true_recipient_json, '$.name') AS recipient`

const INCOMING_PAGE = 20

/** `shipments s` whose finished return the owner closed: it went to another address (spec 04 §2, `closeElsewhere`). */
export const CLOSED_ELSEWHERE_SQL = "(s.status IN ('rts_in_transit','provider_returned') AND s.return_closed_elsewhere_at IS NOT NULL)"
/** Coming back and not received yet. */
const UNDER_WAY = `s.status IN ('rts_in_transit','provider_returned') AND NOT ${CLOSED_ELSEWHERE_SQL} AND s.slug NOT IN (SELECT slug FROM return_intakes)`
/** Couriers that send a return to the separate return address of the pickup address (Mengantar update-address). */
const ELSEWHERE_COURIERS = "('JNE','SiCepat','Sap','spx')"
/** A parcel issued before the switch-off keeps the old return address: this long after it, one may still be under way. */
const ELSEWHERE_TAIL_MS = 60 * 86_400_000
export const RETURN_OFF_ACTION = "mengantar.return_address_off"

/** What the desk already knows without asking Mengantar: `none` = no such parcel under way, `yes` = switched off here lately. */
export function returnsElsewhereHint(sql: SqlStorage, now: number): "none" | "yes" | "ask" {
  if (!sql.exec(`SELECT 1 FROM shipments s WHERE ${UNDER_WAY} AND s.courier_code IN ${ELSEWHERE_COURIERS} LIMIT 1`).toArray().length) return "none"
  return sql.exec("SELECT 1 FROM audit_logs WHERE action = ? AND at > ? LIMIT 1", RETURN_OFF_ACTION, now - ELSEWHERE_TAIL_MS).toArray().length ? "yes" : "ask"
}

/**
 * Meja Retur list: open intakes first (oldest), then recent handbacks (7 days). Returns still under way come one page at
 * a time, the longest without news first, with their true total.
 */
export function desk(sql: SqlStorage, now: number, page = 1, pageSize = INCOMING_PAGE): { open: DeskRow[]; returned: DeskRow[]; incoming: IncomingRow[]; incomingPage: { page: number; pageSize: number; total: number; totalPages: number } } {
  const q = (where: string, ...args: SqlStorageValue[]) =>
    sql
      .exec<Omit<DeskRow, "tickets">>(
        `SELECT r.slug, r.condition, r.photo_r2_key, r.note, r.intake_at, r.code_issued_at, r.code_attempts, r.code_locked_until, r.storage_deadline_at, r.handback_at, r.handback_method, r.claim_offered,
                s.awb_number, s.courier_code, s.status, s.provider_status, (s.provider_status_conflict_at IS NOT NULL AND s.conflict_resolved_at IS NULL) AS conflict, COALESCE(s.cod_fee_mode, 'none') != 'none' AS cod, ${PARTIES}
         FROM return_intakes r JOIN shipments s ON s.slug = r.slug LEFT JOIN sender_contacts c ON c.id = s.sender_contact_id WHERE ${where}`,
        ...args,
      )
      .toArray()
  const open = q("r.handback_at IS NULL ORDER BY r.intake_at")
  const returned = q("r.handback_at >= ? ORDER BY r.handback_at DESC", now - 7 * 86_400_000)
  const tickets = ticketsOf(sql, [...open, ...returned].map((r) => r.slug))
  const withTickets = (r: Omit<DeskRow, "tickets">): DeskRow => ({ ...r, tickets: tickets.get(r.slug) ?? [] })
  const total = sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments s WHERE ${UNDER_WAY}`).one().c
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const at = Math.min(page, totalPages)
  return {
    open: open.map(withTickets),
    returned: returned.map(withTickets),
    incoming: sql
      .exec<Omit<IncomingRow, "finished">>(
        `SELECT s.slug, s.awb_number, s.courier_code, s.status, ${PARTIES} FROM shipments s LEFT JOIN sender_contacts c ON c.id = s.sender_contact_id
         WHERE ${UNDER_WAY} ORDER BY s.last_provider_event_at, s.slug LIMIT ? OFFSET ?`,
        pageSize,
        (at - 1) * pageSize,
      )
      .toArray()
      .map((r) => ({ ...r, finished: returnFinished(sql, r) })),
    incomingPage: { page: at, pageSize, total, totalPages },
  }
}
