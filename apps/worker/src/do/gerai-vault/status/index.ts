// Shipment status inside the tenant object (spec 01 §2.7, §3). Synchronous SQL helpers: callers run them inside
// `transactionSync` so the observation, the history row, the projection and the `shipment_index` outbox row commit
// together.
import { combine, keyOf, compareKeys, reduceCustody, type CustodyStage, type EffectiveStatus, type ProviderObservation, type ProviderStatus, HUB_RANK, FOUND_CATEGORIES, isHubScan, isLossReport, mapMengantarCategory, parseJakartaMinute } from "@gx/domain/status"
import type { OrderItem } from "@gx/mengantar-sdk"
import { redactString } from "@gx/telemetry"
import { raiseWaiting, settleWaiting } from "../../../notifications"
import { enqueueOutbox } from "../core/outbox"
import { CANCEL_WAITS, claimUnfiled, isReportedLost, LAST_MOVED_SQL } from "../exceptions"

export type ShipmentRow = {
  tenant_id: string
  slug: string
  courier_code: string | null
  mengantar_order_code: string | null
  awb_number: string | null
  status: string
  provider_status: ProviderStatus | null
  last_provider_event_at: number | null
  last_provider_rank: number | null
  custody_stage: CustodyStage
  custody_at: number | null
  provider_status_conflict_at: number | null
  stuck_attention_at: number | null
  last_polled_at: number | null
  index_version: number
  created_at: number
  updated_at: number
}

export function readShipment(sql: SqlStorage, slug: string): ShipmentRow | null {
  return sql.exec<ShipmentRow>("SELECT * FROM shipments WHERE slug = ?", slug).toArray()[0] ?? null
}

/** Webhook bodies carry `cnote_no` and `order_id`; either identifies the shipment (AWB first). */
export function findShipment(sql: SqlStorage, ref: { awb?: string | null; orderCode?: string | null }): ShipmentRow | null {
  if (ref.awb) {
    const r = sql.exec<ShipmentRow>("SELECT * FROM shipments WHERE awb_number = ?", ref.awb).toArray()[0]
    if (r) return r
  }
  if (ref.orderCode) return sql.exec<ShipmentRow>("SELECT * FROM shipments WHERE mengantar_order_code = ?", ref.orderCode).toArray()[0] ?? null
  return null
}

