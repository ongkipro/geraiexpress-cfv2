// Shipment status = two order-independent projections + one pure combine (spec 01 §3). Provider observations are
// reduced to the maximum key (is_terminal, collected, minute_bucket, rank); custody is a monotone local maximum; the effective
// status = combine(provider, custody). Both inputs are maxima, so arrival order and restarts never change the result.
// One correction comes on top, in the vault: a poll that proves a webhook was sent late (`correctLateWebhook`).

export * from "./labels"

export type ProviderStatus = "ready_for_pickup" | "in_transit" | "undelivery_hold" | "rts_in_transit" | "provider_returned" | "cancelled" | "lost" | "delivered"
export type CustodyStage = "none" | "handed_to_courier" | "rts_at_gerai" | "rts_returned_to_sender" | "cancelled_local"
export type EffectiveStatus = ProviderStatus | "handed_to_courier" | "rts_at_gerai" | "rts_returned_to_sender" | "none"

export const PROVIDER_RANK: Record<ProviderStatus, number> = {
  ready_for_pickup: 10,
  in_transit: 30,
  undelivery_hold: 40,
  rts_in_transit: 50,
  provider_returned: 60,
  cancelled: 90,
  lost: 91,
  delivered: 92,
}
/** Rank of an `in_transit` that rests on hub scans only (`isHubScan`), as `last_provider_rank` stores it. */
export const HUB_RANK = 20
const TERMINAL = new Set<ProviderStatus>(["cancelled", "lost", "delivered"])

export interface ProviderObservation {
  status: ProviderStatus
  /** UTC epoch ms. */
  eventAt: number
  /** An `in_transit` read from a hub scan (`isHubScan`), not from a status the courier named. */
  hub?: boolean
}

export interface ProviderKey {
  terminal: 0 | 1
  /** The courier has collected the parcel (DEC-261): 0 = `ready_for_pickup`, 1 = a hub scan says so, 2 = its status does. */
  collected: 0 | 1 | 2
  bucket: number
  rank: number
}

// lazy: two updates inside one minute are ordered by rank, not by their exact time, because polled history only has
// minutes. Compare exact milliseconds when both sides are webhooks if real couriers ever step that fast.
export const keyOf = (o: ProviderObservation): ProviderKey => ({
  terminal: TERMINAL.has(o.status) ? 1 : 0,
  collected: o.status === "ready_for_pickup" ? 0 : o.hub ? 1 : 2,
  bucket: Math.floor(o.eventAt / 60_000),
  rank: o.hub ? HUB_RANK : PROVIDER_RANK[o.status],
})

// DEC-261: `collected` sorts before the event minute, so a `ready_for_pickup` observation never beats a collected
// one, whatever its time (a webhook's event time is its send time, not the scan time). A hub scan loses to every status
// the courier names for the same reason: its words also occur on the return leg. Still one lexicographic key.
export function compareKeys(a: ProviderKey, b: ProviderKey): number {
  return a.terminal - b.terminal || a.collected - b.collected || a.bucket - b.bucket || a.rank - b.rank
}

/** The provider projection: the observation with the largest key (a maximum over a total order). */
export function reduceProvider(current: ProviderObservation | null, next: ProviderObservation): ProviderObservation {
  if (!current) return next
  return compareKeys(keyOf(next), keyOf(current)) > 0 ? next : current
}

// Total order used by the reducer: level first; at the shared top level a verified physical handback outranks a
// local cancel, so the maximum is the same in every arrival order.
const CUSTODY_ORDER: Record<CustodyStage, number> = { none: 0, handed_to_courier: 1, rts_at_gerai: 2, cancelled_local: 3, rts_returned_to_sender: 4 }

/** Custody never decreases; `cancelled_local` and `rts_returned_to_sender` share level 3 (tie → handback wins). */
export function reduceCustody(current: CustodyStage, next: CustodyStage): CustodyStage {
  return CUSTODY_ORDER[next] > CUSTODY_ORDER[current] ? next : current
}

export interface Combined {
  status: EffectiveStatus
  conflict: boolean
}

/** spec 01 §3 combine table. */
export function combine(provider: ProviderStatus | null, custody: CustodyStage): Combined {
  const rank = provider ? PROVIDER_RANK[provider] : 0
  switch (custody) {
    case "rts_returned_to_sender":
      return { status: "rts_returned_to_sender", conflict: provider === "delivered" || provider === "lost" }
    case "cancelled_local":
      // Mengantar confirming the cancellation is agreement, not a conflict.
      return { status: "cancelled", conflict: provider !== "cancelled" && (provider === "delivered" || provider === "lost" || rank >= 30) }
    case "rts_at_gerai":
      return { status: "rts_at_gerai", conflict: provider === "delivered" || provider === "lost" }
    case "handed_to_courier":
      return { status: provider && rank >= 30 ? provider : "handed_to_courier", conflict: false }
    case "none":
      return { status: provider ?? "none", conflict: false }
  }
}

