// Shared Paket Massal types and labels (spec 03 §1.3).
import type { BalanceInfo } from "../../../components/balance-advice"

/**
 * The postal code a listed district match brings to its row: its own, none when the area is known to have none (as
 * after a search), and what the row said for a match stored before the matches carried their code.
 */
export const matchPostalCode = (match: { postalCode?: string | null }, rowSaid: string | undefined): string => (match.postalCode === undefined ? (rowSaid ?? "") : (match.postalCode ?? ""))

export interface BulkRow {
  row_no: number
  state: "pending" | "needs_fix" | "ready" | "created"
  raw: Record<string, string>
  recipient_name: string | null
  recipient_phone: string | null
  area_id: string | null
  area_label: string | null
  area_text: string | null
  weight_gram: number | null
  cod_goods_idr: number
  errors: string[]
  /** `postalCode` is absent on a row checked before the matches carried it. */
  candidates: Array<{ id: string; label: string; postalCode?: string | null }>
  publish_shipping_idr: number | null
  counter_due_idr: number | null
  cod_collection_total_idr: number | null
  estimated_margin_idr?: number | null
  shipment_slug: string | null
  dispatch_state: string | null
  awb_number: string | null
  dispatch_error: string | null
  /** Why there is no resi (spec 09 §3.2), from the INV as it is now. */
  cause: string | null
  cause_message: string | null
  dispatch_attempted_at: number | null
  counter_payment_status: string | null
  print_count: number | null
  /** Another INV of the last 24 hours to this recipient, and an earlier row to the same recipient. */
  recent_slug: string | null
  same_as_row: number | null
}
export interface Batch {
  id: string
  state: string
  source: string
  file_name: string | null
  service_code: string | null
  cod_fee_mode: string
  row_count: number
  ready_count: number
  failed_count: number
  counter_payment_status: string
  change_idr: number | null
  created_at: number
}
export interface BulkView {
  batch: Batch
  sender: { id: string; name: string; phone: string; brand: string | null } | null
  rows: BulkRow[]
  totals: { ongkir: number; codCollected: number; codFee: number; senderPayable: number; due: number; outstanding: number; estimated_margin_idr?: number }
  /** Every created INV in exactly one group. */
  summary: { issued: number; waiting_balance: number; rejected: number; unknown: number; not_sent: number; cancelled: number }
  /** Non-COD rows about to be created against the Mengantar balance; only while the batch is `ready`. */
  balance: (BalanceInfo & { non_cod_count: number; balance_sufficient: boolean | null; estimated_debit_idr?: number | null }) | null
}
/** An unpaid INV whose issue or cancel is not settled takes no counter payment yet (`payableWhere` in the vault). */
const UNSETTLED = ["issuing_in_flight", "reconciliation_needed", "cancel_in_flight", "cancel_unknown"]

/**
 * What the batch panel says instead of the payment form; `null` = show the form. The batch flag alone is not "paid in
 * full": an INV left out of the batch payment while unsettled is owed again once it is issued, and is then paid on
 * its own page (the batch payment is recorded once).
 */
export function payNote(v: Pick<BulkView, "batch" | "totals" | "rows">, rp: (n: number) => string): { tone: "safe" | "warn" | "plain"; text: string } | null {
  const { outstanding, due } = v.totals
  if (v.batch.counter_payment_status === "paid") {
    if (outstanding > 0) return { tone: "warn", text: `Paket Massal sudah dibayar, tetapi masih ada INV yang belum lunas senilai ${rp(outstanding)}. Lunasi lewat tombol Tandai Lunas di halaman INV tersebut.` }
    return { tone: "safe", text: `Paket Massal sudah lunas${v.batch.change_idr ? ` · kembalian ${rp(v.batch.change_idr)}` : ""}.` }
  }
  if (v.batch.counter_payment_status !== "not_required" && outstanding > 0) return null
  const waiting = v.rows.filter((r) => r.counter_payment_status === "unpaid" && UNSETTLED.includes(r.dispatch_state ?? "")).length
  if (waiting > 0) return { tone: "warn", text: `Belum ada tagihan yang bisa dibayar: ${waiting} INV masih menunggu kepastian status dari Mengantar. Tagihannya muncul di sini setelah statusnya pasti.` }
  return { tone: "plain", text: due > 0 ? "Semua tagihan loket Paket Massal ini sudah dibayar per INV." : "Tidak ada pembayaran di loket untuk Paket Massal ini (semua COD)." }
}

export const BATCH_STATE: Record<string, string> = {
  draft: "Perlu diperbaiki",
  checking: "Memeriksa baris",
  ready: "Siap dibuat",
  dispatching: "Menerbitkan resi",
  done: "Selesai",
  partially_failed: "Sebagian gagal",
  cancelled: "Dibatalkan",
}
export const when = (ms: number) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms)
