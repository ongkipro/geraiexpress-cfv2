// Issuing, paying and cancelling never end in a false or nameless refusal when the Mengantar docs name the cause: one
// create at a time for J&T and SiCepat, refusals read by status and field in both languages, the saved dropshipper, and
// the Anteraja 5-minute rule before the payment is touched. Refusals are the mock's; none was observed live.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { isClosedDestination, refusalText, rejectedMessage, rejectionCopy, type RefusedOrder } from "../../src/do/gerai-vault/dispatch"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockDropshippers, mockFaults, mockLog, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { appGet, appPost } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "./helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
type Answer = { status: number; data?: { state: string; awb: string | null }; error?: { code: string; message: string } }
const call = async (cookie: string, path: string, body: unknown = {}, key?: string): Promise<Answer> => {
  const r = await post(path, cookie, body, key)
  return { status: r.status, ...((await r.json()) as Omit<Answer, "status">) }
}
const dispatch = (t: T, slug: string, cookie = t.cookie) => call(cookie, `/shipments/${slug}/dispatch`)
const cancel = (t: T, slug: string) => call(t.cookie, `/shipments/${slug}/cancel`, { reason: "alamat salah" })
const sql = <R extends Record<string, SqlStorageValue>>(t: T, q: string, ...b: SqlStorageValue[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...b).toArray())
const shipment = async (t: T, slug: string) => (await sql<{ dispatch_state: string; counter_payment_status: string; dispatch_error: string | null }>(t, "SELECT dispatch_state, counter_payment_status, dispatch_error FROM shipments WHERE slug = ?", slug))[0]!
const journal = (t: T, slug: string, op: string) => sql<{ idempotency_key: string; state: string; error: string | null; request_json: string }>(t, "SELECT idempotency_key, state, error, request_json FROM dispatch_journal WHERE slug = ? AND op = ? ORDER BY created_at, rowid", slug, op)
const slots = async (t: T) => (await sql<{ time_id: string }>(t, "SELECT time_id FROM pickup_time_slots")).map((r) => r.time_id)
const creates = (courier: string) => mockLog.filter((l) => l.path === "/order" && l.method === "POST" && l.body.courier === courier)
const refuse = (status: number, body: Record<string, unknown>) => void (mockFaults.orderRefusal = { status, body: { success: false, ...body } })
/** Holds the next create at Mengantar until the returned function is called. */
const hold = () => {
  let open!: () => void
  mockFaults.orderGate = new Promise<void>((r) => (open = r))
  return open
}
/** A gerai whose pickup address and slot are registered, so the next issue goes straight to its create. */
const warm = async (name: string) => {
  const t = await checkoutGerai(name)
  expect((await dispatch(t, await readyInv(t))).data?.state).toBe("issued")
  mockLog.length = 0
  mockSeller.createCalls = 0
  return t
}
const SPX = { serviceCode: "spx", declaredValueIdr: 100_000 }

