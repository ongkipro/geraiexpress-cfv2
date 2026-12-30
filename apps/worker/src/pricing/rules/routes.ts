// Super Admin `Diskon Ongkir` routes (TASK-207, visual 07 §3.3). Reads need aal2; every change needs a recent TOTP +
// reason and is audited. These routes set commercial rules only; they never touch a gerai's shipments (DEC-209).
import type { Hono } from "hono"
import { register } from "../../api/registry"
import { auditStatement, ownerGuard, requireReason, type OwnerCtx } from "../../api/owner"
import { hit } from "../../auth/throttle"
import { readBaseDiscounts, refreshBaseDiscounts, type BaseDiscount } from "../base-discounts"
import { AppError, ok } from "../../http/envelope"
import { applyDefaultBandToTenant, applyScheduleBands, courierBands, listRules, marginSql, runDiscountVerifier, discountCounts, markRequested, verifierBacklog, partnerSchedules, platformPolicy, requestList, requestListCsv, syncDiscountsFromMengantar, updatePartnerSchedule, updatePlatformPolicy, updateRule, upsertCourierPolicy } from "."
import { workOf } from "./causes"
import { DEMO_TENANT_ID, isDemoTenantId } from "../../demo/constants"

async function body(c: OwnerCtx): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json()
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerPricingAdmin(app: Hono<any>): void {
  const r = (method: "GET" | "POST", path: string, auth: "owner_aal2" | "owner_recent", handler: (c: OwnerCtx) => Promise<Response>) =>
    register(app, { context: "owner", method, path, auth, projection: "role" }, ownerGuard, (c) => handler(c as OwnerCtx))

  r("GET", "/tarif/gerai", "owner_aal2", async (c) => {
    // Active gerai and active services only, so each figure equals the Permintaan list; a frozen gerai is still edited
    // from Detail Gerai › Atur Diskon.
    const [rows, counts] = await Promise.all([
      c.env.DB.prepare(
        `SELECT t.id, t.name, t.slug,
                COALESCE(SUM(r.verification_state = 'sesuai'), 0) AS sesuai,
                -- Same estimate as the per-gerai editor: regular services only, and only couriers with a master schedule.
                COALESCE(SUM(${marginSql("p.master_discount_bps")}), 0) AS margin_negatif,
                COALESCE(SUM(${marginSql("p.master_discount_bps - p.platform_margin_bps")}), 0) AS margin_kurang,
                COUNT(r.service_code) AS total
         FROM tenants t
         LEFT JOIN (SELECT x.tenant_id, x.service_code, x.courier_code, x.service_class, x.assigned_bps, x.verification_state FROM tenant_discount_rules x JOIN courier_service_catalog k ON k.service_code = x.service_code AND k.is_active = 1) r ON r.tenant_id = t.id
         LEFT JOIN partner_discount_schedule p ON p.courier_code = r.courier_code
         LEFT JOIN tenant_onboarding o ON o.tenant_id = t.id
         WHERE t.status = 'active' AND t.id != ? GROUP BY t.id ORDER BY t.name LIMIT 500`,
      )
        .bind(DEMO_TENANT_ID)
        .all<{ id: string }>(),
      discountCounts(c.env.DB),
    ])
    return ok({
      items: rows.results.map((x) => {
        const causes = counts.tenants.get(x.id) ?? null
        return { ...x, causes, perlu: causes ? workOf(causes) : 0 }
      }),
      counts: counts.causes,
      work: counts.work,
    })
  })
  r("GET", "/tarif/gerai/:tenantId", "owner_aal2", async (c) => ok(await listRules(c.env, c.req.param("tenantId") ?? "")))
  // `Verifikasi Ulang Diskon` (DEC-244): make the chosen gerai's rules (or every unverified rule) due now and run the
  // verifier immediately instead of waiting for the 5-minute cron. Reads Mengantar estimates only; rate-limited.
  r("POST", "/tarif/verifikasi-ulang", "owner_aal2", async (c) => {
    const now = Date.now()
    const lim = await hit(c.env.DB, `owner-discount-recheck:${c.get("session").user.id}`, 6, 60_000, now)
    if (!lim.allowed) throw new AppError(429, "RECHECK_RATE_LIMITED", "Tunggu sebentar sebelum verifikasi ulang.")
    const b = await body(c)
    const tenantId = typeof b.tenantId === "string" && b.tenantId ? b.tenantId : null
    if (tenantId) {
      // The verifier reads active gerai only and never the demo gerai: say so, "0 layanan terbaca" would hide it.
      const t = await c.env.DB.prepare("SELECT status FROM tenants WHERE id = ?").bind(tenantId).first<{ status: string }>()
      if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
      if (isDemoTenantId(tenantId)) throw new AppError(409, "DISCOUNT_NOT_READ", "Gerai Demo memakai data contoh, jadi diskonnya tidak dibaca dari Mengantar.")
      if (t.status !== "active") throw new AppError(409, "DISCOUNT_NOT_READ", "Gerai ini tidak aktif, jadi diskonnya tidak dibaca dari Mengantar.")
      await c.env.DB.prepare("UPDATE tenant_discount_rules SET next_check_at = ? WHERE tenant_id = ?").bind(now, tenantId).run()
    } else await c.env.DB.prepare("UPDATE tenant_discount_rules SET next_check_at = ? WHERE verification_state != 'sesuai'").bind(now).run()
    const r = await runDiscountVerifier(c.env, now, tenantId ? 1 : 20, tenantId)
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "pricing.discount_recheck", targetType: tenantId ? "tenant" : "platform", targetId: tenantId ?? undefined, tenantId, reason: "Verifikasi ulang diskon", metadata: { tenants: r.tenants, observed: r.observed, unread: r.unread.length }, now }).run()
    const counts = { tenants: r.tenants, observed: r.observed, checkedAt: now }
    return ok(tenantId ? { ...counts, unread: r.unread.map(({ serviceCode, name, reason }) => ({ serviceCode, name, reason })) } : { ...counts, remaining: await verifierBacklog(c.env, now) })
  })
  // Pull & adopt actual per-expedition discounts directly from the tenant's connected Mengantar account.
  // Registered before `/:serviceCode` so Hono matches static action segments first.
  r("POST", "/tarif/gerai/:tenantId/tarik-mengantar", "owner_recent", async (c) => {
    const b = await body(c)
    const now = Date.now()
    const lim = await hit(c.env.DB, `owner-discount-sync:${c.get("session").user.id}`, 6, 60_000, now)
    if (!lim.allowed) throw new AppError(429, "RECHECK_RATE_LIMITED", "Tunggu sebentar sebelum menarik diskon ulang.")
    return ok(await syncDiscountsFromMengantar(c.env, { tenantId: c.req.param("tenantId") ?? "", actorId: c.get("session").user.id, reason: requireReason(b.reason), now }))
  })
  r("POST", "/tarif/gerai/:tenantId/terapkan-standar", "owner_recent", async (c) => {
    const b = await body(c)
    return ok(await applyDefaultBandToTenant(c.env, { tenantId: c.req.param("tenantId") ?? "", actorId: c.get("session").user.id, reason: requireReason(b.reason), now: Date.now() }))
  })
  r("POST", "/tarif/gerai/:tenantId/:serviceCode", "owner_recent", async (c) => {
    const b = await body(c)
    const rule = await updateRule(c.env, { tenantId: c.req.param("tenantId") ?? "", serviceCode: c.req.param("serviceCode") ?? "", assignedBps: b.assignedBps, actorId: c.get("session").user.id, reason: requireReason(b.reason), now: Date.now() })
    return ok(rule)
  })
  r("GET", "/tarif/permintaan", "owner_aal2", async (c) => ok(await requestList(c.env)))
  r("GET", "/tarif/permintaan.csv", "owner_aal2", async (c) => {
    const csv = requestListCsv((await requestList(c.env)).items)
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="permintaan-diskon-mengantar.csv"', "cache-control": "no-store" } })
  })
  r("POST", "/tarif/permintaan/tandai", "owner_recent", async (c) => {
    const b = await body(c)
    return ok(await markRequested(c.env, { keys: b.keys as Array<{ tenantId: string; serviceCode: string }>, resend: b.resend === true, actorId: c.get("session").user.id, reason: requireReason(b.reason), now: Date.now() }))
  })
  r("GET", "/tarif/kebijakan", "owner_aal2", async (c) => {
    const [platform, bands, schedules, couriers, services, base] = await Promise.all([
      platformPolicy(c.env.DB),
      courierBands(c.env.DB),
      partnerSchedules(c.env.DB),
      c.env.DB.prepare("SELECT courier_code, MIN(courier_name) AS courier_name FROM courier_service_catalog WHERE is_active = 1 GROUP BY courier_code ORDER BY MIN(sort_order)").all<{ courier_code: string; courier_name: string }>(),
      c.env.DB.prepare("SELECT service_code, courier_code, display_name, service_class FROM courier_service_catalog WHERE is_active = 1 ORDER BY sort_order").all<{ service_code: string; courier_code: string; display_name: string; service_class: string }>(),
      readBaseDiscounts(c.env.DB),
    ])
    const baseOf = new Map<string, BaseDiscount>(base.map((b) => [b.serviceCode, b]))
    const observedAt = base.length ? Math.max(...base.map((b) => b.observedAt)) : null
    return ok({
      platform,
      couriers: couriers.results.map((x) => ({
        courierCode: x.courier_code,
        name: x.courier_name,
        band: bands.get(x.courier_code) ?? null,
        schedule: schedules.get(x.courier_code) ?? null,
        // Mengantar's regular-seller discount per service of this courier (public estimate, TASK-739).
        base: services.results
          .filter((s) => s.courier_code === x.courier_code)
          .map((s) => ({ serviceCode: s.service_code, name: s.display_name, serviceClass: s.service_class, ...(baseOf.get(s.service_code) ?? null) })),
      })),
      baseObservedAt: observedAt,
    })
  })
  // `Cek Diskon Dasar Mengantar` (TASK-739): read the public estimate now instead of waiting for 02:00 WIB.
  r("POST", "/tarif/kebijakan/dasar-mengantar", "owner_aal2", async (c) => {
    const now = Date.now()
    const lim = await hit(c.env.DB, `owner-base-discount:${c.get("session").user.id}`, 3, 60_000, now)
    if (!lim.allowed) throw new AppError(429, "RECHECK_RATE_LIMITED", "Tunggu sebentar sebelum memeriksa ulang.")
    const r = await refreshBaseDiscounts(c.env, now)
    await auditStatement(c.env, { actorId: c.get("session").user.id, action: "pricing.base_discount_check", targetType: "platform", reason: "Cek diskon dasar Mengantar", now, metadata: { routes: r.routes, services: r.services, changed: r.changed.length } }).run()
    if (r.services === 0) throw new AppError(502, "MENGANTAR_UNAVAILABLE", "Cek ongkir publik Mengantar belum menjawab di semua rute. Data lama tetap dipakai; coba lagi sebentar lagi.")
    return ok(r)
  })
  r("POST", "/tarif/kebijakan/platform", "owner_recent", async (c) => {
    const b = await body(c)
    return ok(await updatePlatformPolicy(c.env, { band: b.band, applySlaMinutes: b.applySlaMinutes, actorId: c.get("session").user.id, reason: requireReason(b.reason), now: Date.now() }))
  })
  r("POST", "/tarif/kebijakan/terapkan-standar", "owner_recent", async (c) => {
    const b = await body(c)
    return ok(await applyScheduleBands(c.env, { actorId: c.get("session").user.id, reason: requireReason(b.reason), now: Date.now() }))
  })
  r("POST", "/tarif/kebijakan/master/:courierCode", "owner_recent", async (c) => {
    const b = await body(c)
    return ok(
      await updatePartnerSchedule(c.env, {
        courierCode: c.req.param("courierCode") ?? "",
        masterDiscountBps: b.masterDiscountBps,
        extraPromoBps: b.extraPromoBps,
        extraPromoNote: b.extraPromoNote,
        platformMarginBps: b.platformMarginBps,
        actorId: c.get("session").user.id,
        reason: requireReason(b.reason),
        now: Date.now(),
      }),
    )
  })
  r("POST", "/tarif/kebijakan/kurir/:courierCode", "owner_recent", async (c) => {
    const b = await body(c)
    return ok({ band: await upsertCourierPolicy(c.env, { courierCode: c.req.param("courierCode") ?? "", band: b.band === null ? null : b.band, actorId: c.get("session").user.id, reason: requireReason(b.reason), now: Date.now() }) })
  })
}
