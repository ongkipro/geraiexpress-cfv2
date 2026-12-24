// Mengantar's verification outcome for Partner-registered sellers (Partner docs 2.1.0 `sellers/list`, DEC-271):
// KYC status, email and phone verified, active. Only the outcome is shared by Mengantar; GeraiExpress stores it in D1
// `tenant_onboarding` for the owner's Pengaturan › Mengantar and the Super Admin console. Read daily for every seller
// (one Partner call per page of 200) and on demand for one gerai when the stored outcome is older than an hour.
import { resolvePartnerClient } from "../mengantar/factory"
import { quotaFor } from "../do/partner-quota"
import { hit } from "../auth/throttle"
import { emit } from "@gx/telemetry"

const HOUR = 3_600_000
const MAX_PAGES = 50
const KYC = new Set(["unverified", "pending", "verified", "rejected"])

export type KycStatus = "unverified" | "pending" | "verified" | "rejected"
export interface SellerVerification {
  kycStatus: KycStatus | null
  emailVerified: boolean | null
  phoneVerified: boolean | null
  active: boolean | null
  checkedAt: number
}

type Listed = { sellerId: string; externalUserId: string | null; active: boolean; kycStatus?: string; emailVerified?: boolean; phoneVerified?: boolean }

const flag = (v: unknown) => (typeof v === "boolean" ? (v ? 1 : 0) : null)
const bool = (v: unknown) => (typeof v === "boolean" ? v : null)
const routable = (s: Listed): s is Listed & { externalUserId: string } =>
  typeof s.externalUserId === "string" && s.externalUserId.length > 0 && typeof s.sellerId === "string" && s.sellerId.length > 0
const kyc = (v: unknown): KycStatus | null => (typeof v === "string" && KYC.has(v) ? (v as KycStatus) : null)

/** Only a Partner-connected row whose tenant and seller both match is updated (a loose provider filter cannot touch another gerai). */
const store = (env: Env, s: Listed, now: number) =>
  env.DB.prepare(
    "UPDATE tenant_onboarding SET seller_kyc_status = ?, seller_email_verified = ?, seller_phone_verified = ?, seller_active = ?, seller_checked_at = ? WHERE tenant_id = ? AND seller_id = ? AND onboarding_state = 'connected'",
  ).bind(kyc(s.kycStatus), flag(s.emailVerified), flag(s.phoneVerified), flag(s.active), now, s.externalUserId, s.sellerId)

/** Daily cron: every page of the Partner seller list. Stops quietly on a quota refusal or a Partner error. */
export async function refreshSellerVerification(env: Env, now: number): Promise<{ pages: number; sellers: number; stopped: string | null }> {
  const client = await resolvePartnerClient(env)
  let pages = 0
  let sellers = 0
  let stopped: string | null = "max_pages"
  for (let page = 1; page <= MAX_PAGES; page++) {
    // The clock of this page, not of the run: each call counts in the minute Mengantar sees it.
    if (!(await quotaFor(env).reserve("call")).ok) {
      stopped = "rate_limited"
      break
    }
    const r = await client.list({ page, size: 200 }).catch(() => ({ kind: "thrown" as const }))
    if (r.kind !== "ok") {
      stopped = r.kind === "error" ? r.code : r.kind
      break
    }
    pages++
    const rows = r.data.sellers.filter(routable)
    if (rows.length && !(await env.DB.batch(rows.map((s) => store(env, s, now))).then(() => true, () => false))) {
      stopped = "d1_error"
      break
    }
    sellers += rows.length
    const totalPages = r.data.totalPages ?? Math.max(1, Math.ceil((r.data.total ?? 0) / 200))
    if (r.data.sellers.length === 0 || page >= totalPages) {
      stopped = null
      break
    }
  }
  emit("mengantar.partner_api", { route: "/sellers/list", status: pages, outcome: stopped ? `verification_${stopped}` : "verification_ok" }, { sellers }, { env: env.GX_ENV, severity: stopped ? "warn" : "info" })
  return { pages, sellers, stopped }
}

/**
 * Owner settings: the stored outcome for a Partner-connected gerai, re-read from Mengantar when older than an hour.
 * Never fails the page: a Partner error or quota refusal keeps the stored outcome. `null` for BYOK and unconnected.
 */
export async function sellerVerificationFor(env: Env, tenantId: string, now: number): Promise<SellerVerification | null> {
  const row = await env.DB.prepare(
    "SELECT onboarding_state, seller_id, seller_kyc_status, seller_email_verified, seller_phone_verified, seller_active, seller_checked_at FROM tenant_onboarding WHERE tenant_id = ?",
  )
    .bind(tenantId)
    .first<{ onboarding_state: string; seller_id: string | null; seller_kyc_status: string | null; seller_email_verified: number | null; seller_phone_verified: number | null; seller_active: number | null; seller_checked_at: number | null }>()
  if (!row || row.onboarding_state !== "connected" || !row.seller_id) return null
  if (!row.seller_checked_at || now - row.seller_checked_at > HOUR) {
    try {
      // One on-demand read per gerai per 10 minutes, whatever it found: a miss or a Partner error never turns every
      // page load into a call on the platform-wide Partner quota.
      if ((await hit(env.DB, `seller-verify:${tenantId}`, 1, 10 * 60_000, now)).allowed && (await quotaFor(env).reserve("call", now)).ok) {
        const r = await (await resolvePartnerClient(env)).list({ externalUserId: tenantId, size: 200 })
        const s = r.kind === "ok" ? r.data.sellers.find((x) => x.externalUserId === tenantId && x.sellerId === row.seller_id) : undefined
        if (s) {
          await store(env, s, now).run()
          return { kycStatus: kyc(s.kycStatus), emailVerified: bool(s.emailVerified), phoneVerified: bool(s.phoneVerified), active: bool(s.active), checkedAt: now }
        }
      }
    } catch {
      // Keep the stored outcome.
    }
  }
  if (!row.seller_checked_at) return null
  const num = (v: number | null) => (v === null ? null : v === 1)
  return { kycStatus: kyc(row.seller_kyc_status), emailVerified: num(row.seller_email_verified), phoneVerified: num(row.seller_phone_verified), active: num(row.seller_active), checkedAt: row.seller_checked_at }
}
