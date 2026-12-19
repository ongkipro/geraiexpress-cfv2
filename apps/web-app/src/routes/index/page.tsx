import { courierLabel, statusLabel } from "../../lib/status"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { ArrowRightIcon, ChartColumnIcon, ChevronRightIcon, CircleCheckIcon } from "lucide-react"
import { paramsOf, periodFromParams, previousOf, rangeLabel, type Period } from "@gx/domain/period"
import { PeriodFilter } from "../../components/period-filter/period-filter"
import { api, ApiError } from "../../lib/api"
import { wibClock } from "../../lib/utils"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { LazyBarChart } from "../../components/admin/lazy-bar-chart"
import { DataTableShell } from "../../components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, PageHeader, SectionCard, ShareBar, StatusBadge, TrendBadge, type StatusTone, type Trend } from "../../components/admin/page"
import { Button } from "../../components/ui/button"
import { useIsMobile } from "../../hooks/use-mobile"
import { Badge } from "../../components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../components/ui/table"
import { rp } from "../kasir/quote-panel"
import { LinkButton } from "../../components/admin/link-button"
import { linkTo } from "../../components/admin/shell"

// Beranda (DEC-276, visual 11 §3; supersedes the DEC-239 tile strip): owner = period filter → `Perlu dikerjakan`
// (Mendesak · Hari ini · Menunggu orang lain) → one row of linked figures (Estimasi Laba / Laba Kas apart) → stacked
// Non-COD/COD chart → riwayat → courier performance. Kasir = the same card and its day figures, without money.
interface OwnerData {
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
    estimated_margin_idr: number
    cash_profit_idr: number
    cashProfitPending: number
    balance: { synced_balance_idr: number | null; reserve_idr: number; safe_balance_idr: number | null; reserveCount: number; syncedAt: number | null }
  }
  chart: Array<{ bucket: string; nonCod: number; cod: number }>
  recent: Array<{ slug: string; courier: string; recipient: string | null; due: number; payment: string; method: string | null; status: string; at: number }>
  couriers: Array<{ courier: string; shipments: number; delivered: number; rts: number; estimated_margin_idr: number }>
  topSenders: Array<{ id: string; name: string; reseller: boolean; shipments: number }>
  sources: Array<{ channel: string; shipments: number }>
  actions: { unpaid: number; unpaidHold: number; stuck: number; stuck2to4: number; stuck5plus: number; failed: number; variance: number; readyForPickup: number; ticketsReplied: number; claimsOpen: number }
}
interface CounterData {
  /** Still served by the API; Shift Loket UI is deferred (DEC-241, TASK-704). */
  shift: { id: string; opened_at: number } | null
  today: { shipments: number; unpaid: number }
  actions: { unpaid: number; unpaidHold: number; failed: number; readyForPickup: number; ticketsReplied: number }
  drafts: Array<{ slug: string; recipient: string | null; created_at: number }>
}
type Resp = { kind: "owner"; data: OwnerData; period: Period } | { kind: "counter"; data: CounterData; period: Period }

const nf = new Intl.NumberFormat("id-ID")
const short = (n: number) => (Math.abs(n) >= 1_000_000 ? `Rp ${(n / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 2 })} jt` : rp(n))
const METHOD: Record<string, string> = { qris: "QRIS", tunai: "Tunai", transfer: "Transfer", deposit: "Deposit" }
const CHANNEL: Record<string, string> = { counter_pos: "Input di loket", counter_multi: "Paket Massal", minisite_qr: "QR dari mini-site", api_mcp: "API" }

export function DashboardPage() {
  const w = useWorkspace()
  return isOwner(w) ? <OwnerDashboard /> : <CounterHome name={w.user.name} />
}

