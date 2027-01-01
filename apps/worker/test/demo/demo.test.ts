// Locked demo account (`demo@geraiexpress.com` / `geraiexpress123`): idempotent seed via OPS_TOKEN, populated
// analytics/shipments/contacts/finance/returns/claims, simulated quotes & non-recording label preview allowed,
// and every mutating route blocked server-side with 403 DEMO_READ_ONLY.
import { runInDurableObject, SELF } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { TENANT_SCHEMA_VERSION } from "@gx/db/tenant"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { DEMO_DEFAULT_PASSWORD, DEMO_EMAIL } from "../../src/demo/constants"
import { refreshDemoIfDue } from "../../src/ops/seed-demo"
import { runDiscountVerifier } from "../../src/pricing/rules"

const APP = "http://app.geraiexpress.localhost"
const OWNER = "http://owner.geraiexpress.localhost"

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? ""
  return raw.split(";")[0] ?? ""
}

describe("Demo Account", () => {
  it("seeds idempotently, populates dashboard/shipments/contacts/finance, allows quotes+preview, and locks mutations", async () => {
    // 1. Seed requires OPS_TOKEN and is idempotent.
    const unauth = await SELF.fetch(`${OWNER}/internal/ops/seed-demo`, { method: "POST" })
    expect(unauth.status).toBe(401)

    const seed1 = await SELF.fetch(`${OWNER}/internal/ops/seed-demo`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.OPS_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    })
    expect(seed1.status).toBe(201)
    const d1 = ((await seed1.json()) as { data: { shipments: number; senders: number; recipients: number; slug: string } }).data
    expect(d1.slug).toBe("demo")
    expect(d1.shipments).toBe(78)
    expect(d1.senders).toBe(24)
    expect(d1.recipients).toBe(32)
    expect(await env.DB.prepare("SELECT schema_version, state FROM tenant_schema_versions WHERE tenant_id = 'demo-tenant-001'").first()).toEqual({
      schema_version: TENANT_SCHEMA_VERSION,
      state: "ok",
    })

    // Re-running seed stays clean and idempotent.
    const seed2 = await SELF.fetch(`${OWNER}/internal/ops/seed-demo`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.OPS_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    })
    expect(seed2.status).toBe(201)

    // 2. Login works and emits zero security_alert emails to demo@geraiexpress.com.
    const loginRes = await SELF.fetch(`${APP}/api/app/auth/login`, {
      method: "POST",
      headers: { origin: APP, "content-type": "application/json" },
      body: JSON.stringify({ email: DEMO_EMAIL, password: DEMO_DEFAULT_PASSWORD, turnstileToken: "ok" }),
    })
    expect(loginRes.status).toBe(200)
    const cookie = cookieFrom(loginRes)
    expect(cookie).toContain("ge_app=")
    const alerts = await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'security_alert'").first<{ n: number }>()
    expect(alerts?.n ?? 0).toBe(0)

    const get = (path: string) => SELF.fetch(`${APP}/api/app${path}`, { headers: { cookie } })
    const post = (path: string, body: Record<string, unknown> = {}) =>
      SELF.fetch(`${APP}/api/app${path}`, {
        method: "POST",
        headers: { origin: APP, cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      })

    // 3. Workspace exposes demo=true and all core views are richly populated.
    const ws = ((await (await get("/workspace")).json()) as { data: { demo: boolean; tenant: { slug: string } } }).data
    expect(ws.demo).toBe(true)
    expect(ws.tenant.slug).toBe("demo")
    // The session read says so too: the registration page ends this session instead of opening the demo workspace.
    expect(((await (await get("/auth/me")).json()) as { data: { demo: boolean; membership: { active: boolean } } }).data).toMatchObject({ demo: true, membership: { active: true } })

    const dash = ((await (await get("/dashboard?periode=30d")).json()) as { data: { kind: string; data: { kpi: { shipments: number; paidIdr: number; estimated_margin_idr: number; cash_profit_idr: number }; couriers: unknown[]; topSenders: unknown[] } } }).data
    expect(dash.kind).toBe("owner")
    expect(dash.data.kpi.shipments).toBeGreaterThanOrEqual(25)
    expect(dash.data.kpi.paidIdr).toBeGreaterThan(0)
    expect(dash.data.kpi.estimated_margin_idr).toBeGreaterThan(0)
    expect(dash.data.kpi.cash_profit_idr).toBeGreaterThan(0)
    expect(dash.data.couriers.length).toBeGreaterThanOrEqual(5)
    expect(dash.data.topSenders.length).toBeGreaterThanOrEqual(3)

    // No demo receipt or sender uses the retired reseller deposit.
    expect((dash.data.kpi as unknown as { paidByMethod: { deposit: number } }).paidByMethod.deposit).toBe(0)
    const deposits = await runInDurableObject(vaultFor(env, "demo-tenant-001"), (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>("SELECT (SELECT COUNT(*) FROM counter_receipts WHERE method = 'deposit') + (SELECT COUNT(*) FROM shipments WHERE counter_payment_method = 'deposit') + (SELECT COUNT(*) FROM sender_contacts WHERE deposit_balance_idr != 0) AS n").one().n)
    expect(deposits).toBe(0)

    const todayDash = ((await (await get("/dashboard?periode=hari-ini")).json()) as { data: { kind: string; data: { kpi: { shipments: number } } } }).data
    expect(todayDash.data.kpi.shipments).toBe(8)

    // The samples tell one story, as the app itself would: no line in the future or behind the status it led to, one
    // sender and one service per Paket Massal without packing or counter fee, and a held INV whose balance can be read.
    const story = await runInDurableObject(vaultFor(env, "demo-tenant-001"), (_i: GeraiVaultDO, s) => ({
      future: s.storage.sql.exec("SELECT slug FROM shipment_events WHERE event_at > ?", Date.now()).toArray(),
      behind: s.storage.sql
        .exec(
          `SELECT slug, status FROM shipments s WHERE status IN ('handed_to_courier','in_transit','undelivery_hold','rts_in_transit','lost','delivered')
             AND status IS NOT (SELECT mapped_status FROM shipment_events e WHERE e.slug = s.slug ORDER BY event_at DESC LIMIT 1)`,
        )
        .toArray(),
      batches: s.storage.sql
        .exec(
          `SELECT b.file_name AS file, COUNT(*) AS n, COUNT(DISTINCT s.sender_contact_id) AS senders, MIN(s.sender_contact_id = b.sender_contact_id) AS own, MIN(s.courier_code = b.service_code) AS service,
             SUM(s.packing_addon_idr + s.counter_service_fee_idr) AS extra, MIN(s.counter_payment_status = b.counter_payment_status) AS pay
           FROM bulk_import_batches b JOIN bulk_import_rows r ON r.batch_id = b.id JOIN shipments s ON s.slug = r.shipment_slug GROUP BY b.id ORDER BY b.id`,
        )
        .toArray(),
      held: s.storage.sql.exec<{ slug: string }>("SELECT slug FROM shipments WHERE dispatch_state = 'provider_unpaid_hold' LIMIT 1").one().slug,
    }))
    expect(story.future).toEqual([])
    expect(story.behind).toEqual([])
    const one = { senders: 1, own: 1, service: 1, extra: 0, pay: 1 }
    expect(story.batches).toEqual([
      { file: "order-butik-melati.csv", n: 4, ...one },
      { file: "kiriman-kopi-nusantara.csv", n: 3, ...one },
      { file: "skincare-promo.csv", n: 3, ...one },
    ])
    const heldDetail = ((await (await get(`/shipments/${story.held}`)).json()) as { data: { preflight: unknown } }).data
    expect(heldDetail.preflight).toMatchObject({ balance_sufficient: true, balance_note: null })

    // 20/page pagination works across shipments (>50 in 30d => 3 pages), senders (24 => 2 pages), recipients (32 => 2 pages).
    const list = ((await (await get("/shipments?tab=semua&page=1&limit=20")).json()) as {
      data: { items: Array<{ slug: string; print_count: number }>; total: number; page: number; totalPages: number }
    }).data
    expect(list.items.length).toBe(20)
    expect(list.total).toBeGreaterThanOrEqual(50)
    expect(list.totalPages).toBeGreaterThanOrEqual(3)

    const senders = ((await (await get("/contacts/senders?page=1&limit=20")).json()) as { data: { items: Array<{ id: string; shipments_count: number }>; total: number; totalPages: number } }).data
    expect(senders.items.length).toBe(20)
    expect(senders.total).toBe(24)
    expect(senders.totalPages).toBe(2)

    // Contact history endpoint returns actual shipments & rich checkpoint text for the top reseller sender.
    const senderHist = ((await (await get("/contacts/senders/demo-snd-01/shipments?page=1&limit=20")).json()) as {
      data: { items: Array<{ slug: string; latest_event_text: string | null }>; summary: { total: number } }
    }).data
    expect(senderHist.summary.total).toBeGreaterThanOrEqual(5)
    expect(senderHist.items[0]!.latest_event_text).toBeTruthy()

    const recipients = ((await (await get("/contacts/recipients?page=1&limit=20")).json()) as { data: { items: unknown[]; total: number; totalPages: number } }).data
    expect(recipients.items.length).toBe(20)
    expect(recipients.total).toBe(32)
    expect(recipients.totalPages).toBe(2)

    const returns = ((await (await get("/returns")).json()) as { data: { open: unknown[]; incoming: unknown[]; returned: unknown[] } }).data
    expect(returns.open.length).toBeGreaterThanOrEqual(3)
    expect(returns.incoming.length).toBeGreaterThanOrEqual(2)
    expect(returns.returned.length).toBeGreaterThanOrEqual(2)

    const exc = ((await (await get("/exceptions?bucket=tidak_bergerak")).json()) as { data: { rows: unknown[] } }).data
    expect(exc.rows.length).toBeGreaterThanOrEqual(3)

    const queue = ((await (await get("/pickup")).json()) as { data: { groups: Array<{ next_slot_at: number | null }> } }).data.groups
    expect(queue.length).toBeGreaterThan(0)
    expect(queue.every((g) => g.next_slot_at !== null && g.next_slot_at > Date.now())).toBe(true)
    const pickupHist = ((await (await get("/pickup/history")).json()) as { data: { batches: Array<{ id: string }> } }).data
    expect(pickupHist.batches.length).toBe(4)
    expect((await get(`/pickup/${pickupHist.batches[0]!.id}`)).status).toBe(200)
    expect((await get(`/pickup/${pickupHist.batches[0]!.id}/surat-jalan.pdf`)).status).toBe(200)

    const bulkHist = ((await (await get("/bulk")).json()) as { data: { items: Array<{ id: string }> } }).data
    expect(bulkHist.items.length).toBe(3)
    expect((await get(`/bulk/${bulkHist.items[0]!.id}`)).status).toBe(200)
    // The row still to be fixed carries its reasons as the list the batch page reads.
    const promo = ((await (await get("/bulk/00000000-0000-4000-8000-000000000203")).json()) as { data: { rows: Array<{ state: string; errors: unknown }> } }).data
    expect(promo.rows.filter((r) => r.state === "needs_fix").map((r) => r.errors)).toEqual([["Kecamatan tujuan belum ditemukan — pilih dari daftar."]])

    const finance = ((await (await get("/finance")).json()) as { data: { discrepancies: unknown[] } }).data
    const total = async (kind: string) => ((await (await get(`/finance/rows?kind=${kind}&periode=90d`)).json()) as { data: { total: number } }).data.total
    expect(await total("mutasi")).toBeGreaterThanOrEqual(35)
    expect(await total("laba")).toBeGreaterThanOrEqual(50)
    expect(finance.discrepancies.length).toBe(2)

    const notif = ((await (await get("/notifications")).json()) as { data: { items: unknown[] } }).data
    expect(notif.items.length).toBe(24)

    // 4. Simulated Cek Ongkir works without touching live Mengantar.
    const quoteRes = await post("/quotes", { destinationAreaId: "5fc62f5df8f44b34aa4c0d8d", mode: "none", weightGram: 1000 })
    expect(quoteRes.status).toBe(200)
    const qData = ((await quoteRes.json()) as { data: { cards: Array<{ available: boolean; estimatedProfitIdr?: number }> } }).data
    expect(qData.cards.some((c) => c.available && typeof c.estimatedProfitIdr === "number")).toBe(true)

    // 5. Print preview works and never mutates print_count.
    const unprinted = list.items.find((x) => x.print_count === 0) ?? list.items[0]!
    const printRes = await post("/print", { slugs: [unprinted.slug], format: "label_10x15_with_stub", preview: false, as: "svg" })
    expect(printRes.status).toBe(200)
    const detail = ((await (await get(`/shipments/${unprinted.slug}`)).json()) as { data: { shipment: { print_count: number } } }).data
    expect(detail.shipment.print_count).toBe(unprinted.print_count)

    // 6. All mutating routes are locked with 403 DEMO_READ_ONLY.
    for (const [path, payload] of [
      ["/account/password", { current: DEMO_DEFAULT_PASSWORD, next: "baru-kuat-999" }],
      ["/settings/profile", { name: "Diubah Orang" }],
      ["/settings/receipt", { defaultLabelFormat: "label_10x10", unboxingRemark: "", showCommission: false }],
      ["/quotes/freeze", { destinationAreaId: "5fc62f5df8f44b34aa4c0d8d", mode: "none", weightGram: 1000, serviceCode: "JNE" }],
      ["/contacts/senders", { senderKind: "walk_in", trueName: "Orang Baru", truePhone: "081234567890" }],
      ["/notifications/read", { all: true }],
    ] as const) {
      const res = await post(path, payload)
      expect(res.status, path).toBe(403)
      expect(((await res.json()) as { error: { code: string } }).error.code, path).toBe("DEMO_READ_ONLY")
    }

    // 7. Forgot-password for demo@geraiexpress.com is also refused.
    const forgotRes = await SELF.fetch(`${APP}/api/app/auth/password/forgot`, {
      method: "POST",
      headers: { origin: APP, "content-type": "application/json" },
      body: JSON.stringify({ email: DEMO_EMAIL, turnstileToken: "ok" }),
    })
    expect(forgotRes.status).toBe(403)
    expect(((await forgotRes.json()) as { error: { code: string } }).error.code).toBe("DEMO_READ_ONLY")

    // 8. Demo account cannot create a gx_live_ API key, and even a directly injected key for demo is rejected on /api/v1 and /mcp (TASK-711).
    const keyCreate = await post("/api-keys", { name: "Demo Key", scopes: ["rates:read"] })
    expect(keyCreate.status).toBe(403)
    expect(((await keyCreate.json()) as { error: { code: string } }).error.code).toBe("DEMO_READ_ONLY")

    const { hashApiToken, newApiToken } = await import("../../src/api-v1/keys")
    const injectedToken = newApiToken()
    await env.DB.prepare(
      "INSERT INTO tenant_api_keys (id, tenant_id, name, token_hash, token_prefix, scopes_json, created_by, created_at) VALUES (?, 'demo-tenant-001', 'Injected', ?, ?, ?, 'demo-user-001', ?)",
    )
      .bind("demo-key-injected", await hashApiToken(env.AUTH_SESSION_PEPPER, injectedToken), injectedToken.slice(0, 12), JSON.stringify(["rates:read", "shipments:draft", "tracking:read"]), Date.now())
      .run()
    expect((await SELF.fetch(`${APP}/api/v1/shipments`, { headers: { authorization: `Bearer ${injectedToken}` } })).status).toBe(401)
    expect(
      (
        await SELF.fetch(`${APP}/mcp`, {
          method: "POST",
          headers: { authorization: `Bearer ${injectedToken}`, "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        })
      ).status,
    ).toBe(401)
    // Re-running seed cleans up any stray demo API key rows and preserves unrelated users' login throttles (TASK-707 Sol P1).
    await env.DB.prepare("INSERT OR REPLACE INTO auth_throttle (key, count, window_started_at) VALUES ('login-lock:unrelated-user', 5, ?)").bind(Date.now()).run()
    const reseed = await SELF.fetch(`${OWNER}/internal/ops/seed-demo`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.OPS_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    })
    expect(reseed.status).toBe(201)
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_api_keys WHERE tenant_id = 'demo-tenant-001'").first<{ n: number }>()).toEqual({ n: 0 })
    expect(await env.DB.prepare("SELECT count FROM auth_throttle WHERE key = 'login-lock:unrelated-user'").first<{ count: number }>()).toEqual({ count: 5 })
  })

  it("public mini-site and MCP: no pre-booking is stored, and a rate check never touches the demo discount rules", async () => {
    const SITE = "http://demo.geraimitra.localhost"
    const mcp = async (name: string, args: Record<string, unknown>) => {
      const r = await SELF.fetch(`${SITE}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })
      return JSON.stringify(await r.json())
    }
    const AREA = "5fc62f5df8f44b34aa4c0d8c"
    const drafts = () => runInDurableObject(vaultFor(env, "demo-tenant-001"), (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM minisite_drafts").one().n)
    const before = await drafts()
    // As in a real gerai, the seeded pre-bookings have no INV row and Draf QR lists them all the same.
    const seeded = await vaultFor(env, "demo-tenant-001").shipmentList("demo-tenant-001", { tab: "draf-qr", q: "", fromMs: 0, toMs: Date.now() + 1, courier: null, printed: "semua", cursor: null, limit: 50 })
    if (!seeded.ok) throw new Error("demo vault not ready")
    expect(seeded.value.items.map((r) => r.booking_expires_at !== null)).toEqual([true, true])
    const booking = await mcp("create_public_prebooking_inv", { sender_name: "Contoh Pengirim", sender_phone: "081200000001", recipient_name: "Contoh Penerima", recipient_phone: "081200000002", recipient_area_id: AREA, recipient_street: "Jl. Contoh No. 1", content: "Baju", weight_gram: 1000 })
    expect(booking).toContain("DEMO_READ_ONLY")
    expect(await drafts()).toBe(before)

    const rules = async () => (await env.DB.prepare("SELECT service_code, verification_state, observed_bps, observed_at FROM tenant_discount_rules WHERE tenant_id = 'demo-tenant-001' ORDER BY service_code").all()).results
    const rulesBefore = await rules()
    expect(rulesBefore.length).toBeGreaterThan(0)
    expect(await mcp("quote_public_shipping_rates", { destination_area_id: AREA, weight_gram: 1000 })).toContain("price_idr")
    const page = await SELF.fetch(`${SITE}/`, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ destId: AREA, destLabel: "Dago, Coblong, Kota Bandung", weight: "1000", unit: "g", svc: "regular", "cf-turnstile-response": "ok" }) })
    expect(await page.text()).toContain('class="rates"')
    expect(await rules()).toEqual(rulesBefore)
    // Nor does the verifier read them or raise an alert for them, also when a rule is due and open.
    const open = "UPDATE tenant_discount_rules SET verification_state = 'selisih', observed_bps = 1000, alerted_at = NULL, next_check_at = 1 WHERE tenant_id = 'demo-tenant-001' AND service_code = 'JNE'"
    await env.DB.prepare(open).run()
    const alerts = async () => (await env.DB.prepare("SELECT alert_key, last_sent_at, count FROM alert_state WHERE alert_key = 'discount_selisih'").all()).results
    const alertsBefore = await alerts()
    await runDiscountVerifier(env, Date.now(), 1, "demo-tenant-001")
    expect(await env.DB.prepare("SELECT verification_state, observed_bps, next_check_at, alerted_at FROM tenant_discount_rules WHERE tenant_id = 'demo-tenant-001' AND service_code = 'JNE'").first()).toEqual({ verification_state: "selisih", observed_bps: 1000, next_check_at: 1, alerted_at: null })
    expect(await alerts()).toEqual(alertsBefore)
  })

  it("shows sample tickets with their conversation, and fills itself again three times a day without touching the sign-in", async () => {
    const vault = vaultFor(env, "demo-tenant-001")
    const actor = { userId: "demo-user-001", role: "gerai_admin" as const }
    const list = await vault.ticketsOp("demo-tenant-001", actor, { op: "list", query: { tab: "semua", type: null, q: null, page: 1 } })
    if (!list.ok || !("items" in list.value) || !("counts" in list.value)) throw new Error("no ticket list")
    expect(list.value.counts).toMatchObject({ perlu_dibalas: 2, diproses: 2, selesai: 1 })
    for (const t of list.value.items as Array<{ ticketId: string; slug: string | null }>) {
      expect(t.slug).toMatch(/^dm/)
      const one = await vault.ticketsOp("demo-tenant-001", actor, { op: "detail", ticketId: t.ticketId })
      expect(one.ok && "messages" in one.value && one.value.messages.length).toBeGreaterThan(0)
    }

    const login = () => env.DB.prepare("SELECT password_hash, password_changed_at FROM users WHERE email = ?").bind(DEMO_EMAIL).first()
    const index = () => env.DB.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS newest FROM shipment_index WHERE tenant_id = 'demo-tenant-001'").first<{ n: number; newest: number }>()
    const before = await login()
    const noon = Math.floor(Date.now() / 86_400_000) * 86_400_000 + 3 * 86_400_000 + 5 * 3_600_000 // 12.00 WIB, three days on
    const old = await index()
    expect(await refreshDemoIfDue(env, noon + 3_600_000)).toBe(false)
    expect(await index()).toEqual(old)
    expect(await refreshDemoIfDue(env, noon)).toBe(true)
    const fresh = (await index())!
    expect(fresh.n).toBe(78)
    expect(noon - fresh.newest).toBeLessThan(3_600_000)
    expect(await login()).toEqual(before)
    // The same rules as every gerai: 20 %, cargo 5 %, Pos 10 %, and nothing open.
    const bps = async (code: string) => env.DB.prepare("SELECT assigned_bps AS a, observed_bps AS o, verification_state AS s FROM tenant_discount_rules WHERE tenant_id = 'demo-tenant-001' AND service_code = ?").bind(code).first()
    expect(await bps("JNE")).toEqual({ a: 2000, o: 2000, s: "sesuai" })
    expect(await bps("pos")).toEqual({ a: 1000, o: 1000, s: "sesuai" })
  })

  it("limits area search and geocoding per IP and for the whole demo account; a real gerai is not counted", async () => {
    const { checkoutGerai } = await import("../dispatch/helpers")
    const real = await checkoutGerai("bukandemo")
    const login = await SELF.fetch(`${APP}/api/app/auth/login`, { method: "POST", headers: { origin: APP, "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, password: DEMO_DEFAULT_PASSWORD, turnstileToken: "ok" }) })
    const cookie = cookieFrom(login)
    const search = async (path: string, ip: string, as = cookie) => (await SELF.fetch(`${APP}/api/app${path}`, { headers: { cookie: as, "cf-connecting-ip": ip } })).status
    const used = async (like: string) => (await env.DB.prepare("SELECT COALESCE(SUM(count), 0) AS n FROM auth_throttle WHERE key LIKE ?").bind(like).first<{ n: number }>())!.n
    // Both searches share one counter; under 3 characters nothing is searched or counted.
    expect(await search("/areas?q=te", "203.0.113.1")).toBe(200)
    expect(await used("demo-search%")).toBe(0)
    expect(await search("/areas?q=tebet", "203.0.113.1")).toBe(200)
    expect(await search("/geocode?q=tebet", "203.0.113.1")).toBe(200)
    expect(await used("demo-search")).toBe(2)
    await env.DB.prepare("UPDATE auth_throttle SET count = 60 WHERE key LIKE 'demo-search-ip:%'").run()
    expect(await search("/areas?q=tebet", "203.0.113.1")).toBe(429)
    expect(await search("/geocode?q=tebet", "203.0.113.1")).toBe(429)
    expect(await used("demo-search")).toBe(2) // a refused IP does not use up the shared limit
    expect(await search("/areas?q=tebet", "203.0.113.2")).toBe(200)
    await env.DB.prepare("UPDATE auth_throttle SET count = 120 WHERE key = 'demo-search'").run()
    expect(await search("/areas?q=tebet", "203.0.113.3")).toBe(429)
    // The same network, a real gerai: never limited or counted.
    const before = await used("demo-search%")
    expect(await search("/areas?q=tebet", "203.0.113.1", real.cookie)).toBe(200)
    expect(await search("/geocode?q=tebet", "203.0.113.1", real.cookie)).toBe(200)
    expect(await used("demo-search%")).toBe(before)
  })

  it("reserves 'demo' on onboarding, refuses overwriting a non-demo tenant, and works in GX_ENV=production (TASK-711, DEC-255)", async () => {
    const { slugProblem } = await import("../../src/onboarding/service")
    const { handleSeedDemo } = await import("../../src/ops/seed-demo")

    // 1. Registering a gerai with slug 'demo' is refused.
    expect(slugProblem("demo")).toBeTruthy()

    // 2. Seeder succeeds when GX_ENV === 'production' (intended public read-only demo in production).
    const prodRes = await handleSeedDemo(
      new Request(`${OWNER}/internal/ops/seed-demo`, {
        method: "POST",
        headers: { authorization: `Bearer ${env.OPS_TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { ...env, GX_ENV: "production" },
    )
    expect(prodRes.status).toBe(201)
    expect(await env.DB.prepare("SELECT environment FROM tenant_onboarding WHERE tenant_id = 'demo-tenant-001'").first()).toEqual({ environment: "production" })
    // An environment without a known name is never stamped sandbox (TASK-834); `staging` is.
    const seedAs = async (GX_ENV: string) => {
      const res = await handleSeedDemo(new Request(`${OWNER}/internal/ops/seed-demo`, { method: "POST", headers: { authorization: `Bearer ${env.OPS_TOKEN}`, "content-type": "application/json" }, body: "{}" }), { ...env, GX_ENV } as unknown as typeof env)
      expect(res.status).toBe(201)
      return (await env.DB.prepare("SELECT environment FROM tenant_onboarding WHERE tenant_id = 'demo-tenant-001'").first<{ environment: string }>())?.environment
    }
    // The gerai's own storage says the same as the control plane, as for every other gerai.
    const inVault = () => runInDurableObject(vaultFor(env, "demo-tenant-001"), (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ environment: string }>("SELECT environment FROM mengantar_connections").one().environment)
    expect(await seedAs("staging")).toBe("sandbox")
    expect(await inVault()).toBe("sandbox")
    expect(await seedAs("preview")).toBe("production")
    expect(await inVault()).toBe("production")

    // 3. Seeder refuses 409 DEMO_SLUG_CONFLICT if slug 'demo' belongs to another tenant.
    await env.DB.prepare("UPDATE tenants SET slug = 'demo-prev' WHERE id = 'demo-tenant-001'").run()
    await env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('real-tenant-999', 'demo', 'Toko Asli', 'active', 1, 1)").run()
    try {
      const conflict = await handleSeedDemo(
        new Request(`${OWNER}/internal/ops/seed-demo`, {
          method: "POST",
          headers: { authorization: `Bearer ${env.OPS_TOKEN}`, "content-type": "application/json" },
          body: JSON.stringify({}),
        }),
        env,
      )
      expect(conflict.status).toBe(409)
      expect(((await conflict.json()) as { error: { code: string } }).error.code).toBe("DEMO_SLUG_CONFLICT")
      expect(await env.DB.prepare("SELECT id, name FROM tenants WHERE slug = 'demo'").first()).toEqual({ id: "real-tenant-999", name: "Toko Asli" })
    } finally {
      await env.DB.prepare("DELETE FROM tenants WHERE id = 'real-tenant-999'").run()
      await env.DB.prepare("UPDATE tenants SET slug = 'demo' WHERE id = 'demo-tenant-001'").run()
    }
  })
})
