// Format 2 of the gerai export: read, written and checked in pieces, whatever the size of the gerai.
import { env } from "cloudflare:workers"
import { createExecutionContext, createScheduledController, runInDurableObject, waitOnExecutionContext } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import worker from "../../src/index"
import { exportAll, exportIfDue, restoreInto } from "../../src/cron/backup"
import { copyToBackup } from "../../src/cron/media-backup"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { backupKey } from "../../src/do/gerai-vault/backup"
import { BACKUP_FORMAT_2, CHUNK_CHARS, contentLines, readBackup } from "../../src/do/gerai-vault/backup/stream"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { BACKUP_LAST_OK } from "../../src/telemetry/checks"
import { checkoutGerai, readyInv } from "../dispatch/helpers"
import { writeFormat1 } from "./format1"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})
afterEach(() => void vi.restoreAllMocks())

const HOUR = 3600_000
const AT = Date.UTC(2027, 0, 10, 19, 0) // 02:00 WIB on 11 Jan
const DAY11 = "2027-01-11"
type Inside = { env: Env; exportChunk: number | undefined }
type Vault = ReturnType<typeof vaultFor>

const drill = (name: string) => `drill-${name}-${crypto.randomUUID().slice(0, 8)}`
const inside = (v: Vault, f: (o: Inside, s: DurableObjectState) => void) => runInDurableObject(v, (i: GeraiVaultDO, s) => void f(i as unknown as Inside, s))
/** The object sees this bucket instead of the real one. */
const withBucket = (v: Vault, over: Partial<Record<keyof R2Bucket, unknown>>) =>
  inside(v, (o) => {
    const bucket = new Proxy(env.BUCKET, { get: (t, k) => (k in over ? over[k as keyof R2Bucket] : (Reflect.get(t, k) as (...a: unknown[]) => unknown).bind(t)) })
    o.env = { ...env, BUCKET: bucket }
  })
/** Runs `f` whenever the export waits between two pieces: stands for a counter at work. */
const betweenPieces = (f: (piece: string) => void) => {
  const real = crypto.DigestStream.prototype.getWriter
  vi.spyOn(crypto.DigestStream.prototype, "getWriter").mockImplementation(function (this: WritableStream) {
    const w = real.call(this) as WritableStreamDefaultWriter
    const write = w.write.bind(w)
    w.write = (c: unknown) => (f(new TextDecoder().decode(c as Uint8Array)), write(c))
    return w
  } as never)
}
/** Audit rows that do not compress: `n` × 4,000 characters of random hex. */
const grow = (v: Vault, tenantId: string, n: number) =>
  inside(v, (_o, s) => void s.storage.sql.exec("WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM i WHERE n < ?) INSERT INTO audit_logs (id, tenant_id, at, actor_type, action, metadata_json) SELECT 'besar-' || n, ?, n, 'system', 'uji.besar', hex(randomblob(2000)) FROM i", n, tenantId))
const fileOf = async (key: string) => new Uint8Array(await (await env.BUCKET.get(key))!.arrayBuffer())
const put = (key: string, tenant: string, body: Uint8Array) => env.BUCKET.put(key, body, { customMetadata: { tenant, format: BACKUP_FORMAT_2 } })
const gz = async (text: string) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer())
const textOf = async (key: string) => new Response((await env.BUCKET.get(key))!.body.pipeThrough(new DecompressionStream("gzip"))).text()

