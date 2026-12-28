// TASK-205 seller key rotation fence (ADR-0004 §5, spec 10 §4.3): crash/timeout at each step, in-flight dispatch with
// the old version rejected, regenerate never repeated, webhook route rotation 24 h.
import { env } from "cloudflare:workers"
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { PartnerClient, partnerSignature } from "@gx/mengantar-sdk"
import { sha256Hex } from "../../src/crypto"
import { decryptString } from "../../src/crypto/aead"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { consumeFinanceBatch, type FinanceMessage } from "../../src/cron/finance"
import { healRejectedKey, revokeExpiredRoutes, resolveKeyRotation, rotateSellerKey, syncSellerKey } from "../../src/do/gerai-vault/credentials/rotation"
import { hostCache } from "../../src/host/lookup"
import { resolvePartnerClient } from "../../src/mengantar/factory"
import { mockFaults, mockSeller, mockSellerSelfRegenerate, mockSellerVerification, resetMock } from "../../src/mengantar/mock"
import { appGet, appPost, configureWebhook, deliver, seedConnected } from "../webhooks/helpers"

type Vault = Awaited<ReturnType<typeof seedConnected>>["vault"]

async function seedRotatable(slug: string) {
  const t = await seedConnected(slug)
  // A real (mock) seller so regenerate / api-key answer.
  const reg = await (await resolvePartnerClient(env)).register({ name: slug, email: `${slug}@seller.test`, phone: "081200000000", externalUserId: t.tenantId })
  if (reg.kind !== "ok" || !reg.data.apiKey) throw new Error("mock register failed")
  await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "connected", sellerId: reg.data.sellerId, externalUserId: t.tenantId, apiKey: reg.data.apiKey })
  return { ...t, sellerId: reg.data.sellerId }
}
type Conn = { key_version: number; rotation_state: string; onboarding_state: string; encrypted_api_key: string; encrypted_webhook_secret: string | null; webhook_state: string; webhook_path_token: string | null; previous_webhook_path_token: string | null }
const conn = (vault: Vault) => runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<Conn>("SELECT * FROM mengantar_connections").one())
const storedKey = async (t: { vault: Vault; tenantId: string }) => decryptString(env.KEK_SECRET, (await conn(t.vault)).encrypted_api_key, `seller-key:${t.tenantId}`)
/** What feature code gets before a Mengantar call, and whether a version it holds is still the current one. */
const fenceOf = (t: { vault: Vault; tenantId: string }) => runInDurableObject(t.vault, (i: GeraiVaultDO) => (i as unknown as { keyForDispatch: (id: string) => Promise<{ ok: true; key: string; version: number } | { ok: false; refused: string }> }).keyForDispatch(t.tenantId))
const versionCurrent = (t: { vault: Vault }, version: number) => runInDurableObject(t.vault, (i: GeraiVaultDO) => (i as unknown as { keyVersionCurrent: (v: number) => boolean }).keyVersionCurrent(version))
async function mengantarKey(sellerId: string) {
  const r = await (await resolvePartnerClient(env)).apiKey(sellerId)
  if (r.kind !== "ok") throw new Error("mock apiKey failed")
  return r.data.apiKey
}
/** This gerai's object without the platform partner webhook: its own webhook is then the only channel. */
const ownWebhookOnly = (vault: Vault) =>
  runInDurableObject(vault, (i: GeraiVaultDO) => {
    const o = i as unknown as { env: Env }
    o.env = { ...o.env, MENGANTAR_PARTNER_WEBHOOK_SECRET: "" }
  })
const audits = (vault: Vault) =>
  runInDurableObject(vault, (_i: GeraiVaultDO, s) =>
    s.storage.sql
      .exec<{ action: string }>("SELECT action FROM audit_logs WHERE action LIKE 'mengantar.key_%' ORDER BY at, rowid")
      .toArray()
      .map((r) => r.action),
  )

beforeEach(async () => {
  resetMock()
  // The whole file runs inside one or two minutes: the global Partner budget (60/min) starts fresh for each test.
  await runInDurableObject(env.PARTNER_QUOTA.getByName("global"), (_i, s) => void s.storage.sql.exec("DROP TABLE IF EXISTS quota"))
  hostCache.clear()
})

