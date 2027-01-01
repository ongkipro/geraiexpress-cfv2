// Contact rules (spec 01 §2.2, spec 03 §1 item 3): phone normalisation to `08…`, address sanity, and the local COD
// risk badge computed from this gerai's own delivered/RTS counters.

/** `+62 812-3456-7890`, `62812…`, `0812…`, `812…` → `0812…`; null when it is not an Indonesian mobile number. */
export function normalizePhone08(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  let d = raw.replace(/[\s\-().]/g, "")
  if (d.startsWith("+")) d = d.slice(1)
  if (!/^\d+$/.test(d)) return null
  if (d.startsWith("62")) d = `0${d.slice(2)}`
  else if (d.startsWith("8")) d = `0${d}`
  return /^08\d{8,12}$/.test(d) ? d : null
}

/** `08…` → `628…` for wa.me links. */
export const waNumber = (phone08: string) => `62${phone08.slice(1)}`

/** Rejects URLs and markup; requires at least two words in a street line (anti fake address, spec 03 §1 item 3). */
export function validStreet(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const s = raw.trim().replace(/\s+/g, " ")
  if (s.length < 5 || s.length > 200) return null
  if (/https?:\/\/|www\.|<[^>]*>|[<>{}]/i.test(s)) return null
  return s.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length >= 2 ? s : null
}

/** Free text names/notes: no markup, trimmed, bounded. */
export function cleanText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null
  const s = raw.trim().replace(/\s+/g, " ")
  if (!s || s.length > max || /<[^>]*>|https?:\/\//i.test(s)) return null
  return s
}

/** What a label holds of a recipient: a name on one line; street and patokan together, as printed (`street · patokan`). */
export const LABEL_NAME_MAX = 40
export const LABEL_ADDRESS_MAX = 120

/** `over`: letters to remove before the text fits the label; 0 when it fits. */
const labelRoom = (max: number, ...parts: unknown[]): { length: number; over: number } => {
  const length = parts.map((x) => (typeof x === "string" ? x.trim().replace(/\s+/g, " ") : "")).filter(Boolean).join(" · ").length
  return { length, over: Math.max(0, length - max) }
}
export const labelName = (name: unknown) => labelRoom(LABEL_NAME_MAX, name)
export const labelAddress = (street: unknown, note?: unknown) => labelRoom(LABEL_ADDRESS_MAX, street, note)
/** `what` names the part where the message does not stand at its field. */
export const labelTooLong = (over: number, what?: string) => `${what ? `${what} terlalu` : "Terlalu"} panjang untuk label. Singkatkan ${over} huruf.`

/** What both forms say when a gerai name holds a character outside the rule. */
export const GERAI_NAME_CHARS = "Gunakan huruf, angka, spasi, dan tanda ' - _ . @ &."

/**
 * The one rule for a gerai's name, at registration and in Pengaturan › Profil (TASK-835): 2 to 80 characters of
 * letters, digits, spaces and `' - _ . @ &`, with at least one letter or digit. A letter that shows nothing (the Hangul
 * fillers, which Unicode files under letters) is no letter here. The name is read after a gap of any kind became one
 * space, a curly apostrophe (what a phone keyboard types for `'`) became the straight one and a letter and its separate
 * accent became the one letter, so one name typed on two keyboards stays one name. A character that shows nothing and
 * is no gap (zero-width, bidi mark, a byte-order mark inside the name) is refused, never dropped. The one exception is
 * as old as the registration form: `trim()` counts a byte-order mark as whitespace and takes it off the ends.
 */
export function geraiName(raw: unknown): { ok: true; name: string } | { ok: false; message: string } {
  const s = typeof raw === "string" ? raw.replace(/[\p{Zs}\t\n\v\f\r\u2028\u2029]+/gu, " ").trim().replace(/[\u2018\u2019\u02bc]/g, "'").normalize("NFC") : ""
  if (!s) return { ok: false, message: "Nama gerai wajib diisi." }
  if (s.length < 2) return { ok: false, message: "Nama gerai minimal 2 karakter." }
  if (s.length > 80) return { ok: false, message: "Nama gerai maksimal 80 karakter." }
  if (!/^(?:(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N} '\-_.@&])+$/u.test(s)) return { ok: false, message: GERAI_NAME_CHARS }
  if (!/[\p{L}\p{N}]/u.test(s)) return { ok: false, message: "Nama gerai harus memuat huruf atau angka." }
  return { ok: true, name: s }
}

export type RiskBadge = "baru" | "hijau" | "kuning" | "merah"

/** Thresholds (spec 03 §1 item 3): no history → `baru`; RTS ≤ 20 % hijau, ≤ 40 % kuning, above → merah. */
export function riskBadge(delivered: number, rts: number): { badge: RiskBadge; rtsBps: number | null } {
  const total = delivered + rts
  if (total <= 0) return { badge: "baru", rtsBps: null }
  const rtsBps = Math.floor((rts * 10_000) / total)
  return { badge: rtsBps <= 2000 ? "hijau" : rtsBps <= 4000 ? "kuning" : "merah", rtsBps }
}