/** Test fixture only: dispatch writes the projection with `ensureDraft` and `setDispatchStatus`. */
export function insertShipment(
  sql: SqlStorage,
  row: { tenantId: string; slug: string; courierCode: string | null; orderCode: string | null; awb: string | null; status?: EffectiveStatus | string },
  now: number,
  opts: { poll?: boolean } = {},
): void {
  sql.exec(
    `INSERT INTO shipments (tenant_id, slug, courier_code, mengantar_order_code, awb_number, status, index_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    row.tenantId,
    row.slug,
    row.courierCode,
    row.orderCode,
    row.awb,
    row.status ?? "none",
    now,
    now,
  )
  publishIndex(sql, readShipment(sql, row.slug)!, now)
  // Polling floor: the first read-back within the hour (PR-02b); `pollStatus` reschedules itself.
  if (opts.poll !== false) setTimer(sql, "status_poll", now + 3600_000, "earliest")
}

/**
 * Pre-issue and dispatch states (ADR-0004: `draft`, `issuing_in_flight`, `reconciliation_needed`,
 * `provider_unpaid_hold`, `cancelled`) are set explicitly; after issue the provider/custody combine owns `status`.
 * Republishes `shipment_index` (versioned) when the effective status changes.
 */
export function setDispatchStatus(sql: SqlStorage, slug: string, status: string, now: number, extra: Record<string, SqlStorageValue> = {}): void {
  const before = readShipment(sql, slug)
  if (!before) return
  const keys = Object.keys(extra)
  const changed = before.status !== status
  sql.exec(
    `UPDATE shipments SET status = ?, index_version = index_version + ?, updated_at = ?${keys.map((k) => `, ${k} = ?`).join("")} WHERE slug = ?`,
    status,
    changed ? 1 : 0,
    now,
    ...keys.map((k) => extra[k]!),
    slug,
  )
  if (changed || keys.includes("awb_number")) publishIndex(sql, readShipment(sql, slug)!, now)
  // The bell follows `dispatch_state`, as the lists it opens do: a cancel moves it while `status` stays.
  const from = (before as ShipmentRow & { dispatch_state: string }).dispatch_state
  const to = String(extra.dispatch_state ?? from)
  if (to !== from && isWaitingState(to)) raiseWaiting(sql, before.tenant_id, to, now)
  if (to !== from && isWaitingState(from)) settleWaiting(sql, from, now)
}

/** Dispatch states that wait for a person and therefore have a bell item (visual 11 §2). */
const isWaitingState = (s: string): s is "provider_unpaid_hold" | "reconciliation_needed" => s === "provider_unpaid_hold" || s === "reconciliation_needed"

/** After issue: the shipment joins the status projection (provider observations + custody decide `status`). */
export function markIssued(sql: SqlStorage, slug: string, now: number): void {
  const s = readShipment(sql, slug)
  if (!s) return
  sql.exec("UPDATE shipments SET provider_status = COALESCE(provider_status, 'ready_for_pickup'), last_provider_event_at = COALESCE(last_provider_event_at, ?), last_provider_rank = COALESCE(last_provider_rank, 10), index_version = index_version + 1, updated_at = ? WHERE slug = ?", Math.floor(now / 60_000) * 60_000, now, slug)
  // `status` is projected (an observation recorded before issue — e.g. during reconciliation — is not lost).
  const after = readShipment(sql, slug)!
  sql.exec("UPDATE shipments SET status = ? WHERE slug = ?", combine(after.provider_status, after.custody_stage).status, slug)
  publishIndex(sql, readShipment(sql, slug)!, now)
  setTimer(sql, "status_poll", now + 3600_000, "earliest")
}

export function publishIndex(sql: SqlStorage, s: ShipmentRow, now: number): void {
  enqueueOutbox(sql, "shipment_index", s.slug, s.index_version, { awb_number: s.awb_number, courier_code: s.courier_code, status: s.status, created_at: s.created_at, updated_at: s.updated_at }, now)
}

/** COD outcome of a terminal effective status (recipient risk counters, spec 01 §2.6); null while still open. */
export const codOutcomeOf = (status: string | null): "delivered" | "rts" | null => (status === "delivered" ? "delivered" : status && (status.startsWith("rts_") || status === "provider_returned") ? "rts" : null)

export type PolledEntry = {
  /** Provider text, `DD-MM-YYYY HH:mm` WIB. */
  date: string
  /** Null when the date cannot be read: shown in Cek Resi, never recorded. */
  eventAt: number | null
  /** What the entry itself says: a category or the courier's own code; null when it has neither (iDexpress). */
  code: string | null
  /** `code`, or the order's category on the newest entry when its code is no category. */
  category: string | null
  /** The courier's sentence without phone numbers or the receiver's name. */
  text: string | null
  mapped: ProviderStatus | null
}
export type PolledOrder = { entries: PolledEntry[]; current: { category: string; mapped: ProviderStatus; eventAt: number; timeText: string; fromHistory: boolean } | null; /** The order's own status says it is lost, in words that do not map to `lost`. */ loss: { category: string; eventAt: number; timeText: string } | null }

const short = (v: string | null | undefined, max: number) => v?.trim().slice(0, max) || null
/**
 * Courier sentences can carry a phone number, the receiver's name (JNE `DELIVERED TO [NAME | …]`) or courier staff.
 * `names` are the names the same answer holds in its own fields: removed wherever the sentence repeats them.
 */
function courierText(v: string | null | undefined, names: unknown[]): string | null {
  if (!v) return null
  let out = redactString(v)
    .replace(/(DELIVERED TO \[)[^|\]]*/gi, "$1PENERIMA ")
    .replace(/(diterima oleh)[\s:]+(?:\[[^\]]*\]?|\([^)]*\)?|[^.,;|[(]+)/gi, "$1 penerima")
  for (const n of names) {
    const name = typeof n === "string" ? n.trim() : ""
    if (name.length < 3) continue
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`, "giu"), "(nama disamarkan)")
  }
  return short(out, 240)
}

