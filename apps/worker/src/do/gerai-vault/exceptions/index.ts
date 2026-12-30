// `Kendala & Klaim` (TASK-405, spec 04 §3): five sub-filters over this tenant's INVs, per-courier claim countdowns
// (data in `@gx/domain/claims`), claim records with a ready-to-send packet, conflict notes, and the stuck sweep.
import { claimLimit, countdown, holdLimit, isRefused, isReturnFinished, stuckBand, weightAppeal, type Anchors, type ClaimKind, type ClaimLimit, type Countdown, type HoldLimit, type WeightAppeal } from "@gx/domain/claims"
import { FOUND_CATEGORIES, HUB_CATEGORIES, FOUND_STATUSES, isLossReport, LOSS_WORDS } from "@gx/domain/status"
import { ticketsOf, type TicketRef } from "../tickets"

/** `shipment_events e` is a handover the owner took back (`undoHandoverCustody`): the courier never had that parcel. */
export const HANDOVER_UNDONE_SQL = "EXISTS (SELECT 1 FROM shipment_events u WHERE u.event_key = 'undo:' || e.event_key)"

export type ExceptionError = { status: number; code: string; message: string; fields?: Record<string, string> }
const err = (status: number, code: string, message: string, fields?: Record<string, string>): { ok: false; error: ExceptionError } => ({ ok: false, error: { status, code, message, fields } })

export type Bucket = "tidak_bergerak" | "gagal_antar" | "selisih_berat" | "bisa_klaim" | "bertentangan" | "perlu_tindakan"

export type ExceptionRow = {
  slug: string
  awb: string | null
  courier: string
  status: string
  provider_status: string | null
  recipient: string | null
  /** Newest courier scan, also one that changes no status. */
  last_scan_at: number | null
  /** Handed to the courier and not scanned since: the row names the handover, never as a scan. */
  handed_over_at: number | null
  band: string | null
  /** The courier reports it lost (spec 01 §3): the claim kind is `hilang`. */
  reported_lost: boolean
  /** The first of `claim_options`, for readers that show one kind; it is expired only when every option is. */
  claim_kind: ClaimKind | null
  deadline_at: number | null
  countdown: Countdown | null
  /** One kind, or `isi_kurang` and `rusak` for a return that arrived opened and has no claim yet. */
  claim_options: Array<{ kind: ClaimKind; deadline_at: number | null; countdown: Countdown }>
  /** `ticketId`: the INV's `damaged` ticket; the claim then follows it and is never moved by hand. `refunded`: a Mengantar refund paid it. */
  claim: { id: string; status: string; kind: string; ticketId: string | null; refunded: boolean } | null
  tickets: TicketRef[]
  /** Newest courier sentence of a failed delivery, only in the `gagal_antar` bucket; null = the courier sent none. */
  courier_note: { text: string; at: number } | null
  /** Estimated time left to instruct the courier; only in the `gagal_antar` bucket. */
  hold: HoldLimit | null
  adjustment_idr: number | null
  /** Weighed at the counter, and the kilograms the order was made with; the courier's own weight is not reported by Mengantar. */
  actual_weight_gram: number | null
  billable_weight_gram: number | null
  /** Filing deadline of a weight appeal; only in the `selisih_berat` bucket. */
  weight_appeal: WeightAppeal | null
  conflict_note: string | null
  /** `failed`, `reconciliation_needed` and `cancel_unknown` are why such an INV is in `perlu_tindakan`. */
  dispatch_state: string
  /** Why a `perlu_tindakan` row needs a person when its dispatch state does not say so. */
  needs: "paid_unissued" | "cancelled_after_handover" | null
  /** The courier cancelled it before pickup and the cancel at Mengantar still has to be finished (spec 04 §3). */
  courier_cancelled: boolean
  /** Only a Non-COD order was charged when it was created, so only its fee comes back. */
  cod: boolean
}

type Ship = {
  slug: string
  awb_number: string | null
  courier_code: string
  status: string
  provider_status: string | null
  custody_stage: string
  last_provider_event_at: number | null
  issued_at: number | null
  created_at: number
  provider_status_conflict_at: number | null
  conflict_note: string | null
  conflict_resolved_at: number | null
  true_recipient_json: string | null
  lost: number
}

const quoted = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(",")
const upper = (col: string) => `UPPER(TRIM(COALESCE(${col}, '')))`
/** `isLossReport` over `shipment_events e`. */
const LOSS_EVENT = `(${upper("e.raw_category")} IN (${quoted(LOSS_WORDS)}) OR ${upper("e.status_text")} IN (${quoted(LOSS_WORDS)}))`
/**
 * The courier reports the parcel lost: status `lost`, or a loss report that no later movement, return or delivery
 * answers (spec 01 §3). Read from the history, never stored, so a found parcel corrects itself. The status guard keeps
 * the history lookup off finished INVs.
 */
const LOST = `(s.provider_status IS 'lost' OR (s.status NOT IN ('draft','delivered','rts_at_gerai','rts_returned_to_sender') AND COALESCE((SELECT ${LOSS_EVENT} AS loss FROM shipment_events e
  WHERE e.slug = s.slug AND e.source != 'local' AND (${LOSS_EVENT} OR e.mapped_status IN (${quoted(FOUND_STATUSES)}) OR ${upper("e.raw_category")} IN (${quoted(FOUND_CATEGORIES)}))
  ORDER BY e.event_at DESC, loss DESC LIMIT 1), 0)))`
export const isReportedLost = (sql: SqlStorage, slug: string): boolean => sql.exec(`SELECT 1 FROM shipments s WHERE s.slug = ? AND ${LOST}`, slug).toArray().length > 0

