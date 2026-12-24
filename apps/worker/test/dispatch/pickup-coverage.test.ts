// TASK-766 option B: a courier that does not pick up at the gerai's area is not sold, on any surface, unless the gerai
// itself chose `Antar ke agen`. The method is never switched for it, an unknown coverage refuses nothing, and the issue
// checks again. Mengantar states coverage only as a flag on the estimate.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { checkBatch } from "../../src/bulk/service"
import { hostCache } from "../../src/host/lookup"
import { mockFaults, mockLog, mockSeller, mockUnsupported, resetMock } from "../../src/mengantar/mock"
import { APP, appGet } from "../webhooks/helpers"
import { checkoutGerai, DEST, post, readyInv } from "./helpers"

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
    const { token } = await data<{ token: string }>(post("/api-keys", t.cookie, { name: "Toko Online", scopes: ["rates:read", "shipments:draft", "shipments:issue"], dailyIssueCapIdr: 500_000 }))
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
