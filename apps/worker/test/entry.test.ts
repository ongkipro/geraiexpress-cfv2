// The Worker's entry (`src/index.ts`): which cron starts which job, and which queue goes to which consumer. The jobs
// themselves are tested in their own folders; here they are stubs, so a wrong or missing line in the entry fails.
import { env } from "cloudflare:workers"
import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const spy = vi.hoisted(() => {
  const calls: string[] = []
  return { calls, job: (name: string) => async (_env: unknown, arg?: unknown) => void calls.push(typeof arg === "string" ? `${name}:${arg}` : name), consumer: (name: string) => async () => void calls.push(name) }
})
vi.mock("../src/cron/finance", async (o) => ({ ...(await o<object>()), enqueueFinanceSync: spy.job("finance"), consumeFinanceBatch: spy.consumer("finance") }))
vi.mock("../src/hostnames/service", async (o) => ({ ...(await o<object>()), pollHosts: spy.job("pollHosts"), reapHosts: spy.job("reapHosts"), checkQuota: spy.job("checkQuota"), consumeHostnameBatch: spy.consumer("hostnames") }))
vi.mock("../src/onboarding/service", async (o) => ({ ...(await o<object>()), retryStuckOnboarding: spy.job("retryOnboarding"), notifyQueuedApplications: spy.job("notifyApplications") }))
vi.mock("../src/onboarding/seller-status", async (o) => ({ ...(await o<object>()), refreshSellerVerification: spy.job("sellerStatus") }))
vi.mock("../src/pricing/base-discounts", async (o) => ({ ...(await o<object>()), refreshBaseDiscounts: spy.job("baseDiscounts") }))
vi.mock("../src/pricing/rules", async (o) => ({ ...(await o<object>()), runDiscountVerifier: spy.job("discountVerifier") }))
vi.mock("../src/do/gerai-vault/credentials/rotation", async (o) => ({ ...(await o<object>()), revokeExpiredRoutes: spy.job("revokeRoutes") }))
vi.mock("../src/cron/prune", async (o) => ({ ...(await o<object>()), pruneExpired: spy.job("prune") }))
vi.mock("../src/cron/backup", async (o) => ({ ...(await o<object>()), exportIfDue: spy.job("export") }))
vi.mock("../src/cron/media-backup", async (o) => ({ ...(await o<object>()), copyIfDue: spy.job("mediaCopy") }))
vi.mock("../src/telemetry/checks", async (o) => ({ ...(await o<object>()), runChecks: spy.job("checks") }))
vi.mock("../src/email/mailer", async (o) => ({ ...(await o<object>()), dispatchDue: spy.job("email") }))
vi.mock("../src/webhooks/ingest", async (o) => ({ ...(await o<object>()), consumeWebhookBatch: spy.consumer("webhooks") }))
vi.mock("../src/bulk/service", async (o) => ({ ...(await o<object>()), consumeBulkBatch: spy.consumer("bulk") }))

let worker: ExportedHandler<Env>
// The runtime loaded the entry before the stubs above existed: load it once more, now with them.
beforeAll(async () => {
  vi.resetModules()
  worker = (await import("../src/index")).default as ExportedHandler<Env>
})

const config = Object.values(import.meta.glob("../../../wrangler.jsonc", { query: "?raw", import: "default", eager: true }))[0] as string
beforeEach(() => void spy.calls.splice(0))

const FIVE = ["checks", "discountVerifier", "email", "export", "mediaCopy", "notifyApplications", "retryOnboarding"]
const CRONS: Array<[cron: string, utc: string, jobs: string[]]> = [
  ["*/5 * * * *", "2026-12-25T03:00:00Z", [...FIVE, "finance:cron", "pollHosts"]],
  ["*/5 * * * *", "2026-12-25T03:05:00Z", FIVE],
  ["*/5 * * * *", "2026-12-25T03:10:00Z", [...FIVE, "pollHosts"]],
  ["*/5 * * * *", "2026-12-25T03:15:00Z", [...FIVE, "finance:cron"]],
  ["0 * * * *", "2026-12-25T03:00:00Z", ["revokeRoutes"]],
  ["0 19 * * *", "2026-12-25T19:00:00Z", ["baseDiscounts", "checkQuota", "finance:pending_rescan", "prune", "reapHosts", "sellerStatus"]],
]
const QUEUES: Array<[queue: string, consumer: string]> = [["gx-mengantar-webhooks", "webhooks"], ["gx-mengantar-finance-sync", "finance"], ["gx-bulk", "bulk"], ["gx-hostnames", "hostnames"]]

describe("Worker entry", () => {
  it.each(CRONS)("cron %s at %s starts exactly its jobs", async (cron, utc, jobs) => {
    const ctx = createExecutionContext()
    await worker.scheduled!(createScheduledController({ cron, scheduledTime: Date.parse(utc) }), env, ctx)
    await waitOnExecutionContext(ctx)
    expect([...spy.calls].sort()).toEqual([...jobs].sort())
  })

  it.each(QUEUES.flatMap(([q, c]) => ["", "-staging", "-production"].map((s) => [`${q}${s}`, c] as const)))("queue %s goes to the %s consumer", async (queue, consumer) => {
    await worker.queue!({ queue, messages: [] } as unknown as MessageBatch<unknown>, env, createExecutionContext())
    expect(spy.calls).toEqual([consumer])
  })

  it("an unknown queue fails instead of dropping its messages; every cron and queue of wrangler.jsonc is in the tables", async () => {
    await expect(worker.queue!({ queue: "gx-lain", messages: [] } as unknown as MessageBatch<unknown>, env, createExecutionContext())).rejects.toThrow("no consumer for queue gx-lain")
    const consumed = [...config.matchAll(/\{ "queue": "([^"]+)"/g)].map((m) => m[1]!)
    expect(consumed).toHaveLength(12)
    for (const q of consumed) expect(QUEUES.map(([k]) => k), q).toContain(q.replace(/-(staging|production)$/, ""))
    for (const m of config.matchAll(/"crons": (\[[^\]]+\])/g)) expect((JSON.parse(m[1]!) as string[]).sort()).toEqual([...new Set(CRONS.map(([c]) => c))].sort())
  })
})