/**
 * Newest courier scan of `shipments s`: the winning status event, or a later one that changes no status (transit
 * categories, a courier's own scan code). `last_provider_event_at` alone is the ordering key, not the last scan. No scan,
 * neither as an event nor as that key: a waiting or failed pickup and a loss report. Before the pickup, and for a lost
 * parcel, also no code but a hub scan: it may be the booking (`ON PROCESS`).
 */
const LAST_SCAN_SQL = `NULLIF(MAX(CASE WHEN s.provider_status NOT IN ('ready_for_pickup','lost') THEN COALESCE(s.last_provider_event_at, 0) ELSE 0 END, COALESCE((SELECT MAX(e.event_at) FROM shipment_events e
  WHERE e.slug = s.slug AND e.source != 'local' AND e.mapped_status IS NOT 'ready_for_pickup' AND ${upper("e.raw_category")} NOT IN ('PICKUP_FAILED_API','ERROR') AND NOT ${LOSS_EVENT}
    AND (e.mapped_status IS NOT NULL OR ${upper("e.raw_category")} IN (${quoted(HUB_CATEGORIES)}) OR COALESCE(s.provider_status, 'ready_for_pickup') NOT IN ('ready_for_pickup','lost'))), 0)), 0)`
/** Since when a parcel stands still: its newest scan, or the handover when that is later. */
export const LAST_MOVED_SQL = `NULLIF(MAX(COALESCE(${LAST_SCAN_SQL}, 0), CASE WHEN s.status = 'handed_to_courier' THEN COALESCE(s.custody_at, 0) ELSE 0 END), 0)`

/** Grams the order was made with (`weight` in kg on the INV's frozen quote); the stored counter figure without a quote. */
const quoteGram = (from: string) => `(SELECT NULLIF(CAST(ROUND(CAST(q.provider_weight_kg_text AS REAL) * 1000) AS INTEGER), 0) FROM quote_snapshots q WHERE ${from})`
export const BILLED_GRAM_SQL = `COALESCE(${quoteGram("q.id = s.quote_snapshot_id")}, ${quoteGram("q.shipment_slug = s.slug ORDER BY q.quoted_at DESC, q.rowid DESC LIMIT 1")}, s.billable_weight_gram)`

const SHIP_COLUMNS = `s.slug, s.awb_number, s.courier_code, s.status, s.provider_status, s.custody_stage, s.last_provider_event_at, s.issued_at, s.created_at,
              s.provider_status_conflict_at, s.conflict_note, s.conflict_resolved_at, s.true_recipient_json, ${LOST} AS lost`
const readShip = (sql: SqlStorage, slug: string): Ship | null => sql.exec<Ship>(`SELECT ${SHIP_COLUMNS} FROM shipments s WHERE s.slug = ?`, slug).toArray()[0] ?? null

type Ev = { mapped: string | null; category: string | null; text: string | null; at: number }
const courierEvents = (sql: SqlStorage, slug: string): Ev[] =>
  sql.exec<Ev>("SELECT mapped_status AS mapped, raw_category AS category, status_text AS text, event_at AS at FROM shipment_events WHERE slug = ? AND source != 'local' ORDER BY event_at, rowid", slug).toArray()
const firstAt = (ev: Ev[], is: (e: Ev) => boolean): number | null => ev.find(is)?.at ?? null

/** A transit category that maps to no status, yet shows that the parcel moves. */
const isTransit = (e: Ev): boolean => (FOUND_CATEGORIES as readonly string[]).includes((e.category ?? "").trim().toUpperCase())
const isDelivered = (e: Ev): boolean => e.mapped === "delivered"

/** First report of the newest loss; a claim that is open keeps it after the parcel moved again. */
function lossReportedAt(ev: Ev[]): number | null {
  const loss = (e: Ev) => isLossReport(e.category, e.text)
  const found = (e: Ev) => !loss(e) && ((FOUND_STATUSES as readonly string[]).includes(e.mapped ?? "") || isTransit(e))
  let start: number | null = null
  let over = true
  // Within one instant a loss report is the last word, as in `LOST`.
  for (const e of [...ev].sort((a, b) => a.at - b.at || Number(loss(a)) - Number(loss(b)))) {
    if (loss(e)) {
      if (over) start = e.at
      over = false
    } else if (found(e)) over = true
  }
  return start
}

/** As `firstAt`, unless a later event of another status took it back (a false `DELIVERED`): then the next one, or none. */
function standingAt(ev: Ev[], is: (e: Ev) => boolean, undoes: (e: Ev) => boolean): number | null {
  const undone = Math.max(0, ...ev.filter((e) => e.mapped !== null && e.mapped !== "ready_for_pickup" && !is(e) && undoes(e)).map((e) => e.at))
  return firstAt(ev, (e) => is(e) && e.at >= undone)
}
/** When the courier reported the return as finished, unless it named another status since. */
const returnedAtOf = (ev: Ev[], courier: string): number | null => standingAt(ev, (e) => isReturnFinished(courier, e), (e) => !isDelivered(e))
/** The return stands as finished, by its history and `also` this event. */
export const returnStandsFinished = (sql: SqlStorage, slug: string, courier: string, ...also: Ev[]): boolean => returnedAtOf([...courierEvents(sql, slug), ...also], courier) !== null

const newestAt = (s: Ship, ev: Ev[]): number | null => Math.max(s.last_provider_event_at ?? 0, ev.at(-1)?.at ?? 0) || null
/**
 * The courier said more than that the parcel waits for pickup. An event without a mapped status counts only as a transit
 * category or a loss report: `PICKUP_FAILED_API` and booking codes have none either, and come before the pickup.
 */
