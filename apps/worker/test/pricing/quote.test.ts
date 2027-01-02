// TASK-303 quote engine: five collection modes on fixture estimates (incl. an unstable COD fee), quick check never
// allocates a slug, per-tenant quote rate limit, observed_bps recorded per service class, Kasir sees customer prices.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { hostCache } from "../../src/host/lookup"
import { mockCargoMinKg, mockCodFeeUnstable, mockDiscountBps, mockFaults, mockFlat, mockRejectedKeys, mockSellerSelfRegenerate, mockUnsupported, resetMock } from "../../src/mengantar/mock"
import { resolvePartnerClient } from "../../src/mengantar/factory"
import { canonicalEta } from "../../src/do/gerai-vault/customer-display"
import { buildCard, eligibleServices, medals, priceOf, type QuoteCard } from "../../src/pricing/quote/engine"
import { appUser } from "../onboarding/helpers"
import { appPost, seedConnected } from "../webhooks/helpers"

const ORIGIN = "5fc62f5df8f44b34aa4c0d8c"
const DEST = "5fc64714f8f44b34aa4cdd60"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

async function geraiWithOutlet(slug: string) {
  const t = await seedConnected(slug)
  await t.vault.upsertDefaultOutlet(t.tenantId, { name: slug, areaId: ORIGIN, latitude: -6.9, longitude: 107.6 })
  // Rules as after approval (20 %), so assigned bps is known.
  await env.DB.prepare(
    `INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, effective_from, requested_at, updated_at)
     SELECT ?1, service_code, courier_code, service_class, 2000, 1, 1, 1 FROM courier_service_catalog WHERE is_active = 1`,
  ).bind(t.tenantId).run()
  return t
}

type Card = { serviceCode: string; available: boolean; unavailableReason: string | null; advisoryMaxWeightGram?: number | null; weightAdvisory?: string | null; publishShippingIdr: number; codFeeIdr: number; counterDueIdr: number; codCollectionTotalIdr: number; senderCodPayableIdr: number; providerNetShippingIdr?: number; estimatedProfitIdr?: number }
const quote = async (cookie: string, b: Record<string, unknown>) => {
  const r = await appPost("/quotes", cookie, { destinationAreaId: DEST, weightGram: 1000, ...b })
  return { status: r.status, body: (await r.json()) as { data: { cards: Card[]; medals: Record<string, string | null> }; error?: { code: string; message: string } } }
}
const card = (cards: Card[], code: string) => cards.find((c) => c.serviceCode === code)!

