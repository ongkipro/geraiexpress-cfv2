// Backup format 2: the same tables as format 1, written and read in pieces, so the memory it takes does not grow with
// the gerai. Format 1 held every table three times at once and passes the 128 MB of an isolate between 4,000 and 6,000
// parcels (scripts/backup/measure-export.mjs). The file is gzip of lines, one JSON value each:
//
//   {"format","tenantId","schemaVersion","exportedAt","ddl"}
//   {"table":"shipments","columns":[…]}  then one array per row, in rowid order; repeated per table
//   {"end":{"tables","rows","checksum"}}
//
// `checksum` is SHA-256 over the table and row lines, so a live object can be compared without a file. A file without
// its last line, or with other content than the checksum says, is refused.
import { b64Cell, userTables, type Cell } from "."

export const BACKUP_FORMAT_2 = "gx-tenant-backup/2"
export type BackupHeader = { format: typeof BACKUP_FORMAT_2; tenantId: string; schemaVersion: number; exportedAt: number; ddl: Array<{ name: string; sql: string }> }
export type Content = { tables: number; rows: number; checksum: string }

/** Text collected before the reader waits for anything. A gerai below this size is read in one synchronous step.
 * Small, because the objects exported at the same time may share the 128 MB of one isolate. */
export const CHUNK_CHARS = 1024 * 1024
const PAGE_ROWS = 200
/** R2 wants equal parts of at least 5 MiB; the last one may be smaller. */
export const PART_BYTES = 5 * 1024 * 1024

