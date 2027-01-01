// Direktori Gerai filters (`GET /gerai?status=…`, counts from `/gerai/summary`). Labels only: the server owns the
// conditions, so a figure always equals the list it opens.
export const DIR_FILTERS = {
  aktif: "Aktif",
  tertunda: "Pendaftaran tertunda",
  dibatasi: "Dibatasi Mengantar",
  akun_sendiri_perlu: "Perlu akun sendiri",
  verifikasi: "Verifikasi belum selesai",
  verifikasi_ditolak: "Verifikasi ditolak",
  belum_mulai: "Belum pernah kirim",
  sepi: "Sepi 7 hari",
  mengirim: "Mengirim 7 hari",
  dibekukan: "Dibekukan",
  pemulihan: "Dalam pemulihan data",
} as const
export type DirStatus = keyof typeof DIR_FILTERS
export const isDirStatus = (v: unknown): v is DirStatus => typeof v === "string" && Object.hasOwn(DIR_FILTERS, v)

/** Opened from a figure on another screen; as a chip they would only repeat a neighbour, so they show while active. */
const LINK_ONLY: readonly DirStatus[] = ["aktif", "mengirim", "verifikasi_ditolak"]

/** Chips after `Semua`: the active one, and every other one that lists something. */
export const dirChips = (counts: Partial<Record<DirStatus, number>> | undefined, active: DirStatus | undefined): Array<{ id: DirStatus; label: string; n: number | null }> =>
  (Object.keys(DIR_FILTERS) as DirStatus[])
    .filter((id) => id === active || (!LINK_ONLY.includes(id) && (counts?.[id] ?? 0) > 0))
    .map((id) => ({ id, label: DIR_FILTERS[id], n: counts?.[id] ?? null }))

/** `42 · sebelumnya 30`; a gerai without daily figures shows a dash, never 0. */
export const volumeText = (v: { paket_7h: number | null; paket_7h_sebelumnya: number | null }) =>
  v.paket_7h === null ? "—" : `${v.paket_7h.toLocaleString("id-ID")} · sebelumnya ${(v.paket_7h_sebelumnya ?? 0).toLocaleString("id-ID")}`

const DAY_FMT = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" })
/** WIB day `YYYY-MM-DD` as `24 Des 2026`. */
export const dayText = (day: string | null) => (day ? DAY_FMT.format(new Date(`${day}T12:00:00+07:00`)) : "—")
