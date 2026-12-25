// `/pengaturan/mengantar` backend (PR-02b): the owner copies the webhook URL into Mengantar Seller Settings and pastes
// the Webhook Secret back. The token is created once per tenant and registered by hash in D1 `webhook_routes`.
import { AppError } from "../http/envelope"
import { sha256Hex } from "../crypto"
import { syncSellerKey, type KeySyncOutcome } from "../do/gerai-vault/credentials/rotation"
import { vaultFor } from "../do/gerai-vault/stub"
import type { ReceiverScoreAccess, WebhookView } from "../do/gerai-vault"
import { connectWait, refusedField, type ConnectWait } from "../onboarding/service"
import { usesPartnerWebhook } from "./verify"
import { sellerVerificationFor, type SellerVerification } from "../onboarding/seller-status"

export function hooksOrigin(env: Pick<Env, "PLATFORM_APEX" | "GX_ENV">, requestUrl: string): string {
  const u = new URL(requestUrl)
  const host = env.GX_ENV === "staging" ? `hooks-staging.${env.PLATFORM_APEX}` : `hooks.${env.PLATFORM_APEX}`
  return env.GX_ENV === "local" ? `${u.protocol}//${host}${u.port ? `:${u.port}` : ""}` : `https://${host}`
}

export interface MengantarSettingsView {
  webhookUrl: string | null
  webhookState: WebhookView["webhookState"] | null
  hasSecret: boolean
  lastEventAt: number | null
  lastFailureAt: number | null
  lastPolledAt: number | null
  lastSyncStatus: string | null
  onboardingState: string | null
  sellerId: string | null
  sellerEmail: string | null
  /** The number registered on the seller account GeraiExpress created (the pickup contact's), null for BYOK. */
  sellerPhone: string | null
  environment: "sandbox" | "production" | null
  keyVersion: number
  rotationState: "idle" | "in_flight" | "unknown"
  lastErrorCode: string | null
  canSyncKey: boolean
  canManualPoll: boolean
  /** DEC-271: Mengantar sends this gerai's statuses to the platform partner webhook; no per-gerai setup. */
  partnerWebhook: boolean
  /** DEC-271: Mengantar's verification outcome (Partner-registered sellers only). */
  verification: SellerVerification | null
  /** Mengantar refused the seller phone or email: the owner corrects it here. `phone` is the number that was sent. */
  correction: { field: "phone" | "email"; phone: string } | null
  /** While the account is not connected yet: what the owner can expect. Null in every other state. */
  connectWait: ConnectWait | null
  /** `Skor penerima COD`: null while the gerai has no accepted key. */
  receiverScore: ReceiverScoreAccess | null
}

async function refusal(r: { ok: false; refused: string }): Promise<never> {
  if (r.refused === "TENANT_NOT_PROVISIONED") throw new AppError(409, "NOT_CONNECTED", "Gerai belum terhubung ke Mengantar.")
  throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
}

