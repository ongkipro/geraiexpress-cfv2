// Unknown outcomes that nobody is looking at: the alarm that follows an interrupted request, counter money while a
// cancel is not settled, and a cancel the courier's own scan answers (spec 01 §3, DEC-284).
import { runInDurableObject } from "cloudflare:test"
import { MengantarPublicClient } from "@gx/mengantar-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { recordProviderObservation } from "../../src/do/gerai-vault/status"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appGet, configureWebhook, deliver } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "./helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
type Row = Record<string, SqlStorageValue>
const sql = <R extends Row>(t: T, q: string, ...b: SqlStorageValue[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...b).toArray())
const ship = async (t: T, slug: string) => (await sql(t, "SELECT * FROM shipments WHERE slug = ?", slug))[0]!
const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
const detail = async (t: T, slug: string) => ((await (await appGet(`/shipments/${slug}`, t.cookie)).json()) as { data: { shipment: Row } }).data.shipment
const cancel = async (t: T, slug: string) => (await (await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "pengirim batal" })).json()) as { data?: { state: string }; error?: { code: string } }
const timer = async (t: T, name: string) => (await sql<{ d: number }>(t, "SELECT due_at AS d FROM vault_timers WHERE name = ?", name))[0]?.d ?? null
const alarm = (t: T) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.getAlarm())
/** An alarm is set. While its handler runs, `getAlarm` answers null for a moment. */
const armed = (t: T) => vi.waitFor(async () => expect(await alarm(t)).not.toBeNull(), { timeout: 3_000 })
/** An idle object: nothing queued, no timer, no alarm. */
const idle = (t: T) =>
  runInDurableObject(t.vault, async (_i: GeraiVaultDO, s) => {
    s.storage.sql.exec("DELETE FROM outbox")
    s.storage.sql.exec("DELETE FROM vault_timers")
    await s.storage.deleteAlarm()
  })
const issue = async (t: T) => {
  const slug = await readyInv(t)
  expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
  return slug
}
/** DELETE lost before Mengantar applied it, read-back down: the order is live and the INV says `cancel_unknown`. */
const unknownCancel = async (t: T, slug: string) => {
  mockFaults.deleteOrder = "timeout_before_delete"
  mockFaults.readBack = "timeout"
  expect((await cancel(t, slug)).error?.code).toBe("CANCEL_UNKNOWN")
  expect(await ship(t, slug)).toMatchObject({ dispatch_state: "cancel_unknown" })
}
const held = async (t: T) => {
  mockSeller.balanceIdr = 0
  const slug = await issue(t)
  expect(await ship(t, slug)).toMatchObject({ dispatch_state: "provider_unpaid_hold", awb_number: null })
  return slug
}
const wibNow = () => {
  const d = new Date(Date.now() + 7 * 3600_000).toISOString()
  return `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)} ${d.slice(11, 16)}`
}
/** Mengantar's own view: paid, AWB issued, collected by the courier. */
const courierTook = (slug: string, awb?: string) => Object.assign(orderOf(slug), { ...(awb ? { cnote_no: awb } : {}), isPaid: true, status: "ON DELIVERY", history: [{ date: wibNow(), code: "ON DELIVERY", desc: "Paket diterima di gudang" }] })
const webhook = async (t: T, body: Record<string, unknown>) => {
  const { url } = await configureWebhook(t.cookie)
  expect((await deliver(url, body)).status).toBe(200)
  for (const r of await sql<{ event_key: string }>(t, "SELECT event_key FROM webhook_inbox WHERE state = 'received'")) await t.vault.applyWebhook(t.tenantId, r.event_key)
}

