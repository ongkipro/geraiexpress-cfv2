// Account lifecycles (TASK-105, PR-01, spec 05 §2, spec 12): sign-up by email OTP, login with sessions, password
// reset, Kasir invitations. Pure server logic over D1; HTTP wiring lives in api/app/sign-in.ts and api/owner.ts. Every user-facing message is
// Indonesian; no OTP, token, link or address is ever logged.
import { USER_MESSAGE_SUPPRESSED } from "../email/mailer"
import { emit } from "@gx/telemetry"
import { decryptString, encryptString } from "../crypto/aead"
import { enqueueEmailStatement, emailHash, normalizeEmail } from "../email/outbox"
import { AppError } from "../http/envelope"
import { DUMMY_HASH, hashPassword, passwordProblem, verifyPassword } from "./password"
import { DEMO_READ_ONLY_MESSAGE, isDemoEmail } from "../demo/constants"
import { createSession, deviceKnown, deviceKnownAt, deviceSeen, endLoginCodes, endReplaced, MEMBER_GERAI, revokeOtherSessions, type DeviceInput } from "./session"
import * as throttle from "./throttle"
import { newOtp, newToken, tokenHash, TOKEN_RE } from "./tokens"
import type { HostContextName } from "./cookies"

export type AuthEnv = Pick<Env, "DB" | "AUTH_SESSION_PEPPER" | "KEK_SECRET" | "GX_ENV">

export const OTP_TTL_MS = 10 * 60_000
export const OTP_MAX_WRONG = 5
export const OTP_LOCK_MS = 15 * 60_000
export const OTP_PER_EMAIL = { limit: 3, windowMs: 15 * 60_000 }
export const OTP_PER_IP = { limit: 10, windowMs: 3600_000 }
/** Checks of an emailed or authenticator code from one network, whatever the address; each kind of code counts by itself. */
export const CODE_CHECKS_PER_IP = { limit: 30, windowMs: 15 * 60_000 }
/** A second limit per address for every email anyone can ask for: a code or a reset link. */
export const MAIL_PER_EMAIL_DAY = { limit: 10, windowMs: 24 * 3600_000 }
/** Reset links kept for a browser this account signed in on before, once strangers used up the address's own. */
export const RESET_PER_KNOWN_DEVICE = { limit: 2, windowMs: 24 * 3600_000 }
export const TICKET_TTL_MS = 30 * 60_000
export const RESET_TTL_MS = 30 * 60_000
export const INVITE_TTL_MS = 7 * 24 * 3600_000
/** `kasir_invite` emails one gerai may send, to anyone and to one address (they leave from the platform's own sender). */
export const INVITE_PER_TENANT = { limit: 20, windowMs: 3600_000 }
export const INVITE_PER_EMAIL = { limit: 3, windowMs: 3600_000 }
export const LOGIN_MAX_FAILS = 10
export const LOGIN_LOCK_MS = 15 * 60_000

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i

export function validEmail(raw: unknown): string {
  if (typeof raw !== "string" || !EMAIL_RE.test(raw.trim())) {
    throw new AppError(422, "INVALID_EMAIL", "Alamat email tidak valid.", { email: "Periksa kembali alamat email." })
  }
  return normalizeEmail(raw)
}

function validPassword(raw: unknown, email?: string): string {
  const pw = typeof raw === "string" ? raw : ""
  const problem = passwordProblem(pw, email)
  if (problem) throw new AppError(422, "WEAK_PASSWORD", problem, { password: problem })
  return pw
}

function validName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : ""
  if (name.length < 1 || name.length > 80) throw new AppError(422, "INVALID_NAME", "Nama wajib diisi (maksimal 80 karakter).", { name: "Nama wajib diisi." })
  return name
}

const tooMany = (retryAfterMs: number) =>
  new AppError(429, "TOO_MANY_ATTEMPTS", "Terlalu banyak percobaan, coba lagi dalam 15 menit.", {}, { "retry-after": String(Math.ceil(retryAfterMs / 1000)) })

/** A wait in words, rounded up: "12 menit", "3 jam", "12 hari". */
export function waitText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  if (minutes < 60) return `${minutes} menit`
  const hours = Math.ceil(ms / 3600_000)
  return hours < 24 ? `${hours} jam` : `${Math.ceil(ms / 86_400_000)} hari`
}

/** The hour and day limits of an email outlast "15 menit", so this message names the real wait. */
export const sendWait = (what: "tautan" | "kode", ms: number) =>
  new AppError(429, "TOO_MANY_ATTEMPTS", `Terlalu banyak permintaan ${what}. Coba lagi dalam ${waitText(ms)}.`, {}, { "retry-after": String(Math.ceil(ms / 1000)) })

/** Counts one email per network; the wait when it is refused, else null. One budget for all kinds: they leave from one sender. */
export async function networkSend(db: D1Database, ipHash: string, now: number): Promise<number | null> {
  const r = await throttle.hit(db, `otp-send-ip:${ipHash}`, OTP_PER_IP.limit, OTP_PER_IP.windowMs, now)
  return r.allowed ? null : r.retryAfterMs
}

/**
 * Counts one email of this kind to an address: 3 in 15 minutes (`quarterKey` may count another subject) and 10 in 24
 * hours. The wait when it is refused, else null. A request the day limit refuses does not use up the 15-minute one.
 */
