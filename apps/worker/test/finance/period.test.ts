// TASK-1225 Keuangan: the period (WIB) on the profit summary and both lists, server pages, the owner CSV, and
// `Aktivitas Anggota` (who recorded payments, voids and cancellations). Owner only; NULL profit is never 0.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { resolvePreset, wibDay } from "@gx/domain/period"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { APP, OWNER_PASSWORD, appGet, appPost, seedConnected } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv, settleCod } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof seedConnected>>
type Paged<R> = { items: R[]; total: number; page: number; pageSize: number; totalPages: number }
const DAY = 86_400_000
const sql = <R>(t: Pick<T, "vault">, fn: (s: SqlStorage) => R) => runInDurableObject(t.vault, (_i, st) => fn(st.storage.sql))
const data = async <R>(res: Response) => ((await res.json()) as { data: R }).data
const rows = async <R = Record<string, unknown>>(t: T, kind: string, q: string) => data<Paged<R>>(await appGet(`/finance/rows?kind=${kind}&${q}`, t.cookie))
const csvLines = async (res: Response) => (await res.text()).replace(/^\uFEFF/, "").trimEnd().split("\r\n")

async function member(t: T, email: string, name: string, role: "cashier" | "gerai_admin" = "cashier") {
  const k = await appUser(email)
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, k.id),
    env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, ?, 'active', ?)").bind(t.tenantId, k.id, role, Date.now()),
    env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
  ])
  return k
}
const mutation = (s: SqlStorage, id: string, at: number | null, o: { amount?: number | null; balance?: number | null; inv?: string; seen?: number } = {}) =>
  s.exec(
    "INSERT INTO mengantar_invoice_mirror (invoice_id, inv_number, type, status, amount_idr, total_idr, balance_amount_idr, provider_created_at, raw_json, link_state, first_seen_at, last_seen_at) VALUES (?, ?, 'typePayment', 'statusCleared', ?, ?, ?, ?, '{}', 'linked', ?, ?)",
    id, o.inv ?? id, o.amount === undefined ? -1000 : o.amount, o.amount === undefined ? -1000 : o.amount, o.balance === undefined ? 5000 : o.balance, at, o.seen ?? 1, o.seen ?? 1,
  )
/** One issued Non-COD INV without a quote: `cost` null = not reconciled, so Laba Kas is unknown. */
const issued = (s: SqlStorage, tenantId: string, slug: string, at: number, o: { due?: number; cost?: number | null; by?: string; state?: string; channel?: string } = {}) =>
  s.exec(
    `INSERT INTO shipments (tenant_id, slug, courier_code, status, dispatch_state, cod_fee_mode, counter_payment_status, counter_due_idr, provider_reconciled_cost_idr, created_by_user_id, entry_channel, issued_at, index_version, created_at, updated_at)
     VALUES (?, ?, 'JT', 'ready_for_pickup', ?, 'none', 'paid', ?, ?, ?, ?, ?, 1, ?, ?)`,
    tenantId, slug, o.state ?? "issued", o.due ?? 20000, o.cost ?? null, o.by ?? "system", o.channel ?? "counter_pos", at, at, at,
  )

