// Super Admin `Gerai` menu (TASK-203, spec 06 §4, visual 07 §3.3). Reads need aal2; every mutation needs a recent
// TOTP + reason and is audited. No route here acts on a gerai's shipments (non-impersonation, DEC-209).
import type { Hono } from "hono"
import { register } from "../../api/registry"
import { auditStatement, ownerGuard, requireReason, type OwnerCtx } from "../../api/owner"
import { vaultFor } from "../../do/gerai-vault/stub"
import { openRestore } from "../../do/gerai-vault/restore/state"
import { hostCache, platformHostOf } from "../../host/lookup"
import { checkQuota, domainRows, pollHosts, purgeDomain, refreshHost } from "../../hostnames/service"
import { hit } from "../../auth/throttle"
import { runDiscountVerifier } from "../../pricing/rules"
import { causeOf } from "../../pricing/rules/causes"
import { isDemoTenantId } from "../../demo/constants"
import { DIRECTORY_FROM, DIRECTORY_PARAMS, directoryCounts, pageOf, directoryDays, directoryWhere, isDirectoryStatus, NEW_GERAI_MS, VOLUME_ORDER, volumes } from "./directory"
import type { FinanceMessage } from "../../cron/finance"

const probeFetch = (url: string) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "user-agent": "GeraiExpress-Probe/1.0" } })
import { CfError } from "../../hostnames/cloudflare"
import { AppError, ok } from "../../http/envelope"
import { askedPeriod } from "../../api/app/dashboard"
import { previousOf, resolvePreset } from "@gx/domain/period"
import { hostOrigin } from "../../http/request"
import { approveApplication, reconcileRegistration, rejectApplication, retryOnboarding, attemptBusy, type OutletInput } from "../../onboarding/service"
import { syncSellerKey } from "../../do/gerai-vault/credentials/rotation"
import { dispatchDue } from "../../email/mailer"

/** The `submitted_at` of the application the Super Admin had on screen: a decision applies to that version only. */
function reviewedVersion(v: unknown): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v)) throw new AppError(409, "APPLICATION_CHANGED", "Muat ulang halaman pengajuan lalu putuskan lagi.")
  return v
}

async function body(c: OwnerCtx): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json()
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** `0812-xxxx-7890`; at least four digits stay hidden, so a shorter number shows only its last four, or nothing. */
export const maskPhone = (raw: unknown): string => {
  const p = typeof raw === "string" ? raw.replace(/[\s-]/g, "") : ""
  return p.length >= 8 ? `${p.length >= 12 ? p.slice(0, 4) : "xxxx"}-xxxx-${p.slice(-4)}` : p ? "xxxx" : ""
}

const RETURN_RATE_DAYS = 30
export type ReturnRate = { days: number; delivered: number; returned: number; rts_bps: number | null }

/**
 * Return rate per gerai (spec 06 §4): of the shipments whose outcome (delivered, or on the way back / returned) was
 * last reported in the past 30 days, the share that came back. `rts_bps` is null when nothing finished. The statuses
 * are those of the courier return rate on the Gerai Dashboard. One read over the listed gerai only (one page).
 */
async function returnRates(env: Env, tenantIds: string[], now: number): Promise<(tenantId: string) => ReturnRate> {
  const rows = await env.DB.prepare(
    `SELECT tenant_id, SUM(status = 'delivered') AS delivered, SUM(status != 'delivered') AS returned FROM shipment_index
     WHERE tenant_id IN (SELECT value FROM json_each(?1)) AND updated_at >= ?2
       AND status IN ('delivered','rts_in_transit','provider_returned','rts_at_gerai','rts_returned_to_sender') GROUP BY tenant_id`,
  )
    .bind(JSON.stringify(tenantIds), now - RETURN_RATE_DAYS * 86_400_000)
    .all<{ tenant_id: string; delivered: number; returned: number }>()
  const by = new Map(rows.results.map((x) => [x.tenant_id, x]))
  return (id) => {
    const { delivered = 0, returned = 0 } = by.get(id) ?? {}
    const finished = delivered + returned
    return { days: RETURN_RATE_DAYS, delivered, returned, rts_bps: finished > 0 ? Math.floor((returned * 10_000) / finished) : null }
  }
}

