import { inflateSync } from "node:zlib"
import { encode } from "uqr"
import { describe, expect, it } from "vitest"
import { code128Values, COLS, drawBarcode, escposBytes, labelPage, labelsPdf, labelSvg, MM, packedPdf, PdfPage, posterPage, proofPage, QUIET_ZONE_MM, receiptLines, renderPdf, rollLines, rollText, splitArea, splitUrl, textWidthMm } from "../src"
import { codDropship, nonCodStandard } from "./fixture"
import { wrapWords } from "../src/roll58"

const texts0 = (page: { ops: Array<{ kind: string; text?: string }> }) => page.ops.filter((o) => o.kind === "text").map((o) => o.text ?? "")
const mediaBoxes = (pdf: Uint8Array) => [...new TextDecoder("latin1").decode(pdf).matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])])

describe("100 mm PDFs (DEC-224)", () => {
  it("exact page sizes per format, bulk merges pages", () => {
    const mm = (v: number) => Math.round(v * MM * 1000) / 1000
    expect(mediaBoxes(labelsPdf([codDropship], "label_10x15_with_stub"))).toEqual([[mm(100), mm(150)]])
    expect(mediaBoxes(labelsPdf([codDropship], "label_10x10"))).toEqual([[mm(100), mm(100)]])
    expect(mediaBoxes(labelsPdf([codDropship, nonCodStandard, codDropship], "label_10x15"))).toEqual([[mm(100), mm(150)], [mm(100), mm(150)], [mm(100), mm(150)]])
    const head = new TextDecoder("latin1").decode(labelsPdf([codDropship], "label_10x10").slice(0, 8))
    expect(head).toBe("%PDF-1.4")
    const svg = labelSvg(codDropship, "label_10x15_with_stub")
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 100 150"/)
    expect(svg).toContain("J&amp;T Express EZ")
    expect(svg).toContain("BDO-CBL02")
    expect(svg).toContain("JX88 2910 4412")
    expect(svg.endsWith("</svg>")).toBe(true)
  })

  it("every text line of the stub stays inside the page, even with the largest service fee and a promo (Sol delta B-5)", () => {
    const big = { ...nonCodStandard, stub: { ...nonCodStandard.stub, shippingIdr: 12000, packingIdr: 5000, serviceFeeIdr: 200000, promoIdr: 2000, totalIdr: 215000 } }
    for (const d of [big, { ...codDropship, stub: { ...codDropship.stub, packingIdr: 5000, serviceFeeIdr: 200000, promoIdr: 2000 } }]) {
      const page = labelPage(d, "label_10x15_with_stub")
      const texts = page.ops.filter((o): o is Extract<(typeof page.ops)[number], { kind: "text" }> => o.kind === "text" && (o.align ?? "left") === "left")
      for (const t of texts) expect(t.x + textWidthMm(t.text, t.size, t.font), t.text).toBeLessThanOrEqual(100)
      expect(texts.some((t) => t.text.includes("Layanan Loket"))).toBe(true)
    }
    expect(texts0(labelPage(big, "label_10x15_with_stub")).some((t) => t.includes(`TOTAL`))).toBe(true)
  })

  it("an old `deposit` receipt still prints its method on the stub and the 58 mm receipt", () => {
    const old = { ...nonCodStandard, stub: { ...nonCodStandard.stub, payment: { status: "paid" as const, method: "deposit" as const, cashIdr: null, changeIdr: null } } }
    expect(texts0(labelPage(old, "label_10x15_with_stub"))).toContain("LUNAS · DEPOSIT")
    expect(rollText(old, receiptLines(old)).join("\n")).toContain("LUNAS - DEPOSIT")
  })

  it("DEC-234: the stub's `Lacak:` line never runs under the stub QR, even for a 30-char slug on geraimitra.com", () => {
    for (const slug of ["berkahjaya", "toko-sembako-berkah-jaya-makmur", "tokosembakoberkahjayamakmurabcd"]) {
      for (const base of [codDropship, nonCodStandard]) {
        const page = labelPage({ ...base, trackingUrl: `${slug}.geraimitra.com/lacak/8k4m2p7` }, "label_10x15_with_stub")
        const lacak = page.ops.filter((o): o is Extract<(typeof page.ops)[number], { kind: "text" }> => o.kind === "text" && o.size === 6.6 && o.font !== "B")
        expect(lacak.length, slug).toBeGreaterThan(0)
        // The QR fills x 3 to 18 mm at the bottom of the stub; the address stands right of it, left of the amounts.
        for (const t of lacak) {
          expect(t.x, t.text).toBeGreaterThanOrEqual(20)
          expect(t.x + textWidthMm(t.text, t.size, t.font), `${slug}: ${t.text}`).toBeLessThanOrEqual(50)
          expect(t.y, t.text).toBeLessThanOrEqual(147)
        }
        expect(lacak.map((t) => t.text).join("")).toBe(`${slug}.geraimitra.com/lacak/8k4m2p7`)
      }
    }
  })

  it("barcode keeps ≥ 3 mm quiet zones and nothing is drawn inside them on the barcode band", () => {
    for (const awb of [codDropship.awb, "SPXID0123456789012", "J1"]) {
      const page = labelPage({ ...codDropship, awb }, "label_10x15_with_stub")
      const bars = page.ops.filter((o): o is { kind: "rect"; x: number; y: number; w: number; h: number } => o.kind === "rect" && o.h >= 11.9 && o.h < 14.5 && o.w < 3)
      expect(bars.length).toBeGreaterThan(10)
      const left = Math.min(...bars.map((b) => b.x))
      const right = Math.max(...bars.map((b) => b.x + b.w))
      // Measured on the drawn page, not on the helper's return value.
      expect(left, awb).toBeGreaterThanOrEqual(QUIET_ZONE_MM)
      // Code 128 asks for 10 modules; the last bar of the stop pattern is two modules wide.
      const last = bars.reduce((a, b) => (b.x > a.x ? b : a))
      expect(100 - right, awb).toBeGreaterThanOrEqual(Math.max(QUIET_ZONE_MM, 5 * last.w - 0.01))
      const top = Math.min(...bars.map((b) => b.y))
      const intruders = page.ops.filter((o) => o.kind === "rect" && o.h < 11.9 && (o as { x: number }).x + o.w > left - QUIET_ZONE_MM && (o as { y: number }).y >= top && (o as { y: number }).y <= top + 12)
      expect(intruders).toEqual([])
    }
    const p = new PdfPage(100, 100)
    const b = drawBarcode(p, codDropship.awb, 0, 10, 100)
    expect(b.left).toBeGreaterThanOrEqual(QUIET_ZONE_MM)
  })

  it("destination banner text always fits inside the banner (long subdistrict fallback shrinks, never clips)", () => {
    for (const fallback of ["COBLONG 40132", "TANJUNG PRIOK 14310", "BDO-CBL02"]) {
      const page = labelPage({ ...nonCodStandard, sortingCode: null, destinationFallback: fallback, recipient: { ...nonCodStandard.recipient, area: "" } }, "label_10x10")
      const banner = page.ops.find((o) => o.kind === "rect" && o.w === 94 && o.h >= 6.5) as { x: number; w: number }
      const t = page.ops.find((o) => o.kind === "text" && o.text.includes(fallback)) as { text: string; size: number; x: number }
      expect(banner).toBeTruthy()
      expect(t).toBeTruthy()
      expect(textWidthMm(t.text, t.size, "B")).toBeLessThanOrEqual(banner.w - 3)
      expect(t.size).toBeGreaterThanOrEqual(6.5)
    }
  })

  it("renders monochrome vector courier logo and gerai headline brand cleanly in SVG and PDF", () => {
    const svg = labelSvg({ ...nonCodStandard, courierCode: "JNE" }, "label_10x15_with_stub")
    expect(svg).toContain("<path d=")
    expect(svg).toContain("Berkah Jaya")
    expect(svg).toContain("NON-COD")
    const pdf = new TextDecoder("latin1").decode(labelsPdf([{ ...nonCodStandard, courierCode: "JNE" }], "label_10x15_with_stub"))
    expect(pdf).toContain("Berkah Jaya")
    expect(pdf).toContain(" cm\n")
  })

  it("Code 128: start B, weighted mod-103 checksum, stop; digit runs use subset C", () => {
    const v = code128Values("PJJ123C")
    expect(v[0]).toBe(104)
    const data = v.slice(0, -2)
    expect(v.at(-2)).toBe(data.reduce((s, x, i) => s + x * (i === 0 ? 1 : i), 0) % 103)
    expect(v.at(-1)).toBe(106)
    expect(code128Values("JX8829104412")).toContain(99) // switches to C for the digit run
  })

  it("Dropship prints the reseller, never the outlet; masked phone; neutral INV", () => {
    const text = new TextDecoder("latin1").decode(labelsPdf([codDropship], "label_10x15_with_stub"))
    expect(text).toContain("TOKO HIJAB NISA")
    expect(text).not.toContain("Berkah Jaya")
    expect(text).not.toContain("BERKAH JAYA")
    expect(text).toContain("0857****8821")
    expect(text).toContain("INV 8K4M2P7")
    expect(text).toContain("COD Rp 167.560")
  })

  it("expedition metadata: huge COD auto-fits inside headline, KARGO/DG badges and courier note stay within 97 mm", () => {
    const heavy = {
      ...codDropship,
      serviceName: "JTR",
      isCargo: true,
      isDangerousGoods: true,
      quantity: 3,
      deliveryInstruction: "Titip pos satpam dekat gerbang utama",
      cod: { collectIdr: 4950000 },
    }
    for (const fmt of ["label_10x15_with_stub", "label_10x10", "label_10x15"] as const) {
      const page = labelPage(heavy, fmt)
      const allTexts = page.ops.filter((o): o is Extract<(typeof page.ops)[number], { kind: "text" }> => o.kind === "text")
      expect(allTexts.some((t) => t.text.includes("KARGO")), fmt).toBe(true)
      expect(allTexts.some((t) => t.text.endsWith(" · DG")), fmt).toBe(true)
      expect(allTexts.some((t) => t.text.includes("Titip pos satpam")), fmt).toBe(true)
      const codText = allTexts.find((t) => t.text.startsWith("COD Rp"))!
      expect(codText).toBeTruthy()
      expect(textWidthMm(codText.text, codText.size, "B")).toBeLessThanOrEqual(45.5)
      // Every left/right/center text stays inside [3, 97] mm safe printable margins.
      for (const t of allTexts) {
        const w = textWidthMm(t.text, t.size, t.font)
        const right = t.align === "right" ? t.x : t.align === "center" ? t.x + w / 2 : t.x + w
        expect(right, `${fmt}: ${t.text}`).toBeLessThanOrEqual(97.5)
      }
    }
  })
})

