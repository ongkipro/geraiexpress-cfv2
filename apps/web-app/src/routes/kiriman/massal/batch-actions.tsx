import { PrinterIcon } from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"
import { ConfirmButton } from "../../../components/admin/confirm-button"
import { CheckboxField, Panel } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { api, ApiError } from "../../../lib/api"
import type { PosConfig } from "../../../lib/pos-config"
import { fetchPrint, printPdf, PrintError, savedPdfFormat } from "../../../print/print"
import { money, rp } from "../../kasir/quote-panel"
import { feeLeftOut, issueProgress, labelPart, payNote, reprintParts, type BulkView, type HeldLabels, type LabelsSeen } from "./shared"

// `/kiriman/massal/:batch` (visual 07, spec 03 §1.3 steps 3–6): tabs `Siap` / `Perlu Diperbaiki` with inline fix →
// totals → `Buat n Kiriman` → dispatch progress → one payment for the batch → new labels, 50 a press.
export const newKey = () => crypto.randomUUID().replace(/-/g, "")
export const DISPATCH_LABEL: Record<string, string> = { issued: "Resi terbit", provider_unpaid_hold: "Menunggu saldo", failed: "Perlu tindakan", draft: "Menunggu antrean", issuing_in_flight: "Diterbitkan…", reconciliation_needed: "Diperiksa", cancelled: "Dibatalkan" }

/** Who pays the COD fee of this batch's COD rows. A `none` batch still sends rows with a COD amount as buyer-pays. */
export const codFeePayer = (mode: string) => (mode === "sender_bears_fee" ? "Dipotong pengirim" : mode === "cod_all_in" ? "Termasuk harga COD" : "Dibayar penerima")

export function Totals({ v, owner, pos }: { v: BulkView; owner: boolean; pos: PosConfig | null }) {
  const t = v.totals
  const hasCod = v.rows.some((r) => r.cod_goods_idr > 0)
  const item = (label: string, value: number, highlight = false) => (
    <div className="flex flex-col py-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={`w-fit text-base font-bold whitespace-nowrap text-slate-950 tabular-nums md:text-lg ${highlight && value > 0 ? "gx-stabilo" : ""}`}>{rp(value)}</dd>
    </div>
  )
  return (
    <>
    <div className="@container">
    {/* As many columns as the panel has room for: beside the sidebar and with enlarged text it is far narrower than the window. */}
    <Panel as="dl" className={hasCod ? "grid grid-cols-2 items-center gap-3 @[34rem]:grid-cols-3" : "grid grid-cols-[repeat(auto-fit,minmax(min(11rem,100%),1fr))] items-center gap-3"}>
      {item("Total tagihan loket", t.due, true)}
      {item("Ongkir", t.ongkir)}
      {hasCod ? item("COD ditagih", t.codCollected) : null}
      {hasCod ? (
        <div className="flex flex-col py-1">
          <dt className="text-xs font-medium text-muted-foreground">Biaya COD</dt>
          <dd className="text-sm font-semibold text-slate-950 md:text-base">{codFeePayer(v.batch.cod_fee_mode)}</dd>
        </div>
      ) : null}
      {hasCod ? item("Hak pengirim", t.senderPayable) : null}
      {owner && t.estimated_margin_idr !== undefined ? item("Perkiraan laba", t.estimated_margin_idr) : null}
    </Panel>
    </div>
    {feeLeftOut(pos, v.rows) ? <p className="mt-2 text-base text-muted-foreground md:text-sm">Belum termasuk biaya layanan loket dan packing.</p> : null}
    </>
  )
}

