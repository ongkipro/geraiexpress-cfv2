// 58 mm roll (visual 04 §2): label + `Struk Jujur` in exactly 32 columns per line. Text layout is pure so it can be
// snapshot-tested; `escpos.ts` turns it into printer bytes (barcode/QR via native ESC/POS commands).
import { groupAwb, kg, volumeMath, type LabelData } from "./model"

export const COLS = 32
/** The tear line between the parcel label and the sender's receipt (previews draw a scissors row for it). */
export const CUT_MARK = "------- Potong di sini -------"

/** One line of a roll print: plain text, or a native barcode/QR/cut instruction. */
export type RollLine = { text: string; bold?: boolean; invert?: boolean; center?: boolean } | { barcode: string } | { qr: string } | { cut: true }

const ascii = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/·/g, "-").replace(/[–—]/g, "-").replace(/×/g, "x").replace(/[^\x20-\x7e]/g, "")
export const center = (s: string) => {
  const t = ascii(s).slice(0, COLS)
  const left = Math.floor((COLS - t.length) / 2)
  return (" ".repeat(left) + t).padEnd(COLS)
}
export const pad = (s: string) => ascii(s).slice(0, COLS).padEnd(COLS)
/** `label ........ value` right-aligned value in 32 columns. */
export const kv = (k: string, v: string) => {
  const kk = ascii(k)
  const vv = ascii(v)
  const room = COLS - vv.length
  return (kk.slice(0, Math.max(0, room - 1)).padEnd(room) + vv).slice(0, COLS)
}
/** Money right-aligned with `Rp` in a fixed 12-char column (`Rp   24.000`). */
export const money = (k: string, n: number, neg = false) => kv(k, `${neg ? "-" : ""}Rp ${n.toLocaleString("id-ID").replace(/\u00a0/g, "")}`.padStart(12))
export const rule = () => "-".repeat(COLS)

/**
 * Word wrap to `room` columns, at most `lines` rows, unpadded (for a value that continues under its label). A word
 * longer than a row is split across rows, never cut; text past the last row ends that row with `...`.
 */
export function wrapWords(text: string, room: number, lines: number): string[] {
  const rows: string[] = []
  for (const word of ascii(text).replace(/\s+/g, " ").trim().split(" ")) {
    for (let w = word; w; ) {
      const last = rows[rows.length - 1]
      if (last !== undefined && last.length + 1 + w.length <= room) {
        rows[rows.length - 1] = `${last} ${w}`
        break
      }
      rows.push(w.slice(0, room))
      w = w.slice(room)
    }
  }
  if (rows.length > lines) {
    rows.length = lines
    rows[lines - 1] = `${rows[lines - 1]!.slice(0, room - 3).trimEnd()}...`
  }
  return rows
}

/** `wrapWords` over the full 32 columns, padded: text past `lines` rows ends in `...`, never cut without a mark. */
export const wrap32 = (s: string, lines = 3): string[] => wrapWords(s, COLS, lines).map(pad)

/** Splits a tracking URL so no line passes column 32 (visual 04 §1.4): host on line(s), `/lacak/<slug>` last. */
export function splitUrl(url: string): string[] {
  const i = url.indexOf("/")
  const host = i < 0 ? url : url.slice(0, i)
  const path = i < 0 ? "" : url.slice(i)
  const lines: string[] = []
  let h = host
  while (h.length > COLS) {
    const cut = Math.max(h.lastIndexOf(".", COLS - 1), h.lastIndexOf("-", COLS - 1))
    const at = cut > 0 ? cut + 1 : COLS
    lines.push(h.slice(0, at))
    h = h.slice(at)
  }
  lines.push(h)
  if (path) lines.push(path)
  return lines.map(center)
}

