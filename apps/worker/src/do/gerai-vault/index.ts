import { BACKUP_FORMAT, BACKUP_KEEP_DAYS, backupKey, checksumOf, dumpTables, emptyObjectWriter, gunzipJson, restoreTables, schemaDdl, userTables, wibDayOf, type BackupSummary, type TenantBackup } from "./backup"
import { BACKUP_FORMAT_2, BackupDamaged, contentChecksum, ContentMoved, readBackup, writeBackup } from "./backup/stream"
import { DurableObject } from "cloudflare:workers"
import { TENANT_MIGRATIONS, TENANT_SCHEMA_VERSION } from "@gx/db/tenant"
import { applyTenantMigrations, readSchemaState, tableExists, type MigrateResult, type SchemaState } from "./core/migrate"
import { normalizeSlug } from "@gx/domain/slug"
import { allocateSlug, slugTaken, type SlugPurpose } from "./slug"
import { readConnection, upsertConnection, viewOf, type ConnectionView, type OnboardingState } from "./connection"
import { decryptString, encryptString } from "../../crypto/aead"
import { backoffMs, d1UpsertStatement, dueOutbox, enqueueOutbox, nextOutboxAt, type OutboxTopic } from "./core/outbox"
import { isReturnFinished } from "@gx/domain/claims"
import { isLossReport, mapMengantarCategory, parseJakartaMinute, type ProviderStatus } from "@gx/domain/status"
import { sha256Hex, timingSafeEqualStr } from "../../crypto"
import { alertRestricted, isPlatformRefusal, publicClient, resolvePartnerClient } from "../../mengantar/factory"
import { mockTicketAnswer, mockTickets } from "../../mengantar/mock"
import { quotaFor } from "../partner-quota"
import { CAP_REACHED, releaseApiSpend, reserveApiSpend, spendAmount, type ApiSpend } from "./api-spend"
import { deliveryProofs, existingTicketOf, MengantarError, pickupVolume, posCodRefusal, type Courier, type CourierRate, type DeliveryProof, type OrderItem, type Ticket, type TicketType } from "@gx/mengantar-sdk"
import { emit, redactString } from "@gx/telemetry"
import { raiseWaiting, safeLink, settleWaiting, type NotificationItem, type NotificationKind } from "../../notifications"
import { archiveContact, badgeForPhone, badgeOf, contactShipmentHistory, createRecipient, createSender, markWaVerified, readRecipient, readSender, recipientOfShipment, recordCodOutcome, searchRecipients, searchSenders, senderOfShipment, senderCounts, unarchiveContact, updateRecipient, updateSender, usableSender, type ContactError, type ContactHistorySummary, type ContactShipmentRow, type RecipientInput, type RecipientRow, type SenderInput, type SenderRow } from "./contacts"
import { contactPhone, eraseContact, moveRisk, publishRisk, type ContactKind, type PhoneKey } from "./contacts/erase"
import { phoneHmac } from "../../admin/monitor"
import { dispatchKey, ensureDraft, isClosedDestination, latestQuote, movedOrigin, NO_BRAND, orderPayload, outcomeOf, providerReason, QUOTE_EXPIRED, readyToDispatch, recordOutcome, REFUSED_ORDER_OPEN, refusalText, rejectedMessage, rejectionCopy, recentInvs, recentInvsOfBatch, setParties, type DispatchError, type OrderOutcome, type PickupRef, type QuoteRow } from "./dispatch"
import { ACCESS_COPY, acceptBatchPay, causeFields, halfPaidBatch, isAccessCode, lastRunHalfPaid, noResi, PAY_FAILED_COPY, payAttempt, payRead, payVerdict, unresolvedBatchPay, UNKNOWN_COPY, waitingForResi, type AccessCode, type CauseFields, type PayRead } from "./dispatch/cause"
import { markPaid, payableWhere, receiptsFor, voidPayment, type PaymentError, type Receipt } from "./payment"
import { closeShift, openShift, openShiftOf, senderPayout, shiftTotals, voidSenderPayout, type ShiftError, type ShiftRow, type ShiftTotals } from "./shift"
import { canonicalEta, displayStatus, packingNameOf, pairDisplay, paidState, parseCheckout, readDisplay, revokeForShift, setDisplayState, unpairDisplay, type DisplayError, type DisplayRead, type DisplayResolved, type DisplayState } from "./customer-display"
import { applyCheck, BatchPaymentAbort, claimLostSteps, createBatch, editRow, listBatches, payBatch, readBatch, refreshCounts, removeRow, repeatedRows, stuckBatches, totalsOf, type BatchListRow, type BatchRow, type BulkError, type BulkRow, type RowCheck } from "./bulk"
import { BULK_NOTE_ERROR, bulkNote, type ValidRow } from "@gx/domain/bulk"
import { normalizePhone08 } from "@gx/domain/contacts"
import { seedDemoVault, type SeededShipmentIndexRow } from "../../demo/seed-vault"
import { QUOTE_TTL_MS } from "../../pricing/quote/engine"
import { noPickupMessage, posCodMessage, SPX_NO_SLOT_AT_ISSUE_MESSAGE } from "../../pricing/quote/messages"
import { counterHome, dailyStatsOf, ownerDashboard, type CounterHome, type OwnerDashboard } from "../../analytics/queries"
import { resolveCustom, resolvePreset, WIB_OFFSET_MS, type Period } from "@gx/domain/period"
import { DEFAULT_PACKING, maskNpwp, parseBusiness, parsePacking, parseProfile, parseReceipt } from "./settings"
import { exportCsv, listShipments, tabCounts, type ListQuery, type ListRow, type Tab } from "./listing"
import { applyInvoice, claimRefund, FINAL_STATUSES, payClaimFromMirror, roundIdr, settleBalance } from "./finance"
import { financeView, type FinanceView } from "./finance/view"
import { financeCsv, financeRows, mutationDetail, payableRows, type CsvKind, type FinanceKind, type FinanceRow, type Jenis, type MutationDetail, type Paged, type PayableRow, type Range } from "./finance/lists"
import { accessFacts, activityFacts, type AccessSql, type ActivityFacts } from "./finance/activity"
import { BALANCE_FRESH_MS, balanceSufficient } from "./finance/reserve"
import { batchView, handover as handoverBatch, listBatches as listPickupBatches, openBatch as openPickupBatch, pickupQueue, scan as scanParcel, undoHandover, unscan as unscanParcel, type BatchView, type PickupError, type QueueGroup, type ScanResult } from "./pickup"
import { choosePickupSlot, pickupHour, reservedSlots, type SpxWindows } from "./pickup/slot"
import { changeCondition as changeReturnCondition, closeElsewhere, desk as returnDesk, findForIntake, handback as returnHandback, intake as returnIntake, issueCode as issueReturnCode, RETURN_OFF_ACTION, returnRecord, returnsElsewhereHint, type Condition, type ReturnError, type ReturnRecord } from "./returns"
import { BILLED_GRAM_SQL, bucketCounts, claimUnfiled, closeClaim, courierCancel, expireClaims, isReportedLost, listBucket, moveClaim, noteConflict, openClaim, syncClaimsFromTickets, type Bucket, type ExceptionError, type ExceptionRow, type StuckAge } from "./exceptions"
import { insertDraft, parseDraft, publicLogo, publicProfile, publicShell, publicTrack, purgeDrafts, readDraft, unlock as unlockTrack, type DraftInput, type DraftRow, type PublicProfile, type PublicShell, type PublicTrack } from "./minisite"
import { checkPreset, claimPreset, maskingState, printedIdentity, readSettings, releasePreset, writeSettings, type Platform, type SettingsInput } from "./masking"
import { isSenderMasked, maskPhone } from "@gx/domain/masking"
import type { MaskPreset } from "@gx/domain/masking"
import type { LabelData, LabelFormat } from "@gx/thermal-print"
import { labelDataFrom } from "../../labels/build"
import type { MediaPurpose } from "../../media"
import { eventKeyOf, newPathToken, usesPartnerWebhook, verifySignature, type VerifyFailure } from "../../webhooks/verify"
import { mergeSnapshot, SnapshotDiff, type MergeReport } from "./restore/merge"
import { holdToKeep, moveRestore, readRestore, restoreSnapshotKey } from "./restore/state"
import { closeUnknownCancel, codOutcomeOf, dueTimers, flagStuck, keepReturnAddressFlag, movedByCourier, nextTimerAt, pollCandidates, readPolledOrder, readShipment, recordProviderObservation, returnElsewhere, setDispatchStatus, setTimer, settleMovedCancel, findShipment, type PolledOrder, type ShipmentRow, type TimerName } from "./status"
import {
  armTicketTimer,
  authorAt,
  findSellerMessage,
  isReturn,
  isTicketId,
  listTicketRows,
  msOf,
  readMirror,
  readSync,
  rowOf,
  setHandled,
  syncRetryAt,
  ticketAuthors,
  TICKET_COPY,
  ticketBadge,
  ticketCounts,
  ticketCourier,
  ticketError,
  ticketHints,
  ticketHealth,
  ticketTiming,
  upsertTicket,
  walkTickets,
  type CreateInput,
  type FieldError,
  type ListQuery as TicketListQuery,
  type SyncState,
  type TicketCounts,
  type TicketMirror,
  type TicketRow,
} from "./tickets"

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

type ReceiverScoreCacheRow = { phone: string; state: "ok" | "forbidden" | "limited"; grade: string | null; approximate: number; average_rate_x10: number | null; total: number; delivered: number; rts: number; fetched_at: number }
export type ReceiverScoreView =
  | { state: "ok"; grade: string | null; approximate: boolean; averageRate: number | null; total: number; delivered: number; rts: number; fetchedAt: number }
  | { state: "forbidden" | "limited" | "unavailable" | "invalid" }
const RECEIVER_SCORE_TTL_MS = 24 * 3_600_000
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

/** Issue rate limit per gerai (spec 10 §4.4). */
const ISSUES_PER_MINUTE = 20
/** Mengantar numbers these resi itself and takes one create at a time per account (create-order "Batch Concurrency"). J&T ECO books `JT`. */
const ONE_CREATE_AT_A_TIME = ["JT", "SiCepat"]
/** Busy answers one Paket Massal row takes before it counts as failed (30 s apart), so a stuck account ends the batch. */
const BULK_BUSY_TRIES = 5
/** Anteraja deletes an order only 5 minutes after it was created (delete-orders). */
const ANTERAJA_CANCEL_AFTER_MS = 5 * 60_000
/** Mengantar statuses in which an order can still be deleted (delete-orders); any other one is past pickup. */
const DELETABLE = ["", "ACTIVE", "ERROR", "PENDING PICKUP", "PICKUP FAILED", "PICKUP_FAILED_API"]

/** `courier=all` rate keys that differ from the catalog service code (v2.0.0 answers `SAP`, books `Sap`). */
const RATE_KEY_TO_SERVICE: Record<string, string> = { SAP: "Sap", SAPCargo: "SapCargo" }
/** The courier that picks up a service: its cargo, ECO and Lite rows have no pickup of their own. */
const courierOfService = (service: string) => (service === "JTEco" ? "JT" : service === "SAPLite" ? "Sap" : service.replace(/Cargo$/, ""))

/** Any of the flags Seller Web reads as "Pickup tidak tercover"; a missing or null flag is unknown, not "no pickup". */
const noPickup = (r: CourierRate) => r.unsupportedPickup === true || r.unsupportedOriginSicepat === true || r.unsupportedOriginSpx === true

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
}

/** One proof-of-delivery link of the courier; `date` in epoch ms, null when Mengantar sent none. */
export type ProofLink = Omit<DeliveryProof, "date"> & { date: number | null }

/** The Mengantar balance as last read, for the owner: `balance_note` says why the newest read brought nothing. */
export type BalanceView = { synced_balance_idr: number | null; balance_at: number | null; balance_note: string | null }
/** Result of issuing, reading back or paying one INV. */
export type IssueResult = { ok: true; value: { state: string; awb: string | null } & Partial<CauseFields> } | { ok: false; refused?: VaultRefusal; error?: DispatchError }

/** How old a balance may be after a refusal or an owner's `Cek Saldo`; anything else accepts `BALANCE_FRESH_MS`. */
const BALANCE_RECHECK_MS = 10_000
const BALANCE_TIMEOUT_MS = 3_000
const NO_ADVICE: ShipmentDetail["preflight"] = { balance_sufficient: null, synced_balance_idr: null, balance_at: null, balance_note: null, estimated_debit_idr: null }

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

function summaryOf(rows: Array<{ shipment_slug: string | null; dispatch_state: string | null; awb_number: string | null; dispatch_attempted_at: number | null } & CauseFields>): BulkSummary {
  const n: BulkSummary = { issued: 0, waiting_balance: 0, rejected: 0, unknown: 0, not_sent: 0, cancelled: 0 }
  for (const r of rows) {
    if (!r.shipment_slug) continue
    if (r.dispatch_state === "cancelled") n.cancelled++
    else if (r.dispatch_state === "cancel_unknown") n.unknown++
    else if (r.awb_number) n.issued++
    else if (r.cause === "balance") n.waiting_balance++
    else if (r.cause === "unknown" || r.cause === "awb_pending") n.unknown++
    // Refused for the account or a busy Mengantar and still in the queue: it is sent again, so it was not rejected.
    else if (r.cause === "not_issued" || r.cause === "in_progress" || r.dispatch_attempted_at === null) n.not_sent++
    else n.rejected++
  }
  return n
}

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
  | { kind: "list"; counts: Record<Bucket, number>; rows: ExceptionRow[] }
  | { kind: "claim"; id: string; deadline_at: number | null }
  | { kind: "moved" }
export type ClaimPacket = { slug: string; kind: string; status: string; deadline_at: number | null; note: string | null; evidenceKeys: string[]; awb_number: string; courier_code: string; mengantar_order_code: string | null; actual_weight_gram: number | null; billable_weight_gram: number | null; content_declaration_text: string | null; cod_goods_amount_idr: number | null; issued_at: number | null; cod_fee_mode: string | null; cod_collection_total_idr: number | null; /** Goods value given at the counter, 0 = none; null without a quote. */ declared_value_idr: number | null }

export type { PublicProfile, PublicShell, PublicTrack, DraftRow }
export type TicketListValue = { items: TicketRow[]; counts: TicketCounts; tab: string; page: number; pages: number; total: number; syncedAt: number | null; syncState: SyncState }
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
type TicketsError = FieldError & { retryAt?: number }


export type ShippingReadiness = { pickup: boolean; pinpoint: boolean; dropshipper: "off" | "on" | "refused"; score: "on" | "off" | "unknown" }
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

const HOUR = 3600_000
/** A create or cancel in flight this long has nobody waiting for it any more (`adoptInterrupted`). */
const INFLIGHT_STALE_MS = 90_000
const POLL_INTERVAL_INACTIVE_MS = HOUR // PR-02b polling floor while the webhook is not active
const POLL_INTERVAL_ACTIVE_MS = 24 * HOUR // daily reconcile: Mengantar never resends updates missed while paused
const INBOX_RESEND_AFTER_MS = 10 * 60_000
const INBOX_RETENTION_MS = 30 * 24 * HOUR
const POLL_BATCH = 50
const ROTATION_STALE_MS = 5 * 60_000
/** Orders read back from Mengantar in one repair call of a restore (one request each; the operator calls again). */
const READ_BACK_PER_CALL = 40
/** An INV the restore repair could not settle against Mengantar, with the reason the operator sees. */
export type UnresolvedInv = { slug: string; why: "NOT_READ_YET" | "NO_INV_ROW" | "NO_KEY" | "READ_FAILED" | "ORDER_NOT_FOUND" | "ORDER_PENDING" | "STILL_ACTIVE" | "AWB_DIFFERS" }
/**
 * Mengantar answers an invalid, replaced or unpermitted key with `403 "Not allowed"`: without a code, or with
 * `NOT_ALLOWED` on pay-unpaid. A 403 with any other code or text has another cause.
 */
export const isKeyRejected = (err: unknown) => err instanceof MengantarError && err.status === 403 && (!err.code || err.code === "NOT_ALLOWED") && /^not allowed\.?$/i.test(err.message.trim())
/** The account or this system was refused, not the parcel; `null` for every other error. */
function accessRefusal(err: unknown): { code: AccessCode; message: string } | null {
  if (isKeyRejected(err)) return { code: "KEY_REJECTED", message: ACCESS_COPY.KEY_REJECTED }
  if (err instanceof MengantarError && err.status === 403 && (err.code === "IP_NOT_ALLOWED" || /^forbidden\.?$|\bip\b.{0,40}(not allowed|blocked)/i.test(err.message.trim()))) return { code: "ACCESS_BLOCKED", message: ACCESS_COPY.ACCESS_BLOCKED }
  return null
}
/** The refusal of `keyForDispatch` as the answer of an issue or a payment. */
const keyRefusal = (code: "KEY_ROTATING" | "NO_KEY" | "KEY_REJECTED"): DispatchError => ({
  status: 409,
  code,
  message: code === "KEY_REJECTED" ? ACCESS_COPY.KEY_REJECTED : code === "KEY_ROTATING" ? "Kunci Mengantar sedang diganti. Coba lagi sebentar lagi." : "Gerai belum terhubung ke Mengantar.",
})
/** Account-wide or passing refusals: a Paket Massal row that got one is sent again later, so it keeps its cap reservation. */
const RESUMABLE = ["KEY_REJECTED", "ACCESS_BLOCKED", "PROVIDER_BUSY"]

export type VaultResult<T> = { ok: true; value: T } | { ok: false; refused: VaultRefusal }

const IDENTITY_DDL = "CREATE TABLE IF NOT EXISTS vault_identity (id INTEGER PRIMARY KEY CHECK (id = 1), tenant_id TEXT NOT NULL CHECK (length(tenant_id) > 0), created_at INTEGER NOT NULL)"

/**
 * One object per tenant (ADR-0004, ADR-0006), addressed only through `vaultFor(env, tenantId)` with a tenant id from a
 * verified host or session. The object records its tenant id on the first `migrate` and refuses any other id, so a
 * mis-addressed stub can never read or write another tenant's rows.
 */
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
const CLAIM_DUE_MS = 3 * 86_400_000

/** How long a start of the object waits for D1 to say whether a restore holds it. */
const HOLD_READ_MS = 3_000

/** Thrown inside a materialization transaction to roll it back whole when the API key's cap would be exceeded. */
class CapReached extends Error {}

/** WIB calendar day of an instant (`GET /order` `dateRange` counts whole WIB days). */
const wibDay = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10)

/** COD orders are not charged at creation, so their read-back never means "waiting for balance". */
const codOf = (sql: SqlStorage, slug: string) => (sql.exec<{ m: string | null }>("SELECT cod_fee_mode AS m FROM shipments WHERE slug = ?", slug).toArray()[0]?.m ?? "none") !== "none"

type Found = { item: OrderItem; batchId: string | null; batchCode: string | null }

/**
 * The order an issue created, read back by what `GET /order` searches: the receiver name of the request (the INV
 * travels as `destinationMark`, which the search does not cover), on the WIB days since the attempt, matched by INV.
 */
async function findIssued(client: ReturnType<typeof publicClient>, slug: string, journal: { created_at: number; request_json: string | null } | undefined, recipientJson: string | null, now: number): Promise<OrderItem | null> {
  const fromRequest = journal?.request_json ? (JSON.parse(journal.request_json) as { orders?: Array<{ customerName?: unknown }> }).orders?.[0]?.customerName : undefined
  const fromRow = recipientJson ? (JSON.parse(recipientJson) as { name?: unknown }).name : undefined
  const name = typeof fromRequest === "string" ? fromRequest : typeof fromRow === "string" ? fromRow : ""
  const dateRange = { startDate: wibDay(journal?.created_at ?? now - 2 * 86_400_000), endDate: wibDay(now) }
  let cursor: string | null = null
  // lazy: five pages of 100 orders to one receiver since the attempt; past that the order reads as not found and the
  // same-key resend below settles it while the key lives.
  for (let page = 0; page < 5; page++) {
    const list = await client.listOrders({ keyword: name.trim() || undefined, dateRange, size: 100, cursor })
    const hit = list.items.find((o) => (o.destinationMark ?? "").toUpperCase() === slug.toUpperCase())
    if (hit) return hit
    if (!list.nextCursor) return null
    cursor = list.nextCursor
  }
  return null
}

/**
 * The journaled create request sent again under its own key and body (Mengantar docs: a timeout is retried with the
 * same key and the exact same body). The answer names the order (a replay, or the only create), refuses (nothing was
 * created, the key is released), or leaves it pending. A replayed failure, a replay without an order, or UNRESOLVED
 * defers to the read-back that just found nothing, so a new key may follow.
 */
async function resendCreate(client: ReturnType<typeof publicClient>, idem: string, requestJson: string): Promise<Found | "refused" | "pending"> {
  try {
    const res = await client.createOrder(JSON.parse(requestJson) as Parameters<typeof client.createOrder>[0], idem)
    const item = res.data[0]
    if (res.success && item?.ORDER_ID) return { item, batchId: res.batch_id ?? null, batchCode: res.batch ?? null }
    return "refused"
  } catch (err) {
    const e = err as { ambiguous?: boolean; code?: string | null; status?: number | null; idempotentReplayed?: boolean }
    if (e.code === "IDEMPOTENCY_REQUEST_IN_PROGRESS" || e.code === "IDEMPOTENCY_KEY_REUSED") return "pending"
    if (e.idempotentReplayed || e.code === "IDEMPOTENCY_REQUEST_UNRESOLVED") return "refused"
    // Only a validation refusal says the request itself cannot create an order; 401/403/408/429 are answered before
    // Mengantar looks at the key and say nothing about the first attempt.
    if (!e.ambiguous && (e.status === 400 || e.status === 422)) return "refused"
    return "pending"
  }
}

export class GeraiVaultDO extends DurableObject<Env> {
  /**
   * A point-in-time restore starts the object again without its hold, and most calls look for it only in the object. So
   * D1 is asked before the first call of any start. Never throws and never waits long: that would reset the object, or
   * hold up a gerai that has no restore. What an unanswered question means is up to `heldOrUnknown`.
   */
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => {
      const id = this.tenantId()
      if (id) await Promise.race([this.onHold(id).catch(() => undefined), new Promise((r) => setTimeout(r, HOLD_READ_MS))])
    })
  }

  private flushing: Promise<{ delivered: number; failed: number }> | null = null

  /** Read-only. */
  protected tenantId(): string | null {
    if (!tableExists(this.ctx.storage, "vault_identity")) return null
    const row = this.ctx.storage.sql.exec<{ tenant_id: string }>("SELECT tenant_id FROM vault_identity WHERE id = 1").toArray()[0]
    return row?.tenant_id ?? null
  }

  /** Bind this object to its tenant (idempotent) and migrate to `target`. Used by onboarding and `pnpm do:migrate`. */
  async migrate(tenantId: string, target: number = TENANT_SCHEMA_VERSION): Promise<MigrateResult> {
    if (typeof tenantId !== "string" || tenantId.length === 0) return { ok: false, refused: "TENANT_MISMATCH" }
    if (!Number.isSafeInteger(target) || target < 0 || target > TENANT_MIGRATIONS.length) return { ok: false, refused: "UNKNOWN_TARGET" }
    const bound = this.tenantId()
    if (bound !== null && bound !== tenantId) return { ok: false, refused: "TENANT_MISMATCH" }
    // On hold for a restore: empty tables here would look like a restored gerai and be released as one. Without D1 a
    // hold cannot be ruled out either.
    if (await this.onHold(tenantId).catch(() => true)) return { ok: false, refused: "TENANT_NOT_READY" }
    if (bound === null) {
      this.ctx.storage.transactionSync(() => {
        this.ctx.storage.sql.exec(IDENTITY_DDL)
        this.ctx.storage.sql.exec("INSERT INTO vault_identity (id, tenant_id, created_at) VALUES (1, ?, ?)", tenantId, Date.now())
      })
    }
    return applyTenantMigrations(this.ctx.storage, TENANT_MIGRATIONS, target)
  }

  async schemaState(): Promise<SchemaState & { tenantId: string | null }> {
    return { ...readSchemaState(this.ctx.storage), tenantId: this.tenantId() }
  }

  /**
   * Guard every feature RPC: right tenant, current schema, not in recovery. Returns a refusal code instead of throwing,
   * so a refusal crosses the RPC boundary as data (no remote exception, no partial work).
   *
   * Zero-downtime forward upgrade (ADR-0006 §4 amendment / DEC-254): an already-provisioned, healthy object
   * (`version > 0 && state === "ok"`) behind `TENANT_SCHEMA_VERSION` upgrades synchronously on first RPC so deploys
   * incur 0 ms `503 TENANT_NOT_READY` downtime. Unprovisioned objects (`version === 0`), objects in `recovery`, and
   * objects ahead of code (`version > TENANT_SCHEMA_VERSION`) still refuse. So does an object on hold for a restore.
   */
  protected refusal(tenantId: string): VaultRefusal | null {
    const bound = this.tenantId()
    if (bound !== tenantId) return bound ? "TENANT_MISMATCH" : "TENANT_NOT_PROVISIONED"
    if (this.heldOrUnknown(tenantId)) return "TENANT_NOT_READY"
    const s = readSchemaState(this.ctx.storage)
    if (s.state !== "ok") return "TENANT_NOT_READY"
    if (s.version === TENANT_SCHEMA_VERSION) return null
    if (s.version > 0 && s.version < TENANT_SCHEMA_VERSION) {
      const r = applyTenantMigrations(this.ctx.storage, TENANT_MIGRATIONS, TENANT_SCHEMA_VERSION)
      if (r.ok) return null
    }
    return "TENANT_NOT_READY"
  }

  /** Allocates one INV slug (feature tasks call `allocateSlug` inside their own transaction instead). */
  async allocateSlug(tenantId: string, purpose: SlugPurpose): Promise<VaultResult<string>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: allocateSlug(this.ctx.storage, purpose, Date.now()) }
  }

  /** Case-insensitive existence check (`INV 8K4M2P7`, `#8k4m2p7`, `8k4m2p7`). */
  async slugExists(tenantId: string, input: string): Promise<VaultResult<boolean>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const slug = normalizeSlug(input)
    return { ok: true, value: slug !== null && slugTaken(this.ctx.storage, slug) }
  }

  // ---- Mengantar connection (TASK-203) --------------------------------------------------------------------------

  async connectionView(tenantId: string): Promise<VaultResult<ConnectionView | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: viewOf(readConnection(this.ctx.storage.sql)) }
  }

  /** Records an onboarding step; a key, when given, is encrypted before it touches storage. */
  async recordOnboarding(
    tenantId: string,
    step: {
      environment: "sandbox" | "production"
      state: OnboardingState
      sellerId?: string | null
      externalUserId?: string | null
      apiKey?: string | null
      /** Write only if the row still has this seller and key version with no rotation running (stale-read fence). */
      expect?: { sellerId: string | null; keyVersion: number }
    },
  ): Promise<VaultResult<ConnectionView | null> | { ok: false; refused: "KEY_ROTATING" | "ALREADY_CONNECTED" }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const now = Date.now()
    const encrypted = step.apiKey ? await encryptString(this.env.KEK_SECRET, step.apiKey, `seller-key:${tenantId}`) : undefined
    // Checked at commit time (after the await above, with no await until the write): a new key never lands during a
    // seller-key rotation, and BYOK never overwrites a Partner-connected seller.
    const cur = readConnection(this.ctx.storage.sql)
    if (step.apiKey && cur && cur.rotation_state !== "idle") return { ok: false, refused: "KEY_ROTATING" }
    if (step.expect && (!cur || cur.seller_id !== step.expect.sellerId || cur.key_version !== step.expect.keyVersion || cur.rotation_state !== "idle")) {
      return { ok: false, refused: "KEY_ROTATING" }
    }
    if (step.state === "byok_connected" && cur?.onboarding_state === "connected") return { ok: false, refused: "ALREADY_CONNECTED" }
    upsertConnection(
      this.ctx.storage.sql,
      tenantId,
      {
        environment: step.environment,
        onboarding_state: step.state,
        ...(step.sellerId !== undefined ? { seller_id: step.sellerId } : {}),
        ...(step.externalUserId !== undefined ? { external_user_id: step.externalUserId } : {}),
        ...(encrypted ? { encrypted_api_key: encrypted, key_version: (cur?.key_version ?? 0) + 1, webhook_state: cur?.webhook_state === "active" ? "active" : "awaiting_seller_setup" } : {}),
      },
      now,
    )
    // A pasted key may belong to another Mengantar account, where the saved dropshippers do not exist. (A Partner key
    // rotation keeps the account, and them.)
    if (encrypted && step.state === "byok_connected") {
      this.ctx.storage.sql.exec("UPDATE sender_contacts SET mengantar_dropshipper_id = NULL, mengantar_dropshipper_key = NULL WHERE mengantar_dropshipper_id IS NOT NULL")
      this.ctx.storage.sql.exec("UPDATE tenant_settings SET mengantar_dropshipper_state = NULL")
      // Mengantar's refusals of the score were about the old account.
      this.ctx.storage.sql.exec("DELETE FROM receiver_score_cache WHERE state != 'ok'")
    }
    this.ctx.storage.sql.exec(
      "INSERT INTO audit_logs (id, tenant_id, at, actor_type, action, target_type, metadata_json) VALUES (?, ?, ?, 'system', 'mengantar.onboarding', 'mengantar_connection', ?)",
      crypto.randomUUID(),
      tenantId,
      now,
      JSON.stringify({ state: step.state, sellerId: step.sellerId ?? null, keyStored: !!encrypted }),
    )
    if (step.state === "provider_restricted") {
      // From here on the finance cron leaves this gerai out (`financeRun`).
      this.scheduleFinanceSync(now)
      await this.armAlarm()
    }
    return { ok: true, value: viewOf(readConnection(this.ctx.storage.sql)) }
  }

  /**
   * Mengantar restricted the seller (deactivated, or its key switched off). A stored key may still be accepted there, but
   * it starts nothing new until the reconnect: no order, payment, quote, balance or finance sync. What concerns parcels
   * already at Mengantar goes on: status, read-backs, cancel and tickets.
   */
  private restricted(): boolean {
    return readConnection(this.ctx.storage.sql)?.onboarding_state === "provider_restricted"
  }

  /**
   * Decrypts the seller key for a server-side Mengantar call; never returned through a public API. It answers for a
   * restricted seller too: a caller that starts something new asks `restricted()` first.
   */
  protected async sellerKey(tenantId: string): Promise<{ key: string; version: number } | null> {
    const row = readConnection(this.ctx.storage.sql)
    // Rotation fence (ADR-0004 §5): no Mengantar call with a key that may be replaced right now.
    if (!row?.encrypted_api_key || row.rotation_state !== "idle") return null
    return { key: await decryptString(this.env.KEK_SECRET, row.encrypted_api_key, `seller-key:${tenantId}`), version: row.key_version }
  }

  // ---- Mengantar balance on demand (spec 09 §3.1) ------------------------------------------------------------------

  private balanceTry: Promise<void> | null = null

  /** The newest known balance: from a finance sync or an on-demand read, whichever is later. */
  private knownBalance(): { idr: number | null; at: number | null } {
    const c = this.ctx.storage.sql.exec<{ b: number | null; t: number | null }>("SELECT synced_balance_idr AS b, last_invoice_synced_at AS t FROM mengantar_connections LIMIT 1").toArray()[0]
    if (!c || c.b === null) return { idr: null, at: null }
    const at = Math.max(c.t ?? 0, this.ctx.storage.kv.get<number>("balance_read_at") ?? 0)
    // A reading Mengantar has since contradicted (`shortBalance`) has no time: it proves nothing any more.
    return { idr: c.b, at: at > (this.ctx.storage.kv.get<number>("balance_doubted_at") ?? 0) ? at : null }
  }

  /**
   * Mengantar just said the balance does not cover this INV. A known balance that does cover it was read before
   * something else was charged, so it is not reused, however young: the page must not answer "enough, press pay".
   */
  private shortBalance(tenantId: string, slug: string): Promise<BalanceView> {
    const known = this.knownBalance()
    const debit = this.waitingDebit(slug)
    if (known.idr !== null && known.at !== null && (debit === null || known.idr >= debit)) this.ctx.storage.kv.put("balance_doubted_at", Date.now() - 1) // before the read that follows, after any that already runs
    return this.freshBalance(tenantId, BALANCE_RECHECK_MS)
  }

  /**
   * The balance no older than `maxAgeMs`, read from Mengantar when needed: one short call at a time, never polled. A
   * failed try is reused for the same time, so a slow Mengantar costs one wait and not one per request; it leaves the
   * older balance and its time as they were.
   */
  private async freshBalance(tenantId: string, maxAgeMs: number): Promise<BalanceView> {
    const kv = this.ctx.storage.kv
    const recent = (at: number | null | undefined) => typeof at === "number" && Date.now() - at <= maxAgeMs
    const view = (note: string | null): BalanceView => {
      const b = this.knownBalance()
      return { synced_balance_idr: b.idr, balance_at: b.at, balance_note: note }
    }
    if (recent(this.knownBalance().at)) return view(null)
    if (this.restricted()) return view("Saldo belum bisa dibaca karena akun Mengantar gerai ini sedang dibatasi.")
    const failed = () => kv.get<{ at: number; note: string }>("balance_read_failed")
    if (!recent(failed()?.at)) {
      this.balanceTry ??= this.readBalance(tenantId).finally(() => (this.balanceTry = null))
      await this.balanceTry
    }
    return view(recent(this.knownBalance().at) ? null : (failed()?.note ?? null))
  }

  /** One `GET /invoices?size=1`: its `balance` is the current one. Not a finance sync: no row is stored. Never throws. */
  private async readBalance(tenantId: string): Promise<void> {
    const kv = this.ctx.storage.kv
    const at = Date.now()
    try {
      // The snapshot of a restore must stay as it was taken.
      if (await this.onHold(tenantId)) return
      const key = await this.sellerKey(tenantId)
      if (!key) return
      const page = await publicClient(this.env, key.key, tenantId).invoices({ size: 1 }, BALANCE_TIMEOUT_MS)
      const idr = roundIdr(page.balance)
      if (idr === null) throw new Error("no balance")
      this.ctx.storage.transactionSync(() => {
        // A sync that finished meanwhile is newer, and a replaced key may belong to another account.
        if (this.holdId() !== null || !this.keyVersionCurrent(key.version) || (this.knownBalance().at ?? 0) > at) return
        this.ctx.storage.sql.exec("UPDATE mengantar_connections SET synced_balance_idr = ?", idr)
        kv.put("balance_read_at", at)
        kv.delete("balance_read_failed")
      })
    } catch (err) {
      kv.put("balance_read_failed", { at, note: isKeyRejected(err) ? "Saldo belum bisa dibaca: periksa izin Check balance pada API key di Mengantar." : "Saldo belum bisa dibaca dari Mengantar. Coba lagi sebentar lagi." })
    }
  }

  /** Does the balance cover each debit? A known balance that covers all of them costs no call, unless `fresh` asks. */
  private async coverage(tenantId: string, debits: Array<number | null>, fresh = false): Promise<BalanceView & { sufficient: Array<boolean | null> }> {
    const known = this.knownBalance()
    const low = fresh || debits.some((d) => d !== null && (known.idr === null || known.at === null || known.idr < d))
    const b: BalanceView = low ? await this.freshBalance(tenantId, BALANCE_FRESH_MS) : { synced_balance_idr: known.idr, balance_at: known.at, balance_note: null }
    const now = Date.now()
    return { ...b, sufficient: debits.map((d) => balanceSufficient({ idr: b.synced_balance_idr, at: b.balance_at }, d, now)) }
  }

  /** `Cek Saldo` (owner only; the route enforces it). */
  async refreshBalance(tenantId: string): Promise<VaultResult<BalanceView>> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: await this.freshBalance(tenantId, BALANCE_RECHECK_MS) }
  }

  /** The Non-COD cards of a quote against the balance; advisory only. */
  async balanceCovers(tenantId: string, debits: number[]): Promise<VaultResult<BalanceView & { sufficient: Array<boolean | null> }>> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: await this.coverage(tenantId, debits) }
  }

  /** The debit an INV is waiting for: its own when a Non-COD draft, the whole held batch when it waits for balance. */
  private waitingDebit(slug: string): number | null {
    const sql = this.ctx.storage.sql
    const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; mengantar_batch_object_id: string | null }) | null
    const q = latestQuote(sql, slug)
    const debitOf = (x: QuoteRow | null) => (x ? x.provider_net_shipping_idr + (x.insurance_fee_idr ?? 0) : null)
    if (s?.dispatch_state === "draft" && q?.cod_fee_mode === "none") return debitOf(q)
    if (s && noResi(sql, slug)?.cause === "balance") {
      const held = sql.exec<{ slug: string }>("SELECT slug FROM shipments WHERE dispatch_state = 'provider_unpaid_hold' AND (slug = ?1 OR mengantar_batch_object_id = ?2)", slug, s.mengantar_batch_object_id).toArray()
      const each = held.map((h) => debitOf(latestQuote(sql, h.slug)))
      return each.some((d) => d === null) ? null : each.reduce<number>((a, d) => a + d!, 0)
    }
    return null
  }

  private async preflight(tenantId: string, slug: string): Promise<ShipmentDetail["preflight"]> {
    const debit = this.waitingDebit(slug)
    if (debit === null) return { ...NO_ADVICE }
    // A hold is proof of a short balance: only a reading made since may say that it is enough now.
    const held = (readShipment(this.ctx.storage.sql, slug) as (ShipmentRow & { dispatch_state: string }) | null)?.dispatch_state === "provider_unpaid_hold"
    const { sufficient, ...b } = await this.coverage(tenantId, [debit], held)
    const old = held && (b.balance_at === null || Date.now() - b.balance_at > BALANCE_FRESH_MS)
    return { ...b, balance_sufficient: old ? null : sufficient[0]!, estimated_debit_idr: debit }
  }

  // ---- Contacts (TASK-302) -----------------------------------------------------------------------------------------

  /**
   * TASK-740: does Mengantar still accept the stored key? One keyed area search (Mengantar validates the key there).
   * `rejected` only for the bare `403 "Not allowed"` an invalid or replaced key gets; any other failure is `unknown`.
   */
  async probeKey(tenantId: string): Promise<VaultResult<"ok" | "rejected" | "unknown" | "none">> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const key = await this.sellerKey(tenantId)
    if (!key) return { ok: true, value: "none" }
    try {
      await publicClient(this.env, key.key, tenantId).searchArea("coblong")
      return { ok: true, value: "ok" }
    } catch (err) {
      return { ok: true, value: isKeyRejected(err) ? "rejected" : "unknown" }
    }
  }

  /**
   * Mengantar receiver score for one phone (DEC-238, getReceiverScoreByNumberUser), cached 24 h per phone in the
   * object. A refusal is about the account, not the phone: a 403 (not whitelisted) answers for every phone for 24 h and
   * a 429 (daily limit) until the end of that WIB day, so the counter never hammers it. The score covers every
   * Mengantar seller; it only informs the COD risk badge, never blocks a shipment.
   */
  async receiverScore(tenantId: string, rawPhone: unknown, now: number = Date.now()): Promise<VaultResult<ReceiverScoreView>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const phone = normalizePhone08(rawPhone)
    if (!phone) return { ok: true, value: { state: "invalid" } }
    const sql = this.ctx.storage.sql
    const view = (r: ReceiverScoreCacheRow): ReceiverScoreView =>
      r.state === "ok" ? { state: "ok", grade: r.grade, approximate: r.approximate === 1, averageRate: r.average_rate_x10 === null ? null : r.average_rate_x10 / 10, total: r.total, delivered: r.delivered, rts: r.rts, fetchedAt: r.fetched_at } : { state: r.state }
    const cached = sql.exec<ReceiverScoreCacheRow>("SELECT * FROM receiver_score_cache WHERE phone = ? AND state = 'ok' AND fetched_at > ?", phone, now - RECEIVER_SCORE_TTL_MS).toArray()[0]
    if (cached) return { ok: true, value: view(cached) }
    const standing = this.scoreRefusal(now)
    if (standing) return { ok: true, value: { state: standing } }
    const key = this.restricted() ? null : await this.sellerKey(tenantId)
    if (!key) return { ok: true, value: { state: "unavailable" } }
    let row: ReceiverScoreCacheRow
    try {
      const s = await publicClient(this.env, key.key, tenantId).receiverScore(phone)
      row = { phone, state: "ok", grade: s.grade, approximate: s.approximate ? 1 : 0, average_rate_x10: s.averageRate === null ? null : Math.round(s.averageRate * 10), total: s.total, delivered: s.delivered, rts: s.rts, fetched_at: now }
    } catch (err) {
      const status = (err as { status?: number | null }).status
      if (status !== 403 && status !== 429) return { ok: true, value: { state: "unavailable" } }
      // The gerai pasted another key while this ran: the refusal is about the account it left.
      if (!this.keyVersionCurrent(key.version)) return { ok: true, value: { state: "unavailable" } }
      // Mengantar gives a rejected key the same bare 403 as an account without the score: only a key it still accepts
      // elsewhere proves the second, and only that is kept.
      if (status === 403) {
        const probe = isKeyRejected(err) ? await this.probeKey(tenantId) : null
        if (!probe?.ok || probe.value !== "ok" || !this.keyVersionCurrent(key.version)) return { ok: true, value: { state: "unavailable" } }
      }
      row = { phone, state: status === 403 ? "forbidden" : "limited", grade: null, approximate: 0, average_rate_x10: null, total: 0, delivered: 0, rts: 0, fetched_at: now }
    }
    sql.exec(
      "INSERT OR REPLACE INTO receiver_score_cache (phone, state, grade, approximate, average_rate_x10, total, delivered, rts, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      row.phone, row.state, row.grade, row.approximate, row.average_rate_x10, row.total, row.delivered, row.rts, row.fetched_at,
    )
    return { ok: true, value: view(row) }
  }

  /** Mengantar's refusal that still stands for the whole account, if any. */
  private scoreRefusal(now: number): "forbidden" | "limited" | null {
    const dayStart = Math.floor((now + WIB_OFFSET_MS) / 86_400_000) * 86_400_000 - WIB_OFFSET_MS
    return this.ctx.storage.sql
      .exec<{ state: "forbidden" | "limited" }>("SELECT state FROM receiver_score_cache WHERE (state = 'forbidden' AND fetched_at > ?) OR (state = 'limited' AND fetched_at >= ?) ORDER BY state LIMIT 1", now - RECEIVER_SCORE_TTL_MS, dayStart)
      .toArray()[0]?.state ?? null
  }

  /**
   * `Skor penerima COD` in Pengaturan › Mengantar, from the cache alone. Null while the seller key itself is rejected
   * (the last finance read says so): then the score is not what the owner has to fix.
   */
  async receiverScoreAccess(tenantId: string, now: number = Date.now()): Promise<VaultResult<ReceiverScoreAccess | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    if (/^not allowed\.?$/i.test(sql.exec<{ e: string | null }>("SELECT last_error AS e FROM finance_sync_state WHERE id = 1").toArray()[0]?.e?.trim() ?? "")) return { ok: true, value: null }
    const standing = this.scoreRefusal(now)
    if (standing) return { ok: true, value: standing }
    const last = sql.exec<{ state: string }>("SELECT state FROM receiver_score_cache ORDER BY fetched_at DESC LIMIT 1").toArray()[0]?.state
    // A daily limit of an earlier day is the limit of a feature that is on.
    return { ok: true, value: !last ? "unknown" : last === "forbidden" ? "forbidden" : "active" }
  }

  /** `Cek Lagi` (owner): forget Mengantar's refusals, so the next COD recipient asks again. Good scores stay. */
  async receiverScoreRetry(tenantId: string): Promise<VaultResult<true>> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    this.ctx.storage.sql.exec("DELETE FROM receiver_score_cache WHERE state != 'ok'")
    return { ok: true, value: true }
  }

  async contacts(tenantId: string, op: ContactOp, actorId: string, now: number = Date.now()): Promise<VaultResult<ContactOpResult>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    let out: ContactOpResult = { kind: "none" }
    // An edited recipient phone moves its COD counts in D1 (spec 01 §2.6); the HMACs are async, so they come first.
    let phones: { from: PhoneKey; to: PhoneKey } | null = null
    if (op.op === "update_recipient") {
      const from = contactPhone(sql, "recipient", op.id)
      const to = normalizePhone08(op.input.phone)
      if (from && to && from !== to) phones = { from: { phone: from, hmac: await this.phoneKey(from) }, to: { phone: to, hmac: await this.phoneKey(to) } }
    }
    this.ctx.storage.transactionSync(() => {
      switch (op.op) {
        case "list_senders": {
          const res = searchSenders(sql, op.q ?? "", op.filter ?? "all", op.limit ?? 50, op.page ?? 1, op.archived)
          out = { kind: "senders", ...res, counts: senderCounts(sql) }
          return
        }
        case "list_recipients": {
          const res = searchRecipients(sql, op.q ?? "", op.limit ?? 50, op.page ?? 1, op.archived)
          out = { kind: "recipients", ...res, items: res.items.map((r) => ({ ...r, risk: badgeOf(r) })) }
          return
        }
        case "get_sender": {
          const item = readSender(sql, op.id)
          if (item) {
            item.shipments_count = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE sender_contact_id = ? AND dispatch_state != 'draft'", item.id).one().n
          }
          out = { kind: "sender", item }
          return
        }
        case "get_recipient": {
          const r = readRecipient(sql, op.id)
          if (r) {
            r.shipments_count = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE recipient_contact_id = ? AND dispatch_state != 'draft'", r.id).one().n
          }
          out = { kind: "recipient", item: r ? { ...r, risk: badgeOf(r) } : null }
          return
        }
        case "sender_history": {
          const exists = !!readSender(sql, op.id)
          if (!exists) {
            out = { kind: "contact_history", found: false, items: [], summary: { total: 0, in_progress: 0, delivered: 0, rts: 0, cancelled: 0, total_due_idr: 0, last_shipment_at: null }, total: 0, page: 1, pageSize: op.limit ?? 20, totalPages: 1 }
            return
          }
          out = { kind: "contact_history", found: true, ...contactShipmentHistory(sql, "sender", op.id, op.page ?? 1, op.limit ?? 20) }
          return
        }
        case "recipient_history": {
          const exists = !!readRecipient(sql, op.id)
          if (!exists) {
            out = { kind: "contact_history", found: false, items: [], summary: { total: 0, in_progress: 0, delivered: 0, rts: 0, cancelled: 0, total_due_idr: 0, last_shipment_at: null }, total: 0, page: 1, pageSize: op.limit ?? 20, totalPages: 1 }
            return
          }
          out = { kind: "contact_history", found: true, ...contactShipmentHistory(sql, "recipient", op.id, op.page ?? 1, op.limit ?? 20) }
          return
        }
        case "create_sender":
        case "update_sender": {
          const r = op.op === "create_sender" ? createSender(sql, tenantId, op.input, now) : updateSender(sql, op.id, op.input, now)
          if (r.ok) this.audit(tenantId, now, "user", actorId, op.op === "create_sender" ? "contact.sender_create" : "contact.sender_update", { id: r.value.id })
          out = r.ok ? { kind: "sender", item: r.value } : { kind: "errors", errors: r.errors }
          return
        }
        case "create_recipient":
        case "update_recipient": {
          // Another edit changed the phone while the HMACs were made: nothing is guessed.
          if (op.op === "update_recipient" && phones && contactPhone(sql, "recipient", op.id) !== phones.from.phone) {
            out = { kind: "errors", errors: [{ field: "id", message: "Data kontak ini baru saja berubah. Muat ulang halaman, lalu coba lagi." }] }
            return
          }
          const r = op.op === "create_recipient" ? createRecipient(sql, tenantId, op.input, now) : updateRecipient(sql, op.id, op.input, now)
          if (r.ok) this.audit(tenantId, now, "user", actorId, op.op === "create_recipient" ? "contact.recipient_create" : "contact.recipient_update", { id: r.value.id })
          if (r.ok && phones) moveRisk(sql, r.value.id, phones.from, phones.to, now)
          out = r.ok ? { kind: "recipient", item: { ...r.value, risk: badgeOf(r.value) } } : { kind: "errors", errors: r.errors }
          return
        }
        case "verify_wa": {
          const r = markWaVerified(sql, op.id, actorId, now)
          if (r) this.audit(tenantId, now, "user", actorId, "contact.wa_verified", { id: op.id, method: "operator_confirmed" })
          out = { kind: "sender", item: r }
          return
        }
        case "archive": {
          const done = archiveContact(sql, op.contact, op.id, now)
          if (done) this.audit(tenantId, now, "user", actorId, "contact.archive", { id: op.id, contact: op.contact })
          out = { kind: "archived", done }
          return
        }
        case "badge":
          out = { kind: "badge", badge: badgeForPhone(sql, op.phone) }
          return
        case "recent_inv":
          out = { kind: "recent_inv", slugs: recentInvs(sql, op.senderId, op.recipientId, now) }
          return
      }
    })
    if (phones) await this.armOutbox()
    return { ok: true, value: out }
  }

  /** The D1 `recipient_risk_index` key of a stored `08…` phone. */
  private phoneKey(phone: string): Promise<string> {
    return phoneHmac(this.env.AUTH_SESSION_PEPPER, `62${phone.slice(1)}`)
  }

  /** `Pulihkan` (spec 05 §5.1): owner only; brings an archived contact back; a repeat answers `already`. */
  async unarchiveContact(tenantId: string, kind: ContactKind, id: string, actorId: string, now: number = Date.now()): Promise<{ ok: true; value: { already: boolean } } | { ok: false; refused?: VaultRefusal; error?: { status: number; code: string; message: string } }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const r = this.ctx.storage.transactionSync(() => {
      const out = unarchiveContact(this.ctx.storage.sql, kind, id, now)
      if (out.ok && !out.already) this.audit(tenantId, now, "user", actorId, "contact.unarchive", { id, contact: kind })
      return out
    })
    return r.ok ? { ok: true, value: { already: r.already } } : r
  }

  /** `Hapus Data Pribadi` (IAM-11, spec 05 §5): owner only, irreversible; a repeat answers `already`. */
  async eraseContact(tenantId: string, kind: ContactKind, id: string, actorId: string, now: number = Date.now()): Promise<{ ok: true; value: { already: boolean } } | { ok: false; refused?: VaultRefusal; error?: { status: number; code: string; message: string } }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const phone = contactPhone(sql, kind, id) ?? ""
    const phoneKey = await this.phoneKey(phone)
    const r = this.ctx.storage.transactionSync(() => {
      const out = eraseContact(sql, { kind, id, phone, phoneHmac: phoneKey, dispatching: this.dispatching }, now)
      if (out.ok && !out.already) this.audit(tenantId, now, "user", actorId, "contact.erase", { id, contact: kind })
      return out
    })
    if (!r.ok) return r
    if (!r.already) await this.armOutbox()
    return { ok: true, value: { already: r.already } }
  }

  /**
   * A terminal COD outcome for a recipient: bumps local counters and publishes the absolute, versioned counts to D1
   * `recipient_risk_index` (phone HMAC only) in the same transaction (spec 01 §2.6).
   */
  async recordRecipientCodOutcome(tenantId: string, recipientId: string, outcome: "delivered" | "rts", now: number = Date.now()): Promise<VaultResult<{ delivered: number; rts: number; version: number } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    let phone: string | null
    let key: string
    // The phone may be edited while its HMAC is made: the counts go under the number the contact has now.
    do {
      phone = contactPhone(sql, "recipient", recipientId)
      if (phone === null) return { ok: true, value: null }
      key = await this.phoneKey(phone)
    } while (contactPhone(sql, "recipient", recipientId) !== phone)
    let res: { delivered: number; rts: number; version: number } | null = null
    this.ctx.storage.transactionSync(() => {
      const r = recordCodOutcome(sql, recipientId, outcome, now)
      if (r) res = { delivered: r.delivered, rts: r.rts, version: publishRisk(sql, r.phone, key, 0, now)! }
    })
    await this.armOutbox()
    return { ok: true, value: res }
  }

  // ---- Media (TASK-302): the object owns the index of this gerai's R2 keys ----------------------------------------

  async registerMedia(tenantId: string, m: { key: string; purpose: MediaPurpose; contentType: string; sizeBytes: number; uploadedBy: string }, now: number = Date.now()): Promise<VaultResult<string>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (!m.key.startsWith(`t/${tenantId}/`)) return { ok: false, refused: "TENANT_MISMATCH" }
    const id = crypto.randomUUID()
    this.ctx.storage.sql.exec("INSERT INTO media_objects (id, tenant_id, r2_key, purpose, content_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, tenantId, m.key, m.purpose, m.contentType, m.sizeBytes, m.uploadedBy, now)
    return { ok: true, value: id }
  }

  async mediaIdsForKeys(tenantId: string, keys: string[]): Promise<VaultResult<string[]>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const ids: string[] = []
    for (const k of keys.slice(0, 20)) {
      const r = this.ctx.storage.sql.exec<{ id: string }>("SELECT id FROM media_objects WHERE r2_key = ?", k).toArray()[0]
      if (r) ids.push(r.id)
    }
    return { ok: true, value: ids }
  }

  async mediaKey(tenantId: string, id: string): Promise<VaultResult<{ key: string; contentType: string } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const r = this.ctx.storage.sql.exec<{ r2_key: string; content_type: string }>("SELECT r2_key, content_type FROM media_objects WHERE id = ?", id).toArray()[0]
    return { ok: true, value: r ? { key: r.r2_key, contentType: r.content_type } : null }
  }

  // ---- Layar Pelanggan (TASK-701, spec 03 §5): paired customer displays and the outlet QRIS --------------------------

  async customerDisplayOp(
    tenantId: string,
    userId: string,
    op:
      | { op: "pair"; tokenHash: string }
      | { op: "status" }
      | { op: "unpair" }
      | { op: "state"; input: Record<string, unknown>; seq: number | null; trackingHost: string; resolved?: DisplayResolved; catalog?: Record<string, string> },
    now: number = Date.now(),
  ): Promise<{ ok: true; value: { paired: boolean; pairId: string | null; seq: number; expiresAt: number | null; shiftBound: boolean; hasQris: boolean; state?: DisplayState; stale?: boolean } } | { ok: false; refused?: VaultRefusal; error?: DisplayError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    return this.ctx.storage.transactionSync(() => {
      const hasQris = !!sql.exec<{ q: string | null }>("SELECT qris_media_id AS q FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]?.q
      if (op.op === "pair") {
        if (!/^[0-9a-f]{64}$/.test(op.tokenHash)) return { ok: false as const, error: { status: 400, code: "DISPLAY_INVALID", message: "Permintaan tidak valid." } }
        const p = pairDisplay(sql, userId, op.tokenHash, now)
        this.audit(tenantId, now, "user", userId, "customer_display.pair", { shiftBound: p.shiftBound })
        return { ok: true as const, value: { paired: true, ...p, seq: 0, hasQris } }
      }
      if (op.op === "unpair") {
        if (unpairDisplay(sql, userId, now) > 0) this.audit(tenantId, now, "user", userId, "customer_display.unpair", {})
        return { ok: true as const, value: { ...displayStatus(sql, userId, now), hasQris } }
      }
      if (op.op === "state") {
        const kind = op.input.kind
        let state: DisplayState
        if (kind === "idle") state = { kind: "idle" }
        else if (kind === "checkout") {
          if (!op.resolved) return { ok: false as const, error: { status: 422, code: "DISPLAY_INVALID", message: "Pilih ekspedisi dulu." } }
          const c = parseCheckout(op.input, op.resolved, (name) => packingNameOf(sql, name))
          if (!c.ok) return c
          state = c.value
        } else if (kind === "paid") {
          const p = typeof op.input.slug === "string" ? paidState(sql, op.input.slug.toLowerCase(), op.catalog ?? {}, op.trackingHost) : null
          if (!p) return { ok: false as const, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
          state = p
        } else return { ok: false as const, error: { status: 422, code: "DISPLAY_INVALID", message: "Status layar tidak dikenal." } }
        const applied = setDisplayState(sql, userId, state, now, op.seq)
        // Read after the write: `seq` is the pairing's high-water mark either way (Sol R3-F2).
        const status = displayStatus(sql, userId, now)
        // A live pairing that did not take the write already holds a newer publication: report it, keep it.
        if (applied === 0 && status.paired) return { ok: true as const, value: { ...status, hasQris, stale: true } }
        return { ok: true as const, value: { ...status, hasQris, state } }
      }
      return { ok: true as const, value: { ...displayStatus(sql, userId, now), hasQris } }
    })
  }

  /** The paired display's read (no session): state + outlet name and the R2 keys of its logo and QRIS (never returned). */
  async customerDisplayView(tenantId: string, tokenHash: string, now: number = Date.now()): Promise<VaultResult<DisplayRead & { outlet?: { name: string; logo: { key: string; contentType: string } | null; qris: { key: string; contentType: string } | null } }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const read = readDisplay(sql, tokenHash, now)
    if (read.kind !== "ok") return { ok: true, value: read }
    const o = sql.exec<{ name: string; logo_media_id: string | null; qris_media_id: string | null }>("SELECT name, logo_media_id, qris_media_id FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
    const media = (id: string | null | undefined, purpose: string) =>
      id ? (sql.exec<{ key: string; contentType: string }>("SELECT r2_key AS key, content_type AS contentType FROM media_objects WHERE id = ? AND purpose = ?", id, purpose).toArray()[0] ?? null) : null
    return { ok: true, value: { ...read, outlet: { name: o?.name ?? "", logo: media(o?.logo_media_id, "logo"), qris: media(o?.qris_media_id, "qris") } } }
  }

  /** Outlet static QRIS (`Pengaturan › Printer & Struk`): read, or set/clear with a media id of purpose `qris`. */
  async outletQris(tenantId: string, set?: { mediaId: string | null; actorId: string }, now: number = Date.now()): Promise<{ ok: true; value: string | null } | { ok: false; refused?: VaultRefusal; error?: DisplayError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    if (set) {
      if (set.mediaId !== null && !sql.exec("SELECT 1 FROM media_objects WHERE id = ? AND purpose = 'qris'", set.mediaId).toArray().length) {
        return { ok: false, error: { status: 422, code: "QRIS_NOT_FOUND", message: "Gambar QRIS tidak ditemukan. Unggah ulang gambarnya." } }
      }
      if (!sql.exec("SELECT 1 FROM tenant_outlets WHERE is_default = 1").toArray().length) return { ok: false, error: { status: 409, code: "OUTLET_REQUIRED", message: "Lengkapi Profil Gerai dulu." } }
      this.ctx.storage.transactionSync(() => {
        sql.exec("UPDATE tenant_outlets SET qris_media_id = ?, updated_at = ? WHERE is_default = 1", set.mediaId, now)
        this.audit(tenantId, now, "user", set.actorId, set.mediaId ? "settings.qris.set" : "settings.qris.clear", {})
      })
    }
    return { ok: true, value: sql.exec<{ q: string | null }>("SELECT qris_media_id AS q FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]?.q ?? null }
  }

  /** Outlet 1:1 logo & mini-site favicon (`Pengaturan › Profil Gerai`): read, or set/clear with a media id of purpose `logo`. */
  async outletLogo(tenantId: string, set?: { mediaId: string | null; actorId: string }, now: number = Date.now()): Promise<{ ok: true; value: string | null } | { ok: false; refused?: VaultRefusal; error?: { status: number; code: string; message: string } }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    if (set) {
      if (set.mediaId !== null && !sql.exec("SELECT 1 FROM media_objects WHERE id = ? AND purpose = 'logo'", set.mediaId).toArray().length) {
        return { ok: false, error: { status: 422, code: "LOGO_NOT_FOUND", message: "Logo gerai tidak ditemukan. Unggah ulang gambarnya." } }
      }
      if (!sql.exec("SELECT 1 FROM tenant_outlets WHERE is_default = 1").toArray().length) return { ok: false, error: { status: 409, code: "OUTLET_REQUIRED", message: "Lengkapi Profil Gerai dulu." } }
      this.ctx.storage.transactionSync(() => {
        sql.exec("UPDATE tenant_outlets SET logo_media_id = ?, updated_at = ? WHERE is_default = 1", set.mediaId, now)
        this.audit(tenantId, now, "user", set.actorId, set.mediaId ? "settings.logo.set" : "settings.logo.clear", {})
      })
    }
    return { ok: true, value: sql.exec<{ l: string | null }>("SELECT logo_media_id AS l FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]?.l ?? null }
  }

  // ---- Notifications (TASK-301) -------------------------------------------------------------------------------------

  async addNotification(tenantId: string, n: { kind: NotificationKind; audience: "all" | "owner"; title: string; body?: string | null; link?: string | null; dedupeKey?: string }, now: number = Date.now()): Promise<VaultResult<string>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const id = n.dedupeKey ? `d:${n.dedupeKey}`.slice(0, 120) : crypto.randomUUID()
    this.ctx.storage.sql.exec(
      "INSERT INTO notifications (id, tenant_id, kind, audience, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
      id,
      tenantId,
      n.kind,
      n.audience,
      n.title.slice(0, 160),
      n.body?.slice(0, 500) ?? null,
      safeLink(n.link),
      now,
    )
    // Keep the table bounded: 90 days. A `waiting:*` item (one per kind) is open work: only `settleWaiting` removes it.
    this.ctx.storage.sql.exec("DELETE FROM notification_reads WHERE notification_id IN (SELECT id FROM notifications WHERE created_at < ? AND id NOT LIKE 'waiting:%')", now - 90 * 24 * 3600_000)
    this.ctx.storage.sql.exec("DELETE FROM notifications WHERE created_at < ? AND id NOT LIKE 'waiting:%'", now - 90 * 24 * 3600_000)
    return { ok: true, value: id }
  }

  /** Newest first for one user; owner-only items are excluded for cashiers at the source. */
  async listNotifications(tenantId: string, viewer: { userId: string; role: "gerai_admin" | "cashier" }, limit = 100): Promise<VaultResult<{ items: NotificationItem[]; unread: number }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const audience = viewer.role === "gerai_admin" ? "('all','owner')" : "('all')"
    const rows = this.ctx.storage.sql
      .exec<{ id: string; kind: NotificationKind; title: string; body: string | null; link: string | null; created_at: number; read_at: number | null }>(
        `SELECT n.id, n.kind, n.title, n.body, n.link, n.created_at, r.read_at FROM notifications n
         LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ?
         WHERE n.audience IN ${audience} ORDER BY n.created_at DESC LIMIT ?`,
        viewer.userId,
        Math.min(200, Math.max(1, limit)),
      )
      .toArray()
    const unread = this.ctx.storage.sql
      .exec<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications n LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ? WHERE n.audience IN ${audience} AND r.read_at IS NULL`, viewer.userId)
      .one().n
    return { ok: true, value: { items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, createdAt: r.created_at, readAt: r.read_at })), unread } }
  }

  /** Marks the given ids (or all visible ones) read for this user only. */
  async markNotificationsRead(tenantId: string, viewer: { userId: string; role: "gerai_admin" | "cashier" }, ids: string[] | "all", now: number = Date.now()): Promise<VaultResult<number>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const audience = viewer.role === "gerai_admin" ? "('all','owner')" : "('all')"
    let n = 0
    this.ctx.storage.transactionSync(() => {
      const visible = this.ctx.storage.sql.exec<{ id: string }>(`SELECT id FROM notifications WHERE audience IN ${audience}`).toArray().map((r) => r.id)
      const target = ids === "all" ? visible : ids.filter((id) => visible.includes(id))
      for (const id of target) n += this.ctx.storage.sql.exec("INSERT INTO notification_reads (notification_id, user_id, read_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING notification_id", id, viewer.userId, now).toArray().length
    })
    return { ok: true, value: n }
  }

  // ---- Discount verification (TASK-207) -----------------------------------------------------------------------------

  /**
   * Probes `courier=all` estimates for discount verification & Mengantar sync.
   * Uses 1 kg first; in live Mengantar also runs a cross-area hub probe if any service was unsupported intra-area,
   * and a 10 kg probe whenever cargo discount fields were absent at 1 kg.
   */
  async observeRates(tenantId: string, areaId: string): Promise<{ ok: true; value: Record<string, ObservedRate> } | { ok: false; refused: VaultRefusal | "NO_KEY" | "KEY_REJECTED" | "PROVIDER_ERROR" }> {
    const first = await this.estimateRates(tenantId, { originId: areaId, destinationId: areaId, courier: "all", weightKg: 1 })
    // Each refusal says something else to the operator: Mengantar that did not answer is not a missing key.
    if (!first.ok) return { ok: false, refused: first.refused }
    const merged: Record<string, ObservedRate> = { ...first.value }
    const hasCargoGap = (rates: Record<string, ObservedRate>) =>
      Object.entries(rates).some(
        ([k, r]) =>
          /cargo/i.test(k) &&
          (r.unsupported || (r.cargoDiscount === null && (r.cargoDiscountPercent ?? null) === null)),
      )
    const hasRegularGap = (rates: Record<string, ObservedRate>) =>
      Object.entries(rates).some(
        ([k, r]) => !/cargo/i.test(k) && (r.unsupported || (r.discount === null && r.discountPercent === null)),
      )

    let destId = areaId
    if (this.env.MENGANTAR_PUBLIC_ORIGIN !== "mock" && (hasRegularGap(merged) || hasCargoGap(merged))) {
      const key = await this.sellerKey(tenantId)
      if (key) {
        for (const kw of ["Gambir", "Coblong"]) {
          const hits = await publicClient(this.env, key.key, tenantId)
            .searchArea(kw)
            .catch(() => [])
          const alt = hits.find((h) => h._id && h._id !== areaId)?._id
          if (alt) {
            destId = alt
            break
          }
        }
      }
      if (destId !== areaId && hasRegularGap(merged)) {
        const cross = await this.estimateRates(tenantId, { originId: areaId, destinationId: destId, courier: "all", weightKg: 1 })
        if (cross.ok) {
          for (const [k, r] of Object.entries(cross.value)) {
            const cur = merged[k]
            if (!cur || cur.unsupported || (cur.discount === null && cur.discountPercent === null)) {
              if (!r.unsupported && (r.discount !== null || r.discountPercent !== null)) merged[k] = r
            }
          }
        }
      }
    }

    if (hasCargoGap(merged)) {
      const cargo = await this.estimateRates(tenantId, { originId: areaId, destinationId: destId, courier: "all", weightKg: 10 })
      if (cargo.ok) {
        for (const [k, r] of Object.entries(cargo.value)) {
          if (!/cargo/i.test(k)) continue
          const hasCargoRate = !r.unsupported && (r.cargoDiscount !== null || (r.cargoDiscountPercent ?? null) !== null)
          if (!hasCargoRate) continue
          const cur = merged[k]
          merged[k] = cur
            ? {
                ...cur,
                unsupported: false,
                cargoPrice: r.cargoPrice ?? cur.cargoPrice,
                cargoDiscount: r.cargoDiscount ?? cur.cargoDiscount,
                cargoDiscountPercent: r.cargoDiscountPercent ?? cur.cargoDiscountPercent,
                cargoDiscountExtra: r.cargoDiscountExtra ?? cur.cargoDiscountExtra,
                cargoDiscountExtraPercent: r.cargoDiscountExtraPercent ?? cur.cargoDiscountExtraPercent,
                cargoEstimatedPrice: r.cargoEstimatedPrice ?? cur.cargoEstimatedPrice,
                cargoEstimatedSpecialPrice: r.cargoEstimatedSpecialPrice ?? cur.cargoEstimatedSpecialPrice,
                minimumWeightCargo: r.minimumWeightCargo ?? cur.minimumWeightCargo,
              }
            : r
        }
      }
    }
    return { ok: true, value: merged }
  }

  /**
   * Mengantar `/order/estimate` with this gerai's key (the key never leaves the object). Returns plain numbers only;
   * a provider failure is a refusal, never an exception across the RPC boundary.
   */
  async estimateRates(
    tenantId: string,
    q: { originId: string; destinationId: string; courier: Courier | "all"; weightKg: number; codAmountIdr?: number; dangerousGoods?: boolean },
    now: number = Date.now(),
  ): Promise<{ ok: true; value: Record<string, ObservedRate> } | { ok: false; refused: VaultRefusal | "NO_KEY" | "KEY_REJECTED" | "PROVIDER_ERROR"; message?: string; /** No answer, a 5xx or a 429: the same question may be answered later. */ transient?: boolean }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (this.restricted()) return { ok: false, refused: "KEY_REJECTED" }
    const key = await this.sellerKey(tenantId)
    if (!key) return { ok: false, refused: "NO_KEY" }
    let rates: Record<string, CourierRate>
    try {
      rates = await publicClient(this.env, key.key, tenantId).estimate({ originId: q.originId, destinationId: q.destinationId, courier: q.courier, weightKg: q.weightKg, codAmountIdr: q.codAmountIdr, dangerousGoods: q.dangerousGoods })
    } catch (err) {
      return { ok: false, refused: isKeyRejected(err) ? "KEY_REJECTED" : "PROVIDER_ERROR", message: err instanceof Error ? err.message.slice(0, 200) : "estimate failed", transient: err instanceof MengantarError && (err.ambiguous || err.status === 429) }
    }
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
    const outlet = this.ctx.storage.sql.exec<{ address_id: string | null; pinpoint: number }>("SELECT mengantar_address_id AS address_id, latitude IS NOT NULL AND longitude IS NOT NULL AS pinpoint FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
    const reserved = reservedSlots(this.ctx.storage.sql, outlet?.address_id ?? null)
    const preferredHour = pickupHour(this.ctx.storage.sql)
    const value: Record<string, ObservedRate> = {}
    for (const [rawKey, r] of Object.entries(rates)) {
      const k = RATE_KEY_TO_SERVICE[rawKey] ?? rawKey
      const courier = courierOfService(k)
      value[k] = {
        unsupported: r.unsupported === true,
        unsupportedCod: r.unsupported_cod === true,
        unsupportedPickup: noPickup(r),
        price: n(r.price),
        discount: n(r.discount),
        discountPercent: n(r.discountPercent),
        discountExtra: n(r.discountExtra),
        discountExtraPercent: n(r.discountExtraPercent),
        codFee: n(r.codFee),
        estimatedPrice: n(r.estimatedPrice),
        estimatedSpecialPrice: n(r.estimatedSpecialPrice),
        cargoPrice: n(r.cargoPrice),
        cargoDiscount: n(r.cargoDiscount),
        cargoDiscountPercent: n(r.cargoDiscountPercent),
        cargoDiscountExtra: n(r.cargoDiscountExtra),
        cargoDiscountExtraPercent: n(r.cargoDiscountExtraPercent),
        cargoEstimatedPrice: n(r.cargoEstimatedPrice),
        cargoEstimatedSpecialPrice: n(r.cargoEstimatedSpecialPrice),
        minimumWeightCargo: n(r.minimumWeightCargo),
        dgSupported: typeof r.isDangerousGoodsSupported === "boolean" ? r.isDangerousGoodsSupported : null,
        minipack: r.isMinipack === true,
        // Some couriers answer `-` (J&T) or "undefined", others English ("1 - 2 days"): one Indonesian form or none.
        eta: canonicalEta(r.estimate_delivery) ?? canonicalEta(r.estimatedDate),
        nextPickupAt: choosePickupSlot({ courier, windows: r.pickupSchedule ?? null, reserved, preferredHour, now })?.startsAtMs ?? null,
        pinpointMissing: courier === "pos" && outlet?.pinpoint !== 1,
      }
    }
    return { ok: true, value }
  }

  /** The default outlet (pickup origin). Written on approval from the application (TASK-303). */
  async defaultOutlet(tenantId: string): Promise<VaultResult<{ id: string; areaId: string | null; name: string } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const r = this.ctx.storage.sql.exec<{ id: string; mengantar_area_id: string | null; name: string }>("SELECT id, mengantar_area_id, name FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
    return { ok: true, value: r ? { id: r.id, areaId: r.mengantar_area_id, name: r.name } : null }
  }

  async upsertDefaultOutlet(tenantId: string, o: { name: string; whatsapp?: string | null; picName?: string | null; picPhone?: string | null; areaId: string; areaLabel?: string | null; street?: string | null; postalCode?: string | null; latitude?: number | null; longitude?: number | null }, now: number = Date.now()): Promise<VaultResult<string>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const cur = sql.exec<{ id: string }>("SELECT id FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
    const id = cur?.id ?? crypto.randomUUID()
    sql.exec(
      `INSERT INTO tenant_outlets (id, tenant_id, name, whatsapp, pic_name, pic_phone, mengantar_area_id, subdistrict_name, postal_code, street_address, is_default, created_at, updated_at, latitude, longitude)
       VALUES (?1, ?2, ?3, ?14, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?10, ?11, ?12)
       ON CONFLICT(id) DO UPDATE SET name = ?3, whatsapp = COALESCE(?14, whatsapp), pic_name = COALESCE(?4, pic_name), pic_phone = COALESCE(?5, pic_phone), mengantar_area_id = ?6, subdistrict_name = ?7, postal_code = ?8, street_address = ?9,
         -- A moved pickup point (area, street or pinpoint) must be registered again at Mengantar (never keep shipping
         -- from the old address); ?13 = the caller sent coordinates (the profile form), else they are kept.
         latitude = CASE WHEN ?13 THEN ?11 ELSE latitude END, longitude = CASE WHEN ?13 THEN ?12 ELSE longitude END,
         mengantar_address_id = CASE WHEN mengantar_area_id IS ?6 AND street_address IS ?9 AND (NOT ?13 OR (latitude IS ?11 AND longitude IS ?12)) THEN mengantar_address_id ELSE NULL END, updated_at = ?10`,
      id,
      tenantId,
      o.name,
      o.picName ?? null,
      o.picPhone ?? null,
      o.areaId,
      o.areaLabel ?? null,
      o.postalCode ?? null,
      o.street ?? null,
      now,
      o.latitude ?? null,
      o.longitude ?? null,
      o.latitude !== undefined || o.longitude !== undefined ? 1 : 0,
      o.whatsapp ?? null,
    )
    return { ok: true, value: id }
  }

  /**
   * Stores a server-computed frozen quote for an allocated INV slug (TASK-304 dispatch sends these values). `requote`
   * (the INV page) also accepts an INV Mengantar refused, and a paid one only when the counter amount stays exactly what
   * was paid: the recorded payment is never changed here. `absorbedIdr` is the part of the promo with which the gerai
   * bears a higher price for an INV already paid: it can be added only while the INV is paid, and it is audited. A void
   * keeps it on the bill until the next re-quote, so a payment recorded with the wrong method can be entered again.
   */
  async freezeQuote(tenantId: string, snap: FrozenQuote, requote: { actorId: string; absorbedIdr?: number } | null = null): Promise<VaultResult<string> | { ok: false; refused: "UNKNOWN_SLUG" | "SHIPMENT_LOCKED" | "PAID_AMOUNT_DIFFERS" | "PAYMENT_CHANGED" }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (!slugTaken(this.ctx.storage, snap.shipment_slug)) return { ok: false, refused: "UNKNOWN_SLUG" }
    const sql = this.ctx.storage.sql
    const id = crypto.randomUUID()
    const cols = Object.keys(snap) as (keyof FrozenQuote)[]
    return this.ctx.storage.transactionSync((): VaultResult<string> | { ok: false; refused: "SHIPMENT_LOCKED" | "PAID_AMOUNT_DIFFERS" | "PAYMENT_CHANGED" } => {
      // Re-quoting is allowed only while the INV is an unpaid draft; then the draft follows the new quote, so the
      // counter amount, courier and weight can never disagree with what is dispatched.
      const cur = sql.exec<{ dispatch_state: string; counter_payment_status: string; counter_due_idr: number; mengantar_order_code: string | null }>("SELECT dispatch_state, counter_payment_status, counter_due_idr, mengantar_order_code FROM shipments WHERE slug = ?", snap.shipment_slug).toArray()[0]
      const paid = cur?.counter_payment_status === "paid"
      if (cur && !(requote ? ["draft", "failed"] : ["draft"]).includes(cur.dispatch_state)) return { ok: false, refused: "SHIPMENT_LOCKED" }
      if (paid && !requote) return { ok: false, refused: "SHIPMENT_LOCKED" }
      // The courier refused the order that exists at Mengantar: this INV can only be cancelled (spec 01 §3).
      if (cur?.dispatch_state === "failed" && cur.mengantar_order_code) return { ok: false, refused: "SHIPMENT_LOCKED" }
      // A draft whose amount an API key already reserved (Paket Massal via `/api/v1`) keeps that frozen quote.
      if (cur && sql.exec("SELECT 1 FROM api_key_spend WHERE slug = ?", snap.shipment_slug).toArray().length) return { ok: false, refused: "SHIPMENT_LOCKED" }
      // A dispatch that already read this draft's quote (awaiting key/pickup) owns it until it journals or gives up.
      if (this.dispatching.has(snap.shipment_slug)) return { ok: false, refused: "SHIPMENT_LOCKED" }
      if (requote?.absorbedIdr && !paid) return { ok: false, refused: "PAYMENT_CHANGED" }
      if (cur && paid && cur.counter_due_idr !== snap.counter_due_idr) return { ok: false, refused: "PAID_AMOUNT_DIFFERS" }
      sql.exec(`INSERT INTO quote_snapshots (id, tenant_id, ${cols.join(", ")}) VALUES (?, ?, ${cols.map(() => "?").join(", ")})`, id, tenantId, ...cols.map((c) => snap[c] as SqlStorageValue))
      if (cur) {
        sql.exec(
          `UPDATE shipments SET courier_code = ?, service_code = ?, is_cargo = ?, cod_fee_mode = ?, quote_snapshot_id = ?, publish_shipping_idr = ?, gerai_shipping_cost_idr = ?,
             packing_addon_idr = ?, insurance_fee_idr = ?, cod_goods_amount_idr = ?, cod_service_fee_idr = ?, cod_collection_total_idr = ?, counter_due_idr = ?,
             expected_provider_cod_credit_idr = ?, sender_cod_payable_idr = ?, actual_weight_gram = ?, billable_weight_gram = ?, counter_service_fee_idr = ?, promo_discount_idr = ?,
             counter_payment_status = ?, updated_at = ? WHERE slug = ?`,
          snap.courier_code, snap.service_code, snap.service_class === "cargo" ? 1 : 0, snap.cod_fee_mode, id, snap.publish_shipping_idr, snap.effective_gerai_cost_idr,
          snap.packing_addon_idr, snap.insurance_fee_idr, snap.cod_goods_amount_idr, snap.cod_fee_idr, snap.cod_collection_total_idr, snap.counter_due_idr,
          snap.expected_provider_cod_credit_idr, snap.sender_cod_payable_idr, snap.actual_weight_gram, snap.billable_weight_gram, snap.counter_service_fee_idr, snap.promo_discount_idr,
          paid ? "paid" : snap.counter_due_idr === 0 ? "not_required" : "unpaid", Date.now(), snap.shipment_slug,
        )
      }
      if (cur && requote) {
        // The earlier refusal belonged to the old quote; the journal keeps it, and the next issue uses a new key.
        sql.exec("UPDATE shipments SET dispatch_state = 'draft', dispatch_error = NULL WHERE slug = ?", snap.shipment_slug)
        // Paket Massal totals and its one batch payment are shown from the row: they follow the INV.
        sql.exec(
          `UPDATE bulk_import_rows SET service_code = ?, publish_shipping_idr = ?, cod_fee_idr = ?, counter_due_idr = ?, cod_collection_total_idr = ?, sender_cod_payable_idr = ?, estimated_margin_idr = ?,
             dispatch_error = CASE WHEN dispatch_attempted_at IS NULL THEN NULL ELSE 'Ongkir sudah dihitung ulang. Terbitkan resinya dari halaman INV ini.' END
           WHERE shipment_slug = ?`,
          snap.service_code, snap.publish_shipping_idr, snap.cod_fee_idr, snap.counter_due_idr, snap.cod_collection_total_idr, snap.sender_cod_payable_idr, snap.estimated_margin_idr, snap.shipment_slug,
        )
        this.audit(tenantId, Date.now(), "user", requote.actorId, "shipment.requote", { slug: snap.shipment_slug, service: snap.service_code, due: snap.counter_due_idr, paid, ...(requote.absorbedIdr ? { absorbed: requote.absorbedIdr } : {}) })
      }
      return { ok: true, value: id }
    })
  }

  // ---- Checkout, payment record, dispatch, cancellation (TASK-304, ADR-0004) -------------------------------------

  private dispatching = new Set<string>()
  /** Last create per courier that takes one at a time; the next one waits for it (`createTurn`). */
  private createTurns = new Map<string, Promise<void>>()
  /**
   * Cancel, pay and the unpaid read-back of one Mengantar batch take turns (`batch`: its id, or the INV when it has
   * none): each records what it read, so two at a time would let a late answer overwrite the other's result. Taken
   * before the first await; the caller gives the turn back. Memory only, like the INV fence above.
   */
  private takeTurn(by: "pay" | "cancel" | "read", batch: string): DispatchError | null {
    const busy = (who: string) => this.dispatching.has(`${who}:${batch}`)
    if (busy("pay")) return { status: 409, code: "PAY_IN_PROGRESS", message: "Pembayaran ke Mengantar sedang diproses. Tunggu sebentar." }
    if (busy("read")) return { status: 409, code: "PAY_IN_PROGRESS", message: "Kiriman ini sedang dicocokkan dengan Mengantar. Tunggu sebentar, lalu coba lagi." }
    if (busy("cancel")) return { status: 409, code: "CANCEL_IN_PROGRESS", message: "Kiriman ini sedang diproses. Muat ulang lalu coba lagi." }
    this.dispatching.add(`${by}:${batch}`)
    return null
  }
  /** Still waiting for balance: only such an INV takes the result of a payment or of an unpaid read-back. */
  private stillHeld(slug: string): boolean {
    return this.ctx.storage.sql.exec("SELECT 1 FROM shipments WHERE slug = ? AND dispatch_state = 'provider_unpaid_hold'", slug).toArray().length > 0
  }
  /** False once a scan found no request in flight; set again by every claim (`armAlarm` runs far more often than those). */
  private maybeInFlight = true

  /** Tenant status from D1, for background work: the routes already refuse a suspended gerai, a queue or timer does not. */
  private async suspended(tenantId: string): Promise<boolean> {
    return (await this.env.DB.prepare("SELECT status FROM tenants WHERE id = ?").bind(tenantId).first<{ status: string }>())?.status === "suspended"
  }

  /**
   * A create or cancel whose object stopped before the outcome was recorded (deploy, eviction) is owned by nobody: the
   * fence above is memory only. 90 s after the claim was written (it is stamped when the request is about to leave;
   * calls time out in 15 s) it becomes the unknown outcome, which the existing read-back paths resolve; nothing is sent
   * to Mengantar again from here. The object may have been idle since (no alarm): its follow-up is armed here.
   */
  private async adoptInterrupted(now: number): Promise<void> {
    const sql = this.ctx.storage.sql
    const stale = sql
      .exec<{ slug: string; dispatch_state: string; status: string }>("SELECT slug, dispatch_state, status FROM shipments WHERE dispatch_state IN ('issuing_in_flight','cancel_in_flight') AND updated_at < ?", now - INFLIGHT_STALE_MS)
      .toArray()
      .filter((s) => !this.dispatching.has(s.slug))
    if (stale.length === 0) return
    this.ctx.storage.transactionSync(() => {
      for (const s of stale) {
        const op = s.dispatch_state === "issuing_in_flight" ? "create_order" : "cancel_order"
        const j = sql.exec<{ idempotency_key: string }>("SELECT idempotency_key FROM dispatch_journal WHERE slug = ? AND op = ? AND state = 'in_flight' ORDER BY created_at DESC LIMIT 1", s.slug, op).toArray()[0]
        if (op === "create_order") recordOutcome(sql, s.slug, j?.idempotency_key ?? "", { kind: "ambiguous", reason: "dispatch interrupted" }, 0, now)
        else {
          if (j) sql.exec("UPDATE dispatch_journal SET state = 'unknown', error = 'cancel interrupted', updated_at = ? WHERE idempotency_key = ?", now, j.idempotency_key)
          this.cancelUnknown(s.slug, now)
        }
      }
    })
    await this.armOutbox()
  }

  /** The cancel's outcome is not known; a scan the courier made meanwhile settles it at once, a later one via the poll. */
  private cancelUnknown(slug: string, now: number): void {
    const sql = this.ctx.storage.sql
    setDispatchStatus(sql, slug, readShipment(sql, slug)!.status, now, { dispatch_state: "cancel_unknown" })
    if (!settleMovedCancel(sql, slug, now)) setTimer(sql, "status_poll", now + HOUR, "earliest")
  }

  /**
   * Detail of one INV for the checkout screen (the API projects it per role). `advice: false` on the way to issuing:
   * the balance advice may wait 3 s for Mengantar, and nobody reads it there.
   */
  async shipmentDetail(tenantId: string, slug: string, actorId: string, advice = true): Promise<VaultResult<ShipmentDetail | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    // A create or cancel cut off long ago opens as the unknown outcome, whose page offers the way out.
    await this.adoptInterrupted(Date.now())
    let draft: ShipmentRow | null = null
    this.ctx.storage.transactionSync(() => {
      const r = ensureDraft(sql, tenantId, slug, actorId, Date.now())
      draft = r.ok ? r.value : null
    })
    if (!draft) return { ok: true, value: null }
    // Before the reads below: it may wait for Mengantar, and the INV shown must be the current one.
    const preflight = advice ? await this.preflight(tenantId, slug) : { ...NO_ADVICE }
    const s0 = readShipment(sql, slug) as unknown as Record<string, SqlStorageValue>
    const q = latestQuote(sql, slug)
    // ADR-0005 §2: once a masked INV is issued, the true sender is shown only through the audited
    // `reveal-sender` (reason required); the detail carries the printed identity instead.
    const hidden = !["draft", "failed"].includes(String(s0.dispatch_state)) && s0.mask_preset !== null && s0.mask_preset !== "standar_gerai"
    // The contact id goes too: it opens the same name and phone in the contact book.
    const s = hidden ? { ...s0, true_sender_json: null, sender_contact_id: null } : s0
    return {
      ok: true,
      value: {
        shipment: s,
        quote: q as unknown as Record<string, SqlStorageValue> | null,
        // lazy: the smallest promo this INV was ever quoted with, as only a borne difference raises it and no screen edits
        // a promo; an editable promo needs its own column for the borne part.
        ownPromoIdr: sql.exec<{ v: number | null }>("SELECT MIN(promo_discount_idr) AS v FROM quote_snapshots WHERE shipment_slug = ?", slug).one().v ?? 0,
        sender: hidden ? null : s.sender_contact_id ? senderOfShipment(sql, String(s.sender_contact_id), s.true_sender_json as string | null) : null,
        recipient: s.recipient_contact_id ? recipientOfShipment(sql, String(s.recipient_contact_id), s.true_recipient_json as string | null) : null,
        receipts: receiptsFor(sql, slug),
        return_intake: returnRecord(sql, slug),
        preflight,
        ...causeFields(sql, slug),
        ...courierCancel(sql, slug),
        return_elsewhere: returnElsewhere(s0),
        events: sql.exec<{ source: string; raw_category: string | null; mapped_status: string | null; status_text: string | null; event_at: number; event_at_text: string | null }>("SELECT source, raw_category, mapped_status, status_text, event_at, event_at_text FROM shipment_events WHERE slug = ? ORDER BY event_at DESC, recorded_at DESC LIMIT 50", slug).toArray(),
      },
    }
  }

  /** `userId`: the member at the counter, stored as the INV's creator (`apiActor` names an API key and is also audited). */
  async setShipmentParties(tenantId: string, slug: string, p: { senderId?: unknown; recipientId?: unknown; content?: unknown; prohibitedAck?: unknown; maskPreset?: unknown; quantity?: unknown; deliveryInstruction?: unknown }, apiActor?: string, userId?: string): Promise<{ ok: true } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    let e: DispatchError | null = null
    this.ctx.storage.transactionSync(() => {
      const isNew = !readShipment(this.ctx.storage.sql, slug)
      const d = ensureDraft(this.ctx.storage.sql, tenantId, slug, apiActor ?? userId ?? "system", Date.now())
      // Spec 08 §5: a draft created by an API key or MCP client names that key, also when its parties are refused below.
      if (d.ok && isNew && apiActor) this.audit(tenantId, Date.now(), "user", apiActor, "shipment.draft_create", { slug })
      e = d.ok ? setParties(this.ctx.storage.sql, slug, p, Date.now()) : d.error
    })
    return e ? { ok: false, error: e } : { ok: true }
  }

  async recordPayment(
    tenantId: string,
    p: { op: "mark_paid" | "void_payment"; slug: string; method?: unknown; cashReceivedIdr?: unknown; expectedDueIdr?: unknown; note?: unknown; reason?: unknown; idempotencyKey: string; actorId: string; role: "gerai_admin" | "cashier"; shiftId?: string | null },
  ): Promise<{ ok: true; value: Receipt; replayed: boolean } | { ok: false; refused?: VaultRefusal; error?: PaymentError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const now = Date.now()
    return this.ctx.storage.transactionSync(() => {
      // Money counts in the actor's open shift (spec 03 §4.2); with no open shift the receipt is unattributed.
      const shiftId = openShiftOf(this.ctx.storage.sql, p.actorId)?.id ?? null
      const out = p.op === "mark_paid" ? markPaid(this.ctx.storage.sql, tenantId, { ...p, method: p.method, shiftId }, now) : voidPayment(this.ctx.storage.sql, tenantId, { ...p, reason: p.reason, shiftId }, now)
      if (out.ok && !out.replayed) this.audit(tenantId, now, "user", p.actorId, `payment.${p.op}`, { slug: p.slug, amount: out.value.amount_idr, method: out.value.method, shiftId })
      return out
    })
  }

  /**
   * Issue the INV at Mengantar (ADR-0004 §1): fence + journal before the call, one call with `idempotencyKey`, record
   * the outcome; ambiguous → `reconciliation_needed` (read back, never re-send blindly). A second call while one is in
   * flight returns `DISPATCH_IN_PROGRESS`; a call after issue returns the issued shipment (double submit → one order).
   */
  async dispatchShipment(tenantId: string, slug: string, actorId: string, now: number = Date.now(), platform: Platform = { maskingEnabled: false, dailyQuota: null }, apiSpend: ApiSpend | null = null): Promise<IssueResult> {
    return this.withCause(slug, await this.dispatchGuarded(tenantId, slug, actorId, now, platform, apiSpend))
  }

  /** An answer without a resi says why (spec 09 §3.2), from the state it left behind. */
  private withCause(slug: string, r: IssueResult): IssueResult {
    return r.ok ? { ok: true, value: { ...r.value, ...causeFields(this.ctx.storage.sql, slug) } } : r
  }

  private async dispatchGuarded(tenantId: string, slug: string, actorId: string, now: number, platform: Platform, apiSpend: ApiSpend | null): Promise<IssueResult> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    await this.adoptInterrupted(now)
    const cur = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
    if (cur && ["issued", "provider_unpaid_hold", "cancelled"].includes(cur.dispatch_state)) return { ok: true, value: { state: cur.dispatch_state, awb: cur.awb_number } }
    if (cur && cur.dispatch_state === "reconciliation_needed") return this.reconcileDispatch(tenantId, slug, now)
    if (this.dispatching.has(slug) || cur?.dispatch_state === "issuing_in_flight") return { ok: false, error: { status: 409, code: "DISPATCH_IN_PROGRESS", message: "Kiriman sedang diproses. Tunggu sebentar." } }
    if (!cur) this.ctx.storage.transactionSync(() => void ensureDraft(sql, tenantId, slug, actorId, now))
    const ready = readyToDispatch(sql, slug, now)
    if (!ready.ok) return { ok: false, error: ready.error }
    // Per-tenant issue rate limit (spec 10 §4.4).
    if (!this.allowRate("issue", ISSUES_PER_MINUTE, now)) return { ok: false, error: { status: 429, code: "ISSUE_RATE_LIMITED", message: "Terlalu banyak kiriman diterbitkan dalam semenit. Coba lagi sebentar lagi." } }
    // Own the INV before the first await: a concurrent re-quote is refused (SHIPMENT_LOCKED) and a second dispatch
    // answers DISPATCH_IN_PROGRESS, so the quote read above is the one that gets journaled and sent.
    this.dispatching.add(slug)
    try {
      return await this.dispatchOwned(tenantId, slug, actorId, now, platform, ready, apiSpend)
    } finally {
      this.dispatching.delete(slug)
    }
  }

  /**
   * Waits until no other create of this courier runs for the gerai (counter, Paket Massal, API and resend alike) and
   * returns the release, which may be called twice. Release it before anything that may take a turn itself (`reconcileNow`).
   * lazy: in memory and first come, first served; a stopped object has no create running either.
   */
  private async createTurn(courier: string): Promise<() => void> {
    if (!ONE_CREATE_AT_A_TIME.includes(courier)) return () => undefined
    const before = this.createTurns.get(courier)
    let release!: () => void
    this.createTurns.set(courier, new Promise<void>((done) => (release = done)))
    await before
    return release
  }

  private async dispatchOwned(
    tenantId: string,
    slug: string,
    actorId: string,
    now: number,
    platform: Platform,
    ready: Extract<ReturnType<typeof readyToDispatch>, { ok: true }>,
    apiSpend: ApiSpend | null,
  ): Promise<IssueResult> {
    const sql = this.ctx.storage.sql
    const started = Date.now()
    const key = await this.keyForDispatch(tenantId)
    if (!key.ok) return { ok: false, error: keyRefusal(key.refused) }
    const pickup = await this.pickupFor(tenantId, ready.q, key.key, now)
    if (!pickup.ok) return { ok: false, error: pickup.error }
    const attempt = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM dispatch_journal WHERE slug = ? AND op = 'create_order'", slug).one().n + 1
    const idem = dispatchKey(slug, attempt)
    const payload = orderPayload(ready.q, ready.recipient, { content: String(ready.s.content_declaration_text), quantity: Number(ready.s.item_quantity ?? 1), instruction: (ready.s.delivery_instruction as string | null) ?? null }, slug, pickup.value)
    const preset = (ready.s.mask_preset ?? "standar_gerai") as MaskPreset
    const reseller = ready.sender.sender_kind === "reseller_dropship"
    const outlet = sql.exec<{ name: string; pic_phone: string | null; street_address: string | null; subdistrict_name: string | null }>("SELECT name, COALESCE(whatsapp, pic_phone) AS pic_phone, street_address, subdistrict_name FROM tenant_outlets WHERE id = ?", pickup.value.outletId).toArray()[0]
    const printed = printedIdentity(preset, {
      trueSender: { name: ready.sender.true_name, phone: ready.sender.true_phone },
      brand: { name: ready.sender.display_brand_name, phone: ready.sender.display_brand_phone, hideOutlet: ready.sender.hide_gerai_branding === 1 },
      outlet: { name: outlet?.name ?? "", phone: outlet?.pic_phone ?? null },
      recipientPhone: ready.recipient.phone,
      senderIsReseller: reseller,
    })
    // `Samarkan HP penerima untuk kiriman COD` (DEC-231): COD labels print the masked recipient phone under any preset.
    const maskCfg = readSettings(sql, platform)
    if (ready.q.cod_fee_mode !== "none" && maskCfg.maskRecipientOnCod) printed.recipientPhonePrinted = maskPhone(ready.recipient.phone)
    // DEC-238 opt-in: a printed reseller brand is also sent to Mengantar as a saved dropshipper, so the courier's own
    // label and tracking show the brand. A 403 (feature off on the seller account) falls back to the local label.
    if (maskCfg.dropshipperSync && maskCfg.dropshipperState !== "disabled" && isSenderMasked(preset, reseller) && printed.sender.phone && printed.sender.name !== outlet?.name) {
      const ds = await this.dropshipperFor(tenantId, key.key, ready.sender.id, printed.sender.name, printed.sender.phone)
      if (ds) payload.orders[0]!.dropShipper = ds
    }
    const release = await this.createTurn(ready.q.courier_code)
    try {
      // The lookups and the wait above can take a minute: a gerai suspended or restricted meanwhile, a replaced key or a
      // price that ran out sends no order, and nothing is journaled.
      if (await this.suspended(tenantId)) return { ok: false, error: { status: 403, code: "TENANT_SUSPENDED", message: "Gerai ini sedang dibekukan. Kiriman belum diterbitkan." } }
      if (this.restricted()) return { ok: false, error: keyRefusal("KEY_REJECTED") }
      if (!this.keyVersionCurrent(key.version)) return { ok: false, error: { status: 409, code: "KEY_ROTATING", message: "Kunci Mengantar sedang diganti. Coba lagi sebentar lagi." } }
      if (ready.q.expires_at < now + (Date.now() - started) || movedOrigin(sql, ready.q.origin_area_id)) return { ok: false, error: QUOTE_EXPIRED }
      // The owner moved the outlet, or another parcel learned that Mengantar no longer has the address.
      if (this.pickupOutlet()?.mengantar_address_id !== pickup.value.addressId) return { ok: false, error: { status: 409, code: "PICKUP_CHANGED", message: "Alamat jemput gerai baru saja berubah. Kiriman belum diterbitkan; terbitkan sekali lagi." } }
      const claim = this.ctx.storage.transactionSync((): ReturnType<typeof claimPreset> | { ok: false; status: number; code: string; message: string } => {
        // Re-checked at journal time: the INV is still the draft bound to the quote that built this payload.
        const now2 = sql.exec<{ dispatch_state: string; quote_snapshot_id: string | null; mengantar_order_code: string | null }>("SELECT dispatch_state, quote_snapshot_id, mengantar_order_code FROM shipments WHERE slug = ?", slug).toArray()[0]
        if (now2?.mengantar_order_code && ["draft", "failed"].includes(now2.dispatch_state)) return { ok: false, ...REFUSED_ORDER_OPEN }
        if (!now2 || !["draft", "failed"].includes(now2.dispatch_state) || now2.quote_snapshot_id !== ready.q.id) return { ok: false, status: 409, code: "QUOTE_CHANGED", message: "Ongkir kiriman ini baru saja berubah. Periksa lagi lalu terbitkan." }
        // An API key spends its daily cap here, atomically with the journal (spec 08 §2).
        if (apiSpend && reserveApiSpend(sql, apiSpend, [{ slug, amount: spendAmount(ready.q) }], now) === "cap") return { ok: false, ...CAP_REACHED }
        const c = claimPreset(sql, platform, preset, reseller, now)
        if (!c.ok) {
          if (apiSpend) releaseApiSpend(sql, slug)
          return c
        }
        // Stamped now, not at the start of the call: the pickup and dropshipper lookups above can take a minute, and
        // `adoptInterrupted` measures its 90 s from this row.
        const claimedAt = Math.max(now, Date.now())
        sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES (?, ?, 'create_order', 'in_flight', ?, ?, ?)", idem, slug, JSON.stringify(payload), claimedAt, claimedAt)
        setDispatchStatus(sql, slug, "issuing_in_flight", claimedAt, {
          dispatch_state: "issuing_in_flight",
          true_sender_json: JSON.stringify({ id: ready.sender.id, name: ready.sender.true_name, phone: ready.sender.true_phone, brand: ready.sender.display_brand_name }),
          true_recipient_json: JSON.stringify({ id: ready.recipient.id, name: ready.recipient.name, phone: ready.recipient.phone, street: ready.recipient.street_address, area: ready.recipient.subdistrict_name }),
          outlet_id: pickup.value.outletId,
          mask_snapshot_json: JSON.stringify({ preset, ...printed }),
          pickup_snapshot_json: JSON.stringify({ outletId: pickup.value.outletId, name: outlet?.name ?? null, phone: outlet?.pic_phone ?? null, street: outlet?.street_address ?? null, area: outlet?.subdistrict_name ?? null, addressId: pickup.value.addressId }),
        })
        return c
      })
      if (!claim.ok) return { ok: false, error: { status: claim.status, code: claim.code, message: claim.message, ...(["QUOTE_CHANGED", "DAILY_CAP_REACHED", REFUSED_ORDER_OPEN.code].includes(claim.code) ? {} : { fields: { maskPreset: claim.message } }) } }
      // Should the object stop before the answer is recorded, the alarm still adopts the row.
      this.maybeInFlight = true
      await this.armAlarm()
      let outcome: OrderOutcome
      let posBlock: ReturnType<typeof posCodRefusal> = null
      const cod = ready.q.cod_fee_mode !== "none"
      const ship = { dg: ready.q.is_dangerous_goods === 1, cod }
      const dropShipper = payload.orders[0]!.dropShipper !== undefined
      try {
        const res = await publicClient(this.env, key.key, tenantId).createOrder(payload, idem)
        const item = res.data[0]
        // A replay is a copy of an earlier answer, not proof of what exists now: no order id → read back, never retry blind.
        if (res.idempotentReplayed && !item?.ORDER_ID) outcome = { kind: "ambiguous", reason: "replayed without order" }
        else if (!res.success || !item) outcome = { kind: "rejected", ...rejectionCopy(refusalText({ message: typeof res.message === "string" ? res.message : "", body: res }), { ...ship, closed: isClosedDestination(res) }), detail: `HTTP_200 success=${res.success} data=0 closed=${res.ordersClosedDestination?.length ?? 0}` }
        else outcome = outcomeOf(item, res.batch_id ?? null, res.batch ?? null, cod)
      } catch (err) {
        const e = err as { ambiguous?: boolean; code?: string | null; message?: string; status?: number | null; idempotentReplayed?: boolean }
        const pos = ready.q.courier_code === "pos" && cod ? posCodRefusal(err) : null
        // Journal-only provider diagnostics (code, status, text); the shipment and the API answer get Indonesian copy.
        const detail = `${e.code ? `${e.code} ` : ""}HTTP_${e.status ?? 0} ${providerReason(err as { message?: string; body?: unknown })}`.slice(0, 280)
        // Unknown or replayed answers are read back first: a copy of an earlier answer never frees a slot or a retry.
        // Only a 4xx answer from Mengantar is a refusal. Anything else (no status, an error of our own after the request
        // left) may hide a created order.
        // `IDEMPOTENCY_REQUEST_IN_PROGRESS`: the first request under this key still runs and may create the order.
        const text = refusalText(err as { message?: string; body?: unknown })
        const access = accessRefusal(err)
        // A gateway page is no answer of Mengantar: it says nothing about the dropshipper, the slot or Drop Off.
        const read = err instanceof MengantarError && err.kind === "http"
        const refusedByAnswer = typeof e.status === "number" && e.status >= 400 && e.status < 500
        if (e.ambiguous || !refusedByAnswer || e.idempotentReplayed || e.code === "IDEMPOTENCY_REQUEST_UNRESOLVED" || e.code === "IDEMPOTENCY_REQUEST_IN_PROGRESS") outcome = { kind: "ambiguous", reason: detail }
        else if (pos) {
          posBlock = pos
          outcome = { kind: "rejected", code: "POS_COD_NOT_ELIGIBLE", message: posCodMessage(pos.status, pos.deliveredRate), detail }
        } else if (access) outcome = { kind: "rejected", ...access, detail }
        else if (e.status === 429) outcome = { kind: "rejected", code: "PROVIDER_BUSY", message: "Mengantar sedang memproses permintaan lain. Tunggu sebentar, lalu terbitkan lagi.", detail }
        // Another create of this courier runs on the same account (another app, or Seller Web itself).
        else if (e.status === 409 && !e.code) outcome = { kind: "rejected", code: "PROVIDER_BUSY", message: "Mengantar masih memproses resi lain untuk kurir ini. Tekan lagi sebentar lagi.", detail }
        // Create-order answers 403 when the feature is off (text not documented); the next issue goes without it.
        else if (e.status === 403 && read && dropShipper) outcome = { kind: "rejected", code: "DROPSHIPPER_OFF", message: "fitur Dropshipper sedang tidak aktif di akun Mengantar. Tekan sekali lagi; label gerai tetap memakai nama toko.", detail }
        else outcome = { kind: "rejected", ...rejectionCopy(text, e.status === 400 && read ? { ...ship, courier: ready.q.courier_code, pickup: pickup.value.type, dropShipper, closed: isClosedDestination((err as { body?: unknown }).body) } : ship), detail }
        // What the refusal proves stale is forgotten, so the next issue registers it again instead of failing the same way.
        if (outcome.kind === "rejected") {
          const { code } = outcome
          // The slot was taken, expired, made on another account, or falls on a day the courier does not pick up.
          if ((code === "PICKUP_TIME_REJECTED" || code === "PICKUP_DAY_CLOSED") && pickup.value.type === "scheduledPickup") sql.exec("DELETE FROM pickup_time_slots WHERE time_id = ?", pickup.value.timeId)
          else if (code === "PICKUP_ADDRESS_REJECTED") {
            // Deleted or emptied in Seller Web, or the key now belongs to another account. A drop-off or a cached slot
            // never calls `POST /time`, so its 404 recovery does not run.
            sql.exec("DELETE FROM pickup_time_slots WHERE address_id = ?", pickup.value.addressId)
            sql.exec("UPDATE tenant_outlets SET mengantar_address_id = NULL WHERE mengantar_address_id = ?", pickup.value.addressId)
            if (!outlet?.street_address || !outlet.pic_phone) outcome.message = "alamat jemput gerai belum lengkap. Pemilik gerai perlu melengkapi alamat dan nomor WhatsApp di Pengaturan › Profil Gerai."
          } else if (code === "DROPSHIPPER_REJECTED") sql.exec("UPDATE sender_contacts SET mengantar_dropshipper_id = NULL, mengantar_dropshipper_key = NULL WHERE id = ?", ready.sender.id)
          else if (code === "DROPSHIPPER_OFF") sql.exec("UPDATE tenant_settings SET mengantar_dropshipper_state = 'disabled'")
        }
      }
      release()
      // A rotation that started during the call makes the recorded outcome unsafe to trust: read back instead.
      if (!this.keyVersionCurrent(key.version) && outcome.kind !== "rejected") outcome = { kind: "ambiguous", reason: outcome.kind === "ambiguous" ? `key rotated during dispatch; ${outcome.reason}`.slice(0, 300) : "key rotated during dispatch" }
      const at = Date.now()
      this.ctx.storage.transactionSync(() => {
        recordOutcome(sql, slug, idem, outcome, ready.q.cod_fee_idr, at)
        // A rejected issue never happened: give the masking slot and any API cap reservation back.
        if (outcome.kind === "rejected") {
          releasePreset(sql, preset, reseller, now)
          if (!(ready.s.bulk_batch_id && RESUMABLE.includes(outcome.code))) releaseApiSpend(sql, slug)
        }
        // Pos Indonesia refused COD for this account: hide COD Pos from quotes for 24 h (non-COD Pos stays on).
        if (posBlock) {
          sql.exec(
            `INSERT INTO tenant_courier_prefs (tenant_id, courier_code, enabled, pickup_mode, updated_at, updated_by, cod_blocked_at, cod_blocked_status, cod_delivered_rate)
             VALUES (?, 'pos', 1, 'scheduled_pickup', ?, 'system', ?, ?, ?)
             ON CONFLICT(tenant_id, courier_code) DO UPDATE SET cod_blocked_at = excluded.cod_blocked_at, cod_blocked_status = excluded.cod_blocked_status, cod_delivered_rate = excluded.cod_delivered_rate`,
            tenantId,
            at,
            at,
            posBlock.status,
            posBlock.deliveredRate === null ? null : Math.round(posBlock.deliveredRate),
          )
          this.audit(tenantId, at, "system", null, "courier.pos_cod_blocked", { status: posBlock.status, deliveredRate: posBlock.deliveredRate })
        }
        else this.scheduleFinanceSync(at)
        this.audit(tenantId, at, "user", actorId, "shipment.dispatch", { slug, outcome: outcome.kind, preset })
      })
      await this.armOutbox()
      // OBSERVABILITY.md "Are counters able to issue?": one event per known outcome; the provider reason (redacted,
      // journal copy) is an attribute for the operator, never a label and never shown to the gerai.
      const issueOutcome = { issued: "issued", unpaid: "unpaid_hold", ambiguous: "reconciliation_needed", rejected: "failed" } as const
      emit(
        "shipment.issue",
        { outcome: issueOutcome[outcome.kind], courier: ready.q.courier_code },
        { tenantId, slug, latencyMs: at - now, ...(outcome.kind === "rejected" ? { code: outcome.code, reason: outcome.detail ?? null } : outcome.kind === "ambiguous" ? { reason: outcome.reason } : {}) },
        { env: this.env.GX_ENV, severity: outcome.kind === "rejected" || outcome.kind === "ambiguous" ? "warn" : "info" },
      )
      if (outcome.kind === "ambiguous") return this.reconcileNow(tenantId, slug, at)
      if (posBlock) return { ok: false, error: { status: 422, code: "POS_COD_NOT_ELIGIBLE", message: posCodMessage(posBlock.status, posBlock.deliveredRate) } }
      if (outcome.kind === "rejected") {
        const busy = outcome.code === "PROVIDER_BUSY"
        return { ok: false, error: { status: busy || isAccessCode(outcome.code) ? 409 : 422, code: busy || isAccessCode(outcome.code) ? outcome.code : "PROVIDER_REJECTED", message: rejectedMessage(outcome) } }
      }
      // The hold says the balance is short: read it once, so the owner sees the current one next to it.
      if (outcome.kind === "unpaid") this.ctx.waitUntil(this.shortBalance(tenantId, slug))
      const after = readShipment(sql, slug)!
      return { ok: true, value: { state: outcome.kind === "issued" ? "issued" : "provider_unpaid_hold", awb: after.awb_number } }
    } finally {
      release()
    }
  }

  /**
   * `reconciliation_needed` → read back, then settle. Found → record. Absent → while Mengantar still remembers the
   * key (24 h), the same request goes out again under the same key, which settles it either way (a replay names the
   * order, a fresh create makes the only one, a refusal created nothing). Only a refusal, or an attempt older than the
   * key, goes back to draft (safe to retry with a new key).
   */
  async reconcileDispatch(tenantId: string, slug: string, now: number = Date.now()): Promise<IssueResult> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    // Never while this object is still awaiting `POST /order` for the INV (the dispatch path reconciles itself).
    if (this.dispatching.has(slug)) return { ok: false, error: { status: 409, code: "DISPATCH_IN_PROGRESS", message: "Penerbitan masih berjalan. Tunggu sebentar." } }
    // Owned while it reads back and may send the same request again.
    this.dispatching.add(slug)
    try {
      return this.withCause(slug, await this.reconcileNow(tenantId, slug, now))
    } finally {
      this.dispatching.delete(slug)
    }
  }

  private async reconcileNow(tenantId: string, slug: string, now: number): Promise<IssueResult> {
    const sql = this.ctx.storage.sql
    // Only an unresolved issue is reconciled.
    const cur = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; mask_preset: string | null; sender_contact_id: string | null; true_recipient_json: string | null; mengantar_order_code: string | null }) | null
    if (!cur) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
    if (cur.dispatch_state !== "reconciliation_needed") return { ok: true, value: { state: cur.dispatch_state, awb: cur.awb_number } }
    const key = await this.keyForDispatch(tenantId, true)
    if (!key.ok) return { ok: false, error: { status: 409, code: key.refused, message: "Kunci Mengantar sedang diganti. Coba lagi sebentar lagi." } }
    const q = latestQuote(sql, slug)
    const pending = { ok: false as const, error: { status: 503, code: "RECONCILIATION_PENDING", message: "Status kiriman belum pasti. Sistem akan memeriksa lagi; jangan buat ulang kiriman ini." } }
    const journal = sql
      .exec<{ idempotency_key: string; created_at: number; request_json: string | null }>("SELECT idempotency_key, created_at, request_json FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY created_at DESC LIMIT 1", slug)
      .toArray()[0]
    const client = publicClient(this.env, key.key, tenantId)
    let found: Found | null = null
    try {
      // An order number on record (a COD hold moved here) finds the order for certain; the search by name may not.
      const known = cur.mengantar_order_code ? await client.getOrder({ orderId: cur.mengantar_order_code }) : null
      const item = known ?? (await findIssued(client, slug, journal, cur.true_recipient_json, now))
      if (item) found = { item, batchId: item.batch_id ?? null, batchCode: item.batch ?? null }
    } catch {
      return pending
    }
    if (!found && journal?.request_json && now - journal.created_at < 23 * 3600_000) {
      const release = await this.createTurn(cur.courier_code ?? "")
      try {
        // The resend may create the order: not for a suspended gerai (TASK-770) or a restricted
        // seller, nor with a key replaced while waiting.
        // It stays unknown and is read back again.
        if ((await this.suspended(tenantId).catch(() => true)) || this.restricted() || !this.keyVersionCurrent(key.version)) return pending
        const again = await resendCreate(client, journal.idempotency_key, journal.request_json)
        if (again === "pending") return pending
        if (again !== "refused") found = again
      } finally {
        release()
      }
    }
    const outcome = found ? outcomeOf(found.item, found.batchId, found.batchCode, (q?.cod_fee_mode ?? "none") !== "none") : null
    // The order exists but says neither AWB, unpaid nor refused (or it is a COD order without a resi): keep reading it back, never send it again.
    if (outcome?.kind === "ambiguous") return pending
    this.ctx.storage.transactionSync(() => {
      // The state may have moved while the read-back was awaited (another request resolved it): re-check.
      const again = sql.exec<{ dispatch_state: string }>("SELECT dispatch_state FROM shipments WHERE slug = ?", slug).toArray()[0]
      if (again?.dispatch_state !== "reconciliation_needed") return
      if (outcome?.kind === "rejected") this.recordRefused(slug, journal?.idempotency_key ?? "", outcome, now)
      else if (outcome) recordOutcome(sql, slug, journal?.idempotency_key ?? "", outcome, q?.cod_fee_idr ?? 0, now)
      else {
        setDispatchStatus(sql, slug, "draft", now, { dispatch_state: "draft", dispatch_error: "Tidak ditemukan di Mengantar setelah diperiksa; aman untuk diterbitkan ulang." })
        if (journal) sql.exec("UPDATE dispatch_journal SET state = 'failed', error = 'not found on read-back', updated_at = ? WHERE idempotency_key = ?", now, journal.idempotency_key)
        // The issue never reached Mengantar: give back the masking slot claimed for it.
        this.releaseIssueClaims(slug, now)
      }
    })
    await this.armOutbox()
    if (outcome?.kind === "rejected") return { ok: false, error: { status: 422, code: "PROVIDER_REJECTED", message: `Mengantar menolak kiriman: ${outcome.message}` } }
    const after = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
    return { ok: true, value: { state: after?.dispatch_state ?? "draft", awb: after?.awb_number ?? null } }
  }

  /**
   * A read-back outside a payment shows a held order paid (`isPaid`, or its AWB): its batch was paid as one, so while an
   * INV of it still waits for a resi, the batch is only read back from now on. When our last run on it failed midway the
   * payment may be that run's: the fence says so, and lasts until the others read back unpaid. Call it after the order
   * is recorded.
   */
  private fencePaidBatch(slug: string, batch: string | null, item: OrderItem, at: number): void {
    const sql = this.ctx.storage.sql
    const paid = ["resi", "paid"].includes(payRead(item)) && !codOf(sql, slug) && outcomeOf(item, batch, null, false).kind !== "rejected"
    if (!batch || !paid || waitingForResi(sql, batch).length === 0) return
    if (unresolvedBatchPay(sql, batch)) return acceptBatchPay(sql, batch)
    const half = lastRunHalfPaid(sql, batch)
    sql.exec(
      `INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, result_json, error, created_at, updated_at)
       VALUES (?, ?, 'pay_unpaid', 'unknown', ?, ?, 'read back: paid', ?, ?)`,
      `gx-pay-${crypto.randomUUID()}`, slug, JSON.stringify({ batch_id: batch, readBackOnly: true, providerKey: null, ...(half ? { partial: 1 } : {}) }), half ? null : '{"accepted":true}', at, at,
    )
  }

  /** Gives back what one issue attempt claimed (masking slot, API daily cap) when no parcel will leave under it. */
  private releaseIssueClaims(slug: string, now: number): void {
    const sql = this.ctx.storage.sql
    const s = sql.exec<{ mask_preset: string | null; sender_kind: string | null }>("SELECT s.mask_preset, c.sender_kind FROM shipments s LEFT JOIN sender_contacts c ON c.id = s.sender_contact_id WHERE s.slug = ?", slug).toArray()[0]
    const claimedAt = sql.exec<{ t: number }>("SELECT created_at AS t FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY created_at DESC LIMIT 1", slug).toArray()[0]?.t ?? now
    releasePreset(sql, (s?.mask_preset ?? "standar_gerai") as MaskPreset, s?.sender_kind === "reseller_dropship", claimedAt)
    releaseApiSpend(sql, slug)
  }

  /** A read-back shows the courier refused the order: the INV leaves the queue it was in and can only be cancelled. */
  private recordRefused(slug: string, journalKey: string, outcome: Extract<OrderOutcome, { kind: "rejected" }>, now: number): void {
    const sql = this.ctx.storage.sql
    // Without a journal row of its own (a plain read-back), the courier's reason goes to the create attempt.
    const key = journalKey || (sql.exec<{ k: string }>("SELECT idempotency_key AS k FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY created_at DESC LIMIT 1", slug).toArray()[0]?.k ?? "")
    recordOutcome(sql, slug, key, outcome, 0, now)
    this.releaseIssueClaims(slug, now)
  }

  /** `provider_unpaid_hold` → `POST /order/pay-unpaid` (shared primitive, journaled) → read back the AWB. */
  async payUnpaid(tenantId: string, slug: string, actorId: string, now: number = Date.now(), apiSpend: ApiSpend | null = null): Promise<IssueResult> {
    return this.withCause(slug, await this.payGuarded(tenantId, slug, actorId, now, apiSpend))
  }

  private async payGuarded(tenantId: string, slug: string, actorId: string, now: number, apiSpend: ApiSpend | null): Promise<IssueResult> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; mengantar_batch_object_id: string | null; mengantar_order_code: string | null }) | null
    if (!s) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
    if (s.dispatch_state !== "provider_unpaid_hold" || !s.mengantar_batch_object_id) return { ok: false, error: { status: 409, code: "NOT_UNPAID_HOLD", message: "Kiriman ini tidak menunggu saldo." } }
    // Mengantar does not charge a COD order at creation: there is nothing to pay, only a result to read back.
    if (((s as unknown as { cod_fee_mode: string | null }).cod_fee_mode ?? "none") !== "none") return { ok: false, error: { status: 409, code: "COD_NOT_PAYABLE", message: `Kiriman COD tidak memakai saldo Mengantar. ${UNKNOWN_COPY}` } }
    // One call per batch at a time, and after an unknown outcome the order is read back first instead of paying again
    // (ADR-0004). Each call also carries its journal key as Mengantar's `idempotencyKey` (v2.1.0), so a request
    // Mengantar is still running is refused instead of paying the batch a second time.
    const busy = this.takeTurn("pay", s.mengantar_batch_object_id)
    if (busy) return { ok: false, error: busy }
    try {
      // After an unresolved attempt the batch is only read back, which a restricted seller's key may still do.
      const key = await this.keyForDispatch(tenantId, unresolvedBatchPay(sql, s.mengantar_batch_object_id))
      if (!key.ok) return { ok: false, error: keyRefusal(key.refused) }
      // Any unresolved attempt for ANY INV of this batch (pay-unpaid settles the whole batch) → read back, never pay.
      const unresolved = unresolvedBatchPay(sql, s.mengantar_batch_object_id)
      // At most 50 characters (Mengantar's key limit): `gx-pay-` + a UUID.
      const idem = `gx-pay-${crypto.randomUUID()}`
      // The key Mengantar remembers (24 h from its first use): after an attempt whose answer never arrived and that was
      // later closed as unpaid (by a read-back, manual or `recoverUnpaid`), the next payment sends that same key again, so
      // Mengantar replays its answer or refuses while it still runs, instead of running a second payment. A key Mengantar
      // answered for certain (a 4xx it decided, a replay, `UNRESOLVED`) is retired: the next payment uses a new one.
      const providerKey = unresolved
        ? idem
        : (sql
            .exec<{ k: string }>(
              `SELECT j.idempotency_key AS k FROM dispatch_journal j WHERE j.op = 'pay_unpaid' AND j.state = 'failed'
                 AND json_extract(j.request_json, '$.providerKey') = j.idempotency_key AND j.created_at > ?2
                 AND (json_extract(j.request_json, '$.batch_id') = ?1 OR j.slug IN (SELECT slug FROM shipments WHERE mengantar_batch_object_id = ?1))
                 AND NOT EXISTS (SELECT 1 FROM dispatch_journal x WHERE x.op = 'pay_unpaid' AND json_extract(x.request_json, '$.providerKey') = j.idempotency_key AND json_extract(x.request_json, '$.retired') = 1)
               ORDER BY j.created_at DESC LIMIT 1`,
              s.mengantar_batch_object_id,
              now - 23 * 3_600_000,
            )
            .toArray()[0]?.k ?? idem)
      // An API key pays the whole held batch: every held INV of it counts once against its daily cap.
      const capped = this.ctx.storage.transactionSync((): "cap" | "reserved" | "already" | "moved" | "KEY_ROTATING" | "KEY_REJECTED" | null => {
        // The key lookup yields: pay only what still waits, with the key that is still the current one.
        if (!this.stillHeld(slug)) return "moved"
        if (!this.keyVersionCurrent(key.version)) return "KEY_ROTATING"
        if (!unresolved && this.restricted()) return "KEY_REJECTED"
        let r: "cap" | "reserved" | "already" | null = null
        if (apiSpend) {
          const held = sql.exec<{ slug: string }>("SELECT slug FROM shipments WHERE mengantar_batch_object_id = ? AND dispatch_state = 'provider_unpaid_hold'", s.mengantar_batch_object_id).toArray()
          r = reserveApiSpend(sql, apiSpend, held.map((h) => ({ slug: h.slug, amount: spendAmount(latestQuote(sql, h.slug)) })), now)
          if (r === "cap") return r
        }
        // A read-back of a batch whose run failed midway says so from its first row: a crash after this line must not
        // leave an attempt that looks like a whole payment.
        sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES (?, ?, 'pay_unpaid', 'in_flight', ?, ?, ?)", idem, slug, JSON.stringify({ batch_id: s.mengantar_batch_object_id, readBackOnly: unresolved, providerKey: unresolved ? null : providerKey, ...(halfPaidBatch(sql, s.mengantar_batch_object_id) ? { partial: 1 } : {}) }), now, now)
        return r
      })
      if (capped === "cap") return { ok: false, error: CAP_REACHED }
      if (capped === "moved") return { ok: false, error: { status: 409, code: "NOT_UNPAID_HOLD", message: "Kiriman ini tidak menunggu saldo." } }
      if (capped === "KEY_ROTATING" || capped === "KEY_REJECTED") return { ok: false, error: keyRefusal(capped) }
      return await this.payUnpaidFenced(tenantId, slug, actorId, s, publicClient(this.env, key.key, tenantId), idem, unresolved, providerKey)
    } finally {
      this.dispatching.delete(`pay:${s.mengantar_batch_object_id}`)
    }
  }

  private async payUnpaidFenced(
    tenantId: string,
    slug: string,
    actorId: string,
    s: ShipmentRow & { dispatch_state: string; mengantar_batch_object_id: string | null; mengantar_order_code: string | null },
    client: ReturnType<typeof publicClient>,
    idem: string,
    unresolved: boolean,
    providerKey: string = idem,
  ): Promise<IssueResult> {
    const sql = this.ctx.storage.sql
    let payError: string | null = unresolved ? "previous attempt unresolved" : null
    let accepted = false
    let partial = false
    try {
      if (!unresolved) {
        await client.payUnpaid(s.courier_code as Courier, s.mengantar_batch_object_id!, providerKey)
        accepted = true
      }
    } catch (err) {
      const e = err as { ambiguous?: boolean; code?: string | null; message?: string; status?: number | null; idempotentReplayed?: boolean }
      // Only a 4xx answer proves nothing was paid — except "no unpaid orders in this batch" (lion, anteraja, pos, spx),
      // which says the batch is already paid: the read-back below records it.
      const nothingToPay = /no unpaid orders/i.test(e.message ?? "")
      // The same key still running, or a first run that never finished (it may have paid part of the batch): unknown.
      const unknownRun = e.code === "IDEMPOTENCY_REQUEST_IN_PROGRESS" || e.code === "IDEMPOTENCY_REQUEST_UNRESOLVED"
      // The run ended with an error, but orders paid before it keep their AWB: the read-back below tells which.
      partial = e.status === 400 && (e.code === "PAY_UNPAID_FAILED" || (!e.code && /^error on payunpaid/i.test(e.message ?? "")))
      // Mengantar answered this key for certain (an unresolved key is never run again; a decided 4xx, e.g. a low balance,
      // would be replayed to every retry): retire it. 401/403/408/429 are refused before the key is looked at.
      const decided = e.code === "IDEMPOTENCY_REQUEST_UNRESOLVED" || e.idempotentReplayed === true || (!e.ambiguous && !unknownRun && typeof e.status === "number" && e.status >= 400 && e.status < 500 && ![401, 403, 408, 429].includes(e.status))
      if (decided) sql.exec("UPDATE dispatch_journal SET request_json = json_set(request_json, '$.retired', 1) WHERE idempotency_key = ?", idem)
      if (partial) sql.exec("UPDATE dispatch_journal SET request_json = json_set(request_json, '$.partial', 1) WHERE idempotency_key = ?", idem)
      if (!nothingToPay && !unknownRun && !partial && !e.ambiguous && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
        this.ctx.storage.transactionSync(() => sql.exec("UPDATE dispatch_journal SET state = 'failed', request_json = json_set(request_json, '$.refused', 1), error = ?, updated_at = ? WHERE idempotency_key = ?", `${e.code}: ${e.message}`.slice(0, 300), Date.now(), idem))
        // Live Mengantar production returns HTTP 400 `{"success":false,"message":"balance is not enough"}` with no `code` (TASK-604).
        const access = accessRefusal(err)
        if (access) return { ok: false, error: { status: 409, ...access } }
        const lowBal = e.code === "INSUFFICIENT_BALANCE" || /balance.*not.*enough|insufficient.*balance|saldo.*tidak.*cukup/i.test(e.message ?? "")
        if (lowBal) await this.shortBalance(tenantId, slug)
        return {
          ok: false,
          error: {
            status: 402,
            code: lowBal ? "INSUFFICIENT_BALANCE" : (e.code ?? "PAY_UNPAID_FAILED"),
            message: lowBal ? "Saldo Mengantar belum cukup. Isi saldo dulu, lalu coba lagi." : PAY_FAILED_COPY,
          },
        }
      }
      // "No unpaid orders" means Mengantar holds the batch as paid: an accepted payment, never paid again.
      if (nothingToPay) accepted = true
      else payError = e.code ?? "ambiguous"
    }
    // Whatever happened, the truth is the order itself: read it back.
    let item: OrderItem | null = null
    try {
      item = await client.getOrder({ orderId: String(s.mengantar_order_code) })
    } catch {
      item = null
    }
    // `pay-unpaid` settles the whole batch: read back the other INVs of the same batch too (no repeat pay later).
    const siblings = sql.exec<{ slug: string; mengantar_order_code: string | null }>("SELECT slug, mengantar_order_code FROM shipments WHERE mengantar_batch_object_id = ? AND slug != ? AND dispatch_state = 'provider_unpaid_hold'", s.mengantar_batch_object_id, slug).toArray()
    const siblingItems: Array<{ slug: string; item: OrderItem }> = []
    const siblingRefused: Array<{ slug: string; outcome: Extract<OrderOutcome, { kind: "rejected" }> }> = []
    const own = item ? outcomeOf(item, s.mengantar_batch_object_id, item.batch ?? null, false) : null
    const reads: PayRead[] = own?.kind === "rejected" ? [] : [payRead(item)]
    // This run or an earlier open one stopped midway; this attempt may outlive the earlier one, so it says so too.
    if (halfPaidBatch(sql, s.mengantar_batch_object_id)) sql.exec("UPDATE dispatch_journal SET request_json = json_set(request_json, '$.partial', 1) WHERE idempotency_key = ?", idem)
    // An answer lost just now proves nothing yet: the payment may still run. Only a later read-back, or Mengantar's own
    // word that the run failed, lets the rest of the batch be read as unpaid.
    const conclusive = unresolved || partial
    for (const sib of siblings) {
      const it = (item?.cnote_no || conclusive) && sib.mengantar_order_code ? await client.getOrder({ orderId: sib.mengantar_order_code }).catch(() => null) : null
      const cod = codOf(sql, sib.slug)
      const o = it ? outcomeOf(it, s.mengantar_batch_object_id, it.batch ?? null, cod) : null
      if (it?.cnote_no) siblingItems.push({ slug: sib.slug, item: it })
      if (o?.kind === "rejected") siblingRefused.push({ slug: sib.slug, outcome: o })
      else if (!cod) reads.push(payRead(it))
    }
    for (const w of waitingForResi(sql, s.mengantar_batch_object_id)) if (w.slug !== slug && w.dispatch_state !== "provider_unpaid_hold") reads.push("cancelling")
    const at = Date.now()
    const batchSlugs = "SELECT slug FROM shipments WHERE mengantar_batch_object_id = ?"
    const verdict = this.ctx.storage.transactionSync(() => {
      // Read here, not before the call: a poll may have marked the batch paid while the payment ran.
      const v = payVerdict(payAttempt(sql, s.mengantar_batch_object_id, accepted), reads)
      const verdict = v === "unpaid" && !conclusive ? "open" : v
      for (const sib of siblingRefused) if (this.stillHeld(sib.slug)) this.recordRefused(sib.slug, "", sib.outcome, at)
      for (const sib of siblingItems) if (this.stillHeld(sib.slug)) recordOutcome(sql, sib.slug, idem, { kind: "issued", item: sib.item, batchId: s.mengantar_batch_object_id, batchCode: sib.item.batch ?? null }, latestQuote(sql, sib.slug)?.cod_fee_idr ?? 0, at)
      if (own?.kind === "rejected" && this.stillHeld(slug)) this.recordRefused(slug, idem, own, at)
      if (item?.cnote_no) {
        if (this.stillHeld(slug)) recordOutcome(sql, slug, idem, { kind: "issued", item, batchId: s.mengantar_batch_object_id, batchCode: item.batch ?? null }, latestQuote(sql, slug)?.cod_fee_idr ?? 0, at)
        this.audit(tenantId, at, "user", actorId, "shipment.pay_unpaid", { slug })
      }
      if (verdict === "settled" || verdict === "unpaid") {
        // Every open attempt of the batch closes with this read-back; after `unpaid` the next click may pay.
        const error = item?.cnote_no ? null : own?.kind === "rejected" ? "courier refused the order" : unresolved ? "read back: still unpaid" : payError
        sql.exec(`UPDATE dispatch_journal SET state = ?, error = COALESCE(?, error), updated_at = ? WHERE slug IN (${batchSlugs}) AND op = 'pay_unpaid' AND (state IN ('in_flight','unknown') OR idempotency_key = ?)`, item?.cnote_no ? "done" : "failed", error, at, s.mengantar_batch_object_id, idem)
      } else {
        // This attempt keeps the fence: from now on the batch is only read back.
        const error = payError && !unresolved ? payError : verdict === "accepted" ? "batch paid; resi pending on read-back" : "batch read-back incomplete"
        sql.exec("UPDATE dispatch_journal SET state = 'unknown', error = ?, updated_at = ? WHERE idempotency_key = ?", error, at, idem)
        if (verdict === "accepted") acceptBatchPay(sql, s.mengantar_batch_object_id)
      }
      return verdict
    })
    const stillUnpaid = partial && verdict === "unpaid" && own?.kind === "unpaid"
    // Nothing was paid: no sync (it would pay again every minute while the provider error lasts).
    if (!stillUnpaid || siblingItems.length) this.scheduleFinanceSync(Date.now())
    await this.armOutbox()
    const after = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
    if (own?.kind === "rejected") return { ok: false, error: { status: 422, code: "PROVIDER_REJECTED", message: `Mengantar menolak kiriman: ${own.message}` } }
    if (after?.dispatch_state !== "issued") {
      if (stillUnpaid) return { ok: false, error: { status: 402, code: "PAY_UNPAID_FAILED", message: PAY_FAILED_COPY } }
      if (verdict === "accepted" || item?.isPaid === true) return { ok: false, error: { status: 409, code: "AWB_PENDING", message: "Mengantar sudah menerima pembayaran, tetapi resi belum terbit. Sistem memeriksa ulang otomatis; jangan bayar lagi." } }
      return { ok: false, error: { status: 409, code: "STILL_UNPAID", message: "Resi belum terbit dan pembayarannya belum tercatat di Mengantar. Coba lagi sebentar lagi." } }
    }
    return { ok: true, value: { state: "issued", awb: after.awb_number } }
  }

  /**
   * Cancel before pickup (spec 03 §1.1): a paid INV needs its payment voided first; issued orders go through
   * `DELETE /order`. Only `deletedCount` proves the delete; anything else is read back. Mengantar no longer lists a
   * deleted order, so an empty read-back after an attempted delete is the proof (unknown → `cancel_unknown`).
   */
  async cancelShipment(tenantId: string, slug: string, actorId: string, reason: string, now: number = Date.now()): Promise<{ ok: true; value: { state: string } } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    await this.adoptInterrupted(now)
    const s = readShipment(this.ctx.storage.sql, slug) as (ShipmentRow & { dispatch_state: string; mengantar_batch_object_id: string | null }) | null
    // Nothing to do at Mengantar: no turn needed.
    if (!s || s.dispatch_state === "cancelled") return this.cancelOwned(tenantId, slug, actorId, reason, now)
    const batch = s.mengantar_batch_object_id ?? slug
    const busy = this.takeTurn("cancel", batch)
    if (busy) return { ok: false, error: busy }
    try {
      return await this.cancelOwned(tenantId, slug, actorId, reason, now)
    } finally {
      this.dispatching.delete(`cancel:${batch}`)
    }
  }

  private async cancelOwned(tenantId: string, slug: string, actorId: string, reason: string, now: number): ReturnType<GeraiVaultDO["cancelShipment"]> {
    const sql = this.ctx.storage.sql
    const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; counter_payment_status: string; mengantar_order_code: string | null; mengantar_order_item_id: string | null; mengantar_batch_object_id: string | null }) | null
    if (!s) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
    if (s.dispatch_state === "cancelled") return { ok: true, value: { state: "cancelled" } }
    const cannotCancel = { ok: false as const, error: { status: 409, code: "CANNOT_CANCEL", message: "Kiriman sudah dijemput atau diserahkan; tidak bisa dibatalkan di sini." } }
    const voidFirst = { ok: false as const, error: { status: 409, code: "VOID_PAYMENT_FIRST", message: "Batalkan pembayaran dulu, baru kiriman bisa dibatalkan." } }
    // The courier moved a parcel whose cancel was still unknown: the order is live and the INV issued again, paid or not.
    if (this.ctx.storage.transactionSync(() => settleMovedCancel(sql, slug, now))) {
      await this.armOutbox()
      return cannotCancel
    }
    // An unknown cancel of an INV that is paid, or that the courier moved before its AWB is known here, is only read
    // back (no DELETE): the order is usually live, and then the payment stands.
    const paid = s.counter_payment_status === "paid"
    // A reported loss moves no status, but only the courier that has the parcel can lose it.
    const moved = movedByCourier(s.provider_status) || isReportedLost(sql, slug)
    const readOnly = s.dispatch_state === "cancel_unknown" && !!s.mengantar_order_code && (paid || moved)
    // What refuses the cancel for good comes before the payment: voiding it first would leave a live parcel unpaid.
    if (["issuing_in_flight", "reconciliation_needed"].includes(s.dispatch_state)) return { ok: false, error: { status: 409, code: "DISPATCH_UNRESOLVED", message: "Status penerbitan belum pasti. Tunggu pemeriksaan selesai." } }
    // A courier-canceled order stays cancellable (Public API v2.0.7: deleted and refunded once when canceled before
    // pickup; otherwise Mengantar refuses and the read-back decides). Never once it is in our or the courier's custody.
    if (s.custody_stage !== "none" || !["draft", "failed", "issued", "provider_unpaid_hold", "cancel_unknown"].includes(s.dispatch_state) || (moved && !readOnly)) return cannotCancel
    // Before the payment is touched: Anteraja refuses the delete of an order younger than 5 minutes, so voiding first
    // would leave a live, unpaid parcel. Counted from the recorded answer of the create: never before the order existed,
    // and not from the resi, which a hold gets later.
    if (s.courier_code === "anteraja" && s.mengantar_order_code && !readOnly && ["issued", "provider_unpaid_hold", "cancel_unknown"].includes(s.dispatch_state)) {
      const created = sql.exec<{ t: number | null }>("SELECT MAX(updated_at) AS t FROM dispatch_journal WHERE slug = ? AND op = 'create_order' AND state = 'done'", slug).one().t
      const from = (created ?? 0) + ANTERAJA_CANCEL_AFTER_MS
      if (now < from) {
        const at = new Date(Math.ceil(from / 60_000) * 60_000 + WIB_OFFSET_MS).toISOString().slice(11, 16).replace(":", ".")
        return { ok: false, error: { status: 409, code: "CANCEL_TOO_EARLY", message: `Anteraja baru bisa dibatalkan 5 menit setelah kiriman dibuat. Coba lagi pukul ${at} WIB. Pembayaran jangan dibatalkan dulu.` } }
      }
    }
    if (paid && !readOnly) return voidFirst
    const finishCancel = (at: number) => {
      this.ctx.storage.transactionSync(() => {
        this.scheduleFinanceSync(at)
        setDispatchStatus(sql, slug, "cancelled", at, { dispatch_state: "cancelled", cancelled_at: at, counter_payment_status: "voided", custody_stage: "cancelled_local", custody_at: at })
        releaseApiSpend(sql, slug)
        // A cancelled INV leaves any open pickup manifest it was scanned into (never handed over on a Surat Jalan).
        const open = sql.exec<{ batch_id: string }>("SELECT i.batch_id FROM pickup_batch_items i JOIN pickup_batches b ON b.id = i.batch_id WHERE i.slug = ? AND b.status = 'open'", slug).toArray()
        for (const o of open) {
          sql.exec("DELETE FROM pickup_batch_items WHERE batch_id = ? AND slug = ?", o.batch_id, slug)
          sql.exec("UPDATE pickup_batches SET scanned_count = (SELECT COUNT(*) FROM pickup_batch_items WHERE batch_id = ?1) WHERE id = ?1", o.batch_id)
        }
        this.audit(tenantId, at, "user", actorId, "shipment.cancel", { slug, reason })
      })
    }
    if (!s.mengantar_order_code) {
      finishCancel(now)
      await this.armOutbox()
      return { ok: true, value: { state: "cancelled" } }
    }
    if (!this.allowRate("cancel", 20, now)) return { ok: false, error: { status: 429, code: "CANCEL_RATE_LIMITED", message: "Terlalu banyak pembatalan dalam semenit. Coba lagi sebentar lagi." } }
    const key = await this.keyForDispatch(tenantId, true)
    if (!key.ok) return { ok: false, error: { status: 409, code: key.refused, message: "Kunci Mengantar sedang diganti. Coba lagi sebentar lagi." } }
    const client = publicClient(this.env, key.key, tenantId)
    const idem = `gx-cancel-${slug}-${now}`
    // `ids` takes only the `_id`; an order known by its number alone goes as `orderIds`.
    const target = s.mengantar_order_item_id ? { ids: [s.mengantar_order_item_id] } : { orderIds: [s.mengantar_order_code] }
    // An unknown cancel whose own DELETE was refused has not been tried successfully: only then is it sent again.
    const lastError = sql.exec<{ error: string | null }>("SELECT error FROM dispatch_journal WHERE slug = ? AND op = 'cancel_order' AND state = 'unknown' ORDER BY created_at DESC LIMIT 1", slug).toArray()[0]?.error
    const lastRefused = !!lastError && !["read-back failed", "cancel interrupted"].includes(lastError)
    // The key lookup yields: another cancel, a payment or a scan may have run meanwhile. Claim only if nothing moved.
    const claimed = this.ctx.storage.transactionSync(() => {
      const cur = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; counter_payment_status: string }) | null
      const keyRow = readConnection(sql)
      if (!keyRow || keyRow.rotation_state !== "idle" || keyRow.key_version !== key.version) return false
      if (!cur || cur.dispatch_state !== s.dispatch_state || cur.counter_payment_status !== s.counter_payment_status || cur.custody_stage !== s.custody_stage || cur.provider_status !== s.provider_status) return false
      sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES (?, ?, 'cancel_order', 'in_flight', ?, ?, ?)", idem, slug, JSON.stringify(target), now, now)
      setDispatchStatus(sql, slug, s.status, now, { dispatch_state: "cancel_in_flight" })
      return true
    })
    if (!claimed) return { ok: false, error: { status: 409, code: "CANCEL_IN_PROGRESS", message: "Kiriman ini sedang diproses. Muat ulang lalu coba lagi." } }
    this.maybeInFlight = true
    await this.armAlarm()
    // Courier-canceled before our cancel: the read-back says CANCELED either way, so only our own accepted DELETE
    // proves Mengantar deleted (and refunded) it. A retry of an unknown outcome therefore sends DELETE again, as does
    // one whose last DELETE was refused for certain (nothing was deleted by it).
    const courierCanceled = s.provider_status === "cancelled"
    const finished = async (at: number) => {
      this.ctx.storage.transactionSync(() => sql.exec("UPDATE dispatch_journal SET state = 'done', updated_at = ? WHERE idempotency_key = ?", at, idem))
      finishCancel(at)
      await this.armOutbox()
      return { ok: true as const, value: { state: "cancelled" } }
    }
    // Only read back: the last DELETE keeps its answer, so an unlisted order after a refused one still proves nothing.
    let refusedByProvider: string | null = readOnly && lastRefused ? lastError : null
    if (!readOnly && (s.dispatch_state !== "cancel_unknown" || courierCanceled || lastRefused)) {
      try {
        const res = await client.deleteOrders(s.courier_code as Courier, target)
        if ((res.deletedCount ?? 0) >= 1) return await finished(Date.now())
        // Found but skipped (past pickup, too soon for the courier): nothing was deleted or returned. Without a count
        // (`success: false`, "Orders already deleted") nothing matched: the read-back tells.
        // The courier's reasons go to the journal after the code (redacted, bounded); the operator never sees them.
        if (res.success && res.deletedCount === 0) refusedByProvider = `NOT_DELETED${res.errorMessages?.length ? `: ${redactString(res.errorMessages.join(" | ")).slice(0, 240)}` : ""}`
      } catch (err) {
        const e = err as { ambiguous?: boolean; code?: string | null; message?: string; status?: number | null }
        // Stored as a code only: the text of an error answer never reaches the journal or the operator.
        // Only a 4xx answer is a refusal; the read-back below decides everything else.
        // `There is no order to delete` (lion, anteraja, pos, spx) is their "already deleted": read back too.
        if (!e.ambiguous && typeof e.status === "number" && e.status >= 400 && e.status < 500 && !/no order to delete/i.test(e.message ?? "")) refusedByProvider = accessRefusal(err)?.code ?? (e.code && /^[A-Z0-9_]{1,40}$/.test(e.code) ? e.code : "REFUSED")
      }
    }
    // Read back. A failed read (nothing known) is not an empty one (Mengantar does not list the order any more).
    let item: OrderItem | null = null
    let unlisted = false
    try {
      item = await client.getOrder({ orderId: String(s.mengantar_order_code) })
      unlisted = item === null
    } catch {
      item = null
    }
    const at = Date.now()
    const cat = (item?.statusCategory ?? item?.status ?? "").toUpperCase()
    // Only an unlisted order after a DELETE that was not refused is deleted (DEC-284). One still listed as CANCELED was
    // canceled by the courier and not refunded: it needs our accepted DELETE, so the next press sends it (again).
    if (!refusedByProvider && unlisted && !paid) return await finished(at)
    // A courier-canceled order whose DELETE was not confirmed stays unresolved (refused: as before; ambiguous: unknown).
    const known = item !== null && !(courierCanceled && !refusedByProvider)
    // A refused account fails the read-back as well, but its DELETE did nothing: the INV stays what it was.
    const denied = item === null && !unlisted && !readOnly && !!refusedByProvider && isAccessCode(refusedByProvider) && s.dispatch_state !== "cancel_unknown"
    this.ctx.storage.transactionSync(() => {
      sql.exec("UPDATE dispatch_journal SET state = ?, error = ?, updated_at = ? WHERE idempotency_key = ?", known || denied ? "failed" : "unknown", refusedByProvider ?? (known ? `still ${cat}` : "read-back failed"), at, idem)
      if (denied) return void setDispatchStatus(sql, slug, readShipment(sql, slug)!.status, at, { dispatch_state: s.dispatch_state })
      if (!known) {
        this.cancelUnknown(slug, at)
        if (item && !s.awb_number) this.fencePaidBatch(slug, s.mengantar_batch_object_id, item, at)
        return
      }
      // Read back and still active: the order is issued (or unpaid) again — never left in `cancel_unknown`. `status` is
      // the current one: a scan may have been recorded while Mengantar was answering.
      const cod = codOf(sql, slug)
      const hold = ["cancel_unknown", "provider_unpaid_hold"].includes(s.dispatch_state)
      const restored = item!.cnote_no ? "issued" : hold ? (cod ? "reconciliation_needed" : "provider_unpaid_hold") : s.dispatch_state
      setDispatchStatus(sql, slug, readShipment(sql, slug)!.status, at, { dispatch_state: restored })
      // Without an AWB of our own, the read-back is recorded like any other: paid meanwhile (its AWB is stored), still
      // unpaid, or refused by the courier.
      const seen = !s.awb_number ? outcomeOf(item!, s.mengantar_batch_object_id, item!.batch ?? null, cod) : null
      if (seen?.kind === "issued" || seen?.kind === "unpaid") recordOutcome(sql, slug, "", seen, latestQuote(sql, slug)?.cod_fee_idr ?? 0, at)
      else if (seen?.kind === "ambiguous" && cod && hold) recordOutcome(sql, slug, "", seen, 0, at)
      else if (seen?.kind === "ambiguous" && hold && item!.isPaid === true) this.scheduleFinanceSync(at)
      else if (seen?.kind === "rejected" && s.status !== "draft") this.recordRefused(slug, "", seen, at)
      else if (seen?.kind === "rejected") setDispatchStatus(sql, slug, "draft", at, { dispatch_state: "failed" })
      if (seen?.kind === "issued") this.scheduleFinanceSync(at)
      if (seen && hold) this.fencePaidBatch(slug, s.mengantar_batch_object_id, item!, at)
    })
    await this.armOutbox()
    const after = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
    if (after?.dispatch_state === "issued" && (movedByCourier(after.provider_status) || isReportedLost(sql, slug))) return cannotCancel
    // Deleted, or canceled by the courier, while the counter holds its payment: the money is given back first.
    if (!known && paid && (item || unlisted)) return voidFirst
    // The account was refused, not this cancel: nothing was deleted, and the next press sends it again.
    if (!readOnly && refusedByProvider && isAccessCode(refusedByProvider)) return { ok: false, error: { status: 409, code: refusedByProvider, message: refusedByProvider === "KEY_REJECTED" ? "Mengantar menolak akses akun gerai ini, jadi kiriman belum dibatalkan. Pemilik gerai perlu memeriksa Pengaturan › Mengantar, lalu batalkan lagi." : ACCESS_COPY.ACCESS_BLOCKED } }
    if (!known) return { ok: false, error: { status: 503, code: "CANCEL_UNKNOWN", message: "Hasil pembatalan belum pasti. Jangan kirim paket ini dulu; ulangi pembatalannya untuk memeriksa hasilnya." } }
    // Nothing was refused: the earlier request did not reach Mengantar (or did not apply) and the order is still listed.
    if (!refusedByProvider && (cat === "CANCELED" || cat === "CANCELLED")) return { ok: false, error: { status: 409, code: "CANCEL_NOT_APPLIED", message: "Kurir sudah membatalkan kiriman ini, tetapi pembatalan di Mengantar belum selesai. Tekan Batalkan sekali lagi untuk menyelesaikannya." } }
    if (!refusedByProvider) return { ok: false, error: { status: 409, code: "CANCEL_NOT_APPLIED", message: "Pembatalan belum diterapkan di Mengantar; kiriman masih aktif. Tekan Batalkan sekali lagi bila masih ingin membatalkan." } }
    // The order read back tells which: still deletable, so the courier did not take it yet; anything else is past pickup.
    if (DELETABLE.includes(cat)) return { ok: false, error: { status: 409, code: "CANCEL_REFUSED", message: "Kurir belum menerima pembatalan ini. Coba lagi beberapa menit lagi; bila tetap ditolak, Buat Tiket." } }
    return { ok: false, error: { status: 409, code: "CANCEL_REFUSED", message: "Mengantar menolak pembatalan. Kiriman mungkin sudah dijemput kurir; periksa status terbarunya." } }
  }

  /** Fixed one-minute window counter per operation, stored in the object (survives restarts). */
  private allowRate(op: "issue" | "cancel" | "proof", perMinute: number, now: number): boolean {
    const sql = this.ctx.storage.sql
    sql.exec("CREATE TABLE IF NOT EXISTS vault_rate (op TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)")
    const w = Math.floor(now / 60_000) * 60_000
    const r = sql.exec<{ count: number }>(
      "INSERT INTO vault_rate (op, window_start, count) VALUES (?, ?, 1) ON CONFLICT(op) DO UPDATE SET count = CASE WHEN window_start = excluded.window_start THEN count + 1 ELSE 1 END, window_start = excluded.window_start RETURNING count",
      op,
      w,
    ).one()
    return r.count <= perMinute
  }

  /** Mengantar calls of `pickupFor` that run now, by what they create. */
  private pickupCalls = new Map<string, Promise<void>>()
  /**
   * The answer of the same call when one already runs; its failure is shared too. `run` also stores what it made: a
   * parcel that comes after it reads the stored value, never a gap between the two.
   */
  private shared(key: string, run: () => Promise<void>): Promise<void> {
    const running = this.pickupCalls.get(key)
    if (running) return running
    const call = run().finally(() => this.pickupCalls.delete(key))
    this.pickupCalls.set(key, call)
    return call
  }

  /** The default outlet as the pickup needs it. */
  private pickupOutlet() {
    return (
      this.ctx.storage.sql
        .exec<{ id: string; name: string; pic_name: string | null; pic_phone: string | null; whatsapp: string | null; mengantar_area_id: string | null; mengantar_address_id: string | null; street_address: string | null; latitude: number | null; longitude: number | null }>(
          "SELECT id, name, pic_name, pic_phone, whatsapp, mengantar_area_id, mengantar_address_id, street_address, latitude, longitude FROM tenant_outlets WHERE is_default = 1 LIMIT 1",
        )
        .toArray()[0] ?? null
    )
  }

  /**
   * Pickup reference for one create-order (Mengantar v2.0.0, DEC-238): registers the outlet address once (with
   * `PICKUP_PIC`/`PICKUP_PIC_PHONE`, and `pinpointData` when the outlet has coordinates); a `scheduledPickup` reuses or
   * reserves a `POST /time` slot ≥ 120 min ahead in WIB (SPX: inside an open `pickupSchedule` window) and sends the
   * vehicle `volume` from the billable weight. Pos Indonesia scheduled pickup needs the outlet coordinates. A courier
   * that does not pick up at the origin is refused unless the gerai chose `Antar ke agen`; the mode is never switched.
   * The outlet is read again after every wait: another parcel may have registered its address meanwhile, and the owner
   * may have moved it, in which case the lookups start over.
   */
  private async pickupFor(tenantId: string, q: { courier_code: string; service_code: string; billable_weight_gram: number; origin_area_id: string; destination_area_id: string; provider_weight_kg_text: string }, apiKey: string, now: number): Promise<{ ok: true; value: PickupRef & { outletId: string } } | { ok: false; error: DispatchError }> {
    const sql = this.ctx.storage.sql
    const o = this.pickupOutlet()
    if (!o?.mengantar_area_id) return { ok: false, error: { status: 409, code: "NO_PICKUP_AREA", message: "Titik jemput gerai belum diatur." } }
    // The outlet moved to another area after the price was read: that price is not for the new place.
    if (movedOrigin(sql, q.origin_area_id)) return { ok: false, error: QUOTE_EXPIRED }
    // Mengantar requires PICKUP_PIC_PHONE and PICKUP_ADDRESS when the address is registered (v2.0.0 add-users-address).
    if (!o.mengantar_address_id && (!(o.whatsapp ?? o.pic_phone) || !o.street_address)) {
      return { ok: false, error: { status: 409, code: "PICKUP_CONTACT_REQUIRED", message: "Alamat lengkap dan nomor WhatsApp gerai belum diisi. Lengkapi di Pengaturan › Profil Gerai." } }
    }
    const pref = sql.exec<{ pickup_mode: string }>("SELECT pickup_mode FROM tenant_courier_prefs WHERE courier_code = ?", q.courier_code).toArray()[0]
    const type: "dropOff" | "scheduledPickup" = pref?.pickup_mode === "drop_off_only" ? "dropOff" : "scheduledPickup"
    const pinpoint = typeof o.latitude === "number" && typeof o.longitude === "number" ? { lat: o.latitude, lng: o.longitude } : null
    if (type === "scheduledPickup" && q.courier_code === "pos" && !pinpoint) {
      return { ok: false, error: { status: 409, code: "PICKUP_PINPOINT_REQUIRED", message: "Penjemputan Pos Indonesia butuh titik koordinat gerai. Isi Latitude dan Longitude di Pengaturan › Profil Gerai." } }
    }
    const client = publicClient(this.env, apiKey, tenantId)
    // SPX only books inside a slot it has open; the estimate tells which (absent → no SPX-specific narrowing).
    let windows: SpxWindows | null = null
    if (type === "scheduledPickup") {
      // Coverage is read again here, for the area the courier is sent to now: the quote may be older than a change of
      // coverage, outlet or the gerai's own choice. A failed estimate says nothing about pickup, so it refuses nothing.
      const est = await client.estimate({ originId: o.mengantar_area_id, destinationId: q.destination_area_id, courier: q.courier_code as Courier, weightKg: Number(q.provider_weight_kg_text) }).catch(() => null)
      if (Object.entries(est ?? {}).some(([k, r]) => [q.courier_code, q.service_code].includes(RATE_KEY_TO_SERVICE[k] ?? k) && noPickup(r))) {
        return { ok: false, error: { status: 409, code: "PICKUP_UNAVAILABLE", message: `${noPickupMessage(q.courier_code)} Kiriman belum diterbitkan.` } }
      }
      windows = est?.spx?.pickupSchedule ?? null
    }
    const { mengantar_address_id: _known, ...place } = o
    /** The registered address as it is now; `moved` once the owner changed the outlet these lookups were made for. */
    const current = (): { moved: boolean; addressId: string | null } => {
      const { mengantar_address_id: addressId = null, ...at } = this.pickupOutlet() ?? {}
      return { moved: JSON.stringify(at) !== JSON.stringify(place), addressId }
    }
    const contact = { areaId: o.mengantar_area_id, name: o.name, pic: o.pic_name ?? o.name, phone: o.whatsapp ?? o.pic_phone ?? "", address: o.street_address ?? o.name, pinpoint }
    // Two parcels issued at the same moment share one registration and one slot: Mengantar makes a new one per call. An
    // address made for an outlet that moved meanwhile is not stored.
    const register = () =>
      this.shared(JSON.stringify(contact), async () => {
        const id = await client.saveAddress(contact)
        if (!current().moved) sql.exec("UPDATE tenant_outlets SET mengantar_address_id = ?, updated_at = ? WHERE id = ? AND mengantar_address_id IS NULL", id, Date.now(), o.id)
      })
    let retried = false
    for (;;) {
      const { moved, addressId } = current()
      if (moved) return this.pickupFor(tenantId, q, apiKey, now)
      if (!addressId) {
        try {
          await register()
        } catch (err) {
          const access = accessRefusal(err)
          if (access) return { ok: false, error: { status: 409, ...access } }
          return { ok: false, error: { status: 502, code: "PICKUP_ADDRESS_FAILED", message: "Alamat jemput gerai belum bisa didaftarkan ke Mengantar. Coba lagi." } }
        }
        continue
      }
      if (type === "dropOff") return { ok: true, value: { type, addressId, outletId: o.id } }
      const slot = choosePickupSlot({ courier: q.courier_code, windows, reserved: reservedSlots(sql, addressId), preferredHour: pickupHour(sql), now })
      if (!slot) return { ok: false, error: { status: 409, code: "NO_PICKUP_SLOT", message: SPX_NO_SLOT_AT_ISSUE_MESSAGE } }
      if (slot.timeId) return { ok: true, value: { type, addressId, timeId: slot.timeId, volume: pickupVolume(q.billable_weight_gram), outletId: o.id } }
      try {
        await this.shared(`${addressId} ${slot.date} ${slot.time}`, async () => {
          const timeId = await client.reserveTime(addressId, slot.date, slot.time)
          sql.exec("INSERT OR REPLACE INTO pickup_time_slots (address_id, slot_date, slot_time, time_id, starts_at, created_at) VALUES (?, ?, ?, ?, ?, ?)", addressId, slot.date, slot.time, timeId, slot.startsAtMs, Date.now())
          sql.exec("DELETE FROM pickup_time_slots WHERE starts_at < ?", now - 86_400_000)
        })
      } catch (err) {
        const access = accessRefusal(err)
        if (access) return { ok: false, error: { status: 409, ...access } }
        // `404 address not found`: the saved pickup address was deleted at Mengantar. It is forgotten only while it is
        // still the saved one: another parcel may have registered the new one, with its slot, already.
        if ((err as { status?: number | null }).status !== 404 || retried) return { ok: false, error: { status: 502, code: "PICKUP_TIME_FAILED", message: "Jadwal jemput belum bisa dipesan ke Mengantar. Coba lagi." } }
        retried = true
        sql.exec("UPDATE tenant_outlets SET mengantar_address_id = NULL WHERE id = ? AND mengantar_address_id = ?", o.id, addressId)
      }
    }
  }

  /** The contact Mengantar has (or should have) on the registered pickup address; null while none is registered. */
  private registeredContact() {
    return this.ctx.storage.sql
      .exec<{ address_id: string; area_id: string; name: string; pic: string; phone: string | null; street: string | null }>(
        "SELECT mengantar_address_id AS address_id, mengantar_area_id AS area_id, name, COALESCE(pic_name, name) AS pic, COALESCE(whatsapp, pic_phone) AS phone, street_address AS street FROM tenant_outlets WHERE is_default = 1 AND mengantar_address_id IS NOT NULL AND mengantar_area_id IS NOT NULL LIMIT 1",
      )
      .toArray()[0] ?? null
  }

  /**
   * A new gerai name or WhatsApp number follows to the registered pickup address (couriers call that number). The PUT
   * keeps the address id and whatever else is set on it; when it fails or may not be sent (restricted seller), the address
   * is registered again on the next issue.
   */
  private async syncPickupContact(tenantId: string, before: ReturnType<GeraiVaultDO["registeredContact"]>): Promise<void> {
    const o = this.registeredContact()
    if (!before || !o || !o.phone || !o.street || (o.name === before.name && o.pic === before.pic && o.phone === before.phone)) return
    try {
      // A restricted seller's key changes nothing at Mengantar until the reconnect.
      const key = this.restricted() ? null : await this.sellerKey(tenantId)
      if (!key) throw new Error("NO_KEY")
      await publicClient(this.env, key.key, tenantId).saveAddress({ _id: o.address_id, areaId: o.area_id, name: o.name, pic: o.pic, phone: o.phone, address: o.street })
    } catch {
      this.ctx.storage.sql.exec("UPDATE tenant_outlets SET mengantar_address_id = NULL WHERE mengantar_address_id = ?", o.address_id)
    }
  }

  /** Whether Mengantar returns this gerai's parcels to another address (read live); null = unknown. */
  async returnsElsewhere(tenantId: string): Promise<VaultResult<boolean | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const id = this.registeredContact()?.address_id
    const key = id ? await this.sellerKey(tenantId) : null
    if (!id || !key) return { ok: true, value: null }
    return { ok: true, value: await publicClient(this.env, key.key, tenantId).returnsElsewhere(id).catch(() => null) }
  }

  /** The live return setting as the desk last read it: one Mengantar call per 10 minutes, a failed one included. */
  private returnsRead: { at: number; id: string; value: Promise<boolean | null> } | null = null

  /** Meja Retur banner: may a return of JNE, SiCepat, SAP or SPX arrive somewhere else? An unknown answer is `false`. */
  async returnsNotice(tenantId: string, now: number = Date.now()): Promise<VaultResult<boolean>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const hint = returnsElsewhereHint(this.ctx.storage.sql, now)
    const id = this.registeredContact()?.address_id
    if (hint !== "ask" || !id) return { ok: true, value: hint === "yes" }
    if (!this.returnsRead || this.returnsRead.id !== id || now - this.returnsRead.at > 10 * 60_000) {
      this.returnsRead = { at: now, id, value: this.returnsElsewhere(tenantId).then((r) => (r.ok ? r.value : null)) }
    }
    return { ok: true, value: (await this.returnsRead.value) === true }
  }

  /**
   * `Kembalikan Retur ke Gerai` (owner): the default outlet's pickup address takes returns again (ADR-0005). The app
   * never sets another return address. An unknown outcome is read back; when that fails too, the audit row is still
   * written, so the desk keeps warning about parcels that may carry the old address.
   */
  async returnAddressOff(tenantId: string, actorId: string): Promise<{ ok: true; value: true } | { ok: false; refused?: VaultRefusal; error?: { status: number; code: string; message: string } }> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    // It only counts for orders created afterwards, which a restricted seller has none of.
    if (this.restricted()) return { ok: false, error: keyRefusal("KEY_REJECTED") }
    const id = this.registeredContact()?.address_id
    const key = id ? await this.sellerKey(tenantId) : null
    if (!id || !key) return { ok: false, error: { status: 409, code: "NO_PICKUP_ADDRESS", message: "Alamat jemput gerai belum terdaftar di Mengantar." } }
    const client = publicClient(this.env, key.key, tenantId)
    const log = (outcome: "off" | "unknown") => this.audit(tenantId, Date.now(), "user", actorId, RETURN_OFF_ACTION, { outcome })
    const failed = { ok: false as const, error: { status: 502, code: "RETURN_ADDRESS_FAILED", message: "Belum bisa diubah. Coba lagi." } }
    try {
      await client.disableReturnAddress(id)
    } catch (err) {
      const access = accessRefusal(err)
      if (access) return { ok: false, error: { status: 409, ...access } }
      if (!(err instanceof MengantarError) || !err.ambiguous) return failed
      const elsewhere = await client.returnsElsewhere(id).catch(() => null)
      if (elsewhere === null) log("unknown")
      if (elsewhere !== false) return failed
    }
    log("off")
    return { ok: true, value: true }
  }

  /**
   * Super Admin Detail Gerai › `Kesiapan kirim`: why this gerai's orders may be refused, as states only (no address, no
   * phone, no coordinates, no upstream call). `pickup` needs what `pickupFor` needs to register the address: area,
   * street and phone.
   */
  async shippingReadiness(tenantId: string): Promise<VaultResult<ShippingReadiness>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const o = sql
      .exec<{ pickup: number; pinpoint: number }>(
        `SELECT mengantar_area_id IS NOT NULL AND COALESCE(street_address, '') != '' AND COALESCE(whatsapp, pic_phone, '') != '' AS pickup,
                latitude IS NOT NULL AND longitude IS NOT NULL AS pinpoint
         FROM tenant_outlets WHERE is_default = 1 LIMIT 1`,
      )
      .toArray()[0]
    const ds = sql.exec<{ on: number; state: string | null }>("SELECT mengantar_dropshipper_sync AS \"on\", mengantar_dropshipper_state AS state FROM tenant_settings LIMIT 1").toArray()[0]
    // Mengantar's newest answer about the receiver score; `limited` = the daily limit of a feature that is on.
    const score = sql.exec<{ state: string }>("SELECT state FROM receiver_score_cache ORDER BY fetched_at DESC LIMIT 1").toArray()[0]?.state
    return {
      ok: true,
      value: {
        pickup: o?.pickup === 1,
        pinpoint: o?.pinpoint === 1,
        dropshipper: ds?.on !== 1 ? "off" : ds.state === "disabled" ? "refused" : "on",
        score: score === undefined ? "unknown" : score === "forbidden" ? "off" : "on",
      },
    }
  }

  /** Saved Mengantar dropshipper for a sender brand (cached on the contact by exact name|phone), or null. */
  private async dropshipperFor(tenantId: string, apiKey: string, senderId: string, name: string, phone: string): Promise<{ id: string; name: string; phone: string } | null> {
    const sql = this.ctx.storage.sql
    const n = name.slice(0, 30).trim()
    const k = `${n}|${phone}`
    const hit = sql.exec<{ mengantar_dropshipper_id: string | null; mengantar_dropshipper_key: string | null }>("SELECT mengantar_dropshipper_id, mengantar_dropshipper_key FROM sender_contacts WHERE id = ?", senderId).toArray()[0]
    if (hit?.mengantar_dropshipper_id && hit.mengantar_dropshipper_key === k) return { id: hit.mengantar_dropshipper_id, name: n, phone }
    try {
      const d = await publicClient(this.env, apiKey, tenantId).saveDropshipper(n, phone)
      this.ctx.storage.transactionSync(() => {
        sql.exec("UPDATE sender_contacts SET mengantar_dropshipper_id = ?, mengantar_dropshipper_key = ? WHERE id = ?", d.id, k, senderId)
        sql.exec("UPDATE tenant_settings SET mengantar_dropshipper_state = 'ok'")
      })
      return { id: d.id, name: d.name, phone: d.phone }
    } catch (err) {
      // Only the documented "feature is off"; a rejected key or a blocked IP says nothing about the feature.
      const e = err as { status?: number | null; message?: string }
      if (e.status === 403 && /dropshipper feature is not enabled/i.test(e.message ?? "")) sql.exec("UPDATE tenant_settings SET mengantar_dropshipper_state = 'disabled'")
      return null
    }
  }

  // ---- Shift drawer and sender COD payout (TASK-307) ------------------------------------------------------------

  async shiftOp(
    tenantId: string,
    actor: { userId: string; role: "gerai_admin" | "cashier" },
    op: { op: "current" } | { op: "open"; floatIdr: unknown } | { op: "close"; countedCashIdr: unknown; reasonCode?: unknown; note?: unknown } | { op: "list"; limit?: number },
  ): Promise<{ ok: true; value: ShiftView } | { ok: false; refused?: VaultRefusal; error?: ShiftError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    return this.ctx.storage.transactionSync((): { ok: true; value: ShiftView } | { ok: false; error: ShiftError } => {
      if (op.op === "current") {
        const sh = openShiftOf(sql, actor.userId)
        return { ok: true, value: { shift: sh, totals: sh ? shiftTotals(sql, sh) : null, shifts: [] } }
      }
      if (op.op === "open") {
        const r = openShift(sql, tenantId, actor.userId, op.floatIdr, now)
        if (r.ok) this.audit(tenantId, now, "user", actor.userId, "shift.open", { shiftId: r.value.id, float: r.value.opening_float_idr })
        return r.ok ? { ok: true, value: { shift: r.value, totals: shiftTotals(sql, r.value), shifts: [] } } : r
      }
      if (op.op === "close") {
        const r0 = closeShift(sql, actor.userId, op, now)
        const r: { ok: true; value: ShiftView & { variance_idr: number | null; id: string; variance_reason_code: string | null; variance_note: string | null } } | { ok: false; error: ShiftError } = r0.ok
          ? { ok: true, value: { shift: r0.value, totals: r0.value.totals, shifts: [], variance_idr: r0.value.variance_idr, id: r0.value.id, variance_reason_code: r0.value.variance_reason_code, variance_note: r0.value.variance_note } }
          : r0
        if (r.ok) this.audit(tenantId, now, "user", actor.userId, "shift.close", { shiftId: r.value.id, variance: r.value.variance_idr, reason: r.value.variance_reason_code })
        // PR-22: the customer displays paired inside this shift end with it (spec 03 §5.1).
        if (r.ok) revokeForShift(sql, r.value.id, now)
        // A non-zero variance is surfaced to the owner (Dashboard alert card + notification).
        if (r.ok && r.value.variance_idr !== 0) {
          sql.exec(
            "INSERT INTO notifications (id, tenant_id, kind, audience, title, body, link, created_at) VALUES (?, ?, 'system', 'owner', ?, ?, '/kasir/shift', ?)",
            crypto.randomUUID(),
            tenantId,
            `Selisih kas shift Rp ${Math.abs(r.value.variance_idr ?? 0).toLocaleString("id-ID")} (${(r.value.variance_idr ?? 0) > 0 ? "lebih" : "kurang"})`,
            `${r.value.variance_reason_code}: ${r.value.variance_note}`.slice(0, 300),
            now,
          )
        }
        return r
      }
      // Owner sees every shift; a Kasir only their own.
      const rows = sql
        .exec<ShiftRow>(`SELECT * FROM cashier_shifts ${actor.role === "gerai_admin" ? "" : "WHERE cashier_user_id = ?"} ORDER BY opened_at DESC LIMIT ?`, ...(actor.role === "gerai_admin" ? [] : [actor.userId]), Math.min(100, op.limit ?? 30))
        .toArray()
      return { ok: true, value: { shift: null, totals: null, shifts: rows.map((r) => ({ ...r, totals: shiftTotals(sql, r) })) } }
    })
  }

  async payoutOp(
    tenantId: string,
    actor: { userId: string; role: "gerai_admin" | "cashier" },
    op: { op: "payout"; slug: string; amountIdr: unknown; method: unknown; override?: unknown; idempotencyKey: string } | { op: "void"; slug: string; receiptId: string; reason: unknown; idempotencyKey: string },
  ): Promise<{ ok: true; value: { receipt: PayoutView; replayed: boolean; remaining?: number } } | { ok: false; refused?: VaultRefusal; error?: ShiftError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    const cashierMayPay = sql.exec<{ cashier_may_pay_sender_cod: number }>("SELECT cashier_may_pay_sender_cod FROM tenant_settings LIMIT 1").toArray()[0]?.cashier_may_pay_sender_cod === 1
    return this.ctx.storage.transactionSync(() => {
      const shiftId = openShiftOf(sql, actor.userId)?.id ?? null
      if (op.op === "payout") {
        const r = senderPayout(sql, tenantId, { slug: op.slug, amountIdr: op.amountIdr, method: op.method, idempotencyKey: op.idempotencyKey, actorId: actor.userId, role: actor.role, cashierMayPay, shiftId, override: op.override }, now)
        if (r.ok && !r.replayed) this.audit(tenantId, now, "user", actor.userId, "cod.sender_payout", { slug: op.slug, amount: r.value.amount_idr, method: r.value.method, override: typeof op.override === "string" ? op.override : null })
        return r.ok ? { ok: true as const, value: { receipt: r.value, replayed: r.replayed, remaining: r.remaining } } : r
      }
      const r = voidSenderPayout(sql, tenantId, { slug: op.slug, receiptId: op.receiptId, reason: op.reason, idempotencyKey: op.idempotencyKey, actorId: actor.userId, role: actor.role, shiftId }, now)
      if (r.ok && !r.replayed) this.audit(tenantId, now, "user", actor.userId, "cod.sender_payout_void", { slug: op.slug, receiptId: op.receiptId })
      return r.ok ? { ok: true as const, value: { receipt: r.value, replayed: r.replayed } } : r
    })
  }

  // ---- Finance sync, dual book (TASK-401, spec 09) ----------------------------------------------------------------

  private financeRunning: Promise<unknown> | null = null

  /**
   * One bounded `/invoices` sync (spec 09 §4): newest first, size 50, at most 5 pages, stop at the first page whose
   * rows are all already final in the mirror. Serialized per tenant; a run already in flight is joined.
   * `pending_rescan` reads the invoices changed since its last pass (`updatedSince`, daily). Manual runs: 1 per 30 s.
   */
  async financeSync(tenantId: string, trigger: "cron" | "mutation" | "manual" | "pending_rescan", now: number = Date.now()): Promise<{ ok: true; value: FinanceRun } | { ok: false; refused?: VaultRefusal; error?: { status: number; code: string; message: string } }> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const st = sql.exec<{ last_manual_at: number | null }>("SELECT last_manual_at FROM finance_sync_state WHERE id = 1").one()
    if (trigger === "manual" && st.last_manual_at !== null && now - st.last_manual_at < 30_000) {
      return { ok: false, error: { status: 429, code: "SYNC_RATE_LIMITED", message: "Sinkronisasi baru saja dijalankan. Coba lagi dalam 30 detik." } }
    }
    if (trigger === "manual") sql.exec("UPDATE finance_sync_state SET last_manual_at = ? WHERE id = 1", now)
    // The run of a restricted seller (`NO_KEY` with `keyRejected`) only reads held orders back: whoever asked is told so.
    const answer = (value: FinanceRun) =>
      trigger === "manual" && value.keyRejected && value.error === "NO_KEY"
        ? { ok: false as const, error: { status: 409, code: "KEY_REJECTED", message: "Saldo dan mutasi belum bisa disinkronkan karena akun Mengantar gerai ini sedang dibatasi. Periksa Pengaturan › Mengantar." } }
        : { ok: true as const, value }
    if (this.financeRunning) {
      // A pending rescan is a different job: wait for the running sync, then run it (never piggyback and drop it).
      const other = (await this.financeRunning) as FinanceRun
      if (trigger !== "pending_rescan" || this.financeRunning !== null) return answer(other)
    }
    const run = this.financeRun(tenantId, trigger, now)
    this.financeRunning = run
    try {
      return answer(await run)
    } finally {
      this.financeRunning = null
    }
  }

  private async financeRun(tenantId: string, trigger: string, now: number): Promise<FinanceRun> {
    const sql = this.ctx.storage.sql
    const key = await this.sellerKey(tenantId)
    const result: FinanceRun = { trigger, pages: 0, rows: 0, newRows: 0, linked: 0, unlinked: 0, balance: null, gaps: 0, capped: false, error: null }
    if (!key || this.restricted()) {
      result.error = "NO_KEY"
      // Restricted: only what is already paid or held is read back. Asked for although restricted, the D1 copy may be
      // behind, and `healRejectedKey` levels it without a call.
      if (this.restricted()) {
        result.keyRejected = true
        result.recovery = await this.recoverUnpaid(tenantId, Date.now())
        // The cron leaves a restricted gerai out: a payment whose AWB is still to come is asked about from here.
        if (sql.exec("SELECT 1 FROM dispatch_journal WHERE op = 'pay_unpaid' AND state IN ('in_flight','unknown') LIMIT 1").toArray().length) setTimer(sql, "finance_sync", Date.now() + 15 * 60_000, "earliest")
        await this.armOutbox()
      }
      return result
    }
    sql.exec("UPDATE finance_sync_state SET running_since = ?, last_run_at = ?, last_trigger = ? WHERE id = 1", now, now, trigger)
    const client = publicClient(this.env, key.key, tenantId)
    let topBalance: number | null = null
    this.followClaimTickets(tenantId, now) // a refund closes only a claim that is filed
    try {
      if (trigger === "pending_rescan") {
        // Changed rows only (`updatedSince`, v2.1.0; spec 09 §4): every invoice that changed since the last pass,
        // oldest change first, also one created long ago (a top-up that cleared later). The mark is the last
        // `updatedAt` read minus 5 minutes (Mengantar: a change can become visible just after a later one); rows
        // come back again, and `applyInvoice` sets amounts, never adds. An unfinished pass keeps its mark and cursor.
        // `rescan_range` holds `{ updatedSince }`; any other shape (the old date range) starts a fresh pass.
        const saved = sql.exec<{ c: string | null; r: string | null }>("SELECT rescan_cursor AS c, rescan_range AS r FROM finance_sync_state WHERE id = 1").one()
        let mark: string | null = null
        let seen: number | null = null
        try {
          const v = saved.r ? (JSON.parse(saved.r) as { updatedSince?: unknown; seen?: unknown }) : null
          if (typeof v?.updatedSince === "string" && Number.isFinite(Date.parse(v.updatedSince))) mark = v.updatedSince
          if (typeof v?.seen === "string" && Number.isFinite(Date.parse(v.seen))) seen = Date.parse(v.seen)
        } catch {
          mark = null
        }
        let cursor: string | null = mark ? saved.c : null
        if (!mark) {
          // First pass: from the oldest row not yet final (its changes cannot predate its creation), else from now.
          const lo = sql.exec<{ lo: number | null }>("SELECT MIN(provider_created_at) AS lo FROM mengantar_invoice_mirror WHERE status IS NULL OR status NOT IN ('statusCleared','statusExpired','statusFailed')").one().lo
          mark = new Date((lo ?? now) - 5 * 60_000).toISOString()
        }
        // `seen`: the newest change read so far in an unfinished pass (kept across runs, so a capped pass moves on).
        let last = cursor && seen !== null ? seen : Date.parse(mark)
        do {
          // Every change counts here (each paid batch too): 100 a page, up to 10 pages a run.
          const page = await client.invoices({ cursor, size: 100, updatedSince: mark })
          topBalance = roundIdr(page.balance) ?? topBalance
          result.pages++
          this.ctx.storage.transactionSync(() => {
            for (const item of page.data) {
              this.tallyInvoice(result, applyInvoice(sql, item as Record<string, unknown>, now))
              const t = Date.parse(String((item as { updatedAt?: unknown; createdAt?: unknown }).updatedAt ?? (item as { createdAt?: unknown }).createdAt ?? ""))
              if (Number.isFinite(t) && t > last) last = t
            }
          })
          cursor = page.nextCursor || null
        } while (cursor && result.pages < 10)
        result.capped = !!cursor
        const next = cursor ? { updatedSince: mark, seen: new Date(last).toISOString() } : { updatedSince: new Date(Math.max(Date.parse(mark), last - 5 * 60_000)).toISOString() }
        sql.exec("UPDATE finance_sync_state SET last_pending_rescan_at = ?, rescan_cursor = ?, rescan_range = ? WHERE id = 1", now, cursor, JSON.stringify(next))
      } else {
        // Newest first until a fully known final page; then, with the remaining page budget, continue an unfinished
        // backfill from the stored cursor (a capped history is completed over the next runs, never orphaned).
        // The place to continue is saved with each page: a page that fails later never orphans the older history.
        const readPage = async (cursor: string | null, resumeAt: (next: string | null, hasNew: boolean) => string | null) => {
          const page = await client.invoices({ cursor, size: 50 })
          topBalance = roundIdr(page.balance) ?? topBalance
          result.pages++
          let allKnownFinal = page.data.length > 0
          let hasNew = false
          this.ctx.storage.transactionSync(() => {
            for (const item of page.data) {
              const prior = sql.exec<{ status: string | null }>("SELECT status FROM mengantar_invoice_mirror WHERE invoice_id = ?", String((item as { _id?: string })._id ?? "")).toArray()[0]
              const o = applyInvoice(sql, item as Record<string, unknown>, now)
              this.tallyInvoice(result, o)
              if (!prior) hasNew = true
              if (!prior || !FINAL_STATUSES.has(prior.status ?? "")) allKnownFinal = false
            }
            sql.exec("UPDATE finance_sync_state SET backfill_cursor = ? WHERE id = 1", resumeAt(page.nextCursor || null, hasNew))
          })
          return { next: page.nextCursor || null, allKnownFinal }
        }
        let cursor: string | null = null
        const st = sql.exec<{ c: string | null; ok: number | null }>("SELECT backfill_cursor AS c, last_ok_at AS ok FROM finance_sync_state WHERE id = 1").one()
        let backfill = st.c
        // History complete before this run: a catch-up interrupted now may later stop at the first fully known page
        // instead of reading the whole history again. The key names the saved cursor this holds for.
        const kv = this.ctx.storage.kv
        const complete = st.c === null && st.ok !== null
        for (;;) {
          // Only a page with unseen rows moves the saved place up; it then also covers any older unfinished backfill.
          const r = await readPage(cursor, (next, hasNew) => {
            if (!hasNew || !next) return backfill
            if (complete) kv.put("finance_catch_up", next)
            return next
          })
          cursor = r.next
          if (!cursor || r.allKnownFinal) break
          if (result.pages >= 5) {
            backfill = cursor
            break
          }
        }
        while (backfill && result.pages < 5) {
          const catchUp = kv.get("finance_catch_up") === backfill
          const r = await readPage(backfill, (next) => {
            if (catchUp && next) kv.put("finance_catch_up", next)
            return next
          })
          backfill = catchUp && r.allKnownFinal ? null : r.next
        }
        if (!backfill) kv.delete("finance_catch_up")
        result.capped = !!backfill
        sql.exec("UPDATE finance_sync_state SET backfill_cursor = ? WHERE id = 1", backfill)
      }
      const settled = this.ctx.storage.transactionSync(() => {
        const b = settleBalance(sql, now)
        // Mengantar's own current balance first; a row's `balanceAmount` is the balance after that row and may be missing.
        // A balance read on demand while this run was paging is newer than the one this run started with.
        const readSince = (this.ctx.storage.kv.get<number>("balance_read_at") ?? 0) > now
        const finalBalance = readSince ? this.knownBalance().idr : (topBalance ?? b.balance)
        if (finalBalance !== null) sql.exec("UPDATE mengantar_connections SET synced_balance_idr = ?, last_invoice_synced_at = ?, last_sync_status = 'ok'", finalBalance, now)
        else sql.exec("UPDATE mengantar_connections SET last_invoice_synced_at = ?, last_sync_status = 'ok'", now)
        if (result.capped) sql.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, detail, created_at) VALUES (?, 'sync', 'balance_gap', '', 'Mutasi terlalu banyak untuk satu kali sinkronisasi; sisanya diperiksa pada sinkronisasi berikutnya.', ?) ON CONFLICT(invoice_id, kind, shipment_slug) DO UPDATE SET resolved_at = NULL", crypto.randomUUID(), now)
        else if (trigger !== "pending_rescan") sql.exec("UPDATE finance_discrepancies SET resolved_at = ? WHERE invoice_id = 'sync' AND resolved_at IS NULL", now)
        // A later run that links an earlier unmatched row (or a now-consistent balance) closes the old flag.
        sql.exec(
          `UPDATE finance_discrepancies SET resolved_at = ?1 WHERE resolved_at IS NULL AND kind = 'unmatched' AND invoice_id IN (SELECT invoice_id FROM mengantar_invoice_mirror WHERE link_state = 'linked')`,
          now,
        )
        sql.exec("UPDATE finance_sync_state SET running_since = NULL, last_ok_at = ?, last_pages = ?, last_error = NULL WHERE id = 1", now, result.pages)
        settleWaiting(sql, "claim_waiting") // a refund also pays a claim that was never marked as sent
        return { balance: finalBalance, gaps: b.gaps }
      })
      result.balance = settled.balance
      result.gaps = settled.gaps
    } catch (err) {
      result.error = err instanceof Error ? err.message.slice(0, 160) : "sync failed"
      // Any other 403 (IP_NOT_ALLOWED) has another cause and must not spend the tenant's 6 h heal slot.
      if (isKeyRejected(err)) result.keyRejected = true
      sql.exec("UPDATE finance_sync_state SET running_since = NULL, last_error = ? WHERE id = 1", result.error)
      // A refused cursor must not wedge the daily pass: the next one restarts from the same mark.
      if (trigger === "pending_rescan" && err instanceof MengantarError && err.status === 400) sql.exec("UPDATE finance_sync_state SET rescan_cursor = NULL WHERE id = 1")
      sql.exec("UPDATE mengantar_connections SET last_sync_status = 'error'")
    }
    if (!result.error) result.recovery = await this.recoverUnpaid(tenantId, Date.now())
    await this.armOutbox()
    return result
  }

  /**
   * Unpaid recovery (TASK-402, spec 09 §3): after a sync, settle `pay_unpaid` journal rows a crash left `in_flight` /
   * `unknown` by reading the order back (never re-calling), then — when the synced balance covers it — pay the oldest
   * held batches once each as the system actor. A batch the balance cannot cover is left for the next top-up.
   */
  async recoverUnpaid(tenantId: string, now: number = Date.now()): Promise<{ resolved: number; paid: number; skipped: number }> {
    const sql = this.ctx.storage.sql
    const out = { resolved: 0, paid: 0, skipped: 0 }
    const key = await this.keyForDispatch(tenantId, true)
    if (!key.ok) return out
    const client = publicClient(this.env, key.key, tenantId)
    // 1. Crash between call and record: the journal says in_flight/unknown; the order itself says whether it was paid.
    const stale = sql
      .exec<{ k: string }>("SELECT idempotency_key AS k FROM dispatch_journal WHERE op = 'pay_unpaid' AND state IN ('in_flight','unknown') AND updated_at < ?", now - 60_000)
      .toArray()
    const settlePay = async (j: { idempotency_key: string; slug: string; accepted: number | null }, s: ShipmentRow & { dispatch_state: string; mengantar_order_code: string | null; mengantar_batch_object_id: string | null }): Promise<void> => {
      // Read back every held INV of the batch (pay-unpaid pays them together); the journal resolves only when all do.
      const members = s.mengantar_batch_object_id
        ? sql.exec<{ slug: string; mengantar_order_code: string | null }>("SELECT slug, mengantar_order_code FROM shipments WHERE mengantar_batch_object_id = ? AND dispatch_state = 'provider_unpaid_hold'", s.mengantar_batch_object_id).toArray()
        : s.dispatch_state === "provider_unpaid_hold" ? [{ slug: j.slug, mengantar_order_code: s.mengantar_order_code }] : []
      const seen: Array<{ slug: string; item: OrderItem | null }> = []
      let readFailed = false
      for (const m of members) {
        if (!m.mengantar_order_code) {
          readFailed = true
          continue
        }
        try {
          seen.push({ slug: m.slug, item: await client.getOrder({ orderId: m.mengantar_order_code }) })
        } catch {
          readFailed = true
        }
      }
      let primary: OrderItem | null = null
      if (s.dispatch_state !== "provider_unpaid_hold") {
        try {
          primary = await client.getOrder({ orderId: s.mengantar_order_code! })
        } catch {
          return
        }
      }
      // A COD order gets its AWB without a payment: it proves nothing for the batch.
      const paid = seen.some((x) => x.item?.cnote_no && !codOf(sql, x.slug)) || (!!primary?.cnote_no && !codOf(sql, j.slug))
      const at = Date.now()
      const leftSlugs = new Set<string>()
      this.ctx.storage.transactionSync(() => {
        // An INV that left the hold (issued, or its cancel is unknown) proves the payment too, unless the run failed
        // midway. Read before a resi is recorded: that closes this attempt for a moment.
        const attempt = payAttempt(sql, s.mengantar_batch_object_id, j.accepted === 1 || paid || (primary?.isPaid === true && !codOf(sql, j.slug)))
        for (const x of seen) {
          if (!this.stillHeld(x.slug)) {
            leftSlugs.add(x.slug)
            continue
          }
          const cod = codOf(sql, x.slug)
          const o = x.item ? outcomeOf(x.item, s.mengantar_batch_object_id, x.item.batch ?? null, cod) : null
          if (o?.kind === "rejected") {
            this.recordRefused(x.slug, "", o, at)
            leftSlugs.add(x.slug)
          } else if (o?.kind === "ambiguous" && cod) {
            // A COD hold from before COD was known to need no balance: it is an unknown issue, not a payment.
            recordOutcome(sql, x.slug, "", o, 0, at)
            leftSlugs.add(x.slug)
          }
          if (!x.item?.cnote_no) continue
          recordOutcome(sql, x.slug, j.idempotency_key, { kind: "issued", item: x.item, batchId: s.mengantar_batch_object_id, batchCode: x.item.batch ?? null }, latestQuote(sql, x.slug)?.cod_fee_idr ?? 0, at)
          this.audit(tenantId, at, "system", null, "shipment.pay_unpaid_recovered", { slug: x.slug })
        }
        const reads: PayRead[] = members.filter((m) => !leftSlugs.has(m.slug) && !codOf(sql, m.slug)).map((m) => payRead(seen.find((x) => x.slug === m.slug)?.item ?? null))
        for (const w of waitingForResi(sql, s.mengantar_batch_object_id)) if (w.dispatch_state !== "provider_unpaid_hold") reads.push("cancelling")
        const verdict = payVerdict(attempt, reads)
        const closes = verdict === "settled" || verdict === "unpaid"
        sql.exec("UPDATE dispatch_journal SET state = ?, updated_at = ? WHERE idempotency_key = ?", closes ? (paid ? "done" : "failed") : "unknown", at, j.idempotency_key)
        // The other open attempts of the batch are read-backs of the same payment: this answer closes them too.
        if (closes && s.mengantar_batch_object_id)
          sql.exec(
            "UPDATE dispatch_journal SET state = 'failed', error = COALESCE(error, 'closed by the read-back of the batch'), updated_at = ? WHERE slug IN (SELECT slug FROM shipments WHERE mengantar_batch_object_id = ?) AND op = 'pay_unpaid' AND state IN ('in_flight','unknown')",
            at,
            s.mengantar_batch_object_id,
          )
        if (verdict === "accepted") acceptBatchPay(sql, s.mengantar_batch_object_id)
      })
      if (!readFailed) out.resolved++
    }
    for (const { k } of stale) {
      // Read now, not with the list: while an earlier batch was read, a payment may have settled this attempt or
      // Mengantar may have accepted it, and an accepted payment is never closed as unpaid.
      const j = sql.exec<Parameters<typeof settlePay>[0]>("SELECT idempotency_key, slug, json_extract(result_json, '$.accepted') AS accepted FROM dispatch_journal WHERE idempotency_key = ? AND state IN ('in_flight','unknown')", k).toArray()[0]
      const s = j ? (readShipment(sql, j.slug) as Parameters<typeof settlePay>[1] | null) : null
      if (!j || !s?.mengantar_order_code) continue
      const batch = s.mengantar_batch_object_id ?? s.slug
      // Being paid or cancelled right now: that call records the answer itself.
      if (this.takeTurn("read", batch)) continue
      await settlePay(j, s).finally(() => this.dispatching.delete(`read:${batch}`))
    }
    // 2. Read held INVs back whatever the balance: the batch may have been paid in Mengantar's own dashboard, a COD order
    // gets its AWB without a payment, and the courier may have refused it. At most 20 a run, least recently read first.
    const unresolvedBatch = `SELECT s2.mengantar_batch_object_id FROM dispatch_journal j JOIN shipments s2 ON s2.slug = j.slug
             WHERE j.op = 'pay_unpaid' AND j.state IN ('in_flight','unknown') AND s2.mengantar_batch_object_id IS NOT NULL`
    const heldRows = sql
      .exec<{ slug: string; code: string; batch: string | null }>(
        `SELECT slug, mengantar_order_code AS code, mengantar_batch_object_id AS batch FROM shipments
         WHERE dispatch_state = 'provider_unpaid_hold' AND mengantar_order_code IS NOT NULL
           AND (mengantar_batch_object_id IS NULL OR mengantar_batch_object_id NOT IN (${unresolvedBatch}))
         ORDER BY COALESCE(last_polled_at, 0), created_at LIMIT 20`,
      )
      .toArray()
    const confirmedUnpaid = new Set<string>()
    let adopted = 0
    const readHeld = async (h: { slug: string; code: string; batch: string | null }): Promise<void> => {
      const batch = h.batch ?? h.slug
      if (this.takeTurn("read", batch)) return
      let item: OrderItem | null
      try {
        item = await client.getOrder({ orderId: h.code })
      } catch {
        item = null
      } finally {
        this.dispatching.delete(`read:${batch}`)
      }
      const at = Date.now()
      this.ctx.storage.transactionSync(() => {
        sql.exec("UPDATE shipments SET last_polled_at = ? WHERE slug = ?", at, h.slug)
        // A cancel or a payment may have moved it while the read was awaited.
        if (!item || !this.stillHeld(h.slug)) return
        const cod = codOf(sql, h.slug)
        const o = outcomeOf(item, h.batch, item.batch ?? null, cod)
        if (o.kind === "issued") {
          recordOutcome(sql, h.slug, "", o, latestQuote(sql, h.slug)?.cod_fee_idr ?? 0, at)
          this.audit(tenantId, at, "system", null, "shipment.pay_unpaid_recovered", { slug: h.slug })
          adopted++
          this.fencePaidBatch(h.slug, h.batch, item, at)
        } else if (o.kind === "rejected") this.recordRefused(h.slug, "", o, at)
        else if (o.kind === "unpaid") confirmedUnpaid.add(h.slug)
        else if (cod) recordOutcome(sql, h.slug, "", o, 0, at)
        // Paid at Mengantar, AWB still pending: recorded as an accepted payment, so no click and no later run pays it.
        else this.fencePaidBatch(h.slug, h.batch, item, at)
      })
    }
    for (const h of heldRows) await readHeld(h)
    // 3. Pay held batches the synced balance can cover (oldest first, one call per batch), only when this run read every
    // held INV of the batch back as unpaid: what step 2's limit left out is read here, right before its payment. COD
    // orders are not charged at creation (docs "Unpaid orders"), so they never count here; the owner can still pay one.
    const balance = sql.exec<{ b: number | null }>("SELECT synced_balance_idr AS b FROM mengantar_connections LIMIT 1").toArray()[0]?.b ?? null
    const batches = balance === null ? [] : sql
      .exec<{ batch: string; slug: string; need: number }>(
        // Mengantar debits the provider net + insurance (N + I0, spec 02 §2), not the gerai cost M. A batch with any
        // unresolved pay-unpaid attempt is left to the read-back above (never paid twice).
        `SELECT s.mengantar_batch_object_id AS batch, MIN(s.slug) AS slug,
                SUM(COALESCE(q.provider_net_shipping_idr, s.gerai_shipping_cost_idr, 0) + COALESCE(s.insurance_fee_idr, 0)) AS need
         FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id
         WHERE s.dispatch_state = 'provider_unpaid_hold' AND s.mengantar_batch_object_id IS NOT NULL
           AND COALESCE(s.cod_fee_mode, 'none') = 'none'
           AND s.mengantar_batch_object_id NOT IN (${unresolvedBatch})
         GROUP BY s.mengantar_batch_object_id ORDER BY MIN(s.created_at)`,
      )
      .toArray()
    let left = balance ?? 0
    for (const b of batches) {
      if (b.need > left) {
        out.skipped++
        continue
      }
      const members = sql.exec<{ slug: string; code: string | null }>("SELECT slug, mengantar_order_code AS code FROM shipments WHERE mengantar_batch_object_id = ? AND dispatch_state = 'provider_unpaid_hold'", b.batch).toArray()
      for (const m of members) if (m.code && !confirmedUnpaid.has(m.slug)) await readHeld({ slug: m.slug, code: m.code, batch: b.batch })
      if (!members.every((m) => confirmedUnpaid.has(m.slug))) {
        out.skipped++
        continue
      }
      // No automatic payment for a restricted seller or a suspended gerai (TASK-770); an unreadable status waits for the next sync.
      if (this.restricted() || (await this.suspended(tenantId).catch(() => true))) break
      const r = await this.payUnpaid(tenantId, b.slug, "system", Date.now())
      if (r.ok) {
        out.paid++
        left -= b.need
      } else out.skipped++
    }
    if (adopted) await this.notifyRecovered(tenantId, adopted, "read", now)
    if (out.paid) await this.notifyRecovered(tenantId, out.paid, "paid", now)
    return out
  }

  private notifyRecovered(tenantId: string, n: number, how: "read" | "paid", now: number) {
    return this.addNotification(tenantId, { kind: "system", audience: "owner", title: `${n} kiriman yang menunggu saldo sudah terbit resinya`, link: "/kiriman?tab=pickup", dedupeKey: `recovered:${how}:${Math.floor(now / 60_000)}` }, now)
  }

  private tallyInvoice(r: FinanceRun, o: ReturnType<typeof applyInvoice>): void {
    if (!o) return
    r.rows++
    if (o.isNew) r.newRows++
    r.linked += o.linked
    r.unlinked += o.unlinked
  }

  /** Arms `finance_sync` 60 s after a balance-affecting mutation (debounced: an earlier timer is kept). */
  private scheduleFinanceSync(now: number): void {
    if (tableExists(this.ctx.storage, "finance_sync_state")) setTimer(this.ctx.storage.sql, "finance_sync", now + 60_000, "earliest")
  }

  /** Local mock only: the mock seller key, so dev fixtures can be tagged to this gerai. Never a real key. */
  async devMockSellerKey(tenantId: string): Promise<VaultResult<string | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (this.env.GX_ENV !== "local" || this.env.MENGANTAR_PUBLIC_ORIGIN !== "mock") return { ok: true, value: null }
    const k = await this.sellerKey(tenantId)
    return { ok: true, value: k && /^MOCK-|^KEY-/.test(k.key) ? k.key : null }
  }

  /** Local mock only: apply a provider status observation (stands in for a Mengantar webhook in dev and e2e). */
  async devProviderStatus(tenantId: string, slug: string, category: string): Promise<VaultResult<string | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (this.env.GX_ENV !== "local" || this.env.MENGANTAR_PUBLIC_ORIGIN !== "mock") return { ok: true, value: null }
    const mapped = mapMengantarCategory(category)
    if (!mapped) return { ok: true, value: null }
    const now = Date.now()
    const r = this.ctx.storage.transactionSync(() => recordProviderObservation(this.ctx.storage.sql, { slug, eventKey: `dev:${slug}:${category}:${now}`, source: "webhook", rawCategory: category, mapped, eventAt: now + 60_000, eventAtText: null }, now))
    await this.armOutbox()
    return { ok: true, value: r.status }
  }

  /**
   * Sandbox only (DEC-238): Mengantar `POST /order/simulation` for one issued INV of this gerai, then the answered
   * status is recorded like a poll observation (the webhook Mengantar also sends is idempotent on its own key).
   */
  async simulateProviderStatus(tenantId: string, slug: string, status: "ON DELIVERY" | "DELIVERED" | "RTS", actorId: string): Promise<{ ok: true; value: { status: string | null } } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (this.env.GX_ENV === "production") return { ok: false, error: { status: 404, code: "NOT_FOUND", message: "Alamat tidak ditemukan." } }
    const sql = this.ctx.storage.sql
    const s = sql.exec<{ courier_code: string | null; mengantar_order_code: string | null }>("SELECT courier_code, mengantar_order_code FROM shipments WHERE slug = ?", slug).toArray()[0]
    if (!s?.mengantar_order_code || !s.courier_code) return { ok: false, error: { status: 409, code: "NOT_ISSUED", message: "Kiriman belum terbit di Mengantar." } }
    const key = await this.sellerKey(tenantId)
    if (!key) return { ok: false, error: { status: 409, code: "NOT_CONNECTED", message: "Gerai belum terhubung ke Mengantar." } }
    try {
      await publicClient(this.env, key.key, tenantId).simulateStatus(s.courier_code as Courier, s.mengantar_order_code, status)
    } catch {
      return { ok: false, error: { status: 502, code: "SIMULATION_FAILED", message: "Simulasi status ditolak Mengantar (hanya tersedia di sandbox)." } }
    }
    const now = Date.now()
    const r = this.ctx.storage.transactionSync(() => {
      const out = recordProviderObservation(sql, { slug, eventKey: `sim:${slug}:${status}:${now}`, source: "poll", rawCategory: status, mapped: mapMengantarCategory(status), eventAt: now, eventAtText: null }, now)
      this.audit(tenantId, now, "user", actorId, "shipment.simulate_status", { slug, status })
      return out
    })
    await this.armOutbox()
    return { ok: true, value: { status: r.status } }
  }

  /** `/keuangan` read model (owner only): summary cards + the five tabs. */
  /** Owner closes a Selisih row after checking it at Mengantar (audited with the reason). */
  async resolveDiscrepancy(tenantId: string, id: string, actorId: string, reason: string, now: number = Date.now()): Promise<VaultResult<{ resolved: boolean }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    return this.ctx.storage.transactionSync(() => {
      const n = sql.exec("UPDATE finance_discrepancies SET resolved_at = ? WHERE id = ? AND resolved_at IS NULL", now, id).rowsWritten
      if (n) this.audit(tenantId, now, "user", actorId, "finance.discrepancy_resolve", { id, reason })
      return { ok: true as const, value: { resolved: n > 0 } }
    })
  }

  async financeView(tenantId: string, now: number = Date.now(), period?: Range): Promise<VaultResult<FinanceView>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: financeView(this.ctx.storage.sql, now, period) }
  }

  async financeRows(tenantId: string, kind: FinanceKind, period: Range, page: number, jenis: Jenis = "semua"): Promise<VaultResult<Paged<FinanceRow> & { orderLines?: number }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: financeRows(this.ctx.storage.sql, kind, period, page, jenis) }
  }

  /** The INVs behind `Utang COD ke pengirim`, as they are now. */
  async financePayable(tenantId: string, page: number): Promise<VaultResult<Paged<PayableRow>>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: payableRows(this.ctx.storage.sql, page) }
  }

  /** `Rincian` of one mutation; null when this gerai has no such mutation. */
  async financeMutation(tenantId: string, invoiceId: string, page: number): Promise<VaultResult<Paged<MutationDetail> | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: mutationDetail(this.ctx.storage.sql, invoiceId, page) }
  }

  async financeCsv(tenantId: string, kind: CsvKind, period: Range, jenis: Jenis = "semua"): Promise<VaultResult<{ csv: string; rows: number; truncated: boolean }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: financeCsv(this.ctx.storage.sql, kind, period, jenis) }
  }

  /** Raw actor ids; the API names them from this gerai's members in D1. */
  async memberActivity(tenantId: string, period: Range, page: number): Promise<VaultResult<ActivityFacts>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: activityFacts(this.ctx.storage.sql, period, page) }
  }

  /** Reprints and sender reveals; raw actor ids like `memberActivity`. */
  async accessLog(tenantId: string, period: Range, page: number): Promise<VaultResult<Paged<AccessSql>>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: accessFacts(this.ctx.storage.sql, period, page) }
  }

  // ---- Mini-site (TASK-501) --------------------------------------------------------------------------------------

  async minisiteProfile(tenantId: string): Promise<VaultResult<PublicProfile | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: publicProfile(this.ctx.storage.sql) }
  }

  /**
   * Mini-site page shell (DEC-247): public profile + outlet pin + logo presence, plus the two settings its texts depend
   * on (SITE-03, SITE-04). `maskingEnabled` is the platform switch from D1. Read only.
   */
  async minisiteShell(tenantId: string, maskingEnabled = false): Promise<VaultResult<PublicShell | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: publicShell(this.ctx.storage.sql, tenantId, maskingEnabled) }
  }

  /** R2 key of the outlet logo for the public `/logo` route (purpose `logo`, image types, this tenant only). Read only. */
  async minisiteLogo(tenantId: string): Promise<VaultResult<{ key: string; contentType: string } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: publicLogo(this.ctx.storage.sql, tenantId) }
  }

  /** Public QR pre-booking: allocates an INV slug (purpose `minisite_qr`) and stores the typed data for 48 h. */
  async createMinisiteDraft(tenantId: string, input: DraftInput, ipHash: string): Promise<{ ok: true; value: { slug: string; expires_at: number } } | { ok: false; refused?: VaultRefusal; errors?: Record<string, string> }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const parsed = parseDraft(input)
    if (!parsed.ok) return { ok: false, errors: parsed.errors }
    const now = Date.now()
    const d = this.ctx.storage.transactionSync(() => insertDraft(this.ctx.storage.sql, tenantId, allocateSlug(this.ctx.storage, "minisite_qr", now), parsed.value, ipHash, now))
    return { ok: true, value: { slug: d.slug, expires_at: d.expires_at } }
  }

  async minisiteTrack(tenantId: string, code: string): Promise<VaultResult<PublicTrack | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: publicTrack(this.ctx.storage.sql, code) }
  }

  async minisiteUnlock(tenantId: string, slug: string, digits: string): Promise<VaultResult<ReturnType<typeof unlockTrack>>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: this.ctx.storage.transactionSync(() => unlockTrack(this.ctx.storage.sql, slug, digits, Date.now())) }
  }

  /**
   * Counter claim (`Pindai QR`): the QR's INV opens at the counter; contacts are created (or reused by phone) and the
   * draft is marked claimed. The counter then quotes and freezes under the SAME slug, so QR, receipt and tracking
   * share one code. Expired or already-claimed drafts are refused in Indonesian.
   */
  async claimMinisiteDraft(tenantId: string, slug: string, actorId: string): Promise<{ ok: true; value: { draft: DraftRow; senderId: string; recipientId: string } } | { ok: false; refused?: VaultRefusal; error?: { status: number; code: string; message: string } }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    return this.ctx.storage.transactionSync(() => {
      const d = readDraft(sql, slug)
      if (!d) return { ok: false as const, error: { status: 404, code: "DRAFT_NOT_FOUND", message: "Kode QR tidak ditemukan di gerai ini." } }
      if (d.expires_at < now && !d.claimed_at) return { ok: false as const, error: { status: 410, code: "DRAFT_EXPIRED", message: "Kode QR sudah lewat 48 jam. Minta pelanggan mengisi ulang." } }
      // A QR whose INV is already paid or past draft opens that INV instead of re-quoting it.
      const used = sql.exec<{ dispatch_state: string; counter_payment_status: string }>("SELECT dispatch_state, counter_payment_status FROM shipments WHERE slug = ?", slug).toArray()[0]
      if (used && (used.dispatch_state !== "draft" || used.counter_payment_status === "paid")) return { ok: false as const, error: { status: 409, code: "DRAFT_ALREADY_USED", message: "Kode QR ini sudah diproses. Buka kiriman untuk melanjutkan." } }
      // Match contacts on the typed details, not the phone alone: a different store name, street or recipient name
      // becomes a new contact (the counter must never ship to an old address).
      const existingSender = sql.exec<{ id: string }>("SELECT id FROM sender_contacts WHERE true_phone = ? AND COALESCE(LOWER(display_brand_name), '') = COALESCE(LOWER(?), '') AND is_archived = 0 LIMIT 1", d.sender_phone, d.sender_store ?? null).toArray()[0]
      let senderId = existingSender?.id ?? null
      if (!senderId) {
        const r = createSender(sql, tenantId, { senderKind: d.sender_store ? "reseller_dropship" : "walk_in", name: d.sender_name, phone: d.sender_phone, brandName: d.sender_store ?? undefined }, now)
        if (!r.ok) return { ok: false as const, error: { status: 422, code: "INVALID_SENDER", message: r.errors[0]!.message } }
        senderId = r.value.id
      }
      const existingRecipient = sql.exec<{ id: string }>("SELECT id FROM recipient_contacts WHERE phone = ? AND mengantar_area_id = ? AND LOWER(street_address) = LOWER(?) AND LOWER(name) = LOWER(?) AND is_archived = 0 LIMIT 1", d.recipient_phone, d.recipient_area_id, d.recipient_street, d.recipient_name).toArray()[0]
      let recipientId = existingRecipient?.id ?? null
      if (!recipientId) {
        const r = createRecipient(sql, tenantId, { name: d.recipient_name, phone: d.recipient_phone, street: d.recipient_street, areaId: d.recipient_area_id, areaLabel: d.recipient_area_label }, now)
        if (!r.ok) return { ok: false as const, error: { status: 422, code: "INVALID_RECIPIENT", message: r.errors[0]!.message } }
        recipientId = r.value.id
      }
      if (!d.claimed_at) {
        sql.exec("UPDATE minisite_drafts SET claimed_at = ?, claimed_by = ? WHERE slug = ?", now, actorId, slug)
        // The INV row may not exist yet (it is created from the frozen quote); mark it when it does.
        sql.exec("UPDATE shipments SET entry_channel = 'minisite_qr' WHERE slug = ?", slug)
        this.audit(tenantId, now, "user", actorId, "minisite.claim", { slug })
      }
      return { ok: true as const, value: { draft: readDraft(sql, slug)!, senderId, recipientId } }
    })
  }

  // ---- Kendala & Klaim (TASK-405) --------------------------------------------------------------------------------

  async exceptionsOp(
    tenantId: string,
    actor: { userId: string; role: "gerai_admin" | "cashier" },
    op:
      | { op: "list"; bucket: Bucket; age?: StuckAge; filing?: boolean }
      | { op: "claim"; slug: string; kind: unknown; note: unknown; evidenceIds: string[] }
      | { op: "move"; id: string; to: unknown }
      | { op: "close"; slug: string; kind: unknown }
      | { op: "conflict"; slug: string; note: unknown; resolve: boolean },
  ): Promise<{ ok: true; value: ExceptionsValue } | { ok: false; refused?: VaultRefusal; error?: ExceptionError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const now = Date.now()
    const out = this.exceptionsTx(tenantId, actor, op, now)
    // `expireClaims` may have set or moved `claim_expiry`: install the alarm so an idle object still wakes for it.
    await this.armAlarm()
    return out
  }

  /** Claims follow their `damaged` ticket (spec 04 §3.2): every move is audited, and the bell stops asking for filed work. */
  private followClaimTickets(tenantId: string, now: number): void {
    const sql = this.ctx.storage.sql
    this.ctx.storage.transactionSync(() => {
      for (const m of syncClaimsFromTickets(sql, now)) this.audit(tenantId, now, "system", null, "claim.move", m)
      settleWaiting(sql, "claim_waiting")
    })
  }

  private exceptionsTx(
    tenantId: string,
    actor: { userId: string; role: "gerai_admin" | "cashier" },
    op: Parameters<GeraiVaultDO["exceptionsOp"]>[2],
    now: number,
  ): { ok: true; value: ExceptionsValue } | { ok: false; error: ExceptionError } {
    const sql = this.ctx.storage.sql
    return this.ctx.storage.transactionSync((): { ok: true; value: ExceptionsValue } | { ok: false; error: ExceptionError } => {
      if (op.op === "list") {
        // Draft claims expire on read too (not only when the status poll happens to run).
        this.followClaimTickets(tenantId, now)
        expireClaims(sql, now)
        return { ok: true, value: { kind: "list", counts: bucketCounts(sql, now), rows: listBucket(sql, op.bucket, now, op.age, op.filing) } }
      }
      if (op.op === "claim") {
        // Only claim evidence (never a logo or a signature) can be attached, plus the Meja Retur photo. (The
        // app stores no scale photo: a weight appeal goes through Mengantar Live Chat, spec 04 §3.3.)
        const keys = op.evidenceIds.filter((x) => /^[0-9a-f-]{36}$/.test(x)).map((x) => sql.exec<{ r2_key: string }>("SELECT r2_key FROM media_objects WHERE id = ? AND purpose IN ('claim','evidence','return_photo')", x).toArray()[0]?.r2_key).filter((k): k is string => !!k)
        const intakePhoto = sql.exec<{ photo_r2_key: string | null }>("SELECT photo_r2_key FROM return_intakes WHERE slug = ?", op.slug).toArray()[0]?.photo_r2_key
        const r = openClaim(sql, tenantId, { slug: op.slug, kind: op.kind, note: op.note, evidence: [...(intakePhoto ? [intakePhoto] : []), ...keys], actorId: actor.userId, refunded: claimRefund(sql, op.slug) !== null }, now)
        if (!r.ok) return r
        payClaimFromMirror(sql, op.slug, now)
        this.followClaimTickets(tenantId, now) // the ticket may be older than the draft
        expireClaims(sql, now) // arms `claim_expiry` for the new draft's deadline
        this.audit(tenantId, now, "user", actor.userId, "claim.open", { slug: op.slug, kind: op.kind })
        return { ok: true, value: { kind: "claim", id: r.value.id, deadline_at: r.value.deadline_at } }
      }
      if (op.op === "move") {
        if (actor.role !== "gerai_admin" && op.to !== "submitted") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik yang mencatat hasil klaim." } }
        const r = moveClaim(sql, op.id, op.to, now)
        if (!r.ok) return r
        this.audit(tenantId, now, "user", actor.userId, "claim.move", { id: op.id, to: op.to })
        settleWaiting(sql, "claim_waiting")
        return { ok: true, value: { kind: "moved" } }
      }
      if (op.op === "close") {
        if (actor.role !== "gerai_admin") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik yang menutup klaim." } }
        this.followClaimTickets(tenantId, now)
        expireClaims(sql, now)
        const r = closeClaim(sql, tenantId, { slug: op.slug, kind: op.kind, actorId: actor.userId }, now)
        if (!r.ok) return r
        payClaimFromMirror(sql, op.slug, now) // what Mengantar already refunded was not given up
        this.audit(tenantId, now, "user", actor.userId, "claim.close", { slug: op.slug, kind: r.value.kind })
        settleWaiting(sql, "claim_waiting")
        return { ok: true, value: { kind: "moved" } }
      }
      if (actor.role !== "gerai_admin") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik yang menangani status bertentangan." } }
      const r = noteConflict(sql, op.slug, op.note, op.resolve, now)
      if (!r.ok) return r
      this.audit(tenantId, now, "user", actor.userId, "conflict.note", { slug: op.slug, resolve: op.resolve })
      return { ok: true, value: { kind: "moved" } }
    })
  }

  /** Claim packet for a Mengantar claim ticket (spec 04 §3.2): INV facts, counter weight, frozen quote, evidence links. */
  async claimPacket(tenantId: string, id: string): Promise<VaultResult<ClaimPacket | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    this.ctx.storage.transactionSync(() => expireClaims(sql, Date.now())) // the text names a deadline that a later courier event can move
    const c = sql.exec<{ shipment_slug: string; kind: string; status: string; deadline_at: number | null; note: string | null; evidence_json: string }>("SELECT shipment_slug, kind, status, deadline_at, note, evidence_json FROM shipment_claims WHERE id = ?", id).toArray()[0]
    if (!c) return { ok: true, value: null }
    const s = sql.exec<Pick<ClaimPacket, "awb_number" | "courier_code" | "mengantar_order_code" | "actual_weight_gram" | "billable_weight_gram" | "content_declaration_text" | "cod_goods_amount_idr" | "issued_at" | "cod_fee_mode" | "cod_collection_total_idr">>(
      `SELECT s.awb_number, s.courier_code, s.mengantar_order_code, s.actual_weight_gram, ${BILLED_GRAM_SQL} AS billable_weight_gram, s.content_declaration_text, s.cod_goods_amount_idr, s.issued_at, s.cod_fee_mode, s.cod_collection_total_idr FROM shipments s WHERE s.slug = ?`,
      c.shipment_slug,
    ).one()
    return { ok: true, value: { slug: c.shipment_slug, kind: c.kind, status: c.status, deadline_at: c.deadline_at, note: c.note, evidenceKeys: JSON.parse(c.evidence_json) as string[], ...s, declared_value_idr: latestQuote(sql, c.shipment_slug)?.declared_value_idr ?? null } }
  }

  // ---- Meja Retur (TASK-404) -------------------------------------------------------------------------------------

  // ---- Tiket: Mengantar tickets & claims (TASK-745, DEC-275, spec 04 §4) ---------------------------------------------

  private ticketWalking: Promise<void> | null = null
  /** Tickets with a reply on its way: a second reply waits (a reply is not idempotent upstream). */
  private ticketReplying = new Set<string>()

  /** Workspace badge: one SQL read, never an upstream call. */
  async ticketBadge(tenantId: string): Promise<VaultResult<number>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: ticketBadge(this.ctx.storage.sql) }
  }

  /** Super Admin Detail Gerai: mirror counts and sync state only (no messages, no amounts, no upstream call). */
  async ticketCounts(tenantId: string): Promise<VaultResult<{ perlu_dibalas: number; diproses: number; selesai: number } & ReturnType<typeof ticketHealth>>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const c = ticketCounts(sql)
    return { ok: true, value: { perlu_dibalas: c.perlu_dibalas, diproses: c.diproses, selesai: c.selesai, ...ticketHealth(sql, Boolean(readConnection(sql)?.encrypted_api_key)) } }
  }

  /**
   * One incremental walk when the 5-minute gate allows it (shared by list reads, `Perbarui` and the timer). Returns
   * false when the gate held it back. Upstream failure only changes `state`; the mirror stays.
   */
  private async ticketSync(tenantId: string, now: number): Promise<boolean> {
    if (this.ticketWalking) {
      await this.ticketWalking
      return true
    }
    const sql = this.ctx.storage.sql
    if (syncRetryAt(readSync(sql), now) !== null) return false
    // No key yet: nothing to call, so the 5-minute gate stays open for the moment the key is saved.
    if (!readConnection(sql)?.encrypted_api_key) {
      sql.exec("UPDATE ticket_sync SET state = 'key_missing' WHERE id = 1")
      return false
    }
    // Claimed before the first await: a concurrent request sees the gate closed.
    sql.exec("UPDATE ticket_sync SET last_sync_at = ? WHERE id = 1", now)
    this.ticketWalking = (async () => {
      const key = await this.sellerKey(tenantId)
      if (!key) {
        sql.exec("UPDATE ticket_sync SET state = ? WHERE id = 1", readConnection(sql)?.encrypted_api_key ? "failed" : "key_missing")
        return
      }
      const r = await walkTickets(sql, publicClient(this.env, key.key, tenantId), now)
      if (r.error) {
        const e = r.error as { status?: number | null; code?: string | null; message?: string }
        sql.exec("UPDATE ticket_sync SET state = ? WHERE id = 1", e.status === 403 ? "forbidden" : "failed")
        // Provider text is logged redacted only (never the keyed URL, never shown to the operator).
        console.warn("TIKET_SYNC_FAILED", JSON.stringify({ status: e.status ?? 0, code: e.code ?? null, message: redactString(String(e.message ?? "")).slice(0, 200), pages: r.pages }))
      } else sql.exec("UPDATE ticket_sync SET state = 'ok', last_ok_at = ? WHERE id = 1", now)
      for (const row of r.replied) await this.notifyTicketReplied(tenantId, row, now)
      for (const row of r.decided) await this.notifyClaimDecided(tenantId, row, now)
      this.followClaimTickets(tenantId, now)
      armTicketTimer(sql, now)
      await this.armAlarm()
    })().finally(() => {
      this.ticketWalking = null
    })
    await this.ticketWalking
    return true
  }

  /**
   * Local mock only (e2e): Mengantar answers one of this gerai's mock tickets, then the 5-minute gate is reset and one
   * walk runs at once, so the mirror (and the badge) show `Replied` immediately. Never with a live or sandbox origin.
   */
  async devTicketAnswer(tenantId: string, ticketId: string, from: "MENGANTAR" | "EXPEDITION", message: string): Promise<{ ok: true; value: TicketRow | null } | { ok: false; refused?: VaultRefusal; error?: TicketsError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (this.env.GX_ENV === "production" || this.env.MENGANTAR_PUBLIC_ORIGIN !== "mock") return { ok: true, value: null }
    const key = await this.sellerKey(tenantId)
    const t = mockTickets.get(ticketId)
    if (!key || !t || t.owner !== key.key) return { ok: false, error: { status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." } }
    mockTicketAnswer(ticketId, from, message)
    const sql = this.ctx.storage.sql
    sql.exec("UPDATE ticket_sync SET last_sync_at = NULL WHERE id = 1")
    await this.ticketSync(tenantId, Date.now())
    const row = readMirror(sql, ticketId)
    return { ok: true, value: row ? rowOf(row) : null }
  }

  private async notifyTicketReplied(tenantId: string, row: TicketMirror, now: number): Promise<void> {
    await this.addNotification(tenantId, { kind: "ticket_replied", audience: "all", title: `Tiket ${row.ticket_id} perlu dibalas`, link: `/tiket/${row.ticket_id}`, dedupeKey: `ticket_replied:${row.ticket_id}:${row.last_reply_at ?? row.updated_at}` }, now)
  }

  /** Mengantar's decision on a claim, for the owner; no amount and no name. */
  private async notifyClaimDecided(tenantId: string, row: TicketMirror, now: number): Promise<void> {
    await this.addNotification(tenantId, { kind: "claim_decided", audience: "owner", title: `Klaim ${row.ticket_id} ${row.claim_result === "Approved" ? "disetujui" : "ditolak"}`, link: `/tiket/${row.ticket_id}`, dedupeKey: `claim_decided:${row.ticket_id}:${row.claim_result}:${row.updated_at}` }, now)
  }

  /**
   * Upserts a header read live (detail, create, reply read-back), then notifies and keeps the claim and the timer in
   * step. `seen`: a member is reading it now, so there is no reply notice; a decision a Kasir read first still reaches
   * the owner (`byOwner` false).
   */
  private async mirrorTicket(tenantId: string, t: Ticket, now: number, seen: boolean, byOwner = true): Promise<TicketMirror | null> {
    const sql = this.ctx.storage.sql
    const u = upsertTicket(sql, t, now, readSync(sql).first_walk_done === 1)
    if (!u) return null
    if (seen) sql.exec("UPDATE mengantar_tickets SET seen_at = MAX(?, COALESCE(last_reply_at, 0)) WHERE ticket_id = ?", now, t.ticketId)
    if (u.becameReplied && !seen) await this.notifyTicketReplied(tenantId, u.row, now)
    if (u.decided && !(seen && byOwner)) await this.notifyClaimDecided(tenantId, u.row, now)
    this.followClaimTickets(tenantId, now)
    armTicketTimer(sql, now)
    await this.armAlarm()
    return readMirror(sql, t.ticketId)
  }

  /** Who wrote a ticket message (never its text or links); a message already recorded keeps its first author. */
  private auditTicketMessage(tenantId: string, userId: string, action: "ticket.create" | "ticket.reply", meta: { ticketId: string; at: number; slug?: string; type?: TicketType }, now: number): void {
    if (ticketAuthors(this.ctx.storage.sql, meta.ticketId, meta.at - 86_400_000).some((x) => x.at === meta.at)) return
    this.audit(tenantId, now, "user", userId, action, meta)
  }

  private ticketList(query: TicketListQuery): TicketListValue {
    const sql = this.ctx.storage.sql
    const s = readSync(sql)
    return { ...listTicketRows(sql, query), syncedAt: s.last_ok_at, syncState: s.state }
  }

  async ticketsOp(tenantId: string, actor: { userId: string; role: "gerai_admin" | "cashier" }, op: TicketsOp, now: number = Date.now()): Promise<{ ok: true; value: TicketsValue } | { ok: false; refused?: VaultRefusal; error?: TicketsError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const fail = (error: TicketsError) => ({ ok: false as const, error })
    if (op.op === "list") {
      await this.ticketSync(tenantId, now)
      return { ok: true, value: this.ticketList(op.query) }
    }
    if (op.op === "sync") {
      const retryAt = syncRetryAt(readSync(sql), now)
      if (retryAt !== null && !this.ticketWalking) {
        const d = new Date(retryAt + 7 * 3_600_000)
        const hhmm = `${String(d.getUTCHours()).padStart(2, "0")}.${String(d.getUTCMinutes()).padStart(2, "0")}`
        return fail({ status: 409, code: "TICKET_SYNC_TOO_SOON", message: `Tiket baru saja diperbarui. Perbarui lagi setelah pukul ${hhmm} WIB.`, retryAt })
      }
      await this.ticketSync(tenantId, now)
      return { ok: true, value: this.ticketList(op.query) }
    }
    if (op.op === "shipment") {
      const ship = sql.exec<{ awb_number: string | null; courier_code: string | null; provider_status: string | null; custody_stage: string }>("SELECT awb_number, courier_code, provider_status, custody_stage FROM shipments WHERE slug = ?", op.slug).toArray()[0]
      if (!ship) return fail({ status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." })
      const rows = sql.exec<TicketMirror>("SELECT * FROM mengantar_tickets WHERE shipment_slug = ? ORDER BY updated_at DESC", op.slug).toArray()
      const has = (t: TicketType) => rows.some((r) => r.type === t)
      const reason = (t: TicketType): string | null => {
        if (!ship.awb_number) return "Belum ada resi"
        if (has(t)) return "Tiket jenis ini sudah ada"
        if (t !== "order" && actor.role !== "gerai_admin") return "Klaim hanya untuk pemilik gerai"
        if (t === "rts" && ship.courier_code === "spx") return "Klaim retur tidak tersedia untuk SPX"
        // A hint from the local status only; Mengantar decides on create. A damaged/lost claim is never blocked here
        // (Mengantar can enable it for an order whatever its status).
        if (t === "rts" && !isReturn(ship)) return "Klaim retur hanya untuk status RTS"
        return null
      }
      const can = (t: TicketType): true | string => reason(t) ?? true
      return { ok: true, value: { items: rows.map(rowOf), canCreate: { order: can("order"), rts: can("rts"), damaged: can("damaged") }, hints: ship.awb_number ? ticketHints(isReportedLost(sql, op.slug) ? { ...ship, provider_status: "lost" } : ship, actor.role === "gerai_admin", has) : {} } }
    }
    if (op.op === "handled") {
      return this.ctx.storage.transactionSync((): { ok: true; value: TicketsValue } | { ok: false; error: TicketsError } => {
        const r = setHandled(sql, op.ticketId, op.handled, op.answerAt)
        if (!r.ok) return fail({ status: r.status, code: r.code, message: r.message })
        if (r.changed) this.audit(tenantId, now, "user", actor.userId, "ticket.handled", { ticketId: op.ticketId, handled: op.handled })
        return { ok: true, value: { ticket: rowOf(r.row), warning: null } }
      })
    }
    // Everything below calls Mengantar with the gerai's own key.
    const key = await this.sellerKey(tenantId)
    if (!key) return fail({ status: 409, code: "TICKET_KEY_MISSING", message: TICKET_COPY.keyMissing })
    const client = publicClient(this.env, key.key, tenantId)
    const logRefusal = (where: string, err: unknown) => {
      const e = err as { status?: number | null; code?: string | null; message?: string }
      console.warn("TIKET_REFUSED", JSON.stringify({ where, status: e.status ?? 0, code: e.code ?? null, message: redactString(String(e.message ?? "")).slice(0, 200) }))
    }

    if (op.op === "detail") {
      if (!isTicketId(op.ticketId)) return fail({ status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
      let t: Ticket
      try {
        t = await client.getTicket({ ticketId: op.ticketId })
      } catch (err) {
        logRefusal("detail", err)
        return fail(ticketError(err))
      }
      const row = await this.mirrorTicket(tenantId, t, now, true, actor.role === "gerai_admin")
      if (!row) return fail({ status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
      // The audit time is this server's clock, `created_at` is Mengantar's: one day of margin.
      const authors = ticketAuthors(sql, row.ticket_id, (row.created_at ?? 86_400_000) - 86_400_000)
      const seller = (m: { from: string; createdAt?: string | null }) => (m.from === "SELLER" ? authorAt(authors, msOf(m.createdAt)) : null)
      return {
        ok: true,
        value: {
          ticket: rowOf(row),
          packageReceived: t.packageReceived === "received" ? true : t.packageReceived === "not_received" ? false : null,
          environment: readConnection(sql)?.environment ?? "production",
          messages: (t.messages ?? []).map((m) => ({ from: m.from, senderName: m.senderName ?? null, message: m.message ?? "", attachments: m.attachments ?? [], createdAt: msOf(m.createdAt), authorId: seller(m) })),
          deadlines: { returnClaim: t.returnClaimDeadline ?? null, lostClaim: t.lostClaimDeadline ?? null, damagedClaim: t.damagedClaimDeadline ?? null },
          canReply: !t.isForceClosed,
        },
      }
    }

    if (op.op === "upload") {
      try {
        const out = await client.uploadTicketAttachment(new Blob([op.bytes], { type: op.contentType }), op.fileName)
        return { ok: true, value: { url: out.url, fileName: out.fileName, fileType: out.fileType, size: out.size } }
      } catch (err) {
        logRefusal("upload", err)
        return fail(ticketError(err))
      }
    }

    if (op.op === "create") {
      const i = op.input
      if (i.type !== "order" && actor.role !== "gerai_admin") return fail({ status: 403, code: "CLAIM_OWNER_ONLY", message: TICKET_COPY.claimOwnerOnly })
      const ship = sql.exec<{ awb_number: string | null; courier_code: string | null }>("SELECT awb_number, courier_code FROM shipments WHERE slug = ?", i.slug).toArray()[0]
      if (!ship) return fail({ status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." })
      if (!ship.awb_number) return fail({ status: 422, code: "NO_TRACKING_NUMBER", message: TICKET_COPY.noAwb })
      const courier = ticketCourier(ship.courier_code)
      const ref = { courier, trackingId: ship.awb_number, type: i.type }
      const input = { ...ref, category: i.category ?? undefined, priority: i.priority, packageReceived: i.packageReceived ?? undefined, message: i.message, attachments: i.attachments }
      const done = async (t: Ticket, warning: string | null, existing: boolean, created = false) => {
        const row = await this.mirrorTicket(tenantId, t, now, true)
        if (!row) return fail({ status: 502, code: "TICKET_UPSTREAM_UNAVAILABLE", message: TICKET_COPY.unreachable })
        // Recorded only when this request wrote the ticket: a 201, or a read-back that finds the message made just now.
        const mine = findSellerMessage(t, i.message, i.attachments, now - 60_000) ?? (created ? t.messages?.[0] : undefined)
        if (mine || created) this.auditTicketMessage(tenantId, actor.userId, "ticket.create", { ticketId: row.ticket_id, slug: i.slug, type: i.type, at: msOf(mine?.createdAt) ?? row.created_at ?? now }, now)
        // Mengantar adds nothing to a ticket that already existed: tell the client whether this message is in it.
        return { ok: true as const, value: { ticket: rowOf(row), warning, existing, messageSent: created || findSellerMessage(t, i.message, i.attachments) !== undefined } }
      }
      const openExisting = async (err: unknown) => {
        const ex = existingTicketOf(err)
        const t = await client.getTicket(ex ? { ticketId: ex.ticketId } : ref)
        return done(t, null, true)
      }
      // Create is safe to retry (one ticket per resi and type): a lost answer is read back first, then sent once more.
      let inProgressRetried = false
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await client.createTicket(input)
          // A 201 is this message's own ticket: never reported as unsent, whatever text or attachments it echoes.
          return await done(r.ticket, r.warning ? TICKET_COPY.pastDeadline : null, false, true)
        } catch (err) {
          try {
            if (err instanceof MengantarError && err.code === "TICKET_ALREADY_EXISTS") return await openExisting(err)
            if (err instanceof MengantarError && err.code === "REQUEST_IN_PROGRESS" && !inProgressRetried) {
              inProgressRetried = true
              await new Promise((res) => setTimeout(res, ticketTiming.inProgressRetryMs))
              continue
            }
            if (!(err instanceof MengantarError) || !err.ambiguous || attempt > 0) {
              logRefusal("create", err)
              return fail(err instanceof MengantarError && err.ambiguous ? { status: 502, code: "TICKET_CREATE_UNCERTAIN", message: TICKET_COPY.createUncertain } : ticketError(err))
            }
            try {
              return await done(await client.getTicket(ref), null, false)
            } catch (readErr) {
              if (!(readErr instanceof MengantarError) || readErr.code !== "TICKET_NOT_FOUND") return fail({ status: 502, code: "TICKET_CREATE_UNCERTAIN", message: TICKET_COPY.createUncertain })
            }
          } catch (inner) {
            logRefusal("create", inner)
            return fail(ticketError(inner))
          }
        }
      }
      return fail({ status: 502, code: "TICKET_CREATE_UNCERTAIN", message: TICKET_COPY.createUncertain })
    }

    // op === "reply": never resent blindly — an unknown outcome reads the conversation back.
    if (!isTicketId(op.ticketId)) return fail({ status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
    if (this.ticketReplying.has(op.ticketId)) return fail({ status: 409, code: "TICKET_REPLY_IN_FLIGHT", message: TICKET_COPY.replyInFlight })
    this.ticketReplying.add(op.ticketId)
    try {
      let m = readMirror(sql, op.ticketId)
      if (!m || !m.tracking_id) {
        try {
          m = await this.mirrorTicket(tenantId, await client.getTicket({ ticketId: op.ticketId }), now, false)
        } catch (err) {
          logRefusal("reply", err)
          return fail(ticketError(err))
        }
        if (!m?.tracking_id) return fail({ status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
      }
      const ref = { courier: ticketCourier(m.courier), trackingId: m.tracking_id, type: m.type }
      try {
        const r = await client.replyTicket({ ...ref, message: op.message, attachments: op.attachments })
        const at = msOf(r.message.createdAt) ?? now
        sql.exec(
          "UPDATE mengantar_tickets SET status = ?, claim_result = COALESCE(?, claim_result), last_reply_from = 'SELLER', last_reply_at = ?, updated_at = MAX(updated_at, ?), seen_at = ?, mirrored_at = ? WHERE ticket_id = ?",
          r.status,
          r.claimResult ?? null,
          at,
          at,
          now,
          now,
          m.ticket_id,
        )
        this.followClaimTickets(tenantId, now)
        armTicketTimer(sql, now)
        await this.armAlarm()
        this.auditTicketMessage(tenantId, actor.userId, "ticket.reply", { ticketId: m.ticket_id, at }, now)
        return { ok: true, value: { ticket: rowOf(readMirror(sql, m.ticket_id)!), warning: null } }
      } catch (err) {
        if (!(err instanceof MengantarError) || !err.ambiguous) {
          logRefusal("reply", err)
          return fail(ticketError(err))
        }
        // Read back: is our reply in the conversation now? Never send it again from here.
        try {
          const t = await client.getTicket({ ticketId: m.ticket_id })
          // Only a message created around this request counts, with the same number of attachments.
          const landed = findSellerMessage(t, op.message, op.attachments, now - 60_000)
          const row = await this.mirrorTicket(tenantId, t, now, true, actor.role === "gerai_admin")
          if (!landed) return fail({ status: 502, code: "TICKET_REPLY_UNCERTAIN", message: TICKET_COPY.replyUncertain })
          this.auditTicketMessage(tenantId, actor.userId, "ticket.reply", { ticketId: m.ticket_id, at: msOf(landed.createdAt) ?? now }, now)
          return { ok: true, value: { ticket: rowOf(row ?? m), warning: null } }
        } catch {
          return fail({ status: 502, code: "TICKET_REPLY_UNCERTAIN", message: TICKET_COPY.replyUncertain })
        }
      }
    } finally {
      this.ticketReplying.delete(op.ticketId)
    }
  }

  async returnsOp(
    tenantId: string,
    actor: { userId: string; role: "gerai_admin" | "cashier" },
    op:
      | { op: "desk"; page?: number; pageSize?: number }
      | { op: "intake"; code: string; condition: unknown; photoId: string | null; note: unknown }
      | { op: "condition"; slug: string; condition: unknown; photoId: string | null; note: unknown }
      | { op: "code"; slug: string }
      | { op: "handback"; slug: string; code?: unknown; override?: { reason: unknown } }
      | { op: "elsewhere"; slug: string; reason: unknown },
  ): Promise<{ ok: true; value: ReturnsValue } | { ok: false; refused?: VaultRefusal; error?: ReturnError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    if (op.op === "desk") return { ok: true, value: { kind: "desk", ...returnDesk(sql, now, op.page, op.pageSize) } }
    const photoOf = (id: string | null) => (id && /^[0-9a-f-]{36}$/.test(id) ? (sql.exec<{ r2_key: string }>("SELECT r2_key FROM media_objects WHERE id = ? AND purpose IN ('return_photo','evidence')", id).toArray()[0]?.r2_key ?? null) : null)
    if (op.op === "condition") {
      return this.ctx.storage.transactionSync((): { ok: true; value: ReturnsValue } | { ok: false; error: ReturnError } => {
        const r = changeReturnCondition(sql, { slug: op.slug, condition: op.condition, photoKey: photoOf(op.photoId), note: op.note })
        if (!r.ok) return r
        this.audit(tenantId, now, "user", actor.userId, "return.condition_changed", r.value)
        // Newly damaged asks for a claim, as at intake; back to Baik may leave nothing to claim.
        if (r.value.from === "baik" && r.value.to !== "baik" && claimUnfiled(sql, op.slug)) raiseWaiting(sql, tenantId, "claim_waiting", now)
        else settleWaiting(sql, "claim_waiting")
        return { ok: true, value: { kind: "condition", slug: op.slug, condition: r.value.to } }
      })
    }
    if (op.op === "elsewhere") {
      if (actor.role !== "gerai_admin") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik gerai yang bisa menutup retur ini." } }
      return this.ctx.storage.transactionSync((): { ok: true; value: ReturnsValue } | { ok: false; error: ReturnError } => {
        const r = closeElsewhere(sql, op.slug, op.reason, now)
        if (!r.ok) return r
        this.audit(tenantId, now, "user", actor.userId, "return.closed_elsewhere", { slug: op.slug, reason: r.value.reason })
        return { ok: true, value: { kind: "closed_elsewhere", slug: op.slug } }
      })
    }
    if (op.op === "intake") {
      const photo = photoOf(op.photoId)
      const { r, refusedCodBy } = this.ctx.storage.transactionSync(() => {
        const before = findForIntake(sql, op.code)
        const r = returnIntake(sql, tenantId, { code: op.code, condition: op.condition, photoKey: photo, note: op.note, actorId: actor.userId }, now)
        // The parcel came back before Mengantar reported it: this scan is the terminal COD outcome, and the later
        // provider return finds a terminal status and does not count again (spec 01 §2.6).
        const cod = r.ok && before && codOutcomeOf(before.status) === null ? sql.exec<{ id: string | null; mode: string | null }>("SELECT recipient_contact_id AS id, cod_fee_mode AS mode FROM shipments WHERE slug = ?", before.slug).one() : null
        return { r, refusedCodBy: cod?.mode && cod.mode !== "none" ? cod.id : null }
      })
      if (!r.ok) return r
      if (refusedCodBy) await this.recordRecipientCodOutcome(tenantId, refusedCodBy, "rts", now)
      // The true sender is revealed for the WhatsApp notice: always audited (ADR-0005).
      const s = sql.exec<{ true_sender_json: string | null; mask_preset: string | null; awb_number: string | null }>("SELECT true_sender_json, mask_preset, awb_number FROM shipments WHERE slug = ?", r.value.slug).one()
      this.ctx.storage.transactionSync(() => {
        this.audit(tenantId, now, "user", actor.userId, "return.intake", { slug: r.value.slug })
        raiseWaiting(sql, tenantId, "return_waiting", now)
        if (op.condition !== "baik" && claimUnfiled(sql, r.value.slug)) raiseWaiting(sql, tenantId, "claim_waiting", now)
        else settleWaiting(sql, "claim_waiting") // a parcel reported lost is here after all
        this.audit(tenantId, now, "user", actor.userId, "true_sender_reveal", { slug: r.value.slug, reason: "Meja Retur", preset: s.mask_preset })
      })
      await this.armOutbox()
      const sender = s.true_sender_json ? (JSON.parse(s.true_sender_json) as { name: string; phone: string; brand?: string | null }) : null
      return { ok: true, value: { kind: "intake", slug: r.value.slug, conflict: r.value.conflict, sender: sender ? { name: sender.name, phone: sender.phone, brand: sender.brand ?? null } : null, awb: s.awb_number } }
    }
    if (op.op === "code") {
      const r = await issueReturnCode(sql, op.slug, now)
      if (!r.ok) return r
      this.ctx.storage.transactionSync(() => this.audit(tenantId, now, "user", actor.userId, "return.code_issued", { slug: op.slug }))
      return { ok: true, value: { kind: "code", code: r.value.code } }
    }
    const r = await returnHandback(sql, { slug: op.slug, code: op.code, override: op.override, role: actor.role, actorId: actor.userId, storage: this.ctx.storage }, now)
    if (!r.ok) return r
    this.ctx.storage.transactionSync(() => this.audit(tenantId, now, "user", actor.userId, "return.handback", { slug: op.slug, method: r.value.method }))
    settleWaiting(sql, "return_waiting")
    await this.armOutbox()
    return { ok: true, value: { kind: "handback", method: r.value.method } }
  }

  /** Storage key of the photo taken at Meja Retur, for the Worker to stream; it never leaves the Worker. */
  async returnPhotoKey(tenantId: string, slug: string): Promise<VaultResult<string | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: this.ctx.storage.sql.exec<{ k: string | null }>("SELECT photo_r2_key AS k FROM return_intakes WHERE slug = ?", slug).toArray()[0]?.k ?? null }
  }

  // ---- Pickup manifests / Surat Jalan (TASK-403) ------------------------------------------------------------------

  async pickupOp(
    tenantId: string,
    actorId: string,
    op:
      | { op: "queue" }
      | { op: "open"; courier: string }
      | { op: "view"; batchId: string }
      | { op: "scan"; batchId: string; code: string }
      | { op: "unscan"; batchId: string; slug: string }
      | { op: "handover"; batchId: string; driverName: unknown; driverPhone: unknown; vehicleNo: unknown; signatureId: string | null; photoId: string | null; mode: "handed_over" | "dropped_at_branch" }
      | { op: "undo"; slug: string; reason: unknown; role: "gerai_admin" | "cashier" }
      | { op: "history"; page: number },
  ): Promise<{ ok: true; value: PickupValue } | { ok: false; refused?: VaultRefusal; error?: PickupError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    const media = (id: string | null, purpose: string) => (id && /^[0-9a-f-]{36}$/.test(id) ? (sql.exec<{ r2_key: string }>("SELECT r2_key FROM media_objects WHERE id = ? AND purpose = ?", id, purpose).toArray()[0]?.r2_key ?? null) : null)
    const out = this.ctx.storage.transactionSync((): { ok: true; value: PickupValue } | { ok: false; error: PickupError } => {
      switch (op.op) {
        case "queue":
          return { ok: true, value: { kind: "queue", groups: pickupQueue(sql, now) } }
        case "history":
          return { ok: true, value: { kind: "history", ...listPickupBatches(sql, op.page) } }
        case "open": {
          const exists = sql.exec("SELECT 1 FROM shipments WHERE courier_code = ? LIMIT 1", op.courier).toArray().length
          if (!exists) return { ok: false, error: { status: 404, code: "COURIER_NOT_FOUND", message: "Belum ada kiriman untuk ekspedisi ini." } }
          const b = openPickupBatch(sql, tenantId, op.courier, actorId, now)
          return { ok: true, value: { kind: "batch", batch: batchView(sql, b.id)! } }
        }
        case "view": {
          const v = batchView(sql, op.batchId)
          return v ? { ok: true, value: { kind: "batch", batch: v } } : { ok: false, error: { status: 404, code: "BATCH_NOT_FOUND", message: "Surat Jalan tidak ditemukan." } }
        }
        case "scan": {
          const r = scanParcel(sql, op.batchId, op.code, actorId, now)
          if (!r.ok) return r
          if (r.value.result === "blocked") this.audit(tenantId, now, "user", actorId, "pickup.scan_blocked", { batchId: op.batchId, code: r.value.code, slug: r.value.slug })
          return { ok: true, value: { kind: "scan", scan: r.value, batch: batchView(sql, op.batchId)! } }
        }
        case "unscan": {
          const r = unscanParcel(sql, op.batchId, op.slug)
          return r.ok ? { ok: true, value: { kind: "batch", batch: batchView(sql, op.batchId)! } } : r
        }
        case "handover": {
          const sig = media(op.signatureId, "signature")
          const photo = media(op.photoId, "evidence")
          const r = handoverBatch(sql, op.batchId, { driverName: op.driverName, driverPhone: op.driverPhone, vehicleNo: op.vehicleNo, signatureKey: sig, photoKey: photo, mode: op.mode, actorId }, now)
          if (!r.ok) return r
          this.audit(tenantId, now, "user", actorId, `pickup.${op.mode}`, { batchId: op.batchId, handed: r.value.handed })
          return { ok: true, value: { kind: "batch", batch: batchView(sql, op.batchId)! } }
        }
        case "undo": {
          if (op.role !== "gerai_admin") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik gerai yang bisa membatalkan serah terima paket." } }
          const r = undoHandover(sql, op.slug, op.reason, now)
          if (!r.ok) return r
          this.audit(tenantId, now, "user", actorId, "pickup.handover_undone", { slug: op.slug, batchId: r.value.batchId, reason: r.value.reason })
          return { ok: true, value: { kind: "undone", slug: op.slug } }
        }
      }
    })
    if (out.ok && (op.op === "handover" || op.op === "undo")) await this.armOutbox() // the new status goes to `shipment_index`
    return out
  }

  /** Surat Jalan data for the PDF (recipient initials only). */
  async manifestData(tenantId: string, batchId: string): Promise<VaultResult<{ batch: BatchView; outlet: { name: string; address: string | null; phone: string | null } } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const v = batchView(sql, batchId)
    if (!v) return { ok: true, value: null }
    const o = sql.exec<{ name: string; street_address: string | null; subdistrict_name: string | null; whatsapp: string | null; pic_phone: string | null }>("SELECT name, street_address, subdistrict_name, whatsapp, pic_phone FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
    return { ok: true, value: { batch: v, outlet: { name: o?.name ?? "Gerai", address: [o?.street_address, o?.subdistrict_name].filter(Boolean).join(", ") || null, phone: o?.whatsapp ?? o?.pic_phone ?? null } } }
  }

  // ---- Kiriman list (TASK-311) -----------------------------------------------------------------------------------

  async shipmentList(tenantId: string, q: ListQuery): Promise<VaultResult<{ items: ListRow[]; nextCursor: string | null; counts: Record<Tab, number>; total: number; page: number; pageSize: number; totalPages: number }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    // One timestamp for the rows and the counts (Sol R1-8): an INV at the exact cut-off is in both or in neither.
    const t = Date.now()
    return { ok: true, value: { ...listShipments(sql, q, t), counts: tabCounts(sql, q, t) } }
  }

  async shipmentCsv(tenantId: string, q: ListQuery): Promise<VaultResult<{ csv: string; rows: number; truncated: boolean }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: exportCsv(this.ctx.storage.sql, q, Date.now()) }
  }

  // ---- Settings pages (TASK-310) ---------------------------------------------------------------------------------

  /** Reads every settings section the owner pages need (NPWP masked). */
  async settingsView(tenantId: string): Promise<VaultResult<SettingsView>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const o = sql.exec<{ id: string; name: string; whatsapp: string | null; opening_hours: string | null; mengantar_area_id: string | null; subdistrict_name: string | null; street_address: string | null; postal_code: string | null; logo_media_id: string | null; latitude: number | null; longitude: number | null }>("SELECT * FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0] ?? null
    const st = sql.exec<{ default_label_format: string; unboxing_remark_text: string; show_commission_on_quick_check: number; counter_service_fee_enabled: number; counter_service_fee_default_idr: number | null; cashier_may_pay_sender_cod: number }>("SELECT * FROM tenant_settings LIMIT 1").toArray()[0]
    const bp = sql.exec<Record<string, string | null>>("SELECT * FROM tenant_business_profiles LIMIT 1").toArray()[0]
    let npwpMasked: string | null = null
    if (bp?.encrypted_npwp) npwpMasked = maskNpwp(await decryptString(this.env.KEK_SECRET, bp.encrypted_npwp, `npwp:${tenantId}`))
    const items = sql.exec<{ id: string; name: string; price_idr: number; is_active: number }>("SELECT id, name, price_idr, is_active FROM packing_items ORDER BY sort_order, name").toArray()
    return {
      ok: true,
      value: {
        profile: o ? { name: o.name, whatsapp: o.whatsapp, openingHours: o.opening_hours, areaId: o.mengantar_area_id, areaLabel: o.subdistrict_name, street: o.street_address, postalCode: o.postal_code, logoMediaId: o.logo_media_id, latitude: o.latitude, longitude: o.longitude } : null,
        business: { entityType: bp?.entity_type ?? null, legalName: bp?.legal_name ?? null, brandName: bp?.brand_name ?? null, nib: bp?.nib ?? null, npwpMasked, registeredAddress: bp?.registered_address ?? null, picName: bp?.pic_name ?? null, picRole: bp?.pic_role ?? null, picEmail: bp?.pic_email ?? null, picPhone: bp?.pic_phone ?? null },
        receipt: { defaultLabelFormat: st?.default_label_format ?? "label_10x15_with_stub", unboxingRemark: st?.unboxing_remark_text ?? "Rekam video saat buka paket untuk klaim", showCommission: st?.show_commission_on_quick_check === 1 },
        packing: { items: (items.length ? items : DEFAULT_PACKING.map((d) => ({ id: "", name: d.name, price_idr: d.priceIdr, is_active: 1 }))).map((i) => ({ id: i.id || null, name: i.name, priceIdr: i.price_idr, active: i.is_active === 1 })), serviceFeeEnabled: st?.counter_service_fee_enabled === 1, serviceFeeIdr: st?.counter_service_fee_default_idr ?? null },
        cashierMayPay: st?.cashier_may_pay_sender_cod === 1,
      },
    }
  }

  /** Writes one settings form (owner only — the API refuses Kasir before this call). Audited. */
  async settingsWrite(tenantId: string, actorId: string, form: "profile" | "business" | "receipt" | "packing" | "cashier_payout", b: Record<string, unknown>): Promise<{ ok: true } | { ok: false; refused?: VaultRefusal; error?: { status: number; code: string; message: string; fields?: Record<string, string> } }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    const invalid = (errors: Record<string, string>) => ({ ok: false as const, error: { status: 422, code: "INVALID_SETTINGS", message: Object.values(errors)[0]!, fields: errors } })
    const ensureSettings = () => sql.exec("INSERT INTO tenant_settings (tenant_id, updated_at) VALUES (?, ?) ON CONFLICT(tenant_id) DO NOTHING", tenantId, now)
    if (form === "profile") {
      const r = parseProfile(b)
      if (!r.ok) return invalid(r.errors)
      const v = r.value
      if (v.logoMediaId && !sql.exec("SELECT 1 FROM media_objects WHERE id = ? AND purpose = 'logo'", v.logoMediaId).toArray().length) return invalid({ logoMediaId: "Logo tidak ditemukan. Unggah ulang." })
      const contactBefore = this.registeredContact()
      await this.upsertDefaultOutlet(tenantId, { name: v.name, areaId: v.areaId, areaLabel: v.areaLabel, street: v.street, postalCode: v.postalCode, latitude: v.latitude, longitude: v.longitude }, now)
      this.ctx.storage.transactionSync(() => {
        sql.exec(
          "UPDATE tenant_outlets SET whatsapp = ?, opening_hours = ?, logo_media_id = CASE WHEN ?5 THEN logo_media_id ELSE ?3 END, updated_at = ?4 WHERE is_default = 1",
          v.whatsapp,
          v.openingHours,
          v.logoMediaId ?? null,
          now,
          v.logoMediaId === undefined ? 1 : 0,
        )
        this.audit(tenantId, now, "user", actorId, "settings.profile", {})
      })
      await this.syncPickupContact(tenantId, contactBefore)
      return { ok: true }
    }
    if (form === "business") {
      const r = parseBusiness(b)
      if (!r.ok) return invalid(r.errors)
      const v = r.value
      const enc = typeof v.npwp === "string" ? await encryptString(this.env.KEK_SECRET, v.npwp, `npwp:${tenantId}`) : v.npwp
      this.ctx.storage.transactionSync(() => {
        sql.exec(
          `INSERT INTO tenant_business_profiles (tenant_id, entity_type, legal_name, brand_name, nib, encrypted_npwp, registered_address, pic_name, pic_role, pic_email, pic_phone, updated_by, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
           ON CONFLICT(tenant_id) DO UPDATE SET entity_type = ?2, legal_name = ?3, brand_name = ?4, nib = ?5, encrypted_npwp = CASE WHEN ?14 THEN encrypted_npwp ELSE ?6 END,
             registered_address = ?7, pic_name = ?8, pic_role = ?9, pic_email = ?10, pic_phone = ?11, updated_by = ?12, updated_at = ?13`,
          tenantId,
          v.entityType,
          v.legalName,
          v.brandName,
          v.nib,
          enc ?? null,
          v.registeredAddress,
          v.picName,
          v.picRole,
          v.picEmail,
          v.picPhone,
          actorId,
          now,
          enc === undefined ? 1 : 0,
        )
        // Audit records that the NPWP changed, never its value.
        this.audit(tenantId, now, "user", actorId, "settings.business", { npwp: enc === undefined ? "kept" : enc === null ? "cleared" : "set" })
      })
      return { ok: true }
    }
    if (form === "receipt") {
      const r = parseReceipt(b)
      if (!r.ok) return invalid(r.errors)
      this.ctx.storage.transactionSync(() => {
        ensureSettings()
        sql.exec("UPDATE tenant_settings SET default_label_format = ?, unboxing_remark_text = ?, show_commission_on_quick_check = ?, updated_at = ?, updated_by = ?", r.value.defaultLabelFormat, r.value.unboxingRemark, r.value.showCommission ? 1 : 0, now, actorId)
        this.audit(tenantId, now, "user", actorId, "settings.receipt", { format: r.value.defaultLabelFormat })
      })
      return { ok: true }
    }
    if (form === "packing") {
      const r = parsePacking(b)
      if (!r.ok) return invalid(r.errors)
      this.ctx.storage.transactionSync(() => {
        ensureSettings()
        const keep = new Set<string>()
        r.value.items.forEach((it, i) => {
          const id = it.id ?? crypto.randomUUID()
          keep.add(id)
          sql.exec(
            "INSERT INTO packing_items (id, name, price_idr, is_active, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, price_idr = excluded.price_idr, is_active = excluded.is_active, sort_order = excluded.sort_order, updated_at = excluded.updated_at",
            id,
            it.name,
            it.priceIdr,
            it.active ? 1 : 0,
            i,
            now,
          )
        })
        for (const row of sql.exec<{ id: string }>("SELECT id FROM packing_items").toArray()) if (!keep.has(row.id)) sql.exec("DELETE FROM packing_items WHERE id = ?", row.id)
        sql.exec("UPDATE tenant_settings SET counter_service_fee_enabled = ?, counter_service_fee_default_idr = ?, updated_at = ?, updated_by = ?", r.value.serviceFeeEnabled ? 1 : 0, r.value.serviceFeeIdr, now, actorId)
        this.audit(tenantId, now, "user", actorId, "settings.packing", { items: r.value.items.length, serviceFee: r.value.serviceFeeEnabled })
      })
      return { ok: true }
    }
    // `Kasir boleh bayar COD` (instant switch on Anggota).
    this.ctx.storage.transactionSync(() => {
      ensureSettings()
      sql.exec("UPDATE tenant_settings SET cashier_may_pay_sender_cod = ?, updated_at = ?, updated_by = ?", b.enabled === true ? 1 : 0, now, actorId)
      this.audit(tenantId, now, "user", actorId, "settings.cashier_payout", { enabled: b.enabled === true })
    })
    return { ok: true }
  }

  // ---- Dashboard (TASK-309) ----------------------------------------------------------------------------------------

  async dashboard(tenantId: string, q: { role: "gerai_admin" | "cashier"; userId: string; period: Period; previous: Period; today: Period }): Promise<VaultResult<{ kind: "owner"; data: OwnerDashboard } | { kind: "counter"; data: CounterHome }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    if (q.role === "gerai_admin") {
      const data = ownerDashboard(sql, q.period, q.previous, now)
      // The time next to the balance is that of its newest read, which may be later than the last finance sync.
      data.kpi.balance.syncedAt = this.knownBalance().at ?? data.kpi.balance.syncedAt
      return { ok: true, value: { kind: "owner", data } }
    }
    return { ok: true, value: { kind: "counter", data: counterHome(sql, q.userId, q.today, now) } }
  }

  // ---- Paket Massal, Riwayat Massal, Cek Resi (TASK-308) ---------------------------------------------------------

  async bulkCreate(tenantId: string, p: { senderId: string; source: "manual" | "csv"; fileName: string | null; maskPreset: string; codFeeMode: string; serviceCode: string; actorId: string }, rows: Array<{ raw: Record<string, string>; valid: ValidRow | null; errors: string[] }>, platform: Platform = { maskingEnabled: false, dailyQuota: null }): Promise<{ ok: true; value: { id: string } } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const sender = usableSender(sql, p.senderId)
    if (!sender || sender.is_archived) return { ok: false, error: { status: 422, code: "INVALID_SENDER", message: "Pilih pengirim dari Kontak.", fields: { senderId: "Pilih pengirim dari Kontak." } } }
    // COD rows (a CSV row with a COD amount becomes COD even when the batch default is Non-COD) and masked labels
    // need a verified sender WhatsApp — refuse up front instead of failing every row at dispatch.
    const now = Date.now()
    const cod = p.codFeeMode !== "none" || rows.some((r) => (r.valid?.codGoodsIdr ?? 0) > 0)
    const masked = p.maskPreset !== "standar_gerai"
    const preset = checkPreset(sql, platform, p.maskPreset as MaskPreset, sender.sender_kind === "reseller_dropship", rows.length, now)
    if (!preset.ok) return { ok: false, error: { status: preset.status, code: preset.code, message: preset.message, fields: { maskPreset: preset.message } } }
    if (p.maskPreset === "dropship_toko" && !sender.display_brand_name) return { ok: false, error: { status: 422, code: "BRAND_REQUIRED", message: NO_BRAND, fields: { maskPreset: NO_BRAND } } }
    if ((cod || masked) && !sender.wa_verified_at) return { ok: false, error: { status: 422, code: "SENDER_NOT_VERIFIED", message: cod ? "Kiriman COD butuh WhatsApp pengirim yang sudah diverifikasi." : "Label masking butuh WhatsApp pengirim yang sudah diverifikasi.", fields: { senderId: "Verifikasi WhatsApp pengirim dulu." } } }
    const b = this.ctx.storage.transactionSync(() => createBatch(sql, tenantId, p, rows, now))
    this.ctx.storage.transactionSync(() => this.audit(tenantId, now, "user", p.actorId, "bulk.create", { batchId: b.id, rows: rows.length, source: p.source }))
    return { ok: true, value: { id: b.id } }
  }

  async bulkView(tenantId: string, batchId: string): Promise<VaultResult<{ batch: BatchRow; sender: { id: string; name: string; phone: string; brand: string | null } | null; rows: Array<BulkRow & { dispatch_state: string | null; awb_number: string | null; counter_payment_status: string | null; print_count: number | null; recent_slug: string | null; same_as_row: number | null } & CauseFields>; totals: ReturnType<typeof totalsOf>; summary: BulkSummary; balance: BulkBalance | null; nudge: "check" | "dispatch" | null } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const batch = readBatch(sql, batchId)
    if (!batch) return { ok: true, value: null }
    // Only while the batch waits for `Buat n Kiriman`: the page does not poll then, and nothing was sent yet.
    const balance = batch.state === "ready" ? await this.bulkBalance(tenantId, batchId) : null
    // A step whose queue message was lost (send failed, retries spent) is picked up again by whoever is watching:
    // the claim keeps the 2.5 s poll and the schedule (`bulkResume`) from asking twice.
    const now = Date.now()
    const nudge = claimLostSteps(sql, now, batchId)[0]?.kind ?? null
    const sender = readSender(sql, batch.sender_contact_id)
    const rows = sql
      .exec<BulkRow & { dispatch_state: string | null; awb_number: string | null; counter_payment_status: string | null; print_count: number | null; not_owed: number | null }>(
        `SELECT r.*, s.dispatch_state, s.awb_number, s.counter_payment_status, s.print_count,
                (s.counter_payment_status = 'unpaid' AND NOT ${payableWhere("s")}) AS not_owed FROM bulk_import_rows r LEFT JOIN shipments s ON s.slug = r.shipment_slug
         WHERE r.batch_id = ? AND r.state != 'removed' ORDER BY r.row_no`,
        batchId,
      )
      .toArray()
    // A parcel that looks already issued or listed twice: only a mark for the operator, never a block.
    const recent = recentInvsOfBatch(sql, batchId, batch.sender_contact_id, now)
    const repeated = repeatedRows(rows)
    const marked = rows.map((r) => {
      const why = r.shipment_slug ? causeFields(sql, r.shipment_slug) : { cause: null, cause_message: null }
      // What this system refused before sending left the INV a draft: its reason is stored on the row only. On a row
      // still in the queue it is the refused account that stopped the run.
      if (why.cause === "not_issued" && r.dispatch_error) {
        why.cause_message = r.dispatch_error
        if (r.dispatch_attempted_at === null) why.cause = "access"
      }
      return { ...r, ...why, recent_slug: recent.get(r.row_no) ?? null, same_as_row: repeated.get(r.row_no) ?? null }
    })
    return { ok: true, value: { batch, sender: sender ? { id: sender.id, name: sender.true_name, phone: sender.true_phone, brand: sender.display_brand_name } : null, rows: marked, totals: totalsOf(rows), summary: summaryOf(marked), balance, nudge } }
  }

  /** What the Non-COD rows about to be created will debit, against the balance (spec 09 §3.1). An unknown cost is not 0. */
  private async bulkBalance(tenantId: string, batchId: string): Promise<BulkBalance> {
    const quotes = this.ctx.storage.sql
      .exec<{ q: string | null }>("SELECT quote_json AS q FROM bulk_import_rows WHERE batch_id = ? AND state = 'ready'", batchId)
      .toArray()
      .map((r) => (r.q ? (JSON.parse(r.q) as { cod_fee_mode?: string; provider_net_shipping_idr?: number | null; insurance_fee_idr?: number | null }) : null))
      .filter((q) => (q?.cod_fee_mode ?? "none") === "none")
    if (quotes.length === 0) return { non_cod_count: 0, estimated_debit_idr: null, synced_balance_idr: null, balance_at: null, balance_note: null, balance_sufficient: null }
    const debit = quotes.reduce<number | null>((a, q) => (a === null || typeof q?.provider_net_shipping_idr !== "number" ? null : a + q.provider_net_shipping_idr + (q.insurance_fee_idr ?? 0)), 0)
    const { sufficient, ...b } = await this.coverage(tenantId, [debit])
    return { ...b, non_cod_count: quotes.length, estimated_debit_idr: debit, balance_sufficient: sufficient[0]! }
  }

  /**
   * The lost steps of batches nobody has open, for the schedule. Only steps an operator started are in these states:
   * `checking` follows an upload or an edit, `dispatching` follows `Buat n Kiriman`. The steps themselves check the
   * suspension, the account and each quote again. A suspended gerai, one on hold and a restricted seller claim nothing.
   */
  async bulkResume(tenantId: string): Promise<VaultResult<Array<{ id: string; kind: "check" | "dispatch" }>>> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    if (this.restricted() || (await this.suspended(tenantId))) return { ok: true, value: [] }
    return { ok: true, value: claimLostSteps(this.ctx.storage.sql, Date.now()) }
  }

  async bulkList(tenantId: string): Promise<VaultResult<BatchListRow[]>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: listBatches(this.ctx.storage.sql) }
  }

  /** Rows still waiting for area match + quote (the Worker's queue consumer checks them in chunks). */
  async bulkPending(tenantId: string, batchId: string, limit: number): Promise<VaultResult<{ codFeeMode: string; serviceCode: string | null; rows: BulkRow[] } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const b = readBatch(sql, batchId)
    if (!b) return { ok: true, value: null }
    const rows = sql.exec<BulkRow>("SELECT * FROM bulk_import_rows WHERE batch_id = ? AND state = 'pending' ORDER BY row_no LIMIT ?", batchId, Math.min(50, limit)).toArray()
    return { ok: true, value: { codFeeMode: b.cod_fee_mode, serviceCode: b.service_code, rows } }
  }

  /** `seen` is the row this answer was computed from: an answer about a row edited meanwhile is dropped. */
  async bulkApplyCheck(tenantId: string, batchId: string, rowNo: number, check: RowCheck, seen: Pick<BulkRow, "raw_json" | "area_id">): Promise<VaultResult<boolean>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    this.ctx.storage.transactionSync(() => applyCheck(this.ctx.storage.sql, batchId, rowNo, check, seen, Date.now()))
    return { ok: true, value: true }
  }

  async bulkEditRow(tenantId: string, batchId: string, rowNo: number, r: { raw: Record<string, string>; valid: ValidRow | null; errors: string[] }, area: { id: string; label: string } | null): Promise<{ ok: true } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return this.ctx.storage.transactionSync(() => editRow(this.ctx.storage.sql, batchId, rowNo, r, area, Date.now()))
  }

  async bulkRemoveRow(tenantId: string, batchId: string, rowNo: number): Promise<{ ok: true } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return this.ctx.storage.transactionSync(() => removeRow(this.ctx.storage.sql, batchId, rowNo, Date.now()))
  }

  /**
   * `Buat n Kiriman`: one INV per ready row (own slug + frozen quote + recipient contact), in one transaction. An
   * expired row quote sends those rows back to `pending` and refuses the whole create (the caller re-checks).
   */
  async bulkMaterialize(tenantId: string, batchId: string, actorId: string, prohibitedAck: boolean, apiSpend: ApiSpend | null = null): Promise<{ ok: true; value: { created: number } } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (!prohibitedAck) return { ok: false, error: { status: 422, code: "PROHIBITED_ACK_REQUIRED", message: "Pastikan isi semua paket bukan barang terlarang.", fields: { prohibitedAck: "Wajib dicentang." } } }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    const b = readBatch(sql, batchId)
    if (!b) return { ok: false, error: { status: 404, code: "BATCH_NOT_FOUND", message: "Paket Massal tidak ditemukan." } }
    if (b.state !== "ready") return { ok: false, error: { status: 409, code: "BATCH_NOT_READY", message: b.state === "checking" ? "Masih memeriksa baris. Tunggu sebentar." : "Paket Massal ini tidak bisa dibuat lagi." } }
    // Its sender was erased while the batch waited (`Hapus Data Pribadi`): refused before any INV exists.
    if (!usableSender(sql, b.sender_contact_id)) return { ok: false, error: { status: 422, code: "INVALID_SENDER", message: "Data pengirim Paket Massal ini sudah dihapus. Buat Paket Massal baru dengan pengirim lain." } }
    try {
      return this.bulkMaterializeTx(tenantId, batchId, actorId, b, now, apiSpend)
    } catch (e) {
      if (e instanceof CapReached) return { ok: false, error: { ...CAP_REACHED, message: "Batas nilai kiriman harian kunci API ini tidak cukup untuk Paket Massal ini." } }
      throw e
    }
  }

  private bulkMaterializeTx(tenantId: string, batchId: string, actorId: string, b: NonNullable<ReturnType<typeof readBatch>>, now: number, apiSpend: ApiSpend | null): { ok: true; value: { created: number } } | { ok: false; error: BulkError } {
    const sql = this.ctx.storage.sql
    return this.ctx.storage.transactionSync((): { ok: true; value: { created: number } } | { ok: false; error: BulkError } => {
      const rows = sql.exec<BulkRow>("SELECT * FROM bulk_import_rows WHERE batch_id = ? AND state = 'ready' ORDER BY row_no", batchId).toArray()
      // Issuing is limited to ISSUES_PER_MINUTE, so a quote must also outlive the queue ahead of it (plus queue delays):
      // otherwise the last rows of a large batch become INVs that can no longer be issued.
      const issueMs = (Math.ceil(rows.length / ISSUES_PER_MINUTE) + 2) * 60_000
      const expired = rows.filter((r) => !r.quote_json || (r.quoted_at ?? 0) + QUOTE_TTL_MS < now + issueMs || movedOrigin(sql, (JSON.parse(r.quote_json) as FrozenQuote).origin_area_id))
      if (expired.length) {
        for (const r of expired) sql.exec("UPDATE bulk_import_rows SET state = 'pending' WHERE batch_id = ? AND row_no = ?", batchId, r.row_no)
        refreshCounts(sql, batchId, now)
        return { ok: false, error: { status: 409, code: "QUOTE_EXPIRED", message: "Ongkir sebagian baris sudah atau hampir kedaluwarsa dan sedang dihitung ulang. Tunggu sebentar lalu coba lagi." } }
      }
      let created = 0
      const createdSlugs: Array<{ slug: string; amount: number }> = []
      for (const r of rows) {
        const existing = sql
          .exec<{ id: string; address_note: string | null }>("SELECT id, address_note FROM recipient_contacts WHERE phone = ? AND mengantar_area_id = ? AND street_address = ? AND is_archived = 0 LIMIT 1", r.recipient_phone, r.area_id, r.street)
          .toArray()[0]
        const contact = existing ? { ok: true as const, value: { id: existing.id } } : createRecipient(sql, tenantId, { name: r.recipient_name, phone: r.recipient_phone, street: r.street, areaId: r.area_id, areaLabel: r.area_label, postalCode: r.postal_code }, now)
        // `Catatan` is this parcel's courier instruction, for a new and a known recipient alike. It is checked again
        // here for rows stored before the 120-character limit.
        const errors = !contact.ok ? contact.errors.map((e) => e.message) : r.note && !bulkNote(r.note) ? [BULK_NOTE_ERROR] : []
        if (!contact.ok || errors.length) {
          sql.exec("UPDATE bulk_import_rows SET state = 'needs_fix', errors_json = ? WHERE batch_id = ? AND row_no = ?", JSON.stringify(errors), batchId, r.row_no)
          continue
        }
        const slug = allocateSlug(this.ctx.storage, "draft", now)
        const snap = { ...(JSON.parse(r.quote_json!) as FrozenQuote), shipment_slug: slug }
        const cols = Object.keys(snap) as (keyof FrozenQuote)[]
        sql.exec(`INSERT INTO quote_snapshots (id, tenant_id, ${cols.join(", ")}) VALUES (?, ?, ${cols.map(() => "?").join(", ")})`, crypto.randomUUID(), tenantId, ...cols.map((c) => snap[c] as SqlStorageValue))
        const d = ensureDraft(sql, tenantId, slug, actorId, now)
        if (!d.ok) throw new Error(d.error.code)
        const e = setParties(sql, slug, { senderId: b.sender_contact_id, recipientId: contact.value.id, content: r.content ?? "Paket", prohibitedAck: true, maskPreset: b.mask_preset, deliveryInstruction: r.note === existing?.address_note ? null : r.note }, now)
        if (e) throw new Error(e.code)
        sql.exec("UPDATE shipments SET bulk_batch_id = ?, entry_channel = 'counter_multi' WHERE slug = ?", batchId, slug)
        sql.exec("UPDATE bulk_import_rows SET state = 'created', shipment_slug = ? WHERE batch_id = ? AND row_no = ?", slug, batchId, r.row_no)
        createdSlugs.push({ slug, amount: spendAmount(snap) })
        created++
      }
      // The rows that just moved to `needs_fix` count at once, so the batch is not left `ready` without a ready row.
      if (created === 0) refreshCounts(sql, batchId, now)
      if (created === 0) return { ok: false, error: { status: 409, code: "NOTHING_READY", message: "Tidak ada baris yang siap dibuat." } }
      // An API key spends its daily cap for the whole batch in this same transaction: all rows or nothing (a throw
      // rolls back every INV created above). Concurrent commits cannot both pass: the batch leaves `ready` here.
      if (apiSpend && reserveApiSpend(sql, apiSpend, createdSlugs, now) === "cap") throw new CapReached()
      refreshCounts(sql, batchId, now)
      // A batch with nothing to collect at the counter (all COD) needs no payment step.
      const owed = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE bulk_batch_id = ? AND counter_payment_status = 'unpaid'", batchId).one().n
      sql.exec("UPDATE bulk_import_batches SET state = 'dispatching', counter_payment_status = CASE WHEN ? = 0 AND counter_payment_status = 'unpaid' THEN 'not_required' ELSE counter_payment_status END, updated_at = ? WHERE id = ?", owed, now, batchId)
      this.audit(tenantId, now, "user", actorId, "bulk.materialize", { batchId, created })
      return { ok: true, value: { created } }
    })
  }

  private bulkChain: Promise<unknown> = Promise.resolve()

  /**
   * Issues the batch INVs at Mengantar one at a time (spec 04 / ADR-0004: AWBs are generated sequentially per seller
   * account). Calls for any batch of this tenant are chained, so two batches never interleave. A failed row keeps its
   * provider error and is never retried blindly. Returns `more: true` when the issue rate limit or a busy Mengantar
   * stopped the run, `stopped` when Mengantar refused the account. A suspended gerai issues nothing more (TASK-770): untouched rows stay unattempted.
   */
  async bulkDispatch(tenantId: string, batchId: string, platform: Platform): Promise<VaultResult<BulkRun>> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    const run = this.bulkChain.then(() => this.bulkDispatchRun(tenantId, batchId, platform))
    this.bulkChain = run.catch(() => undefined)
    return { ok: true, value: await run }
  }

  private async bulkDispatchRun(tenantId: string, batchId: string, platform: Platform): Promise<BulkRun> {
    const sql = this.ctx.storage.sql
    let issued = 0
    let held = 0
    let failed = 0
    // A new run: what stopped the last one is not known to be true any more.
    sql.exec("UPDATE bulk_import_rows SET dispatch_error = NULL WHERE batch_id = ? AND dispatch_attempted_at IS NULL AND dispatch_error IS NOT NULL", batchId)
    for (;;) {
      const row = sql
        .exec<{ row_no: number; shipment_slug: string; created_by: string }>(
          "SELECT r.row_no, r.shipment_slug, b.created_by FROM bulk_import_rows r JOIN bulk_import_batches b ON b.id = r.batch_id WHERE r.batch_id = ? AND r.state = 'created' AND r.dispatch_attempted_at IS NULL AND b.state = 'dispatching' ORDER BY r.row_no LIMIT 1",
          batchId,
        )
        .toArray()[0]
      if (!row) break
      // Suspended: stop before this row and leave the batch `dispatching`, so `bulkView` nudges it on once active.
      if (await this.suspended(tenantId)) return { issued, held, failed, more: false }
      const r = await this.dispatchShipment(tenantId, row.shipment_slug, row.created_by, Date.now(), platform)
      if (!r.ok && r.error && ["ISSUE_RATE_LIMITED", "KEY_ROTATING", "DISPATCH_IN_PROGRESS", "PICKUP_CHANGED"].includes(r.error.code)) return { issued, held, failed, more: true }
      // Each busy answer is journaled, so the count survives the pause; past the limit the row fails like any other.
      if (!r.ok && r.error?.code === "PROVIDER_BUSY") {
        const busy = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM dispatch_journal WHERE slug = ? AND op = 'create_order' AND error LIKE 'PROVIDER_BUSY:%'", row.shipment_slug).one().n
        if (busy < BULK_BUSY_TRIES) return { issued, held, failed, more: true, busy: true }
      }
      // Suspended or put on hold meanwhile: the row was not tried, so it is not marked as tried.
      if (!r.ok && (r.refused || r.error?.code === "TENANT_SUSPENDED")) return { issued, held, failed, more: false }
      // The account is refused, so every further row would be too: this row and the rest stay unattempted (nothing was
      // created for it) and the batch stays `dispatching`, resumed by the queue after a key heal or by `bulkView`.
      // The reason goes to the row: a refusal on the pickup lookup leaves the INV a draft that says nothing.
      if (!r.ok && r.error && isAccessCode(r.error.code)) {
        sql.exec("UPDATE bulk_import_rows SET dispatch_error = ? WHERE batch_id = ? AND row_no = ?", r.error.message, batchId, row.row_no)
        return { issued, held, failed, more: false, stopped: r.error.code }
      }
      const error = r.ok ? null : (r.error?.message ?? "Gerai sedang diperbarui.")
      this.ctx.storage.transactionSync(() => {
        sql.exec("UPDATE bulk_import_rows SET dispatch_attempted_at = ?, dispatch_error = ? WHERE batch_id = ? AND row_no = ?", Date.now(), error, batchId, row.row_no)
        sql.exec("UPDATE bulk_import_batches SET updated_at = ? WHERE id = ?", Date.now(), batchId)
        // A definitive refusal before anything reached Mengantar (still a draft or failed): the row's API-key cap
        // reservation is given back. Held, in-flight and ambiguous rows keep theirs.
        const st = sql.exec<{ d: string }>("SELECT dispatch_state AS d FROM shipments WHERE slug = ?", row.shipment_slug).toArray()[0]?.d
        if (!r.ok && (st === "draft" || st === "failed")) releaseApiSpend(sql, row.shipment_slug)
      })
      if (r.ok && r.value.awb) issued++
      else if (r.ok) held++
      else failed++
    }
    const left = sql
      .exec<{ bad: number }>(
        "SELECT COUNT(*) AS bad FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug WHERE r.batch_id = ? AND r.state = 'created' AND s.dispatch_state NOT IN ('issued','provider_unpaid_hold','cancelled')",
        batchId,
      )
      .one().bad
    sql.exec("UPDATE bulk_import_batches SET state = ?, updated_at = ? WHERE id = ? AND state = 'dispatching'", left > 0 ? "partially_failed" : "done", Date.now(), batchId)
    return { issued, held, failed, more: false }
  }

  /** One counter payment for the whole batch (spec 01 §2.5): every INV receipt commits, or none does. */
  async bulkPay(tenantId: string, p: { batchId: string; method: unknown; cashReceivedIdr?: unknown; expectedTotalIdr?: unknown; idempotencyKey: string; actorId: string }): Promise<{ ok: true; value: { paid: number; totalIdr: number; changeIdr: number | null; replayed: boolean } } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const now = Date.now()
    try {
      return this.ctx.storage.transactionSync(() => {
        const shiftId = openShiftOf(sql, p.actorId)?.id ?? null
        const r = payBatch(sql, tenantId, { ...p, shiftId }, now)
        if (r.ok && !r.value.replayed) this.audit(tenantId, now, "user", p.actorId, "bulk.pay", { batchId: p.batchId, paid: r.value.paid, total: r.value.totalIdr, shiftId })
        return r
      })
    } catch (e) {
      if (e instanceof BatchPaymentAbort) return { ok: false, error: e.error }
      throw e
    }
  }

  /** `Batalkan yang Belum Terbit`: cancels batch INVs without an AWB (issued ones follow the normal cancel rules). */
  async bulkCancelUnissued(tenantId: string, batchId: string, actorId: string): Promise<{ ok: true; value: { cancelled: number; skipped: number } } | { ok: false; refused?: VaultRefusal; error?: BulkError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const b = readBatch(sql, batchId)
    if (!b) return { ok: false, error: { status: 404, code: "BATCH_NOT_FOUND", message: "Paket Massal tidak ditemukan." } }
    const now = Date.now()
    if (["draft", "checking", "ready"].includes(b.state)) {
      this.ctx.storage.transactionSync(() => {
        sql.exec("UPDATE bulk_import_batches SET state = 'cancelled', updated_at = ? WHERE id = ?", now, batchId)
        this.audit(tenantId, now, "user", actorId, "bulk.cancel", { batchId, cancelled: 0 })
      })
      return { ok: true, value: { cancelled: 0, skipped: 0 } }
    }
    const rows = sql
      .exec<{ slug: string; dispatch_state: string; awb_number: string | null; counter_payment_status: string }>(
        "SELECT s.slug, s.dispatch_state, s.awb_number, s.counter_payment_status FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug WHERE r.batch_id = ? AND r.state = 'created'",
        batchId,
      )
      .toArray()
    let cancelled = 0
    let skipped = 0
    for (const r of rows) {
      if (r.awb_number || !["draft", "failed"].includes(r.dispatch_state)) continue
      if (r.counter_payment_status === "paid") {
        skipped++
        continue
      }
      const c = await this.cancelShipment(tenantId, r.slug, actorId, "Batalkan yang belum terbit (Paket Massal)")
      if (c.ok) cancelled++
      else skipped++
    }
    const open = sql
      .exec<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug WHERE r.batch_id = ? AND r.state = 'created' AND s.dispatch_state != 'cancelled'", batchId)
      .one().n
    // What could not be cancelled (already paid) is left to its own INV page: no later step may issue it after this.
    sql.exec("UPDATE bulk_import_batches SET state = CASE WHEN ?1 = 0 THEN 'cancelled' WHEN ?2 > 0 AND state = 'dispatching' THEN 'partially_failed' ELSE state END, updated_at = ?3 WHERE id = ?4", open, skipped, now, batchId)
    return { ok: true, value: { cancelled, skipped } }
  }

  private trackCache = new Map<string, { at: number; history: Array<{ date: string; status: string | null; category: string | null }> }>()

  /**
   * `Cek Resi` (spec 03 §1.4): INV, AWB or recipient phone of this gerai → shipments with their timeline (provider
   * history read through `GET /order?tracking_id=`, cached 5 min). Nothing found for an AWB-like input = `foreign`.
   */
  async trackLookup(tenantId: string, q: string): Promise<VaultResult<{ kind: "found"; items: TrackItem[] } | { kind: "foreign"; awb: string } | { kind: "none" }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const raw = q.trim()
    const slug = normalizeSlug(raw)
    const phone = normalizePhone08(raw)
    type S = { slug: string; awb_number: string | null; courier_code: string; service_code: string; status: string; dispatch_state: string; true_recipient_json: string | null; created_at: number; issued_at: number | null }
    const cols = "slug, awb_number, courier_code, service_code, status, dispatch_state, true_recipient_json, created_at, issued_at"
    let rows: S[] = []
    if (slug) rows = sql.exec<S>(`SELECT ${cols} FROM shipments WHERE slug = ?`, slug).toArray()
    if (!rows.length && phone) {
      rows = sql
        .exec<S>(`SELECT ${cols} FROM shipments WHERE recipient_contact_id IN (SELECT id FROM recipient_contacts WHERE phone = ?) AND dispatch_state != 'draft' ORDER BY created_at DESC LIMIT 20`, phone)
        .toArray()
    }
    const awb = raw.replace(/\s+/g, "").toUpperCase()
    if (!rows.length && /^[A-Z0-9]{8,30}$/.test(awb)) rows = sql.exec<S>(`SELECT ${cols} FROM shipments WHERE UPPER(awb_number) = ?`, awb).toArray()
    if (!rows.length) return { ok: true, value: !phone && /^[A-Z0-9]{8,30}$/.test(awb) ? { kind: "foreign", awb } : { kind: "none" } }
    const key = rows.length === 1 && rows[0]!.awb_number ? await this.sellerKey(tenantId) : null
    const items: TrackItem[] = []
    for (const r of rows) {
      let history = this.trackCache.get(r.slug)
      let curStatus = r.status
      if (key && r.awb_number && (!history || history.at < Date.now() - 5 * 60_000)) {
        try {
          const o = await publicClient(this.env, key.key, tenantId).getOrder({ trackingId: r.awb_number })
          const polled = readPolledOrder(o, Date.now())
          history = { at: Date.now(), history: polled.entries.map((h) => ({ date: h.date, status: h.text, category: h.category })) }
          this.trackCache.set(r.slug, history)
          // Persist live Mengantar observations into DO SQLite so Cek Resi, Kiriman, INV detail & Contact history stay 100% synced.
          const persisted = await this.recordPolledOrder(tenantId, r.slug, o, polled, Date.now())
          if (persisted.status) curStatus = persisted.status
          if (persisted.changed) await this.armOutbox()
        } catch {
          // Provider down: show local events only.
        }
      }
      const local = sql.exec<{ source: string; raw_category: string | null; mapped_status: string | null; status_text: string | null; event_at: number; event_at_text: string | null }>("SELECT source, raw_category, mapped_status, status_text, event_at, event_at_text FROM shipment_events WHERE slug = ? ORDER BY event_at DESC, recorded_at DESC LIMIT 30", r.slug).toArray()
      const rec = r.true_recipient_json ? (JSON.parse(r.true_recipient_json) as { name?: string; area?: string }) : null
      items.push({ slug: r.slug, awb: r.awb_number, courier: r.courier_code, service: r.service_code, status: curStatus, dispatchState: r.dispatch_state, recipient: rec?.name ?? null, area: rec?.area ?? null, createdAt: r.created_at, history: history?.history ?? null, events: local })
    }
    return { ok: true, value: { kind: "found", items } }
  }

  /**
   * On-demand live Mengantar status & checkpoint sync for one INV (`POST /api/app/shipments/:slug/sync`).
   * Pulls `GET /order`, persists every checkpoint into `shipment_events` (with `status_text`), updates `shipments.status`,
   * and records recipient COD risk outcome on terminal delivery/RTS transitions.
   */
  async syncShipmentStatus(
    tenantId: string,
    slug: string,
    now: number = Date.now(),
  ): Promise<VaultResult<{ synced: boolean; changed: boolean; status: string; eventsAdded: number; syncedAt: number; note?: string } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const s = readShipment(sql, slug)
    if (!s) return { ok: true, value: null }
    if (!s.awb_number && !s.mengantar_order_code) {
      return { ok: true, value: { synced: false, changed: false, status: s.status, eventsAdded: 0, syncedAt: now, note: "Resi belum terbit di Mengantar." } }
    }
    const key = await this.sellerKey(tenantId)
    if (!key) {
      return { ok: true, value: { synced: false, changed: false, status: s.status, eventsAdded: 0, syncedAt: now, note: "Koneksi Mengantar belum aktif atau kunci Mengantar sedang diganti." } }
    }
    try {
      const order = await publicClient(this.env, key.key, tenantId).getOrder(s.awb_number ? { trackingId: s.awb_number } : { orderId: s.mengantar_order_code! })
      const polled = readPolledOrder(order, now)
      this.trackCache.set(slug, { at: now, history: polled.entries.map((h) => ({ date: h.date, status: h.text, category: h.category })) })
      const persisted = await this.recordPolledOrder(tenantId, slug, order, polled, now)
      await this.armOutbox()
      return {
        ok: true,
        value: {
          synced: true,
          changed: persisted.changed,
          status: persisted.status ?? s.status,
          eventsAdded: persisted.recorded,
          syncedAt: now,
          note: polled.entries.length === 0 && !persisted.changed ? "Belum ada kabar baru dari ekspedisi di Mengantar." : undefined,
        },
      }
    } catch {
      return { ok: true, value: { synced: false, changed: false, status: s.status, eventsAdded: 0, syncedAt: now, note: "Mengantar belum bisa dihubungi saat ini. Coba lagi sebentar lagi." } }
    }
  }

  /**
   * `Lihat Bukti Terima` (spec 05 §3): the courier's proof links of one delivered INV, read live. Only a lookup with the
   * order number carries `proofHistory`. The links are personal data: returned to the member who asked, never stored or
   * logged; the audit row names the actor and the INV only.
   */
  async shipmentProof(tenantId: string, slug: string, actorId: string, now: number = Date.now()): Promise<{ ok: true; value: { proofs: ProofLink[] } } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const s = readShipment(this.ctx.storage.sql, slug)
    if (!s) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
    if (s.provider_status !== "delivered") return { ok: false, error: { status: 409, code: "NOT_DELIVERED", message: "Bukti terima hanya ada setelah kiriman terkirim." } }
    if (!s.mengantar_order_code) return { ok: true, value: { proofs: [] } }
    if (!this.allowRate("proof", 20, now)) return { ok: false, error: { status: 429, code: "PROOF_RATE_LIMITED", message: "Terlalu banyak permintaan bukti dalam semenit. Coba lagi sebentar lagi." } }
    const failed = { ok: false as const, error: { status: 502, code: "PROOF_UNAVAILABLE", message: "Bukti belum bisa dimuat." } }
    const key = await this.sellerKey(tenantId)
    if (!key) return failed
    let order: OrderItem | null
    try {
      order = await publicClient(this.env, key.key, tenantId).getOrder({ orderId: s.mengantar_order_code })
    } catch {
      return failed
    }
    // Mengantar sends ISO dates here and WIB minutes in the history.
    const at = (d: string | null) => (d ? (parseJakartaMinute(d) ?? (Number.isFinite(Date.parse(d)) ? Date.parse(d) : null)) : null)
    const proofs = deliveryProofs(order).map((p) => ({ ...p, date: at(p.date) }))
    if (proofs.length) this.audit(tenantId, now, "user", actorId, "shipment.proof_view", { slug })
    return { ok: true, value: { proofs } }
  }

  /**
   * Records one polled order: every dated history entry, then the order's own status when no entry carried it. Keys
   * hold only what the provider sent, so a re-poll adds nothing; an entry first read before its status changed keeps
   * its row, and the new status comes in as its own observation.
   */
  private async recordPolledOrder(
    tenantId: string,
    slug: string,
    order: OrderItem | null,
    polled: PolledOrder,
    now: number,
  ): Promise<{ recorded: number; changed: boolean; status: string | null; pausedWebhook: boolean }> {
    const sql = this.ctx.storage.sql
    const conn = readConnection(sql)
    const cur = polled.current
    // Keyed on the entry's own code, not the category it may borrow, so it stays one row when a newer entry follows.
    const obs = await Promise.all(polled.entries.map(async (h) => ({ ...h, key: await sha256Hex(`poll|${slug}|${h.date}|${h.code ?? ""}|${h.text ?? ""}`) })))
    const currentKey = cur ? await sha256Hex(`poll-order|${slug}|${cur.timeText}|${cur.category}`) : null
    const lossKey = polled.loss ? await sha256Hex(`poll-loss|${slug}|${polled.loss.timeText}|${polled.loss.category}`) : null
    let recorded = 0
    let changed = false
    let latestStatus: string | null = null
    let pausedWebhook = false
    let codTransition: { recipientId: string; outcome: "delivered" | "rts" } | null = null
    this.ctx.storage.transactionSync(() => {
      const before = sql.exec<{ status: string; cod_fee_mode: string | null; recipient_contact_id: string | null }>("SELECT status, cod_fee_mode, recipient_contact_id FROM shipments WHERE slug = ?", slug).toArray()[0]
      const prevTerminal = codOutcomeOf(before?.status ?? null)
      // A webhook can only have missed what happened after it started delivering. The inbox keeps 30 days: after
      // a longer silence it is empty, and the last delivery on record is the safe lower bound.
      const webhookSince = sql.exec<{ t: number | null }>("SELECT MIN(received_at) AS t FROM webhook_inbox").one().t ?? conn?.webhook_last_event_at ?? null
      const observe = (o: { key: string; category: string | null; text: string | null; mapped: ProviderStatus | null; eventAt: number; date: string }, exactTime: boolean) => {
        const r = recordProviderObservation(sql, { slug, eventKey: o.key, source: "poll", rawCategory: o.category, statusText: o.text, mapped: o.mapped, eventAt: o.eventAt, eventAtText: o.date }, now)
        if (r.recorded) recorded++
        if (r.changed) changed = true
        if (r.status) latestStatus = r.status
        // A change the webhook already delivered (same status, sent at or after this scan) is a projection
        // correction (DEC-261), not a missed scan.
        const viaWebhook = () => sql.exec("SELECT 1 FROM shipment_events WHERE slug = ? AND source = 'webhook' AND (raw_category = ? OR mapped_status = ?) AND event_at >= ? LIMIT 1", slug, o.category, o.mapped, o.eventAt).toArray().length > 0
        if (r.changed && exactTime && conn?.webhook_state === "active" && webhookSince !== null && o.eventAt >= webhookSince && o.eventAt < now - 2 * HOUR && !viaWebhook()) pausedWebhook = true
      }
      for (const o of obs) if (o.eventAt !== null && (o.category || o.text)) observe({ ...o, eventAt: o.eventAt }, true)
      const at = readShipment(sql, slug)?.provider_status ?? null
      if (cur && currentKey && at !== cur.mapped && !(cur.mapped === "ready_for_pickup" && at) && sql.exec("SELECT 1 FROM shipment_events WHERE slug = ? AND mapped_status = ? AND event_at >= ? LIMIT 1", slug, cur.mapped, cur.eventAt).toArray().length === 0)
        observe({ key: currentKey, category: cur.category, text: null, mapped: cur.mapped, eventAt: cur.eventAt, date: cur.timeText }, cur.fromHistory)
      // `RETURN IN PROGRESS` and the final `RTS` are the same status here, so the end of a return is kept by its category:
      // claim and weight-appeal deadlines start there (`isReturnFinished`).
      const courier = readShipment(sql, slug)?.courier_code ?? ""
      if (cur && currentKey && isReturnFinished(courier, { mapped: cur.mapped, category: cur.category, text: null }) && sql.exec<{ m: string | null; c: string | null; t: string | null }>("SELECT mapped_status AS m, raw_category AS c, status_text AS t FROM shipment_events WHERE slug = ? AND source != 'local'", slug).toArray().every((e) => !isReturnFinished(courier, { mapped: e.m, category: e.c, text: e.t })))
        observe({ key: currentKey, category: cur.category, text: null, mapped: cur.mapped, eventAt: cur.eventAt, date: cur.timeText }, false)
      // `PARCEL LOST` / `MISSING` change no status, so nothing above kept them; the claim list reads them from the history.
      if (polled.loss && lossKey && sql.exec<{ c: string | null; t: string | null }>("SELECT raw_category AS c, status_text AS t FROM shipment_events WHERE slug = ? AND source != 'local' AND event_at >= ?", slug, polled.loss.eventAt).toArray().every((e) => !isLossReport(e.c, e.t)))
        observe({ key: lossKey, category: polled.loss.category, text: null, mapped: null, eventAt: polled.loss.eventAt, date: polled.loss.timeText }, false)
      // An unknown cancel of an order the courier moved: issued again. A held one gets the AWB this answer carries; one
      // that is not collected yet stays unknown until the operator checks it.
      const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; mengantar_batch_object_id: string | null }) | null
      if (s?.dispatch_state === "cancel_unknown" && !s.awb_number && order?.cnote_no && movedByCourier(s.provider_status)) {
        recordOutcome(sql, slug, "", { kind: "issued", item: order, batchId: s.mengantar_batch_object_id, batchCode: order.batch ?? null }, latestQuote(sql, slug)?.cod_fee_idr ?? 0, now)
        closeUnknownCancel(sql, slug, now)
        this.scheduleFinanceSync(now)
        latestStatus = readShipment(sql, slug)!.status
        changed = true
      } else settleMovedCancel(sql, slug, now)
      if (s?.dispatch_state === "cancel_unknown" && !s.awb_number && order) this.fencePaidBatch(slug, s.mengantar_batch_object_id, order, now)
      sql.exec("UPDATE shipments SET last_polled_at = ? WHERE slug = ?", now, slug)
      if (typeof order?.isReturnAddressDifferent === "boolean") keepReturnAddressFlag(sql, slug, order.isReturnAddressDifferent)
      if (pausedWebhook) sql.exec("UPDATE mengantar_connections SET webhook_state = 'paused'")
      // The bell item sends the owner to their own webhook; on the partner webhook there is nothing for them to fix.
      if (pausedWebhook && !this.partnerWebhook()) raiseWaiting(sql, tenantId, "webhook_inactive", now)
      const afterStatus = latestStatus ?? before?.status ?? null
      const nextTerminal = codOutcomeOf(afterStatus)
      if (!prevTerminal && nextTerminal && before?.recipient_contact_id && before.cod_fee_mode && before.cod_fee_mode !== "none") {
        codTransition = { recipientId: before.recipient_contact_id, outcome: nextTerminal }
      }
    })
    if (codTransition) {
      const t = codTransition as { recipientId: string; outcome: "delivered" | "rts" }
      await this.recordRecipientCodOutcome(tenantId, t.recipientId, t.outcome, now)
    }
    return { recorded, changed, status: latestStatus, pausedWebhook }
  }

  // ---- Printing (TASK-306) ---------------------------------------------------------------------------------------

  /** Print settings for this gerai (default format, unboxing remark). */
  async printSettings(tenantId: string): Promise<VaultResult<{ format: LabelFormat; remark: string }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const r = this.ctx.storage.sql.exec<{ default_label_format: LabelFormat; unboxing_remark_text: string }>("SELECT default_label_format, unboxing_remark_text FROM tenant_settings LIMIT 1").toArray()[0]
    return { ok: true, value: { format: r?.default_label_format ?? "label_10x15_with_stub", remark: r?.unboxing_remark_text ?? "Rekam video saat buka paket untuk klaim" } }
  }

  /**
   * Label data for issued INVs and a print record: the first print sets `first_printed_at`; any later print needs a
   * reason (audited). Shipments without an AWB (unpaid hold, draft, cancelled) are refused per slug, and so is an issued one
   * the courier cancelled: no courier accepts that parcel. Its paid proof stays printable.
   * `proof`: data for the sender's stub/receipt only (visual 05 §4). It needs a paid INV, is never counted
   * as a print and asks no reason; a recorded one leaves an audit row with the actor and the INV.
   */
  async preparePrint(tenantId: string, p: { slugs: string[]; reason?: string; actorId: string; trackingHost: string; record: boolean; proof?: boolean }): Promise<{ ok: true; value: { items: LabelData[]; refused: Array<{ slug: string; code: string; message: string }> } } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (p.slugs.length === 0 || p.slugs.length > 50) return { ok: false, error: { status: 422, code: "BULK_LIMIT", message: "Pilih 1 sampai 50 kiriman untuk dicetak." } }
    const sql = this.ctx.storage.sql
    const record = p.record && !p.proof
    const settings = sql.exec<{ unboxing_remark_text: string }>("SELECT unboxing_remark_text FROM tenant_settings LIMIT 1").toArray()[0]
    const remark = settings?.unboxing_remark_text ?? "Rekam video saat buka paket untuk klaim"
    const now = Date.now()
    const items: LabelData[] = []
    const out: Array<{ slug: string; code: string; message: string }> = []
    const reason = (p.reason ?? "").trim()
    const reprints = p.slugs.filter((slug) => (sql.exec<{ print_count: number }>("SELECT print_count FROM shipments WHERE slug = ?", slug).toArray()[0]?.print_count ?? 0) > 0)
    if (record && reprints.length && (reason.length < 3 || reason.length > 200)) return { ok: false, error: { status: 422, code: "REPRINT_REASON_REQUIRED", message: "Kiriman ini sudah pernah dicetak. Tulis alasan cetak ulang.", fields: { reason: "Wajib untuk cetak ulang." } } }
    this.ctx.storage.transactionSync(() => {
      for (const slug of p.slugs) {
        const s = readShipment(sql, slug) as unknown as Record<string, SqlStorageValue> | null
        if (!s) {
          out.push({ slug, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." })
          continue
        }
        if (s.dispatch_state !== "issued" || !s.awb_number) {
          out.push({ slug, code: "NO_AWB", message: noResi(sql, slug)?.message ?? (s.dispatch_state === "cancelled" ? "Kiriman ini sudah dibatalkan." : "Label hanya bisa dicetak setelah resi terbit.") })
          continue
        }
        if (!p.proof && s.provider_status === "cancelled") {
          out.push({ slug, code: "CANCELLED", message: "Kiriman sudah dibatalkan, resi tidak bisa dicetak." })
          continue
        }
        if (p.proof && s.counter_payment_status !== "paid") {
          out.push({ slug, code: "PROOF_NOT_PAID", message: "Bukti bayar hanya bisa dicetak setelah kiriman ditandai lunas." })
          continue
        }
        const pay = sql.exec<Record<string, SqlStorageValue>>("SELECT * FROM counter_receipts WHERE shipment_slug = ? AND event = 'mark_paid' ORDER BY created_at DESC LIMIT 1", slug).toArray()[0] ?? null
        const reprint = p.proof || Number(s.print_count ?? 0) > 0
        const d = labelDataFrom(s, { quote: (latestQuote(sql, slug) as unknown as Record<string, SqlStorageValue>) ?? null, lastPayment: pay, remark, trackingHost: p.trackingHost, now, reprint })
        if (!d) {
          out.push({ slug, code: "LABEL_DATA_MISSING", message: "Data label belum lengkap." })
          continue
        }
        items.push(d)
        if (record) {
          sql.exec("UPDATE shipments SET print_count = print_count + 1, first_printed_at = COALESCE(first_printed_at, ?), updated_at = ? WHERE slug = ?", now, now, slug)
          if (reprint) this.audit(tenantId, now, "user", p.actorId, "label.reprint", { slug, reason })
        } else if (p.record && p.proof) this.audit(tenantId, now, "user", p.actorId, "label.proof_reprint", { slug })
      }
    })
    return { ok: true, value: { items, refused: out } }
  }

  /**
   * INVs for `Cetak Resi Massal`: issued and not cancelled by the courier, newest first, at most 200 listed; `total` counts every match so the page can
   * say when the list is cut. `pick` (the Kiriman bulk bar) are INVs asked for by name: first, outside filters and cap.
   */
  async printableList(
    tenantId: string,
    f: { status: "belum" | "sudah" | "semua"; courier?: string | null; fromMs?: number | null; toMs?: number | null; pick?: string[] },
  ): Promise<VaultResult<{ items: Array<{ slug: string; awb: string; courier: string; recipient: string; print_count: number; issued_at: number }>; total: number }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const ready = "dispatch_state = 'issued' AND awb_number IS NOT NULL AND COALESCE(provider_status, '') != 'cancelled'"
    const where = [ready]
    const params: SqlStorageValue[] = []
    if (f.status !== "semua") where.push(f.status === "belum" ? "print_count = 0" : "print_count > 0")
    if (f.courier) {
      where.push("courier_code = ?")
      params.push(f.courier)
    }
    if (f.fromMs != null && f.toMs != null) {
      where.push("issued_at >= ? AND issued_at < ?")
      params.push(f.fromMs, f.toMs)
    }
    type R = { slug: string; awb_number: string; courier_code: string; true_recipient_json: string | null; print_count: number; issued_at: number }
    const read = (w: string, limit: number, p: SqlStorageValue[]) => sql.exec<R>(`SELECT slug, awb_number, courier_code, true_recipient_json, print_count, issued_at FROM shipments WHERE ${w} ORDER BY issued_at DESC LIMIT ${limit}`, ...p).toArray()
    const pick = [...new Set(f.pick ?? [])].slice(0, 50)
    const picked = pick.length ? read(`${ready} AND slug IN (${pick.map(() => "?").join(",")})`, 50, pick) : []
    const first = new Set(picked.map((r) => r.slug))
    const rows = [...picked, ...read(where.join(" AND "), 200, params).filter((r) => !first.has(r.slug))]
    const total = sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments WHERE ${where.join(" AND ")}`, ...params).one().c
    return { ok: true, value: { total, items: rows.map((r) => ({ slug: r.slug, awb: r.awb_number, courier: r.courier_code, recipient: r.true_recipient_json ? (JSON.parse(r.true_recipient_json) as { name: string }).name : "—", print_count: r.print_count, issued_at: r.issued_at })) } }
  }

  // ---- Masking (TASK-305) -----------------------------------------------------------------------------------------

  async maskingState(tenantId: string, platform: Platform): Promise<VaultResult<ReturnType<typeof maskingState>>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: maskingState(this.ctx.storage.sql, platform, Date.now()) }
  }

  async maskingSettings(tenantId: string, platform: Platform): Promise<VaultResult<ReturnType<typeof readSettings>>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: readSettings(this.ctx.storage.sql, platform) }
  }

  async saveMaskingSettings(tenantId: string, input: SettingsInput, actorId: string): Promise<{ ok: true } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const now = Date.now()
    const r = this.ctx.storage.transactionSync(() => {
      const w = writeSettings(this.ctx.storage.sql, tenantId, input, actorId, now)
      if (w.ok && input.dropshipperRetry === true) this.audit(tenantId, now, "user", actorId, "masking.dropshipper_retry", {})
      else if (w.ok) this.audit(tenantId, now, "user", actorId, "masking.settings_saved", { offered: input.offered === true, presets: input.presetsEnabled, defaultPreset: input.defaultPreset })
      return w
    })
    return r.ok ? { ok: true } : { ok: false, error: { status: 422, code: "INVALID_SETTINGS", message: r.message, fields: { [r.field]: r.message } } }
  }

  /** `Lihat Pengirim Asli` on an issued masked INV: reason required, audit row `true_sender_reveal` (ADR-0005). */
  async revealTrueSender(tenantId: string, slug: string, actorId: string, reason: string): Promise<{ ok: true; value: { name: string; phone: string; brand: string | null } } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const r = reason.trim()
    if (r.length < 5 || r.length > 200) return { ok: false, error: { status: 422, code: "REASON_REQUIRED", message: "Tulis alasan membuka data pengirim asli.", fields: { reason: "Wajib diisi (min. 5 huruf)." } } }
    const s = this.ctx.storage.sql.exec<{ true_sender_json: string | null; mask_preset: string }>("SELECT true_sender_json, mask_preset FROM shipments WHERE slug = ?", slug).toArray()[0]
    if (!s?.true_sender_json) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan atau belum diterbitkan." } }
    const t = JSON.parse(s.true_sender_json) as { name: string; phone: string; brand: string | null }
    this.audit(tenantId, Date.now(), "user", actorId, "true_sender_reveal", { slug, reason: r, preset: s.mask_preset })
    return { ok: true, value: { name: t.name, phone: t.phone, brand: t.brand ?? null } }
  }

  // ---- Courier preferences (TASK-206) --------------------------------------------------------------------------------

  async courierPrefs(tenantId: string): Promise<VaultResult<CourierPrefRow[]>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: this.ctx.storage.sql.exec<CourierPrefRow>("SELECT courier_code, enabled, pickup_mode, updated_at, cod_blocked_at, cod_blocked_status, cod_delivered_rate FROM tenant_courier_prefs").toArray() }
  }

  /** Upserts one courier preference (validated by the caller against the catalog) with a tenant audit row. */
  async setCourierPref(
    tenantId: string,
    p: { courierCode: string; enabled?: boolean; pickupMode?: "scheduled_pickup" | "drop_off_only"; defaultMode: "scheduled_pickup" | "drop_off_only"; actorId: string },
  ): Promise<VaultResult<CourierPrefRow[]>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const now = Date.now()
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql
      const cur = sql.exec<{ enabled: number; pickup_mode: string }>("SELECT enabled, pickup_mode FROM tenant_courier_prefs WHERE courier_code = ?", p.courierCode).toArray()[0]
      const enabled = p.enabled === undefined ? (cur?.enabled ?? 1) : p.enabled ? 1 : 0
      const mode = p.pickupMode ?? cur?.pickup_mode ?? p.defaultMode
      sql.exec(
        `INSERT INTO tenant_courier_prefs (tenant_id, courier_code, enabled, pickup_mode, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id, courier_code) DO UPDATE SET enabled = excluded.enabled, pickup_mode = excluded.pickup_mode, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        tenantId,
        p.courierCode,
        enabled,
        mode,
        now,
        p.actorId,
      )
      this.audit(tenantId, now, "user", p.actorId, "courier.preference_changed", { courierCode: p.courierCode, enabled: enabled === 1, pickupMode: mode })
    })
    return this.courierPrefs(tenantId)
  }

  /** `Jam jemput utama` (Pengaturan › Ekspedisi Aktif): the preferred scheduled-pickup hour, null = the earliest slot. */
  async pickupHour(tenantId: string): Promise<VaultResult<number | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: pickupHour(this.ctx.storage.sql) }
  }

  /** Validated by the caller (10–18 or null); an audit row only when it changes. Issued parcels keep their slot. */
  async setPickupHour(tenantId: string, actorId: string, hour: number | null): Promise<VaultResult<number | null>> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    const now = Date.now()
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql
      const before = pickupHour(sql)
      if (before === hour) return
      sql.exec("INSERT INTO tenant_settings (tenant_id, updated_at) VALUES (?, ?) ON CONFLICT(tenant_id) DO NOTHING", tenantId, now)
      sql.exec("UPDATE tenant_settings SET pickup_hour = ?, updated_at = ?, updated_by = ?", hour, now, actorId)
      this.audit(tenantId, now, "user", actorId, "settings.pickup_hour_changed", { before, after: hour })
    })
    return { ok: true, value: hour }
  }

  // ---- Seller key rotation fence (TASK-205, ADR-0004 §5) ----------------------------------------------------------

  /** Step 1: bump `key_version` and fence BEFORE Partner `regenerate`. Refuses while a rotation is unresolved. */
  async beginKeyRotation(tenantId: string, meta: { actorId: string; reason: string; now: number }): Promise<{ ok: true; value: { sellerId: string; keyVersion: number } } | { ok: false; refused: VaultRefusal | "ROTATION_IN_PROGRESS" | "NO_SELLER" }> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    const row = readConnection(this.ctx.storage.sql)
    if (!row?.seller_id || !row.encrypted_api_key) return { ok: false, refused: "NO_SELLER" }
    if (row.rotation_state !== "idle") return { ok: false, refused: "ROTATION_IN_PROGRESS" }
    const keyVersion = row.key_version + 1
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("UPDATE mengantar_connections SET key_version = ?, rotation_state = 'in_flight', rotation_started_at = ?, updated_at = ?", keyVersion, meta.now, meta.now)
      this.audit(tenantId, meta.now, "user", meta.actorId, "mengantar.key_rotation_started", { keyVersion, reason: meta.reason })
      // If the Worker dies before recording the outcome, the object reads the key back by itself.
      setTimer(this.ctx.storage.sql, "key_rotation_check", meta.now + ROTATION_STALE_MS + 1000, "earliest")
    })
    await this.armOutbox()
    return { ok: true, value: { sellerId: row.seller_id, keyVersion } }
  }

  /** Mengantar answered with an error: the old key is still valid; lift the fence (the version stays bumped). */
  async abortKeyRotation(tenantId: string, keyVersion: number, code: string): Promise<VaultResult<boolean>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const now = Date.now()
    let changed = false
    this.ctx.storage.transactionSync(() => {
      changed = this.ctx.storage.sql.exec("UPDATE mengantar_connections SET rotation_state = 'idle', rotation_started_at = NULL, updated_at = ? WHERE key_version = ? AND rotation_state = 'in_flight' RETURNING tenant_id", now, keyVersion).toArray().length > 0
      if (changed) this.ctx.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'key_rotation_check'")
      if (changed) this.audit(tenantId, now, "system", null, "mengantar.key_rotation_failed", { keyVersion, code })
    })
    return { ok: true, value: changed }
  }

  /** Lost response: stay fenced; only a key read-back (never another regenerate) can resolve it. */
  async markKeyRotationUnknown(tenantId: string, keyVersion: number, reason: string): Promise<VaultResult<boolean>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const now = Date.now()
    let changed = false
    this.ctx.storage.transactionSync(() => {
      changed = this.ctx.storage.sql.exec("UPDATE mengantar_connections SET rotation_state = 'unknown', updated_at = ? WHERE key_version = ? AND rotation_state = 'in_flight' RETURNING tenant_id", now, keyVersion).toArray().length > 0
      if (changed) this.audit(tenantId, now, "system", null, "mengantar.key_rotation_unknown", { keyVersion, reason })
      if (changed) setTimer(this.ctx.storage.sql, "key_rotation_check", now + 60_000, "earliest")
    })
    await this.armOutbox()
    return { ok: true, value: changed }
  }

  /** A rotation that needs a read-back: `unknown`, or `in_flight` for over 5 minutes (the Worker died mid-call). */
  async pendingKeyRotation(tenantId: string, now: number = Date.now()): Promise<VaultResult<{ sellerId: string; keyVersion: number; state: "in_flight" | "unknown" } | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const row = readConnection(this.ctx.storage.sql)
    if (!row?.seller_id || row.rotation_state === "idle") return { ok: true, value: null }
    if (row.rotation_state === "in_flight" && now - (row.rotation_started_at ?? now) < ROTATION_STALE_MS) return { ok: true, value: null }
    return { ok: true, value: { sellerId: row.seller_id, keyVersion: row.key_version, state: row.rotation_state } }
  }

  /**
   * Step 2: store the new key and (when Mengantar returned one) the new callback secret and a new webhook path token,
   * atomically, only for the fenced `keyVersion`. The previous token keeps verifying for 24 h.
   */
  async completeKeyRotation(
    tenantId: string,
    keyVersion: number,
    /** `callbackSecret`: a string is stored, null means there is none to verify with, absent leaves the webhook as it is. */
    next: { apiKey: string; callbackSecret?: string | null; readBack?: boolean },
    now: number = Date.now(),
  ): Promise<{ ok: true; value: { routes: { token: string; keyVersion: number; previous: string | null }; webhookSecretReset: boolean } } | { ok: false; refused: VaultRefusal | "STALE_KEY_VERSION" }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const row = readConnection(this.ctx.storage.sql)
    if (!row || row.key_version !== keyVersion || row.rotation_state === "idle") return { ok: false, refused: "STALE_KEY_VERSION" }
    const encKey = await encryptString(this.env.KEK_SECRET, next.apiKey, `seller-key:${tenantId}`)
    const encSecret = next.callbackSecret ? await encryptString(this.env.KEK_SECRET, next.callbackSecret, `webhook-secret:${tenantId}`) : null
    const oldKey = row.encrypted_api_key ? await decryptString(this.env.KEK_SECRET, row.encrypted_api_key, `seller-key:${tenantId}`) : null
    const keyChanged = oldKey !== next.apiKey
    let token = row.webhook_path_token
    let previous: string | null = null
    let webhookSecretReset = false
    const partnerWebhook = this.partnerWebhook()
    const stale = this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql
      // Re-check inside the transaction (the awaits above could interleave with another call): a refusal, not a throw.
      const cur = readConnection(sql)
      if (!cur || cur.key_version !== keyVersion || cur.rotation_state === "idle") return true
      if (partnerWebhook) {
        // The partner webhook and its secret do not change with a seller key: the state stays, and a new secret of the
        // gerai's own (unused) webhook is only kept for the day it is needed.
        if (encSecret) {
          token ??= newPathToken()
          sql.exec("UPDATE mengantar_connections SET webhook_path_token = ?, encrypted_webhook_secret = ?", token, encSecret)
        }
      } else if (encSecret && !row.webhook_path_token) {
        // No webhook URL yet: keep the rotated secret (it cannot be read back later) under a fresh path token.
        token = newPathToken()
        sql.exec("UPDATE mengantar_connections SET webhook_path_token = ?, encrypted_webhook_secret = ?, webhook_state = 'awaiting_seller_setup'", token, encSecret)
      } else if (encSecret && row.webhook_path_token) {
        previous = row.webhook_path_token
        token = newPathToken()
        sql.exec(
          `UPDATE mengantar_connections SET previous_webhook_path_token = webhook_path_token, encrypted_previous_webhook_secret = encrypted_webhook_secret,
             previous_token_expires_at = ?, webhook_path_token = ?, encrypted_webhook_secret = ?, webhook_state = 'awaiting_seller_setup'`,
          now + 24 * HOUR,
          token,
          encSecret,
        )
        setTimer(sql, "inbox_sweep", now + 24 * HOUR, "earliest")
      } else if (next.readBack && keyChanged && cur.webhook_state === "active") {
        // The callback secret rotated with the key but its value is unknown here (read-back path).
        sql.exec("UPDATE mengantar_connections SET webhook_state = 'secret_mismatch'")
        webhookSecretReset = true
      } else if (!next.readBack && next.callbackSecret === null && cur.webhook_state === "active") {
        // No secret to verify with and none to copy: polling takes over.
        sql.exec("UPDATE mengantar_connections SET webhook_state = 'awaiting_seller_setup'")
      }
      sql.exec("UPDATE mengantar_connections SET encrypted_api_key = ?, rotation_state = 'idle', rotation_started_at = NULL, updated_at = ?", encKey, now)
      sql.exec("DELETE FROM vault_timers WHERE name = 'key_rotation_check'")
      // Webhooks are not trusted until proven again: fall back to the hourly polling floor meanwhile.
      if (readConnection(sql)?.webhook_state !== "active" && pollCandidates(sql, 1).length > 0) setTimer(sql, "status_poll", now + POLL_INTERVAL_INACTIVE_MS, "earliest")
      this.audit(tenantId, now, "system", null, "mengantar.key_rotated", { keyVersion, readBack: !!next.readBack, keyChanged, webhookUrlRotated: previous !== null, secretKnown: !!encSecret })
      return false
    })
    if (stale) return { ok: false, refused: "STALE_KEY_VERSION" }
    await this.armAlarm()
    return { ok: true, value: { routes: { token: token ?? "", keyVersion, previous }, webhookSecretReset } }
  }

  /**
   * Read-back after an unknown outcome or a crash mid-rotation: `POST /sellers/api-key`, never `regenerate`.
   * Stores whatever key Mengantar reports as current under the fenced version. Safe to repeat.
   * Stops retrying immediately on terminal provider refusals (`SELLER_DEACTIVATED`, `API_KEY_DISABLED`, `SELLER_NOT_FOUND`).
   */
  async resolveKeyRotation(tenantId: string, now: number = Date.now()): Promise<VaultResult<{ state: "rotated" | "unknown" | "failed" | "none"; keyVersion: number | null; code: string | null; webhookSecretReset?: boolean }>> {
    const pending = await this.pendingKeyRotation(tenantId, now)
    if (!pending.ok) return pending
    if (!pending.value) return { ok: true, value: { state: "none", keyVersion: null, code: null } }
    const { sellerId, keyVersion } = pending.value
    // The global Partner budget (60/min) covers read-backs too: when refused, keep the fence and look again later.
    const q = await quotaFor(this.env).reserve("call", now)
    if (!q.ok) {
      setTimer(this.ctx.storage.sql, "key_rotation_check", now + Math.max(60, q.retryAfterSeconds ?? 60) * 1000)
      await this.armOutbox()
      return { ok: true, value: { state: "unknown", keyVersion, code: "RATE_LIMITED" } }
    }
    const key = await (await resolvePartnerClient(this.env)).apiKey(sellerId)
    if (key.kind !== "ok") {
      const code = key.kind === "error" || key.kind === "relay_refused" ? key.code : key.reason
      if (key.kind === "error" && (code === "SELLER_DEACTIVATED" || code === "API_KEY_DISABLED" || code === "SELLER_NOT_FOUND")) {
        const restricted = code === "SELLER_DEACTIVATED" || code === "API_KEY_DISABLED"
        // Another read-back (alarm, console) may have finished this rotation meanwhile: then this refusal is old.
        const stale = this.ctx.storage.transactionSync(() => {
          const cur = readConnection(this.ctx.storage.sql)
          if (!cur || cur.key_version !== keyVersion || cur.rotation_state === "idle") return true
          this.ctx.storage.sql.exec(
            restricted
              ? "UPDATE mengantar_connections SET rotation_state = 'idle', rotation_started_at = NULL, onboarding_state = 'provider_restricted', updated_at = ? WHERE key_version = ?"
              : "UPDATE mengantar_connections SET rotation_state = 'idle', rotation_started_at = NULL, updated_at = ? WHERE key_version = ?",
            now,
            keyVersion,
          )
          this.ctx.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'key_rotation_check'")
          this.audit(tenantId, now, "system", null, "mengantar.key_rotation_failed", { keyVersion, code, terminal: true })
          return false
        })
        if (stale) return { ok: true, value: { state: "unknown", keyVersion, code: "STALE_KEY_VERSION" } }
        if (restricted) this.scheduleFinanceSync(now)
        await this.armAlarm()
        return { ok: true, value: { state: "failed", keyVersion, code } }
      }
      // A refusal of the platform itself lasts until someone repairs it: ask less often.
      setTimer(this.ctx.storage.sql, "key_rotation_check", now + (isPlatformRefusal(code) ? HOUR : 15 * 60_000))
      await this.armOutbox()
      return { ok: true, value: { state: "unknown", keyVersion, code } }
    }
    const done = await this.completeKeyRotation(tenantId, keyVersion, { apiKey: key.data.apiKey, callbackSecret: null, readBack: true }, now)
    if (!done.ok) return { ok: true, value: { state: "unknown", keyVersion, code: done.refused } }
    return { ok: true, value: { state: "rotated", keyVersion, code: null, webhookSecretReset: done.value.webhookSecretReset } }
  }

  /**
   * Non-rotating key read-back sync: when a Partner-registered seller regenerated their own key inside Mengantar
   * Seller Web, store the fetched current key without calling `regenerate`. If the key changed while webhooks were
   * active, transition webhook state to `secret_mismatch` because Mengantar replaces the Webhook Secret on key change
   * (not on the partner webhook: its secret is the platform's and stays).
   * `reconnect` (Super Admin only): Mengantar answered with a key for a `provider_restricted` gerai, so it is `connected`
   * again; the seller id is recorded when the restriction came before one was stored.
   */
  async syncSellerKeyFromPartner(
    tenantId: string,
    input: { apiKey: string; sellerId: string; expectedKeyVersion: number; reconnect?: boolean; actorId: string; actorType: "user" | "super_admin" | "system"; reason: string; now: number },
  ): Promise<{ ok: true; value: { changed: boolean; keyVersion: number; webhookSecretReset: boolean } } | { ok: false; refused: VaultRefusal | "NO_SELLER" | "KEY_ROTATING" }> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const who = input.actorType === "system" ? "system" : "user"
    const whoId = input.actorType === "system" ? null : input.actorId
    const row = readConnection(this.ctx.storage.sql)
    const reconnect = input.reconnect === true && row?.onboarding_state === "provider_restricted"
    if (!row || (!reconnect && (!row.seller_id || row.onboarding_state !== "connected"))) return { ok: false, refused: "NO_SELLER" }
    // The row this answer belongs to; checked again inside the write.
    const same = (c: typeof row | null) =>
      !!c && c.rotation_state === "idle" && c.key_version === input.expectedKeyVersion && c.onboarding_state === row.onboarding_state && (c.seller_id === input.sellerId || (reconnect && !c.seller_id))
    if (!same(row)) return { ok: false, refused: "KEY_ROTATING" }
    const markConnected = (sql: SqlStorage) => {
      // A reconnect always gets a new `key_version`, the same key included: a refusal Mengantar gave before it then
      // fails the `expect` fence of `recordOnboarding` instead of restricting the gerai again.
      if (reconnect) sql.exec("UPDATE mengantar_connections SET onboarding_state = 'connected', key_version = key_version + 1, seller_id = ?, external_user_id = ?, updated_at = ?", input.sellerId, tenantId, input.now)
    }
    const oldKey = row.encrypted_api_key ? await decryptString(this.env.KEK_SECRET, row.encrypted_api_key, `seller-key:${tenantId}`) : null
    if (oldKey === input.apiKey) {
      if (!same(readConnection(this.ctx.storage.sql))) return { ok: false, refused: "KEY_ROTATING" }
      markConnected(this.ctx.storage.sql)
      const keyVersion = row.key_version + (reconnect ? 1 : 0)
      this.audit(tenantId, input.now, who, whoId, "mengantar.key_synced_from_partner", {
        changed: false,
        ...(reconnect ? { reconnected: true } : {}),
        keyVersion,
        initiatedBy: input.actorType,
        reason: input.reason,
      })
      return { ok: true, value: { changed: false, keyVersion, webhookSecretReset: false } }
    }
    const encKey = await encryptString(this.env.KEK_SECRET, input.apiKey, `seller-key:${tenantId}`)
    let result: { changed: boolean; keyVersion: number; webhookSecretReset: boolean } | null = null
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql
      const cur = readConnection(sql)
      if (!cur || !same(cur)) return
      markConnected(sql)
      const nextVersion = cur.key_version + 1
      const wasActive = cur.webhook_state === "active" && !this.partnerWebhook()
      sql.exec(
        wasActive
          ? "UPDATE mengantar_connections SET encrypted_api_key = ?, key_version = ?, webhook_state = 'secret_mismatch', updated_at = ?"
          : "UPDATE mengantar_connections SET encrypted_api_key = ?, key_version = ?, updated_at = ?",
        encKey,
        nextVersion,
        input.now,
      )
      if (wasActive && pollCandidates(sql, 1).length > 0) setTimer(sql, "status_poll", input.now + POLL_INTERVAL_INACTIVE_MS, "earliest")
      this.audit(tenantId, input.now, who, whoId, "mengantar.key_synced_from_partner", {
        changed: true,
        ...(reconnect ? { reconnected: true } : {}),
        keyVersion: nextVersion,
        webhookSecretReset: wasActive,
        initiatedBy: input.actorType,
        reason: input.reason,
      })
      result = { changed: true, keyVersion: nextVersion, webhookSecretReset: wasActive }
    })
    if (!result) return { ok: false, refused: "KEY_ROTATING" }
    await this.armAlarm()
    return { ok: true, value: result }
  }

  /**
   * Dispatch fence for feature code (TASK-304): the key and version to use for one Mengantar call, or a refusal while
   * a rotation is unresolved. Callers re-check with `keyVersionCurrent` before recording the outcome. `forExisting`: the
   * call only reads or cancels an order Mengantar already has, which a restricted seller may still do.
   */
  protected async keyForDispatch(tenantId: string, forExisting = false): Promise<{ ok: true; key: string; version: number } | { ok: false; refused: "KEY_ROTATING" | "NO_KEY" | "KEY_REJECTED" }> {
    const row = readConnection(this.ctx.storage.sql)
    if (!row?.encrypted_api_key) return { ok: false, refused: "NO_KEY" }
    if (!forExisting && this.restricted()) return { ok: false, refused: "KEY_REJECTED" }
    if (row.rotation_state !== "idle") return { ok: false, refused: "KEY_ROTATING" }
    const k = await this.sellerKey(tenantId)
    return k ? { ok: true, key: k.key, version: k.version } : { ok: false, refused: "KEY_ROTATING" }
  }

  protected keyVersionCurrent(version: number): boolean {
    const row = readConnection(this.ctx.storage.sql)
    return !!row && row.rotation_state === "idle" && row.key_version === version
  }

  // ---- Operator health (TASK-602, OBSERVABILITY.md) --------------------------------------------------------------

  /** Read-only counts for the 5-minute operator checks; no PII, no ids beyond this tenant. */
  async healthSnapshot(tenantId: string, now: number = Date.now()): Promise<VaultResult<HealthSnapshot>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const one = <T extends Record<string, SqlStorageValue>>(q: string, ...a: SqlStorageValue[]) => sql.exec<T>(q, ...a).one()
    const inbox = one<{ t: number | null }>("SELECT MIN(received_at) AS t FROM webhook_inbox WHERE state = 'received'")
    const win = now - 30 * 60_000
    const issues = one<{ total: number; recon: number }>(
      "SELECT COUNT(*) AS total, COALESCE(SUM(state = 'unknown' OR (state = 'in_flight' AND updated_at < ?)), 0) AS recon FROM dispatch_journal WHERE op = 'create_order' AND created_at >= ?",
      now - 5 * 60_000,
      win,
    )
    const recent = sql.exec<{ state: string; created_at: number; error: string | null }>("SELECT state, created_at, error FROM dispatch_journal WHERE op = 'create_order' ORDER BY created_at DESC LIMIT 5").toArray()
    // A streak counts only while it is current (newest attempt within 30 min): an old one never re-pages.
    const recentStates = recent.length && recent[0]!.created_at >= now - 30 * 60_000 ? recent.map((r) => r.state) : []
    const failedStreak = recentStates.length === 5 && recentStates.every((x) => x === "failed")
    const fin = one<{ ok: number | null; run: number | null }>("SELECT last_ok_at AS ok, last_run_at AS run FROM finance_sync_state WHERE id = 1")
    const connRow = sql.exec<{ s: string; t: number | null }>("SELECT onboarding_state AS s, updated_at AS t FROM mengantar_connections LIMIT 1").toArray()[0]
    const conn = connRow?.s ?? "not_connected"
    const connectedAt = connRow?.t ?? null
    const lastHour = one<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE issued_at >= ?", now - 3600_000).n
    const week = one<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE issued_at >= ? AND issued_at < ?", now - 7 * 86_400_000 - 3600_000, now - 3600_000).n
    return {
      ok: true,
      value: {
        oldestInboxAgeMs: inbox.t === null ? null : now - inbox.t,
        issues30m: issues.total,
        reconciliation30m: issues.recon,
        failedStreak,
        lastIssueError: failedStreak && recent[0]!.error ? redactString(recent[0]!.error).slice(0, 200) : null,
        // Never synced: measured from when the connection was made (a dead finance queue still alerts after 60 min).
        financeLastOkAgeMs: fin.ok !== null ? now - fin.ok : connectedAt !== null ? now - connectedAt : null,
        financeEverRan: fin.run !== null,
        connected: conn === "connected" || conn === "byok_connected",
        issuesLastHour: lastHour,
        issuesBaselineHourly: week / (7 * 24),
        stuckBatches: stuckBatches(sql, now),
      },
    }
  }

  /**
   * Counts for the owner's `Status Operasional` page (DEC-244): stuck shipments, open finance discrepancies, finance
   * sync state and print-setting review. No PII, no money amounts; the role guard sits on the route.
   */
  async statusCounts(tenantId: string): Promise<VaultResult<{ reconciliationNeeded: number; unpaidHold: number; failed24h: number; discrepancies: number; financeLastOkAt: number | null; financeLastRunAt: number | null; financeLastError: string | null; printFormat: string | null; outletReady: boolean; hasCoordinates: boolean }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const one = <T extends Record<string, SqlStorageValue>>(q: string, ...a: SqlStorageValue[]) => sql.exec<T>(q, ...a).one()
    const ship = one<{ recon: number; hold: number; failed: number }>(
      "SELECT COALESCE(SUM(dispatch_state = 'reconciliation_needed'), 0) AS recon, COALESCE(SUM(dispatch_state = 'provider_unpaid_hold'), 0) AS hold, COALESCE(SUM(dispatch_state = 'failed' AND updated_at >= ?), 0) AS failed FROM shipments",
      Date.now() - 24 * 3600_000,
    )
    const disc = one<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE resolved_at IS NULL").n
    const fin = sql.exec<{ ok: number | null; run: number | null; err: string | null }>("SELECT last_ok_at AS ok, last_run_at AS run, last_error AS err FROM finance_sync_state WHERE id = 1").toArray()[0]
    const print = sql.exec<{ f: string | null }>("SELECT default_label_format AS f FROM tenant_settings LIMIT 1").toArray()[0]
    const o = sql.exec<{ area: string | null; street: string | null; lat: number | null; lng: number | null }>("SELECT mengantar_area_id AS area, street_address AS street, latitude AS lat, longitude AS lng FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
    return {
      ok: true,
      value: {
        reconciliationNeeded: ship.recon,
        unpaidHold: ship.hold,
        failed24h: ship.failed,
        discrepancies: disc,
        financeLastOkAt: fin?.ok ?? null,
        financeLastRunAt: fin?.run ?? null,
        financeLastError: fin?.err ?? null,
        printFormat: print?.f ?? null,
        outletReady: !!(o?.area && o.street),
        hasCoordinates: o?.lat != null && o?.lng != null,
      },
    }
  }

  /**
   * Super Admin `Kondisi per Gerai`: the facts of the operator checks and of `Status Operasional` for one gerai. Read-only,
   * no refusal text (provider text can hold an amount), no amount, no INV and no upstream call.
   */
  async consoleHealth(tenantId: string, now: number = Date.now()): Promise<VaultResult<ConsoleHealth>> {
    const health = await this.healthSnapshot(tenantId, now)
    const counts = await this.statusCounts(tenantId)
    const tickets = await this.ticketCounts(tenantId)
    if (!health.ok) return health
    if (!counts.ok) return counts
    if (!tickets.ok) return tickets
    const { oldestInboxAgeMs, failedStreak, stuckBatches, connected, financeLastOkAgeMs } = health.value
    const code = counts.value.financeLastError
    return {
      ok: true,
      value: {
        connected,
        financeOkAt: counts.value.financeLastOkAt,
        financeSince: financeLastOkAgeMs === null ? null : now - financeLastOkAgeMs,
        financeError: code === null ? null : /^[A-Z][A-Z0-9_]{1,39}$/.test(code) ? code : "OTHER",
        oldestInboxAt: oldestInboxAgeMs === null ? null : now - oldestInboxAgeMs,
        failedStreak,
        stuckBatches,
        discrepancies: counts.value.discrepancies,
        ticketsReplied: tickets.value.perlu_dibalas,
        ticketsReadAt: tickets.value.syncedAt,
        claimsDue: this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipment_claims WHERE status = 'draft' AND deadline_at > ? AND deadline_at <= ?", now, now + CLAIM_DUE_MS).one().n,
      },
    }
  }

  // ---- Backups (TASK-603, ADR-0006 §7) --------------------------------------------------------------------------

  /**
   * Daily logical export to R2; skipped when today's (WIB) file is there and was read back; prunes files older than 35
   * days. A second call while one runs gets the same answer. Throws when no whole, verified file could be written.
   */
  async exportBackup(tenantId: string, now: number = Date.now()): Promise<{ ok: true; value: BackupSummary & { skipped: boolean } } | { ok: false; refused: VaultRefusal }> {
    const bound = this.tenantId()
    if (bound !== tenantId) return { ok: false, refused: bound ? "TENANT_MISMATCH" : "TENANT_NOT_PROVISIONED" }
    this.exporting ??= this.dailyExport(tenantId, now).finally(() => (this.exporting = null))
    return { ok: true, value: await this.exporting }
  }
  private exporting: Promise<BackupSummary & { skipped: boolean }> | null = null

  private async dailyExport(tenantId: string, now: number): Promise<BackupSummary & { skipped: boolean }> {
    const key = backupKey(tenantId, wibDayOf(now))
    const prefix = `t/${tenantId}/backup/`
    const cutoff = backupKey(tenantId, wibDayOf(now - BACKUP_KEEP_DAYS * 86_400_000))
    const skipped = { key, bytes: 0, tables: 0, rows: 0, checksum: "", skipped: true }
    const existing: string[] = []
    let cursor: string | undefined
    do {
      const page = await this.env.BUCKET.list({ prefix, cursor })
      existing.push(...page.objects.map((o) => o.key))
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor)
    // On hold for a restore: the verified snapshot is the copy of record, and this one would hold half-repaired data.
    if (await this.onHold(tenantId)) return skipped
    const kv = this.ctx.storage.kv
    // Written but never read back (this object stopped in between): checked now, and written again when it is damaged.
    if (existing.includes(key) && (kv.get("backup_verified") === key || (await this.verifyExport(tenantId, key)))) {
      if (kv.get("backup_verified") !== key) kv.put("backup_verified", key)
      return skipped
    }
    // Phone lookups are cached for 24 h; rows expired for 30 days go before the daily export, bounded per run. An object
    // not yet migrated to tenant 0023 has no such table and must still be backed up.
    if (readSchemaState(this.ctx.storage).version >= 23) this.ctx.storage.sql.exec("DELETE FROM receiver_score_cache WHERE phone IN (SELECT phone FROM receiver_score_cache WHERE fetched_at < ? LIMIT 5000)", now - RECEIVER_SCORE_TTL_MS - 30 * 86_400_000)
    const summary = await this.writeExport(tenantId, key, now, () => this.holdId() !== null)
    if (!summary) return skipped
    if (!(await this.verifyExport(tenantId, key, summary.checksum))) throw new Error("BACKUP_UNVERIFIED")
    kv.put("backup_verified", key)
    // Old exports go only after today's is safely written.
    const stale = existing.filter((k) => k < cutoff)
    if (stale.length) await this.env.BUCKET.delete(stale)
    return { ...summary, skipped: false }
  }

  /**
   * Every table of this object as one file in R2 (daily export and pre-restore snapshot), read in pieces. A write by
   * the gerai in between starts it over, so the file is always one moment. `null`: `abandon` said to stop.
   */
  private async writeExport(tenantId: string, key: string, now: number, abandon: () => boolean = () => false): Promise<BackupSummary | null> {
    const sql = this.ctx.storage.sql
    for (let attempt = 1; ; attempt++) {
      if (abandon()) return null
      try {
        return { key, ...(await writeBackup(this.env.BUCKET, key, { tenantId, schemaVersion: readSchemaState(this.ctx.storage).version, exportedAt: now, ddl: schemaDdl(sql) }, sql, this.exportChunk)) }
      } catch (err) {
        if (!(err instanceof ContentMoved) || attempt >= 5) throw err
      }
    }
  }
  /** Tests make a small gerai take many pieces. */
  private exportChunk: number | undefined = undefined

  /** Reads a file back from R2: whole, of this gerai and, when given, with `checksum`. */
  private async verifyExport(tenantId: string, key: string, checksum?: string): Promise<boolean> {
    const obj = await this.env.BUCKET.get(key)
    if (!obj) return false
    // A daily file of format 1 was written before the read-back existed and is taken as it is, as then.
    if (obj.customMetadata?.format === BACKUP_FORMAT) {
      await obj.body.cancel()
      return obj.customMetadata.tenant === tenantId
    }
    try {
      const b = await readBackup(obj.body)
      return b.tenantId === tenantId && (checksum === undefined || b.checksum === checksum)
    } catch (err) {
      if (err instanceof BackupDamaged) return false
      throw err
    }
  }

  /** What this object holds now, as the kind of checksum `like` is. No two are equal while the object keeps changing. */
  private async liveChecksum(like: string | null): Promise<string> {
    const sql = this.ctx.storage.sql
    // A restore that was opened by the version before format 2.
    if (like !== null && !like.startsWith("v2:")) return checksumOf(dumpTables(sql)) // lazy: grows with the gerai; only such a restore pays it
    for (let attempt = 1; ; attempt++) {
      try {
        return await contentChecksum(sql, this.exportChunk)
      } catch (err) {
        if (!(err instanceof ContentMoved)) throw err
        if (attempt >= 5) return "moving"
      }
    }
  }

  /** Restore drill target: only an EMPTY `drill-*` object accepts a backup; content checksum must match after. */
  async restoreBackup(key: string, target: string): Promise<{ ok: true; value: { rows: number; sourceChecksum: string; restoredChecksum: string } } | { ok: false; error: string }> {
    if (!/^drill-[a-z0-9-]{3,80}$/.test(target) || (this.ctx.id.name !== undefined && this.ctx.id.name !== target)) return { ok: false, error: "target harus objek drill-* yang baru" }
    if (this.drilling) return { ok: false, error: "pemulihan ke target ini masih berjalan" }
    this.drilling = true
    try {
      const r = await this.fillDrill(key)
      // A scratch copy is never on hold itself, although it now carries the identity of its source.
      if (r.ok) this.holdChecked = true
      return r
    } finally {
      this.drilling = false
    }
  }
  private drilling = false

  private async fillDrill(key: string): ReturnType<GeraiVaultDO["restoreBackup"]> {
    const { storage } = this.ctx
    // A drill that was cut off halfway left part of a backup here: it starts over.
    if (storage.kv.get("drill_running")) await storage.deleteAll()
    if (userTables(storage.sql).length) return { ok: false, error: "target sudah berisi data" }
    const m = /^t\/([^/]+)\/backup\/\d{4}-\d{2}-\d{2}\.json\.gz$/.exec(key)
    if (!m) return { ok: false, error: "kunci cadangan tidak valid" }
    const obj = await this.env.BUCKET.get(key)
    if (!obj) return { ok: false, error: "cadangan tidak ditemukan" }
    const damaged = { ok: false, error: "berkas cadangan rusak" } as const
    const foreign = { ok: false, error: "format atau gerai cadangan tidak cocok" } as const
    let sourceChecksum: string
    let rows: number
    if (obj.customMetadata?.format === BACKUP_FORMAT_2) {
      try {
        // The whole file is checked before one row of it is written.
        const b = await readBackup(obj.body)
        if (b.tenantId !== m[1] || obj.customMetadata.tenant !== b.tenantId) return foreign
        sourceChecksum = b.checksum
        const again = await this.env.BUCKET.get(key, { onlyIf: { etagMatches: obj.etag } })
        if (!again || !("body" in again)) return damaged
        storage.kv.put("drill_running", true)
        let w: ReturnType<typeof emptyObjectWriter> | null = null
        await readBackup(again.body, { header: (h) => (w = emptyObjectWriter(storage.sql, h.ddl)), row: (table, columns, cells) => w!.row(table, columns, cells) })
        rows = b.rows
      } catch (err) {
        if (storage.kv.get("drill_running")) await storage.deleteAll()
        if (err instanceof BackupDamaged) return damaged
        throw err
      }
    } else {
      let b: TenantBackup
      try {
        b = await gunzipJson<TenantBackup>(await obj.arrayBuffer())
      } catch {
        return damaged
      }
      if (b.format !== BACKUP_FORMAT || b.tenantId !== m[1] || obj.customMetadata?.tenant !== b.tenantId) return foreign
      sourceChecksum = await checksumOf(b.tables)
      if (obj.customMetadata?.checksum !== sourceChecksum) return { ok: false, error: "checksum cadangan tidak cocok" }
      rows = storage.transactionSync(() => restoreTables(storage.sql, b.ddl, b.tables))
    }
    const restoredChecksum = await this.liveChecksum(sourceChecksum)
    if (restoredChecksum !== sourceChecksum) {
      // A restore that is not byte-for-byte the backup is not kept.
      await storage.deleteAll()
      return { ok: false, error: "hasil pemulihan tidak sama dengan cadangan" }
    }
    storage.kv.delete("drill_running")
    return { ok: true, value: { rows, sourceChecksum, restoredChecksum } }
  }

  // ---- Restore of a real gerai (point-in-time recovery; docs/runbooks/backups-and-restore.md) ------------------------

  /** Only `/internal/ops/tenant-restore` drives these. Local development has no point-in-time recovery: tests replace it. */
  private pitr = {
    current: () => this.ctx.storage.getCurrentBookmark(),
    at: (time: number) => this.ctx.storage.getBookmarkForTime(time),
    /** The next start of this object restores `bookmark`; returns the bookmark that undoes it. */
    onNextStart: (bookmark: string) => this.ctx.storage.onNextSessionRestoreBookmark(bookmark),
    restart: (): void => this.ctx.abort("tenant restore"),
  }
  /** Tells a restarted object from the one that wrote the restore marker. */
  private bootId = crypto.randomUUID()
  private holdChecked = false

  private holdId(): string | null {
    return this.ctx.storage.kv.get<string>("restore_hold") ?? null
  }

  /**
   * A restore point inside an earlier restore brings that one's hold and repair report back with the data. Kept, they
   * would make this repair believe it was done already, so they go when another restore takes the hold.
   */
  private putHold(restoreId: string): void {
    const kv = this.ctx.storage.kv
    if (this.holdId() !== restoreId) for (const k of ["restore_report", "restore_unresolved"]) kv.delete(k)
    kv.put("restore_hold", restoreId)
  }

  /**
   * The hold inside the object is rolled back with everything else, so work that can start without the ops route
   * (alarm, webhooks, queues) asks D1 once per start of the object and puts the hold back.
   */
  private async onHold(tenantId: string): Promise<boolean> {
    if (!this.holdChecked && this.holdId() === null) {
      const id = await holdToKeep(this.env.DB, tenantId)
      // Taken or lifted while D1 was read: that is the later word.
      if (!this.holdChecked && id) this.putHold(id)
      this.holdChecked = true
    }
    return this.holdId() !== null
  }

  private holdRead: Promise<unknown> | null = null

  /**
   * On hold, or perhaps on hold because D1 did not answer when this object started; then D1 is asked again behind this
   * call. A restart into older data happens only while the restore switch is on, so only there an unknown hold refuses.
   * With the switch off (production's normal state) a short D1 outage stops no gerai whose request got this far.
   */
  private heldOrUnknown(tenantId: string): boolean {
    if (this.holdId() !== null) return true
    if (this.holdChecked) return false
    this.holdRead ??= this.onHold(tenantId)
      .catch(() => undefined)
      .finally(() => (this.holdRead = null))
    return this.env.TENANT_RESTORE === "on"
  }

  private async refusalOrHold(tenantId: string): Promise<VaultRefusal | null> {
    return this.refusal(tenantId) ?? ((await this.onHold(tenantId)) ? "TENANT_NOT_READY" : null)
  }

  /** Work with Mengantar or D1 this object still runs; a snapshot or a restart now would lose its outcome. */
  private unfinishedWork(now: number): string[] {
    const sql = this.ctx.storage.sql
    const out: string[] = []
    if (this.dispatching.size > 0) out.push("dispatch")
    if (this.financeRunning) out.push("finance")
    if (this.ticketReplying.size > 0 || this.ticketWalking) out.push("ticket")
    if (this.flushing) out.push("outbox")
    // Written by a call of an earlier start of this object that may still be running (calls end within 15 s).
    if (tableExists(this.ctx.storage, "dispatch_journal") && sql.exec("SELECT 1 FROM dispatch_journal WHERE state = 'in_flight' AND updated_at >= ? LIMIT 1", now - 90_000).toArray().length) out.push("journal")
    return out
  }

  /** Step 1: every feature call, timer and webhook is refused from here on. A running key rotation must finish first. */
  async enterHold(tenantId: string, restoreId: string): Promise<{ ok: true } | { ok: false; code: "TENANT_MISMATCH" | "KEY_ROTATING" }> {
    if (this.tenantId() !== tenantId) return { ok: false, code: "TENANT_MISMATCH" }
    if (this.holdId() !== restoreId) {
      // Brings a healthy object to the current schema first, so the snapshot has the tables the repair reads.
      await this.onHold(tenantId).catch(() => false)
      this.refusal(tenantId)
      if (tableExists(this.ctx.storage, "mengantar_connections") && readConnection(this.ctx.storage.sql)?.rotation_state === "in_flight") return { ok: false, code: "KEY_ROTATING" }
    }
    this.putHold(restoreId)
    this.holdChecked = true
    return { ok: true }
  }

  /** Step 2: a full export under the restore's own key, read back from R2 and compared before it counts. */
  async holdSnapshot(tenantId: string, restoreId: string, now: number = Date.now()): Promise<{ ok: true; value: BackupSummary & { alarmAt: number | null } } | { ok: false; code: "NOT_HELD" | "WORK_RUNNING" | "STATE_CHANGED" | "SNAPSHOT_UNVERIFIED"; detail?: string }> {
    if (this.tenantId() !== tenantId || this.holdId() !== restoreId) return { ok: false, code: "NOT_HELD" }
    // A late `hold` call must never write the rolled-back data over the snapshot. The restart itself ends this call.
    if (!["holding", "held", "undone"].includes((await readRestore(this.env.DB, restoreId))?.state ?? "")) return { ok: false, code: "STATE_CHANGED" }
    if (tableExists(this.ctx.storage, "dispatch_journal")) await this.adoptInterrupted(now)
    const running = this.unfinishedWork(now)
    if (running.length) return { ok: false, code: "WORK_RUNNING", detail: running.join(",") }
    const summary = await this.writeExport(tenantId, restoreSnapshotKey(tenantId, restoreId), now).catch((err: unknown) => {
      if (err instanceof ContentMoved) return null
      throw err
    })
    if (!summary) return { ok: false, code: "WORK_RUNNING", detail: "writes" }
    if (!(await this.verifyExport(tenantId, summary.key, summary.checksum))) return { ok: false, code: "SNAPSHOT_UNVERIFIED" }
    return { ok: true, value: { ...summary, alarmAt: await this.ctx.storage.getAlarm() } }
  }

  /** What the restore's snapshot has and this object has not, only when the snapshot's content still has `checksum`. */
  private async readSnapshot(tenantId: string, restoreId: string, checksum: string): Promise<SnapshotDiff | null> {
    const obj = await this.env.BUCKET.get(restoreSnapshotKey(tenantId, restoreId))
    if (!obj) return null
    const diff = new SnapshotDiff(this.ctx.storage.sql)
    if (checksum.startsWith("v2:")) {
      const b = await readBackup(obj.body, { row: (table, columns, cells) => diff.add(table, columns, cells) }).catch((err: unknown) => {
        if (err instanceof BackupDamaged) return null
        throw err
      })
      return b?.tenantId === tenantId && b.checksum === checksum ? diff : null
    }
    const b = await gunzipJson<TenantBackup>(await obj.arrayBuffer()).catch(() => null)
    if (b?.format !== BACKUP_FORMAT || b.tenantId !== tenantId || (await checksumOf(b.tables)) !== checksum) return null
    for (const [table, t] of Object.entries(b.tables)) for (const r of t.rows) diff.add(table, t.columns, r)
    return diff
  }

  /**
   * Step 3 (and its undo): schedules the bookmark and restarts this object, so a successful call never returns: the
   * caller's RPC fails and it goes on with `finishRestart`. Everything needed to undo is in D1 before the restart.
   */
  async restartInto(tenantId: string, restoreId: string, to: { at: number } | { undo: string }, checksum: string, now: number = Date.now()): Promise<{ ok: false; code: "RESTORE_DISABLED" | "NOT_HELD" | "WORK_RUNNING" | "SNAPSHOT_STALE" | "STATE_CHANGED"; detail?: string }> {
    if (this.env.TENANT_RESTORE !== "on") return { ok: false, code: "RESTORE_DISABLED" }
    const bound = this.tenantId()
    // A restore point before the gerai existed leaves an object without identity: it can still be undone.
    if (this.holdId() !== restoreId || (bound !== tenantId && !(bound === null && "undo" in to))) return { ok: false, code: "NOT_HELD" }
    const running = this.unfinishedWork(now)
    if (running.length) return { ok: false, code: "WORK_RUNNING", detail: running.join(",") }
    const storage = this.ctx.storage
    // What is about to be replaced must be exactly what the snapshot holds.
    if ("at" in to && (await this.liveChecksum(checksum)) !== checksum) return { ok: false, code: "SNAPSHOT_STALE" }
    const bookmark = "at" in to ? await this.pitr.at(to.at) : to.undo
    const nonce = crypto.randomUUID()
    storage.kv.put("restore_marker", { nonce, boot: this.bootId })
    await storage.sync()
    const db = this.env.DB
    if ("at" in to) {
      // The bookmark of this moment already undoes the restore: the object is on hold, so nothing follows it.
      const before = await this.pitr.current()
      if (!(await moveRestore(db, restoreId, ["held", "undone"], "restoring", { target_at: to.at, undo_bookmark: before, marker: nonce, last_error: null }))) return { ok: false, code: "STATE_CHANGED" }
    } else if (!(await moveRestore(db, restoreId, ["restored", "repaired"], "undoing", { marker: nonce, last_error: null }))) return { ok: false, code: "STATE_CHANGED" }
    const undo = await this.pitr.onNextStart(bookmark)
    // The exact undo bookmark replaces the one above; when D1 cannot be written now, that one holds the same data.
    if ("at" in to) await moveRestore(db, restoreId, ["restoring"], "restoring", { undo_bookmark: undo }).catch(() => false)
    this.pitr.restart()
    return { ok: false, code: "STATE_CHANGED" }
  }

  /** First call after the restart: the hold goes back in before anything else, then the outcome is read. */
  async finishRestart(tenantId: string, restoreId: string, nonce: string): Promise<{ applied: boolean; provisioned: boolean; schemaVersion: number; alarmAt: number | null; checksum: string }> {
    const storage = this.ctx.storage
    this.putHold(restoreId)
    this.holdChecked = true
    // Read before anything here could arm it: what the restore did to the alarm is not documented (staging drill).
    const alarmAt = await storage.getAlarm()
    const marker = storage.kv.get<{ nonce: string; boot: string }>("restore_marker")
    const applied = marker?.nonce !== nonce
    // Still the instance that scheduled the bookmark (its restart did not happen): a bookmark left waiting would roll the
    // gerai back at some later restart, so it restarts now and the caller asks again.
    if (!applied && marker?.boot === this.bootId) this.pitr.restart()
    const provisioned = this.tenantId() === tenantId
    if (applied && provisioned) {
      const s = readSchemaState(storage)
      if (s.state === "ok" && s.version > 0 && s.version < TENANT_SCHEMA_VERSION) applyTenantMigrations(storage, TENANT_MIGRATIONS, TENANT_SCHEMA_VERSION)
    }
    const like = (await readRestore(this.env.DB, restoreId))?.snapshot_checksum ?? null
    return { applied, provisioned, schemaVersion: readSchemaState(storage).version, alarmAt, checksum: await this.liveChecksum(like) }
  }

  /**
   * Step 4: puts back from the snapshot what the restored data must not forget (`restore/merge.ts`), once, then reads
   * every affected order back from Mengantar, at most `READ_BACK_PER_CALL` a call. Never creates, pays or cancels.
   * `accept`: INV a person has checked at Mengantar and settles by hand.
   */
  async repairRestore(
    tenantId: string,
    restoreId: string,
    p: { checksum: string; targetAt: number; accept: string[]; actorId: string; reason: string },
    now: number = Date.now(),
  ): Promise<{ ok: true; value: { report: MergeReport; unresolved: UnresolvedInv[] } } | { ok: false; code: "NOT_HELD" | "NOT_READY" | "SNAPSHOT_UNVERIFIED" | "WORK_RUNNING" }> {
    const storage = this.ctx.storage
    const sql = storage.sql
    if (this.holdId() !== restoreId) return { ok: false, code: "NOT_HELD" }
    const schema = readSchemaState(storage)
    // No identity: the restore point lies before this object was set up. Only an undo helps.
    if (this.tenantId() !== tenantId || schema.state !== "ok" || schema.version !== TENANT_SCHEMA_VERSION) return { ok: false, code: "NOT_READY" }
    if (this.repairing) return { ok: false, code: "WORK_RUNNING" }
    this.repairing = true
    try {
      if (!storage.kv.get("restore_report")) {
        const snapshot = await this.readSnapshot(tenantId, restoreId, p.checksum)
        if (!snapshot) return { ok: false, code: "SNAPSHOT_UNVERIFIED" }
        const index = await this.indexRows(tenantId)
        const risk = await this.riskVersions(tenantId, snapshot)
        const days: string[] = []
        for (let t = p.targetAt; wibDay(t) < wibDay(now); t += 24 * HOUR) days.push(wibDay(t))
        days.push(wibDay(now))
        storage.transactionSync(() => {
          const { report, readBack } = mergeSnapshot(
            sql,
            {
              snapshot,
              index,
              risk,
              daily: days.flatMap((day) => {
                const period = resolveCustom(day, day, now)
                return period.ok ? [{ day, stats: () => dailyStatsOf(sql, period.period) }] : []
              }),
              codOutcomeOf,
              recordCodOutcome: (id, outcome) => void recordCodOutcome(sql, id, outcome, now),
            },
            now,
          )
          storage.kv.put("restore_report", report)
          storage.kv.put("restore_unresolved", readBack.map((slug): UnresolvedInv => ({ slug, why: "NOT_READ_YET" })))
          this.audit(tenantId, now, "system", p.actorId, "tenant.restore_repair", { restoreId, reason: p.reason, copied: report.copied })
        })
      }
      const open = storage.kv.get<UnresolvedInv[]>("restore_unresolved") ?? []
      // Only what was read at least once can be settled by a person.
      const settled = open.filter((u) => u.why !== "NOT_READ_YET" && p.accept.includes(u.slug))
      if (settled.length) this.audit(tenantId, now, "system", p.actorId, "tenant.restore_accept", { restoreId, reason: p.reason, invs: settled })
      const todo = open.filter((u) => !settled.includes(u))
      const key = await this.sellerKey(tenantId)
      const client = key ? publicClient(this.env, key.key, tenantId) : null
      // What stays open goes to the back, so a stubborn INV never keeps the others from being read.
      const left = todo.slice(READ_BACK_PER_CALL)
      for (const u of todo.slice(0, READ_BACK_PER_CALL)) {
        const why = await this.readBackAfterRestore(client, u.slug, now)
        if (why) left.push({ slug: u.slug, why })
      }
      storage.kv.put("restore_unresolved", left)
      return { ok: true, value: { report: storage.kv.get<MergeReport>("restore_report")!, unresolved: left } }
    } finally {
      this.repairing = false
    }
  }
  private repairing = false

  /** One INV against its order at Mengantar, by reading only. Returns null when nothing is left open. */
  private async readBackAfterRestore(client: ReturnType<typeof publicClient> | null, slug: string, now: number): Promise<UnresolvedInv["why"] | null> {
    const sql = this.ctx.storage.sql
    const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; true_recipient_json: string | null; mengantar_batch_object_id: string | null }) | null
    if (!s) return "NO_INV_ROW"
    const journal = sql
      .exec<{ idempotency_key: string; created_at: number; request_json: string | null }>("SELECT idempotency_key, created_at, request_json FROM dispatch_journal WHERE slug = ? AND op = 'create_order' AND state != 'failed' ORDER BY created_at DESC LIMIT 1", slug)
      .toArray()[0]
    // Never reached Mengantar, or every create was refused there.
    if (!s.mengantar_order_code && (!journal || s.dispatch_state === "cancelled")) return null
    if (!client) return "NO_KEY"
    let item: OrderItem | null
    try {
      item = s.mengantar_order_code ? await client.getOrder({ orderId: s.mengantar_order_code }) : await findIssued(client, slug, journal, s.true_recipient_json, now)
    } catch {
      return "READ_FAILED"
    }
    if (!item) {
      // Mengantar does not list a deleted order (DEC-284).
      if (["cancelled", "cancel_unknown"].includes(s.dispatch_state)) return null
      // Mengantar has forgotten the key by now and shows no order: the normal read-back returns the INV to draft.
      if (!s.mengantar_order_code && now - journal!.created_at >= 24 * HOUR) return null
      return "ORDER_NOT_FOUND"
    }
    if (s.dispatch_state === "cancelled") return /^cancell?ed$/i.test(item.statusCategory ?? item.status ?? "") ? null : "STILL_ACTIVE"
    if (s.awb_number) return item.cnote_no && item.cnote_no !== s.awb_number ? "AWB_DIFFERS" : null
    if (s.dispatch_state === "cancel_unknown") return null
    const out = outcomeOf(item, item.batch_id ?? s.mengantar_batch_object_id, item.batch ?? null, codOf(sql, slug))
    const held = s.dispatch_state === "provider_unpaid_hold"
    // Held and paid, but the AWB is not there yet: the restored gerai keeps reading it, as before the restore.
    if (out.kind === "ambiguous") {
      if (held) this.ctx.storage.transactionSync(() => this.fencePaidBatch(slug, s.mengantar_batch_object_id, item, now))
      return held ? null : "ORDER_PENDING"
    }
    this.ctx.storage.transactionSync(() => {
      if (out.kind === "rejected") this.recordRefused(slug, journal?.idempotency_key ?? "", out, now)
      else recordOutcome(sql, slug, journal?.idempotency_key ?? "", out, latestQuote(sql, slug)?.cod_fee_idr ?? 0, now)
      if (held) this.fencePaidBatch(slug, s.mengantar_batch_object_id, item, now)
    })
    return null
  }

  private async indexRows(tenantId: string) {
    const out: Array<{ slug: string; awb_number: string | null; courier_code: string | null; status: string; version: number }> = []
    for (let after = ""; ; after = out.at(-1)!.slug) {
      const page = (await this.env.DB.prepare("SELECT slug, awb_number, courier_code, status, version FROM shipment_index WHERE tenant_id = ? AND slug > ? ORDER BY slug LIMIT 5000").bind(tenantId, after).all<(typeof out)[number]>()).results
      out.push(...page)
      if (page.length < 5000) return out
    }
  }

  /** D1 risk rows of this gerai by phone: every phone with a COD outcome in the snapshot or in the restored data. */
  private async riskVersions(tenantId: string, snapshot: SnapshotDiff) {
    const phones = new Set(this.ctx.storage.sql.exec<{ phone: string }>("SELECT DISTINCT phone FROM recipient_contacts WHERE risk_version > 0 AND phone != ''").toArray().map((r) => r.phone))
    const t = snapshot.tables.recipient_contacts
    for (const r of t?.rows ?? []) if (Number(r[t!.columns.indexOf("risk_version")]) > 0 && r[t!.columns.indexOf("phone")] !== "") phones.add(String(r[t!.columns.indexOf("phone")]))
    const d1 = new Map((await this.env.DB.prepare("SELECT phone_hmac, version, last_event_at FROM recipient_risk_index WHERE tenant_id = ?").bind(tenantId).all<{ phone_hmac: string; version: number; last_event_at: number }>()).results.map((r) => [r.phone_hmac, r]))
    const out: Parameters<typeof mergeSnapshot>[1]["risk"] = new Map()
    for (const phone of phones) {
      const hmac = await phoneHmac(this.env.AUTH_SESSION_PEPPER, `62${phone.slice(1)}`)
      out.set(phone, { hmac, version: d1.get(hmac)?.version ?? 0, lastEventAt: d1.get(hmac)?.last_event_at ?? 0 })
    }
    return out
  }

  /**
   * Lifts the hold. Allowed only for data that is known: exactly the snapshot (nothing was restored, or it was undone),
   * or a repaired restore with no INV left open. `checksum` is null only when no snapshot was ever taken.
   */
  async leaveHold(tenantId: string, restoreId: string, checksum: string | null, now: number = Date.now()): Promise<{ ok: true } | { ok: false; code: "TENANT_MISMATCH" | "WORK_RUNNING" | "UNRESOLVED" | "NOT_REPAIRED" }> {
    const storage = this.ctx.storage
    const sql = storage.sql
    // Never set up, so never held: nothing was stopped or saved here.
    if (this.tenantId() === null && this.holdId() === null && checksum === null) return { ok: true }
    if (this.tenantId() !== tenantId) return { ok: false, code: "TENANT_MISMATCH" }
    this.holdChecked = true
    // A repeated release: the first one already lifted it.
    if (this.holdId() === null) return { ok: true }
    if (this.holdId() !== restoreId) return { ok: false, code: "TENANT_MISMATCH" }
    if (this.repairing || this.unfinishedWork(now).length) return { ok: false, code: "WORK_RUNNING" }
    const unresolved = storage.kv.get<UnresolvedInv[]>("restore_unresolved")
    if (unresolved?.length) return { ok: false, code: "UNRESOLVED" }
    if (!unresolved && checksum !== null && (await this.liveChecksum(checksum)) !== checksum) return { ok: false, code: "NOT_REPAIRED" }
    storage.transactionSync(() => {
      for (const k of ["restore_hold", "restore_marker", "restore_report", "restore_unresolved"]) storage.kv.delete(k)
      // Nothing ran during the hold: read statuses, invoices and waiting webhooks now instead of at the restored times.
      if (tableExists(storage, "vault_timers")) {
        setTimer(sql, "status_poll", now, "earliest")
        setTimer(sql, "inbox_sweep", now, "earliest")
        if (tableExists(storage, "mengantar_connections") && readConnection(sql)?.rotation_state !== "idle" && readConnection(sql)) setTimer(sql, "key_rotation_check", now, "earliest")
      }
    })
    if (this.refusal(tenantId) === null) this.scheduleFinanceSync(now)
    await this.armOutbox()
    return { ok: true }
  }

  /** What the ops route shows: no name, phone, address or amount. */
  async restoreStatus(tenantId: string): Promise<{ hold: string | null; schemaVersion: number; alarmAt: number | null; report: MergeReport | null; unresolved: UnresolvedInv[] | null }> {
    if (this.tenantId() !== tenantId) return { hold: null, schemaVersion: 0, alarmAt: null, report: null, unresolved: null }
    const kv = this.ctx.storage.kv
    return { hold: this.holdId(), schemaVersion: readSchemaState(this.ctx.storage).version, alarmAt: await this.ctx.storage.getAlarm(), report: kv.get<MergeReport>("restore_report") ?? null, unresolved: kv.get<UnresolvedInv[]>("restore_unresolved") ?? null }
  }

  /** Test/ops probe of the fence (no key material leaves the object). */
  async probeDispatchFence(tenantId: string, heldVersion?: number): Promise<VaultResult<{ allowed: boolean; version: number | null; reason: string | null }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    if (heldVersion !== undefined) return { ok: true, value: { allowed: this.keyVersionCurrent(heldVersion), version: heldVersion, reason: this.keyVersionCurrent(heldVersion) ? null : "STALE_KEY_VERSION" } }
    const k = await this.keyForDispatch(tenantId)
    return { ok: true, value: k.ok ? { allowed: true, version: k.version, reason: null } : { allowed: false, version: null, reason: k.refused } }
  }

  private audit(tenantId: string, at: number, actorType: "user" | "system", actorId: string | null, action: string, meta: Record<string, unknown>): void {
    // `apikey:<id>` / `mcp:<id>` actors come from `/api/v1` and `/mcp` (spec 08 §5): recorded as their own actor type.
    const kind = actorId?.startsWith("apikey:") ? "api_key" : actorId?.startsWith("mcp:") ? "mcp_client" : actorType
    this.ctx.storage.sql.exec(
      "INSERT INTO audit_logs (id, tenant_id, at, actor_type, actor_id, action, target_type, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      crypto.randomUUID(),
      tenantId,
      at,
      kind,
      actorId,
      action,
      action.startsWith("courier.") ? "courier_pref" : action.startsWith("mengantar.") ? "mengantar_connection" : action.split(".")[0]!,
      JSON.stringify(meta),
    )
  }

  /**
   * Feature code calls this inside its own `transactionSync` together with the state change, then awaits
   * `armOutbox()` before returning so the alarm exists even if the object is evicted right after the commit.
   */
  protected enqueue(topic: OutboxTopic, entityKey: string, version: number, payload: unknown, now: number = Date.now()): void {
    enqueueOutbox(this.ctx.storage.sql, topic, entityKey, version, payload, now)
  }

  /** Arms the single DO alarm at the earliest of the outbox and the named timers. */
  /** Absolute counters for yesterday and today (WIB) into the outbox → D1 `tenant_daily_stats` (version = push time). */
  private pushDailyStats(tenantId: string, now: number): void {
    const sql = this.ctx.storage.sql
    this.ctx.storage.transactionSync(() => {
      for (const p of [resolvePreset("yesterday", now), resolvePreset("today", now)]) enqueueOutbox(sql, "tenant_daily_stats", p.from, now, { ...dailyStatsOf(sql, p), updated_at: now }, now)
      sql.exec("DELETE FROM vault_timers WHERE name = 'daily_stats'")
    })
    void tenantId
  }

  /** After a state change: also re-push the daily counters within 5 minutes (debounced, never per event). */
  protected async armOutbox(): Promise<void> {
    if (tableExists(this.ctx.storage, "vault_timers") && tableExists(this.ctx.storage, "cashier_shifts")) setTimer(this.ctx.storage.sql, "daily_stats", Date.now() + 300_000, "earliest")
    await this.armAlarm()
  }

  /**
   * When a create or cancel still in flight would count as interrupted (`adoptInterrupted`), so that the alarm follows
   * it up although nobody opens the INV. One this object still waits for that late is looked at every 10 s.
   */
  private nextInterruptedAt(): number | null {
    if (!this.maybeInFlight || !tableExists(this.ctx.storage, "dispatch_journal")) return null
    const at = this.ctx.storage.sql.exec<{ t: number | null }>("SELECT MIN(updated_at) AS t FROM shipments WHERE dispatch_state IN ('issuing_in_flight','cancel_in_flight')").one().t
    this.maybeInFlight = at !== null
    return at === null ? null : Math.max(at + INFLIGHT_STALE_MS + 1000, Date.now() + 10_000)
  }

  /** Arms the single alarm only (alarm/flush/timer paths): never re-schedules `daily_stats`, so an idle object sleeps. */
  protected async armAlarm(): Promise<void> {
    if (!tableExists(this.ctx.storage, "outbox")) return
    const o = nextOutboxAt(this.ctx.storage.sql)
    const t = tableExists(this.ctx.storage, "vault_timers") ? nextTimerAt(this.ctx.storage.sql) : null
    const f = this.nextInterruptedAt()
    const all = [o, t, f].filter((x) => x !== null)
    if (all.length === 0) return
    // Overdue work runs on the next tick; setAlarm refuses times <= 0.
    const at = Math.max(Math.min(...all), Date.now())
    const current = await this.ctx.storage.getAlarm()
    if (current === null || current > at) await this.ctx.storage.setAlarm(at)
  }

  /** Deliver due rows to D1; one flush at a time per object; a row is deleted only after D1 acknowledged it. */
  async flushOutbox(now: number = Date.now()): Promise<{ delivered: number; failed: number }> {
    if (this.flushing) return this.flushing
    const tenantId = this.tenantId()
    if (tenantId && this.heldOrUnknown(tenantId)) return { delivered: 0, failed: 0 }
    this.flushing = this.flushOnce(now).finally(() => {
      this.flushing = null
    })
    return this.flushing
  }

  private async flushOnce(now: number): Promise<{ delivered: number; failed: number }> {
    const tenantId = this.tenantId()
    if (!tenantId || !tableExists(this.ctx.storage, "outbox")) return { delivered: 0, failed: 0 }
    const rows = dueOutbox(this.ctx.storage.sql, now)
    if (rows.length === 0) {
      await this.armAlarm()
      return { delivered: 0, failed: 0 }
    }
    // Safety net first: if the object dies while D1 is awaited, the alarm still retries these rows.
    const safety = now + backoffMs(1)
    const current = await this.ctx.storage.getAlarm()
    if (current === null || current > safety) await this.ctx.storage.setAlarm(safety)
    let delivered = 0
    let failed = 0
    let lastError = ""
    for (const row of rows) {
      try {
        await d1UpsertStatement(this.env.DB, tenantId, row).run()
        this.ctx.storage.sql.exec("DELETE FROM outbox WHERE id = ?", row.id)
        delivered++
      } catch (err) {
        failed++
        const message = (lastError = (err instanceof Error ? err.message : String(err)).slice(0, 300))
        const r = this.ctx.storage.sql.exec<{ attempts: number }>("UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE id = ? RETURNING attempts", message, row.id).toArray()[0]
        if (r) this.ctx.storage.sql.exec("UPDATE outbox SET next_attempt_at = ? WHERE id = ?", now + backoffMs(r.attempts), row.id)
      }
    }
    if (failed) emit("tenant.object", { outcome: "outbox_failed" }, { tenantId, delivered, failed, error: lastError }, { env: this.env.GX_ENV, severity: "warn" })
    await this.ctx.storage.deleteAlarm()
    await this.armAlarm()
    return { delivered, failed }
  }

  async alarm(): Promise<void> {
    const tenantId = this.tenantId()
    try {
      // On hold for a restore: nothing is sent or published. The release arms the alarm again.
      if (tenantId && (await this.onHold(tenantId))) {
        emit("tenant.object", { outcome: "alarm_held" }, { tenantId }, { env: this.env.GX_ENV })
        return
      }
    } catch {
      // The control plane is unreachable, so a hold cannot be ruled out: look again in a minute.
      await this.ctx.storage.setAlarm(Date.now() + 60_000)
      return
    }
    await this.flushOutbox()
    await this.runTimers()
  }

  /** Runs due named timers (status polling floor, inbox sweep) and re-arms the alarm. */
  async runTimers(now: number = Date.now()): Promise<TimerName[]> {
    const tenantId = this.tenantId()
    if (!tenantId || !tableExists(this.ctx.storage, "vault_timers") || this.refusal(tenantId)) return []
    await this.adoptInterrupted(now)
    const due = dueTimers(this.ctx.storage.sql, now)
    for (const name of due) {
      if (name === "daily_stats") this.pushDailyStats(tenantId, now)
      if (name === "finance_sync") {
        this.ctx.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'finance_sync'")
        await this.financeSync(tenantId, "mutation", now)
      }
      if (name === "status_poll") await this.pollStatus(tenantId, now)
      if (name === "inbox_sweep") await this.sweepInbox(tenantId, now)
      if (name === "claim_expiry")
        this.ctx.storage.transactionSync(() => {
          this.followClaimTickets(tenantId, now)
          expireClaims(this.ctx.storage.sql, now)
        })
      if (name === "ticket_sync") {
        // Re-armed for another 30 minutes only while a non-Closed ticket is mirrored (the 5-minute gate still applies).
        this.ctx.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'ticket_sync'")
        await this.ticketSync(tenantId, now)
        armTicketTimer(this.ctx.storage.sql, now)
      }
      if (name === "key_rotation_check") {
        const r = await this.resolveKeyRotation(tenantId, now)
        // No Worker call is behind this read-back, so the D1 copy is written here (finance cron, console).
        if (r.ok && r.value.state === "failed" && r.value.code !== "SELLER_NOT_FOUND") {
          await this.env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'provider_restricted', last_error_code = ?, updated_at = ? WHERE tenant_id = ? AND onboarding_state = 'connected'").bind(r.value.code, now, tenantId).run().catch(() => undefined)
          // A reconnect that landed meanwhile wrote D1 first; the object holds the truth, so that older write is undone. A
          // write that failed is made up by `healRejectedKey` with the next finance message.
          if (this.restricted()) await alertRestricted(this.env, tenantId, r.value.code ?? "UNKNOWN", now)
          else await this.env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'connected', last_error_code = NULL WHERE tenant_id = ? AND onboarding_state = 'provider_restricted' AND updated_at = ?").bind(tenantId, now).run().catch(() => undefined)
        }
        if (r.ok && r.value.state === "none") {
          // Still in flight but not yet stale: check again when it would be.
          const row = readConnection(this.ctx.storage.sql)
          if (row?.rotation_state === "in_flight") setTimer(this.ctx.storage.sql, "key_rotation_check", (row.rotation_started_at ?? now) + ROTATION_STALE_MS + 1000)
          else this.ctx.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'key_rotation_check'")
        }
      }
    }
    await this.armAlarm()
    return due
  }

  // ---- Webhooks, inbox and status (TASK-204, spec 01 §2.7 and §3) ---------------------------------------------------

  private partnerWebhook(): boolean {
    const row = readConnection(this.ctx.storage.sql)
    return usesPartnerWebhook(this.env, { state: row?.onboarding_state, sellerId: row?.seller_id })
  }

  private webhookView(): WebhookView | null {
    const row = this.ctx.storage.sql
      .exec<{ webhook_state: WebhookView["webhookState"]; webhook_path_token: string | null; encrypted_webhook_secret: string | null; webhook_last_event_at: number | null; webhook_last_failure_at: number | null; last_polled_at: number | null; last_sync_status: string | null }>(
        "SELECT webhook_state, webhook_path_token, encrypted_webhook_secret, webhook_last_event_at, webhook_last_failure_at, last_polled_at, last_sync_status FROM mengantar_connections LIMIT 1",
      )
      .toArray()[0]
    if (!row) return null
    return {
      webhookState: row.webhook_state,
      pathToken: row.webhook_path_token,
      hasSecret: !!row.encrypted_webhook_secret,
      lastEventAt: row.webhook_last_event_at,
      lastFailureAt: row.webhook_last_failure_at,
      lastPolledAt: row.last_polled_at,
      lastSyncStatus: row.last_sync_status,
      partnerWebhook: this.partnerWebhook(),
    }
  }

  async webhookStatus(tenantId: string): Promise<VaultResult<WebhookView | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    return { ok: true, value: this.webhookView() }
  }

  /**
   * Returns the tenant's webhook path token, creating it once (idempotent). The caller registers
   * `sha256(token)` in D1 `webhook_routes`; `created` tells it whether a new row is needed.
   */
  async ensureWebhookToken(tenantId: string): Promise<VaultResult<{ token: string; keyVersion: number; created: boolean }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const row = readConnection(this.ctx.storage.sql)
    if (!row) return { ok: false, refused: "TENANT_NOT_PROVISIONED" }
    if (row.webhook_path_token) return { ok: true, value: { token: row.webhook_path_token, keyVersion: row.key_version, created: false } }
    const token = newPathToken()
    this.ctx.storage.sql.exec(
      "UPDATE mengantar_connections SET webhook_path_token = ?, webhook_state = CASE WHEN webhook_state = 'unconfigured' THEN 'awaiting_seller_setup' ELSE webhook_state END, updated_at = ?",
      token,
      Date.now(),
    )
    return { ok: true, value: { token, keyVersion: row.key_version, created: true } }
  }

  /** Stores the Webhook Secret pasted by the owner (AES-GCM); verification proves it on the next delivery. */
  async saveWebhookSecret(tenantId: string, secret: string, actorId: string): Promise<VaultResult<WebhookView | null>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const row = readConnection(this.ctx.storage.sql)
    if (!row?.webhook_path_token) return { ok: false, refused: "TENANT_NOT_PROVISIONED" }
    const enc = await encryptString(this.env.KEK_SECRET, secret, `webhook-secret:${tenantId}`)
    const now = Date.now()
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "UPDATE mengantar_connections SET encrypted_webhook_secret = ?, webhook_state = 'awaiting_seller_setup', webhook_last_failure_at = NULL, updated_at = ?",
        enc,
        now,
      )
      settleWaiting(this.ctx.storage.sql, "webhook_inactive")
      this.ctx.storage.sql.exec(
        "INSERT INTO audit_logs (id, tenant_id, at, actor_type, actor_id, action, target_type, metadata_json) VALUES (?, ?, ?, 'user', ?, 'mengantar.webhook_secret_saved', 'mengantar_connection', '{}')",
        crypto.randomUUID(),
        tenantId,
        now,
        actorId,
      )
      // Webhooks are unproven until a delivery verifies: the hourly polling floor starts now, not at the next daily poll.
      if (pollCandidates(this.ctx.storage.sql, 1).length > 0) setTimer(this.ctx.storage.sql, "status_poll", now + POLL_INTERVAL_INACTIVE_MS, "earliest")
    })
    await this.armAlarm()
    return { ok: true, value: this.webhookView() }
  }

  /**
   * Verify (token, signature, window, environment) and store the raw body in `webhook_inbox` before the Worker answers
   * 200. A duplicate delivery is a no-op that still answers 200.
   */
  async ingestWebhook(
    tenantId: string,
    input: { token: string; timestamp: string | null; signature: string | null; environmentHeader: string | null; rawBody: string },
    now: number = Date.now(),
  ): Promise<{ ok: true; value: { eventKey: string; duplicate: boolean } } | { ok: false; refused: WebhookRefusal }> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    const row = readConnection(this.ctx.storage.sql)
    // The object checks the token itself, so a wrong D1 route can never deliver into this tenant.
    if (!row?.webhook_path_token) return { ok: false, refused: "UNKNOWN_TOKEN" }
    const current = await timingSafeEqualStr(row.webhook_path_token, input.token)
    // After a key rotation the previous URL keeps working for 24 h (spec 01 §2.7 Rotation). Mengantar keeps posting
    // to the URL configured in Seller Settings, signed with the new secret, so it accepts both secret versions.
    const previous = !current && !!row.previous_webhook_path_token && (row.previous_token_expires_at ?? 0) > now && (await timingSafeEqualStr(row.previous_webhook_path_token, input.token))
    if (!current && !previous) return { ok: false, refused: "UNKNOWN_TOKEN" }
    if (!row.encrypted_webhook_secret) return { ok: false, refused: "NOT_CONFIGURED" }
    const secrets = [await decryptString(this.env.KEK_SECRET, row.encrypted_webhook_secret, `webhook-secret:${tenantId}`)]
    if (previous && row.encrypted_previous_webhook_secret) secrets.push(await decryptString(this.env.KEK_SECRET, row.encrypted_previous_webhook_secret, `webhook-secret:${tenantId}`))
    let v = await verifySignature(secrets[0]!, { ...input, expect: row.environment }, now)
    if (!v.ok && v.reason === "BAD_SIGNATURE" && secrets[1]) v = await verifySignature(secrets[1], { ...input, expect: row.environment }, now)
    if (!v.ok) {
      if (v.reason === "BAD_SIGNATURE") {
        this.ctx.storage.sql.exec(
          "UPDATE mengantar_connections SET webhook_last_failure_at = ?, webhook_state = CASE WHEN webhook_state = 'active' THEN 'active' ELSE 'secret_mismatch' END",
          now,
        )
      }
      return { ok: false, refused: v.reason }
    }
    const eventKey = await eventKeyOf(input.timestamp!, input.rawBody)
    let duplicate = false
    this.ctx.storage.transactionSync(() => {
      duplicate =
        this.ctx.storage.sql
          .exec(
            "INSERT INTO webhook_inbox (event_key, provider_timestamp_raw, provider_event_at, received_at, raw_body, state) VALUES (?, ?, ?, ?, ?, 'received') ON CONFLICT(event_key) DO NOTHING RETURNING event_key",
            eventKey,
            input.timestamp!,
            v.eventAt,
            now,
            input.rawBody,
          )
          .toArray().length === 0
      // Only a delivery on the current URL proves the seller's setup; the previous URL just keeps statuses flowing.
      if (current) this.ctx.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = 'active', webhook_last_event_at = ?", now)
      else this.ctx.storage.sql.exec("UPDATE mengantar_connections SET webhook_last_event_at = ?", now)
      settleWaiting(this.ctx.storage.sql, "webhook_inactive")
      // Safety net for a lost Queue message or a failed enqueue after this commit.
      setTimer(this.ctx.storage.sql, "inbox_sweep", now + INBOX_RESEND_AFTER_MS, "earliest")
    })
    await this.armOutbox()
    return { ok: true, value: { eventKey, duplicate } }
  }

  /**
   * Partner webhook (DEC-271): the Worker already verified the platform Webhook Secret. The object accepts the update
   * only for the seller GeraiExpress registered for this gerai (same seller id and externalUserId; a restricted one too),
   * so a wrong `externalUserId` can never deliver into another gerai. Stored like a seller-webhook delivery.
   */
  async ingestPartnerWebhook(
    tenantId: string,
    input: { sellerId: string; externalUserId: string; timestamp: string; eventAt: number; rawBody: string },
    now: number = Date.now(),
  ): Promise<{ ok: true; value: { eventKey: string; duplicate: boolean } } | { ok: false; refused: VaultRefusal | "UNKNOWN_SELLER" }> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    const row = readConnection(this.ctx.storage.sql)
    const mine =
      (row?.onboarding_state === "connected" || row?.onboarding_state === "provider_restricted") &&
      !!row.seller_id &&
      (await timingSafeEqualStr(row.seller_id, input.sellerId)) &&
      (row.external_user_id ?? tenantId) === input.externalUserId
    if (!mine) return { ok: false, refused: "UNKNOWN_SELLER" }
    const eventKey = await eventKeyOf(input.timestamp, input.rawBody)
    let duplicate = false
    this.ctx.storage.transactionSync(() => {
      duplicate =
        this.ctx.storage.sql
          .exec(
            "INSERT INTO webhook_inbox (event_key, provider_timestamp_raw, provider_event_at, received_at, raw_body, state) VALUES (?, ?, ?, ?, ?, 'received') ON CONFLICT(event_key) DO NOTHING RETURNING event_key",
            eventKey,
            input.timestamp,
            input.eventAt,
            now,
            input.rawBody,
          )
          .toArray().length === 0
      this.ctx.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = 'active', webhook_last_event_at = ?", now)
      settleWaiting(this.ctx.storage.sql, "webhook_inactive")
      setTimer(this.ctx.storage.sql, "inbox_sweep", now + INBOX_RESEND_AFTER_MS, "earliest")
    })
    await this.armOutbox()
    return { ok: true, value: { eventKey, duplicate } }
  }

  /** Queue consumer step: apply one stored event idempotently (spec 01 §2.7 Apply). */
  async applyWebhook(tenantId: string, eventKey: string, now: number = Date.now()): Promise<VaultResult<{ state: "applied" | "rejected" | "noop"; status: string | null; latencyMs?: number }>> {
    const refused = await this.refusalOrHold(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    let out: { state: "applied" | "rejected" | "noop"; status: string | null; latencyMs?: number } = { state: "noop", status: null }
    let codTransition: { recipientId: string; outcome: "delivered" | "rts" } | null = null
    this.ctx.storage.transactionSync(() => {
      const row = sql.exec<{ raw_body: string; provider_event_at: number; received_at: number; state: string }>("SELECT raw_body, provider_event_at, received_at, state FROM webhook_inbox WHERE event_key = ?", eventKey).toArray()[0]
      if (!row || row.state !== "received") return
      let body: { cnote_no?: unknown; order_id?: unknown; status_category?: unknown; status?: unknown } = {}
      try {
        body = JSON.parse(row.raw_body) as typeof body
      } catch {
        body = {}
      }
      const str = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= 240 ? v : null)
      const ship = findShipment(sql, { awb: str(body.cnote_no), orderCode: str(body.order_id) })
      const category = str(body.status_category)
      const statusText = str(body.status)
      if (!ship || !category) {
        sql.exec("UPDATE webhook_inbox SET state = 'rejected', applied_at = ?, error = ? WHERE event_key = ?", now, !ship ? "UNKNOWN_SHIPMENT" : "MISSING_STATUS", eventKey)
        out = { state: "rejected", status: null }
        return
      }
      const prevTerminal = codOutcomeOf(ship.status)
      const r = recordProviderObservation(sql, { slug: ship.slug, eventKey: `wh:${eventKey}`, source: "webhook", rawCategory: category, statusText, mapped: mapMengantarCategory(category), eventAt: row.provider_event_at, eventAtText: null }, now)
      sql.exec("UPDATE webhook_inbox SET state = 'applied', applied_at = ? WHERE event_key = ?", now, eventKey)
      out = { state: "applied", status: r.status, latencyMs: now - row.received_at }
      const nextTerminal = codOutcomeOf(r.status)
      if (!prevTerminal && nextTerminal) {
        const meta = sql.exec<{ cod_fee_mode: string | null; recipient_contact_id: string | null }>("SELECT cod_fee_mode, recipient_contact_id FROM shipments WHERE slug = ?", ship.slug).toArray()[0]
        if (meta?.recipient_contact_id && meta.cod_fee_mode && meta.cod_fee_mode !== "none") {
          codTransition = { recipientId: meta.recipient_contact_id, outcome: nextTerminal }
        }
      }
    })
    if (codTransition) {
      const t = codTransition as { recipientId: string; outcome: "delivered" | "rts" }
      await this.recordRecipientCodOutcome(tenantId, t.recipientId, t.outcome, now)
    }
    this.scheduleFinanceSync(now)
    await this.armOutbox()
    return { ok: true, value: out }
  }

  /** Re-enqueue rows still `received` after 10 minutes; delete `applied`/`rejected` rows older than 30 days. */
  async sweepInbox(tenantId: string, now: number = Date.now()): Promise<VaultResult<{ resent: number; deleted: number }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    const stale = sql.exec<{ event_key: string }>("SELECT event_key FROM webhook_inbox WHERE state = 'received' AND received_at <= ? ORDER BY received_at LIMIT 100", now - INBOX_RESEND_AFTER_MS).toArray()
    let resent = 0
    for (const r of stale) {
      try {
        await this.env.WEBHOOK_QUEUE.send({ tenant_id: tenantId, event_key: r.event_key })
        resent++
      } catch {
        // stays `received`; the next sweep retries
      }
    }
    const deleted = sql.exec("DELETE FROM webhook_inbox WHERE state IN ('applied','rejected') AND COALESCE(applied_at, received_at) < ? RETURNING event_key", now - INBOX_RETENTION_MS).toArray().length
    sql.exec("UPDATE mengantar_connections SET previous_webhook_path_token = NULL, encrypted_previous_webhook_secret = NULL, previous_token_expires_at = NULL WHERE previous_token_expires_at IS NOT NULL AND previous_token_expires_at <= ?", now)
    const pending = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM webhook_inbox WHERE state = 'received'").one().n
    const any = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM webhook_inbox").one().n
    // The previous webhook token must still be cleaned up at its expiry even with an empty inbox.
    const prevExpiry = sql.exec<{ t: number | null }>("SELECT MIN(previous_token_expires_at) AS t FROM mengantar_connections WHERE previous_token_expires_at IS NOT NULL").one().t
    if (pending > 0) setTimer(sql, "inbox_sweep", now + INBOX_RESEND_AFTER_MS)
    else if (any > 0) setTimer(sql, "inbox_sweep", Math.min(now + 24 * HOUR, prevExpiry ?? Infinity))
    else if (prevExpiry !== null) setTimer(sql, "inbox_sweep", prevExpiry)
    else sql.exec("DELETE FROM vault_timers WHERE name = 'inbox_sweep'")
    await this.armAlarm()
    return { ok: true, value: { resent, deleted } }
  }

  /**
   * Polling floor (PR-02b): reads `GET /order` for open shipments and records each history entry as a provider
   * observation. Hourly while the webhook is not `active`, daily otherwise.
   */
  async pollStatus(tenantId: string, now: number = Date.now()): Promise<VaultResult<{ polled: number; changed: number; failed: number }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const sql = this.ctx.storage.sql
    await this.adoptInterrupted(now)
    const conn = readConnection(sql)
    const candidates = pollCandidates(sql, POLL_BATCH)
    const unresolved = sql
      .exec<{ slug: string }>("SELECT slug FROM shipments WHERE dispatch_state = 'reconciliation_needed' ORDER BY updated_at ASC LIMIT 5")
      .toArray()
    let polled = 0
    let changed = 0
    let failed = 0
    const key = conn ? await this.sellerKey(tenantId) : null
    // The unknown issue of a suspended gerai or a restricted seller waits until that ends: not a poll failure, and no
    // reason to poll every minute.
    const paused = unresolved.length > 0 && (this.restricted() || (await this.suspended(tenantId).catch(() => false)))
    if (key && unresolved.length > 0) {
      for (const u of unresolved) {
        if (this.dispatching.has(u.slug)) continue
        this.dispatching.add(u.slug)
        const rec = await this.reconcileNow(tenantId, u.slug, now).finally(() => this.dispatching.delete(u.slug))
        if (rec.ok) {
          polled++
          if (rec.value.state !== "reconciliation_needed") {
            changed++
          } else {
            // Rotate unresolved row to the back of `ORDER BY updated_at ASC LIMIT 5` so it never starves newer shipments.
            sql.exec("UPDATE shipments SET updated_at = ? WHERE slug = ? AND dispatch_state = 'reconciliation_needed'", now, u.slug)
          }
        } else {
          if (!paused) failed++
          sql.exec("UPDATE shipments SET updated_at = ? WHERE slug = ? AND dispatch_state = 'reconciliation_needed'", now, u.slug)
        }
      }
    }
    if (key && candidates.length > 0) {
      const client = publicClient(this.env, key.key, tenantId)
      for (const s of candidates) {
        try {
          const order = await client.getOrder(s.awb_number ? { trackingId: s.awb_number } : { orderId: s.mengantar_order_code! })
          polled++
          const res = await this.recordPolledOrder(tenantId, s.slug, order, readPolledOrder(order, now), now)
          if (res.changed) changed++
        } catch {
          failed++
          // A failing order moves to the back of the queue (it must never starve the healthy ones).
          sql.exec("UPDATE shipments SET last_polled_at = ? WHERE slug = ?", now, s.slug)
        }
      }
    }
    const active = readConnection(sql)?.webhook_state === "active"
    const fenced = (candidates.length > 0 || unresolved.length > 0) && !key
    this.ctx.storage.transactionSync(() => {
      flagStuck(sql, now)
      this.followClaimTickets(tenantId, now)
      expireClaims(sql, now)
      purgeDrafts(sql, now)
      if (conn && !fenced) sql.exec("UPDATE mengantar_connections SET last_polled_at = ?, last_sync_status = ?", now, failed > 0 ? `poll_failed:${failed}` : "ok")
      const interval = active ? POLL_INTERVAL_ACTIVE_MS : POLL_INTERVAL_INACTIVE_MS
      // Key not usable (rotation fence): try again soon, not in 24 h. A full batch with more overdue rows: continue soon.
      // pollCandidates orders by oldest poll first: if the next one is still overdue, the batch did not cover all.
      const next = candidates.length >= POLL_BATCH ? pollCandidates(sql, 1)[0] : undefined
      const backlog = !!next && Number((next as { last_polled_at?: number | null }).last_polled_at ?? 0) <= now - interval
      const stillUnresolved = sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM shipments WHERE dispatch_state = 'reconciliation_needed'").one().c > 0
      if (pollCandidates(sql, 1).length > 0 || stillUnresolved) setTimer(sql, "status_poll", now + (fenced ? 10 * 60_000 : backlog || (stillUnresolved && !paused) ? 60_000 : stillUnresolved ? 10 * 60_000 : interval))
      else sql.exec("DELETE FROM vault_timers WHERE name = 'status_poll'")
    })
    await this.armOutbox()
    return { ok: true, value: { polled, changed, failed } }
  }

  /** Idempotently populates the isolated demo tenant with synthetic 45-day operational data. */
  async seedDemo(tenantId: string, actorId: string, now: number): Promise<VaultResult<{ shipments: SeededShipmentIndexRow[]; senders: number; recipients: number }>> {
    const refused = this.refusal(tenantId)
    if (refused) return { ok: false, refused }
    const result = await seedDemoVault(this.ctx.storage.sql, this.env, tenantId, actorId, now)
    return { ok: true, value: result }
  }
}
