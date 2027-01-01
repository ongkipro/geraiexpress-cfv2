import { useState, type FormEvent } from "react"
import { useLocation, useNavigate } from "@tanstack/react-router"
import { AuthCard, FormAlert } from "@shared/components/auth/auth-card"
import { TextField } from "@shared/components/auth/text-field"
import { useFocusInvalid } from "@shared/lib/focus-invalid"
import { safeReturnPath } from "@shared/lib/return-path"
import { SecurityStatus, TurnstileAction, useTurnstile } from "@shared/lib/turnstile"
import { Button } from "@shared/components/ui/button"
import { api, ApiError } from "../../lib/api"

const loadOwnerAuthConfig = () => api<{ turnstileSiteKey: string | null }>("/auth/config")

export function OwnerMasukPage() {
  const navigate = useNavigate()
  // The page that asked for the sign-in: the TOTP step goes back to it.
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

  const { setContainer: turnstileBox, ...ts } = useTurnstile(loadOwnerAuthConfig)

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
    setLocked(false)
    try {
      const r = await api<{ totp: "required" | "enrol" }>("/auth/login", { body: { email: email.trim(), password, turnstileToken: ts.token } })
      await navigate({ to: "/totp", search: { mode: r.totp }, state: { kembali } })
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
    <AuthCard variant="owner" title="Masuk Super Admin" description="Konsol platform GeraiExpress. Setelah kata sandi, Anda memasukkan kode TOTP.">
      <form ref={formRef} className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {error ? <FormAlert tone={locked ? "warn" : "danger"}>{error}</FormAlert> : null}
        <TextField label="Email" name="email" type="email" inputMode="email" autoComplete="username" placeholder="nama@gmail.com" value={email} onChange={(v) => { setEmail(v); clearErr("email") }} error={fieldErrors.email} autoFocus required />
        <TextField label="Kata sandi" name="password" type="password" autoComplete="current-password" placeholder="Masukkan kata sandi" value={password} onChange={(v) => { setPassword(v); clearErr("password") }} error={fieldErrors.password} required />
        {ts.failed ? <FormAlert tone="warn">Pemeriksaan keamanan tidak dapat dimuat. Muat ulang halaman lalu coba lagi.</FormAlert> : null}
        <TurnstileAction slot={turnstileBox} visible={ts.visible}>
          <Button type="submit" size="lg" disabled={pending || !ts.ready}>{pending ? "Memproses…" : "Lanjut"}</Button>
        </TurnstileAction>
        <SecurityStatus ts={ts} />
      </form>
    </AuthCard>
  )
}