export async function addressSend(db: D1Database, kind: string, eh: string, now: number, quarterKey = `${kind}:${eh}`): Promise<number | null> {
  const day = await throttle.full(db, `${kind}-day:${eh}`, MAIL_PER_EMAIL_DAY.limit, MAIL_PER_EMAIL_DAY.windowMs, now)
  if (day !== null) return day
  const quarter = await throttle.hit(db, quarterKey, OTP_PER_EMAIL.limit, OTP_PER_EMAIL.windowMs, now)
  if (!quarter.allowed) return quarter.retryAfterMs
  const perDay = await throttle.hit(db, `${kind}-day:${eh}`, MAIL_PER_EMAIL_DAY.limit, MAIL_PER_EMAIL_DAY.windowMs, now)
  return perDay.allowed ? null : perDay.retryAfterMs
}

/** Counts one code check of a network; refuses when it made too many. */
export async function limitCodeChecks(db: D1Database, kind: "signup" | "email-change" | "totp", ipHash: string, now: number): Promise<void> {
  const r = await throttle.hit(db, `${kind}-verify-ip:${ipHash}`, CODE_CHECKS_PER_IP.limit, CODE_CHECKS_PER_IP.windowMs, now)
  if (!r.allowed) throw tooMany(r.retryAfterMs)
}

/**
 * Checks a 6-digit code of `email_otps`. One batch takes a try of the code and of its owner's budget before the
 * comparison, or neither: however many guesses arrive at once, no more than five are compared; the fifth wrong one
 * locks for 15 minutes. The right code gives its own try back. Using the code up is the caller's next statement.
 */
export async function checkEmailOtp(env: AuthEnv, input: { otpId: string; purpose: "signup" | "email_change"; code: string; subject: string; wrongKey: string; lockKey: string; now: number; invalid: () => AppError }): Promise<{ email_encrypted: string }> {
  const { now } = input
  const tries: throttle.Tries = { key: input.wrongKey, lockKey: input.lockKey, limit: OTP_MAX_WRONG, windowMs: OTP_LOCK_MS }
  const locked = await throttle.lockedUntil(env.DB, tries.lockKey, now)
  if (locked) throw tooMany(locked - now)
  const [slot, counted] = await env.DB.batch<{ code_hash: string; email_encrypted: string; count: number }>([
    env.DB.prepare(
      `UPDATE email_otps SET attempts = attempts + 1
       WHERE id = ?1 AND purpose = ?2 AND ${input.purpose === "signup" ? "email_hash" : "user_id"} = ?3 AND consumed_at IS NULL AND expires_at > ?4 AND attempts < ${OTP_MAX_WRONG}
         AND NOT EXISTS (SELECT 1 FROM auth_throttle WHERE (key = ?5 AND count >= ${OTP_MAX_WRONG} AND window_started_at > ?4 - ${OTP_LOCK_MS}) OR (key = ?6 AND locked_until > ?4))
       RETURNING code_hash, email_encrypted`,
    ).bind(input.otpId, input.purpose, input.subject, now, tries.key, tries.lockKey),
    throttle.hitIfChanged(env.DB, tries.key, tries.windowMs, now),
  ])
  const taken = slot?.results[0]
  if (!taken) {
    const wait = await throttle.full(env.DB, tries.key, tries.limit, tries.windowMs, now)
    throw wait ? tooMany(wait) : input.invalid()
  }
  if ((await tokenHash(env.AUTH_SESSION_PEPPER, "otp", `${input.otpId}:${input.code}`)) === taken.code_hash) {
    await throttle.refund(env.DB, tries.key).run()
    return taken
  }
  const last = (counted?.results[0]?.count ?? 0) >= tries.limit
  if (last) await throttle.triesLock(env.DB, tries, now).run()
  emit("auth.otp", { outcome: last ? "locked" : "wrong" }, {}, { env: env.GX_ENV, now })
  throw last ? tooMany(OTP_LOCK_MS) : input.invalid()
}

/** A statement that must change a row makes the next one fail on a NOT NULL column when it did not: D1 then rolls the
 *  whole batch back, so only the request that used up the token has any effect. True for that failure. */
export const lostTheToken = (err: unknown, column: string) => String(err).includes(`NOT NULL constraint failed: ${column}`)

/**
 * An address that bounced before is told now, not silently dropped by the mailer (spec 12 §3). Call it before any account
 * lookup: a known and an unknown address then get the same answer.
 */
export async function refuseSuppressed(env: Pick<Env, "DB">, eh: string): Promise<void> {
  if (await env.DB.prepare("SELECT 1 FROM email_suppressions WHERE to_email_hash = ?").bind(eh).first()) throw new AppError(422, "EMAIL_SUPPRESSED", USER_MESSAGE_SUPPRESSED, { email: USER_MESSAGE_SUPPRESSED })
}

// -------------------------------------------------------------------------------------------------------------
// Sign-up: request OTP → verify OTP (ticket) → complete account

