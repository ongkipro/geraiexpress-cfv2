import { describe, expect, it } from "vitest"
import { ApiError } from "../../lib/api"
import { cashOf, contentReady, paymentUnknown } from "./types"

describe("the cash of a payment read back from the server", () => {
  const cash = { id: "a", event: "mark_paid", cash_received_idr: 30_000, change_idr: 5_000 }
  it("takes the receipt that still counts", () => {
    expect(cashOf([cash])).toEqual({ receivedIdr: 30_000, changeIdr: 5_000 })
    expect(cashOf([cash, { id: "b", event: "void_payment", voids_receipt_id: "a" }])).toBeNull()
    expect(cashOf([cash, { id: "b", event: "void_payment", voids_receipt_id: "a" }, { ...cash, id: "c", cash_received_idr: 25_000, change_idr: 0 }])).toEqual({ receivedIdr: 25_000, changeIdr: 0 })
  })
  it("a payment without cash has no change", () => {
    expect(cashOf([{ id: "a", event: "mark_paid", cash_received_idr: null, change_idr: null }])).toBeNull()
    expect(cashOf([])).toBeNull()
  })
})

it("only a readable refusal proves the payment was not recorded", () => {
  const e = (status: number, code: string) => new ApiError(status, { code, message: "", field_errors: {} })
  for (const x of [e(0, "NETWORK"), e(200, "BAD_RESPONSE"), e(503, "UNAVAILABLE"), e(409, "NOT_UNPAID")]) expect(paymentUnknown(x), x.body.code).toBe(true)
  for (const x of [e(409, "QUOTE_EXPIRED"), e(422, "CASH_SHORT")]) expect(paymentUnknown(x), x.body.code).toBe(false)
})

it("contents need three letters, as the server asks", () => {
  for (const v of ["", "HP", " HP ", "a  "]) expect(contentReady(v), v).toBe(false)
  for (const v of ["Tas", "H P"]) expect(contentReady(v), v).toBe(true)
})
