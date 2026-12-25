// Refusal reasons shared by the quote service and the tenant object.

/** The courier does not pick up at the gerai's area and the gerai did not choose `Antar ke agen` (Anteraja has no drop-off). */
export function noPickupMessage(courierCode: string): string {
  return `Tidak tersedia: kurir tidak menjemput di wilayah gerai.${courierCode === "anteraja" ? "" : " Pemilik bisa memilih Antar ke agen di Pengaturan › Ekspedisi Aktif."}`
}

/** Refusals known before the sale (TARIF-04): the issue would answer `NO_PICKUP_SLOT` / `PICKUP_PINPOINT_REQUIRED`. */
export const SPX_NO_SLOT_MESSAGE = "SPX belum membuka jadwal jemput. Coba lagi nanti."
export const POS_PINPOINT_MESSAGE = "Pos Indonesia butuh titik peta gerai. Pemilik bisa mengisinya di Pengaturan › Profil Gerai."

// Pos Indonesia COD eligibility (Mengantar create-order "Pos Indonesia", DEC-238); the tenant object records a 403 refusal.
export const COD_BLOCK_TTL_MS = 24 * 3_600_000

/** Indonesian reason for a Pos Indonesia COD refusal (create-order 403 `status`), with the delivered rate vs 82 %. */
export function posCodMessage(status: string | null, deliveredRate: number | null): string {
  const rate = deliveredRate === null ? "" : ` Tingkat terkirim akun ${deliveredRate}% (minimal 82%).`
  if (status === "new_seller") return `COD Pos Indonesia belum bisa: akun Mengantar belum punya riwayat kiriman terkirim.${rate} Non-COD tetap bisa.`
  if (status === "insufficient") return `COD Pos Indonesia belum bisa: data kiriman belum cukup untuk dinilai.${rate} Non-COD tetap bisa.`
  return `COD Pos Indonesia diblokir: tingkat terkirim di bawah 82% tiga periode berturut-turut.${rate} Non-COD tetap bisa.`
}