describe("rotation fence (ADR-0004 §5)", () => {
  it("happy path: version bumped before regenerate, new key + callback secret + new webhook URL stored atomically", async () => {
    const t = await seedRotatable("rot1")
    await ownWebhookOnly(t.vault)
    const { url: oldUrl, token: oldToken } = await configureWebhook(t.cookie)
    expect((await deliver(oldUrl, { cnote_no: "X", status_category: "ON DELIVERY" })).status).toBe(200)
    const before = await conn(t.vault)
    const out = await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa-1", reason: "dugaan kebocoran", now: Date.now() })
    expect(out).toMatchObject({ state: "rotated", keyVersion: before.key_version + 1, webhookUrlChanged: true, secretKnown: true })
    expect(out).not.toHaveProperty("readBack")
    const after = await conn(t.vault)
    expect(after).toMatchObject({ key_version: before.key_version + 1, rotation_state: "idle", webhook_state: "awaiting_seller_setup", previous_webhook_path_token: oldToken })
    expect(after.webhook_path_token).not.toBe(oldToken)
    expect(await storedKey(t)).toBe(await mengantarKey(t.sellerId))
    // D1: new route active, old route rotating (still verifies for 24 h).
    const routes = await env.DB.prepare("SELECT token_hash, state FROM webhook_routes WHERE tenant_id = ?").bind(t.tenantId).all<{ token_hash: string; state: string }>()
    const byHash = Object.fromEntries(routes.results.map((r) => [r.token_hash, r.state]))
    expect(byHash[await sha256Hex(oldToken)]).toBe("rotating")
    expect(byHash[await sha256Hex(after.webhook_path_token!)]).toBe("active")
    expect(await audits(t.vault)).toEqual(["mengantar.key_rotation_started", "mengantar.key_rotated"])
  })

  it("in-flight dispatch holding the old version is rejected; new dispatches pause while the fence is up", async () => {
    const t = await seedRotatable("rot2")
    const held = await fenceOf(t)
    expect(held).toMatchObject({ ok: true })
    const oldVersion = held.ok ? held.version : -1
    const fence = await t.vault.beginKeyRotation(t.tenantId, { actorId: "sa", reason: "uji", now: Date.now() })
    expect(fence.ok).toBe(true)
    // Crash point A: fenced, regenerate not yet called.
    expect(await fenceOf(t)).toEqual({ ok: false, refused: "KEY_ROTATING" })
    expect(await versionCurrent(t, oldVersion)).toBe(false)
    // A second rotation cannot start on top.
    expect(await t.vault.beginKeyRotation(t.tenantId, { actorId: "sa", reason: "uji", now: Date.now() })).toEqual({ ok: false, refused: "ROTATION_IN_PROGRESS" })
    // Polling (also a Mengantar call) does not use the key while fenced.
    expect(await t.vault.pollStatus(t.tenantId)).toMatchObject({ ok: true, value: { polled: 0 } })
  })

  it("crash after the fence, before regenerate: the alarm reads the key back (no regenerate) and lifts the fence", async () => {
    const t = await seedRotatable("rot3")
    const keyBefore = await storedKey(t)
    const fence = await t.vault.beginKeyRotation(t.tenantId, { actorId: "sa", reason: "uji", now: Date.now() - 6 * 60_000 })
    expect(fence.ok).toBe(true)
    await evictDurableObject(t.vault) // the Worker died
    // The overdue check may already have fired; otherwise run it now. Either way only the alarm resolves it.
    await runDurableObjectAlarm(t.vault)
    await expect.poll(async () => (await conn(t.vault)).rotation_state, { timeout: 5000 }).toBe("idle")
    const c = await conn(t.vault)
    expect(c.rotation_state).toBe("idle")
    expect(await storedKey(t)).toBe(keyBefore) // Mengantar never rotated
    expect(await fenceOf(t)).toMatchObject({ ok: true, version: c.key_version })
  })

  it("timeout AFTER Mengantar rotated: never regenerate again; read-back stores the current key; active webhook → secret_mismatch", async () => {
    const t = await seedRotatable("rot4")
    await ownWebhookOnly(t.vault)
    const { url } = await configureWebhook(t.cookie)
    await deliver(url, { cnote_no: "X", status_category: "ON DELIVERY" })
    mockFaults.regenerate = "timeout_after_apply"
    const out = await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })
    // `readBack`: the console must not claim the key changed — only that the active key was read and stored.
    expect(out).toMatchObject({ state: "rotated", readBack: true })
    expect(await storedKey(t)).toBe(await mengantarKey(t.sellerId))
    expect((await conn(t.vault)).webhook_state).toBe("secret_mismatch")
    expect(await audits(t.vault)).toEqual(["mengantar.key_rotation_started", "mengantar.key_rotation_unknown", "mengantar.key_rotated"])
  })

  it("on the partner webhook no key change touches the webhook state: rotation, read-back and sync", async () => {
    const t = await seedRotatable("rotpw")
    const active = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = 'active'"))
    const rotate = () => rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })
    await active()
    expect(await rotate()).toMatchObject({ state: "rotated", webhookUrlChanged: false, webhookSecretReset: false })
    mockFaults.regenerateSecret = "null"
    expect(await rotate()).toMatchObject({ state: "rotated", secretKnown: false, webhookSecretReset: false })
    mockFaults.regenerate = "timeout_after_apply"
    expect(await rotate()).toMatchObject({ state: "rotated", readBack: true, webhookSecretReset: false })
    expect(mockSellerSelfRegenerate(t.sellerId, "API-SELF-PARTNER-1")).toBe(true)
    expect(await syncSellerKey(env, { tenantId: t.tenantId, actorId: "sa", actorType: "super_admin", reason: "uji", now: Date.now() })).toMatchObject({ state: "synced", changed: true, webhookSecretReset: false })
    expect((await conn(t.vault)).webhook_state).toBe("active")
    expect(await storedKey(t)).toBe("API-SELF-PARTNER-1")
  })

  it("own webhook: a direct null secret leaves nothing to copy, polling takes over; an absent field changes nothing", async () => {
    const t = await seedRotatable("rotnull")
    await ownWebhookOnly(t.vault)
    const rotate = () => rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = 'active'"))
    mockFaults.regenerateSecret = "absent"
    expect(await rotate()).toMatchObject({ state: "rotated", secretKnown: false, webhookSecretReset: false })
    expect((await conn(t.vault)).webhook_state).toBe("active")
    mockFaults.regenerateSecret = "null"
    expect(await rotate()).toMatchObject({ state: "rotated", secretKnown: false, webhookSecretReset: false })
    expect((await conn(t.vault)).webhook_state).toBe("awaiting_seller_setup")
  })

  it("a restriction found by the object's own timer reaches D1; a refused platform is asked again only after an hour", async () => {
    const t = await seedRotatable("rottimer")
    const ob = () => env.DB.prepare("SELECT onboarding_state, last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(t.tenantId).first()
    await env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', ?2, ?1, 1)").bind(t.tenantId, t.sellerId).run()
    mockFaults.regenerate = "timeout_before_apply"
    mockFaults.apiKey = "timeout"
    expect(await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })).toMatchObject({ state: "unknown" })
    const timer = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ due_at: number }>("SELECT due_at FROM vault_timers WHERE name = 'key_rotation_check'").one().due_at)
    mockFaults.partnerRefused = "PARTNER_DEACTIVATED"
    const now = Date.now()
    expect(await resolveKeyRotation(env, t.tenantId, now)).toMatchObject({ state: "unknown", code: "PARTNER_DEACTIVATED" })
    expect(await timer()).toBe(now + 3600_000)
    delete mockFaults.partnerRefused
    mockFaults.apiKey = "API_KEY_DISABLED"
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE vault_timers SET due_at = 0 WHERE name = 'key_rotation_check'"))
    await runDurableObjectAlarm(t.vault)
    await expect.poll(ob, { timeout: 5000 }).toEqual({ onboarding_state: "provider_restricted", last_error_code: "API_KEY_DISABLED" })
    // Nobody asked for this read-back: the console is told.
    const alerts = async () => (await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = ?").bind(`seller_key_rejected.${t.tenantId}`).first<{ count: number }>())?.count ?? 0
    await expect.poll(alerts, { timeout: 5000 }).toBe(1)
    // If that D1 write was lost, the heal levels it without asking Mengantar and never calls the gerai BYOK.
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'connected', last_error_code = NULL WHERE tenant_id = ?").bind(t.tenantId).run()
    expect(await healRejectedKey(env, t.tenantId, Date.now() + 31 * 60_000)).toEqual({ state: "restricted", code: "SEE_TENANT" })
    expect(await alerts()).toBe(2)
    // Asking Mengantar first takes a slot of the heal window, so no slot means it was not asked. Not a spy on `apiKey`:
    // the object's own alarm can fire beside the forced one and still be reading this seller's key (red once on CI).
    expect((await env.DB.prepare("SELECT key FROM auth_throttle WHERE key IN (?1, ?2)").bind(`key-heal-gap:${t.tenantId}`, `key-heal:${t.tenantId}`).all()).results).toEqual([])
    expect(await ob()).toEqual({ onboarding_state: "provider_restricted", last_error_code: "SEE_TENANT" })
  })

  it("a restriction the object could not write to D1 reaches it with the next finance message; a reconnect meanwhile wins", async () => {
    const t = await seedRotatable("rotd1mati")
    const ob = () => env.DB.prepare("SELECT onboarding_state, last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(t.tenantId).first()
    await env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', ?2, ?1, 1)").bind(t.tenantId, t.sellerId).run()
    /** The timer finds the restriction; `before` runs right before it is written to D1 (a throw = D1 down). */
    const restrictedByTimer = async (before: (s: DurableObjectState) => Promise<unknown>) => {
      mockFaults.regenerate = "timeout_before_apply"
      mockFaults.apiKey = "timeout"
      expect(await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })).toMatchObject({ state: "unknown" })
      mockFaults.apiKey = "API_KEY_DISABLED"
      await runInDurableObject(t.vault, async (i: GeraiVaultDO, s) => {
        const o = i as unknown as { env: Env }
        const real = o.env
        const DB = {
          batch: env.DB.batch.bind(env.DB),
          prepare: (q: string) => (q.includes("SET onboarding_state = 'provider_restricted'") ? { bind: (...a: unknown[]) => ({ run: async () => (await before(s), env.DB.prepare(q).bind(...a).run()) }) } : env.DB.prepare(q)),
        }
        o.env = new Proxy(real, { get: (e, k) => (k === "DB" ? DB : Reflect.get(e, k)) }) as Env
        s.storage.sql.exec("UPDATE vault_timers SET due_at = 0 WHERE name = 'key_rotation_check'")
        await i.runTimers()
        o.env = real
      })
    }
    await restrictedByTimer(() => Promise.reject(new Error("D1 down")))
    expect(await conn(t.vault)).toMatchObject({ onboarding_state: "provider_restricted", rotation_state: "idle" })
    expect(await ob()).toMatchObject({ onboarding_state: "connected" })
    // D1 still says connected, so the 15-minute cron keeps asking for this gerai: no key read, no invoice read.
    const reads = [mockSeller.keyReadCalls, mockSeller.invoiceCalls]
    await consumeFinanceBatch({ queue: "gx-mengantar-finance-sync", messages: [{ body: { tenant_id: t.tenantId, trigger: "cron" }, ack: () => undefined, retry: () => expect.unreachable() }] } as unknown as MessageBatch<FinanceMessage>, env)
    expect(await ob()).toMatchObject({ onboarding_state: "provider_restricted" })
    expect([mockSeller.keyReadCalls, mockSeller.invoiceCalls]).toEqual(reads)

    expect(await syncSellerKey(env, { tenantId: t.tenantId, actorId: "sa-1", actorType: "super_admin", reason: "uji", now: Date.now() })).toMatchObject({ state: "synced" })
    expect(await ob()).toEqual({ onboarding_state: "connected", last_error_code: null })
    // The reconnect ends (object first, then D1) while this older restriction is on its way to D1.
    await restrictedByTimer(async (s) => void s.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = 'connected', key_version = key_version + 1"))
    expect(await ob()).toEqual({ onboarding_state: "connected", last_error_code: null })
  })

  it("timeout AND read-back timeout: stays fenced (unknown); a later alarm resolves it; a new rotation is refused meanwhile", async () => {
    const t = await seedRotatable("rot5")
    mockFaults.regenerate = "timeout_before_apply"
    mockFaults.apiKey = "timeout"
    const out = await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })
    expect(out).toMatchObject({ state: "unknown", code: "timeout" })
    expect((await conn(t.vault)).rotation_state).toBe("unknown")
    await expect(rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "lagi", now: Date.now() })).rejects.toMatchObject({ code: "ROTATION_IN_PROGRESS" })
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE vault_timers SET due_at = 0 WHERE name = 'key_rotation_check'"))
    await runDurableObjectAlarm(t.vault)
    await expect.poll(async () => (await conn(t.vault)).rotation_state, { timeout: 5000 }).toBe("idle")
    expect(await storedKey(t)).toBe(await mengantarKey(t.sellerId))
  })

  it("Mengantar error: old key stays valid, fence lifted, version stays bumped (old holders still rejected)", async () => {
    const t = await seedRotatable("rot6")
    const v0 = (await conn(t.vault)).key_version
    const keyBefore = await storedKey(t)
    mockFaults.regenerate = "error"
    expect(await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })).toMatchObject({ state: "failed", code: "SELLER_INACTIVE" })
    expect(await conn(t.vault)).toMatchObject({ rotation_state: "idle", key_version: v0 + 1 })
    expect(await storedKey(t)).toBe(keyBefore)
    expect(await versionCurrent(t, v0)).toBe(false)
  })

  it("a stale completion for an older version is refused", async () => {
    const t = await seedRotatable("rot7")
    const f = await t.vault.beginKeyRotation(t.tenantId, { actorId: "sa", reason: "uji", now: Date.now() })
    const v = f.ok ? f.value.keyVersion : 0
    expect(await t.vault.completeKeyRotation(t.tenantId, v - 1, { apiKey: "MOCK-stale", callbackSecret: null })).toEqual({ ok: false, refused: "STALE_KEY_VERSION" })
    expect(await t.vault.completeKeyRotation(t.tenantId, v, { apiKey: "MOCK-fresh", callbackSecret: null })).toMatchObject({ ok: true })
    expect(await t.vault.completeKeyRotation(t.tenantId, v, { apiKey: "MOCK-again", callbackSecret: null })).toEqual({ ok: false, refused: "STALE_KEY_VERSION" })
    expect(await storedKey(t)).toBe("MOCK-fresh")
  })
})

