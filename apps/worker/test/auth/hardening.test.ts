// Account entry hardening (security review 2026-12-25, SEC-A01 to SEC-A12; spec 05 §2). Synthetic data only.
import { env, exports } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { confirmEmailChange, requestEmailChange } from "../../src/auth/account"
import { acceptInvitation, completeSignup, createInvitation, login, requestPasswordReset, requestSignupOtp, resetPassword, verifySignupOtp } from "../../src/auth/flows"
import { hashPassword, passwordProblem } from "../../src/auth/password"
import type { DeviceInput } from "../../src/auth/session"
import * as throttle from "../../src/auth/throttle"
import { hotp, stepAt } from "../../src/auth/totp"
import { confirmOpsCall, ownerApi } from "../../src/api/owner"
import { checkTurnstile, verifyTurnstile } from "../../src/auth/turnstile"
import { decryptString } from "../../src/crypto/aead"
import { emailHash } from "../../src/email/outbox"
import type { AppError } from "../../src/http/envelope"
import { SESSION_ENDED } from "../../../web-app/src/lib/return-path"
import { APP, appUser, OWNER } from "../onboarding/helpers"

const MIN = 60_000
const HOUR = 60 * MIN
const PASSWORD = "pemilik-kuat-1" // of `appUser`
const ADMIN_PASSWORD = "admin-kuat-123"
let n = 0
const ip = () => `ip-${++n}`
const device = (hash = `dev-${++n}`): DeviceInput => ({ hash, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/150" })
const hashOf = (email: string) => emailHash(env.AUTH_SESSION_PEPPER, email)
const count = async (sql: string, ...params: unknown[]) => (await env.DB.prepare(sql).bind(...params).first<{ n: number }>())!.n
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!
async function mailTo(template: string, email: string): Promise<{ code: string; link: string }> {
  const row = await env.DB.prepare("SELECT payload_encrypted FROM email_outbox WHERE template_id = ? AND to_email_hash = ? AND payload_encrypted IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(template, await hashOf(email)).first<{ payload_encrypted: string }>()
  return JSON.parse(await decryptString(env.KEK_SECRET, row!.payload_encrypted, "email"))
}
/** The outcome of each promise: "ok", or the refusal's status. */
const outcomes = async (ps: Promise<unknown>[]) =>
  (await Promise.all(ps.map((p) => p.then(() => "ok" as const, (e: unknown) => (e as AppError).status ?? String(e)))))
const tally = (xs: unknown[]) => xs.reduce<Record<string, number>>((m, x) => ({ ...m, [String(x)]: (m[String(x)] ?? 0) + 1 }), {})
const refusal = async (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e as AppError).code)

const post = (base: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
  exports.default.fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: new URL(base).origin, "cf-connecting-ip": "203.0.113.180", ...headers }, body: JSON.stringify(body) })
const app = (path: string, body: unknown, headers?: Record<string, string>) => post(`${APP}/api/app`, path, body, headers)
const owner = (path: string, body: unknown, headers?: Record<string, string>) => post(`${OWNER}/api/owner`, path, body, headers)
const ownerGet = (path: string, cookie: string) => exports.default.fetch(`${OWNER}/api/owner${path}`, { headers: { cookie } })

async function makeAdmin(email: string) {
  const id = crypto.randomUUID()
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at) VALUES (?1, ?2, 'Admin Uji', ?3, 'active', 1, 1, 1, 1)").bind(id, email, await hashPassword(ADMIN_PASSWORD, env.AUTH_SESSION_PEPPER)),
    env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) VALUES (?, 'pending', 'active', 1, 1)").bind(id),
  ])
  return id
}
const ownerLogin = async (email: string, extra: Record<string, string> = {}) => {
  const r = await owner("/auth/login", { email, password: ADMIN_PASSWORD, turnstileToken: "ok" }, extra)
  expect(r.status).toBe(200)
  return cookieOf(r)
}
/** An enrolled Super Admin: the console cookie after the second factor, the secret and the recovery codes. */
async function enrolled(email: string) {
  const id = await makeAdmin(email)
  const aal1 = await ownerLogin(email)
  const { secret } = ((await (await owner("/auth/totp/enrol", {}, { cookie: aal1 })).json()) as { data: { secret: string } }).data
  const verified = await owner("/auth/totp/verify", { code: await hotp(secret, stepAt(Date.now())) }, { cookie: aal1 })
  expect(verified.status).toBe(200)
  const { recoveryCodes } = ((await verified.json()) as { data: { recoveryCodes: string[] } }).data
  return { id, aal1, cookie: cookieOf(verified), secret, codes: recoveryCodes }
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM auth_throttle").run()
})

