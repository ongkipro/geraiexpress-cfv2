// Same-day pickup cut-offs per courier (spec 04 §1.1). Source: Mengantar Help article 5502313, read 2026-12-25. An order
// entered after this hour may be collected only the next day, although Mengantar still books a slot on the same day. The
// hours are data: a courier without a row gets no line (never a guessed one), and the booked slot does not follow them.

/** Last full hour (WIB) an order may be entered for a same-day pickup; 12 means until 12.00. */
export const SAME_DAY_CUTOFF_WIB: Readonly<Record<string, number>> = {
  JNE: 15,
  SiCepat: 12,
  Sap: 15,
  iDexpress: 11,
  JT: 12,
  lion: 15,
  anteraja: 15,
  pos: 16,
  spx: 15,
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
const wib = (ms: number) => ms + 7 * HOUR
const wibDay = (ms: number) => Math.floor(wib(ms) / DAY)

export interface PickupCutoff {
  hour: number
  /** True when at least one waiting parcel was issued after the cut-off for a slot today. */
  late: boolean
}

/**
 * What the pickup queue says about the cut-off for one courier's waiting parcels. `slotAt` is the booked Mengantar slot,
 * `null` for a drop-off parcel or an unknown slot. `null`: no line (unknown courier, drop-off, a slot on another day, or
 * an hour that has passed with every parcel in time).
 */
export function pickupCutoff(courier: string, parcels: ReadonlyArray<{ issuedAt: number | null; slotAt: number | null }>, now: number): PickupCutoff | null {
  const hour = SAME_DAY_CUTOFF_WIB[courier]
  if (hour === undefined) return null
  const today = parcels.filter((p) => p.slotAt !== null && wibDay(p.slotAt) === wibDay(now))
  const afterHour = (ms: number) => wib(ms) % DAY > hour * HOUR
  if (today.some((p) => p.issuedAt !== null && wibDay(p.issuedAt) === wibDay(now) && afterHour(p.issuedAt))) return { hour, late: true }
  return today.length && !afterHour(now) ? { hour, late: false } : null
}
