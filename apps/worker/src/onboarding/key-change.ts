// TASK-740: replacing the gerai's Mengantar API key (BYOK). A key Mengantar still accepts is replaced only with a
// 6-digit code sent to the owner's login email (same rules as the sign-up code: 10 minutes, newest code only, 5 wrong
// entries lock for 15 minutes). A key Mengantar already refuses is replaced without a code: the gerai cannot ship
// until it is, and the owner is already signed in. A new key is always checked against Mengantar before it is kept.
import { emit } from "@gx/telemetry"
import { enqueueEmailStatement } from "../email/outbox"
import { AppError } from "../http/envelope"
import * as throttle from "../auth/throttle"
import { newOtp, tokenHash } from "../auth/tokens"
import { OTP_LOCK_MS, OTP_MAX_WRONG, OTP_PER_EMAIL, OTP_TTL_MS } from "../auth/flows"
import { vaultFor } from "../do/gerai-vault/stub"
import { isKeyRejected } from "../do/gerai-vault"
import { publicClient } from "../mengantar/factory"

const tooMany = (ms: number) => new AppError(429, "TOO_MANY_ATTEMPTS", "Terlalu banyak percobaan, coba lagi dalam 15 menit.", {}, { "retry-after": String(Math.ceil(ms / 1000)) })

/** Live Mengantar checks (stored-key probe or pasted-key check) per gerai: 10 a minute. */
export async function limitKeyChecks(env: Env, tenantId: string, now: number): Promise<void> {
  const r = await throttle.hit(env.DB, `mengantar-key-check:${tenantId}`, 10, 60_000, now)
  if (!r.allowed) throw tooMany(r.retryAfterMs)
}

/** The stored key's state; a vault refusal or a failed probe counts as working (the code is then asked). */
export async function currentKeyRejected(env: Env, tenantId: string, now: number): Promise<boolean> {
  await limitKeyChecks(env, tenantId, now)
  const r = await vaultFor(env, tenantId).probeKey(tenantId)
  return r.ok && r.value === "rejected"
}

/**
 * `Ubah API Key`: checks the stored key; when it still works, sends a code to the owner's login email.
 * Answers `needsCode: false` when Mengantar already refuses the stored key.
 */
export async function startKeyChange(env: Env, input: { tenantId: string; userId: string; email: string; outletName: string; now: number }): Promise<{ needsCode: false } | { needsCode: true; otpId: string; email: string }> {
  const lockKey = `key-change-lock:${input.userId}`
  const locked = await throttle.lockedUntil(env.DB, lockKey, input.now)
  if (locked) throw tooMany(locked - input.now)
  if (await currentKeyRejected(env, input.tenantId, input.now)) return { needsCode: false }
  const sent = await throttle.hit(env.DB, `key-change-send:${input.userId}`, OTP_PER_EMAIL.limit, OTP_PER_EMAIL.windowMs, input.now)
  if (!sent.allowed) throw tooMany(sent.retryAfterMs)
  const otpId = crypto.randomUUID()
  const code = newOtp()
  const expiresAt = input.now + OTP_TTL_MS
  await env.DB.batch([
    // Only the newest code works.
    env.DB.prepare("UPDATE owner_action_codes SET expires_at = ?1 WHERE user_id = ?2 AND tenant_id = ?3 AND purpose = 'mengantar_key' AND consumed_at IS NULL AND expires_at > ?1").bind(input.now, input.userId, input.tenantId),
    env.DB.prepare("INSERT INTO owner_action_codes (id, purpose, user_id, tenant_id, code_hash, attempts, expires_at, created_at) VALUES (?1, 'mengantar_key', ?2, ?3, ?4, 0, ?5, ?6)").bind(
      otpId,
      input.userId,
      input.tenantId,
      await tokenHash(env.AUTH_SESSION_PEPPER, "otp", `${otpId}:${code}`),
      expiresAt,
      input.now,
    ),
    (await enqueueEmailStatement(env, { templateId: "mengantar_key_otp", toEmail: input.email, vars: { code, outletName: input.outletName }, expiresAt, now: input.now })).statement,
  ])
  emit("auth.otp", { outcome: "mengantar_key_sent" }, {}, { env: env.GX_ENV, now: input.now })
  return { needsCode: true, otpId, email: input.email }
}

/**
 * Checks a key-change code of this user for this gerai and reserves it. Each check first takes one of the code's five
 * attempts in a single conditional UPDATE, so parallel guesses cannot exceed five per code; the fifth wrong entry also
 * locks the user for 15 minutes. Returns `spend`, which marks the code used (call it only once the new key is accepted,
 * so a refused key does not burn the code). `spend` re-checks expiry, so a code superseded meanwhile fails.
 */
