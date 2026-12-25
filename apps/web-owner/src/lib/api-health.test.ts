import { describe, expect, it } from "vitest"
import { answeredText, type ApiCounts } from "./api-health"

const c = (o: Partial<ApiCounts>): ApiCounts => ({ total: 0, ok: 0, timeout: 0, error: 0, refused: 0, ip: 0, limited: 0, rejected: 0, ...o })

describe("API Publik Mengantar: share of answered calls", () => {
  it("a refused key or input is an answer; only no answer and 5xx lower the share", () => {
    expect(answeredText(c({ total: 1000, refused: 300, rejected: 200, limited: 100, timeout: 8, error: 5 }))).toBe("98,7%")
  })
  it("rounds down, and says nothing under 20 calls", () => {
    expect(answeredText(c({ total: 5000, timeout: 1 }))).toBe("99,9%")
    expect(answeredText(c({ total: 20 }))).toBe("100%")
    expect(answeredText(c({ total: 19 }))).toBeNull()
  })
})
