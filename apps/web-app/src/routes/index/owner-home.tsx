import { paramsOf, periodFromParams, previousOf, rangeLabel, wibStartMs, type Period } from "@gx/domain/period"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { BanknoteIcon, ChartColumnIcon, CircleCheckIcon, PackageIcon, ReceiptIcon, WalletIcon } from "lucide-react"
import { ErrorState, LoadingState, PageHeader } from "../../components/admin/page"
import { readTime } from "../../components/balance-advice"
import { PeriodFilter } from "../../components/period-filter/period-filter"
import { useIsMobile } from "../../hooks/use-mobile"
import { useWibDay } from "../../hooks/use-wib-day"
import { pct } from "../../lib/trend"
import { wibClock } from "../../lib/utils"
import { useWorkspace } from "../../shell/workspace"
import { rp } from "../kasir/quote-panel"
import { Insights } from "./insights"
import { nf, OWNER_SHORTCUTS, ownerWork, shownPeriod, useDashboard } from "./types"
import { WorkCard, FirstShipmentCard, Figures, Figure, MobileHero, Shortcuts, MobileWork, FigureRail, RefreshFailed } from "./work-cards"

export function OwnerDashboard() {
  const search = useSearch({ strict: false }) as { periode?: string; dari?: string; sampai?: string }
  const navigate = useNavigate()
  const asked = periodFromParams(search, wibStartMs(useWibDay()))
  const { data, fresh, error, refreshFailed, loading, retry, retrying, loadedAt } = useDashboard(paramsOf(asked))
  const chosen = shownPeriod(asked, data, fresh)
  const phone = useIsMobile()
  const w = useWorkspace()
  const setPeriod = (p: Period) => void navigate({ to: "/", search: paramsOf(p) as never })
  const header = (
    <PageHeader pinned title="Beranda" description={loading ? "Memperbarui…" : loadedAt ? `Diperbarui ${wibClock(loadedAt)} WIB` : undefined}>
      {/* No `Buat Kiriman` here (owner 2026-12-08): the sidebar and the phone `+` already start a shipment. */}
      <PeriodFilter value={chosen} onChange={setPeriod} />
    </PageHeader>
  )
  // Phones: the compact header (with the period control) is the first child in the loading and the loaded tree alike,
  // so React keeps the same PeriodFilter instance — an open period list is not torn down when the data arrives.
  const hero = () => (
    <MobileHero
      greeting={`Halo, ${w.user.name}`}
      tenant={`${w.tenant.name}${loadedAt ? ` · Diperbarui ${wibClock(loadedAt)}` : ""}`}
      footer={<PeriodFilter value={chosen} onChange={setPeriod} />}
    />
  )
  if (error) return <div>{header}<ErrorState message={error} onRetry={retry} pending={retrying} /></div>
  if (!data || data.kind !== "owner") {
    if (phone) return <div className="flex flex-col gap-4">{hero()}<LoadingState label="Memuat beranda" rows={4} /></div>
    return <div>{header}<LoadingState label="Memuat beranda" rows={4} /></div>
  }
  const stale = refreshFailed ? <RefreshFailed at={loadedAt} retrying={retrying} onRetry={retry} /> : null
  const d = data.data
  // While another period loads, the figures on screen keep the dates they belong to.
  const period = data.period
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
  const rest = <Insights data={d} period={period} senders={d.topSenders} links />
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