describe("webhook route rotation (spec 01 §2.7)", () => {
  it("old URL verifies with either secret for 24 h, then stops; the D1 route is revoked by the hourly sweep", async () => {
    const t = await seedRotatable("rot8")
    await ownWebhookOnly(t.vault)
    const { url: oldUrl } = await configureWebhook(t.cookie, "nilai-lama-123")
    await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })
    // Mengantar now signs with the new callback secret; Seller Settings may still hold the old URL.
    const newSecret = await decryptString(env.KEK_SECRET, (await conn(t.vault)).encrypted_webhook_secret!, `webhook-secret:${t.tenantId}`)
    expect((await deliver(oldUrl, { cnote_no: "X", status_category: "ON DELIVERY" }, { secret: newSecret })).status).toBe(200)
    expect((await deliver(oldUrl, { cnote_no: "X", status_category: "PICKED UP" }, { secret: "nilai-lama-123" })).status).toBe(200)
    // The previous URL does not count as completing the new setup.
    expect((await conn(t.vault)).webhook_state).toBe("awaiting_seller_setup")
    // 24 h later: the object forgets the old token and the D1 route is revoked.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET previous_token_expires_at = ?", Date.now() - 1))
    expect((await deliver(oldUrl, { cnote_no: "X", status_category: "DELIVERED" }, { secret: newSecret })).status).toBe(404)
    await env.DB.prepare("UPDATE webhook_routes SET created_at = ? WHERE tenant_id = ? AND state = 'active'").bind(Date.now() - 25 * 3600_000, t.tenantId).run()
    expect(await revokeExpiredRoutes(env, Date.now())).toBeGreaterThanOrEqual(1)
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM webhook_routes WHERE tenant_id = ? AND state = 'rotating'").bind(t.tenantId).first<{ n: number }>())!.n).toBe(0)
  })
})

