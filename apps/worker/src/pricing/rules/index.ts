// Discount rules (TASK-207, PR-11, spec 02 §2.1, DEC-325). D1 control plane: Super Admin
// sets `assigned_bps` per gerai × service within the courier band (platform fallback); the Mengantar team applies it;
// a verifier compares it with the observed discount on estimates (+15/+60/+120 min, then daily, plus every quote).
// Customers always pay the publish tariff; nothing here is exposed to a customer or cashier DTO.
import { bandForCourier, isAssignedBpsAllowed, nextVerificationState, parseDiscountBand, verificationCheckAt, type DiscountBand, type VerificationState } from "@gx/domain/money"
import type { ObservedRate } from "../../do/gerai-vault"
import { observedCargoBps, observedRegularBps } from "../quote/engine"
import { auditStatement } from "../../api/owner"
import { AppError } from "../../http/envelope"
import { sendAlert } from "../../telemetry/alerts"
import { DEMO_TENANT_ID } from "../../demo/constants"
import { causeOf, discountCause, discountCounts, OPEN_RULES, REQUESTABLE_CAUSES, type CauseInput } from "./causes"

export { discountCause, discountCounts, type DiscountCause } from "./causes"

export interface PlatformPolicy extends DiscountBand {
  applySlaMinutes: number
}

export interface PartnerSchedule {
  masterDiscountBps: number
  extraPromoBps: number
  extraPromoNote: string | null
  platformMarginBps: number
  targetGeraiBps: number
}

export interface RuleRow {
  tenant_id: string
  service_code: string
  courier_code: string
  service_class: "regular" | "cargo"
  assigned_bps: number
  effective_from: number
  apply_channel: "mengantar_team" | "partner_api"
  requested_at: number
  request_sent_at: number | null
  applied_at: number | null
  verified_at: number | null
  verification_state: VerificationState
  observed_bps: number | null
  observed_at: number | null
  flat_discount_idr: number | null
  is_offered: number | null
  next_check_at: number | null
  check_step: number
  alerted_at: number | null
  updated_at: number
  updated_by: string | null
}

/** Every column the code reads; `cashback_bps` is retired (DEC-325) and stays in D1 only. */
export const RULE_COLS = ["tenant_id", "service_code", "courier_code", "service_class", "assigned_bps", "effective_from", "apply_channel", "requested_at", "request_sent_at", "applied_at", "verified_at", "verification_state", "observed_bps", "observed_at", "flat_discount_idr", "is_offered", "next_check_at", "check_step", "alerted_at", "updated_at", "updated_by"] as const
const ruleCols = (alias = "") => RULE_COLS.map((c) => alias + c).join(", ")

export async function platformPolicy(db: D1Database): Promise<PlatformPolicy> {
  const r = await db.prepare("SELECT default_discount_bps, min_discount_bps, max_discount_bps, apply_sla_minutes FROM platform_pricing_policy WHERE id = 1").first<{ default_discount_bps: number; min_discount_bps: number; max_discount_bps: number; apply_sla_minutes: number }>()
  if (!r) throw new Error("platform_pricing_policy row missing")
  return { defaultBps: r.default_discount_bps, minBps: r.min_discount_bps, maxBps: r.max_discount_bps, applySlaMinutes: r.apply_sla_minutes }
}

export async function courierBands(db: D1Database): Promise<Map<string, DiscountBand>> {
  const rows = (await db.prepare("SELECT courier_code, default_discount_bps, min_discount_bps, max_discount_bps FROM courier_discount_policy").all<{ courier_code: string; default_discount_bps: number; min_discount_bps: number; max_discount_bps: number }>()).results
  return new Map(rows.map((r) => [r.courier_code, { defaultBps: r.default_discount_bps, minBps: r.min_discount_bps, maxBps: r.max_discount_bps }]))
}

export async function partnerSchedules(db: D1Database): Promise<Map<string, PartnerSchedule>> {
  const rows = (
    await db
      .prepare("SELECT courier_code, master_discount_bps, extra_promo_bps, extra_promo_note, platform_margin_bps FROM partner_discount_schedule")
      .all<{ courier_code: string; master_discount_bps: number; extra_promo_bps: number; extra_promo_note: string | null; platform_margin_bps: number }>()
  ).results
  return new Map(
    rows.map((r) => [
      r.courier_code,
      {
        masterDiscountBps: r.master_discount_bps,
        extraPromoBps: r.extra_promo_bps,
        extraPromoNote: r.extra_promo_note,
        platformMarginBps: r.platform_margin_bps,
        targetGeraiBps: Math.max(0, r.master_discount_bps - r.platform_margin_bps),
      },
    ]),
  )
}

/**
 * Gives a newly approved gerai a rule at the courier default (platform default when the courier has no band) for every
 * active service, state `belum_diterapkan`. Part of the approval batch and guarded by THIS approval (its
 * `decision_nonce`), so a lost race or a repeated call seeds nothing; existing rules are kept.
 */
