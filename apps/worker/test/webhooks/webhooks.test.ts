// TASK-204: webhook routing, verification-in-object, inbox before ack, apply, sweep/retention, status combine and the
// polling floor (spec 01 §2.7, §3; PR-02b).
import { env } from "cloudflare:workers"
import { evictDurableObject, runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hmacSha256Hex } from "../../src/crypto"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { insertShipment, readShipment, recordCustody } from "../../src/do/gerai-vault/status"
import { hostCache } from "../../src/host/lookup"
import { mockOrders, mockScan, resetMock } from "../../src/mengantar/mock"
import { verifySignature } from "../../src/webhooks/verify"
import { appGet, appPost, configureWebhook, deliver, WEBHOOK_TEST_VALUE, seedConnected } from "./helpers"


async function addShipment(vault: ReturnType<typeof vaultFor>, tenantId: string, slug: string, awb: string) {
  await runInDurableObject(vault, (_i: GeraiVaultDO, state) => {
    state.storage.transactionSync(() => insertShipment(state.storage.sql, { tenantId, slug, courierCode: "JNE", orderCode: `ORD-${slug}`, awb, status: "ready_for_pickup" }, Date.now()))
  })
}
const shipment = (vault: ReturnType<typeof vaultFor>, slug: string) => runInDurableObject(vault, (_i: GeraiVaultDO, s) => readShipment(s.storage.sql, slug)!)
const inboxRows = (vault: ReturnType<typeof vaultFor>) => runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ event_key: string; state: string; provider_event_at: number }>("SELECT event_key, state, provider_event_at FROM webhook_inbox ORDER BY received_at").toArray())
/** The webhook has been delivering since before the scans of this test. */
const deliveringSince = (vault: ReturnType<typeof vaultFor>, at: string) => runInDurableObject(vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE webhook_inbox SET received_at = ?", Date.parse(at)))
type Ev = { source: string; raw_category: string | null; mapped_status: string | null; status_text: string | null; event_at_text: string | null }
const eventsOf = (vault: ReturnType<typeof vaultFor>, slug: string) => runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<Ev>("SELECT source, raw_category, mapped_status, status_text, event_at_text FROM shipment_events WHERE slug = ? ORDER BY event_at, recorded_at", slug).toArray())
const webhookState = async (cookie: string) => ((await (await appGet("/settings/mengantar", cookie)).json()) as { data: { webhookState: string } }).data.webhookState
const appliedKeys = async (vault: ReturnType<typeof vaultFor>, tenantId: string) => {
  for (const r of await inboxRows(vault)) if (r.state === "received") await vault.applyWebhook(tenantId, r.event_key)
}

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

describe("signature (Mengantar docs test vector)", () => {
  it("matches the published vector; rejects stale, tampered and sandbox-on-production", async () => {
    const body = '{"cnote_no":"JNE1234567890","order_id":"ORD-000123","courier":"JNE","status_category":"DELIVERED"}'
    const sig = "05826dec707ea7164801d952cb7eaf7ce9adc0c8aa0b93366480434164a1a111"
    const at = 1787548800000
    const base = { timestamp: String(at), signature: sig, rawBody: body, environmentHeader: null, expect: "sandbox" as const }
    expect(await verifySignature("testsecret", base, at + 1000)).toEqual({ ok: true, eventAt: at })
    expect(await verifySignature("testsecret", base, at + 5 * 60_000 + 1)).toEqual({ ok: false, reason: "STALE_TIMESTAMP" })
    expect(await verifySignature("testsecret", { ...base, rawBody: body.replace("DELIVERED", "RTS") }, at)).toEqual({ ok: false, reason: "BAD_SIGNATURE" })
    expect(await verifySignature("testsecret", { ...base, environmentHeader: "sandbox", expect: "production" }, at)).toEqual({ ok: false, reason: "WRONG_ENVIRONMENT" })
    expect(await verifySignature("testsecret", { ...base, signature: null }, at)).toEqual({ ok: false, reason: "MISSING_HEADERS" })
  })
})