describe("SEC-A01: a try is taken before the comparison", () => {
  it("TOTP and recovery codes: of 20 wrong ones at once five are compared, then both are locked", async () => {
    const a = await enrolled("keras-totp@contoh.test")
    const s = await ownerLogin("keras-totp@contoh.test")
    const wrong = (i: number) => (i % 2 ? owner("/auth/totp/verify", { code: "000001" }, { cookie: s }) : owner("/auth/totp/recovery", { code: "AAAA-AAAA" }, { cookie: s }))
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => wrong(i).then((r) => r.status)))
    expect(tally(res)).toEqual({ 400: 5, 429: 15 })
    expect((await owner("/auth/totp/verify", { code: await hotp(a.secret, stepAt(Date.now()) + 1) }, { cookie: s })).status).toBe(429)
    expect((await owner("/auth/totp/recovery", { code: a.codes[0] }, { cookie: s })).status).toBe(429)
    expect(await count("SELECT COUNT(*) AS n FROM super_admin_recovery_codes WHERE user_id = ? AND used_at IS NULL", a.id)).toBe(8)
  })

  it("sign-up code: of 20 wrong ones at once five are compared, and the right one no longer works", async () => {
    const email = "keras-daftar@contoh.test"
    const now = Date.now()
    const { otpId } = await requestSignupOtp(env, { email, ipHash: ip(), origin: APP, now })
    const { code } = await mailTo("signup_otp", email)
    const wrong = code === "000000" ? "111111" : "000000"
    const verify = (c: string) => verifySignupOtp(env, { otpId, code: c, ipHash: ip(), now })
    expect(tally(await outcomes(Array.from({ length: 20 }, () => verify(wrong))))).toEqual({ 400: 4, 429: 16 })
    expect(await env.DB.prepare("SELECT attempts, consumed_at FROM email_otps WHERE id = ?").bind(otpId).first()).toEqual({ attempts: 5, consumed_at: null })
    expect(await outcomes([verify(code)])).toEqual([429])
  })

  it("sign-up code: two right ones at once give one ticket", async () => {
    const email = "keras-daftar2@contoh.test"
    const now = Date.now()
    const { otpId } = await requestSignupOtp(env, { email, ipHash: ip(), origin: APP, now })
    const { code } = await mailTo("signup_otp", email)
    expect(tally(await outcomes([1, 2].map(() => verifySignupOtp(env, { otpId, code, ipHash: ip(), now }))))).toEqual({ ok: 1, 400: 1 })
    // The right code took no try from the address.
    expect(await count("SELECT COALESCE(SUM(count), 0) AS n FROM auth_throttle WHERE key LIKE 'otp-wrong:%'")).toBeLessThanOrEqual(1)
  })

  it("email-change code: of 20 wrong ones at once five are compared, and the right one no longer works", async () => {
    const u = await appUser("keras-ubah@contoh.test")
    const now = Date.now()
    const { otpId } = await requestEmailChange(env, u.id, { email: "keras-ubah-baru@contoh.test", password: PASSWORD }, ip(), now)
    const { code } = await mailTo("email_change_otp", "keras-ubah-baru@contoh.test")
    const wrong = code === "000000" ? "111111" : "000000"
    const confirm = (c: string) => confirmEmailChange(env, u.id, "", { otpId, code: c }, ip(), now)
    expect(tally(await outcomes(Array.from({ length: 20 }, () => confirm(wrong))))).toEqual({ 400: 4, 429: 16 })
    expect(await outcomes([confirm(code)])).toEqual([429])
    expect((await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(u.id).first<{ email: string }>())!.email).toBe("keras-ubah@contoh.test")
  })

  const signIn = (email: string, password: string, now = Date.now()) => login(env, { email, password, ctx: "app", ipHash: ip(), device: device(), origin: APP, now })
  it("password: exactly 10 wrong tries, one after another or 25 at once; then locked for 15 minutes", async () => {
    await appUser("keras-sandi@contoh.test")
    const now = Date.now()
    for (let i = 0; i < 10; i++) expect(await outcomes([signIn("keras-sandi@contoh.test", "salah-sekali-1", now)]), `try ${i + 1}`).toEqual([401])
    expect(await outcomes([signIn("keras-sandi@contoh.test", PASSWORD, now)])).toEqual([429])
    expect(await outcomes([signIn("keras-sandi@contoh.test", PASSWORD, now + 15 * MIN + 1)])).toEqual(["ok"])

    await appUser("keras-sandi2@contoh.test")
    expect(tally(await outcomes(Array.from({ length: 25 }, () => signIn("keras-sandi2@contoh.test", "salah-sekali-1", now))))).toEqual({ 401: 10, 429: 15 })
    expect(await outcomes([signIn("keras-sandi2@contoh.test", PASSWORD, now)])).toEqual([429])
  })

  it("password: 25 requests at once with the right password all get in, also with nine wrong tries before", async () => {
    await appUser("keras-benar@contoh.test")
    const now = Date.now()
    for (let i = 0; i < 9; i++) await signIn("keras-benar@contoh.test", "salah-sekali-1", now).catch(() => undefined)
    expect(tally(await outcomes(Array.from({ length: 25 }, () => signIn("keras-benar@contoh.test", PASSWORD, now))))).toEqual({ ok: 25 })
    expect(await count("SELECT COUNT(*) AS n FROM auth_throttle WHERE key LIKE 'login-fail:%' OR key LIKE 'login-lock:%'")).toBe(0)
  })

  it("accepting an invitation spends the same 10 password tries, also at once", async () => {
    const o = await appUser("keras-pengundang@contoh.test")
    await appUser("keras-diundang@contoh.test")
    await env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('keras-t', 'keras-t', 'Keras', 'active', 1, 1)").run()
    const now = Date.now()
    await createInvitation(env, { tenantId: "keras-t", tenantName: "Keras", inviterId: o.id, inviterName: "Ani", email: "keras-diundang@contoh.test", origin: APP, now })
    const token = (await mailTo("kasir_invite", "keras-diundang@contoh.test")).link.split("#")[1]
    const accept = (password: string) => acceptInvitation(env, { token, name: "", password, device: device(), now, ipHash: ip(), origin: APP })
    expect(tally(await outcomes(Array.from({ length: 20 }, () => accept("salah-sekali-1"))))).toEqual({ 401: 10, 429: 10 })
    expect(await outcomes([accept(PASSWORD), signIn("keras-diundang@contoh.test", PASSWORD, now)])).toEqual([429, 429])
  })

  it("code checks are limited per network: 30 in 15 minutes for sign-up, email change and the second factor", async () => {
    const u = await appUser("keras-jaringan@contoh.test")
    await makeAdmin("keras-jaringan-sa@contoh.test")
    const sa = await ownerLogin("keras-jaringan-sa@contoh.test")
    const otpId = crypto.randomUUID()
    const calls: [string, () => Promise<Response>][] = [
      ["signup", () => app("/auth/signup/verify", { otpId, code: "123456" })],
      ["email-change", () => app("/account/email/confirm", { otpId, code: "123456" }, { cookie: u.cookie })],
      ["totp", () => owner("/auth/totp/verify", { code: "123456" }, { cookie: sa })],
    ]
    for (const [kind, call] of calls) {
      expect((await call()).status, kind).toBeLessThan(429)
      const key = (await env.DB.prepare("SELECT key FROM auth_throttle WHERE key LIKE ? || '-verify-ip:%'").bind(kind).first<{ key: string }>())!.key
      await env.DB.prepare("UPDATE auth_throttle SET count = 30 WHERE key = ?").bind(key).run()
      expect((await call()).status, kind).toBe(429)
    }
  })

  it("a full budget nobody finishes is refused after the wait, never compared", async () => {
    const now = Date.now()
    const tries: throttle.Tries = { key: "keras-macet", lockKey: "keras-macet-lock", limit: 1, windowMs: 15 * MIN }
    expect(await throttle.takeTry(env.DB, tries, now)).toEqual({ count: 1 })
    expect(await throttle.takeTry(env.DB, tries, now)).toEqual({ retryAfterMs: 15 * MIN })
  })
})

describe("SEC-A02: tokens stay out of addresses", () => {
  it("both workspaces send at most their origin as Referer; emailed links carry the token in the fragment; the API takes it in the body", async () => {
    for (const base of [APP, OWNER]) expect((await exports.default.fetch(`${base}/masuk`)).headers.get("referrer-policy")).toBe("strict-origin")
    await appUser("keras-tautan@contoh.test")
    await requestPasswordReset(env, { email: "keras-tautan@contoh.test", ipHash: ip(), device: device(), origin: APP, now: Date.now() })
    expect((await mailTo("password_reset", "keras-tautan@contoh.test")).link).toMatch(new RegExp(`^${APP}/atur-sandi#[A-Za-z0-9_-]{43}$`))
    const token = "a".repeat(43)
    expect((await exports.default.fetch(`${APP}/api/app/auth/invitations/${token}`)).status).toBe(404)
    expect((await app(`/auth/invitations/${token}/accept`, { password: PASSWORD })).status).toBe(404)
    const inspected = await app("/auth/invitations/inspect", { token })
    expect([inspected.status, ((await inspected.json()) as { error: { code: string } }).error.code]).toEqual([400, "INVITE_INVALID"])
  })
})

