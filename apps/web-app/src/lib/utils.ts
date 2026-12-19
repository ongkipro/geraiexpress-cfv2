export { cn } from "cn"

/** `14.05` in WIB (Asia/Jakarta). */
export const wibClock = (ms: number) => new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)

/**
 * A query param as typed in the URL. TanStack's default search parser turns a numeric-looking value (`2e45678`) into
 * a number; slugs must stay strings. Accepts the router's own JSON-quoted form (`"2e45678"`) as well.
 */
export function rawParam(name: string, search: string = window.location.search): string | null {
  const v = new URLSearchParams(search).get(name)
  if (v === null) return null
  return v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v
}
