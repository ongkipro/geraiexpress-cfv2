import { connectWaitText, type ConnectWait } from "../../../lib/connect-wait"
import { KYC_LABEL } from "../../../lib/status"

// Pengaturan › Mengantar (PR-02b, visual 08 §2): Mengantar account status, seller key sync (for Partner sellers who
// regenerated their own key in Seller Web), BYOK paste-your-own-key fallback, manual polling, and optional real-time
// Webhook setup (gradual per-account rollout in Mengantar production).
export interface Settings {
  webhookUrl: string | null
  webhookState: "unconfigured" | "awaiting_seller_setup" | "active" | "secret_mismatch" | "paused" | null
  hasSecret: boolean
  lastEventAt: number | null
  lastFailureAt: number | null
  lastPolledAt: number | null
  lastSyncStatus: string | null
  onboardingState: string | null
  sellerId: string | null
  sellerEmail?: string | null
  /** The number registered on the seller account (the pickup contact's). */
  sellerPhone?: string | null
  /** Set while the account is not connected yet. */
  connectWait?: ConnectWait | null
  environment: "sandbox" | "production" | null
  keyVersion?: number
  rotationState?: "idle" | "in_flight" | "unknown"
  lastErrorCode?: string | null
  canSyncKey?: boolean
  canManualPoll?: boolean
  /** DEC-271: Mengantar sends this gerai's statuses to the GeraiExpress partner webhook (nothing to set up). */
  partnerWebhook?: boolean
  /** Mengantar refused the seller phone or email; the owner corrects it here. */
  correction?: { field: "phone" | "email"; phone: string } | null
  verification?: {
    kycStatus: "unverified" | "pending" | "verified" | "rejected" | null
    emailVerified: boolean | null
    phoneVerified: boolean | null
    active: boolean | null
    checkedAt: number
  } | null
  /** Mengantar's last answers about the receiver score; null or absent = nothing to show. */
  receiverScore?: ScoreAccess | null
}

export type ScoreAccess = "active" | "limited" | "forbidden" | "unknown"
export const SCORE_LABEL: Record<ScoreAccess, string> = { active: "Aktif", limited: "Batas hari ini habis", forbidden: "Belum aktif", unknown: "Belum dicek" }

// The way back runs through the Super Admin console, so the owner is sent to GeraiExpress, not to Mengantar.
export const RESTRICTED_HELP = "Mengantar menonaktifkan akun atau API key gerai ini, jadi kiriman baru tidak bisa dibuat. Hubungi bantuan@geraiexpress.com; tim kami mengurusnya dengan Mengantar."

/** One line for the account cell: KYC outcome, then what is still unverified (email, HP). */
export function verificationLine(v: NonNullable<Settings["verification"]>): string {
  const missing = [v.emailVerified === false ? "email" : null, v.phoneVerified === false ? "nomor HP" : null].filter(Boolean)
  const kyc = v.kycStatus ? KYC_LABEL[v.kycStatus] : "Status belum tersedia"
  return missing.length ? `${kyc} · ${missing.join(" dan ")} belum diverifikasi` : kyc
}

export type SyncKeyResponse = {
  result:
    | { state: "synced"; changed: boolean; keyVersion: number; webhookSecretReset: boolean }
    | { state: "restricted"; code: string }
    | { state: "failed"; code: string; retryAfterSeconds?: number }
  settings: Settings
}

export type PollResponse = {
  polled: number
  changed: number
  failed: number
  settings: Settings
}

/** Key-read refusals a retry cannot change (the server's codes; never shown to the owner). */
export const SYNC_NEEDS_SUPPORT = new Set(["SELLER_NOT_FOUND", "UNAUTHORIZED", "INVALID_TIMESTAMP", "IP_NOT_ALLOWED"])

