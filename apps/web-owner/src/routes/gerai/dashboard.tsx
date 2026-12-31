import { paramsOf, periodFromParams, previousOf, rangeLabel, wibStartMs, type Period } from "@gx/domain/period"
import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { ArrowLeftIcon, BanknoteIcon, ChartColumnIcon, CircleCheckIcon, GaugeIcon, HistoryIcon, PackageIcon, PieChartIcon, ReceiptIcon, WalletIcon } from "lucide-react"
import { CourierLogo } from "@shared/components/admin/courier-logo"
import { DataTableShell } from "@shared/components/admin/data-table"
import { LazyBarChart } from "@shared/components/admin/lazy-bar-chart"
import { LinkButton } from "@shared/components/admin/link-button"
import { EmptyState, ErrorState, LoadingState, PageHeader, PartDot, SectionCard, ShareBar, SplitBar, StatusBadge } from "@shared/components/admin/page"
import { PeriodFilter } from "@shared/components/period-filter/period-filter"
import { useIsMobile } from "@shared/hooks/use-mobile"
import { useWibDay } from "@shared/hooks/use-wib-day"
import { courierLabel, statusLabel } from "@shared/lib/status"
import { pct } from "@shared/lib/trend"
import { wibClock } from "@shared/lib/utils"
import { rp } from "@shared/routes/kasir/quote-model"
import { bucketLabel, CHANNEL, nf, ownerWork, statusTone, type OwnerData } from "@shared/routes/index/types"
import { ChartCard, Figure, Figures, PaymentBadge, WorkCard } from "@shared/routes/index/work-cards"
import { ReloadFailed } from "../../components/page"
import { useApi } from "../../lib/use-api"

interface Answer {
  name: string
  slug: string
  period: Period
  readAt: number
  /** The gerai's own Beranda without the names of its customers. */
  data: Omit<OwnerData, "topSenders" | "recent"> & { recent: Array<Omit<OwnerData["recent"][number], "recipient">> }
}

