// TASK-503 `/api/v1` (spec 08 §1–3, DEC-214): owner-managed keys shown once and stored hashed; Bearer only (cookies
// ignored); scope denial; Kasir-style projection without `finance:read`; idempotent issue with a per-key daily
// Rupiah cap; counter payment never reachable; OpenAPI 3.1 generated from the same route table; audit actor type.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { gate } from "../../src/api-v1"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { mockSeller, resetMock } from "../../src/mengantar/mock"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { checkoutGerai, post, readyInv, DEST, ORIGIN } from "../dispatch/helpers"

const detail = async (cookie: string, slug: string) => ((await (await appGet(`/shipments/${slug}`, cookie)).json()) as { data: { shipment: Record<string, unknown> } }).data
import { APP, OWNER_PASSWORD, appGet } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

/** What a key has reserved today against its cap (the ledger lives in the tenant object, tenant 0022). */
const spent = (vault: DurableObjectStub<GeraiVaultDO>, keyId: string): Promise<{ n: number; c: number }> =>
  runInDurableObject(vault, (_i: GeraiVaultDO, st) => {
    const r = st.storage.sql.exec<{ n: number; c: number }>("SELECT COALESCE(SUM(amount_idr), 0) AS n, COUNT(*) AS c FROM api_key_spend WHERE key_id = ?", keyId).one()
    return { n: Number(r.n), c: Number(r.c) }
  })

async function key(cookie: string, scopes: string[], extra: Record<string, unknown> = {}) {
  const r = await post("/api-keys", cookie, { password: OWNER_PASSWORD, name: "Toko Online", scopes, ...extra })
  expect(r.status).toBe(201)
  return ((await r.json()) as { data: { id: string; token: string } }).data
}
const v1 = (path: string, token: string | null, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  exports.default.fetch(`${APP}/api/v1${path}`, {
    method: init.method ?? "GET",
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.body ? { "content-type": "application/json" } : {}), "cf-connecting-ip": "192.0.2.77", ...init.headers },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })

