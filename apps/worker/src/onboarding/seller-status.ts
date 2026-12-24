// Mengantar's verification outcome for Partner-registered sellers (Partner docs 2.1.0 `sellers/list`, DEC-271):
// KYC status, email and phone verified, active. Only the outcome is shared by Mengantar; GeraiExpress stores it in D1
// `tenant_onboarding` for the owner's Pengaturan › Mengantar and the Super Admin console. Read daily for every seller
// (one Partner call per page of 200) and on demand for one gerai when the stored outcome is older than an hour.
import { resolvePartnerClient } from "../mengantar/factory"
import { quotaFor } from "../do/partner-quota"
import { hit } from "../auth/throttle"
import { emit } from "@gx/telemetry"
import { sendAlert } from "../telemetry/alerts"
import { releasePlatformRefusals } from "./service"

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
const routable = <T extends Listed>(s: T): s is T & { externalUserId: string } =>
  typeof s.externalUserId === "string" && s.externalUserId.length > 0 && typeof s.sellerId === "string" && s.sellerId.length > 0
const kyc = (v: unknown): KycStatus | null => (typeof v === "string" && KYC.has(v) ? (v as KycStatus) : null)

/**
 * Only a Partner row whose tenant and seller both match is updated (a loose provider filter cannot touch another
 * gerai). A restricted gerai is kept current too: the console then shows when Mengantar lists the account as active again.
 */
const store = (env: Env, s: Listed, now: number) =>
  env.DB.prepare(
    "UPDATE tenant_onboarding SET seller_kyc_status = ?, seller_email_verified = ?, seller_phone_verified = ?, seller_active = ?, seller_checked_at = ? WHERE tenant_id = ? AND seller_id = ? AND onboarding_state IN ('connected', 'provider_restricted')",
  ).bind(kyc(s.kycStatus), flag(s.emailVerified), flag(s.phoneVerified), flag(s.active), now, s.externalUserId, s.sellerId)

/** Stores a page of outcomes. A connected gerai newly listed as inactive raises one alert. */
async function storeAll(env: Env, rows: Array<Listed & { externalUserId: string }>, now: number): Promise<void> {
  const stopped: string[] = []
  for (const s of rows.filter((x) => x.active === false)) {
    const was = await env.DB.prepare("SELECT 1 FROM tenant_onboarding WHERE tenant_id = ? AND seller_id = ? AND onboarding_state = 'connected' AND COALESCE(seller_active, 1) = 1").bind(s.externalUserId, s.sellerId).first()
    if (was) stopped.push(s.externalUserId)
  }
  if (rows.length) await env.DB.batch(rows.map((s) => store(env, s, now)))
  for (const id of stopped)
    await sendAlert(env, { key: `seller_deactivated.${id}`.slice(0, 80), severity: "error", text: `Mengantar menonaktifkan akun seller gerai ${id}: kiriman baru gerai ini akan ditolak. Hubungi tim Mengantar, lalu tekan Ambil Ulang API Key di Detail Gerai setelah dipulihkan.` }, now).catch(() => undefined)
}

/** Daily cron: every page of the Partner seller list. A limit or a passing error is waited out once per page
 *  (a read is safe to repeat); after that it stops quietly until the next day. */
export async function refreshSellerVerification(env: Env, now: number, wait: (ms: number) => Promise<unknown> = (ms) => scheduler.wait(ms)): Promise<{ pages: number; sellers: number; stopped: string | null }> {
  const client = await resolvePartnerClient(env)
  let pages = 0
  let sellers = 0
  let stopped: string | null = "max_pages"
  for (let page = 1; page <= MAX_PAGES; page++) {
    // The clock of this call, not of the run: each call counts in the minute Mengantar sees it.
    const read = async (at: number) => {
      const q = await quotaFor(env).reserve("call", at)
      if (!q.ok) return { kind: "error" as const, code: "RATE_LIMITED", retryAfterSeconds: q.retryAfterSeconds }
      return client.list({ page, size: 200 }).catch(() => ({ kind: "thrown" as const }))
    }
    const at = Date.now()
    let r = await read(at)
    if (r.kind === "maybe_sent" || (r.kind === "error" && r.code === "RATE_LIMITED")) {
      const ms = r.kind === "error" ? Math.min(60, r.retryAfterSeconds ?? 60) * 1000 : 5_000
      await wait(ms)
      r = await read(Math.max(Date.now(), at + ms))
    }
    if (r.kind !== "ok") {
      stopped = r.kind === "error" ? r.code : r.kind
      break
    }
    if (pages++ === 0) await releasePlatformRefusals(env).catch(() => 0)
    const rows = r.data.sellers.filter(routable)
    if (!(await storeAll(env, rows, now).then(() => true, () => false))) {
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
        const s = r.kind === "ok" ? r.data.sellers.filter(routable).find((x) => x.externalUserId === tenantId && x.sellerId === row.seller_id) : undefined
        if (s) {
          await storeAll(env, [s], now)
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
