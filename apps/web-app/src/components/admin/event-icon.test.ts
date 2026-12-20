import { describe, expect, it } from "vitest"
import { BikeIcon, CircleDotIcon, PackageCheckIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react"
import { eventKind } from "./event-icon"

describe("eventKind (DEC-281 timeline icons)", () => {
  it("names the event from the raw category before the mapped status", () => {
    expect(eventKind("PICKUP FAILED", "ready_for_pickup")).toEqual([TriangleAlertIcon, "warn"])
    expect(eventKind("ON DELIVERY", "in_transit")).toEqual([BikeIcon, "primary"])
    expect(eventKind(" delivered ", null)).toEqual([PackageCheckIcon, "safe"])
    expect(eventKind("DELIVERY RETURN", null)).toEqual([Undo2Icon, "violet"])
    expect(eventKind("RETURN FAILED", null)).toEqual([TriangleAlertIcon, "warn"])
  })
  it("falls back to the status, and an unknown event is neutral, never an alarm", () => {
    expect(eventKind("SOMETHING NEW", "delivered")).toEqual([PackageCheckIcon, "safe"])
    expect(eventKind(null, "lost")).toEqual([TriangleAlertIcon, "danger"])
    expect(eventKind("SOMETHING NEW", null)).toEqual([CircleDotIcon, "muted"])
  })
})
