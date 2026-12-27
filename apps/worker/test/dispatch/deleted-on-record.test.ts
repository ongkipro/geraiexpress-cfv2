// An INV whose order number is on record and whose order reads back deleted at Mengantar (DEC-337): the INV is a
// failed one that keeps its number. It takes no payment, no new quote and no second issue; it can only be cancelled.
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "./helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
const sql = <R extends Record<string, SqlStorageValue>>(t: T, q: string, ...b: SqlStorageValue[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...b).toArray())
const ship = async (t: T, slug: string) => (await sql<{ dispatch_state: string; status: string; counter_payment_status: string; mengantar_order_code: string | null; dispatch_error: string | null }>(t, "SELECT dispatch_state, status, counter_payment_status, mengantar_order_code, dispatch_error FROM shipments WHERE slug = ?", slug))[0]!
const refusal = async (r: Promise<Response>) => ((await (await r).json()) as { error?: { code?: string; message?: string } }).error
const code = async (r: Promise<Response>) => (await refusal(r))?.code
const COPY = "Kiriman ini sudah dihapus di Mengantar. Batalkan INV ini, lalu buat kiriman baru."

/** Issued, then unknown again with its order number on record, and the order deleted at Mengantar meanwhile. */
async function deletedOnRecord(t: T, paid: boolean) {
  const slug = await readyInv(t)
  if (paid) expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${slug}`)).status).toBe(200)
  expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
  await sql(t, "UPDATE shipments SET dispatch_state = 'reconciliation_needed', status = 'reconciliation_needed', awb_number = NULL WHERE slug = ?", slug)
  const order = [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
  order.isDeleted = true
  await post(`/shipments/${slug}/reconcile`, t.cookie, {})
  return { slug, order }
}

describe("an order number on record that reads back deleted", () => {
  it("leaves a failed INV that says so and takes no payment, no new quote and no second issue", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("hapustercatat")
    const { slug, order } = await deletedOnRecord(t, false)
    expect(await ship(t, slug)).toEqual({ dispatch_state: "failed", status: "draft", counter_payment_status: "unpaid", mengantar_order_code: order.ORDER_ID, dispatch_error: COPY })
    expect((await sql<{ state: string; error: string }>(t, "SELECT state, error FROM dispatch_journal WHERE slug = ? AND op = 'create_order'", slug))[0]).toEqual({ state: "failed", error: "ORDER_DELETED: deleted at Mengantar" })
    // The cause every surface shows is the stored reason, not "the courier refused".
    const shown = (await (await appGet(`/shipments/${slug}`, t.cookie)).json()) as { data: { cause: string; cause_message: string } }
    expect(shown.data).toMatchObject({ cause: "courier", cause_message: COPY })
    // Each refusal says what happened to this INV: deleted at Mengantar, not refused by the courier.
    const refused = { code: "REFUSED_ORDER_OPEN", message: COPY }
    expect(await refusal(post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar2-${slug}`))).toMatchObject(refused)
    expect(await refusal(post(`/shipments/${slug}/requote`, t.cookie, {}))).toMatchObject(refused)
    expect(await refusal(post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toMatchObject(refused)
    // Its parties and contents are those of the order that existed: not changed any more.
    expect(await refusal(post(`/shipments/${slug}/parties`, t.cookie, { content: "Sepatu anak" }))).toMatchObject(refused)
    expect((await sql<{ c: string }>(t, "SELECT content_declaration_text AS c FROM shipments WHERE slug = ?", slug))[0]!.c).toBe("Pakaian")
    expect(mockSeller.createCalls).toBe(1)
    // Nothing is owed for it, and it waits in Perlu Tindakan.
    const list = async (tab: string) => ((await (await appGet(`/shipments?tab=${tab}`, t.cookie)).json()) as { data: { items: Array<{ slug: string }> } }).data.items.map((r) => r.slug)
    expect(await list("belum-dibayar")).not.toContain(slug)
    expect(await list("kendala")).toContain(slug)
    expect(await list("semua")).toContain(slug)
    // Cancelled without a second order; the read-back of the cancel finds no order either.
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "dihapus di Mengantar" })).status).toBe(200)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "cancelled", counter_payment_status: "voided" })
    expect(mockSeller.createCalls).toBe(1)
  })

  it("a paid one is cancelled after its payment is voided", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("hapuslunas")
    const { slug } = await deletedOnRecord(t, true)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "failed", counter_payment_status: "paid" })
    expect(await code(post(`/shipments/${slug}/cancel`, t.cookie, { reason: "dihapus di Mengantar" }))).toBe("VOID_PAYMENT_FIRST")
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "kiriman dihapus di Mengantar" }, `batal-${slug}`)).status).toBe(200)
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "dihapus di Mengantar" })).status).toBe(200)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "cancelled", counter_payment_status: "voided" })
    const receipts = await sql<{ event: string }>(t, "SELECT event FROM counter_receipts WHERE shipment_slug = ? ORDER BY created_at, rowid", slug)
    expect(receipts.map((r) => r.event)).toEqual(["mark_paid", "void_payment"])
  })

  it("an INV the courier refused keeps its own text, and its parties are not changed either", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("tolakkurirpihak")
    const slug = await readyInv(t)
    mockFaults.order = "courier_refused"
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(422)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "failed" })
    const said = await refusal(post(`/shipments/${slug}/parties`, t.cookie, { content: "Sepatu anak" }))
    expect(said).toMatchObject({ code: "REFUSED_ORDER_OPEN", message: expect.stringContaining("Kurir sudah menolak INV ini") })
    expect((await sql<{ c: string }>(t, "SELECT content_declaration_text AS c FROM shipments WHERE slug = ?", slug))[0]!.c).toBe("Pakaian")
    // A failed INV without an order at Mengantar still takes new parties.
    const plain = await readyInv(t)
    mockFaults.order = "validation_error"
    expect((await post(`/shipments/${plain}/dispatch`, t.cookie, {})).status).toBe(422)
    expect((await post(`/shipments/${plain}/parties`, t.cookie, { content: "Sepatu anak" })).status).toBe(200)
  })
})
