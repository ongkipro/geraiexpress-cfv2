// TASK-887 `Sudah beres`: the cron remembers open signals; the console shows the ones that recovered in the last 7 days.
import { env } from "cloudflare:workers"
import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { nextHistory, recordSignals, resolvedSignals, type SignalHistory, type SignalNow } from "../../src/admin/audit/resolved"
import { DEMO_TENANT_ID } from "../../src/demo/constants"
import worker from "../../src/index"
import { adminSession, ownerGet } from "../onboarding/helpers"

const KEY = "health:resolved:v1"
const DAY = 86_400_000
const s = (id: string, state: SignalNow["state"]): SignalNow => ({ id, title: id, state })
const none: SignalHistory = { open: {}, resolved: [] }

beforeEach(() => env.CACHE_KV.delete(KEY))

describe("nextHistory", () => {
  it("keeps the first time a signal was open and resolves it on healthy only", () => {
    let h = nextHistory(none, [s("a", "attention"), s("b", "healthy"), s("c", "unknown")], 100)
    expect(h).toEqual({ open: { a: 100 }, resolved: [] })
    h = nextHistory(h, [s("a", "degraded")], 200)
    h = nextHistory(h, [s("a", "unknown")], 300)
    expect(h).toEqual({ open: { a: 100 }, resolved: [] })
    h = nextHistory(h, [s("a", "healthy")], 400)
    expect(h).toEqual({ open: {}, resolved: [{ id: "a", title: "a", since: 100, resolvedAt: 400 }] })
    expect(nextHistory(h, [s("a", "healthy")], 500)).toEqual(h)
    // Open again: the old row goes, and the next recovery is the only one.
    h = nextHistory(h, [s("a", "degraded")], 600)
    expect(h).toEqual({ open: { a: 600 }, resolved: [] })
  })

  it("drops rows after 7 days and keeps ten, newest first", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`)
    let h = none
    ids.forEach((id, i) => {
      h = nextHistory(h, [s(id, "degraded")], i * 10)
      h = nextHistory(h, [s(id, "healthy")], i * 10 + 5)
    })
    expect(h.resolved.map((x) => x.id)).toEqual(ids.slice(2).reverse())
    expect(nextHistory(h, [], 7 * DAY + 110).resolved.map((x) => x.id)).toEqual(["s11"])
    expect(nextHistory(h, [], 7 * DAY + 115).resolved).toEqual([])
  })
})

describe("history in KV", () => {
  const kv = (o: Partial<Record<"get" | "put", () => Promise<unknown>>>) => ({ GX_ENV: "local" as const, CACHE_KV: { get: () => Promise.resolve(null), put: () => Promise.resolve(), ...o } as unknown as KVNamespace })

  it("a broken KV or a failed signal read never throws, and an unread history is not overwritten", async () => {
    const down = () => Promise.reject(new Error("kv down"))
    let puts = 0
    const put = () => Promise.resolve(void puts++)
    await recordSignals(kv({ get: down, put }), 1, async () => [s("a", "degraded")])
    await recordSignals(kv({ put }), 1, () => Promise.reject(new Error("d1 down")))
    expect(puts).toBe(0)
    await recordSignals(kv({ put: down }), 1, async () => [s("a", "degraded")])
    expect(await resolvedSignals(kv({ get: down }), [], 1)).toEqual([])
    expect(await resolvedSignals(kv({ get: () => Promise.resolve("{rusak") }), [], 1)).toEqual([])
  })

  it("writes only on a change", async () => {
    const at = (state: SignalNow["state"], now: number) => recordSignals(env, now, async () => [s("a", state)])
    await at("degraded", 1000)
    const first = await env.CACHE_KV.get(KEY)
    await at("degraded", 2000)
    expect(await env.CACHE_KV.get(KEY)).toBe(first)
    await at("healthy", 3000)
    expect(await resolvedSignals(env, [s("a", "healthy")], 3000)).toEqual([{ id: "a", title: "a", since: 1000, resolvedAt: 3000 }])
    // Open again before the next cron run: the page does not call it done.
    expect(await resolvedSignals(env, [s("a", "attention")], 3000)).toEqual([])
    expect(await resolvedSignals(env, [], 3000 + 7 * DAY)).toEqual([])
  })
})

describe("cron to console", () => {
  const tick = async (minute: number) => {
    const ctx = createExecutionContext()
    await worker.scheduled!(createScheduledController({ cron: "*/5 * * * *", scheduledTime: Date.UTC(2027, 0, 1, 3, minute) }), env, ctx)
    await waitOnExecutionContext(ctx)
  }
  const index = (tenant: string, status: string) =>
    env.DB.prepare("INSERT INTO shipment_index (tenant_id, slug, status, created_at, updated_at, version) VALUES (?1, 'bb22222', ?2, 1, 1, 1) ON CONFLICT DO UPDATE SET status = ?2").bind(tenant, status).run()

  it("the quarter-hour tick records a queue that cleared; page views and other ticks record nothing, the demo gerai never counts", async () => {
    const admin = await adminSession()
    const read = async (path: string) => ((await (await ownerGet(path, admin)).json()) as { data: { resolved: Array<{ id: string; title: string; since: number; resolvedAt: number }> } }).data.resolved
    const queueOpen = async () => "antrean" in ((await env.CACHE_KV.get<SignalHistory>(KEY, "json"))?.open ?? {})
    await index(DEMO_TENANT_ID, "reconciliation_needed")
    await tick(15)
    expect(await queueOpen()).toBe(false)
    await index("gerai-beres", "reconciliation_needed")
    await read("/overview")
    await tick(20)
    expect(await queueOpen()).toBe(false)
    await tick(30)
    expect(await queueOpen()).toBe(true)
    await index("gerai-beres", "issued")
    expect(await read("/overview")).toEqual([])
    await tick(45)
    const row = { id: "antrean", title: "Antrean Kiriman", since: expect.any(Number) as number, resolvedAt: expect.any(Number) as number }
    expect(await read("/overview")).toEqual([row])
    expect(await read("/sistem/kesehatan")).toEqual([row])
  })
})
