// The sandbox tools (`/dev/simulate-status`, `/dev/ticket-reply`, the `sandboxTools` hint) open by a list of named
// environments: a new, misspelled or missing `GX_ENV` closes them. The Mengantar environment of a deployment follows
// the same list, so that value is held to the production rules (TASK-834).
import { describe, expect, it } from "vitest"
import { envName, providerEnv, sandboxEnv } from "../../src/lib/sandbox"

describe("sandboxEnv", () => {
  it("is true for local and staging only", () => {
    expect(["local", "staging"].map((GX_ENV) => sandboxEnv({ GX_ENV }))).toEqual([true, true])
    expect(["production", "Production", "preview", "prod", ""].map((GX_ENV) => sandboxEnv({ GX_ENV }))).toEqual([false, false, false, false, false])
    expect(sandboxEnv({})).toBe(false)
  })
})

describe("envName", () => {
  it("shows an environment without a known name as what it is held to, never as local", () => {
    expect(["local", "staging", "production"].map((GX_ENV) => envName({ GX_ENV }))).toEqual(["local", "staging", "production"])
    expect(["Production", "preview", "prod", "Local", ""].map((GX_ENV) => envName({ GX_ENV }))).toEqual(Array(5).fill("production"))
    expect(envName({})).toBe("production")
  })
})

describe("providerEnv", () => {
  it("is sandbox for local and staging, production for everything else", () => {
    expect(["local", "staging"].map((GX_ENV) => providerEnv({ GX_ENV }))).toEqual(["sandbox", "sandbox"])
    expect(["production", "Production", "preview", "prod", ""].map((GX_ENV) => providerEnv({ GX_ENV }))).toEqual(Array(5).fill("production"))
    expect(providerEnv({})).toBe("production")
  })
  it("is the only place that turns `GX_ENV` into a Mengantar environment", () => {
    const sources = import.meta.glob("../../src/**/*.ts", { query: "?raw", import: "default", eager: true })
    expect(Object.keys(sources).length).toBeGreaterThan(100)
    // `GX_ENV === "production" ? "production" : "sandbox"` reads every unknown value as sandbox.
    const own = Object.entries(sources)
      .filter(([, text]) => /GX_ENV\s*===\s*"production"\s*\?[^:\n]*:\s*\(?\s*"sandbox"/.test(text))
      .map(([file]) => file.replace("../../src/", ""))
    expect(own).toEqual([])
  })
})
