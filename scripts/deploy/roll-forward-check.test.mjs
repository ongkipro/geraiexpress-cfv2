import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { checkTenantMigrationSafety, rollForwardVerdict } from "./roll-forward-check.mjs"

const read = (path) => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), "utf8")

describe("roll-forward check before a deploy (DEC-254/DEC-255)", () => {
  it.each([
    ["an older schema than the live Worker", { pending: 0, targetVersion: 27, localVersion: 26 }, "downgrade", /refusing to downgrade .* v27 → v26 on staging/],
    ["the same schema", { pending: 0, targetVersion: 27, localVersion: 27 }, "ok", null],
    ["a schema bump", { pending: 0, targetVersion: 26, localVersion: 27 }, "roll-forward", /v26 → v27 on staging/],
    ["pending object migrations", { pending: 3, targetVersion: 27, localVersion: 27 }, "roll-forward", /3 tenant DO migration\(s\) pending/],
    ["a live version that is not reported", { pending: 0, targetVersion: null, localVersion: 27 }, "unknown", /UNKNOWN ROLLBACK SAFETY/],
    ["no payload (probe failed)", null, "unknown", /UNKNOWN ROLLBACK SAFETY/],
    ["a payload without a pending count", { targetVersion: 26, localVersion: 27 }, "unknown", /UNKNOWN ROLLBACK SAFETY/],
  ])("%s", (_name, dry, kind, message) => {
    const v = rollForwardVerdict(dry, "staging")
    expect(v.kind).toBe(kind)
    if (message) expect(v.message).toMatch(message)
    else expect(v.message).toBeNull()
  })

  it("a downgrade never passes; an unknown version passes only the manual pipeline", () => {
    const quiet = { log: () => {} }
    const run = (dry, requireKnown) => checkTenantMigrationSafety("production", { requireKnown, ...quiet, probe: () => dry })
    const failing = () => {
      throw new Error("HTTP 401")
    }
    for (const requireKnown of [false, true]) {
      expect(run({ pending: 0, targetVersion: 27, localVersion: 26 }, requireKnown)).toBe(false)
      expect(run({ pending: 1, targetVersion: 26, localVersion: 27 }, requireKnown)).toBe(true)
      expect(run({ pending: 0, targetVersion: 27, localVersion: 27 }, requireKnown)).toBe(true)
      expect(checkTenantMigrationSafety("production", { requireKnown, ...quiet, probe: failing })).toBe(!requireKnown)
    }
  })

  it.each(["staging", "production"])("deploy-%s.yml runs it, with the ops token, before anything is published", (target) => {
    const deploy = read(`.github/workflows/deploy-${target}.yml`).split("\n  deploy:\n")[1]
    const steps = deploy.split(/^ {6}- /m).slice(1)
    const at = (text) => steps.findIndex((s) => s.includes(text))
    const check = at(`run: node scripts/deploy/roll-forward-check.mjs --env ${target}\n`)
    expect(check).toBeGreaterThan(at("git rev-parse HEAD"))
    expect(check).toBeLessThan(at("wrangler d1 migrations apply"))
    expect(at("wrangler d1 migrations apply")).toBeLessThan(at("wrangler deploy"))
    expect(steps[check]).toContain("GX_OPS_TOKEN: ${{ secrets.GX_OPS_TOKEN }}")
    expect(steps[check]).not.toMatch(/continue-on-error|\|\||^ +if:/m)
  })

  it("the manual pipeline uses the same check", () => {
    const src = read("scripts/deploy/deploy.mjs")
    expect(src).toContain('from "./roll-forward-check.mjs"')
    expect(src).not.toContain("UNKNOWN ROLLBACK SAFETY")
  })
})
