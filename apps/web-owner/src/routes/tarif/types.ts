import { bpsText, type CauseCounts } from "../../lib/discount"
import { stepUp } from "../../lib/step-up"

export type Tab = "gerai" | "permintaan" | "kebijakan"
export type GeraiFilter = "semua" | "perlu" | "sesuai"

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
export const bandText = (b: Band) => `Min ${bpsText(b.minBps)} · Default ${bpsText(b.defaultBps)} · Maks ${bpsText(b.maxBps)}`
export const toBps = (s: string) => {
  const t = s.trim().replace(",", ".")
  if (t === "") return Number.NaN
  return Math.round(Number(t) * 100)
}
export const toPctInput = (bps: number) => String(bps / 100)
export const totpRedirect = () => stepUp(window.location.pathname + window.location.search)

export const META: Record<Tab, { title: string; description: string }> = {
  gerai: {
    title: "Diskon Gerai",
    description: "Pantau penerapan diskon ongkir per gerai. Pelanggan selalu membayar tarif normal Mengantar; selisih diskon dipantau otomatis terhadap estimasi live.",
  },
  permintaan: {
    title: "Permintaan ke Mengantar",
    description: "Diskon gerai yang belum sama dengan yang terbaca di Mengantar: sebabnya, langkah berikutnya, dan satu pesan siap kirim.",
  },
  kebijakan: {
    title: "Kebijakan Diskon",
    description: "Kelola tarif master partner Mengantar, margin platform 5%, dan batas diskon per ekspedisi.",
  },
}

export const FILTER_TABS: Array<{ id: GeraiFilter; label: string }> = [
  { id: "semua", label: "Semua" },
  { id: "perlu", label: "Perlu ditindaklanjuti" },
  { id: "sesuai", label: "Semua sesuai" },
]
