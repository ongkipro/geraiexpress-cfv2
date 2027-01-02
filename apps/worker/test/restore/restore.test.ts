// Restore of a real gerai (docs/runbooks/backups-and-restore.md): who may start it, the hold, the verified snapshot, the
// restart with its undo, the repair and the release. Bookmarks are faked (`helpers.ts`).
import { env, exports } from "cloudflare:workers"
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { consumeBulkBatch, type BulkMessage } from "../../src/bulk/service"
import { exportAll } from "../../src/cron/backup"
import { GeraiVaultDO } from "../../src/do/gerai-vault"
import { userTables } from "../../src/do/gerai-vault/backup"
import { readBackup } from "../../src/do/gerai-vault/backup/stream"
import { rotateSellerKey } from "../../src/do/gerai-vault/credentials/rotation"
import { openRestore, restoreSnapshotKey } from "../../src/do/gerai-vault/restore/state"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockLog, mockSeller, resetMock } from "../../src/mengantar/mock"
import { handleDoMigrate } from "../../src/ops/do-migrate"
import { handleTenantRestore } from "../../src/ops/tenant-restore"
import { writeFormat1 } from "../backup/format1"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"
import { configureWebhook, deliver } from "../webhooks/helpers"
import wrangler from "../../../../wrangler.jsonc?raw"
import { fakePitr, iso, OPS, pause, restoreCall, settle, superAdmin } from "./helpers"

beforeEach(async () => {
  resetMock()
  hostCache.clear()
  await env.DB.prepare("DELETE FROM auth_throttle").run()
})

type Gerai = Awaited<ReturnType<typeof checkoutGerai>>
const tenantStatus = (id: string) => env.DB.prepare("SELECT status FROM tenants WHERE id = ?").bind(id).first<string>("status")
const rows = <T extends Record<string, SqlStorageValue>>(tenantId: string, sql: string, ...a: SqlStorageValue[]) => runInDurableObject(vaultFor(env, tenantId), (_i: GeraiVaultDO, s) => s.storage.sql.exec<T>(sql, ...a).toArray())
const issue = async (t: Gerai, slug: string) => expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
const pay = async (t: Gerai, slug: string) => expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `pay-${slug}`)).status).toBeLessThan(300)
const providerWrites = () => mockLog.filter((c) => c.method !== "GET" && !/\/order\/estimate|simulation/.test(c.path)).length
/** Holds, waits out the settle time and restores to `at`. */
async function holdAndRestore(admin: Awaited<ReturnType<typeof superAdmin>>, t: Gerai, slug: string, at: number) {
  expect(await restoreCall(admin, slug, "hold")).toMatchObject({ status: 200, data: { state: "held" } })
  await settle(t.tenantId)
  expect(await restoreCall(admin, slug, "restore", { at: iso(at) })).toMatchObject({ status: 200, data: { state: "restored", error: null } })
}

describe("who may restore a gerai", () => {
  const raw = (body: unknown, token = "test-ops-token", e: Record<string, unknown> = {}) =>
    handleTenantRestore(new Request(OPS, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), { ...env, ...e } as unknown as Env)

  it("is refused without the ops token, and wherever the server switch is not exactly on", async () => {
    expect((await raw({ action: "status" }, "salah")).status).toBe(401)
    for (const TENANT_RESTORE of ["off", undefined, "", "ON", "true"]) {
      const r = await raw({ action: "status", slug: "x" }, "test-ops-token", { TENANT_RESTORE })
      expect(r.status).toBe(403)
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("RESTORE_DISABLED")
    }
    // The object checks the switch itself before it schedules a bookmark.
    const t = await checkoutGerai("plhmati")
    await fakePitr(t.tenantId)
    await t.vault.enterHold(t.tenantId, "r1")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => void ((i as unknown as { env: unknown }).env = { ...env, TENANT_RESTORE: "off" }))
    expect(await t.vault.restartInto(t.tenantId, "r1", { at: 1 }, "x")).toEqual({ ok: false, code: "RESTORE_DISABLED" })
  })

  it("is off in the production config", () => {
    const [before, production] = wrangler.split('"production": {') as [string, string]
    expect(production.match(/"TENANT_RESTORE": "(\w+)"/g)).toEqual(['"TENANT_RESTORE": "off"'])
    expect(before).toContain('"TENANT_RESTORE": "on"')
  })

  it("needs a Super Admin's own fresh code, a reason and the slug typed twice; a refusal changes nothing", async () => {
    const t = await checkoutGerai("plhsiapa")
    const admin = await superAdmin("siapa@pulih.test")
    const codeOf = async (extra: Record<string, unknown>) => (await restoreCall(admin, "plhsiapa", "hold", extra)).error?.code
    expect(await codeOf({ confirmSlug: "plhsiap" })).toBe("SLUG_NOT_CONFIRMED")
    expect(await codeOf({ reason: "" })).toBe("REASON_REQUIRED")
    expect(await codeOf({ code: "000000" })).toBe("TOTP_INVALID")
    expect(await codeOf({ admin: "plhsiapa@wh.test" })).toBe("FORBIDDEN") // the gerai's own owner
    expect(await restoreCall(admin, "plhsiapa", "restore", { at: iso(Date.now() - 1000) })).toMatchObject({ status: 422 }) // before the gerai existed
    expect(await restoreCall(admin, "plhsiapa", "restore", { at: "2026-12-25T09:30" })).toMatchObject({ error: { code: "INVALID_TIME" } }) // no time zone
    expect(await tenantStatus(t.tenantId)).toBe("active")
    expect(await openRestore(env.DB, t.tenantId)).toBeNull()
    expect((await t.vault.schemaState()).state).toBe("ok")
    // The same code cannot confirm a second step.
    const first = await restoreCall(admin, "plhsiapa", "hold")
    expect(first.status).toBe(200)
    const step = await env.DB.prepare("SELECT totp_last_step AS s FROM super_admins WHERE user_id = ?").bind(admin.id).first<number>("s")
    expect(step).toBeGreaterThan(0)
  })
})

