import type { Area } from "../../../components/area-picker"
import type { MaskPreset } from "../../../components/masking/preset-picker"
import type { Contact } from "../../kiriman/detail"

export type Cells = { id: string; name: string; phone: string; street: string; area: Area | null; weightGram: string; codIdr: string; declaredIdr: string; content: string }
/** What was typed on Paket Massal and not sent yet. A chosen file is not kept: the browser does not give it back. */
export type BulkDraft = { sender: Contact | null; preset: MaskPreset; service: string; tab: "regular" | "cargo"; mode: string; rows: Cells[] }

/** This browser tab only, per gerai and member; `Keluar` clears every key with this prefix (app-shell logout). */
export const BULK_PREFIX = "massal-draft:"
export const bulkKey = (tenantId: string, userId: string) => `${BULK_PREFIX}${tenantId}:${userId}`

const typed = (r: Cells) => Boolean(r.name || r.phone || r.street || r.area || r.codIdr || r.declaredIdr || r.content) || r.weightGram !== "1000"

export function readBulkDraft(key: string): BulkDraft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(key) ?? "null") as BulkDraft | null
    return d && Array.isArray(d.rows) && d.rows.length ? d : null
  } catch {
    return null
  }
}

/** Kept only while something is filled in, so an untouched page starts clean. */
export function writeBulkDraft(key: string, d: BulkDraft | null) {
  try {
    if (d && (d.sender || d.rows.some(typed))) sessionStorage.setItem(key, JSON.stringify(d))
    else sessionStorage.removeItem(key)
  } catch {
    // Storage full or blocked: the rows just are not kept.
  }
}
