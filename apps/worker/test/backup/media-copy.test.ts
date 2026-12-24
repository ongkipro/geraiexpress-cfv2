// Second copy of media and exports (owner decision 2026-12-25): a lost file comes back byte for byte, a second run
// copies nothing, nothing is ever overwritten, a failure and a stale run raise an alert, and an environment without the
// backup bucket keeps working and says so in the ops view.
import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test"
import { env, exports } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import worker from "../../src/index"
import { copyIfDue, copyToBackup, mediaCopySignal, restoreFromBackup } from "../../src/cron/media-backup"
import { CHECKS, mediaCopyStale, MEDIA_COPY_LAST_OK } from "../../src/telemetry/checks"
import { adminSession, ownerGet } from "../onboarding/helpers"

const H = 3600_000
const NOW = Date.UTC(2026, 11, 25, 19, 30) // 02:30 WIB on 26 Dec
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255])
const OPS = "http://owner.geraiexpress.localhost:8787/internal/ops"
const with_ = (bucket: unknown) => new Proxy(env, { get: (t, k) => (k === "MEDIA_BACKUP" ? bucket : Reflect.get(t, k)) }) as Env
const gone = new Proxy({}, { get: () => async () => { throw new Error("The specified bucket does not exist. (10006)") } })
const media = (n: number, tenant = "gerai-a") => `t/${tenant}/evidence/${String(n).padStart(3, "0")}.png`
const seed = (key: string, body: Uint8Array | string = PNG) => env.BUCKET.put(key, body, { httpMetadata: { contentType: "image/png" }, customMetadata: { tenant: "gerai-a" } })
const alerts = async (key: string) => (await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = ?").bind(key).first<{ count: number }>())?.count ?? 0
const ops = (path: string, body: unknown = {}, token = "test-ops-token") => exports.default.fetch(`${OPS}/${path}`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) })

beforeEach(async () => {
  for (const b of [env.BUCKET, env.MEDIA_BACKUP]) {
    const keys = (await b.list()).objects.map((o) => o.key)
    if (keys.length) await b.delete(keys)
  }
  await env.DB.prepare("DELETE FROM alert_state WHERE alert_key LIKE 'media_copy%'").run()
})

