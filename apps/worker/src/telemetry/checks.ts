// Scheduled operator checks (OBSERVABILITY.md "Operator decisions and signals", TASK-110 + TASK-602). Each check
// reads authoritative state and raises at most one de-duplicated owner alert (30 min per key, `alert_state`).
// Per-tenant signals come from each object's read-only `healthSnapshot` (bounded fan-out); D1 signals are queried
// directly. Alerts raised elsewhere (event-time): `discount_selisih` (once per verifier run), `hostname_quota` and
// `hostname_probe.*` (custom domains), `tenant_backup_failed` (one gerai in the daily export), `media_copy_failed` (daily copy to the second bucket), `public_api_ip_not_allowed` (SDK hook).
import { AUTH_SPIKE_MIN, emit, isIssueVolumeSpike } from "@gx/telemetry"
import { vaultFor } from "../do/gerai-vault/stub"
import type { HealthSnapshot } from "../do/gerai-vault"
import { relayHealth } from "../admin/audit"
import { discountCounts } from "../pricing/rules/causes"
import { isPlaceholderSecret, loadMengantarConfig } from "../mengantar/factory"
import { wibDay } from "@gx/domain/period"
import { REPORTED } from "../monitoring/action-failures"
import { sendAlert, type Alert } from "./alerts"

export type AlertEnv = Pick<Env, "DB" | "GX_ENV"> & Partial<Pick<Env, "GERAI_VAULT" | "PARTNER_RELAY_URL" | "PARTNER_TRANSPORT" | "MENGANTAR_PUBLIC_ORIGIN" | "MENGANTAR_PUBLIC_READ_KEY">> & { ALERT_WEBHOOK_URL?: string }
type Check = (env: AlertEnv, now: number, ctx: CheckCtx) => Promise<Alert | null>
type CheckCtx = { snapshots: () => Promise<Array<{ tenantId: string; s: HealthSnapshot }>>; fetchImpl: typeof fetch; unreachable?: () => Promise<string[]> }

/** `alert_state` marker (not an alert): when every gerai was last exported by one complete daily run. */
export const BACKUP_LAST_OK = "backup_last_ok"
/** Same for the daily copy to `MEDIA_BACKUP`; count 1 = a complete run, 0 = only the clock started by the check. */
export const MEDIA_COPY_LAST_OK = "media_copy_last_ok"
/** Same: since when the relay has not answered; the row is gone while it does. */
export const RELAY_DOWN_SINCE = "relay_down_since"
export const BACKUP_MAX_AGE_MS = 26 * 3600_000
export const INBOX_MAX_AGE_MS = 15 * 60_000
export const FINANCE_MAX_AGE_MS = 60 * 60_000
export const RECON_RATE_BPS = 200 // 2 %
export const EMAIL_FAIL_BPS = 500 // 5 %
/** Below the 20 emails the rate needs, a small pilot is watched by count: this many failed and none sent in the hour. */
export const EMAIL_ALL_FAILED_MIN = 3
export const RELAY_DOWN_MS = 5 * 60_000
/**
 * Wrong sign-in codes over all addresses. One address can spend at most 10 a day, so 30 in an hour means at least three
 * addresses at their limit or six used-up codes: beyond a few people mistyping. 150 in a day shows a slow campaign over
 * many addresses that never reaches the hourly number.
 */
export const LOGIN_CODE_WRONG = { hour: 30, day: 150 } as const
const MAX_TENANTS_PER_TICK = 200

export async function tenantsInRecovery(env: AlertEnv): Promise<Alert | null> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_schema_versions WHERE state = 'recovery'").first<{ n: number }>()
  const n = row?.n ?? 0
  return n > 0 ? { key: "tenant_recovery", severity: "error", text: `${n} gerai dalam status pemulihan (migrasi gagal). Periksa tenant_schema_versions.` } : null
}

