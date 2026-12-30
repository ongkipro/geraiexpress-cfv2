import { messageTime } from "../tiket/model"

const year = new Intl.DateTimeFormat("en-CA", { year: "numeric", timeZone: "Asia/Jakarta" })
/** `18 Des, 09.12` in WIB; with the year when it is not the current one (a chosen period can reach into last year). */
export const when = (ms: number | null, now = Date.now()) =>
  ms ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", ...(year.format(ms) === year.format(now) ? {} : { year: "numeric" as const }), hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms) : "—"

/** A clock time, not an age: an age stops being true while the page stays open. */
export const syncedLabel = (at: number | null, now: number) => (at ? `Sinkron terakhir ${messageTime(at, now)} WIB` : "Belum pernah sinkron")

/** Advice for parcels that wait for the Mengantar balance, by the same rule as Pengaturan › Mengantar (DEC-352). The held
 *  sum also counts COD parcels, which a sync does not pay: a balance that covers it promises no resi. */
export const heldAdvice = (balance: number | null, held: number | null) =>
  balance !== null && held !== null && balance >= held
    ? "Saldo cukup. Tekan Sinkronkan Sekarang untuk melanjutkan kiriman yang tertahan."
    : "Isi saldo di aplikasi Mengantar, lalu tekan Sinkronkan Sekarang — resinya diterbitkan otomatis."

export interface SyncAnswer { newRows: number; error: string | null; keyRejected?: boolean }
/** What a manual sync tells the owner. `key`: trying again does not help, the API key needs a look. */
export function syncMessage(r: SyncAnswer): { tone: "safe" | "danger"; text: string; key?: boolean } {
  if (r.keyRejected) return { tone: "danger", key: true, text: "Mengantar menolak API key gerai. Periksa API key dan izin Check balance di Pengaturan › Mengantar." }
  if (r.error === "NO_KEY") return { tone: "danger", key: true, text: "Gerai belum terhubung ke Mengantar, atau API key sedang diganti. Periksa Pengaturan › Mengantar." }
  if (r.error) return { tone: "danger", text: "Mengantar belum bisa dihubungi. Coba lagi sebentar lagi." }
  return { tone: "safe", text: `Sinkron selesai: ${r.newRows} mutasi baru.` }
}
