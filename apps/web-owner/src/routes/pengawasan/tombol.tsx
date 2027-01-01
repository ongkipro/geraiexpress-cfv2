import { useNavigate, useSearch } from "@tanstack/react-router"
import { cn } from "cn"
import { MousePointerClickIcon } from "lucide-react"
import { DataTableShell } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, FilterChip, LoadingState, SectionCard, StatusBadge, type Tone } from "@shared/components/admin/page"
import { formatDate, GeraiLink, ReloadButton } from "../../components/page"
import { actionLabel, type FailureKind } from "../../lib/action-labels"
import { useApi } from "../../lib/use-api"

interface Group { action: string; kind: FailureKind; code: string; count: number; gerai: number; lastAt: number; top: Array<{ slug: string; name: string; count: number }> }

const nf = new Intl.NumberFormat("id-ID")
const KIND = {
  rusak: { label: "Rusak", tone: "danger", hint: "Kesalahan di aplikasi kita." },
  layanan: { label: "Layanan", tone: "warn", hint: "Mengantar atau layanan lain tidak menjawab." },
  ditolak: { label: "Ditolak", tone: "muted", hint: "Isian atau aturan belum terpenuhi." },
} as const
const KIND_DOT: Record<FailureKind, string> = { rusak: "bg-danger", layanan: "bg-warn-fill", ditolak: "bg-slate-400" }
const KIND_COUNT: Record<FailureKind, string> = { rusak: "text-danger", layanan: "text-warn", ditolak: "text-slate-700" }
const KIND_ROW: Record<FailureKind, string> = { rusak: "bg-danger-bg/30 hover:bg-danger-bg/45", layanan: "bg-warn-bg/30 hover:bg-warn-bg/45", ditolak: "" }
const KINDS = Object.keys(KIND) as FailureKind[]
const PERIODS = [[1, "Hari ini"], [7, "7 hari"], [30, "30 hari"]] as const

