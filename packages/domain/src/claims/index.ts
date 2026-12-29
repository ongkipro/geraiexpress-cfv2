// Per-courier claim filing windows (TASK-405, spec 04 §3.2). Source: Mengantar Help "Ketentuan Batas Waktu Pengajuan
// Klaim" (help.mengantar.com/id/articles/8140017, updated 2026-11-05, read 2026-12-25). Windows are data, not code
// paths; a courier without a row gets no countdown (never a guessed deadline). The app only refuses what is certainly
// late: working-day windows skip the courier's weekend but no public holidays, so a passed date there only warns.

export type ClaimKind = "rusak" | "hilang" | "isi_kurang"
export type ClaimAnchor = "last_status" | "lost_status" | "picked_up" | "delivered_or_returned"

export interface ClaimWindow {
  hours: number
  anchor: ClaimAnchor
  /** Hours for a returned parcel, when Mengantar gives another figure than for a delivered one. */
  returnedHours?: number
  /** The app refuses only after this many hours: the kind mixes two cases with different windows. */
  refuseHours?: number
  /** Weekdays (0 = Sunday) that do not count: `di hari kerja`. */
  off?: readonly number[]
  note?: string
}

const HOUR = 3600_000
const DAY = 24 * HOUR
const WIB = 7 * HOUR
const SUNDAY = [0]
const WEEKEND = [0, 6]
const h = (hours: number, anchor: ClaimAnchor, more: Partial<ClaimWindow> = {}): ClaimWindow => ({ hours, anchor, ...more })
const d = (days: number, anchor: ClaimAnchor, more: Partial<ClaimWindow> = {}): ClaimWindow => h(days * 24, anchor, more)

/** `rusak` = damage; `hilang` = lost/missing; `isi_kurang` = empty / partly missing / different contents. */
export const CLAIM_WINDOWS: Record<string, Partial<Record<ClaimKind, ClaimWindow>>> = {
  JNE: { rusak: d(7, "last_status"), hilang: d(7, "lost_status"), isi_kurang: d(7, "delivered_or_returned", { returnedHours: 14 * 24 }) },
  SiCepat: { rusak: h(48, "last_status", { off: SUNDAY }), hilang: d(14, "lost_status"), isi_kurang: d(2, "delivered_or_returned", { off: SUNDAY }) },
  Sap: { rusak: h(48, "last_status"), hilang: d(60, "picked_up"), isi_kurang: h(48, "delivered_or_returned") },
  iDexpress: { rusak: d(2, "last_status", { off: WEEKEND }), hilang: h(72, "lost_status", { off: WEEKEND }), isi_kurang: h(48, "delivered_or_returned", { off: WEEKEND }) },
  // Different contents: 14 days delivered, 7 returned. Empty or partly missing: 30 days. One kind here, so show the short one.
  JT: { rusak: d(5, "last_status"), hilang: h(72, "lost_status"), isi_kurang: d(14, "delivered_or_returned", { returnedHours: 7 * 24, refuseHours: 30 * 24, note: "Isi kosong atau kurang di J&T: sampai 30 hari" }) },
  lion: { rusak: d(7, "last_status"), hilang: d(30, "picked_up"), isi_kurang: d(7, "delivered_or_returned") },
  anteraja: { rusak: d(14, "last_status"), hilang: d(7, "lost_status"), isi_kurang: d(7, "delivered_or_returned") },
  pos: { rusak: h(72, "last_status"), hilang: h(72, "last_status"), isi_kurang: h(72, "last_status") },
  spx: { rusak: d(7, "delivered_or_returned", { returnedHours: 14 * 24 }), hilang: d(14, "lost_status"), isi_kurang: d(7, "delivered_or_returned", { returnedHours: 14 * 24 }) },
}

/** Couriers whose sheet has a separate category for a return in progress, so category `RTS` means it is finished. */
export const FINAL_RTS_COURIERS: readonly string[] = ["spx", "iDexpress", "anteraja", "lion"]

/**
 * Whether one courier event says that the return is finished. `mapped` is the app's own status of the event. JNE puts
 * `RETURN PROCESS` and `SHIPMENT RETURN` under category `RTS` too: only the exact status text counts there.
 */
export function isReturnFinished(courier: string, e: { mapped: string | null; category: string | null; text: string | null }): boolean {
  if (e.mapped === "provider_returned") return true
  if ((e.category ?? "").trim().toUpperCase() !== "RTS") return false
  return FINAL_RTS_COURIERS.includes(courier) || (courier === "JNE" && (e.text ?? "").trim().toUpperCase() === "RTS")
}

