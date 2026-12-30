// What Mengantar says about a gerai's seller account, in operator words (Direktori and Detail Gerai).
export const KYC: Record<string, string> = { verified: "Terverifikasi", pending: "Ditinjau Mengantar", unverified: "Belum diverifikasi", rejected: "Ditolak" }

// Partner API "What to do" (Partner docs v2.0.0, Errors), in operator words. Unknown codes fall back to the raw code.
const ERROR_HINT: Record<string, string> = {
  EMAIL_ALREADY_REGISTERED: "Email sudah punya akun Mengantar. Minta pemilik menempelkan API key sendiri.",
  PHONE_NOT_ALLOWED: "Nomor HP penanggung jawab diblokir Mengantar. Minta pemilik mengganti nomornya di Pengaturan › Mengantar, atau menghubungi Mengantar.",
  INVALID_PHONE: "Nomor HP penanggung jawab ditolak. Minta pemilik memperbaikinya di Pengaturan › Mengantar.",
  INVALID_EMAIL: "Email seller ditolak. Minta pemilik memperbaikinya di Pengaturan › Mengantar.",
  EMAIL_NOT_ALLOWED: "Email ini tidak bisa dipakai untuk akun Mengantar. Minta pemilik memakai email lain di Pengaturan › Mengantar.",
  INVALID_NAME: "Nama gerai ditolak. Minta pemilik mengubahnya di Pengaturan › Profil Gerai; setelah disimpan, sistem mencoba lagi otomatis.",
  MISSING_FIELDS: "Data pendaftaran tidak lengkap. Perbaiki datanya sebelum mengulang.",
  DAILY_REGISTRATION_LIMIT: "Kuota pendaftaran harian habis. Ulangi setelah pukul 00.00 WIB.",
  RATE_LIMITED: "Batas permintaan per menit tercapai. Ulangi sebentar lagi.",
  SELLER_DEACTIVATED: "Akun seller dinonaktifkan Mengantar. Hubungi tim Mengantar; setelah dipulihkan, tekan Ambil Ulang API Key.",
  API_KEY_DISABLED: "API key seller dimatikan Mengantar. Hubungi tim Mengantar; setelah dipulihkan, tekan Ambil Ulang API Key.",
  SELLER_NOT_FOUND: "Seller tidak ditemukan di akun partner kita. Periksa Seller ID.",
  SELLER_STATUS_UNKNOWN: "Daftar seller Mengantar belum memastikan akun ini. Coba lagi nanti atau tanyakan ke tim Mengantar.",
  KEY_PROVISIONING_FAILED: "Seller sudah dibuat tetapi kunci belum terbit. Ulangi pendaftaran untuk mengambil kuncinya.",
  NOT_FOUND_ON_READBACK: "Mengantar belum membuat seller ini. Ulangi pendaftaran.",
  IP_NOT_ALLOWED: "IP server tidak ada di allowlist Mengantar. Periksa relay.",
  UNAUTHORIZED: "Partner ID atau secret ditolak. Periksa Integrasi Mengantar.",
  INVALID_TIMESTAMP: "Jam server ditolak Mengantar. Periksa sinkronisasi jam.",
}
// The Partner's own refusal is matched by its ending: a browser bundle never names a partner credential or code (spec 05 §4).
export const errorHint = (code: string) => ERROR_HINT[code] ?? (code.startsWith("relay_") ? "Ditolak relay GeraiExpress sebelum sampai ke Mengantar. Periksa relay di Sistem & Audit › Integrasi Mengantar." : null) ?? (/^HTTP_3\d\d$/.test(code) ? "Host Partner API dialihkan (redirect). Periksa origin relay di Sistem & Audit › Integrasi Mengantar." : null) ?? (code.endsWith("_DEACTIVATED") ? "Akses Partner API GeraiExpress dinonaktifkan. Jangan mengulang; hubungi tim Mengantar." : null)

/** The daily read runs once a day; older than two days it no longer describes today. */
const STALE_MS = 48 * 3_600_000

export interface SellerState {
  onboarding_state: string | null
  last_error_code: string | null
  seller_kyc_status: string | null
  seller_active: number | null
  seller_checked_at: number | null
}

/**
 * Second line under the connection badge. NULL is "not known", never "not verified"; an own account is not read at
 * all; `readAt` names when an old answer was read.
 */
export function sellerLine(g: SellerState, now: number): { text: string; readAt?: number; note?: string } | null {
  if (g.onboarding_state === "byok_connected") return { text: "Tidak dibaca (akun sendiri)" }
  if (g.onboarding_state === "connected") {
    const text = g.seller_active === 0 ? "Dinonaktifkan Mengantar" : `Verifikasi: ${KYC[g.seller_kyc_status ?? ""] ?? "Belum tersedia"}`
    return g.seller_checked_at !== null && now - g.seller_checked_at > STALE_MS ? { text, readAt: g.seller_checked_at } : { text }
  }
  const text = (g.last_error_code ? errorHint(g.last_error_code) : null) ?? (g.seller_kyc_status ? `Verifikasi: ${KYC[g.seller_kyc_status] ?? "Belum tersedia"}` : null)
  // The daily read skips a restricted seller, so what is stored is from before.
  if (g.onboarding_state === "provider_restricted") return { text: text ?? "Verifikasi: Belum tersedia", ...(g.seller_checked_at !== null ? { note: "Terakhir dibaca sebelum dibatasi" } : {}) }
  return text ? { text } : null
}
