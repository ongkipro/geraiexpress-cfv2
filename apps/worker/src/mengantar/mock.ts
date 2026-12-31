// Deterministic offline Mengantar for local development and tests (spec 07 §2: never call live Mengantar without
// explicit sandbox keys). Shapes follow the recorded fixtures of TASK-201/202; values are synthetic.
import { NORMAL_RATE_AREA_ID } from "../pricing/quote/engine"
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

/**
 * One history entry in the live shape (production, 2026-12-24): never `status` / `statusCategory`; `date` is Asia/Jakarta
 * `DD-MM-YYYY HH:mm`, oldest first; the other keys (`name`, `phone`, `driverName`, …) are personal data.
 */
export type MockScan = { date: string; desc: string; code?: string; [k: string]: unknown }
/** Proof links of a delivered order; answered only by a lookup with `order_id`, like Mengantar. */
export type MockProof = { photo?: string | null; video?: string | null; status?: string; date?: string }
/** Order read-back fixtures keyed by AWB or ORDER_ID; the current category is the order's `status`. */
export const mockOrders = new Map<string, { cnote_no: string; ORDER_ID: string; status: string; lastStatusChange?: string; history: MockScan[]; proofHistory?: MockProof[]; isReturnAddressDifferent?: boolean; [k: `RETURN_${string}`]: string }>()
/** The per-courier entry shapes seen live. JNE's own scan codes are not categories; iDexpress sends no code. */
export function mockScan(courier: string, category: string, date: string): MockScan {
  if (courier === "JNE") {
    const [code, desc] = { "PENDING PICKUP": ["RC1", "SHIPMENT RECEIVED AT [BANDUNG]"], "ON DELIVERY": ["IP3", "WITH DELIVERY COURIER [BANDUNG]"], DELIVERED: ["D02", "DELIVERED TO [CONTOH | BANDUNG]"], RTS: ["R01", "SHIPMENT RETURN [BANDUNG]"] }[category] ?? ["U05", category]
    return { date, desc: desc!, code: code!, location: "BANDUNG", photo1: "", type: "cnote" }
  }
  if (courier === "iDexpress") return { date, desc: `Paket: ${category}`, counter_name: "Konter Contoh" }
  return { date, desc: `Paket: ${category}`, code: category, name: "Kurir Contoh", phone: "", note: "", counter_name: "Konter Contoh" }
}

/** Discount Mengantar currently gives this mock seller, per rate key, in bps (default 2000 regular, 2000 cargo). */
export const mockDiscountBps = new Map<string, number>()
/** Seller keys Mengantar answers with a bare `403 "Not allowed"` (replaced or invalid key, TASK-740). */
export const mockRejectedKeys = new Set<string>()
/** Seller keys of another Mengantar account: accepted, but none of the orders made here is theirs to read. */
export const mockForeignKeys = new Set<string>()
/** Verification outcome `sellers/list` reports per externalUserId (Partner docs 2.1.0); default unverified, nothing verified. */
export const mockSellerVerification = new Map<string, { kycStatus: "unverified" | "pending" | "verified" | "rejected"; emailVerified: boolean; phoneVerified: boolean; active?: boolean }>()
/** Base discount answered by the keyless public estimate (`/api/order/allEstimatePublic`), per rate key. */
export const mockPublicBps = new Map<string, number>()
/** Rate keys priced flat on every route except to `NORMAL_RATE_AREA_ID`, with the rupiah taken off per kg. */
export const mockFlat = new Map<string, number>()

/** Rate keys answered as `unsupported: true` (coverage gaps); `<key>Pickup` flags `unsupportedPickup`. */
export const mockUnsupported = new Set<string>()
/** When on, every COD estimate returns a different fee (spec 02 §3.3 `COD_FEE_UNSTABLE`). */
export const mockCodFeeUnstable = { on: false, n: 0 }

/** Fault injection for tests: the next call to a route throws a timeout (after or before Mengantar applied it). */
export const mockFaults: {
  /** `POST /sellers` refuses new registrations with this data code while set. */
  registerRefused?: "PHONE_NOT_ALLOWED" | "INVALID_PHONE" | "INVALID_EMAIL" | "EMAIL_NOT_ALLOWED" | "INVALID_NAME"
  /** Every Partner call is refused with this platform code while set. */
  partnerRefused?: "UNAUTHORIZED" | "INVALID_TIMESTAMP" | "IP_NOT_ALLOWED" | "PARTNER_DEACTIVATED"
  /** The next `sellers/list` call: refused by the minute limit, or no answer. */
  list?: "rate_limited" | "timeout"
  /** `regenerate` answers with a null `callbackSecret`, or without the field. */
  regenerateSecret?: "null" | "absent"
  regenerate?: "timeout_after_apply" | "timeout_before_apply" | "error" | "SELLER_DEACTIVATED" | "API_KEY_DISABLED"
  apiKey?: "timeout" | "rate_limited" | "SELLER_DEACTIVATED" | "API_KEY_DISABLED"
  order?: "timeout_after_create" | "odd_status_after_create" | "timeout_then_refused" | "timeout_then_rate_limited" | "rate_limited" | "timeout_before_create" | "validation_error" | "replayed_5xx" | "unavailable" | "closed_destination" | "replayed_empty" | "replayed_slot_400" | "courier_refused" | "awb_pending" | "cod_no_resi"
  /** The next `POST /order` answers exactly this and creates nothing (a text body: a gateway page, not Mengantar). */
  orderRefusal?: { status: number; body: Record<string, unknown> | string }
  /** The next `POST /order` waits on this promise first (one-shot); a J&T create meanwhile gets the documented uncoded 409. */
  orderGate?: Promise<void>
  /** `courier_not_ready`: skipped with the courier's reason in `errorMessages` (lion, anteraja, pos, spx). */
  deleteOrder?: "timeout_after_delete" | "timeout_before_delete" | "refused" | "skipped" | "courier_not_ready" | "not_allowed"
  readBack?: "timeout"
  /** The next seller estimate waits on this promise first (one-shot). */
  estimateGate?: Promise<void>
  /** Every estimate fails while set. */
  estimate?: "error"
  /** Answers an estimate by its query (a refusal, a 5xx, a row without `codFee`); undefined = the normal answer. */
  estimateAnswer?: (q: URLSearchParams) => { status: number; body: unknown } | undefined
  /** `GET /order` for these order ids times out (every call while set). */
  readBackFailFor?: Set<string>
  /** `GET /order` for these order ids shows them still unpaid (a lagging provider view) while set. */
  readBackLagFor?: Set<string>
  /** `"error"`: the next page fails; `"error_on_cursor"`: the next page after the first one fails; `"timeout"`: no answer
   *  in time (once); `"forbidden"`: the key has no `Check balance` permission (while set). */
  invoices?: "error" | "error_on_cursor" | "timeout" | "forbidden"
  /** Optional top-level `balance` returned by `GET /invoices` when no cleared invoice exists (tests `topBalance` fallback). */
  topBalance?: number
  /** Top-level current `balance` of `GET /invoices`, whatever the rows say. */
  currentBalance?: number
  /** `live_low_balance`: live Mengantar's exact HTTP 400 `"balance is not enough"` (no `code`). `failed_after_pay` /
   *  `failed_before_pay`: the documented 400 `PAY_UNPAID_FAILED`, with the orders already paid or not. */
  payUnpaid?: "live_low_balance" | "in_progress" | "timeout" | "unresolved" | "failed_after_pay" | "failed_before_pay" | "not_allowed"
  /** `sellers/list` ignores the externalUserId filter and returns every seller (loose provider filter). */
  listIgnoresFilter?: true
  /** Every Public API call answers `403 IP_NOT_ALLOWED` (DEC-232 alert drill). */
  publicIpNotAllowed?: true
  /** Every Public API call answers an uncoded 403 with another body (a refusal that is not a stale key). */
  publicForbiddenOther?: boolean
  /** Every Public API call answers live Mengantar's `403 {"message":"Not allowed"}` (stale or invalid seller key). */
  publicKeyRejected?: true
  /** Every Partner call answers the nginx 301 that `api-public` gives `/api/partner/v1/*` today (spec 10 §5). */
  partnerRedirect?: true
  /** `PUT /address/{id}`: no answer in time, with the change stored or not (once). */
  addressPut?: "timeout_after_apply" | "timeout_before_apply"
  /** `GET /address` gives no answer in time (while set). */
  addressList?: "timeout"
  /** `POST /address` waits on this promise first (tests interleave a request while dispatch is awaiting). */
  addressGate?: Promise<void>
  /** The next area search waits on this promise first (one-shot; TASK-701 R2-F1 holds an older display publication). */
  areaSearchGate?: Promise<void>
  /** Pos Indonesia COD create-order answers 403 with this eligibility status (create-order "Pos Indonesia"). */
  posCod?: "new_seller" | "insufficient" | "blocked"
  /** `GET /getReceiverScoreByNumberUser` answers 403 (not whitelisted) or 429 (daily limit). */
  receiverScore?: 403 | 429
  /** `/dropshippers` answers 403 "feature not enabled". */
  dropshipperDisabled?: true
  /** `POST /ticket`: lost answer after the ticket was made, before it was made, or one `REQUEST_IN_PROGRESS` first. */
  ticketCreate?: "timeout_after_create" | "timeout_before_create" | "in_progress_once"
  /** `POST /ticket/reply`: lost answer after the reply was stored, or before. */
  ticketReply?: "timeout_after_reply" | "timeout_before_reply"
  /** `GET /ticket` (list) answers a 500 while set. */
  ticketList?: "error"
  /** New claims are answered past the courier deadline (with `warning`). */
  ticketPastDeadline?: true
} = {}