describe("SEC-A03: a Super Admin on app. touches nothing of the console", () => {
  it("no profile change, and `all: true` ends app sessions only", async () => {
    const a = await enrolled("keras-host@contoh.test")
    const signIn = async () => cookieOf(await app("/auth/login", { email: "keras-host@contoh.test", password: ADMIN_PASSWORD, turnstileToken: "ok" }))
    const cookie = await signIn()
    await signIn()
    const profile = await app("/account/profile", { name: "Bukan Admin", phone: "081234567890" }, { cookie })
    expect([profile.status, ((await profile.json()) as { error: { code: string } }).error.code]).toEqual([403, "SUPER_ADMIN_ACCOUNT"])
    expect(await env.DB.prepare("SELECT name, phone FROM users WHERE id = ?").bind(a.id).first()).toEqual({ name: "Admin Uji", phone: null })
    const revoked = await app("/account/sessions/revoke", { all: true }, { cookie })
    expect(await revoked.json()).toEqual({ ok: true, data: { revoked: 1 } })
    expect((await ownerGet("/auth/me", a.cookie)).status).toBe(200)
    // The console still ends both.
    const all = await owner("/account/sessions/revoke", { allOthers: true }, { cookie: a.cookie })
    expect(await all.json()).toEqual({ ok: true, data: { revoked: 1 } })
    expect((await exports.default.fetch(`${APP}/api/app/auth/me`, { headers: { cookie } })).status).toBe(401)
  })
})

describe("SEC-A06: the console session after the second factor is a new one", () => {
  const row = (id: string) => env.DB.prepare("SELECT aal, created_at, expires_at, absolute_expires_at, device_hash FROM sessions WHERE user_id = ? AND host_context = 'owner' AND revoked_at IS NULL").bind(id).all<{ aal: string; absolute_expires_at: number }>()
  it("TOTP: the token from before it opens nothing, the start, end and device stay", async () => {
    const id = await makeAdmin("keras-sesi@contoh.test")
    const aal1 = await ownerLogin("keras-sesi@contoh.test")
    const { secret } = ((await (await owner("/auth/totp/enrol", {}, { cookie: aal1 })).json()) as { data: { secret: string } }).data
    await env.DB.prepare("UPDATE sessions SET expires_at = expires_at - 3600000, absolute_expires_at = absolute_expires_at - 3600000, created_at = created_at - 3600000 WHERE user_id = ?").bind(id).run()
    const before = (await row(id)).results
    const verify = async () => owner("/auth/totp/verify", { code: await hotp(secret, stepAt(Date.now())) }, { cookie: aal1 })
    const res = await verify()
    expect(res.status).toBe(200)
    const set = res.headers.get("set-cookie")!
    expect(set).toMatch(/^dev_ge_owner=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=(\d+)$/)
    expect(Number(/Max-Age=(\d+)/.exec(set)![1])).toBeLessThanOrEqual(11 * 3600)
    expect(cookieOf(res)).not.toBe(aal1)
    expect((await ownerGet("/auth/me", aal1)).status).toBe(401)
    expect((await ownerGet("/auth/me", cookieOf(res))).status).toBe(200)
    expect((await row(id)).results).toEqual([{ ...before[0]!, aal: "aal2" }])
    expect((await verify()).status).toBe(401)
  })

  it("recovery code: the same", async () => {
    const a = await enrolled("keras-pulih@contoh.test")
    const aal1 = await ownerLogin("keras-pulih@contoh.test")
    const res = await owner("/auth/totp/recovery", { code: a.codes[0] }, { cookie: aal1 })
    expect(res.status).toBe(200)
    expect((await ownerGet("/auth/me", aal1)).status).toBe(401)
    expect((await ownerGet("/auth/me", cookieOf(res))).status).toBe(200)
  })

  it("one session is stepped up once: of several second factors at once one gets the new token", async () => {
    const a = await enrolled("keras-serentak@contoh.test")
    const aal1 = await ownerLogin("keras-serentak@contoh.test")
    const res = await Promise.all(a.codes.slice(0, 4).map((code) => owner("/auth/totp/recovery", { code }, { cookie: aal1 }).then((r) => r.status)))
    expect(tally(res)).toEqual({ 200: 1, 401: 3 })
    // The first session of `enrolled` and the one stepped up.
    expect(await count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND aal = 'aal2' AND revoked_at IS NULL", a.id)).toBe(2)
  })

  it("recovery with a lost phone: of two at once the loser does not end the winner's session", async () => {
    const a = await enrolled("keras-hilang@contoh.test")
    const aal1 = await ownerLogin("keras-hilang@contoh.test")
    const res = await Promise.all(a.codes.slice(0, 4).map((code) => owner("/auth/totp/recovery", { code, resetTotp: true }, { cookie: aal1 })))
    expect(tally(res.map((r) => r.status))).toEqual({ 200: 1, 401: 3 })
    expect((await ownerGet("/auth/me", cookieOf(res.find((r) => r.status === 200)!))).status).toBe(200)
    // The browser from before the lost phone is signed out.
    expect((await ownerGet("/auth/me", a.cookie)).status).toBe(401)
  })

  it("the right TOTP code sent 12 times at once signs in once and leaves the second factor open", async () => {
    const id = await makeAdmin("keras-klik@contoh.test")
    const aal1 = await ownerLogin("keras-klik@contoh.test")
    const { secret } = ((await (await owner("/auth/totp/enrol", {}, { cookie: aal1 })).json()) as { data: { secret: string } }).data
    const code = await hotp(secret, stepAt(Date.now()))
    const res = await Promise.all(Array.from({ length: 12 }, () => owner("/auth/totp/verify", { code }, { cookie: aal1 }).then((r) => r.status)))
    expect(res.filter((s) => s === 200)).toHaveLength(1)
    expect(await count("SELECT COALESCE(SUM(count), 0) AS n FROM auth_throttle WHERE key = ?", `totp-fail:${id}`)).toBe(0)
    expect(await count("SELECT COUNT(*) AS n FROM auth_throttle WHERE key LIKE 'totp-lock:%' AND locked_until > 0")).toBe(0)
    // Sent again later it opens nothing and locks nobody out.
    const again = await ownerLogin("keras-klik@contoh.test")
    for (let i = 0; i < 6; i++) expect((await owner("/auth/totp/verify", { code }, { cookie: again })).status).toBe(400)
    expect(await count("SELECT COALESCE(SUM(count), 0) AS n FROM auth_throttle WHERE key = ?", `totp-fail:${id}`)).toBe(0)
  })

  it("signing in again on the same browser ends the console session it carried; another browser's stays", async () => {
    const a = await enrolled("keras-ulang@contoh.test")
    await ownerLogin("keras-ulang@contoh.test")
    expect((await ownerGet("/auth/me", a.cookie)).status).toBe(200)
    await ownerLogin("keras-ulang@contoh.test", { cookie: a.cookie })
    expect((await ownerGet("/auth/me", a.cookie)).status).toBe(401)
  })
})

describe("SEC-A07: at most 10 emails to one address in 24 hours", () => {
  const T = Date.now()
  it.each(["signup", "reset", "change"] as const)("%s", async (kind) => {
    const target = `keras-banjir-${kind}@contoh.test`
    // The email change: several free accounts aim at one mailbox.
    const users = kind === "change" ? await Promise.all([0, 1, 2, 3].map((i) => appUser(`keras-pengirim${i}@contoh.test`))) : []
    if (kind === "reset") await appUser(target)
    const send = (i: number, now: number, network = ip()) =>
      kind === "signup" ? requestSignupOtp(env, { email: target, ipHash: network, origin: APP, now }) : kind === "reset" ? requestPasswordReset(env, { email: target, ipHash: network, device: device(), origin: APP, now }) : requestEmailChange(env, users[i % 4]!.id, { email: target, password: PASSWORD }, network, now)
    const mails = async () => count("SELECT COUNT(*) AS n FROM email_outbox WHERE to_email_hash = ? AND template_id IN ('signup_otp', 'password_reset', 'email_change_otp')", await hashOf(target))
    for (let i = 0; i < 10; i++) expect(await outcomes([send(i, T + i * 16 * MIN)]), `${kind} ${i + 1}`).toEqual(["ok"])
    const refused = (await send(10, T + 170 * MIN).catch((e: unknown) => e)) as AppError
    expect(refused.status).toBe(429)
    expect(refused.userMessage).toBe(`Terlalu banyak permintaan ${kind === "reset" ? "tautan" : "kode"}. Coba lagi dalam 22 jam.`)
    expect(await mails()).toBe(10)
    expect(await outcomes([send(11, T + 24 * HOUR + 1)])).toEqual(["ok"])
  })

  it("the email change counts in the network's 10 an hour too", async () => {
    const network = ip()
    for (let i = 0; i < 10; i++) await requestSignupOtp(env, { email: `keras-net${i}@contoh.test`, ipHash: network, origin: APP, now: T })
    const u = await appUser("keras-net-ubah@contoh.test")
    expect(await outcomes([requestEmailChange(env, u.id, { email: "keras-net-baru@contoh.test", password: PASSWORD }, network, T)])).toEqual([429])
  })
})

describe("SEC-A08: a Turnstile token counts only on the host it was solved on", () => {
  const siteverify = (body: unknown) => (async () => Response.json(body)) as unknown as typeof fetch
  it("another host's token is refused; the test secrets answer example.com and still pass", async () => {
    const check = (hostname: unknown, host = "owner.geraiexpress.com", secret = "0x4AAAAAAA-secret") => verifyTurnstile(secret, "t", null, host, siteverify({ success: true, hostname }))
    expect(await check("owner.geraiexpress.com")).toBe(true)
    expect(await check("OWNER.geraiexpress.com.")).toBe(true)
    for (const other of ["app.geraiexpress.com", "app-staging.geraiexpress.com", "toko.geraimitra.com", "", undefined]) expect(await check(other), String(other)).toBe(false)
    expect(await check("example.com", "app.geraiexpress.com", "1x0000000000000000000000000000000AA")).toBe(true)
    expect(await check("example.com")).toBe(false)
    expect(await verifyTurnstile("0x4AAAAAAA-secret", "t", null, "a.test", siteverify({ success: false, hostname: "a.test" }))).toBe(false)
  })

  it("the host comes from the request: a gerai's own domain and a port work", async () => {
    const live = { GX_ENV: "production", TURNSTILE_SITE_KEY: "0x4AAAAAAA-site", TURNSTILE_SECRET_KEY: "0x4AAAAAAA-secret" } as unknown as Env
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ success: true, hostname: "kirim.toko-contoh.test" }))
    try {
      expect(await checkTurnstile(live, "t", new Request("https://kirim.toko-contoh.test/kirim", { method: "POST" }))).toBe(true)
      expect(await checkTurnstile(live, "t", new Request("https://kirim.toko-contoh.test:8787/", { method: "POST" }))).toBe(true)
      expect(await checkTurnstile(live, "t", new Request("https://app.geraiexpress.com/api/app/auth/login", { method: "POST" }))).toBe(false)
    } finally {
      spy.mockRestore()
    }
  })
})

