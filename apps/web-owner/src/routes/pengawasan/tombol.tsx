import { useNavigate, useSearch } from "@tanstack/react-router"
import { MousePointerClickIcon } from "lucide-react"
import { DataTableShell } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, FilterChip, LoadingState, SectionCard, StatusBadge } from "@shared/components/admin/page"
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

  const what = (g: Group) => {
    const { name, code } = actionLabel(g.action)
    return (
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">{name}</span>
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
    <span className="flex flex-wrap items-center gap-x-2">
      {g.top.map((t) => <GeraiLink key={t.slug} slug={t.slug} name={t.name} />)}
      {g.gerai > g.top.length ? <span className="text-muted-foreground">+{nf.format(g.gerai - g.top.length)} gerai</span> : null}
    </span>
  )

  return (
    <SectionCard
      id="tombol-bermasalah"
      icon={MousePointerClickIcon}
      title="Tombol Bermasalah"
      description={jenis ? KIND[jenis].hint : "Tombol dan halaman dashboard gerai yang gagal."}
      action={<ReloadButton loading={loading || refreshing} onClick={reload} />}
      flush
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 md:px-5">
        <div role="group" aria-label="Saring sebab" className="flex flex-wrap gap-2">
          <FilterChip active={!jenis} size="default" onClick={() => go({ jenis: undefined })}>Semua ({nf.format(times())})</FilterChip>
          {KINDS.map((k) => (
            <FilterChip key={k} active={jenis === k} size="default" onClick={() => go({ jenis: k })}>{KIND[k].label} ({nf.format(times(k))})</FilterChip>
          ))}
        </div>
        <div role="group" aria-label="Periode" className="flex flex-wrap gap-2">
          {PERIODS.map(([d, label]) => <FilterChip key={d} active={hari === d} size="default" onClick={() => go({ hari: d })}>{label}</FilterChip>)}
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
          empty={<EmptyState tone="safe" title="Tidak ada yang gagal." body="Semua tombol berjalan di periode ini." />}
          columns={[
            {
              key: "tombol",
              header: "Tombol",
              wrap: true,
              cell: (g) => (
                <>
                  {what(g)}
                  <span className="block text-xs text-muted-foreground @[56rem]:hidden">{formatDate(g.lastAt)}</span>
                </>
              ),
            },
            { key: "sebab", header: "Sebab", wrap: true, cell: why },
            { key: "gerai", header: "Gerai", wrap: true, cell: where },
            { key: "kali", header: "Kali", align: "right", cell: (g) => nf.format(g.count) },
            { key: "terakhir", header: "Terakhir", wide: true, cell: (g) => formatDate(g.lastAt) },
          ]}
          mobile={(g) => (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-start justify-between gap-3">{what(g)}<span className="shrink-0 font-semibold tabular-nums">{nf.format(g.count)} kali</span></div>
              <span className="text-xs text-muted-foreground">{formatDate(g.lastAt)}</span>
              {why(g)}
              {where(g)}
            </div>
          )}
        />
      )}
    </SectionCard>
  )
}