/**
 * A `GET /order` answer as observations. The live shape (production, 2026-12-24): history entries carry `date`, `desc`
 * and a courier `code` that is only sometimes a category, and the current category is the order's own `status`. So the
 * newest entry takes the order's category when its own code is not one; every other non-category code is history-only.
 * Only `date`, `desc` and `code` are read: the other history keys are personal data.
 */
export function readPolledOrder(order: OrderItem | null, now: number): PolledOrder {
  const category = short(order?.statusCategory ?? order?.status, 64)
  const mapped = mapMengantarCategory(category)
  const raw = (order?.history ?? []).filter((h) => h.date)
  const times = raw.map((h) => {
    const at = parseJakartaMinute(h.date!)
    return at === null ? null : Math.min(at, now)
  })
  const newestAt = times.reduce<number | null>((m, t) => (t !== null && (m === null || t >= m) ? t : m), null)
  const newest = newestAt === null ? -1 : times.lastIndexOf(newestAt)
  const entries = raw.map((h, i): PolledEntry => {
    const own = short(h.statusCategory ?? h.code ?? h.status, 64)
    // A transit category that maps to no status is borrowed too: it is what answers a loss report (`FOUND_CATEGORIES`).
    const named = (w: string | null) => mapMengantarCategory(w) !== null || (FOUND_CATEGORIES as readonly string[]).includes((w ?? "").toUpperCase())
    const cat = i === newest && named(category) && !named(own) && !isLossReport(own) ? category : own
    let status = mapMengantarCategory(cat)
    // A return leg also ends with a "delivered" scan: a terminal entry counts only when the order itself says so.
    if (status && ["delivered", "cancelled", "lost"].includes(status) && category && mapped !== status) status = null
    return { date: h.date!, eventAt: times[i] ?? null, code: own, category: cat, text: courierText(h.desc ?? h.status, [h.name, h.driverName, order?.RECEIVER_NAME]), mapped: status }
  })
  const lossWord = mapped === "lost" ? null : ([order?.status, order?.statusCategory].map((w) => short(w, 64)).find((w) => isLossReport(w)) ?? null)
  const at = (eventAt: number, timeText: string, fromHistory: boolean): PolledOrder => ({
    entries,
    current: category && mapped ? { category, mapped, eventAt, timeText, fromHistory } : null,
    loss: lossWord ? { category: lossWord, eventAt, timeText } : null,
  })
  if (newestAt !== null) return at(newestAt, raw[newest]!.date!, true)
  // Fallback without a dated entry. `lastStatusChange` is sometimes WIB written with a `Z`: a future value is one.
  const changedAt = Date.parse(order?.lastStatusChange ?? "")
  if (!Number.isFinite(changedAt)) return { entries, current: null, loss: null }
  return at(Math.min(changedAt > now ? changedAt - 7 * 3600_000 : changedAt, now), order!.lastStatusChange!, false)
}

/** The courier has the parcel or finished with it: a cancel can no longer apply, so the order is live. */
export const movedByCourier = (p: ProviderStatus | null): boolean => p !== null && p !== "ready_for_pickup" && p !== "cancelled"

