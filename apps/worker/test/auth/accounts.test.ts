import { env, exports } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { decryptString } from "../../src/crypto/aead"
import { emailHash } from "../../src/email/outbox"
import { requestLoginCode } from "../../src/auth/login-code"
import { hashPassword } from "../../src/auth/password"
import { sha256Hex } from "../../src/crypto"
import { DEMO_EMAIL } from "../../src/demo/constants"

const APP = "http://app.geraiexpress.localhost:8787"
const OWNER = "http://owner.geraiexpress.localhost:8787"
const H = (extra: Record<string, string> = {}) => ({ "content-type": "application/json", origin: APP, "cf-connecting-ip": "203.0.113.7", "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/150", ...extra })

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return exports.default.fetch(`${APP}/api/app${path}`, { method: "POST", headers: H(headers), body: JSON.stringify(body) })
}
async function get(path: string, cookie?: string) {
  return exports.default.fetch(`${APP}/api/app${path}`, { headers: cookie ? { cookie } : {} })
}
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!

/** Reads the plain OTP/link from the encrypted outbox row (what the mailer would send). */
async function lastMailVars(template: string): Promise<Record<string, string> & { link: string; code: string; device: string }> {
  const row = await env.DB.prepare("SELECT payload_encrypted FROM email_outbox WHERE template_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(template).first<{ payload_encrypted: string }>()
  return JSON.parse(await decryptString(env.KEK_SECRET, row!.payload_encrypted, "email"))
}

async function signup(email: string, password = "rahasia-gerai-2026", name = "Ani Lestari") {
  const r1 = await post("/auth/signup/request", { email, turnstileToken: "ok" })
  expect(r1.status).toBe(200)
  const { otpId } = ((await r1.json()) as { data: { otpId: string } }).data
  const { code } = await lastMailVars("signup_otp")
  const r2 = await post("/auth/signup/verify", { otpId, code })
  expect(r2.status).toBe(200)
  const { ticket } = ((await r2.json()) as { data: { ticket: string } }).data
  const r3 = await post("/auth/signup/complete", { ticket, name, password })
  expect(r3.status).toBe(201)
  return { cookie: cookieOf(r3), otpId, code, ticket, setCookie: r3.headers.get("set-cookie")! }
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM auth_throttle").run()
})