export function CreateBar({ batch, n, service, marked, leftOut, editing, pendingRows, onDone, onFail, advice }: { batch: string; n: number; service: string | null; marked: number; leftOut: number; editing: number | null; pendingRows: boolean; onDone: (v: BulkView) => void; onFail: () => void; advice: ReactNode }) {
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
      {marked ? <FormAlert tone="warn" role="status" filled>{marked} dari {n} paket siap punya penerima yang sama dengan kiriman 24 jam terakhir atau baris lain. Periksa tandanya di daftar. Kalau memang paket berbeda, lanjutkan saja.</FormAlert> : null}
      {n && leftOut ? <FormAlert tone="warn" role="status" filled>{leftOut} baris belum diperbaiki dan tidak ikut dibuat. Setelah kiriman dibuat, baris itu hanya bisa dikirim lewat Paket Massal baru.</FormAlert> : null}
      {editing !== null ? <p role="status" className="text-base md:text-sm text-muted-foreground">Simpan atau batalkan dulu perubahan baris {editing}.</p> : null}
      {pendingRows ? <p className="text-base md:text-sm text-muted-foreground">Masih memeriksa sebagian baris…</p> : null}
      {advice}
      {msg ? <FormAlert>{msg}</FormAlert> : null}
      <div><Button size="lg" className="max-md:h-auto max-md:min-h-11 max-md:max-w-full max-md:whitespace-normal" disabled={pending || n === 0 || !ack || editing !== null} onClick={create}>{pending ? "Membuat…" : `Buat ${n} Kiriman${service ? ` · ${service}` : ""}`}</Button></div>
    </Panel>
  )
}

/** While resi are still being made the progress stands for the two groups that only say how far it is. */
const summaryParts = (s: BulkView["summary"], running: boolean) =>
  ([["Terbit", s.issued], ["Menunggu saldo", s.waiting_balance], ["Ditolak", s.rejected], ["Belum pasti", s.unknown], ["Belum dikirim", s.not_sent], ["Dibatalkan", s.cancelled]] as const)
    .filter(([label, n]) => (running ? n > 0 && label !== "Terbit" && label !== "Belum dikirim" : n > 0 || label === "Terbit"))
    .map(([label, n]) => `${label} ${n}`)

type Skipped = Array<{ message: string; slugs: string[] }>
/** The INVs a merged PDF left out, with the reason (`fetchPrint`). */
export function SkippedLabels({ items }: { items: Skipped }) {
  if (!items.length) return null
  return (
    <ul aria-label="Kiriman yang dilewati" className="mt-2 flex flex-col gap-1 text-base md:text-sm">
      {items.map((x, i) => <li key={i}><span className="font-medium tabular-nums">{x.slugs.map((s) => `INV ${s.toUpperCase()}`).join(", ")}</span>: {x.message}</li>)}
    </ul>
  )
}

function ReprintReason({ value, onChange, hint }: { value: string; onChange: (v: string) => void; hint: string }) {
  return (
    <Field>
      <FieldLabel htmlFor="alasan-paket">Alasan cetak ulang (dicatat)</FieldLabel>
      <Input id="alasan-paket" className="max-w-md" value={value} onChange={(e) => onChange(e.target.value)} maxLength={200} placeholder="Contoh: label sobek" />
      <FieldDescription>{hint}</FieldDescription>
    </Field>
  )
}

