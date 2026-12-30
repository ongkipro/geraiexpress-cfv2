import { useEffect, useState } from "react"
import { Button } from "../../../components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../../components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { api, ApiError } from "../../../lib/api"
import { type Detail, newKey, opensClock } from "./types"

type Action = "order_exists" | "no_order"

/**
 * The owner settles an unknown issue by what Seller Web shows (TASK-836, spec 09 §5.3). Shown only when the detail
 * carries `release_opens_at`, which the server sends to the owner of an INV whose status is not certain. The server
 * reads Mengantar before it changes anything; this only asks, and shows what it answered.
 */
export function ReleaseSection({ d, reload, onDone }: { d: Detail; reload: () => void; onDone: (text: string) => void }) {
  const slug = d.shipment.slug.toUpperCase()
  const [open, setOpen] = useState<Action | null>(null)
  const [orderId, setOrderId] = useState("")
  const [confirm, setConfirm] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [key, setKey] = useState(newKey)
  const opensAt = d.release_opens_at ?? 0
  // The hour passes while the page is open: the actions then open by themselves. The vault enforces the hour.
  const [passed, setPassed] = useState<number | null>(null)
  const wait = opensAt - d.serverNow
  useEffect(() => {
    if (wait <= 0) return
    const id = setTimeout(() => setPassed(opensAt), wait)
    return () => clearTimeout(id)
  }, [opensAt, wait])
  const waiting = wait > 0 && passed !== opensAt
  const show = (a: Action) => {
    setErr(null)
    setOrderId("")
    setConfirm("")
    setOpen(a)
  }
  const typed = confirm.trim().toUpperCase() === slug
  async function send() {
    if (pending || !open) return
    setPending(true)
    setErr(null)
    try {
      const r = await api<{ message: string }>(`/shipments/${d.shipment.slug}/release`, { body: open === "order_exists" ? { action: open, orderId: orderId.trim() } : { action: open, confirm: confirm.trim() }, idempotencyKey: key })
      setKey(newKey())
      setOpen(null)
      onDone(r.message)
    } catch (e) {
      // A refusal changed nothing: the next press is a new attempt. Without an answer the key is kept, so the same
      // press sent again answers with what the first one did; another order number is another request (new key).
      const answered = e instanceof ApiError && e.status !== 0
      if (answered) setKey(newKey())
      setErr(answered ? e.body.message : "Koneksi terputus sebelum jawabannya tiba. Tekan lagi untuk memeriksa hasilnya.")
    } finally {
      setPending(false)
      reload()
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t border-warn/25 pt-3">
      <p className="text-base font-medium md:text-sm">Sudah memeriksa Seller Web Mengantar?</p>
      <p className="text-base text-muted-foreground md:text-sm">
        Bila status ini tetap belum pasti, pemilik gerai dapat memastikannya sendiri. Sistem tetap memeriksa ke Mengantar sebelum mengubah apa pun.
        {waiting ? ` Bisa dipakai mulai pukul ${opensClock(opensAt)} WIB.` : ""}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={waiting} onClick={() => show("order_exists")}>Order Ada di Mengantar</Button>
        <Button variant="outline" disabled={waiting} onClick={() => show("no_order")}>Tidak Ada Order di Mengantar</Button>
      </div>

      <Dialog open={open !== null} onOpenChange={(o) => !o && !pending && setOpen(null)}>
        <DialogContent className="sm:max-w-md">
          {open === "order_exists" ? (
            <>
              <DialogHeader>
                <DialogTitle>Order ada di Mengantar</DialogTitle>
                <DialogDescription>Ketik nomor order INV {slug} seperti yang tertulis di Seller Web. Sistem membacanya dulu ke Mengantar; bila cocok, kiriman ini dicatat dengan order itu.</DialogDescription>
              </DialogHeader>
              <Field>
                <FieldLabel htmlFor="release-order">Nomor order Mengantar</FieldLabel>
                <Input id="release-order" autoComplete="off" autoCapitalize="characters" spellCheck={false} className="font-mono tabular-nums" value={orderId} onChange={(e) => (setOrderId(e.target.value), setKey(newKey()))} />
                <FieldDescription>Order itu harus bertanda tujuan {slug}.</FieldDescription>
              </Field>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Tidak ada order di Mengantar</DialogTitle>
                <DialogDescription>Sistem mencari sekali lagi order INV {slug} di Mengantar. Bila memang tidak ada, INV ini dilepas: tidak bisa diterbitkan lagi dan hanya bisa dibatalkan. Untuk mengirim paketnya, buat kiriman baru.</DialogDescription>
              </DialogHeader>
              <Field>
                <FieldLabel htmlFor="release-confirm">Ketik nomor INV ini untuk memastikan</FieldLabel>
                <Input id="release-confirm" autoComplete="off" autoCapitalize="characters" spellCheck={false} className="font-mono" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                <FieldDescription>Nomor INV: <strong className="font-mono">{slug}</strong></FieldDescription>
              </Field>
            </>
          )}
          {err ? <p role="alert" className="text-base font-medium text-danger md:text-sm">{err}</p> : null}
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setOpen(null)}>Batal</Button>
            {open === "order_exists" ? (
              <Button disabled={pending || orderId.trim().length < 3} onClick={send}>{pending ? "Memeriksa…" : "Periksa dan Catat"}</Button>
            ) : (
              <Button variant="destructive" disabled={pending || !typed} onClick={send}>{pending ? "Memeriksa…" : "Lepas INV Ini"}</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
