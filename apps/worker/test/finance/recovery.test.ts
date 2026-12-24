// TASK-402 unpaid recovery and Saldo Aman (spec 09 §3, spec 02 §4): finance-triggered `payUnpaid` after a top-up
// sync, crash between call and record resolved by read-back (never a second call), reserve math linked to INVs,
// and the Non-COD pre-flight where a Kasir only ever sees a boolean.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { lastPayUnpaidKey, mockCreated, mockFaults, mockInvoices, mockSeller, resetMock } from "../../src/mengantar/mock"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

const iso = (m: number) => new Date(Date.UTC(2026, 10, 14, 2, m)).toISOString()
type Detail = { data: { shipment: { dispatch_state: string; awb_number: string | null }; preflight: { balance_sufficient: boolean | null; synced_balance_idr?: number | null; estimated_debit_idr?: number | null } } }
const detail = async (cookie: string, slug: string) => ((await (await appGet(`/shipments/${slug}`, cookie)).json()) as Detail).data

async function held(t: Awaited<ReturnType<typeof checkoutGerai>>) {
  mockSeller.balanceIdr = 0
  const slug = await readyInv(t)
  const r = ((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { state: string } }).data
  expect(r.state).toBe("provider_unpaid_hold")
  return slug
}

describe("unpaid recovery", () => {
  it("pay-unpaid sends its journal key as idempotencyKey (<= 50 chars) and reads the JT `data: <count>` answer (TASK-744)", async () => {
    const t = await checkoutGerai("pulihkunci")
    const slug = await held(t)
    mockSeller.balanceIdr = 100_000
    const r = ((await (await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).json()) as { data: { state: string } }).data
    expect(r.state).toBe("issued")
    const j = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ idempotency_key: string; state: string; error: string | null }>("SELECT idempotency_key, state, error FROM dispatch_journal WHERE op = 'pay_unpaid'").one())
    expect(lastPayUnpaidKey.value).toBe(j.idempotency_key)
    expect(j.idempotency_key.length).toBeLessThanOrEqual(50)
    expect(j.error).toBeNull()
  })

  it("after a lost answer the next payment re-sends the same key; an unresolved key is retired for a new one (TASK-744)", async () => {
    const t = await checkoutGerai("pulihulang")
    const slug = await held(t)
    mockSeller.balanceIdr = 100_000
    const pay = async () => (await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).status
    const firstKey = async () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ k: string }>("SELECT idempotency_key AS k FROM dispatch_journal WHERE op = 'pay_unpaid' ORDER BY created_at, rowid LIMIT 1").one().k)
    // 1. The answer is lost: unknown, read back unpaid.
    mockFaults.payUnpaid = "timeout"
    await pay()
    const k1 = await firstKey()
    expect(lastPayUnpaidKey.value).toBe(k1)
    // 2. Read-back only (no call): the batch is still unpaid, so the attempt is closed.
    const calls = mockSeller.payUnpaidCalls
    await pay()
    expect(mockSeller.payUnpaidCalls).toBe(calls)
    // 3. The next payment re-sends k1; Mengantar says it never finished, so k1 is retired.
    mockFaults.payUnpaid = "unresolved"
    await pay()
    expect(lastPayUnpaidKey.value).toBe(k1)
    // 4. Read-back only again, then 5. a new key pays the batch once.
    await pay()
    expect(await pay()).toBe(200)
    expect(lastPayUnpaidKey.value).not.toBe(k1)
    expect((await detail(t.cookie, slug)).shipment.dispatch_state).toBe("issued")
  })

  it("recoverUnpaid re-sends the lost key; a decided 4xx on a re-sent key retires it so a top-up can pay (TASK-744)", async () => {
    const t = await checkoutGerai("pulihotomatis")
    const slug = await held(t)
    mockSeller.balanceIdr = 100_000
    mockFaults.payUnpaid = "timeout"
    await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    const k1 = lastPayUnpaidKey.value
    // The automatic recovery (a minute later) closes the lost attempt by read-back, then pays with the same key.
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE dispatch_journal SET updated_at = updated_at - 120000"))
    mockFaults.payUnpaid = "live_low_balance"
    mockInvoices.push({ _id: "topx", type: "typeAddBalance", status: "statusCleared", amount: 100_000, balanceAmount: 100_000, createdAt: iso(1) })
    await t.vault.financeSync(t.tenantId, "cron")
    expect(lastPayUnpaidKey.value).toBe(k1)
    // Mengantar decided that key (low balance): the next payment uses a new key and pays.
    const r = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(r.status).toBe(200)
    expect(lastPayUnpaidKey.value).not.toBe(k1)
    expect((await detail(t.cookie, slug)).shipment.dispatch_state).toBe("issued")
  })

  it("409 IDEMPOTENCY_REQUEST_IN_PROGRESS is an unknown outcome: never reported as failed, the order is read back (TASK-744)", async () => {
    const t = await checkoutGerai("pulihjalan")
    const slug = await held(t)
    mockSeller.balanceIdr = 100_000
    mockFaults.payUnpaid = "in_progress"
    const res = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(res.status).not.toBe(402)
    const j = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ state: string }>("SELECT state FROM dispatch_journal WHERE op = 'pay_unpaid'").one().state)
    expect(j).not.toBe("failed")
    expect((await detail(t.cookie, slug)).shipment.dispatch_state).toBe("provider_unpaid_hold")
  })

  it("PAY_UNPAID_FAILED after the order was paid: the read-back issues the AWB, never reported as failed", async () => {
    const t = await checkoutGerai("pulihsebagian")
    const slug = await held(t)
    mockSeller.balanceIdr = 100_000
    mockFaults.payUnpaid = "failed_after_pay"
    expect((await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "issued", awb_number: expect.stringMatching(/^JT/) })
    expect(mockSeller.payUnpaidCalls).toBe(1)
  })

  it("PAY_UNPAID_FAILED with the order still unpaid: reported as failed, then the next click pays with a new key", async () => {
    const t = await checkoutGerai("pulihgagalbayar")
    const slug = await held(t)
    mockSeller.balanceIdr = 100_000
    mockFaults.payUnpaid = "failed_before_pay"
    const res = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(res.status).toBe(402)
    expect(await res.json()).toMatchObject({ error: { code: "PAY_UNPAID_FAILED" } })
    const k1 = lastPayUnpaidKey.value
    expect((await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect(lastPayUnpaidKey.value).not.toBe(k1)
    expect((await detail(t.cookie, slug)).shipment.dispatch_state).toBe("issued")
  })

  it("PAY_UNPAID_FAILED with an unreadable order stays unknown: the next click only reads back, never pays blind", async () => {
    const t = await checkoutGerai("pulihtakterbaca")
    const slug = await held(t)
    const code = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ c: string }>("SELECT mengantar_order_code AS c FROM shipments WHERE slug = ?", slug).one().c)
    mockSeller.balanceIdr = 100_000
    mockFaults.payUnpaid = "failed_after_pay"
    mockFaults.readBackFailFor = new Set([code])
    expect((await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).status).toBe(409)
    delete mockFaults.readBackFailFor
    expect((await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect(mockSeller.payUnpaidCalls).toBe(1)
  })

  it("top-up sync → held batch paid once by the system → AWB; owner notified; a second sync does not call again", async () => {
    const t = await checkoutGerai("pulihsatu")
    const slug = await held(t)
    mockSeller.balanceIdr = 100_000
    mockInvoices.push({ _id: "top1", type: "typeAddBalance", status: "statusCleared", amount: 100_000, balanceAmount: 100_000, createdAt: iso(1) })
    const r = await t.vault.financeSync(t.tenantId, "cron")
    expect(r).toMatchObject({ ok: true, value: { recovery: { paid: 1, skipped: 0 } } })
    expect(mockSeller.payUnpaidCalls).toBe(1)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "issued", awb_number: expect.stringMatching(/^JT/) })
    const notes = ((await (await appGet("/notifications", t.cookie)).json()) as { data: { items: Array<{ title: string }> } }).data.items
    expect(notes.map((n) => n.title)).toContain("1 kiriman yang menunggu saldo sudah terbit resinya")
    await t.vault.financeSync(t.tenantId, "cron")
    expect(mockSeller.payUnpaidCalls).toBe(1)
  })

  it("a suspended gerai's held batch is read back but never paid by the system; paid after it is active again (TASK-770)", async () => {
    const t = await checkoutGerai("pulihbeku")
    const slug = await held(t)
    mockSeller.balanceIdr = 100_000
    mockInvoices.push({ _id: "top1b", type: "typeAddBalance", status: "statusCleared", amount: 100_000, balanceAmount: 100_000, createdAt: iso(1) })
    const setStatus = (s: string) => env.DB.prepare("UPDATE tenants SET status = ? WHERE id = ?").bind(s, t.tenantId).run()
    await setStatus("suspended")
    // The object's own timer after a mutation, and a cron message queued before the suspension, both end here.
    for (const trigger of ["mutation", "cron"] as const) expect(await t.vault.financeSync(t.tenantId, trigger)).toMatchObject({ ok: true, value: { error: null, recovery: { paid: 0 } } })
    expect(mockSeller.payUnpaidCalls).toBe(0)
    expect((await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).status).toBe(403)
    await setStatus("active")
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { recovery: { paid: 1 } } })
    expect(mockSeller.payUnpaidCalls).toBe(1)
  })

  it("balance below the held debit: skipped, never called", async () => {
    const t = await checkoutGerai("pulihkurang")
    await held(t)
    mockInvoices.push({ _id: "top2", type: "typeAddBalance", status: "statusCleared", amount: 1_000, balanceAmount: 1_000, createdAt: iso(1) })
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { recovery: { paid: 0, skipped: 1 } } })
    expect(mockSeller.payUnpaidCalls).toBe(0)
  })

  it("whatever the balance: a hold paid in Mengantar's dashboard is adopted, a refused one leaves the queue, an old COD hold becomes an unknown issue and is never paid", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("pulihbaca")
    const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    const paidOutside = await held(t)
    const refused = await held(t)
    const cod = await readyInv(t, { mode: "buyer_bears_fee", codGoodsIdr: 100_000 })
    // A COD hold as the app stored it before COD was known to need no balance.
    mockFaults.order = "cod_no_resi"
    await post(`/shipments/${cod}/dispatch`, t.cookie, {})
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET dispatch_state = 'provider_unpaid_hold', mengantar_order_code = ?, mengantar_batch_object_id = ? WHERE slug = ?", orderOf(cod).ORDER_ID, orderOf(cod).batch_id, cod))
    expect(await (await post(`/shipments/${cod}/pay-unpaid`, t.cookie, {})).json()).toMatchObject({ error: { code: "COD_NOT_PAYABLE" } })
    Object.assign(orderOf(paidOutside), { isPaid: true, cnote_no: "JT9999000333", status: "PENDING PICKUP" })
    Object.assign(orderOf(refused), { status: "error", error: "Not covered" })
    expect(await t.vault.recoverUnpaid(t.tenantId)).toMatchObject({ paid: 0 })
    expect((await detail(t.cookie, paidOutside)).shipment).toMatchObject({ dispatch_state: "issued", awb_number: "JT9999000333" })
    expect((await detail(t.cookie, refused)).shipment).toMatchObject({ dispatch_state: "failed", awb_number: null })
    const reason = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ error: string | null }>("SELECT error FROM dispatch_journal WHERE slug = ? AND op = 'create_order'", refused).one().error)
    expect(reason).toBe("COURIER_REFUSED: HTTP_200 status=error Not covered")
    expect((await detail(t.cookie, cod)).shipment.dispatch_state).toBe("reconciliation_needed")
    // Balance for everything: the COD order is still only read back, never paid.
    mockInvoices.push({ _id: "top9", type: "typeAddBalance", status: "statusCleared", amount: 900_000, balanceAmount: 900_000, createdAt: iso(1) })
    await t.vault.financeSync(t.tenantId, "cron")
    expect(mockSeller.payUnpaidCalls).toBe(0)
    orderOf(cod).cnote_no = "JT9999000444"
    await t.vault.reconcileDispatch(t.tenantId, cod)
    expect((await detail(t.cookie, cod)).shipment).toMatchObject({ dispatch_state: "issued", awb_number: "JT9999000444" })
  })

  it("a hold Mengantar reports paid without an AWB is fenced: neither a click nor the sync pays it, the AWB is adopted later", async () => {
    const t = await checkoutGerai("pulihlunas")
    const slug = await held(t)
    const order = [...mockCreated.values()][0]!
    order.isPaid = true
    mockInvoices.push({ _id: "topl", type: "typeAddBalance", status: "statusCleared", amount: 900_000, balanceAmount: 900_000, createdAt: iso(1) })
    await t.vault.financeSync(t.tenantId, "cron")
    const click = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(((await click.json()) as { error: { code: string } }).error.code).toBe("AWB_PENDING")
    expect(mockSeller.payUnpaidCalls).toBe(0)
    order.cnote_no = "JT9999000666"
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE dispatch_journal SET updated_at = updated_at - 120000"))
    await t.vault.recoverUnpaid(t.tenantId)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "issued", awb_number: "JT9999000666" })
    expect(mockSeller.payUnpaidCalls).toBe(0)
  })

  it("more holds than one read-back pass: each is read before it is paid, one paid or refused outside is not, none waits", { timeout: 60_000 }, async () => {
    const t = await checkoutGerai("pulihbanyak")
    const slugs: string[] = []
    for (let i = 0; i < 23; i++) {
      // The per-minute issue limit is not under test.
      if (i === 15) await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("DELETE FROM vault_rate"))
      slugs.push(await held(t))
    }
    const orderOf = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    // The last three are beyond the 20 reads of the general pass.
    const [paidOutside, refused, unreadable] = slugs.slice(20) as [string, string, string]
    orderOf(paidOutside).isPaid = true
    Object.assign(orderOf(refused), { status: "error", error: "Not covered" })
    mockFaults.readBackFailFor = new Set([orderOf(unreadable).ORDER_ID])
    mockSeller.balanceIdr = 10_000_000
    mockInvoices.push({ _id: "topb", type: "typeAddBalance", status: "statusCleared", amount: 10_000_000, balanceAmount: 10_000_000, createdAt: iso(1) })
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { recovery: { paid: 20, skipped: 3 } } })
    expect(mockSeller.payUnpaidCalls).toBe(20)
    expect((await detail(t.cookie, refused)).shipment.dispatch_state).toBe("failed")
    // Readable again: the next run reads it and pays it.
    delete mockFaults.readBackFailFor
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { recovery: { paid: 1 } } })
    expect((await detail(t.cookie, unreadable)).shipment.dispatch_state).toBe("issued")
    expect((await detail(t.cookie, paidOutside)).shipment.dispatch_state).toBe("provider_unpaid_hold")
  })

  it("paying a hold the courier refused answers with the refusal, not 'sudah menerima pembayaran', and closes the attempt", async () => {
    const t = await checkoutGerai("bayartolak")
    const slug = await held(t)
    Object.assign([...mockCreated.values()][0]!, { status: "error" })
    mockSeller.balanceIdr = 100_000
    const r = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(r.status).toBe(422)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("PROVIDER_REJECTED")
    expect((await detail(t.cookie, slug)).shipment.dispatch_state).toBe("failed")
    const j = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ state: string }>("SELECT state FROM dispatch_journal WHERE op = 'pay_unpaid'").one().state)
    expect(j).toBe("failed")
  })

  it("crash between call and record: the journal stays in_flight; recovery reads the order back and records it without a second call", async () => {
    const t = await checkoutGerai("pulihcrash")
    const slug = await held(t)
    const s = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ mengantar_order_code: string; mengantar_batch_object_id: string }>("SELECT mengantar_order_code, mengantar_batch_object_id FROM shipments WHERE slug = ?", slug).one())
    // Simulate: journal written, Mengantar paid the batch, then the object died before recording the outcome.
    const old = Date.now() - 120_000
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES (?, ?, 'pay_unpaid', 'in_flight', '{}', ?, ?)", `gx-pay-${slug}-crash`, slug, old, old))
    const o = mockCreated.get(s.mengantar_order_code)!
    o.isPaid = true
    o.cnote_no = "JT9999000111"
    o.status = "PENDING PICKUP"
    mockInvoices.push({ _id: "top3", type: "typeAddBalance", status: "statusCleared", amount: 500_000, balanceAmount: 500_000, createdAt: iso(1) })
    const r = await t.vault.financeSync(t.tenantId, "cron")
    expect(r).toMatchObject({ ok: true, value: { recovery: { resolved: 1, paid: 0 } } })
    expect(mockSeller.payUnpaidCalls).toBe(0)
    expect((await detail(t.cookie, slug)).shipment).toMatchObject({ dispatch_state: "issued", awb_number: "JT9999000111" })
    const j = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ state: string }>("SELECT state FROM dispatch_journal WHERE idempotency_key = ?", `gx-pay-${slug}-crash`).one().state)
    expect(j).toBe("done")
  })

  it("crash where Mengantar did not pay: journal marked failed, then the batch is paid normally", async () => {
    const t = await checkoutGerai("pulihgagal")
    const slug = await held(t)
    const old = Date.now() - 120_000
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES (?, ?, 'pay_unpaid', 'unknown', '{}', ?, ?)", `gx-pay-${slug}-x`, slug, old, old))
    mockSeller.balanceIdr = 100_000
    mockInvoices.push({ _id: "top4", type: "typeAddBalance", status: "statusCleared", amount: 100_000, balanceAmount: 100_000, createdAt: iso(1) })
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { recovery: { resolved: 1, paid: 1 } } })
    expect(mockSeller.payUnpaidCalls).toBe(1)
    expect((await detail(t.cookie, slug)).shipment.dispatch_state).toBe("issued")
  })
})

