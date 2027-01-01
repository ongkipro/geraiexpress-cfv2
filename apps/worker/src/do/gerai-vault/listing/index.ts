// `Kiriman` list (TASK-311, DEC-213/220, spec 06 menu 3, visual 06 §1 / 07 `/kiriman`): tab filters with live counts,
// search by INV/AWB/name/phone, period (created time, WIB bounds from the caller), courier and print filters, keyset
// pagination, and the owner CSV. Pure SQL over this tenant object's tables.
import { kendalaWhere, LAST_MOVED_SQL, PAID_DRAFT } from "../exceptions"
import { courierRefusedWhere, payableWhere } from "../payment"
import { RECIPIENT_AREA_SQL, RECIPIENT_NAME_SQL, SENDER_BRAND_SQL, SENDER_NAME_SQL } from "../contacts"
import { PICKUP_FAILED_AT } from "../pickup"
import { openDraftWhere } from "../minisite"
import { normalizeSlug } from "@gx/domain/slug"
import { normalizePhone08 } from "@gx/domain/contacts"
import { COD_MODE_LABEL, codeLabel, PAYMENT_LABEL, PAYMENT_METHOD_LABEL, STATUS_LABEL } from "@gx/domain/status"

export const TABS = ["semua", "belum-dibayar", "draf-qr", "menunggu-saldo", "pickup", "kendala", "retur"] as const
export type Tab = (typeof TABS)[number]

/**
 * Each tab is one SQL predicate over `shipments s`. Abandoned counter drafts never show (they have no AWB yet); a draft
 * that is already paid does, because the customer waits for its resi.
 */
const TAB_WHERE_BASE: Record<Exclude<Tab, "kendala">, string> = {
  semua: `(s.dispatch_state != 'draft' OR (${PAID_DRAFT}))`,
  "belum-dibayar": `s.dispatch_state != 'draft' AND ${payableWhere("s")} AND s.counter_payment_status = 'unpaid'`,
  "draf-qr": "s.dispatch_state = 'draft' AND s.entry_channel = 'minisite_qr'",
  "menunggu-saldo": "s.dispatch_state = 'provider_unpaid_hold'",
  pickup: "s.dispatch_state = 'issued' AND s.status = 'ready_for_pickup'",
  retur: "s.status IN ('rts_in_transit','provider_returned','rts_at_gerai')",
}

/**
 * What Beranda and Keuangan count: a resi was issued and the INV is not cancelled (alias `s`). The `+` keeps this term
 * off the index: nearly every row has one of the two states, so a period must be read by `issued_at` (TASK-912).
 */
export const ISSUED_WHERE = "+s.dispatch_state IN ('issued','provider_unpaid_hold') AND s.issued_at IS NOT NULL"
/** `INV belum dibayar` and `Menunggu saldo` as the tabs define them (alias `s`); the Beranda counts use the same text. */
export const UNPAID_WHERE = TAB_WHERE_BASE["belum-dibayar"]
export const HOLD_WHERE = TAB_WHERE_BASE["menunggu-saldo"]
/** Backlog tabs: without a chosen period they list every open row, however old (visual 11 §1: a count opens its rows). */
export const BACKLOG: ReadonlySet<Tab> = new Set<Tab>(["belum-dibayar", "menunggu-saldo"])

/** An issued INV with a masking preset: only the printed sender may be shown, never the true one (ADR-0005). */
const MASKED = "s.mask_preset IS NOT NULL AND s.mask_preset != 'standar_gerai' AND s.dispatch_state NOT IN ('draft','failed')"
const SHOWN_SENDER = `CASE WHEN ${MASKED} THEN json_extract(s.mask_snapshot_json, '$.sender.name') ELSE ${SENDER_NAME_SQL} END`
/** Masking-safe sender columns over `shipments s` and `sender_contacts c`. */
export const SENDER_COLUMNS = `${SHOWN_SENDER} AS sender,
              CASE WHEN ${MASKED} THEN NULL ELSE ${SENDER_BRAND_SQL} END AS sender_brand`

/** Tab predicates at `now`: `kendala` is exactly the `Kendala & Klaim` buckets (badge == items shown in the tab). */
const tabWhere = (now: number): Record<Tab, string> => ({ ...TAB_WHERE_BASE, kendala: kendalaWhere(now) })