const returRate = (rts: number, all: number) => (all ? `${((rts / all) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "—")

/** `Dashboard Gerai` (DEC-382): what the gerai owner sees on Beranda, for Super Admin, read only and audited. */
export function DashboardGeraiPage() {
  const { slug } = useParams({ strict: false }) as { slug: string }
  const search = useSearch({ strict: false }) as { periode?: string; dari?: string; sampai?: string }
  const navigate = useNavigate()
  const phone = useIsMobile()
  const asked = periodFromParams(search, wibStartMs(useWibDay()))
  const { data, error, loading, reload } = useApi<Answer>(`/gerai/${encodeURIComponent(slug)}/dashboard?${new URLSearchParams(paramsOf(asked)).toString()}`)
  const period = data?.period ?? asked
  const header = (
    <PageHeader
      title={data ? data.name : `Gerai ${slug}`}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <StatusBadge tone="primary">Hanya lihat</StatusBadge>
          {data ? <span>Dibaca {wibClock(data.readAt)} WIB</span> : null}
        </span>
      }
    >
      <LinkButton variant="outline" to="/gerai/$slug" params={{ slug } as never}>
        <ArrowLeftIcon aria-hidden /> Detail Gerai
      </LinkButton>
      <PeriodFilter value={period} onChange={(p) => void navigate({ to: "/gerai/$slug/dashboard", params: { slug }, search: paramsOf(p) } as never)} />
    </PageHeader>
  )
  if (!data) return <div className="flex flex-col gap-4">{header}{loading ? <LoadingState label="Memuat dashboard gerai" rows={4} /> : <ErrorState message={error ?? "Dashboard gerai tidak dapat dimuat."} onRetry={reload} />}</div>
  const d = data.data
  const k = d.kpi
  const vs = `vs ${rangeLabel(previousOf(period))}`
  const shipTrend = pct(k.shipments, k.shipmentsPrev)
  const paidTrend = pct(k.paidIdr, k.paidPrevIdr)
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      {header}
      <ReloadFailed error={error} onRetry={reload} />
      <WorkCard groups={ownerWork(d.actions)} readOnly />
      <Figures
        label="Ringkasan periode"
        primary={
          <>
            <Figure tier="primary" icon={PackageIcon} label="Kiriman" value={`${nf.format(k.shipments)} paket`} trend={shipTrend === null ? null : { value: shipTrend, label: vs }} footer={`Non-COD ${nf.format(k.nonCod)} · COD ${nf.format(k.cod)}`} />
            <Figure tier="primary" icon={BanknoteIcon} tone="safe" label="Tercatat dibayar" value={rp(k.paidIdr)} trend={paidTrend === null ? null : { value: paidTrend, label: vs }} footer={`Tunai ${rp(k.paidByMethod.tunai)} · QRIS ${rp(k.paidByMethod.qris)} · Transfer ${rp(k.paidByMethod.transfer)}`} />
          </>
        }
      >
        <Figure icon={ReceiptIcon} label="Belum dibayar" value={rp(k.unpaidIdr)} footer={`${nf.format(k.unpaidCount)} INV di periode ini`} warn={k.unpaidCount > 0} />
        <Figure
          icon={WalletIcon}
          label="Saldo Mengantar aman"
          value={k.balance.safe_balance_idr === null ? "Belum sinkron" : rp(k.balance.safe_balance_idr)}
          unavailable={k.balance.safe_balance_idr === null}
          footer={k.balance.synced_balance_idr === null ? undefined : `Saldo ${rp(k.balance.synced_balance_idr)} − retur ${rp(k.balance.reserve_idr)}`}
        />
        <Figure icon={ChartColumnIcon} label="Estimasi Laba" value={k.estimated_margin_idr === null ? "—" : rp(k.estimated_margin_idr)} footer="Selisih tarif saat resi terbit" />
        <Figure icon={CircleCheckIcon} tone="safe" label="Laba Kas" value={k.cash_profit_idr === null ? "Menunggu" : rp(k.cash_profit_idr)} unavailable={k.cash_profit_idr === null} footer={k.cashProfitPending ? `${nf.format(k.cashProfitPending)} INV belum direkonsiliasi` : undefined} />
      </Figures>
      <ChartCard description={period.granularity === "hour" ? "Per jam" : period.granularity === "day" ? "Per hari" : "Per minggu"}>
        {k.shipments === 0 ? (
          <EmptyState icon={ChartColumnIcon} title="Belum ada kiriman pada periode ini" body="Pilih periode lain untuk melihat kiriman sebelumnya." />
        ) : (
          <LazyBarChart
            data={d.chart}
            xKey="bucket"
            stacked
            series={[{ key: "nonCod", label: "Non-COD", color: "var(--chart-1)" }, { key: "cod", label: "COD", color: "var(--chart-2)" }]}
            xLabel={(b) => bucketLabel(period, String(b))}
            caption={`Jumlah kiriman Non-COD dan COD ${rangeLabel(period)}`}
            height={phone ? 196 : 240}
            unit={period.granularity === "hour" ? "jam" : period.granularity === "day" ? "hari" : "minggu"}
          />
        )}
      </ChartCard>
      <div className="grid items-start gap-4 md:gap-5 xl:grid-cols-2">
        <SectionCard icon={GaugeIcon} title="Performa ekspedisi" flush>
          <DataTableShell
            bare
            caption="Performa ekspedisi"
            rows={d.couriers}
            rowKey={(c) => c.courier}
            empty={<EmptyState icon={GaugeIcon} title="Belum ada kiriman" body="Muncul setelah ada resi pada periode ini." />}
            columns={[
              {
                key: "kurir",
                header: "Kurir",
                cell: (c) => (
                  <span className="flex min-w-36 flex-col gap-1.5 font-medium">
                    <span className="inline-flex items-center gap-2"><CourierLogo code={c.courier} name={courierLabel(c.courier)} decorative size="sm" />{courierLabel(c.courier)}</span>
                    <SplitBar total={c.shipments} parts={[{ value: c.delivered, tone: "safe" }, { value: c.rts, tone: "violet" }]} />
                  </span>
                ),
              },
              { key: "paket", header: "Paket", align: "right", cell: (c) => nf.format(c.shipments) },
              { key: "terkirim", header: <><PartDot tone="safe" />Terkirim</>, align: "right", cell: (c) => nf.format(c.delivered) },
              { key: "retur", header: <><PartDot tone="violet" />Retur</>, align: "right", cell: (c) => returRate(c.rts, c.shipments) },
            ]}
            mobile={(c) => (
              <div className="flex flex-col gap-1.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-medium"><CourierLogo code={c.courier} name={courierLabel(c.courier)} decorative size="sm" />{courierLabel(c.courier)}</span>
                  <span className="font-semibold tabular-nums">{nf.format(c.shipments)} paket</span>
                </div>
                <SplitBar total={c.shipments} parts={[{ value: c.delivered, tone: "safe" }, { value: c.rts, tone: "violet" }]} />
                <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
                  <span><PartDot tone="safe" />Terkirim {nf.format(c.delivered)}</span>
                  <span><PartDot tone="violet" />Retur {returRate(c.rts, c.shipments)}</span>
                </div>
              </div>
            )}
          />
        </SectionCard>
        <SectionCard icon={HistoryIcon} title="Kiriman terbaru" flush>
          <DataTableShell
            bare
            caption="Kiriman terbaru"
            rows={d.recent}
            rowKey={(r) => r.slug}
            empty={<EmptyState icon={PackageIcon} title="Belum ada kiriman" body="Muncul setelah ada resi pada periode ini." />}
            columns={[
              { key: "inv", header: "INV", cell: (r) => <span className="font-medium tabular-nums">INV {r.slug.toUpperCase()}</span> },
              { key: "kurir", header: "Ekspedisi", cell: (r) => courierLabel(r.courier) },
              { key: "tagihan", header: "Tagihan", align: "right", cell: (r) => rp(r.due) },
              { key: "bayar", header: "Pembayaran", cell: (r) => <PaymentBadge payment={r.payment} method={r.method} /> },
              { key: "status", header: "Status", cell: (r) => <StatusBadge tone={statusTone(r.status)} className="whitespace-nowrap">{statusLabel(r.status)}</StatusBadge> },
            ]}
            mobile={(r) => (
              <div className="flex flex-col gap-1.5 text-sm">
                <span className="flex items-center justify-between gap-2 font-medium tabular-nums"><span>INV {r.slug.toUpperCase()}</span><span>{rp(r.due)}</span></span>
                <span className="text-muted-foreground">{courierLabel(r.courier)}</span>
                <span className="flex flex-wrap gap-2"><PaymentBadge payment={r.payment} method={r.method} /><StatusBadge tone={statusTone(r.status)}>{statusLabel(r.status)}</StatusBadge></span>
              </div>
            )}
          />
        </SectionCard>
      </div>
      {d.sources.length ? (
        <SectionCard icon={PieChartIcon} title="Sumber order">
          <div className="flex flex-col gap-4">
            {d.sources.map((s) => <ShareBar key={s.channel} label={CHANNEL[s.channel] ?? "Saluran lain"} value={s.shipments} total={Math.max(1, k.shipments)} suffix={`${nf.format(s.shipments)} paket`} />)}
          </div>
        </SectionCard>
      ) : null}
    </div>
  )
}
