import { Link } from "@tanstack/react-router"
import { DownloadIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { AnchorButton } from "../../components/admin/link-button"
import { CalloutAlert } from "../../components/admin/page"
import { api, ApiError } from "../../lib/api"
import { useTabReturnReload } from "../../lib/use-fresh"
import { dashboardState } from "../index/types"
import { RefreshFailed } from "../index/work-cards"
import { rp } from "../kasir/quote-panel"

// `Keuangan` (visual 06 §3, visual 07 `/keuangan`, spec 09; owner only — the API refuses Kasir): synced balance,
// Saldo Aman, COD waiting, counter cash → tabs Ringkasan & Saldo · Mutasi Mengantar · Laba per Kiriman · Aktivitas
// Anggota · Cadangan Retur · Selisih (also the Keuangan sidebar sub-tree, DEC-241). The `Kas & Shift` tab is deferred with Shift Loket (TASK-704).
// TASK-1225: one period (`?periode=` or `?dari=&sampai=`, default 30 days) moves the profit summary, both lists, their
// CSV and Aktivitas Anggota. Balance, reserve, COD waiting, debt to senders and Selisih are always the current state.
export interface Summary {
  balance: number | null
  safeBalance: number | null
  reserve: number
  codWaiting: { count: number; amount: number }
  counterToday: { tunai: number; qris: number; transfer: number }
  unpaidHold: { count: number; amount: number | null }
  payableToSenders: number
  estimated_margin_idr: number | null
  cash_profit_idr: number | null
  lastSync: { at: number | null; status: string | null; error: string | null }
}
export interface Mutation { invoice_id: string; inv_number: string | null; type: string; type_label: string; settled: boolean; order_count: number; slug_count: number; status: string | null; status_label: string; amount_idr: number | null; balance_amount_idr: number | null; provider_created_at: number | null; link_state: string; slugs: string[] }
export interface Line { idx: number; slug: string | null; awb_number: string | null; cod_amount_idr: number | null; estimated_special_price_idr: number | null; amount_idr: number | null }
export interface Profit { slug: string; issued_at: number; estimated_margin_idr: number | null; cash_profit_idr: number | null; cod_lost_label: string | null; deductions: string[]; quote_drift: number }
export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number; totalPages: number }
export interface Sum { count: number; idr: number }
export interface Person { key: string; name: string; role: "gerai_admin" | "cashier" | null; inv: number; cancelled: number; paid: Record<"tunai" | "qris" | "transfer" | "deposit", Sum>; voids: Sum; payouts: Sum; payoutVoids: Sum }
export interface Void { id: string; kind: "void_payment" | "cancel" | "void_sender_payout"; slug: string; at: number; name: string; amount_idr: number | null; method: string | null; reason: string | null }
export interface Activity { people: Person[]; voids: Paged<Void> }
export interface Access { id: string; at: number; name: string; slug: string; action: "label.reprint" | "label.proof_reprint" | "true_sender_reveal"; reason: string | null }
export interface Owed { slug: string; sender: string | null; sender_brand: string | null; status: string; payable_idr: number; paid_idr: number; remaining_idr: number; matched: boolean; blocked: boolean }
export interface Discrepancy { id: string; kind: string; invoice_id: string; shipment_slug: string | null; expected_idr: number | null; actual_idr: number | null; detail: string | null; created_at: number }
export interface Reserve { slug: string; kind: "retur" | "tagihan" | "sengketa"; status: string; amount_idr: number }
export interface Finance { summary: Summary; discrepancies: Discrepancy[]; /** Every open Selisih; `discrepancies` holds the newest `LIST_LIMIT`. */ discrepancyCount: number; cashProfitPending: number; reserve: Reserve[]; codPaidOutToday: { tunai: number; transfer: number } | null }

export const TABS = [
  { id: "ringkasan", label: "Ringkasan & Saldo" },
  { id: "mutasi", label: "Mutasi Mengantar" },
  { id: "laba", label: "Laba per Kiriman" },
  { id: "aktivitas", label: "Aktivitas Anggota" },
  { id: "cadangan", label: "Cadangan Retur" },
  { id: "selisih", label: "Selisih" },
] as const
/** `?jenis=` of Mutasi Mengantar (`JENIS` in `finance/lists.ts`). */
export const JENIS = [
  { value: "semua", label: "Semua" },
  { value: "cod", label: "COD cair" },
  { value: "pembayaran", label: "Pembayaran" },
  { value: "topup", label: "Top-up" },
  { value: "pengembalian", label: "Pengembalian" },
  { value: "penarikan", label: "Penarikan" },
  { value: "lainnya", label: "Lainnya" },
]
export type Tab = (typeof TABS)[number]["id"]
/** Tabs whose figures follow the chosen period; the others show the current state. */
export const PERIOD_TABS = new Set<Tab>(["ringkasan", "mutasi", "laba", "aktivitas"])
export const KIND_LABEL: Record<string, string> = { unknown_type: "Tipe belum dikenali", unmatched: "Tidak cocok dengan INV", cod_credit_differs: "COD cair berbeda", debit_differs: "Potongan berbeda", adjustment: "Penyesuaian berat/tujuan", balance_gap: "Saldo berjalan tidak cocok" }
export { when } from "./model"

