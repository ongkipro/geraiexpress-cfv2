// Tenant object backup (TASK-603, ADR-0006 §7). Primary recovery is Durable Object point-in-time recovery (30 days)
// and D1 Time Travel (30 days on Workers Paid); this adds a daily logical export of every tenant object to R2
// (`t/<tenant_id>/backup/<YYYY-MM-DD>.json.gz`, kept 35 days) so data outlives the PITR window and can be restored
// into a different, empty object (scratch drill, migration). New files are format 2 (`stream.ts`); this file has what
// both formats share and format 1, gzip(JSON) of `TenantBackup`, which is only read. BLOBs are base64 in both.
export const BACKUP_FORMAT = "gx-tenant-backup/1"
export const BACKUP_KEEP_DAYS = 35
export type Cell = string | number | null | { b64: string }
export type TableDump = { columns: string[]; rows: Cell[][] }
export type TenantBackup = { format: typeof BACKUP_FORMAT; tenantId: string; schemaVersion: number; exportedAt: number; ddl: Array<{ name: string; sql: string }>; tables: Record<string, TableDump> }
export type BackupSummary = { key: string; bytes: number; tables: number; rows: number; checksum: string }

const q = (name: string) => `"${name.replace(/"/g, '""')}"`

/** Schema objects (tables first, then indexes) in creation order, excluding SQLite/Cloudflare internals. */
export function schemaDdl(sql: SqlStorage): Array<{ name: string; sql: string }> {
  return sql
    .exec<{ name: string; sql: string }>("SELECT name, sql FROM sqlite_master WHERE type IN ('table','index') AND sql IS NOT NULL AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_*' ORDER BY type = 'index', rowid")
    .toArray()
}
export const userTables = (sql: SqlStorage): string[] =>
  sql
    .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_*' ORDER BY rowid")
    .toArray()
    .map((r) => r.name)

function b64(buf: ArrayBuffer): string {
  // Chunked: spreading a large BLOB into one call overflows the stack.
  const u = new Uint8Array(buf)
  let out = ""
  for (let i = 0; i < u.length; i += 8192) out += String.fromCharCode(...u.subarray(i, i + 8192))
  return btoa(out)
}
export const b64Cell = (v: SqlStorageValue): Cell => (v instanceof ArrayBuffer ? { b64: b64(v) } : (v as string | number | null))
export const fromCell = (v: Cell): SqlStorageValue => (v !== null && typeof v === "object" ? Uint8Array.from(atob(v.b64), (c) => c.charCodeAt(0)).buffer : v)

export function dumpTables(sql: SqlStorage): Record<string, TableDump> {
  const out: Record<string, TableDump> = {}
  for (const t of userTables(sql)) {
    const cur = sql.exec(`SELECT * FROM ${q(t)}`)
    out[t] = { columns: cur.columnNames, rows: [...cur.raw()].map((r) => r.map(b64Cell)) }
  }
  return out
}

/** Format 1 only. Order-independent content checksum (table, columns, sorted rows) to compare a source and a restored object. */
export async function checksumOf(tables: Record<string, TableDump>): Promise<string> {
  const parts = Object.keys(tables)
    .sort()
    .map((t) => `${t}|${tables[t]!.columns.join(",")}|${tables[t]!.rows.map((r) => JSON.stringify(r)).sort().join("\n")}`)
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("\n#\n")))
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/**
 * Fills an EMPTY object: the source's own DDL, taken from the backup, then `row` for each row in table order.
 */
export function emptyObjectWriter(sql: SqlStorage, ddl: Array<{ name: string; sql: string }>) {
  for (const d of ddl) sql.exec(d.sql)
  let rows = 0
  return {
    row(table: string, columns: string[], cells: Cell[]): void {
      sql.exec(`INSERT INTO ${q(table)} (${columns.map(q).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, ...cells.map(fromCell))
      rows++
    },
    rows: () => rows,
  }
}

export function restoreTables(sql: SqlStorage, ddl: Array<{ name: string; sql: string }>, tables: Record<string, TableDump>): number {
  const w = emptyObjectWriter(sql, ddl)
  for (const d of ddl) for (const r of tables[d.name]?.rows ?? []) w.row(d.name, tables[d.name]!.columns, r)
  return w.rows()
}

export async function gunzipJson<T>(bytes: ArrayBuffer | Uint8Array): Promise<T> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))
  return JSON.parse(await new Response(stream).text()) as T
}

export const backupKey = (tenantId: string, day: string) => `t/${tenantId}/backup/${day}.json.gz`
export const wibDayOf = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10)
