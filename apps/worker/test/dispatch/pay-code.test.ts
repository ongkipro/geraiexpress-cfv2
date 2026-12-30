// `pay-unpaid` errors are read by `code` (docs "Pay unpaid", error responses); the message is for people.
import { runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockSeller, resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, post, readyInv, tapPublicApi } from "./helpers"

let untap: (() => Promise<void>) | null = null
beforeEach(() => {
  resetMock()
  hostCache.clear()
})
afterEach(async () => {
  await untap?.()
  untap = null
})

describe("pay-unpaid: nothing left to pay", () => {
  for (const [name, answer] of [
    ["by code, whatever the message says", { success: false, code: "NO_UNPAID_ORDERS", message: "Tidak ada order yang belum dibayar di batch ini" }],
    ["by the documented message when no code comes", { success: false, message: "no unpaid orders in this batch" }],
  ] as const) {
    it(`${name}: the batch is read as paid and the AWB is recorded, not a failed payment`, { timeout: 30_000 }, async () => {
      const t = await checkoutGerai(`lunas${name.length}`)
      const slug = await readyInv(t, { serviceCode: "lion" })
      mockSeller.balanceIdr = 0
      expect(((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { state: string } }).data.state).toBe("provider_unpaid_hold")
      // Paid meanwhile in Seller Web: Mengantar lists the order with its AWB and has nothing left to pay.
      const order = [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
      Object.assign(order, { isPaid: true, cnote_no: "LIO0000000001", status: "PENDING PICKUP", statusCategory: "PENDING PICKUP" })
      untap = await tapPublicApi(t.vault, (url, _init, forward) => (url.pathname.endsWith("/order/pay-unpaid") ? new Response(JSON.stringify(answer), { status: 400, headers: { "content-type": "application/json" } }) : forward()))
      const r = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
      expect(r.status).toBe(200)
      expect(((await r.json()) as { data: { state: string; awb: string } }).data).toMatchObject({ state: "issued", awb: "LIO0000000001" })
      const journal = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ state: string; refused: number | null }>("SELECT state, json_extract(request_json, '$.refused') AS refused FROM dispatch_journal WHERE slug = ? AND op = 'pay_unpaid'", slug).toArray())
      expect(journal).toEqual([{ state: "done", refused: null }])
    })
  }
})

describe("pay-unpaid: an answer that only sounds like nothing to pay, or like a low balance", () => {
  type Row = { state: string; refused: number | null; accepted: number | null }
  for (const [name, status, answer, code, row] of [
    ["another code with the nothing-to-pay text", 400, { success: false, code: "BATCH_NOT_FOUND", message: "no unpaid orders in this batch" }, "BATCH_NOT_FOUND", { state: "failed", refused: 1, accepted: null }],
    ["the nothing-to-pay code on a 5xx", 500, { success: false, code: "NO_UNPAID_ORDERS", message: "Internal error" }, "STILL_UNPAID", { state: "unknown", refused: null, accepted: null }],
    ["another code with the low-balance text", 400, { success: false, code: "BATCH_LOCKED", message: "balance is not enough" }, "BATCH_LOCKED", { state: "failed", refused: 1, accepted: null }],
    // Sandbox, 2026-12-27: one courier answered this where the docs promise a 200 with `data: 0`. It stays a low balance.
    ["INSUFFICIENT_BALANCE with nothing unpaid", 400, { success: false, code: "INSUFFICIENT_BALANCE", message: "balance is not enough" }, "INSUFFICIENT_BALANCE", { state: "failed", refused: 1, accepted: null }],
  ] as Array<[string, number, Record<string, unknown>, string, Row]>) {
    it(`${name}: the batch is not taken as paid and the INV stays held`, { timeout: 30_000 }, async () => {
      const t = await checkoutGerai(`bukan${name.length}`)
      const slug = await readyInv(t, { serviceCode: "lion" })
      mockSeller.balanceIdr = 0
      expect(((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { state: string } }).data.state).toBe("provider_unpaid_hold")
      untap = await tapPublicApi(t.vault, (url, _init, forward) => (url.pathname.endsWith("/order/pay-unpaid") ? new Response(JSON.stringify(answer), { status, headers: { "content-type": "application/json" } }) : forward()))
      const r = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe(code)
      const seen = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => ({
        journal: s.storage.sql.exec<Row>("SELECT state, json_extract(request_json, '$.refused') AS refused, json_extract(result_json, '$.accepted') AS accepted FROM dispatch_journal WHERE slug = ? AND op = 'pay_unpaid'", slug).toArray(),
        state: s.storage.sql.exec<{ s: string }>("SELECT dispatch_state AS s FROM shipments WHERE slug = ?", slug).one().s,
      }))
      expect(seen).toEqual({ journal: [row], state: "provider_unpaid_hold" })
    })
  }
})