/** Closes the unknown cancel of an INV whose order turned out to be live. */
export function closeUnknownCancel(sql: SqlStorage, slug: string, now: number): void {
  sql.exec("UPDATE dispatch_journal SET state = 'failed', error = 'courier moved the parcel', updated_at = ? WHERE slug = ? AND op = 'cancel_order' AND state = 'unknown'", now, slug)
}

/**
 * `cancel_unknown` and the courier moved the parcel: the INV is issued again (its label, status and return work). The
 * courier's `CANCELED` settles nothing here (DEC-284). Without an AWB only a read-back can issue it: see
 * `recordProviderObservation` and `recordPolledOrder`.
 */
export function settleMovedCancel(sql: SqlStorage, slug: string, now: number): boolean {
  const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
  if (s?.dispatch_state !== "cancel_unknown" || !s.awb_number || !movedByCourier(s.provider_status)) return false
  setDispatchStatus(sql, slug, s.status, now, { dispatch_state: "issued" })
  closeUnknownCancel(sql, slug, now)
  return true
}

/** Only these couriers send a return to the order's separate return address; the others go back to the pickup address. */
const RETURN_ADDRESS_COURIERS = ["JNE", "SiCepat", "Sap", "spx"]
/**
 * Keeps Mengantar's `isReturnAddressDifferent` as one key of the frozen pickup snapshot (the order's own copy, not
 * today's setting). The address itself is never read. An INV without a snapshot was not issued here: nothing to keep.
 */
export function keepReturnAddressFlag(sql: SqlStorage, slug: string, different: boolean): void {
  const raw = sql.exec<{ j: string | null }>("SELECT pickup_snapshot_json AS j FROM shipments WHERE slug = ?", slug).toArray()[0]?.j
  if (!raw) return
  const snap = JSON.parse(raw) as { isReturnAddressDifferent?: boolean }
  if (snap.isReturnAddressDifferent === different) return
  sql.exec("UPDATE shipments SET pickup_snapshot_json = ? WHERE slug = ?", JSON.stringify({ ...snap, isReturnAddressDifferent: different }), slug)
}
/** This INV is on its return leg and goes to that separate address, not to the gerai. */
export function returnElsewhere(s: Record<string, SqlStorageValue>): boolean {
  if (!["rts_in_transit", "provider_returned"].includes(String(s.status)) || !RETURN_ADDRESS_COURIERS.includes(String(s.courier_code)) || !s.pickup_snapshot_json) return false
  return (JSON.parse(String(s.pickup_snapshot_json)) as { isReturnAddressDifferent?: boolean }).isReturnAddressDifferent === true
}

export type ObservationSource = "webhook" | "poll" | "local"
type Observation = { slug: string; eventKey: string; source: ObservationSource; rawCategory: string | null; statusText?: string | null; mapped: ProviderStatus | null; eventAt: number; eventAtText: string | null }

/** Re-derives the effective status from both projections; republishes `shipment_index` only when it changed. */
function project(sql: SqlStorage, before: ShipmentRow, next: Pick<ShipmentRow, "provider_status" | "last_provider_event_at" | "last_provider_rank" | "custody_stage" | "custody_at" | "stuck_attention_at">, now: number): { changed: boolean; status: string } {
  const out = combine(next.provider_status, next.custody_stage)
  const status = out.status
  const changed = status !== before.status
  const conflictAt = out.conflict ? (before.provider_status_conflict_at ?? now) : null
  // A contradiction the owner resolved comes back when the provider says something new (spec 01 §3); the note stays.
  const reopen = out.conflict && next.provider_status !== before.provider_status ? 1 : 0
  const version = changed ? before.index_version + 1 : before.index_version
  sql.exec(
    `UPDATE shipments SET provider_status = ?, last_provider_event_at = ?, last_provider_rank = ?, custody_stage = ?, custody_at = ?,
       stuck_attention_at = ?, provider_status_conflict_at = ?, conflict_resolved_at = CASE WHEN ? = 1 THEN NULL ELSE conflict_resolved_at END, status = ?, index_version = ?, updated_at = ? WHERE slug = ?`,
    next.provider_status,
    next.last_provider_event_at,
    next.last_provider_rank,
    next.custody_stage,
    next.custody_at,
    next.stuck_attention_at,
    conflictAt,
    reopen,
    status,
    version,
    now,
    before.slug,
  )
  if (changed) publishIndex(sql, readShipment(sql, before.slug)!, now)
  return { changed, status }
}

