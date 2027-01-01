import { describe, expect, it } from "vitest"
import { feeLeftOut, issueProgress, labelPart, payNote, reprintParts, rowsSummary, type BulkView } from "./shared"

describe("the labels one press prints (Paket Massal)", () => {
  const issued = (n: number, printed: (i: number) => boolean = () => false) => Array.from({ length: n }, (_, i) => ({ awb_number: `JX${i + 1}`, shipment_slug: `inv${i + 1}`, print_count: printed(i + 1) ? 1 : 0, dispatch_state: "issued" }))
  const slugs = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `inv${from + i}`)
  const none = { awb_number: null, shipment_slug: "inv0", print_count: 0, dispatch_state: "draft" }
  const nothing = { printed: new Set<string>(), refused: new Set<string>() }

  it("says `Cetak Semua` only when every resi is there, none was printed and one file holds them", () => {
    expect(labelPart([none, ...issued(50)], false, nothing, null)).toMatchObject({ label: "Cetak Semua (50)", reprint: false, slugs: slugs(1, 50) })
    expect(labelPart(issued(10), true, nothing, null)).toMatchObject({ label: "Cetak 10 Label Baru", slugs: slugs(1, 10) })
    expect(labelPart(issued(51), false, nothing, null)).toMatchObject({ label: "Cetak 50 Label Baru", slugs: slugs(1, 50), fresh: 51 })
    expect(labelPart([none], false, nothing, null)).toMatchObject({ label: "Cetak Semua (0)", slugs: [] })
  })
  it("prints only labels not printed yet, never mixed with printed ones, so it asks for no reason", () => {
    expect(labelPart(issued(30, (i) => i <= 10), true, nothing, null)).toMatchObject({ label: "Cetak 20 Label Baru", reprint: false, slugs: slugs(11, 30), printed: slugs(1, 10) })
    // A row issued late stands between printed ones: it is new all the same.
    expect(labelPart(issued(60, (i) => i !== 3), false, nothing, null)).toMatchObject({ label: "Cetak 1 Label Baru", slugs: ["inv3"] })
    expect(labelPart(issued(60, () => true), false, nothing, null)).toMatchObject({ slugs: [], fresh: 0, reprint: false })
  })
  it("a label whose file just came is not new any more, before the rows say so", () => {
    expect(labelPart(issued(60), false, { ...nothing, printed: new Set(slugs(1, 50)) }, null)).toMatchObject({ slugs: slugs(51, 60), printed: slugs(1, 50) })
  })
  it("a cancelled INV is never printed and holds nothing up", () => {
    const rows = issued(60)
    rows[0]!.dispatch_state = "cancelled"
    expect(labelPart(rows, false, nothing, null)).toMatchObject({ slugs: slugs(2, 51), fresh: 59 })
    // Cancelled by the courier, which only the print itself finds out.
    expect(labelPart(issued(60), false, { ...nothing, refused: new Set(slugs(1, 50)) }, null)).toMatchObject({ slugs: slugs(51, 60), printed: [] })
  })
  it("a lost answer leads to the same labels again, with a reason once one of them was counted", () => {
    const held = { slugs: slugs(1, 50), counted: false }
    expect(labelPart(issued(120), true, nothing, held)).toMatchObject({ label: "Coba Cetak Lagi (50)", slugs: slugs(1, 50), reprint: false })
    expect(labelPart(issued(120, (i) => i <= 50), true, nothing, held)).toMatchObject({ slugs: slugs(1, 50), reprint: true })
    // The server asked for the reason; the rows on screen are older than that.
    expect(labelPart(issued(120), true, nothing, { ...held, counted: true })).toMatchObject({ slugs: slugs(1, 50), reprint: true })
  })
  it("reprints in parts of 50", () => {
    expect(reprintParts(slugs(1, 101))).toEqual([{ label: "1–50", slugs: slugs(1, 50) }, { label: "51–100", slugs: slugs(51, 100) }, { label: "101", slugs: ["inv101"] }])
    expect(reprintParts([])).toEqual([])
  })
})

describe("how far the resi of a batch are", () => {
  const row = (dispatch_state: string, o: { awb?: string; tried?: boolean; cause?: string; state?: "created" | "needs_fix" } = {}) => ({ state: o.state ?? "created", awb_number: o.awb ?? null, dispatch_state, dispatch_attempted_at: o.tried ? 1 : null, cause: o.cause ?? null })
  it("counts the resi there against those still coming, without the rows that get none by waiting", () => {
    const rows = [row("issued", { awb: "JX1", tried: true }), row("draft"), row("failed"), row("issuing_in_flight"), row("issued", { tried: true, cause: "awb_pending" })]
    const not = [row("failed", { tried: true }), row("provider_unpaid_hold", { tried: true }), row("cancelled"), row("draft", { state: "needs_fix" })]
    expect(issueProgress([...rows, ...not])).toEqual({ ready: 1, total: 5 })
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
