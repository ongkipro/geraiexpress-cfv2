import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { BikeIcon, CircleDotIcon, PackageCheckIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react"
import { bareEdgePadding, DataTableShell } from "./data-table"
import { eventKind } from "./event-icon"
import { PageNav, paginate } from "./pagination"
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
  it("says which rows are shown once; the highlighted number is the page", () => {
    const html = renderToStaticMarkup(createElement(PageNav, { page: 2, totalPages: 3, total: 45, onPageChange: () => {}, itemLabel: "kiriman" }))
    expect(html.replace(/<[^>]+>/g, "")).toMatch(/^Menampilkan 21–40 dari 45 kirimanSebelumnya123Berikutnya$/)
    expect(html).toContain('aria-current="page" aria-label="Halaman 2"')
  })
})

describe("DataTableShell follows the width of its card, not of the screen", () => {
  const html = renderToStaticMarkup(createElement(DataTableShell<{ id: string }>, {
    caption: "Daftar contoh",
    rows: [{ id: "a1" }],
    rowKey: (r) => r.id,
    columns: [{ key: "inv", header: "INV", cell: (r) => r.id }, { key: "wilayah", header: "Wilayah", wide: true, cell: () => "Tebet" }],
  }))
  it("swaps table and list at one and the same width", () => {
    expect(html).toContain('<div class="@container"><div class="hidden overflow-hidden md:@[38rem]:block')
    expect(html).toMatch(/<ul class="[^"]*md:@\[38rem\]:hidden/)
  })
  it("adds a wide column, header and cell, by the card alone", () => {
    expect(html.match(/ hidden @\[56rem\]:table-cell/g)).toHaveLength(2)
    expect(html).not.toMatch(/[ ":]lg:/)
  })
})

describe("bareEdgePadding", () => {
  it("aligns first and last columns to the 20px CardHeader inset", () => {
    const cols = [{}, { wide: true }, {}]
    expect(bareEdgePadding(0, cols)).toBe("pl-5")
    expect(bareEdgePadding(1, cols)).toBe("")
    expect(bareEdgePadding(2, cols)).toBe("pr-5")
  })
  it("moves the inset with the edge columns that show only in a wide card", () => {
    const cols = [{ wide: true }, {}, { wide: true }]
    expect(bareEdgePadding(0, cols)).toBe("@[56rem]:pl-5")
    expect(bareEdgePadding(1, cols)).toBe("pl-5 @[56rem]:pl-3 pr-5 @[56rem]:pr-3")
    expect(bareEdgePadding(2, cols)).toBe("@[56rem]:pr-5")
  })
  it("pads both sides on a single-column table", () => {
    expect(bareEdgePadding(0, [{}])).toBe("pl-5 pr-5")
  })
})
