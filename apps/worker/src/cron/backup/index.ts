// Daily tenant-object export (TASK-603, ADR-0006 §7) at 02:00 WIB (`0 19 * * *`) and the restore drill used by
// `POST /internal/ops/backup-restore` (owner host, OPS_TOKEN) and the tests. Each object exports itself (data never
// passes through the Worker in pieces); the Worker only lists tenants and reports failures via an owner alert.
import { emit } from "@gx/telemetry"
import { BACKUP_KEEP_DAYS } from "../../do/gerai-vault/backup"
import { vaultFor } from "../../do/gerai-vault/stub"
import { sendAlert } from "../../telemetry/alerts"
import { BACKUP_LAST_OK } from "../../telemetry/checks"

export async function exportAll(env: Env, now: number): Promise<{ exported: number; skipped: number; failed: string[] }> {
  // Every live tenant; the object itself decides (an unprovisioned object refuses and is not a failure).
  const rows = (await env.DB.prepare("SELECT id FROM tenants WHERE status IN ('active','suspended') ORDER BY id").all<{ id: string }>()).results
  let exported = 0
  let skipped = 0
  const failed: string[] = []
  for (const { id } of rows) {
    try {
      const r = await vaultFor(env, id).exportBackup(id, now)
      if (!r.ok) {
        if (r.refused !== "TENANT_NOT_PROVISIONED") failed.push(id)
      }
      else if (r.value.skipped) skipped++
      else exported++
    } catch {
      failed.push(id)
    }
  }
  emit("tenant.object", { outcome: failed.length ? "backup_partial" : "backup_ok" }, { exported, skipped, failed: failed.length }, { env: env.GX_ENV, severity: failed.length ? "error" : "info", now })
  if (failed.length) await sendAlert(env, { key: "tenant_backup_failed", severity: "error", text: `Cadangan harian gagal untuk ${failed.length} gerai. Periksa log tenant.object.` }, now)
  // Read by the `tenant_backup_stale` check: a run that never fires, is cut off or fails must not stay silent.
  else await env.DB.prepare("INSERT INTO alert_state (alert_key, last_sent_at, count) VALUES (?1, ?2, 0) ON CONFLICT(alert_key) DO UPDATE SET last_sent_at = excluded.last_sent_at").bind(BACKUP_LAST_OK, now).run()
  await dropOldSnapshots(env, now).catch((err) => console.error("RESTORE_SNAPSHOT_PRUNE_ERROR", err instanceof Error ? err.message : err))
  return { exported, skipped, failed }
}

/**
 * Pre-restore snapshots hold customer data like the daily files and are kept as long, but never while still needed.
 * Last, and its failure is left for the next day: it must never cost a gerai its daily export.
 */
async function dropOldSnapshots(env: Env, now: number): Promise<void> {
  const old = (await env.DB.prepare("SELECT id, snapshot_key FROM tenant_restores WHERE state = 'released' AND snapshot_key IS NOT NULL AND released_at < ? LIMIT 100").bind(now - BACKUP_KEEP_DAYS * 86_400_000).all<{ id: string; snapshot_key: string }>()).results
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
