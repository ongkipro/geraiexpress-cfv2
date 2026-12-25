// Independent review of 2026-12-25 (dispatch): a cancel that is still open fences the issue of its INV, a cancel that
// cannot succeed never asks for the payment to be voided, and a batch known as paid stays read-back-only whatever a
// later read-back says (spec 01 §3, spec 09 §3).
import { runInDurableObject } from "cloudflare:test"
import { MengantarPublicClient } from "@gx/mengantar-sdk"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { payVerdict, type PayAttempt, type PayRead } from "../../src/do/gerai-vault/dispatch/cause"
import { hostCache } from "../../src/host/lookup"
import { publicClient } from "../../src/mengantar/factory"
import { mockCreated, mockFaults, mockLog, mockSeller, resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, post, readyInv } from "./helpers"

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
const dispatch = (t: T, slug: string) => answer(post(`/shipments/${slug}/dispatch`, t.cookie, {}))
const cancel = (t: T, slug: string) => answer(post(`/shipments/${slug}/cancel`, t.cookie, { reason: "pengirim batal" }))
const pay = (t: T, slug: string) => answer(post(`/shipments/${slug}/pay-unpaid`, t.cookie, {}))
const issue = async (t: T) => {
  const slug = await readyInv(t)
  expect(await dispatch(t, slug)).toMatchObject({ state: "issued" })
  return slug
}

describe("an open cancel fences the issue (F1)", () => {
  /** The courier refused the order; it still exists at Mengantar. */
  const refused = async (t: T) => {
    const slug = await readyInv(t)
    mockFaults.order = "courier_refused"
    expect(await dispatch(t, slug)).toMatchObject({ code: "PROVIDER_REJECTED" })
    return slug
  }

  it("an issue pressed while the refused order is being cancelled never creates a second order, also when the cancel is refused meanwhile", async () => {
    const t = await checkoutGerai("pagarterbit")
    const slug = await refused(t)
    let go!: () => void
    const gate = new Promise<void>((r) => (go = r))
    let deleting = false
    const real = MengantarPublicClient.prototype.deleteOrders
    vi.spyOn(MengantarPublicClient.prototype, "deleteOrders").mockImplementationOnce(async function (this: MengantarPublicClient, ...a) {
      deleting = true
      await gate
      return real.apply(this, a)
    })
    mockFaults.deleteOrder = "refused"
    const cancelling = cancel(t, slug)
    await vi.waitFor(() => expect(deleting).toBe(true), { timeout: 5_000 })
    // The issue would reach its journal only after the cancel put the INV back to `failed`.
    let open!: () => void
    const turn = new Promise<void>((r) => (open = r))
    let waiting = false
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => {
      ;(i as unknown as { createTurn: () => Promise<() => void> }).createTurn = async () => {
        waiting = true
        await turn
        return () => undefined
      }
    })
    const issuing = dispatch(t, slug)
    await Promise.race([issuing, vi.waitFor(() => expect(waiting).toBe(true), { timeout: 5_000 })])
    go()
    expect(await cancelling).toMatchObject({ status: 409, code: "CANCEL_REFUSED" })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "failed", mengantar_order_code: orderOf(slug).ORDER_ID })
    open()
    expect(await issuing).toMatchObject({ status: 409, code: "CANCEL_UNRESOLVED", message: expect.stringContaining("Pembatalan INV") })
    expect(mockSeller.createCalls).toBe(1)
  })

  it.each(["cancel_in_flight", "cancel_unknown"])("%s refuses the issue at once: no lookup at Mengantar, no use of the issue limit", async (state) => {
    const t = await checkoutGerai(state === "cancel_unknown" ? "pagartaktentu" : "pagarjalan")
    const slug = await issue(t)
    await sql(t, "UPDATE shipments SET dispatch_state = ?, updated_at = ? WHERE slug = ?", state, Date.now(), slug)
    const used = await sql(t, "SELECT count FROM vault_rate WHERE op = 'issue'")
    mockLog.length = 0
    expect(await dispatch(t, slug)).toMatchObject({ status: 409, code: "CANCEL_UNRESOLVED" })
    expect(mockLog).toEqual([])
    expect(await sql(t, "SELECT count FROM vault_rate WHERE op = 'issue'")).toEqual(used)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: state })
  })

  it("an order number that appears while the issue is prepared stops it before the journal", async () => {
    const t = await checkoutGerai("pagarnomor")
    const slug = await readyInv(t)
    await runInDurableObject(t.vault, (i: GeraiVaultDO, s) => {
      const o = i as unknown as { keyForDispatch: (...a: unknown[]) => Promise<unknown> }
      const real = Object.getPrototypeOf(i).keyForDispatch as (...a: unknown[]) => Promise<unknown>
      o.keyForDispatch = async (...a) => {
        s.storage.sql.exec("UPDATE shipments SET dispatch_state = 'failed', mengantar_order_code = 'MGT-LAMA' WHERE slug = ?", slug)
        return real.apply(i, a)
      }
    })
    expect(await dispatch(t, slug)).toMatchObject({ status: 409, code: "REFUSED_ORDER_OPEN" })
    expect(mockSeller.createCalls).toBe(0)
    expect(await sql(t, "SELECT 1 AS x FROM dispatch_journal WHERE slug = ?", slug)).toEqual([])
  })
})

