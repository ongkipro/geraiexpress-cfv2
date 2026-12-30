// What the seller key RPCs of the vault do (TASK-205, ADR-0004 §5): the rotation fence, the new key, its read-back.
// The order of the steps, seen from the Worker, is in `rotation.ts`.
import { readConnection } from "../connection"
import { decryptString, encryptString } from "../../../crypto/aead"
import { isPlatformRefusal, resolvePartnerClient } from "../../../mengantar/factory"
import { quotaFor } from "../../partner-quota"
import { newPathToken } from "../../../webhooks/verify"
import { POLL_INTERVAL_INACTIVE_MS, pollCandidates, setTimer } from "../status"
import type { VaultHost } from "../core/host"
import type { VaultRefusal, VaultResult } from "../types"
import { hasPartnerWebhook } from "../webhook"

const HOUR = 3600_000
export const ROTATION_STALE_MS = 5 * 60_000

/** Step 1: bump `key_version` and fence BEFORE Partner `regenerate`. Refuses while a rotation is unresolved. */
export async function beginKeyRotation(host: VaultHost, tenantId: string, meta: { actorId: string; reason: string; now: number }): Promise<{ ok: true; value: { sellerId: string; keyVersion: number } } | { ok: false; refused: VaultRefusal | "ROTATION_IN_PROGRESS" | "NO_SELLER" }> {
  const row = readConnection(host.storage.sql)
  if (!row?.seller_id || !row.encrypted_api_key) return { ok: false, refused: "NO_SELLER" }
  if (row.rotation_state !== "idle") return { ok: false, refused: "ROTATION_IN_PROGRESS" }
  const keyVersion = row.key_version + 1
  host.storage.transactionSync(() => {
    host.storage.sql.exec("UPDATE mengantar_connections SET key_version = ?, rotation_state = 'in_flight', rotation_started_at = ?, updated_at = ?", keyVersion, meta.now, meta.now)
    host.audit(tenantId, meta.now, "user", meta.actorId, "mengantar.key_rotation_started", { keyVersion, reason: meta.reason })
    // If the Worker dies before recording the outcome, the object reads the key back by itself.
    setTimer(host.storage.sql, "key_rotation_check", meta.now + ROTATION_STALE_MS + 1000, "earliest")
  })
  await host.armOutbox()
  return { ok: true, value: { sellerId: row.seller_id, keyVersion } }
}

/** Mengantar answered with an error: the old key is still valid; lift the fence (the version stays bumped). */
export async function abortKeyRotation(host: VaultHost, tenantId: string, keyVersion: number, code: string): Promise<VaultResult<boolean>> {
  const now = Date.now()
  let changed = false
  host.storage.transactionSync(() => {
    changed = host.storage.sql.exec("UPDATE mengantar_connections SET rotation_state = 'idle', rotation_started_at = NULL, updated_at = ? WHERE key_version = ? AND rotation_state = 'in_flight' RETURNING tenant_id", now, keyVersion).toArray().length > 0
    if (changed) host.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'key_rotation_check'")
    if (changed) host.audit(tenantId, now, "system", null, "mengantar.key_rotation_failed", { keyVersion, code })
  })
  return { ok: true, value: changed }
}

/** Lost response: stay fenced; only a key read-back (never another regenerate) can resolve it. */
export async function markKeyRotationUnknown(host: VaultHost, tenantId: string, keyVersion: number, reason: string): Promise<VaultResult<boolean>> {
  const now = Date.now()
  let changed = false
  host.storage.transactionSync(() => {
    changed = host.storage.sql.exec("UPDATE mengantar_connections SET rotation_state = 'unknown', updated_at = ? WHERE key_version = ? AND rotation_state = 'in_flight' RETURNING tenant_id", now, keyVersion).toArray().length > 0
    if (changed) host.audit(tenantId, now, "system", null, "mengantar.key_rotation_unknown", { keyVersion, reason })
    if (changed) setTimer(host.storage.sql, "key_rotation_check", now + 60_000, "earliest")
  })
  await host.armOutbox()
  return { ok: true, value: changed }
}

/** A rotation that needs a read-back: `unknown`, or `in_flight` for over 5 minutes (the Worker died mid-call). */
export async function pendingKeyRotation(host: VaultHost, now: number): Promise<VaultResult<{ sellerId: string; keyVersion: number; state: "in_flight" | "unknown" } | null>> {
  const row = readConnection(host.storage.sql)
  if (!row?.seller_id || row.rotation_state === "idle") return { ok: true, value: null }
  if (row.rotation_state === "in_flight" && now - (row.rotation_started_at ?? now) < ROTATION_STALE_MS) return { ok: true, value: null }
  return { ok: true, value: { sellerId: row.seller_id, keyVersion: row.key_version, state: row.rotation_state } }
}

