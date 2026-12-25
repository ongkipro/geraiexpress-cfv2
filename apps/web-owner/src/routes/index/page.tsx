import { useEffect } from "react"
import { Link } from "@tanstack/react-router"
import { rememberOpsStatus, type OpsIcon } from "@shared/components/admin/operational-status"
import { ActivityIcon, ArrowRightIcon, ChartColumnIcon, ChevronRightIcon, InboxIcon, PackageIcon, ShieldCheckIcon, StoreIcon } from "lucide-react"
import { AdminBarChart } from "@shared/components/admin/bar-chart"
import { EmptyState, ErrorState, LoadingState, MetricCard, MetricGrid, PageHeader, SectionCard, type StatusTone } from "@shared/components/admin/page"
import { formatDate } from "../../components/page"
import { useApi } from "../../lib/use-api"
import { ReloadButton } from "../../components/page"
import { OWNER_OPS_KEY } from "../../lib/ops-status"
import { LinkButton } from "@shared/components/admin/link-button"

// Super Admin `Ringkasan` (visual 07 §3.3, DEC-236): the same MetricCard / SectionCard / bar chart as the Gerai
// dashboard — 4 KPI → 14-day volume chart → `Perlu perhatian` action rows (read-only, no PII).
interface Overview {
  kpi: { active_tenants: number; shipments_today: number; pending_applications: number; onboarding_stuck: number; tenants_in_recovery: number; restricted: number; kyc_rejected: number; discount_mismatch: number; email_failed_7d: number; stuck_shipments: number; health: "ok" | "attention"; partnerQuota: { minute: number; day: number } | null }
  series: Array<{ day: number; shipments: number }>
  /** Active gerai by what they did in the last 7 WIB days; one approved less than a week ago is in none but `mengirim`. */
  volume: { mengirim: number; sepi: number; belum_mulai: number }
  alerts: Array<{ alert_key: string; last_sent_at: number; count: number }>
  /** Degraded platform signals, the same ones the topbar icon counts. */
  signals: Array<{ id: string; title: string; detail: string }>
  icon: OpsIcon
}

const nf = new Intl.NumberFormat("id-ID")
const dayLabel = (ms: number | string) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" }).format(Number(ms))

// Alert keys (OBSERVABILITY.md, ops/alert-drill.ts) → Indonesian operator wording; never show the raw identifier.
const ALERT_TEXT: Record<string, string> = {
  issue_reconciliation_rate: "Banyak penerbitan resi perlu dicek ulang",
  issue_failed_streak: "Penerbitan resi gagal beruntun",
  webhook_inbox_age: "Webhook Mengantar tertahan",
  finance_sync_age: "Sinkron keuangan terlambat",
  public_api_ip_not_allowed: "Mengantar menolak IP (API Publik)",
  partner_api_ip_not_allowed: "Mengantar menolak IP (API Partner)",
  partner_api_unauthorized: "Mengantar menolak kredensial Partner API",
  partner_api_deactivated: "Akses Partner API Mengantar dinonaktifkan",
  partner_api_redirect: "Host Partner API Mengantar berpindah",
  partner_webhook_rejected: "Kabar status dari webhook partner ditolak",
  seller_key_rejected: "API key gerai ditolak Mengantar",
  seller_deactivated: "Akun seller gerai dinonaktifkan Mengantar",
  public_api_auth_spike: "Lonjakan penolakan kunci API Mengantar",
  public_api_issue_volume_spike: "Lonjakan penerbitan resi tidak wajar",
  relay_down: "Relay Partner tidak terjangkau",
  discount_overdue: "Diskon gerai belum diterapkan Mengantar",
  discount_selisih: "Diskon gerai belum sesuai di Mengantar",
  email_failure_rate: "Banyak email gagal terkirim",
  email_bounce_rate: "Banyak email terpental",
  login_code_guessing: "Banyak percobaan kode masuk yang salah",
  hostname_quota: "Kuota domain sendiri hampir habis",
  hostname_probe: "Domain sendiri gerai gagal diperiksa",
  tenant_recovery: "Gerai dalam pemulihan data",
  tenant_backup_failed: "Cadangan data gerai gagal",
  tenant_backup_stale: "Cadangan harian terlambat",
  media_copy_failed: "Salinan media dan ekspor gagal",
  media_copy_stale: "Salinan media dan ekspor terlambat",
  tenant_object_unreachable: "Data gerai tidak merespons",
}