describe("five collection modes (mock: JT publish 12.500, 20 % discount → N 10.000; codFee = 3,33 % of COD_AMOUNT)", () => {
  it("none, buyer_bears_fee, sender_bears_fee, cod_all_in, dfod — exact flows from the final estimate", async () => {
    const t = await geraiWithOutlet("kuotasatu")
    const none = card((await quote(t.cookie, { mode: "none", packingIdr: 3000 })).body.data.cards, "JT")
    expect(none).toMatchObject({ publishShippingIdr: 12500, providerNetShippingIdr: 10000, codFeeIdr: 0, counterDueIdr: 15500, codCollectionTotalIdr: 0, estimatedProfitIdr: 5500 })
    // buyer_bears_fee (fee-inclusive): B = G + P = 162.500 → F0 = 5.411 → F = 5.597 at C = 168.097.
    const buyer = card((await quote(t.cookie, { mode: "buyer_bears_fee", codGoodsIdr: 150000 })).body.data.cards, "JT")
    expect(buyer).toMatchObject({ available: true, codFeeIdr: 5597, codCollectionTotalIdr: 168097, senderCodPayableIdr: 150000, counterDueIdr: 0, estimatedProfitIdr: 2500 })
    // sender_bears_fee (fixed): C = G + P = 162.500, F = 5.411 (one estimate), payable G − F.
    const sender = card((await quote(t.cookie, { mode: "sender_bears_fee", codGoodsIdr: 150000 })).body.data.cards, "JT")
    expect(sender).toMatchObject({ available: true, codFeeIdr: 5411, codCollectionTotalIdr: 162500, senderCodPayableIdr: 144589, counterDueIdr: 0, providerNetShippingIdr: 10000, estimatedProfitIdr: 2500 })
    // cod_all_in (fixed): C = G = 150.000, F = 4.995, payable G − P − F = 132.505.
    const allIn = card((await quote(t.cookie, { mode: "cod_all_in", codGoodsIdr: 150000 })).body.data.cards, "JT")
    expect(allIn).toMatchObject({ available: true, codFeeIdr: 4995, codCollectionTotalIdr: 150000, senderCodPayableIdr: 132505 })
    // Guard: G = 13.000 < P + F + 1.000 = 12.500 + 432 + 1.000 → refused, never a negative payable.
    const tooLow = card((await quote(t.cookie, { mode: "cod_all_in", codGoodsIdr: 13000 })).body.data.cards, "JT")
    expect(tooLow).toMatchObject({ available: false, unavailableReason: "COD all-in tidak cukup menutup ongkir dan biaya COD." })
    // dfod (fee-inclusive): B = P = 12.500 → F = 430 → C = 12.930, nothing to the sender, nothing at the counter.
    const dfod = card((await quote(t.cookie, { mode: "dfod" })).body.data.cards, "JT")
    expect(dfod).toMatchObject({ available: true, codFeeIdr: 430, codCollectionTotalIdr: 12930, senderCodPayableIdr: 0, counterDueIdr: 0 })
  })

  it("fee-inclusive mode that converges: C = B + F with F from the final estimate (engine unit, fixed rows)", () => {
    const row = (codFee: number) => ({ unsupported: false, unsupportedCod: false, unsupportedPickup: false, price: 12000, discount: 2400, discountPercent: 20, codFee, estimatedPrice: 12000 + codFee, estimatedSpecialPrice: 9600 + codFee, cargoPrice: null, cargoDiscount: null, cargoEstimatedPrice: null, cargoEstimatedSpecialPrice: null, minimumWeightCargo: null, eta: "2 - 3 hari" })
    const p = priceOf("regular", row(5560))!
    expect(p).toMatchObject({ P: 12000, N: 9600, F: 5560, observedBps: 2000 })
    const c = buildCard({ serviceCode: "JT", courierCode: "JT", courierName: "J&T", name: "J&T", serviceClass: "regular", billableWeightGram: 1000, providerWeightKg: 1, advisoryMaxWeightGram: 50_000, weightAdvisory: null, eta: null, dropOffOnly: false, minipack: false, available: true, unavailableReason: null }, p, { originAreaId: ORIGIN, destinationAreaId: DEST, mode: "buyer_bears_fee", actualWeightGram: 1000, dims: null, codGoodsIdr: 150000, packingIdr: 3000, serviceFeeIdr: 0, promoIdr: 0, declaredValueIdr: 0, dangerousGoods: false }, 2000)
    // spec 02 §3.4 worked example row `buyer_bears_fee`.
    expect(c.flow).toMatchObject({ counterDueIdr: 3000, codCollectionTotalIdr: 167560, expectedProviderCodCreditIdr: 152400, senderCodPayableIdr: 150000, outletMarginIdr: 5400 })
  })

  it("unstable COD fee → the card says so and is never quoted with a guessed fee", async () => {
    const t = await geraiWithOutlet("kuotadua")
    mockCodFeeUnstable.on = true
    const r = await quote(t.cookie, { mode: "buyer_bears_fee", codGoodsIdr: 150000 })
    expect(r.status).toBe(200)
    for (const c of r.body.data.cards.filter((x) => x.serviceCode === "JT" || x.serviceCode === "JNE")) expect(c).toMatchObject({ available: false, unavailableReason: "Biaya COD berubah, ulangi cek ongkir." })
  })
})

describe("cargo, coverage and preferences", () => {
  it("cargo only Non-COD and ≥ 5 kg; unsupported routes and disabled couriers are not quoted", async () => {
    const t = await geraiWithOutlet("kuotatiga")
    const light = (await quote(t.cookie, { mode: "none", weightGram: 2000 })).body.data.cards
    expect(card(light, "JNECargo")).toMatchObject({ available: false, unavailableReason: "Kargo untuk paket mulai 5 kg." })
    const heavy = (await quote(t.cookie, { mode: "none", weightGram: 7000 })).body.data.cards
    expect(card(heavy, "JNECargo")).toMatchObject({ available: true, publishShippingIdr: 72000 })
    const codHeavy = (await quote(t.cookie, { mode: "sender_bears_fee", codGoodsIdr: 100000, weightGram: 7000 })).body.data.cards
    expect(card(codHeavy, "JNECargo").unavailableReason).toBe("Kargo hanya untuk kiriman Non-COD.")
    mockUnsupported.add("pos")
    await appPost("/settings/couriers/anteraja", t.cookie, { enabled: false })
    const after = (await quote(t.cookie, { mode: "none", declaredValueIdr: 100000 })).body.data.cards
    expect(card(after, "pos")).toMatchObject({ available: false, notServed: "refused", unavailableReason: "Layanan tidak tersedia untuk rute ini." })
    expect(after.find((c) => c.serviceCode === "anteraja")).toBeUndefined()
    expect(after.find((c) => c.serviceCode === "ninja")).toBeUndefined()
  })
})

