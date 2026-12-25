import { describe, expect, it } from "vitest"
import { parseTokenLink } from "./link-token"

const T = "a_B-".repeat(10)
describe("parseTokenLink (SEC-A02)", () => {
  it("reads the fragment and, for links already sent, the old path form", () => {
    for (const path of ["/atur-sandi", "/undangan"]) {
      expect(parseTokenLink(path, `#${T}`)).toEqual({ path, token: T })
      expect(parseTokenLink(`${path}/${T}`, "")).toEqual({ path, token: T })
      expect(parseTokenLink(path, "")).toBeNull()
    }
  })
  it("leaves every other address alone", () => {
    for (const path of ["/", "/masuk", "/kiriman/INV-1", "/atur-sandi/a/b", "/undangan-lain"]) expect(parseTokenLink(path, "#x")).toBeNull()
  })
})
