import { bpsText, type CauseCounts } from "../../lib/discount"
import { stepUp } from "../../lib/step-up"

export type Tab = "gerai" | "permintaan" | "kebijakan"
export type GeraiFilter = "semua" | "perlu" | "margin" | "sesuai"

export interface GeraiRow {
  id: string
  name: string
  slug: string
  sesuai: number
  /** Open discounts by cause, null when every one is `sesuai`; `perlu` = those someone has to act on. */
  causes: CauseCounts | null
  perlu: number
  /** Regular services whose discount is above the partner master (estimate, as in the per-gerai editor). */
  margin_negatif: number
  /** Same estimate: above `Diskon Mengantar - Margin`, so the platform margin is smaller than the rule (includes negative). */
  margin_kurang: number
  total: number
}

export interface Band {
  defaultBps: number
  minBps: number
  maxBps: number
}

export interface PartnerSchedule {
  masterDiscountBps: number
  extraPromoBps: number
  extraPromoNote: string | null
  platformMarginBps: number
  targetGeraiBps: number
}

export interface BaseRow {
  serviceCode: string
  name: string
  serviceClass: string
  minBps?: number
  maxBps?: number
  label?: string | null
  prevMinBps?: number | null
  prevMaxBps?: number | null
  changedAt?: number | null
}

export interface CourierPolicyRow {
  courierCode: string
  name: string
  band: Band | null
  schedule: PartnerSchedule | null
  base: BaseRow[]
}

export interface PolicyData {
  platform: Band & { applySlaMinutes: number }
  couriers: CourierPolicyRow[]
  baseObservedAt: number | null
}

export const rangeText = (min: number, max: number) => (min === max ? bpsText(min) : `${bpsText(min)}–${bpsText(max)}`)
/** A change within 7 days of the last check is flagged next to the value. */
export const RECENT_MS = 7 * 86_400_000
export const bandText = (b: Band) => `Min ${bpsText(b.minBps)} · Awal ${bpsText(b.defaultBps)} · Maks ${bpsText(b.maxBps)}`
/** The band that follows from a courier's rule: `Diskon Gerai` is the ceiling, the platform start applies below it. Same rule as the server. */
export const standardBand = (targetBps: number, platform: Band): Band => ({ defaultBps: Math.min(platform.defaultBps, targetBps), minBps: Math.min(platform.minBps, targetBps), maxBps: targetBps })
/** A band set by hand, no longer following the courier's rule (`null` = the platform band is in force). */
export function isCustomBand(c: Pick<CourierPolicyRow, "band" | "schedule">, platform: Band): boolean {
  if (!c.schedule) return c.band !== null
  const want = standardBand(c.schedule.targetGeraiBps, platform)
  const cur = c.band ?? platform
  return cur.minBps !== want.minBps || cur.defaultBps !== want.defaultBps || cur.maxBps !== want.maxBps
}
export const toBps = (s: string) => {
  const t = s.trim().replace(",", ".")
  if (t === "") return Number.NaN
  return Math.round(Number(t) * 100)
}
export const toPctInput = (bps: number) => String(bps / 100)
export const totpRedirect = () => stepUp(window.location.pathname + window.location.search)

export const META: Record<Tab, { title: string; description: string }> = {
  gerai: {
    title: "Diskon per Gerai",
    description: "Diskon ongkir yang diterima tiap gerai dan apakah Mengantar sudah menerapkannya. Pelanggan tetap membayar tarif normal.",
  },
  permintaan: {
    title: "Permintaan ke Mengantar",
    description: "Diskon gerai yang belum sama dengan yang terbaca di Mengantar: sebabnya, langkah berikutnya, dan satu pesan siap kirim.",
  },
  kebijakan: {
    title: "Aturan Diskon",
    description: "Diskon Mengantar − Margin GeraiExpress = Diskon Gerai. Hasilnya menjadi batas tertinggi per ekspedisi.",
  },
}

export const FILTER_TABS: Array<{ id: GeraiFilter; label: string }> = [
  { id: "semua", label: "Semua" },
  { id: "perlu", label: "Perlu ditindaklanjuti" },
  { id: "margin", label: "Margin kurang" },
  { id: "sesuai", label: "Semua sesuai" },
]
