// A replayed create answer is a copy of the first answer, not the order as it is now (docs "Create order",
// idempotency key): an order deleted meanwhile still replays its old AWB. The vault reads it by its order number
// before it records an issue (ADR-0004).
import { runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { wibDay } from "@gx/domain/period"
import type { VaultHost } from "../../src/do/gerai-vault/core/host"
import { recordRefused, unknownIssues } from "../../src/do/gerai-vault/dispatch/read-back"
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

  // Attempt 1 was freed (its order deleted). Attempt 2, journaled by a Worker whose clock runs behind or on the same
  // millisecond, has a live order and no answer. Read back is attempt 2, the open one: never the older row again.
  // The skewed case is the regression guard. The equal one passes without the fix too (SQLite walks the index on
  // `(slug, created_at)` backwards and breaks the tie by rowid): it guards against a change of that query plan.
  it.each([["later than", 200], ["equal to", 0]])("the open attempt is read back although the freed one is stamped %s it", { timeout: 30_000 }, async (label, skew) => {
    const { t, slug, order: first } = await lostAnswer(`replayjam${label.length}`)
    first.isDeleted = true
    await dispatch(t, slug)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "draft", awb_number: null })
    mockFaults.order = "timeout_after_create"
    mockFaults.readBack = "timeout"
    expect((await dispatch(t, slug)).status).toBe(503)
    const second = [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase() && o.ORDER_ID !== first.ORDER_ID)!
    expect(second.isDeleted).not.toBe(true)
    await sql(t, "UPDATE dispatch_journal SET created_at = (SELECT MAX(created_at) FROM dispatch_journal WHERE slug = ?1 AND state = 'unknown') + ?2 WHERE slug = ?1 AND op = 'create_order' AND state = 'failed'", slug, skew)
    expect((await sql<{ state: string }>(t, "SELECT state FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY rowid", slug)).map((r) => r.state)).toEqual(["failed", "unknown"])
    // The search by receiver name does not list the order (yet): only the resend of the right attempt names it.
    untap = await tapPublicApi(t.vault, (url, _init, forward) => (url.searchParams.has("keyword") ? Response.json({ success: true, data: [], nextCursor: null }) : forward()))
    expect((await dispatch(t, slug)).status).toBe(200)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: second.cnote_no })
    expect(mockSeller.createCalls).toBe(2)
  })

  it("the alarm paces an unknown INV by its open attempt, not by a refused one stamped later", { timeout: 30_000 }, async () => {
    const { t, slug, order: first } = await lostAnswer("replaytempo")
    first.isDeleted = true
    await dispatch(t, slug)
    mockFaults.order = "timeout_after_create"
    mockFaults.readBack = "timeout"
    expect((await dispatch(t, slug)).status).toBe(503)
    const now = Date.now()
    await sql(t, "UPDATE dispatch_journal SET created_at = CASE state WHEN 'unknown' THEN ?2 ELSE ?3 END WHERE slug = ?1 AND op = 'create_order'", slug, now - 2 * 3600_000, now - 60_000)
    await sql(t, "UPDATE shipments SET last_polled_at = ?2 WHERE slug = ?1", slug, now)
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => unknownIssues(s.storage.sql, now))).toEqual([{ slug, dueAt: now + 3600_000 }])
  })

  // TASK-837 Z1: a refusal seen by a later read-back, and the claims it gives back, belong to the newest attempt by
  // insertion, whatever another Worker's clock stamped on an older one.
  it("a refusal read back later lands on the attempt that made the order, and gives back that day's masking slot", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("replaytolakurut")
    const slug = await readyInv(t)
    mockFaults.order = "validation_error"
    expect((await dispatch(t, slug)).status).toBe(422)
    mockFaults.order = undefined
    expect((await dispatch(t, slug)).status).toBe(200)
    const DAY = 86_400_000
    const now = Date.now()
    await sql(t, "UPDATE dispatch_journal SET created_at = CASE state WHEN 'failed' THEN ?2 ELSE ?3 END WHERE slug = ?1 AND op = 'create_order'", slug, now + 2 * DAY, now)
    await sql(t, "UPDATE shipments SET mask_preset = 'full_nama_gerai' WHERE slug = ?", slug)
    await sql(t, "DELETE FROM masking_usage")
    await sql(t, "INSERT INTO masking_usage (wib_day, count) VALUES (?, 1), (?, 1)", wibDay(now), wibDay(now + 2 * DAY))
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => recordRefused((i as unknown as { host: VaultHost }).host, slug, "", { kind: "rejected", code: "COURIER_REFUSED", message: "ditolak kurir", detail: "status error" }, now))
    expect(await sql(t, "SELECT state, error FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY rowid", slug)).toEqual([
      { state: "failed", error: expect.stringContaining("VALIDATION_ERROR") },
      { state: "failed", error: "COURIER_REFUSED: status error" },
    ])
    expect(await sql(t, "SELECT wib_day, count FROM masking_usage ORDER BY wib_day")).toEqual([{ wib_day: wibDay(now), count: 0 }, { wib_day: wibDay(now + 2 * DAY), count: 1 }])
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
    expect(await ship(t, a)).toEqual({ dispatch_state: "failed", awb_number: null })
    // Its order number stays: the INV can be cancelled, never issued a second time.
    expect(((await (await dispatch(t, a)).json()) as { error: { code: string } }).error.code).toBe("REFUSED_ORDER_OPEN")
    const b = await waiting()
    mockCreated.delete(orderOf(b).ORDER_ID)
    expect((await dispatch(t, b)).status).toBe(503)
    expect(await ship(t, b)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect(mockSeller.createCalls).toBe(2)
  })

  it("an order number on record that is not listed never sends the create again", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("replaynomor")
    const slug = await readyInv(t)
    expect((await dispatch(t, slug)).status).toBe(200)
    await sql(t, "UPDATE shipments SET dispatch_state = 'reconciliation_needed', awb_number = NULL WHERE slug = ?", slug)
    mockCreated.delete(orderOf(slug).ORDER_ID)
    let sent = 0
    untap = await tapPublicApi(t.vault, (url, init, forward) => {
      if (url.pathname.endsWith("/order") && init?.method === "POST") sent++
      return forward()
    })
    expect((await dispatch(t, slug)).status).toBe(503)
    expect(sent).toBe(0)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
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

// DEC-337, the resend: no refusal of it returns an INV to draft. The docs do not say that Mengantar looks the key up
// before it validates the body, so a refused resend can stand next to an order the first send created.
describe("a refused resend never frees the INV", () => {
  const MIN = 60_000
  const age = (t: T, slug: string, ms: number) => sql(t, "UPDATE dispatch_journal SET created_at = created_at - ?1, updated_at = updated_at - ?1 WHERE slug = ?2", ms, slug)
  const isCreate = (url: URL, init: RequestInit | undefined) => url.pathname.endsWith("/order") && init?.method === "POST"
  const refusal = () => Response.json({ success: false, message: "customerPhone must be 10-15 digits" }, { status: 400 })
  const page = (status: number) => () => new Response("<html><h1>Request blocked</h1></html>", { status, headers: { "content-type": "text/html" } })

  /** The order exists at Mengantar, the search by name misses it and the first send is long over. */
  async function hidden(name: string) {
    const lost = await lostAnswer(name)
    lost.order.customerName = "Nama Lain"
    await age(lost.t, lost.slug, 11 * MIN)
    return lost
  }

  it.each([
    ["a gateway page with 400", page(400)],
    ["a gateway page with 422", page(422)],
    ["a 400 without Mengantar's envelope", () => Response.json({ error: "Bad Request" }, { status: 400 })],
    ["a 400 about the key itself", () => Response.json({ success: false, code: "IDEMPOTENCY_KEY_INVALID", message: "idempotencyKey header must not exceed 50 characters" }, { status: 400 })],
    ["a 2xx that is not successful and lists nothing", () => Response.json({ success: false, message: "failed" })],
    ["a 2xx without an order list", () => Response.json({ success: true })],
    ["a 2xx with an empty order list", () => Response.json({ success: true, data: [], errors: [] })],
    ["an empty 2xx", () => new Response(null, { status: 200 })],
    ["a 404", () => Response.json({ success: false, message: "Not found" }, { status: 404 })],
  ])("%s proves nothing: the INV stays unknown and its order is never doubled", { timeout: 30_000 }, async (label, answer) => {
    const { t, slug, order } = await hidden(`rs${label.replace(/[^a-z0-9]/g, "").slice(-12)}`)
    untap = await tapPublicApi(t.vault, (url, init, forward) => (isCreate(url, init) ? answer() : forward()))
    const r = await dispatch(t, slug)
    expect(r.status).toBe(503)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect(await creates(t, slug)).toEqual([{ state: "unknown" }])
    // Once Mengantar answers the same key, its one order is the one recorded.
    await untap()
    untap = null
    expect((await dispatch(t, slug)).status).toBe(200)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: order.cnote_no })
    expect(mockSeller.createCalls).toBe(1)
  })

  it.each([["minutes", 11 * MIN], ["hours", 5 * 60 * MIN]])("Mengantar's own refusal of a resend never frees the INV, %s after the create: it is read once more and stays unknown", { timeout: 30_000 }, async (label, old) => {
    const t = await checkoutGerai(`resendtolak${label}`)
    const slug = await readyInv(t)
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    expect((await dispatch(t, slug)).status).toBe(503)
    await age(t, slug, old)
    let reads = 0
    untap = await tapPublicApi(t.vault, (url, init, forward) => {
      if (url.searchParams.has("keyword")) reads++
      return isCreate(url, init) ? refusal() : forward()
    })
    const r = await dispatch(t, slug)
    expect(r.status).toBe(503)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    // One read before the resend, one after its refusal.
    expect(reads).toBe(2)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    expect(await creates(t, slug)).toEqual([{ state: "unknown" }])
    expect(mockSeller.createCalls).toBe(0)
  })

  it("a search that ends with more pages left is no answer: nothing is sent and nothing is concluded", { timeout: 30_000 }, async () => {
    const { t, slug, order } = await hidden("resendpotong")
    let sent = 0
    let pages = 0
    untap = await tapPublicApi(t.vault, (url, init, forward) => {
      if (isCreate(url, init)) sent++
      if (!url.searchParams.has("keyword")) return forward()
      pages++
      return Response.json({ success: true, data: [], nextCursor: `halaman-${pages}` })
    })
    expect((await dispatch(t, slug)).status).toBe(503)
    expect(pages).toBe(5)
    expect(sent).toBe(0)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
    await untap()
    untap = null
    expect((await dispatch(t, slug)).status).toBe(200)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: order.cnote_no })
  })

  it("a refusal next to an order the later read lists records that order, never a draft", { timeout: 30_000 }, async () => {
    const { t, slug, order } = await lostAnswer("resendada")
    await age(t, slug, 11 * MIN)
    // The first search misses the order (not listed yet), the resend is refused, the read after it lists the order.
    let reads = 0
    untap = await tapPublicApi(t.vault, (url, init, forward) => {
      if (isCreate(url, init)) return refusal()
      if (url.searchParams.has("keyword") && reads++ === 0) return Response.json({ success: true, data: [], nextCursor: null })
      return forward()
    })
    expect((await dispatch(t, slug)).status).toBe(200)
    expect(reads).toBe(2)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "issued", awb_number: order.cnote_no })
    expect(await creates(t, slug)).toEqual([{ state: "done" }])
    expect(mockSeller.createCalls).toBe(1)
  })

  it("a refusal whose later read gets no answer frees nothing", { timeout: 30_000 }, async () => {
    const { t, slug } = await hidden("resendbisu")
    let reads = 0
    untap = await tapPublicApi(t.vault, (url, init, forward) => {
      if (isCreate(url, init)) return refusal()
      if (url.searchParams.has("keyword") && reads++ === 1) return new Response("<html>502</html>", { status: 502 })
      return forward()
    })
    expect((await dispatch(t, slug)).status).toBe(503)
    expect(reads).toBe(2)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "reconciliation_needed", awb_number: null })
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
