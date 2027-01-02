import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { useNavigate, useRouteContext } from "@tanstack/react-router"
import { geraiName } from "@gx/domain/contacts"
import { ArrowRightIcon, CheckIcon, CircleAlertIcon, LoaderCircleIcon, PencilIcon } from "lucide-react"
import { AreaPicker, type Area } from "../../components/area-picker"
import { AuthCard, FormAlert, looksLikeEmail, SignInLink, WizardActions, WizardBar } from "../../components/auth/auth-card"
import { TextField } from "../../components/auth/text-field"
import { Button } from "../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../components/ui/field"
import { Textarea } from "../../components/ui/textarea"
import { api, ApiError } from "../../lib/api"
import { arrivingName, forgetArrivingName, takesArrivingName } from "../../lib/arriving-name"
import { useFocusInvalid } from "../../lib/focus-invalid"
import { sanitizePhone } from "../../lib/input"
import { CheckboxField } from "../../components/admin/page"
import { AccountStep } from "./akun"

type Step = 1 | 2 | 3

const isPhone = (v: string) => /^(?:\+?62|0)8\d{8,12}$/.test(v.replace(/[\s\-().]/g, ""))

/**
 * Browser draft of the gerai and pickup steps (TASK-739): on a phone the owner leaves for the mail app to read the
 * code and the tab may be reloaded; the draft brings every field back. Session storage only (this tab), never the
 * password, never the consent tick; cleared once the application is stored.
 */
const DRAFT_KEY = "gx-daftar-draft"
interface Draft {
  step: 1 | 2
  businessName: string
  slug: string
  slugEdited: boolean
  whatsapp: string
  sellerEmail: string
  picName: string
  picPhone: string
  picPhoneEdited: boolean
  listed: boolean | undefined
  street: string
  area: Area | null
  postalCode: string
  /** The verified login email, kept only while it differs from the Mengantar email and the applicant has not chosen. */
  loginEmail: string
}
function readDraft(signedIn: boolean): Partial<Draft> {
  let draft: Partial<Draft> = {}
  try {
    draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}") as Partial<Draft>
  } catch {
    // No draft (or storage blocked): start empty.
  }
  // The name painted on the sign at geraiexpress.com (DEC-328), under the rule of `takesArrivingName` (DEC-329).
  const name = arrivingName()
  return name && takesArrivingName(draft, signedIn) ? { ...draft, step: 1, businessName: name, slug: slugify(name), slugEdited: false } : draft
}

/**
 * `Gerai Berkah Jaya` → `geraiberkahjaya`: the suggested address has no hyphen (owner 2026-12-09: easier to say and to
 * type on a phone). The owner may still type one; the 3–30 char `*.geraimitra.com` rule is judged by the server.
 */
function slugify(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 30)
}

