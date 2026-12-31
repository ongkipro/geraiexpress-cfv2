// Why a discount rule is not `sesuai` yet, and the one count every console figure uses (spec 02 §2.1). Read-only: the
// state machine and the amounts are untouched.
import { VERIFICATION_TOLERANCE_BPS, type VerificationState } from "@gx/domain/money"
import { DEMO_TENANT_ID } from "../../demo/constants"

export const DISCOUNT_CAUSES = ["akun_sendiri", "belum_terhubung", "tidak_dilayani", "belum_terbaca", "promo_ekstra", "lebih_rendah", "lebih_tinggi", "menunggu_cek"] as const
export type DiscountCause = (typeof DISCOUNT_CAUSES)[number]
/** Causes someone has to act on. The rest is right already, or the gerai's own agreement with Mengantar. */
export const WORK_CAUSES: readonly DiscountCause[] = ["lebih_rendah", "belum_terbaca", "lebih_tinggi", "belum_terhubung"]
/** Only a value Mengantar really answered can be asked to change. */
export const REQUESTABLE_CAUSES: readonly DiscountCause[] = ["lebih_rendah", "lebih_tinggi"]

export interface CauseInput {
  onboarding_state: string | null
  assigned_bps: number
  observed_bps: number | null
  /** 0: Mengantar refuses the service from the gerai's pickup point on every test route. */
  is_offered: number | null
  /** Regular services only: a cargo discount is read without the promo, so a gap of the same size is a real one. */
  extra_promo_bps: number | null
}

/** First match wins. */
export function discountCause(r: CauseInput): DiscountCause {
  if (r.onboarding_state === "byok_connected") return "akun_sendiri"
  if (r.onboarding_state !== "connected") return "belum_terhubung"
  if (r.is_offered === 0) return "tidak_dilayani"
  if (r.observed_bps === null) return "belum_terbaca"
  const gap = r.observed_bps - r.assigned_bps
  const promo = r.extra_promo_bps ?? 0
  if (promo > 0 && Math.abs(gap - promo) <= VERIFICATION_TOLERANCE_BPS) return "promo_ekstra"
  if (gap < -VERIFICATION_TOLERANCE_BPS) return "lebih_rendah"
  if (gap > VERIFICATION_TOLERANCE_BPS) return "lebih_tinggi"
  return "menunggu_cek"
}

/** Null once the rule is verified: there is nothing left to explain. */
export const causeOf = (r: CauseInput & { verification_state: VerificationState }): DiscountCause | null => (r.verification_state === "sesuai" ? null : discountCause(r))

/** Every open rule the console counts and lists: active gerai, active service, never the demo gerai. */
export const OPEN_RULES = `tenant_discount_rules r
  JOIN tenants t ON t.id = r.tenant_id AND t.status = 'active' AND t.id != '${DEMO_TENANT_ID}'
  JOIN courier_service_catalog c ON c.service_code = r.service_code AND c.is_active = 1
  LEFT JOIN tenant_onboarding o ON o.tenant_id = r.tenant_id
  LEFT JOIN partner_discount_schedule p ON p.courier_code = r.courier_code AND r.service_class = 'regular'
  WHERE r.apply_channel = 'mengantar_team' AND r.verification_state != 'sesuai'`

export type CauseCounts = Record<DiscountCause, number>
const none = (): CauseCounts => Object.fromEntries(DISCOUNT_CAUSES.map((c) => [c, 0])) as CauseCounts
export const workOf = (c: CauseCounts): number => WORK_CAUSES.reduce((n, k) => n + c[k], 0)

/**
 * The one discount count (Ringkasan, Kesehatan, Pengawasan, Tarif, `discount_overdue`): open rules by cause, and `work`
 * = those someone has to act on. `overdueBefore`: only rules still `belum_diterapkan` that were requested before it.
 */
export async function discountCounts(db: D1Database, opts: { overdueBefore?: number } = {}): Promise<{ causes: CauseCounts; work: number; tenants: Map<string, CauseCounts> }> {
  const rows = (
    await db
      .prepare(
        `SELECT r.tenant_id, o.onboarding_state, r.assigned_bps, r.observed_bps, r.is_offered, p.extra_promo_bps, COUNT(*) AS n FROM ${OPEN_RULES}
           AND (?1 IS NULL OR (r.verification_state = 'belum_diterapkan' AND r.requested_at < ?1))
         GROUP BY r.tenant_id, o.onboarding_state, r.assigned_bps, r.observed_bps, r.is_offered, p.extra_promo_bps`,
      )
      .bind(opts.overdueBefore ?? null)
      .all<CauseInput & { tenant_id: string; n: number }>()
  ).results
  const causes = none()
  const tenants = new Map<string, CauseCounts>()
  for (const r of rows) {
    const cause = discountCause(r)
    const own = tenants.get(r.tenant_id) ?? none()
    own[cause] += r.n
    causes[cause] += r.n
    tenants.set(r.tenant_id, own)
  }
  return { causes, work: workOf(causes), tenants }
}