describe("ingest → inbox → apply (spec 01 §2.7)", () => {
  it("setup flow: URL, secret, first verified delivery activates; status applied and shipment_index republished", async () => {
    const t = await seedConnected("alur")
    const before = (await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: { webhookState: string; hasSecret: boolean } }
    expect(before.data).toMatchObject({ webhookState: "awaiting_seller_setup", hasSecret: false })
    const { url } = await configureWebhook(t.cookie)
    // The same URL on every read (token created once).
    expect(((await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: { webhookUrl: string } }).data.webhookUrl).toBe(url)
    await addShipment(t.vault, t.tenantId, "a1b2c3d", "JNE0001")
    const r = await deliver(url, { cnote_no: "JNE0001", order_id: "ORD-a1b2c3d", courier: "JNE", status_category: "ON DELIVERY" })
    expect(r.status).toBe(200)
    expect(await r.text()).toBe("")
    const rows = await inboxRows(t.vault)
    expect(rows).toHaveLength(1)
    await appliedKeys(t.vault, t.tenantId)
    expect((await shipment(t.vault, "a1b2c3d")).status).toBe("in_transit")
    const after = (await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: { webhookState: string; hasSecret: boolean; lastEventAt: number } }
    expect(after.data).toMatchObject({ webhookState: "active", hasSecret: true })
    // shipment_index: version 1 at creation, version 2 after the status change; D1 holds the latest.
    await t.vault.flushOutbox(Date.now() + 60_000)
    const idx = await env.DB.prepare("SELECT status, version FROM shipment_index WHERE tenant_id = ? AND slug = 'a1b2c3d'").bind(t.tenantId).first<{ status: string; version: number }>()
    expect(idx).toEqual({ status: "in_transit", version: 2 })
  })

  it("unknown, malformed or revoked token → 404 without a body; bad signature → 401 + secret_mismatch before activation", async () => {
    const t = await seedConnected("tolak")
    const { url, token } = await configureWebhook(t.cookie)
    const unknown = await deliver(url.replace(token, "A".repeat(43)), { status_category: "DELIVERED" })
    expect(unknown.status).toBe(404)
    expect(await unknown.text()).toBe("")
    expect((await deliver(url.replace(token, "short"), {})).status).toBe(404)
    const bad = await deliver(url, { cnote_no: "X", status_category: "DELIVERED" }, { secret: "wrong-secret-123" })
    expect(bad.status).toBe(401)
    expect(((await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: { webhookState: string } }).data.webhookState).toBe("secret_mismatch")
    expect((await deliver(url, { status_category: "DELIVERED" }, { ts: Date.now() - 6 * 60_000 })).status).toBe(401)
    expect(await inboxRows(t.vault)).toHaveLength(0)
    await env.DB.prepare("UPDATE webhook_routes SET state = 'revoked', revoked_at = ? WHERE tenant_id = ?").bind(Date.now(), t.tenantId).run()
    expect((await deliver(url, { status_category: "DELIVERED" })).status).toBe(404)
  })

  it("production connection refuses sandbox deliveries", async () => {
    const t = await seedConnected("produksi", { environment: "production" })
    const { url } = await configureWebhook(t.cookie)
    expect((await deliver(url, { cnote_no: "X", status_category: "DELIVERED" }, { env: "sandbox" })).status).toBe(401)
  })

  it("duplicate delivery is one inbox row; restart between ingest and consumption still applies once", async () => {
    const t = await seedConnected("ganda")
    const { url } = await configureWebhook(t.cookie)
    await addShipment(t.vault, t.tenantId, "d1d2d3d", "JNE0002")
    const ts = Date.now()
    const body = { cnote_no: "JNE0002", order_id: "ORD-d1d2d3d", courier: "JNE", status_category: "DELIVERED" }
    expect((await deliver(url, body, { ts })).status).toBe(200)
    expect((await deliver(url, body, { ts })).status).toBe(200)
    const rows = await inboxRows(t.vault)
    expect(rows).toHaveLength(1)
    await evictDurableObject(t.vault)
    const a = await t.vault.applyWebhook(t.tenantId, rows[0]!.event_key)
    const b = await t.vault.applyWebhook(t.tenantId, rows[0]!.event_key)
    expect(a.ok && b.ok && [a.value.state, b.value.state]).toEqual(expect.arrayContaining(["noop"]))
    // Apply latency counts from receipt; a repeated apply has none.
    // Both steps in one turn of the object: the queue still holds the message of the delivery and may apply the row in between.
    const c = await runInDurableObject(t.vault, (i: GeraiVaultDO, s) => {
      s.storage.sql.exec("UPDATE webhook_inbox SET state = 'received', received_at = ?", ts - 5_000)
      return i.applyWebhook(t.tenantId, rows[0]!.event_key, ts)
    })
    expect(c.ok && c.value.latencyMs).toBe(5_000)
    expect(b.ok && b.value.latencyMs).toBeUndefined()
    expect((await shipment(t.vault, "d1d2d3d")).status).toBe("delivered")
    const events = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipment_events WHERE slug = 'd1d2d3d' AND source = 'webhook'").one().n)
    expect(events).toBe(1)
  })

  it("enqueue failure after commit: the sweep re-enqueues rows still received after 10 minutes; retention deletes old applied rows", async () => {
    const t = await seedConnected("sapu")
    const { token } = await configureWebhook(t.cookie)
    await addShipment(t.vault, t.tenantId, "s1s2s3s", "JNE0003")
    const raw = JSON.stringify({ cnote_no: "JNE0003", status_category: "PICKED UP" })
    const ts = String(Date.now())
    // Ingest without the Worker's enqueue = the enqueue failed after the commit.
    const ing = await t.vault.ingestWebhook(t.tenantId, { token, timestamp: ts, signature: await hmacSha256Hex(WEBHOOK_TEST_VALUE, `${ts}.${raw}`), environmentHeader: "sandbox", rawBody: raw })
    expect(ing).toMatchObject({ ok: true, value: { duplicate: false } })
    expect(await t.vault.sweepInbox(t.tenantId, Date.now() + 60_000)).toEqual({ ok: true, value: { resent: 0, deleted: 0 } })
    expect(await t.vault.sweepInbox(t.tenantId, Date.now() + 11 * 60_000)).toMatchObject({ ok: true, value: { resent: 1 } })
    await appliedKeys(t.vault, t.tenantId)
    expect((await shipment(t.vault, "s1s2s3s")).status).toBe("in_transit")
    expect(await t.vault.sweepInbox(t.tenantId, Date.now() + 31 * 24 * 3600_000)).toMatchObject({ ok: true, value: { deleted: 1 } })
    expect(await inboxRows(t.vault)).toHaveLength(0)
  })

  it("two events consumed in reverse order after a restart: stale non-terminal ignored, terminal never regresses", async () => {
    const t = await seedConnected("balik")
    const { url } = await configureWebhook(t.cookie)
    await addShipment(t.vault, t.tenantId, "r1r2r3r", "JNE0004")
    const now = Date.now()
    await deliver(url, { cnote_no: "JNE0004", status_category: "ON DELIVERY" }, { ts: now - 3 * 60_000 })
    await deliver(url, { cnote_no: "JNE0004", status_category: "DELIVERED" }, { ts: now - 60_000 })
    const rows = (await inboxRows(t.vault)).sort((a, b) => b.provider_event_at - a.provider_event_at)
    await t.vault.applyWebhook(t.tenantId, rows[0]!.event_key) // DELIVERED first
    await evictDurableObject(t.vault)
    await t.vault.applyWebhook(t.tenantId, rows[1]!.event_key) // older ON DELIVERY afterwards
    expect((await shipment(t.vault, "r1r2r3r")).status).toBe("delivered")
  })

  it("DEC-261: a PENDING PICKUP sent after ON DELIVERY (newer header time) stays in history but never pulls the status back", async () => {
    const t = await seedConnected("mundur")
    const { url } = await configureWebhook(t.cookie)
    await addShipment(t.vault, t.tenantId, "m1m2m3m", "JNE0005")
    const now = Date.now()
    await deliver(url, { cnote_no: "JNE0005", status_category: "ON DELIVERY" }, { ts: now - 3 * 60_000 })
    await appliedKeys(t.vault, t.tenantId)
    // Flagged as stuck by the sweep: the late booking event must not clear the flag or move the event time.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("UPDATE shipments SET stuck_attention_at = 123 WHERE slug = 'm1m2m3m'"))
    const before = await shipment(t.vault, "m1m2m3m")
    await deliver(url, { cnote_no: "JNE0005", status_category: "PENDING PICKUP" }, { ts: now - 60_000 })
    await appliedKeys(t.vault, t.tenantId)
    const s = await shipment(t.vault, "m1m2m3m")
    expect(s).toMatchObject({ status: "in_transit", provider_status: "in_transit", last_provider_rank: 30 })
    expect(s.last_provider_event_at).toBe(before.last_provider_event_at)
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ v: number | null }>("SELECT stuck_attention_at AS v FROM shipments WHERE slug = 'm1m2m3m'").one().v)).toBe(123)
    const events = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ raw_category: string; mapped_status: string }>("SELECT raw_category, mapped_status FROM shipment_events WHERE slug = 'm1m2m3m' ORDER BY event_at").toArray())
    expect(events).toEqual([{ raw_category: "ON DELIVERY", mapped_status: "in_transit" }, { raw_category: "PENDING PICKUP", mapped_status: "ready_for_pickup" }])
    expect((await inboxRows(t.vault)).map((r) => r.state)).toEqual(["applied", "applied"])
  })

  it("an event for an unknown shipment is kept and marked rejected (no transition)", async () => {
    const t = await seedConnected("asing")
    const { url } = await configureWebhook(t.cookie)
    expect((await deliver(url, { cnote_no: "NOPE", status_category: "DELIVERED" })).status).toBe(200)
    const [row] = await inboxRows(t.vault)
    expect(await t.vault.applyWebhook(t.tenantId, row!.event_key)).toMatchObject({ ok: true, value: { state: "rejected" } })
  })
})