/** Requests the mock received, for contract assertions (path without the key, method, parsed body). */
export const mockLog: Array<{ path: string; method: string; body: Record<string, unknown> }> = []
/** Creates that waited on `orderGate`, per courier, now. */
const mockCreating = new Map<string, number>()
/** Extra promo per rate key in bps (v2.0.0 `discountExtra`, already netted in `estimatedSpecialPrice`). */
export const mockDiscountExtraBps = new Map<string, number>()
/** Cargo minimum in kg per cargo rate key (default 5). */
export const mockCargoMinKg = new Map<string, number>()
/** Saved pickup addresses by `_id` (to validate `pinpointData` for a Pos scheduled pickup). */
export const mockAddresses = new Map<string, Record<string, unknown>>()
const mockTimes = new Set<string>()
/** Saved dropshippers by `name|phone`; changing or removing one is what Seller Web does. */
export const mockDropshippers = new Map<string, { id: string; name: string; phone: string }>()

/** Seller balance per mock key (IDR); an order the balance cannot cover is created unpaid (no AWB). */
export const mockSeller = { balanceIdr: 1_000_000, createCalls: 0, payUnpaidCalls: 0, deleteCalls: 0, invoiceCalls: 0, keyReadCalls: 0, listCalls: 0 }
/** `/invoices` rows this mock seller returns (newest first by `createdAt`); tests push fixtures here. */
export const mockInvoices: Array<Record<string, unknown>> = []
/** `pay-unpaid` answers remembered per `idempotencyKey` (replayed with `Idempotent-Replayed: true`). */
const mockPayReplies = new Map<string, Record<string, unknown>>()
export const lastPayUnpaidKey: { value: string | null } = { value: null }
export const lastInvoiceQuery: { updatedSince: string | null } = { updatedSince: null }

type MockOrder = { _id: string; ORDER_ID: string; cnote_no: string | null; batch: string; batch_id: string; isPaid: boolean; status: string; statusCategory: string; destinationMark: string; customerName?: string; DESTINATION_CODE: string | null; WEIGHT: string; COD_FEE: string; courier: string; cost: number; history: MockScan[]; /** Message of the courier on a refused order (`status: "error"`). */ error?: string; /** Deleted: only the read by order number still lists it, marked `isDeleted: true`. */ isDeleted?: boolean; /** Courier canceled before pickup (v2.0.7: deletable, refunded once). */ courierCanceledBeforePickup?: boolean; refunded?: boolean; proofHistory?: MockProof[]; isReturnAddressDifferent?: boolean }
/** Orders created through the mock `POST /order`, by ORDER_ID. */
export const mockCreated = new Map<string, MockOrder>()
/** `GET /order` as Mengantar answers it: no `statusCategory`, no mock bookkeeping. */
const listed = ({ statusCategory: _c, cost: _n, courierCanceledBeforePickup: _p, refunded: _r, isDeleted: _d, ...o }: MockOrder) => ({ ...o, isDeleted: false })
const idempotent = new Map<string, { status: number; body: unknown }>()
const hex24 = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("")
const jakartaNow = () => {
  const d = new Date(Date.now() + 7 * 3600_000)
  const p2 = (n: number) => String(n).padStart(2, "0")
  return `${p2(d.getUTCDate())}-${p2(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`
}
const digits = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => String(b % 10)).join("")
const awbFor = (courier: string) => `${courier.toUpperCase().slice(0, 3)}${digits(10)}`

const sellers = new Map<string, { sellerId: string; email: string; apiKey: string; callbackSecret?: string }>()
const takenEmails = new Set(["sudahada@contoh.test"])

/** Test helper: simulates a Partner-registered seller regenerating their own API key inside Seller Web Mengantar. */
export function mockSellerSelfRegenerate(sellerId: string, nextApiKey: string): boolean {
  for (const s of sellers.values()) {
    if (s.sellerId === sellerId) {
      s.apiKey = nextApiKey
      s.callbackSecret = `cb-${crypto.randomUUID().slice(0, 12)}`
      return true
    }
  }
  return false
}

