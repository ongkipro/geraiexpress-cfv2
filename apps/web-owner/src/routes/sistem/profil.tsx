import { lazy, Suspense, useRef, useState, type FormEvent } from "react"
import { Building2Icon, CalendarIcon } from "lucide-react"
import { FormAlert } from "@shared/components/auth/auth-card"
import { ErrorState, LoadingState, SectionCard } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { toast } from "@shared/components/ui/sonner"
import { Textarea } from "@shared/components/ui/textarea"
import { formatDate, ReloadFailed } from "../../components/page"
import { api, ApiError } from "../../lib/api"
import { dayLong, isDay, wibDay } from "../../lib/period"
import { stepUp } from "../../lib/step-up"
import { useApi } from "../../lib/use-api"

// The calendar library is loaded only when a date is chosen.
const DayCalendar = lazy(() => import("@shared/components/period-filter/inline-calendar").then((m) => ({ default: m.DayCalendar })))

const PROFILE_LABEL: Record<string, string> = {
  legal_name: "Nama badan usaha",
  brand_name: "Nama merek",
  nib: "NIB",
  akta_number: "Nomor akta",
  akta_date: "Tanggal akta",
  sk_kemenkumham_number: "Nomor SK Kemenkumham",
  pse_registration_number: "Nomor PSE",
  registered_address: "Alamat terdaftar",
  correspondence_address: "Alamat surat-menyurat",
  support_email: "Email bantuan",
  support_whatsapp: "WhatsApp bantuan",
  privacy_contact_email: "Email kontak privasi",
  director_name: "Nama direktur",
}

export function Profile() {
  const { data, error, loading, reload } = useApi<{ fields: Record<string, string | null>; npwpMasked: string | null; updatedAt: number | null }>("/sistem/profil-perusahaan")
  if (loading) return <LoadingState label="Memuat profil perusahaan" />
  if (!data) return <ErrorState message={error ?? "Gagal memuat."} onRetry={reload} />
  return (
    <>
      <ReloadFailed error={error} onRetry={reload} />
      <ProfileForm key={data.updatedAt ?? 0} data={data} onSaved={reload} />
    </>
  )
}

function ProfileForm({ data, onSaved }: { data: { fields: Record<string, string | null>; npwpMasked: string | null; updatedAt: number | null }; onSaved: () => void }) {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(Object.entries(data.fields).map(([k, x]) => [k, x ?? ""])))
  const [npwp, setNpwp] = useState("")
  const [reason, setReason] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [pending, setPending] = useState(false)
  const dirty = Object.entries(v).some(([k, x]) => x !== (data.fields[k] ?? "")) || npwp.length > 0
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setErrors({})
    setMsg(null)
    const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== (data.fields[k] ?? "")))
    try {
      await api("/sistem/profil-perusahaan", { body: { fields: { ...changed, ...(npwp ? { npwp } : {}) }, reason } })
      toast.success("Profil perusahaan tersimpan.")
      setMsg({ tone: "safe", text: "Profil perusahaan tersimpan." })
      onSaved()
    } catch (err) {
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return stepUp("/sistem?tab=profil")
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        setMsg({ tone: "danger", text: err.body.message })
      } else setMsg({ tone: "danger", text: "Gagal menyimpan." })
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard id="profil-perusahaan" icon={Building2Icon} title="Profil perusahaan operator">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-muted-foreground">Kosongkan bila belum ada. Halaman publik dan email hanya menampilkan isian yang sudah terisi.{data.updatedAt ? ` Terakhir diubah ${formatDate(data.updatedAt)}.` : ""}</p>
        <div className="grid gap-4 md:grid-cols-2">
          {Object.keys(PROFILE_LABEL).map((k) => (
            <Field key={k} data-invalid={errors[k] ? true : undefined}>
              <FieldLabel htmlFor={`lp-${k}`}>{PROFILE_LABEL[k]}</FieldLabel>
              {k === "akta_date" ? (
                <DateField id={`lp-${k}`} value={v[k] ?? ""} onChange={(day) => setV({ ...v, [k]: day })} />
              ) : (
                <Input id={`lp-${k}`} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} maxLength={300} aria-invalid={errors[k] ? true : undefined} />
              )}
              {errors[k] ? <FieldError>{errors[k]}</FieldError> : null}
            </Field>
          ))}
          <Field data-invalid={errors.npwp ? true : undefined}>
            <FieldLabel htmlFor="lp-npwp">NPWP</FieldLabel>
            <Input id="lp-npwp" value={npwp} onChange={(e) => setNpwp(e.target.value)} inputMode="numeric" autoComplete="off" placeholder={data.npwpMasked ?? "Belum diisi"} />
            {errors.npwp ? <FieldError>{errors.npwp}</FieldError> : <FieldDescription>Disimpan terenkripsi; hanya 4 digit terakhir yang ditampilkan.</FieldDescription>}
          </Field>
        </div>
        {/* Always present (disabled until something changed), so it is a plain footer row, not a sticky bar over the fields. */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-end">
          <Field className="flex-1">
            <FieldLabel htmlFor="lp-reason">Alasan (min. 5 karakter, dicatat di log audit)</FieldLabel>
            <Textarea id="lp-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} />
          </Field>
          <Button type="submit" disabled={pending || !dirty || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan"}</Button>
        </div>
        {msg ? <FormAlert tone={msg.tone}>{msg.text}</FormAlert> : null}
      </form>
    </SectionCard>
  )
}

/** A past date, chosen in the shared Calendar that unfolds under the field; the value stays `YYYY-MM-DD` or empty. */
function DateField({ id, value, onChange }: { id: string; value: string; onChange: (day: string) => void }) {
  const [open, setOpen] = useState(false)
  const [today] = useState(() => wibDay(Date.now()))
  const field = useRef<HTMLButtonElement>(null)
  // The calendar unmounts with the choice: focus returns to the field, whose text is the chosen day.
  const set = (day: string) => {
    onChange(day)
    setOpen(false)
    field.current?.focus()
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex gap-2">
        <Button ref={field} id={id} type="button" variant="outline" aria-expanded={open} aria-describedby={`${id}-nilai`} onClick={() => setOpen(!open)} className="gx-field h-11 min-w-0 flex-1 justify-between px-2.5 text-base font-normal md:h-9 md:text-sm">
          <span id={`${id}-nilai`} className={`truncate tabular-nums ${value ? "" : "text-muted-foreground"}`}>{isDay(value) ? dayLong(value) : value || "Belum diisi"}</span>
          <CalendarIcon aria-hidden />
        </Button>
        {value ? <Button type="button" variant="ghost" className="h-11 md:h-9" onClick={() => set("")}>Kosongkan</Button> : null}
      </div>
      {open ? <Suspense fallback={<LoadingState label="Memuat kalender" />}><DayCalendar value={isDay(value) ? value : null} min="1980-01-01" max={today} onPick={set} /></Suspense> : null}
    </div>
  )
}
