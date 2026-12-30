// TASK-740: a working Mengantar key is replaced only with the code sent to the owner's login email; a key Mengantar
// already refuses is replaced without one; a pasted key Mengantar refuses is never kept, nor one of another account
// while parcels still run on the current one.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { localMailbox } from "../../src/email/mailer"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { mockCreated, mockFaults, mockForeignKeys, mockRejectedKeys, mockSeller, resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, readyInv } from "../dispatch/helpers"
import { configureWebhook, deliver } from "../webhooks/helpers"
import { adminSession, appPost, ownerPost, submit } from "./helpers"

beforeEach(() => resetMock())

async function byokGerai(slug: string) {
  const g = await submit(slug, "sudahada@contoh.test")
  await ownerPost(`/gerai/applications/${g.applicationId}/approve`, await adminSession(), { reason: "email sudah terdaftar" })
  expect((await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-LAMA-1234" })).status).toBe(200)
  return g
}

/** The newest code as its mail carries it. The request sends that mail itself: no cron runs in these tests. */
async function lastCode(): Promise<string> {
  const to = await vi.waitFor(async () => {
    const row = await env.DB.prepare("SELECT to_email_hash, attempts FROM email_outbox WHERE template_id = 'mengantar_key_otp' ORDER BY created_at DESC, rowid DESC LIMIT 1").first<{ to_email_hash: string; attempts: number }>()
    expect(row!.attempts).toBe(1)
    return row!.to_email_hash
  }, { timeout: 5_000 })
  return (localMailbox.get(`${to}:mengantar_key_otp`) as { code: string }).code
}

const errCode = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code

const OLD = "KUNCI-LAMA-1234"
/** A gerai that ships with its own key: one parcel issued on that Mengantar account. */
async function shippingGerai(slug: string) {
  const t = await checkoutGerai(slug)
  await run(t, "UPDATE mengantar_connections SET onboarding_state = 'existing_account_required', seller_id = NULL, external_user_id = NULL")
  expect((await appPost("/onboarding/byok", t.cookie, { apiKey: OLD })).status).toBe(200)
  const inv = await readyInv(t)
  expect((await appPost(`/shipments/${inv}/dispatch`, t.cookie, {})).status).toBe(200)
  return { ...t, order: [...mockCreated.values()].find((o) => o.destinationMark === inv.toUpperCase())! }
}
const run = <R extends Record<string, SqlStorageValue>>(t: Pick<Awaited<ReturnType<typeof checkoutGerai>>, "vault">, sql: string, ...params: SqlStorageValue[]) =>
  runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(sql, ...params).toArray())
/** `Ubah API Key` up to the code in the mail: the body that saves `apiKey` with it. */
async function withCode(cookie: string, apiKey: string) {
  const { otpId } = ((await (await appPost("/settings/mengantar/key-change", cookie, {})).json()) as { data: { otpId: string } }).data
  return { apiKey, otpId, code: await lastCode() }
}
const answer = async (r: Response) => [r.status, r.ok ? "ok" : await errCode(r)]

describe("Mengantar API key change", () => {
  it("first connection needs no code, but a pasted key Mengantar refuses is not kept", async () => {
    const g = await submit("kuncipertama", "sudahada@contoh.test")
    await ownerPost(`/gerai/applications/${g.applicationId}/approve`, await adminSession(), { reason: "email sudah terdaftar" })
    mockRejectedKeys.add("KUNCI-SALAH-1234")
    const bad = await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-SALAH-1234" })
    expect([bad.status, await errCode(bad)]).toEqual([422, "KEY_REJECTED"])
    expect(await vaultFor(env, g.tenantId).connectionView(g.tenantId)).toMatchObject({ ok: true, value: { onboardingState: "existing_account_required" } })
    expect((await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BENAR-1234" })).status).toBe(200)
  })

  it("a working key: no code → 403; wrong code → 400; the emailed code replaces it once", async () => {
    const g = await byokGerai("kuncikedua")
    const noCode = await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BARU-5678" })
    expect([noCode.status, await errCode(noCode)]).toEqual([403, "KEY_CODE_REQUIRED"])
    const start = (await (await appPost("/settings/mengantar/key-change", g.user.cookie, {})).json()) as { data: { needsCode: boolean; otpId: string; email: string } }
    expect(start.data).toMatchObject({ needsCode: true, email: expect.stringContaining("@") })
    const wrong = await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BARU-5678", otpId: start.data.otpId, code: "000000" === (await lastCode()) ? "111111" : "000000" })
    expect([wrong.status, await errCode(wrong)]).toEqual([400, "OTP_INVALID"])
    const code = await lastCode()
    expect((await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BARU-5678", otpId: start.data.otpId, code })).status).toBe(200)
    // The code is spent.
    const again = await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-LAGI-9999", otpId: start.data.otpId, code })
    expect([again.status, await errCode(again)]).toEqual([400, "OTP_INVALID"])
  })

  it("a refused new key keeps the code; parallel guesses stop at five; a newer code retires the older one", async () => {
    const g = await byokGerai("kuncikelima")
    const start = async () => ((await (await appPost("/settings/mengantar/key-change", g.user.cookie, {})).json()) as { data: { otpId: string } }).data.otpId
    const first = await start()
    const code = await lastCode()
    mockRejectedKeys.add("KUNCI-DITOLAK-1234")
    const refused = await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-DITOLAK-1234", otpId: first, code })
    expect([refused.status, await errCode(refused)]).toEqual([422, "KEY_REJECTED"])
    // A newer code retires the first one, even though the first was never wrong.
    const second = await start()
    const old = await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BARU-5678", otpId: first, code })
    expect([old.status, await errCode(old)]).toEqual([400, "OTP_INVALID"])
    // Ten guesses at once: at most five reach the hash; the code is then dead and the user locked.
    const right = await lastCode()
    const wrong = right === "000000" ? "111111" : "000000"
    const wave = await Promise.all(Array.from({ length: 10 }, () => appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BARU-5678", otpId: second, code: wrong })))
    expect(wave.every((r) => r.status === 400 || r.status === 429)).toBe(true)
    expect(await env.DB.prepare("SELECT attempts FROM owner_action_codes WHERE id = ?").bind(second).first("attempts")).toBe(5)
    const late = await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BARU-5678", otpId: second, code: right })
    expect(late.status).toBe(429)
  })

  it("a key Mengantar already refuses is replaced without a code", async () => {
    const g = await byokGerai("kunciketiga")
    const since = Date.now()
    mockRejectedKeys.add("KUNCI-LAMA-1234")
    expect(((await (await appPost("/settings/mengantar/key-change", g.user.cookie, {})).json()) as { data: unknown }).data).toEqual({ needsCode: false })
    expect((await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BARU-5678" })).status).toBe(200)
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'mengantar_key_otp' AND created_at >= ?").bind(since).first("n")).toBe(0)
  })

  it("the workspace tells the owner (only) that the gerai still needs its own key", async () => {
    const g = await submit("kuncikeempat", "sudahada@contoh.test")
    await ownerPost(`/gerai/applications/${g.applicationId}/approve`, await adminSession(), { reason: "email sudah terdaftar" })
    const ws = async () => ((await (await import("../webhooks/helpers")).appGet("/workspace", g.user.cookie).then((r) => r.json())) as { data: { hints: { mengantarSetup?: string | null } } }).data.hints
    expect((await ws()).mengantarSetup).toBe("byok")
    expect((await appPost("/onboarding/byok", g.user.cookie, { apiKey: "KUNCI-BENAR-1234" })).status).toBe(200)
    expect((await ws()).mengantarSetup).toBeNull()
  })
})

describe("a new key while parcels are running", () => {
  const save = async (t: { cookie: string }, body: object) => answer(await appPost("/onboarding/byok", t.cookie, body))
  const keyVersion = async (t: Awaited<ReturnType<typeof shippingGerai>>) => {
    const c = await t.vault.connectionView(t.tenantId)
    return c.ok ? c.value!.keyVersion : null
  }

  it("of another Mengantar account is refused; key and code stay, and once the parcels are finished the same code saves it", async () => {
    const t = await shippingGerai("kunciakunlain")
    const before = await keyVersion(t)
    mockForeignKeys.add("KUNCI-AKUN-LAIN-1")
    const body = await withCode(t.cookie, "KUNCI-AKUN-LAIN-1")
    mockFaults.readBack = "timeout" // one failed read proves nothing about the account
    expect(await save(t, body)).toEqual([503, "MENGANTAR_UNAVAILABLE"])
    expect(await save(t, body)).toEqual([409, "KEY_OTHER_ACCOUNT"])
    expect(await keyVersion(t)).toBe(before)
    await run(t, "UPDATE shipments SET status = 'delivered'")
    expect(await save(t, body)).toEqual([200, "ok"])
    expect(await keyVersion(t)).toBe(before! + 1)
  })

  it("does not wait for a return the owner closed as received elsewhere: nothing about it is left to finish", async () => {
    const t = await shippingGerai("kunciretur")
    mockForeignKeys.add("KUNCI-AKUN-LAIN-1")
    const body = await withCode(t.cookie, "KUNCI-AKUN-LAIN-1")
    await run(t, "UPDATE shipments SET status = 'provider_returned'")
    expect(await save(t, body)).toEqual([409, "KEY_OTHER_ACCOUNT"])
    expect((await appPost(`/returns/${t.order.destinationMark.toLowerCase()}/elsewhere`, t.cookie, { reason: "diterima di alamat retur lama" })).status).toBe(200)
    expect(await save(t, body)).toEqual([200, "ok"])
  })

  it("waits for a parcel the courier cancelled until our own cancel brought its shipping cost back, unless Mengantar refused that cancel", async () => {
    const t = await shippingGerai("kuncikurirbatal")
    mockForeignKeys.add("KUNCI-AKUN-LAIN-1")
    const body = await withCode(t.cookie, "KUNCI-AKUN-LAIN-1")
    const cancel = async (order: typeof t.order) => (await appPost(`/shipments/${order.destinationMark.toLowerCase()}/cancel`, t.cookie, { reason: "dibatalkan kurir" })).status
    const before = mockSeller.balanceIdr
    Object.assign(t.order, { status: "CANCELED", statusCategory: "CANCELED", courierCanceledBeforePickup: true })
    await t.vault.pollStatus(t.tenantId)
    expect(await save(t, body)).toEqual([409, "KEY_OTHER_ACCOUNT"])
    expect(await cancel(t.order)).toBe(200)
    expect(mockSeller.balanceIdr).toBe(before + t.order.cost)
    // The tracking of this one does not show it was cancelled before pickup: Mengantar skips the delete, for good.
    const inv = await readyInv(t)
    expect((await appPost(`/shipments/${inv}/dispatch`, t.cookie, {})).status).toBe(200)
    const kept = [...mockCreated.values()].find((o) => o.destinationMark === inv.toUpperCase())!
    Object.assign(kept, { status: "CANCELED", statusCategory: "CANCELED" })
    await t.vault.pollStatus(t.tenantId)
    expect(await save(t, body)).toEqual([409, "KEY_OTHER_ACCOUNT"])
    expect(await cancel(kept)).toBe(409)
    expect(await save(t, body)).toEqual([200, "ok"])
  })

  it("of the same account is saved, whatever else is open: one order it can read is enough, also one deleted in Seller Web", async () => {
    const t = await shippingGerai("kunciakunsama")
    t.order.isDeleted = true
    await run(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown' WHERE slug = ?", await readyInv(t))
    expect(await save(t, await withCode(t.cookie, "KUNCI-BARU-5678"))).toEqual([200, "ok"])
  })

  it("waits for a parcel whose outcome is unknown, but only as long as the stored key works", async () => {
    const t = await shippingGerai("kuncibelumpasti")
    await run(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown'")
    const body = await withCode(t.cookie, "KUNCI-BARU-5678")
    expect(await save(t, body)).toEqual([409, "SHIPMENT_UNRESOLVED"])
    mockRejectedKeys.add(OLD)
    expect(await save(t, body)).toEqual([200, "ok"])
  })

  it("never leaves the gerai without a working key: with the stored one refused, any key Mengantar accepts is saved", async () => {
    const t = await shippingGerai("kuncimati")
    mockForeignKeys.add("KUNCI-AKUN-LAIN-1")
    const body = await withCode(t.cookie, "KUNCI-AKUN-LAIN-1")
    mockRejectedKeys.add(OLD) // after the code was sent
    expect(await save(t, body)).toEqual([200, "ok"])
    // The usual way: a key regenerated in Seller Web ends the stored one at once, so the new one needs no code.
    mockRejectedKeys.add("KUNCI-AKUN-LAIN-1")
    expect(await save(t, { apiKey: "KUNCI-BARU-5678" })).toEqual([200, "ok"])
  })

  it("replaces the Webhook Secret too: an active webhook asks for it and the hourly check takes over; the same key changes nothing", async () => {
    const t = await shippingGerai("kuncihook")
    const { url } = await configureWebhook(t.cookie)
    expect((await deliver(url, { cnote_no: "X", status_category: "ON DELIVERY" })).status).toBe(200)
    const daily = Date.now() + 24 * 3600_000
    await run(t, "INSERT INTO vault_timers (name, due_at) VALUES ('status_poll', ?1) ON CONFLICT (name) DO UPDATE SET due_at = ?1", daily)
    const state = async () => ({
      hook: (await run<{ v: string }>(t, "SELECT webhook_state AS v FROM mengantar_connections"))[0]!.v,
      poll: (await run<{ v: number }>(t, "SELECT due_at AS v FROM vault_timers WHERE name = 'status_poll'"))[0]!.v,
    })
    expect(await save(t, await withCode(t.cookie, OLD))).toEqual([200, "ok"])
    expect(await state()).toEqual({ hook: "active", poll: daily })
    expect(await save(t, await withCode(t.cookie, "KUNCI-BARU-5678"))).toEqual([200, "ok"])
    const after = await state()
    expect(after.hook).toBe("secret_mismatch")
    expect(after.poll).toBeLessThanOrEqual(Date.now() + 3600_000)
    // Should the old secret still fit after all, the next delivery says so.
    expect((await deliver(url, { cnote_no: "X", status_category: "ON DELIVERY" })).status).toBe(200)
    expect((await state()).hook).toBe("active")
  })
})
