// Transactional email in operator words (spec 12): templates, states, error codes and what happened to one mail.
export interface MailRow { template: string; state: string; code: string | null; createdAt: number; sentAt: number | null }

export const EMAIL_TEMPLATE: Record<string, string> = {
  signup_otp: "Kode pendaftaran",
  password_reset: "Atur ulang kata sandi",
  kasir_invite: "Undangan kasir",
  email_change_otp: "Kode ganti email",
  application_status: "Keputusan pengajuan",
  security_alert: "Pemberitahuan keamanan",
  application_submitted: "Pengajuan diterima",
  admin_new_application: "Gerai baru (ke admin)",
  mengantar_key_otp: "Kode ganti API key",
}
export const emailTemplate = (id: string): string => EMAIL_TEMPLATE[id] ?? "Email lain"

const STATE: Record<string, string> = { queued: "Antre", sending: "Sedang dikirim", sent: "Diterima layanan email", failed: "Gagal", expired: "Kedaluwarsa", suppressed: "Alamat diblokir" }
const CODE: Record<string, string> = {
  E_DELIVERY_FAILED: "terpental",
  E_RECIPIENT_SUPPRESSED: "alamat ada di daftar blokir",
  E_RENDER: "isi email tidak bisa dibuat",
  E_SENDER_NOT_VERIFIED: "domain pengirim belum terverifikasi",
  E_SENDER_DOMAIN_NOT_AVAILABLE: "domain pengirim belum siap",
  E_RECIPIENT_NOT_ALLOWED: "penerima tidak diizinkan",
}

/** State and cause of a group; a code we have no words for is shown as it is. */
export function emailState(state: string, code: string | null): string {
  if (code === "SUPERSEDED") return "Digantikan email yang lebih baru"
  if (state === "suppressed" && code === "E_DELIVERY_FAILED") return "Terpental"
  const label = STATE[state] ?? "Status lain"
  const why = !code || code === "EXPIRED" || code === "E_RECIPIENT_SUPPRESSED" ? null : (CODE[code] ?? code)
  return why ? `${label}: ${why}` : label
}

/** Red for a mail nobody received, neutral for one withdrawn on purpose. */
export const emailLost = (state: string, code: string | null): boolean => state === "failed" || state === "suppressed" || (state === "expired" && code !== "SUPERSEDED")

const wib = (ms: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("id-ID", { ...o, timeZone: "Asia/Jakarta" }).format(ms)
const at = (ms: number, now: number) => {
  const date = (t: number) => wib(t, { day: "numeric", month: "long", year: "numeric" })
  return `${date(ms) === date(now) ? "" : `${date(ms)} `}pukul ${wib(ms, { hour: "2-digit", minute: "2-digit" })} WIB`
}

/** What to tell the person who asks for one mail. */
export function emailOutcome(r: MailRow, now: number): string {
  if (r.state === "sent") return `Diterima layanan email ${at(r.sentAt ?? r.createdAt, now)}. Minta cek folder spam.`
  if (r.code === "SUPERSEDED") return "Digantikan email yang lebih baru"
  if (r.state === "expired") return "Kedaluwarsa sebelum terkirim"
  if (r.state === "suppressed") return r.code === "E_DELIVERY_FAILED" ? "Terpental, alamat lalu diblokir" : "Tidak dikirim karena alamat diblokir"
  if (r.state === "failed") return emailState(r.state, r.code)
  return "Masih menunggu dikirim"
}
