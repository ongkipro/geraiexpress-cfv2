import { useCallback, useEffect, useState } from "react"
import { Link } from "@tanstack/react-router"
import { CheckIcon } from "lucide-react"
import { AuthCard, FormAlert } from "../../components/auth/auth-card"
import { Button } from "../../components/ui/button"
import { Skeleton } from "../../components/ui/skeleton"
import { api, ApiError } from "../../lib/api"

interface StatusData {
  application: { state: string; business_name: string; slug: string; decision_reason: string | null; onboarding_state: string | null; tenant_status: string; auto_retry?: boolean; needs_correction?: boolean; platform_host?: string } | null
  /** Name of the member's gerai when it is suspended and they have no application of their own. */
  suspendedGerai?: string | null
}

// DEC-264: a gerai is active as soon as the form is sent; only a re-submission after a rejection waits for a person.
const STEPS = ["Data gerai dikirim", "Gerai aktif", "Akun Mengantar terhubung"]

async function logout() {
  await api("/auth/logout", { body: {} }).catch(() => undefined)
  // The registration draft holds phone numbers and an address: it never outlives the session (TASK-739).
  sessionStorage.removeItem("gx-daftar-draft")
  window.location.assign("/masuk")
}

const LogoutLink = () => (
  <button type="button" onClick={logout} className="h-11 text-base md:text-sm text-gx-action underline-offset-4 hover:underline">
    Keluar
  </button>
)

export function DaftarStatusPage() {
  const [data, setData] = useState<StatusData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    api<StatusData>("/onboarding/status")
      .then((d) => {
        setError(null)
        setData(d)
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : "Status tidak dapat dimuat."))
  }, [])
  useEffect(load, [load])
  if (error) return <AuthCard title="Status Pendaftaran" corner={<LogoutLink />}><FormAlert>{error}</FormAlert><Button variant="outline" onClick={() => { setError(null); load() }}>Coba lagi</Button></AuthCard>
  if (!data) return <AuthCard title="Status Pendaftaran"><div className="flex flex-col gap-3" aria-busy="true" aria-label="Memuat status"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-11 w-full" /></div></AuthCard>
  const a = data.application
  if (!a && data.suspendedGerai) return <AuthCard title={data.suspendedGerai} corner={<LogoutLink />}><FormAlert>Gerai ini sedang dibekukan oleh GeraiExpress. Hubungi pemilik gerai atau bantuan@geraiexpress.com untuk informasi lebih lanjut.</FormAlert></AuthCard>
  if (!a) return <AuthCard title="Status Pendaftaran" description="Anda belum mendaftarkan gerai." corner={<LogoutLink />}><Link to="/daftar" className="inline-flex h-11 items-center justify-center rounded-lg bg-gx-action px-4 text-base md:text-sm font-medium text-white transition-colors hover:bg-gx-action-hover active:bg-gx-action-active">Daftarkan gerai</Link></AuthCard>
  const connected = a.onboarding_state === "connected" || a.onboarding_state === "byok_connected"
  const reached = a.state === "approved" ? (connected ? 3 : 2) : 1
  return (
    <AuthCard title="Status Pendaftaran" description={`${a.business_name} · ${a.platform_host ?? `${a.slug}.geraimitra.com`}`} corner={<LogoutLink />}>
      <ol className="flex flex-col gap-3" aria-label="Tahap pendaftaran">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-3 text-base md:text-sm">
            <span className={`flex size-8 items-center justify-center rounded-full border text-base md:text-sm font-semibold tabular-nums ${i < reached ? "border-gx-action bg-gx-action text-white" : "border-border text-muted-foreground"}`} aria-hidden>{i < reached ? <CheckIcon strokeWidth={3} className="size-4" /> : i + 1}</span>
            <span className={i < reached ? "font-medium" : "text-muted-foreground"}>{s}</span>
          </li>
        ))}
      </ol>
      {a.state === "rejected" ? (
        <div className="flex flex-col gap-3">
          <FormAlert>Pengajuan belum dapat disetujui{a.decision_reason ? `: ${a.decision_reason}` : "."}</FormAlert>
          <Link to="/daftar" className="inline-flex h-11 items-center justify-center rounded-lg bg-gx-action px-4 text-base md:text-sm font-medium text-white transition-colors hover:bg-gx-action-hover active:bg-gx-action-active">Perbaiki pengajuan</Link>
        </div>
      ) : a.tenant_status === "suspended" ? (
        <FormAlert>Gerai ini sedang dibekukan oleh GeraiExpress. Hubungi bantuan@geraiexpress.com untuk informasi lebih lanjut.</FormAlert>
      ) : a.onboarding_state === "existing_account_required" ? (
        <div className="flex flex-col gap-3">
          <FormAlert tone="warn">Email ini sudah punya akun Mengantar. Hubungkan dengan API key akun Anda di Pengaturan › Mengantar.</FormAlert>
          <Link to="/pengaturan/mengantar" className="inline-flex h-11 items-center justify-center rounded-lg bg-gx-action px-4 text-base md:text-sm font-medium text-white transition-colors hover:bg-gx-action-hover active:bg-gx-action-active">Hubungkan di Pengaturan › Mengantar</Link>
        </div>
      ) : a.needs_correction ? (
        <div className="flex flex-col gap-3">
          <FormAlert tone="warn">Mengantar menolak nomor HP atau email yang didaftarkan. Perbaiki datanya di Pengaturan › Mengantar agar pengiriman bisa dibuat.</FormAlert>
          <Link to="/pengaturan/mengantar" className="inline-flex h-11 items-center justify-center rounded-lg bg-gx-action px-4 text-base md:text-sm font-medium text-white transition-colors hover:bg-gx-action-hover active:bg-gx-action-active">Perbaiki di Pengaturan › Mengantar</Link>
        </div>
      ) : a.state === "approved" && a.tenant_status === "active" ? (
        <div className="flex flex-col gap-3">
          <p className="text-base md:text-sm text-muted-foreground">
            {connected
              ? "Gerai Anda sudah aktif dan terhubung ke Mengantar."
              : a.onboarding_state === "provider_restricted"
                ? "Gerai Anda sudah aktif, tetapi akun Mengantar-nya dibatasi oleh Mengantar. Hubungi bantuan@geraiexpress.com; pengiriman belum bisa dibuat."
                : a.auto_retry === false
                  ? "Gerai Anda sudah aktif, tetapi akun pengiriman Mengantar belum bisa dibuat dengan data yang dikirim. Hubungi bantuan@geraiexpress.com agar tim kami membantu; pengiriman belum bisa dibuat."
                  : "Gerai Anda sudah aktif dan Anda sudah bisa masuk untuk menyiapkannya. Akun pengiriman Mengantar sedang dihubungkan; sistem mencoba ulang beberapa kali sehari. Bila belum terhubung dalam satu jam, hubungi bantuan@geraiexpress.com."}
          </p>
          <Link to="/" className="inline-flex h-11 items-center justify-center rounded-lg bg-gx-action px-4 text-base md:text-sm font-medium text-white transition-colors hover:bg-gx-action-hover active:bg-gx-action-active">Masuk ke Beranda</Link>
        </div>
      ) : (
        <p className="text-base md:text-sm text-muted-foreground">Pengajuan ini perlu diperiksa tim GeraiExpress. Kami kirim email saat ada keputusan. Butuh bantuan? Hubungi bantuan@geraiexpress.com.</p>
      )}
    </AuthCard>
  )
}
