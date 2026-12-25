// `GET /pengawasan/kondisi`: counts and times of every active gerai, no text and no amounts.
export interface GeraiHealth {
  connected: boolean
  financeOkAt: number | null
  /** Before the first good sync: when the connection was made. */
  financeSince: number | null
  financeError: string | null
  oldestInboxAt: number | null
  failedStreak: boolean
  stuckBatches: number
  discrepancies: number
  ticketsReplied: number
  ticketsReadAt: number | null
  claimsDue: number
}
export type Trouble = "keuangan" | "webhook" | "terbit" | "massal" | "selisih" | "tiket" | "klaim"
export interface Condition { slug: string; name: string; health: GeraiHealth | null; trouble: Trouble[] }

export const CONDITION_FILTERS = [
  { value: "cek", label: "Perlu dicek" },
  { value: "keuangan", label: "Keuangan tertinggal" },
  { value: "tiket", label: "Tiket perlu dibalas" },
  { value: "klaim", label: "Klaim mendekati batas" },
] as const
export type ConditionFilter = (typeof CONDITION_FILTERS)[number]["value"]

/** A gerai that did not answer is something to check, never a healthy one; it is in no list that needs its answer. */
export const matchesCondition = (c: Condition, f: ConditionFilter): boolean => (f === "cek" ? c.health === null || c.trouble.length > 0 : c.trouble.includes(f))

export function ago(ms: number, now: number): string {
  const min = Math.floor(Math.max(0, now - ms) / 60_000)
  return min < 1 ? "baru saja" : min < 60 ? `${min} menit lalu` : min < 48 * 60 ? `${Math.floor(min / 60)} jam lalu` : `${Math.floor(min / 1440)} hari lalu`
}

const n = (v: number) => v.toLocaleString("id-ID")

/** What to show per gerai; `warn` = a reason to look. Tickets that were never read say so with a dash, never 0. */
export function conditionChips(c: Condition, now: number): Array<{ key: string; text: string; warn: boolean }> {
  const h = c.health
  if (!h) return [{ key: "unread", text: "Belum terbaca", warn: true }]
  const has = (t: Trouble) => c.trouble.includes(t)
  const chips = [
    { key: "keuangan", text: !h.connected ? "Belum terhubung Mengantar" : h.financeOkAt ? `Keuangan ${ago(h.financeOkAt, now)}` : "Keuangan belum pernah sinkron", warn: has("keuangan") },
    { key: "tiket", text: h.ticketsReadAt === null ? "Tiket —" : `${n(h.ticketsReplied)} tiket perlu dibalas, per ${ago(h.ticketsReadAt, now)}`, warn: has("tiket") },
  ]
  if (has("klaim")) chips.push({ key: "klaim", text: `${n(h.claimsDue)} klaim mendekati batas`, warn: true })
  if (has("webhook")) chips.push({ key: "webhook", text: `Webhook tertahan sejak ${ago(h.oldestInboxAt!, now)}`, warn: true })
  if (has("terbit")) chips.push({ key: "terbit", text: "Penerbitan resi gagal beruntun", warn: true })
  if (has("massal")) chips.push({ key: "massal", text: `${n(h.stuckBatches)} Paket Massal berhenti`, warn: true })
  if (has("selisih")) chips.push({ key: "selisih", text: `${n(h.discrepancies)} selisih keuangan`, warn: true })
  return chips
}