export const mockFetch: typeof fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
  const body = init?.body && !(init.body instanceof FormData) ? JSON.parse(String(init.body)) : {}
  const p = url.pathname
  if (p.startsWith("/api/public/")) mockLog.push({ path: p.replace(/^\/api\/public\/[^/]+/, ""), method: init?.method ?? "GET", body })
  if (mockFaults.publicIpNotAllowed && p.startsWith("/api/public/")) return json(403, { success: false, code: "IP_NOT_ALLOWED", message: "IP not allowed" })
  if (mockFaults.publicKeyRejected && p.startsWith("/api/public/")) return json(403, { success: false, message: "Not allowed" })
  if (p.startsWith("/api/public/") && mockRejectedKeys.has(decodeURIComponent(p.split("/")[3] ?? ""))) return json(403, { success: false, message: "Not allowed" })
  if (mockFaults.publicForbiddenOther && p.startsWith("/api/public/")) return json(403, { success: false, message: "Forbidden" })
  if (/^\/api\/public\/[^/]+\/ticket(\/|$)/.test(p)) return ticketRoute(decodeURIComponent(p.split("/")[3] ?? ""), p.replace(/^\/api\/public\/[^/]+/, ""), url, init, body)
  if (mockFaults.partnerRedirect && p.startsWith("/api/partner/")) return new Response("<html>301 Moved Permanently</html>", { status: 301, headers: { location: `https://app.mengantar.com${p}`, "content-type": "text/html" } })
  if (mockFaults.partnerRefused && p.startsWith("/api/partner/")) return json(mockFaults.partnerRefused === "UNAUTHORIZED" || mockFaults.partnerRefused === "INVALID_TIMESTAMP" ? 401 : 403, { success: false, code: mockFaults.partnerRefused, message: "refused" })
  if (p === "/api/partner/v1/sellers") {
    if (String(body.email).startsWith("timeout")) throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    const existing = sellers.get(body.externalUserId)
    if (existing) return json(200, { success: true, alreadyRegistered: true, data: { sellerId: existing.sellerId, email: existing.email, apiKey: existing.apiKey } })
    if (mockFaults.registerRefused) return json(400, { success: false, code: mockFaults.registerRefused, message: "refused" })
    if (takenEmails.has(body.email) || String(body.email).startsWith("sudahada-")) return json(409, { success: false, code: "EMAIL_ALREADY_REGISTERED", message: "exists" })
    const seller = { sellerId: crypto.randomUUID().replace(/-/g, "").slice(0, 24), email: body.email, apiKey: `MOCK-${crypto.randomUUID().slice(0, 8)}` }
    sellers.set(body.externalUserId, seller)
    return json(201, { success: true, alreadyRegistered: false, data: seller })
  }
  if (p === "/api/partner/v1/sellers/list") {
    mockSeller.listCalls++
    const listFault = mockFaults.list
    delete mockFaults.list
    if (listFault === "timeout") throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    if (listFault === "rate_limited") return new Response(JSON.stringify({ success: false, code: "RATE_LIMITED", message: "slow down" }), { status: 429, headers: { "content-type": "application/json", "retry-after": "7" } })
    const s = body.externalUserId ? sellers.get(body.externalUserId) : null
    const verification = (k: string) => {
      const v = mockSellerVerification.get(k) ?? { kycStatus: "unverified" as const, emailVerified: false, phoneVerified: false }
      return { active: v.active ?? true, kycStatus: v.kycStatus, emailVerified: v.emailVerified, phoneVerified: v.phoneVerified }
    }
    const all = [...sellers.entries()].map(([k, v]) => ({ ...v, externalUserId: k, ...verification(k) }))
    const list = mockFaults.listIgnoresFilter ? all : body.externalUserId ? (s ? [{ ...s, externalUserId: body.externalUserId, ...verification(body.externalUserId) }] : []) : all
    const page = Number(body.page ?? 1)
    const size = Number(body.size ?? 50)
    const rows = list.reverse().slice((page - 1) * size, page * size)
    return json(200, { success: true, data: { sellers: rows.map(({ apiKey: _k, callbackSecret: _c, ...r }) => r), page, size, total: list.length, totalPages: Math.ceil(list.length / size) } })
  }
  if (p === "/api/partner/v1/sellers/api-key" || p === "/api/partner/v1/sellers/api-key/regenerate") {
    if (p === "/api/partner/v1/sellers/api-key") mockSeller.keyReadCalls++
    const entry = [...sellers.values()].find((s) => s.sellerId === body.sellerId)
    if (!entry) return json(404, { success: false, code: "SELLER_NOT_FOUND" })
    const timeout = () => Object.assign(new Error("timeout"), { name: "TimeoutError" })
    if (p.endsWith("regenerate")) {
      const fault = mockFaults.regenerate
      delete mockFaults.regenerate
      if (fault === "error") return json(400, { success: false, code: "SELLER_INACTIVE", message: "inactive" })
      if (fault === "SELLER_DEACTIVATED" || fault === "API_KEY_DISABLED") return json(403, { success: false, code: fault, message: "disabled" })
      if (fault === "timeout_before_apply") throw timeout()
      entry.apiKey = `MOCK-${crypto.randomUUID().slice(0, 8)}`
      entry.callbackSecret = `cb-${crypto.randomUUID().slice(0, 12)}`
      if (fault === "timeout_after_apply") throw timeout()
      const secret = mockFaults.regenerateSecret
      return json(200, { success: true, data: { sellerId: entry.sellerId, apiKey: entry.apiKey, ...(secret === "absent" ? {} : { callbackSecret: secret === "null" ? null : entry.callbackSecret }) } })
    }
    const keyFault = mockFaults.apiKey
    if (keyFault) {
      delete mockFaults.apiKey
      if (keyFault === "timeout") throw timeout()
      if (keyFault === "rate_limited") return json(429, { success: false, code: "RATE_LIMITED", message: "slow down" })
      return json(403, { success: false, code: keyFault, message: "disabled" })
    }
    return json(200, { success: true, data: { sellerId: entry.sellerId, apiKey: entry.apiKey } })
  }
  if (/^\/api\/public\/[^/]+\/order$/.test(p) && (init?.method ?? "GET") === "GET") {
    if (mockFaults.readBack === "timeout") {
      delete mockFaults.readBack
      throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    }
    if (mockForeignKeys.has(decodeURIComponent(p.split("/")[3] ?? ""))) return json(200, { success: true, data: [], nextCursor: "" })
    const kw = url.searchParams.get("keyword")
    if (kw !== null) {
      // As documented: the order number, the AWB and the receiver name, plain text, not case sensitive.
      const k = kw.toUpperCase()
      const hits = [...mockCreated.values()].filter((o) => !o.isDeleted && [o.ORDER_ID, o.cnote_no ?? "", o.customerName ?? ""].some((v) => v.toUpperCase().includes(k)))
      return json(200, { success: true, data: hits.map(listed), nextCursor: null })
    }
    const id = url.searchParams.get("tracking_id") ?? url.searchParams.get("order_id") ?? ""
    const withProof = <T extends { proofHistory?: MockProof[] }>(o: T): T => ({ ...o, proofHistory: url.searchParams.has("order_id") ? (o.proofHistory ?? []) : [] })
    if (mockFaults.readBackFailFor?.has(id)) throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    // An unknown order answers 200 with an empty list (docs "Get orders"). A deleted one does too on the list and
    // the AWB read, but the read by its order number still lists it: `status: "active"`, its old AWB and
    // `isDeleted: true` (sandbox, 2026-12-27).
    const none = json(200, { success: true, data: [], nextCursor: "" })
    const created = mockCreated.get(id) ?? [...mockCreated.values()].find((o) => o.cnote_no === id)
    if (created?.isDeleted && url.searchParams.get("order_id") === created.ORDER_ID) return json(200, { success: true, data: [{ ...listed(created), status: "active", isDeleted: true }] })
    if (created && mockFaults.readBackLagFor?.has(created.ORDER_ID)) return json(200, { success: true, data: [{ ...listed(created), isPaid: false, cnote_no: null, status: "active" }] })
    if (created) return created.isDeleted ? none : json(200, { success: true, data: [withProof(listed(created))] })
    const o = mockOrders.get(id)
    return o ? json(200, { success: true, data: [withProof(o)] }) : none
  }
  if (/^\/api\/public\/[^/]+\/address$/.test(p) && init?.method === "POST" && mockFaults.addressGate) {
    const gate = mockFaults.addressGate
    delete mockFaults.addressGate
    await gate
  }
  if (/^\/api\/public\/[^/]+\/address(\/[0-9a-f]{24})?$/.test(p) && (init?.method === "POST" || init?.method === "PUT")) {
    // v2.0.0 add-users-address: PICKUP_PIC and PICKUP_PIC_PHONE are required when adding.
    for (const f of ["PICKUP_NAME", "PICKUP_PIC", "PICKUP_PIC_PHONE", "PICKUP_ADDRESS", "PICKUP_AUTOFILL"]) if (init.method === "POST" && !body[f]) return json(400, { success: false, field: f, message: `${f} is required` })
    const id = p.split("/")[5] ?? hex24()
    const fault = init.method === "PUT" ? mockFaults.addressPut : undefined
    if (fault) delete mockFaults.addressPut
    if (fault !== "timeout_before_apply") mockAddresses.set(id, { ...(mockAddresses.get(id) ?? {}), ...body })
    if (fault) throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    return json(200, { success: true, data: { isReturnDifferentFromPickup: false, ...mockAddresses.get(id), _id: id } })
  }
  if (/^\/api\/public\/[^/]+\/address$/.test(p) && (init?.method ?? "GET") === "GET") {
    if (mockFaults.addressList) throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    return json(200, { success: true, data: [...mockAddresses].map(([_id, a]) => ({ _id, isReturnDifferentFromPickup: a.isReturnDifferentFromPickup === true })) })
  }
  if (/^\/api\/public\/[^/]+\/time$/.test(p) && init?.method === "POST") {
    if (!/^\d{2}-\d{2}-\d{4}$/.test(String(body.date))) return json(400, { success: false, message: "Error on add time" })
    if (!/^(09|1\d|20):00$/.test(String(body.time))) return json(400, { success: false, message: "Time allowed 09:00, 10:00, 11:00, 12:00, 13:00, 14:00, 15:00, 16:00, 17:00, 18:00, 19:00, 20:00" })
    if (!mockAddresses.has(String(body.address_id))) return json(404, { success: false, message: "address not found" })
    const id = hex24()
    mockTimes.add(id)
    return json(200, { success: true, data: { _id: id, date: body.date, time: body.time } })
  }
  if (/^\/api\/public\/[^/]+\/getReceiverScoreByNumberUser$/.test(p)) {
    if (mockFaults.receiverScore === 403) return json(403, { success: false, message: "Not allowed" })
    if (mockFaults.receiverScore === 429) return json(429, { success: false, message: "Daily limit reached" })
    const search = url.searchParams.getAll("search")
    if (search.length !== 1 || !search[0]) return json(422, { success: false, message: "Missing 'search' in the query param." })
    const phone = search[0].replace(/^(\+?62|0)/, "")
    if (phone.endsWith("0")) return json(200, { success: true, data: { JNE: {}, JT: {}, summary: { average_number: null, average_score: "-" } } })
    const rts = Number(phone.at(-1)) % 4
    const total = 10
    const rate = Math.round(((total - rts) * 100) / total) / 10
    const grade = rate >= 9 ? "A" : rate >= 8 ? "A-" : rate >= 7 ? "B" : "B-"
    return json(200, { success: true, data: { phone, JNE: { total, value: 1000000, inProgress: 0, delivered: total - rts, rts, undelivered: 0, rate }, summary: { average_number: rate, average_score: phone.endsWith("1") ? `≈${grade}` : grade } } })
  }
  if (/^\/api\/public\/[^/]+\/dropshippers$/.test(p)) {
    if (mockFaults.dropshipperDisabled) return json(403, { success: false, message: "Dropshipper Feature is not enabled. Enable it through Seller Web." })
    if (init?.method === "POST") {
      const name = String(body.name ?? "").trim()
      const phone = String(body.phone ?? "").trim()
      if (!name || !phone) return json(400, { success: false, message: "Missing fields: name, phone" })
      const k = `${name}|${phone}`
      const existing = mockDropshippers.get(k) ?? { id: hex24(), name, phone }
      mockDropshippers.set(k, existing)
      return json(201, { success: true, data: existing })
    }
    const q = (url.searchParams.get("search") ?? "").toLowerCase()
    return json(200, { success: true, data: [...mockDropshippers.values()].filter((d) => d.name.toLowerCase().startsWith(q) || d.phone.startsWith(q)) })
  }
  if (/^\/api\/public\/[^/]+\/order\/simulation$/.test(p) && init?.method === "POST") {
    const o = mockCreated.get(String(body.orderId)) ?? [...mockCreated.values()].find((x) => x.cnote_no === body.trackingId)
    if (!o) return json(404, { success: false, message: "Order not found" })
    const next = String(body.statusCategory ?? body.status)
    if (!["ON DELIVERY", "DELIVERED", "RTS"].includes(next)) return json(400, { success: false, message: "Invalid statusCategory" })
    const previous = o.statusCategory
    o.status = next
    o.statusCategory = next
    o.history.push(mockScan(o.courier, next, jakartaNow()))
    return json(200, { success: true, data: { orderId: o.ORDER_ID, trackingNumber: o.cnote_no, courier: o.courier, previousStatusCategory: previous, statusCategory: next, history: o.history } })
  }
  if (/^\/api\/public\/[^/]+\/order$/.test(p) && init?.method === "POST") {
    const headers = new Headers(init?.headers)
    const key = headers.get("idempotencyKey") ?? headers.get("idempotencykey") ?? ""
    const running = mockCreating.get(String(body.courier)) ?? 0
    if (running > 0 && body.courier === "JT") return json(409, { success: false, message: "Sedang ada proses pembuatan order JT Premium yang berjalan. Mohon gabungkan semua order dalam 1 batch yang sama daripada mengirim beberapa batch secara bersamaan." })
    if (mockFaults.orderGate) {
      const gate = mockFaults.orderGate
      delete mockFaults.orderGate
      mockCreating.set(String(body.courier), running + 1)
      await gate
      mockCreating.set(String(body.courier), running)
    }
    const fault = mockFaults.order
    delete mockFaults.order
    if (fault === "timeout_before_create") throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    // Nothing created, and the same request sent again is refused (the key was never held).
    if (fault === "timeout_then_refused") {
      mockFaults.order = "validation_error"
      throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    }
    // Nothing created, then an edge rate limit answers before Mengantar reads the key (says nothing about the first try).
    if (fault === "timeout_then_rate_limited") {
      mockFaults.order = "rate_limited"
      throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    }
    if (fault === "rate_limited") return json(429, { success: false, message: "Too Many Requests" })
    if (mockFaults.orderRefusal) {
      const { status, body: answer } = mockFaults.orderRefusal
      delete mockFaults.orderRefusal
      return typeof answer === "string" ? new Response(answer, { status, headers: { "content-type": "text/html" } }) : json(status, answer)
    }
    if (fault === "unavailable") return json(503, { success: false, code: "IDEMPOTENCY_UNAVAILABLE", message: "unavailable" })
    const prior = idempotent.get(key)
    if (prior) return new Response(JSON.stringify(prior.body), { status: prior.status, headers: { "content-type": "application/json", "idempotent-replayed": "true" } })
    if (fault === "validation_error") return json(400, { success: false, code: "VALIDATION_ERROR", message: "customerPhone must be 10-15 digits" })
    if (fault === "replayed_slot_400") return new Response(JSON.stringify({ success: false, message: "pickup.time_id is invalid" }), { status: 400, headers: { "content-type": "application/json", "idempotent-replayed": "true" } })
    if (fault === "replayed_empty") return new Response(JSON.stringify({ success: true, data: [], ordersClosedDestination: [], idempotentReplayed: true }), { status: 200, headers: { "content-type": "application/json", "idempotent-replayed": "true" } })
    // Docs 2.0.7: nothing created → 400, no batch, each closed order carries its reason.
    if (fault === "closed_destination") return json(400, { success: false, message: "No order was created: the courier cannot ship any of the orders to their destination", ordersClosedDestination: [{ message: "The courier cannot ship this order to its destination" }] })
    const o = body.orders?.[0] ?? {}
    const courier = String(body.courier)
    // v2.0.0 create-order body rules the mock enforces (a real 400 would otherwise surface only against live sandbox).
    const pk = (body.pickup ?? {}) as Record<string, unknown>
    const bad = (message: string) => json(400, { success: false, message })
    if (pk.type === "scheduledPickup") {
      if (!mockTimes.has(String(pk.time_id))) return bad("pickup.time_id is invalid")
      if (!["volumeMotor", "volumeMobil", "volumeTruck"].includes(String(pk.volume))) return bad("pickup.volume is required")
      if (courier === "pos") {
        const pin = mockAddresses.get(String(pk.address_id))?.pinpointData as { lat?: unknown; lng?: unknown } | undefined
        if (typeof pin?.lat !== "number" || typeof pin?.lng !== "number") return bad("Pickup address must have pinpointData for courier pos")
      }
    } else if (pk.type === "dropOff") {
      if (courier === "anteraja") return bad("anteraja does not support dropOff")
    } else return bad("pickup.type is required")
    if (!mockAddresses.has(String(pk.address_id))) return bad("Pickup address not found")
    if (o.dropShipper !== undefined) {
      if (mockFaults.dropshipperDisabled) return json(403, { success: false, message: "Dropshipper is not available for this account" })
      const saved = mockDropshippers.get(`${o.dropShipper?.name}|${o.dropShipper?.phone}`)
      if (!saved || saved.id !== o.dropShipper.id) return json(400, { success: false, message: "Invalid dropshipper data", errors: [{ order: 1, path: "orders[0].dropShipper", message: "name or phone does not match the saved dropshipper" }] })
    }
    if (o.eco !== undefined && (courier !== "JT" || o.cargo || o.isDangerousGoods || typeof o.eco !== "boolean")) return bad("orders[0].eco is only available for courier JT")
    if (o.isDangerousGoods !== undefined && typeof o.isDangerousGoods !== "boolean") return bad("orders[0].isDangerousGoods must be a boolean")
    if (o.isDangerousGoods === true && o.cargo) return bad("Dangerous goods cannot be combined with cargo service")
    if (o.isDangerousGoods === true && !["SiCepat", "iDexpress"].includes(courier)) return bad(`Dangerous goods service is not supported by courier ${courier}`)
    if (o.COD === undefined && typeof o.goodsValue !== "number") return bad("goodsValue must be a number")
    if (["anteraja", "pos", "spx"].includes(courier) && o.COD === undefined && (o.goodsValue < 1000 || o.goodsValue > 10_000_000)) return bad("goodsValue out of range")
    const maxCod = ["Sap", "anteraja", "pos"].includes(courier) ? 2_000_000 : 5_000_000
    if (o.COD !== undefined && (o.COD < (courier === "lion" ? 10_000 : 1000) || o.COD > maxCod)) return bad("COD amount exceeds the courier limit")
    if (!Number.isInteger(o.quantity) || o.quantity < 1) return bad("orders[0].quantity must be a positive number")
    for (const f of ["price", "estimatedPrice", "estimatedSpecialPrice", "discount", "discountPercent", "discountExtra", "discountExtraPercent"]) if (f in o) return bad(`Fields not allowed in public API request: ${f}`)
    if (courier === "pos" && o.COD !== undefined && mockFaults.posCod) {
      const status = mockFaults.posCod
      return json(403, { success: false, message: "Pos Indonesia COD is not available for this account", status, deliveredRate: status === "new_seller" ? 0 : status === "insufficient" ? 40 : 70, minimumDeliveredRate: 82 })
    }
    mockSeller.createCalls++
    // The debit the mock charges: 10.000 per kg (deterministic, independent of the quote mock's tariffs). A COD order is
    // not charged when it is created (docs "Unpaid orders"), so it never waits for balance.
    const cost = o.COD !== undefined ? 0 : 10_000 * Math.max(1, Math.ceil(Number(o.weight ?? 1)))
    const refused = fault === "courier_refused"
    const awbPending = fault === "awb_pending"
    const paid = !refused && fault !== "cod_no_resi" && mockSeller.balanceIdr >= cost
    if (paid) mockSeller.balanceIdr -= cost
    const batch_id = hex24()
    const order: MockOrder = {
      _id: hex24(),
      ORDER_ID: `MGT-${digits(8)}`,
      cnote_no: paid && !awbPending ? awbFor(courier) : null,
      batch: `B-${batch_id.slice(0, 6).toUpperCase()}`,
      batch_id,
      isPaid: paid,
      status: refused ? "error" : paid ? "PENDING PICKUP" : "active",
      statusCategory: refused ? "error" : paid ? "PENDING PICKUP" : "active",
      ...(refused ? { error: "Destination is not covered by this service, contact 081234567890" } : {}),
      destinationMark: String(o.destinationMark ?? ""),
      customerName: String(o.customerName ?? ""),
      DESTINATION_CODE: "BDO-CBL02",
      WEIGHT: String(o.weight),
      COD_FEE: o.COD === undefined ? "0" : String(Number(o.COD) * 0.0333),
      courier,
      cost,
      history: paid ? [mockScan(courier, "PENDING PICKUP", jakartaNow())] : [],
    }
    mockCreated.set(order.ORDER_ID, order)
    const resBody = { success: true, data: [order], batch_id, batch: order.batch, errors: [] }
    if (fault === "replayed_5xx") {
      idempotent.set(key, { status: 502, body: { success: false, code: "UPSTREAM_ERROR", message: "partial" } })
      return new Response(JSON.stringify({ success: false, code: "UPSTREAM_ERROR", message: "partial" }), { status: 502, headers: { "content-type": "application/json", "idempotent-replayed": "true" } })
    }
    idempotent.set(key, { status: 200, body: resBody })
    if (fault === "timeout_after_create") throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    // Created, then an answer that is neither 2xx nor 4xx and carries no order (a proxy page, a redirect).
    if (fault === "odd_status_after_create") return json(302, { success: false, message: "moved" })
    return json(200, resBody)
  }
  if (/^\/api\/public\/[^/]+\/invoices$/.test(p)) {
    mockSeller.invoiceCalls++
    if (mockFaults.invoices === "forbidden") return json(403, { success: false, message: "Not allowed" })
    if (mockFaults.invoices === "timeout") {
      delete mockFaults.invoices
      throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    }
    if (mockFaults.invoices === "error" || (mockFaults.invoices === "error_on_cursor" && url.searchParams.has("cursor"))) {
      delete mockFaults.invoices
      return json(503, { success: false, code: "UPSTREAM_ERROR", message: "unavailable" })
    }
    // Newest first; cursor = index of the next item; optional dateRange filters on createdAt (WIB day).
    const size = Math.min(100, Number(url.searchParams.get("size") ?? "50"))
    const start = Number(url.searchParams.get("cursor") ?? "0")
    const range = url.searchParams.get("dateRange")
    // Per seller: rows tagged with `_seller` belong only to that key (a shared dev server serves many gerai).
    const sellerKey = decodeURIComponent(p.split("/")[3] ?? "")
    let list = mockInvoices.filter((i) => i._seller === undefined || i._seller === sellerKey).map(({ _seller: _s, ...rest }) => rest).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    // The top-level balance is current, whatever the filters (live docs).
    const newestCleared = list.find((i) => i.status === "statusCleared")
    if (range) {
      // Mirrors live Mengantar UTC timestamp comparison (TASK-604): equal bare `YYYY-MM-DD` dates evaluate to
      // `[00:00:00Z, 00:00:00Z]` and return 0 rows, so tests catch any regression back to bare dates.
      const r = JSON.parse(range) as { startDate: string; endDate: string }
      const lo = Date.parse(r.startDate)
      const hi = Date.parse(r.endDate)
      list = list.filter((i) => {
        const t = Date.parse(String(i.createdAt))
        return Number.isFinite(t) && t >= lo && t <= hi
      })
    }
    // `updatedSince` (v2.1.0): changed at or after it (a row without `updatedAt` changed at `createdAt`), oldest first.
    const since = url.searchParams.get("updatedSince")
    const changedAt = (i: Record<string, unknown>) => Date.parse(String(i.updatedAt ?? i.createdAt))
    if (since !== null) {
      if (!Number.isFinite(Date.parse(since))) return json(400, { success: false, message: "updatedSince must be a date-time in ISO 8601 format, for example 2026-12-01T00:00:00.000Z" })
      list = list.filter((i) => changedAt(i) >= Date.parse(since)).sort((a, b) => changedAt(a) - changedAt(b))
    }
    lastInvoiceQuery.updatedSince = since
    const page = list.slice(start, start + size)
    // Live Mengantar answers an empty string on the last page of an `updatedSince` list.
    const next = start + size < list.length ? String(start + size) : since !== null ? "" : null
    const bal = mockFaults.currentBalance ?? (newestCleared?.balanceAmount as number | undefined) ?? mockFaults.topBalance ?? null
    return json(200, { success: true, data: page, balance: bal, nextCursor: next })
  }
  if (/^\/api\/public\/[^/]+\/order\/pay-unpaid$/.test(p)) {
    mockSeller.payUnpaidCalls++
    const payKey = new Headers(init?.headers).get("idempotencyKey")
    lastPayUnpaidKey.value = payKey
    if (mockFaults.payUnpaid === "in_progress") {
      delete mockFaults.payUnpaid
      return json(409, { success: false, code: "IDEMPOTENCY_REQUEST_IN_PROGRESS", message: "in progress" })
    }
    if (mockFaults.payUnpaid === "unresolved") {
      delete mockFaults.payUnpaid
      return json(409, { success: false, code: "IDEMPOTENCY_REQUEST_UNRESOLVED", message: "unresolved" })
    }
    // The answer is lost before Mengantar pays (nothing charged).
    if (mockFaults.payUnpaid === "timeout") {
      delete mockFaults.payUnpaid
      throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    }
    const replay = payKey ? mockPayReplies.get(payKey) : undefined
    if (replay) return new Response(JSON.stringify({ ...replay, idempotentReplayed: true }), { status: 200, headers: { "content-type": "application/json", "Idempotent-Replayed": "true" } })
    if (mockFaults.payUnpaid === "live_low_balance") {
      delete mockFaults.payUnpaid
      return json(400, { success: false, message: "balance is not enough" })
    }
    const failed = mockFaults.payUnpaid
    delete mockFaults.payUnpaid
    if (failed === "not_allowed") return json(403, { success: false, code: "NOT_ALLOWED", message: "Not allowed" })
    if (failed === "failed_before_pay") return json(400, { success: false, code: "PAY_UNPAID_FAILED", message: "Error on payUnpaid" })
    const hit = [...mockCreated.values()].filter((o) => o.batch_id === body.batch_id && !o.isPaid && !o.isDeleted && o.status !== "error")
    const need = hit.reduce((n, o) => n + o.cost, 0)
    if (mockSeller.balanceIdr < need) return json(402, { success: false, code: "INSUFFICIENT_BALANCE", message: "Saldo tidak cukup" })
    mockSeller.balanceIdr -= need
    for (const o of hit) {
      o.isPaid = true
      o.cnote_no = awbFor(o.courier)
      o.status = "PENDING PICKUP"
      o.statusCategory = "PENDING PICKUP"
      o.history.push(mockScan(o.courier, "PENDING PICKUP", jakartaNow()))
    }
    if (failed === "failed_after_pay") return json(400, { success: false, code: "PAY_UNPAID_FAILED", message: "Error on payUnpaid" })
    // JT-family couriers answer `data: <count>` with a top-level `cnote_no`; lion/anteraja/pos/spx nest both.
    const nested = ["lion", "anteraja", "pos", "spx"].includes(String(body.courier))
    const reply = nested ? { success: true, data: { count: hit.length, cnote_no: hit.map((o) => o.cnote_no) } } : { success: true, data: hit.length, cnote_no: hit.map((o) => o.cnote_no) }
    if (payKey) mockPayReplies.set(payKey, reply)
    return json(200, reply)
  }
  if (/^\/api\/public\/[^/]+\/order$/.test(p) && init?.method === "DELETE") {
    mockSeller.deleteCalls++
    const fault = mockFaults.deleteOrder
    delete mockFaults.deleteOrder
    if (fault === "refused") return json(400, { success: false, code: "CANNOT_CANCEL", message: "Order sudah dijemput" })
    if (fault === "not_allowed") return json(403, { success: false, message: "Not allowed" })
    if (body.orderIds === undefined && (body.ids ?? []).some((id: unknown) => !/^[0-9a-f]{24}$/.test(String(id)))) return json(400, { success: false, message: "ids array is invalid" })
    const wanted: string[] = body.orderIds ?? body.ids ?? []
    if (fault === "timeout_before_delete") throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    const deleted: string[] = []
    let matched = 0
    for (const id of fault === "skipped" || fault === "courier_not_ready" ? [] : wanted) {
      const o = mockCreated.get(id) ?? [...mockCreated.values()].find((x) => x._id === id || x.cnote_no === id)
      if (!o || o.isDeleted) continue
      matched++
      if (["PENDING PICKUP", "ACTIVE", "ERROR", "UNPAID"].includes(o.status.toUpperCase())) {
        if (o.isPaid) mockSeller.balanceIdr += o.cost
        o.status = "CANCELED"
        o.statusCategory = "CANCELED"
        o.isDeleted = true
        deleted.push(o._id)
      } else if (["CANCELED", "CANCELLED"].includes(o.status) && o.courierCanceledBeforePickup && !o.refunded) {
        // Docs v2.0.7: an order the courier canceled before pickup is deleted on Mengantar's side and refunded once.
        if (o.isPaid) mockSeller.balanceIdr += o.cost
        o.refunded = true
        o.isDeleted = true
        deleted.push(o._id)
      }
    }
    if (fault === "timeout_after_delete") throw Object.assign(new Error("timeout"), { name: "TimeoutError" })
    if (fault === "courier_not_ready") return json(200, { success: true, message: "0 orders are deleted from 1 selected orders", deletedCount: 0, deletedOrderIds: [], errorMessages: ["45612446392831: Gagal menghapus pesanan. Hubungi 081234567890."], ordersCount: 1, totalBalanceRefund: 0 })
    if (matched === 0 && fault !== "skipped") return json(200, { success: false, message: "Orders already deleted" })
    return json(200, { success: true, message: `${deleted.length} orders are deleted from ${wanted.length} selected orders`, deletedCount: deleted.length, deletedOrderIds: deleted })
  }
  const publicEstimate = p === "/api/order/allEstimatePublic"
  if (publicEstimate || /^\/api\/public\/[^/]+\/order\/estimate$/.test(p)) {
    // Deterministic offline tariffs: price grows with weight; codFee = 3.33 % of COD_AMOUNT cut to whole
    // rupiah, as recorded from Mengantar (TASK-604; the order carries the uncut float);
    // `mockCodFeeUnstable` makes every call return a different fee.
    if (!publicEstimate && mockFaults.estimateGate) {
      const gate = mockFaults.estimateGate
      delete mockFaults.estimateGate
      await gate
    }
    if (mockFaults.estimate) return json(500, { success: false, message: "estimate unavailable" })
    const answer = mockFaults.estimateAnswer?.(url.searchParams)
    if (answer) return json(answer.status, answer.body)
    const weight = Math.max(1, Math.ceil(Number(url.searchParams.get("weight") ?? "1")))
    const cod = url.searchParams.get("COD_AMOUNT")
    const codAmount = cod === null ? null : Number(cod)
    const only = url.searchParams.get("courier") ?? "all"
    // v2.0.0 keys: `SAP` (not the booking courier `Sap`), `SAPLite`, `SapCargo`, and `JTEco` next to `JT` (courier=all).
    const dg = url.searchParams.get("isDangerousGoods") === "true"
    const keys = ["JNE", "JNECargo", "SiCepat", "SiCepatCargo", "SAP", "SAPLite", "SapCargo", "iDexpress", "iDexpressCargo", "JT", "JTEco", "lion", "anteraja", "pos", "spx"]
    const base: Record<string, number> = { JNE: 12000, SiCepat: 13000, SAP: 11000, SAPLite: 9000, iDexpress: 11500, JT: 12500, JTEco: 10500, lion: 11200, anteraja: 12800, pos: 14000, spx: 11800 }
    const forCourier: Record<string, string[]> = { Sap: ["SAP", "SapCargo"], JT: ["JT"] }
    const data: Record<string, unknown> = {}
    for (const k of keys) {
      if (only !== "all" && !(forCourier[only] ?? [only, `${only}Cargo`]).includes(k)) continue
      if (k === "JTEco" && (dg || mockUnsupported.has("JTEco"))) continue
      const bps = (publicEstimate ? mockPublicBps.get(k) : undefined) ?? mockDiscountBps.get(k) ?? 2000
      const fee = codAmount === null ? 0 : mockCodFeeUnstable.on ? ++mockCodFeeUnstable.n * 37 : Math.floor(codAmount * 0.0333)
      if (k.endsWith("Cargo")) {
        const cargoPrice = 60000 + Math.max(0, weight - 5) * 6000
        const cargoDiscount = Math.floor((cargoPrice * bps) / 10000)
        const cargoDiscountExtra = Math.floor((cargoPrice * (mockDiscountExtraBps.get(k) ?? 0)) / 10000)
        data[k] = { unsupported: false, unsupported_cod: true, price: 0, discountPercent: 0, discount: 0, codFee: 0, cargoPrice, cargoDiscount, cargoDiscountExtra, cargoEstimatedPrice: cargoPrice, cargoEstimatedSpecialPrice: cargoPrice - cargoDiscount - cargoDiscountExtra, minimumWeightCargo: mockCargoMinKg.get(k) ?? 5, estimate_delivery: "3 - 5 hari" }
        continue
      }
      // Lion Minipack (v2.2.0): a keyed `lion` estimate of at most 0.3 kg is priced at the Minipack rate with its own
      // discount (10 %), unless `mockUnsupported` holds `lionMinipack` (route or account without Minipack).
      const minipack = k === "lion" && !publicEstimate && Number(url.searchParams.get("weight") ?? "1") <= 0.3 && !mockUnsupported.has("lionMinipack")
      const price = minipack ? 8000 : base[k]! * weight
      const flat = url.searchParams.get("destination_id") === NORMAL_RATE_AREA_ID ? undefined : mockFlat.get(k)
      const discount = flat !== undefined ? flat * weight : Math.floor((price * (minipack ? 1000 : bps)) / 10000)
      const extraBps = flat !== undefined ? 0 : (mockDiscountExtraBps.get(k) ?? 0)
      const discountExtra = Math.floor((price * extraBps) / 10000)
      const heavy = ["anteraja", "pos", "spx"].includes(k) && weight > 50
      data[k] = {
        unsupported: mockUnsupported.has(k) || heavy,
        unsupported_cod: false,
        // Documented for SiCepat and SPX only; the other couriers leave it out (unknown).
        ...(k === "SiCepat" || k === "spx" || mockUnsupported.has(`${k}Pickup`) ? { unsupportedPickup: mockUnsupported.has(`${k}Pickup`) } : {}),
        // SPX does not pick up in Baleharjo, Sragen: a browser test moves its gerai there.
        ...(k === "spx" ? { unsupportedOriginSpx: url.searchParams.get("origin_id") === "5fc641c1f8f44b34aa4cbe15" } : {}),
        price,
        discountPercent: flat !== undefined ? 0 : minipack ? 10 : bps / 100,
        ...(flat !== undefined ? { isFlat: true } : {}),
        discount,
        ...(minipack ? { isMinipack: true, price1kg: base.lion!, minipackDiscount: base.lion! - price } : {}),
        codFee: fee,
        estimatedPrice: price + fee,
        discountExtra,
        discountExtraPercent: extraBps / 100,
        estimatedSpecialPrice: price - discount - discountExtra + fee,
        // The documented strings: English for most couriers, `-` for J&T (then `estimatedDate` applies).
        estimate_delivery: k === "SiCepat" ? "1 - 2 Days" : k === "JT" ? "-" : "2 - 3 days",
        estimatedDate: "2-4 hari",
        ...(dg ? { isDangerousGoodsSupported: k === "SiCepat" || k === "iDexpress" } : {}),
        ...(k === "spx" && mockSpxSchedule.value !== "absent" ? { pickupSchedule: mockSpxSchedule.value ?? spxSchedule() } : {}),
      }
    }
    return json(200, { success: true, data })
  }
  if (p.endsWith("/address/search")) {
    if (mockFaults.areaSearchGate) {
      const gate = mockFaults.areaSearchGate
      delete mockFaults.areaSearchGate
      await gate
    }
    const tokens = (url.searchParams.get("keyword") ?? "").toLowerCase().trim().split(/\s+/).filter(Boolean)
    const areas = [
      { _id: "5fc62f5df8f44b34aa4c0d8c", PROVINCE_NAME: "Jawa Barat", CITY_NAME: "Kota Bandung", DISTRICT_NAME: "Coblong", SUBDISTRICT_NAME: "Dago", ZIP_CODE: "40135" },
      { _id: "5fc64714f8f44b34aa4cdd60", PROVINCE_NAME: "DKI Jakarta", CITY_NAME: "Jakarta Selatan", DISTRICT_NAME: "Tebet", SUBDISTRICT_NAME: "Tebet Barat", ZIP_CODE: "12810" },
      { _id: "5fc63038f8f44b34aa4c1cc4", PROVINCE_NAME: "Jawa Timur", CITY_NAME: "Kota Surabaya", DISTRICT_NAME: "Gubeng", SUBDISTRICT_NAME: "Airlangga", ZIP_CODE: "60286" },
      { _id: "5fc6474ff8f44b34aa4cdea5", PROVINCE_NAME: "JAWA TIMUR", CITY_NAME: "SIDOARJO", DISTRICT_NAME: "SUKODONO", SUBDISTRICT_NAME: "PANJUNAN", ZIP_CODE: "61216" },
      { _id: "5fc6474df8f44b34aa4cde9b", PROVINCE_NAME: "JAWA TIMUR", CITY_NAME: "SIDOARJO", DISTRICT_NAME: "SUKODONO", SUBDISTRICT_NAME: "BANGSRI", ZIP_CODE: "61258" },
      { _id: "5fc641c1f8f44b34aa4cbe15", PROVINCE_NAME: "JAWA TENGAH", CITY_NAME: "SRAGEN", DISTRICT_NAME: "SUKODONO", SUBDISTRICT_NAME: "BALEHARJO", ZIP_CODE: "57263" },
    ].filter((a) => {
      const joined = tokens.join(" ")
      if (joined.length < 3) return false
      const hay = Object.values(a).map((v) => String(v).toLowerCase()).join(" ")
      return tokens.every((t) => hay.includes(t))
    })
    return json(200, { success: true, data: areas })
  }
  return json(404, { success: false, message: "mock: route not implemented" })
}

