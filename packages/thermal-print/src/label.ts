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
import { FORMAT_SIZE_MM, chargeRows, groupAwb, idr, kg, paidRows, volumeMath, type ChargeRow, type LabelData, type LabelFormat, splitArea } from "./model"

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

/** Draws the barcode so its quiet zone ends at the paper's edge; returns the middle of the bars. */
function barcodeRight(p: PdfPage, text: string, x0: number, y: number, w: number, h: number): number {
  const trial = drawBarcode(new PdfPage(W, 20), text, x0, 0, w, 1)
  const quiet = Math.max(QUIET_ZONE_MM, 10 * trial.moduleMm)
  const shift = Math.max(0, W - quiet - trial.right)
  const at = drawBarcode(p, text, x0 + shift, y, w, h)
  return (at.left + at.right) / 2
}

/**
 * The parcel sticker: fixed rows from top to bottom, one type scale (`k`), the same place for everything on every label.
 * Only the recipient's block may shrink, and only when a long address asks for it.
 */
function parcelSticker(p: PdfPage, d: LabelData, roomy: boolean): void {
  const k = roomy ? 1.2 : 1
  const squash = (t: string) => t.replace(/\s+/g, " ").trim()
  const T = { small: 7 * k, text: 8.2 * k, strong: 8.8 * k }
  const line = (at: number) => hline(p, at, 0.35)

  // 1. Gerai | COD or NON-COD
  const headH = 9 * k
  const hero = d.cod ? `COD ${idr(d.cod.collectIdr)}` : "NON-COD"
  const heroPt = fitSize(hero, 45.5, 18, 10, "B")
  p.text(W - PAD, 2.6 + headH / 2 + heroPt * 0.127, heroPt, hero, { font: "B", align: "right" })
  const brand = squash(d.outlet?.name ?? d.sender.name) || "Gerai Pengiriman"
  let x = PAD
  if (d.outlet) {
    if (d.outlet.logoDataUrl || d.outlet.logoJpeg) p.image(PAD, 2.6, headH, headH, { dataUrl: d.outlet.logoDataUrl, jpeg: d.outlet.logoJpeg })
    else {
      p.rect(PAD, 2.6, headH, headH)
      p.text(PAD + headH / 2, 2.6 + headH / 2 + 1.3 * k, 10 * k, monogramOf(brand), { font: "B", white: true, align: "center" })
    }
    x += headH + 2
  }
  const brandW = W - PAD - textWidthMm(hero, heroPt, "B") - 3 - x
  const brandPt = fitSize(brand, brandW, 11 * k, 8.2, "B")
  const brandLines = wrapMm(brand, brandW, brandPt, "B", 2)
  const sub = d.outlet?.whatsapp ? `WA ${d.outlet.whatsapp}` : d.outlet ? "Gerai pengiriman" : "Pengiriman toko"
  const brandH = brandLines.length * brandPt * 0.4 + (brandLines.length === 1 ? T.small * 0.42 : 0)
  const brandY = 2.2 + (headH - brandH) / 2 + brandPt * 0.33
  brandLines.forEach((l, i) => p.text(x, brandY + i * brandPt * 0.4, brandPt, l, { font: "B" }))
  if (brandLines.length === 1) p.text(x, brandY + T.small * 0.45, T.small, sub)
  let y = 2.6 + headH + 1.6
  line(y)

  // 2. Courier, service, weight | resi
  y += 1.4
  const barX = 31
  const barW = W - barX
  const barH = 12 * k
  const resi = barcodeRight(p, d.awb, barX, y + 3.6, barW, barH)
  p.text(resi, y + 2.6, T.small, "Nomor Resi", { font: "B", align: "center" })
  const awbY = y + 3.6 + barH + 3.7 * (roomy ? 1.1 : 1)
  const awbPt = fitSize(groupAwb(d.awb), barW - 6, 11 * (roomy ? 1.1 : 1), 8, "M")
  const awbHalf = textWidthMm(groupAwb(d.awb), awbPt, "M") / 2
  const awbX = Math.min(resi, W - PAD - awbHalf)
  p.text(awbX, awbY, awbPt, groupAwb(d.awb), { font: "M", align: "center" })
  const mark = markOf(d)
  const leftW = 25
  const markH = 8 * k
  if (mark) p.vector(PAD, y + 0.4, leftW, markH, mark)
  else p.text(PAD, y + 5, fitSize(d.courierName.toUpperCase(), leftW, 12, 7, "B"), clampText(d.courierName.toUpperCase(), leftW, 7, "B"), { font: "B" })
  const svc = `${d.serviceName.toUpperCase()}${d.isCargo && !/KARGO|CARGO/i.test(d.serviceName) ? " KARGO" : ""}${d.isDangerousGoods ? " · DG" : ""}`
  const svcPt = fitSize(svc, leftW - 3, 9 * k, 6.4, "B")
  const pillH = 4.8 * k
  const pillY = awbY - T.small * 0.42 - pillH - 1.2
  p.rect(PAD, pillY, Math.min(leftW, textWidthMm(svc, svcPt, "B") + 3.6), pillH)
  p.text(PAD + 1.8, pillY + pillH / 2 + svcPt * 0.127, svcPt, clampText(svc, leftW - 3, svcPt, "B"), { font: "B", white: true })
  const weight = `Berat: ${kg(d.billableWeightGram)}`
  p.text(PAD, awbY, T.small, weight, { font: "B" })
  const dimsX = PAD + textWidthMm(weight, T.small, "B") + 1.2
  const room = awbX - awbHalf - 2 - dimsX
  const dims = d.dims ? `· ${d.dims}` : ""
  const dimsPt = fitSize(dims, room, T.small, 6.2, "R")
  if (dims && textWidthMm(dims, dimsPt) <= room) p.text(dimsX, awbY, dimsPt, dims)
  y = awbY + 1.8

  // 3. Destination: one line
  const area = splitArea(d.recipient.area)
  const short = (t: string) => t.replace(/\b(KOTA |KABUPATEN )?ADMINISTRASI /g, "").replace(/\bKABUPATEN /g, "KAB. ")
  const place = (area.bar.length ? area.bar.slice(0, 2) : [d.destinationFallback]).join(", ")
  const code = d.sortingCode ? ` (${d.sortingCode})` : ""
  const bar = `${short(place)}${code}`
  const destH = 7.2 * k
  const destPt = fitSize(bar, IW - 4, 12 * k, 7.4, "B")
  p.rect(PAD, y, IW, destH)
  p.text(W / 2, y + destH / 2 + destPt * 0.127, destPt, `${clampText(short(place), IW - 4 - textWidthMm(code, destPt, "B"), destPt, "B")}${code}`, { font: "B", white: true, align: "center" })
  y += destH
  if (d.cod) {
    const h = 5 * k
    const notice = "Sebelum Retur, Mohon Konfirmasi Dahulu ke Pengirim"
    p.strokeRect(PAD + 0.2, y + 1, IW - 0.4, h, 0.35)
    p.text(W / 2, y + 1 + h / 2 + T.text * 0.127, T.text, notice, { font: "B", align: "center" })
    y += 1 + h
  }

  // 4. From the bottom up: order id, note, contents
  const strip = roomy && d.outlet !== null
  const floor = strip ? 127 : (roomy ? 150 : 100) - PAD
  const invH = roomy ? 9.5 : 7
  const invY = floor - invH
  p.text(PAD, invY + invH / 2 - 0.6, T.small, `Order ID · Cetak ${d.printedAt}`)
  p.text(PAD, invY + invH / 2 + 3.2 * k, 10 * k, `INV ${d.inv.toUpperCase()}`, { font: "B" })
  barcodeRight(p, d.inv.toUpperCase(), 37, invY, 63, invH)
  const rowH = 4.5 * k
  /** One line, smaller before it is cut; `end` always stays. */
  const row = (at: number, label: string, text: string, end = "") => {
    line(at)
    const lw = textWidthMm(`${label}: `, T.text) + 1
    const pt = fitSize(squash(text) + end, IW - lw, T.text, 7.6, "B")
    p.text(PAD, at + 3.3 * k, T.text, `${label}:`)
    p.text(PAD + lw, at + 3.3 * k, pt, linesWithEnd(text, end, IW - lw, pt, 1)[0]!, { font: "B" })
  }
  const qty = d.quantity && d.quantity > 1 && !/\b\d+\s*pcs\b/i.test(d.content) ? ` (${d.quantity} pcs)` : ""
  const note = [d.insuranceIdr !== null ? `Asuransi ${idr(d.insuranceIdr)}` : null, d.deliveryInstruction, d.remark].filter(Boolean).join(" · ")
  let rowY = invY - 1.4
  line(rowY)
  if (note) {
    rowY -= rowH
    row(rowY, "CATATAN", note)
  }
  rowY -= rowH
  row(rowY, "ISI PAKET", d.content, qty)

  // 5. Between the two: Pengirim | Penerima
  const colX = 33
  const colW = W - PAD - colX
  const top = y + 3.9 * k
  const name = squash(d.recipient.name)
  const last = area.bar.length >= 3 ? area.bar.slice(2).join(", ") : ""
  const title = (t: string) => t.toLowerCase().replace(/(^|[\s.'(-])\p{L}/gu, (m) => m.toUpperCase()).replace(/\bDki\b/, "DKI").replace(/\bDi Y/, "DI Y")
  const areaRows = area.bar.length >= 2 ? [title(short(area.bar.slice(0, 2).join(", "))), title(last)].filter(Boolean) : []
  const street = [squash(d.recipient.street), area.kelurahan].filter(Boolean).join(", ")
  const fit = [1.12, 1.06, 1, 0.95, 0.9, 0.86].map((s) => {
    const pt = T.text * s
    const lead = pt * 0.43
    const areaLinesAll = areaRows.flatMap((r) => areaLines(r, colW, fitSize(r, colW, pt, pt * 0.8, "B"), 2).map((text) => ({ text, pt: fitSize(r, colW, pt, pt * 0.8, "B") })))
    const all = wrapMm(street, colW, pt, "R", 9)
    const n = Math.max(1, Math.min(all.length, Math.floor((rowY - 1.9 - top) / lead + 1e-6) - 2 - areaLinesAll.length))
    return { pt, lead, areaLinesAll, n, whole: n === all.length }
  })
  const f = fit.find((q) => q.whole) ?? fit.at(-1)!
  p.text(PAD, top, T.text, "Pengirim:")
  let sy = top
  for (const l of wrapMm(d.sender.name, colX - PAD - 2, T.text, "B", 3)) p.text(PAD, (sy += T.text * 0.45), T.text, l, { font: "B" })
  if (d.sender.phone) p.text(PAD, sy + T.text * 0.45, T.text, d.sender.phone)
  p.text(colX, top, T.text, "Penerima:")
  let ry = top
  const namePt = fitSize(name, colW, T.strong * 1.1, 7, "B")
  p.text(colX, (ry += T.strong * 0.45), namePt, clampText(name, colW, namePt, "B"), { font: "B" })
  p.text(colX, (ry += f.lead), f.pt, d.recipient.phone, { font: "B" })
  for (const l of wrapMm(street, colW, f.pt, "R", f.n)) p.text(colX, (ry += f.lead), f.pt, l)
  for (const l of f.areaLinesAll) p.text(colX, (ry += f.lead), l.pt, l.text, { font: "B" })

  if (strip) {
    const qr = 15
    const qrX = W - PAD - qr
    const qrY = 150 - PAD - qr
    line(qrY - 2.6)
    drawQr(p, fullUrl(d.trackingUrl), qrX, qrY, qr)
    p.text(PAD, qrY + 4.4, 9, "Lacak Paket", { font: "B" })
    let ty = qrY + 8.6
    for (const l of urlLines(d.trackingUrl, qrX - PAD - 3, 8).slice(0, 2)) {
      p.text(PAD, ty, 8, l)
      ty += 3.6
    }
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

function markOf(d: LabelData) {
  const key = courierMarkKey(d.courierCode) ?? courierMarkKey(d.courierName)
  return key ? COURIER_MARKS[key] : null
}
