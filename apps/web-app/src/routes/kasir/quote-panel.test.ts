import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { CourierResults, type QuoteCard, type QuoteForm, type QuoteRequest } from "./quote-panel"

const DEST = "5fc64714f8f44b34aa4cdd60"

function card(overrides: Partial<QuoteCard> & { advisoryMaxWeightGram?: number | null; weightAdvisory?: string | null }): QuoteCard {
  return {
    serviceCode: "JNE",
    courierCode: "JNE",
    courierName: "JNE",
    name: "JNE Reguler",
    serviceClass: "regular",
    billableWeightGram: 50_000,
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