describe("estimate fields read as documented", () => {
  it("ETA: `-` falls back to estimatedDate and English days become Indonesian", async () => {
    const t = await geraiWithOutlet("kuotaeta")
    const r = (await quote(t.cookie, { mode: "none" })).body.data
    const eta = (code: string) => (card(r.cards, code) as Card & { eta: string | null }).eta
    expect([eta("JT"), eta("SiCepat"), eta("JNE")]).toEqual(["2-4 hari", "1-2 hari", "2-3 hari"])
    expect(r.medals.tercepat).toBe("SiCepat")
    expect([canonicalEta("undefined"), canonicalEta("-"), canonicalEta(""), canonicalEta("1 day"), canonicalEta("12 Hours")]).toEqual([null, null, null, "1 hari", "12 jam"])
  })

  it("a cargo service below the courier's own minimum is unavailable; at the minimum it is offered", async () => {
    const t = await geraiWithOutlet("kuotacargo")
    mockCargoMinKg.set("JNECargo", 10)
    const at7 = (await quote(t.cookie, { mode: "none", weightGram: 7000 })).body.data.cards
    expect(card(at7, "JNECargo")).toMatchObject({ available: false, unavailableReason: "Kargo kurir ini mulai 10 kg." })
    expect(card(at7, "SiCepatCargo")).toMatchObject({ available: true })
    expect(card((await quote(t.cookie, { mode: "none", weightGram: 10_000 })).body.data.cards, "JNECargo")).toMatchObject({ available: true })
  })
})

describe("billed weight (PRICE-03)", () => {
  it("is the kilograms the price is made of, Minipack exact; the raw weight stays beside it", async () => {
    const t = await geraiWithOutlet("kuotaberat")
    const at = async (weightGram: number, code: string, extra: Record<string, unknown> = {}) => {
      const c = card((await quote(t.cookie, { mode: "none", weightGram, ...extra })).body.data.cards, code) as Card & { billedWeightGram: number; billableWeightGram: number }
      return [c.billedWeightGram, c.billableWeightGram, c.publishShippingIdr]
    }
    expect(await at(500, "JT")).toEqual([1000, 500, 12_500])
    expect(await at(1200, "JT")).toEqual([1000, 1200, 12_500])
    expect(await at(1400, "JT")).toEqual([2000, 1400, 25_000])
    expect(await at(1200, "JT", { lengthCm: 30, widthCm: 20, heightCm: 15 })).toEqual([2000, 1500, 25_000])
    expect(await at(250, "lion")).toEqual([250, 250, 8000])
  })
})

describe("a short outage is not a refusal (PRICE-06)", () => {
  // JNE (divisor 4000) goes at 2 kg and the others at 1 kg, so this parcel needs two estimates.
  const PARCEL = { mode: "none", weightGram: 1000, lengthCm: 30, widthCm: 20, heightCm: 12 }
  it("only the cards of the unread weight say so, and freezing one answers 502", async () => {
    const t = await geraiWithOutlet("kuotaputus")
    mockFaults.estimateAnswer = (q) => (q.get("weight") === "1" ? { status: 500, body: { success: false, message: "down" } } : undefined)
    const cards = (await quote(t.cookie, PARCEL)).body.data.cards
    expect(card(cards, "JNE")).toMatchObject({ available: true, publishShippingIdr: 24_000 })
    expect(card(cards, "JT")).toMatchObject({ available: false, unavailableReason: "Tarif kurir ini belum bisa diambil. Tekan Hitung Ulang." })
    expect(card(cards, "JT")).not.toHaveProperty("rateUnread")
    const freeze = async () => {
      const r = await appPost("/quotes/freeze", t.cookie, { destinationAreaId: DEST, serviceCode: "JT", ...PARCEL })
      return { status: r.status, error: ((await r.json()) as { error?: { code: string; message: string } }).error }
    }
    expect(await freeze()).toMatchObject({ status: 502, error: { code: "PROVIDER_UNAVAILABLE", message: "Mengantar sedang tidak bisa dihubungi. Coba lagi sebentar lagi." } })
    delete mockFaults.estimateAnswer
    expect((await freeze()).status).toBe(201)
    // A courier that does not serve the route keeps its own answer.
    mockUnsupported.add("JT")
    expect(await freeze()).toMatchObject({ status: 409, error: { code: "SERVICE_UNAVAILABLE" } })
  })

  it("the COD fee that could not be read answers 502 too; a refused one stays a refusal", async () => {
    const t = await geraiWithOutlet("kuotaputuscod")
    const freeze = async () => (await appPost("/quotes/freeze", t.cookie, { destinationAreaId: DEST, serviceCode: "JT", mode: "sender_bears_fee", codGoodsIdr: 100_000, weightGram: 1000 })).status
    mockFaults.estimateAnswer = (q) => (q.has("COD_AMOUNT") ? { status: 429, body: { success: false, message: "slow down" } } : undefined)
    expect(await freeze()).toBe(502)
    mockFaults.estimateAnswer = (q) => (q.has("COD_AMOUNT") ? { status: 400, body: { success: false, message: "bad" } } : undefined)
    expect(await freeze()).toBe(409)
  })
})

