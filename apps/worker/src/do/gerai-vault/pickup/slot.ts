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

/** `Jam jemput utama` of the gerai (WIB hour, 10–18); null = the earliest slot. */
export const pickupHour = (sql: SqlStorage): number | null => sql.exec<{ h: number | null }>("SELECT pickup_hour AS h FROM tenant_settings LIMIT 1").toArray()[0]?.h ?? null

const wibDate = (ms: number) => {
  const iso = new Date(ms + 7 * 3_600_000).toISOString()
  return `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`
}

/**
 * The gerai's preferred hour today when it is still far enough ahead; else the earliest reserved slot of the first day
 * that is still open for this courier, else that day's next free hour: a slot reserved for a later day (another
 * courier's Monday) never moves a parcel past a day it could go. When that lands on a later day, it moves to the
 * preferred hour of that same day: a preference never moves a parcel to another day. For SPX the slot must sit in an open window (`null` windows = not stated, no
 * narrowing), and JNE and Anteraja never take a Sunday slot. Null = none.
 */
export function choosePickupSlot(p: { courier: string; windows: SpxWindows | null; reserved: ReservedSlot[]; preferredHour: number | null; now: number }): PickupSlot | null {
  const fits = (date: string, time: string) => {
    if (!picksUpOn(p.courier, date)) return false
    if (!p.windows) return true
    const [m, d, y] = date.split("-")
    return (p.windows[`${y}-${m}-${d}`] ?? []).some((w) => w.start <= time && time < w.end)
  }
  const usable = p.reserved.filter((r) => r.starts_at - p.now >= REUSE_LEAD_MS && fits(r.slot_date, r.slot_time))
  const asSlot = (r: ReservedSlot): PickupSlot => ({ date: r.slot_date, time: r.slot_time, startsAtMs: r.starts_at, timeId: r.time_id })
  const preferredOn = (date: string): PickupSlot | null => {
    if (p.preferredHour === null) return null
    const time = `${String(p.preferredHour).padStart(2, "0")}:00`
    const held = usable.find((r) => r.slot_date === date && r.slot_time === time)
    if (held) return asSlot(held)
    const [m, d, y] = date.split("-").map(Number)
    const startsAtMs = Date.UTC(y!, m! - 1, d!, p.preferredHour - 7)
    return startsAtMs - p.now >= NEW_SLOT_LEAD_MINUTES * 60_000 && fits(date, time) ? { date, time, startsAtMs, timeId: null } : null
  }
  const today = wibDate(p.now)
  const preferred = preferredOn(today)
  if (preferred) return preferred
  const held = usable[0]
  const next = held?.slot_date === today ? null : nextPickupSlot(p.now, NEW_SLOT_LEAD_MINUTES, p.windows, p.courier)
  const slot = held && (!next || held.slot_date === next.date || held.starts_at < next.startsAtMs) ? asSlot(held) : next && { ...next, timeId: null }
  return slot && slot.date !== today ? (preferredOn(slot.date) ?? slot) : slot
}