export interface Anchors {
  /** The newest thing known, also the issue of the resi: starts no window, only says when an undated claim may be given up. */
  heardAt: number | null
  lastStatusAt: number | null
  lostAt: number | null
  pickedUpAt: number | null
  deliveredAt: number | null
  /** First event of the return leg, finished or not. */
  returnStartedAt: number | null
  /** The return is finished (`isReturnFinished`). */
  returnedAt: number | null
}

export interface ClaimLimit {
  /** Shown filing deadline (epoch ms); null = no published window or an unknown anchor. */
  at: number | null
  /** From here the app refuses a new claim (the end of the last WIB day); null = it never does. */
  refuseAt: number | null
  /** Where the app never refuses: from here the owner may give the claim up. Default `at`. */
  closeAt?: number
  /** The parcel is on its way back and the window starts when it is returned. */
  waiting?: boolean
  note?: string
  /** Shown once `at` has passed and the claim is still accepted. */
  lateNote?: string
}

export const HOLIDAY_NOTE = "Hari libur nasional belum dihitung. Tanyakan ke Live Chat Mengantar."
const LAST_DAY_NOTE = "Hari ini hari terakhir. Ajukan sekarang."
const RETURN_NOTE = "Batas dihitung sejak retur dimulai, jadi bisa lebih panjang. Tanyakan ke Live Chat Mengantar."
/** Without a published window nothing is ever late; the owner may give the claim up after this long without news. */
const NO_WINDOW_DAYS = 30
const NO_LIMIT: ClaimLimit = { at: null, refuseAt: null }

/** Mengantar gives every claim deadline as a WIB date that is still on time until midnight (`isPastDeadline`, get-ticket-detail). */
const endOfDay = (t: number): number => (Math.floor((t + WIB) / DAY) + 1) * DAY - WIB

/** `start` plus `hours`, where WIB days in `off` do not count. */
export function addHours(start: number, hours: number, off: readonly number[] = []): number {
  let t = start
  let left = hours * HOUR
  for (;;) {
    const nextDay = endOfDay(t)
    if (!off.includes(new Date(t + WIB).getUTCDay())) {
      if (left <= nextDay - t) return t + left
      left -= nextDay - t
    }
    t = nextDay
  }
}

/**
 * Where a `delivered_or_returned` window starts, and which of the two it is; `waiting` = neither happened yet. `early`:
 * only the start of the return is known, so the date can be too early and must not refuse. JNE has no reliable end of
 * the return and always counts that way.
 */
function outcome(courier: string, a: Anchors): { at: number; returned: boolean; early?: boolean } | "waiting" {
  const { deliveredAt, returnStartedAt, returnedAt } = a
  const jne = courier === "JNE"
  if (returnedAt !== null && !jne) return { at: Math.max(returnedAt, deliveredAt ?? returnedAt), returned: true }
  if (returnStartedAt !== null && (jne || deliveredAt === null || deliveredAt < returnStartedAt)) {
    return FINAL_RTS_COURIERS.includes(courier) ? "waiting" : { at: returnStartedAt, returned: true, early: true }
  }
  return deliveredAt === null ? "waiting" : { at: deliveredAt, returned: false }
}

/** Filing deadline of one claim kind, and when the app may refuse it. */
export function claimLimit(courier: string, kind: ClaimKind, a: Anchors): ClaimLimit {
  const w = CLAIM_WINDOWS[courier]?.[kind]
  if (!w) return { ...NO_LIMIT, ...(a.heardAt === null ? {} : { closeAt: addHours(a.heardAt, NO_WINDOW_DAYS * 24) }) }
  const note = w.note ? { note: w.note } : {}
  // Without its own event a window has no date and refuses nothing; the owner may give it up after a whole window without news.
  const longest = Math.max(w.hours, w.returnedHours ?? 0, w.refuseHours ?? 0)
  const unknown: ClaimLimit = { ...NO_LIMIT, ...(a.heardAt === null ? {} : { closeAt: addHours(a.heardAt, longest, w.off) }), ...note }
  let start: number | null
  let hours = w.hours
  let early = false
  if (w.anchor === "delivered_or_returned") {
    const o = outcome(courier, a)
    if (o === "waiting") return { ...unknown, waiting: true }
    start = o.at
    if (o.returned) hours = w.returnedHours ?? w.hours
    early = o.early === true
  } else start = w.anchor === "last_status" ? a.lastStatusAt : w.anchor === "lost_status" ? a.lostAt : a.pickedUpAt
  if (start === null) return unknown
  const at = addHours(start, hours, w.off)
  const last = w.refuseHours ? addHours(start, w.refuseHours) : at
  if (w.off || early) return { at, refuseAt: null, ...(last === at ? {} : { closeAt: last }), lateNote: early ? RETURN_NOTE : HOLIDAY_NOTE, ...note }
  return { at, refuseAt: endOfDay(last), ...(last === at ? { lateNote: LAST_DAY_NOTE } : {}), ...note }
}

