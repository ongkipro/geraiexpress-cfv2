// `Sudah beres`: which health signals were open and since when, so the console can say that one recovered. One JSON value
// in KV, written only by the cron; a page view reads it. Losing it loses history only, never a live signal.
import { emit } from "@gx/telemetry"

const KEY = "health:resolved:v1"
const KEEP_MS = 7 * 86_400_000
const MAX = 10

export interface SignalNow { id: string; title: string; state: "healthy" | "attention" | "degraded" | "unknown" }
export interface ResolvedSignal { id: string; title: string; since: number; resolvedAt: number }
export interface SignalHistory { open: Record<string, number>; resolved: ResolvedSignal[] }

const isOpen = (s: SignalNow) => s.state === "degraded" || s.state === "attention"

/** `unknown` neither opens nor resolves. An id has one row at most: opening again removes its resolved one. */
export function nextHistory(h: SignalHistory, signals: SignalNow[], now: number): SignalHistory {
  const open = { ...h.open }
  let resolved = h.resolved.filter((x) => now - x.resolvedAt < KEEP_MS)
  for (const s of signals) {
    const since = open[s.id]
    if (isOpen(s)) {
      open[s.id] = since ?? now
      resolved = resolved.filter((x) => x.id !== s.id)
    } else if (s.state === "healthy" && since !== undefined) {
      delete open[s.id]
      resolved = [{ id: s.id, title: s.title, since, resolvedAt: now }, ...resolved.filter((x) => x.id !== s.id)]
    }
  }
  return { open, resolved: resolved.slice(0, MAX) }
}

/** Throws when KV cannot be read; a value that is not ours starts a new history. */
async function load(kv: KVNamespace): Promise<{ raw: string | null; history: SignalHistory }> {
  const raw = await kv.get(KEY)
  try {
    const v = JSON.parse(raw ?? "") as SignalHistory
    if (v.open && typeof v.open === "object" && Array.isArray(v.resolved)) return { raw, history: v }
  } catch {
    // nothing stored yet, or unreadable
  }
  return { raw, history: { open: {}, resolved: [] } }
}

/** Cron step. Never throws, and a history that could not be read is not overwritten. */
export async function recordSignals(env: Pick<Env, "CACHE_KV" | "GX_ENV">, now: number, read: () => Promise<SignalNow[]>): Promise<void> {
  try {
    const { raw, history } = await load(env.CACHE_KV)
    const value = JSON.stringify(nextHistory(history, await read(), now))
    if (value !== raw) await env.CACHE_KV.put(KEY, value)
  } catch (err) {
    emit("alert.fired", { alert: "check_failed" }, { check: "recordSignals", error: err }, { severity: "warn", env: env.GX_ENV, now })
  }
}

/** Newest first. One that is open again since the last cron run is left out; without KV there is no history to show. */
export async function resolvedSignals(env: Pick<Env, "CACHE_KV">, signals: SignalNow[], now: number): Promise<ResolvedSignal[]> {
  const stored = await load(env.CACHE_KV).catch(() => null)
  const open = new Set(signals.filter(isOpen).map((s) => s.id))
  return (stored?.history.resolved ?? []).filter((x) => now - x.resolvedAt < KEEP_MS && !open.has(x.id))
}
