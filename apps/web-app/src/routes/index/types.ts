import type { Period } from "@gx/domain/period"
import { CalculatorIcon, CalendarClockIcon, ContactIcon, HourglassIcon, LayersIcon, PackageIcon, SearchIcon, TicketIcon, TriangleAlertIcon, TruckIcon, type LucideIcon, WalletIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import type { StatusTone, Trend } from "../../components/admin/page"
import { linkTo } from "../../components/admin/shell"
import { api, ApiError } from "../../lib/api"
import { KYC_LABEL, statusColour } from "../../lib/status"
import { rp } from "../kasir/quote-panel"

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
  chart: Array<{ bucket: string; nonCod: number; cod: number }>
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
export const short = (n: number) => (Math.abs(n) >= 1_000_000 ? `Rp ${(n / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 2 })} jt` : rp(n))
export const METHOD: Record<string, string> = { qris: "QRIS", tunai: "Tunai", transfer: "Transfer", deposit: "Deposit" }
export const CHANNEL: Record<string, string> = { counter_pos: "Input di loket", counter_multi: "Paket Massal", minisite_qr: "QR dari situs gerai", api_mcp: "API" }

export function useDashboard(params: Record<string, string>) {
  const [data, setData] = useState<Resp | null>(null)
  const [loadedQs, setLoadedQs] = useState<string | null>(null)
  const [errState, setErrState] = useState<{ qs: string; msg: string } | null>(null)
  const [loadedAt, setLoadedAt] = useState<number | null>(null)
  const gen = useRef(0)
  const qs = new URLSearchParams(params).toString()
  const load = useCallback(() => {
    const mine = ++gen.current
    api<Resp>(`/dashboard${qs ? `?${qs}` : ""}`)
      .then((r) => {
        if (mine !== gen.current) return
        setErrState(null)
        setData(r)
        setLoadedQs(qs)
        setLoadedAt(Date.now())
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setErrState({ qs, msg: e instanceof ApiError ? e.body.message : "Beranda tidak dapat dimuat." })
        setLoadedQs(qs)
      })
  }, [qs])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  // No polling: coming back to the tab re-reads Beranda once it is 5 minutes old (one tenant-object read, no upstream call).
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible" && loadedAt !== null && Date.now() - loadedAt > 5 * 60_000) load()
    }
    document.addEventListener("visibilitychange", onShow)
    return () => document.removeEventListener("visibilitychange", onShow)
  }, [load, loadedAt])
  const error = errState?.qs === qs ? errState.msg : null
  const loading = loadedQs !== qs && !error
  return { data, error, loading, load, loadedAt }
}

export const statusTone = (s: string): StatusTone => statusColour(s)

export type WorkItem = { n: number; label: string; to: string; tone: "warn" | "danger" }
export type GroupTone = "danger" | "primary" | "violet"
export type WorkGroup = { title: string; tone: GroupTone; icon: LucideIcon; items: WorkItem[] }
// DEC-278 (visual 11 §7): each column carries its colour — tile, dot and count.
export const GROUP_TILE: Record<GroupTone, string> = { danger: "bg-danger-bg text-danger", primary: "bg-brand-tint text-primary", violet: "bg-violet-bg text-violet" }
export const GROUP_TEXT: Record<GroupTone, string> = { danger: "text-danger", primary: "text-primary", violet: "text-violet" }
export const GROUP_DOT: Record<GroupTone, string> = { danger: "bg-danger", primary: "bg-primary", violet: "bg-violet" }

// DEC-276 / visual 11 §3: Mendesak blocks money or a parcel now, Hari ini is counter work due today, Menunggu orang
// lain waits on Mengantar CS or couriers. Same predicates as the lists they open (Kendala `umur`, Tiket tabs), so a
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
    ],
  },
  {
    title: "Menunggu orang lain",
    tone: "violet",
    icon: HourglassIcon,
    items: [
      { n: a.ticketsReplied, label: "Tiket perlu dibalas", to: "/tiket?tab=perlu_dibalas", tone: "warn" },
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
    ],
  },
  { title: "Menunggu orang lain", tone: "violet", icon: HourglassIcon, items: [{ n: a.ticketsReplied, label: "Tiket perlu dibalas", to: "/tiket?tab=perlu_dibalas", tone: "warn" }] },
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

export type RailItem = { icon: LucideIcon; label: string; value: string; to?: string; warn?: boolean; primary?: boolean; unavailable?: boolean; footer?: string }
export type MobilePrimaryItem = { icon: LucideIcon; label: string; value: string; footer?: string; trend?: Trend | null; to?: string; warn?: boolean }
