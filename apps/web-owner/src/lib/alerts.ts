// Alert keys (OBSERVABILITY.md, worker `ops/alert-drill.ts`) in operator words, and the page where each one is handled.
// No imports: the worker test compares these keys with the alerts the code sends.

/** One kind of alert of the last seven days (`GET /sistem/peringatan`, `/overview`). */
export interface AlertGroup {
  base: string
  drill: boolean
  /** A repeating check sent it again within the last 40 minutes. */
  firing: boolean
  lastAt: number
  count: number
  scopes: Array<{ slug: string | null; name: string | null; host: string | null }>
}

export interface AlertTarget { to: string; search?: Record<string, string>; hash?: string; action: string }

const INTEGRASI: AlertTarget = { to: "/sistem", search: { tab: "mengantar" }, action: "Buka Integrasi" }
const DOMAIN: AlertTarget = { to: "/gerai", search: { tab: "domain" }, action: "Buka Domain" }
const TARIF: AlertTarget = { to: "/tarif", search: { tab: "permintaan" }, action: "Buka Permintaan" }
const KONDISI: AlertTarget = { to: "/pengawasan", hash: "kondisi", action: "Periksa Kondisi Gerai" }
const API: AlertTarget = { to: "/sistem", hash: "api-mengantar", action: "Lihat API Mengantar" }
const EMAIL: AlertTarget = { to: "/sistem", hash: "email", action: "Lihat Email" }
const SINYAL: AlertTarget = { to: "/sistem", hash: "sinyal", action: "Lihat Sinyal" }
const TOMBOL: AlertTarget = { to: "/pengawasan", search: { tab: "tombol" }, action: "Lihat Tombol Bermasalah" }
const DIREKTORI: AlertTarget = { to: "/gerai", search: { tab: "direktori", status: "dibatasi" }, action: "Buka Direktori" }

export const ALERTS: Record<string, { label: string; target: AlertTarget }> = {
  issue_reconciliation_rate: { label: "Banyak penerbitan resi perlu dicek ulang", target: { to: "/pengawasan", action: "Buka Pengawasan" } },
  issue_failed_streak: { label: "Penerbitan resi gagal beruntun", target: KONDISI },
  webhook_inbox_age: { label: "Webhook Mengantar tertahan", target: KONDISI },
  finance_sync_age: { label: "Sinkron keuangan terlambat", target: KONDISI },
  bulk_batch_stuck: { label: "Paket Massal berhenti di tengah jalan", target: KONDISI },
  public_api_ip_not_allowed: { label: "Mengantar menolak IP (API Publik)", target: API },
  partner_api_ip_not_allowed: { label: "Mengantar menolak IP (API Partner)", target: INTEGRASI },
  partner_api_unauthorized: { label: "Mengantar menolak kredensial Partner API", target: INTEGRASI },
  partner_api_deactivated: { label: "Akses Partner API Mengantar dinonaktifkan", target: INTEGRASI },
  partner_api_redirect: { label: "Host Partner API Mengantar berpindah", target: INTEGRASI },
  partner_webhook_rejected: { label: "Kabar status dari webhook partner ditolak", target: INTEGRASI },
  seller_key_rejected: { label: "API key gerai ditolak Mengantar", target: DIREKTORI },
  seller_deactivated: { label: "Akun seller gerai dinonaktifkan Mengantar", target: DIREKTORI },
  public_api_auth_spike: { label: "Lonjakan penolakan kunci API Mengantar", target: API },
  public_api_issue_volume_spike: { label: "Lonjakan penerbitan resi tidak wajar", target: { to: "/pengawasan", action: "Buka Pengawasan" } },
  relay_down: { label: "Relay Partner tidak terjangkau", target: INTEGRASI },
  area_search_key_missing: { label: "Kunci pencarian wilayah belum terpasang", target: INTEGRASI },
  discount_overdue: { label: "Diskon gerai belum diterapkan Mengantar", target: TARIF },
  discount_selisih: { label: "Diskon gerai belum sesuai di Mengantar", target: TARIF },
  mengantar_base_discount_changed: { label: "Diskon dasar Mengantar berubah", target: { to: "/tarif", search: { tab: "kebijakan" }, action: "Buka Aturan Diskon" } },
  email_failure_rate: { label: "Banyak email gagal terkirim", target: EMAIL },
  email_bounce_rate: { label: "Banyak email terpental", target: EMAIL },
  login_code_guessing: { label: "Banyak percobaan kode masuk yang salah", target: EMAIL },
  action_broken: { label: "Tombol atau halaman gerai rusak", target: TOMBOL },
  hostname_quota: { label: "Kuota domain sendiri hampir habis", target: DOMAIN },
  hostname_probe: { label: "Domain sendiri gerai gagal diperiksa", target: DOMAIN },
  hostname_active: { label: "Domain sendiri aktif, tambahkan ke widget Turnstile", target: DOMAIN },
  hostname_moved: { label: "DNS domain sendiri gerai berubah", target: DOMAIN },
  hostname_purged: { label: "Domain sendiri dilepas, hapus dari widget Turnstile", target: DOMAIN },
  tenant_recovery: { label: "Gerai dalam pemulihan data", target: { ...DIREKTORI, search: { tab: "direktori", status: "pemulihan" } } },
  tenant_backup_failed: { label: "Cadangan data gerai gagal", target: SINYAL },
  tenant_backup_stale: { label: "Cadangan harian terlambat", target: SINYAL },
  media_copy_failed: { label: "Salinan media dan ekspor gagal", target: SINYAL },
  media_copy_stale: { label: "Salinan media dan ekspor terlambat", target: SINYAL },
  tenant_object_unreachable: { label: "Data gerai tidak merespons", target: KONDISI },
  check_failed: { label: "Pemeriksaan otomatis gagal dijalankan", target: SINYAL },
  // `drill.konsol`: the test button on Kesehatan & Relay.
  konsol: { label: "Uji kirim dari konsol", target: SINYAL },
}

export function alertText(a: Pick<AlertGroup, "base" | "drill">): string {
  const label = ALERTS[a.base]?.label ?? "Peringatan sistem"
  return a.drill && a.base !== "konsol" ? `Uji alert: ${label}` : label
}

/** The worker takes a failed delivery off the count, so 0 = it happened, but no message arrived. */
export const alertCount = (n: number): string => (n > 0 ? `${n.toLocaleString("id-ID")} kali` : "pesan gagal dikirim")

/** Where to act. An alert about one known gerai opens that gerai. */
export function alertTarget(a: Pick<AlertGroup, "base" | "scopes">): AlertTarget {
  const only = a.scopes.length === 1 ? a.scopes[0]!.slug : null
  if (a.base.startsWith("seller_") && only) return { to: `/gerai/${only}`, action: "Buka Detail Gerai" }
  return ALERTS[a.base]?.target ?? SINYAL
}
