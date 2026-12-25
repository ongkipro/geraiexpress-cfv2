import { describe, expect, it } from "vitest"
import { parseDiscountBand, verificationCheckAt } from "../src"

const t0 = Date.parse("2026-11-16T09:00:00+07:00")

describe("verification schedule and band (spec 02 §2.1; the state table is tested in money.test.ts)", () => {
  it("checks at +15/+60/+120 min, then daily", () => {
    expect([0, 1, 2, 3, 4].map((s) => (verificationCheckAt(t0, s) - t0) / 60_000)).toEqual([15, 60, 120, 120 + 1440, 120 + 2880])
  })
  it("a band needs min <= default <= max within 0..10000", () => {
    expect(parseDiscountBand({ defaultBps: 2000, minBps: 2000, maxBps: 3500 })).toEqual({ defaultBps: 2000, minBps: 2000, maxBps: 3500 })
    expect(parseDiscountBand({ defaultBps: 1500, minBps: 2000, maxBps: 3000 })).toBeNull()
    expect(parseDiscountBand({ defaultBps: 2000, minBps: 2000, maxBps: 10001 })).toBeNull()
    expect(parseDiscountBand({ defaultBps: "2000", minBps: 2000, maxBps: 3000 })).toBeNull()
  })
})