describe("a cancel that cannot succeed keeps the payment (F2)", () => {
  it.each([
    ["handed to the courier", "custody_stage = 'handed_to_courier'", "CANNOT_CANCEL"],
    ["moved by the courier", "provider_status = 'in_transit'", "CANNOT_CANCEL"],
    ["an unknown issue", "dispatch_state = 'reconciliation_needed'", "DISPATCH_UNRESOLVED"],
  ])("paid and %s: says so instead of asking for the void", async (name, set, code) => {
    const t = await checkoutGerai(`bayartetap${name.length}`)
    const slug = await issue(t)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${slug}`)).status).toBe(200)
    await sql(t, `UPDATE shipments SET ${set} WHERE slug = ?`, slug)
    expect(await cancel(t, slug)).toMatchObject({ status: 409, code })
    expect(mockSeller.deleteCalls).toBe(0)
    expect(await ship(t, slug)).toMatchObject({ counter_payment_status: "paid" })
  })

  it("Anteraja in its first 5 minutes, already handed over: the final answer, not `coba lagi`", async () => {
    const t = await checkoutGerai("bayaranteraja")
    const slug = await readyInv(t, { serviceCode: "anteraja", declaredValueIdr: 100_000 })
    expect(await dispatch(t, slug)).toMatchObject({ state: "issued" })
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${slug}`)).status).toBe(200)
    expect(await cancel(t, slug)).toMatchObject({ code: "CANCEL_TOO_EARLY" })
    await sql(t, "UPDATE shipments SET custody_stage = 'handed_to_courier' WHERE slug = ?", slug)
    expect(await cancel(t, slug)).toMatchObject({ code: "CANNOT_CANCEL" })
  })
})

describe("the state table of an open payment (spec 09 §3)", () => {
  // One row per open attempt; what the others of the batch show decides.
  const TABLE: Array<[PayRead[], Record<PayAttempt, ReturnType<typeof payVerdict>>]> = [
    [[], { open: "settled", accepted: "settled", half: "settled" }],
    [["resi"], { open: "settled", accepted: "settled", half: "settled" }],
    [["paid"], { open: "accepted", accepted: "accepted", half: "open" }],
    [["unpaid"], { open: "unpaid", accepted: "accepted", half: "unpaid" }],
    [["unread"], { open: "open", accepted: "accepted", half: "open" }],
    [["cancelling"], { open: "settled", accepted: "accepted", half: "settled" }],
    [["resi", "paid"], { open: "accepted", accepted: "accepted", half: "open" }],
    [["resi", "unpaid"], { open: "accepted", accepted: "accepted", half: "unpaid" }],
    [["resi", "unread"], { open: "accepted", accepted: "accepted", half: "open" }],
    [["paid", "unpaid"], { open: "accepted", accepted: "accepted", half: "open" }],
    [["unpaid", "unread"], { open: "open", accepted: "accepted", half: "open" }],
    [["paid", "unread"], { open: "accepted", accepted: "accepted", half: "open" }],
    [["unpaid", "cancelling"], { open: "unpaid", accepted: "accepted", half: "unpaid" }],
  ]
  it.each(TABLE)("%j", (reads, want) => {
    for (const a of ["open", "accepted", "half"] as const) for (const r of [reads, [...reads].reverse()]) expect(payVerdict(a, r), a).toBe(want[a])
  })
})