/** Pre-issue dispatch states own `status` (a held or unresolved order is not "ready for pickup" yet), see `setDispatchStatus`. */
const PRE_ISSUE = ["draft", "issuing_in_flight", "reconciliation_needed", "provider_unpaid_hold"]
/** The provider projection as stored; its event time is the start of the minute, so compare keys, not raw instants. */
const projected = (s: ShipmentRow): ProviderObservation | null => (s.provider_status && s.last_provider_event_at !== null ? { status: s.provider_status, eventAt: s.last_provider_event_at, hub: s.last_provider_rank === HUB_RANK } : null)
const columnsOf = (o: ProviderObservation) => ({ provider_status: o.status, last_provider_event_at: Math.floor(o.eventAt / 60_000) * 60_000, last_provider_rank: keyOf(o).rank })

/**
 * Records one provider observation (history always; projection only when it wins the ordering key). Idempotent by
 * `eventKey`: a repeated observation is a no-op. A parcel that becomes lost, also by a report that maps to no terminal
 * status (`isLossReport`), raises `claim_waiting`; one that is found again settles it.
 */
export function recordProviderObservation(sql: SqlStorage, input: Observation, now: number): ReturnType<typeof observe> {
  const before = isReportedLost(sql, input.slug)
  const r = observe(sql, input, now)
  if (!r.recorded) return r
  const after = isReportedLost(sql, input.slug)
  if (after && !before && claimUnfiled(sql, input.slug)) raiseWaiting(sql, readShipment(sql, input.slug)!.tenant_id, "claim_waiting", now)
  if (before && !after) settleWaiting(sql, "claim_waiting")
  return r
}

function observe(
  sql: SqlStorage,
  input: Observation,
  now: number,
): { recorded: boolean; changed: boolean; /** A status the courier named changed the INV, or took over from the hub scan that had. */ named: boolean; previousStatus: string | null; status: string | null } {
  const s = readShipment(sql, input.slug)
  if (!s) return { recorded: false, changed: false, named: false, previousStatus: null, status: null }
  const text = typeof input.statusText === "string" && input.statusText.trim() ? input.statusText.trim().slice(0, 240) : null
  const inserted = sql
    .exec(
      `INSERT INTO shipment_events (event_key, slug, source, raw_category, mapped_status, status_text, event_at, event_at_text, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(event_key) DO NOTHING RETURNING event_key`,
      input.eventKey,
      input.slug,
      input.source,
      input.rawCategory,
      input.mapped,
      text,
      input.eventAt,
      input.eventAtText,
      now,
    )
    .toArray().length
  if (!inserted && text) {
    sql.exec("UPDATE shipment_events SET status_text = COALESCE(status_text, ?) WHERE event_key = ?", text, input.eventKey)
  }
  const same = { recorded: inserted > 0, changed: false, named: false, previousStatus: s.status, status: s.status }
  if (!inserted) return same
  // A hub scan maps to no status, yet the parcel has left the gerai (DEC-261): the row keeps `mapped_status` NULL.
  const incoming: ProviderObservation | null = input.mapped ? { status: input.mapped, eventAt: input.eventAt } : isHubScan(input.rawCategory) ? { status: "in_transit", eventAt: input.eventAt, hub: true } : null
  const current = projected(s)
  const wins = incoming !== null && (!current || compareKeys(keyOf(incoming), keyOf(current)) > 0)
  // Before the issue: record the provider status for later, but leave `status` until `markIssued` projects it.
  if (PRE_ISSUE.includes(s.status)) {
    if (wins) {
      const c = columnsOf(incoming)
      sql.exec("UPDATE shipments SET provider_status = ?, last_provider_event_at = ?, last_provider_rank = ?, updated_at = ? WHERE slug = ?", c.provider_status, c.last_provider_event_at, c.last_provider_rank, now, input.slug)
    }
    // A held order whose cancel is unknown and that the courier moved was paid meanwhile: read it back now for its AWB.
    if (incoming && (s as ShipmentRow & { dispatch_state: string }).dispatch_state === "cancel_unknown" && movedByCourier(incoming.status)) {
      sql.exec("UPDATE shipments SET last_polled_at = NULL WHERE slug = ?", input.slug)
      setTimer(sql, "status_poll", now, "earliest")
    }
    return same
  }
  const r = wins || input.mapped ? project(sql, s, wins ? { ...s, ...columnsOf(incoming) } : s, now) : same
  // A booking event is no sign that the parcel moved (DEC-261).
  if (input.mapped !== "ready_for_pickup") clearStuck(sql, input.slug, now)
  settleMovedCancel(sql, input.slug, now)
  return { ...same, changed: r.changed, named: input.mapped !== null && (r.changed || (wins && current?.hub === true)), status: r.status }
}