describe("hold", () => {
  it("stops the gerai, its webhooks, timers and Paket Massal, and takes a verified snapshot beside the daily files", async () => {
    const t = await checkoutGerai("plhtahan")
    const admin = await superAdmin("tahan@pulih.test")
    const hook = await configureWebhook(t.cookie)
    const inv = await readyInv(t)
    await issue(t, inv)
    // Lets a delivery the alarm started end, and leaves one waiting: the snapshot holds it, so it must survive the test.
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox())
    await rows(t.tenantId, "INSERT INTO outbox (topic, entity_key, version, payload_json, next_attempt_at, created_at) VALUES ('shipment_index', ?, 998, '{}', 9999999999999, 1) RETURNING id", inv)
    const held = await restoreCall(admin, "plhtahan", "hold")
    expect(held).toMatchObject({ status: 200, data: { state: "held" } })
    expect(await tenantStatus(t.tenantId)).toBe("suspended")

    const row = (await openRestore(env.DB, t.tenantId))!
    expect(row).toMatchObject({ state: "held", prior_status: "active", requested_by: admin.id, snapshot_key: restoreSnapshotKey(t.tenantId, row.id) })
    const journal: unknown[] = []
    await readBackup((await env.BUCKET.get(row.snapshot_key!))!.body, { row: (table, _columns, cells) => void (table === "dispatch_journal" && journal.push(cells)) })
    expect(journal).toHaveLength(1)

    // Every feature call is refused; Mengantar is told to send the webhook again; nothing is published to D1.
    expect(await t.vault.shipmentDetail(t.tenantId, inv, "x")).toEqual({ ok: false, refused: "TENANT_NOT_READY" })
    expect((await deliver(hook.url, { cnote_no: "X", status_category: "DELIVERED" })).status).toBe(503)
    await rows(t.tenantId, "INSERT INTO outbox (topic, entity_key, version, payload_json, next_attempt_at, created_at) VALUES ('shipment_index', ?, 999, '{}', 1, 1) RETURNING id", inv)
    const waiting = await rows(t.tenantId, "SELECT COUNT(*) AS n FROM outbox")
    await runDurableObjectAlarm(t.vault)
    expect(await rows(t.tenantId, "SELECT COUNT(*) AS n FROM outbox")).toEqual(waiting)

    // The queued Paket Massal step waits as a new message; `retry()` would drop it after three tries.
    const sent: Array<{ m: BulkMessage; o: unknown }> = []
    const q = { ...env, BULK_QUEUE: { send: async (m: BulkMessage, o: unknown) => void sent.push({ m, o }) } } as unknown as Env
    for (const kind of ["check", "dispatch"] as const) {
      const body: BulkMessage = { kind, tenant_id: t.tenantId, batch_id: "b1" }
      let acked = 0
      await consumeBulkBatch({ messages: [{ body, ack: () => void acked++, retry: () => expect.unreachable() }] } as unknown as MessageBatch<BulkMessage>, q)
      expect(acked).toBe(1)
      expect(sent.pop()).toEqual({ m: body, o: { delaySeconds: 600 } })
    }

    // The daily export neither writes the half-way state as today's copy nor removes the snapshot.
    const later = Date.now() + 40 * 86_400_000
    expect((await exportAll(env, later)).failed).toEqual([])
    expect((await env.BUCKET.list({ prefix: `t/${t.tenantId}/backup/` })).objects).toEqual([])
    expect(await env.BUCKET.head(row.snapshot_key!)).not.toBeNull()
    await rows(t.tenantId, "DELETE FROM outbox WHERE version = 999 RETURNING id")

    // Nothing was restored: release gives back the earlier status and the timers.
    expect(await restoreCall(admin, "plhtahan", "release")).toMatchObject({ status: 200, data: { state: "released", status: "active" } })
    expect(await tenantStatus(t.tenantId)).toBe("active")
    expect((await t.vault.shipmentDetail(t.tenantId, inv, "x")).ok).toBe(true)
    // While a due alarm's handler runs, `getAlarm` answers null for a moment.
    await vi.waitFor(async () => expect(await runInDurableObject(t.vault, (_i, s) => s.storage.getAlarm())).not.toBeNull(), { timeout: 3_000 })
    // The snapshot holds customer data: it goes 35 days after the release, like the daily files.
    await exportAll(env, later)
    expect(await env.BUCKET.head(row.snapshot_key!)).toBeNull()
  })

  it("waits for running work, refuses a second hold, and Super Admin cannot activate the gerai meanwhile", async () => {
    const t = await checkoutGerai("plhsibuk")
    const admin = await superAdmin("sibuk@pulih.test")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => void (i as unknown as { dispatching: Set<string> }).dispatching.add("inv0001"))
    expect(await restoreCall(admin, "plhsibuk", "hold")).toMatchObject({ status: 409, error: { code: "WORK_RUNNING" } })
    // Already on hold while it waits, so nothing new starts; the same request goes on once the work has ended.
    expect(await t.vault.settingsView(t.tenantId)).toEqual({ ok: false, refused: "TENANT_NOT_READY" })
    expect((await openRestore(env.DB, t.tenantId))!.state).toBe("holding")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => (i as unknown as { dispatching: Set<string> }).dispatching.clear())
    expect(await restoreCall(admin, "plhsibuk", "hold")).toMatchObject({ status: 200, data: { state: "held" } })
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_restores WHERE tenant_id = ?").bind(t.tenantId).first<number>("n"))).toBe(1)
    // Requests from before the hold get a minute to end.
    expect(await restoreCall(admin, "plhsibuk", "restore", { at: iso(Date.now()) })).toMatchObject({ status: expect.any(Number), error: { code: expect.stringMatching(/HOLD_SETTLING|INVALID_TIME/) } })

    const { createSession } = await import("../../src/auth/session")
    const s = await createSession(env, { userId: admin.id, ctx: "owner", activeTenantId: null, deviceHash: null, userAgent: null, now: Date.now() })
    await s.statement.run()
    await env.DB.prepare("UPDATE sessions SET aal = 'aal2', totp_verified_at = ? WHERE user_id = ?").bind(Date.now(), admin.id).run()
    const O = "http://owner.geraiexpress.localhost:8787"
    const res = await exports.default.fetch(`${O}/api/owner/gerai/plhsibuk/status`, { method: "POST", headers: { origin: O, cookie: `dev_ge_owner=${s.token}`, "content-type": "application/json" }, body: JSON.stringify({ status: "active", reason: "buka lagi" }) })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("RESTORE_OPEN")
    expect(await tenantStatus(t.tenantId)).toBe("suspended")
  })

  it("a repeated hold is in the audit log with its own admin and reason (F5)", async () => {
    const t = await checkoutGerai("plhtahan2")
    const [one, two] = [await superAdmin("tahan2a@pulih.test"), await superAdmin("tahan2b@pulih.test")]
    expect((await restoreCall(one, "plhtahan2", "hold", { reason: "tahan pertama" })).status).toBe(200)
    expect((await restoreCall(two, "plhtahan2", "hold", { reason: "snapshot baru" })).status).toBe(200)
    const log = (await env.DB.prepare("SELECT * FROM audit_logs WHERE tenant_id = ? AND action = 'tenant.restore.hold' ORDER BY at, rowid").bind(t.tenantId).all<Record<string, unknown>>()).results
    expect(log).toHaveLength(2)
    expect(JSON.stringify(log[1])).toContain(two.id)
    expect(JSON.stringify(log[1])).toContain("snapshot baru")
    expect(JSON.stringify(log[1])).toMatch(/repeat.*held/)
  })

  it("lets a running key rotation finish before the object is held", async () => {
    const t = await checkoutGerai("plhkunci")
    await t.vault.beginKeyRotation(t.tenantId, { actorId: "x", reason: "uji", now: Date.now() })
    expect(await restoreCall(await superAdmin("kunci@pulih.test"), "plhkunci", "hold")).toMatchObject({ status: 409, error: { code: "KEY_ROTATING" } })
    expect((await t.vault.connectionView(t.tenantId)).ok).toBe(true)
  })
})

