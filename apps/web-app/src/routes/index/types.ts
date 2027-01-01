import type { Period } from "@gx/domain/period"
import { CalculatorIcon, CalendarClockIcon, ContactIcon, HourglassIcon, LayersIcon, PackageIcon, SearchIcon, TicketIcon, TriangleAlertIcon, TruckIcon, type LucideIcon, WalletIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import type { StatusTone, Tone, Trend } from "../../components/admin/page"
import { linkTo } from "../../components/admin/shell"
import { api, ApiError } from "../../lib/api"
import { KYC_LABEL, statusColour } from "../../lib/status"

// Beranda (DEC-276, visual 11 §3; supersedes the DEC-239 tile strip): owner = period filter → `Perlu dikerjakan`
// (Mendesak · Hari ini · Menunggu orang lain) → one row of linked figures (Estimasi Laba / Laba Kas apart) → stacked
// Non-COD/COD chart → riwayat → courier performance. Kasir = the same card and its day figures, without money.
export interface OwnerData {
  /** Any resi ever issued, not period-bound. */
  hasIssued: boolean
  kpi: {
    shipments: number
    shipmentsPrev: number
    nonCod: number
    cod: number
    paidIdr: number
    paidPrevIdr: number
    paidByMethod: { qris: number; tunai: number; transfer: number; deposit: number }
    unpaidCount: number
    unpaidIdr: number
    estimated_margin_idr: number | null
    cash_profit_idr: number | null
    cashProfitPending: number
    cashProfitReturned: number
    balance: { synced_balance_idr: number | null; reserve_idr: number; safe_balance_idr: number | null; reserveCount: number; syncedAt: number | null }
  }
  chart: Array<{ bucket: string; nonCod: number; cod: number; prev: number }>
  statuses: Array<{ status: string; shipments: number }>
  hours: number[]
  cities: Array<{ city: string; shipments: number }>
  recent: Array<{ slug: string; courier: string; recipient: string | null; due: number; payment: string; method: string | null; status: string; at: number }>
  couriers: Array<{ courier: string; shipments: number; delivered: number; rts: number; estimated_margin_idr: number }>
  topSenders: Array<{ id: string; name: string; reseller: boolean; shipments: number }>
  sources: Array<{ channel: string; shipments: number }>
  actions: { unpaid: number; unpaidHold: number; stuck: number; stuck2to4: number; stuck5plus: number; failed: number; deliveryFailed: number; claimable: number; variance: number; readyForPickup: number; ticketsReplied: number; claimsOpen: number }
}
export interface CounterData {
  /** Still served by the API; Shift Loket UI is deferred (DEC-241, TASK-704). */
  shift: { id: string; opened_at: number } | null
  today: { shipments: number; unpaid: number }
  actions: { unpaid: number; unpaidHold: number; failed: number; deliveryFailed: number; claimable: number; readyForPickup: number; ticketsReplied: number }
  drafts: Array<{ slug: string; recipient: string | null; created_at: number }>
}
/** Sent only until the gerai's first resi. `done: null` = the server does not know. */
export interface FirstShipment {
  steps: Array<{ id: string; label: string; detail: string; done: boolean | null; to: string; ctaLabel: string }>
  kycStatus: keyof typeof KYC_LABEL | null
}
export type Resp = { kind: "owner"; data: OwnerData; period: Period; firstShipment?: FirstShipment | null } | { kind: "counter"; data: CounterData; period: Period }

export const nf = new Intl.NumberFormat("id-ID")
export const METHOD: Record<string, string> = { qris: "QRIS", tunai: "Tunai", transfer: "Transfer", deposit: "Deposit" }
export const CHANNEL: Record<string, string> = { counter_pos: "Input di loket", counter_multi: "Paket Massal", minisite_qr: "QR dari situs gerai", api_mcp: "API" }

/** What to show for the asked query. An answer to this query survives a failed refresh; one to another query never
 *  hides the error. */
export function dashboardState(qs: string, answerQs: string | null, failed: { qs: string; msg: string } | null) {
  const fresh = answerQs === qs
  const msg = failed?.qs === qs ? failed.msg : null
  return { fresh, error: fresh ? null : msg, refreshFailed: fresh && msg !== null, loading: !fresh && msg === null }
}

/** The time of the data on screen: none beside an error, which stands in its place. */
export const shownTime = (state: { error: string | null }, at: number | null) => (state.error === null ? at : null)

/** The dates on the period control: the asked ones while they load, then the server's (it resolves `Hari ini` when it reads, also after midnight). Figures always carry the period of their own answer. */
export const shownPeriod = (asked: Period, answer: Resp | null, fresh: boolean): Period => (fresh && answer ? answer.period : asked)

export function useDashboard(params: Record<string, string>) {
  const [answer, setAnswer] = useState<{ qs: string; data: Resp; at: number } | null>(null)
  const [failed, setFailed] = useState<{ qs: string; msg: string } | null>(null)
  const [retrying, setRetrying] = useState(false)
  const gen = useRef(0)
  const qs = new URLSearchParams(params).toString()
  const load = useCallback(() => {
    const mine = ++gen.current
    api<Resp>(`/dashboard${qs ? `?${qs}` : ""}`)
      .then((data) => {
        if (mine !== gen.current) return
        setFailed(null)
        setAnswer({ qs, data, at: Date.now() })
        setRetrying(false)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setFailed({ qs, msg: e instanceof ApiError ? e.body.message : "Beranda tidak dapat dimuat." })
        setRetrying(false)
      })
  }, [qs])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  const loadedAt = answer?.at ?? null
  // No polling: coming back to the tab re-reads Beranda once it is 5 minutes old (one tenant-object read, no upstream call).
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible" && loadedAt !== null && Date.now() - loadedAt > 5 * 60_000) load()
    }
    document.addEventListener("visibilitychange", onShow)
    return () => document.removeEventListener("visibilitychange", onShow)
  }, [load, loadedAt])
  const retry = () => {
    setRetrying(true)
    load()
  }
  const state = dashboardState(qs, answer?.qs ?? null, failed)
  return { data: answer?.data ?? null, loadedAt: shownTime(state, loadedAt), retry, retrying, ...state }
}

