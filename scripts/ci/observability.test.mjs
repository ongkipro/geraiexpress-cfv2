import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

// A Workers trace stores the full URL of every fetch; the Mengantar seller key is in that URL (AGENTS.md §3.5).
it("Workers traces are off in every environment", () => {
  for (const file of ["wrangler.jsonc", "infra/prober/wrangler.jsonc"]) {
    const config = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "")
    expect(config.match(/"traces"\s*:\s*\{[^}]*"enabled"\s*:\s*true/g), file).toBeNull()
  }
  expect(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8")).toMatch(/"traces": \{ "enabled": false \}/)
})