/** "Can counters issue?" — reconciliation_needed > 2 % of ≥ 10 issues in 30 min. */
export const issueReconciliationRate: Check = async (_env, _now, ctx) => {
  const all = await ctx.snapshots()
  const issues = all.reduce((n, x) => n + x.s.issues30m, 0)
  const recon = all.reduce((n, x) => n + x.s.reconciliation30m, 0)
  if (issues >= 10 && recon * 10_000 > issues * RECON_RATE_BPS) return { key: "issue_reconciliation_rate", severity: "error", text: `${recon} dari ${issues} penerbitan resi 30 menit terakhir perlu rekonsiliasi (> 2 %). Periksa Mengantar dan relay.` }
  return null
}

/** `slug: note` for the first three gerai (the id when D1 does not know it), so the operator knows where to look. */
async function named(env: AlertEnv, hits: Array<{ tenantId: string; note: string }>): Promise<string> {
  const lines = await Promise.all(
    hits.slice(0, 3).map(async (x) => `${(await env.DB.prepare("SELECT slug FROM tenants WHERE id = ?").bind(x.tenantId).first<{ slug: string }>())?.slug ?? x.tenantId}: ${x.note}`),
  )
  return `${lines.join("; ")}${hits.length > 3 ? `; dan ${hits.length - 3} gerai lain` : ""}`
}

/** A recent streak of 5 failed issues (newest within 30 min) — a separate alert, never masking the rate above. */
export const issueFailedStreak: Check = async (env, _now, ctx) => {
  const hit = (await ctx.snapshots()).filter((x) => x.s.failedStreak)
  if (!hit.length) return null
  // TASK-748: name the gerai and the newest refusal, so the operator does not need the tenant object to see why.
  const lines = await named(env, hit.map((x) => ({ tenantId: x.tenantId, note: x.s.lastIssueError ?? "alasan tidak tercatat" })))
  return { key: "issue_failed_streak", severity: "error", text: `${hit.length} gerai gagal menerbitkan resi 5 kali berturut-turut. Penolakan terakhir dari Mengantar: ${lines}. Periksa akun seller dan kunci Mengantar.` }
}

/** "Are provider statuses fresh?" — oldest `received` webhook older than 15 minutes. */
export const webhookInboxAge: Check = async (_env, _now, ctx) => {
  const stale = (await ctx.snapshots()).filter((x) => x.s.oldestInboxAgeMs !== null && x.s.oldestInboxAgeMs > INBOX_MAX_AGE_MS)
  if (!stale.length) return null
  const worst = Math.max(...stale.map((x) => x.s.oldestInboxAgeMs!))
  return { key: "webhook_inbox_age", severity: "error", text: `Webhook Mengantar belum diproses di ${stale.length} gerai (tertua ${Math.round(worst / 60_000)} menit). Periksa antrean gx-mengantar-webhooks.` }
}

/** "Is money in sync?" — a connected tenant without a successful sync for 60 minutes (also one that never synced). */
export const financeSyncAge: Check = async (_env, _now, ctx) => {
  const stale = (await ctx.snapshots()).filter((x) => x.s.connected && (x.s.financeLastOkAgeMs === null || x.s.financeLastOkAgeMs > FINANCE_MAX_AGE_MS))
  return stale.length ? { key: "finance_sync_age", severity: "warn", text: `Sinkron keuangan Mengantar tertinggal > 60 menit di ${stale.length} gerai. Periksa antrean gx-mengantar-finance-sync.` } : null
}

/** "Does every Paket Massal finish?" — a batch whose check or issuing has not moved for 45 min, past two scheduled resumes. */
export const bulkBatchStuck: Check = async (env, _now, ctx) => {
  const hit = (await ctx.snapshots()).filter((x) => x.s.stuckBatches > 0)
  if (!hit.length) return null
  const lines = await named(env, hit.map((x) => ({ tenantId: x.tenantId, note: `${x.s.stuckBatches} Paket Massal` })))
  return { key: "bulk_batch_stuck", severity: "warn", text: `Paket Massal berhenti > 45 menit di ${hit.length} gerai (${lines}). Periksa antrean gx-bulk dan sambungan Mengantar gerai itu.` }
}

