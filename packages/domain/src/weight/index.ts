// Integer gram weight and volumetric math (spec 02 §1, DEC-215). All inputs and outputs are integers.

export const DEFAULT_WEIGHT_GRAM = 1000
export const MIN_WEIGHT_GRAM = 10
export const MAX_WEIGHT_GRAM = 100_000
export const DEFAULT_ROUNDING_TOLERANCE_GRAM = 300

export type VolumetricDivisor = 6000 | 4000

export interface Dimensions {
  lengthCm: number
  widthCm: number
  heightCm: number
}

function assertInt(name: string, v: number, min = 0): void {
  if (!Number.isSafeInteger(v) || v < min) throw new RangeError(`${name} must be an integer >= ${min}`)
}

/** `ceil(L × W × H × 1000 / divisor)` in grams; integer arithmetic only. */
export function volumetricWeightGram(d: Dimensions, divisor: VolumetricDivisor): number {
  if (divisor !== 6000 && divisor !== 4000) throw new RangeError("volumetric divisor must be 6000 or 4000")
  assertInt("lengthCm", d.lengthCm, 1)
  assertInt("widthCm", d.widthCm, 1)
  assertInt("heightCm", d.heightCm, 1)
  const numerator = d.lengthCm * d.widthCm * d.heightCm * 1000
  assertInt("volume", numerator)
  const out = Math.floor((numerator + divisor - 1) / divisor)
  assertInt("volumetricGram", out)
  return out
}

/** `max(actual, volumetric)`; dimensions are optional. */
export function rawWeightGram(actualWeightGram: number, dims: Dimensions | null, divisor: VolumetricDivisor): number {
  assertInt("actualWeightGram", actualWeightGram, 1)
  if (!dims) return actualWeightGram
  return Math.max(actualWeightGram, volumetricWeightGram(dims, divisor))
}

/**
 * Integer kilograms sent to Mengantar (spec 02 §1.3). Sub-kilogram parcels on a 1 kg-minimum route bill 1 kg;
 * sub-kilogram services (`routeMinWeightGram < 1000`) are handled by {@link providerWeightKg}.
 */
export function billedKg(rawGram: number, toleranceGram: number = DEFAULT_ROUNDING_TOLERANCE_GRAM): number {
  assertInt("rawGram", rawGram, 1)
  assertInt("toleranceGram", toleranceGram)
  if (rawGram < 1000) return 1
  const whole = Math.floor(rawGram / 1000)
  const rest = rawGram % 1000
  if (rest === 0) return whole
  return rest <= toleranceGram ? whole : whole + 1
}

/** The exact `weight` value for estimate/order: decimal kg only for explicit sub-kg services. */
export function providerWeightKg(rawGram: number, routeMinWeightGram: number, toleranceGram?: number): number {
  assertInt("routeMinWeightGram", routeMinWeightGram, 1)
  if (rawGram < 1000 && routeMinWeightGram < 1000) {
    assertInt("rawGram", rawGram, 1)
    return rawGram / 1000
  }
  return billedKg(rawGram, toleranceGram)
}

export type UnitMistake = "gram_too_small" | "kg_too_large" | null

/** Unit-mistake guard (DEC-215): `< 10` typed in gram mode, `>= 100` typed in kg mode. */
export function unitMistake(typed: number, unit: "gram" | "kg"): UnitMistake {
  if (unit === "gram" && typed < 10) return "gram_too_small"
  if (unit === "kg" && typed >= 100) return "kg_too_large"
  return null
}

/** Converts a kg input (may be decimal, e.g. 1.25) to integer grams, rounding half up to the gram. */
export function kgToGram(kg: number): number {
  if (!Number.isFinite(kg) || kg <= 0) throw new RangeError("kg must be positive")
  const g = Math.round(kg * 1000)
  assertInt("gram", g, 1)
  return g
}

/**
 * A typed weight as integer grams, 0 when it is not a weight. In gram mode an Indonesian thousands dot is grouping
 * (`1.500` → 1500 g); in kg mode the dot is a decimal point like the comma (`1.500` → 1500 g).
 */
export function parseWeight(raw: string, u: "gram" | "kg"): number {
  const s = raw.trim()
  if (!s) return 0
  if (u === "gram") {
    // Strip dot thousand grouping (`1.500`, `10.000`) while still tolerating a decimal comma (`1000,5`).
    const normalized = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s.replace(",", ".")
    const n = Number(normalized)
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
  }
  const n = Number(s.replace(",", "."))
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : 0
}

/**
 * The weight Mengantar bills for an INV, in grams: the kilograms its price and order were made with, after the
 * courier's own rounding. A quote without a readable one falls back to the stored weight.
 */
export function billedGram(q: { provider_weight_kg_text?: unknown; billable_weight_gram: number }): number {
  const gram = Math.round(Number(q.provider_weight_kg_text) * 1000)
  return gram > 0 ? gram : q.billable_weight_gram
}

/** Indonesian display `1,25 kg` (comma decimal, no trailing zeros). */
export function formatKg(gram: number): string {
  assertInt("gram", gram)
  const whole = Math.floor(gram / 1000)
  const frac = String(gram % 1000).padStart(3, "0").replace(/0+$/, "")
  return frac ? `${whole},${frac} kg` : `${whole} kg`
}

/** Volumetric math for the screen (PR-05): `30 × 20 × 15 / 6000 = 1,5 kg volumetrik`. */
export function volumetricMathText(d: Dimensions, divisor: VolumetricDivisor): string {
  return `${d.lengthCm} × ${d.widthCm} × ${d.heightCm} / ${divisor} = ${formatKg(volumetricWeightGram(d, divisor))} volumetrik`
}

export function isWeightInBounds(gram: number): boolean {
  return Number.isSafeInteger(gram) && gram >= MIN_WEIGHT_GRAM && gram <= MAX_WEIGHT_GRAM
}

/**
 * Non-blocking advisory note when `billableWeightGram` exceeds Mengantar's published help-centre limit
 * (`advisoryMaxWeightGram`, help articles 5387484 & 5502313, read 2026-12-25). Compares against billable weight
 * (`max(actual, volumetric)`, the same gram basis used by the hard `max_weight_gram` check) because help article
 * 5387484 states couriers apply the greater of actual mass and volumetric weight before enforcing weight limits.
 * Returns `null` when no limit is published or the parcel is at or below the limit.
 */
export function weightAdvisoryMessage(billableWeightGram: number, advisoryMaxWeightGram: number | null): string | null {
  if (advisoryMaxWeightGram === null) return null
  assertInt("billableWeightGram", billableWeightGram, 1)
  assertInt("advisoryMaxWeightGram", advisoryMaxWeightGram, 1)
  if (billableWeightGram <= advisoryMaxWeightGram) return null
  return `Panduan Mengantar: maksimal ${formatKg(advisoryMaxWeightGram)} untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.`
}
