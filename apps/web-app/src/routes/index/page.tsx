import { courierLabel, KYC_LABEL, statusColour, statusLabel } from "../../lib/status"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { ArrowRightIcon, BanknoteIcon, CalculatorIcon, CalendarClockIcon, ChartColumnIcon, ChevronRightIcon, CircleCheckIcon, CircleDashedIcon, ClipboardCheckIcon, ContactIcon, FileClockIcon, GaugeIcon, HistoryIcon, HourglassIcon, LayersIcon, ListChecksIcon, PackageIcon, PieChartIcon, ReceiptIcon, SearchIcon, TicketIcon, TriangleAlertIcon, TrophyIcon, TruckIcon, type LucideIcon, WalletIcon } from "lucide-react"
import { paramsOf, periodFromParams, previousOf, rangeLabel, type Period } from "@gx/domain/period"
import { PeriodFilter } from "../../components/period-filter/period-filter"
import { readTime } from "../../components/balance-advice"
import { api, ApiError } from "../../lib/api"
import { pct } from "../../lib/trend"
import { wibClock } from "../../lib/utils"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { CourierLogo } from "../../components/admin/courier-logo"
import { LazyBarChart } from "../../components/admin/lazy-bar-chart"
import { DataTableShell } from "../../components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, PageHeader, SectionCard, ShareBar, StatusBadge, TrendBadge, type StatusTone, type Trend } from "../../components/admin/page"
import { Button } from "../../components/ui/button"
import { useIsMobile, useIsTablet } from "../../hooks/use-mobile"
import { rp } from "../kasir/quote-panel"
import { LinkButton } from "../../components/admin/link-button"
import { linkTo } from "../../components/admin/shell"