/** Sends a sign-up OTP. Always answers the same way whether or not the address already has an account. */
export async function requestSignupOtp(env: AuthEnv, input: { email: unknown; ipHash: string; origin: string; now: number }): Promise<{ otpId: string }> {
  const email = validEmail(input.email)
  const eh = await emailHash(env.AUTH_SESSION_PEPPER, email)
  // The IP and the lock first: a request they refuse sends nothing and must not use up the address's own limit.
  const network = await networkSend(env.DB, input.ipHash, input.now)
  if (network !== null) throw sendWait("kode", network)
  const locked = await throttle.lockedUntil(env.DB, `otp-lock:${eh}`, input.now)
  if (locked) throw tooMany(locked - input.now)
  const address = await addressSend(env.DB, "otp-send", eh, input.now)
  if (address !== null) throw sendWait("kode", address)
  await refuseSuppressed(env, eh)
  const otpId = crypto.randomUUID()
  const expiresAt = input.now + OTP_TTL_MS
  const existing = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first()
  // An already registered address gets an unmatchable OTP row (no email sent): `/verify` then behaves exactly like
  // for a new address (wrong code → 400, 5 wrong → 429), so registration state never leaks.
  const code = existing ? null : newOtp()
  const stmts: D1PreparedStatement[] = [
    // Only the newest code is valid: older open codes for this email stop working.
    env.DB.prepare("UPDATE email_otps SET expires_at = ?1 WHERE email_hash = ?2 AND purpose = 'signup' AND consumed_at IS NULL AND expires_at > ?1").bind(input.now, eh),
    env.DB.prepare(
      `INSERT INTO email_otps (id, purpose, email_hash, email_encrypted, code_hash, ip_hash, attempts, expires_at, created_at)
       VALUES (?1, 'signup', ?2, ?3, ?4, ?5, 0, ?6, ?7)`,
    ).bind(otpId, eh, await encryptString(env.KEK_SECRET, email, "otp"), code ? await tokenHash(env.AUTH_SESSION_PEPPER, "otp", `${otpId}:${code}`) : `existing:${newToken()}`, input.ipHash, expiresAt, input.now),
  ]
  if (code) stmts.push((await enqueueEmailStatement(env, { templateId: "signup_otp", toEmail: email, vars: { code }, expiresAt, now: input.now })).statement)
  await env.DB.batch(stmts)
  if (existing) {
    // The existing owner can use "Lupa kata sandi".
    emit("auth.otp", { outcome: "existing_account" }, {}, { env: env.GX_ENV, now: input.now })
    return { otpId }
  }
  emit("auth.otp", { outcome: "sent" }, {}, { env: env.GX_ENV, now: input.now })
  return { otpId }
}

/** Verifies the 6-digit code; 5 wrong entries lock this email's OTP for 15 min. Returns a single-use ticket. */
export async function verifySignupOtp(env: AuthEnv, input: { otpId: unknown; code: unknown; ipHash: string; now: number }): Promise<{ ticket: string }> {
  const otpId = typeof input.otpId === "string" ? input.otpId : ""
  const code = typeof input.code === "string" ? input.code.trim() : ""
  const invalid = () => new AppError(400, "OTP_INVALID", "Kode salah atau sudah kedaluwarsa. Periksa email Anda atau minta kode baru.", { code: "Kode tidak cocok." })
  if (!/^[0-9a-f-]{36}$/.test(otpId) || !/^\d{6}$/.test(code)) throw invalid()
  await limitCodeChecks(env.DB, "signup", input.ipHash, input.now)
  const row = await env.DB.prepare("SELECT email_hash FROM email_otps WHERE id = ? AND purpose = 'signup'").bind(otpId).first<{ email_hash: string }>()
  if (!row) throw invalid()
  // One budget per email, shared by every open code of this address.
  await checkEmailOtp(env, { otpId, purpose: "signup", code, subject: row.email_hash, wrongKey: `otp-wrong:${row.email_hash}`, lockKey: `otp-lock:${row.email_hash}`, now: input.now, invalid })
  const ticket = newToken()
  const consumed = await env.DB.prepare(
    "UPDATE email_otps SET consumed_at = ?1, ticket_hash = ?2, ticket_expires_at = ?3 WHERE id = ?4 AND consumed_at IS NULL AND expires_at > ?1 RETURNING id",
  )
    .bind(input.now, await tokenHash(env.AUTH_SESSION_PEPPER, "ticket", ticket), input.now + TICKET_TTL_MS, otpId)
    .first()
  if (!consumed) throw invalid() // used by another request, or replaced by a newer code, in between
  emit("auth.otp", { outcome: "verified" }, {}, { env: env.GX_ENV, now: input.now })
  return { ticket }
}

