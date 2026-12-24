// Runs the real Worker bundle (cron handler and Durable Object) in local workerd; every outbound request is stubbed.
import { readFileSync } from "node:fs"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { createTestHarness } from "wrangler"
import { parseProbes } from "../../../scripts/probes/probes-lib.mjs"

const PROBES = parseProbes(readFileSync(new URL("../../../OBSERVABILITY.md", import.meta.url), "utf8"))
const HOOK = "https://hook.example/very-secret-path"
const APP = "https://app.geraiexpress.com/healthz"
const HOOKS = "https://hooks.geraiexpress.com/healthz"

const worker = (secrets, vars = {}) => ({
  workers: [{ configPath: new URL("../wrangler.jsonc", import.meta.url), vars: { CONFIRM_DELAY_MS: 20, ...vars }, secrets }],
})
const server = createTestHarness(worker({ ALERT_WEBHOOK_URL: HOOK }))

let broken // probe URL -> number of requests that still fail
let hookStatus
let hookDelay
let sent
let requested
let agents
const real = globalThis.fetch

beforeAll(() => server.listen(), 60_000)
afterAll(() => server.close())
beforeEach(() => {
  broken = new Map()
  hookStatus = 200
  hookDelay = 0
  sent = []
  requested = []
  agents = new Set()
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = new Request(input, init)
    if (["localhost", "127.0.0.1"].includes(new URL(req.url).hostname)) return real(input, init)
    if (req.url === HOOK) {
      await new Promise((resolve) => setTimeout(resolve, hookDelay))
      if (hookStatus === 200) sent.push((await req.json()).text)
      return new Response("", { status: hookStatus })
    }
    requested.push(req.url)
    agents.add(req.headers.get("user-agent"))
    const probe = PROBES.find((p) => p.url === req.url)
    if (!probe) throw new Error(`unexpected request: ${req.url}`)
    const left = broken.get(req.url) ?? 0
    if (left > 0) broken.set(req.url, left - 1)
    return new Response(probe.contains, { status: left > 0 ? 503 : 200 })
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  await server.reset()
}, 60_000)

const cron = async () => (await server.getWorker().scheduled({ cron: "*/10 * * * *", scheduledTime: new Date() })).outcome
const logs = () => JSON.stringify(server.getLogs())
const down = (name) => `GeraiExpress [production] probe gagal: ${name} (status 503, seharusnya 200)`

describe("external prober Worker", () => {
  it("requests exactly the production probes of OBSERVABILITY.md and stays quiet when they pass", async () => {
    expect(await cron()).toBe("ok")
    expect(requested).toEqual(PROBES.map((p) => p.url))
    expect([...agents]).toEqual(["GeraiExpress-Probe/1.0"])
    expect(sent).toEqual([])
  })

  it("sends one alert per outage and one on recovery, without repeats", async () => {
    broken.set(APP, Infinity)
    for (let i = 0; i < 3; i++) expect(await cron()).toBe("ok")
    expect(sent).toEqual([down("app-health")])
    broken.clear()
    for (let i = 0; i < 2; i++) await cron()
    expect(sent).toEqual([down("app-health"), "GeraiExpress [production] probe pulih: app-health"])
    broken.set(APP, Infinity)
    await cron()
    expect(sent).toHaveLength(3)
  })

  it("does not alert when the confirmation round passes, nor call an unstable probe recovered", async () => {
    broken.set(APP, 1)
    await cron()
    expect(sent).toEqual([])
    broken.set(APP, 2)
    await cron()
    broken.set(APP, 1)
    await cron()
    expect(sent).toEqual([down("app-health")])
  })

  it("reports a second probe that fails later, and names what is still down on a partial recovery", async () => {
    broken.set(APP, Infinity)
    await cron()
    broken.set(HOOKS, Infinity)
    await cron()
    broken.delete(APP)
    await cron()
    expect(sent).toEqual([down("app-health"), down("hooks-health"), "GeraiExpress [production] probe pulih: app-health. Masih gagal: hooks-health"])
  })

  it("two deliveries of the same cron event alert once", async () => {
    broken.set(APP, Infinity)
    hookDelay = 500 // the second delivery arrives while the first alert is still being sent
    await Promise.all([cron(), cron()])
    expect(sent).toEqual([down("app-health")])
  })

  it("retries an undelivered alert on the next run and never logs the webhook URL", async () => {
    broken.set(APP, Infinity)
    hookStatus = 500
    expect(await cron()).toBe("ok")
    expect(sent).toEqual([])
    expect(logs()).toContain("not_delivered")
    hookStatus = 200
    await cron()
    expect(sent).toEqual([down("app-health")])
    expect(logs()).not.toContain("very-secret-path")
  })

  it("without the webhook secret it logs the failure and the run still succeeds", async () => {
    await server.update(worker({}))
    broken.set(APP, Infinity)
    expect(await cron()).toBe("ok")
    expect(sent).toEqual([])
    expect(logs()).toContain("no_webhook")
    expect(logs()).toContain("app-health (status 503, seharusnya 200)")
  })

  it("FORCE_FAIL drills one alert while production is healthy", async () => {
    await server.update(worker({ ALERT_WEBHOOK_URL: HOOK }, { FORCE_FAIL: "app-health" }))
    await cron()
    await cron()
    expect(sent).toEqual(["GeraiExpress [production] probe gagal: app-health (kegagalan uji (--force-fail))"])
  })
})

describe("prober wrangler.jsonc", () => {
  const config = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*\n/gm, "")
  const c = JSON.parse(config)
  it("runs every 10 minutes, is not reachable from outside, and can reach Workers on routes of the same account", () => {
    expect(c.triggers.crons).toEqual(["*/10 * * * *"])
    expect(c.compatibility_flags).toContain("global_fetch_strictly_public")
    expect([c.workers_dev, c.preview_urls, c.upload_source_maps, c.routes]).toEqual([false, false, false, undefined])
    expect(c.vars).toEqual({ CONFIRM_DELAY_MS: 60000, FORCE_FAIL: "" })
  })
})