describe("hold, continued", () => {
  it("Paket Massal waits while the hold is still being taken, and when the hold ends a step half-way", async () => {
    const t = await checkoutGerai("plhantre")
    const admin = await superAdmin("antre@pulih.test")
    const body: BulkMessage = { kind: "dispatch", tenant_id: t.tenantId, batch_id: "b1" }
    const step = async (before?: () => Promise<unknown>, over: Record<string, unknown> = {}) => {
      const sent: unknown[] = []
      const DB = before
        ? { prepare: (q: string) => { const st = env.DB.prepare(q); return q.includes("masking_enabled") ? { bind: () => ({ first: async () => (await before(), null) }) } : st } }
        : env.DB
      const e = { ...env, DB, BULK_QUEUE: { send: async (m: BulkMessage) => void sent.push(m) }, ...over } as unknown as Env
      await consumeBulkBatch({ messages: [{ body, ack: () => undefined, retry: () => expect.unreachable() }] } as unknown as MessageBatch<BulkMessage>, e)
      return sent
    }
    expect(await step()).toEqual([]) // no restore: an unknown batch simply ends
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => void (i as unknown as { dispatching: Set<string> }).dispatching.add("inv0001"))
    // The gerai is put on hold after the consumer looked, before the object is asked.
    expect(await step(async () => expect((await restoreCall(admin, "plhantre", "hold")).error?.code).toBe("WORK_RUNNING"))).toEqual([body])
    expect((await openRestore(env.DB, t.tenantId))!.state).toBe("holding")
    // D1 alone decides then: a rolled-back object that forgot its hold is not even asked.
    expect(await step(undefined, { GERAI_VAULT: undefined })).toEqual([body])
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => (i as unknown as { dispatching: Set<string> }).dispatching.clear())
    expect((await restoreCall(admin, "plhantre", "release")).status).toBe(200)
  })

  it("a Paket Massal step that would be retried during a hold is postponed instead: its last retry never drops the batch", async () => {
    const t = await checkoutGerai("plhakhir")
    const admin = await superAdmin("akhir@pulih.test")
    const held = async () => expect((await restoreCall(admin, "plhakhir", "hold")).status).toBe(200)
    const step = async (kind: BulkMessage["kind"], vault: Record<string, unknown>) => {
      const out: string[] = []
      const e = { ...env, GERAI_VAULT: { getByName: () => vault }, BULK_QUEUE: { send: async (_m: unknown, o: { delaySeconds: number }) => void out.push(`send ${o.delaySeconds}`) } } as unknown as Env
      await consumeBulkBatch({ queue: "gx-bulk", messages: [{ attempts: 4, body: { kind, tenant_id: t.tenantId, batch_id: "b1" }, ack: () => out.push("ack"), retry: () => out.push("retry") }] } as unknown as MessageBatch<BulkMessage>, e)
      expect((await restoreCall(admin, "plhakhir", "release")).status).toBe(200)
      return out
    }
    // The hold lands after the consumer looked: nothing was checked, nothing was sent, or the object was restarted.
    expect(await step("check", { defaultOutlet: async () => (await held(), { ok: false, refused: "TENANT_NOT_READY" }) })).toEqual(["send 600", "ack"])
    expect(await step("dispatch", { bulkDispatch: async () => (await held(), { ok: true, value: { issued: 0, held: 0, failed: 0, more: true } }) })).toEqual(["send 600", "ack"])
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined)
    expect(await step("check", { defaultOutlet: async () => (await held(), Promise.reject(new Error("restarted"))) })).toEqual(["send 600", "ack"])
    log.mockRestore()
  })

  it("data that moved during the hold asks for a new snapshot, not for a repair that is impossible there", async () => {
    const t = await checkoutGerai("plhgeser")
    const admin = await superAdmin("geser@pulih.test")
    expect((await restoreCall(admin, "plhgeser", "hold")).status).toBe(200)
    await rows(t.tenantId, "INSERT INTO packing_items (id, name, price_idr, updated_at) VALUES ('p1', 'Kardus', 3000, 1) RETURNING id")
    expect(await restoreCall(admin, "plhgeser", "release")).toMatchObject({ status: 409, error: { code: "SNAPSHOT_STALE" } })
    expect((await restoreCall(admin, "plhgeser", "hold")).status).toBe(200)
    expect((await restoreCall(admin, "plhgeser", "release")).status).toBe(200)
  })

  it("do:migrate leaves a gerai with an open restore alone, and its object refuses to be set up again", async () => {
    const t = await checkoutGerai("plhmigrasi")
    const admin = await superAdmin("migrasi@pulih.test")
    expect((await restoreCall(admin, "plhmigrasi", "hold")).status).toBe(200)
    const migrate = (dryRun = false) => handleDoMigrate(new Request("http://owner.geraiexpress.localhost:8787/internal/ops/do-migrate", { method: "POST", headers: { authorization: "Bearer test-ops-token" }, body: JSON.stringify({ cursor: "wh-plhmigras", batch: 1, dryRun }) }), env)
    const progress = () => env.DB.prepare("SELECT state FROM tenant_schema_versions WHERE tenant_id = ?").bind(t.tenantId).first("state")
    const skipped = (why: string) => ({ data: { migrated: 0, alreadyCurrent: 0, failed: null, report: [`${t.tenantId}: skipped (${why})`] } })
    expect(await (await migrate()).json()).toMatchObject(skipped("restore open"))
    // The check before a deploy counts every line of a dry run as an object whose schema is behind; this one is current.
    expect(await (await migrate(true)).json()).toMatchObject({ data: { alreadyCurrent: 1, failed: null, report: [] } })
    // As after a restore to a moment before the object was set up: nothing but the hold.
    await runInDurableObject(t.vault, (_i, s) => {
      for (const n of userTables(s.storage.sql)) s.storage.sql.exec(`DROP TABLE "${n}"`)
    })
    expect(await (await migrate()).json()).toMatchObject(skipped("restore open"))
    expect(await t.vault.migrate(t.tenantId)).toEqual({ ok: false, refused: "TENANT_NOT_READY" })
    expect((await t.vault.schemaState()).tenantId).toBeNull()
    expect(await progress()).toBeNull()
    // The hold landed after the list was read: the object's refusal is not a failed migration.
    await env.DB.prepare("UPDATE tenant_restores SET state = 'released' WHERE tenant_id = ?").bind(t.tenantId).run()
    expect(await (await migrate()).json()).toMatchObject(skipped("refused by the object: on hold, or a hold cannot be ruled out"))
    expect(await progress()).toBeNull()
  })

  it("names the snapshot before it is written, so one from a hold that failed is deleted in time too", async () => {
    const t = await checkoutGerai("plhyatim")
    const admin = await superAdmin("yatim@pulih.test")
    const o = (i: GeraiVaultDO) => i as unknown as { verifyExport?: unknown }
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => void (o(i).verifyExport = async () => false))
    expect(await restoreCall(admin, "plhyatim", "hold")).toMatchObject({ status: 409, error: { code: "SNAPSHOT_UNVERIFIED" } })
    // The daily export reads its file back the same way.
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => void delete o(i).verifyExport)
    const row = (await openRestore(env.DB, t.tenantId))!
    const key = restoreSnapshotKey(t.tenantId, row.id)
    expect(row).toMatchObject({ state: "holding", snapshot_checksum: null })
    expect(await env.BUCKET.head(key)).not.toBeNull()
    expect((await restoreCall(admin, "plhyatim", "release")).status).toBe(200)
    await exportAll(env, Date.now() + 40 * 86_400_000)
    expect(await env.BUCKET.head(key)).toBeNull()
  })

  it("a gerai whose object was never set up is refused before it is suspended; one already stuck there can be released", async () => {
    const admin = await superAdmin("kosong@pulih.test")
    await env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('plh-kosong', 'plhkosong', 'Kosong', 'active', 1, 1)").run()
    expect(await restoreCall(admin, "plhkosong", "hold")).toMatchObject({ status: 409, error: { code: "NOT_PROVISIONED" } })
    expect(await openRestore(env.DB, "plh-kosong")).toBeNull()
    expect(await tenantStatus("plh-kosong")).toBe("active")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_restores (id, tenant_id, state, prior_status, reason, requested_by, created_at, updated_at) VALUES ('macet1', 'plh-kosong', 'holding', 'active', 'x', 'x', 1, 1)"),
      env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = 'plh-kosong'"),
    ])
    expect(await restoreCall(admin, "plhkosong", "release")).toMatchObject({ status: 200, data: { state: "released", status: "active" } })
    expect(await tenantStatus("plh-kosong")).toBe("active")
  })

  it("an interrupted request is settled, alarm included, before the snapshot is written", async () => {
    const t = await checkoutGerai("plhurut")
    await t.vault.enterHold(t.tenantId, "r-urut")
    await env.DB.prepare("INSERT INTO tenant_restores (id, tenant_id, state, prior_status, reason, requested_by, created_at, updated_at) VALUES ('r-urut', ?, 'holding', 'active', 'x', 'x', 1, 1)").bind(t.tenantId).run()
    const order: string[] = []
    await runInDurableObject(t.vault, async (i: GeraiVaultDO) => {
      const o = i as unknown as { adoptInterrupted: unknown; writeExport: (...a: unknown[]) => Promise<unknown> }
      const write = o.writeExport.bind(i)
      o.adoptInterrupted = async () => (await pause(), void order.push("settled"))
      o.writeExport = async (...a) => (order.push("written"), write(...a))
      expect(await i.holdSnapshot(t.tenantId, "r-urut")).toMatchObject({ ok: true })
    })
    expect(order).toEqual(["settled", "written"])
  })

  it("a snapshot that cannot be deleted does not cost anybody the daily export", async () => {
    const t = await checkoutGerai("plhhapus")
    await env.DB.prepare("INSERT INTO tenant_restores (id, tenant_id, state, prior_status, reason, requested_by, snapshot_key, created_at, updated_at, released_at) VALUES ('old1', ?, 'released', 'active', 'x', 'x', 't/x/restore/old1.json.gz', 1, 1, 1)").bind(t.tenantId).run()
    const e = { ...env, BUCKET: { delete: async () => Promise.reject(new Error("R2 down")) } } as unknown as Env
    expect((await exportAll(e, Date.now())).failed).toEqual([])
    expect((await env.BUCKET.list({ prefix: `t/${t.tenantId}/backup/` })).objects).toHaveLength(1)
    expect(await env.DB.prepare("SELECT snapshot_key FROM tenant_restores WHERE id = 'old1'").first("snapshot_key")).not.toBeNull()
    await env.DB.prepare("DELETE FROM tenant_restores WHERE id = 'old1'").run()
  })
})