describe("Keuangan period, pages and CSV", () => {
  it("Kasir gets 403 on every new route; an unknown kind and a bad period are refused", async () => {
    const t = await seedConnected("uangkasir")
    const k = await member(t, "kasir.uang@contoh.test", "Kasir Contoh")
    for (const p of ["/finance/rows?kind=mutasi", "/finance/rows?kind=laba", "/finance-export.csv?kind=mutasi", "/finance-export.csv?kind=laba", "/finance/activity", "/finance/access-log", "/finance/payable"]) {
      expect((await appGet(p, k.cookie)).status, p).toBe(403)
      expect((await appGet(p, t.cookie)).status, p).toBe(200)
    }
    expect((await appGet("/finance/rows?kind=lain", t.cookie)).status).toBe(422)
    expect((await appGet("/finance-export.csv", t.cookie)).status).toBe(422)
    expect((await appGet("/finance?dari=2026-02-30&sampai=2026-03-01", t.cookie)).status).toBe(422)
  })

  it("the period uses WIB calendar days on both edges, for the summary, the lists and the CSV", async () => {
    const t = await seedConnected("uangwib")
    // 1 Oct 2026 00:00 WIB = 30 Sep 17:00 UTC; the month ends before 1 Nov 00:00 WIB.
    const from = Date.UTC(2026, 8, 30, 17)
    const to = Date.UTC(2026, 9, 31, 17)
    await sql(t, (s) => {
      for (const [id, at] of [["sebelum", from - 1], ["awal", from], ["akhir", to - 1], ["sesudah", to]] as const) mutation(s, id, at)
      for (const [slug, at, cost] of [["aaaaaa2", from - 1, 1], ["aaaaaa3", from, 12000], ["aaaaaa4", to - 1, 15000], ["aaaaaa5", to, 1]] as const) issued(s, t.tenantId, slug, at, { cost })
    })
    const q = "dari=2026-10-01&sampai=2026-10-31"
    expect((await rows<{ invoice_id: string }>(t, "mutasi", q)).items.map((r) => r.invoice_id)).toEqual(["akhir", "awal"])
    expect((await rows<{ slug: string }>(t, "laba", q)).items.map((r) => r.slug)).toEqual(["aaaaaa4", "aaaaaa3"])
    const f = await data<{ summary: { cash_profit_idr: number } }>(await appGet(`/finance?${q}`, t.cookie))
    expect(f.summary.cash_profit_idr).toBe(8000 + 5000)
    const csv = await csvLines(await appGet(`/finance-export.csv?kind=laba&${q}`, t.cookie))
    expect(csv.slice(1).map((l) => l.split(",").slice(0, 2))).toEqual([["INV AAAAAA4", "2026-10-31 23:59"], ["INV AAAAAA3", "2026-10-01 00:00"]])
  })

  it("a mutation without a Mengantar date is kept in the period it was first synced, with an empty time", async () => {
    const t = await seedConnected("uangtanpatgl")
    await sql(t, (s) => {
      mutation(s, "tanpa", null, { seen: Date.UTC(2026, 9, 10) })
      mutation(s, "ada", Date.UTC(2026, 9, 9))
    })
    expect((await rows<{ invoice_id: string; provider_created_at: number | null }>(t, "mutasi", "dari=2026-10-01&sampai=2026-10-31")).items.map((r) => [r.invoice_id, r.provider_created_at])).toEqual([["tanpa", null], ["ada", Date.UTC(2026, 9, 9)]])
    expect((await rows(t, "mutasi", "dari=2026-11-01&sampai=2026-11-30")).total).toBe(0)
  })

  it("pages have no gap and no repeat, also when many rows share one timestamp", async () => {
    const t = await seedConnected("uanghal")
    const at = Date.UTC(2026, 9, 15)
    const id = (i: number) => `m${String(i).padStart(3, "0")}`
    const slug = (i: number) => `bbbbb${"23456789"[Math.floor(i / 8)]}${"23456789"[i % 8]}`
    await sql(t, (s) => {
      // Inserted in a mixed order, so storage order cannot stand in for the sort.
      for (let i = 0; i < 45; i++) {
        const k = (i * 7) % 45
        mutation(s, id(k), at)
        issued(s, t.tenantId, slug(k), at)
      }
    })
    for (const [kind, key] of [["mutasi", "invoice_id"], ["laba", "slug"]] as const) {
      const seen: unknown[] = []
      for (const page of [1, 2, 3]) {
        const p = await rows(t, kind, `dari=2026-10-01&sampai=2026-10-31&page=${page}`)
        expect(p).toMatchObject({ total: 45, page, pageSize: 20, totalPages: 3 })
        seen.push(...p.items.map((r) => r[key]))
      }
      expect(seen).toHaveLength(45)
      expect(new Set(seen).size).toBe(45)
      expect(seen).toEqual([...seen].sort().reverse())
      // A page past the end answers the last page, never an empty one.
      expect(await rows(t, kind, "dari=2026-10-01&sampai=2026-10-31&page=99")).toMatchObject({ page: 3 })
    }
  })

  it("CSV: formula guard, unknown money stays empty (never 0), Estimasi and Laba Kas are separate columns", async () => {
    const t = await seedConnected("uangcsv")
    const at = Date.UTC(2026, 9, 15, 3)
    await sql(t, (s) => {
      mutation(s, "x1", at, { inv: '=HYPERLINK("x")', amount: null, balance: null })
      mutation(s, "x2", at - 1000, { inv: "@SUM(1)", amount: -7000, balance: 0 })
      issued(s, t.tenantId, "ccccccc", at, { cost: null })
      issued(s, t.tenantId, "ccccccd", at - 1000, { cost: 20000 })
    })
    const q = "dari=2026-10-15&sampai=2026-10-15"
    const res = await appGet(`/finance-export.csv?kind=mutasi&${q}`, t.cookie)
    expect(res.headers.get("content-type")).toContain("text/csv")
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-truncated")).toBe("false")
    const m = await csvLines(res)
    expect(m[0]).toBe("Waktu (WIB),Jenis,Referensi,INV,Status,Pencocokan,Jumlah,Saldo,Jumlah Selesai")
    expect(m[1]).toBe(`2026-10-15 10:00,Pembayaran,"'=HYPERLINK(""x"")",,Selesai,Cocok,,,`)
    expect(m[2]).toBe("2026-10-15 09:59,Pembayaran,'@SUM(1),,Selesai,Cocok,-7000,0,-7000")
    const p = await csvLines(await appGet(`/finance-export.csv?kind=laba&${q}`, t.cookie))
    expect(p[0]).toBe("INV,Terbit (WIB),Estimasi Laba,Laba Kas,Status Laba Kas,Catatan")
    expect(p[1]).toBe("INV CCCCCCC,2026-10-15 10:00,,,Menunggu,")
    expect(p[2]).toBe("INV CCCCCCD,2026-10-15 09:59,,0,Cocok dengan Mengantar,")
    // The list says the same: unknown is null, a real zero is 0.
    expect((await rows<{ cash_profit_idr: number | null }>(t, "laba", q)).items.map((r) => r.cash_profit_idr)).toEqual([null, 0])
  })

  it("MONEY-06: the list and the CSV say that the COD of a returned or lost parcel does not come, and only then", async () => {
    const t = await seedConnected("uangretur")
    const at = Date.UTC(2026, 9, 15, 3)
    await sql(t, (s) => {
      const rowsIn: Array<[string, string, string, number | null, string]> = [
        ["gggggg2", "cod_all_in", "rts_returned_to_sender", null, "paid"],
        ["gggggg3", "cod_all_in", "lost", null, "not_required"],
        ["gggggg4", "cod_all_in", "delivered", null, "paid"],
        ["gggggg5", "none", "rts_in_transit", null, "paid"],
        // The credit came; Laba Kas waits for the counter payment only.
        ["gggggg6", "cod_all_in", "rts_in_transit", 90000, "unpaid"],
      ]
      rowsIn.forEach(([slug, mode, status, credit, paid], i) => {
        issued(s, t.tenantId, slug, at - i * 1000)
        s.exec("UPDATE shipments SET cod_fee_mode = ?, status = ?, reconciled_provider_cod_credit_idr = ?, counter_payment_status = ? WHERE slug = ?", mode, status, credit, paid, slug)
      })
    })
    const q = "dari=2026-10-15&sampai=2026-10-15"
    const says = ["Retur, COD tidak cair", "Hilang, COD tidak cair", null, null, null]
    expect((await rows<{ cod_lost_label: string | null }>(t, "laba", q)).items.map((r) => r.cod_lost_label)).toEqual(says)
    const csv = await csvLines(await appGet(`/finance-export.csv?kind=laba&${q}`, t.cookie))
    expect(csv[1]).toBe('INV GGGGGG2,2026-10-15 10:00,,,"Retur, COD tidak cair",')
    expect(csv[2]).toContain('"Hilang, COD tidak cair"')
    for (const l of csv.slice(3)) expect(l).toContain(",Menunggu,")
  })

  it("one month added up by hand gives the same figures on the page, the list, the CSV, Beranda and API v1", async () => {
    const t = await seedConnected("uangtangan")
    const at = Date.now() - 10 * DAY
    // slug, mode, status, counter paid, due, packing, service, promo, debit, extra debit, COD credit, payable, paid out, margin → Laba Kas
    type Inv = [string, string, string, string, number, number, number, number, number | null, number | null, number | null, number, number, number | null, number | null]
    const invs: Inv[] = [
      ["jjjjjj2", "none", "delivered", "paid", 20_000, 0, 0, 0, 15_500, null, null, 0, 0, 4_500, 4_500],
      ["jjjjjj3", "none", "rts_in_transit", "paid", 20_000, 0, 0, 0, null, null, null, 0, 0, 4_500, null],
      ["jjjjjj4", "none", "delivered", "unpaid", 20_000, 0, 0, 0, 15_500, null, null, 0, 0, 4_500, null],
      ["jjjjjj5", "none", "delivered", "paid", 15_500, 0, 0, 0, 15_500, null, null, 0, 0, 0, 0],
      ["jjjjjj6", "cod_all_in", "delivered", "paid", 0, 2_000, 1_000, 500, null, null, 80_000, 77_000, 30_000, 5_500, 5_500],
      ["jjjjjj7", "cod_all_in", "delivered", "not_required", 0, 0, 0, 0, null, null, null, 50_000, 0, null, null],
      ["jjjjjj8", "cod_all_in", "rts_returned_to_sender", "not_required", 0, 0, 0, 0, null, 9_000, null, 60_000, 0, 3_000, -9_000],
      ["jjjjjj9", "cod_all_in", "lost", "paid", 0, 0, 0, 0, null, null, 40_000, 38_000, 0, 2_000, 2_000],
      ["jjjjjja", "cod_all_in", "rts_returned_to_sender", "paid", 0, 0, 0, 0, null, null, null, 60_000, 0, null, null],
      ["jjjjjjb", "cod_all_in", "lost", "paid", 0, 2_000, 0, 0, null, null, null, 60_000, 50_000, null, -48_000],
    ]
    await sql(t, (s) => {
      s.exec("UPDATE mengantar_connections SET synced_balance_idr = 200000")
      invs.forEach(([slug, mode, status, paid, due, k, sv, v, debit, extra, credit, payable, out, margin], i) => {
        issued(s, t.tenantId, slug, at - i * 1000)
        s.exec(
          `UPDATE shipments SET cod_fee_mode = ?, status = ?, counter_payment_status = ?, counter_due_idr = ?, packing_addon_idr = ?, counter_service_fee_idr = ?, promo_discount_idr = ?, provider_reconciled_cost_idr = ?,
             reconciled_extra_adjustment_idr = ?, reconciled_provider_cod_credit_idr = ?, sender_cod_payable_idr = ?, sender_cod_paid_idr = ?, publish_shipping_idr = 20000, expected_provider_cod_credit_idr = 45000 WHERE slug = ?`,
          mode, status, paid, due, k, sv, v, debit, extra, credit, payable, out, slug,
        )
        if (margin === null) return
        s.exec(
          `INSERT INTO quote_snapshots (id, tenant_id, shipment_slug, origin_area_id, destination_area_id, cod_fee_mode, actual_weight_gram, volumetric_divisor, billable_weight_gram, provider_weight_kg_text, courier_code, service_code, service_class, publish_shipping_idr, provider_net_shipping_idr,
             effective_gerai_cost_idr, cod_fee_idr, cod_goods_amount_idr, cod_collection_total_idr, counter_due_idr, sender_cod_payable_idr, expected_provider_cod_credit_idr, estimated_margin_idr, quoted_at, expires_at)
           VALUES ('q' || ?1, ?2, ?1, 'a', 'b', ?3, 1000, 6000, 1000, '1', 'JT', 'JT', 'regular', 20000, 15500, 15500, 0, 0, 0, 0, 0, 0, ?4, 1, 1)`,
          slug, t.tenantId, mode, margin,
        )
        s.exec("UPDATE shipments SET quote_snapshot_id = 'q' || ?1 WHERE slug = ?1", slug)
      })
    })
    const f = await data<{ summary: Record<string, unknown>; reserve: unknown[] }>(await appGet("/finance", t.cookie))
    // Margin 4.500 x 3 + 0 + 5.500 + 3.000 + 2.000; Laba Kas 4.500 + 0 + 5.500 + 2.000 - 9.000 return debit, and
    // 2.000 packing - 50.000 COD paid to the sender early for a parcel that was then lost.
    // Owed: 77.000 - 30.000 + 50.000 + 38.000. Reserve: the Non-COD return, 20.000 + 15.500, and the returned COD without a debit, 20.000.
    const month = { estimated_margin_idr: 24_000, cash_profit_idr: -45_000 }
    const now = { balance: 200_000, reserve: 55_500, safeBalance: 144_500, payableToSenders: 135_000, codWaiting: { count: 1, amount: 45_000 } }
    expect(f.summary).toMatchObject({ ...month, ...now })
    const list = await rows<{ slug: string; estimated_margin_idr: number | null; cash_profit_idr: number | null; cod_lost_label: string | null; deductions: string[] }>(t, "laba", "")
    expect(list.items.map((r) => [r.slug, r.estimated_margin_idr, r.cash_profit_idr])).toEqual(invs.map((i) => [i[0], i[13], i[14]]))
    expect(list.items.filter((r) => r.cod_lost_label).map((r) => r.slug)).toEqual(["jjjjjja"])
    // The payout before a COD that did come (jjjjjj6) is no loss, so only the lost parcel names one.
    const notes = Object.fromEntries(list.items.filter((r) => r.deductions.length).map((r) => [r.slug, r.deductions]))
    expect(notes).toEqual({ jjjjjj8: ["Dikurangi ongkir retur Rp 9.000"], jjjjjjb: ["COD sudah dibayar ke pengirim Rp 50.000"] })
    const csv = (await csvLines(await appGet("/finance-export.csv?kind=laba", t.cookie))).slice(1).map((l) => l.replace(/"([^"]*)"/g, (_m, x: string) => x.replaceAll(",", ";")).split(","))
    expect(csv.at(-1)!.at(-1)).toBe("COD sudah dibayar ke pengirim Rp 50.000")
    expect(csv.map((l) => [l[0], l[2], l[3], l[4]])).toEqual(
      invs.map((i) => [`INV ${i[0].toUpperCase()}`, i[13] === null ? "" : String(i[13]), i[14] === null ? "" : String(i[14]), i[14] !== null ? "Cocok dengan Mengantar" : i[0] === "jjjjjja" ? "Retur; COD tidak cair" : "Menunggu"]),
    )
    const dash = await data<{ data: { kpi: Record<string, unknown> } }>(await appGet("/dashboard?periode=30d", t.cookie))
    // Waiting: the Non-COD return and the delivered COD without a credit. The unpaid INV is in `Belum dibayar`, not here.
    expect(dash.data.kpi).toMatchObject({ ...month, cashProfitPending: 2, cashProfitReturned: 1, unpaidCount: 1, balance: { synced_balance_idr: 200_000, reserve_idr: 55_500, safe_balance_idr: 144_500 } })
    const k = await data<{ token: string }>(await appPost("/api-keys", t.cookie, { password: OWNER_PASSWORD, name: "Laporan", scopes: ["finance:read"] }))
    const v1 = await data<{ summary: unknown }>(await exports.default.fetch(`${APP}/api/v1/finance/summary`, { headers: { authorization: `Bearer ${k.token}` } }))
    expect(v1.summary).toMatchObject({ ...month, ...now })
  })

  it("summary sums stay unknown (null) until a row is known; an empty period is an exact 0", async () => {
    const t = await seedConnected("uangnull")
    const now = Date.now()
    await sql(t, (s) => {
      // Issued and paid, no quote and not reconciled: neither profit is known yet.
      issued(s, t.tenantId, "nnnnnna", now - DAY)
      // Waiting for Mengantar balance with no known net cost.
      issued(s, t.tenantId, "nnnnnnb", now - DAY, { state: "provider_unpaid_hold" })
      s.exec("UPDATE shipments SET issued_at = NULL, insurance_fee_idr = 500 WHERE slug = 'nnnnnnb'")
    })
    type S = { estimated_margin_idr: number | null; cash_profit_idr: number | null; unpaidHold: { count: number; amount: number | null } }
    const own = async (q = "") => (await data<{ summary: S }>(await appGet(`/finance${q}`, t.cookie))).summary
    expect(await own()).toMatchObject({ estimated_margin_idr: null, cash_profit_idr: null, unpaidHold: { count: 1, amount: null } })
    const k = await data<{ token: string }>(await appPost("/api-keys", t.cookie, { password: OWNER_PASSWORD, name: "Laporan", scopes: ["finance:read"] }))
    const v1 = async () => (await data<{ summary: S }>(await exports.default.fetch(`${APP}/api/v1/finance/summary`, { headers: { authorization: `Bearer ${k.token}` } }))).summary
    // API v1 (and MCP, which passes it through) keeps its integer contract: an unknown profit answers 0 there, and the
    // held amount is the sum it always was (an unknown net cost counts as 0, its insurance still counts).
    expect(await v1()).toMatchObject({ estimated_margin_idr: 0, cash_profit_idr: 0, unpaidHold: { count: 1, amount: 500 } })
    // No INV issued in the period: nothing to wait for, so both are exactly 0.
    expect(await own(`?dari=${wibDay(now - 100 * DAY)}&sampai=${wibDay(now - 50 * DAY)}`)).toMatchObject({ estimated_margin_idr: 0, cash_profit_idr: 0 })
    // One held INV with a known cost does not make the total known; both known do. Insurance 500 counts once.
    await sql(t, (s) => {
      issued(s, t.tenantId, "nnnnnnc", now - DAY, { state: "provider_unpaid_hold" })
      s.exec("UPDATE shipments SET issued_at = NULL, gerai_shipping_cost_idr = 12000 WHERE slug = 'nnnnnnc'")
    })
    expect((await own()).unpaidHold).toEqual({ count: 2, amount: null })
    // Partly known: the page shows no amount; API v1 answers 12,000 + (unknown as 0 + 500), as before.
    expect((await v1()).unpaidHold).toEqual({ count: 2, amount: 12_500 })
    // The partial sum never leaves through the app route.
    expect(JSON.stringify(await data<unknown>(await appGet("/finance", t.cookie)))).not.toMatch(/[Pp]artial|:12500[,}]/)
    await sql(t, (s) => s.exec("UPDATE shipments SET gerai_shipping_cost_idr = 9000 WHERE slug = 'nnnnnnb'"))
    expect((await own()).unpaidHold).toEqual({ count: 2, amount: 21_500 })
    expect((await v1()).unpaidHold).toEqual({ count: 2, amount: 21_500 })
    // Reconciled: Laba Kas becomes a number; the margin of an INV without a quote stays unknown.
    await sql(t, (s) => s.exec("UPDATE shipments SET provider_reconciled_cost_idr = 15000 WHERE slug = 'nnnnnna'"))
    expect(await own()).toMatchObject({ estimated_margin_idr: null, cash_profit_idr: 5000 })
  })

  it("CSV stops at 5,000 rows and says so in the header and the file name", async () => {
    const t = await seedConnected("uangpotong")
    await sql(t, (s) => s.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5001) INSERT INTO mengantar_invoice_mirror (invoice_id, type, provider_created_at, raw_json, link_state, first_seen_at, last_seen_at) SELECT 'p' || i, 'typePayment', ? + i, '{}', 'linked', 1, 1 FROM n", Date.UTC(2026, 9, 15)))
    const res = await appGet("/finance-export.csv?kind=mutasi&dari=2026-10-01&sampai=2026-10-31", t.cookie)
    expect([res.headers.get("x-rows"), res.headers.get("x-truncated")]).toEqual(["5000", "true"])
    expect(res.headers.get("content-disposition")).toContain("terpotong")
    expect(await csvLines(res)).toHaveLength(5001)
  })

  it("without a period everything is the last 30 days; API v1 keeps its summary whatever the query says", async () => {
    const t = await seedConnected("uangbawaan")
    const now = Date.now()
    const month = resolvePreset("30d", now)
    await sql(t, (s) => {
      issued(s, t.tenantId, "ddddddd", now - DAY, { cost: 15000 })
      issued(s, t.tenantId, "ddddddf", month.fromMs - 1, { cost: 1 })
      mutation(s, "baru", now - DAY)
      mutation(s, "lama", month.fromMs - 1)
    })
    expect((await rows(t, "mutasi", "")).total).toBe(1)
    const own = await data<{ summary: Record<string, unknown> }>(await appGet("/finance", t.cookie))
    expect(own.summary.cash_profit_idr).toBe(5000)
    const k = await data<{ token: string }>(await appPost("/api-keys", t.cookie, { password: OWNER_PASSWORD, name: "Laporan", scopes: ["finance:read"] }))
    const v1 = async (q = "") => data<unknown>(await exports.default.fetch(`${APP}/api/v1/finance/summary${q}`, { headers: { authorization: `Bearer ${k.token}` } }))
    const expected = {
      summary: { balance: null, safeBalance: null, reserve: 0, codWaiting: { count: 0, amount: 0 }, counterToday: { tunai: 0, qris: 0, transfer: 0 }, unpaidHold: { count: 0, amount: 0 }, payableToSenders: 0, estimated_margin_idr: 0, cash_profit_idr: 5000, profit_period: { from: month.from, to: month.to, days: 30 }, lastSync: { at: null, status: null, error: null } },
      discrepancies: 0,
    }
    expect(await v1()).toEqual(expected)
    expect(await v1(`?dari=${wibDay(now - 100 * DAY)}&sampai=${wibDay(now - 50 * DAY)}`)).toEqual(expected)
  })

  it("current-state figures ignore the period", async () => {
    const t = await seedConnected("uangkini")
    await sql(t, (s) => {
      s.exec("UPDATE mengantar_connections SET synced_balance_idr = 90000")
      s.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, created_at) VALUES ('d1', 'i1', 'unmatched', '', ?)", Date.now())
    })
    const f = await data<{ summary: { balance: number }; discrepancies: unknown[] }>(await appGet("/finance?dari=2026-01-01&sampai=2026-01-31", t.cookie))
    expect(f.summary.balance).toBe(90000)
    expect(f.discrepancies).toHaveLength(1)
  })
})

