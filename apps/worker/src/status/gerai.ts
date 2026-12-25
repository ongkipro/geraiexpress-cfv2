// Gerai `Status Operasional` (DEC-244, AdsBookCMS OperationalStatus pattern): one owner-only verdict that separates an
// unfinished setup (`setup`) from a real fault (`problem`), a readiness checklist and four signal cards. Pure builder
// over plain inputs so the rules are unit-testable; the route gathers the inputs (vault + D1) and never sends PII.
import type { HealthSnapshot } from "../do/gerai-vault"

export type Tone = "healthy" | "setup" | "problem"
export type SignalState = "healthy" | "degraded" | "unknown"

export interface StatusInputs {
  now: number
  onboardingState: string | null
  webhookState: "unconfigured" | "awaiting_seller_setup" | "active" | "secret_mismatch" | "paused" | null
  /** DEC-271: status news comes through the platform partner webhook (nothing for the owner to set up). */
  partnerWebhook?: boolean
  webhookLastEventAt: number | null
  health: HealthSnapshot | null
  counts: { reconciliationNeeded: number; unpaidHold: number; failed24h: number; discrepancies: number; financeLastOkAt: number | null; financeLastRunAt: number | null; financeLastError: string | null; printFormat: string | null; outletReady: boolean; hasCoordinates: boolean } | null
  miniSiteHost: string
  domains: Array<{ hostname: string; state: string; lastCheckedAt: number | null }>
}

export interface SetupStep { id: string; label: string; detail: string; done: boolean; required: boolean; to: string; ctaLabel: string }
export interface Signal { id: string; title: string; state: SignalState; detail: string; lastAt: number | null; actionTo?: string; actionLabel?: string; recheck?: "finance_sync" | "domain_check" }
export interface GeraiStatus {
  overall: { tone: Tone; title: string; summary: string; checkedAt: number }
  icon: { tone: Tone; label: string; count: number }
  setupSteps: SetupStep[]
  signals: Signal[]
}

const MIN = 60_000
const FINANCE_STALE_MS = 60 * MIN
const INBOX_STALE_MS = 15 * MIN

const isConnected = (state: string | null) => state === "connected" || state === "byok_connected"

/** The two steps no shipment can go without, shared by `/status` and the first-shipment card on Beranda. */
const requiredSteps = (connected: boolean, c: Pick<NonNullable<StatusInputs["counts"]>, "outletReady" | "hasCoordinates"> | null): SetupStep[] => [
  { id: "mengantar", label: "Akun Seller Mengantar terhubung", detail: connected ? "Akun Mengantar gerai aktif." : "Hubungkan akun Mengantar agar kasir bisa menerbitkan resi.", done: connected, required: true, to: "/pengaturan/mengantar", ctaLabel: "Buka Mengantar" },
  { id: "profil", label: "Alamat titik jemput terisi", detail: c?.outletReady ? (c.hasCoordinates ? "Alamat jemput dan titik peta sudah diisi." : "Alamat jemput sudah diisi. Titik peta hanya diperlukan untuk penjemputan Pos Indonesia.") : "Isi kecamatan dan alamat lengkap titik jemput.", done: !!c?.outletReady, required: true, to: "/pengaturan/profil", ctaLabel: "Lengkapi Profil" },
]

/** `done: null` = the server does not know (never shown as finished or as failed). */
export type FirstShipmentStep = Omit<SetupStep, "done" | "required"> & { done: boolean | null }

/** `Persiapan kiriman pertama` (owner Beranda, until the first resi). A NULL balance is unknown, not Rp 0. */
export function firstShipmentSteps(i: { onboardingState: string | null; outletReady: boolean; hasCoordinates: boolean; balanceIdr: number | null }): FirstShipmentStep[] {
  const connected = isConnected(i.onboardingState)
  return [
    ...requiredSteps(connected, i).map(({ id, label, detail, done, to, ctaLabel }) => ({ id, label, detail, done, to, ctaLabel })),
    {
      id: "saldo",
      label: "Saldo Mengantar untuk kiriman Non-COD",
      detail:
        i.balanceIdr === null ? (connected ? "Saldo belum diketahui. Sinkronkan di Keuangan untuk memeriksanya." : "Saldo belum diketahui. Terbaca setelah akun Mengantar terhubung.")
        : i.balanceIdr > 0 ? "Saldo tersedia saat terakhir disinkronkan."
        : "Belum ada saldo saat terakhir disinkronkan. Isi saldo di aplikasi Mengantar.",
      done: i.balanceIdr === null ? null : i.balanceIdr > 0,
      to: "/keuangan",
      ctaLabel: "Buka Keuangan",
    },
    { id: "cetak", label: "Coba cetak label", detail: "Pastikan ukuran kertas pas. Cetak uji tidak membuat kiriman.", done: null, to: "/pengaturan/printer", ctaLabel: "Buka Printer" },
    { id: "kiriman", label: "Terbitkan resi pertama", detail: "Kartu ini hilang setelah resi pertama terbit.", done: false, to: "/kasir", ctaLabel: "Buat Kiriman" },
  ]
}

