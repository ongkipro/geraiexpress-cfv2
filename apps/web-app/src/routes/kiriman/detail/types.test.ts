import { describe, expect, it } from "vitest"
import { fmtWib, kendalaBucket, noCodPayout, opensClock, pastCancel, type Detail } from "./types"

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

const inv = (over: Partial<Detail["shipment"]>) => ({ status: "ready_for_pickup", dispatch_state: "issued", provider_status: "ready_for_pickup", custody_stage: "none", ...over }) as Detail["shipment"]

describe("pastCancel (the server's `cancelOwned`)", () => {
  it("an INV still at the desk, or cancelled by the courier there, can be cancelled", () => {
    expect(pastCancel(inv({}))).toBe(false)
    expect(pastCancel(inv({ provider_status: null }))).toBe(false)
    expect(pastCancel(inv({ status: "cancelled", provider_status: "cancelled" }))).toBe(false)
  })
  it("a parcel that was handed over or moved by the courier cannot", () => {
    expect(pastCancel(inv({ status: "handed_to_courier", custody_stage: "handed_to_courier" }))).toBe(true)
    expect(pastCancel(inv({ status: "in_transit", provider_status: "in_transit" }))).toBe(true)
    expect(pastCancel(inv({ status: "delivered", provider_status: "delivered", custody_stage: "handed_to_courier" }))).toBe(true)
    expect(pastCancel(inv({ status: "rts_at_gerai", provider_status: "cancelled", custody_stage: "rts_at_gerai" }))).toBe(true)
  })
  it("an unknown cancel can always be finished", () => expect(pastCancel(inv({ dispatch_state: "cancel_unknown", provider_status: "in_transit" }))).toBe(false))
})

describe("kendalaBucket", () => {
  it("names the list that holds the INV, an open conflict first", () => {
    expect(kendalaBucket(inv({ status: "undelivery_hold" }))).toBe("gagal_antar")
    expect(kendalaBucket(inv({ status: "lost" }))).toBe("bisa_klaim")
    expect(kendalaBucket(inv({ status: "lost", provider_status_conflict_at: 5, conflict_resolved_at: null }))).toBe("bertentangan")
  })
  it("a resolved conflict is no longer one", () => {
    expect(kendalaBucket(inv({ status: "rts_at_gerai", provider_status_conflict_at: 5, conflict_resolved_at: 9 }))).toBeNull()
    expect(kendalaBucket(inv({ status: "lost", provider_status_conflict_at: 5, conflict_resolved_at: 9 }))).toBe("bisa_klaim")
    expect(kendalaBucket(inv({ status: "delivered" }))).toBeNull()
  })
})

it("no COD is paid out for a parcel that was cancelled, returned or lost", () => {
  expect(["cancelled", "rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender", "lost"].every(noCodPayout)).toBe(true)
  expect(["ready_for_pickup", "handed_to_courier", "in_transit", "undelivery_hold", "delivered"].some(noCodPayout)).toBe(false)
})
