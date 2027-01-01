import { describe, expect, it } from "vitest"
import { parseCsv, rowsFromCsv, templateCsv, validateRow } from "../src/bulk"

describe("CSV", () => {
  it("parses quotes, embedded commas/newlines, CRLF, BOM and ; separators", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","line1\nline2"\r\n')).toEqual([["a", "b"], ["x, y", "line1\nline2"]])
    expect(parseCsv('a;b\n"he said ""hi""";2\n')).toEqual([["a", "b"], ['he said "hi"', "2"]])
  })
  it("template round-trips and maps headers by name in any order", () => {
    const r = rowsFromCsv(templateCsv().replace("Jl. Dago Asri No. 14", "Jl. Dago Asri No. 15"))
    expect(r.ok && r.rows[0]).toMatchObject({ rowNo: 1, name: "Rina Kartika", phone: "0857-1234-8821", weightGram: "1000", declaredIdr: "150000" })
    const swapped = rowsFromCsv("Berat (gram),No HP,Nama Penerima,Alamat,Kecamatan/Kota\n500,081234567890,Budi,Jl. Merdeka 1,Tebet")
    expect(swapped.ok && swapped.rows[0]).toMatchObject({ name: "Budi", weightGram: "500", areaText: "Tebet" })
  })
  it("`Kelurahan/Desa` is an optional column that joins the kecamatan", () => {
    const row = (head: string, cells: string) => {
      const r = rowsFromCsv(`Nama Penerima,No HP,Alamat,${head},Berat (gram)\nBudi,081234567890,Jl. Merdeka 1,${cells},500`)
      return r.ok ? r.rows[0]!.areaText : r.message
    }
    expect(row("Kelurahan/Desa,Kecamatan/Kota", 'Dago,"Coblong, Kota Bandung"')).toBe("Dago, Coblong, Kota Bandung")
    expect(row("Kecamatan,Kelurahan", "Coblong,Dago")).toBe("Dago, Coblong")
    expect(row("Kelurahan/Desa,Kecamatan/Kota", ",Coblong")).toBe("Coblong")
    expect(row("Kecamatan/Kota", "Coblong")).toBe("Coblong")
  })

  it("the example row of the template is never a parcel; the other rows are numbered without it", () => {
    expect(rowsFromCsv(templateCsv())).toEqual({ ok: false, message: "Berkas kosong. Gunakan template Paket Massal." })
    const file = templateCsv().replace("0857-1234-8821", "085712348821") + "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,Tebet,12810,Pakaian,1000\r\n"
    const r = rowsFromCsv(file)
    expect(r.ok && r.rows).toMatchObject([{ rowNo: 1, name: "Rina Kartika", street: "Jl. Tebet Barat No. 14" }])
    const full = templateCsv() + Array.from({ length: 200 }, (_, i) => `Penerima ${i},081234567890,Jl. Mawar 1,,Tebet,,,1000`).join("\r\n")
    expect(rowsFromCsv(full)).toMatchObject({ ok: true })
  })
  it("refuses missing required columns and more than 200 rows", () => {
    expect(rowsFromCsv("Nama Penerima,No HP\nA,0812")).toEqual({ ok: false, message: "Kolom wajib tidak lengkap. Gunakan template Paket Massal." })
    const many = "Nama Penerima,No HP,Alamat,Kecamatan/Kota,Berat (gram)\n" + Array.from({ length: 201 }, () => "A,081234567890,Jl. A 1,Tebet,1000").join("\n")
    expect(rowsFromCsv(many)).toEqual({ ok: false, message: "Maksimal 200 baris per unggahan." })
  })
})