describe("an interrupted request is followed up without anybody opening it", () => {
  const cut = async (t: T, slug: string, state: "issuing_in_flight" | "cancel_in_flight") => {
    // The alarm of the earlier work must be through: a running one would adopt the rewound row itself.
    await vi.waitFor(async () => {
      expect(await sql(t, "SELECT id FROM outbox")).toEqual([])
      expect(await alarm(t)).toBeGreaterThan(Date.now() + 30_000)
    }, { timeout: 5_000 })
    await idle(t)
    await runInDurableObject(t.vault, (i: GeraiVaultDO, s) => {
      s.storage.sql.exec("UPDATE dispatch_journal SET state = 'in_flight' WHERE slug = ? AND op = ?", slug, state === "issuing_in_flight" ? "create_order" : "cancel_order")
      s.storage.sql.exec("UPDATE shipments SET dispatch_state = ?, updated_at = ? WHERE slug = ?", state, Date.now() - 5 * 60_000, slug)
      // What a new object starts with.
      ;(i as unknown as { maybeInFlight: boolean }).maybeInFlight = true
    })
    expect(await alarm(t)).toBeNull()
  }

  it("opening the INV arms the alarm of an object that had none (issue and cancel)", async () => {
    const t = await checkoutGerai("alarmbuka")
    const slug = await issue(t)
    await cut(t, slug, "issuing_in_flight")
    expect(await detail(t, slug)).toMatchObject({ dispatch_state: "reconciliation_needed" })
    expect(await timer(t, "status_poll")).toBeLessThanOrEqual(Date.now() + 60_000)
    await armed(t)
    await cut(t, slug, "cancel_in_flight")
    expect(await detail(t, slug)).toMatchObject({ dispatch_state: "cancel_unknown" })
    expect(await timer(t, "status_poll")).not.toBeNull()
    await armed(t)
  })

  it("a refused cancel of an interrupted issue arms it too", async () => {
    const t = await checkoutGerai("alarmbatal")
    const slug = await issue(t)
    await cut(t, slug, "issuing_in_flight")
    expect((await cancel(t, slug)).error?.code).toBe("DISPATCH_UNRESOLVED")
    await armed(t)
  })

  it("the alarm exists before the request leaves, and that alarm settles the INV when nobody opens it", async () => {
    const t = await checkoutGerai("alarmkirim")
    const slug = await readyInv(t)
    await idle(t)
    const storage = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage)
    const seen: Array<number | null> = []
    const create = MengantarPublicClient.prototype.createOrder
    const spy = vi.spyOn(MengantarPublicClient.prototype, "createOrder").mockImplementation(async function (this: MengantarPublicClient, ...a) {
      seen.push(await storage.getAlarm())
      return create.apply(this, a)
    })
    try {
      expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    } finally {
      spy.mockRestore()
    }
    expect(seen).toEqual([expect.any(Number)])
    await cut(t, slug, "issuing_in_flight")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.runTimers())
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "reconciliation_needed" })
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.runTimers(Date.now() + 61_000))
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued" })
    expect(mockSeller.createCalls).toBe(1)
  })

  it("Cek Resi that brings a new status arms the alarm for the index row", async () => {
    const t = await checkoutGerai("alarmcek")
    const slug = await issue(t)
    courierTook(slug)
    await idle(t)
    expect((await appGet(`/track?q=${slug}`, t.cookie)).status).toBe(200)
    expect(await ship(t, slug)).toMatchObject({ status: "in_transit" })
    await armed(t)
  })
})

