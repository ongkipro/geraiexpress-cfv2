import { Link } from "@tanstack/react-router"
import { CircleCheckIcon, ScaleIcon, Undo2Icon } from "lucide-react"
import { useState } from "react"
import { DataTableShell } from "../../components/admin/data-table"
import { CheckboxField, SectionCard } from "../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../components/admin/pagination"
import { ReasonForm } from "../../components/admin/reason-form"
import { FormAlert } from "../../components/auth/auth-card"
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
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [closed, setClosed] = useState<number | null>(null)
  const open = rows.filter((x) => !done.has(x.id))
  const note = closed === null ? null : <FormAlert tone="safe" className="px-4 py-3 md:px-6">{closed} Selisih diselesaikan.</FormAlert>
  if (!open.length) {
    return (
      <SectionCard id="selisih" icon={ScaleIcon} tone="safe" title="Selisih" flush>
        {note}
        {/* All of a full list closed: older ones may follow with the reload, so this is not "none" yet. */}
        {rows.length < LIST_LIMIT ? <EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada selisih" body="Semua mutasi Mengantar cocok dengan kiriman gerai." /> : null}
      </SectionCard>
    )
  }
  const paged = paginate(open, page, DEFAULT_PAGE_SIZE)
  const shown = paged.items.map((x) => x.id)
  // A chosen row that left the list (matched by a sync, or closed elsewhere) no longer counts.
  const picked = open.filter((x) => chosen.has(x.id)).map((x) => x.id)
  function choose(ids: string[], on: boolean) {
    setClosed(null)
    setChosen((c) => new Set(on ? [...c, ...ids] : [...c].filter((id) => !ids.includes(id))))
  }
  async function resolveChosen(why: string) {
    const r = await api<{ resolved: number }>("/finance/discrepancies/resolve", { body: { ids: picked, reason: why } })
    setDone((d) => new Set([...d, ...picked]))
    setChosen(new Set())
    setClosed(r.resolved)
    onResolved()
  }
  async function resolve(id: string) {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await api(`/finance/discrepancies/${id}/resolve`, { body: { reason } })
      setDone((d) => new Set(d).add(id))
      setClosing(null)
      setReason("")
      setClosed(1)
      onResolved()
    } catch (e) {
      setError(e instanceof ApiError ? e.body.message : "Gagal menyelesaikan selisih.")
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard id="selisih" icon={ScaleIcon} tone="warn" title="Selisih" description={rows.length >= LIST_LIMIT ? `${LIST_LIMIT} selisih terbaru; yang lebih lama muncul setelah ini diselesaikan` : "Semua mutasi yang saat ini belum cocok dengan kiriman gerai"} flush>
      {shown.length > 1 ? <CheckboxField className="border-b px-4 md:px-6" checked={shown.every((id) => chosen.has(id))} onCheckedChange={(on) => choose(shown, on)}>Pilih semua</CheckboxField> : null}
      {picked.length ? (
        <div className="border-b bg-slate-50 px-4 pt-3 md:px-6">
          <p aria-live="polite" className="text-base font-medium tabular-nums md:text-sm">{picked.length} dipilih</p>
          <ReasonForm title="Selesaikan Selisih yang dipilih" label="Alasan (dicatat)" submitLabel={`Selesaikan ${picked.length} Selisih`} cancelLabel="Batal" autoFocus={false} onSubmit={resolveChosen} onCancel={() => choose(picked, false)} />
        </div>
      ) : note}
      <ul className="divide-y">
        {paged.items.map((x) => (
          <li key={x.id} className="flex flex-col gap-2 px-4 py-3 text-base md:px-6 md:text-sm">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <CheckboxField align="start" className="min-w-0 flex-1 py-0" checked={chosen.has(x.id)} onCheckedChange={(on) => choose([x.id], on)}>
                <span className="flex flex-col gap-1">
                  <span className="font-medium">{KIND_LABEL[x.kind] ?? "Selisih"}{x.shipment_slug && !x.shipment_slug.startsWith("#") ? <> · <Link to="/kiriman/$slug" params={{ slug: x.shipment_slug }} className="text-primary underline-offset-4 hover:underline tabular-nums">INV {x.shipment_slug.toUpperCase()}</Link></> : null}</span>
                  <span className="text-muted-foreground">{x.detail}{x.expected_idr !== null || x.actual_idr !== null ? ` · perkiraan ${x.expected_idr === null ? "—" : rp(x.expected_idr)}, tercatat ${x.actual_idr === null ? "—" : rp(x.actual_idr)}` : ""} · {when(x.created_at)}</span>
                </span>
              </CheckboxField>
              {closing !== x.id ? (
                <div className="pl-8.5 sm:shrink-0 sm:pl-0">
                  <Button variant="outline" size="sm" onClick={() => { setClosing(x.id); setReason(""); setError(null) }}>Tandai Selesai</Button>
                </div>
              ) : null}
            </div>
            {closing === x.id ? (
              <div className="flex flex-col gap-2 pl-8.5 md:pl-7">
                <div className="flex flex-wrap items-end gap-2">
                  <Field className="min-w-0 md:flex-1">
                    <FieldLabel htmlFor={`alasan-${x.id}`}>Alasan (dicatat, min. 5 karakter)</FieldLabel>
                    <Input id={`alasan-${x.id}`} placeholder="Contoh: selisih pembulatan sudah dikonfirmasi CS Mengantar" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
                  </Field>
                  <Button variant="outline" disabled={pending} onClick={() => setClosing(null)}>Batal</Button>
                  <Button disabled={pending || reason.trim().length < 5} onClick={() => resolve(x.id)}>{pending ? "Menyimpan…" : "Tandai Selesai"}</Button>
                </div>
                {error ? <FormAlert>{error}</FormAlert> : null}
              </div>
            ) : null}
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
    <SectionCard id="cadangan" icon={Undo2Icon} tone="violet" title="Cadangan Retur" description="Saldo yang ditahan untuk retur atau sengketa, umumnya paling lama 14 hari setelah paket kembali. Retur SPX tidak dicadangkan karena Mengantar tidak menagih ongkirnya, sesuai ketentuan SPX." flush>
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
          <div className="flex flex-col gap-1 text-base md:text-sm">
            <span className="flex items-center justify-between gap-2"><Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums">INV {r.slug.toUpperCase()}</Link><span className="font-medium tabular-nums">{rp(r.amount_idr)}</span></span>
            <span className="text-muted-foreground">{reserveLabel(r)}</span>
          </div>
        )}
      />
    </SectionCard>
  )
}
