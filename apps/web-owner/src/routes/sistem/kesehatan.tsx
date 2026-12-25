import { useEffect, useState } from "react"
import { Link } from "@tanstack/react-router"
import { CircleCheckIcon, GaugeIcon, TriangleAlertIcon } from "lucide-react"
import { rememberOpsStatus, type OpsIcon } from "@shared/components/admin/operational-status"
import { ErrorState, LoadingState, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { formatDate, HashTarget, ONBOARDING_LABEL, RecheckButton } from "../../components/page"
import type { AlertGroup } from "../../lib/alerts"
import type { ApiHealth } from "../../lib/api-health"
import { OWNER_OPS_KEY } from "../../lib/ops-status"
import { useApi } from "../../lib/use-api"
import { ApiMengantar } from "./api-mengantar"
import { EmailWeek, type EmailGroup } from "./email"
import { AlertWeek } from "./peringatan"

interface Signal { id: string; title: string; state: "healthy" | "attention" | "degraded" | "unknown"; detail: string; lastAt: number | null }
interface HealthData {
  relay: { transport: string; reachable: boolean | null; latencyMs: number | null }
  partnerQuota: { minute: number; day: number } | null
  partnerLimits: { perMinute: number; registrationsPerDay: number }
  onboarding: Array<{ onboarding_state: string; n: number }>
  tenantsInRecovery: number
  signals: Signal[]
  overall: { tone: "healthy" | "problem"; title: string; checkedAt: number }
  icon: OpsIcon
}
const SIG: Record<Signal["state"], { tone: "safe" | "warn" | "danger" | "muted"; label: string; rank: number; cardClass: string }> = {
  degraded: { tone: "danger", label: "Perlu dicek", rank: 0, cardClass: "border-danger/40 bg-danger-bg/20" },
  attention: { tone: "warn", label: "Perlu ditindaklanjuti", rank: 1, cardClass: "border-warn/40 bg-warn-bg/20" },
  unknown: { tone: "muted", label: "Belum ada data", rank: 2, cardClass: "border-slate-200 bg-white" },
  healthy: { tone: "safe", label: "Sehat", rank: 3, cardClass: "border-slate-200 bg-white" },
}

const SIGNAL_LINK: Record<string, { to: string; search?: Record<string, string>; hash?: string; label: string }> = {
  partner: { to: "/sistem", search: { tab: "mengantar" }, label: "Buka Integrasi Mengantar" },
  antrean: { to: "/pengawasan", label: "Lihat antrean per gerai" },
  diskon: { to: "/tarif", search: { tab: "permintaan" }, label: "Buka Permintaan ke Mengantar" },
  onboarding: { to: "/gerai", search: { tab: "direktori", status: "tertunda" }, label: "Buka Direktori Gerai" },
  email: { to: "/sistem", hash: "email", label: "Lihat Email 7 hari" },
  domain: { to: "/gerai", search: { tab: "domain" }, label: "Buka Domain Mitra" },
}
/** Where a card that needs work is handled; a backup or the alert channel has no page of its own. */
function SignalLink({ id }: { id: string }) {
  const t = SIGNAL_LINK[id]
  return t ? <Link to={t.to} search={(t.search ?? {}) as never} hash={t.hash} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline md:min-h-0">{t.label}</Link> : null
}

// `Kesehatan & Relay` (DEC-244, AdsBookCMS OperationalStatus): verdict banner + `Periksa Ulang Semua Sinyal` (runs the
// operator checks now and refreshes the topbar icon), nine signal cards sorted problem-first, then what a card cannot
// carry: the alerts of the week, the calls to Mengantar's Public API, the emails, and the counters the cards do not
// already state. Seller key rotation lives on the gerai detail page (fixed tenant).
export function Health() {
  const { data, error, loading, reload } = useApi<HealthData>("/sistem/kesehatan")
  const alerts = useApi<{ items: AlertGroup[] }>("/sistem/peringatan")
  const calls = useApi<ApiHealth>("/sistem/api-mengantar")
  const mails = useApi<{ items: EmailGroup[] }>("/sistem/email")
  const [fresh, setFresh] = useState<HealthData | null>(null)
  const d = fresh ?? data
  useEffect(() => {
    if (data?.icon) rememberOpsStatus(OWNER_OPS_KEY, data.icon)
  }, [data])
  if (loading && !d) return <LoadingState label="Memuat kesehatan sistem" />
  if ((error || !data) && !d) return <ErrorState message={error ?? "Gagal memuat."} onRetry={reload} />
  const h = d!
  const ready = !alerts.loading && !calls.loading && !mails.loading
  const problem = h.overall.tone === "problem"
  const sortedSignals = [...h.signals].sort((a, b) => SIG[a.state].rank - SIG[b.state].rank)
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <section
        aria-labelledby="sys-verdict"
        className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 md:p-5 ${problem ? "border-danger/40 bg-danger-bg/50" : "border-safe/40 bg-safe-bg/50"}`}
      >
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-full ${problem ? "bg-danger-bg text-danger" : "bg-safe-bg text-safe"}`}>
            {problem ? <TriangleAlertIcon className="size-5" /> : <CircleCheckIcon className="size-5" />}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="sys-verdict" className="text-base font-semibold text-slate-950">{h.overall.title}</h2>
            <p className="text-xs text-muted-foreground">Diperiksa {formatDate(h.overall.checkedAt)}</p>
          </div>
        </div>
        <RecheckButton
          label="Periksa Ulang Semua Sinyal"
          path="/sistem/kesehatan/periksa"
          onDone={(x) => {
            const v = x as HealthData
            setFresh(v)
            rememberOpsStatus(OWNER_OPS_KEY, v.icon)
            alerts.reload()
          }}
          done={(x) => ((x as HealthData).overall.tone === "problem" || (x as HealthData).signals.some((g) => g.state === "attention") ? `Selesai: ${(x as HealthData).overall.title}.` : "Selesai: semua sinyal sehat.")}
        />
      </section>
      <HashTarget id="sinyal" ready={ready}>
        <div className="grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
          {sortedSignals.map((x) => (
            <article key={x.id} aria-labelledby={`sig-${x.id}`} className={`flex flex-col gap-2 rounded-xl border p-4 md:p-5 ${SIG[x.state].cardClass}`}>
              <div className="flex items-start justify-between gap-2">
                <h3 id={`sig-${x.id}`} className="text-sm font-semibold text-slate-950">{x.title}</h3>
                <StatusBadge tone={SIG[x.state].tone}>{SIG[x.state].label}</StatusBadge>
              </div>
              <p className="text-sm text-slate-700">{x.detail}</p>
              {x.state === "degraded" || x.state === "attention" ? <SignalLink id={x.id} /> : null}
              {x.lastAt ? <p className="mt-auto text-xs text-muted-foreground tabular-nums">Terakhir {formatDate(x.lastAt)}</p> : null}
            </article>
          ))}
        </div>
      </HashTarget>
      <AlertWeek alerts={alerts} ready={ready} />
      <ApiMengantar calls={calls} ready={ready} />
      <EmailWeek mails={mails} ready={ready} />
      {/* Only figures the signal cards above do not already state (route, recovery count and sent/failed email are there). */}
      <SectionCard id="kuota-antrean" icon={GaugeIcon} title="Rincian kuota & antrean">
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Kuota Partner API menit ini</dt><dd className="tabular-nums">{h.partnerQuota?.minute ?? "—"} / {h.partnerLimits.perMinute}</dd></div>
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Pendaftaran seller hari ini</dt><dd className="tabular-nums">{h.partnerQuota?.day ?? "—"} / {h.partnerLimits.registrationsPerDay}</dd></div>
          {h.onboarding.map((o) => (
            <div key={o.onboarding_state} className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Seller: {ONBOARDING_LABEL[o.onboarding_state]?.label ?? "status lain"}</dt><dd className="tabular-nums">{o.n}</dd></div>
          ))}
        </dl>
      </SectionCard>
      <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-muted-foreground">
        <p>Pemantau luar berjalan terpisah tiap 10 menit dan mengirim peringatan sendiri; hasilnya tidak terbaca di konsol ini.</p>
        <p>Rotasi kunci seller dilakukan dari Gerai › Direktori Gerai › detail gerai › Koneksi Mengantar, supaya gerainya tidak salah ketik.</p>
      </div>
    </div>
  )
}