describe("row validation", () => {
  it("a name or address longer than the label is a fixable error in the outlet app; the public API keeps its own limits", () => {
    const long = { ...base, name: "x".repeat(45), street: `Jl. ${"x".repeat(176)}` }
    expect(validateRow(long)).toMatchObject({ ok: true })
    expect(validateRow(long, true)).toEqual({ ok: false, errors: ["Nama penerima terlalu panjang untuk label. Singkatkan 5 huruf", "Alamat terlalu panjang untuk label. Singkatkan 60 huruf"] })
    // Too long for any caller: one reason, not "empty" as well.
    expect(validateRow({ ...base, name: "x".repeat(90) }, true)).toEqual({ ok: false, errors: ["Nama penerima terlalu panjang untuk label. Singkatkan 50 huruf"] })
    expect(validateRow({ ...base, street: "Dago" }, true)).toEqual({ ok: false, errors: ["Alamat minimal dua kata"] })
  })
  const base = { rowNo: 1, name: "Rina", phone: "081234567890", street: "Jl. Dago 1", areaText: "Coblong", postalCode: "", content: "", weightGram: "1000", lengthCm: "", widthCm: "", heightCm: "", codIdr: "", declaredIdr: "", note: "" }
  it("good row normalises phone, defaults content, COD 0", () => {
    expect(validateRow(base)).toMatchObject({ ok: true, row: { phone: "081234567890", content: "Paket", codGoodsIdr: 0, weightGram: 1000, dims: null } })
    expect(validateRow({ ...base, codIdr: "Rp 150.000" })).toMatchObject({ ok: true, row: { codGoodsIdr: 150000 } })
    // Thousands dots and an all-zero decimal part are read; any other fraction is refused, never multiplied.
    expect(validateRow({ ...base, weightGram: "1.500", codIdr: "150000,00", declaredIdr: "1.250.000" })).toMatchObject({ ok: true, row: { weightGram: 1500, codGoodsIdr: 150000, declaredIdr: 1250000 } })
    expect(validateRow({ ...base, weightGram: "1000.0" })).toMatchObject({ ok: true, row: { weightGram: 1000 } })
    for (const weightGram of ["1500.5", "1.5", "1,5", "12.50"]) expect(validateRow({ ...base, weightGram })).toMatchObject({ ok: false })
    // Thousands grouped with a comma (English number format): not 10 g, not Rp150.
    expect(validateRow({ ...base, weightGram: "10,000" })).toEqual({ ok: false, errors: ["Berat 10 g sampai 100 kg"] })
    expect(validateRow({ ...base, declaredIdr: "150,000" })).toEqual({ ok: false, errors: ["Nilai barang tidak valid"] })
    expect(validateRow({ ...base, codIdr: "150000.75" })).toMatchObject({ ok: false })
    expect(validateRow({ ...base, codIdr: "Rp. 150.000" })).toMatchObject({ ok: true, row: { codGoodsIdr: 150000 } })
  })
  it("a size may have a decimal and is rounded up to whole cm; a group of three digits stays an error", () => {
    const size = (lengthCm: string) => validateRow({ ...base, lengthCm, widthCm: "15", heightCm: "10.2" })
    for (const [typed, cm] of [["20,5", 21], ["20.5", 21], ["20", 20], ["20,0", 20], ["26.670000000000002", 27], ["300", 300]] as const) expect(size(typed), typed).toMatchObject({ ok: true, row: { dims: { lengthCm: cm, widthCm: 15, heightCm: 11 } } })
    for (const typed of ["300,5", "0", "", "1.000", "10,000", "1,2,3", "besar"]) expect(size(typed), typed).toEqual({ ok: false, errors: ["Ukuran harus panjang, lebar, tinggi 1–300 cm"] })
  })
  it("Catatan is the courier instruction: kept up to 120 characters, longer or with a link is reported, never dropped", () => {
    expect(validateRow({ ...base, note: " dekat  masjid " })).toMatchObject({ ok: true, row: { note: "dekat masjid" } })
    expect(validateRow(base)).toMatchObject({ ok: true, row: { note: null } })
    for (const note of ["a".repeat(121), "lihat https://contoh.test", "lantai >2"]) expect(validateRow({ ...base, note })).toEqual({ ok: false, errors: ["Catatan maksimal 120 huruf, tanpa tautan"] })
  })
  it("contents the INV would refuse are reported on the row, not left to fail the whole batch", () => {
    for (const content of ["HP", "Kabel <2m"]) expect(validateRow({ ...base, content })).toEqual({ ok: false, errors: ["Isi paket 3–60 huruf, tanpa tautan"] })
  })
  it("bad rows list every reason in Indonesian", () => {
    expect(validateRow({ ...base, name: "", phone: "021", weightGram: "", codIdr: "5000", lengthCm: "10" })).toEqual({
      ok: false,
      errors: ["Nama penerima kosong", "No HP tidak valid", "Berat kosong", "Ukuran harus panjang, lebar, tinggi 1–300 cm", "COD di luar batas (Rp 10.000–Rp 5.000.000)"],
    })
  })
})
