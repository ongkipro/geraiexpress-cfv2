import { useCallback, useEffect, useState, type FormEvent } from "react"
import { useRouter } from "@tanstack/react-router"
import { Button } from "../../components/ui/button"
import { LockKeyholeIcon, MailIcon, MonitorSmartphoneIcon, TypeIcon, UserRoundIcon } from "lucide-react"
import { SectionCard } from "../../components/admin/page"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../components/ui/alert-dialog"
import { Field, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group"
import { FormAlert } from "../../components/auth/auth-card"
import { TextField } from "../../components/auth/text-field"
import { api, ApiError } from "../../lib/api"
import { sanitizeDigits, sanitizePhone } from "../../lib/input"
import { ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { applyTextSize, storedTextSize, TEXT_SIZE_EVENT, TEXT_SIZES, type TextSize } from "../../shell/workspace"

// `Akun Saya` (visual 07 `/akun`, DEC-229, spec 05 §2): profile → password → email change (OTP to the new
// address) → active sessions → text size. Each card has its own action; nothing is shared with the gerai.
interface Session { id: string; device: string; createdAt: number; lastSeenAt: number; current: boolean }
interface Account { profile: { name: string; email: string; phone: string | null }; sessions: Session[] }
type Msg = { tone: "safe" | "danger"; text: string } | null
const when = (ms: number) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms) + " WIB"
const errOf = (e: unknown, fallback: string) => (e instanceof ApiError ? { msg: e.body.message, fields: e.body.field_errors ?? {} } : { msg: fallback, fields: {} as Record<string, string> })

export function AkunPage() {
  const router = useRouter()
  const [a, setA] = useState<Account | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    api<Account>("/account")
      .then((d) => {
        setError(null)
        setA(d)
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : "Akun tidak dapat dimuat."))
  }, [])
  useEffect(load, [load])
  const refreshAll = useCallback(() => {
    load()
    void router.invalidate()
  }, [load, router])
  if (error) return <div><PageTitle title="Akun Saya" /><ErrorState message={error} onRetry={load} /></div>
  if (!a) return <div><PageTitle title="Akun Saya" /><LoadingState label="Memuat akun" /></div>
  return (
    <div className="flex w-full max-w-4xl flex-col gap-4 md:gap-5">
      <PageTitle title="Akun Saya" />
      <ProfileCard p={a.profile} onSaved={refreshAll} />
      <PasswordCard onChanged={load} />
      <EmailCard current={a.profile.email} onChanged={refreshAll} />
      <SessionsCard sessions={a.sessions} onChanged={load} />
      <TextSizeCard />
    </div>
  )
}

