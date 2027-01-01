// What the route groups of `/api/app` share: the request context, reading a request (body, INV, page, period), and the
// answers several groups give (tenant object refusals, the shipment detail, stored evidence).
import type { Context } from "hono"
import type { Session } from "../../auth/session"
import { AppError, ok } from "../../http/envelope"
import { ipHash } from "../../http/request"
import type { AuthLevel } from "../registry"
import { projectFor, type AppRole } from "../../dto/projection"
import { primaryHost } from "../../hostnames/service"
import { hit } from "../../auth/throttle"
import { periodFromParams, resolveCustom, type Period } from "@gx/domain/period"
import { vaultFor } from "../../do/gerai-vault/stub"
import { healRejectedKey } from "../../do/gerai-vault/credentials/rotation"
import { isDemoEmail, isDemoTenantId } from "../../demo/constants"

export interface Membership {
  tenantId: string
  tenantName: string
  tenantSlug: string
  role: "gerai_admin" | "cashier"
  /** False while the application waits for review or was rejected: the gerai has no workspace yet. */
  active: boolean
}

export type Vars = { session: Session; membership: Membership | null; rolledCookie: string | null }
export type AppCtx = Context<{ Bindings: Env; Variables: Vars }>

/** Adds one route through `register()`: the guard of its auth level sits directly before the handler. */
export type Route = (method: "GET" | "POST", path: string, auth: AuthLevel, projection: "none" | "self" | "role", handler: (c: AppCtx) => Promise<Response>) => void

const DEMO_SEARCHES_PER_MINUTE = { ip: 60, tenant: 120 }

/**
 * The demo password is public, and each new area or address search spends the shared Mengantar read key or the public
 * geocoder. The demo account is limited per IP and in total; a real gerai is never counted.
 */
export async function demoSearchLimit(c: AppCtx, q: string): Promise<void> {
  const s = c.get("session")
  if ((!isDemoEmail(s.user.email) && !isDemoTenantId(s.row.active_tenant_id)) || q.trim().length < 3) return
  const t = now()
  const ip = await hit(c.env.DB, `demo-search-ip:${await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw)}`, DEMO_SEARCHES_PER_MINUTE.ip, 60_000, t)
  // An IP that is already refused does not use up the limit shared by the other demo visitors.
  if (ip.allowed && (await hit(c.env.DB, "demo-search", DEMO_SEARCHES_PER_MINUTE.tenant, 60_000, t)).allowed) return
  throw new AppError(429, "RATE_LIMITED", "Terlalu banyak pencarian di akun demo. Tunggu sebentar lalu coba lagi.")
}

export async function loadMembership(env: Env, session: Session): Promise<Membership | null> {
  if (!session.row.active_tenant_id) return null
  const m = await env.DB.prepare(
    `SELECT m.tenant_id, m.role, t.name, t.slug, t.status FROM tenant_members m JOIN tenants t ON t.id = m.tenant_id
     WHERE m.user_id = ? AND m.tenant_id = ? AND m.status = 'active' AND t.status IN ('active','pending_review','draft_application')`,
  )
    .bind(session.user.id, session.row.active_tenant_id)
    .first<{ tenant_id: string; role: "gerai_admin" | "cashier"; name: string; slug: string; status: string }>()
  return m ? { tenantId: m.tenant_id, tenantName: m.name, tenantSlug: m.slug, role: m.role, active: m.status === "active" } : null
}

export async function body(c: AppCtx): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json()
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export const now = () => Date.now()

/** Raw R2 object keys (`t/<tenant>/…`) never leave the Worker; a `has_<name>` flag replaces each one. */
export function withoutStorageKeys<T>(v: T): T {
  if (Array.isArray(v)) return v.map(withoutStorageKeys) as T
  if (v === null || typeof v !== "object") return v
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k.endsWith("_r2_key")) out[`has_${k.slice(0, -7)}`] = x !== null && x !== undefined
    else out[k] = withoutStorageKeys(x)
  }
  return out as T
}

/** A Kasir told to void a payment first also reads who does it (spec 03 §1.1). */
export const voidedByOwner = (role: AppRole) => (role === "cashier" ? " Pembayaran dibatalkan oleh pemilik gerai." : "")

