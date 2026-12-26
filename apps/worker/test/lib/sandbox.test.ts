// The sandbox tools (`/dev/simulate-status`, `/dev/ticket-reply`, the `sandboxTools` hint) open by a list of named
// environments: a new, misspelled or missing `GX_ENV` closes them.
import { describe, expect, it } from "vitest"
import { sandboxEnv } from "../../src/lib/sandbox"

describe("sandboxEnv", () => {
  it("is true for local and staging only", () => {
    expect(["local", "staging"].map((GX_ENV) => sandboxEnv({ GX_ENV }))).toEqual([true, true])
    expect(["production", "Production", "preview", "prod", ""].map((GX_ENV) => sandboxEnv({ GX_ENV }))).toEqual([false, false, false, false, false])
    expect(sandboxEnv({})).toBe(false)
  })
})