it("an area is read once for the whole label: kelurahan to the street, the rest to the bar", () => {
  expect(splitArea("KETAJEN, GEDANGAN, SIDOARJO, JAWA TIMUR 61254")).toEqual({ kelurahan: "Kel. Ketajen", bar: ["KEC. GEDANGAN", "SIDOARJO", "JAWA TIMUR 61254"] })
  expect(splitArea("Kel. Dago, Kec. Coblong, Kota Bandung 40135")).toEqual({ kelurahan: "Kel. Dago", bar: ["KEC. COBLONG", "KOTA BANDUNG 40135"] })
  expect(splitArea("Kelapa Dua, Kecapi, Jepara, Jawa Tengah 59421")).toEqual({ kelurahan: "Kel. Kelapa Dua", bar: ["KEC. KECAPI", "JEPARA", "JAWA TENGAH 59421"] })
  expect(splitArea("Tebet Barat 12810")).toEqual({ kelurahan: null, bar: ["TEBET BARAT 12810"] })
  expect(splitArea("")).toEqual({ kelurahan: null, bar: [] })
})

describe("size of the file", () => {
  it("the packed file draws the same and is a fraction of the size", async () => {
    const pages = Array.from({ length: 50 }, () => labelPage(nonCodStandard, "label_10x15_with_stub"))
    const plain = renderPdf(pages)
    const packed = await packedPdf(pages)
    expect(packed.length).toBeLessThan(plain.length / 3)
    const streams = (pdf: Uint8Array, open: (b: Buffer) => Buffer) => {
      const raw = Buffer.from(pdf)
      return [...raw.toString("latin1").matchAll(/\/Length (\d+) >>\nstream\n/g)].map((m) => open(raw.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))).toString("latin1"))
    }
    expect(streams(packed, inflateSync)).toEqual(streams(plain, (b) => b))
  })
  it("50 labels carry each courier mark and the gerai logo once", () => {
    const logoJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 8, 0, 8, 1, 1, 0x11, 0, 0xff, 0xd9])
    const many = Array.from({ length: 50 }, () => ({ ...nonCodStandard, courierCode: "JNE", outlet: { ...nonCodStandard.outlet!, logoJpeg } }))
    const pdf = new TextDecoder("latin1").decode(labelsPdf(many, "label_10x15_with_stub"))
    expect(pdf.match(/\/Subtype \/Form/g)).toHaveLength(1)
    expect(pdf.match(/\/Subtype \/Image/g)).toHaveLength(1)
    expect(pdf.length).toBeLessThan(700_000)
  })
})

