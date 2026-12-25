import { describe, expect, it } from "vitest"
import { pct } from "./trend"

describe("Beranda trend", () => {
  it("has no percentage when the previous period was zero or, after voids, negative", () => {
    expect(pct(100_000, -50_000)).toBeNull()
    expect(pct(-100_000, -50_000)).toBeNull()
    expect(pct(5, 0)).toBeNull()
    expect(pct(100, 50)).toBe(100)
    expect(pct(0, 50)).toBe(-100)
  })
})