const beyondPickup = (s: Ship, ev: Ev[]): boolean => (s.provider_status ?? "ready_for_pickup") !== "ready_for_pickup" || ev.some((e) => (e.mapped === null ? isTransit(e) || isLossReport(e.category, e.text) : e.mapped !== "ready_for_pickup"))

function anchorsOf(sql: SqlStorage, s: Ship): Anchors {
  const ev = courierEvents(sql, s.slug)
  const pickedUp = sql.exec<{ t: number | null }>(`SELECT MIN(event_at) AS t FROM shipment_events e WHERE slug = ? AND (mapped_status = 'in_transit' OR (raw_category = 'handed_to_courier' AND NOT ${HANDOVER_UNDONE_SQL}))`, s.slug).one().t
  return {
    heardAt: newestAt(s, ev) ?? s.issued_at ?? s.created_at,
    // A deadline starts from an event that happened, never from an earlier stand-in: that would refuse too early. So
    // once the parcel moved, an event without a mapped status is a later status too, and the issue of the resi is none.
    lastStatusAt: beyondPickup(s, ev) ? newestAt(s, ev) : null,
    lostAt: lossReportedAt(ev) ?? (s.provider_status === "lost" ? s.last_provider_event_at : null),
    // Without a pickup event: the first one that is only possible after it.
    pickedUpAt: pickedUp ?? firstAt(ev, (e) => e.mapped !== null && e.mapped !== "ready_for_pickup" && e.mapped !== "cancelled"),
    deliveredAt: standingAt(ev, isDelivered, () => true),
    returnStartedAt: firstAt(ev, (e) => e.mapped === "rts_in_transit" || e.mapped === "provider_returned"),
    returnedAt: returnedAtOf(ev, s.courier_code),
  }
}

function weightAppealOf(sql: SqlStorage, s: Ship, now: number): WeightAppeal {
  // The order exists at Mengantar from its successful `create_order`; an order held for balance gets `issued_at` later.
  const created = sql.exec<{ t: number | null }>("SELECT MIN(created_at) AS t FROM dispatch_journal WHERE slug = ? AND op = 'create_order' AND state = 'done'", s.slug).one().t
  const ev = courierEvents(sql, s.slug)
  return weightAppeal(s.courier_code, { createdAt: created ?? s.issued_at, deliveredAt: standingAt(ev, isDelivered, () => true), returnedAt: returnedAtOf(ev, s.courier_code) }, now)
}

type ClaimRow = { id: string; status: string; kind: ClaimKind; deadline_at: number | null; paid_invoice_id: string | null }
const UNSUBMITTED = ["draft", "expired"]

/**
 * What the INV can be claimed for, the kind that still needs work first: lost → `hilang`; damaged or opened at Meja
 * Retur → the kind already filed, else `rusak` for a damaged one and both for an opened one; then any claim opened by
 * hand. Without open work, its newest claim. A paid claim settles the INV, a rejected one only its own kind.
 */
function claimKindsOf(sql: SqlStorage, s: Ship, claims: ClaimRow[]): ClaimKind[] {
  const paid = claims.find((c) => c.status === "paid")
  if (paid) return [paid.kind]
  const decided = (k: ClaimKind) => claims.some((c) => c.kind === k && c.status === "rejected")
  if (s.lost && !decided("hilang")) return ["hilang"]
  const intake = sql.exec<{ condition: string }>("SELECT condition FROM return_intakes WHERE slug = ?", s.slug).toArray()[0]?.condition
  const filed = claims.filter((c) => c.kind !== "hilang")
  const open = filed.find((c) => c.status !== "rejected")
  if ((intake === "penyok_rusak" || intake === "terbuka") && open) return [open.kind]
  if (intake === "penyok_rusak" && !decided("rusak")) return ["rusak"]
  if (intake === "terbuka" && !filed.length) return ["isi_kurang", "rusak"]
  const last = claims.find((c) => c.status !== "rejected") ?? claims[0]
  return last ? [last.kind] : []
}

type ClaimState = { claim: ClaimRow | null; options: ExceptionRow["claim_options"] }
function claimStateOf(sql: SqlStorage, s: Ship, now: number): ClaimState {
  const claims = sql.exec<ClaimRow>("SELECT id, status, kind, deadline_at, paid_invoice_id FROM shipment_claims WHERE shipment_slug = ? ORDER BY created_at DESC, id DESC", s.slug).toArray()
  const kinds = claimKindsOf(sql, s, claims)
  const claim = claims.find((c) => c.kind === kinds[0]) ?? null
  // The deadline of a claim that was sent stays as it was then.
  const sent = claim !== null && !UNSUBMITTED.includes(claim.status)
  const anchors = kinds.length && !sent ? anchorsOf(sql, s) : null
  const options = kinds.map((kind) => {
    const l: ClaimLimit = anchors ? claimLimit(s.courier_code, kind, anchors) : { at: claim!.deadline_at, refuseAt: claim!.deadline_at }
    return { kind, deadline_at: l.at, countdown: countdown(l, now) }
  })
  return { claim, options: options.sort((a, b) => Number(a.countdown.expired) - Number(b.countdown.expired)) }
}

/**
 * `Bisa Klaim` holds open work only: lost, a damaged or opened return, or a claim opened by hand. A rejected claim closes
 * its own kind (a rejected `rusak` never hides a later `hilang`). A paid one settles the INV, because Mengantar's refund
 * names the resi and never the kind; so does a ticket it decided. An expired claim stays until the owner closes it:
 * Mengantar still accepts a late one.
 */
