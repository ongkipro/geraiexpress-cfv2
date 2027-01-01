import type { StatusTone } from "../../../components/admin/page"
import type { BalanceInfo } from "../../../components/balance-advice"
import type { MaskPreset } from "../../../components/masking/preset-picker"
import { shipmentColour } from "../../../lib/status"

export type Method = "qris" | "tunai" | "transfer" | "later"
export interface Contact { id: string; true_name?: string; name?: string; true_phone?: string; phone?: string; wa_verified_at?: number | null; street_address?: string; address_note?: string | null; true_street?: string | null; subdistrict_name?: string | null; true_area_label?: string | null; postal_code?: string | null; true_postal_code?: string | null; display_brand_name?: string | null; sender_kind?: string }
export interface ShipmentEvent {
  source: string
  raw_category: string | null
  mapped_status: string | null
  status_text: string | null
  event_at: number
  event_at_text: string | null
}
export interface Detail {
  shipment: Record<string, unknown> & { slug: string; status: string; dispatch_state: string; counter_payment_status: string; counter_payment_method?: string | null; counter_due_idr: number; awb_number: string | null; courier_code: string; cod_fee_mode: string; publish_shipping_idr: number; packing_addon_idr: number; counter_service_fee_idr?: number | null; promo_discount_idr?: number | null; cod_collection_total_idr: number; sender_cod_payable_idr: number; dispatch_error: string | null; estimated_profit_idr?: number; gerai_shipping_cost_idr?: number; content_declaration_text: string | null; prohibited_ack_at: number | null; mask_preset: MaskPreset; mask_snapshot_json: string | null; created_at?: number; issued_at?: number | null; last_polled_at?: number | null; provider_status_conflict_at?: number | null; conflict_resolved_at?: number | null; provider_status?: string | null; custody_stage?: string; pickup_batch_id?: string | null; return_closed_elsewhere_at?: number | null }
  quote: (Record<string, unknown> & { service_code: string; billable_weight_gram: number; provider_weight_kg_text?: string; expires_at: number; cod_fee_idr: number }) | null
  sender: Contact | null
  recipient: Contact | null
  receipts: Array<{ id: string; event: string; amount_idr: number; method: string; created_at: number; shift_id?: string | null; voids_receipt_id?: string | null }>
  /** What Meja Retur recorded; null while the parcel was never received there. */
  return_intake?: { condition: string; note: string | null; intake_at: number; has_photo: boolean; handback_at: number | null; handback_method: string | null; handback_reason: string | null } | null
  events: ShipmentEvent[]
  /** Server clock: quote expiry is judged by it, not by a counter PC whose clock may be wrong. */
  serverNow: number
  skew?: number
  preflight?: BalanceInfo & { balance_sufficient: boolean | null; estimated_debit_idr?: number | null }
  /** Why there is no resi (spec 09 §3.2). */
  cause?: string | null
  cause_message?: string | null
  /** The courier cancelled it: our own cancel still has to finish it, or Mengantar refused to delete it. */
  courier_cancelled?: boolean
  cancel_refused?: boolean
  /** Its return goes to a separate address, not to the gerai. */
  return_elsewhere?: boolean
  /** Only for the owner of an INV whose issue is unknown: from when it may be settled by hand (epoch ms, 0 = now). */
  release_opens_at?: number | null
  /** `Kasir boleh bayar COD` (owner setting). */
  cashier_may_pay_cod?: boolean
  /** The courier reports the return as finished, also while the status still reads as under way. */
  return_finished?: boolean
  /** While it waits for the courier: the booked slot, or brought to an agent. */
  pickup?: { drop_off: boolean; slot_at: number | null } | null
}

export const STATE_LABEL: Record<string, string> = {
  draft: "Draf",
  issuing_in_flight: "Sedang diterbitkan",
  reconciliation_needed: "Status belum pasti — sedang diperiksa",
  provider_unpaid_hold: "Menunggu saldo Mengantar",
  issued: "Resi terbit",
  failed: "Gagal diterbitkan",
  cancel_in_flight: "Sedang dibatalkan",
  cancel_unknown: "Pembatalan belum pasti",
  cancelled: "Dibatalkan",
}
/** Not settled at Mengantar yet: nothing said about such an INV is shown as a success. */
export const UNSETTLED = ["reconciliation_needed", "cancel_in_flight", "cancel_unknown"]
/**
 * The INV cannot be issued or paid any more, only cancelled: the courier refused its order, the order was deleted at
 * Mengantar, or the owner released it (`cancel_only`, set by the server).
 */
export const refusedByCourier = (s: Detail["shipment"]) => s.dispatch_state === "failed" && (!!s.mengantar_order_code || s.cancel_only === true)
/** Handed over, or moved by the courier: the server refuses every cancel of it (`cancelOwned`). */
export const pastCancel = (s: Detail["shipment"]) =>
  s.dispatch_state === "issued" && ((s.custody_stage ?? "none") !== "none" || !["ready_for_pickup", "cancelled"].includes(s.provider_status ?? "ready_for_pickup"))
/** The Kendala list that holds this INV: an unresolved status conflict comes first. */
export const kendalaBucket = (s: Detail["shipment"]) =>
  s.provider_status_conflict_at && !s.conflict_resolved_at ? "bertentangan" : s.status === "lost" ? "bisa_klaim" : s.status === "undelivery_hold" ? "gagal_antar" : null
/** Cancelled, returned or lost: the server records no payout of its COD (`senderPayout`). */
export const noCodPayout = (status: string) => ["cancelled", "rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender", "lost"].includes(status)
export const METHOD_NAME: Record<string, string> = { qris: "QRIS", tunai: "Tunai", transfer: "Transfer", deposit: "Deposit" }
export const EVENT_SOURCE: Record<string, string> = { webhook: "Mengantar", poll: "Mengantar", local: "Loket Gerai" }
export const fmtWib = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)
// DEC-278: one shipment colour map for every page (`lib/status.ts`).
export const statusTone = (dispatchState: string, status: string): StatusTone => shipmentColour(dispatchState, status)
export const newKey = () => crypto.randomUUID().replace(/-/g, "")

/** Runs one action and re-reads the shipment after it, whatever the outcome: a failed action may still have moved it. */
export type Act = (fn: () => Promise<unknown>, okText?: string) => Promise<boolean>

/** The answer to `Muat Ulang Status` when nothing on the page moved; null when the page itself shows what changed. */
export const rereadAnswer = (before: Detail, now: Detail | null): string | null =>
  !now
    ? "Status belum bisa dimuat ulang. Coba lagi."
    : now.shipment.dispatch_state === before.shipment.dispatch_state && now.shipment.provider_status === before.shipment.provider_status && now.cause === before.cause
      ? "Status belum berubah."
      : null

/** The hour an action opens, as the server words it for the same instant: rounded up to the minute, never a minute early. */
export const opensClock = (ms: number) => new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(Math.ceil(ms / 60_000) * 60_000)
