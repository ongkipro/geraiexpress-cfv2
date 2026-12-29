import { paramsOf, periodFromParams, previousOf, rangeLabel, wibStartMs, type Period } from "@gx/domain/period"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { ArrowRightIcon, BanknoteIcon, ChartColumnIcon, CircleCheckIcon, GaugeIcon, HistoryIcon, PackageIcon, PieChartIcon, ReceiptIcon, TrophyIcon, WalletIcon } from "lucide-react"
import { CourierLogo } from "../../components/admin/courier-logo"
import { DataTableShell } from "../../components/admin/data-table"
import { LazyBarChart } from "../../components/admin/lazy-bar-chart"
import { LinkButton } from "../../components/admin/link-button"
import { EmptyState, ErrorState, LoadingState, PageHeader, PartDot, SectionCard, ShareBar, SplitBar, StatusBadge } from "../../components/admin/page"
import { readTime } from "../../components/balance-advice"
import { PeriodFilter } from "../../components/period-filter/period-filter"
import { useIsMobile } from "../../hooks/use-mobile"
import { useWibDay } from "../../hooks/use-wib-day"
import { courierLabel, statusLabel } from "../../lib/status"
import { pct } from "../../lib/trend"
import { wibClock } from "../../lib/utils"
import { useWorkspace } from "../../shell/workspace"
import { rp } from "../kasir/quote-panel"
import { CHANNEL, nf, OWNER_SHORTCUTS, statusTone, ownerWork, bucketLabel, shownPeriod, useDashboard } from "./types"
import { PaymentBadge, WorkCard, FirstShipmentCard, Figures, Figure, ChartCard, MobileHero, Shortcuts, MobileWork, FigureRail, RefreshFailed } from "./work-cards"

