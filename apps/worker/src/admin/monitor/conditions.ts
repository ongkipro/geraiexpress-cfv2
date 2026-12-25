// `Kondisi per Gerai`: one bounded read of every active gerai. A gerai that does not answer in time is reported as unread,
// never as healthy, and one slow object cannot hold the page.
import type { ConsoleHealth } from "../../do/gerai-vault"
import { FINANCE_MAX_AGE_MS, INBOX_MAX_AGE_MS } from "../../telemetry/checks"

export const LIMITS = { atOnce: 10, perTenantMs: 3_000, totalMs: 20_000 }

/** Why a gerai is in `Perlu dicek`, with the thresholds of the five-minute checks. */
export type Trouble = "keuangan" | "webhook" | "terbit" | "massal" | "selisih" | "tiket" | "klaim"
export interface Condition { slug: string; name: string; /** Null = no answer in time. */ health: ConsoleHealth | null; trouble: Trouble[] }

export function troubles(h: ConsoleHealth, now: number): Trouble[] {
  const out: Trouble[] = []
  if (h.connected && (h.financeSince === null || now - h.financeSince > FINANCE_MAX_AGE_MS)) out.push("keuangan")
  if (h.oldestInboxAt !== null && now - h.oldestInboxAt > INBOX_MAX_AGE_MS) out.push("webhook")
  if (h.failedStreak) out.push("terbit")
  if (h.stuckBatches > 0) out.push("massal")
  if (h.discrepancies > 0) out.push("selisih")
  if (h.ticketsReadAt !== null && h.ticketsReplied > 0) out.push("tiket")
  if (h.claimsDue > 0) out.push("klaim")
  return out
}

type Read = (tenantId: string) => Promise<{ ok: true; value: ConsoleHealth } | { ok: false }>

export async function geraiConditions(tenants: Array<{ id: string; slug: string; name: string }>, read: Read, now: number, limits = LIMITS): Promise<Condition[]> {
  const until = Date.now() + limits.totalMs
  const answers = new Map<string, ConsoleHealth>()
  const queue = tenants.values()
  await Promise.all(
    Array.from({ length: limits.atOnce }, async () => {
      for (const { id } of queue) {
        const left = until - Date.now()
        if (left <= 0) return
        let timer: ReturnType<typeof setTimeout> | null = null
        const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), Math.min(left, limits.perTenantMs))))
        const r = await Promise.race([read(id).catch(() => null), late])
        clearTimeout(timer)
        if (r?.ok) answers.set(id, r.value)
      }
    }),
  )
  return tenants.map(({ id, slug, name }) => {
    const health = answers.get(id) ?? null
    return { slug, name, health, trouble: health ? troubles(health, now) : [] }
  })
}
