// Mengantar partner webhook (Partner docs 2.1.0, DEC-271): one URL and one Webhook Secret for every seller GeraiExpress
// registered. `POST hooks./webhooks/mengantar/partner` → verify the platform secret at the edge → the gerai named by
// `externalUserId` (= tenant id) stores it if the seller id matches → enqueue → 200. Sellers connected by their own key
// (BYOK) never arrive here; they keep the per-gerai URL in `ingest.ts`.
import { emit } from "@gx/telemetry"
import { vaultFor } from "../do/gerai-vault/stub"
import { sendAlert } from "../telemetry/alerts"
import type { WebhookMessage } from "./ingest"
import { readCappedText, verifySignature } from "./verify"

const MAX_BODY_BYTES = 16 * 1024
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const empty = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } })

export async function handlePartnerWebhook(request: Request, env: Env, now: number = Date.now(), waitUntil?: (p: Promise<unknown>) => void): Promise<Response> {
  const secret = (env.MENGANTAR_PARTNER_WEBHOOK_SECRET ?? "").trim()
  // Not registered with Mengantar yet: the URL does not exist.
  if (request.method !== "POST" || !secret) return empty(404)
  const note = (outcome: string, severity: "info" | "warn" = "info") => emit("webhook.inbox", { outcome }, {}, { env: env.GX_ENV, severity })
  const rawBody = await readCappedText(request, MAX_BODY_BYTES)
  if (rawBody === null) return empty(413)
  const timestamp = request.headers.get("x-timestamp")
  const signature = request.headers.get("x-signature")
  const input = { timestamp, signature, rawBody, environmentHeader: request.headers.get("x-environment"), expect: env.GX_ENV === "production" ? ("production" as const) : ("sandbox" as const) }
  let v = await verifySignature(secret, input, now)
  // While the secret is being replaced both values are accepted, so no update is lost in between.
  const previous = (env.MENGANTAR_PARTNER_WEBHOOK_SECRET_PREVIOUS ?? "").trim()
  if (!v.ok && v.reason === "BAD_SIGNATURE" && previous) v = await verifySignature(previous, input, now)
  if (!v.ok) {
    note(`partner_${v.reason.toLowerCase()}`, "warn")
    // Nothing is stored for a refused delivery, so no inbox check would ever see it. The URL is public: only a
    // delivery that looks real (fresh timestamp, well-formed signature) alerts, once per 30 minutes.
    if ((v.reason === "BAD_SIGNATURE" || v.reason === "WRONG_ENVIRONMENT") && /^[0-9a-f]{64}$/i.test((signature ?? "").trim())) {
      const alert = sendAlert(env, { key: "partner_webhook_rejected", severity: "error", text: "Kabar status dari webhook partner ditolak: tanda tangan atau lingkungannya tidak cocok. Periksa MENGANTAR_PARTNER_WEBHOOK_SECRET; status kiriman semua gerai bisa terlambat sampai diperbaiki." }, now).catch(() => undefined)
      if (waitUntil) waitUntil(alert)
      else await alert
    }
    return empty(401)
  }
  // A test delivery names an order and a seller that do not exist: acknowledge it, act on nothing.
  if ((request.headers.get("x-webhook-test") ?? "").toLowerCase() === "true") {
    note("partner_test")
    return empty(200)
  }
  let body: { sellerId?: unknown; externalUserId?: unknown } = {}
  try {
    const parsed: unknown = JSON.parse(rawBody)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as typeof body
  } catch {
    body = {}
  }
  const sellerId = typeof body.sellerId === "string" && ID_RE.test(body.sellerId) ? body.sellerId : null
  const tenantId = typeof body.externalUserId === "string" && ID_RE.test(body.externalUserId) ? body.externalUserId : null
  // Signed by Mengantar but not ours to route: a retry would not change that, so answer 200.
  if (!sellerId || !tenantId) {
    note("partner_unroutable", "warn")
    return empty(200)
  }
  // The control plane names the gerai first, so an unknown or foreign `externalUserId` never wakes (or creates) an object.
  // A restricted gerai still gets its news: parcels already sent keep moving, and polling needs the refused key.
  const known = await env.DB.prepare("SELECT 1 FROM tenant_onboarding WHERE tenant_id = ? AND seller_id = ? AND onboarding_state IN ('connected', 'provider_restricted')").bind(tenantId, sellerId).first()
  if (!known) {
    note("partner_unknown_seller", "warn")
    return empty(200)
  }
  const r = await vaultFor(env, tenantId).ingestPartnerWebhook(tenantId, { sellerId, externalUserId: tenantId, timestamp: timestamp!, eventAt: v.eventAt, rawBody }, now)
  if (!r.ok) {
    if (r.refused === "TENANT_NOT_READY") {
      note("partner_tenant_not_ready", "warn")
      return empty(503)
    }
    note(r.refused === "UNKNOWN_SELLER" ? "partner_unknown_seller" : `partner_${r.refused.toLowerCase()}`, "warn")
    return empty(200)
  }
  if (!r.value.duplicate) {
    try {
      await env.WEBHOOK_QUEUE.send({ tenant_id: tenantId, event_key: r.value.eventKey } satisfies WebhookMessage)
    } catch {
      // Committed as `received`; the object's inbox sweep re-enqueues it.
    }
  }
  note("partner_received")
  return empty(200)
}
