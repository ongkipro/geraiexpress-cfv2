// TASK-304 checkout (ADR-0004, spec 03 §1.1, spec 02 §3.3): double submit → one order; timeout → read-back; unpaid →
// payUnpaid after top-up; cancel with unknown outcome → read-back; payment state machine; rate limits; shipment_index.
import { env } from "cloudflare:workers"
import { evictDurableObject, runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { d1UpsertStatement, type OutboxRow } from "../../src/do/gerai-vault/core/outbox"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, DEST, ORIGIN, post, readyInv } from "./helpers"
import { providerReason } from "../../src/do/gerai-vault/dispatch"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Detail = { data: { shipment: Record<string, unknown>; receipts: Array<Record<string, unknown>> } }
const detail = async (cookie: string, slug: string) => ((await (await appGet(`/shipments/${slug}`, cookie)).json()) as Detail).data
const journal = (vault: Awaited<ReturnType<typeof checkoutGerai>>["vault"], slug: string) =>
  runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ op: string; state: string; idempotency_key: string }>("SELECT op, state, idempotency_key FROM dispatch_journal WHERE slug = ? ORDER BY created_at", slug).toArray())

describe("payment record (DEC-220, spec 03 §1.1)", () => {
  it("unpaid → paid with a receipt; tunai change; double tap with the same key returns the same receipt; void needs a reason", async () => {
    const t = await checkoutGerai("bayarsatu")
    const slug = await readyInv(t)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ counter_payment_status: "unpaid", counter_due_idr: 15500, dispatch_state: "draft", status: "draft" })
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 10000 }, "key-pay-0001")).status).toBe(422)
    const a = await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20000 }, "key-pay-0002")
    const b = await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20000 }, "key-pay-0002")
    const ra = ((await a.json()) as { data: { receipt: { id: string; change_idr: number } } }).data.receipt
    const rb = (await b.json()) as { data: { receipt: { id: string }; replayed: boolean } }
    expect(ra.change_idr).toBe(4500)
    expect(rb.data).toMatchObject({ replayed: true, receipt: { id: ra.id } })
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, "key-pay-0003")).status).toBe(409) // already paid
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "" }, "key-void-001")).status).toBe(422)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "salah input" }, "key-void-002")).status).toBe(200)
    const d = await detail(t.cookie, slug)
    expect(d.shipment).toMatchObject({ counter_payment_status: "unpaid", counter_total_paid_idr: 0 })
    expect(d.receipts.map((r) => [r.event, r.direction, r.amount_idr])).toEqual([["mark_paid", "in", 15500], ["void_payment", "out", 15500]])
    // A Kasir outside the paying shift cannot void (no shift → refused).
    await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, "key-pay-0004")
    const k = await appUser("kasir.bayar@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const ownerOnly = { code: "OWNER_REQUIRED", message: "Hanya pemilik gerai yang bisa membatalkan pembayaran ini. Minta pemilik membuka INV ini lalu menekan Batalkan Pembayaran." }
    const refusal = async (r: Response) => ({ status: r.status, ...((await r.json()) as { error: { code: string; message: string } }).error })
    expect(await refusal(await post(`/shipments/${slug}/payment`, k.cookie, { op: "void_payment", reason: "salah" }, "key-void-003"))).toMatchObject({ status: 403, ...ownerOnly })
    // WORDS-01: the same for a payment this Kasir took without an open shift; the page can tell from `shift_id`, and the
    // cancel and re-quote refusals name who voids it, for a Kasir only.
    await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "salah input" }, "key-void-004")
    await post(`/shipments/${slug}/payment`, k.cookie, { method: "qris" }, "key-pay-0005")
    expect((await detail(k.cookie, slug)).receipts.at(-1)).toMatchObject({ event: "mark_paid", shift_id: null })
    expect(await refusal(await post(`/shipments/${slug}/payment`, k.cookie, { op: "void_payment", reason: "salah" }, "key-void-005"))).toMatchObject({ status: 403, ...ownerOnly })
    const voidFirst = "Batalkan pembayaran dulu, baru kiriman bisa dibatalkan."
    expect(await refusal(await post(`/shipments/${slug}/cancel`, k.cookie, { reason: "batal" }))).toMatchObject({ status: 409, code: "VOID_PAYMENT_FIRST", message: `${voidFirst} Pembayaran dibatalkan oleh pemilik gerai.` })
    expect((await refusal(await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal" }))).message).toBe(voidFirst)
    const cards = ((await (await post(`/shipments/${slug}/requote`, k.cookie, {})).json()) as { data: { cards: Array<{ serviceCode: string; available: boolean; counterDueIdr: number; codCollectionTotalIdr: number; senderCodPayableIdr: number }> } }).data.cards
    const dearer = cards.find((c) => c.available && c.counterDueIdr !== 15500)!
    expect((await refusal(await post(`/shipments/${slug}/requote`, k.cookie, dearer))).message).toMatch(/Batalkan pembayaran lama dulu.* Pembayaran dibatalkan oleh pemilik gerai\.$/)
    expect((await refusal(await post(`/shipments/${slug}/requote`, t.cookie, dearer))).message).not.toContain("pemilik gerai")
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" })).status).toBe(400) // idempotency key required
  })
})

