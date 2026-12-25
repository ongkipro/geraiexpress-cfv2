const when = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })

/** A booked pickup slot and its distance from now: `24 Des, 10.00 WIB · 1 jam 20 menit lagi` / `· lewat 5 menit`. */
export function slotText(startsAt: number, now: number): string {
  const min = Math.floor(Math.abs(startsAt - now) / 60_000)
  const [d, h, m] = [Math.floor(min / 1440), Math.floor((min % 1440) / 60), min % 60]
  const span = (d ? [d && `${d} hari`, h && `${h} jam`] : [h && `${h} jam`, m && `${m} menit`]).filter(Boolean).join(" ")
  return `${when.format(startsAt)} WIB · ${!span ? "sekarang" : startsAt > now ? `${span} lagi` : `lewat ${span}`}`
}

/** The courier's published same-day cut-off (`@gx/domain/pickup`), or what it means for a parcel issued after it. */
export function cutoffText(c: { hour: number; late: boolean }): string {
  return c.late ? `Terbit setelah pukul ${c.hour}.00. Kurir mungkin baru menjemput hari berikutnya.` : `Batas input untuk jemput hari ini: ${c.hour}.00 WIB`
}
