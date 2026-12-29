// MONEY-01 and MONEY-09 (spec 02 §3.5, §4): Laba Kas after the return shipping and the adjustments Mengantar took, and
// the return reserve of a parcel that is back. The mirror goes through the real sync; synthetic data only.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { resolvePreset } from "@gx/domain/period"
import { ownerDashboard } from "../../src/analytics/queries"
import { applyInvoice } from "../../src/do/gerai-vault/finance"
import { financeRows } from "../../src/do/gerai-vault/finance/lists"
import { reserveOf } from "../../src/do/gerai-vault/finance/reserve"
import { financeView } from "../../src/do/gerai-vault/finance/view"
import { hostCache } from "../../src/host/lookup"
import { mockInvoices, resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"
import { appUser } from "../onboarding/helpers"
import { APP, appGet, appPost, OWNER_PASSWORD } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
type Ref = { slug: string; awb: string; order: string }
type Row = { slug: string; cash_profit_idr: number | null; cod_lost_label: string | null; deductions: string[] }
type Line = { cnote_no?: string; ORDER_ID?: string; amount?: number }
const DAY = 86_400_000
const iso = (m: number) => new Date(Date.UTC(2026, 10, 14, 1, m)).toISOString()
const run = <R>(t: T, fn: (s: SqlStorage) => R) => runInDurableObject(t.vault, (_i, st) => fn(st.storage.sql))
const data = async <R>(res: Response) => ((await res.json()) as { data: R }).data

/** An issued INV with a counter bill of 15.500 (Non-COD) or 3.000 packing (COD), paid unless `paid` is false. */
async function inv(t: T, o: { cod?: boolean; paid?: boolean } = {}): Promise<Ref> {
  const slug = o.cod ? await readyInv(t, { mode: "sender_bears_fee", codGoodsIdr: 150_000 }) : await readyInv(t)
  if (o.paid !== false) await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `r-${slug}`)
  await post(`/shipments/${slug}/dispatch`, t.cookie, {})
  return run(t, (s) => {
    s.exec("UPDATE dispatch_journal SET created_at = 1 WHERE slug = ?", slug) // an order is never younger than its own money
    if (!o.cod) s.exec("UPDATE shipments SET counter_due_idr = 15500 WHERE slug = ?", slug)
    return s.exec<Ref>("SELECT slug, awb_number AS awb, mengantar_order_code AS \"order\" FROM shipments WHERE slug = ?", slug).one()
  })
}
let seq = 0
const payment = (id: string, amount: number, description: string, o: { awb?: string; lines?: Line[]; status?: string } = {}) =>
  mockInvoices.push({ _id: id, type: "typePayment", status: o.status ?? "statusCleared", amount, createdAt: iso(seq++), description, ...(o.awb ? { cnote_no: o.awb } : {}), ...(o.lines ? { subItems: o.lines } : {}) } as never)
const shipping = (r: Ref, amount = 10_000) => payment(`ship-${r.slug}`, amount, "Payment for Non-COD batch B-1", { lines: [{ cnote_no: r.awb, amount: -amount }] })
const returned = (r: Ref, amount = 9_000) => payment(`ret-${r.slug}`, amount, `Payment for returned order ${r.awb}`, { awb: r.awb })
const sync = (t: T) => t.vault.financeSync(t.tenantId, "cron")
const status = (t: T, slug: string, to: string) => run(t, (s) => void s.exec("UPDATE shipments SET status = ? WHERE slug = ?", to, slug))

/** The figure of every surface; they must agree, and equal the sum of the list. */
async function laba(t: T) {
  const list = await data<{ items: Row[] }>(await appGet("/finance/rows?kind=laba", t.cookie))
  const page = await data<{ summary: { cash_profit_idr: number | null; reserve: number }; cashProfitPending: number }>(await appGet("/finance", t.cookie))
  const kpi = (await data<{ data: { kpi: { cash_profit_idr: number | null; cashProfitPending: number; cashProfitReturned: number } } }>(await appGet("/dashboard?periode=30d", t.cookie))).data.kpi
  const csv = (await (await appGet("/finance-export.csv?kind=laba", t.cookie)).text()).trimEnd().split("\r\n").slice(1)
  const sum = list.items.reduce((a, r) => a + (r.cash_profit_idr ?? 0), 0)
  // Keuangan and Beranda say null, never 0, while INV exist and none has a known Laba Kas.
  const unknown = list.items.length > 0 && list.items.every((r) => r.cash_profit_idr === null)
  expect([page.summary.cash_profit_idr, kpi.cash_profit_idr, csv.reduce((a, l) => a + Number(l.split(",")[3]), 0)]).toEqual([unknown ? null : sum, unknown ? null : sum, sum])
  expect(page.cashProfitPending).toBe(kpi.cashProfitPending)
  // Beranda counts the returned COD the list marks, paid at the counter or not.
  expect(kpi.cashProfitReturned).toBe(list.items.filter((r) => r.cod_lost_label).length)
  return { sum, csv, by: Object.fromEntries(list.items.map((r) => [r.slug, r])), pending: kpi.cashProfitPending, back: kpi.cashProfitReturned, reserve: page.summary.reserve }
}

