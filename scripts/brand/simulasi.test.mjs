// Runs the page script of `/simulasi-kasir` against a minimal DOM: the worker tests cannot evaluate a string, and the
// Playwright spec (`e2e/brand.spec.ts`) needs a local server. Amounts and services must match what the product does.
import vm from "node:vm"
import { describe, expect, it } from "vitest"
import { labelSvg, rollText } from "../../packages/thermal-print/src/index.ts"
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
    appendChild(c) { this.children.push(c); this.lastChild = c },
  })
  const els = { toko: node("Berkah Jaya Cell"), berat: node(berat), kota: node("0"), cod: node(cod), pack: node("0"), bayar: node("Tunai") }
  const document = { getElementById: (id) => (els[id] ??= node()), querySelector: () => null, querySelectorAll: () => [], createElement: () => node() }
  // `/cetak.js` draws `data` with the product's own renderer; here the same renderer gives the text.
  let data
  vm.runInNewContext(SIM_SCRIPT.replace(/<\/?script>/g, ""), { document, gxCetak: (d) => { data = d } })
  const buttons = () => els.rates.children.map((li) => li.children[0])
  return {
    names: () => buttons().map((b) => b.attrs["aria-label"].replace(/^Pilih (.*) Rp .*$/, "$1")),
    pick: (name) => buttons().find((b) => b.attrs["aria-label"].startsWith(`Pilih ${name}`)).onclick(),
    set(id, value) {
      els[id].value = value
      els[id].on[id === "berat" || id === "toko" ? "input" : "change"]()
    },
    chosen: () => buttons().filter((b) => b.attrs["aria-pressed"] === "true").length,
    awb: () => data.awb,
    struk: () => rollText(data).join("\n").replace(/ +/g, " "),
    label: () => labelSvg(data, "label_10x15_with_stub"),
  }
}
const REGULAR = ["J&T Express · EZ", "JNE · REG", "Lion Parcel · REGPACK", "SiCepat · REG"]
const CARGO = ["JNE Cargo", "SAP Cargo", "SiCepat Cargo", "iDexpress Cargo"]

describe("/simulasi-kasir script (SITE-08, DEC-377)", () => {
  it("COD: receipt and label name the same amount, goods plus shipping", () => {
    const p = page({ cod: "150000" })
    p.pick("J&T Express")
    expect(p.struk()).toContain("Harga Barang Rp 150.000")
    expect(p.struk()).toContain("Ditagih ke Penerima Rp 162.500")
    expect(p.struk()).toContain("Dibayar di Loket Rp 0")
    expect(p.label()).toContain("COD : Rp 162.500")
  })
  it("from 5 kg Non-COD only the four cargo services, charged for at least 10 kg; the paper is never empty", () => {
    expect(page({ berat: "4999" }).names().sort()).toEqual(REGULAR)
    const p = page({ berat: "5000" })
    expect(p.names().sort()).toEqual(CARGO)
    p.pick("JNE Cargo")
    expect(p.struk()).toContain("Ongkos Kirim Rp 44.000")
    expect(p.struk()).toContain("Tagih : 10 kg")
    p.set("berat", "12000")
    expect(p.struk()).toContain("Ongkos Kirim Rp 51.500")
    // COD has no cargo: the cheapest regular service takes over, marked in the list.
    p.set("cod", "150000")
    expect(p.names().sort()).toEqual(REGULAR)
    expect(p.struk()).toContain("Lion Parcel REGPACK")
    expect(p.chosen()).toBe(1)
  })
  it("opens with a finished example and prints the shop name on label and receipt", () => {
    const p = page()
    expect(p.struk()).toContain("BERKAH JAYA CELL")
    expect(p.struk()).toContain("No. Resi : JP9841205531")
    expect(p.chosen()).toBe(1)
    p.set("toko", "Warung <Sari>")
    expect(p.struk()).toContain("WARUNG <SARI>")
    expect(p.struk()).toContain("warungsari.geraimitra.com")
    expect(p.label()).toContain("WARUNG &lt;SARI&gt;")
  })
  it("each courier prints a resi in its own format", () => {
    const FORMAT = { "J&T Express": /^J[PXOD]\d{10}$/, SiCepat: /^00\d{10}$/, "JNE · REG": /^[A-Z]{3}\d{11}$/, "Lion Parcel": /^11LP\d{13}$/, "JNE Cargo": /^\d{15}$/, "SiCepat Cargo": /^00\d{10}$/, "SAP Cargo": /^[A-Z]{3}\d{11}$/, "iDexpress Cargo": /^ID[ES]\d{12}$/ }
    for (const [name, format] of Object.entries(FORMAT)) {
      const p = page({ berat: name.endsWith("Cargo") ? "12000" : "1000" })
      p.pick(name)
      expect(p.awb(), name).toMatch(format)
      expect(p.label(), name).toContain(p.awb().replace(/(.{4})(?=.)/g, "$1 "))
    }
  })
})