const hasClaim = (which: string) => `EXISTS (SELECT 1 FROM shipment_claims k WHERE k.shipment_slug = s.slug AND ${which})`
const CLAIMABLE = `((${LOST} AND NOT ${hasClaim("k.status = 'rejected' AND k.kind = 'hilang'")})
    OR EXISTS (SELECT 1 FROM return_intakes i WHERE i.slug = s.slug AND i.condition != 'baik' AND NOT ${hasClaim("k.status = 'rejected' AND (k.kind = 'rusak' OR (k.kind = 'isi_kurang' AND i.condition = 'terbuka'))")})
    OR ${hasClaim("k.status != 'rejected'")})
  AND NOT ${hasClaim("k.status = 'paid'")}
  AND NOT EXISTS (SELECT 1 FROM mengantar_tickets m WHERE m.shipment_slug = s.slug AND m.type = 'damaged' AND m.claim_result IN ('Approved','Disapproved'))`
/** A claimable INV nobody filed yet: no claim that waits for Mengantar and no `damaged` ticket (bell kind `claim_waiting`). */
const CLAIM_UNFILED = `${CLAIMABLE}
  AND NOT EXISTS (SELECT 1 FROM shipment_claims k WHERE k.shipment_slug = s.slug AND k.status IN ('submitted','approved'))
  AND NOT EXISTS (SELECT 1 FROM mengantar_tickets m WHERE m.shipment_slug = s.slug AND m.type = 'damaged')`
const CLAIM_UNFILED_SQL = `SELECT 1 FROM shipments s WHERE ${CLAIM_UNFILED}`
export const claimUnfiled = (sql: SqlStorage, slug: string): boolean => sql.exec(`${CLAIM_UNFILED_SQL} AND s.slug = ?`, slug).toArray().length > 0

/**
 * The courier cancelled an issued parcel nobody handed over: Mengantar deletes the order (and returns the fee of a paid
 * one) only after our own cancel. `CANCEL_REFUSED`: Mengantar already answered such a cancel with "not deleted", which
 * is final. A refusal from before we knew of the courier's cancellation says nothing about it: that order was still
 * active. Compared with when the cancellation was first recorded: Mengantar can send it again, with a newer time.
 */
const COURIER_CANCELLED = "s.dispatch_state = 'issued' AND s.provider_status = 'cancelled' AND s.custody_stage = 'none'"
const CANCEL_REFUSED = `COALESCE((SELECT j.error GLOB 'NOT_DELETED*' AND j.created_at >= COALESCE((SELECT MIN(e.recorded_at) FROM shipment_events e WHERE e.slug = s.slug AND e.source != 'local' AND e.mapped_status = 'cancelled'), 0)
    FROM dispatch_journal j WHERE j.slug = s.slug AND j.op = 'cancel_order' ORDER BY j.created_at DESC, j.rowid DESC LIMIT 1), 0)`
/** The courier cancelled it and our own cancel still has to finish it. */
export const CANCEL_WAITS = `(${COURIER_CANCELLED} AND NOT ${CANCEL_REFUSED})`
/** The same two answers for one INV: our cancel still has to finish it, or Mengantar refused and only a ticket helps. */
export function courierCancel(sql: SqlStorage, slug: string): { courier_cancelled: boolean; cancel_refused: boolean } {
  const r = sql.exec<{ waits: number | null; refused: number | null }>(`SELECT ${CANCEL_WAITS} AS waits, (${COURIER_CANCELLED} AND ${CANCEL_REFUSED}) AS refused FROM shipments s WHERE s.slug = ?`, slug).toArray()[0]
  return { courier_cancelled: r?.waits === 1, cancel_refused: r?.refused === 1 }
}
/** Paid at the counter and still without a resi: no other list names the INV (`Semua` shows it too). */
export const PAID_DRAFT = "s.dispatch_state = 'draft' AND s.counter_payment_status = 'paid'"
/** A Paket Massal batch that is still ready or issuing works through its own rows. */
const PAID_UNISSUED = `(${PAID_DRAFT} AND NOT EXISTS (SELECT 1 FROM bulk_import_batches b WHERE b.id = s.bulk_batch_id AND b.state IN ('ready','dispatching')))`
/** The courier cancelled a parcel it already has: the gerai must get it back (it leaves at the Meja Retur scan). */
const CANCELLED_AFTER_HANDOVER = "(s.dispatch_state = 'issued' AND s.provider_status = 'cancelled' AND s.custody_stage = 'handed_to_courier')"
/** `Perlu Tindakan` over `shipments s`: the bucket, the tab badge and the Beranda count that opens it. */
export const NEEDS_ACTION_WHERE = `(s.dispatch_state IN ('failed','reconciliation_needed','cancel_unknown') OR ${CANCEL_WAITS} OR ${PAID_UNISSUED} OR ${CANCELLED_AFTER_HANDOVER})`