/**
 * Step 2: store the new key and (when Mengantar returned one) the new callback secret and a new webhook path token,
 * atomically, only for the fenced `keyVersion`. The previous token keeps verifying for 24 h.
 */
export async function completeKeyRotation(
  host: VaultHost,
  tenantId: string,
  keyVersion: number,
  next: { apiKey: string; callbackSecret?: string | null; readBack?: boolean },
  now: number,
): Promise<{ ok: true; value: { routes: { token: string; keyVersion: number; previous: string | null }; webhookSecretReset: boolean } } | { ok: false; refused: VaultRefusal | "STALE_KEY_VERSION" }> {
  const row = readConnection(host.storage.sql)
  if (!row || row.key_version !== keyVersion || row.rotation_state === "idle") return { ok: false, refused: "STALE_KEY_VERSION" }
  const encKey = await encryptString(host.env.KEK_SECRET, next.apiKey, `seller-key:${tenantId}`)
  const encSecret = next.callbackSecret ? await encryptString(host.env.KEK_SECRET, next.callbackSecret, `webhook-secret:${tenantId}`) : null
  const oldKey = row.encrypted_api_key ? await decryptString(host.env.KEK_SECRET, row.encrypted_api_key, `seller-key:${tenantId}`) : null
  const keyChanged = oldKey !== next.apiKey
  let token = row.webhook_path_token
  let previous: string | null = null
  let webhookSecretReset = false
  const partnerWebhook = hasPartnerWebhook(host)
  const stale = host.storage.transactionSync(() => {
    const sql = host.storage.sql
    // Re-check inside the transaction (the awaits above could interleave with another call): a refusal, not a throw.
    const cur = readConnection(sql)
    if (!cur || cur.key_version !== keyVersion || cur.rotation_state === "idle") return true
    if (partnerWebhook) {
      // The partner webhook and its secret do not change with a seller key: the state stays, and a new secret of the
      // gerai's own (unused) webhook is only kept for the day it is needed.
      if (encSecret) {
        token ??= newPathToken()
        sql.exec("UPDATE mengantar_connections SET webhook_path_token = ?, encrypted_webhook_secret = ?", token, encSecret)
      }
    } else if (encSecret && !row.webhook_path_token) {
      // No webhook URL yet: keep the rotated secret (it cannot be read back later) under a fresh path token.
      token = newPathToken()
      sql.exec("UPDATE mengantar_connections SET webhook_path_token = ?, encrypted_webhook_secret = ?, webhook_state = 'awaiting_seller_setup'", token, encSecret)
    } else if (encSecret && row.webhook_path_token) {
      previous = row.webhook_path_token
      token = newPathToken()
      sql.exec(
        `UPDATE mengantar_connections SET previous_webhook_path_token = webhook_path_token, encrypted_previous_webhook_secret = encrypted_webhook_secret,
           previous_token_expires_at = ?, webhook_path_token = ?, encrypted_webhook_secret = ?, webhook_state = 'awaiting_seller_setup'`,
        now + 24 * HOUR,
        token,
        encSecret,
      )
      setTimer(sql, "inbox_sweep", now + 24 * HOUR, "earliest")
    } else if (next.readBack && keyChanged && cur.webhook_state === "active") {
      // The callback secret rotated with the key but its value is unknown here (read-back path).
      sql.exec("UPDATE mengantar_connections SET webhook_state = 'secret_mismatch'")
      webhookSecretReset = true
    } else if (!next.readBack && next.callbackSecret === null && cur.webhook_state === "active") {
      // No secret to verify with and none to copy: polling takes over.
      sql.exec("UPDATE mengantar_connections SET webhook_state = 'awaiting_seller_setup'")
    }
    sql.exec("UPDATE mengantar_connections SET encrypted_api_key = ?, rotation_state = 'idle', rotation_started_at = NULL, updated_at = ?", encKey, now)
    sql.exec("DELETE FROM vault_timers WHERE name = 'key_rotation_check'")
    // Webhooks are not trusted until proven again: fall back to the hourly polling floor meanwhile.
    if (readConnection(sql)?.webhook_state !== "active" && pollCandidates(sql, 1).length > 0) setTimer(sql, "status_poll", now + POLL_INTERVAL_INACTIVE_MS, "earliest")
    host.audit(tenantId, now, "system", null, "mengantar.key_rotated", { keyVersion, readBack: !!next.readBack, keyChanged, webhookUrlRotated: previous !== null, secretKnown: !!encSecret })
    return false
  })
  if (stale) return { ok: false, refused: "STALE_KEY_VERSION" }
  await host.armAlarm()
  return { ok: true, value: { routes: { token: token ?? "", keyVersion, previous }, webhookSecretReset } }
}

