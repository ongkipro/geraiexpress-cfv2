import { paramsOf, periodFromParams, previousOf, rangeLabel, wibStartMs, type Period } from "@gx/domain/period"
import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { ArrowLeftIcon, BanknoteIcon, ChartColumnIcon, CircleCheckIcon, PackageIcon, ReceiptIcon, WalletIcon } from "lucide-react"
import { LinkButton } from "@shared/components/admin/link-button"
import { ErrorState, LoadingState, PageHeader, StatusBadge } from "@shared/components/admin/page"
import { PeriodFilter } from "@shared/components/period-filter/period-filter"
import { useWibDay } from "@shared/hooks/use-wib-day"
import { pct } from "@shared/lib/trend"
import { wibClock } from "@shared/lib/utils"
import { rp } from "@shared/routes/kasir/quote-model"
import { nf, ownerWork, type OwnerData } from "@shared/routes/index/types"
import { Insights } from "@shared/routes/index/insights"
import { Figure, Figures, WorkCard } from "@shared/routes/index/work-cards"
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

/** `Dashboard Gerai` (DEC-382): what the gerai owner sees on Beranda, for Super Admin, read only and audited. */
export function DashboardGeraiPage() {
  const { slug } = useParams({ strict: false }) as { slug: string }
  const search = useSearch({ strict: false }) as { periode?: string; dari?: string; sampai?: string }
  const navigate = useNavigate()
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
      <Insights data={d} period={period} />
    </div>
  )
}
