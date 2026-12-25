/** Parcel condition at Meja Retur, as the server stores it (`return_intakes.condition`). */
export const CONDITION: Array<[string, string]> = [["baik", "Baik"], ["penyok_rusak", "Penyok / rusak"], ["terbuka", "Terbuka"]]
export const COND_LABEL: Record<string, string> = Object.fromEntries(CONDITION)

/**
 * What to do before the box is touched. Mengantar asks an unboxing video for every damage claim (Help articles 6046101
 * and 14715380, read 2026-12-25), and it can no longer be made once the box is open.
 */
export const CONDITION_NOTICE: Record<string, string> = {
  penyok_rusak: "Jangan buka paket dulu. Rekam video saat membukanya; Mengantar mewajibkannya untuk klaim rusak.",
  terbuka: "Jangan keluarkan isinya dulu. Rekam video saat memeriksa isi paket.",
}
