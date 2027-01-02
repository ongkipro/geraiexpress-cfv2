// Quote engine (TASK-303, spec 02 §1–3, PR-06). Pure functions over estimate rows (`ObservedRate`) so every rule is
// unit-testable without Mengantar: billable weight per service class, cargo isolation (Non-COD, ≥ 5,000 g and the
// courier minimum), provider net `N = estimatedSpecialPrice − codFee` (exact integer), observed discount per class,
// effective cost at `min(assigned, observed)`, and the exact money flow per `cod_fee_mode`.
import { computeFlow, observedBpsFromDiscount, type CodFeeMode } from "@gx/domain/money"
import { providerWeightKg, rawWeightGram, weightAdvisoryMessage, type Dimensions, type VolumetricDivisor } from "@gx/domain/weight"
import type { ObservedRate } from "../../do/gerai-vault"
import { CARGO_TOO_LIGHT_MESSAGE } from "./messages"

export const CARGO_RECOMMEND_GRAM = 5000
export const QUOTE_TTL_MS = 30 * 60_000

export interface CatalogEntry {
  service_code: string
  courier_code: string
  courier_name: string
  display_name: string
  service_class: "regular" | "cargo"
  cod_supported: number
  rounding_tolerance_gram: number
  min_weight_gram: number | null
  max_weight_gram: number | null
  /** FACTS-11 help-centre published limit (articles 5387484 & 5502313, read 2026-12-25): advisory only, never blocks. */
  advisory_max_weight_gram: number | null
  /** DEC-238 courier limits (check-shipping-fee "Courier limits"); null = no limit of its own. */
  min_cod_idr: number | null
  max_cod_idr: number | null
  min_goods_value_idr: number | null
  max_goods_value_idr: number | null
  dg_supported: number
  booking_eco: number
}

export interface QuoteInput {
  originAreaId: string
  destinationAreaId: string
  mode: CodFeeMode
  actualWeightGram: number
  dims: Dimensions | null
  /** COD goods amount `G` (COD Barang modes only). */
  codGoodsIdr: number
  packingIdr: number
  serviceFeeIdr: number
  promoIdr: number
  /** Non-COD goods value sent as `goodsValue` (DEC-238); 0 = not declared. */
  declaredValueIdr: number
  /** `isDangerousGoods` (SiCepat HALU / iDexpress regular only). */
  dangerousGoods: boolean
}

/** spec 02 §1.2: 4000 for JNE Regular and iDexpress Cargo (Mengantar help 5387484), 6000 otherwise. */
export function divisorFor(serviceCode: string): VolumetricDivisor {
  return serviceCode === "JNE" || serviceCode === "iDexpressCargo" ? 4000 : 6000
}

export function billableGram(serviceCode: string, actualGram: number, dims: Dimensions | null): number {
  return rawWeightGram(actualGram, dims, divisorFor(serviceCode))
}

/** Provider net + publish tariff from one row, by service class (cargo reads only cargo fields, spec 02 §1.4). */
export function priceOf(serviceClass: "regular" | "cargo", r: ObservedRate): { P: number; N: number; F: number; observedBps: number | null; rawDiscount: string | null } | null {
  if (r.unsupported) return null
  if (serviceClass === "cargo") {
    if (r.cargoPrice === null || r.cargoEstimatedSpecialPrice === null || r.cargoPrice <= 0) return null
    // Cargo requires cargoEstimatedPrice == cargoPrice (no hidden surcharge in the publish tariff).
    if (r.cargoEstimatedPrice !== null && r.cargoEstimatedPrice !== r.cargoPrice) return null
    const P = r.cargoPrice
    const N = r.cargoEstimatedSpecialPrice
    if (!Number.isSafeInteger(P) || !Number.isSafeInteger(N) || N < 0 || N > P) return null
    return { P, N, F: 0, observedBps: observedCargoBps(r), rawDiscount: r.cargoDiscount !== null ? String(r.cargoDiscount + (r.cargoDiscountExtra ?? 0)) : null }
  }
  if (r.price === null || r.estimatedSpecialPrice === null || r.price <= 0) return null
  const F = r.codFee ?? 0
  const P = r.price
  // `estimatedSpecialPrice` already nets `discount` and the v2.0.0 `discountExtra`, so N stays exact.
  const N = r.estimatedSpecialPrice - F
  if (![P, N, F].every(Number.isSafeInteger) || N < 0 || F < 0) return null
  return { P, N, F, observedBps: r.flat ? null : observedRegularBps(r), rawDiscount: rawDiscountText(r) }
}

