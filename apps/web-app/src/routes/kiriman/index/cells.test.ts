import { describe, expect, it } from "vitest"
import { kg } from "./cells"

describe("Kiriman list cells", () => {
  it("shows the weight of a pre-booking, and a dash when it is unknown", () => {
    expect(kg({ booking_weight_gram: 1250 })).toBe("1,25 kg")
    expect(kg({ booking_weight_gram: null })).toBe("—")
    expect(kg({})).toBe("—")
  })
})
