import { describe, expect, it } from "vitest"
import { cutoffText, slotText } from "./slot"

const at = Date.parse("2026-12-24T10:00:00+07:00")
const MIN = 60_000

describe("cutoffText", () => {
  it("names the cut-off, or says a late parcel may wait a day", () => {
    expect(cutoffText({ hour: 12, late: false })).toBe("Batas input untuk jemput hari ini: 12.00 WIB")
    expect(cutoffText({ hour: 12, late: true })).toBe("Terbit setelah pukul 12.00. Kurir mungkin baru menjemput hari berikutnya.")
  })
})

describe("slotText", () => {
  it("shows the slot in WIB with the time remaining or passed", () => {
    expect(slotText(at, at - 80 * MIN)).toMatch(/^24 Des,? 10\.00 WIB · 1 jam 20 menit lagi$/)
    expect(slotText(at, at - 120 * MIN)).toMatch(/· 2 jam lagi$/)
    expect(slotText(at, at - 26 * 60 * MIN)).toMatch(/· 1 hari 2 jam lagi$/)
    expect(slotText(at, at)).toMatch(/· sekarang$/)
    expect(slotText(at, at + 5 * MIN)).toMatch(/· lewat 5 menit$/)
  })
})