/**
 * Maps a Mengantar status category (webhook `status_category`, polled order `status`, J&T/SPX/Ninja history `code`)
 * to a provider status. JNE's own scan codes (`D02`, `IP3`) are not categories and return null.
 * Both spellings of cancellation are handled; unknown categories return null (kept in history, no transition).
 */
export function mapMengantarCategory(raw: string | null | undefined): ProviderStatus | null {
  const c = (raw ?? "").trim().toUpperCase()
  switch (c) {
    case "PENDING PICKUP":
    case "ACTIVE":
    case "ACTIVE/WAITING NEXT PROCESS":
    case "PICKUP FAILED":
      return "ready_for_pickup"
    // Forward-leg-only categories from the Order Status Reference Sheet (read 2026-12-03): SiCepat `PICKED`, JNE
    // `ORIGIN GATEWAY`, SAP `HANDOVER COURIER`. The middle-mile names both legs share map to nothing: `HUB_CATEGORIES`.
    case "PICKED UP":
    case "PICKED":
    case "ORIGIN GATEWAY":
    case "HANDOVER COURIER":
    case "ON DELIVERY":
    case "DELIVERY COURIER":
      return "in_transit"
    case "UNDELIVERED":
    case "DELIVERY PROBLEM": // JNE, Lion and Anteraja: a failed delivery (spec 04 §3)
      return "undelivery_hold"
    case "RTS":
    case "RETURN":
    case "ON RETURN":
    case "RETURN IN PROGRESS":
    case "PREPARING FOR RTS":
    case "DELIVERY RETURN":
    case "SHIPMENT RETURN": // order status seen in production (2026-12-24): the return leg, not its end
      return "rts_in_transit"
    case "RETURNED":
    case "RTS DELIVERED":
    case "RETURN DELIVERED":
      return "provider_returned"
    case "CANCELED":
    case "CANCELLED":
      return "cancelled"
    case "LOST":
      return "lost"
    case "DELIVERED":
      return "delivered"
    default:
      return null
  }
}

/**
 * Words with which Mengantar's status sheet reports a loss, as category (Lion `MISSING`) or as status text under
 * `UNDELIVERED` (`PARCEL LOST`, SPX `MISSING`). They do not map to the terminal `lost`: that stops polling, and a parcel
 * that is found again would stay wrong (spec 01 §3).
 */
export const LOSS_WORDS = ["LOST", "MISSING", "PARCEL LOST"] as const
export const isLossReport = (...words: Array<string | null | undefined>): boolean => words.some((w) => (LOSS_WORDS as readonly string[]).includes((w ?? "").trim().toUpperCase()))
/** After one of these a reported loss no longer describes the parcel. A plain failed delivery is no movement. */
export const FOUND_STATUSES: readonly ProviderStatus[] = ["in_transit", "rts_in_transit", "provider_returned", "delivered"]
/**
 * Middle-mile categories of both legs: mapped, they would pull a returning parcel back to `in_transit`. All they prove is
 * that the courier has the parcel, so a hub scan only moves an INV that no status of the courier has moved (DEC-261).
 */
export const HUB_CATEGORIES = ["OUTGOING", "INCOMING", "IN WAREHOUSE", "ON TRANSIT", "GATEWAY PROCESS", "INBOUND PROCESS"] as const
export const isHubScan = (raw: string | null | undefined): boolean => (HUB_CATEGORIES as readonly string[]).includes((raw ?? "").trim().toUpperCase())
/**
 * Categories without a status that still show the parcel moves, for a loss report and the stuck clock. `ON PROCESS` is no
 * hub scan: Mengantar's sheet (read 2026-12-30) puts SiCepat's `MANIFESTED` under it, which may be the booking.
 */
export const FOUND_CATEGORIES = [...HUB_CATEGORIES, "ON PROCESS"] as const

/** Polling `history[].date` `DD-MM-YYYY HH:mm` in Asia/Jakarta (UTC+7, no DST) → UTC epoch ms; null when malformed. */
export function parseJakartaMinute(text: string): number | null {
  const m = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2})$/.exec(text.trim())
  if (!m) return null
  const [, dd, mm, yyyy, hh, mi] = m.map(Number) as [number, number, number, number, number, number]
  const ms = Date.UTC(yyyy, mm - 1, dd, hh - 7, mi)
  const d = new Date(ms + 7 * 3600_000)
  if (d.getUTCDate() !== dd || d.getUTCMonth() !== mm - 1 || d.getUTCHours() !== hh) return null
  return ms
}
