import { describe, expect, it } from "vitest"
import { rawParam, wibClock } from "./utils"

describe("rawParam", () => {
  it("keeps a numeric-looking slug as typed and unwraps the router's JSON-quoted form", () => {
    expect(rawParam("lihat", "?lihat=2e45678")).toBe("2e45678")
    expect(rawParam("lihat", "?lihat=%222e45678%22")).toBe("2e45678")
    expect(rawParam("pilih", "?tab=x&pilih=%22ab2cd3e,2345678%22")).toBe("ab2cd3e,2345678")
    expect(rawParam("lihat", "?tab=x")).toBeNull()
  })
})

describe("wibClock", () => {
  it("formats in Asia/Jakarta regardless of the machine zone", () => {
    expect(wibClock(Date.UTC(2026, 11, 19, 7, 5))).toBe("14.05")
  })
})
