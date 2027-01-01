// What the RPC methods of `GeraiVaultDO` take and answer. Types only; `index.ts` re-exports them all.
import type { DeliveryProof, TicketType } from "@gx/mengantar-sdk"
import type { ContactError, ContactHistorySummary, ContactShipmentRow, RecipientInput, RecipientRow, SenderInput, SenderRow } from "./contacts"
import type { BulkRow, ShownBatch, ShownSender, totalsOf } from "./bulk"
import type { DispatchError } from "./dispatch"
import type { AccessCode, CauseFields } from "./dispatch/cause"
import type { Receipt } from "./payment"
import type { ShiftRow, ShiftTotals } from "./shift"
import type { listBatches as listPickupBatches, BatchView, BookedPickup, QueueGroup, ScanResult } from "./pickup"
import type { desk as returnDesk, Condition, ReturnRecord } from "./returns"
import type { Bucket, ExceptionRow, StuckAge } from "./exceptions"
import type { VerifyFailure } from "../../webhooks/verify"
import type { CreateInput, ListQuery as TicketListQuery, SyncState, TicketCounts, TicketRow } from "./tickets"

export type ContactOp =
  | { op: "list_senders"; q?: string; filter?: "all" | "walk_in" | "reseller_dropship"; archived?: boolean; page?: number; limit?: number }
  | { op: "list_recipients"; q?: string; archived?: boolean; page?: number; limit?: number }
  | { op: "get_sender"; id: string }
  | { op: "get_recipient"; id: string }
  | { op: "sender_history"; id: string; page?: number; limit?: number }
  | { op: "recipient_history"; id: string; page?: number; limit?: number }
  | { op: "create_sender"; input: SenderInput }
  | { op: "update_sender"; id: string; input: SenderInput }
  | { op: "create_recipient"; input: RecipientInput }
  | { op: "update_recipient"; id: string; input: RecipientInput }
  | { op: "verify_wa"; id: string }
  | { op: "archive"; contact: "sender" | "recipient"; id: string }
  | { op: "badge"; phone: string }
  | { op: "recent_inv"; senderId: string; recipientId: string }

type Risk = { badge: "baru" | "hijau" | "kuning" | "merah"; rtsBps: number | null }
export type ContactOpResult =
  | { kind: "none" }
  | { kind: "senders"; items: SenderRow[]; counts: { all: number; reseller_dropship: number; walk_in: number }; total: number; page: number; pageSize: number; totalPages: number }
  | { kind: "recipients"; items: Array<RecipientRow & { risk: Risk }>; total: number; page: number; pageSize: number; totalPages: number }
  | { kind: "sender"; item: SenderRow | null }
  | { kind: "recipient"; item: (RecipientRow & { risk: Risk }) | null }
  | { kind: "contact_history"; found: boolean; items: ContactShipmentRow[]; summary: ContactHistorySummary; total: number; page: number; pageSize: number; totalPages: number }
  | { kind: "errors"; errors: ContactError[] }
  | { kind: "archived"; done: boolean }
  | { kind: "badge"; badge: { phone: string | null; delivered: number; rts: number } & Risk }
  | { kind: "recent_inv"; slugs: string[] }
export type ReceiverScoreView =
  | { state: "ok"; grade: string | null; approximate: boolean; averageRate: number | null; total: number; delivered: number; rts: number; fetchedAt: number }
  | { state: "forbidden" | "limited" | "unavailable" | "invalid" }
/** What the owner reads about the receiver score: Mengantar's last answers, never a call. */
export type ReceiverScoreAccess = "active" | "limited" | "forbidden" | "unknown"

export type CourierPrefRow = { courier_code: string; enabled: number; pickup_mode: "scheduled_pickup" | "drop_off_only"; updated_at: number; cod_blocked_at: number | null; cod_blocked_status: string | null; cod_delivered_rate: number | null }