describe("Selisih", () => {
  it("the owner closes several with one reason, one audit row each; Kasir, another gerai's, closed and unknown ids change nothing", async () => {
    const t = await seedConnected("selisihbanyak")
    const other = await seedConnected("selisihlain")
    const k = await member(t, "kasir.selisih@contoh.test", "Kasir Contoh")
    const add = (g: T, ids: string[]) => sql(g, (s) => { for (const id of ids) s.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, created_at) VALUES (?1, ?1, 'unmatched', '', 1)", id) })
    await add(t, ["s1", "s2", "s3", "s4"])
    await add(other, ["x1"])
    const open = (g: T) => sql(g, (s) => s.exec<{ id: string }>("SELECT id FROM finance_discrepancies WHERE resolved_at IS NULL ORDER BY id").toArray().map((r) => r.id))
    const close = (b: unknown, cookie = t.cookie) => appPost("/finance/discrepancies/resolve", cookie, b)
    const closeOne = (id: string) => appPost(`/finance/discrepancies/${id}/resolve`, t.cookie, { reason: "Sudah ditanyakan ke CS" })
    const reason = "Sudah dicek di Mengantar"

    expect((await close({ ids: ["s1"], reason }, k.cookie)).status).toBe(403)
    for (const ids of [undefined, "s1", [], [1], Array.from({ length: 101 }, (_, i) => `s${i}`)]) expect((await close({ ids, reason })).status, JSON.stringify(ids)).toBe(422)
    for (const short of [undefined, " abcd ", "a".repeat(201)]) expect((await close({ ids: ["s1"], reason: short })).status, short).toBe(422)
    expect((await close({ ids: ["x1", "tidak-ada"], reason })).status).toBe(404)
    expect(await open(t)).toEqual(["s1", "s2", "s3", "s4"])

    const one = await closeOne("s1")
    expect([one.status, await data(one)]).toEqual([200, { resolved: true }])
    const many = await close({ ids: ["s1", "s2", "s2", "s3", "x1"], reason: ` ${reason} ` })
    expect([many.status, await data(many)]).toEqual([200, { resolved: 2 }])
    expect([await open(t), await open(other)]).toEqual([["s4"], ["x1"]])
    // Closed already: neither route writes again.
    expect([(await closeOne("s2")).status, (await close({ ids: ["s1", "s2", "s3"], reason })).status]).toEqual([404, 404])
    const audit = await sql(t, (s) => s.exec<{ actor_id: string; metadata_json: string }>("SELECT actor_id, metadata_json FROM audit_logs WHERE action = 'finance.discrepancy_resolve'").toArray())
    expect(audit.map((r) => [r.actor_id, JSON.parse(r.metadata_json)]).sort((a, b) => a[1].id.localeCompare(b[1].id))).toEqual([
      [t.userId, { id: "s1", reason: "Sudah ditanyakan ke CS" }],
      [t.userId, { id: "s2", reason }],
      [t.userId, { id: "s3", reason }],
    ])
    expect(await sql(other, (s) => s.exec("SELECT 1 AS n FROM audit_logs WHERE action = 'finance.discrepancy_resolve'").toArray())).toEqual([])
  })
})

type Activity = {
  people: Array<{ key: string; name: string; role: string | null; inv: number; cancelled: number; paid: Record<"tunai" | "qris" | "transfer" | "deposit", { count: number; idr: number }>; voids: { count: number; idr: number }; payouts: { count: number; idr: number }; payoutVoids: { count: number; idr: number } }>
  voids: Paged<{ id: string; kind: string; slug: string; at: number; name: string; amount_idr: number | null; method: string | null; reason: string | null }>
}
const activity = async (t: T, q = "") => data<Activity>(await appGet(`/finance/activity?${q}`, t.cookie))

describe("Aktivitas Anggota", () => {
  it("an INV, its payment, void and cancellation belong to the person who did each one", async () => {
    const t = await checkoutGerai("aktivitas")
    const k = await member(t, "kasir.aktif@contoh.test", "Dewi Contoh")
    // Same steps as the counter: the Kasir freezes and fills the parties, takes cash; the owner voids and cancels.
    const slug = await readyInv({ ...t, cookie: k.cookie })
    const due = 15500
    expect((await post(`/shipments/${slug}/payment`, k.cookie, { method: "tunai", cashReceivedIdr: 20000 }, `a-${slug}`)).status).toBe(200)
    // Paid and not issued yet is a created INV; the untouched draft beside it is not.
    await readyInv({ ...t, cookie: k.cookie })
    expect((await activity(t)).people).toMatchObject([{ key: k.id, inv: 1, paid: { tunai: { count: 1, idr: due } } }])
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { op: "void_payment", reason: "Salah cara bayar" }, `v-${slug}`)).status).toBe(200)
    // Voided and waiting for another payment method: the INV was still created, so the count does not drop back.
    expect((await activity(t)).people.find((p) => p.key === k.id)).toMatchObject({ inv: 1, paid: { tunai: { count: 1, idr: due } } })
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "Pelanggan batal kirim" })).status).toBe(200)
    const a = await activity(t)
    const zero = { count: 0, idr: 0 }
    expect(a.people).toEqual([
      { key: k.id, name: "Dewi Contoh", role: "cashier", inv: 1, cancelled: 0, paid: { tunai: { count: 1, idr: due }, qris: zero, transfer: zero, deposit: zero }, voids: zero, payouts: zero, payoutVoids: zero },
      { key: t.userId, name: "Pemilik", role: "gerai_admin", inv: 0, cancelled: 1, paid: { tunai: zero, qris: zero, transfer: zero, deposit: zero }, voids: { count: 1, idr: due }, payouts: zero, payoutVoids: zero },
    ])
    expect(a.voids.items.map(({ kind, slug: s, name, amount_idr, method, reason }) => ({ kind, s, name, amount_idr, method, reason }))).toEqual([
      { kind: "cancel", s: slug, name: "Pemilik", amount_idr: null, method: null, reason: "Pelanggan batal kirim" },
      { kind: "void_payment", s: slug, name: "Pemilik", amount_idr: due, method: "tunai", reason: "Salah cara bayar" },
    ])
    // Attribution of the row does not change the API-key audit trail (spec 08 §5).
    expect(await sql(t, (s) => s.exec("SELECT 1 FROM audit_logs WHERE action = 'shipment.draft_create'").toArray())).toEqual([])
  })

  it("former members, API and unrecorded actors are never credited to a person, nor named", async () => {
    const t = await seedConnected("aktivitaslama")
    const other = await seedConnected("aktivitaslain")
    const a = await member(t, "lama.a@contoh.test", "Nama Rahasia A")
    const b = await member(t, "lama.b@contoh.test", "Nama Rahasia B")
    await env.DB.prepare("UPDATE tenant_members SET status = 'revoked', revoked_at = 1 WHERE tenant_id = ? AND user_id IN (?, ?)").bind(t.tenantId, a.id, b.id).run()
    const now = Date.now()
    await sql(t, (s) => {
      issued(s, t.tenantId, "eeeeee2", now, { by: a.id })
      issued(s, t.tenantId, "eeeeee3", now, { by: b.id })
      issued(s, t.tenantId, "eeeeee4", now, { by: "apikey:k1" })
      issued(s, t.tenantId, "eeeeee5", now, { by: "mcp:k1" })
      // Drafted by API, first opened at the counter by the owner: still the API's INV.
      issued(s, t.tenantId, "eeeeee6", now, { by: t.userId, channel: "api_mcp" })
      issued(s, t.tenantId, "eeeeee7", now, { by: "system" })
      // A user of another gerai is not a member here: no name from that gerai.
      issued(s, t.tenantId, "eeeeee8", now, { by: other.userId })
      issued(s, t.tenantId, "eeeeee9", now, { by: t.userId, state: "draft" })
      s.exec("UPDATE shipments SET counter_payment_status = 'unpaid' WHERE slug = 'eeeeee9'")
    })
    const r = await activity(t)
    expect(r.people.map((p) => [p.key, p.name, p.inv])).toEqual([["former", "Anggota lama", 3], ["api", "API", 3], ["system", "Tidak tercatat", 1]])
    expect(JSON.stringify(r)).not.toContain("Rahasia")
  })

  it("follows the period in WIB and pages voids without gaps or repeats", async () => {
    const t = await seedConnected("aktivitashal")
    const from = Date.UTC(2026, 8, 30, 17)
    const receipt = (s: SqlStorage, id: string, event: string, at: number) =>
      s.exec("INSERT INTO counter_receipts (id, tenant_id, shipment_slug, event, direction, amount_idr, method, actor_user_id, reason, idempotency_key, created_at) VALUES (?, ?, 'fffffff', ?, 'in', 1000, 'qris', ?, 'Alasan contoh', ?, ?)", id, t.tenantId, event, t.userId, id, at)
    await sql(t, (s) => {
      receipt(s, "b0", "mark_paid", from - 1)
      receipt(s, "b1", "mark_paid", from)
      receipt(s, "payout", "sender_cod_payout", from)
      for (let i = 0; i < 25; i++) receipt(s, `v${String((i * 7) % 25).padStart(2, "0")}`, "void_payment", from + 5)
    })
    const q = "dari=2026-10-01&sampai=2026-10-31"
    const p1 = await activity(t, `${q}&page=1`)
    const p2 = await activity(t, `${q}&page=2`)
    expect(p1.people).toMatchObject([{ key: t.userId, paid: { qris: { count: 1, idr: 1000 } }, voids: { count: 25, idr: 25000 } }])
    expect(p1.voids).toMatchObject({ total: 25, totalPages: 2 })
    expect(new Set([...p1.voids.items, ...p2.voids.items].map((v) => v.id)).size).toBe(25)
    expect((await activity(t, "dari=2026-08-01&sampai=2026-08-31")).people).toEqual([])
  })
})

