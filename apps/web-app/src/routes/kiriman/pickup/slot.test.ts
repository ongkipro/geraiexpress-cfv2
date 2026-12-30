import { describe, expect, it } from "vitest"
import { cutoffText, hasAgent, missedHelp, slotText } from "./slot"

const at = Date.parse("2026-12-24T10:00:00+07:00")
const MIN = 60_000

describe("cutoffText", () => {
  it("names the cut-off, or says a late parcel may wait a day", () => {
    expect(cutoffText({ hour: 12, late: false })).toBe("Batas jemput hari ini: 12.00 WIB")
    expect(cutoffText({ hour: 12, late: true })).toBe("Terbit setelah 12.00 WIB. Kurir mungkin baru datang hari berikutnya.")
  })
})

describe("missedHelp", () => {
  it("never promises a new pickup, and names no agent for Anteraja", () => {
    expect(missedHelp("JT")).toContain("atau antar sendiri ke agen")
    expect(missedHelp("anteraja")).toBe("Jemput ulang tidak bisa dipesan dari sini. Buat tiket pickup di Mengantar.")
  })
})

describe("hasAgent", () => {
  it("offers `Diantar Sendiri ke Agen` for every courier but Anteraja", () => {
    expect(["JNE", "SiCepat", "Sap", "iDexpress", "JT", "lion", "anteraja", "pos", "spx"].filter((c) => !hasAgent(c))).toEqual(["anteraja"])
  })
})

describe("slotText", () => {
  it("shows the slot in WIB with the time remaining or passed", () => {
    expect(slotText(at, at - 80 * MIN)).toBe("Kam, 24 Des 10.00 WIB · 1 jam 20 menit lagi")
    expect(slotText(at, at - 120 * MIN)).toMatch(/· 2 jam lagi$/)
    expect(slotText(at, at - 26 * 60 * MIN)).toMatch(/· 1 hari 2 jam lagi$/)
    expect(slotText(at, at)).toMatch(/· sekarang$/)
    expect(slotText(at, at + 5 * MIN)).toMatch(/· lewat 5 menit$/)
  })
})
