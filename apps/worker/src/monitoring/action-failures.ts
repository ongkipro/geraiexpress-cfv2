// Buttons and pages of the gerai workspace that failed (TASK-906, DEC-411), counted per WIB day in D1 for Super Admin
// `Pengawasan` › `Tombol Bermasalah`. The server counts every POST it refuses or breaks on; the browser adds only what the
// server cannot see: a page that crashed and an answer that never came from our code. Names and codes only, never input.
import { wibDay } from "@gx/domain/period"
import { ROUTES } from "../api/registry"
import { isDemoTenantId } from "../demo/constants"

export type FailureKind = "rusak" | "layanan" | "ditolak"
export interface Failure { action: string; kind: FailureKind; code: string }

const DAY_MS = 86_400_000
export const KEEP_DAYS = 30

/** Sent by a screen on its own, not by a press: a failure here is no button that failed. */
const NOT_A_BUTTON = new Set(["/customer-display/state", "/notifications/read", "/monitoring/failure"])

/**
 * A 500 is our own crash (`rusak`), 502-504 a service behind us that did not answer (`layanan`), 4xx a refusal with a
 * reason (`ditolak`). Reading counts only what broke: a refusal there is an old link or a page the role does not have.
 * A 429 is not counted, so a limit also keeps its load off D1.
 */
export function failureOf(method: string, path: string, status: number, code: string): Failure | null {
  const read = method !== "POST"
  if (status < (read ? 500 : 400) || status === 429 || NOT_A_BUTTON.has(path) || path.startsWith("/dev/")) return null
  return { action: read ? `baca:${path}` : path, kind: status === 500 ? "rusak" : status > 500 ? "layanan" : "ditolak", code }
}

/** Counts a failed answer. Nothing here may change or delay the answer, so every fault of the counting ends here. */
export function countFailure(env: Env, wait: () => (p: Promise<unknown>) => void, tenantId: string | undefined, method: string, path: string, res: Response | { status: number; code: string }): void {
  try {
    if (!tenantId || !failureOf(method, path, res.status, "")) return
    const later = wait()
    const copy = res instanceof Response && res.headers.get("content-type")?.includes("application/json") ? res.clone() : null
    const work = async () => {
      const said = copy ? ((await copy.json().catch(() => null)) as { error?: { code?: unknown } } | null)?.error?.code : res instanceof Response ? null : res.code
      const f = failureOf(method, path, res.status, typeof said === "string" && said ? said : `HTTP_${res.status}`)
      if (f) await recordFailure(env.DB, tenantId, f, Date.now())
    }
    later(work().catch((e: unknown) => console.error("ACTION_FAILURE_COUNT", e instanceof Error ? e.name : "")))
  } catch {
    // No execution context (a unit test) or a body already read.
  }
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

/** The pages of the workspace, as the router of `apps/web-app` names them (a test compares the two). */
export const PAGES: ReadonlySet<string> = new Set([
  "/", "/akun", "/bantuan", "/kasir", "/kasir/cek-cepat", "/kasir/cek-resi", "/kasir/multi",
  "/kasir/shift", "/keuangan", "/kiriman", "/kiriman/$slug", "/kiriman/cetak-massal", "/kiriman/massal", "/kiriman/massal/$batch",
  "/kiriman/pickup/$batch", "/kontak", "/kontak/penerima", "/kontak/penerima/$id", "/kontak/pengirim", "/kontak/pengirim/$id", "/notifikasi",
  "/pengaturan", "/pengaturan/anggota", "/pengaturan/api-mcp", "/pengaturan/data-usaha", "/pengaturan/ekspedisi", "/pengaturan/label-privasi", "/pengaturan/mengantar",
  "/pengaturan/mini-site", "/pengaturan/packing", "/pengaturan/printer", "/pengaturan/profil", "/status", "/tiket", "/tiket/$ticketId",
])
/** Only the kind of a JavaScript error is kept: its text can quote a name, an address or an INV. */
const ERRORS = new Set(["TypeError", "ReferenceError", "RangeError", "SyntaxError", "URIError", "DOMException", "QuotaExceededError", "NotFoundError", "InvalidStateError", "SecurityError"])
/** Reported by a browser: one broken device must not look like a broken release. */
export const REPORTED = "(action LIKE 'halaman:%' OR code = 'BAD_RESPONSE')"

/** What the browser may report: a page that crashed (`halaman`) or an answer that was not ours (`jawaban`). Else null. */
export function reported(b: Record<string, unknown>): Failure | null {
  const at = typeof b.at === "string" ? b.at.split("?")[0]! : ""
  if (b.kind === "jawaban") {
    const action = routeOf(at)
    return action && !NOT_A_BUTTON.has(action) ? { action, kind: "rusak", code: "BAD_RESPONSE" } : null
  }
  const page = at.replace(/(?<=.)\/$/, "")
  if (b.kind !== "halaman" || !PAGES.has(page) || typeof b.error !== "string") return null
  return { action: `halaman:${page}`, kind: "rusak", code: ERRORS.has(b.error) ? b.error : "Error" }
}

export interface FailureGroup extends Failure { count: number; gerai: number; lastAt: number; top: Array<{ slug: string; name: string; count: number }> }

const MAX_GROUPS = 200

/** One row per button and cause over the last `days` WIB days, broken ones first, with the three gerai it hit most. */
export async function listFailures(db: D1Database, days: number, now: number): Promise<{ items: FailureGroup[]; more: boolean }> {
  const rows = (
    await db
      .prepare(
        `WITH per AS (SELECT action, kind, code, tenant_id, SUM(count) AS n, MAX(last_at) AS at FROM action_failures WHERE day >= ?1 GROUP BY action, kind, code, tenant_id),
         ranked AS (SELECT *, ROW_NUMBER() OVER (w ORDER BY n DESC, at DESC, tenant_id) AS place, SUM(n) OVER w AS total, COUNT(*) OVER w AS gerai, MAX(at) OVER w AS last_at
           FROM per WINDOW w AS (PARTITION BY action, kind, code))
         SELECT r.action, r.kind, r.code, r.n, r.total, r.gerai, r.last_at, t.slug, t.name FROM ranked r JOIN tenants t ON t.id = r.tenant_id WHERE r.place <= 3
         ORDER BY CASE r.kind WHEN 'rusak' THEN 0 WHEN 'layanan' THEN 1 ELSE 2 END, r.total DESC, r.last_at DESC, r.action, r.code, r.place LIMIT ?2`,
      )
      .bind(wibDay(now - (days - 1) * DAY_MS), MAX_GROUPS * 3 + 1)
      .all<{ action: string; kind: FailureKind; code: string; n: number; total: number; gerai: number; last_at: number; slug: string; name: string }>()
  ).results
  const groups = new Map<string, FailureGroup>()
  for (const r of rows) {
    const key = `${r.action}|${r.kind}|${r.code}`
    const g = groups.get(key) ?? { action: r.action, kind: r.kind, code: r.code, count: r.total, gerai: r.gerai, lastAt: r.last_at, top: [] }
    g.top.push({ slug: r.slug, name: r.name, count: r.n })
    groups.set(key, g)
  }
  return { items: [...groups.values()].slice(0, MAX_GROUPS), more: groups.size > MAX_GROUPS || rows.length > MAX_GROUPS * 3 }
}

export async function pruneFailures(db: D1Database, now: number): Promise<void> {
  await db.prepare("DELETE FROM action_failures WHERE day < ?").bind(wibDay(now - (KEEP_DAYS - 1) * DAY_MS)).run()
}
