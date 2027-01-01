import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { loadPosConfig } from "../../lib/pos-config"
import { CourierResults, money, pickupNote, priceOf, type QuoteCard, type QuoteForm, type QuoteRequest } from "./quote-panel"

const DEST = "5fc64714f8f44b34aa4cdd60"

function card(overrides: Partial<QuoteCard> & { advisoryMaxWeightGram?: number | null; weightAdvisory?: string | null }): QuoteCard {
  return {
    serviceCode: "JNE",
    courierCode: "JNE",
    courierName: "JNE",
    name: "JNE Reguler",
    serviceClass: "regular",
    billableWeightGram: 50_000,
    billedWeightGram: 50_000,
    volumetricDivisor: 4000,
    eta: "2-3 hari",
    dropOffOnly: false,
    minipack: false,
    available: true,
    unavailableReason: null,
    publishShippingIdr: 600_000,
    codFeeIdr: 0,
    counterDueIdr: 600_000,
    codCollectionTotalIdr: 0,
    senderCodPayableIdr: 0,
    ...overrides,
  } as QuoteCard
}

function renderResults(cards: QuoteCard[], opts: { owner?: boolean; showMargin?: boolean; tab?: "regular" | "cargo" } = {}) {
  const req: QuoteRequest = { destinationAreaId: DEST, mode: "none", weightGram: cards[0]?.billableWeightGram ?? 50_000 }
  const f = {
    owner: opts.owner ?? false,
    showMargin: opts.showMargin ?? false,
    toggleMargin: () => {},
    area: { id: DEST, label: "Tebet Barat, Tebet, Jakarta Selatan", postalCode: "12810" },
    mode: "none",
    tab: opts.tab ?? "regular",
    setTab: () => {},
    data: { cards, medals: { termurah: null, tercepat: null, cairTerbesar: null } },
    req,
    stale: false,
    ready: true,
    missing: [],
    loading: false,
    error: null,
    submit: async () => {},
    cards: cards.filter((c) => !c.notServed),
    notServed: cards.filter((c) => c.notServed === "refused").map((c) => c.name),
    counts: {
      regular: cards.filter((c) => c.serviceClass === "regular" && c.available).length,
      cargo: cards.filter((c) => c.serviceClass === "cargo" && c.available).length,
    },
  } as unknown as QuoteForm
  return renderToStaticMarkup(
    createElement(CourierResults, {
      f,
      n: 4,
      select: { selected: null, onSelect: () => {} },
    }),
  )
}

describe("CourierResults services not sold on the route (DEC-396)", () => {
  it("names a courier that refuses the route in one line, and leaves out what Mengantar does not list", () => {
    const html = renderResults([
      card({ serviceCode: "JNE" }),
      card({ serviceCode: "SiCepat", name: "SiCepat Reguler", available: false, notServed: "refused", unavailableReason: "x" }),
      card({ serviceCode: "JTEco", name: "J&T ECO", available: false, notServed: "absent", unavailableReason: "x" }),
    ])
    expect(html).toContain("Tidak melayani rute ini: SiCepat Reguler.")
    expect(html).not.toContain("kurir-SiCepat")
    expect(html).not.toContain("J&amp;T ECO")
  })
})

describe("CourierResults weight advisory (FACTS-11)", () => {
  it("shows no note at the advisory limit and no note when the limit is NULL", () => {
    const atLimit = renderResults([
      card({ serviceCode: "JNE", billableWeightGram: 50_000, advisoryMaxWeightGram: 50_000, weightAdvisory: null }),
    ])
    expect(atLimit).not.toContain("Panduan Mengantar:")
    expect(atLimit).not.toContain("data-weight-advisory")

    const unpublished = renderResults(
      [
        card({
          serviceCode: "SapCargo",
          courierCode: "Sap",
          courierName: "SAP Express",
          name: "SAP Cargo",
          serviceClass: "cargo",
          billableWeightGram: 80_000,
          volumetricDivisor: 6000,
          advisoryMaxWeightGram: null,
          weightAdvisory: null,
        }),
      ],
      { tab: "cargo" },
    )
    expect(unpublished).not.toContain("Panduan Mengantar:")
    expect(unpublished).not.toContain("data-weight-advisory")
  })

  it("shows the exact advisory sentence one gram above the limit and keeps the service selectable", () => {
    const msg = "Panduan Mengantar: maksimal 50 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan."
    const html = renderResults([
      card({ serviceCode: "JNE", billableWeightGram: 50_001, advisoryMaxWeightGram: 50_000, weightAdvisory: msg }),
    ])
    expect(html).toContain(msg)
    expect(html).toContain('role="radio"')
    expect(html).toContain('id="kurir-JNE"')
    expect(html).toContain('tabindex="0"')
    expect(html).not.toContain('aria-disabled="true"')
    expect(html).toContain("Pilih")
  })

  it("derives the advisory sentence from advisoryMaxWeightGram when weightAdvisory is omitted, still never for Kasir cost/margin", () => {
    const html = renderResults(
      [card({ serviceCode: "anteraja", courierCode: "anteraja", courierName: "Anteraja", name: "Anteraja", billableWeightGram: 30_001, volumetricDivisor: 6000, advisoryMaxWeightGram: 30_000 })],
      { owner: false, showMargin: true },
    )
    expect(html).toContain("Panduan Mengantar: maksimal 30 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.")
    expect(html).not.toContain("Modal")
    expect(html).not.toContain("Laba pemilik")
  })
})

