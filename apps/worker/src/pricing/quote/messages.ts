// Refusal reasons shared by the quote service and the tenant object.

/** The courier does not pick up at the gerai's area and the gerai did not choose `Antar ke agen` (Anteraja has no drop-off). */
export function noPickupMessage(courierCode: string): string {
  return `Tidak tersedia: kurir tidak menjemput di wilayah gerai.${courierCode === "anteraja" ? "" : " Pemilik bisa memilih Antar ke agen di Pengaturan › Ekspedisi Aktif."}`
}

/** Refusals known before the sale (TARIF-04): the issue would answer `NO_PICKUP_SLOT` / `PICKUP_PINPOINT_REQUIRED`. */
export const SPX_NO_SLOT_MESSAGE = "SPX belum membuka jadwal jemput. Coba lagi nanti."
/** The same refusal at the issue itself: the owner's way out is a setting, not a choice on the counter screen. */
export const SPX_NO_SLOT_AT_ISSUE_MESSAGE = "SPX belum membuka jadwal jemput. Coba lagi nanti atau pilih ekspedisi lain. Pemilik bisa memilih Antar ke agen di Pengaturan › Ekspedisi Aktif."
export const POS_PINPOINT_MESSAGE = "Pos Indonesia butuh titik peta gerai. Pemilik bisa mengisinya di Pengaturan › Profil Gerai."

/** The estimate for this card's weight failed while another weight answered: nothing is known about the route. */
export const RATE_UNREAD_MESSAGE = "Tarif kurir ini belum bisa diambil. Tekan Hitung Ulang."
export const PROVIDER_UNAVAILABLE_MESSAGE = "Mengantar sedang tidak bisa dihubungi. Coba lagi sebentar lagi."
/** No rate at all, for whatever reason, as a customer of the gerai reads it (mini-site, public MCP). */
export const PUBLIC_RATES_UNAVAILABLE_MESSAGE = "Tarif belum bisa diambil. Coba lagi sebentar lagi atau tanya gerai."
/** A public list never shows the unread couriers, so it says that it is not complete. */
export const RATES_INCOMPLETE_NOTE = "Sebagian tarif ekspedisi belum bisa diambil. Coba lagi sebentar lagi untuk melihat semuanya."

/** The mini-site says it in its own words, so both read these texts from here. */
export const CARGO_TOO_LIGHT_MESSAGE = "Kargo untuk paket mulai 5 kg."
export const CARGO_BELOW_MINIMUM = "Kargo kurir ini mulai "

/**
 * The goods value both public price lists quote with (PRICE-02): the lowest one Anteraja, Pos Indonesia and SPX accept
 * (courier catalog). It never reaches the estimate and is not stored; the counter asks for the real one.
 */
export const PUBLIC_DECLARED_VALUE_IDR = 1000
const ASKS_GOODS_VALUE: Record<string, string> = { anteraja: "Anteraja", pos: "Pos Indonesia", spx: "SPX" }

/** Names only the listed couriers that will ask for the goods value at the counter; null when none is listed. */
export function goodsValueNote(courierCodes: string[]): string | null {
  const names = Object.keys(ASKS_GOODS_VALUE).filter((k) => courierCodes.includes(k)).map((k) => ASKS_GOODS_VALUE[k]!)
  return names.length ? `${new Intl.ListFormat("id-ID").format(names)} meminta nilai barang saat paket didaftarkan di kasir.` : null
}

/** What a public price leaves out (SITE-04): the gerai's own counter fee and packing are added at the counter. */
export function notIncludedNote(counterFeeIdr: number | null): string {
  return counterFeeIdr ? `Belum termasuk biaya layanan loket Rp ${counterFeeIdr.toLocaleString("id-ID")} per paket dan packing bila dipilih.` : "Belum termasuk packing bila dipilih."
}

// Pos Indonesia COD eligibility (Mengantar create-order "Pos Indonesia", DEC-238); the tenant object records a 403 refusal.
export const COD_BLOCK_TTL_MS = 24 * 3_600_000

/** Indonesian reason for a Pos Indonesia COD refusal (create-order 403 `status`), with the delivered rate vs 82 %. */
export function posCodMessage(status: string | null, deliveredRate: number | null): string {
  const rate = deliveredRate === null ? "" : ` Tingkat terkirim akun ${deliveredRate}% (minimal 82%).`
  if (status === "new_seller") return `COD Pos Indonesia belum bisa: akun Mengantar belum punya riwayat kiriman terkirim.${rate} Non-COD tetap bisa.`
  if (status === "insufficient") return `COD Pos Indonesia belum bisa: data kiriman belum cukup untuk dinilai.${rate} Non-COD tetap bisa.`
  return `COD Pos Indonesia diblokir: tingkat terkirim di bawah 82% tiga periode berturut-turut.${rate} Non-COD tetap bisa.`
}
