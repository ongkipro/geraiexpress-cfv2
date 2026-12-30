// Runs the page script of `/simulasi-kasir` against a minimal DOM: the worker tests cannot evaluate a string, and the
// Playwright spec (`e2e/brand.spec.ts`) needs a local server. Amounts and services must match what the product does.
import vm from "node:vm"
import { describe, expect, it } from "vitest"
import { SIM_SCRIPT } from "../../apps/worker/src/brand/pages.ts"

function page({ berat = "1000", cod = "0" } = {}) {
  const node = (value = "") => ({
    value,
    textContent: "awal",
    children: [],
    attrs: {},
    on: {},
    set innerHTML(v) {
      this.html = v
      if (v === "") this.children = []
    },
    setAttribute(k, v) { this.attrs[k] = v },
    addEventListener(k, f) { this.on[k] = f },
    appendChild(c) { this.children.push(c) },
  })
  const els = { toko: node("Berkah Jaya Cell"), berat: node(berat), kota: node("0"), cod: node(cod), pack: node("0"), bayar: node("Tunai"), sim: node(), rates: node(), struk: node(), "lbl-meta": node(), "lbl-dest": node() }
  const document = { getElementById: (id) => (els[id] ??= node()), querySelector: () => null, querySelectorAll: () => [], createElement: () => node() }
  vm.runInNewContext(SIM_SCRIPT.replace(/<\/?script>/g, ""), { document })
  const buttons = () => els.rates.children.map((li) => li.children[0])
  return {
    names: () => buttons().map((b) => b.attrs["aria-label"].replace(/^Pilih (.*) Rp .*$/, "$1")),
    pick: (name) => buttons().find((b) => b.attrs["aria-label"].startsWith(`Pilih ${name}`)).onclick(),
    set(id, value) {
      els[id].value = value
      els[id].on[id === "berat" || id === "toko" ? "input" : "change"]()
    },
    struk: () => els.struk.textContent.replace(/\u00a0/g, " "),
    label: () => els["lbl-meta"].textContent,
    text: (id) => els[id].textContent,
    bars: () => els["lbl-path"].attrs.d,
    shown: () => els.lbl.hidden === false,
  }
}
const REGULAR = ["J&T Express · EZ", "JNE · REG", "Lion Parcel · REGPACK", "SiCepat · REG"]
const CARGO = ["JNE Cargo", "SAP Cargo", "SiCepat Cargo", "iDexpress Cargo"]

describe("/simulasi-kasir script (SITE-08)", () => {
  it("COD: receipt and label name the same amount, goods plus shipping", () => {
    const p = page({ cod: "150000" })
    p.pick("J&T Express")
    expect(p.struk()).toContain("Harga Barang  Rp 150.000")
    expect(p.struk()).toContain("Ongkir (ditagih ke penerima)  Rp 12.500")
    expect(p.struk()).toContain("Ditagih ke Penerima  Rp 162.500")
    expect(p.struk()).toContain("Belum termasuk biaya COD (contoh)")
    expect(p.struk()).toContain("Dibayar di Loket  Rp 0")
    expect(p.label()).toContain("COD Rp 162.500")
  })
  it("from 5 kg Non-COD only the four cargo services, charged for at least 10 kg", () => {
    expect(page({ berat: "4999" }).names().sort()).toEqual(REGULAR)
    const p = page({ berat: "5000" })
    expect(p.names().sort()).toEqual(CARGO)
    p.pick("JNE Cargo")
    expect(p.struk()).toContain("Ongkir            Rp 44.000")
    p.set("berat", "12000")
    // 4.400 × 10 kg + 85% × 4.400 × 2 kg = 51.480, rounded to 500.
    expect(p.struk()).toContain("Ongkir            Rp 51.500")
    expect(p.names().sort()).toEqual(CARGO)
  })
  it("a heavy COD parcel keeps the regular rows at the per-kg price; the cargo receipt is cleared", () => {
    const p = page({ berat: "12000" })
    p.pick("SAP Cargo")
    p.set("cod", "150000")
    expect(p.names().sort()).toEqual(REGULAR)
    expect(p.struk()).toBe("awal")
    expect(p.label()).toBe("awal")
    p.pick("J&T Express")
    expect(p.struk()).toContain("Ongkir (ditagih ke penerima)  Rp 150.000")
    expect(p.label()).toContain("COD Rp 300.000")
  })
  it("opens with a finished example: the shop, the resi of the courier and its barcode on receipt and label (TASK-863)", () => {
    const p = page()
    expect(p.shown()).toBe(true)
    expect(p.struk()).toContain("BERKAH JAYA CELL")
    expect(p.struk()).toContain("No. Resi  : JP1234567890")
    expect(p.text("lbl-awb").replace(/ /g, "")).toBe("JP1234567890")
    p.set("toko", "Warung Sari")
    expect(p.struk()).toContain("WARUNG SARI")
    expect(p.text("lbl-toko")).toBe("Warung Sari")
  })
  it("each courier prints a resi in its own format, with a different barcode", () => {
    const FORMAT = { "J&T Express": /^J[PXOD]\d{10}$/, SiCepat: /^00\d{10}$/, "JNE · REG": /^\d{15,16}$/, "Lion Parcel": /^11LP\d{13}$/, "JNE Cargo": /^\d{15}$/, "SiCepat Cargo": /^00\d{10}$/, "SAP Cargo": /^[A-Z]{3}\d{11}$/, "iDexpress Cargo": /^ID[ES]\d{12}$/ }
    const seen = new Set()
    for (const [name, format] of Object.entries(FORMAT)) {
      const p = page({ berat: name.endsWith("Cargo") ? "12000" : "1000" })
      p.pick(name)
      expect(p.text("lbl-awb").replace(/ /g, ""), name).toMatch(format)
      seen.add(p.bars())
    }
    expect(seen.size).toBe(8)
  })
})
