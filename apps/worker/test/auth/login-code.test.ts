// Sign-in by email code (spec 05 §2): one test per rule of the threat table. The flows run with a chosen clock and IP;
// the routes prove host, origin, Turnstile and cookies. Synthetic data only.
import { env, exports } from "cloudflare:workers"
import { afterEach, describe, expect, it, vi } from "vitest"
import { changePassword, confirmEmailChange, requestEmailChange } from "../../src/auth/account"
import { createInvitation, login, requestPasswordReset, resetPassword } from "../../src/auth/flows"
import { requestLoginCode, verifyLoginCode } from "../../src/auth/login-code"
import { hashPassword } from "../../src/auth/password"
import type { DeviceInput } from "../../src/auth/session"
import { decryptString } from "../../src/crypto/aead"
import { DEMO_EMAIL } from "../../src/demo/constants"
import { emailHash } from "../../src/email/outbox"
import * as throttle from "../../src/auth/throttle"
import { ipGroup, ipHash } from "../../src/http/request"
import type { AppError } from "../../src/http/envelope"
import { adminSession, APP, appPost, appUser, OWNER, ownerPost } from "../onboarding/helpers"

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const T0 = Date.now()
const UA = "Mozilla/5.0 (Windows NT 10.0) Chrome/150"
const PASSWORD = "pemilik-kuat-1" // of `appUser`
const INVALID = { status: 400, code: "OTP_INVALID", message: "Kode salah atau sudah kedaluwarsa. Periksa email Anda atau minta kode baru." }

let n = 0
/** A fresh IP per call unless a test counts per IP. */
const ip = () => `ip-${++n}`
const device = (hash = "dev-1"): DeviceInput => ({ hash, userAgent: UA })
const hashOf = (email: string) => emailHash(env.AUTH_SESSION_PEPPER, email)
const count = async (sql: string, ...params: unknown[]) => (await env.DB.prepare(sql).bind(...params).first<{ n: number }>())!.n
const codesOf = async (email: string) => count("SELECT COUNT(*) AS n FROM login_codes WHERE email_hash = ?", await hashOf(email))
const mailsTo = async (email: string) => count("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'login_code' AND to_email_hash = ?", await hashOf(email))
const sessionsOf = (userId: string) => count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL", userId)

const ask = (email: string, now = T0, ipHash = ip()) => requestLoginCode(env, { email, ipHash, userAgent: UA, now })
const verify = (codeId: string, code: string, now = T0, ipHash = ip()) => verifyLoginCode(env, { codeId, code, ipHash, device: device(), origin: APP, now })
async function mailVars(email: string): Promise<{ code: string; when: string; device: string }> {
  const row = await env.DB.prepare("SELECT payload_encrypted FROM email_outbox WHERE template_id = 'login_code' AND to_email_hash = ? AND payload_encrypted IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(await hashOf(email)).first<{ payload_encrypted: string }>()
  return JSON.parse(await decryptString(env.KEK_SECRET, row!.payload_encrypted, "email"))
}
/** Asks for a code and reads it from the mail that would go out. */
async function sent(email: string, now = T0) {
  const { codeId } = await ask(email, now)
  const { code } = await mailVars(email)
  return { codeId, code, wrong: code === "00000000" ? "11111111" : "00000000" }
}
async function refusal(p: Promise<unknown>) {
  const e = (await p.then(
    () => { throw new Error("expected a refusal") },
    (err: unknown) => err,
  )) as AppError
  return { status: e.status, code: e.code, message: e.userMessage }
}
/** Spends `times` wrong tries, asking for a new code whenever the last one is used up. */
async function guess(email: string, times: number, now: number) {
  let left = times
  while (left > 0) {
    const { codeId } = await ask(email, now)
    for (let i = 0; i < 5 && left > 0; i++, left--) await verify(codeId, "00000000", now).catch(() => undefined)
  }
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}, base = `${APP}/api/app`) =>
  exports.default.fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: new URL(base).origin, "user-agent": UA, "cf-connecting-ip": "203.0.113.150", ...headers }, body: JSON.stringify(body) })

/** Addresses that must never get in with a code, besides one that simply has no account. */
async function outsiders() {
  const off = await appUser("kode-mati@contoh.test")
  const admin = await appUser("kode-admin@contoh.test")
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").bind(off.id),
    env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) VALUES (?, 'active', 'active', 1, 1)").bind(admin.id),
    env.DB.prepare("INSERT OR IGNORE INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at) VALUES ('kode-demo', ?1, 'Demo', ?2, 'active', 1, 1, 1, 1)").bind(DEMO_EMAIL, await hashPassword(PASSWORD, env.AUTH_SESSION_PEPPER)),
  ])
  return ["kode-asing@contoh.test", "kode-mati@contoh.test", "kode-admin@contoh.test", DEMO_EMAIL]
}

