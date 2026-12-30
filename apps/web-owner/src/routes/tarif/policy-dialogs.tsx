import { Button } from "@shared/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@shared/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { toast } from "@shared/components/ui/sonner"
import { Textarea } from "@shared/components/ui/textarea"
import { useState, type FormEvent } from "react"
import { api, ApiError } from "../../lib/api"
import { bpsText } from "../../lib/discount"
import { type Band, type CourierPolicyRow, isCustomBand, toBps, toPctInput, totpRedirect } from "./types"

export function CourierBandDialog({ courier, platform, onClose, onSaved }: { courier: CourierPolicyRow; platform: Band; onClose: () => void; onSaved: () => void }) {
  const cur = courier.band ?? platform
  const [min, setMin] = useState(toPctInput(cur.minBps))
  const [def, setDef] = useState(toPctInput(cur.defaultBps))
  const [max, setMax] = useState(toPctInput(cur.maxBps))
  const [reason, setReason] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    const minBps = toBps(min)
    const defaultBps = toBps(def)
    const maxBps = toBps(max)
    if (!Number.isFinite(minBps) || !Number.isFinite(defaultBps) || !Number.isFinite(maxBps)) {
      setErr("Isi kolom minimum, awal, dan maksimum dengan angka persentase yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      await api(`/tarif/kebijakan/kurir/${courier.courierCode}`, {
        body: { band: { minBps, defaultBps, maxBps }, reason },
      })
      toast.success(`Batas diskon ${courier.name} diperbarui.`)
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan batas kurir.")
    } finally {
      setPending(false)
    }
  }

  async function reset() {
    setPending(true)
    setErr(null)
    try {
      await api(`/tarif/kebijakan/kurir/${courier.courierCode}`, { body: { band: null, reason } })
      toast.success(courier.schedule ? `Batas ${courier.name} kembali mengikuti Aturan Diskon.` : `${courier.name} kembali memakai batas umum.`)
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal mereset batas kurir.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Batas Khusus — {courier.name}</DialogTitle>
          <DialogDescription>
            {courier.schedule
              ? `Tanpa batas khusus, diskon ${courier.name} paling tinggi ${bpsText(courier.schedule.targetGeraiBps)}. Batas yang lebih tinggi mengurangi margin GeraiExpress.`
              : "Diskon terendah, awal, dan tertinggi yang boleh dipakai untuk ekspedisi ini."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="cb-min">Minimum (%)</FieldLabel>
              <Input id="cb-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="cb-def">Awal (%)</FieldLabel>
              <Input id="cb-def" inputMode="decimal" value={def} onChange={(e) => setDef(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="cb-max">Maksimum (%)</FieldLabel>
              <Input id="cb-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} className="tabular-nums" />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="cb-reason">Alasan perubahan (min. 5 karakter, dicatat di log audit)</FieldLabel>
            <Textarea id="cb-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} />
          </Field>
          {err ? <FieldError>{err}</FieldError> : null}
          <DialogFooter className="flex-wrap justify-between gap-2 sm:justify-between">
            {isCustomBand(courier, platform) ? (
              <Button type="button" variant="ghost" disabled={pending || reason.trim().length < 5} onClick={() => void reset()}>
                {courier.schedule ? "Kembalikan ke Aturan" : "Pakai Batas Umum"}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Batal</Button>
              <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan Batas"}</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function RuleDialog({ courier, platform, onClose, onSaved }: { courier: CourierPolicyRow; platform: Band; onClose: () => void; onSaved: () => void }) {
  const s = courier.schedule
  const custom = isCustomBand(courier, platform)
  const [master, setMaster] = useState(toPctInput(s?.masterDiscountBps ?? 3000))
  const [extra, setExtra] = useState(toPctInput(s?.extraPromoBps ?? 0))
  const [margin, setMargin] = useState(toPctInput(s?.platformMarginBps ?? 500))
  const [note, setNote] = useState(s?.extraPromoNote ?? "")
  const [reason, setReason] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const masterBps = toBps(master)
  const marginBps = toBps(margin)
  const validPreview = Number.isFinite(masterBps) && Number.isFinite(marginBps) && masterBps >= marginBps
  const targetPreview = validPreview ? masterBps - marginBps : null

  async function save(e: FormEvent) {
    e.preventDefault()
    const masterDiscountBps = toBps(master)
    const extraPromoBps = extra.trim() === "" ? 0 : toBps(extra)
    const platformMarginBps = toBps(margin)
    if (!Number.isFinite(masterDiscountBps) || !Number.isFinite(extraPromoBps) || !Number.isFinite(platformMarginBps)) {
      setErr("Isi kolom diskon Mengantar, promo ekstra, dan margin dengan angka persentase yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      const res = await api<{ aboveTarget: number }>(`/tarif/kebijakan/master/${courier.courierCode}`, {
        body: {
          masterDiscountBps,
          extraPromoBps,
          platformMarginBps,
          extraPromoNote: note.trim() || null,
          reason,
        },
      })
      toast.success(`Aturan ${courier.name} tersimpan.`)
      if (res.aboveTarget > 0) toast.warning(`${res.aboveTarget} diskon ${courier.name} yang berjalan di atas aturan baru. Lihat Diskon per Gerai › Margin kurang.`)
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan aturan.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ubah Aturan — {courier.name}</DialogTitle>
          <DialogDescription>Diskon gerai yang sudah berjalan tidak ikut berubah.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="ms-master">Diskon Mengantar (%)</FieldLabel>
              <Input id="ms-master" inputMode="decimal" value={master} onChange={(e) => setMaster(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="ms-extra">Promo ekstra (%)</FieldLabel>
              <Input id="ms-extra" inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="ms-margin">Margin (%)</FieldLabel>
              <Input id="ms-margin" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} className="tabular-nums" />
            </Field>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs tabular-nums">
            Diskon awal dan batas tertinggi gerai: <strong className="text-safe">{targetPreview !== null ? bpsText(targetPreview) : "—"}</strong>
            {Number.isFinite(toBps(extra)) && toBps(extra) > 0 ? <span className="text-muted-foreground"> (+ {bpsText(toBps(extra))}* promo ekstra)</span> : null}
            {custom && courier.band ? <p className="mt-1 text-warn">Batas khusus {bpsText(courier.band.minBps)}–{bpsText(courier.band.maxBps)} akan diganti.</p> : null}
          </div>
          <Field>
            <FieldLabel htmlFor="ms-note">Catatan promo (opsional)</FieldLabel>
            <Input id="ms-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Contoh: Promo ekstra berlaku mengikuti ketentuan Mengantar" />
            <FieldDescription>Tampil di bawah nama ekspedisi.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="ms-reason">Alasan perubahan (min. 5 karakter, dicatat di log audit)</FieldLabel>
            <Textarea id="ms-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} />
          </Field>
          {err ? <FieldError>{err}</FieldError> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Batal</Button>
            <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan Aturan"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
