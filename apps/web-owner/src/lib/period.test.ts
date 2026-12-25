import { describe, expect, it } from "vitest"
import { auditFilters, auditPath, dayLong, isDay } from "./period"

// 2026-12-20 00.30 WIB = 19 December 17.30 UTC.
const NOW = Date.UTC(2026, 11, 19, 17, 30)

describe("Log Audit filters", () => {
  it("a period counts WIB days and includes today", () => {
    expect(auditPath({ periode: "hari-ini" }, NOW)).toBe("/sistem/audit?dari=2026-12-20&sampai=2026-12-20")
    expect(auditPath({ periode: "7h", aksi: "pricing.", gerai: "contoh" }, NOW)).toBe("/sistem/audit?action=pricing.&tenant=contoh&dari=2026-12-14&sampai=2026-12-20")
    expect(auditPath({}, NOW)).toBe("/sistem/audit")
  })
  it("keeps only valid values from the URL; chosen days win over a period", () => {
    expect(auditFilters({ aksi: "x y", gerai: 123, periode: "99h", dari: "2026-12-05", sampai: "2026-12-01" })).toEqual({ aksi: undefined, gerai: "123", periode: undefined, dari: undefined, sampai: undefined })
    expect(auditFilters({ periode: "7h", dari: "2026-12-01", sampai: "2026-12-05" })).toMatchObject({ periode: undefined, dari: "2026-12-01", sampai: "2026-12-05" })
  })
  it("days", () => {
    expect(isDay("2026-02-30")).toBe(false)
    expect(dayLong("2019-03-12")).toBe("12 Maret 2019")
  })
})