describe("Partner API v2 key sync & terminal refusal handling", () => {
  it("syncSellerKey fetches a seller self-regenerated key without calling regenerate, bumps key_version, and flags active webhook secret_mismatch", async () => {
    const t = await seedRotatable("sync1")
    await ownWebhookOnly(t.vault)
    const { url } = await configureWebhook(t.cookie)
    expect((await deliver(url, { cnote_no: "X", status_category: "ON DELIVERY" })).status).toBe(200)
    const v0 = (await conn(t.vault)).key_version

    // Unchanged key is a no-op (no version bump, webhook stays active).
    const same = await appPost("/settings/mengantar/sync-key", t.cookie, {})
    expect(same.status).toBe(200)
    expect(await same.json()).toMatchObject({ data: { result: { state: "synced", changed: false, keyVersion: v0, webhookSecretReset: false } } })
    expect((await conn(t.vault)).webhook_state).toBe("active")

    // Seller regenerates key inside Mengantar Seller Web → sync picks up new key and marks webhook secret_mismatch.
    expect(mockSellerSelfRegenerate(t.sellerId, "API-SELF-ROTATED-99")).toBe(true)
    const updated = await appPost("/settings/mengantar/sync-key", t.cookie, {})
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({
      data: {
        result: { state: "synced", changed: true, keyVersion: v0 + 1, webhookSecretReset: true },
        settings: { webhookState: "secret_mismatch", keyVersion: v0 + 1, canSyncKey: true },
      },
    })
    expect(await storedKey(t)).toBe("API-SELF-ROTATED-99")
    expect((await conn(t.vault)).webhook_state).toBe("secret_mismatch")
  })

  it("terminal SELLER_DEACTIVATED on resolveKeyRotation stops retry loop, lifts fence, and marks provider_restricted", async () => {
    const t = await seedRotatable("term1")
    mockFaults.regenerate = "timeout_before_apply"
    mockFaults.apiKey = "SELLER_DEACTIVATED"
    const out = await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji terminal", now: Date.now() })
    expect(out).toMatchObject({ state: "failed", code: "SELLER_DEACTIVATED", readBack: true })
    const c = await conn(t.vault)
    expect(c.rotation_state).toBe("idle")
    const ob = await env.DB.prepare("SELECT onboarding_state, last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(t.tenantId).first<{ onboarding_state: string; last_error_code: string }>()
    expect(ob).toEqual({ onboarding_state: "provider_restricted", last_error_code: "SELLER_DEACTIVATED" })
    const timers = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ name: string }>("SELECT name FROM vault_timers WHERE name = 'key_rotation_check'").toArray())
    expect(timers).toHaveLength(0)
    await expect(resolveKeyRotation(env, t.tenantId, Date.now())).rejects.toMatchObject({ code: "NO_ROTATION_PENDING" })
  })

  it("syncSellerKey marks provider_restricted on 403 API_KEY_DISABLED and manual poll endpoint returns settings", async () => {
    const t = await seedRotatable("sync2")
    const poll = await appPost("/settings/mengantar/poll", t.cookie, {})
    expect(poll.status).toBe(200)
    expect(await poll.json()).toMatchObject({ data: { polled: 0, changed: 0, failed: 0, settings: { canManualPoll: true } } })

    mockFaults.apiKey = "API_KEY_DISABLED"
    const res = await syncSellerKey(env, { tenantId: t.tenantId, actorId: "sa-1", actorType: "super_admin", reason: "cek kunci", now: Date.now() })
    expect(res).toEqual({ state: "restricted", code: "API_KEY_DISABLED" })
    const view = await (await appGet("/settings/mengantar", t.cookie)).json()
    expect(view).toMatchObject({ data: { onboardingState: "provider_restricted", lastErrorCode: "API_KEY_DISABLED", canSyncKey: false } })
  })
})

