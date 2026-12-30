// `Tandai Lunas` shows on the rows `POST /shipments/:slug/payment` accepts (`payableWhere` in the vault).
import { describe, expect, it } from "vitest"
import { payable, type Row } from "./types"

const row = (dispatch_state: string, more: Partial<Row> = {}) => ({ counter_payment_status: "unpaid", courier_refused: 0, dispatch_state, ...more }) as Row

describe("payable", () => {
  it.each(["draft", "failed", "issued", "provider_unpaid_hold"])("an unpaid %s INV can be marked paid", (state) => expect(payable(row(state))).toBe(true))
  it.each(["cancelled", "cancel_in_flight", "cancel_unknown", "issuing_in_flight", "reconciliation_needed"])("an unpaid %s INV cannot", (state) => expect(payable(row(state))).toBe(false))
  it("nor can a paid one, or one the courier refused", () => {
    expect(payable(row("issued", { counter_payment_status: "paid" }))).toBe(false)
    expect(payable(row("failed", { courier_refused: 1 }))).toBe(false)
  })
})
