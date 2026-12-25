import { describe, expect, it } from "vitest"
import { billedGram } from "./billed-weight"

describe("billedGram (PRICE-03)", () => {
  it("is the weight the order carries, not the raw one: 1.200 g ordered at 2 kg, Minipack 250 g exact", () => {
    expect(billedGram({ provider_weight_kg_text: "2", billable_weight_gram: 1200 })).toBe(2000)
    expect(billedGram({ provider_weight_kg_text: "0.25", billable_weight_gram: 250 })).toBe(250)
  })
  it("falls back to the stored weight when the text is missing or unreadable", () => {
    for (const text of [undefined, null, "", "x", "0"]) expect(billedGram({ provider_weight_kg_text: text, billable_weight_gram: 1500 })).toBe(1500)
  })
})