/** Creates the account from a verified ticket (single use) and signs the user in on the app host. */
export async function completeSignup(
  env: AuthEnv,
  input: { ticket: unknown; name: unknown; password: unknown; device: DeviceInput; now: number },
): Promise<{ userId: string; sessionToken: string; maxAgeSeconds: number }> {
  const ticket = typeof input.ticket === "string" ? input.ticket : ""
  const expired = () => new AppError(400, "SIGNUP_TICKET_INVALID", "Sesi pendaftaran sudah berakhir. Silakan mulai lagi dari verifikasi email.")
  if (!TOKEN_RE.test(ticket)) throw expired()
  const th = await tokenHash(env.AUTH_SESSION_PEPPER, "ticket", ticket)
  const otp = await env.DB.prepare("SELECT id, email_encrypted, ticket_expires_at FROM email_otps WHERE ticket_hash = ? AND purpose = 'signup'")
    .bind(th)
    .first<{ id: string; email_encrypted: string; ticket_expires_at: number }>()
  if (!otp || input.now >= otp.ticket_expires_at) throw expired()
  const email = await decryptString(env.KEK_SECRET, otp.email_encrypted, "otp")
  const name = validName(input.name)
  const password = validPassword(input.password, email)
  const userId = crypto.randomUUID()
  const session = await createSession(env, { userId, ctx: "app", activeTenantId: null, deviceHash: input.device.hash, userAgent: input.device.userAgent, now: input.now })
  const stmts = [
    // Burn the ticket first: a replay (or a double submit) matches zero rows and the batch fails on the INSERT below.
    env.DB.prepare("UPDATE email_otps SET ticket_hash = NULL, ticket_expires_at = NULL WHERE id = ? AND ticket_hash = ? AND ticket_expires_at > ?").bind(otp.id, th, input.now),
    env.DB.prepare(
      `INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, 'active', ?5, ?5, ?5, ?5 WHERE changes() = 1`,
    ).bind(userId, email, name, await hashPassword(password, env.AUTH_SESSION_PEPPER), input.now),
  ]
  let results: D1Result[]
  try {
    results = await env.DB.batch(stmts)
  } catch (err) {
    if (String(err).includes("UNIQUE")) throw new AppError(409, "EMAIL_TAKEN", "Email ini sudah terdaftar. Silakan masuk atau gunakan Lupa kata sandi.")
    throw err
  }
  if ((results[1]?.meta.changes ?? 0) !== 1) throw expired()
  await env.DB.batch([
    session.statement,
    deviceSeen(env.DB, userId, input.device.hash, input.now),
    ...endReplaced(env.DB, input.device, input.now),
  ])
  return { userId, sessionToken: session.token, maxAgeSeconds: session.maxAgeSeconds }
}

// -------------------------------------------------------------------------------------------------------------
// Login / logout

export interface LoginResult {
  sessionToken: string
  maxAgeSeconds: number
  userId: string
  newDevice: boolean
}

/**
 * One password try for an address on one host (login and accepting an invitation share the budget): the try is taken
 * before the password is compared, the tenth wrong one in 15 minutes locks for 15 minutes. A browser this account
 * signed in on before has its own ten, so wrong passwords from elsewhere never close it; those not used since the last
 * password change share one ten (spec 05 §2). Returns the statements that free the tries again after the right password.
 */
async function tryPassword(env: AuthEnv, input: { email: string; ctx: HostContextName; device: DeviceInput; ipHash: string; now: number }, message: string, right: () => Promise<boolean>): Promise<D1PreparedStatement[]> {
  const { now } = input
  const demo = isDemoEmail(input.email)
  const known = await deviceKnownAt(env.DB, input.email, input.device)
  const who = `${await emailHash(env.AUTH_SESSION_PEPPER, input.email)}:${input.ctx}${known ? `:${known === "current" ? input.device.hash : "earlier"}` : ""}`
  const tries: throttle.Tries = { key: `login-fail:${who}`, lockKey: `login-lock:${who}`, limit: LOGIN_MAX_FAILS, windowMs: LOGIN_LOCK_MS }
  const locked = demo ? null : await throttle.lockedUntil(env.DB, tries.lockKey, now)
  if (locked) throw tooMany(locked - now)
  const ipLimit = await throttle.hit(env.DB, `login-ip:${input.ipHash}`, 50, 15 * 60_000, now)
  if (!ipLimit.allowed) throw tooMany(ipLimit.retryAfterMs)
  // The demo password is public: a lock would only close the demo for everyone.
  const slot = demo ? { count: 0 } : await throttle.takeTry(env.DB, tries, now)
  if ("retryAfterMs" in slot) throw tooMany(slot.retryAfterMs)
  if (await right()) return demo ? [] : throttle.triesBack(env.DB, tries)
  if (slot.count >= tries.limit) await throttle.triesLock(env.DB, tries, now).run()
  emit("auth.otp", { outcome: "login_failed" }, {}, { env: env.GX_ENV, now })
  throw new AppError(401, "LOGIN_FAILED", message)
}

/** Frees every password try of an address: both hosts and every known browser. */
export const passwordTriesBack = (db: D1Database, eh: string): D1PreparedStatement[] => [throttle.clearUnder(db, `login-fail:${eh}`), throttle.clearUnder(db, `login-lock:${eh}`)]

