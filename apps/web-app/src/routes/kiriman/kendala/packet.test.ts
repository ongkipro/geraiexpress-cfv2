import { describe, expect, it } from "vitest"
import { appealText, claimText, type ClaimPacket } from "./packet"

const P: ClaimPacket = {
  slug: "8k4m2p7", kind: "rusak", deadline_at: Date.UTC(2026, 11, 20), note: "Dus penyok di satu sisi", awb_number: "JX0000000001", courier_code: "JT", mengantar_order_code: "MGT-1",
  actual_weight_gram: 1200, billable_weight_gram: 2000, content_declaration_text: "Pakaian", cod_goods_amount_idr: 185000, issued_at: Date.UTC(2026, 11, 10), evidence: ["/a", "/b"],
}

describe("claimText", () => {
  it("writes the claim as Indonesian lines", () => {
    const t = claimText(P)
    expect(t.split("\n")[0]).toBe("Klaim paket rusak")
    for (const line of ["Nomor resi: JX0000000001", "Ekspedisi: J&T Express", "Nomor INV gerai: 8K4M2P7", "Berat di loket: 1.200 gram", "Nilai barang COD: Rp 185.000", "Batas pengajuan klaim: 20 Desember 2026", "Keterangan: Dus penyok di satu sisi", "Foto bukti: 2 lampiran, dikirim bersama pesan ini"]) expect(t).toContain(line)
    expect(t).not.toMatch(/[{}_]|null/)
  })

  it("an unknown value is named as unknown, and zero stays zero", () => {
    const t = claimText({ ...P, actual_weight_gram: null, deadline_at: null, issued_at: null, content_declaration_text: null, note: null, mengantar_order_code: null, cod_goods_amount_idr: 0, evidence: [] })
    for (const line of ["Berat di loket: tidak tercatat", "Tanggal resi terbit: tidak tercatat", "Isi paket: tidak tercatat", "Batas pengajuan klaim: tidak diketahui", "Nilai barang COD: tidak ada", "Foto bukti: belum ada"]) expect(t).toContain(line)
    expect(t).not.toContain("Keterangan")
    expect(claimText({ ...P, cod_goods_amount_idr: null })).toContain("Nilai barang COD: tidak tercatat")
  })
})

describe("appealText", () => {
  const R = { awb: "JX0000000001", courier: "JT", actual_weight_gram: 1200, billable_weight_gram: 2000 }
  it("says `banding selisih berat`, the resi and both gerai weights, with no amount and no refund request", () => {
    const t = appealText(R)
    for (const line of ["banding selisih berat", "Nomor resi: JX0000000001", "Ekspedisi: J&T Express", "Berat saat ditimbang di gerai: 1.200 gram", "Berat yang dipakai saat pesanan dibuat: 2.000 gram"]) expect(t).toContain(line)
    expect(t).not.toMatch(/Rp|refund|kembali|null/)
  })
  it("names an unknown weight as unknown", () => {
    expect(appealText({ ...R, actual_weight_gram: null })).toContain("Berat saat ditimbang di gerai: tidak tercatat")
  })
})