describe("one create at a time (J&T, SiCepat)", () => {
  it("two J&T creates never overlap, nothing is journaled while waiting, and another courier does not wait", { timeout: 20_000 }, async () => {
    const t = await warm("antrejt")
    const [a, b, other] = [await readyInv(t), await readyInv(t), await readyInv(t, { serviceCode: "iDexpress" })]
    const open = hold()
    const first = dispatch(t, a)
    await vi.waitFor(() => expect(creates("JT")).toHaveLength(1))
    const second = dispatch(t, b)
    expect((await dispatch(t, other)).data?.state).toBe("issued")
    await new Promise((r) => setTimeout(r, 300))
    expect(creates("JT")).toHaveLength(1)
    expect(await journal(t, b, "create_order")).toEqual([])
    open()
    expect((await first).data?.state).toBe("issued")
    expect((await second).data?.state).toBe("issued")
    expect(mockSeller.createCalls).toBe(3)
  })

  it("SiCepat waits too, although Mengantar promises no refusal for it", { timeout: 20_000 }, async () => {
    const t = await warm("antresicepat")
    const [a, b] = [await readyInv(t, { serviceCode: "SiCepat" }), await readyInv(t, { serviceCode: "SiCepat" })]
    const open = hold()
    const first = dispatch(t, a)
    await vi.waitFor(() => expect(creates("SiCepat")).toHaveLength(1))
    const second = dispatch(t, b)
    await new Promise((r) => setTimeout(r, 300))
    expect(creates("SiCepat")).toHaveLength(1)
    open()
    expect([(await first).data?.state, (await second).data?.state]).toEqual(["issued", "issued"])
  })

  it("a price that runs out while waiting is never sent", { timeout: 20_000 }, async () => {
    const t = await warm("antrehabis")
    const [a, b] = [await readyInv(t), await readyInv(t)]
    const open = hold()
    const first = dispatch(t, a)
    await vi.waitFor(() => expect(creates("JT")).toHaveLength(1))
    await sql(t, "UPDATE quote_snapshots SET expires_at = ? WHERE shipment_slug = ?", Date.now() + 1_500, b)
    const second = dispatch(t, b)
    await new Promise((r) => setTimeout(r, 1_700))
    open()
    expect((await first).data?.state).toBe("issued")
    expect(await second).toMatchObject({ status: 409, error: { code: "QUOTE_EXPIRED" } })
    expect(await journal(t, b, "create_order")).toEqual([])
    expect((await shipment(t, b)).dispatch_state).toBe("draft")
  })

  it("a gerai suspended while waiting sends nothing, and the refused turn does not block the next", { timeout: 20_000 }, async () => {
    const t = await warm("antrebeku")
    const [a, b] = [await readyInv(t), await readyInv(t)]
    const open = hold()
    const first = dispatch(t, a)
    await vi.waitFor(() => expect(creates("JT")).toHaveLength(1))
    const second = dispatch(t, b)
    await new Promise((r) => setTimeout(r, 200))
    const status = (v: string) => env.DB.prepare("UPDATE tenants SET status = ? WHERE id = ?").bind(v, t.tenantId).run()
    await status("suspended")
    open()
    expect((await first).data?.state).toBe("issued")
    expect(await second).toMatchObject({ status: 403, error: { code: "TENANT_SUSPENDED" } })
    await status("active")
    expect((await dispatch(t, b)).data?.state).toBe("issued")
  })

  it("a key replaced while waiting sends nothing and journals nothing; the next press uses the new key", { timeout: 20_000 }, async () => {
    const t = await warm("antrekunci")
    const [a, b] = [await readyInv(t), await readyInv(t)]
    const open = hold()
    const first = dispatch(t, a)
    await vi.waitFor(() => expect(creates("JT")).toHaveLength(1))
    const second = dispatch(t, b)
    await new Promise((r) => setTimeout(r, 300))
    await sql(t, "UPDATE mengantar_connections SET key_version = key_version + 1")
    open()
    await first
    expect(await second).toMatchObject({ status: 409, error: { code: "KEY_ROTATING" } })
    expect(await journal(t, b, "create_order")).toEqual([])
    expect(creates("JT")).toHaveLength(1)
  })

  it("a lost create frees its turn; its resend waits for the running create of the same courier", { timeout: 30_000 }, async () => {
    const t = await warm("antrehilang")
    const [a, b, c] = [await readyInv(t), await readyInv(t), await readyInv(t)]
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    expect(await dispatch(t, a)).toMatchObject({ status: 503, error: { code: "RECONCILIATION_PENDING" } })
    expect((await dispatch(t, b)).data?.state).toBe("issued")
    mockLog.length = 0
    const open = hold()
    const running = dispatch(t, c)
    await vi.waitFor(() => expect(creates("JT")).toHaveLength(1))
    const resend = call(t.cookie, `/shipments/${a}/reconcile`)
    await new Promise((r) => setTimeout(r, 300))
    expect(creates("JT")).toHaveLength(1)
    open()
    expect((await running).data?.state).toBe("issued")
    expect((await resend).data?.state).toBe("issued")
    expect([...mockCreated.values()].filter((o) => o.destinationMark === a.toUpperCase())).toHaveLength(1)
  })

  it("a busy account (Seller Web runs a batch) says press again, not refused; the next press makes the only order", async () => {
    const t = await warm("antreluar")
    const slug = await readyInv(t)
    refuse(409, { message: "Sedang ada proses pembuatan order JT Premium yang berjalan." })
    expect(await dispatch(t, slug)).toMatchObject({ status: 409, error: { code: "PROVIDER_BUSY", message: "Mengantar masih memproses resi lain untuk kurir ini. Tekan lagi sebentar lagi." } })
    expect((await shipment(t, slug)).dispatch_error).toBe("Mengantar masih memproses resi lain untuk kurir ini. Tekan lagi sebentar lagi.")
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
    expect(mockSeller.createCalls).toBe(1)
  })
})

