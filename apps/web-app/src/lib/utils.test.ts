import { describe, expect, it } from "vitest"
import { bookedPickupText, pickupTime, rawParam, wibClock } from "./utils"

describe("rawParam", () => {
  it("keeps a numeric-looking slug as typed and unwraps the router's JSON-quoted form", () => {
    expect(rawParam("lihat", "?lihat=2e45678")).toBe("2e45678")
    expect(rawParam("lihat", "?lihat=%222e45678%22")).toBe("2e45678")
    expect(rawParam("pilih", "?tab=x&pilih=%22ab2cd3e,2345678%22")).toBe("ab2cd3e,2345678")
    expect(rawParam("lihat", "?tab=x")).toBeNull()
  })
})

describe("bookedPickupText", () => {
  const at = (text: string) => Date.parse(`2026-12-${text}:00+07:00`)
  it("names day, date, hour and WIB, and says when it is not today", () => {
    expect(pickupTime(at("28T10:00"))).toBe("Sen, 28 Des 10.00 WIB")
    const slot = { drop_off: false, slot_at: at("31T10:00") }
    // 00:30 WIB is still the day before in UTC.
    expect(bookedPickupText(slot, at("31T00:30"))).toEqual({ text: "Jadwal jemput: Kam, 31 Des 10.00 WIB (hari ini)", warn: false })
    expect(bookedPickupText(slot, at("30T16:05"))).toEqual({ text: "Jadwal jemput: Kam, 31 Des 10.00 WIB (besok)", warn: true })
    expect(bookedPickupText(slot, at("29T16:05"))).toEqual({ text: "Jadwal jemput: Kam, 31 Des 10.00 WIB", warn: true })
    expect(bookedPickupText(slot, at("31T10:01"))?.text).toContain("(sudah lewat)")
  })
  it("a drop-off says nobody comes; an unknown slot says nothing", () => {
    expect(bookedPickupText({ drop_off: true, slot_at: null })?.text).toBe("Antar ke agen, tidak dijemput kurir")
    expect(bookedPickupText({ drop_off: false, slot_at: null })).toBeNull()
    expect(bookedPickupText(undefined)).toBeNull()
  })
})

describe("wibClock", () => {
  it("formats in Asia/Jakarta regardless of the machine zone", () => {
    expect(wibClock(Date.UTC(2026, 11, 19, 7, 5))).toBe("14.05")
  })
})
