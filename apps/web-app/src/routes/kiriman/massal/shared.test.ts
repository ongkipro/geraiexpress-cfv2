import { describe, expect, it } from "vitest"
import { matchPostalCode, payNote, type BulkView } from "./shared"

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