it("a key being replaced is said without developer words (WORDS-08)", async () => {
  const t = await geraiWithOutlet("kuotakunci")
  await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE mengantar_connections SET rotation_state = 'in_flight'"))
  expect((await quote(t.cookie, { mode: "none" })).body).toMatchObject({ error: { code: "NOT_CONNECTED", message: "Gerai belum terhubung ke Mengantar atau kunci Mengantar sedang diganti." } })
})

describe("medals (PRICE-04)", () => {
  const input = { originAreaId: ORIGIN, destinationAreaId: DEST, actualWeightGram: 1000, dims: null, codGoodsIdr: 150_000, packingIdr: 0, serviceFeeIdr: 0, promoIdr: 0, declaredValueIdr: 0, dangerousGoods: false }
  const make = (mode: Parameters<typeof medals>[1], rows: Array<[code: string, P: number, F: number, eta: string | null]>): QuoteCard[] =>
    rows.map(([serviceCode, P, F, eta]) =>
      buildCard({ serviceCode, courierCode: serviceCode, courierName: serviceCode, name: serviceCode, serviceClass: "regular", billableWeightGram: 1000, providerWeightKg: 1, advisoryMaxWeightGram: null, weightAdvisory: null, eta, dropOffOnly: false, minipack: false, available: true, unavailableReason: null }, { P, N: P, F, observedBps: null, rawDiscount: null }, { ...input, mode, codGoodsIdr: mode === "none" || mode === "dfod" ? 0 : 150_000 }, null),
    )
  const ROWS: Parameters<typeof make>[1] = [["JNE", 12_000, 5000, "2-3 hari"], ["JTEco", 10_500, 5000, "3-5 hari"], ["JT", 12_500, 5000, "2-4 hari"]]
  it("ranks by what the sender or receiver pays in every mode; an equal value is no medal", () => {
    // Two rows share the fastest lower bound: the first keeps it, because a third one is slower.
    expect(medals(make("none", ROWS), "none")).toEqual({ termurah: "JTEco", tercepat: "JNE", cairTerbesar: null })
    expect(medals(make("cod_all_in", ROWS), "cod_all_in")).toEqual({ termurah: "JTEco", tercepat: "JNE", cairTerbesar: "JTEco" })
    expect(medals(make("dfod", ROWS), "dfod")).toMatchObject({ termurah: "JTEco", cairTerbesar: null })
    // Also with a lone card, where no tie hides it: COD Ongkir pays the sender nothing.
    expect(medals(make("dfod", ROWS.slice(0, 1)), "dfod")).toMatchObject({ termurah: "JNE", cairTerbesar: null })
    expect(medals(make("buyer_bears_fee", ROWS), "buyer_bears_fee")).toMatchObject({ termurah: "JTEco", cairTerbesar: null })
    expect(medals(make("sender_bears_fee", ROWS), "sender_bears_fee")).toMatchObject({ termurah: "JTEco", cairTerbesar: null })
    const feeDiffers = make("sender_bears_fee", [["JNE", 12_000, 5000, null], ["JT", 12_000, 4000, null]])
    expect(medals(feeDiffers, "sender_bears_fee")).toEqual({ termurah: null, tercepat: null, cairTerbesar: "JT" })
    // All-in: the cheaper shipping loses to the higher COD fee.
    expect(medals(make("cod_all_in", [["JNE", 12_000, 3000, null], ["JT", 11_000, 6000, null]]), "cod_all_in")).toMatchObject({ termurah: "JNE", cairTerbesar: "JNE" })
    // One known ETA among two cards beats nothing; a lone card is not a tie.
    expect(medals(make("none", [["JNE", 12_000, 0, "2-3 hari"], ["JT", 12_000, 0, null]]), "none")).toEqual({ termurah: null, tercepat: null, cairTerbesar: null })
    expect(medals(make("none", [["JNE", 12_000, 0, "2-3 hari"]]), "none")).toMatchObject({ termurah: "JNE", tercepat: "JNE" })
    // Seen live 2027-01-02: the cheapest at "2-4 hari" was marked above a courier at "2-3 hari".
    expect(medals(make("none", [["JTEco", 10_500, 0, "2-4 hari"], ["SAP", 14_500, 0, "2-3 hari"], ["JT", 21_000, 0, "2-4 hari"]]), "none").tercepat).toBe("SAP")
    // "2-4 hari" is Mengantar's default: being the lowest proves nothing.
    expect(medals(make("none", [["JTEco", 10_500, 0, "2-4 hari"], ["SiCepat", 14_500, 0, "4-6 hari"]]), "none").tercepat).toBeNull()
  })
  it("the counter gets them: COD all-in crowns the lowest shipping plus fee, COD Ongkir no payout", async () => {
    const t = await geraiWithOutlet("kuotamedali")
    const allIn = (await quote(t.cookie, { mode: "cod_all_in", codGoodsIdr: 150_000 })).body.data
    const best = allIn.cards.filter((c) => c.available).sort((a, b) => a.publishShippingIdr + a.codFeeIdr - (b.publishShippingIdr + b.codFeeIdr))[0]!
    expect(allIn.medals.termurah).toBe(best.serviceCode)
    expect(allIn.medals.termurah).toBe("JTEco")
    expect((await quote(t.cookie, { mode: "dfod" })).body.data.medals.cairTerbesar).toBeNull()
  })
})

