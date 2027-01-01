import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useLocation, useNavigate, useRouterState } from "@tanstack/react-router"
import { AuthCard, FormAlert, looksLikeEmail } from "../../../components/auth/auth-card"
import { TextField } from "../../../components/auth/text-field"
import { Button } from "../../../components/ui/button"
import { api, ApiError } from "../../../lib/api"
import { useFocusInvalid } from "../../../lib/focus-invalid"
import { safeReturnPath } from "../../../lib/return-path"
import { SecurityStatus, TurnstileAction, useTurnstile } from "../../../lib/turnstile"

// The email shows `1234 5678`: a pasted space is dropped, so the field itself has no `maxLength` that would cut it.
const DIGITS = 8
const CODE_MS = 10 * 60_000
const RESEND_MS = 30_000

/**
 * The code request this tab waits on. A phone may drop the tab while its owner reads the mail; without this the code that
 * just arrived would be useless. `codeId` opens nothing without the code. This tab only; gone after 10 minutes, after
 * `Ganti email` and after sign-in.
 */
const WAITING_KEY = "gx-masuk-kode"
type Waiting = { codeId: string; email: string; sentAt: number }
function readWaiting(): Waiting | null {
  try {
    const w = JSON.parse(sessionStorage.getItem(WAITING_KEY) ?? "null") as Waiting | null
    return w && Date.now() < w.sentAt + CODE_MS ? w : null
  } catch {
    return null
  }
}
function keepWaiting(w: Waiting | null) {
  try {
    if (w) sessionStorage.setItem(WAITING_KEY, JSON.stringify(w))
    else sessionStorage.removeItem(WAITING_KEY)
  } catch {
    // Without storage a reload starts over.
  }
}

/**
 * `/masuk/kode` (spec 05 §2): sign-in with an 8-digit code sent by email, for Pemilik and Kasir. Two inline steps on one
 * card. The page never says whether the address has an account.
 */
export function MasukKodePage() {
  const navigate = useNavigate()
  // The page that asked for the sign-in. Loaded anew, so nothing read in the ended session stays in memory.
  const kembali = useLocation({ select: (l) => safeReturnPath(l.state.kembali, window.location.origin) })
  // Typed on `/masuk` or `/lupa-sandi`: it travels in the history entry, never in the URL.
  const typed = useRouterState({ select: (s) => s.location.state.loginEmail })
  const { setContainer: turnstileBox, ...ts } = useTurnstile()
  // Another address typed on the page before wins over the one a code is waiting for.
  const [waiting] = useState(() => {
    const w = readWaiting()
    return w && (!typed || typed === w.email) ? w : null
  })
  const [email, setEmail] = useState(waiting?.email ?? typed ?? "")
  const [codeId, setCodeId] = useState<string | null>(waiting?.codeId ?? null)
  const [code, setCode] = useState("")
  const [pending, setPending] = useState(false)
  const [resent, setResent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formRef, focusInvalid] = useFocusInvalid()
  // `Kirim ulang` waits 30 s after each code, as in `/daftar`.
  const [wait, setWait] = useState(() => (waiting ? Math.max(0, Math.ceil((waiting.sentAt + RESEND_MS - Date.now()) / 1000)) : 0))
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  // A step change replaces the field and the button that had the focus, and `Kirim ulang` is disabled once it worked:
  // the focus goes to the field, not to the page.
  const shown = useRef(codeId)
  useEffect(() => {
    if (shown.current === codeId) return
    shown.current = codeId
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
        keepWaiting({ codeId: r.codeId, email: email.trim(), sentAt: Date.now() })
        setCodeId(r.codeId)
        setCode("")
        setWait(RESEND_MS / 1000)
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
      keepWaiting(null)
      if (kembali) window.location.assign(kembali)
      else await navigate({ to: "/" })
    })
  }

  const quiet = "inline-flex min-h-11 items-center text-sm font-medium text-slate-500 underline-offset-4 hover:text-slate-900 hover:underline disabled:opacity-50 md:min-h-9"
  return (
    <AuthCard
      flow="masuk"
      framedSheet
      open={codeId === null ? (looksLikeEmail(email) ? 1 : 0) : code.length !== DIGITS ? 1 : pending ? 3 : 2}
      refused={Boolean(error)}
      title="Masuk dengan Kode Email"
      description={codeId === null ? "Tanpa kata sandi: kami kirim kode 8 angka ke email Anda." : <span className="[overflow-wrap:anywhere]">Masukkan kode untuk {email.trim()}. Berlaku 10 menit.</span>}
      corner={<Link to="/masuk" state={{ kembali }}>Masuk dengan kata sandi</Link>}
    >
      <form ref={formRef} className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {error ? <FormAlert tone={locked ? "warn" : "danger"}>{error}</FormAlert> : null}
        {codeId === null ? (
          <TextField key="email" label="Email" name="email" type="email" inputMode="email" autoComplete="email" placeholder="nama@gmail.com" value={email} onChange={(v) => { setEmail(v); setFieldErrors({}) }} error={fieldErrors.email} hint="Kasir: pakai email yang diundang Pemilik gerai." autoFocus required />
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
            <button type="button" className={quiet} disabled={pending} onClick={() => { clear(); keepWaiting(null); setCodeId(null); setCode("") }}>Ganti email</button>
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