describe("dispatch (ADR-0004 §1)", () => {
  it("issues one order with destinationMark = INV, frozen weight and payload; AWB, sorting code, provider index row", async () => {
    const t = await checkoutGerai("terbitsatu")
    const slug = await readyInv(t)
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(200)
    const v = ((await r.json()) as { data: { state: string; awb: string } }).data
    expect(v).toMatchObject({ state: "issued", awb: expect.stringMatching(/^JT[0-9]{10}$/) })
    const order = [...mockCreated.values()][0]!
    expect(order).toMatchObject({ destinationMark: slug.toUpperCase(), WEIGHT: "1" })
    const s = (await detail(t.cookie, slug)).shipment
    expect(s).toMatchObject({ dispatch_state: "issued", status: "ready_for_pickup", awb_number: v.awb, sorting_code: "BDO-CBL02", payment_sync_state: "provider_paid_estimated", quote_drift: 0 })
    await t.vault.flushOutbox(Date.now() + 60_000)
    expect(await env.DB.prepare("SELECT status, awb_number FROM shipment_index WHERE tenant_id = ? AND slug = ?").bind(t.tenantId, slug).first()).toEqual({ status: "ready_for_pickup", awb_number: v.awb })
  })

  it("double submit → exactly one Mengantar order (concurrent and repeated)", async () => {
    const t = await checkoutGerai("gandasatu")
    const slug = await readyInv(t)
    const [a, b] = await Promise.all([post(`/shipments/${slug}/dispatch`, t.cookie, {}), post(`/shipments/${slug}/dispatch`, t.cookie, {})])
    // The second request either sees the dispatch in flight (409) or the issued result (200): never a second order.
    expect([200, 409]).toContain(a.status)
    expect([200, 409]).toContain(b.status)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    expect(mockSeller.createCalls).toBe(1)
    expect((await journal(t.vault, slug)).filter((j) => j.op === "create_order")).toHaveLength(1)
  })

  it("timeout after Mengantar created the order → reconciliation_needed → read-back finds it; nothing is re-sent", async () => {
    const t = await checkoutGerai("waktusatu")
    const slug = await readyInv(t)
    mockFaults.order = "timeout_after_create"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(200)
    expect(((await r.json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(mockSeller.createCalls).toBe(1)
    expect((await journal(t.vault, slug))[0]).toMatchObject({ op: "create_order", state: "done" })
  })

  it("timeout before Mengantar created anything, read-back also failing → stays reconciliation_needed; later the same request under the same key makes the only order", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("waktudua")
    const slug = await readyInv(t)
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(503)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "reconciliation_needed", status: "reconciliation_needed" })
    // The follow-up is armed now, not at the next daily poll: the same-key resend must run inside Mengantar's 24 h.
    const due = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ d: number }>("SELECT due_at AS d FROM vault_timers WHERE name = 'status_poll'").one().d)
    expect(due).toBeLessThanOrEqual(Date.now() + 60_000)
    // Cancel and payment void are refused while unresolved; restart does not lose the state.
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal" })).status).toBe(409)
    await evictDurableObject(t.vault)
    // Not found on read-back: the journaled request goes out again under its own key (Mengantar docs: a timeout is
    // retried with the same key and body), so it is the only order whatever the first attempt did.
    const rr = await post(`/shipments/${slug}/reconcile`, t.cookie, {})
    expect(((await rr.json()) as { data: { state: string } }).data.state).toBe("issued")
    const keys = (await journal(t.vault, slug)).map((j) => j.idempotency_key)
    expect(new Set(keys).size).toBe(1)
    expect(mockSeller.createCalls).toBe(1)
    // A second reconcile or dispatch sends nothing more.
    expect(((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(mockSeller.createCalls).toBe(1)
  })

  it("the background poll of a suspended gerai still reads parcels back but never re-sends a create; it settles once active (TASK-770)", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("waktubeku")
    const sent = await readyInv(t)
    expect((await post(`/shipments/${sent}/dispatch`, t.cookie, {})).status).toBe(200)
    const slug = await readyInv(t)
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(503)
    const setStatus = (v: string) => env.DB.prepare("UPDATE tenants SET status = ? WHERE id = ?").bind(v, t.tenantId).run()
    await setStatus("suspended")
    // The issued parcel is polled as before; the unknown one stays unknown.
    const at = Date.now()
    expect(await t.vault.pollStatus(t.tenantId, at)).toMatchObject({ ok: true, value: { polled: 1, failed: 0 } })
    expect(mockSeller.createCalls).toBe(1)
    // Waiting for the reactivation is not retried every minute.
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ d: number }>("SELECT due_at AS d FROM vault_timers WHERE name = 'status_poll'").one().d)).toBe(at + 600_000)
    const state = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ d: string }>("SELECT dispatch_state AS d FROM shipments WHERE slug = ?", slug).one().d)
    expect(await state()).toBe("reconciliation_needed")
    await setStatus("active")
    await t.vault.pollStatus(t.tenantId)
    expect(await state()).toBe("issued")
    expect(mockSeller.createCalls).toBe(2)
  })

  it("a resend answered by a rate limit (429) stays pending: never back to draft, never a new key", async () => {
    const t = await checkoutGerai("waktulimit")
    const slug = await readyInv(t)
    mockFaults.order = "timeout_then_rate_limited"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "reconciliation_needed" })
    mockFaults.order = undefined
    const rr = await post(`/shipments/${slug}/reconcile`, t.cookie, {})
    expect(((await rr.json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(new Set((await journal(t.vault, slug)).map((j) => j.idempotency_key)).size).toBe(1)
  })

  it("timeout after Mengantar created the order: the read-back finds it by receiver name (the search never covers the INV), no second order", async () => {
    const t = await checkoutGerai("waktutiga")
    const slug = await readyInv(t)
    mockFaults.order = "timeout_after_create"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(((await r.json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(mockSeller.createCalls).toBe(1)
  })

  it("an answer that is neither 2xx nor 4xx (no order id) is not a refusal: read back, never PROVIDER_REJECTED, one order", async () => {
    const t = await checkoutGerai("waktuaneh")
    const slug = await readyInv(t)
    mockFaults.order = "odd_status_after_create"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const body = (await r.json()) as { data?: { state: string }; error?: { code: string } }
    expect(body.error?.code).not.toBe("PROVIDER_REJECTED")
    expect(body.data?.state).toBe("issued")
    expect(mockSeller.createCalls).toBe(1)
  })

  it("provider validation error → failed with the reason; fix and re-issue", async () => {
    const t = await checkoutGerai("tolaksatu")
    const slug = await readyInv(t)
    mockFaults.order = "validation_error"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(422)
    const failed = (await detail(t.cookie, slug)).shipment
    // Indonesian copy only on the shipment (no English code), naming what to fix.
    expect(failed).toMatchObject({ dispatch_state: "failed", dispatch_error: "Mengantar menolak kiriman: nomor HP penerima ditolak. Mengantar butuh 10 sampai 15 angka. Perbaiki nomornya di Kontak, lalu terbitkan lagi." })
    // The provider's own reason is kept for the operator in the journal and in the health snapshot's streak reason.
    const jerr = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ error: string }>("SELECT error FROM dispatch_journal WHERE slug = ? AND state = 'failed'", slug).one().error)
    expect(jerr).toBe("PHONE_INVALID: VALIDATION_ERROR HTTP_400 customerPhone must be 10-15 digits")
    expect(((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { state: string } }).data.state).toBe("issued")
  })

  it("TASK-748: five refusals in a row → health snapshot carries the redacted provider reason; each emits shipment.issue failed", async () => {
    const t = await checkoutGerai("tolaklima")
    const slug = await readyInv(t)
    const lines: string[] = []
    const spy = vi.spyOn(console, "warn").mockImplementation((l: unknown) => void lines.push(String(l)))
    try {
      for (let i = 0; i < 5; i++) {
        // One-shot in the mock; a text no rule knows, so the operator copy must not blame the recipient data.
        mockFaults.orderRefusal = { status: 400, body: { success: false, code: "VALIDATION_ERROR", message: "Seller plan is paused" } }
        expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(422)
      }
    } finally {
      spy.mockRestore()
    }
    const issues = lines.map((l) => JSON.parse(l) as { event: string; labels: Record<string, string>; attrs: Record<string, unknown> }).filter((r) => r.event === "shipment.issue")
    for (const x of issues) expect(x.attrs.latencyMs).toBeGreaterThanOrEqual(0)
    expect(issues).toHaveLength(5)
    expect(issues[0]).toMatchObject({ labels: { outcome: "failed" }, attrs: { slug, code: "ORDER_REJECTED", reason: "VALIDATION_ERROR HTTP_400 Seller plan is paused" } })
    expect((await detail(t.cookie, slug)).shipment.dispatch_error).toBe("Mengantar menolak kiriman: alasannya belum dikenali sistem dan sudah dicatat untuk admin GeraiExpress. Jangan diulang berkali-kali; hubungi admin dengan nomor INV ini.")
    const h = await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.healthSnapshot(t.tenantId))
    expect(h).toMatchObject({ ok: true, value: { failedStreak: true, lastIssueError: "ORDER_REJECTED: VALIDATION_ERROR HTTP_400 Seller plan is paused" } })
  })

  it("TASK-872: Detail Gerai reads the newest refusals in Mengantar's words, without the receiver's name or our own closing notes", async () => {
    const t = await checkoutGerai("alasantolak")
    const slug = await readyInv(t)
    const read = async () => {
      const r = await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.shippingReadiness(t.tenantId))
      return r.ok ? r.value.refusals : null
    }
    expect(await read()).toEqual([])
    mockFaults.orderRefusal = { status: 400, body: { success: false, message: "Error in orders", errors: { "orders[Budi Contoh].service": "is not enabled for 0812-3456-7890" } } }
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(422)
    const [one, ...rest] = (await read())!
    expect(rest).toEqual([])
    expect(one).toMatchObject({ slug, code: "ORDER_REJECTED", at: expect.any(Number), courier: expect.any(String) })
    expect(one!.reason).toBe('HTTP_400 Error in orders | {"orders[…].service":"is not enabled for 08xx-xxxx-7890"}')
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE dispatch_journal SET error = 'OPERATOR_RELEASED: no order found at Mengantar'"))
    expect(await read()).toEqual([])
  })

  it("TASK-748: the journal reason keeps the body's hint fields, redacted, never the rest of the body", () => {
    expect(providerReason({ message: "Bad request", body: { message: "Bad request", errors: ["customerAddress is required"], orders: [{ customerName: "Budi", customerPhone: "081234567890" }] } })).toBe('Bad request | ["customerAddress is required"]')
    expect(providerReason({ message: "rejected for 0812-3456-7890", body: null })).toBe("rejected for 08xx-xxxx-7890")
    expect(providerReason({})).toBe("")
  })

  it("TASK-718: a docs 2.0.7 'no order was created' 400 shows Indonesian copy; the provider text stays in the journal only", async () => {
    const t = await checkoutGerai("tujuantutup")
    const slug = await readyInv(t)
    mockFaults.order = "closed_destination"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(422)
    const body = (await r.json()) as { error: { message: string } }
    expect(body.error.message).toBe("Mengantar menolak kiriman: kurir ini tidak melayani alamat tujuan. Pilih kurir lain lalu cek ongkir lagi.")
    const s = (await detail(t.cookie, slug)).shipment
    expect(s.dispatch_error).toBe("Mengantar menolak kiriman: kurir ini tidak melayani alamat tujuan. Pilih kurir lain lalu cek ongkir lagi.")
    expect(JSON.stringify(s)).not.toMatch(/No order was created|cannot ship/)
    const err = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ error: string }>("SELECT error FROM dispatch_journal WHERE slug = ? AND state = 'failed'", slug).one().error)
    expect(err).toBe("DESTINATION_CLOSED: HTTP_400 No order was created: the courier cannot ship any of the orders to their destination | The courier cannot ship this order to its destination")
    expect(mockSeller.createCalls).toBe(0)
  })

  it("TASK-731: a Dangerous Goods order refused as a closed destination names DG, not an unserved address (docs 2.0.9)", async () => {
    const t = await checkoutGerai("tujuandg")
    const slug = await readyInv(t, { serviceCode: "SiCepat", dangerousGoods: true })
    mockFaults.order = "closed_destination"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(422)
    expect(((await r.json()) as { error: { message: string } }).error.message).toBe("Mengantar menolak kiriman: kurir ini tidak bisa mengantar barang berbahaya (DG) ke alamat tujuan ini. Pilih kurir lain lalu cek ongkir lagi.")
    const { rejectionCopy } = await import("../../src/do/gerai-vault/dispatch")
    const closed = "No order was created: the courier cannot ship any of the orders to their destination"
    expect(rejectionCopy(closed, { dg: true, cod: true })).toEqual({ code: "DESTINATION_CLOSED", message: "kurir ini tidak bisa mengantar barang berbahaya (DG) dengan COD ke alamat tujuan ini. Pilih kurir lain atau cek ongkir tanpa COD." })
    expect(rejectionCopy(closed, { dg: false, cod: true }).message).toBe("kurir ini tidak melayani alamat tujuan. Pilih kurir lain lalu cek ongkir lagi.")
    // The documented DG 400 means the courier does not serve the destination at all.
    expect(rejectionCopy("Dangerous goods service is not available for destination of orders[0]", { dg: true })).toEqual({ code: "DESTINATION_CLOSED", message: "kurir ini tidak melayani alamat tujuan. Pilih kurir lain lalu cek ongkir lagi." })
  })

  it("TASK-718: a replayed answer without an order id is unknown, not a refusal (no blind re-issue)", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("replaykosong")
    const slug = await readyInv(t)
    mockFaults.order = "replayed_empty"
    mockFaults.readBack = "timeout"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(503)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "reconciliation_needed" })
    expect((await journal(t.vault, slug))[0]).toMatchObject({ op: "create_order", state: "unknown" })
  })

  it("TASK-718: rejectionCopy maps only the documented destination and Double Coverage reasons", async () => {
    const { rejectionCopy } = await import("../../src/do/gerai-vault/dispatch")
    expect(rejectionCopy("No order was created: the courier cannot ship any of the orders to their destination").code).toBe("DESTINATION_CLOSED")
    expect(rejectionCopy("Delivery to this area is restricted because Double Coverage Area is enabled on your account").code).toBe("AREA_RESTRICTED")
    expect(rejectionCopy("Ekspedisi Anteraja tidak mendukung penjemputan pada hari Minggu").code).toBe("PICKUP_DAY_CLOSED")
    expect(rejectionCopy("No order was created: the courier cannot ship parcels over the weight limit").code).toBe("ORDER_REJECTED")
    const java = rejectionCopy("Different return address outside Java is no longer supported. Use another pickup address or update its return address.")
    expect(java.code).toBe("PICKUP_RETURN_ADDRESS")
    // The control it names is the owner's button of that page (TARIF-02).
    expect(java.message).toContain("Kembalikan Retur ke Gerai di Pengaturan › Mengantar")
    expect(java.message).toContain("alamat jemput dan alamat retur harus sama-sama di Pulau Jawa")
    expect(rejectionCopy("Not allowed").code).toBe("KEY_REJECTED")
    expect(rejectionCopy(null)).toEqual({ code: "ORDER_REJECTED", message: "alasannya belum dikenali sistem dan sudah dicatat untuk admin GeraiExpress. Jangan diulang berkali-kali; hubungi admin dengan nomor INV ini." })
  })

  it("low balance → provider_unpaid_hold (no AWB, label blocked) → top-up → payUnpaid → AWB", async () => {
    const t = await checkoutGerai("saldosatu")
    const slug = await readyInv(t)
    mockSeller.balanceIdr = 0
    const r = ((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { state: string; awb: string | null } }).data
    expect(r).toEqual({ state: "provider_unpaid_hold", awb: null, cause: "balance", cause_message: expect.stringContaining("saldo Mengantar gerai belum cukup") })
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ status: "provider_unpaid_hold", payment_sync_state: "provider_unpaid" })
    const still = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(still.status).toBe(402)
    mockSeller.balanceIdr = 50_000
    const paid = ((await (await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).json()) as { data: { state: string; awb: string } }).data
    expect(paid).toMatchObject({ state: "issued", awb: expect.stringMatching(/^JT/) })
    expect(mockSeller.payUnpaidCalls).toBe(2)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ status: "ready_for_pickup", payment_sync_state: "provider_paid_estimated" })
  })

  it("an order the courier refused (200, status error) is not a balance hold: no second order, reason in the journal only, Batalkan deletes it", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("tolakkurir")
    for (const quote of [{}, { mode: "buyer_bears_fee", codGoodsIdr: 100_000 }]) {
      const slug = await readyInv(t, quote)
      mockFaults.order = "courier_refused"
      const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
      expect(r.status).toBe(422)
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("PROVIDER_REJECTED")
      const s = (await detail(t.cookie, slug)).shipment
      expect(s).toMatchObject({ dispatch_state: "failed", status: "draft", payment_sync_state: "unissued", awb_number: null, dispatch_error: "Mengantar menolak kiriman: kurir menolak kiriman ini sehingga resi tidak terbit. Batalkan INV ini, lalu buat kiriman baru dengan kurir lain." })
      const err = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ error: string }>("SELECT error FROM dispatch_journal WHERE slug = ?", slug).one().error)
      expect(err).toBe("COURIER_REFUSED: HTTP_200 status=error Destination is not covered by this service, contact 08xx-xxxx-7890")
      const creates = mockSeller.createCalls
      expect(((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { error: { code: string } }).error.code).toBe("REFUSED_ORDER_OPEN")
      expect(mockSeller.createCalls).toBe(creates)
      // No counter money for an INV that can only be cancelled (Kasir and owner see its order id, so the page knows).
      const pay = await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `tolak-${slug}`)
      expect(((await pay.json()) as { error: { code: string } }).error.code).toBe("REFUSED_ORDER_OPEN")
      expect(((await (await post(`/shipments/${slug}/requote`, t.cookie, {})).json()) as { error: { code: string } }).error.code).toBe("REFUSED_ORDER_OPEN")
      expect(s.mengantar_order_code).toMatch(/^MGT-/)
      const balance = mockSeller.balanceIdr
      expect(((await (await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "ditolak kurir" })).json()) as { data: { state: string } }).data.state).toBe("cancelled")
      expect(mockSeller.balanceIdr).toBe(balance)
      expect([...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!.isDeleted).toBe(true)
    }
  })

  it("an order without an AWB that is not reported unpaid is read back, never filed as waiting for balance or sent again", async () => {
    const t = await checkoutGerai("resimenyusul")
    const slug = await readyInv(t)
    mockFaults.order = "awb_pending"
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RECONCILIATION_PENDING")
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "reconciliation_needed" })
    ;[...mockCreated.values()][0]!.cnote_no = "JT9999000222"
    expect(((await (await post(`/shipments/${slug}/reconcile`, t.cookie, {})).json()) as { data: { state: string; awb: string } }).data).toMatchObject({ state: "issued", awb: "JT9999000222" })
    expect(mockSeller.createCalls).toBe(1)
  })

  it("not ready: COD needs a verified WhatsApp; missing parties are listed in Indonesian", async () => {
    const t = await checkoutGerai("siapsatu")
    const f = await post("/quotes/freeze", t.cookie, { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" })
    const slug = ((await f.json()) as { data: { slug: string } }).data.slug
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(422)
    expect(((await r.json()) as { error: { field_errors: Record<string, string> } }).error.field_errors).toMatchObject({ senderId: "Pilih pengirim.", recipientId: "Pilih penerima.", content: "Isi paket wajib diisi." })
  })
})