/** "Is a seller key being misused?" — issue volume > 3× the 7-day hourly baseline (floor 20/h). */
export const issueVolumeSpike: Check = async (env, _now, ctx) => {
  const hit = (await ctx.snapshots()).filter((x) => isIssueVolumeSpike(x.s.issuesLastHour, x.s.issuesBaselineHourly))
  if (!hit.length) return null
  const lines = await named(env, hit.map((x) => ({ tenantId: x.tenantId, note: `${x.s.issuesLastHour}/jam, biasanya ${x.s.issuesBaselineHourly.toFixed(1)}/jam` })))
  return { key: "public_api_issue_volume_spike", severity: "warn", text: `Penerbitan resi di atas 3× rata-rata 7 hari di ${hit.length} gerai (${lines}). Pastikan kunci seller tidak disalahgunakan.` }
}

/** Public API 401/403 spike per tenant (last hour), from the `public_api_events` counters written by the SDK hook. */
export const publicApiAuthSpike: Check = async (env, now) => {
  const hit = (
    await env.DB.prepare("SELECT tenant_id, SUM(count) AS n FROM public_api_events WHERE outcome IN ('unauthorized','forbidden') AND minute >= ? GROUP BY tenant_id HAVING SUM(count) >= ? ORDER BY n DESC")
      .bind(Math.floor((now - 3600_000) / 60_000), AUTH_SPIKE_MIN)
      .all<{ tenant_id: string; n: number }>()
  ).results
  if (!hit.length) return null
  const lines = await named(env, hit.map((x) => ({ tenantId: x.tenant_id, note: `${x.n} kali` })))
  return { key: "public_api_auth_spike", severity: "warn", text: `Lonjakan penolakan 401/403 dari Mengantar dalam 1 jam di ${hit.length} gerai (${lines}). Periksa kunci seller; rotasi bila perlu.` }
}

/** "Is the Partner relay usable?" — relay `/healthz` failing for 5 minutes (two consecutive checks). */
export const relayDown: Check = async (env, now, ctx) => {
  if (env.PARTNER_TRANSPORT !== "relay" || env.GX_ENV === "local") return null
  // The address the Partner client really uses: the one saved in the console wins over the deploy variable.
  const cfg = await loadMengantarConfig(env as Env)
  if (cfg.transport !== "relay" || !cfg.relayUrl) return null
  const h = await relayHealth({ PARTNER_RELAY_URL: cfg.relayUrl, PARTNER_TRANSPORT: cfg.transport, GX_ENV: env.GX_ENV }, ctx.fetchImpl)
  if (h.reachable) {
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = ?").bind(RELAY_DOWN_SINCE).run()
    return null
  }
  const since = await env.DB.prepare("INSERT INTO alert_state (alert_key, last_sent_at, count) VALUES (?2, ?1, 0) ON CONFLICT(alert_key) DO UPDATE SET count = count RETURNING last_sent_at").bind(now, RELAY_DOWN_SINCE).first<{ last_sent_at: number }>()
  return since && now - since.last_sent_at >= RELAY_DOWN_MS ? { key: "relay_down", severity: "error", text: "Relay Partner Mengantar tidak terjangkau ≥ 5 menit. Pendaftaran gerai baru tertunda; kasir tetap berjalan." } : null
}

/** Bounces > 5 % of delivered-or-bounced mail per day (min 20): a sender-reputation problem (spec 12 §7). */
export const emailBounceRate: Check = async (env, now) => {
  const r = await env.DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(state = 'suppressed' AND last_error_code = 'E_DELIVERY_FAILED'), 0) AS bad FROM email_outbox WHERE created_at >= ? AND (state = 'sent' OR (state = 'suppressed' AND last_error_code = 'E_DELIVERY_FAILED'))")
    .bind(now - 86_400_000)
    .first<{ total: number; bad: number }>()
  if (!r || r.total < 20 || r.bad * 10_000 <= r.total * EMAIL_FAIL_BPS) return null
  return { key: "email_bounce_rate", severity: "error", text: `${r.bad} dari ${r.total} email transaksi 24 jam terakhir terpental (> 5 %). Periksa reputasi pengirim dan daftar penerima.` }
}

