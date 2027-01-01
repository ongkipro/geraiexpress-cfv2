import { describe, expect, it } from "vitest"
import { DEFAULT_SITUS, SITUS_COLORS, situsTheme, type SitusColor, activeNotice, cutoffToday, mapsLink, openState, parseSitus, readSitus, situsAbout, situsSeo, situsFaq, situsServices, situsTagline, socialHandle } from "../src/situs"

const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i]!, 0)
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05) }
const week = (open: string, close: string) => Array.from({ length: 7 }, (_, i) => (i === 6 ? null : { open, close }))
const at = (iso: string) => Date.parse(iso)

describe("Situs Gerai content (TASK-876)", () => {
  it("every colour carries white text and reads on its own tint", () => {
    for (const c of Object.values(SITUS_COLORS)) {
      expect(ratio(c.ac, "#FFFFFF")).toBeGreaterThanOrEqual(4.5)
      expect(ratio(c.ac, c.tint)).toBeGreaterThanOrEqual(4.5)
      expect(ratio(c.dark, "#FFFFFF")).toBeGreaterThan(ratio(c.ac, "#FFFFFF"))
    }
  })
  it("one choice colours every surface, and text and field edges stay readable on all of them (DEC-395)", () => {
    for (const key of Object.keys(SITUS_COLORS) as SitusColor[]) {
      const t = situsTheme(key)
      for (const under of [t.tint, t.tile, t.tileHover]) expect(ratio(t.ac, under), `${key} accent on ${under}`).toBeGreaterThanOrEqual(4.5)
      for (const under of [t.tint, t.tile, t.tileHover, t.field, t.fieldHover]) for (const text of ["#475569", "#0F172A"]) expect(ratio(text, under), `${key} ${text} on ${under}`).toBeGreaterThanOrEqual(4.5)
      for (const under of [t.field, t.fieldHover]) expect(ratio("#5B6A80", under), `${key} placeholder on ${under}`).toBeGreaterThanOrEqual(4.5)
      for (const under of ["#FFFFFF", t.tint, t.tile, t.field]) expect(ratio(t.fieldEdge, under), `${key} edge on ${under}`).toBeGreaterThanOrEqual(3)
    }
  })
  it("an empty form is the default, and a stored form reads back the same", () => {
    expect(parseSitus({})).toEqual({ ok: true, value: DEFAULT_SITUS })
    const r = parseSitus({ color: "hijau", tagline: " Dekat  pasar ", hours: week("08:00", "20:00"), services: ["qris", "packing"], instagram: "https://www.instagram.com/gerai.contoh/", faq: [{ q: "Bisa packing?", a: "Bisa." }], booking: false })
    expect(r.ok && r.value).toMatchObject({ tagline: "Dekat pasar", services: ["packing", "qris"], instagram: "gerai.contoh", booking: false })
    if (r.ok) expect(readSitus(JSON.stringify(r.value))).toEqual(r.value)
    expect(readSitus("{broken")).toEqual(DEFAULT_SITUS)
  })
  it("untouched services and questions follow the gerai's data; emptied ones stay empty", () => {
    const none = { packing: false, cod: false, kargo: false, qris: false }
    expect(situsServices(DEFAULT_SITUS, none)).toEqual([])
    expect(situsServices(DEFAULT_SITUS, { ...none, cod: true, qris: true })).toEqual(["cod", "qris"])
    expect(situsFaq(DEFAULT_SITUS, none).map((x) => x.q)).not.toContain("Bisa COD?")
    const all = situsFaq(DEFAULT_SITUS, { packing: true, cod: true, kargo: true, qris: true })
    expect(all).toHaveLength(4)
    // Saved as the owner's own list, every automatic answer passes the same checks.
    expect(parseSitus({ faq: all })).toMatchObject({ ok: true, value: { faq: all } })
    const off = readSitus(JSON.stringify({ services: [], faq: [] }))
    expect([situsServices(off, { ...none, cod: true }), situsFaq(off, none)]).toEqual([[], []])
  })
  it("refuses what must not reach a public page, naming the field", () => {
    const r = parseSitus({ color: "toString", tagline: "<b>x</b>", notice: { text: "Promo https://x.id", until: "2026-02-30" }, hours: [...week("20:00", "08:00")], services: ["emas"], photos: ["../logo"], faq: [{ q: "", a: "" }], mapsLink: "javascript:alert(1)", tiktok: "a b", cutoff: "25:00", closedDates: ["besok"] })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["closedDates", "color", "cutoff", "faq.0.a", "faq.0.q", "hours.0", "hours.1", "hours.2", "hours.3", "hours.4", "hours.5", "mapsLink", "notice.text", "notice.until", "photos", "services", "tagline", "tiktok"])
  })
  it("the front page speaks of the counter: nothing automatic mentions the online form, and the profile states only what is known", () => {
    const f = { packing: true, cod: true, kargo: true, qris: true }
    const about = (o: object) => situsAbout(DEFAULT_SITUS, { name: "Gerai Contoh", place: "Coblong", couriers: ["JNE", "SiCepat", "SAP"], kargo: true, ...o })
    expect(about({})).toContain("3 ekspedisi di satu loket: JNE, SiCepat dan SAP.")
    expect(about({ place: null, couriers: ["JNE"], kargo: false })).toBe("Gerai Contoh melayani kirim paket. Kasir membantu menimbang, menghitung ongkir, dan mencetak resi.")
    expect([situsTagline(DEFAULT_SITUS), about({}), JSON.stringify(situsFaq(DEFAULT_SITUS, f))].join(" ")).not.toMatch(/dari rumah|kode QR/i)
    expect(situsAbout({ about: "Kami buka sejak 2019." }, { name: "x", place: null, couriers: [], kargo: false })).toBe("Kami buka sejak 2019.")
    expect(parseSitus({ about: "lihat https://a.id" })).toMatchObject({ ok: false, errors: { about: expect.any(String) } })
  })
  it("search title and description follow the gerai's own address and couriers, and are never cut off", () => {
    const g = { name: "Gerai Contoh", area: "KETAJEN, GEDANGAN, SIDOARJO, JAWA TIMUR", street: "Jl. Contoh No. 1", couriers: ["JNE", "J&T Express", "SiCepat", "SAP"], cod: true, kargo: true }
    expect(situsSeo("beranda", g)).toEqual({ title: "Gerai Contoh - Jasa Kirim Paket di Gedangan, Sidoarjo", description: "Gerai Contoh melayani kirim paket di Gedangan, Sidoarjo lewat JNE, J&T Express, SiCepat dan 1 ekspedisi lain. Bisa COD dan Kargo. Alamat: Jl. Contoh No. 1." })
    expect(situsSeo("ongkir", g).title).toBe("Cek Ongkir Pengiriman dari Gedangan, Sidoarjo - Gerai Contoh")
    expect(situsSeo("ongkir", { ...g, name: "Gerai Kirim Paket Sejahtera Bersama" }).title).toBe("Cek Ongkir Pengiriman dari Gedangan, Sidoarjo")
    expect(situsSeo("beranda", { ...g, area: null, street: null, couriers: [], cod: false, kargo: false })).toEqual({ title: "Gerai Contoh - Jasa Kirim Paket", description: "Gerai Contoh melayani kirim paket." })
    expect(situsSeo("ongkir", g).description).toBe("Cek ongkir pengiriman dari Gedangan, Sidoarjo di Gerai Contoh: JNE, J&T Express, SiCepat dan 1 ekspedisi lain. Isi kecamatan tujuan dan berat paket.")
    for (const page of ["beranda", "ongkir"] as const) {
      const long = situsSeo(page, { ...g, name: "Gerai Kirim Paket Sejahtera Bersama Keluarga", area: "X, KECAMATAN PANJANG SEKALI, KABUPATEN PANJANG SEKALI", street: "Jalan ".repeat(20) })
      expect(long.title.length).toBeLessThanOrEqual(70)
      expect(long.description.length).toBeLessThanOrEqual(155)
    }
  })
  it("the same-day promise is made only while today's hours can keep it", () => {
    const s = { cutoff: "16:00", hours: [...week("08:00", "20:00").slice(0, 5), { open: "08:00", close: "15:00" }, null], closedDates: ["2027-01-01"], zone: "WIB" as const }
    const on = (d: string) => cutoffToday(s, at(`${d}T10:00:00+07:00`))
    // Thursday; Friday off; Saturday closes at 15.00; Sunday closed.
    expect([on("2026-12-31"), on("2027-01-01"), on("2027-01-02"), on("2027-01-03")]).toEqual(["16:00", null, null, null])
    expect(cutoffToday({ ...s, hours: null }, 0)).toBe("16:00")
    expect(cutoffToday({ ...s, hours: null }, at("2027-01-01T10:00:00+07:00"))).toBeNull()
    expect(cutoffToday({ ...s, hours: week("17:00", "22:00") }, at("2026-12-31T10:00:00+07:00"))).toBeNull()
  })
  it("links: only Google Maps, only the account name", () => {
    expect(mapsLink("https://maps.app.goo.gl/abc")).toBe("https://maps.app.goo.gl/abc")
    for (const x of ["http://maps.app.goo.gl/a", "https://google.com.evil.id/maps", "https://www.google.com/url?q=x", "https://a@maps.google.com/", "x"]) expect(mapsLink(x), x).toBeNull()
    expect(socialHandle("@gerai_contoh", "tiktok.com")).toBe("gerai_contoh")
    expect(socialHandle("https://evil.id/gerai", "tiktok.com")).toBeNull()
  })
  it("open now in the gerai's zone; days off and closed days are skipped", () => {
    const s = { hours: week("08:00", "20:00"), closedDates: ["2027-01-01"], zone: "WIB" as const }
    expect(openState(s, at("2026-12-31T19:59:00+07:00"))).toEqual({ open: true, until: "20:00" })
    // 1 January 2027 is a Friday off, so Thursday night points at Saturday.
    expect(openState(s, at("2026-12-31T20:00:00+07:00"))).toEqual({ open: false, next: { inDays: 2, day: 5, at: "08:00" } })
    expect(openState(s, at("2027-01-02T07:59:00+07:00"))).toEqual({ open: false, next: { inDays: 0, day: 5, at: "08:00" } })
    expect(openState({ ...s, zone: "WIT" }, at("2027-01-02T06:00:00+07:00"))).toEqual({ open: true, until: "20:00" })
    expect(openState({ ...s, hours: Array(7).fill(null) }, 0)).toEqual({ open: false, next: null })
    expect(openState({ ...s, hours: null }, 0)).toBeNull()
  })
  it("a notice ends with its last day", () => {
    const s = { notice: { text: "Libur", until: "2027-01-01" }, zone: "WIB" as const }
    expect(activeNotice(s, at("2027-01-01T23:59:00+07:00"))).toBe("Libur")
    expect(activeNotice(s, at("2027-01-02T00:00:00+07:00"))).toBeNull()
  })
})
