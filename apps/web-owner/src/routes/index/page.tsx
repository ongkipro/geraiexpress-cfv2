import { useEffect } from "react"
import { Link } from "@tanstack/react-router"
import { rememberOpsStatus, type OpsIcon } from "@shared/components/admin/operational-status"
import { ActivityIcon, ArrowRightIcon, ChartColumnIcon, ChevronRightIcon, InboxIcon, PackageIcon, ShieldCheckIcon, StoreIcon, TriangleAlertIcon } from "lucide-react"
import { LazyBarChart } from "@shared/components/admin/lazy-bar-chart"
import { EmptyState, ErrorState, LoadingState, MetricCard, PageHeader, SectionCard, StatusBadge, type StatusTone } from "@shared/components/admin/page"
import { formatDate } from "../../components/page"
import { alertTarget, alertText, type AlertGroup } from "../../lib/alerts"
import { useApi } from "../../lib/use-api"
import { ReloadButton, ReloadFailed, ResolvedRows, type ResolvedSignal } from "../../components/page"
import { OWNER_OPS_KEY } from "../../lib/ops-status"
import { LinkButton } from "@shared/components/admin/link-button"

// Super Admin `Ringkasan` (visual 07 §3.3, DEC-236): the same MetricCard / SectionCard / bar chart as the Gerai
// dashboard — 4 KPI → 14-day volume chart → `Perlu perhatian` action rows (read-only, no PII).
interface Overview {
  kpi: { active_tenants: number; shipments_today: number; pending_applications: number; onboarding_stuck: number; tenants_in_recovery: number; restricted: number; kyc_rejected: number; discount_mismatch: number; email_failed_7d: number; stuck_shipments: number; health: "ok" | "attention"; partnerQuota: { minute: number; day: number } | null }
  series: Array<{ day: number; shipments: number }>
  /** Active gerai by what they did in the last 7 WIB days; one approved less than a week ago is in none but `mengirim`. */
  volume: { mengirim: number; sepi: number; belum_mulai: number }
  /** Still firing first, then finished ones, then drills. */
  alerts: AlertGroup[]
  /** Degraded platform signals, the ones the topbar icon counts, and `peringatan` while no receiver is set. */
  signals: Array<{ id: string; title: string; detail: string }>
  /** Signals nothing is known about yet: never "all healthy". */
  unknown_signals: number
  resolved: ResolvedSignal[]
  icon: OpsIcon
}

const nf = new Intl.NumberFormat("id-ID")
const dayLabel = (ms: number | string) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" }).format(Number(ms))

interface Attention {
  key: string
  tone: StatusTone
  /** Word for a muted row: a finished alert or a drill. */
  state?: string
  label: string
  detail?: string
  to: string
  search?: Record<string, string>
  hash?: string
  action?: string
}

