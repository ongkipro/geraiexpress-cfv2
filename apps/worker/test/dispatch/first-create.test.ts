// The answer to a FIRST create (DEC-337). Only a 4xx in Mengantar's own envelope is a refusal that fails the INV and
// lets the next issue take a new key. An empty body, a page or the JSON of a gateway, a 408 or 499, an `IDEMPOTENCY_*`
// code and a 2xx that contradicts itself may follow a create that happened: the INV is read back under its key.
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
const keys = async (t: T, slug: string) => (await sql<{ k: string; state: string }>(t, "SELECT idempotency_key AS k, state FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY created_at, rowid", slug))
const dispatch = (t: T, slug: string) => post(`/shipments/${slug}/dispatch`, t.cookie, {})
const page = (status: number) => () => new Response("<html><h1>Request blocked</h1></html>", { status, headers: { "content-type": "text/html" } })

const DOUBTFUL: Array<[string, () => Response]> = [
  ["a gateway page with 400", page(400)],
  ["a gateway page with 403", page(403)],
  ["a gateway page with 422", page(422)],
  ["a 408", () => Response.json({ success: false, message: "Request Timeout" }, { status: 408 })],
  ["a 2xx that says success without an order", () => Response.json({ success: true, data: [], errors: [] })],
  ["a 2xx that says success without an order list", () => Response.json({ success: true })],
  ["an empty body with 400", () => new Response("", { status: 400 })],
  ["an empty body with 403", () => new Response("", { status: 403 })],
  ["an empty body with 499", () => new Response("", { status: 499 })],
  ["a 400 in the JSON of a gateway", () => Response.json({ error: "Bad Request" }, { status: 400 })],
  ["a 403 that is a JSON list", () => Response.json([{ success: false }], { status: 403 })],
  ["a 499 in Mengantar's envelope", () => Response.json({ success: false, message: "Client Closed Request" }, { status: 499 })],
  ["a 422 about the idempotency key", () => Response.json({ success: false, code: "IDEMPOTENCY_KEY_REUSED", message: "key reused" }, { status: 422 })],
  ["a 409 about the idempotency key", () => Response.json({ success: false, code: "IDEMPOTENCY_CONFLICT", message: "conflict" }, { status: 409 })],
  // TASK-837 Z5: an envelope that still carries `data`, a key code on a 2xx, and one behind an empty `code`.
  ["a 400 envelope that carries data", () => Response.json({ success: false, message: "Error in orders", data: [{ ORDER_ID: "MGT-00000000" }] }, { status: 400 })],
  ["a 2xx that says `success: false` with an idempotency code", () => Response.json({ success: false, code: "IDEMPOTENCY_REQUEST_IN_PROGRESS", message: "in progress", data: [] })],
  ["a 409 whose idempotency code sits in errorCode behind an empty code", () => Response.json({ success: false, code: "", errorCode: "IDEMPOTENCY_REQUEST_IN_PROGRESS", message: "in progress" }, { status: 409 })],
]

describe("the answer to a first create", () => {
  it.each(DOUBTFUL)("%s after the order was created never fails the INV: its one order is recorded", { timeout: 30_000 }, async (label, answer) => {
    const t = await checkoutGerai(`fcragu${DOUBTFUL.findIndex((d) => d[0] === label)}`)
    const slug = await readyInv(t)
    let first = true
    untap = await tapPublicApi(t.vault, async (url, init, forward) => {
      if (!url.pathname.endsWith("/order") || init?.method !== "POST" || !first) return forward()
      first = false
      await forward()
      return answer()
    })
    expect((await dispatch(t, slug)).status).toBe(200)
    const order = [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: order.cnote_no })
    expect(await keys(t, slug)).toHaveLength(1)
    expect(mockSeller.createCalls).toBe(1)
  })

  it.each(DOUBTFUL)("%s whose order no read lists leaves the INV unknown, with no new key at the next press", { timeout: 30_000 }, async (label, answer) => {
    const t = await checkoutGerai(`fnragu${DOUBTFUL.findIndex((d) => d[0] === label)}`)
    const slug = await readyInv(t)
    // Created, answered doubtfully, and neither listed nor answered again for now.
    untap = await tapPublicApi(t.vault, async (url, init, forward) => {
      if (!url.pathname.endsWith("/order")) return forward()
      if (init?.method === "POST") {
        if (mockSeller.createCalls === 0) await forward()
        return answer()
      }
      return Response.json({ success: true, data: [], nextCursor: null })
    })
    for (let i = 0; i < 2; i++) {
      const r = await dispatch(t, slug)
      expect(r.status).toBe(503)
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    }
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect((await keys(t, slug)).map((k) => k.state)).toEqual(["unknown"])
    expect(mockSeller.createCalls).toBe(1)
  })

  it("a 2xx that says `success: false` and carries the order never fails the INV and is not issued from that answer", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("fcsalahdenganorder")
    const slug = await readyInv(t)
    let listed = false
    untap = await tapPublicApi(t.vault, async (url, init, forward) => {
      if (!url.pathname.endsWith("/order")) return forward()
      if (init?.method !== "POST") return listed ? forward() : Response.json({ success: true, data: [], nextCursor: null })
      const body = (await (await forward()).json()) as Record<string, unknown>
      return Response.json({ ...body, success: false, message: "Error in orders" })
    })
    for (let i = 0; i < 2; i++) expect(((await (await dispatch(t, slug)).json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    listed = true
    expect((await dispatch(t, slug)).status).toBe(200)
    const order = [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: order.cnote_no })
    expect((await keys(t, slug)).map((k) => k.state)).toEqual(["done"])
    expect(mockCreated.size).toBe(1)
  })

  it("a 2xx that says `success: false` without an order is a refusal", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("fcsalahtanpaorder")
    const slug = await readyInv(t)
    untap = await tapPublicApi(t.vault, (url, init, forward) => (url.pathname.endsWith("/order") && init?.method === "POST" ? Response.json({ success: false, message: "Error in orders", data: [] }) : forward()))
    expect((await dispatch(t, slug)).status).toBe(422)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "failed", awb_number: null })
  })

  it("Mengantar's own 400 envelope still fails the INV, and the next issue takes a new key", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("fctolakasli")
    const slug = await readyInv(t)
    mockFaults.order = "validation_error"
    expect((await dispatch(t, slug)).status).toBe(422)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "failed", awb_number: null })
    expect((await dispatch(t, slug)).status).toBe(200)
    const used = await keys(t, slug)
    expect(used.map((k) => k.state)).toEqual(["failed", "done"])
    expect(new Set(used.map((k) => k.k)).size).toBe(2)
    expect(mockSeller.createCalls).toBe(1)
  })

  it("a 2xx without an order that names a closed destination is a refusal", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("fctutup")
    const slug = await readyInv(t)
    untap = await tapPublicApi(t.vault, (url, init, forward) => (url.pathname.endsWith("/order") && init?.method === "POST" ? Response.json({ success: true, data: [], ordersClosedDestination: [{ message: "The courier cannot ship this order to its destination" }] }) : forward()))
    expect((await dispatch(t, slug)).status).toBe(422)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "failed", awb_number: null })
  })
})