/** The Kiriman menu badge: the same rows as `Kiriman perlu tindakan` on Beranda. */
export const needsActionCount = (sql: SqlStorage): number => sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM shipments s WHERE ${NEEDS_ACTION_WHERE}`).one().n

/** A failed delivery that can still be instructed: one the courier lost is claim work. */
const DELIVERY_FAILED = `s.status = 'undelivery_hold' AND NOT ${LOST}`
const FIRST_FAILED_AT = `(SELECT MIN(e.event_at) FROM shipment_events e WHERE e.slug = s.slug AND e.source != 'local' AND e.mapped_status = 'undelivery_hold' AND NOT ${LOSS_EVENT})`

const BUCKET_WHERE: Record<Bucket, string> = {
  tidak_bergerak: `s.status IN ('in_transit','handed_to_courier') AND ${LAST_MOVED_SQL} < ?`,
  gagal_antar: DELIVERY_FAILED,
  selisih_berat: "s.slug IN (SELECT shipment_slug FROM finance_discrepancies WHERE kind = 'adjustment' AND resolved_at IS NULL)",
  bisa_klaim: CLAIMABLE,
  bertentangan: "s.provider_status_conflict_at IS NOT NULL AND s.conflict_resolved_at IS NULL",
  // Issuing/cancelling problems that need a person (also counted in the `Kendala & Klaim` tab badge).
  perlu_tindakan: NEEDS_ACTION_WHERE,
}

/**
 * The tab badge uses exactly the union of the bucket predicates with the same live 48-hour cut-off as the buckets
 * (an integer literal for `now − 48 h`, so the composed listing SQL needs no extra bound parameter).
 */
export function kendalaWhere(now: number): string {
  const cutoff = Math.trunc(now - 48 * 3600_000)
  return `(${(Object.keys(BUCKET_WHERE) as Bucket[]).map((b) => (b === "tidak_bergerak" ? BUCKET_WHERE[b].replace("?", String(cutoff)) : BUCKET_WHERE[b])).map((w) => `(${w})`).join(" OR ")})`
}

export function bucketCounts(sql: SqlStorage, now: number): Record<Bucket, number> {
  const out = {} as Record<Bucket, number>
  for (const b of Object.keys(BUCKET_WHERE) as Bucket[]) {
    out[b] = sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments s WHERE ${BUCKET_WHERE[b]}`, ...(b === "tidak_bergerak" ? [now - 48 * 3600_000] : [])).one().c
  }
  return out
}

/**
 * Age of a `tidak_bergerak` row, on the bands of `stuckBand` (@gx/domain/claims): `2-4` = 2 to 4 days without a scan,
 * `5+` = 5 days or more. Beranda counts and the Kendala list use this same predicate, so a count equals its list.
 */
export type StuckAge = "2-4" | "5+"
export const STUCK_AGES: readonly StuckAge[] = ["2-4", "5+"]
const AGE_SQL: Record<StuckAge, string> = { "2-4": ` AND ${LAST_MOVED_SQL} >= ?`, "5+": ` AND ${LAST_MOVED_SQL} < ?` }
/** Both bands split at 5 days without a scan. */
const fiveDays = (now: number) => now - 5 * 86_400_000

export function stuckAgeCounts(sql: SqlStorage, now: number): Record<StuckAge, number> {
  const out = {} as Record<StuckAge, number>
  for (const a of STUCK_AGES) out[a] = sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments s WHERE ${BUCKET_WHERE.tidak_bergerak}${AGE_SQL[a]}`, now - 48 * 3600_000, fiveDays(now)).one().c
  return out
}

const ROW_LIMIT = 200
/** `claim` still has to be sent, and at least one kind is not certainly late (an unknown deadline counts). */
const needsFiling = (c: ClaimState): boolean => (c.claim === null || UNSUBMITTED.includes(c.claim.status)) && c.options.some((o) => !o.countdown.expired)

/** INVs with a claim that still has to be filed and can be: Beranda `Klaim belum diajukan` and the bell. */
export const claimsToFile = (sql: SqlStorage, now: number): number =>
  sql.exec<Ship>(`SELECT ${SHIP_COLUMNS} FROM shipments s WHERE ${CLAIM_UNFILED}`).toArray().filter((s) => needsFiling(claimStateOf(sql, s, now))).length

/** Beranda `Klaim belum diajukan` and `Gagal diantar`: exactly the rows their Kendala links open. */
export function claimWork(sql: SqlStorage, now: number): { deliveryFailed: number; claimable: number } {
  return {
    deliveryFailed: sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments s WHERE ${DELIVERY_FAILED}`).one().c,
    claimable: claimsToFile(sql, now),
  }
}

/** `Bisa Klaim`: what still has to be filed by its nearest deadline (no date last), then sent claims, then expired ones. */
function claimOrder(c: ClaimState, tickets: TicketRef[] = []): [number, number] {
  if (tickets.some((t) => t.type === "damaged") || (c.claim && !UNSUBMITTED.includes(c.claim.status))) return [1, 0]
  if (!needsFiling(c)) return [2, 0]
  return [0, Math.min(...c.options.filter((o) => !o.countdown.expired).map((o) => o.deadline_at ?? Number.MAX_SAFE_INTEGER))]
}

