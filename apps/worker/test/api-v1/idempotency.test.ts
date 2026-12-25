// Repeated and concurrent `/api/v1` and `/mcp` writes (spec 08 §3 "Retries"). The guard is the INV or the batch itself,
// not a stored key: whatever key, API key or surface a repeat arrives on, an INV is ordered and paid at Mengantar once,
// a batch becomes INVs once, the daily cap counts once, and the repeat answers what the first call did.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { checkBatch } from "../../src/bulk/service"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockSeller, resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, DEST, post, readyInv } from "../dispatch/helpers"
import { APP, OWNER_PASSWORD } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Gerai = Awaited<ReturnType<typeof checkoutGerai>>
type Answer = { status: number; data?: Record<string, unknown>; code?: string }
const KEY = "retry-key-0001"

async function apiKey(t: Gerai, dailyIssueCapIdr = 1_000_000) {
  const r = await post("/api-keys", t.cookie, { password: OWNER_PASSWORD, name: "Toko Online", scopes: ["rates:read", "shipments:draft", "shipments:issue", "tracking:read"], dailyIssueCapIdr })
  expect(r.status).toBe(201)
  return ((await r.json()) as { data: { id: string; token: string } }).data
}
async function send(token: string, path: string, body?: unknown, idempotencyKey: string = KEY): Promise<Answer> {
  const r = await exports.default.fetch(`${APP}/api/v1${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": idempotencyKey, "content-type": "application/json", "cf-connecting-ip": "192.0.2.79" },
    body: body ? JSON.stringify(body) : undefined,
  })
  const j = (await r.json()) as { data?: Record<string, unknown>; error?: { code: string } }
  return { status: r.status, ...(j.data ? { data: j.data } : {}), ...(j.error ? { code: j.error.code } : {}) }
}
async function mcp(token: string, name: string, args: Record<string, unknown>) {
  const r = await exports.default.fetch(`${APP}/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "192.0.2.79" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  })
  return ((await r.json()) as { result: { isError: boolean; structuredContent: Record<string, unknown> } }).result
}
const mcpIssue = (token: string, inv: string) => mcp(token, "issue_paid_shipment", { inv, idempotency_key: KEY })
const count = (t: Gerai, query: string, ...args: string[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>(query, ...args).one().n)
/** Orders this gerai sent to Mengantar (its own journal: the queue of an earlier test may still be sending others). */
const orders = (t: Gerai) => count(t, "SELECT COUNT(*) AS n FROM dispatch_journal WHERE op = 'create_order'")
const spent = (t: Gerai) => count(t, "SELECT COALESCE(SUM(amount_idr), 0) AS n FROM api_key_spend")

const row = (i: number) => ({ name: `Rina Contoh ${i}`, phone: `08571234880${i}`, street: `Jl. Tebet Barat No. ${i}`, areaText: "Tebet Barat", postalCode: "12810", content: "Pakaian", weightGram: 1000 })
async function readyBatch(t: Gerai, token: string, rows: unknown[] = [row(1), row(2)]) {
  const r = await send(token, "/bulk-imports", { sender_id: t.sender, service_code: "JT", rows })
  expect(r.status).toBe(201)
  const id = String(r.data!.id)
  for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
  return id
}
const commit = (token: string, id: string, k?: string) => send(token, `/bulk-imports/${id}/commit`, { prohibited_ack: true }, k)

describe("issue", () => {
  it("concurrent and repeated calls, over REST and MCP, with the same or another key: one order, one cap reservation, the same answer", async () => {
    const t = await checkoutGerai("idemterbit")
    const [a, b] = [await apiKey(t), await apiKey(t)]
    const slug = await readyInv(t)
    const race = await Promise.all([send(a.token, `/shipments/${slug}/issue`), send(a.token, `/shipments/${slug}/issue`), send(b.token, `/shipments/${slug}/issue`, undefined, "other-key-0001"), mcpIssue(a.token, slug)])
    const http = race.slice(0, 3) as Answer[]
    expect(http.some((r) => r.status === 200)).toBe(true)
    for (const r of http) if (r.status !== 200) expect(r).toEqual({ status: 409, code: "DISPATCH_IN_PROGRESS" })
    const again = await send(a.token, `/shipments/${slug}/issue`)
    expect(again).toMatchObject({ status: 200, data: { state: "issued", awb: expect.any(String) } })
    for (const r of http) if (r.status === 200) expect(r).toEqual(again)
    expect(await send(b.token, `/shipments/${slug}/issue`, undefined, "other-key-0002")).toEqual(again)
    expect(await mcpIssue(a.token, slug)).toMatchObject({ isError: false, structuredContent: again.data })
    expect(mockSeller.createCalls).toBe(1)
    expect(await count(t, "SELECT COUNT(*) AS n FROM api_key_spend")).toBe(1)
  })

  it("an answer Mengantar never gave is read back, and a refusal (nothing created) may be tried again under the same key", async () => {
    const t = await checkoutGerai("idemputus")
    const k = await apiKey(t)
    const lost = await readyInv(t)
    mockFaults.order = "timeout_after_create"
    await send(k.token, `/shipments/${lost}/issue`)
    expect(await send(k.token, `/shipments/${lost}/issue`)).toMatchObject({ status: 200, data: { state: "issued" } })
    expect(mockCreated.size).toBe(1)
    const refused = await readyInv(t)
    mockFaults.order = "validation_error"
    expect(await send(k.token, `/shipments/${refused}/issue`)).toMatchObject({ status: 422, code: "PROVIDER_REJECTED" })
    const failed = await exports.default.fetch(`${APP}/api/v1/exceptions?bucket=perlu_tindakan`, { headers: { authorization: `Bearer ${k.token}`, "cf-connecting-ip": "192.0.2.79" } })
    expect(await failed.json()).toMatchObject({ data: { counts: { perlu_tindakan: 1 }, items: [{ slug: refused }] } })
    expect(await mcp(k.token, "list_attention_shipments", { bucket: "perlu_tindakan" })).toMatchObject({ isError: false, structuredContent: { items: [{ slug: refused }] } })
    mockFaults.order = undefined
    expect(await send(k.token, `/shipments/${refused}/issue`)).toMatchObject({ status: 200, data: { state: "issued" } })
    expect(mockCreated.size).toBe(2)
  })

  it("a gerai that is being updated answers 503 to a repeat, never that the INV does not exist (a client would order again)", async () => {
    const t = await checkoutGerai("idempulih")
    const k = await apiKey(t)
    const slug = await readyInv(t)
    const first = await send(k.token, `/shipments/${slug}/issue`)
    const state = (v: string) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE schema_version SET state = ? WHERE id = 1", v))
    await state("recovery")
    for (const path of [`/shipments/${slug}/issue`, `/shipments/${slug}/pay-unpaid`]) expect(await send(k.token, path)).toEqual({ status: 503, code: "TENANT_NOT_READY" })
    expect(await mcpIssue(k.token, slug)).toMatchObject({ isError: true, structuredContent: { error: { code: "TENANT_NOT_READY" } } })
    await state("ok")
    expect(await send(k.token, `/shipments/${slug}/issue`)).toEqual(first)
    expect(await orders(t)).toBe(1)
  })

  it("one key value on another INV or in another gerai never mixes them up", async () => {
    const [t, u] = [await checkoutGerai("idemsatu"), await checkoutGerai("idemdua")]
    const [a, b] = [await apiKey(t), await apiKey(u)]
    const [one, two, other] = [await readyInv(t), await readyInv(t), await readyInv(u)]
    const r1 = await send(a.token, `/shipments/${one}/issue`)
    expect(await send(b.token, `/shipments/${one}/issue`)).toEqual({ status: 404, code: "SHIPMENT_NOT_FOUND" })
    expect(await send(b.token, `/shipments/${one}/pay-unpaid`)).toEqual({ status: 404, code: "SHIPMENT_NOT_FOUND" })
    const r2 = await send(a.token, `/shipments/${two}/issue`)
    const r3 = await send(b.token, `/shipments/${other}/issue`)
    expect(new Set([r1, r2, r3].map((r) => r.data!.awb)).size).toBe(3)
    expect(mockSeller.createCalls).toBe(3)
  })
})

describe("pay-unpaid", () => {
  it("concurrent and repeated calls pay Mengantar once; a repeat after success answers the issued INV", async () => {
    const t = await checkoutGerai("idembayar")
    const [a, b] = [await apiKey(t), await apiKey(t)]
    const slug = await readyInv(t)
    mockSeller.balanceIdr = 0
    expect(await send(a.token, `/shipments/${slug}/issue`)).toMatchObject({ data: { state: "provider_unpaid_hold" } })
    const reserved = await spent(t)
    expect(await send(a.token, `/shipments/${slug}/pay-unpaid`)).toMatchObject({ status: 402, code: "INSUFFICIENT_BALANCE" })
    mockSeller.balanceIdr = 1_000_000
    const calls = mockSeller.payUnpaidCalls
    const race = await Promise.all([send(a.token, `/shipments/${slug}/pay-unpaid`), send(a.token, `/shipments/${slug}/pay-unpaid`)])
    const paid = race.find((r) => r.status === 200)!
    expect(paid).toMatchObject({ data: { state: "issued", awb: expect.any(String) } })
    for (const r of race) if (r !== paid && r.status !== 200) expect(r).toEqual({ status: 409, code: "PAY_IN_PROGRESS" })
    expect(await send(a.token, `/shipments/${slug}/pay-unpaid`)).toEqual(paid)
    expect(await send(b.token, `/shipments/${slug}/pay-unpaid`, undefined, "other-key-0001")).toEqual(paid)
    expect(mockSeller.payUnpaidCalls).toBe(calls + 1)
    expect(await spent(t)).toBe(reserved)
    // An INV that is not issued and not held is still refused.
    expect(await send(a.token, `/shipments/${await readyInv(t)}/pay-unpaid`)).toEqual({ status: 409, code: "NOT_UNPAID_HOLD" })
  })
})

describe("Paket Massal", () => {
  it("concurrent and repeated commits create the INVs and reserve the cap once, and a repeat answers the same count", async () => {
    const t = await checkoutGerai("idemmassal")
    const k = await apiKey(t)
    const id = await readyBatch(t, k.token, [row(1), row(2), { name: "Tanpa Alamat" }])
    const other = await apiKey(await checkoutGerai("idemmassaldua"))
    expect(await commit(other.token, id)).toEqual({ status: 404, code: "BATCH_NOT_FOUND" })
    const race = await Promise.all([commit(k.token, id), commit(k.token, id)])
    const created = { status: 200, data: { created: 2 } }
    expect(race).toEqual([created, created])
    const reserved = await spent(t)
    expect(await commit(k.token, id)).toEqual(created)
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    expect(await commit(k.token, id, "other-key-0001")).toEqual(created)
    expect(await count(t, "SELECT COUNT(*) AS n FROM shipments")).toBe(2)
    expect(await orders(t)).toBe(2)
    expect(await spent(t)).toBe(reserved)
    // The same key on another batch commits that batch.
    expect(await commit(k.token, await readyBatch(t, k.token, [row(3)]))).toEqual({ status: 200, data: { created: 1 } })
  })

  it("a repeat whose first call left no queue message behind starts the dispatch again", { timeout: 20_000 }, async () => {
    const t = await checkoutGerai("idemmassalhenti")
    const k = await apiKey(t)
    const id = await readyBatch(t, k.token, [row(1)])
    // Committed, but the queue message was lost and nothing moved for five minutes.
    expect(await t.vault.bulkMaterialize(t.tenantId, id, `apikey:${k.id}`, true, { keyId: k.id, capIdr: 1_000_000 })).toMatchObject({ ok: true })
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE bulk_import_batches SET updated_at = ? WHERE id = ?", Date.now() - 301_000, id))
    expect(await commit(k.token, id)).toEqual({ status: 200, data: { created: 1 } })
    await vi.waitFor(async () => expect(await count(t, "SELECT COUNT(*) AS n FROM bulk_import_batches WHERE state = 'done'")).toBe(1), { timeout: 10_000, interval: 100 })
    expect(await orders(t)).toBe(1)
  })

  it("a batch with no ready row is refused, and a courier service that does not exist is refused at upload, as at the counter", async () => {
    const t = await checkoutGerai("idemmassalcek")
    const k = await apiKey(t)
    expect(await commit(k.token, await readyBatch(t, k.token, [{ name: "Tanpa Alamat" }]))).toEqual({ status: 409, code: "BATCH_NOT_READY" })
    expect(await send(k.token, "/bulk-imports", { sender_id: t.sender, service_code: "TIDAKADA", rows: [row(1)] })).toEqual({ status: 422, code: "INVALID_SERVICE" })
  })
})

it("calls without a retry promise spend nothing: a repeated quote stores no INV, a repeated draft makes another INV", async () => {
  const t = await checkoutGerai("idemdraf")
  const k = await apiKey(t)
  const quote = { destination_area_id: DEST, weight_gram: 1000 }
  expect((await Promise.all([send(k.token, "/quotes", quote), send(k.token, "/quotes", quote)])).map((r) => r.status)).toEqual([200, 200])
  expect(await count(t, "SELECT COUNT(*) AS n FROM inv_slugs")).toBe(0)
  const drafts = await Promise.all([1, 2].map(() => send(k.token, "/shipments", { ...quote, service_code: "JT" })))
  expect(new Set(drafts.map((r) => r.data!.slug)).size).toBe(2)
  expect(await spent(t)).toBe(0)
  expect(await orders(t)).toBe(0)
})