export const statusTone = (s: string): StatusTone => statusColour(s)

/** A share in whole percent; 100% only when it is all of them, 0% only when it is none. */
export const wholePct = (part: number, all: number) => (part === 0 || part === all ? (part ? 100 : 0) : Math.min(99, Math.max(1, Math.round((part / all) * 100))))

/** Every hour that shares the highest count (several at a tie). */
export const peakHours = (hours: number[]) => hours.flatMap((n, h) => (n > 0 && n === Math.max(...hours) ? [h] : []))

/** Where parcels are, in the order of their way. Every status falls in exactly one place, so the counts add up to all. `Dibatalkan` shows only when a resi was cancelled. */
export function parcelPlaces(statuses: OwnerData["statuses"]): Array<{ label: string; tone: StatusTone; n: number }> {
  const of = (s: string): StatusTone => (s === "ready_for_pickup" ? "warn" : statusColour(s))
  const sum = (tone: StatusTone) => statuses.reduce((a, x) => a + (of(x.status) === tone ? x.shipments : 0), 0)
  const cancelled = sum("muted")
  return [
    { label: "Belum berangkat", tone: "warn", n: sum("warn") },
    { label: "Di jalan", tone: "primary", n: sum("primary") },
    { label: "Terkirim", tone: "safe", n: sum("safe") },
    { label: "Bermasalah", tone: "danger", n: sum("danger") },
    { label: "Retur", tone: "violet", n: sum("violet") },
    ...(cancelled ? [{ label: "Dibatalkan", tone: "muted" as const, n: cancelled }] : []),
  ]
}

export type WorkItem = { n: number; label: string; to: string; tone: "warn" | "danger" }
export type GroupTone = "danger" | "primary" | "violet"
export type WorkGroup = { title: string; tone: GroupTone; icon: LucideIcon; items: WorkItem[] }
// DEC-278, DEC-365 (visual 11 §7): each column carries its colour: surface, tile, dot and count.
export const GROUP_AREA: Record<GroupTone, string> = { danger: "border-danger/25 bg-danger-bg", primary: "border-primary/20 bg-brand-tint", violet: "border-violet/20 bg-violet-bg" }
export const GROUP_LINK: Record<GroupTone, string> = { danger: "border-danger/20 hover:border-danger/60", primary: "border-primary/15 hover:border-primary/60", violet: "border-violet/20 hover:border-violet/60" }
export const GROUP_OPEN: Record<GroupTone, string> = { danger: "bg-danger-bg text-danger group-hover:bg-danger group-hover:text-white", primary: "bg-brand-tint text-primary group-hover:bg-primary group-hover:text-white", violet: "bg-violet-bg text-violet group-hover:bg-violet group-hover:text-white" }
export const GROUP_CHIP: Record<GroupTone, string> = { danger: "bg-danger-bg text-danger", primary: "bg-brand-tint text-primary", violet: "bg-violet-bg text-violet" }
export const GROUP_TEXT: Record<GroupTone, string> = { danger: "text-danger", primary: "text-primary", violet: "text-violet" }
export const GROUP_DOT: Record<GroupTone, string> = { danger: "bg-danger", primary: "bg-primary", violet: "bg-violet" }

