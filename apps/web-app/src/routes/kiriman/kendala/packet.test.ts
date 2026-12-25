import { describe, expect, it } from "vitest"
import { appealText, canPrepare, claimText, isLateClaim, receivedFor, withPhotos, type ClaimPacket } from "./packet"

const P: ClaimPacket = {
  slug: "8k4m2p7", kind: "rusak", status: "draft", deadline_at: Date.UTC(2026, 11, 20), note: "Dus penyok di satu sisi", awb_number: "JX0000000001", courier_code: "JT", mengantar_order_code: "MGT-1",
  actual_weight_gram: 1200, billable_weight_gram: 2000, content_declaration_text: "Pakaian", cod_goods_amount_idr: 185000, cod_fee_mode: "buyer_bears_fee", cod_collection_total_idr: 205500, declared_value_idr: 0, issued_at: Date.UTC(2026, 11, 10), evidence: ["/a", "/b"],
}

describe("claimText", () => {
  it("writes the claim as Indonesian lines", () => {
    const t = claimText(P, P.deadline_at! - 1)
    expect(t.split("\n")[0]).toBe("Klaim paket rusak")
    for (const line of ["Nomor resi: JX0000000001", "Ekspedisi: J&T Express", "Nomor INV gerai: 8K4M2P7", "Berat di loket: 1.200 gram", "Nilai barang: Rp 185.000", "Nilai COD: Rp 205.500", "Video unboxing: dilampirkan pada tiket", "Batas pengajuan klaim: 20 Desember 2026", "Keterangan: Dus penyok di satu sisi", "Foto bukti: 2 lampiran, dikirim bersama pesan ini"]) expect(t).toContain(line)
    expect(t).not.toMatch(/[{}_]|null/)
  })

  it("an unknown value is named as unknown, and zero stays zero", () => {
    const t = claimText({ ...P, actual_weight_gram: null, deadline_at: null, issued_at: null, content_declaration_text: null, note: null, mengantar_order_code: null, cod_fee_mode: "none", evidence: [] })
    for (const line of ["Berat di loket: tidak tercatat", "Tanggal resi terbit: tidak tercatat", "Isi paket: tidak tercatat", "Batas pengajuan klaim: tidak diketahui", "Foto bukti: belum ada"]) expect(t).toContain(line)
    expect(t).not.toContain("Keterangan")
  })
})

describe("goods value and video in the claim text", () => {
  const values = (over: Partial<ClaimPacket>) => claimText({ ...P, ...over }).split("\n").filter((l) => /^Nilai/.test(l))
  it("Non-COD names the declared value or that none was given; COD names goods and collection; COD Ongkir only the collection", () => {
    expect(values({ cod_fee_mode: "none", declared_value_idr: 1_500_000 })).toEqual(["Nilai barang: Rp 1.500.000"])
    expect(values({ cod_fee_mode: "none", declared_value_idr: 0 })).toEqual(["Nilai barang: tidak diisi saat resi dibuat"])
    expect(values({})).toEqual(["Nilai barang: Rp 185.000", "Nilai COD: Rp 205.500"])
    expect(values({ cod_fee_mode: "dfod", cod_goods_amount_idr: 0, cod_collection_total_idr: 25_000 })).toEqual(["Nilai COD: Rp 25.000 (ongkir saja)"])
    expect(values({ cod_fee_mode: "none", declared_value_idr: null })).toEqual(["Nilai barang: tidak tercatat"])
  })
  it("only a damage claim promises the unboxing video, and the photo line stays last", () => {
    expect(["rusak", "hilang", "isi_kurang"].map((kind) => claimText({ ...P, kind }).includes("Video unboxing"))).toEqual([true, false, false])
    expect(claimText(P).split("\n").at(-1)).toMatch(/^Foto bukti/)
  })
})

describe("the claim as a filled-in ticket", () => {
  it("a lost parcel was not received; a damaged or incomplete one was", () => {
    expect(["hilang", "rusak", "isi_kurang"].map(receivedFor)).toEqual(["not_received", "received", "received"])
  })
  it("the photo line names what is really attached and nothing else changes", () => {
    const t = claimText({ ...P, note: "Foto bukti: dus penyok" })
    expect(withPhotos(t, 2)).toBe(t)
    expect(withPhotos(t, 1).split("\n").slice(-2)).toEqual(["Keterangan: Foto bukti: dus penyok", "Foto bukti: 1 lampiran, dikirim bersama pesan ini"])
    expect(withPhotos(t, 0).split("\n").at(-1)).toBe("Foto bukti: belum ada")
  })
  it("only the owner, only a claim not sent yet, and only while there is no damaged/lost ticket", () => {
    expect(["draft", "submitted", "approved", "rejected", "paid", "expired"].filter((status) => canPrepare({ status }, true, ["order"]))).toEqual(["draft", "expired"])
    expect(canPrepare(P, false, [])).toBe(false)
    expect(canPrepare(P, true, ["damaged"])).toBe(false)
  })
  it("late = expired here; a draft past its date is only perhaps late, and the text to Mengantar says it is an estimate", () => {
    const at = P.deadline_at!
    expect([isLateClaim(P), isLateClaim({ status: "expired" })]).toEqual([false, true])
    const line = (status: string, now: number) => claimText({ ...P, status }, now).split("\n").find((l) => l.startsWith("Batas pengajuan klaim"))
    expect(line("draft", at - 1)).toBe("Batas pengajuan klaim: 20 Desember 2026")
    expect(line("draft", at)).toBe("Batas pengajuan klaim: 20 Desember 2026 (perkiraan)")
    expect(line("expired", at)).toBe("Batas pengajuan klaim: 20 Desember 2026")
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