/** `GET /finance` returns at most this many newest Selisih rows (`finance/view.ts`). */
export const LIST_LIMIT = 100
/** The CSV stops here (`CSV_MAX_ROWS` in `finance/lists.ts`); the page says so before the download. */
export const CSV_MAX_ROWS = 5000

export type Search = { tab?: Tab; periode?: string; dari?: string; sampai?: string; jenis?: string; daftar?: string; page?: number | string }

/**
 * One period-bound answer. While another period or page loads, `data` is the previous answer (of `from`) and `stale` is
 * true. `version` reads the same path again when it changes: a new WIB day (a preset then means other dates) or a
 * finished sync. It is also read again when the owner comes back to a tab left for more than 5 minutes (visual 11 §5).
 * A re-read that fails keeps `data` and gives `notice`: its time and `Coba lagi`, as on Beranda.
 */
export function usePeriodData<T>(path: string | null, fallback: string, version?: string) {
  const [got, setGot] = useState<{ path: string; version?: string; data: T; at: number } | null>(null)
  const [failed, setFailed] = useState<{ qs: string; msg: string } | null>(null)
  const [retrying, setRetrying] = useState(false)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    if (path === null) return
    api<T>(path)
      .then((data) => {
        if (mine !== gen.current) return
        setFailed(null)
        setGot({ path, version, data, at: Date.now() })
        setRetrying(false)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setFailed({ qs: path, msg: e instanceof ApiError ? e.body.message : fallback })
        setRetrying(false)
      })
  }, [path, fallback, version])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  useTabReturnReload(load, got?.at ?? null)
  const retry = () => {
    setRetrying(true)
    load()
  }
  const { error, refreshFailed } = dashboardState(path ?? "", got?.path ?? null, failed)
  const notice = refreshFailed ? <RefreshFailed at={got?.at ?? null} retrying={retrying} onRetry={retry} /> : null
  return { data: got?.data ?? null, loadedAt: got?.at ?? null, from: got?.path ?? null, stale: got !== null && (got.path !== path || got.version !== version), error, notice, load, retry, retrying }
}

export function Figure({ label, value, note, children }: { label: string; value: string; note?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl leading-none font-bold tracking-[-0.02em] text-slate-950 tabular-nums">{value}</p>
      {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
      {children}
    </div>
  )
}

export interface ListProps { qs: string; page: number; onPage: (n: number) => void; periodLabel: string }
export const fade = (stale: boolean) => (stale ? "opacity-60 transition-opacity" : "")
export const signed = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${rp(v)}`)

/** CSV of the whole period; past the row limit it says how much is missing before the download. */
export function CsvButton({ kind, qs, total, label = "Ekspor CSV" }: { kind: "mutasi" | "laba" | "rincian"; qs: string; total: number; label?: string }) {
  if (!total) return null
  return <AnchorButton variant="outline" href={`/api/app/finance-export.csv?kind=${kind}&${qs}`}><DownloadIcon aria-hidden data-icon="inline-start" /> {label}</AnchorButton>
}
export function CsvCut({ total, file = "CSV" }: { total: number; file?: string }) {
  if (total <= CSV_MAX_ROWS) return null
  const n = (v: number) => v.toLocaleString("id-ID")
  return <CalloutAlert title={`${file} akan terpotong`}>Periode ini berisi {n(total)} baris, sedangkan satu CSV memuat {n(CSV_MAX_ROWS)} baris terbaru. Pilih periode yang lebih pendek agar semua baris ikut.</CalloutAlert>
}

export const InvLink = ({ slug, phone }: { slug: string; phone?: boolean }) => (
  <Link to="/kiriman/$slug" params={{ slug }} className={`inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums ${phone ? "" : "md:min-h-6"}`}>INV {slug.toUpperCase()}</Link>
)
