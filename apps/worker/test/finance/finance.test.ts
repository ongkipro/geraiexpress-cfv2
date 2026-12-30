// TASK-401 `/invoices` sync and dual book (spec 09, spec 02 §3.5): reconciliation over every observed type + an
// unknown one, PII stripped, running balance equals `balanceAmount`, bounded pages, watermark stop, triggers
// (cron fan-out, +60 s after mutations, manual 1 per 30 s, daily pending rescan) on a fake clock.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { roundIdr, signedAmountIdr } from "../../src/do/gerai-vault/finance"
import { hostCache } from "../../src/host/lookup"
import { lastInvoiceQuery, mockFaults, mockInvoices, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

const iso = (minute: number) => new Date(Date.UTC(2026, 10, 14, 1, minute)).toISOString()
/** The fixtures' dates are fixed; an order is never younger than its own money (`firstOrderAt`). */
const sentAt = (t: Awaited<ReturnType<typeof checkoutGerai>>, at: number) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE dispatch_journal SET created_at = ?", at))

async function issuedPair(t: Awaited<ReturnType<typeof checkoutGerai>>) {
  const non = await readyInv(t)
  await post(`/shipments/${non}/payment`, t.cookie, { method: "qris" }, `f-${non}`)
  await post(`/shipments/${non}/dispatch`, t.cookie, {})
  const cod = await readyInv(t, { mode: "sender_bears_fee", codGoodsIdr: 150000 })
  await post(`/shipments/${cod}/payment`, t.cookie, { method: "qris" }, `f-${cod}`)
  await post(`/shipments/${cod}/dispatch`, t.cookie, {})
  await sentAt(t, 1)
  const rows = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ slug: string; awb_number: string; mengantar_order_code: string }>("SELECT slug, awb_number, mengantar_order_code FROM shipments WHERE slug IN (?, ?)", non, cod).toArray())
  const by = Object.fromEntries(rows.map((r) => [r.slug, r]))
  return { non: by[non]!, cod: by[cod]! }
}

/** Every observed type (spec 09 §2.2) + one unknown, oldest first; running balance consistent. */
function fixtures(non: { awb_number: string; mengantar_order_code: string }, cod: { awb_number: string; mengantar_order_code: string }) {
  return [
    { _id: "inv01", paymentSettings: { bankName: "BCA", bankAccountName: "Rekening Contoh", bankAccountNumber: "******7890" }, inv_number: "INV-MGT-1", type: "typeAddBalance", status: "statusCleared", amount: 500000, total: 500000, balanceAmount: 514000, createdAt: iso(1), description: "Top up saldo" },
    { _id: "inv02", inv_number: "INV-MGT-2", type: "typePayment", status: "statusCleared", amount: -10000, total: -10000, balanceAmount: 504000, createdAt: iso(2), description: "Payment for Non-COD batch B-1", subItems: [{ cnote_no: non.awb_number, description: non.mengantar_order_code, amount: -10000, estimatedSpecialPrice: 10000, RECEIVER_NAME: "Rina Kartika", RECEIVER_PHONE: "085712348821", GOODS_DESC: "Pakaian" }] },
    { _id: "inv03", inv_number: "INV-MGT-3", type: "typeReconciliation", status: "statusCleared", amount: 140000, total: 140000, balanceAmount: 644000, createdAt: iso(3), subItems: [{ cnote_no: cod.awb_number, amount: 140000, COD_AMOUNT: 150000, estimatedSpecialPrice: 10000, COD_FEE: 4995.5, RECEIVER_NAME: "Rina Kartika" }, { cnote_no: "JX0000000001", amount: 5000 }] },
    { _id: "inv04", inv_number: "INV-MGT-4", type: "typePayment", status: "statusCleared", amount: -14000, total: -14000, balanceAmount: 630000, createdAt: iso(4), description: `Payment for returned order ${non.awb_number}` },
    { _id: "inv05", inv_number: "INV-MGT-5", type: "typeRefund", status: "statusCleared", amount: 20000, total: 20000, balanceAmount: 650000, createdAt: iso(5), description: `Claim approved for damaged or lost order ${cod.awb_number}` },
    { _id: "inv06", inv_number: "INV-MGT-6", type: "typeWithdraw", status: "statusCleared", amount: -50000, total: -50000, balanceAmount: 600000, createdAt: iso(6), description: "Penarikan ke bank" },
    { _id: "inv07", inv_number: "INV-MGT-7", type: "typeMismatchP", status: "statusCleared", amount: -1000, total: -1000, balanceAmount: 599000, createdAt: iso(7), description: "Selisih" },
    { _id: "inv08", inv_number: "INV-MGT-8", type: "typeAddBalance", status: "statusPending", amount: 100000, total: 100000, balanceAmount: null, createdAt: iso(8), description: "Top up menunggu" },
  ]
}