describe("status combine in the object (spec 01 §3.6, both orders and after restart)", () => {
  const obs = (vault: ReturnType<typeof vaultFor>, slug: string, key: string, category: string, at: number, source: "webhook" | "poll" = "webhook") =>
    runInDurableObject(vault, async (_i: GeraiVaultDO, s) => {
      const { recordProviderObservation } = await import("../../src/do/gerai-vault/status")
      const { mapMengantarCategory } = await import("@gx/domain/status")
      s.storage.transactionSync(() => recordProviderObservation(s.storage.sql, { slug, eventKey: key, source, rawCategory: category, mapped: mapMengantarCategory(category), eventAt: at, eventAtText: null }, Date.now()))
    })
  const custody = (vault: ReturnType<typeof vaultFor>, slug: string, stage: "handed_to_courier" | "rts_at_gerai" | "rts_returned_to_sender" | "cancelled_local") =>
    runInDurableObject(vault, (_i: GeraiVaultDO, s) => s.storage.transactionSync(() => recordCustody(s.storage.sql, { slug, stage, eventKey: `local:${slug}:${stage}` }, Date.now())))

  it("webhook in_transit 10:15:40 vs poll rts_in_transit 10:15 → rts_in_transit in both orders", async () => {
    const t = await seedConnected("urutan")
    for (const [slug, order] of [["u1u1u1u", 0], ["u2u2u2u", 1]] as const) {
      await addShipment(t.vault, t.tenantId, slug, `AWB-${slug}`)
      const a = () => obs(t.vault, slug, `w-${slug}`, "ON DELIVERY", Date.parse("2026-11-15T10:15:40+07:00"))
      const b = () => obs(t.vault, slug, `p-${slug}`, "RTS", Date.parse("2026-11-15T10:15:00+07:00"), "poll")
      const [first, second] = order === 0 ? [a, b] : [b, a]
      await first()
      await evictDurableObject(t.vault)
      await second()
      expect((await shipment(t.vault, slug)).status).toBe("rts_in_transit")
    }
  })

  it("custody wins: handover vs ready_for_pickup, Meja Retur vs in_transit, handback vs delivered (+conflict), local cancel blocks handover after restart", async () => {
    const t = await seedConnected("kustodi")
    const later = Date.now() + 60_000
    await addShipment(t.vault, t.tenantId, "k1k1k1k", "AWB-K1")
    await custody(t.vault, "k1k1k1k", "handed_to_courier")
    await obs(t.vault, "k1k1k1k", "k1", "PENDING PICKUP", later)
    expect((await shipment(t.vault, "k1k1k1k")).status).toBe("handed_to_courier")

    await addShipment(t.vault, t.tenantId, "k2k2k2k", "AWB-K2")
    await custody(t.vault, "k2k2k2k", "rts_at_gerai")
    await obs(t.vault, "k2k2k2k", "k2", "ON DELIVERY", later)
    expect((await shipment(t.vault, "k2k2k2k")).status).toBe("rts_at_gerai")

    await addShipment(t.vault, t.tenantId, "k3k3k3k", "AWB-K3")
    await custody(t.vault, "k3k3k3k", "rts_returned_to_sender")
    await obs(t.vault, "k3k3k3k", "k3", "DELIVERED", later)
    const k3 = await shipment(t.vault, "k3k3k3k")
    expect(k3.status).toBe("rts_returned_to_sender")
    expect(k3.provider_status_conflict_at).not.toBeNull()

    await addShipment(t.vault, t.tenantId, "k4k4k4k", "AWB-K4")
    await custody(t.vault, "k4k4k4k", "cancelled_local")
    await evictDurableObject(t.vault)
    const k4 = await shipment(t.vault, "k4k4k4k")
    expect(k4.status).toBe("cancelled")
  })

  it("a hub scan puts a waiting INV on its way and gives way to every status the courier names, whatever the times, order and source", { timeout: 60_000 }, async () => {
    const t = await seedConnected("hub")
    const noon = Date.parse("2026-11-15T12:00:00+07:00")
    const H = 3600_000
    let n = 0
    const next = async () => {
      const slug = `hub${String(n++).padStart(4, "0")}`
      await addShipment(t.vault, t.tenantId, slug, `AWB-${slug}`)
      return slug
    }
    for (const [category, at, status] of [
      ["PENDING PICKUP", noon + H, "in_transit"],
      ["PICKED UP", noon - H, "in_transit"],
      ["UNDELIVERED", noon - H, "undelivery_hold"],
      ["RTS", noon - H, "rts_in_transit"], // the same words on the way back
    ] as const)
      for (const source of ["webhook", "poll"] as const)
        for (const hubFirst of [true, false]) {
          const slug = await next()
          const scans = [() => obs(t.vault, slug, `hub-${slug}`, "IN WAREHOUSE", noon, source), () => obs(t.vault, slug, `named-${slug}`, category, at, source)]
          for (const scan of hubFirst ? scans : scans.reverse()) await scan()
          expect([category, source, hubFirst, (await shipment(t.vault, slug)).status]).toEqual([category, source, hubFirst, status])
        }
    const [hub, booked] = [await next(), await next()]
    await obs(t.vault, hub, "h1", "IN WAREHOUSE", noon)
    await obs(t.vault, hub, "h2", "OUTGOING", noon + H)
    expect(await shipment(t.vault, hub)).toMatchObject({ status: "in_transit", provider_status: "in_transit", last_provider_rank: 20, last_provider_event_at: noon + H })
    expect((await eventsOf(t.vault, hub)).map((e) => [e.raw_category, e.mapped_status])).toEqual([["IN WAREHOUSE", null], ["OUTGOING", null]])
    // SiCepat files its booking scan under `ON PROCESS`: the parcel may still be at the gerai.
    await obs(t.vault, booked, "b1", "PENDING PICKUP", noon)
    await obs(t.vault, booked, "b2", "ON PROCESS", noon + H)
    expect(await shipment(t.vault, booked)).toMatchObject({ status: "ready_for_pickup", last_provider_event_at: noon })
  })

  it("permutation property: random arrival orders of mixed observations and restarts give one stored status", { timeout: 60_000 }, async () => {
    const t = await seedConnected("permutasi")
    const cats = ["PENDING PICKUP", "IN WAREHOUSE", "OUTGOING", "ON DELIVERY", "UNDELIVERED", "RTS", "RETURNED", "DELIVERED", "CANCELED", "LOST"]
    const base = Date.parse("2026-11-15T09:00:00+07:00")
    for (let round = 0; round < 6; round++) {
      const seq = Array.from({ length: 5 }, (_, i) => ({ key: `r${round}-${i}`, cat: cats[crypto.getRandomValues(new Uint8Array(1))[0]! % cats.length]!, at: base + (crypto.getRandomValues(new Uint16Array(1))[0]! % 300) * 1000 }))
      const results = new Set<string>()
      for (let p = 0; p < 3; p++) {
        const slug = `p${round}${p}pppp`.slice(0, 7)
        await addShipment(t.vault, t.tenantId, slug, `AWB-${round}-${p}`)
        const order = [...seq].sort(() => (crypto.getRandomValues(new Uint8Array(1))[0]! & 1 ? 1 : -1))
        for (const [i, o] of order.entries()) {
          await obs(t.vault, slug, `${slug}-${o.key}`, o.cat, o.at)
          if (i === 2) await evictDurableObject(t.vault)
        }
        results.add((await shipment(t.vault, slug)).status)
      }
      expect(results.size, JSON.stringify(seq)).toBe(1)
    }
  })
})