export function AfterCreate({ v, reload }: { v: BulkView; reload: () => void }) {
  const [method, setMethod] = useState<"qris" | "tunai" | "transfer">("qris")
  const [cash, setCash] = useState("")
  const [key] = useState(newKey)
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string; skipped?: Skipped } | null>(null)
  const [pending, setPending] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState("")
  const running = v.batch.state === "dispatching"
  const [seen, setSeen] = useState<LabelsSeen>({ printed: new Set(), refused: new Set() })
  const [held, setHeld] = useState<HeldLabels | null>(null)
  const labels = labelPart(v.rows, running, seen, held)
  // `Cetak Ulang` is open: the printed labels as they were then, so a part keeps its labels while new ones are printed.
  const [again, setAgain] = useState<{ slugs: string[]; part: number } | null>(null)
  const parts = useMemo(() => reprintParts(again?.slugs ?? []), [again?.slugs])
  const againPart = held ? undefined : parts[again?.part ?? 0]
  const reasonShort = reason.trim().length < 3
  const progress = issueProgress(v.rows)
  // As the server cancels them: a held or unknown INV exists at Mengantar and is cancelled on its own page.
  const unissued = v.rows.filter((r) => r.state === "created" && !r.awb_number && ["draft", "failed"].includes(r.dispatch_state ?? ""))
  // Mengantar refused the account: the run waits instead of failing every row (spec 09 §3.3).
  const stopped = running ? (v.rows.find((r) => r.cause === "access" && r.dispatch_attempted_at === null)?.cause_message ?? null) : null
  const leftOut = v.rows.filter((r) => r.state === "needs_fix").length
  const note = payNote(v, rp)
  const outstanding = v.totals.outstanding
  const cashNum = Number(cash.replace(/\D/g, ""))
  async function pay() {
    if (pending) return
    setPending(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/app/bulk/${v.batch.id}/pay`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ method, expectedTotalIdr: outstanding, cashReceivedIdr: method === "tunai" ? cashNum : undefined }) })
      const j = (await res.json().catch(() => null)) as { ok: boolean; data?: { totalIdr: number; changeIdr: number | null; replayed?: boolean }; error?: { message: string } } | null
      if (!j?.ok) {
        setMsg({ tone: "danger", text: j?.error?.message ?? "Pembayaran Paket Massal gagal dicatat. Coba lagi." })
        reload()
      } else {
        setMsg({ tone: "safe", text: `${j.data!.replayed ? "Pembayaran sudah tercatat" : `Lunas ${rp(j.data!.totalIdr)}`}${j.data!.changeIdr ? ` · kembalian ${rp(j.data!.changeIdr)}` : ""}.` })
        reload()
      }
    } catch {
      setMsg({ tone: "danger", text: "Koneksi terputus saat mencatat pembayaran. Coba lagi." })
    } finally {
      setPending(false)
    }
  }
  /** `printed` came in a file; `refused` never will (cancelled): neither is a new label any more. */
  const saw = (printed: string[], refused: string[]) => setSeen((cur) => ({ printed: new Set([...cur.printed, ...printed]), refused: new Set([...cur.refused, ...refused]) }))
  async function printLabels(slugs: string[], withReason: boolean) {
    if (printing || !slugs.length) return
    setPrinting(true)
    setMsg(null)
    const settled = () => {
      setHeld(null)
      setReason("")
      // On to the next part, as long as the press was for one of them.
      if (again && slugs === parts[again.part]?.slugs) setAgain(again.part + 1 < parts.length ? { ...again, part: again.part + 1 } : null)
    }
    try {
      const { blob, refused, reasons } = await fetchPrint({ slugs, format: await savedPdfFormat(), reason: withReason ? reason.trim() : undefined })
      printPdf(blob)
      const skipped = reasons.flatMap((x) => x.slugs)
      saw(slugs.filter((x) => !skipped.includes(x)), skipped)
      settled()
      setMsg({ tone: "safe", text: `${slugs.length - refused} label disiapkan${refused ? `, ${refused} dilewati` : ""}.`, skipped: reasons })
    } catch (e) {
      const code = e instanceof PrintError ? e.code : null
      // Every INV of these is cancelled, so none ever prints: go on, or the other labels could not be reached.
      if (code === "NO_AWB" || code === "CANCELLED") {
        saw([], slugs)
        settled()
        // Otherwise these labels stay the ones to print until their file is here: the lost answer may have counted them.
      } else setHeld({ slugs, counted: withReason || code === "REPRINT_REASON_REQUIRED" })
      setMsg({ tone: "danger", text: e instanceof PrintError ? e.message : "Gagal menyiapkan label." })
    } finally {
      // Also after an error: the labels may already count as printed.
      reload()
      setPrinting(false)
    }
  }
  async function cancelUnissued() {
    if (cancelling) return
    setCancelling(true)
    try {
      const r = await api<{ cancelled: number; paid: number; failed: number }>(`/bulk/${v.batch.id}/cancel-unissued`, { body: {} })
      setMsg({
        tone: r.failed ? "danger" : "safe",
        text: [
          `${r.cancelled} kiriman dibatalkan.`,
          r.paid ? `${r.paid} dilewati karena sudah dibayar. Batalkan pembayarannya dulu.` : "",
          r.failed ? `${r.failed} belum berhasil dibatalkan. Periksa statusnya di daftar, lalu coba lagi.` : "",
        ].filter(Boolean).join(" "),
      })
      reload()
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof ApiError ? e.body.message : "Gagal membatalkan." })
    } finally {
      setCancelling(false)
    }
  }
  return (
    <Panel as="div" className="mt-5 flex flex-col gap-4">
      <p className="text-base md:text-sm font-medium tabular-nums">{[...(running ? [`${progress.ready} dari ${progress.total} resi siap`] : []), ...summaryParts(v.summary, running)].join(" · ")}{leftOut ? ` · Tidak ikut dibuat ${leftOut}` : ""}</p>
      {stopped ? <FormAlert filled>Penerbitan berhenti. {stopped} Setelah aksesnya pulih, sisanya dilanjutkan selama ongkirnya belum lewat 30 menit. Yang sudah lewat perlu dihitung ulang di halaman INV.</FormAlert> : null}
      {note ? (
        <p role={note.tone === "warn" ? "status" : undefined} className={`text-base md:text-sm font-medium${note.tone === "safe" ? " text-safe" : note.tone === "warn" ? " text-warn" : ""}`}>{note.text}</p>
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
                <Input id="uang" inputMode="numeric" className="w-40 tabular-nums" value={cash} onChange={(e) => setCash(money(e.target.value))} />
                <Button type="button" variant="outline" size="sm" onClick={() => setCash(outstanding.toLocaleString("id-ID"))}>Uang pas</Button>
              </div>
              {cashNum >= outstanding ? <p className="text-xs font-medium text-safe tabular-nums">Kembalian {rp(cashNum - outstanding)}</p> : <p className="text-xs text-muted-foreground">Minimal {rp(outstanding)}.</p>}
            </Field>
          ) : null}
          <Button size="lg" disabled={pending || (method === "tunai" && cashNum < outstanding)} onClick={pay}>{pending ? "Memproses…" : `Tandai Lunas ${rp(outstanding)}`}</Button>
        </div>
      )}
      {msg ? <FormAlert tone={msg.tone}>{msg.text}</FormAlert> : null}
      <SkippedLabels items={msg?.skipped ?? []} />
      {labels.printed.length ? <p className="text-base tabular-nums md:text-sm">{labels.printed.length} dari {labels.printed.length + labels.fresh} label sudah dicetak</p> : null}
      {labels.reprint ? <ReprintReason value={reason} onChange={setReason} hint="Label ini tercatat sudah dicetak. Jika belum keluar dari printer, isi alasan minimal 3 huruf." /> : null}
      <div className="flex flex-wrap gap-2">
        {held || labels.fresh || !labels.printed.length ? (
          // One filled button at a time: the payment first, while there is one to record.
          <Button variant={note ? "default" : "outline"} disabled={printing || !labels.slugs.length || (labels.reprint && reasonShort)} onClick={() => void printLabels(labels.slugs, labels.reprint)}><PrinterIcon aria-hidden /> {printing ? "Menyiapkan…" : running && !labels.slugs.length ? "Menunggu resi…" : labels.label}</Button>
        ) : null}
        {labels.printed.length && !held ? <Button variant="ghost" aria-expanded={again !== null} disabled={printing} onClick={() => { setReason(""); setAgain(again ? null : { slugs: labels.printed, part: 0 }) }}>Cetak Ulang</Button> : null}
        {unissued.length ? <ConfirmButton variant="ghost" disabled={cancelling} confirmLabel={`Ya, batalkan ${unissued.length} kiriman`} onConfirm={() => void cancelUnissued()}>{cancelling ? "Membatalkan…" : `Batalkan yang Belum Terbit (${unissued.length})`}</ConfirmButton> : null}
      </div>
      {again && againPart ? (
        <div className="flex flex-col gap-3 border-t border-slate-200 pt-4">
          {parts.length > 1 ? (
            <ToggleGroup disabled={printing} value={[String(again.part)]} onValueChange={(x) => x[0] && setAgain({ ...again, part: Number(x[0]) })} variant="outline" aria-label="Label yang dicetak ulang" className="flex-wrap">
              {parts.map((x, i) => <ToggleGroupItem key={x.label} value={String(i)} className="tabular-nums">{x.label}</ToggleGroupItem>)}
            </ToggleGroup>
          ) : null}
          <ReprintReason value={reason} onChange={setReason} hint="Minimal 3 huruf." />
          <div><Button variant="outline" disabled={printing || reasonShort} onClick={() => void printLabels(againPart.slugs, true)}><PrinterIcon aria-hidden /> Cetak Ulang {againPart.label}</Button></div>
        </div>
      ) : null}
    </Panel>
  )
}
