// Buttons and pages of the gerai workspace that failed (TASK-906, DEC-411), counted per WIB day in D1 for Super Admin
// `Pengawasan` › `Tombol Bermasalah`. The server counts every POST it refuses or breaks on; the browser adds only what the
// server cannot see: a page that crashed and an answer that never came from our code. Names and codes only, never input.
import { wibDay } from "@gx/domain/period"
import { redactString } from "@gx/telemetry"
import { ROUTES } from "../api/registry"
import { isDemoTenantId } from "../demo/constants"

export type FailureKind = "rusak" | "layanan" | "ditolak"
export interface Failure { action: string; kind: FailureKind; code: string }

const DAY_MS = 86_400_000
export const KEEP_DAYS = 30

/** Sent by a screen on its own, not by a press: a failure here is no button that failed. */
const NOT_A_BUTTON = new Set(["/customer-display/state", "/notifications/read", "/monitoring/failure"])

/** Our own crash is `rusak`; a service behind us that did not answer is `layanan`; a refusal with a reason is `ditolak`. */
export function failureOf(method: string, path: string, status: number, code: string): Failure | null {
  // Reading: only what broke. A refusal there is an old link or a page the role does not have.
  if (method === "GET") return status >= 500 && !path.startsWith("/dev/") ? { action: `baca:${path}`, kind: code === "INTERNAL" ? "rusak" : "layanan", code } : null
  if (status < 400 || NOT_A_BUTTON.has(path) || path.startsWith("/dev/")) return null
  if (status >= 500) return { action: path, kind: code === "INTERNAL" ? "rusak" : "layanan", code }
  return { action: path, kind: "ditolak", code }
}

export async function recordFailure(db: D1Database, tenantId: string, f: Failure, now: number): Promise<void> {
  if (isDemoTenantId(tenantId)) return
  await db
    .prepare(
      `INSERT INTO action_failures (day, tenant_id, action, kind, code, count, last_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)
       ON CONFLICT(day, tenant_id, action, kind, code) DO UPDATE SET count = count + 1, last_at = excluded.last_at`,
    )
    .bind(wibDay(now), tenantId, f.action, f.kind, f.code.slice(0, 120), now)
    .run()
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** The route a request address belongs to (`/shipments/abc1234/dispatch` → `/shipments/:slug/dispatch`), so no id is stored. */
function routeOf(path: string): string | null {
  const hits = ROUTES.filter((r) => r.context === "app" && r.method === "POST" && new RegExp(`^${r.path.split(/:\w+/).map(escape).join("[^/]+")}$`).test(path))
  return (hits.find((r) => !r.path.includes(":")) ?? hits[0])?.path ?? null
}

/** An error text names code, but can quote data (`"Budi" is not valid JSON`): quoted parts and numbers are dropped. */
const crashText = (s: string) => redactString(s).replace(/"[^"]*"?/g, "…").replace(/\d{3,}/g, "#").slice(0, 120)

/** What the browser may report: a page that crashed (`halaman`) or an answer that was not ours (`jawaban`). Else null. */
export function reported(b: Record<string, unknown>): Failure | null {
  const at = typeof b.at === "string" ? b.at.split("?")[0]! : ""
  if (b.kind === "jawaban") {
    const action = routeOf(at)
    return action && !NOT_A_BUTTON.has(action) ? { action, kind: "rusak", code: "BAD_RESPONSE" } : null
  }
  if (b.kind !== "halaman" || !/^\/[a-z$/A-Z-]{0,60}$/.test(at) || typeof b.error !== "string" || !b.error.trim()) return null
  return { action: `halaman:${at}`, kind: "rusak", code: crashText(b.error.trim()) }
}

export interface FailureGroup extends Failure { count: number; gerai: number; lastAt: number; top: Array<{ slug: string; name: string; count: number }> }

/** One row per button and cause over the last `days` WIB days, broken ones first, with the three gerai it hit most. */
export async function listFailures(db: D1Database, days: number, now: number): Promise<FailureGroup[]> {
  const rows = (
    await db
      .prepare(
        `SELECT f.action, f.kind, f.code, t.slug, t.name, SUM(f.count) AS n, MAX(f.last_at) AS last_at
         FROM action_failures f JOIN tenants t ON t.id = f.tenant_id WHERE f.day >= ? GROUP BY f.action, f.kind, f.code, f.tenant_id ORDER BY n DESC LIMIT 5000`,
      )
      .bind(wibDay(now - (days - 1) * DAY_MS))
      .all<{ action: string; kind: FailureKind; code: string; slug: string; name: string; n: number; last_at: number }>()
  ).results
  const groups = new Map<string, FailureGroup>()
  for (const r of rows) {
    const key = `${r.action}|${r.kind}|${r.code}`
    const g = groups.get(key) ?? { action: r.action, kind: r.kind, code: r.code, count: 0, gerai: 0, lastAt: 0, top: [] }
    g.count += r.n
    g.gerai += 1
    g.lastAt = Math.max(g.lastAt, r.last_at)
    if (g.top.length < 3) g.top.push({ slug: r.slug, name: r.name, count: r.n })
    groups.set(key, g)
  }
  const rank = { rusak: 0, layanan: 1, ditolak: 2 }
  return [...groups.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || b.count - a.count || b.lastAt - a.lastAt)
}

export async function pruneFailures(db: D1Database, now: number): Promise<void> {
  await db.prepare("DELETE FROM action_failures WHERE day < ?").bind(wibDay(now - (KEEP_DAYS - 1) * DAY_MS)).run()
}
