// Super Admin `Ringkasan` (TASK-208, visual 07 §3.3): 4 KPI → alerts → 14-day volume. Read-only, aggregates only
// (no PII), from D1 control-plane rows (`shipment_index` is the thin cross-tenant index).
import type { Hono } from "hono"
import { register } from "../../api/registry"
import { ownerGuard, type OwnerCtx } from "../../api/owner"
import { platformHealth } from "../audit"
import { ok } from "../../http/envelope"
import { directoryCounts } from "../gerai/directory"
import { DEMO_TENANT_ID } from "../../demo/constants"

const WIB = 7 * 3600_000
const DAY = 24 * 3600_000
export const wibDayStart = (ms: number) => Math.floor((ms + WIB) / DAY) * DAY - WIB

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerOverview(app: Hono<any>): void {
  register(app, { context: "owner", method: "GET", path: "/overview", auth: "owner_aal2", projection: "role" }, ownerGuard, async (c) => {
    const ctx = c as OwnerCtx
    const now = Date.now()
    const today = wibDayStart(now)
    const from = today - 13 * DAY
    // The demo gerai's sample parcels are in no figure (?3 / ?2).
    const [kpi, trend, alerts, health, gerai] = await Promise.all([
      ctx.env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM shipment_index WHERE created_at >= ?1 AND tenant_id != ?3) AS shipments_today,
                (SELECT COUNT(*) FROM tenant_applications WHERE state = 'submitted') AS pending_applications,
                (SELECT COUNT(*) FROM tenant_schema_versions WHERE state = 'recovery') AS tenants_in_recovery,
                (SELECT COUNT(*) FROM email_outbox WHERE state = 'failed' AND created_at >= ?2) AS email_failed_7d`,
      )
        .bind(today, now - 7 * DAY, DEMO_TENANT_ID)
        .first<Record<string, number>>(),
      ctx.env.DB.prepare(`SELECT ((created_at + ${WIB}) / ${DAY}) * ${DAY} - ${WIB} AS day, COUNT(*) AS n FROM shipment_index WHERE created_at >= ?1 AND tenant_id != ?2 GROUP BY day ORDER BY day`)
        .bind(from, DEMO_TENANT_ID)
        .all<{ day: number; n: number }>(),
      ctx.env.DB.prepare("SELECT alert_key, last_sent_at, count FROM alert_state WHERE last_sent_at >= ? AND alert_key NOT IN ('relay_down_since','backup_last_ok','media_copy_last_ok') ORDER BY last_sent_at DESC LIMIT 20").bind(now - 7 * DAY).all<{ alert_key: string; last_sent_at: number; count: number }>(),
      // One verdict for the landing page, the topbar icon and `Sistem & Audit` (DEC-244).
      platformHealth(ctx.env, now),
      directoryCounts(ctx.env.DB, now),
    ])
    const byDay = new Map(trend.results.map((r) => [r.day, r.n]))
    const series = Array.from({ length: 14 }, (_, i) => ({ day: from + i * DAY, shipments: byDay.get(from + i * DAY) ?? 0 }))
    return ok({
      // Each figure opens the list it counts: the Direktori filters, Tarif › Permintaan and Pengawasan.
      kpi: { ...kpi, active_tenants: gerai.aktif, onboarding_stuck: gerai.tertunda, restricted: gerai.dibatasi, kyc_rejected: gerai.verifikasi_ditolak, discount_mismatch: health.discountWork, stuck_shipments: health.stuckShipments, health: health.overall.tone === "healthy" ? "ok" : "attention", partnerQuota: health.partnerQuota },
      series,
      volume: { mengirim: gerai.mengirim, sepi: gerai.sepi, belum_mulai: gerai.belum_mulai },
      alerts: alerts.results,
      signals: health.signals.filter((s) => s.state === "degraded").map(({ id, title, detail }) => ({ id, title, detail })),
      icon: health.icon,
    })
  })
}
