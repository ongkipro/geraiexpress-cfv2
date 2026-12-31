// The Beranda figures and the first steps of a new gerai.
import { AppError, ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import { firstShipmentSteps } from "../../status/gerai"
import { periodFromParams, previousOf, resolveCustom, resolvePreset, type Period } from "@gx/domain/period"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now, refuseOldTab, vaultErr } from "./context"

/** The period of the address (`periode`, or `dari` and `sampai`); 422 for a range that cannot be shown. */
export function askedPeriod(query: (name: string) => string | undefined, t: number): Period {
  const [dari, sampai] = [query("dari"), query("sampai")]
  if (dari && sampai) {
    const cst = resolveCustom(dari, sampai, t)
    if (!cst.ok) throw new AppError(422, `PERIOD_${cst.error}`, cst.message, { periode: cst.message })
  }
  return periodFromParams({ periode: query("periode"), dari, sampai }, t)
}

export function mountDashboard(r: Route): void {
  // Owner Beranda until the first resi: what is ready, plus Mengantar's stored KYC outcome as information (no Partner
  // call here). `null` when the gerai's state cannot be read — a failed read never shows as an unfinished step.
  const firstShipmentFor = async (c: AppCtx, balanceIdr: number | null) => {
    const m = c.get("membership")!
    const vault = vaultFor(c.env, m.tenantId)
    const [conn, counts, seller] = await Promise.all([
      vault.connectionView(m.tenantId),
      vault.statusCounts(m.tenantId),
      c.env.DB.prepare("SELECT seller_kyc_status AS kyc FROM tenant_onboarding WHERE tenant_id = ? AND onboarding_state = 'connected'").bind(m.tenantId).first<{ kyc: string | null }>(),
    ])
    if (!conn.ok || !counts.ok) return null
    return {
      steps: firstShipmentSteps({ onboardingState: conn.value?.onboardingState ?? null, outletReady: counts.value.outletReady, hasCoordinates: counts.value.hasCoordinates, balanceIdr }),
      kycStatus: seller?.kyc ?? null,
    }
  }

  // Dashboard (TASK-309, PR-18, DEC-213/221): the period comes from the URL (WIB presets or `dari`/`sampai`, max 180
  // days, default 7 days). Owner → KPIs/charts; Kasir → counter tasks only (no money; the projection strips the rest).
  r("GET", "/dashboard", "app_member", "role", async (c) => {
    refuseOldTab(c)
    const m = c.get("membership")!
    const t = now()
    const period = askedPeriod((k) => c.req.query(k), t)
    const r = await vaultFor(c.env, m.tenantId).dashboard(m.tenantId, { role: m.role, userId: c.get("session").user.id, period, previous: previousOf(period), today: resolvePreset("today", t) })
    if (!r.ok) return vaultErr(r)
    if (r.value.kind === "owner" && !r.value.data.hasIssued) {
      const firstShipment = await firstShipmentFor(c, r.value.data.kpi.balance.synced_balance_idr)
      return ok(projectFor(m.role, { ...r.value, period, firstShipment }))
    }
    return ok(projectFor(m.role, { ...r.value, period }))
  })
}
