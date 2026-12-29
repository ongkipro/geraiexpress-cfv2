import { describe, expect, it } from "vitest"
import { finalStep, stepTimes } from "./steps"
import type { ShipmentEvent } from "./types"

const ev = (event_at: number, raw_category: string, mapped_status: string | null = null, source = "webhook"): ShipmentEvent => ({ source, raw_category, mapped_status, status_text: null, event_at, event_at_text: null })
const newestFirst = (...e: ShipmentEvent[]) => [...e].sort((a, b) => b.event_at - a.event_at)

describe("stepTimes", () => {
  const booked = ev(10, "PICKUP REQUESTED", "ready_for_pickup")
  it("a finished step shows when it ended, not when it began", () => {
    const events = newestFirst(booked, ev(20, "PICKED UP", "in_transit"), ev(30, "ON DELIVERY", "in_transit"), ev(40, "DELIVERED", "delivered"))
    expect(stepTimes(events, 5, 4, "delivered")).toEqual([5, 20, 40, 40])
    expect(stepTimes(events.slice(1), 5, 2, "in_transit")).toEqual([5, 20, 20, null])
  })
  it("while waiting for the courier the pickup step shows since when", () => expect(stepTimes([booked], 5, 1, "ready_for_pickup")).toEqual([5, 10, null, null]))
  it("the gerai's own handover counts when it came before the first scan, unless it was taken back", () => {
    const handed = ev(15, "handed_to_courier", null, "local")
    expect(stepTimes(newestFirst(booked, handed, ev(20, "PICKED UP", "in_transit")), 5, 2, "in_transit")[1]).toBe(15)
    expect(stepTimes(newestFirst(booked, handed), 5, 2, "handed_to_courier")).toEqual([5, 15, null, null])
    expect(stepTimes(newestFirst(booked, handed, ev(16, "handover_undone", null, "local"), ev(20, "PICKED UP", "in_transit")), 5, 2, "in_transit")[1]).toBe(20)
  })
  it("the last step shows when its own status came, not an earlier failed delivery or the start of the return", () => {
    const failed = newestFirst(booked, ev(20, "PICKED UP", "in_transit"), ev(30, "UNDELIVERED", "undelivery_hold"))
    expect(stepTimes(newestFirst(...failed, ev(50, "DELIVERED", "delivered")), 5, 4, "delivered")).toEqual([5, 20, 30, 50])
    const back = newestFirst(...failed, ev(40, "RTS", "rts_in_transit"), ev(60, "rts_at_gerai", null, "local"), ev(70, "rts_returned_to_sender", null, "local"))
    expect(stepTimes(back, 5, 3, "rts_returned_to_sender")[3]).toBe(70)
  })
  it("the first hub scan starts the way there; the same scan on the way back does not", () => {
    const [hub, later] = [ev(20, "IN WAREHOUSE"), ev(25, "OUTGOING", null, "poll")]
    expect(stepTimes(newestFirst(booked, hub, later), 5, 2, "in_transit")).toEqual([5, 20, 20, null])
    expect(stepTimes(newestFirst(booked, hub, ev(30, "ON DELIVERY", "in_transit")), 5, 2, "in_transit")).toEqual([5, 20, 20, null])
    // No transit category (a booking scan): only the courier's own status counts.
    expect(stepTimes(newestFirst(booked, ev(15, "ON PROCESS"), ev(30, "ON DELIVERY", "in_transit")), 5, 2, "in_transit")).toEqual([5, 30, 30, null])
    expect(stepTimes(newestFirst(booked, ev(40, "RTS", "rts_in_transit"), ev(50, "IN WAREHOUSE")), 5, 3, "rts_in_transit")).toEqual([5, null, 40, 40])
  })
  it("says nothing when the history does not", () => expect(stepTimes([booked], null, 4, "delivered")).toEqual([null, null, null, null]))
})

describe("finalStep", () => {
  it("asks to receive the parcel only when it is back, and nothing once the sender has it", () => {
    expect(finalStep("rts_in_transit").note).toBe("Paket sedang kembali ke gerai.")
    expect(finalStep("provider_returned").note).toBe("Terima paket di Meja Retur.")
    // SPX, iDexpress, Anteraja and Lion end a return in the same status: the server says that it is over.
    expect(finalStep("rts_in_transit", false, true)).toEqual(finalStep("provider_returned"))
    expect(finalStep("rts_in_transit", true, true).note).toMatch(/alamat retur terpisah/)
    expect(finalStep("rts_returned_to_sender")).toMatchObject({ state: "Selesai", tone: "neutral", note: "Paket sudah diambil pengirim." })
    expect(finalStep("provider_returned", true).note).toMatch(/alamat retur terpisah/)
    expect(finalStep("lost").label).toBe("Hilang")
    expect(finalStep("in_transit")).toMatchObject({ label: "Terkirim", tone: null })
  })
})
