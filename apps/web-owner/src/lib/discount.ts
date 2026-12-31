// Why a gerai's discount differs, in one vocabulary for Tarif, Permintaan and Detail Gerai (spec 02 §2.1). Pure: the
// cause itself is decided by the server (`discountCause`).
export type DiscountCause = "akun_sendiri" | "belum_terhubung" | "tidak_dilayani" | "belum_terbaca" | "promo_ekstra" | "lebih_rendah" | "lebih_tinggi" | "menunggu_cek"
export type CauseCounts = Record<DiscountCause, number>
type Tone = "safe" | "warn" | "danger" | "muted" | "primary"

/** Same list as the server's `WORK_CAUSES`: someone has to act on it. */
export const WORK_CAUSES: readonly DiscountCause[] = ["lebih_rendah", "belum_terbaca", "lebih_tinggi", "belum_terhubung"]
/** Only a value Mengantar really answered can be asked to change. */
export const requestable = (c: DiscountCause | null) => c === "lebih_rendah" || c === "lebih_tinggi"

export const CAUSE_TILE: Record<DiscountCause, string> = {
  lebih_rendah: "Lebih rendah",
  belum_terbaca: "Belum terbaca",
  lebih_tinggi: "Lebih tinggi",
  belum_terhubung: "Gerai belum terhubung",
  tidak_dilayani: "Tidak dilayani di titik jemput",
  promo_ekstra: "Termasuk promo ekstra",
  akun_sendiri: "Akun sendiri",
  menunggu_cek: "Menunggu cek",
}

export const bpsText = (b: number | null | undefined) => (b === null || b === undefined ? "—" : `${(b / 100).toFixed(b % 100 === 0 ? 0 : 2).replace(".", ",")}%`)
/** Second line under `Terbaca`: a courier's flat rate takes a fixed amount off instead of the percentage. */
export const flatText = (idr: number | null | undefined) => (typeof idr === "number" ? `Tarif flat: potong Rp ${idr.toLocaleString("id-ID")}` : null)
/** Said under the reading when the badge names something else (`Sesuai`, `Akun sendiri`). */
export const offeredText = (r: { cause?: DiscountCause | null; is_offered?: number | null }) => (r.is_offered === 0 && r.cause !== "tidak_dilayani" ? CAUSE_TILE.tidak_dilayani : null)
export const readingNotes = (r: { cause?: DiscountCause | null; is_offered?: number | null; flat_discount_idr?: number | null }) => [offeredText(r), flatText(r.flat_discount_idr)].filter((x): x is string => x !== null)
const points = (bps: number) => (Math.abs(bps) / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })

export interface DiscountState {
  /** Null = verified: nothing to explain. */
  cause: DiscountCause | null
  verification_state: "belum_diterapkan" | "sesuai" | "selisih"
  assigned_bps: number
  observed_bps: number | null
}

/** Amber while Mengantar still has time to apply it, red only after that. */
export function discountBadge(r: DiscountState): { label: string; tone: Tone } {
  const open: Tone = r.verification_state === "selisih" ? "danger" : "warn"
  const gap = (r.observed_bps ?? 0) - r.assigned_bps
  switch (r.cause) {
    case null:
      return { label: "Sesuai", tone: "safe" }
    case "lebih_rendah":
      return { label: `Lebih rendah ${points(gap)} poin`, tone: open }
    case "lebih_tinggi":
      return { label: `Lebih tinggi ${points(gap)} poin`, tone: open }
    case "belum_terbaca":
      return { label: "Belum pernah terbaca", tone: open }
    case "belum_terhubung":
      return { label: "Gerai belum terhubung", tone: "warn" }
    default:
      return { label: CAUSE_TILE[r.cause], tone: "muted" }
  }
}

export interface ReqRow extends DiscountState {
  tenant_id: string
  tenant_name: string
  slug: string
  seller_id: string | null
  service_code: string
  service_class: "regular" | "cargo"
  display_name: string
  courier_code: string
  cause: DiscountCause
  observed_at: number | null
  requested_at: number
  request_sent_at: number | null
}

export type ReqFilter = "semua" | DiscountCause | "terkirim" | "lainnya"
export const isReqFilter = (v: unknown): v is ReqFilter => v === "terkirim" || v === "lainnya" || (typeof v === "string" && Object.hasOwn(CAUSE_TILE, v))

/** `semua` is the work list, the figure every other console screen shows; the rest sits under `lainnya`. */
export function inFilter(r: ReqRow, f: ReqFilter): boolean {
  if (f === "semua") return WORK_CAUSES.includes(r.cause)
  if (f === "lainnya") return !WORK_CAUSES.includes(r.cause)
  if (f === "terkirim") return r.request_sent_at !== null && requestable(r.cause)
  return r.cause === f
}

export const keyOf = (r: Pick<ReqRow, "tenant_id" | "service_code">) => `${r.tenant_id}|${r.service_code}`

export interface ReqGroup {
  key: string
  rows: ReqRow[]
}
export function groupRows(rows: ReqRow[], by: "gerai" | "layanan"): ReqGroup[] {
  const m = new Map<string, ReqRow[]>()
  for (const r of rows) {
    const k = by === "gerai" ? r.tenant_id : r.service_code
    const g = m.get(k)
    if (g) g.push(r)
    else m.set(k, [r])
  }
  return [...m].map(([key, g]) => ({ key, rows: g }))
}