/** `drill.<key>` = alert drill (TASK-602); `<key>.<scope>` = scoped alert. */
function alertText(key: string): { label: string; drill: boolean } {
  const drill = key.startsWith("drill.")
  const base = (drill ? key.slice(6) : key).split(".")[0]!
  return { label: ALERT_TEXT[base] ?? "Peringatan sistem", drill }
}

interface Attention {
  key: string
  tone: StatusTone
  label: string
  detail?: string
  to: string
  search?: Record<string, string>
  action?: string
}

function alertTarget(key: string): { to: string; search?: Record<string, string>; action: string } {
  const base = (key.startsWith("drill.") ? key.slice(6) : key).split(".")[0]!
  if (base.startsWith("discount_")) return { to: "/tarif", search: { tab: "permintaan" }, action: "Buka Tarif" }
  if (base.startsWith("hostname_")) return { to: "/gerai", search: { tab: "domain" }, action: "Buka Domain" }
  if (base.startsWith("seller_")) return { to: "/gerai", search: { tab: "direktori" }, action: "Buka Direktori" }
  if (base === "relay_down" || base.startsWith("partner_api_") || base.startsWith("public_api_")) return { to: "/sistem", search: { tab: "mengantar" }, action: "Buka Integrasi" }
  return { to: "/sistem", action: "Buka Sistem" }
}