/** One estimate row as plain values (safe across RPC; spec 02 §1 cargo fields kept apart). */
export interface ObservedRate {
  unsupported: boolean
  unsupportedCod: boolean
  /** Mengantar says the courier does not pick up at the origin. False also covers "not stated": unknown never blocks. */
  unsupportedPickup: boolean
  price: number | null
  discount: number | null
  discountPercent: number | null
  /** v2.0.0 extra promo (already netted in `estimatedSpecialPrice`). */
  discountExtra?: number | null
  discountExtraPercent?: number | null
  /** Priced at the courier's flat rate: its discount is a fixed amount, never the account's percentage (DEC-379). */
  flat?: boolean
  /** Only from `observeRates`: false when every test route refused the service, unset when a route gave no answer. */
  offered?: boolean
  codFee: number | null
  estimatedPrice: number | null
  estimatedSpecialPrice: number | null
  cargoPrice: number | null
  cargoDiscount: number | null
  cargoDiscountPercent?: number | null
  /** v2.0.0 extra cargo promo (already netted in `cargoEstimatedSpecialPrice`). */
  cargoDiscountExtra?: number | null
  cargoDiscountExtraPercent?: number | null
  cargoEstimatedPrice: number | null
  cargoEstimatedSpecialPrice: number | null
  minimumWeightCargo: number | null
  /** Only with an `isDangerousGoods=true` estimate. */
  dgSupported?: boolean | null
  /** `lion` priced at the Lion Minipack rate (v2.2.0: ≤ 0.3 kg, qualifying account); its discount is Minipack's own. */
  minipack?: boolean
  eta: string | null
  /** The slot a scheduled pickup issued now would get (ms); null = none open. Not set outside `estimateRates`. */
  nextPickupAt?: number | null
  /** Pos Indonesia needs the outlet's map position for a scheduled pickup, and it is not filled in. */
  pinpointMissing?: boolean
}

export type FrozenQuote = {
  shipment_slug: string
  origin_area_id: string
  destination_area_id: string
  cod_fee_mode: string
  actual_weight_gram: number
  length_cm: number | null
  width_cm: number | null
  height_cm: number | null
  volumetric_divisor: number
  billable_weight_gram: number
  provider_weight_kg_text: string
  courier_code: string
  service_code: string
  service_class: string
  publish_shipping_idr: number
  provider_net_shipping_idr: number
  raw_discount_percent: string | null
  provider_observed_discount_bps: number | null
  assigned_gerai_discount_bps: number | null
  effective_gerai_cost_idr: number
  insurance_fee_idr: number | null
  declared_value_idr: number
  is_dangerous_goods: number
  cod_fee_idr: number
  cod_goods_amount_idr: number
  cod_collection_total_idr: number
  counter_due_idr: number
  sender_cod_payable_idr: number
  expected_provider_cod_credit_idr: number
  packing_addon_idr: number
  counter_service_fee_idr: number
  promo_discount_idr: number
  estimated_margin_idr: number
  quoted_at: number
  expires_at: number
}

export interface ShipmentDetail {
  shipment: Record<string, SqlStorageValue>
  quote: Record<string, SqlStorageValue> | null
  /** Counter promo of this INV without any price difference the gerai bore on an earlier re-quote (spec 03 §1.1). */
  ownPromoIdr: number
  sender: SenderRow | null
  recipient: RecipientRow | null
  receipts: Receipt[]
  /** What Meja Retur recorded for this INV (spec 04 §2); null while it was never received there. */
  return_intake: ReturnRecord | null
  events: Array<{ source: string; raw_category: string | null; mapped_status: string | null; status_text: string | null; event_at: number; event_at_text: string | null }>
  /** Non-COD draft or balance hold (spec 09 §3.1): Kasir gets the boolean only (projection strips the rest). */
  preflight: BalanceView & { balance_sufficient: boolean | null; estimated_debit_idr: number | null }
  /** Why there is no resi (spec 09 §3.2); both null once there is one. */
  cause: CauseFields["cause"]
  cause_message: string | null
  /** The courier cancelled it: our own cancel still has to finish it, or Mengantar refused that and only a ticket helps (spec 04 §3). */
  courier_cancelled: boolean
  cancel_refused: boolean
  /** On its way back to a separate return address, not to the gerai (spec 04 §2). */
  return_elsewhere: boolean
  /** A failed INV that can only be cancelled: refused by the courier, its order deleted, or released by the owner. */
  cancel_only: boolean
  /** An unknown issue: from when the owner may settle it by hand (epoch ms; 0 = now). Null for every other INV. */
  release_opens_at: number | null
  /** `Kasir boleh bayar COD`: without it a payout is the owner's. */
  cashier_may_pay_cod: boolean
  /** The courier reports that return as finished, also while `status` stays `rts_in_transit` (`Meja Retur` shows the same). */
  return_finished: boolean
  /** While it waits for the courier: the booked slot, or that the gerai brings it to an agent (spec 04 §1.1). */
  pickup: BookedPickup | null
}

