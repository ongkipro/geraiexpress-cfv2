// A seller phone or email Mengantar refused after activation: the owner corrects it with their password; the same
// tenant registers again with the same externalUserId; a connected gerai is never touched.
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { mockFaults, resetMock } from "../../src/mengantar/mock"
import { appGet } from "../webhooks/helpers"
import { appPost, appUser, application } from "./helpers"

beforeEach(() => {
  resetMock()
  delete mockFaults.registerRefused
})

const PW = "pemilik-kuat-1"
const PATH = "/settings/mengantar/registration"
const errCode = async (r: Response) => [r.status, ((await r.json()) as { error: { code: string } }).error.code]
const data = async (r: Response) => ((await r.json()) as { data: Record<string, unknown> }).data
const stored = (tenantId: string) => env.DB.prepare("SELECT seller_email, json_extract(outlet_json, '$.picPhone') AS phone, consent_mengantar_at AS consent FROM tenant_applications WHERE tenant_id = ?").bind(tenantId).first<{ seller_email: string; phone: string; consent: number }>()
const audits = async (tenantId: string) => (await env.DB.prepare("SELECT actor_type, actor_id, metadata_json FROM audit_logs WHERE tenant_id = ? AND action = 'tenant.registration_correct'").bind(tenantId).all<{ actor_type: string; actor_id: string; metadata_json: string }>()).results

async function refusedGerai(slug: string, code: "PHONE_NOT_ALLOWED" | "INVALID_EMAIL") {
  const u = await appUser(`${slug}@contoh.test`)
  mockFaults.registerRefused = code
  const r = await appPost("/onboarding/application", u.cookie, application(slug, `${slug}.m@contoh.test`))
  expect(r.status).toBe(201)
  const { tenantId } = (await data(r)) as { tenantId: string }
  return { u, tenantId, email: `${slug}.m@contoh.test` }
}

