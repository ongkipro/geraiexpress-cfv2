// Builds `LabelData` from an issued shipment's immutable snapshots (TASK-306, visual 04): masking is already resolved
// in `mask_snapshot_json`, amounts come from the shipment projection, and the last receipt gives the payment line.
import type { LabelData } from "@gx/thermal-print"
import { billedGram, volumetricWeightGram } from "@gx/domain/weight"

type Row = Record<string, SqlStorageValue>
const courierNames: Record<string, string> = { JNE: "JNE", SiCepat: "SiCepat", Sap: "SAP Express", iDexpress: "iDexpress", JT: "J&T Express", lion: "Lion Parcel", anteraja: "Anteraja", pos: "Pos Indonesia", spx: "SPX Express" }
const serviceNames: Record<string, string> = {
  JT: "EZ (Reguler)",
  JTEco: "ECO",
  JTCargo: "Cargo",
  JNE: "REG",
  JNEJTR: "JTR Cargo",
  SiCepat: "REG",
  SiCepatGokil: "GOKIL Cargo",
  Sap: "Reguler",
  SapLite: "Lite",
  lion: "REGPACK",
  anteraja: "Reguler",
  iDexpress: "Reguler",
  iDexpressCargo: "Cargo",
  pos: "Reguler",
  spx: "Reguler",
}
const shortArea = (area: string | null | undefined): string | null => {
  if (!area) return null
  const parts = area.split(",").map((x) => x.trim()).filter(Boolean)
  return (parts.length >= 3 ? parts.slice(1, 3) : parts.slice(-2)).join(", ") || null
}

/** Kecamatan (second part of `kelurahan, kecamatan, kota, provinsi`) and postcode in 20 characters; the postcode is never cut. */
const sortingArea = (area: string, postal: string) => {
  const parts = area.split(",").map((x) => x.trim())
  const zip = postal && ` ${postal}`
  return `${(parts.length >= 3 ? parts[1]! : parts[0]!).toUpperCase().slice(0, 20 - zip.length).trimEnd()}${zip}`.trim() || "—"
}

/** `KEC. COBLONG · KOTA BANDUNG · JAWA BARAT 40132` from `kelurahan, kecamatan, kota, provinsi`; a shorter area as it is. */
export const barLine = (area: string, postal: string) => {
  const parts = area.split(",").map((x) => x.trim()).filter(Boolean)
  const shown = parts.length >= 3 ? parts.slice(1) : parts
  if (parts.length >= 3 && !/^kec/i.test(shown[0]!)) shown[0] = `Kec. ${shown[0]}`
  const text = shown.join(" · ")
  return (postal && !text.endsWith(postal) ? `${text} ${postal}`.trim() : text).toUpperCase()
}

const wibStamp = (ms: number, year = false) => {
  const d = new Date(ms + 7 * 3600_000)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}${year ? `/${d.getUTCFullYear()}` : ""} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}
const parse = <T>(s: SqlStorageValue | undefined): T | null => {
  if (typeof s !== "string" || !s) return null
  try {
    return JSON.parse(s) as T
  } catch {
    return null
  }
}

