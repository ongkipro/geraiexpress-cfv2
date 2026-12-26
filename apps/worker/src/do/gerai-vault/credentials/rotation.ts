// Seller key rotation (TASK-205, ADR-0004 §5, spec 10 §4.3/§4.4). Runs in the Worker; every state change is an RPC
// into the tenant object, which owns the fence:
//   1. `beginKeyRotation` bumps `key_version` and sets `rotation_state = in_flight` BEFORE Partner `regenerate`, so any
//      dispatch holding the old version is rejected and new dispatches pause.
//   2. `regenerate` is called exactly once. ok → `completeKeyRotation` stores the new key, the new callback secret and
//      a new webhook path token in one transaction (old token keeps verifying for 24 h).
//   3. A lost response (`maybe_sent`) is never retried: the object goes to `unknown` and `resolveKeyRotation` reads the
//      current key with `POST /sellers/api-key`; the callback secret is then unknown → `secret_mismatch` if the gerai's
//      own webhook was active (the owner copies the new secret from Mengantar). The partner webhook is not affected.
import { emit } from "@gx/telemetry"
import { hit, lock } from "../../../auth/throttle"
import { sha256Hex } from "../../../crypto"
import { sendAlert } from "../../../telemetry/alerts"
import { AppError } from "../../../http/envelope"
import { alertRestricted, resolvePartnerClient } from "../../../mengantar/factory"
import { providerEnv } from "../../../lib/sandbox"
import type { PartnerClient } from "@gx/mengantar-sdk"
import { quotaFor } from "../../partner-quota"
import { vaultFor } from "../stub"

export type RotationOutcome =
  // `readBack`: the outcome of the regenerate call was unknown and the active key was read back instead. "rotated"
  // then means the active key is stored (nothing proves it differs from the old one); "failed" means the read was
  // refused, not that the old key is still valid.
  // `webhookSecretReset`: the gerai's own webhook was active and its new secret is unknown: the owner copies it again.
  | { state: "rotated"; keyVersion: number; webhookUrlChanged: boolean; secretKnown: boolean; webhookSecretReset: boolean; readBack?: true }
  | { state: "unknown"; keyVersion: number; code: string; readBack?: true }
  | { state: "failed"; keyVersion: number; code: string; readBack?: true }

export type KeySyncOutcome =
  | { state: "synced"; changed: boolean; keyVersion: number; webhookSecretReset: boolean }
  | { state: "restricted"; code: string }
  | { state: "failed"; code: string; retryAfterSeconds?: number }

/** Lifts a restriction in the D1 copy once the tenant object is connected (`writtenAt`: only the one written then).
 * The seller list has just shown the seller as active, so an older `seller_active = 0` goes with the restriction. */
const mirrorConnected = (env: Env, tenantId: string, sellerId: string | null, now: number, writtenAt: number | null = null) =>
  env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'connected', seller_id = COALESCE(?1, seller_id), seller_active = 1, last_error_code = NULL, updated_at = ?2 WHERE tenant_id = ?3 AND onboarding_state = 'provider_restricted' AND (?4 IS NULL OR updated_at = ?4)")
    .bind(sellerId, now, tenantId, writtenAt)
    .run()

async function markRestricted(
  env: Env,
  tenantId: string,
  sellerId: string | null,
  code: string,
  now: number,
  expect: { sellerId: string | null; keyVersion: number },
): Promise<"written" | "stale"> {
  const environment = providerEnv(env)
  // Authoritative tenant DO must persist the restriction before we report `restricted` (TASK-707 Sol P2).
  const vault = vaultFor(env, tenantId)
  const doRes = await vault.recordOnboarding(tenantId, { environment, state: "provider_restricted", sellerId, expect })
  if (!doRes.ok && doRes.refused === "KEY_ROTATING") return "stale"
  if (!doRes.ok) {
    throw new AppError(503, "TENANT_NOT_READY", "Gagal mencatat pembatasan akun seller pada data gerai. Coba lagi sebentar lagi.")
  }
  await env.DB.prepare(
    `INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, last_error_code, updated_at) VALUES (?1, ?2, 'provider_restricted', ?3, ?1, ?4, ?5)
     ON CONFLICT(tenant_id) DO UPDATE SET onboarding_state = 'provider_restricted', seller_id = COALESCE(excluded.seller_id, tenant_onboarding.seller_id), last_error_code = excluded.last_error_code, updated_at = excluded.updated_at`,
  )
    .bind(tenantId, environment, sellerId, code, now)
    .run()
  // Two stores, no shared transaction: a reconnect that landed between the writes left the object connected, and this
  // D1 write came after its own. The object holds the truth, so bring D1 level again.
  const after = await vault.connectionView(tenantId)
  if (after.ok && after.value?.onboardingState === "connected") {
    await mirrorConnected(env, tenantId, after.value.sellerId, Date.now(), now)
    return "stale"
  }
  return "written"
}