/** `filing` (`bisa_klaim` only): the rows Beranda counts as `Klaim belum diajukan`. */
export function listBucket(sql: SqlStorage, bucket: Bucket, now: number, age?: StuckAge, filing = false): ExceptionRow[] {
  const aged = bucket === "tidak_bergerak" && age ? age : null
  const onlyFiling = bucket === "bisa_klaim" && filing
  const found = sql
    .exec<Ship & Pick<ExceptionRow, "actual_weight_gram" | "billable_weight_gram" | "dispatch_state" | "needs"> & { first_failed_at: number | null; cancel_waits: number | null; cod_fee_mode: string | null; last_scan_at: number | null; moved_at: number | null }>(
      `SELECT ${SHIP_COLUMNS}, s.actual_weight_gram, ${BILLED_GRAM_SQL} AS billable_weight_gram, ${bucket === "gagal_antar" ? FIRST_FAILED_AT : "NULL"} AS first_failed_at,
              s.dispatch_state, CASE WHEN ${PAID_DRAFT} THEN 'paid_unissued' WHEN ${CANCELLED_AFTER_HANDOVER} THEN 'cancelled_after_handover' END AS needs,
              ${CANCEL_WAITS} AS cancel_waits, s.cod_fee_mode, ${LAST_SCAN_SQL} AS last_scan_at, ${LAST_MOVED_SQL} AS moved_at
       FROM shipments s WHERE ${onlyFiling ? CLAIM_UNFILED : BUCKET_WHERE[bucket]}${aged ? AGE_SQL[aged] : ""} ORDER BY COALESCE(first_failed_at, moved_at, s.issued_at, s.created_at)${bucket === "bisa_klaim" ? "" : ` LIMIT ${ROW_LIMIT}`}`,
      ...(bucket === "tidak_bergerak" ? [now - 48 * 3600_000] : []),
      ...(aged ? [fiveDays(now)] : []),
    )
    .toArray()
    .map((s) => ({ s, state: claimStateOf(sql, s, now) }))
    .filter((x) => !onlyFiling || needsFiling(x.state))
  const tickets = ticketsOf(sql, found.map((x) => x.s.slug))
  // Sorted before the cut, so an urgent claim is never dropped.
  const rows = (bucket === "bisa_klaim" ? found.map((x) => ({ ...x, order: claimOrder(x.state, tickets.get(x.s.slug)) })).sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]) : found).slice(0, ROW_LIMIT)
  const out = rows.map(({ s, state: { claim, options } }): ExceptionRow => {
    // NULL when one amount is unknown (an invoice over several INVs without a split): never a sum that is too low.
    const adj = sql.exec<{ a: number | null }>("SELECT CASE WHEN COUNT(actual_idr) = COUNT(*) THEN SUM(ABS(actual_idr)) END AS a FROM finance_discrepancies WHERE shipment_slug = ? AND kind = 'adjustment' AND resolved_at IS NULL", s.slug).one().a
    const mine = tickets.get(s.slug) ?? []
    // Only a failed-delivery entry: an older transit sentence would read as the reason.
    const note =
      bucket === "gagal_antar"
        ? (sql.exec<{ text: string; at: number }>("SELECT status_text AS text, event_at AS at FROM shipment_events WHERE slug = ? AND mapped_status = 'undelivery_hold' AND status_text IS NOT NULL ORDER BY event_at DESC, recorded_at DESC LIMIT 1", s.slug).toArray()[0] ?? null)
        : null
    return {
      slug: s.slug,
      awb: s.awb_number,
      courier: s.courier_code,
      status: s.status,
      provider_status: s.provider_status,
      recipient: s.true_recipient_json ? ((JSON.parse(s.true_recipient_json) as { name?: string }).name ?? null) : null,
      last_scan_at: s.last_scan_at,
      handed_over_at: s.moved_at !== s.last_scan_at ? s.moved_at : null,
      band: stuckBand(s.moved_at, now),
      reported_lost: s.lost === 1,
      claim_kind: options[0]?.kind ?? null,
      deadline_at: options[0]?.deadline_at ?? null,
      countdown: options[0]?.countdown ?? null,
      claim_options: options,
      claim: claim ? { id: claim.id, status: claim.status, kind: claim.kind, ticketId: mine.find((t) => t.type === "damaged")?.ticketId ?? null, refunded: claim.paid_invoice_id !== null } : null,
      tickets: mine,
      courier_note: note,
      hold: bucket === "gagal_antar" ? holdLimit(s.courier_code, s.first_failed_at, now) : null,
      adjustment_idr: adj,
      actual_weight_gram: s.actual_weight_gram,
      billable_weight_gram: s.billable_weight_gram,
      weight_appeal: bucket === "selisih_berat" ? weightAppealOf(sql, s, now) : null,
      conflict_note: s.conflict_note,
      dispatch_state: s.dispatch_state,
      needs: s.needs,
      courier_cancelled: s.cancel_waits === 1,
      cod: (s.cod_fee_mode ?? "none") !== "none",
    }
  })
  // The parcel that goes back first comes first; one without a date (SPX) goes last.
  return bucket === "gagal_antar" ? out.sort((a, b) => (a.hold?.until ?? Infinity) - (b.hold?.until ?? Infinity) || 0) : out
}

/** `c` (a row of `shipment_claims`) belongs to an INV that has a paid claim: that one settles the INV. */
const SETTLED = "EXISTS (SELECT 1 FROM shipment_claims p WHERE p.shipment_slug = c.shipment_slug AND p.status = 'paid')"
const isSettled = (sql: SqlStorage, slug: string): boolean => sql.exec("SELECT 1 FROM shipment_claims WHERE shipment_slug = ? AND status = 'paid'", slug).toArray().length > 0
const settledErr = () => err(409, "CLAIM_SETTLED", "Klaim lain untuk kiriman ini sudah dibayar.")

const kindOf = (v: unknown): ClaimKind | undefined => (["rusak", "hilang", "isi_kurang"] as const).find((k) => k === v)