/**
 * Read-back after an unknown outcome or a crash mid-rotation: `POST /sellers/api-key`, never `regenerate`.
 * Stores whatever key Mengantar reports as current under the fenced version. Safe to repeat.
 * Stops retrying immediately on terminal provider refusals (`SELLER_DEACTIVATED`, `API_KEY_DISABLED`, `SELLER_NOT_FOUND`).
 */
export async function resolveKeyRotation(host: VaultHost, tenantId: string, now: number): Promise<VaultResult<{ state: "rotated" | "unknown" | "failed" | "none"; keyVersion: number | null; code: string | null; webhookSecretReset?: boolean }>> {
  const pending = await host.pendingKeyRotation(tenantId, now)
  if (!pending.ok) return pending
  if (!pending.value) return { ok: true, value: { state: "none", keyVersion: null, code: null } }
  const { sellerId, keyVersion } = pending.value
  // The global Partner budget (60/min) covers read-backs too: when refused, keep the fence and look again later.
  const q = await quotaFor(host.env).reserve("call", now)
  if (!q.ok) {
    setTimer(host.storage.sql, "key_rotation_check", now + Math.max(60, q.retryAfterSeconds ?? 60) * 1000)
    await host.armOutbox()
    return { ok: true, value: { state: "unknown", keyVersion, code: "RATE_LIMITED" } }
  }
  const key = await (await resolvePartnerClient(host.env)).apiKey(sellerId)
  if (key.kind !== "ok") {
    const code = key.kind === "error" || key.kind === "relay_refused" ? key.code : key.reason
    if (key.kind === "error" && (code === "SELLER_DEACTIVATED" || code === "API_KEY_DISABLED" || code === "SELLER_NOT_FOUND")) {
      const restricted = code === "SELLER_DEACTIVATED" || code === "API_KEY_DISABLED"
      // Another read-back (alarm, console) may have finished this rotation meanwhile: then this refusal is old.
      const stale = host.storage.transactionSync(() => {
        const cur = readConnection(host.storage.sql)
        if (!cur || cur.key_version !== keyVersion || cur.rotation_state === "idle") return true
        host.storage.sql.exec(
          restricted
            ? "UPDATE mengantar_connections SET rotation_state = 'idle', rotation_started_at = NULL, onboarding_state = 'provider_restricted', updated_at = ? WHERE key_version = ?"
            : "UPDATE mengantar_connections SET rotation_state = 'idle', rotation_started_at = NULL, updated_at = ? WHERE key_version = ?",
          now,
          keyVersion,
        )
        host.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'key_rotation_check'")
        host.audit(tenantId, now, "system", null, "mengantar.key_rotation_failed", { keyVersion, code, terminal: true })
        return false
      })
      if (stale) return { ok: true, value: { state: "unknown", keyVersion, code: "STALE_KEY_VERSION" } }
      if (restricted) host.scheduleFinanceSync(now)
      await host.armAlarm()
      return { ok: true, value: { state: "failed", keyVersion, code } }
    }
    // A refusal of the platform itself lasts until someone repairs it: ask less often.
    setTimer(host.storage.sql, "key_rotation_check", now + (isPlatformRefusal(code) ? HOUR : 15 * 60_000))
    await host.armOutbox()
    return { ok: true, value: { state: "unknown", keyVersion, code } }
  }
  const done = await host.completeKeyRotation(tenantId, keyVersion, { apiKey: key.data.apiKey, callbackSecret: null, readBack: true }, now)
  if (!done.ok) return { ok: true, value: { state: "unknown", keyVersion, code: done.refused } }
  return { ok: true, value: { state: "rotated", keyVersion, code: null, webhookSecretReset: done.value.webhookSecretReset } }
}