describe("Lion Minipack (Mengantar 2.2.0, TASK-744)", () => {
  it("a lion parcel of at most 300 g goes at its own weight; the Minipack row is flagged and never feeds the verifier", async () => {
    const t = await geraiWithOutlet("kuotamini")
    const small = (await quote(t.cookie, { mode: "none", weightGram: 250 })).body.data.cards as Array<Card & { minipack?: boolean; billableWeightGram?: number }>
    expect(card(small, "lion")).toMatchObject({ available: true, minipack: true, publishShippingIdr: 8000, billableWeightGram: 250 })
    // Every other service keeps the 1 kg minimum.
    expect(card(small, "JT")).toMatchObject({ publishShippingIdr: 12500, minipack: false })
    const rules = await env.DB.prepare("SELECT service_code, observed_bps FROM tenant_discount_rules WHERE tenant_id = ? AND service_code IN ('lion','JT')").bind(t.tenantId).all<{ service_code: string; observed_bps: number | null }>()
    const obs = Object.fromEntries(rules.results.map((r) => [r.service_code, r.observed_bps]))
    expect(obs.lion).toBeNull()
    expect(obs.JT).not.toBeNull()
    // 310 g is past the Minipack limit: the regular lion rate at the 1 kg minimum.
    const over = (await quote(t.cookie, { mode: "none", weightGram: 310 })).body.data.cards as Array<Card & { minipack?: boolean }>
    expect(card(over, "lion")).toMatchObject({ minipack: false, publishShippingIdr: 11200 })
    // A route or account without Minipack answers the regular rate at the parcel's own weight.
    mockUnsupported.add("lionMinipack")
    const none = (await quote(t.cookie, { mode: "none", weightGram: 250 })).body.data.cards as Array<Card & { minipack?: boolean }>
    expect(card(none, "lion")).toMatchObject({ minipack: false, publishShippingIdr: 11200 })
  })

  it("eligibleServices: only lion within 300 g leaves the 1 kg minimum", () => {
    const entry = (service_code: string) => ({ service_code, courier_code: service_code, courier_name: service_code, display_name: service_code, service_class: "regular", cod_supported: 1, rounding_tolerance_gram: 300, min_weight_gram: null, max_weight_gram: null, advisory_max_weight_gram: null, min_cod_idr: null, max_cod_idr: null, min_goods_value_idr: null, max_goods_value_idr: null, dg_supported: 0, booking_eco: 0 }) as unknown as Parameters<typeof eligibleServices>[0][number]
    const input = { mode: "none", actualWeightGram: 300, dims: null, dangerousGoods: false, declaredValueIdr: 0 } as unknown as Parameters<typeof eligibleServices>[2]
    const kg = Object.fromEntries(eligibleServices([entry("lion"), entry("JT")], new Set(), input, true).map((s) => [s.entry.service_code, s.weightKg]))
    expect(kg).toEqual({ lion: 0.3, JT: 1 })
    const heavier = Object.fromEntries(eligibleServices([entry("lion")], new Set(), { ...input, actualWeightGram: 301 }, true).map((s) => [s.entry.service_code, s.weightKg]))
    expect(heavier.lion).toBe(1)
    // Off unless the caller weighs the parcel and warns (only the counter quote opts in).
    expect(eligibleServices([entry("lion")], new Set(), input)[0]!.weightKg).toBe(1)
  })
})

