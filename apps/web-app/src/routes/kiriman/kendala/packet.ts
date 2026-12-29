import { claimKindLabel, courierLabel } from "../../../lib/status"

/** `GET /claims/:id/packet` (spec 04 §3.2). It carries no sender, so a masked parcel stays masked. */
export interface ClaimPacket {
  slug: string
  kind: string
  status: string
  deadline_at: number | null
  note: string | null
  awb_number: string
  courier_code: string
  mengantar_order_code: string | null
  actual_weight_gram: number | null
  billable_weight_gram: number | null
  content_declaration_text: string | null
  cod_goods_amount_idr: number | null
  /** `none`, `dfod` (COD Ongkir) or a COD goods mode. */
  cod_fee_mode: string | null
  /** What the courier collects from the receiver. */
  cod_collection_total_idr: number | null
  /** Goods value given at the counter; 0 = none was given. */
  declared_value_idr: number | null
  issued_at: number | null
  /** Signed links, valid for 10 minutes. */
  evidence: string[]
}

const UNKNOWN = "tidak tercatat"
const day = (ms: number | null) => (ms === null ? UNKNOWN : new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" }).format(ms))
const rp = (n: number | null) => (n === null ? UNKNOWN : `Rp ${n.toLocaleString("id-ID")}`)
const gram = (g: number | null) => (g === null ? UNKNOWN : `${g.toLocaleString("id-ID")} gram`)

const photoLine = (photos: number) => `Foto bukti: ${photos ? `${photos} lampiran, dikirim bersama pesan ini` : "belum ada"}`
/** The same claim text (its last line names the photos) for the number of photos that are really attached. */
export const withPhotos = (text: string, photos: number) => [...text.split("\n").slice(0, -1), photoLine(photos)].join("\n")

/** What a claim ticket starts with: a lost parcel never arrived; a damaged or incomplete one did. The owner can change it. */
export const receivedFor = (kind: string): "received" | "not_received" => (kind === "hilang" ? "not_received" : "received")

/**
 * The owner can turn this claim into a ticket: it was never sent, or its deadline passed here (Mengantar accepts it with a
 * warning), and the INV has no damaged/lost ticket yet.
 */
export const canPrepare = (p: Pick<ClaimPacket, "status">, owner: boolean, ticketTypes: string[]) => owner && (p.status === "draft" || p.status === "expired") && !ticketTypes.includes("damaged")

/**
 * Certainly late: Mengantar still takes the claim, with a warning. A draft past its shown date is only perhaps late
 * (its last WIB day, working days, J&T missing goods, a JNE return), because the server expires every other one.
 */
export const isLateClaim = (p: Pick<ClaimPacket, "status">) => p.status === "expired"

/** Mengantar pays the COD nominal or the declared value, so the claim names both when there are two. */
function valueLines(p: ClaimPacket): string[] {
  const mode = p.cod_fee_mode ?? "none"
  if (mode === "none") return [`Nilai barang: ${p.declared_value_idr === 0 ? "tidak diisi saat resi dibuat" : rp(p.declared_value_idr)}`]
  if (mode === "dfod") return [`Nilai COD: ${rp(p.cod_collection_total_idr)} (ongkir saja)`]
  return [`Nilai barang: ${rp(p.cod_goods_amount_idr)}`, `Nilai COD: ${rp(p.cod_collection_total_idr)}`]
}

/** The claim as text for a Mengantar claim ticket. An unknown value says so; it is never shown as zero. */
export function claimText(p: ClaimPacket, now: number = Date.now()): string {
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
    ...valueLines(p),
    // Never tell Mengantar that a claim which may still be on time is late.
    `Batas pengajuan klaim: ${p.deadline_at === null ? "tidak diketahui" : `${day(p.deadline_at)}${p.status === "draft" && p.deadline_at <= now ? " (perkiraan)" : ""}`}`,
    ...(p.kind === "rusak" ? ["Video unboxing: dilampirkan pada tiket"] : []),
    ...(p.note ? [`Keterangan: ${p.note}`] : []),
    photoLine(p.evidence.length),
  ].join("\n")
}

/** Weight appeal as a message for Mengantar Live Chat (spec 04 §3.3). No amounts, so a Kasir may copy it for the owner. */
export function appealText(r: { awb: string | null; courier: string; actual_weight_gram: number | null; billable_weight_gram: number | null }): string {
  return [
    "Halo Tim Mengantar, saya ingin mengajukan banding selisih berat.",
    `Nomor resi: ${r.awb ?? UNKNOWN}`,
    `Ekspedisi: ${courierLabel(r.courier)}`,
    `Berat saat ditimbang di gerai: ${gram(r.actual_weight_gram)}`,
    `Berat yang dipakai saat pesanan dibuat: ${gram(r.billable_weight_gram)}`,
    "Bersama pesan ini saya kirim foto paket di atas timbangan dan/atau foto label pengiriman. Mohon dibantu periksa berat yang ditagihkan ekspedisi.",
  ].join("\n")
}
