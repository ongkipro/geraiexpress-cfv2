// TASK-308 Paket Massal (spec 03 §1.3, spec 01 §2.5) and Cek Resi (§1.4): CSV with good and bad rows → Siap /
// Perlu Diperbaiki with reasons (ambiguous area never guessed) → one INV per ready row → serialized dispatch →
// atomic batch payment → Riwayat Massal; Cek Resi finds own INV/AWB/HP and refuses a foreign AWB.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockLog, mockSeller, resetMock } from "../../src/mengantar/mock"
import { checkBatch, consumeBulkBatch, matchArea, parseRow, parseRows, type BulkMessage } from "../../src/bulk/service"
import { consumeFinanceBatch, type FinanceMessage } from "../../src/cron/finance"
import { bulkBatchStuck } from "../../src/telemetry/checks"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, DEST, post, readyInv, tapPublicApi } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

const CSV = [
  "Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram),Panjang,Lebar,Tinggi,COD (Rp),Nilai Barang (Rp),Catatan",
  "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,0,150000,",
  'Budi Santoso,081298765432,"Jl. Dago Asri No. 3, RT 02",Dago,40135,Buku,500,,,,,,dekat masjid',
  "Siti Aminah,081311112222,Jl. Airlangga No. 7,Airlangga,,Sepatu,,,,,,,",
  "Dewi Lestari,081333334444,Jl. Mawar No. 2,Antah Berantah,,Tas,800,,,,,,",
  "Agus Salim,081355556666,Jl. Melati No. 9,Jawa,,Kaos,700,,,,,,",
].join("\r\n")

type Row = { row_no: number; state: string; errors: string[]; candidates: Array<{ id: string; label: string; postalCode?: string | null }>; shipment_slug: string | null; dispatch_state: string | null; cause?: string | null; awb_number: string | null; counter_due_idr: number | null; estimated_margin_idr?: number }
type View = { batch: { id: string; state: string; ready_count: number; failed_count: number; counter_payment_status: string }; rows: Row[]; totals: { due: number; outstanding: number; ongkir: number; estimated_margin_idr?: number } }
const view = async (cookie: string, id: string) => ((await (await appGet(`/bulk/${id}`, cookie)).json()) as { data: View }).data

async function seedBatch(t: Awaited<ReturnType<typeof checkoutGerai>>) {
  const res = await post("/bulk", t.cookie, { senderId: t.sender, csv: CSV, fileName: "paket.csv", serviceCode: "JT", codFeeMode: "none" })
  expect(res.status).toBe(201)
  const id = ((await res.json()) as { data: { id: string } }).data.id
  for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
  return id
}