describe("a large gerai", () => {
  it("is read in bounded pieces, uploaded in parts, read back and restored with the same checksum", async () => {
    const t = await checkoutGerai("bsrgerai")
    await readyInv(t)
    await grow(t.vault, t.tenantId, 3_500)
    const sizes: number[] = []
    await inside(t.vault, (_o, s) => {
      for (const c of contentLines(s.storage.sql)) sizes.push(c.text.length)
    })
    expect(sizes.length).toBeGreaterThan(2)
    // A piece ends with the page of 200 rows that fills it.
    expect(Math.max(...sizes)).toBeLessThan(CHUNK_CHARS + 200 * 5_000)

    const parts = vi.fn()
    await withBucket(t.vault, {
      createMultipartUpload: async (...a: Parameters<R2Bucket["createMultipartUpload"]>) => {
        const up = await env.BUCKET.createMultipartUpload(...a)
        return { uploadPart: (n: number, b: Uint8Array) => (parts(b.byteLength), up.uploadPart(n, b)), complete: (p: R2UploadedPart[]) => up.complete(p), abort: () => up.abort() }
      },
    })
    const r = await t.vault.exportBackup(t.tenantId, AT)
    expect(r).toMatchObject({ ok: true, value: { skipped: false } })
    expect(parts.mock.calls.length).toBeGreaterThan(1)
    expect(parts.mock.calls.slice(0, -1).every(([n]) => n === 5 * 1024 * 1024)).toBe(true)
    const report = await restoreInto(env, backupKey(t.tenantId, DAY11), drill("besar"))
    expect(report.rows).toBeGreaterThan(3_500)
    expect(report.restoredChecksum).toBe(report.sourceChecksum)
    expect(report.sourceChecksum).toMatch(/^v2:[0-9a-f]{64}$/)
    // The second bucket gets the same file, although a file uploaded in parts has no MD5 in R2.
    const key = backupKey(t.tenantId, DAY11)
    expect((await copyToBackup(env, AT))!.failed).toBe(0)
    expect((await readBackup((await env.MEDIA_BACKUP.get(`exports/${key}`))!.body)).checksum).toBe(report.sourceChecksum)
  }, 60_000)

  it("a write by the gerai between two pieces starts the file over: it is always one moment", async () => {
    const t = await checkoutGerai("bsrgerak")
    await grow(t.vault, t.tenantId, 600)
    // Every piece is one page, and the object writes once while the first file is under way.
    await inside(t.vault, (o, s) => {
      o.exportChunk = 1
      let done = false
      // The outlets are already read by then, the last audit row is not.
      betweenPieces((piece) => {
        if (done || !piece.includes('"table":"audit_logs"')) return
        done = true
        s.storage.sql.exec("DELETE FROM audit_logs WHERE id = 'besar-600'")
        s.storage.sql.exec("INSERT INTO tenant_outlets (id, tenant_id, name, created_at, updated_at) VALUES ('serentak', ?, 'Serentak', 1, 1)", t.tenantId)
      })
    })
    expect(await t.vault.exportBackup(t.tenantId, AT)).toMatchObject({ ok: true })
    const text = await textOf(backupKey(t.tenantId, DAY11))
    // Both halves of the write, although the first piece was read before it.
    expect([text.includes('"serentak"'), text.includes('"besar-600"')]).toEqual([true, false])
  })

  it("an object that never stops writing gives up without a file, and is reported", async () => {
    const t = await checkoutGerai("bsrsibuk")
    await grow(t.vault, t.tenantId, 600)
    await inside(t.vault, (o, s) => {
      o.exportChunk = 1
      let n = 0
      betweenPieces(() => void s.storage.sql.exec("UPDATE audit_logs SET at = ? WHERE id = 'besar-1'", ++n))
    })
    expect((await exportAll(env, AT)).failed).toEqual([t.tenantId])
    expect(await env.BUCKET.head(backupKey(t.tenantId, DAY11))).toBeNull()
    vi.restoreAllMocks()
    expect((await exportAll(env, AT)).failed).toEqual([])
    expect(await env.BUCKET.head(backupKey(t.tenantId, DAY11))).not.toBeNull()
  })
})

