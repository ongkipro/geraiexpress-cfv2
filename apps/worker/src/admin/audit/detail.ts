// What an audit row changed, for `Log Audit`. `audit_logs.metadata_json` never leaves the server as it is: each action
// names the keys that may be shown, and only a boolean, an integer or a short code passes as a value.
type Unit = "bps" | "menit" | "teks"
export type AuditValue = string | number | boolean | null
/** One value that moved. `name` = the service or courier; `from` is absent when the row stored only the new value. */
export interface AuditChange { key: string; name?: string; from?: AuditValue; to: AuditValue; unit: Unit }
export interface AuditDetail { changes: AuditChange[]; /** Changes left out of `changes`. */ more: number; fields: string[]; facts: Array<{ key: string; value: AuditValue }> }

type Obj = Record<string, unknown>
interface Rule {
  /** `metadata.from` / `metadata.to`, or the metadata itself (`flat`) when only the new values are stored. */
  moved?: Record<string, Unit>
  flat?: Record<string, Unit>
  /** `metadata.changes[]` of a bulk change: service code, old and new discount. */
  bulk?: true
  /** `metadata.bands`: courier code → its new default discount. */
  bands?: true
  /** `metadata.fields`: names only, the values are never stored. */
  fields?: true
  facts?: string[]
}

const BAND: Record<string, Unit> = { defaultBps: "bps", minBps: "bps", maxBps: "bps" }
const KEY_RESULT = ["state", "code", "changed", "webhookUrlChanged", "webhookSecretReset"]
const RULES: Record<string, Rule> = {
  // `cashbackBps` is only in rows written before DEC-325.
  "pricing.rule_update": { moved: { assignedBps: "bps", cashbackBps: "bps" } },
  "pricing.rule_bulk_preset": { bulk: true, facts: ["updated", "unchanged"] },
  "pricing.sync_from_mengantar": { bulk: true, facts: ["total", "synced", "unchanged", "skipped"] },
  "pricing.platform_policy_update": { moved: { ...BAND, applySlaMinutes: "menit" } },
  "pricing.courier_policy_update": { flat: BAND },
  "pricing.courier_policy_preset_apply": { bands: true },
  "pricing.partner_schedule_update": { moved: { masterDiscountBps: "bps", extraPromoBps: "bps", platformMarginBps: "bps", targetGeraiBps: "bps", ...BAND } },
  "pricing.discount_recheck": { facts: ["tenants", "observed", "unread"] },
  "pricing.base_discount_check": { facts: ["routes", "services", "changed"] },
  "platform.mengantar_config_updated": { fields: true },
  "platform.mengantar_config_test": { facts: ["ok", "state"] },
  "platform.alert_test": { facts: ["outcome"] },
  "legal_profile.update": { fields: true },
  "tenant.masking": { facts: ["enabled", "quota"] },
  "tenant.custom_domain": { facts: ["enabled"] },
  "tenant.api": { facts: ["enabled"] },
  "tenant.sync_recheck": { facts: ["onboardingState", "financeSync", "domainsChecked"] },
  "tenant.registration_correct": { facts: ["refused", "emailChanged", "phoneChanged"] },
  "tenant.conditions_read": { facts: ["tenants"] },
  "seller_key.rotate": { facts: KEY_RESULT },
  "seller_key.resolve": { facts: KEY_RESULT },
  "seller_key.sync": { facts: KEY_RESULT },
  "hostname.recheck": { facts: ["checked"] },
  "hostname.delete": { facts: ["state", "code"] },
  "finance.fanout": { facts: ["enqueued"] },
  "super_admin.recovery_code_used": { facts: ["remaining", "resetTotp"] },
  "audit.read": { facts: ["action", "tenant", "dari", "sampai"] },
}
const MAX_CHANGES = 10
const CODE = /^[A-Za-z0-9_.-]{1,64}$/

