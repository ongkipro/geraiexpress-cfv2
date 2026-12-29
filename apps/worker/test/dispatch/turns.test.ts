// Cancel, pay and the unpaid read-back of one INV or one Mengantar batch take turns, a late answer never overwrites a
// cancelled INV, a batch Mengantar holds as paid is never paid again, and the key of a restricted seller starts nothing
// new while its parcels stay readable (spec 09 §3.1).
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { MengantarPublicClient } from "@gx/mengantar-sdk"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { consumeFinanceBatch, type FinanceMessage } from "../../src/cron/finance"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { healRejectedKey, rotateSellerKey } from "../../src/do/gerai-vault/credentials/rotation"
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
/** An idle object: nothing queued, no timer, no alarm. */
const idle = (t: T) =>
  runInDurableObject(t.vault, async (_i: GeraiVaultDO, s) => {
    s.storage.sql.exec("DELETE FROM outbox")
    s.storage.sql.exec("DELETE FROM vault_timers")
    await s.storage.deleteAlarm()
  })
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
    // Most read-backs are of an INV nobody has paid yet.
    for (const x of during) expect(x.message).not.toMatch(/bayar/i)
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
        if (item?.destinationMark === slug.toUpperCase()) storage.sql.exec("UPDATE shipments SET dispatch_state = 'cancelled', status = 'cancelled' WHERE slug = ?", slug)
        return item
      })
    }
    cancelledMeanwhile(a)
    await pay(t, a)
    vi.restoreAllMocks()
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "cancelled", awb_number: null })
    expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })

    const [e, f] = await heldPair(t)
    cancelledMeanwhile(f)
    expect(await pay(t, e)).toMatchObject({ state: "issued" })
    vi.restoreAllMocks()
    expect(await ship(t, f)).toMatchObject({ dispatch_state: "cancelled", awb_number: null })

    const c = await held(t)
    Object.assign(orderOf(c), { isPaid: true, cnote_no: "JT9999000555", status: "PENDING PICKUP" })
    await sql(t, "INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES ('gx-pay-lama', ?, 'pay_unpaid', 'unknown', '{}', 1, 1)", c)
    cancelledMeanwhile(c)
    await t.vault.recoverUnpaid(t.tenantId)
    expect(await ship(t, c)).toMatchObject({ dispatch_state: "cancelled", awb_number: null })
  })

  it("a payment accepted while the timer reads an earlier batch is not closed as unpaid by what the timer listed before", async () => {
    const t = await checkoutGerai("gilirdaftar")
    const [a, b] = [await held(t), await held(t)]
    await sql(t, "INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES ('gx-pay-lama', ?, 'pay_unpaid', 'in_flight', ?, 1, 1)", a, JSON.stringify({ batch_id: orderOf(a).batch_id }))
    const p = pauseAt("payUnpaid")
    const paying = pay(t, b)
    await p.reached()
    // The payment has been running for over a minute, so the timer lists it too.
    await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
    const r = pauseAt("getOrder")
    const reading = t.vault.recoverUnpaid(t.tenantId)
    await r.reached()
    // Mengantar takes the payment, but its order view still shows the order unpaid.
    mockFaults.readBackLagFor = new Set([orderOf(b).ORDER_ID])
    p.go()
    expect(await paying).toMatchObject({ status: 409, code: "AWB_PENDING" })
    r.go()
    await reading
    expect(await sql(t, "SELECT state FROM dispatch_journal WHERE op = 'pay_unpaid' AND slug = ?", b)).toEqual([{ state: "unknown" }])
    expect(await pay(t, b)).toMatchObject({ status: 409, code: "AWB_PENDING" })
    expect(mockSeller.payUnpaidCalls).toBe(1)
    delete mockFaults.readBackLagFor
    expect(await pay(t, b)).toMatchObject({ state: "issued" })
    expect(mockSeller.payUnpaidCalls).toBe(1)
  })

  it("a payment does not start for an INV that left the hold, a key that changed or a seller restricted during the key lookup", async () => {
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
    await during("UPDATE mengantar_connections SET onboarding_state = 'provider_restricted'")
    expect(await pay(t, slug)).toMatchObject({ status: 409, code: "KEY_REJECTED" })
    await sql(t, "UPDATE mengantar_connections SET onboarding_state = 'connected'")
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

describe("a seller Mengantar restricted", () => {
  const restrict = (t: T, state = "provider_restricted") => sql(t, "UPDATE mengantar_connections SET onboarding_state = ?", state)
  const followUp = async (t: T) => (await sql<{ d: number }>(t, "SELECT due_at AS d FROM vault_timers WHERE name = 'finance_sync'"))[0]?.d ?? null

  it("its stored key starts no order, payment, quote, balance read or finance sync", async () => {
    const t = await checkoutGerai("batasbaru")
    const draft = await readyInv(t)
    const waiting = await held(t)
    await env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', 's', ?1, 1)").bind(t.tenantId).run()
    await restrict(t)
    // Enough for the held order: only the restriction stops the automatic payment.
    await sql(t, "UPDATE mengantar_connections SET synced_balance_idr = 1000000")
    mockLog.length = 0
    const access = { status: 409, code: "KEY_REJECTED", message: expect.stringContaining("Pengaturan › Mengantar") }
    expect(await answer(post(`/shipments/${draft}/dispatch`, t.cookie, {}))).toMatchObject(access)
    expect(await pay(t, waiting)).toMatchObject(access)
    expect(await answer(post("/quotes", t.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none" }))).toMatchObject({ code: "SELLER_RESTRICTED" })
    expect(await t.vault.refreshBalance(t.tenantId)).toMatchObject({ ok: true, value: { balance_note: expect.stringContaining("dibatasi") } })
    expect(await t.vault.receiverScore(t.tenantId, "085712348821")).toEqual({ ok: true, value: { state: "unavailable" } })
    // The cron still asks for this gerai because its D1 copy is behind: the sync levels that copy.
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'connected' WHERE tenant_id = ?").bind(t.tenantId).run()
    await consumeFinanceBatch({ queue: "gx-mengantar-finance-sync", messages: [{ body: { tenant_id: t.tenantId, trigger: "cron" }, ack: () => undefined, retry: () => expect.unreachable() }] } as unknown as MessageBatch<FinanceMessage>, env)
    expect(await env.DB.prepare("SELECT onboarding_state FROM tenant_onboarding WHERE tenant_id = ?").bind(t.tenantId).first("onboarding_state")).toBe("provider_restricted")
    // All that was sent: the held order read back.
    expect(mockLog.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /order"])
    expect(await ship(t, draft)).toMatchObject({ dispatch_state: "draft" })

    // A payment Mengantar accepted earlier still brings its AWB.
    Object.assign(orderOf(waiting), { isPaid: true, cnote_no: "JT9999000557", status: "PENDING PICKUP" })
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { pages: 0, recovery: { paid: 0 } } })
    expect(await ship(t, waiting)).toMatchObject({ dispatch_state: "issued", awb_number: "JT9999000557" })

    await restrict(t, "connected")
    expect(await answer(post(`/shipments/${draft}/dispatch`, t.cookie, {}))).toMatchObject({ state: "issued" })
  })

  it("the AWB of a held order read back for it reaches the D1 index, although nothing else runs in the object", async () => {
    const t = await checkoutGerai("batasindeks")
    const slug = await held(t)
    await restrict(t)
    Object.assign(orderOf(slug), { isPaid: true, cnote_no: "JT9999000558", status: "PENDING PICKUP" })
    await idle(t)
    await t.vault.financeSync(t.tenantId, "cron")
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued" })
    await vi.waitFor(async () => expect(await env.DB.prepare("SELECT awb_number FROM shipment_index WHERE tenant_id = ? AND slug = ?").bind(t.tenantId, slug).first("awb_number")).toBe("JT9999000558"), { timeout: 5_000 })
  })

  it("a payment Mengantar accepted is asked about until its AWB comes: the cron leaves a restricted gerai out", async () => {
    const t = await checkoutGerai("batasresi")
    const slug = await held(t)
    await restrict(t)
    const again = () => followUp(t)
    await idle(t)
    await t.vault.financeSync(t.tenantId, "cron")
    expect(await again()).toBeNull() // held and unpaid: nothing is on its way

    Object.assign(orderOf(slug), { isPaid: true, cnote_no: null, status: "active" })
    await t.vault.financeSync(t.tenantId, "cron")
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "provider_unpaid_hold" })
    const due = (await again())!
    expect(due).toBeGreaterThan(Date.now() + 10 * 60_000)
    expect(await pay(t, slug)).toMatchObject({ status: 409, code: "AWB_PENDING" }) // the button reads it back too
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.getAlarm())).not.toBeNull()

    orderOf(slug).cnote_no = "JT9999000560"
    await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.runTimers(due))
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", awb_number: "JT9999000560" })
    expect(await again()).toBeNull()
    expect(mockSeller.payUnpaidCalls).toBe(0)
  })

  it.each(["key read-back", "rotation timer"])("a restriction found by the %s while a paid order waits for its AWB starts that follow-up", async (by) => {
    const t = await checkoutGerai(by === "rotation timer" ? "batasputar" : "batasbacaulang")
    const slug = await held(t)
    Object.assign(orderOf(slug), { isPaid: true, cnote_no: null, status: "active" })
    await t.vault.financeSync(t.tenantId, "cron")
    expect(await sql(t, "SELECT state FROM dispatch_journal WHERE op = 'pay_unpaid'")).toEqual([{ state: "unknown" }])
    await idle(t)
    if (by === "rotation timer") {
      Object.assign(mockFaults, { regenerate: "timeout_before_apply", apiKey: "timeout" })
      expect(await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })).toMatchObject({ state: "unknown" })
      mockFaults.apiKey = "API_KEY_DISABLED"
      await sql(t, "UPDATE vault_timers SET due_at = 0 WHERE name = 'key_rotation_check'")
      await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.runTimers())
    } else {
      mockFaults.apiKey = "API_KEY_DISABLED"
      expect(await healRejectedKey(env, t.tenantId, Date.now())).toEqual({ state: "restricted", code: "API_KEY_DISABLED" })
    }
    expect(await sql(t, "SELECT onboarding_state AS s FROM mengantar_connections")).toEqual([{ s: "provider_restricted" }])
    const due = await followUp(t)
    expect(due).not.toBeNull()
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.getAlarm())).toBeLessThanOrEqual(due!)
    orderOf(slug).cnote_no = "JT9999000561"
    await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.runTimers(due!))
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", awb_number: "JT9999000561" })
  })

  it("Sinkronkan Sekarang says why balance and mutations were not synced, also when it joins a running sync", async () => {
    const t = await checkoutGerai("batassinkron")
    const slug = await held(t)
    await held(t)
    await restrict(t)
    Object.assign(orderOf(slug), { isPaid: true, cnote_no: "JT9999000559", status: "PENDING PICKUP" })
    mockLog.length = 0
    const why = { status: 409, code: "KEY_REJECTED", message: expect.stringMatching(/dibatasi.*Pengaturan › Mengantar/) }
    const sync = () => answer(post("/finance/sync", t.cookie, {}))
    expect(await sync()).toMatchObject(why)
    expect(mockLog.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /order", "GET /order"])
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued" })

    await sql(t, "UPDATE finance_sync_state SET last_manual_at = NULL")
    const g = pauseAt("getOrder")
    const cron = t.vault.financeSync(t.tenantId, "cron")
    await g.reached()
    const joined = sync()
    await vi.waitFor(async () => expect((await sql<{ m: number | null }>(t, "SELECT last_manual_at AS m FROM finance_sync_state"))[0]!.m).not.toBeNull(), { timeout: 5_000 })
    g.go()
    expect(await joined).toMatchObject(why)
    expect(await cron).toMatchObject({ ok: true })

    // Restricted only after its invoices were read: that sync worked.
    await restrict(t, "connected")
    await sql(t, "UPDATE finance_sync_state SET last_manual_at = NULL")
    const late = pauseAt("getOrder")
    const synced = sync()
    await late.reached()
    await restrict(t)
    late.go()
    expect(await synced).toMatchObject({ status: 200, code: undefined })
  })

  it("an INV reads as being issued from the first lookup on, so a lost answer never looks like a draft", async () => {
    const t = await checkoutGerai("sedangsiap")
    const slug = await readyInv(t)
    let go!: () => void
    mockFaults.addressGate = new Promise<void>((r) => (go = r))
    const state = async () => ((await (await appGet(`/shipments/${slug}`, t.cookie)).json()) as { data: { shipment: { dispatch_state: string } } }).data.shipment.dispatch_state
    expect(await state()).toBe("draft")
    const issuing = answer(post(`/shipments/${slug}/dispatch`, t.cookie, {}))
    await vi.waitFor(() => expect(mockLog.some((c) => c.path === "/address")).toBe(true), { timeout: 5_000 })
    expect(await state()).toBe("issuing_in_flight")
    go()
    expect(await issuing).toMatchObject({ state: "issued" })
    expect(await state()).toBe("issued")
  })

  it("a restriction that lands while an issue is being prepared sends no order", async () => {
    const t = await checkoutGerai("batastengah")
    const slug = await readyInv(t)
    let go!: () => void
    mockFaults.addressGate = new Promise<void>((r) => (go = r))
    const issuing = answer(post(`/shipments/${slug}/dispatch`, t.cookie, {}))
    await vi.waitFor(() => expect(mockLog.some((c) => c.path === "/address")).toBe(true), { timeout: 5_000 })
    await restrict(t)
    go()
    expect(await issuing).toMatchObject({ status: 409, code: "KEY_REJECTED" })
    expect(mockSeller.createCalls).toBe(0)
  })

  it("a new WhatsApp number or an owner's return switch changes no address there; after the reconnect the address is registered with the new contact (F5)", async () => {
    const t = await checkoutGerai("batasalamat")
    const first = await readyInv(t)
    expect(await answer(post(`/shipments/${first}/dispatch`, t.cookie, {}))).toMatchObject({ state: "issued" })
    const address = async () => (await sql<{ a: string | null }>(t, "SELECT mengantar_address_id AS a FROM tenant_outlets WHERE is_default = 1"))[0]!.a
    const old = await address()
    expect(old).not.toBeNull()
    await restrict(t)
    mockLog.length = 0
    expect(await answer(post("/settings/mengantar/return-address/off", t.cookie, {}))).toMatchObject({ status: 409, code: "KEY_REJECTED" })
    expect(await sql(t, "SELECT 1 AS x FROM audit_logs WHERE action = 'mengantar.return_address_off'")).toEqual([])
    const o = (await sql<{ name: string; area: string; street: string }>(t, "SELECT name, mengantar_area_id AS area, street_address AS street FROM tenant_outlets WHERE is_default = 1"))[0]!
    const profile = { name: o.name, whatsapp: "081234560000", openingHours: "08.00–21.00", areaId: o.area, areaLabel: "Dago", street: o.street, postalCode: "40135" }
    expect((await post("/settings/profile", t.cookie, profile)).status).toBe(200)
    expect(mockLog.filter((c) => c.method !== "GET")).toEqual([])
    expect(await address()).toBeNull()

    await restrict(t, "connected")
    const next = await readyInv(t)
    expect(await answer(post(`/shipments/${next}/dispatch`, t.cookie, {}))).toMatchObject({ state: "issued" })
    expect(mockLog.filter((c) => c.path === "/address" && c.method === "POST").map((c) => (c.body as { PICKUP_PIC_PHONE: string }).PICKUP_PIC_PHONE)).toEqual([expect.stringMatching(/81234560000$/)])
    expect(await address()).not.toBe(old)
  })

  it("parcels already at Mengantar are still read, polled and cancelled; an unknown issue is read back but never sent again", async () => {
    const t = await checkoutGerai("batasjalan")
    const issue = async () => {
      const slug = await readyInv(t)
      expect(await answer(post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toMatchObject({ state: "issued" })
      return slug
    }
    const [a, b] = [await issue(), await issue()]
    const lost = await readyInv(t)
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    await post(`/shipments/${lost}/dispatch`, t.cookie, {})
    expect(await ship(t, lost)).toMatchObject({ dispatch_state: "reconciliation_needed" })
    const made = await readyInv(t)
    mockFaults.order = "timeout_after_create"
    mockFaults.readBack = "timeout"
    await post(`/shipments/${made}/dispatch`, t.cookie, {})
    expect(await ship(t, made)).toMatchObject({ dispatch_state: "reconciliation_needed" })
    const created = mockSeller.createCalls
    await restrict(t)
    expect(await t.vault.syncShipmentStatus(t.tenantId, a)).toMatchObject({ ok: true, value: { synced: true } })
    expect(((await (await appGet(`/track?q=${a}`, t.cookie)).json()) as { ok: boolean }).ok).toBe(true)
    expect(await t.vault.pollStatus(t.tenantId)).toMatchObject({ ok: true, value: { polled: 3, failed: 0 } })
    expect(await ship(t, made)).toMatchObject({ dispatch_state: "issued", awb_number: orderOf(made).cnote_no })
    expect(await ship(t, lost)).toMatchObject({ dispatch_state: "reconciliation_needed" })
    expect(mockSeller.createCalls).toBe(created)
    expect(await cancel(t, b)).toMatchObject({ state: "cancelled" })
    // Reconnected: the same request settles it.
    await restrict(t, "connected")
    await t.vault.pollStatus(t.tenantId)
    expect(await ship(t, lost)).toMatchObject({ dispatch_state: "issued" })
  })
})
