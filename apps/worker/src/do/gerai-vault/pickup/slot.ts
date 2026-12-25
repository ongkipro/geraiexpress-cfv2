// The one rule for the pickup slot of a parcel (spec 04 §1): the quote shows what it gives and the issue books it.
import { nextPickupSlot, picksUpOn } from "@gx/mengantar-sdk"

/** Our lead for a new `POST /time` (stricter than Mengantar's 90 minutes). */
const NEW_SLOT_LEAD_MINUTES = 120
/** Mengantar refuses a slot closer than 90 minutes; five more cover the lookups and the wait before the order leaves. */
const REUSE_LEAD_MS = 95 * 60_000

/** SPX `pickupSchedule` of the estimate: open windows per WIB day (`YYYY-MM-DD`). */
export type SpxWindows = Record<string, Array<{ start: string; end: string }>>
export type ReservedSlot = { time_id: string; slot_date: string; slot_time: string; starts_at: number }
/** `timeId` is null when the slot still has to be reserved. */
export type PickupSlot = { date: string; time: string; startsAtMs: number; timeId: string | null }

/** Slots already reserved for a registered pickup address, earliest first. */
export const reservedSlots = (sql: SqlStorage, addressId: string | null): ReservedSlot[] =>
  addressId ? sql.exec<ReservedSlot>("SELECT time_id, slot_date, slot_time, starts_at FROM pickup_time_slots WHERE address_id = ? ORDER BY starts_at", addressId).toArray() : []

/**
 * The earliest reserved slot that is still far enough ahead, else the next free hour. For SPX the slot must sit in an
 * open window (`null` windows = not stated, no narrowing), and JNE and Anteraja never take a Sunday slot. Null = none.
 */
export function choosePickupSlot(p: { courier: string; windows: SpxWindows | null; reserved: ReservedSlot[]; now: number }): PickupSlot | null {
  const inWindow = (date: string, time: string) => {
    if (!p.windows) return true
    const [m, d, y] = date.split("-")
    return (p.windows[`${y}-${m}-${d}`] ?? []).some((w) => w.start <= time && time < w.end)
  }
  const reused = p.reserved.find((r) => r.starts_at - p.now >= REUSE_LEAD_MS && inWindow(r.slot_date, r.slot_time) && picksUpOn(p.courier, r.slot_date))
  if (reused) return { date: reused.slot_date, time: reused.slot_time, startsAtMs: reused.starts_at, timeId: reused.time_id }
  const next = nextPickupSlot(p.now, NEW_SLOT_LEAD_MINUTES, p.windows, p.courier)
  return next && { ...next, timeId: null }
}