describe("restore and undo", () => {
  it("a late hold call never replaces the snapshot with rolled-back data, and the daily export skips an object that forgot its hold", async () => {
    const t = await checkoutGerai("plhtelat")
    const admin = await superAdmin("telat@pulih.test")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await readyInv(t)
    await holdAndRestore(admin, t, "plhtelat", at)
    const row = (await openRestore(env.DB, t.tenantId))!
    expect(await t.vault.holdSnapshot(t.tenantId, row.id)).toEqual({ ok: false, code: "STATE_CHANGED" })
    // As after the restart, before anything put the hold back.
    await runInDurableObject(t.vault, (i, s) => {
      s.storage.kv.delete("restore_hold")
      ;(i as unknown as { holdChecked: boolean }).holdChecked = false
    })
    expect(await t.vault.exportBackup(t.tenantId)).toMatchObject({ ok: true, value: { skipped: true } })
    expect((await env.BUCKET.list({ prefix: `t/${t.tenantId}/backup/` })).objects).toEqual([])
    expect(await restoreCall(admin, "plhtelat", "repair")).toMatchObject({ data: { state: "repaired" } })
  })

  it("rolls the object back, keeps the hold through the restart, and undo returns exactly the snapshot", async () => {
    const t = await checkoutGerai("plhbalik")
    const admin = await superAdmin("balik@pulih.test")
    const hook = await configureWebhook(t.cookie)
    const before = await readyInv(t)
    await pause()
    const pitr = await fakePitr(t.tenantId)
    const at = await pitr.mark()
    await pause()
    const after = await readyInv(t)
    await issue(t, after)

    await holdAndRestore(admin, t, "plhbalik", at)
    expect(await rows(t.tenantId, "SELECT slug FROM shipments WHERE slug IN (?, ?)", before, after)).toEqual([{ slug: before }])
    const row = (await openRestore(env.DB, t.tenantId))!
    expect(row.undo_bookmark).not.toBeNull()
    expect(row.target_at).toBe(at)
    // Not repaired: it cannot go back to work.
    expect(await restoreCall(admin, "plhbalik", "release")).toMatchObject({ status: 409, error: { code: "WRONG_STEP" } })
    expect(await tenantStatus(t.tenantId)).toBe("suspended")

    const undone = await restoreCall(admin, "plhbalik", "undo")
    expect(undone).toMatchObject({ status: 200, data: { state: "undone", matchesSnapshot: true, error: null } })
    expect(await rows(t.tenantId, "SELECT dispatch_state FROM shipments WHERE slug = ?", after)).toEqual([{ dispatch_state: "issued" }])
    // Undone data is the snapshot, so it may be restored again or go back to work.
    await settle(t.tenantId)
    expect(await restoreCall(admin, "plhbalik", "restore", { at: iso(at) })).toMatchObject({ status: 200, data: { state: "restored" } })
    expect(await restoreCall(admin, "plhbalik", "undo")).toMatchObject({ status: 200, data: { state: "undone", matchesSnapshot: true } })
    expect(await restoreCall(admin, "plhbalik", "release")).toMatchObject({ status: 200, data: { state: "released" } })
    expect((await deliver(hook.url, { cnote_no: "X", status_category: "DELIVERED" })).status).toBe(200)
    const audit = (await env.DB.prepare("SELECT action, reason FROM audit_logs WHERE tenant_id = ? ORDER BY at, rowid").bind(t.tenantId).all<{ action: string; reason: string }>()).results
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["tenant.restore.hold", "tenant.restore.restore_done", "tenant.restore.undo_done", "tenant.restore.release"]))
    expect(audit.every((a) => a.reason === "uji pemulihan data")).toBe(true)
  })

  it("a webhook, an alarm or a queue message that wakes the rolled-back object first finds the hold in D1", async () => {
    const t = await checkoutGerai("plhbangun")
    const admin = await superAdmin("bangun@pulih.test")
    const hook = await configureWebhook(t.cookie)
    expect((await restoreCall(admin, "plhbangun", "hold")).status).toBe(200)
    await rows(t.tenantId, "INSERT INTO outbox (topic, entity_key, version, payload_json, next_attempt_at, created_at) VALUES ('shipment_index', 'abcdefg', 1, '{}', 1, 1) RETURNING id")
    // As after the restart: the object's own hold is gone and a new instance starts.
    const wake = async () => {
      await runInDurableObject(t.vault, (_i, s) => void s.storage.kv.delete("restore_hold"))
      await evictDurableObject(t.vault)
    }
    await wake()
    expect((await deliver(hook.url, { cnote_no: "X", status_category: "DELIVERED" })).status).toBe(503)
    await wake()
    expect(await t.vault.bulkDispatch(t.tenantId, "b1", { maskingEnabled: false, dailyQuota: null })).toEqual({ ok: false, refused: "TENANT_NOT_READY" })
    await wake()
    expect(await t.vault.financeSync(t.tenantId, "cron")).toEqual({ ok: false, refused: "TENANT_NOT_READY" })
    await wake()
    const waiting = await rows(t.tenantId, "SELECT COUNT(*) AS n FROM outbox")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.alarm())
    expect(await rows(t.tenantId, "SELECT COUNT(*) AS n FROM outbox")).toEqual(waiting)
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.kv.get("restore_hold"))).toBe((await openRestore(env.DB, t.tenantId))!.id)
  })

  it("a call that looks for the hold only in the object finds it after the restart (F3)", async () => {
    const t = await checkoutGerai("plhpagi")
    const admin = await superAdmin("pagi@pulih.test")
    expect((await restoreCall(admin, "plhpagi", "hold")).status).toBe(200)
    const note = { kind: "system" as const, audience: "owner" as const, title: "x", body: null, link: null, dedupeKey: "k" }
    for (const call of [() => t.vault.addNotification(t.tenantId, note, 1), () => t.vault.pendingKeyRotation(t.tenantId), () => t.vault.returnsElsewhere(t.tenantId)]) {
      await runInDurableObject(t.vault, (_i, s) => void s.storage.kv.delete("restore_hold"))
      await evictDurableObject(t.vault)
      expect(await call()).toEqual({ ok: false, refused: "TENANT_NOT_READY" })
    }
  })

  it("a start without D1: refused where a restore can run, until D1 answers; served where the switch is off (F3)", async () => {
    const t = await checkoutGerai("plhputus")
    const note = { kind: "system" as const, audience: "owner" as const, title: "x", body: null, link: null, dedupeKey: "k" }
    for (const [TENANT_RESTORE, silent, first] of [["on", false, { ok: false, refused: "TENANT_NOT_READY" }], ["off", false, { ok: true }], ["off", true, { ok: true }]] as const) {
      await runInDurableObject(t.vault, async (_i, state) => {
        let down = true
        const DB = { prepare: (q: string) => (!down ? env.DB.prepare(q) : silent ? { bind: () => ({ first: () => new Promise(() => undefined) }) } : (() => { throw new Error("D1 unavailable") })()) } // prettier-ignore
        const started = Date.now()
        const o = new GeraiVaultDO(state, { ...env, DB, TENANT_RESTORE } as unknown as Env)
        await state.blockConcurrencyWhile(async () => undefined)
        if (silent) expect(Date.now() - started).toBeLessThan(5_000)
        expect(await o.addNotification(t.tenantId, note, 1)).toMatchObject(first)
        down = false
        // The refused call asked again; the next one is served.
        await vi.waitFor(async () => expect(await o.addNotification(t.tenantId, note, 1)).toMatchObject({ ok: true }))
      })
    }
    // With D1 back, a hold is found whatever the switch says.
    await env.DB.prepare("INSERT INTO tenant_restores (id, tenant_id, state, prior_status, reason, requested_by, created_at, updated_at) SELECT 'rputus', ?1, 'restored', 'active', 'x', user_id, 1, 1 FROM tenant_members WHERE tenant_id = ?1 LIMIT 1").bind(t.tenantId).run()
    await runInDurableObject(t.vault, async (_i, state) => {
      const o = new GeraiVaultDO(state, { ...env, TENANT_RESTORE: "off" } as unknown as Env)
      await state.blockConcurrencyWhile(async () => undefined)
      expect(await o.addNotification(t.tenantId, note, 1)).toEqual({ ok: false, refused: "TENANT_NOT_READY" })
    })
  })

  it("refuses a restore when the data moved after the snapshot; a new snapshot allows it", async () => {
    const t = await checkoutGerai("plhbasi")
    const admin = await superAdmin("basi@pulih.test")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    expect((await restoreCall(admin, "plhbasi", "hold")).status).toBe(200)
    await settle(t.tenantId)
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("INSERT INTO packing_items (id, name, price_idr, updated_at) VALUES ('p1', 'Kardus', 3000, 1)"))
    expect(await restoreCall(admin, "plhbasi", "restore", { at: iso(at) })).toMatchObject({ status: 409, error: { code: "SNAPSHOT_STALE" } })
    expect(pitr.restarts).toBe(0)
    expect((await restoreCall(admin, "plhbasi", "hold")).status).toBe(200)
    expect(await restoreCall(admin, "plhbasi", "restore", { at: iso(at) })).toMatchObject({ status: 200, data: { state: "restored" } })
  })

  it("a restart that did not roll back is reported as such and never counted as a restore", async () => {
    const t = await checkoutGerai("plhgagal")
    const admin = await superAdmin("gagal@pulih.test")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    expect((await restoreCall(admin, "plhgagal", "hold")).status).toBe(200)
    await settle(t.tenantId)
    pitr.broken = true
    expect(await restoreCall(admin, "plhgagal", "restore", { at: iso(at) })).toMatchObject({ status: 200, data: { state: "held", error: "RESTORE_NOT_APPLIED" } })
    pitr.broken = false
    expect(await restoreCall(admin, "plhgagal", "restore", { at: iso(at) })).toMatchObject({ status: 200, data: { state: "restored", error: null } })
  })
})