describe("Super Admin reconnects a gerai after Mengantar lifts a restriction", () => {
  const sync = (tenantId: string, actorType: "super_admin" | "user" | "system" = "super_admin") => syncSellerKey(env, { tenantId, actorId: "sa-1", actorType, reason: "pembatasan sudah dicabut", now: Date.now() })
  const d1 = (tenantId: string) => env.DB.prepare("SELECT onboarding_state, seller_id, last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first()

  it("with a stored key: refused while restricted, connected again (same key, no regenerate) once lifted", async () => {
    const t = await seedRotatable("lift1")
    const key = await storedKey(t)
    mockFaults.apiKey = "API_KEY_DISABLED"
    expect(await sync(t.tenantId)).toMatchObject({ state: "restricted" })
    mockFaults.apiKey = "SELLER_DEACTIVATED"
    expect(await sync(t.tenantId)).toEqual({ state: "restricted", code: "SELLER_DEACTIVATED" })
    expect((await conn(t.vault)).onboarding_state).toBe("provider_restricted")
    // Only a person in the console does this, never the owner's button or the cron.
    await expect(sync(t.tenantId, "user")).rejects.toMatchObject({ code: "NOT_PARTNER_SELLER" })
    await expect(sync(t.tenantId, "system")).rejects.toMatchObject({ code: "NOT_PARTNER_SELLER" })
    expect(await sync(t.tenantId)).toMatchObject({ state: "synced", changed: false })
    expect((await conn(t.vault)).onboarding_state).toBe("connected")
    expect(await storedKey(t)).toBe(key)
    expect(await d1(t.tenantId)).toEqual({ onboarding_state: "connected", seller_id: t.sellerId, last_error_code: null })
    expect(await env.DB.prepare("SELECT seller_active FROM tenant_onboarding WHERE tenant_id = ?").bind(t.tenantId).first()).toEqual({ seller_active: 1 })
  })

  it("restricted at registration (no seller id, no key): the seller is found by externalUserId only", async () => {
    const t = await seedRotatable("lift2")
    const other = await seedRotatable("lift3")
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = 'provider_restricted', seller_id = NULL, encrypted_api_key = NULL"))
    await env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, last_error_code, updated_at) VALUES (?1, 'sandbox', 'provider_restricted', NULL, ?1, 'SELLER_DEACTIVATED', 1) ON CONFLICT(tenant_id) DO UPDATE SET onboarding_state = 'provider_restricted', seller_id = NULL, last_error_code = 'SELLER_DEACTIVATED'").bind(t.tenantId).run()
    mockFaults.listIgnoresFilter = true
    expect(await sync(t.tenantId)).toMatchObject({ state: "synced", changed: true })
    expect(await conn(t.vault)).toMatchObject({ onboarding_state: "connected", seller_id: t.sellerId })
    expect(t.sellerId).not.toBe(other.sellerId)
    expect(await storedKey(t)).toBe(await mengantarKey(t.sellerId))
    expect(await d1(t.tenantId)).toEqual({ onboarding_state: "connected", seller_id: t.sellerId, last_error_code: null })
  })

  it("restricted at registration and still inactive in the seller list: stays restricted on every try, until it is active", async () => {
    const t = await seedRotatable("lift4")
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = 'provider_restricted', seller_id = NULL, encrypted_api_key = NULL"))
    const v = { kycStatus: "rejected" as const, emailVerified: true, phoneVerified: true }
    mockSellerVerification.set(t.tenantId, { ...v, active: false })
    // The key route still answers with a key here: only the list says the seller is off.
    for (let i = 0; i < 2; i++) expect(await sync(t.tenantId)).toEqual({ state: "restricted", code: "SELLER_DEACTIVATED" })
    expect(await conn(t.vault)).toMatchObject({ onboarding_state: "provider_restricted", encrypted_api_key: null })
    expect(await d1(t.tenantId)).toMatchObject({ onboarding_state: "provider_restricted", last_error_code: "SELLER_DEACTIVATED" })
    mockSellerVerification.set(t.tenantId, { ...v, active: true })
    expect(await sync(t.tenantId)).toMatchObject({ state: "synced" })
    expect((await conn(t.vault)).onboarding_state).toBe("connected")
  })

  it("a stored seller id does not skip that check: still inactive in the list stays restricted", async () => {
    const t = await seedRotatable("lift6")
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = 'provider_restricted'"))
    const v = { kycStatus: "rejected" as const, emailVerified: true, phoneVerified: true }
    mockSellerVerification.set(t.tenantId, { ...v, active: false })
    expect(await sync(t.tenantId)).toEqual({ state: "restricted", code: "SELLER_DEACTIVATED" })
    expect(await conn(t.vault)).toMatchObject({ onboarding_state: "provider_restricted", seller_id: t.sellerId })
    mockSellerVerification.set(t.tenantId, { ...v, active: true })
    expect(await sync(t.tenantId)).toMatchObject({ state: "synced" })
    expect(await conn(t.vault)).toMatchObject({ onboarding_state: "connected", seller_id: t.sellerId })
  })

  it("a refusal read before a finished rotation never restricts the gerai", async () => {
    const t = await seedRotatable("lift5")
    const read = PartnerClient.prototype.apiKey
    const spy = vi.spyOn(PartnerClient.prototype, "apiKey").mockImplementationOnce(async function (this: PartnerClient, sellerId: string) {
      mockFaults.apiKey = "API_KEY_DISABLED"
      const refused = await read.call(this, sellerId)
      expect(await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa-1", reason: "rotasi bersamaan", now: Date.now() })).toMatchObject({ state: "rotated" })
      return refused
    })
    try {
      expect(await sync(t.tenantId, "system")).toEqual({ state: "failed", code: "KEY_ROTATING" })
    } finally {
      spy.mockRestore()
    }
    expect((await conn(t.vault)).onboarding_state).toBe("connected")
  })
})

describe("reconnect: the seller list must confirm the seller, and an older refusal never undoes it", () => {
  const sync = (tenantId: string, actorType: "super_admin" | "system" = "super_admin") => syncSellerKey(env, { tenantId, actorId: "sa-1", actorType, reason: "pembatasan sudah dicabut", now: Date.now() })
  const d1State = async (tenantId: string) => (await env.DB.prepare("SELECT onboarding_state FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first<{ onboarding_state: string }>())?.onboarding_state
  /** Restricted by a refusal, as in real life (object and D1). */
  const restricted = async (slug: string) => {
    const t = await seedRotatable(slug)
    mockFaults.apiKey = "API_KEY_DISABLED"
    expect(await sync(t.tenantId, "system")).toEqual({ state: "restricted", code: "API_KEY_DISABLED" })
    return t
  }
  type Row = { sellerId: string; externalUserId: string | null; active: boolean }
  /** `sellers/list` that ignores the filter: these pages, one row set each. */
  const pages = (sets: Row[][]) =>
    vi.spyOn(PartnerClient.prototype, "list").mockImplementation(async (f = {}) => ({ kind: "ok", status: 200, data: { sellers: sets[(f.page ?? 1) - 1] ?? [], page: f.page ?? 1, size: f.size ?? 50, total: sets.flat().length, totalPages: sets.length } }) as never)
  const others: Row[] = [{ sellerId: "S-LAIN", externalUserId: "gerai-lain", active: true }]

  it("a stored seller the list never shows is unknown: no reconnect, no new restriction, no key read", async () => {
    const t = await restricted("absen1")
    const reads = mockSeller.keyReadCalls
    const v = (await conn(t.vault)).key_version
    const list = pages([others, []])
    try {
      expect(await sync(t.tenantId)).toEqual({ state: "failed", code: "SELLER_STATUS_UNKNOWN" })
      // Same tenant but another seller, or a row without a clear `active`: not this seller's confirmation either.
      list.mockRestore()
      const twin = pages([[{ sellerId: "S-KEMBAR", externalUserId: t.tenantId, active: true }]])
      expect(await sync(t.tenantId)).toEqual({ state: "failed", code: "SELLER_STATUS_UNKNOWN" })
      twin.mockRestore()
      pages([[{ sellerId: t.sellerId, externalUserId: t.tenantId } as Row]])
      expect(await sync(t.tenantId)).toEqual({ state: "failed", code: "SELLER_STATUS_UNKNOWN" })
    } finally {
      vi.restoreAllMocks()
    }
    expect(mockSeller.keyReadCalls).toBe(reads)
    expect(await conn(t.vault)).toMatchObject({ onboarding_state: "provider_restricted", key_version: v })
    expect(await env.DB.prepare("SELECT last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(t.tenantId).first()).toEqual({ last_error_code: "API_KEY_DISABLED" })
  })

  it("a healthy seller on a later page is found and reconnected; a connected gerai never depends on the list", async () => {
    const t = await restricted("absen2")
    const spy = pages([others, [{ sellerId: t.sellerId, externalUserId: t.tenantId, active: true }]])
    try {
      expect(await sync(t.tenantId)).toMatchObject({ state: "synced" })
      expect(spy).toHaveBeenCalledTimes(2)
      expect((await conn(t.vault)).onboarding_state).toBe("connected")
      spy.mockClear()
      expect(await sync(t.tenantId)).toMatchObject({ state: "synced", changed: false })
      expect(await sync(t.tenantId, "system")).toMatchObject({ state: "synced", changed: false })
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  for (const from of ["provider_restricted", "connected"] as const) {
    it(`a refusal read before a same-key reconnect never restricts the gerai again (read while ${from})`, async () => {
      const t = from === "connected" ? await seedRotatable("basi1") : await restricted("basi2")
      const key = await storedKey(t)
      const read = PartnerClient.prototype.apiKey
      const spy = vi.spyOn(PartnerClient.prototype, "apiKey").mockImplementationOnce(async function (this: PartnerClient, sellerId: string) {
        mockFaults.apiKey = "API_KEY_DISABLED"
        const refused = await read.call(this, sellerId)
        if (from === "connected") {
          mockFaults.apiKey = "API_KEY_DISABLED"
          expect(await sync(t.tenantId, "system")).toMatchObject({ state: "restricted" })
        }
        // Mengantar lifts the restriction without replacing the key; a Super Admin reconnects meanwhile.
        expect(await sync(t.tenantId)).toMatchObject({ state: "synced", changed: false })
        return refused
      })
      try {
        expect(await sync(t.tenantId, from === "connected" ? "system" : "super_admin")).toEqual({ state: "failed", code: "KEY_ROTATING" })
      } finally {
        spy.mockRestore()
      }
      expect(await storedKey(t)).toBe(key)
      expect((await conn(t.vault)).onboarding_state).toBe("connected")
      expect(await d1State(t.tenantId)).toBe("connected")
    })
  }

  it("the same for a refused rotation: its late mark never undoes a reconnect that came first", async () => {
    const t = await seedRotatable("basi3")
    // The Worker's own mark after `abortKeyRotation`: hold it, restrict and reconnect in between, then let it write.
    let held = false
    const late = new Proxy(env, {
      get: (e, k, r) =>
        k !== "GERAI_VAULT"
          ? Reflect.get(e, k, r)
          : new Proxy(env.GERAI_VAULT, {
              get: (ns, m) => {
                const fn = Reflect.get(ns, m) as (...a: unknown[]) => unknown
                if (typeof fn !== "function") return fn
                return (...a: unknown[]) => {
                  const out = fn.apply(ns, a) as Vault
                  if (!out || typeof out !== "object" || !("abortKeyRotation" in out)) return out
                  return new Proxy(out, {
                    get: (stub, name) => {
                      const call = (stub as unknown as Record<PropertyKey, (...x: unknown[]) => Promise<unknown>>)[name]
                      if (name !== "abortKeyRotation") return typeof call === "function" ? (...x: unknown[]) => (stub as unknown as Record<PropertyKey, (...y: unknown[]) => unknown>)[name]!(...x) : call
                      return async (...x: unknown[]) => {
                        const aborted = await out.abortKeyRotation(...(x as Parameters<Vault["abortKeyRotation"]>))
                        held = true
                        mockFaults.apiKey = "API_KEY_DISABLED"
                        expect(await sync(t.tenantId, "system")).toMatchObject({ state: "restricted" })
                        expect(await sync(t.tenantId)).toMatchObject({ state: "synced", changed: false })
                        return aborted
                      }
                    },
                  })
                }
              },
            }),
    })
    mockFaults.regenerate = "SELLER_DEACTIVATED"
    expect(await rotateSellerKey(late, { tenantId: t.tenantId, actorId: "sa-1", reason: "uji mark terlambat", now: Date.now() })).toMatchObject({ state: "failed", code: "SELLER_DEACTIVATED" })
    expect(held).toBe(true)
    expect((await conn(t.vault)).onboarding_state).toBe("connected")
    expect(await d1State(t.tenantId)).toBe("connected")
  })
})

describe("reconnect and read-back races found by the second review", () => {
  const sync = (e: Env, tenantId: string, actorType: "super_admin" | "system") => syncSellerKey(e, { tenantId, actorId: "sa-1", actorType, reason: "uji balapan", now: Date.now() })

  it("a late refusal of a second read-back never restricts a gerai whose rotation the first one finished", async () => {
    const t = await seedRotatable("balap1")
    const f = await t.vault.beginKeyRotation(t.tenantId, { actorId: "sa", reason: "uji", now: Date.now() })
    await t.vault.markKeyRotationUnknown(t.tenantId, f.ok ? f.value.keyVersion : 0, "timeout")
    const read = PartnerClient.prototype.apiKey
    const spy = vi.spyOn(PartnerClient.prototype, "apiKey").mockImplementationOnce(async function (this: PartnerClient, sellerId: string) {
      mockFaults.apiKey = "API_KEY_DISABLED"
      const refused = await read.call(this, sellerId)
      expect(await resolveKeyRotation(env, t.tenantId, Date.now())).toMatchObject({ state: "rotated" })
      return refused
    })
    try {
      expect(await resolveKeyRotation(env, t.tenantId, Date.now())).toMatchObject({ state: "unknown", code: "STALE_KEY_VERSION" })
    } finally {
      spy.mockRestore()
    }
    expect(await conn(t.vault)).toMatchObject({ onboarding_state: "connected", rotation_state: "idle" })
    expect(await audits(t.vault)).not.toContain("mengantar.key_rotation_failed")
  })

  it("a reconnect between the two writes of a restriction leaves D1 connected too", async () => {
    const t = await seedRotatable("balap2")
    // Hold the D1 write of the restriction until a Super Admin has reconnected the gerai.
    const slow = new Proxy(env, {
      get: (e, k) =>
        k !== "DB"
          ? Reflect.get(e, k)
          : {
              batch: env.DB.batch.bind(env.DB),
              prepare: (sql: string) => {
                const st = env.DB.prepare(sql)
                if (!sql.includes("'provider_restricted', ?3, ?1, ?4")) return st
                return {
                  bind: (...a: unknown[]) => ({
                    run: async () => {
                      expect(await sync(env, t.tenantId, "super_admin")).toMatchObject({ state: "synced", changed: false })
                      return st.bind(...a).run()
                    },
                  }),
                }
              },
            },
    }) as Env
    mockFaults.apiKey = "API_KEY_DISABLED"
    expect(await sync(slow, t.tenantId, "system")).toEqual({ state: "failed", code: "KEY_ROTATING" })
    expect((await conn(t.vault)).onboarding_state).toBe("connected")
    expect(await env.DB.prepare("SELECT onboarding_state, last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(t.tenantId).first()).toEqual({ onboarding_state: "connected", last_error_code: null })
  })

  it("a list that caps its pages without saying so is still walked to the seller", async () => {
    const t = await seedRotatable("balap3")
    mockFaults.apiKey = "API_KEY_DISABLED"
    expect(await sync(env, t.tenantId, "system")).toMatchObject({ state: "restricted" })
    // 50 rows a page whatever `size` was asked, no `size` or `totalPages` in the answer.
    const all = [...Array.from({ length: 60 }, (_, i) => ({ sellerId: `S-${i}`, externalUserId: `lain-${i}`, active: true })), { sellerId: t.sellerId, externalUserId: t.tenantId, active: true }]
    const spy = vi.spyOn(PartnerClient.prototype, "list").mockImplementation(async (f = {}) => ({ kind: "ok", status: 200, data: { sellers: all.slice(((f.page ?? 1) - 1) * 50, (f.page ?? 1) * 50), total: all.length } }) as never)
    try {
      expect(await sync(env, t.tenantId, "super_admin")).toMatchObject({ state: "synced" })
      expect(spy).toHaveBeenCalledTimes(2)
    } finally {
      spy.mockRestore()
    }
  })
})

describe("scheduled self-heal of a stale seller key (Partner docs: fetch the current key on an invalid-key answer)", () => {
  const cronBatch = (tenantId: string) => {
    const acked: string[] = []
    return {
      acked,
      batch: { queue: "gx-mengantar-finance-sync", messages: [{ body: { tenant_id: tenantId, trigger: "cron" as const }, ack: () => acked.push("ack"), retry: () => acked.push("retry") }] } as unknown as MessageBatch<FinanceMessage>,
    }
  }

  it("403 \"Not allowed\" on the cron sync reads the current key back once (no regenerate), audits as system, then rate-limits", async () => {
    const t = await seedRotatable("heal1")
    const v0 = (await conn(t.vault)).key_version
    expect(mockSellerSelfRegenerate(t.sellerId, "API-SELF-ROTATED-HEAL")).toBe(true)
    mockFaults.publicKeyRejected = true
    const reads0 = mockSeller.keyReadCalls
    const first = cronBatch(t.tenantId)
    await consumeFinanceBatch(first.batch, env)
    expect(first.acked).toEqual(["ack"])
    expect(mockSeller.keyReadCalls).toBe(reads0 + 1)
    expect(await storedKey(t)).toBe("API-SELF-ROTATED-HEAL")
    expect((await conn(t.vault)).key_version).toBe(v0 + 1)
    // Read-back only: Mengantar still holds the self-rotated key (a regenerate would have replaced it).
    expect(await mengantarKey(t.sellerId)).toBe("API-SELF-ROTATED-HEAL")
    expect(await audits(t.vault)).toContain("mengantar.key_synced_from_partner")
    const actor = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) =>
      s.storage.sql.exec<{ actor_type: string }>("SELECT actor_type FROM audit_logs WHERE action = 'mengantar.key_synced_from_partner'").one(),
    )
    expect(actor.actor_type).toBe("system")
    // A second refusal inside the 6 h window does not call Partner again.
    expect(mockSellerSelfRegenerate(t.sellerId, "API-SELF-ROTATED-AGAIN")).toBe(true)
    const reads1 = mockSeller.keyReadCalls
    await consumeFinanceBatch(cronBatch(t.tenantId).batch, env)
    expect(mockSeller.keyReadCalls).toBe(reads1)
    expect(await storedKey(t)).toBe("API-SELF-ROTATED-HEAL")
    expect(await healRejectedKey(env, t.tenantId, Date.now())).toBe("skipped")
    // The window is per tenant: another gerai refused in the same window still heals.
    const other = await seedRotatable("heal1b")
    expect(mockSellerSelfRegenerate(other.sellerId, "API-SELF-ROTATED-OTHER")).toBe(true)
    await consumeFinanceBatch(cronBatch(other.tenantId).batch, env)
    expect(mockSeller.keyReadCalls).toBe(reads1 + 1)
    expect(await storedKey(other)).toBe("API-SELF-ROTATED-OTHER")
  })

  it("a read-back that did not get through is tried again after 15 minutes, a settled one is not", async () => {
    const t = await seedRotatable("heal4")
    const t0 = Date.now()
    expect(mockSellerSelfRegenerate(t.sellerId, "API-SELF-ROTATED-LATE")).toBe(true)
    mockFaults.apiKey = "rate_limited"
    expect(await healRejectedKey(env, t.tenantId, t0)).toEqual({ state: "failed", code: "RATE_LIMITED" })
    expect(await healRejectedKey(env, t.tenantId, t0 + 60_000)).toBe("skipped")
    mockFaults.apiKey = "timeout"
    expect(await healRejectedKey(env, t.tenantId, t0 + 16 * 60_000)).toEqual({ state: "failed", code: "timeout" })
    expect(await healRejectedKey(env, t.tenantId, t0 + 32 * 60_000)).toMatchObject({ state: "synced", changed: true })
    expect(await healRejectedKey(env, t.tenantId, t0 + 48 * 60_000)).toBe("skipped")
    expect(await healRejectedKey(env, t.tenantId, t0 + 32 * 60_000 + 6 * 3600_000)).toMatchObject({ state: "synced", changed: false })
  })

  it("an unchanged key after the read-back alerts the owner instead of looping; IP_NOT_ALLOWED never triggers the heal", async () => {
    const t = await seedRotatable("heal2")
    const reads0 = mockSeller.keyReadCalls
    mockFaults.publicIpNotAllowed = true
    const ip = cronBatch(t.tenantId)
    await consumeFinanceBatch(ip.batch, env)
    expect(ip.acked).toEqual(["ack"])
    expect(mockSeller.keyReadCalls).toBe(reads0)
    delete mockFaults.publicIpNotAllowed

    mockFaults.publicKeyRejected = true
    const run = cronBatch(t.tenantId)
    await consumeFinanceBatch(run.batch, env)
    expect(run.acked).toEqual(["ack"])
    expect(mockSeller.keyReadCalls).toBe(reads0 + 1)
    const alert = await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = ?").bind(`seller_key_rejected.${t.tenantId}`).first<{ count: number }>()
    expect(alert?.count).toBe(1)
  })

  it("an uncoded 403 with another body is not a stale key; a read-back for an older key version never overwrites", async () => {
    const t = await seedRotatable("heal3")
    const reads0 = mockSeller.keyReadCalls
    mockFaults.publicForbiddenOther = true
    const run = cronBatch(t.tenantId)
    await consumeFinanceBatch(run.batch, env)
    expect(run.acked).toEqual(["ack"])
    expect(mockSeller.keyReadCalls).toBe(reads0)
    delete mockFaults.publicForbiddenOther

    const c = await conn(t.vault)
    const stale = await t.vault.syncSellerKeyFromPartner(t.tenantId, { apiKey: "API-READ-BEFORE-ROTATION", sellerId: t.sellerId, expectedKeyVersion: c.key_version - 1, actorId: "system", actorType: "system", reason: "uji", now: Date.now() })
    expect(stale).toMatchObject({ ok: false, refused: "KEY_ROTATING" })
    expect(await storedKey(t)).not.toBe("API-READ-BEFORE-ROTATION")

    // An empty-key answer read before a key change never restricts the seller: the fence is checked in the object write.
    const staleRestrict = await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "provider_restricted", sellerId: t.sellerId, expect: { sellerId: t.sellerId, keyVersion: c.key_version - 1 } })
    expect(staleRestrict).toMatchObject({ ok: false, refused: "KEY_ROTATING" })
    const otherSeller = await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "provider_restricted", sellerId: t.sellerId, expect: { sellerId: "seller-other", keyVersion: c.key_version } })
    expect(otherSeller).toMatchObject({ ok: false, refused: "KEY_ROTATING" })
    expect((await conn(t.vault)).onboarding_state).toBe("connected")
    const current = await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "provider_restricted", sellerId: t.sellerId, expect: { sellerId: t.sellerId, keyVersion: c.key_version } })
    expect(current).toMatchObject({ ok: true })
    expect((await conn(t.vault)).onboarding_state).toBe("provider_restricted")
  })

  it("refused partner credentials alert at once", async () => {
    mockFaults.partnerRefused = "UNAUTHORIZED"
    expect(await (await resolvePartnerClient(env, { bypassCache: true })).list({ externalUserId: "t-401" })).toMatchObject({ kind: "error", status: 401, code: "UNAUTHORIZED" })
    expect((await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = 'partner_api_unauthorized'").first<{ count: number }>())?.count).toBe(1)
  })

  it("a stray line break around a deploy secret never reaches the signature", async () => {
    const seen: Array<{ signature: string | null; expected: string }> = []
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      const h = new Headers(init?.headers)
      seen.push({ signature: h.get("signature"), expected: await partnerSignature({ method: "POST", path: "/api/partner/v1/sellers/list", body: String(init?.body), timestamp: h.get("timestamp")!, secret: "rahasia" }) })
      return Response.json({ success: true, data: { sellers: [], total: 0 } })
    })
    try {
      await (await resolvePartnerClient({ ...env, MENGANTAR_PARTNER_ORIGIN: "https://partner.invalid", MENGANTAR_PARTNER_SECRET: "rahasia\n" } as unknown as Env, { bypassCache: true })).list()
    } finally {
      fetchSpy.mockRestore()
    }
    expect(seen).toHaveLength(1)
    expect(seen[0]!.signature).toBe(seen[0]!.expected)
  })

  it("a Partner 3xx (wrong relay origin host) is an error, never followed, and alerts partner_api_redirect", async () => {
    mockFaults.partnerRedirect = true
    const out = await (await resolvePartnerClient(env)).list({ externalUserId: "t-redirect" })
    expect(out).toMatchObject({ kind: "error", status: 301, code: "HTTP_301" })
    const alert = await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = 'partner_api_redirect'").first<{ count: number }>()
    expect(alert?.count).toBe(1)
  })
})
