// Mengantar Public API client (TASK-201, DEC-204, ARCHITECTURE §4). Server only. Every response is Zod-parsed with
// `.passthrough()` so unknown fields are kept raw for audit; every call goes through the redacting transport.
import { z } from "zod"
import { MengantarError, request, type RawResponse, type TransportOptions } from "./transport"

export { MengantarError, scrubKey, KEY_PLACEHOLDER } from "./transport"
export type { TransportOptions } from "./transport"

// ---------------------------------------------------------------------------------------------------------------
// Schemas

const num = z.number()
const numOrNull = z.number().nullable().optional()

export const CourierRateSchema = z
  .object({
    unsupported: z.boolean().nullable().optional(),
    unsupported_cod: z.boolean().nullable().optional(),
    price: numOrNull,
    discountPercent: numOrNull,
    discount: numOrNull,
    /** The row is priced at the courier's flat rate for this route: `discountPercent` is 0 and `discount` a fixed amount. */
    isFlat: z.boolean().nullable().optional(),
    // v2.0.0: an extra promo on top of the seller discount; `estimatedSpecialPrice` already nets both.
    discountExtra: numOrNull,
    discountExtraPercent: numOrNull,
    cargoDiscountPercent: numOrNull,
    cargoDiscountExtra: numOrNull,
    cargoDiscountExtraPercent: numOrNull,
    codFee: numOrNull,
    estimatedPrice: numOrNull,
    estimatedSpecialPrice: numOrNull,
    cargoPrice: numOrNull,
    cargoDiscount: numOrNull,
    cargoEstimatedPrice: numOrNull,
    cargoEstimatedSpecialPrice: numOrNull,
    minimumWeightCargo: numOrNull,
    isDangerousGoodsSupported: z.boolean().nullable().optional(),
    unsupportedOriginSpx: z.boolean().nullable().optional(),
    unsupportedPickup: z.boolean().nullable().optional(),
    /** `SiCepat` only: no pickup from this origin (Seller Web shows "Pickup tidak tercover"). */
    unsupportedOriginSicepat: z.boolean().nullable().optional(),
    estimate_delivery: z.string().nullable().optional(),
    estimatedDate: z.string().nullable().optional(),
    /** `spx` only: open pickup slots by `YYYY-MM-DD` (v2.0.0). */
    pickupSchedule: z.record(z.string(), z.array(z.object({ start: z.string(), end: z.string() }).passthrough())).nullable().optional(),
  })
  .passthrough()
export type CourierRate = z.infer<typeof CourierRateSchema>

/** `courier=all` answers a map keyed by rate keys (`JNE`, `JNECargo`, `SAPLite`, …), a single courier one object. */
export const EstimateSchema = z.object({ success: z.literal(true), data: z.union([z.record(z.string(), CourierRateSchema), CourierRateSchema]) }).passthrough()