export function seedRulesOnApproval(env: Env, input: { tenantId: string; applicationId: string; nonce: string; now: number; defaultBps: number }): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, effective_from, apply_channel,
       requested_at, verification_state, next_check_at, check_step, updated_at, updated_by)
     SELECT ?1, c.service_code, c.courier_code, c.service_class, COALESCE(p.default_discount_bps, ?2), ?3, 'mengantar_team', ?3, 'belum_diterapkan', ?4, 0, ?3, 'system'
     FROM courier_service_catalog c LEFT JOIN courier_discount_policy p ON p.courier_code = c.courier_code
     WHERE c.is_active = 1 AND (SELECT decision_nonce FROM tenant_applications WHERE id = ?5) = ?6
     ON CONFLICT(tenant_id, service_code) DO NOTHING`,
  ).bind(input.tenantId, input.defaultBps, input.now, verificationCheckAt(input.now, 0), input.applicationId, input.nonce)
}

/** Rules of one gerai with the band and DEC-256 partner master schedule that apply to each. */
export async function listRules(env: Env, tenantId: string) {
  const [policy, bands, schedules, rows, tenant] = await Promise.all([
    platformPolicy(env.DB),
    courierBands(env.DB),
    partnerSchedules(env.DB),
    env.DB.prepare(
      `SELECT ${ruleCols("r.")}, c.display_name, c.courier_name, o.onboarding_state FROM tenant_discount_rules r
       JOIN courier_service_catalog c ON c.service_code = r.service_code AND c.is_active = 1
       LEFT JOIN tenant_onboarding o ON o.tenant_id = r.tenant_id
       WHERE r.tenant_id = ? ORDER BY c.sort_order`,
    )
      .bind(tenantId)
      .all<RuleRow & { display_name: string; courier_name: string; onboarding_state: string | null }>(),
    env.DB.prepare("SELECT id, name, slug, status FROM tenants WHERE id = ?").bind(tenantId).first<{ id: string; name: string; slug: string; status: string }>(),
  ])
  if (!tenant) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
  return {
    tenant,
    applySlaMinutes: policy.applySlaMinutes,
    items: rows.results.map((r) => ({
      ...r,
      cause: causeOf({ ...r, extra_promo_bps: r.service_class === "regular" ? (schedules.get(r.courier_code)?.extraPromoBps ?? null) : null }),
      band: bandForCourier(bands.get(r.courier_code), policy),
      schedule: schedules.get(r.courier_code) ?? null,
    })),
  }
}

function outOfBand(band: DiscountBand): AppError {
  // Indonesian copy: a comma decimal (12,5%).
  const pct = (bps: number) => (bps / 100).toLocaleString("id-ID")
  return new AppError(422, "DISCOUNT_OUT_OF_BAND", `Diskon harus antara ${pct(band.minBps)}% dan ${pct(band.maxBps)}%.`, { assignedBps: `Isi ${pct(band.minBps)}–${pct(band.maxBps)}%.` })
}

/** Super Admin edit (route requires recent TOTP + reason). Resets verification to `belum_diterapkan`. The band is checked
 *  again inside the `UPDATE`, so a ceiling lowered after the read holds, and only a save that wrote has an audit row. */
export async function updateRule(env: Env, input: { tenantId: string; serviceCode: string; assignedBps: unknown; actorId: string; reason: string; now: number }) {
  const read = async () => {
    const [policy, bands, rule] = await Promise.all([
      platformPolicy(env.DB),
      courierBands(env.DB),
      env.DB.prepare(`SELECT ${ruleCols()} FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = ?`).bind(input.tenantId, input.serviceCode).first<RuleRow>(),
    ])
    return rule && { rule, band: bandForCourier(bands.get(rule.courier_code), policy) }
  }
  const before = await read()
  if (!before) throw new AppError(404, "RULE_NOT_FOUND", "Aturan tarif tidak ditemukan.")
  const cur = before.rule
  const assigned = input.assignedBps
  if (typeof assigned !== "number" || !isAssignedBpsAllowed(assigned, before.band)) throw outOfBand(before.band)
  const changedDiscount = assigned !== cur.assigned_bps
  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE tenant_discount_rules SET assigned_bps = ?1, effective_from = ?2, updated_at = MAX(updated_at + 1, ?2), updated_by = ?3,
         requested_at = CASE WHEN ?4 THEN ?2 ELSE requested_at END,
         request_sent_at = CASE WHEN ?4 THEN NULL ELSE request_sent_at END,
         applied_at = CASE WHEN ?4 THEN NULL ELSE applied_at END,
         verified_at = CASE WHEN ?4 THEN NULL ELSE verified_at END,
         verification_state = CASE WHEN ?4 THEN 'belum_diterapkan' ELSE verification_state END,
         next_check_at = CASE WHEN ?4 THEN ?5 ELSE next_check_at END,
         check_step = CASE WHEN ?4 THEN 0 ELSE check_step END,
         alerted_at = CASE WHEN ?4 THEN NULL ELSE alerted_at END
       WHERE tenant_id = ?6 AND service_code = ?7 AND updated_at = ?8
         AND EXISTS (SELECT 1 FROM platform_pricing_policy p LEFT JOIN courier_discount_policy c ON c.courier_code = tenant_discount_rules.courier_code
           WHERE p.id = 1 AND ?1 BETWEEN COALESCE(c.min_discount_bps, p.min_discount_bps) AND COALESCE(c.max_discount_bps, p.max_discount_bps))`,
    ).bind(assigned, input.now, input.actorId, changedDiscount ? 1 : 0, verificationCheckAt(input.now, 0), input.tenantId, input.serviceCode, cur.updated_at),
    auditStatement(env, {
      actorId: input.actorId,
      action: "pricing.rule_update",
      targetType: "tenant_discount_rule",
      targetId: `${input.tenantId}:${input.serviceCode}`,
      tenantId: input.tenantId,
      reason: input.reason,
      metadata: { from: { assignedBps: cur.assigned_bps }, to: { assignedBps: assigned } },
      now: input.now,
      onlyIfChanged: true,
    }),
  ])
  if ((res[0]?.meta.changes ?? 0) !== 1) {
    const now = await read()
    if (now && now.rule.updated_at === cur.updated_at && !isAssignedBpsAllowed(assigned, now.band)) throw outOfBand(now.band)
    throw new AppError(409, "RULE_CHANGED", "Aturan baru saja diubah orang lain. Muat ulang lalu coba lagi.")
  }
  return env.DB.prepare(`SELECT ${ruleCols()} FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = ?`).bind(input.tenantId, input.serviceCode).first<RuleRow>()
}

const MARK_LIMIT = 500

/**
 * `Tandai Sudah Dikirim` for a set of rules. Only a rule Mengantar can correct is marked (its value was read and
 * differs, on a Partner seller); `resend` renews the date of one that was sent before. The audit row, written in the
 * same batch, names the rules really marked.
 */
export async function markRequested(env: Env, input: { keys: Array<{ tenantId: string; serviceCode: string }>; resend?: boolean; actorId: string; reason: string; now: number }): Promise<{ marked: number; skipped: number }> {
  if (!Array.isArray(input.keys) || input.keys.length === 0 || input.keys.length > MARK_LIMIT) throw new AppError(422, "INVALID_INPUT", `Pilih 1 sampai ${MARK_LIMIT} diskon yang sudah diminta.`)
  const asked = new Map(input.keys.map((k) => [`${String(k?.tenantId)}|${String(k?.serviceCode)}`, [String(k?.tenantId), String(k?.serviceCode)]]))
  const rows = (
    await env.DB.prepare(
      `SELECT r.tenant_id, r.service_code, r.updated_at, r.assigned_bps, r.observed_bps, r.is_offered, r.request_sent_at, o.onboarding_state, p.extra_promo_bps FROM ${OPEN_RULES}
         AND (r.tenant_id, r.service_code) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?1))`,
    )
      .bind(JSON.stringify([...asked.values()]))
      .all<CauseInput & { tenant_id: string; service_code: string; updated_at: number; request_sent_at: number | null }>()
  ).results
  const eligible = rows.filter((r) => REQUESTABLE_CAUSES.includes(discountCause(r)) && (input.resend === true || r.request_sent_at === null))
  // Read and write are two steps: an edit in between (`updated_at`) or a check that settled the rule keeps it unmarked.
  const chosen = JSON.stringify(eligible.map((r) => [r.tenant_id, r.service_code, r.updated_at]))
  const inChosen = "(tenant_id, service_code, updated_at) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?1))"
  const res = await env.DB.batch([
    env.DB.prepare(`UPDATE tenant_discount_rules SET request_sent_at = ?2 WHERE ${inChosen} AND verification_state != 'sesuai' AND (?3 = 1 OR request_sent_at IS NULL)`).bind(chosen, input.now, input.resend === true ? 1 : 0),
    env.DB.prepare(
      `INSERT INTO audit_logs (id, at, actor_type, actor_id, action, target_type, reason, metadata_json)
       SELECT ?3, ?2, 'super_admin', ?4, 'pricing.request_sent', 'tenant_discount_rule', ?5,
              json_object('count', COUNT(*), 'resend', json(?6), 'keys', json_group_array(tenant_id || ':' || service_code))
       FROM tenant_discount_rules WHERE ${inChosen} AND request_sent_at = ?2`,
    ).bind(chosen, input.now, crypto.randomUUID(), input.actorId, input.reason, input.resend === true ? "true" : "false"),
  ])
  const marked = res[0]!.meta.changes ?? 0
  return { marked, skipped: asked.size - marked }
}

export const REQUEST_LIST_LIMIT = 5000

export interface RequestRow extends CauseInput {
  tenant_id: string
  tenant_name: string
  slug: string
  service_code: string
  service_class: "regular" | "cargo"
  display_name: string
  courier_code: string
  verification_state: VerificationState
  observed_at: number | null
  requested_at: number
  request_sent_at: number | null
  seller_id: string | null
  cause: ReturnType<typeof discountCause>
}

