// Publish prices between two kecamatan for `geraiexpress.com/cek-ongkir` (DEC-409): Mengantar's keyless estimate, no
// gerai, no discount. Each answer is kept in KV (public, non-tenant data), so the same route asks Mengantar once.
import { RATE_KEY_ALIASES, type CourierRate } from "@gx/mengantar-sdk"
import { hit } from "../auth/throttle"
import type { ObservedRate } from "../do/gerai-vault/types"
import { AppError } from "../http/envelope"
import { mockFetch } from "../mengantar/mock"
import { eligibleServices, type CatalogEntry, type QuoteInput } from "./quote/engine"
import { PUBLIC_DECLARED_VALUE_IDR } from "./quote/messages"
import { rateRow } from "./quote/rate-row"

const TTL_SECONDS = 3 * 3600
/** New reads at Mengantar per minute, all visitors together: this page may never cost the gerai their counter. */
export const PUBLIC_READS_PER_MINUTE = 120
const BUSY = "Cek ongkir sedang ramai. Coba lagi sebentar lagi."

async function estimate(env: Env, origin: string, destination: string, kg: number, now: number): Promise<Record<string, ObservedRate> | null> {
  const key = `tarif:v1:${origin}:${destination}:${kg}`
  const cached = await env.CACHE_KV.get<Record<string, ObservedRate>>(key, "json")
  if (cached) return cached
  if (!(await hit(env.DB, "brand-tarif", PUBLIC_READS_PER_MINUTE, 60_000, now)).allowed) throw new AppError(429, "QUOTE_RATE_LIMITED", BUSY)
  const mock = env.MENGANTAR_PUBLIC_ORIGIN === "mock"
  try {
    const q = new URLSearchParams({ origin_id: origin, destination_id: destination, weight: String(kg), withCourierServices: "true" })
    const res = await (mock ? mockFetch : fetch)(`${mock ? "https://mock.mengantar.local" : env.MENGANTAR_PUBLIC_ORIGIN}/api/order/allEstimatePublic?${q}`, { redirect: "manual", signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    const body = (await res.json()) as { data?: Record<string, CourierRate | null> }
    if (!body.data || typeof body.data !== "object") return null
    const rows = Object.fromEntries(Object.entries(body.data).flatMap(([raw, r]) => (r && typeof r === "object" ? [[RATE_KEY_ALIASES[raw] ?? raw, rateRow(RATE_KEY_ALIASES[raw] ?? raw, r)]] : [])))
    if (Object.keys(rows).length) await env.CACHE_KV.put(key, JSON.stringify(rows), { expirationTtl: TTL_SECONDS })
    return rows
  } catch {
    return null
  }
}

export interface PublicRate { courierCode: string; label: string; priceIdr: number; eta: string | null; billedGram: number }
export interface PublicRates { rates: PublicRate[]; termurah: PublicRate | null; tercepat: PublicRate | null; incomplete: boolean; belowMinimum: boolean }

/** What one service costs before any discount; the answer also holds seller figures, which never leave this file. */
function publishPrice(serviceClass: "regular" | "cargo", r: ObservedRate | undefined): number | null {
  if (!r || r.unsupported) return null
  const p = serviceClass === "cargo" ? (r.cargoEstimatedPrice === null || r.cargoEstimatedPrice === r.cargoPrice ? r.cargoPrice : null) : r.price
  return p !== null && Number.isSafeInteger(p) && p > 0 ? p : null
}

const days = (x: PublicRate) => (x.eta?.endsWith("jam") ? 0 : Number(/\d+/.exec(x.eta ?? "")?.[0] ?? Number.POSITIVE_INFINITY))

/** The priced services of one class, cheapest first. */
export async function publicRates(env: Env, q: { origin: string; destination: string; weightGram: number; serviceClass: "regular" | "cargo" }, now: number): Promise<PublicRates> {
  const catalog = await env.DB.prepare(
    "SELECT service_code, courier_code, courier_name, display_name, service_class, cod_supported, rounding_tolerance_gram, min_weight_gram, max_weight_gram, advisory_max_weight_gram, min_cod_idr, max_cod_idr, min_goods_value_idr, max_goods_value_idr, dg_supported, booking_eco FROM courier_service_catalog WHERE is_active = 1 AND service_class = ? ORDER BY service_code",
  ).bind(q.serviceClass).all<CatalogEntry>()
  const input: QuoteInput = { originAreaId: q.origin, destinationAreaId: q.destination, mode: "none", actualWeightGram: q.weightGram, dims: null, codGoodsIdr: 0, packingIdr: 0, serviceFeeIdr: 0, promoIdr: 0, declaredValueIdr: PUBLIC_DECLARED_VALUE_IDR, dangerousGoods: false }
  const services = eligibleServices(catalog.results, new Set(), input).filter((s) => !s.reason)
  const answers = new Map(await Promise.all([...new Set(services.map((s) => s.weightKg))].map(async (kg) => [kg, await estimate(env, q.origin, q.destination, kg, now)] as const)))
  let incomplete = false
  let belowMinimum = false
  const rates: PublicRate[] = []
  for (const { entry: c, weightKg } of services) {
    const rows = answers.get(weightKg)
    if (!rows) { incomplete = true; continue }
    const row = rows[c.service_code]
    if (c.service_class === "cargo" && row?.minimumWeightCargo && weightKg < row.minimumWeightCargo) { belowMinimum = true; continue }
    if (row?.unsupportedPickup || rows[c.courier_code]?.unsupportedPickup) continue
    const priceIdr = publishPrice(c.service_class, row)
    if (priceIdr === null) continue
    rates.push({ courierCode: c.courier_code, label: c.display_name.startsWith(c.courier_name.split(" ")[0]!) ? c.display_name : `${c.courier_name} · ${c.display_name}`, priceIdr, eta: row!.eta, billedGram: Math.round(weightKg * 1000) })
  }
  rates.sort((a, b) => a.priceIdr - b.priceIdr)
  // No mark for a lone courier, for a value they all share, nor while a cheaper or faster one may be missing.
  const mark = rates.length > 1 && !incomplete
  const quick = [...rates].sort((a, b) => days(a) - days(b))[0]
  return {
    rates, incomplete, belowMinimum: belowMinimum && !rates.length,
    termurah: mark && rates.at(-1)!.priceIdr > rates[0]!.priceIdr ? rates[0]! : null,
    tercepat: mark && Number.isFinite(days(quick!)) && rates.some((x) => days(x) > days(quick!)) ? quick! : null,
  }
}
