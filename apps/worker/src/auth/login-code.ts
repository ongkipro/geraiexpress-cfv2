// Sign-in on `app.` with an 8-digit code sent to the account's email (spec 05 §2). Every answer, limit and counter is
// keyed by the address, never by the account, so an address without an account, a disabled one, a Super Admin and the
// demo account look exactly like a normal one. No code, address or `codeId` is ever logged: `auth.code` events carry an
// outcome only.
import { emit } from "@gx/telemetry"
import { DEMO_EMAIL } from "../demo/constants"
import { emailHash, enqueueEmailStatement } from "../email/outbox"
import { AppError } from "../http/envelope"
import { describeDevice, MAIL_PER_EMAIL_DAY, openSession, OTP_PER_EMAIL, OTP_PER_IP, OTP_TTL_MS, PROOF_SPENT, refuseSuppressed, validEmail, waitText, whenWib, type AuthEnv, type LoginResult } from "./flows"
import type { DeviceInput } from "./session"
import * as throttle from "./throttle"
import { newOtp, newToken, tokenHash } from "./tokens"

/** 8 digits, not 6: the code opens an account by itself, and a slow campaign over many addresses meets 1 in 10^8. */
const CODE_DIGITS = 8
export const CODE_MAX_TRIES = 5
export const CODE_VERIFY_PER_IP = { limit: 30, windowMs: 15 * 60_000 }
/**
 * Wrong codes per address. A spent budget closes code sign-in for that address until its window ends; a sign-in clears
 * the 15-minute one and takes only its own try off the day and the month.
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

/** Who a code may open: active, never a Super Admin (the console needs TOTP) and never the public demo login. */
const ELIGIBLE = `SELECT u.id, u.email FROM users u LEFT JOIN super_admins s ON s.user_id = u.id AND s.status = 'active'
  WHERE u.status = 'active' AND s.user_id IS NULL AND u.email <> '${DEMO_EMAIL}'`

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
  // A request the day limit refuses must not use up the 15-minute one.
  const day = await throttle.full(env.DB, `code-send-day:${eh}`, MAIL_PER_EMAIL_DAY.limit, MAIL_PER_EMAIL_DAY.windowMs, now)
  if (day !== null) throw limited(day)
  const perEmail = await throttle.hit(env.DB, `code-send:${eh}`, OTP_PER_EMAIL.limit, OTP_PER_EMAIL.windowMs, now)
  if (!perEmail.allowed) throw limited(perEmail.retryAfterMs)
  const perDay = await throttle.hit(env.DB, `code-send-day:${eh}`, MAIL_PER_EMAIL_DAY.limit, MAIL_PER_EMAIL_DAY.windowMs, now)
  if (!perDay.allowed) throw limited(perDay.retryAfterMs)
  await refuseSuppressed(env, eh)

  const user = await env.DB.prepare(`${ELIGIBLE} AND u.email = ?`).bind(email).first<{ id: string; email: string }>()
  const codeId = crypto.randomUUID()
  const code = newOtp(CODE_DIGITS)
  const expiresAt = now + OTP_TTL_MS
  // Hashed and encrypted for every address, so only the outbox row itself still costs an eligible one more time.
  const codeHash = await tokenHash(env.AUTH_SESSION_PEPPER, "login-code", `${codeId}:${code}`)
  const mail = await enqueueEmailStatement(env, { templateId: "login_code", toEmail: email, vars: { code, when: whenWib(now), device: describeDevice(input.userAgent) }, expiresAt, now })
  const stmts: D1PreparedStatement[] = [
    // Only the newest code of an address works.
    env.DB.prepare("UPDATE login_codes SET revoked_at = ?1 WHERE email_hash = ?2 AND consumed_at IS NULL AND revoked_at IS NULL").bind(now, eh),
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
  const code = typeof input.code === "string" ? input.code.replace(/[\s-]/g, "") : ""
  const invalid = () => {
    outcome(env, now, "wrong")
    return new AppError(400, "OTP_INVALID", "Kode salah atau sudah kedaluwarsa. Periksa email Anda atau minta kode baru.", { code: "Kode tidak cocok." })
  }
  const locked = (ms: number) => {
    outcome(env, now, "locked")
    return tooMany(ms)
  }
  if (!/^[0-9a-f-]{36}$/.test(codeId) || code.length !== CODE_DIGITS || !/^\d+$/.test(code)) throw invalid()
  const perIp = await throttle.hit(env.DB, `code-verify-ip:${input.ipHash}`, CODE_VERIFY_PER_IP.limit, CODE_VERIFY_PER_IP.windowMs, now)
  if (!perIp.allowed) {
    outcome(env, now, "limited")
    throw tooMany(perIp.retryAfterMs)
  }
  const row = await env.DB.prepare("SELECT email_hash FROM login_codes WHERE id = ?").bind(codeId).first<{ email_hash: string }>()
  if (!row) throw invalid()
  const eh = row.email_hash
  // One batch before the comparison takes a try of the code and of all three budgets, or none of them: however many
  // guesses arrive at once, no more are compared than the smallest budget still allows.
  const room = CODE_WRONG.map((w, i) => `(key = ?${i + 4} AND count >= ${w.limit} AND window_started_at > ?2 - ${w.windowMs})`).join(" OR ")
  const [slot] = await env.DB.batch<{ code_hash: string; user_id: string | null }>([
    env.DB.prepare(
      `UPDATE login_codes SET attempts = attempts + 1
       WHERE id = ?1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?2 AND attempts < ?3 AND NOT EXISTS (SELECT 1 FROM auth_throttle WHERE ${room})
       RETURNING code_hash, user_id`,
    ).bind(codeId, now, CODE_MAX_TRIES, ...CODE_WRONG.map((w) => `${w.key}:${eh}`)),
    ...CODE_WRONG.map((w) => throttle.hitIfChanged(env.DB, `${w.key}:${eh}`, w.windowMs, now)),
  ])
  const taken = slot?.results[0]
  if (!taken || (await tokenHash(env.AUTH_SESSION_PEPPER, "login-code", `${codeId}:${code}`)) !== taken.code_hash) {
    const closed = await closedFor(env.DB, eh, now)
    throw closed ? locked(closed) : invalid()
  }
  const user = await env.DB.prepare(`${ELIGIBLE} AND u.id = ?`).bind(taken.user_id).first<{ id: string; email: string }>()
  // The mailbox that got the code must still be the account's: an email change ends the codes already stored, and this
  // refuses one whose request read the account just before that change.
  if (!user || (await emailHash(env.AUTH_SESSION_PEPPER, user.email)) !== eh) throw invalid()
  // Used once, and only while the account may still sign in this way: decided in the batch that writes the session.
  const use = env.DB.prepare(
    `UPDATE login_codes SET consumed_at = ?1 WHERE id = ?2 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?1 AND EXISTS (${ELIGIBLE} AND u.id = login_codes.user_id)`,
  ).bind(now, codeId)
  const [quarter, dayBudget, monthBudget] = CODE_WRONG
  const settle = [throttle.clear(env.DB, `${quarter.key}:${eh}`), throttle.refund(env.DB, `${dayBudget.key}:${eh}`), throttle.refund(env.DB, `${monthBudget.key}:${eh}`)]
  const res = await openSession(env, { userId: user.id, email: user.email, ctx: "app", device: input.device, origin: input.origin, now, alertEveryone: true }, settle, use).catch((err: unknown) => {
    throw err === PROOF_SPENT ? invalid() : err
  })
  outcome(env, now, "verified")
  return res
}
