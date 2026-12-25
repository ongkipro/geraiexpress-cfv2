import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { paramsOf, periodFromParams, rangeLabel, resolvePreset, type Period } from "@gx/domain/period"
import { ArrowLeftRightIcon, BanIcon, BanknoteIcon, ChevronDownIcon, HandCoinsIcon, PrinterIcon, CircleCheckIcon, DownloadIcon, PackageIcon, RefreshCwIcon, ScaleIcon, ShieldCheckIcon, StoreIcon, TrendingUpIcon, Undo2Icon, UsersIcon, WalletIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { CalloutAlert, MetricCard, MetricGrid, SectionCard, StatusBadge, TabStrip } from "../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../components/admin/pagination"
import { PeriodFilter } from "../../components/period-filter/period-filter"
import { Button } from "../../components/ui/button"
import { Field, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select"
import { Separator } from "../../components/ui/separator"
import { api, ApiError } from "../../lib/api"
import { statusLabel } from "../../lib/status"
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
interface Mutation { invoice_id: string; inv_number: string | null; type: string; type_label: string; settled: boolean; order_count: number; slug_count: number; status: string | null; status_label: string; amount_idr: number | null; balance_amount_idr: number | null; provider_created_at: number | null; link_state: string; slugs: string[] }
interface Line { idx: number; slug: string | null; awb_number: string | null; cod_amount_idr: number | null; estimated_special_price_idr: number | null; amount_idr: number | null }
interface Profit { slug: string; issued_at: number; estimated_margin_idr: number | null; cash_profit_idr: number | null; cod_lost_label: string | null; deductions: string[]; quote_drift: number }
interface Paged<T> { items: T[]; total: number; page: number; pageSize: number; totalPages: number }
interface Sum { count: number; idr: number }
interface Person { key: string; name: string; role: "gerai_admin" | "cashier" | null; inv: number; cancelled: number; paid: Record<"tunai" | "qris" | "transfer" | "deposit", Sum>; voids: Sum; payouts: Sum; payoutVoids: Sum }
interface Void { id: string; kind: "void_payment" | "cancel" | "void_sender_payout"; slug: string; at: number; name: string; amount_idr: number | null; method: string | null; reason: string | null }
interface Activity { people: Person[]; voids: Paged<Void> }
interface Access { id: string; at: number; name: string; slug: string; action: "label.reprint" | "label.proof_reprint" | "true_sender_reveal"; reason: string | null }
interface Owed { slug: string; sender: string | null; sender_brand: string | null; status: string; payable_idr: number; paid_idr: number; remaining_idr: number; matched: boolean; blocked: boolean }
interface Discrepancy { id: string; kind: string; invoice_id: string; shipment_slug: string | null; expected_idr: number | null; actual_idr: number | null; detail: string | null; created_at: number }
interface Reserve { slug: string; kind: "retur" | "tagihan" | "sengketa"; status: string; amount_idr: number }
interface Finance { summary: Summary; discrepancies: Discrepancy[]; reserve: Reserve[]; codPaidOutToday: { tunai: number; transfer: number } | null }

const TABS = [
  { id: "ringkasan", label: "Ringkasan & Saldo" },
  { id: "mutasi", label: "Mutasi Mengantar" },
  { id: "laba", label: "Laba per Kiriman" },
  { id: "aktivitas", label: "Aktivitas Anggota" },
  { id: "cadangan", label: "Cadangan Retur" },
  { id: "selisih", label: "Selisih" },
] as const
/** `?jenis=` of Mutasi Mengantar (`JENIS` in `finance/lists.ts`). */
const JENIS = [
  { value: "semua", label: "Semua" },
  { value: "cod", label: "COD cair" },
  { value: "pembayaran", label: "Pembayaran" },
  { value: "topup", label: "Top-up" },
  { value: "pengembalian", label: "Pengembalian" },
  { value: "penarikan", label: "Penarikan" },
  { value: "lainnya", label: "Lainnya" },
]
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

type Search = { tab?: Tab; periode?: string; dari?: string; sampai?: string; jenis?: string; daftar?: string; page?: number | string }

/** One period-bound answer. While another period or page loads, `data` is the previous answer (of `from`) and `stale` is true. */
function usePeriodData<T>(path: string | null, fallback: string) {
  const [got, setGot] = useState<{ path: string; data: T } | null>(null)
  const [failed, setFailed] = useState<{ path: string; message: string } | null>(null)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    if (path === null) return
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
  return { data: got?.data ?? null, from: got?.path ?? null, stale: got !== null && got.path !== path, error: failed !== null && failed.path === path ? failed.message : null, load }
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
  const owedOpen = search.daftar === "utang"
  const jenis = JENIS.some((j) => j.value === search.jenis) ? search.jenis! : "semua"
  const go = (p: Partial<Search>) => void navigate({ to: "/keuangan", search: { ...search, page: undefined, ...p } as never })
  const list = { qs: periodQs, page, onPage: (n: number) => go({ page: n === 1 ? undefined : n }), periodLabel: rangeLabel(period, true) }
  const tabHref = (id: Tab) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...search, tab: id === "ringkasan" ? undefined : id, daftar: undefined, page: undefined })) {
      if (v !== undefined && v !== "") sp.set(k, String(v))
    }
    const q = sp.toString()
    return q ? `/keuangan?${q}` : "/keuangan"
  }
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
        {/* Below the cards: a card footer holds two lines, which the three payment methods already fill on a phone. */}
        {d.codPaidOutToday ? <p className="text-base font-medium tabular-nums md:text-sm">COD dibayar ke pengirim hari ini: <span className="whitespace-nowrap">Tunai {rp(d.codPaidOutToday.tunai)}</span> · <span className="whitespace-nowrap">Transfer {rp(d.codPaidOutToday.transfer)}</span></p> : null}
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
      <TabStrip
        ariaLabel="Bagian keuangan"
        activeId={tab}
        items={TABS.map((t) => ({
          id: t.id,
          label: t.label,
          to: tabHref(t.id),
          badge: t.id === "selisih" && d.discrepancies.length ? { count: d.discrepancies.length >= LIST_LIMIT ? `${LIST_LIMIT}+` : d.discrepancies.length, tone: "danger" as const } : null,
        }))}
      />
      {/* One instance on every period tab, so switching tabs never tears down an open period list. */}
      {PERIOD_TABS.has(tab) ? <div className="flex min-w-0 flex-wrap items-center gap-2"><PeriodFilter value={period} onChange={(p: Period) => go({ periode: undefined, dari: undefined, sampai: undefined, ...paramsOf(p) })} />
        {tab === "mutasi" ? (
          <Select items={JENIS} value={jenis} onValueChange={(v) => go({ jenis: v && v !== "semua" ? v : undefined })}>
            <SelectTrigger aria-label="Jenis mutasi" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>{JENIS.map((j) => <SelectItem key={j.value} value={j.value}>{j.label}</SelectItem>)}</SelectGroup>
            </SelectContent>
          </Select>
        ) : null}
      </div> : null}
      {tab === "ringkasan" ? (
        <SectionCard id="laba" icon={TrendingUpIcon} title="Ringkasan laba" description={`${rangeLabel(period, true)} · dua angka laba tidak pernah dijumlahkan`}>
          <div className="grid gap-5 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
            <Figure label="Estimasi Laba" value={stale ? "…" : rp(s.estimated_margin_idr)} note="Dari selisih tarif saat resi terbit" />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Laba Kas" value={stale ? "…" : rp(s.cash_profit_idr)} note="Sudah lunas dan cocok dengan Mengantar, setelah ongkir retur dan penyesuaian" />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Utang COD ke pengirim (saat ini)" value={rp(s.payableToSenders)} note="Belum dibayarkan ke pengirim, semua periode">
              <LinkButton variant="outline" size="sm" className="mt-2 w-fit" aria-expanded={owedOpen} replace to="/keuangan" search={{ ...search, daftar: owedOpen ? undefined : "utang", page: undefined } as never}>{owedOpen ? "Tutup daftar" : "Lihat daftar"}</LinkButton>
            </Figure>
          </div>
        </SectionCard>
      ) : null}
      {tab === "ringkasan" && owedOpen ? <OwedList key={syncs} page={page} onPage={list.onPage} /> : null}
      {tab === "mutasi" ? <Mutations key={syncs} {...list} jenis={jenis} /> : null}
      {tab === "laba" ? <Profits key={syncs} {...list} /> : null}
      {tab === "aktivitas" ? <ActivityView {...list} /> : null}
      {tab === "cadangan" ? <ReserveList rows={d.reserve} /> : null}
      {tab === "selisih" ? <Discrepancies rows={d.discrepancies} onResolved={load} /> : null}
    </div>
  )
}

