import { describe, expect, it } from "vitest"
import { fmtWib, opensClock } from "./types"

describe("opensClock", () => {
  it("rounds up to the minute like the server, in WIB: never a minute early", () => {
    expect(opensClock(Date.UTC(2026, 0, 1, 7, 4, 0))).toBe("14.04")
    expect(opensClock(Date.UTC(2026, 0, 1, 7, 4, 0) + 1)).toBe("14.05")
    expect(opensClock(Date.UTC(2026, 0, 1, 16, 59, 30))).toBe("00.00")
  })
})

describe("fmtWib", () => {
  it("shows the minute a past event happened in, not the next one", () => {
    expect(fmtWib(Date.UTC(2026, 0, 1, 7, 4, 59))).toContain("14.04")
  })
})