export function statusMeta(data: Settings | null): { label: string; tone: "safe" | "warn" | "danger" | "muted"; help: string } {
  if (!data) return { label: "Belum diatur", tone: "muted", help: "Hubungkan akun Mengantar terlebih dahulu." }
  if (data.onboardingState === "provider_restricted") {
    return {
      label: "Dibatasi Mengantar",
      tone: "danger",
      help: RESTRICTED_HELP,
    }
  }
  if (data.onboardingState === "existing_account_required") {
    return {
      label: "Perlu API key sendiri",
      tone: "warn",
      help: "Email gerai sudah terdaftar di Mengantar. Tempel API key akun Mengantar Anda di bawah agar gerai langsung aktif.",
    }
  }
  if (data.rotationState && data.rotationState !== "idle") {
    return {
      label: "Rotasi kunci berjalan",
      tone: "warn",
      help: "Kunci API Mengantar sedang diperbarui. Penerbitan resi dijeda sebentar sampai selesai.",
    }
  }
  if (data.verification?.active === false) {
    return {
      label: "Dinonaktifkan Mengantar",
      tone: "danger",
      help: RESTRICTED_HELP,
    }
  }
  if (data.partnerWebhook) {
    if (data.webhookState === "paused") {
      return {
        label: "Kabar status terlambat",
        tone: "warn",
        help: "Kabar terbaru dari Mengantar belum masuk. Status kiriman tetap kami periksa berkala setiap jam.",
      }
    }
    return {
      label: "Status otomatis aktif",
      tone: "safe",
      help: "Akun Mengantar aktif untuk cek ongkir dan cetak resi. Mengantar mengirim kabar status kiriman langsung ke GeraiExpress, jadi tidak ada webhook yang perlu Anda atur.",
    }
  }
  if (data.webhookState === "active") {
    return { label: "Webhook aktif", tone: "safe", help: "Akun Mengantar aktif dan status kiriman diperbarui otomatis begitu Mengantar mengirim kabar." }
  }
  if (data.webhookState === "secret_mismatch") {
    return {
      label: "Webhook Secret tidak cocok",
      tone: "danger",
      help: "Kabar webhook dari Mengantar ditolak karena Webhook Secret berbeda (misalnya setelah API key diganti). Salin ulang secret terbaru dari Mengantar lalu simpan di bawah.",
    }
  }
  if (data.webhookState === "paused") {
    return {
      label: "Webhook dijeda Mengantar",
      tone: "danger",
      help: "Mengantar menjeda pengiriman webhook. Aktifkan kembali di Mengantar › Pengaturan › Integrasi (tab Webhook). Status kiriman tetap kami periksa berkala setiap jam.",
    }
  }
  if (data.correction) {
    return {
      label: "Data perlu diperbaiki",
      tone: "danger",
      help: `Mengantar menolak ${data.correction.field === "phone" ? "nomor HP" : "email"} yang didaftarkan, jadi pengiriman belum bisa dibuat. Perbaiki datanya di bawah.`,
    }
  }
  if (data.onboardingState === "registration_unknown" || data.onboardingState === "registration_pending") {
    const wait = data.connectWait ?? "retrying"
    return {
      label: wait === "retrying" ? "Sedang dihubungkan" : wait === "daily_limit" ? "Menunggu kuota" : "Belum terhubung",
      tone: "warn",
      help: connectWaitText(wait),
    }
  }
  const connected = data.onboardingState === "connected" || data.onboardingState === "byok_connected"
  if (connected) {
    return {
      label: "Sinkron otomatis aktif",
      tone: "safe",
      help: "Akun Mengantar aktif untuk cek ongkir dan cetak resi. Status kiriman diperbarui otomatis secara berkala setiap jam (plus tombol Sinkronkan Status di tiap INV) — Anda tidak perlu mengatur webhook.",
    }
  }
  return { label: "Belum terhubung", tone: "muted", help: "Hubungkan akun Mengantar terlebih dahulu." }
}

export const fmt = (ms: number | null) =>
  ms ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms) + " WIB" : "—"

export const rp = (n: number) => `${n < 0 ? "-" : ""}Rp ${Math.abs(n).toLocaleString("id-ID")}`

export interface BalanceSummary {
  balance: number | null
  safeBalance: number | null
  reserve: number
  unpaidHold: { count: number; amount: number | null }
  lastSyncAt: number | null
}

export function nextStepMeta(data: Settings, bal: BalanceSummary | null, currentBalance: number | null): string {
  const connected = data.onboardingState === "connected" || data.onboardingState === "byok_connected"
  if (data.onboardingState === "provider_restricted" || data.verification?.active === false) {
    return "Hubungi bantuan@geraiexpress.com agar tim kami membantu mengurus pembatasan dengan Mengantar."
  }
  if (data.correction) {
    return `Perbaiki ${data.correction.field === "phone" ? "nomor HP" : "email"} akun Mengantar di formulir di bawah lalu simpan.`
  }
  if (data.onboardingState === "existing_account_required") {
    return "Ikuti 4 langkah di bawah untuk menyalin API Key dari akun Mengantar Anda, lalu tekan Hubungkan Akun."
  }
  if (data.rotationState && data.rotationState !== "idle") {
    return "Tunggu sebentar sampai pembaruan kunci selesai sebelum menerbitkan resi baru."
  }
  if (data.onboardingState === "registration_unknown" || data.onboardingState === "registration_pending") {
    return connectWaitText(data.connectWait ?? "retrying")
  }
  if (data.webhookState === "secret_mismatch") {
    return "Salin ulang Webhook Secret terbaru dari Mengantar lalu simpan di bagian Webhook di bawah."
  }
  if (data.webhookState === "paused") {
    return "Aktifkan kembali Webhook di Seller Web Mengantar bila ingin kabar langsung; sementara ini status tetap diperiksa tiap jam."
  }
  if (!connected) {
    return "Hubungkan akun Mengantar terlebih dahulu agar gerai bisa cek ongkir dan menerbitkan resi."
  }
  if (bal && bal.unpaidHold.count > 0) {
    return `Top-up saldo di Seller Web Mengantar, lalu tekan Cek Saldo dan lanjutkan ${bal.unpaidHold.count} kiriman yang menunggu saldo.`
  }
  if (currentBalance === null) {
    return "Tekan Cek Saldo untuk membaca sisa saldo Mengantar terbaru Anda."
  }
  return "Tidak ada tindakan yang diperlukan. Top-up saldo atau cairkan COD kapan saja di Seller Web Mengantar."
}