describe("Paket Massal", () => {
  it("a batch larger than one step continues under new queue messages, never on retries (max_retries is 3)", { timeout: 60_000 }, async () => {
    const t = await checkoutGerai("massalbesar")
    const csv = [CSV.split("\r\n")[0]!, ...Array.from({ length: 45 }, (_, i) => `Penerima ${i + 1},0813${String(10000000 + i)},Jl. Mawar No. ${i + 1},"Dago, Coblong, Kota Bandung",40135,Baju,1000,,,,,,`)].join("\r\n")
    // Made on the vault, not through the routes: those also queue a step of their own, and the local queue may run it
    // before the steps this test counts.
    const { source, rows } = parseRows({ csv })
    const made = await t.vault.bulkCreate(t.tenantId, { senderId: t.sender, source, fileName: "besar.csv", maskPreset: "standar_gerai", codFeeMode: "none", serviceCode: "JT", actorId: "u" }, rows)
    if (!made.ok) throw new Error("the batch was not made")
    const id = made.value.id
    const sent: BulkMessage[] = []
    const q = { ...env, BULK_QUEUE: { send: async (m: BulkMessage) => void sent.push(m) } } as unknown as Env
    let retries = 0
    const step = async (body: BulkMessage) => {
      let acked = false
      await consumeBulkBatch({ messages: [{ body, ack: () => void (acked = true), retry: () => void retries++ }] } as unknown as MessageBatch<BulkMessage>, q)
      return acked
    }
    let steps = 0
    for (let m: BulkMessage | undefined = { kind: "check", tenant_id: t.tenantId, batch_id: id }; m; m = sent.shift()) {
      expect(await step(m)).toBe(true)
      steps++
    }
    expect(steps).toBeGreaterThan(4) // 45 rows, 10 per step: past what three retries could reach
    expect(retries).toBe(0)
    expect((await view(t.cookie, id)).batch).toMatchObject({ state: "ready", ready_count: 45 })
    // Dispatch: the batch's 15 issues per minute stop the first step, which hands over to a new message.
    expect(await t.vault.bulkMaterialize(t.tenantId, id, "u", true)).toMatchObject({ ok: true, value: { created: 45 } })
    // The limit counts in the wall-clock minute and the step reads the clock per parcel: start with >= 10 s left, or a
    // step that straddles the minute issues some parcels in one window and all of the next one's.
    if (Date.now() % 60_000 > 50_000) await new Promise((r) => setTimeout(r, 60_000 - (Date.now() % 60_000) + 50))
    expect(await step({ kind: "dispatch", tenant_id: t.tenantId, batch_id: id })).toBe(true)
    expect(sent).toEqual([{ kind: "dispatch", tenant_id: t.tenantId, batch_id: id }])
    expect(retries).toBe(0)
    expect((await view(t.cookie, id)).rows.filter((r) => r.awb_number).length).toBe(15)
  })

  it("a step that meets a gerai being migrated, or throws, is retried (and the throw is logged), never dropped", async () => {
    const t = await checkoutGerai("massalmigrasi")
    const id = await seedBatch(t)
    const step = async (kind: BulkMessage["kind"], tenantId = t.tenantId) => {
      const out: string[] = []
      await consumeBulkBatch({ queue: "gx-bulk", messages: [{ attempts: 2, body: { kind, tenant_id: tenantId, batch_id: id }, ack: () => out.push("ack"), retry: () => out.push("retry") }] } as unknown as MessageBatch<BulkMessage>, env)
      return out
    }
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE schema_version SET state = 'recovery'"))
    expect(await step("check")).toEqual(["retry"])
    expect(await step("dispatch")).toEqual(["retry"])
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE schema_version SET state = 'ok'"))
    // Not ready for the outlet, ready again for the rows: no row is told that the pickup point is missing.
    const applied: number[] = []
    const flapping = {
      defaultOutlet: async () => ({ ok: false, refused: "TENANT_NOT_READY" }),
      bulkPending: async () => ({ ok: true, value: { codFeeMode: "none", serviceCode: "JT", rows: [{ row_no: 1 }] } }),
      bulkApplyCheck: async (_t: string, _b: string, rowNo: number) => void applied.push(rowNo),
    }
    expect(await checkBatch({ ...env, GERAI_VAULT: { getByName: () => flapping } } as unknown as Env, t.tenantId, id)).toEqual({ more: true, checked: 0 })
    expect(applied).toEqual([])
    // Ready for the rows, not for the results: a row counts as checked only once its result is stored.
    const midway = (origin: string | null, areaText: string) => ({
      defaultOutlet: async () => ({ ok: true, value: { id: "o", name: "x", areaId: origin } }),
      bulkPending: async () => ({ ok: true, value: { codFeeMode: "none", serviceCode: "JT", rows: [{ row_no: 1, area_id: null, area_text: areaText, postal_code: null, cod_goods_idr: 0 }] } }),
      bulkApplyCheck: async () => ({ ok: false, refused: "TENANT_NOT_READY" }),
    })
    for (const [origin, area] of [[null, "Dago"], ["a1", "Antah Berantah"], ["a1", "Dago"]] as const) {
      expect(await checkBatch({ ...env, GERAI_VAULT: { getByName: () => midway(origin, area) } } as unknown as Env, t.tenantId, id)).toEqual({ more: true, checked: 0 })
    }
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const broken = { ...env, GERAI_VAULT: { getByName: () => { throw new Error("overloaded") } } } as unknown as Env
    const out: string[] = []
    await consumeBulkBatch({ queue: "gx-bulk", messages: [{ attempts: 4, body: { kind: "check", tenant_id: t.tenantId, batch_id: id }, ack: () => out.push("ack"), retry: () => out.push("retry") }] } as unknown as MessageBatch<BulkMessage>, broken)
    const line = JSON.parse(String(log.mock.calls.at(-1)![0])) as Record<string, unknown>
    log.mockRestore()
    expect(out).toEqual(["retry"])
    expect(line).toMatchObject({ event: "queue.message", severity: "error", labels: { queue: "gx-bulk" }, attrs: { attempts: 4, error: { message: "overloaded" } } })
  })

  it("a queued check of a suspended gerai asks Mengantar nothing and settles no row; the screen's nudge resumes it once active (F4)", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("massalcekbeku")
    const setStatus = (s: "active" | "suspended") => env.DB.prepare("UPDATE tenants SET status = ? WHERE id = ?").bind(s, t.tenantId).run()
    // Made in the object, so no real queue message races the test.
    const made = await t.vault.bulkCreate(t.tenantId, { senderId: t.sender, source: "csv", fileName: null, maskPreset: "standar_gerai", codFeeMode: "none", serviceCode: "JT", actorId: t.userId }, parseRows({ csv: CSV }).rows)
    if (!made.ok) throw new Error("bulkCreate failed")
    const id = made.value.id
    const sent: BulkMessage[] = []
    const q = { ...env, BULK_QUEUE: { send: async (m: BulkMessage) => void sent.push(m) } } as unknown as Env
    const step = async () => {
      const out: string[] = []
      await consumeBulkBatch({ messages: [{ body: { kind: "check", tenant_id: t.tenantId, batch_id: id }, ack: () => out.push("ack"), retry: () => out.push("retry") }] } as unknown as MessageBatch<BulkMessage>, q)
      return out
    }
    await setStatus("suspended")
    mockLog.length = 0
    expect(await step()).toEqual(["ack"])
    expect(sent).toEqual([])
    expect(mockLog).toEqual([])
    const pending = () => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM bulk_import_rows WHERE batch_id = ? AND state = 'pending'", id).one().n)
    expect(await pending()).toBeGreaterThan(0)
    await setStatus("active")
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_batches SET updated_at = ? WHERE id = ?", Date.now() - 301_000, id))
    expect(await t.vault.bulkView(t.tenantId, id)).toMatchObject({ ok: true, value: { nudge: "check", batch: { state: "checking" } } })
    await step()
    expect(await pending()).toBe(0)
  })

  it("a passing outage of the COD fee leaves the row waiting; a refusal or a missing fee marks only that row (PRICE-06)", async () => {
    const t = await checkoutGerai("massalputus")
    const line = (n: number, cod: number) => `Penerima ${n},08130000000${n},Jl. Mawar No. ${n},"Dago, Coblong, Kota Bandung",40135,Baju,1000,,,,${cod},,`
    // Made in the object, so no real queue message races the test.
    const batch = async () => {
      const csv = [CSV.split("\r\n")[0]!, line(1, 100_000), line(2, 200_000)].join("\r\n")
      const made = await t.vault.bulkCreate(t.tenantId, { senderId: t.sender, source: "csv", fileName: null, maskPreset: "standar_gerai", codFeeMode: "sender_bears_fee", serviceCode: "JT", actorId: t.userId }, parseRows({ csv }).rows)
      if (!made.ok) throw new Error("bulkCreate failed")
      return made.value.id
    }
    const states = async (id: string) => (await view(t.cookie, id)).rows.map((r) => r.state)
    // J&T at Rp 12.500: the first row asks for Rp 112.500, the second for Rp 212.500.
    const first = (q: URLSearchParams) => q.get("COD_AMOUNT") === "112500"
    for (const status of [500, 429]) {
      mockFaults.estimateAnswer = (q) => (first(q) ? { status, body: { success: false, message: "later" } } : undefined)
      const id = await batch()
      expect(await checkBatch(env, t.tenantId, id), String(status)).toEqual({ more: true, checked: 0 })
      expect((await states(id))[0]).toBe("pending")
      delete mockFaults.estimateAnswer
      expect(await checkBatch(env, t.tenantId, id)).toEqual({ more: false, checked: 2 })
      expect(await states(id)).toEqual(["ready", "ready"])
    }
    for (const answer of [{ status: 400, body: { success: false, message: "bad" } }, { status: 200, body: { success: true, data: { JT: { unsupported: false, price: 12_500 } } } }]) {
      mockFaults.estimateAnswer = (q) => (first(q) ? answer : undefined)
      const id = await batch()
      expect(await checkBatch(env, t.tenantId, id), String(answer.status)).toEqual({ more: false, checked: 2 })
      expect(await states(id)).toEqual(["needs_fix", "ready"])
      expect((await view(t.cookie, id)).rows[0]!.errors).toEqual(["Biaya COD tidak bisa dihitung saat ini"])
    }
  })

  it("a queued batch of a suspended gerai issues nothing and marks no row; the screen's nudge resumes it once active (TASK-770)", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("massalbeku")
    const id = await seedBatch(t)
    const setStatus = (s: "active" | "suspended") => env.DB.prepare("UPDATE tenants SET status = ? WHERE id = ?").bind(s, t.tenantId).run()
    const sent: BulkMessage[] = []
    const q = { ...env, BULK_QUEUE: { send: async (m: BulkMessage) => void sent.push(m) } } as unknown as Env
    const step = async () => {
      const out = { acked: 0, retried: 0 }
      await consumeBulkBatch({ messages: [{ body: { kind: "dispatch", tenant_id: t.tenantId, batch_id: id }, ack: () => void out.acked++, retry: () => void out.retried++ }] } as unknown as MessageBatch<BulkMessage>, q)
      return out
    }
    const rows = () => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ tried: number | null; error: string | null; state: string }>("SELECT r.dispatch_attempted_at AS tried, r.dispatch_error AS error, s.dispatch_state AS state FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug ORDER BY r.row_no").toArray())
    // Queued, then suspended before the step runs (the INVs are made in the object, so no real message races the test).
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: 2 } })
    await setStatus("suspended")
    expect(await step()).toEqual({ acked: 1, retried: 0 })
    expect(sent).toEqual([])
    expect(mockSeller.createCalls).toBe(0)
    expect(await rows()).toEqual([{ tried: null, error: null, state: "draft" }, { tried: null, error: null, state: "draft" }])
    // The counter is closed to a suspended gerai, so nothing there can queue the batch again.
    expect((await appGet(`/bulk/${id}`, t.cookie)).status).toBe(403)
    expect((await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })).status).toBe(403)

    await setStatus("active")
    const left = await view(t.cookie, id)
    expect(left.batch.state).toBe("dispatching")
    // Five minutes without a settled row: the open screen asks for the step again.
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_batches SET updated_at = ? WHERE id = ?", Date.now() - 301_000, id))
    await view(t.cookie, id)
    await vi.waitFor(async () => expect((await view(t.cookie, id)).batch.state).toBe("done"), { timeout: 10_000, interval: 100 })
    expect(mockSeller.createCalls).toBe(2)
    expect((await rows()).map((r) => r.state)).toEqual(["issued", "issued"])
  })

  describe("a lost step of a batch nobody has open", () => {
    type T = Awaited<ReturnType<typeof checkoutGerai>>
    /** The 15-minute visit; what it queues is caught instead of sent, so no real message races the test. */
    const visit = async (t: T, trigger: FinanceMessage["trigger"] = "cron") => {
      const sent: BulkMessage[] = []
      const q = { ...env, BULK_QUEUE: { send: async (m: BulkMessage) => void sent.push(m) } } as unknown as Env
      await consumeFinanceBatch({ queue: "gx-mengantar-finance-sync", messages: [{ attempts: 1, body: { tenant_id: t.tenantId, trigger }, ack: () => undefined, retry: () => undefined }] } as unknown as MessageBatch<FinanceMessage>, q)
      return sent
    }
    const step = async (m: BulkMessage) => {
      const sent: BulkMessage[] = []
      const q = { ...env, BULK_QUEUE: { send: async (x: BulkMessage) => void sent.push(x) } } as unknown as Env
      await consumeBulkBatch({ queue: "gx-bulk", messages: [{ attempts: 1, body: m, ack: () => undefined, retry: () => undefined }] } as unknown as MessageBatch<BulkMessage>, q)
      return sent
    }
    const still = (t: T, id: string, minutes: number) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_batches SET updated_at = ? WHERE id = ?", Date.now() - minutes * 60_000 - 1_000, id))
    const batchState = (t: T, id: string) => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ state: string }>("SELECT state FROM bulk_import_batches WHERE id = ?", id).one().state)
    const alertOf = async (t: T) => {
      const h = await t.vault.healthSnapshot(t.tenantId)
      if (!h.ok) throw new Error(h.refused)
      return bulkBatchStuck({ DB: env.DB, GX_ENV: "staging" }, Date.now(), { snapshots: async () => [{ tenantId: t.tenantId, s: h.value }], fetchImpl: fetch })
    }

    it("is queued once by the schedule and the open screen together, and issues every parcel once", { timeout: 20_000 }, async () => {
      const t = await checkoutGerai("massalhilang")
      const id = await seedBatch(t)
      // Not started by the operator: the schedule leaves it alone, however old it is.
      await still(t, id, 600)
      expect(await visit(t)).toEqual([])
      expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: 2 } })
      // Its step may still be on the way.
      expect(await visit(t)).toEqual([])
      await still(t, id, 5)
      const lost = await visit(t)
      expect(lost).toEqual([{ kind: "dispatch", tenant_id: t.tenantId, batch_id: id }])
      expect(await visit(t)).toEqual([])
      expect(await t.vault.bulkView(t.tenantId, id)).toMatchObject({ ok: true, value: { nudge: null, batch: { state: "dispatching" } } })
      // Also when the lost message turns up after all.
      await Promise.all([step(lost[0]!), step(lost[0]!)])
      expect(mockSeller.createCalls).toBe(2)
      expect(await batchState(t, id)).toBe("done")
      await still(t, id, 600)
      expect(await visit(t)).toEqual([])
    })

    it("a second answer for a row that is already settled does not count as progress", async () => {
      const t = await checkoutGerai("massaljawabdua")
      const id = await seedBatch(t)
      expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
      await still(t, id, 5)
      const seen = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ raw_json: string; area_id: string | null }>("SELECT raw_json, area_id FROM bulk_import_rows WHERE batch_id = ? AND row_no = 1", id).one())
      expect(await t.vault.bulkApplyCheck(t.tenantId, id, 1, { kind: "needs_fix", errors: ["Kecamatan tidak ditemukan"] }, seen)).toMatchObject({ ok: true })
      expect(await visit(t)).toHaveLength(1)
    })

    it("the screen's claim keeps the schedule out as well; the check step is resumed the same way", async () => {
      const t = await checkoutGerai("massalcekhilang")
      const made = await t.vault.bulkCreate(t.tenantId, { senderId: t.sender, source: "csv", fileName: null, maskPreset: "standar_gerai", codFeeMode: "none", serviceCode: "JT", actorId: t.userId }, parseRows({ csv: CSV }).rows)
      if (!made.ok) throw new Error("bulkCreate failed")
      const id = made.value.id
      await still(t, id, 5)
      expect(await t.vault.bulkView(t.tenantId, id)).toMatchObject({ ok: true, value: { nudge: "check" } })
      expect(await visit(t)).toEqual([])
      await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_batches SET dispatch_lease_until = ? WHERE id = ?", Date.now() - 1, id))
      // The daily rescan is not that visit.
      expect(await visit(t, "pending_rescan")).toEqual([])
      const lost = await visit(t)
      expect(lost).toEqual([{ kind: "check", tenant_id: t.tenantId, batch_id: id }])
      await step(lost[0]!)
      expect(await batchState(t, id)).toBe("ready")
      expect(mockSeller.createCalls).toBe(0)
    })

    it("a suspended gerai stays still", async () => {
      const t = await checkoutGerai("massaldiam")
      const id = await seedBatch(t)
      expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
      await still(t, id, 5)
      await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = ?").bind(t.tenantId).run()
      expect(await visit(t)).toEqual([])
      expect(mockSeller.createCalls).toBe(0)
      // Nothing was claimed: once active it does not wait out a claim.
      await env.DB.prepare("UPDATE tenants SET status = 'active' WHERE id = ?").bind(t.tenantId).run()
      expect(await visit(t)).toHaveLength(1)
    })

    it("a restricted seller's batch is not resumed but reported, and the report ends when the batch does", async () => {
      const t = await checkoutGerai("massaltertahan")
      const id = await seedBatch(t)
      expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
      const seller = (state: string) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = ?", state))
      await seller("provider_restricted")
      await still(t, id, 44)
      expect(await visit(t)).toEqual([])
      expect(await alertOf(t)).toBeNull()
      await still(t, id, 45)
      expect(await alertOf(t)).toMatchObject({ key: "bulk_batch_stuck", text: expect.stringContaining("massaltertahan: 1 Paket Massal") as string })
      expect(await t.vault.consoleHealth(t.tenantId)).toMatchObject({ ok: true, value: { stuckBatches: 1 } })
      await seller("connected")
      // A claim alone moves nothing, so it does not end the report.
      const lost = await visit(t)
      expect(lost).toHaveLength(1)
      expect(await alertOf(t)).not.toBeNull()
      await step(lost[0]!)
      expect(await batchState(t, id)).toBe("done")
      expect(await alertOf(t)).toBeNull()
    })

    it("after `Batalkan yang Belum Terbit` no step issues the paid parcels that were left out of it", async () => {
      const t = await checkoutGerai("massalsisabayar")
      const id = await seedBatch(t)
      expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
      await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE shipments SET counter_payment_status = 'paid' WHERE slug = (SELECT shipment_slug FROM bulk_import_rows WHERE batch_id = ? AND shipment_slug IS NOT NULL ORDER BY row_no LIMIT 1)", id))
      expect(await t.vault.bulkCancelUnissued(t.tenantId, id, t.userId)).toEqual({ ok: true, value: { cancelled: 1, skipped: 1, paid: 1, failed: 0 } })
      await still(t, id, 5)
      expect(await visit(t)).toEqual([])
      await step({ kind: "dispatch", tenant_id: t.tenantId, batch_id: id })
      expect(mockSeller.createCalls).toBe(0)
      expect(await batchState(t, id)).toBe("partially_failed")
    })
  })

  describe("label preset of the batch", () => {
    const HEAD = CSV.split("\r\n")[0]!
    const line = (n: number) => `Penerima ${n},08130000000${n},Jl. Tebet Barat No. ${n},Tebet Barat,12810,Baju,1000,,,,,,`
    const csvOf = (n: number) => [HEAD, ...Array.from({ length: n }, (_, i) => line(i + 1))].join("\r\n")
    async function maskingGerai(slug: string, quota: number | null) {
      const t = await checkoutGerai(slug)
      await env.DB.prepare("UPDATE tenants SET masking_enabled = 1, masking_daily_quota = ? WHERE id = ?").bind(quota, t.tenantId).run()
      expect((await post("/settings/masking", t.cookie, { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "dropship_toko" })).status).toBe(200)
      return t
    }
    const brand = (t: Awaited<ReturnType<typeof checkoutGerai>>) => post(`/contacts/senders/${t.sender}`, t.cookie, { senderKind: "reseller_dropship", brandName: "TOKO HIJAB NISA", brandPhone: "081299990000" })
    const create = (t: Awaited<ReturnType<typeof checkoutGerai>>, b: Record<string, unknown>) => post("/bulk", t.cookie, { senderId: t.sender, csv: csvOf(1), serviceCode: "JT", codFeeMode: "none", ...b })
    const refusal = async (r: Response) => ({ status: r.status, ...((await r.json()) as { error: { code: string; message: string; field_errors?: Record<string, string> } }).error })

    it("the chosen preset reaches every label of the batch", async () => {
      const t = await maskingGerai("massalpreset", 5)
      await brand(t)
      const res = await create(t, { csv: csvOf(2), maskPreset: "dropship_toko" })
      expect(res.status).toBe(201)
      const id = ((await res.json()) as { data: { id: string } }).data.id
      for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
      expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true, null, { maskingEnabled: true, dailyQuota: 5 })).toMatchObject({ ok: true, value: { created: 2 } })
      expect(await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: true, dailyQuota: 5 })).toMatchObject({ ok: true, value: { issued: 2 } })
      const printed = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ m: string }>("SELECT mask_snapshot_json AS m FROM shipments WHERE bulk_batch_id = ?", id).toArray().map((r) => JSON.parse(r.m) as { sender: unknown }))
      expect(printed.map((x) => x.sender)).toEqual(Array(2).fill({ name: "TOKO HIJAB NISA", phone: "081299990000" }))
    })

    it("once an INV of a masked batch is issued, the batch and the history name only the printed sender (ADR-0005)", async () => {
      const t = await maskingGerai("massalsamar", 5)
      await brand(t)
      const id = ((await (await create(t, { maskPreset: "dropship_toko" })).json()) as { data: { id: string } }).data.id
      await checkBatch(env, t.tenantId, id)
      const read = async () => [await (await appGet(`/bulk/${id}`, t.cookie)).text(), await (await appGet("/bulk", t.cookie)).text()]
      // Not issued yet: the operator still sees whose parcels these are.
      for (const body of await read()) expect(body).toContain("Ibu Siti")
      expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true, null, { maskingEnabled: true, dailyQuota: 5 })).toMatchObject({ ok: true })
      expect(await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: true, dailyQuota: 5 })).toMatchObject({ ok: true, value: { issued: 1 } })
      for (const body of await read()) {
        expect(body).toContain("TOKO HIJAB NISA")
        expect(body).not.toContain("Ibu Siti")
        expect(body).not.toContain("081234567890")
        expect(body).not.toContain(t.sender)
      }
    })

    it("parcels of a Paket Massal still being issued count against the quota of the next one, once", async () => {
      const t = await maskingGerai("massalpresetantre", 5)
      await brand(t)
      const platform = { maskingEnabled: true, dailyQuota: 5 }
      const made = async (n: number) => {
        const res = await create(t, { csv: csvOf(n), maskPreset: "dropship_toko" })
        expect(res.status, await res.clone().text()).toBe(201)
        const id = ((await res.json()) as { data: { id: string } }).data.id
        for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
        return id
      }
      const make = (id: string) => t.vault.bulkMaterialize(t.tenantId, id, t.userId, true, null, platform)
      const invs = (id: string) => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("SELECT 1 FROM shipments WHERE bulk_batch_id = ?", id).toArray().length)
      const first = await made(4)
      const second = await made(4)
      expect(await make(first)).toMatchObject({ ok: true, value: { created: 4 } })
      // The first four take their slot only when issued: without them in the count, three of these would fail at dispatch.
      expect(await make(second)).toMatchObject({ ok: false, error: { status: 422, code: "MASKING_QUOTA_EXCEEDED", message: expect.stringContaining("tersisa 1 setelah dikurangi Paket Massal yang sedang diterbitkan, sedangkan Paket Massal ini berisi 4 baris") } })
      expect(await invs(second)).toBe(0)
      expect(await t.vault.bulkDispatch(t.tenantId, first, platform)).toMatchObject({ ok: true, value: { issued: 4 } })
      // Issued parcels are in today's usage and no longer in the queue.
      expect(await make(second)).toMatchObject({ ok: false, error: { code: "MASKING_QUOTA_EXCEEDED", message: expect.stringContaining("tersisa 1, sedangkan Paket Massal ini berisi 4 baris") } })
      const last = await made(1)
      expect(await make(last)).toMatchObject({ ok: true, value: { created: 1 } })
      expect(await refusal(await create(t, { maskPreset: "dropship_toko" }))).toMatchObject({ status: 422, code: "MASKING_QUOTA_EXCEEDED", message: "Sisa kuota masking hari ini sudah dipakai Paket Massal yang sedang diterbitkan. Ganti ke Standar Gerai untuk melanjutkan." })
      // The queue never stops its own batch: a slot is claimed per parcel at issue.
      expect(await t.vault.bulkDispatch(t.tenantId, last, platform)).toMatchObject({ ok: true, value: { issued: 1 } })
      expect(await refusal(await create(t, { maskPreset: "dropship_toko" }))).toMatchObject({ code: "MASKING_QUOTA_EXCEEDED", message: "Kuota masking hari ini habis. Ganti ke Standar Gerai untuk melanjutkan." })
    })

    it("a parcel whose price ran out while its batch waited holds no place in the quota until it is priced again", async () => {
      const t = await maskingGerai("massalpresetbasiantre", 5)
      await brand(t)
      const platform = { maskingEnabled: true, dailyQuota: 5 }
      const made = async (n: number) => {
        const res = await create(t, { csv: csvOf(n), maskPreset: "dropship_toko" })
        expect(res.status, await res.clone().text()).toBe(201)
        const id = ((await res.json()) as { data: { id: string } }).data.id
        for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
        return id
      }
      const make = (id: string) => t.vault.bulkMaterialize(t.tenantId, id, t.userId, true, null, platform)
      const first = await made(4)
      const second = await made(4)
      expect(await make(first)).toMatchObject({ ok: true, value: { created: 4 } })
      expect(await make(second)).toMatchObject({ ok: false, error: { code: "MASKING_QUOTA_EXCEEDED" } })
      // The first batch never reached Mengantar (a refused key, a suspended gerai) and its prices ran out: as they stand
      // its parcels end in `QUOTE_EXPIRED`, never in a slot.
      const pricesEnd = (at: number, parcels = -1) =>
        runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE quote_snapshots SET expires_at = ? WHERE shipment_slug IN (SELECT slug FROM shipments WHERE bulk_batch_id = ? ORDER BY slug LIMIT ?)", at, first, parcels))
      await pricesEnd(Date.now() - 1)
      expect(await make(second)).toMatchObject({ ok: true, value: { created: 4 } })
      // One of them is priced again while still unattempted: it is back in the queue, ahead of the next batch.
      await pricesEnd(Date.now() + 30 * 60_000, 1)
      expect(await refusal(await create(t, { csv: csvOf(1), maskPreset: "dropship_toko" }))).toMatchObject({ status: 422, code: "MASKING_QUOTA_EXCEEDED", message: "Sisa kuota masking hari ini sudah dipakai Paket Massal yang sedang diterbitkan. Ganti ke Standar Gerai untuk melanjutkan." })
      await pricesEnd(Date.now() - 1)
      expect((await create(t, { csv: csvOf(1), maskPreset: "dropship_toko" })).status).toBe(201)
    })

    it("a preset the batch cannot use is refused before any row exists, with its own reason", async () => {
      const t = await maskingGerai("massalpresettolak", 2)
      expect(await refusal(await create(t, { maskPreset: "dropship_toko" }))).toMatchObject({ status: 422, field_errors: { maskPreset: "Dropship Toko butuh nama toko di data pengirim." } })
      await brand(t)
      expect(await refusal(await create(t, { maskPreset: "full_nama_gerai" }))).toMatchObject({ status: 422, code: "MASKING_NOT_OFFERED", field_errors: { maskPreset: "Preset label ini tidak aktif di gerai. Pilih Standar Gerai." } })
      expect(await refusal(await create(t, { maskPreset: "dropship" }))).toMatchObject({ status: 422, code: "INVALID_PRESET" })
      // The quota is counted per parcel at issue: rows past it would only fail after the counter took the money.
      expect(await refusal(await create(t, { csv: csvOf(3), maskPreset: "dropship_toko" }))).toMatchObject({ status: 422, code: "MASKING_QUOTA_EXCEEDED", message: "Kuota masking hari ini tersisa 2, sedangkan Paket Massal ini berisi 3 baris. Kurangi barisnya atau pilih Standar Gerai." })
      await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE sender_contacts SET wa_verified_at = NULL WHERE id = ?", t.sender))
      expect(await refusal(await create(t, { maskPreset: "dropship_toko" }))).toMatchObject({ code: "SENDER_NOT_VERIFIED", message: "Label masking butuh WhatsApp pengirim yang sudah diverifikasi." })
      expect(await refusal(await create(t, { codFeeMode: "buyer_bears_fee" }))).toMatchObject({ code: "SENDER_NOT_VERIFIED", message: "Kiriman COD butuh WhatsApp pengirim yang sudah diverifikasi." })
      await env.DB.prepare("UPDATE tenants SET masking_enabled = 0 WHERE id = ?").bind(t.tenantId).run()
      expect(await refusal(await create(t, { maskPreset: "dropship_toko" }))).toMatchObject({ code: "MASKING_NOT_OFFERED" })
      expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("SELECT 1 FROM bulk_import_batches").toArray().length)).toBe(0)
      expect((await create(t, { maskPreset: "standar_gerai" })).status).toBe(201)
    })

    it("what changed since the batch was made is asked again at Buat Kiriman, before any INV exists", async () => {
      const t = await maskingGerai("massalpresetbasi", 3)
      await brand(t)
      const made = async (b: Record<string, unknown>) => {
        const id = ((await (await create(t, b)).json()) as { data: { id: string } }).data.id
        for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
        return id
      }
      const sql = (q: string, ...v: SqlStorageValue[]) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec(q, ...v))
      const make = (id: string) => post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })
      const id = await made({ csv: csvOf(2), maskPreset: "dropship_toko" })

      await sql("INSERT INTO masking_usage (wib_day, count) VALUES (?, 2)", new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10))
      expect(await refusal(await make(id))).toMatchObject({ status: 422, code: "MASKING_QUOTA_EXCEEDED", message: expect.stringContaining("tersisa 1, sedangkan Paket Massal ini berisi 2 baris") })
      await sql("DELETE FROM masking_usage")
      await env.DB.prepare("UPDATE tenants SET masking_enabled = 0 WHERE id = ?").bind(t.tenantId).run()
      expect(await refusal(await make(id))).toMatchObject({ status: 422, code: "MASKING_NOT_OFFERED", message: expect.stringContaining("buat Paket Massal baru") })
      await env.DB.prepare("UPDATE tenants SET masking_enabled = 1 WHERE id = ?").bind(t.tenantId).run()
      await sql("UPDATE sender_contacts SET display_brand_name = NULL WHERE id = ?", t.sender)
      expect(await refusal(await make(id))).toMatchObject({ code: "BRAND_REQUIRED" })
      await brand(t)

      // A Non-COD batch of an unverified sender whose row was edited to COD.
      const plain = await made({ csv: csvOf(1) })
      await sql("UPDATE sender_contacts SET wa_verified_at = NULL WHERE id = ?", t.sender)
      expect(await refusal(await make(id))).toMatchObject({ code: "SENDER_NOT_VERIFIED", message: "Label masking butuh WhatsApp pengirim yang sudah diverifikasi." })
      await sql("UPDATE bulk_import_rows SET cod_goods_idr = 150000 WHERE batch_id = ?", plain)
      expect(await refusal(await make(plain))).toMatchObject({ code: "SENDER_NOT_VERIFIED", message: "Kiriman COD butuh WhatsApp pengirim yang sudah diverifikasi." })

      expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("SELECT 1 FROM shipments").toArray().length)).toBe(0)
      expect((await view(t.cookie, id)).batch.state).toBe("ready")
      await sql("UPDATE sender_contacts SET wa_verified_at = ? WHERE id = ?", Date.now(), t.sender)
      expect((await make(id)).status).toBe(200)
      expect((await view(t.cookie, id)).rows.every((r) => r.shipment_slug)).toBe(true)
    })
  })

  it("an edited ready row keeps nothing of its old quote, and an answer about the row before the edit is dropped", async () => {
    const t = await checkoutGerai("massalubah")
    // Made and edited in the object, so no real queue message races the test.
    const csv = [CSV.split("\r\n")[0]!, "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,,150000,"].join("\r\n")
    const made = await t.vault.bulkCreate(t.tenantId, { senderId: t.sender, source: "csv", fileName: null, maskPreset: "standar_gerai", codFeeMode: "none", serviceCode: "JT", actorId: t.userId }, parseRows({ csv }).rows)
    if (!made.ok) throw new Error("bulkCreate failed")
    const id = made.value.id
    type Priced = { state: string; raw_json: string; area_id: string | null; weight_gram: number; publish_shipping_idr: number | null; counter_due_idr: number | null; estimated_margin_idr: number | null; quote_json: string | null; quoted_at: number | null; service_code: string | null }
    const row = () => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<Priced>("SELECT state, raw_json, area_id, weight_gram, publish_shipping_idr, counter_due_idr, estimated_margin_idr, quote_json, quoted_at, service_code FROM bulk_import_rows WHERE batch_id = ?", id).one())
    const fresh = await row()
    await checkBatch(env, t.tenantId, id)
    const old = await row()
    expect(old).toMatchObject({ state: "ready", weight_gram: 1000 })
    const cells = JSON.parse(old.raw_json) as Record<string, unknown>
    expect(await t.vault.bulkEditRow(t.tenantId, id, 1, parseRow({ ...cells, weightGram: "3000" }, 1), { id: old.area_id!, label: "Tebet Barat" })).toEqual({ ok: true })
    const edited = await row()
    expect(edited).toMatchObject({ state: "pending", weight_gram: 3000, publish_shipping_idr: null, counter_due_idr: null, estimated_margin_idr: null, quote_json: null, quoted_at: null, service_code: null })
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: false, error: { code: "BATCH_NOT_READY" } })
    // A check that read the row before the edit answers now: the old price must not make the new weight ready.
    const late = { kind: "ready" as const, areaId: old.area_id!, areaLabel: "Tebet Barat", serviceCode: "JT", P: old.publish_shipping_idr!, F: 0, due: old.counter_due_idr!, C: 0, payable: 0, margin: 0, quoteJson: old.quote_json!, quotedAt: old.quoted_at! }
    await t.vault.bulkApplyCheck(t.tenantId, id, 1, late, { raw_json: fresh.raw_json, area_id: fresh.area_id })
    expect(await row()).toEqual(edited)
    await checkBatch(env, t.tenantId, id)
    const again = await row()
    expect(again.state).toBe("ready")
    expect(again.counter_due_idr).toBe(old.counter_due_idr! * 3)
    expect((JSON.parse(again.quote_json!) as { publish_shipping_idr: number }).publish_shipping_idr).toBe(again.publish_shipping_idr)
  })

  /** A batch made and checked in the object, so no queue message races the test. */
  async function checkedRows(t: Awaited<ReturnType<typeof checkoutGerai>>, lines: string[]) {
    const made = await t.vault.bulkCreate(t.tenantId, { senderId: t.sender, source: "csv", fileName: null, maskPreset: "standar_gerai", codFeeMode: "none", serviceCode: "JT", actorId: t.userId }, parseRows({ csv: [CSV.split("\r\n")[0]!, ...lines].join("\r\n") }).rows)
    if (!made.ok) throw new Error("bulkCreate failed")
    await checkBatch(env, t.tenantId, made.value.id)
    return made.value.id
  }
  /** The same batch issued: what the label of each row says of its recipient. */
  async function issuedRecipients(t: Awaited<ReturnType<typeof checkoutGerai>>, lines: string[]) {
    const id = await checkedRows(t, lines)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: lines.length } })
    expect(await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })).toMatchObject({ ok: true, value: { issued: lines.length } })
    return runInDurableObject(t.vault, (_i, s) =>
      s.storage.sql
        .exec<{ name: string; postal: string | null; contact: string }>("SELECT json_extract(s.true_recipient_json, '$.name') AS name, json_extract(s.true_recipient_json, '$.postal') AS postal, s.recipient_contact_id AS contact FROM bulk_import_rows r JOIN shipments s ON s.slug = r.shipment_slug WHERE r.batch_id = ? ORDER BY r.row_no", id)
        .toArray(),
    )
  }

  it("two people at one address and phone keep their own names; the same name in other capitals is one contact", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("massalnama")
    const rows = await issuedRecipients(t, ["Budi Santoso", "Siti Aminah", "BUDI SANTOSO"].map((name) => `${name},081298765432,Jl. Dago Asri No. 3,Dago,40135,Buku,500,,,,,,`))
    expect(rows.map((r) => r.name)).toEqual(["Budi Santoso", "Siti Aminah", "Budi Santoso"])
    expect(rows[2]!.contact).toBe(rows[0]!.contact)
    expect(rows[1]!.contact).not.toBe(rows[0]!.contact)
  })

  it("a row without Kode Pos prints the code of its district, also for a recipient known without one; a typed code stays", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("massalkodepos")
    const rows = await issuedRecipients(t, [
      'Dewi Lestari,081333334444,Jl. Dago Asri No. 3,"Dago, Coblong, Kota Bandung",,Buku,500,,,,,,',
      'Siti Aminah,081311112222,Jl. Dago Asri No. 5,"Dago, Coblong, Kota Bandung",40132,Buku,500,,,,,,',
      "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,,Pakaian,1000,,,,,150000,",
    ])
    expect(rows.map((r) => r.postal)).toEqual(["40135", "40132", "12810"])
    expect(rows[2]!.contact).toBe(t.recipient)
  })

  it("a district listed with a code that is not five digits brings none, and its row can still be created", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("massalkodeganjil")
    await env.CACHE_KV.put("area:v2:dago giri", JSON.stringify([{ id: "5fc62f5df8f44b34aa4c0d8c", label: "Dago Giri, Coblong, Kota Bandung, Jawa Barat", postalCode: "0" }]))
    const rows = await issuedRecipients(t, ["Dewi Lestari,081333334444,Jl. Dago Asri No. 3,Dago Giri,,Buku,500,,,,,,"])
    expect(rows.map((r) => r.postal)).toEqual([null])
  })

  it("an edited row keeps the postcode its district brought, and loses it with the district", async () => {
    const t = await checkoutGerai("massalubahkode")
    const id = await checkedRows(t, ['Dewi Lestari,081333334444,Jl. Dago Asri No. 3,"Dago, Coblong, Kota Bandung",,Buku,500,,,,,,'])
    const row = () => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ state: string; raw_json: string; area_id: string; area_label: string; postal_code: string | null }>("SELECT state, raw_json, area_id, area_label, postal_code FROM bulk_import_rows WHERE batch_id = ?", id).one())
    const ready = await row()
    expect(ready).toMatchObject({ state: "ready", postal_code: "40135" })
    // The form sends the cells of the file, whose `Kode Pos` is empty, with the district as it is.
    const cells = JSON.parse(ready.raw_json) as Record<string, unknown>
    const edit = async (change: Record<string, string>, area: { id: string; label: string }) => {
      expect(await t.vault.bulkEditRow(t.tenantId, id, 1, parseRow({ ...cells, ...change }, 1), area)).toEqual({ ok: true })
      await checkBatch(env, t.tenantId, id)
      return row()
    }
    const same = { id: ready.area_id, label: ready.area_label }
    expect(await edit({ weightGram: "0" }, same)).toMatchObject({ state: "needs_fix", postal_code: "40135" })
    expect(await edit({ weightGram: "3000" }, same)).toMatchObject({ state: "ready", postal_code: "40135" })
    expect(await edit({ postalCode: "40132" }, same)).toMatchObject({ state: "ready", postal_code: "40132" })
    // A typed code that is cleared is gone: it was no code of the district.
    expect(await edit({}, same)).toMatchObject({ state: "ready", postal_code: null })
    expect((await edit({ areaText: "Panjunan" }, { id: "5fc6474ff8f44b34aa4cdea5", label: "PANJUNAN, SUKODONO, SIDOARJO, JAWA TIMUR" })).postal_code).toBeNull()
  })

  it("rows refused while creating stay in the batch with their reason, and a batch left without a ready row is not `ready`", async () => {
    const t = await checkoutGerai("massaltertinggal")
    const id = await seedBatch(t)
    // Stored before the 120-character limit of `Catatan`.
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_rows SET note = ? WHERE batch_id = ? AND state = 'ready'", "x".repeat(150), id))
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: false, error: { code: "NOTHING_READY" } })
    const none = await view(t.cookie, id)
    expect(none.batch).toMatchObject({ state: "draft", ready_count: 0, failed_count: 5 })
    const again = await seedBatch(t)
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_rows SET note = ? WHERE batch_id = ? AND row_no = 1", "x".repeat(150), again))
    expect(await t.vault.bulkMaterialize(t.tenantId, again, t.userId, true)).toMatchObject({ ok: true, value: { created: 1 } })
    const v = await view(t.cookie, again)
    expect(v.rows.map((r) => r.state)).toEqual(["needs_fix", "created", "needs_fix", "needs_fix", "needs_fix"])
    expect(v.rows[0]!.errors).toEqual(["Catatan maksimal 120 huruf, tanpa tautan"])
    expect(v.batch.failed_count).toBe(4)
  })

  it("a suspension stops a batch that is already being issued before its next row", async () => {
    const t = await checkoutGerai("massalhenti")
    const id = await seedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
    const r = await runInDurableObject(t.vault, async (o) => {
      const real = o.dispatchShipment.bind(o)
      o.dispatchShipment = async (...a: Parameters<typeof real>) => {
        const x = await real(...a)
        await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = ?").bind(t.tenantId).run()
        return x
      }
      return o.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    })
    expect(r).toEqual({ ok: true, value: { issued: 1, held: 0, failed: 0, more: false } })
    expect(mockSeller.createCalls).toBe(1)
  })

  it("a suspension during the pickup lookup of a row sends no order, journals nothing and leaves the row unmarked", async () => {
    const t = await checkoutGerai("massaljeda")
    const id = await seedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
    const r = await runInDurableObject(t.vault, async (o: GeraiVaultDO) => {
      const inner = o as unknown as { pickupFor: (...a: unknown[]) => Promise<unknown> }
      const real = inner.pickupFor.bind(o)
      inner.pickupFor = async (...a) => {
        const x = await real(...a)
        await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = ?").bind(t.tenantId).run()
        return x
      }
      return o.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    })
    expect(r).toEqual({ ok: true, value: { issued: 0, held: 0, failed: 0, more: false } })
    expect(mockSeller.createCalls).toBe(0)
    const left = await runInDurableObject(t.vault, (_i, s) => ({ journal: s.storage.sql.exec("SELECT 1 FROM dispatch_journal").toArray().length, tried: s.storage.sql.exec("SELECT 1 FROM bulk_import_rows WHERE dispatch_attempted_at IS NOT NULL").toArray().length }))
    expect(left).toEqual({ journal: 0, tried: 0 })
  })

  it("resumed after its quotes expired, a batch issues nothing at the old price and says why; an unreadable gerai status marks no row", async () => {
    const t = await checkoutGerai("massalbasi")
    const id = await seedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
    const run = (o: GeraiVaultDO) => o.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    const rows = () => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ tried: number | null; error: string | null }>("SELECT dispatch_attempted_at AS tried, dispatch_error AS error FROM bulk_import_rows WHERE batch_id = ? AND state = 'created'", id).toArray())
    // The step throws, so the queue message gets its bounded retry.
    const failure = await runInDurableObject(t.vault, async (o: GeraiVaultDO) => {
      const inner = o as unknown as { env: Env }
      const real = inner.env
      inner.env = { ...real, DB: { prepare: () => { throw new Error("D1 down") } } } as unknown as Env
      return run(o).then(() => null, (e: Error) => e.message).finally(() => void (inner.env = real))
    })
    expect(failure).toBe("D1 down")
    expect(await rows()).toEqual([{ tried: null, error: null }, { tried: null, error: null }])
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE quote_snapshots SET expires_at = ?", Date.now() - 1))
    expect(await runInDurableObject(t.vault, run)).toEqual({ ok: true, value: { issued: 0, held: 0, failed: 2, more: false } })
    expect(mockSeller.createCalls).toBe(0)
    expect((await rows()).map((r) => r.error)).toEqual(Array(2).fill("Ongkir sudah kedaluwarsa. Cek ongkir lagi."))
    expect((await view(t.cookie, id)).batch.state).toBe("partially_failed")
  })

  /** One Non-COD and one COD row, checked and ready. */
  async function mixedBatch(t: Awaited<ReturnType<typeof checkoutGerai>>) {
    const csv = [CSV.split("\r\n")[0]!, "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,,150000,", "Budi Santoso,081298765432,Jl. Dago Asri No. 3,Dago,40135,Buku,500,,,,100000,,", "Dewi Lestari,081355556666,Jl. Tebet Barat No. 20,Tebet Barat,12810,Kaos,700,,,,,,"].join("\r\n")
    const id = ((await (await post("/bulk", t.cookie, { senderId: t.sender, csv, fileName: "campur.csv", serviceCode: "JT", codFeeMode: "none" })).json()) as { data: { id: string } }).data.id
    for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
    return id
  }
  type Told = View & { rows: Array<Row & { cause: string | null; cause_message: string | null }>; summary: Record<string, number>; balance: Record<string, unknown> | null }
  const told = async (cookie: string, id: string) => (await view(cookie, id)) as Told

  it("before creating, only the Non-COD rows count against the balance; a missing cost is unknown, not 0; Kasir sees no figure", async () => {
    const t = await checkoutGerai("massalsaldo")
    mockFaults.currentBalance = 1_000
    const id = await mixedBatch(t)
    const need = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ q: string }>("SELECT quote_json AS q FROM bulk_import_rows WHERE batch_id = ?", id).toArray().map((r) => JSON.parse(r.q) as { cod_fee_mode: string; provider_net_shipping_idr: number }).filter((q) => q.cod_fee_mode === "none").reduce((a, q) => a + q.provider_net_shipping_idr, 0))
    expect((await told(t.cookie, id)).balance).toMatchObject({ non_cod_count: 2, estimated_debit_idr: need, synced_balance_idr: 1_000, balance_sufficient: false })
    const k = await appUser("kasir.massalsaldo@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect((await told(k.cookie, id)).balance).toEqual({ non_cod_count: 2, balance_sufficient: false })
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_rows SET quote_json = json_set(quote_json, '$.provider_net_shipping_idr', NULL) WHERE batch_id = ? AND row_no = 1", id))
    expect((await told(t.cookie, id)).balance).toMatchObject({ non_cod_count: 2, estimated_debit_idr: null, balance_sufficient: null })
  })

  it("a mixed run says per row and in total what happened: held Non-COD, issued COD, a refused phone", async () => {
    const t = await checkoutGerai("massalcampur")
    const id = await mixedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: 3 } })
    mockSeller.balanceIdr = 0
    const r = await runInDurableObject(t.vault, async (o: GeraiVaultDO) => {
      const real = o.dispatchShipment.bind(o)
      let n = 0
      o.dispatchShipment = (...a: Parameters<typeof real>) => {
        if (++n === 3) mockFaults.order = "validation_error"
        return real(...a)
      }
      return o.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    })
    expect(r).toEqual({ ok: true, value: { issued: 1, held: 1, failed: 1, more: false } })
    const v = await told(t.cookie, id)
    expect(v.summary).toEqual({ issued: 1, waiting_balance: 1, rejected: 1, unknown: 0, not_sent: 0, cancelled: 0 })
    expect(v.rows.map((x) => x.cause)).toEqual(["balance", null, "address_data"])
    expect(v.balance).toBeNull()
    // The row follows the INV as it is now, not the error stored when it was tried.
    mockSeller.balanceIdr = 100_000
    await post(`/shipments/${v.rows[0]!.shipment_slug}/pay-unpaid`, t.cookie, {})
    expect((await told(t.cookie, id)).summary).toMatchObject({ issued: 2, waiting_balance: 0 })
  })

  it("a row whose issue read back as not created is a failed row with its reason, not a held one", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("massaltakjadi")
    const id = await mixedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: 3 } })
    // The first answer is a replay of an order deleted since: its read-back says so at once, the INV is a draft again.
    const untap = await tapPublicApi(t.vault, async (url, init, forward) => {
      if (!url.pathname.endsWith("/order") || init?.method !== "POST" || mockSeller.createCalls > 0) return forward()
      await forward()
      for (const o of mockCreated.values()) o.isDeleted = true
      return forward()
    })
    const r = await runInDurableObject(t.vault, (o: GeraiVaultDO) => o.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })).finally(untap)
    expect(r).toEqual({ ok: true, value: { issued: 2, held: 0, failed: 1, more: false } })
    const v = await told(t.cookie, id)
    expect(v.rows[0]).toMatchObject({ dispatch_state: "draft", cause: "not_issued", cause_message: expect.stringContaining("Resi dapat diterbitkan lagi") })
    expect(v.summary).toMatchObject({ issued: 2, not_sent: 1, unknown: 0, waiting_balance: 0 })
    const row = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ e: string | null }>("SELECT dispatch_error AS e FROM bulk_import_rows WHERE batch_id = ? AND row_no = 1", id).one().e)
    expect(row).toContain("sudah dihapus di Mengantar")
  })

  it("a row left unknown that a later read-back frees shows the reason of that read-back, not the one of its first try", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("massaltakjadi2")
    const id = await mixedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: 3 } })
    // The answer and the first read-back are lost: the row is unknown, its order exists at Mengantar.
    mockFaults.order = "timeout_after_create"
    mockFaults.readBack = "timeout"
    await runInDurableObject(t.vault, (o: GeraiVaultDO) => o.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null }))
    const before = await told(t.cookie, id)
    expect(before.rows[0]).toMatchObject({ dispatch_state: "reconciliation_needed", cause: "unknown" })
    expect(before.summary).toMatchObject({ issued: 2, unknown: 1 })
    const slug = before.rows[0]!.shipment_slug!
    // Deleted in Seller Web meanwhile: the resend replays it, and the read by its number says it is deleted.
    for (const o of mockCreated.values()) if (o.destinationMark === slug.toUpperCase()) o.isDeleted = true
    expect((await post(`/shipments/${slug}/reconcile`, t.cookie, {})).status).toBe(200)
    const v = await told(t.cookie, id)
    expect(v.rows[0]).toMatchObject({ dispatch_state: "draft", cause: "not_issued", cause_message: expect.stringContaining("sudah dihapus di Mengantar") })
    expect(v.summary).toMatchObject({ issued: 2, not_sent: 1, unknown: 0 })
  })

  it("a rejected key stops the run with nothing marked; a new key continues it, without a second order", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("massalkey")
    const id = await mixedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
    const sent: BulkMessage[] = []
    const q = { ...env, BULK_QUEUE: { send: async (m: BulkMessage) => void sent.push(m) } } as unknown as Env
    const step = async () => {
      let acked = 0
      await consumeBulkBatch({ messages: [{ body: { kind: "dispatch", tenant_id: t.tenantId, batch_id: id }, ack: () => void acked++, retry: () => undefined }] } as unknown as MessageBatch<BulkMessage>, q)
      return acked
    }
    mockFaults.orderRefusal = { status: 403, body: { success: false, message: "Not allowed" } }
    expect(await step()).toBe(1)
    // The key did not change, so nothing is queued: the open screen resumes the batch later.
    expect(sent).toEqual([])
    const v = await told(t.cookie, id)
    expect(v.batch.state).toBe("dispatching")
    expect(v.summary).toMatchObject({ issued: 0, rejected: 0, not_sent: 3 })
    expect(v.rows[0]).toMatchObject({ cause: "access", cause_message: expect.stringContaining("bukan karena saldo") })
    expect(mockSeller.createCalls).toBe(0)
    expect(await step()).toBe(1)
    expect((await told(t.cookie, id)).summary).toMatchObject({ issued: 3, not_sent: 0 })
    expect(mockSeller.createCalls).toBe(3)
  })

  it("a key refused on the pickup lookup, before any order, also names why the run stopped", async () => {
    const t = await checkoutGerai("massaljemput")
    const id = await mixedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true })
    const run = () => t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    mockFaults.publicKeyRejected = true
    expect(await run()).toMatchObject({ value: { issued: 0, failed: 0, stopped: "KEY_REJECTED" } })
    const v = await told(t.cookie, id)
    expect(v.rows[0]).toMatchObject({ dispatch_state: "draft", cause: "access", cause_message: expect.stringContaining("bukan karena saldo") })
    expect(v.rows[1]).toMatchObject({ cause: "not_issued" })
    expect(v.summary).toMatchObject({ rejected: 0, not_sent: 3 })
    delete mockFaults.publicKeyRejected
    expect(await run()).toMatchObject({ value: { issued: 3, failed: 0 } })
    expect((await told(t.cookie, id)).rows.map((x) => x.cause)).toEqual([null, null, null])
    expect(mockSeller.createCalls).toBe(3)
  })

  it("a busy Mengantar pauses the run and the row recovers; five busy answers end that row, never the queue's retries", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("massalsibuk")
    const id = await mixedBatch(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: 3 } })
    const busy = () => void (mockFaults.orderRefusal = { status: 409, body: { success: false, message: "Sedang ada proses pembuatan order JT Premium yang berjalan" } })
    const seen: string[] = []
    const q = { ...env, BULK_QUEUE: { send: async (_m: BulkMessage, o?: { delaySeconds?: number }) => void seen.push(`send:${o?.delaySeconds}`) } } as unknown as Env
    const step = () => consumeBulkBatch({ messages: [{ body: { kind: "dispatch", tenant_id: t.tenantId, batch_id: id }, ack: () => void seen.push("ack"), retry: () => void seen.push("retry") }] } as unknown as MessageBatch<BulkMessage>, q)
    const attempted = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ at: number | null; e: string | null }>("SELECT dispatch_attempted_at AS at, dispatch_error AS e FROM bulk_import_rows WHERE batch_id = ? AND state = 'created' ORDER BY row_no", id).toArray())
    for (let i = 0; i < 4; i++) {
      busy()
      await step()
    }
    expect(seen).toEqual(Array(4).fill(["send:30", "ack"]).flat())
    expect((await attempted()).every((r) => r.at === null)).toBe(true)
    // The fifth ends this row; the other two are issued in the same step.
    busy()
    await step()
    const rows = await attempted()
    expect(rows.map((r) => r.e)).toEqual(["Mengantar masih memproses resi lain untuk kurir ini. Tekan lagi sebentar lagi.", null, null])
    expect((await told(t.cookie, id)).summary).toMatchObject({ issued: 2, rejected: 1, not_sent: 0 })
    expect((await view(t.cookie, id)).batch.state).toBe("partially_failed")
    expect(mockSeller.createCalls).toBe(2)
    // Still issuable from its own page.
    const slug = (await view(t.cookie, id)).rows[0]!.shipment_slug!
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
  })

  it("CSV fixture: good rows Siap, bad rows Perlu Diperbaiki with Indonesian reasons; ambiguous area offers a picker", async () => {
    const t = await checkoutGerai("massalcsv")
    const id = await seedBatch(t)
    const v = await view(t.cookie, id)
    expect(v.batch).toMatchObject({ state: "ready", ready_count: 2, failed_count: 3 })
    const by = Object.fromEntries(v.rows.map((r) => [r.row_no, r]))
    expect(by[1]).toMatchObject({ state: "ready", counter_due_idr: expect.any(Number) })
    expect(by[2]!.state).toBe("ready")
    expect(by[3]).toMatchObject({ state: "needs_fix", errors: ["Berat kosong"] })
    expect(by[4]).toMatchObject({ state: "needs_fix", errors: ["Kecamatan tidak ditemukan"] })
    expect(by[5]).toMatchObject({ state: "needs_fix", errors: ["Kecamatan lebih dari satu, pilih yang benar"] })
    expect(by[5]!.candidates.length).toBeGreaterThanOrEqual(2)
    // Each match brings its own postal code: the row said none, and a code that fits no match is not kept over it.
    expect(by[5]!.candidates.map((c) => /^\d{5}$/.test(c.postalCode ?? ""))).toEqual(by[5]!.candidates.map(() => true))
    expect(new Set(by[5]!.candidates.map((c) => c.postalCode)).size).toBeGreaterThanOrEqual(2)
    // Fix row 5 by picking an area; row 3 by adding a weight; then remove row 4.
    await post(`/bulk/${id}/rows/5`, t.cookie, { cells: { name: "Agus Salim", phone: "081355556666", street: "Jl. Melati No. 9", areaText: "Jawa", weightGram: "700" }, areaId: by[5]!.candidates[0]!.id, areaLabel: by[5]!.candidates[0]!.label })
    await post(`/bulk/${id}/rows/3`, t.cookie, { cells: { name: "Siti Aminah", phone: "081311112222", street: "Jl. Airlangga No. 7", areaText: "Airlangga", weightGram: "1200" } })
    await post(`/bulk/${id}/rows/4`, t.cookie, { remove: true })
    await checkBatch(env, t.tenantId, id)
    // A picked district brings its postal code, as a matched one does.
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ p: string }>("SELECT postal_code AS p FROM bulk_import_rows WHERE batch_id = ? AND row_no = 5", id).one().p)).toBe(by[5]!.candidates[0]!.postalCode)
    const v2 = await view(t.cookie, id)
    expect(v2.batch).toMatchObject({ state: "ready", ready_count: 4, failed_count: 0 })
    expect(v2.totals.due).toBe(v2.rows.reduce((a, r) => a + (r.counter_due_idr ?? 0), 0))
  })

  it("a district is never guessed: a city or a postal code of another region goes to the picker, a generic word does not", async () => {
    const dago = { label: "Dago, Coblong, Kota Bandung, Jawa Barat" }
    expect(await matchArea(env, "Dago, Coblong, Kota Bandung", "40135")).toMatchObject({ ok: true, area: dago })
    expect(await matchArea(env, "Tebet Barat, Kota Jakarta Selatan", null)).toMatchObject({ ok: true, area: { postalCode: "12810" } })
    expect(await matchArea(env, "Dago, Coblong, Kota Malang", null)).toMatchObject({ ok: false, reason: "Kecamatan tidak cocok dengan kota yang ditulis, pilih yang benar", candidates: [dago] })
    expect(await matchArea(env, "Dago, Coblong", "65111")).toMatchObject({ ok: false, reason: "Kode pos tidak cocok dengan kecamatan, pilih yang benar", candidates: [dago] })
    // The official city name and a postal code typed with the place are not a contradiction; a wrong code there still is.
    expect(await matchArea(env, "Tebet Barat, Kota Adm. Jakarta Selatan 12810", null)).toMatchObject({ ok: true, area: { postalCode: "12810" } })
    expect(await matchArea(env, "Dago, Coblong, Kota Bandung 65111", null)).toMatchObject({ ok: false, reason: "Kode pos tidak cocok dengan kecamatan, pilih yang benar" })
    // The code of a neighbouring kelurahan is common and changes nothing.
    expect(await matchArea(env, "Dago, Coblong", "40132")).toMatchObject({ ok: true, area: dago })
    // The postal code picks no winner among hits the typed text contradicts.
    expect(await matchArea(env, "Sukodono, Kota Malang", "57263")).toMatchObject({ ok: false, candidates: [{ postalCode: "57263" }, {}, {}] })
  })

  it("a known kecamatan asks for its kelurahan only, and an address that names the kelurahan answers it", async () => {
    const sidoarjo = [{ postalCode: "61216" }, { postalCode: "61258" }]
    expect(await matchArea(env, "Kec. Sukodono, Sidoarjo", null)).toMatchObject({ ok: false, reason: "Kelurahan belum diisi, pilih kelurahannya", candidates: sidoarjo })
    expect(await matchArea(env, "Sukodono, Sidoarjo", null, "Jl. Mawar 1, Kel. Bangsri RT 02")).toMatchObject({ ok: true, area: { postalCode: "61258" } })
    // A street that carries the name of a kelurahan is no proof of it.
    expect(await matchArea(env, "Sukodono, Sidoarjo", null, "Jl. Bangsri No. 1")).toMatchObject({ ok: false })
    expect(await matchArea(env, "Panjunan, Sukodono, Sidoarjo", null)).toMatchObject({ ok: true, area: { postalCode: "61216" } })
    // A kelurahan nobody knows leaves the kecamatan standing.
    expect(await matchArea(env, "Karangan, Sukodono, Sidoarjo", null)).toMatchObject({ ok: false, reason: "Kelurahan tidak ditemukan, pilih yang benar", candidates: sidoarjo })
    // Namesakes: every kecamatan comes before a second kelurahan of one.
    const both = await matchArea(env, "Sukodono", null)
    expect(both).toMatchObject({ ok: false, reason: "Kecamatan lebih dari satu, pilih yang benar" })
    expect(both.ok ? [] : both.candidates.slice(0, 2).map((c) => c.city).sort()).toEqual(["SIDOARJO", "SRAGEN"])
  })

  it("a district picked on a manual row is used as it is, also after another field of the row is repaired", async () => {
    const t = await checkoutGerai("massalpilih")
    const area = { areaId: "5fc6474ff8f44b34aa4cdea5", areaLabel: "PANJUNAN, SUKODONO, SIDOARJO, JAWA TIMUR", areaText: "Sukodono", postalCode: "61216" }
    const row = { name: "Rina Kartika", phone: "085712348821", street: "Jl. Mawar No. 1", weightGram: "1000", declaredIdr: "150000", ...area }
    const res = await post("/bulk", t.cookie, { senderId: t.sender, serviceCode: "JT", codFeeMode: "none", rows: [row, { ...row, phone: "" }] })
    const id = ((await res.json()) as { data: { id: string } }).data.id
    await checkBatch(env, t.tenantId, id)
    const v = (await view(t.cookie, id)) as View & { service_name: string; rows: Array<Row & { area_id: string | null; declared_value_idr: number }> }
    expect(v.rows[0]).toMatchObject({ state: "ready", area_id: area.areaId, declared_value_idr: 150000 })
    expect(v.rows[1]).toMatchObject({ state: "needs_fix", errors: ["No HP tidak valid"], area_id: area.areaId })
    expect(v.service_name).toContain("J&T")
  })

  it("a name or address longer than the label is fixed on its row, also with the patokan of the saved contact; the public API keeps its own limits", async () => {
    const t = await checkoutGerai("massalpanjang")
    const area = { areaId: DEST, areaLabel: "Tebet Barat", areaText: "Tebet Barat" }
    const long = `Jl. ${"x".repeat(176)}`
    const street = `Jl. ${"y".repeat(96)}`
    const row = { phone: "085712348833", weightGram: "1000", declaredIdr: "150000", ...area }
    const rows = [{ ...row, name: "N".repeat(45), street: long }, { ...row, name: "Dewi Lestari", street }]
    // Saved before the limit: 100 letters and a patokan of 40.
    const saved = await t.vault.contacts(t.tenantId, { op: "create_recipient", input: { name: "Dewi Lestari", phone: row.phone, street, note: "z".repeat(40), areaId: DEST, areaLabel: "Tebet Barat" } }, "u")
    expect(saved.ok && saved.value.kind).toBe("recipient")
    const id = ((await (await post("/bulk", t.cookie, { senderId: t.sender, serviceCode: "JT", codFeeMode: "none", rows })).json()) as { data: { id: string } }).data.id
    await checkBatch(env, t.tenantId, id)
    const v = (await view(t.cookie, id)) as View & { rows: Array<Row & { raw: { street: string } }> }
    expect(v.rows).toMatchObject([
      { state: "needs_fix", errors: ["Nama penerima terlalu panjang untuk label. Singkatkan 5 huruf", "Alamat terlalu panjang untuk label. Singkatkan 60 huruf"], raw: { street: long } },
      { state: "needs_fix", errors: ["Alamat dan patokan di Kontak terlalu panjang untuk label. Singkatkan 23 huruf"] },
    ])
    await post(`/bulk/${id}/rows/1`, t.cookie, { cells: { ...rows[0], name: "Rina Kartika", street: "Jl. Mawar No. 1" }, ...area })
    await checkBatch(env, t.tenantId, id)
    expect((await view(t.cookie, id)).rows[0]).toMatchObject({ state: "ready", errors: [] })
    // As `POST /api/v1/bulk-imports` makes it.
    const api = await t.vault.bulkCreate(t.tenantId, { senderId: t.sender, source: "manual", fileName: null, maskPreset: "standar_gerai", codFeeMode: "none", serviceCode: "JT", actorId: "apikey:k1" }, parseRows({ rows }).rows)
    if (!api.ok) throw new Error("the batch was not made")
    await checkBatch(env, t.tenantId, api.value.id)
    expect((await view(t.cookie, api.value.id)).rows.map((r) => r.state)).toEqual(["ready", "ready"])
  })

  it("Riwayat Massal says how many batches there are, also beyond the ones it lists", async () => {
    const t = await checkoutGerai("massalriwayat")
    await seedBatch(t)
    await runInDurableObject(t.vault, (_i, s) => {
      for (let i = 0; i < 200; i++) s.storage.sql.exec("INSERT INTO bulk_import_batches (id, tenant_id, sender_contact_id, source, state, created_by, created_at, updated_at) VALUES (?, ?, ?, 'csv', 'draft', 'u', ?, ?)", `lama-${i}`, t.tenantId, t.sender, i, i)
    })
    const { items, total } = ((await (await appGet("/bulk", t.cookie)).json()) as { data: { items: unknown[]; total: number } }).data
    expect([items.length, total]).toEqual([200, 201])
  })

  it("create → one INV per ready row, serialized dispatch, Kasir never sees margin, atomic batch payment", async () => {
    const t = await checkoutGerai("massalbuat")
    const id = await seedBatch(t)
    expect(((await (await post(`/bulk/${id}/create`, t.cookie, {})).json()) as { error: { code: string } }).error.code).toBe("PROHIBITED_ACK_REQUIRED")
    expect((await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })).status).toBe(200)
    // Second tap: no duplicate INVs.
    expect((await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })).status).toBe(409)
    // The queued dispatch may already have run; a second run is a no-op (each row is attempted once).
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    expect(mockSeller.createCalls).toBe(2)
    const v = await view(t.cookie, id)
    expect(v.batch.state).toBe("done")
    const created = v.rows.filter((x) => x.shipment_slug)
    expect(created).toHaveLength(2)
    expect(new Set(created.map((x) => x.shipment_slug)).size).toBe(2)
    expect(created.every((x) => x.dispatch_state === "issued" && x.awb_number)).toBe(true)
    expect(v.totals.estimated_margin_idr).toBeGreaterThan(0)

    const k = await appUser("kasir.massal@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const kv = await view(k.cookie, id)
    expect(ownerOnlyKeysIn(kv)).toEqual([])

    // A row paid on its own is skipped by the batch payment; too little cash refuses and writes nothing.
    const [a, b] = created.map((x) => x.shipment_slug!)
    // Riwayat Massal counts the INVs themselves, and the rows carry the print count (a reprint needs a reason).
    const hist = async () => ((await (await appGet("/bulk", t.cookie)).json()) as { data: { items: Array<Record<string, unknown>> } }).data.items.find((x) => x.id === id)
    expect(await hist()).toMatchObject({ paid_count: 0, unpaid_count: 2 })
    expect(created.map((x) => (x as { print_count?: number }).print_count)).toEqual([0, 0])
    await post(`/shipments/${a}/payment`, t.cookie, { method: "qris" }, `single-${a}`)
    // The INV paid on its own page is no longer part of what the batch asks for.
    const left = await view(t.cookie, id)
    expect(left.totals.outstanding).toBe(left.totals.due - left.rows.find((r) => r.shipment_slug === a)!.counter_due_idr!)
    expect(await hist()).toMatchObject({ paid_count: 1, unpaid_count: 1 })
    const low = await post(`/bulk/${id}/pay`, t.cookie, { method: "tunai", cashReceivedIdr: 1000 }, "batchpay-low")
    expect(((await low.json()) as { error: { code: string } }).error.code).toBe("CASH_TOO_LOW")
    const receipts = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM counter_receipts WHERE bulk_batch_id IS NOT NULL").one().n)
    expect(receipts).toBe(0)
    // The retired method is refused for the whole batch too.
    const dep = await post(`/bulk/${id}/pay`, t.cookie, { method: "deposit" }, "batchpay-deposit")
    expect(((await dep.json()) as { error: { code: string } }).error.code).toBe("INVALID_METHOD")
    expect(await hist()).toMatchObject({ paid_count: 1, unpaid_count: 1 })
    const ok1 = await post(`/bulk/${id}/pay`, t.cookie, { method: "qris" }, "batchpay-1")
    expect(((await ok1.json()) as { data: { paid: number } }).data.paid).toBe(1)
    const again = await post(`/bulk/${id}/pay`, t.cookie, { method: "qris" }, "batchpay-1")
    expect(((await again.json()) as { data: { replayed: boolean } }).data.replayed).toBe(true)
    const rows = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ idempotency_key: string; bulk_batch_id: string }>("SELECT idempotency_key, bulk_batch_id FROM counter_receipts WHERE bulk_batch_id IS NOT NULL").toArray())
    expect(rows).toEqual([{ idempotency_key: `batchpay-1:${b}`, bulk_batch_id: id }])
  })

  it("a file uploaded twice is marked row by row, never blocked; a batch never marks its own INVs", async () => {
    const t = await checkoutGerai("massaldobel")
    const sql = <T extends Record<string, SqlStorageValue>>(q: string, ...b: SqlStorageValue[]) => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<T>(q, ...b).toArray())
    const marks = async (id: string) => (await view(t.cookie, id)).rows.map((r) => [r.row_no, (r as Row & { recent_slug: string | null }).recent_slug])
    const counter = async (sender = t.sender) => {
      const recipient = (await sql<{ id: string }>("SELECT id FROM recipient_contacts WHERE phone = '085712348821' LIMIT 1"))[0]!.id
      return ((await (await appGet(`/contacts/recent-inv?pengirim=${sender}&penerima=${recipient}`, t.cookie)).json()) as { data: { slugs: string[] } }).data.slugs
    }
    const none = [1, 2, 3, 4, 5].map((n) => [n, null])
    const first = await seedBatch(t)
    expect(await marks(first)).toEqual(none)
    expect((await post(`/bulk/${first}/create`, t.cookie, { prohibitedAck: true })).status).toBe(200)
    await t.vault.bulkDispatch(t.tenantId, first, { maskingEnabled: false, dailyQuota: null })
    const [a, b] = (await view(t.cookie, first)).rows.map((r) => r.shipment_slug)
    // Rows of the first batch that still wait beside its issued INVs (a resumed batch) are not marked by those INVs.
    await sql("UPDATE bulk_import_rows SET state = 'ready' WHERE batch_id = ?", first)
    expect(await marks(first)).toEqual(none)
    await sql("UPDATE bulk_import_rows SET state = 'created' WHERE batch_id = ? AND shipment_slug IS NOT NULL", first)

    const second = await seedBatch(t)
    expect(await marks(second)).toEqual([[1, a], [2, b], [3, null], [4, null], [5, null]])
    expect(await counter()).toEqual([a])
    // Another sender's INV is not this sender's repeat — unless it is masked and issued: then the answer is the same
    // for every sender, so it cannot be used to find out who sent it.
    const other = ((await (await post("/contacts/senders", t.cookie, { name: "Pak Budi", phone: "081234567891" })).json()) as { data: { item: { id: string } } }).data.item.id
    expect(await counter(other)).toEqual([])
    await sql("UPDATE shipments SET mask_preset = 'full_nama_gerai' WHERE slug = ?", a!)
    expect(await counter(other)).toEqual([a])
    expect(await counter()).toEqual([a])
    // Older than 24 hours, or cancelled: no mark.
    await sql("UPDATE shipments SET created_at = created_at - 90000000 WHERE slug = ?", a!)
    await sql("UPDATE shipments SET dispatch_state = 'cancelled' WHERE slug = ?", b!)
    expect(await marks(second)).toEqual(none)
    expect(await counter()).toEqual([])
    await sql("UPDATE shipments SET created_at = created_at + 90000000 WHERE slug = ?", a!)
    // The marks never stop the second set.
    expect((await post(`/bulk/${second}/create`, t.cookie, { prohibitedAck: true })).status).toBe(200)
  })

  it("rows of one file to the same phone name the first of them; a quote left at the counter marks nothing", async () => {
    const t = await checkoutGerai("massalsama")
    const slug = await readyInv(t)
    const csv = [CSV.split("\r\n")[0]!, ...["0857-1234-8821", "081298765432", "+6285712348821"].map((p, i) => `Penerima ${i + 1},${p},Jl. Mawar No. ${i + 1},Tebet Barat,12810,Baju,1000,,,,,,`)].join("\r\n")
    const id = ((await (await post("/bulk", t.cookie, { senderId: t.sender, csv, serviceCode: "JT" })).json()) as { data: { id: string } }).data.id
    const rows = async () => (await view(t.cookie, id)).rows.map((r) => { const x = r as Row & { recent_slug: string | null; same_as_row: number | null }; return [x.recent_slug, x.same_as_row] })
    expect(await rows()).toEqual([[null, null], [null, null], [null, 1]])
    // Paid, so it is a real parcel even before the courier's number exists.
    await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, "bayar-loket-1")
    expect(await rows()).toEqual([[slug, null], [null, null], [slug, 1]])
    // A row that still needs fixing (no weight) is compared by the same phone, however it was written.
    const broken = [CSV.split("\r\n")[0]!, ...["0857-1234-8821", "+62 857 1234 8821", "nomor hilang"].map((p, i) => `Penerima ${i + 1},${p},Jl. Mawar No. ${i + 1},Tebet Barat,12810,Baju,,,,,,,`)].join("\r\n")
    const second = ((await (await post("/bulk", t.cookie, { senderId: t.sender, csv: broken, serviceCode: "JT" })).json()) as { data: { id: string } }).data.id
    const fix = (await view(t.cookie, second)).rows.map((r) => { const x = r as Row & { recent_slug: string | null; recipient_phone: string | null }; return [x.state, x.recent_slug, x.recipient_phone] })
    expect(fix).toEqual([["needs_fix", slug, "085712348821"], ["needs_fix", slug, "085712348821"], ["needs_fix", null, "nomor hilang"]])
  })

  it.each([["cancel", "cancel_unknown"], ["issue", "reconciliation_needed"], ["running issue", "issuing_in_flight"]])("an INV whose %s is not settled is left out of the batch bill and its payment, and stays payable once it is", async (_what, unsettled) => {
    const t = await checkoutGerai(`massal${unsettled.replace(/_/g, "").slice(0, 12)}`)
    const id = await seedBatch(t)
    expect((await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })).status).toBe(200)
    const [a, b] = (await view(t.cookie, id)).rows.map((r) => r.shipment_slug!)
    const set = (slug: string, state: string) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE shipments SET dispatch_state = ?, updated_at = ? WHERE slug = ?", state, Date.now(), slug))
    const totals = async () => ((await (await appGet(`/bulk/${id}`, t.cookie)).json()) as { data: { totals: { due: number; outstanding: number } } }).data.totals
    const due = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ d: number }>("SELECT counter_due_idr AS d FROM shipments WHERE slug = ?", b!).one().d)
    await set(a!, unsettled)
    expect((await totals()).outstanding).toBe(due)
    const paid = await post(`/bulk/${id}/pay`, t.cookie, { method: "qris", expectedTotalIdr: due }, "batchpay-batal")
    expect(((await paid.json()) as { data: { paid: number; totalIdr: number } }).data).toMatchObject({ paid: 1, totalIdr: due })
    await set(a!, "issued")
    expect((await post(`/shipments/${a}/payment`, t.cookie, { method: "qris" }, "bayar-sisa-01")).status).toBe(200)
  })

  it("Catatan reaches the courier for a new and a known recipient, once, and stays off the contact", async () => {
    const t = await checkoutGerai("massalcatatan")
    const instructions = async () => {
      const id = await seedBatch(t)
      expect((await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })).status).toBe(200)
      await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
      const slug = (await view(t.cookie, id)).rows.find((r) => r.row_no === 2)!.shipment_slug!
      return runInDurableObject(t.vault, (_i, s) => JSON.parse(s.storage.sql.exec<{ request_json: string }>("SELECT request_json FROM dispatch_journal WHERE slug = ?", slug).one().request_json) as { orders: Array<{ customerAddress: string; deliveryInstruction?: string }> })
    }
    // First batch creates the recipient, the second one finds it.
    for (let i = 0; i < 2; i++) expect((await instructions()).orders[0]).toMatchObject({ customerAddress: "Jl. Dago Asri No. 3, RT 02", deliveryInstruction: "dekat masjid" })
  })

  it("a quote that would expire while the batch is still being issued is re-checked before any INV exists", async () => {
    const t = await checkoutGerai("massaltelat")
    const id = await seedBatch(t)
    // Two rows need one minute plus the two-minute margin: 2 minutes left is not enough, 4 is.
    const left = (min: number) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_rows SET quoted_at = ? WHERE state = 'ready'", Date.now() - (30 - min) * 60_000))
    await left(2)
    const res = await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("QUOTE_EXPIRED")
    expect((await view(t.cookie, id)).rows.filter((r) => r.shipment_slug)).toHaveLength(0)
    await checkBatch(env, t.tenantId, id)
    await left(4)
    // The outlet moved to another area: the rows are priced again before any INV exists.
    const origin = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ a: string }>("SELECT mengantar_area_id AS a FROM tenant_outlets WHERE is_default = 1").one().a)
    const outletAt = (area: string) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE tenant_outlets SET mengantar_area_id = ? WHERE is_default = 1", area))
    await outletAt("area-lain")
    expect(((await (await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })).json()) as { error: { code: string } }).error.code).toBe("QUOTE_EXPIRED")
    await outletAt(origin)
    await checkBatch(env, t.tenantId, id)
    expect((await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })).status).toBe(200)
  })

  it("re-quoting an unissued batch INV keeps the batch total equal to what the batch payment records", async () => {
    const t = await checkoutGerai("massalulang")
    const id = await seedBatch(t)
    mockFaults.order = "validation_error"
    await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    const before = await view(t.cookie, id)
    const failed = before.rows.find((r) => r.dispatch_state === "failed")!
    const list = ((await (await post(`/shipments/${failed.shipment_slug}/requote`, t.cookie, {})).json()) as { data: { cards: Array<Record<string, unknown> & { serviceCode: string; available: boolean; counterDueIdr: number }> } }).data.cards
    const other = list.find((c) => c.available && c.counterDueIdr !== failed.counter_due_idr)!
    expect((await post(`/shipments/${failed.shipment_slug}/requote`, t.cookie, other)).status).toBe(200)
    const after = await view(t.cookie, id)
    expect(after.totals.due).toBe(before.totals.due - failed.counter_due_idr! + other.counterDueIdr)
    // The total an older screen still shows is never recorded as the new one.
    const stale = await post(`/bulk/${id}/pay`, t.cookie, { method: "qris", expectedTotalIdr: before.totals.outstanding }, "batchpay-ulang")
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe("AMOUNT_CHANGED")
    const paid = await post(`/bulk/${id}/pay`, t.cookie, { method: "qris", expectedTotalIdr: after.totals.outstanding }, "batchpay-ulang")
    expect(((await paid.json()) as { data: { totalIdr: number } }).data.totalIdr).toBe(after.totals.due)
  })

  it("atomic: a receipt failure mid-batch rolls every row back", async () => {
    const t = await checkoutGerai("massalatom")
    const id = await seedBatch(t)
    await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })
    const slugs = (await view(t.cookie, id)).rows.filter((x) => x.shipment_slug).map((x) => x.shipment_slug!)
    // Pre-insert a receipt holding the second row's derived idempotency key with another slug → markPaid refuses it.
    await runInDurableObject(t.vault, (_i, s) =>
      s.storage.sql.exec(
        "INSERT INTO counter_receipts (id, tenant_id, shipment_slug, event, direction, amount_idr, method, actor_user_id, idempotency_key, created_at) VALUES ('x', ?, 'zzzzzzz', 'mark_paid', 'in', 1, 'qris', 'u', ?, 1)",
        t.tenantId,
        `batchpay-atom:${slugs[1]}`,
      ),
    )
    const res = await post(`/bulk/${id}/pay`, t.cookie, { method: "qris" }, "batchpay-atom")
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("IDEMPOTENCY_KEY_REUSED")
    const state = await runInDurableObject(t.vault, (_i, s) => ({
      receipts: s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM counter_receipts WHERE id != 'x'").one().n,
      paid: s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE counter_payment_status = 'paid'").one().n,
      batch: s.storage.sql.exec<{ counter_payment_status: string }>("SELECT counter_payment_status FROM bulk_import_batches WHERE id = ?", id).one().counter_payment_status,
    }))
    expect(state).toEqual({ receipts: 0, paid: 0, batch: "unpaid" })
  })

  it("Paket Massal stops at 15 issues in a minute; the counter still has the rest, and the batch waiting takes none of it", async () => {
    const t = await checkoutGerai("massalsisih")
    const id = await seedBatch(t)
    const counter = await readyInv(t)
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: 2 } })
    // The window is the wall-clock minute: start with 10 s left at least.
    if (Date.now() % 60_000 > 50_000) await new Promise((r) => setTimeout(r, 60_000 - (Date.now() % 60_000) + 50))
    const rate = <R>(fn: (s: SqlStorage) => R) => runInDurableObject(t.vault, (_i, s) => fn(s.storage.sql))
    await rate((s) => {
      s.exec("CREATE TABLE IF NOT EXISTS vault_rate (op TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)")
      s.exec("INSERT INTO vault_rate (op, window_start, count) VALUES ('issue', ?, 14)", Math.floor(Date.now() / 60_000) * 60_000)
    })
    const go = () => t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    expect(await go()).toMatchObject({ ok: true, value: { issued: 1, more: true } })
    expect(await go()).toMatchObject({ ok: true, value: { issued: 0, more: true } })
    expect(await rate((s) => s.exec<{ count: number }>("SELECT count FROM vault_rate WHERE op = 'issue'").one().count)).toBe(15)
    expect((await post(`/shipments/${counter}/dispatch`, t.cookie, {})).status).toBe(200)
  }, 30_000)

  it("dispatch failure keeps the provider error, no blind retry; Batalkan yang Belum Terbit cancels only unissued INVs", async () => {
    const t = await checkoutGerai("massalgagal")
    const id = await seedBatch(t)
    mockFaults.order = "validation_error"
    await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    expect(mockSeller.createCalls).toBe(1)
    const v = await view(t.cookie, id)
    expect(v.batch.state).toBe("partially_failed")
    const c = await post(`/bulk/${id}/cancel-unissued`, t.cookie, {})
    expect(((await c.json()) as { data: { cancelled: number } }).data.cancelled).toBe(1)
    const after = await view(t.cookie, id)
    expect(after.rows.filter((x) => x.shipment_slug).map((x) => x.dispatch_state).sort()).toEqual(["cancelled", "issued"])
    const list = ((await (await appGet("/bulk", t.cookie)).json()) as { data: { items: Array<{ id: string; sender_name: string }> } }).data.items
    expect(list[0]).toMatchObject({ id, sender_name: "Ibu Siti" })
  })

  it("an INV the courier refused is not owed: the batch total and the batch payment leave it out", async () => {
    const t = await checkoutGerai("massaltolak")
    const id = await seedBatch(t)
    mockFaults.order = "courier_refused"
    await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    const v = await view(t.cookie, id)
    const good = v.rows.find((x) => x.awb_number)!
    expect(v.rows.filter((x) => x.shipment_slug).map((x) => x.dispatch_state).sort()).toEqual(["failed", "issued"])
    expect(v.totals.due).toBe(good.counter_due_idr)
    const list = ((await (await appGet("/bulk", t.cookie)).json()) as { data: { items: Array<{ total_due_idr: number }> } }).data.items
    expect(list[0]!.total_due_idr).toBe(good.counter_due_idr)
    const paid = await post(`/bulk/${id}/pay`, t.cookie, { method: "qris" }, "batchpay-tolak")
    expect(((await paid.json()) as { data: { paid: number; totalIdr: number } }).data).toMatchObject({ paid: 1, totalIdr: good.counter_due_idr })
  })

  it("rejects more than 200 rows and a file without the template columns", async () => {
    const t = await checkoutGerai("massalbatas")
    const bad = await post("/bulk", t.cookie, { senderId: t.sender, csv: "Nama,HP\nA,1", serviceCode: "JT" })
    expect(((await bad.json()) as { error: { message: string } }).error.message).toBe("Kolom wajib tidak lengkap. Gunakan template Paket Massal.")
    const many = await post("/bulk", t.cookie, { senderId: t.sender, rows: Array.from({ length: 201 }, () => ({})), serviceCode: "JT" })
    expect(((await many.json()) as { error: { message: string } }).error.message).toBe("Maksimal 200 baris per Paket Massal.")
  })
})

