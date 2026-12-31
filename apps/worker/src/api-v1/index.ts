// Partner OpenAPI `/api/v1` (TASK-503, PR-21, DEC-214, spec 08 §1–3) on `app.`. One route table is the single source:
// it drives runtime validation (Zod), scope checks, the handlers AND `/api/v1/openapi.json` (OpenAPI 3.1 built with
// `z.toJSONSchema`). Bearer `gx_live_…` only — cookies are ignored; no CSRF surface. Errors: stable English
// `error.code` + Indonesian `error.message`. Counter payment/payout mutations are intentionally absent (POS-only).
import { z } from "zod"
import { AppError, fail, fromError, ok } from "../http/envelope"
import { clientIp, ipGroup } from "../http/request"
import { searchAreas } from "../couriers/areas"
import { PROVIDER_UNAVAILABLE_MESSAGE } from "../pricing/quote/messages"
import { cashierCard, frozenFrom, MAX_GOODS_VALUE_IDR, ownerCard, parseQuoteInput, runQuote } from "../pricing/quote/service"
import { TEMPLATE_HEADERS } from "@gx/domain/bulk"
import { cleanText } from "@gx/domain/contacts"
import { normalizeSlug } from "@gx/domain/slug"
import { zodFieldErrors, zodMessage } from "../http/zod-errors"
import { projectFor } from "../dto/projection"
import { vaultFor } from "../do/gerai-vault/stub"
import { escposBytes, labelsPdf, rollLines } from "@gx/thermal-print"
import { enqueue, parseRows, platformOf } from "../bulk/service"
import { healRejectedKey } from "../do/gerai-vault/credentials/rotation"
import type { NoResiCode } from "../do/gerai-vault/dispatch/cause"
import { primaryHost } from "../hostnames/service"
import { periodFromParams, previousOf, resolvePreset } from "@gx/domain/period"
import { authenticate, type ApiKeyPrincipal, type Scope } from "./keys"

export type { Route }

/** The cap ledger lives in the tenant object (tenant 0022); keys without `shipments:issue` never reach it. */
const spendOf = (k: ApiKeyPrincipal) => ({ keyId: k.keyId, capIdr: k.dailyIssueCapIdr })

type Ctx = { env: Env; key: ApiKeyPrincipal; actor: string; params: Record<string, string>; query: URLSearchParams; body: unknown; exec: ExecutionContext }
type Handler = (c: Ctx) => Promise<Response>
/** [status, `error.code`, meaning]. The ones every route shares are added in `errorsOf`. */
type RouteError = [status: number, code: string, meaning: string]

interface Route {
  method: "GET" | "POST"
  path: string
  scope: Scope
  summary: string
  description?: string
  query?: z.ZodObject
  body?: z.ZodType
  /**
   * The caller must send an `Idempotency-Key`. The key is not stored: the tenant object issues and pays an INV, and turns
   * a batch into INVs, at most once whatever key a repeat carries, and the handler answers a repeat with the outcome.
   */
  idempotent?: boolean
  /** Success status when it is not 200. */
  status?: 201
  /** Schema of `data` in the success envelope; documentation only, checked against real answers in the tests. */
  response?: z.ZodType
  /** Refusals of this route's own, listed in `openapi.json`. */
  errors?: RouteError[]
  /** Response headers beside the usual ones. */
  headers?: Record<string, { description: string; schema: object }>
  /** Binary answers: the media types returned instead of the JSON envelope. */
  produces?: string[]
  handler: Handler
}

