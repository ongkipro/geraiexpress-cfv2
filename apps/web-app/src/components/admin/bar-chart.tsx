import { useMemo, useState, type MouseEvent } from "react"
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts"
import { XIcon } from "lucide-react"
import { cn } from "cn"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "../ui/chart"

// Shared interactive bar chart (Round 2): solid fills from `--chart-*` tokens (no gradients), clickable series toggles
// when > 1 series, real sparse-data summary strip (total, active days, peak), subtle bar track for readability on low
// volume, hover tooltip on desktop, and click/tap bar selection readout for both desktop and phone.
export interface BarSeries {
  key: string
  label: string
  color: string
}

const nf = new Intl.NumberFormat("id-ID")

export function AdminBarChart<T extends Record<string, string | number>>({
  data,
  xKey,
  series,
  xLabel,
  caption,
  stacked,
  height = 240,
  unit = "hari",
}: {
  data: T[]
  xKey: keyof T & string
  series: BarSeries[]
  /** Short label for an x value (axis ticks and the hidden table). */
  xLabel: (v: string | number) => string
  /** Accessible summary (also the hidden table caption). */
  caption: string
  stacked?: boolean
  height?: number
  /** What one bar stands for. */
  unit?: "jam" | "hari" | "minggu"
}) {
  const [hidden, setHidden] = useState<string[]>([])
  // The bucket itself, not its position: after a period change the same position is another date.
  const [selectedKey, setSelectedKey] = useState<string | number | null>(null)
  const activeSeries = useMemo(() => {
    const visible = series.filter((s) => !hidden.includes(s.key))
    return visible.length > 0 ? visible : series
  }, [series, hidden])
  const toggleSeries = (key: string) => {
    setHidden((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key)
      // Always keep at least one series visible so the chart is never blanked out.
      if (series.length - prev.length <= 1) return prev
      return [...prev, key]
    })
  }
  const summary = useMemo(() => {
    let total = 0
    let activeBuckets = 0
    let peakVal = 0
    let peakLabel = ""
    const perSeries: Record<string, number> = {}
    for (const s of series) perSeries[s.key] = 0
    for (const row of data) {
      let daySum = 0
      for (const s of series) {
        const v = Number(row[s.key] ?? 0)
        perSeries[s.key] = (perSeries[s.key] ?? 0) + v
        if (activeSeries.some((a) => a.key === s.key)) daySum += v
      }
      total += daySum
      if (daySum > 0) activeBuckets++
      if (daySum > peakVal) {
        peakVal = daySum
        peakLabel = xLabel(row[xKey] as string | number)
      }
    }
    return { total, activeBuckets, peakVal, peakLabel, perSeries }
  }, [data, series, activeSeries, xKey, xLabel])

  const foundIdx = selectedKey === null ? -1 : data.findIndex((row) => row[xKey] === selectedKey)
  const selectedIdx = foundIdx < 0 ? null : foundIdx
  const selectedRow = selectedIdx === null ? null : data[selectedIdx]
  // The tapped column, from its place on the x axis. Not Recharts' `activeTooltipIndex` (one event behind on touch) and
  // not the index of a bar (Recharts drops bars of 0 from the list, so later ones shift).
  const onChartClick = (e: MouseEvent<HTMLDivElement>) => {
    const axis = e.currentTarget.querySelector(".recharts-xAxis .recharts-cartesian-axis-line")?.getBoundingClientRect()
    if (!axis || axis.width === 0) return
    const key = data[Math.floor(((e.clientX - axis.left) / axis.width) * data.length)]?.[xKey]
    if (key !== undefined) setSelectedKey((cur) => (cur === key ? null : (key as string | number)))
  }
  const config = Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: s.color }])) satisfies ChartConfig
  // The tooltip's own `label` is the series name; the x value lives on the hovered row (payload[0].payload).
  const tooltipLabel = (payload: ReadonlyArray<{ payload?: Record<string, unknown> }> | undefined) => {
    const x = payload?.[0]?.payload?.[xKey]
    return typeof x === "string" || typeof x === "number" ? xLabel(x) : ""
  }
  const lastActiveKey = activeSeries.at(-1)?.key
  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {series.length > 1 ? (
          <div role="group" aria-label="Tampilkan seri grafik" className="flex flex-wrap items-center gap-1.5">
            {series.map((s) => {
              const on = activeSeries.some((a) => a.key === s.key)
              return (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleSeries(s.key)}
                  className={cn(
                    "inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium tabular-nums transition-colors duration-150 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-8",
                    on
                      ? "border-slate-200 bg-white text-slate-900 hover:border-primary/40 hover:bg-brand-tint hover:text-primary"
                      : "border-dashed border-slate-200 bg-slate-50 text-muted-foreground hover:border-slate-200 hover:text-slate-700",
                  )}
                >
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", !on && "opacity-35")} style={{ background: s.color }} />
                  <span>{s.label}</span>
                  <span className={cn("font-semibold", on ? "text-slate-700" : "text-muted-foreground")}>
                    {nf.format(summary.perSeries[s.key] ?? 0)}
                  </span>
                </button>
              )
            })}
          </div>
        ) : <span />}
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
          <span>Total <strong className="font-semibold text-slate-900">{nf.format(summary.total)}</strong></span>
          <span aria-hidden>·</span>
          <span>Aktif <strong className="font-semibold text-slate-900">{summary.activeBuckets}/{data.length}</strong> {unit}</span>
          {summary.peakVal > 0 ? (
            <>
              <span aria-hidden>·</span>
              <span>Puncak <strong className="font-semibold text-slate-900">{nf.format(summary.peakVal)}</strong> ({summary.peakLabel})</span>
            </>
          ) : null}
        </p>
      </div>
      {selectedRow ? (
        <div
          data-chart-selected
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-brand-tint/50 px-3 py-2 text-xs text-slate-800 tabular-nums"
        >
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <strong className="font-semibold text-slate-950">{xLabel(selectedRow[xKey] as string | number)}</strong>
            <span aria-hidden>·</span>
            <span>
              Total{" "}
              <strong className="font-semibold text-primary">
                {nf.format(activeSeries.reduce((a, s) => a + Number(selectedRow[s.key] ?? 0), 0))}
              </strong>
            </span>
            {series.length > 1 ? (
              <span className="text-muted-foreground">
                ({activeSeries.map((s) => `${s.label} ${nf.format(Number(selectedRow[s.key] ?? 0))}`).join(" · ")})
              </span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={() => setSelectedKey(null)}
            aria-label="Tutup rincian grafik"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-slate-950 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none max-md:h-11 max-md:w-11"
          >
            <XIcon aria-hidden className="size-3.5" />
          </button>
        </div>
      ) : null}
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height }} role="img" aria-label={caption} onClick={onChartClick}>
        <BarChart
          data={data}
          margin={{ top: 8, right: 4, left: -12, bottom: 0 }}
          // The table below carries the data; without this the hidden SVG would be an unnamed keyboard stop.
          accessibilityLayer={false}
          aria-hidden="true"
        >
          <CartesianGrid vertical={false} stroke="#e4e4e7" strokeDasharray="3 3" />
          <XAxis dataKey={xKey as string} tickLine={false} axisLine={{ stroke: "#e4e4e7" }} tickMargin={8} minTickGap={16} tickFormatter={xLabel} tick={{ fontSize: 12, fill: "#68686f" }} />
          <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} domain={[0, (max: number) => Math.max(4, Math.ceil(max * 1.15))]} tick={{ fontSize: 12, fill: "#68686f" }} tickFormatter={(v: number) => nf.format(v)} />
          <ChartTooltip cursor={{ fill: "rgba(46,71,186,0.06)" }} content={<ChartTooltipContent labelFormatter={(_, payload) => tooltipLabel(payload)} />} />
          {activeSeries.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              stackId={stacked ? "a" : undefined}
              fill={`var(--color-${s.key})`}
              background={s.key === lastActiveKey ? { fill: "#f4f4f5", radius: 4 } : undefined}
              radius={stacked ? (s.key === lastActiveKey ? [4, 4, 0, 0] : [0, 0, 0, 0]) : [4, 4, 0, 0]}
              maxBarSize={32}
              isAnimationActive={false}
              className="cursor-pointer"
            >
              {data.map((_, idx) => (
                <Cell
                  key={`c-${idx}`}
                  fill={`var(--color-${s.key})`}
                  fillOpacity={selectedIdx === null || selectedIdx === idx ? 1 : 0.45}
                />
              ))}
            </Bar>
          ))}
        </BarChart>
      </ChartContainer>
      <p className="text-xs text-muted-foreground">Ketuk batang untuk rincian.</p>
      <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Periode</th>
            {series.map((s) => (
              <th key={s.key} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={String(row[xKey])}>
              <th scope="row">{xLabel(row[xKey] as string | number)}</th>
              {series.map((s) => (
                <td key={s.key}>{nf.format(Number(row[s.key] ?? 0))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  )
}
