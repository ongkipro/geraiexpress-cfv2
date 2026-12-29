import { describe, expect, it } from "vitest"
import { feeLeftOut, labelPart, matchPostalCode, rowsSummary } from "./shared"

describe("the postal code of a listed district match (Paket Massal)", () => {
  it("is the match's own, none when the area has none, and what the row said only for a match stored without one", () => {
    expect(matchPostalCode({ postalCode: "61216" }, "99999")).toBe("61216")
    expect(matchPostalCode({ postalCode: "61216" }, undefined)).toBe("61216")
    // The area is known to have no code: a code of the file that fitted no match does not stay, as after a search.
    expect(matchPostalCode({ postalCode: null }, "99999")).toBe("")
    // Checked before the matches carried their code: nothing is known about it, so the row keeps what it said.
    expect(matchPostalCode({}, "99999")).toBe("99999")
    expect(matchPostalCode({}, undefined)).toBe("")
  })
})

describe("the labels one press prints (Paket Massal)", () => {
  const issued = (n: number, printed: (i: number) => boolean = () => false) => Array.from({ length: n }, (_, i) => ({ awb_number: `JX${i + 1}`, shipment_slug: `inv${i + 1}`, print_count: printed(i + 1) ? 1 : 0, dispatch_state: "issued" }))
  it("up to 50 labels go in one press, asking for a reason once any of them was printed", () => {
    const none = { awb_number: null, shipment_slug: "inv0", print_count: 0, dispatch_state: "draft" }
    expect(labelPart([none, ...issued(50)], null)).toMatchObject({ label: "Cetak Semua (50)", reprint: false, next: null, slugs: issued(50).map((r) => r.shipment_slug) })
    expect(labelPart(issued(50, (i) => i === 50), null)).toMatchObject({ label: "Cetak Semua (50)", reprint: true })
    expect(labelPart([none], null)).toMatchObject({ label: "Cetak Semua (0)", slugs: [], next: null })
  })
  it("more than 50 go 50 a press, and only a part with a printed label asks for a reason", () => {
    expect(labelPart(issued(101), null)).toMatchObject({ label: "Cetak 1–50", index: 0, next: 1, reprint: false })
    const first = issued(101, (i) => i <= 50)
    expect(labelPart(first, 1)).toMatchObject({ label: "Cetak 51–100", next: 2, reprint: false, slugs: first.slice(50, 100).map((r) => r.shipment_slug) })
    expect(labelPart(first, 2)).toMatchObject({ label: "Cetak 101", next: null, slugs: ["inv101"] })
    // Opened again: it goes on at the first label not printed yet; with all of them printed it starts over.
    expect(labelPart(first, null)).toMatchObject({ label: "Cetak 51–100", reprint: false })
    expect(labelPart(issued(101, () => true), null)).toMatchObject({ label: "Cetak 1–50", reprint: true })
    // A cancelled INV is never printed and does not hold the first part open.
    expect(labelPart([{ ...first[0]!, print_count: 0, dispatch_state: "cancelled" }, ...first.slice(1)], null)).toMatchObject({ label: "Cetak 51–100" })
  })
  it("a part whose answer was lost stays the one to print, with its reason", () => {
    expect(labelPart(issued(101, (i) => i <= 50), 0)).toMatchObject({ label: "Cetak 1–50", reprint: true, next: 1 })
  })
  it("a part that is gone falls back to the last one", () => {
    expect(labelPart(issued(60), 4)).toMatchObject({ label: "Cetak 51–60", index: 1, next: null })
  })
})

describe("`Belum termasuk biaya layanan loket` under the totals (Paket Massal)", () => {
  const row = (cod_goods_idr: number, state: "ready" | "created" | "needs_fix") => ({ cod_goods_idr, state })
  it("shows for Non-COD rows unless the gerai is known to charge no fee", () => {
    const rows = [row(0, "ready")]
    expect(feeLeftOut({ serviceFeeIdr: 2000 }, rows)).toBe(true)
    expect(feeLeftOut({ serviceFeeIdr: null }, rows)).toBe(false)
    // Not read yet, or the read failed: an unknown fee is not "no fee" (DEC-346).
    expect(feeLeftOut(null, rows)).toBe(true)
  })
  it("is about Non-COD rows that are or can be created", () => {
    expect(feeLeftOut(null, [row(150_000, "ready"), row(0, "needs_fix")])).toBe(false)
    expect(feeLeftOut(null, [row(150_000, "created"), row(0, "created")])).toBe(true)
  })
})

describe("the rows of a batch in Riwayat Massal", () => {
  it("are ready or to be fixed only while the batch is open", () => {
    expect(rowsSummary({ state: "ready", ready_count: 3, failed_count: 1 })).toEqual({ ready: "3 siap", failed: "1 perlu diperbaiki", fixable: true })
    expect(rowsSummary({ state: "partially_failed", ready_count: 3, failed_count: 1 })).toEqual({ ready: "3 dibuat", failed: "1 tidak ikut dibuat", fixable: false })
    expect(rowsSummary({ state: "done", ready_count: 4, failed_count: 0 })).toEqual({ ready: "4 dibuat", failed: null, fixable: false })
    expect(rowsSummary({ state: "cancelled", ready_count: 4, failed_count: 0 })).toBeNull()
  })
})
