import { Link } from "@tanstack/react-router"
import { CircleCheckIcon, ScaleIcon, Undo2Icon } from "lucide-react"
import { useState } from "react"
import { DataTableShell } from "../../components/admin/data-table"
import { SectionCard } from "../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../components/admin/pagination"
import { Button } from "../../components/ui/button"
import { Field, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { api, ApiError } from "../../lib/api"
import { EmptyState } from "../../shell/states"
import { rp } from "../kasir/quote-panel"
import { type Discrepancy, type Reserve, KIND_LABEL, LIST_LIMIT, when } from "./types"

export function Discrepancies({ rows, onResolved }: { rows: Discrepancy[]; onResolved: () => void }) {
  const [page, setPage] = useState(1)
  const [closing, setClosing] = useState<string | null>(null)
  const [reason, setReason] = useState("")
  const [done, setDone] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const open = rows.filter((x) => !done.has(x.id))
  if (!open.length) {
    return (
      <SectionCard id="selisih" icon={ScaleIcon} title="Selisih" description="Semua mutasi cocok dengan kiriman gerai">
        <EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada selisih" body="Semua mutasi Mengantar cocok dengan kiriman gerai." />
      </SectionCard>
    )
  }
  const paged = paginate(open, page, DEFAULT_PAGE_SIZE)
  async function resolve(id: string) {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await api(`/finance/discrepancies/${id}/resolve`, { body: { reason } })
      setDone((d) => new Set(d).add(id))
      setClosing(null)
      setReason("")
      onResolved()
    } catch (e) {
      setError(e instanceof ApiError ? e.body.message : "Gagal menyelesaikan selisih.")
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard id="selisih" icon={ScaleIcon} title="Selisih" description={rows.length >= LIST_LIMIT ? `${LIST_LIMIT} selisih terbaru; yang lebih lama muncul setelah ini diselesaikan` : "Semua mutasi yang saat ini belum cocok dengan kiriman gerai"} flush>
      <ul className="divide-y">
        {paged.items.map((x) => (
          <li key={x.id} className="flex flex-col gap-2 px-4 py-3 text-base md:text-sm md:px-6">
            <span className="font-medium">{KIND_LABEL[x.kind] ?? "Selisih"}{x.shipment_slug && !x.shipment_slug.startsWith("#") ? <> · <Link to="/kiriman/$slug" params={{ slug: x.shipment_slug }} className="text-primary underline-offset-4 hover:underline tabular-nums">INV {x.shipment_slug.toUpperCase()}</Link></> : null}</span>
            <span className="text-muted-foreground">{x.detail}{x.expected_idr !== null || x.actual_idr !== null ? ` · perkiraan ${x.expected_idr === null ? "—" : rp(x.expected_idr)}, tercatat ${x.actual_idr === null ? "—" : rp(x.actual_idr)}` : ""} · {when(x.created_at)}</span>
            {closing === x.id ? (
              <div className="flex flex-wrap items-end gap-2">
                <Field className="min-w-0 flex-1">
                  <FieldLabel htmlFor={`alasan-${x.id}`}>Alasan (dicatat, min. 5 karakter)</FieldLabel>
                  <Input id={`alasan-${x.id}`} placeholder="Contoh: selisih pembulatan sudah dikonfirmasi CS Mengantar" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
                </Field>
                <Button variant="outline" disabled={pending} onClick={() => setClosing(null)}>Batal</Button>
                <Button disabled={pending || reason.trim().length < 5} onClick={() => resolve(x.id)}>{pending ? "Menyimpan…" : "Tandai Selesai"}</Button>
              </div>
            ) : (
              <div><Button variant="outline" onClick={() => { setClosing(x.id); setReason("") }}>Tandai Selesai</Button></div>
            )}
            {closing === x.id && error ? <p role="alert" className="text-danger">{error}</p> : null}
          </li>
        ))}
      </ul>
      <div className="border-t border-slate-100 px-4 py-3 md:px-6">
        <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel={rows.length >= LIST_LIMIT ? "selisih terbaru" : "selisih"} />
      </div>
    </SectionCard>
  )
}

const BACK = new Set(["provider_returned", "rts_at_gerai", "rts_returned_to_sender"])
const reserveLabel = (r: Reserve) => (r.kind === "sengketa" ? "Penyesuaian berat/tujuan" : r.kind === "tagihan" ? "Tagihan ongkir retur, belum dipotong Mengantar" : BACK.has(r.status) ? "Menunggu tagihan ongkir retur dari Mengantar" : "Retur (ongkir + perkiraan biaya retur)")

export function ReserveList({ rows }: { rows: Reserve[] }) {
  const [page, setPage] = useState(1)
  const paged = paginate(rows, page, DEFAULT_PAGE_SIZE)
  return (
    <SectionCard id="cadangan" icon={Undo2Icon} title="Cadangan Retur" description="Saldo yang saat ini ditahan untuk retur atau sengketa. Paket yang sudah kembali ditahan sampai ongkir returnya ditagih, paling lama 14 hari; bila waktu kembalinya tidak tercatat, sampai tagihannya masuk. Retur SPX tidak dicadangkan karena Mengantar tidak menagih ongkirnya, sesuai ketentuan SPX." flush>
      <DataTableShell
        bare
        caption="Cadangan retur"
        rows={paged.items}
        rowKey={(r) => `${r.kind}-${r.slug}`}
        empty={<EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada cadangan" body="Saldo tidak ditahan untuk retur atau sengketa saat ini." />}
        footer={<PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="cadangan" />}
        columns={[
          { key: "inv", header: "INV", cell: (r) => <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums md:min-h-6">INV {r.slug.toUpperCase()}</Link> },
          { key: "jenis", header: "Jenis", cell: (r) => <span className="whitespace-normal">{reserveLabel(r)}</span> },
          { key: "jumlah", header: "Jumlah", align: "right", cell: (r) => <span className="font-medium">{rp(r.amount_idr)}</span> },
        ]}
        mobile={(r) => (
          <div className="flex flex-col gap-1 text-base">
            <span className="flex items-center justify-between gap-2"><Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums">INV {r.slug.toUpperCase()}</Link><span className="font-medium tabular-nums">{rp(r.amount_idr)}</span></span>
            <span className="text-muted-foreground">{reserveLabel(r)}</span>
          </div>
        )}
      />
    </SectionCard>
  )
}