/** Replaces the SPX `pickupSchedule` of the estimate: another schedule, `{}` for none open, or `"absent"`. */
export const mockSpxSchedule: { value: Record<string, Array<{ start: string; end: string }>> | "absent" | null } = { value: null }
/** SPX open pickup windows for today and the next two days (WIB dates), 08:00–22:00. */
function spxSchedule() {
  const out: Record<string, Array<{ timeRangeId: number; start: string; end: string; timeEpoch: number }>> = {}
  for (let d = 0; d < 3; d++) out[new Date(Date.now() + 7 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10)] = [{ timeRangeId: 1, start: "08:00", end: "22:00", timeEpoch: 0 }]
  return out
}

export function resetMock() {
  sellers.clear()
  mockOrders.clear()
  mockDiscountBps.clear()
  mockRejectedKeys.clear()
  mockForeignKeys.clear()
  mockSellerVerification.clear()
  mockPublicBps.clear()
  mockFlat.clear()
  mockUnsupported.clear()
  mockCreated.clear()
  mockLog.length = 0
  mockDiscountExtraBps.clear()
  mockAddresses.clear()
  mockCargoMinKg.clear()
  mockTimes.clear()
  mockDropshippers.clear()
  mockCreating.clear()
  idempotent.clear()
  Object.assign(mockSeller, { balanceIdr: 1_000_000, createCalls: 0, payUnpaidCalls: 0, deleteCalls: 0, invoiceCalls: 0, keyReadCalls: 0, listCalls: 0 })
  mockInvoices.length = 0
  mockPayReplies.clear()
  lastPayUnpaidKey.value = null
  lastInvoiceQuery.updatedSince = null
  mockSpxSchedule.value = null
  mockCodFeeUnstable.on = false
  mockCodFeeUnstable.n = 0
  mockTickets.clear()
  mockTicketAttachments.clear()
  Object.assign(mockTicketCalls, { list: 0, detail: 0, create: 0, reply: 0, upload: 0 })
  lastTicketListQuery.length = 0
  ticketClock.last = 0
  for (const k of Object.keys(mockFaults)) delete mockFaults[k as keyof typeof mockFaults]
}