// DEC-276 / visual 11 §3: Mendesak blocks money or a parcel now, Hari ini is counter work due today (a ticket Mengantar
// answered is the gerai's turn), Menunggu orang lain waits on Mengantar CS or couriers (owner only). Same predicates as the lists they open (Kendala `umur`, Tiket tabs), so a
// count equals its list.
export const ownerWork = (a: OwnerData["actions"]): WorkGroup[] => [
  {
    title: "Mendesak",
    tone: "danger",
    icon: TriangleAlertIcon,
    items: [
      { n: a.failed, label: "Kiriman perlu tindakan", to: "/kiriman?tab=kendala&bucket=perlu_tindakan", tone: "danger" },
      { n: a.claimable, label: "Klaim belum diajukan", to: "/kiriman?tab=kendala&bucket=bisa_klaim&perlu=ajukan", tone: "danger" },
      { n: a.deliveryFailed, label: "Gagal diantar", to: "/kiriman?tab=kendala&bucket=gagal_antar", tone: "danger" },
      { n: a.unpaidHold, label: "Menunggu saldo Mengantar", to: "/kiriman?tab=menunggu-saldo", tone: "danger" },
      { n: a.stuck5plus, label: "Tidak bergerak 5 hari lebih", to: "/kiriman?tab=kendala&bucket=tidak_bergerak&umur=5%2B", tone: "danger" },
      { n: a.variance, label: "Selisih rekonsiliasi", to: "/keuangan?tab=selisih", tone: "danger" },
    ],
  },
  {
    title: "Hari ini",
    tone: "primary",
    icon: CalendarClockIcon,
    items: [
      { n: a.unpaid, label: "INV belum dibayar", to: "/kiriman?tab=belum-dibayar", tone: "warn" },
      { n: a.readyForPickup, label: "Siap dijemput kurir", to: "/kiriman?tab=pickup", tone: "warn" },
      { n: a.stuck2to4, label: "Tidak bergerak 2–4 hari", to: "/kiriman?tab=kendala&bucket=tidak_bergerak&umur=2-4", tone: "warn" },
      { n: a.ticketsReplied, label: "Tiket perlu dibalas", to: "/tiket?tab=perlu_dibalas", tone: "warn" },
    ],
  },
  {
    title: "Menunggu orang lain",
    tone: "violet",
    icon: HourglassIcon,
    items: [
      { n: a.claimsOpen, label: "Klaim sedang diproses", to: "/tiket?tab=diproses&jenis=klaim", tone: "warn" },
    ],
  },
]

export const counterWork = (a: CounterData["actions"]): WorkGroup[] => [
  {
    title: "Mendesak",
    tone: "danger",
    icon: TriangleAlertIcon,
    items: [
      { n: a.failed, label: "Kiriman perlu tindakan", to: "/kiriman?tab=kendala&bucket=perlu_tindakan", tone: "danger" },
      { n: a.claimable, label: "Klaim belum diajukan", to: "/kiriman?tab=kendala&bucket=bisa_klaim&perlu=ajukan", tone: "danger" },
      { n: a.deliveryFailed, label: "Gagal diantar", to: "/kiriman?tab=kendala&bucket=gagal_antar", tone: "danger" },
      { n: a.unpaidHold, label: "Menunggu saldo Mengantar", to: "/kiriman?tab=menunggu-saldo", tone: "danger" },
    ],
  },
  {
    title: "Hari ini",
    tone: "primary",
    icon: CalendarClockIcon,
    items: [
      { n: a.unpaid, label: "INV belum dibayar", to: "/kiriman?tab=belum-dibayar", tone: "warn" },
      { n: a.readyForPickup, label: "Siap dijemput kurir", to: "/kiriman?tab=pickup", tone: "warn" },
      { n: a.ticketsReplied, label: "Tiket perlu dibalas", to: "/tiket?tab=perlu_dibalas", tone: "warn" },
    ],
  },
]

/** A figure's link. The router JSON-quotes a numeric string in the URL, so `terbit=1` travels as a number. */
export function figureLink(target: string) {
  const { to, search } = linkTo(target)
  return { to, search: search?.terbit ? { ...search, terbit: 1 } : search }
}

export function bucketLabel(p: Period, b: string): string {
  if (p.granularity === "hour") return `${b.slice(11, 13)}.00`
  const [, m, d] = b.split("-")
  return `${Number(d)}/${Number(m)}`
}

export type Shortcut = { label: string; to: string; icon: LucideIcon }
export const OWNER_SHORTCUTS: Shortcut[] = [
  { label: "Kiriman Satuan", to: "/kasir", icon: PackageIcon },
  { label: "Paket Massal", to: "/kasir/multi", icon: LayersIcon },
  { label: "Cek Ongkir", to: "/kasir/cek-cepat", icon: CalculatorIcon },
  { label: "Cek Resi", to: "/kasir/cek-resi", icon: SearchIcon },
  { label: "Buat Tiket", to: "/tiket?buat=1", icon: TicketIcon },
  { label: "Pickup", to: "/kiriman?tab=pickup", icon: TruckIcon },
  { label: "Kontak", to: "/kontak/pengirim", icon: ContactIcon },
  { label: "Keuangan", to: "/keuangan", icon: WalletIcon },
]
// Kasir has no Keuangan (server menu keys); Kendala takes its place.
export const COUNTER_SHORTCUTS: Shortcut[] = [...OWNER_SHORTCUTS.slice(0, 7), { label: "Kendala", to: "/kiriman?tab=kendala", icon: TriangleAlertIcon }]

export type RailItem = { icon: LucideIcon; tone?: Tone; label: string; value: string; to?: string; warn?: boolean; primary?: boolean; unavailable?: boolean; footer?: string }
export type MobilePrimaryItem = { icon: LucideIcon; tone?: Tone; label: string; value: string; footer?: string; trend?: Trend | null; to?: string; warn?: boolean }