export function RingkasanPage() {
  const { data, error, loading, refreshing, reload } = useApi<Overview>("/overview")
  useEffect(() => {
    if (data?.icon) rememberOpsStatus(OWNER_OPS_KEY, data.icon)
  }, [data])
  const header = (
    <PageHeader title="Ringkasan" description="Semua gerai · waktu WIB" inlineActions>
      <ReloadButton onClick={reload} loading={loading || refreshing} />
    </PageHeader>
  )
  if (loading) return <div>{header}<LoadingState label="Memuat ringkasan" rows={4} /></div>
  if (!data) return <div>{header}<ErrorState message={error ?? "Gagal memuat ringkasan."} onRetry={reload} /></div>
  const k = data.kpi
  // The other signals (diskon, onboarding, email) are the counted rows below, each with its own destination.
  const signalRows = data.signals.flatMap((s): Attention[] =>
    s.id === "partner"
      ? [{ key: "signal-partner", tone: "danger", label: s.title, detail: s.detail, to: "/sistem", search: { tab: "mengantar" }, action: "Buka Integrasi" }]
      : s.id === "domain"
        ? [{ key: "signal-domain", tone: "warn", label: s.title, detail: s.detail, to: "/gerai", search: { tab: "domain" }, action: "Buka Domain" }]
        : s.id === "cadangan" || s.id === "cadangan_gerai" || s.id === "peringatan"
          ? [{ key: `signal-${s.id}`, tone: "warn", label: s.title, detail: s.detail, to: "/sistem", hash: "sinyal", action: "Buka Sistem" }]
          : [],
  )
  const alertRows = data.alerts.map((a): Attention => ({
    key: `${a.drill}:${a.base}`,
    tone: a.firing ? "warn" : "muted",
    state: a.firing ? undefined : a.drill ? "Uji" : "Selesai",
    label: alertText(a),
    detail: a.firing ? "Masih terjadi" : `Terakhir ${formatDate(a.lastAt)}`,
    ...alertTarget(a),
  }))
  // Only six fit: what still goes on comes before the counted work, finished alerts and drills come last.
  const rows: Attention[] = [
    ...alertRows.filter((r) => r.tone === "warn"),
    ...signalRows,
    k.stuck_shipments ? { key: "stuck", tone: "warn", label: `${nf.format(k.stuck_shipments)} kiriman tertahan lintas gerai`, to: "/pengawasan", action: "Buka Pengawasan" } : null,
    k.tenants_in_recovery ? { key: "recovery", tone: "danger", label: `${nf.format(k.tenants_in_recovery)} gerai dalam pemulihan data`, to: "/gerai", search: { tab: "direktori", status: "pemulihan" }, action: "Buka Direktori" } : null,
    k.restricted ? { key: "restricted", tone: "danger", label: `${nf.format(k.restricted)} gerai dibatasi Mengantar`, to: "/gerai", search: { tab: "direktori", status: "dibatasi" }, action: "Buka Direktori" } : null,
    k.kyc_rejected ? { key: "kyc", tone: "warn", label: `${nf.format(k.kyc_rejected)} gerai ditolak verifikasinya`, to: "/gerai", search: { tab: "direktori", status: "verifikasi_ditolak" }, action: "Buka Direktori" } : null,
    k.onboarding_stuck ? { key: "onboarding", tone: "warn", label: `${nf.format(k.onboarding_stuck)} pendaftaran Mengantar tertunda`, to: "/gerai", search: { tab: "direktori", status: "tertunda" }, action: "Buka Direktori" } : null,
    k.discount_mismatch ? { key: "discount", tone: "warn", label: `${nf.format(k.discount_mismatch)} diskon perlu ditindaklanjuti di Mengantar`, to: "/tarif", search: { tab: "permintaan" }, action: "Buka Tarif" } : null,
    k.email_failed_7d ? { key: "email", tone: "warn", label: `${nf.format(k.email_failed_7d)} email gagal atau terpental (7 hari)`, to: "/sistem", hash: "email", action: "Lihat Email" } : null,
    ...alertRows.filter((r) => r.tone === "muted"),
  ].filter((x): x is Attention => x !== null)
  // The same words as the banner of `Kesehatan`: work for today is never "Baik", and green needs every signal (DEC-352).
  const healthy = k.health === "ok" && data.signals.length === 0
  const hasActiveIssue = rows.some((r) => r.tone === "danger" || r.tone === "warn")
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      {header}
      <ReloadFailed error={error} onRetry={reload} />
      <div className="@container overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 gap-px border-b border-slate-200 bg-slate-200 sm:grid-cols-2 [&_[data-metric]]:rounded-none [&_[data-metric]]:border-0 [&_[data-metric-link]]:rounded-none [&_[data-metric-link]]:focus-visible:ring-inset">
          <MetricCard priority="primary" icon={StoreIcon} label="Gerai aktif" value={nf.format(k.active_tenants)} to="/gerai?tab=direktori&status=aktif" />
          <MetricCard priority="primary" icon={PackageIcon} label="Kiriman hari ini" value={<span className="inline-block gx-stabilo">{nf.format(k.shipments_today)}</span>} footer="Sejak 00.00 WIB" to="/pengawasan" />
        </div>
        <div className="grid grid-cols-2 gap-px bg-slate-200/80 [&_[data-metric]]:rounded-none [&_[data-metric]]:border-0 [&_[data-metric-link]]:rounded-none [&_[data-metric-link]]:focus-visible:ring-inset">
          <MetricCard priority="secondary" icon={InboxIcon} label="Pengajuan perlu ditinjau" value={nf.format(k.pending_applications)} footer={k.pending_applications ? "Pengajuan ulang atau aktivasi gagal" : "Tidak ada antrean"} to="/gerai?tab=pengajuan" tone={k.pending_applications ? "warn" : undefined} />
          <MetricCard
            priority="secondary"
            icon={ActivityIcon}
            label="Kesehatan sinkron & relay"
            value={healthy ? "Baik" : "Perlu dicek"}
            footer={k.partnerQuota ? `Kuota Partner: ${k.partnerQuota.minute}/60 per menit` : "Relay & kuota Partner"}
            to="/sistem"
            tone={!healthy ? "warn" : data.unknown_signals ? undefined : "safe"}
          />
        </div>
      </div>
      <div className="grid items-start gap-4 md:gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)]">
        <SectionCard id="volume" icon={ChartColumnIcon} title="Kiriman 14 hari terakhir">
          <div className="flex flex-col gap-3">
            <LazyBarChart
              data={data.series}
              xKey="day"
              series={[{ key: "shipments", label: "Kiriman", color: "var(--chart-1)" }]}
              xLabel={dayLabel}
              caption="Jumlah kiriman per hari, 14 hari terakhir"
            />
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
              {([["mengirim", "gerai mengirim minggu ini"], ["sepi", "sepi"], ["belum_mulai", "belum mulai"]] as const).map(([id, label]) => (
                <Link
                  key={id}
                  to="/gerai"
                  search={{ tab: "direktori", status: id }}
                  className="inline-flex min-h-11 items-center rounded-full border border-slate-200 bg-slate-50/70 px-3 font-medium whitespace-nowrap text-slate-700 transition-colors hover:border-primary/40 hover:bg-brand-tint/40 hover:text-primary md:min-h-7 md:px-2.5"
                >
                  {nf.format(data.volume[id])} {label}
                </Link>
              ))}
            </div>
          </div>
        </SectionCard>
        <div className="order-first min-w-0 xl:order-none">
          <SectionCard
            id="perhatian"
            icon={hasActiveIssue ? TriangleAlertIcon : ShieldCheckIcon}
            tone={rows.some((r) => r.tone === "danger") ? "danger" : hasActiveIssue ? "warn" : "safe"}
            title="Perlu perhatian"
            description={rows.length > 6 ? `${nf.format(rows.length)} hal perlu dicek · 6 teratas` : "Kondisi saat ini dan peringatan 7 hari terakhir"}
            flush
            footer={
              rows.length > 6 || alertRows.length ? (
                <LinkButton variant="outline" size="sm" to="/sistem" hash="peringatan">
                  Lihat semua peringatan <ArrowRightIcon aria-hidden data-icon="inline-end" />
                </LinkButton>
              ) : undefined
            }
          >
            {rows.length === 0 ? (
              data.unknown_signals ? (
                <EmptyState icon={ShieldCheckIcon} title="Tidak ada gangguan" body={`${nf.format(data.unknown_signals)} sinyal belum ada data.`} />
              ) : (
                <EmptyState icon={ShieldCheckIcon} tone="safe" title="Semua aman" body="Semua sinyal sehat dan tidak ada peringatan dalam 7 hari terakhir." />
              )
            ) : (
              <ul className="flex flex-col divide-y divide-slate-100">
                {rows.slice(0, 6).map((r) => (
                  <li key={r.key}>
                    <Link
                      to={r.to}
                      search={r.search as never}
                      hash={r.hash}
                      aria-label={`${r.label} — ${r.action}`}
                      className={`group flex min-h-14 items-center gap-3 border-l-2 px-4 py-2.5 transition-colors duration-150 hover:bg-brand-tint/30 active:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none md:px-5 ${r.tone === "danger" ? "border-l-danger" : r.tone === "warn" ? "border-l-warn" : "border-l-transparent"}`}
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className={`text-sm font-medium break-words ${r.tone === "muted" ? "text-muted-foreground" : "text-slate-900"}`}>{r.label}</span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
                          <StatusBadge tone={r.tone}>{r.tone === "danger" ? "Kritis" : r.tone === "warn" ? "Perlu dicek" : r.state}</StatusBadge>
                          {r.detail ? <span className="min-w-0 truncate">{r.detail}</span> : null}
                        </span>
                      </span>
                      {r.action ? (
                        <span aria-hidden className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 transition-colors duration-150 group-hover:bg-primary group-hover:text-white">
                          {r.action.replace(/^Buka\s+/i, "")}
                          <ChevronRightIcon className="size-3.5 transition-transform duration-150 motion-safe:group-hover:translate-x-0.5" />
                        </span>
                      ) : (
                        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-slate-300 group-hover:text-muted-foreground" />
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {data.resolved.length ? <ResolvedRows items={data.resolved.slice(0, 3)} className="border-t border-slate-100" /> : null}
          </SectionCard>
        </div>
      </div>
    </div>
  )
}
