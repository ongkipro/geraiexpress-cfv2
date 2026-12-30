// The owner's way out of an unknown issue (TASK-836, DEC-338, spec 09 §5.3): what Seller Web shows is checked against
// Mengantar before anything changes, every attempt is audited, and an INV released without an order can only be
// cancelled: nothing is ever sent for it again.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { RELEASED_COPY } from "../../src/do/gerai-vault/dispatch"
import { wibDay } from "@gx/domain/period"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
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

const MIN = 60_000
type T = Awaited<ReturnType<typeof checkoutGerai>>
type Json = { data?: { outcome: string; state: string; awb: string | null; message: string; replayed: boolean }; error?: { code: string; message: string; field_errors?: Record<string, string> } }
const sql = <R extends Record<string, SqlStorageValue>>(t: T, q: string, ...b: SqlStorageValue[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...b).toArray())
const ship = async (t: T, slug: string) => (await sql<{ dispatch_state: string; awb_number: string | null; mengantar_order_code: string | null; dispatch_error: string | null; counter_payment_status: string }>(t, "SELECT dispatch_state, awb_number, mengantar_order_code, dispatch_error, counter_payment_status FROM shipments WHERE slug = ?", slug))[0]!
const journal = (t: T, slug: string) => sql<{ state: string; error: string | null }>(t, "SELECT state, error FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY rowid", slug)
const audits = async (t: T) => (await sql<{ actor_id: string; m: string }>(t, "SELECT actor_id, metadata_json AS m FROM audit_logs WHERE action = 'shipment.release' ORDER BY at, rowid")).map((r) => ({ actor: r.actor_id, ...(JSON.parse(r.m) as { slug: string; action: string; key: string; orderId?: string; reads: string[]; outcome: string; changed: number }) }))
const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
let n = 0
const key = () => `lepas-${String(++n).padStart(4, "0")}-${crypto.randomUUID().slice(0, 8)}`
const release = async (t: T, slug: string, body: Record<string, unknown>, k = key(), cookie = t.cookie) => {
  const r = await post(`/shipments/${slug}/release`, cookie, body, k)
  return { status: r.status, ...((await r.json()) as Json) }
}
const refusal = async (r: Promise<Response>) => ((await (await r).json()) as { error?: { code?: string; message?: string } }).error
/** The create and every resend of its key are this old. */
const aged = (t: T, slug: string, ms = 20 * MIN) => sql(t, "UPDATE dispatch_journal SET created_at = ?1, updated_at = ?1 WHERE slug = ?2 AND op = 'create_order'", Date.now() - ms, slug)

/** An INV whose create got no answer and whose first read-back got none either; `created` = the order exists at Mengantar. */
async function stuck(t: T, created: boolean, opts: { paid?: boolean; old?: boolean } = {}) {
  const slug = await readyInv(t)
  if (opts.paid) expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 100_000 }, `bayar-${slug}`)).status).toBe(200)
  mockFaults.order = created ? "timeout_after_create" : "timeout_before_create"
  mockFaults.readBack = "timeout"
  expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(503)
  mockFaults.order = undefined
  expect((await ship(t, slug)).dispatch_state).toBe("reconciliation_needed")
  if (opts.old !== false) await aged(t, slug)
  return slug
}
/** Counts what reaches Mengantar from here on; `search` answers the search by receiver name. */
async function watch(t: T, search?: () => Response) {
  const seen = { posts: 0, searches: 0, reads: 0 }
  untap = await tapPublicApi(t.vault, (url, init, forward) => {
    if (!url.pathname.endsWith("/order")) return forward()
    if (init?.method === "POST") seen.posts++
    else if (url.searchParams.has("keyword")) {
      seen.searches++
      if (search) return search()
    } else seen.reads++
    return forward()
  })
  return seen
}
const cashier = async (t: T, email: string) => {
  const k = await appUser(email)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
    env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
  ])
  return k.cookie
}

