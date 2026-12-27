import { useEffect, useState, type FormEvent } from "react"
import { Link } from "@tanstack/react-router"
import { AuthCard, FormAlert, SignInLink, WizardActions, WizardBar } from "../../components/auth/auth-card"
import type { DaftarScene } from "../../components/auth/auth-art"
import { TextField } from "../../components/auth/text-field"
import { Button } from "../../components/ui/button"
import { api, ApiError } from "../../lib/api"
import { useFocusInvalid } from "../../lib/focus-invalid"
import { SecurityStatus, TurnstileAction, useTurnstile } from "../../lib/turnstile"

type Sub = "akun" | "otp"

/**
 * `Langkah 3 / 3` of `/daftar` (TASK-739): the account comes last, after the gerai and its pickup point. One screen asks
 * email, name and password (email defaults to the Mengantar email, name to the pickup contact), `Kirim Kode` sends the
 * 6-digit code, and `Verifikasi & Daftarkan` verifies it, creates the account and hands over to the application. The
 * Mengantar seller account is only created by that application, so nothing exists before the email is proven.
 */
export function AccountStep({ build, defaultEmail, defaultName, onBack, onCreated }: { build: DaftarScene; defaultEmail: string; defaultName: string; onBack: () => void; onCreated: (loginEmail: string) => Promise<void> }) {
  const [sub, setSub] = useState<Sub>("akun")
  const { setContainer: turnstileBox, ...ts } = useTurnstile()
  const [email, setEmail] = useState(defaultEmail)
  const [name, setName] = useState(defaultName)
  const [password, setPassword] = useState("")
  const [otpId, setOtpId] = useState("")
  const [code, setCode] = useState("")
  // A verified code survives a refused name or password: fixing them does not need a new code.
  const [ticket, setTicket] = useState("")
  const [pending, setPending] = useState(false)
  const [resent, setResent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The email of step 1 is asked once: it shows as a filled row with `Ganti` (benchmark: no field is asked twice).
  const [emailOpen, setEmailOpen] = useState(!defaultEmail)
  // `Kirim ulang` waits 30 s after each code (BukuWarung's resend wait); the code itself stays valid 10 minutes.
  const [wait, setWait] = useState(0)
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  // A field's error goes as soon as that field is edited (operators read a red line as "still wrong").
  const clearErr = (k: string) => setFieldErrors((f) => (f[k] ? { ...f, [k]: "" } : f))
  const [formRef, focusInvalid] = useFocusInvalid()

  async function run(fn: () => Promise<void>) {
    if (pending) return
    setPending(true)
    setError(null)
    setFieldErrors({})
    try {
      await fn()
    } catch (err) {
      const ae = err instanceof ApiError ? err : null
      const fe = ae?.body.field_errors ?? {}
      setError(ae?.body.message ?? "Terjadi kesalahan. Silakan coba lagi.")
      setFieldErrors(fe)
      if (fe.name || fe.password || fe.email || ae?.body.code === "SIGNUP_TICKET_INVALID") setSub("akun")
      if (fe.email) setEmailOpen(true)
      if (Object.keys(fe).length) focusInvalid()
      if (ae?.body.code === "SIGNUP_TICKET_INVALID") setTicket("")
    } finally {
      setPending(false)
    }
  }

  const create = async (t: string) => {
    await api("/auth/signup/complete", { body: { ticket: t, name, password } })
    await onCreated(email.trim())
  }

  const sendCode = (e?: FormEvent, isResend = false) => {
    e?.preventDefault()
    const fe: Record<string, string> = {}
    if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(email.trim())) fe.email = "Masukkan alamat email yang valid."
    if (!name.trim()) fe.name = "Nama wajib diisi."
    if (password.length < 8) fe.password = "Kata sandi minimal 8 karakter."
    if (Object.keys(fe).length) {
      setFieldErrors(fe)
      if (fe.email) setEmailOpen(true)
      focusInvalid()
      return
    }
    // Code already verified (only the name or password was refused): create the account straight away.
    if (ticket && !isResend) return run(() => create(ticket))
    return run(async () => {
      try {
        const r = await api<{ otpId: string }>("/auth/signup/request", { body: { email, turnstileToken: ts.token } })
        setOtpId(r.otpId)
        setWait(30)
        setCode("")
        setSub("otp")
        setResent(isResend)
      } finally {
        ts.reset()
      }
    })
  }
  const verify = (e: FormEvent) => {
    e.preventDefault()
    return run(async () => {
      // The code is single use: once verified, a retry (lost answer, network drop) reuses the ticket.
      const t = ticket || (await api<{ ticket: string }>("/auth/signup/verify", { body: { otpId, code } })).ticket
      setTicket(t)
      setResent(false)
      try {
        await create(t)
      } catch (err) {
        // The account may exist although its answer was lost: a signed-in session continues to the application.
        const me = await api<{ user: { id: string } }>("/auth/me").catch(() => null)
        if (me) return onCreated(email.trim())
        throw err
      }
    })
  }

  const quiet = "inline-flex min-h-11 items-center rounded-xs text-sm font-medium text-slate-500 underline-offset-4 hover:text-slate-900 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50 md:min-h-9"
  const backToAkun = () => { setSub("akun"); setCode(""); setResent(false); setError(null); setFieldErrors({}) }
  return (
    <AuthCard
      flow="daftar"
      corner={<SignInLink />}
      footNote="Saldo dan dana COD tetap di akun Mengantar Anda."
      build={{ ...build, step: 3, account: code.length === 6 || pending }}
      title="Akun pemilik"
      progress={<WizardBar current={3} />}
      description={sub === "akun" ? "Untuk masuk ke aplikasi gerai. Kami kirim kode 6 digit ke email ini." : `Kode dikirim ke ${email}. Berlaku 10 menit.`}
    >
      {error ? <FormAlert>{error}</FormAlert> : null}
      {resent && !error && sub === "otp" ? <FormAlert tone="safe">Kode verifikasi baru telah dikirim ke {email}.</FormAlert> : null}
      {/* One form for both sub-states (DEC-250 Sol R1): field(s), the single Turnstile slot right above the action
          (never re-rendered between the two; `Kirim ulang` needs a fresh token), the OTP links, the security status. */}
      <form ref={formRef} className="flex flex-col gap-3.5 sm:gap-3.5" onSubmit={sub === "akun" ? sendCode : verify} noValidate>
        {sub === "akun" ? (
          <>
            {emailOpen ? (
              <TextField key="email" label="Email" name="email" type="email" inputMode="email" autoComplete="email" placeholder="nama@gmail.com" value={email} onChange={(v) => { setEmail(v); setTicket(""); clearErr("email") }} error={fieldErrors.email} required />
            ) : (
              <div data-email-row className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-gx-tile py-1.5 pr-1.5 pl-3.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-xs font-semibold text-slate-500">Email (sama dengan akun Mengantar)</span>
                  <span className="text-sm font-semibold [overflow-wrap:anywhere] text-slate-900">{email}</span>
                </span>
                <button type="button" onClick={() => setEmailOpen(true)} className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-white px-3 text-[13px] font-bold text-primary shadow-[0_1px_2px_rgb(15_23_42/0.08)] hover:bg-brand-tint focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-4 md:min-h-9">
                  Ganti
                </button>
              </div>
            )}
            <TextField label="Nama lengkap" name="name" autoComplete="name" placeholder="Contoh: Budi Santoso" value={name} onChange={(v) => { setName(v); clearErr("name") }} error={fieldErrors.name} required maxLength={80} />
            <TextField label="Kata sandi" name="password" type="password" autoComplete="new-password" placeholder="Buat kata sandi" value={password} onChange={(v) => { setPassword(v); clearErr("password") }} error={fieldErrors.password} hint="Minimal 8 karakter." required />
          </>
        ) : (
          <TextField key="code" label="Kode verifikasi" name="code" inputMode="numeric" autoComplete="one-time-code" placeholder="6 digit" maxLength={6} value={code} onChange={(v) => { setCode(v.replace(/\D/g, "").slice(0, 6)); clearErr("code") }} error={fieldErrors.code} hint="Belum masuk? Periksa folder Spam atau Promosi." required otp />
        )}
        <TurnstileAction slot={turnstileBox} visible={ts.visible}>
          <WizardActions onBack={sub === "otp" ? backToAkun : onBack} disabled={pending}>
          {sub === "akun" ? (
            <Button type="submit" size="lg" disabled={pending || (!ticket && !ts.ready)}>{pending ? "Mengirim…" : ticket ? "Daftarkan Gerai" : "Kirim Kode"}</Button>
          ) : (
            <Button type="submit" size="lg" disabled={pending || code.length !== 6}>{pending ? "Mendaftarkan…" : "Verifikasi & Daftarkan"}</Button>
          )}
          </WizardActions>
        </TurnstileAction>
        {sub === "otp" ? (
          <div className="-mt-1 flex items-center justify-between">
            <button type="button" className={quiet} disabled={pending} onClick={() => { backToAkun(); setEmailOpen(true) }}>Ganti email</button>
            <button type="button" className={`${quiet} tabular-nums`} disabled={pending || !ts.ready || wait > 0} onClick={() => sendCode(undefined, true)}>
              {wait > 0 ? `Kirim ulang (0:${String(wait).padStart(2, "0")})` : "Kirim ulang"}
            </button>
          </div>
        ) : null}
        {/* Always shown, so it says nothing about this email: a registered email is sent no code (anti-enumeration). */}
        {sub === "otp" ? (
          <p className="text-[13px] leading-snug text-slate-500">
            Kode tidak datang? Jika email ini sudah terdaftar, silakan{" "}
            <Link to="/masuk" className="font-medium text-primary underline underline-offset-2">Masuk</Link> atau pakai{" "}
            <Link to="/lupa-sandi" className="font-medium text-primary underline underline-offset-2">Lupa kata sandi</Link>.
          </p>
        ) : null}
        <SecurityStatus ts={ts} />
      </form>
      {/* Only where the check blocks the action: in the code step a reload would throw the sent code away. */}
      {ts.failed && sub === "akun" && !ticket ? <FormAlert tone="warn">Pemeriksaan keamanan tidak dapat dimuat. Muat ulang halaman lalu coba lagi.</FormAlert> : null}
      {ts.failed && sub === "otp" ? <FormAlert tone="warn">Pemeriksaan keamanan gagal, jadi kode belum bisa dikirim ulang. Kode yang sudah Anda terima tetap bisa dipakai.</FormAlert> : null}
    </AuthCard>
  )
}
