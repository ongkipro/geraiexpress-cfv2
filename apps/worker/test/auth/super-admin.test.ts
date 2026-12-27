import { env, exports } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { login as flowLogin } from "../../src/auth/flows"
import { hashPassword } from "../../src/auth/password"
import { hotp, stepAt } from "../../src/auth/totp"
import { IMPERSONATION_PATTERNS } from "../../src/api/owner"
import { ROUTES } from "../../src/api/registry"
import { scanOwnerRoutes } from "../../../../scripts/ci/route-scan-lib.mjs"
import { handleBootstrapAdmin } from "../../src/ops/bootstrap-admin"

const OWNER = "http://owner.geraiexpress.localhost:8787"
const APP = "http://app.geraiexpress.localhost:8787"
const H = (cookie?: string) => ({ "content-type": "application/json", origin: OWNER, "cf-connecting-ip": "198.51.100.9", "user-agent": "Mozilla/5.0 (Macintosh; Mac OS X) Safari/605", ...(cookie ? { cookie } : {}) })
const post = (path: string, body: unknown, cookie?: string) => exports.default.fetch(`${OWNER}/api/owner${path}`, { method: "POST", headers: H(cookie), body: JSON.stringify(body) })
const get = (path: string, cookie?: string) => exports.default.fetch(`${OWNER}/api/owner${path}`, { headers: cookie ? { cookie } : {} })
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!

async function makeUser(email: string, password = "admin-kuat-123") {
  const id = crypto.randomUUID()
  const t = Date.now()
  await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at) VALUES (?1, ?2, 'Admin', ?3, 'active', ?4, ?4, ?4, ?4)")
    .bind(id, email, await hashPassword(password, env.AUTH_SESSION_PEPPER), t)
    .run()
  return id
}

/** Logs in on owner., enrols TOTP and returns an aal2 cookie plus the secret. */
async function adminSession(email: string) {
  const login = await post("/auth/login", { email, password: "admin-kuat-123", turnstileToken: "ok" })
  expect(login.status).toBe(200)
  const cookie = cookieOf(login)
  expect(cookie.startsWith("dev_ge_owner=")).toBe(true)
  const enrol = await post("/auth/totp/enrol", {}, cookie)
  const { secret, otpauthUri } = ((await enrol.json()) as { data: { secret: string; otpauthUri: string } }).data
  expect(otpauthUri).toMatch(/^otpauth:\/\/totp\/GeraiExpress%20Super%20Admin/)
  const code = await hotp(secret, stepAt(Date.now()))
  const verified = await post("/auth/totp/verify", { code }, cookie)
  expect(verified.status).toBe(200)
  return { cookie: cookieOf(verified), secret }
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM auth_throttle").run()
})

