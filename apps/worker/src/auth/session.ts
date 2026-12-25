// Server-side sessions (spec 05 §2.2). app.: 7-day rolling, 30-day absolute; owner.: 12 h absolute, no rolling.
import { sha256Hex } from "../crypto"
import { tokenHash, newToken, TOKEN_RE } from "./tokens"
import { cookieName, deviceCookieName, isSecureRequest, readCookie, setDeviceCookie, setSessionCookie, type HostContextName } from "./cookies"

export const APP_IDLE_MS = 7 * 24 * 3600_000
export const APP_ABSOLUTE_MS = 30 * 24 * 3600_000
export const OWNER_ABSOLUTE_MS = 12 * 3600_000
const ROLL_EVERY_MS = 3600_000

export interface SessionRow {
  token_hash: string
  user_id: string
  host_context: HostContextName
  active_tenant_id: string | null
  aal: "aal1" | "aal2"
  totp_verified_at: number | null
  created_at: number
  last_seen_at: number
  expires_at: number
  absolute_expires_at: number
}

export interface SessionUser {
  id: string
  email: string
  name: string
  phone: string | null
  status: "active" | "disabled"
}

export interface Session {
  row: SessionRow
  user: SessionUser
}

/** `activeTenantId` of a sign-in: the member's gerai, read by the same statement that writes the session. */
export const MEMBER_GERAI = Symbol("member's gerai")

/**
 * `proven`: the statement right before this one in the batch used up a one-time proof. When it changed no row, `user_id`
 * becomes NULL, the NOT NULL column refuses it and D1 rolls the whole batch back: no session, no side effect.
 */
export async function createSession(
  env: Pick<Env, "DB" | "AUTH_SESSION_PEPPER">,
  input: { userId: string; ctx: HostContextName; activeTenantId: string | null | typeof MEMBER_GERAI; deviceHash: string | null; userAgent: string | null; aal?: "aal1" | "aal2"; now: number; proven?: boolean },
): Promise<{ token: string; statement: D1PreparedStatement; maxAgeSeconds: number }> {
  const token = newToken()
  const hash = await tokenHash(env.AUTH_SESSION_PEPPER, "session", token)
  const absolute = input.now + (input.ctx === "owner" ? OWNER_ABSOLUTE_MS : APP_ABSOLUTE_MS)
  const expires = input.ctx === "owner" ? absolute : input.now + APP_IDLE_MS
  const member = input.activeTenantId === MEMBER_GERAI
  const statement = env.DB.prepare(
    `INSERT INTO sessions (token_hash, user_id, host_context, active_tenant_id, aal, device_hash, user_agent, created_at, last_seen_at, expires_at, absolute_expires_at)
     VALUES (?1, ${input.proven ? "CASE WHEN changes() = 1 THEN ?2 END" : "?2"}, ?3, ${member ? "(SELECT m.tenant_id FROM tenant_members m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ?2 AND m.status = 'active' ORDER BY (t.status = 'active') DESC, m.created_at LIMIT 1)" : "?4"}, ?5, ?6, ?7, ?8, ?8, ?9, ?10)`,
  ).bind(hash, input.userId, input.ctx, member ? null : input.activeTenantId, input.aal ?? "aal1", input.deviceHash, input.userAgent?.slice(0, 200) ?? null, input.now, expires, absolute)
  return { token, statement, maxAgeSeconds: Math.floor((expires - input.now) / 1000) }
}

/** `known_devices` key of a session opened without a User-Agent before devices had their own cookie. */
const UNKNOWN_DEVICE = "unknown"

export interface DeviceInput {
  /** Hash of the random device id in this host's device cookie; a browser without the cookie gets a new id. */
  hash: string
  /** Hash of the User-Agent, the key of rows written before the cookie existed (`deviceKnown`). */
  legacyHash: string | null
  /** Readable name in the alert and the session list only; never the identity. */
  userAgent: string | null
  /** `app.` only: hash of the session this browser still carries; the new sign-in replaces it (a shared counter PC). */
  replaces?: string | null
}

/** The device of a sign-in request (spec 05 §2), with the cookie to send once the sign-in succeeds. */
export async function requestDevice(env: Pick<Env, "AUTH_SESSION_PEPPER" | "GX_ENV">, request: Request, ctx: HostContextName): Promise<DeviceInput & { cookie: string }> {
  const secure = isSecureRequest(request, env.GX_ENV)
  const sent = readCookie(request, deviceCookieName(ctx, secure))
  const id = sent && TOKEN_RE.test(sent) ? sent : newToken()
  const userAgent = request.headers.get("user-agent") || null
  return {
    hash: await tokenHash(env.AUTH_SESSION_PEPPER, "device-id", id),
    legacyHash: userAgent ? await sha256Hex(`${env.AUTH_SESSION_PEPPER}:device:${userAgent}`) : null,
    userAgent,
    replaces: ctx === "app" ? await sentSession(env, request, secure) : null,
    cookie: setDeviceCookie(ctx, secure, id),
  }
}

