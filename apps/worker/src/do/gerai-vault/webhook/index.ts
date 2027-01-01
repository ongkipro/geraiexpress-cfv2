// Webhook setup, the `webhook_inbox` and its sweep (TASK-204, spec 01 §2.7). The Worker answers 200 only after the commit here.
import { mapMengantarCategory } from "@gx/domain/status"
import { readConnection } from "../connection"
import { decryptString, encryptString } from "../../../crypto/aead"
import { timingSafeEqualStr } from "../../../crypto"
import { settleWaiting } from "../../../notifications"
import { eventKeyOf, newPathToken, usesPartnerWebhook, verifySignature } from "../../../webhooks/verify"
import { codOutcomeOf, POLL_INTERVAL_INACTIVE_MS, pollCandidates, recordProviderObservation, setTimer, findShipment } from "../status"
import type { VaultRefusal, WebhookRefusal, WebhookView, VaultResult } from "../types"
import type { VaultHost } from "../core/host"

const HOUR = 3600_000
const INBOX_RESEND_AFTER_MS = 10 * 60_000
const INBOX_RETENTION_MS = 30 * 24 * HOUR

/** DEC-271: the news of this gerai arrives through the platform partner webhook. */
export function hasPartnerWebhook(host: VaultHost): boolean {
  const row = readConnection(host.storage.sql)
  return usesPartnerWebhook(host.env, { state: row?.onboarding_state, sellerId: row?.seller_id })
}

function webhookView(host: VaultHost): WebhookView | null {
  const row = host.storage.sql
    .exec<{ webhook_state: WebhookView["webhookState"]; webhook_path_token: string | null; encrypted_webhook_secret: string | null; webhook_last_event_at: number | null; webhook_last_failure_at: number | null; last_polled_at: number | null; last_sync_status: string | null }>(
      "SELECT webhook_state, webhook_path_token, encrypted_webhook_secret, webhook_last_event_at, webhook_last_failure_at, last_polled_at, last_sync_status FROM mengantar_connections LIMIT 1",
    )
    .toArray()[0]
  if (!row) return null
  return {
    webhookState: row.webhook_state,
    pathToken: row.webhook_path_token,
    hasSecret: !!row.encrypted_webhook_secret,
    lastEventAt: row.webhook_last_event_at,
    lastFailureAt: row.webhook_last_failure_at,
    lastPolledAt: row.last_polled_at,
    lastSyncStatus: row.last_sync_status,
    partnerWebhook: hasPartnerWebhook(host),
  }
}

export function webhookStatus(host: VaultHost): VaultResult<WebhookView | null> {
  return { ok: true, value: webhookView(host) }
}

/**
 * Returns the tenant's webhook path token, creating it once (idempotent). The caller registers
 * `sha256(token)` in D1 `webhook_routes`; `created` tells it whether a new row is needed.
 */
export function ensureWebhookToken(host: VaultHost): VaultResult<{ token: string; keyVersion: number; created: boolean }> {
  const row = readConnection(host.storage.sql)
  if (!row) return { ok: false, refused: "TENANT_NOT_PROVISIONED" }
  if (row.webhook_path_token) return { ok: true, value: { token: row.webhook_path_token, keyVersion: row.key_version, created: false } }
  const token = newPathToken()
  host.storage.sql.exec(
    "UPDATE mengantar_connections SET webhook_path_token = ?, webhook_state = CASE WHEN webhook_state = 'unconfigured' THEN 'awaiting_seller_setup' ELSE webhook_state END, updated_at = ?",
    token,
    Date.now(),
  )
  return { ok: true, value: { token, keyVersion: row.key_version, created: true } }
}

