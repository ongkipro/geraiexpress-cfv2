// Super Admin `Sistem & Audit` (TASK-208): audit log viewer (filtered, audited read), integration & relay health,
// admin access list, and the `Rotasi Kunci Seller` action (TOTP + reason → the TASK-205 fence primitive).
import type { Hono } from "hono"
import { register } from "../../api/registry"
import { auditStatement, ownerGuard, requireReason, type OwnerCtx } from "../../api/owner"
import { resolveKeyRotation, rotateSellerKey } from "../../do/gerai-vault/credentials/rotation"
import { quotaFor } from "../../do/partner-quota"
import { AppError, ok } from "../../http/envelope"
import { hit } from "../../auth/throttle"
import { wibStartMs } from "@gx/domain/period"
import { dispatchDue } from "../../email/mailer"
import { checkQuota } from "../../hostnames/service"
import { mediaCopySignal } from "../../cron/media-backup"
import { loadMengantarConfig } from "../../mengantar/factory"
import { DEMO_TENANT_ID } from "../../demo/constants"
import { discountCounts } from "../../pricing/rules/causes"
import { BACKUP_LAST_OK, BACKUP_MAX_AGE_MS, runChecks } from "../../telemetry/checks"
import { ALERT_DEDUP_MS, sendAlert } from "../../telemetry/alerts"
import { recentAlerts } from "./alerts"
import { auditDetail, auditNames } from "./detail"
import { emailLookup, emailSignal, emailSummary, releaseEmail } from "./email"
import { publicApiHealth } from "./public-api"
import { resolvedSignals } from "./resolved"

async function body(c: OwnerCtx): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json()
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Relay reachability without secrets: `GET {PARTNER_RELAY_URL}/healthz` with a short timeout. */
export async function relayHealth(env: Pick<Env, "PARTNER_RELAY_URL" | "PARTNER_TRANSPORT" | "GX_ENV">, fetchImpl: typeof fetch = fetch): Promise<{ transport: string; reachable: boolean | null; latencyMs: number | null }> {
  if (env.PARTNER_TRANSPORT !== "relay" || !env.PARTNER_RELAY_URL || env.GX_ENV === "local") return { transport: env.PARTNER_TRANSPORT, reachable: null, latencyMs: null }
  const t0 = Date.now()
  try {
    const r = await fetchImpl(`${env.PARTNER_RELAY_URL.replace(/\/$/, "")}/healthz`, { signal: AbortSignal.timeout(3000), redirect: "manual" })
    return { transport: "relay", reachable: r.ok, latencyMs: Date.now() - t0 }
  } catch {
    return { transport: "relay", reachable: false, latencyMs: null }
  }
}

/** `Cadangan Harian Gerai`: the marker of the nightly export; count 1 = a complete run, 0 = only the clock of the check. */
export async function backupSignal(db: D1Database, now: number): Promise<{ state: SignalState; detail: string; lastAt: number | null }> {
  const last = await db.prepare("SELECT last_sent_at, count FROM alert_state WHERE alert_key = ?").bind(BACKUP_LAST_OK).first<{ last_sent_at: number; count: number }>()
  const lastAt = last?.count ? last.last_sent_at : null
  if (last && now - last.last_sent_at > BACKUP_MAX_AGE_MS) return { state: "degraded", detail: lastAt ? "Cadangan lengkap terakhir sudah lebih dari 26 jam." : "Belum ada cadangan lengkap dalam 26 jam terakhir.", lastAt }
  if (!lastAt) return { state: "unknown", detail: "Menunggu cadangan malam ini.", lastAt }
  return { state: "healthy", detail: "Data semua gerai sudah dicadangkan.", lastAt }
}

const webhookSet = (env: Env) => (env.ALERT_WEBHOOK_URL ?? "").trim() !== ""

/** `degraded` = counters are hurt now (a fault); `attention` = work for today, listed but never a fault. */
type SignalState = "healthy" | "attention" | "degraded" | "unknown"

/**
 * Platform operational health (DEC-244): the raw counts (unchanged shape) plus nine signal cards and an icon verdict
 * for the console topbar. `problem` = a real fault; there is no `setup` tone on the platform.
 */