// ---- Tickets (Public API 2.3.0, TASK-745) -----------------------------------------------------------------------
// Per account (the seller key): a key never sees another account's tickets (answered as not found, like Mengantar).

export type MockTicket = {
  owner: string
  ticketId: string
  type: "order" | "rts" | "damaged"
  courier: string
  trackingId: string
  orderId: string
  category: string | null
  priority: string
  status: "Open" | "Replied" | "Pending" | "Closed"
  claimResult: string | null
  claimAmount: number | null
  packageReceived: string | null
  isPrioritized: boolean
  priorityProgress: string | null
  isForceClosed: boolean
  lastReplyFrom: string | null
  lastReplyAt: string | null
  createdAt: string
  updatedAt: string
  isPastDeadline: boolean
  messages: Array<{ from: string; senderName: string; message: string; attachments: string[]; createdAt: string }>
}
/** Every mock ticket by ticket number. Tests read and seed it (`mockSeedTicket`). */
export const mockTickets = new Map<string, MockTicket>()
/** Attachment URLs uploaded per account (only those are accepted in `attachments`). */
const mockTicketAttachments = new Map<string, Set<string>>()
export const mockTicketCalls = { list: 0, detail: 0, create: 0, reply: 0, upload: 0 }
/** Query strings of every `GET /ticket` (list) call, oldest first. */
export const lastTicketListQuery: Array<Record<string, string>> = []
/** Strictly increasing ISO time, so two changes in the same millisecond still order. */
const ticketClock = { last: 0 }
const tick = () => new Date((ticketClock.last = Math.max(Date.now(), ticketClock.last + 1))).toISOString()
const TICKET_COURIERS = ["JNE", "SiCepat", "Sap", "iDexpress", "JT", "lion", "anteraja", "pos", "spx"]
const TICKET_CATEGORIES = ["StuckProgress", "RequestRedelivery", "RequestUpdateStatus", "RequestTakeself", "CancelShipment", "RequestHold"]
const refuse = (status: number, code: string, message: string, data?: unknown) => json(status, { success: false, code, message, ...(data ? { data } : {}) })
// Mengantar's list items carry no `isPastDeadline` (detail and create only).
const header = ({ owner: _o, messages: _m, isPastDeadline: _p, ...t }: MockTicket) => t
const detailOf = ({ owner: _o, ...t }: MockTicket) => ({
  ...t,
  forceClosedReason: t.isForceClosed ? "claim approved" : null,
  ...(t.type === "rts" ? { returnClaimDeadline: "2026-12-22" } : t.type === "damaged" ? { lostClaimDeadline: "2026-12-21", damagedClaimDeadline: "2026-12-12" } : {}),
})

