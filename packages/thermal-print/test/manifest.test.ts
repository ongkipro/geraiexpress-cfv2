import { describe, expect, it } from "vitest"
import { initials, MM, suratJalanPdf, textWidthMm, type ManifestData } from "../src"

const base: ManifestData = {
  outlet: { name: "Gerai Sinar Jaya", address: "Jl. Dago No. 1, Coblong, Kota Bandung", phone: "08xx-xxxx-7890" },
  courierName: "J&T",
  batchId: "4f9a2c1e-0000-4000-8000-000000000001",
  handedOverAt: "16 Nov 2026 15.40 WIB",
  printedAt: "17 Nov 2026 09.00 WIB",
  driver: { name: "Budi Kurir", phone: "081299990000", vehicleNo: "D 1234 ABC" },
  signed: null,
  mode: "handed_over",
  items: [
    { inv: "8k4m2p7", awb: "JT4719667079", recipientInitials: initials("Rina Kartika"), weightGram: 1000 },
    { inv: "5n7r3v4", awb: "JT8652839843", recipientInitials: initials("Budi Santoso Putra Wijaya"), weightGram: 2500 },
  ],
}
const text = (pdf: Uint8Array) => new TextDecoder("latin1").decode(pdf)

describe("Surat Jalan PDF", () => {
  it("snapshot: A4, header, rows with initials only, total weight, driver and signature boxes", () => {
    const pdf = suratJalanPdf(base)
    const t = text(pdf)
    expect([...t.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])])).toEqual([[Math.round(210 * MM * 1000) / 1000, Math.round(297 * MM * 1000) / 1000]])
    const shown = [...t.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1])
    expect(shown).toEqual(
      expect.arrayContaining(["SURAT JALAN", "J&T \\267 2 paket", "INV 8K4M2P7", "JT4719667079", "R. K.", "B. S. P.", "1 kg", "2,5 kg", "Total 2 paket \\267 3,5 kg", "Nama: Budi Kurir", "No. polisi: D 1234 ABC", "Tanda tangan kurir", "Tanda tangan gerai"]),
    )
    expect(t).not.toContain("Rina")
    expect(t).not.toContain("Kartika")
  })
  it("an open manifest says when it was printed, never a handover time, and leaves the driver fields blank to sign", () => {
    const t = text(suratJalanPdf({ ...base, handedOverAt: null, driver: { name: null, phone: null, vehicleNo: null } }))
    expect(t).toContain("Dicetak 17 Nov 2026 09.00 WIB \\267 sebelum serah terima")
    expect(t).toContain("Waktu serah: ________________")
    expect(t).toContain("Nama: ________________")
    expect(t).toContain("Tanda tangan kurir")
    const done = text(suratJalanPdf(base))
    expect(done).toContain("16 Nov 2026 15.40 WIB")
    expect(done).not.toContain("Dicetak")
    expect(done).not.toContain("Waktu serah")
  })
  it("a line taken back after the signature stays, marked, and the total still counts what was signed", () => {
    const t = text(suratJalanPdf({ ...base, items: [base.items[0]!, { ...base.items[1]!, undone: true }] }))
    expect(t).toContain("INV 5N7R3V4")
    expect(t.match(/\(dibatalkan dari serah terima\) Tj/g)).toHaveLength(1)
    expect(t).toContain("Total 2 paket \\267 3,5 kg")
    expect(t).toContain("1 paket dibatalkan dari serah terima")
    expect(text(suratJalanPdf(base))).not.toContain("dibatalkan")
  })
  it("a full last page keeps the handover sentence and the signature captions on the paper", () => {
    const rows = (n: number) => text(suratJalanPdf({ ...base, items: Array.from({ length: n }, () => base.items[0]!) }))
    for (const n of [25, 26, 52]) {
      const y = [...rows(n).matchAll(/ ([\d.-]+) Td \((?:Dengan menandatangani|Tanda tangan)/g)].map((m) => Number(m[1]) / MM)
      expect(y).toHaveLength(3)
      for (const v of y) expect(v, `${n} rows`).toBeGreaterThanOrEqual(10)
    }
    expect(rows(26).match(/\/MediaBox/g)).toHaveLength(1)
  })
  it("the courier's box says how it was signed, and stays empty before that", () => {
    expect(text(suratJalanPdf({ ...base, signed: "screen" }))).toContain("(Sudah ditandatangani di layar)")
    expect(text(suratJalanPdf({ ...base, signed: "paper" }))).toContain("(Sudah ditandatangani, lihat foto Surat Jalan)")
    expect(textWidthMm("Sudah ditandatangani, lihat foto Surat Jalan", 7)).toBeLessThan(58)
    expect(text(suratJalanPdf(base))).not.toContain("ditandatangani")
  })
  it("a long outlet address wraps clear of the sheet number", () => {
    const address = "Jl. Contoh Raya Panjang No. 128 Blok C7, RT 004 RW 012, Kelurahan Sukamaju, Kecamatan Contoh, Kabupaten Contoh Barat, Jawa Barat"
    const t = text(suratJalanPdf({ ...base, outlet: { ...base.outlet, address } }))
    const lines = [...t.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]!)
    const at = lines.findIndex((l) => l.startsWith("Jl. Contoh"))
    expect(`${lines[at]} ${lines[at + 1]}`).toBe(address)
    expect(textWidthMm(lines[at]!, 8)).toBeLessThanOrEqual(115)
  })
  it("26 rows per page; footer only on the last page; branch drop-off has no signature boxes", () => {
    const many = { ...base, items: Array.from({ length: 30 }, (_, i) => ({ inv: `abc${String(i).padStart(4, "0")}`, awb: `JT${i}`, recipientInitials: "A.", weightGram: 1000 })) }
    const t = text(suratJalanPdf(many))
    expect(t.match(/\/MediaBox/g)).toHaveLength(2)
    expect(t).toContain("hal. 2/2")
    const drop = text(suratJalanPdf({ ...base, mode: "dropped_at_branch", driver: { name: null, phone: null, vehicleNo: null } }))
    expect(drop).toContain("Diantar sendiri oleh gerai ke agen ekspedisi.")
    expect(drop).toContain("No. 4F9A2C1E")
    expect(drop).not.toMatch(/manifest|cabang/i)
    expect(drop).not.toContain("Tanda tangan kurir")
  })
})