export const isRefused = (l: ClaimLimit, now: number): boolean => l.refuseAt !== null && l.refuseAt <= now

export interface Countdown {
  label: string
  tone: "danger" | "warn" | "safe" | "muted"
  /** Certainly late: the app refuses a new claim. `Mungkin sudah lewat` is not expired. */
  expired: boolean
  /** The owner may give the claim up: certainly late, or past `closeAt` of a window that never refuses (it would stay for good). */
  closable: boolean
  note: string | null
}

/** Countdown chip: `sisa 18 jam`, `sisa 3 hari`, `Mungkin sudah lewat`, `Kedaluwarsa`. */
export function countdown(l: ClaimLimit, now: number): Countdown {
  const note = l.note ?? null
  if (isRefused(l, now)) return { label: "Kedaluwarsa", tone: "danger", expired: true, closable: true, note }
  const closeAt = l.closeAt ?? l.at
  const open = { expired: false, closable: l.refuseAt === null && closeAt !== null && closeAt <= now, note }
  if (l.at === null) return { label: l.waiting ? "Batas dihitung setelah paket berstatus kembali." : "Batas tidak diketahui", tone: "muted", ...open }
  const left = l.at - now
  if (left <= 0) return { label: "Mungkin sudah lewat", tone: "warn", ...open, note: note ?? l.lateNote ?? null }
  const hours = Math.floor(left / HOUR)
  if (hours < 48) return { label: `sisa ${Math.max(1, hours)} jam`, tone: hours < 24 ? "danger" : "warn", ...open }
  return { label: `sisa ${Math.floor(hours / 24)} hari`, tone: "safe", ...open }
}

// How long a courier holds a parcel after a failed delivery before it is returned (spec 04 §3.1). Source: Mengantar Help
// `Lama untuk hold pesanan sebelum direturn` (help.mengantar.com/id/articles/5502313, read 2026-12-25). Counted from the
// first failure the app stored, which can be later than the courier's own first attempt: always an estimate.
export const HOLD_WINDOWS: Record<string, { days: number; off?: readonly number[] }> = {
  JNE: { days: 7, off: SUNDAY },
  SiCepat: { days: 7 },
  Sap: { days: 7 },
  iDexpress: { days: 6 },
  JT: { days: 7 },
  lion: { days: 7 },
  anteraja: { days: 7 },
  pos: { days: 7 },
}

export interface HoldLimit {
  until: number | null
  label: string
  tone: "warn" | "muted"
}

/** Time left to instruct the courier; null when the courier publishes no hold time. The date is still in time all day. */
export function holdLimit(courier: string, firstFailedAt: number | null, now: number): HoldLimit | null {
  if (courier === "spx") return { until: null, label: "SPX menahan 5 hari setelah gagal ketiga, atau sejak penerima menolak.", tone: "muted" }
  const w = HOLD_WINDOWS[courier]
  if (!w || firstFailedAt === null) return null
  const until = addHours(firstFailedAt, w.days * 24, w.off)
  if (Math.floor((now + WIB) / DAY) > Math.floor((until + WIB) / DAY)) return { until, label: "Mungkin sudah diproses retur", tone: "muted" }
  return { until, label: `Perkiraan batas instruksi: ${new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" }).format(until)}`, tone: "warn" }
}

/** `Tidak Bergerak` age bands since the last tracking scan (spec 04 §3.1). `null` = under 48 hours. */
export function stuckBand(lastScanAt: number | null, now: number): "48j-4h" | "5-14h" | "15-30h" | ">30h" | null {
  if (lastScanAt === null) return null
  const days = (now - lastScanAt) / 86_400_000
  if (days < 2) return null
  if (days < 5) return "48j-4h"
  if (days < 15) return "5-14h"
  if (days <= 30) return "15-30h"
  return ">30h"
}

export * from "./weight-appeal"