/** "Can people sign up and log in?" — failed or expired > 5 % of transactional emails in the last hour (min 20), or ≥ 3 with none sent. */
export const emailFailureRate: Check = async (env, now) => {
  const r = await env.DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(state IN ('failed','expired')), 0) AS bad FROM email_outbox WHERE created_at >= ? AND state IN ('sent','failed','expired') AND COALESCE(last_error_code, '') <> 'SUPERSEDED'")
    .bind(now - 3600_000)
    .first<{ total: number; bad: number }>()
  if (!r) return null
  const noneSent = r.bad >= EMAIL_ALL_FAILED_MIN && r.bad === r.total
  if (!noneSent && (r.total < 20 || r.bad * 10_000 <= r.total * EMAIL_FAIL_BPS)) return null
  return { key: "email_failure_rate", severity: "error", text: `${r.bad} dari ${r.total} email transaksi 1 jam terakhir gagal/kedaluwarsa (${noneSent ? "tidak ada yang terkirim" : "> 5 %"}). Periksa Email Sending dan DNS.` }
}

/** "Is someone guessing sign-in codes?" — wrong tries in the last hour or the last day. */
export const loginCodeGuessing: Check = async (env, now) => {
  // `attempts` counts every try; the one that consumed the code was right. A code lives 10 minutes, so the tries of the
  // last hour are on codes asked for in the last 70 minutes.
  const r = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN created_at >= ?1 THEN attempts - (consumed_at IS NOT NULL) END), 0) AS hour, COALESCE(SUM(attempts - (consumed_at IS NOT NULL)), 0) AS day, COUNT(DISTINCT CASE WHEN attempts > (consumed_at IS NOT NULL) THEN email_hash END) AS addresses FROM login_codes WHERE created_at >= ?2")
    .bind(now - 70 * 60_000, now - 86_400_000)
    .first<{ hour: number; day: number; addresses: number }>()
  if (!r || (r.hour < LOGIN_CODE_WRONG.hour && r.day < LOGIN_CODE_WRONG.day)) return null
  return { key: "login_code_guessing", severity: "warn", text: `Kode masuk salah: ${r.hour} kali dalam 1 jam, ${r.day} kali dalam 24 jam, pada ${r.addresses} alamat email. Kemungkinan ada yang menebak kode; batas per alamat sudah menahan. Periksa log auth.code dan asal permintaan di Cloudflare.` }
}

/**
 * "Does every button work?" — at least three crashes of our own today, the newest within 30 minutes (DEC-411). What only a
 * browser reported counts from two gerai on.
 */
export const actionBroken: Check = async (env, now) => {
  const r = (
    await env.DB.prepare(
      `SELECT ${REPORTED} AS reported, SUM(count) AS n, COUNT(DISTINCT tenant_id) AS gerai, MAX(last_at) AS last_at FROM action_failures WHERE day = ?1 AND kind = 'rusak' GROUP BY 1 ORDER BY 1`,
    ).bind(wibDay(now)).all<{ reported: number; n: number; gerai: number; last_at: number }>()
  ).results.find((x) => x.n >= 3 && x.last_at >= now - 30 * 60_000 && (!x.reported || x.gerai >= 2))
  return r ? { key: "action_broken", severity: "error", text: `Tombol atau halaman gerai rusak ${r.n} kali hari ini di ${r.gerai} gerai. Buka Pengawasan › Tombol Bermasalah.` } : null
}

/** Discount work (`discountCounts`) stuck in `belum_diterapkan` past 2 × SLA are a Selisih for the Super Admin (DEC-230). */
export const discountOverdue: Check = async (env, now) => {
  const sla = (await env.DB.prepare("SELECT apply_sla_minutes FROM platform_pricing_policy WHERE id = 1").first<{ apply_sla_minutes: number }>())?.apply_sla_minutes ?? 60
  const { work } = await discountCounts(env.DB, { overdueBefore: now - 2 * sla * 60_000 })
  return work > 0 ? { key: "discount_overdue", severity: "warn", text: `${work} aturan diskon belum diterapkan Mengantar lewat 2× SLA (${sla} menit). Buka Diskon Ongkir › Permintaan.` } : null
}