describe("owner corrects refused seller data", () => {
  it("phone: needs the password and another number; then connects, keeps the consent and audits without the values", async () => {
    const g = await refusedGerai("perbaikihp", "PHONE_NOT_ALLOWED")
    expect(await data(await appGet("/settings/mengantar", g.u.cookie))).toMatchObject({ onboardingState: "registration_pending", correction: { field: "phone", phone: "081234567890" } })
    expect(await data(await appGet("/workspace", g.u.cookie))).toMatchObject({ hints: { mengantarSetup: "correct" } })
    expect(((await data(await appGet("/onboarding/status", g.u.cookie))) as { application: unknown }).application).toMatchObject({ needs_correction: true, auto_retry: false })
    const before = await stored(g.tenantId)
    const b = { sellerEmail: g.email, picPhone: "0812-0000-1111", password: PW }
    expect(await errCode(await appPost(PATH, g.u.cookie, { ...b, password: "salah-sekali-1" }))).toEqual([400, "WRONG_PASSWORD"])
    // The same number in another notation is still the refused number.
    expect(await errCode(await appPost(PATH, g.u.cookie, { ...b, picPhone: "+62 812-3456-7890" }))).toEqual([422, "UNCHANGED"])
    expect(await errCode(await appPost(PATH, g.u.cookie, { ...b, picPhone: "12345" }))).toEqual([422, "INVALID_PHONE"])
    expect(await stored(g.tenantId)).toEqual(before)
    expect(await audits(g.tenantId)).toEqual([])
    delete mockFaults.registerRefused
    const ok = await appPost(PATH, g.u.cookie, b)
    expect(ok.status).toBe(200)
    expect(await data(ok)).toMatchObject({ state: "connected", settings: { onboardingState: "connected", correction: null } })
    expect(await stored(g.tenantId)).toEqual({ ...before, phone: "081200001111" })
    const rows = await audits(g.tenantId)
    expect(rows).toEqual([{ actor_type: "user", actor_id: g.u.id, metadata_json: JSON.stringify({ refused: "PHONE_NOT_ALLOWED", emailChanged: false, phoneChanged: true }) }])
    // Connected now: a second correction changes nothing.
    expect(await errCode(await appPost(PATH, g.u.cookie, { ...b, picPhone: "081200002222" }))).toEqual([409, "CORRECTION_NOT_AVAILABLE"])
    expect(await stored(g.tenantId)).toMatchObject({ phone: "081200001111" })
  })

  it("email: a new address needs a new consent; an address that already has an account leads to the own API key", async () => {
    const g = await refusedGerai("perbaikiemail", "INVALID_EMAIL")
    await env.DB.prepare("UPDATE tenant_applications SET consent_mengantar_at = 1 WHERE tenant_id = ?").bind(g.tenantId).run()
    const b = { sellerEmail: "sudahada-baru@contoh.test", picPhone: "081234567890", password: PW }
    expect(await errCode(await appPost(PATH, g.u.cookie, { ...b, sellerEmail: g.email }))).toEqual([422, "UNCHANGED"])
    expect(await errCode(await appPost(PATH, g.u.cookie, b))).toEqual([422, "CONSENT_REQUIRED"])
    expect(await stored(g.tenantId)).toMatchObject({ seller_email: g.email, consent: 1 })
    delete mockFaults.registerRefused
    expect(await data(await appPost(PATH, g.u.cookie, { ...b, consentMengantar: true }))).toMatchObject({ state: "existing_account_required" })
    const after = await stored(g.tenantId)
    expect(after?.seller_email).toBe("sudahada-baru@contoh.test")
    expect(after!.consent).toBeGreaterThan(1)
  })

  it("mistakes in the form never use up the password attempts; wrong passwords still lock after five", async () => {
    const g = await refusedGerai("perbaikisalah", "PHONE_NOT_ALLOWED")
    const b = { sellerEmail: g.email, picPhone: "081200001111", password: PW }
    for (let i = 0; i < 6; i++) expect(await errCode(await appPost(PATH, g.u.cookie, { ...b, picPhone: "+62 812-3456-7890" }))).toEqual([422, "UNCHANGED"])
    expect(await errCode(await appPost(PATH, g.u.cookie, { ...b, picPhone: "12345" }))).toEqual([422, "INVALID_PHONE"])
    const before = await stored(g.tenantId)
    for (let i = 0; i < 5; i++) expect(await errCode(await appPost(PATH, g.u.cookie, { ...b, password: "salah-sekali-1" }))).toEqual([400, "WRONG_PASSWORD"])
    expect(await errCode(await appPost(PATH, g.u.cookie, b))).toEqual([429, "TOO_MANY_ATTEMPTS"])
    expect(await stored(g.tenantId)).toEqual(before)
    expect(await audits(g.tenantId)).toEqual([])
  })

  it("refused when D1 lags behind a connected tenant object, for other codes, while an attempt runs, and for a Kasir", async () => {
    const g = await refusedGerai("perbaikitolak", "PHONE_NOT_ALLOWED")
    const b = { sellerEmail: g.email, picPhone: "081200001111", password: PW }
    const before = await stored(g.tenantId)
    await env.DB.prepare("UPDATE tenant_members SET role = 'cashier' WHERE tenant_id = ?").bind(g.tenantId).run()
    expect((await appPost(PATH, g.u.cookie, b)).status).toBe(403)
    await env.DB.prepare("UPDATE tenant_members SET role = 'gerai_admin' WHERE tenant_id = ?").bind(g.tenantId).run()
    await env.DB.prepare("UPDATE tenant_onboarding SET last_error_code = 'NOT_FOUND_ON_READBACK' WHERE tenant_id = ?").bind(g.tenantId).run()
    expect(await errCode(await appPost(PATH, g.u.cookie, b))).toEqual([409, "CORRECTION_NOT_AVAILABLE"])
    await env.DB.prepare("UPDATE tenant_onboarding SET last_error_code = 'PHONE_NOT_ALLOWED' WHERE tenant_id = ?").bind(g.tenantId).run()
    const key = `onboarding-attempt:${g.tenantId}`
    await env.DB.prepare("INSERT INTO auth_throttle (key, count, window_started_at, locked_until) VALUES (?1, 0, 1, ?2) ON CONFLICT(key) DO UPDATE SET locked_until = ?2").bind(key, Date.now() + 200_000).run()
    expect(await errCode(await appPost(PATH, g.u.cookie, b))).toEqual([409, "ONBOARDING_BUSY"])
    await env.DB.prepare("UPDATE auth_throttle SET locked_until = NULL WHERE key = ?").bind(key).run()
    await vaultFor(env, g.tenantId).recordOnboarding(g.tenantId, { environment: "sandbox", state: "connected", externalUserId: g.tenantId, sellerId: "0123456789abcdef01234567", apiKey: "KUNCI-UJI-1234" })
    expect(await errCode(await appPost(PATH, g.u.cookie, b))).toEqual([409, "CORRECTION_NOT_AVAILABLE"])
    expect(await stored(g.tenantId)).toEqual(before)
    expect(await audits(g.tenantId)).toEqual([])
  })
})