/** Registers the new path token as `active` and the previous one as `rotating` (idempotent). */
async function publishRoutes(env: Env, tenantId: string, routes: { token: string; keyVersion: number; previous: string | null }, now: number): Promise<void> {
  const stmts = [
    env.DB.prepare("INSERT INTO webhook_routes (token_hash, tenant_id, key_version, state, created_at) VALUES (?, ?, ?, 'active', ?) ON CONFLICT(token_hash) DO NOTHING").bind(await sha256Hex(routes.token), tenantId, routes.keyVersion, now),
  ]
  if (routes.previous) stmts.push(env.DB.prepare("UPDATE webhook_routes SET state = 'rotating' WHERE token_hash = ? AND tenant_id = ? AND state = 'active'").bind(await sha256Hex(routes.previous), tenantId))
  await env.DB.batch(stmts)
}

export async function rotateSellerKey(env: Env, input: { tenantId: string; actorId: string; reason: string; now: number }): Promise<RotationOutcome> {
  const vault = vaultFor(env, input.tenantId)
  const fence = await vault.beginKeyRotation(input.tenantId, { actorId: input.actorId, reason: input.reason, now: input.now })
  if (!fence.ok) {
    if (fence.refused === "ROTATION_IN_PROGRESS") throw new AppError(409, "ROTATION_IN_PROGRESS", "Rotasi kunci sebelumnya belum selesai. Selesaikan pemeriksaan kunci terlebih dahulu.")
    if (fence.refused === "NO_SELLER") throw new AppError(409, "NOT_CONNECTED", "Gerai belum punya akun seller Mengantar.")
    throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
  }
  const { sellerId, keyVersion } = fence.value
  const quota = await quotaFor(env).reserve("call", input.now)
  if (!quota.ok) {
    await vault.abortKeyRotation(input.tenantId, keyVersion, "RATE_LIMITED")
    return { state: "failed", keyVersion, code: "RATE_LIMITED" }
  }
  const out = await (await resolvePartnerClient(env)).regenerate(sellerId)
  emit("mengantar.partner_api", { route: "/sellers/api-key/regenerate", status: "status" in out ? out.status : 0, outcome: out.kind }, { tenantId: input.tenantId }, { env: env.GX_ENV })
  if (out.kind === "ok") {
    const done = await vault.completeKeyRotation(input.tenantId, keyVersion, { apiKey: out.data.apiKey, callbackSecret: out.data.callbackSecret }, Date.now())
    if (!done.ok) return { state: "unknown", keyVersion, code: done.refused }
    await publishRoutes(env, input.tenantId, done.value.routes, Date.now())
    return { state: "rotated", keyVersion, webhookUrlChanged: done.value.routes.previous !== null, secretKnown: out.data.callbackSecret != null, webhookSecretReset: done.value.webhookSecretReset }
  }
  if (out.kind === "error" || out.kind === "relay_refused") {
    // Mengantar (or the relay, before Mengantar) answered: the old key is still valid.
    await vault.abortKeyRotation(input.tenantId, keyVersion, out.code)
    if (out.kind === "error" && (out.code === "SELLER_DEACTIVATED" || out.code === "API_KEY_DISABLED")) {
      // Fenced like every refusal: a reconnect that landed after the abort wins over this older answer.
      await markRestricted(env, input.tenantId, sellerId, out.code, Date.now(), { sellerId, keyVersion })
    }
    return { state: "failed", keyVersion, code: out.code }
  }
  // maybe_sent: never call regenerate again; read the current key back.
  await vault.markKeyRotationUnknown(input.tenantId, keyVersion, out.reason)
  const read = await resolveKeyRotation(env, input.tenantId, Date.now())
  return { ...read, readBack: true }
}

