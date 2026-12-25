// Reading an issue back from Mengantar: the order it created, or the same request sent once more under its own key.
import type { publicClient } from "../../../mengantar/factory"
import type { OrderItem } from "@gx/mengantar-sdk"
import { wibDay } from "@gx/domain/period"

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
 */
export async function resendCreate(client: ReturnType<typeof publicClient>, idem: string, requestJson: string): Promise<Found | "refused" | "pending"> {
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
