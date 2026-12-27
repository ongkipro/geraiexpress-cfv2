// Reading an issue back from Mengantar: the order it created, or the same request sent once more under its own key.
import type { publicClient } from "../../../mengantar/factory"
import type { OrderItem } from "@gx/mengantar-sdk"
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
 * A replay that names an order is a copy of the first answer (docs "Create order", idempotency key): an order deleted
 * since still replays its old AWB. The order is read by its number: gone → refused, no answer → pending.
 */
export async function resendCreate(client: ReturnType<typeof publicClient>, idem: string, requestJson: string): Promise<Found | "refused" | "pending"> {
  let res: Awaited<ReturnType<typeof client.createOrder>>
  try {
    res = await client.createOrder(JSON.parse(requestJson) as Parameters<typeof client.createOrder>[0], idem)
  } catch (err) {
    const e = err as { ambiguous?: boolean; code?: string | null; status?: number | null; idempotentReplayed?: boolean }
    if (e.code === "IDEMPOTENCY_REQUEST_IN_PROGRESS" || e.code === "IDEMPOTENCY_KEY_REUSED") return "pending"
    if (e.idempotentReplayed || e.code === "IDEMPOTENCY_REQUEST_UNRESOLVED") return "refused"
    // Only a validation refusal says the request itself cannot create an order; 401/403/408/429 are answered before
    // Mengantar looks at the key and say nothing about the first attempt.
    if (!e.ambiguous && (e.status === 400 || e.status === 422)) return "refused"
    return "pending"
  }
  const item = res.data[0]
  if (!res.success || !item?.ORDER_ID) return "refused"
  if (!res.idempotentReplayed) return { item, batchId: res.batch_id ?? null, batchCode: res.batch ?? null }
  let live: OrderItem | null
  try {
    live = await client.getOrder({ orderId: item.ORDER_ID })
  } catch {
    return "pending"
  }
  return live ? { item: live, batchId: live.batch_id ?? res.batch_id ?? null, batchCode: live.batch ?? res.batch ?? null } : "refused"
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
