// A saved `/invoices` history cursor that Mengantar no longer recognises (docs "Get Invoices and Balance", error
// responses: 400 `Invalid cursor…`) must not stall every later finance sync (spec 09 §4).
import { runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { mockFaults, mockInvoices, resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, tapPublicApi } from "../dispatch/helpers"

// The mock's cursor is a position, so a cursor issued later has the same text as an old one. `epoch` makes the old
// ones dead: cursors issued from then on carry a prefix, and a cursor without it is refused as live Mengantar documents.
const wire = { epoch: false, refuse: null as string | null, cursorsSent: [] as Array<string | null> }
const bad = (message: string) => new Response(JSON.stringify({ success: false, message }), { status: 400, headers: { "content-type": "application/json" } })
const invoicesWire: Parameters<typeof tapPublicApi>[1] = async (url, _init, forward) => {
  if (!url.pathname.endsWith("/invoices")) return forward()
  const cursor = url.searchParams.get("cursor")
  wire.cursorsSent.push(cursor)
  if (wire.refuse && cursor !== null) return bad(wire.refuse)
  if (!wire.epoch) return forward()
  if (cursor !== null) {
    if (!cursor.startsWith("n")) return bad("Invalid cursor; send the nextCursor value from the previous response")
    url.searchParams.set("cursor", cursor.slice(1))
  }
  const res = await forward(url)
  const body = (await res.json()) as { nextCursor?: string | null }
  return new Response(JSON.stringify({ ...body, nextCursor: body.nextCursor ? `n${body.nextCursor}` : body.nextCursor }), { status: res.status, headers: { "content-type": "application/json" } })
}

let untap: (() => Promise<void>) | null = null
afterEach(async () => {
  await untap?.()
  untap = null
})

beforeEach(() => {
  resetMock()
  hostCache.clear()
  Object.assign(wire, { epoch: false, refuse: null, cursorsSent: [] })
})

const iso = (minute: number) => new Date(Date.UTC(2026, 10, 14, 1, minute)).toISOString()
type Gerai = Awaited<ReturnType<typeof checkoutGerai>>
const state = (t: Gerai) =>
  runInDurableObject(t.vault, (_i, st) => ({
    cursor: st.storage.sql.exec<{ c: string | null }>("SELECT backfill_cursor AS c FROM finance_sync_state WHERE id = 1").one().c,
    rows: st.storage.sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM mengantar_invoice_mirror").one().c,
    open: st.storage.sql.exec<{ kind: string }>("SELECT kind FROM finance_discrepancies WHERE invoice_id = 'sync' AND resolved_at IS NULL").toArray().map((d) => d.kind),
  }))

/** 120 final rows, the first sync cut after page 1: 50 rows mirrored and the place to continue saved. */
async function interruptedHistory(slug: string, rows = 120) {
  const t = await checkoutGerai(slug)
  untap = await tapPublicApi(t.vault, invoicesWire)
  for (let i = 0; i < rows; i++) mockInvoices.push({ _id: `h${String(i).padStart(3, "0")}`, type: "typeWithdraw", status: "statusCleared", amount: 0, balanceAmount: 1000, createdAt: iso(i) })
  mockFaults.invoices = "error_on_cursor"
  expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { pages: 1, error: expect.any(String) } })
  expect(await state(t)).toMatchObject({ cursor: "50", rows: 50 })
  return t
}

describe("finance sync: a refused history cursor", () => {
  it("clears the saved cursor, flags it, and the next sync reads the history again from the start", async () => {
    const t = await interruptedHistory("kursormati")
    wire.epoch = true
    // The run that meets the refusal still fails, but leaves nothing behind that fails the next one.
    const refused = await t.vault.financeSync(t.tenantId, "cron")
    expect(refused).toMatchObject({ ok: true, value: { error: expect.stringMatching(/^Invalid cursor/) } })
    expect(await state(t)).toEqual({ cursor: null, rows: 50, open: ["balance_gap"] })
    // Every page is read again, also behind a first page whose rows are all known and final; then the flag closes.
    wire.cursorsSent = []
    const next = await t.vault.financeSync(t.tenantId, "cron")
    expect(next).toMatchObject({ ok: true, value: { error: null, capped: false, pages: 3 } })
    expect(wire.cursorsSent).toEqual([null, "n50", "n100"])
    expect(await state(t)).toEqual({ cursor: null, rows: 120, open: [] })
    // Back to the usual pass: one page, stopped at rows that are known and final.
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: null, pages: 1 } })
  })

  it("keeps the saved cursor on a 400 that is not about the cursor, and still reports the error", async () => {
    const t = await interruptedHistory("kursorlain")
    wire.refuse = "Error on get invoice"
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: "Error on get invoice" } })
    expect(await state(t)).toEqual({ cursor: "50", rows: 50, open: [] })
    wire.refuse = null
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: null, capped: false } })
    expect(await state(t)).toEqual({ cursor: null, rows: 120, open: [] })
  })

  it("a restart that failed midway and then ends within one run leaves no stale place to continue (four pages)", async () => {
    const t = await interruptedHistory("kursorempat", 179)
    wire.epoch = true
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: expect.stringMatching(/^Invalid cursor/) } })
    // The restart meets a new row on page 1 (the place to continue moves to page 2), then page 2 fails.
    mockInvoices.push({ _id: "h999", type: "typeWithdraw", status: "statusCleared", amount: 0, balanceAmount: 1000, createdAt: iso(999) })
    wire.refuse = "Error on get invoice"
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { pages: 1, error: "Error on get invoice" } })
    expect(await state(t)).toMatchObject({ cursor: "n50", open: ["balance_gap"] })
    // The next run reads all four pages to the end: nothing is left to continue, and the flag closes in this run.
    wire.refuse = null
    wire.cursorsSent = []
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: null, capped: false, pages: 4 } })
    expect(wire.cursorsSent).toEqual([null, "n50", "n100", "n150"])
    expect(await state(t)).toEqual({ cursor: null, rows: 180, open: [] })
  })
})
