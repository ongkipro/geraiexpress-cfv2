import { expect, it } from "vitest"
import { withoutRow } from "./refusals"

it("keeps each refusal with its row when a row above is removed", () => {
  const fields = { "items.0.name": "A", "items.1.priceIdr": "B", "items.10.name": "C", serviceFeeIdr: "D" }
  expect(withoutRow(fields, 0)).toEqual({ "items.0.priceIdr": "B", "items.9.name": "C", serviceFeeIdr: "D" })
  expect(withoutRow(fields, 1)).toEqual({ "items.0.name": "A", "items.9.name": "C", serviceFeeIdr: "D" })
  expect(withoutRow(fields, 11)).toEqual(fields)
})
