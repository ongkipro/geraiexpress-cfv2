// Direktori Gerai filters and parcel volume. One SQL condition per filter, used by the list (before its row limit), by
// `/gerai/summary` and by Ringkasan, so a figure always equals the list it opens. The demo gerai is in no filter.
import { DEMO_TENANT_ID } from "../../demo/constants"
import { wibDay } from "@gx/domain/period"

const DAY = 86_400_000
/** A gerai approved less than this ago is `Baru`: too early to call it quiet or not started. */
export const NEW_GERAI_MS = 7 * DAY

const ACTIVE = "t.status = 'active'"
const SENT = (from: string, to: string) => `EXISTS (SELECT 1 FROM tenant_daily_stats d WHERE d.tenant_id = t.id AND d.day >= ${from} AND d.day <= ${to} AND d.shipments > 0)`
const NOT_NEW = "COALESCE(t.approved_at, 0) <= ?6"
const UNFINISHED = "o.onboarding_state = 'connected' AND o.seller_kyc_status"

/** Over `tenants t LEFT JOIN tenant_onboarding o`; the numbered parameters come from `directoryDays`. */
export const DIRECTORY_FILTERS = {
  aktif: ACTIVE,
  dibekukan: "t.status = 'suspended'",
  tertunda: "o.onboarding_state IN ('registration_pending','registration_unknown')",
  // The operator chases an active gerai only: a frozen one is not sending anyway.
  dibatasi: `${ACTIVE} AND (o.onboarding_state = 'provider_restricted' OR (o.onboarding_state = 'connected' AND o.seller_active = 0))`,
  akun_sendiri_perlu: `${ACTIVE} AND o.onboarding_state = 'existing_account_required'`,
  verifikasi: `${ACTIVE} AND ${UNFINISHED} IN ('unverified','pending','rejected')`,
  verifikasi_ditolak: `${ACTIVE} AND ${UNFINISHED} = 'rejected'`,
  mengirim: `${ACTIVE} AND ${SENT("?2", "?1")}`,
  sepi: `${ACTIVE} AND ${NOT_NEW} AND NOT ${SENT("?2", "?1")} AND ${SENT("?5", "?4")}`,
  pemulihan: "EXISTS (SELECT 1 FROM tenant_schema_versions v WHERE v.tenant_id = t.id AND v.state = 'recovery')",
  belum_mulai: `${ACTIVE} AND ${NOT_NEW} AND NOT EXISTS (SELECT 1 FROM tenant_daily_stats d WHERE d.tenant_id = t.id AND d.shipments > 0)`,
} as const
export type DirectoryStatus = keyof typeof DIRECTORY_FILTERS
export const isDirectoryStatus = (v: unknown): v is DirectoryStatus => typeof v === "string" && Object.hasOwn(DIRECTORY_FILTERS, v)

/** ?1 today, ?2 first day of the last 7, ?3 first day of the 7 before, ?4 last day before the last 7, ?5 30 days before, ?6 newest `approved_at` that is no longer new. */
export const directoryDays = (now: number): [string, string, string, string, string, number] => [wibDay(now), wibDay(now - 6 * DAY), wibDay(now - 13 * DAY), wibDay(now - 7 * DAY), wibDay(now - 36 * DAY), now - NEW_GERAI_MS]

const LISTED = `t.status IN ('active','suspended')`
export const DIRECTORY_FROM = "tenants t LEFT JOIN tenant_onboarding o ON o.tenant_id = t.id"
export const directoryWhere = (status: DirectoryStatus | null) => (status ? `${LISTED} AND t.id != '${DEMO_TENANT_ID}' AND (${DIRECTORY_FILTERS[status]})` : LISTED)

const PAGE_SIZE = 20
/** The asked page of `total` rows, 1-based; a page past the end is the last one (the list may have shrunk meanwhile). */
export function pageOf(asked: string | undefined, total: number) {
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(/^[1-9]\d{0,6}$/.test(asked ?? "") ? Number(asked) : 1, totalPages)
  return { page, pageSize: PAGE_SIZE, total, totalPages, offset: (page - 1) * PAGE_SIZE }
}

/** Names every parameter, whichever of them a filter uses (D1 counts the bindings). */
export const DIRECTORY_PARAMS = "(?1 || ?2 || ?3 || ?4 || ?5 || ?6)"

/** The size of `pemulihan` alone, for Kesehatan. */
export const recoveryCount = async (db: D1Database): Promise<number> => (await db.prepare(`SELECT COUNT(*) AS n FROM ${DIRECTORY_FROM} WHERE ${directoryWhere("pemulihan")}`).first<{ n: number }>())?.n ?? 0

/** Every filter's size in one read. */
export async function directoryCounts(db: D1Database, now: number): Promise<Record<DirectoryStatus, number>> {
  const keys = Object.keys(DIRECTORY_FILTERS) as DirectoryStatus[]
  const r = await db
    .prepare(`SELECT ${DIRECTORY_PARAMS} AS _p, ${keys.map((k) => `(SELECT COUNT(*) FROM ${DIRECTORY_FROM} WHERE ${directoryWhere(k)}) AS ${k}`).join(", ")}`)
    .bind(...directoryDays(now))
    .first<Record<string, number>>()
  return Object.fromEntries(keys.map((k) => [k, r?.[k] ?? 0])) as Record<DirectoryStatus, number>
}

export interface Volume {
  /** Parcels with a resi in the last 7 WIB days, today included; null while the gerai has no daily figures at all. */
  paket_7h: number | null
  paket_7h_sebelumnya: number | null
  /** WIB day `YYYY-MM-DD` of the last issued parcel. */
  terakhir_kirim: string | null
}

const OWN = "FROM tenant_daily_stats d WHERE d.tenant_id = j.value"
/** Three lookups by tenant on the primary key. Parcel counts only: the money column of that table is never read here. */
export const VOLUME_SQL = `SELECT j.value AS tenant_id,
    (SELECT 1 ${OWN} LIMIT 1) AS known,
    (SELECT SUM(d.shipments) ${OWN} AND d.day >= ?3 AND d.day <= ?2) AS paket_7h,
    (SELECT SUM(d.shipments) ${OWN} AND d.day >= ?4 AND d.day <= ?5) AS paket_7h_sebelumnya,
    (SELECT d.day ${OWN} AND d.shipments > 0 ORDER BY d.day DESC LIMIT 1) AS terakhir_kirim
  FROM json_each(?1) j`

export async function volumes(db: D1Database, tenantIds: string[], now: number): Promise<(tenantId: string) => Volume> {
  const [today, from, prevFrom, prevTo] = directoryDays(now)
  const rows = await db.prepare(VOLUME_SQL).bind(JSON.stringify(tenantIds), today, from, prevFrom, prevTo).all<Volume & { tenant_id: string; known: number | null }>()
  const by = new Map(rows.results.map((x) => [x.tenant_id, x]))
  return (id) => {
    const v = by.get(id)
    if (!v?.known) return { paket_7h: null, paket_7h_sebelumnya: null, terakhir_kirim: null }
    return { paket_7h: v.paket_7h ?? 0, paket_7h_sebelumnya: v.paket_7h_sebelumnya ?? 0, terakhir_kirim: v.terakhir_kirim }
  }
}

/** Busiest first; a gerai without figures last. */
export const VOLUME_ORDER = "COALESCE((SELECT SUM(d.shipments) FROM tenant_daily_stats d WHERE d.tenant_id = t.id AND d.day >= ?2 AND d.day <= ?1), -1) DESC, t.approved_at DESC"