describe("cancellation", () => {
  it("draft cancels locally; issued → DELETE + read-back; paid needs void first; refused by courier keeps it issued", async () => {
    const t = await checkoutGerai("batalsatu")
    const d1 = await readyInv(t)
    expect(((await (await post(`/shipments/${d1}/cancel`, t.cookie, { reason: "salah input" })).json()) as { data: { state: string } }).data.state).toBe("cancelled")
    const s2 = await readyInv(t)
    await post(`/shipments/${s2}/dispatch`, t.cookie, {})
    await post(`/shipments/${s2}/payment`, t.cookie, { method: "qris" }, "key-pay-b001")
    expect(((await (await post(`/shipments/${s2}/cancel`, t.cookie, { reason: "batal" })).json()) as { error: { code: string } }).error.code).toBe("VOID_PAYMENT_FIRST")
    await post(`/shipments/${s2}/payment`, t.cookie, { op: "void_payment", reason: "pelanggan batal" }, "key-void-b001")
    mockFaults.deleteOrder = "refused"
    expect((await post(`/shipments/${s2}/cancel`, t.cookie, { reason: "batal" })).status).toBe(409)
    expect((await detail(t.cookie, s2)).shipment).toMatchObject({ dispatch_state: "issued" })
    const ok = await post(`/shipments/${s2}/cancel`, t.cookie, { reason: "batal" })
    expect(((await ok.json()) as { data: { state: string } }).data.state).toBe("cancelled")
    expect((await detail(t.cookie, s2)).shipment).toMatchObject({ status: "cancelled", counter_payment_status: "voided", custody_stage: "cancelled_local" })
    expect([...mockCreated.values()].find((o) => o.destinationMark === s2.toUpperCase())!.status).toBe("CANCELED")
  })

  it("a courier-canceled (before pickup) issued order can still be cancelled: DELETE refunds once (Public API v2.0.7)", async () => {
    const t = await checkoutGerai("batalkurir")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const order = [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    const afterIssue = mockSeller.balanceIdr
    Object.assign(order, { status: "CANCELED", statusCategory: "CANCELED", courierCanceledBeforePickup: true })
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE shipments SET provider_status = 'cancelled' WHERE slug = ?", slug))
    const deletes0 = mockSeller.deleteCalls
    const res = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "dibatalkan kurir" })
    expect(((await res.json()) as { data: { state: string } }).data.state).toBe("cancelled")
    expect(mockSeller.balanceIdr).toBe(afterIssue + order.cost)
    // A retry (lost response, double tap) never reaches Mengantar again and never credits twice.
    await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "dibatalkan kurir" })
    expect(mockSeller.deleteCalls).toBe(deletes0 + 1)
    expect(mockSeller.balanceIdr).toBe(afterIssue + order.cost)
  })

  it("a courier-canceled order whose DELETE Mengantar refuses is not reported cancelled (the CANCELED read-back proves nothing)", async () => {
    const t = await checkoutGerai("batalkurirtolak")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const order = [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    const before = mockSeller.balanceIdr
    Object.assign(order, { status: "CANCELED", statusCategory: "CANCELED", courierCanceledBeforePickup: true })
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE shipments SET provider_status = 'cancelled' WHERE slug = ?", slug))
    mockFaults.deleteOrder = "refused"
    const res = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "dibatalkan kurir" })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: { code: "CANCEL_REFUSED", message: expect.not.stringMatching(/Order sudah dijemput/) } })
    expect(mockSeller.balanceIdr).toBe(before)
    expect((await detail(t.cookie, slug)).shipment).not.toMatchObject({ status: "cancelled" })
  })

  it("a refused DELETE never finishes the cancel even when the read-back says CANCELED (local status not yet updated)", async () => {
    const t = await checkoutGerai("batalbasi")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const order = [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    const before = mockSeller.balanceIdr
    Object.assign(order, { status: "CANCELED", statusCategory: "CANCELED" })
    mockFaults.deleteOrder = "refused"
    const res = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "kurir batal, status lokal belum masuk" })
    expect(res.status).toBe(409)
    expect(mockSeller.balanceIdr).toBe(before)
    expect((await detail(t.cookie, slug)).shipment).not.toMatchObject({ status: "cancelled" })
  })

  it("a lost DELETE and a still listed CANCELED order never finish the cancel: the next press sends DELETE again and is refunded once", async () => {
    const t = await checkoutGerai("batalkurirputus")
    const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    const cancel = async (slug: string) => (await (await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal" })).json()) as { data?: { state: string }; error?: { code: string; message: string } }
    // Our status does not know yet that the courier canceled it; the DELETE is lost before Mengantar applies it.
    const a = await readyInv(t)
    await post(`/shipments/${a}/dispatch`, t.cookie, {})
    Object.assign(orderOf(a), { status: "CANCELED", statusCategory: "CANCELED", courierCanceledBeforePickup: true })
    const before = mockSeller.balanceIdr
    mockFaults.deleteOrder = "timeout_before_delete"
    expect((await cancel(a)).error).toMatchObject({ code: "CANCEL_NOT_APPLIED", message: expect.stringMatching(/Kurir sudah membatalkan/) })
    expect((await detail(t.cookie, a)).shipment).toMatchObject({ dispatch_state: "issued" })
    expect((await cancel(a)).data?.state).toBe("cancelled")
    expect(mockSeller.balanceIdr).toBe(before + orderOf(a).cost)
    // The same after an unknown outcome, whose own retry only reads back.
    const b = await readyInv(t)
    await post(`/shipments/${b}/dispatch`, t.cookie, {})
    mockFaults.deleteOrder = "timeout_before_delete"
    mockFaults.readBack = "timeout"
    expect((await cancel(b)).error?.code).toBe("CANCEL_UNKNOWN")
    Object.assign(orderOf(b), { status: "CANCELED", statusCategory: "CANCELED", courierCanceledBeforePickup: true })
    expect((await cancel(b)).error?.code).toBe("CANCEL_NOT_APPLIED")
    expect((await cancel(b)).data?.state).toBe("cancelled")
    expect(orderOf(b)).toMatchObject({ isDeleted: true, refunded: true })
  })

  it("two overlapping cancels send one DELETE (the claim is re-checked after the key lookup)", async () => {
    const t = await checkoutGerai("bataldobel")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const deletes0 = mockSeller.deleteCalls
    const [a, b] = await Promise.all([post(`/shipments/${slug}/cancel`, t.cookie, { reason: "dobel 1" }), post(`/shipments/${slug}/cancel`, t.cookie, { reason: "dobel 2" })])
    // The invariant is one DELETE. When the two requests happen to run one after the other, the second finds the
    // shipment cancelled and answers 200 idempotently (no DELETE); when they overlap, it gets 409 CANCEL_IN_PROGRESS.
    expect([a.status, b.status].every((x) => x === 200 || x === 409)).toBe(true)
    expect([a.status, b.status]).toContain(200)
    expect(mockSeller.deleteCalls).toBe(deletes0 + 1)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ status: "cancelled", custody_stage: "cancelled_local" })
  })

  it("cancel with unknown outcome → read-back decides (timeout after delete → cancelled; read-back down → cancel_unknown → later resolved)", async () => {
    const t = await checkoutGerai("batalbelum")
    const a = await readyInv(t)
    await post(`/shipments/${a}/dispatch`, t.cookie, {})
    mockFaults.deleteOrder = "timeout_after_delete"
    expect(((await (await post(`/shipments/${a}/cancel`, t.cookie, { reason: "batal" })).json()) as { data: { state: string } }).data.state).toBe("cancelled")
    const b = await readyInv(t)
    await post(`/shipments/${b}/dispatch`, t.cookie, {})
    mockFaults.deleteOrder = "timeout_after_delete"
    mockFaults.readBack = "timeout"
    const u = await post(`/shipments/${b}/cancel`, t.cookie, { reason: "batal" })
    expect(((await u.json()) as { error: { code: string } }).error.code).toBe("CANCEL_UNKNOWN")
    expect((await detail(t.cookie, b)).shipment).toMatchObject({ dispatch_state: "cancel_unknown" })
    const calls = mockSeller.deleteCalls
    const resolved = await post(`/shipments/${b}/cancel`, t.cookie, { reason: "batal" })
    expect(((await resolved.json()) as { data: { state: string } }).data.state).toBe("cancelled")
    expect(mockSeller.deleteCalls).toBe(calls) // resolved by read-back, DELETE not re-sent
  })

  it("deletedCount decides: 1 finishes without a read-back, 0 (skipped) keeps the INV although Mengantar answered success", async () => {
    const t = await checkoutGerai("batalhitung")
    const a = await readyInv(t)
    await post(`/shipments/${a}/dispatch`, t.cookie, {})
    mockFaults.readBack = "timeout" // still armed after the cancel: nothing was read back
    expect(((await (await post(`/shipments/${a}/cancel`, t.cookie, { reason: "batal" })).json()) as { data: { state: string } }).data.state).toBe("cancelled")
    expect(mockFaults.readBack).toBe("timeout")
    mockFaults.readBack = undefined
    const b = await readyInv(t)
    await post(`/shipments/${b}/dispatch`, t.cookie, {})
    // The courier canceled it, but its tracking does not show "before pickup": Mengantar skips the delete.
    Object.assign([...mockCreated.values()].find((o) => o.destinationMark === b.toUpperCase())!, { status: "CANCELED", statusCategory: "CANCELED" })
    const res = await post(`/shipments/${b}/cancel`, t.cookie, { reason: "batal" })
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("CANCEL_REFUSED")
    expect((await detail(t.cookie, b)).shipment).toMatchObject({ dispatch_state: "issued" })
  })

  it("a refused cancel of a hold records what the read-back shows: the AWB when it was paid meanwhile, the courier's refusal otherwise", async () => {
    const t = await checkoutGerai("bataltahan")
    const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    mockSeller.balanceIdr = 0
    const [a, b] = [await readyInv(t), await readyInv(t)]
    for (const slug of [a, b]) await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    Object.assign(orderOf(a), { isPaid: true, cnote_no: "JT9999000555", status: "PENDING PICKUP" })
    Object.assign(orderOf(b), { status: "error", error: "Not covered" })
    // An idle object: only this cancel can arm the alarm that delivers the AWB to the index and starts its polling.
    await runInDurableObject(t.vault, async (_i: GeraiVaultDO, st) => {
      st.storage.sql.exec("DELETE FROM vault_timers")
      await st.storage.deleteAlarm()
    })
    for (const slug of [a, b]) {
      mockFaults.deleteOrder = "refused"
      expect(((await (await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal" })).json()) as { error: { code: string } }).error.code).toBe("CANCEL_REFUSED")
    }
    await vi.waitFor(async () => expect(await env.DB.prepare("SELECT status, awb_number FROM shipment_index WHERE tenant_id = ? AND slug = ?").bind(t.tenantId, a).first()).toEqual({ status: "ready_for_pickup", awb_number: "JT9999000555" }), { timeout: 5_000 })
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("SELECT 1 FROM vault_timers WHERE name = 'finance_sync'").toArray().length)).toBe(1)
    expect((await detail(t.cookie, a)).shipment).toMatchObject({ dispatch_state: "issued", status: "ready_for_pickup", awb_number: "JT9999000555" })
    expect((await detail(t.cookie, b)).shipment).toMatchObject({ dispatch_state: "failed", status: "draft", awb_number: null })
  })

  it("an order already deleted at Mengantar is cancelled by the read-back, listed as deleted or not at all; after a refused DELETE it stays unknown", async () => {
    const t = await checkoutGerai("batalkosong")
    const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    const a = await readyInv(t)
    await post(`/shipments/${a}/dispatch`, t.cookie, {})
    orderOf(a).isDeleted = true // deleted in Mengantar's own dashboard: the read by its number still lists it
    expect(await (await post(`/shipments/${a}/cancel`, t.cookie, { reason: "batal" })).json()).toMatchObject({ data: { state: "cancelled" } })
    const gone = await readyInv(t)
    await post(`/shipments/${gone}/dispatch`, t.cookie, {})
    mockCreated.delete(orderOf(gone).ORDER_ID) // not listed at all, as the docs say
    expect(await (await post(`/shipments/${gone}/cancel`, t.cookie, { reason: "batal" })).json()).toMatchObject({ data: { state: "cancelled" } })
    const b = await readyInv(t)
    await post(`/shipments/${b}/dispatch`, t.cookie, {})
    orderOf(b).isDeleted = true
    mockFaults.deleteOrder = "refused"
    expect(((await (await post(`/shipments/${b}/cancel`, t.cookie, { reason: "batal" })).json()) as { error: { code: string } }).error.code).toBe("CANCEL_UNKNOWN")
    // The refused DELETE is sent again; now nothing matches and the order reads as deleted.
    const calls = mockSeller.deleteCalls
    expect(((await (await post(`/shipments/${b}/cancel`, t.cookie, { reason: "batal" })).json()) as { data: { state: string } }).data.state).toBe("cancelled")
    expect(mockSeller.deleteCalls).toBe(calls + 1)
  })
})