/** Test/dev helper: a ticket of this account (e.g. older, or of an order GeraiExpress did not create). */
export function mockSeedTicket(owner: string, t: Partial<MockTicket> & { trackingId: string }): MockTicket {
  const at = t.updatedAt ?? tick()
  const row: MockTicket = {
    owner,
    ticketId: t.ticketId ?? `TK${digits(9)}`,
    type: "order",
    courier: "JT",
    orderId: `MGR${digits(8)}`,
    category: t.type && t.type !== "order" ? null : "StuckProgress",
    priority: "Medium",
    status: "Open",
    claimResult: t.type && t.type !== "order" ? "Pending" : null,
    claimAmount: t.type && t.type !== "order" ? 150_000 : null,
    packageReceived: t.type && t.type !== "order" ? "received" : null,
    isPrioritized: false,
    priorityProgress: null,
    isForceClosed: false,
    lastReplyFrom: "SELLER",
    lastReplyAt: at,
    createdAt: at,
    isPastDeadline: false,
    messages: [],
    ...t,
    updatedAt: at,
  }
  mockTickets.set(row.ticketId, row)
  return row
}

/** Test/dev helper: Mengantar CS or the courier answers, so the ticket becomes `Replied` (Perlu Dibalas). */
export function mockTicketAnswer(ticketId: string, from: "MENGANTAR" | "EXPEDITION" = "MENGANTAR", message = "Sudah kami teruskan ke kurir, mohon ditunggu."): MockTicket | null {
  const t = mockTickets.get(ticketId)
  if (!t) return null
  const at = tick()
  t.messages.push({ from, senderName: from === "MENGANTAR" ? "Mengantar" : "Expedition", message, attachments: [], createdAt: at })
  Object.assign(t, { status: "Replied", lastReplyFrom: from, lastReplyAt: at, updatedAt: at })
  return t
}

