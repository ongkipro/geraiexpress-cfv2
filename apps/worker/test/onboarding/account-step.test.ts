// `Aktifkan akun Mengantar` (TASK-873, DEC-383): what the owner still has to do at Mengantar, read from Mengantar itself.
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { resolvePartnerClient } from "../../src/mengantar/factory"
import { mockFaults, mockSellerVerification, resetMock } from "../../src/mengantar/mock"
import { addCashier } from "../tickets/helpers"
import { appGet } from "../webhooks/helpers"
import { appPost, appUser } from "./helpers"
import "../../src/index"

beforeEach(() => resetMock())

type Step = { email: string | null; password: boolean; kyc: string | null; shipped: boolean } | null
const hint = async (cookie: string) => ((await (await appGet("/workspace", cookie)).json()) as { data: { hints: { mengantarAccount?: Step } } }).data.hints.mengantarAccount
const check = async (cookie: string) => {
  const r = await appPost("/settings/mengantar/account-check", cookie, {})
  return { status: r.status, data: ((await r.json()) as { data: { read: boolean; account: Step } }).data }
}

/** A Partner-registered gerai as approval leaves it: connected, Mengantar not asked yet. */
async function partnerGerai(slug: string) {
  const u = await appUser(`${slug}@contoh.test`)
  const { data } = (await (await appPost("/dev/seed-tenant", u.cookie, { slug, connect: true })).json()) as { data: { tenantId: string } }
  const list = await (await resolvePartnerClient(env)).list({ externalUserId: data.tenantId, size: 200 })
  const sellerId = list.kind === "ok" ? list.data.sellers[0]!.sellerId : ""
  await env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', ?2, ?1, 1)").bind(data.tenantId, sellerId).run()
  return { cookie: u.cookie, tenantId: data.tenantId }
}

describe("Aktifkan akun Mengantar", () => {
  it("asks until Mengantar reports a password and a sent verification; approval is not waited for", async () => {
    const g = await partnerGerai("aktifsatu")
    expect(await hint(g.cookie)).toMatchObject({ password: false, kyc: null, shipped: false })
    // A tick alone changes nothing: Mengantar is asked.
    expect(await check(g.cookie)).toMatchObject({ status: 200, data: { read: true, account: { password: false, kyc: "unverified" } } })
    mockSellerVerification.set(g.tenantId, { kycStatus: "unverified", emailVerified: true, phoneVerified: true })
    expect((await check(g.cookie)).data).toMatchObject({ read: true, account: { password: true, kyc: "unverified" } })
    mockSellerVerification.set(g.tenantId, { kycStatus: "rejected", emailVerified: true, phoneVerified: true })
    expect((await check(g.cookie)).data.account).toMatchObject({ kyc: "rejected" })
    mockSellerVerification.set(g.tenantId, { kycStatus: "pending", emailVerified: true, phoneVerified: true })
    expect((await check(g.cookie)).data).toEqual({ read: true, account: null })
    expect(await hint(g.cookie)).toBeNull()
  })

  it("says when Mengantar did not answer, keeps what was known, and limits the asking", async () => {
    const g = await partnerGerai("aktifdua")
    mockFaults.list = "timeout"
    expect(await check(g.cookie)).toMatchObject({ status: 200, data: { read: false, account: { password: false } } })
    for (let i = 0; i < 5; i++) expect((await check(g.cookie)).status).toBe(200)
    expect((await check(g.cookie)).status).toBe(429)
  })

  it("marks a gerai that already ships, and never shows for a Kasir, an own key or a stopped account", async () => {
    const g = await partnerGerai("aktiftiga")
    await env.DB.prepare("INSERT INTO tenant_daily_stats (tenant_id, day, shipments, cod_shipments, counter_paid_idr, cancelled, version, updated_at) VALUES (?, '2026-12-30', 2, 0, 0, 0, 1, 1)").bind(g.tenantId).run()
    expect(await hint(g.cookie)).toMatchObject({ shipped: true })
    const kasir = await addCashier(g as never, "aktiftiga-kasir@contoh.test")
    const cookie = typeof kasir === "string" ? kasir : (kasir as { cookie: string }).cookie
    expect((await hint(cookie)) ?? null).toBeNull()
    expect((await appPost("/settings/mengantar/account-check", cookie, {})).status).toBe(403)
    await env.DB.prepare("UPDATE tenant_onboarding SET seller_active = 0 WHERE tenant_id = ?").bind(g.tenantId).run()
    expect(await hint(g.cookie)).toBeNull()
    await env.DB.prepare("UPDATE tenant_onboarding SET seller_active = 1, onboarding_state = 'byok_connected' WHERE tenant_id = ?").bind(g.tenantId).run()
    expect(await hint(g.cookie)).toBeNull()
  })
})
