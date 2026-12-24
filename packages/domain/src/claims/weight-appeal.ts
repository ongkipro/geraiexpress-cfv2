// Per-courier deadlines for a weight appeal (`banding selisih berat`, spec 04 §3.3): the one source for Kendala,
// `/bantuan` and `/panduan`. Rules are data from the Mengantar Help article below. A courier the article gives no
// date for (Anteraja; Pos Indonesia has its own procedure) stays unknown, never guessed.
import { wibDay } from "../period"

export const WEIGHT_APPEAL_SOURCE = {
  href: "https://help.mengantar.com/id/articles/14715375-cara-mengajukan-banding-selisih-berat-paket-di-mengantar",
  title: "Cara Mengajukan Banding Selisih Berat Paket di Mengantar",
  /** The day we last read the article (it was updated 2026-12-16). Move it only after reading it again. */
  readOn: "25 Desember 2026",
}

type AppealFrom = "created" | "delivered_or_returned" | "delivered"
interface AppealRule {
  codes: string[]
  names: string
  /** Last filing day (inclusive) in the month after the anchor's month. */
  day: number
  from: AppealFrom
}

export const WEIGHT_APPEAL_RULES: readonly AppealRule[] = [
  { codes: ["JNE", "SiCepat", "Sap"], names: "JNE, SiCepat, SAP", day: 10, from: "created" },
  { codes: ["JT"], names: "J&T", day: 5, from: "created" },
  { codes: ["iDexpress", "lion"], names: "iDexpress, Lion Parcel", day: 5, from: "delivered_or_returned" },
  // Mengantar: SPX counts from Delivered only, because returned SPX parcels are not billed.
  { codes: ["spx"], names: "SPX", day: 5, from: "delivered" },
]
const FROM_TEXT: Record<AppealFrom, string> = {
  created: "pesanan dibuat",
  delivered_or_returned: "paket berstatus terkirim atau dikembalikan ke pengirim",
  delivered: "paket berstatus terkirim",
}
export const appealRuleText = (r: AppealRule): string => `tanggal ${r.day} bulan berikutnya, dihitung dari bulan ${FROM_TEXT[r.from]}`

export interface AppealAnchors {
  /** When the order was created at Mengantar (not when a held order got its resi). */
  createdAt: number | null
  deliveredAt: number | null
  returnedAt: number | null
}
export type WeightAppeal =
  /** `deadline` is a WIB day key and still counts as on time; `days_left` 0 = today is the last day, negative = late. */
  | { state: "dated"; deadline: string; days_left: number }
  /** The courier has a rule, but the final status it counts from has not arrived. */
  | { state: "waiting"; from: string }
  | { state: "unknown" }

export function weightAppeal(courier: string, a: AppealAnchors, now: number): WeightAppeal {
  const rule = WEIGHT_APPEAL_RULES.find((r) => r.codes.includes(courier))
  if (!rule) return { state: "unknown" }
  const finals = (rule.from === "delivered" ? [a.deliveredAt] : [a.deliveredAt, a.returnedAt]).filter((t) => t !== null)
  const at = rule.from === "created" ? a.createdAt : finals.length ? Math.min(...finals) : null
  if (at === null) return rule.from === "created" ? { state: "unknown" } : { state: "waiting", from: FROM_TEXT[rule.from] }
  const [y, m] = wibDay(at).split("-").map(Number) as [number, number]
  // `m` is 1-based, so it is already the next month here; December rolls into January.
  const due = Date.UTC(y, m, rule.day)
  return { state: "dated", deadline: new Date(due).toISOString().slice(0, 10), days_left: Math.round((due - Date.parse(wibDay(now))) / 86_400_000) }
}