export function OwnerDashboard() {
  const search = useSearch({ strict: false }) as { periode?: string; dari?: string; sampai?: string }
  const navigate = useNavigate()
  const asked = periodFromParams(search, wibStartMs(useWibDay()))
  const { data, fresh, error, refreshFailed, loading, retry, retrying, loadedAt } = useDashboard(paramsOf(asked))
  const period = shownPeriod(asked, data, fresh)
  const phone = useIsMobile()
  const w = useWorkspace()
  const setPeriod = (p: Period) => void navigate({ to: "/", search: paramsOf(p) as never })
  const header = (
    <PageHeader title="Beranda" description={loading ? "Memperbarui…" : loadedAt ? `Diperbarui ${wibClock(loadedAt)} WIB` : undefined}>
      {/* No `Buat Kiriman` here (owner 2026-12-08): the sidebar and the phone `+` already start a shipment. */}
      <PeriodFilter value={period} onChange={setPeriod} />
    </PageHeader>
  )
  // Phones: the compact header (with the period control) is the first child in the loading and the loaded tree alike,
  // so React keeps the same PeriodFilter instance — an open period list is not torn down when the data arrives.
  const hero = () => (
    <MobileHero
      greeting={`Halo, ${w.user.name}`}
      tenant={`${w.tenant.name}${loadedAt ? ` · Diperbarui ${wibClock(loadedAt)}` : ""}`}
      footer={<PeriodFilter value={period} onChange={setPeriod} />}
    />
  )
  if (error) return <div>{header}<ErrorState message={error} onRetry={retry} pending={retrying} /></div>
  if (!data || data.kind !== "owner") {
    if (phone) return <div className="flex flex-col gap-4">{hero()}<LoadingState label="Memuat beranda" rows={4} /></div>
    return <div>{header}<LoadingState label="Memuat beranda" rows={4} /></div>
  }
  const stale = refreshFailed ? <RefreshFailed at={loadedAt} retrying={retrying} onRetry={retry} /> : null
  const d = data.data
  const k = d.kpi
  // Same wording as Keuangan: a sum that is not known yet is never shown as Rp0.
  const estLaba = k.estimated_margin_idr === null ? "—" : rp(k.estimated_margin_idr)
  const labaKas = k.cash_profit_idr === null ? "Menunggu" : rp(k.cash_profit_idr)
  const pendingInv = k.cashProfitPending ? `${nf.format(k.cashProfitPending)} INV belum direkonsiliasi` : ""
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
    `Tunai ${rp(k.paidByMethod.tunai)}`,
    `QRIS ${rp(k.paidByMethod.qris)}`,
    `Transfer ${rp(k.paidByMethod.transfer)}`,
    ...(k.paidByMethod.deposit ? [`Deposit ${rp(k.paidByMethod.deposit)}`] : []),
  ].join(" · ")
  const rest = (
    <>
      <ChartCard
        description={period.granularity === "hour" ? "Per jam" : period.granularity === "day" ? "Per hari" : "Per minggu"}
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
          height={phone ? 196 : 240}
          unit={period.granularity === "hour" ? "jam" : period.granularity === "day" ? "hari" : "minggu"}
        />}
      </ChartCard>
      <div className="grid gap-4 md:gap-5 2xl:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)]">
        <SectionCard
          id="riwayat"
          icon={HistoryIcon}
          title="Riwayat pengiriman"
          // The server sends the 10 newest (`analytics/queries.ts`).
          description={d.recent.length === 10 ? "10 terbaru di periode ini" : undefined}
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
              { key: "kurir", header: "Ekspedisi", cell: (r) => <>{courierLabel(r.courier)}{/* Below 56rem of card the Penerima column is hidden. */}<span className="block max-w-36 text-xs whitespace-normal text-muted-foreground @[56rem]:hidden">{r.recipient ?? "—"}</span></> },
              { key: "penerima", header: "Penerima", cell: (r) => r.recipient ?? "—", wide: true, wrap: true },
              { key: "tagihan", header: "Tagihan", align: "right", cell: (r) => rp(r.due) },
              { key: "bayar", header: "Pembayaran", cell: (r) => <PaymentBadge payment={r.payment} method={r.method} /> },
              { key: "status", header: "Status", wrap: true, cell: (r) => <StatusBadge tone={statusTone(r.status)} className="h-auto max-w-44 py-0.5 text-left leading-snug whitespace-normal">{statusLabel(r.status)}</StatusBadge> },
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
        <SectionCard id="kurir" icon={GaugeIcon} title="Performa ekspedisi" flush>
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
                  <span className="flex min-w-36 flex-col gap-1.5 font-medium">
                    <span className="inline-flex items-center gap-2">
                      <CourierLogo code={c.courier} name={courierLabel(c.courier)} decorative size="sm" />
                      <span>{courierLabel(c.courier)}</span>
                    </span>
                    <SplitBar total={c.shipments} parts={[{ value: c.delivered, tone: "safe" }, { value: c.rts, tone: "violet" }]} />
                  </span>
                ),
              },
              { key: "paket", header: "Paket", align: "right", cell: (c) => nf.format(c.shipments) },
              { key: "laba", header: "Estimasi Laba", align: "right", cell: (c) => rp(c.estimated_margin_idr) },
              { key: "terkirim", header: <><PartDot tone="safe" />Terkirim</>, align: "right", cell: (c) => nf.format(c.delivered) },
              { key: "retur", header: <><PartDot tone="violet" />Retur</>, align: "right", cell: (c) => (c.shipments ? `${((c.rts / c.shipments) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "—") },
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
                <SplitBar total={c.shipments} parts={[{ value: c.delivered, tone: "safe" }, { value: c.rts, tone: "violet" }]} />
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                  <span>Estimasi Laba {rp(c.estimated_margin_idr)}</span>
                  <span><PartDot tone="safe" />Terkirim {nf.format(c.delivered)}</span>
                  <span><PartDot tone="violet" />Retur {c.shipments ? `${((c.rts / c.shipments) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "—"}</span>
                </div>
              </div>
            )}
          />
        </SectionCard>
      </div>
      <div className="grid gap-4 md:grid-cols-2 md:gap-5">
        <SectionCard id="top" icon={TrophyIcon} title="Pengirim teratas">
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
        <SectionCard id="sumber" icon={PieChartIcon} title="Sumber order">
          {d.sources.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada kiriman pada periode ini.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {d.sources.map((s) => (
                <ShareBar key={s.channel} label={CHANNEL[s.channel] ?? "Saluran lain"} value={s.shipments} total={Math.max(1, k.shipments)} suffix={`${nf.format(s.shipments)} paket`} />
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </>
  )
  if (phone) {
    const mobilePaidFooter = [
      k.paidByMethod.tunai ? "Tunai" : "",
      k.paidByMethod.qris ? "QRIS" : "",
      k.paidByMethod.transfer ? "Transfer" : "",
      k.paidByMethod.deposit ? "Deposit" : "",
    ].filter(Boolean).join(" / ") || "Belum ada pembayaran"
    return (
      <div className={`flex flex-col gap-4 ${loading ? "opacity-75 transition-opacity" : ""}`}>
        {hero()}
        {stale}
        {showWork ? <MobileWork groups={work} /> : null}
        {first ? <FirstShipmentCard data={first} /> : null}
        <FigureRail
          label="Ringkasan periode"
          primary={[
            { icon: PackageIcon, label: "Kiriman", value: `${nf.format(k.shipments)} paket`, trend: shipTrend === null ? null : { value: shipTrend, label: vs }, footer: `Non-COD ${nf.format(k.nonCod)} · COD ${nf.format(k.cod)}`, to: inPeriod("/kiriman?terbit=1") },
            { icon: BanknoteIcon, tone: "safe", label: "Tercatat dibayar", value: rp(k.paidIdr), trend: paidTrend === null ? null : { value: paidTrend, label: vs }, footer: mobilePaidFooter, to: inPeriod("/keuangan?tab=aktivitas") },
          ]}
          items={[
            { icon: ReceiptIcon, label: "Belum dibayar", value: rp(k.unpaidIdr), to: k.unpaidCount ? inPeriod("/kiriman?tab=belum-dibayar&terbit=1") : undefined, warn: k.unpaidCount > 0 },
            { icon: WalletIcon, label: "Saldo aman", value: k.balance.safe_balance_idr === null ? "Belum sinkron" : rp(k.balance.safe_balance_idr), to: "/keuangan", unavailable: k.balance.safe_balance_idr === null },
            { icon: ChartColumnIcon, label: "Estimasi Laba", value: estLaba, to: inPeriod("/keuangan?tab=laba") },
            { icon: CircleCheckIcon, tone: "safe", label: "Laba Kas", value: labaKas, to: inPeriod("/keuangan?tab=laba"), unavailable: k.cash_profit_idr === null, footer: pendingInv },
          ]}
        />
        <Shortcuts items={OWNER_SHORTCUTS} />
        {rest}
      </div>
    )
  }
  return (
    <div className={`flex flex-col gap-4 md:gap-5 ${loading ? "opacity-75 transition-opacity" : ""}`}>
      {header}
      {stale}
      {showWork ? <WorkCard groups={work} /> : null}
      {first ? <FirstShipmentCard data={first} /> : null}
      {/* DEC-276: one row of linked figures (Jurnal clickable summary), not tiles. Estimasi Laba and Laba Kas stay two
          separate figures, never summed. */}
      <Figures
        label="Ringkasan periode"
        primary={
          <>
            <Figure tier="primary" icon={PackageIcon} label="Kiriman" value={`${nf.format(k.shipments)} paket`} trend={shipTrend === null ? null : { value: shipTrend, label: vs }} footer={`${shipTrend === null ? "" : `${vs} · `}Non-COD ${nf.format(k.nonCod)} · COD ${nf.format(k.cod)}`} to={inPeriod("/kiriman?terbit=1")} />
            <Figure tier="primary" icon={BanknoteIcon} tone="safe" label="Tercatat dibayar" value={rp(k.paidIdr)} trend={paidTrend === null ? null : { value: paidTrend, label: vs }} footer={paidFooter} to={inPeriod("/keuangan?tab=aktivitas")} />
          </>
        }
      >
        <Figure icon={ReceiptIcon} label="Belum dibayar" value={rp(k.unpaidIdr)} footer={`${nf.format(k.unpaidCount)} INV di periode ini`} to={k.unpaidCount ? inPeriod("/kiriman?tab=belum-dibayar&terbit=1") : undefined} warn={k.unpaidCount > 0} />
        <Figure
          icon={WalletIcon} label="Saldo Mengantar aman"
          value={k.balance.safe_balance_idr === null ? "Belum sinkron" : rp(k.balance.safe_balance_idr)}
          unavailable={k.balance.safe_balance_idr === null}
          footer={k.balance.synced_balance_idr === null ? "Aktif setelah Keuangan tersambung" : `Saldo ${rp(k.balance.synced_balance_idr)} − retur ${rp(k.balance.reserve_idr)}${k.balance.syncedAt ? ` · dicek ${readTime(k.balance.syncedAt)}` : ""}`}
          to="/keuangan"
        />
        <Figure icon={ChartColumnIcon} label="Estimasi Laba" value={estLaba} footer="Selisih tarif saat resi terbit" to={inPeriod("/keuangan?tab=laba")} />
        <Figure icon={CircleCheckIcon} tone="safe" label="Laba Kas" value={labaKas} unavailable={k.cash_profit_idr === null} footer={[pendingInv, k.cashProfitReturned ? `${nf.format(k.cashProfitReturned)} COD retur, hilang, atau batal` : ""].filter(Boolean).join(" · ") || "Setelah ongkir retur dan penyesuaian"} to={inPeriod("/keuangan?tab=laba")} />
      </Figures>
      {rest}
    </div>
  )
}