/** Open rules (not yet `sesuai`) with the reason, oldest first; the CSV uses the same rows. `counts` covers all of them. */
export async function requestList(env: Env) {
  const [rows, counts] = await Promise.all([
    env.DB.prepare(
      `SELECT r.tenant_id, t.name AS tenant_name, t.slug, r.service_code, r.service_class, c.display_name, r.courier_code, r.assigned_bps, r.observed_bps, r.is_offered, r.observed_at,
              r.verification_state, r.requested_at, r.request_sent_at, o.onboarding_state, o.seller_id, p.extra_promo_bps
       FROM ${OPEN_RULES}
       ORDER BY r.requested_at, t.name, c.sort_order LIMIT ${REQUEST_LIST_LIMIT}`,
    ).all<Omit<RequestRow, "cause">>(),
    discountCounts(env.DB),
  ])
  const total = Object.values(counts.causes).reduce((n, x) => n + x, 0)
  return { items: rows.results.map((r): RequestRow => ({ ...r, cause: discountCause(r) })), total: Math.max(total, rows.results.length), counts: counts.causes, work: counts.work }
}

const CAUSE_LABEL: Record<RequestRow["cause"], string> = {
  akun_sendiri: "Akun sendiri",
  belum_terhubung: "Gerai belum terhubung",
  tidak_dilayani: "Tidak dilayani di titik jemput",
  belum_terbaca: "Belum pernah terbaca",
  promo_ekstra: "Termasuk promo ekstra",
  lebih_rendah: "Lebih rendah",
  lebih_tinggi: "Lebih tinggi",
  menunggu_cek: "Menunggu cek",
}

export function requestListCsv(rows: RequestRow[]): string {
  const head = ["gerai", "alamat_gerai", "kode_layanan", "layanan", "diskon_diminta_persen", "diskon_teramati_persen", "status", "diminta_pada", "seller_id", "penyebab", "dibaca_pada", "dikirim_pada"]
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v)
    // Neutralise spreadsheet formulas and quote every field.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
    return `"${safe.replace(/"/g, '""')}"`
  }
  const pct = (bps: number | null) => (typeof bps === "number" ? (bps / 100).toFixed(2) : "")
  const at = (ms: number | null) => (ms === null ? "" : new Date(ms).toISOString())
  const label: Record<string, string> = { belum_diterapkan: "Belum diterapkan", sesuai: "Sesuai", selisih: "Selisih" }
  const lines = rows.map((r) =>
    [r.tenant_name, r.slug, r.service_code, r.display_name, pct(r.assigned_bps), pct(r.observed_bps), label[r.verification_state] ?? "", at(r.requested_at), r.seller_id, CAUSE_LABEL[r.cause], at(r.observed_at), at(r.request_sent_at)].map(esc).join(","),
  )
  return [head.join(","), ...lines].join("\r\n") + "\r\n"
}

/** Platform and per-courier policy edits (`Aturan Diskon`), TOTP + reason. A band change never rewrites gerai rules. */
export async function updatePlatformPolicy(env: Env, input: { band: unknown; applySlaMinutes: unknown; actorId: string; reason: string; now: number }) {
  const b = input.band as { defaultBps: unknown; minBps: unknown; maxBps: unknown }
  const band = parseDiscountBand(b ?? {})
  const sla = input.applySlaMinutes
  if (!band) throw new AppError(422, "INVALID_BAND", "Batas diskon tidak valid: minimum ≤ default ≤ maksimum, 0–100%.")
  if (typeof sla !== "number" || !Number.isSafeInteger(sla) || sla < 1 || sla > 7 * 24 * 60) throw new AppError(422, "INVALID_SLA", "Waktu penerapan tidak valid.")
  await env.DB.batch([
    // The audit row reads `from` inside this batch, so it names what this save replaced, whatever another admin saved a
    // moment before (TASK-858).
    env.DB.prepare(
      `INSERT INTO audit_logs (id, at, actor_type, actor_id, tenant_id, action, target_type, target_id, reason, metadata_json)
       SELECT ?1, ?2, 'super_admin', ?3, NULL, 'pricing.platform_policy_update', 'platform_pricing_policy', NULL, ?4, json_object(
         'from', json_object('defaultBps', default_discount_bps, 'minBps', min_discount_bps, 'maxBps', max_discount_bps, 'applySlaMinutes', apply_sla_minutes),
         'to', json(?5))
       FROM platform_pricing_policy WHERE id = 1`,
    ).bind(crypto.randomUUID(), input.now, input.actorId, input.reason, JSON.stringify({ ...band, applySlaMinutes: sla })),
    // First, while the old minimum is still stored: every band that follows its rule takes the new minimum, and a
    // courier with a rule but no band gets one, so the platform ceiling never applies to it. A hand-made band stays.
    // lazy: "follows its rule" is read from the values. A `Batas Khusus` that changes only the minimum (lower, higher or pinned at the rule) and equals the
    // band of the rule under some platform minimum moves with it (floor only, the ceiling is the rule's either way).
    // Upgrade: a `follows_rule` column on `courier_discount_policy`.
    env.DB.prepare(
      `INSERT INTO courier_discount_policy (courier_code, default_discount_bps, min_discount_bps, max_discount_bps, updated_at, updated_by)
       SELECT s.courier_code, ${TARGET}, MIN(?1, ${TARGET}), ${TARGET}, ?2, ?3
       FROM partner_discount_schedule s JOIN platform_pricing_policy p ON p.id = 1
       LEFT JOIN courier_discount_policy c ON c.courier_code = s.courier_code
       WHERE c.courier_code IS NULL
          OR (c.default_discount_bps = ${TARGET} AND c.max_discount_bps = ${TARGET} AND c.min_discount_bps = MIN(p.min_discount_bps, ${TARGET}))
       ${ON_BAND_CONFLICT}`,
    ).bind(band.minBps, input.now, input.actorId),
    env.DB.prepare("UPDATE platform_pricing_policy SET default_discount_bps = ?, min_discount_bps = ?, max_discount_bps = ?, apply_sla_minutes = ?, updated_at = ?, updated_by = ? WHERE id = 1").bind(band.defaultBps, band.minBps, band.maxBps, sla, input.now, input.actorId),
  ])
  return platformPolicy(env.DB)
}

export async function upsertCourierPolicy(env: Env, input: { courierCode: string; band: unknown | null; actorId: string; reason: string; now: number }) {
  const known = await env.DB.prepare("SELECT 1 FROM courier_service_catalog WHERE courier_code = ? LIMIT 1").bind(input.courierCode).first()
  if (!known) throw new AppError(404, "COURIER_NOT_FOUND", "Ekspedisi tidak ditemukan.")
  if (input.band === null) {
    // Back to the courier's own rule. Only a courier without one falls back to the platform band: that band can be
    // above what Mengantar gives (Pos), so dropping the row would open the ceiling.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM courier_discount_policy WHERE courier_code = ?1 AND NOT EXISTS (SELECT 1 FROM partner_discount_schedule WHERE courier_code = ?1)").bind(input.courierCode),
      ruleBandWrite(env, [input.courierCode], input),
      auditStatement(env, { actorId: input.actorId, action: "pricing.courier_policy_reset", targetType: "courier_discount_policy", targetId: input.courierCode, reason: input.reason, now: input.now }),
    ])
    return (await courierBands(env.DB)).get(input.courierCode) ?? null
  }
  const band = parseDiscountBand((input.band ?? {}) as { defaultBps: unknown; minBps: unknown; maxBps: unknown })
  if (!band) throw new AppError(422, "INVALID_BAND", "Batas diskon tidak valid: minimum ≤ default ≤ maksimum, 0–100%.")
  await env.DB.batch([
    bandWrite(env, input.courierCode, band, input),
    auditStatement(env, { actorId: input.actorId, action: "pricing.courier_policy_update", targetType: "courier_discount_policy", targetId: input.courierCode, reason: input.reason, metadata: band, now: input.now }),
  ])
  return band
}

