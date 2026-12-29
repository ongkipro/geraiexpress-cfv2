import type { MaskPreset } from "../../components/masking/preset-picker"
import type { ApiError } from "../../lib/api"
import type { Contact } from "../kiriman/detail"
import type { QuoteCard } from "./quote-panel"

export interface Claim { slug: string; senderId: string; recipientId: string; destination: { id: string; label: string }; weightGram: number; cod: boolean; codGoodsIdr: number; content: string }
export type Method = "qris" | "tunai" | "transfer" | "later"
export type Recipient = Contact & { mengantar_area_id?: string | null }
export interface Score { state: "ok" | "forbidden" | "limited" | "unavailable" | "invalid"; grade?: string | null; approximate?: boolean; total?: number; rts?: number }
/** Why an answer has no resi (spec 09 §3.2): the server names it, the screen only shows it. */
export interface Cause { cause?: string | null; cause_message?: string | null }
export interface Issued extends Cause { /** How it leaves the gerai: the booked slot, or brought to an agent. */ pickup?: { drop_off: boolean; slot_at: number | null } | null; slug: string; state: string; awb: string | null; courier: string; courierCode: string; paid: boolean; dueIdr: number; senderId: string | null; cash: Cash | null; preset: MaskPreset; senderPhone: string | null }
/** A cash payment recorded on this screen: what the counter must hand back. */
export interface Cash { receivedIdr: number; changeIdr: number }

/** What was handed over for the payment that counts: the newest `mark_paid` receipt nobody voided (null: not cash). */
export function cashOf(receipts: ReadonlyArray<{ id: string; event: string; voids_receipt_id?: string | null; cash_received_idr?: number | null; change_idr?: number | null }>): Cash | null {
  const r = receipts.findLast((x) => x.event === "mark_paid" && !receipts.some((v) => v.voids_receipt_id === x.id))
  return typeof r?.cash_received_idr === "number" && typeof r.change_idr === "number" ? { receivedIdr: r.cash_received_idr, changeIdr: r.change_idr } : null
}
const noAnswer = (e: ApiError) => e.status === 0 || e.status >= 500 || e.body.code === "BAD_RESPONSE"
/** A payment answer that does not say whether the money was recorded; `NOT_UNPAID` says an earlier one was. */
export const paymentUnknown = (e: ApiError) => noAnswer(e) || e.body.code === "NOT_UNPAID"
/**
 * An issue answer that does not say whether the order was made; any other refusal leaves the INV unissued.
 * `KEY_ROTATING`: a key change that starts during the create refuses only the read-back, not the order.
 */
export const issueUnknown = (e: ApiError) => noAnswer(e) || ["DISPATCH_IN_PROGRESS", "KEY_ROTATING"].includes(e.body.code)
/** The INV is, or may be, an order at Mengantar: the same parcel never gets a second INV beside it. */
export const mayBeIssued = (dispatchState: string) => !["draft", "failed", "cancelled"].includes(dispatchState)

/** The server's rule for `Isi paket` (dispatch): at least 3 letters, spaces collapsed. */
export const contentReady = (v: string) => v.trim().replace(/\s+/g, " ").length >= 3

export const newKey = () => crypto.randomUUID().replace(/-/g, "")
/** Every customer-facing amount the operator confirms (counter due, recipient collection, sender COD payout). */
export const amountsOf = (c: QuoteCard) => [c.counterDueIdr, c.codCollectionTotalIdr, c.senderCodPayableIdr].join("|")

/** Refusals of the courier's pickup, not of the parcel: pressing again changes nothing, another courier does. */
export const NO_BOOKING = ["PICKUP_UNAVAILABLE", "NO_PICKUP_SLOT", "PICKUP_PINPOINT_REQUIRED"]