describe("polling floor (PR-02b)", () => {
  it("hourly while the webhook is not active; history entries become observations; daily after activation", { timeout: 30_000 }, async () => {
    const t = await seedConnected("poll")
    await addShipment(t.vault, t.tenantId, "q1q1q1q", "JNEPOLL1")
    mockOrders.set("JNEPOLL1", { cnote_no: "JNEPOLL1", ORDER_ID: "ORD-q1q1q1q", status: "ON DELIVERY", history: [mockScan("JNE", "PENDING PICKUP", "15-11-2026 09:00"), mockScan("JNE", "ON DELIVERY", "15-11-2026 10:15")] })
    const now = Date.now()
    expect(await t.vault.pollStatus(t.tenantId, now)).toEqual({ ok: true, value: { polled: 1, changed: 1, failed: 0 } })
    expect((await shipment(t.vault, "q1q1q1q")).status).toBe("in_transit")
    const timer = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ due_at: number }>("SELECT due_at FROM vault_timers WHERE name = 'status_poll'").toArray()[0]?.due_at)
    expect(await timer()).toBe(now + 3600_000)
    // Re-polling the same history records nothing new.
    expect(await t.vault.pollStatus(t.tenantId, now + 3600_000)).toEqual({ ok: true, value: { polled: 1, changed: 0, failed: 0 } })
    // Activate the webhook → daily reconcile.
    const { url } = await configureWebhook(t.cookie)
    await deliver(url, { cnote_no: "OTHER", status_category: "ON DELIVERY" })
    expect(await t.vault.pollStatus(t.tenantId, now + 7200_000)).toMatchObject({ ok: true })
    expect(await timer()).toBe(now + 7200_000 + 24 * 3600_000)
    // The alarm is armed for the earliest timer.
    const alarm = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.getAlarm())
    expect(alarm).not.toBeNull()
  })

  it("replacing an active webhook secret starts the hourly floor at once (Sol delta A-2)", async () => {
    const t = await seedConnected("gantirahasia")
    await addShipment(t.vault, t.tenantId, "r2r2r2r", "JNEGANTI1")
    mockOrders.set("JNEGANTI1", { cnote_no: "JNEGANTI1", ORDER_ID: "ORD-r2r2r2r", status: "ON DELIVERY", history: [] })
    const { url } = await configureWebhook(t.cookie)
    await deliver(url, { cnote_no: "OTHER", status_category: "ON DELIVERY" })
    const now = Date.now()
    await t.vault.pollStatus(t.tenantId, now)
    const timer = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ due_at: number }>("SELECT due_at FROM vault_timers WHERE name = 'status_poll'").toArray()[0]?.due_at)
    expect(await timer()).toBe(now + 24 * 3600_000)
    expect((await appPost("/settings/mengantar/webhook-secret", t.cookie, { secret: "rahasia-baru-yang-salah-ketik-123" })).status).toBe(200)
    const due = (await timer())!
    expect(due).toBeLessThanOrEqual(Date.now() + 3600_000)
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.getAlarm())).toBeLessThanOrEqual(due)
  })

  it("a provider change missed by an active webhook marks the connection paused", async () => {
    const t = await seedConnected("jeda")
    const { url } = await configureWebhook(t.cookie)
    await deliver(url, { cnote_no: "OTHER", status_category: "ON DELIVERY" })
    await deliveringSince(t.vault, "2026-10-20T00:00:00Z")
    await addShipment(t.vault, t.tenantId, "j1j1j1j", "JNEJEDA1")
    mockOrders.set("JNEJEDA1", { cnote_no: "JNEJEDA1", ORDER_ID: "ORD-j1j1j1j", status: "DELIVERED", history: [mockScan("JNE", "DELIVERED", "01-11-2026 09:00")] })
    await t.vault.pollStatus(t.tenantId)
    expect(((await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: { webhookState: string } }).data.webhookState).toBe("paused")
    expect((await shipment(t.vault, "j1j1j1j")).status).toBe("delivered")
  })

  it("a pause is still found after the 30-day clean-up emptied the inbox, but never for a change before the last delivery", async () => {
    const t = await seedConnected("jedalama")
    const { url } = await configureWebhook(t.cookie)
    await deliver(url, { cnote_no: "OTHER", status_category: "ON DELIVERY" })
    const quietSince = Date.parse("2026-10-20T00:00:00Z")
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => {
      s.storage.sql.exec("DELETE FROM webhook_inbox")
      s.storage.sql.exec("UPDATE mengantar_connections SET webhook_last_event_at = ?", quietSince)
    })
    await addShipment(t.vault, t.tenantId, "j3j3j3j", "JNEJEDA3")
    mockOrders.set("JNEJEDA3", { cnote_no: "JNEJEDA3", ORDER_ID: "ORD-j3j3j3j", status: "ON DELIVERY", history: [mockScan("JNE", "ON DELIVERY", "19-10-2026 09:00")] })
    await t.vault.pollStatus(t.tenantId)
    expect(await webhookState(t.cookie)).toBe("active")
    mockOrders.set("JNEJEDA3", { cnote_no: "JNEJEDA3", ORDER_ID: "ORD-j3j3j3j", status: "DELIVERED", history: [mockScan("JNE", "ON DELIVERY", "19-10-2026 09:00"), mockScan("JNE", "DELIVERED", "01-11-2026 09:00")] })
    await t.vault.pollStatus(t.tenantId)
    expect(await webhookState(t.cookie)).toBe("paused")
  })

  it("DEC-261: a poll that restores a status the webhook already delivered does not mark it paused", async () => {
    const t = await seedConnected("pulih")
    const { url } = await configureWebhook(t.cookie)
    await addShipment(t.vault, t.tenantId, "p1p1p1p", "JNEPULIH1")
    await deliver(url, { cnote_no: "JNEPULIH1", status_category: "ON DELIVERY" })
    await appliedKeys(t.vault, t.tenantId)
    // The projection the old ordering key left behind: pulled back by a late booking event.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("UPDATE shipments SET status = 'ready_for_pickup', provider_status = 'ready_for_pickup', last_provider_rank = 10 WHERE slug = 'p1p1p1p'"))
    mockOrders.set("JNEPULIH1", { cnote_no: "JNEPULIH1", ORDER_ID: "ORD-p1p1p1p", status: "ON DELIVERY", history: [mockScan("JNE", "ON DELIVERY", "01-11-2026 09:00")] })
    await t.vault.pollStatus(t.tenantId)
    expect((await shipment(t.vault, "p1p1p1p")).status).toBe("in_transit")
    expect(((await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: { webhookState: string } }).data.webhookState).toBe("active")
  })

  it("DEC-261: an older webhook of the same status does not hide a later scan only the poll saw", async () => {
    const t = await seedConnected("ulang")
    const { url } = await configureWebhook(t.cookie)
    await addShipment(t.vault, t.tenantId, "u1u1u1u", "JNEULANG1")
    await deliver(url, { cnote_no: "OTHER", status_category: "ON DELIVERY" })
    await deliveringSince(t.vault, "2026-10-20T00:00:00Z")
    const old = Date.parse("2026-11-01T02:00:00Z")
    await runInDurableObject(t.vault, async (_i: GeraiVaultDO, st) => {
      const { recordProviderObservation } = await import("../../src/do/gerai-vault/status")
      const { mapMengantarCategory } = await import("@gx/domain/status")
      const put = (key: string, category: string, at: number) =>
        recordProviderObservation(st.storage.sql, { slug: "u1u1u1u", eventKey: key, source: "webhook", rawCategory: category, mapped: mapMengantarCategory(category), eventAt: at, eventAtText: null }, Date.now())
      st.storage.transactionSync(() => (put("w1", "ON DELIVERY", old), put("w2", "UNDELIVERED", old + 3600_000)))
    })
    // Second delivery attempt on 3 Nov (WIB): after both webhooks, older than two hours, never sent by webhook.
    mockOrders.set("JNEULANG1", { cnote_no: "JNEULANG1", ORDER_ID: "ORD-u1u1u1u", status: "ON DELIVERY", history: [mockScan("JNE", "ON DELIVERY", "03-11-2026 09:00")] })
    await t.vault.pollStatus(t.tenantId)
    expect((await shipment(t.vault, "u1u1u1u")).status).toBe("in_transit")
    expect(((await (await appGet("/settings/mengantar", t.cookie)).json()) as { data: { webhookState: string } }).data.webhookState).toBe("paused")
  })
})

