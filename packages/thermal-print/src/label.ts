// 100 mm thermal stickers (DEC-224, visual 04 §3): clean 1-bit monochrome vector PDFs & SVG previews built for
// 203 dpi direct-thermal heads. Inspired by industrial Indonesian courier shipping labels:
//   1. Headline: gerai logo/monogram, WhatsApp and name (left) | bold COD amount or NON-COD (right)
//   2. Courier vector mark (left) + borderless Code 128 resi barcode (right, 10 modules free on both sides)
//   3. Service pill + optional KARGO/DG badges + billed weight and size | print date
//   4. Full-width solid black destination bar: kecamatan large, kota, provinsi and postcode below (+ outlined COD notice)
//   5. `Pengirim` | `Penerima` without boxes; the recipient's text is as large as the free height allows
//   6. Contents + note, then the INV barcode
import { encode } from "uqr"
import { code128Modules, totalModules } from "./code128"
import { COURIER_MARKS, courierMarkKey } from "./courier-marks"
import { PdfPage, renderPdf, renderSvg, textWidthMm, wrapMm } from "./pdf"
import { FORMAT_SIZE_MM, chargeRows, groupAwb, idr, kg, paidRows, volumeMath, type ChargeRow, type LabelData, type LabelFormat } from "./model"

/** Least white beside the bars; `drawBarcode` also keeps the 10 modules that Code 128 asks for. */
export const QUIET_ZONE_MM = 3
export const BAR_HEIGHT_MM = 15
const PAD = 3
const W = 100
const IW = W - 2 * PAD // 94 mm printable content width

/** Draws Code 128 centred in [x0, x0+w] with its quiet zone free on both sides; returns the bar extent. */
export function drawBarcode(p: PdfPage, text: string, x0: number, y: number, w: number, h = BAR_HEIGHT_MM): { left: number; right: number; moduleMm: number } {
  const modules = code128Modules(text)
  const total = totalModules(modules)
  // Integer dots at 203 dpi (0.125 mm) per module keeps bars crisp on thermal heads.
  const dot = 25.4 / 203
  const moduleMm = Math.max(dot, Math.min(Math.floor(w / (total + 20) / dot), Math.floor((w - 2 * QUIET_ZONE_MM) / total / dot)) * dot)
  const width = moduleMm * total
  let x = x0 + (w - width) / 2
  const left = x
  modules.forEach((m, i) => {
    if (i % 2 === 0) p.rect(x, y, m * moduleMm, h)
    x += m * moduleMm
  })
  return { left, right: x, moduleMm }
}

export function drawQr(p: PdfPage, text: string, x: number, y: number, sizeMm: number): void {
  const { data } = encode(text, { ecc: "M", border: 0 })
  const n = data.length
  const cell = sizeMm / n
  // Neighbouring dark cells are one rectangle: a third of the file, and no hairline between cells on paper.
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (!data[r]![c]) continue
      const from = c
      while (data[r]![c + 1]) c++
      p.rect(x + from * cell, y + r * cell, (c + 1 - from) * cell, cell)
    }
}

const fullUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`)

function hline(p: PdfPage, y: number, h = 0.35) {
  p.rect(PAD, y, IW, h)
}

/** Clamps a single line of text to fit strictly inside `maxMm` (adds ellipsis if trimmed). */
function clampText(text: string, maxMm: number, sizePt: number, font: "R" | "B" | "M" = "R"): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (textWidthMm(clean, sizePt, font) <= maxMm) return clean
  let s = clean
  while (s.length > 1 && textWidthMm(`${s}…`, sizePt, font) > maxMm) s = s.slice(0, -1)
  return `${s.trimEnd()}…`
}

/** Shrinks font size between `maxPt` and `minPt` so `text` fits inside `maxMm`. */
function fitSize(text: string, maxMm: number, maxPt: number, minPt: number, font: "R" | "B" | "M" = "B"): number {
  let pt = maxPt
  while (pt > minPt && textWidthMm(text, pt, font) > maxMm) pt = Math.round((pt - 0.5) * 10) / 10
  return pt
}

/** Text with an ending that always stays (`Peralatan dapur, gel… (3 pcs)`), in at most `max` lines. */
function linesWithEnd(text: string, end: string, maxMm: number, sizePt: number, max: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim()
  const all = (s: string) => wrapMm(s, maxMm, sizePt, "B", 99)
  const fits = (lines: string[]) => lines.length <= max && lines.every((l) => textWidthMm(l, sizePt, "B") <= maxMm)
  let lines = all(clean + end)
  for (let n = clean.length - 1; !fits(lines) && n > 0; n--) lines = all(`${clean.slice(0, n).trimEnd()}…${end}`)
  return lines
}

/** The area in at most `max` lines; when it is cut, the postcode (and sorting code) at its end stays (`Sukamaju, Kec… 40999`). */
function areaLines(area: string, maxMm: number, sizePt: number, max: number): string[] {
  const lines = wrapMm(area, maxMm, sizePt, "B", max)
  const zip = / \d{5}( \([^)]*\))?$/.exec(area)?.[0]
  const last = lines.length - 1
  if (!zip || !lines[last]!.endsWith("…")) return lines
  let head = lines[last]!.slice(0, -1)
  while (head.length > 1 && textWidthMm(`${head}…${zip}`, sizePt, "B") > maxMm) head = head.slice(0, -1)
  lines[last] = `${head.trimEnd()}…${zip}`
  return lines
}

function monogramOf(name: string): string {
  const words = name.trim().split(/[^A-Za-z0-9]+/).filter(Boolean)
  const raw = words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "GE").slice(0, 2)
  return raw.toUpperCase() || "GE"
}

/**
 * Main parcel sticker layout.
 * - `roomy = false`: fits cleanly inside 0..98.5 mm (used by `10×10` and the top sticker of `10×15 · Paket + Bukti`).
 * - `roomy = true`: spacious 0..147 mm layout (`10×15 · Paket saja`) with larger text, generous breathing room, and
 *   isolated bottom-right tracking QR.
 */
function parcelSticker(p: PdfPage, d: LabelData, roomy: boolean): void {
  const bottom = roomy ? 150 : 100
  // === 1. HEADLINE: gerai (left) + COD / NON-COD (right) ===
  const heroText = d.cod ? `COD ${idr(d.cod.collectIdr)}` : "NON-COD"
  const heroSize = fitSize(heroText, 45, roomy ? 17 : 16, 9.5, "B")
  const heroW = textWidthMm(heroText, heroSize, "B")
  const logoSize = roomy ? 9.0 : 8.2
  const logoY = 2.9
  p.text(W - PAD, logoY + logoSize / 2 + heroSize * 0.13, heroSize, heroText, { font: "B", align: "right" })

  const brandName = ((d.outlet?.name ?? d.sender.name).trim() || "Gerai Pengiriman").toUpperCase()
  let textX = PAD
  if (d.outlet) {
    if (d.outlet.logoDataUrl || d.outlet.logoJpeg) {
      p.image(PAD, logoY, logoSize, logoSize, { dataUrl: d.outlet.logoDataUrl, jpeg: d.outlet.logoJpeg })
    } else {
      // Crisp 1-bit monochrome gerai monogram badge when no image logo is uploaded.
      p.rect(PAD, logoY, logoSize, logoSize)
      p.text(PAD + logoSize / 2, logoY + logoSize / 2 + 1.35, 9.5, monogramOf(brandName), { font: "B", white: true, align: "center" })
    }
    textX += logoSize + 2.0
  }
  const availW = W - PAD - heroW - 3.5 - textX
  // Dropship mode: never leak outlet branding; show the reseller store cleanly.
  const eyebrow = !d.outlet ? "PENGIRIMAN TOKO" : d.outlet.whatsapp ? `WA ${d.outlet.whatsapp}` : "PENGIRIMAN GERAI"
  const nameSize = fitSize(brandName, availW, roomy ? 11 : 10, 7.2, "B")
  const nameRows = wrapMm(brandName, availW, nameSize, "B", 2)
  const eyebrowSize = fitSize(eyebrow, availW, 7, 6, "B")
  // One name line is centred with the line above it; two lines fill the height of the logo.
  p.text(textX, logoY + (nameRows.length > 1 ? 2.0 : 2.5), eyebrowSize, clampText(eyebrow, availW, eyebrowSize, "B"), { font: "B" })
  for (const [i, line] of nameRows.entries()) p.text(textX, logoY + (nameRows.length > 1 ? 5.1 + i * 2.9 : 7.0), nameSize, clampText(line, availW, nameSize, "B"), { font: "B" })

  let y = logoY + logoSize + 1.0
  hline(p, y, 0.35)

  // === 2. COURIER MARK (left) + BORDERLESS RESI BARCODE (right) ===
  // Nothing else shares the barcode's vertical band: the mark is drawn as pure vector `path` ops.
  const bandTop = y + 1.3
  const barY = bandTop + 3.2
  const barH = roomy ? 17 : 14.5
  const markKey = courierMarkKey(d.courierCode) ?? courierMarkKey(d.courierName)
  const mark = markKey ? COURIER_MARKS[markKey] : null
  const logoW = 24
  const logoH = roomy ? 13.5 : 12.0
  if (mark) {
    p.vector(PAD, barY + (barH - logoH) / 2, logoW, logoH, mark)
  } else {
    const cName = d.courierName.toUpperCase()
    const cPt = fitSize(cName, logoW, 11.5, 7.5, "B")
    p.text(PAD, barY + barH / 2 + cPt * 0.13, cPt, clampText(cName, logoW, cPt, "B"), { font: "B" })
  }
  const barX0 = 28.4
  const barBandW = W - barX0
  p.text(barX0 + barBandW / 2, bandTop + 2.3, 7, "Nomor Resi", { font: "B", align: "center" })
  drawBarcode(p, d.awb, barX0, barY, barBandW, barH)
  const awbTextY = barY + barH + (roomy ? 3.9 : 3.6)
  p.text(barX0 + barBandW / 2, awbTextY, roomy ? 12 : 11, groupAwb(d.awb), { font: "M", align: "center" })

  // === 3. SERVICE PILL + BADGES + WEIGHT AND SIZE | PRINT DATE ===
  y = awbTextY + (roomy ? 2.4 : 1.6)
  let bx = PAD
  const svc = d.serviceName.toUpperCase()
  const svcSize = fitSize(svc, 26, 8.4, 6.2, "B")
  const svcText = clampText(svc, 26, svcSize, "B")
  const svcW = textWidthMm(svcText, svcSize, "B") + 4.0
  const pillH = roomy ? 5.2 : 4.6
  p.rect(bx, y, svcW, pillH)
  p.text(bx + svcW / 2, y + pillH / 2 + svcSize * 0.13, svcSize, svcText, { font: "B", white: true, align: "center" })
  bx += svcW + 1.8

  if (d.isCargo && !/KARGO|CARGO/.test(svc)) {
    const kw = textWidthMm("KARGO", 7, "B") + 3.0
    p.rect(bx, y, kw, pillH)
    p.text(bx + kw / 2, y + pillH / 2 + 0.9, 7, "KARGO", { font: "B", white: true, align: "center" })
    bx += kw + 1.6
  }
  if (d.isDangerousGoods) {
    const dw = textWidthMm("DG", 7, "B") + 3.0
    p.strokeRect(bx, y, dw, pillH, 0.45)
    p.text(bx + dw / 2, y + pillH / 2 + 0.9, 7, "DG", { font: "B", align: "center" })
    bx += dw + 1.6
  }
  const printed = `Cetak ${d.printedAt}`
  p.text(W - PAD, y + pillH / 2 + 0.9, 6.8, printed, { align: "right" })
  const metaPt = roomy ? 8.6 : 8
  const metaAvail = W - PAD - textWidthMm(printed, 6.8) - 2.5 - bx
  const weight = `Berat ${kg(d.billableWeightGram)}`
  const withDims = d.dims ? `${weight} · ${d.dims}` : weight
  // Without room here the size goes to the contents line.
  const dimsHere = textWidthMm(withDims, metaPt, "B") <= metaAvail
  p.text(bx, y + pillH / 2 + metaPt * 0.13, metaPt, clampText(dimsHere ? withDims : weight, metaAvail, metaPt, "B"), { font: "B" })

  y += pillH + (roomy ? 1.6 : 1.0)
  hline(p, y, 0.3)

  // === SENDER + CONTENTS + NOTE: measured first, because they stand on the INV barcode and the address takes what is left ===
  const isiPt = roomy ? 8.8 : 7.6
  const isiLead = roomy ? 3.9 : 3.2
  const qty = d.quantity && d.quantity > 1 && !/\b\d+\s*pcs\b/i.test(d.content) ? ` (${d.quantity} pcs)` : ""
  const extraBits = [dimsHere ? null : d.dims, d.insuranceIdr !== null ? `Asuransi ${idr(d.insuranceIdr)}` : null].filter(Boolean).join(" · ")
  const extraPt = roomy ? 7.8 : 7
  const extraW = extraBits ? textWidthMm(extraBits, extraPt) + 3 : 0
  const isiLabelW = textWidthMm("ISI PAKET: ", isiPt)
  const isi = linesWithEnd(d.content, qty, Math.max(20, IW - isiLabelW - extraW), isiPt, roomy ? 2 : 1)
  const noteParts = [d.deliveryInstruction ? `Kurir: ${d.deliveryInstruction}` : null, d.remark || null].filter(Boolean)
  const notePt = roomy ? 8 : 7
  const notes = noteParts.length ? wrapMm(`CATATAN: ${noteParts.join(" · ")}`, IW, notePt, "B", roomy ? 2 : 1) : []
  const contentsH = (roomy ? 4.4 : 3.5) + (isi.length + notes.length) * isiLead + (roomy ? 2.2 : 1.5)

  // Never with the tracking strip without the gerai's branding (Dropship), as on the 58 mm label: the address would name
  // the gerai to the reseller's customer.
  const strip = roomy && d.outlet !== null
  const invBarH = roomy ? 9.5 : 6.5
  const invBarY = (strip ? 127.4 : bottom - PAD) - invBarH
  const contentsTop = invBarY - (roomy ? 2.6 : 1.3) - contentsH

  // === 4. ADDRESS: the black bar closes it, so the area is printed once and the street gets the whole width ===
  // `KEC. COBLONG, KOTA BANDUNG` | `JAWA BARAT 40132`, as people here write an address (DEC-414).
  const code = d.sortingCode && !d.destinationLine.toUpperCase().includes(d.sortingCode.toUpperCase()) ? ` (${d.sortingCode})` : ""
  const dest = (d.destinationLine.trim() || d.sortingCode || d.destinationFallback).split(" · ")
  // A long kota moves to the second line, so the kecamatan is never the smaller one.
  const first = textWidthMm(dest.slice(0, 2).join(", "), 10, "B") <= IW - 5 ? 2 : 1
  const rows = [dest.slice(0, first).join(", "), dest.slice(first).join(" · ")].filter(Boolean)
  const destRows = rows.map((row, i) => {
    const text = i === (first === 1 ? 0 : rows.length - 1) ? `${row}${code}` : row
    const pt = fitSize(text, IW - 5, roomy ? 14 : 12, 7, "B")
    return { pt, text: areaLines(text, IW - 5, pt, 1)[0]! }
  })
  const gap = roomy ? 1.7 : 1.4
  const destH = Math.max(6.6, destRows.reduce((h, r) => h + r.pt * 0.253, 0) + gap * (destRows.length - 1) + (roomy ? 4.4 : 3.4))
  const noticeH = d.cod ? (roomy ? 5.2 : 4.2) : 0
  const destTop = contentsTop - (roomy ? 2.2 : 1.2) - noticeH - destH

  const squash = (t: string) => t.replace(/\s+/g, " ").trim()
  const top = y
  // The name takes one line: in capitals, or with only its first letters in capitals when that is what makes it fit.
  const caps = squash(d.recipient.name).toUpperCase()
  const rName = textWidthMm(caps, 10, "B") <= IW ? caps : caps.toLowerCase().replace(/(^|[\s.'(-])\p{L}/gu, (m) => m.toUpperCase())
  const areaParts = squash(d.recipient.area).split(",").map((x) => x.trim()).filter(Boolean)
  const street = [squash(d.recipient.street), ...(areaParts.length >= 3 ? [`Kel. ${areaParts[0]!.replace(/^kel[a-z]*\.?\s+/i, "")}`] : [])].join(", ")
  /**
   * The recipient at `k` times the base size (street 10 pt, the least USPS advises for a parcel), and whether all of it
   * fits above the bar. `phoneUp` puts the phone on the `Penerima` line.
   */
  const parties = (k: number, phoneUp = false) => {
    const pt = { label: 7.6, name: fitSize(rName, IW, 12.5 * k, 8, "B"), phone: 11 * k, street: 10 * k }
    const lead = pt.street * 0.42
    const first = top + (roomy ? 4.4 : 3.2)
    const nameY = first + 1.2 + pt.name * 0.253 + (phoneUp ? 0.5 : 0)
    const phoneLead = phoneUp ? 0 : 1.6 + pt.phone * 0.253
    const all = wrapMm(street, IW, pt.street, "R", 9)
    const room = destTop - (roomy ? 2.0 : 1.5) - nameY - phoneLead
    const n = Math.max(1, Math.min(all.length, Math.floor(room / lead + 1e-6)))
    return { pt, lead, phoneUp, first, nameY, phoneLead, n, whole: n === all.length && n * lead <= room + 1e-6 }
  }
  const sizes = roomy ? [1.5, 1.4, 1.3, 1.2, 1.1, 1] : [1.2, 1.1, 1, 0.95]
  const tried = [...sizes.map((k) => parties(k)), ...[1, 0.95, 0.9, 0.85, 0.8].map((k) => parties(k, true))]
  const fit = tried.find((x) => x.whole) ?? tried.at(-1)!
  const { pt } = fit
  p.text(PAD, fit.first, pt.label, "Penerima")
  p.text(PAD, fit.nameY, pt.name, clampText(rName, IW, pt.name, "B"), { font: "B" })
  if (fit.phoneUp) p.text(W - PAD, fit.first + 0.4, pt.phone, d.recipient.phone, { font: "B", align: "right" })
  else p.text(PAD, fit.nameY + fit.phoneLead, pt.phone, d.recipient.phone, { font: "B" })
  let ry = fit.nameY + fit.phoneLead
  for (const line of wrapMm(street, IW, pt.street, "R", fit.n)) {
    ry += fit.lead
    p.text(PAD, ry, pt.street, line)
  }

  y = destTop
  p.rect(PAD, y, IW, destH)
  let destY = y + (roomy ? 2.2 : 1.7)
  for (const r of destRows) {
    destY += r.pt * 0.253
    p.text(W / 2, destY, r.pt, r.text, { font: "B", white: true, align: "center" })
    destY += gap
  }
  y += destH
  if (d.cod) {
    const noticeTxt = "Dilarang buka paket sebelum bayar kurir · Konfirmasi pengirim sebelum retur"
    const noticePt = fitSize(noticeTxt, IW - 4, 7.2, 5.8, "B")
    p.text(W / 2, y + noticeH - (roomy ? 1.0 : 0.6), noticePt, noticeTxt, { font: "B", align: "center" })
  }

  // === 5. SENDER + CONTENTS + NOTE, standing on the INV barcode ===
  y = contentsTop
  hline(p, y, 0.3)
  y += roomy ? 4.4 : 3.5
  const senderW = textWidthMm("PENGIRIM: ", isiPt)
  const senderPhone = d.sender.phone ? ` · ${d.sender.phone}` : ""
  p.text(PAD, y, isiPt, "PENGIRIM:")
  p.text(PAD + senderW, y, isiPt, `${clampText(squash(d.sender.name), IW - senderW - textWidthMm(senderPhone, isiPt, "B"), isiPt, "B")}${senderPhone}`, { font: "B" })
  y += isiLead
  p.text(PAD, y, isiPt, "ISI PAKET:")
  if (extraBits) p.text(W - PAD, y, extraPt, extraBits, { align: "right" })
  for (const [i, line] of isi.entries()) {
    if (i) y += isiLead
    p.text(PAD + isiLabelW, y, isiPt, line, { font: "B" })
  }
  for (const line of notes) {
    y += isiLead
    p.text(PAD, y, notePt, line, { font: "B" })
  }
  hline(p, contentsTop + contentsH, 0.3)

  p.text(PAD, invBarY + (roomy ? 3.4 : 2.5), roomy ? 7.6 : 7, "Order ID")
  p.text(PAD, invBarY + (roomy ? 8.2 : 6.1), roomy ? 11.5 : 9.4, `INV ${d.inv.toUpperCase()}`, { font: "B" })
  drawBarcode(p, d.inv.toUpperCase(), 37, invBarY, 63, invBarH)

  if (strip) {
    const qr = 15
    const qrX = W - PAD - qr
    const qrY = 150 - PAD - qr
    hline(p, qrY - 2.6, 0.3)
    drawQr(p, fullUrl(d.trackingUrl), qrX, qrY, qr)
    const leftTrackW = qrX - PAD - 3
    p.text(PAD, qrY + 3.6, 7.6, "LACAK & BUKTI DIGITAL", { font: "B" })
    let ly2 = qrY + 7.6
    for (const line of urlLines(d.trackingUrl, leftTrackW, 8).slice(0, 2)) {
      p.text(PAD, ly2, 8, line)
      ly2 += 3.4
    }
    if (d.outlet!.whatsapp && ly2 <= 147) p.text(PAD, ly2, 7.6, `WA gerai: ${d.outlet!.whatsapp}`)
  }
}

/** Splits a URL line to fit `widthMm`: breaks after `.` or `-`, or before `/`, never inside a label. */
export function urlLines(text: string, widthMm: number, sizePt: number): string[] {
  const out: string[] = []
  let rest = text
  while (textWidthMm(rest, sizePt) > widthMm) {
    let cut = -1
    for (let i = 1; i < rest.length; i++) {
      const ch = rest[i - 1]!
      const next = rest[i]!
      const boundary = ch === "." || ch === "-" || next === "/"
      if (boundary && textWidthMm(rest.slice(0, i), sizePt) <= widthMm) cut = i
    }
    if (cut <= 0) break // nothing breakable fits: print as is (never split mid-label)
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  out.push(rest)
  return out
}

const STUB_H = 50

/**
 * 100×50 mm receipt for the sender from `y0`, in two columns: whose parcel (left) | what it cost (right). Long words go
 * to the digital receipt behind the QR; the cut line is drawn only when a parcel label sits above it.
 */
function stubBlock(p: PdfPage, d: LabelData, y0: number, cutLine: boolean) {
  const s = d.stub
  const bottom = y0 + STUB_H - PAD
  if (cutLine) {
    const word = "POTONG DI SINI"
    const end = W / 2 - textWidthMm(word, 6.6, "B") / 2 - 2
    // Both sides from their own edge inwards, so they are each other's mirror and end at the margin.
    for (let x = PAD; x + 1.5 <= end; x += 2.6) p.rect(x, y0, 1.5, 0.3).rect(W - x - 1.5, y0, 1.5, 0.3)
    p.text(W / 2, y0 + 1.0, 6.6, word, { font: "B", align: "center" })
  }

  const title = `BUKTI KIRIM${s.reprint ? " (ULANG)" : ""}`
  p.text(PAD, y0 + 6.4, 9.5, title, { font: "B" })
  const brand = d.outlet?.name ?? d.sender.name
  const brandW = IW - textWidthMm(title, 9.5, "B") - 5
  const brandPt = fitSize(brand, brandW, 9, 7.4, "B")
  p.text(W - PAD, y0 + 6.4, brandPt, clampText(brand, brandW, brandPt, "B"), { font: "B", align: "right" })
  hline(p, y0 + 8.2, 0.3)

  // --- Left: resi, service, recipient; the QR stands at the bottom ---
  const top = y0 + 12.2
  const colW = 46
  const awb = groupAwb(d.awb)
  p.text(PAD, top + 0.6, fitSize(awb, colW, 11, 7.5, "M"), awb, { font: "M" })
  p.text(PAD, top + 4.4, 7.6, clampText(`${d.courierName} ${d.serviceName} · ${kg(d.billableWeightGram)}`, colW, 7.6))
  // Only when the volume is why more was billed than the scale showed.
  const vol = d.volumetric && d.volumetric.gram > d.actualWeightGram ? volumeMath(d) : null
  if (vol) {
    const text = `Volume ${vol.formula} = ${vol.result}`
    p.text(PAD, top + 7.7, fitSize(text, colW, 7, 6.2, "R"), text)
  }
  p.text(PAD, top + 12.4, 8.6, clampText(d.recipient.name, colW, 8.6, "B"), { font: "B" })
  p.text(PAD, top + 15.9, 7.6, clampText(d.destinationFallback, colW, 7.6))

  const qr = 15
  const qrY = bottom - qr
  drawQr(p, fullUrl(d.trackingUrl), PAD, qrY, qr)
  const noteX = PAD + qr + 2.5
  const noteW = PAD + colW - noteX
  p.text(noteX, qrY + 2.4, 7.4, "Pindai untuk lacak", { font: "B" })
  let ny = qrY + 2.4
  // A long name without a dash is broken where the column ends: the QR is what people use here.
  for (const line of urlLines(d.trackingUrl, noteW, 6.6).flatMap((l) => (textWidthMm(l, 6.6) > noteW ? (l.match(/.{1,20}/g) ?? [l]) : [l]))) {
    ny += 2.8
    p.text(noteX, ny, 6.6, line)
  }

  // --- Right: amounts on one edge ---
  const x = PAD + colW + 4
  const w = W - PAD - x
  const rows = chargeRows(d)
  const paid = paidRows(d)
  // An unknown insurance stays visible as `-`; the rest is listed only when it was charged.
  const groups = [rows.parcel, rows.counter].filter((g) => g.length)
  const after = [...paid.slice(1), ...rows.payout.slice(-1)]
  const count = groups.flat().length + after.length
  const statusH = 5.4
  const lead = Math.min(4.2, (bottom - 4.2 - top - statusH - 1.6 - (groups.length - 1) * 1.2) / Math.max(1, count - 1 + (after.length ? 0.5 : 0)))
  const size = Math.min(7.8, lead * 2.15)
  const row = (r: ChargeRow, yy: number) => {
    const value = r.idr === null ? "-" : `${r.minus ? "-" : ""}${idr(r.idr)}`
    const pt = r.strong ? size + 0.8 : size
    const font = r.strong ? ("B" as const) : ("R" as const)
    p.text(W - PAD, yy, pt, value, { font, align: "right" })
    const room = w - textWidthMm(value, pt, font) - 1.5
    const labelPt = fitSize(r.label, room, pt, 6.6, font)
    p.text(x, yy, labelPt, clampText(r.label, room, labelPt, font), { font })
  }
  let y = top
  for (const [g, list] of groups.entries()) {
    if (g) {
      p.rect(x, y - lead + 1.5, w, 0.2)
      y += 1.2
    }
    for (const r of list) {
      row(r, y)
      y += lead
    }
  }
  y += 1.6 - lead
  if (s.payment.status === "not_required") p.text(x, y + 3.4, 7.8, "Tidak ada tagihan di loket", { font: "B" })
  else {
    const unpaid = s.payment.status === "unpaid"
    const text = unpaid ? "BELUM DIBAYAR" : paid[0]!.label.replace(" - ", " · ")
    if (unpaid) p.rect(x, y, w, statusH)
    else p.strokeRect(x, y, w, statusH, 0.4)
    p.text(x + w / 2, y + statusH / 2 + 9 * 0.13, 9, text, { font: "B", white: unpaid, align: "center" })
  }
  y += statusH + lead * 0.95
  for (const r of after) {
    row(r, y)
    y += lead
  }

  // The date makes this paper a receipt, so it always prints.
  p.text(W - PAD, bottom, 6.8, `INV ${d.inv.toUpperCase()} · ${d.issuedAt} WIB`, { align: "right" })
}

export function labelPage(d: LabelData, format: Exclude<LabelFormat, "roll_58mm">): PdfPage {
  const size = FORMAT_SIZE_MM[format]
  const p = new PdfPage(size.w, size.h)
  const roomy = format === "label_10x15"
  parcelSticker(p, d, roomy)
  if (format === "label_10x15_with_stub") stubBlock(p, d, 100, true)
  return p
}

/** Proof-only page (100×50 mm): the sender stub alone, never a parcel label or an AWB barcode. */
export function proofPage(d: LabelData): PdfPage {
  const p = new PdfPage(W, STUB_H)
  stubBlock(p, d, 0, false)
  return p
}

/** Exact-size PDF for one or many labels (bulk print merges pages of the same format). */
export function labelsPdf(items: LabelData[], format: Exclude<LabelFormat, "roll_58mm">): Uint8Array {
  return renderPdf(items.map((d) => labelPage(d, format)))
}

/** Exact-size vector SVG preview of one label (generated from the exact same ops as labelsPdf). */
export function labelSvg(d: LabelData, format: Exclude<LabelFormat, "roll_58mm">): string {
  return renderSvg(labelPage(d, format))
}
