import { pickupTime } from "../../../lib/utils"

/** A booked pickup slot and its distance from now: `Kam, 24 Des 10.00 WIB · 1 jam 20 menit lagi` / `· lewat 5 menit`. */
export function slotText(startsAt: number, now: number): string {
  const min = Math.floor(Math.abs(startsAt - now) / 60_000)
  const [d, h, m] = [Math.floor(min / 1440), Math.floor((min % 1440) / 60), min % 60]
  const span = (d ? [d && `${d} hari`, h && `${h} jam`] : [h && `${h} jam`, m && `${m} menit`]).filter(Boolean).join(" ")
  return `${pickupTime(startsAt)} · ${!span ? "sekarang" : startsAt > now ? `${span} lagi` : `lewat ${span}`}`
}

/** The courier's published same-day cut-off (`@gx/domain/pickup`), or what it means for a parcel issued after it. */
export function cutoffText(c: { hour: number; late: boolean }): string {
  return c.late ? `Terbit setelah ${c.hour}.00 WIB. Kurir mungkin baru datang hari berikutnya.` : `Batas jemput hari ini: ${c.hour}.00 WIB`
}

/** Anteraja has no agent drop-off (spec 04 §1.6). */
export const hasAgent = (courier: string) => courier !== "anteraja"

/** What to do with a parcel that was not collected: nothing here books again (spec 04 §1.6). */
export const missedHelp = (courier: string) =>
  `Jemput ulang tidak bisa dipesan dari sini. Buat tiket pickup di Mengantar${hasAgent(courier) ? ", atau antar sendiri ke agen: pindai paketnya, lalu pilih Diantar Sendiri ke Agen." : "."}`
