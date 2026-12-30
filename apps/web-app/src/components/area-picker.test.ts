import { describe, expect, it } from "vitest"
import { districtHits, type Area } from "./area-picker"

const area = (subdistrict: string, district: string, city: string, province: string, postalCode = "12345"): Area => ({ id: `${subdistrict}-${district}-${city}`, label: `${subdistrict}, ${district}, ${city}, ${province}`, postalCode, subdistrict, district, city, province })
const TEBET = [area("Bukit Duri", "Tebet", "Jakarta Selatan", "DKI Jakarta", "12840"), area("Tebet Barat", "Tebet", "Jakarta Selatan", "DKI Jakarta", "12810"), area("Tebet Timur", "Tebet", "Jakarta Selatan", "DKI Jakarta", "12820")]
const SIDOARJO = ["Bangsri", "Panjunan"].map((k) => area(k, "SUKODONO", "SIDOARJO", "JAWA TIMUR"))
const SRAGEN = ["Bendo", "Gebang"].map((k) => area(k, "SUKODONO", "SRAGEN", "JAWA TENGAH"))
const NAMESAKE = area("Sukodono", "Jatiroto", "Wonogiri", "Jawa Tengah")
const text = (items: Area[], q: string) => districtHits(items, q).map((h) => `${h.pin ? `${h.pin.subdistrict} < ` : ""}${h.district} ${h.city}`)

describe("districtHits: the kecamatan field lists kecamatan, never loose kelurahan", () => {
  it("a kecamatan is one row however many kelurahan answer, and never picks one of them", () => {
    expect(text(TEBET, "tebet")).toEqual(["Tebet Jakarta Selatan"])
    expect(text(TEBET.slice(0, 1), "tebet")).toEqual(["Tebet Jakarta Selatan"])
  })
  it("namesakes stay apart by kabupaten; a kelurahan of that name comes last and fills both fields", () => {
    expect(text([NAMESAKE, ...SIDOARJO, ...SRAGEN], "sukodono")).toEqual(["Sukodono Sidoarjo", "Sukodono Sragen", "Sukodono < Jatiroto Wonogiri"])
  })
  it("a kelurahan name or a kode pos means one kelurahan only when a single one matches", () => {
    expect(text(TEBET, "tebet barat")).toEqual(["Tebet Barat < Tebet Jakarta Selatan"])
    expect(text(TEBET, "12810")).toEqual(["Tebet Barat < Tebet Jakarta Selatan"])
    expect(text(SIDOARJO, "12345")).toEqual(["Sukodono Sidoarjo"])
  })
  it("reads the text of a file, commas and all", () => {
    expect(text(TEBET, "Bukit Duri, Tebet")).toEqual(["Bukit Duri < Tebet Jakarta Selatan"])
    expect(text(TEBET, "")).toEqual(["Tebet Jakarta Selatan"])
  })
})
