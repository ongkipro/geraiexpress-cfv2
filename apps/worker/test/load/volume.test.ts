// One gerai with very many parcels: how long its screens and its writes take in workerd's own SQLite (TASK-912).
// `GX_LOAD_BARE=1` measures the same without the indexes of tenant 0031. Skipped unless GX_LOAD is set; `GX_LOAD=300000 pnpm exec vitest run test/load` prints the milliseconds.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { describe, expect, it } from "vitest"
import { previousOf, resolvePreset } from "@gx/domain/period"
import { dailyStatsOf } from "../../src/analytics/queries"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"
import { appGet } from "../webhooks/helpers"

const N = Number((env as unknown as { GX_LOAD?: string }).GX_LOAD ?? 0)
const BARE = (env as unknown as { GX_LOAD_BARE?: string }).GX_LOAD_BARE === "1"
const DAYS = 90

describe.runIf(N > 0)("one busy gerai", () => {
  it(`answers with ${N} parcels`, { timeout: 900_000 }, async () => {
    const t = await checkoutGerai("volume")
    const first = await readyInv(t)
    await post(`/shipments/${first}/payment`, t.cookie, { method: "qris" }, `v-${first}`)
    expect((await post(`/shipments/${first}/dispatch`, t.cookie, {})).status).toBe(200)
    const now = Date.now()
    const out: Record<string, number> = {}
    const timed = async (name: string, f: () => Promise<unknown>) => {
      const runs: number[] = []
      for (let i = 0; i < 3; i++) {
        const at = Date.now()
        await f()
        runs.push(Date.now() - at)
      }
      out[name] = runs.sort((a, b) => a - b)[1]!
    }
    await runInDurableObject(t.vault, (_i, s) => {
      const sql = s.storage.sql
      const seq = `WITH RECURSIVE k(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM k WHERE n < ${N})`
      const slug = "replace(replace(printf('%07d', k.n), '0', 'x'), '1', 'y')"
      const at = `${now} - (k.n * ${Math.floor((DAYS * 86_400_000) / N)})`
      const clone = (table: string, key: string, over: Record<string, string>) => {
        const cols = sql.exec<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`).toArray().map((c) => c.name)
        sql.exec(`INSERT INTO ${table} (${cols.join(",")}) SELECT ${cols.map((c) => over[c] ?? `b.${c}`).join(",")} FROM (${seq} SELECT n FROM k) k, (SELECT * FROM ${table} WHERE ${key} = ? LIMIT 1) b`, first)
      }
      clone("inv_slugs", "slug", { slug })
      clone("quote_snapshots", "shipment_slug", { id: "'q' || k.n", shipment_slug: slug })
      clone("shipments", "slug", {
        slug, quote_snapshot_id: "'q' || k.n", awb_number: "'JX' || printf('%010d', k.n)", mengantar_order_code: "'O' || k.n", mengantar_order_item_id: "'I' || k.n",
        created_at: at, updated_at: at, issued_at: at, counter_paid_at: at,
        status: "CASE WHEN k.n % 20 = 0 THEN 'in_transit' WHEN k.n % 33 = 0 THEN 'rts_in_transit' ELSE 'delivered' END",
      })
      clone("counter_receipts", "shipment_slug", { id: "'r' || k.n", shipment_slug: slug, idempotency_key: "'i' || k.n", created_at: at })
      const ev = sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('shipment_events')").toArray().map((c) => c.name)
      const val: Record<string, string> = { event_key: "'e' || k.n || '-' || j.v", slug, source: "'webhook'", event_at: `${at} + j.v * 3600000`, recorded_at: at, mapped_status: "'in_transit'" }
      sql.exec(`INSERT INTO shipment_events (${ev.join(",")}) SELECT ${ev.map((c) => val[c] ?? "NULL").join(",")} FROM (${seq} SELECT n FROM k) k, (SELECT 1 AS v UNION SELECT 2 UNION SELECT 3 UNION SELECT 4) j`)
      if (BARE) for (const x of sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('shipments_slug','shipments_issued','shipments_dispatch','shipments_status','shipments_created','shipments_batch','shipments_bulk','shipments_awb_upper','shipments_poll','dispatch_journal_open','counter_receipts_created')").toArray()) sql.exec(`DROP INDEX ${x.name}`)
      out.megabyte = Math.round(sql.databaseSize / 1e6)
    })
    const ok = async (p: string) => expect((await appGet(p, t.cookie)).status, p).toBe(200)
    const period = resolvePreset("30d", now)
    await timed("kiriman", () => ok("/shipments"))
    await timed("kiriman cari nama", () => ok("/shipments?q=budi"))
    await timed("kiriman cari resi", () => ok("/shipments?q=JX0000000500"))
    await timed("beranda 30 hari", () => t.vault.dashboard(t.tenantId, { role: "gerai_admin", userId: "u", period, previous: previousOf(period), today: resolvePreset("today", now) }))
    await timed("beranda kasir", () => t.vault.dashboard(t.tenantId, { role: "cashier", userId: "u", period, previous: previousOf(period), today: resolvePreset("today", now) }))
    await timed("keuangan 30 hari", () => t.vault.financeView(t.tenantId, now, period))
    await timed("lencana menu", () => t.vault.needsActionBadge(t.tenantId))
    await timed("rekap harian", () => runInDurableObject(t.vault, (_i, s) => void dailyStatsOf(s.storage.sql, resolvePreset("today", now))))
    await timed("kesehatan", () => t.vault.healthSnapshot(t.tenantId))
    await timed("status polling", () => t.vault.pollStatus(t.tenantId))
    const made: string[] = []
    await timed("buat kiriman", async () => void made.push(await readyInv(t)))
    // Paid first and each issued once: an unpaid or repeated call would answer early.
    for (const m of made) expect((await post(`/shipments/${m}/payment`, t.cookie, { method: "qris" }, `v-${m}`)).status).toBe(200)
    await timed("terbitkan resi", async () => expect((await post(`/shipments/${made.pop()!}/dispatch`, t.cookie, {})).status).toBe(200))
    console.log(`BEBAN ${N}${BARE ? " tanpa indeks" : ""} ${JSON.stringify(out)}`)
  })
})
