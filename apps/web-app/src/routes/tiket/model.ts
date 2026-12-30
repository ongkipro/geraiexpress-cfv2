// Tiket (DEC-275, spec 04 §4, visual 06 §5): response shapes of `/api/app/tickets*` and the pure helpers the screens
// share (labels, WIB times, client-side checks that mirror the server's validation). No React, no network.

export type TicketType = "order" | "rts" | "damaged"
export type TicketStatus = "Open" | "Replied" | "Pending" | "Closed"
export type TicketTab = "perlu_dibalas" | "diproses" | "selesai" | "semua"
/** `klaim_ditolak`: claims Mengantar refused (they can be appealed). */
export type TypeFilter = "order" | "klaim" | "klaim_ditolak"

/** spec 04 §4.4 `TicketRow`; `claimAmountIdr` is absent for a Kasir (stripped by the server's projection). */
export interface TicketRow {
  ticketId: string
  type: TicketType
  courier: string | null
  trackingId: string | null
  slug: string | null
  category: string | null
  priority: string | null
  status: TicketStatus | string
  claimResult: string | null
  claimAmountIdr?: number | null
  isPrioritized: boolean
  priorityProgress: string | null
  isForceClosed: boolean
  isPastDeadline: boolean
  lastReplyFrom: string | null
  lastReplyAt: number | null
  createdAt: number | null
  updatedAt: number | null
  unread: boolean
  /** `Tidak Perlu Dibalas` marked here; `status` stays what Mengantar says. */
  handled?: boolean
}

export type TicketCounts = Record<TicketTab, number>
export type SyncState = "ok" | "key_missing" | "forbidden" | "failed"

export interface TicketList {
  items: TicketRow[]
  counts: TicketCounts
  page: number
  pages: number
  /** Optional: rows matching the current filters (PageNav's "dari N"); without it the pager shows pages only. */
  total?: number
  syncedAt: number | null
  syncState: SyncState
  /** A long read paused: newer tickets still follow. */
  partial?: boolean
}

export interface TicketMessage {
  from: "SELLER" | "MENGANTAR" | "EXPEDITION" | "SYSTEM" | string
  senderName: string | null
  message: string
  attachments: string[]
  createdAt: number | string
  /** Who wrote a gerai message (`Anda`, `Gerai · Rina`); null for every other sender. */
  author?: { label: string; isMe: boolean } | null
}

export interface TicketDetail {
  ticket: TicketRow
  messages: TicketMessage[]
  deadlines: { returnClaim: string | number | null; lostClaim: string | number | null; damagedClaim: string | number | null } | null
  canReply: boolean
  /** Claims: what the gerai declared when it filed; null = Mengantar gave no answer. */
  packageReceived: boolean | null
  environment: "sandbox" | "production"
}

/** `true` = allowed; `false` or an Indonesian reason = not allowed. */
export type CanCreate = Record<TicketType, boolean | string>
export interface ShipmentTickets {
  items: TicketRow[]
  canCreate: CanCreate
  /** Warnings before a new ticket of that type; they never block. */
  hints: { order?: string; damaged?: string }
}

export interface UploadedAttachment {
  url: string
  fileName: string
  fileType: "image" | "video" | string
  size: number
}