/** An INV as people write it: `8k4m2p7`, `8K4M2P7` or `INV 8K4M2P7` → the slug (the pattern accepts what `normalizeSlug` does). */
export const INV_CODE = z
  .string()
  .regex(/^\s*(?:[Ii][Nn][Vv]\s*[:#-]?\s*)?#?[2-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{7}\s*$/)
  .transform((v) => normalizeSlug(v)!)
  .describe("INV code in any spelling: 8k4m2p7, 8K4M2P7 or INV 8K4M2P7")
const slug = z.string().regex(/^[23456789abcdefghjkmnpqrstvwxyz]{7}$/).describe("INV slug, e.g. 8k4m2p7")
const AREA = z.string().regex(/^[0-9a-f]{24}$/).describe("Mengantar area id (from GET /areas)")
// What a key may read of the shipment row. A column added later stays out until it is listed here.
const SHIPMENT_FIELDS = [
  ...["slug", "status", "dispatch_state", "dispatch_error", "provider_status", "entry_channel", "bulk_batch_id", "pickup_batch_id", "outlet_id", "quote_snapshot_id"],
  ...["courier_code", "service_code", "is_cargo", "awb_number", "sorting_code", "mengantar_order_code", "mengantar_order_item_id", "mengantar_batch_code", "mengantar_batch_object_id"],
  ...["created_at", "updated_at", "issued_at", "cancelled_at", "first_printed_at", "print_count", "prohibited_ack_at"],
  ...["last_provider_event_at", "provider_status_conflict_at", "conflict_resolved_at", "stuck_attention_at", "custody_stage", "custody_at"],
  ...["content_declaration_text", "item_quantity", "actual_weight_gram", "billable_weight_gram", "provider_echoed_weight_kg_text", "mask_preset"],
  ...["cod_fee_mode", "payment_sync_state", "counter_payment_status", "counter_payment_method", "counter_paid_at", "quote_drift", "provider_cod_fee_raw_text"],
  ...["publish_shipping_idr", "packing_addon_idr", "counter_service_fee_idr", "promo_discount_idr", "insurance_fee_idr", "cod_goods_amount_idr", "cod_service_fee_idr", "cod_collection_total_idr", "counter_due_idr", "counter_total_paid_idr", "sender_cod_payable_idr", "sender_cod_paid_idr"],
  // Owner money: `project` still strips these without `finance:read`.
  ...["gerai_shipping_cost_idr", "expected_provider_cod_credit_idr", "reconciled_provider_cod_credit_idr", "provider_reconciled_cost_idr", "reconciled_extra_adjustment_idr"],
]
/** Phones, addresses and contact ids: only with `contacts:read`. Staff ids and counter notes go to no key at all. */
const PARTY_FIELDS = ["true_sender_json", "true_recipient_json", "mask_snapshot_json", "pickup_snapshot_json", "sender_contact_id", "recipient_contact_id", "delivery_instruction"]
const pick = (row: Record<string, unknown>, fields: string[]) => Object.fromEntries(fields.filter((f) => f in row).map((f) => [f, row[f]]))
const shipmentFor = (k: ApiKeyPrincipal, row: Record<string, unknown>) => pick(row, k.scopes.has("contacts:read") ? [...SHIPMENT_FIELDS, ...PARTY_FIELDS] : SHIPMENT_FIELDS)
/** A Paket Massal without its counter cash and staff columns; a masked batch does not name its sender either (ADR-0005). */
const batchFor = (b: Record<string, unknown>) => ({
  ...pick(b, ["id", "source", "file_name", "mask_preset", "cod_fee_mode", "service_code", "state", "row_count", "ready_count", "failed_count", "counter_payment_status", "created_at", "updated_at"]),
  sender_contact_id: b.mask_preset === "standar_gerai" ? b.sender_contact_id : null,
})
// A key's response is projected like a Kasir's unless it carries `finance:read` (spec 08 §2).
const project = <T>(k: ApiKeyPrincipal, v: T) => projectFor(k.scopes.has("finance:read") ? "gerai_admin" : "cashier", v)
const vaultErr = (r: { refused?: string; error?: { status: number; code: string; message: string; fields?: Record<string, string> } }): never => {
  if (r.error) throw new AppError(r.error.status, r.error.code, r.error.message, r.error.fields ?? {})
  throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
}
/** Mengantar refused the stored seller key while issuing: read the current one back (once per 6 h, never regenerated). */
const issueErr = (c: Ctx, r: Parameters<typeof vaultErr>[0]): never => {
  if (r.error?.code === "KEY_REJECTED") c.exec.waitUntil(healRejectedKey(c.env, c.key.tenantId, Date.now()).catch(() => undefined))
  return vaultErr(r)
}
const originOf = async (env: Env, tenantId: string) => {
  const o = await vaultFor(env, tenantId).defaultOutlet(tenantId)
  if (!o.ok || !o.value?.areaId) throw new AppError(409, "NO_PICKUP_AREA", "Titik jemput gerai belum diatur.")
  return o.value.areaId
}

export const QuoteBody = z.object({
  destination_area_id: AREA,
  weight_gram: z.number().int().min(10).max(100_000).default(1000),
  length_cm: z.number().int().min(1).max(300).optional(),
  width_cm: z.number().int().min(1).max(300).optional(),
  height_cm: z.number().int().min(1).max(300).optional(),
  cod_fee_mode: z.enum(["none", "buyer_bears_fee", "sender_bears_fee", "cod_all_in", "dfod"]).default("none"),
  cod_goods_amount_idr: z.number().int().min(0).optional(),
  declared_value_idr: z.number().int().min(0).max(MAX_GOODS_VALUE_IDR).optional().describe("Goods value of a Non-COD parcel, sent to Mengantar as goodsValue: the basis of Mengantar's compensation, at no extra charge. Anteraja, Pos and SPX accept 1000 to 10000000 only"),
  dangerous_goods: z.boolean().optional().describe("Dangerous goods (SiCepat HALU / iDexpress only)"),
})
const toQuoteInput = (b: z.infer<typeof QuoteBody>) => ({ destinationAreaId: b.destination_area_id, weightGram: b.weight_gram, lengthCm: b.length_cm, widthCm: b.width_cm, heightCm: b.height_cm, mode: b.cod_fee_mode, codGoodsIdr: b.cod_goods_amount_idr, declaredValueIdr: b.declared_value_idr, dangerousGoods: b.dangerous_goods })

export const DraftBody = QuoteBody.extend({
  service_code: z.string().min(2).max(30).describe("Courier service from POST /quotes (e.g. JT)"),
  sender_id: z.string().uuid().optional().describe("Existing sender contact id (contacts:read)"),
  recipient_id: z.string().uuid().optional().describe("Existing recipient contact id"),
  content: z.string().min(3).max(100).optional(),
  quantity: z.number().int().min(1).max(999).optional(),
  delivery_instruction: z.string().max(120).optional(),
})
// The gerai's object cannot look a district up by its id, and the label prints this text: never an area without it.
const AREA_LABEL_NEEDED = "Isi nama kecamatan (area_label) dari hasil pencarian wilayah."
const AREA_LABEL = z
  .string({ error: AREA_LABEL_NEEDED })
  .trim()
  .min(1, AREA_LABEL_NEEDED)
  .max(200)
  .refine((v) => cleanText(v, 200) !== null, AREA_LABEL_NEEDED)
  .describe("The `label` of the item chosen in GET /areas; it is printed as the district on the parcel label")
const POSTAL_CODE = z.string().regex(/^\d{5}$/).describe("Changing `area_id` without it clears the stored postal code")
const CONTACT = z.object({ name: z.string().min(1).max(80), phone: z.string().min(6).max(20), postal_code: POSTAL_CODE.optional() })
const RecipientBody = CONTACT.extend({ street: z.string().min(5).max(200), area_id: AREA, area_label: AREA_LABEL })
export const SenderBody = CONTACT.extend({ street: z.string().max(200).optional(), area_id: AREA.optional(), area_label: AREA_LABEL.optional().describe("Required with `area_id`: the `label` of the item chosen in GET /areas"), store_name: z.string().max(60).optional().describe("Store name printed on the label (dropship)") }).refine((b) => !b.area_id || b.area_label, { path: ["area_label"], error: AREA_LABEL_NEEDED })
const CELL = z.union([z.string(), z.number()])
/** Paket Massal row: field of this contract, the cell it fills, the camelCase key accepted before (deprecated), meaning. */
const BULK_FIELDS: Array<[name: string, cell: string, alias: string | null, about: string]> = [
  ["name", "name", null, "Required. Recipient name"],
  ["phone", "phone", null, "Required. Recipient phone"],
  ["street", "street", null, "Required. Recipient street, at least two words"],
  ["area", "areaText", "areaText", "Required. Kelurahan or kecamatan and city, e.g. `Tebet Barat, Jakarta Selatan`; matched to one Mengantar area"],
  ["postal_code", "postalCode", "postalCode", "Five digits; decides between districts of the same name"],
  ["content", "content", null, "Contents, 3-60 characters; default `Paket`"],
  ["weight_gram", "weightGram", "weightGram", "Required. Integer grams, 10-100000"],
  ["length_cm", "lengthCm", "lengthCm", "1-300; length, width and height together or none"],
  ["width_cm", "widthCm", "widthCm", "1-300"],
  ["height_cm", "heightCm", "heightCm", "1-300"],
  ["cod_goods_amount_idr", "codIdr", "codIdr", "COD goods price, 0 or 10000-5000000. A row with an amount in a batch with `cod_fee_mode: none` is booked as `buyer_bears_fee`"],
  ["declared_value_idr", "declaredIdr", "declaredIdr", "Goods value of a Non-COD row"],
  ["note", "note", null, "Courier instruction, at most 120 characters"],
]
const BulkRowBody = z.strictObject(
  Object.fromEntries([
    ...BULK_FIELDS.map(([name, , , about]) => [name, CELL.optional().describe(about)] as const),
    ...BULK_FIELDS.flatMap(([name, , alias]) => (alias ? [[alias, CELL.optional().describe(`Use \`${name}\``).meta({ deprecated: true })] as const] : [])),
  ]),
)
const toCells = (row: z.infer<typeof BulkRowBody>) => Object.fromEntries(BULK_FIELDS.map(([name, cell, alias]) => [cell, row[name] ?? (alias ? row[alias] : undefined)]))
const CSV_ABOUT = `CSV text, at most 1 MB and 200 rows, separated by commas or semicolons. The first line holds these headers in any order: ${TEMPLATE_HEADERS.map((h) => `\`${h}\``).join(", ")}. Required: \`Nama Penerima\`, \`No HP\`, \`Alamat\`, \`Kecamatan/Kota\`, \`Berat (gram)\`. A row with a \`COD (Rp)\` amount in a batch with \`cod_fee_mode: none\` is booked as \`buyer_bears_fee\`.`
const BulkBody = z.object({
  sender_id: z.string().uuid(),
  service_code: z.string().min(2).max(30),
  cod_fee_mode: z.enum(["none", "buyer_bears_fee", "sender_bears_fee", "cod_all_in"]).default("none"),
  csv: z.string().max(1_048_576).optional().describe(CSV_ABOUT),
  rows: z.array(BulkRowBody).max(200).optional().describe("Used when `csv` is absent. An unknown key is refused. A row with a missing or wrong value is accepted and listed under `errors` in GET /bulk-imports/{id}"),
})
const LabelBody = z.object({ format: z.enum(["label_10x15_with_stub", "label_10x10", "label_10x15", "roll_58mm"]).default("label_10x15_with_stub"), reprint_reason: z.string().min(3).max(200).optional() })

// ---- Response shapes (spec 08 §1). Open objects: a new field is not a breaking change. Fields marked optional are left
// out for keys without `finance:read`.

const idr = z.number().int().describe("Rupiah")
const ms = z.number().int().describe("Unix time in milliseconds")
const CardResponse = z.looseObject({
  serviceCode: z.string(),
  courierCode: z.string(),
  courierName: z.string(),
  name: z.string(),
  serviceClass: z.enum(["regular", "cargo"]),
  billableWeightGram: z.number().int().describe("The greater of actual and volumetric weight, before the courier's rounding"),
  billedWeightGram: z.number().int().describe("The weight the price is made of, after the courier's rounding"),
  volumetricDivisor: z.union([z.literal(6000), z.literal(4000)]).describe("Volumetric weight in kg = L × W × H (cm) / this divisor"),
  advisoryMaxWeightGram: z.number().int().nullable().describe("Mengantar help-centre weight limit in grams (null when unpublished); non-blocking advisory only"),
  weightAdvisory: z.string().nullable().describe("Indonesian non-blocking warning when `available` and `billableWeightGram > advisoryMaxWeightGram`"),
  eta: z.string().nullable(),
  dropOffOnly: z.boolean().describe("The outlet chose to bring this courier's parcels to an agent; no pickup is booked"),
  nextPickupAt: ms.nullable().describe("The pickup slot a shipment issued now would get; null with `dropOffOnly` and when `available` is false"),
  minipack: z.boolean(),
  available: z.boolean(),
  unavailableReason: z.string().nullable().describe("Indonesian reason; every amount is 0 when `available` is false"),
  publishShippingIdr: idr,
  codFeeIdr: idr,
  counterDueIdr: idr,
  codCollectionTotalIdr: idr,
  senderCodPayableIdr: idr,
})
const FINANCE_ONLY = "Only with `finance:read`"
const CONTACTS_ONLY = "Only with `contacts:read`"
const QuotesResponse = z.looseObject({
  cards: z.array(
    CardResponse.extend({
      providerNetShippingIdr: idr.optional().describe(FINANCE_ONLY),
      observedBps: z.number().int().nullable().optional().describe(FINANCE_ONLY),
      flatDiscountIdr: z.number().int().nullable().optional().describe(`Set when the courier answered a flat rate: rupiah off; \`observedBps\` is no account discount then. ${FINANCE_ONLY}`),
      assignedBps: z.number().int().nullable().optional().describe(FINANCE_ONLY),
      effectiveGeraiCostIdr: idr.optional().describe(FINANCE_ONLY),
      estimatedProfitIdr: idr.optional().describe(FINANCE_ONLY),
    }),
  ),
  medals: z.looseObject({ termurah: z.string().nullable(), tercepat: z.string().nullable(), cairTerbesar: z.string().nullable() }).describe("Service code of the cheapest, the fastest and the largest COD payout"),
  quoted_at: ms,
  expires_at: ms,
})
export const PRICE_EXPIRY = "End of the quoted price (30 minutes). The INV stays valid; the counter calculates the price again."
const DraftResponse = z.looseObject({ slug, inv: z.string(), expires_at: ms.describe(`Unix time in milliseconds. ${PRICE_EXPIRY}`), card: CardResponse, counter_url: z.string() })
const ShipmentListResponse = z.looseObject({
  items: z.array(
    z.looseObject({
      slug,
      created_at: ms,
      issued_at: ms.nullable(),
      courier_code: z.string(),
      service_code: z.string(),
      awb_number: z.string().nullable(),
      print_count: z.number().int(),
      sender: z.string().nullable(),
      sender_brand: z.string().nullable(),
      recipient: z.string().nullable(),
      recipient_area: z.string().nullable(),
      cod_fee_mode: z.string(),
      counter_due_idr: idr,
      cod_collection_total_idr: idr,
      counter_payment_status: z.string(),
      counter_payment_method: z.string().nullable(),
      status: z.string(),
      dispatch_state: z.string(),
      bulk_batch_id: z.string().nullable(),
      effective_gerai_cost_idr: idr.nullable().optional().describe(FINANCE_ONLY),
      estimated_margin_idr: idr.nullable().optional().describe(FINANCE_ONLY),
    }),
  ),
  next_cursor: z.string().nullable(),
})
const CAUSES = ["balance", "awb_pending", "unknown", "courier", "access", "route", "limit", "cod_rule", "address_data", "pickup", "busy", "unrecognized", "not_issued", "in_progress", "cancelled"] as const satisfies readonly NoResiCode[]
const CauseFields = {
  cause: z.enum(CAUSES).nullable().optional().describe("Why there is no resi; `null` once there is one. `balance` = the Mengantar balance is too low (Non-COD only); `courier`, `route`, `limit`, `cod_rule`, `address_data`, `pickup`, `unrecognized` = refused; `access` = the seller key or this system was refused; `busy` = try again shortly; `unknown`, `awb_pending`, `in_progress` = do not create the shipment again"),
  cause_message: z.string().nullable().optional().describe("Indonesian"),
}
const ShipmentResponse = z.looseObject({
  shipment: z
    .looseObject({
      slug,
      courier_code: z.string().nullable(),
      service_code: z.string().nullable(),
      awb_number: z.string().nullable(),
      status: z.string(),
      dispatch_state: z.string(),
      dispatch_error: z.string().nullable().describe("Indonesian"),
      cod_fee_mode: z.string().nullable(),
      actual_weight_gram: z.number().int().nullable(),
      billable_weight_gram: z.number().int().nullable(),
      counter_due_idr: idr.nullable(),
      cod_collection_total_idr: idr.nullable(),
      counter_payment_status: z.string(),
      created_at: ms,
      updated_at: ms,
      issued_at: ms.nullable(),
      cancelled_at: ms.nullable(),
      sender_contact_id: z.string().nullable().optional().describe(`${CONTACTS_ONLY}; \`null\` when the sender's identity is hidden on the label`),
      recipient_contact_id: z.string().nullable().optional().describe(CONTACTS_ONLY),
      true_sender_json: z.string().nullable().optional().describe(`${CONTACTS_ONLY}. JSON text { id, name, phone, brand } from issue on; \`null\` when the sender's identity is hidden on the label`),
      true_recipient_json: z.string().nullable().optional().describe(`${CONTACTS_ONLY}. JSON text { id, name, phone, street, note, area, postal } from issue on`),
    })
    .describe("The fields to rely on; the answer also carries weights, dates and amounts of the record. Phone numbers, addresses and contact ids need `contacts:read`"),
  quote: z
    .looseObject({
      service_code: z.string(),
      service_class: z.string(),
      actual_weight_gram: z.number().int(),
      length_cm: z.number().int().nullable(),
      width_cm: z.number().int().nullable(),
      height_cm: z.number().int().nullable(),
      volumetric_divisor: z.number().int(),
      billable_weight_gram: z.number().int(),
      publish_shipping_idr: idr,
      cod_fee_idr: idr,
      counter_due_idr: idr,
      cod_collection_total_idr: idr,
      quoted_at: ms,
      expires_at: ms,
    })
    .nullable(),
  events: z.array(z.looseObject({ source: z.string(), raw_category: z.string().nullable(), mapped_status: z.string().nullable(), status_text: z.string().nullable(), event_at: ms, event_at_text: z.string().nullable() })),
  preflight: z.looseObject({ balance_sufficient: z.boolean().nullable().describe("Non-COD draft or balance hold only; `null` = no claim") }),
  ...CauseFields,
})
const DispatchResponse = z.looseObject({ state: z.string().describe("`dispatch_state` after the call, e.g. `issued` or `provider_unpaid_hold`"), awb: z.string().nullable(), ...CauseFields })
const LABEL_TYPES = ["application/pdf", "application/octet-stream"]
const AreaResponse = z.looseObject({
  items: z.array(z.looseObject({ id: AREA.describe("Use as `area_id` or `destination_area_id`"), label: z.string().describe("Subdistrict, district, city, province. Use as `area_label`"), postalCode: z.string().nullable(), subdistrict: z.string().nullable().optional(), district: z.string().nullable().optional(), city: z.string().nullable().optional(), province: z.string().nullable().optional() })),
})
const riskFields = { badge: z.enum(["baru", "hijau", "kuning", "merah"]).describe("COD returns at this gerai: `baru` no history, `hijau` up to 20 %, `kuning` up to 40 %, `merah` above") }
const SenderItem = z.looseObject({
  id: z.string().describe("Use as `sender_id`"),
  sender_kind: z.enum(["walk_in", "reseller_dropship"]),
  true_name: z.string(),
  true_phone: z.string(),
  wa_verified_at: ms.nullable().describe("Set at the counter only; COD needs it"),
  true_street: z.string().nullable(),
  true_area_id: z.string().nullable(),
  true_area_label: z.string().nullable(),
  true_postal_code: z.string().nullable(),
  display_brand_name: z.string().nullable().describe("The `store_name` printed on the label"),
  created_at: ms,
  updated_at: ms,
})
const RecipientItem = z.looseObject({
  id: z.string().describe("Use as `recipient_id`"),
  name: z.string(),
  phone: z.string(),
  street_address: z.string(),
  mengantar_area_id: z.string().nullable().describe("The `area_id` that was sent; it must equal the `destination_area_id` of the draft"),
  subdistrict_name: z.string().nullable().describe("The `area_label` that was sent, as printed"),
  postal_code: z.string().nullable(),
  cod_delivered_count: z.number().int(),
  cod_rts_count: z.number().int(),
  risk: z.looseObject({ ...riskFields, rtsBps: z.number().int().nullable() }),
  created_at: ms,
  updated_at: ms,
})
const paged = (item: z.ZodType) => ({ items: z.array(item), total: z.number().int(), page: z.number().int(), pageSize: z.number().int(), totalPages: z.number().int() })
const SendersResponse = z.looseObject({ kind: z.literal("senders"), ...paged(SenderItem) })
const RecipientsResponse = z.looseObject({ kind: z.literal("recipients"), ...paged(RecipientItem) })
const SenderResponse = z.looseObject({ kind: z.literal("sender"), item: SenderItem })
const RecipientResponse = z.looseObject({ kind: z.literal("recipient"), item: RecipientItem })
const RiskResponse = z.looseObject({ ...riskFields, delivered_count: z.number().int(), rts_count: z.number().int(), rts_bps: z.number().int().nullable().describe("Returned share in basis points; `null` = no history") })
const BatchResponse = z.looseObject({
  batch: z.looseObject({
    id: z.string(),
    state: z.enum(["draft", "checking", "ready", "dispatching", "done", "partially_failed", "cancelled"]).describe("`checking`: areas and prices are being looked up; `ready`: rows can be committed; `draft`: no row is ready"),
    service_code: z.string().nullable(),
    cod_fee_mode: z.string(),
    row_count: z.number().int(),
    ready_count: z.number().int(),
    failed_count: z.number().int(),
    counter_payment_status: z.string(),
    sender_contact_id: z.string().nullable().describe("`null` when the sender's identity is hidden on the labels"),
    created_at: ms,
    updated_at: ms,
  }),
  rows: z.array(
    z.looseObject({
      row_no: z.number().int().describe("From 1, in the order sent"),
      state: z.enum(["pending", "needs_fix", "ready", "created"]),
      errors: z.array(z.string()).describe("Indonesian reasons of a `needs_fix` row"),
      shipment_slug: z.string().nullable(),
      dispatch_state: z.string().nullable(),
      awb: z.string().nullable(),
      ...CauseFields,
      counter_due_idr: idr.nullable(),
      estimated_margin_idr: idr.nullable().optional().describe(FINANCE_ONLY),
    }),
  ),
  totals: z.looseObject({ ongkir: idr, codCollected: idr, codFee: idr, senderPayable: idr, due: idr, outstanding: idr, estimated_margin_idr: idr.optional().describe(FINANCE_ONLY) }).describe("Rupiah, over the ready and created rows"),
  summary: z.looseObject({ issued: z.number().int(), waiting_balance: z.number().int(), rejected: z.number().int(), unknown: z.number().int(), not_sent: z.number().int(), cancelled: z.number().int() }).describe("Created rows by outcome; `unknown` is being checked, `not_sent` is still in the queue or a draft"),
})
const CommitResponse = z.looseObject({ created: z.number().int().describe("INVs created; their resi follow, read them with GET /bulk-imports/{id}") })
const BUCKETS = ["tidak_bergerak", "gagal_antar", "selisih_berat", "bisa_klaim", "bertentangan", "perlu_tindakan"] as const
const ExceptionsResponse = z.looseObject({
  bucket: z.enum(BUCKETS),
  counts: z.looseObject(Object.fromEntries(BUCKETS.map((b) => [b, z.number().int()]))),
  items: z.array(z.looseObject({ slug, awb: z.string().nullable(), courier: z.string(), status: z.string(), provider_status: z.string().nullable(), last_scan_at: ms.nullable(), claim_kind: z.string().nullable(), deadline_at: ms.nullable().describe("Last moment to file the claim"), claim_status: z.string().nullable() })).describe("At most 200"),
})
const ReturnItem = z.looseObject({ slug, awb: z.string().nullable(), courier: z.string(), status: z.string(), condition: z.string().nullable(), intake_at: ms.nullable(), storage_deadline_at: ms.nullable(), handback_at: ms.nullable() })
const ReturnsResponse = z.looseObject({ at_gerai: z.array(ReturnItem).describe("Waiting at the gerai for the sender"), returned_7d: z.array(ReturnItem), incoming: z.array(ReturnItem).describe("On the way back; without finished returns the owner recorded as received at another return address") })
const count = z.number().int()
const CASH_PROFIT = "Paid shipments settled by Mengantar, minus return shipping and weight adjustments it has already taken, and minus COD paid to a sender early for a parcel whose COD does not come; can be negative. An approved claim is not added back."
const AnalyticsResponse = z.looseObject({
  period: z.looseObject({ from: z.string().describe("WIB day"), to: z.string().describe("WIB day, included"), days: count }),
  kpi: z.looseObject({
    shipments: count,
    shipmentsPrev: count.describe("Same number of days before the period"),
    nonCod: count,
    cod: count,
    paidIdr: idr,
    paidPrevIdr: idr,
    paidByMethod: z.looseObject({ qris: idr, tunai: idr, transfer: idr }),
    unpaidCount: count,
    unpaidIdr: idr,
    estimated_margin_idr: idr,
    cash_profit_idr: idr.describe(CASH_PROFIT),
    cashProfitPending: count.describe("Paid shipments that Mengantar has not settled yet"),
    cashProfitReturned: count.describe("COD parcels returned, lost or cancelled by the courier: no COD credit comes, no return debit is synced and no COD was paid out early, so they are not in `cashProfitPending`"),
    balance: z.looseObject({ synced_balance_idr: idr.nullable(), reserve_idr: idr, safe_balance_idr: idr.nullable(), syncedAt: ms.nullable() }),
  }),
  chart: z.array(z.looseObject({ bucket: z.string(), nonCod: count, cod: count })),
  recent: z.array(z.looseObject({ slug, courier: z.string(), recipient: z.string().nullable(), due: idr, payment: z.string(), status: z.string(), at: ms })),
  couriers: z.array(z.looseObject({ courier: z.string(), shipments: count, delivered: count, rts: count, estimated_margin_idr: idr })),
  topSenders: z.array(z.looseObject({ id: z.string(), name: z.string(), reseller: z.boolean(), shipments: count })),
  actions: z.looseObject({ unpaid: count, unpaidHold: count, stuck: count, failed: count, variance: count, readyForPickup: count }).describe("Open work now, whatever the period"),
})
const SummaryResponse = z.looseObject({
  summary: z.looseObject({
    balance: idr.nullable().describe("Mengantar balance at the last sync; `null` = never synced"),
    safeBalance: idr.nullable().describe("`balance` minus `reserve`"),
    reserve: idr.describe("Estimated return cost and weight adjustments that Mengantar has not debited yet"),
    codWaiting: z.looseObject({ count, amount: idr }),
    counterToday: z.looseObject({ tunai: idr, qris: idr, transfer: idr }),
    unpaidHold: z.looseObject({ count, amount: idr }),
    payableToSenders: idr,
    estimated_margin_idr: idr.describe("Within `profit_period`"),
    cash_profit_idr: idr.describe(`Within \`profit_period\`. ${CASH_PROFIT}`),
    profit_period: z.looseObject({ from: z.string().describe("WIB day"), to: z.string().describe("WIB day, included"), days: count }),
    lastSync: z.looseObject({ at: ms.nullable(), status: z.string().nullable(), error: z.string().nullable() }),
  }),
  discrepancies: count.describe("Open Selisih"),
})
const SyncResponse = z.looseObject({
  trigger: z.string(),
  pages: count,
  rows: count,
  newRows: count,
  linked: count,
  unlinked: count,
  gaps: count,
  capped: z.boolean().describe("More rows are left for the next sync"),
  error: z.string().nullable().describe("`null` = the sync succeeded"),
  balance: idr.nullable().optional().describe(FINANCE_ONLY),
})
const ContactQuery = z.strictObject({ q: z.string().max(60).optional().describe("Name or phone"), page: z.coerce.number().int().min(1).optional().describe("Default 1; a page past the end returns the last one, so stop at `totalPages`"), limit: z.coerce.number().int().min(1).max(200).optional().describe("Rows per page, default 50") })
const pageOf = (q: URLSearchParams) => ({ q: q.get("q") ?? "", page: Number(q.get("page") ?? 1), limit: Number(q.get("limit") ?? 50) })
export const COUNTER_CHECK = "A draft made with an API key is issued only after the counter confirmed that it holds no prohibited goods. A key cannot give that confirmation: until then `issue` answers 422 COUNTER_CHECK_REQUIRED."
export const ISSUE_ABOUT = "Issue an INV that the counter has checked, at Mengantar (spends Mengantar balance; capped per key per day). It does not require the counter payment: an unpaid INV stays unpaid; read counter_payment_status first."
export const PROFIT_PERIOD = "Estimated and cash profit in summary cover the last 30 WIB days (profit_period); balance, reserve, COD waiting and debt to senders are the current state."
const LABEL_HEADERS = {
  "x-refused": { description: "Number of INVs left out of this print", schema: { type: "integer" } },
  "x-refused-inv": { description: "The INVs left out, as `slug:CODE`, comma-separated, at most 50; absent when nothing was left out. `NO_AWB` = not issued yet, `CANCELLED` = cancelled by the courier", schema: { type: "string", example: "8k4m2p7:NO_AWB" } },
}

const QUOTE_ERRORS: RouteError[] = [
  [409, "NO_PICKUP_AREA", "The gerai has not set its pickup point"],
  [409, "NOT_CONNECTED", "The gerai has no usable Mengantar account right now"],
  [422, "INVALID_QUOTE", "COD amount, size or goods value out of range"],
  [429, "QUOTE_RATE_LIMITED", "30 quotes and drafts per minute per gerai are used up"],
  [502, "PROVIDER_UNAVAILABLE", "Mengantar gave no price"],
]
const NO_SHIPMENT: RouteError = [404, "SHIPMENT_NOT_FOUND", "This gerai has no such INV"]
const NO_BATCH: RouteError = [404, "BATCH_NOT_FOUND", "This gerai has no such batch"]
const CAP: RouteError = [429, "DAILY_CAP_REACHED", "The key's daily Rupiah cap (WIB day) does not cover this call"]
const PROVIDER_ERRORS: RouteError[] = [
  [409, "KEY_ROTATING", "The gerai's Mengantar key is being replaced; repeat the call shortly"],
  [409, "NO_KEY", "The gerai is not connected to Mengantar"],
  [409, "KEY_REJECTED", "Mengantar refused the gerai's API key"],
  [409, "ACCESS_BLOCKED", "Mengantar refused the access of this system"],
  [409, "PROVIDER_BUSY", "Mengantar is busy; nothing was issued, repeat the call shortly"],
  [422, "PROVIDER_REJECTED", "Mengantar refused the parcel; the message gives the reason"],
  [503, "RECONCILIATION_PENDING", "The outcome is not known yet and is being checked; never create the shipment again"],
]
const ISSUE_ERRORS: RouteError[] = [
  NO_SHIPMENT,
  [409, "NO_QUOTE", "The INV has no price yet"],
  [409, "QUOTE_EXPIRED", "The price is older than 30 minutes; the counter calculates it again on the same INV"],
  [409, "QUOTE_CHANGED", "The price changed during this call; read the shipment, then repeat"],
  [409, "DISPATCH_IN_PROGRESS", "Another call is issuing this INV"],
  [409, "REFUSED_ORDER_OPEN", "The courier refused this INV, or its order was deleted at Mengantar; the counter cancels it"],
  [409, "CANCEL_UNRESOLVED", "The counter is cancelling this INV and the outcome is not known yet; never create it again"],
  [409, "PICKUP_UNAVAILABLE", "This courier does not pick up at the gerai's area"],
  [409, "NO_PICKUP_AREA", "The gerai has not set its pickup point"],
  [409, "PICKUP_CONTACT_REQUIRED", "The gerai's address or WhatsApp number is missing"],
  [409, "PICKUP_PINPOINT_REQUIRED", "This courier needs the gerai's map position"],
  [409, "PICKUP_CHANGED", "The gerai's pickup address changed during this call; nothing was issued, repeat it"],
  [409, "NO_PICKUP_SLOT", "No pickup time is open for this courier now"],
  [422, "COUNTER_CHECK_REQUIRED", "The counter has not confirmed what is in the parcel; a key cannot do it"],
  [422, "NOT_READY", "Sender, recipient or contents are missing or do not fit; see `field_errors`"],
  [422, "MASKING_NOT_OFFERED", "The label preset chosen at the counter is switched off"],
  [422, "MASKING_QUOTA_EXCEEDED", "The gerai's daily quota of hidden senders is used up"],
  [422, "POS_COD_NOT_ELIGIBLE", "Pos Indonesia does not accept COD from this gerai"],
  [403, "TENANT_SUSPENDED", "The gerai is suspended"],
  CAP,
  [429, "ISSUE_RATE_LIMITED", "20 issued INVs per minute per gerai are used up"],
  [502, "PICKUP_ADDRESS_FAILED", "Mengantar did not accept the pickup address; try again"],
  [502, "PICKUP_TIME_FAILED", "Mengantar did not accept the pickup time; try again"],
  ...PROVIDER_ERRORS,
]
const PAY_ERRORS: RouteError[] = [
  NO_SHIPMENT,
  [402, "INSUFFICIENT_BALANCE", "The Mengantar balance is too low; nothing was paid"],
  [402, "PAY_UNPAID_FAILED", "Mengantar refused the payment; this INV was not paid. Mengantar's own code may stand here instead"],
  [409, "NOT_UNPAID_HOLD", "This INV does not wait for a balance"],
  [409, "COD_NOT_PAYABLE", "A COD shipment does not use the Mengantar balance"],
  [409, "PAY_IN_PROGRESS", "Another call is paying this INV"],
  [409, "AWB_PENDING", "Mengantar took the payment and the resi follows; do not pay again"],
  [409, "STILL_UNPAID", "Mengantar has not recorded the payment"],
  CAP,
  ...PROVIDER_ERRORS,
]
const LABEL_ERRORS: RouteError[] = [
  NO_SHIPMENT,
  [409, "NO_AWB", "Not issued yet, so there is no label"],
  [409, "CANCELLED", "The courier cancelled this INV, so there is no label"],
  [409, "LABEL_DATA_MISSING", "The record has too little data for a label"],
  [422, "REPRINT_REASON_REQUIRED", "Already printed: send `reprint_reason`"],
]
const CONTACT_ERRORS: RouteError[] = [[422, "INVALID_CONTACT", "Phone, address or store name is not acceptable, or the contact does not exist; see `field_errors`"]]
/** Every refusal of a route: its own plus what the shared path in front of it answers. */
const errorsOf = (r: Route): RouteError[] => [
  ...(r.body ? ([[400, "INVALID_JSON", "The body is not JSON"]] as RouteError[]) : []),
  ...(r.idempotent ? ([[400, "IDEMPOTENCY_KEY_REQUIRED", "Send an `Idempotency-Key` header"]] as RouteError[]) : []),
  [401, "UNAUTHENTICATED", "The API key is not valid, was revoked, or its gerai is not active"],
  [403, "SCOPE_REQUIRED", `The key lacks \`${r.scope}\``],
  ...(r.path.includes("{") ? ([[404, "NOT_FOUND", "The path does not hold a valid code or id"]] as RouteError[]) : []),
  ...(r.body || r.query ? ([[422, "INVALID_REQUEST", "See `field_errors`"]] as RouteError[]) : []),
  ...(r.errors ?? []),
  [429, "RATE_LIMITED", "60 requests per minute per key and IP address are used up"],
  [500, "INTERNAL", "Unexpected failure"],
  [503, "TENANT_NOT_READY", "The gerai's data is being updated; repeat the same call"],
]

export const ROUTES: Route[] = [
  {
    method: "GET",
    path: "/areas",
    scope: "rates:read",
    response: AreaResponse,
    errors: [
      [502, "AREA_SEARCH_FAILED", "Mengantar's area search failed"],
      [503, "AREA_SEARCH_FAILED", "Mengantar's area search does not answer"],
      [503, "AREA_SEARCH_UNAVAILABLE", "Area search is not set up"],
    ],
    summary: "Cari kecamatan / kode pos",
    query: z.strictObject({ q: z.string().min(3).max(60) }),
    handler: async (c) => ok({ items: (await searchAreas(c.env, c.query.get("q") ?? "")).items }),
  },
  {
    method: "POST",
    path: "/quotes",
    scope: "rates:read",
    errors: QUOTE_ERRORS,
    summary: "Bandingkan tarif ekspedisi",
    description: "Customer tariffs; net cost and margin only with `finance:read`.",
    body: QuoteBody,
    response: QuotesResponse,
    handler: async (c) => {
      const b = c.body as z.infer<typeof QuoteBody>
      const input = parseQuoteInput(toQuoteInput(b), await originOf(c.env, c.key.tenantId))
      const q = await runQuote(c.env, c.key.tenantId, input, Date.now(), { rateKey: `v1quote:${c.key.tenantId}` })
      const cards = q.cards.map((x) => (c.key.scopes.has("finance:read") ? ownerCard(x) : cashierCard(x)))
      return ok(project(c.key, { cards, medals: q.medals, quoted_at: q.quotedAt, expires_at: q.expiresAt }))
    },
  },
  {
    method: "POST",
    path: "/shipments",
    scope: "shipments:draft",
    errors: [...QUOTE_ERRORS, [409, "SERVICE_UNAVAILABLE", "This courier service cannot take the parcel; the message gives the reason"], [422, "INVALID_PARTIES", "Sender, recipient, contents or note is not acceptable; see `field_errors`"]],
    summary: "Buat draf INV (pra-pesan) untuk ditimbang & dibayar di kasir",
    description: `\`expires_at\`: ${PRICE_EXPIRY}\n\n${COUNTER_CHECK}`,
    body: DraftBody,
    status: 201,
    response: DraftResponse,
    handler: async (c) => {
      const b = c.body as z.infer<typeof DraftBody>
      const input = parseQuoteInput(toQuoteInput(b), await originOf(c.env, c.key.tenantId))
      const q = await runQuote(c.env, c.key.tenantId, input, Date.now(), { rateKey: `v1quote:${c.key.tenantId}` })
      const card = q.cards.find((x) => x.serviceCode === b.service_code)
      // No card: an unknown code, or a courier this gerai switched off.
      if (!card) throw new AppError(409, "SERVICE_UNAVAILABLE", "Layanan ini tidak tersedia di gerai ini.")
      if (card.rateUnread) throw new AppError(502, "PROVIDER_UNAVAILABLE", PROVIDER_UNAVAILABLE_MESSAGE)
      if (!card.available) throw new AppError(409, "SERVICE_UNAVAILABLE", card.unavailableReason || "Layanan ini tidak tersedia untuk rute ini.")
      const vault = vaultFor(c.env, c.key.tenantId)
      const s = await vault.allocateSlug(c.key.tenantId, "api")
      if (!s.ok) return vaultErr(s)
      const f = await vault.freezeQuote(c.key.tenantId, frozenFrom(s.value, q, card))
      if (!f.ok) return vaultErr({})
      // Always, even without parties: this creates (and audits) the shipment row that `counter_url` reads.
      const p = await vault.setShipmentParties(c.key.tenantId, s.value, { senderId: b.sender_id, recipientId: b.recipient_id, content: b.content, quantity: b.quantity, deliveryInstruction: b.delivery_instruction }, c.actor)
      if (!p.ok) return vaultErr(p)
      const host = await primaryHost(c.env, c.key.tenantId, c.key.tenantSlug)
      return ok(project(c.key, { slug: s.value, inv: `INV ${s.value.toUpperCase()}`, expires_at: q.expiresAt, card: cashierCard(card), counter_url: `https://${host}/lacak?q=${s.value.toUpperCase()}` }), 201)
    },
  },
  {
    method: "GET",
    path: "/shipments",
    scope: "tracking:read",
    summary: "Daftar kiriman",
    description: "Newest first. Covers the shipments created in the last 180 days, except the tabs `belum-dibayar` and `menunggu-saldo`, which list every open one, and `awb`, which finds a shipment of any age. Drafts are not listed: read a draft by its slug.",
    query: z.strictObject({ tab: z.enum(["semua", "belum-dibayar", "menunggu-saldo", "pickup", "kendala", "retur"]).optional(), q: z.string().max(60).optional().describe("INV, AWB, or name of the sender or recipient; a complete phone number only with `contacts:read`. A sender hidden on the label is found by the printed name only"), awb: z.string().trim().min(1).max(40).optional().describe("Exactly this courier AWB, of any age; spaces and case are ignored"), cursor: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }),
    response: ShipmentListResponse,
    handler: async (c) => {
      const now = Date.now()
      const r = await vaultFor(c.env, c.key.tenantId).shipmentList(c.key.tenantId, { tab: (c.query.get("tab") as "semua") ?? "semua", q: c.query.get("q") ?? "", awb: c.query.get("awb"), fromMs: now - 180 * 86_400_000, toMs: now + 60_000, defaultPeriod: true, courier: null, printed: "semua", cursor: c.query.get("cursor"), limit: Number(c.query.get("limit") ?? 50), ...(c.key.scopes.has("contacts:read") ? { phones: "contacts" as const } : {}) })
      if (!r.ok) return vaultErr(r)
      // These fields only steer the outlet app's list; they are not part of this contract.
      const items = r.value.items.map(({ courier_refused: _, pickup_failed_at: _p, is_issued: _i, booking_expires_at: _e, booking_claimed_at: _c, booking_weight_gram: _w, ...row }) => row)
      return ok(project(c.key, { items, next_cursor: r.value.nextCursor }))
    },
  },
  {
    method: "GET",
    path: "/shipments/{slug}",
    scope: "tracking:read",
    errors: [NO_SHIPMENT],
    summary: "Detail kiriman",
    description: "Status, dates and amounts of one shipment. Phone numbers, addresses and contact ids of the sender and recipient are included only when the key also has `contacts:read`.",
    response: ShipmentResponse,
    handler: async (c) => {
      const r = await vaultFor(c.env, c.key.tenantId).shipmentDetail(c.key.tenantId, INV_CODE.parse(c.params.slug), c.actor)
      if (!r.ok) return vaultErr(r)
      if (!r.value) throw new AppError(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
      const v = { ...r.value, shipment: shipmentFor(c.key, r.value.shipment) }
      return ok(project(c.key, { shipment: v.shipment, quote: v.quote, events: v.events, preflight: v.preflight, cause: v.cause, cause_message: v.cause_message }))
    },
  },
  {
    method: "POST",
    path: "/shipments/{slug}/issue",
    scope: "shipments:issue",
    errors: ISSUE_ERRORS,
    summary: "Terbitkan resi di Mengantar (Idempotency-Key wajib)",
    description: `${ISSUE_ABOUT}\n\n${COUNTER_CHECK}`,
    idempotent: true,
    response: DispatchResponse,
    handler: async (c) => {
      const s = INV_CODE.parse(c.params.slug)
      const vault = vaultFor(c.env, c.key.tenantId)
      const d = await vault.shipmentDetail(c.key.tenantId, s, c.actor, false)
      if (!d.ok) return vaultErr(d)
      if (!d.value) throw new AppError(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
      // The daily Rupiah cap is reserved inside the tenant object, in the same transaction as the dispatch journal
      // (one reservation per INV, kept for held/ambiguous orders, released when non-issue is established).
      const r = await vault.dispatchShipment(c.key.tenantId, s, c.actor, Date.now(), await platformOf(c.env, c.key.tenantId), spendOf(c.key))
      if (!r.ok) return issueErr(c, r)
      const { pickup: _p, ...issued } = r.value
      return ok(issued)
    },
  },
  {
    method: "POST",
    path: "/shipments/{slug}/pay-unpaid",
    scope: "shipments:issue",
    errors: PAY_ERRORS,
    summary: "Bayar kiriman yang menunggu saldo Mengantar",
    idempotent: true,
    response: DispatchResponse,
    handler: async (c) => {
      const s = INV_CODE.parse(c.params.slug)
      // Paying a held batch spends Mengantar balance: each held INV counts once against this key's cap (an INV the
      // key issued into a hold already counts).
      const r = await vaultFor(c.env, c.key.tenantId).payUnpaid(c.key.tenantId, s, c.actor, Date.now(), spendOf(c.key))
      if (r.ok) return ok(r.value)
      // A repeat after the payment went through (its answer was lost, or a read-back settled it): the resi, as `/issue`.
      if (r.error?.code === "NOT_UNPAID_HOLD") {
        const d = await vaultFor(c.env, c.key.tenantId).shipmentDetail(c.key.tenantId, s, c.actor)
        const cur = d.ok ? d.value?.shipment : null
        if (cur?.dispatch_state === "issued") return ok({ state: "issued", awb: cur.awb_number, cause: null, cause_message: null })
      }
      return issueErr(c, r)
    },
  },
  {
    method: "POST",
    path: "/shipments/{slug}/labels",
    scope: "shipments:issue",
    errors: LABEL_ERRORS,
    summary: "Label 100 mm (PDF) atau roll 58 mm (ESC/POS)",
    description: "PDF for the 100 mm formats, raw ESC/POS bytes for `roll_58mm`. An INV whose label cannot be printed is left out: read `x-refused` and `x-refused-inv`.",
    headers: LABEL_HEADERS,
    body: LabelBody,
    produces: LABEL_TYPES,
    handler: async (c) => labels(c, [INV_CODE.parse(c.params.slug)]),
  },
  {
    method: "POST",
    path: "/labels/bulk",
    scope: "shipments:issue",
    errors: [...LABEL_ERRORS, [422, "BULK_LIMIT_EXCEEDED", "More than 50 INVs"]],
    summary: "Gabungkan label 1–50 INV dalam satu PDF",
    description: "PDF for the 100 mm formats, raw ESC/POS bytes for `roll_58mm`. An INV whose label cannot be printed is left out: read `x-refused` and `x-refused-inv`.",
    headers: LABEL_HEADERS,
    body: LabelBody.extend({ slugs: z.array(INV_CODE).min(1) }),
    produces: LABEL_TYPES,
    handler: async (c) => {
      const b = c.body as { slugs: string[] }
      if (b.slugs.length > 50) throw new AppError(422, "BULK_LIMIT_EXCEEDED", "Maksimal 50 kiriman per cetak.")
      return labels(c, [...new Set(b.slugs)])
    },
  },
  {
    method: "POST",
    path: "/bulk-imports",
    scope: "shipments:issue",
    errors: [
      [422, "INVALID_FILE", "The CSV is empty, too large, too long or lacks a required header"],
      [422, "NO_ROWS", "Neither `csv` nor `rows` holds a parcel"],
      [422, "INVALID_SERVICE", "Unknown or inactive `service_code`"],
      [422, "INVALID_SENDER", "The sender does not exist"],
      [422, "SENDER_NOT_VERIFIED", "COD needs a sender whose WhatsApp the counter verified"],
    ],
    summary: "Unggah Paket Massal (CSV atau baris JSON, ≤ 200)",
    body: BulkBody,
    status: 201,
    response: z.looseObject({ id: z.string() }),
    handler: async (c) => {
      const b = c.body as z.infer<typeof BulkBody>
      // Same parsing and checks as the counter (spec 03 §1.3).
      const { source, rows } = parseRows(b.csv ? { csv: b.csv } : { rows: b.rows?.map(toCells) })
      const svc = await c.env.DB.prepare("SELECT 1 FROM courier_service_catalog WHERE service_code = ? AND is_active = 1").bind(b.service_code).first()
      if (!svc) throw new AppError(422, "INVALID_SERVICE", "Layanan ekspedisi ini tidak dikenal atau sedang tidak aktif.", { service_code: "Pakai kode layanan dari POST /quotes." })
      const r = await vaultFor(c.env, c.key.tenantId).bulkCreate(c.key.tenantId, { senderId: b.sender_id, source, fileName: null, maskPreset: "standar_gerai", codFeeMode: b.cod_fee_mode, serviceCode: b.service_code, actorId: c.actor }, rows)
      if (!r.ok) return vaultErr(r)
      c.exec.waitUntil(enqueue(c.env, { kind: "check", tenant_id: c.key.tenantId, batch_id: r.value.id }))
      return ok({ id: r.value.id }, 201)
    },
  },
  {
    method: "GET",
    path: "/bulk-imports/{id}",
    scope: "shipments:issue",
    response: BatchResponse,
    errors: [NO_BATCH],
    summary: "Status Paket Massal per baris",
    handler: async (c) => {
      const r = await vaultFor(c.env, c.key.tenantId).bulkView(c.key.tenantId, z.string().uuid().parse(c.params.id))
      if (!r.ok) return vaultErr(r)
      if (!r.value) throw new AppError(404, "BATCH_NOT_FOUND", "Paket Massal tidak ditemukan.")
      if (r.value.nudge) c.exec.waitUntil(enqueue(c.env, { kind: r.value.nudge, tenant_id: c.key.tenantId, batch_id: r.value.batch.id }))
      return ok(project(c.key, { batch: batchFor(r.value.batch), rows: r.value.rows.map((x) => ({ row_no: x.row_no, state: x.state, errors: x.errors_json ? JSON.parse(x.errors_json) : [], shipment_slug: x.shipment_slug, dispatch_state: x.dispatch_state, awb: x.awb_number, cause: x.cause, cause_message: x.cause_message, counter_due_idr: x.counter_due_idr, estimated_margin_idr: x.estimated_margin_idr })), totals: r.value.totals, summary: r.value.summary }))
    },
  },
  {
    method: "POST",
    path: "/bulk-imports/{id}/commit",
    scope: "shipments:issue",
    response: CommitResponse,
    errors: [
      NO_BATCH,
      [409, "BATCH_NOT_READY", "Rows are still being checked, or no row is ready"],
      [409, "QUOTE_EXPIRED", "Prices are being calculated again; read the batch until it is `ready`, then repeat"],
      [409, "NOTHING_READY", "No row could be turned into an INV"],
      CAP,
    ],
    summary: "Buat INV untuk baris yang siap (dispatch antre)",
    idempotent: true,
    body: z.object({ prohibited_ack: z.literal(true).describe("Konfirmasi isi paket bukan barang terlarang") }),
    handler: async (c) => {
      const id = z.string().uuid().parse(c.params.id)
      const vault = vaultFor(c.env, c.key.tenantId)
      // Every created INV is reserved against the daily cap inside the materialization transaction: all or nothing,
      // and only the commit that moves the batch out of `ready` can reserve (no concurrent rollback of another's rows).
      // The batch may be a counter one with a masked preset: it is checked under the gerai's own masking settings.
      const r = await vault.bulkMaterialize(c.key.tenantId, id, c.actor, true, spendOf(c.key), await platformOf(c.env, c.key.tenantId))
      // Expired rows went back to `pending`: re-check them, as the counter does.
      if (!r.ok && r.error?.code === "QUOTE_EXPIRED") c.exec.waitUntil(enqueue(c.env, { kind: "check", tenant_id: c.key.tenantId, batch_id: id }))
      // A batch leaves `ready` once and for good, so its INVs are what the first commit made: a repeat answers their number.
      if (!r.ok && r.error?.code === "BATCH_NOT_READY") {
        const v = await vault.bulkView(c.key.tenantId, id)
        // Reading the batch claims its restart (a lost queue message), as `GET /bulk-imports/{id}` does.
        if (v.ok && v.value?.nudge) c.exec.waitUntil(enqueue(c.env, { kind: v.value.nudge, tenant_id: c.key.tenantId, batch_id: id }))
        const created = v.ok ? (v.value?.rows.filter((x) => x.state === "created").length ?? 0) : 0
        if (created > 0) return ok({ created })
      }
      if (!r.ok) return vaultErr(r)
      c.exec.waitUntil(enqueue(c.env, { kind: "dispatch", tenant_id: c.key.tenantId, batch_id: id }))
      return ok(r.value)
    },
  },
  {
    method: "GET",
    path: "/contacts/senders",
    scope: "contacts:read",
    response: SendersResponse,
    summary: "Daftar pengirim",
    query: ContactQuery,
    handler: async (c) => contacts(c, { op: "list_senders", ...pageOf(c.query), filter: "all" }),
  },
  {
    method: "POST",
    path: "/contacts/senders",
    scope: "contacts:write",
    response: SenderResponse,
    errors: CONTACT_ERRORS,
    summary: "Tambah pengirim",
    status: 201,
    description: "`wa_verified_*` is read-only over the API.",
    body: SenderBody,
    handler: async (c) => {
      const b = c.body as z.infer<typeof SenderBody>
      return contacts(c, { op: "create_sender", input: { senderKind: b.store_name ? "reseller_dropship" : "walk_in", name: b.name, phone: b.phone, street: b.street, areaId: b.area_id, areaLabel: b.area_label, postalCode: b.postal_code, brandName: b.store_name } }, 201)
    },
  },
  {
    method: "GET",
    path: "/contacts/recipients",
    scope: "contacts:read",
    response: RecipientsResponse,
    summary: "Daftar penerima (dengan riwayat COD)",
    query: ContactQuery,
    handler: async (c) => contacts(c, { op: "list_recipients", ...pageOf(c.query) }),
  },
  {
    method: "POST",
    path: "/contacts/recipients",
    scope: "contacts:write",
    response: RecipientResponse,
    errors: CONTACT_ERRORS,
    summary: "Tambah penerima",
    status: 201,
    body: RecipientBody,
    handler: async (c) => {
      const b = c.body as z.infer<typeof RecipientBody>
      return contacts(c, { op: "create_recipient", input: { name: b.name, phone: b.phone, street: b.street, areaId: b.area_id, areaLabel: b.area_label, postalCode: b.postal_code } }, 201)
    },
  },
  {
    method: "POST",
    path: "/contacts/senders/{id}",
    scope: "contacts:write",
    response: SenderResponse,
    errors: CONTACT_ERRORS,
    summary: "Ubah pengirim",
    description: "Changing the phone clears `wa_verified_*`.",
    body: SenderBody,
    handler: async (c) => {
      const b = c.body as z.infer<typeof SenderBody>
      // An omitted store_name keeps the sender's kind and brand (partial update).
      const brand = b.store_name === undefined ? {} : { senderKind: b.store_name ? ("reseller_dropship" as const) : ("walk_in" as const), brandName: b.store_name }
      return contacts(c, { op: "update_sender", id: z.string().uuid().parse(c.params.id), input: { name: b.name, phone: b.phone, street: b.street, areaId: b.area_id, areaLabel: b.area_label, postalCode: b.postal_code, ...brand } })
    },
  },
  {
    method: "POST",
    path: "/contacts/recipients/{id}",
    scope: "contacts:write",
    response: RecipientResponse,
    errors: CONTACT_ERRORS,
    summary: "Ubah penerima",
    body: RecipientBody,
    handler: async (c) => {
      const b = c.body as z.infer<typeof RecipientBody>
      return contacts(c, { op: "update_recipient", id: z.string().uuid().parse(c.params.id), input: { name: b.name, phone: b.phone, street: b.street, areaId: b.area_id, areaLabel: b.area_label, postalCode: b.postal_code } })
    },
  },
  {
    method: "GET",
    path: "/contacts/recipient-risk",
    scope: "tracking:read",
    response: RiskResponse,
    summary: "Riwayat COD penerima di gerai ini (badge risiko)",
    query: z.strictObject({ phone: z.string().min(6).max(20) }),
    handler: async (c) => {
      const r = await vaultFor(c.env, c.key.tenantId).contacts(c.key.tenantId, { op: "badge", phone: c.query.get("phone") ?? "" }, c.actor)
      if (!r.ok) return vaultErr(r)
      if (r.value.kind !== "badge") throw new AppError(422, "INVALID_PHONE", "Nomor HP tidak valid.")
      const b = r.value.badge
      return ok({ badge: b.badge, delivered_count: b.delivered, rts_count: b.rts, rts_bps: b.rtsBps })
    },
  },
  {
    method: "GET",
    path: "/exceptions",
    scope: "tracking:read",
    response: ExceptionsResponse,
    summary: "Kiriman yang perlu perhatian (tidak bergerak > 48 jam, gagal antar, selisih berat, bisa klaim, status bertentangan, perlu tindakan: gagal terbit, masih diperiksa, sudah dibayar tetapi belum ada resi, atau dibatalkan kurir dan belum diselesaikan)",
    query: z.strictObject({ bucket: z.enum(BUCKETS).optional().describe("Default tidak_bergerak") }),
    handler: async (c) => {
      const bucket = (c.query.get("bucket") ?? "tidak_bergerak") as "tidak_bergerak"
      const r = await vaultFor(c.env, c.key.tenantId).exceptionsOp(c.key.tenantId, { userId: c.actor, role: "cashier" }, { op: "list", bucket })
      if (!r.ok) return vaultErr(r)
      if (r.value.kind !== "list") return vaultErr({})
      return ok(project(c.key, { bucket, counts: r.value.counts, items: r.value.rows.map((x) => ({ slug: x.slug, awb: x.awb, courier: x.courier, status: x.status, provider_status: x.provider_status, last_scan_at: x.last_scan_at, claim_kind: x.claim_kind, deadline_at: x.deadline_at, claim_status: x.claim?.status ?? null })) }))
    },
  },
  {
    method: "GET",
    path: "/returns",
    scope: "tracking:read",
    response: ReturnsResponse,
    summary: "Meja Retur: paket retur di gerai, sudah diambil (7 hari), dan dalam perjalanan kembali",
    handler: async (c) => {
      const r = await vaultFor(c.env, c.key.tenantId).returnsOp(c.key.tenantId, { userId: c.actor, role: "cashier" }, { op: "desk", pageSize: 50 })
      if (!r.ok) return vaultErr(r)
      if (r.value.kind !== "desk") return vaultErr({})
      const row = (x: { slug: string; awb_number: string | null; courier_code: string; status: string; condition?: string | null; intake_at?: number | null; storage_deadline_at?: number | null; handback_at?: number | null }) => ({ slug: x.slug, awb: x.awb_number, courier: x.courier_code, status: x.status, condition: x.condition ?? null, intake_at: x.intake_at ?? null, storage_deadline_at: x.storage_deadline_at ?? null, handback_at: x.handback_at ?? null })
      return ok({ at_gerai: r.value.open.map(row), returned_7d: r.value.returned.map(row), incoming: r.value.incoming.map(row) })
    },
  },
  {
    method: "GET",
    path: "/finance/analytics",
    scope: "finance:read",
    response: AnalyticsResponse,
    summary: "Analitik gerai: kiriman, uang loket, laba kas, COD, retur per ekspedisi",
    query: z.strictObject({ periode: z.enum(["hari-ini", "kemarin", "7d", "30d", "bulan-ini", "bulan-lalu", "90d"]).optional() }),
    handler: async (c) => {
      const t = Date.now()
      const period = periodFromParams({ periode: c.query.get("periode") ?? "7d" }, t)
      const r = await vaultFor(c.env, c.key.tenantId).dashboard(c.key.tenantId, { role: "gerai_admin", userId: c.actor, period, previous: previousOf(period), today: resolvePreset("today", t) })
      if (!r.ok) return vaultErr(r)
      if (r.value.kind !== "owner") return vaultErr({})
      // Contract stability, as in `/finance/summary` below: both profit sums stay integers on API v1 and MCP, so an
      // unknown sum (`null` on the app route) answers 0; `kpi.cashProfitPending` counts the shipments it waits for.
      const { kpi } = r.value.data
      return ok({ period, ...r.value.data, kpi: { ...kpi, estimated_margin_idr: kpi.estimated_margin_idr ?? 0, cash_profit_idr: kpi.cash_profit_idr ?? 0 } })
    },
  },
  {
    method: "GET",
    path: "/finance/summary",
    scope: "finance:read",
    response: SummaryResponse,
    summary: "Ringkasan keuangan dua buku",
    description: PROFIT_PERIOD,
    handler: async (c) => {
      const now = Date.now()
      const period = resolvePreset("30d", now)
      const r = await vaultFor(c.env, c.key.tenantId).financeView(c.key.tenantId, now, { fromMs: period.fromMs, toMs: period.toMs })
      if (!r.ok) return vaultErr(r)
      // Contract stability: API v1 (and MCP, which passes this through) has always answered these three sums as
      // integers. A profit the app route reports as unknown (`null`) stays 0 here, and `unpaidHold.amount` stays the
      // sum it always was: a held shipment with no known net cost counts as 0 (the same number as the app route when
      // every cost is known). `unpaidHold.count` still says how many held shipments the amount is about; for the
      // profits, `kpi.cashProfitPending` of `/finance/analytics` counts the paid shipments Mengantar has not settled yet.
      const s = r.value.summary
      const summary = { ...s, unpaidHold: { count: s.unpaidHold.count, amount: r.value.unpaidHoldPartialIdr }, estimated_margin_idr: s.estimated_margin_idr ?? 0, cash_profit_idr: s.cash_profit_idr ?? 0 }
      return ok({ summary: { ...summary, profit_period: { from: period.from, to: period.to, days: period.days } }, discrepancies: r.value.discrepancyCount })
    },
  },
  {
    method: "POST",
    path: "/finance/sync",
    scope: "finance:sync",
    response: SyncResponse,
    errors: [[429, "SYNC_RATE_LIMITED", "A sync ran less than 30 seconds ago"]],
    summary: "Sinkronkan mutasi Mengantar (maks. 1 per 30 detik)",
    handler: async (c) => {
      const r = await vaultFor(c.env, c.key.tenantId).financeSync(c.key.tenantId, "manual")
      if (!r.ok) return vaultErr(r)
      // The synced Mengantar balance is owner money data: only with `finance:read`.
      return ok(c.key.scopes.has("finance:read") ? r.value : { ...r.value, balance: undefined })
    },
  },
]

async function contacts(c: Ctx, op: Parameters<ReturnType<typeof vaultFor>["contacts"]>[1], status = 200): Promise<Response> {
  const r = await vaultFor(c.env, c.key.tenantId).contacts(c.key.tenantId, op, c.actor)
  if (!r.ok) return vaultErr(r)
  const v = r.value
  if (v.kind === "errors") throw new AppError(422, "INVALID_CONTACT", v.errors[0]!.message, Object.fromEntries(v.errors.map((e) => [e.field, e.message])))
  return ok(project(c.key, v), status)
}

async function labels(c: Ctx, slugs: string[]): Promise<Response> {
  const b = c.body as z.infer<typeof LabelBody>
  const r = await vaultFor(c.env, c.key.tenantId).preparePrint(c.key.tenantId, { slugs, reason: b.reprint_reason, actorId: c.actor, trackingHost: await primaryHost(c.env, c.key.tenantId, c.key.tenantSlug), record: true })
  if (!r.ok) return vaultErr(r)
  if (r.value.items.length === 0) {
    const first = r.value.refused[0]
    throw new AppError(first?.code === "SHIPMENT_NOT_FOUND" ? 404 : 409, first?.code ?? "NOTHING_TO_PRINT", first?.message ?? "Tidak ada label yang bisa dicetak.")
  }
  const { items, refused } = r.value
  const headers = { "cache-control": "no-store", "x-refused": String(refused.length), ...(refused.length ? { "x-refused-inv": refused.slice(0, 50).map((x) => `${x.slug}:${x.code}`).join(",") } : {}) }
  if (b.format === "roll_58mm") return new Response(new Uint8Array(items.flatMap((d) => [...escposBytes(rollLines(d))])), { headers: { ...headers, "content-type": "application/octet-stream" } })
  return new Response(labelsPdf(items, b.format), { headers: { ...headers, "content-type": "application/pdf" } })
}

const match = (pattern: string, path: string): Record<string, string> | null => {
  const names: string[] = []
  const re = new RegExp(`^${pattern.replace(/\{(\w+)\}/g, (_m, n: string) => (names.push(n), "([^/]+)"))}$`)
  const m = re.exec(path)
  try {
    return m ? Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1]!)])) : null
  } catch {
    return null // a broken %-sequence names nothing: 404
  }
}

