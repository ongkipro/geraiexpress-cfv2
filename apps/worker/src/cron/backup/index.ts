// Daily tenant-object export (TASK-603, ADR-0006 §7) from 02:00 WIB on the five-minute cron and the restore drill used by
// `POST /internal/ops/backup-restore` (owner host, OPS_TOKEN) and the tests. Each object exports itself (data never
// passes through the Worker in pieces); the Worker only lists tenants and reports failures via an owner alert.
import { emit } from "@gx/telemetry"
import { BACKUP_KEEP_DAYS } from "../../do/gerai-vault/backup"
import { vaultFor } from "../../do/gerai-vault/stub"
import { sendAlert } from "../../telemetry/alerts"
import { BACKUP_LAST_OK } from "../../telemetry/checks"

const DAY = 86_400_000
const TICK_MS = 5 * 60_000
/** 02:00 WIB. Runs repeat on the five-minute cron until every gerai has its file, but not into opening hours. */
const START_MS = 19 * 3600_000
const WINDOW_MS = 4 * 3600_000
/** No new gerai is started after this, so one run ends well inside the 15 minutes of a cron. */
const RUN_MS = 4 * 60_000
/** Longer than any export takes; an object that never answers must not hide the report of the others. */
const TENANT_MS = 8 * 60_000
/** Fewer than the six connections one invocation may have open. */
const AT_ONCE = 4

export interface ExportReport { exported: number; skipped: number; failed: string[]; /** False: time ran out, the next run goes on. */ complete: boolean }

async function exportOne(env: Env, id: string, now: number): Promise<{ skipped: boolean; bytes: number } | null> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("BACKUP_TIMEOUT")), TENANT_MS)))
    const r = await Promise.race([vaultFor(env, id).exportBackup(id, now), late])
    if (r.ok) return r.value
    // The object itself decides: an unprovisioned one refuses and is not a failure.
    if (r.refused === "TENANT_NOT_PROVISIONED") return null
    throw new Error(r.refused)
  } finally {
    clearTimeout(timer)
  }
}

/** Exports every live tenant that has no file for this WIB day yet, a few at once. One that fails stops no other. */
export async function exportAll(env: Env, now: number, runMs = RUN_MS): Promise<ExportReport> {
  const all = (await env.DB.prepare("SELECT id, slug FROM tenants WHERE status IN ('active','suspended') ORDER BY id").all<{ id: string; slug: string }>()).results
  // Every tick starts at another gerai: a few objects that never answer must not take all places first, run after run.
  const first = all.length ? Math.floor(now / TICK_MS) % all.length : 0
  const tenants = [...all.slice(first), ...all.slice(0, first)]
  const until = Date.now() + runMs
  const out: ExportReport = { exported: 0, skipped: 0, failed: [], complete: true }
  let largest = { tenantId: "", bytes: 0 }
  const failedSlugs: string[] = []
  const queue = tenants.values()
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const { id, slug } of queue) {
        if (Date.now() >= until) {
          out.complete = false
          return
        }
        try {
          const r = await exportOne(env, id, now)
          if (!r) continue
          if (r.skipped) out.skipped++
          else out.exported++
          if (r.bytes > largest.bytes) largest = { tenantId: id, bytes: r.bytes }
        } catch (err) {
          out.failed.push(id)
          failedSlugs.push(slug)
          emit("tenant.object", { outcome: "backup_failed" }, { tenantId: id, reason: err instanceof Error ? err.message : "unknown" }, { env: env.GX_ENV, severity: "error", now })
        }
      }
    }),
  )
  out.failed.sort()
  const { failed, complete } = out
  // `largest`: compressed size of the biggest file, to see growth long before it matters.
  emit("tenant.object", { outcome: failed.length ? "backup_partial" : complete ? "backup_ok" : "backup_running" }, { exported: out.exported, skipped: out.skipped, failed: failed.length, largestTenantId: largest.tenantId, largestBytes: largest.bytes }, { env: env.GX_ENV, severity: failed.length ? "error" : "info", now })
  if (failed.length) await sendAlert(env, { key: "tenant_backup_failed", severity: "error", text: `Cadangan harian gagal untuk ${failed.length} gerai: ${failedSlugs.sort().slice(0, 3).join(", ")}${failed.length > 3 ? `, dan ${failed.length - 3} gerai lain` : ""}. Antara pukul 02.00 dan 06.00 WIB dicoba lagi tiap 5 menit. Periksa log tenant.object.` }, now)
  // Read by the `tenant_backup_stale` check: a run that never fires, is cut off or fails must not stay silent.
  // count = 1 marks a real complete run; the check that starts the clock writes 0.
  else if (complete) await env.DB.prepare("INSERT INTO alert_state (alert_key, last_sent_at, count) VALUES (?1, ?2, 1) ON CONFLICT(alert_key) DO UPDATE SET last_sent_at = excluded.last_sent_at, count = 1").bind(BACKUP_LAST_OK, now).run()
  await dropOldSnapshots(env, now).catch((err) => console.error("RESTORE_SNAPSHOT_PRUNE_ERROR", err instanceof Error ? err.message : err))
  return out
}

/** Every five minutes from 02:00 to 06:00 WIB: one bounded run until the day is complete, then only reads the marker. */
export async function exportIfDue(env: Env, now: number, runMs?: number): Promise<ExportReport | null> {
  const start = Math.floor((now - START_MS) / DAY) * DAY + START_MS
  if (now - start >= WINDOW_MS) return null
  const last = await env.DB.prepare("SELECT last_sent_at, count FROM alert_state WHERE alert_key = ?").bind(BACKUP_LAST_OK).first<{ last_sent_at: number; count: number }>()
  if (last?.count && last.last_sent_at >= start) return null
  return exportAll(env, now, runMs)
}

/**
 * Pre-restore snapshots hold customer data like the daily files and are kept as long, but never while still needed.
 * Last, and its failure is left for the next day: it must never cost a gerai its daily export.
 */
async function dropOldSnapshots(env: Env, now: number): Promise<void> {
  const old = (await env.DB.prepare("SELECT id, snapshot_key FROM tenant_restores WHERE state = 'released' AND snapshot_key IS NOT NULL AND released_at < ? LIMIT 100").bind(now - BACKUP_KEEP_DAYS * DAY).all<{ id: string; snapshot_key: string }>()).results
  if (!old.length) return
  await env.BUCKET.delete(old.map((r) => r.snapshot_key))
  await env.DB.batch(old.map((r) => env.DB.prepare("UPDATE tenant_restores SET snapshot_key = NULL WHERE id = ?").bind(r.id)))
}

/** Restore drill: load the backup in `key` into an EMPTY object named `target` and compare checksums. */
export async function restoreInto(env: Env, key: string, target: string): Promise<{ rows: number; sourceChecksum: string; restoredChecksum: string }> {
  // Scratch names only: a real (possibly empty, pending) tenant object can never be a restore target.
  if (!/^drill-[a-z0-9-]{3,80}$/.test(target)) throw new Error("target harus objek drill-*")
  const r = await vaultFor(env, target).restoreBackup(key, target)
  if (!r.ok) throw new Error(r.error)
  return r.value
}
