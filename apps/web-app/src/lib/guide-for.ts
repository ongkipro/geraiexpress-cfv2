// The guide of `geraiexpress.com/panduan/<id>` that explains a workspace page. First match wins.
const GUIDES: Array<[path: RegExp, guide: string, tab?: string]> = [
  [/^\/$/, "mengenal"],
  [/^\/kasir\/multi/, "massal"],
  [/^\/kasir\/cek-cepat/, "cek-ongkir"],
  [/^\/kasir\/cek-resi/, "cek-resi"],
  [/^\/kasir\/shift/, "shift-kas"],
  [/^\/kasir/, "kirim"],
  [/^\/kiriman\/cetak-massal/, "cetak-massal"],
  [/^\/kiriman\/massal/, "massal"],
  [/^\/kiriman\/pickup/, "pickup"],
  [/^\/kiriman$/, "pickup", "pickup"],
  [/^\/kiriman$/, "retur", "retur"],
  [/^\/kiriman$/, "kendala", "kendala"],
  [/^\/kiriman\/./, "bayar-batal"],
  [/^\/kiriman/, "lacak"],
  [/^\/tiket/, "tiket"],
  [/^\/kontak\/pengirim/, "pengirim-baru"],
  [/^\/kontak/, "kontak-penerima"],
  [/^\/keuangan/, "keuangan"],
  [/^\/pengaturan\/mini-site/, "situs-gerai"],
  [/^\/pengaturan\/ekspedisi/, "ekspedisi-aktif"],
  [/^\/pengaturan\/printer/, "cetak"],
  [/^\/pengaturan\/label-privasi/, "privasi-label"],
  [/^\/pengaturan\/packing/, "packing"],
  [/^\/pengaturan\/mengantar/, "aktifkan-mengantar"],
  [/^\/pengaturan/, "persiapan"],
  [/^\/akun/, "keamanan-akun"],
  [/^\/notifikasi/, "notifikasi"],
]

export const GUIDE_IDS = [...new Set(GUIDES.map(([, id]) => id))]

export const guideFor = (path: string, tab?: string): string | null => GUIDES.find(([re, , t]) => re.test(path) && (!t || t === tab))?.[1] ?? null