describe("quick check, freeze, rate limit, observations, projection", () => {
  it("quick check allocates no INV slug; freeze allocates one slug and stores the frozen quote", async () => {
    const t = await geraiWithOutlet("kuotaempat")
    const slugs = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM inv_slugs").one().n)
    const snaps = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM quote_snapshots").one().n)
    await quote(t.cookie, { mode: "none" })
    await quote(t.cookie, { mode: "sender_bears_fee", codGoodsIdr: 150000 })
    expect([await slugs(), await snaps()]).toEqual([0, 0])
    const f = await appPost("/quotes/freeze", t.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "sender_bears_fee", codGoodsIdr: 150000, serviceCode: "JT" })
    expect(f.status).toBe(201)
    const { slug } = ((await f.json()) as { data: { slug: string } }).data
    expect(slug).toMatch(/^[0-9a-z]{7}$/)
    expect([await slugs(), await snaps()]).toEqual([1, 1])
    const snap = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<Record<string, number | string>>("SELECT * FROM quote_snapshots").one())
    expect(snap).toMatchObject({ shipment_slug: slug, cod_fee_mode: "sender_bears_fee", cod_fee_idr: 5411, cod_collection_total_idr: 162500, provider_net_shipping_idr: 10000, publish_shipping_idr: 12500, provider_weight_kg_text: "1" })
  })

  it("observed_bps recorded per service class (regular discount, cargo cargoDiscount/cargoPrice) on every quote", async () => {
    const t = await geraiWithOutlet("kuotalima")
    mockDiscountBps.set("JT", 1990).set("JNECargo", 2500)
    await quote(t.cookie, { mode: "none", weightGram: 7000 })
    const rows = await env.DB.prepare("SELECT service_code, observed_bps, verification_state FROM tenant_discount_rules WHERE tenant_id = ? AND service_code IN ('JT','JNECargo')").bind(t.tenantId).all<{ service_code: string; observed_bps: number; verification_state: string }>()
    const by = Object.fromEntries(rows.results.map((r) => [r.service_code, r]))
    // DEC-255 (TASK-708): mock JT discount = floor(12.500 × 1990 / 10000) = 2.487 (within ±1 Rp of 19.90%),
    // so exact-percent snap preserves 1990 bps without ±1 bp rounding drift.
    expect(by.JT).toMatchObject({ observed_bps: 1990 })
    expect(by.JNECargo).toMatchObject({ observed_bps: 2500 })
  })

  it("a flat rate costs what Mengantar takes, says no percentage, and never feeds the verifier (DEC-379)", async () => {
    const t = await geraiWithOutlet("kuotaflat")
    const stored = () => env.DB.prepare("SELECT assigned_bps, observed_bps FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = 'Sap'").bind(t.tenantId).first()
    await quote(t.cookie, { mode: "none" })
    expect(await stored()).toEqual({ assigned_bps: 2000, observed_bps: 2000 })
    mockFlat.set("SAP", 100)
    const cards = (await quote(t.cookie, { mode: "none" })).body.data.cards
    expect(card(cards, "Sap")).toMatchObject({ publishShippingIdr: 11000, providerNetShippingIdr: 10900, observedBps: null, effectiveGeraiCostIdr: 10900, estimatedProfitIdr: 100 })
    expect(card(cards, "JT")).toMatchObject({ observedBps: 2000 })
    expect(await stored()).toEqual({ assigned_bps: 2000, observed_bps: 2000 })
    // A discount above the one asked for: the cost is still the real one, never the asked percentage.
    mockDiscountBps.set("JT", 3000)
    expect(card((await quote(t.cookie, { mode: "none" })).body.data.cards, "JT")).toMatchObject({ providerNetShippingIdr: 8750, effectiveGeraiCostIdr: 8750 })
  })

  it("per-tenant quote rate limit; another gerai is unaffected", async () => {
    const a = await geraiWithOutlet("kuotaenam")
    const b = await geraiWithOutlet("kuotatujuh")
    await env.DB.prepare("INSERT INTO auth_throttle (key, count, window_started_at) VALUES (?, 30, ?)").bind(`quote:${a.tenantId}`, Date.now()).run()
    const r = await quote(a.cookie, { mode: "none" })
    expect(r.status).toBe(429)
    expect(r.body.error).toMatchObject({ code: "QUOTE_RATE_LIMITED", message: "Terlalu banyak cek ongkir. Coba lagi sebentar lagi." })
    expect((await quote(b.cookie, { mode: "none" })).status).toBe(200)
  })

  it("Kasir sees customer prices only (no N, discount, cost or margin)", async () => {
    const t = await geraiWithOutlet("kuotadelapan")
    const k = await appUser("kasir.kuota@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const r = await quote(k.cookie, { mode: "sender_bears_fee", codGoodsIdr: 150000 })
    expect(r.status).toBe(200)
    expect(ownerOnlyKeysIn(r.body)).toEqual([])
    const jt = card(r.body.data.cards, "JT")
    expect(jt.providerNetShippingIdr).toBeUndefined()
    expect(jt.estimatedProfitIdr).toBeUndefined()
    expect(jt.publishShippingIdr).toBe(12500)
    const bad = await quote(k.cookie, { mode: "sender_bears_fee", codGoodsIdr: 500, destinationAreaId: "x" })
    expect(bad.status).toBe(422)
  })
})

