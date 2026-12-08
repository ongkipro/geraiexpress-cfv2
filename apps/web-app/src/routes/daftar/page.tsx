import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { useNavigate } from "@tanstack/react-router"
import { PreciseAreaPicker, type Area } from "../../components/area-picker"
import { AuthCard, FormAlert, WizardBar } from "../../components/auth/auth-card"
import { TextField } from "../../components/auth/text-field"
import { Button } from "../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../components/ui/field"
import { Textarea } from "../../components/ui/textarea"
import { api, ApiError } from "../../lib/api"
import { sanitizePhone } from "../../lib/input"
import { CheckboxField } from "../../components/admin/page"

type Step = 2 | 3

/**
 * `Gerai Berkah Jaya` → `geraiberkahjaya`: the suggested address has no hyphen (owner 2026-12-09: easier to say and to
 * type on a phone). The owner may still type one; the 3–30 char `*.geraimitra.com` rule is judged by the server.
 */
function slugify(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 30)
}

// Outlet application after the account (DEC-250 wizard `Langkah 2 / 3` and `3 / 3`; each step fits one viewport,
// the summary step is folded into Tahap 3). PR-01: submission is blocked until the pickup area is chosen from the
// Mengantar address search.
export function DaftarPage() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>(2)
  const [businessName, setBusinessName] = useState("")
  const [slug, setSlug] = useState("")
  // The address follows the name until the applicant opens `Ubah` (or the server rejects it) and types their own.
  const [slugOpen, setSlugOpen] = useState(false)
  const [slugEdited, setSlugEdited] = useState(false)
  const [whatsapp, setWhatsapp] = useState("")
  const [sellerEmail, setSellerEmail] = useState("")
  const [picName, setPicName] = useState("")
  const [picPhone, setPicPhone] = useState("")
  const [street, setStreet] = useState("")
  const [area, setArea] = useState<Area | null>(null)
  const [postalCode, setPostalCode] = useState("")
  // A late prefill never overwrites an area or kode pos the applicant already touched (they travel as one pair).
  const areaTouched = useRef(false)
  const [consent, setConsent] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rejectNote, setRejectNote] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const consentId = useId()
  // HP PIC follows WhatsApp gerai until the applicant edits it (Sol R1).
  const [picPhoneEdited, setPicPhoneEdited] = useState(false)
  // Prefill rejected application so the applicant can fix fields without re-typing everything.
  useEffect(() => {
    let alive = true
    api<{
      application: {
        state: string
        business_name: string
        slug: string
        decision_reason: string | null
        contact_whatsapp?: string | null
        seller_email?: string | null
        outlet?: { picName?: string; picPhone?: string; areaId?: string; areaLabel?: string; streetAddress?: string; postalCode?: string | null } | null
      } | null
    }>("/onboarding/status")
      .then((d) => {
        if (!alive || d.application?.state !== "rejected") return
        const a = d.application
        setRejectNote(a.decision_reason || "Periksa kembali data gerai lalu ajukan ulang.")
        setBusinessName((cur) => cur || a.business_name)
        setSlug((cur) => {
          if (cur) return cur
          // An address suggested under the old rule (`gerai-malang`) still counts as the suggestion, not as typed by hand.
          setSlugEdited(a.slug.replace(/-/g, "") !== slugify(a.business_name))
          return a.slug
        })
        if (a.contact_whatsapp) setWhatsapp((cur) => cur || a.contact_whatsapp!)
        if (a.seller_email) setSellerEmail((cur) => cur || a.seller_email!)
        const o = a.outlet
        if (o) {
          if (o.picName) setPicName((cur) => cur || o.picName!)
          if (o.picPhone) {
            setPicPhone((cur) => cur || o.picPhone!)
            if (o.picPhone !== a.contact_whatsapp) setPicPhoneEdited(true)
          }
          if (o.streetAddress) setStreet((cur) => cur || o.streetAddress!)
          if (o.areaId && o.areaLabel && !areaTouched.current) {
            // The stored code may be the applicant's own override, so it fills the input only and is never treated
            // as the area's Mengantar code (an emptied field then sends nothing rather than the old override).
            setArea({ id: o.areaId, label: o.areaLabel, postalCode: null })
            setPostalCode(o.postalCode ?? "")
          }
        }
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    if (postalCode && !/^\d{5}$/.test(postalCode)) {
      setFieldErrors({ postalCode: "Kode pos harus 5 angka." })
      return
    }
    setPending(true)
    setError(null)
    setFieldErrors({})
    try {
      await api("/onboarding/application", {
        body: {
          slug,
          businessName,
          contactWhatsapp: whatsapp,
          sellerEmail,
          consentMengantar: consent,
          outlet: { name: businessName, picName, picPhone, areaId: area?.id ?? "", areaLabel: area?.label ?? "", areaQuery: area?.q, streetAddress: street, postalCode: postalCode || area?.postalCode || null, latitude: null, longitude: null },
        },
      })
      await navigate({ to: "/daftar/status" })
    } catch (err) {
      const ae = err instanceof ApiError ? err : null
      // The answer may have been lost while the gerai was being set up, or the application is already stored: the
      // status page tells the truth; sending the form again would only be refused.
      // Checked after every failure: a dropped connection or a cut-off answer arrives here as an ordinary error.
      {
        const stored = await api<{ application: { state: string } | null }>("/onboarding/status").catch(() => null)
        if (stored?.application && stored.application.state !== "rejected") {
          await navigate({ to: "/daftar/status" })
          return
        }
      }
      setError(ae?.body.message ?? "Terjadi kesalahan. Silakan coba lagi.")
      setFieldErrors(ae?.body.field_errors ?? {})
      const fe = ae?.body.field_errors ?? {}
      if (fe.slug || fe.businessName || fe.contactWhatsapp || fe.sellerEmail) setStep(2)
      if (fe.slug) setSlugOpen(true)
    } finally {
      setPending(false)
    }
  }

  const toPickup = (e: FormEvent) => {
    e.preventDefault()
    const fe: Record<string, string> = {}
    if (businessName.trim().length < 2) fe.businessName = "Nama gerai wajib diisi."
    if (!/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(slug.trim())) fe.slug = "Alamat gerai 3–30 karakter (huruf kecil, angka, tanda hubung)."
    if (!/^(?:\+?62|0)8\d{8,12}$/.test(whatsapp.replace(/[\s\-().]/g, ""))) fe.contactWhatsapp = "Masukkan nomor WhatsApp Indonesia (contoh: 0812xxxxxxxx)."
    if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(sellerEmail.trim())) fe.sellerEmail = "Masukkan alamat email yang valid."
    if (Object.keys(fe).length) {
      setFieldErrors(fe)
      if (fe.slug) setSlugOpen(true)
      return
    }
    setFieldErrors({})
    setError(null)
    // Smart default: the pickup contact usually answers the gerai WhatsApp, until the applicant edits HP PIC.
    if (!picPhoneEdited) setPicPhone(whatsapp)
    setStep(3)
  }

  return (
    <AuthCard
      switcher="daftar"
      slug={slug}
      title={step === 2 ? "Identitas gerai" : "Titik jemput kurir"}
      progress={<WizardBar current={step} onBack={step === 3 && !pending ? () => setStep(2) : undefined} />}
      description={step === 2 ? "Nama dan alamat situs gerai, serta kontak untuk akun Mengantar." : "Tempat kurir menjemput paket gerai Anda."}
    >
      {rejectNote && !error ? <FormAlert tone="warn">Pengajuan sebelumnya perlu diperbaiki: {rejectNote}</FormAlert> : null}
      {error ? <FormAlert>{error}</FormAlert> : null}
      {step === 2 ? (
        <form className="flex flex-col gap-4" onSubmit={toPickup} noValidate>
          <div className="flex flex-col gap-2">
            <TextField label="Nama gerai" name="businessName" placeholder="Contoh: Gerai Berkah Jaya" value={businessName} onChange={(v) => { setBusinessName(v); if (!slugEdited) setSlug(slugify(v)) }} error={fieldErrors.businessName} required maxLength={80} />
            {/* DEC-250: the live address pill; `Ubah` (or a server slug error) opens the editor. */}
            <div data-domain-pill className="flex items-center gap-2 rounded-2xl bg-gx-tile py-1.5 pr-1.5 pl-3 sm:gap-3 sm:pl-3.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-mono text-xs font-semibold [overflow-wrap:anywhere] text-slate-900 sm:text-[13px]">{slug || "namagerai"}.geraimitra.com</span>
                <span className={`text-xs font-semibold ${!slugEdited && slug ? "text-green-700" : "text-slate-500"}`}>{slugEdited ? "Diubah manual" : slug ? "✓ Otomatis" : "Diisi dari nama gerai"}</span>
              </span>
              <button type="button" aria-expanded={slugOpen || Boolean(fieldErrors.slug)} aria-controls="slug-editor" onClick={() => setSlugOpen((v) => !v)} className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-white px-3 text-[13px] sm:px-4 font-bold text-gx-action shadow-[0_1px_2px_rgb(15_23_42/0.08)] hover:bg-gx-action-tint md:min-h-9">
                Ubah
              </button>
            </div>
            {slugOpen || fieldErrors.slug ? (
              <div id="slug-editor">
                <TextField label="Alamat gerai" name="slug" placeholder="gerai-berkah-jaya" value={slug} onChange={(v) => { setSlug(v.toLowerCase()); setSlugEdited(true) }} error={fieldErrors.slug} suffix=".geraimitra.com" required maxLength={30} />
              </div>
            ) : null}
          </div>
          <TextField label="WhatsApp gerai" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="08xx-xxxx-xxxx" value={whatsapp} onChange={(v) => setWhatsapp(sanitizePhone(v))} error={fieldErrors.contactWhatsapp} required />
          <TextField label="Email untuk akun Mengantar" name="sellerEmail" type="email" inputMode="email" placeholder="gerai@gmail.com" value={sellerEmail} onChange={(v) => { setSellerEmail(v); setConsent(false) }} error={fieldErrors.sellerEmail} hint="Satu-satunya jalan masuk ke akun Mengantar." required />
          <Button type="submit" size="lg">Lanjut ke Titik Jemput →</Button>
        </form>
      ) : null}
      {step === 3 ? (
        <form className="flex flex-col gap-3.5" onSubmit={submit} noValidate>
          <PreciseAreaPicker
            label="Wilayah"
            endpoint="/onboarding/areas"
            value={area}
            postalCode={postalCode}
            onChange={(a) => {
              areaTouched.current = true
              setArea(a)
              // A new choice answers the server's refusal of the previous one.
              setFieldErrors((f) => ({ ...f, areaId: "" }))
              if (a) setPostalCode(a.postalCode ?? "")
            }}
            onPostalCodeChange={(zip) => {
              areaTouched.current = true
              setPostalCode(zip)
            }}
            error={fieldErrors.areaId}
            postalError={fieldErrors.postalCode}
          />
          <Field data-invalid={fieldErrors.streetAddress ? true : undefined}>
            <FieldLabel htmlFor="daftar-street">Alamat lengkap titik jemput</FieldLabel>
            <Textarea
              id="daftar-street"
              name="street"
              rows={2}
              className="min-h-14"
              placeholder="Jl. Merdeka No. 12, RT 02/RW 05 (dekat patokan)"
              value={street}
              onChange={(e) => setStreet(e.target.value)}
              required
              maxLength={200}
              aria-invalid={fieldErrors.streetAddress ? true : undefined}
            />
            {fieldErrors.streetAddress ? <FieldError>{fieldErrors.streetAddress}</FieldError> : null}
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <TextField label="Nama kontak jemput" name="picName" placeholder="Nama penanggung jawab" value={picName} onChange={setPicName} error={fieldErrors.picName} required maxLength={80} />
            <TextField label="HP kontak jemput" name="picPhone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="08xx-xxxx-xxxx" value={picPhone} onChange={(v) => { setPicPhone(sanitizePhone(v)); setPicPhoneEdited(true) }} error={fieldErrors.picPhone} required />
          </div>
          <CheckboxField id={consentId} align="start" checked={consent} onCheckedChange={setConsent}>
            <span className="text-sm leading-snug">Saya setuju GeraiExpress membuatkan akun seller Mengantar untuk gerai ini dengan email <strong className="font-semibold [overflow-wrap:anywhere] text-slate-900" data-seller-email>{sellerEmail}</strong>, serta menyetujui{" "}<a href="https://www.mengantar.com/terms/" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Syarat & Ketentuan</a>{" "}dan{" "}<a href="https://www.mengantar.com/privacy-policy/" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Kebijakan Privasi Mengantar</a>. Saldo dan COD gerai dipegang di akun tersebut.</span>
          </CheckboxField>
          <Button type="submit" size="lg" disabled={pending || !consent || !area}>{pending ? "Mengirim…" : "Daftarkan Gerai"}</Button>
        </form>
      ) : null}
    </AuthCard>
  )
}
