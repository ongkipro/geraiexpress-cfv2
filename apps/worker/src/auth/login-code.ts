// Sign-in on `app.` with a 6-digit code sent to the account's email (spec 05 §2). Every answer, limit and counter is
// keyed by the address, never by the account, so an address without an account, a disabled one, a Super Admin and the
// demo account look exactly like a normal one. No code, address or `codeId` is ever logged: `auth.code`
// events carry an outcome only.
import { emit } from "@gx/telemetry"
import { isDemoEmail } from "../demo/constants"
import { emailHash, enqueueEmailStatement } from "../email/outbox"
import { AppError } from "../http/envelope"
import { describeDevice, isSuperAdmin, MAIL_PER_EMAIL_DAY, openSession, OTP_PER_EMAIL, OTP_PER_IP, OTP_TTL_MS, refuseSuppressed, validEmail, waitText, whenWib, type AuthEnv, type LoginResult } from "./flows"
import type { DeviceInput } from "./session"
import * as throttle from "./throttle"
import { newOtp, newToken, tokenHash } from "./tokens"

export const CODE_MAX_TRIES = 5
export const CODE_VERIFY_PER_IP = { limit: 30, windowMs: 15 * 60_000 }
/**
 * Wrong codes per address. A spent budget closes code sign-in for that address until its window ends; a sign-in clears
 * only the 15-minute one. The month is the bound on slow guessing: 30 in 1,000,000.
 * lazy: anyone can spend a stranger's budget; give browsers with a known device cookie their own when that happens.
 */
export const CODE_WRONG = [
  { key: "code-wrong", limit: 5, windowMs: 15 * 60_000 },
  { key: "code-wrong-day", limit: 10, windowMs: 24 * 3600_000 },
  { key: "code-wrong-month", limit: 30, windowMs: 30 * 86_400_000 },
] as const

const outcome = (env: AuthEnv, now: number, value: "sent" | "not_eligible" | "limited" | "wrong" | "locked" | "verified") => emit("auth.code", { outcome: value }, {}, { env: env.GX_ENV, now })

const tooMany = (ms: number) =>
  new AppError(429, "TOO_MANY_ATTEMPTS", `Terlalu banyak percobaan. Masuk dengan kata sandi, atau coba lagi dalam ${waitText(ms)}.`, {}, { "retry-after": String(Math.ceil(ms / 1000)) })

/** Milliseconds until the address may use codes again, or null while every budget has room. */
async function closedFor(db: D1Database, eh: string, now: number): Promise<number | null> {
  const waits = await Promise.all(CODE_WRONG.map((w) => throttle.full(db, `${w.key}:${eh}`, w.limit, w.windowMs, now)))
  const longest = Math.max(...waits.map((w) => w ?? 0))
  return longest > 0 ? longest : null
}

/** The account a code may open: active, never a Super Admin (the console needs TOTP) and never the public demo login. */
async function eligible(env: AuthEnv, by: "id" | "email", value: string): Promise<{ id: string; email: string } | null> {
  const u = await env.DB.prepare(`SELECT id, email FROM users WHERE ${by === "id" ? "id" : "email"} = ? AND status = 'active'`).bind(value).first<{ id: string; email: string }>()
  return u && !isDemoEmail(u.email) && !(await isSuperAdmin(env, u.id)) ? u : null
}

