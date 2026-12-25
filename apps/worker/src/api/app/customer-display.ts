// Pair the second screen, show the customer the current step, and what that screen reads.
import { sha256Hex } from "../../crypto"
import { AppError, ok } from "../../http/envelope"
import { hostOrigin, ipHash } from "../../http/request"
import { searchAreas } from "../../couriers/areas"
import { qrSvg } from "@gx/thermal-print"
import type { GeraiVaultDO } from "../../do/gerai-vault"
import { publicationSeq, type DisplayState } from "../../do/gerai-vault/customer-display"
import { hit } from "../../auth/throttle"
import { newToken } from "../../auth/tokens"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now, body, vaultErr, trackingHost } from "./context"

export function mountCustomerDisplay(r: Route): void {
  // Layar Pelanggan (TASK-701, PR-22, spec 03 §5). The counter pairs, pushes state and unpairs with its session; the
  // paired display reads `view` and the outlet images with `{ gerai, kode }` in the body only — no session is read, no
  // cookie is set. The code never stands in a request address, where logs keep it (SEC-A02).
  const displayOp = async (c: AppCtx, op: Parameters<GeraiVaultDO["customerDisplayOp"]>[2]) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).customerDisplayOp(m.tenantId, c.get("session").user.id, op)
    if (!r.ok) return vaultErr(r)
    return r.value
  }
  /** The `paid` state carries its tracking QR so the customer can scan it off the screen. */
  const publicState = (s: DisplayState) => (s.kind === "paid" ? { ...s, trackingQrSvg: qrSvg(s.trackingUrl, { title: "QR Lacak Paket" }) } : s)
  r("POST", "/customer-display/pair", "app_member", "role", async (c) => {
    const token = newToken(32)
    const v = await displayOp(c, { op: "pair", tokenHash: await sha256Hex(token) })
    const pairUrl = `${hostOrigin(c.req.raw)}/kasir/layar-pelanggan#gerai=${encodeURIComponent(c.get("membership")!.tenantSlug)}&kode=${token}`
    return ok({ pairUrl, token, pairId: v.pairId, seq: v.seq, expiresAt: v.expiresAt, shiftBound: v.shiftBound, hasQris: v.hasQris, qrSvg: qrSvg(pairUrl, { title: "QR Layar Pelanggan" }) }, 201)
  })
  r("GET", "/customer-display/status", "app_member", "role", async (c) => ok(await displayOp(c, { op: "status" })))
  r("POST", "/customer-display/unpair", "app_member", "role", async (c) => ok(await displayOp(c, { op: "unpair" })))
  /** Sol R1 F1: the display's text comes from server data only. `checkout` names a catalog `serviceCode` (→ its display
   *  name) and a `destinationAreaId` (→ the Mengantar area label, found by searching the hint and matching the exact
   *  id; no match → no destination); `paid` gets the active catalog so the object names the shipment's own service. */
  async function displayText(c: AppCtx, input: Record<string, unknown>): Promise<{ resolved?: { courier: string; destination: string | null }; catalog?: Record<string, string> }> {
    if (input.kind === "paid") {
      const rows = await c.env.DB.prepare("SELECT service_code, display_name FROM courier_service_catalog WHERE is_active = 1").all<{ service_code: string; display_name: string }>()
      return { catalog: Object.fromEntries(rows.results.map((x) => [x.service_code, x.display_name])) }
    }
    if (input.kind !== "checkout") return {}
    const code = typeof input.serviceCode === "string" && /^[A-Za-z0-9]{1,40}$/.test(input.serviceCode) ? input.serviceCode : null
    const svc = code ? await c.env.DB.prepare("SELECT display_name FROM courier_service_catalog WHERE service_code = ? AND is_active = 1").bind(code).first<{ display_name: string }>() : null
    if (!svc) throw new AppError(422, "DISPLAY_INVALID", "Pilih ekspedisi dulu.")
    let destination: string | null = null
    const areaId = typeof input.destinationAreaId === "string" && /^[0-9a-f]{24}$/.test(input.destinationAreaId) ? input.destinationAreaId : null
    const hint = typeof input.destinationLabel === "string" ? (input.destinationLabel.split(",")[0] ?? "").trim() : ""
    if (areaId && hint.length >= 3) {
      try {
        destination = (await searchAreas(c.env, hint)).items.find((a) => a.id === areaId)?.label ?? null
      } catch {
        destination = null // area search unavailable: the display simply omits the destination
      }
    }
    return { resolved: { courier: svc.display_name, destination } }
  }
  r("POST", "/customer-display/state", "app_member", "role", async (c) => {
    const input = await body(c)
    // Sol R2-F1: the counter numbers its publications (`seq`); the tenant object applies one only if it is newer than
    // what the pairing holds, so a slow area lookup cannot let an older publication overwrite a newer one.
    const seq = publicationSeq(input.seq)
    const v = await displayOp(c, { op: "state", input, seq, trackingHost: await trackingHost(c), ...(await displayText(c, input)) })
    return ok({ ...v, state: v.state ? publicState(v.state) : null })
  })
  const DISPLAY_FAIL_LIMIT = 30
  const DISPLAY_FAIL_WINDOW_MS = 10 * 60_000
  const pairing = async (c: AppCtx) => {
    const b = await body(c)
    const gerai = typeof b.gerai === "string" ? b.gerai : ""
    const kode = typeof b.kode === "string" ? b.kode : ""
    const t = now()
    // Only failed lookups count (a paired display polls every 2 s); 30 failures per IP per 10 min → 429.
    const ipKey = `cd-view-fail:${await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw)}`
    const fails = await c.env.DB.prepare("SELECT count, window_started_at FROM auth_throttle WHERE key = ?").bind(ipKey).first<{ count: number; window_started_at: number }>()
    if (fails && fails.window_started_at > t - DISPLAY_FAIL_WINDOW_MS && fails.count >= DISPLAY_FAIL_LIMIT) throw new AppError(429, "DISPLAY_RATE_LIMITED", "Terlalu banyak percobaan. Tunggu beberapa menit, lalu pindai ulang QR dari layar kasir.")
    const notPaired = async () => {
      await hit(c.env.DB, ipKey, DISPLAY_FAIL_LIMIT, DISPLAY_FAIL_WINDOW_MS, t)
      return new AppError(401, "DISPLAY_NOT_PAIRED", "Layar ini belum terhubung. Pindai QR dari layar kasir.")
    }
    const ended = () => new AppError(410, "DISPLAY_ENDED", "Layar pelanggan tidak lagi terhubung. Pasangkan ulang dari layar kasir.")
    if (!/^[A-Za-z0-9_-]{43}$/.test(kode) || !/^[a-z0-9-]{1,63}$/.test(gerai)) throw await notPaired()
    // Tenant only from the slug (active gerai), token hash looked up in that gerai's object only.
    const tenant = await c.env.DB.prepare("SELECT id FROM tenants WHERE slug = ? AND status = 'active'").bind(gerai).first<{ id: string }>()
    if (!tenant) throw await notPaired()
    const v = await vaultFor(c.env, tenant.id).customerDisplayView(tenant.id, await sha256Hex(kode), t)
    if (!v.ok || v.value.kind === "none") throw await notPaired()
    if (v.value.kind === "ended") throw ended()
    // A member whose access was revoked no longer drives a display.
    const member = await c.env.DB.prepare("SELECT 1 AS x FROM tenant_members WHERE tenant_id = ? AND user_id = ? AND status = 'active'").bind(tenant.id, v.value.createdBy).first()
    if (!member) throw ended()
    return { tenantId: tenant.id, value: v.value }
  }
  // A display page loaded before SEC-A02 still asks with the code in the address: it is told to reload, which brings
  // the page that sends it in the body and keeps the pairing. The code is not read here.
  r("GET", "/customer-display/view", "public", "none", async () => {
    throw new AppError(410, "DISPLAY_RELOAD", "Layar ini perlu dimuat ulang. Muat ulang halaman ini, atau pasangkan ulang dari layar kasir.")
  })
  r("POST", "/customer-display/view", "public", "none", async (c) => {
    const p = await pairing(c)
    const o = p.value.outlet!
    // `v` changes with the picture, so the display fetches it again only then. It opens nothing without the code.
    const image = async (kind: "logo" | "qris") => (o[kind] ? `/api/app/customer-display/media/${kind}?v=${(await sha256Hex(o[kind].key)).slice(0, 12)}` : null)
    return ok(
      {
        pairId: p.value.pairId,
        state: publicState(p.value.state),
        updatedAt: p.value.updatedAt,
        outlet: { name: o.name, logoUrl: await image("logo"), qrisUrl: await image("qris") },
      },
      200,
      { "cache-control": "no-store" },
    )
  })
  r("POST", "/customer-display/media/:kind", "public", "none", async (c) => {
    const kind = c.req.param("kind")
    if (kind !== "logo" && kind !== "qris") throw new AppError(404, "NOT_FOUND", "Berkas tidak ditemukan.")
    const p = await pairing(c)
    const m = p.value.outlet?.[kind]
    const obj = m && m.key.startsWith(`t/${p.tenantId}/`) ? await c.env.BUCKET.get(m.key) : null
    if (!m || !obj) throw new AppError(404, "NOT_FOUND", "Berkas tidak ditemukan.")
    return new Response(obj.body, { headers: { "content-type": m.contentType, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-disposition": "inline" } })
  })
}
