import { useCallback, useEffect, useState } from "react"
import { LayersIcon } from "lucide-react"
import { Link } from "@tanstack/react-router"
import { api, ApiError } from "../../../lib/api"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { rp } from "../../kasir/quote-panel"
import { BATCH_STATE, when, type Batch } from "./shared"
import { ItemList, StatusBadge, type StatusTone } from "../../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../../components/admin/pagination"

// `Kiriman › Riwayat Massal` (spec 03 §1.3 step 6): batches with date, sender, rows, ready/failed, total, status.
type Item = Batch & { sender_name: string | null; total_due_idr: number; paid_count: number; unpaid_count: number }
const TONE: Record<string, StatusTone> = { draft: "warn", done: "safe", partially_failed: "danger", cancelled: "muted" }

export function RiwayatMassalPage() {
  const [items, setItems] = useState<Item[] | null>(null)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    api<{ items: Item[] }>("/bulk")
      .then((d) => {
        setError(null)
        setItems(d.items)
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : "Riwayat tidak dapat dimuat."))
  }, [])
  useEffect(load, [load])
  if (error) return <div><PageTitle title="Riwayat Massal" /><ErrorState message={error} onRetry={load} /></div>
  if (!items) return <LoadingState label="Memuat riwayat" />
  const paged = paginate(items, page, DEFAULT_PAGE_SIZE)
  return (
    <div className="flex flex-col gap-4 md:gap-5 pb-24 md:pb-0">
      <PageTitle title="Riwayat Massal" description="Semua Paket Massal gerai ini.">
        <Link to="/kasir/multi" className="inline-flex h-11 items-center rounded-lg bg-primary px-4 text-base md:text-sm font-medium text-primary-foreground md:h-10">Paket Massal Baru</Link>
      </PageTitle>
      {items.length === 0 ? (
        <EmptyState icon={LayersIcon} title="Belum ada Paket Massal" body="Paket Massal yang dibuat akan muncul di sini." />
      ) : (
        <div className="flex flex-col gap-3">
          <ItemList>
            {paged.items.map((b) => (
              <li key={b.id}>
                <Link to="/kiriman/massal/$batch" params={{ batch: b.id }} className="flex min-h-11 flex-wrap items-center justify-between gap-2 px-4 py-3 text-base md:text-sm hover:bg-muted">
                  <span><span className="font-medium">{when(b.created_at)}</span> · {b.sender_name ?? "—"} · {b.row_count} baris</span>
                  <span className="flex flex-wrap items-center gap-2 tabular-nums"><span>{b.ready_count} siap{b.failed_count ? ` · ${b.failed_count} perlu diperbaiki` : ""} · {rp(b.total_due_idr)}</span>
                    <StatusBadge tone={TONE[b.state] ?? "primary"}>{BATCH_STATE[b.state] ?? "Status lain"}</StatusBadge>
                    {/* From the INVs, so a batch whose INVs were paid one by one also reads Lunas. */}
                    {b.unpaid_count > 0 ? <StatusBadge tone="warn">Belum dibayar</StatusBadge> : b.paid_count > 0 ? <StatusBadge tone="safe">Lunas</StatusBadge> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ItemList>
          <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="paket massal" />
        </div>
      )}
    </div>
  )
}
