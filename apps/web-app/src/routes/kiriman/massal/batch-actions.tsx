import { PrinterIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { ConfirmButton } from "../../../components/admin/confirm-button"
import { CheckboxField, Panel } from "../../../components/admin/page"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { api, ApiError } from "../../../lib/api"
import { usePosConfig } from "../../../lib/pos-config"
import { fetchPrint, printPdf, PrintError, savedPdfFormat } from "../../../print/print"
import { rp } from "../../kasir/quote-panel"
import type { BulkView } from "./shared"

// `/kiriman/massal/:batch` (visual 07, spec 03 §1.3 steps 3–6): tabs `Siap` / `Perlu Diperbaiki` with inline fix →
// totals → `Buat n Kiriman` → dispatch progress → one payment for the batch → `Cetak Semua` (≤ 50 per PDF).
export const newKey = () => crypto.randomUUID().replace(/-/g, "")
export const DISPATCH_LABEL: Record<string, string> = { issued: "Resi terbit", provider_unpaid_hold: "Menunggu saldo", failed: "Perlu tindakan", draft: "Menunggu antrean", issuing_in_flight: "Diterbitkan…", reconciliation_needed: "Diperiksa", cancelled: "Dibatalkan" }

/** Who pays the COD fee of this batch's COD rows. A `none` batch still sends rows with a COD amount as buyer-pays. */
export const codFeePayer = (mode: string) => (mode === "sender_bears_fee" ? "Ditanggung pengirim" : mode === "cod_all_in" ? "Termasuk harga COD" : "Ditanggung pembeli")

export function Totals({ v, owner }: { v: BulkView; owner: boolean }) {
  const t = v.totals
  const fee = usePosConfig().pos?.serviceFeeIdr
  const hasCod = v.rows.some((r) => r.cod_goods_idr > 0)
  const item = (label: string, value: number, highlight = false) => (
    <div className={highlight ? "flex flex-col rounded-lg bg-brand-tint px-3 py-2" : "flex flex-col py-1"}>
      <dt className={`text-xs font-medium ${highlight ? "text-primary" : "text-muted-foreground"}`}>{label}</dt>
      <dd className={`text-base font-bold whitespace-nowrap tabular-nums md:text-lg ${highlight ? "text-primary" : "text-slate-950"}`}>{rp(value)}</dd>
    </div>
  )
  return (
    <>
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
    {fee && v.rows.some((r) => r.cod_goods_idr === 0 && (r.state === "ready" || r.state === "created")) ? <p className="mt-2 text-base text-muted-foreground md:text-sm">Belum termasuk biaya layanan loket dan packing.</p> : null}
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
      {marked ? <p role="status" className="rounded-lg bg-warn-bg px-3 py-2 text-base text-warn md:text-sm">{marked} dari {n} paket siap punya penerima yang sama dengan kiriman 24 jam terakhir atau baris lain. Periksa tandanya di daftar. Kalau memang paket berbeda, lanjutkan saja.</p> : null}
      {n && leftOut ? <p role="status" className="rounded-lg bg-warn-bg px-3 py-2 text-base text-warn md:text-sm">{leftOut} baris belum diperbaiki dan tidak ikut dibuat. Setelah kiriman dibuat, baris itu hanya bisa dikirim lewat Paket Massal baru.</p> : null}
      {editing !== null ? <p role="status" className="text-base md:text-sm text-muted-foreground">Simpan atau batalkan dulu perubahan baris {editing}.</p> : null}
      {pendingRows ? <p className="text-base md:text-sm text-muted-foreground">Masih memeriksa sebagian baris…</p> : null}
      {advice}
      {msg ? <p role="alert" className="border-l-4 border-danger py-1 pl-3 text-base md:text-sm font-medium text-danger">{msg}</p> : null}
      <div><Button size="lg" className="max-md:h-auto max-md:min-h-11 max-md:max-w-full max-md:whitespace-normal" disabled={pending || n === 0 || !ack || editing !== null} onClick={create}>{pending ? "Membuat…" : `Buat ${n} Kiriman${service ? ` · ${service}` : ""}`}</Button></div>
    </Panel>
  )
}

export const summaryLine = (s: BulkView["summary"]) =>
  ([["Terbit", s.issued], ["Menunggu saldo", s.waiting_balance], ["Ditolak", s.rejected], ["Belum pasti", s.unknown], ["Belum dikirim", s.not_sent], ["Dibatalkan", s.cancelled]] as const)
    .filter(([label, n]) => n > 0 || label === "Terbit")
    .map(([label, n]) => `${label} ${n}`)
    .join(" · ")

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

export function AfterCreate({ v, reload }: { v: BulkView; reload: () => void }) {
  const [method, setMethod] = useState<"qris" | "tunai" | "transfer">("qris")
  const [cash, setCash] = useState("")
  const [key] = useState(newKey)
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string; skipped?: Skipped } | null>(null)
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
  async function printAll() {
    if (printing || !issued.length) return
    setPrinting(true)
    setMsg(null)
    const skipped: Skipped = []
    let left = 0
    try {
      const format = await savedPdfFormat()
      // Print first batch of up to 50 labels; if more than 50, open subsequent chunks sequentially.
      for (let i = 0; i < issued.length; i += 50) {
        const { blob, refused, reasons } = await fetchPrint({ slugs: issued.slice(i, i + 50), format, reason: reprint ? reason.trim() : undefined })
        printPdf(blob)
        left += refused
        skipped.push(...reasons)
      }
      setReason("")
      setMsg({ tone: "safe", text: `${issued.length - left} label disiapkan${left ? `, ${left} dilewati` : ""}.`, skipped })
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof PrintError ? e.message : "Gagal menyiapkan label.", skipped })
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
      <p className="text-base md:text-sm font-medium tabular-nums">{v.batch.state === "dispatching" ? "Menerbitkan resi… " : ""}{summaryLine(v.summary)}{leftOut ? ` · Tidak ikut dibuat ${leftOut}` : ""}</p>
      {stopped ? <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-base font-medium text-danger md:text-sm">Penerbitan berhenti. {stopped} Setelah aksesnya pulih, sisanya dilanjutkan selama ongkirnya belum lewat 30 menit. Yang sudah lewat perlu dihitung ulang di halaman INV.</p> : null}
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
      <SkippedLabels items={msg?.skipped ?? []} />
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
