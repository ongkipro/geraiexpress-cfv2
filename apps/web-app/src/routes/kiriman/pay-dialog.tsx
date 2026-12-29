import { useState } from "react"
import { FormAlert } from "../../components/auth/auth-card"
import { Button } from "../../components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../components/ui/dialog"
import { Field, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group"
import { money, rp } from "../kasir/quote-panel"

export type PayMethod = "qris" | "tunai" | "transfer"
type Props = { slug: string; dueIdr: number; busy: boolean; error: string | null; onClose: () => void; /** `cashIdr` only for `tunai`. */ onConfirm: (method: PayMethod, cashIdr: number | undefined) => void }

/** `Tandai Lunas`, the same on the list and Detail Kiriman. The page keeps the request, its key and its error. */
export function PayDialog({ open, ...p }: Props & { open: boolean }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !p.busy && p.onClose()}>
      <DialogContent className="sm:max-w-md">
        <PayForm {...p} />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted with the dialog, so each opening starts at QRIS without an amount. */
function PayForm({ slug, dueIdr, busy, error, onClose, onConfirm }: Props) {
  const [method, setMethod] = useState<PayMethod>("qris")
  const [cash, setCash] = useState("")
  const cashIdr = Number(cash.replace(/\D/g, ""))
  const quick = [dueIdr, Math.ceil(dueIdr / 50_000) * 50_000, 100_000].filter((v, i, a) => v >= dueIdr && a.indexOf(v) === i)
  return (
    <>
      <DialogHeader>
        <DialogTitle>Tandai Lunas INV {slug.toUpperCase()}</DialogTitle>
        <DialogDescription>Diterima di loket: <strong className="tabular-nums">{rp(dueIdr)}</strong></DialogDescription>
      </DialogHeader>
      {/* While it is saved the amount on screen is the amount that was sent. */}
      <fieldset disabled={busy} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <ToggleGroup value={[method]} onValueChange={(v) => v[0] && setMethod(v[0] as PayMethod)} variant="outline" aria-label="Metode pembayaran" className="grid w-full grid-cols-3 gap-1.5">
          <ToggleGroupItem value="qris" className="w-full">QRIS</ToggleGroupItem>
          <ToggleGroupItem value="tunai" className="w-full">Tunai</ToggleGroupItem>
          <ToggleGroupItem value="transfer" className="w-full">Transfer</ToggleGroupItem>
        </ToggleGroup>
        {method === "tunai" ? (
          <Field>
            <FieldLabel htmlFor="pay-dialog-cash">Uang diterima</FieldLabel>
            <Input id="pay-dialog-cash" inputMode="numeric" className="tabular-nums" value={cash} onChange={(e) => setCash(money(e.target.value))} />
            <div className="flex flex-wrap gap-1.5">
              {quick.map((v) => (
                <button key={v} type="button" onClick={() => setCash(v.toLocaleString("id-ID"))} className="h-11 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-600 tabular-nums hover:border-primary/40 hover:bg-brand-tint hover:text-primary md:h-9 md:px-2.5 md:text-xs">
                  {v === dueIdr ? "Uang pas" : rp(v)}
                </button>
              ))}
            </div>
            {cash && cashIdr >= dueIdr ? <p className="text-sm font-medium text-safe tabular-nums">Kembalian {rp(cashIdr - dueIdr)}</p> : <p className="text-xs text-muted-foreground">Isi uang diterima atau tekan Uang pas.</p>}
          </Field>
        ) : null}
        {error ? <FormAlert>{error}</FormAlert> : null}
      </fieldset>
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
        <Button disabled={busy || (method === "tunai" && cashIdr < dueIdr)} onClick={() => onConfirm(method, method === "tunai" ? cashIdr : undefined)}>{busy ? "Menyimpan…" : "Simpan Lunas"}</Button>
      </DialogFooter>
    </>
  )
}