/**
 * Non-rotating key read-back sync: when a Partner-registered seller regenerated their own key inside Mengantar
 * Seller Web, store the fetched current key without calling `regenerate`. If the key changed while webhooks were
 * active, transition webhook state to `secret_mismatch` because Mengantar replaces the Webhook Secret on key change
 * (not on the partner webhook: its secret is the platform's and stays).
 * `reconnect` (Super Admin only): Mengantar answered with a key for a `provider_restricted` gerai, so it is `connected`
 * again; the seller id is recorded when the restriction came before one was stored.
 */
export async function syncSellerKeyFromPartner(
  host: VaultHost,
  tenantId: string,
  input: { apiKey: string; sellerId: string; expectedKeyVersion: number; reconnect?: boolean; actorId: string; actorType: "user" | "super_admin" | "system"; reason: string; now: number },
): Promise<{ ok: true; value: { changed: boolean; keyVersion: number; webhookSecretReset: boolean } } | { ok: false; refused: VaultRefusal | "NO_SELLER" | "KEY_ROTATING" }> {
  const who = input.actorType === "system" ? "system" : "user"
  const whoId = input.actorType === "system" ? null : input.actorId
  const row = readConnection(host.storage.sql)
  const reconnect = input.reconnect === true && row?.onboarding_state === "provider_restricted"
  if (!row || (!reconnect && (!row.seller_id || row.onboarding_state !== "connected"))) return { ok: false, refused: "NO_SELLER" }
  // The row this answer belongs to; checked again inside the write.
  const same = (c: typeof row | null) =>
    !!c && c.rotation_state === "idle" && c.key_version === input.expectedKeyVersion && c.onboarding_state === row.onboarding_state && (c.seller_id === input.sellerId || (reconnect && !c.seller_id))
  if (!same(row)) return { ok: false, refused: "KEY_ROTATING" }
  const markConnected = (sql: SqlStorage) => {
    // A reconnect always gets a new `key_version`, the same key included: a refusal Mengantar gave before it then
    // fails the `expect` fence of `recordOnboarding` instead of restricting the gerai again.
    if (reconnect) sql.exec("UPDATE mengantar_connections SET onboarding_state = 'connected', key_version = key_version + 1, seller_id = ?, external_user_id = ?, updated_at = ?", input.sellerId, tenantId, input.now)
  }
  const oldKey = row.encrypted_api_key ? await decryptString(host.env.KEK_SECRET, row.encrypted_api_key, `seller-key:${tenantId}`) : null
  if (oldKey === input.apiKey) {
    if (!same(readConnection(host.storage.sql))) return { ok: false, refused: "KEY_ROTATING" }
    markConnected(host.storage.sql)
    const keyVersion = row.key_version + (reconnect ? 1 : 0)
    host.audit(tenantId, input.now, who, whoId, "mengantar.key_synced_from_partner", {
      changed: false,
      ...(reconnect ? { reconnected: true } : {}),
      keyVersion,
      initiatedBy: input.actorType,
      reason: input.reason,
    })
    return { ok: true, value: { changed: false, keyVersion, webhookSecretReset: false } }
  }
  const encKey = await encryptString(host.env.KEK_SECRET, input.apiKey, `seller-key:${tenantId}`)
  let result: { changed: boolean; keyVersion: number; webhookSecretReset: boolean } | null = null
  host.storage.transactionSync(() => {
    const sql = host.storage.sql
    const cur = readConnection(sql)
    if (!cur || !same(cur)) return
    markConnected(sql)
    const nextVersion = cur.key_version + 1
    const wasActive = cur.webhook_state === "active" && !hasPartnerWebhook(host)
    sql.exec(
      wasActive
        ? "UPDATE mengantar_connections SET encrypted_api_key = ?, key_version = ?, webhook_state = 'secret_mismatch', updated_at = ?"
        : "UPDATE mengantar_connections SET encrypted_api_key = ?, key_version = ?, updated_at = ?",
      encKey,
      nextVersion,
      input.now,
    )
    if (wasActive && pollCandidates(sql, 1).length > 0) setTimer(sql, "status_poll", input.now + POLL_INTERVAL_INACTIVE_MS, "earliest")
    host.audit(tenantId, input.now, who, whoId, "mengantar.key_synced_from_partner", {
      changed: true,
      ...(reconnect ? { reconnected: true } : {}),
      keyVersion: nextVersion,
      webhookSecretReset: wasActive,
      initiatedBy: input.actorType,
      reason: input.reason,
    })
    result = { changed: true, keyVersion: nextVersion, webhookSecretReset: wasActive }
  })
  if (!result) return { ok: false, refused: "KEY_ROTATING" }
  await host.armAlarm()
  return { ok: true, value: result }
}
