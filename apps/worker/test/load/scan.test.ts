// TASK-912: a step at the counter must never read every parcel of the gerai. The key of `shipments` starts with
// `tenant_id`, so a lookup by `slug` needs its own index (0031); SQLite's query plan shows when one is missing.
import { runInDurableObject } from "cloudflare:test"
import { expect, it, vi } from "vitest"
import { resolvePreset } from "@gx/domain/period"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"
import { configureWebhook, deliver } from "../webhooks/helpers"

/** The tables that grow with every parcel. */
const BIG = /shipments|shipment_events|quote_snapshots|counter_receipts|dispatch_journal/

it("creating, paying, issuing, printing and tracking a parcel never scan the parcels, receipts or orders", { timeout: 60_000 }, async () => {
  const t = await checkoutGerai("pindai")
  const scans: string[] = []
  let queries = 0
  let step = ""
  const hook = await configureWebhook(t.cookie)
  await runInDurableObject(t.vault, (_i, s) => {
    const real = s.storage.sql
    const exec = (q: string, ...a: SqlStorageValue[]) => {
      if (/^\s*(SELECT|UPDATE|DELETE|WITH)/i.test(q) && BIG.test(q)) {
        queries++
        const plan = real.exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${q}`, ...a).toArray().map((r) => r.detail)
        // SQLite prints the alias of a table, so each statement's own aliases are read. A scan over an index reads every
        // entry too, except the partial one that holds only parcels still to be polled, in that order.
        const names = new Set([...q.matchAll(new RegExp(`(?:FROM|JOIN|UPDATE|INTO)\\s+(${BIG.source})(?:\\s+(?:AS\\s+)?(\\w+))?`, "gi"))].flatMap((m) => [m[1]!, m[2] ?? m[1]!]))
        const whole = plan.filter((d) => names.has(/^SCAN (\w+)/.exec(d)?.[1] ?? "") && !d.includes("shipments_poll"))
        if (whole.length) scans.push(`${step}: ${whole.join(" + ")}: ${q.replace(/\s+/g, " ").slice(0, 160)}`)
      }
      return real.exec(q, ...a)
    }
    Object.defineProperty(s.storage, "sql", { value: { exec, get databaseSize() { return real.databaseSize } }, configurable: true })
  })
  step = "create"
  const a = await readyInv(t)
  step = "pay"
  expect((await post(`/shipments/${a}/payment`, t.cookie, { method: "qris" }, `v-${a}`)).status).toBe(200)
  step = "issue"
  expect((await post(`/shipments/${a}/dispatch`, t.cookie, {})).status).toBe(200)
  step = "print"
  await t.vault.preparePrint(t.tenantId, { slugs: [a], actorId: "u", trackingHost: "x.test", record: true })
  step = "track"
  await t.vault.minisiteTrack(t.tenantId, a)
  const awb = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ a: string }>("SELECT awb_number AS a FROM shipments WHERE slug = ?", a).one().a)
  expect(await t.vault.trackLookup(t.tenantId, awb, false)).toMatchObject({ ok: true, value: { kind: "found" } })
  step = "webhook"
  expect((await deliver(hook.url, { cnote_no: awb, courier: "JNT", status_category: "ON DELIVERY" })).status).toBe(200)
  const status = () => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ v: string }>("SELECT status AS v FROM shipments WHERE awb_number = ?", awb).one().v)
  await vi.waitFor(async () => expect(await status()).toBe("in_transit"), { timeout: 10_000 })
  step = "menu badge"
  await t.vault.needsActionBadge(t.tenantId)
  step = "one day of Keuangan"
  await t.vault.financeView(t.tenantId, Date.now(), resolvePreset("today", Date.now()))
  step = "daily totals"
  await t.vault.runTimers(Date.now() + 400_000)
  step = "courier update"
  await t.vault.pollStatus(t.tenantId)
  expect(queries).toBeGreaterThan(20)
  expect(scans).toEqual([])
  // The check itself can fail: the same step without its index is reported.
  await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("DROP INDEX shipments_slug"))
  step = "without the index"
  await t.vault.minisiteTrack(t.tenantId, a)
  expect(scans.length).toBeGreaterThan(0)
})
