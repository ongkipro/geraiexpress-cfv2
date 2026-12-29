import { Button } from "@shared/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@shared/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { toast } from "@shared/components/ui/sonner"
import { Textarea } from "@shared/components/ui/textarea"
import { SparklesIcon } from "lucide-react"
import { useState, type FormEvent } from "react"
import { api, ApiError } from "../../lib/api"
import { bpsText } from "../../lib/discount"
import { type Band, type CourierPolicyRow, toBps, toPctInput, totpRedirect } from "./types"

export function CourierBandDialog({ courier, platform, onClose, onSaved }: { courier: CourierPolicyRow; platform: Band; onClose: () => void; onSaved: () => void }) {
  const cur = courier.band ?? platform
  const [min, setMin] = useState(toPctInput(cur.minBps))
  const [def, setDef] = useState(toPctInput(cur.defaultBps))
  const [max, setMax] = useState(toPctInput(cur.maxBps))
  const [reason, setReason] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  function fillFromMaster() {
    if (!courier.schedule) return
    const target = courier.schedule.targetGeraiBps
    const minBps = Math.min(platform.minBps, target)
    setMin(toPctInput(minBps))
    setDef(toPctInput(target))
    setMax(toPctInput(target))
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const minBps = toBps(min)
    const defaultBps = toBps(def)
    const maxBps = toBps(max)
    if (!Number.isFinite(minBps) || !Number.isFinite(defaultBps) || !Number.isFinite(maxBps)) {
      setErr("Isi kolom minimum, default, dan maksimum dengan angka persentase yang valid.")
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

  async function resetToPlatform() {
    setPending(true)
    setErr(null)
    try {
      await api(`/tarif/kebijakan/kurir/${courier.courierCode}`, { body: { band: null, reason } })
      toast.success(`${courier.name} dikembalikan ke batas default platform.`)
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
          <DialogTitle>Batas Diskon — {courier.name}</DialogTitle>
          <DialogDescription>
            {courier.schedule
              ? `Master Mengantar ${bpsText(courier.schedule.masterDiscountBps)}${courier.schedule.extraPromoBps ? ` + ${bpsText(courier.schedule.extraPromoBps)}*` : ""} · Margin Platform ${bpsText(courier.schedule.platformMarginBps)} · Target Gerai ${bpsText(courier.schedule.targetGeraiBps)}.`
              : "Batas minimum, default, dan maksimum yang diizinkan untuk ekspedisi ini."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          {courier.schedule ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span className="text-muted-foreground">Kunci default &amp; plafon atas ke Target Gerai?</span>
              <Button type="button" size="sm" variant="outline" onClick={fillFromMaster}>
                <SparklesIcon aria-hidden /> Pakai Target Gerai
              </Button>
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="cb-min">Minimum (%)</FieldLabel>
              <Input id="cb-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="cb-def">Default (%)</FieldLabel>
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
            {courier.band ? (
              <Button type="button" variant="ghost" disabled={pending || reason.trim().length < 5} onClick={() => void resetToPlatform()}>
                Kembalikan ke Bawaan Platform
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

export function MasterScheduleDialog({ courier, onClose, onSaved }: { courier: CourierPolicyRow; onClose: () => void; onSaved: () => void }) {
  const s = courier.schedule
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
      setErr("Isi kolom master, promo ekstra, dan margin dengan angka persentase yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      await api(`/tarif/kebijakan/master/${courier.courierCode}`, {
        body: {
          masterDiscountBps,
          extraPromoBps,
          platformMarginBps,
          extraPromoNote: note.trim() || null,
          reason,
        },
      })
      toast.success(`Jadwal master ${courier.name} tersimpan.`)
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan jadwal master.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Jadwal Master Partner — {courier.name}</DialogTitle>
          <DialogDescription>Referensi tarif resmi dari Mengantar dan porsi margin platform GeraiExpress.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="ms-master">Master (%)</FieldLabel>
              <Input id="ms-master" inputMode="decimal" value={master} onChange={(e) => setMaster(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="ms-extra">Promo ekstra (%)</FieldLabel>
              <Input id="ms-extra" inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="ms-margin">Margin platform (%)</FieldLabel>
              <Input id="ms-margin" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} className="tabular-nums" />
            </Field>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs tabular-nums">
            Target Diskon Gerai: <strong className="text-safe">{targetPreview !== null ? bpsText(targetPreview) : "—"}</strong>
            {Number.isFinite(toBps(extra)) && toBps(extra) > 0 ? <span className="text-muted-foreground"> (+ {bpsText(toBps(extra))}* promo ekstra)</span> : null}
          </div>
          <Field>
            <FieldLabel htmlFor="ms-note">Catatan promo (opsional)</FieldLabel>
            <Input id="ms-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Contoh: Promo ekstra berlaku mengikuti ketentuan Mengantar" />
            <FieldDescription>Ditampilkan di bawah nama ekspedisi pada tabel kebijakan.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="ms-reason">Alasan perubahan (min. 5 karakter, dicatat di log audit)</FieldLabel>
            <Textarea id="ms-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} />
          </Field>
          {err ? <FieldError>{err}</FieldError> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Batal</Button>
            <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan Master"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