export function buildGeraiStatus(i: StatusInputs): GeraiStatus {
  const connected = isConnected(i.onboardingState)
  const c = i.counts
  const h = i.health
  const activeDomain = i.domains.find((d) => d.state === "active")
  const brokenDomain = i.domains.find((d) => d.state === "failed" || d.state === "moved" || d.state === "suspended")

  const setupSteps: SetupStep[] = [
    ...requiredSteps(connected, c),
    // No webhook step: the webhook is optional (status sync runs hourly without it), so it is a signal card only.
    // The label format always has a default (`printSettings`), so this step is informational.
    { id: "printer", label: "Format printer & struk dipilih", detail: c?.printFormat ? "Format label bawaan sudah dipilih." : "Memakai format bawaan; ubah di Printer & Struk bila perlu.", done: true, required: false, to: "/pengaturan/printer", ctaLabel: "Buka Printer" },
    { id: "minisite", label: "Halaman publik gerai aktif", detail: activeDomain ? `Aktif di ${activeDomain.hostname}.` : `Aktif di ${i.miniSiteHost}.`, done: true, required: false, to: "/pengaturan/mini-site", ctaLabel: "Buka Situs Gerai" },
  ]

  // Signals: degraded = a real fault the owner can act on; unknown = not enough data yet (never a fault).
  const issueState: SignalState = !connected ? "unknown" : h?.failedStreak || (c?.reconciliationNeeded ?? 0) > 0 || (c?.unpaidHold ?? 0) > 0 ? "degraded" : "healthy"
  const issueDetail = !connected
    ? "Belum terhubung ke Mengantar."
    : [
        (c?.unpaidHold ?? 0) > 0 ? `${c!.unpaidHold} kiriman menunggu saldo Mengantar` : null,
        (c?.reconciliationNeeded ?? 0) > 0 ? `${c!.reconciliationNeeded} kiriman sedang dicocokkan ulang` : null,
        h?.failedStreak ? "5 penerbitan terakhir gagal berturut-turut" : null,
      ].filter(Boolean).join(" · ") || `Penerbitan resi normal${h ? ` (${h.issues30m} percobaan dalam 30 menit)` : ""}.`

  const partner = i.partnerWebhook === true
  const webhookFault = (i.webhookState === "secret_mismatch" && !partner) || i.webhookState === "paused" || (h?.oldestInboxAgeMs ?? 0) > INBOX_STALE_MS
  const webhookState: SignalState = !connected || i.webhookState === null || i.webhookState === "unconfigured" ? "unknown" : webhookFault ? "degraded" : i.webhookState === "active" ? "healthy" : "unknown"
  // Only what is known: without a webhook the hourly status check is a schedule, not a verified run.
  const webhookDetail =
    !connected ? "Belum terhubung ke Mengantar."
    : partner && i.webhookState === "paused" ? "Kabar status dari Mengantar terlambat. Status kiriman tetap diperiksa tiap jam; tidak ada yang perlu Anda atur."
    : i.webhookState === "secret_mismatch" && !partner ? "Kabar dari Mengantar ditolak: Webhook Secret berbeda."
    : i.webhookState === "paused" ? "Mengantar menjeda webhook gerai ini."
    : (h?.oldestInboxAgeMs ?? 0) > INBOX_STALE_MS ? "Ada kabar status yang belum diproses lebih dari 15 menit."
    : i.webhookState === "active" ? (partner ? "Kabar status masuk otomatis lewat GeraiExpress." : "Webhook aktif.")
    : partner ? "Kabar status dikirim Mengantar lewat GeraiExpress; belum ada kabar pertama. Status kiriman dijadwalkan diperiksa tiap jam."
    : i.webhookState === "awaiting_seller_setup" ? "Opsional: Webhook Secret belum disimpan. Tanpa webhook, status kiriman dijadwalkan diperiksa tiap jam."
    : "Opsional, belum dipasang. Tanpa webhook, status kiriman dijadwalkan diperiksa tiap jam."

  const financeAge = c?.financeLastOkAt != null ? i.now - c.financeLastOkAt : null
  const financeFault = connected && ((c?.financeLastError ?? null) !== null || (financeAge !== null && financeAge > FINANCE_STALE_MS) || (c?.discrepancies ?? 0) > 0)
  const financeState: SignalState = !connected || c?.financeLastRunAt == null ? "unknown" : financeFault ? "degraded" : "healthy"
  const financeDetail = !connected
    ? "Belum terhubung ke Mengantar."
    : c?.financeLastRunAt == null ? "Belum pernah disinkronkan."
    : [
        c.financeLastError ? "Sinkron terakhir gagal" : null,
        financeAge !== null && financeAge > FINANCE_STALE_MS ? "Sinkron terakhir lebih dari 1 jam lalu" : null,
        c.discrepancies > 0 ? `${c.discrepancies} selisih belum diselesaikan` : null,
      ].filter(Boolean).join(" · ") || "Saldo dan mutasi tersinkron."

  const domainState: SignalState = brokenDomain ? "degraded" : "healthy"
  const domainDetail = brokenDomain ? `Domain ${brokenDomain.hostname} bermasalah (${brokenDomain.state === "moved" ? "DNS berubah" : brokenDomain.state === "suspended" ? "dibekukan" : "gagal"}).` : activeDomain ? `Aktif di ${activeDomain.hostname}.` : `Aktif di ${i.miniSiteHost}.`

  const signals: Signal[] = [
    { id: "penerbitan", title: "Koneksi & Penerbitan Resi Mengantar", state: issueState, detail: issueDetail, lastAt: null, ...((c?.unpaidHold ?? 0) > 0 ? { actionTo: "/kiriman?tab=menunggu-saldo", actionLabel: "Buka Kiriman Tertahan" } : !connected ? { actionTo: "/pengaturan/mengantar", actionLabel: "Hubungkan Mengantar" } : {}) },
    { id: "webhook", title: "Webhook Status Kiriman", state: webhookState, detail: webhookDetail, lastAt: i.webhookLastEventAt, actionTo: "/pengaturan/mengantar", actionLabel: partner ? "Buka Mengantar" : "Atur Webhook" },
    { id: "keuangan", title: "Sinkronisasi Saldo & Mutasi", state: financeState, detail: financeDetail, lastAt: c?.financeLastOkAt ?? null, ...(connected ? { recheck: "finance_sync" as const } : {}), ...((c?.discrepancies ?? 0) > 0 ? { actionTo: "/keuangan?tab=selisih", actionLabel: "Buka Selisih" } : {}) },
    { id: "domain", title: "Halaman Publik & Domain Gerai", state: domainState, detail: domainDetail, lastAt: i.domains.reduce<number | null>((m, d) => (d.lastCheckedAt && (!m || d.lastCheckedAt > m) ? d.lastCheckedAt : m), null), ...(i.domains.length ? { recheck: "domain_check" as const, actionTo: "/pengaturan/mini-site", actionLabel: "Buka Situs Gerai" } : {}) },
  ]

  const faults = signals.filter((s) => s.state === "degraded").length
  const pendingSetup = setupSteps.filter((s) => s.required && !s.done).length
  const tone: Tone = faults > 0 ? "problem" : pendingSetup > 0 ? "setup" : "healthy"
  const overall =
    tone === "problem" ? { title: `${faults} sinyal perlu ditangani`, summary: "Ada gangguan yang memengaruhi kiriman atau keuangan gerai. Tangani dari kartu di bawah." }
    : tone === "setup" ? { title: "Persiapan loket belum selesai", summary: `${pendingSetup} langkah wajib lagi sebelum loket siap penuh.` }
    : { title: "Semua sinyal sehat", summary: `Tidak ada gangguan terdeteksi pada penerbitan resi, sinkron saldo, dan halaman publik. ${i.webhookState === "active" ? "Webhook status kiriman aktif." : partner ? "Status kiriman dijadwalkan diperiksa tiap jam." : "Status kiriman dijadwalkan diperiksa tiap jam (webhook opsional, belum dipasang)."}` }
  const label = tone === "problem" ? `Status operasional: ${faults} sinyal perlu ditangani` : tone === "setup" ? `Status operasional: ${pendingSetup} langkah persiapan tersisa` : "Status operasional: Semua sinyal sehat"
  return { overall: { tone, ...overall, checkedAt: i.now }, icon: { tone, label, count: tone === "problem" ? faults : tone === "setup" ? pendingSetup : 0 }, setupSteps, signals }
}