describe("who may settle an unknown issue by hand, and when", () => {
  it("not the cashier: refused, nothing read, and the detail offers it to the owner only", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepaskasir")
    const slug = await stuck(t, false)
    const kasir = await cashier(t, "kasir.lepas@contoh.test")
    const seen = await watch(t)
    for (const body of [{ action: "no_order", confirm: slug }, { action: "order_exists", orderId: "MGT-00000001" }]) expect((await release(t, slug, body, key(), kasir)).status).toBe(403)
    // The vault refuses the role too, whoever calls it.
    const direct = await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.releaseUnknownIssue(t.tenantId, { slug, action: "no_order", confirm: slug, idempotencyKey: key(), actorId: "u-kasir", role: "cashier" }))
    expect(direct).toMatchObject({ ok: false, error: { status: 403, code: "FORBIDDEN" } })
    expect(seen).toEqual({ posts: 0, searches: 0, reads: 0 })
    expect((await ship(t, slug)).dispatch_state).toBe("reconciliation_needed")
    const opens = async (cookie: string) => ((await (await appGet(`/shipments/${slug}`, cookie)).json()) as { data: { release_opens_at: number | null } }).data.release_opens_at
    expect(await opens(kasir)).toBeNull()
    expect(await opens(t.cookie)).toBeLessThanOrEqual(Date.now())
  })

  it("not before the create, and the last resend of its key, are 15 minutes old", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasdini")
    const slug = await stuck(t, false, { old: false })
    const seen = await watch(t)
    const early = await release(t, slug, { action: "no_order", confirm: slug })
    expect(early).toMatchObject({ status: 409, error: { code: "RELEASE_TOO_EARLY" } })
    expect(early.error!.message).toMatch(/^Permintaan terakhir ke Mengantar masih bisa dijawab\. Coba lagi pukul \d\d\.\d\d WIB\.$/)
    // An old create whose key was sent again a minute ago: an order that resend made may not be listed yet.
    await sql(t, "UPDATE dispatch_journal SET created_at = ?, updated_at = ? WHERE slug = ?", Date.now() - 5 * 60 * MIN, Date.now() - MIN, slug)
    expect((await release(t, slug, { action: "order_exists", orderId: "MGT-00000001" })).error?.code).toBe("RELEASE_TOO_EARLY")
    expect(seen).toEqual({ posts: 0, searches: 0, reads: 0 })
    // `Periksa Status ke Mengantar` sends the key again: the wait starts over.
    await aged(t, slug)
    untap = (await untap?.(), null)
    const resent = await watch(t, () => Response.json({ success: true, data: [], nextCursor: null }))
    mockFaults.order = "rate_limited"
    await post(`/shipments/${slug}/reconcile`, t.cookie, {})
    mockFaults.order = undefined
    expect(resent.posts).toBe(1)
    expect((await release(t, slug, { action: "no_order", confirm: slug })).error?.code).toBe("RELEASE_TOO_EARLY")
    expect((await ship(t, slug)).dispatch_state).toBe("reconciliation_needed")
    expect((await audits(t)).map((a) => [a.outcome, a.changed])).toEqual([["RELEASE_TOO_EARLY", 0], ["RELEASE_TOO_EARLY", 0], ["RELEASE_TOO_EARLY", 0]])
  })

  it.each(["draft", "issuing_in_flight", "issued", "failed"])("not an INV that is %s", { timeout: 30_000 }, async (state) => {
    const t = await checkoutGerai(`lepasbukan${state.slice(0, 6).replace(/_/g, "")}`)
    const slug = await stuck(t, false)
    await sql(t, "UPDATE shipments SET dispatch_state = ? WHERE slug = ?", state, slug)
    expect(await release(t, slug, { action: "no_order", confirm: slug })).toMatchObject({ status: 409, error: { code: "NOT_UNKNOWN" } })
    expect((await ship(t, slug)).dispatch_state).toBe(state)
  })
})