/** Under way by a status of the courier: neither waiting for the pickup nor finished. */
const isUnderWay = (p: ProviderStatus | null): p is ProviderStatus => p !== null && !["ready_for_pickup", "cancelled", "lost", "delivered"].includes(p)
/** A read this long after a webhook no longer runs behind it. */
const LATE_AFTER_MS = 10 * 60_000
/**
 * A webhook counts from when it was sent, so one sent long after its scan hides the status that came between. The poll
 * proves it when every polled scan of that webhook's category is older than the order's own status: the projection then
 * follows the order (the one step that is no maximum, DEC-261) and the history stays as it came. A courier whose history
 * names no categories (most JNE, iDexpress) proves nothing. Null = nothing to correct.
 */
export function correctLateWebhook(sql: SqlStorage, slug: string, polled: PolledOrder, now: number): { changed: boolean; status: string } | null {
  const s = readShipment(sql, slug)
  const cur = polled.current
  if (!s || !cur || PRE_ISSUE.includes(s.status) || cur.mapped === s.provider_status || !isUnderWay(cur.mapped) || !isUnderWay(s.provider_status)) return null
  const winners = sql
    .exec<{ source: string; category: string; recorded_at: number }>("SELECT source, UPPER(TRIM(raw_category)) AS category, recorded_at FROM shipment_events WHERE slug = ?1 AND source != 'local' AND mapped_status = ?2 AND event_at >= ?3 AND event_at < ?3 + 60000", slug, s.provider_status, s.last_provider_event_at)
    .toArray()
  const late = winners.every((w) => {
    const scans = polled.entries.filter((e) => e.eventAt !== null && e.category?.toUpperCase() === w.category)
    return w.source === "webhook" && w.recorded_at < now - LATE_AFTER_MS && scans.length > 0 && scans.every((e) => e.eventAt! < cur.eventAt)
  })
  if (!winners.length || !late) return null
  const r = project(sql, s, { ...s, ...columnsOf({ status: cur.mapped, eventAt: cur.eventAt }) }, now)
  clearStuck(sql, slug, now)
  return r
}

export type ShownEvent = { source: string; raw_category: string | null; mapped_status: string | null; status_text: string | null; event_at: number; event_at_text: string | null }
/**
 * `shipment_events e` is a webhook of a step the poll recorded too (sent and scanned: two times): a polled row has the
 * same category at most 2 hours before it. Whoever shows the history leaves such a row out; both stay stored. A row with
 * a status is never left out for one without (a "delivered" the order itself does not confirm).
 */