const isNew = (approvedAt: number | null, now: number) => approvedAt !== null && approvedAt > now - NEW_GERAI_MS

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerGeraiAdmin(app: Hono<any>): void {
  const r = (method: "GET" | "POST", path: string, auth: "owner_aal2" | "owner_recent", handler: (c: OwnerCtx) => Promise<Response>) =>
    register(app, { context: "owner", method, path, auth, projection: "role" }, ownerGuard, (c) => handler(c as OwnerCtx))

  r("GET", "/gerai/summary", "owner_aal2", async (c) => {
    const [pending, statuses] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_applications WHERE state = 'submitted'").first<{ n: number }>(),
      directoryCounts(c.env.DB, Date.now()),
    ])
    // `statuses`: how many gerai each Direktori filter lists.
    return ok({ pending: pending?.n ?? 0, active: statuses.aktif, suspended: statuses.dibekukan, onboarding: statuses.tertunda, statuses })
  })

  r("GET", "/gerai/applications", "owner_aal2", async (c) => {
    const asked = c.req.query("state")
    const state = asked === "all" ? null : asked === "rejected" ? "rejected" : "submitted"
    const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_applications WHERE ?1 IS NULL OR state = ?1").bind(state).first<{ n: number }>()
    const p = pageOf(c.req.query("page"), count?.n ?? 0)
    const rows = await c.env.DB.prepare(
      `SELECT a.id, a.state, a.business_name, a.submitted_at, a.decided_at, a.decision_reason, t.slug, json_extract(a.outlet_json, '$.areaLabel') AS area
       FROM tenant_applications a JOIN tenants t ON t.id = a.tenant_id WHERE ?1 IS NULL OR a.state = ?1 ORDER BY ${state === "submitted" ? "a.submitted_at" : "COALESCE(a.decided_at, a.submitted_at)"} DESC, a.id LIMIT ?2 OFFSET ?3`,
    )
      .bind(state, p.pageSize, p.offset)
      .all()
    return ok({ items: rows.results, page: p.page, pageSize: p.pageSize, total: p.total, totalPages: p.totalPages })
  })

  r("GET", "/gerai/applications/:id", "owner_aal2", async (c) => {
    const a = await c.env.DB.prepare(
      `SELECT a.id, a.state, a.business_name, a.contact_whatsapp, a.seller_email, a.outlet_json, a.consent_mengantar_at, a.submitted_at, a.decided_at,
              a.decision_reason, t.id AS tenant_id, t.slug, u.name AS applicant_name, u.email AS applicant_email
       FROM tenant_applications a JOIN tenants t ON t.id = a.tenant_id JOIN users u ON u.id = a.applicant_user_id WHERE a.id = ?`,
    )
      .bind(c.req.param("id"))
      .first<Record<string, unknown> & { outlet_json: string; slug: string }>()
    if (!a) throw new AppError(404, "APPLICATION_NOT_FOUND", "Pengajuan tidak ditemukan.")
    const hostTaken = await c.env.DB.prepare("SELECT tenant_id FROM tenant_hostnames WHERE hostname = ?").bind(platformHostOf(c.env, a.slug)).first<{ tenant_id: string }>()
    // The answer carries the applicant's phone, emails and pickup address (AGENTS §3.4: PII reads are audited).
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "application.read", targetType: "tenant_application", targetId: String(a.id), tenantId: String(a.tenant_id), reason: "lihat detail pengajuan", now: Date.now() }).run()
    const { outlet_json, ...rest } = a
    const outlet = JSON.parse(outlet_json) as OutletInput
    // The page shows no full number: `Tampilkan Kontak` on Detail Gerai is the audited way to one.
    return ok({ ...rest, contact_whatsapp: maskPhone(rest.contact_whatsapp), outlet: { ...outlet, picPhone: maskPhone(outlet.picPhone) }, slugReady: !hostTaken || hostTaken.tenant_id === a.tenant_id, partnerTransport: c.env.PARTNER_TRANSPORT })
  })

  r("POST", "/gerai/applications/:id/approve", "owner_recent", async (c) => {
    const b = await body(c)
    const res = await approveApplication(c.env, { applicationId: c.req.param("id") ?? "", version: reviewedVersion(b.submittedAt), actorId: c.get("session").user.id, reason: requireReason(b.reason), origin: hostOrigin(c.req.raw), now: Date.now() })
    c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok(res)
  })

  r("POST", "/gerai/applications/:id/reject", "owner_recent", async (c) => {
    const b = await body(c)
    const res = await rejectApplication(c.env, { applicationId: c.req.param("id") ?? "", version: reviewedVersion(b.submittedAt), actorId: c.get("session").user.id, reason: requireReason(b.reason), origin: hostOrigin(c.req.raw), now: Date.now() })
    c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok(res)
  })

  r("GET", "/gerai", "owner_aal2", async (c) => {
    const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 60)
    const status = c.req.query("status")
    const now = Date.now()
    // Filter and order run in SQL, before the page is cut.
    const where = `${DIRECTORY_PARAMS} IS NOT NULL AND ${directoryWhere(isDirectoryStatus(status) ? status : null)}
         AND (?7 = '' OR t.slug LIKE '%' || ?7 || '%' OR lower(t.name) LIKE '%' || ?7 || '%')`
    const count = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${DIRECTORY_FROM} WHERE ${where}`).bind(...directoryDays(now), q).first<{ n: number }>()
    const p = pageOf(c.req.query("page"), count?.n ?? 0)
    const rows = await c.env.DB.prepare(
      `SELECT t.id, t.slug, t.name, t.status, t.masking_enabled, t.masking_daily_quota, t.approved_at, o.onboarding_state, o.last_error_code,
              o.seller_kyc_status, o.seller_active, o.seller_checked_at
       FROM ${DIRECTORY_FROM}
       WHERE ${where}
       ORDER BY ${c.req.query("sort") === "volume" ? VOLUME_ORDER : "t.approved_at DESC"}, t.id LIMIT ?8 OFFSET ?9`,
    )
      .bind(...directoryDays(now), q, p.pageSize, p.offset)
      .all<{ id: string; approved_at: number | null } & Record<string, unknown>>()
    const ids = rows.results.map((x) => x.id)
    const [rate, volume] = await Promise.all([returnRates(c.env, ids, now), volumes(c.env.DB, ids, now)])
    return ok({ items: rows.results.map((x) => ({ ...x, returns: rate(x.id), ...volume(x.id), baru: isNew(x.approved_at, now), ...(isDemoTenantId(x.id) ? { demo: true } : {}) })), page: p.page, pageSize: p.pageSize, total: p.total, totalPages: p.totalPages })
  })

  r("GET", "/gerai/:slug", "owner_aal2", async (c) => {
    const t = await c.env.DB.prepare(
      `SELECT t.id, t.slug, t.name, t.status, t.masking_enabled, t.masking_daily_quota, t.custom_domain_enabled, t.api_enabled, t.routing_version, t.approved_at, o.onboarding_state, o.seller_id, o.last_error_code,
              o.seller_kyc_status, o.seller_email_verified, o.seller_phone_verified, o.seller_active, o.seller_checked_at
       FROM tenants t LEFT JOIN tenant_onboarding o ON o.tenant_id = t.id WHERE t.slug = ?`,
    )
      .bind(c.req.param("slug"))
      .first<{ id: string; approved_at: number | null; onboarding_state: string | null } & Record<string, unknown>>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const now = Date.now()
    const vault = vaultFor(c.env, t.id)
    const [conn, readiness, volume, hosts, rate, discRows] = await Promise.all([
      vault.connectionView(t.id),
      vault.shippingReadiness(t.id),
      volumes(c.env.DB, [t.id], now),
      c.env.DB.prepare("SELECT hostname, kind, state FROM tenant_hostnames WHERE tenant_id = ?").bind(t.id).all(),
      returnRates(c.env, [t.id], now),
      c.env.DB.prepare(
        `SELECT r.service_code, r.courier_code, c.display_name, c.courier_name, r.service_class, r.assigned_bps, r.observed_bps, r.is_offered, r.verification_state, r.observed_at, p.extra_promo_bps
         FROM tenant_discount_rules r JOIN courier_service_catalog c ON c.service_code = r.service_code AND c.is_active = 1
         LEFT JOIN partner_discount_schedule p ON p.courier_code = r.courier_code AND r.service_class = 'regular'
         WHERE r.tenant_id = ? ORDER BY c.sort_order`,
      )
        .bind(t.id)
        .all<{ service_code: string; courier_code: string; extra_promo_bps: number | null; display_name: string; courier_name: string; service_class: string; assigned_bps: number; observed_bps: number | null; is_offered: number | null; verification_state: "belum_diterapkan" | "sesuai" | "selisih"; observed_at: number | null }>(),
    ])
    const items = discRows.results.map((r) => ({ ...r, cause: causeOf({ ...r, onboarding_state: t.onboarding_state }) }))
    const discounts = {
      summary: {
        total: items.length,
        sesuai: items.filter((r) => r.verification_state === "sesuai").length,
        belum: items.filter((r) => r.verification_state === "belum_diterapkan").length,
        selisih: items.filter((r) => r.verification_state === "selisih").length,
      },
      items,
    }
    // `connectionUnavailable`: the vault could not be read just now, which is not the same as "never connected".
    return ok({ ...t, connection: conn.ok ? conn.value : null, connectionUnavailable: !conn.ok, hostnames: hosts.results, discounts, returns: rate(t.id), ...volume(t.id), baru: isNew(t.approved_at, now), readiness: readiness.ok ? readiness.value : null, ...(isDemoTenantId(t.id) ? { demo: true } : {}) })
  })

  // `Kesiapan kirim` › Alamat retur: the one readiness fact Mengantar has to be asked for, so the page reads it on its own
  // after it has loaded. Audited like every cross-tenant read; the answer is where returns go, never the address.
  r("GET", "/gerai/:slug/alamat-retur", "owner_aal2", async (c) => {
    const t = await c.env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const now = Date.now()
    const lim = await hit(c.env.DB, `owner-return-address:${t.id}`, 10, 60_000, now)
    if (!lim.allowed) throw new AppError(429, "RECHECK_RATE_LIMITED", "Tunggu sebentar sebelum membaca alamat retur lagi.")
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "tenant.return_address.read", targetType: "tenant", targetId: t.id, tenantId: t.id, reason: "lihat tujuan retur gerai", now }).run()
    // The demo gerai has no Mengantar account to ask.
    const x = isDemoTenantId(t.id) ? null : await vaultFor(c.env, t.id).returnsElsewhere(t.id)
    return ok({ returns: !x?.ok || x.value === null ? null : x.value ? "terpisah" : "gerai" })
  })

  // Tiket on Detail Gerai (DEC-275, spec 04 §4.6): the gerai's ticket mirror counts and sync state only — no messages,
  // no amounts, no upstream call; the cross-tenant read is audited.
  r("GET", "/gerai/:slug/tickets", "owner_aal2", async (c) => {
    const t = await c.env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const counts = await vaultFor(c.env, t.id).ticketCounts(t.id)
    if (!counts.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "tenant.ticket_counts.read", targetType: "tenant", targetId: t.id, tenantId: t.id, reason: "lihat jumlah tiket gerai", now: Date.now() }).run()
    return ok(counts.value)
  })

  // `Dashboard Gerai` (DEC-382): the figures of the gerai's own Beranda, read only and audited. The names of its customers
  // stay with the gerai. No route here or behind it acts for the gerai (DEC-209).
  r("GET", "/gerai/:slug/dashboard", "owner_aal2", async (c) => {
    const t = await c.env.DB.prepare("SELECT id, name, slug FROM tenants WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string; name: string; slug: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const now = Date.now()
    const period = askedPeriod((k) => c.req.query(k), now)
    const actorId = c.get("session").user.id
    const x = await vaultFor(c.env, t.id).dashboard(t.id, { role: "gerai_admin", userId: actorId, period, previous: previousOf(period), today: resolvePreset("today", now) })
    if (!x.ok || x.value.kind !== "owner") throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    await auditStatement(c.env, { actorId, action: "tenant.dashboard.read", targetType: "tenant", targetId: t.id, tenantId: t.id, reason: "lihat dashboard gerai", now }).run()
    const { topSenders: _names, recent, ...figures } = x.value.data
    return ok({ name: t.name, slug: t.slug, period, readAt: now, data: { ...figures, recent: recent.map(({ recipient: _name, ...row }) => row) } })
  })

  // `Pemilik gerai` › `Tampilkan Kontak`: the current sign-in email and the number given at registration. PII, so a recent
  // TOTP is needed and the read is recorded before anything is answered.
  r("GET", "/gerai/:slug/kontak", "owner_recent", async (c) => {
    const t = await c.env.DB.prepare("SELECT t.id, t.contact_whatsapp, t.approved_at, u.name, u.email FROM tenants t LEFT JOIN users u ON u.id = t.owner_user_id WHERE t.slug = ?")
      .bind(c.req.param("slug"))
      .first<{ id: string; contact_whatsapp: string | null; approved_at: number | null; name: string | null; email: string | null }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const now = Date.now()
    const actorId = c.get("session").user.id
    const lim = await hit(c.env.DB, `owner-contact-read:${actorId}`, 20, 60_000, now)
    if (!lim.allowed) throw new AppError(429, "RATE_LIMITED", "Terlalu banyak kontak dibuka. Coba lagi sebentar lagi.")
    await auditStatement(c.env, { actorId, action: "tenant.contact_read", targetType: "tenant", targetId: t.id, tenantId: t.id, reason: "lihat kontak pemilik gerai", now }).run()
    return ok({ owner: t.email === null ? null : { name: t.name, email: t.email, whatsapp: t.contact_whatsapp || null, approvedAt: t.approved_at } })
  })

  // Suspend / unsuspend: bumps routing_version; the mini-site answers 403 within the 30 s isolate cache window.
  r("POST", "/gerai/:slug/status", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const target = b.status === "suspended" ? "suspended" : b.status === "active" ? "active" : null
    if (!target) throw new AppError(422, "INVALID_STATUS", "Status harus aktif atau dibekukan.")
    const t = await c.env.DB.prepare("SELECT id, status FROM tenants WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string; status: string }>()
    if (!t || (t.status !== "active" && t.status !== "suspended")) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    // Activating it here would open a gerai whose data is half restored; the restore's own release sets the status back.
    if (await openRestore(c.env.DB, t.id)) throw new AppError(409, "RESTORE_OPEN", "Data gerai ini sedang dipulihkan. Statusnya baru bisa diubah setelah pemulihan selesai.")
    const now = Date.now()
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE tenants SET status = ?1, routing_version = routing_version + 1, updated_at = ?2 WHERE id = ?3").bind(target, now, t.id),
      auditStatement(c.env, { actorId: c.get("session").user.id, action: target === "suspended" ? "tenant.suspend" : "tenant.unsuspend", targetType: "tenant", targetId: t.id, tenantId: t.id, reason, now }),
    ])
    hostCache.clear()
    return ok({ status: target })
  })

  // Masking kill-switch and daily quota (DEC-206, DEC-231): TOTP + reason. `null` quota = no cap.
  r("POST", "/gerai/:slug/masking", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const enabled = b.enabled === true ? 1 : b.enabled === false ? 0 : null
    const quota = b.dailyQuota === null ? null : Number(b.dailyQuota)
    if (enabled === null) throw new AppError(422, "INVALID_FIELD", "Pilih aktif atau nonaktif.")
    if (quota !== null && (!Number.isSafeInteger(quota) || quota < 0 || quota > 10_000)) throw new AppError(422, "INVALID_QUOTA", "Kuota harian 0–10.000 atau kosong (tanpa batas).", { dailyQuota: "0–10.000" })
    const t = await c.env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const now = Date.now()
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE tenants SET masking_enabled = ?1, masking_daily_quota = ?2, updated_at = ?3 WHERE id = ?4").bind(enabled, quota, now, t.id),
      auditStatement(c.env, { actorId: c.get("session").user.id, action: "tenant.masking", targetType: "tenant", targetId: t.id, tenantId: t.id, reason, metadata: { enabled, quota }, now }),
    ])
    return ok({ maskingEnabled: enabled === 1, dailyQuota: quota })
  })

  // Pro custom-domain entitlement (spec 11 §5 step 1): TOTP + reason. Turning it off never deletes an existing domain;
  // `Hapus` below does (stops billing).
  r("POST", "/gerai/:slug/custom-domain", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const enabled = b.enabled === true ? 1 : b.enabled === false ? 0 : null
    if (enabled === null) throw new AppError(422, "INVALID_FIELD", "Pilih aktif atau nonaktif.")
    const t = await c.env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const now = Date.now()
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE tenants SET custom_domain_enabled = ?1, updated_at = ?2 WHERE id = ?3").bind(enabled, now, t.id),
      auditStatement(c.env, { actorId: c.get("session").user.id, action: "tenant.custom_domain", targetType: "tenant", targetId: t.id, tenantId: t.id, reason, metadata: { enabled }, now }),
    ])
    return ok({ customDomainEnabled: enabled === 1 })
  })

  // REST API and MCP of the gerai (DEC-392): off until turned on here; TOTP + reason. Turning it off keeps the keys, which
  // open nothing until it is on again.
  r("POST", "/gerai/:slug/api", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const enabled = b.enabled === true ? 1 : b.enabled === false ? 0 : null
    if (enabled === null) throw new AppError(422, "INVALID_FIELD", "Pilih aktif atau nonaktif.")
    const t = await c.env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const now = Date.now()
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE tenants SET api_enabled = ?1, updated_at = ?2 WHERE id = ?3").bind(enabled, now, t.id),
      auditStatement(c.env, { actorId: c.get("session").user.id, action: "tenant.api", targetType: "tenant", targetId: t.id, tenantId: t.id, reason, metadata: { enabled }, now }),
    ])
    return ok({ apiEnabled: enabled === 1 })
  })

  // `Gerai › Domain Mitra` (spec 11 §7): every custom hostname with state, Cloudflare status and last probe.
  r("GET", "/domains", "owner_aal2", async (c) => {
    const [rows, quota] = await Promise.all([
      c.env.DB.prepare(
        `SELECT h.hostname, h.role, h.state, h.cf_status, h.cf_ssl_status, h.dns_branch, h.created_at, h.last_checked_at, h.probe_ok_at, h.probe_failures, t.slug, t.name
         FROM tenant_hostnames h JOIN tenants t ON t.id = h.tenant_id WHERE h.kind = 'custom' AND h.state != 'purged' ORDER BY h.state, h.created_at DESC LIMIT 500`,
      ).all(),
      c.env.DB.prepare("SELECT used, allocated, hard_cap, checked_at FROM custom_hostname_quota WHERE id = 1").first(),
    ])
    return ok({ items: rows.results, quota })
  })
  r("POST", "/domains/:hostname/delete", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const host = c.req.param("hostname") ?? ""
    const row = await c.env.DB.prepare("SELECT tenant_id FROM tenant_hostnames WHERE hostname = ? AND kind = 'custom' AND state != 'purged'").bind(host).first<{ tenant_id: string }>()
    if (!row) throw new AppError(404, "DOMAIN_NOT_FOUND", "Domain tidak ditemukan.")
    const now = Date.now()
    const audit = (metadata: { state: "deleted" } | { state: "failed"; code: string }) =>
      auditStatement(c.env, { actorId: c.get("session").user.id, action: "hostname.delete", targetType: "hostname", targetId: host, tenantId: row.tenant_id, reason, metadata, now }).run()
    try {
      // Root + www are one domain: deleting one deletes both (no orphan the gerai cannot manage).
      await purgeDomain(c.env, row.tenant_id, now)
    } catch (e) {
      // An attempt that failed half-way may have removed one of the two names: it is recorded too (a code, never the error text).
      await audit({ state: "failed", code: e instanceof CfError ? "CF_UNAVAILABLE" : "EXCEPTION" })
      if (e instanceof CfError) throw new AppError(503, "CF_UNAVAILABLE", "Cloudflare belum bisa dihubungi. Coba lagi nanti.")
      throw e
    }
    await audit({ state: "deleted" })
    return ok({ deleted: true })
  })

  // `Periksa Status Domain` (DEC-244): refresh one hostname, or every pending/failing one plus the Cloudflare quota.
  r("POST", "/domains/periksa", "owner_aal2", async (c) => {
    const now = Date.now()
    const lim = await hit(c.env.DB, `owner-domain-recheck:${c.get("session").user.id}`, 4, 60_000, now)
    if (!lim.allowed) throw new AppError(429, "RECHECK_RATE_LIMITED", "Tunggu sebentar sebelum memeriksa domain lagi.")
    const b = await body(c)
    const host = typeof b.hostname === "string" && b.hostname ? b.hostname.toLowerCase() : null
    let checked: number
    try {
      if (host) {
        if (!(await refreshHost(c.env, host, now, { probeFetch }))) throw new AppError(404, "DOMAIN_NOT_FOUND", "Domain tidak ditemukan.")
        checked = 1
      } else {
        checked = await pollHosts(c.env, now, probeFetch)
        await checkQuota(c.env, now).catch(() => null)
      }
    } catch (e) {
      if (e instanceof CfError) throw new AppError(503, "CF_UNAVAILABLE", "Cloudflare belum bisa dihubungi. Coba lagi nanti.")
      throw e
    }
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "hostname.recheck", targetType: host ? "hostname" : "platform", targetId: host ?? undefined, reason: "Periksa status domain", metadata: { checked }, now }).run()
    return ok({ checked, checkedAt: now })
  })

  // `Sinkron & Periksa Ulang` per gerai (DEC-244): onboarding read-back when unknown, finance sync and discount
  // verification when connected, custom-domain refresh. Operational reads only — never touches shipments (DEC-209).
  r("POST", "/gerai/:slug/sinkron", "owner_aal2", async (c) => {
    const now = Date.now()
    const t = await c.env.DB.prepare("SELECT t.id, t.status, COALESCE(o.onboarding_state, 'not_connected') AS onboarding_state FROM tenants t LEFT JOIN tenant_onboarding o ON o.tenant_id = t.id WHERE t.slug = ?")
      .bind(c.req.param("slug"))
      .first<{ id: string; status: string; onboarding_state: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const lim = await hit(c.env.DB, `owner-gerai-sync:${t.id}`, 6, 60_000, now)
    if (!lim.allowed) throw new AppError(429, "RECHECK_RATE_LIMITED", "Tunggu sebentar sebelum sinkron ulang gerai ini.")
    let onboardingState = t.onboarding_state
    let reconciledNow = false
    if (onboardingState === "registration_unknown") {
      onboardingState = (await reconcileRegistration(c.env, t.id, now)).state
      reconciledNow = onboardingState === "connected"
    }
    // Finance: queue this gerai's regular cron sync (the system runs it in the tenant object) instead of calling the
    // vault from Super Admin code — a sync may end by paying held batches, which a platform admin must never trigger
    // directly (DEC-209, non-impersonation scan).
    let financeSync: "queued" | "skipped" = "skipped"
    // A suspended gerai gets no finance sync from here either, as in the cron fan-out (`cron/finance`).
    if (t.status === "active" && (onboardingState === "connected" || onboardingState === "byok_connected")) {
      await c.env.FINANCE_SYNC_QUEUE.send({ tenant_id: t.id, trigger: "cron" } satisfies FinanceMessage)
      financeSync = "queued"
      if (!reconciledNow) {
        await c.env.DB.prepare("UPDATE tenant_discount_rules SET next_check_at = ? WHERE tenant_id = ?").bind(now, t.id).run()
        await runDiscountVerifier(c.env, now, 1, t.id).catch(() => null)
      }
    }
    let domainsChecked = 0
    try {
      for (const d of await domainRows(c.env, t.id)) if (await refreshHost(c.env, d.hostname, now, { probeFetch })) domainsChecked++
    } catch (e) {
      if (!(e instanceof CfError)) throw e
    }
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "tenant.sync_recheck", targetType: "tenant", targetId: t.id, tenantId: t.id, reason: "Sinkron & periksa ulang gerai", metadata: { onboardingState, financeSync, domainsChecked }, now }).run()
    return ok({ syncedAt: now, onboardingState, financeSync, domainsChecked })
  })

  // Retry provisioning / resolve registration_unknown by read-back (never a blind re-register).
  r("POST", "/gerai/:slug/onboarding/retry", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const t = await c.env.DB.prepare("SELECT t.id FROM tenants t JOIN tenant_applications a ON a.tenant_id = t.id WHERE t.slug = ? AND a.state = 'approved'").bind(c.req.param("slug")).first<{ id: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const now = Date.now()
    const audit = () => auditStatement(c.env, { actorId: c.get("session").user.id, action: "tenant.onboarding_retry", targetType: "tenant", targetId: t.id, tenantId: t.id, reason, now }).run()
    // An attempt that failed half-way may have reached Mengantar: it is recorded too.
    const res = await retryOnboarding(c.env, t.id, now).catch(async (err: unknown) => {
      await audit()
      throw err
    })
    // Nothing ran: say so instead of recording a retry that did not happen.
    if (attemptBusy(res)) throw new AppError(409, "ONBOARDING_BUSY", "Percobaan lain sedang berjalan untuk gerai ini. Tunggu beberapa menit lalu muat ulang.")
    if (!res) throw new AppError(409, "NOTHING_TO_RETRY", "Tidak ada proses pendaftaran yang perlu diulang.")
    await audit()
    return ok(res)
  })

  // Read-back current seller API key (`POST /sellers/api-key`, never regenerates): use when the seller rotated the key in
  // Mengantar, or after Mengantar lifted a restriction (`provider_restricted` → `connected`).
  r("POST", "/gerai/:slug/sinkron-kunci", "owner_recent", async (c) => {
    const b = await body(c)
    const reason = requireReason(b.reason)
    const t = await c.env.DB.prepare("SELECT id FROM tenants WHERE slug = ? AND status IN ('active','suspended')").bind(c.req.param("slug")).first<{ id: string }>()
    if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
    const actor = c.get("session").user.id
    const now = Date.now()
    const out = await syncSellerKey(c.env, { tenantId: t.id, actorId: actor, actorType: "super_admin", reason, now })
    await auditStatement(c.env, { actorId: actor, action: "seller_key.sync", targetType: "tenant", targetId: t.id, tenantId: t.id, reason, metadata: out, now }).run()
    return ok(out)
  })
}
