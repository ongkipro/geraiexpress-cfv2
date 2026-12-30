import { PackageIcon, TrendingUpIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { SectionCard, StatusBadge } from "../../components/admin/page"
import { PageNav } from "../../components/admin/pagination"
import { EmptyState, ErrorState, LoadingState } from "../../shell/states"
import { rp } from "../kasir/quote-panel"
import { type Profit, type Paged, when, usePeriodData, type ListProps, fade, CsvButton, CsvCut, InvLink } from "./types"

const ProfitNotes = ({ p }: { p: Profit }) => (
  <>
    {p.deductions.map((x) => <span key={x} className="block whitespace-normal text-muted-foreground tabular-nums">{x}</span>)}
    {p.quote_drift ? <span className="block"><StatusBadge tone="warn">Berbeda dari perkiraan</StatusBadge></span> : null}
  </>
)

export function Profits({ qs, page, onPage, periodLabel }: ListProps) {
  const { data: d, stale, error, notice, load } = usePeriodData<Paged<Profit>>(`/finance/rows?kind=laba&${qs}&page=${page}`, "Laba per kiriman tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat laba per kiriman" rows={5} />
  return (
    <div className={`flex min-w-0 flex-col gap-4 ${fade(stale)}`} aria-busy={stale}>
      {notice}
      <CsvCut total={d.total} />
      <SectionCard id="laba-inv" icon={TrendingUpIcon} tone="safe" title="Laba per Kiriman" description="Estimasi saat resi terbit. Laba Kas setelah cocok dengan Mengantar, dikurangi ongkir retur dan penyesuaian yang sudah dipotong." action={<CsvButton kind="laba" qs={qs} total={d.total} />} flush>
        <DataTableShell
          bare
          caption="Laba per Kiriman"
          rows={d.items}
          rowKey={(p) => p.slug}
          empty={<EmptyState icon={PackageIcon} title="Tidak ada kiriman" body={`Tidak ada resi yang terbit pada ${periodLabel}. Laba per kiriman muncul setelah resi terbit.`} />}
          footer={<PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="kiriman" loading={stale} />}
          columns={[
            { key: "inv", header: "INV", cell: (p) => <><InvLink slug={p.slug} /><span className="block max-w-44 text-xs @[56rem]:hidden"><ProfitNotes p={p} /></span></> },
            { key: "terbit", header: "Terbit", cell: (p) => <span className="tabular-nums">{when(p.issued_at)}</span> },
            { key: "estimasi", header: "Estimasi", align: "right", cell: (p) => (p.estimated_margin_idr === null ? "—" : rp(p.estimated_margin_idr)) },
            { key: "kas", header: "Laba Kas", align: "right", cell: (p) => (p.cash_profit_idr !== null ? rp(p.cash_profit_idr) : <span className="whitespace-normal text-muted-foreground">{p.cod_lost_label ?? "menunggu"}</span>) },
            { key: "catatan", header: "Catatan", wide: true, cell: (p) => (p.quote_drift || p.deductions.length ? <ProfitNotes p={p} /> : <span className="text-muted-foreground">—</span>) },
          ]}
          mobile={(p) => (
            <div className="flex flex-col gap-1 text-base md:text-sm">
              <span className="flex items-center justify-between gap-2"><InvLink slug={p.slug} phone /><span className="text-muted-foreground tabular-nums">{when(p.issued_at)}</span></span>
              <span className="flex flex-wrap justify-between gap-x-3 tabular-nums"><span className="text-muted-foreground">Estimasi {p.estimated_margin_idr === null ? "—" : rp(p.estimated_margin_idr)}</span>{p.cod_lost_label ? <span className="text-muted-foreground">{p.cod_lost_label}</span> : <span className="font-medium">Laba Kas {p.cash_profit_idr !== null ? rp(p.cash_profit_idr) : "menunggu"}</span>}</span>
              <ProfitNotes p={p} />
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}