type Owed = { slug: string; sender: string | null; sender_brand: string | null; status: string; payable_idr: number; paid_idr: number; remaining_idr: number; matched: boolean; blocked: boolean }
type Summary = { summary: { payableToSenders: number; counterToday: { tunai: number } }; codPaidOutToday: { tunai: number; transfer: number } | null }
const owed = async (t: Pick<T, "cookie">, page = 1) => data<Paged<Owed>>(await appGet(`/finance/payable?page=${page}`, t.cookie))
const finance = async (t: Pick<T, "cookie">) => data<Summary>(await appGet("/finance", t.cookie))
const sum = (p: Paged<Owed>) => p.items.reduce((a, r) => a + r.remaining_idr, 0)
/** One delivered COD INV whose sender is owed the goods value. */
async function codInv(t: Awaited<ReturnType<typeof checkoutGerai>>, goods: number) {
  const slug = await readyInv(t, { mode: "buyer_bears_fee", codGoodsIdr: goods })
  expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
  await sql(t, (s) => s.exec("UPDATE shipments SET status = 'delivered' WHERE slug = ?", slug))
  return slug
}
const pay = (t: Pick<T, "cookie">, slug: string, b: unknown, key: string) => post(`/shipments/${slug}/cod-payout`, t.cookie, b, key)