export async function checkKeyChangeCode(env: Env, input: { tenantId: string; userId: string; otpId: unknown; code: unknown; now: number }): Promise<{ spend: () => Promise<void> }> {
  const otpId = typeof input.otpId === "string" ? input.otpId : ""
  const code = typeof input.code === "string" ? input.code.trim() : ""
  const invalid = () => new AppError(400, "OTP_INVALID", "Kode salah atau sudah kedaluwarsa. Minta kode baru.", { code: "Kode salah atau sudah kedaluwarsa." })
  if (!/^[0-9a-f-]{36}$/.test(otpId) || !/^\d{6}$/.test(code)) throw invalid()
  const lockKey = `key-change-lock:${input.userId}`
  const locked = await throttle.lockedUntil(env.DB, lockKey, input.now)
  if (locked) throw tooMany(locked - input.now)
  const row = await env.DB.prepare(
    "UPDATE owner_action_codes SET attempts = attempts + 1 WHERE id = ?1 AND purpose = 'mengantar_key' AND user_id = ?2 AND tenant_id = ?3 AND consumed_at IS NULL AND expires_at > ?4 AND attempts < ?5 RETURNING code_hash, attempts",
  )
    .bind(otpId, input.userId, input.tenantId, input.now, OTP_MAX_WRONG)
    .first<{ code_hash: string; attempts: number }>()
  if (!row) throw invalid()
  if ((await tokenHash(env.AUTH_SESSION_PEPPER, "otp", `${otpId}:${code}`)) !== row.code_hash) {
    if (row.attempts >= OTP_MAX_WRONG) {
      await env.DB.batch([throttle.lock(env.DB, lockKey, input.now + OTP_LOCK_MS, input.now), env.DB.prepare("UPDATE owner_action_codes SET expires_at = ?2 WHERE id = ?1").bind(otpId, input.now)])
      throw tooMany(OTP_LOCK_MS)
    }
    throw invalid()
  }
  return {
    spend: async () => {
      const spent = await env.DB.prepare("UPDATE owner_action_codes SET consumed_at = ?1 WHERE id = ?2 AND user_id = ?3 AND tenant_id = ?4 AND consumed_at IS NULL AND expires_at > ?1 RETURNING id")
        .bind(Date.now(), otpId, input.userId, input.tenantId)
        .first()
      if (!spent) throw invalid()
    },
  }
}

/**
 * A pasted key Mengantar refuses outright is not kept. Any other failure (timeout, IP allowlist, 5xx) does not block
 * the connection: the key may well be right, and the hourly checks report a key that later fails.
 */
export async function assertKeyAccepted(env: Env, tenantId: string, key: string, now: number): Promise<void> {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) throw new AppError(422, "INVALID_KEY", "Format API key Mengantar tidak valid.", { apiKey: "Salin dari Mengantar › Pengaturan › Integrasi, tab API Key." })
  await limitKeyChecks(env, tenantId, now)
  const err = await publicClient(env, key, tenantId)
    .searchArea("coblong")
    .then(() => null)
    .catch((e: unknown) => e)
  if (isKeyRejected(err)) throw new AppError(422, "KEY_REJECTED", "API key ini ditolak Mengantar. Salin ulang dari Mengantar › Pengaturan › Integrasi, tab API Key.", { apiKey: "Ditolak Mengantar. Salin ulang key terbaru." })
}

/**
 * A key of another Mengantar account is refused while parcels run on the current one: their status, cancel and read-back
 * would ask an account that does not know them. An order the new key can read, a deleted one too, proves the account.
 * A refusal never leaves the gerai without a working key: once Mengantar refuses the stored one, nothing can finish those
 * parcels any more, so the new key is taken.
 */
export async function assertSameAccount(env: Env, tenantId: string, key: string, now: number): Promise<void> {
  const open = await vaultFor(env, tenantId).openOrders(tenantId)
  if (!open.ok) throw new AppError(503, "VAULT_UNAVAILABLE", "Kiriman yang berjalan belum bisa diperiksa. Coba lagi.")
  if (open.value.orderIds.length === 0 && !open.value.unresolved) return
  const client = publicClient(env, key, tenantId)
  const reads = await Promise.all(open.value.orderIds.map((orderId) => client.readOrder({ orderId }).catch(() => undefined)))
  if (reads.some((order) => order)) return
  if (await currentKeyRejected(env, tenantId, now)) return
  if (reads.includes(undefined)) throw new AppError(503, "MENGANTAR_UNAVAILABLE", "Mengantar belum menjawab. Coba lagi.")
  if (reads.length > 0) throw new AppError(409, "KEY_OTHER_ACCOUNT", "API key ini milik akun Mengantar lain. Selesaikan dulu kiriman yang belum selesai.")
  throw new AppError(409, "SHIPMENT_UNRESOLVED", "Selesaikan dulu kiriman yang statusnya belum pasti di Kendala & Klaim › Perlu Tindakan.")
}
