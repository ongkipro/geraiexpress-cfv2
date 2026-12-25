// Usage: node --max-old-space-size=128 scripts/backup/measure-export.mjs <1|2> <parcels>
// Memory and CPU of one gerai export in format 1 (every table at once) and format 2 (in pieces), on a synthetic gerai
// in local SQLite: per parcel one row in each table a parcel fills, six status events and three audit rows. The heap cap
// stands for the 128 MB of a Durable Object isolate, which local workerd does not enforce; the real limit also counts
// buffers outside the heap, so read `peakMB` too.
import { readdirSync, readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { DatabaseSync } from "node:sqlite"

registerHooks({ resolve: (s, ctx, next) => next(s === "." && ctx.parentURL?.endsWith("/backup/stream.ts") ? "./index.ts" : s, ctx) })
const at = (p) => new URL(`../../${p}`, import.meta.url)
const { checksumOf, dumpTables, schemaDdl } = await import(at("apps/worker/src/do/gerai-vault/backup/index.ts"))
const { readBackup, writeBackup } = await import(at("apps/worker/src/do/gerai-vault/backup/stream.ts"))

const [format, count] = process.argv.slice(2).map(Number)
if (![1, 2].includes(format) || !(count > 0)) throw new Error("usage: measure-export.mjs <1|2> <parcels>")

const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false })
const migrations = at("packages/db/migrations/tenant/")
for (const f of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(f, migrations), "utf8"))

const ALPHABET = "23456789abcdefghjkmnpqrstvwxyz"
const slugOf = (n) => Array.from({ length: 7 }, (_, k) => ALPHABET[Math.floor(n / ALPHABET.length ** (6 - k)) % ALPHABET.length]).join("")
const noise = (n, length) => {
  let out = ""
  for (let x = n + 1; out.length < length; ) out += (x = (Math.imul(x, 1664525) + 1013904223) >>> 0).toString(16).padStart(8, "0")
  return out.slice(0, length)
}
const PER_PARCEL = { inv_slugs: 1, shipments: 1, shipment_events: 6, quote_snapshots: 1, dispatch_journal: 1, counter_receipts: 1, mengantar_invoice_mirror: 1, mengantar_invoice_subitems: 1, sender_contacts: 1, recipient_contacts: 1, audit_logs: 3 }
db.exec("PRAGMA ignore_check_constraints = ON; BEGIN")
for (const [table, per] of Object.entries(PER_PARCEL)) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all()
  const insert = db.prepare(`INSERT INTO ${table} VALUES (${cols.map(() => "?").join(",")})`)
  for (let n = 0; n < count * per; n++)
    insert.run(...cols.map((c) => (/slug/.test(c.name) ? slugOf(Math.floor(n / per)) : /INT|REAL/.test(c.type) ? 1766000000000 + n : /_json$/.test(c.name) ? JSON.stringify({ data: noise(n, 300) }) : noise(n, c.pk || /(^id|_id|_key)$/.test(c.name) ? 36 : 14))))
}
db.exec("COMMIT")

const sql = {
  exec(query, ...args) {
    const rows = db.prepare(query)
    const arrays = db.prepare(query)
    arrays.setReturnArrays(true)
    return { columnNames: rows.columns().map((c) => c.name), raw: () => arrays.iterate(...args), toArray: () => rows.all(...args), one: () => rows.get(...args) }
  },
}
crypto.DigestStream = class extends WritableStream {
  constructor() {
    const hash = process.getBuiltinModule("node:crypto").createHash("sha256")
    let done
    const digest = new Promise((r) => (done = r))
    super({ write: (b) => void hash.update(b), close: () => done(hash.digest()) })
    this.digest = digest
  }
}
/** An R2 stand-in that counts bytes; the read-back streams the same file again when it is small enough to keep. */
const parts = []
const keep = (b) => void parts.push(Buffer.from(b))
const bucket = { put: async (_k, b) => keep(b), createMultipartUpload: async () => ({ uploadPart: async (n, b) => (keep(b), { partNumber: n }), complete: async () => undefined, abort: async () => undefined }) }

globalThis.gc?.()
const used = () => process.memoryUsage().heapUsed + process.memoryUsage().external
const base = used()
let peak = 0
const timer = setInterval(() => (peak = Math.max(peak, used() - base)), 1)
const look = () => (peak = Math.max(peak, used() - base))
const started = process.cpuUsage()
const seconds = () => Math.round((process.cpuUsage(started).user + process.cpuUsage(started).system) / 1e5) / 10
let bytes
let writeS
if (format === 1) {
  const tables = dumpTables(sql)
  look()
  await checksumOf(tables)
  look()
  const body = new Blob([JSON.stringify({ ddl: schemaDdl(sql), tables })]).stream().pipeThrough(new CompressionStream("gzip"))
  bytes = (await new Response(body).arrayBuffer()).byteLength
  writeS = seconds()
} else {
  bytes = (await writeBackup(bucket, "k", { tenantId: "x", schemaVersion: 1, exportedAt: 1, ddl: schemaDdl(sql) }, sql)).bytes
  writeS = seconds()
  await readBackup(new ReadableStream({ pull: (c) => (parts.length ? c.enqueue(new Uint8Array(parts.shift())) : c.close()) }))
}
look()
clearInterval(timer)
// Format 2 keeps its own file in memory here, which R2 does in production: taken off the peak.
console.log(JSON.stringify({ format, parcels: count, fileMB: Math.round(bytes / 1e5) / 10, peakMB: Math.round((peak - (format === 2 ? bytes : 0)) / 1e6), cpuWriteS: writeS, cpuTotalS: seconds() }))