describe("a file that is not whole", () => {
  it("an upload that breaks off leaves no object, and the next run writes the day", async () => {
    const t = await checkoutGerai("putusunggah")
    await grow(t.vault, t.tenantId, 3_500)
    const aborted = vi.fn()
    await withBucket(t.vault, {
      createMultipartUpload: async (...a: Parameters<R2Bucket["createMultipartUpload"]>) => {
        const up = await env.BUCKET.createMultipartUpload(...a)
        return {
          uploadPart: (n: number, b: Uint8Array) => (n === 1 ? up.uploadPart(n, b) : Promise.reject(new Error("putus"))),
          complete: (p: R2UploadedPart[]) => up.complete(p),
          abort: () => (aborted(), up.abort()),
        }
      },
    })
    const key = backupKey(t.tenantId, DAY11)
    const r = await exportAll(env, AT)
    expect(r.failed).toEqual([t.tenantId])
    expect(aborted).toHaveBeenCalledOnce()
    expect(await env.BUCKET.head(key)).toBeNull()
    await inside(t.vault, (o) => void (o.env = env))
    expect(await t.vault.exportBackup(t.tenantId, AT)).toMatchObject({ ok: true, value: { skipped: false } })
    expect((await readBackup((await env.BUCKET.get(key))!.body)).tenantId).toBe(t.tenantId)
  }, 60_000)

  it("a damaged, cut or altered file is refused before one row is written", async () => {
    const t = await checkoutGerai("berkasrusak")
    await grow(t.vault, t.tenantId, 400)
    await t.vault.exportBackup(t.tenantId, AT)
    const key = backupKey(t.tenantId, DAY11)
    const good = await fileOf(key)
    const text = await textOf(key)
    const flipped = good.slice()
    flipped[Math.floor(flipped.length / 2)]! ^= 0xff
    const lines = text.trimEnd().split("\n")
    const damaged: Array<[string, Uint8Array]> = [
      ["a chunk", flipped],
      ["the second half", good.slice(0, Math.floor(good.length / 2))],
      ["the last line", await gz(`${lines.slice(0, -1).join("\n")}\n`)],
      ["one row", await gz(`${[...lines.slice(0, -2), lines.at(-1)].join("\n")}\n`)],
      ["one value", await gz(text.replace("uji.besar", "uji.kecil"))],
      ["more after the end", await gz(`${text}["x"]\n`)],
    ]
    for (const [what, body] of damaged) {
      await put(key, t.tenantId, body)
      const target = drill("rusak")
      await expect(restoreInto(env, key, target), what).rejects.toThrow(/rusak/)
      expect(await runInDurableObject(vaultFor(env, target), (_i, s) => s.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'audit_logs'").toArray()), what).toEqual([])
    }
    // Under another gerai's name it is refused too.
    await put(backupKey("gerai-lain", DAY11), "gerai-lain", good)
    await expect(restoreInto(env, backupKey("gerai-lain", DAY11), drill("lain"))).rejects.toThrow(/tidak cocok/)
    // Today's file was never read back (the object stopped in between): a damaged one is written again, a good one stays.
    await inside(t.vault, (_o, s) => void s.storage.kv.delete("backup_verified"))
    await put(key, t.tenantId, flipped)
    expect(await t.vault.exportBackup(t.tenantId, AT)).toMatchObject({ ok: true, value: { skipped: false } })
    await inside(t.vault, (_o, s) => void s.storage.kv.delete("backup_verified"))
    expect(await t.vault.exportBackup(t.tenantId, AT)).toMatchObject({ ok: true, value: { skipped: true } })
  })

  it("a file that reads back wrong fails the gerai, and older files stay", async () => {
    const t = await checkoutGerai("bacaulang")
    const old = backupKey(t.tenantId, "2026-11-01")
    await env.BUCKET.put(old, "lama")
    await withBucket(t.vault, { put: (k: string, b: Uint8Array, o: R2PutOptions) => env.BUCKET.put(k, b.slice(0, 100), o) })
    expect((await exportAll(env, AT)).failed).toEqual([t.tenantId])
    expect(await env.BUCKET.head(old)).not.toBeNull()
    await inside(t.vault, (o) => void (o.env = env))
    expect(await t.vault.exportBackup(t.tenantId, AT)).toMatchObject({ ok: true, value: { skipped: false } })
    expect(await env.BUCKET.head(old)).toBeNull()
  })

  it("a drill that was cut off halfway starts over in the same object", async () => {
    const t = await checkoutGerai("drillputus")
    await t.vault.exportBackup(t.tenantId, AT)
    const target = drill("putus")
    await runInDurableObject(vaultFor(env, target), (_i, s) => {
      s.storage.sql.exec("CREATE TABLE audit_logs (id TEXT)")
      s.storage.kv.put("drill_running", true)
    })
    const report = await restoreInto(env, backupKey(t.tenantId, DAY11), target)
    expect(report.restoredChecksum).toBe(report.sourceChecksum)
    await expect(restoreInto(env, backupKey(t.tenantId, DAY11), target)).rejects.toThrow(/sudah berisi data/)
  })
})

describe("files of format 1", () => {
  it("are restored as before, and count as today's file", async () => {
    const t = await checkoutGerai("formatsatu")
    await readyInv(t)
    const key = backupKey(t.tenantId, DAY11)
    const checksum = await writeFormat1(t.tenantId, key)
    expect(await t.vault.exportBackup(t.tenantId, AT)).toMatchObject({ ok: true, value: { skipped: true } })
    const report = await restoreInto(env, key, drill("satu"))
    expect(report).toMatchObject({ sourceChecksum: checksum, restoredChecksum: checksum })
    // A changed checksum is refused.
    const obj = (await env.BUCKET.get(key))!
    await env.BUCKET.put(key, await obj.arrayBuffer(), { customMetadata: { ...obj.customMetadata, checksum: "0".repeat(64) } })
    await expect(restoreInto(env, key, drill("satu"))).rejects.toThrow(/checksum/)
  })
})

describe("the nightly run", () => {
  it("two runs at once write one file per gerai", async () => {
    const t = await checkoutGerai("duajalan")
    const writes = vi.fn()
    await withBucket(t.vault, {
      put: async (...a: Parameters<R2Bucket["put"]>) => {
        writes(a[0])
        // Long enough for the other run to look for today's file and not find it.
        await new Promise((r) => setTimeout(r, 200))
        return env.BUCKET.put(...a)
      },
    })
    const [a, b] = await Promise.all([exportAll(env, AT), exportAll(env, AT)])
    expect([a.failed, b.failed]).toEqual([[], []])
    expect(writes.mock.calls).toEqual([[backupKey(t.tenantId, DAY11)]])
    // Two drills into one target: one fills it, the other is refused.
    const target = drill("dua")
    const both = await Promise.allSettled([restoreInto(env, backupKey(t.tenantId, DAY11), target), restoreInto(env, backupKey(t.tenantId, DAY11), target)])
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"])
  })

  it("starts on the five-minute cron from 02:00 WIB", async () => {
    const t = await checkoutGerai("malamcron")
    const tick = async (scheduledTime: number) => {
      const ctx = createExecutionContext()
      await worker.scheduled!(createScheduledController({ cron: "*/5 * * * *", scheduledTime }), env, ctx)
      await waitOnExecutionContext(ctx)
      return env.BUCKET.head(backupKey(t.tenantId, DAY11))
    }
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = ?").bind(BACKUP_LAST_OK).run()
    expect(await tick(AT - 5 * 60_000)).toBeNull()
    expect(await tick(AT)).not.toBeNull()
  })

  it("goes on over several runs until every gerai is done, names a failed one, and stops at 06:00 WIB", async () => {
    const [a, b] = [await checkoutGerai("malamsatu"), await checkoutGerai("malamdua")]
    const marker = () => env.DB.prepare("SELECT last_sent_at, count FROM alert_state WHERE alert_key = ?").bind(BACKUP_LAST_OK).first<{ last_sent_at: number; count: number }>()
    await env.DB.prepare("INSERT OR REPLACE INTO alert_state (alert_key, last_sent_at, count) VALUES (?, ?, 0)").bind(BACKUP_LAST_OK, AT + 1).run()
    expect(await exportIfDue(env, AT - 1)).toBeNull()
    expect(await exportIfDue(env, AT + 4 * HOUR)).toBeNull()

    // No time left: nothing is started, and the day is not marked as done.
    expect(await exportIfDue(env, AT, 0)).toMatchObject({ exported: 0, complete: false, failed: [] })
    expect((await marker())!.count).toBe(0)

    await withBucket(a.vault, { put: () => Promise.reject(new Error("putus")), list: (...x: Parameters<R2Bucket["list"]>) => env.BUCKET.list(...x) })
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined)
    // Free of the 30-minute silence an earlier test started.
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = 'tenant_backup_failed'").run()
    const first = await exportIfDue(env, AT + 5 * 60_000)
    // The owner reads the address of the gerai, not its internal id.
    expect(logged.mock.calls.map(([x]) => String(x)).find((x) => x.includes("alert.fired"))).toMatch(/gagal untuk 1 gerai: malamsatu\./)
    expect(first!.failed).toEqual([a.tenantId])
    expect(logged.mock.calls.map(([x]) => String(x)).some((x) => x.includes("backup_failed") && x.includes(a.tenantId) && x.includes("putus"))).toBe(true)
    expect(await env.BUCKET.head(backupKey(b.tenantId, DAY11))).not.toBeNull()
    expect((await marker())!.count).toBe(0)

    await inside(a.vault, (o) => void (o.env = env))
    expect(await exportIfDue(env, AT + 10 * 60_000)).toMatchObject({ exported: 1, complete: true, failed: [] })
    expect(await marker()).toEqual({ last_sent_at: AT + 10 * 60_000, count: 1 })
    expect(await exportIfDue(env, AT + 15 * 60_000)).toBeNull()
  })
  it("objects that do not answer never keep the others out of every run", async () => {
    const list = ["a", "b", "c", "d", "e"].map((id) => ({ id, slug: id }))
    const done: string[] = []
    const e = {
      GX_ENV: "local",
      DB: { prepare: (q: string) => (q.includes("FROM tenants") ? { all: async () => ({ results: list }) } : env.DB.prepare(q)) },
      GERAI_VAULT: {
        getByName: (id: string) => ({
          // The first four are still silent when the time to start a gerai is over.
          exportBackup: async () => (id === "e" ? done.push(id) : await new Promise((r) => setTimeout(r, 150)), { ok: true, value: { skipped: false, bytes: 1 } }),
        }),
      },
    } as unknown as Env
    for (let tick = 0; tick < list.length; tick++) await exportAll(e, AT + tick * 5 * 60_000, 50)
    expect(done).toContain("e")
  })
})