function Figure({ label, value, note, children }: { label: string; value: string; note: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl leading-none font-bold tracking-[-0.02em] text-slate-950 tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      {children}
    </div>
  )
}

/** The INVs behind `Utang COD ke pengirim` now. Reading only: the payout is recorded on the INV itself. */
function OwedList({ page, onPage }: Pick<ListProps, "page" | "onPage">) {
  const { data: d, stale, error, load } = usePeriodData<Paged<Owed>>(`/finance/payable?page=${page}`, "Daftar utang COD tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat utang COD" rows={3} />
  const who = (r: Owed) => r.sender_brand ?? r.sender ?? "—"
  const cod = (r: Owed) => (r.matched ? "Sudah cair" : "Belum cair")
  const check = (r: Owed) => (r.blocked ? <StatusBadge tone="warn">Retur atau hilang, periksa dulu</StatusBadge> : null)
  return (
    <div className={fade(stale)} aria-busy={stale}>
      <SectionCard id="utang-cod" icon={HandCoinsIcon} title="Belum dibayarkan ke pengirim" description="Terlama di atas. Buka INV untuk mencatat pembayaran ke pengirim." flush>
        <DataTableShell
          bare
          caption="COD belum dibayarkan ke pengirim"
          rows={d.items}
          rowKey={(r) => r.slug}
          empty={<EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada COD yang belum dibayarkan." body="Semua hak COD pengirim yang sudah bisa dibayar sudah tercatat dibayar." />}
          footer={<PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="INV" loading={stale} />}
          columns={[
            { key: "inv", header: "INV", cell: (r) => <InvLink slug={r.slug} /> },
            {
              key: "pengirim",
              header: "Pengirim",
              wrap: true,
              cell: (r) => (
                <>
                  <span>{who(r)}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums lg:hidden">
                    COD Mengantar: {cod(r).toLowerCase()} · Sudah dibayar {rp(r.paid_idr)}
                  </span>
                </>
              ),
            },
            { key: "status", header: "Status", cell: (r) => <>{statusLabel(r.status)}{r.blocked ? <span className="mt-1 block">{check(r)}</span> : null}</> },
            { key: "cair", header: "COD Mengantar", wide: true, cell: cod },
            { key: "hak", header: "Hak pengirim", align: "right", cell: (r) => rp(r.payable_idr) },
            { key: "dibayar", header: "Sudah dibayar", align: "right", wide: true, cell: (r) => rp(r.paid_idr) },
            { key: "sisa", header: "Sisa", align: "right", cell: (r) => <span className="font-medium">{rp(r.remaining_idr)}</span> },
          ]}
          mobile={(r) => (
            <div className="flex flex-col gap-1 text-base">
              <span className="flex items-center justify-between gap-2"><InvLink slug={r.slug} phone /><span className="font-medium tabular-nums">Sisa {rp(r.remaining_idr)}</span></span>
              <span className="break-words">{who(r)}</span>
              <span className="text-muted-foreground tabular-nums"><span className="whitespace-nowrap">Hak pengirim {rp(r.payable_idr)}</span> · <span className="whitespace-nowrap">Sudah dibayar {rp(r.paid_idr)}</span></span>
              <span className="text-muted-foreground">{statusLabel(r.status)} · COD Mengantar: {cod(r).toLowerCase()}</span>
              {check(r)}
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}

interface ListProps { qs: string; page: number; onPage: (n: number) => void; periodLabel: string }
const fade = (stale: boolean) => (stale ? "opacity-60 transition-opacity" : "")
const signed = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${rp(v)}`)

/** CSV of the whole period; past the row limit it says how much is missing before the download. */
function CsvButton({ kind, qs, total, label = "Ekspor CSV" }: { kind: "mutasi" | "laba" | "rincian"; qs: string; total: number; label?: string }) {
  if (!total) return null
  return <AnchorButton variant="outline" href={`/api/app/finance-export.csv?kind=${kind}&${qs}`}><DownloadIcon aria-hidden data-icon="inline-start" /> {label}</AnchorButton>
}
function CsvCut({ total, file = "CSV" }: { total: number; file?: string }) {
  if (total <= CSV_MAX_ROWS) return null
  const n = (v: number) => v.toLocaleString("id-ID")
  return <CalloutAlert title={`${file} akan terpotong`}>Periode ini berisi {n(total)} baris, sedangkan satu CSV memuat {n(CSV_MAX_ROWS)} baris terbaru. Pilih periode yang lebih pendek agar semua baris ikut.</CalloutAlert>
}

/** Money that has not moved the balance (waiting, expired, failed) is muted: no plus and no green. */
const Amount = ({ v, settled }: { v: number | null; settled: boolean }) =>
  settled ? <span className={(v ?? 0) > 0 ? "font-medium text-safe" : "font-medium"}>{signed(v)}</span> : <span className="text-muted-foreground">{v === null ? "—" : rp(v)}</span>
/** Only these two are final without effect; a waiting mutation may still move the balance. */
const noEffect = (m: Mutation) => m.status === "statusExpired" || m.status === "statusFailed"
const invs = (m: Mutation) => (m.slugs.length ? `INV ${m.slugs.map((s) => s.toUpperCase()).join(", ")}${m.slug_count > m.slugs.length ? ` +${m.slug_count - m.slugs.length} lainnya` : ""}` : null)

function Mutations({ qs: periodQs, page, onPage, periodLabel, jenis }: ListProps & { jenis: string }) {
  const qs = jenis === "semua" ? periodQs : `${periodQs}&jenis=${jenis}`
  const { data: d, stale, error, load } = usePeriodData<Paged<Mutation> & { orderLines: number }>(`/finance/rows?kind=mutasi&${qs}&page=${page}`, "Mutasi tidak dapat dimuat.")
  // One open row, read once here: the table and the phone list show the same answer.
  const [open, setOpen] = useState<{ id: string; page: number } | null>(null)
  const openPath = open ? `/finance/mutasi/${encodeURIComponent(open.id)}?page=` : null
  const lines = usePeriodData<Paged<Line>>(open ? `${openPath}${open.page}` : null, "Rincian belum bisa dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat mutasi" rows={5} />
  const unmatched = (m: Mutation) => m.link_state === "unlinked" || m.link_state === "partial"
  // A top-up or a withdrawal has no orders behind it.
  const toggle = (m: Mutation) =>
    m.order_count || !["typeAddBalance", "typeWithdraw"].includes(m.type) ? (
      <button
        type="button"
        aria-expanded={open?.id === m.invoice_id}
        aria-label={`Rincian${m.order_count ? ` (${m.order_count.toLocaleString("id-ID")} kiriman)` : ""}, ${m.inv_number ?? m.invoice_id}`}
        onClick={() => setOpen(open?.id === m.invoice_id ? null : { id: m.invoice_id, page: 1 })}
        className="inline-flex min-h-11 w-fit items-center gap-1 font-medium text-primary underline-offset-4 hover:underline md:min-h-6"
      >
        Rincian{m.order_count ? ` (${m.order_count.toLocaleString("id-ID")} kiriman)` : ""} <ChevronDownIcon aria-hidden className={`size-4 ${open?.id === m.invoice_id ? "rotate-180" : ""}`} />
      </button>
    ) : null
  return (
    <div className={`flex min-w-0 flex-col gap-4 ${fade(stale)}`} aria-busy={stale}>
      <CsvCut total={d.total} />
      <CsvCut total={d.orderLines} file="CSV rincian" />
      <SectionCard
        id="mutasi"
        icon={ArrowLeftRightIcon}
        title="Mutasi Mengantar"
        description="Mutasi saldo dari Mengantar, terbaru di atas"
        action={<div className="flex flex-wrap gap-2"><CsvButton kind="mutasi" qs={qs} total={d.total} /><CsvButton kind="rincian" qs={qs} total={d.orderLines} label="Ekspor Rincian" /></div>}
        flush
      >
        <DataTableShell
          bare
          caption="Mutasi saldo Mengantar"
          rows={d.items}
          rowKey={(m) => m.invoice_id}
          expanded={(m) =>
            open?.id === m.invoice_id ? (
              <MutationLines name={m.inv_number ?? m.invoice_id} settled={m.settled} data={lines.from?.startsWith(openPath!) ? lines.data : null} stale={lines.stale} error={lines.error} onRetry={lines.load} onPage={(n) => setOpen({ id: m.invoice_id, page: n })} />
            ) : null
          }
          empty={<EmptyState icon={ArrowLeftRightIcon} title="Tidak ada mutasi" body={jenis === "semua" ? `Belum ada mutasi tersinkron pada ${periodLabel}. Pilih periode lain atau tekan Sinkronkan Sekarang.` : `Tidak ada mutasi jenis ini pada ${periodLabel}. Pilih jenis atau periode lain.`} />}
          footer={<PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="mutasi" loading={stale} />}
          columns={[
            { key: "waktu", header: "Waktu", cell: (m) => <span className="tabular-nums">{when(m.provider_created_at)}</span> },
            { key: "jenis", header: "Jenis", cell: (m) => <span className="font-medium">{m.type_label}</span> },
            { key: "ref", header: "Referensi", wrap: true, cell: (m) => <span className="tabular-nums">{m.inv_number ?? m.invoice_id}{invs(m) ? <span className="block max-w-56 text-xs whitespace-normal text-muted-foreground">{invs(m)}</span> : null}<span className="block text-xs">{toggle(m)}</span></span> },
            { key: "status", header: "Status", cell: (m) => <><StatusBadge tone={m.status === "statusFailed" ? "danger" : !m.settled ? "muted" : unmatched(m) ? "warn" : "safe"}>{m.settled && unmatched(m) ? "Belum cocok semua" : m.status_label}</StatusBadge>{noEffect(m) ? <span className="mt-1 block text-xs text-muted-foreground">tidak mengubah saldo</span> : null}</> },
            { key: "jumlah", header: "Jumlah", align: "right", cell: (m) => <Amount v={m.amount_idr} settled={m.settled} /> },
            { key: "saldo", header: "Saldo", align: "right", wide: true, cell: (m) => (m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)) },
          ]}
          mobile={(m) => (
            <div className="flex flex-col gap-1 text-base md:text-sm">
              <span className="flex justify-between gap-2"><span className="font-medium">{m.type_label}</span><span className="tabular-nums"><Amount v={m.amount_idr} settled={m.settled} /></span></span>
              <span className="text-muted-foreground tabular-nums">{when(m.provider_created_at)} · {m.inv_number ?? m.invoice_id}{invs(m) ? ` · ${invs(m)}` : ""}</span>
              {!m.settled ? <span className={m.status === "statusFailed" ? "font-medium text-danger" : "text-muted-foreground"}>Status: {m.status_label}{noEffect(m) ? " · tidak mengubah saldo" : ""}</span> : null}
              <span className="text-muted-foreground tabular-nums">Saldo {m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)}{m.settled && unmatched(m) ? " · belum cocok semua" : ""}</span>
              {toggle(m)}
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}

/** The orders behind one mutation, opened under its row. `Jumlah` adds up to a COD payout. */
function MutationLines({ name, settled, data: d, stale, error, onRetry, onPage }: { name: string; settled: boolean; data: Paged<Line> | null; stale: boolean; error: string | null; onRetry: () => void; onPage: (n: number) => void }) {
  if (error) return <div className="p-4"><ErrorState message={error} onRetry={onRetry} /></div>
  if (!d) return <div className="p-4"><LoadingState label="Memuat rincian" rows={2} /></div>
  if (!d.total) return <p className="px-4 py-3 text-base text-muted-foreground md:px-5 md:text-sm">Mengantar tidak mengirim rincian untuk mutasi ini.</p>
  const inv = (x: Line, phone?: boolean) => (x.slug ? <InvLink slug={x.slug} phone={phone} /> : <span className="text-muted-foreground">Tidak cocok dengan INV</span>)
  const money = (v: number | null) => (v === null ? "—" : rp(v))
  return (
    <div className={fade(stale)} aria-busy={stale}>
      <DataTableShell
        bare
        caption={`Rincian ${name}`}
        rows={d.items}
        rowKey={(x) => String(x.idx)}
        footer={d.totalPages > 1 ? <PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="kiriman" loading={stale} /> : null}
        columns={[
          { key: "inv", header: "INV", cell: (x) => inv(x) },
          { key: "resi", header: "Resi", cell: (x) => <span className="tabular-nums">{x.awb_number ?? "—"}</span> },
          { key: "cod", header: "Nilai COD", align: "right", cell: (x) => money(x.cod_amount_idr) },
          { key: "potongan", header: "Potongan Mengantar", align: "right", cell: (x) => money(x.estimated_special_price_idr) },
          { key: "jumlah", header: "Jumlah", align: "right", cell: (x) => <Amount v={x.amount_idr} settled={settled} /> },
        ]}
        mobile={(x) => (
          <div className="flex flex-col gap-1 text-base">
            <span className="flex items-center justify-between gap-2">{inv(x, true)}<span className="tabular-nums"><Amount v={x.amount_idr} settled={settled} /></span></span>
            <span className="text-muted-foreground tabular-nums">Resi {x.awb_number ?? "—"}</span>
            <span className="text-muted-foreground tabular-nums">Nilai COD {money(x.cod_amount_idr)} · Potongan Mengantar {money(x.estimated_special_price_idr)}</span>
          </div>
        )}
      />
    </div>
  )
}

const InvLink = ({ slug, phone }: { slug: string; phone?: boolean }) => (
  <Link to="/kiriman/$slug" params={{ slug }} className={`inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums ${phone ? "" : "md:min-h-6"}`}>INV {slug.toUpperCase()}</Link>
)

const ProfitNotes = ({ p }: { p: Profit }) => (
  <>
    {p.deductions.map((x) => <span key={x} className="block whitespace-normal text-muted-foreground tabular-nums">{x}</span>)}
    {p.quote_drift ? <span className="block"><StatusBadge tone="warn">Berbeda dari perkiraan</StatusBadge></span> : null}
  </>
)

function Profits({ qs, page, onPage, periodLabel }: ListProps) {
  const { data: d, stale, error, load } = usePeriodData<Paged<Profit>>(`/finance/rows?kind=laba&${qs}&page=${page}`, "Laba per kiriman tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat laba per kiriman" rows={5} />
  return (
    <div className={`flex min-w-0 flex-col gap-4 ${fade(stale)}`} aria-busy={stale}>
      <CsvCut total={d.total} />
      <SectionCard id="laba-inv" icon={TrendingUpIcon} title="Laba per Kiriman" description="Estimasi saat resi terbit. Laba Kas setelah cocok dengan Mengantar, dikurangi ongkir retur dan penyesuaian yang sudah dipotong." action={<CsvButton kind="laba" qs={qs} total={d.total} />} flush>
        <DataTableShell
          bare
          caption="Laba per Kiriman"
          rows={d.items}
          rowKey={(p) => p.slug}
          empty={<EmptyState icon={PackageIcon} title="Tidak ada kiriman" body={`Tidak ada resi yang terbit pada ${periodLabel}. Laba per kiriman muncul setelah resi terbit.`} />}
          footer={<PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="kiriman" loading={stale} />}
          columns={[
            { key: "inv", header: "INV", cell: (p) => <InvLink slug={p.slug} /> },
            { key: "terbit", header: "Terbit", cell: (p) => <span className="tabular-nums">{when(p.issued_at)}</span> },
            { key: "estimasi", header: "Estimasi", align: "right", cell: (p) => (p.estimated_margin_idr === null ? "—" : rp(p.estimated_margin_idr)) },
            { key: "kas", header: "Laba Kas", align: "right", cell: (p) => (p.cash_profit_idr !== null ? rp(p.cash_profit_idr) : <span className="whitespace-normal text-muted-foreground">{p.cod_lost_label ?? "menunggu"}</span>) },
            { key: "catatan", header: "Catatan", wide: true, cell: (p) => (p.quote_drift || p.deductions.length ? <ProfitNotes p={p} /> : <span className="text-muted-foreground">—</span>) },
          ]}
          mobile={(p) => (
            <div className="flex flex-col gap-1 text-base">
              <span className="flex items-center justify-between gap-2"><InvLink slug={p.slug} phone /><span className="text-muted-foreground tabular-nums">{when(p.issued_at)}</span></span>
              <span className="flex flex-wrap justify-between gap-x-3 tabular-nums"><span className="text-muted-foreground">Estimasi {p.estimated_margin_idr === null ? "—" : rp(p.estimated_margin_idr)}</span>{p.cod_lost_label ? <span className="text-muted-foreground">{p.cod_lost_label}</span> : <span className="font-medium">Laba Kas {p.cash_profit_idr !== null ? rp(p.cash_profit_idr) : "menunggu"}</span>}</span>
              <ProfitNotes p={p} />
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
  const who = (p: Person) => (
    <span className="font-medium">
      {p.name}
      {p.role ? <span className="block text-xs font-normal text-muted-foreground">{ROLE_LABEL[p.role]}</span> : null}
    </span>
  )
  const whoTable = (p: Person) => {
    const hasExtra = Boolean(p.payouts.count || p.payoutVoids.count || p.voids.count || p.cancelled)
    return (
      <>
        {who(p)}
        {hasExtra ? (
          <div className="mt-1 flex flex-col gap-0.5 text-xs font-normal text-muted-foreground tabular-nums lg:hidden">
            {p.payouts.count || p.payoutVoids.count ? (
              <span>
                <span>COD dibayar ke pengirim</span>
                {p.payouts.count ? `: ${rp(p.payouts.idr)}` : ""}
                {p.payoutVoids.count ? <> · <span>{p.payoutVoids.count} kali dibatalkan</span></> : null}
              </span>
            ) : null}
            {p.voids.count ? <span>Bayar dibatalkan: {rp(p.voids.idr)}</span> : null}
            {p.cancelled ? <span>{p.cancelled} INV dibatalkan</span> : null}
          </div>
        ) : null}
      </>
    )
  }
  const paysOut = d.people.some((p) => p.payouts.count || p.payoutVoids.count)
  const what = (v: Void) => (v.kind === "cancel" ? "INV dibatalkan" : v.kind === "void_sender_payout" ? "Pencairan COD dibatalkan" : `Pembayaran${v.method ? ` ${METHOD_LABEL[v.method] ?? ""}` : ""} dibatalkan`)
  return (
    <div className={`flex min-w-0 flex-col gap-4 md:gap-5 ${fade(stale)}`} aria-busy={stale}>
      <SectionCard id="aktivitas" icon={UsersIcon} title="Aktivitas Anggota" description="Yang tercatat di aplikasi menurut orang yang mencatat, bukan bukti uang di laci. Pembayaran belum dikurangi pembatalan." flush>
        <DataTableShell
          bare
          caption="Aktivitas per anggota"
          rows={d.people}
          rowKey={(p) => p.key}
          empty={<EmptyState icon={UsersIcon} title="Belum ada aktivitas" body={`Tidak ada INV, pembayaran, pencairan COD, atau pembatalan yang tercatat pada ${periodLabel}.`} />}
          columns={[
            { key: "nama", header: "Nama", cell: whoTable, wrap: true },
            { key: "inv", header: "INV dibuat", align: "right", cell: (p) => count(p.inv) },
            ...methods.map(([m, label]) => ({ key: m, header: label, align: "right" as const, cell: (p: Person) => sum(p.paid[m]) })),
            ...(paysOut ? [{ key: "cair", header: "COD dibayar ke pengirim", align: "right" as const, wide: true, cell: (p: Person) => <>{sum(p.payouts)}{p.payoutVoids.count ? <span className="block text-xs text-muted-foreground">{p.payoutVoids.count} kali dibatalkan</span> : null}</> }] : []),
            { key: "void", header: "Bayar dibatalkan", align: "right", wide: true, cell: (p) => sum(p.voids) },
            { key: "batal", header: "INV dibatalkan", align: "right", wide: true, cell: (p) => count(p.cancelled) },
          ]}
          mobile={(p) => (
            <div className="flex flex-col gap-2 text-base">
              {who(p)}
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
                {[
                  ["INV dibuat", p.inv ? p.inv.toLocaleString("id-ID") : null],
                  ...methods.map(([m, label]) => [`${label} tercatat`, p.paid[m].count ? `${rp(p.paid[m].idr)} · ${p.paid[m].count} kali` : null]),
                  ["COD dibayar ke pengirim", p.payouts.count ? `${rp(p.payouts.idr)} · ${p.payouts.count} kali` : null],
                  ["Pencairan COD dibatalkan", p.payoutVoids.count ? `${rp(p.payoutVoids.idr)} · ${p.payoutVoids.count} kali` : null],
                  ["Bayar dibatalkan", p.voids.count ? `${rp(p.voids.idr)} · ${p.voids.count} kali` : null],
                  ["INV dibatalkan", p.cancelled ? p.cancelled.toLocaleString("id-ID") : null],
                ].map(([label, value]) => (value ? <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{value}</dd></div> : null))}
              </dl>
            </div>
          )}
        />
      </SectionCard>
      {d.voids.total ? (
        <SectionCard id="pembatalan" icon={BanIcon} title="Daftar pembatalan" description="Pembayaran, pencairan COD, dan INV yang dibatalkan di aplikasi, terbaru di atas" flush>
          <DataTableShell
            bare
            caption="Daftar pembatalan"
            rows={d.voids.items}
            rowKey={(v) => v.id}
            footer={<PageNav page={d.voids.page} totalPages={d.voids.totalPages} total={d.voids.total} pageSize={d.voids.pageSize} onPageChange={onPage} itemLabel="pembatalan" loading={stale} />}
            columns={[
              { key: "waktu", header: "Waktu", cell: (v) => <span className="tabular-nums">{when(v.at)}</span> },
              { key: "inv", header: "INV", cell: (v) => <InvLink slug={v.slug} /> },
              { key: "jenis", header: "Jenis", wrap: true, cell: what },
              {
                key: "oleh",
                header: "Oleh",
                wrap: true,
                cell: (v) => (
                  <>
                    <span>{v.name}</span>
                    {v.reason ? <span className="mt-0.5 block text-xs text-muted-foreground lg:hidden">{v.reason}</span> : null}
                  </>
                ),
              },
              { key: "alasan", header: "Alasan", wide: true, cell: (v) => v.reason ?? "—", wrap: true },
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
      <AccessLog key={qs} qs={qs} />
    </div>
  )
}

const ACCESS_LABEL: Record<Access["action"], string> = { "label.reprint": "Cetak ulang label", "label.proof_reprint": "Cetak ulang bukti bayar", true_sender_reveal: "Buka data pengirim" }

/** Reprints and opened sender identities (IAM-05). Its own page number: `?page=` belongs to the cancellation list. */
function AccessLog({ qs }: { qs: string }) {
  const [page, setPage] = useState(1)
  const { data: d, stale, error, load } = usePeriodData<Paged<Access>>(`/finance/access-log?${qs}&page=${page}`, "Riwayat cetak ulang tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat riwayat cetak ulang" rows={2} />
  return (
    <div className={fade(stale)} aria-busy={stale}>
      <SectionCard id="cetak-ulang" icon={PrinterIcon} title="Cetak Ulang & Buka Data Pengirim" description="Siapa yang mencetak ulang atau membuka data pengirim yang disamarkan, terbaru di atas" flush>
        <DataTableShell
          bare
          caption="Cetak ulang dan buka data pengirim"
          rows={d.items}
          rowKey={(x) => x.id}
          empty={<EmptyState icon={PrinterIcon} title="Belum ada catatan" body="Belum ada cetak ulang atau pembukaan data pengirim pada periode ini." />}
          footer={d.totalPages > 1 ? <PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={setPage} itemLabel="catatan" loading={stale} /> : null}
          columns={[
            { key: "waktu", header: "Waktu", cell: (x) => <span className="tabular-nums">{when(x.at)}</span> },
            {
              key: "anggota",
              header: "Anggota",
              wrap: true,
              cell: (x) => (
                <>
                  <span>{x.name}</span>
                  {x.reason ? <span className="mt-0.5 block text-xs text-muted-foreground lg:hidden">{x.reason}</span> : null}
                </>
              ),
            },
            { key: "kiriman", header: "Kiriman", cell: (x) => <InvLink slug={x.slug} /> },
            { key: "tindakan", header: "Tindakan", wrap: true, cell: (x) => ACCESS_LABEL[x.action] },
            { key: "alasan", header: "Alasan", wide: true, cell: (x) => x.reason ?? "-", wrap: true },
          ]}
          mobile={(x) => (
            <div className="flex flex-col gap-1 text-base">
              <span className="flex items-center justify-between gap-2"><InvLink slug={x.slug} phone /><span className="text-muted-foreground tabular-nums">{when(x.at)}</span></span>
              <span className="font-medium">{ACCESS_LABEL[x.action]}</span>
              <span className="break-words text-muted-foreground">{x.name} · {x.reason ?? "-"}</span>
            </div>
          )}
        />
      </SectionCard>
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
  if (!open.length) {
    return (
      <SectionCard id="selisih" icon={ScaleIcon} title="Selisih" description="Semua mutasi cocok dengan kiriman gerai">
        <EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada selisih" body="Semua mutasi Mengantar cocok dengan kiriman gerai." />
      </SectionCard>
    )
  }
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
                  <Input id={`alasan-${x.id}`} placeholder="Contoh: selisih pembulatan sudah dikonfirmasi CS Mengantar" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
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

const BACK = new Set(["provider_returned", "rts_at_gerai", "rts_returned_to_sender"])
const reserveLabel = (r: Reserve) => (r.kind === "sengketa" ? "Penyesuaian berat/tujuan" : r.kind === "tagihan" ? "Tagihan ongkir retur, belum dipotong Mengantar" : BACK.has(r.status) ? "Menunggu tagihan ongkir retur dari Mengantar" : "Retur (ongkir + perkiraan biaya retur)")

function ReserveList({ rows }: { rows: Reserve[] }) {
  const [page, setPage] = useState(1)
  const paged = paginate(rows, page, DEFAULT_PAGE_SIZE)
  return (
    <SectionCard id="cadangan" icon={Undo2Icon} title="Cadangan Retur" description="Saldo yang saat ini ditahan untuk retur atau sengketa. Paket yang sudah kembali ditahan sampai ongkir returnya ditagih, paling lama 14 hari; bila waktu kembalinya tidak tercatat, sampai tagihannya masuk. Retur SPX tidak dicadangkan karena Mengantar tidak menagih ongkirnya, sesuai ketentuan SPX." flush>
      <DataTableShell
        bare
        caption="Cadangan retur"
        rows={paged.items}
        rowKey={(r) => `${r.kind}-${r.slug}`}
        empty={<EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada cadangan" body="Saldo tidak ditahan untuk retur atau sengketa saat ini." />}
        footer={<PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="cadangan" />}
        columns={[
          { key: "inv", header: "INV", cell: (r) => <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums md:min-h-6">INV {r.slug.toUpperCase()}</Link> },
          { key: "jenis", header: "Jenis", cell: (r) => <span className="whitespace-normal">{reserveLabel(r)}</span> },
          { key: "jumlah", header: "Jumlah", align: "right", cell: (r) => <span className="font-medium">{rp(r.amount_idr)}</span> },
        ]}
        mobile={(r) => (
          <div className="flex flex-col gap-1 text-base">
            <span className="flex items-center justify-between gap-2"><Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums">INV {r.slug.toUpperCase()}</Link><span className="font-medium tabular-nums">{rp(r.amount_idr)}</span></span>
            <span className="text-muted-foreground">{reserveLabel(r)}</span>
          </div>
        )}
      />
    </SectionCard>
  )
}
