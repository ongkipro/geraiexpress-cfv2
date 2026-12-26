// TASK-766 option B: a courier that does not pick up at the gerai's area is not sold, on any surface, unless the gerai
// itself chose `Antar ke agen`. The method is never switched for it, an unknown coverage refuses nothing, and the issue
// checks again. Mengantar states coverage only as a flag on the estimate.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { checkBatch } from "../../src/bulk/service"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { hostCache } from "../../src/host/lookup"
import { mockFaults, mockLog, mockSeller, mockSpxSchedule, mockUnsupported, resetMock } from "../../src/mengantar/mock"
import { parseQuoteInput, runQuote } from "../../src/pricing/quote/service"
import { appUser } from "../onboarding/helpers"
import { APP, OWNER_PASSWORD, appGet } from "../webhooks/helpers"
import { checkoutGerai, DEST, ORIGIN, post, readyInv } from "./helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
type Card = { serviceCode: string; available: boolean; dropOffOnly: boolean; unavailableReason: string | null }
const REASON = "Tidak tersedia: kurir tidak menjemput di wilayah gerai. Pemilik bisa memilih Antar ke agen di Pengaturan › Ekspedisi Aktif."
const OFF = { available: false, dropOffOnly: false, unavailableReason: REASON }
const data = async <D>(r: Response | Promise<Response>) => ((await (await r).json()) as { data: D }).data
const quoted = async (t: T, code: string, b: Record<string, unknown> = {}) => (await data<{ cards: Card[] }>(post("/quotes", t.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none", ...b }))).cards.find((c) => c.serviceCode === code)
const setMode = async (t: T, courier: string, pickupMode: string) => expect((await post(`/settings/couriers/${courier}`, t.cookie, { pickupMode })).status).toBe(200)
const issue = async (t: T, slug: string) => {
  const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
  return { status: r.status, body: (await r.json()) as { data?: { state: string; awb: string | null }; error?: { code: string; message: string } } }
}
const sentPickups = () => mockLog.filter((l) => l.path === "/order" && l.method === "POST").map((l) => (l.body as { pickup: { type: string } }).pickup.type)
const SPX = { serviceCode: "spx", declaredValueIdr: 100_000 }

describe("no pickup at the gerai's area", () => {
  it("counter, Cek Ongkir and re-quote: not available with the reason; `Antar ke agen` sells it and books dropOff", async () => {
    const t = await checkoutGerai("liputanspx")
    const slug = await readyInv(t, SPX)
    mockUnsupported.add("spxPickup")
    expect(await quoted(t, "spx", { declaredValueIdr: 100_000 })).toMatchObject(OFF)
    expect(await quoted(t, "spx")).toMatchObject(OFF) // not "Isi Nilai Barang"
    expect(await quoted(t, "spx", { mode: "buyer_bears_fee", codGoodsIdr: 100_000 })).toMatchObject(OFF)
    expect(await quoted(t, "JT")).toMatchObject({ available: true, unavailableReason: null })
    expect((await post("/quotes/freeze", t.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none", ...SPX })).status).toBe(409)
    const re = await data<{ cards: Card[] }>(post(`/shipments/${slug}/requote`, t.cookie, {}))
    expect(re.cards.find((c) => c.serviceCode === "spx")).toMatchObject(OFF)

    await setMode(t, "spx", "drop_off_only")
    expect(await quoted(t, "spx", { declaredValueIdr: 100_000 })).toMatchObject({ available: true, dropOffOnly: true, unavailableReason: null })
    expect((await issue(t, slug)).body.data).toMatchObject({ state: "issued" })
    expect(sentPickups()).toEqual(["dropOff"])
  })

  it("SiCepat follows the same rule, cargo included; Anteraja has no drop-off to point to", async () => {
    const t = await checkoutGerai("liputansicepat")
    for (const k of ["SiCepatPickup", "anterajaPickup", "JTPickup"]) mockUnsupported.add(k)
    expect(await quoted(t, "SiCepat")).toMatchObject(OFF)
    // Neither row carries a flag of its own: the courier's own row answers for it.
    expect(await quoted(t, "SiCepatCargo", { weightGram: 6000 })).toMatchObject(OFF)
    expect(await quoted(t, "JTEco")).toMatchObject(OFF)
    expect(await quoted(t, "anteraja", { declaredValueIdr: 100_000 })).toMatchObject({ available: false, unavailableReason: "Tidak tersedia: kurir tidak menjemput di wilayah gerai." })
    await setMode(t, "SiCepat", "drop_off_only")
    expect(await quoted(t, "SiCepatCargo", { weightGram: 6000 })).toMatchObject({ available: true, dropOffOnly: true })
  })

  it("the issue checks again: nothing is registered, booked or journaled, and the INV stays a draft", async () => {
    const t = await checkoutGerai("liputanterbit")
    const spx = await readyInv(t, SPX)
    const cargo = await readyInv(t, { serviceCode: "SiCepatCargo", weightGram: 6000 })
    mockUnsupported.add("spxPickup").add("SiCepatPickup")
    mockLog.length = 0
    for (const slug of [spx, cargo]) {
      const r = await issue(t, slug)
      expect(r.status).toBe(409)
      expect(r.body.error).toMatchObject({ code: "PICKUP_UNAVAILABLE", message: `${REASON} Kiriman belum diterbitkan.` })
      expect((await data<{ shipment: Record<string, unknown> }>(appGet(`/shipments/${slug}`, t.cookie))).shipment).toMatchObject({ dispatch_state: "draft", service_code: slug === spx ? "spx" : "SiCepatCargo" })
    }
    expect(mockLog.filter((l) => l.method === "POST")).toEqual([])
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM dispatch_journal").one().n)).toBe(0)
  })

  it("a gerai that moved is checked at the area the courier is sent to, not the quoted one", async () => {
    const t = await checkoutGerai("liputanpindah")
    const slug = await readyInv(t, SPX)
    // The mock's SPX answers `unsupportedOriginSpx` here.
    await t.vault.upsertDefaultOutlet(t.tenantId, { name: "liputanpindah", areaId: "5fc641c1f8f44b34aa4cbe15", picPhone: "081200000000", street: "Jl. Contoh No. 1" })
    // The price of the old area is over (TASK-815); with a price of the new area the coverage there decides.
    expect((await issue(t, slug)).body.error).toMatchObject({ code: "QUOTE_EXPIRED" })
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE quote_snapshots SET origin_area_id = '5fc641c1f8f44b34aa4cbe15' WHERE shipment_slug = ?", slug))
    expect((await issue(t, slug)).body.error).toMatchObject({ code: "PICKUP_UNAVAILABLE" })
  })

  it("a changed choice after the quote is honoured: back to pickup is refused, never booked as drop-off", async () => {
    const t = await checkoutGerai("liputanganti")
    mockUnsupported.add("JTPickup")
    await setMode(t, "JT", "drop_off_only")
    const slug = await readyInv(t)
    await setMode(t, "JT", "scheduled_pickup")
    expect((await issue(t, slug)).body.error).toMatchObject({ code: "PICKUP_UNAVAILABLE" })
    expect(sentPickups()).toEqual([])
  })

  it("unknown is not unavailable: a courier without the flag and a failed estimate at issue book the pickup", async () => {
    const t = await checkoutGerai("liputantanpa")
    const jt = await readyInv(t)
    const spx = await readyInv(t, SPX)
    expect((await issue(t, jt)).body.data).toMatchObject({ state: "issued" })
    mockUnsupported.add("spxPickup")
    mockFaults.estimate = "error"
    expect((await issue(t, spx)).body.data).toMatchObject({ state: "issued" })
    expect(sentPickups()).toEqual(["scheduledPickup", "scheduledPickup"])
  })

  it("an INV already issued never changes", async () => {
    const t = await checkoutGerai("liputantetap")
    const slug = await readyInv(t, SPX)
    const first = (await issue(t, slug)).body.data
    expect(first).toMatchObject({ state: "issued" })
    mockUnsupported.add("spxPickup")
    expect((await issue(t, slug)).body.data).toEqual(first)
    expect((await post(`/shipments/${slug}/requote`, t.cookie, {})).status).toBe(409)
    expect(mockSeller.createCalls).toBe(1)
  })

  it("Paket Massal: the row needs a fix with the reason; a row checked earlier is refused at issue", async () => {
    const t = await checkoutGerai("liputanmassal")
    const csv = "Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram),Panjang,Lebar,Tinggi,COD (Rp),Nilai Barang (Rp),Catatan\r\nRina Kartika,085712348821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,0,150000,"
    const batch = async () => {
      const { id } = await data<{ id: string }>(post("/bulk", t.cookie, { senderId: t.sender, csv, serviceCode: "spx", codFeeMode: "none" }))
      await checkBatch(env, t.tenantId, id)
      return id
    }
    const row = async (id: string) => (await data<{ rows: Array<{ state: string; errors: string[]; dispatch_error?: string | null }> }>(appGet(`/bulk/${id}`, t.cookie))).rows[0]
    const early = await batch()
    expect(await row(early)).toMatchObject({ state: "ready" })
    mockUnsupported.add("spxPickup")
    expect(await row(await batch())).toMatchObject({ state: "needs_fix", errors: [REASON.slice(0, -1)] })
    expect(await t.vault.bulkMaterialize(t.tenantId, early, t.userId, true)).toMatchObject({ ok: true })
    expect(await t.vault.bulkDispatch(t.tenantId, early, { maskingEnabled: false, dailyQuota: null })).toMatchObject({ value: { issued: 0, failed: 1 } })
    expect(await row(early)).toMatchObject({ dispatch_error: `${REASON} Kiriman belum diterbitkan.` })
    expect(mockSeller.createCalls).toBe(0)
  })

  it("/api/v1, outlet MCP and the public mini-site give the same answer", async () => {
    const t = await checkoutGerai("liputanapi")
    await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at, activated_at) VALUES ('liputanapi.geraimitra.localhost', ?, 'platform_subdomain', 'active', 1, 1)").bind(t.tenantId).run()
    const slug = await readyInv(t, SPX)
    const { token } = await data<{ token: string }>(post("/api-keys", t.cookie, { password: OWNER_PASSWORD, name: "Toko Online", scopes: ["rates:read", "shipments:draft", "shipments:issue"], dailyIssueCapIdr: 500_000 }))
    const send = (url: string, body: unknown, extra: Record<string, string> = {}) => exports.default.fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "192.0.2.91", ...extra }, body: JSON.stringify(body) })
    const tool = async (url: string, name: string, args: Record<string, unknown>) => ((await (await send(url, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })).json()) as { result: { structuredContent: { cards?: Card[]; rates?: Array<{ service_code: string }> } } }).result.structuredContent
    const site = "http://liputanapi.geraimitra.localhost:8787/mcp"
    const publicSiCepat = async () => (await tool(site, "quote_public_shipping_rates", { destination_area_id: DEST })).rates!.some((r) => r.service_code === "SiCepat")
    expect(await publicSiCepat()).toBe(true)
    mockUnsupported.add("spxPickup").add("SiCepatPickup")
    const q = { destination_area_id: DEST, declared_value_idr: 100_000 }
    expect((await data<{ cards: Card[] }>(send(`${APP}/api/v1/quotes`, q))).cards.find((c) => c.serviceCode === "spx")).toMatchObject(OFF)
    const mcp = (await tool(`${APP}/mcp`, "compare_courier_rates", { destination_area_id: DEST })).cards!
    for (const code of ["spx", "SiCepat"]) expect(mcp.find((c) => c.serviceCode === code), code).toMatchObject(OFF)
    expect(await publicSiCepat()).toBe(false)
    expect((await send(`${APP}/api/v1/shipments`, { ...q, service_code: "spx" })).status).toBe(409)
    const r = await send(`${APP}/api/v1/shipments/${slug}/issue`, {}, { "idempotency-key": `api-${slug}` })
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ error: { code: "PICKUP_UNAVAILABLE" } })
  })
})

