import { useEffect, useState, type FormEvent } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { AuthCard, FormAlert } from "../../components/auth/auth-card"
import { TextField } from "../../components/auth/text-field"
import { Button } from "../../components/ui/button"
import { Skeleton } from "../../components/ui/skeleton"
import { api, ApiError } from "../../lib/api"
import { useFocusInvalid } from "../../lib/focus-invalid"
import { useLinkToken } from "../../lib/link-token"

interface Invitation {
  outletName: string
  inviterName: string
  email: string
  role: "cashier" | "gerai_admin"
  accountExists: boolean
}

export function UndanganPage() {
  const { token, opened } = useLinkToken()
  return <Undangan key={opened} token={token} />
}

function Undangan({ token }: { token: string }) {
  const navigate = useNavigate()
  const [inv, setInv] = useState<Invitation | null>(null)
  const [loadError, setLoadError] = useState<string | null>(token ? null : "Buka lagi tautan undangan dari email Anda. Demi keamanan, tautan tidak disimpan di halaman ini.")
  const [name, setName] = useState("")
  const [password, setPassword] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [formRef, focusInvalid] = useFocusInvalid()
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!token) return
    let alive = true
    api<Invitation>("/auth/invitations/inspect", { body: { token } })
      .then((v) => alive && setInv(v))
      .catch((err) => alive && setLoadError(err instanceof ApiError ? err.body.message : "Undangan tidak dapat dibuka."))
    return () => {
      alive = false
    }
  }, [token])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    setFieldErrors({})
    try {
      await api("/auth/invitations/accept", { body: { token, name, password } })
      await navigate({ to: "/" })
    } catch (err) {
      const ae = err instanceof ApiError ? err : null
      setError(ae?.body.message ?? "Terjadi kesalahan. Silakan coba lagi.")
      setFieldErrors(ae?.body.field_errors ?? {})
      if (Object.keys(ae?.body.field_errors ?? {}).length) focusInvalid()
    } finally {
      setPending(false)
    }
  }

  if (loadError) {
    return (
      <AuthCard title="Gabung sebagai Kasir" corner={<Link to="/masuk">Sudah punya akun? Masuk</Link>}>
        <FormAlert>{loadError}</FormAlert>
      </AuthCard>
    )
  }
  if (!inv) {
    return (
      <AuthCard title="Gabung sebagai Kasir">
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Memuat undangan">
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      </AuthCard>
    )
  }
  return (
    <AuthCard
      title="Gabung sebagai Kasir"
      description={<>{inv.inviterName} mengundang Anda ke <strong className="font-semibold text-slate-950">{inv.outletName}</strong>.</>}
      // With an account this very form signs in and accepts; `/masuk` would leave the invitation behind.
      corner={inv.accountExists ? undefined : <Link to="/masuk">Sudah punya akun? Masuk</Link>}
    >
      <form ref={formRef} className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <div className="flex flex-col gap-0.5 rounded-xl border border-slate-200/80 bg-gx-tile px-3.5 py-2.5">
          <span className="text-xs font-semibold text-slate-500">Email undangan</span>
          <span className="text-sm font-semibold [overflow-wrap:anywhere] text-slate-900">{inv.email}</span>
        </div>
        {inv.accountExists ? null : <TextField label="Nama lengkap" name="name" autoComplete="name" placeholder="Contoh: Siti Aminah" value={name} onChange={setName} error={fieldErrors.name} required maxLength={80} />}
        <TextField
          label={inv.accountExists ? "Kata sandi akun Anda" : "Buat kata sandi"}
          name="password"
          type="password"
          autoComplete={inv.accountExists ? "current-password" : "new-password"}
          placeholder={inv.accountExists ? "Masukkan kata sandi" : "Buat kata sandi"}
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
          hint={inv.accountExists ? "Email ini sudah punya akun; masukkan kata sandinya." : "Minimal 8 karakter."}
          required
        />
        {inv.accountExists ? (
          <Link to="/lupa-sandi" className="-mt-1 inline-flex min-h-11 items-center rounded-xs text-sm font-medium text-primary underline-offset-4 hover:text-brand-deep hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9">Lupa kata sandi?</Link>
        ) : null}
        <Button type="submit" size="lg" disabled={pending}>{pending ? "Memproses…" : inv.accountExists ? "Gabung" : "Buat Akun"}</Button>
      </form>
    </AuthCard>
  )
}