export interface ListQuery {
  tab: Tab
  q: string
  fromMs: number
  toMs: number
  /** The caller chose no period: the backlog tabs ignore the bounds, every other tab keeps them. */
  defaultPeriod?: boolean
  courier: string | null
  printed: "semua" | "belum" | "sudah"
  cursor: string | null
  /** 1-based page number (overrides `cursor` when provided, enabling numbered Page Nav). */
  page?: number | null
  limit: number
  /** Exactly this courier AWB (spaces and case ignored), however old: the period is not applied. */
  awb?: string | null
  /** DEC-251C `Paket Macet`: issued, still moving, no courier scan (or issue/creation) for at least N days; 0 = all. */
  stuckDays?: 0 | 2 | 3 | 5 | 7
  /** `?terbit=1` (the Beranda figures): only INVs that count as issued, and the period is their issue time. */
  issuedOnly?: boolean
  /**
   * Whose complete phone number `q` may match (ADR-0005): `staff` = any party, also the true sender of a masked INV,
   * who asks for the parcel at the counter; `contacts` = an API key with `contacts:read`, never that sender. Absent = none.
   */
  phones?: "staff" | "contacts"
}

export const STUCK_DAYS = [2, 3, 5, 7] as const
/** A shipment the courier still holds (issued, not delivered, returned or cancelled). */
const MOVING = "s.dispatch_state = 'issued' AND s.status IN ('ready_for_pickup','handed_to_courier','in_transit','undelivery_hold')"

export type ListRow = {
  slug: string
  created_at: number
  issued_at: number | null
  courier_code: string
  service_code: string
  awb_number: string | null
  print_count: number
  sender: string | null
  sender_brand: string | null
  recipient: string | null
  recipient_area: string | null
  // null on a pre-booking: nothing is quoted yet, so there is no amount and no payment state
  cod_fee_mode: string | null
  counter_due_idr: number | null
  cod_collection_total_idr: number | null
  counter_payment_status: string | null
  counter_payment_method: string | null
  status: string
  dispatch_state: string
  /** 1 = refused or cancelled by the courier: no counter payment is taken for it. */
  courier_refused: number
  bulk_batch_id: string | null
  /** When the courier reported a failed pickup, while that is its newest news; null otherwise. */
  pickup_failed_at: number | null
  /** 1 = counts in Beranda and Keuangan (`ISSUED_WHERE`). */
  is_issued: number
  /** Set only on a mini-site pre-booking that has no INV row yet (`Draf QR`). */
  booking_expires_at: number | null
  booking_claimed_at: number | null
  booking_weight_gram: number | null
  // owner-only (stripped for Kasir by the API projection)
  effective_gerai_cost_idr: number | null
  estimated_margin_idr: number | null
}

/** Case-insensitive `column` contains the bound term. Not LIKE: `%` and `_` stay literal, and D1/DO refuse a LIKE pattern over 50 bytes. */
const contains = (column: string) => `instr(LOWER(${column}), LOWER(?)) > 0`

/** The phone `q` may match; `~` matches none. */
const phoneTerm = (q: ListQuery) => (q.phones && normalizePhone08(q.q.trim())) || "~"

function filters(q: ListQuery, now: number): { where: string; params: SqlStorageValue[] } {
  const parts: string[] = []
  const params: SqlStorageValue[] = []
  if (q.issuedOnly) parts.push(ISSUED_WHERE)
  if (q.courier) {
    parts.push("s.courier_code = ?")
    params.push(q.courier)
  }
  if (q.printed !== "semua") parts.push(q.printed === "sudah" ? "s.print_count > 0" : "s.print_count = 0")
  if (q.stuckDays) {
    parts.push(`${MOVING} AND COALESCE(${LAST_MOVED_SQL}, s.issued_at, s.created_at) <= ?`)
    params.push(now - q.stuckDays * 86_400_000)
  }
  if (q.awb) {
    parts.push("UPPER(s.awb_number) = ?")
    params.push(q.awb.replace(/\s+/g, "").toUpperCase())
  }
  const term = q.q.trim()
  if (term) {
    const slug = normalizeSlug(term)
    // Only what the rows show may match: a hit on the hidden sender of a masked INV would tell who it is, without a reveal.
    parts.push(
      `(s.slug = ? OR UPPER(s.awb_number) = ? OR ${contains(RECIPIENT_NAME_SQL)} OR ${contains(SHOWN_SENDER)} OR (NOT (${MASKED}) AND ${contains(SENDER_BRAND_SQL)})
        OR r.phone = ? OR (c.true_phone = ?${q.phones === "staff" ? "" : ` AND NOT (${MASKED})`}))`,
    )
    const phone = phoneTerm(q)
    params.push(slug ?? "~", term.replace(/\s+/g, "").toUpperCase(), term, term, term, phone, phone)
  }
  return { where: parts.join(" AND ") || "1 = 1", params }
}

const between = (column: string, q: ListQuery) => `${column} >= ${Math.trunc(q.fromMs)} AND ${column} < ${Math.trunc(q.toMs)}`
const periodWhere = (q: ListQuery) => between(q.issuedOnly ? "s.issued_at" : "s.created_at", q)