describe("the order exists at Mengantar: the typed number is read before it counts", () => {
  it("listed, not deleted and marked with this INV: recorded as a read-back records it, with one audit row", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasada")
    const slug = await stuck(t, true)
    const order = orderOf(slug)
    const seen = await watch(t)
    const r = await release(t, slug, { action: "order_exists", orderId: ` ${order.ORDER_ID} ` })
    expect(r).toMatchObject({ status: 200, data: { outcome: "recorded", state: "issued", awb: order.cnote_no, replayed: false } })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", awb_number: order.cnote_no, mengantar_order_code: order.ORDER_ID })
    expect(await journal(t, slug)).toEqual([{ state: "done", error: expect.anything() }])
    expect(seen).toEqual({ posts: 0, searches: 0, reads: 1 })
    expect(await audits(t)).toEqual([expect.objectContaining({ actor: t.userId, slug, action: "order_exists", orderId: order.ORDER_ID, reads: ["read_order:listed"], outcome: "recorded", changed: 1 })])
    expect(mockSeller.createCalls).toBe(1)
  })

  it("the order of another INV, a number Mengantar does not list, and a read without an answer change nothing", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasbukanmilik")
    const other = await readyInv(t)
    expect((await post(`/shipments/${other}/dispatch`, t.cookie, {})).status).toBe(200)
    const slug = await stuck(t, true)
    const own = orderOf(slug)
    expect(await release(t, slug, { action: "order_exists", orderId: orderOf(other).ORDER_ID })).toMatchObject({ status: 409, error: { code: "ORDER_OF_OTHER_INV", message: `Order itu bukan milik INV ${slug.toUpperCase()}; tidak ada yang diubah. Cari order yang kolom tanda tujuannya ${slug.toUpperCase()}.` } })
    expect(await release(t, slug, { action: "order_exists", orderId: "MGT-00000000" })).toMatchObject({ status: 409, error: { code: "ORDER_NOT_LISTED" } })
    expect(await release(t, slug, { action: "order_exists", orderId: "x" })).toMatchObject({ status: 422, error: { code: "ORDER_ID_INVALID" } })
    mockFaults.readBackFailFor = new Set([own.ORDER_ID])
    expect(await release(t, slug, { action: "order_exists", orderId: own.ORDER_ID })).toMatchObject({ status: 503, error: { code: "RELEASE_NO_ANSWER", message: "Mengantar belum menjawab, jadi tidak ada yang diubah. Coba lagi sebentar lagi." } })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "reconciliation_needed", mengantar_order_code: null })
    expect(await journal(t, slug)).toEqual([{ state: "unknown", error: expect.anything() }])
    expect((await audits(t)).map((a) => [a.outcome, a.reads, a.changed])).toEqual([
      ["ORDER_OF_OTHER_INV", ["read_order:other_inv"], 0],
      ["ORDER_NOT_LISTED", ["read_order:not_listed"], 0],
      ["ORDER_ID_INVALID", [], 0],
      ["RELEASE_NO_ANSWER", ["read_order:no_answer"], 0],
    ])
  })

  it("listed as deleted: the INV fails with that number kept and can only be cancelled", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepashapus")
    const slug = await stuck(t, true)
    const order = orderOf(slug)
    order.isDeleted = true
    const r = await release(t, slug, { action: "order_exists", orderId: order.ORDER_ID })
    expect(r).toMatchObject({ status: 200, data: { outcome: "order_deleted", state: "failed" } })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "failed", mengantar_order_code: order.ORDER_ID, dispatch_error: "Kiriman ini sudah dihapus di Mengantar. Batalkan INV ini, lalu buat kiriman baru." })
    expect(await journal(t, slug)).toEqual([{ state: "failed", error: "ORDER_DELETED: deleted at Mengantar" }])
    expect((await audits(t))[0]).toMatchObject({ reads: ["read_order:deleted", "search:none"], outcome: "order_deleted", changed: 1 })
    expect(await refusal(post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toMatchObject({ code: "REFUSED_ORDER_OPEN" })
    expect(mockSeller.createCalls).toBe(1)
  })

  it("listed as deleted while another order of the INV lives: the live one is recorded", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepashapushidup")
    const slug = await stuck(t, true)
    const live = orderOf(slug)
    const gone = { ...live, _id: "0".repeat(24), ORDER_ID: "MGT-00009999", cnote_no: "JX0000009999", isDeleted: true }
    mockCreated.set(gone.ORDER_ID, gone)
    const r = await release(t, slug, { action: "order_exists", orderId: gone.ORDER_ID })
    expect(r).toMatchObject({ status: 200, data: { outcome: "recorded", state: "issued", awb: live.cnote_no } })
    expect(r.data!.message).toContain(`Ternyata ada order ${live.ORDER_ID} untuk INV ini`)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "issued", mengantar_order_code: live.ORDER_ID })
    // Without an answer of that search nothing is concluded from the deleted order.
    const t2 = await checkoutGerai("lepashapusbisu")
    const slug2 = await stuck(t2, true)
    orderOf(slug2).isDeleted = true
    await watch(t2, () => new Response("<html>Bad Gateway</html>", { status: 502 }))
    expect(await release(t2, slug2, { action: "order_exists", orderId: orderOf(slug2).ORDER_ID })).toMatchObject({ status: 503, error: { code: "RELEASE_NO_ANSWER" } })
    expect((await ship(t2, slug2)).dispatch_state).toBe("reconciliation_needed")
  })

  it("an order of this INV without a resi yet: its number is kept, the INV stays unknown and is never sent again", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasbelumresi")
    const slug = await stuck(t, true)
    const order = orderOf(slug)
    untap = await tapPublicApi(t.vault, (url, init, forward) => (url.pathname.endsWith("/order") && init?.method !== "POST" ? Response.json({ success: true, data: [{ _id: order._id, ORDER_ID: order.ORDER_ID, cnote_no: null, destinationMark: order.destinationMark, batch_id: order.batch_id, batch: order.batch, status: "active" }], nextCursor: null }) : forward()))
    const r = await release(t, slug, { action: "order_exists", orderId: order.ORDER_ID })
    expect(r).toMatchObject({ status: 200, data: { outcome: "order_noted", state: "reconciliation_needed", awb: null } })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "reconciliation_needed", mengantar_order_code: order.ORDER_ID })
    // With a number on record there is nothing to release.
    await aged(t, slug)
    expect(await release(t, slug, { action: "no_order", confirm: slug })).toMatchObject({ status: 409, error: { code: "RELEASE_HAS_ORDER" } })
    expect(mockSeller.createCalls).toBe(1)
  })
})

