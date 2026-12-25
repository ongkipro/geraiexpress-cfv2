import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

it("AGENTS.md names only Mengantar endpoints this client calls", () => {
  const client = read("../src/public/client.ts")
  const named = [...read("../../../AGENTS.md").matchAll(/`(GET|POST|PUT|DELETE) (\/[a-z/-]+)`/g)]
  expect(named.length).toBeGreaterThan(3)
  for (const [, method, path] of named) expect(client, `${method} ${path}`).toMatch(new RegExp(`method: "${method}",[^{}]*?path: "${path}"`))
})