export const POLLED_TOO_SQL = `(e.source = 'webhook' AND EXISTS (SELECT 1 FROM shipment_events p WHERE p.slug = e.slug AND p.source = 'poll' AND (p.mapped_status IS NOT NULL OR e.mapped_status IS NULL)
  AND UPPER(TRIM(p.raw_category)) = UPPER(TRIM(e.raw_category)) AND p.event_at BETWEEN e.event_at - ${2 * 3600_000} AND e.event_at))`
/** History as people read it, newest first, each step once. */
export const shownEvents = (sql: SqlStorage, slug: string, limit: number): ShownEvent[] =>
  sql
    .exec<ShownEvent>(
      `SELECT e.source, e.raw_category, e.mapped_status, e.status_text, e.event_at, e.event_at_text FROM shipment_events e WHERE e.slug = ? AND NOT ${POLLED_TOO_SQL}
       ORDER BY e.event_at DESC, e.recorded_at DESC LIMIT ?`,
      slug,
      limit,
    )
    .toArray()

/** Verified local custody action (manifest handover, Meja Retur intake, OTP handback, read-back-confirmed cancel). */
export function recordCustody(sql: SqlStorage, input: { slug: string; stage: Exclude<CustodyStage, "none">; eventKey: string }, now: number): { changed: boolean; status: string } | null {
  const s = readShipment(sql, input.slug)
  if (!s) return null
  sql.exec(
    "INSERT INTO shipment_events (event_key, slug, source, raw_category, mapped_status, event_at, event_at_text, recorded_at) VALUES (?, ?, 'local', ?, NULL, ?, NULL, ?) ON CONFLICT(event_key) DO NOTHING",
    input.eventKey,
    input.slug,
    input.stage,
    now,
    now,
  )
  const stage = reduceCustody(s.custody_stage, input.stage)
  return project(
    sql,
    s,
    { provider_status: s.provider_status, last_provider_event_at: s.last_provider_event_at, last_provider_rank: s.last_provider_rank, custody_stage: stage, custody_at: stage !== s.custody_stage ? now : s.custody_at, stuck_attention_at: s.stuck_attention_at },
    now,
  )
}

/**
 * The one step back in custody (spec 01 §3.2): `handed_to_courier` → `none`, checked by `undoHandover` in the same
 * transaction. History keeps both rows: the handover and, under `undo:<its key>`, that it was taken back.
 */
export function undoHandoverCustody(sql: SqlStorage, slug: string, handoverKey: string, now: number): void {
  const s = readShipment(sql, slug)
  if (s?.custody_stage !== "handed_to_courier") return
  sql.exec("INSERT INTO shipment_events (event_key, slug, source, raw_category, mapped_status, event_at, event_at_text, recorded_at) VALUES (?, ?, 'local', 'handover_undone', NULL, ?, NULL, ?)", `undo:${handoverKey}`, slug, now, now)
  sql.exec("UPDATE shipments SET pickup_batch_id = NULL WHERE slug = ?", slug)
  project(sql, s, { provider_status: s.provider_status, last_provider_event_at: s.last_provider_event_at, last_provider_rank: s.last_provider_rank, custody_stage: "none", custody_at: null, stuck_attention_at: s.stuck_attention_at }, now)
}

const STUCK_MS = 48 * 3600_000
/** spec 01 §3.5: in transit and no courier scan for 48 h → attention flag (not a status). */
export function flagStuck(sql: SqlStorage, now: number): number {
  return sql.exec(`UPDATE shipments AS s SET stuck_attention_at = ? WHERE s.status = 'in_transit' AND s.stuck_attention_at IS NULL AND ${LAST_MOVED_SQL} < ? RETURNING slug`, now, now - STUCK_MS).toArray().length
}