describe("sign-up by email OTP (PR-01, spec 05 §2)", () => {
  it("creates the account and a host-only app session; OTP and ticket are single use", async () => {
    const s = await signup("pemilik1@contoh.test")
    // The session, then this browser's device id (IAM-07).
    expect(s.setCookie).toMatch(/^dev_ge_app=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800, dev_ge_app_device=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=34560000$/)
    expect(s.setCookie).not.toMatch(/Domain=/i)
    const me = await get("/auth/me", s.cookie)
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({ ok: true, data: { user: { email: "pemilik1@contoh.test", name: "Ani Lestari" }, membership: null, demo: false } })
    // Replays.
    expect((await post("/auth/signup/verify", { otpId: s.otpId, code: s.code })).status).toBe(400)
    expect((await post("/auth/signup/complete", { ticket: s.ticket, name: "X", password: "rahasia-gerai-2026" })).status).toBe(400)
  })

  it("does not reveal whether an email is registered, and never sends an OTP to an existing account", async () => {
    await signup("pemilik2@contoh.test")
    const before = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'signup_otp'").first<{ n: number }>()
    const r = await post("/auth/signup/request", { email: "PEMILIK2@contoh.test", turnstileToken: "ok" })
    expect(r.status).toBe(200)
    expect(((await r.json()) as { data: { otpId: string } }).data.otpId).toMatch(/^[0-9a-f-]{36}$/)
    const after = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'signup_otp'").first<{ n: number }>()
    expect(after!.n).toBe(before!.n)
    // `/verify` behaves exactly as for a new address: 4 × 400, then 429 (no 400-forever oracle).
    const { otpId } = ((await r.json().catch(() => null)) as { data: { otpId: string } } | null)?.data ?? { otpId: "" }
    void otpId
    const r2 = await post("/auth/signup/request", { email: "pemilik2@contoh.test", turnstileToken: "ok" }, { "cf-connecting-ip": "203.0.113.70" })
    const id2 = ((await r2.json()) as { data: { otpId: string } }).data.otpId
    for (let i = 0; i < 4; i++) expect((await post("/auth/signup/verify", { otpId: id2, code: "123456" })).status).toBe(400)
    expect((await post("/auth/signup/verify", { otpId: id2, code: "123456" })).status).toBe(429)
  })

  it("only the newest code works, and wrong guesses across several codes share one 5-attempt budget", async () => {
    const a = await post("/auth/signup/request", { email: "multi@contoh.test", turnstileToken: "ok" }, { "cf-connecting-ip": "203.0.113.71" })
    const id1 = ((await a.json()) as { data: { otpId: string } }).data.otpId
    const c1 = (await lastMailVars("signup_otp")).code
    const b = await post("/auth/signup/request", { email: "multi@contoh.test", turnstileToken: "ok" }, { "cf-connecting-ip": "203.0.113.71" })
    const id2 = ((await b.json()) as { data: { otpId: string } }).data.otpId
    expect((await post("/auth/signup/verify", { otpId: id1, code: c1 })).status).toBe(400) // superseded (expired, not counted)
    // Wrong guesses are counted per email across codes: 4 on the new code, then the 5th locks.
    for (let i = 0; i < 4; i++) expect((await post("/auth/signup/verify", { otpId: id2, code: "000002" })).status).toBe(400)
    expect((await post("/auth/signup/verify", { otpId: id2, code: "000002" })).status).toBe(429)
  })

  it("5 wrong codes lock the email's OTP for 15 minutes (even the right code)", async () => {
    const r1 = await post("/auth/signup/request", { email: "kunci@contoh.test", turnstileToken: "ok" })
    const { otpId } = ((await r1.json()) as { data: { otpId: string } }).data
    const { code } = await lastMailVars("signup_otp")
    const wrong = code === "000000" ? "111111" : "000000"
    for (let i = 0; i < 4; i++) expect((await post("/auth/signup/verify", { otpId, code: wrong })).status).toBe(400)
    const fifth = await post("/auth/signup/verify", { otpId, code: wrong })
    expect(fifth.status).toBe(429)
    expect(((await fifth.json()) as { error: { message: string } }).error.message).toBe("Terlalu banyak percobaan, coba lagi dalam 15 menit.")
    expect((await post("/auth/signup/verify", { otpId, code })).status).toBe(429)
  })

  it("expired OTP is refused", async () => {
    const r1 = await post("/auth/signup/request", { email: "basi@contoh.test", turnstileToken: "ok" })
    const { otpId } = ((await r1.json()) as { data: { otpId: string } }).data
    const { code } = await lastMailVars("signup_otp")
    await env.DB.prepare("UPDATE email_otps SET expires_at = 1 WHERE id = ?").bind(otpId).run()
    expect((await post("/auth/signup/verify", { otpId, code })).status).toBe(400)
  })

  it("send limits: 3 OTP emails per address per 15 min", async () => {
    for (let i = 0; i < 3; i++) expect((await post("/auth/signup/request", { email: "batas@contoh.test", turnstileToken: "ok" })).status).toBe(200)
    expect((await post("/auth/signup/request", { email: "batas@contoh.test", turnstileToken: "ok" })).status).toBe(429)
  })

  it("Turnstile token is required; weak passwords are refused in Indonesian", async () => {
    expect((await post("/auth/signup/request", { email: "ts@contoh.test" })).status).toBe(400)
    const r1 = await post("/auth/signup/request", { email: "lemah@contoh.test", turnstileToken: "ok" })
    const { otpId } = ((await r1.json()) as { data: { otpId: string } }).data
    const { code } = await lastMailVars("signup_otp")
    const { ticket } = ((await (await post("/auth/signup/verify", { otpId, code })).json()) as { data: { ticket: string } }).data
    const weak = await post("/auth/signup/complete", { ticket, name: "A", password: "1234567" })
    expect(weak.status).toBe(422)
    expect(((await weak.json()) as { error: { message: string } }).error.message).toBe("Kata sandi minimal 8 karakter.")
  })
})