/** Sends a sign-in code. The answer is the same for every address; the caller checks Turnstile first. */
export async function requestLoginCode(env: AuthEnv, input: { email: unknown; ipHash: string; userAgent: string | null; now: number }): Promise<{ codeId: string }> {
  const { now } = input
  const email = validEmail(input.email)
  const eh = await emailHash(env.AUTH_SESSION_PEPPER, email)
  const limited = (ms: number) => {
    outcome(env, now, "limited")
    return tooMany(ms)
  }
  // The IP and the closed address first: a request they refuse sends nothing and must not use up the address's limits.
  // One IP budget with the sign-up code and the reset link: they leave from the same sender.
  const perIp = await throttle.hit(env.DB, `otp-send-ip:${input.ipHash}`, OTP_PER_IP.limit, OTP_PER_IP.windowMs, now)
  if (!perIp.allowed) throw limited(perIp.retryAfterMs)
  const closed = await closedFor(env.DB, eh, now)
  if (closed) throw limited(closed)
  const perEmail = await throttle.hit(env.DB, `code-send:${eh}`, OTP_PER_EMAIL.limit, OTP_PER_EMAIL.windowMs, now)
  if (!perEmail.allowed) throw limited(perEmail.retryAfterMs)
  const perDay = await throttle.hit(env.DB, `code-send-day:${eh}`, MAIL_PER_EMAIL_DAY.limit, MAIL_PER_EMAIL_DAY.windowMs, now)
  if (!perDay.allowed) throw limited(perDay.retryAfterMs)
  await refuseSuppressed(env, eh)

  const user = await eligible(env, "email", email)
  const codeId = crypto.randomUUID()
  const code = newOtp()
  const expiresAt = now + OTP_TTL_MS
  // Hashed and encrypted for every address, so only the outbox row itself still costs an eligible one more time.
  const codeHash = await tokenHash(env.AUTH_SESSION_PEPPER, "login-code", `${codeId}:${code}`)
  const mail = await enqueueEmailStatement(env, { templateId: "login_code", toEmail: email, vars: { code, when: whenWib(now), device: describeDevice(input.userAgent) }, expiresAt, now })
  const stmts: D1PreparedStatement[] = [
    // Only the newest code of an address works.
    env.DB.prepare("UPDATE login_codes SET expires_at = ?1 WHERE email_hash = ?2 AND consumed_at IS NULL AND expires_at > ?1").bind(now, eh),
    env.DB.prepare("INSERT INTO login_codes (id, email_hash, user_id, code_hash, ip_hash, attempts, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7)")
      // An address that is not eligible gets a hash no code can match.
      .bind(codeId, eh, user?.id ?? null, user ? codeHash : `none:${newToken()}`, input.ipHash, expiresAt, now),
  ]
  if (user) stmts.push(mail.statement)
  await env.DB.batch(stmts)
  outcome(env, now, user ? "sent" : "not_eligible")
  return { codeId }
}

/** Checks a code and opens the session. Whatever is wrong with the code or the account, the refusal is the same. */
export async function verifyLoginCode(env: AuthEnv, input: { codeId: unknown; code: unknown; ipHash: string; device: DeviceInput; origin: string; now: number }): Promise<LoginResult> {
  const { now } = input
  const codeId = typeof input.codeId === "string" ? input.codeId : ""
  const code = typeof input.code === "string" ? input.code.trim() : ""
  const invalid = () => {
    outcome(env, now, "wrong")
    return new AppError(400, "OTP_INVALID", "Kode salah atau sudah kedaluwarsa. Periksa email Anda atau minta kode baru.", { code: "Kode tidak cocok." })
  }
  const locked = (ms: number) => {
    outcome(env, now, "locked")
    return tooMany(ms)
  }
  if (!/^[0-9a-f-]{36}$/.test(codeId) || !/^\d{6}$/.test(code)) throw invalid()
  const perIp = await throttle.hit(env.DB, `code-verify-ip:${input.ipHash}`, CODE_VERIFY_PER_IP.limit, CODE_VERIFY_PER_IP.windowMs, now)
  if (!perIp.allowed) {
    outcome(env, now, "limited")
    throw tooMany(perIp.retryAfterMs)
  }
  const row = await env.DB.prepare("SELECT email_hash FROM login_codes WHERE id = ?").bind(codeId).first<{ email_hash: string }>()
  if (!row) throw invalid()
  const closed = await closedFor(env.DB, row.email_hash, now)
  if (closed) throw locked(closed)
  // The try is taken before the comparison, in one statement: parallel guesses cannot pass five per code.
  const slot = await env.DB.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?1 AND consumed_at IS NULL AND expires_at > ?2 AND attempts < ?3 RETURNING code_hash")
    .bind(codeId, now, CODE_MAX_TRIES)
    .first<{ code_hash: string }>()
  if (!slot) throw invalid()
  if ((await tokenHash(env.AUTH_SESSION_PEPPER, "login-code", `${codeId}:${code}`)) !== slot.code_hash) {
    await Promise.all(CODE_WRONG.map((w) => throttle.hit(env.DB, `${w.key}:${row.email_hash}`, w.limit, w.windowMs, now)))
    const spent = await closedFor(env.DB, row.email_hash, now)
    throw spent ? locked(spent) : invalid()
  }
  // Used once, and not when a password reset, password change or email change ended it a moment ago.
  const used = await env.DB.prepare("UPDATE login_codes SET consumed_at = ?1 WHERE id = ?2 AND consumed_at IS NULL AND expires_at > ?1 RETURNING user_id").bind(now, codeId).first<{ user_id: string | null }>()
  if (!used?.user_id) throw invalid()
  const user = await eligible(env, "id", used.user_id)
  if (!user) throw invalid()
  const res = await openSession(env, { userId: user.id, email: user.email, ctx: "app", device: input.device, origin: input.origin, now }, throttle.clear(env.DB, `${CODE_WRONG[0].key}:${row.email_hash}`))
  outcome(env, now, "verified")
  return res
}
