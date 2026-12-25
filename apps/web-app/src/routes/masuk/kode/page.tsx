import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import { AuthCard, FormAlert } from "../../../components/auth/auth-card"
import { TextField } from "../../../components/auth/text-field"
import { Button } from "../../../components/ui/button"
import { api, ApiError } from "../../../lib/api"
import { useFocusInvalid } from "../../../lib/focus-invalid"
import { SecurityStatus, TurnstileAction, useTurnstile } from "../../../lib/turnstile"

// The email shows `1234 5678`: a pasted space is dropped, so the field itself has no `maxLength` that would cut it.
const DIGITS = 8

/**
 * `/masuk/kode` (spec 05 §2): sign-in with an 8-digit code sent by email, for Pemilik and Kasir. Two inline steps on one
 * card. The page never says whether the address has an account; `codeId` lives in memory only, so a reload starts over.
 */
export function MasukKodePage() {
  const navigate = useNavigate()
  // Typed on `/masuk` or `/lupa-sandi`: it travels in the history entry, never in the URL.
  const typed = useRouterState({ select: (s) => s.location.state.loginEmail })
  const { setContainer: turnstileBox, ...ts } = useTurnstile()
  const [email, setEmail] = useState(typed ?? "")
  const [codeId, setCodeId] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [pending, setPending] = useState(false)
  const [resent, setResent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formRef, focusInvalid] = useFocusInvalid()
  // `Kirim ulang` waits 30 s after each code, as in `/daftar`.
  const [wait, setWait] = useState(0)
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  // A step change replaces the field and the button that had the focus: it goes to the new field, not to the page.
  const shown = useRef(codeId === null)
  useEffect(() => {
    if (shown.current === (codeId === null)) return
    shown.current = codeId === null
    formRef.current?.querySelector("input")?.focus()
  }, [codeId, formRef])

  const clear = () => {
    setError(null)
    setLocked(false)
    setResent(false)
    setFieldErrors({})
  }

  async function run(fn: () => Promise<void>) {
    if (pending) return
    setPending(true)
    clear()
    try {
      await fn()
    } catch (err) {
      const ae = err instanceof ApiError ? err : null
      setLocked(ae?.status === 429)
      setError(ae?.body.message ?? "Terjadi kesalahan. Silakan coba lagi.")
      setFieldErrors(ae?.body.field_errors ?? {})
      focusInvalid()
    } finally {
      setPending(false)
    }
  }

  const sendCode = (isResend: boolean) => {
    if (!email.trim()) {
      clear()
      setFieldErrors({ email: "Email wajib diisi." })
      focusInvalid()
      return
    }
    return run(async () => {
      try {
        const r = await api<{ codeId: string }>("/auth/login/code/request", { body: { email: email.trim(), turnstileToken: ts.token } })
        setCodeId(r.codeId)
        setCode("")
        setWait(30)
        setResent(isResend)
      } finally {
        // Each token works once: the next send needs a fresh one.
        ts.reset()
      }
    })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (codeId === null) return ts.ready ? sendCode(false) : undefined
    if (code.length !== DIGITS) return undefined
    return run(async () => {
      await api("/auth/login/code/verify", { body: { codeId, code } })
      await navigate({ to: "/" })
    })
  }

  const quiet = "inline-flex min-h-11 items-center text-sm font-medium text-slate-500 underline-offset-4 hover:text-slate-900 hover:underline disabled:opacity-50 md:min-h-9"
  return (
    <AuthCard
      flow="masuk"
      title="Masuk dengan Kode Email"
      description={codeId === null ? "Tanpa kata sandi: kami kirim kode 8 angka ke email Anda." : <span className="[overflow-wrap:anywhere]">Masukkan kode untuk {email.trim()}. Berlaku 10 menit.</span>}
      corner={<Link to="/masuk">Masuk dengan kata sandi</Link>}
    >
      <form ref={formRef} className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {error ? <FormAlert tone={locked ? "warn" : "danger"}>{error}</FormAlert> : null}
        {codeId === null ? (
          <TextField key="email" label="Email" name="email" type="email" inputMode="email" autoComplete="email" placeholder="nama@gmail.com" value={email} onChange={(v) => { setEmail(v); setFieldErrors({}) }} error={fieldErrors.email} hint="Kasir: pakai email yang diundang Pemilik gerai." required />
        ) : (
          <>
            {error ? null : <FormAlert tone="safe">{resent ? "Jika email ini terdaftar, kode baru sudah kami kirim. Kode sebelumnya tidak berlaku lagi." : "Jika email ini terdaftar, kode masuk sudah kami kirim. Periksa kotak masuk dan folder spam."}</FormAlert>}
            <TextField
              key="code"
              label="Kode masuk"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="8 angka"
              value={code}
              onChange={(v) => {
                setCode(v.replace(/\D/g, "").slice(0, DIGITS))
                setFieldErrors({})
                // A refused code is about the digits being edited; a lock stays on screen.
                if (!locked) setError(null)
              }}
              error={fieldErrors.code}
              required
              otp
              otpLength={DIGITS}
            />
          </>
        )}
        <TurnstileAction slot={turnstileBox} visible={ts.visible}>
          {codeId === null ? (
            <Button type="submit" size="lg" disabled={pending || !ts.ready}>{pending ? "Mengirim…" : "Kirim Kode"}</Button>
          ) : (
            <Button type="submit" size="lg" disabled={pending || code.length !== DIGITS}>{pending ? "Memproses…" : "Masuk"}</Button>
          )}
        </TurnstileAction>
        {codeId !== null ? (
          <div className="-mt-1 flex items-center justify-between">
            <button type="button" className={quiet} disabled={pending} onClick={() => { clear(); setCodeId(null); setCode("") }}>Ganti email</button>
            <button type="button" className={`${quiet} tabular-nums`} disabled={pending || !ts.ready || wait > 0} onClick={() => sendCode(true)}>
              {wait > 0 ? `Kirim ulang (0:${String(wait).padStart(2, "0")})` : "Kirim ulang"}
            </button>
          </div>
        ) : null}
        <SecurityStatus ts={ts} />
      </form>
      {ts.failed ? (
        <FormAlert tone="warn">
          {codeId === null ? "Pemeriksaan keamanan tidak dapat dimuat. Muat ulang halaman lalu coba lagi." : "Pemeriksaan keamanan gagal, jadi kode belum bisa dikirim ulang. Kode yang sudah Anda terima tetap bisa dipakai."}
        </FormAlert>
      ) : null}
    </AuthCard>
  )
}