const TARGET = "MAX(0, s.master_discount_bps - s.platform_margin_bps)"
const ON_BAND_CONFLICT = `ON CONFLICT(courier_code) DO UPDATE SET default_discount_bps = excluded.default_discount_bps,
  min_discount_bps = excluded.min_discount_bps, max_discount_bps = excluded.max_discount_bps, updated_at = excluded.updated_at, updated_by = excluded.updated_by`

/** Writes the band that keeps the platform margin (`default = max = master - margin`, `min = MIN(platform min, that)`, DEC-258) for these couriers from the rows stored at commit time, never from an earlier read, so two admins saving at once cannot bring an old ceiling back. */
function ruleBandWrite(env: Env, courierCodes: string[], input: { actorId: string; now: number }): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO courier_discount_policy (courier_code, default_discount_bps, min_discount_bps, max_discount_bps, updated_at, updated_by)
     SELECT s.courier_code, ${TARGET}, MIN(p.min_discount_bps, ${TARGET}), ${TARGET}, ?2, ?3
     FROM partner_discount_schedule s JOIN platform_pricing_policy p ON p.id = 1
     WHERE s.courier_code IN (SELECT value FROM json_each(?1))
     ${ON_BAND_CONFLICT}`,
  ).bind(JSON.stringify(courierCodes), input.now, input.actorId)
}

function bandWrite(env: Env, courierCode: string, band: DiscountBand, input: { actorId: string; now: number }): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO courier_discount_policy (courier_code, default_discount_bps, min_discount_bps, max_discount_bps, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(courier_code) DO UPDATE SET default_discount_bps = ?2, min_discount_bps = ?3, max_discount_bps = ?4, updated_at = ?5, updated_by = ?6`,
  ).bind(courierCode, band.defaultBps, band.minBps, band.maxBps, input.now, input.actorId)
}

const BAND_JSON = "json_object('defaultBps', default_discount_bps, 'minBps', min_discount_bps, 'maxBps', max_discount_bps)"

/** `Est. Margin` is below the rule or negative. A gerai on its own Mengantar account carries no partner margin. */
export const marginSql = (above: "p.master_discount_bps" | "p.master_discount_bps - p.platform_margin_bps") =>
  `r.service_class = 'regular' AND COALESCE(o.onboarding_state, '') != 'byok_connected' AND r.assigned_bps > ${above}`

/**
 * One courier's rule (DEC-256, DEC-325): Mengantar discount, platform margin, and in the same batch the band that
 * follows from them, so a changed master can never leave an old ceiling above it. Gerai rules are not rewritten;
 * `aboveTarget` counts the active gerai services that now sit above the new gerai discount. TOTP + reason + audit.
 */