export function RingkasanPage() {
  const { data, error, loading, reload } = useApi<Overview>("/overview")
  useEffect(() => {
    if (data?.icon) rememberOpsStatus(OWNER_OPS_KEY, data.icon)
  }, [data])
  const header = (
    <PageHeader title="Ringkasan" description="Semua gerai · waktu WIB">
      <ReloadButton onClick={reload} />
    </PageHeader>
  )
  if (loading) return <div>{header}<LoadingState label="Memuat ringkasan" rows={4} /></div>
  if (error || !data) return <div>{header}<ErrorState message={error ?? "Gagal memuat ringkasan."} onRetry={reload} /></div>
  const k = data.kpi
  const total14 = data.series.reduce((a, s) => a + s.shipments, 0)
  // The other signals (diskon, onboarding, email) are the counted rows below, each with its own destination.
  const signalRows = data.signals.flatMap((s): Attention[] =>
    s.id === "partner"
      ? [{ key: "signal-partner", tone: "danger", label: s.title, detail: s.detail, to: "/sistem", search: { tab: "mengantar" }, action: "Buka Integrasi" }]
      : s.id === "domain"
        ? [{ key: "signal-domain", tone: "warn", label: s.title, detail: s.detail, to: "/gerai", search: { tab: "domain" }, action: "Buka Domain" }]
        : s.id === "cadangan"
          ? [{ key: "signal-cadangan", tone: "warn", label: s.title, detail: s.detail, to: "/sistem", action: "Buka Sistem" }]
          : [],
  )
  const rows: Attention[] = [
    ...signalRows,
    k.stuck_shipments ? { key: "stuck", tone: "warn", label: `${nf.format(k.stuck_shipments)} kiriman tertahan lintas gerai`, to: "/pengawasan", action: "Buka Pengawasan" } : null,
    k.tenants_in_recovery ? { key: "recovery", tone: "danger", label: `${nf.format(k.tenants_in_recovery)} gerai dalam pemulihan data`, to: "/sistem", action: "Buka Sistem" } : null,
    k.restricted ? { key: "restricted", tone: "danger", label: `${nf.format(k.restricted)} gerai dibatasi Mengantar`, to: "/gerai", search: { tab: "direktori", status: "dibatasi" }, action: "Buka Direktori" } : null,
    k.kyc_rejected ? { key: "kyc", tone: "warn", label: `${nf.format(k.kyc_rejected)} gerai ditolak verifikasinya`, to: "/gerai", search: { tab: "direktori", status: "verifikasi_ditolak" }, action: "Buka Direktori" } : null,
    k.onboarding_stuck ? { key: "onboarding", tone: "warn", label: `${nf.format(k.onboarding_stuck)} pendaftaran Mengantar tertunda`, to: "/gerai", search: { tab: "direktori", status: "tertunda" }, action: "Buka Direktori" } : null,
    k.discount_mismatch ? { key: "discount", tone: "warn", label: `${nf.format(k.discount_mismatch)} diskon perlu ditindaklanjuti di Mengantar`, to: "/tarif", search: { tab: "permintaan" }, action: "Buka Tarif" } : null,
    k.email_failed_7d ? { key: "email", tone: "warn", label: `${nf.format(k.email_failed_7d)} email gagal terkirim (7 hari)`, to: "/sistem", action: "Buka Sistem" } : null,
    ...data.alerts.map((a): Attention => {
      const t = alertText(a.alert_key)
      const dest = alertTarget(a.alert_key)
      return { key: a.alert_key, tone: t.drill ? "muted" : "warn", label: t.drill ? `Uji alert: ${t.label}` : t.label, detail: `Terakhir ${formatDate(a.last_sent_at)}`, ...dest }
    }),
  ].filter((x): x is Attention => x !== null)
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      {header}
      <div className="@container">
        <MetricGrid>
          <MetricCard icon={StoreIcon} label="Gerai aktif" value={nf.format(k.active_tenants)} footer="Gerai aktif di seluruh platform" to="/gerai?tab=direktori&status=aktif" />
          <MetricCard icon={PackageIcon} label="Kiriman hari ini" value={nf.format(k.shipments_today)} footer="Semua gerai, sejak 00.00 WIB" to="/pengawasan" />
          <MetricCard icon={InboxIcon} label="Pengajuan perlu ditinjau" value={nf.format(k.pending_applications)} footer={k.pending_applications ? "Pengajuan ulang atau aktivasi gagal" : "Tidak ada antrean"} to="/gerai" tone={k.pending_applications ? "warn" : undefined} />
          <MetricCard
            icon={ActivityIcon}
            label="Kesehatan sinkron & relay"
            value={k.health === "ok" ? "Baik" : "Perlu dicek"}
            footer={k.partnerQuota ? `Kuota Partner: ${k.partnerQuota.minute}/60 per menit` : "Relay & kuota Partner"}
            to="/sistem"
            tone={k.health === "ok" ? undefined : "warn"}
          />
        </MetricGrid>
      </div>
      <div className="grid items-start gap-4 md:gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
        <SectionCard id="volume" icon={ChartColumnIcon} title="Kiriman 14 hari terakhir" description={`${nf.format(total14)} paket · per hari · semua gerai`}>
          <div className="flex flex-col gap-3">
            <AdminBarChart
              data={data.series}
              xKey="day"
              series={[{ key: "shipments", label: "Kiriman", color: "var(--chart-1)" }]}
              xLabel={dayLabel}
              caption="Jumlah kiriman per hari, 14 hari terakhir"
            />
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground tabular-nums">
              {([["mengirim", "gerai mengirim minggu ini"], ["sepi", "sepi"], ["belum_mulai", "belum mulai"]] as const).map(([id, label], i) => (
                <span key={id} className="inline-flex items-center gap-x-2">
                  {i > 0 ? <span aria-hidden>·</span> : null}
                  <Link to="/gerai" search={{ tab: "direktori", status: id }} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline md:min-h-0">{nf.format(data.volume[id])} {label}</Link>
                </span>
              ))}
            </p>
          </div>
        </SectionCard>
        <SectionCard
          id="perhatian"
          title="Perlu perhatian"
          description={rows.length > 6 ? `${nf.format(rows.length)} hal perlu dicek · 6 teratas` : "Kondisi saat ini dan peringatan 7 hari terakhir"}
          flush
          footer={
            rows.length > 6 ? (
              <LinkButton variant="outline" size="sm" to="/sistem">
                Lihat semua di Sistem & Audit <ArrowRightIcon aria-hidden data-icon="inline-end" />
              </LinkButton>
            ) : undefined
          }
        >
          {rows.length === 0 ? (
            <EmptyState icon={ShieldCheckIcon} tone="safe" title="Semua aman" body="Semua sinyal sehat dan tidak ada peringatan dalam 7 hari terakhir." />
          ) : (
            <ul className="flex flex-col divide-y divide-slate-100">
              {rows.slice(0, 6).map((r) => (
                <li key={r.key}>
                  <Link to={r.to} search={r.search as never} aria-label={`${r.label} — ${r.action}`} className="group flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:px-5">
                    <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${r.tone === "danger" ? "bg-danger" : r.tone === "warn" ? "bg-warn" : "bg-slate-400"}`} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="line-clamp-2 text-sm text-slate-800">{r.label}</span>
                      <span className="truncate text-xs text-muted-foreground tabular-nums">{r.tone === "danger" ? "Kritis" : r.tone === "warn" ? "Perlu dicek" : "Uji"}{r.detail ? ` · ${r.detail}` : ""}</span>
                    </span>
                    <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-slate-300 group-hover:text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  )
}