/** The mini-site pre-bookings `Draf QR` adds under the same filters; null when a filter can only match an INV row. */
function bookings(q: ListQuery, now: number): { where: string; params: SqlStorageValue[] } | null {
  if (q.issuedOnly || q.courier || q.printed === "sudah" || q.stuckDays || q.awb) return null
  const parts = [openDraftWhere(now), between("d.created_at", q)]
  const params: SqlStorageValue[] = []
  const term = q.q.trim()
  if (term) {
    const phone = phoneTerm(q)
    parts.push(`(d.slug = ? OR ${contains("d.recipient_name")} OR ${contains("d.sender_name")} OR ${contains("d.sender_store")} OR d.recipient_phone = ? OR d.sender_phone = ?)`)
    params.push(normalizeSlug(term) ?? "~", term, term, term, phone, phone)
  }
  return { where: parts.join(" AND "), params }
}
const countBookings = (sql: SqlStorage, b: ReturnType<typeof bookings>): number =>
  b ? sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM minisite_drafts d WHERE ${b.where}`, ...b.params).one().n : 0

/** One tab's rows inside the period (integer literals, so the per-tab counts need no extra bound parameters). */
function tabInPeriod(q: ListQuery, now: number): Record<Tab, string> {
  const where = tabWhere(now)
  const period = periodWhere(q)
  return Object.fromEntries(TABS.map((t) => [t, q.awb || (q.defaultPeriod && BACKLOG.has(t)) ? `(${where[t]})` : `(${where[t]}) AND ${period}`])) as Record<Tab, string>
}

const FROM = "FROM shipments s LEFT JOIN recipient_contacts r ON r.id = s.recipient_contact_id LEFT JOIN sender_contacts c ON c.id = s.sender_contact_id LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id"

/**
 * Counts per tab under the same search/period/courier/print filters (badges stay honest while filtering). `now` is
 * the caller's single timestamp (Sol R1-8): the rows, the counts, the `kendala` deadlines and the `Paket Macet`
 * cut-off of one request all use the same millisecond.
 */
export function tabCounts(sql: SqlStorage, q: ListQuery, now: number = Date.now()): Record<Tab, number> {
  const f = filters(q, now)
  const where = tabInPeriod(q, now)
  const cols = TABS.map((t) => `SUM(CASE WHEN ${where[t]} THEN 1 ELSE 0 END) AS "${t}"`).join(", ")
  const row = sql.exec<Record<Tab, number | null>>(`SELECT ${cols} ${FROM} WHERE ${f.where}${q.awb || q.defaultPeriod ? "" : ` AND ${periodWhere(q)}`}`, ...f.params).one()
  const counts = Object.fromEntries(TABS.map((t) => [t, row[t] ?? 0])) as Record<Tab, number>
  counts["draf-qr"] += countBookings(sql, bookings(q, now))
  return counts
}

const ROW = `s.slug AS slug, s.created_at AS created_at, s.issued_at, s.courier_code, s.service_code, s.awb_number, s.print_count, ${SENDER_COLUMNS},
              ${RECIPIENT_NAME_SQL} AS recipient, ${RECIPIENT_AREA_SQL} AS recipient_area, s.cod_fee_mode, s.counter_due_idr, s.cod_collection_total_idr, s.counter_payment_status,
              s.counter_payment_method, s.status, s.dispatch_state, ${courierRefusedWhere("s")} AS courier_refused, s.bulk_batch_id, ${PICKUP_FAILED_AT} AS pickup_failed_at, (${ISSUED_WHERE}) AS is_issued,
              NULL AS booking_expires_at, NULL AS booking_claimed_at, NULL AS booking_weight_gram, q.effective_gerai_cost_idr, q.estimated_margin_idr`
/** The same columns, in the same order, for a pre-booking without an INV row. */
const BOOKING_ROW = `d.slug AS slug, d.created_at AS created_at, NULL, '', '', NULL, 0, d.sender_name, d.sender_store,
              d.recipient_name, d.recipient_area_label, NULL, NULL, NULL, NULL,
              NULL, 'draft', 'draft', 0, NULL, NULL, 0,
              d.expires_at, d.claimed_at, d.weight_gram, NULL, NULL`

/**
 * One page, newest first. Supports both keyset `cursor` and 1-based numbered `page` pagination. `Draf QR` also lists the
 * pre-bookings without an INV row, unless `withBookings` is false (the CSV holds INV rows only).
 */
export function listShipments(
  sql: SqlStorage,
  q: ListQuery,
  now: number = Date.now(),
  withBookings = true,
): { items: ListRow[]; nextCursor: string | null; total: number; page: number; pageSize: number; totalPages: number } {
  const f = filters(q, now)
  const baseParts = [tabInPeriod(q, now)[q.tab], f.where]
  const b = withBookings && q.tab === "draf-qr" ? bookings(q, now) : null
  const total = sql.exec<{ n: number }>(`SELECT COUNT(*) AS n ${FROM} WHERE ${baseParts.join(" AND ")}`, ...f.params).one().n + countBookings(sql, b)
  const limit = Math.min(200, Math.max(1, q.limit))
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const usePage = typeof q.page === "number" && Number.isFinite(q.page) && q.page >= 1
  const page = usePage ? Math.min(Math.floor(q.page!), totalPages) : 1
  const m = !usePage && q.cursor ? /^(\d{1,16}):([0-9a-z]{7})$/.exec(q.cursor) : null
  const after = (a: string) => (m ? ` AND (${a}.created_at < ? OR (${a}.created_at = ? AND ${a}.slug < ?))` : "")
  const afterParams = m ? [Number(m[1]), Number(m[1]), m[2]!] : []
  const offset = usePage ? (page - 1) * limit : 0
  const rows = sql
    .exec<ListRow>(
      `SELECT ${ROW} ${FROM} WHERE ${baseParts.join(" AND ")}${after("s")}
       ${b ? `UNION ALL SELECT ${BOOKING_ROW} FROM minisite_drafts d WHERE ${b.where}${after("d")}` : ""}
       ORDER BY created_at DESC, slug DESC LIMIT ? OFFSET ?`,
      ...f.params,
      ...afterParams,
      ...(b ? [...b.params, ...afterParams] : []),
      limit + 1,
      offset,
    )
    .toArray()
  const more = rows.length > limit
  const items = rows.slice(0, limit)
  const last = items[items.length - 1]
  return { items, nextCursor: more && last ? `${last.created_at}:${last.slug}` : null, total, page, pageSize: limit, totalPages }
}

// Codes become the words of the list; the status is the state the list shows (dispatch state until a resi is issued).
const CSV_COLUMNS: Array<[string, (r: ListRow) => string | number | null]> = [
  ["INV", (r) => `INV ${r.slug.toUpperCase()}`],
  ["Dibuat (WIB)", (r) => wib(r.created_at)],
  ["Terbit (WIB)", (r) => (r.issued_at === null ? null : wib(r.issued_at))],
  ["Kurir", (r) => r.courier_code],
  ["Layanan", (r) => r.service_code],
  ["Resi", (r) => r.awb_number],
  ["Pengirim", (r) => r.sender],
  ["Penerima", (r) => r.recipient],
  ["Kecamatan", (r) => r.recipient_area],
  ["Mode COD", (r) => codeLabel(COD_MODE_LABEL, r.cod_fee_mode)],
  ["Tagihan Loket", (r) => (r.dispatch_state === "cancelled" ? null : r.counter_due_idr)],
  ["Total COD", (r) => (r.dispatch_state === "cancelled" ? null : r.cod_collection_total_idr)],
  ["Pembayaran", (r) => codeLabel(PAYMENT_LABEL, r.counter_payment_status)],
  ["Cara Bayar", (r) => codeLabel(PAYMENT_METHOD_LABEL, r.counter_payment_method)],
  ["Status", (r) => codeLabel(STATUS_LABEL, r.dispatch_state === "issued" ? r.status : r.dispatch_state)],
  // Only what Beranda and Keuangan count, so the columns add up to them; anything else is an empty cell, never 0.
  ["Biaya Gerai", (r) => (r.is_issued ? r.effective_gerai_cost_idr : null)],
  ["Estimasi Laba", (r) => (r.is_issued ? r.estimated_margin_idr : null)],
]
const CSV_MAX_ROWS = 5000

export const wib = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 16).replace("T", " ")
// Formula-injection guard for spreadsheet apps (=, +, -, @ at the start of a text cell).
export const cell = (v: unknown) => {
  if (v === null || v === undefined) return ""
  let s = String(v)
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Owner CSV of the filtered INV rows (max 5.000, newest first) with cost and margin columns, at one `now`. */
export function exportCsv(sql: SqlStorage, q: ListQuery, now: number = Date.now()): { csv: string; rows: number; truncated: boolean } {
  const out: ListRow[] = []
  let cursor: string | null = null
  // One cut-off for every page of the export (Sol R1-8).
  do {
    const page = listShipments(sql, { ...q, cursor, limit: 200 }, now, false)
    out.push(...page.items)
    cursor = page.nextCursor
  } while (cursor && out.length < CSV_MAX_ROWS)
  const lines = [CSV_COLUMNS.map(([h]) => h), ...out.map((r) => CSV_COLUMNS.map(([, of]) => cell(of(r))))]
  return { csv: `\uFEFF${lines.map((l) => l.join(",")).join("\r\n")}\r\n`, rows: out.length, truncated: !!cursor }
}