const range = (v: number[]) => {
  const lo = Math.min(...v)
  const hi = Math.max(...v)
  return lo === hi ? bpsText(lo) : `${bpsText(lo)}–${bpsText(hi)}`
}
/** `diminta 25%, terbaca 20%`; a range when the rows differ, and unread rows are said, never shown as 0%. */
export function gapText(rows: Array<Pick<ReqRow, "assigned_bps" | "observed_bps">>): string {
  const read = rows.flatMap((r) => (r.observed_bps === null ? [] : [r.observed_bps]))
  const missing = rows.length - read.length
  const seen = read.length ? `terbaca ${range(read)}${missing ? `, ${missing} belum terbaca` : ""}` : "belum terbaca"
  return `diminta ${range(rows.map((r) => r.assigned_bps))}, ${seen}`
}

/** Rows whose gerai name, slug or service holds the search text. */
export function searchRows(rows: ReqRow[], q: string): ReqRow[] {
  const needle = q.trim().toLowerCase()
  return needle ? rows.filter((r) => [r.tenant_name, r.slug, r.display_name].some((v) => v.toLowerCase().includes(needle))) : rows
}

/** Mark limit of the server for one request. */
export const REQUEST_MAX = 500

/** Can be asked for now; `resend`: was sent before and is still open. */
export const askable = (r: ReqRow, resend: boolean) => requestable(r.cause) && (r.request_sent_at !== null) === resend

/** Which rows of a kept request (`keyOf`, comma-separated) can still be asked for. */
export function stillAskable(rows: ReqRow[], ids: string, resend: boolean): Set<string> {
  const kept = new Set(ids.split(","))
  return new Set(rows.filter((r) => askable(r, resend)).map(keyOf).filter((k) => kept.has(k)))
}

/**
 * Rows of one request: exactly the picked ones, or every `lebih rendah` row that was not sent before (`resend`: every
 * sent row that is still open). A `lebih tinggi` row enters only when picked, unread and unconnected ones never.
 */
export function requestRows(rows: ReqRow[], picked: ReadonlySet<string>, resend: boolean): ReqRow[] {
  const can = rows.filter((r) => askable(r, resend))
  const chosen = picked.size > 0 ? can.filter((r) => picked.has(keyOf(r))) : can.filter((r) => resend || r.cause === "lebih_rendah")
  return chosen.slice(0, REQUEST_MAX)
}

/** The message for Mengantar: seller by Seller ID, one line per service. */
export function requestText(rows: ReqRow[]): string {
  const blocks = groupRows(rows, "gerai").map(({ rows: g }) =>
    [`Seller ID ${g[0]!.seller_id ?? "belum tercatat"} · ${g[0]!.tenant_name}`, ...g.map((r) => `${r.display_name}: terbaca ${bpsText(r.observed_bps)}, mohon menjadi ${bpsText(r.assigned_bps)}`)].join("\n"),
  )
  return ["Mohon sesuaikan diskon seller berikut (partner GeraiExpress)", ...blocks].join("\n\n")
}

/** `N baris tidak disertakan: M belum terbaca, K belum terhubung`, or null when nothing was left out. */
export function leftOutText(rows: ReqRow[]): string | null {
  const unread = rows.filter((r) => r.cause === "belum_terbaca").length
  const offline = rows.filter((r) => r.cause === "belum_terhubung").length
  if (!unread && !offline) return null
  return `${unread + offline} baris tidak disertakan: ${[unread ? `${unread} belum terbaca` : null, offline ? `${offline} belum terhubung` : null].filter(Boolean).join(", ")}`
}

/** Answer of `POST /tarif/verifikasi-ulang` for one gerai: what was read, and why the rest was not. */
export function recheckText(d: { tenants: number; observed: number; unread?: Array<{ reason: string }> }): { text: string; warn: boolean } {
  // The check itself broke off: "0 layanan terbaca" would sound like an answer from Mengantar.
  if (d.tenants === 0) return { text: "Pemeriksaan diskon belum selesai. Coba lagi sebentar lagi.", warn: true }
  const by = new Map<string, number>()
  for (const u of d.unread ?? []) by.set(u.reason, (by.get(u.reason) ?? 0) + 1)
  const parts = [d.observed || !by.size ? `${d.observed} layanan terbaca dari Mengantar` : null, ...[...by].map(([reason, n]) => `${n} layanan belum terbaca: ${reason}`)].filter(Boolean)
  return { text: `${parts.join(". ")}.`, warn: by.size > 0 }
}

/** Answer of `Tarik dari Mengantar`: a skipped service had no figure to read, so it is always said. */
export const syncText = (d: { synced: number; unchanged: number; skipped: number }) => `${d.synced} layanan disamakan, ${d.unchanged} tetap, ${d.skipped} dilewati.`

/** Answer of `terapkan-standar`. */
export const applyText = (d: { updated: number; unchanged: number }) => `${d.updated} layanan diubah, ${d.unchanged} tetap.`

/** Answer for all gerai: one run checks at most 20, the cron goes on with the rest. */
export const recheckAllText = (d: { tenants: number; observed: number; remaining: number }) =>
  d.remaining > 0 ? `${d.tenants} gerai diperiksa, ${d.remaining} lainnya dilanjutkan otomatis tiap 5 menit.` : `${d.tenants} gerai diperiksa, ${d.observed} layanan terbaca dari Mengantar.`
