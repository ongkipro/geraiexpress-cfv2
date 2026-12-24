import { beforeEach, describe, expect, it, vi } from "vitest"
import { saveDraft, takeDraft } from "./step-up"

beforeEach(() => {
  const m = new Map<string, string>()
  vi.stubGlobal("window", { sessionStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) } })
})

describe("TOTP step-up draft", () => {
  it("gives the values back once, only to the action that saved them", () => {
    saveDraft("/gerai/a/status|A", { reason: "permintaan pemilik" })
    expect(takeDraft("/gerai/b/status|B")).toBeNull()
    expect(takeDraft("/gerai/a/status|A")).toEqual({ reason: "permintaan pemilik" })
    expect(takeDraft("/gerai/a/status|A")).toBeNull()
  })
  it("drops an expired or broken draft", () => {
    saveDraft("k", { reason: "x" }, 1_000)
    expect(takeDraft("k", 1_000 + 15 * 60_000 + 1)).toBeNull()
    expect(takeDraft("k", 1_000)).toBeNull()
    window.sessionStorage.setItem("gx:step-up:owner:v1", "{")
    expect(takeDraft("k")).toBeNull()
  })
})