// Mengantar's seller labels (visual 06 §5.6).
export const STATUS_LABEL: Record<string, string> = { Open: "Menunggu Balasan", Replied: "Perlu Dibalas", Pending: "Sedang Diproses", Closed: "Ditutup" }
export const TYPE_LABEL: Record<TicketType, string> = { order: "Masalah Pengiriman", rts: "Klaim Retur", damaged: "Klaim Rusak/Hilang" }
/** The six categories `POST /ticket` accepts, in Mengantar's order; `Others` is read-only (dashboard). */
export const CATEGORIES = [
  { value: "StuckProgress", label: "Pengiriman tidak ada update" },
  { value: "RequestRedelivery", label: "Permintaan kirim ulang" },
  { value: "RequestUpdateStatus", label: "Ubah status pengiriman" },
  { value: "RequestTakeself", label: "Permintaan diambil sendiri" },
  { value: "CancelShipment", label: "Permintaan pengembalian paket" },
  { value: "RequestHold", label: "Permintaan tahan paket" },
] as const
export type Category = (typeof CATEGORIES)[number]["value"]
/** What the courier needs to act on the first message. */
export const CATEGORY_HINT: Record<Category, string> = {
  StuckProgress: "Tulis sejak kapan paket tidak bergerak.",
  RequestRedelivery: "Hubungi penerima dulu, lalu tulis kapan ia bisa menerima paket.",
  RequestUpdateStatus: "Tulis status yang benar menurut Anda dan buktinya.",
  RequestTakeself: "Tulis siapa yang mengambil dan kapan.",
  CancelShipment: "Untuk paket yang bermasalah di jalan dan perlu dikembalikan.",
  RequestHold: "Tulis sampai tanggal berapa paket ditahan.",
}
const CATEGORY_LABEL: Record<string, string> = { ...Object.fromEntries(CATEGORIES.map((c) => [c.value, c.label])), Others: "Lainnya" }
export const CLAIM_LABEL: Record<string, string> = { Pending: "Diajukan", Checking: "Dicek", Waiting: "Menunggu Info", Appeal: "Banding", Approved: "Disetujui", Disapproved: "Ditolak — bisa banding" }
export const PRIORITIES = [
  { value: "Medium", label: "Normal" },
  { value: "High", label: "Tinggi" },
  { value: "Urgent", label: "Mendesak" },
] as const
export type Priority = (typeof PRIORITIES)[number]["value"]
const PRIORITY_LABEL: Record<string, string> = Object.fromEntries(PRIORITIES.map((p) => [p.value, p.label]))
const PROGRESS_LABEL: Record<string, string> = { IN_QUEUE: "Dalam antrean", WAITING: "Menunggu", IN_PROGRESS: "Sedang dikerjakan", ESCALATED: "Dieskalasi", DONE: "Selesai" }
export const TABS: Array<{ id: TicketTab; label: string }> = [
  { id: "perlu_dibalas", label: "Perlu Dibalas" },
  { id: "diproses", label: "Diproses" },
  { id: "selesai", label: "Selesai" },
  { id: "semua", label: "Semua" },
]

export const isClaim = (t: TicketType | string) => t === "rts" || t === "damaged"
export const statusLabel = (s: string | null | undefined) => (s ? (STATUS_LABEL[s] ?? "Status lain") : "—")
export const categoryLabel = (c: string | null | undefined) => (c ? (CATEGORY_LABEL[c] ?? "Lainnya") : null)
export const claimLabel = (c: string | null | undefined) => (c ? (CLAIM_LABEL[c] ?? "Status klaim lain") : null)
export const priorityLabel = (p: string | null | undefined) => (p ? (PRIORITY_LABEL[p] ?? null) : null)
export const progressLabel = (p: string | null | undefined) => (p ? (PROGRESS_LABEL[p] ?? null) : null)
/** `Mengantar · CS - Rina`; Mengantar's own fallback names (`Mengantar`, `Expedition`) add nothing and are left out. */
export function senderLabel(from: string, name?: string | null, author?: TicketMessage["author"]): string {
  if (from === "SELLER") return author?.label ?? "Gerai"
  if (from !== "MENGANTAR" && from !== "EXPEDITION") return "Sistem"
  const role = from === "MENGANTAR" ? "Mengantar" : "Kurir"
  const who = name?.trim()
  return who && who !== "Mengantar" && who !== "Expedition" ? `${role} · ${who}` : role
}
/** One-line "what is this ticket" (list row, header): a shipment ticket names its category, a claim its kind. */
export const subjectOf = (t: Pick<TicketRow, "type" | "category">) => (t.type === "order" ? (categoryLabel(t.category) ?? TYPE_LABEL.order) : TYPE_LABEL[t.type] ?? "Tiket")

export type Tone = "safe" | "warn" | "danger" | "muted" | "primary"
export const statusTone = (s: string): Tone => (s === "Replied" ? "warn" : s === "Closed" ? "muted" : "primary")
export const claimTone = (c: string | null): Tone => (c === "Approved" ? "safe" : c === "Disapproved" ? "danger" : c === "Waiting" ? "warn" : "muted")

/** The status as the gerai works with it: an answer put away with `Tidak Perlu Dibalas` waits for nobody. */
export const shownStatus = (t: Pick<TicketRow, "status" | "handled">): { label: string; tone: Tone } => (t.handled ? { label: "Tidak Perlu Dibalas", tone: "muted" } : { label: statusLabel(t.status), tone: statusTone(t.status) })

