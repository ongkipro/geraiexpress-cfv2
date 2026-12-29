import { describe, expect, it } from "vitest"
import { finalStep, stepTimes } from "./steps"
import type { ShipmentEvent } from "./types"

const ev = (event_at: number, raw_category: string, mapped_status: string | null = null, source = "webhook"): ShipmentEvent => ({ source, raw_category, mapped_status, status_text: null, event_at, event_at_text: null })
const newestFirst = (...e: ShipmentEvent[]) => [...e].sort((a, b) => b.event_at - a.event_at)

describe("stepTimes", () => {
  const booked = ev(10, "PICKUP REQUESTED", "ready_for_pickup")
  it("a finished step shows when it ended, not when it began", () => {
    const events = newestFirst(booked, ev(20, "PICKED UP", "in_transit"), ev(30, "ON DELIVERY", "in_transit"), ev(40, "DELIVERED", "delivered"))
    expect(stepTimes(events, 5, 4)).toEqual([5, 20, 40, 40])
    expect(stepTimes(events.slice(1), 5, 2)).toEqual([5, 20, 20, null])
  })
  it("while waiting for the courier the pickup step shows since when", () => expect(stepTimes([booked], 5, 1)).toEqual([5, 10, null, null]))
  it("the gerai's own handover counts when it came before the first scan, unless it was taken back", () => {
    const handed = ev(15, "handed_to_courier", null, "local")
    expect(stepTimes(newestFirst(booked, handed, ev(20, "PICKED UP", "in_transit")), 5, 2)[1]).toBe(15)
    expect(stepTimes(newestFirst(booked, handed), 5, 2)).toEqual([5, 15, null, null])
    expect(stepTimes(newestFirst(booked, handed, ev(16, "handover_undone", null, "local"), ev(20, "PICKED UP", "in_transit")), 5, 2)[1]).toBe(20)
  })
  it("says nothing when the history does not", () => expect(stepTimes([booked], null, 4)).toEqual([null, null, null, null]))
})

describe("finalStep", () => {
  it("asks to receive the parcel only when it is back, and nothing once the sender has it", () => {
    expect(finalStep("rts_in_transit").note).toBe("Paket sedang kembali ke gerai.")
    expect(finalStep("provider_returned").note).toBe("Terima paket di Meja Retur.")
    expect(finalStep("rts_returned_to_sender")).toMatchObject({ state: "Selesai", tone: "neutral", note: "Paket sudah diambil pengirim." })
    expect(finalStep("provider_returned", true).note).toMatch(/alamat retur terpisah/)
    expect(finalStep("lost").label).toBe("Hilang")
    expect(finalStep("in_transit")).toMatchObject({ label: "Terkirim", tone: null })
  })
})
