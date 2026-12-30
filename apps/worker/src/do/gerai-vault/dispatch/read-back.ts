// Reading an issue back from Mengantar: the order it created, or the same request sent once more under its own key.
import type { publicClient } from "../../../mengantar/factory"
import { MengantarError, type OrderItem } from "@gx/mengantar-sdk"
import { wibDay } from "@gx/domain/period"
import { releaseApiSpend } from "../api-spend"
import { outcomeOf, recordOutcome, type OrderOutcome } from "./index"
import { acceptBatchPay, lastRunHalfPaid, payRead, unresolvedBatchPay, waitingForResi } from "./cause"
import { releasePreset } from "../masking"
import type { MaskPreset } from "@gx/domain/masking"
import { readShipment, setDispatchStatus, setTimer, settleMovedCancel } from "../status"
import type { VaultHost } from "../core/host"

const HOUR = 3600_000

/** The same-key resend stops here, an hour before Mengantar forgets the key (24 h). */
export const RESEND_UNTIL_MS = 23 * HOUR

/**
 * How long the alarm waits before it reads an unknown issue again, by the age of its create: every minute in the
 * first hour (the answer is usually only late), hourly after. `null` = the alarm reads it no more: without an order
 * number and past the resend nothing more can be asked, and only a search by receiver name is left, which the
 * operator can still start (`Periksa Status ke Mengantar`).
 */
export const unknownIssueWait = (ageMs: number, hasOrderNumber: boolean): number | null => (ageMs < HOUR ? 60_000 : hasOrderNumber || ageMs < RESEND_UNTIL_MS ? HOUR : null)

/**
 * Which create attempt an unknown INV is read back from: `state = 'unknown'`, the newest by insertion (`rowid`).
 * Never by `created_at`: two Workers' clocks can order an older, settled attempt after the open one, and its deleted
 * order would then free the INV while the order of the open attempt lives. An INV that keeps an order number has no
 * unknown attempt when it came here from a hold; its newest attempt that was not refused then gives the dates only
 * (such an INV is never sent again).
 */
const attemptOf = (state: string, slug = "?") => `FROM dispatch_journal j WHERE j.slug = ${slug} AND j.op = 'create_order' AND j.state ${state} ORDER BY j.rowid DESC LIMIT 1`
type Attempt = { idempotency_key: string; created_at: number; request_json: string | null }
export function unknownCreate(sql: SqlStorage, slug: string, hasOrderNumber: boolean): Attempt | undefined {
  const cols = "SELECT j.idempotency_key, j.created_at, j.request_json"
  return sql.exec<Attempt>(`${cols} ${attemptOf("= 'unknown'")}`, slug).toArray()[0] ?? (hasOrderNumber ? sql.exec<Attempt>(`${cols} ${attemptOf("!= 'failed'")}`, slug).toArray()[0] : undefined)
}

/**
 * The unknown issues as the alarm sees them: when each is read next (`null` = by the operator only). First-hour ones
 * come first, then by due time, so the cap of one tick never holds a fresh issue back behind older hourly ones.
 */
export function unknownIssues(sql: SqlStorage, now: number): Array<{ slug: string; dueAt: number | null }> {
  return sql
    .exec<{ slug: string; code: string | null; polled: number | null; tried: number | null }>(
      `SELECT s.slug, s.mengantar_order_code AS code, s.last_polled_at AS polled,
              COALESCE((SELECT j.created_at ${attemptOf("= 'unknown'", "s.slug")}),
                       CASE WHEN s.mengantar_order_code IS NOT NULL THEN (SELECT j.created_at ${attemptOf("!= 'failed'", "s.slug")}) END) AS tried
       FROM shipments s WHERE s.dispatch_state = 'reconciliation_needed' ORDER BY COALESCE(s.last_polled_at, 0), s.updated_at`,
    )
    .toArray()
    .map((r) => {
      // Without an attempt to read back (`unknownCreate`) there is nothing to send again: it counts as past the resend.
      const wait = unknownIssueWait(r.tried === null ? RESEND_UNTIL_MS : now - r.tried, !!r.code)
      return { slug: r.slug, wait, dueAt: wait === null ? null : (r.polled ?? 0) + wait }
    })
    // Stable: rows the alarm reads no more keep their place at the end, in the order read from the table.
    .sort((a, b) => (a.wait ?? Number.MAX_SAFE_INTEGER) - (b.wait ?? Number.MAX_SAFE_INTEGER) || (a.dueAt ?? Number.MAX_SAFE_INTEGER) - (b.dueAt ?? Number.MAX_SAFE_INTEGER))
    .map(({ slug, dueAt }) => ({ slug, dueAt }))
}

