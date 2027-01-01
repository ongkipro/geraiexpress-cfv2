// Everything a label or receipt prints, already resolved by the server (masking applied, amounts integer IDR).
// The renderers never decide what to show; they only lay it out (visual 04).
export type LabelFormat = "label_10x15_with_stub" | "label_10x10" | "label_10x15" | "roll_58mm"
export const FORMAT_LABEL: Record<LabelFormat, string> = {
  label_10x15_with_stub: "10×15 · Paket + Bukti",
  label_10x10: "10×10 · Paket saja",
  label_10x15: "10×15 · Paket saja",
  roll_58mm: "Roll 58 mm · Label + Struk",
}
export const FORMAT_SIZE_MM: Record<Exclude<LabelFormat, "roll_58mm">, { w: number; h: number }> = {
  label_10x15_with_stub: { w: 100, h: 150 },
  label_10x10: { w: 100, h: 100 },
  label_10x15: { w: 100, h: 150 },
}

export interface LabelData {
  inv: string // 7-char slug, lower case
  courierCode?: string | null
  courierName: string
  serviceName: string
  awb: string
  printedAt: string // "14/11 14:22"
  /** When the gerai issued the parcel; the date of the sender's receipt, also on a later reprint. */
  issuedAt: string // "14/11/2026 14:22"
  sortingCode: string | null
  destinationFallback: string // "COBLONG 40132" when no sorting code
  cod: { collectIdr: number } | null
  recipient: { name: string; phone: string; street: string; area: string }
  sender: { name: string; phone: string | null; area: string | null }
  outlet: { name: string; whatsapp: string | null; logoDataUrl?: string | null; logoJpeg?: Uint8Array | null } | null // null = no outlet branding (Dropship)
  content: string
  /** Number of items/pieces in the parcel (default 1). */
  quantity?: number
  /** Courier delivery note (e.g. "Titip pos satpam"). */
  deliveryInstruction?: string | null
  /** True for cargo services (prints a high-contrast KARGO badge for hub sorting). */
  isCargo?: boolean
  /** True when the parcel contains batteries/dangerous goods (prints a DG warning badge). */
  isDangerousGoods?: boolean
  actualWeightGram: number
  billableWeightGram: number
  dims: string | null // "30×20×15 cm"
  /** Volumetric weight of `dims` at the divisor frozen in the quote; absent/null = not known, never recomputed here. */
  volumetric?: { divisor: number; gram: number } | null
  insuranceIdr: number | null
  remark: string // unboxing remark, may be ""
  trackingUrl: string // "berkahjaya.geraimitra.com/lacak/8k4m2p7"
  showShippingFee: boolean
  stub: {
    shippingIdr: number
    packingIdr: number
    /** `Biaya Layanan Loket` (0 = none); printed so the lines add up to TOTAL. */
    serviceFeeIdr?: number
    promoIdr: number
    totalIdr: number
    // `deposit` is retired; it stays so a receipt recorded before the removal still prints.
    payment: { status: "paid"; method: "qris" | "tunai" | "transfer" | "deposit"; cashIdr: number | null; changeIdr: number | null } | { status: "unpaid" | "not_required" }
    codGoodsIdr: number | null
    senderPayableIdr: number | null
    feeMode: "none" | "buyer_bears_fee" | "sender_bears_fee" | "cod_all_in" | "dfod"
    reprint: boolean
  }
}

export const idr = (n: number) => `Rp ${n.toLocaleString("id-ID")}`.replace(/\u00a0/g, " ")
export const groupAwb = (awb: string) => awb.replace(/(.{4})(?=.)/g, "$1 ")
export const kg = (g: number) => `${(g / 1000).toLocaleString("id-ID", { maximumFractionDigits: 3 })} kg`
/** Volumetric math as two parts (`30×20×15 / 6000`, `1,5 kg`), or null without dimensions or a frozen divisor. */
export const volumeMath = (d: Pick<LabelData, "dims" | "volumetric">): { formula: string; result: string } | null =>
  d.dims && d.volumetric ? { formula: `${d.dims.replace(/ cm$/, "")} / ${d.volumetric.divisor}`, result: kg(d.volumetric.gram) } : null
export const grams = (g: number) => `${g.toLocaleString("id-ID")} g`