// TARIF-04: the counter sees the pickup it will get before it sells, and a courier whose pickup cannot be booked is not offered.
describe("next pickup on the courier card", () => {
  /** WIB wall clock, December 2026: the 5th is a Saturday. */
  const wib = (day: number, hour: number, minute = 0) => Date.UTC(2026, 11, day, hour - 7, minute)
  const cards = async (t: T, now: number, b: Record<string, unknown> = {}) => (await runQuote(env, t.tenantId, parseQuoteInput({ destinationAreaId: DEST, weightGram: 1000, mode: "none", declaredValueIdr: 100_000, ...b }, ORIGIN), now)).cards
  const quotedAt = async (t: T, code: string, now: number) => (await cards(t, now)).find((c) => c.serviceCode === code)!
  /** Issues at `now` and answers the start of the slot the order was booked on. */
  const bookedAt = async (t: T, slug: string, now: number) => {
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE quote_snapshots SET expires_at = ? WHERE shipment_slug = ?", now + 3_600_000, slug))
    expect(await t.vault.dispatchShipment(t.tenantId, slug, "u", now)).toMatchObject({ ok: true })
    const timeId = (mockLog.filter((l) => l.path === "/order" && l.method === "POST").at(-1)!.body as { pickup: { time_id: string } }).pickup.time_id
    return runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ at: number }>("SELECT starts_at AS at FROM pickup_time_slots WHERE time_id = ?", timeId).one().at)
  }

  it("the quote and the issue give the same slot: Saturday evening, a reserved slot, an SPX window", async () => {
    const t = await checkoutGerai("samajemput")
    const inv: Record<string, string> = {}
    for (const code of ["JNE", "JT", "SiCepat", "spx"]) inv[code] = await readyInv(t, { serviceCode: code, declaredValueIdr: 100_000 })
    const later = await readyInv(t, { serviceCode: "lion", declaredValueIdr: 100_000 })
    mockSpxSchedule.value = { "2026-12-07": [{ start: "14:00", end: "22:00" }] }
    const sat = wib(5, 17)
    // In this order, so that SiCepat meets the slot J&T reserved and JNE's Monday is not taken by them.
    const want: Array<[string, number]> = [["JT", wib(6, 10)], ["SiCepat", wib(6, 10)], ["JNE", wib(7, 10)], ["spx", wib(7, 14)]]
    for (const [code, at] of want) {
      const c = await quotedAt(t, code, sat)
      expect(c, code).toMatchObject({ available: true, nextPickupAt: at })
      expect(await bookedAt(t, inv[code]!, sat), code).toBe(at)
    }
    // Sunday 08:20: a new slot could not start before 11:00, but the reserved 10:00 is 100 minutes ahead and is reused.
    expect((await quotedAt(t, "lion", wib(6, 8, 20))).nextPickupAt).toBe(wib(6, 10))
    expect(await bookedAt(t, later, wib(6, 8, 20))).toBe(wib(6, 10))
    expect(mockLog.filter((l) => l.path === "/time")).toHaveLength(3)
  })

  it("parcels issued at the same moment share one address and one slot", async () => {
    const t = await checkoutGerai("jemputbareng")
    const invs = await Promise.all(["JNE", "lion", "Sap"].map((serviceCode) => readyInv(t, { serviceCode, declaredValueIdr: 100_000 })))
    // The first registration is held until every issue waits for one.
    let open!: () => void
    mockFaults.addressGate = new Promise<void>((done) => (open = done))
    // A Wednesday morning, not the clock of the run: from Saturday 16:00 to Sunday 16:00 WIB JNE's next slot is
    // Monday while the others still have Sunday, and two slots are then right.
    const running = invs.map((slug) => t.vault.dispatchShipment(t.tenantId, slug, "u", wib(2, 9)))
    await new Promise((r) => setTimeout(r, 50))
    open()
    const rs = await Promise.all(running)
    expect(rs.map((r) => r.ok)).toEqual([true, true, true])
    const sent = (path: string) => mockLog.filter((l) => l.path === path && l.method === "POST")
    expect([sent("/address").length, sent("/time").length]).toEqual([1, 1])
    expect(new Set(sent("/order").map((l) => (l.body as { pickup: { time_id: string } }).pickup.time_id)).size).toBe(1)
  })

  it("a slot held for a later day never delays a courier that can come sooner, with and without Jam jemput utama (F3)", async () => {
    const t = await checkoutGerai("jemputduluan")
    const inv: string[] = []
    for (const serviceCode of ["JNE", "JT", "spx", "SiCepat", "JNE", "JT"]) inv.push(await readyInv(t, { serviceCode, declaredValueIdr: 100_000 }))
    const steps = async (list: Array<[string, number, number]>) => {
      for (const [code, now, at] of list) {
        expect((await quotedAt(t, code, now)).nextPickupAt, code).toBe(at)
        expect(await bookedAt(t, inv.shift()!, now), code).toBe(at)
      }
    }
    // Saturday 17:00: JNE takes Monday first, J&T still comes on Sunday.
    await steps([["JNE", wib(5, 17), wib(7, 10)], ["JT", wib(5, 17), wib(6, 10)]])
    // Tuesday 09:00: SPX has only tomorrow open, SiCepat still comes today.
    mockSpxSchedule.value = { "2026-12-09": [{ start: "10:00", end: "14:00" }] }
    await steps([["spx", wib(8, 9), wib(9, 10)], ["SiCepat", wib(8, 9), wib(8, 11)]])
    // Saturday 19:00 with a preferred hour: each on its own first day, at that hour.
    await t.vault.setPickupHour(t.tenantId, "u", 16)
    await steps([["JNE", wib(12, 19), wib(14, 16)], ["JT", wib(12, 19), wib(13, 16)]])
  })

  describe("the outlet is read again after every wait (F2)", () => {
    const calls = (path: string) => mockLog.filter((l) => l.path === path && l.method === "POST")
    const saved = (t: T) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ id: string | null }>("SELECT mengantar_address_id AS id FROM tenant_outlets WHERE is_default = 1").one().id)
    const move = (t: T, street = "Jl. Pindah No. 9") => t.vault.upsertDefaultOutlet(t.tenantId, { name: "pindah", areaId: ORIGIN, picPhone: "081200000000", street })
    const gate = (fault: "estimateGate" | "addressGate" | "orderGate") => {
      let open!: () => void
      mockFaults[fault] = new Promise<void>((done) => (open = done))
      return open
    }
    const pause = () => new Promise((r) => setTimeout(r, 50))

    it("an address deleted at Mengantar is registered once, also by a parcel that read the old one before", async () => {
      const t = await checkoutGerai("alamatsekali")
      await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE tenant_outlets SET mengantar_address_id = 'bbbbbbbbbbbbbbbbbbbbbbbb'"))
      const [slow, quick] = [await readyInv(t, { serviceCode: "lion", declaredValueIdr: 100_000 }), await readyInv(t, { serviceCode: "SiCepat" })]
      const open = gate("estimateGate")
      const waiting = t.vault.dispatchShipment(t.tenantId, slow, "u")
      await pause()
      expect(await t.vault.dispatchShipment(t.tenantId, quick, "u")).toMatchObject({ ok: true, value: { state: "issued" } })
      open()
      expect(await waiting).toMatchObject({ ok: true, value: { state: "issued" } })
      // The refused `POST /time` for the deleted address, then one address and one slot for both.
      expect([calls("/address").length, calls("/time").length]).toEqual([1, 2])
      expect(new Set(calls("/order").map((l) => (l.body as { pickup: { time_id: string } }).pickup.time_id)).size).toBe(1)
    })

    it("parcels issued at the same moment on a deleted address share one new address and one slot, whatever their courier waits for", async () => {
      const t = await checkoutGerai("alamatserentak")
      await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE tenant_outlets SET mengantar_address_id = 'bbbbbbbbbbbbbbbbbbbbbbbb'"))
      const inv: string[] = []
      for (const serviceCode of ["lion", "SiCepat", "JT", "iDexpress", "SiCepat"]) inv.push(await readyInv(t, { serviceCode, declaredValueIdr: 100_000 }))
      const open = gate("estimateGate")
      const running = inv.map((s) => t.vault.dispatchShipment(t.tenantId, s, "u"))
      await pause()
      open()
      for (const r of await Promise.all(running)) expect(r).toMatchObject({ ok: true, value: { state: "issued" } })
      expect(calls("/address")).toHaveLength(1)
      const now = await saved(t)
      const pickups = calls("/order").map((l) => (l.body as { pickup: { address_id: string; time_id: string } }).pickup)
      expect(pickups).toHaveLength(5)
      expect(new Set(pickups.map((p) => p.address_id))).toEqual(new Set([now]))
      expect(new Set(pickups.map((p) => p.time_id)).size).toBe(1)
      expect(calls("/time").filter((l) => (l.body as { address_id: string }).address_id === now)).toHaveLength(1)
    })

    it("an outlet moved while the coverage is read or the address is registered is booked at its new place only", async () => {
      for (const [name, fault, registered] of [["pindahcek", "estimateGate", true], ["pindahdaftar", "addressGate", false]] as const) {
        const t = await checkoutGerai(name)
        if (registered) expect(await t.vault.dispatchShipment(t.tenantId, await readyInv(t), "u")).toMatchObject({ ok: true })
        const old = await saved(t)
        const slug = await readyInv(t, { serviceCode: "SiCepat" })
        const open = gate(fault)
        const waiting = t.vault.dispatchShipment(t.tenantId, slug, "u")
        await pause()
        await move(t)
        open()
        expect(await waiting, name).toMatchObject({ ok: true, value: { state: "issued" } })
        const now = await saved(t)
        expect(now).not.toBe(old)
        expect(calls("/address").at(-1)!.body).toMatchObject({ PICKUP_ADDRESS: "Jl. Pindah No. 9" })
        const used = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ j: string }>("SELECT pickup_snapshot_json AS j FROM shipments WHERE slug = ?", slug).one().j)
        expect(JSON.parse(used), name).toMatchObject({ addressId: now, street: "Jl. Pindah No. 9" })
      }
    })

    it("an outlet moved to another area while the coverage is read or the parcel waits sends nothing at the old price", async () => {
      const far = (t: T, name: string) => t.vault.upsertDefaultOutlet(t.tenantId, { name, areaId: "5fc641c1f8f44b34aa4cbe15", picPhone: "081200000000", street: "Jl. Jauh No. 3" })
      for (const [name, fault, sent] of [["pindahareacek", "estimateGate", 0], ["pindahareaantre", "orderGate", 1]] as const) {
        const t = await checkoutGerai(name)
        const inv = [await readyInv(t), ...(sent ? [await readyInv(t)] : [])]
        const before = calls("/order").length
        const open = gate(fault)
        const running = inv.map((s) => t.vault.dispatchShipment(t.tenantId, s, "u"))
        await pause()
        await far(t, name)
        open()
        const results = await Promise.all(running)
        expect(results.at(-1), name).toMatchObject({ ok: false, error: { status: 409, code: "QUOTE_EXPIRED" } })
        expect(calls("/order").length - before, name).toBe(sent)
      }
    })

    it("an outlet moved while the parcel waits for its turn sends nothing; the next press books the new place", async () => {
      const t = await checkoutGerai("pindahantre")
      const [first, second] = [await readyInv(t), await readyInv(t)]
      const open = gate("orderGate")
      const running = [first, second].map((s) => t.vault.dispatchShipment(t.tenantId, s, "u"))
      await pause()
      await move(t)
      open()
      const [a, b] = await Promise.all(running)
      expect(a).toMatchObject({ ok: true })
      expect(b).toMatchObject({ ok: false, error: { status: 409, code: "PICKUP_CHANGED" } })
      expect(calls("/order")).toHaveLength(1)
      expect(await t.vault.dispatchShipment(t.tenantId, second, "u")).toMatchObject({ ok: true, value: { state: "issued" } })
      expect(calls("/address").map((l) => l.body.PICKUP_ADDRESS)).toEqual(["Jl. Dago No. 1", "Jl. Pindah No. 9"])
    })
  })

  it("quote and issue agree at the exact limits: 120 and 95 minutes, WIB midnight, Saturday to Sunday", async () => {
    const t = await checkoutGerai("jemputbatas")
    const at: Array<[string, number, number]> = [
      ["JT", wib(5, 16), wib(5, 18)], // exactly 120 minutes: today's last hour
      ["JT", wib(5, 16, 25), wib(5, 18)], // that slot is reserved and exactly 95 minutes ahead
      ["JT", wib(5, 16, 26), wib(6, 10)], // one minute later it is Sunday's
      ["JNE", wib(5, 23, 59), wib(7, 10)], // JNE skips Sunday, on both sides of midnight
      ["JNE", wib(6, 0), wib(7, 10)],
      ["JT", wib(6, 0), wib(6, 9)], // from midnight on the new day opens at 09:00, before the reserved 10:00 (F3)
    ]
    const invs: string[] = []
    for (const [code] of at) invs.push(await readyInv(t, { serviceCode: code, declaredValueIdr: 100_000 }))
    for (const [i, [code, now, want]] of at.entries()) {
      expect((await quotedAt(t, code, now)).nextPickupAt, `quote ${i}`).toBe(want)
      expect(await bookedAt(t, invs[i]!, now), `issue ${i}`).toBe(want)
    }
    // A slot reserved for the earliest hour gives way to an hour chosen later, for both, exactly 120 minutes ahead.
    const [a, b] = [await readyInv(t, { serviceCode: "JT", declaredValueIdr: 100_000 }), await readyInv(t, { serviceCode: "JT", declaredValueIdr: 100_000 })]
    await t.vault.setPickupHour(t.tenantId, "u", 15)
    for (const [slug, now, want] of [[a, wib(7, 13), wib(7, 15)], [b, wib(7, 20), wib(8, 15)]] as const) {
      expect((await quotedAt(t, "JT", now)).nextPickupAt).toBe(want)
      expect(await bookedAt(t, slug, now)).toBe(want)
    }
  })

  it("Jam jemput utama: the preferred hour while it is ahead, never a later day for it, one slot for the day (TARIF-06)", async () => {
    const t = await checkoutGerai("jamutama")
    const kasir = await appUser("kasir.jamutama@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, kasir.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, kasir.id),
    ])
    const setHour = (cookie: string, hour: unknown) => post("/settings/pickup-hour", cookie, { hour })
    const mon = wib(7, 9)
    expect((await quotedAt(t, "JT", mon)).nextPickupAt).toBe(wib(7, 11)) // not set: the earliest hour
    expect((await setHour(kasir.cookie, 16)).status).toBe(403)
    for (const bad of [9, 19, 10.5, "16", undefined]) expect((await setHour(t.cookie, bad)).status, String(bad)).toBe(400)
    expect(await data(setHour(t.cookie, 16))).toEqual({ pickupHour: 16 })
    await setHour(t.cookie, 16)
    expect(await data<object>(appGet("/settings/couriers", t.cookie))).toMatchObject({ pickupHour: 16 })
    const audits = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ m: string }>("SELECT metadata_json AS m FROM audit_logs WHERE action = 'settings.pickup_hour_changed'").toArray().map((r) => JSON.parse(r.m)))
    expect(audits).toEqual([{ before: null, after: 16 }])

    const invs: string[] = []
    for (let i = 0; i < 5; i++) invs.push(await readyInv(t, { serviceCode: "JT", declaredValueIdr: 100_000 }))
    const times = () => mockLog.filter((l) => l.path === "/time").length
    // Three parcels of the day, the last 100 minutes before the hour: one reservation, one visit.
    for (const [i, now] of [mon, wib(7, 12), wib(7, 14, 20)].entries()) {
      expect((await quotedAt(t, "JT", now)).nextPickupAt).toBe(wib(7, 16))
      expect(await bookedAt(t, invs[i]!, now)).toBe(wib(7, 16))
    }
    expect(times()).toBe(1)
    // Too close now: today's next hour, not tomorrow's 16.00.
    expect((await quotedAt(t, "JT", wib(7, 14, 40))).nextPickupAt).toBe(wib(7, 17))
    expect(await bookedAt(t, invs[3]!, wib(7, 14, 40))).toBe(wib(7, 17))
    // After the last hour the rule itself goes to tomorrow, then at the preferred hour of that day.
    expect((await quotedAt(t, "JT", wib(7, 19))).nextPickupAt).toBe(wib(8, 16))
    expect(await bookedAt(t, invs[4]!, wib(7, 19))).toBe(wib(8, 16))
    // Tomorrow's reserved slot does not hold back a parcel of the same morning from the hour.
    expect((await quotedAt(t, "JT", wib(8, 9))).nextPickupAt).toBe(wib(8, 16))
    // Saturday evening: JNE skips Sunday, J&T does not. (Mock dates: the 12th is a Saturday.)
    expect((await quotedAt(t, "JNE", wib(12, 19))).nextPickupAt).toBe(wib(14, 16))
    expect((await quotedAt(t, "JT", wib(12, 19))).nextPickupAt).toBe(wib(13, 16))
    // SPX is not open at that hour: today's rule inside the window, today and on a later day.
    mockSpxSchedule.value = { "2026-12-14": [{ start: "10:00", end: "14:00" }], "2026-12-15": [{ start: "12:00", end: "14:00" }] }
    expect((await quotedAt(t, "spx", wib(14, 9))).nextPickupAt).toBe(wib(14, 11))
    expect((await quotedAt(t, "spx", wib(14, 13))).nextPickupAt).toBe(wib(15, 12))
    // Back to the earliest hour.
    expect((await setHour(t.cookie, null)).status).toBe(200)
    expect((await quotedAt(t, "JT", wib(14, 9))).nextPickupAt).toBe(wib(14, 11))
  })

  it("SLOT-LATER: a slot reserved for a later day waits; the parcel takes the first day its courier can go", async () => {
    const t = await checkoutGerai("slotnanti")
    const inv = (serviceCode: string) => readyInv(t, { serviceCode, declaredValueIdr: 100_000 })
    const [jne, jne2, eve, a, b, c, night] = [await inv("JNE"), await inv("JNE"), await inv("JT"), await inv("JT"), await inv("lion"), await inv("JT"), await inv("JT")]
    const both = async (code: string, slug: string, now: number, want: number) => {
      expect((await quotedAt(t, code, now)).nextPickupAt, `quote ${code}`).toBe(want)
      expect(await bookedAt(t, slug, now), `issue ${code}`).toBe(want)
    }
    // Saturday evening JNE reserves Monday. J&T still goes on Sunday.
    await both("JNE", jne, wib(5, 17), wib(7, 10))
    await both("JT", eve, wib(5, 17), wib(6, 10))
    // Sunday 12.00, only Monday's slot is left: three parcels go today on one new reservation, JNE keeps Monday.
    const before = mockLog.filter((l) => l.path === "/time").length
    for (const [code, slug] of [["JT", a], ["lion", b], ["JT", c]] as const) await both(code, slug, wib(6, 12), wib(6, 14))
    expect(mockLog.filter((l) => l.path === "/time")).toHaveLength(before + 1)
    await both("JNE", jne2, wib(6, 12), wib(7, 10))
    // After today's last hour Monday's reserved slot is used, not a second one.
    await both("JT", night, wib(6, 19), wib(7, 10))
    expect(mockLog.filter((l) => l.path === "/time")).toHaveLength(before + 1)
  })

  it("SPX: no open slot is refused before the sale, a missing schedule is not, and `Antar ke agen` has no pickup", async () => {
    const t = await checkoutGerai("spxjadwal")
    const mon = wib(7, 9)
    const noSlot = { available: false, nextPickupAt: null, unavailableReason: "SPX belum membuka jadwal jemput. Coba lagi nanti." }
    mockSpxSchedule.value = {}
    expect(await quotedAt(t, "spx", mon)).toMatchObject(noSlot)
    // Without a goods value too: filling it in would not open a slot.
    expect((await cards(t, mon, { declaredValueIdr: 0 })).find((c) => c.serviceCode === "spx")).toMatchObject(noSlot)
    // Today's window is over at 17:00 and no other day is open.
    mockSpxSchedule.value = { "2026-12-07": [{ start: "14:00", end: "22:00" }] }
    expect(await quotedAt(t, "spx", mon)).toMatchObject({ available: true, nextPickupAt: wib(7, 14) })
    expect(await quotedAt(t, "spx", wib(7, 17))).toMatchObject(noSlot)
    mockSpxSchedule.value = "absent"
    expect(await quotedAt(t, "spx", mon)).toMatchObject({ available: true, nextPickupAt: wib(7, 11) })
    // The schedule closed between the sale and the issue: the text names the owner's setting, not a missing choice.
    const inv = await readyInv(t, { serviceCode: "spx", declaredValueIdr: 100_000 })
    mockSpxSchedule.value = {}
    const refused = await post(`/shipments/${inv}/dispatch`, t.cookie, {})
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { error: unknown }).error).toMatchObject({ code: "NO_PICKUP_SLOT", message: "SPX belum membuka jadwal jemput. Coba lagi nanti atau pilih ekspedisi lain. Pemilik bisa memilih Antar ke agen di Pengaturan › Ekspedisi Aktif." })
    mockSpxSchedule.value = {}
    await setMode(t, "spx", "drop_off_only")
    expect(await quotedAt(t, "spx", mon)).toMatchObject({ available: true, dropOffOnly: true, nextPickupAt: null })
  })

  it("Pos needs the map position only for a pickup; the mini-site leaves an unbookable courier out", async () => {
    const t = await checkoutGerai("postitik")
    await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at, activated_at) VALUES ('postitik.geraimitra.localhost', ?, 'platform_subdomain', 'active', 1, 1)").bind(t.tenantId).run()
    const onSite = async () => {
      const r = await exports.default.fetch("http://postitik.geraimitra.localhost:8787/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "192.0.2.92" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "quote_public_shipping_rates", arguments: { destination_area_id: DEST } } }) })
      return ((await r.json()) as { result: { structuredContent: { rates: Array<{ service_code: string }> } } }).result.structuredContent.rates.map((x) => x.service_code)
    }
    expect(await quoted(t, "pos", { declaredValueIdr: 100_000 })).toMatchObject({ available: false, unavailableReason: "Pos Indonesia butuh titik peta gerai. Pemilik bisa mengisinya di Pengaturan › Profil Gerai." })
    const without = await onSite()
    expect(without).toContain("JT")
    expect(without).not.toContain("pos")
    await setMode(t, "pos", "drop_off_only")
    expect(await quoted(t, "pos", { declaredValueIdr: 100_000 })).toMatchObject({ available: true, dropOffOnly: true })
    await setMode(t, "pos", "scheduled_pickup")
    await t.vault.upsertDefaultOutlet(t.tenantId, { name: "postitik", areaId: ORIGIN, street: "Jl. Dago No. 1", latitude: -6.9, longitude: 107.6 })
    expect(await quoted(t, "pos", { declaredValueIdr: 100_000 })).toMatchObject({ available: true, unavailableReason: null })
  })

  it("a Kasir gets the pickup time and no cost", async () => {
    const t = await checkoutGerai("kasirjemput")
    const k = await appUser("kasir.jemput@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const jt = (await data<{ cards: Array<Card & { nextPickupAt: number | null }> }>(post("/quotes", k.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none" }))).cards.find((c) => c.serviceCode === "JT")!
    expect(jt.nextPickupAt).toBeGreaterThan(Date.now() + 90 * 60_000)
    expect(ownerOnlyKeysIn(jt)).toEqual([])
  })
})