describe("polled order in the live shape (production 2026-12-24)", () => {
  it("JNE: the order's status drives the shipment, scan codes stay history-only, later scans never duplicate rows", { timeout: 30_000 }, async () => {
    const t = await seedConnected("bentukjne")
    await addShipment(t.vault, t.tenantId, "b1b1b1b", "JNEBENTUK1")
    const h1 = [mockScan("JNE", "PENDING PICKUP", "15-11-2026 09:00"), mockScan("JNE", "ON DELIVERY", "15-11-2026 10:15")]
    mockOrders.set("JNEBENTUK1", { cnote_no: "JNEBENTUK1", ORDER_ID: "ORD-b1b1b1b", status: "DELIVERY COURIER", history: h1 })
    await t.vault.pollStatus(t.tenantId)
    expect((await shipment(t.vault, "b1b1b1b")).status).toBe("in_transit")
    mockOrders.set("JNEBENTUK1", { cnote_no: "JNEBENTUK1", ORDER_ID: "ORD-b1b1b1b", status: "DELIVERED", history: [...h1, mockScan("JNE", "DELIVERED", "15-11-2026 13:30")] })
    await t.vault.pollStatus(t.tenantId)
    await t.vault.pollStatus(t.tenantId)
    const s = await shipment(t.vault, "b1b1b1b")
    expect(s).toMatchObject({ status: "delivered", last_provider_event_at: Date.parse("2026-11-15T13:30:00+07:00") })
    expect((await eventsOf(t.vault, "b1b1b1b")).map((e) => [e.raw_category, e.mapped_status, e.status_text])).toEqual([
      ["RC1", null, "SHIPMENT RECEIVED AT [BANDUNG]"],
      ["DELIVERY COURIER", "in_transit", "WITH DELIVERY COURIER [BANDUNG]"],
      ["DELIVERED", "delivered", "DELIVERED TO [PENERIMA | BANDUNG]"],
    ])
  })

  it("a status that changes without a new scan is recorded once; an entry's own 'delivered' never beats an order in return", async () => {
    const t = await seedConnected("bentuktetap")
    await addShipment(t.vault, t.tenantId, "b2b2b2b", "JNEBENTUK2")
    const history = [mockScan("JNE", "ON DELIVERY", "15-11-2026 10:15")]
    const put = (status: string) => mockOrders.set("JNEBENTUK2", { cnote_no: "JNEBENTUK2", ORDER_ID: "ORD-b2b2b2b", status, history })
    put("ON DELIVERY")
    await t.vault.pollStatus(t.tenantId)
    put("UNDELIVERED")
    await t.vault.pollStatus(t.tenantId)
    await t.vault.pollStatus(t.tenantId)
    expect((await shipment(t.vault, "b2b2b2b")).status).toBe("undelivery_hold")
    expect((await eventsOf(t.vault, "b2b2b2b")).map((e) => e.raw_category)).toEqual(["ON DELIVERY", "UNDELIVERED"])

    await addShipment(t.vault, t.tenantId, "b3b3b3b", "JTBENTUK3")
    mockOrders.set("JTBENTUK3", { cnote_no: "JTBENTUK3", ORDER_ID: "ORD-b3b3b3b", status: "SHIPMENT RETURN", history: [mockScan("JT", "RTS", "15-11-2026 10:15"), mockScan("JT", "DELIVERED", "16-11-2026 10:15")] })
    await t.vault.pollStatus(t.tenantId)
    expect((await shipment(t.vault, "b3b3b3b")).status).toBe("rts_in_transit")
  })

  it("iDexpress without codes and an order without history: status from the order, never dated in the future", async () => {
    const t = await seedConnected("bentukide")
    await addShipment(t.vault, t.tenantId, "b4b4b4b", "IDEBENTUK4")
    await addShipment(t.vault, t.tenantId, "b5b5b5b", "IDEBENTUK5")
    const now = Date.now()
    mockOrders.set("IDEBENTUK4", { cnote_no: "IDEBENTUK4", ORDER_ID: "ORD-b4b4b4b", status: "DELIVERED", history: [mockScan("iDexpress", "PICKED UP", "15-11-2026 09:00"), mockScan("iDexpress", "DELIVERED", "16-11-2026 09:00")] })
    // WIB clock text with a `Z`: five hours ahead when read as UTC, two hours ago in fact.
    mockOrders.set("IDEBENTUK5", { cnote_no: "IDEBENTUK5", ORDER_ID: "ORD-b5b5b5b", status: "ON DELIVERY", lastStatusChange: new Date(now + 5 * 3600_000).toISOString(), history: [] })
    await t.vault.pollStatus(t.tenantId, now)
    await t.vault.pollStatus(t.tenantId, now)
    expect((await shipment(t.vault, "b4b4b4b")).status).toBe("delivered")
    expect((await eventsOf(t.vault, "b4b4b4b")).map((e) => [e.raw_category, e.status_text])).toEqual([[null, "Paket: PICKED UP"], ["DELIVERED", "Paket: DELIVERED"]])
    const s = await shipment(t.vault, "b5b5b5b")
    expect(s.status).toBe("in_transit")
    expect(s.last_provider_event_at).toBe(Math.floor((now - 2 * 3600_000) / 60_000) * 60_000)
    expect(await eventsOf(t.vault, "b5b5b5b")).toHaveLength(1)
  })

  it("Cek Resi shows the courier's sentence; courier staff, phones and the receiver's name are never stored or returned", async () => {
    const t = await seedConnected("bentukcek")
    await addShipment(t.vault, t.tenantId, "b6b6b6b", "JNEBENTUK6")
    mockOrders.set("JNEBENTUK6", {
      cnote_no: "JNEBENTUK6",
      ORDER_ID: "ORD-b6b6b6b",
      status: "DELIVERED",
      history: [
        { date: "15-11-2026 09:00", code: "U05", desc: "Kurir 081200001111 menuju alamat", name: "STAFRAHASIA", phone: "081200002222", driverName: "STAFRAHASIA", counter_name: "STAFRAHASIA", note: "STAFRAHASIA", photo1: "https://foto.test/x.jpg" },
        { date: "15-11-2026 10:00", code: "D02", desc: "DELIVERED TO [NAMAPENERIMA | 15-11-2026 10:00 | BANDUNG ]" },
        { date: "15-11-2026 10:01", code: "X1", desc: "Paket telah diterima oleh [NAMAPENERIMA]" },
        { date: "15-11-2026 10:02", code: "X2", desc: "Dibawa STAFRAHASIA ke gudang", driverName: "STAFRAHASIA" },
      ],
    })
    const body = await (await appGet("/track?q=JNEBENTUK6", t.cookie)).text()
    const item = (JSON.parse(body) as { data: { items: Array<{ status: string; history: unknown }> } }).data.items[0]!
    expect(item.status).toBe("delivered")
    expect(item.history).toEqual([
      { date: "15-11-2026 09:00", status: "Kurir 08xx-xxxx-1111 menuju alamat", category: "U05" },
      { date: "15-11-2026 10:00", status: "DELIVERED TO [PENERIMA | 15-11-2026 10:00 | BANDUNG ]", category: "D02" },
      { date: "15-11-2026 10:01", status: "Paket telah diterima oleh penerima", category: "X1" },
      { date: "15-11-2026 10:02", status: "Dibawa (nama disamarkan) ke gudang", category: "DELIVERED" },
    ])
    for (const text of [body, JSON.stringify(await eventsOf(t.vault, "b6b6b6b"))]) expect(text).not.toMatch(/STAFRAHASIA|NAMAPENERIMA|0812000|foto\.test/)
  })

  it("a change from before the webhook started delivering is recorded without marking the webhook paused", async () => {
    const t = await seedConnected("bentukhook")
    const { url } = await configureWebhook(t.cookie)
    await deliver(url, { cnote_no: "OTHER", status_category: "ON DELIVERY" })
    await addShipment(t.vault, t.tenantId, "b7b7b7b", "JNEBENTUK7")
    mockOrders.set("JNEBENTUK7", { cnote_no: "JNEBENTUK7", ORDER_ID: "ORD-b7b7b7b", status: "DELIVERED", history: [mockScan("JNE", "DELIVERED", "01-11-2026 09:00")] })
    await t.vault.pollStatus(t.tenantId)
    expect((await shipment(t.vault, "b7b7b7b")).status).toBe("delivered")
    expect(await webhookState(t.cookie)).toBe("active")
  })
})

