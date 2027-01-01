import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { CodPayout } from "./cod-payout"
import type { Detail } from "./types"

const block = (status: string, over: Record<string, unknown> = {}, owner = true, cashier_may_pay_cod = false) =>
  renderToStaticMarkup(createElement(CodPayout, { d: { cashier_may_pay_cod, shipment: { slug: "aaaaaa2", status, sender_cod_payable_idr: 500_000, sender_cod_paid_idr: 0, cod_credit_settled: false, ...over } } as unknown as Detail, owner, reload: () => {} }))
const text = (html: string) => html.replace(/<[^>]+>/g, "")

describe("COD payout on Detail Kiriman", () => {
  it("a lost, returned or cancelled parcel whose COD never came in owes the sender nothing", () => {
    for (const status of ["lost", "rts_in_transit", "cancelled"]) expect(text(block(status))).toBe("COD tidak cair, tidak ada hak pengirim.")
    expect(text(block("lost", { sender_cod_paid_idr: 50_000 }, false))).toBe("COD tidak cair, tidak ada hak pengirim. Sudah dibayar Rp 50.000, tagih kembali ke pengirim.")
  })
  it("the COD came in before the return: the balance stays, without a form the server refuses", () => {
    const html = block("provider_returned", { cod_credit_settled: true })
    expect(text(html)).toBe("Hak COD pengirim Rp 500.000 · sudah dibayar Rp 0 · sisa Rp 500.000Retur atau hilang, periksa dulu")
    expect(html).not.toContain("<input")
  })
  it("a parcel on its way or delivered keeps the payout", () => {
    expect(text(block("in_transit"))).toContain("Sisa hak COD Rp 500.000 · dana COD belum masuk ke saldo MengantarBayar Lebih Dulu")
    expect(block("delivered", { cod_credit_settled: true })).toContain("Cairkan ke Pengirim")
  })
  it("a Kasir gets the form only when the owner allowed it and the COD is in, as the server rules", () => {
    const refused = block("delivered", { cod_credit_settled: true }, false)
    expect(refused).not.toContain("<input")
    expect(text(refused)).toContain("Pencairan COD ke pengirim hanya oleh pemilik gerai.")
    expect(block("delivered", { cod_credit_settled: true }, false, true)).toContain("Cairkan ke Pengirim")
    expect(block("in_transit", {}, false, true)).not.toContain("<input")
  })
})
