import { DataTableShell, type Column } from "@shared/components/admin/data-table"
import { LinkButton } from "@shared/components/admin/link-button"
import { EmptyState, ErrorState, FilterChip, LoadingState, MetricCard, MetricGrid, MetricStrip, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "@shared/components/admin/pagination"
import { Button } from "@shared/components/ui/button"
import { Input } from "@shared/components/ui/input"
import { CheckIcon, ClockIcon, PercentIcon, SearchIcon, StoreIcon, TrendingDownIcon, type LucideIcon } from "lucide-react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { useMemo } from "react"
import { CauseBadges, ReloadFailed } from "../../components/page"
import { CAUSE_TILE, type CauseCounts } from "../../lib/discount"
import { geraiHost } from "../../lib/gerai-host"
import { useApi } from "../../lib/use-api"
import { useSearchWords } from "../../lib/use-search-words"
import { type GeraiFilter, type GeraiRow, FILTER_TABS } from "./types"

function MarginBadges({ g }: { g: GeraiRow }) {
  const thin = g.margin_kurang - g.margin_negatif
  return (
    <>
      {g.margin_negatif > 0 ? <StatusBadge tone="danger">{g.margin_negatif} margin negatif</StatusBadge> : null}
      {thin > 0 ? <StatusBadge tone="warn">{thin} margin kurang</StatusBadge> : null}
    </>
  )
}

export function GeraiList() {
  const { data, error, loading, reload } = useApi<{ items: GeraiRow[]; counts: CauseCounts; work: number }>("/tarif/gerai")
  // In the address, so Back from `Atur Diskon` and a reload return to the same list.
  const { q, saring, halaman: page = 1 } = useSearch({ strict: false }) as { q?: string; saring?: Exclude<GeraiFilter, "semua">; halaman?: number }
  const filter: GeraiFilter = saring ?? "semua"
  const navigate = useNavigate()
  // Other words or another filter, another list: it starts at its first page.
  const [text, setText] = useSearchWords(q, (words) => void navigate({ to: "/tarif", search: { q: words, saring }, replace: true, resetScroll: false }))

  const items = useMemo(() => data?.items ?? [], [data])
  const filtered = useMemo(() => {
    const needle = text.trim().toLowerCase()
    return items.filter((g) => {
      if (filter === "perlu" && g.perlu === 0) return false
      if (filter === "margin" && g.margin_kurang === 0) return false
      if (filter === "sesuai" && (g.total === 0 || g.sesuai !== g.total)) return false
      if (!needle) return true
      return g.name.toLowerCase().includes(needle) || g.slug.toLowerCase().includes(needle)
    })
  }, [items, text, filter])
  const paged = paginate(filtered, page, DEFAULT_PAGE_SIZE)
  const hasFilter = Boolean(text.trim() || filter !== "semua")

  if (loading) return <LoadingState />
  if (!data) return <ErrorState message={error ?? "Gagal memuat daftar gerai."} onRetry={reload} />

  const cols: Array<Column<GeraiRow>> = [
    {
      key: "name",
      header: "Gerai",
      wrap: true,
      cell: (g) => (
        <div className="flex max-w-64 min-w-0 flex-col">
          <span className="font-medium break-words text-slate-950" title={g.name}>{g.name}</span>
          <span className="text-xs break-all text-muted-foreground">{geraiHost(g.slug)}</span>
        </div>
      ),
    },
    {
      // One status column (three count columns pushed `Atur Diskon` off a 1280 px screen).
      key: "status",
      header: "Status layanan",
      wrap: true,
      cell: (g) => (
        <div className="flex flex-wrap gap-1.5 tabular-nums">
          <CauseBadges sesuai={g.sesuai} causes={g.causes} />
          <MarginBadges g={g} />
        </div>
      ),
    },
    {
      key: "total",
      header: "Total layanan",
      align: "right",
      cell: (g) => <span className="tabular-nums text-muted-foreground">{g.total}</span>,
    },
    {
      key: "act",
      header: "Aksi",
      align: "right",
      cell: (g) => (
        <LinkButton size="sm" variant="outline" to="/tarif/$tenantId" params={{ tenantId: g.id } as never}>
          Atur Diskon
        </LinkButton>
      ),
    },
  ]

  const metrics: Array<{ label: string; value: number; tone?: "warn"; icon: LucideIcon; to?: string }> = [
    { icon: StoreIcon, label: "Gerai aktif", value: items.length },
    { icon: CheckIcon, label: "Layanan sesuai", value: items.reduce((n, g) => n + g.sesuai, 0) },
    { icon: ClockIcon, label: "Perlu ditindaklanjuti", value: data.work, tone: data.work ? "warn" : undefined, to: "/tarif?tab=permintaan" },
    { icon: TrendingDownIcon, label: CAUSE_TILE.lebih_rendah, value: data.counts.lebih_rendah, tone: data.counts.lebih_rendah ? "warn" : undefined, to: "/tarif?tab=permintaan&sebab=lebih_rendah" },
  ]

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <ReloadFailed error={error} onRetry={reload} />
      <MetricStrip items={metrics} />
      <div className="@container hidden md:block">
        <MetricGrid>
          {metrics.map((m) => <MetricCard key={m.label} {...m} />)}
        </MetricGrid>
      </div>

      <SectionCard icon={PercentIcon} title="Daftar Gerai" description="Atur Diskon membuka diskon, margin, dan angka yang terbaca di Mengantar untuk tiap layanan." flush>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-5">
          <div className="relative w-full lg:max-w-xs">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Cari nama atau alamat gerai…" className="pl-9" aria-label="Cari gerai" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter status diskon">
            {FILTER_TABS.map((f) => {
              const on = filter === f.id
              return (
                <FilterChip key={f.id} active={on} onClick={() => void navigate({ to: "/tarif", search: { q, saring: f.id === "semua" ? undefined : f.id } })}>
                  {f.label}
                </FilterChip>
              )
            })}
          </div>
        </div>
        <DataTableShell
          bare
          caption="Diskon per gerai"
          columns={cols}
          rows={paged.items}
          rowKey={(g) => g.id}
          footer={paged.totalPages > 1 ? <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={(p) => void navigate({ to: "/tarif", search: { q, saring, halaman: p } })} itemLabel="gerai" /> : undefined}
          empty={
            <EmptyState
              title={items.length === 0 ? "Belum ada gerai" : "Tidak ada gerai cocok"}
              body={items.length === 0 ? "Diskon dibuat otomatis saat gerai mendaftar." : "Ubah kata kunci atau filter status di atas."}
              action={hasFilter ? <Button type="button" variant="outline" size="sm" onClick={() => { setText(""); void navigate({ to: "/tarif", search: {} }) }}>Hapus Filter</Button> : undefined}
            />
          }
          mobile={(g) => (
            <div className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-slate-950">{g.name}</div>
                  <div className="text-xs break-all text-muted-foreground">{geraiHost(g.slug)}</div>
                </div>
                <LinkButton size="sm" variant="outline" to="/tarif/$tenantId" params={{ tenantId: g.id } as never}>
                  Atur
                </LinkButton>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
                <CauseBadges sesuai={g.sesuai} causes={g.causes} />
                <MarginBadges g={g} />
              </div>
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}
