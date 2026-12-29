import { describe, expect, it } from "vitest"
import { parseWeight, sanitizeCm, weightUnitFix, wholeCm } from "./input"

describe("weight unit-mistake fix (spec 03 Path B.1)", () => {
  it("reads the same typed number in the other unit", () => {
    expect(weightUnitFix("2", "gram")).toEqual({ unit: "kg", gram: 2000 })
    expect(weightUnitFix("1,5", "gram")).toEqual({ unit: "kg", gram: 1500 }) // not the rounded 2 g
    expect(weightUnitFix("1500", "kg")).toEqual({ unit: "gram", gram: 1500 })
  })
  it("offers nothing without a mistake or when the other reading is not a valid weight", () => {
    for (const [raw, unit] of [["", "gram"], ["10", "gram"], ["1.500", "gram"], ["99,9", "kg"], ["200000", "kg"]] as const) expect(weightUnitFix(raw, unit), `${raw} ${unit}`).toBeNull()
  })
  it("parses Indonesian separators per unit", () => {
    expect(parseWeight("1.500", "gram")).toBe(1500)
    expect(parseWeight("1,25", "kg")).toBe(1250)
  })
})

describe("parcel size", () => {
  it("12,5 cm is 13 cm, never 125", () => {
    for (const [typed, cm] of [["12,5", 13], ["12.5", 13], ["12 cm", 12], ["100,25", 101], ["", 0]] as const) expect(wholeCm(sanitizeCm(typed)), typed).toBe(cm)
    expect(wholeCm("1,2,3")).toBeNaN()
  })
})