/** Opens (or returns) a claim; refused only when the window certainly closed (`isRefused`) and Mengantar has not `refunded` it yet. */
export function openClaim(sql: SqlStorage, tenantId: string, p: { slug: string; kind: unknown; note: unknown; evidence: string[]; actorId: string; refunded?: boolean }, now: number): { ok: true; value: { id: string; deadline_at: number | null } } | { ok: false; error: ExceptionError } {
  const s = readShip(sql, p.slug)
  if (!s) return err(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
  const kind = kindOf(p.kind)
  if (!kind) return err(422, "INVALID_KIND", "Pilih jenis klaim.", { kind: "Pilih jenis klaim." })
  if (!s.awb_number) return err(409, "NO_AWB", "Kiriman ini belum punya resi.")
  const existing = sql.exec<{ id: string; deadline_at: number | null }>("SELECT id, deadline_at FROM shipment_claims WHERE shipment_slug = ? AND kind = ?", p.slug, kind).toArray()[0]
  if (existing) return { ok: true, value: existing }
  if (isSettled(sql, p.slug)) return settledErr()
  const limit = claimLimit(s.courier_code, kind, anchorsOf(sql, s))
  if (!p.refunded && isRefused(limit, now)) return err(409, "CLAIM_EXPIRED", "Batas waktu klaim untuk ekspedisi ini sudah lewat.")
  const note = typeof p.note === "string" ? p.note.replace(/\s+/g, " ").trim().slice(0, 500) || null : null
  const id = crypto.randomUUID()
  sql.exec(
    "INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, deadline_at, note, evidence_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)",
    id,
    tenantId,
    p.slug,
    kind,
    limit.at,
    note,
    JSON.stringify(p.evidence.slice(0, 10)),
    p.actorId,
    now,
    now,
  )
  return { ok: true, value: { id, deadline_at: limit.at } }
}

// `submitted` records something done outside this list, so the deadline does not matter: also from `expired`.
const NEXT: Record<string, string[]> = { draft: ["submitted"], submitted: ["approved", "rejected"], approved: ["paid"], rejected: [], paid: [], expired: ["submitted"] }

export function moveClaim(sql: SqlStorage, id: string, to: unknown, now: number): { ok: true } | { ok: false; error: ExceptionError } {
  const c = sql.exec<{ shipment_slug: string; status: string }>("SELECT shipment_slug, status FROM shipment_claims WHERE id = ?", id).toArray()[0]
  if (!c) return err(404, "CLAIM_NOT_FOUND", "Klaim tidak ditemukan.")
  if (ticketsOf(sql, [c.shipment_slug]).get(c.shipment_slug)?.some((t) => t.type === "damaged")) return err(409, "CLAIM_FOLLOWS_TICKET", "Status klaim ini mengikuti tiket Mengantar.")
  const target = String(to)
  if (!NEXT[c.status]?.includes(target)) return err(409, "INVALID_TRANSITION", "Status klaim tidak bisa diubah ke tahap ini.")
  if (target === "paid" && isSettled(sql, c.shipment_slug)) return settledErr()
  sql.exec(
    `UPDATE shipment_claims SET status = ?, submitted_at = CASE WHEN ? = 'submitted' THEN ? ELSE submitted_at END, decided_at = CASE WHEN ? IN ('approved','rejected') THEN ? ELSE decided_at END, updated_at = ? WHERE id = ?`,
    target,
    target,
    now,
    target,
    now,
    now,
    id,
  )
  return { ok: true }
}

const NOT_CLAIMED = "Tidak diklaim"
/**
 * `Tutup, Tidak Diklaim`: the owner gives up a claim that is late, or perhaps late where the app never refuses
 * (`Countdown.closable`). The claim of that kind becomes `rejected`, so the INV leaves `Bisa Klaim`; without a record
 * one is written, because `openClaim` refuses an expired window. A `damaged` ticket sent later opens it again.
 */
export function closeClaim(sql: SqlStorage, tenantId: string, p: { slug: string; kind: unknown; actorId: string }, now: number): { ok: true; value: { kind: ClaimKind } } | { ok: false; error: ExceptionError } {
  const s = readShip(sql, p.slug)
  if (!s) return err(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
  if (ticketsOf(sql, [p.slug]).get(p.slug)?.some((t) => t.type === "damaged")) return err(409, "CLAIM_FOLLOWS_TICKET", "Status klaim ini mengikuti tiket Mengantar.")
  const { claim, options } = claimStateOf(sql, s, now)
  const option = options.find((o) => o.kind === p.kind)
  if (!option || (claim && !UNSUBMITTED.includes(claim.status)) || options.some((o) => !o.countdown.closable)) return err(409, "CLAIM_NOT_EXPIRED", "Klaim ini masih bisa diajukan atau sudah diproses.")
  if (claim) sql.exec("UPDATE shipment_claims SET status = 'rejected', note = CASE WHEN note IS NULL THEN ?1 ELSE ?1 || '. ' || note END, decided_at = ?2, updated_at = ?2 WHERE id = ?3", NOT_CLAIMED, now, claim.id)
  else
    sql.exec(
      "INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, deadline_at, note, evidence_json, decided_at, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 'rejected', ?5, ?6, '[]', ?7, ?8, ?7, ?7)",
      crypto.randomUUID(),
      tenantId,
      p.slug,
      option.kind,
      option.deadline_at,
      NOT_CLAIMED,
      now,
      p.actorId,
    )
  return { ok: true, value: { kind: option.kind } }
}

export type ClaimMove = { id: string; from: string; to: "submitted" | "approved" | "rejected"; ticketId: string }

/**
 * The claim of an INV follows its `damaged` ticket (Mengantar decides, spec 04 §3.2). A paid claim, newest or not,
 * settles the INV and nothing moves there any more; else the newest claim
 * becomes `approved`, `rejected`, or `submitted` while Mengantar has not decided (also from `expired`, and from
 * `rejected` on an appeal). One idempotent pass over the whole mirror: it also repairs rows older than this rule and
 * replies that bypass `upsertTicket`. Returns the moves; the caller writes the audit.
 */
export function syncClaimsFromTickets(sql: SqlStorage, now: number): ClaimMove[] {
  const moves = sql
    .exec<ClaimMove & { filed_at: number | null; ticket_at: number }>(
      `WITH t AS (
         SELECT shipment_slug, ticket_id, created_at, updated_at, CASE claim_result WHEN 'Approved' THEN 'approved' WHEN 'Disapproved' THEN 'rejected' ELSE 'submitted' END AS target,
                ROW_NUMBER() OVER (PARTITION BY shipment_slug ORDER BY updated_at DESC, ticket_id DESC) AS n
         FROM mengantar_tickets WHERE type = 'damaged' AND shipment_slug IS NOT NULL
       ), c AS (
         SELECT id, shipment_slug, status, ROW_NUMBER() OVER (PARTITION BY shipment_slug ORDER BY created_at DESC, id DESC) AS n
         FROM shipment_claims
       )
       SELECT c.id, c.status AS "from", t.target AS "to", t.ticket_id AS ticketId, t.created_at AS filed_at, t.updated_at AS ticket_at
       FROM c JOIN t ON t.shipment_slug = c.shipment_slug AND t.n = 1 WHERE c.n = 1 AND NOT ${SETTLED} AND c.status != t.target`,
    )
    .toArray()
  for (const m of moves) {
    sql.exec("UPDATE shipment_claims SET status = ?, submitted_at = COALESCE(submitted_at, ?), decided_at = ?, updated_at = ? WHERE id = ?", m.to, m.filed_at ?? now, m.to === "submitted" ? null : m.ticket_at, now, m.id)
  }
  return moves.map((m) => ({ id: m.id, from: m.from, to: m.to, ticketId: m.ticketId }))
}

/**
 * A Mengantar `typeRefund` linked to an INV pays one claim of it (spec 09 §2.2), whatever the local state: the refund is
 * the stronger evidence, also for a draft, an expired one, or, when nothing else is there, one that was rejected or given
 * up (its note `Tidak diklaim` goes, it is no longer true). A claim the owner marked paid by hand gets the invoice. That
 * claim comes first. An INV a refund already settled gets no second paid claim, not from the same invoice read again and
 * not from another one (a split refund). The sync calls it only for a refund of kind `claim` (`refundKind`).
 */
export function markClaimPaid(sql: SqlStorage, slug: string, invoiceId: string, now: number): number {
  if (sql.exec("SELECT 1 FROM shipment_claims WHERE shipment_slug = ? AND status = 'paid' AND paid_invoice_id IS NOT NULL", slug).toArray().length) return 0
  return sql
    .exec(
      `UPDATE shipment_claims SET status = 'paid', paid_invoice_id = ?, decided_at = COALESCE(decided_at, ?), updated_at = ?,
         note = CASE WHEN status = 'rejected' AND note = '${NOT_CLAIMED}' THEN NULL WHEN status = 'rejected' AND note LIKE '${NOT_CLAIMED}. %' THEN SUBSTR(note, ${NOT_CLAIMED.length + 3}) ELSE note END
       WHERE id = (
         SELECT id FROM shipment_claims WHERE shipment_slug = ? AND (status IN ('approved','submitted','draft','expired','rejected') OR (status = 'paid' AND paid_invoice_id IS NULL))
         ORDER BY CASE status WHEN 'paid' THEN 0 WHEN 'approved' THEN 1 WHEN 'submitted' THEN 2 WHEN 'rejected' THEN 4 ELSE 3 END, created_at DESC, id DESC LIMIT 1) RETURNING id`,
      invoiceId,
      now,
      now,
      slug,
    )
    .toArray().length
}

/** Owner note on a `Status Bertentangan` item; `resolve` closes it (custody stays as verified). */
export function noteConflict(sql: SqlStorage, slug: string, note: unknown, resolve: boolean, now: number): { ok: true } | { ok: false; error: ExceptionError } {
  const n = typeof note === "string" ? note.replace(/\s+/g, " ").trim() : ""
  if (n.length < 5 || n.length > 300) return err(422, "NOTE_REQUIRED", "Tulis catatan hasil pengecekan (min. 5 huruf).", { note: "Wajib diisi." })
  const r = sql.exec("UPDATE shipments SET conflict_note = ?, conflict_resolved_at = ? WHERE slug = ? AND provider_status_conflict_at IS NOT NULL RETURNING slug", n, resolve ? now : null, slug).toArray()
  return r.length ? { ok: true } : err(404, "NO_CONFLICT", "Kiriman ini tidak sedang bertentangan.")
}

/**
 * Works out the deadline of every unsubmitted claim again, because a later courier event can move it, and expires the
 * ones that are certainly late (on every read, and in the daily sweep alongside `flagStuck`). A claim expired by an older
 * date becomes a draft again. A paid claim settles the INV, so a draft that was never sent is closed with it. Returns
 * how many expired by date.
 */
export function expireClaims(sql: SqlStorage, now: number): number {
  sql.exec(`UPDATE shipment_claims AS c SET status = 'expired', updated_at = ? WHERE status = 'draft' AND ${SETTLED}`, now)
  let expired = 0
  let next: number | null = null
  for (const c of sql.exec<{ id: string; shipment_slug: string; kind: ClaimKind; status: string; deadline_at: number | null }>(`SELECT id, shipment_slug, kind, status, deadline_at FROM shipment_claims c WHERE status IN ('draft','expired') AND NOT ${SETTLED}`).toArray()) {
    const s = readShip(sql, c.shipment_slug)
    if (!s) continue
    const l = claimLimit(s.courier_code, c.kind, anchorsOf(sql, s))
    const status = isRefused(l, now) ? "expired" : "draft"
    if (status !== c.status || l.at !== c.deadline_at) sql.exec("UPDATE shipment_claims SET status = ?, deadline_at = ?, updated_at = ? WHERE id = ?", status, l.at, now, c.id)
    if (status === "expired" && c.status === "draft") expired++
    if (status === "draft" && l.refuseAt !== null) next = Math.min(next ?? Infinity, l.refuseAt)
  }
  // Draft claims expire on their own deadline even in an idle gerai (no poll, no reads): one timer at the next one.
  if (next !== null) sql.exec("INSERT INTO vault_timers (name, due_at) VALUES ('claim_expiry', ?) ON CONFLICT(name) DO UPDATE SET due_at = excluded.due_at", next)
  else sql.exec("DELETE FROM vault_timers WHERE name = 'claim_expiry'")
  return expired
}