describe("daily copy to the backup bucket", () => {
  it("copies media and exports under their own prefix; a second run copies nothing; expired exports stay out", async () => {
    await seed(media(1))
    await seed("t/gerai-a/logo/x.png")
    await seed("t/gerai-a/backup/2026-12-26.json.gz", "ekspor")
    await seed("t/gerai-a/backup/2026-11-22.json.gz", "kemarin-dulu") // day 34: still kept
    await seed("t/gerai-lama/backup/2026-11-21.json.gz", "lama") // day 35: about to expire
    await seed("t/gerai-a/restore/r1.json.gz", "potret") // pre-restore snapshot: gerai data, never in the unexpiring copy
    expect(await copyToBackup(env, NOW)).toEqual({ copied: 4, existing: 0, failed: 0, complete: true })
    expect((await env.MEDIA_BACKUP.list()).objects.map((o) => o.key)).toEqual([
      "exports/t/gerai-a/backup/2026-11-22.json.gz",
      "exports/t/gerai-a/backup/2026-12-26.json.gz",
      "media/t/gerai-a/evidence/001.png",
      "media/t/gerai-a/logo/x.png",
    ])
    expect(await copyToBackup(env, NOW)).toEqual({ copied: 0, existing: 4, failed: 0, complete: true })
  })

  it("works in bounded batches and is complete only when nothing is missing", async () => {
    for (let i = 0; i < 5; i++) await seed(media(i))
    expect(await copyToBackup(env, NOW, 2)).toEqual({ copied: 2, existing: 0, failed: 0, complete: false })
    expect(await env.DB.prepare("SELECT 1 FROM alert_state WHERE alert_key = ?").bind(MEDIA_COPY_LAST_OK).first()).toBeNull()
    expect(await copyToBackup(env, NOW, 2)).toEqual({ copied: 2, existing: 2, failed: 0, complete: false })
    expect(await copyToBackup(env, NOW, 2)).toEqual({ copied: 1, existing: 4, failed: 0, complete: true })
  })

  it("stops after four minutes, before the next five-minute tick", async () => {
    await seed(media(1))
    await seed(media(2))
    let t = NOW
    const clock = vi.spyOn(Date, "now").mockImplementation(() => t)
    const slow = new Proxy(env.MEDIA_BACKUP, { get: (b, k) => (k === "put" ? (...a: [string, ReadableStream, R2PutOptions]) => { t += 4 * 60_000; return b.put(...a) } : (Reflect.get(b, k) as (...a: unknown[]) => unknown).bind(b)) })
    try {
      expect(await copyToBackup(with_(slow), NOW)).toEqual({ copied: 1, existing: 0, failed: 0, complete: false })
    } finally {
      clock.mockRestore()
    }
  })

  it("the five-minute cron runs the copy, and the stale check is one of the operator checks", async () => {
    await seed(media(1))
    const ctx = createExecutionContext()
    await worker.scheduled!(createScheduledController({ cron: "*/5 * * * *", scheduledTime: Date.now() }), env, ctx)
    await waitOnExecutionContext(ctx)
    expect(await env.MEDIA_BACKUP.head(`media/${media(1)}`)).not.toBeNull()
    expect(CHECKS).toContain(mediaCopyStale)
  })

  it("follows both listings past one page (1,000 keys)", async () => {
    const list = env.MEDIA_BACKUP.list.bind(env.MEDIA_BACKUP)
    const paged = (b: R2Bucket) => new Proxy(b, { get: (t, k) => (k === "list" ? (o: R2ListOptions) => t.list({ ...o, limit: 2 }) : (Reflect.get(t, k) as (...a: unknown[]) => unknown).bind(t)) })
    for (let i = 0; i < 7; i++) await seed(media(i))
    await copyToBackup(env, NOW)
    await env.MEDIA_BACKUP.delete([`media/${media(2)}`, `media/${media(5)}`])
    const small = new Proxy(env, { get: (t, k) => (k === "MEDIA_BACKUP" ? paged(t.MEDIA_BACKUP) : k === "BUCKET" ? paged(t.BUCKET) : Reflect.get(t, k)) }) as Env
    expect(await copyToBackup(small, NOW)).toEqual({ copied: 2, existing: 5, failed: 0, complete: true })
    expect((await list()).objects).toHaveLength(7)
  })

  it("runs from 02:30 WIB until that day is complete, then waits for the next day", async () => {
    await seed(media(1))
    await copyToBackup(env, NOW - 24 * H)
    await seed(media(2))
    expect(await copyIfDue(env, NOW - 1)).toBeNull()
    expect(await copyIfDue(env, NOW)).toMatchObject({ copied: 1, complete: true })
    expect(await copyIfDue(env, NOW + 5 * 60_000)).toBeNull()
    expect(await copyIfDue(env, NOW + 24 * H)).toMatchObject({ copied: 0, complete: true })
  })

  it("a failed copy alerts, does not stop the other files and keeps the run incomplete", async () => {
    await seed(media(1))
    await seed(media(2))
    const broken = new Proxy(env.MEDIA_BACKUP, { get: (t, k) => (k === "put" ? async (key: string, ...a: [ReadableStream, R2PutOptions]) => { if (key.endsWith("001.png")) throw new Error("down"); return t.put(key, ...a) } : (Reflect.get(t, k) as (...a: unknown[]) => unknown).bind(t)) })
    expect(await copyToBackup(with_(broken), NOW)).toEqual({ copied: 1, existing: 0, failed: 1, complete: false })
    expect(await alerts("media_copy_failed")).toBe(1)
    expect(await mediaCopySignal(env, NOW)).toMatchObject({ state: "degraded", lastAt: null })
    expect(await copyToBackup(env, NOW + 1)).toMatchObject({ copied: 1, complete: true })
    expect(await mediaCopySignal(env, NOW + 2)).toMatchObject({ state: "healthy", lastAt: NOW + 1 })
  })

  it("an object that appears (or is locked) while the run is copying is not a failure", async () => {
    await seed(media(1))
    await env.MEDIA_BACKUP.put(`media/${media(1)}`, "sudah-ada")
    const real = env.MEDIA_BACKUP
    const stub = (put: unknown) => with_({ list: async () => ({ objects: [], truncated: false }), head: real.head.bind(real), put })
    expect(await copyToBackup(stub(real.put.bind(real)), NOW)).toMatchObject({ copied: 0, failed: 0 })
    expect(await copyToBackup(stub(async () => { throw new Error("ObjectLockedByBucketPolicy") }), NOW)).toMatchObject({ copied: 0, failed: 0 })
    expect(await (await real.get(`media/${media(1)}`))!.text()).toBe("sudah-ada")
  })
})