/** COD orders are not charged at creation, so their read-back never means "waiting for balance". */
export const codOf = (sql: SqlStorage, slug: string) => (sql.exec<{ m: string | null }>("SELECT cod_fee_mode AS m FROM shipments WHERE slug = ?", slug).toArray()[0]?.m ?? "none") !== "none"

export type Found = { item: OrderItem; batchId: string | null; batchCode: string | null }

/**
 * The order an issue created, read back by what `GET /order` searches: the receiver name of the request (the INV
 * travels as `destinationMark`, which the search does not cover), on the WIB days around the attempt, matched by INV.
 * `null` = the whole list was read and the order is not in it; a list not read to its end throws.
 */
export async function findIssued(client: ReturnType<typeof publicClient>, slug: string, journal: { created_at: number; request_json: string | null } | undefined, recipientJson: string | null, now: number): Promise<OrderItem | null> {
  const fromRequest = journal?.request_json ? (JSON.parse(journal.request_json) as { orders?: Array<{ customerName?: unknown }> }).orders?.[0]?.customerName : undefined
  const fromRow = recipientJson ? (JSON.parse(recipientJson) as { name?: unknown }).name : undefined
  const name = typeof fromRequest === "string" ? fromRequest : typeof fromRow === "string" ? fromRow : ""
  // Mengantar counts `dateRange` in whole WIB days. The order of an attempt is created within its key's 24 hours, so
  // the search ends 48 h after the attempt however old the INV is; it starts a day early, for a create around WIB
  // midnight whose day at Mengantar is the earlier one.
  const from = journal?.created_at ?? now - 2 * 86_400_000
  const dateRange = { startDate: wibDay(from - 24 * HOUR), endDate: wibDay(Math.min(now, from + 48 * HOUR)) }
  let cursor: string | null = null
  // lazy: five pages of 100 orders to one receiver since the attempt. With more left the search has no answer (it
  // throws, like a read that failed): "not found" is said only by a list read to its end. Upgrade: a longer walk.
  for (let page = 0; page < 5; page++) {
    const list = await client.listOrders({ keyword: name.trim() || undefined, dateRange, size: 100, cursor })
    // An order listed as deleted is not the order of this INV any more (the list normally drops it).
    const hit = list.items.find((o) => o.isDeleted !== true && (o.destinationMark ?? "").toUpperCase() === slug.toUpperCase())
    if (hit) return hit
    if (!list.nextCursor) return null
    cursor = list.nextCursor
  }
  throw new Error("order search not read to its end")
}

/**
 * An error answer in Mengantar's own JSON envelope: a plain object with `success: false`. An empty body, a page or
 * the JSON of a gateway or WAF is not one, whatever its status, and says nothing about the order.
 */
export function ownEnvelope(err: unknown): err is MengantarError {
  if (!(err instanceof MengantarError) || err.kind !== "http") return false
  const body: unknown = err.body
  return typeof body === "object" && body !== null && !Array.isArray(body) && (body as { success?: unknown }).success === false
}

/** An answer whose `data` is anything but absent or an empty list: it may name an order, whatever else it says. */
export function carriesData(body: unknown): boolean {
  const data = (body as { data?: unknown } | null)?.data
  return data !== undefined && data !== null && !(Array.isArray(data) && data.length === 0)
}

/** The code of an answer body, read as the transport reads it: `code`, else `errorCode`; an empty one is none. */
export function answerCode(body: unknown): string | null {
  const b = body as { code?: unknown; errorCode?: unknown } | null
  return typeof b?.code === "string" && b.code ? b.code : typeof b?.errorCode === "string" && b.errorCode ? b.errorCode : null
}

/** An error about the idempotency key itself: an earlier request under this key exists and may have created the order. */
export const aboutIdempotency = (code: string | null | undefined) => (code ?? "").startsWith("IDEMPOTENCY_")

/**
 * Mengantar's own refusal of a create sent again: a 400 or 422 it answered itself, in its JSON error envelope, not
 * about the idempotency key and without `data`. Every other answer and status says nothing about the order.
 */
function refusedByMengantar(err: unknown): boolean {
  if (!ownEnvelope(err) || err.ambiguous) return false
  if (err.status !== 400 && err.status !== 422) return false
  return !aboutIdempotency(err.code) && !carriesData(err.body)
}

/**
 * The journaled create request sent again under its own key and body (Mengantar docs: a timeout is retried with the
 * same key and the exact same body). Four answers:
 * - an order that exists now (a first create, or the order a replay names, read by its number): recorded;
 * - `deleted`: the read by the order number lists that order with `isDeleted: true`. A replay is a copy of the first
 *   answer (docs "Create order", idempotency key), so an order deleted since still replays its old AWB;
 * - `refused`: Mengantar itself refused this very request (`refusedByMengantar`). No proof that no order exists:
 *   the docs do not say that the key is looked up before the body is validated. The caller frees nothing on it and
 *   only searches once more for the order;
 * - `pending`: everything else. A 2xx without an order (whatever it says), an answer that is not Mengantar's JSON, an
 *   order the read does not list (yet), a read without an answer, a first request Mengantar cannot vouch for
 *   (`IDEMPOTENCY_REQUEST_UNRESOLVED`, a replayed 5xx: it may have created the order), or any other error. Nothing
 *   here proves the order absent, so the INV stays unknown and is read again.
 */
