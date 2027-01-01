import { paramsOf, previousOf, rangeLabel, type Period } from "@gx/domain/period"
import { Link } from "@tanstack/react-router"
import { ArrowRightIcon, ChartColumnIcon, ClockIcon, GaugeIcon, HistoryIcon, MapPinIcon, PackageIcon, PackageSearchIcon, PieChartIcon, TrophyIcon, type LucideIcon } from "lucide-react"
import { useState } from "react"
import { CourierLogo } from "../../components/admin/courier-logo"
import { DataTableShell } from "../../components/admin/data-table"
import { LazyBarChart } from "../../components/admin/lazy-bar-chart"
import { LinkButton } from "../../components/admin/link-button"
import { EmptyState, PartDot, SectionCard, ShareBar, SplitBar, StatusBadge, type StatusTone } from "../../components/admin/page"
import { Button } from "../../components/ui/button"
import { useIsMobile } from "../../hooks/use-mobile"
import { courierLabel, statusLabel } from "../../lib/status"
import { rp } from "../kasir/quote-model"
import { bucketLabel, CHANNEL, nf, parcelPlaces, peakHours, statusTone, wholePct, type OwnerData } from "./types"
import { ChartCard, PaymentBadge } from "./work-cards"

/** Rows shown before `Lihat semua`. */
const FEW = 5
const rate = (part: number, all: number) => (all ? `${((part / all) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "—")

/**
 * Beranda below the figures (TASK-902): chart with the period before, where the parcels are, the busy hours, couriers,
 * senders, destinations, channels, newest parcels. `Dashboard Gerai` in the console shows the same without names and links.
 */
export function Insights({ data: d, period, senders, links }: { data: Omit<OwnerData, "topSenders" | "recent"> & { recent: Array<Omit<OwnerData["recent"][number], "recipient"> & { recipient?: string | null }> }; period: Period; senders?: OwnerData["topSenders"]; links?: boolean }) {
  const phone = useIsMobile()
  const [allCouriers, setAllCouriers] = useState(false)
  const unit = period.granularity === "hour" ? "jam" : period.granularity === "day" ? "hari" : "minggu"
  const total = d.kpi.shipments
  const chart = (
    <ChartCard description={`Per ${unit}`} className="md:col-span-2">
      {total === 0 ? (
        <EmptyState icon={ChartColumnIcon} title="Belum ada kiriman pada periode ini" body="Pilih periode lain untuk melihat kiriman sebelumnya." />
      ) : (
        <LazyBarChart
          data={d.chart}
          xKey="bucket"
          stacked
          series={[
            { key: "nonCod", label: "Non-COD", color: "var(--chart-1)" },
            { key: "cod", label: "COD", color: "var(--chart-2)" },
          ]}
          compare={{ key: "prev", label: "Periode lalu" }}
          xLabel={(b) => bucketLabel(period, String(b))}
          caption={`Jumlah kiriman Non-COD dan COD ${rangeLabel(period)}, dibandingkan dengan ${rangeLabel(previousOf(period))}`}
          height={phone ? 196 : 240}
          unit={unit}
        />
      )}
    </ChartCard>
  )
  if (total === 0) return <div className="grid">{chart}</div>
  const busy = period.granularity !== "hour"
  const couriers = allCouriers ? d.couriers : d.couriers.slice(0, FEW)
  const ret = (c: OwnerData["couriers"][number]) => rate(c.rts, c.shipments)
  const logo = (c: OwnerData["couriers"][number]) => (
    <span className="inline-flex items-center gap-2 font-medium">
      <CourierLogo code={c.courier} name={courierLabel(c.courier)} decorative size="sm" />
      <span>{courierLabel(c.courier)}</span>
    </span>
  )
  const split = (c: OwnerData["couriers"][number]) => <SplitBar total={c.shipments} parts={[{ value: c.delivered, tone: "safe" }, { value: c.rts, tone: "violet" }]} />
  const recent = d.recent.slice(0, FEW)
  return (
    <div className="grid gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
      {chart}
      <Places statuses={d.statuses} total={total} wide={!busy} />
      {busy ? <BusyHours hours={d.hours} /> : null}
      <SectionCard id="kurir" icon={GaugeIcon} title="Performa ekspedisi" flush className={`md:col-span-2 ${busy ? "" : "xl:col-span-3"}`}>
        <DataTableShell
          bare
          caption="Performa ekspedisi"
          rows={couriers}
          rowKey={(c) => c.courier}
          columns={[
            { key: "kurir", header: "Kurir", cell: (c) => <span className="flex min-w-36 flex-col gap-1.5">{logo(c)}{split(c)}</span> },
            { key: "paket", header: "Paket", align: "right", cell: (c) => nf.format(c.shipments) },
            { key: "laba", header: "Estimasi Laba", align: "right", cell: (c) => rp(c.estimated_margin_idr) },
            { key: "terkirim", header: <><PartDot tone="safe" />Terkirim</>, align: "right", cell: (c) => nf.format(c.delivered) },
            { key: "retur", header: <><PartDot tone="violet" />Retur</>, align: "right", cell: ret },
          ]}
          mobile={(c) => (
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                {logo(c)}
                <span className="font-semibold tabular-nums">{nf.format(c.shipments)} paket</span>
              </div>
              {split(c)}
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                <span>Estimasi Laba {rp(c.estimated_margin_idr)}</span>
                <span><PartDot tone="safe" />Terkirim {nf.format(c.delivered)}</span>
                <span><PartDot tone="violet" />Retur {ret(c)}</span>
              </div>
            </div>
          )}
        />
        {d.couriers.length > FEW ? (
          <div className="border-t border-slate-200/70 p-2">
            <Button type="button" variant="ghost" aria-expanded={allCouriers} onClick={() => setAllCouriers((v) => !v)} className="h-11 w-full text-primary md:h-9">
              {allCouriers ? "Tampilkan 5 teratas" : `Lihat semua ${nf.format(d.couriers.length)} ekspedisi`}
            </Button>
          </div>
        ) : null}
      </SectionCard>
      <Ranking id="tujuan" icon={MapPinIcon} title="Tujuan teratas" rows={d.cities.map((c) => ({ key: c.city, label: c.city, n: c.shipments }))} empty="Kota tujuan belum terbaca." />
      {senders ? <Ranking id="top" icon={TrophyIcon} title="Pengirim teratas" rows={senders.map((s) => ({ key: s.id, label: s.name, n: s.shipments }))} empty="Belum ada pengirim pada periode ini." /> : null}
      <SectionCard id="sumber" icon={PieChartIcon} title="Sumber order" className={senders ? "md:max-xl:col-span-2" : "xl:col-span-2"}>
        <div className="flex flex-col gap-4">
          {d.sources.map((s) => (
            <ShareBar key={s.channel} label={CHANNEL[s.channel] ?? "Saluran lain"} value={s.shipments} total={total} suffix={`${nf.format(s.shipments)} paket · ${rate(s.shipments, total)}`} />
          ))}
        </div>
      </SectionCard>
      <SectionCard
        id="riwayat"
        icon={HistoryIcon}
        title="Riwayat pengiriman"
        inlineAction
        action={links ? <LinkButton variant="outline" size="sm" to="/kiriman" search={{ terbit: 1, ...paramsOf(period) } as never}>Semua <ArrowRightIcon aria-hidden data-icon="inline-end" /></LinkButton> : undefined}
        flush
        className="md:col-span-2 xl:col-span-3"
      >
        <DataTableShell
          bare
          caption="Riwayat pengiriman"
          rows={recent}
          rowKey={(r) => r.slug}
          empty={<EmptyState icon={PackageIcon} title="Belum ada kiriman" body="Muncul setelah ada resi pada periode ini." />}
          columns={[
            { key: "inv", header: "INV", cell: (r) => (links ? <Link to={`/kiriman/${r.slug}` as string} className="font-medium text-primary tabular-nums underline-offset-4 hover:underline">INV {r.slug.toUpperCase()}</Link> : <span className="font-medium tabular-nums">INV {r.slug.toUpperCase()}</span>) },
            // Below 56rem of card the Penerima column is hidden.
            { key: "kurir", header: "Ekspedisi", cell: (r) => <>{courierLabel(r.courier)}{links ? <span className="block max-w-36 text-xs whitespace-normal text-muted-foreground @[56rem]:hidden">{r.recipient ?? "—"}</span> : null}</> },
            ...(links ? [{ key: "penerima", header: "Penerima", cell: (r: (typeof recent)[number]) => r.recipient ?? "—", wide: true, wrap: true }] : []),
            { key: "tagihan", header: "Tagihan", align: "right", cell: (r) => rp(r.due) },
            { key: "bayar", header: "Pembayaran", cell: (r) => <PaymentBadge payment={r.payment} method={r.method} /> },
            { key: "status", header: "Status", cell: (r) => <StatusBadge tone={statusTone(r.status)} className="whitespace-nowrap">{statusLabel(r.status)}</StatusBadge> },
          ]}
          mobile={(r) => {
            const body = (
              <>
                <span className="flex items-center justify-between gap-2">
                  <span className={`font-medium tabular-nums ${links ? "text-primary" : ""}`}>INV {r.slug.toUpperCase()}</span>
                  <span className="tabular-nums">{rp(r.due)}</span>
                </span>
                <span className="text-muted-foreground">{courierLabel(r.courier)}{links ? ` · ${r.recipient ?? "—"}` : ""}</span>
                <span className="flex flex-wrap gap-2">
                  <PaymentBadge payment={r.payment} method={r.method} />
                  <StatusBadge tone={statusTone(r.status)}>{statusLabel(r.status)}</StatusBadge>
                </span>
              </>
            )
            return links ? <Link to={`/kiriman/${r.slug}` as string} className="flex flex-col gap-1.5 text-sm">{body}</Link> : <div className="flex flex-col gap-1.5 text-sm">{body}</div>
          }}
        />
      </SectionCard>
    </div>
  )
}

function Ranking({ id, icon, title, rows, empty }: { id: string; icon: LucideIcon; title: string; rows: Array<{ key: string; label: string; n: number }>; empty: string }) {
  return (
    <SectionCard id={id} icon={icon} title={title}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {rows.map((r, i) => <ShareBar key={r.key} label={`${i + 1}. ${r.label}`} value={r.n} total={rows[0]!.n} suffix={`${nf.format(r.n)} paket`} />)}
        </div>
      )}
    </SectionCard>
  )
}

/** The content takes the whole height of a card that stands beside a taller one. */
const FILL = "[&>[data-slot=card-content]]:grid [&>[data-slot=card-content]]:flex-1"

const RING: Record<StatusTone, string> = { safe: "stroke-safe", warn: "stroke-warn-fill", danger: "stroke-danger", violet: "stroke-violet", primary: "stroke-primary", muted: "stroke-slate-300" }

/** Where the parcels of the period are now: a ring for the eye, every count in words beside it. */
function Places({ statuses, total, wide }: { statuses: OwnerData["statuses"]; total: number; wide: boolean }) {
  const places = parcelPlaces(statuses)
  const shown = places.filter((x) => x.n > 0)
  const delivered = places.find((x) => x.tone === "safe")!.n
  const gap = shown.length > 1 ? 1.2 : 0
  return (
    <SectionCard id="posisi" icon={PackageSearchIcon} title="Posisi paket" className={`${FILL} ${wide ? "md:max-xl:col-span-2" : ""}`}>
      <div className="flex flex-wrap content-center items-center justify-center gap-x-6 gap-y-4">
        <span aria-hidden className="relative grid size-32 shrink-0 place-items-center">
          <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
            {shown.map((x, i) => {
              const before = shown.slice(0, i).reduce((a, y) => a + y.n, 0)
              return <circle key={x.label} cx="18" cy="18" r="15.915" fill="none" strokeWidth="4" pathLength={100} className={RING[x.tone]} strokeDasharray={`${Math.max(0.8, (x.n / total) * 100 - gap)} 100`} strokeDashoffset={-(before / total) * 100} />
            })}
          </svg>
          <span className="text-center leading-tight"><strong className="block text-2xl font-bold tracking-[-0.02em] text-slate-950 tabular-nums">{wholePct(delivered, total)}%</strong><span className="text-xs text-muted-foreground">terkirim</span></span>
        </span>
        <ul className="flex min-w-44 flex-1 flex-col gap-2.5 text-sm">
          {places.map((x) => (
            <li key={x.label} className={`flex items-baseline justify-between gap-3 ${x.n ? "" : "text-muted-foreground"}`}>
              <span><PartDot tone={x.tone} />{x.label}</span>
              <span className="font-semibold tabular-nums">{nf.format(x.n)}</span>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  )
}

const clock = (h: number) => `${String(h % 24).padStart(2, "0")}.00`

/** When resi are issued: who stands at the desk, and when the courier should come. */
function BusyHours({ hours }: { hours: number[] }) {
  const max = Math.max(...hours)
  const peaks = peakHours(hours)
  const used = hours.flatMap((n, h) => (n ? [h] : []))
  const from = Math.min(8, used[0]!)
  const to = Math.max(20, used.at(-1)!)
  const shown = hours.slice(from, to + 1)
  return (
    <SectionCard id="jam" icon={ClockIcon} title="Jam ramai" className={FILL}>
      <div className="flex min-h-44 flex-col gap-4">
        <p className="text-sm">
          {/* With more than two equal hours nothing stands out: the bars say it. */}
          {peaks.length > 2 ? "Merata, belum ada jam yang menonjol" : <>Paling ramai <strong className="gx-stabilo ml-1.5 inline-block font-semibold text-slate-950 tabular-nums">{peaks.map((h) => `${clock(h)}–${clock(h + 1)}`).join(" & ")}</strong></>}
        </p>
        <div role="img" aria-label={`Kiriman per jam: ${used.map((h) => `${clock(h)} ${nf.format(hours[h]!)}`).join(", ")}`} className="flex min-h-28 flex-1 items-stretch gap-1">
          {shown.map((n, i) => {
            const h = from + i
            return (
              <span key={h} title={`${clock(h)} · ${nf.format(n)} paket`} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                <span className="flex w-full flex-1 items-end">
                  <span className={`w-full rounded-t-sm ${n === max ? "bg-primary" : n ? "bg-primary/35" : "bg-slate-200"}`} style={{ height: n ? `${Math.max(6, (n / max) * 100)}%` : "2px" }} />
                </span>
                <span className="h-4 text-xs leading-4 whitespace-nowrap text-muted-foreground tabular-nums">{i % 3 === 0 ? String(h).padStart(2, "0") : ""}</span>
              </span>
            )
          })}
        </div>
      </div>
    </SectionCard>
  )
}
