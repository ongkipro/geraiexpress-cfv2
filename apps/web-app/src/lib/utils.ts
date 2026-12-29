export { cn } from "cn"

/** `14.05` in WIB (Asia/Jakarta). */
export const wibClock = (ms: number) => new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)

const dayMonth = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Jakarta" })
/** `Sen, 28 Des 10.00 WIB`: how every screen writes a pickup time (spec 04 §1.1). */
export const pickupTime = (ms: number) => `${dayMonth.format(ms)} ${wibClock(ms)} WIB`

const wibDay = (ms: number) => Math.floor((ms + 7 * 3_600_000) / 86_400_000)
/** What a booked INV says about its pickup; amber (`warn`) when that is not later today, so nobody promises it. */
export function bookedPickupText(p: { drop_off: boolean; slot_at: number | null } | null | undefined, now = Date.now()): { text: string; warn: boolean } | null {
  if (p?.drop_off) return { text: "Antar ke agen, tidak dijemput kurir", warn: true }
  if (!p || p.slot_at === null) return null
  const days = wibDay(p.slot_at) - wibDay(now)
  const when = p.slot_at < now ? " (sudah lewat)" : days === 0 ? " (hari ini)" : days === 1 ? " (besok)" : ""
  return { text: `Jadwal jemput: ${pickupTime(p.slot_at)}${when}`, warn: p.slot_at < now || days !== 0 }
}

/**
 * A query param as typed in the URL. TanStack's default search parser turns a numeric-looking value (`2e45678`) into
 * a number; slugs must stay strings. Accepts the router's own JSON-quoted form (`"2e45678"`) as well.
 */
export function rawParam(name: string, search: string = window.location.search): string | null {
  const v = new URLSearchParams(search).get(name)
  if (v === null) return null
  return v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v
}
