import { useState } from "react"
import { StatusBadge } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { money, rp } from "../../kasir/quote-panel"
import { type Detail, newKey, noCodPayout } from "./types"

/** Owner-only reversal of one recorded sender payout (spec 03 §1.2, `void_sender_payout`); corrects the record only. */
export function VoidPayout({ slug, receiptId, reload }: { slug: string; receiptId: string; reload: () => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [key] = useState(newKey)
  if (!open) return <div className="w-full"><Button variant="outline" size="sm" className="max-md:h-11" onClick={() => setOpen(true)}>Batalkan pencairan</Button></div>
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (pending || reason.trim().length < 5) return
        setPending(true)
        setError(null)
        try {
          const res = await fetch(`/api/app/shipments/${slug}/cod-payout`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ op: "void", receiptId, reason: reason.trim() }) })
          const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string } } | null
          if (!j?.ok) setError(j?.error?.message ?? "Pembatalan pencairan gagal dicatat.")
        } catch {
          setError("Koneksi terputus saat membatalkan pencairan. Coba lagi.")
        } finally {
          setPending(false)
          reload()
        }
      }}
      className="flex w-full flex-col gap-2"
      noValidate
    >
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={`batal-cair-${receiptId}`}>Alasan membatalkan pencairan (dicatat)</FieldLabel>
        <Input id={`batal-cair-${receiptId}`} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
        {error ? <FieldError>{error}</FieldError> : <FieldDescription>Minimal 5 karakter. Hanya catatan gerai yang dikoreksi; uang yang sudah diserahkan tidak ikut kembali.</FieldDescription>}
      </Field>
      <div className="flex gap-2"><Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Ya, Batalkan Pencairan"}</Button><Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>Kembali</Button></div>
    </form>
  )
}

export function CodPayout({ d, owner, reload }: { d: Detail; owner: boolean; reload: () => void }) {
  const s = d.shipment
  const payable = Number(s.sender_cod_payable_idr ?? 0)
  const paid = Number((s as Record<string, unknown>).sender_cod_paid_idr ?? 0)
  const settled = (s as Record<string, unknown>).cod_credit_settled === true
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState<"tunai" | "transfer">("tunai")
  const [override, setOverride] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [key, setKey] = useState(newKey)
  const remaining = payable - paid
  // The server refuses a Kasir unless the owner allowed it (`Kasir boleh bayar COD`), also once the money is in.
  const mayPay = owner || d.cashier_may_pay_cod === true
  const canPay = owner || (settled && mayPay)
  // Before the COD money is in, paying is the exception: the form stays folded until asked for.
  const [early, setEarly] = useState(false)
  const ownerEarly = remaining > 0 && !settled && owner
  const refused = noCodPayout(s.status)
  async function pay() {
    if (pending || !canPay) return
    setPending(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/app/shipments/${s.slug}/cod-payout`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ amountIdr: Number(amount.replace(/\D/g, "")), method, override: settled ? undefined : override }) })
      const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string } } | null
      if (!j?.ok) setMsg(j?.error?.message ?? "Pencairan COD gagal dicatat.")
      else {
        // A partial payout is done: the next one is a new money event with its own key.
        setKey(newKey())
        setAmount("")
        setOverride("")
        setEarly(false)
      }
    } catch {
      setMsg("Koneksi terputus saat mencatat pencairan COD. Coba lagi.")
    } finally {
      setPending(false)
      reload()
    }
  }
  if (refused && !settled) {
    return <p className="border-t pt-3 text-base font-medium tabular-nums md:text-sm">COD tidak cair, tidak ada hak pengirim.{paid > 0 ? ` Sudah dibayar ${rp(paid)}, tagih kembali ke pengirim.` : ""}</p>
  }
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      {ownerEarly ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-base md:text-sm tabular-nums"><span className="font-medium">Sisa hak COD {rp(remaining)}</span> · dana COD belum masuk ke saldo Mengantar</p>
          {early ? null : <Button variant="outline" size="sm" onClick={() => setEarly(true)}>Bayar Lebih Dulu</Button>}
        </div>
      ) : (
        <p className="text-base md:text-sm font-medium tabular-nums">Hak COD pengirim {rp(payable)} · sudah dibayar {rp(paid)} · sisa {rp(remaining)}</p>
      )}
      {remaining > 0 && refused ? <div><StatusBadge tone="warn">Retur atau hilang, periksa dulu</StatusBadge></div> : null}
      {remaining > 0 && !refused ? (
        <>
          {canPay ? null : <p className="text-base md:text-sm text-muted-foreground">{mayPay ? "Dana COD belum masuk ke saldo Mengantar. Hanya pemilik gerai yang dapat mencairkan sebelum dana masuk." : "Pencairan COD ke pengirim hanya oleh pemilik gerai."}</p>}
          {canPay && (settled || early) ? (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <Field className="w-auto"><FieldLabel htmlFor="cair">Nominal pencairan</FieldLabel><Input id="cair" inputMode="numeric" placeholder="0" value={amount} onChange={(e) => setAmount(money(e.target.value))} className="w-40 tabular-nums" /></Field>
                <ToggleGroup value={[method]} onValueChange={(v) => v[0] && setMethod(v[0] as "tunai" | "transfer")} variant="outline" aria-label="Cara pencairan">
                  <ToggleGroupItem value="tunai">Tunai</ToggleGroupItem>
                  <ToggleGroupItem value="transfer">Transfer</ToggleGroupItem>
                </ToggleGroup>
              </div>
              {!settled && owner ? <Field><FieldLabel htmlFor="lebih-dulu">Alasan bayar sebelum cair</FieldLabel><Input id="lebih-dulu" value={override} onChange={(e) => setOverride(e.target.value)} maxLength={200} /><FieldDescription>Minimal 5 karakter.</FieldDescription></Field> : null}
              <div><Button variant="outline" onClick={pay} disabled={pending || !amount || (!settled && override.trim().length < 5)}>{pending ? "Memproses…" : "Cairkan ke Pengirim"}</Button></div>
            </>
          ) : null}
        </>
      ) : null}
      {msg ? <FormAlert>{msg}</FormAlert> : null}
    </div>
  )
}
