import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { ConfirmButton } from "../../../components/admin/confirm-button"
import { Link, useParams } from "@tanstack/react-router"
import { PrinterIcon } from "lucide-react"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { Textarea } from "../../../components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { AreaPicker, type Area } from "../../../components/area-picker"
import { api, ApiError } from "../../../lib/api"
import { sanitizeDigits, sanitizePhone } from "../../../lib/input"
import { fetchPrint, printPdf, PrintError, savedPdfFormat } from "../../../print/print"
import { ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { rp } from "../../kasir/quote-panel"
import { RecentInvNote } from "../recent-inv"
import { BATCH_STATE, type BulkRow, type BulkView } from "./shared"
import { BalanceAdvice } from "../../../components/balance-advice"
import { CheckboxField, ChoiceGroup, Panel, ItemList, StatusBadge, type StatusTone } from "../../../components/admin/page"

// `/kiriman/massal/:batch` (visual 07, spec 03 §1.3 steps 3–6): tabs `Siap` / `Perlu Diperbaiki` with inline fix →
// totals → `Buat n Kiriman` → dispatch progress → one payment for the batch → `Cetak Semua` (≤ 50 per PDF).
const newKey = () => crypto.randomUUID().replace(/-/g, "")
const DISPATCH_LABEL: Record<string, string> = { issued: "Resi terbit", provider_unpaid_hold: "Menunggu saldo", failed: "Perlu tindakan", draft: "Menunggu antrean", issuing_in_flight: "Diterbitkan…", reconciliation_needed: "Diperiksa", cancelled: "Dibatalkan" }

export function BatchPage() {
  const { batch } = useParams({ strict: false }) as { batch: string }
  const w = useWorkspace()
  const owner = isOwner(w)
  const [v, setV] = useState<BulkView | null>(null)
  const [loadedBatch, setLoadedBatch] = useState<string | null>(null)
  const [errState, setErrState] = useState<{ batch: string; msg: string } | null>(null)
  const [tabChoice, setTabChoice] = useState<"ready" | "fix" | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<BulkView>(`/bulk/${batch}`)
      .then((d) => {
        if (mine !== gen.current) return
        setErrState(null)
        setV(d)
        setLoadedBatch(batch)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setErrState({ batch, msg: e instanceof ApiError ? e.body.message : "Paket Massal tidak dapat dimuat." })
        setLoadedBatch(batch)
      })
  }, [batch])
  const updateView = useCallback((next: BulkView) => {
    // Invalidate any in-flight poll so stale rows never overwrite a freshly applied local mutation.
    gen.current++
    setV(next)
    setLoadedBatch(batch)
  }, [batch])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  // Checking and dispatch run in the background queue: refresh while they are in progress.
  const busy = v && loadedBatch === batch && (v.batch.state === "checking" || v.batch.state === "dispatching")
  useEffect(() => {
    if (!busy) return
    const t = setInterval(load, 2500)
    return () => clearInterval(t)
  }, [busy, load])
  const error = errState?.batch === batch ? errState.msg : null
  if (error) return <div><PageTitle title="Paket Massal" /><ErrorState message={error} onRetry={load} /></div>
  if (!v || loadedBatch !== batch) return <div><PageTitle title="Paket Massal" /><LoadingState label="Memuat Paket Massal" /></div>
  const ready = v.rows.filter((r) => r.state === "ready")
  const fix = v.rows.filter((r) => r.state === "needs_fix" || r.state === "pending")
  const leftOut = v.rows.filter((r) => r.state === "needs_fix")
  const created = v.rows.filter((r) => r.state === "created")
  const editable = ["draft", "checking", "ready"].includes(v.batch.state)
  const activeTab = tabChoice ?? (fix.length && !ready.length ? "fix" : "ready")
  return (
    <div className="pb-24 md:pb-0">
      <PageTitle title="Paket Massal" description={`${v.sender ? (v.sender.brand ?? v.sender.name) : "Pengirim"} · ${v.batch.file_name ?? "isian manual"} · ${BATCH_STATE[v.batch.state] ?? v.batch.state}`} />
      <Totals v={v} owner={owner} />
      {editable ? (
        <Tabs value={activeTab} onValueChange={(t) => setTabChoice(t as "ready" | "fix")} className="mt-5">
          <TabsList aria-label="Status baris">
            <TabsTrigger value="ready">Siap ({ready.length})</TabsTrigger>
            <TabsTrigger value="fix">Perlu Diperbaiki ({fix.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="ready"><ReadyList batch={batch} rows={ready} owner={owner} editing={editing} onEdit={setEditing} onChange={updateView} /></TabsContent>
          <TabsContent value="fix"><FixList batch={batch} rows={fix} onChange={updateView} /></TabsContent>
        </Tabs>
      ) : (
        <>
          <CreatedList rows={created} running={v.batch.state === "dispatching"} />
          {created.length && leftOut.length ? <LeftOutList rows={leftOut} /> : null}
        </>
      )}
      {editable ? <CreateBar batch={batch} n={ready.length} marked={ready.filter(isMarked).length} leftOut={leftOut.length} editing={ready.some((r) => r.row_no === editing) ? editing : null} onFail={load} pendingRows={v.rows.some((r) => r.state === "pending")} onDone={setV} advice={<BalanceAdvice owner={owner} sufficient={v.balance?.balance_sufficient} balance={v.balance} debitIdr={v.balance?.estimated_debit_idr} />} /> : null}
      {!editable && v.batch.state !== "cancelled" ? <AfterCreate v={v} reload={load} /> : null}
    </div>
  )
}

/** Who pays the COD fee of this batch's COD rows. A `none` batch still sends rows with a COD amount as buyer-pays. */
const codFeePayer = (mode: string) => (mode === "sender_bears_fee" ? "Ditanggung pengirim" : mode === "cod_all_in" ? "Termasuk harga COD" : "Ditanggung pembeli")

function Totals({ v, owner }: { v: BulkView; owner: boolean }) {
  const t = v.totals
  const hasCod = v.rows.some((r) => r.cod_goods_idr > 0)
  const item = (label: string, value: number, highlight = false) => (
    <div className={highlight ? "flex flex-col rounded-lg bg-brand-tint px-3 py-2" : "flex flex-col py-1"}>
      <dt className={`text-xs font-medium ${highlight ? "text-primary" : "text-muted-foreground"}`}>{label}</dt>
      <dd className={`text-base font-bold whitespace-nowrap tabular-nums md:text-lg ${highlight ? "text-primary" : "text-slate-950"}`}>{rp(value)}</dd>
    </div>
  )
  return (
    <Panel as="dl" className="grid grid-cols-2 items-center gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {item("Total tagihan loket", t.due, true)}
      {item("Ongkir", t.ongkir)}
      {item("COD ditagih", t.codCollected)}
      {hasCod ? (
        <div className="flex flex-col py-1">
          <dt className="text-xs font-medium text-muted-foreground">Biaya COD</dt>
          <dd className="text-sm font-semibold text-slate-950 md:text-base">{codFeePayer(v.batch.cod_fee_mode)}</dd>
        </div>
      ) : null}
      {item("Hak pengirim", t.senderPayable)}
      {owner && t.estimated_margin_idr !== undefined ? item("Perkiraan laba", t.estimated_margin_idr) : null}
    </Panel>
  )
}

const isMarked = (r: BulkRow) => r.recent_slug != null || r.same_as_row != null
const RowNote = ({ r }: { r: BulkRow }) => (isMarked(r) ? <RecentInvNote slug={r.recent_slug}>{r.same_as_row != null ? <span>Penerima sama dengan baris #{r.same_as_row}.</span> : null}</RecentInvNote> : null)

function ReadyList({ batch, rows, owner, editing, onEdit, onChange }: { batch: string; rows: BulkRow[]; owner: boolean; editing: number | null; onEdit: (rowNo: number | null) => void; onChange: (v: BulkView) => void }) {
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
  if (!rows.length) return <p className="py-4 text-base md:text-sm text-muted-foreground">Belum ada baris yang siap.</p>
  return (
    <ItemList>
      {rows.map((r) => (
        <li key={r.row_no} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-base md:text-sm">
          <span><span className="text-muted-foreground tabular-nums">#{r.row_no}</span> <span className="font-medium">{r.recipient_name}</span> · {r.area_label}</span>
          <span className="tabular-nums lg:ml-auto">{(r.weight_gram ?? 0).toLocaleString("id-ID")} g{r.cod_goods_idr ? ` · COD ${rp(r.cod_collection_total_idr ?? 0)}` : ""} · <span className="font-medium">{rp(r.counter_due_idr ?? 0)}</span>{owner && r.estimated_margin_idr != null ? <span className="text-muted-foreground"> · laba {rp(r.estimated_margin_idr)}</span> : null}</span>
          <div className="flex flex-wrap gap-2 max-lg:basis-full">
            <Button variant="outline" aria-expanded={open === r.row_no} disabled={open !== null && open !== r.row_no} onClick={() => onEdit(open === r.row_no ? null : r.row_no)}>{open === r.row_no ? "Batal ubah" : "Ubah"}<span className="sr-only"> baris {r.row_no}</span></Button>
            <ConfirmButton variant="ghost" disabled={removing !== null} confirmLabel={`Ya, hapus baris ${r.row_no}`} onConfirm={() => void remove(r.row_no)}>{removing === r.row_no ? "Menghapus…" : "Hapus"}<span className="sr-only"> baris {r.row_no}</span></ConfirmButton>
          </div>
          {isMarked(r) ? <div className="basis-full"><RowNote r={r} /></div> : null}
          {failed?.rowNo === r.row_no ? <p role="alert" className="basis-full text-danger">{failed.text}</p> : null}
          {open === r.row_no ? <FixRow batch={batch} r={r} inline onChange={(next) => { onEdit(null); onChange(next) }} /> : null}
        </li>
      ))}
    </ItemList>
  )
}

function FixList({ batch, rows, onChange }: { batch: string; rows: BulkRow[]; onChange: (v: BulkView) => void }) {
  if (!rows.length) return <p className="py-4 text-base md:text-sm text-muted-foreground">Semua baris sudah benar.</p>
  return (
    <ItemList className="flex flex-col">
      {rows.map((r) => <FixRow key={r.row_no} batch={batch} r={r} onChange={onChange} />)}
    </ItemList>
  )
}

/** `inline`: the form inside a ready row, whose line already shows the name, the note and `Hapus`. */
function FixRow({ batch, r, inline = false, onChange }: { batch: string; r: BulkRow; inline?: boolean; onChange: (v: BulkView) => void }) {
  const [cells, setCells] = useState<Record<string, string>>(r.raw)
  // A known area stays with the row: matched again from its text it could turn ambiguous.
  const [area, setArea] = useState<Area | null>(r.area_id ? { id: r.area_id, label: r.area_label ?? r.area_text ?? "", postalCode: r.raw.postalCode || null } : null)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const set = (k: string, val: string) => setCells((c) => ({ ...c, [k]: val }))
  // The chosen area is also the row's `Kecamatan/Kota` text; without it a row whose cell was empty stays invalid.
  const pickArea = (a: Area | null) => {
    setArea(a)
    setCells((c) => ({ ...c, areaText: a?.label.slice(0, 120) ?? "", postalCode: a?.postalCode ?? "" }))
  }
  async function save(remove = false) {
    if (pending) return
    setPending(true)
    setMsg(null)
    try {
      onChange(await api<BulkView>(`/bulk/${batch}/rows/${r.row_no}`, { body: remove ? { remove: true } : { cells, areaId: area?.id, areaLabel: area?.label } }))
    } catch (e) {
      setMsg(e instanceof ApiError ? e.body.message : "Gagal menyimpan baris.")
    } finally {
      setPending(false)
    }
  }
  if (r.state === "pending") return <li className="px-4 py-3 text-base md:text-sm text-muted-foreground">#{r.row_no} {r.recipient_name ?? r.raw.name} · sedang diperiksa…</li>
  const Box = inline ? "div" : "li"
  return (
    <Box className={inline ? "flex basis-full flex-col gap-3 pt-2" : "flex flex-col gap-3 p-4"}>
      {inline ? null : <p className="text-base md:text-sm"><span className="text-muted-foreground tabular-nums">#{r.row_no}</span> <span className="font-medium">{r.recipient_name ?? (r.raw.name || "Tanpa nama")}</span></p>}
      {inline ? null : <RowNote r={r} />}
      <ul className="flex flex-col gap-1">
        {r.errors.map((e) => <li key={e} className="border-l-4 border-danger pl-3 text-base md:text-sm font-medium text-danger">{e}</li>)}
      </ul>
      {r.candidates.length ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-base md:text-sm font-medium">Pilih kecamatan yang benar</legend>
          <ChoiceGroup
            label={`Kecamatan baris ${r.row_no}`}
            layout="column"
            value={area?.id ?? null}
            onValueChange={(id) => {
              const c = r.candidates.find((x) => x.id === id)
              if (c) {
                setArea({ id: c.id, label: c.label, postalCode: null })
                set("areaText", c.label.slice(0, 120))
              }
            }}
            choices={r.candidates.map((c) => ({ value: c.id, label: c.label }))}
          />
        </fieldset>
      ) : r.area_id || r.errors.some((e) => e.startsWith("Kecamatan")) ? (
        <AreaPicker label="Cari kecamatan tujuan" value={area} onChange={pickArea} />
      ) : null}
      <div className="grid gap-3 md:grid-cols-3">
        <Field><FieldLabel htmlFor={`fn${r.row_no}`}>Nama penerima</FieldLabel><Input id={`fn${r.row_no}`} maxLength={80} value={cells.name ?? ""} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field><FieldLabel htmlFor={`fp${r.row_no}`}>No HP</FieldLabel><Input id={`fp${r.row_no}`} type="tel" inputMode="tel" maxLength={20} value={cells.phone ?? ""} onChange={(e) => set("phone", sanitizePhone(e.target.value))} /></Field>
        <Field><FieldLabel htmlFor={`fi${r.row_no}`}>Isi paket</FieldLabel><Input id={`fi${r.row_no}`} maxLength={60} value={cells.content ?? ""} onChange={(e) => set("content", e.target.value)} /></Field>
        <Field className="md:col-span-3"><FieldLabel htmlFor={`fa${r.row_no}`}>Alamat</FieldLabel><Textarea id={`fa${r.row_no}`} rows={3} className="min-h-[5.5rem]" maxLength={200} value={cells.street ?? ""} onChange={(e) => set("street", e.target.value)} /></Field>
        <Field><FieldLabel htmlFor={`fb${r.row_no}`}>Berat (gram)</FieldLabel><Input id={`fb${r.row_no}`} inputMode="numeric" maxLength={6} className="tabular-nums" value={cells.weightGram ?? ""} onChange={(e) => set("weightGram", sanitizeDigits(e.target.value, 6))} /></Field>
        <Field><FieldLabel htmlFor={`fc${r.row_no}`}>COD (Rp)</FieldLabel><Input id={`fc${r.row_no}`} inputMode="numeric" maxLength={9} className="tabular-nums" value={cells.codIdr ?? ""} onChange={(e) => set("codIdr", sanitizeDigits(e.target.value, 9))} /></Field>
        <Field><FieldLabel htmlFor={`fv${r.row_no}`}>Nilai barang (Rp)</FieldLabel><Input id={`fv${r.row_no}`} inputMode="numeric" maxLength={9} className="tabular-nums" value={cells.declaredIdr ?? ""} onChange={(e) => set("declaredIdr", sanitizeDigits(e.target.value, 9))} /></Field>
        <div role="group" aria-label="Ukuran paket" className="grid grid-cols-3 gap-3 md:col-span-3">
          {([["lengthCm", "Panjang (cm)"], ["widthCm", "Lebar (cm)"], ["heightCm", "Tinggi (cm)"]] as const).map(([k, label]) => (
            <Field key={k}><FieldLabel htmlFor={`${k}${r.row_no}`}>{label}</FieldLabel><Input id={`${k}${r.row_no}`} inputMode="numeric" maxLength={3} className="tabular-nums" value={cells[k] ?? ""} onChange={(e) => set(k, sanitizeDigits(e.target.value, 3))} /></Field>
          ))}
        </div>
        <Field className="md:col-span-3"><FieldLabel htmlFor={`ft${r.row_no}`}>Catatan untuk kurir (opsional)</FieldLabel><Input id={`ft${r.row_no}`} maxLength={200} value={cells.note ?? ""} onChange={(e) => set("note", e.target.value)} placeholder="Maksimal 120 huruf, tanpa tautan" /></Field>
      </div>
      {msg ? <p role="alert" className="text-base md:text-sm text-danger">{msg}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => save(false)}>{pending ? "Memeriksa…" : "Simpan & Periksa"}</Button>
        {inline ? null : <Button variant="ghost" disabled={pending} onClick={() => save(true)}>Hapus baris</Button>}
      </div>
    </Box>
  )
}

function CreateBar({ batch, n, marked, leftOut, editing, pendingRows, onDone, onFail, advice }: { batch: string; n: number; marked: number; leftOut: number; editing: number | null; pendingRows: boolean; onDone: (v: BulkView) => void; onFail: () => void; advice: ReactNode }) {
  const [ack, setAck] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  async function create() {
    if (pending) return
    setPending(true)
    setMsg(null)
    try {
      onDone(await api<BulkView>(`/bulk/${batch}/create`, { body: { prohibitedAck: ack } }))
    } catch (e) {
      setMsg(e instanceof ApiError ? e.body.message : "Gagal membuat kiriman.")
      // The refusal may have sent rows back to be checked or fixed.
      onFail()
    } finally {
      setPending(false)
    }
  }
  return (
    <Panel as="div" className="mt-5 flex flex-col gap-3">
      <CheckboxField checked={ack} onCheckedChange={setAck}>
        Isi semua paket bukan barang terlarang
      </CheckboxField>
      {marked ? <p role="status" className="rounded-lg bg-warn-bg px-3 py-2 text-base text-warn md:text-sm">{marked} dari {n} paket siap punya penerima yang sama dengan kiriman 24 jam terakhir atau baris lain. Periksa tandanya di daftar. Kalau memang paket berbeda, lanjutkan saja.</p> : null}
      {n && leftOut ? <p role="status" className="rounded-lg bg-warn-bg px-3 py-2 text-base text-warn md:text-sm">{leftOut} baris belum diperbaiki dan tidak ikut dibuat. Setelah kiriman dibuat, baris itu hanya bisa dikirim lewat Paket Massal baru.</p> : null}
      {editing !== null ? <p role="status" className="text-base md:text-sm text-muted-foreground">Simpan atau batalkan dulu perubahan baris {editing}.</p> : null}
      {pendingRows ? <p className="text-base md:text-sm text-muted-foreground">Masih memeriksa sebagian baris…</p> : null}
      {advice}
      {msg ? <p role="alert" className="border-l-4 border-danger py-1 pl-3 text-base md:text-sm font-medium text-danger">{msg}</p> : null}
      <div><Button size="lg" disabled={pending || n === 0 || !ack || editing !== null} onClick={create}>{pending ? "Membuat…" : `Buat ${n} Kiriman`}</Button></div>
    </Panel>
  )
}

/** Not tried yet, or refused in passing (busy, account) and sent again by this run: the operator has nothing to do on it. */
const queued = (r: BulkRow, running: boolean) => running && r.dispatch_attempted_at === null && ["draft", "failed"].includes(r.dispatch_state ?? "")
/** The row's reason, except for a row that only waits its turn in the queue. */
const rowReason = (r: BulkRow, running: boolean) => (r.cause === "in_progress" || (r.cause === "busy" && queued(r, running)) || r.cause === "cancelled" || (r.cause === "not_issued" && running && !r.dispatch_error) ? null : r.cause_message)
/** Waiting or unknown is not a refusal: only a refused row is red. */
const WAITING = ["balance", "awb_pending", "unknown", "not_issued", "busy"]
const rowLabel = (r: BulkRow, running: boolean) => (queued(r, running) ? DISPATCH_LABEL.draft : r.cause === "awb_pending" ? "Menunggu nomor resi" : r.cause === "unknown" && r.dispatch_state === "provider_unpaid_hold" ? "Diperiksa" : DISPATCH_LABEL[r.dispatch_state ?? ""] ?? "Diperiksa")

const rowTone = (r: BulkRow, running: boolean): StatusTone =>
  r.awb_number || r.dispatch_state === "issued"
    ? "safe"
    : r.dispatch_state === "failed" && !queued(r, running)
      ? "danger"
      : r.dispatch_state === "provider_unpaid_hold" || r.dispatch_state === "reconciliation_needed" || r.cause === "awb_pending"
        ? "warn"
        : "muted"

function CreatedList({ rows, running }: { rows: BulkRow[]; running: boolean }) {
  return (
    <ItemList className="mt-5">
      {rows.map((r) => (
        <li key={r.row_no} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-base md:text-sm">
          <span>
            <Link to="/kiriman/$slug" params={{ slug: r.shipment_slug! }} className="font-medium text-primary underline-offset-4 hover:underline tabular-nums">INV {r.shipment_slug!.toUpperCase()}</Link> · {r.recipient_name} · {r.area_label}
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
function LeftOutList({ rows }: { rows: BulkRow[] }) {
  return (
    <section aria-labelledby="baris-tertinggal" className="mt-5">
      <h2 id="baris-tertinggal" className="text-base font-semibold text-slate-950">{rows.length} baris tidak ikut dibuat</h2>
      <p className="mt-1 text-base text-muted-foreground md:text-sm">Perbaiki datanya, lalu masukkan baris ini saja ke <Link to="/kasir/multi" className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 md:min-h-0">Paket Massal baru</Link>.</p>
      <ItemList className="mt-2">
        {rows.map((r) => (
          <li key={r.row_no} className="flex flex-col gap-1 px-4 py-3 text-base md:text-sm">
            <p><span className="text-muted-foreground tabular-nums">#{r.row_no}</span> <span className="font-medium">{r.recipient_name || "Tanpa nama"}</span>{r.recipient_phone ? <span className="tabular-nums"> · {r.recipient_phone}</span> : null}{r.area_label || r.area_text ? ` · ${r.area_label || r.area_text}` : ""}</p>
            {r.errors.map((e) => <p key={e} className="text-danger">{e}</p>)}
          </li>
        ))}
      </ItemList>
    </section>
  )
}

const summaryLine = (s: BulkView["summary"]) =>
  ([["Terbit", s.issued], ["Menunggu saldo", s.waiting_balance], ["Ditolak", s.rejected], ["Belum pasti", s.unknown], ["Belum dikirim", s.not_sent], ["Dibatalkan", s.cancelled]] as const)
    .filter(([label, n]) => n > 0 || label === "Terbit")
    .map(([label, n]) => `${label} ${n}`)
    .join(" · ")

function AfterCreate({ v, reload }: { v: BulkView; reload: () => void }) {
  const [method, setMethod] = useState<"qris" | "tunai" | "transfer">("qris")
  const [cash, setCash] = useState("")
  const [key] = useState(newKey)
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [pending, setPending] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState("")
  const issued = v.rows.filter((r) => r.awb_number).map((r) => r.shipment_slug!)
  // Any label printed before makes the server ask for a reason (it is recorded), as in Cetak Resi Massal.
  const reprint = v.rows.some((r) => r.awb_number && (r.print_count ?? 0) > 0)
  // As the server cancels them: a held or unknown INV exists at Mengantar and is cancelled on its own page.
  const unissued = v.rows.filter((r) => r.state === "created" && !r.awb_number && ["draft", "failed"].includes(r.dispatch_state ?? ""))
  // Mengantar refused the account: the run waits instead of failing every row (spec 09 §3.3).
  const stopped = v.batch.state === "dispatching" ? (v.rows.find((r) => r.cause === "access" && r.dispatch_attempted_at === null)?.cause_message ?? null) : null
  const leftOut = v.rows.filter((r) => r.state === "needs_fix").length
  const paid = v.batch.counter_payment_status === "paid"
  const outstanding = v.totals.outstanding
  const cashNum = Number(cash.replace(/\D/g, ""))
  async function pay() {
    if (pending) return
    setPending(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/app/bulk/${v.batch.id}/pay`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ method, expectedTotalIdr: outstanding, cashReceivedIdr: method === "tunai" ? cashNum : undefined }) })
      const j = (await res.json().catch(() => null)) as { ok: boolean; data?: { totalIdr: number; changeIdr: number | null }; error?: { message: string } } | null
      if (!j?.ok) {
        setMsg({ tone: "danger", text: j?.error?.message ?? "Pembayaran Paket Massal gagal dicatat. Coba lagi." })
        reload()
      } else {
        setMsg({ tone: "safe", text: `Lunas ${rp(j.data!.totalIdr)}${j.data!.changeIdr ? ` · kembalian ${rp(j.data!.changeIdr)}` : ""}.` })
        reload()
      }
    } catch {
      setMsg({ tone: "danger", text: "Koneksi terputus saat mencatat pembayaran. Coba lagi." })
    } finally {
      setPending(false)
    }
  }
  async function printAll() {
    if (printing || !issued.length) return
    setPrinting(true)
    setMsg(null)
    try {
      const format = await savedPdfFormat()
      // Print first batch of up to 50 labels; if more than 50, open subsequent chunks sequentially.
      for (let i = 0; i < issued.length; i += 50) {
        const { blob } = await fetchPrint({ slugs: issued.slice(i, i + 50), format, reason: reprint ? reason.trim() : undefined })
        printPdf(blob)
      }
      setReason("")
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof PrintError ? e.message : "Gagal menyiapkan label." })
    } finally {
      // Also after an error: labels of an earlier part may already count as printed.
      reload()
      setPrinting(false)
    }
  }
  async function cancelUnissued() {
    if (cancelling) return
    setCancelling(true)
    try {
      const r = await api<{ cancelled: number; skipped: number }>(`/bulk/${v.batch.id}/cancel-unissued`, { body: {} })
      setMsg({ tone: "safe", text: `${r.cancelled} kiriman dibatalkan${r.skipped ? `, ${r.skipped} dilewati (sudah dibayar — batalkan pembayarannya dulu)` : ""}.` })
      reload()
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof ApiError ? e.body.message : "Gagal membatalkan." })
    } finally {
      setCancelling(false)
    }
  }
  return (
    <Panel as="div" className="mt-5 flex flex-col gap-4">
      <p className="text-base md:text-sm font-medium tabular-nums">{v.batch.state === "dispatching" ? "Menerbitkan resi… " : ""}{summaryLine(v.summary)}{leftOut ? ` · Tidak ikut dibuat ${leftOut}` : ""}</p>
      {stopped ? <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-base font-medium text-danger md:text-sm">Penerbitan berhenti. {stopped} Paket yang belum dikirim dilanjutkan dari halaman ini setelah aksesnya pulih.</p> : null}
      {paid ? (
        <p className="text-base md:text-sm text-safe font-medium">Paket Massal sudah lunas{v.batch.change_idr ? ` · kembalian ${rp(v.batch.change_idr)}` : ""}.</p>
      ) : v.batch.counter_payment_status === "not_required" || outstanding === 0 ? (
        <p className="text-base md:text-sm font-medium">{v.totals.due > 0 ? "Semua tagihan loket Paket Massal ini sudah dibayar per INV." : "Tidak ada pembayaran di loket untuk Paket Massal ini (semua COD)."}</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <ToggleGroup value={[method]} onValueChange={(x) => x[0] && setMethod(x[0] as typeof method)} variant="outline" aria-label="Cara bayar" className="flex-wrap">
            <ToggleGroupItem value="qris">QRIS gerai</ToggleGroupItem>
            <ToggleGroupItem value="tunai">Tunai</ToggleGroupItem>
            <ToggleGroupItem value="transfer">Transfer</ToggleGroupItem>
          </ToggleGroup>
          {method === "tunai" ? (
            <Field>
              <FieldLabel htmlFor="uang">Uang diterima</FieldLabel>
              <div className="flex flex-wrap items-center gap-1.5">
                <Input id="uang" inputMode="numeric" className="w-40 tabular-nums" value={cash} onChange={(e) => setCash(e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")).toLocaleString("id-ID") : "")} />
                <Button type="button" variant="outline" size="sm" onClick={() => setCash(outstanding.toLocaleString("id-ID"))}>Uang pas</Button>
              </div>
              {cashNum >= outstanding ? <p className="text-xs font-medium text-safe tabular-nums">Kembalian {rp(cashNum - outstanding)}</p> : <p className="text-xs text-muted-foreground">Minimal {rp(outstanding)}.</p>}
            </Field>
          ) : null}
          <Button size="lg" disabled={pending || (method === "tunai" && cashNum < outstanding)} onClick={pay}>{pending ? "Memproses…" : `Tandai Lunas ${rp(outstanding)}`}</Button>
        </div>
      )}
      {msg ? <p role={msg.tone === "danger" ? "alert" : "status"} className={`border-l-4 py-1 pl-3 text-base md:text-sm font-medium ${msg.tone === "danger" ? "border-danger text-danger" : "border-safe text-safe"}`}>{msg.text}</p> : null}
      {reprint ? (
        <Field>
          <FieldLabel htmlFor="alasan-paket">Alasan cetak ulang (dicatat)</FieldLabel>
          <Input id="alasan-paket" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Contoh: label sobek" />
          <FieldDescription>Sebagian label sudah pernah dicetak. Isi minimal 3 karakter untuk mencetak lagi.</FieldDescription>
        </Field>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={printing || issued.length === 0 || (reprint && reason.trim().length < 3)} onClick={printAll}><PrinterIcon aria-hidden /> {printing ? "Menyiapkan…" : `Cetak Semua (${issued.length})`}</Button>
        {unissued.length ? <ConfirmButton variant="ghost" disabled={cancelling} confirmLabel={`Ya, batalkan ${unissued.length} kiriman`} onConfirm={() => void cancelUnissued()}>{cancelling ? "Membatalkan…" : `Batalkan yang Belum Terbit (${unissued.length})`}</ConfirmButton> : null}
      </div>
    </Panel>
  )
}