describe("SEC-A09: passwords that are easy to guess", () => {
  it("refuses blanks, brand words and the most common ones", () => {
    for (const bad of [" \t \t \t \t", "        ", "        ".replace(/ /g, "\u00a0"), "1234 5678", "12-34-56-78-90", "Pass-word!9", "11223344", "87654321", "qwerty123", "admin123", "bismillah", "Indonesia", "rahasia123", "Rahasia-123", "sayangku", "iloveyou", "persib1933", "123sayang", "1q2w3e4r"]) expect(passwordProblem(bad), JSON.stringify(bad)).toBe("Kata sandi terlalu mudah ditebak.")
    for (const brand of ["geraiexpress", "Gerai Express 2026!", "mengantar123", "toko-geraimitra-1"]) expect(passwordProblem(brand), brand).toMatch(/nama GeraiExpress, GeraiMitra, atau Mengantar/)
    for (const good of ["rahasia-gerai-2026", "sandi-kuat-baru-1", "kucing makan 7 ikan", "Tebet-Barat-14b"]) expect(passwordProblem(good), good).toBeNull()
  })

  it("an account that already has such a password still signs in", async () => {
    const id = crypto.randomUUID()
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at) VALUES (?, 'keras-lama@contoh.test', 'Lama', ?, 'active', 1, 1, 1, 1)").bind(id, await hashPassword("rahasia123", env.AUTH_SESSION_PEPPER)).run()
    expect((await app("/auth/login", { email: "keras-lama@contoh.test", password: "rahasia123", turnstileToken: "ok" })).status).toBe(200)
  })
})

describe("SEC-A10: the API reference page", () => {
  it("runs one pinned script, checked by its hash, and is never framed", async () => {
    const r = await exports.default.fetch(`${APP}/api/v1/docs`)
    const csp = r.headers.get("content-security-policy")!
    const script = /script-src ([^;]*);/.exec(csp)![1]!
    expect(script).toBe("https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.25.0/dist/browser/standalone.js")
    expect(csp).toContain("frame-ancestors 'none'")
    expect([r.headers.get("x-content-type-options"), r.headers.get("referrer-policy"), r.headers.get("x-frame-options")]).toEqual(["nosniff", "no-referrer", "DENY"])
    expect(await r.text()).toMatch(new RegExp(`<script src="${script.replaceAll(".", "\\.")}" integrity="sha384-[A-Za-z0-9+/]{64}" crossorigin="anonymous"></script>`))
  })
})