/** `Tombol Bermasalah` (DEC-411): which buttons and pages of the gerai workspace failed, for how many gerai, and why. */
export function FailedActions() {
  const { hari = 7, jenis } = useSearch({ strict: false }) as { hari?: 1 | 7 | 30; jenis?: FailureKind }
  const navigate = useNavigate()
  const { data, error, loading, refreshing, reload } = useApi<{ items: Group[]; more: boolean }>(`/pengawasan/tombol?hari=${hari}`, { keepPrevious: true })
  const go = (next: { hari?: number; jenis?: FailureKind }) =>
    void navigate({ to: "/pengawasan", search: { tab: "tombol", hari: (next.hari ?? hari) === 7 ? undefined : ((next.hari ?? hari) as 1 | 30), jenis: "jenis" in next ? next.jenis : jenis }, replace: true, resetScroll: false })
  const times = (k?: FailureKind) => (data?.items ?? []).filter((g) => !k || g.kind === k).reduce((n, g) => n + g.count, 0)
  const rows = (data?.items ?? []).filter((g) => !jenis || g.kind === jenis)
  const cardTone: Tone = times("rusak") > 0 ? "danger" : times("layanan") > 0 ? "warn" : data && times() === 0 ? "safe" : "primary"

  const what = (g: Group) => {
    const { name, code } = actionLabel(g.action)
    return (
      <span className="flex min-w-0 flex-col">
        <span className="font-medium text-slate-950">{name}</span>
        {code ? <span className="font-mono text-xs break-all text-muted-foreground">{code}</span> : null}
      </span>
    )
  }
  const why = (g: Group) => (
    <span className="flex min-w-0 flex-col items-start gap-1">
      <StatusBadge tone={KIND[g.kind].tone}>{KIND[g.kind].label}</StatusBadge>
      <span className="font-mono text-xs break-words text-muted-foreground">{g.code}</span>
    </span>
  )
  const where = (g: Group) => (
    <span className="flex flex-wrap items-center gap-x-4">
      {g.top.map((t) => <GeraiLink key={t.slug} slug={t.slug} name={t.name} />)}
      {g.gerai > g.top.length ? <span className="text-muted-foreground">+{nf.format(g.gerai - g.top.length)} gerai</span> : null}
    </span>
  )

  return (
    <SectionCard
      id="tombol-bermasalah"
      icon={MousePointerClickIcon}
      tone={cardTone}
      title="Tombol Bermasalah"
      description={jenis ? KIND[jenis].hint : "Tombol dan halaman dashboard gerai yang gagal."}
      action={<ReloadButton loading={loading || refreshing} onClick={reload} />}
      flush
    >
      <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 md:flex-row md:flex-wrap md:items-center md:justify-between md:px-5">
        <div role="group" aria-label="Saring sebab" className="-mx-4 flex flex-nowrap gap-1.5 overflow-x-auto px-4 scroll-fade-x [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
          <FilterChip className="shrink-0" active={!jenis} size="default" onClick={() => go({ jenis: undefined })}>Semua ({nf.format(times())})</FilterChip>
          {KINDS.map((k) => {
            const count = times(k)
            return (
              <FilterChip key={k} className="shrink-0" active={jenis === k} size="default" onClick={() => go({ jenis: k })}>
                <span aria-hidden className={cn("size-2 shrink-0 rounded-full", KIND_DOT[k])} />
                <span>{KIND[k].label} <span className={cn("tabular-nums", count > 0 && k !== "ditolak" && cn("font-semibold", KIND_COUNT[k]))}>({nf.format(count)})</span></span>
              </FilterChip>
            )
          })}
        </div>
        <div role="group" aria-label="Periode" className="flex flex-nowrap gap-1.5 md:flex-wrap">
          {PERIODS.map(([d, label]) => <FilterChip key={d} className="shrink-0" active={hari === d} size="default" onClick={() => go({ hari: d })}>{label}</FilterChip>)}
        </div>
      </div>
      {error ? (
        <div className="p-4 md:p-5"><ErrorState message={error} onRetry={reload} /></div>
      ) : loading || !data ? (
        <div className="p-4 md:p-5"><LoadingState label="Memuat tombol bermasalah" /></div>
      ) : (
        <DataTableShell
          bare
          footer={data.more ? "Menampilkan 200 teratas. Pilih periode yang lebih pendek." : undefined}
          caption="Tombol bermasalah"
          rows={rows}
          rowKey={(g) => `${g.action}|${g.kind}|${g.code}`}
          rowClassName={(g) => KIND_ROW[g.kind] || undefined}
          empty={<EmptyState tone="safe" title="Tidak ada yang gagal." body="Semua tombol berjalan di periode ini." />}
          columns={[
            {
              key: "tombol",
              header: "Tombol",
              wrap: true,
              cell: (g) => (
                <>
                  {what(g)}
                  <span className="block text-xs text-muted-foreground tabular-nums @[56rem]:hidden">{formatDate(g.lastAt)}</span>
                </>
              ),
            },
            { key: "sebab", header: "Sebab", wrap: true, cell: why },
            { key: "kali", header: "Kali", align: "right", cell: (g) => <span className={cn("font-semibold tabular-nums", KIND_COUNT[g.kind])}>{nf.format(g.count)}</span> },
            { key: "gerai", header: "Gerai", wrap: true, cell: where },
            { key: "terakhir", header: "Terakhir", wide: true, cell: (g) => <span className="tabular-nums">{formatDate(g.lastAt)}</span> },
          ]}
          mobile={(g) => (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <StatusBadge tone={KIND[g.kind].tone}>{KIND[g.kind].label}</StatusBadge>
                  <span className="font-mono text-xs break-all text-muted-foreground">{g.code}</span>
                </span>
                <span className={cn("shrink-0 text-sm font-semibold tabular-nums", KIND_COUNT[g.kind])}>{nf.format(g.count)} kali</span>
              </div>
              {what(g)}
              <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                <span className="tabular-nums">{formatDate(g.lastAt)}</span>
                <div className="text-sm">{where(g)}</div>
              </div>
            </div>
          )}
        />
      )}
    </SectionCard>
  )
}