/** Field names of the outlet app's own services → the names of this contract. Any other name passes unchanged. */
const REQUEST_FIELD: Record<string, string> = {
  destinationAreaId: "destination_area_id",
  weightGram: "weight_gram",
  dims: "length_cm",
  codGoodsIdr: "cod_goods_amount_idr",
  declaredValueIdr: "declared_value_idr",
  dangerousGoods: "dangerous_goods",
  senderId: "sender_id",
  recipientId: "recipient_id",
  deliveryInstruction: "delivery_instruction",
  prohibitedAck: "prohibited_ack",
  maskPreset: "mask_preset",
  areaId: "area_id",
  areaLabel: "area_label",
  postalCode: "postal_code",
  brandName: "store_name",
  reason: "reprint_reason",
  file: "csv",
}

/** An error of the shared services as this contract answers it: request field names, and how long to wait on a 429. */
function v1Error(e: AppError, now = Date.now()): AppError {
  const { prohibitedAck, ...rest } = e.fieldErrors
  // Only the counter confirms what is in the parcel (ADR-0005): a key has no field for it, so say where it happens.
  const counter = e.code === "NOT_READY" && prohibitedAck !== undefined
  const fields = Object.fromEntries(Object.entries(counter ? rest : e.fieldErrors).map(([k, m]) => [REQUEST_FIELD[k] ?? k, m]))
  const headers = e.status === 429 && !e.headers["retry-after"] ? { ...e.headers, "retry-after": String(retryAfter(e.code, now)) } : e.headers
  return counter ? new AppError(422, "COUNTER_CHECK_REQUIRED", "Kiriman ini perlu diperiksa di loket gerai sebelum resi diterbitkan.", fields, headers) : new AppError(e.status, e.code, e.userMessage, fields, headers)
}
const retryAfter = (code: string, now: number) => {
  if (code === "DAILY_CAP_REACHED") return Math.ceil((resolvePreset("today", now).toMs - now) / 1000)
  // Issues are counted per clock minute; a finance sync runs at most once per 30 seconds.
  return code === "SYNC_RATE_LIMITED" ? 30 : Math.ceil((60_000 - (now % 60_000)) / 1000)
}