// Gerai registration wizard (DEC-250, TASK-739): `Identitas gerai` → `Titik jemput` → `Akun pemilik` (email + OTP,
// only when signed out). Each step fits one viewport. PR-01: submission is blocked until the pickup area is chosen
// from the Mengantar address search.
export function DaftarPage() {
  const navigate = useNavigate()
  const ctx = useRouteContext({ from: "/daftar" })
  const [signedIn, setSignedIn] = useState(ctx.signedIn)
  const [draft] = useState(() => readDraft(ctx.signedIn))
  // Read once: coming back to this page later in the same tab starts from the draft alone.
  useEffect(forgetArrivingName, [])
  const [step, setStep] = useState<Step>(draft.step ?? 1)
  const [businessName, setBusinessName] = useState(draft.businessName ?? "")
  const [slug, setSlug] = useState(draft.slug ?? "")
  // The address follows the name until the applicant opens `Ubah` (or the server rejects it) and types their own.
  const [slugOpen, setSlugOpen] = useState(false)
  const [slugEdited, setSlugEdited] = useState(draft.slugEdited ?? false)
  const [whatsapp, setWhatsapp] = useState(draft.whatsapp ?? "")
  const [sellerEmail, setSellerEmail] = useState(draft.sellerEmail ?? "")
  const [picName, setPicName] = useState(draft.picName ?? "")
  const [picPhone, setPicPhone] = useState(draft.picPhone ?? "")
  const [street, setStreet] = useState(draft.street ?? "")
  const [area, setArea] = useState<Area | null>(draft.area ?? null)
  const [postalCode, setPostalCode] = useState(draft.postalCode ?? "")
  // A late prefill never overwrites an area or kode pos the applicant already touched (they travel as one pair).
  const areaTouched = useRef(Boolean(draft.area))
  const [consent, setConsent] = useState(false)
  // Undefined until the applicant touches it: only then a rejected application may not fill it.
  const [listed, setListed] = useState<boolean | undefined>(draft.listed)
  // Changed in step 3 (often a typo of step 1): the seller account must not be made on the old address unasked.
  const [loginEmail, setLoginEmail] = useState(draft.loginEmail ?? "")
  const emailChoice = Boolean(loginEmail) && loginEmail.toLowerCase() !== sellerEmail.trim().toLowerCase()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rejectNote, setRejectNote] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  // A field's error goes as soon as that field is edited (operators read a red line as "still wrong").
  const clearErr = (k: string) => setFieldErrors((f) => (f[k] ? { ...f, [k]: "" } : f))
  const [formRef, focusInvalid] = useFocusInvalid()
  const consentId = useId()
  const listedId = useId()
  // Live address check (benchmark gap: a taken address used to surface only after the OTP). `ownSlug` is the address of
  // this applicant's own rejected application, which the server would accept again.
  const [slugCheck, setSlugCheck] = useState<{ slug: string; state: "checking" | "free" | "taken"; message?: string } | null>(null)
  const ownSlug = useRef("")
  useEffect(() => {
    const s = slug.trim()
    if (!/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(s) || s === ownSlug.current) return setSlugCheck(null)
    setSlugCheck({ slug: s, state: "checking" })
    let alive = true
    const t = setTimeout(() => {
      api<{ available: boolean; message: string | null }>(`/onboarding/slug?slug=${encodeURIComponent(s)}`)
        .then((r) => alive && s !== ownSlug.current && setSlugCheck({ slug: s, state: r.available ? "free" : "taken", message: r.message ?? undefined }))
        // A failed check (offline, throttled) says nothing; the submit still checks.
        .catch(() => alive && setSlugCheck(null))
    }, 400)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [slug])
  const slugTaken = slugCheck?.slug === slug.trim() && slugCheck.state === "taken"
  // HP PIC follows WhatsApp gerai until the applicant edits it (Sol R1).
  const [picPhoneEdited, setPicPhoneEdited] = useState(draft.picPhoneEdited ?? false)
  useEffect(() => {
    const d: Draft = { step: step === 1 ? 1 : 2, businessName, slug, slugEdited, whatsapp, sellerEmail, picName, picPhone, picPhoneEdited, listed, street, area, postalCode, loginEmail }
    if (!businessName && !whatsapp && !sellerEmail && !street && !area) return
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d))
    } catch {
      // Storage full or blocked (private mode): the wizard still works, only a reload loses the draft.
    }
  }, [step, businessName, slug, slugEdited, whatsapp, sellerEmail, picName, picPhone, picPhoneEdited, listed, street, area, postalCode, loginEmail])
  // Prefill rejected application so the applicant can fix fields without re-typing everything.
  useEffect(() => {
    if (!signedIn) return
    let alive = true
    api<{
      application: {
        state: string
        business_name: string
        slug: string
        decision_reason: string | null
        contact_whatsapp?: string | null
        seller_email?: string | null
        outlet?: { picName?: string; picPhone?: string; areaId?: string; areaLabel?: string; streetAddress?: string; postalCode?: string | null; listed?: boolean } | null
      } | null
      suspendedGerai?: string | null
    }>("/onboarding/status")
      .then((d) => {
        if (!alive) return
        // Opened by someone whose application is not theirs to change now (under review, or the gerai is suspended). An
        // account created in this wizard is left to `submit`, which is storing the application meanwhile.
        if (ctx.signedIn && (d.suspendedGerai || (d.application && d.application.state !== "rejected"))) return void navigate({ to: "/daftar/status", replace: true })
        if (d.application?.state !== "rejected") return
        const a = d.application
        setRejectNote(a.decision_reason || "Periksa kembali data gerai lalu ajukan ulang.")
        // Set for a saved draft too: after a reload the check would otherwise call the applicant's own address taken.
        ownSlug.current = a.slug
        setSlugCheck((c) => (c?.slug === a.slug ? null : c))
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
          if (o.listed === false) setListed((cur) => cur ?? false)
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
  }, [signedIn, ctx.signedIn, navigate])

  function toAccount(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    const fe: Record<string, string> = {}
    if (!area) fe.areaId = "Pilih kecamatan, lalu kelurahan titik jemput."
    if (!consent) fe.consent = "Centang persetujuan ini untuk melanjutkan."
    if (postalCode && !/^\d{5}$/.test(postalCode)) fe.postalCode = "Kode pos harus 5 angka."
    if (!street.trim()) fe.streetAddress = "Alamat lengkap wajib diisi."
    if (!picName.trim()) fe.picName = "Nama kontak wajib diisi."
    if (!isPhone(picPhone)) fe.picPhone = "Masukkan nomor HP Indonesia."
    if (Object.keys(fe).length) {
      setFieldErrors(fe)
      focusInvalid()
      return
    }
    if (signedIn) return void submit()
    setFieldErrors({})
    setError(null)
    setStep(3)
  }

  async function submit() {
    if (pending) return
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
          showInDirectory: listed !== false,
          outlet: { name: businessName, picName, picPhone, areaId: area?.id ?? "", areaLabel: area?.label ?? "", areaQuery: area?.q, streetAddress: street, postalCode: postalCode || area?.postalCode || null, latitude: null, longitude: null },
        },
      })
      sessionStorage.removeItem(DRAFT_KEY)
      await navigate({ to: "/daftar/status" })
    } catch (err) {
      const ae = err instanceof ApiError ? err : null
      // The answer may have been lost while the gerai was being set up, or the application is already stored: the
      // status page tells the truth; sending the form again would only be refused.
      // Checked after every failure: a dropped connection or a cut-off answer arrives here as an ordinary error.
      {
        const stored = await api<{ application: { state: string } | null }>("/onboarding/status").catch(() => null)
        if (stored?.application && stored.application.state !== "rejected") {
          sessionStorage.removeItem(DRAFT_KEY)
          await navigate({ to: "/daftar/status" })
          return
        }
      }
      setError(ae?.body.message ?? "Terjadi kesalahan. Silakan coba lagi.")
      // The server names the consent field `consentMengantar`; the checkbox reads `consent`.
      const { consentMengantar, ...rest } = ae?.body.field_errors ?? {}
      const fe: Record<string, string> = consentMengantar ? { ...rest, consent: consentMengantar } : rest
      setFieldErrors(fe)
      setStep(fe.slug || fe.businessName || fe.contactWhatsapp || fe.sellerEmail ? 1 : 2)
      if (fe.slug) setSlugOpen(true)
      if (Object.keys(fe).length) focusInvalid()
    } finally {
      setPending(false)
    }
  }

  const toPickup = (e: FormEvent) => {
    e.preventDefault()
    const fe: Record<string, string> = {}
    // The server's rule for `Nama gerai`, asked at step 1 instead of after the account exists.
    const named = geraiName(businessName)
    if (!named.ok) fe.businessName = named.message
    if (!/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(slug.trim())) fe.slug = "Alamat situs gerai 3–30 karakter (huruf kecil, angka, tanda hubung)."
    if (!isPhone(whatsapp)) fe.contactWhatsapp = "Masukkan nomor WhatsApp Indonesia (contoh: 0812xxxxxxxx)."
    if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(sellerEmail.trim())) fe.sellerEmail = "Masukkan alamat email yang valid."
    if (!fe.slug && slugTaken) fe.slug = slugCheck?.message ?? "Alamat situs gerai sudah dipakai. Pilih nama lain."
    if (Object.keys(fe).length) {
      setFieldErrors(fe)
      focusInvalid()
      if (fe.slug) setSlugOpen(true)
      return
    }
    setFieldErrors({})
    setError(null)
    // Smart default: the pickup contact usually answers the gerai WhatsApp, until the applicant edits HP PIC.
    if (!picPhoneEdited && whatsapp !== picPhone) {
      setPicPhone(whatsapp)
      setConsent(false)
    }
    setStep(2)
  }

  // The picture beside the form: each answer adds its part of the gerai (DEC-327).
  const build = {
    step,
    name: businessName,
    slug,
    contact: isPhone(whatsapp),
    email: looksLikeEmail(sellerEmail),
    place: area?.label.split(",")[0] ?? "",
    pickup: Boolean(area && street.trim() && picName.trim()) && isPhone(picPhone),
    account: pending,
  }

  if (step === 3 && !signedIn) {
    return (
      <AccountStep
        build={build}
        defaultEmail={sellerEmail}
        defaultName={picName}
        onBack={() => setStep(2)}
        onCreated={async (email) => {
          // The account now exists: whatever the application answers, the wizard continues signed in.
          setSignedIn(true)
          setStep(2)
          if (email.toLowerCase() !== sellerEmail.trim().toLowerCase()) return setLoginEmail(email)
          await submit()
        }}
      />
    )
  }

  if (step === 2 && emailChoice) {
    return (
      <AuthCard
        flow="daftar"
        build={build}
        title="Email akun Mengantar"
        description="Email masuk Anda berbeda dari email untuk akun Mengantar. Pilih email yang benar-benar Anda buka: hanya lewat email itu saldo dan uang COD bisa diakses."
      >
        <div data-email-choice className="flex flex-col gap-3">
          <Button type="button" size="lg" className="h-auto min-h-11 py-2 whitespace-normal [overflow-wrap:anywhere]" onClick={() => { setSellerEmail(loginEmail); setLoginEmail(""); setConsent(false) }}>Pakai {loginEmail}</Button>
          <Button type="button" size="lg" variant="outline" className="h-auto min-h-11 py-2 whitespace-normal [overflow-wrap:anywhere]" onClick={() => setLoginEmail("")}>Tetap {sellerEmail}</Button>
        </div>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      flow="daftar"
      build={build}
      // Step 1 (the start) and the account step carry `Sudah punya akun? Masuk`; step 2 keeps one phone screen.
      corner={signedIn || step !== 1 ? undefined : <SignInLink />}
      footNote={step === 1 ? "Rp 0 untuk mendaftar dan memakai aplikasi kasir." : "Gerai langsung aktif setelah pendaftaran selesai."}
      title={step === 1 ? "Identitas gerai" : "Titik jemput kurir"}
      progress={<WizardBar current={step} steps={signedIn ? ["Gerai", "Titik Jemput"] : undefined} />}
      description={step === 1 ? "Nama, situs, dan kontak gerai Anda." : "Tempat kurir menjemput paket gerai Anda."}
    >
      {rejectNote && !error ? <FormAlert tone="warn">Pengajuan sebelumnya perlu diperbaiki: {rejectNote}</FormAlert> : null}
      {error ? <FormAlert>{error}</FormAlert> : null}
      {step === 1 ? (
        <form ref={formRef} className="flex flex-col gap-3 sm:gap-3.5" onSubmit={toPickup} noValidate>
          <div className="flex flex-col gap-2">
            <TextField label="Nama gerai" name="businessName" placeholder="Contoh: Gerai Berkah Jaya" value={businessName} onChange={(v) => { setBusinessName(v); clearErr("businessName"); if (!slugEdited) { setSlug(slugify(v)); clearErr("slug") } }} error={fieldErrors.businessName} required maxLength={80} />
            {/* DEC-250, DEC-398: the live address, no frame: the part the gerai owns stands on the marker. */}
            <div data-domain-pill className="flex items-center gap-3">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="pl-1 text-[15px] leading-6 [overflow-wrap:anywhere] text-slate-600"><span className="mr-1.5 inline-block gx-stabilo font-semibold text-slate-950">{slug || "namagerai"}</span><wbr />.geraimitra.com</span>
                <SlugStatus check={slugCheck?.slug === slug.trim() ? slugCheck : null} slug={slug} edited={slugEdited} />
              </span>
              <button type="button" aria-expanded={slugOpen || Boolean(fieldErrors.slug)} aria-controls="slug-editor" onClick={() => setSlugOpen((v) => !v)} className="-mr-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-primary hover:bg-brand-tint focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9">
                <PencilIcon aria-hidden className="size-3.5" />
                Ubah
              </button>
            </div>
            {slugOpen || fieldErrors.slug ? (
              <div id="slug-editor">
                <TextField label="Alamat situs gerai" name="slug" placeholder="gerai-berkah-jaya" value={slug} onChange={(v) => { setSlug(v.toLowerCase()); setSlugEdited(true); setSlugOpen(true); clearErr("slug") }} error={fieldErrors.slug} suffix=".geraimitra.com" required maxLength={30} />
              </div>
            ) : null}
          </div>
          <TextField label="WhatsApp gerai" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="08xx-xxxx-xxxx" value={whatsapp} onChange={(v) => { setWhatsapp(sanitizePhone(v)); clearErr("contactWhatsapp") }} error={fieldErrors.contactWhatsapp} required />
          <TextField label="Email untuk akun Mengantar" name="sellerEmail" type="email" inputMode="email" autoComplete="email" placeholder="gerai@gmail.com" value={sellerEmail} onChange={(v) => { setSellerEmail(v); clearErr("sellerEmail"); setConsent(false) }} error={fieldErrors.sellerEmail} hint="Email aktif Anda: satu-satunya jalan ke saldo dan COD." required />
          <CheckboxField id={listedId} align="start" className="py-0.5" checked={listed !== false} onCheckedChange={setListed}>
            <span className="block text-[13px] leading-[1.35]">Tampilkan nama & alamat gerai di peta geraimitra.com (bisa dimatikan).</span>
          </CheckboxField>
          <Button type="submit" size="lg">
            Lanjut ke Titik Jemput
            <ArrowRightIcon aria-hidden data-icon="inline-end" />
          </Button>
        </form>
      ) : null}
      {step === 2 ? (
        <form ref={formRef} className="flex flex-col gap-2 sm:gap-2.5" onSubmit={toAccount} noValidate>
          <div className="flex flex-col [&>div]:gap-2">
          <AreaPicker
            label="Kecamatan"
            endpoint="/onboarding/areas"
            value={area}
            postalCode={postalCode}
            onChange={(a) => {
              areaTouched.current = true
              setArea(a)
              // A new choice answers the server's refusal of the previous one.
              setFieldErrors((f) => ({ ...f, areaId: "", postalCode: "" }))
              if (a) setPostalCode(a.postalCode ?? "")
            }}
            onPostalCodeChange={(zip) => {
              areaTouched.current = true
              clearErr("postalCode")
              setPostalCode(zip)
            }}
            error={fieldErrors.areaId}
            postalError={fieldErrors.postalCode}
          />
          </div>
          <Field data-invalid={fieldErrors.streetAddress ? true : undefined}>
            <FieldLabel htmlFor="daftar-street">Alamat lengkap titik jemput</FieldLabel>
            <Textarea
              id="daftar-street"
              name="street"
              rows={2}
              className="min-h-11 py-1.5 leading-snug"
              placeholder="Jl. Merdeka No. 12, RT 02/RW 05 (dekat patokan)"
              value={street}
              onChange={(e) => { setStreet(e.target.value); clearErr("streetAddress") }}
              required
              maxLength={200}
              aria-invalid={fieldErrors.streetAddress ? true : undefined}
            />
            {fieldErrors.streetAddress ? <FieldError>{fieldErrors.streetAddress}</FieldError> : null}
          </Field>
          <div className="grid grid-cols-2 items-end gap-3 sm:gap-4">
            <TextField label="Nama kontak jemput" name="picName" placeholder="Contoh: Bu Rina" value={picName} onChange={(v) => { setPicName(v); clearErr("picName") }} error={fieldErrors.picName} required maxLength={80} />
            <TextField label="HP kontak jemput" name="picPhone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="08xx-xxxx-xxxx" value={picPhone} onChange={(v) => { setPicPhone(sanitizePhone(v)); clearErr("picPhone"); setPicPhoneEdited(true); setConsent(false) }} error={fieldErrors.picPhone} required />
          </div>
          <CheckboxField id={consentId} align="start" className="py-0.5" checked={consent} onCheckedChange={(v) => { setConsent(v); clearErr("consent") }} errorId={fieldErrors.consent ? `${consentId}-error` : undefined}>
            <span className="text-[13px] leading-[1.35]">Saya setuju GeraiExpress membuatkan akun seller Mengantar dengan email <strong className="font-semibold [overflow-wrap:anywhere] text-slate-900" data-seller-email>{sellerEmail}</strong> dan nomor HP <strong className="font-semibold text-slate-900">{picPhone || "kontak jemput"}</strong>, dan menyetujui{" "}<a href="https://www.mengantar.com/terms/" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Syarat & Ketentuan</a>{" "}dan{" "}<a href="https://www.mengantar.com/privacy-policy/" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Kebijakan Privasi Mengantar</a>. Saldo dan COD gerai dipegang di akun itu.</span>
          </CheckboxField>
          {fieldErrors.consent ? <FieldError id={`${consentId}-error`} className="-mt-2">{fieldErrors.consent}</FieldError> : null}
          <WizardActions onBack={() => setStep(1)} disabled={pending}>
            <Button type="submit" size="lg" disabled={pending}>{pending ? "Mengirim…" : signedIn ? "Daftarkan Gerai" : <>Lanjut ke Akun<ArrowRightIcon aria-hidden data-icon="inline-end" /></>}</Button>
          </WizardActions>
        </form>
      ) : null}
    </AuthCard>
  )
}

