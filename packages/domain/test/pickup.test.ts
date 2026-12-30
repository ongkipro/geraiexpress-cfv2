import { describe, expect, it } from "vitest"
import { pickupCutoff, SAME_DAY_CUTOFF_WIB } from "../src/pickup"

const at = (text: string) => Date.parse(`2026-12-${text}+07:00`)
const pad = (n: number) => String(n).padStart(2, "0")

describe("same-day pickup cut-off (Mengantar Help 5502313, read 2026-12-25)", () => {
  it("holds the published hours", () => {
    expect(SAME_DAY_CUTOFF_WIB).toEqual({ JNE: 15, SiCepat: 12, Sap: 15, iDexpress: 11, JT: 12, lion: 15, anteraja: 15, pos: 16, spx: 15 })
  })
  it.each(Object.entries(SAME_DAY_CUTOFF_WIB))("%s: before and at the cut-off is in time, a minute after is late", (courier, hour) => {
    const slotAt = at("28T18:00:00")
    const issued = (text: string) => pickupCutoff(courier, [{ issuedAt: at(text), slotAt }], at(text))
    expect(issued(`28T${pad(hour - 1)}:59:00`)).toEqual({ hour, late: false })
    expect(issued(`28T${pad(hour)}:00:00`)).toEqual({ hour, late: false })
    expect(issued(`28T${pad(hour)}:01:00`)).toEqual({ hour, late: true })
  })
  it("the open hour disappears once it has passed; the late warning stays for the slot's own day only", () => {
    const inTime = { issuedAt: at("28T09:00:00"), slotAt: at("28T15:00:00") }
    const late = { issuedAt: at("28T13:00:00"), slotAt: at("28T15:00:00") }
    expect(pickupCutoff("JT", [inTime], at("28T12:01:00"))).toBeNull()
    expect(pickupCutoff("JT", [inTime, late], at("28T17:00:00"))).toEqual({ hour: 12, late: true })
    // The next morning `hari berikutnya` would name the wrong day, and yesterday's parcel hides nothing of today.
    expect(pickupCutoff("JT", [late], at("29T09:00:00"))).toBeNull()
    expect(pickupCutoff("JT", [late, { issuedAt: at("29T08:00:00"), slotAt: at("29T10:00:00") }], at("29T09:00:00"))).toEqual({ hour: 12, late: false })
  })
  it("says nothing for drop-off, a slot on a later day or a courier without a published hour", () => {
    const now = at("28T14:00:00")
    const issuedAt = at("28T13:00:00")
    expect(pickupCutoff("SiCepat", [{ issuedAt, slotAt: null }], now)).toBeNull()
    expect(pickupCutoff("SiCepat", [{ issuedAt, slotAt: at("29T10:00:00") }], now)).toBeNull()
    expect(pickupCutoff("ninja", [{ issuedAt, slotAt: at("28T15:00:00") }], now)).toBeNull()
    // One late parcel among others is enough.
    expect(pickupCutoff("SiCepat", [{ issuedAt: at("28T09:00:00"), slotAt: at("28T11:00:00") }, { issuedAt, slotAt: at("28T15:00:00") }], now)).toEqual({ hour: 12, late: true })
  })
})