describe("COD owed and paid to senders", () => {
  it("PRD-04: the list adds up to the figure; a partial payout lowers both; a fully paid INV leaves; a refused one stays, marked", async () => {
    const t = await checkoutGerai("utangcod")
    const [a, b] = [await codInv(t, 150_000), await codInv(t, 100_000)]
    await sql(t, (s) => {
      s.exec("UPDATE shipments SET issued_at = issued_at - 1000 WHERE slug = ?", b)
    })
    await settleCod(t.vault, a, 140_000)
    const first = await owed(t)
    expect(first.items.map((r) => [r.slug, r.payable_idr, r.paid_idr, r.remaining_idr, r.matched, r.blocked])).toEqual([[b, 100_000, 0, 100_000, false, false], [a, 150_000, 0, 150_000, true, false]])
    expect([sum(first), (await finance(t)).summary.payableToSenders]).toEqual([250_000, 250_000])
    expect((await pay(t, a, { amountIdr: 50_000, method: "tunai" }, "payout-1")).status).toBe(200)
    const part = await owed(t)
    expect(part.items.find((r) => r.slug === a)).toMatchObject({ paid_idr: 50_000, remaining_idr: 100_000 })
    expect([sum(part), (await finance(t)).summary.payableToSenders]).toEqual([200_000, 200_000])
    expect((await pay(t, a, { amountIdr: 100_000, method: "transfer" }, "payout-2")).status).toBe(200)
    expect((await owed(t)).items.map((r) => r.slug)).toEqual([b])
    // A matched INV that became a return or a loss: the payout refuses it, so the list marks it and keeps it in the sum.
    await settleCod(t.vault, b, 90_000)
    for (const status of ["rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender", "lost"]) {
      await sql(t, (s) => s.exec("UPDATE shipments SET status = ? WHERE slug = ?", status, b))
      expect((await pay(t, b, { amountIdr: 1, method: "tunai" }, `refused-${status}`)).status, status).toBe(409)
      const l = await owed(t)
      expect(l.items, status).toMatchObject([{ slug: b, status, blocked: true }])
      expect((await finance(t)).summary.payableToSenders).toBe(sum(l))
    }
  })

  it("PRD-04: a masked INV shows the printed sender only; 20 per page, oldest first, no gap; another gerai sees nothing", async () => {
    const t = await checkoutGerai("utangsamar")
    const a = await codInv(t, 150_000)
    const real = (await owed(t)).items[0]!.sender!
    expect(real).toBeTruthy()
    await sql(t, (s) => {
      s.exec("UPDATE shipments SET mask_preset = 'dropship_toko', mask_snapshot_json = ? WHERE slug = ?", JSON.stringify({ sender: { name: "Toko Samaran" } }), a)
      for (let i = 0; i < 44; i++) {
        const k = (i * 7) % 44
        const slug = `hhhhh${"23456789"[Math.floor(k / 8)]}${"23456789"[k % 8]}`
        issued(s, t.tenantId, slug, 1000)
        s.exec("UPDATE shipments SET cod_fee_mode = 'cod_all_in', status = 'delivered', sender_cod_payable_idr = 1000 WHERE slug = ?", slug)
      }
    })
    const pages = [await owed(t, 1), await owed(t, 2), await owed(t, 3)]
    expect(pages[0]).toMatchObject({ total: 45, pageSize: 20, totalPages: 3 })
    const seen = pages.flatMap((p) => p.items)
    expect(new Set(seen.map((r) => r.slug)).size).toBe(45)
    expect(seen.at(-1)).toMatchObject({ slug: a, sender: "Toko Samaran", sender_brand: null })
    expect(JSON.stringify(seen)).not.toContain(real)
    expect((await owed(await seedConnected("utanglain"))).total).toBe(0)
  })

  it("MONEY-05: a cash payout stays apart from the sales figure and stands under the member who paid it; a reversal is listed", async () => {
    const t = await checkoutGerai("cairkas")
    const a = await codInv(t, 150_000)
    await settleCod(t.vault, a, 140_000)
    const sold = await readyInv(t)
    expect((await post(`/shipments/${sold}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20_000 }, "sold-inv-1")).status).toBe(200)
    const before = await finance(t)
    expect([before.summary.counterToday.tunai, before.codPaidOutToday]).toEqual([15_500, null])
    expect((await activity(t)).people[0]).toMatchObject({ payouts: { count: 0, idr: 0 } })
    expect((await pay(t, a, { amountIdr: 150_000, method: "tunai" }, "payout-1")).status).toBe(200)
    const after = await finance(t)
    expect([after.summary.counterToday.tunai, after.codPaidOutToday]).toEqual([15_500, { tunai: 150_000, transfer: 0 }])
    const id = await sql(t, (s) => s.exec<{ id: string }>("SELECT id FROM counter_receipts WHERE event = 'sender_cod_payout'").one().id)
    expect((await pay(t, a, { op: "void", receiptId: id, reason: "Salah orang" }, "reverse-1")).status).toBe(200)
    expect((await finance(t)).codPaidOutToday).toEqual({ tunai: 0, transfer: 0 })
    const act = await activity(t)
    expect(act.people).toMatchObject([{ key: t.userId, paid: { tunai: { count: 1, idr: 15_500 } }, payouts: { count: 1, idr: 150_000 }, payoutVoids: { count: 1, idr: 150_000 }, voids: { count: 0, idr: 0 } }])
    expect(act.voids).toMatchObject({ total: 1, items: [{ kind: "void_sender_payout", slug: a, name: "Pemilik", amount_idr: 150_000, method: "tunai", reason: "Salah orang" }] })
  })

  it("MONEY-05: payouts count on their own WIB day; a reversal the next day counts on that day", async () => {
    const t = await seedConnected("cairhari")
    const from = Date.UTC(2026, 9, 14, 17) // 15 Oct 00:00 WIB
    await sql(t, (s) => {
      const receipt = (id: string, event: string, idr: number, method: string, at: number) =>
        s.exec("INSERT INTO counter_receipts (id, tenant_id, shipment_slug, event, direction, amount_idr, method, actor_user_id, reason, idempotency_key, created_at) VALUES (?, ?, 'fffffff', ?, 'out', ?, ?, ?, 'Alasan contoh', ?, ?)", id, t.tenantId, event, idr, method, t.userId, id, at)
      receipt("p0", "sender_cod_payout", 1, "tunai", from - 1)
      receipt("p1", "sender_cod_payout", 20, "tunai", from)
      receipt("p2", "sender_cod_payout", 300, "transfer", from + DAY - 1)
      receipt("v1", "void_sender_payout", 20, "tunai", from + DAY)
    })
    const day = async (now: number) => {
      const r = await t.vault.financeView(t.tenantId, now)
      return r.ok ? r.value.codPaidOutToday : r
    }
    expect(await day(from + 5)).toEqual({ tunai: 20, transfer: 300 })
    expect(await day(from + DAY + 5)).toEqual({ tunai: -20, transfer: 0 })
    expect(await day(from + 2 * DAY)).toBeNull()
  })
})

type Access = Paged<{ id: string; at: number; name: string; slug: string; action: string; reason: string | null }>
const access = async (t: Pick<T, "cookie">, q = "") => data<Access>(await appGet(`/finance/access-log?${q}`, t.cookie))

describe("Cetak Ulang & Buka Data Pengirim (IAM-05)", () => {
  it("shows who reprinted a label or proof and who opened a hidden sender, with the typed reason, never the identity", async () => {
    const t = await checkoutGerai("jejakcetak")
    const k = await member(t, "kasir.cetak@contoh.test", "Dewi Contoh")
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20_000 }, "paid-inv-1")).status).toBe(200)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const print = (p: { proof?: boolean; reason?: string }) => t.vault.preparePrint(t.tenantId, { slugs: [slug], actorId: k.id, trackingHost: "x.test", record: true, ...p })
    expect((await print({})).ok).toBe(true)
    expect((await access(t)).total).toBe(0) // the first print is no reprint
    expect((await print({ reason: "Label sobek" })).ok).toBe(true)
    expect((await print({ proof: true })).ok).toBe(true)
    const real = await t.vault.revealTrueSender(t.tenantId, slug, k.id, "Paket ditanyakan pembeli")
    if (!real.ok) throw new Error("reveal")
    const a = await access(t)
    expect(a.items.map(({ name, slug: s, action, reason }) => [name, s, action, reason]).sort()).toEqual([
      ["Dewi Contoh", slug, "label.proof_reprint", null],
      ["Dewi Contoh", slug, "label.reprint", "Label sobek"],
      ["Dewi Contoh", slug, "true_sender_reveal", "Paket ditanyakan pembeli"],
    ])
    expect(JSON.stringify(a)).not.toContain(real.value.name)
    expect(JSON.stringify(a)).not.toContain(real.value.phone)
    expect((await access(await seedConnected("jejaklain"))).total).toBe(0)
  })

  it("follows the period in WIB, pages without gaps, and names API and former members as such", async () => {
    const t = await seedConnected("jejakhal")
    const from = Date.UTC(2026, 8, 30, 17)
    await sql(t, (s) => {
      const log = (id: string, action: string, actor: string, at: number) =>
        s.exec("INSERT INTO audit_logs (id, tenant_id, at, actor_type, actor_id, action, metadata_json) VALUES (?, ?, ?, 'user', ?, ?, ?)", id, t.tenantId, at, actor, action, JSON.stringify({ slug: "fffffff", reason: "Alasan contoh", preset: "dropship_toko" }))
      log("sebelum", "label.reprint", t.userId, from - 1)
      log("lain", "shipment.cancel", t.userId, from + 5)
      log("api", "label.reprint", "apikey:k1", from)
      log("lama", "label.reprint", "orang-lama", from + 1)
      for (let i = 0; i < 23; i++) log(`r${String((i * 7) % 23).padStart(2, "0")}`, "true_sender_reveal", t.userId, from + 5)
    })
    // The intake at Meja Retur audits a reveal on every INV; only a masked one had a hidden sender to open.
    await sql(t, (s) => {
      for (const [id, preset] of [["polos", "standar_gerai"], ["samar", "dropship_toko"]] as const)
        s.exec("INSERT INTO audit_logs (id, tenant_id, at, actor_type, actor_id, action, metadata_json) VALUES (?, ?, ?, 'user', ?, 'true_sender_reveal', ?)", id, t.tenantId, from - 2 * DAY, t.userId, JSON.stringify({ slug: "ggggggg", reason: "Meja Retur", preset }))
    })
    expect((await access(t, "dari=2026-09-29&sampai=2026-09-29")).items.map((x) => x.id)).toEqual(["samar"])
    const q = "dari=2026-10-01&sampai=2026-10-31"
    const [p1, p2] = [await access(t, `${q}&page=1`), await access(t, `${q}&page=2`)]
    expect(p1).toMatchObject({ total: 25, page: 1, pageSize: 20, totalPages: 2 })
    expect(new Set([...p1.items, ...p2.items].map((x) => x.id)).size).toBe(25)
    expect(p2.items.slice(-2).map((x) => x.name)).toEqual(["Anggota lama", "API"])
    expect(Object.keys(p1.items[0]!).sort()).toEqual(["action", "at", "id", "name", "reason", "slug"])
  })
})
