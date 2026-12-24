import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { paramsOf, periodFromParams, rangeLabel, resolvePreset, type Period } from "@gx/domain/period"
import { ArrowLeftRightIcon, BanIcon, BanknoteIcon, CircleCheckIcon, DownloadIcon, PackageIcon, RefreshCwIcon, ScaleIcon, ShieldCheckIcon, StoreIcon, TrendingUpIcon, Undo2Icon, UsersIcon, WalletIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { CalloutAlert, MetricCard, MetricGrid, SectionCard, StatusBadge } from "../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../components/admin/pagination"
import { PeriodFilter } from "../../components/period-filter/period-filter"
import { Button } from "../../components/ui/button"
import { Field, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Separator } from "../../components/ui/separator"
import { api, ApiError } from "../../lib/api"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { rp } from "../kasir/quote-panel"
import { AnchorButton, LinkButton } from "../../components/admin/link-button"

// `Keuangan` (visual 06 §3, visual 07 `/keuangan`, spec 09; owner only — the API refuses Kasir): synced balance,
// Saldo Aman, COD waiting, counter cash → tabs Ringkasan & Saldo · Mutasi Mengantar · Laba per Kiriman · Aktivitas
// Anggota · Cadangan Retur · Selisih (also the Keuangan sidebar sub-tree, DEC-241). The `Kas & Shift` tab is deferred with Shift Loket (TASK-704).
// TASK-1225: one period (`?periode=` or `?dari=&sampai=`, default 30 days) moves the profit summary, both lists, their
// CSV and Aktivitas Anggota. Balance, reserve, COD waiting, debt to senders and Selisih are always the current state.
interface Summary {
  balance: number | null
  safeBalance: number | null
  reserve: number
  codWaiting: { count: number; amount: number }
  counterToday: { tunai: number; qris: number; transfer: number }
  unpaidHold: { count: number; amount: number }
  payableToSenders: number
  estimated_margin_idr: number
  cash_profit_idr: number
  lastSync: { at: number | null; status: string | null; error: string | null }
}
interface Mutation { invoice_id: string; inv_number: string | null; type_label: string; status: string | null; status_label: string; amount_idr: number | null; balance_amount_idr: number | null; provider_created_at: number | null; link_state: string; slugs: string | null }
interface Profit { slug: string; issued_at: number; estimated_margin_idr: number | null; cash_profit_idr: number | null; quote_drift: number }
interface Paged<T> { items: T[]; total: number; page: number; pageSize: number; totalPages: number }
interface Sum { count: number; idr: number }
interface Person { key: string; name: string; role: "gerai_admin" | "cashier" | null; inv: number; cancelled: number; paid: Record<"tunai" | "qris" | "transfer" | "deposit", Sum>; voids: Sum }
interface Void { id: string; kind: "void_payment" | "cancel"; slug: string; at: number; name: string; amount_idr: number | null; method: string | null; reason: string | null }
interface Activity { people: Person[]; voids: Paged<Void> }
interface Discrepancy { id: string; kind: string; invoice_id: string; shipment_slug: string | null; expected_idr: number | null; actual_idr: number | null; detail: string | null; created_at: number }
interface Reserve { slug: string; kind: "retur" | "sengketa"; status: string; amount_idr: number }
interface Finance { summary: Summary; discrepancies: Discrepancy[]; reserve: Reserve[] }

const TABS = [
  { id: "ringkasan", label: "Ringkasan & Saldo" },
  { id: "mutasi", label: "Mutasi Mengantar" },
  { id: "laba", label: "Laba per Kiriman" },
  { id: "aktivitas", label: "Aktivitas Anggota" },
  { id: "cadangan", label: "Cadangan Retur" },
  { id: "selisih", label: "Selisih" },
] as const
type Tab = (typeof TABS)[number]["id"]
/** Tabs whose figures follow the chosen period; the others show the current state. */
const PERIOD_TABS = new Set<Tab>(["ringkasan", "mutasi", "laba", "aktivitas"])
const KIND_LABEL: Record<string, string> = { unknown_type: "Tipe belum dikenali", unmatched: "Tidak cocok dengan INV", cod_credit_differs: "COD cair berbeda", debit_differs: "Potongan berbeda", adjustment: "Penyesuaian berat/tujuan", balance_gap: "Saldo berjalan tidak cocok" }
const when = (ms: number | null) => (ms ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms) : "—")
const ago = (ms: number | null) => {
  if (!ms) return "belum pernah"
  const m = Math.round((Date.now() - ms) / 60_000)
  return m < 1 ? "baru saja" : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 1440)} hari lalu`
}

/** `GET /finance` returns at most this many newest Selisih rows (`finance/view.ts`). */
const LIST_LIMIT = 100
/** The CSV stops here (`CSV_MAX_ROWS` in `finance/lists.ts`); the page says so before the download. */
const CSV_MAX_ROWS = 5000

type Search = { tab?: Tab; periode?: string; dari?: string; sampai?: string; page?: number | string }

/** One period-bound answer. While another period or page loads, `data` is the previous answer and `stale` is true. */
function usePeriodData<T>(path: string, fallback: string) {
  const [got, setGot] = useState<{ path: string; data: T } | null>(null)
  const [failed, setFailed] = useState<{ path: string; message: string } | null>(null)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<T>(path)
      .then((data) => {
        if (mine !== gen.current) return
        setFailed(null)
        setGot({ path, data })
      })
      .catch((e) => {
        if (mine === gen.current) setFailed({ path, message: e instanceof ApiError ? e.body.message : fallback })
      })
  }, [path, fallback])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  return { data: got?.data ?? null, stale: got !== null && got.path !== path, error: failed?.path === path ? failed.message : null, load }
}

export function KeuanganPage() {
  const search = useSearch({ strict: false }) as Search
  const navigate = useNavigate()
  const tab: Tab = search.tab && TABS.some((t) => t.id === search.tab) ? search.tab : "ringkasan"
  const [mountedAt] = useState(() => Date.now())
  const asked = !!(search.periode || (search.dari && search.sampai))
  const period = useMemo(() => (asked ? periodFromParams(search, mountedAt) : resolvePreset("30d", mountedAt)), [asked, search, mountedAt])
  const periodQs = new URLSearchParams(paramsOf(period)).toString()
  const page = Math.max(1, Math.floor(Number(search.page)) || 1)
  const { data: d, stale, error, load } = usePeriodData<Finance>(`/finance?${periodQs}`, "Keuangan tidak dapat dimuat.")
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [syncing, setSyncing] = useState(false)
  // A finished sync may have added rows: the open list is read again.
  const [syncs, setSyncs] = useState(0)
  const go = (p: Partial<Search>) => void navigate({ to: "/keuangan", search: { ...search, page: undefined, ...p } as never })
  const list = { qs: periodQs, page, onPage: (n: number) => go({ page: n === 1 ? undefined : n }), periodLabel: rangeLabel(period, true) }
  // Phone: keep the active tab visible in its strip (scrolls the strip only, never the page).
  const strip = useRef<HTMLElement>(null)
  const loaded = d !== null
  useEffect(() => {
    const nav = strip.current
    const active = nav?.querySelector<HTMLElement>("[aria-current=page]")
    if (!nav || !active) return
    const n = nav.getBoundingClientRect()
    const a = active.getBoundingClientRect()
    nav.scrollLeft += a.left + a.width / 2 - (n.left + n.width / 2)
  }, [tab, loaded])
  async function sync() {
    if (syncing) return
    setSyncing(true)
    setMsg(null)
    try {
      const r = await api<{ rows: number; newRows: number; error: string | null }>("/finance/sync", { body: {} })
      setMsg(r.error ? { tone: "danger", text: "Mengantar belum bisa dihubungi. Coba lagi sebentar lagi." } : { tone: "safe", text: `Sinkron selesai: ${r.newRows} mutasi baru.` })
      load()
      setSyncs((n) => n + 1)
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof ApiError ? e.body.message : "Sinkronisasi gagal." })
    } finally {
      setSyncing(false)
    }
  }
  // `error` stays until a finance sync succeeds; the hourly status poll overwrites `status`.
  const syncFailed = !!d && (!!d.summary.lastSync.error || d.summary.lastSync.status === "error")
  const header = (
    <PageTitle title="Keuangan" description={d ? `Sinkron terakhir: ${ago(d.summary.lastSync.at)}${syncFailed ? " (percobaan terakhir gagal)" : ""}` : undefined}>
      <Button onClick={sync} disabled={syncing}><RefreshCwIcon aria-hidden className={syncing ? "animate-spin" : ""} /> {syncing ? "Menyinkronkan…" : "Sinkronkan Sekarang"}</Button>
    </PageTitle>
  )
  if (error) return <div>{header}<ErrorState message={error} onRetry={load} /></div>
  if (!d) return <div>{header}<LoadingState label="Memuat keuangan" rows={4} /></div>
  const s = d.summary
  return (
    <div className="flex min-w-0 flex-col gap-4 md:gap-5">
      {header}
      {msg ? <p role={msg.tone === "danger" ? "alert" : "status"} className={`-mt-2 text-base md:text-sm font-medium ${msg.tone === "danger" ? "text-danger" : "text-safe"}`}>{msg.text}</p> : null}
      {syncFailed ? (
        <CalloutAlert title="Sinkron terakhir gagal">
          {s.lastSync.at ? `Saldo dan mutasi di halaman ini per ${when(s.lastSync.at)} WIB.` : "Saldo dan mutasi belum pernah tersinkron."} Tekan Sinkronkan Sekarang untuk mencoba lagi.
        </CalloutAlert>
      ) : null}
      {/* Phone: the cards and the waiting-balance notice show on Ringkasan only, so a tab opens on its own content. */}
      <div className={`flex min-w-0 flex-col gap-4 md:gap-5 ${tab === "ringkasan" ? "" : "max-md:hidden"}`}>
        <MetricGrid>
          <MetricCard icon={WalletIcon} label="Saldo Mengantar" value={s.balance === null ? "Belum sinkron" : rp(s.balance)} footer="Top-up dilakukan di aplikasi Mengantar" />
          <MetricCard icon={ShieldCheckIcon} label="Saldo aman tersedia" value={s.safeBalance === null ? "—" : rp(s.safeBalance)} footer={`Cadangan retur ${rp(s.reserve)}`} />
          <MetricCard icon={BanknoteIcon} label="COD menunggu cair" value={rp(s.codWaiting.amount)} footer={`Perkiraan dari ${s.codWaiting.count} INV · termasuk hak pengirim`} />
          <MetricCard icon={StoreIcon} label="Kas loket hari ini" value={rp(s.counterToday.tunai + s.counterToday.qris + s.counterToday.transfer)} footer={`Tunai ${rp(s.counterToday.tunai)} · QRIS ${rp(s.counterToday.qris)} · Transfer ${rp(s.counterToday.transfer)}`} />
        </MetricGrid>
        <p className="text-xs text-muted-foreground">Angka di atas adalah posisi saat ini dan tidak mengikuti periode yang dipilih.</p>
        {s.unpaidHold.count ? (
          <CalloutAlert
            title={`${s.unpaidHold.count} kiriman (${rp(s.unpaidHold.amount)}) menunggu saldo Mengantar`}
            action={<LinkButton variant="outline" size="sm" to="/kiriman" search={{ tab: "menunggu-saldo" } as never}>Lihat kiriman</LinkButton>}
          >
            Isi saldo di aplikasi Mengantar, lalu tekan Sinkronkan Sekarang — resinya diterbitkan otomatis.
          </CalloutAlert>
        ) : null}
      </div>
      <nav ref={strip} aria-label="Bagian keuangan" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <ul className="flex w-max gap-0.5 rounded-lg bg-slate-100/90 p-1 md:w-fit md:max-w-full md:flex-wrap">
          {TABS.map((t) => (
            <li key={t.id}>
              {/* `explicitUndefined`: otherwise the router marks Ringkasan (no `tab`) as current on every tab. */}
              <Link to="/keuangan" search={{ ...search, tab: t.id === "ringkasan" ? undefined : t.id, page: undefined } as never} activeOptions={{ explicitUndefined: true }} aria-current={t.id === tab ? "page" : undefined} className={`flex h-11 items-center gap-1.5 rounded-md px-3 text-base whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-8 md:text-sm ${t.id === tab ? "bg-white font-medium text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]" : "text-muted-foreground hover:text-slate-900 active:text-slate-950"}`}>
                {t.label}{t.id === "selisih" && d.discrepancies.length ? <span className="rounded-full bg-danger-bg px-1.5 text-xs font-semibold text-danger tabular-nums">{d.discrepancies.length >= LIST_LIMIT ? `${LIST_LIMIT}+` : d.discrepancies.length}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {/* One instance on every period tab, so switching tabs never tears down an open period list. */}
      {PERIOD_TABS.has(tab) ? <div className="flex min-w-0"><PeriodFilter value={period} onChange={(p: Period) => go({ periode: undefined, dari: undefined, sampai: undefined, ...paramsOf(p) })} /></div> : null}
      {tab === "ringkasan" ? (
        <SectionCard id="laba" icon={TrendingUpIcon} title="Ringkasan laba" description={`${rangeLabel(period, true)} · dua angka laba tidak pernah dijumlahkan`}>
          <div className="grid gap-5 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
            <Figure label="Estimasi Laba" value={stale ? "…" : rp(s.estimated_margin_idr)} note="Dari selisih tarif saat resi terbit" />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Laba Kas" value={stale ? "…" : rp(s.cash_profit_idr)} note="Sudah lunas dan cocok dengan Mengantar" />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Utang COD ke pengirim (saat ini)" value={rp(s.payableToSenders)} note="Belum dibayarkan ke pengirim, semua periode" />
          </div>
        </SectionCard>
      ) : null}
      {tab === "mutasi" ? <Mutations key={syncs} {...list} /> : null}
      {tab === "laba" ? <Profits key={syncs} {...list} /> : null}
      {tab === "aktivitas" ? <ActivityView {...list} /> : null}
      {tab === "cadangan" ? <ReserveList rows={d.reserve} /> : null}
      {tab === "selisih" ? <Discrepancies rows={d.discrepancies} onResolved={load} /> : null}
    </div>
  )
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl leading-none font-bold tracking-[-0.02em] text-slate-950 tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  )
}

interface ListProps { qs: string; page: number; onPage: (n: number) => void; periodLabel: string }
const fade = (stale: boolean) => (stale ? "opacity-60 transition-opacity" : "")
const signed = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${rp(v)}`)

