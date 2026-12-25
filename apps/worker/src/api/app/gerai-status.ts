// `Status Operasional`: is everything this gerai needs working, and check it again.
import { AppError, ok } from "../../http/envelope"
import { domainRows, primaryHost, refreshHost } from "../../hostnames/service"
import { CfError } from "../../hostnames/cloudflare"
import { hit } from "../../auth/throttle"
import { buildGeraiStatus } from "../../status/gerai"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now } from "./context"

export function mountGeraiStatus(r: Route): void {
  // `Status Operasional` (DEC-244): owner-only verdict + checklist + signals; Kasir never reaches it (app_owner).
  const statusView = async (c: AppCtx) => {
    const m = c.get("membership")!
    const vault = vaultFor(c.env, m.tenantId)
    const t = now()
    const [conn, hook, health, counts, domains, host] = await Promise.all([vault.connectionView(m.tenantId), vault.webhookStatus(m.tenantId), vault.healthSnapshot(m.tenantId, t), vault.statusCounts(m.tenantId), domainRows(c.env, m.tenantId), primaryHost(c.env, m.tenantId, m.tenantSlug)])
    return buildGeraiStatus({
      now: t,
      onboardingState: conn.ok ? (conn.value?.onboardingState ?? null) : null,
      webhookState: hook.ok ? (hook.value?.webhookState ?? null) : null,
      partnerWebhook: hook.ok && hook.value?.partnerWebhook === true,
      webhookLastEventAt: hook.ok ? (hook.value?.lastEventAt ?? null) : null,
      health: health.ok ? health.value : null,
      counts: counts.ok ? counts.value : null,
      miniSiteHost: host,
      domains: domains.map((d) => ({ hostname: d.hostname, state: d.state, lastCheckedAt: d.last_checked_at })),
    })
  }
  r("GET", "/status", "app_owner", "role", async (c) => ok(await statusView(c)))
  // `Periksa Ulang`: a real live check — finance sync (when connected) and custom-domain refresh — then the fresh view.
  r("POST", "/status/recheck", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const lim = await hit(c.env.DB, `status-recheck:${m.tenantId}`, 6, 60_000, now())
    if (!lim.allowed) throw new AppError(429, "RECHECK_RATE_LIMITED", "Tunggu sebentar sebelum memeriksa ulang.")
    const vault = vaultFor(c.env, m.tenantId)
    const conn = await vault.connectionView(m.tenantId)
    const connected = conn.ok && (conn.value?.onboardingState === "connected" || conn.value?.onboardingState === "byok_connected")
    if (connected) await vault.financeSync(m.tenantId, "manual", now())
    try {
      for (const d of await domainRows(c.env, m.tenantId)) await refreshHost(c.env, d.hostname, now(), { probeFetch: (u) => fetch(u, { redirect: "manual", signal: AbortSignal.timeout(10_000) }) })
    } catch (e) {
      if (!(e instanceof CfError)) throw e
      // Cloudflare unavailable: the domain card keeps its last state; the rest of the check still answers.
    }
    return ok(await statusView(c))
  })
}