describe("finance sync", () => {
  it("reconciles every observed type + unknown; PII stripped; balance = newest cleared balanceAmount; running balance consistent", async () => {
    const t = await checkoutGerai("financeall")
    const { non, cod } = await issuedPair(t)
    mockInvoices.push(...fixtures(non, cod))
    const r = await t.vault.financeSync(t.tenantId, "manual")
    expect(r).toMatchObject({ ok: true, value: { pages: 1, rows: 8, newRows: 8, gaps: 0, balance: 599000, capped: false, error: null } })
    const s = await runInDurableObject(t.vault, (_i, st) => {
      const sql = st.storage.sql
      return {
        ship: sql.exec<Record<string, number | null>>("SELECT slug, provider_reconciled_cost_idr, reconciled_provider_cod_credit_idr, reconciled_extra_adjustment_idr, quote_drift FROM shipments ORDER BY slug").toArray(),
        mirror: sql.exec<{ invoice_id: string; link_state: string; raw_json: string }>("SELECT invoice_id, link_state, raw_json FROM mengantar_invoice_mirror ORDER BY invoice_id").toArray(),
        disc: sql.exec<{ kind: string; shipment_slug: string; detail: string }>("SELECT kind, shipment_slug, detail FROM finance_discrepancies ORDER BY kind").toArray(),
        bal: sql.exec<{ synced_balance_idr: number }>("SELECT synced_balance_idr FROM mengantar_connections").one().synced_balance_idr,
        feeText: sql.exec<{ cod_fee_raw_text: string }>("SELECT cod_fee_raw_text FROM mengantar_invoice_subitems WHERE invoice_id = 'inv03' AND idx = 0").one().cod_fee_raw_text,
      }
    })
    const byslug = Object.fromEntries(s.ship.map((x) => [x.slug as unknown as string, x]))
    expect(byslug[non.slug]).toMatchObject({ provider_reconciled_cost_idr: 10000, reconciled_extra_adjustment_idr: 14000 })
    expect(byslug[cod.slug]).toMatchObject({ reconciled_provider_cod_credit_idr: 140000 })
    expect(s.bal).toBe(599000)
    expect(s.feeText).toBe("4995.5")
    const states = Object.fromEntries(s.mirror.map((m) => [m.invoice_id, m.link_state]))
    expect(states).toMatchObject({ inv01: "not_applicable", inv02: "linked", inv03: "partial", inv04: "linked", inv05: "linked", inv06: "not_applicable", inv07: "unknown_type", inv08: "not_applicable" })
    expect(JSON.stringify(s.mirror)).not.toMatch(/Rina|085712348821|Pakaian|Rekening Contoh|\*{6}7890|paymentSettings/)
    const kinds = s.disc.map((d) => d.kind)
    expect(kinds).toContain("unknown_type")
    expect(kinds).toContain("unmatched")
    // AGENTS.md §2: the owner reads no raw Mengantar type or description.
    expect(s.disc.find((d) => d.kind === "unknown_type")!.detail).toBe("Jenis mutasi ini belum dikenali. Cek di aplikasi Mengantar.")
    // Re-sync is idempotent: same amounts, no new rows.
    const again = await t.vault.financeSync(t.tenantId, "cron")
    expect(again).toMatchObject({ ok: true, value: { newRows: 0, balance: 599000 } })
    // A pending→cleared refresh re-reads already-mirrored rows: every per-INV amount stays SET, never added twice.
    mockInvoices[7]!.status = "statusCleared"
    mockInvoices[7]!.balanceAmount = 699000
    expect(await t.vault.financeSync(t.tenantId, "pending_rescan")).toMatchObject({ ok: true, value: { balance: 699000 } })
    const after = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<Record<string, number>>("SELECT slug, provider_reconciled_cost_idr AS cost, reconciled_provider_cod_credit_idr AS credit, reconciled_extra_adjustment_idr AS extra FROM shipments ORDER BY slug").toArray())
    const a = Object.fromEntries(after.map((x) => [x.slug as unknown as string, x]))
    expect(a[non.slug]).toMatchObject({ cost: 10000, extra: 14000 })
    expect(a[cod.slug]).toMatchObject({ credit: 140000 })
  })

  it("a balance gap is flagged as Selisih, never smoothed; one from before the first order is none", async () => {
    const t = await checkoutGerai("financegap")
    const open = () => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ id: string }>("SELECT invoice_id AS id FROM finance_discrepancies WHERE kind = 'balance_gap' AND resolved_at IS NULL").toArray().map((x) => x.id))
    mockInvoices.push(
      { _id: "g1", type: "typeAddBalance", status: "statusCleared", amount: 100000, balanceAmount: 100000, createdAt: iso(1) },
      { _id: "g2", type: "typeWithdraw", status: "statusCleared", amount: -30000, balanceAmount: 75000, createdAt: iso(2) },
    )
    const sync = () => t.vault.financeSync(t.tenantId, "cron")
    expect([await sync(), await open()]).toMatchObject([{ ok: true, value: { gaps: 0, balance: 75000 } }, []])
    await issuedPair(t)
    expect([await sync(), await open()]).toMatchObject([{ ok: true, value: { gaps: 1, balance: 75000 } }, ["g2"]])
    // One that an earlier version left open is closed by the next sync.
    await sentAt(t, Date.parse(iso(10)))
    expect([await sync(), await open()]).toMatchObject([{ ok: true, value: { gaps: 0, balance: 75000 } }, []])
  })

  it("stores Mengantar's current balance even when the newest movement has no balanceAmount; no gap is claimed across it", async () => {
    const t = await checkoutGerai("financesaldo")
    mockInvoices.push(
      { _id: "c1", type: "typeAddBalance", status: "statusCleared", amount: 100000, balanceAmount: 100000, createdAt: iso(1) },
      { _id: "c2", type: "typeReconciliation", status: "statusCleared", amount: 50000, createdAt: iso(2), subItems: [] },
      { _id: "c3", type: "typeWithdraw", status: "statusCleared", amount: 30000, balanceAmount: 120000, createdAt: iso(3) },
      { _id: "c4", type: "typeReconciliation", status: "statusCleared", amount: 25000, createdAt: iso(4), subItems: [] },
    )
    mockFaults.currentBalance = 145000.4
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { gaps: 0, balance: 145000 } })
    expect(await t.vault.financeSync(t.tenantId, "pending_rescan")).toMatchObject({ ok: true, value: { balance: 145000 } })
    mockFaults.currentBalance = 0
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { balance: 0 } })
  })

  it("a top-up that cleared after later invoices is no gap; a missing mutation still is", async () => {
    const t = await checkoutGerai("financetelat")
    await issuedPair(t)
    mockInvoices.push(
      { _id: "l1", type: "typeAddBalance", status: "statusCleared", amount: 100000, balanceAmount: 100000, createdAt: iso(1), updatedAt: iso(1) },
      { _id: "l2", type: "typeAddBalance", status: "statusCleared", amount: 50000, balanceAmount: 140000, createdAt: iso(2), updatedAt: iso(5) },
      { _id: "l3", type: "typePayment", status: "statusCleared", amount: 10000, balanceAmount: 90000, createdAt: iso(3), updatedAt: iso(3), description: "Payment", subItems: [] },
      { _id: "l4", type: "typeWithdraw", status: "statusCleared", amount: 20000, balanceAmount: 120000, createdAt: iso(6), updatedAt: iso(6) },
    )
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { gaps: 0 } })
    mockInvoices.push({ _id: "l5", type: "typeWithdraw", status: "statusCleared", amount: 20000, balanceAmount: 93000, createdAt: iso(7), updatedAt: iso(7) })
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { gaps: 1 } })
  })

  it("a page that fails mid-sync is continued by the next run, never skipped", async () => {
    const t = await checkoutGerai("financeputus")
    for (let i = 0; i < 120; i++) mockInvoices.push({ _id: `h${String(i).padStart(3, "0")}`, type: "typeWithdraw", status: "statusCleared", amount: 0, balanceAmount: 1000, createdAt: iso(i) })
    const count = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM mengantar_invoice_mirror").one().c)
    mockFaults.invoices = "error_on_cursor"
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { pages: 1, error: expect.any(String) } })
    expect(await count()).toBe(50)
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { capped: false, error: null } })
    expect(await count()).toBe(120)
    const cursor = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ c: string | null }>("SELECT backfill_cursor AS c FROM finance_sync_state WHERE id = 1").one().c)
    expect(cursor).toBeNull()
  })

  it("a failed catch-up over a complete history re-reads only up to the known rows, without a false Selisih", async () => {
    const t = await checkoutGerai("financesusul")
    const row = (i: number) => ({ _id: `k${String(i).padStart(3, "0")}`, type: "typeWithdraw", status: "statusCleared", amount: 0, balanceAmount: 1000, createdAt: iso(i) })
    for (let i = 0; i < 300; i++) mockInvoices.push(row(i))
    for (let i = 0; i < 2; i++) await t.vault.financeSync(t.tenantId, "cron")
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { pages: 1, capped: false } })
    for (let i = 300; i < 360; i++) mockInvoices.push(row(i))
    mockFaults.invoices = "error_on_cursor"
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: expect.any(String) } })
    // Page 1 (known), the interrupted page 2 with the last 10 new rows, and one fully known page: done.
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { pages: 3, newRows: 10, capped: false } })
    const open = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE resolved_at IS NULL").one().n)
    expect(open).toBe(0)
  })

  it("a payment links by the order number in the sub-item description while the INV has no AWB yet", async () => {
    const t = await checkoutGerai("financenomor")
    const { non } = await issuedPair(t)
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET awb_number = NULL WHERE slug = ?", non.slug))
    mockInvoices.push({ _id: "o1", type: "typePayment", status: "statusCleared", amount: 10000, balanceAmount: 90000, createdAt: iso(1), description: "Payment for Non-COD batch B-1", subItems: [{ type: "typePayment", description: non.mengantar_order_code, amount: -10000, cnote_no: non.awb_number }] })
    await t.vault.financeSync(t.tenantId, "cron")
    const r = await runInDurableObject(t.vault, (_i, st) => ({
      cost: st.storage.sql.exec<{ c: number | null }>("SELECT provider_reconciled_cost_idr AS c FROM shipments WHERE slug = ?", non.slug).one().c,
      sub: st.storage.sql.exec<{ order_code: string; shipment_slug: string }>("SELECT order_code, shipment_slug FROM mengantar_invoice_subitems WHERE invoice_id = 'o1'").one(),
      open: st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE kind = 'unmatched'").one().n,
    }))
    expect(r).toEqual({ cost: 10000, sub: { order_code: non.mengantar_order_code, shipment_slug: non.slug }, open: 0 })
  })

  it("a failed withdrawal is final: it moves no balance and does not make a sync read another page", async () => {
    const t = await checkoutGerai("financegagal")
    for (let i = 0; i < 60; i++) mockInvoices.push({ _id: `w${i}`, type: "typeWithdraw", status: i === 59 ? "statusFailed" : "statusCleared", amount: 0, balanceAmount: i === 59 ? undefined : 1000, createdAt: iso(i) })
    await t.vault.financeSync(t.tenantId, "cron")
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { pages: 1, gaps: 0, balance: 1000 } })
  })

  it("Laba Kas: counted only after reconciliation; Non-COD uses the reconciled total debit", async () => {
    const t = await checkoutGerai("financelaba")
    const { non, cod } = await issuedPair(t)
    const before = ((await (await appGet("/dashboard", t.cookie)).json()) as { data: { data: { kpi: { cash_profit_idr: number | null; cashProfitPending: number } } } }).data.data.kpi
    // Two paid INVs, none settled: Laba Kas is unknown (null), not Rp0.
    expect(before).toMatchObject({ cash_profit_idr: null, cashProfitPending: 2 })
    mockInvoices.push(...fixtures(non, cod).slice(0, 3))
    await t.vault.financeSync(t.tenantId, "manual")
    const after = ((await (await appGet("/dashboard", t.cookie)).json()) as { data: { data: { kpi: { cash_profit_idr: number; cashProfitPending: number } } } }).data.data.kpi
    const due = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ d: number }>("SELECT counter_due_idr AS d FROM shipments WHERE slug = ?", non.slug).one().d)
    // Non-COD: due − 10.000 debit; COD: 140.000 credit − 144.589 payable + 3.000 packing.
    expect(after).toMatchObject({ cashProfitPending: 0, cash_profit_idr: due - 10000 + (140000 - 144589 + 3000) })
  })

  it("bounded: at most 5 pages per run; stops at the first fully-known final page", async () => {
    const t = await checkoutGerai("financepages")
    for (let i = 0; i < 400; i++) mockInvoices.push({ _id: `p${String(i).padStart(4, "0")}`, type: "typeWithdraw", status: "statusCleared", amount: -1, balanceAmount: 1000 - i, createdAt: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString() })
    const r1 = await t.vault.financeSync(t.tenantId, "cron")
    expect(r1).toMatchObject({ ok: true, value: { pages: 5, rows: 250, capped: true } })
    const calls = mockSeller.invoiceCalls
    const r2 = await t.vault.financeSync(t.tenantId, "cron")
    // The newest page is known and final → then the backfill continues where run 1 stopped (rows 149..0).
    expect(r2).toMatchObject({ ok: true, value: { pages: 4, newRows: 150, capped: false } })
    expect(mockSeller.invoiceCalls - calls).toBe(4)
    const mirrored = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM mengantar_invoice_mirror").one().n)
    expect(mirrored).toBe(400)
    // Fully read: the "more than 5 pages" notice is resolved.
    const open = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE invoice_id = 'sync' AND resolved_at IS NULL").one().n)
    expect(open).toBe(0)
    const r3 = await t.vault.financeSync(t.tenantId, "cron")
    expect(r3).toMatchObject({ ok: true, value: { pages: 1, newRows: 0 } })
  })

  it("money from before the first order sent opens no Selisih and drops an old one; later or undated money does", async () => {
    const t = await checkoutGerai("financeakunlama")
    const sql = <R>(fn: (s: SqlStorage) => R) => runInDurableObject(t.vault, (_i, s) => fn(s.storage.sql))
    const open = () => sql((s) => s.exec<{ id: string; kind: string }>("SELECT invoice_id AS id, kind FROM finance_discrepancies WHERE resolved_at IS NULL ORDER BY invoice_id").toArray().map((x) => `${x.id} ${x.kind}`))
    const row = (id: string, createdAt: string | undefined, o: object = {}) => ({ _id: id, type: "typePayment", status: "statusCleared", amount: 9000, createdAt, description: "Payment for Non-COD batch B-9", subItems: [{ cnote_no: "JX0000000001", amount: -9000 }], ...o })
    const berat = { description: "Biaya penyesuaian berat", subItems: undefined }
    const baru = { type: "typeMismatchP", subItems: undefined }
    const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString()
    // No order sent yet: everything is from before, also what is younger than a draft or an INV cancelled as a draft.
    const draft = await readyInv(t)
    expect((await post(`/shipments/${await readyInv(t)}/cancel`, t.cookie, { reason: "salah input" })).status).toBe(200)
    await sql((s) => void s.exec("UPDATE shipments SET created_at = ?", Date.parse(day(-60))))
    mockInvoices.push(row("lama", day(-90)), row("lamaberat", day(-50), berat), row("lamajenis", day(-40), baru), row("lamabayar", day(-1)))
    await t.vault.financeSync(t.tenantId, "cron")
    expect(await open()).toEqual([])
    // An earlier version left these open.
    for (const [id, kind, slug] of [["lama", "unmatched", "#0"], ["lamaberat", "adjustment", ""], ["lamajenis", "unknown_type", ""]] as const)
      await sql((s) => void s.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, created_at) VALUES (?1, ?1, ?2, ?3, 1)", id, kind, slug))
    await post(`/shipments/${draft}/payment`, t.cookie, { method: "qris" }, `f-${draft}`)
    expect((await post(`/shipments/${draft}/dispatch`, t.cookie, {})).status).toBe(200)
    mockInvoices.length = 0
    mockInvoices.push(row("baru", day(1)), row("barujenis", day(1), baru), row("lamabayar", day(-1)), row("tanpatanggal", undefined))
    await t.vault.financeSync(t.tenantId, "cron")
    expect(await open()).toEqual(["baru unmatched", "barujenis unknown_type", "tanpatanggal unmatched"])
    // The old rows stay in Mutasi as not matched.
    expect(await sql((s) => s.exec<{ l: string }>("SELECT link_state AS l FROM mengantar_invoice_mirror WHERE invoice_id LIKE 'lama%' ORDER BY invoice_id").toArray().map((x) => x.l))).toEqual(["unlinked", "unlinked", "unlinked", "unknown_type"])
  })

  it("a payment read before its INV had an order number is matched later, without Mengantar sending it again; the Selisih names the order", async () => {
    const t = await checkoutGerai("financesusulan")
    const { non } = await issuedPair(t)
    // The gerai's first order, by a clock 0.6 s ahead of Mengantar's.
    await sentAt(t, Date.parse(iso(1)) + 600)
    const sql = <R>(fn: (s: SqlStorage) => R) => runInDurableObject(t.vault, (_i, s) => fn(s.storage.sql))
    const cost = () => sql((s) => s.exec<{ v: number | null }>("SELECT provider_reconciled_cost_idr AS v FROM shipments WHERE slug = ?", non.slug).one().v)
    const open = () => sql((s) => s.exec<{ detail: string }>("SELECT detail FROM finance_discrepancies WHERE invoice_id = 'susul' AND kind = 'unmatched' AND resolved_at IS NULL").toArray().map((x) => x.detail))
    await sql((s) => void s.exec("UPDATE shipments SET awb_number = NULL, mengantar_order_code = NULL WHERE slug = ?", non.slug))
    mockInvoices.push({ _id: "susul", type: "typePayment", status: "statusCleared", amount: 10000, createdAt: iso(1), description: "Payment for Non-COD batch B-1", subItems: [{ description: non.mengantar_order_code, amount: -10000 }] })
    await t.vault.financeSync(t.tenantId, "cron")
    expect([await cost(), await open()]).toEqual([null, [`Pembayaran untuk nomor order ${non.mengantar_order_code} tidak ditemukan di gerai ini`]])
    await sql((s) => void s.exec("UPDATE shipments SET mengantar_order_code = ? WHERE slug = ?", non.mengantar_order_code, non.slug))
    mockInvoices.length = 0
    for (let i = 0; i < 2; i++) await t.vault.financeSync(t.tenantId, "cron")
    expect([await cost(), await open()]).toEqual([10000, []])
  })

  it("pending/expired invoices never move money; only statusCleared does; unmatched refunds are flagged", async () => {
    const t = await checkoutGerai("financependng")
    const { cod } = await issuedPair(t)
    mockInvoices.push({ _id: "pend1", type: "typeReconciliation", status: "statusPending", amount: 140000, balanceAmount: null, createdAt: iso(1), subItems: [{ cnote_no: cod.awb_number, amount: 140000 }] })
    mockInvoices.push({ _id: "ref1", type: "typeRefund", status: "statusCleared", amount: 5000, balanceAmount: 19000, createdAt: iso(2), description: "Claim approved for order NOTOURS0001" })
    await t.vault.financeSync(t.tenantId, "manual")
    const s1 = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ c: number | null }>("SELECT reconciled_provider_cod_credit_idr AS c FROM shipments WHERE slug = ?", cod.slug).one().c)
    expect(s1).toBeNull()
    const unmatched = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE invoice_id = 'ref1' AND kind = 'unmatched'").one().n)
    expect(unmatched).toBe(1)
    mockInvoices[0]!.status = "statusCleared"
    mockInvoices[0]!.balanceAmount = 154000
    await new Promise((r) => setTimeout(r, 0))
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE finance_sync_state SET last_manual_at = 0"))
    await t.vault.financeSync(t.tenantId, "pending_rescan")
    const s2 = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ c: number | null }>("SELECT reconciled_provider_cod_credit_idr AS c FROM shipments WHERE slug = ?", cod.slug).one().c)
    expect(s2).toBe(140000)
  })

  it("return debit with null-amount sub-items counts the invoice once; refund/return match via sub-item ORDER_ID (Sol delta C-6/C-7)", async () => {
    const t = await checkoutGerai("financesub")
    const { non, cod } = await issuedPair(t)
    mockInvoices.push({ _id: "rt1", type: "typePayment", status: "statusCleared", amount: -5000, balanceAmount: 9000, createdAt: iso(1), description: "Payment for returned order X-UNKNOWN", subItems: [{ ORDER_ID: non.mengantar_order_code }, { ORDER_ID: non.mengantar_order_code }] })
    mockInvoices.unshift({ _id: "rf1", type: "typeRefund", status: "statusCleared", amount: 20000, balanceAmount: 29000, createdAt: iso(2), description: "Claim approved", subItems: [{ ORDER_ID: cod.mengantar_order_code, amount: 20000 }] })
    await t.vault.financeSync(t.tenantId, "manual")
    const extra = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ x: number | null }>("SELECT reconciled_extra_adjustment_idr AS x FROM shipments WHERE slug = ?", non.slug).one().x)
    expect(await extra()).toBe(5000)
    // Re-reading the same invoices never inflates it.
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE finance_sync_state SET last_manual_at = 0"))
    await t.vault.financeSync(t.tenantId, "pending_rescan")
    expect(await extra()).toBe(5000)
    const links = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ invoice_id: string; shipment_slug: string | null }>("SELECT invoice_id, shipment_slug FROM mengantar_invoice_subitems WHERE invoice_id IN ('rt1','rf1')").toArray())
    expect(links.filter((l) => l.invoice_id === "rf1").map((l) => l.shipment_slug)).toEqual([cod.slug])
    expect(links.filter((l) => l.invoice_id === "rt1").every((l) => l.shipment_slug === non.slug)).toBe(true)
    const unmatched = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE invoice_id IN ('rt1','rf1') AND kind = 'unmatched'").one().n)
    expect(unmatched).toBe(0)
  })

  it("refund sub-items link to their own INV each; a mixed known/unknown return uses the invoice amount once (Sol R2 #11/#12)", async () => {
    const t = await checkoutGerai("financecampur")
    const { non, cod } = await issuedPair(t)
    mockInvoices.push({ _id: "rf2", type: "typeRefund", status: "statusCleared", amount: 30000, balanceAmount: 44000, createdAt: iso(1), description: "Claims approved", subItems: [{ ORDER_ID: cod.mengantar_order_code, amount: 20000 }, { ORDER_ID: non.mengantar_order_code, amount: 10000 }, { ORDER_ID: "NOTOURS-9", amount: 0 }] })
    mockInvoices.unshift({ _id: "rt2", type: "typePayment", status: "statusCleared", amount: -5000, balanceAmount: 39000, createdAt: iso(2), description: `Payment for returned order ${non.awb_number}`, subItems: [{ cnote_no: non.awb_number, amount: -1000 }, { cnote_no: non.awb_number }] })
    await t.vault.financeSync(t.tenantId, "manual")
    const links = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ idx: number; shipment_slug: string | null }>("SELECT idx, shipment_slug FROM mengantar_invoice_subitems WHERE invoice_id = 'rf2' ORDER BY idx").toArray())
    expect(links.map((l) => l.shipment_slug)).toEqual([cod.slug, non.slug, null])
    const flags = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE invoice_id = 'rf2' AND kind = 'unmatched'").one().n)
    expect(flags).toBe(1)
    const extra = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ x: number | null }>("SELECT reconciled_extra_adjustment_idr AS x FROM shipments WHERE slug = ?", non.slug).one().x)
    expect(extra).toBe(5000)
  })

  it("a refund with one amount-only sub-item still matches by its description (Sol R3 #5)", async () => {
    const t = await checkoutGerai("financedeskripsi")
    const { cod } = await issuedPair(t)
    mockInvoices.push({ _id: "rf3", type: "typeRefund", status: "statusCleared", amount: 20000, balanceAmount: 34000, createdAt: iso(1), description: `Claim approved for damaged or lost order ${cod.awb_number}`, subItems: [{ amount: 20000 }] })
    await t.vault.financeSync(t.tenantId, "manual")
    const link = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ s: string | null }>("SELECT shipment_slug AS s FROM mengantar_invoice_subitems WHERE invoice_id = 'rf3'").one().s)
    expect(link).toBe(cod.slug)
  })

  it("daily pending rescan reaches an old pending invoice behind > 250 newer cleared rows (Sol delta C-3)", { timeout: 40_000 }, async () => {
    const t = await checkoutGerai("financelapar")
    const { cod } = await issuedPair(t)
    const day = (d: number, m = 0) => new Date(Date.UTC(2026, 9, d, 1, m)).toISOString()
    // Newest first in the mock: 300 cleared top-ups over later days, then the old pending COD credit.
    mockInvoices.push({ _id: "oldpend", type: "typeReconciliation", status: "statusPending", amount: 140000, balanceAmount: null, createdAt: day(1), subItems: [{ cnote_no: cod.awb_number, amount: 140000 }] })
    for (let i = 0; i < 300; i++) mockInvoices.push({ _id: `top-${i}`, type: "typeAddBalance", status: "statusCleared", amount: 1000, balanceAmount: 1000 * (i + 1), createdAt: day(2 + Math.floor(i / 60), i % 60) })
    mockInvoices.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    // Mirror everything once (the backfill reads all pages over a few runs).
    for (let i = 0; i < 4; i++) {
      await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE finance_sync_state SET last_manual_at = 0"))
      await t.vault.financeSync(t.tenantId, "cron")
    }
    // A newer pending row keeps "today" out of the range; the old row clears at Mengantar.
    mockInvoices.find((x) => x._id === "oldpend")!.status = "statusCleared"
    mockInvoices.find((x) => x._id === "oldpend")!.balanceAmount = 440000
    const credit = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ c: number | null }>("SELECT reconciled_provider_cod_credit_idr AS c FROM shipments WHERE slug = ?", cod.slug).one().c)
    for (let run = 0; run < 3 && (await credit()) === null; run++) await t.vault.financeSync(t.tenantId, "pending_rescan")
    expect(await credit()).toBe(140000)
  })

  it("triggers: manual 1 per 30 s (Indonesian 429), +60 s after a mutation, cron fan-out, daily pending rescan; Kasir 403", async () => {
    const t = await checkoutGerai("financetrig")
    mockInvoices.push({ _id: "t1", type: "typeAddBalance", status: "statusPending", amount: 50000, balanceAmount: null, createdAt: iso(1) })
    expect((await post("/finance/sync", t.cookie, {})).status).toBe(200)
    const limited = await post("/finance/sync", t.cookie, {})
    expect(limited.status).toBe(429)
    expect(((await limited.json()) as { error: { message: string } }).error.message).toBe("Sinkronisasi baru saja dijalankan. Coba lagi dalam 30 detik.")
    const t0 = Date.now()
    expect(await t.vault.financeSync(t.tenantId, "manual", t0 + 31_000)).toMatchObject({ ok: true })
    // A dispatch arms `finance_sync` at +60 s.
    const s = await readyInv(t)
    await post(`/shipments/${s}/dispatch`, t.cookie, {})
    const due = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ due_at: number }>("SELECT due_at FROM vault_timers WHERE name = 'finance_sync'").one().due_at)
    expect(due - Date.now()).toBeGreaterThan(30_000)
    expect(due - Date.now()).toBeLessThanOrEqual(60_000)
    const calls = mockSeller.invoiceCalls
    await t.vault.runTimers(due + 1)
    expect(mockSeller.invoiceCalls).toBeGreaterThan(calls)
    // Pending rescan: the pending top-up clears later and is picked up by its date range.
    mockInvoices[0]!.status = "statusCleared"
    mockInvoices[0]!.balanceAmount = 50000
    expect(await t.vault.financeSync(t.tenantId, "pending_rescan")).toMatchObject({ ok: true, value: { balance: 50000 } })
    // Cron fan-out: one message per active connected gerai.
    const { enqueueFinanceSync } = await import("../../src/cron/finance")
    await env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', 's', ?1, 1)").bind(t.tenantId).run()
    expect(await enqueueFinanceSync(env, "cron")).toBeGreaterThanOrEqual(1)
    const k = await appUser("kasir.keuangan@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect((await appGet("/finance", k.cookie)).status).toBe(403)
    expect((await post("/finance/sync", k.cookie, {})).status).toBe(403)
  })

  it("live Mengantar prod shapes: float balanceAmount, positive debits, negative claim refunds, typeAddBalance.total, ±Rp1 residue, and DELETE /order typeRefund (TASK-604)", async () => {
    const t = await checkoutGerai("financelive")
    const { non, cod } = await issuedPair(t)
    // Open approved claims on `non` and `cod`: neither a returned-order claim nor a `DELETE /order` refund pays them.
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec(
        "INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, created_by, created_at, updated_at) VALUES ('clm-live-non', ?, ?, 'rusak', 'approved', 'u1', 1, 1), ('clm-live-cod', ?, ?, 'hilang', 'approved', 'u1', 1, 1)",
        t.tenantId,
        non.slug,
        t.tenantId,
        cod.slug,
      )
    })
    // Mirrors exact live production `/invoices` payloads captured 2026-11-26:
    // - typeAddBalance: `total` (96610) is credited (not `amount` 95787), balance carries `.6478313487` float residue.
    // - typePayment: positive `amount` (51800) debits balance; subItems[].amount is negative on Non-COD batch.
    // - typeRefund (claim): negative `amount` (-36999) credits balance; for a returned order: links to `cod`, does NOT mark its claim paid (TARIF-10).
    // - typeRefund (DELETE /order): positive `amount` (+10500), `"Return for deleted Non-COD order <ORDER_ID> from batch <BATCH>"` -> links to `non`, does NOT mark claim paid.
    // - typeWithdraw: positive `amount` (20000) debits balance.
    mockInvoices.push(
      { _id: "lv1", type: "typeAddBalance", status: "statusCleared", amount: 95787, total: 96610, balanceAmount: 96610.6478313487, createdAt: iso(1) },
      { _id: "lv2", type: "typePayment", status: "statusCleared", amount: 10500, total: 10500, balanceAmount: 86110.6478313487, createdAt: iso(2), description: "Payment for Non-COD batch B-LIVE", subItems: [{ cnote_no: non.awb_number, ORDER_ID: non.mengantar_order_code, amount: -10500, estimatedSpecialPrice: 10500 }] },
      { _id: "lv3", type: "typePayment", status: "statusCleared", amount: 51800, total: 51800, balanceAmount: 34310, createdAt: iso(3), description: `Payment for returned order ${non.awb_number}` },
      { _id: "lv4", type: "typeRefund", status: "statusCleared", amount: -36999, total: -36999, balanceAmount: 71309.6478313487, createdAt: iso(4), description: `Claim approved for returned order ${cod.awb_number}` },
      { _id: "lv5", type: "typeRefund", status: "statusCleared", amount: 10500, total: 10500, balanceAmount: 81810, createdAt: iso(5), description: `Return for deleted Non-COD order ${non.mengantar_order_code} from batch B-LIVE` },
      { _id: "lv6", type: "typeWithdraw", status: "statusCleared", amount: 20000, total: 20000, balanceAmount: 61810, createdAt: iso(6) },
    )
    const r = await t.vault.financeSync(t.tenantId, "manual")
    expect(r).toMatchObject({ ok: true, value: { rows: 6, gaps: 0, balance: 61810, error: null } })
    const state = await runInDurableObject(t.vault, (_i, st) => ({
      mirror: st.storage.sql.exec<{ invoice_id: string; amount_idr: number; balance_amount_idr: number; link_state: string }>("SELECT invoice_id, amount_idr, balance_amount_idr, link_state FROM mengantar_invoice_mirror ORDER BY invoice_id").toArray(),
      claims: st.storage.sql.exec<{ id: string; status: string; paid_invoice_id: string | null }>("SELECT id, status, paid_invoice_id FROM shipment_claims ORDER BY id").toArray(),
      unmatched: st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE kind = 'unmatched' AND resolved_at IS NULL").one().n,
      bal: st.storage.sql.exec<{ b: number | null }>("SELECT synced_balance_idr AS b FROM mengantar_connections").one().b,
    }))
    expect(state.bal).toBe(61810)
    expect(state.unmatched).toBe(0)
    // Both refunds linked to their INV; no open claim was marked paid.
    expect(state.claims).toEqual([
      { id: "clm-live-cod", status: "approved", paid_invoice_id: null },
      { id: "clm-live-non", status: "approved", paid_invoice_id: null },
    ])
    const byId = Object.fromEntries(state.mirror.map((m) => [m.invoice_id, m]))
    expect(byId.lv1).toMatchObject({ amount_idr: 96610, balance_amount_idr: 96611 })
    expect(byId.lv2).toMatchObject({ amount_idr: -10500, balance_amount_idr: 86111, link_state: "linked" })
    expect(byId.lv3).toMatchObject({ amount_idr: -51800, balance_amount_idr: 34310, link_state: "linked" })
    expect(byId.lv4).toMatchObject({ amount_idr: 36999, balance_amount_idr: 71310, link_state: "linked" })
    expect(byId.lv5).toMatchObject({ amount_idr: 10500, balance_amount_idr: 81810, link_state: "linked" })
    expect(byId.lv6).toMatchObject({ amount_idr: -20000, balance_amount_idr: 61810 })

    // A real gap >= Rp2 is still flagged (never masked by the ±Rp1 float tolerance).
    mockInvoices.push({ _id: "lv7", type: "typeWithdraw", status: "statusCleared", amount: 10000, total: 10000, balanceAmount: 51812, createdAt: iso(7) })
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE finance_sync_state SET last_manual_at = 0"))
    expect(await t.vault.financeSync(t.tenantId, "manual")).toMatchObject({ ok: true, value: { gaps: 1, balance: 51812 } })
  })

  it("pending_rescan reads only invoices changed since its mark (updatedSince), then moves the mark (TASK-744)", async () => {
    const t = await checkoutGerai("financeubah")
    mockInvoices.push({ _id: "u1", type: "typeAddBalance", status: "statusPending", amount: 50000, balanceAmount: null, createdAt: "2026-10-01T02:00:00.000Z", updatedAt: "2026-10-01T02:00:00.000Z" })
    await t.vault.financeSync(t.tenantId, "manual")
    // Cleared weeks later: only its updatedAt moves, its creation date does not.
    Object.assign(mockInvoices[0]!, { status: "statusCleared", balanceAmount: 50000, updatedAt: "2026-11-20T03:00:00.000Z" })
    expect(await t.vault.financeSync(t.tenantId, "pending_rescan")).toMatchObject({ ok: true, value: { balance: 50000, rows: 1 } })
    expect(lastInvoiceQuery.updatedSince).toBe("2026-10-01T01:55:00.000Z")
    const mark = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ r: string; c: string | null }>("SELECT rescan_range AS r, rescan_cursor AS c FROM finance_sync_state WHERE id = 1").one())
    expect(JSON.parse(mark.r)).toEqual({ updatedSince: "2026-11-20T02:55:00.000Z" })
    expect(mark.c).toBeNull()
    // The next pass starts from that mark: the unchanged row comes back only inside the 5-minute overlap.
    await t.vault.financeSync(t.tenantId, "pending_rescan")
    expect(lastInvoiceQuery.updatedSince).toBe("2026-11-20T02:55:00.000Z")
  })

  it("a capped updatedSince pass continues from its cursor and then moves the mark past what it read (TASK-744)", { timeout: 40_000 }, async () => {
    const t = await checkoutGerai("financebanyak")
    const at = (i: number) => new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString()
    mockInvoices.push({ _id: "pend-old", type: "typeAddBalance", status: "statusPending", amount: 1000, balanceAmount: null, createdAt: at(0), updatedAt: at(0) })
    await t.vault.financeSync(t.tenantId, "manual")
    for (let i = 1; i <= 1100; i++) mockInvoices.push({ _id: `chg-${i}`, type: "typeAddBalance", status: "statusCleared", amount: 1000, balanceAmount: 1000 * i, createdAt: at(i), updatedAt: at(i) })
    const first = await t.vault.financeSync(t.tenantId, "pending_rescan")
    expect(first).toMatchObject({ ok: true, value: { capped: true } })
    const second = await t.vault.financeSync(t.tenantId, "pending_rescan")
    expect(second).toMatchObject({ ok: true, value: { capped: false } })
    const saved = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ r: string; c: string | null }>("SELECT rescan_range AS r, rescan_cursor AS c FROM finance_sync_state WHERE id = 1").one())
    expect(saved.c).toBeNull()
    // The newest change read was minute 1100: the next pass starts 5 minutes before it, not from the old mark.
    expect(JSON.parse(saved.r)).toEqual({ updatedSince: new Date(Date.parse(at(1100)) - 5 * 60_000).toISOString() })
  })

  it("pending_rescan discards legacy bare WIB rescan_range + stale cursor so 00:00–06:59 WIB rows are never dropped (TASK-604)", async () => {
    const t = await checkoutGerai("financerescan")
    // 2026-10-06T20:00:00.000Z is 2026-10-07 03:00 WIB: legacy code stored bare WIB date "2026-10-07" + a non-null cursor.
    mockInvoices.push({ _id: "pd1", type: "typeAddBalance", status: "statusPending", amount: 50000, total: 50000, balanceAmount: null, createdAt: "2026-10-06T20:00:00.000Z" })
    mockFaults.topBalance = 10500.4
    // Before any cleared row exists, top-level float `page.balance` populates `synced_balance_idr` cleanly.
    expect(await t.vault.financeSync(t.tenantId, "manual")).toMatchObject({ ok: true, value: { balance: 10500 } })
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE finance_sync_state SET rescan_range = ?, rescan_cursor = '50' WHERE id = 1", JSON.stringify({ startDate: "2026-10-07", endDate: "2026-10-07" }))
    })
    mockInvoices[0]!.status = "statusCleared"
    mockInvoices[0]!.balanceAmount = 50000
    expect(await t.vault.financeSync(t.tenantId, "pending_rescan")).toMatchObject({ ok: true, value: { balance: 50000, rows: 1 } })
  })

  it("roundIdr and signedAmountIdr never emit -0 and claim descriptions mentioning 'deleted' still mark claims paid (TASK-604)", async () => {
    expect(Object.is(roundIdr(-0.3521686513), 0)).toBe(true)
    expect(Object.is(roundIdr("-0.4"), 0)).toBe(true)
    expect(Object.is(signedAmountIdr("typePayment", 0, 0), 0)).toBe(true)
    expect(Object.is(signedAmountIdr("typeWithdraw", -0, 0), 0)).toBe(true)
    expect(Object.is(signedAmountIdr("typeRefund", -0, 0), 0)).toBe(true)
    const t = await checkoutGerai("financeclaimdel")
    const { cod } = await issuedPair(t)
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE shipments SET mengantar_order_code = 'ORD_LIVE_99' WHERE slug = ?", cod.slug)
      st.storage.sql.exec(
        "INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, created_by, created_at, updated_at) VALUES ('clm-del-word', ?, ?, 'rusak', 'approved', 'u1', 1, 1)",
        t.tenantId,
        cod.slug,
      )
    })
    mockInvoices.push({ _id: "clm1", type: "typeRefund", status: "statusCleared", amount: -15000, total: -15000, balanceAmount: 15000, createdAt: iso(1), description: "Claim approved for deleted item order ORD_LIVE_99" })
    await t.vault.financeSync(t.tenantId, "manual")
    const claim = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ status: string; paid_invoice_id: string | null }>("SELECT status, paid_invoice_id FROM shipment_claims WHERE id = 'clm-del-word'").one())
    expect(claim).toEqual({ status: "paid", paid_invoice_id: "clm1" })
  })

  it("pay-unpaid maps live Mengantar HTTP 400 'balance is not enough' (no code) to 402 INSUFFICIENT_BALANCE (TASK-604)", async () => {
    const t = await checkoutGerai("financelowbal")
    mockSeller.balanceIdr = 0
    const slug = await readyInv(t)
    const issued = ((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { state: string } }).data
    expect(issued.state).toBe("provider_unpaid_hold")
    mockFaults.payUnpaid = "live_low_balance"
    const res = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(res.status).toBe(402)
    expect(await res.json()).toMatchObject({
      ok: false,
      error: { code: "INSUFFICIENT_BALANCE", message: "Saldo Mengantar belum cukup. Isi saldo dulu, lalu coba lagi." },
    })
    // The refusal is followed by one balance read, so the page shows the current figure.
    expect(mockSeller.invoiceCalls).toBeGreaterThan(0)
  })
})