describe("refusals read by status and field", () => {
  const PICKUP: RefusedOrder = { courier: "JT", pickup: "scheduledPickup" }
  const DROP: RefusedOrder = { courier: "JNE", pickup: "dropOff" }
  const cases: Array<[string, Record<string, unknown>, RefusedOrder, string]> = [
    ["Double Coverage before a closed list", { message: "Tidak ada order yang dibuat", ordersClosedDestination: [{ message: "Double Coverage Area aktif" }] }, PICKUP, "AREA_RESTRICTED"],
    ["return address", { message: "Different return address outside Java is no longer supported." }, PICKUP, "PICKUP_RETURN_ADDRESS"],
    ["Sunday before the pickup time", { message: "Ekspedisi Anteraja tidak mendukung penjemputan pada hari Minggu" }, { courier: "anteraja", pickup: "scheduledPickup" }, "PICKUP_DAY_CLOSED"],
    ["90 minutes, Indonesian", { message: "Waktu Penjemputan harus minimal 90 menit dari sekarang" }, PICKUP, "PICKUP_TIME_REJECTED"],
    ["90 minutes, English", { message: "Pickup time must be at least 90 minutes from now" }, PICKUP, "PICKUP_TIME_REJECTED"],
    ["SPX names its open slots", { message: "The time is not available, choose 09:00 - 12:00 or 13:00 - 16:00" }, { courier: "spx", pickup: "scheduledPickup" }, "PICKUP_TIME_REJECTED"],
    ["the same text for another courier is unknown", { message: "The time is not available, choose 09:00 - 12:00 or 13:00 - 16:00" }, PICKUP, "ORDER_REJECTED"],
    ["address gone", { message: "Pickup address not found" }, DROP, "PICKUP_ADDRESS_REJECTED"],
    ["address without area", { message: "Pickup address has no area. Complete the address first." }, PICKUP, "PICKUP_ADDRESS_REJECTED"],
    ["dropshipper by field", { message: "Data tidak valid", errors: [{ order: 1, path: "orders[0].dropShipper", message: "x" }] }, { ...PICKUP, dropShipper: true }, "DROPSHIPPER_REJECTED"],
    ["dropshipper not sent", { message: "Data tidak valid", errors: [{ path: "orders[0].dropShipper" }] }, PICKUP, "ORDER_REJECTED"],
    ["closed destination, Indonesian", { message: "Tidak ada order yang dibuat", ordersClosedDestination: [{ message: "Kurir tidak dapat mengirim" }] }, PICKUP, "DESTINATION_CLOSED"],
    ["an empty closed list says nothing", { message: "Tidak ada order yang dibuat", ordersClosedDestination: [] }, PICKUP, "ORDER_REJECTED"],
    ["phone field", { message: "Error in orders", errors: ["orders[Siti] customerPhone is required"] }, PICKUP, "PHONE_INVALID"],
    ["COD field of a COD order", { message: "Error in orders", errorsFront: ["Nilai COD tidak sesuai"] }, { ...PICKUP, cod: true }, "COD_REJECTED"],
    ["COD named on a Non-COD order", { message: "Error in orders", errors: ["COD or goodsValue is required"] }, PICKUP, "ORDER_REJECTED"],
    ["weight field", { message: "Error in orders", errors: ["orders[Siti] weight does not match"] }, PICKUP, "WEIGHT_REJECTED"],
    ["a receiver named like a field", { message: "Error in orders", errors: ["orders[Toko weight] sku is invalid"] }, PICKUP, "ORDER_REJECTED"],
    ["JNE drop-off", { message: "Not available for your account" }, DROP, "DROP_OFF_REFUSED"],
    ["SPX drop-off", { message: "Tidak tersedia untuk akun ini" }, { courier: "spx", pickup: "dropOff" }, "DROP_OFF_REFUSED"],
    ["drop-off, but the order data is wrong", { message: "Error in orders", errors: ["customerAddress is required"] }, DROP, "ORDER_REJECTED"],
    ["drop-off of a courier without that rule", { message: "Not available for your account" }, { courier: "SiCepat", pickup: "dropOff" }, "ORDER_REJECTED"],
    ["a pickup order never blames drop-off", { message: "Not available for your account" }, { courier: "JNE", pickup: "scheduledPickup" }, "ORDER_REJECTED"],
  ]
  it.each(cases)("%s", (_name, body, order, code) => {
    const copy = rejectionCopy(refusalText({ message: String(body.message), body }), { ...order, closed: isClosedDestination(body) })
    expect(copy.code).toBe(code)
    // One readable sentence: a reason in lower case after the prefix, or a sentence of its own; never the provider text.
    expect(rejectedMessage(copy)).toMatch(/^(Mengantar menolak kiriman: [a-z]|Mengantar menolak kiriman antar ke agen ini\.)/)
    expect(rejectedMessage(copy)).not.toContain(String(body.message))
  })

  it("drop-off refused for JNE and SPX names Drop Off; the method is never switched", async () => {
    const t = await checkoutGerai("tolakagen")
    for (const [code, q] of [["JNE", { serviceCode: "JNE" }], ["spx", SPX]] as const) {
      expect((await appPost(`/settings/couriers/${code}`, t.cookie, { pickupMode: "drop_off_only" })).status).toBe(200)
      const slug = await readyInv(t, q)
      refuse(400, { message: "Not available for your account" })
      expect(await dispatch(t, slug)).toMatchObject({ status: 422, error: { message: "Mengantar menolak kiriman antar ke agen ini. Kemungkinan fitur Drop Off belum aktif di akun Mengantar gerai. Pemilik bisa memintanya ke admin Mengantar, atau pilih kurir lain." } })
      expect((await journal(t, slug, "create_order"))[0]!.error).toBe("DROP_OFF_REFUSED: HTTP_400 Not available for your account")
      expect((creates(code).at(-1)!.body.pickup as { type: string }).type).toBe("dropOff")
      expect((await (await appGet(`/shipments/${slug}`, t.cookie)).json()) as unknown).toMatchObject({ data: { cause: "pickup" } })
    }
  })

  it("an address without area is registered again; an outlet that is itself incomplete sends the owner to Profil Gerai", async () => {
    const t = await warm("tanpawilayah")
    const slug = await readyInv(t)
    const noArea = () => refuse(400, { message: "Pickup address has no area. Complete the address first." })
    noArea()
    expect((await dispatch(t, slug)).error?.message).toBe("Mengantar menolak kiriman: alamat jemput gerai di akun Mengantar belum punya wilayah. Tekan sekali lagi untuk mendaftarkan ulang alamat gerai.")
    expect(await slots(t)).toEqual([])
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
    expect(mockLog.filter((l) => l.path === "/address" && l.method === "POST")).toHaveLength(1)
    const again = await readyInv(t)
    await sql(t, "UPDATE tenant_outlets SET street_address = NULL")
    noArea()
    expect((await dispatch(t, again)).error?.message).toContain("Pengaturan › Profil Gerai")
    expect(await dispatch(t, again)).toMatchObject({ status: 409, error: { code: "PICKUP_CONTACT_REQUIRED" } })
  })

  it("a slot refused in English is forgotten and the next press books a new one", async () => {
    const t = await warm("jadwalinggris")
    const before = await slots(t)
    const slug = await readyInv(t)
    refuse(400, { message: "Pickup time must be at least 90 minutes from now" })
    expect((await dispatch(t, slug)).error?.message).toContain("Tekan sekali lagi untuk memesan jadwal baru")
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
    expect(await slots(t)).not.toEqual(before)
  })
})

