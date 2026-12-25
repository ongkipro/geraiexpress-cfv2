// Connect, check and remove the gerai's own domain.
import { AppError, ok } from "../../http/envelope"
import { CNAME_TARGET, domainRows, primaryHost, purgeDomain, refreshHost, releaseAt, remedyOf, requestDomain } from "../../hostnames/service"
import { CfError } from "../../hostnames/cloudflare"
import { hit } from "../../auth/throttle"
import { platformHostOf } from "../../host/lookup"
import { type AppCtx, type Route, now, body } from "./context"

export function mountCustomDomain(r: Route): void {
  // Pengaturan › Mini-Site › Domain Sendiri (TASK-505, spec 11 §5–6): owner-only; Cloudflare calls happen in the
  // queue/cron, never inline in this request (except `Periksa Lagi`, one PATCH/GET for this gerai's own host).
  const domainView = async (c: AppCtx) => {
    const m = c.get("membership")!
    const [t, rows] = await Promise.all([
      c.env.DB.prepare("SELECT custom_domain_enabled FROM tenants WHERE id = ?").bind(m.tenantId).first<{ custom_domain_enabled: number }>(),
      domainRows(c.env, m.tenantId),
    ])
    return {
      pro: t?.custom_domain_enabled === 1,
      platformHost: platformHostOf(c.env, m.tenantSlug),
      cnameTarget: CNAME_TARGET(c.env),
      primaryHost: await primaryHost(c.env, m.tenantId, m.tenantSlug),
      domains: rows.map((r) => ({
        hostname: r.hostname,
        role: r.role,
        state: r.state,
        branch: r.dns_branch,
        sslMethod: r.ssl_method,
        cfStatus: r.cf_status,
        sslStatus: r.cf_ssl_status,
        records: r.dns_records_json ? (JSON.parse(r.dns_records_json) as unknown) : null,
        remedy: remedyOf(r),
        releaseAt: releaseAt(r),
        createdAt: r.created_at,
        lastCheckedAt: r.last_checked_at,
        activatedAt: r.activated_at,
      })),
    }
  }
  r("GET", "/custom-domain", "app_owner", "role", async (c) => ok(await domainView(c)))
  r("POST", "/custom-domain", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    await requestDomain(c.env, m.tenantId, b.hostname, b.rootChoice, now())
    return ok(await domainView(c), 201)
  })
  r("POST", "/custom-domain/check", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const lim = await hit(c.env.DB, `cd-check:${m.tenantId}`, 6, 60_000, now())
    if (!lim.allowed) throw new AppError(429, "CHECK_RATE_LIMITED", "Tunggu sebentar sebelum memeriksa lagi.")
    const method = b.method === "txt" || b.method === "http" ? b.method : undefined
    try {
      for (const d of await domainRows(c.env, m.tenantId)) await refreshHost(c.env, d.hostname, now(), { tenantId: m.tenantId, restart: true, method, probeFetch: (u) => fetch(u, { redirect: "manual", signal: AbortSignal.timeout(10_000) }) })
    } catch (e) {
      if (e instanceof CfError) throw new AppError(503, "CF_UNAVAILABLE", "Pemeriksaan domain sedang tidak tersedia. Coba lagi beberapa menit lagi.")
      throw e
    }
    return ok(await domainView(c))
  })
  r("POST", "/custom-domain/remove", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const rows = await domainRows(c.env, m.tenantId)
    if (!rows.length) throw new AppError(404, "NO_DOMAIN", "Belum ada domain sendiri.")
    const confirmName = (rows.find((x) => x.role === "primary") ?? rows[0]!).hostname
    if (b.confirm !== confirmName) throw new AppError(422, "CONFIRM_REQUIRED", "Ketik nama domain untuk konfirmasi.", { confirm: "Ketik nama domain persis." })
    try {
      await purgeDomain(c.env, m.tenantId, now())
    } catch (e) {
      if (e instanceof CfError) throw new AppError(503, "CF_UNAVAILABLE", "Domain belum bisa dihapus sekarang. Coba lagi beberapa menit lagi.")
      throw e
    }
    return ok(await domainView(c))
  })
}