/** "Is a tenant object unhealthy?" — active gerai whose object did not answer `healthSnapshot`, also not on a retry. */
export const objectUnreachable: Check = async (_env, _now, ctx) => {
  const ids = (await ctx.unreachable?.()) ?? []
  if (!ids.length) return null
  const more = ids.length > 3 ? ` (+${ids.length - 3} gerai lain)` : ""
  return { key: "tenant_object_unreachable", severity: "error", text: `Data ${ids.length} gerai tidak merespons pemeriksaan: ${ids.slice(0, 3).join(", ")}${more}. Pemeriksaan resi, webhook, dan keuangan gerai itu tidak berjalan. Periksa log GeraiVaultDO.` }
}

/** Whole hours since a daily job last completed once that is more than 26 h, else null. */
async function staleHours(env: AlertEnv, marker: string, now: number): Promise<number | null> {
  // The first check on a new environment starts the clock, so a cron that never fires is noticed too.
  const r = await env.DB.prepare("INSERT INTO alert_state (alert_key, last_sent_at, count) VALUES (?1, ?2, 0) ON CONFLICT(alert_key) DO UPDATE SET count = count RETURNING last_sent_at").bind(marker, now).first<{ last_sent_at: number }>()
  return !r || now - r.last_sent_at <= BACKUP_MAX_AGE_MS ? null : Math.floor((now - r.last_sent_at) / 3600_000)
}

/** The last complete daily export is older than 26 h: the cron did not fire, was cut off, or kept failing. */
export const backupStale: Check = async (env, now) => {
  const hours = await staleHours(env, BACKUP_LAST_OK, now)
  if (hours === null) return null
  return { key: "tenant_backup_stale", severity: "error", text: `Cadangan harian terakhir yang lengkap sudah ${hours} jam lalu. Periksa cron 02.00 WIB dan log tenant.object, lalu jalankan backup-export.` }
}

/** The last complete copy of media and exports to the second bucket is older than 26 h (also when none is bound). */
export const mediaCopyStale: Check = async (env, now) => {
  const hours = await staleHours(env, MEDIA_COPY_LAST_OK, now)
  if (hours === null) return null
  return { key: "media_copy_stale", severity: "error", text: `Belum ada salinan media dan ekspor yang lengkap selama ${hours} jam. Periksa bucket cadangan (MEDIA_BACKUP) dan log tenant.object, lalu jalankan media-copy.` }
}

/** Area search (`GET /address/search`) requires a real `MENGANTAR_PUBLIC_READ_KEY` outside local/mock mode (TASK-713c). */
export const areaSearchKeyConfigured: Check = async (env) => {
  if (env.GX_ENV === "local" || !env.MENGANTAR_PUBLIC_ORIGIN || env.MENGANTAR_PUBLIC_ORIGIN === "mock") return null
  const key = env.MENGANTAR_PUBLIC_READ_KEY?.trim() ?? ""
  if (key && !isPlaceholderSecret(key)) return null
  return {
    key: "area_search_key_missing",
    severity: "error",
    text: "Secret MENGANTAR_PUBLIC_READ_KEY belum terpasang atau masih placeholder; pencarian wilayah (/address/search) akan gagal 503.",
  }
}

export const CHECKS: Check[] = [tenantsInRecovery, issueReconciliationRate, issueFailedStreak, webhookInboxAge, financeSyncAge, bulkBatchStuck, issueVolumeSpike, publicApiAuthSpike, relayDown, emailFailureRate, emailBounceRate, loginCodeGuessing, actionBroken, discountOverdue, areaSearchKeyConfigured, objectUnreachable, backupStale, mediaCopyStale]