describe("/api/v1", () => {
  it("keys: shown once, stored as hash, Kasir 403, owner revoke; Bearer only — a session cookie is ignored", async () => {
    const t = await checkoutGerai("apikunci")
    const k = await key(t.cookie, ["rates:read"])
    expect(k.token).toMatch(/^gx_live_[A-Za-z0-9_-]{43}$/)
    const row = await env.DB.prepare("SELECT token_hash, token_prefix FROM tenant_api_keys WHERE id = ?").bind(k.id).first<{ token_hash: string; token_prefix: string }>()
    expect(row!.token_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(row!.token_hash).not.toContain(k.token.slice(8))
    const list = await (await appGet("/api-keys", t.cookie)).text()
    expect(list).not.toContain(k.token)
    expect((await v1("/areas?q=tebet", null, { headers: { cookie: t.cookie } })).status).toBe(401)
    expect((await v1("/areas?q=tebet", k.token)).status).toBe(200)
    expect((await post(`/api-keys/${k.id}/revoke`, t.cookie, {})).status).toBe(200)
    expect((await v1("/areas?q=tebet", k.token)).status).toBe(401)
    expect((await post("/api-keys", t.cookie, { name: "x", scopes: ["admin"] })).status).toBe(422)
  })

  it("a new key needs the owner's current password: an open screen alone makes none, and guesses run out", async () => {
    const t = await checkoutGerai("apisandi")
    const make = async (password?: string) => {
      const r = await post("/api-keys", t.cookie, { name: "Toko Online", scopes: ["rates:read"], ...(password === undefined ? {} : { password }) })
      return [r.status, r.ok ? null : ((await r.json()) as { error: { field_errors: Record<string, string> } }).error.field_errors]
    }
    const count = () => env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_api_keys WHERE tenant_id = ?").bind(t.tenantId).first<{ n: number }>()
    const wrong = [400, { password: "Kata sandi saat ini salah." }]
    expect([await make(), await make("salah-sekali-1")]).toEqual([wrong, wrong])
    expect(await count()).toEqual({ n: 0 })
    expect(await make(OWNER_PASSWORD)).toEqual([201, null])
    // The budget is spent before the comparison, so the right password after five tries waits too.
    await make("salah-sekali-2")
    await make("salah-sekali-3")
    expect((await make(OWNER_PASSWORD))[0]).toBe(429)
    expect(await count()).toEqual({ n: 1 })
  })

  it("the rate limit counts an IPv6 caller by its /64, so a new address in the same network is not a new budget", async () => {
    const t = await checkoutGerai("apijaringan")
    const k = await key(t.cookie, ["rates:read"])
    const keys: string[] = []
    const RATE_LIMITER = { limit: async (o: { key: string }) => (keys.push(o.key), { success: true }) } as RateLimit
    for (const ip of ["2001:db8:1:2::1", "2001:db8:1:2:9:9:9:9", "2001:db8:1:3::1"])
      await gate({ ...env, RATE_LIMITER }, new Request(`${APP}/api/v1/areas`, { headers: { authorization: `Bearer ${k.token}`, "cf-connecting-ip": ip } }))
    expect(keys).toHaveLength(3)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })

  it("scope denial on every route family; payment routes do not exist", async () => {
    const t = await checkoutGerai("apiscope")
    const k = await key(t.cookie, ["rates:read"])
    const denied: Array<[string, string, unknown?]> = [
      ["GET", "/shipments"],
      ["POST", "/shipments", { destination_area_id: DEST, service_code: "JT" }],
      ["POST", "/shipments/abcdefg/issue"],
      ["GET", "/contacts/senders"],
      ["POST", "/contacts/recipients", { name: "A", phone: "081234567890" }],
      ["GET", "/finance/summary"],
      ["POST", "/finance/sync"],
      ["POST", "/labels/bulk", { slugs: ["abcdefg"] }],
    ]
    for (const [m, p, b] of denied) {
      const r = await v1(p, k.token, { method: m, body: b })
      expect(r.status, `${m} ${p}`).toBe(403)
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("SCOPE_REQUIRED")
    }
    const all = await key(t.cookie, ["rates:read", "finance:read", "finance:sync", "contacts:read", "contacts:write", "shipments:draft", "shipments:issue", "tracking:read"], { dailyIssueCapIdr: 1_000_000 })
    for (const p of ["/shipments/abcdefg/payment", "/shipments/abcdefg/cod-payout", "/shipments/abcdefg/cancel"]) expect((await v1(p, all.token, { method: "POST", body: {} })).status, p).toBe(404)
  })

  it("quote: customer prices without finance:read, net cost with it; draft → issue with Idempotency-Key and the daily cap; audit says api_key", async () => {
    const t = await checkoutGerai("apiterbit")
    const reseller = await key(t.cookie, ["rates:read", "shipments:draft", "shipments:issue", "tracking:read", "contacts:write"], { dailyIssueCapIdr: 40_000 })
    const owner = await key(t.cookie, ["rates:read", "finance:read"])
    const q1 = await (await v1("/quotes", reseller.token, { method: "POST", body: { destination_area_id: DEST, weight_gram: 1000 } })).json()
    expect(ownerOnlyKeysIn(q1)).toEqual([])
    const q2 = (await (await v1("/quotes", owner.token, { method: "POST", body: { destination_area_id: DEST } })).json()) as { data: { cards: Array<{ providerNetShippingIdr?: number }> } }
    expect(q2.data.cards.some((c) => typeof c.providerNetShippingIdr === "number")).toBe(true)
    // FACTS-11: API v1 quote reuses runQuote + cashierCard/ownerCard, so it carries the advisory limit and warning.
    const v1At = (await (await v1("/quotes", reseller.token, { method: "POST", body: { destination_area_id: DEST, weight_gram: 50_000 } })).json()) as {
      data: { cards: Array<{ serviceCode: string; available: boolean; advisoryMaxWeightGram?: number | null; weightAdvisory?: string | null }> }
    }
    expect(ownerOnlyKeysIn(v1At)).toEqual([])
    expect(v1At.data.cards.find((c) => c.serviceCode === "JNE")).toMatchObject({ available: true, advisoryMaxWeightGram: 50_000, weightAdvisory: null })
    const v1Over = (await (await v1("/quotes", reseller.token, { method: "POST", body: { destination_area_id: DEST, weight_gram: 50_001 } })).json()) as {
      data: { cards: Array<{ serviceCode: string; available: boolean; advisoryMaxWeightGram?: number | null; weightAdvisory?: string | null }> }
    }
    expect(ownerOnlyKeysIn(v1Over)).toEqual([])
    expect(v1Over.data.cards.find((c) => c.serviceCode === "JNE")).toMatchObject({
      available: true,
      advisoryMaxWeightGram: 50_000,
      weightAdvisory: "Panduan Mengantar: maksimal 50 kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan.",
    })
    expect(v1Over.data.cards.find((c) => c.serviceCode === "SapCargo")).toMatchObject({ available: true, advisoryMaxWeightGram: null, weightAdvisory: null })
    expect((await v1("/quotes", reseller.token, { method: "POST", body: { destination_area_id: "x" } })).status).toBe(422)
    const issued: string[] = []
    for (let i = 0; i < 3; i++) {
      const d = await v1("/shipments", reseller.token, { method: "POST", body: { destination_area_id: DEST, weight_gram: 1000, service_code: "JT", sender_id: t.sender, recipient_id: t.recipient, content: "Pakaian" } })
      expect(d.status).toBe(201)
      const slug = ((await d.json()) as { data: { slug: string } }).data.slug
      await post(`/shipments/${slug}/parties`, t.cookie, { prohibitedAck: true })
      expect((await v1(`/shipments/${slug}/issue`, reseller.token, { method: "POST" })).status).toBe(400)
      const r = await v1(`/shipments/${slug}/issue`, reseller.token, { method: "POST", headers: { "idempotency-key": `api-${slug}` } })
      if (r.status === 200) issued.push(slug)
      else {
        expect(r.status).toBe(429)
        expect(((await r.json()) as { error: { code: string } }).error.code).toBe("DAILY_CAP_REACHED")
      }
    }
    // Each issue reserves due + cost (12.500 + 10.000); a 40.000 cap allows one, not three.
    expect(issued.length).toBe(1)
    // Re-issuing an already issued INV never consumes the cap again.
    expect((await v1(`/shipments/${issued[0]}/issue`, reseller.token, { method: "POST", headers: { "idempotency-key": `api-again` } })).status).toBe(200)
    const actorTypes = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ actor_type: string }>("SELECT DISTINCT actor_type FROM audit_logs WHERE action = 'shipment.dispatch'").toArray().map((x) => x.actor_type))
    expect(actorTypes).toEqual(["api_key"])
    // TASK-713a: shipments created through `/api/v1` (and `/mcp`) record `entry_channel = 'api_mcp'`.
    const channels = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ entry_channel: string }>("SELECT DISTINCT entry_channel FROM shipments WHERE slug = ?", issued[0]!).toArray().map((x) => x.entry_channel))
    expect(channels).toEqual(["api_mcp"])
    const detail = await (await v1(`/shipments/${issued[0]}`, reseller.token)).json()
    expect(ownerOnlyKeysIn(detail)).toEqual([])
  })

  it("draft: counter_url opens before the resi exists, and the audit names the key", async () => {
    const t = await checkoutGerai("apidraf")
    await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at, activated_at) VALUES ('apidraf.geraimitra.localhost', ?1, 'platform_subdomain', 'active', 1, 1) ON CONFLICT DO NOTHING").bind(t.tenantId).run()
    const k = await key(t.cookie, ["shipments:draft", "tracking:read"])
    const d = ((await (await v1("/shipments", k.token, { method: "POST", body: { destination_area_id: DEST, weight_gram: 1000, service_code: "JT" } })).json()) as { data: { slug: string; counter_url: string } }).data
    const u = new URL(d.counter_url)
    const open = () => exports.default.fetch(`http://${u.host}:8787${u.pathname}${u.search}`, { headers: { "cf-connecting-ip": "192.0.2.78" } })
    const page = await open()
    expect(page.status).toBe(200)
    expect(await page.text()).toContain("Menunggu diserahkan ke gerai")
    // An API draft has no mini-site QR card (48 h, outlet name): that address leads to the tracking page.
    const card = await exports.default.fetch(`http://${u.host}:8787/kirim/${d.slug}`, { headers: { "cf-connecting-ip": "192.0.2.78" }, redirect: "manual" })
    expect([card.status, card.headers.get("location")]).toEqual([302, `/lacak?q=${d.slug.toUpperCase()}`])
    const audit = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ actor_type: string; actor_id: string; metadata_json: string }>("SELECT actor_type, actor_id, metadata_json FROM audit_logs WHERE action = 'shipment.draft_create'").toArray())
    expect(audit).toEqual([{ actor_type: "api_key", actor_id: `apikey:${k.id}`, metadata_json: JSON.stringify({ slug: d.slug }) }])
    // Every state before the resi answers neutrally: no courier, resi, outlet chat or names.
    for (const [state, label] of [["issuing_in_flight", "Sedang diproses gerai"], ["reconciliation_needed", "Sedang diproses gerai"], ["failed", "Sedang diproses gerai"]] as const) {
      await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE shipments SET dispatch_state = ? WHERE slug = ?", state, d.slug))
      expect((await t.vault.minisiteTrack(t.tenantId, d.slug)) as unknown, state).toMatchObject({ ok: true, value: { statusLabel: label, awb: null, courier: null, sender: null, recipient: null, outletContact: null } })
    }
    // ADR-0005: a store sender's page hides the outlet before the label is printed too.
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE shipments SET mask_preset = 'dropship_toko' WHERE slug = ?", d.slug))
    expect((await t.vault.minisiteTrack(t.tenantId, d.slug)) as unknown).toMatchObject({ value: { maskedOutlet: true } })
  })

  it("cap: a balance-held issue keeps its reservation (recovery cannot exceed the cap), pay-unpaid never counts it twice; a rejection releases; finance/sync hides the balance (Sol delta C-2)", async () => {
    const t = await checkoutGerai("apicapsaldo")
    const k = await key(t.cookie, ["rates:read", "shipments:draft", "shipments:issue", "tracking:read", "finance:sync"], { dailyIssueCapIdr: 30_000 })
    const draft = async () => {
      const d = await v1("/shipments", k.token, { method: "POST", body: { destination_area_id: DEST, weight_gram: 1000, service_code: "JT", sender_id: t.sender, recipient_id: t.recipient, content: "Pakaian" } })
      const slug = ((await d.json()) as { data: { slug: string } }).data.slug
      await post(`/shipments/${slug}/parties`, t.cookie, { prohibitedAck: true })
      return slug
    }
    const used = async () => (await spent(t.vault, k.id)).n
    const slug = await draft()
    mockSeller.balanceIdr = 0
    const held = await v1(`/shipments/${slug}/issue`, k.token, { method: "POST", headers: { "idempotency-key": `held-${slug}` } })
    expect(((await held.json()) as { data: { state: string } }).data.state).toBe("provider_unpaid_hold")
    const reserved = await used()
    expect(reserved).toBe(22_500) // 12.500 counter due + 10.000 gerai cost, held until the order resolves
    // A second held issue would exceed the 30.000 cap: refused before Mengantar is called.
    const second = await draft()
    const calls = mockSeller.createCalls
    // Nor does issuing wait for a balance reading first, with the balance unknown.
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE mengantar_connections SET synced_balance_idr = NULL")
      st.storage.kv.delete("balance_read_at")
      st.storage.kv.delete("balance_read_failed")
    })
    const reads = mockSeller.invoiceCalls
    expect((await v1(`/shipments/${second}/issue`, k.token, { method: "POST", headers: { "idempotency-key": `held2-${second}` } })).status).toBe(429)
    expect(mockSeller.createCalls).toBe(calls)
    expect(mockSeller.invoiceCalls).toBe(reads)
    mockSeller.balanceIdr = 100_000
    const paid = await v1(`/shipments/${slug}/pay-unpaid`, k.token, { method: "POST", headers: { "idempotency-key": `pay-${slug}` } })
    expect(((await paid.json()) as { data: { state: string } }).data.state).toBe("issued")
    expect(await used()).toBe(reserved) // the same INV is never counted twice
    const sync = (await (await v1("/finance/sync", k.token, { method: "POST" })).json()) as { data: Record<string, unknown> }
    expect(sync.data.balance).toBeUndefined()
  })

  it("cap: a provider rejection releases the reservation (Sol delta C-2)", async () => {
    const { mockFaults } = await import("../../src/mengantar/mock")
    const t = await checkoutGerai("apitolak")
    const k = await key(t.cookie, ["shipments:draft", "shipments:issue"], { dailyIssueCapIdr: 30_000 })
    const d = await v1("/shipments", k.token, { method: "POST", body: { destination_area_id: DEST, weight_gram: 1000, service_code: "JT", sender_id: t.sender, recipient_id: t.recipient, content: "Pakaian" } })
    const slug = ((await d.json()) as { data: { slug: string } }).data.slug
    await post(`/shipments/${slug}/parties`, t.cookie, { prohibitedAck: true })
    mockFaults.order = "validation_error"
    expect((await v1(`/shipments/${slug}/issue`, k.token, { method: "POST", headers: { "idempotency-key": `tolak-${slug}` } })).status).toBe(422)
    expect(await spent(t.vault, k.id)).toEqual({ n: 0, c: 0 })
  })

  it("reading a Paket Massal that stopped (a suspension, a lost message) queues its next step again, as the screen does", { timeout: 20_000 }, async () => {
    const { checkBatch } = await import("../../src/bulk/service")
    const t = await checkoutGerai("apilanjut")
    const csv = ["Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram)", "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000"].join("\n")
    const k = await key(t.cookie, ["shipments:issue"], { dailyIssueCapIdr: 1_000_000 })
    const id = ((await (await v1("/bulk-imports", k.token, { method: "POST", body: { sender_id: t.sender, service_code: "JT", csv } })).json()) as { data: { id: string } }).data.id
    for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: 1 } })
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE bulk_import_batches SET updated_at = ? WHERE id = ?", Date.now() - 301_000, id))
    const state = async () => ((await (await v1(`/bulk-imports/${id}`, k.token)).json()) as { data: { batch: { state: string } } }).data.batch.state
    expect(await state()).toBe("dispatching")
    await vi.waitFor(async () => expect(await state()).toBe("done"), { timeout: 10_000, interval: 100 })
  })

  it("bulk commit reserves each row's frozen counter total + gerai cost, all or nothing (Sol delta C-4)", async () => {
    const { checkBatch } = await import("../../src/bulk/service")
    const t = await checkoutGerai("apimassal")
    const csv = ["Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram)", "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000", "Rina Dua,0857-1234-8822,Jl. Tebet Barat No. 15,Tebet Barat,12810,Buku,1000"].join("\r\n")
    const make = async (cap: number) => {
      const k = await key(t.cookie, ["shipments:issue"], { dailyIssueCapIdr: cap })
      const b = await v1("/bulk-imports", k.token, { method: "POST", body: { sender_id: t.sender, service_code: "JT", csv } })
      expect(b.status).toBe(201)
      const id = ((await b.json()) as { data: { id: string } }).data.id
      for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
      return { k, id }
    }
    // Two rows × (12.500 due + 10.000 cost) = 45.000: exactly the cap → accepted (publish-price math would refuse).
    const ok = await make(45_000)
    // Zero balance first: the queued dispatch (consumer may run right after commit) puts the rows on a balance hold.
    mockSeller.balanceIdr = 0
    const r = await v1(`/bulk-imports/${ok.id}/commit`, ok.k.token, { method: "POST", body: { prohibited_ack: true }, headers: { "idempotency-key": `c-${ok.id}` } })
    expect(r.status).toBe(200)
    expect((await spent(t.vault, ok.k.id)).n).toBe(45_000)
    // Sol R2 #7: the rows go to a balance hold; paying them with the same key (cap exactly used) is not counted again.
    await t.vault.bulkDispatch(t.tenantId, ok.id, { maskingEnabled: false, dailyQuota: null })
    const rows = ((await (await v1(`/bulk-imports/${ok.id}`, ok.k.token)).json()) as { data: { rows: Array<{ shipment_slug: string }> } }).data.rows
    mockSeller.balanceIdr = 100_000
    const pay = await v1(`/shipments/${rows[0]!.shipment_slug}/pay-unpaid`, ok.k.token, { method: "POST", headers: { "idempotency-key": `p-${ok.id}` } })
    expect(pay.status, await pay.clone().text()).toBe(200)
    expect((await spent(t.vault, ok.k.id)).n).toBe(45_000)
    // One Rupiah short → refused, and nothing stays reserved.
    const short = await make(44_999)
    expect((await v1(`/bulk-imports/${short.id}/commit`, short.k.token, { method: "POST", body: { prohibited_ack: true }, headers: { "idempotency-key": `c-${short.id}` } })).status).toBe(429)
    expect(await spent(t.vault, short.k.id)).toEqual({ n: 0, c: 0 })
  })

  it("a counter Paket Massal with a masked label preset commits through a key under the gerai's own masking settings", async () => {
    const { checkBatch } = await import("../../src/bulk/service")
    const t = await checkoutGerai("apimassalpreset")
    await env.DB.prepare("UPDATE tenants SET masking_enabled = 1, masking_daily_quota = 5 WHERE id = ?").bind(t.tenantId).run()
    expect((await post("/settings/masking", t.cookie, { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "dropship_toko" })).status).toBe(200)
    expect((await post(`/contacts/senders/${t.sender}`, t.cookie, { senderKind: "reseller_dropship", brandName: "TOKO HIJAB NISA", brandPhone: "081299990000" })).status).toBe(200)
    const csv = ["Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram)", "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000"].join("\r\n")
    const made = await post("/bulk", t.cookie, { senderId: t.sender, csv, serviceCode: "JT", codFeeMode: "none", maskPreset: "dropship_toko" })
    expect(made.status, await made.clone().text()).toBe(201)
    const id = ((await made.json()) as { data: { id: string } }).data.id
    for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
    const k = await key(t.cookie, ["shipments:issue"], { dailyIssueCapIdr: 1_000_000 })
    // Zero balance: the dispatch queued by the commit holds the row instead of racing the assertions.
    mockSeller.balanceIdr = 0
    const r = await v1(`/bulk-imports/${id}/commit`, k.token, { method: "POST", body: { prohibited_ack: true }, headers: { "idempotency-key": `c-${id}` } })
    // Without the gerai's platform settings the object falls back to "masking off" and refuses the preset the counter chose.
    expect(r.status, await r.clone().text()).toBe(200)
    expect(((await r.json()) as { data: { created: number } }).data).toEqual({ created: 1 })
  })

  it("cap ledger round 2: a concurrent /issue never releases the active one's reservation; not-found read-back releases so a re-quote is charged anew; a held bulk row pays without a second count (Sol R2 #2/#5/#7)", async () => {
    const { mockFaults } = await import("../../src/mengantar/mock")
    const t = await checkoutGerai("apicapr2")
    const k = await key(t.cookie, ["shipments:draft", "shipments:issue"], { dailyIssueCapIdr: 200_000 })
    const draft = async (weight = 1000) => {
      const d = await v1("/shipments", k.token, { method: "POST", body: { destination_area_id: DEST, weight_gram: weight, service_code: "JT", sender_id: t.sender, recipient_id: t.recipient, content: "Pakaian" } })
      const slug = ((await d.json()) as { data: { slug: string } }).data.slug
      await post(`/shipments/${slug}/parties`, t.cookie, { prohibitedAck: true })
      return slug
    }
    // #2: A is awaiting pickup registration; B hits DISPATCH_IN_PROGRESS; A's reservation survives and A issues.
    const a = await draft()
    let open!: () => void
    mockFaults.addressGate = new Promise<void>((r) => (open = r))
    const first = v1(`/shipments/${a}/issue`, k.token, { method: "POST", headers: { "idempotency-key": `a1-${a}` } })
    await new Promise((r) => setTimeout(r, 50))
    expect((await v1(`/shipments/${a}/issue`, k.token, { method: "POST", headers: { "idempotency-key": `a2-${a}` } })).status).toBe(409)
    open()
    expect((await first).status).toBe(200)
    expect(await spent(t.vault, k.id)).toEqual({ n: 22_500, c: 1 })
    // #5: ambiguous → read back "not found" and the same request refused under its key, believed once the first send
    // has settled (DEC-337) → draft: the reservation is released; a heavier re-quote is charged in full.
    const b = await draft()
    mockFaults.order = "timeout_then_refused"
    expect((await v1(`/shipments/${b}/issue`, k.token, { method: "POST", headers: { "idempotency-key": `b0-${b}` } })).status).toBe(503)
    expect((await detail(t.cookie, b)).shipment).toMatchObject({ dispatch_state: "reconciliation_needed" })
    expect((await spent(t.vault, k.id)).c).toBe(2)
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE dispatch_journal SET created_at = created_at - 660000, updated_at = updated_at - 660000 WHERE slug = ?", b))
    mockFaults.order = "validation_error"
    const notIssued = await v1(`/shipments/${b}/issue`, k.token, { method: "POST", headers: { "idempotency-key": `b1-${b}` } })
    // The documented answer of a call that issued nothing: the state it left, and why, in the gerai's own words.
    expect(notIssued.status).toBe(200)
    expect(((await notIssued.json()) as { data: unknown }).data).toMatchObject({ state: "draft", awb: null, cause: "not_issued", cause_message: expect.stringContaining("Resi dapat diterbitkan lagi") })
    expect((await detail(t.cookie, b)).shipment).toMatchObject({ dispatch_state: "draft" })
    expect((await spent(t.vault, k.id)).c).toBe(1)
    const { frozenFrom, parseQuoteInput, runQuote } = await import("../../src/pricing/quote/service")
    const q = await runQuote(env, t.tenantId, parseQuoteInput({ destinationAreaId: DEST, weightGram: 3000, mode: "none" }, "5fc62f5df8f44b34aa4c0d8c"), Date.now())
    expect((await t.vault.freezeQuote(t.tenantId, frozenFrom(b, q, q.cards.find((x) => x.serviceCode === "JT" && x.available)!))).ok).toBe(true)
    expect((await v1(`/shipments/${b}/issue`, k.token, { method: "POST", headers: { "idempotency-key": `b2-${b}` } })).status).toBe(200)
    const heavy = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ a: number }>("SELECT amount_idr AS a FROM api_key_spend WHERE slug = ?", b).one().a)
    expect(heavy).toBeGreaterThan(22_500)
  })

  it("a draft whose amount an API key reserved cannot be re-quoted (Sol R3 #2)", async () => {
    const t = await checkoutGerai("apikunciquote")
    const d = await v1("/shipments", (await key(t.cookie, ["shipments:draft"])).token, { method: "POST", body: { destination_area_id: DEST, weight_gram: 1000, service_code: "JT", sender_id: t.sender, recipient_id: t.recipient, content: "Pakaian" } })
    const slug = ((await d.json()) as { data: { slug: string } }).data.slug
    const { frozenFrom, parseQuoteInput, runQuote } = await import("../../src/pricing/quote/service")
    const q = await runQuote(env, t.tenantId, parseQuoteInput({ destinationAreaId: DEST, weightGram: 5000, mode: "none" }, "5fc62f5df8f44b34aa4c0d8c"), Date.now())
    const card = q.cards.find((x) => x.serviceCode === "JT" && x.available)!
    // As materialized by a bulk commit: the draft holds a reservation of its frozen amount.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("INSERT INTO api_key_spend (slug, key_id, wib_day, amount_idr, created_at) VALUES (?, 'k', '2026-11-16', 22500, 1)", slug))
    expect(await t.vault.freezeQuote(t.tenantId, frozenFrom(slug, q, card))).toMatchObject({ ok: false, refused: "SHIPMENT_LOCKED" })
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("DELETE FROM api_key_spend WHERE slug = ?", slug))
    expect((await t.vault.freezeQuote(t.tenantId, frozenFrom(slug, q, card))).ok).toBe(true)
  })

  it("a bulk row refused before reaching Mengantar (expired quote) gives its reservation back (Sol R3 #3)", async () => {
    const { checkBatch } = await import("../../src/bulk/service")
    const t = await checkoutGerai("apimassalgagal")
    const csv = ["Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram)", "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000"].join("\r\n")
    const k = await key(t.cookie, ["shipments:issue"], { dailyIssueCapIdr: 100_000 })
    const id = ((await (await v1("/bulk-imports", k.token, { method: "POST", body: { sender_id: t.sender, service_code: "JT", csv } })).json()) as { data: { id: string } }).data.id
    for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
    // Materialize through the object directly with the key's spend context (no queued dispatch can race the expiry).
    expect(await t.vault.bulkMaterialize(t.tenantId, id, `apikey:${k.id}`, true, { keyId: k.id, capIdr: 100_000 })).toMatchObject({ ok: true })
    expect((await spent(t.vault, k.id)).c).toBe(1)
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("UPDATE quote_snapshots SET expires_at = 1"))
    await t.vault.bulkDispatch(t.tenantId, id, { maskingEnabled: false, dailyQuota: null })
    expect(await spent(t.vault, k.id)).toEqual({ n: 0, c: 0 })
  })

  it("OpenAPI 3.1 document is generated from the route table (every route, scopes, Idempotency-Key)", async () => {
    const doc = (await (await v1("/openapi.json", null)).json()) as { openapi: string; paths: Record<string, Record<string, { security: Array<{ bearer: string[] }>; parameters: Array<{ name: string; in: string }> }>> }
    expect(doc.openapi).toBe("3.1.0")
    const { ROUTES } = await import("../../src/api-v1")
    expect(Object.values(doc.paths).reduce((n, p) => n + Object.keys(p).length, 0)).toBe(ROUTES.length)
    expect(doc.paths["/shipments/{slug}/issue"]!.post!.security).toEqual([{ bearer: ["shipments:issue"] }])
    expect(doc.paths["/shipments/{slug}/issue"]!.post!.parameters.map((p) => `${p.in}:${p.name}`)).toEqual(["path:slug", "header:Idempotency-Key"])
    expect(JSON.stringify(doc)).not.toMatch(/mark_paid|cod-payout|void_payment/)
    expect((await v1("/docs", null)).headers.get("content-type")).toContain("text/html")
  })

  it("OpenAPI responses: real 201s, binary labels, and quote/shipment schemas that match the real answers with and without finance:read", async () => {
    const { ROUTES } = await import("../../src/api-v1")
    type Media = { schema: { format?: string; properties?: { data: { properties?: Record<string, unknown> } } } }
    const doc = (await (await v1("/openapi.json", null)).json()) as { paths: Record<string, Record<string, { responses: Record<string, { content: Record<string, Media> }> }>> }
    const res = (m: string, p: string) => doc.paths[p]![m]!.responses
    const created = Object.entries(doc.paths).flatMap(([p, ops]) => Object.entries(ops).filter(([, o]) => o.responses["201"]).map(([m]) => `${m} ${p}`))
    expect(created.sort()).toEqual(["post /bulk-imports", "post /contacts/recipients", "post /contacts/senders", "post /shipments"])
    expect(res("post", "/shipments")["200"]).toBeUndefined()
    for (const p of ["/shipments/{slug}/labels", "/labels/bulk"]) expect(res("post", p)["200"]!.content).toEqual({ "application/pdf": { schema: { type: "string", format: "binary" } }, "application/octet-stream": { schema: { type: "string", format: "binary" } } })
    expect(Object.keys(res("post", "/quotes")["200"]!.content["application/json"]!.schema.properties!.data.properties!)).toEqual(["cards", "medals", "quoted_at", "expires_at"])
    const issueShape = res("post", "/shipments/{slug}/issue")["200"]!.content["application/json"]!.schema.properties!.data.properties!
    expect(Object.keys(issueShape)).toEqual(["state", "awb", "cause", "cause_message"])

    const t = await checkoutGerai("apiskema")
    const scopes = ["rates:read", "shipments:draft", "shipments:issue", "tracking:read", "contacts:write"]
    for (const [i, extra] of [[], ["finance:read"]].entries()) {
      const k = await key(t.cookie, [...scopes, ...extra], { dailyIssueCapIdr: 1_000_000 })
      // The documented schema accepts the real answer, on the documented status code.
      const call = async (method: "GET" | "POST", route: string, path: string, body?: unknown) => {
        const r = ROUTES.find((x) => x.method === method && x.path === route)!
        const a = await v1(path, k.token, { method, body, headers: { "idempotency-key": `skema-${i}-${path.length}` } })
        expect(a.status, `${method} ${route}`).toBe(r.status ?? 200)
        const { data } = (await a.json()) as { data: Record<string, unknown> }
        const parsed = r.response!.safeParse(data)
        expect(parsed.error?.issues ?? [], `${method} ${route}`).toEqual([])
        return data
      }
      const documented = (s: unknown) => Object.keys((s as { shape: Record<string, unknown> }).shape)
      const q = (await call("POST", "/quotes", "/quotes", { destination_area_id: DEST, length_cm: 30, width_cm: 20, height_cm: 15 })) as { cards: Array<Record<string, unknown>> }
      const quoteShape = ROUTES.find((x) => x.path === "/quotes")!.response as unknown as { shape: { cards: { element: unknown } } }
      expect(documented(quoteShape.shape.cards.element)).toEqual(expect.arrayContaining(Object.keys(q.cards[0]!)))
      expect(q.cards.find((c) => c.serviceCode === "JNE")).toMatchObject({ volumetricDivisor: 4000, billableWeightGram: 2250 })
      expect(q.cards.find((c) => c.serviceCode === "JT")).toMatchObject({ volumetricDivisor: 6000, billableWeightGram: 1500 })
      const d = (await call("POST", "/shipments", "/shipments", { destination_area_id: DEST, service_code: "JT", sender_id: t.sender, recipient_id: t.recipient, content: "Pakaian" })) as { slug: string }
      await call("GET", "/shipments/{slug}", `/shipments/${d.slug}`)
      await post(`/shipments/${d.slug}/parties`, t.cookie, { prohibitedAck: true })
      expect(await call("POST", "/shipments/{slug}/issue", `/shipments/${d.slug}/issue`)).toMatchObject({ state: "issued" })
      await call("GET", "/shipments/{slug}", `/shipments/${d.slug}`)
      const l = (await call("GET", "/shipments", "/shipments")) as { items: Array<Record<string, unknown>> }
      const listShape = ROUTES.find((x) => x.method === "GET" && x.path === "/shipments")!.response as unknown as { shape: { items: { element: unknown } } }
      expect(documented(listShape.shape.items.element)).toEqual(expect.arrayContaining(Object.keys(l.items[0]!)))
      await call("POST", "/bulk-imports", "/bulk-imports", { sender_id: t.sender, service_code: "JT", rows: [{ name: "Rina Contoh" }] })
      const held = await readyInv(t)
      mockSeller.balanceIdr = 0
      expect(await call("POST", "/shipments/{slug}/issue", `/shipments/${held}/issue`)).toMatchObject({ state: "provider_unpaid_hold", cause: "balance", cause_message: expect.any(String) })
      expect(await call("GET", "/shipments/{slug}", `/shipments/${held}`)).toMatchObject({ cause: "balance" })
      mockSeller.balanceIdr = 1_000_000
      expect(await call("POST", "/shipments/{slug}/pay-unpaid", `/shipments/${held}/pay-unpaid`)).toMatchObject({ state: "issued", cause: null })
      const label = await v1(`/shipments/${d.slug}/labels`, k.token, { method: "POST", body: { format: "roll_58mm" } })
      expect([label.status, label.headers.get("content-type")]).toEqual([200, "application/octet-stream"])
    }
  })

  it("a tracking-only key reads status and money as before, never a phone, address, contact id or staff id; contacts:read gets the recipient (IAM-01)", async () => {
    const t = await checkoutGerai("apipribadi")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/parties`, t.cookie, { deliveryInstruction: "Titip pos satpam" })
    await post(`/shipments/${slug}/payment`, t.cookie, { op: "mark_paid", method: "tunai", cashReceivedIdr: 100_000 }, `bayar-${slug}`)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const read = async (scopes: string[]) => ((await (await v1(`/shipments/${slug}`, (await key(t.cookie, scopes)).token)).json()) as { data: { shipment: Record<string, unknown> } }).data
    const PARTY = ["true_recipient_json", "true_sender_json", "mask_snapshot_json", "pickup_snapshot_json", "sender_contact_id", "recipient_contact_id", "delivery_instruction"]
    const STAFF = ["created_by_user_id", "counter_paid_by", "counter_payment_note", "cashier_shift_id", "conflict_note", "tenant_id"]
    const only = await read(["tracking:read"])
    for (const f of [...PARTY, ...STAFF]) expect(only.shipment, f).not.toHaveProperty(f)
    for (const pii of ["085712348821", "081234567890", "Tebet Barat No. 14", "satpam", t.sender, t.recipient, t.userId]) expect(JSON.stringify(only), pii).not.toContain(pii)
    expect(only.shipment).toMatchObject({ slug, dispatch_state: "issued", awb_number: expect.any(String), counter_due_idr: expect.any(Number), publish_shipping_idr: expect.any(Number) })
    expect(ownerOnlyKeysIn(only)).toEqual([])
    const withContacts = await read(["tracking:read", "contacts:read"])
    expect(JSON.parse(String(withContacts.shipment.true_recipient_json))).toMatchObject({ phone: "085712348821", street: "Jl. Tebet Barat No. 14" })
    expect(withContacts.shipment).toMatchObject({ sender_contact_id: t.sender, recipient_contact_id: t.recipient })
    for (const f of STAFF) expect(withContacts.shipment, f).not.toHaveProperty(f)
    expect(ownerOnlyKeysIn(withContacts)).toEqual([])
    expect((await read(["tracking:read", "finance:read"])).shipment).toHaveProperty("gerai_shipping_cost_idr")
  })

  it("the list search never confirms a phone without contacts:read, nor the hidden sender of a masked INV to any key", async () => {
    const t = await checkoutGerai("apicari")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/payment`, t.cookie, { op: "mark_paid", method: "tunai", cashReceivedIdr: 100_000 }, `bayar-${slug}`)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const [only, contacts] = [(await key(t.cookie, ["tracking:read"])).token, (await key(t.cookie, ["tracking:read", "contacts:read"])).token]
    const hits = async (token: string, q: string) => ((await (await v1(`/shipments?q=${encodeURIComponent(q)}`, token)).json()) as { data: { items: unknown[] } }).data.items.length
    const [SENDER, RECIPIENT] = ["081234567890", "085712348821"]
    expect([await hits(only, "Siti"), await hits(only, SENDER), await hits(only, RECIPIENT)]).toEqual([1, 0, 0])
    expect([await hits(contacts, "Siti"), await hits(contacts, SENDER), await hits(contacts, RECIPIENT)]).toEqual([1, 1, 1])
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE shipments SET mask_preset = 'full_nama_gerai', mask_snapshot_json = ?", JSON.stringify({ sender: { name: "Gerai Berkah", phone: null } })))
    for (const k of [only, contacts]) expect([await hits(k, "Siti"), await hits(k, SENDER), await hits(k, "Berkah")]).toEqual([0, 0, 1])
    expect(await hits(contacts, RECIPIENT)).toBe(1)
  })

  it("a contact never gets an area without its district name; a move prints the new district and drops the old postal code (API-16)", async () => {
    const t = await checkoutGerai("apiwilayah")
    const k = await key(t.cookie, ["contacts:write", "contacts:read"])
    const LABEL = "Isi nama kecamatan (area_label) dari hasil pencarian wilayah."
    const send = async (path: string, body: unknown) => {
      const r = await v1(path, k.token, { method: "POST", body })
      return { status: r.status, ...((await r.json()) as { data?: { item: Record<string, unknown> }; error?: { field_errors: Record<string, string> } }) }
    }
    const who = { name: "Rina Contoh", phone: "085712340001", street: "Jl. Dago Asri No. 14" }
    for (const label of [{}, { area_label: "   " }, { area_label: "<b>Dago</b>" }]) {
      for (const path of ["/contacts/recipients", `/contacts/recipients/${t.recipient}`, "/contacts/senders", `/contacts/senders/${t.sender}`]) {
        const r = await send(path, { ...who, area_id: ORIGIN, ...label })
        expect(r.status, `${path} ${JSON.stringify(label)}`).toBe(422)
        expect(r.error!.field_errors).toEqual({ area_label: LABEL })
      }
    }
    await post(`/contacts/recipients/${t.recipient}`, t.cookie, { postalCode: "12810" })
    const moved = await send(`/contacts/recipients/${t.recipient}`, { ...who, area_id: ORIGIN, area_label: "Dago, Coblong, Kota Bandung" })
    expect(moved.data!.item).toMatchObject({ mengantar_area_id: ORIGIN, subdistrict_name: "Dago, Coblong, Kota Bandung", postal_code: null })
    // The printed destination is that district.
    const d = await v1("/shipments", (await key(t.cookie, ["shipments:draft"])).token, { method: "POST", body: { destination_area_id: ORIGIN, service_code: "JT", sender_id: t.sender, recipient_id: t.recipient, content: "Pakaian" } })
    const slug = ((await d.json()) as { data: { slug: string } }).data.slug
    await post(`/shipments/${slug}/parties`, t.cookie, { prohibitedAck: true })
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const printed = await t.vault.preparePrint(t.tenantId, { slugs: [slug], actorId: t.userId, trackingHost: "contoh.test", record: false })
    expect(JSON.stringify(printed)).toContain("Dago")
    expect(JSON.stringify(printed)).not.toContain("Tebet")
    // Same area again keeps the postal code; so does a sender update without any area.
    const zip = { ...who, area_id: ORIGIN, area_label: "Dago, Coblong, Kota Bandung" }
    expect((await send(`/contacts/recipients/${t.recipient}`, { ...zip, postal_code: "40135" })).data!.item.postal_code).toBe("40135")
    expect((await send(`/contacts/recipients/${t.recipient}`, zip)).data!.item.postal_code).toBe("40135")
    expect((await send(`/contacts/senders/${t.sender}`, { ...zip, phone: "081234567890", postal_code: "40135" })).status).toBe(200)
    expect((await send(`/contacts/senders/${t.sender}`, { name: "Ibu Siti", phone: "081234567890" })).data!.item).toMatchObject({ true_postal_code: "40135", true_area_id: ORIGIN })
    expect((await send(`/contacts/senders/${t.sender}`, { ...zip, phone: "081234567890", area_id: DEST, area_label: "Tebet Barat" })).data!.item).toMatchObject({ true_postal_code: null, true_area_label: "Tebet Barat" })
  })

  it("route scan: every route has a known scope and no counter-payment path (fixture goes red)", async () => {
    const { ROUTES } = await import("../../src/api-v1")
    const { SCOPES } = await import("../../src/api-v1/keys")
    const { scanApiV1 } = await import("../../../../scripts/ci/route-scan-lib.mjs")
    expect(scanApiV1(ROUTES, SCOPES)).toEqual([])
    expect(scanApiV1([...ROUTES, { method: "POST", path: "/shipments/{slug}/payment", scope: "shipments:issue" }], SCOPES)).toContainEqual(expect.stringContaining("POS-only"))
    expect(scanApiV1([{ method: "GET", path: "/x", scope: "admin" }], SCOPES)).toContainEqual(expect.stringContaining("scope"))
  })
})