describe("MONEY-01: Laba Kas after what Mengantar took", () => {
  it("15.500 paid - 10.000 shipping - 9.000 return - 20.000 weight = -23.500 everywhere, once, with the Selisih closed; unpaid stays unknown; Kasir sees none", async () => {
    const t = await checkoutGerai("labarugi")
    const a = await inv(t)
    const unpaid = await inv(t, { paid: false })
    for (const r of [a, unpaid]) {
      shipping(r)
      returned(r)
      payment(`adj-${r.slug}`, 20_000, "Biaya Penyesuaian berat", { awb: r.awb })
    }
    await sync(t)
    await sync(t)
    await run(t, (s) => void s.exec("UPDATE finance_discrepancies SET resolved_at = 1"))
    const l = await laba(t)
    expect(l.sum).toBe(-23_500)
    expect(l.by[a.slug]).toMatchObject({ cash_profit_idr: -23_500, deductions: ["Dikurangi ongkir retur Rp 9.000", "Dikurangi penyesuaian berat Rp 20.000"] })
    expect(l.by[unpaid.slug]).toMatchObject({ cash_profit_idr: null, deductions: [] })
    expect(l.csv.find((x) => x.includes(a.slug.toUpperCase()))).toContain(',-23500,Cocok dengan Mengantar,"Dikurangi ongkir retur Rp 9.000; Dikurangi penyesuaian berat Rp 20.000"')
    const key = await data<{ token: string }>(await appPost("/api-keys", t.cookie, { password: OWNER_PASSWORD, name: "Laporan", scopes: ["finance:read"] }))
    const v1 = await data<{ summary: { cash_profit_idr: number } }>(await exports.default.fetch(`${APP}/api/v1/finance/summary`, { headers: { authorization: `Bearer ${key.token}` } }))
    expect(v1.summary.cash_profit_idr).toBe(-23_500)

    const k = await appUser("kasir.laba@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    for (const p of ["/finance", "/finance/rows?kind=laba", "/finance-export.csv?kind=laba"]) expect((await appGet(p, k.cookie)).status, p).toBe(403)
    for (const p of ["/dashboard", `/shipments/${a.slug}`]) expect(await (await appGet(p, k.cookie)).text(), p).not.toMatch(/23500|cash_profit|extra_adjustment|deductions|Dikurangi/)
  })

  it("a pending debit is only in the reserve, a cleared one only in Laba Kas; an approved claim is not added back", async () => {
    const t = await checkoutGerai("labatunda")
    const a = await inv(t)
    shipping(a)
    payment("adj", 20_000, "Biaya penyesuaian berat", { awb: a.awb, status: "statusPending" })
    mockInvoices.push({ _id: "klaim", type: "typeRefund", status: "statusCleared", amount: -50_000, createdAt: iso(seq++), description: `Claim approved for damaged or lost order ${a.awb}`, cnote_no: a.awb } as never)
    await sync(t)
    expect(await laba(t)).toMatchObject({ sum: 5_500, reserve: 20_000 })
    mockInvoices.find((i) => i._id === "adj")!.status = "statusCleared"
    await sync(t)
    expect(await laba(t)).toMatchObject({ sum: -14_500, reserve: 0 })
  })

  it("one adjustment over two order lines: the whole once for one INV, each its own part for two, unknown when the split is not known", async () => {
    const t = await checkoutGerai("labarincian")
    const [one, x, y, u, v] = [await inv(t), await inv(t), await inv(t), await inv(t), await inv(t)]
    for (const r of [one, x, y, u, v]) shipping(r)
    const lines = (...l: Array<[Ref, number?]>) => ({ lines: l.map(([r, amount]) => ({ cnote_no: r.awb, ...(amount === undefined ? {} : { amount }) })) })
    payment("satu", 20_000, "penyesuaian berat", lines([one, 12_000], [one, 8_000]))
    payment("dua", 7_000, "penyesuaian berat", lines([x, 3_000], [y, 4_000]))
    payment("buta", 6_000, "penyesuaian berat", lines([u], [v, 2_000]))
    await sync(t)
    const l = await laba(t)
    expect([one, x, y, u, v].map((r) => l.by[r.slug]!.cash_profit_idr)).toEqual([-14_500, 2_500, 1_500, null, null])
    expect(l.pending).toBe(2)
    expect(l.by[u.slug]!.deductions).toEqual(["Rincian potongan Mengantar belum diketahui"])
    const found = await run(t, (s) => s.exec<{ slug: string; v: number | null }>("SELECT shipment_slug AS slug, actual_idr AS v FROM finance_discrepancies WHERE invoice_id IN ('dua','buta')").toArray())
    expect(Object.fromEntries(found.map((f) => [f.slug, f.v]))).toEqual({ [x.slug]: -3_000, [y.slug]: -4_000, [u.slug]: null, [v.slug]: null })
    // Kendala: an unknown part is unknown, not Rp 0.
    const kendala = await data<{ rows: Array<{ slug: string; adjustment_idr: number | null }> }>(await appGet("/exceptions?bucket=selisih_berat", t.cookie))
    expect(Object.fromEntries(kendala.rows.map((r) => [r.slug, r.adjustment_idr]))).toMatchObject({ [x.slug]: 3_000, [u.slug]: null, [v.slug]: null })
  })

  it("a return debit of two INVs is split too; a line of an unknown order is never charged to the known one", async () => {
    const t = await checkoutGerai("labaretur2")
    const [x, y, z] = [await inv(t), await inv(t), await inv(t)]
    for (const r of [x, y, z]) shipping(r)
    payment("dua", 9_000, `Payment for returned order ${x.awb}`, { lines: [{ cnote_no: x.awb, amount: -4_000 }, { cnote_no: y.awb, amount: -5_000 }] })
    payment("asing", 9_000, `Payment for returned order ${z.awb}`, { lines: [{ cnote_no: z.awb, amount: -4_000 }, { cnote_no: "JX0000000009", amount: -5_000 }] })
    await sync(t)
    const l = await laba(t)
    expect([x, y, z].map((r) => l.by[r.slug]!.cash_profit_idr)).toEqual([1_500, 500, 1_500])
  })

  it("an adjustment whose first line is unknown, or that names its orders by number only, is still taken from the known INV", async () => {
    const t = await checkoutGerai("labaasing")
    const [x, y] = [await inv(t), await inv(t)]
    for (const r of [x, y]) shipping(r)
    payment("asing", 7_000, "penyesuaian berat", { lines: [{ cnote_no: "JX0000000009", amount: 4_000 }, { cnote_no: x.awb, amount: 3_000 }] })
    payment("nomor", 2_000, "penyesuaian berat", { lines: [{ ORDER_ID: y.order, amount: 2_000 }] })
    await sync(t)
    const l = await laba(t)
    expect([x, y].map((r) => l.by[r.slug]!.cash_profit_idr)).toEqual([2_500, 3_500])
  })

  it("a re-read counts what the invoice says now: failed gives the amounts back and the reserve returns; a line moved to another INV leaves the first", async () => {
    const t = await checkoutGerai("labaulang")
    const [x, y] = [await inv(t), await inv(t)]
    for (const r of [x, y]) {
      shipping(r)
      await status(t, r.slug, "rts_in_transit")
    }
    payment("ret", 9_000, `Payment for returned order ${x.awb}`, { lines: [{ cnote_no: x.awb, amount: -9_000 }], status: "statusPending" })
    payment("adj", 2_000, "penyesuaian berat", { awb: x.awb, status: "statusPending" })
    const of = (id: string) => mockInvoices.find((i) => i._id === id)! as unknown as { status: string; subItems?: Line[]; description: string }
    // A final row is not read again by the newest-first pass, so the change is asked for as the rescan does.
    const reread = () => runInDurableObject(t.vault, (_i, st) => ["ret", "adj"].forEach((id) => applyInvoice(st.storage.sql, of(id) as never, Date.now())))
    const cash = async () => {
      const l = await laba(t)
      return [x, y].map((r) => l.by[r.slug]!.cash_profit_idr)
    }
    const held = () => run(t, (s) => reserveOf(s, Date.now()).rows.map((r) => `${r.kind} ${r.slug}`))
    await sync(t)
    expect(await cash()).toEqual([5_500, 5_500])
    expect(await held()).toEqual([...[x.slug, y.slug].sort().map((s) => `retur ${s}`), `sengketa ${x.slug}`])
    of("ret").status = of("adj").status = "statusCleared"
    await reread()
    expect(await cash()).toEqual([-5_500, 5_500])
    expect(await held()).toEqual([`retur ${y.slug}`])
    of("ret").subItems = [{ cnote_no: y.awb, amount: -9_000 }]
    await reread()
    expect(await cash()).toEqual([3_500, -3_500])
    expect(await held()).toEqual([`retur ${x.slug}`])
    of("ret").status = of("adj").status = "statusFailed"
    await reread()
    expect(await cash()).toEqual([5_500, 5_500])
    expect(await held()).toEqual([x.slug, y.slug].sort().map((s) => `retur ${s}`))
  })

  it("a returned COD: unknown without its return debit, then packing - debit, less a payout made before the COD came", async () => {
    const t = await checkoutGerai("labacodretur")
    const a = await inv(t, { cod: true })
    // Its packing fee is still open at the counter: marked in the list, so counted on Beranda too.
    const open = await inv(t, { cod: true, paid: false })
    await status(t, a.slug, "provider_returned")
    let l = await laba(t)
    expect(l.by[a.slug]).toMatchObject({ cash_profit_idr: null, cod_lost_label: "Retur, COD tidak cair" })
    expect([l.pending, l.back]).toEqual([0, 1])
    returned(a, 9_600)
    await sync(t)
    l = await laba(t)
    expect(l.by[a.slug]).toMatchObject({ cash_profit_idr: -6_600, cod_lost_label: null, deductions: ["Dikurangi ongkir retur Rp 9.600"] })
    expect([l.pending, l.back]).toEqual([0, 0])
    await status(t, open.slug, "provider_returned")
    l = await laba(t)
    expect([l.by[open.slug]!.cod_lost_label, l.pending, l.back]).toEqual(["Retur, COD tidak cair", 0, 1])
    await run(t, (s) => void s.exec("UPDATE shipments SET sender_cod_paid_idr = 100000 WHERE slug = ?", a.slug))
    expect((await laba(t)).sum).toBe(-106_600)
  })
})

describe("MONEY-09: the return reserve of a parcel that is back", () => {
  const BACK = ["provider_returned", "rts_at_gerai", "rts_returned_to_sender"]
  const now = Date.UTC(2026, 11, 20)
  const reserve = (t: T, at = now) => run(t, (s) => reserveOf(s, at).rows.map((r) => [r.slug, r.status]))
  const back = (t: T, slug: string, at: number) =>
    run(t, (s) => void s.exec("INSERT INTO shipment_events (event_key, slug, source, raw_category, mapped_status, event_at, recorded_at) VALUES (?, ?, 'webhook', 'RETURNED', 'provider_returned', ?, ?)", `b-${slug}-${at}`, slug, at, at))
  const scanned = (t: T, slug: string, at: number) =>
    run(t, (s) => void s.exec("INSERT INTO return_intakes (slug, tenant_id, condition, intake_by, intake_at, storage_deadline_at, claim_offered) VALUES (?, ?, 'baik', 'u', ?, ?, 0)", slug, t.tenantId, at, at + 14 * DAY))

  it("stays in each of the three states, ends 14 days after the parcel came back, and never exists for SPX", async () => {
    const t = await checkoutGerai("cadangkembali")
    const { slug } = await inv(t)
    await back(t, slug, now - 13 * DAY)
    // A later repeat of the report and a later scan do not start the 14 days again.
    await back(t, slug, now - DAY)
    await scanned(t, slug, now)
    for (const to of BACK) {
      await status(t, slug, to)
      expect(await reserve(t), to).toEqual([[slug, to]])
      expect(await reserve(t, now + DAY), to).toEqual([])
    }
    await run(t, (s) => void s.exec("UPDATE shipments SET courier_code = 'spx' WHERE slug = ?", slug))
    expect(await reserve(t)).toEqual([])
  })

  it("without Mengantar's report it counts from the intake; without any time it stays until the debit", async () => {
    const t = await checkoutGerai("cadangwaktu")
    const [scan, none] = [await inv(t), await inv(t)]
    await scanned(t, scan.slug, now - 14 * DAY + 1)
    for (const r of [scan, none]) await status(t, r.slug, "rts_at_gerai")
    expect((await reserve(t)).map((r) => r[0]).sort()).toEqual([scan.slug, none.slug].sort())
    expect(await reserve(t, now + 400 * DAY)).toEqual([[none.slug, "rts_at_gerai"]])
  })

  it("ends in the sync in which Laba Kas takes the debit, also when the split between INVs is unknown", async () => {
    const t = await checkoutGerai("cadangselesai")
    const [a, b, c] = [await inv(t), await inv(t), await inv(t)]
    for (const r of [a, b, c]) {
      shipping(r)
      await status(t, r.slug, "rts_at_gerai")
      await back(t, r.slug, Date.now())
    }
    await sync(t)
    const before = await laba(t)
    expect(before.sum).toBe(3 * 5_500)
    expect(before.reserve).toBeGreaterThan(0)
    returned(a)
    payment("berdua", 9_000, `Payment for returned order ${b.awb}`, { lines: [{ cnote_no: b.awb }, { cnote_no: c.awb }] })
    await sync(t)
    const after = await laba(t)
    expect([a, b, c].map((r) => after.by[r.slug]!.cash_profit_idr)).toEqual([-3_500, null, null])
    expect(after.reserve).toBe(0)
  })

  it("a pending adjustment over two INVs reserves each its part; with an unknown split the whole, once", async () => {
    const t = await checkoutGerai("cadangbagi")
    const [a, b] = [await inv(t), await inv(t)]
    payment("bagi", 7_000, "penyesuaian berat", { status: "statusPending", lines: [{ cnote_no: a.awb, amount: 3_000 }, { cnote_no: b.awb, amount: 4_000 }] })
    await sync(t)
    const rows = () => run(t, (s) => Object.fromEntries(reserveOf(s, now).rows.map((r) => [r.slug, r.amount_idr])))
    expect(await rows()).toEqual({ [a.slug]: 3_000, [b.slug]: 4_000 })
    payment("buta", 6_000, "penyesuaian berat", { status: "statusPending", lines: [{ cnote_no: a.awb }, { cnote_no: b.awb }] })
    await sync(t)
    expect(Object.values(await rows()).reduce((x, y) => x + y, 0)).toBe(13_000)
    // A row without a status is unknown, not finished: the reserve keeps it.
    await run(t, (s) => void s.exec("UPDATE mengantar_invoice_mirror SET status = NULL WHERE invoice_id = 'bagi'"))
    expect(Object.values(await rows()).reduce((x, y) => x + y, 0)).toBe(13_000)
  })
})

describe("one Rupiah Mengantar took is in the reserve while pending and in Laba Kas once cleared (F1, F3, F7)", () => {
  const COST = 10_000
  const TOTAL = 9_000
  const old = Date.now() - 20 * DAY
  /** `credit`: a COD that was paid out. `estimate`: the return is reserved by estimate, so its debit is not reserved again. */
  const FATES = {
    delivered: { status: "delivered", credit: true },
    returning: { status: "rts_in_transit", estimate: true },
    returned: { status: "provider_returned", estimate: true },
    "returned long ago": { status: "rts_at_gerai", backAt: old },
    "returned by SPX": { status: "rts_in_transit", courier: "spx" },
    "returned after its COD": { status: "rts_in_transit", credit: true, estimate: true },
    lost: { status: "lost" },
  } as Record<string, { status: string; credit?: boolean; estimate?: boolean; courier?: string; backAt?: number }>
  const KINDS = { adjustment: () => "Biaya Penyesuaian berat", singular: (awb: string) => `Payment for returned order ${awb}`, plural: () => "Payment for returned orders" }
  /** Shares of the two INVs `a` and `b`; "?" = Mengantar did not say. */
  const SPLITS: Record<string, { invoice: (a: string, b: string) => object; shares: [number | "?", number | "?"] }> = {
    "one INV, no lines": { invoice: (a) => ({ amount: TOTAL, cnote_no: a }), shares: [TOTAL, 0] },
    "one INV, two lines": { invoice: (a) => ({ amount: TOTAL, subItems: [{ cnote_no: a, amount: -4_000 }, { cnote_no: a, amount: -5_000 }] }), shares: [TOTAL, 0] },
    "one INV, no total": { invoice: (a) => ({ subItems: [{ cnote_no: a, amount: -TOTAL }] }), shares: [TOTAL, 0] },
    "two INVs": { invoice: (a, b) => ({ amount: TOTAL, subItems: [{ cnote_no: a, amount: -4_000 }, { cnote_no: b, amount: -5_000 }] }), shares: [4_000, 5_000] },
    "two INVs, no total": { invoice: (a, b) => ({ subItems: [{ cnote_no: a, amount: -4_000 }, { cnote_no: b, amount: -5_000 }] }), shares: [4_000, 5_000] },
    "two INVs, unknown split": { invoice: (a, b) => ({ amount: TOTAL, subItems: [{ cnote_no: a }, { cnote_no: b }] }), shares: ["?", "?"] },
  }

  it("for COD and Non-COD, every fate, one or two INVs, known or unknown split, `returned order` and `returned orders`", async () => {
    const t = await checkoutGerai("labatabel")
    const refs = [await inv(t), await inv(t)]
    const [a, b] = refs as [Ref, Ref]
    const cases = [true, false].flatMap((cod) => Object.keys(FATES).flatMap((fate) => Object.keys(KINDS).flatMap((kind) => Object.keys(SPLITS).map((split) => ({ cod, fate, kind: kind as keyof typeof KINDS, split })))))
    const results = await run(t, (sql) =>
      cases.map((c) => {
        const f = FATES[c.fate]!
        for (const table of ["mengantar_invoice_mirror", "mengantar_invoice_subitems", "finance_discrepancies", "shipment_events"]) sql.exec(`DELETE FROM ${table}`)
        sql.exec(
          `UPDATE shipments SET cod_fee_mode = ?, status = ?, courier_code = ?, counter_payment_status = 'paid', counter_due_idr = 15500, packing_addon_idr = 3000, counter_service_fee_idr = 0, promo_discount_idr = 0,
             sender_cod_payable_idr = 100000, sender_cod_paid_idr = NULL, reconciled_provider_cod_credit_idr = ?, provider_reconciled_cost_idr = ?, reconciled_extra_adjustment_idr = NULL`,
          c.cod ? "sender_bears_fee" : "none", f.status, f.courier ?? "JT", c.cod && f.credit ? 100_000 : null, c.cod ? null : COST,
        )
        for (const r of refs) if (f.backAt) sql.exec("INSERT INTO shipment_events (event_key, slug, source, raw_category, mapped_status, event_at, recorded_at) VALUES (?1, ?1, 'webhook', 'RETURNED', 'provider_returned', ?2, ?2)", r.slug, f.backAt)
        const now = Date.now()
        const period = resolvePreset("30d", now)
        const read = () => {
          const view = financeView(sql, now, period)
          const kpi = ownerDashboard(sql, period, period, now).kpi
          const items = financeRows(sql, "laba", period, 1).items as unknown as Row[]
          const sum = items.reduce((x, r) => x + (r.cash_profit_idr ?? 0), 0)
          const by = (r: Ref) => items.find((i) => i.slug === r.slug)!
          return {
            reserve: view.summary.reserve,
            invoiced: view.reserve.filter((r) => r.kind !== "retur").reduce((x, r) => x + r.amount_idr, 0),
            laba: refs.map((r) => by(r).cash_profit_idr),
            unknown: refs.map((r) => by(r).deductions.includes("Rincian potongan Mengantar belum diketahui")),
            waits: [kpi.cashProfitPending, kpi.cashProfitReturned],
            agree: view.summary.cash_profit_idr === (items.length > 0 && items.every((i) => i.cash_profit_idr === null) ? null : sum) && kpi.cash_profit_idr === view.summary.cash_profit_idr && kpi.cashProfitReturned === items.filter((i) => i.cod_lost_label).length,
          }
        }
        const invoice = (status: string) => applyInvoice(sql, { _id: "tabel", type: "typePayment", status, createdAt: iso(1), description: KINDS[c.kind](a.awb), ...SPLITS[c.split]!.invoice(a.awb, b.awb) }, now)
        const before = read()
        invoice("statusPending")
        const pending = read()
        invoice("statusCleared")
        const cleared = read()
        const cost = sql.exec<{ v: number | null }>("SELECT provider_reconciled_cost_idr AS v FROM shipments ORDER BY slug").toArray().map((r) => r.v)
        return { c, before, pending, cleared, cost }
      }),
    )
    expect(results).toHaveLength(2 * 7 * 3 * 6)
    for (const { c, before, pending, cleared, cost } of results) {
      const name = `${c.cod ? "COD" : "Non-COD"} ${c.fate}, ${c.kind}, ${c.split}`
      const f = FATES[c.fate]!
      const shares = SPLITS[c.split]!.shares
      const noCod = c.cod && !f.credit // returned or lost before its COD came
      const base = c.cod ? 3_000 : 15_500 - COST
      const back = c.kind !== "adjustment"
      expect([name, before.laba, before.reserve > 0]).toEqual([name, noCod ? [null, null] : [base, base], f.estimate === true])
      // Pending: reserved once (by the estimate of the return where there is one), and no Laba Kas moves.
      expect([name, pending.laba, pending.waits, pending.invoiced]).toEqual([name, before.laba, before.waits, back && f.estimate ? 0 : TOTAL])
      expect([name, pending.reserve]).toEqual([name, before.reserve + pending.invoiced])
      // Cleared: out of the reserve and in Laba Kas, or its Laba Kas is unknown and waits.
      const estimates = f.estimate && back ? shares.filter((v) => v === 0).length : 2
      expect([name, cleared.invoiced, cleared.reserve]).toEqual([name, 0, (before.reserve / 2) * estimates])
      expect([name, cleared.laba]).toEqual([name, shares.map((v) => (v === "?" || (noCod && v === 0) ? null : base - v))])
      expect([name, cleared.unknown]).toEqual([name, shares.map((v) => v === "?")])
      expect([name, cleared.waits]).toEqual([name, [shares.filter((v) => v === "?").length, noCod ? shares.filter((v) => v === 0).length : 0]])
      expect([name, before.agree, pending.agree, cleared.agree]).toEqual([name, true, true, true])
      // A return debit is never read as the outbound shipping.
      expect([name, cost]).toEqual([name, c.cod ? [null, null] : [COST, COST]])
    }
  })

  it("a second return debit with an unknown split makes the stored sum unknown, never too low (F7)", async () => {
    const t = await checkoutGerai("labasebagian")
    const [a, b] = [await inv(t), await inv(t)]
    shipping(a)
    returned(a)
    payment("berdua", 6_000, `Payment for returned order ${a.awb}`, { lines: [{ cnote_no: a.awb }, { cnote_no: b.awb }] })
    await sync(t)
    expect(await run(t, (s) => s.exec<{ v: number | null }>("SELECT reconciled_extra_adjustment_idr AS v FROM shipments WHERE slug = ?", a.slug).one().v)).toBeNull()
  })

  it("`returned orders` that names several orders only in its text charges none of them the whole; it stays a finding", async () => {
    const t = await checkoutGerai("labajamak")
    const [a, b] = [await inv(t), await inv(t)]
    for (const r of [a, b]) shipping(r)
    payment("jamak", 9_000, `Payment for returned orders ${a.awb}, ${b.awb}`)
    await sync(t)
    expect((await laba(t)).sum).toBe(11_000)
    expect(await run(t, (s) => s.exec<{ k: string }>("SELECT kind AS k FROM finance_discrepancies WHERE invoice_id = 'jamak' AND resolved_at IS NULL").toArray())).toEqual([{ k: "unmatched" }])
  })
})

describe("a finding lasts as long as the invoice says so (F6)", () => {
  type Found = { kind: string; slug: string; open: number }
  const found = (t: T, id: string) => run(t, (s) => s.exec<Found>("SELECT kind, shipment_slug AS slug, resolved_at IS NULL AS open FROM finance_discrepancies WHERE invoice_id = ? ORDER BY kind, shipment_slug", id).toArray())
  const read = (t: T, raw: object) => run(t, (s) => void applyInvoice(s, { createdAt: iso(1), status: "statusCleared", ...raw } as never, Date.now()))
  const weight = async (t: T) => (await data<{ rows: Array<{ slug: string }> }>(await appGet("/exceptions?bucket=selisih_berat", t.cookie))).rows.map((r) => r.slug)

  it("an adjustment that links late, moves to another INV or fails leaves no old row; it comes back when it is cleared again, and one the owner closed stays closed", async () => {
    const t = await checkoutGerai("selisihulang")
    const [x, y] = [await inv(t), await inv(t)]
    const adj = (o: object) => read(t, { _id: "adj", type: "typePayment", amount: 20_000, description: "penyesuaian berat", ...o })
    await run(t, (s) => void s.exec("UPDATE shipments SET awb_number = NULL, mengantar_order_code = NULL WHERE slug = ?", x.slug))
    await adj({ cnote_no: x.awb })
    expect(await found(t, "adj")).toEqual([{ kind: "adjustment", slug: "", open: 1 }])
    await run(t, (s) => void s.exec("UPDATE shipments SET awb_number = ? WHERE slug = ?", x.awb, x.slug))
    await adj({ cnote_no: x.awb })
    expect(await found(t, "adj")).toEqual([{ kind: "adjustment", slug: x.slug, open: 1 }])
    expect(await weight(t)).toEqual([x.slug])
    await adj({ subItems: [{ cnote_no: y.awb, amount: -20_000 }] })
    expect(await weight(t)).toEqual([y.slug])
    await adj({ cnote_no: y.awb, status: "statusFailed" })
    expect([await found(t, "adj"), await weight(t)]).toEqual([[], []])
    await adj({ cnote_no: y.awb })
    expect(await weight(t)).toEqual([y.slug])
    await run(t, (s) => void s.exec("UPDATE finance_discrepancies SET resolved_at = 1"))
    await adj({ cnote_no: y.awb })
    expect([await found(t, "adj"), await weight(t)]).toEqual([[{ kind: "adjustment", slug: y.slug, open: 0 }], []])
  })

  it("an unknown order needs matching only while the invoice can still move money: failed or expired leaves nothing open", async () => {
    const t = await checkoutGerai("selisihgagal")
    await inv(t)
    const cases = [
      { _id: "batch", type: "typePayment", amount: 1, description: "Payment for Non-COD batch B-1", subItems: [{ cnote_no: "JX0000000009", amount: -1 }] },
      { _id: "retur", type: "typePayment", amount: 1, description: "Payment for returned order JX0000000009" },
      { _id: "cod", type: "typeReconciliation", amount: 1, subItems: [{ cnote_no: "JX0000000009", amount: 1 }] },
      { _id: "klaim", type: "typeRefund", amount: -1, description: "Claim approved for damaged or lost order JX0000000009" },
    ]
    for (const c of cases)
      for (const status of ["statusFailed", "statusExpired"]) {
        await read(t, { ...c, status: "statusPending" })
        expect([c._id, (await found(t, c._id)).map((f) => f.kind)]).toEqual([c._id, ["unmatched"]])
        await read(t, { ...c, status })
        expect([c._id, status, await found(t, c._id)]).toEqual([c._id, status, []])
      }
  })

  it("siblings: a line that links while another stays unknown, and a debit that now equals the estimate", async () => {
    const t = await checkoutGerai("selisihbaris")
    const x = await inv(t)
    const pay = (id: string, lines: Line[]) => read(t, { _id: id, type: "typePayment", amount: 1, description: "Payment for Non-COD batch B-1", subItems: lines })
    await pay("baris", [{ cnote_no: "JX0000000008", amount: -1 }, { cnote_no: "JX0000000009", amount: -1 }])
    expect((await found(t, "baris")).map((f) => f.slug)).toEqual(["#0", "#1"])
    const expected = await run(t, (s) => s.exec<{ v: number }>("SELECT q.provider_net_shipping_idr + COALESCE(q.insurance_fee_idr, 0) AS v FROM shipments s JOIN quote_snapshots q ON q.id = s.quote_snapshot_id WHERE s.slug = ?", x.slug).one().v)
    await pay("baris", [{ cnote_no: x.awb, amount: -expected - 500 }, { cnote_no: "JX0000000009", amount: -1 }])
    expect((await found(t, "baris")).map((f) => [f.kind, f.slug])).toEqual([["debit_differs", x.slug], ["unmatched", "#1"]])
    await pay("baris", [{ cnote_no: x.awb, amount: -expected }, { cnote_no: "JX0000000009", amount: -1 }])
    expect((await found(t, "baris")).map((f) => [f.kind, f.slug])).toEqual([["unmatched", "#1"]])
  })
})