describe("Cek Resi", () => {
  it("own INV, AWB and recipient phone → timeline; foreign AWB → not this gerai", async () => {
    const t = await checkoutGerai("cekresi")
    const id = await seedBatch(t)
    await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    const row = (await view(t.cookie, id)).rows.find((x) => x.shipment_slug)!
    const track = async (q: string) => ((await (await appGet(`/track?q=${encodeURIComponent(q)}`, t.cookie)).json()) as { data: { kind: string; items?: Array<{ slug: string; history: unknown[] | null }>; awb?: string } }).data
    // The quick answer is our own record; only the second one waits for Mengantar.
    const quick = ((await (await appGet(`/track?q=${row.awb_number}&cepat=1`, t.cookie)).json()) as { data: { kind: string; items: Array<{ slug: string; history: unknown[] | null }> } }).data
    expect([quick.kind, quick.items[0]!.slug, quick.items[0]!.history]).toEqual(["found", row.shipment_slug, null])
    const byInv = await track(`INV ${row.shipment_slug!.toUpperCase()}`)
    expect(byInv.kind).toBe("found")
    expect(byInv.items![0]!.slug).toBe(row.shipment_slug)
    expect(byInv.items![0]!.history!.length).toBeGreaterThan(0)
    expect((await track(row.awb_number!)).items![0]!.slug).toBe(row.shipment_slug)
    expect((await track("0857-1234-8821")).kind).toBe("found")
    expect(await track("JX9999999999")).toEqual({ kind: "foreign", awb: "JX9999999999" })
  })
})
