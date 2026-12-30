import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { dispatchDue } from "../../src/email/mailer"
import { renderTemplate } from "../../src/email/templates"
import { connectByok, notifyQueuedApplications, reconcileRegistration, retryOnboarding, retryStuckOnboarding, submitApplication } from "../../src/onboarding/service"
import { hostCache } from "../../src/host/lookup"
import { mockDiscountBps, mockFaults, mockRejectedKeys, resetMock } from "../../src/mengantar/mock"
import { adminSession, APP, appPost, appUser, application, ownerGet, ownerPost, submit } from "./helpers"

const statusEmails = (tenantId: string) =>
  env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox e JOIN tenant_applications a ON 1 = 1 WHERE e.template_id = 'application_status' AND a.tenant_id = ? AND e.created_at >= a.created_at").bind(tenantId).first<{ n: number }>()

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

describe("outlet application (PR-01)", () => {
  it("validates slug, reserved words, phone, area and consent in Indonesian", async () => {
    const u = await appUser("val@contoh.test")
    const bad = async (patch: Record<string, unknown>) => (await (await appPost("/onboarding/application", u.cookie, { ...application("validslug", "v@contoh.test"), ...patch })).json()) as { error: { code: string; message: string } }
    expect((await bad({ slug: "jne" })).error.code).toBe("INVALID_SLUG")
    expect((await bad({ slug: "toko-stg" })).error.code).toBe("INVALID_SLUG")
    expect((await bad({ slug: "Ab" })).error.code).toBe("INVALID_SLUG")
    expect((await bad({ contactWhatsapp: "12345" })).error.code).toBe("INVALID_PHONE")
    expect((await bad({ outlet: { ...application("x1x", "x").outlet, areaId: "" } })).error.message).toBe("Pilih kelurahan/kecamatan titik jemput dari hasil pencarian.")
    expect((await bad({ consentMengantar: false })).error.code).toBe("CONSENT_REQUIRED")
  })

  it("the gerai name is held to the one rule, the outlet name too: nothing unseen, something to read, stored as one name (TASK-835)", async () => {
    const u = await appUser("namaaturan@contoh.test")
    const base = application("namaaturan", "namaaturan.m@contoh.test")
    const send = async (patch: Record<string, unknown>) => {
      const r = await appPost("/onboarding/application", u.cookie, { ...base, ...patch })
      return { status: r.status, body: (await r.json()) as { error?: { code: string; message: string; field_errors?: Record<string, string> } } }
    }
    const chars = "Gunakan huruf, angka, spasi, dan tanda ' - _ . @ &."
    for (const [businessName, message] of [
      ["\u3164\u3164\u3164", chars],
      ["Toko\u3164Berkah", chars],
      ["Toko\u200bBerkah", chars],
      ["Toko (Pusat)", chars],
      ["...", "Nama gerai harus memuat huruf atau angka."],
      ["A", "Nama gerai minimal 2 karakter."],
      ["", "Nama gerai wajib diisi."],
      ["x".repeat(81), "Nama gerai maksimal 80 karakter."],
    ] as const) {
      const r = await send({ businessName })
      expect([r.status, r.body.error?.code, r.body.error?.message, r.body.error?.field_errors], JSON.stringify(businessName)).toEqual([422, "INVALID_FIELD", message, { businessName: message }])
    }
    // The outlet is what Profil shows as `Nama gerai`: the same rule, whoever sends it apart from the gerai name.
    for (const [name, message] of [
      ["<b>Cabang</b>", chars],
      ["\u3164\u3164", chars],
      ["Cabang, Dago", chars],
      // Sent empty it is not the gerai name instead, and it needs what the gerai name needs.
      ["", "Nama gerai wajib diisi."],
      ["A", "Nama gerai minimal 2 karakter."],
      ["...", "Nama gerai harus memuat huruf atau angka."],
    ] as const) {
      const r = await send({ outlet: { ...base.outlet, name } })
      expect([r.status, r.body.error?.field_errors], JSON.stringify(name)).toEqual([422, { outletName: message }])
    }
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE slug = 'namaaturan'").first()).toEqual({ n: 0 })
    // A gap of any kind is one space and a letter with a separate accent is the one letter, in both names.
    const ok = await send({ businessName: " Cafe\u0301\u00a0 Kirim ", outlet: { ...base.outlet, name: "Cafe\u0301  Dago" } })
    expect(ok.status).toBe(201)
    const row = await env.DB.prepare("SELECT t.id, t.name, a.business_name, a.outlet_json FROM tenants t JOIN tenant_applications a ON a.tenant_id = t.id WHERE t.slug = 'namaaturan'").first<{ id: string; name: string; business_name: string; outlet_json: string }>()
    expect([row!.name, row!.business_name, (JSON.parse(row!.outlet_json) as { name: string }).name]).toEqual(["Caf\u00e9 Kirim", "Caf\u00e9 Kirim", "Caf\u00e9 Dago"])
  })

  it("area search returns Mengantar areas (mock offline)", async () => {
    const u = await appUser("area@contoh.test")
    const r = await exports.default.fetch(`${APP}/api/app/onboarding/areas?q=coblong`, { headers: { cookie: u.cookie } })
    expect(await r.json()).toMatchObject({ data: { items: [{ id: "5fc62f5df8f44b34aa4c0d8c", label: "Dago, Coblong, Kota Bandung, Jawa Barat" }] } })
  })
  it("TASK-739 review: a member of a gerai cannot register a new gerai inside that account", async () => {
    const owner = await appUser("pemilik.lama@contoh.test")
    expect((await appPost("/onboarding/application", owner.cookie, application("geraipertama", "pertama@contoh.test"))).status).toBe(201)
    const kasir = await appUser("kasir.lama@contoh.test")
    const tid = (await env.DB.prepare("SELECT id FROM tenants WHERE slug = 'geraipertama'").first<{ id: string }>())!.id
    await env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(tid, kasir.id, Date.now()).run()
    const r = await appPost("/onboarding/application", kasir.cookie, application("geraikedua", "kedua@contoh.test"))
    expect(r.status).toBe(409)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("ALREADY_MEMBER")
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE slug = 'geraikedua'").first("n")).toBe(0)
  })

  it("TASK-739: a signed-out applicant searches too (pickup comes before the account), throttled per IP", async () => {
    const get = () => exports.default.fetch(`${APP}/api/app/onboarding/areas?q=coblong`, { headers: { "cf-connecting-ip": "203.0.113.9" } })
    const first = await get()
    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({ data: { items: [{ id: "5fc62f5df8f44b34aa4c0d8c" }] } })
    for (let i = 1; i < 60; i++) await get()
    const over = await get()
    expect(over.status).toBe(429)
    expect(((await over.json()) as { error: { code: string } }).error.code).toBe("RATE_LIMITED")
  })

  it("step 1 address check: free, taken, reserved and malformed slugs, signed out, throttled per IP", async () => {
    const u = await appUser("slug.cek@contoh.test")
    expect((await appPost("/onboarding/application", u.cookie, application("geraisudahada", "slug.cek.m@contoh.test"))).status).toBe(201)
    const get = (slug: string) => exports.default.fetch(`${APP}/api/app/onboarding/slug?slug=${encodeURIComponent(slug)}`, { headers: { "cf-connecting-ip": "203.0.113.21" } })
    const data = async (slug: string) => ((await (await get(slug)).json()) as { data: { available: boolean; message: string | null } }).data
    expect(await data("geraibarusekali")).toEqual({ available: true, message: null })
    expect(await data("GeraiSudahAda")).toEqual({ available: false, message: "Alamat situs gerai sudah dipakai. Pilih nama lain." })
    // WORDS-09: "alamat gerai" is the pickup address, so every refusal names the site address.
    for (const bad of ["demo", "ab", "gerai-stg", "ge--rai"]) expect(await data(bad), bad).toEqual({ available: false, message: expect.stringMatching(/^Alamat situs gerai /) })
    for (let i = 6; i < 60; i++) await get("geraibarusekali")
    expect((await get("geraibarusekali")).status).toBe(429)
  })
})