/** Stores the Webhook Secret pasted by the owner (AES-GCM); verification proves it on the next delivery. */
export async function saveWebhookSecret(host: VaultHost, tenantId: string, secret: string, actorId: string): Promise<VaultResult<WebhookView | null>> {
  const row = readConnection(host.storage.sql)
  if (!row?.webhook_path_token) return { ok: false, refused: "TENANT_NOT_PROVISIONED" }
  const enc = await encryptString(host.env.KEK_SECRET, secret, `webhook-secret:${tenantId}`)
  const now = Date.now()
  host.storage.transactionSync(() => {
    host.storage.sql.exec(
      "UPDATE mengantar_connections SET encrypted_webhook_secret = ?, webhook_state = 'awaiting_seller_setup', webhook_last_failure_at = NULL, updated_at = ?",
      enc,
      now,
    )
    settleWaiting(host.storage.sql, "webhook_inactive", now)
    host.storage.sql.exec(
      "INSERT INTO audit_logs (id, tenant_id, at, actor_type, actor_id, action, target_type, metadata_json) VALUES (?, ?, ?, 'user', ?, 'mengantar.webhook_secret_saved', 'mengantar_connection', '{}')",
      crypto.randomUUID(),
      tenantId,
      now,
      actorId,
    )
    // Webhooks are unproven until a delivery verifies: the hourly polling floor starts now, not at the next daily poll.
    if (pollCandidates(host.storage.sql, 1).length > 0) setTimer(host.storage.sql, "status_poll", now + POLL_INTERVAL_INACTIVE_MS, "earliest")
  })
  await host.armAlarm()
  return { ok: true, value: webhookView(host) }
}

/**
 * Stores one verified delivery and answers whether it was already there. Call it inside the transaction that records the
 * delivery on the connection, after that update: the `webhook_inactive` item is settled by the new `webhook_state`.
 */
function storeEvent(sql: SqlStorage, e: { eventKey: string; timestamp: string; eventAt: number; rawBody: string }, now: number): boolean {
  const duplicate =
    sql
      .exec(
        "INSERT INTO webhook_inbox (event_key, provider_timestamp_raw, provider_event_at, received_at, raw_body, state) VALUES (?, ?, ?, ?, ?, 'received') ON CONFLICT(event_key) DO NOTHING RETURNING event_key",
        e.eventKey,
        e.timestamp,
        e.eventAt,
        now,
        e.rawBody,
      )
      .toArray().length === 0
  settleWaiting(sql, "webhook_inactive", now)
  // Safety net for a lost Queue message or a failed enqueue after this commit.
  setTimer(sql, "inbox_sweep", now + INBOX_RESEND_AFTER_MS, "earliest")
  return duplicate
}

/**
 * Verify (token, signature, window, environment) and store the raw body in `webhook_inbox` before the Worker answers
 * 200. A duplicate delivery is a no-op that still answers 200.
 */
export async function ingestWebhook(host: VaultHost, tenantId: string, input: { token: string; timestamp: string | null; signature: string | null; environmentHeader: string | null; rawBody: string }, now: number): Promise<{ ok: true; value: { eventKey: string; duplicate: boolean } } | { ok: false; refused: WebhookRefusal }> {
  const row = readConnection(host.storage.sql)
  // The object checks the token itself, so a wrong D1 route can never deliver into this tenant.
  if (!row?.webhook_path_token) return { ok: false, refused: "UNKNOWN_TOKEN" }
  const current = await timingSafeEqualStr(row.webhook_path_token, input.token)
  // After a key rotation the previous URL keeps working for 24 h (spec 01 §2.7 Rotation). Mengantar keeps posting
  // to the URL configured in Seller Settings, signed with the new secret, so it accepts both secret versions.
  const previous = !current && !!row.previous_webhook_path_token && (row.previous_token_expires_at ?? 0) > now && (await timingSafeEqualStr(row.previous_webhook_path_token, input.token))
  if (!current && !previous) return { ok: false, refused: "UNKNOWN_TOKEN" }
  if (!row.encrypted_webhook_secret) return { ok: false, refused: "NOT_CONFIGURED" }
  const secrets = [await decryptString(host.env.KEK_SECRET, row.encrypted_webhook_secret, `webhook-secret:${tenantId}`)]
  if (previous && row.encrypted_previous_webhook_secret) secrets.push(await decryptString(host.env.KEK_SECRET, row.encrypted_previous_webhook_secret, `webhook-secret:${tenantId}`))
  let v = await verifySignature(secrets[0]!, { ...input, expect: row.environment }, now)
  if (!v.ok && v.reason === "BAD_SIGNATURE" && secrets[1]) v = await verifySignature(secrets[1], { ...input, expect: row.environment }, now)
  if (!v.ok) {
    if (v.reason === "BAD_SIGNATURE") {
      host.storage.sql.exec(
        "UPDATE mengantar_connections SET webhook_last_failure_at = ?, webhook_state = CASE WHEN webhook_state = 'active' THEN 'active' ELSE 'secret_mismatch' END",
        now,
      )
    }
    return { ok: false, refused: v.reason }
  }
  const eventKey = await eventKeyOf(input.timestamp!, input.rawBody)
  let duplicate = false
  host.storage.transactionSync(() => {
    // Only a delivery on the current URL proves the seller's setup; the previous URL just keeps statuses flowing.
    if (current) host.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = 'active', webhook_last_event_at = ?", now)
    else host.storage.sql.exec("UPDATE mengantar_connections SET webhook_last_event_at = ?", now)
    duplicate = storeEvent(host.storage.sql, { eventKey, timestamp: input.timestamp!, eventAt: v.eventAt, rawBody: input.rawBody }, now)
  })
  await host.armOutbox()
  return { ok: true, value: { eventKey, duplicate } }
}