describe("SEC-A11: only the request that used up the token has an effect", () => {
  /** `env` whose database runs `before` right before the first batch that contains the given statement. */
  function racing(match: string, before: () => Promise<unknown>) {
    let done = false
    const texts = new WeakMap<object, string>()
    const DB = new Proxy(env.DB, {
      get(db, key) {
        if (key === "prepare") return (sql: string) => {
          const st = db.prepare(sql)
          const bind = st.bind.bind(st)
          st.bind = (...v: unknown[]) => {
            const b = bind(...v)
            texts.set(b, sql)
            return b
          }
          return st
        }
        if (key === "batch") return async (stmts: D1PreparedStatement[]) => {
          if (!done && stmts.some((x) => texts.get(x)?.includes(match))) {
            done = true
            await before()
          }
          return db.batch(stmts)
        }
        const v = Reflect.get(db, key) as unknown
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(db) : v
      },
    })
    return { ...env, DB } as unknown as Env
  }
  const live = (userId: string) => count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL", userId)
  const passwordOf = async (id: string) => (await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(id).first<{ password_hash: string }>())!.password_hash

  it("reset link: used or expired in between changes no password and ends no session", async () => {
    for (const end of ["consumed_at = 5", "expires_at = 5"]) {
      const email = `keras-reset-${end.slice(0, 7)}@contoh.test`
      const u = await appUser(email)
      const now = Date.now()
      await requestPasswordReset(env, { email, ipHash: ip(), device: device(), origin: APP, now })
      const token = (await mailTo("password_reset", email)).link.split("#")[1]
      const before = [await live(u.id), await passwordOf(u.id)]
      await throttle.lock(env.DB, `login-lock:${await hashOf(email)}`, now + HOUR, now).run()
      const e = racing("UPDATE password_resets SET consumed_at", () => env.DB.prepare(`UPDATE password_resets SET ${end} WHERE user_id = ?`).bind(u.id).run())
      expect(await refusal(resetPassword(e, { token, password: "sandi-baru-kuat-2", now })), end).toBe("RESET_INVALID")
      expect([await live(u.id), await passwordOf(u.id)]).toEqual(before)
      expect(await throttle.lockedUntil(env.DB, `login-lock:${await hashOf(email)}`, now)).toBe(now + HOUR)
    }
  })

  it("email change: the losing one of two browsers ends no session of the winner; a replaced code changes nothing", async () => {
    for (const end of ["consumed_at = 5", "expires_at = 5"]) {
      const tag = end.slice(0, 7)
      const u = await appUser(`keras-kode-${tag}@contoh.test`)
      const now = Date.now()
      const { otpId } = await requestEmailChange(env, u.id, { email: `keras-kode-baru-${tag}@contoh.test`, password: PASSWORD }, ip(), now)
      const { code } = await mailTo("email_change_otp", `keras-kode-baru-${tag}@contoh.test`)
      const before = await live(u.id)
      expect(before).toBeGreaterThan(0)
      const e = racing("UPDATE users SET email", () => env.DB.prepare(`UPDATE email_otps SET ${end} WHERE id = ?`).bind(otpId).run())
      expect(await refusal(confirmEmailChange(e, u.id, "sesi-lain", { otpId, code }, ip(), now)), end).toBe("OTP_INVALID")
      expect(await live(u.id)).toBe(before)
      expect((await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(u.id).first<{ email: string }>())!.email).toBe(`keras-kode-${tag}@contoh.test`)
    }
  })

  it("sign-in: a password changed while it is compared opens no session, on both hosts", async () => {
    for (const ctx of ["app", "owner"] as const) {
      const email = `keras-balap-${ctx}@contoh.test`
      const u = await appUser(email)
      // The console opens a session only for an active Super Admin row (same statement as the password proof).
      if (ctx === "owner") await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) VALUES (?, 'pending', 'active', 1, 1)").bind(u.id).run()
      const before = await live(u.id)
      const sign = (e: Env) => login(e, { email, password: PASSWORD, ctx, ipHash: ip(), device: device(), origin: APP, now: Date.now(), isSuperAdmin: async () => true })
      const change = (to: string) => env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(to, u.id).run()
      const old = await passwordOf(u.id)
      expect(await refusal(sign(racing("INSERT INTO sessions", () => change("lain")) as Env)), ctx).toBe("LOGIN_FAILED")
      expect(await live(u.id)).toBe(before)
      await change(old)
      await sign(env)
      expect(await live(u.id)).not.toBe(before)
    }
  })

  it("invitation: a password changed or an account blocked while it is accepted joins no gerai and opens no session", async () => {
    const o = await appUser("keras-undang3@contoh.test")
    await env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('keras-t3', 'keras-t3', 'Keras', 'active', 1, 1)").run()
    const u = await appUser("keras-ikut@contoh.test")
    const before = await live(u.id)
    const accept = (e: Env, token: string) => acceptInvitation(e, { token, name: null, password: PASSWORD, device: device(), now: Date.now(), ipHash: ip(), origin: APP })
    await createInvitation(env, { tenantId: "keras-t3", tenantName: "Keras", inviterId: o.id, inviterName: "Ani", email: "keras-ikut@contoh.test", origin: APP, now: Date.now() })
    const token = (await mailTo("kasir_invite", "keras-ikut@contoh.test")).link.split("#")[1]!
    const old = await passwordOf(u.id)
    const members = () => count("SELECT COUNT(*) AS n FROM tenant_members WHERE tenant_id = 'keras-t3'")
    for (const change of ["password_hash = 'lain'", "status = 'disabled'"]) {
      const e = racing("UPDATE invitations SET consumed_at", () => env.DB.prepare(`UPDATE users SET ${change} WHERE id = ?`).bind(u.id).run())
      expect(await refusal(accept(e as Env, token)), change).toBe("LOGIN_FAILED")
      expect([await members(), await live(u.id)], change).toEqual([0, before])
      await env.DB.prepare("UPDATE users SET password_hash = ?, status = 'active' WHERE id = ?").bind(old, u.id).run()
    }
    // The refusals used nothing up. A change right before the session still opens none.
    const late = racing("INSERT INTO sessions", () => env.DB.prepare("UPDATE users SET password_hash = 'lain' WHERE id = ?").bind(u.id).run())
    expect(await refusal(accept(late as Env, token))).toBe("LOGIN_FAILED")
    expect([await members(), await live(u.id)]).toEqual([1, before])
  })

  it("sign-up ticket and invitation that expire in between create no account and no membership", async () => {
    const now = Date.now()
    const { otpId } = await requestSignupOtp(env, { email: "keras-tiket@contoh.test", ipHash: ip(), origin: APP, now })
    const { ticket } = await verifySignupOtp(env, { otpId, code: (await mailTo("signup_otp", "keras-tiket@contoh.test")).code, ipHash: ip(), now })
    const late = racing("SET ticket_hash = NULL", () => env.DB.prepare("UPDATE email_otps SET ticket_expires_at = 5 WHERE id = ?").bind(otpId).run())
    expect(await refusal(completeSignup(late, { ticket, name: "Ani", password: "sandi-baru-kuat-2", device: device(), now }))).toBe("SIGNUP_TICKET_INVALID")

    const o = await appUser("keras-undang2@contoh.test")
    await env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('keras-t2', 'keras-t2', 'Keras', 'active', 1, 1)").run()
    await createInvitation(env, { tenantId: "keras-t2", tenantName: "Keras", inviterId: o.id, inviterName: "Ani", email: "keras-telat@contoh.test", origin: APP, now })
    const token = (await mailTo("kasir_invite", "keras-telat@contoh.test")).link.split("#")[1]
    const e = racing("UPDATE invitations SET consumed_at", () => env.DB.prepare("UPDATE invitations SET expires_at = 5 WHERE tenant_id = 'keras-t2'").run())
    expect(await refusal(acceptInvitation(e, { token, name: "Budi", password: "sandi-baru-kuat-2", device: device(), now, ipHash: ip(), origin: APP }))).toBe("INVITE_INVALID")
    expect(await count("SELECT COUNT(*) AS n FROM users WHERE email IN ('keras-tiket@contoh.test', 'keras-telat@contoh.test')")).toBe(0)
    expect(await count("SELECT COUNT(*) AS n FROM tenant_members WHERE tenant_id = 'keras-t2'")).toBe(0)
  })
})