export const slugParam = (c: AppCtx) => {
  const v = (c.req.param("slug") ?? "").toLowerCase()
  if (!/^[0-9a-hjkmnp-tv-z]{7}$/.test(v)) throw new AppError(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
  return v
}

export const vaultErr = (r: { refused?: string; error?: { status: number; code: string; message: string; fields?: Record<string, string> } }): never => {
  if (r.error) throw new AppError(r.error.status, r.error.code, r.error.message, r.error.fields ?? {})
  throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
}

/** Mengantar refused the stored seller key while issuing: read the current one back (once per 6 h, never regenerated). */
export const issueErr = (c: AppCtx, r: Parameters<typeof vaultErr>[0]): never => {
  if (r.error?.code === "KEY_REJECTED") c.executionCtx.waitUntil(healRejectedKey(c.env, c.get("membership")!.tenantId, now()).catch(() => undefined))
  return vaultErr(r)
}

export const detail = async (c: AppCtx, slug: string, advice = true) => {
  const m = c.get("membership")!
  const r = await vaultFor(c.env, m.tenantId).shipmentDetail(m.tenantId, slug, c.get("session").user.id, advice)
  if (!r.ok) return vaultErr(r)
  if (!r.value) throw new AppError(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
  const v = r.value
  // Kasir: no cost/margin/discount; owner sees the frozen cost and estimated margin.
  // `cod_credit_settled` is the role-safe boolean the counter needs (the amount itself is owner-only).
  const shipment = { ...v.shipment, effective_gerai_cost_idr: v.quote?.effective_gerai_cost_idr, estimated_profit_idr: v.quote?.estimated_margin_idr, cod_credit_settled: v.shipment.reconciled_provider_cod_credit_idr !== null && v.shipment.reconciled_provider_cod_credit_idr !== undefined, cancel_only: v.cancel_only }
  return ok(projectFor(m.role, { shipment, quote: v.quote, sender: v.sender, recipient: v.recipient, receipts: v.receipts, return_intake: v.return_intake, events: v.events, preflight: v.preflight, cause: v.cause, cause_message: v.cause_message, courier_cancelled: v.courier_cancelled, cancel_refused: v.cancel_refused, return_elsewhere: v.return_elsewhere, return_finished: v.return_finished, pickup: v.pickup, release_opens_at: m.role === "gerai_admin" ? v.release_opens_at : null, cashier_may_pay_cod: v.cashier_may_pay_cod, serverNow: now() }))
}

export const idemKey = (c: AppCtx) => {
  const k = c.req.header("idempotency-key") ?? ""
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(k)) throw new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Permintaan tidak lengkap. Muat ulang halaman lalu coba lagi.")
  return k
}

/**
 * An owner tab opened before the release of DEC-354 formats unknown (`null`) figures as numbers, crashes and blames the
 * connection. It sends no `x-gx-client` (web-app `lib/api.ts`), so it gets a sentence that it shows as it is. Only
 * browsers send `Sec-Fetch-Site`; an older Safari does not and keeps the crash until it is reloaded.
 * lazy: presence only; compare the number when a later release changes these answers again.
 */
export function refuseOldTab(c: AppCtx): void {
  if (c.req.header("sec-fetch-site") && !c.req.header("x-gx-client") && c.get("membership")!.role !== "cashier") throw new AppError(409, "CLIENT_OUTDATED", "Aplikasi baru saja diperbarui. Muat ulang halaman ini.")
}

export const actorOf = (c: AppCtx) => ({ userId: c.get("session").user.id, role: c.get("membership")!.role })

export const batchParam = (c: AppCtx) => {
  const v = c.req.param("batch") ?? ""
  if (!/^[0-9a-f-]{36}$/.test(v)) throw new AppError(404, "BATCH_NOT_FOUND", "Paket Massal tidak ditemukan.")
  return v
}

export const pageParam = (c: AppCtx) => {
  const n = Number(c.req.query("page"))
  return Number.isInteger(n) && n >= 1 ? n : 1
}

/** The period the URL asks for (`periode`, or `dari` and `sampai`), or null when it names none. */
export const askedPeriod = (c: AppCtx, t: number): Period | null => {
  const dari = c.req.query("dari")
  const sampai = c.req.query("sampai")
  if (dari && sampai) {
    const cst = resolveCustom(dari, sampai, t)
    if (!cst.ok) throw new AppError(422, `PERIOD_${cst.error}`, cst.message, { periode: cst.message })
  }
  return c.req.query("periode") || (dari && sampai) ? periodFromParams({ periode: c.req.query("periode"), dari, sampai }, t) : null
}

/** Streams one stored evidence file of the signed-in gerai; any other key, or none, is a 404. */
export const evidence = async (c: AppCtx, key: string | null, missing: string) => {
  const obj = key?.startsWith(`t/${c.get("membership")!.tenantId}/`) ? await c.env.BUCKET.get(key) : null
  if (!obj) throw new AppError(404, "NOT_FOUND", missing)
  return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-disposition": "inline" } })
}

export const trackingHost = (c: AppCtx) => primaryHost(c.env, c.get("membership")!.tenantId, c.get("membership")!.tenantSlug)

export const platformMasking = async (c: AppCtx) => {
  const t = await c.env.DB.prepare("SELECT masking_enabled, masking_daily_quota FROM tenants WHERE id = ?").bind(c.get("membership")!.tenantId).first<{ masking_enabled: number; masking_daily_quota: number | null }>()
  return { maskingEnabled: t?.masking_enabled === 1, dailyQuota: t?.masking_daily_quota ?? null }
}