/**
 * Chips on a list row's second line. The status shows only where the tab does not already say it; a claim always has
 * Mengantar's `Medium`, so its priority says nothing.
 */
export function rowChips(t: Pick<TicketRow, "type" | "status" | "priority" | "isPrioritized" | "handled">, tab: TicketTab): Array<{ label: string; tone: Tone }> {
  const chips: Array<{ label: string; tone: Tone }> = []
  if (tab === "semua" || tab === "diproses" || (tab === "selesai" && t.handled)) chips.push(shownStatus(t))
  if (t.type === "order" && (t.priority === "Urgent" || t.priority === "High")) chips.push({ label: PRIORITY_LABEL[t.priority]!, tone: t.priority === "Urgent" ? "danger" : "warn" })
  if (t.isPrioritized) chips.push({ label: "Diprioritaskan", tone: "primary" })
  return chips
}

/** What stands above the reply field: a refused claim can be appealed, a closed ticket still takes a reply; else nothing. */
export function replyNotice(t: Pick<TicketRow, "type" | "status" | "claimResult">, locked: boolean): "banding" | "ditutup" | null {
  if (locked) return null
  if (isClaim(t.type) && t.claimResult === "Disapproved") return "banding"
  return t.status === "Closed" ? "ditutup" : null
}

export const LATE_CLAIM = "Diajukan setelah batas waktu kurir; Mengantar bisa menolak."

/** spec 04 §4.4 tab membership, used to keep the client's guess of the default tab equal to the server's. */
export const defaultTab = (counts: TicketCounts | undefined): TicketTab => (counts && counts.perlu_dibalas > 0 ? "perlu_dibalas" : "semua")
export const parseTab = (v: unknown): TicketTab | undefined => (TABS.some((t) => t.id === v) ? (v as TicketTab) : undefined)
export const parseType = (v: unknown): TypeFilter | undefined => (v === "order" || v === "klaim" || v === "klaim_ditolak" ? v : undefined)
export const parsePage = (v: unknown): number => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 1 ? n : 1
}

/** Query string of `GET /tickets` (and `POST /tickets/sync`); no `tab` lets the server choose its default. */
export function listQuery(f: { tab?: TicketTab; type?: TypeFilter; q?: string; page?: number }): string {
  const p = new URLSearchParams()
  if (f.tab) p.set("tab", f.tab)
  if (f.type) p.set("type", f.type)
  const q = f.q?.trim()
  if (q) p.set("q", q.slice(0, 60))
  if (f.page && f.page > 1) p.set("page", String(f.page))
  return p.toString()
}

