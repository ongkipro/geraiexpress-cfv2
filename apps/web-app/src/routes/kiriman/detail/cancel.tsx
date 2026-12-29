import { useCallback, useRef, useState } from "react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../../components/ui/alert-dialog"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { api, ApiError } from "../../../lib/api"
import { rp } from "../../kasir/quote-panel"
import { type Detail, newKey, type Act } from "./types"

/**
 * Folded `Batalkan…` link, then a reason and the two actions: void the counter payment, cancel the INV. While a
 * cancellation is unresolved it stays open: cancelling again reads the order back at Mengantar and finishes it.
 * The server lets a Kasir void only within their own shift: a payment taken without one is the owner's to void, and the
 * Kasir reads that instead of buttons that are always refused. `leftDesk`: the courier cancelled a parcel that was
 * already handed over, which is never cancelled here. While the issue is unknown the server refuses every cancel: only the
 * payment can be voided.
 */
export function CancelSection({ s, owner, receipts, pending, act, leftDesk = false }: { s: Detail["shipment"]; owner: boolean; receipts: Detail["receipts"]; pending: boolean; act: Act; leftDesk?: boolean }) {
  const paid = s.counter_payment_status === "paid"
  const payment = paid ? receipts.findLast((r) => r.event === "mark_paid" && !receipts.some((x) => x.voids_receipt_id === r.id)) : undefined
  const ownerVoids = !owner && !!payment && !payment.shift_id
  const unissued = s.dispatch_state === "draft" || s.dispatch_state === "failed"
  const [reason, setReason] = useState("")
  const [confirmKind, setConfirmKind] = useState<"void" | "cancel" | null>(null)
  const unknown = s.dispatch_state === "cancel_unknown"
  const [asked, setCancelOpen] = useState(false)
  const cancelOpen = asked || unknown
  const canVoid = paid && !ownerVoids
  // An unknown cancel is only read back, paid or not: a Kasir may always finish that.
  const voidOnly = leftDesk || s.dispatch_state === "reconciliation_needed"
  const canCancel = !voidOnly && (!ownerVoids || unknown)
  // `Tutup` removes the focused button: focus goes back to the folded link (codex R1).
  const refocusCancel = useRef(false)
  const cancelLinkRef = useCallback((el: HTMLButtonElement | null) => {
    if (el && refocusCancel.current) {
      refocusCancel.current = false
      el.focus()
    }
  }, [])
  const run: Act = async (fn, okText) => {
    const ok = await act(fn, okText)
    if (ok) setReason("")
    return ok
  }
  if (voidOnly && !paid) return null
  return (
    <>
      {!cancelOpen ? (
        // DEC-260 §1.7: the risky action stays folded behind a text link until asked for.
        <div className="border-t pt-3">
          <button ref={cancelLinkRef} type="button" onClick={() => setCancelOpen(true)} className="min-h-11 text-sm font-medium text-danger underline underline-offset-2 md:min-h-0">
            {!paid ? "Batalkan kiriman…" : voidOnly ? "Batalkan pembayaran…" : "Batalkan kiriman atau pembayaran…"}
          </button>
        </div>
      ) : null}
      {cancelOpen ? (
        <div className="flex flex-col gap-2 border-t pt-4">
          {ownerVoids ? <p className="text-base md:text-sm">Hanya pemilik gerai yang bisa membatalkan pembayaran ini. Minta pemilik membuka INV ini lalu menekan Batalkan Pembayaran.</p> : null}
          {canVoid || canCancel ? (
            <Field>
              <FieldLabel htmlFor="alasan-batal">Alasan pembatalan</FieldLabel>
              <Input id="alasan-batal" autoFocus={asked} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Contoh: pengirim batal kirim" />
              <FieldDescription>Minimal 3 karakter untuk mengaktifkan tombol pembatalan.</FieldDescription>
            </Field>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {canVoid ? (
              <Button variant="outline" disabled={pending || reason.trim().length < 3} onClick={() => setConfirmKind("void")}>
                Batalkan Pembayaran
              </Button>
            ) : null}
            {canCancel ? <Button variant="destructive" disabled={pending || reason.trim().length < 3} onClick={() => setConfirmKind("cancel")}>{unknown ? "Periksa & Lanjutkan Pembatalan" : "Batalkan Kiriman"}</Button> : null}
            {unknown ? null : <Button variant="ghost" autoFocus={!canVoid && !canCancel} disabled={pending} onClick={() => { setCancelOpen(false); setReason(""); refocusCancel.current = true }}>Tutup</Button>}
          </div>
        </div>
      ) : null}
      <AlertDialog open={confirmKind !== null} onOpenChange={(o) => !o && !pending && setConfirmKind(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmKind === "void" ? "Batalkan pembayaran loket?" : unknown ? `Lanjutkan pembatalan INV ${s.slug.toUpperCase()}?` : `Batalkan kiriman INV ${s.slug.toUpperCase()}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmKind === "void"
                ? `Pembayaran INV ${s.slug.toUpperCase()} akan dibatalkan dengan alasan “${reason.trim()}”. Uang ${rp(s.counter_due_idr)} yang sudah diterima gerai dikembalikan ke pengirim atau diperhitungkan di pembayaran barunya; jangan ditagih dua kali.`
                : unknown
                  ? `Hasil pembatalan INV ${s.slug.toUpperCase()} diperiksa lagi di Mengantar. Bila perlu, permintaan batal dikirim ulang. Alasan: “${reason.trim()}”.`
                  : unissued
                  ? `Kiriman INV ${s.slug.toUpperCase()} belum terbit dan akan ditutup. Alasan: “${reason.trim()}”.`
                  : `Kiriman INV ${s.slug.toUpperCase()} akan dibatalkan di Mengantar dan tidak dapat diterbitkan ulang dengan resi yang sama. Alasan: “${reason.trim()}”.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Kembali</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              onClick={() => {
                const kind = confirmKind
                setConfirmKind(null)
                if (kind === "void") {
                  void run(async () => {
                    const res = await fetch(`/api/app/shipments/${s.slug}/payment`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": newKey() }, body: JSON.stringify({ op: "void_payment", reason }) })
                    const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: { code: string; message: string; field_errors: Record<string, string> } } | null
                    if (!j?.ok) throw new ApiError(res.status, j?.error ?? { code: "UNKNOWN", message: "Pembatalan pembayaran gagal.", field_errors: {} })
                  }, "Pembayaran berhasil dibatalkan.")
                } else if (kind === "cancel") {
                  void run(() => api(`/shipments/${s.slug}/cancel`, { body: { reason } }), "Kiriman berhasil dibatalkan.")
                }
              }}
            >
              {confirmKind === "void" ? "Ya, Batalkan Pembayaran" : unknown ? "Ya, Lanjutkan" : "Ya, Batalkan Kiriman"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