describe("what the poll may correct (DEC-261)", () => {
  /** A gerai whose webhook has been delivering since before the scans of these tests. */
  const active = async (slug: string) => {
    const t = await seedConnected(slug)
    const { url } = await configureWebhook(t.cookie)
    await deliver(url, { cnote_no: "OTHER", status_category: "ON DELIVERY" })
    await deliveringSince(t.vault, "2026-10-20T00:00:00Z")
    return t
  }
  const at = (hm: string) => Date.parse(`2026-11-15T${hm}:00+07:00`)
  /** Webhooks in the order they arrived; the last one `minutesAgo`. */
  const sent = (vault: ReturnType<typeof vaultFor>, slug: string, hooks: ReadonlyArray<readonly [string, string]>, minutesAgo = 60) =>
    runInDurableObject(vault, async (_i: GeraiVaultDO, st) => {
      const { recordProviderObservation } = await import("../../src/do/gerai-vault/status")
      const { mapMengantarCategory } = await import("@gx/domain/status")
      st.storage.transactionSync(() => {
        for (const [category, hm] of hooks) recordProviderObservation(st.storage.sql, { slug, eventKey: `${slug}-${category}-${hm}`, source: "webhook", rawCategory: category, mapped: mapMengantarCategory(category), eventAt: at(hm), eventAtText: null }, Date.now() - minutesAgo * 60_000)
      })
    })
  const order = (slug: string, courier: string, status: string, scans: ReadonlyArray<readonly [string, string]>) =>
    mockOrders.set(`AWB-${slug}`, { cnote_no: `AWB-${slug}`, ORDER_ID: `ORD-${slug}`, status, history: scans.map(([category, hm]) => mockScan(courier, category, `15-11-2026 ${hm}`)) })
  const sync = async (cookie: string, slug: string) => ((await (await appPost(`/shipments/${slug}/sync`, cookie, {})).json()) as { data: { synced: boolean; changed: boolean; status: string; eventsAdded: number } }).data

  it("a hub scan never pauses the webhook, which need not send one; a status that was missed does, also behind a hub scan", async () => {
    const t = await active("hubpoll")
    await addShipment(t.vault, t.tenantId, "h1h1h1h", "AWB-h1h1h1h")
    order("h1h1h1h", "JT", "IN WAREHOUSE", [["PENDING PICKUP", "08:00"], ["OUTGOING", "12:00"], ["IN WAREHOUSE", "14:00"]])
    await t.vault.pollStatus(t.tenantId)
    expect(await shipment(t.vault, "h1h1h1h")).toMatchObject({ status: "in_transit", last_provider_event_at: at("14:00") })
    expect(await webhookState(t.cookie)).toBe("active")
    // The pickup scan is listed later under its own time: the INV reads the same, but the webhook did not bring it.
    order("h1h1h1h", "JT", "IN WAREHOUSE", [["PENDING PICKUP", "08:00"], ["PICKED UP", "10:00"], ["OUTGOING", "12:00"], ["IN WAREHOUSE", "14:00"]])
    await t.vault.pollStatus(t.tenantId)
    expect(await shipment(t.vault, "h1h1h1h")).toMatchObject({ status: "in_transit", last_provider_rank: 30, last_provider_event_at: at("10:00") })
    expect(await webhookState(t.cookie)).toBe("paused")
    // The order names a status that none of its scans carries: kept too, although the INV already reads the same.
    await addShipment(t.vault, t.tenantId, "h2h2h2h", "AWB-h2h2h2h")
    order("h2h2h2h", "JT", "ON DELIVERY", [["OUTGOING", "12:00"]])
    await t.vault.pollStatus(t.tenantId)
    expect(await shipment(t.vault, "h2h2h2h")).toMatchObject({ status: "in_transit", last_provider_rank: 30 })
    expect((await eventsOf(t.vault, "h2h2h2h")).map((e) => e.raw_category).sort()).toEqual(["ON DELIVERY", "OUTGOING"])
  })

  it("a webhook sent long after its scan hid a newer status: Sinkronkan Status shows that one again, once, and keeps the history as it came", async () => {
    const t = await active("telat")
    for (const [slug, hooks, before, status, scans, after] of [
      // ON DELIVERY of 09.00 was sent again at 15.00.
      ["t1t1t1t", [["UNDELIVERED", "14:00"], ["ON DELIVERY", "15:00"]], "in_transit", "UNDELIVERED", [["ON DELIVERY", "09:00"], ["UNDELIVERED", "13:50"]], "undelivery_hold"],
      // UNDELIVERED of 09.00 came late and the webhook of the return never.
      ["t2t2t2t", [["UNDELIVERED", "15:00"]], "undelivery_hold", "RTS", [["UNDELIVERED", "09:00"], ["RTS", "13:50"]], "rts_in_transit"],
    ] as const) {
      await addShipment(t.vault, t.tenantId, slug, `AWB-${slug}`)
      await sent(t.vault, slug, hooks)
      expect((await shipment(t.vault, slug)).status).toBe(before)
      order(slug, "JT", status, scans)
      expect(await sync(t.cookie, slug)).toMatchObject({ synced: true, changed: true, status: after, eventsAdded: 2 })
      expect(await shipment(t.vault, slug)).toMatchObject({ status: after, provider_status: after, last_provider_event_at: at("13:50") })
      const history = await eventsOf(t.vault, slug)
      expect(history).toHaveLength(hooks.length + scans.length)
      expect(await sync(t.cookie, slug)).toMatchObject({ changed: false, status: after, eventsAdded: 0 })
      expect(await eventsOf(t.vault, slug)).toEqual(history)
      // What comes next counts from there.
      await sent(t.vault, slug, [["ON DELIVERY", "16:00"]])
      expect((await shipment(t.vault, slug)).status).toBe("in_transit")
    }
    expect(await webhookState(t.cookie)).toBe("active")
  })

  it("a poll that runs behind a newer webhook, or cannot prove that it was late, changes nothing", async () => {
    const t = await active("tertinggal")
    for (const [slug, minutesAgo, courier, scans] of [
      // It came in five minutes ago, so Mengantar's own list may not have it yet.
      ["v1v1v1v", 5, "JT", [["ON DELIVERY", "09:00"], ["UNDELIVERED", "13:50"]]],
      // The list has it, as the newest scan.
      ["v2v2v2v", 60, "JT", [["ON DELIVERY", "09:00"], ["UNDELIVERED", "13:50"], ["ON DELIVERY", "14:55"]]],
      // JNE lists its own codes, which say nothing about the category of that webhook.
      ["v3v3v3v", 60, "JNE", [["ON DELIVERY", "09:00"], ["UNDELIVERED", "13:50"]]],
    ] as const) {
      await addShipment(t.vault, t.tenantId, slug, `AWB-${slug}`)
      await sent(t.vault, slug, [["UNDELIVERED", "14:00"], ["ON DELIVERY", "15:00"]], minutesAgo)
      order(slug, courier, "UNDELIVERED", scans)
      expect([slug, (await sync(t.cookie, slug)).changed]).toEqual([slug, false])
      expect(await shipment(t.vault, slug)).toMatchObject({ status: "in_transit", last_provider_event_at: at("15:00") })
    }
    // A final status is never taken back this way.
    await addShipment(t.vault, t.tenantId, "v4v4v4v", "AWB-v4v4v4v")
    await sent(t.vault, "v4v4v4v", [["DELIVERED", "15:00"]])
    order("v4v4v4v", "JT", "RTS", [["DELIVERED", "09:00"], ["RTS", "13:50"]])
    expect(await sync(t.cookie, "v4v4v4v")).toMatchObject({ changed: false, status: "delivered" })
  })
})

describe("settings access", () => {
  it("cashiers cannot read the webhook settings; secrets are validated in Indonesian", async () => {
    const c = await seedConnected("kasir", { role: "cashier" })
    expect((await appGet("/settings/mengantar", c.cookie)).status).toBe(403)
    const o = await seedConnected("validasi")
    const bad = (await (await appPost("/settings/mengantar/webhook-secret", o.cookie, { secret: "ab cd" })).json()) as { error: { code: string; message: string } }
    expect(bad.error.code).toBe("INVALID_SECRET")
    const body = JSON.stringify(await (await appGet("/settings/mengantar", o.cookie)).json())
    expect(body).not.toContain("KEY-validasi")
  })
})
