import { wibDay } from "@gx/domain/period"
import { courierLabel } from "../../../lib/status"
import { COND_LABEL } from "./condition"

// The dates of a return waiting at the gerai, and the WhatsApp text that asks its sender to come (spec 04 §2). No React, no network.
/** `20 Des, 10.00 WIB`. */
export const when = (ms: number) => `${new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)} WIB`
export const day = (ms: number) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(ms)

/** The storage date is over (`today` = the WIB day). The parcel still waits at the gerai: only the words change. */
export const isPastStorage = (deadline: number, today: string) => wibDay(deadline) < today

export function pickupMessage(r: { slug: string; awb_number: string | null; courier_code: string; condition: string; storage_deadline_at: number }, name: string, code: string, today: string): string {
  const take = isPastStorage(r.storage_deadline_at, today) ? "Segera ambil" : `Ambil paling lambat ${day(r.storage_deadline_at)}`
  return `Halo ${name}, paket retur ${courierLabel(r.courier_code)} resi ${r.awb_number} (INV ${r.slug.toUpperCase()}) sudah tiba di gerai dalam kondisi ${COND_LABEL[r.condition]?.toLowerCase() ?? r.condition}. ${take} dengan menyebutkan Kode Ambil: ${code}. Jangan bagikan kode ini ke orang lain.`
}