/** Password login for a host context. Super Admin TOTP (aal2) is enforced by TASK-106 on the owner host. */
export async function login(
  env: AuthEnv,
  input: { email: unknown; password: unknown; ctx: HostContextName; ipHash: string; device: DeviceInput; origin: string; now: number; isSuperAdmin?: (userId: string) => Promise<boolean> },
): Promise<LoginResult> {
  const email = validEmail(input.email)
  const password = typeof input.password === "string" ? input.password : ""
  const wrong = "Email atau kata sandi salah."
  let userId = ""
  let hash = ""
  const triesBack = await tryPassword(env, { email, ctx: input.ctx, device: input.device, ipHash: input.ipHash, now: input.now }, wrong, async () => {
    const user = await env.DB.prepare("SELECT id, password_hash, status FROM users WHERE email = ?").bind(email).first<{ id: string; password_hash: string; status: string }>()
    const ok = await verifyPassword(password, env.AUTH_SESSION_PEPPER, user?.password_hash ?? DUMMY_HASH)
    // Asked whatever the password was: the time of a refusal in the console says nothing about a password of `app.`.
    const allowed = input.ctx === "app" || (await input.isSuperAdmin?.(user?.id ?? "")) === true
    if (!user || !ok || user.status !== "active" || !allowed) return false
    userId = user.id
    hash = user.password_hash
    return true
  })
  // A reset or change that lands while the old password was being compared wins: that sign-in opens nothing.
  // On the console the same statement also needs the Super Admin row to be active still: a disable that lands after the
  // check above wins too.
  const stillAdmin = input.ctx === "owner" ? " AND EXISTS (SELECT 1 FROM super_admins WHERE user_id = users.id AND status = 'active')" : ""
  const proof = env.DB.prepare(`UPDATE users SET last_login_at = ? WHERE id = ? AND password_hash = ? AND status = 'active'${stillAdmin}`).bind(input.now, userId, hash)
  try {
    return await openSession(env, { userId, email, ctx: input.ctx, device: input.device, origin: input.origin, now: input.now }, triesBack, proof)
  } catch (err) {
    if (err === PROOF_SPENT) throw new AppError(401, "LOGIN_FAILED", wrong)
    throw err
  }
}

/**
 * The end of every sign-in to an existing account, whatever proved it: session with the member's gerai, device, alert,
 * and the session this browser carried before ends. One batch. `proof` uses up a one-time code, or finds
 * the password hash that was compared: when it changes no row
 * the batch is rolled back and this throws `PROOF_SPENT`.
 */
export async function openSession(
  env: AuthEnv,
  input: { userId: string; email: string; ctx: HostContextName; device: DeviceInput; origin: string; now: number; alertEveryone?: boolean },
  clearFailures: D1PreparedStatement[],
  proof?: D1PreparedStatement,
): Promise<LoginResult> {
  const session = await createSession(env, { userId: input.userId, ctx: input.ctx, activeTenantId: input.ctx === "app" ? MEMBER_GERAI : null, deviceHash: input.device.hash, userAgent: input.device.userAgent, now: input.now, proven: proof !== undefined })
  const device = await signInDevice(env, input)
  try {
    await env.DB.batch([
      ...(proof ? [proof] : []),
      session.statement,
      env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(input.now, input.userId),
      ...clearFailures,
      ...device.statements,
      ...endReplaced(env.DB, input.device, input.now),
    ])
  } catch (err) {
    if (proof && String(err).includes("NOT NULL constraint failed: sessions.user_id")) throw PROOF_SPENT
    throw err
  }
  return { sessionToken: session.token, maxAgeSeconds: session.maxAgeSeconds, userId: input.userId, newDevice: device.isNew }
}

/** The proof of a sign-in was already used, ended, or no longer allowed. */
export const PROOF_SPENT = new Error("PROOF_SPENT")

/** Stores the device of a sign-in to an existing account, with the alert when it is new. The demo account never alerts. */
async function signInDevice(env: AuthEnv, input: { userId: string; email: string; ctx: HostContextName; device: DeviceInput; origin: string; now: number; alertEveryone?: boolean }): Promise<{ isNew: boolean; statements: D1PreparedStatement[] }> {
  const isNew = !(await deviceKnown(env.DB, input.userId, input.device)) && !isDemoEmail(input.email)
  const seen = deviceSeen(env.DB, input.userId, input.device.hash, input.now)
  return { isNew, statements: isNew ? [seen, ...(await newDeviceAlert(env, { ...input, userAgent: input.device.userAgent }))] : [seen] }
}

/**
 * `security_alert` for a sign-in from a new device of a gerai owner or a Super Admin (spec 12 §1); with an email code
 * of anyone, so also a Kasir: the code is all a stranger needs.
 */
async function newDeviceAlert(env: AuthEnv, input: { userId: string; email: string; ctx: HostContextName; userAgent: string | null; origin: string; now: number; alertEveryone?: boolean }): Promise<D1PreparedStatement[]> {
  const admin = input.ctx === "owner" || (await isSuperAdmin(env, input.userId))
  if (!admin && !input.alertEveryone && !(await env.DB.prepare("SELECT 1 FROM tenant_members WHERE user_id = ? AND role = 'gerai_admin' AND status = 'active'").bind(input.userId).first())) return []
  // A Super Admin changes password and email only in the console (`/akun` on owner.); everyone else on app.
  const origin = admin ? input.origin.replace("://app-staging.", "://owner-staging.").replace("://app.", "://owner.") : input.origin
  const mail = await enqueueEmailStatement(env, {
    templateId: "security_alert",
    toEmail: input.email,
    vars: { when: whenWib(input.now), device: describeDevice(input.userAgent), link: `${origin}/akun` },
    expiresAt: input.now + 24 * 3600_000,
    now: input.now,
  })
  return [mail.statement]
}

/** An account with active console access. */
export async function isSuperAdmin(env: Pick<Env, "DB">, userId: string): Promise<boolean> {
  return (await env.DB.prepare("SELECT 1 FROM super_admins WHERE user_id = ? AND status = 'active'").bind(userId).first()) !== null
}

