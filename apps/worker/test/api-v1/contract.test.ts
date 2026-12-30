// The `/api/v1` contract as a developer meets it (spec 08 §1–3): what a request may hold, the errors it can answer in
// words and fields of that request, and what `openapi.json` says about both.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { z } from "zod"
import { openApi, ROUTES, type Route } from "../../src/api-v1"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { checkBatch } from "../../src/bulk/service"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, DEST, post, readyInv } from "../dispatch/helpers"
import { APP, OWNER_PASSWORD, appGet } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Gerai = Awaited<ReturnType<typeof checkoutGerai>>
const ALL = ["rates:read", "finance:read", "finance:sync", "contacts:read", "contacts:write", "shipments:draft", "shipments:issue", "tracking:read"]
async function key(t: Gerai, scopes: string[] = ALL, dailyIssueCapIdr = 1_000_000) {
  const r = await post("/api-keys", t.cookie, { password: OWNER_PASSWORD, name: "Toko Online", scopes, dailyIssueCapIdr })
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
type Doc = { paths: Record<string, Record<string, { description: string; parameters: Array<Record<string, unknown>>; requestBody?: { content: Record<string, { schema: Record<string, unknown> }> }; responses: Record<string, { description: string; headers?: object; content: Record<string, { schema: { properties?: { data: object } } }> }> }>> }
const doc = JSON.parse(JSON.stringify(openApi("https://contoh.test"))) as Doc
/** One call, checked against the document: a refusal is declared with that status and code, an answer fits its schema. */
const call = async (token: string, method: string, path: string, body?: unknown): Promise<Answer> => {
  const r = await send(token, method, path, body)
  const j = (await r.json()) as { data?: Record<string, unknown>; error?: { code: string; message: string; field_errors: Record<string, string> } }
  const bare = path.split("?")[0]!
  const route = ROUTES.find((x) => x.method === method && x.path === bare) ?? ROUTES.find((x) => x.method === method && new RegExp(`^${x.path.replace(/\{\w+\}/g, "[^/]+")}$`).test(bare))!
  const at = `${method} ${path} ${r.status} ${j.error?.code ?? ""}`
  if (j.error) expect(doc.paths[route.path]![method.toLowerCase()]!.responses[r.status]?.description, at).toContain(`\`${j.error.code}\``)
  else expect(route.response!.safeParse(j.data).error?.issues ?? [], at).toEqual([])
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

describe("reading", () => {
  it("contact lists page through every contact; an unknown parameter is refused (API-03)", async () => {
    const t = await checkoutGerai("kontrakhalaman")
    const k = await key(t)
    await sql(t, (s) => {
      for (let i = 1; i < 60; i++) {
        const phone = `0857${String(10_000_000 + i)}`
        s.exec("INSERT INTO recipient_contacts (id, tenant_id, name, phone, street_address, created_at, updated_at) VALUES (?, ?, ?, ?, 'Jl. Contoh No. 1', ?, ?)", crypto.randomUUID(), t.tenantId, `Penerima ${i}`, phone, i, i)
        s.exec("INSERT INTO sender_contacts (id, tenant_id, sender_kind, true_name, true_phone, created_at, updated_at) VALUES (?, ?, 'walk_in', ?, ?, ?, ?)", crypto.randomUUID(), t.tenantId, `Pengirim ${i}`, phone, i, i)
      }
    })
    for (const path of ["/contacts/recipients", "/contacts/senders"]) {
      const ids = async (q: string) => ((await call(k, "GET", `${path}${q}`)).data!.items as Array<{ id: string }>).map((x) => x.id)
      const first = await ids("")
      const second = await ids("?page=2")
      expect([first.length, second.length, new Set([...first, ...second]).size], path).toEqual([50, 10, 60])
      expect(await ids("?page=9")).toEqual(second)
      expect(await ids("?limit=200")).toHaveLength(60)
      expect((await call(k, "GET", `${path}?halaman=2`)).fields).toEqual({ halaman: "Kolom ini tidak dikenal." })
      expect((await call(k, "GET", `${path}?limit=201`)).fields).toEqual({ limit: "Maksimal 200." })
      expect((await call(k, "GET", `${path}?page=0`)).status).toBe(422)
    }
    expect((await call(k, "GET", "/shipments?status=delivered")).fields).toEqual({ status: "Kolom ini tidak dikenal." })
  })

  it("an AWB finds its shipment at any age and nothing but that; the backlog tabs are not cut at 180 days (API-08)", async () => {
    const t = await checkoutGerai("kontrakresi")
    const k = await key(t)
    const old = await readyInv(t)
    const fresh = await readyInv(t)
    for (const s of [old, fresh]) expect((await post(`/shipments/${s}/dispatch`, t.cookie, {})).status).toBe(200)
    await sql(t, (s) => void s.exec("UPDATE shipments SET created_at = created_at - ? WHERE slug = ?", 181 * 86_400_000, old))
    const awb = await sql(t, (s) => s.exec<{ a: string }>("SELECT awb_number AS a FROM shipments WHERE slug = ?", old).one().a)
    const slugs = async (q: string) => ((await call(k, "GET", `/shipments${q}`)).data!.items as Array<{ slug: string }>).map((x) => x.slug)
    for (const spelled of [awb, awb.toLowerCase(), `${awb.slice(0, 4)} ${awb.slice(4)}`]) expect(await slugs(`?awb=${encodeURIComponent(spelled)}`), spelled).toEqual([old])
    expect(await slugs("?awb=rina")).toEqual([])
    expect(await slugs(`?awb=${fresh}`)).toEqual([])
    expect((await call(k, "GET", "/shipments?awb=%20")).status).toBe(422)
    expect(await slugs("?q=rina")).toEqual([fresh])
    expect(await slugs("")).toEqual([fresh])
    expect(new Set(await slugs("?tab=belum-dibayar"))).toEqual(new Set([old, fresh]))
    expect(doc.paths["/shipments"]!.get!.description).toMatch(/180 days.*Drafts are not listed/s)
  })

  it("a print names the INVs it left out, on both formats (API-07)", async () => {
    const t = await checkoutGerai("kontraklabel")
    const k = await key(t)
    const issued = await readyInv(t)
    expect((await post(`/shipments/${issued}/dispatch`, t.cookie, {})).status).toBe(200)
    const waiting = await readyInv(t)
    for (const format of ["label_10x15", "roll_58mm"]) {
      const r = await send(k, "POST", "/labels/bulk", { slugs: [issued, waiting], format, reprint_reason: "Label pertama rusak" })
      expect([r.status, r.headers.get("x-refused"), r.headers.get("x-refused-inv")], format).toEqual([200, "1", `${waiting}:NO_AWB`])
    }
    const all = await send(k, "POST", `/shipments/${issued}/labels`, { format: "roll_58mm", reprint_reason: "Label pertama rusak" })
    expect([all.headers.get("x-refused"), all.headers.get("x-refused-inv")]).toEqual(["0", null])
    for (const p of ["/labels/bulk", "/shipments/{slug}/labels"]) expect(Object.keys(doc.paths[p]!.post!.responses["200"]!.headers!)).toEqual(["x-refused", "x-refused-inv"])
  })

  it("the finance summary dates its profit and counts every open Selisih (MONEY-07, MONEY-12)", async () => {
    const t = await checkoutGerai("kontrakkeuangan")
    const k = await key(t)
    await sql(t, (s) => {
      for (let i = 0; i < 130; i++) s.exec("INSERT INTO finance_discrepancies (id, kind, invoice_id, shipment_slug, created_at) VALUES (?, 'adjustment', ?, '', ?)", crypto.randomUUID(), `inv-${i}`, i)
    })
    const { summary, discrepancies } = (await call(k, "GET", "/finance/summary?periode=hari-ini")).data as { summary: { profit_period: { from: string; to: string; days: number } }; discrepancies: number }
    const wib = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10)
    expect(summary.profit_period).toEqual({ from: wib(Date.now() - 29 * 86_400_000), to: wib(Date.now()), days: 30 })
    expect(discrepancies).toBe(130)
    const app = ((await (await appGet("/finance", t.cookie)).json()) as { data: { discrepancies: unknown[] } }).data
    expect(app.discrepancies).toHaveLength(100)
    expect((await call(k, "GET", "/finance/analytics?periode=hari-ini")).data).toMatchObject({ period: { days: 1 }, actions: { variance: 130 } })
  })
})

describe("Paket Massal (API-02)", () => {
  /** What the document says about one row: its fields, without the deprecated spellings. */
  const rowSchema = () => (doc.paths["/bulk-imports"]!.post!.requestBody!.content["application/json"]!.schema.properties as { rows: { items: { additionalProperties: boolean; properties: Record<string, { description: string; deprecated?: boolean }> } }; csv: { description: string } })
  const VALUES: Record<string, string | number> = { name: "Rina Contoh", phone: "085712348801", street: "Jl. Tebet Barat No. 1", area: "Tebet Barat", postal_code: "12810", content: "Pakaian", weight_gram: 1200, length_cm: 30, width_cm: 20, height_cm: 10, cod_goods_amount_idr: 0, declared_value_idr: 150_000, note: "Titip pos satpam" }

  it("a row and a CSV written from the document alone become ready; the old keys still work; an unknown key is named", async () => {
    const t = await checkoutGerai("kontrakmassal")
    const k = await key(t)
    const items = rowSchema().rows.items
    expect(items.additionalProperties).toBe(false)
    const current = Object.keys(items.properties).filter((f) => !items.properties[f]!.deprecated)
    expect(current.sort()).toEqual(Object.keys(VALUES).sort())
    const required = current.filter((f) => items.properties[f]!.description.startsWith("Required"))
    expect(required.sort()).toEqual(["area", "name", "phone", "street", "weight_gram"])
    const headers = [...rowSchema().csv.description.split("Required:")[0]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)
    expect(headers).toHaveLength(14)
    const pick = (f: string[]) => Object.fromEntries(f.map((x) => [x, VALUES[x]]))
    const old = { name: "Rina Contoh", phone: "085712348802", street: "Jl. Tebet Barat No. 2", areaText: "Tebet Barat", postalCode: "12810", weightGram: 1200, declaredIdr: 150_000 }
    const cod = { ...pick(required), phone: "085712348803", cod_goods_amount_idr: 150_000 }
    const csv = [headers.join(";"), ["Rina Contoh", "085712348804", "Jl. Tebet Barat No. 4", "Tebet Barat", "Tebet", "12810", "Pakaian", "1200", "", "", "", "", "", ""].join(";")].join("\n")
    for (const body of [{ rows: [pick(current), pick(required), old, cod] }, { csv }]) {
      const made = await call(k, "POST", "/bulk-imports", { sender_id: t.sender, service_code: "JT", ...body })
      expect(made.status).toBe(201)
      const id = String(made.data!.id)
      for (let i = 0; i < 4 && (await checkBatch(env, t.tenantId, id)).more; i++);
      const rows = (await call(k, "GET", `/bulk-imports/${id}`)).data!.rows as Array<{ state: string; errors: string[] }>
      for (const r of rows) expect(r).toMatchObject({ state: "ready", errors: [] })
      const stored = await sql(t, (s) => s.exec("SELECT weight_gram, declared_value_idr, cod_goods_idr, note, length_cm, cod_collection_total_idr > 0 AS cod FROM bulk_import_rows WHERE batch_id = ? ORDER BY row_no", id).toArray())
      if ("rows" in body) {
        expect(stored[0]).toMatchObject({ weight_gram: 1200, declared_value_idr: 150_000, note: "Titip pos satpam", length_cm: 30 })
        expect(stored[2]).toMatchObject({ weight_gram: 1200, declared_value_idr: 150_000 })
        expect(stored[3]).toMatchObject({ cod_goods_idr: 150_000, cod: 1 })
      }
    }
    const typo = await call(k, "POST", "/bulk-imports", { sender_id: t.sender, service_code: "JT", rows: [pick(required), { recipient_name: "Rina" }] })
    expect(typo).toMatchObject({ status: 422, code: "INVALID_REQUEST", fields: { "rows.1.recipient_name": "Kolom ini tidak dikenal." } })
  })
})

describe("openapi.json", () => {
  const ops = Object.entries(doc.paths).flatMap(([path, o]) => Object.entries(o).map(([method, op]) => ({ at: `${method} ${path}`, path, op })))

  it("every JSON answer has a schema, and every operation the errors it shares (API-05, API-09)", () => {
    expect(ops).toHaveLength(ROUTES.length)
    for (const { at, path, op } of ops) {
      const ok = (op.responses["200"] ?? op.responses["201"])!.content
      if (ok["application/json"]) expect(Object.keys((ok["application/json"].schema.properties!.data as { properties?: object }).properties ?? {}), at).not.toEqual([])
      expect(Object.keys(op.responses), at).toEqual(expect.arrayContaining(["401", "403", "429", "500", "503", ...(path.includes("{") ? ["404"] : []), ...(op.requestBody ? ["400", "422"] : [])]))
      if (op.parameters.some((p) => p.name === "Idempotency-Key")) expect(op.responses["400"]!.description, at).toContain("IDEMPOTENCY_KEY_REQUIRED")
      expect(Object.keys(op.responses["429"]!.headers ?? {}), at).toEqual(["Retry-After"])
      for (const p of op.parameters.filter((x) => x.in === "path")) expect(p.schema, at).toMatchObject(p.name === "slug" ? { pattern: expect.any(String), example: "8k4m2p7" } : { format: "uuid" })
    }
  })

  it("the texts say what a caller cannot see: price expiry, counter check, unpaid issue, goods value, limits (API-06, API-14, API-17)", () => {
    const text = JSON.stringify(openApi("https://contoh.test"))
    expect(text).toContain("End of the quoted price (30 minutes). The INV stays valid; the counter calculates the price again.")
    for (const p of ["/shipments", "/shipments/{slug}/issue"]) expect(doc.paths[p]!.post!.description).toContain("COUNTER_CHECK_REQUIRED")
    expect(doc.paths["/shipments/{slug}/issue"]!.post!.description).toContain("an unpaid INV stays unpaid")
    expect(text).toContain("the basis of Mengantar's compensation, at no extra charge")
    for (const limit of ["60 requests per minute per key", "30 quotes and drafts per minute", "20 issued INVs per minute", "one finance sync per 30 seconds", "per WIB day"]) expect(text).toContain(limit)
  })

  it("the answers of every JSON route fit the document, with and without finance:read (API-09)", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("kontrakjawaban")
    for (const scopes of [ALL, ALL.filter((s) => s !== "finance:read")]) {
      const k = await key(t, scopes)
      const seen = new Set<string>()
      // `call` checks each answer against the schema of its route.
      const ok = async (method: string, path: string, route: string, body?: unknown) => {
        const a = await call(k, method, path, body)
        expect(a.status, `${method} ${path}`).toBe(routeOf(method, route).status ?? 200)
        seen.add(`${method} ${route}`)
        return a.data!
      }
      const area = ((await ok("GET", "/areas?q=tebet", "/areas")).items as Array<{ id: string; label: string }>)[0]!
      const who = { name: "Rina Contoh", phone: scopes === ALL ? "085712348811" : "085712348812", street: "Jl. Contoh No. 5", area_id: area.id, area_label: area.label }
      const sender = (await ok("POST", "/contacts/senders", "/contacts/senders", who)).item as { id: string }
      await ok("POST", `/contacts/senders/${sender.id}`, "/contacts/senders/{id}", who)
      const recipient = (await ok("POST", "/contacts/recipients", "/contacts/recipients", who)).item as { id: string }
      await ok("POST", `/contacts/recipients/${recipient.id}`, "/contacts/recipients/{id}", who)
      await ok("GET", "/contacts/senders", "/contacts/senders")
      await ok("GET", "/contacts/recipients", "/contacts/recipients")
      await ok("GET", `/contacts/recipient-risk?phone=${who.phone}`, "/contacts/recipient-risk")
      await ok("POST", "/quotes", "/quotes", { destination_area_id: DEST })
      const slug = await draft(t, k)
      seen.add("POST /shipments")
      await post(`/shipments/${slug}/parties`, t.cookie, { prohibitedAck: true })
      await ok("POST", `/shipments/${slug}/issue`, "/shipments/{slug}/issue")
      // A repeat after the payment answers the resi (spec 08 §3 "Retries").
      await ok("POST", `/shipments/${slug}/pay-unpaid`, "/shipments/{slug}/pay-unpaid")
      await ok("GET", `/shipments/${slug}`, "/shipments/{slug}")
      await sql(t, (s) => {
        s.exec("UPDATE shipments SET status = 'rts_in_transit', last_provider_event_at = 1 WHERE slug = ?", slug)
        s.exec("UPDATE shipments SET provider_status_conflict_at = 1 WHERE slug = ?", slug)
      })
      expect(await ok("GET", "/returns", "/returns")).toMatchObject({ incoming: expect.arrayContaining([expect.objectContaining({ slug })]) })
      expect((await ok("GET", "/exceptions?bucket=bertentangan", "/exceptions")).items).toEqual(expect.arrayContaining([expect.objectContaining({ slug })]))
      await ok("GET", "/shipments", "/shipments")
      const batch = String((await ok("POST", "/bulk-imports", "/bulk-imports", { sender_id: t.sender, service_code: "JT", rows: [{ name: "Rina Contoh", phone: "085712348805", street: "Jl. Tebet Barat No. 1", area: "Tebet Barat", postal_code: "12810", weight_gram: 1000 }, { name: "Rina" }] })).id)
      for (let i = 0; i < 4 && (await checkBatch(env, t.tenantId, batch)).more; i++);
      const { rows } = await ok("GET", `/bulk-imports/${batch}`, "/bulk-imports/{id}")
      expect(rows).toMatchObject([{ state: "ready" }, { state: "needs_fix" }])
      await ok("POST", `/bulk-imports/${batch}/commit`, "/bulk-imports/{id}/commit", { prohibited_ack: true })
      if (scopes === ALL) {
        await ok("GET", "/finance/summary", "/finance/summary")
        expect((await ok("GET", "/finance/analytics", "/finance/analytics")).recent).not.toEqual([])
      }
      await sql(t, (s) => void s.exec("UPDATE finance_sync_state SET last_manual_at = NULL"))
      expect("balance" in (await ok("POST", "/finance/sync", "/finance/sync"))).toBe(scopes === ALL)
      const json = ROUTES.filter((r) => !r.produces && (scopes === ALL || r.scope !== "finance:read")).map((r) => `${r.method} ${r.path}`)
      expect([...seen].sort()).toEqual(json.sort())
    }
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
    expect(await ask("anteraja")).toMatchObject({ status: 409, code: "SERVICE_UNAVAILABLE", message: "Isi Nilai Barang minimal Rp 1.000 untuk kurir ini." })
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
