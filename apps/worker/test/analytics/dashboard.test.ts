// TASK-309 dashboard (PR-18, DEC-213/221): WIB period from the URL, owner KPIs with Estimasi Laba and Laba Kas kept
// apart, Kasir home without money, daily stats pushed through the outbox as absolute versioned rows.
import { resolvePreset } from "@gx/domain/period"
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { appUser } from "../onboarding/helpers"
import { APP, OWNER_PASSWORD, appGet, appPost } from "../webhooks/helpers"
import { mapMengantarCategory } from "@gx/domain/status"
import { recordProviderObservation } from "../../src/do/gerai-vault/status"
import { addCashier, addInv, tiketGerai } from "../tickets/helpers"
import { checkoutGerai, post, readyInv, settleCod } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Owner = { kind: "owner"; period: { preset: string | null; from: string; to: string; days: number }; data: { kpi: { shipments: number; nonCod: number; cod: number; paidIdr: number; paidByMethod: Record<string, number>; unpaidCount: number; unpaidIdr: number; estimated_margin_idr: number | null; cash_profit_idr: number | null; cashProfitPending: number; cashProfitReturned: number }; chart: Array<{ bucket: string; nonCod: number; cod: number }>; recent: Array<{ slug: string; payment: string }>; actions: { unpaid: number; variance: number } } }
const dash = async (cookie: string, q = "") => (await appGet(`/dashboard${q}`, cookie))