export function labelDataFrom(s: Row, opts: { quote: Row | null; lastPayment: Row | null; remark: string; trackingHost: string; now: number; reprint: boolean }): LabelData | null {
  if (typeof s.awb_number !== "string" || !s.awb_number) return null // label printable only with an AWB
  const mask = parse<{ sender: { name: string; phone: string | null }; recipientPhonePrinted: string; showOutletBranding: boolean; showShippingFee: boolean }>(s.mask_snapshot_json)
  const rec = parse<{ name: string; phone: string; street: string; note?: string | null; area: string | null; postal?: string | null }>(s.true_recipient_json)
  const pick = parse<{ name: string | null; phone: string | null; area: string | null }>(s.pickup_snapshot_json)
  if (!mask || !rec) return null
  const slug = String(s.slug)
  const feeMode = (String(s.cod_fee_mode ?? "none") as LabelData["stub"]["feeMode"]) ?? "none"
  const cod = feeMode !== "none"
  const area = rec.area ?? ""
  const postal = rec.postal ?? "" // INVs issued before it was stored have none
  const pay = opts.lastPayment
  const status = String(s.counter_payment_status)
  const payment: LabelData["stub"]["payment"] =
    status === "paid" && pay
      ? { status: "paid", method: String(pay.method) as "qris", cashIdr: (pay.cash_received_idr as number | null) ?? null, changeIdr: (pay.change_idr as number | null) ?? null }
      : status === "paid"
        ? { status: "paid", method: (String(s.counter_payment_method ?? "qris") as "qris"), cashIdr: null, changeIdr: null }
        : status === "unpaid"
          ? { status: "unpaid" }
          : { status: "not_required" }
  const dims = opts.quote && opts.quote.length_cm ? `${opts.quote.length_cm}×${opts.quote.width_cm}×${opts.quote.height_cm} cm` : null
  // The divisor frozen with the quote, never the courier's current one; the billed weight stays the frozen value.
  const divisor = Number(opts.quote?.volumetric_divisor)
  const volumetric =
    dims && (divisor === 6000 || divisor === 4000)
      ? { divisor, gram: volumetricWeightGram({ lengthCm: Number(opts.quote!.length_cm), widthCm: Number(opts.quote!.width_cm), heightCm: Number(opts.quote!.height_cm) }, divisor) }
      : null
  const svcCode = String(s.service_code ?? s.courier_code)
  const isCargo = opts.quote?.service_class === "cargo" || /cargo|jtr|gokil/i.test(svcCode)
  const isDangerousGoods = Number(opts.quote?.is_dangerous_goods ?? 0) === 1
  const qty = Number(s.item_quantity ?? 1)
  const instruction = typeof s.delivery_instruction === "string" && s.delivery_instruction.trim() ? s.delivery_instruction.trim() : null
  return {
    inv: slug,
    courierCode: String(s.courier_code ?? ""),
    courierName: courierNames[String(s.courier_code)] ?? String(s.courier_code),
    serviceName: serviceNames[svcCode] ?? svcCode.replace(/Cargo$/, " Cargo"),
    awb: s.awb_number,
    printedAt: wibStamp(opts.now),
    issuedAt: wibStamp(Number(s.issued_at ?? s.created_at), true),
    sortingCode: typeof s.sorting_code === "string" && s.sorting_code ? s.sorting_code : null,
    destinationFallback: sortingArea(area, postal),
    destinationLine: barLine(area, postal),
    cod: cod ? { collectIdr: Number(s.cod_collection_total_idr) } : null,
    recipient: { name: rec.name, phone: mask.recipientPhonePrinted, street: [rec.street, rec.note].filter(Boolean).join(" · "), area: [area, postal].filter(Boolean).join(" ") },
    sender: { name: mask.sender.name, phone: mask.sender.phone, area: mask.showOutletBranding ? shortArea(pick?.area) : null },
    outlet: mask.showOutletBranding && pick?.name ? { name: pick.name, whatsapp: pick.phone } : null,
    content: String(s.content_declaration_text ?? ""),
    quantity: Number.isSafeInteger(qty) && qty > 1 ? qty : 1,
    deliveryInstruction: instruction,
    isCargo,
    isDangerousGoods,
    actualWeightGram: Number(s.actual_weight_gram ?? 1000),
    // `Tagih` is the weight the order was made with, not the raw one (PRICE-03).
    billableWeightGram: billedGram({ provider_weight_kg_text: opts.quote?.provider_weight_kg_text, billable_weight_gram: Number(s.billable_weight_gram ?? 1000) }),
    dims,
    volumetric,
    insuranceIdr: (s.insurance_fee_idr as number | null) ?? null,
    remark: opts.remark,
    trackingUrl: `${opts.trackingHost}/lacak/${slug}`,
    showShippingFee: mask.showShippingFee,
    stub: {
      shippingIdr: Number(s.publish_shipping_idr ?? 0),
      packingIdr: Number(s.packing_addon_idr ?? 0),
      serviceFeeIdr: Number(s.counter_service_fee_idr ?? 0),
      promoIdr: Number(s.promo_discount_idr ?? 0),
      totalIdr: Number(s.counter_due_idr ?? 0),
      payment,
      codGoodsIdr: cod && Number(s.cod_goods_amount_idr) > 0 ? Number(s.cod_goods_amount_idr) : null,
      senderPayableIdr: cod ? Number(s.sender_cod_payable_idr) : null,
      feeMode,
      reprint: opts.reprint,
    },
  }
}