export async function platformHealth(env: Env, now: number) {
  const cfg = await loadMengantarConfig(env)
  const [relay, quota, onboarding, email, recovery, rotations, discounts, queues, hostQuota, financeLag, mediaCopy, mail, backup] = await Promise.all([
    relayHealth({ PARTNER_RELAY_URL: cfg.relayUrl, PARTNER_TRANSPORT: cfg.transport, GX_ENV: env.GX_ENV }),
    quotaFor(env).usage(now).catch(() => null),
    env.DB.prepare("SELECT onboarding_state, COUNT(*) AS n FROM tenant_onboarding WHERE tenant_id != ? GROUP BY onboarding_state").bind(DEMO_TENANT_ID).all<{ onboarding_state: string; n: number }>(),
    env.DB.prepare("SELECT state, COUNT(*) AS n FROM email_outbox WHERE created_at >= ? GROUP BY state").bind(now - 7 * 24 * 3600_000).all<{ state: string; n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_schema_versions WHERE state = 'recovery'").first<{ n: number }>(),
    env.DB.prepare("SELECT tenant_id, action, at FROM audit_logs WHERE action IN ('seller_key.rotate','seller_key.resolve') ORDER BY at DESC LIMIT 10").all(),
    discountCounts(env.DB),
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM shipment_index WHERE status IN ('reconciliation_needed','provider_unpaid_hold','issuing_in_flight') AND tenant_id != ? GROUP BY status").bind(DEMO_TENANT_ID).all<{ status: string; n: number }>(),
    env.DB.prepare("SELECT used, allocated, checked_at FROM custom_hostname_quota WHERE id = 1").first<{ used: number; allocated: number; checked_at: number }>(),
    env.DB.prepare("SELECT MAX(last_sent_at) AS at FROM alert_state WHERE alert_key LIKE 'finance%' AND last_sent_at >= ?").bind(now - 24 * 3600_000).first<{ at: number | null }>(),
    mediaCopySignal(env, now),
    emailSignal(env, now),
    backupSignal(env.DB, now),
  ])
  const onboardingStuck = onboarding.results.filter((o) => o.onboarding_state === "registration_pending" || o.onboarding_state === "registration_unknown").reduce((n, o) => n + o.n, 0)
  const q = Object.fromEntries(queues.results.map((r) => [r.status, r.n])) as Record<string, number>
  // A parcel waiting for the gerai's Mengantar balance is that gerai's own work, never a fault of the platform.
  const unclear = q.reconciliation_needed ?? 0
  const unpaid = q.provider_unpaid_hold ?? 0
  const stuck = unclear + unpaid
  const recoveryN = recovery?.n ?? 0
  const quotaPct = hostQuota && hostQuota.allocated > 0 ? Math.round((hostQuota.used * 100) / hostQuota.allocated) : null
  const secretMissing = cfg.partnerSecretSource === "placeholder"
  const signals: Array<{ id: string; title: string; state: SignalState; detail: string; lastAt: number | null }> = [
    {
      id: "partner",
      title: "Mengantar Partner API & Relay",
      state: relay.reachable === false || secretMissing ? "degraded" : relay.reachable === null ? (relay.transport === "relay" ? "unknown" : "healthy") : "healthy",
      detail: secretMissing
        ? "Partner Secret belum diisi. Atur di tab Integrasi Mengantar."
        : relay.reachable === false
          ? "Relay tidak terjangkau."
          : relay.reachable
            ? `Relay terjangkau (${relay.latencyMs} ms).`
            : relay.transport === "relay"
              ? "Relay belum diperiksa."
              : "Jalur langsung (tanpa relay).",
      lastAt: now,
    },
    { id: "antrean", title: "Antrean Kiriman", state: unclear > 0 ? "degraded" : unpaid > 0 ? "attention" : "healthy", detail: [unclear ? `${unclear} kiriman belum jelas hasilnya di Mengantar` : null, unpaid ? `${unpaid} kiriman menunggu saldo Mengantar. Pemilik gerai perlu isi saldo atau membatalkannya` : null, financeLag?.at ? "Sinkron keuangan sempat terlambat (24 jam)" : null].filter(Boolean).join(" · ") || "Antrean kiriman bersih.", lastAt: null },
    { id: "diskon", title: "Diskon di Mengantar", state: discounts.work > 0 ? "attention" : "healthy", detail: discounts.work ? `${discounts.work} diskon perlu ditindaklanjuti. Kiriman tetap berjalan dengan diskon yang terbaca.` : "Tidak ada diskon yang perlu ditindaklanjuti.", lastAt: null },
    { id: "onboarding", title: "Onboarding & Pemulihan Gerai", state: recoveryN > 0 || onboardingStuck > 0 ? "degraded" : "healthy", detail: [recoveryN ? `${recoveryN} gerai dalam pemulihan data` : null, onboardingStuck ? `${onboardingStuck} pendaftaran seller tertunda` : null].filter(Boolean).join(" · ") || "Tidak ada gerai tertahan.", lastAt: null },
    { id: "email", title: "Email Transaksional (7 Hari)", state: mail.state, detail: mail.detail, lastAt: mail.lastAt },
    { id: "domain", title: "Kuota Domain SaaS Cloudflare", state: quotaPct === null ? "unknown" : quotaPct >= 80 ? "degraded" : "healthy", detail: hostQuota ? `${hostQuota.used} dari ${hostQuota.allocated} hostname terpakai${quotaPct !== null ? ` (${quotaPct}%)` : ""}.` : "Kuota belum pernah diperiksa.", lastAt: hostQuota?.checked_at ?? null },
    { id: "cadangan_gerai", title: "Cadangan Harian Gerai", ...backup },
    { id: "cadangan", title: "Cadangan Media & Ekspor", ...mediaCopy },
    // Never says where alerts go, only whether a receiver is set.
    { id: "peringatan", title: "Kanal Peringatan", state: webhookSet(env) ? "healthy" : "attention", detail: webhookSet(env) ? "Terpasang. Jalankan uji kirim untuk memastikan." : "Webhook peringatan belum dipasang. Peringatan hanya tampil di konsol.", lastAt: null },
  ]
  const faults = signals.filter((x) => x.state === "degraded").length
  const attention = signals.filter((x) => x.state === "attention").length
  const unknown = signals.filter((x) => x.state === "unknown").length
  const tone = faults > 0 ? "problem" : "healthy"
  const todo = attention ? `${attention} hal perlu ditindaklanjuti` : null
  const title = faults ? [`${faults} sinyal perlu ditangani`, todo].filter(Boolean).join(" · ") : (todo ?? (unknown ? `Tidak ada gangguan · ${unknown} belum ada data` : "Semua sinyal sehat"))
  return {
    relay,
    partnerQuota: quota,
    partnerLimits: { perMinute: 60, registrationsPerDay: 1000 },
    onboarding: onboarding.results,
    email: email.results,
    tenantsInRecovery: recoveryN,
    stuckShipments: stuck,
    discountWork: discounts.work,
    emailLost: mail.lost,
    recentRotations: rotations.results,
    signals,
    overall: { tone, title, checkedAt: now },
    icon: { tone, label: faults ? `Status operasional: ${faults} sinyal perlu ditangani` : "Status operasional: Tidak ada gangguan", count: faults },
  }
}

/** What the console shows: the live signals, and the ones that recovered in the last 7 days. */
export async function healthView(env: Env, now: number) {
  const health = await platformHealth(env, now)
  return { ...health, resolved: await resolvedSignals(env, health.signals, now) }
}

const badDay = () => new AppError(422, "INVALID_PERIOD", "Tanggal tidak valid.")
/** A `YYYY-MM-DD` query value, null when absent. */
function dayParam(raw: string | undefined): string | null {
  if (!raw) return null
  const t = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(`${raw}T00:00:00Z`) : NaN
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== raw) throw badDay()
  return raw
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerSystem(app: Hono<any>): void {
  const r = (method: "GET" | "POST", path: string, auth: "owner_aal2" | "owner_recent", handler: (c: OwnerCtx) => Promise<Response>) =>
    register(app, { context: "owner", method, path, auth, projection: "role" }, ownerGuard, (c) => handler(c as OwnerCtx))

  r("GET", "/sistem/kesehatan", "owner_aal2", async (c) => ok(await healthView(c.env, Date.now())))
  // `Periksa Ulang Semua Sinyal` (DEC-244): run the operator checks now — relay probe, the 5-minute alert checks,
  // due transactional email retries and the Cloudflare hostname quota — then answer the fresh view. Rate-limited.
  r("POST", "/sistem/kesehatan/periksa", "owner_aal2", async (c) => {
    const now = Date.now()
    const lim = await hit(c.env.DB, `owner-health-recheck:${c.get("session").user.id}`, 6, 60_000, now)
    if (!lim.allowed) throw new AppError(429, "RECHECK_RATE_LIMITED", "Tunggu sebentar sebelum memeriksa ulang.")
    await Promise.allSettled([runChecks(c.env, now), dispatchDue(c.env, now), checkQuota(c.env, now)])
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "platform.health_recheck", targetType: "platform", reason: "Periksa ulang sinyal sistem", now }).run()
    return ok(await healthView(c.env, Date.now()))
  })

  // `Peringatan 7 hari`: every alert of the week by kind, with the gerai or domain a scoped key names.
  r("GET", "/sistem/peringatan", "owner_aal2", async (c) => ok({ items: await recentAlerts(c.env.DB, Date.now()) }))
  // `Kirim Uji Peringatan`: one real message through the alert channel, at most one per 30 minutes (`alert_state`).
  r("POST", "/sistem/peringatan/uji", "owner_recent", async (c) => {
    const reason = requireReason((await body(c)).reason)
    const now = Date.now()
    const actorId = c.get("session").user.id
    // A failed delivery may be tried again at once; this bounds how often.
    if (!(await hit(c.env.DB, `owner-alert-test:${actorId}`, 6, 60_000, now)).allowed) throw new AppError(429, "RATE_LIMITED", "Tunggu sebentar sebelum mencoba lagi.")
    const outcome = webhookSet(c.env)
      ? await sendAlert(c.env, { key: "drill.konsol", severity: "warn", text: "[UJI] Uji kirim peringatan dari konsol Super Admin. Bukan kejadian nyata." }, now)
      : "not_configured"
    await auditStatement(c.env, { actorId, action: "platform.alert_test", targetType: "platform", reason, metadata: { outcome }, now }).run()
    return ok({ outcome, waitMinutes: ALERT_DEDUP_MS / 60_000 })
  })
  r("GET", "/sistem/api-mengantar", "owner_aal2", async (c) => ok(await publicApiHealth(c.env.DB, Date.now())))
  r("GET", "/sistem/email", "owner_aal2", async (c) => ok(await emailSummary(c.env.DB, Date.now())))
  r("POST", "/sistem/email/cari", "owner_recent", async (c) => ok(await emailLookup(c, await body(c))))
  r("POST", "/sistem/email/buka-blokir", "owner_recent", async (c) => ok(await releaseEmail(c, await body(c))))

  // Audit log viewer: filters, newest first; the read itself is audited (needs recent TOTP).
  r("GET", "/sistem/audit", "owner_recent", async (c) => {
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50))
    const before = Number(c.req.query("before")) || Date.now() + 1
    const beforeId = (c.req.query("before_id") ?? "").trim()
    const action = (c.req.query("action") ?? "").trim()
    const tenant = (c.req.query("tenant") ?? "").trim()
    const [dari, sampai] = [dayParam(c.req.query("dari")), dayParam(c.req.query("sampai"))]
    if (dari && sampai && dari > sampai) throw badDay()
    // Cursor (at, id): rows written in the same millisecond are neither skipped nor repeated between pages.
    const where = [beforeId ? "a.at <= ?1 AND (a.at < ?1 OR a.id < ?2)" : "a.at < ?1"]
    const binds: unknown[] = beforeId ? [before, beforeId] : [before]
    if (action) {
      // Escape LIKE wildcards (never strip them: almost every action name has an underscore).
      where.push(`a.action LIKE ?${binds.length + 1} ESCAPE '\\'`)
      binds.push(`${action.replace(/[\\%_]/g, "\\$&")}%`)
    }
    if (tenant) {
      where.push(`(t.slug = ?${binds.length + 1} OR a.tenant_id = ?${binds.length + 1})`)
      binds.push(tenant)
    }
    // WIB days, both ends included.
    if (dari) {
      where.push(`a.at >= ?${binds.length + 1}`)
      binds.push(wibStartMs(dari))
    }
    if (sampai) {
      where.push(`a.at < ?${binds.length + 1}`)
      binds.push(wibStartMs(sampai) + 86_400_000)
    }
    binds.push(limit + 1)
    const read = c.env.DB.prepare(
      `SELECT a.id, a.at, a.actor_type, u.name AS actor_name, a.tenant_id, t.slug AS tenant_slug, a.action, a.target_type, a.target_id, a.reason, a.metadata_json
       FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id LEFT JOIN tenants t ON t.id = a.tenant_id
       WHERE ${where.join(" AND ")} ORDER BY a.at DESC, a.id DESC LIMIT ?${binds.length}`,
    )
      .bind(...binds)
      .all<{ action: string; target_id: string | null; metadata_json: string | null } & Record<string, unknown>>()
    const [rows, names] = await Promise.all([read, auditNames(c.env.DB)])
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "audit.read", reason: "lihat log audit", metadata: { action: action || null, tenant: tenant || null, dari, sampai }, now: Date.now() }).run()
    return ok({ items: rows.results.slice(0, limit).map(({ metadata_json, ...x }) => ({ ...x, detail: auditDetail(x.action, x.target_id, metadata_json, names) })), hasMore: rows.results.length > limit })
  })

  r("GET", "/sistem/admin", "owner_aal2", async (c) => {
    const rows = await c.env.DB.prepare(
      "SELECT s.user_id, u.name, u.email, s.totp_state, s.status, s.risk_review, s.enrolled_at FROM super_admins s JOIN users u ON u.id = s.user_id ORDER BY s.created_at",
    ).all()
    return ok({ items: rows.results, me: c.get("session").user.id })
  })

  r("POST", "/sistem/admin/:userId/risk-review", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const target = c.req.param("userId") ?? ""
    const actor = c.get("session").user.id
    if (target === actor) throw new AppError(409, "SELF_FORBIDDEN", "Tidak dapat mengubah akses Anda sendiri.")
    const enabled = b.enabled === true ? 1 : b.enabled === false ? 0 : null
    if (enabled === null) throw new AppError(422, "INVALID_INPUT", "Pilihan izin tidak valid.")
    const now = Date.now()
    const res = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE super_admins SET risk_review = ?, updated_at = ? WHERE user_id = ?").bind(enabled, now, target),
      auditStatement(c.env, { actorId: actor, action: enabled ? "admin.risk_review_grant" : "admin.risk_review_revoke", targetType: "super_admin", targetId: target, reason, now, onlyIfChanged: true }),
    ])
    if ((res[0]?.meta.changes ?? 0) !== 1) throw new AppError(404, "ADMIN_NOT_FOUND", "Super Admin tidak ditemukan.")
    return ok({ userId: target, riskReview: enabled === 1 })
  })

  // `Rotasi Kunci Seller` (spec 10 §4.4): recent TOTP + reason; uses the TASK-205 fence (never a raw regenerate).
  r("POST", "/sistem/rotasi-kunci/:slug", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const t = await c.env.DB.prepare("SELECT id FROM tenants WHERE slug = ? AND status IN ('active','suspended')").bind(c.req.param("slug")).first<{ id: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const actor = c.get("session").user.id
    const now = Date.now()
    const audit = (metadata: unknown) => auditStatement(c.env, { actorId: actor, action: b.mode === "resolve" ? "seller_key.resolve" : "seller_key.rotate", targetType: "tenant", targetId: t.id, tenantId: t.id, reason, metadata, now }).run()
    // An attempt that throws is recorded too: a refusal with its code; anything else may have reached Mengantar, so its
    // outcome is unknown. Only codes are stored, never the error text (it could name an upstream URL).
    const out = await (b.mode === "resolve" ? resolveKeyRotation(c.env, t.id, now) : rotateSellerKey(c.env, { tenantId: t.id, actorId: actor, reason, now })).catch(async (err: unknown) => {
      await audit(err instanceof AppError ? { state: "failed", code: err.code } : { state: "unknown", code: "EXCEPTION" })
      throw err
    })
    await audit(out)
    return ok(out)
  })
}