export async function resendCreate(client: ReturnType<typeof publicClient>, idem: string, requestJson: string): Promise<Found | "deleted" | "refused" | "pending"> {
  let res: Awaited<ReturnType<typeof client.createOrder>>
  try {
    res = await client.createOrder(JSON.parse(requestJson) as Parameters<typeof client.createOrder>[0], idem)
  } catch (err) {
    return refusedByMengantar(err) ? "refused" : "pending"
  }
  const item = res.data[0]
  // No order in a 2xx is never taken as "no order exists": the list may be missing from the answer (the SDK reads a
  // missing `data` as empty), and an empty one is not an error Mengantar documents.
  // An order without a number cannot be read back: never freed on it.
  if (!item?.ORDER_ID) return "pending"
  if (res.success && !res.idempotentReplayed) return { item, batchId: res.batch_id ?? null, batchCode: res.batch ?? null }
  let now: OrderItem | null
  try {
    now = await client.readOrder({ orderId: item.ORDER_ID })
  } catch {
    return "pending"
  }
  if (!now) return "pending"
  if (now.isDeleted === true) return "deleted"
  return { item: now, batchId: now.batch_id ?? res.batch_id ?? null, batchCode: now.batch ?? res.batch ?? null }
}

/**
 * A read-back outside a payment shows a held order paid (`isPaid`, or its AWB): its batch was paid as one, so while an
 * INV of it still waits for a resi, the batch is only read back from now on. When our last run on it failed midway the
 * payment may be that run's: the fence says so, and lasts until the others read back unpaid. Call it after the order
 * is recorded.
 */
export function fencePaidBatch(host: VaultHost, slug: string, batch: string | null, item: OrderItem, at: number): void {
  const sql = host.storage.sql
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
export function releaseIssueClaims(host: VaultHost, slug: string, now: number): void {
  const sql = host.storage.sql
  const s = sql.exec<{ mask_preset: string | null; sender_kind: string | null }>("SELECT s.mask_preset, c.sender_kind FROM shipments s LEFT JOIN sender_contacts c ON c.id = s.sender_contact_id WHERE s.slug = ?", slug).toArray()[0]
  // The newest attempt by insertion (`rowid`), as in `unknownCreate`: a stamp of another Worker's clock can put an older
  // attempt last, and the masking count of the wrong WIB day would be lowered.
  const claimedAt = sql.exec<{ t: number }>("SELECT created_at AS t FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY rowid DESC LIMIT 1", slug).toArray()[0]?.t ?? now
  releasePreset(sql, (s?.mask_preset ?? "standar_gerai") as MaskPreset, s?.sender_kind === "reseller_dropship", claimedAt)
  releaseApiSpend(sql, slug)
}

/** A read-back shows the courier refused the order: the INV leaves the queue it was in and can only be cancelled. */
export function recordRefused(host: VaultHost, slug: string, journalKey: string, outcome: Extract<OrderOutcome, { kind: "rejected" }>, now: number): void {
  const sql = host.storage.sql
  // Without a journal row of its own (a plain read-back), the courier's reason goes to the create attempt that made
  // the order: the newest by insertion that was not refused before, else the newest.
  const key = journalKey || (sql.exec<{ k: string }>("SELECT idempotency_key AS k FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY state = 'failed', rowid DESC LIMIT 1", slug).toArray()[0]?.k ?? "")
  recordOutcome(sql, slug, key, outcome, 0, now)
  releaseIssueClaims(host, slug, now)
}

/** Still waiting for balance: only such an INV takes the result of a payment or of an unpaid read-back. */
export function stillHeld(host: VaultHost, slug: string): boolean {
  return host.storage.sql.exec("SELECT 1 FROM shipments WHERE slug = ? AND dispatch_state = 'provider_unpaid_hold'", slug).toArray().length > 0
}

/** The cancel's outcome is not known; a scan the courier made meanwhile settles it at once, a later one via the poll. */
export function cancelUnknown(host: VaultHost, slug: string, now: number): void {
  const sql = host.storage.sql
  setDispatchStatus(sql, slug, readShipment(sql, slug)!.status, now, { dispatch_state: "cancel_unknown" })
  if (!settleMovedCancel(sql, slug, now)) setTimer(sql, "status_poll", now + HOUR, "earliest")
}