function useDashboard(params: Record<string, string>) {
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

function OwnerDashboard() {
  const search = useSearch({ strict: false }) as { periode?: string; dari?: string; sampai?: string }
  const navigate = useNavigate()
  // The WIB "today" is read once per mount (a dashboard open across midnight keeps its range until reload).
  const [mountedAt] = useState(() => Date.now())
  const period = useMemo(() => periodFromParams(search, mountedAt), [search, mountedAt])
  const { data, error, loading, load, loadedAt } = useDashboard(paramsOf(period))
  const setPeriod = (p: Period) => void navigate({ to: "/", search: paramsOf(p) as never })
  const header = (
    <PageHeader title="Beranda" description={`Periode ${rangeLabel(period)} · WIB${loading && data ? " · Memperbarui…" : loadedAt ? ` · Diperbarui ${wibClock(loadedAt)}` : ""}`}>
      {/* No `Buat Kiriman` here (owner 2026-12-08): the sidebar and the phone `+` already start a shipment. */}
      <PeriodFilter value={period} onChange={setPeriod} />
    </PageHeader>
  )
  if (error) return <div>{header}<ErrorState message={error} onRetry={load} /></div>
  if (!data || data.kind !== "owner") return <div>{header}<LoadingState label="Memuat dashboard" rows={4} /></div>
  const d = data.data
  const k = d.kpi
  const vs = `vs ${rangeLabel(previousOf(period))}`
  const shipTrend = pct(k.shipments, k.shipmentsPrev)
  const paidTrend = pct(k.paidIdr, k.paidPrevIdr)
  const paidFooter = [
    `Tunai ${short(k.paidByMethod.tunai)}`,
    `QRIS ${short(k.paidByMethod.qris)}`,
    `Transfer ${short(k.paidByMethod.transfer)}`,
    ...(k.paidByMethod.deposit ? [`Deposit ${short(k.paidByMethod.deposit)}`] : []),
  ].join(" · ")
  return (
    <div className={`flex flex-col gap-4 md:gap-5 ${loading ? "opacity-75 transition-opacity" : ""}`}>
      {header}
      <WorkCard groups={ownerWork(d.actions)} />
      {/* DEC-276: one row of linked figures (Jurnal clickable summary), not tiles. Estimasi Laba and Laba Kas stay two
          separate figures, never summed. */}
      <Figures label="Ringkasan periode">
        <Figure label="Kiriman" value={`${nf.format(k.shipments)} paket`} trend={shipTrend === null ? null : { value: shipTrend, label: vs }} footer={`Non-COD ${nf.format(k.nonCod)} · COD ${nf.format(k.cod)}`} to="/kiriman" />
        <Figure label="Tercatat dibayar" value={short(k.paidIdr)} trend={paidTrend === null ? null : { value: paidTrend, label: vs }} footer={paidFooter} to="/keuangan" />
        <Figure label="Belum dibayar" value={short(k.unpaidIdr)} footer={`${nf.format(k.unpaidCount)} INV menunggu pembayaran`} to={k.unpaidCount ? "/kiriman?tab=belum-dibayar" : undefined} warn={k.unpaidCount > 0} />
        <Figure
          label="Saldo Mengantar aman"
          value={k.balance.safe_balance_idr === null ? "Belum sinkron" : short(k.balance.safe_balance_idr)}
          footer={k.balance.synced_balance_idr === null ? "Aktif setelah Keuangan tersambung" : `Saldo ${short(k.balance.synced_balance_idr)} − retur ${short(k.balance.reserve_idr)}`}
          to="/keuangan"
        />
        <Figure label="Estimasi Laba" value={short(k.estimated_margin_idr)} footer="Selisih tarif saat resi terbit" to="/keuangan?tab=laba" />
        <Figure label="Laba Kas" value={short(k.cash_profit_idr)} footer={k.cashProfitPending ? `${nf.format(k.cashProfitPending)} INV belum direkonsiliasi` : "Cocok dengan tagihan Mengantar"} to="/keuangan?tab=laba" />
      </Figures>
      <ChartCard
        description={`${nf.format(d.chart.reduce((a, r) => a + r.nonCod + r.cod, 0))} paket · ${period.granularity === "hour" ? "per jam" : period.granularity === "day" ? "per hari" : "per minggu"}`}
      >
        {d.chart.every((r) => r.nonCod + r.cod === 0) ? (
          <EmptyState title="Belum ada kiriman pada periode ini" body="Grafik Non-COD dan COD muncul setelah resi pertama di periode ini terbit." />
        ) : <LazyBarChart
          data={d.chart}
          xKey="bucket"
          stacked
          series={[
            { key: "nonCod", label: "Non-COD", color: "var(--chart-1)" },
            { key: "cod", label: "COD", color: "var(--chart-2)" },
          ]}
          xLabel={(b) => bucketLabel(period, String(b))}
          caption={`Jumlah kiriman Non-COD dan COD ${rangeLabel(period)}`}
        />}
      </ChartCard>
      <div className="grid gap-4 md:gap-5 2xl:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)]">
        <SectionCard
          id="riwayat"
          title="Riwayat pengiriman"
          description="Kiriman terbaru di periode ini"
          action={
            <LinkButton variant="outline" size="sm" to="/kiriman">
              Semua <ArrowRightIcon aria-hidden data-icon="inline-end" />
            </LinkButton>
          }
          flush
        >
          <DataTableShell
            bare
            caption="Riwayat pengiriman"
            rows={d.recent}
            rowKey={(r) => r.slug}
            empty={<EmptyState title="Belum ada kiriman" body="Kiriman yang resinya sudah terbit di periode ini akan muncul di sini." action={<LinkButton to="/kasir">Buat Kiriman</LinkButton>} />}
            columns={[
              { key: "inv", header: "INV", cell: (r) => <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="font-medium text-primary tabular-nums underline-offset-4 hover:underline">INV {r.slug.toUpperCase()}</Link> },
              { key: "kurir", header: "Ekspedisi", cell: (r) => courierLabel(r.courier) },
              { key: "penerima", header: "Penerima", cell: (r) => r.recipient ?? "—", wide: true, wrap: true },
              { key: "tagihan", header: "Tagihan", align: "right", cell: (r) => rp(r.due) },
              { key: "bayar", header: "Pembayaran", cell: (r) => <PaymentBadge payment={r.payment} method={r.method} /> },
              { key: "status", header: "Status", cell: (r) => <StatusBadge tone={statusTone(r.status)}>{statusLabel(r.status)}</StatusBadge> },
            ]}
            mobile={(r) => (
              <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="flex flex-col gap-1.5 text-sm">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium text-primary tabular-nums">INV {r.slug.toUpperCase()}</span>
                  <span className="tabular-nums">{rp(r.due)}</span>
                </span>
                <span className="text-muted-foreground">{courierLabel(r.courier)} · {r.recipient ?? "—"}</span>
                <span className="flex flex-wrap gap-2">
                  <PaymentBadge payment={r.payment} method={r.method} />
                  <StatusBadge tone={statusTone(r.status)}>{statusLabel(r.status)}</StatusBadge>
                </span>
              </Link>
            )}
          />
        </SectionCard>
        <SectionCard id="kurir" title="Performa ekspedisi" description="Paket, laba dan retur per kurir" flush>
          {d.couriers.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground md:px-5">Belum ada kiriman di periode ini.</p>
          ) : (
            <Table>
              <caption className="sr-only">Performa ekspedisi</caption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4 md:pl-5">Kurir</TableHead>
                  <TableHead className="text-right">Paket</TableHead>
                  <TableHead className="text-right">Laba</TableHead>
                  <TableHead className="pr-4 text-right md:pr-5">Retur</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.couriers.map((c) => (
                  <TableRow key={c.courier}>
                    <TableCell className="pl-4 font-medium md:pl-6">{courierLabel(c.courier)}</TableCell>
                    <TableCell className="text-right tabular-nums">{nf.format(c.shipments)}</TableCell>
                    <TableCell className="text-right tabular-nums">{short(c.estimated_margin_idr)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums md:pr-6">{c.shipments ? `${((c.rts / c.shipments) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SectionCard>
      </div>
      <div className="grid gap-4 md:grid-cols-2 md:gap-5">
        <SectionCard id="top" title="Pengirim teratas" description="Berdasarkan jumlah paket di periode ini">
          {d.topSenders.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada data.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {d.topSenders.map((s, i) => (
                <ShareBar key={s.id} label={`${i + 1}. ${s.name}${s.reseller ? " · reseller" : ""}`} value={s.shipments} total={Math.max(1, d.topSenders[0]!.shipments)} suffix={`${nf.format(s.shipments)} paket`} />
              ))}
            </div>
          )}
        </SectionCard>
        <SectionCard id="sumber" title="Sumber order" description="Bagian dari seluruh kiriman periode ini">
          {d.sources.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada data.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {d.sources.map((s) => (
                <ShareBar key={s.channel} label={CHANNEL[s.channel] ?? s.channel} value={s.shipments} total={Math.max(1, k.shipments)} />
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  )
}

const pct = (a: number, b: number) => (b === 0 ? null : Math.round(((a - b) / b) * 100))

const statusTone = (s: string): StatusTone =>
  ["delivered", "rts_returned_to_sender"].includes(s) ? "safe" : ["undelivery_hold", "lost", "cancelled", "failed"].includes(s) ? "danger" : ["draft", "provider_unpaid_hold"].includes(s) ? "warn" : "primary"

function PaymentBadge({ payment, method }: { payment: string; method: string | null }) {
  if (payment === "paid") {
    const m = method ? METHOD[method] ?? method : null
    return <StatusBadge tone="safe">{m ? `Lunas · ${m}` : "Lunas"}</StatusBadge>
  }
  if (payment === "unpaid") return <StatusBadge tone="warn">Belum dibayar</StatusBadge>
  return <StatusBadge tone="muted">Tanpa tagihan</StatusBadge>
}

type WorkItem = { n: number; label: string; to: string; tone: "warn" | "danger" }
type WorkGroup = { title: string; items: WorkItem[] }

// DEC-276 / visual 11 §3: Mendesak blocks money or a parcel now, Hari ini is counter work due today, Menunggu orang
// lain waits on Mengantar CS or couriers. Same predicates as the lists they open (Kendala `umur`, Tiket tabs), so a
// count equals its list.
const ownerWork = (a: OwnerData["actions"]): WorkGroup[] => [
  {
    title: "Mendesak",
    items: [
      { n: a.failed, label: "Gagal diterbitkan", to: "/kiriman?tab=kendala&bucket=perlu_tindakan", tone: "danger" },
      { n: a.unpaidHold, label: "Menunggu saldo Mengantar", to: "/kiriman?tab=menunggu-saldo", tone: "danger" },
      { n: a.stuck5plus, label: "Tidak bergerak 5 hari lebih", to: "/kiriman?tab=kendala&bucket=tidak_bergerak&umur=5%2B", tone: "danger" },
      { n: a.variance, label: "Selisih kas & rekonsiliasi", to: "/keuangan?tab=selisih", tone: "danger" },
    ],
  },
  {
    title: "Hari ini",
    items: [
      { n: a.unpaid, label: "INV belum dibayar", to: "/kiriman?tab=belum-dibayar", tone: "warn" },
      { n: a.readyForPickup, label: "Siap dijemput kurir", to: "/kiriman?tab=pickup", tone: "warn" },
      { n: a.stuck2to4, label: "Tidak bergerak 2–4 hari", to: "/kiriman?tab=kendala&bucket=tidak_bergerak&umur=2-4", tone: "warn" },
    ],
  },
  {
    title: "Menunggu orang lain",
    items: [
      { n: a.ticketsReplied, label: "Tiket perlu dibalas", to: "/tiket?tab=perlu_dibalas", tone: "warn" },
      { n: a.claimsOpen, label: "Klaim sedang diproses", to: "/tiket?tab=diproses&type=klaim", tone: "warn" },
    ],
  },
]

const counterWork = (a: CounterData["actions"]): WorkGroup[] => [
  {
    title: "Mendesak",
    items: [
      { n: a.failed, label: "Gagal diterbitkan", to: "/kiriman?tab=kendala&bucket=perlu_tindakan", tone: "danger" },
      { n: a.unpaidHold, label: "Menunggu saldo Mengantar", to: "/kiriman?tab=menunggu-saldo", tone: "danger" },
    ],
  },
  {
    title: "Hari ini",
    items: [
      { n: a.unpaid, label: "INV belum dibayar", to: "/kiriman?tab=belum-dibayar", tone: "warn" },
      { n: a.readyForPickup, label: "Siap dijemput kurir", to: "/kiriman?tab=pickup", tone: "warn" },
    ],
  },
  { title: "Menunggu orang lain", items: [{ n: a.ticketsReplied, label: "Tiket perlu dibalas", to: "/tiket?tab=perlu_dibalas", tone: "warn" }] },
]

/** `Perlu dikerjakan` (monday My Work): three columns, rows with 0 hidden, one muted line per empty column. */
function WorkCard({ groups }: { groups: WorkGroup[] }) {
  const open = groups.map((g) => ({ ...g, items: g.items.filter((x) => x.n > 0) }))
  const total = open.reduce((a, g) => a + g.items.length, 0)
  return (
    <SectionCard id="kerja" title="Perlu dikerjakan" description={total ? `${nf.format(total)} antrean terbuka` : undefined}>
      {total === 0 ? (
        <p className="flex items-center gap-2 text-sm text-safe">
          <CircleCheckIcon aria-hidden className="size-4" /> Semua beres. Mulai kiriman baru dari + Buat.
        </p>
      ) : (
        <div className="-my-1 grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
          {open.map((g, i) => (
            <section key={g.title} aria-labelledby={`kerja-${i}`} className="py-3 first:pt-0 last:pb-0 md:px-4 md:py-0 md:first:pl-0 md:last:pr-0">
              <h3 id={`kerja-${i}`} className="mb-1 text-sm font-semibold text-slate-900">{g.title}</h3>
              {g.items.length === 0 ? (
                <p className="flex min-h-11 items-center text-sm text-muted-foreground md:min-h-10">Tidak ada</p>
              ) : (
                <ul className="-mx-2 flex flex-col">
                  {g.items.map((x) => (
                    <li key={x.label}>
                      <Link {...(linkTo(x.to) as { to: string })} className="group flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-10">
                        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${x.tone === "danger" ? "bg-danger" : "bg-warn"}`} />
                        <span className="min-w-0 flex-1 text-slate-700">{x.label}</span>
                        <span className={`text-base font-semibold tabular-nums ${x.tone === "danger" ? "text-danger" : "text-warn"}`}>{nf.format(x.n)}</span>
                        <ChevronRightIcon aria-hidden className="size-4 text-slate-300 group-hover:text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </SectionCard>
  )
}

/** One row of figures (no tiles): 2 per line on phones, 3 on medium widths, all on one line from 880 px of room. */
function Figures({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="@container">
      {/* DEC-277 segmented stat strip (volum-admin): one bordered panel split by 1 px rules. */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 @[640px]:grid-cols-3 @[880px]:auto-cols-fr @[880px]:grid-flow-col @[880px]:grid-cols-none [&>*:last-child:nth-child(odd)]:col-span-2 @[640px]:[&>*:last-child:nth-child(odd)]:col-span-1">{children}</div>
    </section>
  )
}

function Figure({ label, value, trend, footer, to, warn }: { label: string; value: string; trend?: Trend | null; footer?: string; to?: string; warn?: boolean }) {
  const body = (
    <>
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium text-muted-foreground">
        <span className="min-w-0">{label}</span>
        {trend ? <TrendBadge trend={trend} /> : null}
      </span>
      <span className={`mt-1 block text-2xl leading-tight font-bold tracking-[-0.02em] break-words tabular-nums ${warn ? "text-warn" : "text-slate-950"}`}>{value}</span>
      {footer ? <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground tabular-nums">{footer}</span> : null}
    </>
  )
  const box = "block h-full min-w-0 bg-card px-4 py-3.5"
  return to ? (
    <div className="bg-card">
      <Link {...(linkTo(to) as { to: string })} className={`${box} transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none`}>
        {body}
      </Link>
    </div>
  ) : (
    <div className={box}>{body}</div>
  )
}

/** Grafik pengiriman. Phones: behind `Tampilkan grafik` (inline, no overlay), so the chart chunk loads only on demand. */
function ChartCard({ description, children }: { description: string; children: ReactNode }) {
  const phone = useIsMobile()
  const [shown, setShown] = useState(false)
  if (phone && !shown) {
    return (
      <Button variant="outline" className="w-full" aria-expanded={false} onClick={() => setShown(true)}>
        <ChartColumnIcon aria-hidden data-icon="inline-start" /> Tampilkan grafik
      </Button>
    )
  }
  return (
    <SectionCard
      id="grafik"
      title="Grafik pengiriman"
      description={description}
      action={phone ? <Button variant="outline" size="sm" aria-expanded aria-controls="grafik" onClick={() => setShown(false)}>Sembunyikan</Button> : undefined}
    >
      <div id="grafik">{children}</div>
    </SectionCard>
  )
}

function bucketLabel(p: Period, b: string): string {
  if (p.granularity === "hour") return `${b.slice(11, 13)}.00`
  const [, m, d] = b.split("-")
  return `${Number(d)}/${Number(m)}`
}

function CounterHome({ name }: { name: string }) {
  const { data, error, load, loadedAt } = useDashboard({})
  if (error) return <div><PageHeader title="Tugas Loket Hari Ini" /><ErrorState message={error} onRetry={load} /></div>
  if (!data || data.kind !== "counter") return <div><PageHeader title="Tugas Loket Hari Ini" /><LoadingState label="Memuat tugas loket" /></div>
  const d = data.data
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHeader title="Tugas Loket Hari Ini" description={`Halo, ${name}.${loadedAt ? ` Diperbarui ${wibClock(loadedAt)} WIB.` : ""}`}>
        <LinkButton variant="outline" to="/kasir/cek-resi">Cek Resi</LinkButton>
      </PageHeader>
      <WorkCard groups={counterWork(d.actions)} />
      {/* Counts only: the cashier projection carries no money (AGENTS §3.4). */}
      <Figures label="Angka hari ini">
        <Figure label="Kiriman hari ini" value={`${nf.format(d.today.shipments)} paket`} footer="Semua INV yang dibuat hari ini (WIB)" />
        <Figure label="Belum dibayar hari ini" value={`${nf.format(d.today.unpaid)} INV`} footer="Tagih sebelum resi diserahkan" to={d.today.unpaid ? "/kiriman?tab=belum-dibayar" : undefined} warn={d.today.unpaid > 0} />
        <Figure label="Siap dijemput kurir" value={`${nf.format(d.actions.readyForPickup)} paket`} footer="Serahkan lewat Pickup & Surat Jalan" to="/kiriman?tab=pickup" />
      </Figures>
      {d.drafts.length ? (
        <SectionCard id="draf" title="Draf terakhir" description="INV yang belum diterbitkan">
          <DataTableShell
            caption="Draf terakhir"
            rows={d.drafts}
            rowKey={(x) => x.slug}
            columns={[
              { key: "inv", header: "INV", cell: (x) => <Link to="/kiriman/$slug" params={{ slug: x.slug }} className="font-medium text-primary tabular-nums underline-offset-4 hover:underline">INV {x.slug.toUpperCase()}</Link> },
              { key: "penerima", header: "Penerima", cell: (x) => x.recipient ?? "Belum ada penerima" },
              { key: "status", header: "Status", cell: () => <Badge variant="outline">Draf</Badge> },
            ]}
          />
        </SectionCard>
      ) : null}
    </div>
  )
}