describe("58 mm roll — exactly 32 columns", () => {
  it("every text line is 32 columns (snapshot of the visual 04 specimens)", () => {
    for (const d of [codDropship, nonCodStandard]) {
      const lines = rollText(d)
      for (const l of lines) expect(l.length, JSON.stringify(l)).toBe(COLS)
    }
    expect(rollText(nonCodStandard)).toMatchSnapshot("non-cod-standard")
    expect(rollText(codDropship)).toMatchSnapshot("cod-dropship")
  })

  it("long gerai, sender and content texts wrap at words: no word is lost or cut, every line 32 columns", () => {
    const d = {
      ...nonCodStandard,
      outlet: { ...nonCodStandard.outlet!, name: "Gerai Berkah Jaya Ekspedisi Cabang Cimahi" },
      sender: { ...nonCodStandard.sender, name: "Toko Hijab dan Gamis Nisa Bandung Raya" },
      content: "Kemeja katun lengan panjang motif batik ukuran XL warna navy dan celana jeans biru",
      quantity: 3,
    }
    const t = rollText(d)
    for (const l of t) expect(l.length, JSON.stringify(l)).toBe(COLS)
    const flat = t.map((l) => l.trim()).join(" ").replace(/\s+/g, " ")
    for (const w of ["CIMAHI", "Bandung Raya", "batik", "navy", "biru", "(3 pcs)"]) expect(flat).toContain(w)
    expect(flat).toContain("Kota Bandung")
  })

  it("payment lines: LUNAS · TUNAI with change; inverted BELUM DIBAYAR; COD sender payable", () => {
    const t = rollText(nonCodStandard)
    expect(t).toContain("LUNAS - TUNAI          Rp 27.000")
    expect(t).toContain("Uang Diterima          Rp 50.000")
    expect(t).toContain("Kembali                Rp 23.000")
    expect(t).toContain("Tujuan   : Rina (COBLONG 40132)".padEnd(32))
    const unpaid = rollLines({ ...nonCodStandard, stub: { ...nonCodStandard.stub, payment: { status: "unpaid" } } })
    expect(unpaid.some((l) => "text" in l && l.invert && l.text.includes("BELUM DIBAYAR Rp 27.000"))).toBe(true)
    expect(rollText(codDropship).join("\n")).toContain("Hak COD Pengirim")
    const byFee = (feeMode: "buyer_bears_fee" | "sender_bears_fee") => rollText({ ...codDropship, stub: { ...codDropship.stub, feeMode } }).join("\n")
    expect(byFee("buyer_bears_fee")).toContain("COD - Biaya dibayar penerima".padEnd(COLS))
    expect(byFee("sender_bears_fee")).toContain("COD - Biaya dari pengirim".padEnd(COLS))
    // Dropship: the receipt header is the reseller, never the outlet.
    expect(rollText(codDropship).slice(0, 40).join("\n")).not.toContain("BERKAH")
  })

  it("long hosts split before column 32 at a dot or dash; path on its own line", () => {
    const lines = splitUrl("toko-sembako-berkah-jaya-makmur.geraimitra.com/lacak/8k4m2p7")
    for (const l of lines) expect(l.length).toBe(COLS)
    expect(lines.at(-1)!.trim()).toBe("/lacak/8k4m2p7")
  })

  // DEC-234: `<slug>.geraimitra.com` is 6 columns longer than the old `<slug>.gerai.cc`.
  it.each([
    ["berkahjaya", 1], // berkahjaya.geraimitra.com = 25 columns: one line
    ["warungsembakoberkahjaya", 2], // 23 + 15 = 38 columns: wraps once
    ["tokosembakoberkahjayamakmurabc", 2], // 30-char slug without dashes: 45 columns, wraps at the dot
    ["toko-sembako-berkah-jaya-makmur", 2], // 31 chars with dashes: 46 columns
  ])("58 mm: %s.geraimitra.com wraps to %i host line(s) at a dot or dash, never past column 32", (slug, hostLines) => {
    const host = `${slug}.geraimitra.com`
    const lines = splitUrl(`${host}/lacak/8k4m2p7`).map((l) => l.trim())
    const hostPart = lines.slice(0, -1)
    expect(hostPart).toHaveLength(hostLines)
    expect(hostPart.join("")).toBe(host) // nothing dropped or duplicated
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(COLS)
    // Every break except the last host line ends right after a `.` or `-` (never mid-label).
    for (const l of hostPart.slice(0, -1)) expect(l).toMatch(/[.-]$/)
    expect(lines.at(-1)).toBe("/lacak/8k4m2p7")
  })

  it("58 mm: the tracking line on a printed roll uses the new zone and fits 32 columns", () => {
    const lines = rollText({ ...codDropship, trackingUrl: "warungsembakoberkahjaya.geraimitra.com/lacak/8k4m2p7" })
    expect(lines.some((l) => l.includes("geraimitra.com"))).toBe(true)
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(COLS)
  })

  it("ESC/POS: init, native Code 128 with the AWB, QR store/print, partial cut", () => {
    const b = escposBytes(rollLines(codDropship))
    expect([...b.slice(0, 2)]).toEqual([0x1b, 0x40])
    const s = new TextDecoder("latin1").decode(b)
    expect(s).toContain("\x1dk\x49\x0b{BJX{C\x58\x1d\x0a\x2c\x0c") // JX + 88 29 10 44 12
    expect(s).toContain("\x1d(k")
    expect([...b.slice(-4)]).toEqual([0x1d, 0x56, 66, 0])
  })
})

