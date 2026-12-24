import { useState, type FormEvent } from "react"
import { UserRoundPenIcon } from "lucide-react"
import { Button } from "../../../components/ui/button"
import { CheckboxField, SectionCard } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { TextField } from "../../../components/auth/text-field"
import { api, ApiError } from "../../../lib/api"

/**
 * Mengantar refused the seller phone or email after the gerai was activated: the owner corrects it, confirms with the
 * account password, and the registration runs again at once. A new email needs a new consent (same text as `/daftar`).
 */
export function CorrectionForm<S>({ field, phone, email, disabled, onSaved }: { field: "phone" | "email"; phone: string; email: string; disabled: boolean; onSaved: (settings: S) => void }) {
  const [picPhone, setPicPhone] = useState(phone)
  const [sellerEmail, setSellerEmail] = useState(email)
  const [consent, setConsent] = useState(false)
  const [password, setPassword] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const emailChanged = sellerEmail.trim().toLowerCase() !== email

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setErrors({})
    setFormError(null)
    setSaving(true)
    try {
      const r = await api<{ state: string; settings: S & { correction: unknown } }>("/settings/mengantar/registration", { body: { sellerEmail, picPhone, consentMengantar: consent, password } })
      setPassword("")
      // Still refused: the page keeps this form, so say it here.
      if (r.settings.correction) setFormError("Mengantar masih menolak data ini. Periksa lagi, atau pakai data lain.")
      onSaved(r.settings)
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        if (!Object.keys(err.body.field_errors).length) setFormError(err.body.message)
      } else setFormError("Gagal menyimpan. Coba lagi.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <SectionCard
      icon={UserRoundPenIcon}
      title="Perbaiki Data Akun Mengantar"
      description={field === "phone" ? "Mengantar menolak nomor HP yang didaftarkan. Masukkan nomor lain, lalu kami daftarkan ulang. Bila nomor itu tetap ingin dipakai, hubungi Mengantar." : "Mengantar menolak email yang didaftarkan. Masukkan email lain, lalu kami daftarkan ulang."}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField label="Nomor HP akun Mengantar" name="picPhone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={picPhone} onChange={setPicPhone} error={errors.picPhone} hint="Kontak jemput di Profil Gerai tidak ikut berubah." required />
        <TextField label="Email untuk akun Mengantar" name="sellerEmail" type="email" inputMode="email" autoComplete="email" maxLength={254} value={sellerEmail} onChange={(v) => { setSellerEmail(v); setConsent(false) }} error={errors.sellerEmail} hint="Satu-satunya jalan masuk ke akun Mengantar." required />
        {emailChanged ? (
          <CheckboxField align="start" checked={consent} onCheckedChange={setConsent}>
            <span className="text-sm leading-snug">
              Saya setuju GeraiExpress membuatkan akun seller Mengantar dengan email <strong className="font-semibold [overflow-wrap:anywhere] text-slate-900">{sellerEmail}</strong> dan menyetujui{" "}
              <a href="https://www.mengantar.com/terms/" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Syarat &amp; Ketentuan</a> dan{" "}
              <a href="https://www.mengantar.com/privacy-policy/" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Kebijakan Privasi Mengantar</a>. Saldo dan COD gerai dipegang di akun itu.
            </span>
          </CheckboxField>
        ) : null}
        <TextField label="Kata sandi GeraiExpress Anda" name="password" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={setPassword} error={errors.password} hint="Untuk memastikan perubahan ini dari Anda." required />
        {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}
        <Button type="submit" className="w-full sm:w-auto sm:self-end" disabled={disabled || saving || !password || (emailChanged && !consent)}>
          {saving ? "Mendaftarkan…" : "Simpan & Daftarkan Ulang"}
        </Button>
      </form>
    </SectionCard>
  )
}