/** Every scan clears the flag by the rule that sets it: a delayed one that is itself older than 48 h does not. */
const clearStuck = (sql: SqlStorage, slug: string, now: number): void =>
  void sql.exec(`UPDATE shipments AS s SET stuck_attention_at = NULL WHERE s.slug = ? AND s.stuck_attention_at IS NOT NULL AND (s.status != 'in_transit' OR ${LAST_MOVED_SQL} >= ?)`, slug, now - STUCK_MS)

/** PR-02b polling floor while the webhook is not active. */
export const POLL_INTERVAL_INACTIVE_MS = 3600_000

/** Shipments the polling floor should read, least recently polled first (`polledBefore`: only those last read at or
 * before that moment); also one whose cancel is unknown in any
 * state but the courier's `CANCELED`: held ones need their AWB, and a finished one was moved, so its cancel is settled. */
export function pollCandidates(sql: SqlStorage, limit: number, polledBefore: number = Number.MAX_SAFE_INTEGER): ShipmentRow[] {
  return sql
    .exec<ShipmentRow>(
      `SELECT * FROM shipments WHERE (status NOT IN ('delivered','cancelled','lost','rts_returned_to_sender','draft','issuing_in_flight','reconciliation_needed','provider_unpaid_hold') OR (dispatch_state = 'cancel_unknown' AND (awb_number IS NULL OR status != 'cancelled'))) AND (awb_number IS NOT NULL OR mengantar_order_code IS NOT NULL)
         AND COALESCE(last_polled_at, 0) <= ?
       ORDER BY COALESCE(last_polled_at, 0) ASC LIMIT ?`,
      polledBefore,
      limit,
    )
    .toArray()
}

/**
 * The newest orders still running at Mengantar (three at most), and whether the outcome of any INV is unknown there. One
 * the courier cancelled runs until our own cancel has finished it: Mengantar returns its fee only then.
 */
export function openOrders(sql: SqlStorage): { orderIds: string[]; unresolved: boolean } {
  return {
    orderIds: sql
      .exec<{ id: string }>(
        `SELECT s.mengantar_order_code AS id FROM shipments s WHERE s.mengantar_order_code IS NOT NULL AND s.dispatch_state IN ('issued','provider_unpaid_hold')
           AND (s.status NOT IN ('delivered','cancelled','lost','rts_returned_to_sender') OR ${CANCEL_WAITS}) AND s.return_closed_elsewhere_at IS NULL ORDER BY s.created_at DESC LIMIT 3`,
      )
      .toArray()
      .map((r) => r.id),
    unresolved: sql.exec("SELECT 1 FROM shipments WHERE dispatch_state IN ('issuing_in_flight','reconciliation_needed','cancel_in_flight','cancel_unknown') LIMIT 1").toArray().length > 0,
  }
}

// ---- named timers (one DO alarm serves the outbox and these) ----------------------------------------------------

export type TimerName = "status_poll" | "inbox_sweep" | "key_rotation_check" | "daily_stats" | "finance_sync" | "claim_expiry" | "ticket_sync"

/** Sets a timer to `at`, or earlier only when `earliest` (keeps an already sooner timer). */
export function setTimer(sql: SqlStorage, name: TimerName, at: number, mode: "replace" | "earliest" = "replace"): void {
  if (mode === "earliest") sql.exec("INSERT INTO vault_timers (name, due_at) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET due_at = MIN(due_at, excluded.due_at)", name, at)
  else sql.exec("INSERT INTO vault_timers (name, due_at) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET due_at = excluded.due_at", name, at)
}

export function dueTimers(sql: SqlStorage, now: number): TimerName[] {
  return sql.exec<{ name: TimerName }>("SELECT name FROM vault_timers WHERE due_at <= ?", now).toArray().map((r) => r.name)
}

export function nextTimerAt(sql: SqlStorage): number | null {
  return sql.exec<{ at: number | null }>("SELECT MIN(due_at) AS at FROM vault_timers").toArray()[0]?.at ?? null
}