describe("ESC/POS barcode width", () => {
  /** Reads the `GS k 73` data back as a printer does: the text, and the width in dots at `GS w 2`. */
  const read = (awb: string) => {
    const b = [...escposBytes([{ barcode: awb }])]
    const at = b.findIndex((x, i) => x === 0x1d && b[i + 1] === 0x6b && b[i + 2] === 73)
    const data = b.slice(at + 4, at + 4 + b[at + 3]!)
    let text = ""
    let symbols = 1 // checksum
    let c = false
    for (let i = 0; i < data.length; i++) {
      symbols++
      if (data[i] === 0x7b && data[i + 1] !== 0x7b) c = data[++i] === 0x43
      else if (c) text += String(data[i]).padStart(2, "0")
      else {
        text += String.fromCharCode(data[i]!)
        if (data[i] === 0x7b) i++
      }
    }
    return { text, dots: (symbols * 11 + 13) * 2 }
  }
  it("a long resi fits the 384 dots of a 58 mm head and reads back whole", () => {
    for (const awb of ["SPXID0123456789012", "JX8829104412", "CGK25008194210", "0012345678901", "J1", "A{B12345C"]) expect(read(awb).text).toBe(awb)
    expect(read("SPXID0123456789012").dots).toBeLessThanOrEqual(384)
  })
})

