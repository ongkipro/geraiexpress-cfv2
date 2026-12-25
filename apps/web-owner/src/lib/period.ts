// WIB calendar days (`YYYY-MM-DD`) for the console: audit log period and date fields.
const DAY = 86_400_000
export const wibDay = (ms: number): string => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10)
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
/** `12 Maret 2019`. */
export const dayLong = (day: string): string => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.parse(day))

export const AUDIT_PERIODS = [
  { value: "hari-ini", label: "Hari ini", days: 1 },
  { value: "7h", label: "7 hari", days: 7 },
  { value: "30h", label: "30 hari", days: 30 },
] as const
export type AuditPeriod = (typeof AUDIT_PERIODS)[number]["value"]

/** Log Audit filters as they stand in the URL. No period = all time. */
export interface AuditFilters { aksi?: string; gerai?: string; periode?: AuditPeriod; dari?: string; sampai?: string }

export function auditFilters(s: Record<string, unknown>): AuditFilters {
  // The router parses `?gerai=123` as a number.
  const text = (v: unknown, re: RegExp) => ((typeof v === "string" || typeof v === "number") && re.test(String(v)) ? String(v) : undefined)
  const range = isDay(s.dari) && isDay(s.sampai) && s.dari <= s.sampai
  return {
    aksi: text(s.aksi, /^[a-z0-9_.]{1,64}$/),
    gerai: text(s.gerai, /^[A-Za-z0-9-]{1,64}$/),
    periode: range ? undefined : AUDIT_PERIODS.find((p) => p.value === s.periode)?.value,
    dari: range ? (s.dari as string) : undefined,
    sampai: range ? (s.sampai as string) : undefined,
  }
}

/** `GET /sistem/audit` for these filters. */
export function auditPath(f: AuditFilters, now: number): string {
  const days = AUDIT_PERIODS.find((p) => p.value === f.periode)?.days
  const dari = days ? wibDay(now - (days - 1) * DAY) : f.dari
  const sampai = days ? wibDay(now) : f.sampai
  const q = new URLSearchParams(Object.entries({ action: f.aksi, tenant: f.gerai, dari, sampai }).filter((x): x is [string, string] => Boolean(x[1])))
  return `/sistem/audit${q.size ? `?${q}` : ""}`
}