// Beranda (DEC-276, visual 11 §3; supersedes the DEC-239 tile strip): owner = period filter → `Perlu dikerjakan`
// (Mendesak · Hari ini · Menunggu orang lain) → one row of linked figures (Estimasi Laba / Laba Kas apart) → stacked
// Non-COD/COD chart → riwayat → courier performance. Kasir = the same card and its day figures, without money.
interface OwnerData {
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
    estimated_margin_idr: number
    cash_profit_idr: number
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
interface CounterData {
  /** Still served by the API; Shift Loket UI is deferred (DEC-241, TASK-704). */
  shift: { id: string; opened_at: number } | null
  today: { shipments: number; unpaid: number }
  actions: { unpaid: number; unpaidHold: number; failed: number; deliveryFailed: number; claimable: number; readyForPickup: number; ticketsReplied: number }
  drafts: Array<{ slug: string; recipient: string | null; created_at: number }>
}
/** Sent only until the gerai's first resi. `done: null` = the server does not know. */
interface FirstShipment {
  steps: Array<{ id: string; label: string; detail: string; done: boolean | null; to: string; ctaLabel: string }>
  kycStatus: keyof typeof KYC_LABEL | null
}
type Resp = { kind: "owner"; data: OwnerData; period: Period; firstShipment?: FirstShipment | null } | { kind: "counter"; data: CounterData; period: Period }

const nf = new Intl.NumberFormat("id-ID")
const short = (n: number) => (Math.abs(n) >= 1_000_000 ? `Rp ${(n / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 2 })} jt` : rp(n))
const METHOD: Record<string, string> = { qris: "QRIS", tunai: "Tunai", transfer: "Transfer", deposit: "Deposit" }
const CHANNEL: Record<string, string> = { counter_pos: "Input di loket", counter_multi: "Paket Massal", minisite_qr: "QR dari situs gerai", api_mcp: "API" }

export function DashboardPage() {
  const w = useWorkspace()
  return isOwner(w) ? <OwnerDashboard /> : <CounterHome name={w.user.name} tenant={w.tenant.name} />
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
  const phone = useIsMobile()
  const tablet = useIsTablet()
  const w = useWorkspace()
  const setPeriod = (p: Period) => void navigate({ to: "/", search: paramsOf(p) as never })
  const header = (
    <PageHeader title="Beranda" description={`Periode ${rangeLabel(period)} · WIB${loading && data ? " · Memperbarui…" : loadedAt ? ` · Diperbarui ${wibClock(loadedAt)}` : ""}`}>
      {/* No `Buat Kiriman` here (owner 2026-12-08): the sidebar and the phone `+` already start a shipment. */}
      <PeriodFilter value={period} onChange={setPeriod} />
    </PageHeader>
  )
  // Phones and tablets: the hero (with the period control) is the first child in the loading and the loaded tree alike,
  // so React keeps the same PeriodFilter instance — an open period list is not torn down when the data arrives.
  const hero = (stats?: Array<{ label: string; value: string }>) => (
    <MobileHero
      greeting={`Halo, ${w.user.name}`}
      tenant={`${w.tenant.name}${loadedAt ? ` · Diperbarui ${wibClock(loadedAt)}` : ""}`}
      stats={stats ?? [{ label: "Kiriman", value: "…" }, { label: "Dibayar", value: "…" }, { label: "Belum dibayar", value: "…" }]}
      footer={<PeriodFilter value={period} onChange={setPeriod} />}
    />
  )
  if (error) return <div>{header}<ErrorState message={error} onRetry={load} /></div>
  if (!data || data.kind !== "owner") {
    if (phone) return <div className="flex flex-col gap-5">{hero()}<Shortcuts items={OWNER_SHORTCUTS} /><LoadingState label="Memuat beranda" rows={4} /></div>
    if (tablet) return <div className="flex flex-col gap-4 md:gap-5"><>{hero()}<Shortcuts items={OWNER_SHORTCUTS} /></><LoadingState label="Memuat beranda" rows={4} /></div>
    return <div>{header}<LoadingState label="Memuat beranda" rows={4} /></div>
  }
  const d = data.data
  const k = d.kpi
  const heroStats = [
    { label: "Kiriman", value: `${nf.format(k.shipments)} paket` },
    { label: "Dibayar", value: short(k.paidIdr) },
    { label: "Belum dibayar", value: short(k.unpaidIdr) },
  ]
  // Until the first resi an empty queue is not shown ("Semua beres" would mislead); the checklist takes its place. While
  // a Mengantar setup callout is up (shell), that callout is the one next step and the checklist waits.
  const first = w.hints.mengantarSetup ? null : data.firstShipment
  const work = ownerWork(d.actions)
  const showWork = d.hasIssued || work.some((g) => g.items.some((x) => x.n > 0))
  const vs = `vs ${rangeLabel(previousOf(period))}`
  // A period figure opens the list on the same period, and `terbit=1` keeps it to the INVs the figure counts; the `Perlu dikerjakan` counts are all-time and open it without one.
  const inPeriod = (to: string) => `${to}${to.includes("?") ? "&" : "?"}${new URLSearchParams(paramsOf(period)).toString()}`
  const shipTrend = pct(k.shipments, k.shipmentsPrev)
  const paidTrend = pct(k.paidIdr, k.paidPrevIdr)
  const paidFooter = [
    `Tunai ${short(k.paidByMethod.tunai)}`,
    `QRIS ${short(k.paidByMethod.qris)}`,
    `Transfer ${short(k.paidByMethod.transfer)}`,
    ...(k.paidByMethod.deposit ? [`Deposit ${short(k.paidByMethod.deposit)}`] : []),
  ].join(" · ")
  const rest = (
    <>
      <ChartCard
        description={`${nf.format(d.chart.reduce((a, r) => a + r.nonCod + r.cod, 0))} paket · ${period.granularity === "hour" ? "per jam" : period.granularity === "day" ? "per hari" : "per minggu"}`}
      >
        {d.chart.every((r) => r.nonCod + r.cod === 0) ? (
          <EmptyState icon={ChartColumnIcon} title="Belum ada kiriman pada periode ini" body="Grafik Non-COD dan COD muncul setelah resi pertama di periode ini terbit." />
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
          icon={HistoryIcon}
          title="Riwayat pengiriman"
          description="Kiriman terbaru di periode ini"
          inlineAction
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
            empty={<EmptyState icon={PackageIcon} title="Belum ada kiriman" body="Kiriman yang resinya sudah terbit di periode ini akan muncul di sini." action={<LinkButton to="/kasir">Buat Kiriman</LinkButton>} />}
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
        <SectionCard id="kurir" icon={GaugeIcon} title="Performa ekspedisi" description="Paket, laba, terkirim dan retur per kurir" flush>
          <DataTableShell
            bare
            caption="Performa ekspedisi"
            rows={d.couriers}
            rowKey={(c) => c.courier}
            empty={<EmptyState icon={GaugeIcon} title="Belum ada kiriman" body="Performa tiap ekspedisi muncul setelah resi pertama terbit pada periode ini." />}
            columns={[
              {
                key: "kurir",
                header: "Kurir",
                cell: (c) => (
                  <span className="inline-flex items-center gap-2 font-medium">
                    <CourierLogo code={c.courier} name={courierLabel(c.courier)} decorative size="sm" />
                    <span>{courierLabel(c.courier)}</span>
                  </span>
                ),
              },
              { key: "paket", header: "Paket", align: "right", cell: (c) => nf.format(c.shipments) },
              { key: "laba", header: "Laba", align: "right", cell: (c) => short(c.estimated_margin_idr) },
              { key: "terkirim", header: "Terkirim", align: "right", cell: (c) => nf.format(c.delivered) },
              { key: "retur", header: "Retur", align: "right", cell: (c) => (c.shipments ? `${((c.rts / c.shipments) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "—") },
            ]}
            mobile={(c) => (
              <div className="flex flex-col gap-1.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <CourierLogo code={c.courier} name={courierLabel(c.courier)} decorative size="sm" />
                    <span>{courierLabel(c.courier)}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{nf.format(c.shipments)} paket</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                  <span>Laba {short(c.estimated_margin_idr)}</span>
                  <span>Terkirim {nf.format(c.delivered)}</span>
                  <span>Retur {c.shipments ? `${((c.rts / c.shipments) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "—"}</span>
                </div>
              </div>
            )}
          />
        </SectionCard>
      </div>
      <div className="grid gap-4 md:grid-cols-2 md:gap-5">
        <SectionCard id="top" icon={TrophyIcon} title="Pengirim teratas" description="Berdasarkan jumlah paket di periode ini">
          {d.topSenders.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada pengirim pada periode ini.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {d.topSenders.map((s, i) => (
                <ShareBar key={s.id} label={`${i + 1}. ${s.name}${s.reseller ? " · reseller" : ""}`} value={s.shipments} total={Math.max(1, d.topSenders[0]!.shipments)} suffix={`${nf.format(s.shipments)} paket`} />
              ))}
            </div>
          )}
        </SectionCard>
        <SectionCard id="sumber" icon={PieChartIcon} title="Sumber order" description="Bagian dari seluruh kiriman periode ini">
          {d.sources.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada kiriman pada periode ini.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {d.sources.map((s) => (
                <ShareBar key={s.channel} label={CHANNEL[s.channel] ?? "Saluran lain"} value={s.shipments} total={Math.max(1, k.shipments)} />
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </>
  )
  if (phone) {
    return (
      <div className={`flex flex-col gap-5 ${loading ? "opacity-75 transition-opacity" : ""}`}>
        {hero(heroStats)}
        <Shortcuts items={OWNER_SHORTCUTS} />
        {showWork ? <MobileWork groups={work} /> : null}
        {first ? <FirstShipmentCard data={first} /> : null}
        <FigureRail label="Ringkasan periode" items={[
          { icon: PackageIcon, label: "Kiriman", value: `${nf.format(k.shipments)} paket`, to: inPeriod("/kiriman?terbit=1") },
          { icon: ReceiptIcon, label: "Belum dibayar", value: short(k.unpaidIdr), to: k.unpaidCount ? inPeriod("/kiriman?tab=belum-dibayar&terbit=1") : undefined, warn: k.unpaidCount > 0 },
          { icon: WalletIcon, label: "Saldo aman", value: k.balance.safe_balance_idr === null ? "Belum sinkron" : short(k.balance.safe_balance_idr), to: "/keuangan" },
          { icon: ChartColumnIcon, label: "Estimasi Laba", value: short(k.estimated_margin_idr), to: inPeriod("/keuangan?tab=laba") },
          { icon: CircleCheckIcon, label: "Laba Kas", value: short(k.cash_profit_idr), to: inPeriod("/keuangan?tab=laba") },
        ]} />
        {rest}
      </div>
    )
  }
  return (
    <div className={`flex flex-col gap-4 md:gap-5 ${loading ? "opacity-75 transition-opacity" : ""}`}>
      {tablet ? (
        <>
          {hero(heroStats)}
          <Shortcuts items={OWNER_SHORTCUTS} />
        </>
      ) : header}
      {showWork ? <WorkCard groups={work} /> : null}
      {first ? <FirstShipmentCard data={first} /> : null}
      {/* DEC-276: one row of linked figures (Jurnal clickable summary), not tiles. Estimasi Laba and Laba Kas stay two
          separate figures, never summed. */}
      <Figures label="Ringkasan periode">
        <Figure icon={PackageIcon} label="Kiriman" value={`${nf.format(k.shipments)} paket`} trend={shipTrend === null ? null : { value: shipTrend, label: vs }} footer={`Non-COD ${nf.format(k.nonCod)} · COD ${nf.format(k.cod)}`} to={inPeriod("/kiriman?terbit=1")} />
        <Figure icon={BanknoteIcon} label="Tercatat dibayar" value={short(k.paidIdr)} trend={paidTrend === null ? null : { value: paidTrend, label: vs }} footer={paidFooter} to={inPeriod("/keuangan?tab=aktivitas")} />
        <Figure icon={ReceiptIcon} label="Belum dibayar" value={short(k.unpaidIdr)} footer={`${nf.format(k.unpaidCount)} INV menunggu pembayaran`} to={k.unpaidCount ? inPeriod("/kiriman?tab=belum-dibayar&terbit=1") : undefined} warn={k.unpaidCount > 0} />
        <Figure
          icon={WalletIcon} label="Saldo Mengantar aman"
          value={k.balance.safe_balance_idr === null ? "Belum sinkron" : short(k.balance.safe_balance_idr)}
          footer={k.balance.synced_balance_idr === null ? "Aktif setelah Keuangan tersambung" : `Saldo ${short(k.balance.synced_balance_idr)} − retur ${short(k.balance.reserve_idr)}${k.balance.syncedAt ? ` · dicek ${readTime(k.balance.syncedAt)}` : ""}`}
          to="/keuangan"
        />
        <Figure icon={ChartColumnIcon} label="Estimasi Laba" value={short(k.estimated_margin_idr)} footer="Selisih tarif saat resi terbit" to={inPeriod("/keuangan?tab=laba")} />
        <Figure icon={CircleCheckIcon} label="Laba Kas" value={short(k.cash_profit_idr)} footer={[k.cashProfitPending ? `${nf.format(k.cashProfitPending)} INV belum direkonsiliasi` : "", k.cashProfitReturned ? `${nf.format(k.cashProfitReturned)} COD retur atau hilang` : ""].filter(Boolean).join(" · ") || "Setelah ongkir retur dan penyesuaian"} to={inPeriod("/keuangan?tab=laba")} />
      </Figures>
      {rest}
    </div>
  )
}

const statusTone = (s: string): StatusTone => statusColour(s)

function PaymentBadge({ payment, method }: { payment: string; method: string | null }) {
  if (payment === "paid") {
    const m = method ? METHOD[method] ?? method : null
    return <StatusBadge tone="safe">{m ? `Lunas · ${m}` : "Lunas"}</StatusBadge>
  }
  if (payment === "unpaid") return <StatusBadge tone="warn">Belum dibayar</StatusBadge>
  return <StatusBadge tone="muted">Tanpa tagihan</StatusBadge>
}

type WorkItem = { n: number; label: string; to: string; tone: "warn" | "danger" }
type GroupTone = "danger" | "primary" | "violet"
type WorkGroup = { title: string; tone: GroupTone; icon: LucideIcon; items: WorkItem[] }
// DEC-278 (visual 11 §7): each column carries its colour — tile, dot and count.
const GROUP_TILE: Record<GroupTone, string> = { danger: "bg-danger-bg text-danger", primary: "bg-brand-tint text-primary", violet: "bg-violet-bg text-violet" }
const GROUP_TEXT: Record<GroupTone, string> = { danger: "text-danger", primary: "text-primary", violet: "text-violet" }
const GROUP_DOT: Record<GroupTone, string> = { danger: "bg-danger", primary: "bg-primary", violet: "bg-violet" }

// DEC-276 / visual 11 §3: Mendesak blocks money or a parcel now, Hari ini is counter work due today, Menunggu orang
// lain waits on Mengantar CS or couriers. Same predicates as the lists they open (Kendala `umur`, Tiket tabs), so a
// count equals its list.
const ownerWork = (a: OwnerData["actions"]): WorkGroup[] => [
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

const counterWork = (a: CounterData["actions"]): WorkGroup[] => [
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

/** `Perlu dikerjakan` (monday My Work): three columns, rows with 0 hidden, one muted line per empty column. */
function WorkCard({ groups }: { groups: WorkGroup[] }) {
  const open = groups.map((g) => ({ ...g, items: g.items.filter((x) => x.n > 0) }))
  const total = open.reduce((a, g) => a + g.items.length, 0)
  return (
    <SectionCard id="kerja" icon={ListChecksIcon} title="Perlu dikerjakan" description={total ? `${nf.format(total)} antrean terbuka` : undefined}>
      {total === 0 ? (
        <p className="flex items-center gap-2 text-sm text-safe">
          <CircleCheckIcon aria-hidden className="size-4" /> Semua beres. Mulai kiriman baru dari + Buat.
        </p>
      ) : (
        <div className="-my-1 grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
          {open.map((g, i) => (
            <section key={g.title} aria-labelledby={`kerja-${i}`} className="py-3 first:pt-0 last:pb-0 md:px-4 md:py-0 md:first:pl-0 md:last:pr-0">
              <h3 id={`kerja-${i}`} className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <span aria-hidden className={`grid size-7 place-items-center rounded-lg ${GROUP_TILE[g.tone]}`}><g.icon className="size-4" /></span>
                {g.title}
              </h3>
              {g.items.length === 0 ? (
                <p className="flex min-h-11 items-center text-sm text-muted-foreground md:min-h-10">Tidak ada</p>
              ) : (
                <ul className="-mx-2 flex flex-col">
                  {g.items.map((x) => (
                    <li key={x.label}>
                      <Link {...(linkTo(x.to) as { to: string })} className="group flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-10">
                        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${GROUP_DOT[g.tone]}`} />
                        <span className="min-w-0 flex-1 text-slate-700">{x.label}</span>
                        <span className={`text-base font-semibold tabular-nums ${GROUP_TEXT[g.tone]}`}>{nf.format(x.n)}</span>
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

/** `Persiapan kiriman pertama`: owner only, gone once the first resi is issued. Finished steps are plain text. */
function FirstShipmentCard({ data }: { data: FirstShipment }) {
  return (
    <SectionCard
      id="persiapan"
      icon={ClipboardCheckIcon}
      title="Persiapan kiriman pertama"
      flush
      footer={data.kycStatus && data.kycStatus !== "verified" ? (
        <p className="text-xs text-muted-foreground">Verifikasi akun Mengantar: {KYC_LABEL[data.kycStatus]}. Ikuti petunjuk di Mengantar bila diminta.</p>
      ) : undefined}
    >
      <ul className="divide-y divide-slate-100">
        {data.steps.map((x) => {
          const body = (
            <>
              {x.done ? <CircleCheckIcon aria-hidden className="size-5 shrink-0 text-safe" /> : <CircleDashedIcon aria-hidden className={`size-5 shrink-0 ${x.done === null ? "text-slate-400" : "text-warn"}`} />}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-900">{x.label}</span>
                <span className="block text-xs text-muted-foreground">{x.detail}</span>
                <span className="sr-only">{x.done ? "Selesai" : x.done === null ? "Tidak ditandai otomatis" : "Belum selesai"}</span>
              </span>
            </>
          )
          const row = "flex min-h-14 items-center gap-3 px-4 py-2.5 md:px-5"
          return (
            <li key={x.id}>
              {x.done ? <div className={row}>{body}</div> : (
                <Link {...(linkTo(x.to) as { to: string })} className={`${row} group transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none`}>
                  {body}
                  <span className="hidden shrink-0 text-sm font-medium text-primary md:inline">{x.ctaLabel}</span>
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-slate-300 group-hover:text-muted-foreground" />
                </Link>
              )}
            </li>
          )
        })}
      </ul>
    </SectionCard>
  )
}

/** A figure's link. The router JSON-quotes a numeric string in the URL, so `terbit=1` travels as a number. */
function figureLink(target: string) {
  const { to, search } = linkTo(target)
  return { to, search: search?.terbit ? { ...search, terbit: 1 } : search }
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

function Figure({ label, value, trend, footer, to, warn, icon: Icon }: { label: string; value: string; trend?: Trend | null; footer?: string; to?: string; warn?: boolean; icon?: LucideIcon }) {
  const body = (
    <>
      {Icon ? <span aria-hidden className={`mb-2 grid size-7 place-items-center rounded-lg ${warn ? "bg-warn-bg text-warn" : "bg-brand-tint text-primary"}`}><Icon className="size-4" /></span> : null}
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium text-muted-foreground">
        <span className="min-w-0">{label}</span>
        {trend ? <TrendBadge trend={trend} /> : null}
      </span>
      <span className={`mt-1 block text-2xl leading-tight font-bold tracking-[-0.02em] break-words tabular-nums ${warn ? "text-warn" : "text-slate-950"}`}>{value}</span>
      {footer ? <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">{footer}</span> : null}
    </>
  )
  const box = "block h-full min-w-0 bg-card px-4 py-3.5"
  return to ? (
    <div className="bg-card">
      <Link {...(figureLink(to) as { to: string })} className={`${box} transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none`}>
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
      icon={ChartColumnIcon}
      title="Grafik pengiriman"
      description={description}
      inlineAction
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

function CounterHome({ name, tenant }: { name: string; tenant: string }) {
  const { data, error, load, loadedAt } = useDashboard({})
  const phone = useIsMobile()
  const tablet = useIsTablet()
  const counterHero = (stats: Array<{ label: string; value: string }>) => (
    <MobileHero
      title="Tugas Loket Hari Ini"
      greeting={`Halo, ${name}`}
      tenant={`${tenant}${loadedAt ? ` · Diperbarui ${wibClock(loadedAt)}` : ""}`}
      stats={stats}
      footer={null}
    />
  )
  const loadingStats = [
    { label: "Kiriman hari ini", value: "…" },
    { label: "Belum dibayar", value: "…" },
    { label: "Siap dijemput", value: "…" },
  ]
  if (error) return <div><PageHeader title="Tugas Loket Hari Ini" /><ErrorState message={error} onRetry={load} /></div>
  if (!data || data.kind !== "counter") {
    if (phone) return <div className="flex flex-col gap-5">{counterHero(loadingStats)}<Shortcuts items={COUNTER_SHORTCUTS} /><LoadingState label="Memuat tugas loket" /></div>
    if (tablet) return <div className="flex flex-col gap-4 md:gap-5">{counterHero(loadingStats)}<Shortcuts items={COUNTER_SHORTCUTS} /><LoadingState label="Memuat tugas loket" /></div>
    return <div><PageHeader title="Tugas Loket Hari Ini" /><LoadingState label="Memuat tugas loket" /></div>
  }
  const d = data.data
  const stats = [
    { label: "Kiriman hari ini", value: `${nf.format(d.today.shipments)} paket` },
    { label: "Belum dibayar", value: `${nf.format(d.today.unpaid)} INV` },
    { label: "Siap dijemput", value: `${nf.format(d.actions.readyForPickup)} paket` },
  ]
  // Counts/slugs only: the cashier projection carries no money (AGENTS §3.4).
  const draftsCard = d.drafts.length ? (
    <SectionCard id="draf" icon={FileClockIcon} title="Draf terakhir" description="INV yang belum diterbitkan" flush>
      <DataTableShell
        bare
        caption="Draf terakhir"
        rows={d.drafts}
        rowKey={(x) => x.slug}
        columns={[
          { key: "inv", header: "INV", cell: (x) => <Link to="/kiriman/$slug" params={{ slug: x.slug }} className="font-medium text-primary tabular-nums underline-offset-4 hover:underline">INV {x.slug.toUpperCase()}</Link> },
          { key: "penerima", header: "Penerima", cell: (x) => x.recipient ?? "Belum ada penerima" },
          { key: "status", header: "Status", cell: () => <StatusBadge tone="muted">Draf</StatusBadge> },
        ]}
        mobile={(x) => (
          <Link to="/kiriman/$slug" params={{ slug: x.slug }} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium text-primary tabular-nums">INV {x.slug.toUpperCase()}</span>
              <span className="truncate text-muted-foreground">{x.recipient ?? "Belum ada penerima"}</span>
            </span>
            <StatusBadge tone="muted">Draf</StatusBadge>
          </Link>
        )}
      />
    </SectionCard>
  ) : null
  if (phone) {
    return (
      <div className="flex flex-col gap-5">
        {counterHero(stats)}
        <Shortcuts items={COUNTER_SHORTCUTS} />
        <MobileWork groups={counterWork(d.actions)} />
        {draftsCard}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      {tablet ? (
        <>
          {counterHero(stats)}
          <Shortcuts items={COUNTER_SHORTCUTS} />
        </>
      ) : (
        <PageHeader title="Tugas Loket Hari Ini" description={`Halo, ${name}.${loadedAt ? ` Diperbarui ${wibClock(loadedAt)} WIB.` : ""}`}>
          <LinkButton variant="outline" to="/kasir/cek-resi">Cek Resi</LinkButton>
        </PageHeader>
      )}
      <WorkCard groups={counterWork(d.actions)} />
      {/* Counts only: the cashier projection carries no money (AGENTS §3.4). */}
      <Figures label="Angka hari ini">
        <Figure icon={PackageIcon} label="Kiriman hari ini" value={`${nf.format(d.today.shipments)} paket`} footer="Resi yang terbit hari ini (WIB)" to={d.today.shipments ? "/kiriman?terbit=1&periode=hari-ini" : undefined} />
        <Figure icon={ReceiptIcon} label="Belum dibayar hari ini" value={`${nf.format(d.today.unpaid)} INV`} footer="Tagih sebelum resi diserahkan" to={d.today.unpaid ? "/kiriman?tab=belum-dibayar&terbit=1&periode=hari-ini" : undefined} warn={d.today.unpaid > 0} />
        <Figure icon={TruckIcon} label="Siap dijemput kurir" value={`${nf.format(d.actions.readyForPickup)} paket`} footer="Serahkan lewat Pickup & Surat Jalan" to="/kiriman?tab=pickup" />
      </Figures>
      {draftsCard}
    </div>
  )
}

// ── Phone composition (DEC-278, visual 11 §8): a brand-blue hero, a shortcut grid, the queue behind three chips and a
//    swipeable figure rail; the lower sections (chart behind a button, recent INVs) are shared with desktop.

type Shortcut = { label: string; to: string; icon: LucideIcon }
const OWNER_SHORTCUTS: Shortcut[] = [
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
const COUNTER_SHORTCUTS: Shortcut[] = [...OWNER_SHORTCUTS.slice(0, 7), { label: "Kendala", to: "/kiriman?tab=kendala", icon: TriangleAlertIcon }]

function MobileHero({ greeting, tenant, stats, footer, title = "Beranda" }: { greeting: string; tenant: string; stats: Array<{ label: string; value: string }>; footer: ReactNode; title?: string }) {
  return (
    <section aria-labelledby="hero-title" className="-mx-4 -mt-5 bg-linear-to-br from-primary to-brand-deep px-4 pt-5 pb-4 text-white md:mx-0 md:mt-0 md:rounded-xl md:px-6 md:pt-6 md:pb-5">
      <p className="text-sm text-white/85">{greeting} · {tenant}</p>
      <h1 id="hero-title" className="mt-0.5 text-2xl font-bold tracking-[-0.02em]">{title}</h1>
      <dl className="mt-4 grid grid-cols-3 gap-2 md:gap-3">
        {stats.map((x) => (
          <div key={x.label} className="min-w-0 rounded-xl bg-white/12 px-2.5 py-2">
            <dt className="truncate text-xs text-white/80">{x.label}</dt>
            <dd className="mt-0.5 truncate text-base font-semibold tabular-nums">{x.value}</dd>
          </div>
        ))}
      </dl>
      {/* The period control keeps its own (dark) text on the white button, not the hero's white. */}
      {footer ? <div className="mt-3 flex items-center gap-3 text-foreground">{footer}</div> : null}
    </section>
  )
}

function Shortcuts({ items }: { items: Shortcut[] }) {
  return (
    <nav aria-label="Pintasan" className="grid grid-cols-4 gap-x-2 gap-y-3 md:grid-cols-8">
      {items.map((x) => (
        <Link key={x.label} {...(linkTo(x.to) as { to: string })} className="group flex min-h-11 flex-col items-center gap-1.5 rounded-xl text-center focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <span aria-hidden className="grid size-12 place-items-center rounded-xl bg-brand-tint text-primary transition-colors group-active:bg-brand-tint-strong"><x.icon className="size-5" /></span>
          <span className="text-xs leading-tight font-medium text-slate-700">{x.label}</span>
        </Link>
      ))}
    </nav>
  )
}

/** The three queues as chips (one list below, switched in place — no overlay, DEC-260). */
function MobileWork({ groups }: { groups: WorkGroup[] }) {
  const open = groups.map((g) => ({ ...g, items: g.items.filter((x) => x.n > 0) }))
  const firstOpen = Math.max(0, open.findIndex((g) => g.items.length > 0))
  const [pick, setPick] = useState<number | null>(null)
  const sel = pick ?? firstOpen
  const total = open.reduce((a, g) => a + g.items.length, 0)
  const g = open[sel]!
  return (
    <section aria-labelledby="kerja-m" className="flex flex-col gap-2.5">
      <h2 id="kerja-m" className="text-base font-semibold text-slate-900">Perlu dikerjakan</h2>
      {total === 0 ? (
        <p className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm text-safe">
          <CircleCheckIcon aria-hidden className="size-4" /> Semua beres. Mulai kiriman baru dari + Buat.
        </p>
      ) : (
        <>
          <div role="group" aria-label="Jenis antrean" className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
            {open.map((x, i) => {
              const n = x.items.reduce((a, it) => a + it.n, 0)
              const on = i === sel
              return (
                <button key={x.title} type="button" aria-pressed={on} onClick={() => setPick(i)} className={`flex h-11 shrink-0 items-center gap-1 rounded-full border px-2.5 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${on ? "border-primary bg-primary text-white" : "border-slate-200 bg-white text-slate-700 active:bg-slate-100"}`}>
                  <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${on ? "bg-white" : GROUP_DOT[x.tone]}`} />
                  {x.title === "Menunggu orang lain" ? (
                    <>
                      Menunggu<span className="sr-only"> orang lain</span>
                    </>
                  ) : (
                    x.title
                  )}
                  <span className={`rounded-full px-1.5 text-xs tabular-nums ${on ? "bg-white/20" : GROUP_TILE[x.tone]}`}>{nf.format(n)}</span>
                </button>
              )
            })}
          </div>
          {g.items.length === 0 ? (
            <p className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-muted-foreground">Tidak ada</p>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
              {g.items.map((x) => (
                <li key={x.label}>
                  <Link {...(linkTo(x.to) as { to: string })} className="flex min-h-16 items-center gap-3 px-4 active:bg-slate-50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none">
                    <span aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-xl ${GROUP_TILE[g.tone]}`}><g.icon className="size-4" /></span>
                    <span className="min-w-0 flex-1 text-sm text-slate-800">{x.label}</span>
                    <span className={`text-lg font-semibold tabular-nums ${GROUP_TEXT[g.tone]}`}>{nf.format(x.n)}</span>
                    <ChevronRightIcon aria-hidden className="size-4 text-slate-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

type RailItem = { icon: LucideIcon; label: string; value: string; to?: string; warn?: boolean }

/** Swipeable figure cards (scroll-snap, no carousel library). */
function FigureRail({ label, items }: { label: string; items: RailItem[] }) {
  return (
    <section aria-label={label} className="-mx-4">
      <h2 className="px-4 pb-2 text-base font-semibold text-slate-900">{label}</h2>
      <ul className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto scroll-px-4 px-4 pb-1">
        {items.map((x) => {
          const body = (
            <>
              <span aria-hidden className={`grid size-8 place-items-center rounded-lg ${x.warn ? "bg-warn-bg text-warn" : "bg-brand-tint text-primary"}`}><x.icon className="size-4" /></span>
              <span className="mt-2.5 block text-xs text-muted-foreground">{x.label}</span>
              <span className={`mt-0.5 block truncate text-lg font-bold tabular-nums ${x.warn ? "text-warn" : "text-slate-950"}`}>{x.value}</span>
            </>
          )
          const cls = "block h-full w-36 rounded-xl border border-slate-200 bg-card p-3"
          return (
            <li key={x.label} className="shrink-0 snap-start">
              {x.to ? <Link {...(figureLink(x.to) as { to: string })} className={`${cls} active:bg-slate-50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none`}>{body}</Link> : <div className={cls}>{body}</div>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
