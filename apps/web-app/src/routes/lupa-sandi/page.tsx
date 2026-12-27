import { useState, type FormEvent } from "react"
import { Link } from "@tanstack/react-router"
import { AuthCard, brandHome, FormAlert, looksLikeEmail } from "../../components/auth/auth-card"
import { TextField } from "../../components/auth/text-field"
import { Button } from "../../components/ui/button"
import { api, ApiError } from "../../lib/api"
import { useFocusInvalid } from "../../lib/focus-invalid"
import { SecurityStatus, TurnstileAction, useTurnstile } from "../../lib/turnstile"

export function LupaSandiPage() {
  const [email, setEmail] = useState("")
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState("")
  const [formRef, focusInvalid] = useFocusInvalid()
  const [locked, setLocked] = useState(false)
  // The owner cannot change a blocked email without signing in: only the support contact can help (IAM-09).
  const [blocked, setBlocked] = useState(false)
  const home = brandHome()

  const { setContainer: turnstileBox, ...ts } = useTurnstile()

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending || !ts.token) return
    if (!email.trim()) {
      setEmailError("Alamat email wajib diisi.")
      setError(null)
      focusInvalid()
      return
    }
    setPending(true)
    setError(null)
    setLocked(false)
    setBlocked(false)
    try {
      await api("/auth/password/forgot", { body: { email: email.trim(), turnstileToken: ts.token } })
      setSent(true)
      // The token is spent: another send needs a fresh one.
      ts.reset()
    } catch (err) {
      ts.reset()
      const ae = err instanceof ApiError ? err : null
      setLocked(ae?.status === 429)
      setBlocked(ae?.body.code === "EMAIL_SUPPRESSED")
      setError(ae?.body.message ?? "Terjadi kesalahan. Silakan coba lagi.")
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthCard open={looksLikeEmail(email) ? 1 : 0} title="Atur Ulang Kata Sandi" description="Kami kirim tautan untuk membuat kata sandi baru." corner={
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-6">
          <span>
            Tidak perlu ganti kata sandi? <Link to="/masuk/kode" state={{ loginEmail: email.trim() }}>Masuk dengan Kode Email</Link>
          </span>
          <span>
            <Link to="/masuk">Kembali ke Masuk</Link>
          </span>
        </div>
      }>
      {sent ? (
        <div className="flex flex-col gap-4">
          <FormAlert tone="safe">Jika email terdaftar, tautan atur ulang sudah dikirim ke {email.trim()}. Periksa kotak masuk dan folder spam. Tautan berlaku 30 menit.</FormAlert>
          <Button type="button" variant="outline" size="lg" onClick={() => setSent(false)}>Kirim Ulang atau Ganti Email</Button>
        </div>
      ) : (
        <form ref={formRef} className="flex flex-col gap-4" onSubmit={submit} noValidate>
          {error ? <FormAlert tone={locked ? "warn" : "danger"}>{error}</FormAlert> : null}
          {blocked && home ? <p className="text-base md:text-sm">Butuh bantuan? <a href={`${home}/hubungi-kami`} className="inline-flex min-h-11 items-center font-medium text-gx-action underline-offset-4 hover:underline md:min-h-9">Hubungi kami</a></p> : null}
          <TextField label="Email" name="email" type="email" inputMode="email" autoComplete="email" placeholder="nama@gmail.com" value={email} onChange={(v) => { setEmail(v); setEmailError("") }} error={emailError} autoFocus required />
          {ts.failed ? <FormAlert tone="warn">Pemeriksaan keamanan tidak dapat dimuat. Muat ulang halaman lalu coba lagi.</FormAlert> : null}
          <TurnstileAction slot={turnstileBox} visible={ts.visible}>
            <Button type="submit" size="lg" disabled={pending || !ts.ready}>{pending ? "Mengirim…" : "Kirim Tautan"}</Button>
          </TurnstileAction>
          <SecurityStatus ts={ts} />
        </form>
      )}
    </AuthCard>
  )
}
