import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { CourierResults, pickupNote, type QuoteCard, type QuoteForm, type QuoteRequest } from "./quote-panel"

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
    cards,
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
      empty: "Kosong",
    }),
  )
}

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
    expect(pickupNote(wib(7, 10), wib(5, 17))).toBe("jemput Sen, 7 Des 10.00 WIB")
    // 23:30 WIB on Saturday and 10:00 WIB on Sunday are the same UTC day.
    expect(pickupNote(wib(6, 10), wib(5, 23) + 30 * 60_000)).toBe("jemput Min, 6 Des 10.00 WIB")
    expect(pickupNote(wib(5, 18), wib(5, 0))).toBeNull()
    expect(pickupNote(null)).toBeNull()
  })

  it("a drop-off row shows no pickup", () => {
    const at = Date.now() + 3 * 86_400_000
    expect(renderResults([card({ nextPickupAt: at })])).toContain("jemput ")
    expect(renderResults([card({ nextPickupAt: at, dropOffOnly: true })])).not.toContain("jemput ")
  })
})