const issueKey = (h: string | null) => (h && /^[A-Za-z0-9_-]{8,64}$/.test(h) ? h : null)

/**
 * Runs one route for an authenticated key: scope check, Idempotency-Key, Zod validation, handler. Shared by the HTTP
 * surface and the MCP tools (TASK-504), so a tool can never skip a check its REST twin enforces.
 */
export async function invoke(
  env: Env,
  exec: ExecutionContext,
  key: ApiKeyPrincipal,
  actor: string,
  r: Route,
  input: { params?: Record<string, string>; query?: Record<string, string>; body?: unknown; idempotencyKey?: string | null },
): Promise<Response> {
  try {
    if (!key.scopes.has(r.scope)) return fail(403, "SCOPE_REQUIRED", `Kunci API ini tidak punya izin ${r.scope}.`)
    if (r.idempotent && !issueKey(input.idempotencyKey ?? null)) return fail(400, "IDEMPOTENCY_KEY_REQUIRED", "Header Idempotency-Key wajib untuk aksi ini.")
    let body: unknown = undefined
    if (r.body) {
      const parsed = r.body.safeParse(input.body === undefined ? {} : input.body, { error: zodMessage })
      if (!parsed.success) return fail(422, "INVALID_REQUEST", "Data permintaan tidak valid.", zodFieldErrors(parsed.error, "body"))
      body = parsed.data
    }
    let query = new URLSearchParams(input.query ?? {})
    if (r.query) {
      const parsed = r.query.safeParse(Object.fromEntries(query), { error: zodMessage })
      if (!parsed.success) return fail(422, "INVALID_REQUEST", "Parameter tidak valid.", zodFieldErrors(parsed.error, "query"))
      query = new URLSearchParams(Object.entries(parsed.data).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])))
    }
    return await r.handler({ env, key, actor, params: input.params ?? {}, query, body, exec })
  } catch (err) {
    if (err instanceof z.ZodError) return fail(404, "NOT_FOUND", "Data tidak ditemukan.")
    if (err instanceof AppError) return fromError(v1Error(err))
    console.error("API_V1_ERROR", err instanceof Error ? err.message : String(err))
    return fromError(err)
  }
}