describe("counter settings that fail to load", () => {
  it("the read rejects: an unknown fee is never an empty configuration", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }))
    await expect(loadPosConfig()).rejects.toThrow()
    vi.unstubAllGlobals()
  })
  it("says so with a retry instead of prices", () => {
    const f = { area: null, tab: "regular", data: null, req: null, stale: false, ready: false, missing: [], errors: {}, error: null, loading: false, cards: [], counts: { regular: 0, cargo: 0 }, posFailed: true, retryPos: () => {} } as unknown as QuoteForm
    const html = renderToStaticMarkup(createElement(CourierResults, { f, n: 4 }))
    expect(html).toContain("Biaya loket gagal dimuat.")
    expect(html).toContain("Coba lagi")
  })
})

describe("cheapest first", () => {
  it("compares the total the row shows, not the shipping fee alone", () => {
    const jt = card({ publishShippingIdr: 11_000, codFeeIdr: 6_000, counterDueIdr: 0, codCollectionTotalIdr: 167_000 })
    const jne = card({ publishShippingIdr: 12_000, codFeeIdr: 3_000, counterDueIdr: 0, codCollectionTotalIdr: 165_000 })
    expect(priceOf("buyer_bears_fee", jne)).toBeLessThan(priceOf("buyer_bears_fee", jt))
    expect(priceOf("cod_all_in", jne)).toBeLessThan(priceOf("cod_all_in", jt))
    expect(priceOf("none", card({ counterDueIdr: 14_500 }))).toBe(14_500)
  })
})

it("an amount field keeps nine digits: a scanned resi never turns into another number", () => {
  expect(money("20000")).toBe("20.000")
  expect(money("12345678901234567890")).toBe("123.456.789")
  expect(money("tunai")).toBe("")
})

describe("billed weight (PRICE-03)", () => {
  it("`tagih` shows the weight of the price, not the raw one", () => {
    const html = renderResults([card({ billableWeightGram: 1500, billedWeightGram: 2000 })])
    expect(html).toContain("tagih 2 kg")
    expect(html).not.toContain("1,5 kg")
  })
})

describe("next pickup on the info line", () => {
  const wib = (day: number, hour: number) => Date.UTC(2026, 11, day, hour - 7)
  it("names the day and hour only when it is not today in WIB", () => {
    expect(pickupNote(wib(7, 10), "JT", wib(5, 17))).toBe("jemput Sen, 7 Des 10.00 WIB")
    // 23:30 WIB on Saturday and 10:00 WIB on Sunday are the same UTC day.
    expect(pickupNote(wib(6, 10), "JT", wib(5, 23) + 30 * 60_000)).toBe("jemput Min, 6 Des 10.00 WIB")
    expect(pickupNote(wib(5, 18), "JT", wib(5, 0))).toBeNull()
    expect(pickupNote(null, "JT")).toBeNull()
  })

  it("today, past the courier's same-day cut-off: the pickup may not come today", () => {
    expect(pickupNote(wib(5, 15), "JT", wib(5, 13))).toBe("lewat batas 12.00 WIB, mungkin tidak dijemput hari ini")
    expect(pickupNote(wib(5, 14), "JT", wib(5, 12))).toBeNull()
    expect(pickupNote(wib(5, 15), "JNE", wib(5, 13))).toBeNull()
    expect(pickupNote(wib(5, 15), "tanpa-data", wib(5, 13))).toBeNull()
  })

  it("a drop-off row shows no pickup", () => {
    const at = Date.now() + 3 * 86_400_000
    expect(renderResults([card({ nextPickupAt: at })])).toContain("jemput ")
    expect(renderResults([card({ nextPickupAt: at, dropOffOnly: true })])).not.toContain("jemput ")
  })
})