describe("there is no order at Mengantar: searched once more, then released for good", () => {
  it("an order the search finds is recorded instead, and the INV is not released", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasternyata")
    const slug = await stuck(t, true)
    const order = orderOf(slug)
    const r = await release(t, slug, { action: "no_order" })
    expect(r).toMatchObject({ status: 200, data: { outcome: "recorded", state: "issued", awb: order.cnote_no } })
    expect(r.data!.message).toBe(`Ternyata ada order ${order.ORDER_ID} untuk INV ini di Mengantar, jadi order itu yang dicatat. Resi sudah terbit.`)
    expect((await audits(t))[0]).toMatchObject({ action: "no_order", reads: ["search:found"], outcome: "recorded", changed: 1 })
  })

  it("a search without an answer, or one cut short, releases nothing", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasbisu")
    const slug = await stuck(t, false)
    await watch(t, () => new Response("<html>Bad Gateway</html>", { status: 502 }))
    expect(await release(t, slug, { action: "no_order", confirm: slug })).toMatchObject({ status: 503, error: { code: "RELEASE_NO_ANSWER" } })
    untap = (await untap?.(), null)
    await watch(t, () => Response.json({ success: true, data: [], nextCursor: "lagi" }))
    expect(await release(t, slug, { action: "no_order", confirm: slug })).toMatchObject({ status: 503, error: { code: "RELEASE_NO_ANSWER" } })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "reconciliation_needed", dispatch_error: expect.not.stringContaining("Dilepas") })
    expect((await audits(t)).map((a) => [a.reads, a.changed])).toEqual([[["search:no_answer"], 0], [["search:no_answer"], 0]])
  })

  it("nothing found: only with the INV number typed, and then failed for good, never draft", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasjadi")
    const slug = await stuck(t, false)
    for (const confirm of [undefined, "", "bukan-inv-ini"]) {
      expect(await release(t, slug, { action: "no_order", confirm })).toMatchObject({ status: 422, error: { code: "CONFIRM_REQUIRED", message: `Ketik nomor INV ini untuk memastikan: ${slug.toUpperCase()}.` } })
    }
    expect((await ship(t, slug)).dispatch_state).toBe("reconciliation_needed")
    const seen = await watch(t)
    const k = key()
    const r = await release(t, slug, { action: "no_order", confirm: ` ${slug.toUpperCase()} ` }, k)
    expect(r).toMatchObject({ status: 200, data: { outcome: "released", state: "failed", awb: null, replayed: false } })
    expect(seen).toEqual({ posts: 0, searches: 1, reads: 0 })
    expect(RELEASED_COPY).toBe("Dilepas oleh operator: tidak ada order di Mengantar. Batalkan INV ini, lalu buat kiriman baru.")
    expect(await ship(t, slug)).toEqual({ dispatch_state: "failed", awb_number: null, mengantar_order_code: null, dispatch_error: RELEASED_COPY, counter_payment_status: "unpaid" })
    expect(await journal(t, slug)).toEqual([{ state: "failed", error: "OPERATOR_RELEASED: no order found at Mengantar" }])
    const rows = await audits(t)
    expect(rows.at(-1)).toMatchObject({ actor: t.userId, slug, action: "no_order", key: k, reads: ["search:none"], outcome: "released", changed: 1 })
    expect(rows).toHaveLength(4)

    // The same request again: the same answer, nothing read, no second audit row. Another action under its key: refused.
    expect(await release(t, slug, { action: "no_order", confirm: slug }, k)).toMatchObject({ status: 200, data: { outcome: "released", state: "failed", replayed: true } })
    expect(await release(t, slug, { action: "order_exists", orderId: "MGT-00000001" }, k)).toMatchObject({ status: 409, error: { code: "IDEMPOTENCY_KEY_REUSED" } })
    expect(seen).toEqual({ posts: 0, searches: 1, reads: 0 })
    expect(await audits(t)).toHaveLength(4)

    // Cancel only: no issue, payment, quote or parties, with the reason of the release.
    const refused = { code: "REFUSED_ORDER_OPEN", message: RELEASED_COPY }
    expect(await refusal(post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toMatchObject(refused)
    expect(await refusal(post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${slug}`))).toMatchObject(refused)
    expect(await refusal(post(`/shipments/${slug}/requote`, t.cookie, {}))).toMatchObject(refused)
    expect(await refusal(post(`/shipments/${slug}/parties`, t.cookie, { content: "Sepatu anak" }))).toMatchObject(refused)
    expect(await refusal(post(`/shipments/${slug}/reconcile`, t.cookie, {}))).toBeUndefined()
    expect(seen.posts).toBe(0)
    expect(mockSeller.createCalls).toBe(0)
    const shown = (await (await appGet(`/shipments/${slug}`, t.cookie)).json()) as { data: { cause: string; cause_message: string; shipment: { cancel_only: boolean }; release_opens_at: number | null } }
    expect(shown.data).toMatchObject({ cause: "courier", cause_message: RELEASED_COPY, shipment: { cancel_only: true }, release_opens_at: null })
    const list = async (tab: string) => ((await (await appGet(`/shipments?tab=${tab}`, t.cookie)).json()) as { data: { items: Array<{ slug: string; courier_refused: number }> } }).data.items
    expect((await list("belum-dibayar")).map((x) => x.slug)).not.toContain(slug)
    expect((await list("kendala")).find((x) => x.slug === slug)).toMatchObject({ courier_refused: 1 })
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "tidak ada order" })).status).toBe(200)
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "cancelled", counter_payment_status: "voided" })
  })

  it("a paid INV keeps its receipt and its place in the cash book; it is voided, then cancelled", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepaslunas")
    const slug = await stuck(t, false, { paid: true })
    const book = () => sql<{ event: string; amount_idr: number }>(t, "SELECT event, amount_idr FROM counter_receipts ORDER BY created_at")
    const cash = async () => {
      const res = await appGet("/finance", t.cookie)
      expect(res.status).toBe(200)
      return JSON.stringify(((await res.json()) as { data: unknown }).data)
    }
    const before = { book: await book(), cash: await cash(), paid: (await sql<{ p: number }>(t, "SELECT counter_total_paid_idr AS p FROM shipments WHERE slug = ?", slug))[0]!.p }
    expect(before.book).toHaveLength(1)
    expect((await release(t, slug, { action: "no_order", confirm: slug })).data).toMatchObject({ outcome: "released", state: "failed" })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "failed", counter_payment_status: "paid", dispatch_error: RELEASED_COPY })
    expect(await book()).toEqual(before.book)
    expect(await cash()).toEqual(before.cash)
    expect((await sql<{ p: number }>(t, "SELECT counter_total_paid_idr AS p FROM shipments WHERE slug = ?", slug))[0]!.p).toBe(before.paid)
    expect(await refusal(post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toMatchObject({ code: "REFUSED_ORDER_OPEN" })
    expect(await refusal(post(`/shipments/${slug}/cancel`, t.cookie, { reason: "tidak ada order" }))).toMatchObject({ code: "VOID_PAYMENT_FIRST" })
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "kiriman dilepas" }, `void-${slug}`)).status).toBe(200)
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "tidak ada order" })).status).toBe(200)
    expect((await ship(t, slug)).dispatch_state).toBe("cancelled")
  })

  it("a released INV is not counted as owed on Beranda, and waits in Perlu Tindakan", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepastagihan")
    const slug = await stuck(t, false)
    await release(t, slug, { action: "no_order", confirm: slug })
    const unpaid = ((await (await appGet("/dashboard", t.cookie)).json()) as { data: { data: { actions: { unpaid: number; failed: number } } } }).data.data.actions
    expect(unpaid).toMatchObject({ unpaid: 0, failed: 1 })
  })
})

describe("an INV that already keeps an order number is not settled by hand", () => {
  it("both answers are refused before anything is read; the number on record stays and the detail offers neither", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepaspunyaorder")
    const slug = await stuck(t, true)
    // An earlier order of this INV is listed as deleted, the INV keeps the number of a live one, and the search by
    // receiver name would miss that one.
    const gone = { ...orderOf(slug), _id: "0".repeat(24), ORDER_ID: "MGT-00008888", cnote_no: "JX0000008888", isDeleted: true }
    mockCreated.set(gone.ORDER_ID, gone)
    await sql(t, "UPDATE shipments SET mengantar_order_code = 'MGT-00007777' WHERE slug = ?", slug)
    const seen = await watch(t, () => Response.json({ success: true, data: [], nextCursor: null }))
    for (const body of [{ action: "order_exists", orderId: gone.ORDER_ID }, { action: "order_exists", orderId: "MGT-00007777" }, { action: "no_order", confirm: slug }]) {
      expect(await release(t, slug, body)).toMatchObject({ status: 409, error: { code: "RELEASE_HAS_ORDER", message: "INV ini sudah punya nomor order Mengantar. Tekan Periksa Status ke Mengantar; INV ini tidak bisa dilepas." } })
    }
    expect(seen).toEqual({ posts: 0, searches: 0, reads: 0 })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "reconciliation_needed", mengantar_order_code: "MGT-00007777" })
    expect(await journal(t, slug)).toEqual([{ state: "unknown", error: expect.anything() }])
    expect(((await (await appGet(`/shipments/${slug}`, t.cookie)).json()) as { data: { release_opens_at: number | null } }).data.release_opens_at).toBeNull()
  })
})

describe("an order noted without a resi is read again", () => {
  it("within a minute, also by a vault whose poll timer is gone", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasbelumresitimer")
    const slug = await stuck(t, true)
    const order = orderOf(slug)
    untap = await tapPublicApi(t.vault, (url, init, forward) => (url.pathname.endsWith("/order") && init?.method !== "POST" ? Response.json({ success: true, data: [{ _id: order._id, ORDER_ID: order.ORDER_ID, cnote_no: null, destinationMark: order.destinationMark, batch_id: order.batch_id, batch: order.batch, status: "active" }], nextCursor: null }) : forward()))
    // Past 23 hours without an order number the vault stops polling: the timer is deleted.
    await sql(t, "DELETE FROM vault_timers WHERE name = 'status_poll'")
    const before = Date.now()
    expect((await release(t, slug, { action: "order_exists", orderId: order.ORDER_ID })).data).toMatchObject({ outcome: "order_noted" })
    const due = (await sql<{ due_at: number }>(t, "SELECT due_at FROM vault_timers WHERE name = 'status_poll'"))[0]?.due_at
    expect(due).toBeGreaterThanOrEqual(before)
    expect(due).toBeLessThanOrEqual(Date.now() + MIN)
  })
})

describe("one key settles one INV, once, for the owner only", () => {
  const direct = (t: T, p: { slug: string; action: string; orderId?: string; confirm?: string; idempotencyKey: string; role?: string }) =>
    runInDurableObject(t.vault, (i: GeraiVaultDO) => i.releaseUnknownIssue(t.tenantId, { actorId: "u-uji", role: "gerai_admin", ...p }))

  it("a used key answers nobody but the owner, and not for another order number", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepaskuncisama")
    const slug = await stuck(t, true)
    const order = orderOf(slug)
    const k = key()
    expect((await release(t, slug, { action: "order_exists", orderId: order.ORDER_ID }, k)).data).toMatchObject({ outcome: "recorded", replayed: false })
    expect(await direct(t, { slug, action: "order_exists", orderId: order.ORDER_ID, idempotencyKey: k, role: "cashier" })).toMatchObject({ ok: false, error: { status: 403, code: "FORBIDDEN" } })
    expect(await release(t, slug, { action: "order_exists", orderId: "MGT-00000002" }, k)).toMatchObject({ status: 409, error: { code: "IDEMPOTENCY_KEY_REUSED" } })
    expect((await release(t, slug, { action: "order_exists", orderId: order.ORDER_ID }, k)).data).toMatchObject({ outcome: "recorded", replayed: true })
  })

  it("the key of one INV is refused on another, one after the other and side by side", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepaskuncidua")
    const a = await stuck(t, false)
    const b = await stuck(t, false)
    const c = await stuck(t, false)
    const d = await stuck(t, false)
    const k = key()
    expect((await release(t, a, { action: "no_order", confirm: a }, k)).data).toMatchObject({ outcome: "released" })
    expect(await release(t, b, { action: "no_order", confirm: b }, k)).toMatchObject({ status: 409, error: { code: "IDEMPOTENCY_KEY_REUSED" } })
    expect((await ship(t, b)).dispatch_state).toBe("reconciliation_needed")
    // Side by side: both pass the first look, one commits.
    const k2 = key()
    const both = await Promise.all([release(t, c, { action: "no_order", confirm: c }, k2), release(t, d, { action: "no_order", confirm: d }, k2)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect(both.find((r) => r.status === 409)!.error!.code).toBe("IDEMPOTENCY_KEY_REUSED")
    expect([(await ship(t, c)).dispatch_state, (await ship(t, d)).dispatch_state].sort()).toEqual(["failed", "reconciliation_needed"])
    expect((await audits(t)).filter((x) => x.key === k2 && x.changed === 1)).toHaveLength(1)
  })

  it("side by side under one key: the second INV is refused while the first is still being read", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepaskuncipagar")
    const a = await stuck(t, false)
    const b = await stuck(t, false)
    const k = key()
    const ask = (i: GeraiVaultDO, slug: string) => i.releaseUnknownIssue(t.tenantId, { slug, action: "no_order", confirm: slug, idempotencyKey: k, actorId: "u-uji", role: "gerai_admin" })
    let vault: GeraiVaultDO | null = null
    let second: Promise<unknown> | null = null
    untap = await tapPublicApi(t.vault, async (url, _init, forward) => {
      if (!second && url.pathname.endsWith("/order")) await (second = ask(vault!, b))
      return forward()
    })
    const first = await runInDurableObject(t.vault, (i: GeraiVaultDO) => ask((vault = i), a))
    expect(await second).toMatchObject({ ok: false, error: { status: 409, code: "IDEMPOTENCY_KEY_REUSED" } })
    expect(first).toMatchObject({ ok: true, value: { outcome: "released" } })
    expect([(await ship(t, a)).dispatch_state, (await ship(t, b)).dispatch_state]).toEqual(["failed", "reconciliation_needed"])
    expect((await audits(t)).filter((x) => x.key === k).map((x) => [x.slug, x.changed])).toEqual([[b, 0], [a, 1]])
  })

  it("a key that committed elsewhere while Mengantar was read changes nothing", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepaskuncikalah")
    const slug = await stuck(t, false)
    const k = key()
    let db: SqlStorage | null = null
    untap = await tapPublicApi(t.vault, (url, init, forward) => {
      // The fence of one vault instance is gone after a restart; the committed row of the key is what counts.
      if (url.pathname.endsWith("/order") && init?.method !== "POST") db!.exec("INSERT INTO audit_logs (id, tenant_id, at, actor_type, actor_id, action, metadata_json) VALUES (?, ?, ?, 'user', 'u-lain', 'shipment.release', ?)", crypto.randomUUID(), t.tenantId, Date.now(), JSON.stringify({ slug: "inv-lain", action: "no_order", key: k, reads: ["search:none"], outcome: "released", changed: 1, value: { outcome: "released", state: "failed", awb: null, message: "x" } }))
      return forward()
    })
    const r = await runInDurableObject(t.vault, (i: GeraiVaultDO, s) => {
      db = s.storage.sql
      return i.releaseUnknownIssue(t.tenantId, { slug, action: "no_order", confirm: slug, idempotencyKey: k, actorId: "u-uji", role: "gerai_admin" })
    })
    expect(r).toMatchObject({ ok: false, error: { status: 409, code: "IDEMPOTENCY_KEY_REUSED" } })
    expect(await ship(t, slug)).toMatchObject({ dispatch_state: "reconciliation_needed", dispatch_error: expect.not.stringContaining("Dilepas") })
    expect(await journal(t, slug)).toEqual([{ state: "unknown", error: expect.anything() }])
  })
})

describe("what the audit row of a release keeps", () => {
  it("an order number only when it is one, a phone number never in full, an unknown action as invalid", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("lepasaudit")
    const slug = await stuck(t, false)
    expect((await release(t, slug, { action: "order_exists", orderId: "Budi 081200001234" })).error?.code).toBe("ORDER_ID_INVALID")
    expect((await release(t, slug, { action: "order_exists", orderId: "081200001234" })).error?.code).toBe("ORDER_NOT_LISTED")
    expect((await release(t, slug, { action: "no_order", orderId: "MGT-00000001" })).error?.code).toBe("CONFIRM_REQUIRED")
    expect((await release(t, slug, { action: "hapus 081200001234" })).error?.code).toBe("RELEASE_ACTION_INVALID")
    expect((await release(t, slug, { action: "order_exists", orderId: "MGT-00000000" })).error?.code).toBe("ORDER_NOT_LISTED")
    const rows = await sql<{ m: string }>(t, "SELECT metadata_json AS m FROM audit_logs WHERE action = 'shipment.release' ORDER BY at, rowid")
    expect(rows.map((r) => r.m).join("\n")).not.toContain("081200001234")
    expect((await audits(t)).map((a) => [a.action, a.outcome, a.orderId])).toEqual([
      ["order_exists", "ORDER_ID_INVALID", undefined],
      ["order_exists", "ORDER_NOT_LISTED", "08xx-xxxx-1234"],
      ["no_order", "CONFIRM_REQUIRED", undefined],
      ["invalid", "RELEASE_ACTION_INVALID", undefined],
      ["order_exists", "ORDER_NOT_LISTED", "MGT-00000000"],
    ])
  })
})

describe("what a released or deleted issue gives back", () => {
  it.each(["no_order", "order_exists"] as const)("%s: the masking slot of the day of the attempt and the spend of the API key", { timeout: 30_000 }, async (action) => {
    const t = await checkoutGerai(`lepasklaim${action.slice(0, 2)}`)
    const slug = await stuck(t, action === "order_exists")
    const tried = (await sql<{ t: number }>(t, "SELECT created_at AS t FROM dispatch_journal WHERE slug = ? AND op = 'create_order'", slug))[0]!.t
    await sql(t, "UPDATE shipments SET mask_preset = 'full_nama_gerai' WHERE slug = ?", slug)
    await sql(t, "DELETE FROM masking_usage")
    await sql(t, "INSERT INTO masking_usage (wib_day, count) VALUES (?, 1)", wibDay(tried))
    await sql(t, "DELETE FROM api_key_spend")
    await sql(t, "INSERT INTO api_key_spend (slug, key_id, wib_day, amount_idr, created_at) VALUES (?, 'kunci-uji', ?, 25000, ?)", slug, wibDay(tried), tried)
    if (action === "order_exists") orderOf(slug).isDeleted = true
    const r = await release(t, slug, action === "no_order" ? { action, confirm: slug } : { action, orderId: orderOf(slug).ORDER_ID })
    expect(r.data).toMatchObject({ outcome: action === "no_order" ? "released" : "order_deleted", state: "failed" })
    expect(await sql(t, "SELECT count FROM masking_usage")).toEqual([{ count: 0 }])
    expect(await sql(t, "SELECT slug FROM api_key_spend")).toEqual([])
  })
})