export const routeOf = (method: Route["method"], path: string) => ROUTES.find((r) => r.method === method && r.path === path)!

/** Bearer key + per-key/IP rate limit; null response means the caller may proceed. */
export async function gate(env: Env, request: Request): Promise<{ key: ApiKeyPrincipal } | { res: Response }> {
  const key = await authenticate(env, request, Date.now())
  if (!key) return { res: fail(401, "UNAUTHENTICATED", "Kunci API tidak valid atau sudah dicabut.", {}, { "www-authenticate": 'Bearer realm="geraiexpress"' }) }
  const ip = ipGroup(clientIp(request) ?? "x")
  const { success } = env.RATE_LIMITER ? await env.RATE_LIMITER.limit({ key: `v1:${key.keyId}:${ip}` }) : { success: true }
  if (!success) return { res: fail(429, "RATE_LIMITED", "Terlalu banyak permintaan. Coba lagi sebentar lagi.", {}, { "retry-after": "60" }) }
  return { key }
}

export async function handleApiV1(request: Request, env: Env, exec: ExecutionContext): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.slice("/api/v1".length) || "/"
  if (path === "/openapi.json" && request.method === "GET") return Response.json(openApi(`https://${url.host}`), { headers: { "cache-control": "public, max-age=300" } })
  if (path === "/docs" && request.method === "GET") return docsPage()
  for (const r of ROUTES) {
    if (r.method !== request.method) continue
    const params = match(r.path, path)
    if (!params) continue
    const g = await gate(env, request)
    if ("res" in g) return g.res
    let body: unknown = undefined
    if (r.body) {
      const text = await request.text()
      try {
        body = text.trim() ? JSON.parse(text) : undefined
      } catch {
        return fail(400, "INVALID_JSON", "Isi permintaan bukan JSON yang valid.")
      }
    }
    return invoke(env, exec, g.key, `apikey:${g.key.keyId}`, r, { params, query: Object.fromEntries(url.searchParams), body, idempotencyKey: request.headers.get("idempotency-key") })
  }
  return fail(404, "NOT_FOUND", "Alamat API tidak ditemukan.")
}

