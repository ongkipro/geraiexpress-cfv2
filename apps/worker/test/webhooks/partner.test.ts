// TASK-742 / DEC-271: Mengantar partner webhook (one URL and secret for every Partner-registered seller) and the
// seller verification outcome from `sellers/list` (Partner docs 2.1.0 / 2.2.0).
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hmacSha256Hex } from "../../src/crypto"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { insertShipment, readShipment } from "../../src/do/gerai-vault/status"
import { quotaFor } from "../../src/do/partner-quota"
import { hostCache } from "../../src/host/lookup"
import { mockFaults, mockSeller, mockSellerVerification, resetMock } from "../../src/mengantar/mock"
import { handlePartnerWebhook } from "../../src/webhooks/partner"
import { refreshSellerVerification } from "../../src/onboarding/seller-status"
import { appGet, seedConnected } from "./helpers"

const URL_ = "http://hooks.geraiexpress.localhost:8787/webhooks/mengantar/partner"
const SECRET = "test-partner-webhook-secret"

async function post(body: Record<string, unknown>, opts: { secret?: string; ts?: number; headers?: Record<string, string> } = {}) {
  const raw = JSON.stringify(body)
  const ts = String(opts.ts ?? Date.now())
  const sig = await hmacSha256Hex(opts.secret ?? SECRET, `${ts}.${raw}`)
  return exports.default.fetch(URL_, { method: "POST", headers: { "content-type": "application/json", "x-timestamp": ts, "x-signature": sig, "x-environment": "sandbox", ...opts.headers }, body: raw })
}
const inbox = (vault: Awaited<ReturnType<typeof seedConnected>>["vault"]) =>
  runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ event_key: string; state: string }>("SELECT event_key, state FROM webhook_inbox").toArray())
const asByok = (vault: Awaited<ReturnType<typeof seedConnected>>["vault"]) =>
  runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = 'byok_connected', seller_id = NULL"))
const mirror = (tenantId: string, state = "connected") =>
  env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, updated_at) VALUES (?, 'sandbox', ?, 'seller-1', ?, ?)").bind(tenantId, state, tenantId, Date.now()).run()

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