describe("counter money and an unsettled issue", () => {
  const listed = async (t: T) => ((await (await appGet("/shipments?tab=belum-dibayar", t.cookie)).json()) as { data: { items: Array<{ slug: string }>; counts: Record<string, number> } }).data
  const unpaidOnBeranda = async (t: T) => ((await (await appGet("/dashboard", t.cookie)).json()) as { data: { data: { actions: { unpaid: number } } } }).data.data.actions.unpaid

  it.each(["issuing_in_flight", "reconciliation_needed"])("%s takes no payment and is not counted as Belum Dibayar; once issued it is", async (state) => {
    const t = await checkoutGerai(`terbit${state.slice(0, 5)}`)
    const slug = await issue(t)
    expect((await listed(t)).items.map((r) => r.slug)).toEqual([slug])
    expect(await unpaidOnBeranda(t)).toBe(1)
    await sql(t, "UPDATE shipments SET dispatch_state = ?, updated_at = ? WHERE slug = ?", state, Date.now(), slug)
    const r = await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${state}`)
    expect(r.status).toBe(409)
    const body = (await r.json()) as { error: { code: string; message: string } }
    expect(body.error.code).toBe("DISPATCH_UNRESOLVED")
    expect(body.error.message).toBe(`Penerbitan resi INV ${slug.toUpperCase()} belum pasti, pembayaran belum dicatat. Tunggu pemeriksaan selesai, lalu catat pembayarannya.`)
    expect(await sql(t, "SELECT id FROM counter_receipts")).toEqual([])
    expect(await listed(t)).toMatchObject({ items: [], counts: { "belum-dibayar": 0 } })
    expect(await unpaidOnBeranda(t)).toBe(0)
    await sql(t, "UPDATE shipments SET dispatch_state = 'issued', updated_at = ? WHERE slug = ?", Date.now(), slug)
    expect(await unpaidOnBeranda(t)).toBe(1)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${state}`)).status).toBe(200)
  })

  it("an INV paid before its issue became unknown keeps its receipt and its place in the cash book", async () => {
    const t = await checkoutGerai("lunasdulu")
    const slug = await readyInv(t)
    const pay = () => post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 100_000 }, "bayar-dulu-0001")
    expect((await pay()).status).toBe(200)
    const book = () => sql<{ event: string; amount_idr: number; method: string }>(t, "SELECT event, amount_idr, method FROM counter_receipts ORDER BY created_at")
    const cash = async () => {
      const res = await appGet("/finance", t.cookie)
      expect(res.status).toBe(200)
      return JSON.stringify(((await res.json()) as { data: unknown }).data)
    }
    const before = { book: await book(), cash: await cash() }
    expect(before.book).toHaveLength(1)
    expect(before.cash).toContain(String(before.book[0]!.amount_idr))
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(503)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "reconciliation_needed", counter_payment_status: "paid", counter_total_paid_idr: before.book[0]!.amount_idr })
    expect(await book()).toEqual(before.book)
    expect(await cash()).toEqual(before.cash)
    // The same press sent again answers with the receipt it made; another key says it is paid, and records nothing.
    expect((await pay()).status).toBe(200)
    const other = await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, "bayar-lagi-0002")
    expect(other.status).toBe(409)
    expect(await other.json()).toMatchObject({ error: { code: "NOT_UNPAID", message: "Kiriman ini sudah lunas." } })
    expect(await book()).toEqual(before.book)
  })
})