describe("a seller key Mengantar no longer takes", () => {
  it("the quote reads the current key back and answers; when there is none, it says which account trouble it is", async () => {
    const t = await geraiWithOutlet("kunciganti")
    const reg = await (await resolvePartnerClient(env, { bypassCache: true })).register({ name: "Gerai", email: "kunciganti@seller.test", phone: "081200000000", externalUserId: t.tenantId })
    if (reg.kind !== "ok" || !reg.data.apiKey) throw new Error("mock register failed")
    await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "connected", sellerId: reg.data.sellerId, externalUserId: t.tenantId, apiKey: reg.data.apiKey })
    mockRejectedKeys.add(reg.data.apiKey)
    mockSellerSelfRegenerate(reg.data.sellerId, "API-KUNCI-BARU-1")
    const healed = await quote(t.cookie, { mode: "none" })
    expect(healed.status).toBe(200)
    expect(card(healed.body.data.cards, "JT").available).toBe(true)
    // Refused again within the window: no second read, and never "Mengantar cannot be reached".
    mockRejectedKeys.add("API-KUNCI-BARU-1")
    expect((await quote(t.cookie, { mode: "none" })).body.error).toMatchObject({ code: "KEY_REJECTED" })
    const area = { destinationAreaId: DEST, weightGram: 1000, mode: "none" }
    const { parseQuoteInput, runQuote } = await import("../../src/pricing/quote/service")
    await expect(runQuote(env, t.tenantId, parseQuoteInput(area, ORIGIN), Date.now(), { publicPage: true })).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" })
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = 'provider_restricted'"))
    expect((await quote(t.cookie, { mode: "none" })).body.error).toMatchObject({ code: "SELLER_RESTRICTED" })
  })
})

