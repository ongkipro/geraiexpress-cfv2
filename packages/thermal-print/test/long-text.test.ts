import { describe, expect, it } from "vitest"
import { labelPage, suratJalanPdf, textWidthMm, type PdfPage } from "../src"
import { codDropship, nonCodStandard } from "./fixture"

type Text = Extract<PdfPage["ops"][number], { kind: "text" }>
const texts = (p: PdfPage) => p.ops.filter((o): o is Text => o.kind === "text")
const NAME = "Muhammad Abdurrahman Wahid Santoso Kusumawardhana Putra Contoh" // 62 letters, the longest the forms take is 60
const long = { recipient: { ...nonCodStandard.recipient, name: NAME.slice(0, 60) }, content: "Peralatan dapur, gelas kaca, piring keramik", quantity: 3, dims: "30×20×15 cm" }

describe("long names and contents on 100 mm labels (TASK-903)", () => {
  const formats = ["label_10x15", "label_10x15_with_stub", "label_10x10"] as const
  it("keeps the quantity, and the whole contents on the roomy label", () => {
    const seen = (f: (typeof formats)[number], content = long.content) => texts(labelPage({ ...nonCodStandard, ...long, content, quantity: 12 }, f)).map((t) => t.text).join(" ")
    expect(seen("label_10x15")).toContain("piring keramik (12 pcs)")
    for (const f of formats) expect(seen(f, `${long.content}, sendok garpu, taplak meja, dan lain-lain sebagainya untuk pesta`), f).toContain("… (12 pcs)")
  })
  it("keeps an old 60-letter name on one line, and nothing runs over the edge or into the next line", () => {
    for (const base of [nonCodStandard, codDropship])
      for (const f of formats) {
        const page = labelPage({ ...base, ...long }, f)
        for (const t of texts(page).filter((x) => (x.align ?? "left") === "left")) expect(t.x + textWidthMm(t.text, t.size, t.font), `${f} ${t.text}`).toBeLessThanOrEqual(97.5)
        const column = texts(page).filter((t) => t.x > 40 && t.x < 43 && t.y < 82).sort((a, b) => a.y - b.y)
        for (const [i, t] of column.entries()) if (i) expect(t.y - column[i - 1]!.y, `${f} ${t.text}`).toBeGreaterThan(2.5)
      }
    expect(texts(labelPage({ ...nonCodStandard, ...long }, "label_10x15")).filter((t) => /^Muhammad Abdurrahman Wahid Santoso .*…$/.test(t.text))).toHaveLength(1)
  })
  it("the cut line is the same on both sides and ends at the margins", () => {
    const page = labelPage(nonCodStandard, "label_10x15_with_stub")
    const word = texts(page).find((t) => t.text === "POTONG DI SINI")!
    const dashes = page.ops.filter((o) => o.kind === "rect" && Math.abs(o.y - (word.y - 1)) < 0.01 && Math.abs(o.w - 1.5) < 0.01) as Array<{ x: number; w: number }>
    const left = dashes.filter((r) => r.x < 50).map((r) => r.x.toFixed(2)).sort()
    const right = dashes.filter((r) => r.x > 50).map((r) => (100 - r.x - r.w).toFixed(2)).sort()
    expect(left.length).toBeGreaterThan(5)
    expect(right).toEqual(left)
  })
})

it("Surat Jalan: a long courier name stays left of the signature box", () => {
  const pdf = new TextDecoder("latin1").decode(
    suratJalanPdf({ outlet: { name: "Gerai Contoh", address: null, phone: null }, courierName: "J&T", batchId: "4f9a2c1e", handedOverAt: "16 Nov 2026 15.40 WIB", printedAt: "", driver: { name: NAME.slice(0, 60), phone: null, vehicleNo: null }, signed: "screen", mode: "handed_over", items: [] }),
  )
  const from = pdf.indexOf("(Nama: ")
  const lines = [...pdf.slice(from).matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]!)
  const name = lines.slice(0, lines.findIndex((l) => l.startsWith("HP:")))
  expect(name.join(" ")).toBe(`Nama: ${NAME.slice(0, 60)}`)
  for (const l of name) expect(textWidthMm(l, 9)).toBeLessThanOrEqual(51)
})