afterEach(() => vi.restoreAllMocks())

describe("the way in", () => {
  it("over HTTP: a code from the mailbox opens an app session with the device cookie, once", async () => {
    const u = await appUser("kode-masuk@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('kode-t', 'kode-t', 'Gerai Kode', 'active', 1, 1)"),
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES ('kode-t', ?, 'gerai_admin', 'active', 1)").bind(u.id),
    ])
    const r = await post("/auth/login/code/request", { email: " KODE-masuk@contoh.test ", turnstileToken: "ok" })
    expect(r.status).toBe(200)
    expect(r.headers.get("set-cookie")).toBeNull()
    const { data } = (await r.json()) as { data: { codeId: string } }
    expect(Object.keys(data)).toEqual(["codeId"])
    const { code } = await mailVars("kode-masuk@contoh.test")
    const ok = await post("/auth/login/code/verify", { codeId: data.codeId, code })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ ok: true, data: { userId: u.id } })
    const [session, dev] = ok.headers.getSetCookie()
    expect(session).toMatch(/^dev_ge_app=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800$/)
    expect(dev).toMatch(/^dev_ge_app_device=/)
    const me = await exports.default.fetch(`${APP}/api/app/auth/me`, { headers: { cookie: session!.split(";")[0]! } })
    expect(await me.json()).toMatchObject({ data: { user: { id: u.id }, membership: { tenantId: "kode-t", role: "gerai_admin", active: true } } })
    expect(await env.DB.prepare("SELECT aal, host_context FROM sessions WHERE user_id = ? AND device_hash IS NOT NULL").bind(u.id).first()).toEqual({ aal: "aal1", host_context: "app" })
    // A new browser of an owner still sends the alert (IAM-07).
    expect(await count("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'security_alert' AND to_email_hash = ?", await hashOf("kode-masuk@contoh.test"))).toBe(1)
    const replay = await post("/auth/login/code/verify", { codeId: data.codeId, code })
    expect([replay.status, replay.headers.get("set-cookie")]).toEqual([400, null])
  })

  it("needs Turnstile for each send, the same origin, and exists only on app.", async () => {
    await appUser("kode-pagar@contoh.test")
    const b = { email: "kode-pagar@contoh.test", turnstileToken: "ok" }
    expect((await post("/auth/login/code/request", { email: b.email })).status).toBe(400)
    for (const path of ["/auth/login/code/request", "/auth/login/code/verify"]) {
      const noOrigin = await exports.default.fetch(`${APP}/api/app${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })
      expect(noOrigin.status, path).toBe(403)
      expect((await post(path, b, { origin: OWNER })).status, path).toBe(403)
      expect((await post(path, b, {}, `${OWNER}/api/owner`)).status, path).toBe(404)
      expect((await post(path, b, {}, `${OWNER}/api/app`)).status, path).toBe(404)
    }
    expect([await codesOf(b.email), await mailsTo(b.email)]).toEqual([0, 0])
  })

  it("the mail names the time and the device of the request, and dies with the code", async () => {
    await appUser("kode-surat@contoh.test")
    await ask("kode-surat@contoh.test", Date.UTC(2026, 11, 25, 3, 5))
    const { code, when, device: from } = await mailVars("kode-surat@contoh.test")
    expect(code).toMatch(/^\d{8}$/)
    expect(when).toBe("25 Des 2026, 10.05 WIB")
    expect(from).toBe("Chrome di Windows")
    const row = await env.DB.prepare("SELECT o.expires_at AS mail, c.expires_at AS code, c.created_at AS at FROM email_outbox o JOIN login_codes c ON c.email_hash = o.to_email_hash WHERE o.template_id = 'login_code' AND o.to_email_hash = ?").bind(await hashOf("kode-surat@contoh.test")).first<{ mail: number; code: number; at: number }>()
    expect(row!.mail).toBe(row!.code)
    expect(row!.code - row!.at).toBe(10 * MIN)
  })
})

describe("nothing tells whether an address has an account", () => {
  it("no account, disabled, Super Admin and demo: same answers and the same limits as a real one, no mail, no session", async () => {
    await appUser("kode-ada@contoh.test")
    const all = ["kode-ada@contoh.test", ...(await outsiders())]
    const seen: unknown[] = []
    for (const email of all) {
      const answers: unknown[] = []
      const { codeId, ...rest } = await ask(email)
      expect(codeId, email).toMatch(/^[0-9a-f-]{36}$/)
      answers.push(rest)
      const wrong = email === "kode-ada@contoh.test" && (await mailVars(email)).code === "00000000" ? "11111111" : "00000000"
      for (let i = 0; i < 6; i++) answers.push(await refusal(verify(codeId, wrong)))
      answers.push(await refusal(ask(email)))
      seen.push(answers)
    }
    for (const s of seen) expect(s).toEqual(seen[0])
    expect((seen[0] as { status?: number }[]).map((a) => a.status)).toEqual([undefined, 400, 400, 400, 400, 429, 429, 429])
    expect(await Promise.all(all.map(mailsTo))).toEqual([1, 0, 0, 0, 0])
    expect(await count("SELECT COUNT(*) AS n FROM login_codes WHERE user_id IS NULL AND code_hash LIKE 'none:%' AND email_hash IN (?, ?, ?, ?)", ...(await Promise.all(all.slice(1).map(hashOf))))).toBe(4)
  })

  it("wrong, unknown, expired, replaced, used, exhausted and malformed codes are refused with one message", async () => {
    await appUser("kode-tolak@contoh.test")
    const email = "kode-tolak@contoh.test"
    const old = await sent(email)
    const cur = await sent(email, T0 + 1)
    expect(await refusal(verify(old.codeId, old.code, T0 + 2))).toEqual(INVALID) // replaced by the newer one
    expect(await refusal(verify(cur.codeId, cur.wrong, T0 + 2))).toEqual(INVALID)
    expect(await refusal(verify(crypto.randomUUID(), cur.code, T0 + 2))).toEqual(INVALID)
    expect(await refusal(verify("x' OR 1=1", cur.code, T0 + 2))).toEqual(INVALID)
    expect(await refusal(verify(cur.codeId, "1234567", T0 + 2))).toEqual(INVALID)
    expect(await refusal(verify(cur.codeId, cur.code, T0 + 1 + 10 * MIN))).toEqual(INVALID)
    // The code of one request is worth nothing with the id of another.
    const other = await sent(email, T0 + 20 * MIN)
    expect(await refusal(verify(cur.codeId, other.code, T0 + 20 * MIN))).toEqual(INVALID)
    // Exhausted without a closed address: five tries spread over two windows.
    await env.DB.prepare("UPDATE login_codes SET attempts = 5 WHERE id = ?").bind(other.codeId).run()
    expect(await refusal(verify(other.codeId, other.code, T0 + 20 * MIN))).toEqual(INVALID)
    const uid = (await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first<{ id: string }>())!.id
    expect(await sessionsOf(uid)).toBe(1) // only the one `appUser` made
  })

  it("a suppressed address answers the same with and without an account, and writes nothing", async () => {
    await appUser("kode-pental@contoh.test")
    const all = ["kode-pental@contoh.test", "kode-pental-asing@contoh.test"]
    for (const e of all) await env.DB.prepare("INSERT INTO email_suppressions (to_email_hash, reason, created_at) VALUES (?, 'bounce', 1)").bind(await hashOf(e)).run()
    const [a, b] = [await refusal(ask(all[0]!)), await refusal(ask(all[1]!))]
    expect(a).toMatchObject({ status: 422, code: "EMAIL_SUPPRESSED" })
    expect(b).toEqual(a)
    expect(await Promise.all(all.map(codesOf))).toEqual([0, 0])
  })
})

describe("an account that changes between the mail and the code", () => {
  it.each([
    ["disabled", "UPDATE users SET status = 'disabled' WHERE id = ?"],
    ["made a Super Admin", "INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) VALUES (?, 'pending', 'active', 1, 1)"],
  ])("%s: the right code opens nothing", async (what, sql) => {
    const email = `kode-ubah-${what.length}@contoh.test`
    const u = await appUser(email)
    const c = await sent(email)
    await env.DB.prepare(sql).bind(u.id).run()
    expect(await refusal(verify(c.codeId, c.code))).toEqual(INVALID)
    expect(await sessionsOf(u.id)).toBe(1)
  })

  it("password change, password reset and email change each end the open code; other people's codes stay", async () => {
    const bystander = await appUser("kode-lain@contoh.test")
    const theirs = await sent("kode-lain@contoh.test")
    const next = "sandi-baru-kuat-7"

    const a = await appUser("kode-ganti@contoh.test")
    const c1 = await sent("kode-ganti@contoh.test")
    await changePassword(env, a.id, "", { current: PASSWORD, next }, T0 + 1)
    expect(await refusal(verify(c1.codeId, c1.code, T0 + 2))).toEqual(INVALID)

    const c2 = await sent("kode-ganti@contoh.test", T0 + 3)
    await requestPasswordReset(env, { email: "kode-ganti@contoh.test", ipHash: ip(), device: device(), origin: APP, now: T0 + 4 })
    const mail = await env.DB.prepare("SELECT payload_encrypted FROM email_outbox WHERE template_id = 'password_reset' AND to_email_hash = ?").bind(await hashOf("kode-ganti@contoh.test")).first<{ payload_encrypted: string }>()
    const { link } = JSON.parse(await decryptString(env.KEK_SECRET, mail!.payload_encrypted, "email")) as { link: string }
    await resetPassword(env, { token: link.split("/atur-sandi#")[1], password: PASSWORD, now: T0 + 5 })
    expect(await refusal(verify(c2.codeId, c2.code, T0 + 6))).toEqual(INVALID)

    const c3 = await sent("kode-ganti@contoh.test", T0 + 7)
    const { otpId } = await requestEmailChange(env, a.id, { email: "kode-pindah@contoh.test", password: PASSWORD }, ip(), T0 + 8)
    const otp = await env.DB.prepare("SELECT payload_encrypted FROM email_outbox WHERE template_id = 'email_change_otp' AND to_email_hash = ?").bind(await hashOf("kode-pindah@contoh.test")).first<{ payload_encrypted: string }>()
    const { code } = JSON.parse(await decryptString(env.KEK_SECRET, otp!.payload_encrypted, "email")) as { code: string }
    await confirmEmailChange(env, a.id, "", { otpId, code }, ip(), T0 + 9)
    expect(await refusal(verify(c3.codeId, c3.code, T0 + 10))).toEqual(INVALID)

    expect((await verify(theirs.codeId, theirs.code, T0 + 11)).userId).toBe(bystander.id)
  })

  it("a code mailed to an address the account has left opens nothing", async () => {
    // The request read the account just before the email change and wrote its code just after it, so nothing ended it.
    const u = await appUser("kode-lama@contoh.test")
    const c = await sent("kode-lama@contoh.test")
    await env.DB.prepare("UPDATE users SET email = 'kode-anyar@contoh.test' WHERE id = ?").bind(u.id).run()
    expect(await refusal(verify(c.codeId, c.code))).toEqual(INVALID)
    expect(await sessionsOf(u.id)).toBe(1)
  })

  it("a code session changes no password and no email without the current password", async () => {
    await appUser("kode-lemah@contoh.test")
    const c = await sent("kode-lemah@contoh.test")
    const { sessionToken } = await verify(c.codeId, c.code)
    const cookie = `dev_ge_app=${sessionToken}`
    expect((await appPost("/account/password", cookie, { next: "sandi-pencuri-9" })).status).toBe(400)
    expect((await appPost("/account/email/request", cookie, { email: "pencuri@contoh.test" })).status).toBe(400)
  })
})

describe("the session a code opens", () => {
  const alerts = async (email: string) => count("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'security_alert' AND to_email_hash = ?", await hashOf(email))
  const tenant = (id: string) => env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES (?1, ?1, 'Gerai Kode', 'active', 1, 1)").bind(id)

  it("a Kasir on a new device gets the alert with a code, and still none with the password", async () => {
    const email = "kode-kasir@contoh.test"
    const u = await appUser(email)
    await env.DB.batch([tenant("kode-k"), env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES ('kode-k', ?, 'cashier', 'active', 1)").bind(u.id)])
    await login(env, { email, password: PASSWORD, ctx: "app", ipHash: ip(), device: device("hp-lama"), origin: APP, now: T0 })
    expect(await alerts(email)).toBe(0)
    const c = await sent(email)
    expect((await verifyLoginCode(env, { codeId: c.codeId, code: c.code, ipHash: ip(), device: device("hp-asing"), origin: APP, now: T0 })).newDevice).toBe(true)
    expect(await alerts(email)).toBe(1)
    const d = await sent(email, T0 + 1)
    expect((await verifyLoginCode(env, { codeId: d.codeId, code: d.code, ipHash: ip(), device: device("hp-asing"), origin: APP, now: T0 + 1 })).newDevice).toBe(false)
    expect(await alerts(email)).toBe(1)
  })

  it("a Kasir whose access was revoked after asking for the code gets a session without a gerai", async () => {
    const email = "kode-cabut@contoh.test"
    const u = await appUser(email)
    await env.DB.batch([tenant("kode-c"), env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES ('kode-c', ?, 'cashier', 'active', 1)").bind(u.id)])
    const c = await sent(email)
    await env.DB.prepare("UPDATE tenant_members SET status = 'revoked', revoked_at = 1 WHERE user_id = ?").bind(u.id).run()
    await verify(c.codeId, c.code)
    expect(await count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND active_tenant_id IS NOT NULL", u.id)).toBe(0)
  })

  it("promotion to Super Admin in the console ends the open code", async () => {
    const email = "kode-naik@contoh.test"
    await appUser(email)
    await ask(email)
    expect((await ownerPost("/admins", await adminSession(), { email, reason: "tim operasional baru" })).status).toBe(201)
    expect(await count("SELECT COUNT(*) AS n FROM login_codes WHERE email_hash = ? AND revoked_at IS NOT NULL", await hashOf(email))).toBe(1)
  })

  it("an account that changes in the very moment of sign-in: the batch is rolled back whole", async () => {
    const email = "kode-detik@contoh.test"
    const u = await appUser(email)
    const c = await sent(email)
    // The account is disabled right before the last batch, after every earlier read said yes.
    const real = env.DB.batch.bind(env.DB)
    let batches = 0
    const db = new Proxy(env.DB, {
      get: (t, k) => {
        if (k === "batch") return async (s: D1PreparedStatement[]) => {
          if (++batches === 2) await env.DB.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").bind(u.id).run()
          return real(s)
        }
        const v = Reflect.get(t, k) as unknown
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v
      },
    })
    expect(await refusal(verifyLoginCode({ ...env, DB: db }, { codeId: c.codeId, code: c.code, ipHash: ip(), device: device("hp-detik"), origin: APP, now: T0 }))).toEqual(INVALID)
    expect(batches).toBe(2)
    expect(await sessionsOf(u.id)).toBe(1)
    expect(await count("SELECT COUNT(*) AS n FROM known_devices WHERE user_id = ?", u.id)).toBe(0)
    expect(await alerts(email)).toBe(0)
    expect(await count("SELECT COUNT(*) AS n FROM login_codes WHERE id = ? AND consumed_at IS NULL", c.codeId)).toBe(1)
  })

  it.each(["password", "code"])("signing in with a %s ends the session this browser still carried, on app. only", async (how) => {
    const [old, next] = [await appUser(`kode-dulu-${how}@contoh.test`), await appUser(`kode-kini-${how}@contoh.test`)]
    const email = `kode-kini-${how}@contoh.test`
    let res: Response
    if (how === "password") res = await post("/auth/login", { email, password: PASSWORD, turnstileToken: "ok" }, { cookie: old.cookie })
    else {
      const { codeId } = ((await (await post("/auth/login/code/request", { email, turnstileToken: "ok" })).json()) as { data: { codeId: string } }).data
      res = await post("/auth/login/code/verify", { codeId, code: (await mailVars(email)).code }, { cookie: old.cookie })
    }
    expect(res.status).toBe(200)
    expect([await sessionsOf(old.id), await sessionsOf(next.id)]).toEqual([0, 2]) // `appUser` made one for `next`, on another browser
    // A refused sign-in ends nothing.
    expect((await post("/auth/login", { email, password: "salah-sekali-1", turnstileToken: "ok" }, { cookie: next.cookie })).status).toBe(401)
    expect(await sessionsOf(next.id)).toBe(2)
  })

  it("an accepted invitation and a finished sign-up also end the session this browser carried", async () => {
    const owner = await appUser("kode-undang@contoh.test")
    const carried = [await appUser("kode-bawa-1@contoh.test"), await appUser("kode-bawa-2@contoh.test")] as const
    await env.DB.batch([tenant("kode-u"), env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES ('kode-u', ?, 'gerai_admin', 'active', 1)").bind(owner.id)])
    const mailed = async (template: string, to: string) => {
      const row = await env.DB.prepare("SELECT payload_encrypted FROM email_outbox WHERE template_id = ? AND to_email_hash = ?").bind(template, await hashOf(to)).first<{ payload_encrypted: string }>()
      return JSON.parse(await decryptString(env.KEK_SECRET, row!.payload_encrypted, "email")) as { link: string; code: string }
    }
    await createInvitation(env, { tenantId: "kode-u", tenantName: "Gerai Kode", inviterId: owner.id, inviterName: "Ani", email: "kode-diundang@contoh.test", origin: APP, now: Date.now() })
    const token = (await mailed("kasir_invite", "kode-diundang@contoh.test")).link.split("/undangan#")[1]
    expect((await post("/auth/invitations/accept", { token: token, name: "Budi", password: "sandi-undangan-3" }, { cookie: carried[0].cookie })).status).toBe(201)
    expect(await sessionsOf(carried[0].id)).toBe(0)

    const email = "kode-daftar@contoh.test"
    const { otpId } = ((await (await post("/auth/signup/request", { email, turnstileToken: "ok" })).json()) as { data: { otpId: string } }).data
    const { code } = await mailed("signup_otp", email)
    const { ticket } = ((await (await post("/auth/signup/verify", { otpId, code })).json()) as { data: { ticket: string } }).data
    expect((await post("/auth/signup/complete", { ticket, name: "Citra", password: "sandi-daftar-4" }, { cookie: carried[1].cookie })).status).toBe(201)
    expect(await sessionsOf(carried[1].id)).toBe(0)
  })
})

describe("guessing", () => {
  it("many wrong tries at once never pass a budget that has one try left: one is compared, the others are refused", async () => {
    const email = "kode-serbu@contoh.test"
    await appUser(email)
    const eh = await hashOf(email)
    for (const [key, left] of [["code-wrong", 5], ["code-wrong-day", 10], ["code-wrong-month", 30]] as const) {
      await env.DB.prepare("DELETE FROM auth_throttle WHERE substr(key, -length(?1)) = ?1").bind(eh).run()
      const c = await sent(email)
      await env.DB.prepare("INSERT INTO auth_throttle (key, count, window_started_at) VALUES (?, ?, ?)").bind(`${key}:${eh}`, left - 1, T0).run()
      const wave = await Promise.all([...Array.from({ length: 4 }, () => refusal(verify(c.codeId, c.wrong))), refusal(verify(c.codeId, c.wrong))])
      expect(wave.map((r) => r.status), key).toEqual([429, 429, 429, 429, 429])
      expect(await count("SELECT count AS n FROM auth_throttle WHERE key = ?", `${key}:${eh}`), key).toBe(left)
      expect(await count("SELECT attempts AS n FROM login_codes WHERE id = ?", c.codeId), key).toBe(1)
      expect((await refusal(verify(c.codeId, c.code))).status, key).toBe(429) // the right one as well
    }
  })

  it("five parallel wrong tries spend the code: the right one afterwards fails, and no sixth try is compared", async () => {
    await appUser("kode-balap@contoh.test")
    const c = await sent("kode-balap@contoh.test")
    const all = await Promise.all(Array.from({ length: 8 }, () => refusal(verify(c.codeId, c.wrong))))
    expect(all.every((r) => r.status === 400 || r.status === 429)).toBe(true)
    expect((await env.DB.prepare("SELECT attempts FROM login_codes WHERE id = ?").bind(c.codeId).first<{ attempts: number }>())!.attempts).toBe(5)
    expect(await refusal(verify(c.codeId, c.code))).toMatchObject({ status: 429 })
    // Also when the address is open again.
    await env.DB.prepare("DELETE FROM auth_throttle WHERE key LIKE 'code-wrong%'").run()
    expect(await refusal(verify(c.codeId, c.code))).toEqual(INVALID)
  })

  it("two requests with the right code at once: one session", async () => {
    const u = await appUser("kode-kembar@contoh.test")
    const c = await sent("kode-kembar@contoh.test")
    const r = await Promise.allSettled([verify(c.codeId, c.code), verify(c.codeId, c.code)])
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1)
    expect(await sessionsOf(u.id)).toBe(2) // `appUser` made the first
  })

  it("the address closes at 5 in 15 minutes, 10 in 24 hours and 30 in 30 days, and says how long and what still works", async () => {
    const email = "kode-jatah@contoh.test"
    await appUser(email)
    const closed = async (now: number) => (await refusal(ask(email, now))).message
    const until = (wait: string) => `Terlalu banyak percobaan. Masuk dengan kata sandi, atau coba lagi dalam ${wait}.`
    const start = T0
    await guess(email, 5, start)
    const rows = await codesOf(email)
    const fifth = await ask(email, start + 5 * MIN).catch((e: AppError) => e)
    expect(fifth).toMatchObject({ status: 429, userMessage: until("10 menit"), headers: { "retry-after": "600" } })
    expect(await codesOf(email)).toBe(rows) // no row, no mail
    expect(await mailsTo(email)).toBe(rows)
    await guess(email, 5, start + 15 * MIN)
    expect(await closed(start + 31 * MIN)).toBe(until("1 hari"))
    expect(await closed(start + 20 * HOUR)).toBe(until("4 jam"))
    for (const day of [1, 2]) {
      await guess(email, 5, start + day * DAY)
      await guess(email, 5, start + day * DAY + 15 * MIN)
    }
    expect(await closed(start + 4 * DAY)).toBe(until("26 hari"))
    // The month is over: codes work again.
    expect((await sent(email, start + 30 * DAY)).code).toMatch(/^\d{8}$/)
  })

  it("a sign-in clears the 15-minute budget only; the day and the month keep counting", async () => {
    const email = "kode-sisa@contoh.test"
    await appUser(email)
    const c = await sent(email)
    for (let i = 0; i < 4; i++) await verify(c.codeId, c.wrong).catch(() => undefined)
    await verify(c.codeId, c.code)
    const eh = await hashOf(email)
    const left = async (k: string) => (await env.DB.prepare("SELECT count FROM auth_throttle WHERE key = ?").bind(`${k}:${eh}`).first<{ count: number }>())?.count ?? 0
    expect([await left("code-wrong"), await left("code-wrong-day"), await left("code-wrong-month")]).toEqual([0, 4, 4])
    // The right code on the last try of the day still works and gives its own try back.
    await env.DB.prepare("UPDATE auth_throttle SET count = 9 WHERE key = ?").bind(`code-wrong-day:${eh}`).run()
    const again = await sent(email, T0 + 1)
    await verify(again.codeId, `${again.code.slice(0, 4)} ${again.code.slice(4)}`, T0 + 1) // typed as the email shows it
    expect([await left("code-wrong"), await left("code-wrong-day"), await left("code-wrong-month")]).toEqual([0, 9, 4])
  })

  it("code and password limits do not touch each other", async () => {
    const email = "kode-pisah@contoh.test"
    const u = await appUser(email)
    const pw = (password: string, now = T0, d = "dev-lain") => login(env, { email, password, ctx: "app", ipHash: ip(), device: device(d), origin: APP, now })
    for (let i = 0; i < 11; i++) await pw("salah-sekali-1").catch(() => undefined)
    expect((await refusal(pw(PASSWORD))).status).toBe(429)
    const c = await sent(email)
    expect((await verify(c.codeId, c.code)).userId).toBe(u.id)
    expect((await refusal(pw(PASSWORD))).status).toBe(429) // a code sign-in does not open the password again elsewhere
    expect((await pw(PASSWORD, T0, "dev-1")).userId).toBe(u.id) // only in the browser that is known now

    await guess(email, 5, T0 + 16 * MIN)
    expect((await refusal(ask(email, T0 + 16 * MIN))).status).toBe(429)
    expect((await pw(PASSWORD, T0 + 16 * MIN)).userId).toBe(u.id)
    await requestPasswordReset(env, { email, ipHash: ip(), device: device(), origin: APP, now: T0 + 16 * MIN })
    expect(await count("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'password_reset' AND to_email_hash = ?", await hashOf(email))).toBe(1)
  })

  it("one IP checks at most 30 codes in 15 minutes, whatever the address", async () => {
    await appUser("kode-ip@contoh.test")
    const c = await sent("kode-ip@contoh.test")
    for (let i = 0; i < 30; i++) expect((await refusal(verify(crypto.randomUUID(), "00000000", T0, "satu-ip"))).status).toBe(400)
    expect(await refusal(verify(c.codeId, c.code, T0, "satu-ip"))).toMatchObject({ status: 429 })
    expect((await verify(c.codeId, c.code, T0, "ip-lain")).userId).toBeTruthy()
  })
})

describe("limits per network and locks", () => {
  it("IPv6 counts per /64, IPv4-mapped is the IPv4 address", async () => {
    const cases = {
      "203.0.113.7": "203.0.113.7",
      "::ffff:203.0.113.7": "203.0.113.7",
      "::FFFF:cb00:7107": "203.0.113.7",
      "2001:db8:abcd:12::1": "2001:db8:abcd:12::/64",
      "2001:0DB8:abcd:0012:ffff:1:2:3": "2001:db8:abcd:12::/64",
      "2001:db8::1": "2001:db8:0:0::/64",
      "::1": "0:0:0:0::/64",
      unknown: "unknown",
    }
    for (const [raw, group] of Object.entries(cases)) expect(ipGroup(raw), raw).toBe(group)
    const of = (addr: string) => ipHash("p", new Request(APP, { headers: { "cf-connecting-ip": addr } }))
    expect(await of("2001:db8:1:2::1")).toBe(await of("2001:db8:1:2:9:9:9:9"))
    expect(await of("2001:db8:1:2::1")).not.toBe(await of("2001:db8:1:3::1"))
  })

  it("a shorter lock never shortens a longer one", async () => {
    await throttle.lock(env.DB, "kunci-lama", T0 + DAY, T0).run()
    await throttle.lock(env.DB, "kunci-lama", T0 + MIN, T0).run()
    expect(await throttle.lockedUntil(env.DB, "kunci-lama", T0)).toBe(T0 + DAY)
    await throttle.lock(env.DB, "kunci-lama", T0 + 2 * DAY, T0).run()
    expect(await throttle.lockedUntil(env.DB, "kunci-lama", T0)).toBe(T0 + 2 * DAY)
  })
})

describe("sending", () => {
  it("3 per address in 15 minutes and 10 in 24 hours; a refused request writes and sends nothing", async () => {
    const email = "kode-kirim@contoh.test"
    await appUser(email)
    for (let i = 0; i < 3; i++) await ask(email, T0)
    expect((await refusal(ask(email, T0))).status).toBe(429)
    expect([await codesOf(email), await mailsTo(email)]).toEqual([3, 3])
    for (let i = 1; i <= 7; i++) await ask(email, T0 + Math.ceil(i / 3) * 15 * MIN)
    for (let i = 0; i < 4; i++) expect((await refusal(ask(email, T0 + 2 * HOUR))).message).toContain("22 jam")
    // The day limit is read first: its refusals never use up the 15-minute one.
    expect(await count("SELECT count AS n FROM auth_throttle WHERE key = ?", `code-send:${await hashOf(email)}`)).toBeLessThanOrEqual(3)
    expect([await codesOf(email), await mailsTo(email)]).toEqual([10, 10])
    await ask(email, T0 + DAY)
  })

  it("one IP sends 10 an hour over all addresses, and its refusals never use up an address's limit", async () => {
    for (let i = 0; i < 10; i++) await ask(`kode-massal-${i}@contoh.test`, T0, "pengirim")
    const email = "kode-massal-korban@contoh.test"
    for (let i = 0; i < 4; i++) expect((await refusal(ask(email, T0, "pengirim"))).status).toBe(429)
    expect(await codesOf(email)).toBe(0)
    for (let i = 0; i < 3; i++) await ask(email, T0)
    expect(await codesOf(email)).toBe(3)
  })

  it("a reset link is limited to 10 per address in 24 hours, with the real wait", async () => {
    const email = "kode-tautan@contoh.test"
    await appUser(email)
    const reset = (now: number) => requestPasswordReset(env, { email, ipHash: ip(), device: device(), origin: APP, now })
    for (let i = 0; i < 10; i++) await reset(T0 + i * 15 * MIN)
    expect(await refusal(reset(T0 + 4 * HOUR))).toEqual({ status: 429, code: "TOO_MANY_ATTEMPTS", message: "Terlalu banyak permintaan tautan. Coba lagi dalam 20 jam." })
    expect(await count("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'password_reset' AND to_email_hash = ?", await hashOf(email))).toBe(10)
    await reset(T0 + DAY)
  })
})

describe("logs", () => {
  it("events carry an outcome only: never the code, the address or the codeId", async () => {
    const lines: string[] = []
    for (const m of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")))
    const email = "kode-sunyi@contoh.test"
    await appUser(email)
    const c = await sent(email)
    await verify(c.codeId, c.wrong).catch(() => undefined)
    await verify(c.codeId, c.code)
    await ask("kode-sunyi-asing@contoh.test")
    await guess(email, 5, T0 + 16 * MIN)
    await ask(email, T0 + 16 * MIN).catch(() => undefined)
    const all = lines.join("\n")
    for (const o of ["sent", "wrong", "verified", "not_eligible", "locked", "limited"]) expect(all, o).toMatch(new RegExp(`auth\\.code.*"outcome":"${o}"`))
    for (const secret of [c.code, c.codeId, email, await hashOf(email), "kode-sunyi-asing"]) expect(all).not.toContain(secret)
  })
})
