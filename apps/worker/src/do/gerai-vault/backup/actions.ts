// The daily export, its read-back and the restore drill of the vault (TASK-603, ADR-0006 §7).
// One export and one drill at a time: those fences are fields of the class.
import { BACKUP_FORMAT, BACKUP_KEEP_DAYS, backupKey, checksumOf, dumpTables, emptyObjectWriter, gunzipJson, restoreTables, schemaDdl, userTables, type BackupSummary, type TenantBackup } from "./index"
import { BACKUP_FORMAT_2, BackupDamaged, contentChecksum, ContentMoved, readBackup, writeBackup } from "./stream"
import { readSchemaState } from "../core/migrate"
import { wibDay } from "@gx/domain/period"
import type { VaultHost } from "../core/host"
import { RECEIVER_SCORE_TTL_MS } from "../contacts/score"

export async function dailyExport(host: VaultHost, tenantId: string, now: number): Promise<BackupSummary & { skipped: boolean }> {
  const key = backupKey(tenantId, wibDay(now))
  const prefix = `t/${tenantId}/backup/`
  const cutoff = backupKey(tenantId, wibDay(now - BACKUP_KEEP_DAYS * 86_400_000))
  const skipped = { key, bytes: 0, tables: 0, rows: 0, checksum: "", skipped: true }
  const existing: string[] = []
  let cursor: string | undefined
  do {
    const page = await host.env.BUCKET.list({ prefix, cursor })
    existing.push(...page.objects.map((o) => o.key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  // On hold for a restore: the verified snapshot is the copy of record, and this one would hold half-repaired data.
  if (await host.onHold(tenantId)) return skipped
  const kv = host.storage.kv
  // Written but never read back (this object stopped in between): checked now, and written again when it is damaged.
  if (existing.includes(key) && (kv.get("backup_verified") === key || (await host.verifyExport(tenantId, key)))) {
    if (kv.get("backup_verified") !== key) kv.put("backup_verified", key)
    return skipped
  }
  // Phone lookups are cached for 24 h; rows expired for 30 days go before the daily export, bounded per run. An object
  // not yet migrated to tenant 0023 has no such table and must still be backed up.
  if (readSchemaState(host.storage).version >= 23) host.storage.sql.exec("DELETE FROM receiver_score_cache WHERE phone IN (SELECT phone FROM receiver_score_cache WHERE fetched_at < ? LIMIT 5000)", now - RECEIVER_SCORE_TTL_MS - 30 * 86_400_000)
  const summary = await host.writeExport(tenantId, key, now, () => host.holdId() !== null)
  if (!summary) return skipped
  if (!(await host.verifyExport(tenantId, key, summary.checksum))) throw new Error("BACKUP_UNVERIFIED")
  kv.put("backup_verified", key)
  // Old exports go only after today's is safely written.
  const stale = existing.filter((k) => k < cutoff)
  if (stale.length) await host.env.BUCKET.delete(stale)
  return { ...summary, skipped: false }
}

/**
 * Every table of this object as one file in R2 (daily export and pre-restore snapshot), read in pieces. A write by
 * the gerai in between starts it over, so the file is always one moment. `null`: `abandon` said to stop.
 */
export async function writeExport(host: VaultHost, tenantId: string, key: string, now: number, abandon: () => boolean = () => false): Promise<BackupSummary | null> {
  const sql = host.storage.sql
  for (let attempt = 1; ; attempt++) {
    if (abandon()) return null
    try {
      return { key, ...(await writeBackup(host.env.BUCKET, key, { tenantId, schemaVersion: readSchemaState(host.storage).version, exportedAt: now, ddl: schemaDdl(sql) }, sql, host.exportChunk)) }
    } catch (err) {
      if (!(err instanceof ContentMoved) || attempt >= 5) throw err
    }
  }
}

/** Reads a file back from R2: whole, of this gerai and, when given, with `checksum`. */
export async function verifyExport(host: VaultHost, tenantId: string, key: string, checksum?: string): Promise<boolean> {
  const obj = await host.env.BUCKET.get(key)
  if (!obj) return false
  // A daily file of format 1 was written before the read-back existed and is taken as it is, as then.
  if (obj.customMetadata?.format === BACKUP_FORMAT) {
    await obj.body.cancel()
    return obj.customMetadata.tenant === tenantId
  }
  try {
    const b = await readBackup(obj.body)
    return b.tenantId === tenantId && (checksum === undefined || b.checksum === checksum)
  } catch (err) {
    if (err instanceof BackupDamaged) return false
    throw err
  }
}

/** What this object holds now, as the kind of checksum `like` is. No two are equal while the object keeps changing. */
export async function liveChecksum(host: VaultHost, like: string | null): Promise<string> {
  const sql = host.storage.sql
  // A restore that was opened by the version before format 2.
  if (like !== null && !like.startsWith("v2:")) return checksumOf(dumpTables(sql)) // lazy: grows with the gerai; only such a restore pays it
  for (let attempt = 1; ; attempt++) {
    try {
      return await contentChecksum(sql, host.exportChunk)
    } catch (err) {
      if (!(err instanceof ContentMoved)) throw err
      if (attempt >= 5) return "moving"
    }
  }
}

export async function fillDrill(host: VaultHost, key: string): Promise<{ ok: true; value: { rows: number; sourceChecksum: string; restoredChecksum: string } } | { ok: false; error: string }> {
  const { storage } = host
  // A drill that was cut off halfway left part of a backup here: it starts over.
  if (storage.kv.get("drill_running")) await storage.deleteAll()
  if (userTables(storage.sql).length) return { ok: false, error: "target sudah berisi data" }
  const m = /^t\/([^/]+)\/backup\/\d{4}-\d{2}-\d{2}\.json\.gz$/.exec(key)
  if (!m) return { ok: false, error: "kunci cadangan tidak valid" }
  const obj = await host.env.BUCKET.get(key)
  if (!obj) return { ok: false, error: "cadangan tidak ditemukan" }
  const damaged = { ok: false, error: "berkas cadangan rusak" } as const
  const foreign = { ok: false, error: "format atau gerai cadangan tidak cocok" } as const
  let sourceChecksum: string
  let rows: number
  if (obj.customMetadata?.format === BACKUP_FORMAT_2) {
    try {
      // The whole file is checked before one row of it is written.
      const b = await readBackup(obj.body)
      if (b.tenantId !== m[1] || obj.customMetadata.tenant !== b.tenantId) return foreign
      sourceChecksum = b.checksum
      const again = await host.env.BUCKET.get(key, { onlyIf: { etagMatches: obj.etag } })
      if (!again || !("body" in again)) return damaged
      storage.kv.put("drill_running", true)
      let w: ReturnType<typeof emptyObjectWriter> | null = null
      await readBackup(again.body, { header: (h) => (w = emptyObjectWriter(storage.sql, h.ddl)), row: (table, columns, cells) => w!.row(table, columns, cells) })
      rows = b.rows
    } catch (err) {
      if (storage.kv.get("drill_running")) await storage.deleteAll()
      if (err instanceof BackupDamaged) return damaged
      throw err
    }
  } else {
    let b: TenantBackup
    try {
      b = await gunzipJson<TenantBackup>(await obj.arrayBuffer())
    } catch {
      return damaged
    }
    if (b.format !== BACKUP_FORMAT || b.tenantId !== m[1] || obj.customMetadata?.tenant !== b.tenantId) return foreign
    sourceChecksum = await checksumOf(b.tables)
    if (obj.customMetadata?.checksum !== sourceChecksum) return { ok: false, error: "checksum cadangan tidak cocok" }
    rows = storage.transactionSync(() => restoreTables(storage.sql, b.ddl, b.tables))
  }
  const restoredChecksum = await liveChecksum(host, sourceChecksum)
  if (restoredChecksum !== sourceChecksum) {
    // A restore that is not byte-for-byte the backup is not kept.
    await storage.deleteAll()
    return { ok: false, error: "hasil pemulihan tidak sama dengan cadangan" }
  }
  storage.kv.delete("drill_running")
  return { ok: true, value: { rows, sourceChecksum, restoredChecksum } }
}