describe("partner webhook", () => {
  it("routes a signed update to the gerai named by externalUserId and applies it", async () => {
    const t = await seedConnected("pw-ok")
    await mirror(t.tenantId)
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) =>
      s.storage.transactionSync(() => insertShipment(s.storage.sql, { tenantId: t.tenantId, slug: "p1p2p3p", courierCode: "JNE", orderCode: "ORD-p1", awb: "JNE7001", status: "ready_for_pickup" }, Date.now())),
    )
    const body = { cnote_no: "JNE7001", order_id: "ORD-p1", courier: "JNE", service_code: "REG", status_category: "ON DELIVERY", sellerId: "seller-1", externalUserId: t.tenantId }
    const r = await post(body)
    expect(r.status).toBe(200)
    expect(await r.text()).toBe("")
    // A retry with the same timestamp and body is one row.
    const ts = Date.now()
    await post(body, { ts })
    await post(body, { ts })
    const rows = await inbox(t.vault)
    expect(rows).toHaveLength(2)
    for (const row of rows) await t.vault.applyWebhook(t.tenantId, row.event_key)
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => readShipment(s.storage.sql, "p1p2p3p")!.status)).toBe("in_transit")
    const s = (await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: { webhookState: string; partnerWebhook: boolean } }
    expect(s.data).toMatchObject({ webhookState: "active", partnerWebhook: true })
  })

  it("refuses a wrong signature, a stale timestamp and a production delivery on a sandbox deployment's peer", async () => {
    const t = await seedConnected("pw-bad")
    const body = { cnote_no: "X", order_id: "Y", status_category: "DELIVERED", sellerId: "seller-1", externalUserId: t.tenantId }
    expect((await post(body, { secret: "salah-secret" })).status).toBe(401)
    expect((await post(body, { ts: Date.now() - 10 * 60_000 })).status).toBe(401)
    // A production Worker never accepts a sandbox delivery.
    const raw = JSON.stringify(body)
    const ts = String(Date.now())
    const signature = await hmacSha256Hex(SECRET, `${ts}.${raw}`)
    const req = () => new Request(URL_, { method: "POST", headers: { "x-timestamp": ts, "x-signature": signature, "x-environment": "sandbox" }, body: raw })
    expect((await handlePartnerWebhook(req(), { ...env, GX_ENV: "production" } as typeof env)).status).toBe(401)
    // Nor does a Worker whose environment has no known name: only `local` and `staging` are sandbox (TASK-834).
    expect((await handlePartnerWebhook(req(), { ...env, GX_ENV: "preview" } as unknown as typeof env)).status).toBe(401)
    expect(await inbox(t.vault)).toHaveLength(0)
  })

  it("never delivers into a gerai whose seller id does not match, nor into a BYOK gerai", async () => {
    const t = await seedConnected("pw-other")
    await mirror(t.tenantId)
    expect((await post({ cnote_no: "X", status_category: "DELIVERED", sellerId: "seller-lain", externalUserId: t.tenantId })).status).toBe(200)
    expect(await inbox(t.vault)).toHaveLength(0)
    await asByok(t.vault)
    expect((await post({ cnote_no: "X", status_category: "DELIVERED", sellerId: "seller-1", externalUserId: t.tenantId })).status).toBe(200)
    expect(await inbox(t.vault)).toHaveLength(0)
    // Unroutable, unknown gerai or a signed `null` body: acknowledged (a retry cannot help), nothing stored.
    expect((await post({ cnote_no: "X", status_category: "DELIVERED" })).status).toBe(200)
    const ts = String(Date.now())
    expect((await exports.default.fetch(URL_, { method: "POST", headers: { "x-timestamp": ts, "x-signature": await hmacSha256Hex(SECRET, `${ts}.null`), "x-environment": "sandbox" }, body: "null" })).status).toBe(200)
    expect((await post({ cnote_no: "X", status_category: "DELIVERED", sellerId: "seller-1", externalUserId: "tidak-ada-gerai" })).status).toBe(200)
  })

  it("acknowledges a signed test delivery without acting on it; 404 while no secret is configured", async () => {
    const t = await seedConnected("pw-test")
    const r = await post({ cnote_no: "TEST0000000000", order_id: "TEST-ORDER", status_category: "DELIVERED", sellerId: "seller-1", externalUserId: t.tenantId }, { headers: { "x-webhook-test": "true" } })
    expect(r.status).toBe(200)
    expect(await inbox(t.vault)).toHaveLength(0)
    const req = new Request(URL_, { method: "POST", body: "{}" })
    expect((await handlePartnerWebhook(req, { ...env, MENGANTAR_PARTNER_WEBHOOK_SECRET: "" } as typeof env)).status).toBe(404)
    expect((await exports.default.fetch(URL_)).status).toBe(404)
  })

  it("a restricted gerai still gets the news of its sent parcels, from its own seller id only", async () => {
    const t = await seedConnected("pw-batas")
    await mirror(t.tenantId)
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = 'provider_restricted'"))
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'provider_restricted' WHERE tenant_id = ?").bind(t.tenantId).run()
    const body = { cnote_no: "JNE7002", order_id: "ORD-p2", status_category: "DELIVERED", externalUserId: t.tenantId }
    expect((await post({ ...body, sellerId: "seller-lain" })).status).toBe(200)
    expect(await inbox(t.vault)).toHaveLength(0)
    expect((await post({ ...body, sellerId: "seller-1" })).status).toBe(200)
    expect(await inbox(t.vault)).toHaveLength(1)
    // The delivery proves the channel, not that the restriction is over.
    expect(await t.vault.connectionView(t.tenantId)).toMatchObject({ value: { onboardingState: "provider_restricted" } })
    expect(((await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: unknown }).data).toMatchObject({ partnerWebhook: true, onboardingState: "provider_restricted" })
  })

  it("while the secret is replaced both values pass; any other signed-looking delivery alerts once, noise does not", async () => {
    const t = await seedConnected("pw-ganti")
    const send = async (secret: string, over: Record<string, string> = {}) => {
      const raw = JSON.stringify({ cnote_no: "X", status_category: "DELIVERED", externalUserId: t.tenantId })
      const ts = String(Date.now())
      const req = new Request(URL_, { method: "POST", headers: { "x-timestamp": ts, "x-signature": await hmacSha256Hex(secret, `${ts}.${raw}`), "x-environment": "sandbox", ...over }, body: raw })
      return (await handlePartnerWebhook(req, { ...env, MENGANTAR_PARTNER_WEBHOOK_SECRET: "nilai-baru", MENGANTAR_PARTNER_WEBHOOK_SECRET_PREVIOUS: "nilai-lama" } as typeof env)).status
    }
    const alerts = async () => (await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = 'partner_webhook_rejected'").first<{ count: number }>())?.count ?? 0
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = 'partner_webhook_rejected'").run()
    expect([await send("nilai-baru"), await send("nilai-lama")]).toEqual([200, 200])
    expect(await send("nilai-lain", { "x-signature": "bukan-tanda-tangan" })).toBe(401)
    expect(await send("nilai-lain", { "x-timestamp": "1000000000000" })).toBe(401)
    expect(await alerts()).toBe(0)
    expect([await send("nilai-lain"), await send("nilai-lain")]).toEqual([401, 401])
    expect(await alerts()).toBe(1)
  })

  it("the owner is never told to fix a webhook of their own while the partner webhook serves the gerai", async () => {
    const t = await seedConnected("pw-petunjuk")
    const set = (state: string) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = ?", state))
    const hint = async () => ((await (await appGet("/workspace", t.cookie)).json()) as { data: { hints: { mengantarWebhook: string | null } } }).data.hints.mengantarWebhook
    const signal = async () => ((await (await appGet("/status", t.cookie)).json()) as { data: { signals: Array<{ id: string; detail: string }> } }).data.signals.find((x) => x.id === "webhook")!.detail
    for (const s of ["secret_mismatch", "paused"]) {
      await set(s)
      expect(await hint()).toBeNull()
      expect(await signal()).not.toMatch(/Secret berbeda|menjeda webhook/)
    }
    await asByok(t.vault)
    expect(await hint()).toBe("paused")
    expect(await signal()).toContain("menjeda webhook")
  })

  it("refuses a chunked body past 16 KB before reading it whole (no content-length)", async () => {
    const chunk = new TextEncoder().encode("x".repeat(4096))
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ < 10) c.enqueue(chunk)
        else c.close()
      },
    })
    const req = new Request(URL_, { method: "POST", body, duplex: "half" } as RequestInit)
    expect((await handlePartnerWebhook(req, env)).status).toBe(413)
    expect(sent).toBeLessThan(10)
  })
})