describe("COD receipt adds up (visual 04 §2.2, spec 02 §3.4)", () => {
  const cod = (feeMode: "buyer_bears_fee" | "sender_bears_fee" | "cod_all_in", collectIdr: number, senderPayableIdr: number) => ({ ...codDropship, cod: { collectIdr }, stub: { ...codDropship.stub, feeMode, senderPayableIdr } })
  const amounts = (d: typeof codDropship) => rollText(d, receiptLines(d)).filter((l) => /Harga Barang|Ongk|Fee COD|Ditagih|Hak COD/.test(l)).map((l) => l.replace(/\s+/g, " "))
  it("names the amount between goods price, collected total and the sender's share in every mode", () => {
    expect(amounts(cod("buyer_bears_fee", 167_560, 150_000))).toEqual(["Harga Barang Rp 150.000", "Ongkir + Fee COD Rp 17.560", "Ditagih ke Penerima Rp 167.560", "Hak COD Pengirim Rp 150.000"])
    expect(amounts(cod("sender_bears_fee", 162_000, 144_440))).toEqual(["Harga Barang Rp 150.000", "Ongkos Kirim Rp 12.000", "Ditagih ke Penerima Rp 162.000", "Potongan Fee COD -Rp 5.560", "Hak COD Pengirim Rp 144.440"])
    expect(amounts(cod("cod_all_in", 150_000, 132_440))).toEqual(["Harga Barang Rp 150.000", "Ditagih ke Penerima Rp 150.000", "Ongkir + Fee COD -Rp 17.560", "Hak COD Pengirim Rp 132.440"])
    expect(texts0(proofPage(codDropship)).join()).toContain("Harga Barang,Rp 17.560,Ongkir + Fee COD,Rp 167.560,Ditagih ke Penerima")
  })
})

