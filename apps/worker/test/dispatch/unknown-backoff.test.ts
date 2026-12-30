// How often the alarm reads an unknown issue again (DEC-337): every minute in its first hour, hourly after, and not at
// all once nothing more can be asked (no order number, past the key's memory). The INV stays in Perlu Tindakan with
// its bell, and the operator's own check still reads it.
import { runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { wibDay } from "@gx/domain/period"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { unknownIssueWait } from "../../src/do/gerai-vault/dispatch/read-back"
import { hostCache } from "../../src/host/lookup"
import { mockFaults, resetMock } from "../../src/mengantar/mock"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv, tapPublicApi } from "./helpers"

let untap: (() => Promise<void>) | null = null
beforeEach(() => {
  resetMock()
  hostCache.clear()
})
afterEach(async () => {
  await untap?.()
  untap = null
})

const MIN = 60_000
const HOUR = 60 * MIN
type T = Awaited<ReturnType<typeof checkoutGerai>>
const sql = <R extends Record<string, SqlStorageValue>>(t: T, q: string, ...b: SqlStorageValue[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...b).toArray())
const state = async (t: T, slug: string) => (await sql<{ d: string }>(t, "SELECT dispatch_state AS d FROM shipments WHERE slug = ?", slug))[0]!.d
const timer = async (t: T) => (await sql<{ d: number }>(t, "SELECT due_at AS d FROM vault_timers WHERE name = 'status_poll'"))[0]?.d ?? null
/** The create of the INV is this much older than `now`. */
const tried = (t: T, slug: string, at: number) => sql(t, "UPDATE dispatch_journal SET created_at = ?1, updated_at = ?1 WHERE slug = ?2 AND op = 'create_order'", at, slug)

/** An INV whose create got no answer and whose every later read and resend settles nothing. */
async function unknown(t: T) {
  const slug = await readyInv(t)
  mockFaults.order = "timeout_before_create"
  mockFaults.readBack = "timeout"
  expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(503)
  expect(await state(t, slug)).toBe("reconciliation_needed")
  return slug
}

/** Counts what reaches Mengantar; every resend is answered as still unknown (a rate limit). */
async function watch(t: T) {
  const seen = { resends: 0, searches: 0, reads: 0, ranges: [] as Array<{ startDate: string; endDate: string }> }
  untap = await tapPublicApi(t.vault, (url, init, forward) => {
    if (!url.pathname.endsWith("/order")) return forward()
    if (init?.method === "POST") {
      seen.resends++
      return Response.json({ success: false, message: "Too Many Requests" }, { status: 429 })
    }
    if (url.searchParams.has("keyword")) {
      seen.searches++
      seen.ranges.push(JSON.parse(url.searchParams.get("dateRange") ?? "{}") as { startDate: string; endDate: string })
    } else seen.reads++
    return forward()
  })
  return seen
}