describe("Saldo Aman and pre-flight", () => {
  it("reserve = return exposure (P + N per INV in return) + open adjustments; linked to INVs; released when the return debit is reconciled", async () => {
    const t = await checkoutGerai("amansatu")
    const a = await readyInv(t)
    await post(`/shipments/${a}/dispatch`, t.cookie, {})
    const q = await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE shipments SET status = 'rts_in_transit' WHERE slug = ?", a)
      return st.storage.sql.exec<{ p: number; n: number; awb: string }>("SELECT s.publish_shipping_idr AS p, q.provider_net_shipping_idr AS n, s.awb_number AS awb FROM shipments s JOIN quote_snapshots q ON q.id = s.quote_snapshot_id WHERE s.slug = ?", a).one()
    })
    mockInvoices.push({ _id: "b1", type: "typeAddBalance", status: "statusCleared", amount: 300_000, balanceAmount: 300_000, createdAt: iso(1) })
    mockInvoices.push({ _id: "adj", type: "typePayment", status: "statusCleared", amount: -2_000, balanceAmount: 298_000, createdAt: iso(2), description: "Biaya penyesuaian berat", cnote_no: q.awb })
    await t.vault.financeSync(t.tenantId, "cron")
    const f = ((await (await appGet("/finance", t.cookie)).json()) as { data: { summary: { balance: number; reserve: number; safeBalance: number }; reserve: Array<{ slug: string; kind: string; amount_idr: number }> } }).data
    expect(f.summary).toMatchObject({ balance: 298_000, reserve: q.p + q.n + 2_000, safeBalance: 298_000 - (q.p + q.n + 2_000) })
    expect(f.reserve).toEqual([{ slug: a, kind: "retur", status: "rts_in_transit", amount_idr: q.p + q.n }, { slug: a, kind: "sengketa", status: "rts_in_transit", amount_idr: 2_000 }])
    mockInvoices.push({ _id: "ret", type: "typePayment", status: "statusCleared", amount: -9_000, balanceAmount: 289_000, createdAt: iso(3), description: `Payment for returned order ${q.awb}` })
    await t.vault.financeSync(t.tenantId, "manual")
    const g = ((await (await appGet("/finance", t.cookie)).json()) as { data: { summary: { reserve: number } } }).data
    expect(g.summary.reserve).toBe(2_000)
  })

  it("pre-flight: owner sees balance and debit; Kasir only the boolean; never claims without a synced balance", async () => {
    const t = await checkoutGerai("amanpre")
    const slug = await readyInv(t)
    expect((await detail(t.cookie, slug)).preflight).toMatchObject({ balance_sufficient: null, synced_balance_idr: null, balance_at: null, estimated_debit_idr: expect.any(Number) })
    mockInvoices.push({ _id: "p1", type: "typeAddBalance", status: "statusCleared", amount: 5_000, balanceAmount: 5_000, createdAt: iso(1) })
    await t.vault.financeSync(t.tenantId, "cron")
    const owner = (await detail(t.cookie, slug)).preflight
    expect(owner).toMatchObject({ balance_sufficient: false, synced_balance_idr: 5_000, balance_at: expect.any(Number) })
    const k = await appUser("kasir.aman@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const raw = await (await appGet(`/shipments/${slug}`, k.cookie)).json()
    expect(ownerOnlyKeysIn(raw)).toEqual([])
    expect((raw as Detail).data.preflight).toEqual({ balance_sufficient: false })
    expect((await appGet("/finance", k.cookie)).status).toBe(403)
  })
})