/** Keys the checks above send again every 30 minutes while the cause lasts; any other alert reports one event. */
export const REPEATING_ALERTS: ReadonlySet<string> = new Set([
  "tenant_recovery", "issue_reconciliation_rate", "issue_failed_streak", "webhook_inbox_age", "finance_sync_age", "bulk_batch_stuck", "public_api_issue_volume_spike",
  "public_api_auth_spike", "relay_down", "email_failure_rate", "email_bounce_rate", "login_code_guessing", "action_broken", "discount_overdue", "area_search_key_missing",
  "tenant_object_unreachable", "tenant_backup_stale", "media_copy_stale", "check_failed",
])

/** Bounded per-tenant fan-out, computed once per tick and shared by every check. */
function snapshotLoader(env: AlertEnv, now: number): Required<Pick<CheckCtx, "snapshots" | "unreachable">> {
  let cache: Promise<{ out: Array<{ tenantId: string; s: HealthSnapshot }>; unreachable: string[] }> | null = null
  const load = () =>
    (cache ??= (async () => {
      if (!env.GERAI_VAULT) return { out: [], unreachable: [] }
      const vaults = { GERAI_VAULT: env.GERAI_VAULT }
      // Rotate the slice tick by tick so every active tenant is checked even past MAX_TENANTS_PER_TICK.
      const total = (await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE status = 'active'").first<{ n: number }>())?.n ?? 0
      const offset = total > MAX_TENANTS_PER_TICK ? (Math.floor(now / 300_000) * MAX_TENANTS_PER_TICK) % total : 0
      const ids = (await env.DB.prepare("SELECT id FROM tenants WHERE status = 'active' ORDER BY id LIMIT ? OFFSET ?").bind(MAX_TENANTS_PER_TICK, offset).all<{ id: string }>()).results
      const out: Array<{ tenantId: string; s: HealthSnapshot }> = []
      /** Returns the tenants that did not answer; an object that was never provisioned is not a failure. */
      const read = async (list: string[]) => {
        const missed: string[] = []
        for (const id of list) {
          const r = await vaultFor(vaults, id).healthSnapshot(id, now).catch(() => null)
          if (r?.ok) out.push({ tenantId: id, s: r.value })
          else if (r?.refused !== "TENANT_NOT_PROVISIONED") missed.push(id)
        }
        return missed
      }
      // A one-off error (deploy, eviction) is gone on the second pass.
      const unreachable = await read(await read(ids.map((x) => x.id)))
      if (unreachable.length) emit("tenant.object", { outcome: "unreachable" }, { tenants: unreachable.length }, { env: env.GX_ENV, severity: "error", now })
      return { out, unreachable }
    })())
  return { snapshots: async () => (await load()).out, unreachable: async () => (await load()).unreachable }
}

export async function runChecks(env: AlertEnv, now = Date.now(), fetchImpl: typeof fetch = fetch) {
  const results: { key: string; outcome: string }[] = []
  const ctx: CheckCtx = { ...snapshotLoader(env, now), fetchImpl }
  const failed: string[] = []
  for (const check of CHECKS) {
    try {
      const alert = await check(env, now, ctx)
      if (alert) results.push({ key: alert.key, outcome: await sendAlert(env, alert, now, fetchImpl) })
    } catch (err) {
      // One failing check never stops the others.
      const name = check.name || "check"
      failed.push(name)
      results.push({ key: name, outcome: "error" })
      emit("alert.fired", { alert: "check_failed" }, { check: name, error: err }, { severity: "error", env: env.GX_ENV, now })
    }
  }
  // A check that crashes would otherwise watch nothing in silence. One message for all of them, with their names only; when
  // D1 itself is down this one cannot be claimed either, and the log lines above are what is left.
  if (failed.length) {
    const alert: Alert = { key: "check_failed", severity: "error", text: `Pemeriksaan otomatis gagal dijalankan: ${failed.join(", ")}. Selama gagal, masalah yang diawasi pemeriksaan itu tidak terlihat. Periksa log alert.fired.` }
    results.push({ key: alert.key, outcome: await sendAlert(env, alert, now, fetchImpl).catch(() => "error") })
  }
  return results
}
