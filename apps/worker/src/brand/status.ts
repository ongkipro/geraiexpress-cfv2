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

export type UpdateKind = "Baru" | "Lebih Baik" | "Diperbaiki"
/**
 * Newest first; one entry per release day. Only the few points a gerai or its customer notices most, at most five of at
 * most 70 characters each (owner, DEC-406); the full list stays in BUILD-LOG.md. No gerai, no numbers of others, no
 * security detail. The third part is the page that explains it. The first date is the public version
 * (docs/WORKFLOW.md §8).
 */
export const UPDATES: Array<{ date: string; items: Array<[UpdateKind, string, string?]> }> = [
  {
    date: "2027-01-02",
    items: [
      ["Baru", "Label resi baru, alamat penerima lebih mudah dibaca.", "/panduan/cetak"],
      ["Baru", "Daftar gerai mitra per kota.", "/mitra"],
      ["Baru", "Gerai tanpa logo otomatis memakai logo bawaan."],
      ["Lebih Baik", "Email kode dan undangan lebih singkat dan jelas."],
    ],
  },
  {
    date: "2027-01-01",
    items: [
      ["Baru", "Atur sendiri warna, foto, dan jam buka situs gerai.", "/panduan/situs-gerai"],
      ["Baru", "Siapa saja bisa cek ongkir antar kecamatan di situs ini.", "/cek-ongkir"],
      ["Baru", "Gerai Anda bisa tampil di Gerai Terdekat.", "https://geraimitra.com/"],
      ["Baru", "Tombol Panduan dan Chat WhatsApp di dashboard.", "/panduan"],
      ["Lebih Baik", "Kasir hanya menampilkan ekspedisi yang melayani rutenya.", "/panduan/kirim"],
    ],
  },
  {
    date: "2026-12-31",
    items: [
      ["Baru", "Panduan bergambar untuk tiap pekerjaan.", "/panduan"],
      ["Baru", "Langkah mengaktifkan akun Mengantar.", "/panduan/aktifkan-mengantar"],
      ["Lebih Baik", "Diskon ongkir mengikuti akun Mengantar Anda."],
      ["Diperbaiki", "Diskon SAP kini terbaca benar."],
    ],
  },
  {
    date: "2026-12-30",
    items: [
      ["Baru", "Cari kecamatan tujuan dari tiga huruf.", "/panduan/cek-ongkir"],
      ["Baru", "Jam jemput utama bisa diatur.", "/panduan/pickup"],
      ["Baru", "Unduh laporan keuangan ke CSV.", "/panduan/keuangan"],
    ],
  },
]
export const VERSION = UPDATES[0]!.date.replaceAll("-", ".")