describe("counter money and an unsettled cancel", () => {
  it.each(["cancel_in_flight", "cancel_unknown"])("%s takes no payment and is not listed as Belum Dibayar", async (state) => {
    const t = await checkoutGerai(`uang${state.slice(7, 9)}`)
    const slug = await issue(t)
    const listed = async () => ((await (await appGet("/shipments?tab=belum-dibayar", t.cookie)).json()) as { data: { items: Array<{ slug: string }> } }).data.items.map((r) => r.slug)
    expect(await listed()).toEqual([slug])
    await sql(t, "UPDATE shipments SET dispatch_state = ?, updated_at = ? WHERE slug = ?", state, Date.now(), slug)
    const r = await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${state}`)
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ error: { code: "CANCEL_UNRESOLVED" } })
    expect(await sql(t, "SELECT id FROM counter_receipts")).toEqual([])
    expect(await listed()).toEqual([])
  })

  it("an INV already paid while its cancel was unknown is finished without voiding: moved by the courier, or still listed", async () => {
    const t = await checkoutGerai("uanglunas")
    const pay = (slug: string) => post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${slug}`)
    // Older rows: the payment was accepted during the unknown cancel.
    const a = await issue(t)
    await pay(a)
    await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown', status = 'in_transit', provider_status = 'in_transit' WHERE slug = ?", a)
    expect((await cancel(t, a)).error?.code).toBe("CANNOT_CANCEL")
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "issued", counter_payment_status: "paid" })
    const b = await issue(t)
    await pay(b)
    await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown' WHERE slug = ?", b)
    const deletes = mockSeller.deleteCalls
    expect((await cancel(t, b)).error?.code).toBe("CANCEL_NOT_APPLIED")
    expect(await ship(t, b)).toMatchObject({ dispatch_state: "issued", counter_payment_status: "paid" })
    // Deleted at Mengantar: the money is given back first, then the cancel finishes. Never a voided INV with a live receipt.
    const c = await issue(t)
    await pay(c)
    await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown' WHERE slug = ?", c)
    orderOf(c).isDeleted = true
    expect((await cancel(t, c)).error?.code).toBe("VOID_PAYMENT_FIRST")
    expect(await ship(t, c)).toMatchObject({ dispatch_state: "cancel_unknown", counter_payment_status: "paid" })
    expect((await post(`/shipments/${c}/payment`, t.cookie, { op: "void_payment", reason: "kiriman batal" }, "void-c-0001")).status).toBe(200)
    expect((await cancel(t, c)).data?.state).toBe("cancelled")
    expect(await ship(t, c)).toMatchObject({ dispatch_state: "cancelled", counter_total_paid_idr: 0 })
    expect(mockSeller.deleteCalls).toBe(deletes)
  })

  it("a paid INV whose order the courier canceled, or whose last DELETE was refused, is finished by a void and one more press", async () => {
    const t = await checkoutGerai("uangkurir")
    const pay = (slug: string) => post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${slug}`)
    const giveBack = (slug: string) => post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "kiriman batal" }, `void-${slug}`)
    const a = await issue(t)
    await pay(a)
    Object.assign(orderOf(a), { status: "CANCELED", courierCanceledBeforePickup: true })
    await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown', status = 'cancelled', provider_status = 'cancelled' WHERE slug = ?", a)
    // The read-back itself fails: nothing is concluded and nothing is lost.
    mockFaults.readBack = "timeout"
    expect((await cancel(t, a)).error?.code).toBe("CANCEL_UNKNOWN")
    expect((await cancel(t, a)).error?.code).toBe("VOID_PAYMENT_FIRST")
    expect(await ship(t, a)).toMatchObject({ dispatch_state: "cancel_unknown", counter_payment_status: "paid" })
    expect(mockSeller.deleteCalls).toBe(0)
    expect((await giveBack(a)).status).toBe(200)
    expect((await cancel(t, a)).data?.state).toBe("cancelled")
    // The refusal survives a press that only read back: the unlisted order alone never finishes it, DELETE goes out again.
    const b = await issue(t)
    await pay(b)
    await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown' WHERE slug = ?", b)
    await sql(t, "INSERT INTO dispatch_journal (idempotency_key, slug, op, state, error, created_at, updated_at) VALUES ('gx-cancel-lama', ?, 'cancel_order', 'unknown', 'REFUSED', 1, 1)", b)
    orderOf(b).isDeleted = true
    const deletes = mockSeller.deleteCalls
    expect((await cancel(t, b)).error?.code).toBe("VOID_PAYMENT_FIRST")
    expect(mockSeller.deleteCalls).toBe(deletes)
    expect((await giveBack(b)).status).toBe(200)
    expect((await cancel(t, b)).data?.state).toBe("cancelled")
    expect(mockSeller.deleteCalls).toBe(deletes + 1)
    expect(await ship(t, b)).toMatchObject({ counter_payment_status: "voided", counter_total_paid_idr: 0 })
  })

  it("a paid INV keeps VOID_PAYMENT_FIRST for an ordinary cancel", async () => {
    const t = await checkoutGerai("uangbiasa")
    const slug = await issue(t)
    await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, "bayar-biasa-1")
    expect((await cancel(t, slug)).error?.code).toBe("VOID_PAYMENT_FIRST")
  })

  it("the key of a payment that was voided never answers as a recorded payment again", async () => {
    const t = await checkoutGerai("uangulang")
    const slug = await issue(t)
    const pay = (key: string) => post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, key)
    expect((await pay("bayar-k1-0001")).status).toBe(200)
    expect((await pay("bayar-k1-0001")).status).toBe(200) // a lost answer: the first receipt
    await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "salah cara bayar" }, "void-k1-0001")
    const again = await pay("bayar-k1-0001")
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ error: { code: "PAYMENT_VOIDED" } })
    expect((await pay("bayar-k2-0001")).status).toBe(200)
    expect(await ship(t, slug)).toMatchObject({ counter_payment_status: "paid" })
  })
})

describe("cancel_unknown answered by the courier (webhook, poll and manual sync alike)", () => {
  const sources = {
    webhook: async (t: T, slug: string) => {
      await webhook(t, { cnote_no: orderOf(slug).cnote_no, order_id: orderOf(slug).ORDER_ID, status_category: "ON DELIVERY", status: "Dibawa kurir" })
      // Without an AWB the body alone issues nothing: the read-back it asks for does, on the next alarm.
      if (!(await ship(t, slug)).awb_number) await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.runTimers(Date.now() + 1000))
    },
    poll: async (t: T) => void (await t.vault.pollStatus(t.tenantId)),
    sync: async (t: T, slug: string) => expect((await post(`/shipments/${slug}/sync`, t.cookie, {})).status).toBe(200),
  }
  const names = Object.keys(sources) as Array<keyof typeof sources>

  it.each(names)("with an AWB: %s of a moving parcel makes it issued again and closes the cancel", async (via) => {
    const t = await checkoutGerai(`jalan${via}`)
    const slug = await issue(t)
    await unknownCancel(t, slug)
    courierTook(slug)
    await sources[via](t, slug)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", status: "in_transit", provider_status: "in_transit" })
    expect(await sql(t, "SELECT state FROM dispatch_journal WHERE slug = ? AND op = 'cancel_order'", slug)).toEqual([{ state: "failed" }])
    // The parcel is live, so its open bill can be paid.
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${slug}`)).status).toBe(200)
  })

  it.each(names)("without an AWB (held, then paid in Mengantar's own dashboard): %s adopts the AWB", async (via) => {
    const t = await checkoutGerai(`tahan${via}`)
    const slug = await held(t)
    await unknownCancel(t, slug)
    courierTook(slug, "JT9999000777")
    const pays = mockSeller.payUnpaidCalls
    await sources[via](t, slug)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", status: "in_transit", awb_number: "JT9999000777" })
    expect(await sql(t, "SELECT state FROM dispatch_journal WHERE slug = ? AND op = 'cancel_order'", slug)).toEqual([{ state: "failed" }])
    expect(mockSeller.payUnpaidCalls).toBe(pays)
  })

  it("a hub scan proves as much as a status: issued again, and a held one after the read-back it asks for", async () => {
    const t = await checkoutGerai("jalanhub")
    const slug = await issue(t)
    await unknownCancel(t, slug)
    await webhook(t, { cnote_no: orderOf(slug).cnote_no, status_category: "IN WAREHOUSE", status: "Di gudang" })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", status: "in_transit", provider_status: "in_transit" })
    const kept = await held(t)
    await unknownCancel(t, kept)
    Object.assign(orderOf(kept), { cnote_no: "JT9999000780", isPaid: true, status: "IN WAREHOUSE", history: [{ date: wibNow(), code: "IN WAREHOUSE", desc: "Paket di gudang" }] })
    await webhook(t, { order_id: orderOf(kept).ORDER_ID, status_category: "IN WAREHOUSE", status: "Di gudang" })
    // Still waiting, or already read back: on a slow machine the object's own alarm comes before this line. The scan named
    // no resi, so the number below can only come from the read-back.
    expect([["cancel_unknown", null], ["issued", "JT9999000780"]]).toContainEqual(await ship(t, kept).then((s) => [s.dispatch_state, s.awb_number]))
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.runTimers(Date.now() + 1000))
    expect(await ship(t, kept)).toMatchObject({ dispatch_state: "issued", status: "in_transit", awb_number: "JT9999000780" })
  })

  it.each(names)("DEC-284: %s of CANCELED never finishes or drops the cancel", async (via) => {
    const t = await checkoutGerai(`batal${via}`)
    const slug = await issue(t)
    await unknownCancel(t, slug)
    Object.assign(orderOf(slug), { status: "CANCELED", history: [{ date: wibNow(), code: "CANCELED", desc: "Dibatalkan kurir" }] })
    if (via === "webhook") await webhook(t, { cnote_no: orderOf(slug).cnote_no, status_category: "CANCELED", status: "Dibatalkan kurir" })
    else await sources[via](t, slug)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "cancel_unknown", provider_status: "cancelled" })
  })

  it("an INV that reached a final status before this rule existed is still read and issued again", async () => {
    const t = await checkoutGerai("jalantuntas")
    const slug = await issue(t)
    await sql(t, "UPDATE shipments SET dispatch_state = 'cancel_unknown', status = 'delivered', provider_status = 'delivered' WHERE slug = ?", slug)
    Object.assign(orderOf(slug), { status: "DELIVERED", history: [{ date: wibNow(), code: "DELIVERED", desc: "Paket diterima" }] })
    await t.vault.pollStatus(t.tenantId)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", status: "delivered" })
    await sql(t, "UPDATE shipments SET last_polled_at = 1 WHERE slug = ?", slug)
    await t.vault.pollStatus(t.tenantId)
    expect((await ship(t, slug)).last_polled_at).toBe(1) // settled: read no more
  })

  it("a held order that is still unpaid, or paid but not collected, stays an unknown cancel and is never paid from here", async () => {
    const t = await checkoutGerai("tahandiam")
    const slug = await held(t)
    await unknownCancel(t, slug)
    mockSeller.balanceIdr = 1_000_000
    await sql(t, "UPDATE mengantar_connections SET synced_balance_idr = 1000000")
    await t.vault.pollStatus(t.tenantId)
    await t.vault.recoverUnpaid(t.tenantId)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "cancel_unknown", awb_number: null })
    Object.assign(orderOf(slug), { isPaid: true, cnote_no: "JT9999000778", status: "PENDING PICKUP" })
    await t.vault.pollStatus(t.tenantId)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "cancel_unknown" })
    expect(mockSeller.payUnpaidCalls).toBe(0)
  })

  it("pressing Periksa on a held order the courier already moved reads it back, sends no DELETE and adopts the AWB", async () => {
    const t = await checkoutGerai("tahanperiksa")
    const slug = await held(t)
    await unknownCancel(t, slug)
    courierTook(slug, "JT9999000779")
    await sql(t, "UPDATE shipments SET provider_status = 'in_transit', last_provider_event_at = ?, last_provider_rank = 30 WHERE slug = ?", Date.now(), slug)
    const deletes = mockSeller.deleteCalls
    expect((await cancel(t, slug)).error?.code).toBe("CANNOT_CANCEL")
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", status: "in_transit", awb_number: "JT9999000779" })
    expect(mockSeller.deleteCalls).toBe(deletes)
  })

  it("a scan that arrives while the DELETE is running is kept: the unknown answer ends as issued with the scanned status", async () => {
    const t = await checkoutGerai("jalanbalap")
    const slug = await issue(t)
    const storage = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage)
    const spy = vi.spyOn(MengantarPublicClient.prototype, "deleteOrders").mockImplementation(async () => {
      const now = Date.now()
      storage.transactionSync(() => recordProviderObservation(storage.sql, { slug, eventKey: "wh:balap", source: "webhook", rawCategory: "ON DELIVERY", mapped: "in_transit", eventAt: now, eventAtText: null }, now))
      mockFaults.readBack = "timeout"
      throw Object.assign(new Error("timeout"), { ambiguous: true })
    })
    try {
      expect((await cancel(t, slug)).error?.code).toBe("CANNOT_CANCEL")
    } finally {
      spy.mockRestore()
    }
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", status: "in_transit" })
  })
})