describe("100 mm label with long fields", () => {
  const street = "Perumahan Griya Asri Permai Blok C7 No. 21 RT 004 RW 012 Jalan Kenanga Raya sebelah masjid, pagar hijau, gang kedua di kiri setelah pos ronda, rumah cat putih"
  const area = "Sukamaju, Kecamatan Contoh, Kabupaten Contoh Barat, Jawa Barat 40999"
  const d = { ...codDropship, deliveryInstruction: "Titip pos satpam dekat gerbang utama, jangan dilempar, telepon dahulu", recipient: { ...codDropship.recipient, name: "Muhammad Contoh Panjang Sekali Namanya Bin Contoh Panjang Sekali", street, area } }
  type Text = Extract<PdfPage["ops"][number], { kind: "text" }>
  it("an address of 120 letters and a name of 40, the most the forms take, print whole on every label", () => {
    const street120 = street.slice(0, 120).trimEnd()
    const name40 = "MUHAMMAD ABDURRAHMAN WAHID SANTOSO PUTRA"
    expect(name40).toHaveLength(40)
    for (const base of [codDropship, { ...codDropship, outlet: nonCodStandard.outlet }, nonCodStandard])
      for (const f of ["label_10x10", "label_10x15", "label_10x15_with_stub"] as const) {
        const all = texts0(labelPage({ ...base, deliveryInstruction: d.deliveryInstruction, recipient: { ...d.recipient, name: name40, street: street120 } }, f)).join(" ")
        expect(all, f).toContain(street120)
        expect(all.toUpperCase(), f).toContain(name40)
      }
  })
  it("the black bar is one line with kecamatan, kota and sorting code; the address ends with kelurahan, kecamatan, kota, provinsi, postcode", () => {
    const jakarta = "Gandaria Utara, Kebayoran Baru, Kota Administrasi Jakarta Selatan, DKI Jakarta 12110"
    for (const f of ["label_10x10", "label_10x15"] as const) {
      const barOf = (area: string) => labelPage({ ...d, recipient: { ...d.recipient, area } }, f).ops.filter((o): o is Text => o.kind === "text" && o.white === true && o.align === "center" && o.x === 50)
      const ops = labelPage({ ...d, recipient: { ...d.recipient, area: jakarta } }, f).ops.filter((o): o is Text => o.kind === "text")
      expect(barOf("DAGO, COBLONG, KOTA BANDUNG, JAWA BARAT 40132").map((o) => o.text), f).toEqual(["KEC. COBLONG, KOTA BANDUNG (BDO-CBL02)"])
      const bar = barOf(jakarta)
      expect(bar.map((o) => o.text), f).toEqual(["KEC. KEBAYORAN BARU, JAKARTA SELATAN (BDO-CBL02)"])
      expect(ops.map((o) => o.text).join(" "), f).toMatch(/, Kel\. Gandaria Utara Kec\. Kebayoran Baru, Jakarta Selatan DKI Jakarta 12110/)
    }
  })
  it("10×15 parcel only: the tracking strip names the gerai, so a label without its branding has none", () => {
    const strip = (outlet: typeof d.outlet) => labelPage({ ...d, outlet }, "label_10x15").ops
    const words = (outlet: typeof d.outlet) => strip(outlet).flatMap((o) => (o.kind === "text" ? [o.text] : []))
    expect(words(null).join()).not.toMatch(/Lacak|geraimitra/)
    expect(words(nonCodStandard.outlet).slice(-2)).toEqual(["Lacak Paket", "berkahjaya.geraimitra.com/lacak/8k4m2p7"])
    const cells = (outlet: typeof d.outlet) => strip(outlet).filter((o) => o.kind === "rect" && o.h < 0.8 && o.h > 0.3 && o.x >= 82).length
    expect(cells(null)).toBe(0)
    expect(cells(nonCodStandard.outlet)).toBeGreaterThan(100)
  })
  it("the stub keeps area and billed weight beside a long recipient name", () => {
    const t = proofPage(d).ops.filter((o): o is Text => o.kind === "text" && (o.align ?? "left") === "left" && o.x === 3)
    expect(t.map((o) => o.text)).toEqual(expect.arrayContaining(["J&T Express EZ · 2 kg", "COBLONG 40132"]))
    for (const o of t.slice(1)) expect(o.x + textWidthMm(o.text, o.size, o.font), o.text).toBeLessThanOrEqual(49.5)
  })
})