describe("the account is refused, not the parcel", () => {
  it("a refused pickup slot call names the key; a Kasir is told who must fix it and sees no owner figure", async () => {
    const t = await warm("kuncislot")
    await sql(t, "DELETE FROM pickup_time_slots")
    const k = await appUser("kasir.kunci@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const slug = await readyInv(t)
    mockFaults.publicKeyRejected = true
    const r = await dispatch(t, slug, k.cookie)
    expect(mockLog.at(-1)!.path).toBe("/time")
    expect(r).toMatchObject({ status: 409, error: { code: "KEY_REJECTED", message: expect.stringContaining("Pemilik gerai perlu memeriksa Pengaturan › Mengantar") } })
    expect(ownerOnlyKeysIn(r)).toEqual([])
    expect((await shipment(t, slug)).dispatch_state).toBe("draft")
    delete mockFaults.publicKeyRejected
    expect((await dispatch(t, slug, k.cookie)).data?.state).toBe("issued")
  })

  it("a cancel refused for the key says so, keeps the parcel, and works once the key is fine", async () => {
    const t = await warm("kuncibatal")
    const slug = await readyInv(t)
    await dispatch(t, slug)
    mockFaults.deleteOrder = "not_allowed"
    expect(await cancel(t, slug)).toMatchObject({ status: 409, error: { code: "KEY_REJECTED", message: expect.stringContaining("kiriman belum dibatalkan") } })
    expect((await shipment(t, slug)).dispatch_state).toBe("issued")
    expect((await cancel(t, slug)).data?.state).toBe("cancelled")
  })
})

describe("an answer that is not Mengantar's (a gateway page)", () => {
  it("is no refusal and does not blame Drop Off: the INV is read back and sent again under its one key", async () => {
    const t = await checkoutGerai("halamanagen")
    await appPost("/settings/couriers/JNE", t.cookie, { pickupMode: "drop_off_only" })
    const slug = await readyInv(t, { serviceCode: "JNE" })
    mockFaults.orderRefusal = { status: 400, body: "<html><h1>400 Bad Request</h1></html>" }
    expect(await dispatch(t, slug)).toMatchObject({ status: 200, data: { state: "issued" } })
    const tries = await journal(t, slug, "create_order")
    expect(tries).toHaveLength(1)
    expect(tries[0]).toMatchObject({ state: "done" })
  })
})

describe("cancelling with a refused key", () => {
  it("the read-back is refused too: the INV keeps its state, and the cancel goes through once the key is fine", async () => {
    const t = await warm("kuncimati")
    const slug = await readyInv(t)
    await dispatch(t, slug)
    mockFaults.publicKeyRejected = true
    expect(await cancel(t, slug)).toMatchObject({ status: 409, error: { code: "KEY_REJECTED" } })
    expect((await shipment(t, slug)).dispatch_state).toBe("issued")
    expect(await journal(t, slug, "cancel_order")).toMatchObject([{ state: "failed", error: "KEY_REJECTED" }])
    delete mockFaults.publicKeyRejected
    expect((await cancel(t, slug)).data?.state).toBe("cancelled")
  })

  it("a cancel that was already unknown stays unknown", async () => {
    const t = await warm("kuncitanya")
    const slug = await readyInv(t)
    await dispatch(t, slug)
    mockFaults.deleteOrder = "timeout_after_delete"
    mockFaults.readBack = "timeout"
    expect(await cancel(t, slug)).toMatchObject({ error: { code: "CANCEL_UNKNOWN" } })
    // Canceled by the courier: the retry sends its DELETE again, which the account refuses.
    await sql(t, "UPDATE shipments SET provider_status = 'cancelled' WHERE slug = ?", slug)
    mockFaults.publicKeyRejected = true
    expect(await cancel(t, slug)).toMatchObject({ error: { code: "KEY_REJECTED" } })
    expect((await shipment(t, slug)).dispatch_state).toBe("cancel_unknown")
    expect((await journal(t, slug, "cancel_order")).at(-1)).toMatchObject({ state: "unknown", error: "KEY_REJECTED" })
    delete mockFaults.publicKeyRejected
    expect((await cancel(t, slug)).data?.state).toBe("cancelled")
  })
})

describe("the saved dropshipper", () => {
  const reseller = async (name: string) => {
    const t = await checkoutGerai(name)
    await env.DB.prepare("UPDATE tenants SET masking_enabled = 1 WHERE id = ?").bind(t.tenantId).run()
    expect((await appPost("/settings/masking", t.cookie, { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "standar_gerai", dropshipperSync: true })).status).toBe(200)
    await appPost(`/contacts/senders/${t.sender}`, t.cookie, { name: "Ibu Siti", phone: "081234567890", senderKind: "reseller_dropship", brandName: "Toko Siti", brandPhone: "081299990000" })
    return t
  }
  const inv = async (t: T) => {
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/parties`, t.cookie, { maskPreset: "dropship_toko" })).status).toBe(200)
    return slug
  }
  const cached = async (t: T) => (await sql<{ id: string | null }>(t, "SELECT mengantar_dropshipper_id AS id FROM sender_contacts WHERE id = ?", t.sender))[0]!.id
  const state = async (t: T) => (await sql<{ s: string | null }>(t, "SELECT mengantar_dropshipper_state AS s FROM tenant_settings"))[0]!.s
  const sent = () => creates("JT").at(-1)!.body.orders as Array<{ dropShipper?: { id: string } }>

  it("changed in Seller Web: the next press registers it again under a new idempotency key", async () => {
    const t = await reseller("tokoberubah")
    expect((await dispatch(t, await inv(t))).data?.state).toBe("issued")
    const old = await cached(t)
    mockDropshippers.clear()
    const slug = await inv(t)
    expect(await dispatch(t, slug)).toMatchObject({ status: 422, error: { message: "Mengantar menolak kiriman: data toko reseller di Mengantar berubah. Tekan sekali lagi untuk mendaftarkannya ulang." } })
    expect(await cached(t)).toBeNull()
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
    expect(sent()[0]!.dropShipper!.id).toBe(await cached(t))
    expect(await cached(t)).not.toBe(old)
    const keys = (await journal(t, slug, "create_order")).map((j) => j.idempotency_key)
    expect(new Set(keys).size).toBe(2)
  })

  it("feature off at the create: the next press goes without it; only the owner starts it again, and nothing else is saved", async () => {
    const t = await reseller("tokomati")
    expect((await dispatch(t, await inv(t))).data?.state).toBe("issued")
    mockFaults.dropshipperDisabled = true
    const slug = await inv(t)
    expect((await dispatch(t, slug)).error?.message).toBe("Mengantar menolak kiriman: fitur Dropshipper sedang tidak aktif di akun Mengantar. Tekan sekali lagi; label gerai tetap memakai nama toko.")
    expect(await state(t)).toBe("disabled")
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
    expect(sent()[0]).not.toHaveProperty("dropShipper")
    // The feature is on again: only the owner may say so.
    delete mockFaults.dropshipperDisabled
    const k = await appUser("kasir.toko@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect((await appPost("/settings/masking", k.cookie, { dropshipperRetry: true })).status).toBe(403)
    expect(await state(t)).toBe("disabled")
    const calls = mockLog.length
    const r = await appPost("/settings/masking", t.cookie, { dropshipperRetry: true })
    expect(await r.json()).toMatchObject({ data: { offered: true, presetsEnabled: ["dropship_toko"], dropshipperSync: true, dropshipperState: null } })
    expect(mockLog).toHaveLength(calls)
    expect((await dispatch(t, await inv(t))).data?.state).toBe("issued")
    expect(sent()[0]!.dropShipper).toBeDefined()
  })

  it("a refused key says nothing about the feature", async () => {
    const t = await reseller("tokokunci")
    expect((await dispatch(t, await inv(t))).data?.state).toBe("issued")
    const slug = await inv(t)
    refuse(403, { message: "Not allowed" })
    expect(await dispatch(t, slug)).toMatchObject({ status: 409, error: { code: "KEY_REJECTED" } })
    expect(await state(t)).toBe("ok")
    await sql(t, "UPDATE sender_contacts SET mengantar_dropshipper_id = NULL")
    mockFaults.publicKeyRejected = true
    await dispatch(t, slug)
    delete mockFaults.publicKeyRejected
    expect(await state(t)).toBe("ok")
  })

  it("a gateway 403 page does not switch the feature off", async () => {
    const t = await reseller("tokohalaman")
    expect((await dispatch(t, await inv(t))).data?.state).toBe("issued")
    const slug = await inv(t)
    mockFaults.orderRefusal = { status: 403, body: "<html>Attention Required!</html>" }
    expect(JSON.stringify(await dispatch(t, slug))).not.toContain("Dropshipper")
    expect(await state(t)).toBe("ok")
  })

  it("a new pasted key forgets every saved dropshipper; a Partner key keeps them", async () => {
    const t = await reseller("tokobyok")
    expect((await dispatch(t, await inv(t))).data?.state).toBe("issued")
    await sql(t, "UPDATE tenant_settings SET mengantar_dropshipper_state = 'disabled'")
    expect(await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "connected", apiKey: "MOCK-partner-baru" })).toMatchObject({ ok: true })
    expect([await cached(t), await state(t)]).toEqual([expect.any(String), "disabled"])
    await sql(t, "UPDATE mengantar_connections SET onboarding_state = 'byok_connected'")
    expect(await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "byok_connected" })).toMatchObject({ ok: true })
    expect(await cached(t)).not.toBeNull()
    expect(await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "byok_connected", apiKey: "MOCK-byok-baru" })).toMatchObject({ ok: true })
    expect([await cached(t), await state(t)]).toEqual([null, null])
  })
})

describe("cancelling", () => {
  const ANTERAJA = { serviceCode: "anteraja", declaredValueIdr: 100_000 }
  const age = (t: T, slug: string, ms: number) => sql(t, "UPDATE dispatch_journal SET created_at = created_at - ?1, updated_at = updated_at - ?1 WHERE slug = ?2 AND op = 'create_order'", ms, slug)
  const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!

  it("Anteraja within 5 minutes: told the time before the payment is voided, and no DELETE is sent", async () => {
    const t = await checkoutGerai("anterdini")
    const [paid, unpaid] = [await readyInv(t, ANTERAJA), await readyInv(t, ANTERAJA)]
    for (const s of [paid, unpaid]) expect((await dispatch(t, s)).data?.state).toBe("issued")
    await call(t.cookie, `/shipments/${paid}/payment`, { method: "qris" }, "key-anteraja-1")
    for (const s of [paid, unpaid]) {
      const made = (await sql<{ t: number }>(t, "SELECT updated_at AS t FROM dispatch_journal WHERE slug = ?", s))[0]!.t
      const at = new Date(Math.ceil((made + 300_000) / 60_000) * 60_000 + 7 * 3_600_000).toISOString().slice(11, 16).replace(":", ".")
      expect(await cancel(t, s)).toMatchObject({ status: 409, error: { code: "CANCEL_TOO_EARLY", message: `Anteraja baru bisa dibatalkan 5 menit setelah kiriman dibuat. Coba lagi pukul ${at} WIB. Pembayaran jangan dibatalkan dulu.` } })
    }
    expect(mockSeller.deleteCalls).toBe(0)
    expect(await shipment(t, paid)).toMatchObject({ dispatch_state: "issued", counter_payment_status: "paid" })
    for (const s of [paid, unpaid]) await age(t, s, 300_001)
    expect(await cancel(t, paid)).toMatchObject({ error: { code: "VOID_PAYMENT_FIRST" } })
    expect((await cancel(t, unpaid)).data?.state).toBe("cancelled")
  })

  it("a held Anteraja order counts from its creation, not from the resi", async () => {
    const t = await checkoutGerai("antertahan")
    mockSeller.balanceIdr = 0
    const slug = await readyInv(t, ANTERAJA)
    expect((await dispatch(t, slug)).data?.state).toBe("provider_unpaid_hold")
    expect(await cancel(t, slug)).toMatchObject({ error: { code: "CANCEL_TOO_EARLY" } })
    await age(t, slug, 300_001)
    mockSeller.balanceIdr = 1_000_000
    expect((await call(t.cookie, `/shipments/${slug}/pay-unpaid`)).data?.state).toBe("issued")
    expect((await cancel(t, slug)).data?.state).toBe("cancelled")
  })

  it("another courier has no waiting time", async () => {
    const t = await warm("batallangsung")
    const slug = await readyInv(t)
    await dispatch(t, slug)
    expect((await cancel(t, slug)).data?.state).toBe("cancelled")
  })

  it("refused while still deletable: try again later or a ticket, then it works; the courier's text stays in the journal, redacted", async () => {
    const t = await warm("batalkurir")
    const slug = await readyInv(t)
    await dispatch(t, slug)
    mockFaults.deleteOrder = "courier_not_ready"
    expect((await cancel(t, slug)).error).toMatchObject({ code: "CANCEL_REFUSED", message: "Kurir belum menerima pembatalan ini. Coba lagi beberapa menit lagi; bila tetap ditolak, Buat Tiket." })
    const error = (await journal(t, slug, "cancel_order"))[0]!.error!
    expect(error).toMatch(/^NOT_DELETED: .*Gagal menghapus pesanan/)
    expect(error).not.toContain("081234567890")
    expect((await cancel(t, slug)).data?.state).toBe("cancelled")
  })

  it("refused past pickup keeps the pickup sentence", async () => {
    const t = await warm("batalterambil")
    const slug = await readyInv(t)
    await dispatch(t, slug)
    Object.assign(orderOf(slug), { status: "ON DELIVERY", statusCategory: "ON DELIVERY" })
    expect((await cancel(t, slug)).error?.message).toBe("Mengantar menolak pembatalan. Kiriman mungkin sudah dijemput kurir; periksa status terbarunya.")
    expect((await journal(t, slug, "cancel_order"))[0]!.error).toBe("NOT_DELETED")
  })

  it("an order known only by its number is deleted by `orderIds`", async () => {
    const t = await warm("batalnomor")
    const slug = await readyInv(t)
    await dispatch(t, slug)
    await sql(t, "UPDATE shipments SET mengantar_order_item_id = NULL WHERE slug = ?", slug)
    expect((await cancel(t, slug)).data?.state).toBe("cancelled")
    const sent = { orderIds: [orderOf(slug).ORDER_ID] }
    expect(mockLog.find((l) => l.method === "DELETE")!.body).toEqual({ courier: "JT", ...sent })
    expect(JSON.parse((await journal(t, slug, "cancel_order"))[0]!.request_json)).toEqual(sent)
  })
})
