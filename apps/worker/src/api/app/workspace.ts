// What the workspace shell loads: the user, the gerai, the menus with their badges, and the notifications.
import { AppError, ok } from "../../http/envelope"
import { refusedField } from "../../onboarding/service"
import { accountStep } from "../../onboarding/seller-status"
import { projectFor } from "../../dto/projection"
import { signMediaUrl } from "../../media"
import { defaultLogoUri } from "../../media/logo"
import { primaryHost } from "../../hostnames/service"
import { vaultFor } from "../../do/gerai-vault/stub"
import { sandboxEnv } from "../../lib/sandbox"
import { isDemoEmail, isDemoTenantSlug } from "../../demo/constants"
import { type Route, now, body } from "./context"

export function mountWorkspace(r: Route): void {
  // Workspace shell (TASK-301): who am I, which menus, badge counts; never money for a cashier.
  r("GET", "/workspace", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const s = c.get("session")
    const vault = vaultFor(c.env, m.tenantId)
    const [notes, webhook, memberships, miniSiteHost, logoIdRes, onboarding, ticketBadge, needsAction, account, apiRow] = await Promise.all([
      vault.listNotifications(m.tenantId, { userId: s.user.id, role: m.role }, 1),
      m.role === "gerai_admin" ? vault.webhookStatus(m.tenantId) : Promise.resolve(null),
      c.env.DB.prepare("SELECT t.id, t.name, t.slug FROM tenant_members tm JOIN tenants t ON t.id = tm.tenant_id WHERE tm.user_id = ? AND tm.status = 'active' AND t.status = 'active' ORDER BY t.name").bind(s.user.id).all<{ id: string; name: string; slug: string }>(),
      primaryHost(c.env, m.tenantId, m.tenantSlug),
      vault.outletLogo(m.tenantId),
      m.role === "gerai_admin" ? c.env.DB.prepare("SELECT onboarding_state, last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(m.tenantId).first<{ onboarding_state: string; last_error_code: string | null }>() : Promise.resolve(null),
      // `Tiket` sidebar badge (DEC-275): count of `Replied` rows in the mirror, never an upstream call.
      vault.ticketBadge(m.tenantId),
      // `Kiriman` badge: the count behind `Kiriman perlu tindakan` on Beranda.
      vault.needsActionBadge(m.tenantId),
      m.role === "gerai_admin" && !isDemoTenantSlug(m.tenantSlug) ? accountStep(c.env, m.tenantId) : Promise.resolve(null),
      m.role === "gerai_admin" ? c.env.DB.prepare("SELECT api_enabled FROM tenants WHERE id = ?").bind(m.tenantId).first<{ api_enabled: number }>() : Promise.resolve(null),
    ])
    const logoUrl = logoIdRes.ok && logoIdRes.value ? await signMediaUrl(c.env.KEK_SECRET, m.tenantId, logoIdRes.value, now()) : await defaultLogoUri(c.env, m.tenantId)
    const menus = ["dashboard", "buat-pengiriman", "kiriman", "kontak", ...(m.role === "gerai_admin" ? ["keuangan"] : []), "pengaturan"]
    return ok(
      projectFor(m.role, {
        user: { id: s.user.id, name: s.user.name, email: s.user.email },
        tenant: { id: m.tenantId, name: m.tenantName, slug: m.tenantSlug, miniSiteHost, logoUrl },
        role: m.role,
        menus,
        badges: { kiriman: needsAction.ok ? needsAction.value : 0, notifications: notes.ok ? notes.value.unread : 0, tiket: ticketBadge.ok ? ticketBadge.value : 0 },
        hints: {
          // Only flag webhook issues the owner can fix (secret mismatch or paused, on their own webhook); normal accounts run automatically via hourly polling.
          mengantarWebhook:
            webhook && webhook.ok && webhook.value && !webhook.value.partnerWebhook && (webhook.value.webhookState === "secret_mismatch" || webhook.value.webhookState === "paused")
              ? webhook.value.webhookState
              : null,
          sandboxTools: sandboxEnv(c.env) && m.role === "gerai_admin",
          // The owner must act before the gerai can ship: paste their own Mengantar API key (BYOK, TASK-740), or
          // correct the phone or email Mengantar refused.
          mengantarSetup: onboarding?.onboarding_state === "existing_account_required" ? "byok" : refusedField(onboarding?.onboarding_state ?? null, onboarding?.last_error_code ?? null) ? "correct" : null,
          // DEC-383: the Mengantar account still needs its password or verification.
          mengantarAccount: account,
          // DEC-392: `API & MCP` is shown only while Super Admin has the API of this gerai on.
          api: apiRow?.api_enabled === 1,
        },
        demo: isDemoTenantSlug(m.tenantSlug) || isDemoEmail(s.user.email),
        tenants: memberships.results,
      }),
    )
  })
  r("GET", "/notifications", "app_member", "self", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).listNotifications(m.tenantId, { userId: c.get("session").user.id, role: m.role }, 100)
    if (!r.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    return ok(r.value)
  })
  r("POST", "/notifications/read", "app_member", "self", async (c) => {
    const b = await body(c)
    const m = c.get("membership")!
    const ids = b.all === true ? "all" : Array.isArray(b.ids) ? (b.ids as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 200) : []
    const r = await vaultFor(c.env, m.tenantId).markNotificationsRead(m.tenantId, { userId: c.get("session").user.id, role: m.role }, ids)
    if (!r.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    return ok({ marked: r.value })
  })
}
