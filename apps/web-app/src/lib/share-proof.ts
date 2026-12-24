import { normalizePhone08, waNumber } from "@gx/domain/contacts"
import type { MaskPreset } from "@gx/domain/masking"
import { courierLabel } from "./status"

export interface ShareProof {
  slug: string
  /** The courier itself, not the service name on the quote card (`J&T ECO`): both screens must send the same text. */
  courierCode: string
  awb: string
  /** Billed at the counter; null = unknown (the line is left out). */
  dueIdr: number | null
  /** `shipments.counter_payment_status`. */
  paymentStatus: string
  preset: MaskPreset
  /** Used for `standar_gerai` only. */
  senderPhone: string | null
  miniSiteHost: string
}

const PAYMENT: Record<string, string> = { paid: "tercatat lunas", unpaid: "belum dibayar" }
const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`

/**
 * `Kirim Bukti via WA` (spec 03 §3.2): a wa.me link with a fixed text. It names nobody. A masked INV gets no phone
 * number, so the operator picks the chat (ADR-0005: the true sender is shown only through `Lihat Pengirim Asli`). The
 * gerai's web address names the gerai, so only the two presets that always print the gerai carry the tracking link.
 */
export function shareProofUrl(p: ShareProof): string {
  const inv = p.slug.toUpperCase()
  const showsOutlet = p.preset === "standar_gerai" || p.preset === "full_nama_gerai"
  const status = PAYMENT[p.paymentStatus]
  const text = [
    `Bukti kiriman INV ${inv}`,
    `Ekspedisi: ${courierLabel(p.courierCode)}`,
    `Resi: ${p.awb}`,
    p.dueIdr ? `Tagihan di loket: ${rupiah(p.dueIdr)}${status ? ` (${status})` : ""}` : null,
    showsOutlet ? `Lacak paket: https://${p.miniSiteHost}/lacak?q=${inv}` : "Lacak paket dengan nomor resi di situs ekspedisi.",
  ].filter(Boolean).join("\n")
  const phone = p.preset === "standar_gerai" ? normalizePhone08(p.senderPhone) : null
  return `https://wa.me/${phone ? waNumber(phone) : ""}?text=${encodeURIComponent(text)}`
}