// Times are shown in WIB (Asia/Jakarta) whatever the device's zone.
const TZ = "Asia/Jakarta"
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
const hm = new Intl.DateTimeFormat("id-ID", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
const dm = new Intl.DateTimeFormat("id-ID", { timeZone: TZ, day: "numeric", month: "short" })
const dmy = new Intl.DateTimeFormat("id-ID", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" })
const yearOf = (ms: number) => dayKey.format(ms).slice(0, 4)
// `id-ID` writes "10.15"; some ICU builds use ":", so the separator is normalised to the Indonesian dot.
const hhmm = (ms: number) => hm.format(ms).replace(":", ".")
/** "Des" in id-ID; drop the trailing period some ICU builds add ("Des."). */
const dayMonth = (ms: number) => dm.format(ms).replace(".", "")

/** ms since epoch from a number or an ISO string; null when unreadable. */
export function toMs(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null
  const n = typeof v === "number" ? v : Date.parse(v)
  return Number.isFinite(n) ? n : null
}

/** List time (visual 06 §5.1): today `HH.mm`, else `D MMM` (and the year when it is not this year). */
export function listTime(v: number | string | null | undefined, now: number): string {
  const ms = toMs(v)
  if (ms === null) return "—"
  if (dayKey.format(ms) === dayKey.format(now)) return hhmm(ms)
  return yearOf(ms) === yearOf(now) ? dayMonth(ms) : dmy.format(ms).replace(".", "")
}

/** Message time: `18 Des 09.12`, or `09.12` today. */
export function messageTime(v: number | string | null | undefined, now: number): string {
  const ms = toMs(v)
  if (ms === null) return ""
  if (dayKey.format(ms) === dayKey.format(now)) return hhmm(ms)
  return `${yearOf(ms) === yearOf(now) ? dayMonth(ms) : dmy.format(ms).replace(".", "")} ${hhmm(ms)}`
}

/** `Diperbarui 3 menit lalu`. */
export function agoLabel(v: number | null | undefined, now: number): string {
  if (v === null || v === undefined) return "Belum pernah diperbarui"
  const min = Math.floor(Math.max(0, now - v) / 60_000)
  if (min < 1) return "Diperbarui baru saja"
  if (min < 60) return `Diperbarui ${min} menit lalu`
  const h = Math.floor(min / 60)
  if (h < 24) return `Diperbarui ${h} jam lalu`
  return `Diperbarui ${listTime(v, now)}`
}

function deadlineMs(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null
  const ms = typeof v === "number" ? v : /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T12:00:00+07:00`) : Date.parse(v)
  return Number.isFinite(ms) ? ms : null
}

/** `22 Des 2026` from Mengantar's `YYYY-MM-DD` (WIB) or ms. */
export function deadlineDate(v: string | number | null | undefined): string | null {
  const ms = deadlineMs(v)
  return ms === null ? null : dmy.format(ms).replace(".", "")
}

/**
 * The claim deadlines of this ticket type (spec 04 §4.4 `deadlines`). A `damaged` claim can carry two dates and which
 * one applies depends on the order being marked lost, so two different dates are both shown, each with its name.
 */
export function claimDeadlines(type: TicketType | string, d: TicketDetail["deadlines"]): Array<{ label: string; date: string }> {
  if (!d) return []
  const one = (date: string | null) => (date ? [{ label: "Batas klaim", date }] : [])
  if (type === "rts") return one(deadlineDate(d.returnClaim))
  if (type !== "damaged") return []
  const damaged = deadlineDate(d.damagedClaim)
  const lost = deadlineDate(d.lostClaim)
  if (damaged && lost && damaged !== lost) return [{ label: "Batas klaim rusak", date: damaged }, { label: "Batas klaim hilang", date: lost }]
  return one(damaged ?? lost)
}

export const MESSAGE_MAX = 2000
export const CREATE_MIN = 30
export const REPLY_MIN = 5

/** Saved replies (docs/research/04 §3): a fixed, polite set; inserting never replaces what the operator wrote. */
export const REPLY_TEMPLATES = [
  "Mohon dibantu cek posisi terakhir paket dan perkiraan tiba di penerima.",
  "Penerima masih menunggu paketnya. Mohon dibantu dipercepat pengantarannya.",
  "Mohon dibantu jadwalkan pengantaran ulang ke alamat penerima yang sama.",
  "Berikut kami lampirkan foto paket sebagai bukti. Mohon dibantu ditindaklanjuti.",
  "Terima kasih atas infonya. Kami tunggu kabar berikutnya.",
] as const

/** Inserts `snippet` at the cursor (never over a selection), with a space or line break where it meets other text. */
export function insertSnippet(text: string, snippet: string, at = text.length): { text: string; caret: number } {
  const before = text.slice(0, at)
  const after = text.slice(at)
  const lead = before && !/\s$/.test(before) ? " " : ""
  const tail = after && !/^\s/.test(after) ? " " : ""
  const next = `${before}${lead}${snippet}${tail}${after}`
  return { text: next, caret: before.length + lead.length + snippet.length }
}

/** Unsent reply per ticket, kept for this browser tab only, per gerai and member; `Keluar` clears every one. */
export const DRAFT_PREFIX = "tiket-draft:"
export const draftKey = (tenantId: string, userId: string, ticketId: string) => `${DRAFT_PREFIX}${tenantId}:${userId}:${ticketId}`
/** The draft after a message that Mengantar did not add to an existing ticket; an earlier draft is never replaced. */
export const joinDraft = (draft: string, message: string) => (draft.trim() && draft.trim() !== message ? `${draft.trimEnd()}\n\n${message}` : message)
export const MAX_ATTACHMENTS = 9
export const PHOTO_MAX = 2 * 1024 * 1024
export const VIDEO_MAX = 10 * 1024 * 1024

/** Same rule as the server (trimmed length); null when the message can be sent. */
export function messageError(text: string, min: number): string | null {
  const n = text.trim().length
  if (n === 0) return "Pesan wajib diisi."
  if (n < min) return `Pesan minimal ${min} karakter.`
  if (n > MESSAGE_MAX) return `Pesan maksimal ${MESSAGE_MAX.toLocaleString("id-ID")} karakter.`
  return null
}

export type AttachmentKind = "photo" | "video"
export function attachmentKind(name: string): AttachmentKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
  if (ext === "jpg" || ext === "jpeg" || ext === "png") return "photo"
  if (ext === "mp4" || ext === "mov") return "video"
  return null
}

/** Client-side check before uploading (the server and Mengantar check the content again). */
export function attachmentError(file: { name: string; size: number }): string | null {
  const kind = attachmentKind(file.name)
  if (!kind) return "Format tidak didukung. Kirim foto JPG/PNG atau video MP4/MOV."
  if (kind === "photo" && file.size > PHOTO_MAX) return "Foto lebih dari 2 MB."
  if (kind === "video" && file.size > VIDEO_MAX) return "Video lebih dari 10 MB."
  if (file.size === 0) return "Berkas kosong."
  return null
}

/** Link chips of a message: `Foto 1`, `Video 1` (numbered per kind). */
export function attachmentChips(urls: string[]): Array<{ url: string; label: string }> {
  let photo = 0
  let video = 0
  return urls.filter((url) => url.startsWith("https://")).map((url) => {
    const isVideo = attachmentKind(url.split(/[?#]/)[0] ?? "") === "video"
    return { url, label: isVideo ? `Video ${++video}` : `Foto ${++photo}` }
  })
}

/** spec 04 §4.7: the type (and category) a Kendala & Klaim bucket suggests for `Buat Tiket`. */
export function suggestionFor(bucket: string): { type: TicketType; category?: Category } {
  if (bucket === "tidak_bergerak") return { type: "order", category: "StuckProgress" }
  if (bucket === "gagal_antar") return { type: "order", category: "RequestRedelivery" }
  if (bucket === "bisa_klaim") return { type: "damaged" }
  return { type: "order" }
}

const DEFAULT_REASON: Record<TicketType, string> = {
  order: "Sudah ada tiket pengiriman untuk resi ini",
  rts: "Klaim retur hanya untuk status RTS",
  damaged: "Belum bisa diklaim untuk status kiriman ini",
}

/** Why a type cannot be chosen (null = it can). Claims are never offered to a Kasir (spec 04 §4.1). */
export function typeBlock(type: TicketType, can: CanCreate | null, opts: { hasAwb: boolean; owner: boolean }): string | null {
  if (isClaim(type) && !opts.owner) return "Klaim hanya bisa diajukan pemilik gerai"
  if (!opts.hasAwb) return "Belum ada resi"
  if (!can) return null
  const v = can[type]
  if (v === true) return null
  return typeof v === "string" && v ? v : DEFAULT_REASON[type]
}

/** The type the create sheet starts on: the suggestion when it is allowed, else the first allowed type. */
export function initialType(suggested: TicketType | undefined, can: CanCreate | null, opts: { hasAwb: boolean; owner: boolean }): TicketType | null {
  const order: TicketType[] = suggested ? [suggested, "order", "damaged", "rts"] : ["order", "damaged", "rts"]
  return order.find((t) => typeBlock(t, can, opts) === null) ?? null
}

/** The tickets that take up a type this member could otherwise choose (one ticket per resi and type). */
export const takenTickets = (offered: TicketType[], items: TicketRow[]): TicketRow[] => offered.flatMap((type) => items.find((t) => t.type === type) ?? [])

/** A reply whose outcome is unknown (lost answer, server error): never resent blindly (spec 04 §4.5). */
export function isUncertainReply(status: number, code: string): boolean {
  return status === 0 || status >= 500 || code === "BAD_RESPONSE" || /UNCERTAIN|UNKNOWN/.test(code)
}

/**
 * The claim was made after the WIB day of its deadline. Mengantar's `isPastDeadline` also turns true for a claim that was
 * filed in time and is still open, so it cannot say this. Lost or damaged is not told: the later date decides.
 */
export function filedLate(t: Pick<TicketRow, "type" | "createdAt">, d: TicketDetail["deadlines"]): boolean {
  if (!d || t.createdAt === null || !isClaim(t.type)) return false
  const days = (t.type === "rts" ? [d.returnClaim] : [d.damagedClaim, d.lostClaim]).map(deadlineMs).filter((ms) => ms !== null).map((ms) => dayKey.format(ms))
  return days.length > 0 && dayKey.format(t.createdAt) > days.sort().at(-1)!
}