export function rollLines(d: LabelData): RollLine[] {
  const L: RollLine[] = []
  const t = (text: string, o: { bold?: boolean; invert?: boolean } = {}) => L.push({ text, ...o })
  // --- Parcel label ---
  // The gerai's own name leads the label (white-label: the parcel carries the gerai's brand, not the platform's), then
  // courier and service on one line (`JNE REG`).
  if (d.outlet?.name) for (const l of wrapWords(d.outlet.name.toUpperCase(), COLS, 3)) t(center(l), { bold: true })
  // KARGO and DG/BATERAI are hub-handling badges: they wrap to a second line rather than being cut off.
  const svcBadge = [d.serviceName, d.isCargo ? "KARGO" : null, d.isDangerousGoods ? "DG/BATERAI" : null].filter(Boolean).join(" - ")
  for (const l of wrapWords(`${d.courierName.toUpperCase()} ${svcBadge}`, COLS, 2)) t(center(l), { bold: true })
  L.push({ barcode: d.awb })
  t(center(groupAwb(d.awb)), { bold: true })
  t(center(d.sortingCode ?? d.destinationFallback), { bold: true, invert: true })
  if (d.cod) {
    t(center(`COD - TAGIH: Rp ${d.cod.collectIdr.toLocaleString("id-ID").replace(/\u00a0/g, "")}`), { bold: true, invert: true })
    t(center("*Dilarang buka sblm bayar kurir*"))
  } else t(center("NON-COD"), { bold: true })
  t(rule())
  t(pad("PENERIMA:"))
  // The roll has no fixed length: the longest allowed name (80), street with landmark (403), area and note (120) all fit.
  for (const l of wrap32(d.recipient.name.toUpperCase(), 3)) t(l, { bold: true })
  t(pad(d.recipient.phone))
  for (const l of wrap32(d.recipient.street, 16)) t(l)
  for (const l of wrap32(d.recipient.area.toUpperCase(), 4)) t(l)
  if (d.deliveryInstruction) for (const l of wrap32(`Catatan: ${d.deliveryInstruction}`, 5)) t(l)
  t(rule())
  t(pad("PENGIRIM:"))
  // Name on its own line(s), cut at words; the phone shares a line with INV, the area follows (visual 04 §2.1a, §4).
  for (const l of wrap32(d.sender.name, 2)) t(l)
  t(kv(d.sender.phone ?? d.sender.area ?? "", `INV: ${d.inv.toUpperCase()}`))
  if (d.sender.phone && d.sender.area) for (const l of wrap32(d.sender.area, 1)) t(l)
  t(rule())
  t(pad(`Berat : ${d.actualWeightGram.toLocaleString("id-ID")} g (Tagih: ${d.billableWeightGram.toLocaleString("id-ID")} g)`))
  t(pad(`Ukuran: ${d.dims ?? "-"} | Asuransi:${d.insuranceIdr === null ? "-" : d.insuranceIdr.toLocaleString("id-ID")}`))
  const qtySuffix = d.quantity && d.quantity > 1 ? ` (${d.quantity} pcs)` : ""
  {
    // The content wraps at words over as many rows as it needs (100 characters is at most five rows of 24), so no word
    // is lost; the quantity joins the last row or takes its own.
    const head = "Isi   : "
    const room = COLS - head.length
    const rows = wrapWords(d.content, room, 6)
    if (qtySuffix) {
      const last = rows[rows.length - 1] ?? ""
      if (last.length + qtySuffix.length <= room) rows[rows.length - 1] = last + qtySuffix
      else rows.push(qtySuffix.trim())
    }
    rows.forEach((r, k) => t(pad(`${k === 0 ? head : " ".repeat(head.length)}${r}`)))
  }
  if (d.remark) for (const l of wrap32(`*${d.remark}*`, 2)) t(l)
  // The recipient can follow the parcel on the gerai's own page. Never on a Dropship label (no outlet branding): the
  // address would name the gerai to the reseller's customer.
  if (d.outlet) {
    t(rule())
    t(center("Lacak paket ini:"))
    for (const l of splitUrl(d.trackingUrl)) t(l)
  }
  t(pad(""))
  t(center(CUT_MARK))
  t(pad(""))
  return [...L, ...receiptLines(d)]
}