describe("review fixes (final Carbon pass)", () => {
  it("cancel_unknown, then the courier moves the parcel: the next cancel is refused and the INV is issued again, not wedged", async () => {
    const t = await checkoutGerai("bataljalan")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE shipments SET dispatch_state = 'cancel_unknown', status = 'in_transit', provider_status = 'in_transit' WHERE slug = ?", slug))
    const r = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "pengirim batal" })
    expect(r.status).toBe(409)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("CANNOT_CANCEL")
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "issued", status: "in_transit" })
  })

  it("cancel_unknown + read-back shows the order still active → back to issued (not wedged); printing works again", async () => {
    const t = await checkoutGerai("batalmacet")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    mockFaults.deleteOrder = "timeout_before_delete"
    mockFaults.readBack = "timeout"
    expect(((await (await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal" })).json()) as { error: { code: string } }).error.code).toBe("CANCEL_UNKNOWN")
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "cancel_unknown" })
    // Connectivity back; DELETE never applied: the read-back finds an active order → issued, and the answer says the
    // cancel did not apply (Mengantar refused nothing).
    const r = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal" })
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("CANCEL_NOT_APPLIED")
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "issued" })
  })

  it("reconcile only acts on reconciliation_needed: an issued shipment is untouched", async () => {
    const t = await checkoutGerai("rekonaman")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const before = (await detail(t.cookie, slug)).shipment as { issued_at: number; dispatch_state: string }
    const r = await post(`/shipments/${slug}/reconcile`, t.cookie, {})
    expect(((await r.json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(((await detail(t.cookie, slug)).shipment as { issued_at: number }).issued_at).toBe(before.issued_at)
  })

  it("background pollStatus automatically reconciles stuck reconciliation_needed shipments without manual retry", async () => {
    const t = await checkoutGerai("pollrekon")
    const slug = await readyInv(t)
    mockFaults.order = "timeout_after_create"
    mockFaults.readBack = "timeout"
    const res = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(res.status).toBe(503)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "reconciliation_needed" })

    // Connectivity returns; background status poll reconciles the order via destinationMark automatically.
    const poll = await t.vault.pollStatus(t.tenantId, Date.now())
    expect(poll).toMatchObject({ ok: true, value: { polled: 1, changed: 1, failed: 0 } })
    const after = (await detail(t.cookie, slug)).shipment as { dispatch_state: string; awb_number: string | null }
    expect(after.dispatch_state).toBe("issued")
    expect(after.awb_number).toBeTruthy()
  })

  it("a payment Mengantar accepted whose read-back failed is never sent again", async () => {
    const t = await checkoutGerai("bayarsatukali")
    const slug = await readyInv(t)
    mockSeller.balanceIdr = 0
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    mockSeller.balanceIdr = 50_000
    mockFaults.readBack = "timeout"
    const first = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(first.status).not.toBe(200)
    expect(mockSeller.payUnpaidCalls).toBe(1)
    expect((await journal(t.vault, slug)).filter((j) => j.op === "pay_unpaid").map((j) => j.state)).toEqual(["unknown"])
    // The next attempt only reads the order back: it is paid, so nothing is sent.
    const second = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(((await second.json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(mockSeller.payUnpaidCalls).toBe(1)
  })

  it("a dispatch cut off before its outcome was recorded is read back: not locked, not sent twice", async () => {
    const t = await checkoutGerai("putussatu")
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    // Rewind to the moment after the request left: in flight in storage, and no call in memory owns it.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => {
      st.storage.sql.exec("UPDATE shipments SET dispatch_state = 'issuing_in_flight', updated_at = ? WHERE slug = ?", Date.now() - 5 * 60_000, slug)
      st.storage.sql.exec("UPDATE dispatch_journal SET state = 'in_flight' WHERE slug = ? AND op = 'create_order'", slug)
    })
    const again = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(((await again.json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(mockSeller.createCalls).toBe(1)
    expect((await journal(t.vault, slug)).filter((j) => j.op === "create_order").map((j) => j.state)).toEqual(["done"])
    // A cancel cut off the same way becomes an unknown outcome that the read-back resolves.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("UPDATE shipments SET dispatch_state = 'cancel_in_flight', updated_at = ? WHERE slug = ?", Date.now() - 5 * 60_000, slug))
    // Opening the INV already shows it: the page then offers to continue the cancellation.
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "cancel_unknown" })
    const deletes = mockSeller.deleteCalls
    const cut = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "Salah input alamat" })
    // No DELETE reached Mengantar and none is sent by the read-back: the answer says so instead of "Mengantar refused".
    expect(await cut.json()).toMatchObject({ error: { code: "CANCEL_NOT_APPLIED" } })
    expect(mockSeller.deleteCalls).toBe(deletes)
    const state = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ dispatch_state: string }>("SELECT dispatch_state FROM shipments WHERE slug = ?", slug).one().dispatch_state)
    expect(state).toBe("issued")
    // The next press sends the DELETE.
    expect(((await (await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "Salah input alamat" })).json()) as { data: { state: string } }).data.state).toBe("cancelled")
    expect(mockSeller.deleteCalls).toBe(deletes + 1)
  })

  it("a payment Mengantar accepted whose AWB is not readable yet is never sent again: not by a click, not by the sync", async () => {
    const t = await checkoutGerai("bayarlambat")
    const slug = await readyInv(t)
    mockSeller.balanceIdr = 0
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    mockSeller.balanceIdr = 50_000
    const code = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ c: string }>("SELECT mengantar_order_code AS c FROM shipments WHERE slug = ?", slug).one().c)
    // Mengantar takes the payment; its order view still shows no AWB.
    mockFaults.readBackLagFor = new Set([code])
    expect(await (await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).json()).toMatchObject({ error: { code: "AWB_PENDING" } })
    expect(mockSeller.payUnpaidCalls).toBe(1)
    // More clicks only read back, however often the order still shows no AWB.
    expect(await (await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).json()).toMatchObject({ error: { code: "AWB_PENDING" } })
    expect((await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).status).toBe(409)
    // Neither does the sync, although the synced balance would cover the batch.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("UPDATE mengantar_connections SET synced_balance_idr = 1000000"))
    expect(await t.vault.recoverUnpaid(t.tenantId, Date.now() + 61_000)).toMatchObject({ paid: 0 })
    expect(await t.vault.recoverUnpaid(t.tenantId, Date.now() + 200_000)).toMatchObject({ paid: 0 })
    expect(mockSeller.payUnpaidCalls).toBe(1)
    // Once Mengantar's view catches up the INV is issued, still on that one payment.
    mockFaults.readBackLagFor = undefined
    await t.vault.recoverUnpaid(t.tenantId, Date.now() + 400_000)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "issued" })
    expect(mockSeller.payUnpaidCalls).toBe(1)
  })

  it("pay-unpaid after an unknown outcome reads back first instead of paying again", async () => {
    const t = await checkoutGerai("bayarbelum")
    const slug = await readyInv(t)
    mockSeller.balanceIdr = 0
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    mockSeller.balanceIdr = 50_000
    // Seed an unresolved previous attempt (timeout on pay + read-back).
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, created_at, updated_at) VALUES ('gx-pay-prev', ?, 'pay_unpaid', 'unknown', 1, 1)", slug))
    const calls = mockSeller.payUnpaidCalls
    const r = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(r.status).toBe(409) // read back: still unpaid, nothing paid blindly
    expect(mockSeller.payUnpaidCalls).toBe(calls)
    // The read-back settled the old attempt; the next click may pay.
    const paid = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(((await paid.json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
  })
})

