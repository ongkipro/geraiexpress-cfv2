import { useRouter } from "@tanstack/react-router"
import { CheckIcon, CircleCheckIcon, CircleIcon, ExternalLinkIcon, ShieldCheckIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { wibDay } from "@gx/domain/period"
import { AnchorButton, LinkButton } from "../components/admin/link-button"
import { CalloutAlert, CheckboxField, StatusBadge, type StatusTone } from "../components/admin/page"
import { FormAlert } from "../components/auth/auth-card"
import { Button } from "../components/ui/button"
import { api, ApiError } from "../lib/api"
import { sellerWebUrl } from "../lib/mengantar-web"
import type { MengantarAccountStep, Workspace } from "./workspace"

// `Aktifkan akun Mengantar` (DEC-383): stands in place of every page until the owner made a Mengantar password and sent
// the verification, as Mengantar itself reports them. It never stands between a gerai and its parcels: a gerai that
// already has resi, one Mengantar cannot answer for, and one that only waits for its verification may go on for today.

const OPEN = ["/pengaturan/mengantar", "/bantuan", "/akun"]
const laterKey = (w: Workspace) => `gx:akun-mengantar:${w.tenant.id}`
const readLater = (w: Workspace) => {
  try {
    return localStorage.getItem(laterKey(w)) === wibDay(Date.now())
  } catch {
    return false
  }
}

export function useAccountGate(w: Workspace, path: string): { step: MengantarAccountStep | null; /** Put off for today: Beranda keeps saying what is left. */ postponed: MengantarAccountStep | null; later: () => void; resume: () => void } {
  const [skipped, setSkipped] = useState<string | null>(() => (readLater(w) ? w.tenant.id : null))
  const step = w.hints.mengantarAccount ?? null
  const open = OPEN.some((p) => path === p || path.startsWith(`${p}/`))
  return {
    step: step && !open && skipped !== w.tenant.id ? step : null,
    postponed: step && skipped === w.tenant.id ? step : null,
    resume: () => setSkipped(null),
    later: () => {
      try {
        localStorage.setItem(laterKey(w), wibDay(Date.now()))
      } catch {
        // Private mode: it asks again on the next load.
      }
      setSkipped(w.tenant.id)
    },
  }
}

/** Beranda, while the steps are put off for today (DEC-396): what is done, what is left, and the way back. */
export function MengantarAccountReminder({ step, onResume }: { step: MengantarAccountStep; onResume: () => void }) {
  const kycSent = step.kyc === "pending" || step.kyc === "verified"
  const items = [{ done: step.password, text: "Kata sandi Mengantar" }, { done: kycSent, text: step.kyc === "rejected" ? "Verifikasi akun (KYC): ditolak, kirim ulang" : "Verifikasi akun (KYC)" }]
  return (
    <div className="mb-5">
      <CalloutAlert title="Akun Mengantar belum lengkap" action={<Button type="button" size="sm" onClick={onResume}>Lengkapi</Button>}>
        <ul className="flex flex-col gap-1 pt-1">
          {items.map((i) => (
            <li key={i.text} className="flex items-center gap-2">
              {i.done ? <CircleCheckIcon aria-hidden className="size-4 shrink-0 text-safe" /> : <CircleIcon aria-hidden className="size-4 shrink-0 text-warn" />}
              <span>{i.text}<span className="sr-only">{i.done ? ", selesai" : ", belum"}</span></span>
            </li>
          ))}
        </ul>
      </CalloutAlert>
    </div>
  )
}

const KYC: Record<string, { label: string; tone: StatusTone }> = {
  pending: { label: "Sedang diperiksa Mengantar", tone: "warn" },
  verified: { label: "Selesai", tone: "safe" },
  rejected: { label: "Ditolak Mengantar", tone: "danger" },
}

function Step({ n, done, title, badge, children }: { n: number; done: boolean; title: string; badge: ReactNode; children: ReactNode }) {
  return (
    <li className={`flex gap-3 rounded-xl p-4 ${done ? "bg-safe-bg/60" : "bg-brand-tint/60"}`}>
      <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold text-white ${done ? "bg-safe" : "bg-primary"}`}>
        {done ? <CheckIcon className="size-4" /> : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm text-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="text-base font-semibold text-slate-950">{title}</h2>
          {badge}
        </div>
        {children}
      </div>
    </li>
  )
}

export function MengantarAccountGate({ w, step, onLater }: { w: Workspace; step: MengantarAccountStep; onLater: () => void }) {
  const router = useRouter()
  const [now, setNow] = useState(step)
  const [ticked, setTicked] = useState({ password: false, kyc: false })
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<{ read: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const kycSent = now.kyc === "pending" || now.kyc === "verified"
  const ready = (now.password || ticked.password) && (kycSent || ticked.kyc)
  const mayWait = now.shipped || (answer !== null && (!answer.read || now.password))
  const check = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ read: boolean; account: MengantarAccountStep | null }>("/settings/mengantar/account-check", { method: "POST" })
      setAnswer({ read: r.read })
      if (r.account) setNow(r.account)
      // Done: the workspace is read again without the hint, and the page behind this screen opens.
      else await router.invalidate()
    } catch (e) {
      setError(e instanceof ApiError ? e.body.message : "Belum bisa diperiksa. Coba lagi.")
    } finally {
      setBusy(false)
    }
  }
  const missing = [now.password ? "" : "kata sandi Mengantar belum dibuat", kycSent ? "" : now.kyc === "rejected" ? "verifikasi ditolak, lihat alasannya di Mengantar" : "data verifikasi belum diterima Mengantar"].filter(Boolean).join("; ")
  return (
    <section aria-labelledby="akun-mengantar" className="gx-appear mx-auto flex w-full max-w-2xl flex-col gap-5 rounded-2xl bg-white p-5 shadow-sm md:my-6 md:p-7">
      <header className="flex items-start gap-3">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-white"><ShieldCheckIcon className="size-6" /></span>
        <div className="min-w-0">
          <h1 id="akun-mengantar" className="text-xl font-bold text-slate-950 md:text-2xl">Aktifkan akun Mengantar</h1>
          <p className="mt-1 text-sm text-slate-700">Resi, saldo, dan pencairan COD memakai <span className="gx-stabilo font-semibold text-slate-950">akun Mengantar</span> gerai Anda.</p>
        </div>
      </header>
      <ol className="flex flex-col gap-3">
        <Step n={1} done={now.password} title="Buat kata sandi Mengantar" badge={now.password ? <StatusBadge tone="safe">Selesai</StatusBadge> : null}>
          {now.password ? null : (
            <>
              <p>Kata sandi GeraiExpress <strong className="font-semibold text-slate-950">tidak berlaku</strong> di Mengantar.</p>
              <ul className="flex list-disc flex-col gap-1 pl-4">
                <li>Tekan <strong className="font-semibold text-slate-950">Lupa Password</strong> di halaman masuk Mengantar.</li>
                <li>Isi email <strong className="font-semibold break-all text-slate-950">{now.email ?? "akun Mengantar gerai Anda"}</strong>.</li>
                <li>Buka tautan di email, lalu buat kata sandi. Tautan berlaku sekitar 30 menit.</li>
              </ul>
              <p className="text-xs text-muted-foreground">Minimal 8 karakter: huruf besar, huruf kecil, dan angka.</p>
              <CheckboxField checked={ticked.password} onCheckedChange={(v) => setTicked((t) => ({ ...t, password: v }))}>Saya sudah bisa masuk ke Mengantar</CheckboxField>
            </>
          )}
        </Step>
        <Step n={2} done={kycSent} title="Verifikasi akun (KYC)" badge={KYC[now.kyc ?? ""] ? <StatusBadge tone={KYC[now.kyc ?? ""]!.tone}>{KYC[now.kyc ?? ""]!.label}</StatusBadge> : null}>
          {kycSent ? null : (
            <>
              <p>{now.kyc === "rejected" ? "Lihat alasannya di akun Mengantar, lalu kirim ulang datanya." : "Di akun Mengantar, lengkapi verifikasi identitas dan kirim datanya."}</p>
              <CheckboxField checked={ticked.kyc} onCheckedChange={(v) => setTicked((t) => ({ ...t, kyc: v }))}>Data verifikasi sudah saya kirim</CheckboxField>
            </>
          )}
        </Step>
      </ol>
      <div aria-live="polite" className="empty:hidden">
        {error ? <FormAlert tone="danger">{error}</FormAlert> : answer && !answer.read ? <FormAlert tone="warn">Mengantar belum menjawab. Coba lagi beberapa menit lagi.</FormAlert> : answer ? <FormAlert tone="warn">Belum lengkap: {missing}.</FormAlert> : null}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <AnchorButton href={sellerWebUrl(w.hints.sandboxTools ? "sandbox" : "production")} target="_blank" rel="noopener noreferrer" variant={ready ? "outline" : "default"}>
          Buka Mengantar <ExternalLinkIcon aria-hidden />
        </AnchorButton>
        <Button type="button" variant={ready ? "default" : "outline"} disabled={!ready || busy} onClick={() => void check()}>{busy ? "Memeriksa…" : "Periksa Akun"}</Button>
        {mayWait ? <Button type="button" variant="ghost" onClick={onLater}>Nanti, buka dashboard</Button> : null}
        <LinkButton to="/bantuan" variant="ghost" className="sm:ml-auto">Email salah atau butuh bantuan</LinkButton>
      </div>
    </section>
  )
}