describe("login, sessions and cookies", () => {
  it("logs in, rolls nothing within the hour, logs out and the cookie stops working", async () => {
    await signup("pemakai@contoh.test", "sandi-kuat-baru-1")
    const r = await post("/auth/login", { email: "pemakai@contoh.test", password: "sandi-kuat-baru-1", turnstileToken: "ok" })
    expect(r.status).toBe(200)
    const cookie = cookieOf(r)
    expect((await get("/auth/me", cookie)).status).toBe(200)
    const out = await post("/auth/logout", {}, { cookie })
    expect(out.headers.get("set-cookie")).toBe("dev_ge_app=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0")
    expect((await get("/auth/me", cookie)).status).toBe(401)
  })

  it("wrong password and unknown email answer identically; 10 failures lock the email", async () => {
    await signup("salah@contoh.test", "sandi-yang-benar-1")
    const a = await post("/auth/login", { email: "salah@contoh.test", password: "keliru-sekali-1", turnstileToken: "ok" })
    const b = await post("/auth/login", { email: "tidakada@contoh.test", password: "keliru-sekali-1", turnstileToken: "ok" })
    expect([a.status, b.status]).toEqual([401, 401])
    expect(((await a.json()) as { error: unknown }).error).toEqual(((await b.json()) as { error: unknown }).error)
    for (let i = 0; i < 10; i++) await post("/auth/login", { email: "salah@contoh.test", password: "keliru", turnstileToken: "ok" })
    expect((await post("/auth/login", { email: "salah@contoh.test", password: "sandi-yang-benar-1", turnstileToken: "ok" })).status).toBe(429)
  })

  it("an app cookie is never accepted on the owner host and owner login refuses non-admins", async () => {
    const s = await signup("silang@contoh.test")
    const ownerMe = await exports.default.fetch(`${OWNER}/api/app/auth/me`, { headers: { cookie: s.cookie } })
    expect(ownerMe.status).toBe(404)
    // The app cookie name on the owner host is a different cookie; even a forged name copy carries no owner session.
    const forged = s.cookie.replace("dev_ge_app", "dev_ge_owner")
    const r = await exports.default.fetch(`${OWNER}/api/owner/auth/me`, { headers: { cookie: forged } })
    expect([401, 404]).toContain(r.status)
  })

  it("rolling: an app session older than an hour is extended and a refreshed cookie is set", async () => {
    const s = await signup("roll@contoh.test")
    await env.DB.prepare("UPDATE sessions SET last_seen_at = last_seen_at - 7200000 WHERE user_id = (SELECT id FROM users WHERE email = 'roll@contoh.test')").run()
    const r = await get("/auth/me", s.cookie)
    expect(r.status).toBe(200)
    expect(r.headers.get("set-cookie")).toMatch(/^dev_ge_app=.*Max-Age=60480\d/)
  })

  it("an expired or revoked session is refused", async () => {
    const s = await signup("habis@contoh.test")
    await env.DB.prepare("UPDATE sessions SET expires_at = 1 WHERE user_id = (SELECT id FROM users WHERE email = 'habis@contoh.test')").run()
    expect((await get("/auth/me", s.cookie)).status).toBe(401)
  })

  it("unsafe requests without a same-origin Origin are refused (CSRF)", async () => {
    const r = await exports.default.fetch(`${APP}/api/app/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
    expect(r.status).toBe(403)
    const cross = await exports.default.fetch(`${APP}/api/app/auth/login`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: "{}" })
    expect(cross.status).toBe(403)
  })
})

describe("password reset", () => {
  it("Turnstile token is required on forgot password", async () => {
    expect((await post("/auth/password/forgot", { email: "lupa@contoh.test" })).status).toBe(400)
  })

  it("single use, revokes every session, clears login lockout, and the old password stops working", async () => {
    const s = await signup("lupa@contoh.test", "sandi-lama-kuat-1")
    const login2 = cookieOf(await post("/auth/login", { email: "lupa@contoh.test", password: "sandi-lama-kuat-1", turnstileToken: "ok" }))
    // Lock the account first: the tenth wrong password does.
    for (let i = 0; i < 10; i++) await post("/auth/login", { email: "lupa@contoh.test", password: "salah-password-1", turnstileToken: "ok" })
    expect((await post("/auth/login", { email: "lupa@contoh.test", password: "sandi-lama-kuat-1", turnstileToken: "ok" })).status).toBe(429)
    expect((await post("/auth/password/forgot", { email: "lupa@contoh.test", turnstileToken: "ok" })).status).toBe(200)
    const { link } = await lastMailVars("password_reset")
    const token = link.split("/atur-sandi#")[1]!
    expect((await post("/auth/password/reset", { token, password: "sandi-baru-kuat-2" })).status).toBe(200)
    expect((await post("/auth/password/reset", { token, password: "sandi-baru-kuat-3" })).status).toBe(400)
    expect((await get("/auth/me", s.cookie)).status).toBe(401)
    expect((await get("/auth/me", login2)).status).toBe(401)
    expect((await post("/auth/login", { email: "lupa@contoh.test", password: "sandi-lama-kuat-1", turnstileToken: "ok" })).status).toBe(401)
    expect((await post("/auth/login", { email: "lupa@contoh.test", password: "sandi-baru-kuat-2", turnstileToken: "ok" })).status).toBe(200)
  })

  it("unknown email answers the same and sends nothing; an expired link is refused", async () => {
    const before = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'password_reset'").first<{ n: number }>()
    expect((await post("/auth/password/forgot", { email: "hantu@contoh.test", turnstileToken: "ok" })).status).toBe(200)
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'password_reset'").first<{ n: number }>())!.n).toBe(before!.n)
    await signup("basi2@contoh.test")
    await post("/auth/password/forgot", { email: "basi2@contoh.test", turnstileToken: "ok" })
    const token = (await lastMailVars("password_reset")).link.split("/atur-sandi#")[1]!
    await env.DB.prepare("UPDATE password_resets SET expires_at = 1").run()
    expect((await post("/auth/password/reset", { token, password: "sandi-baru-kuat-9" })).status).toBe(400)
  })
})

describe("email change and open reset links (IAM-04)", () => {
  it("a reset link sent to the old address dies with the change; a refused change leaves it usable", async () => {
    const pw = "sandi-pemilik-1"
    const s = await signup("lama-iam4@contoh.test", pw)
    const uid = (await env.DB.prepare("SELECT id FROM users WHERE email = 'lama-iam4@contoh.test'").first<{ id: string }>())!.id
    const askReset = async (email: string) => {
      expect((await post("/auth/password/forgot", { email, turnstileToken: "ok" })).status).toBe(200)
      return (await lastMailVars("password_reset")).link.split("/atur-sandi#")[1]!
    }
    const change = async (email: string) => {
      const r = await post("/account/email/request", { email, password: pw }, { cookie: s.cookie })
      expect(r.status).toBe(200)
      return { otpId: ((await r.json()) as { data: { otpId: string } }).data.otpId, code: (await lastMailVars("email_change_otp")).code }
    }
    const open = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND consumed_at IS NULL").bind(uid).first<{ n: number }>())!.n
    const old = await askReset("lama-iam4@contoh.test")
    // Someone registers the new address after the code went out: nothing changes, so the link stays.
    const taken = await change("rebut-iam4@contoh.test")
    await signup("rebut-iam4@contoh.test")
    expect((await post("/account/email/confirm", taken, { cookie: s.cookie })).status).toBe(409)
    expect(await open()).toBe(1)

    expect((await post("/account/email/confirm", await change("baru-iam4@contoh.test"), { cookie: s.cookie })).status).toBe(200)
    expect(await open()).toBe(0)
    const res = await post("/auth/password/reset", { token: old, password: "sandi-pencuri-9" })
    expect([res.status, ((await res.json()) as { error: { code: string } }).error.code]).toEqual([400, "RESET_INVALID"])
    expect((await get("/auth/me", s.cookie)).status).toBe(200)
    expect((await post("/auth/login", { email: "baru-iam4@contoh.test", password: pw, turnstileToken: "ok" })).status).toBe(200)
    // A link asked for at the new address works.
    expect((await post("/auth/password/reset", { token: await askReset("baru-iam4@contoh.test"), password: "sandi-baru-kuat-2" })).status).toBe(200)
  })
})

describe("Kasir invitations (single use, 7 days)", () => {
  async function ownerWithTenant(email: string, tenantId: string) {
    const s = await signup(email)
    const user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first<{ id: string }>()
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES (?, ?, 'Berkah Jaya', 'active', 1, 1)").bind(tenantId, tenantId),
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'gerai_admin', 'active', 1)").bind(tenantId, user!.id),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(tenantId, user!.id),
    ])
    return s.cookie
  }

  it("owner invites; invitee creates an account once; replay and expiry refused; Kasir cannot invite", async () => {
    const owner = await ownerWithTenant("owner-inv@contoh.test", "tenant-inv")
    expect((await post("/members/invitations", { email: "kasir1@contoh.test" }, { cookie: owner })).status).toBe(201)
    const { link } = await lastMailVars("kasir_invite")
    const token = link.split("/undangan#")[1]!
    const view = await post("/auth/invitations/inspect", { token: token })
    expect(await view.json()).toMatchObject({ ok: true, data: { outletName: "Berkah Jaya", email: "kasir1@contoh.test", role: "cashier", accountExists: false } })
    const acc = await post("/auth/invitations/accept", { token: token, name: "Budi", password: "kasir-kuat-123" })
    expect(acc.status).toBe(201)
    const kasir = cookieOf(acc)
    expect(await (await get("/auth/me", kasir)).json()).toMatchObject({ data: { membership: { tenantId: "tenant-inv", role: "cashier" } } })
    expect((await post("/auth/invitations/accept", { token: token, name: "Budi", password: "kasir-kuat-123" })).status).toBe(400)
    // Kasir cannot invite (owner only).
    expect((await post("/members/invitations", { email: "x@contoh.test" }, { cookie: kasir })).status).toBe(403)
    // Expired invitation.
    await post("/members/invitations", { email: "kasir2@contoh.test" }, { cookie: owner })
    const t2 = (await lastMailVars("kasir_invite")).link.split("/undangan#")[1]!
    await env.DB.prepare("UPDATE invitations SET expires_at = 1 WHERE email = 'kasir2@contoh.test'").run()
    expect((await post("/auth/invitations/inspect", { token: t2 })).status).toBe(400)
  })

  it("invitations are limited per recipient and per gerai; a refused one sends nothing and another gerai is not counted", async () => {
    const owner = await ownerWithTenant("owner-batas@contoh.test", "tenant-batas")
    const other = await ownerWithTenant("owner-batas2@contoh.test", "tenant-batas2")
    const invite = async (email: string, cookie = owner) => {
      const r = await post("/members/invitations", { email }, { cookie })
      return r.status === 201 ? 201 : [r.status, ((await r.json()) as { error: { code: string } }).error.code]
    }
    const mails = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'kasir_invite'").first<{ n: number }>())!.n
    for (let i = 0; i < 3; i++) expect(await invite("ulang@contoh.test")).toBe(201)
    const sent = await mails()
    expect(await invite("ulang@contoh.test")).toEqual([429, "TOO_MANY_ATTEMPTS"])
    expect(await mails()).toBe(sent)
    expect(await invite("ulang@contoh.test", other)).toBe(201)
    // The refused repeat did not use up the gerai's own limit of 20 per hour.
    for (let i = 0; i < 17; i++) expect(await invite(`tim${i}@contoh.test`)).toBe(201)
    expect(await invite("tim-lebih@contoh.test")).toEqual([429, "TOO_MANY_ATTEMPTS"])
    expect(await invite("tim-lebih@contoh.test", other)).toBe(201)
  })

  it("a request the gerai's own limit refuses never uses up the address's limit", async () => {
    const owner = await ownerWithTenant("owner-kuota@contoh.test", "tenant-kuota")
    const invite = async (email: string) => (await post("/members/invitations", { email }, { cookie: owner })).status
    for (let i = 0; i < 20; i++) expect(await invite(`isi${i}@contoh.test`)).toBe(201)
    for (let i = 0; i < 3; i++) expect(await invite("kasir-baru@contoh.test")).toBe(429)
    // The gerai's hour passes; the refused attempts sent nothing, so the address still has its three.
    await env.DB.prepare("UPDATE auth_throttle SET window_started_at = window_started_at - 3600000 WHERE key = 'invite:tenant-kuota'").run()
    for (let i = 0; i < 3; i++) expect(await invite("kasir-baru@contoh.test")).toBe(201)
    expect(await invite("kasir-baru@contoh.test")).toBe(429)
  })

  it("the same for sign-up codes and reset links: a refusal by the IP limit never uses up the address's limit", async () => {
    const ask = async (path: string, email: string, ip: string) => (await post(path, { email, turnstileToken: "ok" }, { "cf-connecting-ip": ip })).status
    for (const [path, ip, clean] of [["/auth/signup/request", "203.0.113.90", "203.0.113.91"], ["/auth/password/forgot", "203.0.113.92", "203.0.113.93"]] as const) {
      const email = `kuota-ip${ip.slice(-2)}@contoh.test`
      for (let i = 0; i < 10; i++) expect(await ask(path, `isi${i}-${ip.slice(-2)}@contoh.test`, ip)).toBe(200)
      for (let i = 0; i < 3; i++) expect(await ask(path, email, ip)).toBe(429)
      for (let i = 0; i < 3; i++) expect(await ask(path, email, clean), `${path} ${i}`).toBe(200)
      expect(await ask(path, email, clean)).toBe(429)
    }
  })

  it("asking for a code while the address is locked sends nothing and never uses up its limit", async () => {
    const email = "kunci-kuota@contoh.test"
    const ask = async () => (await post("/auth/signup/request", { email, turnstileToken: "ok" }, { "cf-connecting-ip": "203.0.113.94" })).status
    expect(await ask()).toBe(200)
    const row = await env.DB.prepare("SELECT key FROM auth_throttle WHERE key LIKE 'otp-send:%' ORDER BY window_started_at DESC, rowid DESC LIMIT 1").first<{ key: string }>()
    const lock = row!.key.replace("otp-send:", "otp-lock:")
    await env.DB.prepare("INSERT INTO auth_throttle (key, count, window_started_at, locked_until) VALUES (?, 0, ?, ?)").bind(lock, Date.now(), Date.now() + 60_000).run()
    for (let i = 0; i < 3; i++) expect(await ask()).toBe(429)
    await env.DB.prepare("DELETE FROM auth_throttle WHERE key = ?").bind(lock).run()
    expect(await ask()).toBe(200)
  })

  it("owner cancels an open invitation: the link stops working; other gerai, Kasir and used invitations are refused", async () => {
    const owner = await ownerWithTenant("owner-batal@contoh.test", "tenant-batal")
    const other = await ownerWithTenant("owner-lain@contoh.test", "tenant-lain")
    const invited = async (email: string) => {
      expect((await post("/members/invitations", { email }, { cookie: owner })).status).toBe(201)
      return (await lastMailVars("kasir_invite")).link.split("/undangan#")[1]!
    }
    const cancel = (cookie: string, email: string) => post("/members/invitations/cancel", { email }, { cookie })
    const token = await invited("salah-ketik@contoh.test")
    expect((await cancel(other, "salah-ketik@contoh.test")).status).toBe(404)
    expect((await post("/auth/invitations/inspect", { token: token })).status).toBe(200)
    expect((await cancel(owner, "Salah-Ketik@contoh.test")).status).toBe(200)
    expect((await post("/auth/invitations/inspect", { token: token })).status).toBe(400)
    expect((await post("/auth/invitations/accept", { token: token, name: "Budi", password: "kasir-kuat-123" })).status).toBe(400)
    expect(await env.DB.prepare("SELECT 1 FROM users WHERE email = 'salah-ketik@contoh.test'").first()).toBeNull()
    expect(await (await get("/members", owner)).json()).toMatchObject({ data: { invitations: [] } })
    expect((await cancel(owner, "salah-ketik@contoh.test")).status).toBe(404)
    // An accepted invitation is a member now: only `Cabut Akses` ends it. Kasir cannot cancel anything.
    const used = await invited("kasir-batal@contoh.test")
    const kasir = cookieOf(await post("/auth/invitations/accept", { token: used, name: "Budi", password: "kasir-kuat-123" }))
    expect((await cancel(owner, "kasir-batal@contoh.test")).status).toBe(404)
    expect((await cancel(kasir, "kasir-batal@contoh.test")).status).toBe(403)
  })

  it("IAM-02: one active gerai per account; the refused invitation stays usable and works once the other gerai lets go", async () => {
    const pw = "kasir-kuat-123"
    const a = await ownerWithTenant("iam2-a@contoh.test", "tenant-iam2-a")
    const b = await ownerWithTenant("iam2-b@contoh.test", "tenant-iam2-b")
    const invited = async (owner: string, email: string) => {
      expect((await post("/members/invitations", { email }, { cookie: owner })).status).toBe(201)
      return (await lastMailVars("kasir_invite")).link.split("/undangan#")[1]!
    }
    const accept = async (token: string, password = pw) => {
      const r = await post("/auth/invitations/accept", { token: token, name: "Budi", password })
      return { status: r.status, cookie: cookieOf(r), error: r.status === 201 ? null : ((await r.json()) as { error: { code: string; message: string } }).error }
    }
    const first = await accept(await invited(a, "iam2-kasir@contoh.test"))
    expect(first.status).toBe(201)
    const token = await invited(b, "iam2-kasir@contoh.test")
    // Without the password the link says nothing about the other gerai.
    expect((await accept(token, "salah-sandi-1")).error).toMatchObject({ code: "LOGIN_FAILED" })
    const refused = await accept(token)
    expect(refused.status).toBe(409)
    expect(refused.error).toMatchObject({ code: "OTHER_GERAI", message: "Akun ini masih anggota gerai lain. Minta gerai lama mencabut akses Anda, atau minta undangan ke email lain." })
    expect((await post("/auth/invitations/inspect", { token: token })).status).toBe(200)
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_members WHERE tenant_id = 'tenant-iam2-b'").first()).toEqual({ n: 1 })
    // An owner of another gerai is refused as well; one whose gerai is suspended is not.
    const ownerToken = await invited(b, "iam2-a@contoh.test")
    expect((await accept(ownerToken, "rahasia-gerai-2026")).error).toMatchObject({ code: "OTHER_GERAI" })
    // Gerai A revokes: the same link works, and the next login opens gerai B.
    const kasirId = (await env.DB.prepare("SELECT id FROM users WHERE email = 'iam2-kasir@contoh.test'").first<{ id: string }>())!.id
    // The revoke also ends the Kasir's open sign-in code; another gerai's refused try and other people's codes do not.
    for (const email of ["iam2-kasir@contoh.test", "iam2-a@contoh.test"]) await requestLoginCode(env, { email, ipHash: `ip-${email}`, userAgent: "UA", now: Date.now() })
    const openCodes = async () => (await env.DB.prepare("SELECT u.email FROM login_codes c JOIN users u ON u.id = c.user_id WHERE c.revoked_at IS NULL AND u.email LIKE 'iam2-%' ORDER BY u.email").all<{ email: string }>()).results.map((r) => r.email)
    expect((await post(`/members/${kasirId}/revoke`, {}, { cookie: b })).status).toBe(404)
    expect(await openCodes()).toEqual(["iam2-a@contoh.test", "iam2-kasir@contoh.test"])
    expect((await post(`/members/${kasirId}/revoke`, {}, { cookie: a })).status).toBe(200)
    expect(await openCodes()).toEqual(["iam2-a@contoh.test"])
    expect((await accept(token)).status).toBe(201)
    const login = await post("/auth/login", { email: "iam2-kasir@contoh.test", password: pw, turnstileToken: "ok" })
    expect(await (await get("/auth/me", cookieOf(login))).json()).toMatchObject({ data: { membership: { tenantId: "tenant-iam2-b" } } })
    // A former member of B comes back to B.
    expect((await post(`/members/${kasirId}/revoke`, {}, { cookie: b })).status).toBe(200)
    expect((await accept(await invited(b, "iam2-kasir@contoh.test"))).status).toBe(201)
    await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = 'tenant-iam2-a'").run()
    expect((await accept(ownerToken, "rahasia-gerai-2026")).status).toBe(201)
  })

  it("IAM-02: of two invitations accepted at once only one gerai gets the account", async () => {
    const a = await ownerWithTenant("iam2-c@contoh.test", "tenant-iam2-c")
    const b = await ownerWithTenant("iam2-d@contoh.test", "tenant-iam2-d")
    await signup("iam2-ganda@contoh.test", "kasir-kuat-123")
    const tokens: string[] = []
    for (const owner of [a, b]) {
      expect((await post("/members/invitations", { email: "iam2-ganda@contoh.test" }, { cookie: owner })).status).toBe(201)
      tokens.push((await lastMailVars("kasir_invite")).link.split("/undangan#")[1]!)
    }
    const res = await Promise.all(tokens.map((t) => post("/auth/invitations/accept", { token: t, password: "kasir-kuat-123" })))
    expect(res.map((r) => r.status).sort()).toEqual([201, 409])
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_members m JOIN users u ON u.id = m.user_id WHERE u.email = 'iam2-ganda@contoh.test' AND m.status = 'active'").first()).toEqual({ n: 1 })
  })

  it("accepting with an existing account is throttled like login (wrong passwords lock the email)", async () => {
    const owner = await ownerWithTenant("owner-inv2@contoh.test", "tenant-inv2")
    await signup("ada-akun@contoh.test", "akun-lama-kuat-1")
    await post("/members/invitations", { email: "ada-akun@contoh.test" }, { cookie: owner })
    const token = (await lastMailVars("kasir_invite")).link.split("/undangan#")[1]!
    // Same budget as /auth/login (LOGIN_MAX_FAILS = 10): the tenth failure sets the lock, the next try is 429.
    for (let i = 0; i < 10; i++) expect((await post("/auth/invitations/accept", { token: token, password: `salah-${i}-xxxxxx` })).status).toBe(401)
    expect((await post("/auth/invitations/accept", { token: token, password: "salah-12-xxxxx" })).status).toBe(429)
    // Locked even with the right password, and /auth/login shares the lock.
    expect((await post("/auth/invitations/accept", { token: token, password: "akun-lama-kuat-1" })).status).toBe(429)
    expect((await post("/auth/login", { email: "ada-akun@contoh.test", password: "akun-lama-kuat-1", turnstileToken: "ok" })).status).toBe(429)
  })
})

describe("an address that bounced before (IAM-09, spec 12 §3)", () => {
  it("sign-up, reset and email change answer 422 before any account lookup, the same for a known and an unknown address, and write nothing", async () => {
    const message = "Email tidak dapat menerima pesan. Periksa alamat email."
    const block = async (email: string) => env.DB.prepare("INSERT INTO email_suppressions (to_email_hash, reason, created_at) VALUES (?, 'bounce', 1)").bind(await emailHash(env.AUTH_SESSION_PEPPER, email)).run()
    const known = "blokir-kenal@contoh.test"
    const unknown = "blokir-asing@contoh.test"
    const s = await signup(known)
    const other = await signup("pindah-iam9@contoh.test")
    await block(known)
    await block(unknown)
    const written = async () => (await env.DB.prepare("SELECT (SELECT COUNT(*) FROM email_outbox) + (SELECT COUNT(*) FROM email_otps) + (SELECT COUNT(*) FROM password_resets) AS n").first<{ n: number }>())!.n
    const before = await written()
    const ip = { "cf-connecting-ip": "203.0.113.95" }
    for (const path of ["/auth/signup/request", "/auth/password/forgot"]) {
      const bodies = []
      for (const email of [known, unknown]) {
        const r = await post(path, { email, turnstileToken: "ok" }, ip)
        expect(r.status, `${path} ${email}`).toBe(422)
        bodies.push(await r.json())
      }
      expect(bodies[0]).toEqual({ ok: false, error: { code: "EMAIL_SUPPRESSED", message, field_errors: { email: message } } })
      expect(bodies[1]).toEqual(bodies[0])
    }
    for (const email of [known, unknown]) {
      expect((await post("/account/email/request", { email, password: "salah-sandi-1" }, { cookie: other.cookie })).status).toBe(400)
      const r = await post("/account/email/request", { email, password: "rahasia-gerai-2026" }, { cookie: other.cookie })
      expect([r.status, ((await r.json()) as { error: { code: string } }).error.code]).toEqual([422, "EMAIL_SUPPRESSED"])
    }
    expect(await written()).toBe(before)
    // The limits come first: a blocked address cannot be probed without end.
    for (let i = 0; i < 2; i++) expect((await post("/auth/password/forgot", { email: unknown, turnstileToken: "ok" }, ip)).status).toBe(422)
    expect((await post("/auth/password/forgot", { email: unknown, turnstileToken: "ok" }, ip)).status).toBe(429)
    expect((await get("/auth/me", s.cookie)).status).toBe(200)
  })
})

describe("security alert on a new device for owners (IAM-07)", () => {
  const PW = "kuat-sekali-77"
  const CHROME = "Mozilla/5.0 (Windows NT 10.0) Chrome/150"
  const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'security_alert'").first<{ n: number }>())!.n
  const deviceOf = (res: Response) => res.headers.getSetCookie().find((c) => c.includes("_device="))!.split(";")[0]!
  const login = async (email: string, extra: Record<string, string> = {}) => {
    const r = await post("/auth/login", { email, password: PW, turnstileToken: "ok" }, extra)
    expect(r.status).toBe(200)
    return r
  }
  /** Makes the account an owner; `device` is the cookie the sign-up browser got. */
  async function owner(email: string, tenantId: string) {
    const s = await signup(email, PW)
    const id = (await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first<{ id: string }>())!.id
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES (?1, ?1, 'Alarm', 'active', 1, 1)").bind(tenantId),
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'gerai_admin', 'active', 1)").bind(tenantId, id),
    ])
    return { id, device: /dev_ge_app_device=[A-Za-z0-9_-]{43}/.exec(s.setCookie)![0] }
  }
  const devices = async (id: string) => (await env.DB.prepare("SELECT device_hash FROM known_devices WHERE user_id = ? ORDER BY 1").bind(id).all<{ device_hash: string }>()).results.map((r) => r.device_hash)

  it("the device is the cookie, not the User-Agent: the same browser version without it alerts, an updated browser with it does not", async () => {
    const o = await owner("pemilikalarm@contoh.test", "t-alarm")
    const c0 = await count()
    await login("pemilikalarm@contoh.test", { cookie: o.device })
    await login("pemilikalarm@contoh.test", { cookie: o.device, "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/151" })
    expect(await count()).toBe(c0)
    // A stranger with the very same Chrome.
    const stranger = await login("pemilikalarm@contoh.test")
    expect(await count()).toBe(c0 + 1)
    expect((await lastMailVars("security_alert")).device).toBe("Chrome di Windows")
    expect(deviceOf(stranger)).not.toBe(o.device)
    // Logout keeps the cookie; a value this Worker never issued is a new device with a fresh id.
    const cookie = cookieOf(await login("pemilikalarm@contoh.test", { cookie: o.device }))
    expect((await post("/auth/logout", {}, { cookie: `${cookie}; ${o.device}` })).headers.get("set-cookie")).not.toContain("_device")
    expect(await count()).toBe(c0 + 1)
    const bad = await login("pemilikalarm@contoh.test", { cookie: "dev_ge_app_device=x" })
    expect(deviceOf(bad)).toMatch(/=[A-Za-z0-9_-]{43}$/)
    expect(await count()).toBe(c0 + 2)
    // The id itself is never stored.
    expect((await devices(o.id)).join()).not.toContain(o.device.split("=")[1])
  })

  it("SEC-A05: a row keyed by the User-Agent (before the device cookie) never stands in for the cookie", async () => {
    const o = await owner("pemilikpindah@contoh.test", "t-pindah")
    const legacy = await sha256Hex(`${env.AUTH_SESSION_PEPPER}:device:${CHROME}`)
    await env.DB.batch([
      env.DB.prepare("DELETE FROM known_devices WHERE user_id = ?").bind(o.id),
      env.DB.prepare("INSERT INTO known_devices (user_id, device_hash, first_seen_at, last_seen_at) VALUES (?, ?, 5, 5)").bind(o.id, legacy),
    ])
    const c0 = await count()
    const device = deviceOf(await login("pemilikpindah@contoh.test"))
    expect(await count()).toBe(c0 + 1)
    expect(await devices(o.id)).toContain(legacy)
    await login("pemilikpindah@contoh.test", { cookie: device })
    expect(await count()).toBe(c0 + 1)
  })

  it("the hourly renewal of an open session still renews its device", async () => {
    const o = await owner("pemilikjam@contoh.test", "t-jam")
    const cookie = cookieOf(await login("pemilikjam@contoh.test", { cookie: o.device }))
    await env.DB.batch([
      env.DB.prepare("UPDATE known_devices SET last_seen_at = 1 WHERE user_id = ?").bind(o.id),
      env.DB.prepare("UPDATE sessions SET last_seen_at = last_seen_at - 7200000 WHERE user_id = ?").bind(o.id),
    ])
    expect((await get("/auth/me", cookie)).status).toBe(200)
    expect((await env.DB.prepare("SELECT last_seen_at FROM known_devices WHERE user_id = ?").bind(o.id).first<{ last_seen_at: number }>())!.last_seen_at).toBeGreaterThan(1)
  })

  it("accepting an invitation with an existing account runs the same check and stores the device", async () => {
    const o = await owner("pemilikundang@contoh.test", "t-undang-lama")
    await owner("pengundang@contoh.test", "t-undang")
    const inviter = await login("pengundang@contoh.test")
    const accept = async (headers: Record<string, string>) => {
      expect((await post("/members/invitations", { email: "pemilikundang@contoh.test" }, { cookie: cookieOf(inviter) })).status).toBe(201)
      const token = (await lastMailVars("kasir_invite")).link.split("/undangan#")[1]!
      const r = await post("/auth/invitations/accept", { token: token, password: PW }, headers)
      expect(r.status).toBe(201)
      return r
    }
    // Their own gerai is suspended, so the invitation is allowed; the account is still an owner's.
    await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = 't-undang-lama'").run()
    const c0 = await count()
    await accept({ cookie: o.device })
    expect(await count()).toBe(c0)
    await env.DB.prepare("UPDATE tenant_members SET status = 'revoked' WHERE tenant_id = 't-undang' AND user_id = ?").bind(o.id).run()
    const device = deviceOf(await accept({}))
    expect(await count()).toBe(c0 + 1)
    await login("pemilikundang@contoh.test", { cookie: device })
    expect(await count()).toBe(c0 + 1)
  })

  it("over HTTPS the device cookie is __Host- and Secure, one per host; a demo sign-in never alerts", async () => {
    const { requestDevice } = await import("../../src/auth/session")
    const live = { AUTH_SESSION_PEPPER: "p", GX_ENV: "production" } as unknown as Env
    const id = "A".repeat(43)
    const req = (host: string, cookie = "") => new Request(`https://${host}/`, { headers: { cookie } })
    const app = await requestDevice(live, req("app.geraiexpress.com", `__Host-ge_app_device=${id}`), "app")
    expect(app.cookie).toBe(`__Host-ge_app_device=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000; Secure`)
    // The app cookie means nothing to the console.
    const console_ = await requestDevice(live, req("owner.geraiexpress.com", `__Host-ge_app_device=${id}`), "owner")
    expect(console_.cookie).toMatch(/^__Host-ge_owner_device=[A-Za-z0-9_-]{43}; /)
    expect(console_.hash).not.toBe(app.hash)
    // SEC-A05: even the very same id is another device there.
    const same = await requestDevice(live, req("owner.geraiexpress.com", `__Host-ge_owner_device=${id}`), "owner")
    expect(same.hash).not.toBe(app.hash)

    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at) VALUES ('u-demo-iam7', ?, 'Demo', ?, 'active', 1, 1, 1, 1)").bind(DEMO_EMAIL, await hashPassword(PW, env.AUTH_SESSION_PEPPER)),
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('t-demo-iam7', 't-demo-iam7', 'Demo', 'active', 1, 1)"),
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES ('t-demo-iam7', 'u-demo-iam7', 'gerai_admin', 'active', 1)"),
    ])
    const c0 = await count()
    await login(DEMO_EMAIL)
    expect(await count()).toBe(c0)
  })
})

describe("PBKDF2 at 100,000 iterations runs in workerd", () => {
  it("hash/verify round trip", async () => {
    const { hashPassword, verifyPassword } = await import("../../src/auth/password")
    const h = await hashPassword("rahasia-gerai-2026", "pepper")
    expect(h.startsWith("pbkdf2-sha256$100000$")).toBe(true)
    expect(await verifyPassword("rahasia-gerai-2026", "pepper", h)).toBe(true)
    expect(await verifyPassword("rahasia-gerai-2026", "other", h)).toBe(false)
  })
})
