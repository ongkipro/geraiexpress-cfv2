// The gerai application (address, area search, status) and connecting its own Mengantar account.
import { AppError, ok } from "../../http/envelope"
import { hostOrigin, ipHash } from "../../http/request"
import { dispatchDue } from "../../email/mailer"
import { autoRetried, connectByok, connectWait, refusedField, registerGerai, slugAvailability } from "../../onboarding/service"
import { searchAreas } from "../../couriers/areas"
import { geocodeIndonesia } from "../../lib/geocode"
import { hit } from "../../auth/throttle"
import { platformHostOf } from "../../host/lookup"
import { vaultFor } from "../../do/gerai-vault/stub"
import { assertKeyAccepted, assertSameAccount, checkKeyChangeCode, currentKeyRejected, startKeyChange } from "../../onboarding/key-change"
import { type Route, now, body, demoSearchLimit } from "./context"

export function mountOnboarding(r: Route): void {
  // Outlet application (PR-01): pickup area search, geocode helper (KV-cached Nominatim ID proxy), submit, status.
  // TASK-739: the pickup step comes before the account, so the search is open to a signed-out applicant; it is
  // throttled per IP (each keystroke search is one Mengantar read on a cache miss).
  r("GET", "/onboarding/areas", "public", "none", async (c) => {
    // Under 3 characters nothing is searched, so nothing is counted either.
    if ((c.req.query("q") ?? "").trim().length < 3) return ok({ items: [] })
    const lim = await hit(c.env.DB, `onboarding-areas:${await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw)}`, 60, 60_000, now())
    if (!lim.allowed) throw new AppError(429, "RATE_LIMITED", "Terlalu banyak pencarian. Tunggu sebentar lalu coba lagi.")
    return ok({ items: (await searchAreas(c.env, c.req.query("q") ?? "")).items })
  })
  // Step 1 address check while the name is typed (debounced by the client); throttled per IP like the area search.
  r("GET", "/onboarding/slug", "public", "none", async (c) => {
    const lim = await hit(c.env.DB, `onboarding-slug:${await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw)}`, 60, 60_000, now())
    if (!lim.allowed) throw new AppError(429, "RATE_LIMITED", "Terlalu banyak pemeriksaan. Tunggu sebentar lalu coba lagi.")
    return ok(await slugAvailability(c.env, c.req.query("slug") ?? ""))
  })
  r("GET", "/geocode", "app_session", "none", async (c) => {
    await demoSearchLimit(c, c.req.query("q") ?? "")
    const res = await geocodeIndonesia(c.env, c.req.query("q") ?? "", (p) => c.executionCtx.waitUntil(p))
    return ok(res)
  })
  r("POST", "/onboarding/application", "app_session", "self", async (c) => {
    const b = await body(c)
    const res = await registerGerai(c.env, c.get("session").user.id, b as never, now(), hostOrigin(c.req.raw))
    c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok(res, 201)
  })
  r("GET", "/onboarding/status", "app_session", "self", async (c) => {
    const a = await c.env.DB.prepare(
      `SELECT a.state, a.business_name, a.contact_whatsapp, a.seller_email, a.outlet_json, a.submitted_at, a.decided_at, a.decision_reason, t.slug, t.status AS tenant_status, o.onboarding_state, o.last_error_code
       FROM tenant_applications a JOIN tenants t ON t.id = a.tenant_id LEFT JOIN tenant_onboarding o ON o.tenant_id = t.id
       WHERE a.applicant_user_id = ? ORDER BY a.created_at DESC LIMIT 1`,
    )
      .bind(c.get("session").user.id)
      .first<Record<string, unknown>>()
    if (!a) {
      // A Kasir (or any member who did not file the application) of a suspended gerai has no application row: say the
      // gerai is suspended instead of inviting them to register a new one.
      const s = c.get("session")
      const frozen = s.row.active_tenant_id
        ? await c.env.DB.prepare("SELECT t.name FROM tenant_members m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ? AND m.tenant_id = ? AND m.status = 'active' AND t.status = 'suspended'")
            .bind(s.user.id, s.row.active_tenant_id)
            .first<{ name: string }>()
        : null
      return ok({ application: null, suspendedGerai: frozen?.name ?? null })
    }
    // The provider code stays on the server; the page only learns whether the connection is retried without a person.
    const { outlet_json, contact_whatsapp, seller_email, last_error_code, ...rest } = a
    const base: Record<string, unknown> = { ...rest, platform_host: platformHostOf(c.env, String(a.slug)), auto_retry: autoRetried((a.onboarding_state as string | null) ?? null, (last_error_code as string | null) ?? null), connect_wait: connectWait((a.onboarding_state as string | null) ?? null, (last_error_code as string | null) ?? null), needs_correction: refusedField((a.onboarding_state as string | null) ?? null, (last_error_code as string | null) ?? null) !== null }
    const extra = base.state === "rejected" ? { contact_whatsapp, seller_email, outlet: typeof outlet_json === "string" ? JSON.parse(outlet_json) : null } : {}
    return ok({ application: { ...base, ...extra } })
  })
  // BYOK (PR-02): owner of an approved gerai whose email already had a Mengantar account pastes their own key.
  r("POST", "/onboarding/byok", "app_owner", "self", async (c) => {
    const b = await body(c)
    const m = c.get("membership")!
    const conn = await vaultFor(c.env, m.tenantId).connectionView(m.tenantId)
    if (!conn.ok || !conn.value || !["existing_account_required", "byok_connected", "registration_pending"].includes(conn.value.onboardingState)) {
      throw new AppError(409, "BYOK_NOT_AVAILABLE", "Hubungkan akun sendiri hanya tersedia bila email Anda sudah terdaftar di Mengantar.")
    }
    const key = typeof b.apiKey === "string" ? b.apiKey.trim() : ""
    // TASK-740: a key Mengantar still accepts is replaced only with the emailed code; a refused one without. The code
    // is checked first, the new key next, and the code is spent only once the key is accepted.
    let code: { spend: () => Promise<void> } | null = null
    if (conn.value.onboardingState === "byok_connected") {
      if (b.otpId !== undefined || b.code !== undefined) code = await checkKeyChangeCode(c.env, { tenantId: m.tenantId, userId: c.get("session").user.id, otpId: b.otpId, code: b.code, now: now() })
      else if (!(await currentKeyRejected(c.env, m.tenantId, now()))) throw new AppError(403, "KEY_CODE_REQUIRED", "Masukkan kode verifikasi dari email untuk mengganti API key.", { code: "Minta kode lewat tombol Ubah API Key." })
    }
    await assertKeyAccepted(c.env, m.tenantId, key, now())
    // Without a code the stored key is already refused, or there was none: nothing is left to protect.
    if (code) await assertSameAccount(c.env, m.tenantId, key, now())
    await code?.spend()
    return ok(await connectByok(c.env, m.tenantId, key, now()))
  })
  // `Ubah API Key` (TASK-740): sends the code to the owner's login email, or answers that none is needed because
  // Mengantar already refuses the stored key.
  r("POST", "/settings/mengantar/key-change", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const s = c.get("session")
    const conn = await vaultFor(c.env, m.tenantId).connectionView(m.tenantId)
    if (!conn.ok || conn.value?.onboardingState !== "byok_connected") throw new AppError(409, "BYOK_NOT_AVAILABLE", "API key hanya bisa diganti untuk akun Mengantar milik gerai sendiri.")
    const res = await startKeyChange(c.env, { tenantId: m.tenantId, userId: s.user.id, email: s.user.email, outletName: m.tenantName, now: now() })
    if (res.needsCode) c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok(res)
  })
}