// ---- OpenAPI 3.1 from the same table -------------------------------------------------------------------------------

const ErrorSchema = { type: "object", properties: { ok: { const: false }, error: { type: "object", properties: { code: { type: "string" }, message: { type: "string", description: "Indonesian, user-facing" }, field_errors: { type: "object", additionalProperties: { type: "string" } } }, required: ["code", "message"] } }, required: ["ok", "error"] }

/** JSON Schema of a response, without the per-schema dialect marker (the document declares it once). */
const schemaOf = (s: z.ZodType) => {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(s)
  return schema
}

const SLUG_PARAM = { ...z.toJSONSchema(INV_CODE, { io: "input" }), $schema: undefined, example: "8k4m2p7" }
const RETRY_AFTER = { "Retry-After": { description: "Seconds to wait; for DAILY_CAP_REACHED until 00.00 WIB", schema: { type: "integer" } } }
const errorResponses = (r: Route) => {
  const all = errorsOf(r)
  return Object.fromEntries(
    [...new Set(all.map(([status]) => status))].map((status) => [
      String(status),
      { description: all.flatMap(([st, code, meaning]) => (st === status ? [`\`${code}\`: ${meaning}.`] : [])).join("\n\n"), ...(status === 429 ? { headers: RETRY_AFTER } : {}), content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
    ]),
  )
}
const ABOUT = `Connects online stores, WhatsApp bots and AI assistants to one gerai. Money is integer Rupiah (\`_idr\`), weight integer grams (\`weight_gram\`). Counter payments are not available over the API.

Limits: 60 requests per minute per key and IP address; 30 quotes and drafts per minute and 20 issued INVs per minute per gerai; one finance sync per 30 seconds; and the daily Rupiah cap of a key with \`shipments:issue\`, counted per WIB day. Every 429 carries \`Retry-After\` in seconds.

Errors: \`error.code\` is stable, \`error.message\` is Indonesian and may be shown, and \`error.field_errors\` names the fields of the request. A route with query parameters refuses an unknown one; an unknown body field is ignored, except inside \`rows\` of a Paket Massal.`

export function openApi(server: string): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const r of ROUTES) {
    const params = [...r.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: m[1] === "slug" ? SLUG_PARAM : { type: "string", format: "uuid" } }))
    const query = r.query ? Object.entries((z.toJSONSchema(r.query) as { properties?: Record<string, unknown>; required?: string[] }).properties ?? {}).map(([name, schema]) => ({ name, in: "query", required: ((z.toJSONSchema(r.query!) as { required?: string[] }).required ?? []).includes(name), schema })) : []
    const headers = r.idempotent ? [{ name: "Idempotency-Key", in: "header", required: true, description: "Not stored. Repeat a call whose answer was lost: an INV is issued and paid, and a batch committed, at most once, whatever key the repeat carries.", schema: { type: "string", pattern: "^[A-Za-z0-9_-]{8,64}$" } }] : []
    const op: Record<string, unknown> = {
      operationId: `${r.method.toLowerCase()}${r.path.replace(/\{(\w+)\}/g, "By_$1").replace(/[^A-Za-z0-9]+(\w)/g, (_m, ch: string) => ch.toUpperCase())}`,
      summary: r.summary,
      description: `${r.description ? `${r.description}\n\n` : ""}Scope: \`${r.scope}\`.`,
      tags: [r.path.split("/")[1]!],
      security: [{ bearer: [r.scope] }],
      parameters: [...params, ...query, ...headers],
      responses: {
        [String(r.status ?? 200)]: {
          description: r.status === 201 ? "Created" : "OK",
          ...(r.headers ? { headers: r.headers } : {}),
          content: r.produces
            ? Object.fromEntries(r.produces.map((t) => [t, { schema: { type: "string", format: "binary" } }]))
            : { "application/json": { schema: { type: "object", properties: { ok: { const: true }, data: r.response ? schemaOf(r.response) : {} }, required: ["ok", "data"] } } },
        },
        ...errorResponses(r),
      },
    }
    if (r.body) op.requestBody = { required: true, content: { "application/json": { schema: z.toJSONSchema(r.body, { io: "input" }) } } }
    paths[r.path] = { ...(paths[r.path] ?? {}), [r.method.toLowerCase()]: op }
  }
  return {
    openapi: "3.1.0",
    info: { title: "GeraiExpress Partner API", version: "1.0.0", description: ABOUT },
    servers: [{ url: `${server}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "gx_live_…" } }, schemas: { Error: ErrorSchema } },
    security: [{ bearer: [] }],
    paths,
  }
}

/** The viewer as published on npm (not jsDelivr's own minified copy, which may change), checked by its hash: it runs on
 *  the origin of the workspace session, so the browser refuses any other content. A new version needs a new hash. */
const DOCS_SCRIPT = "https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.25.0/dist/browser/standalone.js"
const DOCS_SCRIPT_HASH = "sha384-aYYa3Qxeo6+Z48D3AmUywxDcZRSrJHutGAgpJiBtkiofix52Px1F0p8tFptEbnNX"

/** Scalar API reference (self-hosted HTML that loads the pinned Scalar script from its CDN). */
function docsPage(): Response {
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GeraiExpress Partner API</title><meta name="robots" content="noindex"></head>
<body><script id="api-reference" data-url="/api/v1/openapi.json"></script><script src="${DOCS_SCRIPT}" integrity="${DOCS_SCRIPT_HASH}" crossorigin="anonymous"></script></body></html>`
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
      "content-security-policy": `default-src 'self'; script-src ${DOCS_SCRIPT}; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src https://cdn.jsdelivr.net data:; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  })
}
