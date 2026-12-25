import { useState, type FormEvent } from "react"
import { Link } from "@tanstack/react-router"
import { AuthCard, FormAlert } from "../../components/auth/auth-card"
import { TextField } from "../../components/auth/text-field"
import { cn } from "cn"
import { Button, buttonVariants } from "../../components/ui/button"
import { api, ApiError } from "../../lib/api"
import { useFocusInvalid } from "../../lib/focus-invalid"
import { useLinkToken } from "../../lib/link-token"

/** A link that looks like the card's submit button. */
const PRIMARY_LINK = cn(buttonVariants({ size: "lg" }), "bg-gx-action hover:bg-gx-action-hover active:bg-gx-action-active")

export function AturSandiPage() {
  const { token, opened } = useLinkToken()
  return <AturSandi key={opened} token={token} />
}

function AturSandi({ token }: { token: string }) {
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(token ? null : "Buka lagi tautan dari email Anda. Demi keamanan, tautan tidak disimpan di halaman ini.")
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const clearErr = (k: string) => setFieldErrors((f) => (f[k] ? { ...f, [k]: "" } : f))
  const [formRef, focusInvalid] = useFocusInvalid()
  // Used, expired or gone after a reload: the form can never succeed with this link, so only a new one is offered.
  const [dead, setDead] = useState(!token)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    const fe: Record<string, string> = {}
    if (password.length < 8) fe.password = "Kata sandi minimal 8 karakter."
    else if (password !== confirm) fe.confirm = "Kedua kata sandi tidak sama."
    setError(null)
    setFieldErrors(fe)
    if (Object.keys(fe).length) return focusInvalid()
    setPending(true)
    try {
      await api("/auth/password/reset", { body: { token, password } })
      setDone(true)
    } catch (err) {
      const ae = err instanceof ApiError ? err : null
      const refused = ae?.body.field_errors ?? {}
      setDead(ae?.body.code === "RESET_INVALID")
      setFieldErrors(refused)
      // A refused password is explained under its field; anything else above the form.
      if (refused.password) focusInvalid()
      else setError(ae?.body.message ?? "Terjadi kesalahan. Silakan coba lagi.")
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthCard title="Atur Ulang Kata Sandi" description="Buat kata sandi baru untuk akun Anda.">
      {done ? (
        <div className="flex flex-col gap-5">
          <FormAlert tone="safe">Kata sandi sudah diganti. Semua perangkat sudah dikeluarkan dari akun. Silakan masuk dengan kata sandi baru.</FormAlert>
          <Link to="/masuk" className={PRIMARY_LINK}>Masuk</Link>
        </div>
      ) : dead ? (
        <div className="flex flex-col gap-5">
          <FormAlert>{error}</FormAlert>
          <Link to="/lupa-sandi" className={PRIMARY_LINK}>Minta Tautan Baru</Link>
        </div>
      ) : (
        <form ref={formRef} className="flex flex-col gap-5" onSubmit={submit} noValidate>
          {error ? <FormAlert>{error}</FormAlert> : null}
          <TextField label="Kata sandi baru" name="password" type="password" autoComplete="new-password" placeholder="Masukkan kata sandi baru" value={password} onChange={(v) => { setPassword(v); clearErr("password") }} error={fieldErrors.password} hint="Minimal 8 karakter." required />
          <TextField label="Ulangi kata sandi baru" name="confirm" type="password" autoComplete="new-password" placeholder="Ketik ulang kata sandi baru" value={confirm} onChange={(v) => { setConfirm(v); clearErr("confirm") }} error={fieldErrors.confirm} required />
          <Button type="submit" size="lg" disabled={pending}>{pending ? "Menyimpan…" : "Simpan"}</Button>
          <p className="text-center text-xs text-slate-500">
            Tautan kedaluwarsa?{" "}
            <Link to="/lupa-sandi" className="inline-flex min-h-11 items-center font-medium text-gx-action underline-offset-4 hover:underline md:min-h-9">Minta tautan baru</Link>
          </p>
        </form>
      )}
    </AuthCard>
  )
}