describe("the alarm backs off an unknown issue", () => {
  it("by age: a minute in the first hour, an hour after, never past the key's memory without an order number", () => {
    expect(unknownIssueWait(0, false)).toBe(MIN)
    expect(unknownIssueWait(HOUR - 1, false)).toBe(MIN)
    expect(unknownIssueWait(HOUR, false)).toBe(HOUR)
    expect(unknownIssueWait(23 * HOUR - 1, false)).toBe(HOUR)
    expect(unknownIssueWait(23 * HOUR, false)).toBeNull()
    expect(unknownIssueWait(30 * 24 * HOUR, false)).toBeNull()
    // With its order number one read can still settle it.
    expect(unknownIssueWait(30 * 24 * HOUR, true)).toBe(HOUR)
  })

  it("reads it every minute, then hourly, then stops; it stays in Perlu Tindakan and the operator can still read it", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("mundurpoll")
    const slug = await unknown(t)
    const seen = await watch(t)
    const now = Date.now()
    // First hour: read at this tick, next tick in a minute.
    await t.vault.pollStatus(t.tenantId, now, true)
    expect(seen).toMatchObject({ searches: 1, resends: 1 })
    expect(await timer(t)).toBe(now + MIN)
    // Two hours old: not read again a minute after the last read, and the next tick is an hour after that read.
    await tried(t, slug, now - 2 * HOUR)
    await t.vault.pollStatus(t.tenantId, now + MIN, true)
    expect(seen).toMatchObject({ searches: 1, resends: 1 })
    expect(await timer(t)).toBe(now + HOUR)
    await t.vault.pollStatus(t.tenantId, now + HOUR, true)
    expect(seen).toMatchObject({ searches: 2, resends: 2 })
    expect(await timer(t)).toBe(now + 2 * HOUR)
    // Past the key's memory, without an order number: the alarm asks nothing more and is not armed for it.
    await tried(t, slug, now - 24 * HOUR)
    expect(await t.vault.pollStatus(t.tenantId, now + 3 * HOUR, true)).toMatchObject({ ok: true, value: { polled: 0, failed: 0 } })
    expect(seen).toMatchObject({ searches: 2, resends: 2 })
    expect(await timer(t)).toBeNull()
    expect(await state(t, slug)).toBe("reconciliation_needed")
    const kendala = ((await (await appGet("/shipments?tab=kendala", t.cookie)).json()) as { data: { items: Array<{ slug: string }> } }).data.items.map((r) => r.slug)
    expect(kendala).toContain(slug)
    const bell = ((await (await appGet("/notifications", t.cookie)).json()) as { data: { items: Array<{ kind: string }> } }).data.items.map((x) => x.kind)
    expect(bell).toContain("reconciliation_needed")
    // `Periksa Status ke Mengantar` reads it once, and sends no create past the key's memory.
    expect((await post(`/shipments/${slug}/reconcile`, t.cookie, {})).status).toBe(503)
    expect(seen).toMatchObject({ searches: 3, resends: 2 })
  })

  it("its minute ticks do not read the other shipments before they are due", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("mundurlain")
    const sent = await readyInv(t)
    expect((await post(`/shipments/${sent}/dispatch`, t.cookie, {})).status).toBe(200)
    await sql(t, "UPDATE shipments SET last_polled_at = NULL WHERE slug = ?", sent)
    await unknown(t)
    const seen = await watch(t)
    const now = Date.now()
    await t.vault.pollStatus(t.tenantId, now, true)
    expect(seen.reads).toBe(1)
    for (const m of [1, 2, 3]) await t.vault.pollStatus(t.tenantId, now + m * MIN, true)
    expect(seen.reads).toBe(1)
    expect(seen.resends).toBe(4)
    // Due again after its own interval (hourly while the webhook is not active).
    await t.vault.pollStatus(t.tenantId, now + HOUR, true)
    expect(seen.reads).toBe(2)
  })

  it("the search by receiver name runs from the day before the create to 48 h after it, however old the INV is", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("mundurjendela")
    const slug = await unknown(t)
    const seen = await watch(t)
    const at = Date.now() - 9 * 24 * HOUR
    await tried(t, slug, at)
    expect((await post(`/shipments/${slug}/reconcile`, t.cookie, {})).status).toBe(503)
    // From the WIB day before the create (its day at Mengantar may be the earlier one around midnight).
    expect(seen.ranges).toEqual([{ startDate: wibDay(at - 24 * HOUR), endDate: wibDay(at + 48 * HOUR) }])
    // A young one is searched up to today.
    await tried(t, slug, Date.now() - HOUR)
    await post(`/shipments/${slug}/reconcile`, t.cookie, {})
    expect(seen.ranges[1]!.endDate).toBe(wibDay(Date.now()))
  })

  it("a first-hour unknown issue is read before older hourly ones when more are due than one tick reads", { timeout: 60_000 }, async () => {
    const t = await checkoutGerai("mundururut")
    const hourly: string[] = []
    for (let i = 0; i < 6; i++) hourly.push(await unknown(t))
    const young = await unknown(t)
    await watch(t)
    const now = Date.now()
    for (const slug of hourly) {
      await tried(t, slug, now - 3 * HOUR)
      await sql(t, "UPDATE shipments SET last_polled_at = ? WHERE slug = ?", now - 2 * HOUR, slug)
    }
    await sql(t, "UPDATE shipments SET last_polled_at = ? WHERE slug = ?", now - MIN, young)
    await t.vault.pollStatus(t.tenantId, now, true)
    const read = (await sql<{ slug: string }>(t, "SELECT slug FROM shipments WHERE last_polled_at = ?", now)).map((r) => r.slug)
    expect(read).toHaveLength(5)
    expect(read).toContain(young)
    // The hourly ones left over are due at once: the next tick is a minute away, and it reads them.
    expect(await timer(t)).toBe(now + MIN)
    await t.vault.pollStatus(t.tenantId, now + MIN, true)
    expect((await sql<{ n: number }>(t, "SELECT COUNT(*) AS n FROM shipments WHERE last_polled_at < ?", now))[0]!.n).toBe(0)
  })
})

describe("the alarm keeps the other shipments on their own interval", () => {
  const awbOf = async (t: T, slug: string) => (await sql<{ a: string }>(t, "SELECT awb_number AS a FROM shipments WHERE slug = ?", slug))[0]!.a
  const issue = async (t: T) => {
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    return slug
  }

  it("a shipment skipped because of an unknown issue is read when its own interval ends, not an interval after that issue settled", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("mundurgeser")
    const sent = await issue(t)
    const t0 = Date.now()
    await sql(t, "UPDATE shipments SET last_polled_at = ? WHERE slug = ?", t0, sent)
    const lost = await unknown(t)
    // 50 minutes later the shipment is not due yet; the unknown issue settles in this very tick (its resend creates the order).
    const tick = t0 + 50 * MIN
    await t.vault.pollStatus(t.tenantId, tick, true)
    expect(await state(t, lost)).toBe("issued")
    expect((await sql<{ p: number }>(t, "SELECT last_polled_at AS p FROM shipments WHERE slug = ?", sent))[0]!.p).toBe(t0)
    expect(await timer(t)).toBeLessThanOrEqual(t0 + HOUR)
    expect(await timer(t)).toBeGreaterThanOrEqual(tick + MIN)
  })

  it("a shipment that asks to be read at once while a poll runs is read a minute later, not an interval later", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("mundursegera")
    const a = await issue(t)
    const b = await issue(t)
    const second = await awbOf(t, b)
    await sql(t, "UPDATE shipments SET last_polled_at = 1 WHERE slug = ?", a)
    await sql(t, "UPDATE shipments SET last_polled_at = 2 WHERE slug = ?", b)
    // While the second one is read, the first (already read in this run) is marked for a read at once, as a moved
    // unknown cancel is (`last_polled_at = NULL`).
    let store: DurableObjectStorage | null = null
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void (store = s.storage))
    untap = await tapPublicApi(t.vault, (url, _init, forward) => {
      if (url.searchParams.get("tracking_id") === second) store!.sql.exec("UPDATE shipments SET last_polled_at = NULL WHERE slug = ?", a)
      return forward()
    })
    const now = Date.now()
    expect(await t.vault.pollStatus(t.tenantId, now, true)).toMatchObject({ ok: true, value: { polled: 2 } })
    expect((await sql<{ p: number | null }>(t, "SELECT last_polled_at AS p FROM shipments WHERE slug = ?", a))[0]!.p).toBeNull()
    expect(await timer(t)).toBe(now + MIN)
  })
})
