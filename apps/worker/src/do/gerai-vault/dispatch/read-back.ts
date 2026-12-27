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

/** COD orders are not charged at creation, so their read-back never means "waiting for balance". */
export const codOf = (sql: SqlStorage, slug: string) => (sql.exec<{ m: string | null }>("SELECT cod_fee_mode AS m FROM shipments WHERE slug = ?", slug).toArray()[0]?.m ?? "none") !== "none"

export type Found = { item: OrderItem; batchId: string | null; batchCode: string | null }

/**
 * The order an issue created, read back by what `GET /order` searches: the receiver name of the request (the INV
 * travels as `destinationMark`, which the search does not cover), on the WIB days since the attempt, matched by INV.
 */
export async function findIssued(client: ReturnType<typeof publicClient>, slug: string, journal: { created_at: number; request_json: string | null } | undefined, recipientJson: string | null, now: number): Promise<OrderItem | null> {
  const fromRequest = journal?.request_json ? (JSON.parse(journal.request_json) as { orders?: Array<{ customerName?: unknown }> }).orders?.[0]?.customerName : undefined
  const fromRow = recipientJson ? (JSON.parse(recipientJson) as { name?: unknown }).name : undefined
  const name = typeof fromRequest === "string" ? fromRequest : typeof fromRow === "string" ? fromRow : ""
  // Mengantar counts `dateRange` in whole WIB days.
  const dateRange = { startDate: wibDay(journal?.created_at ?? now - 2 * 86_400_000), endDate: wibDay(now) }
  let cursor: string | null = null
  // lazy: five pages of 100 orders to one receiver since the attempt; past that the order reads as not found and the
  // same-key resend below settles it while the key lives.
  for (let page = 0; page < 5; page++) {
    const list = await client.listOrders({ keyword: name.trim() || undefined, dateRange, size: 100, cursor })
    // An order listed as deleted is not the order of this INV any more (the list normally drops it).
    const hit = list.items.find((o) => o.isDeleted !== true && (o.destinationMark ?? "").toUpperCase() === slug.toUpperCase())
    if (hit) return hit
    if (!list.nextCursor) return null
    cursor = list.nextCursor
  }
  return null
}

/**
 * Mengantar's own refusal of a create: a 400 or 422 it answered itself, with its JSON error envelope
 * (`success: false`), and not about the idempotency key. A page of a gateway or WAF, an answer in another shape and
 * every other status say nothing about the order.
 */
function refusedByMengantar(err: unknown): boolean {
  if (!(err instanceof MengantarError) || err.kind !== "http" || err.ambiguous) return false
  if (err.status !== 400 && err.status !== 422) return false
  if ((err.code ?? "").startsWith("IDEMPOTENCY_")) return false
  return (err.body as { success?: unknown } | null)?.success === false
}

/**
 * The journaled create request sent again under its own key and body (Mengantar docs: a timeout is retried with the
 * same key and the exact same body). Four answers:
 * - an order that exists now (a first create, or the order a replay names, read by its number): recorded;
 * - `deleted`: the read by the order number lists that order with `isDeleted: true`. A replay is a copy of the first
 *   answer (docs "Create order", idempotency key), so an order deleted since still replays its old AWB;
 * - `refused`: Mengantar itself refused this very request (`refusedByMengantar`). Not yet proof that no order exists:
 *   the docs do not say that the key is looked up before the body is validated, so the caller frees the INV only
 *   after the checks of `reconcileNow`;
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
  const claimedAt = sql.exec<{ t: number }>("SELECT created_at AS t FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY created_at DESC LIMIT 1", slug).toArray()[0]?.t ?? now
  releasePreset(sql, (s?.mask_preset ?? "standar_gerai") as MaskPreset, s?.sender_kind === "reseller_dropship", claimedAt)
  releaseApiSpend(sql, slug)
}

/** A read-back shows the courier refused the order: the INV leaves the queue it was in and can only be cancelled. */
export function recordRefused(host: VaultHost, slug: string, journalKey: string, outcome: Extract<OrderOutcome, { kind: "rejected" }>, now: number): void {
  const sql = host.storage.sql
  // Without a journal row of its own (a plain read-back), the courier's reason goes to the create attempt.
  const key = journalKey || (sql.exec<{ k: string }>("SELECT idempotency_key AS k FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY created_at DESC LIMIT 1", slug).toArray()[0]?.k ?? "")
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
