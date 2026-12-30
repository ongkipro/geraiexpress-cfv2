import { HandCoinsIcon, CircleCheckIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { SectionCard, StatusBadge } from "../../components/admin/page"
import { PageNav } from "../../components/admin/pagination"
import { statusLabel } from "../../lib/status"
import { EmptyState, ErrorState, LoadingState } from "../../shell/states"
import { rp } from "../kasir/quote-panel"
import { type Paged, type Owed, usePeriodData, type ListProps, fade, InvLink } from "./types"

/** The INVs behind `Utang COD ke pengirim` now. Reading only: the payout is recorded on the INV itself. */
export function OwedList({ page, onPage }: Pick<ListProps, "page" | "onPage">) {
  const { data: d, stale, error, notice, load } = usePeriodData<Paged<Owed>>(`/finance/payable?page=${page}`, "Daftar utang COD tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat utang COD" rows={3} />
  const who = (r: Owed) => r.sender_brand ?? r.sender ?? "—"
  const cod = (r: Owed) => (r.matched ? "Sudah cair" : "Belum cair")
  const check = (r: Owed) => (r.blocked ? <StatusBadge tone="warn" className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">Retur atau hilang, periksa dulu</StatusBadge> : null)
  return (
    <div className={`flex min-w-0 flex-col gap-4 ${fade(stale)}`} aria-busy={stale}>
      {notice}
      <SectionCard id="utang-cod" icon={HandCoinsIcon} tone="warn" title="Belum dibayarkan ke pengirim" description="Terlama di atas. Buka INV untuk mencatat pembayaran ke pengirim." flush>
        <DataTableShell
          bare
          caption="COD belum dibayarkan ke pengirim"
          rows={d.items}
          rowKey={(r) => r.slug}
          empty={<EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada COD yang belum dibayarkan." body="Semua hak COD pengirim yang sudah bisa dibayar sudah tercatat dibayar." />}
          footer={<PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="INV" loading={stale} />}
          columns={[
            { key: "inv", header: "INV", cell: (r) => <InvLink slug={r.slug} /> },
            {
              key: "pengirim",
              header: "Pengirim",
              wrap: true,
              cell: (r) => (
                <>
                  <span>{who(r)}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums @[56rem]:hidden">
                    COD Mengantar: {cod(r).toLowerCase()} · Sudah dibayar {rp(r.paid_idr)}
                  </span>
                </>
              ),
            },
            { key: "status", header: "Status", className: "whitespace-normal", cell: (r) => <>{statusLabel(r.status)}{r.blocked ? <span className="mt-1 block">{check(r)}</span> : null}</> },
            { key: "cair", header: "COD Mengantar", wide: true, cell: cod },
            { key: "hak", header: "Hak pengirim", align: "right", cell: (r) => rp(r.payable_idr) },
            { key: "dibayar", header: "Sudah dibayar", align: "right", wide: true, cell: (r) => rp(r.paid_idr) },
            { key: "sisa", header: "Sisa", align: "right", cell: (r) => <span className="font-medium">{rp(r.remaining_idr)}</span> },
          ]}
          mobile={(r) => (
            <div className="flex flex-col gap-1 text-base md:text-sm">
              <span className="flex items-center justify-between gap-2"><InvLink slug={r.slug} phone /><span className="font-medium tabular-nums">Sisa {rp(r.remaining_idr)}</span></span>
              <span className="break-words">{who(r)}</span>
              <span className="text-muted-foreground tabular-nums"><span className="whitespace-nowrap">Hak pengirim {rp(r.payable_idr)}</span> · <span className="whitespace-nowrap">Sudah dibayar {rp(r.paid_idr)}</span></span>
              <span className="text-muted-foreground">{statusLabel(r.status)} · COD Mengantar: {cod(r).toLowerCase()}</span>
              {check(r)}
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}
