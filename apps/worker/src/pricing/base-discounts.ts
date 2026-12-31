// Mengantar base discount monitor (TASK-739). Reads the keyless public estimate — the discount a regular Mengantar
// seller gets, not a gerai's own account and not the partner tier — over fixed routes, once a day (02:00 WIB) or on
// a Super Admin recheck. Stored per service in D1 `mengantar_base_discounts`; a change raises one alert. Reference
// only: no gerai rule and no partner default is ever written from here.
import { RATE_KEY_ALIASES } from "@gx/mengantar-sdk"
import { mockFetch } from "../mengantar/mock"
import { sendAlert } from "../telemetry/alerts"
import { isFlatRate, NORMAL_RATE_AREA_ID, observedCargoBps, observedRegularBps } from "./quote/engine"

/** Fixed sample routes (area `_id`s from Mengantar's own docs examples), and one without flat rates (DEC-379). */
export const BASE_ROUTES: Array<[string, string]> = [
  ["5fc62de8f8f44b34aa4bdc49", "5fc62f60f8f44b34aa4c0dc9"],
  ["5fc62f5df8f44b34aa4c0d8c", "5fc62de8f8f44b34aa4bdc49"],
  ["5fc62f60f8f44b34aa4c0dc9", "5fc62f5df8f44b34aa4c0d8c"],
  ["5fc62de8f8f44b34aa4bdc49", NORMAL_RATE_AREA_ID],
]

export type BaseDiscount = { serviceCode: string; minBps: number; maxBps: number; label: string | null; prevMinBps: number | null; prevMaxBps: number | null; changedAt: number | null; observedAt: number }

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)

/** One public estimate → bps per service (regular from `discount*`, cargo services from `cargoDiscount*`). */
export function baseBpsOf(data: Record<string, Record<string, unknown>>, cargoCodes: ReadonlySet<string>): Map<string, { bps: number; label: string | null }> {
  const out = new Map<string, { bps: number; label: string | null }>()
  for (const [key, r] of Object.entries(data)) {
    if (!r || typeof r !== "object" || r.unsupported === true) continue
    const code = RATE_KEY_ALIASES[key] ?? key
    const cargo = cargoCodes.has(code)
    if (!cargo && isFlatRate(r)) continue
    const bps = cargo
      ? observedCargoBps({ cargoPrice: num(r.cargoPrice), cargoDiscount: num(r.cargoDiscount), cargoDiscountPercent: num(r.cargoDiscountPercent), cargoDiscountExtra: num(r.cargoDiscountExtra), cargoDiscountExtraPercent: num(r.cargoDiscountExtraPercent) })
      : observedRegularBps({ price: num(r.price), discount: num(r.discount), discountPercent: num(r.discountPercent), discountExtra: num(r.discountExtra), discountExtraPercent: num(r.discountExtraPercent) })
    if (bps === null) continue
    const base = num(cargo ? r.cargoDiscountPercent : r.discountPercent)
    const extra = num(cargo ? r.cargoDiscountExtraPercent : r.discountExtraPercent)
    out.set(code, { bps, label: base === null ? null : extra ? `${base}+${extra}` : `${base}` })
  }
  return out
}