/**
 * Snaps an observed Rupiah discount to Mengantar's exact declared percentage when the Rupiah amount agrees within ±1 Rp
 * rounding (eliminating ±1 bp drift on small tariffs across varied per-expedition discounts), while never masking a
 * real discrepancy between declared percent and actual Rupiah discount.
 */
function preciseObservedBps(totalDiscount: number | null, price: number | null, basePct: number | null | undefined, extraPct: number | null | undefined): number | null {
  const hasPct = typeof basePct === "number" && basePct >= 0 && basePct <= 100
  const pctBps = hasPct ? Math.round((basePct + (extraPct ?? 0)) * 100) : null
  if (totalDiscount !== null && price !== null && price > 0) {
    if (!Number.isSafeInteger(totalDiscount) || totalDiscount < 0 || totalDiscount > price) return null
    if (pctBps !== null && pctBps >= 0 && pctBps <= 10_000 && Math.abs(Math.round((price * pctBps) / 10_000) - totalDiscount) <= 1) {
      return pctBps
    }
    return observedBpsFromDiscount(totalDiscount, price)
  }
  return pctBps !== null && pctBps >= 0 && pctBps <= 10_000 ? pctBps : null
}

/**
 * A flat rate (DEC-379): Mengantar flags the row `isFlat`, declares 0 % and takes a fixed amount off (Rp 100 for a
 * regular seller). The amount over the price is no discount rate of the account. Also told by 0 % with an amount, for
 * an answer that leaves the flag out.
 */
export const isFlatRate = (r: { isFlat?: unknown; discountPercent?: unknown; discount?: unknown }) => r.isFlat === true || (r.discountPercent === 0 && typeof r.discount === "number" && r.discount > 0)

/** An area (`_id`) outside every flat-rate route, answered with normal rates for all four flat couriers (read 2026-12-31). */
export const NORMAL_RATE_AREA_ID = "5fc63038f8f44b34aa4c1cc4"

/**
 * Observed seller discount on a regular row: the extra promo counts (Mengantar grants it on top of the seller rate),
 * so an extra 5 % never makes the TASK-207 verifier report `Selisih` against the assigned rate.
 */
export function observedRegularBps(r: Pick<ObservedRate, "price" | "discount" | "discountPercent" | "discountExtra" | "discountExtraPercent">): number | null {
  return preciseObservedBps(r.discount !== null ? r.discount + (r.discountExtra ?? 0) : null, r.price, r.discountPercent, r.discountExtraPercent)
}

/** Observed cargo discount: base + the v2.0.0 extra cargo promo, over the cargo publish price (or percent fallback). */
export function observedCargoBps(
  r: Pick<ObservedRate, "cargoPrice" | "cargoDiscount" | "cargoDiscountPercent" | "cargoDiscountExtra" | "cargoDiscountExtraPercent">,
): number | null {
  return preciseObservedBps(
    r.cargoDiscount !== null ? r.cargoDiscount + (r.cargoDiscountExtra ?? 0) : null,
    r.cargoPrice,
    r.cargoDiscountPercent,
    r.cargoDiscountExtraPercent,
  )
}

const rawDiscountText = (r: Pick<ObservedRate, "discountPercent" | "discountExtraPercent">) => (r.discountPercent === null ? null : r.discountExtraPercent ? `${r.discountPercent}+${r.discountExtraPercent}` : String(r.discountPercent))