function findTicket(owner: string, courier: string, trackingId: string, type: string): MockTicket | undefined {
  return [...mockTickets.values()].find((t) => t.owner === owner && t.trackingId === trackingId && t.type === type && (courier === "all" || t.courier === courier))
}

async function ticketRoute(owner: string, path: string, url: URL, init: RequestInit | undefined, body: Record<string, unknown>): Promise<Response> {
  const method = init?.method ?? "GET"
  const timeout = () => Object.assign(new Error("timeout"), { name: "TimeoutError" })
  if (path === "/ticket/attachment" && method === "POST") {
    mockTicketCalls.upload++
    const form = init?.body instanceof FormData ? init.body : null
    const files = form ? form.getAll("file") : []
    if (files.length !== 1 || typeof files[0] === "string") return refuse(400, "INVALID_PARAMETER", 'Send exactly one file in the "file" field.')
    const file = files[0] as File
    const ext = (/\.([a-z0-9]+)$/i.exec(file.name)?.[1] ?? "").toLowerCase()
    const kind = ["jpg", "jpeg", "png"].includes(ext) ? "image" : ["mp4", "mov"].includes(ext) ? "video" : null
    if (!kind) return refuse(415, "UNSUPPORTED_FILE_TYPE", "Unsupported file type. Send a JPG, JPEG or PNG photo, or an MP4 or MOV video.")
    if (file.size > (kind === "image" ? 2_097_152 : 10_485_760)) return refuse(413, "FILE_TOO_LARGE", "The file is too large. Photos may be up to 2 MB and videos up to 10 MB.")
    const out = `https://storage.googleapis.com/mengantar-mock/ticket_file_public/${crypto.randomUUID()}.${ext}`
    if (!mockTicketAttachments.has(owner)) mockTicketAttachments.set(owner, new Set())
    mockTicketAttachments.get(owner)!.add(out)
    return json(200, { success: true, data: { url: out, fileName: file.name, fileType: kind, size: file.size } })
  }
  const attachmentsOk = (a: unknown) => a === undefined || (Array.isArray(a) && a.every((u) => typeof u === "string" && mockTicketAttachments.get(owner)?.has(u)))
  if (path === "/ticket" && method === "GET") {
    mockTicketCalls.list++
    lastTicketListQuery.push(Object.fromEntries(url.searchParams))
    if (mockFaults.ticketList === "error") return json(500, { success: false, message: "Internal Server Error" })
    const q = url.searchParams
    const size = Math.min(100, Number(q.get("size") ?? 50))
    const from = q.get("updatedFrom") ? Date.parse(q.get("updatedFrom")!) : null
    // Mengantar refuses a range longer than 6 months (get-tickets.md).
    if (from !== null && Date.now() - from > 183 * 86_400_000) return refuse(400, "INVALID_PARAMETER", "updatedFrom to updatedTo must not be longer than 6 months.")
    const types = q.get("type")?.split(",") ?? null
    const rows = [...mockTickets.values()]
      .filter((t) => t.owner === owner && (from === null || Date.parse(t.updatedAt) >= from) && (!types || types.includes(t.type)) && (!q.get("trackingId") || t.trackingId === q.get("trackingId")) && (!q.get("ticketId") || t.ticketId === q.get("ticketId")))
      .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt) || a.ticketId.localeCompare(b.ticketId))
    const offset = q.get("cursor") ? Number(atob(q.get("cursor")!)) : 0
    const page = rows.slice(offset, offset + size)
    const next = offset + size < rows.length ? btoa(String(offset + size)) : ""
    return json(200, { success: true, data: page.map(header), total: rows.length, nextCursor: next })
  }
  if (path === "/ticket/detail" && method === "GET") {
    mockTicketCalls.detail++
    const q = url.searchParams
    const t = q.get("ticketId") ? mockTickets.get(q.get("ticketId")!) : findTicket(owner, q.get("courier") ?? "", q.get("trackingId") ?? "", q.get("type") ?? "")
    if (!t || t.owner !== owner) return refuse(404, "TICKET_NOT_FOUND", "Ticket not found.")
    return json(200, { success: true, data: detailOf(t) })
  }
  if (path === "/ticket" && method === "POST") {
    mockTicketCalls.create++
    const fault = mockFaults.ticketCreate
    if (fault !== "in_progress_once") delete mockFaults.ticketCreate
    if (fault === "in_progress_once") {
      delete mockFaults.ticketCreate
      return refuse(409, "REQUEST_IN_PROGRESS", "Another request for this tracking number and ticket type is still being processed. Retry in a few seconds.")
    }
    if (fault === "timeout_before_create") throw timeout()
    const courier = String(body.courier ?? "")
    const type = String(body.type ?? "") as MockTicket["type"]
    const message = String(body.message ?? "").trim()
    if (courier !== "all" && !TICKET_COURIERS.includes(courier)) return refuse(400, "INVALID_PARAMETER", "courier must be one of JNE, SiCepat, Sap, iDexpress, JT, lion, anteraja, pos, spx, all.")
    if (!["order", "rts", "damaged"].includes(type)) return refuse(400, "INVALID_PARAMETER", "type must be one of order, rts, damaged.")
    if (type === "order" && !TICKET_CATEGORIES.includes(String(body.category))) return refuse(400, "INVALID_PARAMETER", "category must be one of StuckProgress, RequestRedelivery, RequestUpdateStatus, RequestTakeself, CancelShipment, RequestHold.")
    if (type !== "order" && !["received", "not_received"].includes(String(body.packageReceived))) return refuse(400, "INVALID_PARAMETER", "packageReceived must be received or not_received.")
    if (message.length < 30 || message.length > 2000) return refuse(400, "INVALID_PARAMETER", "message must be 30 to 2000 characters, not counting spaces at the start and end.")
    if (Array.isArray(body.attachments) && body.attachments.length > 9) return refuse(400, "TOO_MANY_ATTACHMENTS", "Too many attachments: send at most 9.")
    if (!attachmentsOk(body.attachments)) return refuse(400, "INVALID_ATTACHMENT", "One or more attachments are not valid.")
    const trackingId = String(body.trackingId ?? "")
    if (!trackingId || trackingId.startsWith("NOTFOUND")) return refuse(404, "ORDER_NOT_FOUND", "Order not found.")
    const order = [...mockCreated.values()].find((o) => o.cnote_no === trackingId)
    const orderCourier = courier === "all" ? (order?.courier ?? "JT") : courier
    const existing = findTicket(owner, orderCourier, trackingId, type)
    if (existing) return refuse(409, "TICKET_ALREADY_EXISTS", `A ticket (type ${type}) already exists for this tracking number. Use Reply ticket to continue it.`, { existingTicket: { ticketId: existing.ticketId, status: existing.status } })
    if (type === "rts" && orderCourier === "spx") return refuse(422, "NOT_AVAILABLE_FOR_COURIER", "Return claims (type rts) are not available for SPX Express.")
    if (type === "rts" && order && order.statusCategory !== "RTS") return refuse(422, "STATUS_NOT_ELIGIBLE", "A return claim (type rts) needs the order status RTS.")
    if (type === "rts" && body.packageReceived !== "received") return refuse(422, "PACKAGE_DECLARED_NOT_RECEIVED", "A return claim (type rts) needs packageReceived received.")
    const at = tick()
    const claim = type !== "order"
    const t = mockSeedTicket(owner, {
      ticketId: `${digits(10)}${String.fromCharCode(65 + (mockTickets.size % 26))}${digits(2)}`,
      type,
      courier: orderCourier,
      trackingId,
      orderId: order?.ORDER_ID ?? `MGR${digits(8)}`,
      category: claim ? null : String(body.category),
      priority: claim ? "Medium" : String(body.priority ?? "Medium"),
      claimResult: claim ? "Pending" : null,
      claimAmount: claim ? (type === "rts" ? 9_500 : 150_000) : null,
      packageReceived: claim ? String(body.packageReceived) : null,
      isPastDeadline: claim && !!mockFaults.ticketPastDeadline,
      lastReplyAt: at,
      createdAt: at,
      updatedAt: at,
      messages: [{ from: "SELLER", senderName: "Toko Mock", message, attachments: (body.attachments as string[] | undefined) ?? [], createdAt: at }],
    })
    if (fault === "timeout_after_create") throw timeout()
    return json(201, { success: true, data: detailOf(t), ...(t.isPastDeadline ? { warning: "The claim was submitted after the courier's claim deadline and may be rejected by the courier." } : {}) })
  }
  if (path === "/ticket/reply" && method === "POST") {
    mockTicketCalls.reply++
    const fault = mockFaults.ticketReply
    delete mockFaults.ticketReply
    if (fault === "timeout_before_reply") throw timeout()
    const message = String(body.message ?? "").trim()
    if (message.length < 5 || message.length > 2000) return refuse(400, "INVALID_PARAMETER", "message must be 5 to 2000 characters, not counting leading and trailing spaces.")
    if (Array.isArray(body.attachments) && body.attachments.length > 9) return refuse(400, "TOO_MANY_ATTACHMENTS", "Too many attachments: send at most 9.")
    if (!attachmentsOk(body.attachments)) return refuse(400, "INVALID_ATTACHMENT", "One or more attachments are not valid.")
    const t = findTicket(owner, String(body.courier ?? ""), String(body.trackingId ?? ""), String(body.type ?? ""))
    if (!t) return refuse(404, "TICKET_NOT_FOUND", "Ticket not found.")
    if (t.isForceClosed) return refuse(409, "TICKET_LOCKED", "The ticket is locked and cannot be replied to.")
    const at = tick()
    const saved = { from: "SELLER", senderName: "Toko Mock", message, attachments: [...new Set((body.attachments as string[] | undefined) ?? [])], createdAt: at }
    t.messages.push(saved)
    // A reply on a ticket whose order is DELIVERED closes it right away, claims included (reply-ticket.md).
    const order = mockOrders.get(t.trackingId) ?? [...mockCreated.values()].find((o) => o.cnote_no === t.trackingId)
    Object.assign(t, { status: order?.status === "DELIVERED" ? "Closed" : "Open", lastReplyFrom: "SELLER", lastReplyAt: at, updatedAt: at, claimResult: t.claimResult === "Disapproved" ? "Appeal" : t.claimResult })
    if (fault === "timeout_after_reply") throw timeout()
    return json(200, { success: true, data: { message: saved, ticketId: t.ticketId, status: t.status, ...(t.claimResult ? { claimResult: t.claimResult } : {}) } })
  }
  return json(404, { success: false, message: "mock: route not implemented" })
}