export const whenWib = (at: number) => `${new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(at)} WIB`

export function describeDevice(ua: string | null): string {
  if (!ua) return "perangkat tidak dikenal"
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "peramban"
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "sistem lain"
  return `${browser} di ${os}`
}

// -------------------------------------------------------------------------------------------------------------
// Password reset

/** Always answers the same way (no account enumeration). */
export async function requestPasswordReset(env: AuthEnv, input: { email: unknown; ipHash: string; device: DeviceInput; origin: string; now: number }): Promise<void> {
  const email = validEmail(input.email)
  if (isDemoEmail(email)) throw new AppError(403, "DEMO_READ_ONLY", DEMO_READ_ONLY_MESSAGE)
  const eh = await emailHash(env.AUTH_SESSION_PEPPER, email)
  // The IP first: a request it refuses sends nothing and must not use up the address's own limit.
  const network = await networkSend(env.DB, input.ipHash, input.now)
  if (network !== null) throw sendWait("tautan", network)
  const address = await addressSend(env.DB, "reset-send", eh, input.now)
  // Anyone can use up the address's links; a known browser of the account still gets a few.
  if (address !== null && !((await deviceKnownAt(env.DB, email, input.device)) && (await throttle.hit(env.DB, `reset-send-known:${eh}`, RESET_PER_KNOWN_DEVICE.limit, RESET_PER_KNOWN_DEVICE.windowMs, input.now)).allowed)) throw sendWait("tautan", address)
  await refuseSuppressed(env, eh)
  // The same work for every address: the account is looked up inside the batch, and the last statement writes a row
  // even when the first two write none. Only the time of those two rows is left to measure.
  const token = newToken()
  const th = await tokenHash(env.AUTH_SESSION_PEPPER, "reset", token)
  const expiresAt = input.now + RESET_TTL_MS
  const mail = await enqueueEmailStatement(env, {
    templateId: "password_reset",
    toEmail: email,
    // In the fragment: the browser sends it to no server, so it is in no log and no `Referer`.
    vars: { link: `${input.origin}/atur-sandi#${token}` },
    expiresAt,
    now: input.now,
    onlyIf: { sql: "EXISTS (SELECT 1 FROM password_resets WHERE token_hash = ?8)", params: [th] },
  })
  await env.DB.batch([
    env.DB.prepare("INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) SELECT ?1, id, ?2, ?3 FROM users WHERE email = ?4 AND status = 'active'").bind(th, expiresAt, input.now, email),
    mail.statement,
    env.DB.prepare("UPDATE auth_throttle SET count = count WHERE key = ?").bind(`reset-send-day:${eh}`),
  ])
}

/** Single-use; sets the new password and revokes every session of the user (spec 05 §2, TASK-105). */
export async function resetPassword(env: AuthEnv, input: { token: unknown; password: unknown; now: number }): Promise<void> {
  const token = typeof input.token === "string" ? input.token : ""
  const invalid = () => new AppError(400, "RESET_INVALID", "Tautan atur ulang kata sandi tidak berlaku atau sudah dipakai. Silakan minta tautan baru.")
  if (!TOKEN_RE.test(token)) throw invalid()
  const th = await tokenHash(env.AUTH_SESSION_PEPPER, "reset", token)
  const row = await env.DB.prepare("SELECT r.user_id, r.expires_at, r.consumed_at, u.email FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ?")
    .bind(th)
    .first<{ user_id: string; expires_at: number; consumed_at: number | null; email: string }>()
  if (!row || row.consumed_at !== null || input.now >= row.expires_at) throw invalid()
  const password = validPassword(input.password, row.email)
  const eh = await emailHash(env.AUTH_SESSION_PEPPER, row.email)
  const hash = await hashPassword(password, env.AUTH_SESSION_PEPPER)
  try {
    await env.DB.batch([
      env.DB.prepare("UPDATE password_resets SET consumed_at = ?1 WHERE token_hash = ?2 AND consumed_at IS NULL AND expires_at > ?1").bind(input.now, th),
      env.DB.prepare("UPDATE users SET password_hash = CASE WHEN changes() = 1 THEN ?1 END, password_changed_at = ?2, updated_at = ?2 WHERE id = ?3").bind(hash, input.now, row.user_id),
      revokeOtherSessions(env.DB, row.user_id, null, input.now),
      // Outstanding reset links die with the password change, and any prior login lockout clears.
      env.DB.prepare("UPDATE password_resets SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL").bind(input.now, row.user_id),
      endLoginCodes(env.DB, row.user_id, input.now),
      ...passwordTriesBack(env.DB, eh),
    ])
  } catch (err) {
    throw lostTheToken(err, "users.password_hash") ? invalid() : err
  }
}

// -------------------------------------------------------------------------------------------------------------
// Invitations (single use, 7 days, role fixed at invite time)