describe("pay-unpaid batch fence (Sol delta B-1 / C-1)", () => {
  async function twoHeldInOneBatch(name: string) {
    const t = await checkoutGerai(name)
    mockSeller.balanceIdr = 0
    const a = await readyInv(t)
    const b = await readyInv(t)
    await post(`/shipments/${a}/dispatch`, t.cookie, {})
    await post(`/shipments/${b}/dispatch`, t.cookie, {})
    // Put both INVs into A's Mengantar batch (pay-unpaid settles the whole batch at once).
    const batch = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => {
      const ba = st.storage.sql.exec<{ id: string; code: string }>("SELECT mengantar_batch_object_id AS id, mengantar_order_code AS code FROM shipments WHERE slug = ?", a).one()
      const bb = st.storage.sql.exec<{ code: string }>("SELECT mengantar_order_code AS code FROM shipments WHERE slug = ?", b).one()
      st.storage.sql.exec("UPDATE shipments SET mengantar_batch_object_id = ? WHERE slug = ?", ba.id, b)
      return { id: ba.id, codeB: bb.code }
    })
    mockCreated.get(batch.codeB)!.batch_id = batch.id
    return { t, a, b, batch }
  }

  it("an unknown attempt through INV A stops INV B of the same batch from paying again", async () => {
    const { t, a, b } = await twoHeldInOneBatch("pagarbatch")
    mockSeller.balanceIdr = 100_000
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES ('gx-pay-a-prev', ?, 'pay_unpaid', 'unknown', '{}', 1, 1)", a))
    const calls = mockSeller.payUnpaidCalls
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(409)
    expect(mockSeller.payUnpaidCalls).toBe(calls)
    // Read back cleanly (still unpaid) settled A's old attempt too: now one payment issues both.
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
    expect((await detail(t.cookie, a)).shipment).toMatchObject({ dispatch_state: "issued" })
  })

  it("PAY_UNPAID_FAILED after only A was paid: A is issued, B stays held and may be paid by the next click", async () => {
    const { t, a, b, batch } = await twoHeldInOneBatch("pagarsebagian")
    mockSeller.balanceIdr = 100_000
    const calls = mockSeller.payUnpaidCalls
    // Only A belongs to the batch at Mengantar while the run fails, so B is left unpaid and readable.
    mockCreated.get(batch.codeB)!.batch_id = "other-batch"
    mockFaults.payUnpaid = "failed_after_pay"
    const res = await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})
    expect(res.status).toBe(402)
    expect((await detail(t.cookie, a)).shipment).toMatchObject({ dispatch_state: "issued", awb_number: expect.any(String) })
    expect((await detail(t.cookie, b)).shipment).toMatchObject({ dispatch_state: "provider_unpaid_hold", awb_number: null })
    mockCreated.get(batch.codeB)!.batch_id = batch.id
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect((await detail(t.cookie, b)).shipment).toMatchObject({ dispatch_state: "issued" })
    expect(mockSeller.payUnpaidCalls).toBe(calls + 2)
  })

  it("paid through A with B unreadable: a later call through B never clears the fence or pays again (Sol R2 #1)", async () => {
    const { t, a, b, batch } = await twoHeldInOneBatch("pagarterbayar")
    mockSeller.balanceIdr = 100_000
    mockFaults.readBackFailFor = new Set([batch.codeB])
    const calls = mockSeller.payUnpaidCalls
    expect((await post(`/shipments/${a}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
    // B is still held locally. Even if Mengantar briefly shows B unpaid (lagging view) while A is issued from the same
    // batch, a call through B stays read-back-only and never pays the batch again.
    mockFaults.readBackFailFor = undefined
    const ob = mockCreated.get(batch.codeB)!
    const saved = { isPaid: ob.isPaid, cnote_no: ob.cnote_no, status: ob.status }
    Object.assign(ob, { isPaid: false, cnote_no: null, status: "UNPAID" })
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(409)
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(409)
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
    Object.assign(ob, saved)
    // Once B reads back, it is recorded issued without another payment.
    mockFaults.readBackFailFor = undefined
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
  })

  it("paid through A while B reads back WITHOUT an AWB (lagging): the fence stays, B never pays again (Sol R3 #1)", async () => {
    const { t, a, b, batch } = await twoHeldInOneBatch("pagarlambat")
    mockSeller.balanceIdr = 100_000
    const calls = mockSeller.payUnpaidCalls
    // Mengantar pays both, but B's order view lags (readable, still unpaid) during A's call and right after it.
    mockFaults.readBackLagFor = new Set([batch.codeB])
    expect((await post(`/shipments/${a}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(409)
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(409)
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
    // Once Mengantar's view catches up, B is recorded issued without another payment.
    mockFaults.readBackLagFor = undefined
    expect((await post(`/shipments/${b}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
  })

  it("two concurrent pay-unpaid calls for sibling INVs pay the batch once", async () => {
    const { t, a, b } = await twoHeldInOneBatch("pagarserentak")
    mockSeller.balanceIdr = 100_000
    const calls = mockSeller.payUnpaidCalls
    const [ra, rb] = await Promise.all([post(`/shipments/${a}/pay-unpaid`, t.cookie, {}), post(`/shipments/${b}/pay-unpaid`, t.cookie, {})])
    expect([ra.status, rb.status].sort()).toEqual([200, 409])
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
  })
})

describe("status projection around issue (final Carbon pass, M2B #2)", () => {
  it("a provider observation during unpaid hold does not turn it into ready_for_pickup; issue then projects it", async () => {
    const { recordProviderObservation } = await import("../../src/do/gerai-vault/status")
    const t = await checkoutGerai("tahanstatus")
    const slug = await readyInv(t)
    mockSeller.balanceIdr = 0
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => recordProviderObservation(s.storage.sql, { slug, eventKey: `obs-${slug}`, source: "webhook", rawCategory: "PENDING PICKUP", mapped: "ready_for_pickup", eventAt: Date.now(), eventAtText: null }, Date.now()))
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ status: "provider_unpaid_hold", dispatch_state: "provider_unpaid_hold" })
    mockSeller.balanceIdr = 100_000
    await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ status: "ready_for_pickup", dispatch_state: "issued" })
  })
})

describe("re-quote of an INV (final Carbon pass, M5 #2)", () => {
  it("re-freezing an unpaid draft moves the draft to the new quote; after payment the INV is locked", async () => {
    const t = await checkoutGerai("ubahtarif")
    const slug = await readyInv(t)
    const first = (await detail(t.cookie, slug)).shipment as { counter_due_idr: number; actual_weight_gram: number }
    const { frozenFrom, parseQuoteInput, runQuote } = await import("../../src/pricing/quote/service")
    const q = await runQuote(env, t.tenantId, parseQuoteInput({ destinationAreaId: DEST, weightGram: 3000, mode: "none" }, "5fc62f5df8f44b34aa4c0d8c"), Date.now())
    const card = q.cards.find((c) => c.serviceCode === "JT" && c.available)!
    expect((await t.vault.freezeQuote(t.tenantId, frozenFrom(slug, q, card))).ok).toBe(true)
    const moved = (await detail(t.cookie, slug)).shipment as { counter_due_idr: number; actual_weight_gram: number }
    expect(moved.actual_weight_gram).toBe(3000)
    expect(moved.counter_due_idr).toBeGreaterThan(first.counter_due_idr)
    await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `rq-${slug}`)
    expect(await t.vault.freezeQuote(t.tenantId, frozenFrom(slug, q, card))).toMatchObject({ ok: false, refused: "SHIPMENT_LOCKED" })
  })

  it("an older quote that finishes freezing last never becomes the dispatched quote (Sol delta B-2)", async () => {
    const t = await checkoutGerai("urutantarif")
    const slug = await readyInv(t)
    const { frozenFrom, parseQuoteInput, runQuote } = await import("../../src/pricing/quote/service")
    const at = Date.now()
    const qOld = await runQuote(env, t.tenantId, parseQuoteInput({ destinationAreaId: DEST, weightGram: 2000, mode: "none" }, ORIGIN), at)
    const qNew = await runQuote(env, t.tenantId, parseQuoteInput({ destinationAreaId: DEST, weightGram: 3000, mode: "none" }, ORIGIN), at + 1000)
    const pick = (q: typeof qOld) => q.cards.find((c) => c.serviceCode === "JT" && c.available)!
    // The newer quote (3 kg) commits first, the older one (2 kg) last: the shipment follows the last commit and dispatch
    // must use exactly that bound quote, never "newest quoted_at".
    expect((await t.vault.freezeQuote(t.tenantId, frozenFrom(slug, qNew, pick(qNew)))).ok).toBe(true)
    expect((await t.vault.freezeQuote(t.tenantId, frozenFrom(slug, qOld, pick(qOld)))).ok).toBe(true)
    const d = (await detail(t.cookie, slug)) as unknown as { shipment: { actual_weight_gram: number; counter_due_idr: number }; quote: { actual_weight_gram: number; counter_due_idr: number } }
    expect(d.shipment.actual_weight_gram).toBe(2000)
    expect(d.quote.actual_weight_gram).toBe(2000)
    expect(d.quote.counter_due_idr).toBe(d.shipment.counter_due_idr)
  })

  it("a re-quote while dispatch awaits pickup registration is refused; the journaled order matches the shipment (Sol delta B-3)", async () => {
    const { mockFaults } = await import("../../src/mengantar/mock")
    const t = await checkoutGerai("tarifbalap")
    const slug = await readyInv(t)
    let open!: () => void
    mockFaults.addressGate = new Promise<void>((r) => (open = r))
    const dispatching = post(`/shipments/${slug}/dispatch`, t.cookie, {})
    await new Promise((r) => setTimeout(r, 50))
    const { frozenFrom, parseQuoteInput, runQuote } = await import("../../src/pricing/quote/service")
    const q = await runQuote(env, t.tenantId, parseQuoteInput({ destinationAreaId: DEST, weightGram: 3000, mode: "none" }, ORIGIN), Date.now())
    const card = q.cards.find((c) => c.serviceCode === "JT" && c.available)!
    expect(await t.vault.freezeQuote(t.tenantId, frozenFrom(slug, q, card))).toMatchObject({ ok: false, refused: "SHIPMENT_LOCKED" })
    open()
    expect((await dispatching).status).toBe(200)
    const d = (await detail(t.cookie, slug)) as unknown as { shipment: { actual_weight_gram: number; dispatch_state: string } }
    expect(d.shipment).toMatchObject({ actual_weight_gram: 1000, dispatch_state: "issued" })
    const sent = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => JSON.parse(s.storage.sql.exec<{ request_json: string }>("SELECT request_json FROM dispatch_journal WHERE slug = ? AND op = 'create_order'", slug).one().request_json) as { orders: Array<{ weight: number }> })
    expect(sent.orders[0]!.weight).toBe(1)
  })
})

describe("INV page re-quote (expired or refused INV)", () => {
  type Card = { serviceCode: string; available: boolean; counterDueIdr: number; codCollectionTotalIdr: number; senderCodPayableIdr: number }
  type Vault = Awaited<ReturnType<typeof checkoutGerai>>["vault"]
  const expire = (vault: Vault) => runInDurableObject(vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE quote_snapshots SET expires_at = 1"))
  const code = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code
  const cards = async (cookie: string, slug: string) => ((await (await post(`/shipments/${slug}/requote`, cookie, {})).json()) as { data: { cards: Card[]; serviceCode: string; paidIdr: number | null } }).data

  it("an expired quote refuses the payment before anything is recorded; a re-quote makes the INV payable and issuable", async () => {
    const t = await checkoutGerai("kedaluwarsa")
    const slug = await readyInv(t)
    await expire(t.vault)
    expect(await code(await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `exp-${slug}-1`))).toBe("QUOTE_EXPIRED")
    expect(await detail(t.cookie, slug)).toMatchObject({ shipment: { counter_payment_status: "unpaid" }, receipts: [] })
    const list = await cards(t.cookie, slug)
    expect(list).toMatchObject({ serviceCode: "JT", paidIdr: null })
    const jt = list.cards.find((c) => c.serviceCode === "JT")!
    // Amounts other than the ones on screen are never frozen.
    expect(await code(await post(`/shipments/${slug}/requote`, t.cookie, { ...jt, counterDueIdr: jt.counterDueIdr - 1 }))).toBe("PRICE_CHANGED")
    expect((await post(`/shipments/${slug}/requote`, t.cookie, jt)).status).toBe(200)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `exp-${slug}-1`)).status).toBe(200)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
  })

  it("a quote from the old pickup area takes no money and issues nothing after the outlet moved; an issued INV is not affected", async () => {
    const t = await checkoutGerai("pindahgerai")
    const issued = await readyInv(t)
    expect((await post(`/shipments/${issued}/dispatch`, t.cookie, {})).status).toBe(200)
    const slug = await readyInv(t)
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE tenant_outlets SET mengantar_area_id = ? WHERE is_default = 1", DEST))
    expect(await code(await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `pindah-${slug}`))).toBe("QUOTE_EXPIRED")
    expect(await code(await post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toBe("QUOTE_EXPIRED")
    expect((await post(`/shipments/${issued}/payment`, t.cookie, { method: "qris" }, `pindah-${issued}`)).status).toBe(200)
    const jt = (await cards(t.cookie, slug)).cards.find((c) => c.available)!
    expect((await post(`/shipments/${slug}/requote`, t.cookie, jt)).status).toBe(200)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `pindah-${slug}`)).status).toBe(200)
  })

  it("an issued unpaid INV is still payable after its quote expired", async () => {
    const t = await checkoutGerai("bayarnanti")
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    await expire(t.vault)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `late-${slug}`)).status).toBe(200)
    expect(await code(await post(`/shipments/${slug}/requote`, t.cookie, {}))).toBe("SHIPMENT_LOCKED")
  })

  it("a paid, refused INV: same amount → re-quoted and issued with the first payment; another amount → refused until the payment is voided", async () => {
    const t = await checkoutGerai("lunasditolak")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `paid-${slug}`)
    mockFaults.order = "validation_error"
    expect(await code(await post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toBe("PROVIDER_REJECTED")
    await expire(t.vault)
    expect(await code(await post(`/shipments/${slug}/dispatch`, t.cookie, {}))).toBe("QUOTE_EXPIRED")

    const list = await cards(t.cookie, slug)
    const jt = list.cards.find((c) => c.serviceCode === "JT")!
    const other = list.cards.find((c) => c.available && c.counterDueIdr !== jt.counterDueIdr)!
    expect(list.paidIdr).toBe(jt.counterDueIdr)
    const before = await detail(t.cookie, slug)
    expect(await code(await post(`/shipments/${slug}/requote`, t.cookie, other))).toBe("PAID_AMOUNT_DIFFERS")
    expect(await detail(t.cookie, slug)).toMatchObject({ shipment: { service_code: "JT", counter_due_idr: jt.counterDueIdr, counter_payment_status: "paid" }, receipts: before.receipts })

    expect((await post(`/shipments/${slug}/requote`, t.cookie, jt)).status).toBe(200)
    expect(await detail(t.cookie, slug)).toMatchObject({ shipment: { dispatch_state: "draft", dispatch_error: null, counter_payment_status: "paid" }, receipts: before.receipts })

    // Another courier at another price: void (recorded), re-quote, pay the new amount once.
    await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "ganti ekspedisi" }, `void-${slug}`)
    expect((await post(`/shipments/${slug}/requote`, t.cookie, other)).status).toBe(200)
    // A second screen that still shows the old bill cannot record it against the re-quoted INV.
    expect(await code(await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris", expectedDueIdr: jt.counterDueIdr }, `paid2-${slug}`))).toBe("AMOUNT_CHANGED")
    expect((await detail(t.cookie, slug)).receipts).toHaveLength(2)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris", expectedDueIdr: other.counterDueIdr }, `paid2-${slug}`)).status).toBe(200)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const d = await detail(t.cookie, slug)
    expect(d.shipment).toMatchObject({ dispatch_state: "issued", service_code: other.serviceCode, counter_total_paid_idr: other.counterDueIdr })
    expect(d.receipts.map((r) => [r.event, r.amount_idr])).toEqual([["mark_paid", jt.counterDueIdr], ["void_payment", jt.counterDueIdr], ["mark_paid", other.counterDueIdr]])
    expect((await journal(t.vault, slug)).map((j) => [j.idempotency_key, j.state])).toEqual([[`gx-${slug}-1`, "failed"], [`gx-${slug}-2`, "done"]])
  })

  it("Kasir re-quotes with customer amounts only", async () => {
    const t = await checkoutGerai("kasirulang")
    const slug = await readyInv(t)
    const k = await appUser("kasir.ulang@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const list = await cards(k.cookie, slug)
    expect(list.cards.some((c) => c.available)).toBe(true)
    expect(ownerOnlyKeysIn(list)).toEqual([])
    const res = await post(`/shipments/${slug}/requote`, k.cookie, list.cards.find((c) => c.serviceCode === "JT")!)
    expect(res.status).toBe(200)
    expect(ownerOnlyKeysIn(await res.json())).toEqual([])
  })
})

// The customer paid in time, the resi was not issued, and today's price is higher: the gerai may bear the difference (spec 03 §1.1).
describe("the gerai bears the price difference of a paid INV", () => {
  type Card = { serviceCode: string; available: boolean; counterDueIdr: number; codCollectionTotalIdr: number; senderCodPayableIdr: number; estimatedProfitIdr?: number }
  type T = Awaited<ReturnType<typeof checkoutGerai>>
  type Err = { error: { code: string; message: string } }
  const requote = (cookie: string, slug: string, b: unknown = {}) => post(`/shipments/${slug}/requote`, cookie, b)
  const cards = async (cookie: string, slug: string) => ((await (await requote(cookie, slug)).json()) as { data: { cards: Card[]; paidIdr: number | null } }).data
  const card = async (cookie: string, slug: string, code: string) => (await cards(cookie, slug)).cards.find((c) => c.serviceCode === code)!
  const refusal = async (r: Response) => ({ status: r.status, code: ((await r.json()) as Err).error.code })
  const audits = (vault: T["vault"]) =>
    runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ actor_id: string; metadata_json: string }>("SELECT actor_id, metadata_json FROM audit_logs WHERE action = 'shipment.requote' ORDER BY rowid").toArray().map((a): Record<string, unknown> => ({ actor: a.actor_id, ...(JSON.parse(a.metadata_json) as Record<string, unknown>) })))
  const quotes = (vault: T["vault"]) => runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM quote_snapshots").one().n)
  /** Paid by QRIS at J&T (Rp12.500 + packing Rp3.000), not issued, quote expired. */
  const paidInv = async (name: string, quote: Record<string, unknown> = {}) => {
    const t = await checkoutGerai(name)
    const slug = await readyInv(t, quote)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `pay-${slug}`)).status).toBe(200)
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE quote_snapshots SET expires_at = 1"))
    return { t, slug, before: await detail(t.cookie, slug) }
  }
  const cashier = async (t: T, name: string) => {
    const k = await appUser(`${name}@contoh.test`)
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    return k
  }

  it("owner: a higher price is absorbed as promo, the receipt and the paid amount stay, the margin drops by exactly X, and it is audited", async () => {
    const { t, slug, before } = await paidInv("tanggungsatu")
    const sc = await card(t.cookie, slug, "SiCepat")
    const x = sc.counterDueIdr - 15_500
    expect(x).toBe(500)
    expect((await requote(t.cookie, slug, { ...sc, absorbIdr: x })).status).toBe(200)
    const d = await detail(t.cookie, slug)
    expect(d.shipment).toMatchObject({ service_code: "SiCepat", publish_shipping_idr: 13_000, promo_discount_idr: x, counter_due_idr: 15_500, counter_total_paid_idr: 15_500, counter_payment_status: "paid", dispatch_state: "draft" })
    expect(d.shipment.estimated_profit_idr).toBe(sc.estimatedProfitIdr! - x)
    expect(d.receipts).toEqual(before.receipts)
    const log = await audits(t.vault)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ slug, service: "SiCepat", due: 15_500, paid: true, absorbed: x })
    expect(log[0]!.actor).toBeTruthy()
    // A second tap of the same click never adds X twice.
    expect((await requote(t.cookie, slug, { ...sc, absorbIdr: x })).status).toBe(200)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ promo_discount_idr: x, counter_due_idr: 15_500 })
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    expect(await detail(t.cookie, slug)).toMatchObject({ shipment: { dispatch_state: "issued" }, receipts: before.receipts })
  })

  it("never automatic: without the owner's click the higher price stays refused and nothing is written", async () => {
    const { t, slug } = await paidInv("tanggungdua")
    const sc = await card(t.cookie, slug, "SiCepat")
    const n = await quotes(t.vault)
    expect(await refusal(await requote(t.cookie, slug, sc))).toEqual({ status: 409, code: "PAID_AMOUNT_DIFFERS" })
    for (const bad of [0, -1, 1.5, "500", null]) expect(await refusal(await requote(t.cookie, slug, { ...sc, absorbIdr: bad }))).toEqual({ status: 422, code: "INVALID_AMOUNT" })
    expect(await quotes(t.vault)).toBe(n)
    expect(await audits(t.vault)).toEqual([])
  })

  it("a promo at the counter is the owner's to give: a Kasir asking for one through the API is refused, a normal quote is not", async () => {
    const t = await checkoutGerai("promokasir")
    const k = await cashier(t, "kasir.promo")
    const quote = { destinationAreaId: DEST, weightGram: 1000, mode: "none", serviceCode: "JT", packingIdr: 3000 }
    const r = await post("/quotes/freeze", k.cookie, { ...quote, promoIdr: 1000 })
    expect(r.status).toBe(403)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("OWNER_ONLY")
    expect((await post("/quotes/freeze", k.cookie, quote)).status).toBe(201)
    expect((await post("/quotes/freeze", t.cookie, { ...quote, promoIdr: 1000 })).status).toBe(201)
  })

  it("Kasir is refused, told to ask the owner, and sees no cost or margin", async () => {
    const { t, slug, before } = await paidInv("tanggungkasir")
    const k = await cashier(t, "kasir.tanggung")
    const list = await cards(k.cookie, slug)
    expect(ownerOnlyKeysIn(list)).toEqual([])
    const sc = list.cards.find((c) => c.serviceCode === "SiCepat")!
    const r = await requote(k.cookie, slug, { ...sc, absorbIdr: 500 })
    expect(r.status).toBe(403)
    const e = ((await r.json()) as Err).error
    expect(e.code).toBe("OWNER_ONLY")
    expect(e.message).toContain("Minta pemilik")
    expect(await detail(t.cookie, slug)).toEqual({ ...before, serverNow: expect.any(Number) })
    // After the owner absorbed it, the Kasir issues the resi and still sees customer amounts only.
    expect((await requote(t.cookie, slug, { ...sc, absorbIdr: 500 })).status).toBe(200)
    const seen = await detail(k.cookie, slug)
    expect(seen.shipment).toMatchObject({ promo_discount_idr: 500, counter_due_idr: 15_500 })
    expect(ownerOnlyKeysIn(seen)).toEqual([])
    expect((await post(`/shipments/${slug}/dispatch`, k.cookie, {})).status).toBe(200)
  })

  it("X above the promo cap is refused, for Non-COD and for COD where the promo covers only packing and service fee", async () => {
    for (const [name, quote, cap] of [["tanggungbatas", {}, 16_000], ["tanggungcod", { mode: "buyer_bears_fee", codGoodsIdr: 150_000 }, 3_000]] as const) {
      const { t, slug } = await paidInv(name, quote)
      const sc = await card(t.cookie, slug, "SiCepat")
      expect(sc.counterDueIdr).toBe(cap)
      const n = await quotes(t.vault)
      expect(await refusal(await requote(t.cookie, slug, { ...sc, absorbIdr: cap + 1 }))).toEqual({ status: 422, code: "PROMO_EXCEEDS_DUE" })
      expect(await quotes(t.vault)).toBe(n)
    }
  })

  it("an amount that is not exactly today's difference → PRICE_CHANGED; equal and lower prices behave as before", async () => {
    const { t, slug, before } = await paidInv("tanggunggeser")
    const all = await cards(t.cookie, slug)
    const by = (c: string) => all.cards.find((x) => x.serviceCode === c)!
    const moved = { status: 409, code: "PRICE_CHANGED" }
    // The price moved again: the screen showed Rp200 less, with the difference that belonged to it.
    expect(await refusal(await requote(t.cookie, slug, { ...by("SiCepat"), counterDueIdr: by("SiCepat").counterDueIdr - 200, absorbIdr: 300 }))).toEqual(moved)
    expect(await refusal(await requote(t.cookie, slug, { ...by("SiCepat"), absorbIdr: 499 }))).toEqual(moved)
    expect(await refusal(await requote(t.cookie, slug, { ...by("SiCepat"), absorbIdr: 501 }))).toEqual(moved)
    expect(await refusal(await requote(t.cookie, slug, { ...by("JT"), absorbIdr: 1 }))).toEqual(moved)
    expect(await refusal(await requote(t.cookie, slug, { ...by("JNE"), absorbIdr: 500 }))).toEqual(moved)
    expect(await detail(t.cookie, slug)).toEqual({ ...before, serverNow: expect.any(Number) })
    expect(await refusal(await requote(t.cookie, slug, by("JNE")))).toEqual({ status: 409, code: "PAID_AMOUNT_DIFFERS" })
    expect((await requote(t.cookie, slug, by("JT"))).status).toBe(200)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ promo_discount_idr: 0, counter_due_idr: 15_500 })
    expect((await audits(t.vault))[0]).not.toHaveProperty("absorbed")
  })

  it("an absorbed difference is not carried into the next re-quote; the outlet's own promo is", async () => {
    const { t, slug } = await paidInv("tanggungulang", { promoIdr: 500 })
    const sc = await card(t.cookie, slug, "SiCepat")
    expect((await requote(t.cookie, slug, { ...sc, absorbIdr: sc.counterDueIdr - 15_000 })).status).toBe(200)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ promo_discount_idr: 1_000, counter_due_idr: 15_000 })
    // J&T is again at the paid amount, not "Rp500 too much".
    expect((await card(t.cookie, slug, "JT")).counterDueIdr).toBe(15_000)
    expect((await card(t.cookie, slug, "SiCepat")).counterDueIdr).toBe(sc.counterDueIdr)
    await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "ganti ekspedisi" }, `void-${slug}`)
    // The void alone keeps the bill (a payment entered with the wrong method is recorded again at the same amount).
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ counter_due_idr: 15_000, counter_payment_status: "unpaid" })
    // Nothing is paid any more, so there is no difference to bear; the next customer payment is the full price.
    expect(await refusal(await requote(t.cookie, slug, { ...sc, absorbIdr: 500 }))).toEqual({ status: 409, code: "PAYMENT_CHANGED" })
    expect((await requote(t.cookie, slug, sc)).status).toBe(200)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ promo_discount_idr: 500, counter_due_idr: sc.counterDueIdr, counter_payment_status: "unpaid" })
  })

  it("a payment voided while the quote runs: the object never puts the difference on an unpaid INV", async () => {
    const { t, slug } = await paidInv("tanggungbalap")
    const { frozenFrom, parseQuoteInput, runQuote } = await import("../../src/pricing/quote/service")
    const q = await runQuote(env, t.tenantId, parseQuoteInput({ destinationAreaId: DEST, weightGram: 1000, mode: "none", packingIdr: 3000, promoIdr: 500 }, ORIGIN), Date.now())
    await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "batal bayar" }, `void-${slug}`)
    expect(await t.vault.freezeQuote(t.tenantId, frozenFrom(slug, q, q.cards.find((c) => c.serviceCode === "SiCepat")!), { actorId: "u", absorbedIdr: 500 })).toMatchObject({ ok: false, refused: "PAYMENT_CHANGED" })
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ service_code: "JT", promo_discount_idr: 0 })
  })
})

describe("rate limits and projection", () => {
  it("per-tenant issue and cancel rate limits (20/min) in the object", async () => {
    const t = await checkoutGerai("lajusatu")
    const slug = await readyInv(t)
    // The window is the wall-clock minute: start with ≥ 10 s left so the seeded window cannot roll over mid-test.
    if (Date.now() % 60_000 > 50_000) await new Promise((r) => setTimeout(r, 60_000 - (Date.now() % 60_000) + 50))
    const w = Math.floor(Date.now() / 60_000) * 60_000
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => {
      s.storage.sql.exec("CREATE TABLE IF NOT EXISTS vault_rate (op TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)")
      s.storage.sql.exec("INSERT INTO vault_rate (op, window_start, count) VALUES ('issue', ?, 20), ('cancel', ?, 20)", w, w)
    })
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(429)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("ISSUE_RATE_LIMITED")
    expect(mockSeller.createCalls).toBe(0)
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE vault_rate SET count = 0 WHERE op = 'issue'"))
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    // Re-seed the cancel window for the current minute (the dispatch above may have taken a few seconds).
    const w2 = Math.floor(Date.now() / 60_000) * 60_000
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE vault_rate SET window_start = ?, count = 20 WHERE op = 'cancel'", w2))
    const c = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal" })
    expect(((await c.json()) as { error: { code: string } }).error.code).toBe("CANCEL_RATE_LIMITED")
  })

  it("Kasir detail has customer amounts only", async () => {
    const t = await checkoutGerai("proyeksi")
    const slug = await readyInv(t)
    const k = await appUser("kasir.proyeksi@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const body = await (await appGet(`/shipments/${slug}`, k.cookie)).json()
    expect(ownerOnlyKeysIn(body)).toEqual([])
    expect((body as Detail).data.shipment.counter_due_idr).toBe(15500)
    const owner = (await detail(t.cookie, slug)).shipment
    expect(owner).toMatchObject({ estimated_profit_idr: 5500, gerai_shipping_cost_idr: 10000 })
  })
})

describe("shipment_index from the real projection (versioned absolute upserts)", () => {
  it("lost ack + retry, restart, and a stale version never move D1 backwards", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("indekssatu")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    await evictDurableObject(t.vault) // restart before (or after) the alarm flush
    await t.vault.flushOutbox(Date.now() + 60_000)
    const sel = () => env.DB.prepare("SELECT status, awb_number, version FROM shipment_index WHERE tenant_id = ? AND slug = ?").bind(t.tenantId, slug).first<{ status: string; awb_number: string; version: number }>()
    const cur = (await sel())!
    expect(cur.status).toBe("ready_for_pickup")
    // Versions the object published for this INV: draft (1) → issuing → issued, strictly increasing.
    expect(cur.version).toBeGreaterThanOrEqual(2)
    const row = (version: number, status: string): OutboxRow => ({ id: 0, topic: "shipment_index", entity_key: slug, version, payload_json: JSON.stringify({ awb_number: null, courier_code: "JT", status, created_at: 1, updated_at: 1 }), attempts: 0, next_attempt_at: 0 })
    // Lost ack: the same version is delivered again → no change. A stale version arriving late → ignored.
    await d1UpsertStatement(env.DB, t.tenantId, row(cur.version, "draft")).run()
    await d1UpsertStatement(env.DB, t.tenantId, row(1, "draft")).run()
    expect(await sel()).toEqual(cur)
    // Every later status change in the object republishes with a higher version.
    await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal" })
    await t.vault.flushOutbox(Date.now() + 60_000)
    const after = (await sel())!
    expect(after.status).toBe("cancelled")
    expect(after.version).toBeGreaterThan(cur.version)
  })
})

describe("rotation fence during checkout (TASK-205 ↔ TASK-304)", () => {
  it("dispatch is refused while the seller key is being rotated; no Mengantar call", async () => {
    const t = await checkoutGerai("rotasiterbit")
    const slug = await readyInv(t)
    await t.vault.beginKeyRotation(t.tenantId, { actorId: "sa", reason: "uji", now: Date.now() })
    const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(r.status).toBe(409)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("KEY_ROTATING")
    expect(mockSeller.createCalls).toBe(0)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "draft" })
  })

  it("DEC-251 Sol R2-1: /parties refuses a recipient outside the quoted district (before any payment)", async () => {
    const t = await checkoutGerai("partyarea")
    const f = await post("/quotes/freeze", t.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none", serviceCode: "JT" })
    const slug = ((await f.json()) as { data: { slug: string } }).data.slug
    // The recipient moves to another district while the quote is frozen.
    await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE recipient_contacts SET mengantar_area_id = ? WHERE id = ?", ORIGIN, t.recipient)
    })
    const p = await post(`/shipments/${slug}/parties`, t.cookie, { senderId: t.sender, recipientId: t.recipient, content: "Pakaian", prohibitedAck: true })
    expect(p.status).toBe(422)
    expect(((await p.json()) as { error: { field_errors: Record<string, string> } }).error.field_errors.recipientId).toBe("Kecamatan penerima berbeda dengan tujuan ongkir. Cek ongkir lagi.")
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ counter_payment_status: "unpaid", recipient_contact_id: null })
  })
})
