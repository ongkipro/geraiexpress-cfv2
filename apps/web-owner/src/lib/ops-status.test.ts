import { describe, expect, it } from "vitest"
import { healthLook } from "./ops-status"

describe("the health banner", () => {
  it("is green only when every signal is healthy", () => {
    expect(healthLook("healthy", ["healthy", "healthy"])).toBe("healthy")
    expect(healthLook("healthy", ["healthy", "unknown"])).toBe("unknown")
  })
  it("a fault comes before work for today, and work before missing data", () => {
    expect(healthLook("healthy", ["unknown", "attention", "healthy"])).toBe("attention")
    expect(healthLook("problem", ["unknown", "attention", "degraded"])).toBe("problem")
  })
})