const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null)
/** `undefined` = not a value this page may show. */
const plain = (v: unknown): AuditValue | undefined =>
  v === null || typeof v === "boolean" || (typeof v === "number" && Number.isSafeInteger(v)) || (typeof v === "string" && CODE.test(v)) ? v : undefined
const amount = (v: unknown): number | undefined => (typeof v === "number" && Number.isSafeInteger(v) ? v : undefined)

export interface AuditNames { service: (code: string) => string; courier: (code: string) => string }

/** Null = the row has nothing to open. */
export function auditDetail(action: string, targetId: string | null, json: string | null, names: AuditNames): AuditDetail | null {
  const rule = Object.hasOwn(RULES, action) ? RULES[action] : undefined
  if (!rule || !json) return null
  let meta: Obj | null
  try {
    meta = obj(JSON.parse(json))
  } catch {
    return null
  }
  if (!meta) return null
  const out: AuditDetail = { changes: [], more: 0, fields: [], facts: [] }
  // `tenant_discount_rule` targets are `<tenant>:<service>`, the policy targets a courier code.
  const name = !targetId ? undefined : action === "pricing.rule_update" ? names.service(targetId.slice(targetId.indexOf(":") + 1)) : /^pricing\.(courier_policy|partner_schedule)/.test(action) ? names.courier(targetId) : undefined
  const named = name ? { name } : {}
  if (rule.moved) {
    const from = obj(meta.from)
    const to = obj(meta.to)
    for (const [key, unit] of Object.entries(rule.moved)) {
      const next = amount(to?.[key])
      if (next === undefined || amount(from?.[key]) === next) continue
      // No row before: say that nothing was set, never 0.
      out.changes.push({ key, ...named, from: amount(from?.[key]) ?? null, to: next, unit })
    }
  }
  for (const [key, unit] of Object.entries(rule.flat ?? {})) {
    const to = amount(meta[key])
    if (to !== undefined) out.changes.push({ key, ...named, to, unit })
  }
  if (rule.bulk && Array.isArray(meta.changes))
    for (const x of meta.changes.map(obj)) {
      const [from, to] = [amount(x?.fromBps), amount(x?.toBps)]
      if (from !== undefined && to !== undefined && typeof x?.serviceCode === "string") out.changes.push({ key: "assignedBps", name: names.service(x.serviceCode), from, to, unit: "bps" })
    }
  if (rule.bands)
    for (const [courier, band] of Object.entries(obj(meta.bands) ?? {})) {
      const to = amount(obj(band)?.defaultBps)
      if (to !== undefined) out.changes.push({ key: "defaultBps", name: names.courier(courier), to, unit: "bps" })
    }
  if (rule.fields && Array.isArray(meta.fields)) out.fields = meta.fields.filter((f): f is string => typeof f === "string" && CODE.test(f))
  for (const key of rule.facts ?? []) {
    const value = plain(meta[key])
    if (value !== undefined && !(value === null && action === "audit.read")) out.facts.push({ key, value })
  }
  out.more = Math.max(0, out.changes.length - MAX_CHANGES)
  out.changes = out.changes.slice(0, MAX_CHANGES)
  return out.changes.length || out.fields.length || out.facts.length ? out : null
}

/** Names of the active and former services and couriers; an unknown code is shown only when it looks like one. */
export async function auditNames(db: D1Database): Promise<AuditNames> {
  const rows = await db.prepare("SELECT service_code, courier_code, display_name, courier_name FROM courier_service_catalog").all<{ service_code: string; courier_code: string; display_name: string; courier_name: string }>()
  const service = new Map(rows.results.map((r) => [r.service_code, r.display_name]))
  const courier = new Map(rows.results.map((r) => [r.courier_code, r.courier_name]))
  const code = (c: string) => (CODE.test(c) ? c : "Layanan lain")
  return { service: (c) => service.get(c) ?? code(c), courier: (c) => courier.get(c) ?? code(c) }
}
