import { statusLabel } from "../../../lib/status"
import type { SyncState } from "../../tiket/model"
import { STATE_LABEL } from "../detail/types"

// What a `Kendala & Klaim` row says about its INV, and the ticket notice above the list (spec 04 §3). No React, no network.
export type Bucket = "tidak_bergerak" | "gagal_antar" | "selisih_berat" | "bisa_klaim" | "bertentangan" | "perlu_tindakan"

/** `10 Des, 09.00 WIB`. */
export const when = (ms: number | null) => (ms ? `${new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)} WIB` : "—")

/** A refused or still uncertain INV: its state is why it is in `Perlu Tindakan`, so it stands in place of the last scan. */
export const stateText = (bucket: Bucket, dispatchState: string | undefined): string | null =>
  bucket === "perlu_tindakan" && dispatchState && ["failed", "reconciliation_needed", "cancel_unknown"].includes(dispatchState) ? STATE_LABEL[dispatchState]! : null

const BAND: Record<string, string> = { "48j-4h": "48 jam–4 hari", "5-14h": "5–14 hari", "15-30h": "15–30 hari", ">30h": "> 30 hari" }
/** When the parcel last moved. How long it stands still is said only in the list about that: elsewhere it may have arrived. */
export function movedText(bucket: Bucket, r: { handed_over_at?: number | null; last_scan_at: number | null; band: string | null }): string {
  const moved = r.handed_over_at ? `Diserahkan ke kurir ${when(r.handed_over_at)}` : `Pindai terakhir ${when(r.last_scan_at)}`
  return bucket === "tidak_bergerak" && r.band ? `${moved} · tidak bergerak ${BAND[r.band] ?? r.band}` : moved
}

/** `Status Bertentangan`: the two statuses that contradict each other. */
export const conflictText = (r: { status: string; provider_status: string | null }) => `Mengantar: ${statusLabel(r.provider_status)} · Gerai: ${statusLabel(r.status)}`

/**
 * After a failed ticket read the ticket states in the rows are as old as the last read. `Bisa Klaim` always says so: a claim
 * that was already sent as a ticket may stand there without one.
 */
export function ticketNotice(bucket: Bucket, d: { ticketsState?: SyncState; ticketsSyncedAt?: number | null; rows: Array<{ tickets: unknown[] }> } | null): string | null {
  if (!d || (d.ticketsState !== "failed" && d.ticketsState !== "forbidden")) return null
  if (bucket !== "bisa_klaim" && !d.rows.some((r) => r.tickets.length > 0)) return null
  return d.ticketsSyncedAt ? `Status tiket terakhir dibaca ${when(d.ticketsSyncedAt)}.` : "Status tiket belum bisa dibaca."
}