describe("receipt date and destination", () => {
  const long = { ...nonCodStandard, destinationFallback: "TANJUNG PRIOK 14310", recipient: { ...nonCodStandard.recipient, name: "Muhammad Contoh" } }
  it("receipt, stub and proof carry the issue date; the print date stays on the parcel part", () => {
    expect(rollText(nonCodStandard)).toContain("Tanggal  : 14/11/2026 14:22 WIB ")
    const big = { ...codDropship, trackingUrl: "tokosembakoberkahjayamakmurabcd.geraimitra.com/lacak/8k4m2p7", stub: { ...codDropship.stub, packingIdr: 5000, serviceFeeIdr: 200000, promoIdr: 2000 } }
    for (const d of [nonCodStandard, codDropship, big]) {
      const line = proofPage(d).ops.find((o) => o.kind === "text" && o.text === "INV 8K4M2P7 · 14/11/2026 14:22 WIB")
      expect(line && "y" in line && line.y).toBeLessThanOrEqual(49)
    }
    expect(texts0(labelPage(nonCodStandard, "label_10x10"))).toContain("Order ID · Cetak 20/11 09:10")
  })
  it("58 mm `Tujuan` never cuts the postcode: a long area takes its own row", () => {
    const t = rollText(long).map((l) => l.trimEnd())
    const at = t.indexOf("Tujuan   : Muhammad Contoh")
    expect(t[at + 1]).toBe("           (TANJUNG PRIOK 14310)")
  })
  it("100 mm: a bar too long for its line is shortened before the postcode, never in it", () => {
    const recipient = { ...long.recipient, area: "Sukamaju, Contoh, Kabupaten Administrasi Contoh Barat Daya Sekali Lagi Panjang, Kepulauan Contoh Tenggara 40999" }
    for (const f of ["label_10x10", "label_10x15"] as const) expect(texts0(labelPage({ ...long, recipient }, f)).some((x) => x.endsWith(" 40999")), f).toBe(true)
  })
})

describe("58 mm word wrap", () => {
  it("the longest allowed name, street, area and courier note print whole; longer text ends in `...`", () => {
    const words = (n: number, w: string) => Array.from({ length: Math.floor(n / (w.length + 3)) }, (_, i) => `${w}${String(i).padStart(2, "0")}`).join(" ")
    const recipient = { ...nonCodStandard.recipient, name: words(80, "nama"), street: words(400, "jalan"), area: "Sukamaju, Kecamatan Contoh Panjang, Kabupaten Contoh Barat, Jawa Barat 40999" }
    const d = { ...nonCodStandard, recipient, deliveryInstruction: words(120, "titip") }
    const text = (x: typeof d) => rollText(x).map((l) => l.trim()).join(" ")
    for (const v of [recipient.name.toUpperCase(), recipient.street, recipient.area.toUpperCase(), `Catatan: ${d.deliveryInstruction}`]) expect(text(d)).toContain(v)
    expect(rollText({ ...d, recipient: { ...recipient, name: words(200, "nama") } }).some((l) => l.trimEnd().endsWith("..."))).toBe(true)
  })
  it("splits a word longer than a row instead of cutting it, and marks text past the last row", () => {
    expect(wrapWords("Sparepart-motor-Honda-Vario-125", 24, 6)).toEqual(["Sparepart-motor-Honda-Va", "rio-125"])
    const seven = Array.from({ length: 7 }, (_, i) => `Kosmetikabcd${i}`).join(" ") // 7 words of 13 letters, 97 chars
    const rows = wrapWords(seven, 24, 6)
    expect(rows).toHaveLength(6)
    expect(rows.every((r) => r.length <= 24)).toBe(true)
    expect(rows[5]!.endsWith("...")).toBe(true)
    expect(wrapWords(seven, 24, 7).join(" ")).toBe(seven)
  })
})

describe("volumetric math (PR-05)", () => {
  it("prints P×L×T / divisor = result on the receipt, on the stub when it is why more was billed, and nothing when the divisor is unknown", () => {
    expect(texts0(labelPage(codDropship, "label_10x15_with_stub"))).toContain("Volume 30×20×15 / 6000 = 1,5 kg")
    expect(texts0(labelPage({ ...codDropship, actualWeightGram: 1800 }, "label_10x15_with_stub")).join()).not.toContain("Volume")
    const t = rollText(codDropship).map((l) => l.trimEnd())
    const i = t.indexOf("Berat    : 1.200 g")
    expect(t.slice(i, i + 4)).toEqual(["Berat    : 1.200 g", "Volume   : 30x20x15 / 6000", "           = 1,5 kg", "Tagih    : 2 kg"])
    const largest = rollText({ ...codDropship, dims: "300×300×300 cm", volumetric: { divisor: 4000, gram: 6_750_000 } })
    expect(largest.map((l) => l.trimEnd())).toContain("Volume   : 300x300x300 / 4000")
    for (const none of [{ ...codDropship, volumetric: null }, { ...codDropship, dims: null }]) {
      expect(rollText(none).join()).not.toContain("Volume")
      expect(texts0(labelPage(none, "label_10x15_with_stub")).join()).not.toContain("Volume")
    }
  })
})

