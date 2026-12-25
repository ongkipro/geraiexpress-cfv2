// Cancel, pay and the unpaid read-back of one INV or one Mengantar batch take turns, a late answer never overwrites a
// cancelled INV, a batch Mengantar holds as paid is never paid again, and the key of a restricted seller starts nothing
// new while its parcels stay readable (spec 09 §3.1).
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { MengantarPublicClient } from "@gx/mengantar-sdk"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { consumeFinanceBatch, type FinanceMessage } from "../../src/cron/finance"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockLog, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, DEST, post, readyInv } from "./helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
type Row = Record<string, SqlStorageValue>
const sql = <R extends Row>(t: T, q: string, ...b: SqlStorageValue[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...b).toArray())
const ship = async (t: T, slug: string) => (await sql(t, "SELECT * FROM shipments WHERE slug = ?", slug))[0]!
const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
const answer = async (r: Response | Promise<Response>) => {
  const res = await r
  const b = (await res.json()) as { data?: { state: string }; error?: { code: string; message: string } }
  return { status: res.status, state: b.data?.state, code: b.error?.code, message: b.error?.message }
}
const cancel = (t: T, slug: string) => answer(post(`/shipments/${slug}/cancel`, t.cookie, { reason: "pengirim batal" }))
const pay = (t: T, slug: string) => answer(post(`/shipments/${slug}/pay-unpaid`, t.cookie, {}))
const held = async (t: T) => {
  mockSeller.balanceIdr = 0
  const slug = await readyInv(t)
  expect(await answer(post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toMatchObject({ state: "provider_unpaid_hold" })
  mockSeller.balanceIdr = 1_000_000
  return slug
}
/** Two held INVs of one Mengantar batch. */
const heldPair = async (t: T) => {
  const a = await held(t)
  const b = await held(t)
  const batch = orderOf(a).batch_id
  await sql(t, "UPDATE shipments SET mengantar_batch_object_id = ? WHERE slug = ?", batch, b)
  orderOf(b).batch_id = batch
  return [a, b] as const
}
/** The next call of `method` stops before it reaches Mengantar until `go()`; `reached()` waits until it is there. */
function pauseAt(method: "payUnpaid" | "deleteOrders" | "getOrder") {
  let go!: () => void
  let arrived = false
  const gate = new Promise<void>((r) => (go = r))
  const proto = MengantarPublicClient.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const real = proto[method]!
  vi.spyOn(proto, method).mockImplementationOnce(async function (this: unknown, ...a: unknown[]) {
    arrived = true
    await gate
    return real.apply(this, a)
  })
  // Polled: a promise resolved inside the object would go on in the object's I/O context.
  return { go, reached: () => vi.waitFor(() => expect(arrived).toBe(true), { timeout: 5_000 }) }
}

describe("one batch, one thing at a time", () => {
  it("cancel waits while the INV or a sibling of its batch is being paid", async () => {
    const t = await checkoutGerai("gilirbayar")
    const [a, b] = await heldPair(t)
    const p = pauseAt("payUnpaid")
    const paying = pay(t, a)
    await p.reached()
    const answers = [await cancel(t, a), await cancel(t, b)]
    p.go()
    expect(await paying).toMatchObject({ status: 200, state: "issued" })
    expect(answers.map((x) => x.code)).toEqual(["PAY_IN_PROGRESS", "PAY_IN_PROGRESS"])
    expect(mockSeller.deleteCalls).toBe(0)
    for (const slug of [a, b]) expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", awb_number: orderOf(slug).cnote_no, custody_stage: "none" })
    // The turn is over: a normal cancel goes through.
    expect(await cancel(t, b)).toMatchObject({ status: 200, state: "cancelled" })
  })

  it("pay waits while a sibling of the batch is being cancelled, and the cancelled INV stays cancelled", async () => {
    const t = await checkoutGerai("gilirbatal")
    const [a, b] = await heldPair(t)
    const d = pauseAt("deleteOrders")
    const cancelling = cancel(t, a)
    await d.reached()
    const during = await pay(t, b)
    d.go()
    expect(await cancelling).toMatchObject({ state: "cancelled" })
    expect(during).toMatchObject({ status: 409, code: "CANCEL_IN_PROGRESS" })
    expect(mockSeller.payUnpaidCalls).toBe(0)
    expect(await pay(t, b)).toMatchObject({ state: "issued" })
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "cancelled", awb_number: null })
  })

  it("the timer's read-back leaves a batch alone that is being cancelled or paid, and neither starts during the read-back", async () => {
    const t = await checkoutGerai("gilirbaca")
    const [a, b] = await heldPair(t)
    const reads = () => mockLog.filter((c) => c.method === "GET" && c.path === "/order").length
    const recover = () => t.vault.recoverUnpaid(t.tenantId)

    const d = pauseAt("deleteOrders")
    mockFaults.deleteOrder = "refused"
    const cancelling = cancel(t, a)
    await d.reached()
    let before = reads()
    await recover()
    expect(reads()).toBe(before)
    d.go()
    expect(await cancelling).toMatchObject({ code: "CANCEL_REFUSED" })

    // An earlier payment whose answer never came: the timer reads the batch back before anything else.
    await sql(t, "INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES ('gx-pay-lama', ?, 'pay_unpaid', 'unknown', ?, 1, 1)", a, JSON.stringify({ batch_id: orderOf(a).batch_id }))
    const p = pauseAt("getOrder")
    const paying = pay(t, a)
    await p.reached()
    before = reads()
    await recover()
    expect(reads()).toBe(before)
    p.go()
    await paying

    await sql(t, "UPDATE dispatch_journal SET state = 'unknown', updated_at = 1 WHERE idempotency_key = 'gx-pay-lama'")
    const r = pauseAt("getOrder")
    const reading = recover()
    await r.reached()
    const during = [await cancel(t, b), await pay(t, b)]
    r.go()
    await reading
    expect(during.map((x) => x.code)).toEqual(["PAY_IN_PROGRESS", "PAY_IN_PROGRESS"])
    expect(await cancel(t, b)).toMatchObject({ state: "cancelled" })
  })

  it("an INV that left the hold while its order was read keeps its state: paid, read back by a pay, or by the timer", async () => {
    const t = await checkoutGerai("gilirtelat")
    const [a, b] = await heldPair(t)
    const storage = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage)
    const cancelledMeanwhile = (slug: string) => {
      const real = MengantarPublicClient.prototype.getOrder
      vi.spyOn(MengantarPublicClient.prototype, "getOrder").mockImplementation(async function (this: MengantarPublicClient, q) {
        const item = await real.call(this, q)
        storage.sql.exec("UPDATE shipments SET dispatch_state = 'cancelled', status = 'cancelled' WHERE slug = ?", slug)
        return item
      })
    }
    cancelledMeanwhile(a)
    await pay(t, a)
    vi.restoreAllMocks()
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "cancelled", awb_number: null })
    expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })

    const c = await held(t)
    Object.assign(orderOf(c), { isPaid: true, cnote_no: "JT9999000555", status: "PENDING PICKUP" })
    await sql(t, "INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES ('gx-pay-lama', ?, 'pay_unpaid', 'unknown', '{}', 1, 1)", c)
    cancelledMeanwhile(c)
    await t.vault.recoverUnpaid(t.tenantId)
    expect(await ship(t, c)).toMatchObject({ dispatch_state: "cancelled", awb_number: null })
  })

  it("a payment does not start for an INV that left the hold, or a key that changed, during the key lookup", async () => {
    const t = await checkoutGerai("gilirkunci")
    const slug = await held(t)
    const during = (q: string, ...b: SqlStorageValue[]) =>
      runInDurableObject(t.vault, (i: GeraiVaultDO, s) => {
        const o = i as unknown as { keyForDispatch: (...a: unknown[]) => Promise<unknown> }
        const real = Object.getPrototypeOf(i).keyForDispatch as (...a: unknown[]) => Promise<unknown>
        o.keyForDispatch = async (...a) => {
          const k = await real.apply(i, a)
          s.storage.sql.exec(q, ...b)
          return k
        }
      })
    await during("UPDATE mengantar_connections SET key_version = key_version + 1")
    expect(await pay(t, slug)).toMatchObject({ status: 409, code: "KEY_ROTATING" })
    await during("UPDATE shipments SET dispatch_state = 'cancelled' WHERE slug = ?", slug)
    expect(await pay(t, slug)).toMatchObject({ status: 409, code: "NOT_UNPAID_HOLD" })
    expect(mockSeller.payUnpaidCalls).toBe(0)
    expect(await sql(t, "SELECT 1 AS x FROM dispatch_journal WHERE op = 'pay_unpaid'")).toEqual([])
  })
})

describe("a refused cancel that shows the order paid", () => {
  it("leaves the paid fence: the batch is never paid a second time, and the read-back issues the AWB later", async () => {
    const t = await checkoutGerai("batallunas")
    const slug = await held(t)
    // Paid in Mengantar's own dashboard; the AWB is still on its way.
    Object.assign(orderOf(slug), { isPaid: true, cnote_no: null, status: "active" })
    mockFaults.deleteOrder = "refused"
    expect(await cancel(t, slug)).toMatchObject({ code: "CANCEL_REFUSED" })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "provider_unpaid_hold" })
    expect(await pay(t, slug)).toMatchObject({ status: 409, code: "AWB_PENDING" })
    expect(mockSeller.payUnpaidCalls).toBe(0)
    expect(await sql(t, "SELECT 1 AS x FROM vault_timers WHERE name = 'finance_sync'")).toHaveLength(1)
    orderOf(slug).cnote_no = "JT9999000556"
    expect(await pay(t, slug)).toMatchObject({ state: "issued" })
    expect(mockSeller.payUnpaidCalls).toBe(0)
  })
})