/** `Struk Jujur` (sender receipt) alone: the lower half of the roll, also printed by itself as a proof reprint. */
export function receiptLines(d: LabelData): RollLine[] {
  const L: RollLine[] = []
  const t = (text: string, o: { bold?: boolean; invert?: boolean } = {}) => L.push({ text, ...o })
  const brand = d.outlet ?? { name: d.sender.name, whatsapp: d.sender.phone }
  for (const l of wrapWords(brand.name.toUpperCase(), COLS, 3)) t(center(l), { bold: true })
  if (brand.whatsapp) t(center(`WA: ${brand.whatsapp}`))
  t(center("STRUK BUKTI TERIMA KIRIMAN"))
  t(rule())
  t(kv("INV ID   :", d.inv.toUpperCase() + (d.stub.reprint ? " (ULANG)" : "")).replace(/:\s+/, ": ").padEnd(COLS))
  t(pad(`Tanggal  : ${d.issuedAt} WIB`))
  wrapWords(`${d.courierName} ${d.serviceName}`, COLS - 11, 2).forEach((r, k) => t(pad(`${k === 0 ? "Kurir    : " : " ".repeat(11)}${r}`)))
  t(pad(`No. Resi : ${d.awb}`))
  {
    // `Tujuan   : Rina K. (COBLONG 40132)` — shorten the name, never cut the area or the closing bracket. When the
    // first name does not fit beside the area, the area takes its own row(s).
    const area = ` (${ascii(d.destinationFallback)})`
    const parts = ascii(d.recipient.name).split(" ")
    const beside = COLS - 11 - area.length
    const own = (parts[0] ?? "").length > beside
    const room = own ? COLS - 11 : beside
    let name = ascii(d.recipient.name)
    if (name.length > room && parts.length > 1) name = `${parts[0]} ${parts[1]![0]}.`
    if (name.length > room) name = (parts[0] ?? name).slice(0, room)
    const rows = own ? [name, ...wrapWords(area, room, 2)] : [`${name}${area}`]
    rows.forEach((r, k) => t(pad(`${k === 0 ? "Tujuan   : " : " ".repeat(11)}${r}`)))
  }
  t(pad(`Berat    : ${d.actualWeightGram.toLocaleString("id-ID")} g`))
  const vol = volumeMath(d)
  if (vol) {
    t(pad(`Volume   : ${vol.formula}`))
    t(pad(`           = ${vol.result}`))
  }
  t(pad(`Tagih    : ${kg(d.billableWeightGram)}`))
  t(rule())
  const s = d.stub
  if (s.feeMode === "none") {
    t(money("Ongkos Kirim", s.shippingIdr))
    t(kv("Asuransi", d.insuranceIdr === null ? "-" : `Rp ${d.insuranceIdr.toLocaleString("id-ID")}`))
    if (s.packingIdr) t(money("Packing", s.packingIdr))
    if (s.serviceFeeIdr) t(money("Biaya Layanan Loket", s.serviceFeeIdr))
    if (s.promoIdr) t(money("Potongan Promo", s.promoIdr, true))
    t(rule())
    t(money("TOTAL", s.totalIdr), { bold: true })
  } else {
    const label = { buyer_bears_fee: "COD - Biaya dibayar penerima", sender_bears_fee: "COD - Biaya dari pengirim", cod_all_in: "COD all-in", dfod: "COD Ongkir", none: "" }[s.feeMode]
    t(pad(label))
    if (s.codGoodsIdr) t(money("Harga Barang", s.codGoodsIdr))
    // Every step between the goods price, the collected amount and the sender's share is named, so the lines add up.
    const collect = d.cod?.collectIdr ?? 0
    if (s.codGoodsIdr && collect > s.codGoodsIdr) t(money(s.feeMode === "sender_bears_fee" ? "Ongkos Kirim" : "Ongkir + Fee COD", collect - s.codGoodsIdr))
    t(money("Ditagih ke Penerima", collect))
    t(rule())
    if (s.packingIdr) t(money("Packing", s.packingIdr))
    if (s.serviceFeeIdr) t(money("Biaya Layanan Loket", s.serviceFeeIdr))
    if (s.promoIdr) t(money("Potongan Promo", s.promoIdr, true))
    t(money("Dibayar di Loket", s.totalIdr), { bold: true })
  }
  const pay = s.payment
  if (pay.status === "paid") {
    const m = { qris: "QRIS GERAI", tunai: "TUNAI", transfer: "TRANSFER", deposit: "DEPOSIT" }[pay.method]
    t(money(`LUNAS - ${m}`, pay.method === "tunai" && pay.cashIdr ? pay.cashIdr : s.totalIdr), { bold: true })
    if (pay.method === "tunai" && pay.changeIdr !== null) t(money("Kembali", pay.changeIdr))
  } else if (pay.status === "unpaid") t(center(`BELUM DIBAYAR Rp ${s.totalIdr.toLocaleString("id-ID").replace(/\u00a0/g, "")}`), { bold: true, invert: true })
  if (s.senderPayableIdr !== null && s.feeMode !== "none" && s.feeMode !== "dfod") {
    t(rule())
    const cut = s.codGoodsIdr === null ? 0 : s.codGoodsIdr - s.senderPayableIdr
    if (cut > 0) t(money(s.feeMode === "sender_bears_fee" ? "Potongan Fee COD" : "Ongkir + Fee COD", cut, true))
    t(money("Hak COD Pengirim", s.senderPayableIdr), { bold: true })
    t(pad("Cair setelah paket diterima"))
  }
  t(rule())
  t(center("Lacak & struk digital:"))
  for (const l of splitUrl(d.trackingUrl)) t(l)
  L.push({ qr: /^https?:\/\//i.test(d.trackingUrl) ? d.trackingUrl : `https://${d.trackingUrl}` })
  t(center("Simpan struk ini sbg bukti sah"))
  L.push({ cut: true })
  return L
}

/** Text-only view (snapshots and the preview): barcode/QR rendered as placeholders. */
export function rollText(d: LabelData, lines: RollLine[] = rollLines(d)): string[] {
  return lines.map((l) => ("text" in l ? l.text : "barcode" in l ? center(`[BARCODE ${l.barcode}]`) : "qr" in l ? center("[QR]") : center("")))
}