/** One proof-of-delivery link of the courier; `date` in epoch ms, null when Mengantar sent none. */
export type ProofLink = Omit<DeliveryProof, "date"> & { date: number | null }

/** The Mengantar balance as last read, for the owner: `balance_note` says why the newest read brought nothing. */
export type BalanceView = { synced_balance_idr: number | null; balance_at: number | null; balance_note: string | null }
/** Result of issuing, reading back or paying one INV. */
export type IssueResult = { ok: true; value: { state: string; awb: string | null; pickup?: BookedPickup | null } & Partial<CauseFields> } | { ok: false; refused?: VaultRefusal; error?: DispatchError }

export type ShiftView = {
  shift: ShiftRow | null
  totals: ShiftTotals | null
  shifts: Array<ShiftRow & { totals: ShiftTotals }>
}
export type PayoutView = { id: string; amount_idr: number; method: string; shift_id: string | null; idempotency_key: string; shipment_slug: string; event: string; created_at: number }

export type TrackItem = {
  slug: string
  awb: string | null
  courier: string
  service: string
  status: string
  dispatchState: string
  recipient: string | null
  area: string | null
  createdAt: number
  history: Array<{ date: string; status: string | null; category: string | null }> | null
  events: Array<{ source: string; raw_category: string | null; mapped_status: string | null; status_text: string | null; event_at: number; event_at_text: string | null }>
}

export type SettingsView = {
  profile: { name: string; whatsapp: string | null; openingHours: string | null; areaId: string | null; areaLabel: string | null; street: string | null; postalCode: string | null; logoMediaId: string | null; latitude: number | null; longitude: number | null } | null
  business: { entityType: string | null; legalName: string | null; brandName: string | null; nib: string | null; npwpMasked: string | null; registeredAddress: string | null; picName: string | null; picRole: string | null; picEmail: string | null; picPhone: string | null }
  receipt: { defaultLabelFormat: string; unboxingRemark: string; showCommission: boolean }
  packing: { items: Array<{ id: string | null; name: string; priceIdr: number; active: boolean }>; serviceFeeEnabled: boolean; serviceFeeIdr: number | null }
  cashierMayPay: boolean
}

export type FinanceRun = { trigger: string; pages: number; rows: number; newRows: number; linked: number; unlinked: number; balance: number | null; gaps: number; capped: boolean; error: string | null; /** Mengantar answered `403` without `IP_NOT_ALLOWED`: the stored seller key is likely stale (spec 10 §4.4). */ keyRejected?: boolean; recovery?: { resolved: number; paid: number; skipped: number } }

/** One bulk issue step: resi issued, waiting without one, refused or unknown; `stopped` = the account was refused. */
export type BulkRun = { issued: number; held: number; failed: number; more: boolean; /** Paused by a busy answer, which is counted per row. */ busy?: true; stopped?: AccessCode }

/** Every created INV of a Paket Massal in exactly one group. */
export type BulkSummary = { issued: number; waiting_balance: number; rejected: number; unknown: number; not_sent: number; cancelled: number }
export type BulkBalance = BalanceView & { non_cod_count: number; estimated_debit_idr: number | null; balance_sufficient: boolean | null }
export type BulkView = { batch: ShownBatch; sender: ShownSender | null; rows: Array<BulkRow & { dispatch_state: string | null; awb_number: string | null; counter_payment_status: string | null; print_count: number | null; recent_slug: string | null; same_as_row: number | null } & CauseFields>; totals: ReturnType<typeof totalsOf>; summary: BulkSummary; balance: BulkBalance | null; nudge: "check" | "dispatch" | null }