export async function updatePartnerSchedule(
  env: Env,
  input: { courierCode: string; masterDiscountBps: unknown; extraPromoBps: unknown; extraPromoNote: unknown; platformMarginBps: unknown; actorId: string; reason: string; now: number },
): Promise<{ schedule: PartnerSchedule; band: DiscountBand; aboveTarget: number }> {
  const known = await env.DB.prepare("SELECT 1 FROM courier_service_catalog WHERE courier_code = ? LIMIT 1").bind(input.courierCode).first()
  if (!known) throw new AppError(404, "COURIER_NOT_FOUND", "Ekspedisi tidak ditemukan.")
  const master = input.masterDiscountBps
  const extra = input.extraPromoBps === undefined ? 0 : input.extraPromoBps
  const margin = input.platformMarginBps
  if (typeof master !== "number" || !Number.isSafeInteger(master) || master < 0 || master > 10_000) {
    throw new AppError(422, "INVALID_SCHEDULE", "Diskon Mengantar harus antara 0% dan 100%.")
  }
  if (typeof extra !== "number" || !Number.isSafeInteger(extra) || extra < 0 || extra > 10_000 || master + extra > 10_000) {
    throw new AppError(422, "INVALID_SCHEDULE", "Promo ekstra tidak valid (Diskon Mengantar + promo maksimal 100%).")
  }
  if (typeof margin !== "number" || !Number.isSafeInteger(margin) || margin < 0 || margin > master) {
    throw new AppError(422, "INVALID_SCHEDULE", "Margin GeraiExpress tidak boleh melebihi Diskon Mengantar.")
  }
  const note = typeof input.extraPromoNote === "string" && input.extraPromoNote.trim() ? input.extraPromoNote.trim().slice(0, 200) : null
  const next: PartnerSchedule = { masterDiscountBps: master, extraPromoBps: extra, extraPromoNote: note, platformMarginBps: margin, targetGeraiBps: master - margin }
  const res = await env.DB.batch([
    // First, while the old rule and band are still stored: the audit row reads `from` and the platform minimum inside
    // this batch, so it names what this save replaced and what it stored, whatever another admin saved a moment before.
    env.DB.prepare(
      `INSERT INTO audit_logs (id, at, actor_type, actor_id, tenant_id, action, target_type, target_id, reason, metadata_json)
       SELECT ?1, ?2, 'super_admin', ?3, NULL, 'pricing.partner_schedule_update', 'partner_discount_schedule', ?4, ?5, json_object(
         'from', json_patch(
           COALESCE((SELECT json_object('masterDiscountBps', master_discount_bps, 'extraPromoBps', extra_promo_bps, 'extraPromoNote', extra_promo_note, 'platformMarginBps', platform_margin_bps,
                                        'targetGeraiBps', MAX(0, master_discount_bps - platform_margin_bps)) FROM partner_discount_schedule WHERE courier_code = ?4), '{}'),
           COALESCE((SELECT ${BAND_JSON} FROM courier_discount_policy WHERE courier_code = ?4), '{}')),
         'to', json_object('masterDiscountBps', ?6, 'extraPromoBps', ?7, 'extraPromoNote', ?8, 'platformMarginBps', ?9, 'targetGeraiBps', ?10,
                           'defaultBps', ?10, 'minBps', MIN(p.min_discount_bps, ?10), 'maxBps', ?10))
       FROM platform_pricing_policy p WHERE p.id = 1`,
    ).bind(crypto.randomUUID(), input.now, input.actorId, input.courierCode, input.reason, master, extra, note, margin, next.targetGeraiBps),
    env.DB.prepare(
      `INSERT INTO partner_discount_schedule (courier_code, master_discount_bps, extra_promo_bps, extra_promo_note, platform_margin_bps, updated_at, updated_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(courier_code) DO UPDATE SET
         master_discount_bps = ?2, extra_promo_bps = ?3, extra_promo_note = ?4, platform_margin_bps = ?5, updated_at = ?6, updated_by = ?7`,
    ).bind(input.courierCode, master, extra, note, margin, input.now, input.actorId),
    ruleBandWrite(env, [input.courierCode], input),
    env.DB.prepare("SELECT default_discount_bps, min_discount_bps, max_discount_bps FROM courier_discount_policy WHERE courier_code = ?").bind(input.courierCode),
  ])
  const stored = res[3]?.results[0] as { default_discount_bps: number; min_discount_bps: number; max_discount_bps: number } | undefined
  if (!stored) throw new Error("courier_discount_policy row missing after the rule save")
  const band: DiscountBand = { defaultBps: stored.default_discount_bps, minBps: stored.min_discount_bps, maxBps: stored.max_discount_bps }
  const above = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM tenant_discount_rules r
     JOIN courier_service_catalog c ON c.service_code = r.service_code AND c.is_active = 1
     JOIN tenants t ON t.id = r.tenant_id AND t.status = 'active' AND t.id != ?2
     JOIN partner_discount_schedule p ON p.courier_code = r.courier_code
     LEFT JOIN tenant_onboarding o ON o.tenant_id = r.tenant_id
     WHERE r.courier_code = ?1 AND ${marginSql("p.master_discount_bps - p.platform_margin_bps")}`,
  )
    .bind(input.courierCode, DEMO_TENANT_ID)
    .first<{ n: number }>()
  return { schedule: next, band, aboveTarget: above?.n ?? 0 }
}

/**
 * Applies `courier_discount_policy` bands locked to the Partner Target Gerai from `partner_discount_schedule`
 * (DEC-256, DEC-258):
 *   default = master - margin (e.g. 25% regulars, 10% pos),
 *   min = min(platform.minBps, default) (unlocks pos 10% while keeping 20% floor for regulars),
 *   max = default (locks ceiling at Target Gerai so manual edits never erode the 5% platform margin).
 * Existing tenant rules are never rewritten automatically.
 */
export async function applyScheduleBands(env: Env, input: { actorId: string; reason: string; now: number }): Promise<{ applied: number }> {
  const [schedules, activeCouriers] = await Promise.all([
    partnerSchedules(env.DB),
    env.DB.prepare("SELECT DISTINCT courier_code FROM courier_service_catalog WHERE is_active = 1").all<{ courier_code: string }>(),
  ])
  const codes = activeCouriers.results.map((c) => c.courier_code).filter((c) => schedules.has(c))
  if (codes.length === 0) return { applied: 0 }
  await env.DB.batch([
    ruleBandWrite(env, codes, input),
    // After the write, inside the batch: the row lists the bands as they are stored now.
    env.DB.prepare(
      `INSERT INTO audit_logs (id, at, actor_type, actor_id, tenant_id, action, target_type, target_id, reason, metadata_json)
       SELECT ?1, ?2, 'super_admin', ?3, NULL, 'pricing.courier_policy_preset_apply', 'courier_discount_policy', NULL, ?4,
              json_object('applied', COUNT(*), 'bands', json_group_object(courier_code, ${BAND_JSON}))
       FROM courier_discount_policy WHERE courier_code IN (SELECT value FROM json_each(?5))`,
    ).bind(crypto.randomUUID(), input.now, input.actorId, input.reason, JSON.stringify(codes)),
  ])
  return { applied: codes.length }
}

/**
 * Bulk-applies each courier's effective policy default (`band.defaultBps`) to all active rules of one gerai.
 * Cargo services that already have an observed Mengantar rate <= `band.defaultBps` preserve that live Cargo rate
 * (DEC-258) to avoid false `selisih` alarms. Changed rows reset to `belum_diterapkan`; unchanged rows stay untouched.
 */
export async function applyDefaultBandToTenant(
  env: Env,
  input: { tenantId: string; actorId: string; reason: string; now: number },
): Promise<{ tenantId: string; updated: number; unchanged: number; changes: Array<{ serviceCode: string; fromBps: number; toBps: number }> }> {
  const [tenant, policy, bands, rows] = await Promise.all([
    env.DB.prepare("SELECT id FROM tenants WHERE id = ?").bind(input.tenantId).first<{ id: string }>(),
    platformPolicy(env.DB),
    courierBands(env.DB),
    env.DB.prepare(
      `SELECT r.service_code, r.courier_code, r.service_class, r.assigned_bps, r.observed_bps
       FROM tenant_discount_rules r
       JOIN courier_service_catalog c ON c.service_code = r.service_code
       WHERE r.tenant_id = ? AND c.is_active = 1`,
    )
      .bind(input.tenantId)
      .all<{ service_code: string; courier_code: string; service_class: "regular" | "cargo"; assigned_bps: number; observed_bps: number | null }>(),
  ])
  if (!tenant) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
  const stmts: D1PreparedStatement[] = []
  const changes: Array<{ serviceCode: string; fromBps: number; toBps: number }> = []
  let unchanged = 0
  const nextCheck = verificationCheckAt(input.now, 0)
  for (const r of rows.results) {
    const band = bandForCourier(bands.get(r.courier_code), policy)
    const target =
      r.service_class === "cargo" && r.observed_bps !== null && r.observed_bps >= 0 && r.observed_bps <= band.defaultBps
        ? r.observed_bps
        : band.defaultBps
    if (r.assigned_bps === target) {
      unchanged++
      continue
    }
    changes.push({ serviceCode: r.service_code, fromBps: r.assigned_bps, toBps: target })
    // Preserve `updated_by = 'system'` on unobserved Cargo rows so first-observation Cargo auto-adoption (DEC-258) stays active.
    const nextUpdatedBy = r.service_class === "cargo" && r.observed_bps === null ? "system" : input.actorId
    stmts.push(
      env.DB.prepare(
        `UPDATE tenant_discount_rules
         SET assigned_bps = ?1, effective_from = ?2, updated_at = MAX(updated_at + 1, ?2), updated_by = ?3,
             requested_at = ?2, request_sent_at = NULL, applied_at = NULL, verified_at = NULL,
             verification_state = 'belum_diterapkan', next_check_at = ?4, check_step = 0, alerted_at = NULL
         WHERE tenant_id = ?5 AND service_code = ?6`,
      ).bind(target, input.now, nextUpdatedBy, nextCheck, input.tenantId, r.service_code),
    )
  }
  stmts.push(
    auditStatement(env, {
      actorId: input.actorId,
      action: "pricing.rule_bulk_preset",
      targetType: "tenant",
      targetId: input.tenantId,
      tenantId: input.tenantId,
      reason: input.reason,
      metadata: { updated: changes.length, unchanged, changes },
      now: input.now,
    }),
  )
  await env.DB.batch(stmts)
  return { tenantId: input.tenantId, updated: changes.length, unchanged, changes }
}

/** Observed discount per service class (regular: `discountPercent` or `discount/price`, null on a flat rate; cargo: `cargoDiscount/cargoPrice` or percent). */
export function observedBpsOf(
  serviceClass: "regular" | "cargo",
  rate: Pick<
    ObservedRate,
    "price" | "discount" | "discountPercent" | "discountExtra" | "discountExtraPercent" | "cargoPrice" | "cargoDiscount" | "cargoDiscountPercent" | "cargoDiscountExtra" | "cargoDiscountExtraPercent" | "flat"
  >,
): number | null {
  if (serviceClass === "cargo") return observedCargoBps(rate)
  return rate.flat ? null : observedRegularBps(rate)
}

/**
 * What a probe (`observeRates`) says about one service. A service refused on every route still carries the percentage
 * Mengantar declares for it (J&T ECO: 10 %): that is the account's figure, there is no price to compare it with.
 */
function readingOf(serviceClass: "regular" | "cargo", rate: ObservedRate | undefined): { bps: number | null; flatIdr?: number | null; offered?: boolean } {
  if (!rate) return { bps: null }
  const flatIdr = flatOf(serviceClass, rate)
  if (!rate.unsupported) return { bps: observedBpsOf(serviceClass, rate), flatIdr, offered: true }
  if (rate.offered !== false) return { bps: null, flatIdr }
  const pct = serviceClass === "cargo" ? (rate.cargoDiscountPercent ?? 0) + (rate.cargoDiscountExtraPercent ?? 0) : (rate.discountPercent ?? 0) + (rate.discountExtraPercent ?? 0)
  return { bps: pct > 0 && pct <= 100 ? Math.round(pct * 100) : null, flatIdr, offered: false }
}

/** The flat-rate amount of a probe (`observeRates`) for one service; undefined = the probe did not answer it. */
const flatOf = (serviceClass: "regular" | "cargo", rate: ObservedRate | undefined) => (rate && !rate.unsupported && serviceClass === "regular" ? (rate.flatDiscountIdr ?? null) : undefined)

/**
 * Apply one estimate's observations to the gerai's rules (scheduled check, immediate onboarding check, or a quote):
 * two reads and one batch however many services the estimate covers. Returns the state per service with a rule.
 * - Unmodified system-seeded Cargo rules (`service_class = 'cargo'`, `updated_by = 'system'`, `belum_diterapkan`)
 *   adopt the first valid `observedBps <= assigned_bps` as `sesuai` (DEC-258) so Mengantar's dynamic 5%–20% Cargo
 *   discounts never raise false `selisih` alarms, while still alerting if Cargo exceeds the ceiling or drifts later.
 * - All other observations follow spec 02 §2.1 strictly without rewriting `assigned_bps`.
 */
export async function recordObservations(env: Env, batch: { tenantId: string; observed: Array<{ serviceCode: string; bps: number | null; /** Undefined: not read, the stored amount stays. */ flatIdr?: number | null; /** Undefined: not told; a value from a quote means it is. */ offered?: boolean }>; now: number; scheduled: boolean }): Promise<Map<string, VerificationState>> {
  const states = new Map<string, VerificationState>()
  if (!batch.observed.length) return states
  const [rules, policy] = await Promise.all([
    env.DB.prepare(`SELECT ${ruleCols()} FROM tenant_discount_rules WHERE tenant_id = ?`).bind(batch.tenantId).all<RuleRow>(),
    platformPolicy(env.DB),
  ])
  const byService = new Map(rules.results.map((r) => [r.service_code, r]))
  const writes = batch.observed.flatMap((o) => {
    const rule = byService.get(o.serviceCode)
    return rule ? [observationWrite(env, rule, policy, { tenantId: batch.tenantId, serviceCode: o.serviceCode, observedBps: o.bps, flatIdr: o.flatIdr, offered: o.offered, now: batch.now, scheduled: batch.scheduled })] : []
  })
  if (!writes.length) return states
  const res = await env.DB.batch(writes.map((w) => w.stmt))
  for (const [i, w] of writes.entries()) {
    // A rule edited meanwhile (optimistic lock lost): this observation belongs to the old rule — no state.
    const applied = (res[i]!.meta.changes ?? 0) === 1
    states.set(w.rule.service_code, applied ? w.next : w.rule.verification_state)
  }
  return states
}

type ObservationWrite = { rule: RuleRow; stmt: D1PreparedStatement; next: VerificationState }

function observationWrite(env: Env, rule: RuleRow, policy: PlatformPolicy, input: { tenantId: string; serviceCode: string; observedBps: number | null; flatIdr?: number | null; offered?: boolean; now: number; scheduled: boolean }): ObservationWrite {
  const autoAdoptCargo =
    rule.service_class === "cargo" &&
    rule.updated_by === "system" &&
    rule.verified_at === null &&
    rule.verification_state !== "sesuai" &&
    input.observedBps !== null &&
    Number.isSafeInteger(input.observedBps) &&
    input.observedBps >= 0 &&
    input.observedBps <= rule.assigned_bps

  if (autoAdoptCargo && input.observedBps !== null) {
    const nextDaily = input.now + 24 * 3600_000
    const nextStep = Math.max(rule.check_step, 3)
    const stmt = env.DB.prepare(
      `UPDATE tenant_discount_rules
       SET assigned_bps = ?1, observed_bps = ?1, observed_at = ?2, verified_at = ?2,
           applied_at = COALESCE(applied_at, ?2), verification_state = 'sesuai',
           effective_from = CASE WHEN assigned_bps != ?1 THEN ?2 ELSE effective_from END,
           next_check_at = ?3, check_step = ?4, alerted_at = NULL, request_sent_at = NULL, is_offered = COALESCE(?8, is_offered),
           updated_at = MAX(updated_at + 1, ?2)
       WHERE tenant_id = ?5 AND service_code = ?6 AND updated_at = ?7 AND updated_by = 'system' AND verified_at IS NULL AND verification_state != 'sesuai'`,
    )
      .bind(input.observedBps, input.now, nextDaily, nextStep, input.tenantId, input.serviceCode, rule.updated_at, input.offered === undefined ? null : Number(input.offered))
    return { rule, stmt, next: "sesuai" }
  }

  const next = nextVerificationState({ state: rule.verification_state, assignedBps: rule.assigned_bps, observedBps: input.observedBps, requestedAt: rule.requested_at, now: input.now, applySlaMinutes: policy.applySlaMinutes })
  const becameSesuai = next === "sesuai" && rule.verification_state !== "sesuai"
  // A late cron run skips the checks already in the past (catch-up), so one run never schedules a past time.
  let step = rule.check_step
  if (input.scheduled) {
    do step++
    while (verificationCheckAt(rule.requested_at, step) <= input.now)
  } else if (becameSesuai) {
    step = Math.max(step, 3)
  }
  const nextCheck = input.scheduled
    ? verificationCheckAt(rule.requested_at, step)
    : becameSesuai
      ? input.now + 24 * 3600_000
      : rule.next_check_at
  // A settled rule has no open request. One that drifts after `sesuai` is a new gap: it can be requested again.
  const newRequest = next !== rule.verification_state && (next === "sesuai" || rule.verification_state === "sesuai")
  // `alerted_at` NULL = `announceMismatches` still has to tell the operator: any change of state, or the first value read
  // for a rule that was announced as unread.
  const announceAgain = next !== rule.verification_state || (rule.observed_bps === null && input.observedBps !== null)
  const stmt = env.DB.prepare(
    `UPDATE tenant_discount_rules SET verification_state = ?1, observed_bps = COALESCE(?2, observed_bps), observed_at = CASE WHEN ?2 IS NULL THEN observed_at ELSE ?3 END,
       verified_at = CASE WHEN ?4 THEN ?3 ELSE verified_at END, applied_at = CASE WHEN ?4 AND applied_at IS NULL THEN ?3 ELSE applied_at END,
       next_check_at = ?5, check_step = ?6, alerted_at = CASE WHEN ?7 THEN NULL ELSE alerted_at END,
       request_sent_at = CASE WHEN ?11 THEN NULL ELSE request_sent_at END,
       flat_discount_idr = CASE WHEN ?12 THEN ?13 ELSE flat_discount_idr END,
       is_offered = COALESCE(?14, is_offered)
     WHERE tenant_id = ?8 AND service_code = ?9 AND updated_at = ?10`,
  )
    .bind(next, input.observedBps, input.now, becameSesuai ? 1 : 0, nextCheck, step, announceAgain ? 1 : 0, input.tenantId, input.serviceCode, rule.updated_at, newRequest ? 1 : 0, input.flatIdr === undefined ? 0 : 1, input.flatIdr ?? null, input.offered === undefined ? null : Number(input.offered))
  return { rule, stmt, next }
}

/**
 * One `discount_selisih` alert for every open gap nobody was told about (`alerted_at` NULL), after each verifier run.
 * A rule counts as announced only when the alert left (`sent`, or `logged` without a webhook): a suppressed or failed
 * one is tried again by the next run, and so is a drift found by a quote.
 */
export async function announceMismatches(env: Env, now: number): Promise<void> {
  const rows = (
    await env.DB.prepare(`SELECT r.tenant_id, r.service_code, r.assigned_bps, r.observed_bps, r.is_offered, o.onboarding_state, p.extra_promo_bps FROM ${OPEN_RULES} AND r.verification_state = 'selisih' AND r.alerted_at IS NULL`).all<CauseInput & { tenant_id: string; service_code: string }>()
  ).results.map((r) => ({ ...r, cause: discountCause(r) }))
  // A gerai that is not connected has no discount to read yet: its registration is reported on its own, and its rules
  // stay unannounced so that a gap found after it connects is still told.
  const open = rows.filter((r) => r.cause === "lebih_rendah" || r.cause === "belum_terbaca" || r.cause === "lebih_tinggi")
  if (!open.length) return
  const of = (cause: string) => open.filter((r) => r.cause === cause)
  const lower = of("lebih_rendah")
  const unread = of("belum_terbaca").length
  const higher = of("lebih_tinggi").length
  const parts = [
    lower.length ? `${lower.length} diskon di ${new Set(lower.map((r) => r.tenant_id)).size} gerai lebih rendah dari yang diminta` : null,
    unread ? `${unread} ${lower.length ? "" : "diskon "}belum terbaca` : null,
    higher ? `${higher} ${lower.length || unread ? "" : "diskon "}lebih tinggi` : null,
  ].filter(Boolean)
  const outcome = await sendAlert(env, { key: "discount_selisih", severity: "warn", text: `${parts.join(", ")}. Buka Diskon Ongkir › Permintaan.` }, now)
  if (outcome !== "sent" && outcome !== "logged") return
  await env.DB.prepare(
    `UPDATE tenant_discount_rules SET alerted_at = ?1 WHERE verification_state = 'selisih' AND alerted_at IS NULL
       AND (tenant_id, service_code) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?2))`,
  )
    .bind(now, JSON.stringify(open.map((r) => [r.tenant_id, r.service_code])))
    .run()
}

/**
 * Immediate best-effort discount check right after a Partner seller becomes `connected` (DEC-258).
 * Does not advance the `+15/+60/+120 min` SLA schedule for mismatched services, flips matching services immediately to
 * `sesuai` (daily drift cadence), and lets unmodified Cargo services <= ceiling adopt live Mengantar rates.
 */
export async function verifyTenantDiscountsNow(env: Env, tenantId: string, now: number): Promise<{ observed: number }> {
  const { vaultFor } = await import("../../do/gerai-vault/stub")
  const vault = vaultFor(env, tenantId)
  const [rulesRes, outlet, appRow] = await Promise.all([
    env.DB.prepare("SELECT service_code, service_class FROM tenant_discount_rules WHERE tenant_id = ?")
      .bind(tenantId)
      .all<{ service_code: string; service_class: "regular" | "cargo" }>(),
    vault.defaultOutlet(tenantId).catch(() => null),
    env.DB.prepare("SELECT json_extract(outlet_json, '$.areaId') AS area_id FROM tenant_applications WHERE tenant_id = ? AND state = 'approved' ORDER BY created_at DESC LIMIT 1")
      .bind(tenantId)
      .first<{ area_id: string | null }>(),
  ])
  if (rulesRes.results.length === 0) return { observed: 0 }
  const areaId = (outlet?.ok ? outlet.value?.areaId : null) ?? appRow?.area_id ?? null
  if (!areaId) return { observed: 0 }
  const ratesRes = await vault.observeRates(tenantId, areaId).catch(() => null)
  if (!ratesRes?.ok) return { observed: 0 }
  const observed: Array<{ serviceCode: string; bps: number | null; flatIdr?: number | null; offered?: boolean }> = []
  for (const rule of rulesRes.results) {
    const read = readingOf(rule.service_class, ratesRes.value[rule.service_code])
    if (read.bps !== null || read.offered === false) observed.push({ serviceCode: rule.service_code, ...read })
  }
  await recordObservations(env, { tenantId, observed, now, scheduled: false })
  return { observed: observed.filter((o) => o.bps !== null).length }
}

/** Why a check could not read a service, in the operator's words. */
const UNREAD_REASON: Record<string, string> = {
  NO_KEY: "Kunci belum ada",
  KEY_REJECTED: "API key ditolak Mengantar",
  PROVIDER_ERROR: "Mengantar belum menjawab",
  NO_AREA: "Titik jemput belum diatur",
  NOT_OFFERED: "Layanan tidak ditawarkan di rute uji",
  NOT_SERVED: "Tidak dilayani di titik jemput",
  FLAT_ONLY: "Hanya tarif flat di rute uji",
}
const unreadReason = (code: string) => UNREAD_REASON[code] ?? "Data gerai sedang diperbarui"
/** Gerai the verifier may read: active, and never the demo gerai (its rates are simulated). */
const VERIFIABLE = `t.status = 'active' AND t.id != '${DEMO_TENANT_ID}'`

export interface VerifierRun {
  /** Gerai whose check finished. One that failed half-way stays due, so it is in the backlog instead. */
  tenants: number
  observed: number
  /** Active services of the checked gerai without a discount from Mengantar, with the reason. */
  unread: Array<{ tenantId: string; serviceCode: string; name: string; reason: string }>
}

/** Gerai still waiting for a check that is already due; the 5-minute cron continues with them. */
export async function verifierBacklog(env: Env, now: number): Promise<number> {
  const r = await env.DB.prepare(`SELECT COUNT(DISTINCT r.tenant_id) AS n FROM tenant_discount_rules r JOIN tenants t ON t.id = r.tenant_id AND ${VERIFIABLE} WHERE r.next_check_at <= ?`).bind(now).first<{ n: number }>()
  return r?.n ?? 0
}

/**
 * Scheduled verifier (cron, every 5 min): for each gerai with due rules, read one `courier=all` estimate through the
 * tenant object (seller key never leaves it) and record the observation per service. Rules of a gerai without an
 * estimate (not connected, fenced key, provider error) still advance their schedule; only the SLA moves them.
 */
export async function runDiscountVerifier(env: Env, now: number, limitTenants = 20, onlyTenantId: string | null = null): Promise<VerifierRun> {
  // `onlyTenantId` (DEC-244 targeted recheck): verify exactly that gerai, never whichever other one is most overdue.
  const due = (
    await env.DB.prepare(
      `SELECT r.tenant_id, MIN(r.next_check_at) AS due, json_extract(a.outlet_json, '$.areaId') AS area_id
       FROM tenant_discount_rules r JOIN tenants t ON t.id = r.tenant_id AND ${VERIFIABLE}
       LEFT JOIN tenant_applications a ON a.tenant_id = r.tenant_id AND a.state = 'approved'
       WHERE r.next_check_at IS NOT NULL AND r.next_check_at <= ?1 AND (?3 IS NULL OR r.tenant_id = ?3) GROUP BY r.tenant_id ORDER BY due LIMIT ?2`,
    )
      .bind(now, limitTenants, onlyTenantId)
      .all<{ tenant_id: string; area_id: string | null }>()
  ).results
  let tenants = 0
  let observed = 0
  const unread: VerifierRun["unread"] = []
  const { vaultFor } = await import("../../do/gerai-vault/stub")
  for (const t of due) {
    // One gerai that throws never stops the check for the others.
    try {
      const rules = (await env.DB.prepare("SELECT r.service_code, r.service_class, c.display_name FROM tenant_discount_rules r LEFT JOIN courier_service_catalog c ON c.service_code = r.service_code AND c.is_active = 1 WHERE r.tenant_id = ? AND r.next_check_at <= ?").bind(t.tenant_id, now).all<{ service_code: string; service_class: "regular" | "cargo"; display_name: string | null }>()).results
      const vault = vaultFor(env, t.tenant_id)
      let areaId = t.area_id
      if (!areaId) {
        const def = await vault.defaultOutlet(t.tenant_id).catch(() => null)
        if (def?.ok && def.value?.areaId) areaId = def.value.areaId
      }
      let rates: Record<string, ObservedRate> | null = null
      let refused = "NO_AREA"
      if (areaId) {
        const r = await vault.observeRates(t.tenant_id, areaId).catch(() => null)
        if (r?.ok) rates = r.value
        else refused = r?.refused ?? "TENANT_NOT_READY"
      }
      const seen = rules.map((rule) => {
        return { serviceCode: rule.service_code, ...readingOf(rule.service_class, rates?.[rule.service_code]) }
      })
      await recordObservations(env, { tenantId: t.tenant_id, observed: seen, now, scheduled: true })
      observed += seen.filter((o) => o.bps !== null).length
      for (const [i, rule] of rules.entries()) {
        if (seen[i]!.bps === null && rule.display_name) unread.push({ tenantId: t.tenant_id, serviceCode: rule.service_code, name: rule.display_name, reason: unreadReason(!rates ? refused : seen[i]!.offered === false ? "NOT_SERVED" : rates[rule.service_code]?.flat ? "FLAT_ONLY" : "NOT_OFFERED") })
      }
      tenants++
    } catch {
      continue
    }
  }
  await announceMismatches(env, now).catch(() => undefined)
  return { tenants, observed, unread }
}

/**
 * Pulls live per-expedition discounts from the tenant's connected Mengantar account (`observeRates`) and adopts them
 * into `tenant_discount_rules` as `sesuai` (TOTP + reason + audit, or `actorType = 'system'` during BYOK onboarding).
 * Ideal for BYOK accounts or gerai with varied per-courier negotiated discounts in Mengantar.
 */
export async function syncDiscountsFromMengantar(
  env: Env,
  input: { tenantId: string; actorId: string; actorType?: "super_admin" | "system"; reason: string; now: number },
): Promise<{
  tenantId: string
  total: number
  synced: number
  unchanged: number
  skipped: number
  observedAt: number
  changes: Array<{ serviceCode: string; fromBps: number; toBps: number }>
}> {
  const tenant = await env.DB.prepare("SELECT id, status FROM tenants WHERE id = ?").bind(input.tenantId).first<{ id: string; status: string }>()
  if (!tenant) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")

  // Validate area and fetch live Mengantar rates BEFORE writing any default rule rows so a failed sync never leaves
  // unaudited tenant_discount_rules rows behind (TASK-707 Sol P2).
  const policy = await platformPolicy(env.DB)
  const { vaultFor } = await import("../../do/gerai-vault/stub")
  const vault = vaultFor(env, input.tenantId)
  const [outlet, appRow, rulesRes] = await Promise.all([
    vault.defaultOutlet(input.tenantId).catch(() => null),
    env.DB.prepare("SELECT json_extract(outlet_json, '$.areaId') AS area_id FROM tenant_applications WHERE tenant_id = ? AND state = 'approved' ORDER BY created_at DESC LIMIT 1")
      .bind(input.tenantId)
      .first<{ area_id: string | null }>(),
    env.DB.prepare(
      `SELECT c.service_code, c.service_class,
              COALESCE(r.assigned_bps, p.default_discount_bps, ?2) AS assigned_bps,
              COALESCE(r.verification_state, 'belum_diterapkan') AS verification_state
       FROM courier_service_catalog c
       LEFT JOIN courier_discount_policy p ON p.courier_code = c.courier_code
       LEFT JOIN tenant_discount_rules r ON r.tenant_id = ?1 AND r.service_code = c.service_code
       WHERE c.is_active = 1`,
    )
      .bind(input.tenantId, policy.defaultBps)
      .all<{ service_code: string; service_class: "regular" | "cargo"; assigned_bps: number; verification_state: VerificationState }>(),
  ])
  const areaId = (outlet?.ok ? outlet.value?.areaId : null) ?? appRow?.area_id ?? null
  if (!areaId) throw new AppError(422, "AREA_REQUIRED", "Wilayah titik jemput gerai belum diatur sehingga diskon Mengantar tidak dapat dibaca.")

  const ratesRes = await vault.observeRates(input.tenantId, areaId)
  if (!ratesRes.ok) {
    if (ratesRes.refused === "NO_KEY") throw new AppError(409, "NOT_CONNECTED", "Gerai belum terhubung ke API Mengantar atau kunci Mengantar sedang diganti.")
    if (ratesRes.refused === "KEY_REJECTED") throw new AppError(409, "KEY_REJECTED", "Mengantar menolak API key gerai ini. Buka Detail Gerai untuk mengambil ulang kuncinya.")
    if (ratesRes.refused === "PROVIDER_ERROR") throw new AppError(503, "MENGANTAR_UNAVAILABLE", "Mengantar belum menjawab. Coba lagi.")
    throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
  }

  const nextDaily = input.now + 24 * 3600_000
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, effective_from, apply_channel,
         requested_at, verification_state, next_check_at, check_step, updated_at, updated_by)
       SELECT ?1, c.service_code, c.courier_code, c.service_class, COALESCE(p.default_discount_bps, ?2), ?3, 'mengantar_team', ?3, 'belum_diterapkan', ?4, 0, ?3, 'system'
       FROM courier_service_catalog c LEFT JOIN courier_discount_policy p ON p.courier_code = c.courier_code
       WHERE c.is_active = 1
       ON CONFLICT(tenant_id, service_code) DO NOTHING`,
    ).bind(input.tenantId, policy.defaultBps, input.now, verificationCheckAt(input.now, 0)),
  ]
  const changes: Array<{ serviceCode: string; fromBps: number; toBps: number }> = []
  let synced = 0
  let unchanged = 0
  let skipped = 0

  for (const rule of rulesRes.results) {
    const rate = ratesRes.value[rule.service_code]
    const read = readingOf(rule.service_class, rate)
    const observedBps = read.bps
    if (rate) {
      stmts.push(
        env.DB.prepare("UPDATE tenant_discount_rules SET flat_discount_idr = CASE WHEN ?1 THEN ?2 ELSE flat_discount_idr END, is_offered = COALESCE(?3, is_offered) WHERE tenant_id = ?4 AND service_code = ?5")
          .bind(read.flatIdr === undefined ? 0 : 1, read.flatIdr ?? null, read.offered === undefined ? null : Number(read.offered), input.tenantId, rule.service_code),
      )
    }
    if (observedBps === null || !Number.isSafeInteger(observedBps) || observedBps < 0 || observedBps > 10_000) {
      skipped++
      continue
    }
    const changed = observedBps !== rule.assigned_bps || rule.verification_state !== "sesuai"
    if (observedBps !== rule.assigned_bps) {
      changes.push({ serviceCode: rule.service_code, fromBps: rule.assigned_bps, toBps: observedBps })
    }
    if (changed) synced++
    else unchanged++
    stmts.push(
      env.DB.prepare(
        `UPDATE tenant_discount_rules
         SET assigned_bps = ?1, observed_bps = ?1, observed_at = ?2, verified_at = ?2,
             applied_at = COALESCE(applied_at, ?2), verification_state = 'sesuai',
             effective_from = CASE WHEN assigned_bps != ?1 THEN ?2 ELSE effective_from END,
             next_check_at = ?3, check_step = MAX(check_step, 3), alerted_at = NULL, request_sent_at = NULL, updated_at = MAX(updated_at + 1, ?2), updated_by = ?4
         WHERE tenant_id = ?5 AND service_code = ?6`,
      ).bind(observedBps, input.now, nextDaily, input.actorId, input.tenantId, rule.service_code),
    )
  }

  stmts.push(
    auditStatement(env, {
      actorId: input.actorId,
      actorType: input.actorType ?? "super_admin",
      action: "pricing.sync_from_mengantar",
      targetType: "tenant",
      targetId: input.tenantId,
      tenantId: input.tenantId,
      reason: input.reason,
      metadata: { total: rulesRes.results.length, synced, unchanged, skipped, changes },
      now: input.now,
    }),
  )
  await env.DB.batch(stmts)
  return { tenantId: input.tenantId, total: rulesRes.results.length, synced, unchanged, skipped, observedAt: input.now, changes }
}