export interface ChargeRow {
  label: string
  /** null = unknown (printed as `-`), never 0. */
  idr: number | null
  minus?: boolean
  strong?: boolean
}
const PAY_METHOD = { qris: "QRIS GERAI", tunai: "TUNAI", transfer: "TRANSFER", deposit: "DEPOSIT" } as const
/**
 * What the sender's receipt lists, for the 58 mm roll and the 100 mm stub alike: `parcel` is what the recipient pays on
 * COD (empty on Non-COD), `counter` what the sender owes at the counter, `payout` the sender's share of the COD money.
 */
export function chargeRows(d: LabelData): { parcel: ChargeRow[]; counter: ChargeRow[]; payout: ChargeRow[] } {
  const s = d.stub
  const extras: ChargeRow[] = [
    ...(s.packingIdr ? [{ label: "Packing", idr: s.packingIdr }] : []),
    ...(s.serviceFeeIdr ? [{ label: "Biaya Layanan Loket", idr: s.serviceFeeIdr }] : []),
    ...(s.promoIdr ? [{ label: "Potongan Promo", idr: s.promoIdr, minus: true }] : []),
  ]
  if (s.feeMode === "none")
    return { parcel: [], counter: [{ label: "Ongkos Kirim", idr: s.shippingIdr }, { label: "Asuransi", idr: d.insuranceIdr }, ...extras, { label: "TOTAL", idr: s.totalIdr, strong: true }], payout: [] }
  // Every step between the goods price, the collected amount and the sender's share is named, so the lines add up.
  const collect = d.cod?.collectIdr ?? 0
  const goods = s.codGoodsIdr
  const cut = goods === null || s.senderPayableIdr === null ? 0 : goods - s.senderPayableIdr
  return {
    parcel: [
      ...(goods ? [{ label: "Harga Barang", idr: goods }] : []),
      ...(goods && collect > goods ? [{ label: s.feeMode === "sender_bears_fee" ? "Ongkos Kirim" : "Ongkir + Fee COD", idr: collect - goods }] : []),
      { label: "Ditagih ke Penerima", idr: collect },
    ],
    counter: [...extras, { label: s.payment.status === "unpaid" ? "Bayar di Loket" : "Dibayar di Loket", idr: s.totalIdr, strong: true }],
    payout:
      s.senderPayableIdr === null || s.feeMode === "dfod"
        ? []
        : [
            ...(cut > 0 ? [{ label: s.feeMode === "sender_bears_fee" ? "Potongan Fee COD" : "Ongkir + Fee COD", idr: cut, minus: true }] : []),
            { label: "Hak COD Pengirim", idr: s.senderPayableIdr, strong: true },
          ],
  }
}
/** `LUNAS - TUNAI` and, for cash with change, what was handed over and given back. */
export function paidRows(d: LabelData): ChargeRow[] {
  const p = d.stub.payment
  if (p.status !== "paid") return []
  const change = p.method === "tunai" && p.cashIdr && p.changeIdr ? [{ label: "Uang Diterima", idr: p.cashIdr }, { label: "Kembali", idr: p.changeIdr }] : []
  return [{ label: `LUNAS - ${PAY_METHOD[p.method]}`, idr: d.stub.totalIdr, strong: true }, ...change]
}

const capitals = (t: string) => t.toLowerCase().replace(/(^|[\s.'(-])\p{L}/gu, (m) => m.toUpperCase())

/**
 * `Kelurahan, Kecamatan, Kota, Provinsi <postcode>` as the label prints it: the kelurahan closes the street, the rest is
 * the black bar. An area with fewer than three parts goes to the bar as it is.
 */
export function splitArea(area: string): { kelurahan: string | null; bar: string[] } {
  const parts = area.replace(/\s+/g, " ").split(",").map((x) => x.trim()).filter(Boolean)
  if (parts.length < 3) return { kelurahan: null, bar: parts.map((x) => x.toUpperCase()) }
  const kel = parts[0]!.replace(/^kel(urahan)?(\.\s*|\s+)/i, "")
  return { kelurahan: `Kel. ${kel === kel.toUpperCase() ? capitals(kel) : kel}`, bar: [`Kec. ${parts[1]!.replace(/^kec(amatan)?(\.\s*|\s+)/i, "")}`, ...parts.slice(2)].map((x) => x.toUpperCase()) }
}