describe("repair and release", () => {
  it("a restore point inside an earlier restore is repaired again instead of trusting that one's report", async () => {
    const t = await checkoutGerai("plhulang")
    const admin = await superAdmin("ulang@pulih.test")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await holdAndRestore(admin, t, "plhulang", at)
    expect(await restoreCall(admin, "plhulang", "repair")).toMatchObject({ data: { state: "repaired" } })
    const inside = await pitr.mark() // on hold and repaired by the first restore
    expect((await restoreCall(admin, "plhulang", "release")).status).toBe(200)
    await pause()
    const inv = await readyInv(t)
    await issue(t, inv)
    await holdAndRestore(admin, t, "plhulang", inside)
    expect(await restoreCall(admin, "plhulang", "repair")).toMatchObject({ data: { state: "repaired", report: { invs: [inv] } } })
    expect((await restoreCall(admin, "plhulang", "release")).status).toBe(200)
    expect(await rows(t.tenantId, "SELECT dispatch_state FROM shipments WHERE slug = ?", inv)).toEqual([{ dispatch_state: "issued" }])
  })

  it("a customer's pre-booking made after the restore point stays, and a closed customer display stays closed", async () => {
    const t = await checkoutGerai("plhqr")
    const admin = await superAdmin("qr@pulih.test")
    const display = "INSERT INTO customer_display_sessions (id, token_hash, created_by_user_id, state_json, state_updated_at, created_at, expires_at) VALUES ('d1', ?, 'k1', '{}', 1, 1, ?) RETURNING id"
    await rows(t.tenantId, display, "a".repeat(64), Date.now() + 3600_000)
    await rows(t.tenantId, "INSERT INTO booking_numbers (phone_hash, id, last4, missed, missed_since, updated_at) VALUES ('h1', 'n1', '0000', 1, 1, 1) RETURNING id")
    await rows(t.tenantId, `INSERT INTO situs_settings (id, tenant_id, config_json, updated_at) VALUES (1, ?, '{"listed":true,"tagline":"Dekat pasar"}', 1) RETURNING id`, t.tenantId)
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await rows(t.tenantId, "UPDATE customer_display_sessions SET revoked_at = 5 RETURNING id")
    // Marked as spam after the restore point, on a number the older copy already knows.
    await rows(t.tenantId, "UPDATE booking_numbers SET blocked_until = 9000000000000, blocked_by = 'u1' RETURNING id")
    await rows(t.tenantId, `UPDATE situs_settings SET config_json = '{"listed":false,"listedByOwner":true}' RETURNING id`)
    await rows(t.tenantId, "INSERT INTO inv_slugs (slug, purpose, created_at) VALUES ('abcdefg', 'minisite_qr', 1) RETURNING slug")
    await rows(t.tenantId, "INSERT INTO minisite_drafts (slug, tenant_id, cod, sender_name, sender_phone, recipient_name, recipient_phone, recipient_area_id, recipient_street, content, weight_gram, ip_hash, created_at, expires_at) VALUES ('abcdefg', ?, 0, 'A', '08', 'B', '08', 'x', 'Jl', 'Baju', 1000, 'h', 1, ?) RETURNING slug", t.tenantId, Date.now() + 3600_000)
    await holdAndRestore(admin, t, "plhqr", at)
    expect(await restoreCall(admin, "plhqr", "repair")).toMatchObject({ data: { state: "repaired" } })
    expect(await rows(t.tenantId, "SELECT slug FROM minisite_drafts")).toEqual([{ slug: "abcdefg" }])
    expect(await rows(t.tenantId, "SELECT blocked_until FROM booking_numbers")).toEqual([{ blocked_until: 9000000000000 }])
    // DEC-416: the content comes back, a gerai taken off the map does not.
    expect(await rows(t.tenantId, "SELECT config_json AS j FROM situs_settings")).toEqual([{ j: '{"listed":false,"tagline":"Dekat pasar","listedByOwner":true}' }])
    expect(await rows(t.tenantId, "SELECT id FROM customer_display_sessions WHERE revoked_at IS NULL")).toEqual([])
  })

  it("brings back INV, money and key from after the restore point, never calls Mengantar to write, and D1 follows", async () => {
    const t = await checkoutGerai("plhutuh")
    const admin = await superAdmin("utuh@pulih.test")
    const early = await readyInv(t) // draft at the restore point, issued and paid after it
    const cancelled = await readyInv(t) // issued before, cancelled after
    await issue(t, cancelled)
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await issue(t, early)
    await pay(t, early)
    const late = await readyInv(t) // created, issued and paid after
    await issue(t, late)
    await pay(t, late)
    expect((await post(`/shipments/${cancelled}/cancel`, t.cookie, { reason: "batal kirim" })).status).toBe(200)
    expect(await rotateSellerKey(env, { tenantId: t.tenantId, actorId: "sa", reason: "uji", now: Date.now() })).toMatchObject({ state: "rotated" })
    // The damage the restore is for: a wrong setting and a lost contact.
    await rows(t.tenantId, "UPDATE recipient_contacts SET name = 'RUSAK' WHERE id = ? RETURNING id", t.recipient)
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 1000))
    const conn = await rows<{ encrypted_api_key: string }>(t.tenantId, "SELECT encrypted_api_key, key_version, webhook_path_token FROM mengantar_connections")
    const receipts = await rows(t.tenantId, "SELECT id, amount_idr FROM counter_receipts ORDER BY id")
    const states = await rows(t.tenantId, "SELECT slug, dispatch_state, awb_number, counter_payment_status, status FROM shipments ORDER BY slug")
    expect(receipts).toHaveLength(2)

    await holdAndRestore(admin, t, "plhutuh", at)
    expect(await rows(t.tenantId, "SELECT id FROM counter_receipts")).toEqual([])
    const writes = providerWrites()
    const repaired = await restoreCall(admin, "plhutuh", "repair")
    expect(repaired).toMatchObject({ status: 200, data: { state: "repaired", unresolved: [] } })
    const report = repaired.data!.report as { invs: string[]; receipts: string[]; providerCalls: string[]; keptRestored: Record<string, number> }
    expect(report.invs.sort()).toEqual([early, late, cancelled].sort())
    expect(report.receipts.sort()).toEqual([early, late].sort())
    expect(report.providerCalls).toHaveLength(3)
    expect(report.keptRestored).toMatchObject({ recipient_contacts: 1 })
    expect(providerWrites()).toBe(writes)

    // Facts are back, the damage is not, and the newest key and webhook address stay.
    expect(await rows(t.tenantId, "SELECT slug, dispatch_state, awb_number, counter_payment_status, status FROM shipments ORDER BY slug")).toEqual(states)
    expect(await rows(t.tenantId, "SELECT id, amount_idr FROM counter_receipts ORDER BY id")).toEqual(receipts)
    expect(await rows(t.tenantId, "SELECT encrypted_api_key, key_version, webhook_path_token FROM mengantar_connections")).toEqual(conn)
    expect(await rows(t.tenantId, "SELECT name FROM recipient_contacts WHERE id = ?", t.recipient)).toEqual([{ name: "Rina Kartika" }])

    expect(await restoreCall(admin, "plhutuh", "release")).toMatchObject({ status: 200, data: { state: "released", status: "active" } })
    // Issuing again finds the order instead of making a second one.
    const created = mockSeller.createCalls
    await issue(t, late)
    expect(mockSeller.createCalls).toBe(created)

    // A change after the release still reaches D1: its version is past what D1 already held.
    const mine = await rows<{ slug: string; status: string; awb_number: string | null; index_version: number }>(t.tenantId, "SELECT slug, status, awb_number, index_version FROM shipments")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 1000))
    for (const s of mine) {
      const d = await env.DB.prepare("SELECT status, awb_number, version FROM shipment_index WHERE tenant_id = ? AND slug = ?").bind(t.tenantId, s.slug).first<{ status: string; awb_number: string | null; version: number }>()
      expect(d, s.slug).toMatchObject({ status: s.status, awb_number: s.awb_number })
      expect(s.index_version).toBeGreaterThanOrEqual(d!.version)
    }
    const today = await env.DB.prepare("SELECT shipments, cancelled FROM tenant_daily_stats WHERE tenant_id = ? ORDER BY day DESC LIMIT 1").bind(t.tenantId).first()
    expect(today).toEqual({ shipments: 2, cancelled: 1 })
  })

  it("an INV whose create was refused after the restore point gets the next key, not the used one", async () => {
    const t = await checkoutGerai("plhnomor")
    const admin = await superAdmin("nomor@pulih.test")
    const inv = await readyInv(t)
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    mockFaults.order = "validation_error"
    expect((await post(`/shipments/${inv}/dispatch`, t.cookie, {})).status).toBe(422)
    await holdAndRestore(admin, t, "plhnomor", at)
    expect(await rows(t.tenantId, "SELECT idempotency_key FROM dispatch_journal")).toEqual([])
    expect(await restoreCall(admin, "plhnomor", "repair")).toMatchObject({ data: { state: "repaired", unresolved: [] } })
    expect((await restoreCall(admin, "plhnomor", "release")).status).toBe(200)
    await issue(t, inv)
    expect((await rows<{ k: string }>(t.tenantId, "SELECT idempotency_key AS k FROM dispatch_journal ORDER BY created_at")).map((r) => r.k)).toEqual([`gx-${inv}-1`, `gx-${inv}-2`])
  })

  it("an order Mengantar cannot confirm keeps the gerai on hold until it is read, or a person has checked it", async () => {
    const t = await checkoutGerai("plhsisa")
    const admin = await superAdmin("sisa@pulih.test")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    const read = await readyInv(t)
    await issue(t, read)
    const gone = await readyInv(t)
    await issue(t, gone)
    const codeOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark?.toUpperCase() === slug.toUpperCase())!.ORDER_ID
    mockFaults.readBackFailFor = new Set([codeOf(read)])
    mockCreated.get(codeOf(gone))!.isDeleted = true // deleted in Mengantar's own dashboard
    await holdAndRestore(admin, t, "plhsisa", at)
    const first = await restoreCall(admin, "plhsisa", "repair", { accept: [read, gone] })
    // Nothing can be accepted before it was read once.
    expect((first.data!.unresolved as Array<{ slug: string; why: string }>).sort((a, b) => a.why.localeCompare(b.why))).toEqual([{ slug: gone, why: "ORDER_NOT_FOUND" }, { slug: read, why: "READ_FAILED" }])
    expect(await restoreCall(admin, "plhsisa", "release")).toMatchObject({ status: 409, error: { code: "WRONG_STEP" } })
    // The object refuses by itself as well.
    const row = (await openRestore(env.DB, t.tenantId))!
    expect(await t.vault.leaveHold(t.tenantId, row.id, row.snapshot_checksum)).toEqual({ ok: false, code: "UNRESOLVED" })
    delete mockFaults.readBackFailFor
    expect(await restoreCall(admin, "plhsisa", "repair")).toMatchObject({ data: { state: "restored", unresolved: [{ slug: gone, why: "ORDER_NOT_FOUND" }] } })
    expect(await restoreCall(admin, "plhsisa", "repair", { accept: [gone] })).toMatchObject({ data: { state: "repaired", unresolved: [] } })
    expect(await rows(t.tenantId, "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'tenant.restore_accept'")).toEqual([{ n: 1 }])
    expect((await restoreCall(admin, "plhsisa", "release")).status).toBe(200)
  })

  it("a repaired restore can still be undone, and a changed snapshot is not used", async () => {
    const t = await checkoutGerai("plhubah")
    const admin = await superAdmin("ubah@pulih.test")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    const inv = await readyInv(t)
    await issue(t, inv)
    await holdAndRestore(admin, t, "plhubah", at)
    const row = (await openRestore(env.DB, t.tenantId))!
    const good = await (await env.BUCKET.get(row.snapshot_key!))!.arrayBuffer()
    await env.BUCKET.put(row.snapshot_key!, "rusak")
    expect(await restoreCall(admin, "plhubah", "repair")).toMatchObject({ status: 409, error: { code: "SNAPSHOT_UNVERIFIED" } })
    await env.BUCKET.put(row.snapshot_key!, good)
    expect(await restoreCall(admin, "plhubah", "repair")).toMatchObject({ data: { state: "repaired" } })
    expect(await restoreCall(admin, "plhubah", "undo")).toMatchObject({ data: { state: "undone", matchesSnapshot: true } })
    expect((await restoreCall(admin, "plhubah", "release")).status).toBe(200)
    expect(await rows(t.tenantId, "SELECT dispatch_state FROM shipments WHERE slug = ?", inv)).toEqual([{ dispatch_state: "issued" }])
  })

  it("parcels handed over, returns taken in and shifts closed after the restore point stay so, and a cut-off release goes on", async () => {
    const t = await checkoutGerai("plhkonter")
    const admin = await superAdmin("konter@pulih.test")
    const handed = await readyInv(t)
    const returned = await readyInv(t)
    const polled = await readyInv(t)
    await issue(t, polled)
    await issue(t, handed)
    await issue(t, returned)
    await rows(t.tenantId, "INSERT INTO cashier_shifts (id, tenant_id, cashier_user_id, opened_at, opening_float_idr, state) VALUES ('s1', ?, 'k1', 1, 50000, 'open') RETURNING id", t.tenantId)
    await rows(t.tenantId, "INSERT INTO pickup_batches (id, tenant_id, courier_code, status, created_at, created_by) VALUES ('p1', ?, 'JNE', 'open', 1, 'k1') RETURNING id", t.tenantId)
    await rows(t.tenantId, "INSERT INTO pickup_batch_items (batch_id, slug, scanned_at, scanned_by) VALUES ('p1', ?, 1, 'k1') RETURNING slug", handed)
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await rows(t.tenantId, "UPDATE pickup_batches SET status = 'handed_over', handed_over_at = 2 RETURNING id")
    await rows(t.tenantId, "UPDATE shipments SET pickup_batch_id = 'p1', status = 'dijemput' WHERE slug = ? RETURNING slug", handed)
    await rows(t.tenantId, "INSERT INTO return_intakes (slug, tenant_id, condition, intake_by, intake_at, storage_deadline_at) VALUES (?, ?, 'baik', 'k1', 2, 3) RETURNING slug", returned, t.tenantId)
    // A status read after the restore point leaves no record of its own: the restored row stays, D1 is far ahead of it.
    await t.vault.flushOutbox()
    await rows(t.tenantId, "UPDATE shipments SET status = 'delivered', index_version = 40 WHERE slug = ? RETURNING slug", polled)
    await env.DB.prepare("UPDATE shipment_index SET status = 'delivered', version = 41 WHERE slug = ?").bind(polled).run()
    await rows(t.tenantId, "UPDATE cashier_shifts SET state = 'closed', closed_at = 2, counted_cash_idr = 48000, expected_cash_idr = 50000, variance_idr = -2000 RETURNING id")

    await holdAndRestore(admin, t, "plhkonter", at)
    expect(await rows(t.tenantId, "SELECT state FROM cashier_shifts")).toEqual([{ state: "open" }])
    const r = await restoreCall(admin, "plhkonter", "repair")
    expect(r).toMatchObject({ status: 200, data: { state: "repaired", unresolved: [] } })
    expect(await rows(t.tenantId, "SELECT status FROM pickup_batches")).toEqual([{ status: "handed_over" }])
    expect(await rows(t.tenantId, "SELECT pickup_batch_id FROM shipments WHERE slug = ?", handed)).toEqual([{ pickup_batch_id: "p1" }])
    expect(await rows(t.tenantId, "SELECT slug FROM return_intakes")).toEqual([{ slug: returned }])
    expect(await rows(t.tenantId, "SELECT state, variance_idr FROM cashier_shifts")).toEqual([{ state: "closed", variance_idr: -2000 }])

    expect(await rows(t.tenantId, "SELECT MAX(version) AS v FROM outbox WHERE topic = 'shipment_index' AND entity_key = ?", polled)).toEqual([{ v: 42 }])

    // The Worker stopped after the row moved to `releasing`: the same request finishes the job.
    await env.DB.prepare("UPDATE tenant_restores SET state = 'releasing' WHERE tenant_id = ?").bind(t.tenantId).run()
    expect(await restoreCall(admin, "plhkonter", "release")).toMatchObject({ status: 200, data: { state: "released", status: "active" } })
    expect(await tenantStatus(t.tenantId)).toBe("active")
  })

  it("what a person took back or put away after the restore point stays so: a handover, a return elsewhere, a ticket", async () => {
    const t = await checkoutGerai("plhkeluar")
    const admin = await superAdmin("keluar@pulih.test")
    const [home, away] = [await readyInv(t), await readyInv(t)]
    for (const slug of [home, away]) await issue(t, slug)
    await rows(t.tenantId, "INSERT INTO pickup_batches (id, tenant_id, courier_code, status, created_at, created_by, scanned_count) VALUES ('p1', ?, 'JT', 'handed_over', 1, 'k1', 1) RETURNING id", t.tenantId)
    await rows(t.tenantId, "INSERT INTO pickup_batch_items (batch_id, slug, scanned_at, scanned_by) VALUES ('p1', ?, 1, 'k1') RETURNING slug", home)
    await rows(t.tenantId, "UPDATE shipments SET pickup_batch_id = 'p1', status = 'handed_to_courier', custody_stage = 'handed_to_courier' WHERE slug = ? RETURNING slug", home)
    await rows(t.tenantId, "UPDATE shipments SET status = 'provider_returned', provider_status = 'provider_returned' WHERE slug = ? RETURNING slug", away)
    await rows(t.tenantId, "INSERT INTO mengantar_tickets (ticket_id, type, status, last_reply_at, updated_at, mirrored_at) VALUES ('T1', 'order', 'Replied', 7, 7, 7) RETURNING ticket_id")
    await rows(t.tenantId, "INSERT INTO mengantar_tickets (ticket_id, type, status, last_reply_at, updated_at, mirrored_at, handled_at) VALUES ('T2', 'order', 'Replied', 7, 7, 7, 7) RETURNING ticket_id")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    expect(await t.vault.pickupOp(t.tenantId, "u", { op: "undo", slug: home, reason: "Paket tertinggal", role: "gerai_admin" })).toMatchObject({ ok: true })
    // Scanned again, onto a second sheet that is still open.
    await rows(t.tenantId, "INSERT INTO pickup_batches (id, tenant_id, courier_code, status, created_at, created_by, scanned_count) VALUES ('p2', ?, 'JT', 'open', 2, 'k1', 1) RETURNING id", t.tenantId)
    await rows(t.tenantId, "INSERT INTO pickup_batch_items (batch_id, slug, scanned_at, scanned_by) VALUES ('p2', ?, 2, 'k1') RETURNING slug", home)
    expect(await t.vault.returnsOp(t.tenantId, { userId: "u", role: "gerai_admin" }, { op: "elsewhere", slug: away, reason: "Diterima gudang toko" })).toMatchObject({ ok: true })
    expect(await t.vault.ticketsOp(t.tenantId, { userId: "u", role: "cashier" }, { op: "handled", ticketId: "T1", handled: true, answerAt: 7 })).toMatchObject({ ok: true })
    // Put away before the restore point, brought back after it: a person still has to answer.
    expect(await t.vault.ticketsOp(t.tenantId, { userId: "u", role: "cashier" }, { op: "handled", ticketId: "T2", handled: false, answerAt: 7 })).toMatchObject({ ok: true })
    const facts = async () => [
      await rows(t.tenantId, "SELECT custody_stage, pickup_batch_id FROM shipments WHERE slug = ?", home),
      await rows(t.tenantId, "SELECT batch_id, undone_at IS NOT NULL AS undone FROM pickup_batch_items ORDER BY batch_id"),
      await rows(t.tenantId, "SELECT return_closed_elsewhere_at IS NOT NULL AS closed FROM shipments WHERE slug = ?", away),
      await rows(t.tenantId, "SELECT handled_at FROM mengantar_tickets ORDER BY ticket_id"),
    ]
    const before = await facts()
    expect(before).toEqual([[{ custody_stage: "none", pickup_batch_id: null }], [{ batch_id: "p1", undone: 1 }, { batch_id: "p2", undone: 0 }], [{ closed: 1 }], [{ handled_at: 7 }, { handled_at: null }]])
    await holdAndRestore(admin, t, "plhkeluar", at)
    expect(await facts()).not.toEqual(before)
    expect(await restoreCall(admin, "plhkeluar", "repair")).toMatchObject({ status: 200, data: { state: "repaired" } })
    expect(await facts()).toEqual(before)
  })

  it("COD counters keep their restored value, and D1 takes them and every later outcome", async () => {
    const t = await checkoutGerai("plhrisiko")
    const admin = await superAdmin("risiko@pulih.test")
    const flush = () => runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 1000))
    const d1 = () => env.DB.prepare("SELECT delivered_count AS d, rts_count AS r, version AS v FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).first<{ d: number; r: number; v: number }>()
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "rts")
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "rts")
    await flush()
    expect(await d1()).toEqual({ d: 1, r: 2, v: 3 })
    await holdAndRestore(admin, t, "plhrisiko", at)
    expect(await restoreCall(admin, "plhrisiko", "repair")).toMatchObject({ data: { state: "repaired" } })
    expect((await restoreCall(admin, "plhrisiko", "release")).status).toBe(200)
    await flush()
    expect(await d1()).toEqual({ d: 1, r: 0, v: 4 })
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered")
    await flush()
    expect(await d1()).toEqual({ d: 2, r: 0, v: 5 })
  })

  it("personal data erased after the restore point stays erased, and its phone stays out of D1", async () => {
    const t = await checkoutGerai("plhiam")
    const admin = await superAdmin("pribadi@pulih.test")
    const flush = () => runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 1000))
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered")
    await flush()
    // At the restore point a count of this phone still waits for its retry.
    await rows(t.tenantId, "INSERT INTO outbox (topic, entity_key, version, payload_json, attempts, next_attempt_at, created_at) VALUES ('recipient_risk_index', ?, 2, '{\"delivered_count\":1}', 1, ?, 1) RETURNING id", (await env.DB.prepare("SELECT phone_hmac AS k FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).first<{ k: string }>())!.k, Date.now() + 3_600_000)
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    for (const [kind, id] of [["senders", t.sender], ["recipients", t.recipient]] as const) {
      expect((await post(`/contacts/${kind}/${id}/archive`, t.cookie, {})).status).toBe(200)
      expect((await post(`/contacts/${kind}/${id}/erase`, t.cookie, {})).status).toBe(200)
    }
    await flush()
    await holdAndRestore(admin, t, "plhiam", at)
    expect(await rows(t.tenantId, "SELECT true_name FROM sender_contacts")).toEqual([{ true_name: "Ibu Siti" }])
    expect(await restoreCall(admin, "plhiam", "repair")).toMatchObject({ data: { state: "repaired" } })
    expect(await rows(t.tenantId, "SELECT true_name, true_phone, is_archived FROM sender_contacts")).toEqual([{ true_name: "Data dihapus", true_phone: "", is_archived: 1 }])
    expect(await rows(t.tenantId, "SELECT name, phone, street_address, cod_delivered_count FROM recipient_contacts")).toEqual([{ name: "Data dihapus", phone: "", street_address: "", cod_delivered_count: 1 }])
    expect((await restoreCall(admin, "plhiam", "release")).status).toBe(200)
    await flush()
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 7_200_000))
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).first()).toEqual({ n: 0 })
  })

  it("an erasure D1 has not heard of yet still reaches it when the restored data does not know the phone's outcome (F2)", async () => {
    const t = await checkoutGerai("plhiam2")
    const admin = await superAdmin("pribadi2@pulih.test")
    const d1 = () => env.DB.prepare("SELECT COUNT(*) AS n FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).first<number>("n")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    // The restore point lies before the first COD outcome of this phone.
    const at = await pitr.mark()
    await pause()
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 1000))
    expect(await d1()).toBe(1)
    // D1 does not answer the erasure: it waits for its retry when the hold begins.
    expect((await post(`/contacts/recipients/${t.recipient}/archive`, t.cookie, {})).status).toBe(200)
    const upsert = (await env.DB.prepare("SELECT * FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).first<{ phone_hmac: string; last_event_at: number }>())!
    expect((await post(`/contacts/recipients/${t.recipient}/erase`, t.cookie, {})).status).toBe(200)
    await runInDurableObject(t.vault, async (i: GeraiVaultDO, s) => {
      await i.flushOutbox(Date.now() + 1000)
      s.storage.sql.exec("DELETE FROM outbox WHERE topic = 'recipient_risk_index'")
      s.storage.sql.exec("INSERT INTO outbox (topic, entity_key, version, payload_json, attempts, next_attempt_at, created_at) VALUES ('recipient_risk_index', ?, 2, '{\"erased\":true}', 1, ?, 1)", upsert.phone_hmac, Date.now() + 3_600_000)
    })
    await env.DB.prepare("INSERT OR REPLACE INTO recipient_risk_index (phone_hmac, tenant_id, delivered_count, rts_count, last_event_at, version) VALUES (?, ?, 1, 0, ?, 1)").bind(upsert.phone_hmac, t.tenantId, upsert.last_event_at).run()
    await holdAndRestore(admin, t, "plhiam2", at)
    expect(await restoreCall(admin, "plhiam2", "repair")).toMatchObject({ data: { state: "repaired" } })
    expect((await restoreCall(admin, "plhiam2", "release")).status).toBe(200)
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 7_200_000))
    expect(await d1()).toBe(0)
  })

  it("a contact the restore takes away leaves D1 too, so erasing its phone later leaves nothing behind (F2)", async () => {
    const t = await checkoutGerai("plhiam3")
    const admin = await superAdmin("pribadi3@pulih.test")
    const flush = () => runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 7_200_000))
    const d1 = () => env.DB.prepare("SELECT COUNT(*) AS n FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).first<number>("n")
    const [contact] = await rows(t.tenantId, "SELECT * FROM recipient_contacts WHERE id = ?", t.recipient)
    const insert = () => rows(t.tenantId, `INSERT INTO recipient_contacts (${Object.keys(contact!).join(", ")}) VALUES (${Object.keys(contact!).map(() => "?").join(", ")}) RETURNING id`, ...(Object.values(contact!) as string[]))
    // The restore point lies before the contact.
    await rows(t.tenantId, "DELETE FROM recipient_contacts RETURNING id")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await insert()
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered")
    await flush()
    expect(await d1()).toBe(1)
    await holdAndRestore(admin, t, "plhiam3", at)
    expect(await restoreCall(admin, "plhiam3", "repair")).toMatchObject({ data: { state: "repaired" } })
    expect((await restoreCall(admin, "plhiam3", "release")).status).toBe(200)
    // The counter types the same customer in again; without an outcome of its own, an erasure has nothing to withdraw.
    await insert()
    expect((await post(`/contacts/recipients/${t.recipient}/archive`, t.cookie, {})).status).toBe(200)
    expect((await post(`/contacts/recipients/${t.recipient}/erase`, t.cookie, {})).status).toBe(200)
    await flush()
    expect(await d1()).toBe(0)
  })

  it("a removal the restored data still waits to send does not take the counts published by the repair", async () => {
    const t = await checkoutGerai("plhiam4")
    const admin = await superAdmin("pribadi4@pulih.test")
    const d1 = () => env.DB.prepare("SELECT delivered_count AS d, rts_count AS r FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).first()
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered")
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 1000))
    const key = await env.DB.prepare("SELECT phone_hmac FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).first<string>("phone_hmac")
    // At the restore point D1 had not taken a removal of this phone (another contact had moved to a new number).
    await rows(t.tenantId, "INSERT INTO outbox (topic, entity_key, version, payload_json, attempts, next_attempt_at, created_at) VALUES ('recipient_risk_index', ?, 1, '{\"erased\":true}', 1, ?, 1) RETURNING id", key!, Date.now() + 3_600_000)
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "rts")
    await holdAndRestore(admin, t, "plhiam4", at)
    expect(await restoreCall(admin, "plhiam4", "repair")).toMatchObject({ data: { state: "repaired" } })
    expect((await restoreCall(admin, "plhiam4", "release")).status).toBe(200)
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 1000))
    await runInDurableObject(t.vault, (i: GeraiVaultDO) => i.flushOutbox(Date.now() + 7_200_000))
    expect(await d1()).toEqual({ d: 1, r: 0 })
  })

  it("Paket Massal rows issued after the restore point are not offered or sent again", async () => {
    const t = await checkoutGerai("plhmassal")
    const admin = await superAdmin("massal@pulih.test")
    const { checkBatch } = await import("../../src/bulk/service")
    const csv = ["Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram),Panjang,Lebar,Tinggi,COD (Rp),Nilai Barang (Rp),Catatan", "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,0,150000,"].join("\r\n")
    const id = ((await (await post("/bulk", t.cookie, { senderId: t.sender, csv, fileName: "a.csv", serviceCode: "JT", codFeeMode: "none" })).json()) as { data: { id: string } }).data.id
    while ((await checkBatch(env, t.tenantId, id)).more);
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    expect((await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).ok).toBe(true)
    const platform = { maskingEnabled: false, dailyQuota: null }
    expect(await t.vault.bulkDispatch(t.tenantId, id, platform)).toMatchObject({ value: { issued: 1 } })
    await holdAndRestore(admin, t, "plhmassal", at)
    expect(await rows(t.tenantId, "SELECT state FROM bulk_import_rows")).toEqual([{ state: "ready" }])
    expect(await restoreCall(admin, "plhmassal", "repair")).toMatchObject({ data: { state: "repaired" } })
    expect((await restoreCall(admin, "plhmassal", "release")).status).toBe(200)
    const created = mockSeller.createCalls
    expect((await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).ok).toBe(false)
    expect(await t.vault.bulkDispatch(t.tenantId, id, platform)).toMatchObject({ value: { issued: 0, failed: 0 } })
    expect(mockSeller.createCalls).toBe(created)
  })

  it("an INV that is equal in both copies but has a later receipt counts its COD outcome once, and its Paket Massal stays whole", async () => {
    const t = await checkoutGerai("plhsama")
    const admin = await superAdmin("sama@pulih.test")
    const inv = await readyInv(t, { mode: "sender_bears_fee", codGoodsIdr: 150000 })
    await issue(t, inv)
    await rows(t.tenantId, "UPDATE shipments SET status = 'delivered' WHERE slug = ? RETURNING slug", inv)
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered")
    await rows(t.tenantId, "INSERT INTO bulk_import_batches (id, tenant_id, sender_contact_id, source, state, created_by, created_at, updated_at) VALUES ('b1', ?, ?, 'manual', 'done', 'x', 1, 1) RETURNING id", t.tenantId, t.sender)
    for (const [no, slug] of [[1, inv], [2, null]] as const) await rows(t.tenantId, "INSERT INTO bulk_import_rows (batch_id, row_no, raw_json, state, shipment_slug) VALUES ('b1', ?, '{}', 'created', ?) RETURNING row_no", no, slug)
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    await rows(t.tenantId, "INSERT INTO counter_receipts (id, tenant_id, shipment_slug, event, direction, amount_idr, method, actor_user_id, idempotency_key, created_at) VALUES ('r1', ?, ?, 'sender_cod_payout', 'out', 1000, 'tunai', 'x', 'k1', 1) RETURNING id", t.tenantId, inv)
    const counters = () => rows(t.tenantId, "SELECT cod_delivered_count AS d, cod_rts_count AS r FROM recipient_contacts WHERE id = ?", t.recipient)
    const before = await counters()
    await holdAndRestore(admin, t, "plhsama", at)
    expect(await restoreCall(admin, "plhsama", "repair")).toMatchObject({ data: { report: { invs: [inv], receipts: [inv], reappeared: [] } } })
    expect(await counters()).toEqual(before)
    expect(await rows(t.tenantId, "SELECT row_no, shipment_slug FROM bulk_import_rows ORDER BY row_no")).toEqual([{ row_no: 1, shipment_slug: inv }, { row_no: 2, shipment_slug: null }])
  })

  it("a restore opened with a snapshot of format 1 goes on: restore, repair, undo and release", async () => {
    const t = await checkoutGerai("plhlama")
    const admin = await superAdmin("lama@pulih.test")
    const pitr = await fakePitr(t.tenantId)
    await pause()
    const at = await pitr.mark()
    await pause()
    const inv = await readyInv(t)
    await issue(t, inv)
    expect((await restoreCall(admin, "plhlama", "hold")).status).toBe(200)
    // As the version before format 2 left it.
    const row = (await openRestore(env.DB, t.tenantId))!
    const checksum = await writeFormat1(t.tenantId, row.snapshot_key!)
    await env.DB.prepare("UPDATE tenant_restores SET snapshot_checksum = ? WHERE id = ?").bind(checksum, row.id).run()
    await settle(t.tenantId)
    expect(await restoreCall(admin, "plhlama", "restore", { at: iso(at) })).toMatchObject({ data: { state: "restored", error: null, matchesSnapshot: false } })
    expect(await restoreCall(admin, "plhlama", "repair")).toMatchObject({ data: { state: "repaired", report: { invs: [inv] } } })
    expect(await restoreCall(admin, "plhlama", "undo")).toMatchObject({ data: { state: "undone", error: null, matchesSnapshot: true } })
    expect((await restoreCall(admin, "plhlama", "release")).status).toBe(200)
  })
})