export type PickupValue =
  | { kind: "queue"; groups: QueueGroup[] }
  | ({ kind: "history" } & ReturnType<typeof listPickupBatches>)
  | { kind: "batch"; batch: BatchView }
  | { kind: "scan"; scan: ScanResult; batch: BatchView }
  | { kind: "undone"; slug: string }

export type ReturnsValue =
  | ({ kind: "desk" } & ReturnType<typeof returnDesk>)
  | { kind: "intake"; slug: string; conflict: boolean; sender: { name: string; phone: string; brand: string | null } | null; awb: string | null }
  | { kind: "condition"; slug: string; condition: Condition }
  | { kind: "code"; code: string }
  | { kind: "handback"; method: "code" | "id_override" }
  | { kind: "closed_elsewhere"; slug: string }

export type ExceptionsValue =
  | { kind: "list"; counts: Record<Bucket, number>; rows: ExceptionRow[]; ticketsState: SyncState; ticketsSyncedAt: number | null }
  | { kind: "claim"; id: string; deadline_at: number | null }
  | { kind: "moved" }
export type ClaimPacket = { slug: string; kind: string; status: string; deadline_at: number | null; note: string | null; evidenceKeys: string[]; awb_number: string; courier_code: string; mengantar_order_code: string | null; actual_weight_gram: number | null; billable_weight_gram: number | null; content_declaration_text: string | null; cod_goods_amount_idr: number | null; issued_at: number | null; cod_fee_mode: string | null; cod_collection_total_idr: number | null; /** Goods value given at the counter, 0 = none; null without a quote. */ declared_value_idr: number | null }

export type ExceptionsOp =
  | { op: "list"; bucket: Bucket; age?: StuckAge; filing?: boolean }
  | { op: "claim"; slug: string; kind: unknown; note: unknown; evidenceIds: string[] }
  | { op: "move"; id: string; to: unknown }
  | { op: "close"; slug: string; kind: unknown }
  | { op: "conflict"; slug: string; note: unknown; resolve: boolean }

export type ReturnsOp =
  | { op: "desk"; page?: number; pageSize?: number }
  | { op: "intake"; code: string; condition: unknown; photoId: string | null; note: unknown }
  | { op: "condition"; slug: string; condition: unknown; photoId: string | null; note: unknown }
  | { op: "code"; slug: string }
  | { op: "handback"; slug: string; code?: unknown; override?: { reason: unknown } }
  | { op: "elsewhere"; slug: string; reason: unknown }

export type PickupOp =
  | { op: "queue" }
  | { op: "open"; courier: string }
  | { op: "view"; batchId: string }
  | { op: "scan"; batchId: string; code: string }
  | { op: "unscan"; batchId: string; slug: string }
  | { op: "handover"; batchId: string; driverName: unknown; driverPhone: unknown; vehicleNo: unknown; signatureId: string | null; photoId: string | null; mode: "handed_over" | "dropped_at_branch"; shown?: string[] | null }
  | { op: "undo"; slug: string; reason: unknown; role: "gerai_admin" | "cashier" }
  | { op: "history"; page: number }

export type ShiftOp = { op: "current" } | { op: "open"; floatIdr: unknown; idempotencyKey: string } | { op: "close"; countedCashIdr: unknown; reasonCode?: unknown; note?: unknown; idempotencyKey: string } | { op: "list"; limit?: number }

export type PayoutOp = { op: "payout"; slug: string; amountIdr: unknown; method: unknown; override?: unknown; idempotencyKey: string } | { op: "void"; slug: string; receiptId: string; reason: unknown; idempotencyKey: string }