describe("SEC-A12: a reset request does the same work for every address", () => {
  it("same statements and the same number of batches with and without an account; no row and no mail without one", async () => {
    await appUser("keras-ada@contoh.test")
    const trace = async (email: string) => {
      const seen: string[] = []
      const DB = new Proxy(env.DB, {
        get(db, key) {
          if (key === "prepare") return (sql: string) => (seen.push(sql), db.prepare(sql))
          if (key === "batch") return (s: D1PreparedStatement[]) => (seen.push(`batch ${s.length}`), db.batch(s))
          return Reflect.get(db, key)
        },
      })
      await requestPasswordReset({ ...env, DB } as unknown as Env, { email, ipHash: ip(), device: device(), origin: APP, now: Date.now() })
      return seen
    }
    const known = await trace("keras-ada@contoh.test")
    const rows = () => count("SELECT (SELECT COUNT(*) FROM password_resets) + (SELECT COUNT(*) FROM email_outbox) AS n")
    const before = await rows()
    expect(await trace("keras-tiada@contoh.test")).toEqual(known)
    expect(await rows()).toBe(before)
    expect(known.at(-1)).toBe("batch 3")
  })
})

/** `env` whose database runs `before` once, right before the statement that contains `match`. */
function justBefore(match: string, before: () => Promise<unknown>): Env {
  let done = false
  const DB = new Proxy(env.DB, {
    get(db, key) {
      if (key === "prepare") return (sql: string) => {
        const st = db.prepare(sql)
        if (done || !sql.includes(match)) return st
        return { bind: (...v: unknown[]) => {
          const late = (how: "first" | "run") => async () => {
            done = true
            await before()
            return st.bind(...v)[how]()
          }
          return { first: late("first"), run: late("run") }
        } }
      }
      const v = Reflect.get(db, key) as unknown
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(db) : v
    },
  })
  return { ...env, DB } as unknown as Env
}