async function sentSession(env: Pick<Env, "AUTH_SESSION_PEPPER">, request: Request, secure: boolean): Promise<string | null> {
  const token = readCookie(request, cookieName("app", secure))
  return token && TOKEN_RE.test(token) ? tokenHash(env.AUTH_SESSION_PEPPER, "session", token) : null
}

/** Part of every sign-in batch: ends the session whose cookie the new one overwrites. */
export function endReplaced(db: D1Database, device: DeviceInput, now: number): D1PreparedStatement[] {
  return device.replaces ? [revokeSession(db, device.replaces, now)] : []
}

/** Is this device known? A row keyed by the User-Agent is taken over once, atomically: a second device needs its own. */
export async function deviceKnown(db: D1Database, userId: string, device: DeviceInput): Promise<boolean> {
  if (await db.prepare("SELECT 1 FROM known_devices WHERE user_id = ? AND device_hash = ?").bind(userId, device.hash).first()) return true
  if (!device.legacyHash) return false
  return (await db.prepare("UPDATE OR IGNORE known_devices SET device_hash = ?1 WHERE user_id = ?2 AND device_hash = ?3 RETURNING 1").bind(device.hash, userId, device.legacyHash).first()) !== null
}

/** Sign-in: stores the device, or renews the last use of a known one (deleted 12 months after it, spec 05 §2). */
export function deviceSeen(db: D1Database, userId: string, deviceHash: string, now: number): D1PreparedStatement {
  return db
    .prepare("INSERT INTO known_devices (user_id, device_hash, first_seen_at, last_seen_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT(user_id, device_hash) DO UPDATE SET last_seen_at = excluded.last_seen_at")
    .bind(userId, deviceHash, now)
}

/** Reads and validates the session for this host context; rolls the app session (returns a refreshed cookie). */
export async function readSession(
  env: Pick<Env, "DB" | "AUTH_SESSION_PEPPER" | "GX_ENV">,
  request: Request,
  ctx: HostContextName,
  now: number = Date.now(),
): Promise<{ session: Session; setCookie: string | null } | null> {
  const secure = isSecureRequest(request, env.GX_ENV)
  const token = readCookie(request, cookieName(ctx, secure))
  if (!token || !TOKEN_RE.test(token)) return null
  const hash = await tokenHash(env.AUTH_SESSION_PEPPER, "session", token)
  const r = await env.DB.prepare(
    `SELECT s.token_hash, s.user_id, s.host_context, s.active_tenant_id, s.aal, s.totp_verified_at, s.created_at, s.last_seen_at, s.expires_at,
            s.absolute_expires_at, s.device_hash, s.revoked_at, u.email, u.name, u.phone, u.status
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
  )
    .bind(hash)
    .first<SessionRow & { device_hash: string | null; revoked_at: number | null; email: string; name: string; phone: string | null; status: "active" | "disabled" }>()
  if (!r || r.revoked_at !== null || r.host_context !== ctx || r.status !== "active") return null
  if (now >= r.expires_at || now >= r.absolute_expires_at) return null
  let setCookie: string | null = null
  if (ctx === "app" && now - r.last_seen_at >= ROLL_EVERY_MS) {
    const expires = Math.min(now + APP_IDLE_MS, r.absolute_expires_at)
    await env.DB.batch([
      env.DB.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?").bind(now, expires, hash),
      // An open session is use of its device too: a session lasts up to 30 days after the sign-in.
      env.DB.prepare("UPDATE known_devices SET last_seen_at = ? WHERE user_id = ? AND device_hash = ?").bind(now, r.user_id, r.device_hash ?? UNKNOWN_DEVICE),
    ])
    r.last_seen_at = now
    r.expires_at = expires
    setCookie = setSessionCookie(ctx, secure, token, Math.floor((expires - now) / 1000))
  }
  const { revoked_at: _revoked, device_hash: _device, email, name, phone, status, ...row } = r
  return { session: { row, user: { id: r.user_id, email, name, phone, status } }, setCookie }
}

export function revokeSession(db: D1Database, hash: string, now: number): D1PreparedStatement {
  return db.prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL").bind(now, hash)
}

/** Ends the open sign-in codes of a user (spec 05 §2): part of the batch of a password, email or role change.
 *  `usedOtp`: only when that same batch used up this email OTP. */
export function endLoginCodes(db: D1Database, userId: string, now: number, usedOtp?: string): D1PreparedStatement {
  const sql = "UPDATE login_codes SET revoked_at = ?1 WHERE user_id = ?2 AND consumed_at IS NULL AND revoked_at IS NULL"
  return usedOtp ? db.prepare(`${sql} AND EXISTS (SELECT 1 FROM email_otps WHERE id = ?3 AND consumed_at = ?1)`).bind(now, userId, usedOtp) : db.prepare(sql).bind(now, userId)
}

/** Revokes every live session of a user except `keepHash` (password reset/change, spec 05 §2). */
export function revokeOtherSessions(db: D1Database, userId: string, keepHash: string | null, now: number): D1PreparedStatement {
  return db.prepare("UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL AND token_hash != ?3").bind(now, userId, keepHash ?? "")
}