export type { PublicProfile, PublicShell, PublicTrack, DraftRow } from "./minisite"
export type TicketListValue = { items: TicketRow[]; counts: TicketCounts; tab: string; page: number; pages: number; total: number; syncedAt: number | null; syncState: SyncState; /** A long walk paused: newer tickets are still to be read. */ partial: boolean }
/** `authorId` stays on the server: `GET /tickets/:ticketId` replaces it with a label (`labelAuthors`). */
export type TicketMessageView = { from: string; senderName: string | null; message: string; attachments: string[]; createdAt: number | null; authorId: string | null }
export type TicketDetailValue = { ticket: TicketRow; messages: TicketMessageView[]; packageReceived: boolean | null; environment: "sandbox" | "production"; deadlines: { returnClaim: string | null; lostClaim: string | null; damagedClaim: string | null }; canReply: boolean }
export type TicketsOp =
  | { op: "list"; query: TicketListQuery }
  | { op: "sync"; query: TicketListQuery }
  | { op: "detail"; ticketId: string }
  | { op: "create"; input: CreateInput }
  | { op: "reply"; ticketId: string; message: string; attachments: string[] }
  | { op: "shipment"; slug: string }
  | { op: "handled"; ticketId: string; handled: boolean; answerAt: number | null }
  | { op: "upload"; bytes: ArrayBuffer; fileName: string; contentType: string }
export type TicketsValue =
  | TicketListValue
  | TicketDetailValue
  | { ticket: TicketRow; warning: string | null; existing?: boolean; messageSent?: boolean }
  | { items: TicketRow[]; canCreate: Record<TicketType, true | string>; hints: { order?: string; damaged?: string } }
  | { url: string; fileName: string; fileType: string; size: number }


export type ShippingReadiness = { pickup: boolean; pinpoint: boolean; dropshipper: "off" | "on" | "refused"; score: "on" | "off" | "unknown"; refusals: OrderRefusal[] }
/** A refused create-order as Mengantar worded it: redacted, without the receiver's name. */
export type OrderRefusal = { at: number; slug: string; courier: string; code: string; reason: string }
export type VaultRefusal = "TENANT_MISMATCH" | "TENANT_NOT_PROVISIONED" | "TENANT_NOT_READY"
export type WebhookRefusal = VaultRefusal | VerifyFailure | "UNKNOWN_TOKEN"

/** Owner-facing webhook state for `/pengaturan/mengantar` (never the secret; the token only as the full URL path). */
export interface WebhookView {
  webhookState: "unconfigured" | "awaiting_seller_setup" | "active" | "secret_mismatch" | "paused"
  pathToken: string | null
  hasSecret: boolean
  lastEventAt: number | null
  lastFailureAt: number | null
  lastPolledAt: number | null
  lastSyncStatus: string | null
  /** DEC-271: the news arrives through the platform partner webhook; the gerai has no webhook of its own to fix. */
  partnerWebhook: boolean
}
/** An INV the restore repair could not settle against Mengantar, with the reason the operator sees. */
export type UnresolvedInv = { slug: string; why: "NOT_READ_YET" | "NO_INV_ROW" | "NO_KEY" | "READ_FAILED" | "ORDER_NOT_FOUND" | "ORDER_PENDING" | "STILL_ACTIVE" | "AWB_DIFFERS" }

export type VaultResult<T> = { ok: true; value: T } | { ok: false; refused: VaultRefusal }

export type HealthSnapshot = {
  oldestInboxAgeMs: number | null
  issues30m: number
  reconciliation30m: number
  failedStreak: boolean
  /** The newest failed issue's journal reason (code + provider text, redacted, ≤ 200 chars) while `failedStreak`. */
  lastIssueError: string | null
  financeLastOkAgeMs: number | null
  financeEverRan: boolean
  connected: boolean
  issuesLastHour: number
  issuesBaselineHourly: number
  /** Paket Massal that should be checking or issuing and has not moved for 45 minutes. */
  stuckBatches: number
}

/** One gerai in `Pengawasan › Kondisi per Gerai`: counts, times and codes only. */
export type ConsoleHealth = {
  connected: boolean
  /** Last good finance sync; before the first one, `financeSince` = when the connection was made. */
  financeOkAt: number | null
  financeSince: number | null
  financeError: string | null
  oldestInboxAt: number | null
  failedStreak: boolean
  stuckBatches: number
  discrepancies: number
  ticketsReplied: number
  /** Null = the ticket mirror was never read, so `ticketsReplied` says nothing. */
  ticketsReadAt: number | null
  claimsDue: number
}