describe("R4 review, finding 1: a stranger's wrong passwords do not close the door of the real person", () => {
  const T = Date.now()
  const WRONG = "salah-sekali-1"
  const signIn = (email: string, password: string, d: DeviceInput, now = T, ctx: "app" | "owner" = "app") =>
    login(env, { email, password, ctx, ipHash: ip(), device: d, origin: ctx === "app" ? APP : OWNER, now, isSuperAdmin: async (id) => (await count("SELECT COUNT(*) AS n FROM super_admins WHERE user_id = ? AND status = 'active'", id)) === 1 })
  const strangers = (email: string, times = 10, now = T, ctx: "app" | "owner" = "app") => outcomes(Array.from({ length: times }, () => signIn(email, WRONG, device(), now, ctx)))
  /** The refusal as the browser sees it. */
  const answer = async (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => { const a = e as AppError; return { status: a.status, code: a.code, message: a.userMessage } })

  it("a browser the account knows still signs in while strangers hold the lock; a new browser waits", async () => {
    const email = "tamu-kenal@contoh.test"
    await appUser(email)
    const mine = device()
    expect(await outcomes([signIn(email, PASSWORD, mine)])).toEqual(["ok"])
    for (const now of [T, T + 15 * MIN + 1]) {
      expect(tally(await strangers(email, 12, now))).toEqual({ 401: 10, 429: 2 })
      expect(await outcomes([signIn(email, PASSWORD, device(), now)])).toEqual([429])
      expect(await outcomes([signIn(email, WRONG, mine, now), signIn(email, PASSWORD, mine, now)])).toEqual([401, "ok"])
    }
    // Its sign-in frees its own tries only: the strangers get no new ones.
    expect(tally(await strangers(email, 3, T + 15 * MIN + 1))).toEqual({ 429: 3 })
  })

  it("the known browser gets ten tries too, also at once, and then waits", async () => {
    const email = "tamu-sepuluh@contoh.test"
    await appUser(email)
    const mine = device()
    await signIn(email, PASSWORD, mine)
    expect(tally(await outcomes(Array.from({ length: 25 }, () => signIn(email, WRONG, mine))))).toEqual({ 401: 10, 429: 15 })
    expect(await outcomes([signIn(email, PASSWORD, mine)])).toEqual([429])
    expect(await outcomes([signIn(email, PASSWORD, mine, T + 15 * MIN + 1)])).toEqual(["ok"])
  })

  it("a device cookie opens nothing by itself and gives no tries at another account", async () => {
    const [victim, other] = ["tamu-korban@contoh.test", "tamu-lain@contoh.test"]
    await appUser(victim)
    await appUser(other)
    const theirs = device()
    await signIn(other, PASSWORD, theirs)
    expect(tally(await outcomes(Array.from({ length: 6 }, () => signIn(victim, WRONG, theirs))))).toEqual({ 401: 6 })
    // One budget with every other browser the account does not know.
    expect(tally(await strangers(victim, 6))).toEqual({ 401: 4, 429: 2 })
    expect(await outcomes([signIn(victim, PASSWORD, theirs)])).toEqual([429])
  })

  it("device cookies collected before a password change are worth one budget together; a browser used since has its own", async () => {
    const email = "tamu-kumpul@contoh.test"
    const u = await appUser(email)
    const collected = [device(), device(), device()]
    for (const d of collected) await signIn(email, PASSWORD, d, T)
    await env.DB.prepare("UPDATE users SET password_changed_at = ? WHERE id = ?").bind(T + MIN, u.id).run()
    const mine = device()
    await signIn(email, PASSWORD, mine, T + 2 * MIN)
    // Strangers without a cookie do not close the older browsers either.
    expect(tally(await strangers(email, 11, T + 3 * MIN))).toEqual({ 401: 10, 429: 1 })
    expect(tally(await outcomes(collected.flatMap((d) => Array.from({ length: 6 }, () => signIn(email, WRONG, d, T + 3 * MIN)))))).toEqual({ 401: 10, 429: 8 })
    expect(await outcomes([signIn(email, PASSWORD, collected[0]!, T + 3 * MIN), signIn(email, PASSWORD, mine, T + 3 * MIN)])).toEqual([429, "ok"])
    // Used again after the change: its own budget from now on.
    await signIn(email, PASSWORD, collected[0]!, T + 20 * MIN)
    await outcomes(Array.from({ length: 11 }, () => signIn(email, WRONG, collected[1]!, T + 21 * MIN)))
    expect(await outcomes([signIn(email, PASSWORD, collected[0]!, T + 21 * MIN)])).toEqual(["ok"])
  })

  it("the refusals are the same for a known browser, another one and an address without an account", async () => {
    const email = "tamu-sama@contoh.test"
    await appUser(email)
    const mine = device()
    await signIn(email, PASSWORD, mine)
    const cases: [string, DeviceInput][] = [[email, mine], [email, device()], ["tamu-tiada@contoh.test", device()], ["tamu-tiada2@contoh.test", mine]]
    const all = []
    for (const [to, d] of cases) {
      const seen = []
      for (let i = 0; i < 11; i++) seen.push(await answer(signIn(to, WRONG, d)))
      all.push(seen)
    }
    for (const other of all.slice(1)) expect(other).toEqual(all[0])
    expect(all[0]!.map((a) => (a as { status: number }).status)).toEqual([...Array<number>(10).fill(401), 429])
  })

  it("app. and owner. are apart: wrong passwords on one never close the other", async () => {
    await makeAdmin("tamu-admin@contoh.test")
    const at = (ctx: "app" | "owner") => outcomes([signIn("tamu-admin@contoh.test", ADMIN_PASSWORD, device(), T, ctx)])
    expect(tally(await strangers("tamu-admin@contoh.test", 11))).toEqual({ 401: 10, 429: 1 })
    expect([await at("app"), await at("owner")]).toEqual([[429], ["ok"]])
    await env.DB.prepare("DELETE FROM auth_throttle").run()
    expect(tally(await strangers("tamu-admin@contoh.test", 11, T, "owner"))).toEqual({ 401: 10, 429: 1 })
    expect([await at("owner"), await at("app")]).toEqual([[429], ["ok"]])
  })

  it("the console asks for the Super Admin right whatever the password was", async () => {
    await appUser("tamu-bukan-admin@contoh.test")
    let asked = 0
    const isSuperAdmin = async () => (asked++, false)
    for (const [email, password] of [["tamu-bukan-admin@contoh.test", PASSWORD], ["tamu-bukan-admin@contoh.test", WRONG], ["tamu-tiada3@contoh.test", WRONG]] as const)
      expect(await outcomes([login(env, { email, password, ctx: "owner", ipHash: ip(), device: device(), origin: OWNER, now: T, isSuperAdmin })])).toEqual([401])
    expect(asked).toBe(3)
  })

  it("through the routes: the device cookie of the sign-in is what keeps the door open", async () => {
    const email = "tamu-rute@contoh.test"
    await makeAdmin(email)
    const inside = await owner("/auth/login", { email, password: ADMIN_PASSWORD, turnstileToken: "ok" })
    const deviceCookie = /dev_ge_owner_device=[^;,]+/.exec(inside.headers.get("set-cookie")!)![0]
    const tryAt = async (password: string, headers?: Record<string, string>) => (await owner("/auth/login", { email, password, turnstileToken: "ok" }, headers)).status
    for (let i = 0; i < 10; i++) expect(await tryAt(WRONG)).toBe(401)
    expect(await tryAt(ADMIN_PASSWORD)).toBe(429)
    expect(await tryAt(ADMIN_PASSWORD, { cookie: deviceCookie })).toBe(200)
  })

  it("accepting an invitation in a known browser is not closed either", async () => {
    const o = await appUser("tamu-pengundang@contoh.test")
    const email = "tamu-diundang@contoh.test"
    await appUser(email)
    const mine = device()
    await signIn(email, PASSWORD, mine)
    await env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('tamu-t', 'tamu-t', 'Tamu', 'active', 1, 1)").run()
    await createInvitation(env, { tenantId: "tamu-t", tenantName: "Tamu", inviterId: o.id, inviterName: "Ani", email, origin: APP, now: T })
    const token = (await mailTo("kasir_invite", email)).link.split("#")[1]
    const accept = (d: DeviceInput) => acceptInvitation(env, { token, name: "", password: PASSWORD, device: d, now: T, ipHash: ip(), origin: APP })
    await strangers(email)
    expect(await outcomes([accept(device())])).toEqual([429])
    expect(await outcomes([accept(mine)])).toEqual(["ok"])
  })

  it("a used reset link frees the tries of the address on both hosts and in known browsers, of nobody else", async () => {
    const email = "tamu-atur@contoh.test"
    await makeAdmin(email)
    const mine = device()
    await signIn(email, ADMIN_PASSWORD, mine)
    await outcomes(Array.from({ length: 10 }, () => signIn(email, WRONG, mine)))
    await strangers(email)
    await strangers(email, 10, T, "owner")
    await strangers("tamu-tetangga@contoh.test")
    await requestPasswordReset(env, { email, ipHash: ip(), device: device(), origin: APP, now: T })
    await resetPassword(env, { token: (await mailTo("password_reset", email)).link.split("#")[1], password: "sandi-baru-kuat-2", now: T })
    const again = (d: DeviceInput, ctx: "app" | "owner") => signIn(email, "sandi-baru-kuat-2", d, T, ctx)
    expect(await outcomes([again(mine, "app"), again(device(), "app"), again(device(), "owner")])).toEqual(["ok", "ok", "ok"])
    expect(tally(await strangers("tamu-tetangga@contoh.test", 2))).toEqual({ 429: 2 })
  })

  it("reset link: strangers use up the address's ten, a known browser still gets two a day", async () => {
    const [email, other] = ["tamu-tautan@contoh.test", "tamu-tautan-lain@contoh.test"]
    await appUser(email)
    await appUser(other)
    const [mine, mine2, theirs] = [device(), device(), device()]
    await signIn(email, PASSWORD, mine)
    await signIn(email, PASSWORD, mine2)
    await signIn(other, PASSWORD, theirs)
    const ask = (d: DeviceInput, now: number, to = email) => requestPasswordReset(env, { email: to, ipHash: ip(), device: d, origin: APP, now })
    for (let i = 0; i < 10; i++) await ask(device(), T + i * 16 * MIN)
    const later = T + 170 * MIN
    const refused = await answer(ask(device(), later))
    expect(refused).toMatchObject({ status: 429 })
    expect(await answer(ask(theirs, later))).toEqual(refused)
    // Two for the address, not two for each of its browsers.
    expect(await outcomes([ask(mine, later)])).toEqual(["ok"])
    expect(await outcomes([ask(mine2, later)])).toEqual(["ok"])
    expect(await answer(ask(mine, later))).toEqual(refused)
    expect(await count("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'password_reset' AND to_email_hash = ?", await hashOf(email))).toBe(12)
  })

  it("reset link through the route: the device cookie reaches the reserve", async () => {
    const email = "tamu-tautan-rute@contoh.test"
    await appUser(email)
    const inside = await app("/auth/login", { email, password: PASSWORD, turnstileToken: "ok" })
    const deviceCookie = /dev_ge_app_device=[^;,]+/.exec(inside.headers.get("set-cookie")!)![0]
    const forgot = async (headers?: Record<string, string>) => (await app("/auth/password/forgot", { email, turnstileToken: "ok" }, headers)).status
    for (let i = 0; i < 3; i++) expect(await forgot()).toBe(200)
    expect(await forgot()).toBe(429)
    expect(await forgot({ cookie: deviceCookie })).toBe(200)
  })
})

