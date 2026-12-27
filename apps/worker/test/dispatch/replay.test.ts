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
    order.isDeleted = true // deleted in Seller Web: the list drops it, the read by its number marks it deleted, the key still replays the first answer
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
    // The order as Mengantar lists it now: another receiver name (the search by name misses it, so the same request
    // is sent again) and another AWB. The replay stays the copy of the first answer, with the first AWB.
    const first = order.cnote_no
    mockCreated.set(order.ORDER_ID, { ...order, customerName: "Nama Lain", cnote_no: "JT0000000777" })
    const r = await dispatch(t, slug)
    expect(r.status).toBe(200)
    expect(await r.text()).not.toContain(first!)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: "JT0000000777" })
    expect(mockSeller.createCalls).toBe(1)
  })

  it("a replayed order the read does not list is never freed: the INV waits, and is issued once the read lists it", { timeout: 30_000 }, async () => {
    const { t, slug, order } = await lostAnswer("replaytelat")
    let lag = true
    untap = await tapPublicApi(t.vault, (url, init, forward) => (lag && url.pathname.endsWith("/order") && (init?.method ?? "GET") === "GET" ? Response.json({ success: true, data: [], nextCursor: "" }) : forward()))
    const r = await dispatch(t, slug)
    expect(r.status).toBe(503)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect(await creates(t, slug)).toEqual([{ state: "unknown" }])
    lag = false
    expect((await dispatch(t, slug)).status).toBe(200)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: order.cnote_no })
    expect(await creates(t, slug)).toEqual([{ state: "done" }])
    expect(mockSeller.createCalls).toBe(1)
  })

  it("only the literal isDeleted true frees it: any other value reads as the order that exists", { timeout: 30_000 }, async () => {
    const { t, slug, order } = await lostAnswer("replaykata")
    order.customerName = "Nama Lain"
    untap = await tapPublicApi(t.vault, async (url, init, forward) => {
      const res = await forward()
      if (!url.searchParams.has("order_id") || (init?.method ?? "GET") !== "GET") return res
      const body = (await res.json()) as { data: Array<Record<string, unknown>> }
      return Response.json({ ...body, data: body.data.map((o) => ({ ...o, isDeleted: "true" })) })
    })
    expect((await dispatch(t, slug)).status).toBe(200)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: order.cnote_no })
    expect(mockSeller.createCalls).toBe(1)
  })

  it("an order the list still shows as deleted is not taken for the order of the INV", { timeout: 30_000 }, async () => {
    const { t, slug, order } = await lostAnswer("replaydaftar")
    order.isDeleted = true
    await sql(t, "UPDATE dispatch_journal SET created_at = created_at - ? WHERE slug = ?", 25 * 3600_000, slug)
    untap = await tapPublicApi(t.vault, (url, _init, forward) => (url.searchParams.has("keyword") ? Response.json({ success: true, data: [{ ORDER_ID: order.ORDER_ID, cnote_no: order.cnote_no, destinationMark: order.destinationMark, isPaid: true, status: "active", isDeleted: true }], nextCursor: null }) : forward()))
    expect((await dispatch(t, slug)).status).toBe(503)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
  })

  it("an attempt older than the key's memory that no read lists stays unknown: never freed for a second order", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("replaytua")
    const slug = await readyInv(t)
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    expect((await dispatch(t, slug)).status).toBe(503)
    await sql(t, "UPDATE dispatch_journal SET created_at = created_at - ? WHERE slug = ?", 25 * 3600_000, slug)
    const calls = mockSeller.createCalls
    const r = await dispatch(t, slug)
    expect(r.status).toBe(503)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect(await creates(t, slug)).toEqual([{ state: "unknown" }])
    expect(mockSeller.createCalls).toBe(calls)
  })

  it.each([
    ["IDEMPOTENCY_REQUEST_UNRESOLVED", () => Response.json({ success: false, code: "IDEMPOTENCY_REQUEST_UNRESOLVED", message: "The first request never finished" }, { status: 409 })],
    ["a replayed 5xx", () => Response.json({ success: false, message: "Internal error" }, { status: 500, headers: { "idempotent-replayed": "true" } })],
  ])("a resend answered %s may hide an order: the INV stays unknown", { timeout: 30_000 }, async (_name, answer) => {
    const t = await checkoutGerai(`replayragu${_name.length}`)
    const slug = await readyInv(t)
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    expect((await dispatch(t, slug)).status).toBe(503)
    untap = await tapPublicApi(t.vault, (url, init, forward) => (url.pathname.endsWith("/order") && init?.method === "POST" ? answer() : forward()))
    expect((await dispatch(t, slug)).status).toBe(503)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect(await creates(t, slug)).toEqual([{ state: "unknown" }])
  })

  it("an order number on record that reads back deleted ends the wait; one that is not listed does not", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("replaycatat")
    const waiting = async () => {
      const slug = await readyInv(t)
      expect((await dispatch(t, slug)).status).toBe(200)
      await sql(t, "UPDATE shipments SET dispatch_state = 'reconciliation_needed', awb_number = NULL WHERE slug = ?", slug)
      await sql(t, "UPDATE dispatch_journal SET created_at = created_at - ? WHERE slug = ?", 25 * 3600_000, slug)
      return slug
    }
    const a = await waiting()
    orderOf(a).isDeleted = true
    await dispatch(t, a)
    expect(await ship(t, a)).toEqual({ dispatch_state: "draft", awb_number: null })
    // Its order number stays: the INV can be cancelled, never issued a second time.
    expect(((await (await dispatch(t, a)).json()) as { error: { code: string } }).error.code).toBe("REFUSED_ORDER_OPEN")
    const b = await waiting()
    mockCreated.delete(orderOf(b).ORDER_ID)
    expect((await dispatch(t, b)).status).toBe(503)
    expect(await ship(t, b)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect(mockSeller.createCalls).toBe(2)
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

describe("tapPublicApi", () => {
  it("reads a fetch made with a Request, its method and body included", async () => {
    const t = await checkoutGerai("tapreq")
    const seen: Array<[string, string | undefined, unknown]> = []
    untap = await tapPublicApi(t.vault, (url, init) => {
      seen.push([url.pathname, init?.method, init?.body])
      return Response.json({ ok: true })
    })
    const res = await fetch(new Request("https://wire.mengantar.test/api/public/k/order", { method: "POST", body: '{"a":1}' }))
    expect(res.status).toBe(200)
    expect(seen).toEqual([["/api/public/k/order", "POST", '{"a":1}']])
  })
})