describe("restore", () => {
  it("brings a deleted file back byte for byte with its metadata, and never overwrites one that exists", async () => {
    await seed(media(1))
    await seed(media(2))
    await seed(media(1, "gerai-ab"))
    await copyToBackup(env, NOW)
    await env.BUCKET.delete([media(1), media(1, "gerai-ab")])
    await seed(media(2), "isi-baru")
    const r = await ops("media-restore", { prefix: "t/gerai-a/" })
    expect(r.status).toBe(200)
    expect(((await r.json()) as { data: unknown }).data).toEqual({ copied: 1, existing: 1, failed: 0, complete: true })
    const back = (await env.BUCKET.get(media(1)))!
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(PNG)
    expect(back.httpMetadata?.contentType).toBe("image/png")
    expect(back.customMetadata).toEqual({ tenant: "gerai-a" })
    expect(await (await env.BUCKET.get(media(2)))!.text()).toBe("isi-baru")
    // Another gerai whose id starts the same is untouched until its own key is asked for.
    expect(await env.BUCKET.head(media(1, "gerai-ab"))).toBeNull()
    expect((await ops("media-restore", { prefix: media(1, "gerai-ab") })).status).toBe(200)
    expect(await env.BUCKET.head(media(1, "gerai-ab"))).not.toBeNull()
  })

  it("puts an export back under its original key, in bounded batches", async () => {
    await seed("t/gerai-a/backup/2026-12-26.json.gz", "ekspor")
    await seed(media(1))
    await copyToBackup(env, NOW)
    await env.BUCKET.delete(["t/gerai-a/backup/2026-12-26.json.gz", media(1)])
    expect(await restoreFromBackup(env, "t/", 1)).toMatchObject({ copied: 1, complete: false })
    expect(await restoreFromBackup(env, "t/", 1)).toMatchObject({ copied: 1, complete: true })
    expect(await (await env.BUCKET.get("t/gerai-a/backup/2026-12-26.json.gz"))!.text()).toBe("ekspor")
  })

  it("needs the ops token, a safe prefix and a file that is in the backup", async () => {
    expect((await ops("media-restore", { prefix: "t/" }, "salah")).status).toBe(401)
    expect((await ops("media-copy", {}, "salah")).status).toBe(401)
    for (const prefix of ["", "t", "t/gerai-a", "media/t/gerai-a/", undefined]) expect((await ops("media-restore", { prefix })).status, String(prefix)).toBe(422)
    expect((await ops("media-restore", { prefix: "t/tidak-ada/" })).status).toBe(404)
    await seed(media(1))
    expect(((await (await ops("media-copy")).json()) as { data: unknown }).data).toMatchObject({ copied: 1, complete: true })
  })
})

describe("missing or stale backup", () => {
  it("no binding: nothing runs, nothing throws, the ops view says so", async () => {
    const none = with_(undefined)
    expect(await copyIfDue(none, NOW)).toBeNull()
    expect(await copyToBackup(none, NOW)).toBeNull()
    expect(await restoreFromBackup(none, "t/")).toBeNull()
    expect(await mediaCopySignal(none, NOW)).toMatchObject({ state: "degraded", detail: expect.stringContaining("belum terpasang") as string })
  })

  it("a bound bucket that does not exist: the run fails with an alert and the ops view says so", async () => {
    expect(await copyIfDue(with_(gone), NOW)).toEqual({ copied: 0, existing: 0, failed: 1, complete: false })
    expect(await alerts("media_copy_failed")).toBe(1)
    expect(await mediaCopySignal(with_(gone), NOW)).toMatchObject({ state: "degraded", detail: expect.stringContaining("tidak bisa dibuka") as string })
  })

  it("no complete run for 26 h alerts, also when the first run never came; the marker is not shown as a success", async () => {
    const e = { DB: env.DB, GX_ENV: "staging" as const }
    const ctx = { snapshots: async () => [], fetchImpl: fetch }
    expect(await mediaCopyStale(e, NOW, ctx)).toBeNull()
    expect(await mediaCopySignal(env, NOW)).toMatchObject({ state: "unknown", lastAt: null })
    expect(await mediaCopyStale(e, NOW + 26 * H, ctx)).toBeNull()
    expect((await mediaCopyStale(e, NOW + 26 * H + 1, ctx))!.key).toBe("media_copy_stale")
    expect(await mediaCopySignal(env, NOW + 26 * H + 1)).toMatchObject({ state: "degraded", lastAt: null })
    await copyToBackup(env, NOW + 27 * H)
    expect(await mediaCopyStale(e, NOW + 28 * H, ctx)).toBeNull()
  })

  it("Super Admin sees the signal, and the success marker never appears as an alert", async () => {
    const admin = await adminSession()
    await copyToBackup(env, Date.now())
    const h = (await (await ownerGet("/sistem/kesehatan", admin)).json()) as { data: { signals: Array<{ id: string; state: string }> } }
    expect(h.data.signals.find((s) => s.id === "cadangan")).toMatchObject({ state: "healthy" })
    const o = (await (await ownerGet("/overview", admin)).json()) as { data: { alerts: Array<{ alert_key: string }> } }
    expect(o.data.alerts.map((a) => a.alert_key)).not.toContain(MEDIA_COPY_LAST_OK)
  })
})