/** Reads the public estimate for every sample route and stores min/max per service. Returns what changed. */
export async function refreshBaseDiscounts(env: Env, now: number, fetchImpl?: typeof fetch): Promise<{ routes: number; services: number; changed: string[] }> {
  const mock = env.MENGANTAR_PUBLIC_ORIGIN === "mock"
  const f = fetchImpl ?? (mock ? mockFetch : fetch)
  const origin = mock ? "https://mock.mengantar.local" : env.MENGANTAR_PUBLIC_ORIGIN
  const catalog = await env.DB.prepare("SELECT service_code, service_class FROM courier_service_catalog WHERE is_active = 1").all<{ service_code: string; service_class: string }>()
  const active = new Set(catalog.results.map((c) => c.service_code))
  const cargo = new Set(catalog.results.filter((c) => c.service_class === "cargo").map((c) => c.service_code))
  const seen = new Map<string, { min: number; max: number; label: string | null }>()
  let routes = 0
  for (const [o, d] of BASE_ROUTES) {
    try {
      // 1 kg for regular services; 10 kg as well, since Mengantar leaves cargo discounts out below the cargo minimum.
      const merged: Record<string, Record<string, unknown>> = {}
      for (const kg of [1, 10]) {
        // The one Mengantar read without a seller key, so it does not go through the keyed transport. Like that
        // transport it never follows a redirect: a 3xx is a failed route, and its `Location` is never read.
        const res = await f(`${origin}/api/order/allEstimatePublic?origin_id=${o}&destination_id=${d}&weight=${kg}&withCourierServices=true`, { redirect: "manual", signal: AbortSignal.timeout(10_000) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const body = (await res.json()) as { success?: boolean; data?: Record<string, Record<string, unknown>> }
        if (!body.data || typeof body.data !== "object") throw new Error("no data")
        for (const [k, v] of Object.entries(body.data)) if (kg === 1 ? true : cargo.has(RATE_KEY_ALIASES[k] ?? k)) merged[k] = v
      }
      routes++
      for (const [code, v] of baseBpsOf(merged, cargo)) {
        if (!active.has(code)) continue
        const cur = seen.get(code)
        if (!cur) seen.set(code, { min: v.bps, max: v.bps, label: v.label })
        else seen.set(code, { min: Math.min(cur.min, v.bps), max: Math.max(cur.max, v.bps), label: v.bps > cur.max ? v.label : cur.label })
      }
    } catch {
      // One route that fails (timeout, HTML error page) never stops the others.
    }
  }
  // A run that missed a route stores nothing: a courier whose discount differs per route would otherwise look narrower
  // and raise a change that is only a missing route.
  if (routes < BASE_ROUTES.length || seen.size === 0) return { routes, services: 0, changed: [] }
  const before = new Map((await env.DB.prepare("SELECT service_code, min_bps, max_bps FROM mengantar_base_discounts").all<{ service_code: string; min_bps: number; max_bps: number }>()).results.map((r) => [r.service_code, r]))
  const changed: string[] = []
  const stmts = [...seen].map(([code, v]) => {
    const old = before.get(code)
    const moved = !!old && (old.min_bps !== v.min || old.max_bps !== v.max)
    if (moved) changed.push(`${code} ${range(old.min_bps, old.max_bps)} → ${range(v.min, v.max)}`)
    return env.DB.prepare(
      `INSERT INTO mengantar_base_discounts (service_code, min_bps, max_bps, label, observed_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(service_code) DO UPDATE SET
         prev_min_bps = CASE WHEN ?6 THEN min_bps ELSE prev_min_bps END,
         prev_max_bps = CASE WHEN ?6 THEN max_bps ELSE prev_max_bps END,
         changed_at = CASE WHEN ?6 THEN ?5 ELSE changed_at END,
         min_bps = ?2, max_bps = ?3, label = ?4, observed_at = ?5`,
    ).bind(code, v.min, v.max, v.label, now, moved ? 1 : 0)
  })
  await env.DB.batch(stmts)
  if (changed.length) {
    await sendAlert(env, { key: "mengantar_base_discount_changed", severity: "warn", text: `Diskon dasar Mengantar berubah: ${changed.join("; ")}. Tinjau Diskon Ongkir › Aturan Diskon.`.slice(0, 900) }, now).catch(() => undefined)
  }
  return { routes, services: seen.size, changed }
}

const pct = (bps: number) => `${bps / 100}%`
const range = (min: number, max: number) => (min === max ? pct(min) : `${pct(min)}–${pct(max)}`)

export async function readBaseDiscounts(db: D1Database): Promise<BaseDiscount[]> {
  const rows = await db
    .prepare("SELECT service_code, min_bps, max_bps, label, prev_min_bps, prev_max_bps, changed_at, observed_at FROM mengantar_base_discounts")
    .all<{ service_code: string; min_bps: number; max_bps: number; label: string | null; prev_min_bps: number | null; prev_max_bps: number | null; changed_at: number | null; observed_at: number }>()
  return rows.results.map((r) => ({ serviceCode: r.service_code, minBps: r.min_bps, maxBps: r.max_bps, label: r.label, prevMinBps: r.prev_min_bps, prevMaxBps: r.prev_max_bps, changedAt: r.changed_at, observedAt: r.observed_at }))
}