/** Read-back after an unknown outcome or a crash mid-rotation (`in_flight` older than 5 min). Never regenerates. */
export async function resolveKeyRotation(env: Env, tenantId: string, now: number): Promise<RotationOutcome> {
  const vault = vaultFor(env, tenantId)
  const r = await vault.resolveKeyRotation(tenantId, now)
  if (!r.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
  if (r.value.state === "none") throw new AppError(409, "NO_ROTATION_PENDING", "Tidak ada rotasi kunci yang perlu diperiksa.")
  if (r.value.state === "unknown") return { state: "unknown", keyVersion: r.value.keyVersion!, code: r.value.code ?? "UNKNOWN" }
  if (r.value.state === "failed") {
    const code = r.value.code ?? "UNKNOWN"
    if (code === "SELLER_DEACTIVATED" || code === "API_KEY_DISABLED") {
      const c = await vault.connectionView(tenantId)
      const sellerId = c.ok ? (c.value?.sellerId ?? null) : null
      await markRestricted(env, tenantId, sellerId, code, now, { sellerId, keyVersion: r.value.keyVersion! })
    }
    return { state: "failed", keyVersion: r.value.keyVersion!, code }
  }
  return { state: "rotated", keyVersion: r.value.keyVersion!, webhookUrlChanged: false, secretKnown: false, webhookSecretReset: r.value.webhookSecretReset === true }
}

const LIST_PAGE = 200
const LIST_MAX_PAGES = 10 // lazy: 2,000 sellers when Mengantar ignores the filter; raise it with the per-minute quota.

/**
 * This tenant's row in `sellers/list`, by `externalUserId` and, when one is stored, the seller id. The filter normally
 * answers one row; if Mengantar ignores it, the pages are walked until every row it counts was seen (the page size it
 * really used may be smaller than asked). `null` means the whole list does not show it: unknown, never deactivated.
 */
export async function listedSeller(env: Env, client: PartnerClient, tenantId: string, sellerId: string | null, now: number) {
  let seen = 0
  for (let page = 1; page <= LIST_MAX_PAGES; page++) {
    const quota = await quotaFor(env).reserve("call", now)
    if (!quota.ok) return { ok: false as const, failed: { state: "failed" as const, code: "RATE_LIMITED", retryAfterSeconds: quota.retryAfterSeconds } }
    const r = await client.list({ externalUserId: tenantId, page, size: LIST_PAGE })
    if (r.kind !== "ok") return { ok: false as const, failed: { state: "failed" as const, code: r.kind === "maybe_sent" ? r.reason : r.code } }
    const seller = r.data.sellers.find((x) => x.externalUserId === tenantId && (!sellerId || x.sellerId === sellerId))
    if (seller) return { ok: true as const, seller }
    seen += r.data.sellers.length
    if (r.data.sellers.length === 0 || seen >= r.data.total) return { ok: true as const, seller: null }
  }
  return { ok: false as const, failed: { state: "failed" as const, code: "SELLER_STATUS_UNKNOWN" } }
}

/**
 * Fetches the current Public API key for a Partner-registered seller via `POST /sellers/api-key` (no regeneration).
 * Use when a seller regenerated their own key inside Mengantar Seller Web so the stored copy stopped working.
 * A Super Admin may also run it from `provider_restricted`, once Mengantar says the restriction is lifted: a key in the
 * answer puts the gerai back to `connected`, a refusal leaves it restricted. Never automatic (spec 10 §4.3).
 */
export async function syncSellerKey(
  env: Env,
  input: { tenantId: string; actorId: string; actorType: "user" | "super_admin" | "system"; reason: string; now: number },
): Promise<KeySyncOutcome> {
  const vault = vaultFor(env, input.tenantId)
  const conn = await vault.connectionView(input.tenantId)
  if (!conn.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
  const reconnect = input.actorType === "super_admin" && conn.value?.onboardingState === "provider_restricted"
  if (!conn.value || (!reconnect && (!conn.value.sellerId || conn.value.onboardingState !== "connected"))) {
    throw new AppError(
      409,
      "NOT_PARTNER_SELLER",
      conn.value?.onboardingState === "byok_connected"
        ? "Gerai ini memakai API key sendiri (BYOK). Perbarui API key langsung di formulir API key."
        : "Sinkronisasi API key otomatis hanya tersedia untuk akun seller yang terdaftar lewat GeraiExpress.",
    )
  }
  if (conn.value.rotationState !== "idle") {
    throw new AppError(409, "ROTATION_IN_PROGRESS", "Rotasi kunci sedang berlangsung. Selesaikan pemeriksaan kunci terlebih dahulu.")
  }
  const client = await resolvePartnerClient(env)
  // Same fence as the key write, checked inside the tenant object's write: a rotation or key change that landed after
  // this read wins over an older refusal or "no key" answer.
  const fence = { sellerId: conn.value.sellerId, keyVersion: conn.value.keyVersion }
  const restricted = async (seller: string | null, code: string): Promise<KeySyncOutcome> => {
    const marked = await markRestricted(env, input.tenantId, seller, code, Date.now(), fence)
    return marked === "stale" ? { state: "failed", code: "KEY_ROTATING" } : { state: "restricted", code }
  }
  let sellerId = conn.value.sellerId
  if (reconnect || !sellerId) {
    // Out of a restriction the list decides first, stored seller id or not: only it says whether the seller is active
    // (`sellers/api-key` may still answer with a key for a deactivated one). Not shown, or shown without a clear
    // `active`, is unknown: the stored state stays as it is and the Super Admin can try again.
    const listed = await listedSeller(env, client, input.tenantId, sellerId, input.now)
    if (!listed.ok) return listed.failed
    if (!listed.seller) return { state: "failed", code: sellerId ? "SELLER_STATUS_UNKNOWN" : "SELLER_NOT_FOUND" }
    if (listed.seller.active === false) return restricted(sellerId, "SELLER_DEACTIVATED")
    if (listed.seller.active !== true) return { state: "failed", code: "SELLER_STATUS_UNKNOWN" }
    sellerId = listed.seller.sellerId
  }
  const quota = await quotaFor(env).reserve("call", input.now)
  if (!quota.ok) return { state: "failed", code: "RATE_LIMITED", retryAfterSeconds: quota.retryAfterSeconds }
  const out = await client.apiKey(sellerId)
  emit("mengantar.partner_api", { route: "/sellers/api-key", status: "status" in out ? out.status : 0, outcome: out.kind }, { tenantId: input.tenantId }, { env: env.GX_ENV })
  if (out.kind === "ok") {
    if (!out.data.apiKey) return restricted(sellerId, "API_KEY_DISABLED")
    const stored = await vault.syncSellerKeyFromPartner(input.tenantId, {
      apiKey: out.data.apiKey,
      // A rotation that finished while Partner answered must not be overwritten by this older read.
      sellerId,
      expectedKeyVersion: conn.value.keyVersion,
      reconnect,
      actorId: input.actorId,
      actorType: input.actorType,
      reason: input.reason,
      now: Date.now(),
    })
    if (!stored.ok) {
      if (stored.refused === "KEY_ROTATING") throw new AppError(409, "ROTATION_IN_PROGRESS", "Rotasi kunci sedang berlangsung. Coba lagi sebentar lagi.")
      throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    }
    // The tenant object holds the truth; bring a restricted D1 copy level (also on a repeat, if this write once failed),
    // so the finance cron, the KYC refresh and the partner webhook serve the gerai again.
    await mirrorConnected(env, input.tenantId, sellerId, Date.now())
    return { state: "synced", ...stored.value }
  }
  if (out.kind === "error" && (out.code === "SELLER_DEACTIVATED" || out.code === "API_KEY_DISABLED")) return restricted(sellerId, out.code)
  if (out.kind === "error") return { state: "failed", code: out.code, ...(out.retryAfterSeconds !== undefined ? { retryAfterSeconds: out.retryAfterSeconds } : {}) }
  if (out.kind === "relay_refused") return { state: "failed", code: out.code }
  return { state: "failed", code: out.reason }
}

export const KEY_HEAL_WINDOW_MS = 6 * 3600_000
const KEY_HEAL_RETRY_MS = 15 * 60_000
const KEY_HEAL_TRIES = 4

/**
 * Self-heal after a scheduled sync saw `403 "Not allowed"` (Partner docs: "when a call starts answering with an invalid
 * key, fetch the current one"). It runs the same non-rotating read-back as the manual button (`syncSellerKey`, never
 * `regenerate`): once per tenant per 6 h when the read gave an answer; a read that did not get through (limit, timeout,
 * platform refusal) is tried again after 15 minutes, four times per window. When the key did not change, or the gerai
 * is BYOK (nothing to fetch), the owner is alerted instead: the refusal then has another cause.
 */
export async function healRejectedKey(env: Env, tenantId: string, now: number): Promise<KeySyncOutcome | "skipped" | "byok"> {
  const conn = await vaultFor(env, tenantId).connectionView(tenantId)
  const held = conn.ok ? conn.value?.onboardingState : undefined
  if (held === "provider_restricted") {
    // Already restricted in the tenant object and only the D1 copy is behind: level it, never ask Mengantar again.
    const levelled = await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'provider_restricted', last_error_code = COALESCE(last_error_code, 'SEE_TENANT'), updated_at = ? WHERE tenant_id = ? AND onboarding_state = 'connected' RETURNING last_error_code").bind(now, tenantId).first<{ last_error_code: string }>()
    if (!levelled) return "skipped"
    await alertRestricted(env, tenantId, levelled.last_error_code, now)
    return { state: "restricted", code: levelled.last_error_code }
  }
  const slot = `key-heal:${tenantId}`
  if (!(await hit(env.DB, `key-heal-gap:${tenantId}`, 1, KEY_HEAL_RETRY_MS, now)).allowed) return "skipped"
  if (!(await hit(env.DB, slot, KEY_HEAL_TRIES, KEY_HEAL_WINDOW_MS, now)).allowed) return "skipped"
  let out: KeySyncOutcome | "byok"
  try {
    out = await syncSellerKey(env, { tenantId, actorId: "system", actorType: "system", reason: "Sinkron otomatis: API key ditolak Mengantar (403)", now })
  } catch (e) {
    // Any other failure must still reach the owner (code only, never message or URL).
    out = held === "byok_connected" ? "byok" : { state: "failed", code: e instanceof AppError ? e.code : "UNEXPECTED" }
  }
  // `syncSellerKey` already emits `mengantar.partner_api` and audits `mengantar.key_synced_from_partner` (system actor).
  // A settled answer closes the window; anything else leaves the next try open.
  if (out === "byok" || out.state !== "failed" || out.code === "SELLER_NOT_FOUND") await lock(env.DB, slot, now + KEY_HEAL_WINDOW_MS, now).run()
  const outcome = out === "byok" ? "byok" : out.state === "synced" ? (out.changed ? "key_updated" : "key_unchanged") : `${out.state}: ${out.code}`
  if (outcome !== "key_updated") {
    await sendAlert(
      env,
      {
        key: `seller_key_rejected.${tenantId}`.slice(0, 80),
        severity: "warn",
        text:
          outcome === "byok"
            ? `Mengantar menolak API key gerai ${tenantId} (403). Gerai memakai API key sendiri (BYOK): minta pemilik menempel API key terbaru.`
            : `Mengantar menolak API key gerai ${tenantId} (403) dan pembacaan ulang lewat Partner API tidak memulihkannya (${outcome}). Periksa status akun seller.`,
      },
      now,
    ).catch(() => undefined)
  }
  return out
}

/** Revokes `rotating` routes once the tenant's newer route is older than 24 h (spec 01 §2.7 Rotation). Hourly cron. */
export async function revokeExpiredRoutes(env: Env, now: number): Promise<number> {
  const r = await env.DB.prepare(
    `UPDATE webhook_routes SET state = 'revoked', revoked_at = ?1 WHERE state = 'rotating' AND EXISTS (
       SELECT 1 FROM webhook_routes n WHERE n.tenant_id = webhook_routes.tenant_id AND n.state = 'active' AND n.created_at <= ?2)`,
  )
    .bind(now, now - 24 * 3600_000)
    .run()
  return r.meta.changes ?? 0
}
