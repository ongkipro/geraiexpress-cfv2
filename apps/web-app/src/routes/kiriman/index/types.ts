import { lazy, useSyncExternalStore } from "react"

// `Kiriman` (visual 06 §1, visual 07 `/kiriman`, DEC-213/220): tabs with counts → search + period + courier + print
// filters → table (cards under 768 px) with `Pembayaran` and the `Tandai Lunas` row action. Specialist tabs
// (Pickup, Kendala, Retur, Draf QR) list their INVs here; their own screens arrive with their tasks.
export interface Row {
  slug: string
  created_at: number
  courier_code: string
  service_code: string
  awb_number: string | null
  print_count: number
  sender: string | null
  sender_brand: string | null
  recipient: string | null
  recipient_area: string | null
  cod_fee_mode: string
  counter_due_idr: number
  cod_collection_total_idr: number
  counter_payment_status: string
  counter_payment_method: string | null
  status: string
  dispatch_state: string
  /** Refused by the courier: it can only be cancelled, never paid at the counter. */
  courier_refused: number
  /** The courier's newest event says the pickup failed and the parcel is still here (spec 04 §1). */
  pickup_failed_at?: number | null
  /** 1 = counts in Beranda and Keuangan; only then is the profit shown. */
  is_issued?: number
  estimated_margin_idr?: number | null
  /** Set only on a mini-site pre-booking the counter has not saved yet: no amount, no payment, no INV page. */
  booking_expires_at?: number | null
  booking_claimed_at?: number | null
  booking_weight_gram?: number | null
}
export type Tab = "semua" | "belum-dibayar" | "draf-qr" | "menunggu-saldo" | "pickup" | "kendala" | "retur"
export interface ListResp { items: Row[]; nextCursor: string | null; counts: Record<Tab, number>; total: number; page: number; pageSize: number; totalPages: number }

// DEC-241: the list keeps only its four status filters; Pickup, Meja Retur and Kendala are workstations of their own
// (sidebar sub-tree under Kiriman), still served on `?tab=` so links and bookmarks keep working.
export const EMPTY_BODY: Partial<Record<Tab, string>> = {
  "belum-dibayar": "Kiriman yang belum dibayar di loket akan muncul di sini.",
  "draf-qr": "Draf dari pemesanan QR pelanggan akan muncul di sini sebelum diproses di loket.",
  "menunggu-saldo": "Kiriman Non-COD yang tertahan karena saldo Mengantar belum cukup akan muncul di sini. Kiriman COD tidak memakai saldo.",
}
export const TABS: Array<{ id: Tab; label: string }> = [
  { id: "semua", label: "Semua" },
  { id: "belum-dibayar", label: "Belum Dibayar" },
  { id: "draf-qr", label: "Draf QR" },
  { id: "menunggu-saldo", label: "Menunggu Saldo" },
]
export const STATION: Partial<Record<Tab, { title: string; description: string }>> = {
  pickup: { title: "Pickup & Surat Jalan", description: "Kelompokkan paket per ekspedisi, cetak surat jalan, dan serahkan ke kurir." },
  retur: { title: "Meja Retur", description: "Paket retur yang kembali ke gerai: terima, kirim kode ambil, lalu serahkan ke pengirim." },
  kendala: { title: "Kendala & Klaim", description: "Paket hilang, rusak, atau tertahan — pantau batas waktu klaim per ekspedisi." },
}
/** One CSV stops here (`CSV_MAX_ROWS` in the listing module); the page says so before the download. */
export const CSV_MAX_ROWS = 5000
export const time = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)
export const newKey = () => crypto.randomUUID().replace(/-/g, "")

export type Search = { tab?: Tab; q?: string; periode?: string; dari?: string; sampai?: string; kurir?: string; cetak?: string; macet?: number | string; terbit?: number | string; page?: number | string; lihat?: string }

