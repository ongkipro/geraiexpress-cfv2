import { isHubScan } from "@gx/domain/status"
import type { ShipmentEvent } from "./types"

const FINAL = ["delivered", "undelivery_hold", "lost", "rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender"]

/**
 * When each step (`Dibuat & Resi`, `Pickup Kurir`, `Dalam Perjalanan`, the last one) was reached. A finished step shows
 * when it ended, the current one (`cur`) when it began, and the last one when the shown `status` was first recorded, not an
 * earlier failed delivery or the start of the return. null = the history does not say. Events are newest first.
 */
export function stepTimes(events: ShipmentEvent[], createdAt: number | null, cur: number, status: string): Array<number | null> {
  const first = (keys: string[], or: (e: ShipmentEvent) => boolean = () => false) => {
    const hit = events.filter((e) => (e.mapped_status ? keys.includes(e.mapped_status) : or(e))).at(-1)
    return hit ? Number(hit.event_at) : null
  }
  const ended = first(FINAL)
  // A hub scan has no mapped status but is on the way too, until the first result: after it the words mean the way back.
  const moving = first(["in_transit"], (e) => isHubScan(e.raw_category) && (ended === null || Number(e.event_at) <= ended))
  // Custody recorded at the gerai carries its status in `raw_category`.
  const last = events.filter((e) => (e.mapped_status ?? e.raw_category) === status).at(-1)
  // The gerai's own handover has no mapped status; one that was taken back does not count.
  const desk = events.find((e) => e.raw_category === "handed_to_courier" || e.raw_category === "handover_undone")
  const handed = desk?.raw_category === "handed_to_courier" ? Number(desk.event_at) : null
  const pickedUp = moving !== null && handed !== null ? Math.min(moving, handed) : (moving ?? handed)
  return [createdAt, cur > 1 ? pickedUp : first(["ready_for_pickup"]), cur > 2 ? ended : moving, cur > 2 && last ? Number(last.event_at) : null]
}

export interface FinalStep { label: string; note: string; state: string; tone: "danger" | "neutral" | null }
/**
 * The last step by the shown status; `tone: null` = an ordinary step (delivered, or not there yet). `returnFinished`: the
 * courier says the return is over although the status still reads as under way.
 */
export function finalStep(status: string, returnElsewhere = false, returnFinished = false): FinalStep {
  const retur = (note: string, over: Partial<FinalStep> = {}): FinalStep => ({ label: "Retur", state: "Retur", tone: "danger", note: returnElsewhere ? "Retur paket ini dikirim ke alamat retur terpisah, bukan ke gerai." : note, ...over })
  switch (status) {
    case "rts_in_transit": return retur(returnFinished ? "Terima paket di Meja Retur." : "Paket sedang kembali ke gerai.")
    case "provider_returned": return retur("Terima paket di Meja Retur.")
    case "rts_at_gerai": return retur("Paket di gerai, menunggu diambil pengirim.")
    case "rts_returned_to_sender": return retur("Paket sudah diambil pengirim.", { state: "Selesai", tone: "neutral" })
    case "lost": return { label: "Hilang", state: "Perlu ditangani", tone: "danger", note: "Kurir melaporkan paket hilang. Ajukan klaim di Kendala & Klaim." }
    case "undelivery_hold": return { label: "Kendala Antar", state: "Perlu ditangani", tone: "danger", note: "Kurir belum berhasil mengantar; pantau di Kendala & Klaim." }
    default: return { label: "Terkirim", state: "", tone: null, note: "Paket diterima di alamat penerima." }
  }
}