describe("R4 review, finding 2: a code counts only for the authenticator it was checked against", () => {
  const adminRow = (id: string) => env.DB.prepare("SELECT totp_state, totp_secret_encrypted AS secret, status FROM super_admins WHERE user_id = ?").bind(id).first<{ totp_state: string; secret: string | null; status: string }>()
  const RESET = "UPDATE super_admins SET totp_secret_encrypted = NULL, totp_state = 'reset', totp_last_step = NULL WHERE user_id = ?"
  const consume = "UPDATE super_admins SET totp_last_step"

  it.each([
    ["a reset", RESET, { totp_state: "reset", secret: null, status: "active" }],
    ["a new authenticator", "UPDATE super_admins SET totp_secret_encrypted = 'baru', totp_last_step = NULL WHERE user_id = ?", { totp_state: "active", secret: "baru", status: "active" }],
    ["an ended access", "UPDATE super_admins SET status = 'disabled' WHERE user_id = ?", { totp_state: "active", status: "disabled" }],
  ])("%s in between: the ops call is refused and the row stays as it was", async (name, sql, after) => {
    const email = `totp-balap-${name.replaceAll(" ", "-")}@contoh.test`
    const a = await enrolled(email)
    const code = await hotp(a.secret, stepAt(Date.now()) + 1)
    const e = justBefore(consume, () => env.DB.prepare(sql).bind(a.id).run())
    expect(await refusal(confirmOpsCall(e, email, code, Date.now()))).toBe("TOTP_INVALID")
    expect(await adminRow(a.id)).toMatchObject(after)
  })

  it("an authenticator that is only being set up confirms no ops call", async () => {
    const email = "totp-balap-daftar@contoh.test"
    const a = await enrolled(email)
    const e = justBefore("SELECT user_id, totp_secret_encrypted", () => env.DB.prepare("UPDATE super_admins SET totp_state = 'pending', totp_last_step = NULL WHERE user_id = ?").bind(a.id).run())
    expect(await refusal(confirmOpsCall(e, email, await hotp(a.secret, stepAt(Date.now()) + 1), Date.now()))).toBe("TOTP_NOT_ENROLLED")
    expect((await adminRow(a.id))!.totp_state).toBe("pending")
  })

  it.each([
    ["an authenticator that became active", "UPDATE super_admins SET totp_secret_encrypted = 'aktif', totp_state = 'active' WHERE user_id = ?", { totp_state: "active", secret: "aktif" }],
    ["a reset", RESET, { totp_state: "reset", secret: null }],
    ["an ended access", "UPDATE super_admins SET status = 'disabled' WHERE user_id = ?", { totp_state: "pending", secret: null, status: "disabled" }],
  ])("enrolment never writes over %s", async (name, sql, after) => {
    const email = `totp-tulis-${name.replaceAll(" ", "-")}@contoh.test`
    const id = await makeAdmin(email)
    const cookie = await ownerLogin(email)
    const e = justBefore("SET totp_secret_encrypted = ?", () => env.DB.prepare(sql).bind(id).run())
    const r = await ownerApi().fetch(new Request(`${OWNER}/api/owner/auth/totp/enrol`, { method: "POST", headers: { "content-type": "application/json", origin: OWNER, cookie }, body: "{}" }), e)
    expect([r.status, ((await r.json()) as { code?: string; error?: { code: string } })]).toMatchObject([409, expect.anything()])
    expect(await adminRow(id)).toMatchObject(after)
  })
  it("right after a reset two enrolments at once both answer, and the last secret counts", async () => {
    const email = "totp-tulis-dua@contoh.test"
    const id = await makeAdmin(email)
    await env.DB.prepare(RESET).bind(id).run()
    const cookie = await ownerLogin(email)
    const enrol = (e: Env) => ownerApi().fetch(new Request(`${OWNER}/api/owner/auth/totp/enrol`, { method: "POST", headers: { "content-type": "application/json", origin: OWNER, cookie }, body: "{}" }), e)
    const last = await enrol(justBefore("SET totp_secret_encrypted = ?", async () => expect((await enrol(env)).status).toBe(200)))
    expect(last.status).toBe(200)
    const { secret } = ((await last.json()) as { data: { secret: string } }).data
    expect((await owner("/auth/totp/verify", { code: await hotp(secret, stepAt(Date.now())) }, { cookie })).status).toBe(200)
  })

  it("an access that ended meanwhile takes no replacement authenticator", async () => {
    const a = await enrolled("totp-ganti-berakhir@contoh.test")
    const before = (await adminRow(a.id))!.secret
    const start = ((await (await owner("/account/totp/rotate-start", { password: ADMIN_PASSWORD }, { cookie: a.cookie })).json()) as { data: { rotateTicket: string; secret: string } }).data
    const e = justBefore("SET totp_secret_encrypted = ?1, totp_state = 'active'", () => env.DB.prepare("UPDATE super_admins SET status = 'disabled' WHERE user_id = ?").bind(a.id).run())
    const r = await ownerApi().fetch(new Request(`${OWNER}/api/owner/account/totp/rotate-confirm`, { method: "POST", headers: { "content-type": "application/json", origin: OWNER, cookie: a.cookie }, body: JSON.stringify({ rotateTicket: start.rotateTicket, code: await hotp(start.secret, stepAt(Date.now())) }) }), e)
    expect(r.status).toBe(400)
    expect(await adminRow(a.id)).toMatchObject({ status: "disabled", secret: before })
  })
})

describe("a request without a session", () => {
  it("answers on both hosts with the words the screens turn into a `Masuk` link", async () => {
    for (const url of [`${APP}/api/app/workspace`, `${OWNER}/api/owner/overview`]) {
      const res = await exports.default.fetch(url)
      expect(res.status, url).toBe(401)
      expect(((await res.json()) as { error: unknown }).error, url).toMatchObject({ code: "UNAUTHENTICATED", message: SESSION_ENDED })
    }
  })
})
