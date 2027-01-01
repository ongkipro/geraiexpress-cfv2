// `geraiexpress.com/status` (TASK-868, DEC-380): what works now, the version and what changed, for anyone.
// The state is read from what the platform already measures: per-minute call counters and the operator alerts. The
// answer holds no gerai, count, host or alert text, only one word per service.
import { apiGroup, type ApiGroup } from "../admin/audit/public-api"
import { DEMO_TENANT_ID } from "../demo/constants"
import type { IconName } from "./icons"

export type ServiceState = "normal" | "terganggu" | "tidak_terbaca"
export interface Service { icon: IconName; name: string; state: ServiceState }

const WINDOW_MIN = 30
/** A service is disturbed when at least this many calls failed in the window and they are half of all calls or more. */
const FAILED_MIN = 3
/** An operator alert is repeated every 30 minutes while its cause lasts; the check runs every 5. */
const ALERT_MS = 40 * 60_000

export async function serviceStatus(db: D1Database, now: number): Promise<Service[]> {
  const read = await Promise.all([
    db
      .prepare("SELECT route, SUM(count) AS n, SUM(CASE WHEN outcome IN ('timeout','error') THEN count ELSE 0 END) AS bad FROM public_api_events INDEXED BY public_api_events_minute WHERE minute >= ? AND tenant_id != ? GROUP BY route")
      .bind(Math.floor(now / 60_000) - WINDOW_MIN, DEMO_TENANT_ID)
      .all<{ route: string; n: number; bad: number }>(),
    db.prepare("SELECT alert_key FROM alert_state WHERE alert_key IN ('relay_down','email_failure_rate') AND last_sent_at >= ?").bind(now - ALERT_MS).all<{ alert_key: string }>(),
  ]).catch(() => null)
  const calls = (...groups: ApiGroup[]): ServiceState => {
    if (!read) return "tidak_terbaca"
    const rows = read[0].results.filter((r) => groups.includes(apiGroup(r.route)))
    const [n, bad] = rows.reduce(([a, b], r) => [a + r.n, b + r.bad], [0, 0])
    return bad >= FAILED_MIN && bad * 2 >= n ? "terganggu" : "normal"
  }
  const alert = (key: string): ServiceState => (!read ? "tidak_terbaca" : read[1].results.some((r) => r.alert_key === key) ? "terganggu" : "normal")
  return [
    // This page, the workspace and the sign-in share one Worker and one database: when it cannot be read, they stop too.
    { icon: "monitor", name: "Aplikasi gerai", state: read ? "normal" : "terganggu" },
    { icon: "percent", name: "Cek ongkir", state: calls("ongkir") },
    { icon: "print", name: "Buat kiriman dan resi", state: calls("buat_kiriman", "bayar") },
    { icon: "truck", name: "Status paket", state: calls("status_paket") },
    { icon: "mail", name: "Email dan kode masuk", state: alert("email_failure_rate") },
    { icon: "store", name: "Pendaftaran gerai baru", state: alert("relay_down") },
  ]
}

export type UpdateKind = "Baru" | "Lebih baik" | "Diperbaiki"
/**
 * Newest first; one entry per release day, in words a gerai uses, only what a gerai or its customer can notice. No gerai,
 * no numbers of others, no security detail. The first date is the public version, so a release that people notice adds
 * its line here (docs/WORKFLOW.md §8).
 */
export const UPDATES: Array<{ date: string; items: Array<[UpdateKind, string]> }> = [
  {
    date: "2027-01-01",
    items: [
      ["Baru", "Pengaturan Situs Gerai: warna, foto, jam buka, layanan, dan tanya jawab diatur sendiri."],
      ["Baru", "Tautan Google Maps atau Profil Bisnis bisa dipasang di situs gerai, tidak wajib."],
      ["Lebih baik", "Halaman depan situs gerai menampilkan alamat, Cek Ongkir, dan Cek Resi lebih jelas."],
      ["Lebih baik", "Cek Ongkir di situs gerai cukup memilih kecamatan tujuan."],
      ["Lebih baik", "Ketik 3 huruf, semua kecamatan yang berawalan sama langsung muncul."],
      ["Lebih baik", "Kasir dan pengaturan hanya menampilkan ekspedisi yang melayani rute atau titik jemput Anda."],
      ["Baru", "Beranda menampilkan daftar langkah akun Mengantar yang belum lengkap."],
      ["Lebih baik", "Judul dan deskripsi situs gerai di Google memakai nama, kecamatan, dan kota gerai Anda."],
      ["Lebih baik", "Kirim dari Rumah kini dinyalakan sendiri oleh pemilik di Pengaturan › Situs Gerai."],
      ["Baru", "Hubungi Bantuan lewat WhatsApp langsung menyebut nama gerai dan INV yang bermasalah."],
      ["Baru", "Lonceng memberi kabar saat tidak ada lagi kiriman yang menunggu saldo."],
      ["Lebih baik", "Nama wilayah ketemu walau spasinya beda, misalnya gunungkidul."],
      ["Baru", "Tombol Panduan di dashboard membuka panduan halaman yang sedang dibuka, lengkap dengan Chat WhatsApp."],
      ["Baru", "Gerai bisa tampil di halaman Gerai Terdekat. Nyalakan di Pengaturan › Situs Gerai."],
      ["Lebih baik", "Setiap kolom di situs gerai memberi contoh isian."],
      ["Lebih baik", "Ekspedisi yang dipilih di Kasir diberi stempel Dipilih di bawah harganya."],
    ],
  },
  {
    date: "2026-12-31",
    items: [
      ["Baru", "Halaman status layanan dan catatan pembaruan."],
      ["Baru", "Panduan lengkap bergambar, satu halaman untuk tiap pekerjaan."],
      ["Baru", "Langkah mengaktifkan akun Mengantar tampil saat pertama masuk."],
      ["Baru", "Akun demo kini berisi contoh tiket, dan datanya selalu terbaru."],
      ["Lebih baik", "Diskon ongkir mengikuti diskon akun Mengantar gerai Anda."],
      ["Lebih baik", "Ekspedisi yang tidak melayani titik jemput Anda kini diberi keterangan."],
      ["Lebih baik", "Email dari kami lebih ringkas dan mudah dibaca."],
      ["Lebih baik", "Simulasi Kasir memakai contoh resi dan struk seperti cetakan aslinya."],
      ["Diperbaiki", "Tombol Laba pemilik kini juga menyembunyikan modal di Ringkasan Kasir."],
      ["Diperbaiki", "Diskon SAP yang terbaca terlalu kecil."],
    ],
  },
  {
    date: "2026-12-30",
    items: [
      ["Baru", "Pilih kecamatan, lalu kelurahan dan kode pos muncul sendiri."],
      ["Baru", "Jam jemput utama di Pengaturan › Ekspedisi."],
      ["Baru", "Pilihan periode dan unduh CSV di Keuangan."],
      ["Lebih baik", "Harga ekspedisi di Cek Ongkir lebih jelas dan sejajar."],
      ["Lebih baik", "Menu dan tombol bayar tetap terlihat saat layar digulir."],
    ],
  },
]
export const VERSION = UPDATES[0]!.date.replaceAll("-", ".")