describe("seller verification (sellers/list)", () => {
  it("waits out one limit per page, and alerts once when a connected gerai is newly listed as inactive", async () => {
    const t = await seedConnected("kyc-mati")
    await mirror(t.tenantId)
    const { resolvePartnerClient } = await import("../../src/mengantar/factory")
    const reg = await (await resolvePartnerClient(env)).register({ name: "Gerai", email: "mati@kyc.test", phone: "081200000001", externalUserId: t.tenantId })
    if (reg.kind !== "ok") throw new Error("mock register failed")
    await env.DB.prepare("UPDATE tenant_onboarding SET seller_id = ?, seller_active = 1 WHERE tenant_id = ?").bind(reg.data.sellerId, t.tenantId).run()
    mockSellerVerification.set(t.tenantId, { kycStatus: "pending", emailVerified: true, phoneVerified: true, active: false })
    const waits: number[] = []
    const wait = async (ms: number) => void waits.push(ms)
    mockFaults.list = "rate_limited"
    expect(await refreshSellerVerification(env, Date.now(), wait)).toMatchObject({ pages: 1, stopped: null })
    expect(waits).toEqual([7000])
    mockFaults.list = "timeout"
    expect(await refreshSellerVerification(env, Date.now() + 86_400_000, wait)).toMatchObject({ pages: 1, stopped: null })
    expect(waits).toEqual([7000, 5000])
    // Each call takes its unit from the minute it is made in, whatever time the run was started for.
    const runStart = Date.now() - 5 * 60_000
    const used = (await quotaFor(env).usage(runStart)).minute
    await refreshSellerVerification(env, runStart, wait)
    expect((await quotaFor(env).usage(runStart)).minute).toBe(used)
    const alert = await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = ?").bind(`seller_deactivated.${t.tenantId}`).first<{ count: number }>()
    expect(alert?.count).toBe(1)
    expect(await env.DB.prepare("SELECT onboarding_state, seller_active FROM tenant_onboarding WHERE tenant_id = ?").bind(t.tenantId).first()).toEqual({ onboarding_state: "connected", seller_active: 0 })
  })

  it("settings reads it for a Partner-connected gerai, the cron refreshes every seller, BYOK gets none", async () => {
    // The mock knows a seller only after registration; register both gerai through the Partner mock first.
    const a = await seedConnected("kyc-a")
    const b = await seedConnected("kyc-b")
    for (const t of [a, b]) {
      await mirror(t.tenantId)
      const { resolvePartnerClient } = await import("../../src/mengantar/factory")
      const reg = await (await resolvePartnerClient(env)).register({ name: "Gerai", email: `${t.tenantId}@kyc.test`, phone: "081200000001", externalUserId: t.tenantId })
      expect(reg.kind).toBe("ok")
      if (reg.kind === "ok") await env.DB.prepare("UPDATE tenant_onboarding SET seller_id = ? WHERE tenant_id = ?").bind(reg.data.sellerId, t.tenantId).run()
      if (reg.kind === "ok") await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "connected", sellerId: reg.data.sellerId, externalUserId: t.tenantId, apiKey: `KEY-${t.tenantId}` })
    }
    mockSellerVerification.set(a.tenantId, { kycStatus: "pending", emailVerified: true, phoneVerified: false })
    const s = (await (await appGet("/settings/mengantar", a.cookie)).json()) as { data: { verification: Record<string, unknown> } }
    expect(s.data.verification).toMatchObject({ kycStatus: "pending", emailVerified: true, phoneVerified: false, active: true })
    mockSellerVerification.set(a.tenantId, { kycStatus: "verified", emailVerified: true, phoneVerified: true })
    mockSellerVerification.set(b.tenantId, { kycStatus: "rejected", emailVerified: true, phoneVerified: true, active: false })
    // A run that started an hour ago still counts its call in the minute the call is made.
    const started = Date.now() - 3600_000
    expect(await refreshSellerVerification(env, started)).toMatchObject({ pages: 1 })
    expect((await quotaFor(env).usage(started)).minute).toBe(0)
    const rows = await env.DB.prepare("SELECT tenant_id, seller_kyc_status, seller_phone_verified, seller_active FROM tenant_onboarding WHERE tenant_id IN (?, ?) ORDER BY tenant_id").bind(a.tenantId, b.tenantId).all()
    expect(rows.results).toEqual([
      { tenant_id: a.tenantId, seller_kyc_status: "verified", seller_phone_verified: 1, seller_active: 1 },
      { tenant_id: b.tenantId, seller_kyc_status: "rejected", seller_phone_verified: 1, seller_active: 0 },
    ])
    // A miss (seller not listed by Mengantar) is not retried on every page load: one read per 10 minutes.
    const d = await seedConnected("kyc-miss")
    await mirror(d.tenantId)
    const lists = () => mockSeller.listCalls
    const before = lists()
    await appGet("/settings/mengantar", d.cookie)
    const once = lists()
    expect(once - before).toBe(1)
    await appGet("/settings/mengantar", d.cookie)
    await appGet("/settings/mengantar", d.cookie)
    expect(lists()).toBe(once)
    const c = await seedConnected("kyc-byok")
    await mirror(c.tenantId, "byok_connected")
    await asByok(c.vault)
    const sc = (await (await appGet("/settings/mengantar", c.cookie)).json()) as { data: { verification: unknown; partnerWebhook: boolean } }
    expect(sc.data).toMatchObject({ verification: null, partnerWebhook: false })
  })
})