describe("dashboard", () => {
  it("owner: 7-day default, issued INVs only, paid vs unpaid, Estimasi Laba and Laba Kas separate", async () => {
    const t = await checkoutGerai("dasbor")
    const a = await readyInv(t)
    const b = await readyInv(t)
    const draft = await readyInv(t)
    void draft
    await post(`/shipments/${a}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20000 }, `d-${a}`)
    await post(`/shipments/${a}/dispatch`, t.cookie, {})
    await post(`/shipments/${b}/dispatch`, t.cookie, {})
    const res = await dash(t.cookie)
    expect(res.status).toBe(200)
    const d = ((await res.json()) as { data: Owner }).data
    expect(d.period).toMatchObject({ preset: "7d", days: 7 })
    expect(d.data.kpi).toMatchObject({ shipments: 2, nonCod: 2, cod: 0, paidIdr: 15500, unpaidCount: 1, unpaidIdr: 15500 })
    expect(d.data.kpi.paidByMethod.tunai).toBe(15500)
    expect(d.data.kpi.estimated_margin_idr).toBeGreaterThan(0)
    // Non-COD rows wait for the invoice sync: nothing realised yet (unknown, not Rp0), one paid row pending.
    expect(d.data.kpi).toMatchObject({ cash_profit_idr: null, cashProfitPending: 1 })
    expect(d.data.chart).toHaveLength(7)
    expect(d.data.chart.reduce((x, c) => x + c.nonCod, 0)).toBe(2)
    expect(d.data.recent.map((r) => r.payment).sort()).toEqual(["paid", "unpaid"])
    expect(d.data.actions.unpaid).toBe(1)
    // Open finance_discrepancies surface in `actions.variance` ("Selisih rekonsiliasi"); a closed shift with a
    // difference does not, because the list it links to cannot show it.
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("INSERT INTO cashier_shifts (id, tenant_id, cashier_user_id, opened_at, opening_float_idr, closed_at, counted_cash_idr, expected_cash_idr, variance_idr, state) VALUES ('shift-1', ?, 'kasir-1', ?, 0, ?, 5000, 10000, -5000, 'closed')", t.tenantId, Date.now() - 3600_000, Date.now())
      st.storage.sql.exec(
        "INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, expected_idr, actual_idr, detail, created_at) VALUES ('disc-1', 'inv-1', 'adjustment', '', 10000, 12000, 'Selisih berat', ?)",
        Date.now(),
      )
    })
    const afterDisc = ((await (await dash(t.cookie)).json()) as { data: Owner }).data
    expect(afterDisc.data.actions.variance).toBe(1)
  })

  it("places, hours, kota and the period before add up to the shipments of the period", async () => {
    const t = await checkoutGerai("dasborposisi")
    const slugs = [await readyInv(t), await readyInv(t), await readyInv(t)]
    for (const s of slugs) await post(`/shipments/${s}/dispatch`, t.cookie, {})
    const day = resolvePreset("today", Date.now()).fromMs
    await runInDurableObject(t.vault, (_i, st) => {
      const q = st.storage.sql
      // Two of today (00.30 and 00.45 WIB), one exactly seven days earlier.
      q.exec("UPDATE shipments SET issued_at = ?, status = 'delivered' WHERE slug = ?", day + 30 * 60_000, slugs[0]!)
      q.exec("UPDATE shipments SET issued_at = ?, status = 'in_transit' WHERE slug = ?", day + 45 * 60_000, slugs[1]!)
      q.exec("UPDATE shipments SET issued_at = ? WHERE slug = ?", day + 30 * 60_000 - 7 * 86_400_000, slugs[2]!)
      q.exec("UPDATE recipient_contacts SET subdistrict_name = 'DAGO, COBLONG, KOTA BANDUNG, JAWA BARAT', city_name = NULL")
    })
    type Extra = { chart: Array<{ nonCod: number; cod: number; prev: number }>; statuses: Array<{ status: string; shipments: number }>; hours: number[]; cities: Array<{ city: string; shipments: number }>; kpi: { shipments: number; shipmentsPrev: number } }
    const d = ((await (await dash(t.cookie)).json()) as { data: { data: Extra } }).data.data
    expect(d.kpi).toMatchObject({ shipments: 2, shipmentsPrev: 1 })
    expect(d.statuses.sort((a, b) => a.status.localeCompare(b.status))).toEqual([{ status: "delivered", shipments: 1 }, { status: "in_transit", shipments: 1 }])
    expect(d.hours).toHaveLength(24)
    expect(d.hours[0]).toBe(2)
    expect(d.cities).toEqual([{ city: "Kota Bandung", shipments: 2 }])
    expect(d.chart.at(-1)).toMatchObject({ nonCod: 2, cod: 0, prev: 1 })
    expect(d.chart.reduce((a, c) => a + c.prev, 0)).toBe(1)
  })

  it("an owner tab from before the release is told to reload; the Kasir home, the new client and a tool are answered", async () => {
    const t = await checkoutGerai("tablama")
    const kasir = await addCashier({ ...t, key: "" }, "kasir.tablama@contoh.test")
    const get = (path: string, cookie: string, headers: Record<string, string>) => exports.default.fetch(`${APP}/api/app${path}`, { headers: { cookie, ...headers } })
    const browser = { "sec-fetch-site": "same-origin" }
    for (const path of ["/dashboard", "/finance"]) {
      const old = await get(path, t.cookie, browser)
      expect(old.status, path).toBe(409)
      expect(await old.json()).toMatchObject({ error: { code: "CLIENT_OUTDATED", message: "Aplikasi baru saja diperbarui. Muat ulang halaman ini." } })
      expect((await get(path, t.cookie, { ...browser, "x-gx-client": "2" })).status, path).toBe(200)
      expect((await get(path, t.cookie, {})).status, path).toBe(200)
    }
    expect((await get("/dashboard", kasir.cookie, browser)).status).toBe(200)
  })

  it("Perlu tindakan: stuck split by age equals the Kendala list it opens; replied tickets and open claims are counted", async () => {
    const t = await checkoutGerai("dasborumur")
    const a = await readyInv(t)
    const b = await readyInv(t)
    await post(`/shipments/${a}/dispatch`, t.cookie, {})
    await post(`/shipments/${b}/dispatch`, t.cookie, {})
    const now = Date.now()
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE shipments SET status = 'in_transit', provider_status = 'in_transit', last_provider_event_at = ? WHERE slug = ?", now - 3 * 86_400_000, a)
      st.storage.sql.exec("UPDATE shipments SET status = 'in_transit', provider_status = 'in_transit', last_provider_event_at = ? WHERE slug = ?", now - 9 * 86_400_000, b)
      const ins = "INSERT INTO mengantar_tickets (ticket_id, type, courier, tracking_id, status, created_at, updated_at, mirrored_at) VALUES (?, ?, 'JT', 'JX1', ?, ?, ?, ?)"
      st.storage.sql.exec(ins, "TK1", "order", "Replied", now, now, now)
      st.storage.sql.exec(ins, "TK2", "damaged", "Pending", now, now, now)
      st.storage.sql.exec(ins, "TK3", "rts", "Closed", now, now, now)
    })
    const d = ((await (await dash(t.cookie)).json()) as { data: { data: { actions: Record<string, number> } } }).data.data.actions
    expect(d).toMatchObject({ stuck: 2, stuck2to4: 1, stuck5plus: 1, ticketsReplied: 1, claimsOpen: 1 })
    type List = { data: { rows: Array<{ slug: string }> } }
    const young = (await (await appGet("/exceptions?bucket=tidak_bergerak&umur=2-4", t.cookie)).json()) as List
    const old = (await (await appGet("/exceptions?bucket=tidak_bergerak&umur=5%2B", t.cookie)).json()) as List
    expect(young.data.rows.map((r) => r.slug)).toEqual([a])
    expect(old.data.rows.map((r) => r.slug)).toEqual([b])
  })

  it("the Kiriman menu badge counts what `Kiriman perlu tindakan` counts, for owner and Kasir, per gerai", async () => {
    const t = await checkoutGerai("dasborlencana")
    const other = await checkoutGerai("dasborlencanalain")
    const kasir = await addCashier({ ...t, key: "" }, "kasir.dasborlencana@contoh.test")
    const [failed, paidDraft] = [await readyInv(t), await readyInv(t), await readyInv(t)]
    const badge = async (cookie: string) => ((await (await appGet("/workspace", cookie)).json()) as { data: { badges: { kiriman: number } } }).data.badges.kiriman
    expect(await badge(t.cookie)).toBe(0)
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE shipments SET dispatch_state = 'failed' WHERE slug = ?", failed)
      st.storage.sql.exec("UPDATE shipments SET dispatch_state = 'draft', counter_payment_status = 'paid' WHERE slug = ?", paidDraft)
    })
    for (const cookie of [t.cookie, kasir.cookie]) {
      expect(await badge(cookie)).toBe(2)
      expect(((await (await dash(cookie)).json()) as { data: { data: { actions: { failed: number } } } }).data.data.actions.failed).toBe(2)
    }
    expect(await badge(other.cookie)).toBe(0)
  })

  it("PRD-01: failed deliveries and unfiled claims are counted for owner and Kasir, equal to the rows their links open", async () => {
    const t = await tiketGerai("dasborklaim")
    const other = await tiketGerai("dasborklaimlain")
    const kasir = await addCashier(t, "kasir.dasborklaim@contoh.test")
    const now = Date.now()
    const says = async (slug: string, courier: string, category: string, text: string | null, at: number) => {
      await addInv(t, slug, `JX-${slug}`, courier)
      await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `e-${slug}`, source: "webhook", rawCategory: category, statusText: text, mapped: mapMengantarCategory(category), eventAt: at, eventAtText: null }, now))
    }
    const claim = (slug: string, status: string) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, created_by, created_at, updated_at) VALUES (?, ?, ?, 'hilang', ?, 'u1', 1, 1)", `c-${slug}`, t.tenantId, slug, status))
    await says("aaaaaa2", "JT", "UNDELIVERED", null, now)
    await says("aaaaaa3", "JT", "UNDELIVERED", "PARCEL LOST", now)
    // Not work any more: submitted, rejected, paid, and one whose window certainly closed.
    for (const [slug, status] of [["bbbbbb2", "submitted"], ["bbbbbb3", "rejected"], ["bbbbbb4", "paid"]] as const) {
      await says(slug, "JT", "UNDELIVERED", "PARCEL LOST", now)
      await claim(slug, status)
    }
    await says("bbbbbb5", "JT", "UNDELIVERED", "PARCEL LOST", now - 4 * 86_400_000)
    type Actions = { deliveryFailed: number; claimable: number }
    const actions = async (cookie: string) => ((await (await dash(cookie)).json()) as { data: { data: { actions: Actions } } }).data.data.actions
    const opened = async (cookie: string, q: string) => ((await (await appGet(`/exceptions?bucket=${q}`, cookie)).json()) as { data: { rows: Array<{ slug: string }> } }).data.rows.map((r) => r.slug).sort()
    for (const cookie of [t.cookie, kasir.cookie]) {
      expect(await actions(cookie)).toMatchObject({ deliveryFailed: 1, claimable: 1 })
      expect(await opened(cookie, "gagal_antar")).toEqual(["aaaaaa2"])
      expect(await opened(cookie, "bisa_klaim&perlu=ajukan")).toEqual(["aaaaaa3"])
    }
    // The whole bucket still holds the late and the submitted one.
    expect(await opened(t.cookie, "bisa_klaim")).toEqual(["aaaaaa3", "bbbbbb2", "bbbbbb5"])
    // A draft, an unknown deadline and `Mungkin sudah lewat` still wait for the owner.
    await claim("aaaaaa3", "draft")
    await says("cccccc2", "ninja", "UNDELIVERED", "PARCEL LOST", now)
    await says("cccccc3", "iDexpress", "UNDELIVERED", "PARCEL LOST", now - 30 * 86_400_000)
    expect((await actions(t.cookie)).claimable).toBe(3)
    expect(await opened(t.cookie, "bisa_klaim&perlu=ajukan")).toEqual(["aaaaaa3", "cccccc2", "cccccc3"])
    // A ticket made elsewhere already filed it.
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("INSERT INTO mengantar_tickets (ticket_id, type, courier, tracking_id, shipment_slug, status, created_at, updated_at, mirrored_at) VALUES ('TK9', 'damaged', 'JT', 'JX-cccccc2', 'cccccc2', 'Pending', 1, 1, 1)"))
    expect((await actions(t.cookie)).claimable).toBe(2)
    expect(await actions(other.cookie)).toMatchObject({ deliveryFailed: 0, claimable: 0 })
    expect(ownerOnlyKeysIn(await (await dash(kasir.cookie)).json())).toEqual([])
  })

  it("COD Laba Kas counts only once the COD credit is reconciled and the counter side is settled", async () => {
    const t = await checkoutGerai("dasborcod")
    const s = await readyInv(t, { mode: "sender_bears_fee", codGoodsIdr: 150000 })
    await post(`/shipments/${s}/dispatch`, t.cookie, {})
    const before = ((await (await dash(t.cookie)).json()) as { data: Owner }).data.data.kpi
    expect(before.cash_profit_idr).toBeNull()
    await settleCod(t.vault, s, 147089)
    // Reconciled, but the counter still owes packing (K = 3.000): still not realised.
    expect(((await (await dash(t.cookie)).json()) as { data: Owner }).data.data.kpi.cash_profit_idr).toBeNull()
    await post(`/shipments/${s}/payment`, t.cookie, { method: "qris" }, `cod-${s}`)
    const after = ((await (await dash(t.cookie)).json()) as { data: Owner }).data.data.kpi
    // credit 147.089 − sender payable 144.589 + packing 3.000 = 5.500; Estimasi Laba is a separate figure.
    expect(after.cash_profit_idr).toBe(5500)
    expect(after.estimated_margin_idr).toBeGreaterThan(0)
  })

  it("profit sums follow the Keuangan rule: unknown is null, an empty period is 0, known is the sum; API v1 stays integer", async () => {
    const t = await checkoutGerai("dasbornull")
    const s = await readyInv(t, { mode: "sender_bears_fee", codGoodsIdr: 150000 })
    await post(`/shipments/${s}/dispatch`, t.cookie, {})
    const kpi = async (q = "") => ((await (await dash(t.cookie, q)).json()) as { data: Owner }).data.data.kpi
    const exec = (q: string) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec(q, s))
    // Issued, not settled: the margin of its quote is known, Laba Kas is not.
    const first = await kpi()
    expect(first.estimated_margin_idr).toBeGreaterThan(0)
    expect(first.cash_profit_idr).toBeNull()
    // No quote behind the only INV: the margin is unknown too.
    const quote = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ q: string }>("SELECT quote_snapshot_id AS q FROM shipments WHERE slug = ?", s).one().q)
    await exec("UPDATE shipments SET quote_snapshot_id = NULL WHERE slug = ?")
    expect(await kpi()).toMatchObject({ shipments: 1, estimated_margin_idr: null, cash_profit_idr: null })
    // API v1 /finance/analytics (and MCP) keeps integers: unknown answers 0 there.
    const k = ((await (await appPost("/api-keys", t.cookie, { password: OWNER_PASSWORD, name: "Laporan", scopes: ["finance:read"] })).json()) as { data: { token: string } }).data
    const v1 = ((await (await exports.default.fetch(`${APP}/api/v1/finance/analytics`, { headers: { authorization: `Bearer ${k.token}` } })).json()) as { data: { kpi: Owner["data"]["kpi"] } }).data.kpi
    expect(v1).toMatchObject({ shipments: 1, estimated_margin_idr: 0, cash_profit_idr: 0 })
    // Nothing issued in the period: nothing to wait for, both are an exact 0.
    expect(await kpi("?periode=kemarin")).toMatchObject({ shipments: 0, estimated_margin_idr: 0, cash_profit_idr: 0 })
    // Known: quote back, COD credit reconciled and the counter paid. 147.089 − 144.589 + 3.000 = 5.500.
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET quote_snapshot_id = ? WHERE slug = ?", quote, s))
    await settleCod(t.vault, s, 147089)
    await post(`/shipments/${s}/payment`, t.cookie, { method: "qris" }, `cod-${s}`)
    expect(await kpi()).toMatchObject({ estimated_margin_idr: first.estimated_margin_idr, cash_profit_idr: 5500 })
  })

  it("MONEY-06: a returned, lost or cancelled COD parcel leaves `belum direkonsiliasi` for its own count; a COD credit still counts as realised", async () => {
    const t = await checkoutGerai("dasborretur")
    const s = await readyInv(t, { mode: "sender_bears_fee", codGoodsIdr: 150000 })
    await post(`/shipments/${s}/dispatch`, t.cookie, {})
    await post(`/shipments/${s}/payment`, t.cookie, { method: "qris" }, `cod-${s}`)
    const at = async (status: string) => {
      await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET status = ? WHERE slug = ?", status, s))
      const k = ((await (await dash(t.cookie)).json()) as { data: Owner }).data.data.kpi
      return [k.cashProfitPending, k.cashProfitReturned, k.cash_profit_idr]
    }
    for (const status of ["rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender", "lost", "cancelled"]) expect(await at(status), status).toEqual([0, 1, null])
    expect(await at("delivered")).toEqual([1, 0, null])
    await settleCod(t.vault, s, 147089)
    expect(await at("rts_in_transit")).toEqual([0, 0, 5500])
    // A returned Non-COD parcel still waits for its shipping debit.
    const n = await readyInv(t)
    await post(`/shipments/${n}/payment`, t.cookie, { method: "qris" }, `non-${n}`)
    await post(`/shipments/${n}/dispatch`, t.cookie, {})
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET status = 'rts_in_transit' WHERE slug = ?", n))
    expect(await at("rts_in_transit")).toEqual([1, 0, 5500])
  })

  it("period params: custom range, invalid → Indonesian 422, today in hourly buckets", async () => {
    const t = await checkoutGerai("dasborperiode")
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
    const custom = ((await (await dash(t.cookie, `?dari=${today}&sampai=${today}`)).json()) as { data: Owner }).data
    expect(custom.period).toMatchObject({ preset: null, from: today, to: today, days: 1 })
    const bad = await dash(t.cookie, "?dari=2020-01-01&sampai=2026-01-01")
    expect(bad.status).toBe(422)
    expect(((await bad.json()) as { error: { message: string } }).error.message).toBe("Maksimal 180 hari")
    const future = await dash(t.cookie, "?dari=2099-01-01&sampai=2099-01-02")
    expect(future.status).toBe(422)
    const h = ((await (await dash(t.cookie, "?periode=hari-ini")).json()) as { data: Owner }).data
    expect(h.data.chart).toHaveLength(24)
  })

  it("Kasir home: counter tasks only, no money or balance keys", async () => {
    const t = await checkoutGerai("dasborkasir")
    const k = await appUser("kasir.dasbor@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const s = await readyInv(t)
    await post(`/shipments/${s}/dispatch`, t.cookie, {})
    await post("/shift/open", k.cookie, { openingFloatIdr: 100000 }, crypto.randomUUID())
    const body = (await (await dash(k.cookie)).json()) as { data: { kind: string; data: Record<string, unknown> } }
    expect(body.data.kind).toBe("counter")
    expect(body.data.data).toMatchObject({ today: { shipments: 1, unpaid: 1 }, actions: { unpaid: 1 } })
    expect((body.data.data.shift as { id: string } | null)?.id).toBeTruthy()
    const text = JSON.stringify(body)
    expect(text).not.toMatch(/_idr|kpi|margin|balance/)
    expect(ownerOnlyKeysIn(body)).toEqual([])
  })

  it("first-shipment card: owner only, until the first resi ever; unknown vs empty balance; KYC as information", async () => {
    type First = { data: { firstShipment?: { steps: Array<{ id: string; done: boolean | null }>; kycStatus: string | null } | null } }
    const t = await checkoutGerai("dasborpertama")
    const first = async (q = "") => ((await (await dash(t.cookie, q)).json()) as First).data.firstShipment
    const saldo = async () => (await first())!.steps.find((x) => x.id === "saldo")!.done
    const setBalance = (b: number | null) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE mengantar_connections SET synced_balance_idr = ?", b))
    await setBalance(null)
    expect(await first()).toMatchObject({ steps: [{ id: "mengantar", done: true }, { id: "profil", done: true }, { id: "saldo", done: null }, { id: "cetak", done: null }, { id: "kiriman", done: false }], kycStatus: null })
    await setBalance(0)
    expect(await saldo()).toBe(false)
    await setBalance(250_000)
    expect(await saldo()).toBe(true)
    await env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, external_user_id, seller_kyc_status, updated_at) VALUES (?1, 'sandbox', 'connected', ?1, 'unverified', ?2) ON CONFLICT(tenant_id) DO UPDATE SET onboarding_state = 'connected', seller_kyc_status = 'unverified'").bind(t.tenantId, Date.now()).run()
    expect((await first())!.kycStatus).toBe("unverified")

    // Kasir never receives the card (its balance step would tell whether the seller account is funded).
    const k = await appUser("kasir.pertama@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect(await (await dash(k.cookie)).text()).not.toMatch(/firstShipment|hasIssued|aldo|balance|kyc/i)

    // A draft does not end it; an issued resi does, for every period and also after it is cancelled.
    const s = await readyInv(t)
    expect(await first()).toBeTruthy()
    await post(`/shipments/${s}/dispatch`, t.cookie, {})
    expect(await first()).toBeUndefined()
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET dispatch_state = 'cancelled', issued_at = ? WHERE slug = ?", Date.now() - 90 * 86_400_000, s))
    expect(await first("?periode=hari-ini")).toBeUndefined()
  })

  it("daily stats: pushed through the outbox as absolute rows; an older version never overwrites a newer one", async () => {
    const t = await checkoutGerai("dasborstats")
    const s = await readyInv(t)
    await post(`/shipments/${s}/payment`, t.cookie, { method: "qris" }, `ds-${s}`)
    await post(`/shipments/${s}/dispatch`, t.cookie, {})
    const now = Date.now()
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE vault_timers SET due_at = 0 WHERE name = 'daily_stats'"))
    await t.vault.runTimers(now)
    const day = new Date(now + 7 * 3600_000).toISOString().slice(0, 10)
    const read = () => env.DB.prepare("SELECT shipments, counter_paid_idr, version FROM tenant_daily_stats WHERE tenant_id = ? AND day = ?").bind(t.tenantId, day).first<{ shipments: number; counter_paid_idr: number; version: number }>()
    // An alarm-driven flush may already be in flight (it returns that promise): flush until the row lands.
    let row = null as Awaited<ReturnType<typeof read>>
    for (let i = 0; i < 5 && !row; i++) {
      await t.vault.flushOutbox(Date.now() + 1000)
      row = await read()
    }
    expect(row).toMatchObject({ shipments: 1, counter_paid_idr: 15500 })
    // A stale (older version) delivery is ignored.
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("INSERT INTO outbox (topic, entity_key, version, payload_json, attempts, next_attempt_at, created_at) VALUES ('tenant_daily_stats', ?, 1, ?, 0, 0, 0)", day, JSON.stringify({ shipments: 99, cod_shipments: 0, counter_paid_idr: 0, cancelled: 0, updated_at: 1 })))
    await t.vault.flushOutbox(Date.now() + 2000)
    await t.vault.flushOutbox(Date.now() + 3000)
    const again = await env.DB.prepare("SELECT shipments FROM tenant_daily_stats WHERE tenant_id = ? AND day = ?").bind(t.tenantId, day).first<{ shipments: number }>()
    expect(again?.shipments).toBe(1)
    // An idle object sleeps: after the push and the flushes, `daily_stats` is not re-scheduled (no 5-minute loop).
    const timers = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ name: string }>("SELECT name FROM vault_timers WHERE name = 'daily_stats'").toArray())
    expect(timers).toEqual([])
  })
})
