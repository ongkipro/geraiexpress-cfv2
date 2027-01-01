import { useState, type FormEvent } from "react"
import { Link, useLocation, useNavigate } from "@tanstack/react-router"
import { AuthCard, brandHome, FormAlert, looksLikeEmail } from "../../components/auth/auth-card"
import { TextField } from "../../components/auth/text-field"
import { Button, buttonVariants } from "../../components/ui/button"
import { api, ApiError } from "../../lib/api"
import { useFocusInvalid } from "../../lib/focus-invalid"
import { safeReturnPath } from "../../lib/return-path"
import { SecurityStatus, TurnstileAction, useTurnstile } from "../../lib/turnstile"

export function MasukPage() {
  const navigate = useNavigate()
  // The page that asked for the sign-in. Loaded anew, so nothing read in the ended session stays in memory.
  const kembali = useLocation({ select: (l) => safeReturnPath(l.state.kembali, window.location.origin) })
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
      if (kembali) window.location.assign(kembali)
      else await navigate({ to: "/" })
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
      framedSheet
      open={pending ? 3 : !looksLikeEmail(email) ? 0 : password ? 2 : 1}
      refused={Boolean(error)}
      title="Masuk ke Beranda Gerai"
      corner={
        // Benchmark (Mengantar, KiriminAja, Olsera, Shopee): the way to sign up and a way to get help sit under the form.
        // Single balanced row in the footer band on ≥ 640 px; stacked with 44 px targets on phones.
        <div data-auth-help className="flex flex-col max-sm:gap-0 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-6">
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
        <TextField label="Email" name="email" type="email" inputMode="email" autoComplete="email" placeholder="nama@gmail.com" value={email} onChange={(v) => { setEmail(v); clearErr("email") }} error={fieldErrors.email} hint="Kasir: pakai email yang diundang Pemilik gerai." autoFocus required />
        <TextField label="Kata sandi" name="password" type="password" autoComplete="current-password" placeholder="Masukkan kata sandi" value={password} onChange={(v) => { setPassword(v); clearErr("password") }} error={fieldErrors.password} aside={<Link to="/lupa-sandi">Lupa kata sandi?</Link>} required />
        {ts.failed ? <FormAlert tone="warn">Pemeriksaan keamanan tidak dapat dimuat. Muat ulang halaman lalu coba lagi.</FormAlert> : null}
        <TurnstileAction slot={turnstileBox} visible={ts.visible}>
          <Button type="submit" size="lg" disabled={pending || !ts.ready}>
            {pending ? "Memproses…" : "Masuk"}
          </Button>
        </TurnstileAction>
        <SecurityStatus ts={ts} />
        <div aria-hidden className="flex items-center gap-3 text-xs text-slate-500 before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200">atau</div>
        <Link to="/masuk/kode" state={{ loginEmail: email.trim(), kembali }} className={`${buttonVariants({ variant: "outline", size: "lg" })} max-sm:rounded-xl md:h-10`}>
          Masuk dengan Kode Email
        </Link>
      </form>
    </AuthCard>
  )
}