describe("proof-only reprint (visual 05 §4)", () => {
  const late = { ...nonCodStandard, stub: { ...nonCodStandard.stub, reprint: true } }
  it("100×50 mm stub: paid proof without a barcode, cut line or recipient address, everything inside the page", () => {
    for (const d of [late, codDropship, { ...codDropship, trackingUrl: "tokosembakoberkahjayamakmurabcd.geraimitra.com/lacak/8k4m2p7", stub: { ...codDropship.stub, packingIdr: 5000, serviceFeeIdr: 200000, promoIdr: 2000 } }]) {
      const page = proofPage(d)
      expect([page.widthMm, page.heightMm]).toEqual([100, 50])
      const t = texts0(page).join("\n")
      expect(t).not.toContain("POTONG DI SINI")
      expect(t).not.toContain(d.recipient.street)
      expect(page.ops.some((o) => o.kind === "rect" && o.h >= 5.5)).toBe(false) // no Code 128 bars
      for (const o of page.ops) {
        if (o.kind === "text") expect(o.y, o.text).toBeLessThanOrEqual(49)
        if (o.kind === "rect") expect(o.y + o.h).toBeLessThanOrEqual(50)
      }
    }
    expect(texts0(proofPage(late)).join("\n")).toContain("(ULANG)")
    expect(texts0(proofPage(late))).toEqual(expect.arrayContaining(["LUNAS · TUNAI", "Uang Diterima", "Rp 50.000", "Kembali", "Rp 23.000"]))
  })
  it("58 mm receipt is exactly the lower half of the roll, without the AWB barcode", () => {
    const roll = rollLines(late)
    const receipt = receiptLines(late)
    expect(roll.slice(-receipt.length)).toEqual(receipt)
    expect(receipt.some((l) => "barcode" in l)).toBe(false)
    expect(receipt.at(-1)).toEqual({ cut: true })
  })
})

describe("counter QR poster (visual 08 §2.3)", () => {
  it("A4 and A5: outlet name, address and QR stay inside the page with a quiet zone", () => {
    for (const [size, w, h] of [["A4", 210, 297], ["A5", 148, 210]] as const) {
      for (const outletName of ["Berkah Jaya", "Gerai Sembako dan Ekspedisi Berkah Jaya Makmur Cabang Cimahi"]) {
        const page = posterPage({ outletName, host: "toko-sembako-berkah-jaya-makmur.geraimitra.com", size })
        expect([page.widthMm, page.heightMm]).toEqual([w, h])
        const texts = page.ops.filter((o): o is Extract<(typeof page.ops)[number], { kind: "text" }> => o.kind === "text")
        for (const t of texts) expect(textWidthMm(t.text, t.size, t.font), t.text).toBeLessThanOrEqual(w * 0.88)
        const all = texts.map((t) => t.text).join(" ")
        for (const word of outletName.split(" ")) expect(all).toContain(word)
        expect(all.replace(/ /g, "")).toContain("toko-sembako-berkah-jaya-makmur.geraimitra.com")
        expect(all).not.toMatch(/geraiexpress/i)
        const cells = page.ops.filter((o): o is Extract<(typeof page.ops)[number], { kind: "rect" }> => o.kind === "rect")
        const top = Math.min(...cells.map((c) => c.y))
        const bottom = Math.max(...cells.map((c) => c.y + c.h))
        // Every drawn module is the encoder's module for the mini-site address.
        const { data } = encode("https://toko-sembako-berkah-jaya-makmur.geraimitra.com", { ecc: "M", border: 0 })
        const left = Math.min(...cells.map((c) => c.x))
        // A run of dark modules is one rectangle; a module is as wide as a cell is high.
        const drawn = new Set(cells.flatMap((c) => Array.from({ length: Math.round(c.w / c.h) }, (_, k) => `${Math.round((c.y - top) / c.h)},${Math.round((c.x - left) / c.h) + k}`)))
        expect(drawn).toEqual(new Set(data.flatMap((row, r) => row.flatMap((on, col) => (on ? [`${r},${col}`] : [])))))
        const quiet = cells[0]!.h * 4
        for (const t of texts) expect(t.y < top - quiet || t.y - t.size * 0.3528 > bottom + quiet, t.text).toBe(true)
      }
    }
  })
})
