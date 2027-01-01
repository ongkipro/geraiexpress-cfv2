import { rowTooLong } from "@gx/domain/bulk"
import { Link } from "@tanstack/react-router"
import { AlertTriangleIcon, CheckCircle2Icon } from "lucide-react"
import { useMemo, useState } from "react"
import { ConfirmButton } from "../../../components/admin/confirm-button"
import { EmptyState, ItemList, SectionCard, StatusBadge, type StatusTone } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { AreaPicker, type Area } from "../../../components/area-picker"
import { Button } from "../../../components/ui/button"
import { Field, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { Textarea } from "../../../components/ui/textarea"
import { api, ApiError } from "../../../lib/api"
import { sanitizeCm, sanitizeDigits, sanitizePhone, wholeCm } from "../../../lib/input"
import { addressRoom, LABEL_INPUT_MAX, nameRoom } from "../../../lib/label-room"
import { LabelRoomNote } from "../../../components/label-room-note"
import { rp } from "../../kasir/quote-panel"
import { RecentInvNote } from "../recent-inv"
import { DISPATCH_LABEL } from "./batch-actions"
import { type BulkRow, type BulkView } from "./shared"

export const isMarked = (r: BulkRow) => r.recent_slug != null || r.same_as_row != null
export const RowNote = ({ r }: { r: BulkRow }) => (isMarked(r) ? <RecentInvNote slug={r.recent_slug}>{r.same_as_row != null ? <span>Penerima sama dengan baris #{r.same_as_row}.</span> : null}</RecentInvNote> : null)

export function ReadyList({ batch, rows, owner, editing, onEdit, onChange }: { batch: string; rows: BulkRow[]; owner: boolean; editing: number | null; onEdit: (rowNo: number | null) => void; onChange: (v: BulkView) => void }) {
  const [removing, setRemoving] = useState<number | null>(null)
  const [failed, setFailed] = useState<{ rowNo: number; text: string } | null>(null)
  async function remove(rowNo: number) {
    if (removing !== null) return
    setRemoving(rowNo)
    setFailed(null)
    try {
      onChange(await api<BulkView>(`/bulk/${batch}/rows/${rowNo}`, { body: { remove: true } }))
      if (editing === rowNo) onEdit(null)
    } catch (e) {
      setFailed({ rowNo, text: e instanceof ApiError ? e.body.message : "Gagal menghapus baris." })
    } finally {
      setRemoving(null)
    }
  }
  // One row is edited at a time: an unsaved change is never lost by opening another row, nor created at its old price.
  const open = rows.some((r) => r.row_no === editing) ? editing : null
  if (!rows.length) return <EmptyState title="Belum ada baris yang siap." />
  return (
    <ItemList>
      {rows.map((r) => (
        <li key={r.row_no} className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-base md:text-sm ${open === r.row_no ? "bg-brand-tint/35" : ""}`}>
          <span><span className="text-muted-foreground tabular-nums">#{r.row_no}</span> <span className="font-medium">{r.recipient_name}</span> · {r.area_label}</span>
          <span className="tabular-nums lg:ml-auto">{(r.weight_gram ?? 0).toLocaleString("id-ID")} g{r.cod_goods_idr ? ` · COD ${rp(r.cod_collection_total_idr ?? 0)} · bayar di loket ` : " · "}<span className="font-medium">{rp(r.counter_due_idr ?? 0)}</span>{owner && r.estimated_margin_idr != null ? <span className="text-muted-foreground"> · laba {rp(r.estimated_margin_idr)}</span> : null}</span>
          <div className="flex flex-wrap gap-2 max-lg:basis-full">
            <Button variant="outline" size="sm" className="max-md:min-h-11" aria-expanded={open === r.row_no} disabled={open !== null && open !== r.row_no} onClick={() => onEdit(open === r.row_no ? null : r.row_no)}>{open === r.row_no ? "Batal ubah" : "Ubah"}<span className="sr-only"> baris {r.row_no}</span></Button>
            <ConfirmButton variant="ghost" size="sm" className="text-muted-foreground hover:text-danger max-md:min-h-11" disabled={removing !== null} confirmLabel={`Ya, hapus baris ${r.row_no}`} onConfirm={() => void remove(r.row_no)}>{removing === r.row_no ? "Menghapus…" : "Hapus"}<span className="sr-only"> baris {r.row_no}</span></ConfirmButton>
          </div>
          {isMarked(r) ? <div className="basis-full"><RowNote r={r} /></div> : null}
          {failed?.rowNo === r.row_no ? <div className="basis-full"><FormAlert>{failed.text}</FormAlert></div> : null}
          {open === r.row_no ? <FixRow batch={batch} r={r} inline onChange={(next) => { onEdit(null); onChange(next) }} /> : null}
        </li>
      ))}
    </ItemList>
  )
}

export function FixList({ batch, rows, onChange }: { batch: string; rows: BulkRow[]; onChange: (v: BulkView) => void }) {
  if (!rows.length) return <EmptyState icon={CheckCircle2Icon} tone="safe" title="Semua baris sudah benar." />
  return (
    <ItemList className="flex flex-col">
      {rows.map((r) => <FixRow key={r.row_no} batch={batch} r={r} onChange={onChange} />)}
    </ItemList>
  )
}

/** `inline`: the form inside a ready row, whose line already shows the name, the note and `Hapus`. */
export function FixRow({ batch, r, inline = false, onChange }: { batch: string; r: BulkRow; inline?: boolean; onChange: (v: BulkView) => void }) {
  const [cells, setCells] = useState<Record<string, string>>(r.raw)
  // A known area stays with the row: matched again from its text it could turn ambiguous.
  const [area, setArea] = useState<Area | null>(r.area_id ? { id: r.area_id, label: r.area_label ?? r.area_text ?? "", postalCode: r.raw.postalCode || null } : null)
  // A row refused before its area was read (a wrong phone number): the text of the file is matched on the next save.
  const unread = r.candidates.length === 0 && !r.errors.some((e) => /^(?:Kecamatan|Kelurahan|Kode pos)/.test(e))
  const suggest = useMemo<Area[]>(() => r.candidates.map((c) => ({ ...c, postalCode: c.postalCode ?? null })), [r.candidates])
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const room = addressRoom(cells.street ?? "")
  const nameSpace = nameRoom(cells.name ?? "")
  const set = (k: string, val: string) => setCells((c) => ({ ...c, [k]: val }))
  // The chosen area is also the row's `Kecamatan/Kota` text; without it a row whose cell was empty stays invalid.
  const pickArea = (a: Area | null) => {
    setArea(a)
    // Cleared again on a row whose text nobody read yet: that text is what the next save checks.
    const kept = unread ? r.raw : null
    setCells((c) => ({ ...c, areaText: a?.label.slice(0, 120) ?? kept?.areaText ?? "", postalCode: (a ? a.postalCode : kept?.postalCode) ?? "" }))
  }
  async function save(remove = false) {
    if (pending) return
    if (!remove && (nameSpace.error || room.error)) return document.getElementById(`${nameSpace.error ? "fn" : "fa"}${r.row_no}`)?.focus()
    setPending(true)
    setMsg(null)
    // Whole cm like the counter; a size that cannot be read goes as typed and the row check names it.
    const sizes = Object.fromEntries(["lengthCm", "widthCm", "heightCm"].flatMap((k) => (cells[k]?.trim() && Number.isFinite(wholeCm(cells[k])) ? [[k, String(wholeCm(cells[k]))]] : [])))
    try {
      onChange(await api<BulkView>(`/bulk/${batch}/rows/${r.row_no}`, { body: remove ? { remove: true } : { cells: { ...cells, ...sizes }, areaId: area?.id, areaLabel: area?.label } }))
    } catch (e) {
      setMsg(e instanceof ApiError ? e.body.message : "Gagal menyimpan baris.")
    } finally {
      setPending(false)
    }
  }
  if (r.state === "pending") return <li className="px-4 py-3 text-base md:text-sm text-muted-foreground">#{r.row_no} {r.recipient_name ?? r.raw.name} · sedang diperiksa…</li>
  const Box = inline ? "div" : "li"
  const saidAtField = rowTooLong(r.raw.name, r.raw.street)
  return (
    <Box className={inline ? "mt-2 flex basis-full flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5" : "flex flex-col gap-3 p-4"}>
      {inline ? null : <p className="text-base md:text-sm"><span className="text-muted-foreground tabular-nums">#{r.row_no}</span> <span className="font-medium">{r.recipient_name ?? (r.raw.name || "Tanpa nama")}</span></p>}
      {inline ? null : <RowNote r={r} />}
      <ul className="flex flex-col gap-1">
        {/* A long name or address is said live at its field. */}
        {r.errors.filter((e) => !saidAtField.includes(e)).map((e) => <li key={e} className="text-base font-medium text-danger md:text-sm">{e}</li>)}
      </ul>
      {!area && r.area_text ? <p className="text-base text-muted-foreground md:text-sm">Tertulis: <span className="font-medium text-slate-950">{r.area_text}</span>{unread ? " · dicek saat disimpan" : null}</p> : null}
      {/* Always offered: a wrong district can also show up as another reason (`Kurir tidak melayani rute`). */}
      <AreaPicker label="Kecamatan tujuan" value={area} onChange={pickArea} suggest={suggest} suggestText={r.area_text ?? ""} />
      <div className="grid gap-3 md:grid-cols-3">
        <Field><FieldLabel htmlFor={`fn${r.row_no}`}>Nama penerima</FieldLabel><Input id={`fn${r.row_no}`} maxLength={LABEL_INPUT_MAX} value={cells.name ?? ""} onChange={(e) => set("name", e.target.value)} aria-invalid={nameSpace.error ? true : undefined} aria-describedby={`fnr${r.row_no}`} /><LabelRoomNote id={`fnr${r.row_no}`} room={nameSpace} /></Field>
        <Field><FieldLabel htmlFor={`fp${r.row_no}`}>No HP</FieldLabel><Input id={`fp${r.row_no}`} type="tel" inputMode="tel" maxLength={20} value={cells.phone ?? ""} onChange={(e) => set("phone", sanitizePhone(e.target.value))} /></Field>
        <Field><FieldLabel htmlFor={`fi${r.row_no}`}>Isi paket</FieldLabel><Input id={`fi${r.row_no}`} maxLength={60} value={cells.content ?? ""} onChange={(e) => set("content", e.target.value)} /></Field>
        <Field className="md:col-span-3"><FieldLabel htmlFor={`fa${r.row_no}`}>Alamat</FieldLabel><Textarea id={`fa${r.row_no}`} rows={3} className="min-h-[5.5rem]" maxLength={LABEL_INPUT_MAX} value={cells.street ?? ""} onChange={(e) => set("street", e.target.value)} aria-invalid={room.error ? true : undefined} aria-describedby={`far${r.row_no}`} /><LabelRoomNote id={`far${r.row_no}`} room={room} /></Field>
        <Field><FieldLabel htmlFor={`fb${r.row_no}`}>Berat (gram)</FieldLabel><Input id={`fb${r.row_no}`} inputMode="numeric" maxLength={6} className="tabular-nums" value={cells.weightGram ?? ""} onChange={(e) => set("weightGram", sanitizeDigits(e.target.value, 6))} /></Field>
        <Field><FieldLabel htmlFor={`fc${r.row_no}`}>COD (Rp)</FieldLabel><Input id={`fc${r.row_no}`} inputMode="numeric" maxLength={9} className="tabular-nums" value={cells.codIdr ?? ""} onChange={(e) => set("codIdr", sanitizeDigits(e.target.value, 9))} /></Field>
        <Field><FieldLabel htmlFor={`fv${r.row_no}`}>Nilai barang (Rp)</FieldLabel><Input id={`fv${r.row_no}`} inputMode="numeric" maxLength={9} className="tabular-nums" value={cells.declaredIdr ?? ""} onChange={(e) => set("declaredIdr", sanitizeDigits(e.target.value, 9))} /></Field>
        <div role="group" aria-label="Ukuran paket" className="grid grid-cols-3 gap-3 md:col-span-3">
          {([["lengthCm", "Panjang (cm)"], ["widthCm", "Lebar (cm)"], ["heightCm", "Tinggi (cm)"]] as const).map(([k, label]) => (
            <Field key={k}><FieldLabel htmlFor={`${k}${r.row_no}`}>{label}</FieldLabel><Input id={`${k}${r.row_no}`} inputMode="decimal" maxLength={5} className="tabular-nums" value={cells[k] ?? ""} onChange={(e) => set(k, sanitizeCm(e.target.value))} /></Field>
          ))}
        </div>
        <Field className="md:col-span-3"><FieldLabel htmlFor={`ft${r.row_no}`}>Catatan untuk kurir (opsional)</FieldLabel><Input id={`ft${r.row_no}`} maxLength={200} value={cells.note ?? ""} onChange={(e) => set("note", e.target.value)} placeholder="Maksimal 120 huruf, tanpa tautan" /></Field>
      </div>
      {msg ? <FormAlert>{msg}</FormAlert> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => save(false)}>{pending ? "Memeriksa…" : "Simpan & Periksa"}</Button>
        {inline ? null : <ConfirmButton variant="ghost" disabled={pending} confirmLabel={`Ya, hapus baris ${r.row_no}`} onConfirm={() => void save(true)}>Hapus baris</ConfirmButton>}
      </div>
    </Box>
  )
}

/** Not tried yet, or refused in passing (busy, account) and sent again by this run: the operator has nothing to do on it. */
export const queued = (r: BulkRow, running: boolean) => running && r.dispatch_attempted_at === null && ["draft", "failed"].includes(r.dispatch_state ?? "")
/** The row's reason, except for a row that only waits its turn in the queue. */
export const rowReason = (r: BulkRow, running: boolean) => (r.cause === "in_progress" || (r.cause === "busy" && queued(r, running)) || r.cause === "cancelled" || (r.cause === "not_issued" && running && !r.dispatch_error) ? null : r.cause_message)
/** Waiting or unknown is not a refusal: only a refused row is red. */
export const WAITING = ["balance", "awb_pending", "unknown", "not_issued", "busy"]
export const rowLabel = (r: BulkRow, running: boolean) => (queued(r, running) ? DISPATCH_LABEL.draft : r.cause === "awb_pending" ? "Menunggu nomor resi" : r.cause === "unknown" && r.dispatch_state === "provider_unpaid_hold" ? "Diperiksa" : DISPATCH_LABEL[r.dispatch_state ?? ""] ?? "Diperiksa")

export const rowTone = (r: BulkRow, running: boolean): StatusTone =>
  r.awb_number || r.dispatch_state === "issued"
    ? "safe"
    : r.dispatch_state === "failed" && !queued(r, running)
      ? "danger"
      : r.dispatch_state === "provider_unpaid_hold" || r.dispatch_state === "reconciliation_needed" || r.cause === "awb_pending"
        ? "warn"
        : "muted"

export function CreatedList({ rows, running }: { rows: BulkRow[]; running: boolean }) {
  return (
    <ItemList className="mt-5">
      {rows.map((r) => (
        <li key={r.row_no} className="relative flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-base md:text-sm">
          <span className="min-w-0 leading-snug">
            <Link to="/kiriman/$slug" params={{ slug: r.shipment_slug! }} className="font-medium text-primary underline-offset-4 after:absolute after:inset-0 after:content-[''] hover:underline tabular-nums">INV {r.shipment_slug!.toUpperCase()}</Link> · {r.recipient_name} · {r.area_label}
          </span>
          <span className="tabular-nums">
            {r.awb_number ? (
              <StatusBadge tone="safe"><span className="font-mono">{r.awb_number}</span></StatusBadge>
            ) : (
              <StatusBadge tone={rowTone(r, running)}>{rowLabel(r, running)}</StatusBadge>
            )}
          </span>
          {rowReason(r, running) ? <p className={`basis-full ${WAITING.includes(r.cause ?? "") ? "text-muted-foreground" : "text-danger"}`}>{rowReason(r, running)}</p> : null}
        </li>
      ))}
    </ItemList>
  )
}

/** Rows that never became an INV: the batch is closed for them, so they are named with what was wrong. */
export function LeftOutList({ rows }: { rows: BulkRow[] }) {
  return (
    <SectionCard
      id="baris-tertinggal"
      icon={AlertTriangleIcon}
      title={`${rows.length} baris tidak ikut dibuat`}
      description={
        <>
          Perbaiki datanya, lalu masukkan baris ini saja ke <Link to="/kasir/multi" className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4 md:min-h-0">Paket Massal baru</Link>.
        </>
      }
      flush
      className="mt-5 border-warn/40"
    >
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => (
          <li key={r.row_no} className="flex flex-col gap-1 px-4 py-3 text-base md:px-5 md:text-sm">
            <p><span className="text-muted-foreground tabular-nums">#{r.row_no}</span> <span className="font-medium text-slate-950">{r.recipient_name || "Tanpa nama"}</span>{r.recipient_phone ? <span className="tabular-nums"> · {r.recipient_phone}</span> : null}{r.area_label || r.area_text ? ` · ${r.area_label || r.area_text}` : ""}</p>
            {r.errors.map((e) => <p key={e} className="text-danger">{e}</p>)}
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}