/**
 * Partner webhook (DEC-271): the Worker already verified the platform Webhook Secret. The object accepts the update
 * only for the seller GeraiExpress registered for this gerai (same seller id and externalUserId; a restricted one too),
 * so a wrong `externalUserId` can never deliver into another gerai. Stored like a seller-webhook delivery.
 */
export async function ingestPartnerWebhook(host: VaultHost, tenantId: string, input: { sellerId: string; externalUserId: string; timestamp: string; eventAt: number; rawBody: string }, now: number): Promise<{ ok: true; value: { eventKey: string; duplicate: boolean } } | { ok: false; refused: VaultRefusal | "UNKNOWN_SELLER" }> {
  const row = readConnection(host.storage.sql)
  const mine =
    (row?.onboarding_state === "connected" || row?.onboarding_state === "provider_restricted") &&
    !!row.seller_id &&
    (await timingSafeEqualStr(row.seller_id, input.sellerId)) &&
    (row.external_user_id ?? tenantId) === input.externalUserId
  if (!mine) return { ok: false, refused: "UNKNOWN_SELLER" }
  const eventKey = await eventKeyOf(input.timestamp, input.rawBody)
  let duplicate = false
  host.storage.transactionSync(() => {
    host.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = 'active', webhook_last_event_at = ?", now)
    duplicate = storeEvent(host.storage.sql, { eventKey, timestamp: input.timestamp, eventAt: input.eventAt, rawBody: input.rawBody }, now)
  })
  await host.armOutbox()
  return { ok: true, value: { eventKey, duplicate } }
}

