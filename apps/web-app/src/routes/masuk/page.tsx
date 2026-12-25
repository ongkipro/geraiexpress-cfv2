import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { AuthCard, brandHome, FormAlert } from "../../components/auth/auth-card"
import { TextField } from "../../components/auth/text-field"
import { Button, buttonVariants } from "../../components/ui/button"
import { api, ApiError } from "../../lib/api"
import { useFocusInvalid } from "../../lib/focus-invalid"
import { SecurityStatus, TurnstileAction, useTurnstile } from "../../lib/turnstile"

export function MasukPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  // A field's error goes as soon as that field is edited (operators read a red line as "still wrong").
  const clearErr = (k: string) => setFieldErrors((f) => (f[k] ? { ...f, [k]: "" } : f))
  const [formRef, focusInvalid] = useFocusInvalid()
  const [locked, setLocked] = useState(false)

  const { setContainer: turnstileBox, ...ts } = useTurnstile()
  const home = brandHome()

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending || !ts.token) return
    const fe: Record<string, string> = {}
    if (!email.trim()) fe.email = "Email wajib diisi."
    if (!password) fe.password = "Kata sandi wajib diisi."
    if (Object.keys(fe).length) {
      setFieldErrors(fe)
      focusInvalid()
      setError(null)
      return
    }
    setPending(true)
    setError(null)
    setFieldErrors({})
    try {
      await api("/auth/login", { body: { email: email.trim(), password, turnstileToken: ts.token } })
      await navigate({ to: "/" })
    } catch (err) {
      ts.reset()
      const ae = err instanceof ApiError ? err : null
      setLocked(ae?.status === 429)
      setError(ae?.body.message ?? "Terjadi kesalahan. Silakan coba lagi.")
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthCard
      flow="masuk"
      title="Masuk ke Beranda Gerai"
      description="Email Pemilik atau Kasir gerai Anda."
      corner={
        // Benchmark (Mengantar, KiriminAja, Olsera, Shopee): the way to sign up and a way to get help sit under the form.
        // Two label + link lines, left-aligned (one pattern; a phone never wraps a lone link onto its own line).
        <div data-auth-help className="flex flex-col">
          <span>
            Belum punya gerai? <Link to="/daftar">Daftar Sekarang</Link>
          </span>
          {home ? (
            <span>
              Butuh bantuan? <a href={`${home}/hubungi-kami`}>Hubungi kami</a>
            </span>
          ) : null}
        </div>
      }
    >
      <form ref={formRef} className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {error ? <FormAlert tone={locked ? "warn" : "danger"}>{error}</FormAlert> : null}
        <TextField label="Email" name="email" type="email" inputMode="email" autoComplete="email" placeholder="nama@gmail.com" value={email} onChange={(v) => { setEmail(v); clearErr("email") }} error={fieldErrors.email} hint="Kasir: pakai email yang diundang Pemilik gerai." required />
        <TextField label="Kata sandi" name="password" type="password" autoComplete="current-password" placeholder="Masukkan kata sandi" value={password} onChange={(v) => { setPassword(v); clearErr("password") }} error={fieldErrors.password} required />
        <div className="-mt-1 flex justify-end">
          <Link to="/lupa-sandi" className="inline-flex min-h-11 items-center text-sm font-medium text-slate-500 underline-offset-4 hover:text-slate-900 hover:underline md:min-h-9">
            Lupa kata sandi?
          </Link>
        </div>
        {ts.failed ? <FormAlert tone="warn">Pemeriksaan keamanan tidak dapat dimuat. Muat ulang halaman lalu coba lagi.</FormAlert> : null}
        <TurnstileAction slot={turnstileBox} visible={ts.visible}>
          <Button type="submit" size="lg" disabled={pending || !ts.ready}>
            {pending ? "Memproses…" : "Masuk"}
          </Button>
        </TurnstileAction>
        <SecurityStatus ts={ts} />
        <div className="flex flex-col gap-1.5">
          <Link to="/masuk/kode" state={{ loginEmail: email.trim() }} className={buttonVariants({ variant: "outline", size: "lg" })}>
            Masuk dengan Kode Email
          </Link>
          <p className="text-center text-xs text-slate-500">Tanpa kata sandi: kami kirim kode 8 angka ke email Anda.</p>
        </div>
      </form>
    </AuthCard>
  )
}
