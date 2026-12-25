// `API Publik Mengantar` card: the per-minute call counters (`public_api_events`) summed by outcome and route group, so the
// operator can tell a Mengantar outage from one gerai's refused key. The stored route of an address call holds the
// address id: only the group leaves this module.
import { DEMO_TENANT_ID } from "../../demo/constants"

export const API_GROUPS = ["ongkir", "buat_kiriman", "bayar", "status_paket", "tiket", "keuangan", "wilayah_gerai", "lainnya"] as const
export type ApiGroup = (typeof API_GROUPS)[number]

/** Route as `routeLabel` stores it: the path without the key, with the method in front unless it is GET. */
export function apiGroup(route: string): ApiGroup {
  const space = route.indexOf(" ")
  const method = space < 0 ? "GET" : route.slice(0, space)
  const path = route.slice(space + 1)
  if (path === "/order/estimate") return "ongkir"
  if (path === "/order/pay-unpaid") return "bayar"
  if (path === "/order") return method === "POST" ? "buat_kiriman" : method === "GET" ? "status_paket" : "lainnya"
  if (/^\/ticket(\/|$)/.test(path)) return "tiket"
  if (path === "/invoices") return "keuangan"
  if (/^\/(address|time)(\/|$)/.test(path)) return "wilayah_gerai"
  return "lainnya"
}

const MAX_REFUSED = 10

export interface ApiCounts { total: number; ok: number; timeout: number; error: number; refused: number; ip: number; limited: number; rejected: number }
const zero = (): ApiCounts => ({ total: 0, ok: 0, timeout: 0, error: 0, refused: 0, ip: 0, limited: 0, rejected: 0 })
const FIELD: Record<string, Exclude<keyof ApiCounts, "total">> = { ok: "ok", timeout: "timeout", error: "error", unauthorized: "refused", forbidden: "refused", ip_not_allowed: "ip", rate_limited: "limited", rejected: "rejected" }

export const PUBLIC_API_SQL = `SELECT route, outcome, SUM(count) AS day, SUM(CASE WHEN minute >= ?2 THEN count ELSE 0 END) AS hour
  FROM public_api_events INDEXED BY public_api_events_minute WHERE minute >= ?1 AND tenant_id != ?3 GROUP BY route, outcome`

export async function publicApiHealth(db: D1Database, now: number) {
  const minute = Math.floor(now / 60_000)
  const [rows, refused] = await Promise.all([
    db.prepare(PUBLIC_API_SQL).bind(minute - 24 * 60, minute - 60, DEMO_TENANT_ID).all<{ route: string; outcome: string; day: number; hour: number }>(),
    db
      .prepare(
        `SELECT t.slug, t.name, SUM(e.count) AS day, SUM(CASE WHEN e.minute >= ?2 THEN e.count ELSE 0 END) AS hour FROM public_api_events e JOIN tenants t ON t.id = e.tenant_id
         WHERE e.outcome IN ('unauthorized','forbidden') AND e.minute >= ?1 AND e.tenant_id != ?3 GROUP BY e.tenant_id ORDER BY hour DESC, day DESC, t.slug LIMIT ${MAX_REFUSED}`,
      )
      .bind(minute - 24 * 60, minute - 60, DEMO_TENANT_ID)
      .all<{ slug: string; name: string; day: number; hour: number }>(),
  ])
  const sum = { hour: zero(), day: zero() }
  const groups = new Map(API_GROUPS.map((g) => [g, { hour: zero(), day: zero() }]))
  for (const r of rows.results) {
    // An outcome this version does not know still counts as a call.
    const field = FIELD[r.outcome]
    for (const to of [sum, groups.get(apiGroup(r.route))!])
      for (const span of ["hour", "day"] as const) {
        to[span].total += r[span]
        if (field) to[span][field] += r[span]
      }
  }
  return { ...sum, groups: [...groups].filter(([, c]) => c.day.total > 0).map(([group, c]) => ({ group, ...c })), refused: refused.results }
}
