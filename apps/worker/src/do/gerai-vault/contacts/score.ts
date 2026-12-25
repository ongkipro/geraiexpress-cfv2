// The Mengantar receiver score (DEC-238), read once per phone and kept in `receiver_score_cache`.
import { normalizePhone08 } from "@gx/domain/contacts"
import { WIB_OFFSET_MS } from "@gx/domain/period"
import { publicClient } from "../../../mengantar/factory"
import { isKeyRejected } from "../core/refusals"
import type { ReceiverScoreView, ReceiverScoreAccess, VaultResult } from "../types"
import type { VaultHost } from "../core/host"

type ReceiverScoreCacheRow = { phone: string; state: "ok" | "forbidden" | "limited"; grade: string | null; approximate: number; average_rate_x10: number | null; total: number; delivered: number; rts: number; fetched_at: number }
export const RECEIVER_SCORE_TTL_MS = 24 * 3_600_000

/**
 * Mengantar receiver score for one phone (DEC-238, getReceiverScoreByNumberUser), cached 24 h per phone in the
 * object. A refusal is about the account, not the phone: a 403 (not whitelisted) answers for every phone for 24 h and
 * a 429 (daily limit) until the end of that WIB day, so the counter never hammers it. The score covers every
 * Mengantar seller; it only informs the COD risk badge, never blocks a shipment.
 */
export async function receiverScore(host: VaultHost, tenantId: string, rawPhone: unknown, now: number): Promise<VaultResult<ReceiverScoreView>> {
  const phone = normalizePhone08(rawPhone)
  if (!phone) return { ok: true, value: { state: "invalid" } }
  const sql = host.storage.sql
  const view = (r: ReceiverScoreCacheRow): ReceiverScoreView =>
    r.state === "ok" ? { state: "ok", grade: r.grade, approximate: r.approximate === 1, averageRate: r.average_rate_x10 === null ? null : r.average_rate_x10 / 10, total: r.total, delivered: r.delivered, rts: r.rts, fetchedAt: r.fetched_at } : { state: r.state }
  const cached = sql.exec<ReceiverScoreCacheRow>("SELECT * FROM receiver_score_cache WHERE phone = ? AND state = 'ok' AND fetched_at > ?", phone, now - RECEIVER_SCORE_TTL_MS).toArray()[0]
  if (cached) return { ok: true, value: view(cached) }
  const standing = scoreRefusal(host, now)
  if (standing) return { ok: true, value: { state: standing } }
  const key = host.restricted() ? null : await host.sellerKey(tenantId)
  if (!key) return { ok: true, value: { state: "unavailable" } }
  let row: ReceiverScoreCacheRow
  try {
    const s = await publicClient(host.env, key.key, tenantId).receiverScore(phone)
    row = { phone, state: "ok", grade: s.grade, approximate: s.approximate ? 1 : 0, average_rate_x10: s.averageRate === null ? null : Math.round(s.averageRate * 10), total: s.total, delivered: s.delivered, rts: s.rts, fetched_at: now }
  } catch (err) {
    const status = (err as { status?: number | null }).status
    if (status !== 403 && status !== 429) return { ok: true, value: { state: "unavailable" } }
    // The gerai pasted another key while this ran: the refusal is about the account it left.
    if (!host.keyVersionCurrent(key.version)) return { ok: true, value: { state: "unavailable" } }
    // Mengantar gives a rejected key the same bare 403 as an account without the score: only a key it still accepts
    // elsewhere proves the second, and only that is kept.
    if (status === 403) {
      const probe = isKeyRejected(err) ? await host.probeKey(tenantId) : null
      if (!probe?.ok || probe.value !== "ok" || !host.keyVersionCurrent(key.version)) return { ok: true, value: { state: "unavailable" } }
    }
    row = { phone, state: status === 403 ? "forbidden" : "limited", grade: null, approximate: 0, average_rate_x10: null, total: 0, delivered: 0, rts: 0, fetched_at: now }
  }
  sql.exec(
    "INSERT OR REPLACE INTO receiver_score_cache (phone, state, grade, approximate, average_rate_x10, total, delivered, rts, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    row.phone, row.state, row.grade, row.approximate, row.average_rate_x10, row.total, row.delivered, row.rts, row.fetched_at,
  )
  return { ok: true, value: view(row) }
}

/**
 * `Skor penerima COD` in Pengaturan › Mengantar, from the cache alone. Null while the seller key itself is rejected
 * (the last finance read says so): then the score is not what the owner has to fix.
 */
export function receiverScoreAccess(host: VaultHost, now: number): VaultResult<ReceiverScoreAccess | null> {
  const sql = host.storage.sql
  if (/^not allowed\.?$/i.test(sql.exec<{ e: string | null }>("SELECT last_error AS e FROM finance_sync_state WHERE id = 1").toArray()[0]?.e?.trim() ?? "")) return { ok: true, value: null }
  const standing = scoreRefusal(host, now)
  if (standing) return { ok: true, value: standing }
  const last = sql.exec<{ state: string }>("SELECT state FROM receiver_score_cache ORDER BY fetched_at DESC LIMIT 1").toArray()[0]?.state
  // A daily limit of an earlier day is the limit of a feature that is on.
  return { ok: true, value: !last ? "unknown" : last === "forbidden" ? "forbidden" : "active" }
}

/** `Cek Lagi` (owner): forget Mengantar's refusals, so the next COD recipient asks again. Good scores stay. */
export function receiverScoreRetry(host: VaultHost): VaultResult<true> {
  host.storage.sql.exec("DELETE FROM receiver_score_cache WHERE state != 'ok'")
  return { ok: true, value: true }
}

/** Mengantar's refusal that still stands for the whole account, if any. */
function scoreRefusal(host: VaultHost, now: number): "forbidden" | "limited" | null {
  const dayStart = Math.floor((now + WIB_OFFSET_MS) / 86_400_000) * 86_400_000 - WIB_OFFSET_MS
  return host.storage.sql
    .exec<{ state: "forbidden" | "limited" }>("SELECT state FROM receiver_score_cache WHERE (state = 'forbidden' AND fetched_at > ?) OR (state = 'limited' AND fetched_at >= ?) ORDER BY state LIMIT 1", now - RECEIVER_SCORE_TTL_MS, dayStart)
    .toArray()[0]?.state ?? null
}
