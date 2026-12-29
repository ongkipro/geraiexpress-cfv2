import { useCallback, useEffect, useState } from "react"
import { LayersIcon, PlusIcon } from "lucide-react"
import { Link } from "@tanstack/react-router"
import { DataTableShell } from "../../../components/admin/data-table"
import { LinkButton } from "../../../components/admin/link-button"
import { api, ApiError } from "../../../lib/api"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { rp } from "../../kasir/quote-panel"
import { BATCH_STATE, MASKED_SENDER, rowsSummary, when, type Batch } from "./shared"
import { SectionCard, StatusBadge, type StatusTone } from "../../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../../components/admin/pagination"

// `Kiriman › Riwayat Massal` (spec 03 §1.3 step 6): batches with date, sender, rows, ready/failed, total, status.
type Item = Batch & { sender_name: string | null; total_due_idr: number; paid_count: number; unpaid_count: number }
const senderOf = (b: Item) => b.sender_name ?? (b.mask_preset === "standar_gerai" ? "—" : MASKED_SENDER)
const TONE: Record<string, StatusTone> = { draft: "warn", done: "safe", partially_failed: "danger", cancelled: "muted" }

export function RiwayatMassalPage() {
  const [data, setData] = useState<{ items: Item[]; total: number } | null>(null)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    api<{ items: Item[]; total: number }>("/bulk")
      .then((d) => {
        setError(null)
        setData(d)
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : "Riwayat tidak dapat dimuat."))
  }, [])
  useEffect(load, [load])
  if (error) return <div><PageTitle title="Riwayat Massal" /><ErrorState message={error} onRetry={load} /></div>
  if (!data) return <div><PageTitle title="Riwayat Massal" /><LoadingState label="Memuat riwayat" /></div>
  const paged = paginate(data.items, page, DEFAULT_PAGE_SIZE)
  return (
    <div className="flex flex-col gap-4 md:gap-5 pb-24 md:pb-0">
      <PageTitle title="Riwayat Massal">
        <LinkButton to="/kasir/multi">
          <PlusIcon aria-hidden data-icon="inline-start" /> Paket Massal Baru
        </LinkButton>
      </PageTitle>
      <SectionCard
        id="daftar-riwayat-massal"
        icon={LayersIcon}
        title="Daftar Paket Massal"
        flush
      >
        {data.total > data.items.length ? <p role="status" className="border-b px-4 py-3 text-base text-warn md:px-5 md:text-sm">Menampilkan {data.items.length} terbaru dari {data.total.toLocaleString("id-ID")}.</p> : null}
        <DataTableShell
          bare
          caption="Riwayat Paket Massal"
          rows={paged.items}
          rowKey={(b) => b.id}
          empty={
            <EmptyState
              who="i-label"
              title="Belum ada Paket Massal"
              body="Paket Massal yang dibuat akan muncul di sini."
              action={
                <LinkButton to="/kasir/multi">
                  <PlusIcon aria-hidden data-icon="inline-start" /> Paket Massal Baru
                </LinkButton>
              }
            />
          }
          footer={
            <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="paket massal" />
          }
          columns={[
            {
              key: "waktu",
              header: "Waktu & pengirim",
              wrap: true,
              cell: (b) => (
                <div className="flex flex-col">
                  <Link to="/kiriman/massal/$batch" params={{ batch: b.id }} className="font-medium text-primary underline-offset-4 hover:underline tabular-nums">
                    {when(b.created_at)}
                  </Link>
                  <span className="text-xs text-muted-foreground">{senderOf(b)}</span>
                  {b.failed_count ? <span className="text-xs text-danger tabular-nums lg:hidden">{b.failed_count} perlu diperbaiki</span> : null}
                </div>
              ),
            },
            {
              key: "baris",
              header: "Baris",
              align: "right",
              wide: true,
              cell: (b) => b.row_count,
            },
            {
              key: "ringkasan",
              header: "Ringkasan",
              wide: true,
              cell: (b) => {
                const s = rowsSummary(b)
                if (!s) return "—"
                return (
                  <span className="tabular-nums">
                    {s.ready}
                    {s.failed ? <span className={s.fixable ? "text-danger" : "text-muted-foreground"}> · {s.failed}</span> : null}
                  </span>
                )
              },
            },
            {
              key: "total",
              header: "Total",
              align: "right",
              cell: (b) => <span className="font-medium tabular-nums">{rp(b.total_due_idr)}</span>,
            },
            {
              key: "status",
              header: "Status",
              align: "right",
              cell: (b) => (
                <div className="flex flex-wrap justify-end gap-1.5">
                  <StatusBadge tone={TONE[b.state] ?? "primary"}>{BATCH_STATE[b.state] ?? "Status lain"}</StatusBadge>
                  {/* From the INVs, so a batch whose INVs were paid one by one also reads Lunas. */}
                  {b.unpaid_count > 0 ? <StatusBadge tone="warn">Belum dibayar</StatusBadge> : b.paid_count > 0 ? <StatusBadge tone="safe">Lunas</StatusBadge> : null}
                </div>
              ),
            },
          ]}
          mobile={(b) => (
            <Link to="/kiriman/massal/$batch" params={{ batch: b.id }} className="flex min-h-11 flex-col gap-1.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-primary tabular-nums">{when(b.created_at)}</span>
                <span className="font-semibold text-slate-950 tabular-nums">{rp(b.total_due_idr)}</span>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                {[senderOf(b), `${b.row_count} baris`, rowsSummary(b)?.ready, rowsSummary(b)?.failed].filter(Boolean).join(" · ")}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge tone={TONE[b.state] ?? "primary"}>{BATCH_STATE[b.state] ?? "Status lain"}</StatusBadge>
                {b.unpaid_count > 0 ? <StatusBadge tone="warn">Belum dibayar</StatusBadge> : b.paid_count > 0 ? <StatusBadge tone="safe">Lunas</StatusBadge> : null}
              </div>
            </Link>
          )}
        />
      </SectionCard>
    </div>
  )
}
