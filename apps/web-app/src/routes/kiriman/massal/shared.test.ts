import { describe, expect, it } from "vitest"
import { feeLeftOut, labelPart, payNote, rowsSummary, type BulkView } from "./shared"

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

describe("what the Paket Massal panel says about the counter payment (TASK-837 Z3)", () => {
  const view = (status: string, totals: { due: number; outstanding: number }, rows: Array<[string, string]> = [], change: number | null = null) =>
    ({ batch: { counter_payment_status: status, change_idr: change }, totals, rows: rows.map(([dispatch_state, counter_payment_status]) => ({ dispatch_state, counter_payment_status })) }) as unknown as BulkView
  const rp = (n: number) => `Rp${n}`

  it("shows the payment form while something is owed and the batch is not paid", () => {
    expect(payNote(view("unpaid", { due: 25000, outstanding: 25000 }), rp)).toBeNull()
  })
  it("a paid batch with nothing left says so, with the change", () => {
    expect(payNote(view("paid", { due: 25000, outstanding: 0 }, [], 5000), rp)).toEqual({ tone: "safe", text: "Paket Massal sudah lunas · kembalian Rp5000." })
  })
  it("a paid batch with an INV that became payable later does not say it is paid in full", () => {
    expect(payNote(view("paid", { due: 25000, outstanding: 12500 }, [["issued", "unpaid"]]), rp)).toEqual({ tone: "warn", text: "Paket Massal sudah dibayar, tetapi masih ada INV yang belum lunas senilai Rp12500. Lunasi lewat tombol Tandai Lunas di halaman INV tersebut." })
  })
  it("an unpaid batch whose only bills wait for a certain status does not say all COD", () => {
    const rows: Array<[string, string]> = [["reconciliation_needed", "unpaid"], ["issuing_in_flight", "unpaid"], ["issued", "not_required"]]
    expect(payNote(view("unpaid", { due: 0, outstanding: 0 }, rows), rp)).toEqual({ tone: "warn", text: "Belum ada tagihan yang bisa dibayar: 2 INV masih menunggu kepastian status dari Mengantar. Tagihannya muncul di sini setelah statusnya pasti." })
    expect(payNote(view("unpaid", { due: 12500, outstanding: 0 }, [["cancel_unknown", "unpaid"], ["issued", "paid"]]), rp)?.text).toContain("1 INV masih menunggu kepastian status")
  })
  it("keeps the two old sentences for bills paid per INV and for a batch that is all COD", () => {
    expect(payNote(view("unpaid", { due: 25000, outstanding: 0 }, [["issued", "paid"]]), rp)).toEqual({ tone: "plain", text: "Semua tagihan loket Paket Massal ini sudah dibayar per INV." })
    expect(payNote(view("not_required", { due: 0, outstanding: 0 }, [["issued", "not_required"]]), rp)).toEqual({ tone: "plain", text: "Tidak ada pembayaran di loket untuk Paket Massal ini (semua COD)." })
  })
})