export async function createInvitation(
  env: AuthEnv,
  input: { tenantId: string; tenantName: string; inviterId: string; inviterName: string; email: unknown; role?: "cashier"; origin: string; now: number },
): Promise<{ expiresAt: number }> {
  const email = validEmail(input.email)
  const member = await env.DB.prepare("SELECT 1 FROM tenant_members m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND u.email = ? AND m.status = 'active'").bind(input.tenantId, email).first()
  if (member) throw new AppError(409, "ALREADY_MEMBER", "Email ini sudah menjadi anggota gerai.")
  const eh = await emailHash(env.AUTH_SESSION_PEPPER, email)
  await refuseSuppressed(env, eh)
  const limited = (retryAfterMs: number, message: string) => new AppError(429, "TOO_MANY_ATTEMPTS", message, {}, { "retry-after": String(Math.ceil(retryAfterMs / 1000)) })
  const tenantFull = (ms: number) => limited(ms, "Terlalu banyak undangan dikirim dari gerai ini. Coba lagi dalam 1 jam.")
  // A request one limit refuses sends nothing, so it never counts against the other: the gerai's limit is read before
  // the address is counted, and counted only after the address allowed it.
  const fullFor = await throttle.full(env.DB, `invite:${input.tenantId}`, INVITE_PER_TENANT.limit, INVITE_PER_TENANT.windowMs, input.now)
  if (fullFor !== null) throw tenantFull(fullFor)
  const perEmail = await throttle.hit(env.DB, `invite-to:${input.tenantId}:${eh}`, INVITE_PER_EMAIL.limit, INVITE_PER_EMAIL.windowMs, input.now)
  if (!perEmail.allowed) throw limited(perEmail.retryAfterMs, "Undangan ke email ini sudah dikirim beberapa kali. Coba lagi dalam 1 jam.")
  const perTenant = await throttle.hit(env.DB, `invite:${input.tenantId}`, INVITE_PER_TENANT.limit, INVITE_PER_TENANT.windowMs, input.now)
  if (!perTenant.allowed) throw tenantFull(perTenant.retryAfterMs)
  const token = newToken()
  const expiresAt = input.now + INVITE_TTL_MS
  const mail = await enqueueEmailStatement(env, {
    templateId: "kasir_invite",
    toEmail: email,
    vars: { link: `${input.origin}/undangan#${token}`, outletName: input.tenantName, inviterName: input.inviterName },
    expiresAt,
    now: input.now,
  })
  await env.DB.batch([
    // A newer invitation to the same address replaces older open ones.
    env.DB.prepare("UPDATE invitations SET revoked_at = ? WHERE tenant_id = ? AND email = ? AND consumed_at IS NULL AND revoked_at IS NULL").bind(input.now, input.tenantId, email),
    env.DB.prepare(
      "INSERT INTO invitations (token_hash, tenant_id, email_hash, email, role, invited_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(await tokenHash(env.AUTH_SESSION_PEPPER, "invite", token), input.tenantId, eh, email, input.role ?? "cashier", input.inviterId, expiresAt, input.now),
    mail.statement,
  ])
  return { expiresAt }
}

/** The owner withdraws an open invitation: its link stops working at once (the same check that refuses a used one). */
export async function cancelInvitation(env: AuthEnv, input: { tenantId: string; email: unknown; now: number }): Promise<void> {
  const res = await env.DB.prepare("UPDATE invitations SET revoked_at = ?1 WHERE tenant_id = ?2 AND email = ?3 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?1")
    .bind(input.now, input.tenantId, validEmail(input.email))
    .run()
  if (res.meta.changes === 0) throw new AppError(404, "INVITE_NOT_FOUND", "Undangan tidak ditemukan, sudah diterima, atau sudah tidak berlaku.")
}

export interface InvitationView {
  outletName: string
  inviterName: string
  email: string
  role: "cashier" | "gerai_admin"
  accountExists: boolean
}

async function openInvitation(env: AuthEnv, token: string, now: number) {
  const invalid = () => new AppError(400, "INVITE_INVALID", "Undangan tidak berlaku, sudah dipakai, atau sudah kedaluwarsa. Minta pemilik gerai mengirim undangan baru.")
  if (!TOKEN_RE.test(token)) throw invalid()
  const th = await tokenHash(env.AUTH_SESSION_PEPPER, "invite", token)
  const row = await env.DB.prepare(
    `SELECT i.token_hash, i.tenant_id, i.email, i.role, i.expires_at, i.consumed_at, i.revoked_at, t.name AS outlet_name, t.status AS tenant_status, u.name AS inviter_name
     FROM invitations i JOIN tenants t ON t.id = i.tenant_id JOIN users u ON u.id = i.invited_by WHERE i.token_hash = ?`,
  )
    .bind(th)
    .first<{ token_hash: string; tenant_id: string; email: string; role: "cashier" | "gerai_admin"; expires_at: number; consumed_at: number | null; revoked_at: number | null; outlet_name: string; tenant_status: string; inviter_name: string }>()
  if (!row || row.consumed_at !== null || row.revoked_at !== null || now >= row.expires_at || row.tenant_status !== "active") throw invalid()
  return row
}

export async function viewInvitation(env: AuthEnv, token: unknown, now: number): Promise<InvitationView> {
  const row = await openInvitation(env, typeof token === "string" ? token : "", now)
  const exists = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(row.email).first()
  return { outletName: row.outlet_name, inviterName: row.inviter_name, email: row.email, role: row.role, accountExists: !!exists }
}

/** Another gerai the account still belongs to; the arguments are SQL placeholders. A suspended gerai does not count. */
const otherGerai = (user: string, inviting: string) =>
  `SELECT 1 FROM tenant_members m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ${user} AND m.status = 'active' AND m.tenant_id != ${inviting} AND t.status != 'suspended'`

/** Accepts once: creates the account (new email) or verifies the password (existing account), then adds the membership. */
export async function acceptInvitation(
  env: AuthEnv,
  input: { token: unknown; name: unknown; password: unknown; device: DeviceInput; now: number; ipHash: string; origin: string },
): Promise<{ userId: string; tenantId: string; sessionToken: string; maxAgeSeconds: number; newDevice: boolean }> {
  const wrong = "Kata sandi salah untuk akun dengan email ini."
  // A reset, change or block that lands while the password was being compared wins: no membership and no session.
  const passwordChanged = () => new AppError(401, "LOGIN_FAILED", wrong)
  const row = await openInvitation(env, typeof input.token === "string" ? input.token : "", input.now)
  const existing = await env.DB.prepare("SELECT id, password_hash, status FROM users WHERE email = ?").bind(row.email).first<{ id: string; password_hash: string; status: string }>()
  let userId: string
  const stmts: D1PreparedStatement[] = [
    // One active gerai per account (spec 05 §2): login opens a single gerai and no switcher exists. Decided in this
    // statement, so of two invitations accepted at once one is refused and stays usable.
    env.DB.prepare(`UPDATE invitations SET consumed_at = ?1, consumed_by = ?2 WHERE token_hash = ?3 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?1 AND NOT EXISTS (${otherGerai("?2", "?4")})
       AND (?5 IS NULL OR EXISTS (SELECT 1 FROM users WHERE id = ?2 AND password_hash = ?5 AND status = 'active'))`),
  ]
  if (existing) {
    const triesBack = await tryPassword(env, { email: row.email, ctx: "app", device: input.device, ipHash: input.ipHash, now: input.now }, wrong, async () =>
      existing.status === "active" && (await verifyPassword(typeof input.password === "string" ? input.password : "", env.AUTH_SESSION_PEPPER, existing.password_hash)))
    await env.DB.batch(triesBack)
    userId = existing.id
  } else {
    userId = crypto.randomUUID()
    const name = validName(input.name)
    const password = validPassword(input.password, row.email)
    stmts.push(
      env.DB.prepare(
        `INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, 'active', ?5, ?5, ?5, ?5 WHERE changes() = 1`,
      ).bind(userId, row.email, name, await hashPassword(password, env.AUTH_SESSION_PEPPER), input.now),
    )
  }
  stmts[0] = stmts[0]!.bind(input.now, userId, row.token_hash, row.tenant_id, existing?.password_hash ?? null)
  // The membership is written only if THIS request consumed the invitation: the statement before it (that one, or the
  // new account's insert that depends on it) changed one row.
  stmts.push(
    env.DB.prepare(
      `INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at)
       SELECT ?1, ?2, ?3, 'active', ?4 WHERE changes() = 1
       ON CONFLICT(tenant_id, user_id) DO UPDATE SET role = excluded.role, status = 'active', revoked_at = NULL`,
    ).bind(row.tenant_id, userId, row.role, input.now),
  )
  let results: D1Result[]
  try {
    results = await env.DB.batch(stmts)
  } catch (err) {
    if (String(err).includes("UNIQUE")) throw new AppError(409, "EMAIL_TAKEN", "Email ini sudah terdaftar. Masuk dengan kata sandi akun tersebut.")
    throw err
  }
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    if (existing && !(await env.DB.prepare("SELECT 1 FROM users WHERE id = ? AND password_hash = ? AND status = 'active'").bind(existing.id, existing.password_hash).first())) throw passwordChanged()
    // Reached only with the right password, so a link holder without it learns nothing about other gerai.
    const other = await env.DB.prepare(otherGerai("?1", "?2")).bind(userId, row.tenant_id).first()
    if (other) throw new AppError(409, "OTHER_GERAI", "Akun ini masih anggota gerai lain. Minta gerai lama mencabut akses Anda, atau minta undangan ke email lain.")
    throw new AppError(400, "INVITE_INVALID", "Undangan sudah dipakai.")
  }
  const session = await createSession(env, { userId, ctx: "app", activeTenantId: row.tenant_id, deviceHash: input.device.hash, userAgent: input.device.userAgent, now: input.now, proven: !!existing })
  // An existing account signs in here too: the same new-device check as login. A new account's first device is known.
  const device = existing
    ? await signInDevice(env, { userId, email: row.email, ctx: "app", device: input.device, origin: input.origin, now: input.now })
    : { isNew: false, statements: [deviceSeen(env.DB, userId, input.device.hash, input.now)] }
  const proof = existing ? [env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ? AND password_hash = ? AND status = 'active'").bind(input.now, existing.id, existing.password_hash)] : []
  try {
    await env.DB.batch([...proof, session.statement, ...device.statements, ...endReplaced(env.DB, input.device, input.now)])
  } catch (err) {
    if (existing && String(err).includes("NOT NULL constraint failed: sessions.user_id")) throw passwordChanged()
    throw err
  }
  return { userId, tenantId: row.tenant_id, sessionToken: session.token, maxAgeSeconds: session.maxAgeSeconds, newDevice: device.isNew }
}
