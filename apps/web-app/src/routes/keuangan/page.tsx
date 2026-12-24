import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useSearch } from "@tanstack/react-router"
import { ArrowLeftRightIcon, BanknoteIcon, CircleCheckIcon, PackageIcon, RefreshCwIcon, ScaleIcon, ShieldCheckIcon, StoreIcon, TrendingUpIcon, Undo2Icon, WalletIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { CalloutAlert, MetricCard, MetricGrid, SectionCard, StatusBadge } from "../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../components/admin/pagination"
import { Button } from "../../components/ui/button"
import { Field, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Separator } from "../../components/ui/separator"
import { api, ApiError } from "../../lib/api"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { rp } from "../kasir/quote-panel"
import { LinkButton } from "../../components/admin/link-button"

// `Keuangan` (visual 06 §3, visual 07 `/keuangan`, spec 09; owner only — the API refuses Kasir): synced balance,
// Saldo Aman, COD waiting, counter cash → tabs Ringkasan & Saldo · Mutasi Mengantar · Laba per Kiriman · Cadangan Retur ·
// Selisih (also the Keuangan sidebar sub-tree, DEC-241). The `Kas & Shift` tab is deferred with Shift Loket (TASK-704).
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
interface Mutation { invoice_id: string; inv_number: string | null; type: string; status: string | null; amount_idr: number | null; balance_amount_idr: number | null; provider_created_at: number | null; description: string | null; link_state: string; slugs: string | null }
interface Profit { slug: string; issued_at: number; cod_fee_mode: string; estimated_margin_idr: number | null; cash_profit_idr: number | null; reconciled: boolean; quote_drift: number }
interface Discrepancy { id: string; kind: string; invoice_id: string; shipment_slug: string | null; expected_idr: number | null; actual_idr: number | null; detail: string | null; created_at: number }
interface Reserve { slug: string; kind: "retur" | "sengketa"; status: string; amount_idr: number }
interface Finance { summary: Summary; mutations: Mutation[]; profits: Profit[]; discrepancies: Discrepancy[]; reserve: Reserve[] }

const TABS = [
  { id: "ringkasan", label: "Ringkasan & Saldo" },
  { id: "mutasi", label: "Mutasi Mengantar" },
  { id: "laba", label: "Laba per Kiriman" },
  { id: "cadangan", label: "Cadangan Retur" },
  { id: "selisih", label: "Selisih" },
] as const
type Tab = (typeof TABS)[number]["id"]
const TYPE_LABEL: Record<string, string> = { typeAddBalance: "Top-up saldo", typePayment: "Pembayaran", typeReconciliation: "COD cair", typeRefund: "Klaim disetujui", typeWithdraw: "Penarikan ke bank" }
const typeLabel = (m: Pick<Mutation, "type" | "description">) =>
  m.type === "typeRefund" && !/\bclaim\b/i.test(m.description ?? "") && /\bdeleted\b.*\border\b/i.test(m.description ?? "")
    ? "Pengembalian batal"
    : (TYPE_LABEL[m.type] ?? "Mutasi lainnya")
const KIND_LABEL: Record<string, string> = { unknown_type: "Tipe belum dikenali", unmatched: "Tidak cocok dengan INV", cod_credit_differs: "COD cair berbeda", debit_differs: "Potongan berbeda", adjustment: "Penyesuaian berat/tujuan", balance_gap: "Saldo berjalan tidak cocok" }
const when = (ms: number | null) => (ms ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms) : "—")
const ago = (ms: number | null) => {
  if (!ms) return "belum pernah"
  const m = Math.round((Date.now() - ms) / 60_000)
  return m < 1 ? "baru saja" : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 1440)} hari lalu`
}

/** `GET /finance` returns at most this many newest rows per list (`finance/view.ts`). */
const LIST_LIMIT = 100

export function KeuanganPage() {
  const search = useSearch({ strict: false }) as { tab?: Tab }
  const tab: Tab = search.tab && TABS.some((t) => t.id === search.tab) ? search.tab : "ringkasan"
  const [d, setD] = useState<Finance | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [syncing, setSyncing] = useState(false)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<Finance>("/finance")
      .then((x) => {
        if (mine !== gen.current) return
        setError(null)
        setD(x)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setError(e instanceof ApiError ? e.body.message : "Keuangan tidak dapat dimuat.")
      })
  }, [])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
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
              <Link to="/keuangan" search={{ tab: t.id === "ringkasan" ? undefined : t.id } as never} aria-current={t.id === tab ? "page" : undefined} className={`flex h-11 items-center gap-1.5 rounded-md px-3 text-base whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-8 md:text-sm ${t.id === tab ? "bg-white font-medium text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]" : "text-muted-foreground hover:text-slate-900 active:text-slate-950"}`}>
                {t.label}{t.id === "selisih" && d.discrepancies.length ? <span className="rounded-full bg-danger-bg px-1.5 text-xs font-semibold text-danger tabular-nums">{d.discrepancies.length >= LIST_LIMIT ? `${LIST_LIMIT}+` : d.discrepancies.length}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {tab === "ringkasan" ? (
        <SectionCard id="laba" icon={TrendingUpIcon} title="Ringkasan laba" description="30 hari terakhir · dua angka laba tidak pernah dijumlahkan">
          <div className="grid gap-5 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
            <Figure label="Estimasi Laba" value={rp(s.estimated_margin_idr)} note="Dari selisih tarif saat resi terbit" />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Laba Kas" value={rp(s.cash_profit_idr)} note="Sudah lunas dan cocok dengan Mengantar" />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Utang COD ke pengirim" value={rp(s.payableToSenders)} note="Belum dibayarkan ke pengirim" />
          </div>
        </SectionCard>
      ) : null}
      {tab === "mutasi" ? <Mutations rows={d.mutations} /> : null}
      {tab === "laba" ? <Profits rows={d.profits} /> : null}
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

const STATUS_TEXT: Record<string, string> = { statusPending: "Menunggu", statusExpired: "Kedaluwarsa", statusCleared: "Selesai", statusProcessing: "Diproses", statusFailed: "Gagal" }

function Mutations({ rows }: { rows: Mutation[] }) {
  const [page, setPage] = useState(1)
  const paged = paginate(rows, page, DEFAULT_PAGE_SIZE)
  return (
    <SectionCard id="mutasi" icon={ArrowLeftRightIcon} title="Mutasi Mengantar" description={rows.length >= LIST_LIMIT ? `${LIST_LIMIT} mutasi terbaru dari Mengantar; yang lebih lama ada di aplikasi Mengantar` : "Mutasi saldo dari Mengantar, terbaru di atas"}>
      <DataTableShell
        caption="Mutasi saldo Mengantar"
        rows={paged.items}
        rowKey={(m) => m.invoice_id}
        empty={<EmptyState icon={ArrowLeftRightIcon} title="Belum ada mutasi" body="Tekan Sinkronkan Sekarang untuk menarik mutasi saldo dari Mengantar." />}
        footer={<PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel={rows.length >= LIST_LIMIT ? "mutasi terbaru" : "mutasi"} />}
        columns={[
          { key: "waktu", header: "Waktu", cell: (m) => <span className="tabular-nums">{when(m.provider_created_at)}</span> },
          { key: "jenis", header: "Jenis", cell: (m) => <span className="font-medium">{typeLabel(m)}</span> },
          { key: "ref", header: "Referensi", cell: (m) => <span className="tabular-nums">{m.inv_number ?? m.invoice_id}{m.slugs ? <span className="block max-w-56 text-xs whitespace-normal text-muted-foreground">INV {m.slugs.toUpperCase()}</span> : null}</span> },
          { key: "status", header: "Status", cell: (m) => <StatusBadge tone={m.link_state === "unlinked" || m.link_state === "partial" ? "warn" : m.status === "statusCleared" || !m.status ? "safe" : m.status === "statusFailed" ? "danger" : "muted"}>{m.link_state === "unlinked" || m.link_state === "partial" ? "Belum cocok semua" : (STATUS_TEXT[m.status ?? "statusCleared"] ?? "Diproses")}</StatusBadge> },
          { key: "jumlah", header: "Jumlah", align: "right", cell: (m) => <span className={(m.amount_idr ?? 0) > 0 ? "font-medium text-safe" : "font-medium"}>{m.amount_idr === null ? "—" : `${m.amount_idr > 0 ? "+" : ""}${rp(m.amount_idr)}`}</span> },
          { key: "saldo", header: "Saldo", align: "right", wide: true, cell: (m) => (m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)) },
        ]}
        mobile={(m) => (
          <div className="flex flex-col gap-1 text-base md:text-sm">
            <span className="flex justify-between gap-2"><span className="font-medium">{typeLabel(m)}</span><span className={`tabular-nums ${(m.amount_idr ?? 0) > 0 ? "font-medium text-safe" : "font-medium"}`}>{m.amount_idr === null ? "—" : `${m.amount_idr > 0 ? "+" : ""}${rp(m.amount_idr)}`}</span></span>
            <span className="text-muted-foreground tabular-nums">{when(m.provider_created_at)} · {m.inv_number ?? m.invoice_id}{m.slugs ? ` · INV ${m.slugs.toUpperCase()}` : ""}</span>
            {m.status && m.status !== "statusCleared" ? <span className={m.status === "statusFailed" ? "font-medium text-danger" : "text-muted-foreground"}>Status: {STATUS_TEXT[m.status] ?? "Diproses"}</span> : null}
            <span className="text-muted-foreground tabular-nums">Saldo {m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)}{m.link_state === "unlinked" || m.link_state === "partial" ? " · belum cocok semua" : ""}</span>
          </div>
        )}
      />
    </SectionCard>
  )
}

function Profits({ rows }: { rows: Profit[] }) {
  const [page, setPage] = useState(1)
  const paged = paginate(rows, page, DEFAULT_PAGE_SIZE)
  return (
    <SectionCard id="laba-inv" icon={TrendingUpIcon} title="Laba per Kiriman" description={rows.length >= LIST_LIMIT ? `${LIST_LIMIT} kiriman terbaru · Estimasi saat resi terbit dan Laba Kas setelah cocok dengan Mengantar` : "Estimasi saat resi terbit dan Laba Kas setelah cocok dengan Mengantar"}>
      <DataTableShell
        caption="Laba per Kiriman"
        rows={paged.items}
        rowKey={(p) => p.slug}
        empty={<EmptyState icon={PackageIcon} title="Belum ada kiriman" body="Laba per kiriman muncul setelah resi terbit." />}
        footer={<PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel={rows.length >= LIST_LIMIT ? "kiriman terbaru" : "kiriman"} />}
        columns={[
          { key: "inv", header: "INV", cell: (p) => <Link to="/kiriman/$slug" params={{ slug: p.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums md:min-h-6">INV {p.slug.toUpperCase()}</Link> },
          { key: "terbit", header: "Terbit", cell: (p) => <span className="tabular-nums">{when(p.issued_at)}</span> },
          { key: "estimasi", header: "Estimasi", align: "right", cell: (p) => (p.estimated_margin_idr === null ? "—" : rp(p.estimated_margin_idr)) },
          { key: "kas", header: "Laba Kas", align: "right", cell: (p) => (p.reconciled && p.cash_profit_idr !== null ? rp(p.cash_profit_idr) : <span className="text-muted-foreground">menunggu</span>) },
          { key: "catatan", header: "Catatan", wide: true, cell: (p) => (p.quote_drift ? <StatusBadge tone="warn">Berbeda dari perkiraan</StatusBadge> : <span className="text-muted-foreground">—</span>) },
        ]}
        mobile={(p) => (
          <div className="flex flex-col gap-1 text-base">
            <span className="flex items-center justify-between gap-2"><Link to="/kiriman/$slug" params={{ slug: p.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums">INV {p.slug.toUpperCase()}</Link><span className="text-muted-foreground tabular-nums">{when(p.issued_at)}</span></span>
            <span className="flex flex-wrap justify-between gap-x-3 tabular-nums"><span className="text-muted-foreground">Estimasi {p.estimated_margin_idr === null ? "—" : rp(p.estimated_margin_idr)}</span><span className="font-medium">Laba Kas {p.reconciled && p.cash_profit_idr !== null ? rp(p.cash_profit_idr) : "menunggu"}</span></span>
            {p.quote_drift ? <span><StatusBadge tone="warn">Berbeda dari perkiraan</StatusBadge></span> : null}
          </div>
        )}
      />
    </SectionCard>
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
    <SectionCard id="selisih" icon={ScaleIcon} title="Selisih" description={rows.length >= LIST_LIMIT ? `${LIST_LIMIT} selisih terbaru; yang lebih lama muncul setelah ini diselesaikan` : "Mutasi Mengantar yang belum cocok dengan kiriman gerai"} flush>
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
    <SectionCard id="cadangan" icon={Undo2Icon} title="Cadangan Retur" description="Saldo yang ditahan untuk retur atau sengketa">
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
