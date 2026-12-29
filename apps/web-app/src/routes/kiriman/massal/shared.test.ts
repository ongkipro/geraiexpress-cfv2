import { describe, expect, it } from "vitest"
import { matchPostalCode, rowsSummary } from "./shared"

describe("the postal code of a listed district match (Paket Massal)", () => {
  it("is the match's own, none when the area has none, and what the row said only for a match stored without one", () => {
    expect(matchPostalCode({ postalCode: "61216" }, "99999")).toBe("61216")
    expect(matchPostalCode({ postalCode: "61216" }, undefined)).toBe("61216")
    // The area is known to have no code: a code of the file that fitted no match does not stay, as after a search.
    expect(matchPostalCode({ postalCode: null }, "99999")).toBe("")
    // Checked before the matches carried their code: nothing is known about it, so the row keeps what it said.
    expect(matchPostalCode({}, "99999")).toBe("99999")
    expect(matchPostalCode({}, undefined)).toBe("")
  })
})

describe("the rows of a batch in Riwayat Massal", () => {
  it("are ready or to be fixed only while the batch is open", () => {
    expect(rowsSummary({ state: "ready", ready_count: 3, failed_count: 1 })).toEqual({ ready: "3 siap", failed: "1 perlu diperbaiki", fixable: true })
    expect(rowsSummary({ state: "partially_failed", ready_count: 3, failed_count: 1 })).toEqual({ ready: "3 dibuat", failed: "1 tidak ikut dibuat", fixable: false })
    expect(rowsSummary({ state: "done", ready_count: 4, failed_count: 0 })).toEqual({ ready: "4 dibuat", failed: null, fixable: false })
    expect(rowsSummary({ state: "cancelled", ready_count: 4, failed_count: 0 })).toBeNull()
  })
})