/** CSV of the whole period; past the row limit it says how much is missing before the download. */
function CsvButton({ kind, qs, total }: { kind: "mutasi" | "laba"; qs: string; total: number }) {
  if (!total) return null
  return <AnchorButton variant="outline" href={`/api/app/finance-export.csv?kind=${kind}&${qs}`}><DownloadIcon aria-hidden data-icon="inline-start" /> Ekspor CSV</AnchorButton>
}
function CsvCut({ total }: { total: number }) {
  if (total <= CSV_MAX_ROWS) return null
  const n = (v: number) => v.toLocaleString("id-ID")
  return <CalloutAlert title="CSV akan terpotong">Periode ini berisi {n(total)} baris, sedangkan satu CSV memuat {n(CSV_MAX_ROWS)} baris terbaru. Pilih periode yang lebih pendek agar semua baris ikut.</CalloutAlert>
}

function Mutations({ qs, page, onPage, periodLabel }: ListProps) {
  const { data: d, stale, error, load } = usePeriodData<Paged<Mutation>>(`/finance/rows?kind=mutasi&${qs}&page=${page}`, "Mutasi tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat mutasi" rows={5} />
  const unmatched = (m: Mutation) => m.link_state === "unlinked" || m.link_state === "partial"
  return (
    <div className={`flex min-w-0 flex-col gap-4 ${fade(stale)}`} aria-busy={stale}>
      <CsvCut total={d.total} />
      <SectionCard id="mutasi" icon={ArrowLeftRightIcon} title="Mutasi Mengantar" description="Mutasi saldo dari Mengantar, terbaru di atas" action={<CsvButton kind="mutasi" qs={qs} total={d.total} />}>
        <DataTableShell
          caption="Mutasi saldo Mengantar"
          rows={d.items}
          rowKey={(m) => m.invoice_id}
          empty={<EmptyState icon={ArrowLeftRightIcon} title="Tidak ada mutasi" body={`Belum ada mutasi tersinkron pada ${periodLabel}. Pilih periode lain atau tekan Sinkronkan Sekarang.`} />}
          footer={<PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="mutasi" loading={stale} />}
          columns={[
            { key: "waktu", header: "Waktu", cell: (m) => <span className="tabular-nums">{when(m.provider_created_at)}</span> },
            { key: "jenis", header: "Jenis", cell: (m) => <span className="font-medium">{m.type_label}</span> },
            { key: "ref", header: "Referensi", cell: (m) => <span className="tabular-nums">{m.inv_number ?? m.invoice_id}{m.slugs ? <span className="block max-w-56 text-xs whitespace-normal text-muted-foreground">INV {m.slugs.toUpperCase()}</span> : null}</span> },
            { key: "status", header: "Status", cell: (m) => <StatusBadge tone={unmatched(m) ? "warn" : m.status === "statusCleared" || !m.status ? "safe" : m.status === "statusFailed" ? "danger" : "muted"}>{unmatched(m) ? "Belum cocok semua" : m.status_label}</StatusBadge> },
            { key: "jumlah", header: "Jumlah", align: "right", cell: (m) => <span className={(m.amount_idr ?? 0) > 0 ? "font-medium text-safe" : "font-medium"}>{signed(m.amount_idr)}</span> },
            { key: "saldo", header: "Saldo", align: "right", wide: true, cell: (m) => (m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)) },
          ]}
          mobile={(m) => (
            <div className="flex flex-col gap-1 text-base md:text-sm">
              <span className="flex justify-between gap-2"><span className="font-medium">{m.type_label}</span><span className={`tabular-nums ${(m.amount_idr ?? 0) > 0 ? "font-medium text-safe" : "font-medium"}`}>{signed(m.amount_idr)}</span></span>
              <span className="text-muted-foreground tabular-nums">{when(m.provider_created_at)} · {m.inv_number ?? m.invoice_id}{m.slugs ? ` · INV ${m.slugs.toUpperCase()}` : ""}</span>
              {m.status && m.status !== "statusCleared" ? <span className={m.status === "statusFailed" ? "font-medium text-danger" : "text-muted-foreground"}>Status: {m.status_label}</span> : null}
              <span className="text-muted-foreground tabular-nums">Saldo {m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)}{unmatched(m) ? " · belum cocok semua" : ""}</span>
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}

const InvLink = ({ slug, phone }: { slug: string; phone?: boolean }) => (
  <Link to="/kiriman/$slug" params={{ slug }} className={`inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums ${phone ? "" : "md:min-h-6"}`}>INV {slug.toUpperCase()}</Link>
)

function Profits({ qs, page, onPage, periodLabel }: ListProps) {
  const { data: d, stale, error, load } = usePeriodData<Paged<Profit>>(`/finance/rows?kind=laba&${qs}&page=${page}`, "Laba per kiriman tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat laba per kiriman" rows={5} />
  return (
    <div className={`flex min-w-0 flex-col gap-4 ${fade(stale)}`} aria-busy={stale}>
      <CsvCut total={d.total} />
      <SectionCard id="laba-inv" icon={TrendingUpIcon} title="Laba per Kiriman" description="Estimasi saat resi terbit dan Laba Kas setelah cocok dengan Mengantar" action={<CsvButton kind="laba" qs={qs} total={d.total} />}>
        <DataTableShell
          caption="Laba per Kiriman"
          rows={d.items}
          rowKey={(p) => p.slug}
          empty={<EmptyState icon={PackageIcon} title="Tidak ada kiriman" body={`Tidak ada resi yang terbit pada ${periodLabel}. Laba per kiriman muncul setelah resi terbit.`} />}
          footer={<PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="kiriman" loading={stale} />}
          columns={[
            { key: "inv", header: "INV", cell: (p) => <InvLink slug={p.slug} /> },
            { key: "terbit", header: "Terbit", cell: (p) => <span className="tabular-nums">{when(p.issued_at)}</span> },
            { key: "estimasi", header: "Estimasi", align: "right", cell: (p) => (p.estimated_margin_idr === null ? "—" : rp(p.estimated_margin_idr)) },
            { key: "kas", header: "Laba Kas", align: "right", cell: (p) => (p.cash_profit_idr !== null ? rp(p.cash_profit_idr) : <span className="text-muted-foreground">menunggu</span>) },
            { key: "catatan", header: "Catatan", wide: true, cell: (p) => (p.quote_drift ? <StatusBadge tone="warn">Berbeda dari perkiraan</StatusBadge> : <span className="text-muted-foreground">—</span>) },
          ]}
          mobile={(p) => (
            <div className="flex flex-col gap-1 text-base">
              <span className="flex items-center justify-between gap-2"><InvLink slug={p.slug} phone /><span className="text-muted-foreground tabular-nums">{when(p.issued_at)}</span></span>
              <span className="flex flex-wrap justify-between gap-x-3 tabular-nums"><span className="text-muted-foreground">Estimasi {p.estimated_margin_idr === null ? "—" : rp(p.estimated_margin_idr)}</span><span className="font-medium">Laba Kas {p.cash_profit_idr !== null ? rp(p.cash_profit_idr) : "menunggu"}</span></span>
              {p.quote_drift ? <span><StatusBadge tone="warn">Berbeda dari perkiraan</StatusBadge></span> : null}
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}

const METHODS = [["tunai", "Tunai"], ["qris", "QRIS"], ["transfer", "Transfer"], ["deposit", "Deposit"]] as const
const METHOD_LABEL: Record<string, string> = Object.fromEntries(METHODS)
const ROLE_LABEL = { gerai_admin: "Pemilik", cashier: "Kasir" }

/** Who recorded what (TASK-1225): records in this app, listed by name — no ranking and no netting. */
function ActivityView({ qs, page, onPage, periodLabel }: ListProps) {
  const { data: d, stale, error, load } = usePeriodData<Activity>(`/finance/activity?${qs}&page=${page}`, "Aktivitas anggota tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat aktivitas anggota" rows={5} />
  const sum = (x: Sum) => (x.count ? <span>{rp(x.idr)}<span className="block text-xs text-muted-foreground">{x.count} kali</span></span> : <span className="text-muted-foreground">—</span>)
  const count = (n: number) => (n ? n.toLocaleString("id-ID") : <span className="text-muted-foreground">—</span>)
  // Deposit is no longer a payment method; it shows only where old receipts still carry it.
  const methods = METHODS.filter(([m]) => m !== "deposit" || d.people.some((p) => p.paid.deposit.count))
  const who = (p: Person) => <span className="font-medium">{p.name}{p.role ? <span className="block text-xs font-normal text-muted-foreground">{ROLE_LABEL[p.role]}</span> : null}</span>
  const what = (v: Void) => (v.kind === "cancel" ? "INV dibatalkan" : `Pembayaran${v.method ? ` ${METHOD_LABEL[v.method] ?? ""}` : ""} dibatalkan`)
  return (
    <div className={`flex min-w-0 flex-col gap-4 md:gap-5 ${fade(stale)}`} aria-busy={stale}>
      <SectionCard id="aktivitas" icon={UsersIcon} title="Aktivitas Anggota" description="Yang tercatat di aplikasi menurut orang yang mencatat, bukan bukti uang di laci. Pembayaran belum dikurangi pembatalan.">
        <DataTableShell
          caption="Aktivitas per anggota"
          rows={d.people}
          rowKey={(p) => p.key}
          empty={<EmptyState icon={UsersIcon} title="Belum ada aktivitas" body={`Tidak ada INV, pembayaran, atau pembatalan yang tercatat pada ${periodLabel}.`} />}
          columns={[
            { key: "nama", header: "Nama", cell: who, wrap: true },
            { key: "inv", header: "INV dibuat", align: "right", cell: (p) => count(p.inv) },
            ...methods.map(([m, label]) => ({ key: m, header: label, align: "right" as const, cell: (p: Person) => sum(p.paid[m]) })),
            { key: "void", header: "Bayar dibatalkan", align: "right", cell: (p) => sum(p.voids) },
            { key: "batal", header: "INV dibatalkan", align: "right", cell: (p) => count(p.cancelled) },
          ]}
          mobile={(p) => (
            <div className="flex flex-col gap-2 text-base">
              {who(p)}
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
                {[
                  ["INV dibuat", p.inv ? p.inv.toLocaleString("id-ID") : null],
                  ...methods.map(([m, label]) => [`${label} tercatat`, p.paid[m].count ? `${rp(p.paid[m].idr)} · ${p.paid[m].count} kali` : null]),
                  ["Bayar dibatalkan", p.voids.count ? `${rp(p.voids.idr)} · ${p.voids.count} kali` : null],
                  ["INV dibatalkan", p.cancelled ? p.cancelled.toLocaleString("id-ID") : null],
                ].map(([label, value]) => (value ? <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{value}</dd></div> : null))}
              </dl>
            </div>
          )}
        />
      </SectionCard>
      {d.voids.total ? (
        <SectionCard id="pembatalan" icon={BanIcon} title="Daftar pembatalan" description="Pembayaran dan INV yang dibatalkan di aplikasi, terbaru di atas">
          <DataTableShell
            caption="Daftar pembatalan"
            rows={d.voids.items}
            rowKey={(v) => v.id}
            footer={<PageNav page={d.voids.page} totalPages={d.voids.totalPages} total={d.voids.total} pageSize={d.voids.pageSize} onPageChange={onPage} itemLabel="pembatalan" loading={stale} />}
            columns={[
              { key: "waktu", header: "Waktu", cell: (v) => <span className="tabular-nums">{when(v.at)}</span> },
              { key: "inv", header: "INV", cell: (v) => <InvLink slug={v.slug} /> },
              { key: "jenis", header: "Jenis", cell: what },
              { key: "oleh", header: "Oleh", cell: (v) => v.name, wrap: true },
              { key: "alasan", header: "Alasan", cell: (v) => v.reason ?? "—", wrap: true },
              { key: "jumlah", header: "Jumlah", align: "right", cell: (v) => (v.amount_idr === null ? "—" : rp(v.amount_idr)) },
            ]}
            mobile={(v) => (
              <div className="flex flex-col gap-1 text-base">
                <span className="flex items-center justify-between gap-2"><InvLink slug={v.slug} phone /><span className="text-muted-foreground tabular-nums">{when(v.at)}</span></span>
                <span className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{what(v)}</span>{v.amount_idr === null ? null : <span className="tabular-nums">{rp(v.amount_idr)}</span>}</span>
                <span className="break-words text-muted-foreground">{v.name}{v.reason ? ` · ${v.reason}` : ""}</span>
              </div>
            )}
          />
        </SectionCard>
      ) : null}
    </div>
  )
}

function Discrepancies({ rows, onResolved }: { rows: Discrepancy[]; onResolved: () => void }) {
  const [page, setPage] = useState(1)
  const [closing, setClosing] = useState<string | null>(null)
  const [reason, setReason] = useState("")
  const [done, setDone] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const open = rows.filter((x) => !done.has(x.id))
  if (!open.length) return <EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada selisih" body="Semua mutasi Mengantar cocok dengan kiriman gerai." />
  const paged = paginate(open, page, DEFAULT_PAGE_SIZE)
  async function resolve(id: string) {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await api(`/finance/discrepancies/${id}/resolve`, { body: { reason } })
      setDone((d) => new Set(d).add(id))
      setClosing(null)
      setReason("")
      onResolved()
    } catch (e) {
      setError(e instanceof ApiError ? e.body.message : "Gagal menyelesaikan selisih.")
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard id="selisih" icon={ScaleIcon} title="Selisih" description={rows.length >= LIST_LIMIT ? `${LIST_LIMIT} selisih terbaru; yang lebih lama muncul setelah ini diselesaikan` : "Semua mutasi yang saat ini belum cocok dengan kiriman gerai"} flush>
      <ul className="divide-y">
        {paged.items.map((x) => (
          <li key={x.id} className="flex flex-col gap-2 px-4 py-3 text-base md:text-sm md:px-6">
            <span className="font-medium">{KIND_LABEL[x.kind] ?? "Selisih"}{x.shipment_slug && !x.shipment_slug.startsWith("#") ? <> · <Link to="/kiriman/$slug" params={{ slug: x.shipment_slug }} className="text-primary underline-offset-4 hover:underline tabular-nums">INV {x.shipment_slug.toUpperCase()}</Link></> : null}</span>
            <span className="text-muted-foreground">{x.detail}{x.expected_idr !== null || x.actual_idr !== null ? ` · perkiraan ${x.expected_idr === null ? "—" : rp(x.expected_idr)}, tercatat ${x.actual_idr === null ? "—" : rp(x.actual_idr)}` : ""} · {when(x.created_at)}</span>
            {closing === x.id ? (
              <div className="flex flex-wrap items-end gap-2">
                <Field className="min-w-0 flex-1">
                  <FieldLabel htmlFor={`alasan-${x.id}`}>Alasan (dicatat, min. 5 karakter)</FieldLabel>
                  <Input id={`alasan-${x.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
                </Field>
                <Button variant="outline" disabled={pending} onClick={() => setClosing(null)}>Batal</Button>
                <Button disabled={pending || reason.trim().length < 5} onClick={() => resolve(x.id)}>{pending ? "Menyimpan…" : "Tandai Selesai"}</Button>
              </div>
            ) : (
              <div><Button variant="outline" onClick={() => { setClosing(x.id); setReason("") }}>Tandai Selesai</Button></div>
            )}
            {closing === x.id && error ? <p role="alert" className="text-danger">{error}</p> : null}
          </li>
        ))}
      </ul>
      <div className="border-t border-slate-100 px-4 py-3 md:px-6">
        <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel={rows.length >= LIST_LIMIT ? "selisih terbaru" : "selisih"} />
      </div>
    </SectionCard>
  )
}

function ReserveList({ rows }: { rows: Reserve[] }) {
  const [page, setPage] = useState(1)
  const paged = paginate(rows, page, DEFAULT_PAGE_SIZE)
  return (
    <SectionCard id="cadangan" icon={Undo2Icon} title="Cadangan Retur" description="Saldo yang saat ini ditahan untuk retur atau sengketa">
      <DataTableShell
        caption="Cadangan retur"
        rows={paged.items}
        rowKey={(r) => `${r.kind}-${r.slug}`}
        empty={<EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada cadangan" body="Saldo tidak ditahan untuk retur atau sengketa saat ini." />}
        footer={<PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="cadangan" />}
        columns={[
          { key: "inv", header: "INV", cell: (r) => <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums md:min-h-6">INV {r.slug.toUpperCase()}</Link> },
          { key: "jenis", header: "Jenis", cell: (r) => (r.kind === "retur" ? "Retur (ongkir + perkiraan biaya retur)" : "Penyesuaian berat/tujuan") },
          { key: "jumlah", header: "Jumlah", align: "right", cell: (r) => <span className="font-medium">{rp(r.amount_idr)}</span> },
        ]}
        mobile={(r) => (
          <div className="flex flex-col gap-1 text-base">
            <span className="flex items-center justify-between gap-2"><Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums">INV {r.slug.toUpperCase()}</Link><span className="font-medium tabular-nums">{rp(r.amount_idr)}</span></span>
            <span className="text-muted-foreground">{r.kind === "retur" ? "Retur (ongkir + perkiraan biaya retur)" : "Penyesuaian berat/tujuan"}</span>
          </div>
        )}
      />
    </SectionCard>
  )
}