describe("a batch known as paid is only read back (F3)", () => {
  const held = async (t: T) => {
    mockSeller.balanceIdr = 0
    const slug = await readyInv(t)
    expect(await dispatch(t, slug)).toMatchObject({ state: "provider_unpaid_hold" })
    mockSeller.balanceIdr = 1_000_000
    return slug
  }
  /** Two held INVs of one Mengantar batch, with a synced balance that would cover an automatic payment. */
  const heldPair = async (t: T) => {
    const a = await held(t)
    const b = await held(t)
    const batch = orderOf(a).batch_id
    await sql(t, "UPDATE shipments SET mengantar_batch_object_id = ? WHERE slug = ?", batch, b)
    orderOf(b).batch_id = batch
    await rich(t)
    return [a, b] as const
  }
  const rich = (t: T) => sql(t, "UPDATE mengantar_connections SET synced_balance_idr = 1000000")
  const PAID = { isPaid: true, cnote_no: null, status: "active" }
  const LAG = { isPaid: false, cnote_no: null, status: "UNPAID" }
  /** The payment's answer is lost and its read-back shows nothing yet: one unknown attempt. */
  const lost = async (t: T, slug: string) => {
    mockFaults.payUnpaid = "timeout"
    expect(await pay(t, slug)).toMatchObject({ status: 409, code: "STILL_UNPAID" })
    expect(mockSeller.payUnpaidCalls).toBe(1)
  }
  /** Clicks and timer runs, long after Mengantar forgot the first key (24 h). */
  const neverPaysAgain = async (t: T, slug: string) => {
    for (let i = 0; i < 2; i++) {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1, created_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
      expect(await pay(t, slug)).toMatchObject({ status: 409, code: "AWB_PENDING" })
    }
    expect(mockSeller.payUnpaidCalls).toBe(1)
    expect((await answer(post(`/shipments/${slug}/dispatch`, t.cookie, {}))).state).toBe("provider_unpaid_hold")
    expect(await cause(t, slug)).toBe("awb_pending")
  }
  const cause = async (t: T, slug: string) => {
    const r = await t.vault.dispatchShipment(t.tenantId, slug, "u")
    return r.ok ? r.value.cause : null
  }

  it("a click reads one INV with its AWB while the other lags: cancelling the first never frees the batch", async () => {
    const t = await checkoutGerai("lunaspasangan")
    const [a, b] = await heldPair(t)
    await lost(t, a)
    Object.assign(orderOf(a), { isPaid: true, cnote_no: "JT9999001001", status: "PENDING PICKUP" })
    expect(await pay(t, a)).toMatchObject({ state: "issued" })
    expect(await cause(t, b)).toBe("awb_pending")
    expect(await cancel(t, a)).toMatchObject({ state: "cancelled" })
    await neverPaysAgain(t, b)
  })

  it("a click through the lagging INV reads the AWB of the other: the batch stays fenced", async () => {
    const t = await checkoutGerai("lunassebelah")
    const [a, b] = await heldPair(t)
    await lost(t, b)
    Object.assign(orderOf(a), { isPaid: true, cnote_no: "JT9999001002", status: "PENDING PICKUP" })
    expect(await pay(t, b)).toMatchObject({ status: 409, code: "AWB_PENDING" })
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
    await neverPaysAgain(t, b)
  })

  it("the timer reads one INV with its AWB while the other lags: the next run does not close the attempt", async () => {
    const t = await checkoutGerai("lunastimer")
    const [a, b] = await heldPair(t)
    await lost(t, b)
    Object.assign(orderOf(a), { isPaid: true, cnote_no: "JT9999001003", status: "PENDING PICKUP" })
    await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
    await t.vault.recoverUnpaid(t.tenantId)
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
    await neverPaysAgain(t, b)
  })

  it.each([["click", "klik"], ["timer", "jam"], ["refused cancel", "batal"]])("`isPaid` without an AWB seen once by a %s is remembered when the next view lags", async (by, slugPart) => {
    const t = await checkoutGerai(`lunasingat${slugPart}`)
    const slug = await held(t)
    await rich(t)
    await lost(t, slug)
    Object.assign(orderOf(slug), PAID)
    if (by === "click") expect(await pay(t, slug)).toMatchObject({ code: "AWB_PENDING" })
    else if (by === "timer") {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
    } else {
      mockFaults.deleteOrder = "refused"
      expect(await cancel(t, slug)).toMatchObject({ code: "CANCEL_REFUSED" })
    }
    expect(await cause(t, slug)).toBe("awb_pending")
    Object.assign(orderOf(slug), LAG)
    await neverPaysAgain(t, slug)
  })

  it.each(["held", "cancel_unknown"])("`isPaid` without an AWB seen on the other INV (%s) counts for the whole batch", async (state) => {
    const t = await checkoutGerai(`lunasrekan${state.length}`)
    const [a, b] = await heldPair(t)
    await lost(t, a)
    Object.assign(orderOf(a), PAID)
    await sql(t, "UPDATE shipments SET dispatch_state = ? WHERE slug = ?", state === "held" ? "provider_unpaid_hold" : state, a)
    if (state === "held") expect(await pay(t, b)).toMatchObject({ code: "AWB_PENDING" })
    else {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
    }
    Object.assign(orderOf(a), LAG)
    await neverPaysAgain(t, b)
  })

  it("a refused cancel that reads the AWB of one INV fences the rest of its batch", async () => {
    const t = await checkoutGerai("lunasbatal")
    const [a, b] = await heldPair(t)
    await lost(t, b)
    Object.assign(orderOf(a), { isPaid: true, cnote_no: "JT9999001004", status: "PENDING PICKUP" })
    mockFaults.deleteOrder = "refused"
    expect(await cancel(t, a)).toMatchObject({ code: "CANCEL_REFUSED" })
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
    await neverPaysAgain(t, b)
  })

  it("a poll that finds the AWB of a moving INV whose cancel is unknown fences the rest of its batch", async () => {
    const t = await checkoutGerai("lunaspoll")
    const [a, b] = await heldPair(t)
    await lost(t, b)
    await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown' WHERE slug = ?", a)
    const wib = new Date(Date.now() + 7 * 3600_000).toISOString()
    const date = `${wib.slice(8, 10)}-${wib.slice(5, 7)}-${wib.slice(0, 4)} ${wib.slice(11, 16)}`
    Object.assign(orderOf(a), { isPaid: true, cnote_no: "JT9999001006", status: "ON DELIVERY", statusCategory: "ON DELIVERY", history: [{ date, code: "ON DELIVERY", desc: "Dibawa kurir" }] })
    await t.vault.pollStatus(t.tenantId)
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
    await neverPaysAgain(t, b)
  })

  it("paid evidence a poll records while the payment still runs is kept when its answer is lost", async () => {
    const t = await checkoutGerai("lunasbalapan")
    const [, b] = await heldPair(t)
    // The poll runs inside the same object, so the mark is written there while the call is out.
    let storage!: DurableObjectStorage
    let marked = 0
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => void (storage = st.storage))
    vi.spyOn(MengantarPublicClient.prototype, "payUnpaid").mockImplementationOnce(async () => {
      mockSeller.payUnpaidCalls++
      marked = storage.sql.exec("UPDATE dispatch_journal SET result_json = '{\"accepted\":true}' WHERE op = 'pay_unpaid' AND state = 'in_flight'").rowsWritten
      throw Object.assign(new Error("timeout"), { ambiguous: true })
    })
    expect((await pay(t, b)).status).toBe(409)
    expect(marked).toBeGreaterThan(0)
    await neverPaysAgain(t, b)
  })

  it("a run Mengantar reports as failed midway proves nothing for the rest: once read back unpaid, it is paid again", async () => {
    const t = await checkoutGerai("lunasseparuh")
    const [a, b] = await heldPair(t)
    // Only A belongs to the batch at Mengantar while the run fails; its AWB is not there yet.
    const batch = orderOf(a).batch_id
    orderOf(b).batch_id = "other-batch"
    mockFaults.payUnpaid = "failed_after_pay"
    const real = MengantarPublicClient.prototype.payUnpaid
    vi.spyOn(MengantarPublicClient.prototype, "payUnpaid").mockImplementationOnce(async function (this: MengantarPublicClient, ...x) {
      try {
        return await real.apply(this, x)
      } finally {
        Object.assign(orderOf(a), PAID)
      }
    })
    expect((await pay(t, b)).status).toBe(409)
    orderOf(b).batch_id = batch
    Object.assign(orderOf(a), { cnote_no: "JT9999001005", status: "PENDING PICKUP" })
    for (let i = 0; i < 3; i++) {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
    }
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
    expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })
    expect(mockSeller.payUnpaidCalls).toBe(2)
  })

  /** The run stops midway: A is paid, B is not and cannot be read at that moment. One open attempt, journaled on A. */
  const halfway = async (t: T) => {
    const [a, b] = await heldPair(t)
    const { batch_id, ORDER_ID } = orderOf(b)
    orderOf(b).batch_id = "other-batch"
    mockFaults.payUnpaid = "failed_after_pay"
    mockFaults.readBackFailFor = new Set([ORDER_ID])
    expect(await pay(t, a)).toMatchObject({ state: "issued" })
    orderOf(b).batch_id = batch_id
    delete mockFaults.readBackFailFor
    expect(await cause(t, b)).toBe("unknown")
    return [a, b] as const
  }

  it("a run that failed midway through the paid INV: the timer pays the other one once it reads back unpaid", async () => {
    const t = await checkoutGerai("lunasseparuhjam")
    const [, b] = await halfway(t)
    await rich(t)
    for (let i = 0; i < 2; i++) {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
    }
    expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })
    expect(mockSeller.payUnpaidCalls).toBe(2)
  })

  it("a run that failed midway, then a click on the unpaid INV: never told that its payment was received, and it can be paid again", async () => {
    const t = await checkoutGerai("lunasseparuhklik")
    const [, b] = await halfway(t)
    expect(await pay(t, b)).toMatchObject({ code: "STILL_UNPAID" })
    // The click was the clean read-back: B waits for a payment again, not for an answer.
    expect(await cause(t, b)).toBe("balance")
    expect(mockSeller.payUnpaidCalls).toBe(1)
    await t.vault.recoverUnpaid(t.tenantId)
    expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })
    expect(mockSeller.payUnpaidCalls).toBe(2)
  })

  it.each([["klik", 1], ["jam", 0]])("a read-back of a half-paid batch that crashed keeps the meaning of that run (%s): the unpaid INV is paid later", async (name, clicks) => {
    const t = await checkoutGerai(`lunasseparuhputus${name}`)
    const [a, b] = await heldPair(t)
    const batch = orderOf(a).batch_id
    orderOf(b).batch_id = "other-batch"
    mockFaults.payUnpaid = "failed_after_pay"
    mockFaults.readBackFailFor = new Set([orderOf(a).ORDER_ID, orderOf(b).ORDER_ID])
    expect(await pay(t, a)).toMatchObject({ code: "STILL_UNPAID" })
    // The isolate dies while the click on B reads back: the row it wrote before that is all that is left of it.
    let die!: () => void
    const dead = new Promise<void>((r) => (die = r))
    const hang = vi.spyOn(MengantarPublicClient.prototype, "getOrder").mockImplementation(async () => {
      await dead
      throw new Error("never answered")
    })
    const click = pay(t, b)
    await vi.waitFor(() => expect(hang).toHaveBeenCalled())
    const journal = () => sql<{ k: string; r: string }>(t, "SELECT idempotency_key AS k, request_json AS r FROM dispatch_journal WHERE op = 'pay_unpaid' AND state IN ('in_flight','unknown') ORDER BY created_at, rowid")
    const left = await journal()
    expect(left).toHaveLength(2)
    die()
    await click
    hang.mockRestore()
    await sql(t, "UPDATE dispatch_journal SET state = 'in_flight', error = NULL, result_json = NULL, request_json = ? WHERE idempotency_key = ?", left[1]!.r, left[1]!.k)
    delete mockFaults.readBackFailFor
    orderOf(b).batch_id = batch
    if (clicks) {
      expect(await pay(t, a)).toMatchObject({ state: "issued" })
      expect(await pay(t, b)).toMatchObject({ state: "issued" })
    } else {
      await rich(t)
      for (let i = 0; i < 2; i++) {
        await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
        await t.vault.recoverUnpaid(t.tenantId)
      }
      expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
      expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })
    }
    expect(mockSeller.payUnpaidCalls).toBe(2)
    expect(await journal()).toEqual([])
  })

  it("the later read-back of a run that failed midway keeps its meaning when it finds the AWB", async () => {
    const t = await checkoutGerai("lunasseparuhawb")
    const [a, b] = await heldPair(t)
    orderOf(b).batch_id = "other-batch"
    mockFaults.payUnpaid = "failed_after_pay"
    mockFaults.readBackFailFor = new Set([orderOf(a).ORDER_ID, orderOf(b).ORDER_ID])
    expect(await pay(t, a)).toMatchObject({ code: "STILL_UNPAID" })
    // A reads back with its AWB, B still does not answer.
    mockFaults.readBackFailFor = new Set([orderOf(b).ORDER_ID])
    expect(await pay(t, a)).toMatchObject({ state: "issued" })
    expect(await cause(t, b)).toBe("unknown")
    delete mockFaults.readBackFailFor
    orderOf(b).batch_id = orderOf(a).batch_id
    for (let i = 0; i < 2; i++) {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
    }
    expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })
    expect(mockSeller.payUnpaidCalls).toBe(2)
  })

  it.each([["klik", 1], ["jam", 0]])("a run that failed midway, clicked on the INV that is paid without a resi (%s): the unpaid one waits only for that resi", async (name, clicks) => {
    const t = await checkoutGerai(`lunasseparuhpaid${name}`)
    const [a, b] = await heldPair(t)
    const batch = orderOf(a).batch_id
    orderOf(b).batch_id = "other-batch"
    mockFaults.payUnpaid = "failed_after_pay"
    const real = MengantarPublicClient.prototype.payUnpaid
    vi.spyOn(MengantarPublicClient.prototype, "payUnpaid").mockImplementationOnce(async function (this: MengantarPublicClient, ...x) {
      try {
        return await real.apply(this, x)
      } finally {
        Object.assign(orderOf(a), PAID)
      }
    })
    expect(await pay(t, a)).toMatchObject({ status: 409, code: "AWB_PENDING" })
    orderOf(b).batch_id = batch
    const timer = async () => {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
    }
    // While the resi of A is missing, nothing is sent; B is never told that it was paid.
    await timer()
    if (clicks) expect(await pay(t, b)).toMatchObject({ code: "STILL_UNPAID" })
    expect(await cause(t, b)).toBe("unknown")
    expect(mockSeller.payUnpaidCalls).toBe(1)
    Object.assign(orderOf(a), { cnote_no: "JT9999001010", status: "PENDING PICKUP" })
    if (clicks) {
      expect(await pay(t, a)).toMatchObject({ state: "issued" })
      expect(await pay(t, b)).toMatchObject({ state: "issued" })
    } else {
      await timer()
      expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
      expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })
    }
    expect(mockSeller.payUnpaidCalls).toBe(2)
  })

  // The read-back right after the failed run lags for A too, so that attempt closes as unpaid; A shows up paid later.
  it.each([
    ["no other call in between", "biasa", null, "issued"],
    ["a refused payment in between", "saldo", "live_low_balance", "issued"],
    ["a payment whose answer was lost in between", "putus", "timeout", "provider_unpaid_hold"],
  ] as const)("a run that failed midway, closed while the view lagged, %s: the late resi of A speaks for B only when a later payment may have paid it", async (_as, name, fault, end) => {
    const t = await checkoutGerai(`lunasseparuhtelat${name}`)
    const [a, b] = await heldPair(t)
    mockFaults.payUnpaid = "failed_before_pay"
    expect(await pay(t, a)).toMatchObject({ status: 402, code: "PAY_UNPAID_FAILED" })
    if (fault) {
      mockFaults.payUnpaid = fault
      expect((await pay(t, b)).code).toBe(fault === "timeout" ? "STILL_UNPAID" : "INSUFFICIENT_BALANCE")
      if (fault === "timeout") expect(await pay(t, b)).toMatchObject({ code: "STILL_UNPAID" })
    }
    const calls = mockSeller.payUnpaidCalls
    // Paid without a resi first: B waits, and is never told that its payment was received by that run.
    Object.assign(orderOf(a), PAID)
    const timer = async () => {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
      await rich(t)
      await t.vault.recoverUnpaid(t.tenantId)
    }
    await timer()
    expect(await cause(t, b)).toBe(fault === "timeout" ? "awb_pending" : "unknown")
    expect(await pay(t, b)).toMatchObject({ code: fault === "timeout" ? "AWB_PENDING" : "STILL_UNPAID" })
    expect(mockSeller.payUnpaidCalls).toBe(calls)
    Object.assign(orderOf(a), { cnote_no: "JT9999001014", status: "PENDING PICKUP" })
    await timer()
    await timer()
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
    expect(await ship(t, b)).toMatchObject({ dispatch_state: end })
    expect(mockSeller.payUnpaidCalls).toBe(calls + (end === "issued" ? 1 : 0))
    if (end !== "issued") expect(await cancel(t, b)).toMatchObject({ state: "cancelled" })
  })

  /** Paid in Mengantar's own dashboard: no attempt of ours is open, and the view of B lags. */
  it.each([
    ["timer", "jam"],
    ["refused cancel", "batal"],
    ["poll", "poll"],
  ])("a batch paid outside: a %s that reads the AWB of one INV fences the other", async (by, name) => {
    const t = await checkoutGerai(`lunasluar${name}`)
    const [a, b] = await heldPair(t)
    const wib = new Date(Date.now() + 7 * 3600_000).toISOString()
    const date = `${wib.slice(8, 10)}-${wib.slice(5, 7)}-${wib.slice(0, 4)} ${wib.slice(11, 16)}`
    Object.assign(orderOf(a), { isPaid: true, cnote_no: "JT9999001011", status: "PENDING PICKUP" })
    if (by === "timer") await t.vault.recoverUnpaid(t.tenantId)
    else if (by === "refused cancel") {
      mockFaults.deleteOrder = "refused"
      expect(await cancel(t, a)).toMatchObject({ code: "CANCEL_REFUSED" })
    } else {
      await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown' WHERE slug = ?", a)
      Object.assign(orderOf(a), { status: "ON DELIVERY", statusCategory: "ON DELIVERY", history: [{ date, code: "ON DELIVERY", desc: "Dibawa kurir" }] })
      await t.vault.pollStatus(t.tenantId)
    }
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
    expect(await cause(t, b)).toBe("awb_pending")
    for (let i = 0; i < 2; i++) {
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1, created_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
      expect(await pay(t, b)).toMatchObject({ status: 409, code: "AWB_PENDING" })
    }
    expect(mockSeller.payUnpaidCalls).toBe(0)
    // Its own resi ends the wait, and so does Batalkan.
    if (by === "timer") {
      Object.assign(orderOf(b), { isPaid: true, cnote_no: "JT9999001012", status: "PENDING PICKUP" })
      await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
      await t.vault.recoverUnpaid(t.tenantId)
      expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued" })
      expect(await sql(t, "SELECT slug FROM dispatch_journal WHERE op = 'pay_unpaid' AND state IN ('in_flight','unknown')")).toEqual([])
    } else expect(await cancel(t, b)).toMatchObject({ state: "cancelled" })
  })

  it.each([["poll", "baca"], ["restore check", "pulih"]])("`isPaid` without an AWB seen by a %s, with no attempt open, fences the batch", async (by, name) => {
    const t = await checkoutGerai(`lunaslihat${name}`)
    const [a, b] = await heldPair(t)
    Object.assign(orderOf(a), PAID)
    if (by === "poll") {
      await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown' WHERE slug = ?", a)
      await t.vault.pollStatus(t.tenantId)
    } else {
      await runInDurableObject(t.vault, async (i: GeraiVaultDO) => {
        const o = i as unknown as { env: Parameters<typeof publicClient>[0]; sellerKey: (t: string) => Promise<{ key: string }>; readBackAfterRestore: (c: ReturnType<typeof publicClient>, slug: string, now: number) => Promise<unknown> }
        await o.readBackAfterRestore(publicClient(o.env, (await o.sellerKey(t.tenantId)).key, t.tenantId), a, Date.now())
      })
    }
    Object.assign(orderOf(a), LAG)
    expect(await cause(t, b)).toBe("awb_pending")
    await t.vault.recoverUnpaid(t.tenantId)
    expect(await pay(t, b)).toMatchObject({ status: 409, code: "AWB_PENDING" })
    expect(mockSeller.payUnpaidCalls).toBe(0)
  })

  it("an accepted payment is remembered while the only INV left has an unknown cancel", async () => {
    const t = await checkoutGerai("lunasbatalragu")
    const [a, b] = await heldPair(t)
    await lost(t, a)
    await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown' WHERE slug = ?", b)
    Object.assign(orderOf(a), { isPaid: true, cnote_no: "JT9999001013", status: "PENDING PICKUP" })
    expect(await pay(t, a)).toMatchObject({ state: "issued" })
    await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
    await t.vault.recoverUnpaid(t.tenantId)
    await sql(t, "UPDATE shipments SET dispatch_state = 'provider_unpaid_hold' WHERE slug = ?", b)
    await neverPaysAgain(t, b)
  })

  it.each([["readable", false], ["unreadable", true]])("the AWB of a COD INV proves no payment: the Non-COD one (%s) is not marked as paid", async (name, unread) => {
    const t = await checkoutGerai(`lunascod${name}`)
    const [a, b] = await heldPair(t)
    await lost(t, b)
    await sql(t, "UPDATE shipments SET cod_fee_mode = 'buyer_bears_fee' WHERE slug = ?", a)
    Object.assign(orderOf(a), { cnote_no: "JT9999001007", status: "PENDING PICKUP" })
    if (unread) mockFaults.readBackFailFor = new Set([orderOf(b).ORDER_ID])
    await sql(t, "UPDATE dispatch_journal SET updated_at = 1 WHERE op = 'pay_unpaid'")
    await sql(t, "UPDATE mengantar_connections SET synced_balance_idr = 0")
    await t.vault.recoverUnpaid(t.tenantId)
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued" })
    expect(await cause(t, b)).toBe(unread ? "unknown" : "balance")
    expect(mockSeller.payUnpaidCalls).toBe(1)
  })
})
