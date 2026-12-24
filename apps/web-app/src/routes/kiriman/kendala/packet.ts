import { claimKindLabel, courierLabel } from "../../../lib/status"

/** `GET /claims/:id/packet` (spec 04 §3.2). It carries no sender, so a masked parcel stays masked. */
export interface ClaimPacket {
  slug: string
  kind: string
  deadline_at: number | null
  note: string | null
  awb_number: string
  courier_code: string
  mengantar_order_code: string | null
  actual_weight_gram: number | null
  billable_weight_gram: number | null
  content_declaration_text: string | null
  cod_goods_amount_idr: number | null
  issued_at: number | null
  /** Signed links, valid for 10 minutes. */
  evidence: string[]
}

const UNKNOWN = "tidak tercatat"
const day = (ms: number | null) => (ms === null ? UNKNOWN : new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" }).format(ms))
const gram = (g: number | null) => (g === null ? UNKNOWN : `${g.toLocaleString("id-ID")} gram`)

/** The claim as text for a Mengantar claim ticket. An unknown value says so; it is never shown as zero. */
export function claimText(p: ClaimPacket): string {
  const cod = p.cod_goods_amount_idr
  return [
    `Klaim paket ${claimKindLabel(p.kind)}`,
    `Nomor resi: ${p.awb_number}`,
    `Ekspedisi: ${courierLabel(p.courier_code)}`,
    ...(p.mengantar_order_code ? [`Kode pesanan Mengantar: ${p.mengantar_order_code}`] : []),
    `Nomor INV gerai: ${p.slug.toUpperCase()}`,
    `Tanggal resi terbit: ${day(p.issued_at)}`,
    `Isi paket: ${p.content_declaration_text || UNKNOWN}`,
    `Berat di loket: ${gram(p.actual_weight_gram)}`,
    `Berat ditagih: ${gram(p.billable_weight_gram)}`,
    `Nilai barang COD: ${cod === null ? UNKNOWN : cod === 0 ? "tidak ada" : `Rp ${cod.toLocaleString("id-ID")}`}`,
    `Batas pengajuan klaim: ${p.deadline_at === null ? "tidak diketahui" : day(p.deadline_at)}`,
    ...(p.note ? [`Keterangan: ${p.note}`] : []),
    `Foto bukti: ${p.evidence.length ? `${p.evidence.length} lampiran, dikirim bersama pesan ini` : "belum ada"}`,
  ].join("\n")
}
