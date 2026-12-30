import { describe, expect, it } from "vitest"
import { areaLines, type Area } from "./area-picker"

const area = (subdistrict: string, district: string, city: string, province: string): Area => ({ id: `${subdistrict}-${district}-${city}`, label: `${subdistrict}, ${district}, ${city}, ${province}`, postalCode: "12345", subdistrict, district, city, province })
const TEBET = ["Bukit Duri", "Tebet Barat"].map((k) => area(k, "Tebet", "Jakarta Selatan", "DKI Jakarta"))
const SIDOARJO = ["Bangsri", "Panjunan"].map((k) => area(k, "SUKODONO", "SIDOARJO", "JAWA TIMUR"))
const SRAGEN = ["Bendo", "Gebang"].map((k) => area(k, "SUKODONO", "SRAGEN", "JAWA TENGAH"))
const NAMESAKE = area("Sukodono", "Jatiroto", "Wonogiri", "Jawa Tengah")
const text = (items: Area[], q: string, opened: string[] = []) =>
  areaLines(items, q, new Set(opened)).map((l) => (l.kind === "kec" ? `[${l.g.district} ${l.g.city} ${l.g.items.length}]` : `${l.head ? `${l.head.district} ${l.head.city}: ` : ""}${l.a.subdistrict}`))

describe("areaLines: kelurahan stand under their kecamatan", () => {
  it("one kecamatan of that name is open at once", () => {
    expect(text(TEBET, "tebet")).toEqual(["Tebet Jakarta Selatan: Bukit Duri", "Tebet Barat"])
    expect(text([NAMESAKE, ...TEBET], "tebet")[0]).toBe("Tebet Jakarta Selatan: Bukit Duri")
  })
  it("namesakes are one closed line each, and open one by one; a kelurahan of that name comes last", () => {
    const all = [NAMESAKE, ...SIDOARJO, ...SRAGEN]
    expect(text(all, "sukodono")).toEqual(["[Sukodono Sidoarjo 2]", "[Sukodono Sragen 2]", "Jatiroto Wonogiri: Sukodono"])
    expect(text(all, "sukodono", ["sukodono|sragen|jawa tengah"])).toEqual(["[Sukodono Sidoarjo 2]", "Sukodono Sragen: Bendo", "Gebang", "Jatiroto Wonogiri: Sukodono"])
  })
  it("a city lists its kecamatan closed; a kelurahan name or a kode pos lists the areas themselves", () => {
    expect(text([...SIDOARJO, area("Kemasan", "Krian", "SIDOARJO", "JAWA TIMUR"), area("Krian", "Krian", "SIDOARJO", "JAWA TIMUR")], "sidoarjo")).toEqual(["[Sukodono Sidoarjo 2]", "[Krian Sidoarjo 2]"])
    expect(text([SIDOARJO[0]!, ...TEBET], "12345")).toEqual(["Sukodono Sidoarjo: Bangsri", "Tebet Jakarta Selatan: Bukit Duri", "Tebet Barat"])
  })
})