describe("Super Admin TOTP and aal2 (TASK-106, DEC-209)", () => {
  it("bootstraps the first admin once; a non-admin cannot log in on owner.", async () => {
    await makeUser("pertama@contoh.test")
    const boot = (email: string) =>
      exports.default.fetch(`${OWNER}/internal/ops/bootstrap-admin`, { method: "POST", headers: { authorization: "Bearer test-ops-token", "content-type": "application/json" }, body: JSON.stringify({ email }) })
    expect((await boot("pertama@contoh.test")).status).toBe(201)
    expect((await boot("pertama@contoh.test")).status).toBe(409) // same account twice
    // Outside local development only the very first admin can be bootstrapped.
    await makeUser("kedua@contoh.test")
    const staging = { ...env, GX_ENV: "staging" } as unknown as Env
    const req = new Request(`${OWNER}/internal/ops/bootstrap-admin`, { method: "POST", headers: { authorization: "Bearer test-ops-token" }, body: JSON.stringify({ email: "kedua@contoh.test" }) })
    expect((await handleBootstrapAdmin(req, staging)).status).toBe(409)
    await makeUser("biasa@contoh.test")
    expect((await post("/auth/login", { email: "biasa@contoh.test", password: "admin-kuat-123" })).status).toBe(400)
    expect((await post("/auth/login", { email: "biasa@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" })).status).toBe(401)
  })

  it("bootstrap refuses an empty bearer and an environment with no OPS_TOKEN (an empty compare is never a match)", async () => {
    await makeUser("tanpatoken@contoh.test")
    const admins = () => env.DB.prepare("SELECT COUNT(*) AS n FROM super_admins").first<number>("n")
    const before = await admins()
    const req = (authorization?: string) =>
      new Request(`${OWNER}/internal/ops/bootstrap-admin`, { method: "POST", headers: authorization === undefined ? {} : { authorization }, body: JSON.stringify({ email: "tanpatoken@contoh.test" }) })
    const unset = { ...env, OPS_TOKEN: "" } as unknown as Env
    expect((await handleBootstrapAdmin(req(""), unset)).status).toBe(401)
    expect((await handleBootstrapAdmin(req("Bearer "), unset)).status).toBe(401)
    expect((await handleBootstrapAdmin(req(), unset)).status).toBe(401)
    expect((await handleBootstrapAdmin(req("Bearer "), env as unknown as Env)).status).toBe(401)
    expect(await admins()).toBe(before)
  })

  it("aal1 can only complete TOTP; aal2 opens the console; a wrong or replayed code is refused", async () => {
    await makeUser("a1@contoh.test")
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email = 'a1@contoh.test'").run()
    const login = await post("/auth/login", { email: "a1@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" })
    const cookie = cookieOf(login)
    expect(await login.json()).toMatchObject({ data: { totp: "enrol" } })
    const me = await get("/auth/me", cookie)
    expect(me.status).toBe(401)
    // Not yet enrolled: the console is told to show enrolment (a reload must not land on the code prompt).
    expect(((await me.json()) as { error: { code: string } }).error.code).toBe("TOTP_ENROL_REQUIRED")
    const { secret } = ((await (await post("/auth/totp/enrol", {}, cookie)).json()) as { data: { secret: string } }).data
    expect((await post("/auth/totp/verify", { code: "000000" }, cookie)).status).toBe(400)
    const code = await hotp(secret, stepAt(Date.now()))
    const verified = await post("/auth/totp/verify", { code }, cookie)
    expect(verified.status).toBe(200)
    const stepped = cookieOf(verified)
    expect((await get("/auth/me", stepped)).status).toBe(200)
    // Replay of the same code on a new session is refused.
    const login2 = cookieOf(await post("/auth/login", { email: "a1@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }))
    expect((await post("/auth/totp/verify", { code }, login2)).status).toBe(400)
    // Secret is stored encrypted only.
    const row = await env.DB.prepare("SELECT totp_secret_encrypted FROM super_admins WHERE user_id = (SELECT id FROM users WHERE email = 'a1@contoh.test')").first<{ totp_secret_encrypted: string }>()
    expect(row!.totp_secret_encrypted).not.toContain(secret)
    // Enrolment is shown once: a second enrol while active is refused.
    expect((await post("/auth/totp/enrol", {}, stepped)).status).toBe(409)
  })

  it("5 wrong TOTP codes lock TOTP for 15 minutes", async () => {
    await makeUser("a2@contoh.test")
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email = 'a2@contoh.test'").run()
    const cookie = cookieOf(await post("/auth/login", { email: "a2@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }))
    await post("/auth/totp/enrol", {}, cookie)
    for (let i = 0; i < 5; i++) await post("/auth/totp/verify", { code: "000001" }, cookie)
    expect((await post("/auth/totp/verify", { code: "000001" }, cookie)).status).toBe(429)
  })

  it("recency: a sensitive READ and a MUTATION need a TOTP within 15 minutes", async () => {
    await makeUser("a3@contoh.test")
    await makeUser("a4@contoh.test")
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email = 'a3@contoh.test'").run()
    const { cookie, secret } = await adminSession("a3@contoh.test")
    expect((await get("/audit", cookie)).status).toBe(200)
    expect((await post("/admins", { email: "a4@contoh.test", reason: "tambah admin operasional" }, cookie)).status).toBe(201)
    await env.DB.prepare("UPDATE sessions SET totp_verified_at = totp_verified_at - 900001 WHERE user_id = (SELECT id FROM users WHERE email = 'a3@contoh.test')").run()
    const read = await get("/audit", cookie)
    expect(read.status).toBe(401)
    expect(((await read.json()) as { error: { message: string } }).error.message).toBe("Konfirmasi ulang TOTP untuk melanjutkan.")
    expect((await post("/admins/x/totp-reset", { reason: "uji akses" }, cookie)).status).toBe(401)
    // Non-sensitive aal2 reads still work.
    expect((await get("/auth/me", cookie)).status).toBe(200)
    // Re-TOTP restores access.
    const code = await hotp(secret, stepAt(Date.now()) + 1)
    const again = await post("/auth/totp/verify", { code }, cookie)
    expect(again.status).toBe(200)
    expect((await get("/audit", cookieOf(again))).status).toBe(200)
  })

  it("recovery: another admin resets a TOTP with reason + audit; never their own; the target's sessions end", async () => {
    const targetId = await makeUser("a5@contoh.test")
    await makeUser("a6@contoh.test")
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email IN ('a5@contoh.test','a6@contoh.test')").run()
    const target = await adminSession("a5@contoh.test")
    const actor = await adminSession("a6@contoh.test")
    const actorId = (await env.DB.prepare("SELECT id FROM users WHERE email = 'a6@contoh.test'").first<{ id: string }>())!.id
    expect((await post(`/admins/${targetId}/totp-reset`, {}, actor.cookie)).status).toBe(422) // reason required
    expect((await post(`/admins/${actorId}/totp-reset`, { reason: "uji diri sendiri" }, actor.cookie)).status).toBe(409)
    expect((await post(`/admins/${targetId}/totp-reset`, { reason: "HP admin hilang" }, actor.cookie)).status).toBe(200)
    // An account that is no Super Admin: nothing changed, so nothing is recorded.
    expect((await post("/admins/bukan-admin/totp-reset", { reason: "salah pilih akun" }, actor.cookie)).status).toBe(404)
    expect(await env.DB.prepare("SELECT 1 FROM audit_logs WHERE target_id = 'bukan-admin'").first()).toBeNull()
    expect((await get("/auth/me", target.cookie)).status).toBe(401)
    const audit = await env.DB.prepare("SELECT actor_id, action, target_id, reason FROM audit_logs WHERE action = 'super_admin.totp_reset' AND target_id = ?").bind(targetId).first()
    expect(audit).toEqual({ actor_id: actorId, action: "super_admin.totp_reset", target_id: targetId, reason: "HP admin hilang" })
    // The reset admin enrols again on next login (QR shown once more).
    const relog = cookieOf(await post("/auth/login", { email: "a5@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }))
    expect((await post("/auth/totp/enrol", {}, relog)).status).toBe(200)
  })

  it("offboarding: another admin is disabled with reason + audit; never self; sessions end; two at once leave one active", async () => {
    const ids = [await makeUser("b1@contoh.test"), await makeUser("b2@contoh.test")]
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email IN ('b1@contoh.test','b2@contoh.test')").run()
    const a = await adminSession("b1@contoh.test")
    const b = await adminSession("b2@contoh.test")
    const audits = () => env.DB.prepare("SELECT actor_id, target_id, reason FROM audit_logs WHERE action = 'super_admin.disable'").all().then((r) => r.results)
    expect((await post(`/admins/${ids[1]}/disable`, {}, a.cookie)).status).toBe(422) // reason required
    expect((await post(`/admins/${ids[0]}/disable`, { reason: "uji diri sendiri" }, a.cookie)).status).toBe(409)
    expect((await post("/admins/tidak-ada/disable", { reason: "uji akses" }, a.cookie)).status).toBe(404)
    expect(await audits()).toEqual([])
    expect((await post(`/admins/${ids[1]}/disable`, { reason: "sudah tidak bekerja" }, a.cookie)).status).toBe(200)
    expect(await audits()).toEqual([{ actor_id: ids[0], target_id: ids[1], reason: "sudah tidak bekerja" }])
    expect((await get("/auth/me", b.cookie)).status).toBe(401)
    expect((await post("/auth/login", { email: "b2@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" })).status).toBe(401)
    expect((await post(`/admins/${ids[1]}/disable`, { reason: "sudah tidak bekerja" }, a.cookie)).status).toBe(409)
    expect(await audits()).toHaveLength(1)
    // Activated again, then both disable each other at the same moment.
    expect((await post("/admins", { email: "b2@contoh.test", reason: "bekerja kembali" }, a.cookie)).status).toBe(201)
    await env.DB.prepare("UPDATE sessions SET revoked_at = NULL WHERE user_id = ?").bind(ids[1]).run()
    await Promise.all([post(`/admins/${ids[1]}/disable`, { reason: "saling cabut" }, a.cookie), post(`/admins/${ids[0]}/disable`, { reason: "saling cabut" }, b.cookie)])
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM super_admins WHERE status = 'active' AND user_id IN (?, ?)").bind(ids[0], ids[1]).first<{ n: number }>()
    expect(left?.n).toBe(1)
    expect(await audits()).toHaveLength(2)
  })

  it("re-adding a disabled admin starts a new TOTP enrolment; adding an active admin is refused without an audit row", async () => {
    const ids = [await makeUser("c1@contoh.test"), await makeUser("c2@contoh.test")]
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email IN ('c1@contoh.test','c2@contoh.test')").run()
    const a = await adminSession("c1@contoh.test")
    const b = await adminSession("c2@contoh.test")
    await env.DB.prepare("INSERT INTO super_admin_recovery_codes (id, user_id, code_hash, created_at) VALUES ('rc-c2', ?, ?, 1)").bind(ids[1], "a".repeat(64)).run()
    const row = () => env.DB.prepare("SELECT totp_secret_encrypted, totp_state, totp_last_step, status FROM super_admins WHERE user_id = ?").bind(ids[1]).first()
    const enrols = () => env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'super_admin.enrol' AND target_id = ?").bind(ids[1]).first<{ n: number }>().then((r) => r?.n)
    // Already active: refused, the second factor is untouched and nothing is recorded.
    const before = await row()
    const dup = await post("/admins", { email: "c2@contoh.test", reason: "salah pilih akun" }, a.cookie)
    expect(dup.status).toBe(409)
    expect(((await dup.json()) as { error: { code: string } }).error.code).toBe("ADMIN_EXISTS")
    expect(await row()).toEqual(before)
    expect(await enrols()).toBe(0)
    expect(await env.DB.prepare("SELECT 1 FROM super_admin_recovery_codes WHERE user_id = ?").bind(ids[1]).first()).not.toBeNull()
    // Disabled, then added again: the old secret, step and backup codes are gone.
    expect((await post(`/admins/${ids[1]}/disable`, { reason: "sudah tidak bekerja" }, a.cookie)).status).toBe(200)
    expect((await post("/admins", { email: "c2@contoh.test", reason: "bekerja kembali" }, a.cookie)).status).toBe(201)
    expect(await row()).toEqual({ totp_secret_encrypted: null, totp_state: "pending", totp_last_step: null, status: "active" })
    expect(await enrols()).toBe(1)
    expect(await env.DB.prepare("SELECT 1 FROM super_admin_recovery_codes WHERE user_id = ?").bind(ids[1]).first()).toBeNull()
    // The old authenticator no longer completes a sign-in; the old session stays ended.
    expect((await get("/auth/me", b.cookie)).status).toBe(401)
    const relog = cookieOf(await post("/auth/login", { email: "c2@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }))
    expect((await post("/auth/totp/verify", { code: await hotp(b.secret, stepAt(Date.now()) + 1) }, relog)).status).not.toBe(200)
    expect((await post("/auth/totp/enrol", {}, relog)).status).toBe(200)
  })

  it("two re-adds of a disabled admin at the same moment: one 201, one 409 and one enrol audit row", async () => {
    const ids = [await makeUser("e1@contoh.test"), await makeUser("e2@contoh.test"), await makeUser("e3@contoh.test")]
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email IN ('e1@contoh.test','e2@contoh.test','e3@contoh.test')").run()
    const a = await adminSession("e1@contoh.test")
    const b = await adminSession("e2@contoh.test")
    await env.DB.prepare("UPDATE super_admins SET status = 'disabled', totp_secret_encrypted = 'lama', totp_state = 'active', totp_last_step = 7 WHERE user_id = ?").bind(ids[2]).run()
    // Both requests pass the "already active?" read before either writes: each enrol batch waits for the other to arrive.
    let prepared = false
    let arrived = 0
    let both = () => {}
    const together = new Promise<void>((done) => (both = done))
    const prepare = env.DB.prepare.bind(env.DB)
    const batch = env.DB.batch.bind(env.DB)
    const spies = [
      vi.spyOn(env.DB, "prepare").mockImplementation((q: string) => {
        if (q.includes("INSERT INTO super_admins")) prepared = true
        return prepare(q)
      }),
      vi.spyOn(env.DB, "batch").mockImplementation(async (statements) => {
        if (prepared) {
          prepared = false
          if (++arrived === 2) both()
          await together
        }
        return batch(statements) as never
      }),
    ]
    const answers = await Promise.all([post("/admins", { email: "e3@contoh.test", reason: "bekerja kembali" }, a.cookie), post("/admins", { email: "e3@contoh.test", reason: "bekerja kembali" }, b.cookie)]).finally(() => spies.forEach((x) => x.mockRestore()))
    expect(arrived).toBe(2)
    expect(answers.map((r) => r.status).sort()).toEqual([201, 409])
    expect(((await answers.find((r) => r.status === 409)!.json()) as { error: { code: string } }).error.code).toBe("ADMIN_EXISTS")
    const enrols = await env.DB.prepare("SELECT actor_id FROM audit_logs WHERE action = 'super_admin.enrol' AND target_id = ?").bind(ids[2]).all<{ actor_id: string }>()
    expect(enrols.results).toHaveLength(1)
    // The audit row and `enrolled_by` name the admin whose request won.
    const row = await env.DB.prepare("SELECT status, totp_secret_encrypted, totp_state, totp_last_step, enrolled_by FROM super_admins WHERE user_id = ?").bind(ids[2]).first()
    expect(row).toEqual({ status: "active", totp_secret_encrypted: null, totp_state: "pending", totp_last_step: null, enrolled_by: enrols.results[0]!.actor_id })
  })

  it("the losing re-add of two at the same moment leaves the sign-in that followed the winning one (TASK-1227-Y3)", async () => {
    const ids = [await makeUser("f1@contoh.test"), await makeUser("f2@contoh.test"), await makeUser("f3@contoh.test")]
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email IN ('f1@contoh.test','f2@contoh.test','f3@contoh.test')").run()
    const a = await adminSession("f1@contoh.test")
    const b = await adminSession("f2@contoh.test")
    await env.DB.prepare("UPDATE super_admins SET status = 'disabled' WHERE user_id = ?").bind(ids[2]).run()
    // Both requests pass the "already active?" read; the first batch then runs alone and the second waits for `release`.
    let prepared = false
    let arrived = 0
    let both = () => {}
    let won = () => {}
    let release = () => {}
    const together = new Promise<void>((done) => (both = done))
    const winnerDone = new Promise<void>((done) => (won = done))
    const released = new Promise<void>((done) => (release = done))
    const prepare = env.DB.prepare.bind(env.DB)
    const batch = env.DB.batch.bind(env.DB)
    const spies = [
      vi.spyOn(env.DB, "prepare").mockImplementation((q: string) => {
        if (q.includes("INSERT INTO super_admins")) prepared = true
        return prepare(q)
      }),
      vi.spyOn(env.DB, "batch").mockImplementation(async (statements) => {
        if (!prepared) return batch(statements) as never
        prepared = false
        if (++arrived === 1) {
          await together
          return (batch(statements) as Promise<never>).finally(won)
        }
        both()
        await released
        return batch(statements) as never
      }),
    ]
    const adds = Promise.all([post("/admins", { email: "f3@contoh.test", reason: "bekerja kembali" }, a.cookie), post("/admins", { email: "f3@contoh.test", reason: "bekerja kembali" }, b.cookie)]).finally(() => spies.forEach((x) => x.mockRestore()))
    await winnerDone
    // The re-added admin signs in between the two batches and has not enrolled a TOTP yet.
    const login = await post("/auth/login", { email: "f3@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }).finally(release)
    const answers = await adds
    expect(login.status).toBe(200)
    const fresh = cookieOf(login)
    expect(arrived).toBe(2)
    expect(answers.map((r) => r.status).sort()).toEqual([201, 409])
    expect((await post("/auth/totp/enrol", {}, fresh)).status).toBe(200)
  })

  it("a session opened before the re-add is refused after it, even when the disable missed it", async () => {
    const ids = [await makeUser("d1@contoh.test"), await makeUser("d2@contoh.test")]
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email IN ('d1@contoh.test','d2@contoh.test')").run()
    const a = await adminSession("d1@contoh.test")
    // The sign-in that raced the disable: its aal1 session was written after the disable ended the others.
    const raced = cookieOf(await post("/auth/login", { email: "d2@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }))
    await env.DB.prepare("UPDATE super_admins SET status = 'disabled' WHERE user_id = ?").bind(ids[1]).run()
    expect((await post("/auth/totp/enrol", {}, raced)).status).toBe(403)
    expect((await post("/admins", { email: "d2@contoh.test", reason: "bekerja kembali" }, a.cookie)).status).toBe(201)
    expect((await post("/auth/totp/enrol", {}, raced)).status).toBe(401)
    // The actor's own session is untouched, and a new sign-in with the password enrols.
    expect((await get("/auth/me", a.cookie)).status).toBe(200)
    const relog = cookieOf(await post("/auth/login", { email: "d2@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }))
    expect((await post("/auth/totp/enrol", {}, relog)).status).toBe(200)
  })

  it("an owner sign-in opens nothing when the admin is disabled between the check and the session", async () => {
    const id = await makeUser("d3@contoh.test")
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) VALUES (?, 'pending', 'active', 1, 1)").bind(id).run()
    const sessions = () => env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").bind(id).first<{ n: number }>().then((r) => r?.n)
    const signIn = (ctx: "app" | "owner", isSuperAdmin: () => Promise<boolean>) =>
      flowLogin(env, { email: "d3@contoh.test", password: "admin-kuat-123", ctx, ipHash: "d3", device: { hash: crypto.randomUUID(), userAgent: null }, origin: OWNER, now: Date.now(), isSuperAdmin })
    // The disable lands right after the route's check answered "active".
    const disabledAfterCheck = async () => {
      await env.DB.prepare("UPDATE super_admins SET status = 'disabled' WHERE user_id = ?").bind(id).run()
      return true
    }
    await expect(signIn("owner", disabledAfterCheck)).rejects.toMatchObject({ status: 401, code: "LOGIN_FAILED" })
    expect(await sessions()).toBe(0)
    // The app host never asks for a Super Admin row; an active admin still signs in on owner.
    expect((await signIn("app", async () => false)).userId).toBe(id)
    await env.DB.prepare("UPDATE super_admins SET status = 'active' WHERE user_id = ?").bind(id).run()
    expect((await signIn("owner", async () => true)).userId).toBe(id)
  })

  it("owner session is 12 h absolute and host-only; it is never accepted on app.", async () => {
    await makeUser("a7@contoh.test")
    await env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) SELECT id, 'pending', 'active', 1, 1 FROM users WHERE email = 'a7@contoh.test'").run()
    const login = await post("/auth/login", { email: "a7@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" })
    expect(login.headers.getSetCookie()[0]).toMatch(/^dev_ge_owner=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=43200$/)
    const cookie = cookieOf(login)
    const onApp = await exports.default.fetch(`${APP}/api/app/auth/me`, { headers: { cookie } })
    expect(onApp.status).toBe(401)
  })
})

describe("non-impersonation route scan (DEC-209)", () => {
  it("no /api/owner route can create, pay, edit, cancel or impersonate a gerai's shipments", () => {
    const owner = ROUTES.filter((r) => r.context === "owner")
    expect(owner.length).toBeGreaterThan(0)
    // Read-only cross-tenant views (GET, e.g. `Pengawasan` search) are allowed; no mutating route may match.
    for (const r of owner.filter((x) => x.method !== "GET")) {
      for (const re of IMPERSONATION_PATTERNS) expect(re.test(r.path), `${r.method} ${r.path} matches ${re}`).toBe(false)
    }
    expect(scanOwnerRoutes(ROUTES)).toEqual([])
  })
  it("every /api/owner route except login and auth config requires aal1+ and every non-auth route requires aal2+", () => {
    for (const r of ROUTES.filter((x) => x.context === "owner")) {
      if (r.path === "/auth/login" || r.path === "/auth/config") expect(r.auth).toBe("public")
      else if (r.path.startsWith("/auth/")) expect(["owner_aal1", "owner_aal2"]).toContain(r.auth)
      else expect(["owner_aal2", "owner_recent"]).toContain(r.auth)
    }
  })
})