describe("DEC-264: registration activates the gerai without a review queue", () => {
  it("submit → active, seller connected, system audit, approval email and an admin notice; no review emails", async () => {
    await adminSession() // an active Super Admin exists to be told
    const u = await appUser("langsung@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("langsungaktif", "pemilik.langsung@contoh.test"))
    expect(r.status).toBe(201)
    const { tenantId, applicationId, state } = ((await r.json()) as { data: { tenantId: string; applicationId: string; state: string } }).data
    expect(state).toBe("approved")
    expect(await env.DB.prepare("SELECT a.state, a.decided_by, a.decision_reason, t.status FROM tenant_applications a JOIN tenants t ON t.id = a.tenant_id WHERE a.id = ?").bind(applicationId).first()).toEqual({
      state: "approved",
      decided_by: null,
      decision_reason: "Aktif otomatis saat pendaftaran: verifikasi seller dilakukan Mengantar (DEC-264)",
      status: "active",
    })
    hostCache.clear()
    expect((await exports.default.fetch("http://langsungaktif.geraimitra.localhost:8787/")).status).toBe(200)
    expect(await vaultFor(env, tenantId).connectionView(tenantId)).toMatchObject({ ok: true, value: { onboardingState: "connected", hasKey: true } })
    expect(await env.DB.prepare("SELECT actor_type, actor_id, action FROM audit_logs WHERE tenant_id = ? AND action LIKE 'tenant.%'").bind(tenantId).all().then((x) => x.results)).toEqual([{ actor_type: "system", actor_id: null, action: "tenant.approve" }])
    const mails = (await env.DB.prepare("SELECT template_id FROM email_outbox WHERE instr(id, ?1) = 1 OR instr(id, ?2) = 1 OR instr(id, ?3) = 1").bind(`app-decision:${applicationId}:`, `app-submit:${applicationId}:`, `admin-active:${applicationId}:`).all<{ template_id: string }>()).results
    expect(mails.filter((m) => m.template_id === "application_status")).toHaveLength(1)
    expect(mails.filter((m) => m.template_id === "application_submitted")).toHaveLength(0)
    expect(mails.filter((m) => m.template_id === "admin_new_application").length).toBeGreaterThanOrEqual(1)
    // The same owner cannot register a second gerai, and a Super Admin has nothing left to decide.
    expect((await appPost("/onboarding/application", u.cookie, application("langsungdua", "dua@contoh.test"))).status).toBe(409)
    expect((await ownerPost(`/gerai/applications/${applicationId}/approve`, await adminSession(), { reason: "sudah aktif" })).status).toBe(409)
  })

  it("two submits sent at once activate one gerai; the other is refused and leaves nothing behind", async () => {
    const u = await appUser("ganda@contoh.test")
    const [a, b] = await Promise.all([
      appPost("/onboarding/application", u.cookie, application("gandasatu", "ganda.satu@contoh.test")),
      appPost("/onboarding/application", u.cookie, application("gandadua", "ganda.dua@contoh.test")),
    ])
    expect([a.status, b.status].sort()).toEqual([201, 409])
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_applications WHERE applicant_user_id = ?").bind(u.id).first()).toEqual({ n: 1 })
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE owner_user_id = ?").bind(u.id).first()).toEqual({ n: 1 })
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_members WHERE user_id = ?").bind(u.id).first()).toEqual({ n: 1 })
    // The session points at the gerai that exists.
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions s JOIN tenants t ON t.id = s.active_tenant_id WHERE s.user_id = ? AND t.owner_user_id = ?").bind(u.id, u.id).first()).toEqual({ n: 1 })
  })

  it("an invitation accepted while the application is sent: the account keeps one gerai", async () => {
    const tid = (await env.DB.prepare("SELECT id FROM tenants WHERE status = 'active' LIMIT 1").first<{ id: string }>())!.id
    const u = await appUser("undangan.balap@contoh.test")
    const DB = new Proxy(env.DB, {
      get(target, prop) {
        // The invitation is accepted after the membership was read and before the application is written.
        if (prop === "batch") return async (stmts: D1PreparedStatement[]) => {
          await target.prepare("INSERT OR IGNORE INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(tid, u.id, Date.now()).run()
          return target.batch(stmts)
        }
        const v = Reflect.get(target, prop)
        return typeof v === "function" ? v.bind(target) : v
      },
    })
    await expect(submitApplication({ ...env, DB }, u.id, application("undanganbalap", "undangan.balap@contoh.test"), Date.now())).rejects.toMatchObject({ code: "ALREADY_MEMBER" })
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_members WHERE user_id = ?").bind(u.id).first()).toEqual({ n: 1 })
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE slug = 'undanganbalap'").first()).toEqual({ n: 0 })
  })

  it("the pickup area must be one Mengantar's search returns for that label", async () => {
    const u = await appUser("wilayah@contoh.test")
    const post = (outlet: Record<string, unknown>) => appPost("/onboarding/application", u.cookie, { ...application("wilayahpalsu", "wilayah@contoh.test"), outlet: { ...application("x", "y").outlet, ...outlet } })
    // A well-formed id that no search ever returned, and a real id under a label it does not belong to.
    expect(((await (await post({ areaId: "0123456789abcdef01234567" })).json()) as { error: { code: string } }).error.code).toBe("AREA_REQUIRED")
    expect(((await (await post({ areaLabel: "Tidak Ada, Di Mana Pun" })).json()) as { error: { code: string } }).error.code).toBe("AREA_REQUIRED")
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE owner_user_id = ?").bind(u.id).first()).toEqual({ n: 0 })
    // The text the client sends is only a search hint: the stored label is the one the search gives for the id.
    expect((await post({ areaLabel: "Dago, Kota Lain, Provinsi Karangan", areaQuery: "dago" })).status).toBe(201)
    const stored = await env.DB.prepare("SELECT outlet_json FROM tenant_applications WHERE applicant_user_id = ?").bind(u.id).first<{ outlet_json: string }>()
    expect((JSON.parse(stored!.outlet_json) as { areaLabel: string }).areaLabel).not.toContain("Karangan")
  })

  it("a seller Mengantar had not finished creating is tried again after 2 minutes, only right after the approval (TASK-862)", async () => {
    const u = await appUser("lambat@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("lambat", "timeout.lambat@contoh.test"))
    const { tenantId, applicationId } = ((await r.json()) as { data: { tenantId: string; applicationId: string } }).data
    const state = () => env.DB.prepare("SELECT onboarding_state AS s, updated_at AS t FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first<{ s: string; t: number }>()
    const before = await state()
    await retryStuckOnboarding(env, before!.t + 60_000)
    expect(await state()).toEqual(before)
    // Approved longer ago: the ten minutes hold, so an outage does not burn the day's six attempts.
    await env.DB.prepare("UPDATE tenant_applications SET decided_at = ?, seller_email = 'lambat.jadi@contoh.test' WHERE id = ?").bind(before!.t - 20 * 60_000, applicationId).run()
    await retryStuckOnboarding(env, before!.t + 3 * 60_000)
    expect(await state()).toEqual(before)
    await env.DB.prepare("UPDATE tenant_applications SET decided_at = ? WHERE id = ?").bind(before!.t, applicationId).run()
    await retryStuckOnboarding(env, before!.t + 3 * 60_000)
    expect(await state()).toMatchObject({ s: "connected" })
  })

  it("a registration cut short is read back by the cron, never registered twice blindly", async () => {
    const u = await appUser("terputus@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("terputus", "timeout.owner@contoh.test"))
    const { tenantId, applicationId } = ((await r.json()) as { data: { tenantId: string; applicationId: string; state: string } }).data
    // The mock times out for this email: the gerai is active, the registration is pending after the read-back.
    expect(await env.DB.prepare("SELECT t.status, o.onboarding_state, o.last_error_code FROM tenants t JOIN tenant_onboarding o ON o.tenant_id = t.id WHERE t.id = ?").bind(tenantId).first()).toEqual({ status: "active", onboarding_state: "registration_pending", last_error_code: "NOT_FOUND_ON_READBACK" })
    // Not yet due (touched under 10 minutes ago).
    expect(await retryStuckOnboarding(env, Date.now())).toBe(0)
    await env.DB.prepare("UPDATE tenant_applications SET seller_email = 'pulih.cron@contoh.test' WHERE id = ?").bind(applicationId).run()
    expect(await retryStuckOnboarding(env, Date.now() + 11 * 60_000)).toBeGreaterThanOrEqual(1)
    expect(await vaultFor(env, tenantId).connectionView(tenantId)).toMatchObject({ ok: true, value: { onboardingState: "connected", hasKey: true } })
    // A refusal Mengantar gave on purpose is left for a person.
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'registration_pending', last_error_code = 'VALIDATION_ERROR', updated_at = 1 WHERE tenant_id = ?").bind(tenantId).run()
    const before = await env.DB.prepare("SELECT updated_at FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first()
    await retryStuckOnboarding(env, Date.now() + 60 * 60_000)
    expect(await env.DB.prepare("SELECT updated_at FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first()).toEqual(before)
  })

  it("the cron sends the review emails an interrupted request never stored, once", async () => {
    await adminSession()
    const u = await appUser("antre@contoh.test")
    const now = Date.now()
    const { applicationId } = await submitApplication(env, u.id, application("antrecron", "antre@contoh.test"), now - 5 * 60_000, undefined, { notifyReview: false })
    const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE instr(id, ?1) = 1 OR instr(id, ?2) = 1").bind(`app-submit:${applicationId}:`, `admin-new-app:${applicationId}:`).first<{ n: number }>())!.n
    expect(await count()).toBe(0)
    expect(await notifyQueuedApplications(env, now)).toBeGreaterThanOrEqual(1)
    const n = await count()
    expect(n).toBeGreaterThanOrEqual(2)
    await notifyQueuedApplications(env, now + 60_000)
    expect(await count()).toBe(n)
    // Old and still waiting: not skipped for its age.
    const old = await appUser("antrelama@contoh.test")
    const late = await submitApplication(env, old.id, application("antrelama", "antrelama@contoh.test"), now - 3 * 24 * 3600_000, undefined, { notifyReview: false })
    await notifyQueuedApplications(env, now)
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE instr(id, ?) = 1").bind(`app-submit:${late.applicationId}:`).first<{ n: number }>())!.n).toBe(1)
  })

  it("the cron skips refusals before taking its batch, and gives one gerai six attempts a day", async () => {
    const u = await appUser("jatah@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("jatahcron", "timeout.jatah@contoh.test"))
    const { tenantId } = ((await r.json()) as { data: { tenantId: string } }).data
    // Twelve older gerai Mengantar refused on purpose do not hide the one that can be retried.
    for (let i = 0; i < 12; i++) {
      const id = `t-refused-${i}`
      await env.DB.batch([
        env.DB.prepare("INSERT INTO tenants (id, slug, name, status, owner_user_id, created_at, updated_at) VALUES (?1, ?1, 'Ditolak', 'active', ?2, 1, 1)").bind(id, u.id),
        env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, external_user_id, last_error_code, updated_at) VALUES (?1, 'sandbox', 'registration_pending', ?1, 'VALIDATION_ERROR', 1)").bind(id),
      ])
    }
    const at = (i: number) => Date.now() + (i + 1) * 11 * 60_000
    for (let i = 0; i < 6; i++) expect(await retryStuckOnboarding(env, at(i))).toBe(1)
    // The seventh run within the day does not call Mengantar for it again.
    expect(await retryStuckOnboarding(env, at(6))).toBe(0)
    expect(await env.DB.prepare("SELECT onboarding_state FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first()).toEqual({ onboarding_state: "registration_pending" })
  })

  it("one seller-setup attempt per gerai at a time: a second caller changes nothing", async () => {
    const u = await appUser("kunci@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("kuncisatu", "timeout.kunci@contoh.test"))
    const { tenantId } = ((await r.json()) as { data: { tenantId: string } }).data
    await env.DB.prepare("UPDATE tenant_applications SET seller_email = 'kunci.pulih@contoh.test' WHERE tenant_id = ?").bind(tenantId).run()
    const [a, b] = await Promise.all([retryOnboarding(env, tenantId, Date.now()), retryOnboarding(env, tenantId, Date.now())])
    expect([a?.code, b?.code].filter((c) => c === "ATTEMPT_IN_PROGRESS")).toHaveLength(1)
    expect([a?.state, b?.state]).toContain("connected")
    expect(await env.DB.prepare("SELECT onboarding_state FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first()).toEqual({ onboarding_state: "connected" })
    // A connected gerai is left alone by a later retry.
    expect(await retryOnboarding(env, tenantId, Date.now())).toBeNull()
  })

  it("while an attempt holds the gerai: Detail Gerai and the owner's own key are refused, and the holder's lock stays", async () => {
    const u = await appUser("sibuk@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("sibuksatu", "timeout.sibuk@contoh.test"))
    const { tenantId } = ((await r.json()) as { data: { tenantId: string } }).data
    const held = Date.now() + 200_000
    await env.DB.prepare("INSERT INTO auth_throttle (key, count, window_started_at, locked_until) VALUES (?1, 0, ?2, ?3) ON CONFLICT(key) DO UPDATE SET locked_until = ?3").bind(`onboarding-attempt:${tenantId}`, Date.now(), held).run()
    const retry = await ownerPost("/gerai/sibuksatu/onboarding/retry", await adminSession(), { reason: "uji sibuk" })
    expect([retry.status, ((await retry.json()) as { error: { code: string } }).error.code]).toEqual([409, "ONBOARDING_BUSY"])
    const retried = () => env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'tenant.onboarding_retry' AND tenant_id = ?").bind(tenantId).first()
    expect(await retried()).toEqual({ n: 0 })
    const byok = await appPost("/onboarding/byok", u.cookie, { apiKey: "kunci-sendiri-12345" })
    expect([byok.status, ((await byok.json()) as { error: { code: string } }).error.code]).toEqual([409, "ONBOARDING_BUSY"])
    expect(await retryStuckOnboarding(env, Date.now() + 11 * 60_000)).toBe(0)
    // None of them released a lock that was not theirs, and nothing was written.
    expect(await env.DB.prepare("SELECT locked_until FROM auth_throttle WHERE key = ?").bind(`onboarding-attempt:${tenantId}`).first()).toEqual({ locked_until: held })
    expect(await env.DB.prepare("SELECT onboarding_state FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first()).toEqual({ onboarding_state: "registration_pending" })
    // The lock expired (its holder died): the owner's key connects, and a late read-back leaves that key alone.
    await env.DB.prepare("UPDATE auth_throttle SET locked_until = 1 WHERE key = ?").bind(`onboarding-attempt:${tenantId}`).run()
    expect((await appPost("/onboarding/byok", u.cookie, { apiKey: "kunci-sendiri-12345" })).status).toBe(200)
    expect(await reconcileRegistration(env, tenantId, Date.now())).toEqual({ state: "byok_connected" })
    expect(await vaultFor(env, tenantId).connectionView(tenantId)).toMatchObject({ ok: true, value: { onboardingState: "byok_connected" } })
    const nothing = await ownerPost("/gerai/sibuksatu/onboarding/retry", await adminSession(), { reason: "uji selesai" })
    expect([nothing.status, ((await nothing.json()) as { error: { code: string } }).error.code]).toEqual([409, "NOTHING_TO_RETRY"])
    expect(await retried()).toEqual({ n: 0 })
  })

  it("a connection the tenant object holds but D1 missed is brought level by the cron; the status page promises a retry only when one will run", async () => {
    const u = await appUser("salin@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("salinsatu", "salin@contoh.test"))
    const { tenantId } = ((await r.json()) as { data: { tenantId: string } }).data
    const status = async () => ((await (await exports.default.fetch(`${APP}/api/app/onboarding/status`, { headers: { cookie: u.cookie } })).json()) as { data: { application: Record<string, unknown> } }).data.application
    expect(await status()).toMatchObject({ onboarding_state: "connected" })
    // The D1 write after the object's failed once: D1 still says the request is in flight.
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'registration_unknown', last_error_code = 'REGISTER_IN_FLIGHT', updated_at = 1 WHERE tenant_id = ?").bind(tenantId).run()
    expect(await status()).toMatchObject({ onboarding_state: "registration_unknown", auto_retry: true })
    expect(await status()).not.toHaveProperty("last_error_code")
    await retryStuckOnboarding(env, Date.now())
    expect(await env.DB.prepare("SELECT onboarding_state, last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first()).toEqual({ onboarding_state: "connected", last_error_code: null })
    // A refusal Mengantar gave on purpose is not retried, and the page does not say it is.
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'registration_pending', last_error_code = 'PHONE_NOT_ALLOWED' WHERE tenant_id = ?").bind(tenantId).run()
    expect(await status()).toMatchObject({ onboarding_state: "registration_pending", auto_retry: false })
  })

  it("a decision withdraws the review emails of that version that are still waiting to be sent", async () => {
    await adminSession()
    const u = await appUser("tarik@contoh.test")
    const sub = await submitApplication(env, u.id, application("tariksatu", "tarik@contoh.test"), Date.now())
    const waiting = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE state = 'queued' AND (instr(id, ?1) = 1 OR instr(id, ?2) = 1)").bind(`app-submit:${sub.applicationId}:`, `admin-new-app:${sub.applicationId}:`).first<{ n: number }>())!.n
    expect(await waiting()).toBeGreaterThanOrEqual(2)
    expect((await ownerPost(`/gerai/applications/${sub.applicationId}/reject`, await adminSession(), { reason: "Alamat belum jelas" })).status).toBe(200)
    expect(await waiting()).toBe(0)
    // The decision email itself is untouched (queued, or already sent by the route).
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE state <> 'expired' AND instr(id, ?) = 1").bind(`app-decision:${sub.applicationId}:`).first<{ n: number }>())!.n).toBe(1)
  })

  it("a gerai stopped by Mengantar's daily quota waits for 00.00 WIB, then is tried again that day", async () => {
    const u = await appUser("kuota@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("kuotasatu", "timeout.kuota@contoh.test"))
    const { tenantId } = ((await r.json()) as { data: { tenantId: string } }).data
    const wibMidnight = (ms: number) => Math.floor((ms + 7 * 3600_000) / 86_400_000) * 86_400_000 - 7 * 3600_000
    const today = wibMidnight(Date.now()) + 86_400_000 // a WIB day that has not started: nothing else has touched it
    const row = () => env.DB.prepare("SELECT last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first<{ last_error_code: string | null }>()
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'registration_pending', last_error_code = 'DAILY_REGISTRATION_LIMIT', updated_at = ? WHERE tenant_id = ?").bind(today + 3600_000, tenantId).run()
    // Later the same WIB day: not looked at.
    await retryStuckOnboarding(env, today + 5 * 3600_000)
    expect(await row()).toEqual({ last_error_code: "DAILY_REGISTRATION_LIMIT" })
    // After midnight its attempts for the window are spent: it moves on without keeping yesterday's code …
    await env.DB.prepare("INSERT INTO auth_throttle (key, count, window_started_at) VALUES (?1, 6, ?2) ON CONFLICT(key) DO UPDATE SET count = 6, window_started_at = ?2").bind(`onboarding-cron:${tenantId}`, today + 86_400_000).run()
    await retryStuckOnboarding(env, today + 86_400_000 + 5 * 60_000)
    expect(await row()).toEqual({ last_error_code: null })
    // … so it is eligible again the same day once its window reopens.
    const eligible = await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_onboarding WHERE tenant_id = ?1 AND onboarding_state = 'registration_pending' AND last_error_code IS NULL").bind(tenantId).first<{ n: number }>()
    expect(eligible?.n).toBe(1)
  })

  it("the owner's own key is refused while a request may have reached Mengantar; two accounts sending one slug at once get one gerai", async () => {
    const u = await appUser("belumpasti@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("belumpasti", "timeout.belumpasti@contoh.test"))
    const { tenantId } = ((await r.json()) as { data: { tenantId: string } }).data
    // The tenant object holds an unknown outcome (the route's own early check is passed by going to the service).
    await vaultFor(env, tenantId).recordOnboarding(tenantId, { environment: "sandbox", state: "registration_unknown", externalUserId: tenantId })
    await expect(connectByok(env, tenantId, "kunci-sendiri-12345", Date.now())).rejects.toMatchObject({ code: "BYOK_NOT_AVAILABLE" })
    expect(await vaultFor(env, tenantId).connectionView(tenantId)).toMatchObject({ ok: true, value: { onboardingState: "registration_unknown", hasKey: false } })

    const [a, b] = [await appUser("slugsatu@contoh.test"), await appUser("slugdua@contoh.test")]
    const res = await Promise.all([
      appPost("/onboarding/application", a.cookie, application("slugkembar", "slugsatu@contoh.test")),
      appPost("/onboarding/application", b.cookie, application("slugkembar", "slugdua@contoh.test")),
    ])
    expect(res.map((x) => x.status).sort()).toEqual([201, 409])
    const lost = res.find((x) => x.status === 409)!
    expect(((await lost.json()) as { error: { code: string } }).error.code).toBe("SLUG_TAKEN")
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE slug = 'slugkembar'").first()).toEqual({ n: 1 })
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_applications WHERE applicant_user_id IN (?, ?)").bind(a.id, b.id).first()).toEqual({ n: 1 })
  })

  it("the cron moves every gerai it looked at to the back, so three that keep failing do not hold a fourth", async () => {
    const u = await appUser("giliran@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("giliran", "timeout.giliran@contoh.test"))
    const { tenantId } = ((await r.json()) as { data: { tenantId: string } }).data
    // Three older gerai with nothing to retry (no approved application to read).
    for (let i = 0; i < 3; i++) {
      const id = `t-gagal-${i}`
      await env.DB.batch([
        env.DB.prepare("INSERT INTO tenants (id, slug, name, status, owner_user_id, created_at, updated_at) VALUES (?1, ?1, 'Gagal', 'active', ?2, 1, 1)").bind(id, u.id),
        env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, external_user_id, last_error_code, updated_at) VALUES (?1, 'sandbox', 'registration_unknown', ?1, 'timeout', 1)").bind(id),
      ])
    }
    await env.DB.prepare("UPDATE tenant_applications SET seller_email = 'giliran.pulih@contoh.test' WHERE tenant_id = ?").bind(tenantId).run()
    const at = Date.now() + 11 * 60_000
    await retryStuckOnboarding(env, at)
    await retryStuckOnboarding(env, at + 5 * 60_000)
    expect(await env.DB.prepare("SELECT onboarding_state FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first()).toEqual({ onboarding_state: "connected" })
  })

  it("the admin notice names an active gerai and links to Detail Gerai, not to a review", () => {
    const m = renderTemplate("admin_new_application", { outletName: "Berkah Jaya Cell", slug: "berkahjaya", areaLabel: "Dago, Coblong, Kota Bandung", link: "https://owner.geraiexpress.com/gerai/berkahjaya", active: true }, { legalName: null, supportEmail: null })
    expect(m.subject).toBe("Gerai baru aktif: Berkah Jaya Cell")
    expect(m.text).toContain("langsung aktif")
    expect(m.text).not.toMatch(/tinjau/i)
    expect(m.html).toContain("Buka Detail Gerai")
  })

  it("an existing Mengantar account still activates the gerai and asks for the owner's key", async () => {
    const u = await appUser("punyaotomatis@contoh.test")
    const r = await appPost("/onboarding/application", u.cookie, application("punyaotomatis", "sudahada@contoh.test"))
    expect(await r.json()).toMatchObject({ data: { state: "approved" } })
    expect(await (await exports.default.fetch(`${APP}/api/app/onboarding/status`, { headers: { cookie: u.cookie } })).json()).toMatchObject({ data: { application: { state: "approved", tenant_status: "active", onboarding_state: "existing_account_required" } } })
  })
})

describe("approve → seller → key stored → connected (PR-02, PR-03)", () => {
  it("activates the mini-site, stores the key encrypted, enqueues exactly one email, audits", async () => {
    const { tenantId, applicationId } = await submit("berkahjaya", "pemilik.berkah@contoh.test")
    // Before approval the mini-site is unknown (pending) → neutral 404.
    expect((await exports.default.fetch("http://berkahjaya.geraimitra.localhost:8787/")).status).toBe(404)
    const admin = await adminSession()
    expect((await ownerPost(`/gerai/applications/${applicationId}/approve`, admin, {})).status).toBe(422) // reason required
    const r = await ownerPost(`/gerai/applications/${applicationId}/approve`, admin, { reason: "data lengkap dan valid" })
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ data: { slug: "berkahjaya", provisioning: { state: "connected" } } })
    hostCache.clear()
    expect((await exports.default.fetch("http://berkahjaya.geraimitra.localhost:8787/")).status).toBe(200)
    // Key inside the tenant object only, encrypted.
    await runInDurableObject(vaultFor(env, tenantId), (_i, s) => {
      const row = s.storage.sql.exec<{ encrypted_api_key: string; onboarding_state: string; key_version: number }>("SELECT encrypted_api_key, onboarding_state, key_version FROM mengantar_connections").one()
      expect(row.onboarding_state).toBe("connected")
      expect(row.encrypted_api_key).toMatch(/^v1\./)
      expect(row.encrypted_api_key).not.toContain("MOCK-")
      expect(row.key_version).toBe(1)
    })
    const view = await (await ownerGet("/gerai/berkahjaya", admin)).json()
    expect(JSON.stringify(view)).not.toMatch(/MOCK-|encrypted_api_key/)
    expect(view).toMatchObject({ data: { connection: { onboardingState: "connected", hasKey: true } } })
    // Exactly one application_status email; a second approve changes nothing.
    expect((await statusEmails(tenantId))!.n).toBe(1)
    expect((await ownerPost(`/gerai/applications/${applicationId}/approve`, admin, { reason: "klik ganda" })).status).toBe(409)
    expect((await statusEmails(tenantId))!.n).toBe(1)
    const audits = await env.DB.prepare("SELECT action FROM audit_logs WHERE tenant_id = ? AND action LIKE 'tenant.%'").bind(tenantId).all()
    expect(audits.results).toEqual([{ action: "tenant.approve" }])
    // A mailer retry never repeats the transition.
    await dispatchDue(env, Date.now())
    await dispatchDue(env, Date.now() + 60_000)
    expect((await env.DB.prepare("SELECT state FROM tenant_applications WHERE id = ?").bind(applicationId).first())).toEqual({ state: "approved" })
  })

  it("reject enqueues exactly one email with the reason; the owner can re-submit", async () => {
    const { tenantId, applicationId, user } = await submit("ditolak", "ditolak@contoh.test")
    const admin = await adminSession()
    expect((await ownerPost(`/gerai/applications/${applicationId}/reject`, admin, { reason: "Foto titik jemput belum jelas" })).status).toBe(200)
    expect((await ownerPost(`/gerai/applications/${applicationId}/reject`, admin, { reason: "Foto titik jemput belum jelas" })).status).toBe(409)
    expect((await statusEmails(tenantId))!.n).toBe(1)
    expect(await (await exports.default.fetch(`${APP}/api/app/onboarding/status`, { headers: { cookie: user.cookie } })).json()).toMatchObject({
      data: { application: { state: "rejected", decision_reason: "Foto titik jemput belum jelas", contact_whatsapp: "081234567890", seller_email: "ditolak@contoh.test" } },
    })
    // DEC-264: a re-submission after a rejection goes back to the queue, never straight to active.
    const again = await appPost("/onboarding/application", user.cookie, application("ditolak", "ditolak@contoh.test"))
    expect(again.status).toBe(201)
    expect(await again.json()).toMatchObject({ data: { state: "submitted" } })
    expect(await env.DB.prepare("SELECT a.state, t.status FROM tenant_applications a JOIN tenants t ON t.id = a.tenant_id WHERE a.id = ?").bind(applicationId).first()).toEqual({ state: "submitted", status: "pending_review" })
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'admin_new_application' AND instr(id, ?) = 1").bind(`admin-new-app:${applicationId}:`).first<{ n: number }>())!.n).toBeGreaterThanOrEqual(1)
  })

  it("registration timeout → registration_unknown → read-back finds nothing → pending; retry connects with the same externalUserId", async () => {
    const { tenantId, applicationId } = await submit("timeoutcell", "timeout.owner@contoh.test")
    const admin = await adminSession()
    const r = await ownerPost(`/gerai/applications/${applicationId}/approve`, admin, { reason: "uji timeout" })
    expect(await r.json()).toMatchObject({ data: { provisioning: { state: "registration_pending", code: "NOT_FOUND_ON_READBACK" } } })
    // The seller email is fixed; switch it so the mock no longer times out, then retry.
    await env.DB.prepare("UPDATE tenant_applications SET seller_email = 'pulih.owner@contoh.test' WHERE id = ?").bind(applicationId).run()
    const retry = await ownerPost("/gerai/timeoutcell/onboarding/retry", admin, { reason: "ulangi pendaftaran" })
    expect(await retry.json()).toMatchObject({ data: { state: "connected" } })
    expect(await env.DB.prepare("SELECT reason FROM audit_logs WHERE action = 'tenant.onboarding_retry' AND tenant_id = ?").bind(tenantId).all()).toMatchObject({ results: [{ reason: "ulangi pendaftaran" }] })
    expect((await vaultFor(env, tenantId).connectionView(tenantId))).toMatchObject({ ok: true, value: { onboardingState: "connected", hasKey: true } })
  })

  it("409 EMAIL_ALREADY_REGISTERED → existing_account_required → BYOK auto-syncs actual Mengantar discounts as sesuai", async () => {
    const { tenantId, applicationId, user } = await submit("punyaakun", "sudahada@contoh.test")
    const admin = await adminSession()
    expect(await (await ownerPost(`/gerai/applications/${applicationId}/approve`, admin, { reason: "email sudah terdaftar" })).json()).toMatchObject({ data: { provisioning: { state: "existing_account_required" } } })
    // Existing Mengantar BYOK account has varied high discounts (synthetic fixture).
    mockDiscountBps.set("JNE", 3000)
    mockDiscountBps.set("JT", 3500)
    mockDiscountBps.set("pos", 1500)
    mockDiscountBps.set("JNECargo", 1500)
    // The owner's session belongs to the tenant now (submitted). Paste own key.
    expect((await appPost("/onboarding/byok", user.cookie, { apiKey: "bad key" })).status).toBe(422)
    const ok = await appPost("/onboarding/byok", user.cookie, { apiKey: "BYOK-KEY-12345678" })
    expect(await ok.json()).toMatchObject({ data: { state: "byok_connected" } })
    await runInDurableObject(vaultFor(env, tenantId), (_i, s) => {
      const row = s.storage.sql.exec<{ encrypted_api_key: string; seller_id: string | null }>("SELECT encrypted_api_key, seller_id FROM mengantar_connections").one()
      expect(row.encrypted_api_key).not.toContain("BYOK-KEY")
      expect(row.seller_id).toBeNull()
      const outlet = s.storage.sql.exec<{ whatsapp: string | null }>("SELECT whatsapp FROM tenant_outlets WHERE is_default = 1").one()
      expect(outlet.whatsapp).toBe("081234567890")
    })
    // DEC-258: BYOK automatically adopts live Mengantar discounts as `sesuai` with a system audit row.
    const byokRules = (
      await env.DB.prepare("SELECT service_code, assigned_bps, observed_bps, verification_state FROM tenant_discount_rules WHERE tenant_id = ?")
        .bind(tenantId)
        .all<{ service_code: string; assigned_bps: number; observed_bps: number | null; verification_state: string }>()
    ).results
    const bySvc = new Map(byokRules.map((r) => [r.service_code, r]))
    expect(bySvc.get("JNE")).toMatchObject({ assigned_bps: 3000, observed_bps: 3000, verification_state: "sesuai" })
    expect(bySvc.get("JT")).toMatchObject({ assigned_bps: 3500, observed_bps: 3500, verification_state: "sesuai" })
    expect(bySvc.get("pos")).toMatchObject({ assigned_bps: 1500, observed_bps: 1500, verification_state: "sesuai" })
    expect(bySvc.get("JNECargo")).toMatchObject({ assigned_bps: 1500, observed_bps: 1500, verification_state: "sesuai" })
    const syncAudit = await env.DB.prepare("SELECT actor_type, actor_id, action FROM audit_logs WHERE tenant_id = ? AND action = 'pricing.sync_from_mengantar'").bind(tenantId).first()
    expect(syncAudit).toEqual({ actor_type: "system", actor_id: "system", action: "pricing.sync_from_mengantar" })
    // Rapid repeated BYOK updates are rate-limited on the auto-sync fan-out (max 3/min) so audit_logs cannot be flooded.
    // TASK-740: each replaced key is one Mengantar already refuses, so no emailed code is needed.
    let prev = "BYOK-KEY-12345678"
    for (let i = 0; i < 4; i++) {
      mockRejectedKeys.add(prev)
      prev = `BYOK-KEY-REPEAT0${i}`
      expect((await appPost("/onboarding/byok", user.cookie, { apiKey: prev })).status).toBe(200)
    }
    const syncCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE tenant_id = ? AND action = 'pricing.sync_from_mengantar'").bind(tenantId).first<{ n: number }>()
    expect(syncCount!.n).toBe(3)
  })

  it("reconcileRegistration read-back recovery runs immediate discount verification when connecting a seller", async () => {
    const { reconcileRegistration } = await import("../../src/onboarding/service")
    const { tenantId, applicationId } = await submit("reconcilediskon", "timeout.reconcile@contoh.test")
    const admin = await adminSession()
    // Timeout during initial approve leaves seller uncreated; seed Mengantar partner seller externally as if created
    // before timeout, then recover via reconcileRegistration.
    await ownerPost(`/gerai/applications/${applicationId}/approve`, admin, { reason: "uji reconcile diskon" })
    const { resolvePartnerClient } = await import("../../src/mengantar/factory")
    const reg = await (await resolvePartnerClient(env)).register({ name: "Reconcile Diskon", email: "reconcile.ok@contoh.test", phone: "081234567890", externalUserId: tenantId })
    expect(reg.kind).toBe("ok")
    mockDiscountBps.set("JNE", 2500)
    mockDiscountBps.set("pos", 1000)
    mockDiscountBps.set("JNECargo", 1500)
    const r = await reconcileRegistration(env, tenantId, Date.now())
    expect(r).toEqual({ state: "connected" })
    const jne = await env.DB.prepare("SELECT assigned_bps, observed_bps, verification_state FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = 'JNE'").bind(tenantId).first()
    const cargo = await env.DB.prepare("SELECT assigned_bps, observed_bps, verification_state FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = 'JNECargo'").bind(tenantId).first()
    expect(jne).toEqual({ assigned_bps: 2500, observed_bps: 2500, verification_state: "sesuai" })
    expect(cargo).toEqual({ assigned_bps: 1500, observed_bps: 1500, verification_state: "sesuai" })
  })

  it("BYOK connection still succeeds cleanly when Mengantar estimate probe transiently fails", async () => {
    const { tenantId, applicationId, user } = await submit("byokfault", "sudahada@contoh.test")
    const admin = await adminSession()
    expect((await ownerPost(`/gerai/applications/${applicationId}/approve`, admin, { reason: "uji fault byok" })).status).toBe(200)
    mockFaults.publicIpNotAllowed = true
    const ok = await appPost("/onboarding/byok", user.cookie, { apiKey: "BYOK-KEY-FAULT99" })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ data: { state: "byok_connected" } })
    expect((await env.DB.prepare("SELECT onboarding_state FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first<{ onboarding_state: string }>())?.onboarding_state).toBe("byok_connected")
  })
})

describe("registration read-back safety (final Carbon pass, M2A #5)", () => {
  it("read-back never adopts another tenant's seller even if the list filter is ignored", async () => {
    const { reconcileRegistration } = await import("../../src/onboarding/service")
    const { mockFaults } = await import("../../src/mengantar/mock")
    // Another gerai is a real seller already.
    await submit("lainsatu", "lain1@contoh.test").then(async ({ applicationId }) => ownerPost(`/gerai/applications/${applicationId}/approve`, await adminSession(), { reason: "gerai lain" }))
    const { tenantId } = await submit("bacaaman", "bacaaman@contoh.test")
    await vaultFor(env, tenantId).migrate(tenantId)
    mockFaults.listIgnoresFilter = true
    const r = await reconcileRegistration(env, tenantId, Date.now())
    expect(r).toMatchObject({ state: "registration_pending", code: "NOT_FOUND_ON_READBACK" })
    const conn = await vaultFor(env, tenantId).connectionView(tenantId)
    expect(conn).toMatchObject({ ok: true, value: { hasKey: false } })
  })

  it("a seller on a later page of an unfiltered list is adopted, never taken for not created and registered again", async () => {
    const { reconcileRegistration } = await import("../../src/onboarding/service")
    const { PartnerClient } = await import("@gx/mengantar-sdk")
    const { resolvePartnerClient } = await import("../../src/mengantar/factory")
    const { tenantId } = await submit("bacalanjut", "bacalanjut@contoh.test")
    await vaultFor(env, tenantId).migrate(tenantId)
    await vaultFor(env, tenantId).recordOnboarding(tenantId, { environment: "sandbox", state: "registration_unknown", externalUserId: tenantId })
    const reg = await (await resolvePartnerClient(env)).register({ name: "Baca", email: "bacalanjut@contoh.test", phone: "081200000000", externalUserId: tenantId })
    if (reg.kind !== "ok") throw new Error("mock register failed")
    const all = [...Array.from({ length: 60 }, (_, i) => ({ sellerId: `S-${i}`, externalUserId: `lain-${i}`, active: true })), { sellerId: reg.data.sellerId, externalUserId: tenantId, active: true }]
    const spy = vi.spyOn(PartnerClient.prototype, "list").mockImplementation(async (f = {}) => ({ kind: "ok", status: 200, data: { sellers: all.slice(((f.page ?? 1) - 1) * 50, (f.page ?? 1) * 50), total: all.length } }) as never)
    try {
      expect(await reconcileRegistration(env, tenantId, Date.now())).toEqual({ state: "connected" })
    } finally {
      spy.mockRestore()
    }
  })
})

describe("BYOK vs Partner connection (Sol delta A-3)", () => {
  it("the object itself refuses a BYOK key over a Partner-connected seller (race-safe, at commit time)", async () => {
    const { tenantId, applicationId } = await submit("balapan", "balapan@contoh.test")
    await ownerPost(`/gerai/applications/${applicationId}/approve`, await adminSession(), { reason: "lolos" })
    const before = await vaultFor(env, tenantId).connectionView(tenantId)
    expect(before).toMatchObject({ ok: true, value: { onboardingState: "connected" } })
    const r = await vaultFor(env, tenantId).recordOnboarding(tenantId, { environment: "sandbox", state: "byok_connected", apiKey: "BYOK-KEY-LAMBAT-99", sellerId: null, externalUserId: null })
    expect(r).toEqual({ ok: false, refused: "ALREADY_CONNECTED" })
    expect(await vaultFor(env, tenantId).connectionView(tenantId)).toEqual(before)
  })
})

const versionOf = async (applicationId: string) => (await env.DB.prepare("SELECT submitted_at AS v FROM tenant_applications WHERE id = ?").bind(applicationId).first<{ v: number }>())!.v

describe("decision races (Sol delta A-5)", () => {
  it("a decision applies to the version that was reviewed: a re-submission in between is neither approved nor rejected", async () => {
    const { approveApplication, rejectApplication, submitApplication } = await import("../../src/onboarding/service")
    const u = await appUser("versi@contoh.test")
    const first = await submitApplication(env, u.id, application("versisatu", "versi@contoh.test"), Date.now())
    const admin = await adminSession()
    // No version, or a stale one, decides nothing.
    expect(((await (await ownerPost(`/gerai/applications/${first.applicationId}/approve`, admin, { reason: "tanpa versi", submittedAt: undefined })).json()) as { error: { code: string } }).error.code).toBe("APPLICATION_CHANGED")
    expect((await ownerPost(`/gerai/applications/${first.applicationId}/reject`, admin, { reason: "Alamat belum jelas" })).status).toBe(200)
    const second = await submitApplication(env, u.id, application("versisatu", "versi@contoh.test"), Date.now())
    expect(second.submittedAt).toBeGreaterThan(first.submittedAt)
    const stale = { applicationId: first.applicationId, version: first.submittedAt, reason: "keputusan lama", origin: "http://owner.geraiexpress.localhost:8787", now: Date.now() }
    await expect(approveApplication(env, { ...stale, actorId: null })).rejects.toMatchObject({ code: "APPLICATION_CHANGED" })
    await expect(rejectApplication(env, { ...stale, actorId: "sa-lama" })).rejects.toMatchObject({ code: "APPLICATION_CHANGED" })
    expect(((await (await ownerPost(`/gerai/applications/${first.applicationId}/approve`, admin, { reason: "versi lama", submittedAt: first.submittedAt })).json()) as { error: { code: string } }).error.code).toBe("APPLICATION_CHANGED")
    expect(await env.DB.prepare("SELECT state FROM tenant_applications WHERE id = ?").bind(first.applicationId).first()).toEqual({ state: "submitted" })
  })

  it("two rejections by the same admin in the same millisecond: one audit row, one email, one tenant update", async () => {
    const { rejectApplication } = await import("../../src/onboarding/service")
    const { tenantId, applicationId } = await submit("kembar", "kembar@contoh.test")
    const now = Date.now()
    const input = { applicationId, version: await versionOf(applicationId), actorId: "sa-race", reason: "data belum lengkap", origin: "http://owner.geraiexpress.localhost:8787", now }
    const results = await Promise.allSettled([rejectApplication(env, input), rejectApplication(env, input)])
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    const audits = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE tenant_id = ? AND action = 'tenant.reject'").bind(tenantId).first<{ n: number }>()
    expect(audits?.n).toBe(1)
    const mails = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'application_status' AND substr(id, 1, ?) = ?").bind(`app-decision:${applicationId}:`.length, `app-decision:${applicationId}:`).first<{ n: number }>()
    expect(mails?.n).toBe(1)
  })

  it("two approvals in the same millisecond bump the routing version once", async () => {
    const { approveApplication } = await import("../../src/onboarding/service")
    const { tenantId, applicationId } = await submit("kembardua", "kembardua@contoh.test")
    const v0 = (await env.DB.prepare("SELECT routing_version AS v FROM tenants WHERE id = ?").bind(tenantId).first<{ v: number }>())!.v
    const input = { applicationId, version: await versionOf(applicationId), actorId: "sa-race", reason: "lolos", origin: "http://owner.geraiexpress.localhost:8787", now: Date.now() }
    await Promise.allSettled([approveApplication(env, input), approveApplication(env, input)])
    expect((await env.DB.prepare("SELECT routing_version AS v FROM tenants WHERE id = ?").bind(tenantId).first<{ v: number }>())!.v).toBe(v0 + 1)
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE tenant_id = ? AND action = 'tenant.approve'").bind(tenantId).first<{ n: number }>())!.n).toBe(1)
  })
})

describe("suspend / unsuspend and masking controls", () => {
  it("suspend → 403 on the mini-site (within the cache window), audited; masking kill-switch + quota with TOTP + reason", async () => {
    const { tenantId, applicationId } = await submit("bekugerai", "beku@contoh.test")
    const admin = await adminSession()
    await ownerPost(`/gerai/applications/${applicationId}/approve`, admin, { reason: "data lengkap" })
    hostCache.clear()
    expect((await exports.default.fetch("http://bekugerai.geraimitra.localhost:8787/")).status).toBe(200)
    expect((await ownerPost("/gerai/bekugerai/status", admin, { status: "suspended", reason: "laporan penipuan" })).status).toBe(200)
    expect((await exports.default.fetch("http://bekugerai.geraimitra.localhost:8787/")).status).toBe(403)
    expect((await ownerPost("/gerai/bekugerai/status", admin, { status: "active", reason: "sudah diverifikasi" })).status).toBe(200)
    expect((await exports.default.fetch("http://bekugerai.geraimitra.localhost:8787/")).status).toBe(200)
    const m = await ownerPost("/gerai/bekugerai/masking", admin, { enabled: true, dailyQuota: 50, reason: "gerai terpercaya" })
    expect(await m.json()).toMatchObject({ data: { maskingEnabled: true, dailyQuota: 50 } })
    expect((await ownerPost("/gerai/bekugerai/masking", admin, { enabled: true, dailyQuota: null, reason: "tanpa batas" })).status).toBe(200)
    const actions = (await env.DB.prepare("SELECT action FROM audit_logs WHERE tenant_id = ? ORDER BY at, rowid").bind(tenantId).all<{ action: string }>()).results.map((a) => a.action)
    expect(actions).toEqual(["tenant.approve", "tenant.suspend", "tenant.unsuspend", "tenant.masking", "tenant.masking"])
  })

  it("approval seeds masking_daily_quota 20 and the console lists applications and the directory", async () => {
    const admin = await adminSession()
    const list = await (await ownerGet("/gerai/applications?state=all", admin)).json()
    expect((list as { data: { items: unknown[] } }).data.items.length).toBeGreaterThan(0)
    const t = await env.DB.prepare("SELECT masking_daily_quota FROM tenants WHERE slug = 'berkahjaya'").first()
    expect(t).toEqual({ masking_daily_quota: 20 })
    expect((await ownerGet("/gerai?q=berkah", admin)).status).toBe(200)
  })
})