export async function mengantarSettings(env: Env, tenantId: string, requestUrl: string, now: number): Promise<MengantarSettingsView> {
  const vault = vaultFor(env, tenantId)
  const conn = await vault.connectionView(tenantId)
  if (!conn.ok) return refusal(conn)
  let url: string | null = null
  if (conn.value?.hasKey) {
    const t = await vault.ensureWebhookToken(tenantId)
    if (!t.ok) return refusal(t)
    // Registering is idempotent, so a lost first response or a retry never leaves the URL without a route.
    await env.DB.prepare("INSERT INTO webhook_routes (token_hash, tenant_id, key_version, state, created_at) VALUES (?, ?, ?, 'active', ?) ON CONFLICT(token_hash) DO NOTHING")
      .bind(await sha256Hex(t.value.token), tenantId, t.value.keyVersion, now)
      .run()
    url = `${hooksOrigin(env, requestUrl)}/webhooks/mengantar/${t.value.token}`
  }
  const [w, score, app, ob, verification] = await Promise.all([
    vault.webhookStatus(tenantId),
    vault.receiverScoreAccess(tenantId, now),
    env.DB.prepare("SELECT seller_email, json_extract(outlet_json, '$.picPhone') AS phone FROM tenant_applications WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1").bind(tenantId).first<{ seller_email: string; phone: string | null }>(),
    env.DB.prepare("SELECT last_error_code FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first<{ last_error_code: string | null }>(),
    sellerVerificationFor(env, tenantId, now),
  ])
  if (!w.ok) return refusal(w)
  if (!score.ok) return refusal(score)
  const onboardingState = conn.value?.onboardingState ?? null
  const sellerId = conn.value?.sellerId ?? null
  const refused = refusedField(onboardingState, ob?.last_error_code ?? null)
  const rotationState = conn.value?.rotationState ?? "idle"
  return {
    webhookUrl: url,
    webhookState: w.value?.webhookState ?? null,
    hasSecret: w.value?.hasSecret ?? false,
    lastEventAt: w.value?.lastEventAt ?? null,
    lastFailureAt: w.value?.lastFailureAt ?? null,
    lastPolledAt: w.value?.lastPolledAt ?? null,
    lastSyncStatus: w.value?.lastSyncStatus ?? null,
    onboardingState,
    sellerId,
    sellerEmail: app?.seller_email ?? null,
    sellerPhone: onboardingState === "connected" ? (app?.phone ?? null) : null,
    environment: conn.value?.environment ?? null,
    keyVersion: conn.value?.keyVersion ?? 0,
    rotationState,
    lastErrorCode: ob?.last_error_code ?? null,
    canSyncKey: onboardingState === "connected" && Boolean(sellerId) && rotationState === "idle",
    canManualPoll: Boolean(conn.value?.hasKey) && rotationState === "idle",
    partnerWebhook: usesPartnerWebhook(env, { state: onboardingState, sellerId }),
    verification,
    correction: refused ? { field: refused, phone: app?.phone ?? "" } : null,
    connectWait: connectWait(onboardingState, ob?.last_error_code ?? null),
    receiverScore: conn.value?.hasKey && (onboardingState === "connected" || onboardingState === "byok_connected") ? score.value : null,
  }
}

export async function saveWebhookSecret(env: Env, tenantId: string, actorId: string, raw: unknown, requestUrl: string, now: number): Promise<MengantarSettingsView> {
  const secret = typeof raw === "string" ? raw.trim() : ""
  if (secret.length < 8 || secret.length > 200 || /\s/.test(secret)) {
    throw new AppError(400, "INVALID_SECRET", "Webhook Secret tidak valid. Salin ulang dari halaman Integrasi Mengantar.", { secret: "Salin persis dari Mengantar." })
  }
  const vault = vaultFor(env, tenantId)
  // Make sure the URL (and its D1 route) exists before a secret is stored.
  const before = await mengantarSettings(env, tenantId, requestUrl, now)
  if (!before.webhookUrl) throw new AppError(409, "NOT_CONNECTED", "Gerai belum terhubung ke Mengantar.")
  const r = await vault.saveWebhookSecret(tenantId, secret, actorId)
  if (!r.ok) return refusal(r)
  return mengantarSettings(env, tenantId, requestUrl, now)
}

export async function syncOwnSellerKey(
  env: Env,
  tenantId: string,
  actorId: string,
  requestUrl: string,
  now: number,
): Promise<{ result: KeySyncOutcome; settings: MengantarSettingsView }> {
  const result = await syncSellerKey(env, {
    tenantId,
    actorId,
    actorType: "user",
    reason: "Sinkronisasi API key dari Pengaturan Mengantar",
    now,
  })
  const settings = await mengantarSettings(env, tenantId, requestUrl, Date.now())
  return { result, settings }
}

export async function pollOwnStatus(
  env: Env,
  tenantId: string,
  requestUrl: string,
  now: number,
): Promise<{ polled: number; changed: number; failed: number; settings: MengantarSettingsView }> {
  const vault = vaultFor(env, tenantId)
  const r = await vault.pollStatus(tenantId, now)
  if (!r.ok) return refusal(r)
  const settings = await mengantarSettings(env, tenantId, requestUrl, Date.now())
  return { ...r.value, settings }
}