const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`

/** Courier limits that need the final COD amount (known only after the COD passes); null = within limits. */
export function codLimitReason(c: Pick<CatalogEntry, "min_cod_idr" | "max_cod_idr">, codCollectionIdr: number): string | null {
  if (c.max_cod_idr !== null && codCollectionIdr > c.max_cod_idr) return `Total COD maksimal ${rp(c.max_cod_idr)} untuk kurir ini.`
  if (c.min_cod_idr !== null && codCollectionIdr < c.min_cod_idr) return `Total COD minimal ${rp(c.min_cod_idr)} untuk kurir ini.`
  return null
}

export interface CardBase {
  serviceCode: string
  courierCode: string
  courierName: string
  name: string
  serviceClass: "regular" | "cargo"
  billableWeightGram: number
  providerWeightKg: number
  /** Help-centre advisory weight limit in grams (null when unpublished); never blocks selection. */
  advisoryMaxWeightGram: number | null
  /** Non-blocking Indonesian advisory shown when `available` and `billableWeightGram > advisoryMaxWeightGram`. */
  weightAdvisory: string | null
  eta: string | null
  dropOffOnly: boolean
  /** The pickup slot an issue now would get (ms); null for `Antar ke agen` and for an unavailable card. */
  nextPickupAt?: number | null
  /** Priced at the Lion Minipack rate: Lion cancels the parcel if it weighs more than 0.3 kg. */
  minipack: boolean
  available: boolean
  unavailableReason: string | null
  /** Unavailable only because Mengantar could not be read just now: trying again may bring the price back. */
  rateUnread?: boolean
  /** Mengantar sells no such service on this route: `absent` from its answer, or listed without a price (DEC-396). */
  notServed?: "absent" | "refused"
}

/** Lion Minipack (Mengantar 2.2.0): a `lion` parcel of at most 0.3 kg, sent at its own weight, may get the Minipack rate. */
export const MINIPACK_MAX_GRAM = 300

/** Which services can be quoted for this request, and at which provider weight (cargo rules, mode, prefs). */
export function eligibleServices(
  catalog: CatalogEntry[],
  disabledCouriers: Set<string>,
  input: QuoteInput,
  minipack = false,
): Array<{ entry: CatalogEntry; billable: number; weightKg: number; reason: string | null; weightAdvisory: string | null }> {
  return catalog
    .filter((c) => !disabledCouriers.has(c.courier_code))
    .map((c) => {
      const billable = billableGram(c.service_code, input.actualWeightGram, input.dims)
      // Lion checks the weight sent for Minipack, so a parcel within its limit goes at its own weight, not the 1 kg minimum.
      const weightKg = minipack && c.service_code === "lion" && billable <= MINIPACK_MAX_GRAM ? billable / 1000 : providerWeightKg(billable, c.min_weight_gram ?? 1000, c.rounding_tolerance_gram)
      let reason: string | null = null
      // DFOD collects the shipping fee as COD, so only `none` sends `goodsValue`.
      const nonCod = input.mode === "none"
      if (input.dangerousGoods && c.dg_supported !== 1) reason = "Barang berbahaya hanya lewat SiCepat (HALU) atau iDexpress."
      else if (c.service_class === "cargo" && input.mode !== "none") reason = "Kargo hanya untuk kiriman Non-COD."
      else if (c.service_class === "cargo" && billable < CARGO_RECOMMEND_GRAM) reason = CARGO_TOO_LIGHT_MESSAGE
      else if (input.mode !== "none" && c.cod_supported !== 1) reason = "Layanan ini tidak menerima COD."
      else if (c.max_weight_gram !== null && billable > c.max_weight_gram) reason = `Maksimal ${c.max_weight_gram / 1000} kg untuk layanan ini.`
      else if (nonCod && c.min_goods_value_idr !== null && input.declaredValueIdr < c.min_goods_value_idr) reason = `Isi Nilai Barang minimal ${rp(c.min_goods_value_idr)} untuk kurir ini.`
      else if (nonCod && c.max_goods_value_idr !== null && input.declaredValueIdr > c.max_goods_value_idr) reason = `Nilai Barang maksimal ${rp(c.max_goods_value_idr)} untuk kurir ini.`
      // FACTS-11: compare against the same `billable` gram basis (`max(actual, volumetric)`) that the hard
      // `max_weight_gram` check uses — help article 5387484 states couriers take the greater of actual mass and
      // volumetric weight before enforcing per-courier limits. Non-blocking: stays null when already blocked, when
      // `advisory_max_weight_gram` is NULL, or when `billable <= advisory_max_weight_gram`.
      const weightAdvisory = reason === null ? weightAdvisoryMessage(billable, c.advisory_max_weight_gram ?? null) : null
      return { entry: c, billable, weightKg, reason, weightAdvisory }
    })
}

export interface QuoteCard extends CardBase {
  P: number
  N: number
  F: number
  observedBps: number | null
  rawDiscount: string | null
  assignedBps: number | null
  effectiveCostIdr: number
  flow: ReturnType<typeof computeFlow>
}

/** Builds one card from the final row of this service (Non-COD row, or the final COD row for COD modes). */
export function buildCard(base: CardBase, price: { P: number; N: number; F: number; observedBps: number | null; rawDiscount: string | null }, input: QuoteInput, assignedBps: number | null): QuoteCard {
  const flow = computeFlow(input.mode, { P: price.P, N: price.N, I: null, F: input.mode === "none" ? 0 : price.F, K: input.packingIdr, S: input.serviceFeeIdr, V: input.promoIdr, G: input.codGoodsIdr })
  return {
    ...base,
    ...price,
    assignedBps,
    // What Mengantar takes, whatever rate was asked for (DEC-379).
    effectiveCostIdr: price.N,
    flow,
  }
}

/** What Mengantar answers for nearly every courier it has no estimate for: shown, but no ground for a "Tercepat" mark. */
const DEFAULT_ETA = "2-4 hari"
/** Sorts a canonical estimate by its first day, then by its last: "2-3 hari" before "2-4 hari". Unknown = Infinity. */
export function etaRank(eta: string | null): number {
  const m = /^(\d+)(?:-(\d+))? (hari|jam)$/.exec(eta ?? "")
  if (!m) return Number.POSITIVE_INFINITY
  const unit = m[3] === "jam" ? 1 : 24
  return Number(m[1]) * unit * 10_000 + Number(m[2] ?? m[1]) * unit
}
/** The quickest (the first of equals), or null when nobody is slower or its estimate is only the default. */
export function quickest<T extends { eta: string | null }>(xs: T[]): T | null {
  const known = xs.filter((x) => Number.isFinite(etaRank(x.eta)))
  if (!known.length || (xs.length > 1 && new Set(known.map((x) => etaRank(x.eta))).size === 1)) return null
  const best = known.reduce((a, b) => (etaRank(b.eta) < etaRank(a.eta) ? b : a))
  return best.eta === DEFAULT_ETA ? null : best
}

/**
 * Medals (visual 05 §2): cheapest by customer price (COD all-in: by what the sender loses, shipping plus COD fee, since
 * the receiver pays the goods price whichever courier is chosen), fastest by ETA (`quickest`), largest COD credit to the
 * sender (nothing is paid out in COD Ongkir). Among two or more cards a value nobody beats is no medal.
 */
export function medals(cards: QuoteCard[], mode: CodFeeMode): { termurah: string | null; tercepat: string | null; cairTerbesar: string | null } {
  const ok = cards.filter((c) => c.available)
  const by = <T>(xs: QuoteCard[], f: (c: QuoteCard) => T, cmp: (a: T, b: T) => number) =>
    xs.length === 0 || (ok.length > 1 && new Set(xs.map(f)).size === 1) ? null : xs.reduce((a, b) => (cmp(f(b), f(a)) < 0 ? b : a)).serviceCode
  const total = (c: QuoteCard) => (mode === "none" ? c.flow.counterDueIdr : mode === "cod_all_in" ? c.P + c.F : c.flow.codCollectionTotalIdr)
  return {
    termurah: by(ok, total, (a, b) => a - b),
    tercepat: quickest(ok)?.serviceCode ?? null,
    cairTerbesar: mode === "none" || mode === "dfod" ? null : by(ok, (c) => c.flow.senderCodPayableIdr, (a, b) => b - a),
  }
}