export const AreaSchema = z
  .object({
    _id: z.string(),
    COUNTRY_NAME: z.string().optional(),
    PROVINCE_NAME: z.string().optional(),
    CITY_NAME: z.string().optional(),
    DISTRICT_NAME: z.string().optional(),
    SUBDISTRICT_NAME: z.string().optional(),
    ZIP_CODE: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough()
export const AreaSearchSchema = z.object({ success: z.literal(true), data: z.array(AreaSchema) }).passthrough()

const historyText = z.string().nullable().optional().catch(null)
/**
 * One tracking entry (WIB `date`, oldest first). `code` is the courier's own code (JNE `D02`, `IP3`) or, for J&T, SPX
 * and Ninja, a status category; iDexpress sends none. Other keys (`name`, `phone`, `driverName`, `counter_name`,
 * `note`) are personal data: never store or return them. `status` / `statusCategory` were never seen live. `proofUrl`
 * (JNE, sometimes another courier) is a proof-of-delivery link: read it only through `deliveryProofs`, never store it.
 */
const OrderHistoryEntrySchema = z.object({ date: historyText, code: historyText, desc: historyText, status: historyText, statusCategory: historyText, proofUrl: historyText }).passthrough()
/** Proof photos and videos. Filled only by a lookup with `order_id`, by most couriers, and often empty. */
const ProofEntrySchema = z.object({ photo: historyText, video: historyText, status: historyText, date: historyText }).passthrough()

export const OrderItemSchema = z
  .object({
    _id: z.string().optional(),
    ORDER_ID: z.string().optional(),
    cnote_no: z.string().nullable().optional(),
    batch: z.string().nullable().optional(),
    batch_id: z.string().nullable().optional(),
    isPaid: z.boolean().optional(),
    /**
     * Deleted at Mengantar. Only the literal `true` counts; anything else (absent, a string, a number) reads as not
     * deleted, so a doubtful answer never frees an order. Read it through `readOrder`; `getOrder` never returns such
     * an order.
     */
    isDeleted: z.unknown().optional().transform((v) => v === true),
    /** Current status. `GET /order` answers the status category here (`DELIVERED`, `RTS`, …), `active` before the courier has news, `error` when the courier refused the order. */
    status: z.string().nullable().optional(),
    /** Only on the create answer; `GET /order` does not send it (production, 2026-12-24). */
    statusCategory: z.string().nullable().optional(),
    /** ISO text whose zone is unreliable: some couriers' WIB times carry a `Z` (production, 2026-12-24). */
    lastStatusChange: z.string().nullable().optional().catch(null),
    destinationMark: z.string().nullable().optional(),
    DESTINATION_CODE: z.string().nullable().optional(),
    WEIGHT: z.union([z.string(), z.number()]).nullable().optional(),
    COD_FEE: z.union([z.string(), z.number()]).nullable().optional(),
    COD_AMOUNT: z.union([z.string(), z.number()]).nullable().optional(),
    estimatedSpecialPrice: numOrNull,
    history: z.array(OrderHistoryEntrySchema).nullable().optional(),
    proofHistory: z.array(ProofEntrySchema).nullable().optional().catch(null),
    /** The order's own return address differs from its pickup address. The `RETURN_*` fields beside it are never read. */
    isReturnAddressDifferent: z.boolean().nullable().optional().catch(null),
  })
  .passthrough()
export type OrderItem = z.infer<typeof OrderItemSchema>

export type DeliveryProof = { kind: "photo" | "video"; url: string; status: string | null; date: string | null }
/** The https proof links of one order, each once; empty, http and malformed links are dropped. */
export function deliveryProofs(order: OrderItem | null): DeliveryProof[] {
  const out = new Map<string, DeliveryProof>()
  const add = (kind: DeliveryProof["kind"], link: string | null | undefined, status: string | null | undefined, date: string | null | undefined) => {
    const url = URL.parse((link ?? "").trim())
    if (url?.protocol === "https:" && !url.username && !url.password && !out.has(url.href)) out.set(url.href, { kind, url: url.href, status: status ?? null, date: date ?? null })
  }
  for (const p of order?.proofHistory ?? []) {
    add("photo", p.photo, p.status, p.date)
    add("video", p.video, p.status, p.date)
  }
  for (const h of order?.history ?? []) add("photo", h.proofUrl, h.statusCategory ?? h.code, h.date)
  return [...out.values()]
}

export const CreateOrderSchema = z
  .object({
    success: z.boolean(),
    data: z.array(OrderItemSchema).default([]),
    batch_id: z.string().nullable().optional(),
    batch: z.string().nullable().optional(),
    errors: z.array(z.unknown()).optional(),
    ordersClosedDestination: z.array(z.unknown()).optional(),
    idempotentReplayed: z.boolean().optional(),
  })
  .passthrough()
export type CreateOrderResult = z.infer<typeof CreateOrderSchema>

export const OrderListSchema = z
  .object({
    success: z.literal(true),
    data: z.union([z.array(OrderItemSchema), OrderItemSchema]),
    nextCursor: z.string().nullable().optional(),
  })
  .passthrough()

export const InvoiceItemSchema = z
  .object({
    _id: z.string().optional(),
    type: z.string().optional(),
    amount: num.optional(),
    balanceAmount: numOrNull,
    createdAt: z.string().optional(),
    /** v2.1.0: last change (ISO 8601 UTC); the `updatedSince` sync resumes from it. */
    updatedAt: z.string().nullable().optional(),
    subItems: z.array(z.object({ amount: num.optional() }).passthrough()).optional(),
  })
  .passthrough()
export const InvoicesSchema = z
  .object({
    success: z.literal(true),
    data: z.array(InvoiceItemSchema),
    balance: numOrNull,
    nextCursor: z.string().nullable().optional(),
  })
  .passthrough()
export type InvoicesResult = z.infer<typeof InvoicesSchema>

/** `GET /address?fields=_id,isReturnDifferentFromPickup`: whether a saved pickup address returns parcels elsewhere. */
export const AddressReturnSchema = z.object({ success: z.literal(true), data: z.array(z.object({ _id: z.string(), isReturnDifferentFromPickup: z.boolean().nullable().optional() }).passthrough()) }).passthrough()

/** `PUT /address/{id}` answers the whole address; only the return flag is read. */
const ReturnOffSchema = z.object({ success: z.literal(true), data: z.object({ isReturnDifferentFromPickup: z.literal(false) }).passthrough() }).passthrough()

export const SaveAddressSchema = z.object({ success: z.literal(true), _id: z.string().optional(), data: z.object({ _id: z.string() }).passthrough().optional() }).passthrough()
/**
 * `JNE`, `SiCepat`, `Sap`, `iDexpress`, `JT` answer `data: <count>` with a top-level `cnote_no`; `lion`, `anteraja`,
 * `pos`, `spx` answer `data: { cnote_no, count }` (docs "Pay unpaid").
 */
export const PayUnpaidSchema = z
  .object({
    success: z.literal(true),
    data: z.union([num, z.object({ count: num.nullable().optional(), cnote_no: z.array(z.string().nullable()).nullable().optional() }).passthrough()]).nullable().optional(),
    cnote_no: z.array(z.string().nullable()).nullable().optional(),
  })
  .passthrough()
/** `success` only says the request was processed; `deletedCount` says what was deleted (docs "Delete orders"). */
export const DeleteOrderSchema = z.object({ success: z.boolean(), message: z.string().nullable().optional(), deletedCount: numOrNull,
  /** `lion`, `anteraja`, `pos`, `spx`: the orders the courier refused to cancel, each with its reason (provider text). */
  errorMessages: z.array(z.string()).nullable().optional().catch(null) }).passthrough()

const CourierScoreSchema = z.object({ total: numOrNull, delivered: numOrNull, rts: numOrNull, undelivered: numOrNull, inProgress: numOrNull, rate: numOrNull }).passthrough()
/** GET /getReceiverScoreByNumberUser — COD history across every Mengantar seller; `average_score` may carry `≈`. */
export const ReceiverScoreSchema = z
  .object({
    success: z.literal(true),
    data: z
      .object({
        phone: z.string().optional(),
        summary: z.object({ average_number: z.number().nullable().optional(), average_score: z.string().nullable().optional() }).passthrough().nullable().optional(),
      })
      .catchall(z.unknown()),
  })
  .passthrough()
export interface ReceiverScore {
  /** `A`..`E-`, or null when no courier has data (`-`). */
  grade: string | null
  /** True when Mengantar marked the grade `≈` (fewer than 4 transactions combined). */
  approximate: boolean
  /** Average delivered rate on a 0–10 scale; null without data. */
  averageRate: number | null
  /** COD orders counted across couriers (delivered + rts + undelivered). */
  total: number
  delivered: number
  rts: number
}

export const DropshipperSchema = z.object({ id: z.string(), name: z.string(), phone: z.string() }).passthrough()
export const DropshipperSaveSchema = z.object({ success: z.literal(true), data: DropshipperSchema }).passthrough()
export const DropshipperListSchema = z.object({ success: z.literal(true), data: z.array(DropshipperSchema).default([]) }).passthrough()
export const SimulationSchema = z.object({ success: z.literal(true), data: z.object({ orderId: z.string().optional(), trackingNumber: z.string().nullable().optional(), statusCategory: z.string().optional() }).passthrough() }).passthrough()

// Tickets (Public API 2.3.0, `/ticket`, DEC-275). Values are kept as strings so a new status or category never fails
// a whole sync; callers narrow them.
const strOrNull = z.string().nullable().optional()
const boolOrNull = z.boolean().nullable().optional()

export const TicketMessageSchema = z
  .object({ from: z.string(), senderName: strOrNull, message: strOrNull, attachments: z.array(z.string()).nullable().optional(), createdAt: strOrNull })
  .passthrough()
export type TicketMessage = z.infer<typeof TicketMessageSchema>

export const TicketSchema = z
  .object({
    ticketId: z.string().min(1),
    type: z.string(),
    courier: strOrNull,
    trackingId: strOrNull,
    orderId: strOrNull,
    category: strOrNull,
    priority: strOrNull,
    status: z.string(),
    claimResult: strOrNull,
    claimAmount: numOrNull,
    packageReceived: strOrNull,
    isPrioritized: boolOrNull,
    priorityProgress: strOrNull,
    isForceClosed: boolOrNull,
    lastReplyFrom: strOrNull,
    lastReplyAt: strOrNull,
    createdAt: strOrNull,
    updatedAt: z.string(),
    forceClosedReason: strOrNull,
    returnClaimDeadline: strOrNull,
    lostClaimDeadline: strOrNull,
    damagedClaimDeadline: strOrNull,
    isPastDeadline: boolOrNull,
    /** Detail, create: the whole conversation, oldest first. Absent on a list item. */
    messages: z.array(TicketMessageSchema).optional(),
  })
  .passthrough()
export type Ticket = z.infer<typeof TicketSchema>

export const TicketListSchema = z.object({ success: z.literal(true), data: z.array(TicketSchema), total: numOrNull, nextCursor: strOrNull }).passthrough()
export const TicketOneSchema = z.object({ success: z.literal(true), data: TicketSchema, warning: strOrNull }).passthrough()
export const TicketReplySchema = z
  .object({ success: z.literal(true), data: z.object({ message: TicketMessageSchema, ticketId: z.string(), status: z.string(), claimResult: strOrNull }).passthrough() })
  .passthrough()
export const TicketAttachmentSchema = z
  .object({ success: z.literal(true), data: z.object({ url: z.string().url(), fileName: z.string(), fileType: z.string(), size: num }).passthrough() })
  .passthrough()

export const TICKET_TYPES = ["order", "rts", "damaged"] as const
export type TicketType = (typeof TICKET_TYPES)[number]
/** Categories Create ticket accepts (`Others` and `UpdatedbySystem` are read-only). */
export const TICKET_CATEGORIES = ["StuckProgress", "RequestRedelivery", "RequestUpdateStatus", "RequestTakeself", "CancelShipment", "RequestHold"] as const
export type TicketCategory = (typeof TICKET_CATEGORIES)[number]
export const TICKET_PRIORITIES = ["Medium", "High", "Urgent"] as const
export type TicketPriority = (typeof TICKET_PRIORITIES)[number]

export interface CreateTicketInput {
  courier: Courier | "all"
  trackingId: string
  type: TicketType
  /** Required for `order`; ignored for a claim. */
  category?: TicketCategory
  /** `order` only; a claim always gets `Medium`. */
  priority?: TicketPriority
  /** Required for `rts` and `damaged`. */
  packageReceived?: "received" | "not_received"
  message: string
  attachments?: string[]
}

export interface ListTicketsQuery {
  courier?: Courier | "all"
  ticketId?: string
  trackingId?: string
  trackingIds?: string[]
  type?: TicketType | TicketType[]
  status?: string[]
  /** ISO 8601 with a timezone, or a WIB `YYYY-MM-DD`. */
  updatedFrom?: string
  sort?: "updatedAt" | "createdAt"
  asc?: 1 | -1
  size?: number
  cursor?: string | null
}

export type TicketRef = { ticketId: string } | { courier: Courier | "all"; trackingId: string; type: TicketType }

// ---------------------------------------------------------------------------------------------------------------
// Client

/** Shipment names accepted by estimate/order (case-sensitive per Mengantar docs). */
export const COURIERS = ["JNE", "SiCepat", "Sap", "iDexpress", "JT", "lion", "anteraja", "pos", "spx"] as const
export type Courier = (typeof COURIERS)[number]

function parse<T>(schema: z.ZodType<T>, raw: RawResponse, path: string): T {
  const r = schema.safeParse(raw.json)
  if (!r.success) {
    // Never echo provider text (it may contain the keyed URL and is not Indonesian UI copy).
    throw new MengantarError("envelope", path, raw.status, "UNEXPECTED_SHAPE", "Respons Mengantar tidak sesuai format.")
  }
  return r.data
}

export interface EstimateQuery {
  originId: string
  destinationId: string
  courier: Courier | "all"
  /** Integer kg or decimal kg for sub-kg services (spec 02 §1). */
  weightKg: number
  codAmountIdr?: number
  dangerousGoods?: boolean
}

/** `courier=all` rate keys that differ from the catalog service code (v2.0.0 answers `SAP`, books `Sap`). */
export const RATE_KEY_ALIASES: Record<string, string> = { SAP: "Sap", SAPCargo: "SapCargo" }

export interface CreateOrderInput {
  courier: Courier
  /** `time_id` and `volume` are required for `scheduledPickup` and must be omitted for `dropOff` (v2.0.0). */
  pickup: { type: "scheduledPickup"; address_id: string; time_id: string; volume: PickupVolume } | { type: "dropOff"; address_id: string }
  orders: Array<Record<string, unknown>>
}

export type PickupVolume = "volumeMotor" | "volumeMobil" | "volumeTruck"

/** Vehicle for a scheduled pickup from the batch's billable weight (< 20 kg motor, < 100 kg car, else truck). */
export const pickupVolume = (billableGram: number): PickupVolume => (billableGram < 20_000 ? "volumeMotor" : billableGram < 100_000 ? "volumeMobil" : "volumeTruck")

/** WIB wall clock (UTC+7, no DST). */
const wib = (ms: number) => {
  const d = new Date(ms + 7 * 3_600_000)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() }
}
const pad = (n: number) => String(n).padStart(2, "0")

/** Couriers without Sunday pickups (docs "Get Time", `courier` rules): create-order refuses such a slot with a 400. */
const NO_SUNDAY_PICKUP: ReadonlySet<string> = new Set(["JNE", "anteraja"])
/** Whether `courier` picks up on a slot date (`MM-DD-YYYY`, the WIB calendar day). */
export function picksUpOn(courier: string, date: string): boolean {
  const [m, d, y] = date.split("-").map(Number)
  return !(NO_SUNDAY_PICKUP.has(courier) && new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() === 0)
}

/**
 * Next pickup slot for `POST /time`: the earliest whole hour 09:00–18:00 WIB at least `leadMinutes` (default 120, stricter
 * than Mengantar's 90) from now; after the cut-off it rolls to 10:00 the next day. `spxWindows` (estimate
 * `pickupSchedule`) narrows the choice to an open SPX slot; a `courier` skips the days it does not pick up. Returns `date` as MM-DD-YYYY and `time` as `HH:00`.
 */
export function nextPickupSlot(nowMs: number, leadMinutes = 120, spxWindows?: Record<string, Array<{ start: string; end: string }>> | null, courier?: string): { date: string; time: string; startsAtMs: number } | null {
  for (let day = 0; day < 3; day++) {
    const base = wib(nowMs + day * 86_400_000)
    const date = `${pad(base.m)}-${pad(base.d)}-${base.y}`
    if (courier && !picksUpOn(courier, date)) continue
    const firstHour = day === 0 ? 9 : 10
    for (let h = firstHour; h <= 18; h++) {
      const startsAtMs = Date.UTC(base.y, base.m - 1, base.d, h - 7, 0)
      if (startsAtMs - nowMs < leadMinutes * 60_000) continue
      const iso = `${base.y}-${pad(base.m)}-${pad(base.d)}`
      if (spxWindows) {
        const slots = spxWindows[iso] ?? []
        const hh = `${pad(h)}:00`
        if (!slots.some((s) => s.start <= hh && hh < s.end)) continue
      }
      return { date, time: `${pad(h)}:00`, startsAtMs }
    }
  }
  return null
}

/** Pos Indonesia COD eligibility refusal (403 with `status` new_seller / insufficient / blocked), else null. */
export function posCodRefusal(err: unknown): { status: "new_seller" | "insufficient" | "blocked"; deliveredRate: number | null; minimumDeliveredRate: number } | null {
  if (!(err instanceof MengantarError) || err.status !== 403) return null
  const b = err.body as { status?: unknown; deliveredRate?: unknown; minimumDeliveredRate?: unknown } | null
  if (b?.status !== "new_seller" && b?.status !== "insufficient" && b?.status !== "blocked") return null
  return { status: b.status, deliveredRate: typeof b.deliveredRate === "number" ? b.deliveredRate : null, minimumDeliveredRate: typeof b.minimumDeliveredRate === "number" ? b.minimumDeliveredRate : 82 }
}

/** `409 TICKET_ALREADY_EXISTS` names the ticket that already exists (`data.existingTicket`), else null. */
export function existingTicketOf(err: unknown): { ticketId: string; status: string | null } | null {
  if (!(err instanceof MengantarError) || err.code !== "TICKET_ALREADY_EXISTS") return null
  const t = (err.body as { data?: { existingTicket?: { ticketId?: unknown; status?: unknown } } } | null)?.data?.existingTicket
  return typeof t?.ticketId === "string" && t.ticketId ? { ticketId: t.ticketId, status: typeof t.status === "string" ? t.status : null } : null
}

const GRADE = /^(≈)?\s*([A-E]-?)$/

/** Parses the receiver-score response into a stable shape (grade without the `≈`, totals across couriers). */
export function receiverScoreOf(data: z.infer<typeof ReceiverScoreSchema>["data"]): ReceiverScore {
  const raw = (data.summary?.average_score ?? "-").trim()
  const m = GRADE.exec(raw)
  let total = 0
  let delivered = 0
  let rts = 0
  for (const [k, v] of Object.entries(data)) {
    if (k === "summary" || !v || typeof v !== "object") continue
    const c = CourierScoreSchema.safeParse(v)
    if (!c.success) continue
    total += c.data.total ?? 0
    delivered += c.data.delivered ?? 0
    rts += c.data.rts ?? 0
  }
  return { grade: m ? m[2]! : null, approximate: !!m?.[1], averageRate: data.summary?.average_number ?? null, total, delivered, rts }
}

export class MengantarPublicClient {
  constructor(private readonly opts: TransportOptions) {}

  async searchArea(keyword: string) {
    const raw = await request(this.opts, { method: "GET", path: "/address/search", query: { keyword } })
    return parse(AreaSearchSchema, raw, "/address/search").data
  }

  async estimate(q: EstimateQuery) {
    const raw = await request(this.opts, {
      method: "GET",
      path: "/order/estimate",
      query: { origin_id: q.originId, destination_id: q.destinationId, courier: q.courier, weight: q.weightKg, COD_AMOUNT: q.codAmountIdr, isDangerousGoods: q.dangerousGoods ? "true" : undefined },
    })
    const data = parse(EstimateSchema, raw, "/order/estimate").data
    // Normalise to a map keyed by rate key.
    return ("price" in data || "unsupported" in data ? { [q.courier]: data as CourierRate } : (data as Record<string, CourierRate>)) as Record<string, CourierRate>
  }

  /** POST /address: registers (or updates with `_id`) a pickup address from an area id; returns the address `_id`. */
  /** POST /address (add) or PUT /address/{id} (update). v2.0.0 fields: `PICKUP_PIC` + `PICKUP_PIC_PHONE` are required on add;
   *  `pinpointData` is required for a Pos Indonesia scheduled pickup. */
  async saveAddress(input: { _id?: string; areaId: string; name: string; pic?: string; phone: string; address: string; pinpoint?: { lat: number; lng: number } | null }): Promise<string> {
    const body = { PICKUP_AUTOFILL: input.areaId, PICKUP_NAME: input.name, PICKUP_PIC: input.pic ?? input.name, PICKUP_PIC_PHONE: input.phone, PICKUP_ADDRESS: input.address, ...(input.pinpoint ? { pinpointData: input.pinpoint } : {}) }
    const path = input._id ? `/address/${encodeURIComponent(input._id)}` : "/address"
    const raw = await request(this.opts, { method: input._id ? "PUT" : "POST", path, body })
    const out = parse(SaveAddressSchema, raw, "/address")
    const id = out.data?._id ?? out._id
    if (!id) throw new MengantarError("envelope", "/address", raw.status, "UNEXPECTED_SHAPE", "Alamat jemput tidak tersimpan di Mengantar.")
    return id
  }

  /**
   * PUT /address/{id} "Turn off a different return address": only the flag is sent, so Mengantar clears the return
   * fields and keeps every other one. Orders created before keep their address. An answer that does not say `false`
   * throws as an unknown outcome.
   */
  async disableReturnAddress(addressId: string): Promise<void> {
    const raw = await request(this.opts, { method: "PUT", path: `/address/${encodeURIComponent(addressId)}`, body: { isReturnDifferentFromPickup: false } })
    parse(ReturnOffSchema, raw, "/address")
  }

  /** Whether the saved address sends returns elsewhere (set in Seller Web); null when the account has no such address. */
  async returnsElsewhere(addressId: string): Promise<boolean | null> {
    const raw = await request(this.opts, { method: "GET", path: "/address", query: { fields: "_id,isReturnDifferentFromPickup" } })
    const a = parse(AddressReturnSchema, raw, "/address").data.find((x) => x._id === addressId)
    return a ? a.isReturnDifferentFromPickup === true : null
  }

  /** POST /time: reserves one pickup slot (`date` MM-DD-YYYY, `time` two-digit hour "09:00".."20:00"); returns its `_id`. */
  async reserveTime(addressId: string, date: string, time: string): Promise<string> {
    if (!/^\d{2}-\d{2}-\d{4}$/.test(date) || !/^(09|1\d|20):00$/.test(time)) throw new MengantarError("envelope", "/time", null, "PICKUP_TIME_INVALID", "Jam penjemputan tidak valid.")
    const raw = await request(this.opts, { method: "POST", path: "/time", body: { address_id: addressId, date, time } })
    const out = parse(SaveAddressSchema, raw, "/time")
    const id = out.data?._id ?? out._id
    if (!id) throw new MengantarError("envelope", "/time", raw.status, "UNEXPECTED_SHAPE", "Slot penjemputan tidak tersedia.")
    return id
  }

  /** POST /order with the mandatory idempotencyKey (1–50 chars). Replays are surfaced via `idempotentReplayed`. */
  async createOrder(input: CreateOrderInput, idempotencyKey: string): Promise<CreateOrderResult> {
    if (!/^\S.{0,48}\S$|^\S$/.test(idempotencyKey) || idempotencyKey.length > 50) throw new MengantarError("envelope", "/order", null, "IDEMPOTENCY_KEY_INVALID", "Kunci idempotensi tidak valid.")
    const raw = await request(this.opts, { method: "POST", path: "/order", body: input, headers: { idempotencyKey }, timeoutMs: 15_000 })
    const out = parse(CreateOrderSchema, raw, "/order")
    if (raw.headers.get("idempotent-replayed") === "true") out.idempotentReplayed = true
    return out
  }

  /**
   * The order as it is now, by ORDER_ID or AWB (history in Asia/Jakarta `DD-MM-YYYY HH:mm`). Null = not listed, or
   * listed as deleted: an order Mengantar marks `isDeleted: true` is never returned as an order that exists.
   */
  async getOrder(by: { orderId: string } | { trackingId: string }): Promise<OrderItem | null> {
    const item = await this.readOrder(by)
    return item?.isDeleted ? null : item
  }

  /**
   * The same read with a deleted order included (`isDeleted: true`), for the caller that must tell "deleted" from
   * "not listed". Null = not listed, which proves nothing about the order.
   */
  async readOrder(by: { orderId: string } | { trackingId: string }): Promise<OrderItem | null> {
    const raw = await request(this.opts, { method: "GET", path: "/order", query: "orderId" in by ? { order_id: by.orderId } : { tracking_id: by.trackingId } })
    const data = parse(OrderListSchema, raw, "/order").data
    const item = Array.isArray(data) ? data[0] : data
    return item ?? null
  }

  /**
   * Listing with cursor pagination. `keyword` searches the order number, the AWB and the receiver name only (never
   * `destinationMark`); `dateRange` counts whole WIB days of `createdAt`.
   */
  async listOrders(query: { batch?: string; keyword?: string; size?: number; cursor?: string | null; dateRange?: { startDate: string; endDate: string } }) {
    const raw = await request(this.opts, {
      method: "GET",
      path: "/order",
      query: { batch: query.batch, keyword: query.keyword, size: query.size ?? 100, cursor: query.cursor ?? undefined, dateRange: query.dateRange ? JSON.stringify(query.dateRange) : undefined },
    })
    const p = parse(OrderListSchema, raw, "/order")
    return { items: Array.isArray(p.data) ? p.data : [p.data], nextCursor: p.nextCursor ?? null }
  }

  /**
   * `updatedSince` (v2.1.0, ISO 8601): only invoices changed at or after it, oldest change first; page on with
   * `cursor` only (a cursor of the other list shape is refused with 400). `timeoutMs` bounds a read a user waits for.
   */
  async invoices(query: { cursor?: string | null; size?: number; invoiceFilter?: string; dateRange?: { startDate: string; endDate: string }; updatedSince?: string }, timeoutMs?: number): Promise<InvoicesResult> {
    const raw = await request(this.opts, {
      method: "GET",
      timeoutMs,
      path: "/invoices",
      query: { size: query.size ?? 50, cursor: query.cursor ?? undefined, invoiceFilter: query.invoiceFilter ?? "all", dateRange: query.dateRange ? JSON.stringify(query.dateRange) : undefined, updatedSince: query.updatedSince },
    })
    return parse(InvoicesSchema, raw, "/invoices")
  }

  /**
   * `idempotencyKey` (v2.1.0, optional, 24 h): a retry with the same key and body replays the first answer; a retry
   * while the first runs gets 409 `IDEMPOTENCY_REQUEST_IN_PROGRESS`. Every error carries a `code`.
   */
  async payUnpaid(courier: Courier, batchId: string, idempotencyKey?: string) {
    if (!/^[0-9a-f]{24}$/i.test(batchId)) throw new MengantarError("envelope", "/order/pay-unpaid", null, "BATCH_ID_INVALID", "batch_id tidak valid.")
    if (idempotencyKey !== undefined && (!/^\S.{0,48}\S$|^\S$/.test(idempotencyKey) || idempotencyKey.length > 50)) throw new MengantarError("envelope", "/order/pay-unpaid", null, "IDEMPOTENCY_KEY_INVALID", "Kunci idempotensi tidak valid.")
    const raw = await request(this.opts, { method: "POST", path: "/order/pay-unpaid", body: { courier, batch_id: batchId }, ...(idempotencyKey ? { headers: { idempotencyKey } } : {}) })
    const out = parse(PayUnpaidSchema, raw, "/order/pay-unpaid")
    return { ...out, idempotentReplayed: raw.headers.get("idempotent-replayed") === "true" || (out as { idempotentReplayed?: unknown }).idempotentReplayed === true }
  }

  /** GET /getReceiverScoreByNumberUser: one phone per call. 403 (not whitelisted) and 429 (daily limit) are thrown. */
  async receiverScore(phone: string): Promise<ReceiverScore> {
    const digits = phone.replace(/\D/g, "")
    if (digits.length < 8 || digits.length > 15) throw new MengantarError("envelope", "/getReceiverScoreByNumberUser", null, "PHONE_INVALID", "Nomor HP tidak valid.")
    const raw = await request(this.opts, { method: "GET", path: "/getReceiverScoreByNumberUser", query: { search: digits } })
    return receiverScoreOf(parse(ReceiverScoreSchema, raw, "/getReceiverScoreByNumberUser").data)
  }

  /** POST /dropshippers: idempotent on exact (name, phone); 403 when the feature is off for the seller account. */
  async saveDropshipper(name: string, phone: string) {
    const raw = await request(this.opts, { method: "POST", path: "/dropshippers", body: { name: name.trim(), phone: phone.trim() } })
    return parse(DropshipperSaveSchema, raw, "/dropshippers").data
  }

  async searchDropshippers(search: string, page = 1) {
    const q = search.replace(/[()[\]{}]/g, "").trim()
    const raw = await request(this.opts, { method: "GET", path: "/dropshippers", query: { search: q || undefined, page, perPage: 20 } })
    return parse(DropshipperListSchema, raw, "/dropshippers").data
  }

  /** POST /order/simulation (sandbox only; 404 in production): moves one order to ON DELIVERY / DELIVERED / RTS. */
  async simulateStatus(courier: Courier, orderId: string, statusCategory: "ON DELIVERY" | "DELIVERED" | "RTS") {
    const raw = await request(this.opts, { method: "POST", path: "/order/simulation", body: { courier, orderId, statusCategory } })
    return parse(SimulationSchema, raw, "/order/simulation").data
  }

  /** DELETE /order by `_id` (`ids`; anything else is refused with 400) or by order number (`orderIds`), never both. */
  async deleteOrders(courier: Courier, orders: { ids: string[] } | { orderIds: string[] }) {
    const raw = await request(this.opts, { method: "DELETE", path: "/order", body: { courier, ...orders } })
    return parse(DeleteOrderSchema, raw, "/order")
  }

  // ---- Tickets (Public API 2.3.0) --------------------------------------------------------------------------------

  /**
   * POST /ticket. Safe to retry: one ticket per tracking number and type (`TICKET_ALREADY_EXISTS` carries
   * `data.existingTicket` in the error body). `warning` is set only for a claim past the courier deadline.
   */
  async createTicket(input: CreateTicketInput): Promise<{ ticket: Ticket; warning: string | null }> {
    const body: Record<string, unknown> = { courier: input.courier, trackingId: input.trackingId, type: input.type, message: input.message }
    if (input.type === "order") {
      body.category = input.category
      if (input.priority) body.priority = input.priority
    } else body.packageReceived = input.packageReceived
    if (input.attachments?.length) body.attachments = input.attachments
    const raw = await request(this.opts, { method: "POST", path: "/ticket", body })
    const out = parse(TicketOneSchema, raw, "/ticket")
    return { ticket: out.data, warning: out.warning ?? null }
  }

  /** POST /ticket/attachment: one photo or video as `multipart/form-data` field `file`; returns its public URL. */
  async uploadTicketAttachment(file: Blob, fileName: string) {
    const form = new FormData()
    form.append("file", file, fileName)
    const raw = await request(this.opts, { method: "POST", path: "/ticket/attachment", form, timeoutMs: 30_000 })
    return parse(TicketAttachmentSchema, raw, "/ticket/attachment").data
  }

  /** GET /ticket: headers only (no conversation). `nextCursor` is null on the last page (Mengantar sends ""). */
  async listTickets(q: ListTicketsQuery = {}): Promise<{ items: Ticket[]; total: number | null; nextCursor: string | null }> {
    const list = (v: string | string[] | undefined) => (Array.isArray(v) ? (v.length ? v.join(",") : undefined) : v)
    const raw = await request(this.opts, {
      method: "GET",
      path: "/ticket",
      query: {
        courier: q.courier,
        ticketId: q.ticketId,
        trackingId: q.trackingId,
        trackingIds: list(q.trackingIds),
        type: list(q.type),
        status: list(q.status),
        updatedFrom: q.updatedFrom,
        sort: q.sort,
        asc: q.asc,
        size: q.size,
        cursor: q.cursor ?? undefined,
      },
    })
    const p = parse(TicketListSchema, raw, "/ticket")
    return { items: p.data, total: p.total ?? null, nextCursor: p.nextCursor ? p.nextCursor : null }
  }

  /** GET /ticket/detail by ticket number, or by courier + tracking number + type (never both). */
  async getTicket(ref: TicketRef): Promise<Ticket> {
    const query = "ticketId" in ref ? { ticketId: ref.ticketId } : { courier: ref.courier, trackingId: ref.trackingId, type: ref.type }
    const raw = await request(this.opts, { method: "GET", path: "/ticket/detail", query })
    return parse(TicketOneSchema, raw, "/ticket/detail").data
  }

  /** POST /ticket/reply. NOT idempotent: a resend is stored twice, so on an ambiguous outcome read the detail back. */
  async replyTicket(input: { courier: Courier | "all"; trackingId: string; type: TicketType; message: string; attachments?: string[] }) {
    const body: Record<string, unknown> = { courier: input.courier, trackingId: input.trackingId, type: input.type, message: input.message }
    if (input.attachments?.length) body.attachments = input.attachments
    const raw = await request(this.opts, { method: "POST", path: "/ticket/reply", body })
    return parse(TicketReplySchema, raw, "/ticket/reply").data
  }
}
