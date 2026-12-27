// A replayed create answer is a copy of the first answer, not the order as it is now (docs "Create order",
// idempotency key): an order deleted meanwhile still replays its old AWB. The vault reads it by its order number
// before it records an issue (ADR-0004).
import { runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockSeller, resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, post, readyInv, tapPublicApi } from "./helpers"

let untap: (() => Promise<void>) | null = null
beforeEach(() => {
  resetMock()
  hostCache.clear()
})
afterEach(async () => {
  await untap?.()
  untap = null
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
const sql = <R extends Record<string, SqlStorageValue>>(t: T, q: string, ...b: SqlStorageValue[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...b).toArray())
const ship = async (t: T, slug: string) => (await sql<{ dispatch_state: string; awb_number: string | null }>(t, "SELECT dispatch_state, awb_number FROM shipments WHERE slug = ?", slug))[0]!
const creates = (t: T, slug: string) => sql<{ state: string }>(t, "SELECT state FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY created_at", slug)
const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
const dispatch = (t: T, slug: string) => post(`/shipments/${slug}/dispatch`, t.cookie, {})

/** The create answer is lost and the first read-back gets no answer: the INV waits, its order exists at Mengantar. */
async function lostAnswer(name: string) {
  const t = await checkoutGerai(name)
  const slug = await readyInv(t)
  mockFaults.order = "timeout_after_create"
  mockFaults.readBack = "timeout"
  expect((await dispatch(t, slug)).status).toBe(503)
  expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
  return { t, slug, order: orderOf(slug) }
}

describe("a replayed create answer is read back before it counts", () => {
  it("an order deleted at Mengantar is not issued from its replayed AWB; the next issue makes a new order", { timeout: 30_000 }, async () => {
    const { t, slug, order } = await lostAnswer("replayhapus")
    expect(order.cnote_no).toBeTruthy()
    order.isDeleted = true // deleted in Seller Web: no longer listed, but the key still replays the first answer
    const r = await dispatch(t, slug)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "draft", awb_number: null })
    expect(await creates(t, slug)).toEqual([{ state: "failed" }])
    expect(await r.text()).not.toContain(order.cnote_no!)
    expect(mockSeller.createCalls).toBe(1)
    // A new key: one new order, and its AWB is the one recorded.
    expect((await dispatch(t, slug)).status).toBe(200)
    expect(mockSeller.createCalls).toBe(2)
    const after = await ship(t, slug)
    expect(after.dispatch_state).toBe("issued")
    expect(after.awb_number).not.toBe(order.cnote_no)
  })

  it("while the read of the replayed order gets no answer the INV stays unknown, never issued and never freed", { timeout: 30_000 }, async () => {
    const { t, slug, order } = await lostAnswer("replaybisu")
    order.isDeleted = true
    mockFaults.readBackFailFor = new Set([order.ORDER_ID])
    const r = await dispatch(t, slug)
    expect(r.status).toBe(503)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect(await creates(t, slug)).toEqual([{ state: "unknown" }])
    expect(mockSeller.createCalls).toBe(1)
  })

  it("a replay of an order that still exists is issued with the AWB Mengantar lists now", { timeout: 30_000 }, async () => {
    const { t, slug, order } = await lostAnswer("replayhidup")
    order.customerName = "Nama Lain" // the search by receiver name misses it, so the same request is sent again
    expect((await dispatch(t, slug)).status).toBe(200)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: order.cnote_no })
    expect(mockSeller.createCalls).toBe(1)
  })

  it("a first answer that is itself a replay goes through the same read-back", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("replayawal")
    const slug = await readyInv(t)
    // The key was used before (the first answer never reached the vault) and the order was deleted since.
    untap = await tapPublicApi(t.vault, async (url, init, forward) => {
      if (!url.pathname.endsWith("/order") || init?.method !== "POST" || mockSeller.createCalls > 0) return forward()
      await forward()
      orderOf(slug).isDeleted = true
      return forward()
    })
    await dispatch(t, slug)
    expect(mockSeller.createCalls).toBe(1)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "draft", awb_number: null })
    expect(await creates(t, slug)).toEqual([{ state: "failed" }])
  })
})