/** The object wrote something between two pieces: together they would not be one moment of the gerai. */
export class ContentMoved extends Error {
  constructor() {
    super("BACKUP_CONTENT_MOVED")
  }
}
export class BackupDamaged extends Error {
  constructor(why: string) {
    super(`BACKUP_DAMAGED: ${why}`)
  }
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`
/** Every row the object ever wrote since it started, its key-value storage included. */
const writes = (sql: SqlStorage) => sql.exec<{ n: number }>("SELECT total_changes() AS n").one().n

/** The table and row lines, about `CHUNK_CHARS` at a time. Throws `ContentMoved` when a write came in between. */
export function* contentLines(sql: SqlStorage, chunkChars = CHUNK_CHARS): Generator<{ text: string; tables: number; rows: number }> {
  const before = writes(sql)
  let lines: string[] = []
  let size = 0
  let tables = 0
  let rows = 0
  const add = (v: unknown) => {
    const line = `${JSON.stringify(v)}\n`
    lines.push(line)
    size += line.length
  }
  const take = () => {
    const out = { text: lines.join(""), tables, rows }
    lines = []
    size = tables = rows = 0
    return out
  }
  for (const table of userTables(sql)) {
    add({ table, columns: sql.exec(`SELECT * FROM ${q(table)} LIMIT 0`).columnNames })
    tables++
    // Pages by rowid: no cursor stays open while the object does other work. (No tenant table is WITHOUT ROWID.)
    for (let last: SqlStorageValue = null; ; ) {
      const page: SqlStorageValue[][] = [...sql.exec(`SELECT rowid, * FROM ${q(table)}${last === null ? "" : " WHERE rowid > ?"} ORDER BY rowid LIMIT ${PAGE_ROWS}`, ...(last === null ? [] : [last])).raw()]
      for (const [rowid, ...cells] of page) {
        last = rowid!
        add(cells.map(b64Cell))
        rows++
      }
      if (size >= chunkChars) {
        yield take()
        if (writes(sql) !== before) throw new ContentMoved()
      }
      if (page.length < PAGE_ROWS) break
    }
  }
  if (lines.length) yield take()
}

const utf8 = (text: string) => new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>

class Sha256 {
  private stream = new crypto.DigestStream("SHA-256")
  private writer = this.stream.getWriter()
  add = (text: string) => this.writer.write(utf8(text))
  async value(): Promise<string> {
    await this.writer.close()
    return `v2:${[...new Uint8Array(await this.stream.digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`
  }
}

/** Checksum of what the object holds now, comparable with the one in a file of format 2. */
export async function contentChecksum(sql: SqlStorage, chunkChars?: number): Promise<string> {
  const sha = new Sha256()
  for (const c of contentLines(sql, chunkChars)) await sha.add(c.text)
  return sha.value()
}

/** Writes a file of format 2. It appears in the bucket only when it is whole: an interrupted upload leaves no object. */
export async function writeBackup(bucket: R2Bucket, key: string, header: Omit<BackupHeader, "format">, sql: SqlStorage, chunkChars?: number): Promise<Content & { bytes: number }> {
  const total = { tables: 0, rows: 0, checksum: "" }
  let failure: unknown
  const it = contentLines(sql, chunkChars)
  // The first piece is read in the same step as the header the caller passed, before anything else can write.
  let c = it.next()
  async function* lines() {
    try {
      const sha = new Sha256()
      yield utf8(`${JSON.stringify({ format: BACKUP_FORMAT_2, ...header } satisfies BackupHeader)}\n`)
      for (; !c.done; c = it.next()) {
        total.tables += c.value.tables
        total.rows += c.value.rows
        await sha.add(c.value.text)
        yield utf8(c.value.text)
      }
      total.checksum = await sha.value()
      yield utf8(`${JSON.stringify({ end: total })}\n`)
    } catch (err) {
      failure = err
      throw err
    }
  }
  const source = lines()
  const raw = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(c) {
      const r = await source.next()
      if (r.done) c.close()
      else c.enqueue(r.value)
    },
  })
  try {
    const bytes = await putInParts(bucket, key, raw.pipeThrough(new CompressionStream("gzip")), {
      httpMetadata: { contentType: "application/gzip" },
      customMetadata: { tenant: header.tenantId, format: BACKUP_FORMAT_2 },
    })
    return { ...total, bytes }
  } catch (err) {
    // The stream between the two may replace the reason with its own.
    throw failure ?? err
  }
}

async function putInParts(bucket: R2Bucket, key: string, body: ReadableStream<Uint8Array>, options: R2MultipartOptions): Promise<number> {
  const reader = body.getReader()
  const part = new Uint8Array(PART_BYTES)
  const done: R2UploadedPart[] = []
  let upload: R2MultipartUpload | null = null
  let used = 0
  let total = 0
  try {
    for (;;) {
      const r = await reader.read()
      if (r.done) break
      total += r.value.byteLength
      for (let at = 0; at < r.value.byteLength; ) {
        const n = Math.min(PART_BYTES - used, r.value.byteLength - at)
        part.set(r.value.subarray(at, at + n), used)
        used += n
        at += n
        if (used < PART_BYTES) continue
        upload ??= await bucket.createMultipartUpload(key, options)
        done.push(await upload.uploadPart(done.length + 1, part))
        used = 0
      }
    }
    if (!upload) await bucket.put(key, part.subarray(0, used), options)
    else {
      if (used) done.push(await upload.uploadPart(done.length + 1, part.subarray(0, used)))
      await upload.complete(done)
    }
    return total
  } catch (err) {
    await reader.cancel().catch(() => undefined)
    // When this fails too, R2 drops the unfinished parts after seven days; they are never an object.
    await upload?.abort().catch(() => undefined)
    throw err
  }
}

/**
 * Reads a file of format 2 line by line and checks it: resolves only when the last line is there and the content has
 * its checksum. The handlers see rows before that is known, so a caller that writes them checks the file first.
 */
export async function readBackup(body: ReadableStream<Uint8Array>, on: { header?: (h: BackupHeader) => void; row?: (table: string, columns: string[], cells: Cell[]) => void } = {}): Promise<BackupHeader & Content> {
  const sha = new Sha256()
  let header: BackupHeader | null = null
  let end: Content | null = null
  let table = ""
  let columns: string[] = []
  let tables = 0
  let rows = 0
  /** A handler that fails says nothing about the file. */
  let handler: unknown
  const call = (f: () => void) => {
    try {
      f()
    } catch (err) {
      handler = err ?? new Error("handler failed")
      throw err
    }
  }
  const line = (l: string): boolean => {
    if (end) throw new BackupDamaged("content after the end")
    if (!header) {
      header = JSON.parse(l) as BackupHeader
      if (header.format !== BACKUP_FORMAT_2) throw new BackupDamaged("not format 2")
      const h = header
      call(() => on.header?.(h))
      return false
    }
    if (l.startsWith("[")) {
      if (!table) throw new BackupDamaged("row without a table")
      rows++
      const cells = JSON.parse(l) as Cell[]
      call(() => on.row?.(table, columns, cells))
      return true
    }
    const v = JSON.parse(l) as { table?: string; columns?: string[]; end?: Content }
    if (v.end) {
      end = v.end
      return false
    }
    if (!v.table || !v.columns) throw new BackupDamaged("unknown line")
    table = v.table
    columns = v.columns
    tables++
    return true
  }
  const reader = body.pipeThrough(new DecompressionStream("gzip") as ReadableWritablePair<Uint8Array, Uint8Array>).pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader()
  try {
    let rest: string[] = []
    for (;;) {
      const r = await reader.read()
      if (r.done) break
      const cut = r.value.lastIndexOf("\n")
      if (cut < 0) {
        rest.push(r.value)
        continue
      }
      const ready = [...rest, r.value.slice(0, cut)].join("").split("\n")
      rest = [r.value.slice(cut + 1)]
      const content = ready.filter(line)
      if (content.length) await sha.add(`${content.join("\n")}\n`)
    }
    if (rest.join("")) throw new BackupDamaged("cut off")
  } catch (err) {
    await reader.cancel().catch(() => undefined)
    if (handler) throw handler
    throw err instanceof BackupDamaged ? err : new BackupDamaged("unreadable")
  }
  const [h, e] = [header as BackupHeader | null, end as Content | null]
  if (!h || !e) throw new BackupDamaged("cut off")
  const checksum = await sha.value()
  if (e.checksum !== checksum || e.tables !== tables || e.rows !== rows) throw new BackupDamaged("checksum")
  return { ...h, tables, rows, checksum }
}
