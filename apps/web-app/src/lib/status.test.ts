import { describe, expect, it } from "vitest"
import { eventLabel, statusLabel } from "./status"

describe("return statuses", () => {
  it("provider_returned says the parcel was brought back, as its courier events do, and differs from the other return steps", () => {
    expect(statusLabel("provider_returned")).toBe("Retur sudah diantar kembali")
    for (const event of ["RETURNED", "RTS DELIVERED", "RETURN DELIVERED"]) expect(eventLabel(event, "provider_returned")).toBe(statusLabel("provider_returned"))
    expect(new Set(["rts_in_transit", "provider_returned", "rts_at_gerai"].map(statusLabel)).size).toBe(3)
  })
})