/** The line under the address: the live check when there is one, else how the address was made. */
function SlugStatus({ check, slug, edited }: { check: { state: "checking" | "free" | "taken"; message?: string } | null; slug: string; edited: boolean }) {
  const how = edited ? "Diubah manual" : "Otomatis"
  if (check?.state === "checking")
    return (
      <span data-slug-state="checking" className="inline-flex items-center gap-1 pl-1 text-xs font-medium text-slate-500">
        <LoaderCircleIcon aria-hidden className="size-3.5 motion-safe:animate-spin" />
        Memeriksa ketersediaan…
      </span>
    )
  if (check?.state === "taken")
    return (
      <span data-slug-state="taken" role="alert" className="inline-flex items-center gap-1 pl-1 text-xs font-medium text-danger">
        <CircleAlertIcon aria-hidden className="size-3.5 shrink-0" />
        {check.message ?? "Sudah dipakai."}
      </span>
    )
  if (check?.state === "free")
    return (
      <span data-slug-state="free" className="inline-flex items-center gap-1 pl-1 text-xs font-medium text-safe">
        <CheckIcon aria-hidden strokeWidth={3} className="size-3.5" />
        Tersedia · {how}
      </span>
    )
  return <span className="pl-1 text-xs text-slate-500">{slug ? how : "Situs Anda, ikut nama gerai"}</span>
}
