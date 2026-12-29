// Shared Paket Massal types and labels (spec 03 §1.3).
import type { BalanceInfo } from "../../../components/balance-advice"
import type { PosConfig } from "../../../lib/pos-config"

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
  mask_preset: string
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
  /** After a masked batch is issued only the name printed on its labels is sent, if there is one (ADR-0005). */
  sender: { id: string | null; name: string | null; phone: string | null; brand: string | null } | null
  service_name: string | null
  rows: BulkRow[]
  totals: { ongkir: number; codCollected: number; codFee: number; senderPayable: number; due: number; outstanding: number; estimated_margin_idr?: number }
  /** Every created INV in exactly one group. */
  summary: { issued: number; waiting_balance: number; rejected: number; unknown: number; not_sent: number; cancelled: number }
  /** Non-COD rows about to be created against the Mengantar balance; only while the batch is `ready`. */
  balance: (BalanceInfo & { non_cod_count: number; balance_sufficient: boolean | null; estimated_debit_idr?: number | null }) | null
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
/** What became of the rows: `siap` and `perlu diperbaiki` only while the batch can still change. */
export function rowsSummary(b: Pick<Batch, "state" | "ready_count" | "failed_count">): { ready: string; failed: string | null; fixable: boolean } | null {
  // Cancelled before any INV existed, its ready rows still count: nothing can be said about what was made.
  if (b.state === "cancelled") return null
  const fixable = ["draft", "checking", "ready"].includes(b.state)
  return { ready: `${b.ready_count} ${fixable ? "siap" : "dibuat"}`, failed: b.failed_count ? `${b.failed_count} ${fixable ? "perlu diperbaiki" : "tidak ikut dibuat"}` : null, fixable }
}
export const MASKED_SENDER = "Pengirim disamarkan"
export const when = (ms: number) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms)

/**
 * The totals hold no counter fee or packing for a Non-COD row, and say so unless the gerai is known to charge no fee.
 * `pos` is null until the settings are read and after a failed read: an unknown fee is not "no fee" (DEC-346).
 */
export const feeLeftOut = (pos: Pick<PosConfig, "serviceFeeIdr"> | null, rows: Array<Pick<BulkRow, "cod_goods_idr" | "state">>): boolean =>
  (pos === null || !!pos.serviceFeeIdr) && rows.some((r) => r.cod_goods_idr === 0 && (r.state === "ready" || r.state === "created"))

/** The server's limit per file. */
const LABELS_PER_PRINT = 50
/**
 * What one press of the batch's print button prints: at most 50 labels, because a browser shows one print dialog at a
 * time and a label counts as printed once its file is fetched. `chosen` is the part the last press left to print; without
 * one it is the part of the first label not printed yet (a cancelled INV never is). Only a part with a printed label
 * needs a reprint reason.
 */
export function labelPart(rows: Array<Pick<BulkRow, "awb_number" | "shipment_slug" | "print_count" | "dispatch_state">>, chosen: number | null) {
  const issued = rows.filter((r) => r.awb_number)
  const last = Math.max(0, Math.ceil(issued.length / LABELS_PER_PRINT) - 1)
  const unprinted = Math.max(0, issued.findIndex((r) => !r.print_count && r.dispatch_state === "issued"))
  const index = Math.min(chosen ?? Math.floor(unprinted / LABELS_PER_PRINT), last)
  const from = index * LABELS_PER_PRINT
  const part = issued.slice(from, from + LABELS_PER_PRINT)
  return {
    index,
    next: index < last ? index + 1 : null,
    slugs: part.map((r) => r.shipment_slug!),
    reprint: part.some((r) => (r.print_count ?? 0) > 0),
    label: last === 0 ? `Cetak Semua (${issued.length})` : `Cetak ${from + 1}${part.length > 1 ? `–${from + part.length}` : ""}`,
  }
}