/** Queue consumer step: apply one stored event idempotently (spec 01 §2.7 Apply). */
export async function applyWebhook(host: VaultHost, tenantId: string, eventKey: string, now: number): Promise<VaultResult<{ state: "applied" | "rejected" | "noop"; status: string | null; latencyMs?: number }>> {
  const sql = host.storage.sql
  let out: { state: "applied" | "rejected" | "noop"; status: string | null; latencyMs?: number } = { state: "noop", status: null }
  let codTransition: { recipientId: string; outcome: "delivered" | "rts" } | null = null
  host.storage.transactionSync(() => {
    const row = sql.exec<{ raw_body: string; provider_event_at: number; received_at: number; state: string }>("SELECT raw_body, provider_event_at, received_at, state FROM webhook_inbox WHERE event_key = ?", eventKey).toArray()[0]
    if (!row || row.state !== "received") return
    let body: { cnote_no?: unknown; order_id?: unknown; status_category?: unknown; status?: unknown } = {}
    try {
      body = JSON.parse(row.raw_body) as typeof body
    } catch {
      body = {}
    }
    const str = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= 240 ? v : null)
    const ship = findShipment(sql, { awb: str(body.cnote_no), orderCode: str(body.order_id) })
    const category = str(body.status_category)
    const statusText = str(body.status)
    if (!ship || !category) {
      sql.exec("UPDATE webhook_inbox SET state = 'rejected', applied_at = ?, error = ? WHERE event_key = ?", now, !ship ? "UNKNOWN_SHIPMENT" : "MISSING_STATUS", eventKey)
      out = { state: "rejected", status: null }
      return
    }
    const prevTerminal = codOutcomeOf(ship.status)
    const r = recordProviderObservation(sql, { slug: ship.slug, eventKey: `wh:${eventKey}`, source: "webhook", rawCategory: category, statusText, mapped: mapMengantarCategory(category), eventAt: row.provider_event_at, eventAtText: null }, now)
    sql.exec("UPDATE webhook_inbox SET state = 'applied', applied_at = ? WHERE event_key = ?", now, eventKey)
    out = { state: "applied", status: r.status, latencyMs: now - row.received_at }
    const nextTerminal = codOutcomeOf(r.status)
    if (!prevTerminal && nextTerminal) {
      const meta = sql.exec<{ cod_fee_mode: string | null; recipient_contact_id: string | null }>("SELECT cod_fee_mode, recipient_contact_id FROM shipments WHERE slug = ?", ship.slug).toArray()[0]
      if (meta?.recipient_contact_id && meta.cod_fee_mode && meta.cod_fee_mode !== "none") {
        codTransition = { recipientId: meta.recipient_contact_id, outcome: nextTerminal }
      }
    }
  })
  if (codTransition) {
    const t = codTransition as { recipientId: string; outcome: "delivered" | "rts" }
    await host.recordRecipientCodOutcome(tenantId, t.recipientId, t.outcome, now)
  }
  host.scheduleFinanceSync(now)
  await host.armOutbox()
  return { ok: true, value: out }
}

/** Re-enqueue rows still `received` after 10 minutes; delete `applied`/`rejected` rows older than 30 days. */
export async function sweepInbox(host: VaultHost, tenantId: string, now: number): Promise<VaultResult<{ resent: number; deleted: number }>> {
  const sql = host.storage.sql
  const stale = sql.exec<{ event_key: string }>("SELECT event_key FROM webhook_inbox WHERE state = 'received' AND received_at <= ? ORDER BY received_at LIMIT 100", now - INBOX_RESEND_AFTER_MS).toArray()
  let resent = 0
  for (const r of stale) {
    try {
      await host.env.WEBHOOK_QUEUE.send({ tenant_id: tenantId, event_key: r.event_key })
      resent++
    } catch {
      // stays `received`; the next sweep retries
    }
  }
  const deleted = sql.exec("DELETE FROM webhook_inbox WHERE state IN ('applied','rejected') AND COALESCE(applied_at, received_at) < ? RETURNING event_key", now - INBOX_RETENTION_MS).toArray().length
  sql.exec("UPDATE mengantar_connections SET previous_webhook_path_token = NULL, encrypted_previous_webhook_secret = NULL, previous_token_expires_at = NULL WHERE previous_token_expires_at IS NOT NULL AND previous_token_expires_at <= ?", now)
  const pending = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM webhook_inbox WHERE state = 'received'").one().n
  const any = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM webhook_inbox").one().n
  // The previous webhook token must still be cleaned up at its expiry even with an empty inbox.
  const prevExpiry = sql.exec<{ t: number | null }>("SELECT MIN(previous_token_expires_at) AS t FROM mengantar_connections WHERE previous_token_expires_at IS NOT NULL").one().t
  if (pending > 0) setTimer(sql, "inbox_sweep", now + INBOX_RESEND_AFTER_MS)
  else if (any > 0) setTimer(sql, "inbox_sweep", Math.min(now + 24 * HOUR, prevExpiry ?? Infinity))
  else if (prevExpiry !== null) setTimer(sql, "inbox_sweep", prevExpiry)
  else sql.exec("DELETE FROM vault_timers WHERE name = 'inbox_sweep'")
  await host.armAlarm()
  return { ok: true, value: { resent, deleted } }
}