// DEC-276 (visual 11 §4, TASK-752): the side panel is its own chunk, fetched on the first open.
export const LazyPeek = lazy(() => import("../peek").then((m) => ({ default: m.KirimanPeek })))
// The panel exists only at ≥ 1024 px; narrower screens keep the full route (row → `/kiriman/$slug`).
export const WIDE = "(min-width: 1024px)"
export const subscribeWide = (f: () => void) => {
  const m = window.matchMedia(WIDE)
  m.addEventListener("change", f)
  return () => m.removeEventListener("change", f)
}
export const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false)
// Cetak Massal prints only issued INVs with a resi, at most 50 at once (`/print/list`, MAX in cetak-massal/page.tsx).
export const MAX_PILIH = 50
export const isBooking = (r: Row) => r.booking_expires_at != null
export const printable = (r: Row) => r.dispatch_state === "issued" && !!r.awb_number
/** Paid at the counter while the INV is still a draft (spec 04 §3.1). */
export const unissued = (r: Row) => r.dispatch_state === "draft" && r.counter_payment_status === "paid"
// The same INVs `POST /shipments/:slug/payment` accepts: none that is cancelled, whose cancel or issue is not settled,
// or that the courier refused.
export const payable = (r: Row) => !isBooking(r) && r.counter_payment_status === "unpaid" && !["cancelled", "cancel_in_flight", "cancel_unknown", "issuing_in_flight", "reconciliation_needed"].includes(r.dispatch_state) && !r.courier_refused
// `Arti status`: every label the Status pill of this list can show (`statusLabel(issued ? status : dispatch_state)`),
// in list order. Each sentence says what the status means here and nothing about Mengantar beyond that.
export const ARTI_STATUS: Array<[string, string]> = [
  ["draft", "Kiriman masih disiapkan di loket dan belum dikirim ke Mengantar."],
  ["issuing_in_flight", "Permintaan resi sedang dikirim ke Mengantar. Tunggu sebentar."],
  ["reconciliation_needed", "Hasil penerbitan resi belum pasti, jadi diperiksa ulang sebelum ada tindakan lain."],
  ["provider_unpaid_hold", "Kiriman sudah tercatat di Mengantar, tetapi resi Non-COD ini belum terbit karena saldo belum cukup."],
  ["failed", "Resi tidak terbit. Buka detail kiriman untuk melihat alasannya."],
  ["cancel_in_flight", "Permintaan pembatalan sedang dikirim ke Mengantar."],
  ["cancel_unknown", "Hasil pembatalan belum pasti. Buka INV ini untuk memeriksa lagi dan melanjutkan pembatalannya."],
  ["cancelled", "Kiriman dibatalkan dan tidak diproses lagi."],
  ["ready_for_pickup", "Resi sudah terbit; paket menunggu dijemput atau diserahkan ke kurir."],
  ["handed_to_courier", "Gerai mencatat paket sudah diserahkan ke kurir."],
  ["in_transit", "Paket sudah diterima kurir dan sedang dalam perjalanan."],
  ["undelivery_hold", "Kurir melaporkan paket belum berhasil diantar ke penerima."],
  ["delivered", "Kurir melaporkan paket sudah sampai di penerima."],
  ["rts_in_transit", "Paket sedang dikirim kembali (retur)."],
  ["provider_returned", "Kurir melaporkan paket retur sudah dikembalikan; gerai belum mencatat paket itu diterima."],
  ["rts_at_gerai", "Paket retur sudah diterima di gerai dan menunggu diambil pengirim."],
  ["rts_returned_to_sender", "Paket retur sudah diserahkan kembali ke pengirim."],
  ["lost", "Kurir melaporkan paket hilang. Pantau di Kendala & Klaim."],
]
// DEC-251C `Pergerakan`: issued INVs the courier has not scanned for N days (from the last courier event or issue time).
// The URL carries a plain number (`?macet=3`); a string would be JSON-quoted by the router.
export const STUCK = [
  { value: "", label: "Semua pergerakan" },
  { value: "2", label: "Macet ≥ 2 hari" },
  { value: "3", label: "Macet ≥ 3 hari" },
  { value: "5", label: "Macet ≥ 5 hari" },
  { value: "7", label: "Macet ≥ 7 hari" },
]

/** DEC-278: a tab count is amber or red when that tab is work waiting (Belum Dibayar, Menunggu Saldo), blue when active. */
export function countTone(tab: string, n: number, active: boolean): "danger" | "warn" | "primary" | "muted" {
  if (n > 0 && tab === "menunggu-saldo") return "danger"
  if (n > 0 && (tab === "belum-dibayar" || tab === "draf-qr")) return "warn"
  return active ? "primary" : "muted"
}