describe("advisory weight limits (FACTS-11)", () => {
  it("no note at the limit, note one gram above, NULL shows nothing, service stays selectable, hard limits still block", async () => {
    const t = await geraiWithOutlet("kuotaadvis")
    // At 50,000 g: JNE (advisory 50 kg) has no note; JT/pos/spx/anteraja still within 50 kg hard limit,
    // while anteraja (advisory 30 kg vs hard 50 kg) warns non-blockingly and stays available.
    const at50 = (await quote(t.cookie, { mode: "none", weightGram: 50_000, declaredValueIdr: 100_000 })).body.data.cards
    expect(card(at50, "JNE")).toMatchObject({ available: true, unavailableReason: null, advisoryMaxWeightGram: 50_000, weightAdvisory: null })
    expect(card(at50, "SiCepat")).toMatchObject({ available: true, advisoryMaxWeightGram: 50_000, weightAdvisory: null })
    expect(card(at50, "Sap")).toMatchObject({ available: true, advisoryMaxWeightGram: 50_000, weightAdvisory: null })
    expect(card(at50, "iDexpress")).toMatchObject({ available: true, advisoryMaxWeightGram: 50_000, weightAdvisory: null })
    expect(card(at50, "SiCepatCargo")).toMatchObject({ available: true, advisoryMaxWeightGram: 50_000, weightAdvisory: null })
    expect(card(at50, "anteraja")).toMatchObject({
      available: true,
      unavailableReason: null,
      advisoryMaxWeightGram: 30_000,
      weightAdvisory: "Panduan Mengantar: maksimal 30 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })
    expect(card(at50, "SapCargo")).toMatchObject({ available: true, advisoryMaxWeightGram: null, weightAdvisory: null })

    // At 30,000 g: Anteraja and JNE Cargo have no note; one gram above (30,001 g) both warn and stay selectable.
    const at30 = (await quote(t.cookie, { mode: "none", weightGram: 30_000, declaredValueIdr: 100_000 })).body.data.cards
    expect(card(at30, "anteraja")).toMatchObject({ available: true, advisoryMaxWeightGram: 30_000, weightAdvisory: null })
    expect(card(at30, "JNECargo")).toMatchObject({ available: true, advisoryMaxWeightGram: 30_000, weightAdvisory: null })

    const over30 = (await quote(t.cookie, { mode: "none", weightGram: 30_001, declaredValueIdr: 100_000 })).body.data.cards
    expect(card(over30, "anteraja")).toMatchObject({
      available: true,
      unavailableReason: null,
      advisoryMaxWeightGram: 30_000,
      weightAdvisory: "Panduan Mengantar: maksimal 30 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })
    expect(card(over30, "JNECargo")).toMatchObject({
      available: true,
      unavailableReason: null,
      advisoryMaxWeightGram: 30_000,
      weightAdvisory: "Panduan Mengantar: maksimal 30 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })

    // One gram above 50 kg (50,001 g): JNE/SiCepat/Sap/iDexpress/SiCepatCargo warn and remain selectable;
    // hard API limits on JT/JTEco/anteraja/pos/spx still block with no advisory note; SapCargo (NULL) shows nothing.
    const over50 = (await quote(t.cookie, { mode: "none", weightGram: 50_001, declaredValueIdr: 100_000 })).body.data.cards
    for (const code of ["JNE", "SiCepat", "Sap", "iDexpress", "SiCepatCargo"]) {
      expect(card(over50, code), code).toMatchObject({
        available: true,
        unavailableReason: null,
        advisoryMaxWeightGram: 50_000,
        weightAdvisory: "Panduan Mengantar: maksimal 50 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
      })
    }
    for (const code of ["JT", "JTEco", "anteraja", "pos", "spx"]) {
      expect(card(over50, code), code).toMatchObject({
        available: false,
        unavailableReason: "Maksimal 50 kg untuk layanan ini.",
        weightAdvisory: null,
      })
    }
    expect(card(over50, "SapCargo")).toMatchObject({ available: true, advisoryMaxWeightGram: null, weightAdvisory: null })
    expect(card(over50, "iDexpressCargo")).toMatchObject({ available: true, advisoryMaxWeightGram: 70_000, weightAdvisory: null })

    // iDexpressCargo: no note at 70,000 g, note one gram above (70,001 g).
    const at70 = (await quote(t.cookie, { mode: "none", weightGram: 70_000 })).body.data.cards
    expect(card(at70, "iDexpressCargo")).toMatchObject({ available: true, advisoryMaxWeightGram: 70_000, weightAdvisory: null })
    const over70 = (await quote(t.cookie, { mode: "none", weightGram: 70_001 })).body.data.cards
    expect(card(over70, "iDexpressCargo")).toMatchObject({
      available: true,
      advisoryMaxWeightGram: 70_000,
      weightAdvisory: "Panduan Mengantar: maksimal 70 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })

    // Still selectable: freezing a warned service succeeds (201) and carries the advisory note.
    const freeze = await appPost("/quotes/freeze", t.cookie, { destinationAreaId: DEST, weightGram: 50_001, mode: "none", serviceCode: "JNE" })
    expect(freeze.status).toBe(201)
    const frozen = ((await freeze.json()) as { data: { card: Card } }).data.card
    expect(frozen).toMatchObject({
      serviceCode: "JNE",
      available: true,
      advisoryMaxWeightGram: 50_000,
      weightAdvisory: "Panduan Mengantar: maksimal 50 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })
  })

  it("uses billable weight (max(actual, volumetric)), matching the hard limit basis (incl. Lion > 100 kg volumetric)", async () => {
    const t = await geraiWithOutlet("kuotavol")
    // 60 x 60 x 56 cm = 201,600 cm^3: /4000 (JNE) = 50,400 g (> 50 kg -> warns); /6000 (SiCepat) = 33,600 g (<= 50 kg -> no note);
    // anteraja (/6000 = 33,600 g > 30 kg advisory, <= 50 kg hard -> warns and stays selectable).
    const vol = (await quote(t.cookie, { mode: "none", weightGram: 10_000, lengthCm: 60, widthCm: 60, heightCm: 56, declaredValueIdr: 100_000 })).body.data.cards
    expect(card(vol, "JNE")).toMatchObject({
      available: true,
      advisoryMaxWeightGram: 50_000,
      weightAdvisory: "Panduan Mengantar: maksimal 50 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })
    expect(card(vol, "SiCepat")).toMatchObject({ available: true, advisoryMaxWeightGram: 50_000, weightAdvisory: null })
    expect(card(vol, "anteraja")).toMatchObject({
      available: true,
      advisoryMaxWeightGram: 30_000,
      weightAdvisory: "Panduan Mengantar: maksimal 30 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })
    // Lion: 100 kg at limit -> no note; 100 x 100 x 100 cm (/6000 = 166,667 g > 100 kg) -> warns and stays selectable.
    const lionAt = (await quote(t.cookie, { mode: "none", weightGram: 100_000 })).body.data.cards
    expect(card(lionAt, "lion")).toMatchObject({ available: true, advisoryMaxWeightGram: 100_000, weightAdvisory: null })
    const lionOver = (await quote(t.cookie, { mode: "none", weightGram: 10_000, lengthCm: 100, widthCm: 100, heightCm: 100 })).body.data.cards
    expect(card(lionOver, "lion")).toMatchObject({
      available: true,
      advisoryMaxWeightGram: 100_000,
      weightAdvisory: "Panduan Mengantar: maksimal 100 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })
  })

  it("Kasir sees the advisory note on quote and freeze, with zero cost, discount or margin fields", async () => {
    const t = await geraiWithOutlet("kuotakasiradv")
    const k = await appUser("kasir.advis@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const r = await quote(k.cookie, { mode: "none", weightGram: 50_001 })
    expect(r.status).toBe(200)
    expect(ownerOnlyKeysIn(r.body)).toEqual([])
    const jne = card(r.body.data.cards, "JNE")
    expect(jne).toMatchObject({
      available: true,
      advisoryMaxWeightGram: 50_000,
      weightAdvisory: "Panduan Mengantar: maksimal 50 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })
    expect(jne.providerNetShippingIdr).toBeUndefined()
    expect(jne.estimatedProfitIdr).toBeUndefined()
    const freeze = await appPost("/quotes/freeze", k.cookie, { destinationAreaId: DEST, weightGram: 50_001, mode: "none", serviceCode: "JNE" })
    expect(freeze.status).toBe(201)
    const frozenBody = await freeze.json()
    expect(ownerOnlyKeysIn(frozenBody)).toEqual([])
  })
})
