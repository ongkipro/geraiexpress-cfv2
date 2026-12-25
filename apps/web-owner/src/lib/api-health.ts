// `GET /sistem/api-mengantar`: calls of all gerai to Mengantar's Public API, by outcome.
export interface ApiCounts { total: number; ok: number; timeout: number; error: number; refused: number; ip: number; limited: number; rejected: number }
export interface ApiHealth {
  hour: ApiCounts
  day: ApiCounts
  groups: Array<{ group: string; hour: ApiCounts; day: ApiCounts }>
  refused: Array<{ slug: string; name: string; hour: number; day: number }>
}
/** Below this a percentage says more about chance than about Mengantar. */
export const MIN_CALLS = 20

/** No answer or a 5xx: the only two outcomes that point at Mengantar itself. */
export const failedCalls = (c: ApiCounts): number => c.timeout + c.error

/** `98,7%`, rounded down so one failed call never reads as 100%; null under the minimum sample. */
export function answeredText(c: ApiCounts): string | null {
  if (c.total < MIN_CALLS) return null
  return `${(Math.floor(((c.total - failedCalls(c)) * 1000) / c.total) / 10).toLocaleString("id-ID")}%`
}

export const API_GROUP_LABEL: Record<string, string> = {
  ongkir: "Cek ongkir",
  buat_kiriman: "Buat kiriman",
  bayar: "Bayar kiriman",
  status_paket: "Status paket",
  tiket: "Tiket",
  keuangan: "Keuangan",
  wilayah_gerai: "Wilayah & alamat gerai",
  lainnya: "Lainnya",
}
