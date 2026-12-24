import { describe, expect, it } from "vitest"
import { BikeIcon, CircleDotIcon, PackageCheckIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react"
import { eventKind } from "./event-icon"
import { paginate } from "./pagination"
import { linkTo } from "./shell"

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

describe("linkTo", () => {
  it("keeps plain paths without a search object", () => {
    expect(linkTo("/kiriman")).toEqual({ to: "/kiriman" })
  })
  it("splits query parameters into a search record for TanStack Link", () => {
    expect(linkTo("/kiriman?tab=kendala&bucket=selisih_berat")).toEqual({
      to: "/kiriman",
      search: { tab: "kendala", bucket: "selisih_berat" },
    })
  })
})

describe("paginate", () => {
  it("slices 1-based pages and clamps out-of-range page numbers", () => {
    const rows = Array.from({ length: 25 }, (_, i) => i + 1)
    expect(paginate(rows, 1, 20)).toEqual({ items: rows.slice(0, 20), page: 1, pageSize: 20, total: 25, totalPages: 2 })
    expect(paginate(rows, 9, 20)).toEqual({ items: rows.slice(20), page: 2, pageSize: 20, total: 25, totalPages: 2 })
    expect(paginate(rows, 0, 20).page).toBe(1)
    expect(paginate([], 1, 20)).toEqual({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 1 })
  })
})
