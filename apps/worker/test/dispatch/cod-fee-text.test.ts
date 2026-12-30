// The `COD_FEE` of an order answer is not always an integer: a create answer carried 332.99999999999994 (production,
// 2026-12-27). It is kept as the text Mengantar sent and compared as exact decimal text; no money column takes it
// (AGENTS §3.3, spec 09 §2.1).
import { runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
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

describe("a non-integer COD_FEE in the create answer", () => {
  it("is stored as its text and flagged as drift; every money column of the INV stays an integer", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("codfeepecah")
    const slug = await readyInv(t, { mode: "buyer_bears_fee", codGoodsIdr: 100_000 })
    untap = await tapPublicApi(t.vault, async (url, init, forward) => {
      const res = await forward()
      if (!url.pathname.endsWith("/order") || init?.method !== "POST") return res
      const body = (await res.json()) as { data: Array<Record<string, unknown>> }
      return Response.json({ ...body, data: body.data.map((o) => ({ ...o, COD_FEE: 332.99999999999994 })) })
    })
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const row = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<Record<string, SqlStorageValue>>("SELECT * FROM shipments WHERE slug = ?", slug).one())
    expect(row).toMatchObject({ dispatch_state: "issued", provider_cod_fee_raw_text: "332.99999999999994", quote_drift: 1 })
    const money = Object.entries(row).filter(([k]) => k.endsWith("_idr"))
    expect(money.length).toBeGreaterThan(5)
    for (const [k, v] of money) expect(v === null || Number.isSafeInteger(v), k).toBe(true)
    expect(Number.isSafeInteger(row.cod_service_fee_idr) && Number(row.cod_service_fee_idr) > 333).toBe(true)
  })
})
