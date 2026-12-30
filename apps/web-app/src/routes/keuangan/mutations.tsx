import { ArrowLeftRightIcon, ChevronDownIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { DataTableShell } from "../../components/admin/data-table"
import { SectionCard, StatusBadge } from "../../components/admin/page"
import { PageNav } from "../../components/admin/pagination"
import { EmptyState, ErrorState, LoadingState } from "../../shell/states"
import { rp } from "../kasir/quote-panel"
import { type Mutation, type Line, type Paged, when, usePeriodData, type ListProps, fade, signed, CsvButton, CsvCut, InvLink } from "./types"

/** Money that has not moved the balance (waiting, expired, failed) is muted: no plus and no green. */
const Amount = ({ v, settled }: { v: number | null; settled: boolean }) =>
  settled ? <span className={(v ?? 0) > 0 ? "font-medium text-safe" : "font-medium"}>{signed(v)}</span> : <span className="text-muted-foreground">{v === null ? "—" : rp(v)}</span>
/** Only these two are final without effect; a waiting mutation may still move the balance. */
const noEffect = (m: Mutation) => m.status === "statusExpired" || m.status === "statusFailed"
const invs = (m: Mutation) => (m.slugs.length ? `INV ${m.slugs.map((s) => s.toUpperCase()).join(", ")}${m.slug_count > m.slugs.length ? ` +${m.slug_count - m.slugs.length} lainnya` : ""}` : null)

export function Mutations({ qs: periodQs, page, onPage, periodLabel, jenis }: ListProps & { jenis: string }) {
  const qs = jenis === "semua" ? periodQs : `${periodQs}&jenis=${jenis}`
  const { data: d, stale, error, notice, load } = usePeriodData<Paged<Mutation> & { orderLines: number }>(`/finance/rows?kind=mutasi&${qs}&page=${page}`, "Mutasi tidak dapat dimuat.")
  // One open row, read once here: the table and the phone list show the same answer.
  const [open, setOpen] = useState<{ id: string; page: number } | null>(null)
  const openPath = open ? `/finance/mutasi/${encodeURIComponent(open.id)}?page=` : null
  const lines = usePeriodData<Paged<Line>>(open ? `${openPath}${open.page}` : null, "Rincian belum bisa dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat mutasi" rows={5} />
  const unmatched = (m: Mutation) => m.link_state === "unlinked" || m.link_state === "partial"
  // A top-up or a withdrawal has no orders behind it.
  const toggle = (m: Mutation) =>
    m.order_count || !["typeAddBalance", "typeWithdraw"].includes(m.type) ? (
      <button
        type="button"
        aria-expanded={open?.id === m.invoice_id}
        aria-label={`Rincian${m.order_count ? ` (${m.order_count.toLocaleString("id-ID")} kiriman)` : ""}, ${m.inv_number ?? m.invoice_id}`}
        onClick={() => setOpen(open?.id === m.invoice_id ? null : { id: m.invoice_id, page: 1 })}
        className="inline-flex min-h-11 w-fit items-center gap-1 font-medium text-primary underline-offset-4 hover:underline md:min-h-6"
      >
        Rincian{m.order_count ? ` (${m.order_count.toLocaleString("id-ID")} kiriman)` : ""} <ChevronDownIcon aria-hidden className={`size-4 ${open?.id === m.invoice_id ? "rotate-180" : ""}`} />
      </button>
    ) : null
  return (
    <div className={`flex min-w-0 flex-col gap-4 ${fade(stale)}`} aria-busy={stale}>
      {notice}
      <CsvCut total={d.total} />
      <CsvCut total={d.orderLines} file="CSV rincian" />
      <SectionCard
        id="mutasi"
        icon={ArrowLeftRightIcon}
        title="Mutasi Mengantar"
        description="Mutasi saldo dari Mengantar, terbaru di atas"
        action={<div className="flex flex-wrap gap-2"><CsvButton kind="mutasi" qs={qs} total={d.total} /><CsvButton kind="rincian" qs={qs} total={d.orderLines} label="Ekspor Rincian" /></div>}
        flush
      >
        <DataTableShell
          bare
          caption="Mutasi saldo Mengantar"
          rows={d.items}
          rowKey={(m) => m.invoice_id}
          expanded={(m) =>
            open?.id === m.invoice_id ? (
              <MutationLines name={m.inv_number ?? m.invoice_id} settled={m.settled} data={lines.from?.startsWith(openPath!) ? lines.data : null} stale={lines.stale} notice={lines.notice} error={lines.error} onRetry={lines.load} onPage={(n) => setOpen({ id: m.invoice_id, page: n })} />
            ) : null
          }
          empty={<EmptyState icon={ArrowLeftRightIcon} title="Tidak ada mutasi" body={jenis === "semua" ? `Belum ada mutasi tersinkron pada ${periodLabel}. Pilih periode lain atau tekan Sinkronkan Sekarang.` : `Tidak ada mutasi jenis ini pada ${periodLabel}. Pilih jenis atau periode lain.`} />}
          footer={<PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="mutasi" loading={stale} />}
          columns={[
            { key: "waktu", header: "Waktu", cell: (m) => <span className="tabular-nums">{when(m.provider_created_at)}</span> },
            { key: "jenis", header: "Jenis", className: "whitespace-normal", cell: (m) => <span className="font-medium">{m.type_label}</span> },
            { key: "ref", header: "Referensi", wrap: true, cell: (m) => <span className="tabular-nums"><span className="wrap-anywhere">{m.inv_number ?? m.invoice_id}</span>{invs(m) ? <span className="block max-w-56 text-xs whitespace-normal text-muted-foreground">{invs(m)}</span> : null}<span className="block text-xs">{toggle(m)}</span></span> },
            { key: "status", header: "Status", className: "whitespace-normal", cell: (m) => <><StatusBadge tone={m.status === "statusFailed" ? "danger" : !m.settled ? "muted" : unmatched(m) ? "warn" : "safe"} className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">{m.settled && unmatched(m) ? "Belum cocok semua" : m.status_label}</StatusBadge>{noEffect(m) ? <span className="mt-1 block text-xs text-muted-foreground">tidak mengubah saldo</span> : null}</> },
            { key: "jumlah", header: "Jumlah", align: "right", cell: (m) => <><Amount v={m.amount_idr} settled={m.settled} /><span className="block text-xs text-muted-foreground @[56rem]:hidden">Saldo {m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)}</span></> },
            { key: "saldo", header: "Saldo", align: "right", wide: true, cell: (m) => (m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)) },
          ]}
          mobile={(m) => (
            <div className="flex flex-col gap-1 text-base md:text-sm">
              <span className="flex justify-between gap-2"><span className="font-medium">{m.type_label}</span><span className="tabular-nums"><Amount v={m.amount_idr} settled={m.settled} /></span></span>
              <span className="text-muted-foreground tabular-nums">{when(m.provider_created_at)} · {m.inv_number ?? m.invoice_id}{invs(m) ? ` · ${invs(m)}` : ""}</span>
              {!m.settled ? <span className={m.status === "statusFailed" ? "font-medium text-danger" : "text-muted-foreground"}>Status: {m.status_label}{noEffect(m) ? " · tidak mengubah saldo" : ""}</span> : null}
              <span className="text-muted-foreground tabular-nums">Saldo {m.balance_amount_idr === null ? "—" : rp(m.balance_amount_idr)}{m.settled && unmatched(m) ? " · belum cocok semua" : ""}</span>
              {toggle(m)}
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}

/** The orders behind one mutation, opened under its row. `Jumlah` adds up to a COD payout. */
export function MutationLines({ name, settled, data: d, stale, notice, error, onRetry, onPage }: { name: string; settled: boolean; data: Paged<Line> | null; stale: boolean; notice: ReactNode; error: string | null; onRetry: () => void; onPage: (n: number) => void }) {
  if (error) return <div className="p-4"><ErrorState message={error} onRetry={onRetry} /></div>
  if (!d) return <div className="p-4"><LoadingState label="Memuat rincian" rows={2} /></div>
  if (!d.total) return <p className="px-4 py-3 text-base text-muted-foreground md:px-5 md:text-sm">Mengantar tidak mengirim rincian untuk mutasi ini.</p>
  const inv = (x: Line, phone?: boolean) => (x.slug ? <InvLink slug={x.slug} phone={phone} /> : <span className="text-muted-foreground">Tidak cocok dengan INV</span>)
  const money = (v: number | null) => (v === null ? "—" : rp(v))
  return (
    <div className={fade(stale)} aria-busy={stale}>
      {notice}
      <DataTableShell
        bare
        caption={`Rincian ${name}`}
        rows={d.items}
        rowKey={(x) => String(x.idx)}
        footer={d.totalPages > 1 ? <PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={onPage} itemLabel="kiriman" loading={stale} /> : null}
        columns={[
          { key: "inv", header: "INV", cell: (x) => inv(x) },
          { key: "resi", header: "Resi", cell: (x) => <span className="tabular-nums">{x.awb_number ?? "—"}</span> },
          { key: "cod", header: "Nilai COD", align: "right", cell: (x) => money(x.cod_amount_idr) },
          { key: "potongan", header: <span className="whitespace-normal">Potongan Mengantar</span>, align: "right", cell: (x) => money(x.estimated_special_price_idr) },
          { key: "jumlah", header: "Jumlah", align: "right", cell: (x) => <Amount v={x.amount_idr} settled={settled} /> },
        ]}
        mobile={(x) => (
          <div className="flex flex-col gap-1 text-base md:text-sm">
            <span className="flex items-center justify-between gap-2">{inv(x, true)}<span className="tabular-nums"><Amount v={x.amount_idr} settled={settled} /></span></span>
            <span className="text-muted-foreground tabular-nums">Resi {x.awb_number ?? "—"}</span>
            <span className="text-muted-foreground tabular-nums">Nilai COD {money(x.cod_amount_idr)} · Potongan Mengantar {money(x.estimated_special_price_idr)}</span>
          </div>
        )}
      />
    </div>
  )
}
