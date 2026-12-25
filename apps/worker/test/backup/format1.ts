// What the version before `gx-tenant-backup/2` wrote. Files of it stay restorable for as long as they are kept.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { BACKUP_FORMAT, checksumOf, dumpTables, schemaDdl, type TenantBackup } from "../../src/do/gerai-vault/backup"
import { readSchemaState } from "../../src/do/gerai-vault/core/migrate"
import { vaultFor } from "../../src/do/gerai-vault/stub"

export async function writeFormat1(tenantId: string, key: string): Promise<string> {
  const b = await runInDurableObject(vaultFor(env, tenantId), (_i, s): TenantBackup => ({ format: BACKUP_FORMAT, tenantId, schemaVersion: readSchemaState(s.storage).version, exportedAt: Date.now(), ddl: schemaDdl(s.storage.sql), tables: dumpTables(s.storage.sql) }))
  const checksum = await checksumOf(b.tables)
  const body = await new Response(new Blob([JSON.stringify(b)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()
  await env.BUCKET.put(key, body, { httpMetadata: { contentType: "application/gzip" }, customMetadata: { tenant: tenantId, checksum, format: BACKUP_FORMAT } })
  return checksum
}
