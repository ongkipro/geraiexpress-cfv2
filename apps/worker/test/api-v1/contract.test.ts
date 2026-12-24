// The `/api/v1` contract as a developer meets it (spec 08 §1–3): what a request may hold, the errors it can answer in
// words and fields of that request, and what `openapi.json` says about both.
import { exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { z } from "zod"
import { ROUTES, type Route } from "../../src/api-v1"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, DEST, post, readyInv } from "../dispatch/helpers"
import { APP } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Gerai = Awaited<ReturnType<typeof checkoutGerai>>
const ALL = ["rates:read", "finance:read", "finance:sync", "contacts:read", "contacts:write", "shipments:draft", "shipments:issue", "tracking:read"]
async function key(t: Gerai, scopes: string[] = ALL, dailyIssueCapIdr = 1_000_000) {
  const r = await post("/api-keys", t.cookie, { name: "Toko Online", scopes, dailyIssueCapIdr })
  expect(r.status).toBe(201)
  return ((await r.json()) as { data: { token: string } }).data.token
}
let n = 0
const send = (token: string, method: string, path: string, body?: unknown) =>
  exports.default.fetch(`${APP}/api/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "idempotency-key": `kontrak-${++n}`.padEnd(12, "0"), "cf-connecting-ip": "192.0.2.81" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  })
type Answer = { status: number; headers: Headers; data?: Record<string, unknown>; code?: string; message?: string; fields: Record<string, string> }
const call = async (token: string, method: string, path: string, body?: unknown): Promise<Answer> => {
  const r = await send(token, method, path, body)
  const j = (await r.json()) as { data?: Record<string, unknown>; error?: { code: string; message: string; field_errors: Record<string, string> } }
  return { status: r.status, headers: r.headers, data: j.data, code: j.error?.code, message: j.error?.message, fields: j.error?.field_errors ?? {} }
}
const routeOf = (method: string, path: string): Route => ROUTES.find((r) => r.method === method && r.path === path)!
const propsOf = (s?: z.ZodType) => (s ? Object.keys((z.toJSONSchema(s, { io: "input" }) as { properties?: object }).properties ?? {}) : [])
const sql = <T>(t: Gerai, f: (s: SqlStorage) => T) => runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => f(st.storage.sql)) as Promise<T>
const draft = async (t: Gerai, token: string, body: Record<string, unknown> = {}) => String((await call(token, "POST", "/shipments", { destination_area_id: DEST, service_code: "JT", sender_id: t.sender, recipient_id: t.recipient, content: "Pakaian", ...body })).data!.slug)
const seconds = (a: Answer) => Number(a.headers.get("retry-after"))

describe("input", () => {
  it("a body that is not JSON is refused before anything is printed; an empty body keeps the defaults; a broken path is 404 (API-13)", async () => {
    const t = await checkoutGerai("kontrakjson")
    const k = await key(t)
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const printed = () => sql(t, (s) => s.exec<{ n: number }>("SELECT print_count AS n FROM shipments WHERE slug = ?", slug).one().n)
    for (const body of ["{bad", '{"format":"roll_58mm"', "[1,"]) expect(await call(k, "POST", `/shipments/${slug}/labels`, body), body).toMatchObject({ status: 400, code: "INVALID_JSON", message: "Isi permintaan bukan JSON yang valid." })
    expect((await call(k, "POST", `/shipments/${slug}/labels`, "null")).status).toBe(422)
    expect(await printed()).toBe(0)
    const ok = await send(k, "POST", `/shipments/${slug}/labels`)
    expect([ok.status, ok.headers.get("content-type")]).toEqual([200, "application/pdf"])
    expect(await printed()).toBe(1)
    expect(await call(k, "GET", "/shipments/%E0%A4%A")).toMatchObject({ status: 404, code: "NOT_FOUND" })
  })

  it("an INV is accepted as the API itself writes it; two spellings of one INV print one label (API-12)", async () => {
    const t = await checkoutGerai("kontrakinv")
    const k = await key(t)
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    for (const s of [slug, slug.toUpperCase(), `INV%20${slug.toUpperCase()}`, `inv:${slug}`]) expect((await call(k, "GET", `/shipments/${s}`)).data!.shipment, s).toMatchObject({ slug })
    expect((await call(k, "GET", "/shipments/bukan-inv")).status).toBe(404)
    const r = await send(k, "POST", "/labels/bulk", { slugs: [slug, `INV ${slug.toUpperCase()}`] })
    expect(r.status).toBe(200)
    expect(await sql(t, (s) => s.exec<{ n: number }>("SELECT print_count AS n FROM shipments WHERE slug = ?", slug).one().n)).toBe(1)
  })
})

describe("errors", () => {
  it("every field error names a property of that request, in Indonesian (API-04)", async () => {
    const t = await checkoutGerai("kontrakgalat")
    const k = await key(t)
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    expect((await send(k, "POST", `/shipments/${slug}/labels`)).status).toBe(200)
    const who = { name: "Rina Contoh", phone: "085712340001" }
    const none = crypto.randomUUID()
    const q = { destination_area_id: DEST }
    const bad: Array<[string, string, unknown, Record<string, unknown>, string?]> = [
      ["GET", "/areas", undefined, { q: "Wajib diisi." }],
      ["GET", "/areas", undefined, { q: "Minimal 3." }, "/areas?q=ab"],
      ["POST", "/quotes", {}, { destination_area_id: "Wajib diisi." }],
      ["POST", "/quotes", { ...q, weight_gram: 5 }, { weight_gram: "Minimal 10." }],
      ["POST", "/quotes", { ...q, weight_gram: 200_000 }, { weight_gram: "Maksimal 100.000." }],
      ["POST", "/quotes", { ...q, weight_gram: "berat" }, { weight_gram: "Format tidak sesuai." }],
      ["POST", "/quotes", { destination_area_id: "x", cod_fee_mode: "cod" }, { destination_area_id: "Format tidak sesuai.", cod_fee_mode: "Pilih salah satu: none, buyer_bears_fee, sender_bears_fee, cod_all_in, dfod." }],
      ["POST", "/quotes", { ...q, cod_fee_mode: "buyer_bears_fee" }, { cod_goods_amount_idr: expect.any(String) }],
      ["POST", "/quotes", { ...q, length_cm: 10 }, { length_cm: expect.any(String) }],
      ["POST", "/shipments", { ...q, service_code: "JT", sender_id: none, recipient_id: none }, { sender_id: expect.any(String), recipient_id: expect.any(String) }],
      ["POST", "/shipments", { ...q, service_code: "JT", delivery_instruction: "lihat https://contoh.test" }, { delivery_instruction: expect.any(String) }],
      ["POST", "/shipments/{slug}/labels", {}, { reprint_reason: expect.any(String) }, `/shipments/${slug}/labels`],
      ["POST", "/shipments/{slug}/labels", { format: "a4" }, { format: expect.stringMatching(/^Pilih salah satu: label_10x15_with_stub, /) }, `/shipments/${slug}/labels`],
      ["POST", "/bulk-imports", { sender_id: none, service_code: "JT", rows: [{ name: "Rina" }] }, { sender_id: expect.any(String) }],
      ["POST", "/bulk-imports", { sender_id: t.sender, service_code: "JT", csv: "a,b\n1,2" }, { csv: expect.any(String) }],
      ["POST", "/bulk-imports", { sender_id: t.sender, service_code: "JT" }, { rows: expect.any(String) }],
      ["POST", "/bulk-imports/{id}/commit", {}, { prohibited_ack: "Wajib diisi." }, `/bulk-imports/${none}/commit`],
      ["POST", "/contacts/senders", { ...who, store_name: "https://contoh.test" }, { store_name: expect.any(String) }],
      ["POST", "/contacts/recipients", who, { street: "Wajib diisi.", area_id: "Wajib diisi.", area_label: expect.stringContaining("area_label") }],
      ["POST", "/contacts/recipients", { ...who, phone: "abcdef", street: "Jalanan", area_id: DEST, area_label: "Tebet Barat" }, { phone: expect.any(String), street: expect.any(String) }],
      ["GET", "/exceptions", undefined, { bucket: expect.stringMatching(/^Pilih salah satu: /) }, "/exceptions?bucket=semua"],
    ]
    for (const [method, path, body, fields, url] of bad) {
      const r = await call(k, method, url ?? path, body)
      const at = `${method} ${url ?? path} ${JSON.stringify(body)}`
      expect(r.status, at).toBe(422)
      expect(r.fields, at).toEqual(fields)
      const route = routeOf(method, path)
      for (const f of Object.keys(r.fields)) expect([...propsOf(route.body), ...propsOf(route.query)], at).toContain(f.split(".")[0])
      for (const m of [r.message, ...Object.values(r.fields)]) expect(m, at).not.toMatch(/expected|Invalid|diharapkan|Too (small|big)/)
    }
  })

  it("a draft for an unavailable courier answers that courier's own reason (API-10)", async () => {
    const t = await checkoutGerai("kontraklayanan")
    const k = await key(t)
    const ask = (service_code: string, more = {}) => call(k, "POST", "/shipments", { destination_area_id: DEST, service_code, ...more })
    expect(await ask("anteraja")).toMatchObject({ status: 409, code: "SERVICE_UNAVAILABLE", message: "Isi Nilai Barang minimal Rp1.000 untuk kurir ini." })
    expect((await ask("anteraja", { declared_value_idr: 150_000 })).status).toBe(201)
    const gone = { status: 409, code: "SERVICE_UNAVAILABLE", message: "Layanan ini tidak tersedia di gerai ini." }
    expect(await ask("TIDAKADA")).toMatchObject(gone)
    await sql(t, (s) => void s.exec("INSERT INTO tenant_courier_prefs (tenant_id, courier_code, enabled, pickup_mode, updated_at, updated_by) VALUES (?, 'JT', 0, 'scheduled_pickup', 1, 'x') ON CONFLICT(tenant_id, courier_code) DO UPDATE SET enabled = 0", t.tenantId))
    expect(await ask("JT")).toMatchObject(gone)
  })

  it("a parcel the counter has not checked says so, for COD and Non-COD; the key cannot confirm it; a checked unpaid INV issues and stays unpaid (API-06, API-17)", async () => {
    const t = await checkoutGerai("kontrakperiksa")
    const k = await key(t)
    const plain = await draft(t, k)
    const cod = await draft(t, k, { cod_fee_mode: "buyer_bears_fee", cod_goods_amount_idr: 150_000 })
    const message = "Kiriman ini perlu diperiksa di loket gerai sebelum resi diterbitkan."
    for (const s of [plain, cod]) expect(await call(k, "POST", `/shipments/${s}/issue`, { prohibited_ack: true })).toMatchObject({ status: 422, code: "COUNTER_CHECK_REQUIRED", message, fields: {} })
    // What else is missing is still named, in the names of this contract.
    const bare = await call(k, "POST", "/shipments", { destination_area_id: DEST, service_code: "JT" })
    const r = await call(k, "POST", `/shipments/${String(bare.data!.slug)}/issue`)
    expect(r.code).toBe("COUNTER_CHECK_REQUIRED")
    expect(Object.keys(r.fields).sort()).toEqual(["content", "recipient_id", "sender_id"])
    await post(`/shipments/${plain}/parties`, t.cookie, { prohibitedAck: true })
    expect(await call(k, "POST", `/shipments/${plain}/issue`)).toMatchObject({ status: 200, data: { state: "issued" } })
    expect((await call(k, "GET", `/shipments/${plain}`)).data!.shipment).toMatchObject({ counter_payment_status: "unpaid", counter_due_idr: 12_500 })
  })

  it("every 429 says how long to wait; the daily cap until 00.00 WIB (API-05)", async () => {
    const t = await checkoutGerai("kontraktunggu")
    const k = await key(t, ALL, 10_000)
    const slug = await readyInv(t)
    const midnight = () => Math.ceil((Math.ceil((Date.now() + 7 * 3600_000) / 86_400_000) * 86_400_000 - 7 * 3600_000 - Date.now()) / 1000)
    const cap = await call(k, "POST", `/shipments/${slug}/issue`)
    expect(cap).toMatchObject({ status: 429, code: "DAILY_CAP_REACHED" })
    expect(Math.abs(seconds(cap) - midnight())).toBeLessThanOrEqual(5)
    await sql(t, (s) => void s.exec("UPDATE vault_rate SET count = 1000 WHERE op = 'issue'"))
    const issue = await call(k, "POST", `/shipments/${slug}/issue`)
    // The window is a clock minute: right after it turned, the cap answers again.
    expect(["ISSUE_RATE_LIMITED", "DAILY_CAP_REACHED"]).toContain(issue.code)
    if (issue.code === "ISSUE_RATE_LIMITED") expect(seconds(issue)).toBeLessThanOrEqual(60)
    expect(seconds(issue)).toBeGreaterThan(0)
    expect((await call(k, "POST", "/finance/sync")).status).toBe(200)
    const sync = await call(k, "POST", "/finance/sync")
    expect([sync.code, seconds(sync)]).toEqual(["SYNC_RATE_LIMITED", 30])
    let gate: Answer
    let i = 0
    do gate = await call(k, "GET", "/areas")
    while (gate.status !== 429 && ++i < 130)
    expect([gate.code, seconds(gate)]).toEqual(["RATE_LIMITED", 60])
  })
})

it("30 API quotes in a minute, the 31st waits, and the counter still quotes and saves (PRICE-07)", { timeout: 30_000 }, async () => {
  const t = await checkoutGerai("kontrakkuota")
  const k = await key(t)
  for (let i = 0; i < 30; i++) expect((await call(k, "POST", "/quotes", { destination_area_id: DEST })).status, String(i)).toBe(200)
  const over = await call(k, "POST", "/quotes", { destination_area_id: DEST })
  expect(over).toMatchObject({ status: 429, code: "QUOTE_RATE_LIMITED" })
  expect(seconds(over)).toBeGreaterThan(0)
  // Drafts and MCP share the key's allowance, never the counter's.
  expect((await call(k, "POST", "/shipments", { destination_area_id: DEST, service_code: "JT" })).code).toBe("QUOTE_RATE_LIMITED")
  expect((await post("/quotes", t.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none" })).status).toBe(200)
  expect((await post("/quotes/freeze", t.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none", serviceCode: "JT" })).status).toBe(201)
})