function ProfileCard({ p, onSaved }: { p: Account["profile"]; onSaved: () => void }) {
  const [name, setName] = useState(p.name)
  const [phone, setPhone] = useState(p.phone ?? "")
  const [fields, setFields] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<Msg>(null)
  const [pending, setPending] = useState(false)
  const dirty = name !== p.name || phone !== (p.phone ?? "")
  async function save(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setFields({})
    try {
      await api("/account/profile", { body: { name, phone } })
      setMsg({ tone: "safe", text: "Profil tersimpan." })
      onSaved()
    } catch (err) {
      const x = errOf(err, "Gagal menyimpan.")
      setFields(x.fields)
      setMsg({ tone: "danger", text: x.msg })
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard icon={UserRoundIcon} title="Profil">
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={fields.name ? true : undefined}><FieldLabel htmlFor="ak-name">Nama</FieldLabel><Input id="ak-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />{fields.name ? <FieldError>{fields.name}</FieldError> : null}</Field>
          <Field data-invalid={fields.phone ? true : undefined}><FieldLabel htmlFor="ak-phone">No HP</FieldLabel><Input id="ak-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={phone} onChange={(e) => setPhone(sanitizePhone(e.target.value))} />{fields.phone ? <FieldError>{fields.phone}</FieldError> : null}</Field>
        </div>
        {msg ? <FormAlert tone={msg.tone}>{msg.text}</FormAlert> : null}
        <div className="flex justify-end"><Button type="submit" disabled={!dirty || pending}>{pending ? "Menyimpan…" : "Simpan"}</Button></div>
      </form>
    </SectionCard>
  )
}

function PasswordCard({ onChanged }: { onChanged: () => void }) {
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [fields, setFields] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<Msg>(null)
  const [pending, setPending] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setFields({})
    try {
      await api("/account/password", { body: { current, next } })
      setCurrent("")
      setNext("")
      setMsg({ tone: "safe", text: "Kata sandi diganti. Perangkat lain sudah dikeluarkan." })
      onChanged()
    } catch (err) {
      const x = errOf(err, "Gagal mengganti kata sandi.")
      setFields(x.fields)
      setMsg({ tone: "danger", text: x.msg })
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard icon={LockKeyholeIcon} title="Ganti Kata Sandi" description="Perangkat lain akan dikeluarkan setelah kata sandi diganti.">
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <TextField label="Kata sandi saat ini" name="current-password" type="password" autoComplete="current-password" value={current} onChange={setCurrent} error={fields.current} />
            <TextField label="Kata sandi baru" name="new-password" type="password" autoComplete="new-password" value={next} onChange={setNext} error={fields.next} hint="Minimal 8 karakter." />
          </div>
          {msg ? <FormAlert tone={msg.tone}>{msg.text}</FormAlert> : null}
          <div className="flex justify-end"><Button type="submit" disabled={!current || !next || pending}>{pending ? "Menyimpan…" : "Ganti Kata Sandi"}</Button></div>
        </form>
    </SectionCard>
  )
}

function EmailCard({ current, onChanged }: { current: string; onChanged: () => void }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [otpId, setOtpId] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [fields, setFields] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<Msg>(null)
  const [pending, setPending] = useState(false)
  async function request(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setFields({})
    setMsg(null)
    try {
      const r = await api<{ otpId: string }>("/account/email/request", { body: { email, password } })
      setOtpId(r.otpId)
      setPassword("")
      setMsg({ tone: "safe", text: `Kode 6 angka dikirim ke ${email}. Berlaku 10 menit.` })
    } catch (err) {
      const x = errOf(err, "Gagal mengirim kode.")
      setFields(x.fields)
      setMsg({ tone: "danger", text: x.msg })
    } finally {
      setPending(false)
    }
  }
  async function confirm(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setFields({})
    try {
      await api("/account/email/confirm", { body: { otpId, code } })
      setOtpId(null)
      setCode("")
      setEmail("")
      setMsg({ tone: "safe", text: "Email akun sudah diganti. Perangkat lain sudah dikeluarkan." })
      onChanged()
    } catch (err) {
      const x = errOf(err, "Kode tidak cocok.")
      setFields(x.fields)
      setMsg({ tone: "danger", text: x.msg })
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard icon={MailIcon} title="Ganti Email" description={<>Email sekarang: <span className="font-medium text-slate-700">{current}</span>. Kode verifikasi dikirim ke email baru.</>}>
        {otpId ? (
          <form onSubmit={confirm} className="flex flex-col gap-4" noValidate>
            <div className="max-w-xs">
              <TextField
                label="Kode dari email baru"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6 digit"
                maxLength={6}
                value={code}
                onChange={(v) => setCode(sanitizeDigits(v, 6))}
                error={fields.code}
                otp
              />
            </div>
            {msg ? <FormAlert tone={msg.tone}>{msg.text}</FormAlert> : null}
            <div className="flex justify-end gap-2"><Button variant="ghost" type="button" disabled={pending} onClick={() => { setOtpId(null); setCode(""); setFields({}); setMsg(null) }}>Batal</Button><Button type="submit" disabled={code.length !== 6 || pending}>{pending ? "Memeriksa…" : "Konfirmasi"}</Button></div>
          </form>
        ) : (
          <form onSubmit={request} className="flex flex-col gap-4" noValidate>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <Field data-invalid={fields.email ? true : undefined}><FieldLabel htmlFor="em-new">Email baru</FieldLabel><Input id="em-new" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />{fields.email ? <FieldError>{fields.email}</FieldError> : null}</Field>
              <TextField label="Kata sandi saat ini" name="email-current-password" type="password" autoComplete="current-password" value={password} onChange={setPassword} error={fields.password} />
            </div>
            {msg ? <FormAlert tone={msg.tone}>{msg.text}</FormAlert> : null}
            <div className="flex justify-end"><Button type="submit" disabled={!email || !password || pending}>{pending ? "Mengirim…" : "Kirim Kode"}</Button></div>
          </form>
        )}
    </SectionCard>
  )
}

function SessionsCard({ sessions, onChanged }: { sessions: Session[]; onChanged: () => void }) {
  const [msg, setMsg] = useState<Msg>(null)
  const [pending, setPending] = useState(false)
  const [confirmTarget, setConfirmTarget] = useState<{ kind: "one"; session: Session } | { kind: "all" } | null>(null)
  const [confirmErr, setConfirmErr] = useState<string | null>(null)
  async function revoke(body: { id?: string; all?: boolean }) {
    if (pending) return
    setPending(true)
    setConfirmErr(null)
    try {
      await api("/account/sessions/revoke", { body })
      setMsg({ tone: "safe", text: body.all ? "Semua perangkat lain sudah dikeluarkan." : "Perangkat sudah dikeluarkan." })
      setConfirmTarget(null)
      onChanged()
    } catch (err) {
      setConfirmErr(errOf(err, "Gagal mengeluarkan perangkat.").msg)
    } finally {
      setPending(false)
    }
  }
  const others = sessions.filter((s) => !s.current)
  return (
    <SectionCard
      icon={MonitorSmartphoneIcon} title="Perangkat yang masuk"
      description={<span className="tabular-nums">{sessions.length} perangkat</span>}
      action={others.length ? <Button variant="outline" size="sm" disabled={pending} onClick={() => { setConfirmErr(null); setConfirmTarget({ kind: "all" }) }}>Keluarkan Semua Perangkat Lain</Button> : null}
      flush
    >
      <ul className="divide-y divide-slate-100">
        {[...sessions.filter((s) => s.current), ...others].map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-4 py-3 md:px-5">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600"><MonitorSmartphoneIcon className="size-4" /></span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex flex-wrap items-center gap-2 text-sm font-medium">{s.device}{s.current ? <span className="rounded-full bg-safe-bg px-2 py-0.5 text-xs font-medium text-safe">Perangkat ini</span> : null}</span>
              <span className="text-xs text-muted-foreground">Terakhir aktif {when(s.lastSeenAt)}</span>
            </span>
            {s.current ? null : <Button variant="outline" size="sm" disabled={pending} onClick={() => { setConfirmErr(null); setConfirmTarget({ kind: "one", session: s }) }}>Keluarkan</Button>}
          </li>
        ))}
      </ul>
      {msg ? <div className="border-t border-slate-100 px-4 py-3 md:px-5"><FormAlert tone={msg.tone}>{msg.text}</FormAlert></div> : null}
      <AlertDialog open={!!confirmTarget} onOpenChange={(o) => !o && !pending && setConfirmTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmTarget?.kind === "all" ? "Keluarkan semua perangkat lain?" : `Keluarkan ${confirmTarget?.session.device ?? "perangkat ini"}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmTarget?.kind === "all"
                ? `${others.length} perangkat lain harus masuk ulang memakai email dan kata sandi.`
                : "Perangkat ini langsung keluar dan harus masuk ulang memakai email dan kata sandi."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirmErr ? <FormAlert>{confirmErr}</FormAlert> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Batal</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={() => {
                if (!confirmTarget) return
                void revoke(confirmTarget.kind === "all" ? { all: true } : { id: confirmTarget.session.id })
              }}
            >
              {pending ? "Mengeluarkan…" : confirmTarget?.kind === "all" ? "Ya, Keluarkan Semua" : "Ya, Keluarkan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionCard>
  )
}

function TextSizeCard() {
  const [size, setSize] = useState<TextSize>(storedTextSize)
  useEffect(() => {
    const sync = () => setSize(storedTextSize())
    window.addEventListener(TEXT_SIZE_EVENT, sync)
    return () => window.removeEventListener(TEXT_SIZE_EVENT, sync)
  }, [])
  return (
    <SectionCard icon={TypeIcon} title="Ukuran Teks" description="Berlaku di perangkat ini.">
        <ToggleGroup value={[size]} onValueChange={(v) => {
          const s = (v[0] as TextSize) ?? size
          setSize(s)
          applyTextSize(s)
        }} variant="outline" aria-label="Ukuran Teks" className="grid w-full grid-cols-1 gap-1.5 sm:inline-flex sm:w-auto sm:gap-0">
          {TEXT_SIZES.map((t) => <ToggleGroupItem key={t.id} value={t.id} className="max-sm:rounded-lg! max-sm:border-l! max-sm:aria-pressed:shadow-[inset_0_0_0_1px_var(--color-primary)]!">{t.label}</ToggleGroupItem>)}
        </ToggleGroup>
    </SectionCard>
  )
}
