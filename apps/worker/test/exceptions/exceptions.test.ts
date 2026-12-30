// TASK-405 Kendala & Klaim (spec 04 §3): five buckets classify correctly; per-courier deadlines are frozen on the
// claim; expired windows refuse; lifecycle draft → submitted → approved → paid (also via a `typeRefund` sync);
// conflicts take an owner note; Kasir cannot record outcomes.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { resolvePreset } from "@gx/domain/period"
import { mapMengantarCategory } from "@gx/domain/status"
import { counterHome } from "../../src/analytics/queries"
import { mockCreated, mockFaults, mockInvoices, mockSeedTicket, mockSeller, mockTickets, resetMock } from "../../src/mengantar/mock"
import { flagStuck, recordCustody, recordProviderObservation } from "../../src/do/gerai-vault/status"
import { LAST_MOVED_SQL } from "../../src/do/gerai-vault/exceptions"
import { appUser } from "../onboarding/helpers"
import { addCashier, addInv, bell, claimOf, MSG, rewind, tiketGerai } from "../tickets/helpers"
import { appGet, configureWebhook, deliver } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Row = { slug: string; last_scan_at: number | null; handed_over_at: number | null; band: string | null; claim_kind: string | null; deadline_at: number | null; countdown: { label: string; expired: boolean } | null; claim: { id: string; status: string } | null; adjustment_idr: number | null }
type List = { counts: Record<string, number>; rows: Row[] }
const list = async (cookie: string, bucket: string) => ((await (await appGet(`/exceptions?bucket=${bucket}`, cookie)).json()) as { data: List }).data

async function issued(t: Awaited<ReturnType<typeof checkoutGerai>>) {
  const s = await readyInv(t)
  await post(`/shipments/${s}/payment`, t.cookie, { method: "qris" }, `ex-${s}`)
  const awb = ((await (await post(`/shipments/${s}/dispatch`, t.cookie, {})).json()) as { data: { awb: string } }).data.awb
  return { slug: s, awb }
}
const observe = (t: Awaited<ReturnType<typeof checkoutGerai>>, slug: string, mapped: "in_transit" | "undelivery_hold" | "lost" | "delivered" | "rts_in_transit", at: number) =>
  runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `${mapped}-${slug}-${at}`, source: "poll", rawCategory: mapped.toUpperCase(), mapped, eventAt: at, eventAtText: null }, Date.now()))

describe("Kendala & Klaim", () => {
  it("classifies: stuck bands, failed delivery, weight adjustment, claimable (lost), conflict", async () => {
    const t = await checkoutGerai("kendalasatu")
    const now = Date.now()
    const stuck = await issued(t)
    // Last scan six days ago (an older observation never overrides a newer key, so set the projection directly).
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE shipments SET status = 'in_transit', provider_status = 'in_transit', last_provider_event_at = ? WHERE slug = ?", now - 6 * 86_400_000, stuck.slug))
    const failed = await issued(t)
    await observe(t, failed.slug, "undelivery_hold", now + 60_000)
    const lost = await issued(t)
    await observe(t, lost.slug, "lost", now + 60_000)
    const adj = await issued(t)
    mockInvoices.push({ _id: "adj1", type: "typePayment", status: "statusCleared", amount: -3_000, balanceAmount: 1, createdAt: new Date().toISOString(), description: "Biaya penyesuaian berat", cnote_no: adj.awb })
    await t.vault.financeSync(t.tenantId, "cron")
    const counts = (await list(t.cookie, "tidak_bergerak")).counts
    expect(counts).toEqual({ tidak_bergerak: 1, gagal_antar: 1, selisih_berat: 1, bisa_klaim: 1, bertentangan: 0, perlu_tindakan: 0 })
    expect((await list(t.cookie, "tidak_bergerak")).rows[0]).toMatchObject({ slug: stuck.slug, band: "5-14h" })
    expect((await list(t.cookie, "gagal_antar")).rows.map((r) => r.slug)).toEqual([failed.slug])
    expect((await list(t.cookie, "selisih_berat")).rows[0]).toMatchObject({ slug: adj.slug, adjustment_idr: 3_000, actual_weight_gram: 1_000, billable_weight_gram: 1_000 })
    const claimable = (await list(t.cookie, "bisa_klaim")).rows[0]!
    // J&T lost: 3×24 h from the lost status.
    expect(claimable).toMatchObject({ slug: lost.slug, claim_kind: "hilang", countdown: { label: "sisa 3 hari", expired: false } })
    expect(claimable.deadline_at! - (now + 60_000)).toBeLessThanOrEqual(72 * 3600_000)
  })

  it("a scan that changes no status is a scan: the parcel is not stuck; a loss report or a booking event is none", async () => {
    const t = await checkoutGerai("kendalapindai")
    const H = 3600_000
    const now = Date.now()
    const x = await issued(t)
    const sql = <R>(fn: (s: SqlStorage) => R) => runInDurableObject(t.vault, (_i, st) => fn(st.storage.sql))
    const scan = (category: string, at: number, mapped: "in_transit" | "ready_for_pickup" | null = null) => sql((s) => void recordProviderObservation(s, { slug: x.slug, eventKey: `${category}-${at}`, source: "poll", rawCategory: category, mapped, eventAt: at, eventAtText: null }, now))
    const stuck = async () => {
      const l = await list(t.cookie, "tidak_bergerak")
      const macet = ((await (await appGet("/shipments?macet=2", t.cookie)).json()) as { data: { items: unknown[] } }).data.items.length
      return [l.counts.tidak_bergerak, macet, l.rows[0]?.last_scan_at ?? null]
    }
    await sql((s) => void s.exec("UPDATE shipments SET last_provider_event_at = ? WHERE slug = ?", now - 80 * H, x.slug))
    await scan("PICKED UP", now - 72 * H, "in_transit")
    const picked = Math.floor((now - 72 * H) / 60_000) * 60_000
    // The event keeps its own milliseconds, the projection its minute: both are the same scan.
    expect(await stuck()).toEqual([1, 1, now - 72 * H])
    await sql((s) => expect(flagStuck(s, now)).toBe(1))
    await scan("PARCEL LOST", now - 2 * H)
    await scan("PENDING PICKUP", now - 2 * H, "ready_for_pickup")
    await scan("PICKUP_FAILED_API", now - 2 * H)
    expect((await stuck()).slice(0, 2)).toEqual([1, 1])
    for (const code of ["OUTGOING", "D02"]) {
      await sql((s) => void s.exec("DELETE FROM shipment_events WHERE slug = ? AND raw_category IN ('OUTGOING','PARCEL LOST')", x.slug))
      await scan(code, now - H)
      expect(await stuck(), code).toEqual([0, 0, null])
    }
    // The flag went by the same rule, and the ordering key did not move.
    expect(await sql((s) => s.exec("SELECT stuck_attention_at AS f, last_provider_event_at AS e, status FROM shipments WHERE slug = ?", x.slug).one())).toEqual({ f: null, e: picked, status: "in_transit" })
    await sql((s) => expect(flagStuck(s, now)).toBe(0))
  })

  it("a parcel handed over long after its resi stands still from the handover; its booking is no courier scan, nor is a loss report", async () => {
    const t = await checkoutGerai("kendalaserah")
    const H = 3600_000
    const now = Date.now()
    const x = await issued(t)
    const at = (handover: number) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET status = 'handed_to_courier', custody_stage = 'handed_to_courier', last_provider_event_at = ?, custody_at = ? WHERE slug = ?", now - 65 * H, handover, x.slug))
    await at(now)
    expect((await list(t.cookie, "tidak_bergerak")).counts.tidak_bergerak).toBe(0)
    await at(now - 49 * H)
    expect((await list(t.cookie, "tidak_bergerak")).rows).toMatchObject([{ slug: x.slug, handed_over_at: now - 49 * H, last_scan_at: null, band: "48j-4h" }])
    await observe(t, x.slug, "in_transit", now - 40 * H)
    await observe(t, x.slug, "lost", now - 2 * H)
    expect((await list(t.cookie, "bisa_klaim")).rows).toMatchObject([{ slug: x.slug, status: "lost", last_scan_at: now - 40 * H }])
  })

  it("the stuck mark goes by the rule that sets it: a late scan that is itself over 48 hours old leaves it, mapped or not", async () => {
    const t = await checkoutGerai("kendalatanda")
    const H = 3600_000
    const now = Date.now()
    for (const [arrives, marked] of [
      [[["ON DELIVERY", 60]], true],
      [[["OUTGOING", 60]], true],
      [[["ON DELIVERY", 60], ["ON DELIVERY", 1]], false],
      [[["UNDELIVERED", 60]], false],
    ] as const) {
      const x = await issued(t)
      const mark = await runInDurableObject(t.vault, (_i, st) => {
        const sql = st.storage.sql
        const scan = (category: string, ago: number) => void recordProviderObservation(sql, { slug: x.slug, eventKey: `${x.slug}-${category}-${ago}`, source: "poll", rawCategory: category, mapped: mapMengantarCategory(category), eventAt: now - ago * H, eventAtText: null }, now)
        scan("PICKED UP", 72)
        flagStuck(sql, now)
        for (const [category, ago] of arrives) scan(category, ago)
        return sql.exec<{ v: number | null }>("SELECT stuck_attention_at AS v FROM shipments WHERE slug = ?", x.slug).one().v
      })
      expect([arrives, mark]).toEqual([arrives, marked ? now : null])
    }
  })

  it("history shows a step once when the webhook and the poll both report it; a different category stays", async () => {
    const t = await checkoutGerai("kendalariwayat")
    const x = await issued(t)
    const now = Date.now()
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("DELETE FROM shipment_events WHERE slug = ?", x.slug)
      for (const [source, category, ago] of [["poll", "PICKED UP", 60], ["webhook", "PICKED UP", 58], ["webhook", "ON DELIVERY", 30], ["webhook", "UNDELIVERED", 10], ["poll", "UNDELIVERED", 200]] as const)
        recordProviderObservation(st.storage.sql, { slug: x.slug, eventKey: `${source}-${category}`, source, rawCategory: category, mapped: mapMengantarCategory(category), eventAt: now - ago * 60_000, eventAtText: null }, now)
    })
    const events = ((await (await appGet(`/shipments/${x.slug}`, t.cookie)).json()) as { data: { events: Array<{ source: string; raw_category: string }> } }).data.events
    expect(events.map((e) => `${e.source} ${e.raw_category}`)).toEqual(["webhook UNDELIVERED", "webhook ON DELIVERY", "poll PICKED UP", "poll UNDELIVERED"])
    expect(await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipment_events WHERE slug = ?", x.slug).one().n)).toBe(5)
  })

  it("an unpaid INV the courier cancelled takes no counter payment and is owed nowhere, also while it waits for balance or a result; back in draft it does", async () => {
    const t = await checkoutGerai("kendalabatalbayar")
    const sql = <R>(fn: (s: SqlStorage) => R) => runInDurableObject(t.vault, (_i, st) => fn(st.storage.sql))
    const move = (slug: string, state: string) => sql((s) => void s.exec("UPDATE shipments SET dispatch_state = ?1, status = CASE ?1 WHEN 'issued' THEN status ELSE ?1 END WHERE slug = ?2", state, slug))
    const pay = async (slug: string) => {
      const r = await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `bayar-${slug}`)
      return [r.status, ((await r.json()) as { error?: { code: string } }).error?.code]
    }
    const kasir = async () => (await sql((s) => counterHome(s, t.userId, resolvePreset("today", Date.now()), Date.now()))).today
    /** Kiriman (the tab, its count on another tab), Beranda (the list to do, the figure) and the Kasir's own home. */
    const owed = async () => {
      const tab = ((await (await appGet("/shipments?tab=belum-dibayar", t.cookie)).json()) as { data: { items: unknown[] } }).data.items.length
      const all = ((await (await appGet("/shipments", t.cookie)).json()) as { data: { counts: Record<string, number> } }).data.counts["belum-dibayar"]
      const { kpi, actions } = ((await (await appGet("/dashboard", t.cookie)).json()) as { data: { data: { kpi: { unpaidCount: number }; actions: { unpaid: number } } } }).data.data
      return [tab, all, actions.unpaid, kpi.unpaidCount, (await kasir()).unpaid]
    }
    let last = ""
    for (const state of ["issued", "provider_unpaid_hold", "reconciliation_needed"]) {
      const slug = (last = await readyInv(t))
      await post(`/shipments/${slug}/dispatch`, t.cookie, {})
      await move(slug, state)
      // While the result is unknown nothing is owed yet (spec 09 §5.3).
      const unknown = state === "reconciliation_needed"
      expect(await owed(), state).toEqual(unknown ? [0, 0, 0, 0, 0] : [1, 1, 1, 1, 1])
      await sql((s) => void recordProviderObservation(s, { slug, eventKey: `batal-${slug}`, source: "webhook", rawCategory: "CANCELED", mapped: "cancelled", eventAt: Date.now() + 60_000, eventAtText: null }, Date.now()))
      expect(await pay(slug), state).toEqual([409, unknown ? "DISPATCH_UNRESOLVED" : "COURIER_CANCELLED"])
      expect(await owed(), state).toEqual([0, 0, 0, 0, 0])
    }
    // Still parcels of today; the one without a result was never issued.
    expect(await kasir()).toEqual({ shipments: 2, unpaid: 0 })
    // The list marks all three, so no row offers a payment.
    const marks = ((await (await appGet("/shipments", t.cookie)).json()) as { data: { items: Array<{ courier_refused: number }> } }).data.items.map((r) => r.courier_refused)
    expect(marks).toEqual([1, 1, 1])
    // Not found at Mengantar on the read-back: a draft again, still with the old order's status.
    await move(last, "draft")
    expect(await pay(last)).toEqual([200, undefined])
  })

  it("a booking the courier files as `ON PROCESS` is no scan, neither while it waits nor once the parcel is lost", async () => {
    const t = await checkoutGerai("kendalabooking")
    const now = Date.now()
    const x = await issued(t)
    const lastScan = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ t: number | null }>(`SELECT ${LAST_MOVED_SQL} AS t FROM shipments s WHERE s.slug = ?`, x.slug).one().t)
    await runInDurableObject(t.vault, (_i, st) => void recordProviderObservation(st.storage.sql, { slug: x.slug, eventKey: "booking", source: "poll", rawCategory: "ON PROCESS", mapped: null, eventAt: now - 90 * 3600_000, eventAtText: null }, now))
    expect(await lastScan()).toBeNull()
    await runInDurableObject(t.vault, (_i, st) => void recordProviderObservation(st.storage.sql, { slug: x.slug, eventKey: "lost", source: "poll", rawCategory: "LOST", mapped: "lost", eventAt: now - 3600_000, eventAtText: null }, now))
    expect(await lastScan()).toBeNull()
  })

  it("weight appeal: counts from the order month (not the later resi) or the final status, only in `Selisih Berat`; Kasir gets no amount", async () => {
    const t = await checkoutGerai("kendalabanding")
    const at = (s: string) => Date.parse(`${s}+07:00`)
    const adjusted = async (courier: string) => {
      const x = await issued(t)
      await runInDurableObject(t.vault, (_i, st) => {
        const sql = st.storage.sql
        // The order was created in the last minute of August WIB, held for balance, and got its resi in September.
        sql.exec("UPDATE dispatch_journal SET created_at = ? WHERE slug = ? AND op = 'create_order'", at("2026-08-31T23:59:00"), x.slug)
        sql.exec("UPDATE shipments SET courier_code = ?, issued_at = ? WHERE slug = ?", courier, at("2026-09-01T00:05:00"), x.slug)
      })
      mockInvoices.push({ _id: `adj-${x.slug}`, type: "typePayment", status: "statusCleared", amount: -3_000, balanceAmount: 1, createdAt: new Date().toISOString(), description: "Biaya penyesuaian berat", cnote_no: x.awb })
      return x.slug
    }
    const jne = await adjusted("JNE")
    const lion = await adjusted("lion")
    const rts = await adjusted("iDexpress")
    const waiting = await adjusted("spx")
    const silent = await adjusted("anteraja")
    const undone = await adjusted("lion")
    const parked = await adjusted("lion")
    await observe(t, lion, "delivered", at("2026-10-01T00:00:00"))
    await observe(t, rts, "rts_in_transit", at("2026-09-20T10:00:00"))
    // A `DELIVERED` the courier took back starts no deadline; the later, real one does.
    for (const slug of [undone, parked]) {
      await observe(t, slug, "delivered", at("2026-09-20T10:00:00"))
      await observe(t, slug, "undelivery_hold", at("2026-09-21T10:00:00"))
    }
    await observe(t, undone, "delivered", at("2026-10-02T10:00:00"))
    await t.vault.financeSync(t.tenantId, "cron")
    const appeals = async (cookie: string, bucket = "selisih_berat") => Object.fromEntries(((await list(cookie, bucket)).rows as Array<Row & { weight_appeal: unknown }>).map((r) => [r.slug, r.weight_appeal]))
    const got = await appeals(t.cookie)
    expect(got[jne]).toMatchObject({ state: "dated", deadline: "2026-09-10" })
    expect(got[lion]).toMatchObject({ state: "dated", deadline: "2026-11-05" })
    expect(got[undone]).toMatchObject({ state: "dated", deadline: "2026-11-05" })
    expect(got[parked]).toMatchObject({ state: "waiting" })
    // Still on its way back is not `dikembalikan ke pengirim`.
    expect(got[rts]).toMatchObject({ state: "waiting" })
    expect(got[waiting]).toMatchObject({ state: "waiting", from: "paket berstatus terkirim" })
    expect(got[silent]).toEqual({ state: "unknown" })
    expect(Object.values(await appeals(t.cookie, "tidak_bergerak")).every((x) => x === null)).toBe(true)

    const k = await appUser("kasir.banding@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const raw = await (await appGet("/exceptions?bucket=selisih_berat", k.cookie)).text()
    expect(raw).toContain('"deadline":"2026-09-10"')
    expect(raw).not.toContain("adjustment_idr")
  })

  it("claim lifecycle with a frozen deadline; Kasir may submit but not record outcomes; refund sync marks paid", async () => {
    const t = await checkoutGerai("kendalaklaim")
    const lost = await issued(t)
    await observe(t, lost.slug, "lost", Date.now())
    expect(((await (await post(`/shipments/${lost.slug}/claim`, t.cookie, { kind: "x" })).json()) as { error: { code: string } }).error.code).toBe("INVALID_KIND")
    const c = ((await (await post(`/shipments/${lost.slug}/claim`, t.cookie, { kind: "hilang", note: "Status hilang di J&T" })).json()) as { data: { id: string; deadline_at: number } }).data
    expect(c.deadline_at).toBeGreaterThan(Date.now())
    const again = ((await (await post(`/shipments/${lost.slug}/claim`, t.cookie, { kind: "hilang" })).json()) as { data: { id: string } }).data
    expect(again.id).toBe(c.id)
    const k = await appUser("kasir.klaim@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect((await post(`/claims/${c.id}/status`, k.cookie, { status: "submitted" })).status).toBe(200)
    expect(((await (await post(`/claims/${c.id}/status`, k.cookie, { status: "approved" })).json()) as { error: { code: string } }).error.code).toBe("OWNER_ONLY")
    expect((await post(`/claims/${c.id}/status`, t.cookie, { status: "paid" })).status).toBe(409)
    expect((await post(`/claims/${c.id}/status`, t.cookie, { status: "approved" })).status).toBe(200)
    const packet = ((await (await appGet(`/claims/${c.id}/packet`, t.cookie)).json()) as { data: { awb_number: string; kind: string; evidence: string[] } }).data
    expect(packet).toMatchObject({ awb_number: lost.awb, kind: "hilang", evidence: [] })
    mockInvoices.push({ _id: "ref1", type: "typeRefund", status: "statusCleared", amount: 50_000, balanceAmount: 50_000, createdAt: new Date().toISOString(), description: `Claim approved for damaged or lost order ${lost.awb}` })
    await t.vault.financeSync(t.tenantId, "manual")
    const st = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ status: string; paid_invoice_id: string }>("SELECT status, paid_invoice_id FROM shipment_claims WHERE id = ?", c.id).one())
    expect(st).toEqual({ status: "paid", paid_invoice_id: "ref1" })
  })

  it("expired window refuses a claim; drafts past their deadline expire in the sweep; conflict note is owner-only", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("kendalabatas")
    const lost = await issued(t)
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE shipments SET status = 'lost', provider_status = 'lost', last_provider_event_at = ? WHERE slug = ?", Date.now() - 4 * 86_400_000, lost.slug))
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("INSERT INTO shipment_events (event_key, slug, source, raw_category, mapped_status, event_at, recorded_at) VALUES (?, ?, 'poll', 'LOST', 'lost', ?, ?)", `old-lost-${lost.slug}`, lost.slug, Date.now() - 4 * 86_400_000, Date.now()))
    expect(((await (await post(`/shipments/${lost.slug}/claim`, t.cookie, { kind: "hilang" })).json()) as { error: { code: string } }).error.code).toBe("CLAIM_EXPIRED")
    const late = await issued(t)
    await observe(t, late.slug, "lost", Date.now())
    const c = ((await (await post(`/shipments/${late.slug}/claim`, t.cookie, { kind: "hilang" })).json()) as { data: { id: string } }).data
    // The deadline is worked out again from the courier events, so the window is closed by moving the report back.
    await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("UPDATE shipment_events SET event_at = ? WHERE slug = ? AND mapped_status = 'lost'", Date.now() - 4 * 86_400_000, late.slug))
    await t.vault.pollStatus(t.tenantId, Date.now())
    const st = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ status: string }>("SELECT status FROM shipment_claims WHERE id = ?", c.id).one().status)
    expect(st).toBe("expired")
    // Conflict: handback recorded, then provider says delivered.
    const x = await issued(t)
    await observe(t, x.slug, "rts_in_transit", Date.now() + 60_000)
    await post("/returns/intake", t.cookie, { code: x.awb, condition: "baik" })
    await observe(t, x.slug, "delivered", Date.now() + 120_000)
    expect((await list(t.cookie, "bertentangan")).rows).toMatchObject([{ slug: x.slug, status: "rts_at_gerai", provider_status: "delivered" }])
    expect((await post(`/shipments/${x.slug}/conflict-note`, t.cookie, { note: "ok" })).status).toBe(422)
    expect((await post(`/shipments/${x.slug}/conflict-note`, t.cookie, { note: "Kurir J&T konfirmasi paket ada di gerai", resolve: true })).status).toBe(200)
    expect((await list(t.cookie, "bertentangan")).counts.bertentangan).toBe(0)
    // The same status again stays resolved; a different contradicting status opens it again, the note kept.
    await observe(t, x.slug, "delivered", Date.now() + 180_000)
    expect((await list(t.cookie, "bertentangan")).counts.bertentangan).toBe(0)
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE shipments SET provider_status = 'lost', last_provider_rank = 91 WHERE slug = ?", x.slug))
    await observe(t, x.slug, "delivered", Date.now() + 240_000)
    const reopened = (await list(t.cookie, "bertentangan")).rows as Array<{ slug: string; conflict_note?: string | null }>
    expect(reopened).toMatchObject([{ slug: x.slug, conflict_note: "Kurir J&T konfirmasi paket ada di gerai" }])
  })

  it("the Kendala tab badge equals what the buckets show (a failed issue appears under Perlu Tindakan)", async () => {
    const t = await checkoutGerai("kendalabadge")
    const slug = await readyInv(t)
    mockFaults.order = "validation_error"
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const list = (await (await appGet("/shipments?tab=kendala", t.cookie)).json()) as { data: { counts: Record<string, number> } }
    const ex = (await (await appGet("/exceptions?bucket=perlu_tindakan", t.cookie)).json()) as { data: { counts: Record<string, number>; rows: Array<{ slug: string }> } }
    expect(ex.data.rows.map((r) => r.slug)).toEqual([slug])
    const sum = Object.values(ex.data.counts).reduce((a, b) => a + b, 0)
    expect(list.data.counts.kendala).toBe(sum)
  })

  it("a refused or uncertain INV in Perlu Tindakan has no scan to show, so its row carries the dispatch state, for the Kasir too", async () => {
    const t = await checkoutGerai("kendalakeadaan")
    const slug = await readyInv(t)
    mockFaults.order = "validation_error"
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const kasir = await addCashier({ ...t, key: "" }, "kasir.keadaan@contoh.test")
    for (const state of ["failed", "reconciliation_needed", "cancel_unknown"]) {
      if (state !== "failed") await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET dispatch_state = ? WHERE slug = ?", state, slug))
      for (const cookie of [t.cookie, kasir.cookie]) expect((await list(cookie, "perlu_tindakan")).rows, state).toMatchObject([{ slug, dispatch_state: state, needs: null, last_scan_at: null }])
    }
  })

  it("badge and bucket share the live 48 h stuck rule; claim evidence excludes logos; an idle draft claim expires by its own timer (Sol delta C-5)", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("kendalaidle")
    // Stuck 49 h but not yet swept (no stuck_attention_at): the bucket counts it — and so must the badge.
    const stuck = await issued(t)
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE shipments SET status = 'in_transit', provider_status = 'in_transit', last_provider_event_at = ?, stuck_attention_at = NULL WHERE slug = ?", Date.now() - 49 * 3600_000, stuck.slug))
    const badge = ((await (await appGet("/shipments?tab=kendala", t.cookie)).json()) as { data: { counts: Record<string, number> } }).data.counts.kendala
    const buckets = (await list(t.cookie, "tidak_bergerak")).counts
    expect(buckets.tidak_bergerak).toBe(1)
    expect(badge).toBe(Object.values(buckets).reduce((a, b) => a + b, 0))
    // Evidence: a logo upload is never attached to a claim packet.
    const logo = await runInDurableObject(t.vault, (_i, st) => {
      const id = crypto.randomUUID()
      st.storage.sql.exec("INSERT INTO media_objects (id, tenant_id, purpose, r2_key, content_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, 'logo', ?, 'image/png', 10, 'x', ?)", id, t.tenantId, `t/${t.tenantId}/logo/${id}`, Date.now())
      return id
    })
    const lost = await issued(t)
    await observe(t, lost.slug, "lost", Date.now())
    // Deliver the outbox row `observe` left behind. A row still due would arm the claim's alarm at "now"; it fires at
    // once and `getAlarm()` reads null while that handler runs (the CI flake of 2026-11-26 and 2026-12-10, TASK-767).
    // A flush already in flight returns its own promise, so flush until the outbox is empty.
    const pending = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM outbox").one().n)
    for (let i = 0; i < 5 && (await pending()) > 0; i++) await t.vault.flushOutbox()
    expect(await pending()).toBe(0)
    // An idle object: no other timer and no alarm before the claim is opened.
    await runInDurableObject(t.vault, async (_i, st) => {
      st.storage.sql.exec("DELETE FROM vault_timers")
      await st.storage.deleteAlarm()
    })
    const c = ((await (await post(`/shipments/${lost.slug}/claim`, t.cookie, { kind: "hilang", evidenceIds: [logo] })).json()) as { data: { id: string } }).data
    const ev = await runInDurableObject(t.vault, (_i, st) => JSON.parse(st.storage.sql.exec<{ e: string }>("SELECT evidence_json AS e FROM shipment_claims WHERE id = ?", c.id).one().e) as string[])
    expect(ev).toEqual([])
    // Creating the claim armed a real alarm at (or before) its deadline: an idle object wakes for it.
    const armed = await runInDurableObject(t.vault, (_i, st) => Promise.all([st.storage.getAlarm(), st.storage.sql.exec<{ d: number }>("SELECT due_at AS d FROM vault_timers WHERE name = 'claim_expiry'").one().d]))
    expect(armed[0]).not.toBeNull()
    expect(armed[0]!).toBeLessThanOrEqual(armed[1])
    // Idle gerai: no poll and no reads — the claim_expiry timer alone expires the draft at its deadline.
    // The refusal starts at midnight WIB after the deadline's day, so the last day itself expires nothing.
    const deadline = Date.now() + 1000
    const midnight = (Math.floor((deadline + 7 * 3600_000) / 86_400_000) + 1) * 86_400_000 - 7 * 3600_000
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE shipment_events SET event_at = ? WHERE slug = ? AND mapped_status = 'lost'", deadline - 72 * 3600_000, lost.slug)
      st.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'status_poll'")
      st.storage.sql.exec("UPDATE vault_timers SET due_at = ? WHERE name = 'claim_expiry'", deadline)
    })
    const claimStatus = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ s: string }>("SELECT status AS s FROM shipment_claims WHERE id = ?", c.id).one().s)
    await t.vault.runTimers(midnight - 1)
    expect(await claimStatus()).toBe("draft")
    await t.vault.runTimers(midnight)
    expect(await claimStatus()).toBe("expired")
    expect(await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM vault_timers WHERE name = 'claim_expiry'").one().n)).toBe(0)
  })
})

const iso = (ms: number) => new Date(ms).toISOString()
type Gerai = Awaited<ReturnType<typeof tiketGerai>>
type Full = Row & { claim: { id: string; status: string; ticketId: string | null } | null; tickets: Array<{ ticketId: string; type: string; status: string }>; courier_note: { text: string; at: number } | null }
const bucket = async (cookie: string, b: string) => (await list(cookie, b)) as unknown as { counts: Record<string, number>; rows: Full[] }
const lostInv = async (t: Gerai, slug: string, awb: string) => {
  await addInv(t, slug, awb)
  await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `lost-${slug}`, source: "poll", rawCategory: "LOST", mapped: "lost", eventAt: Date.now(), eventAtText: null }, Date.now()))
}
const draft = async (t: Gerai, slug: string) => {
  const r = await post(`/shipments/${slug}/claim`, t.cookie, { kind: "hilang" })
  expect(r.status).toBe(200)
  return ((await r.json()) as { data: { id: string } }).data.id
}
const claimMoves = (t: Gerai) =>
  runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ actor_type: string; metadata_json: string }>("SELECT actor_type, metadata_json FROM audit_logs WHERE action = 'claim.move' ORDER BY at, rowid").toArray().map((a) => ({ actor: a.actor_type, ...(JSON.parse(a.metadata_json) as { from?: string; to: string }) })))
const walk = async (t: Gerai) => {
  await rewind(t)
  await appGet("/tickets", t.cookie)
}
/** Puts a ticket into the mirror without the walk, so only the read under test can move the claim. */
const mirrorOnly = (t: Gerai, slug: string, claimResult: string) =>
  runInDurableObject(t.vault, (_i, st) => {
    st.storage.sql.exec("INSERT INTO mengantar_tickets (ticket_id, type, courier, tracking_id, shipment_slug, status, claim_result, created_at, updated_at, mirrored_at) VALUES (?, 'damaged', 'JT', ?, ?, 'Pending', ?, 1000, 2000, 2000) ON CONFLICT(ticket_id) DO UPDATE SET claim_result = excluded.claim_result", `TM-${slug}`, `X${slug}`, slug, claimResult)
  })

describe("a claim follows its Mengantar ticket (spec 04 §3.2)", () => {
  it("filing marks it submitted, the deadline then leaves it alone, and it cannot be moved by hand", async () => {
    const t = await tiketGerai("klaimajukan")
    await lostInv(t, "k7p2qxa", "JX0000001001")
    const id = await draft(t, "k7p2qxa")
    const made = await post("/tickets", t.cookie, { slug: "k7p2qxa", type: "damaged", packageReceived: "not_received", message: MSG })
    expect(made.status).toBe(200)
    const ticketId = ((await made.json()) as { data: { ticket: { ticketId: string } } }).data.ticket.ticketId
    expect(await claimOf(t, "k7p2qxa")).toMatchObject({ status: "submitted", submitted_at: Date.parse(mockTickets.get(ticketId)!.createdAt), decided_at: null })
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET deadline_at = ?", Date.now() - 1))
    await t.vault.pollStatus(t.tenantId, Date.now())
    const row = (await bucket(t.cookie, "bisa_klaim")).rows[0]!
    expect(row).toMatchObject({ slug: "k7p2qxa", claim: { id, status: "submitted", ticketId }, tickets: [{ ticketId, type: "damaged", status: "Open" }] })
    for (const status of ["approved", "rejected"]) {
      const r = await post(`/claims/${id}/status`, t.cookie, { status })
      expect(r.status).toBe(409)
      expect(((await r.json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: "CLAIM_FOLLOWS_TICKET", message: "Status klaim ini mengikuti tiket Mengantar." })
    }
    // One audited move by the system; a second pass over the same mirror writes nothing.
    await walk(t)
    expect(await claimMoves(t)).toEqual([expect.objectContaining({ actor: "system", from: "draft", to: "submitted" })])
  })

  it("an expired claim found by the walk is submitted again; a rejection, an appeal and an approval follow; the refund then pays it", async () => {
    const t = await tiketGerai("klaimbanding")
    await lostInv(t, "m3r8tzb", "JX0000001002")
    await draft(t, "m3r8tzb")
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET status = 'expired'"))
    const at = Date.now() - 3_600_000
    mockSeedTicket(t.key, { ticketId: "TC0000002", trackingId: "JX0000001002", type: "damaged", createdAt: iso(at), updatedAt: iso(at) })
    await appGet("/tickets", t.cookie)
    expect(await claimOf(t, "m3r8tzb")).toEqual({ status: "submitted", submitted_at: at, decided_at: null })
    Object.assign(mockTickets.get("TC0000002")!, { claimResult: "Disapproved", status: "Replied", lastReplyFrom: "MENGANTAR", updatedAt: iso(at + 1000) })
    await walk(t)
    expect(await claimOf(t, "m3r8tzb")).toEqual({ status: "rejected", submitted_at: at, decided_at: at + 1000 })
    expect((await bucket(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(0)
    // The reply itself is the appeal: no walk and no list read in between.
    expect((await post("/tickets/TC0000002/reply", t.cookie, { message: "Kami ajukan banding, foto terlampir." })).status).toBe(200)
    expect(await claimOf(t, "m3r8tzb")).toEqual({ status: "submitted", submitted_at: at, decided_at: null })
    expect((await bucket(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(1)
    Object.assign(mockTickets.get("TC0000002")!, { claimResult: "Approved", status: "Closed", isForceClosed: true, updatedAt: iso(Date.now() + 5) })
    await walk(t)
    expect((await claimOf(t, "m3r8tzb"))!.status).toBe("approved")
    mockInvoices.push({ _id: "refb", type: "typeRefund", status: "statusCleared", amount: 50_000, balanceAmount: 50_000, createdAt: iso(Date.now()), description: "Claim approved for damaged or lost order JX0000001002" })
    await t.vault.financeSync(t.tenantId, "manual")
    expect((await claimOf(t, "m3r8tzb"))!.status).toBe("paid")
    // Paid is final: the ticket never opens it again.
    await walk(t)
    expect((await claimOf(t, "m3r8tzb"))!.status).toBe("paid")
    expect((await claimMoves(t)).map((m) => m.to)).toEqual(["submitted", "rejected", "submitted", "approved"])
  })

  it("every reader follows the mirror first: opening a draft, the list, the expiry timer, the poll and the finance sync", async () => {
    const t = await tiketGerai("klaimbaca")
    await lostInv(t, "p9w4hkc", "JX0000001003")
    await mirrorOnly(t, "p9w4hkc", "Checking")
    await draft(t, "p9w4hkc") // the ticket is older than the draft
    expect(await claimOf(t, "p9w4hkc")).toMatchObject({ status: "submitted", submitted_at: 1000 })
    const back = () => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET status = 'draft', submitted_at = NULL, deadline_at = ?", Date.now() - 1))
    await back()
    await bucket(t.cookie, "bisa_klaim")
    expect((await claimOf(t, "p9w4hkc"))!.status).toBe("submitted")
    await back()
    await runInDurableObject(t.vault, async (inst, st) => {
      st.storage.sql.exec("INSERT INTO vault_timers (name, due_at) VALUES ('claim_expiry', 1) ON CONFLICT(name) DO UPDATE SET due_at = 1")
      expect(await inst.runTimers(Date.now())).toContain("claim_expiry")
    })
    expect((await claimOf(t, "p9w4hkc"))!.status).toBe("submitted")
    await back()
    await t.vault.pollStatus(t.tenantId, Date.now())
    expect((await claimOf(t, "p9w4hkc"))!.status).toBe("submitted")
    await back()
    mockInvoices.push({ _id: "refc", type: "typeRefund", status: "statusCleared", amount: 40_000, balanceAmount: 40_000, createdAt: iso(Date.now()), description: "Claim approved for damaged or lost order JX0000001003" })
    await t.vault.financeSync(t.tenantId, "manual")
    expect((await claimOf(t, "p9w4hkc"))!.status).toBe("paid")
  })

  it("a paid claim settles the INV: its ticket never moves an older claim of the same INV", async () => {
    const t = await tiketGerai("klaimlunas")
    await lostInv(t, "r5n6vyd", "JX0000001005")
    const old = await draft(t, "r5n6vyd")
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET status = 'expired', created_at = created_at - 1000"))
    // One claim per kind: the second one is another kind.
    const id = ((await (await post("/shipments/r5n6vyd/claim", t.cookie, { kind: "rusak" })).json()) as { data: { id: string } }).data.id
    await mirrorOnly(t, "r5n6vyd", "Approved")
    await bucket(t.cookie, "bisa_klaim")
    mockInvoices.push({ _id: "refd", type: "typeRefund", status: "statusCleared", amount: 30_000, balanceAmount: 30_000, createdAt: iso(Date.now()), description: "Claim approved for damaged or lost order JX0000001005" })
    await t.vault.financeSync(t.tenantId, "manual")
    await t.vault.pollStatus(t.tenantId, Date.now())
    const rows = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ id: string; status: string }>("SELECT id, status FROM shipment_claims").toArray())
    expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({ [old]: "expired", [id]: "paid" })
  })

  it("another gerai's ticket for the same INV number changes nothing here", async () => {
    const a = await tiketGerai("klaimisoa")
    const b = await tiketGerai("klaimisob")
    for (const t of [a, b]) {
      await lostInv(t, "q4w8rtc", "JX0000001004")
      await draft(t, "q4w8rtc")
    }
    mockSeedTicket(b.key, { ticketId: "TC0000009", trackingId: "JX0000001004", type: "damaged", claimResult: "Approved" })
    await appGet("/tickets", b.cookie)
    await appGet("/tickets", a.cookie)
    expect((await bucket(a.cookie, "bisa_klaim")).rows[0]).toMatchObject({ claim: { status: "draft", ticketId: null }, tickets: [] })
    expect((await claimOf(b, "q4w8rtc"))!.status).toBe("approved")
  })
})

describe("Bisa Klaim holds only open work, and the bell says so", () => {
  const kendala = async (t: Gerai) => ((await (await appGet("/shipments?tab=kendala", t.cookie)).json()) as { data: { counts: Record<string, number> } }).data.counts.kendala

  it("paid, rejected and decided claims leave the bucket and the badge; an expired one stays", async () => {
    const t = await tiketGerai("klaimbuka")
    const slugs = ["aaaaaa2", "aaaaaa3", "aaaaaa4", "aaaaaa5", "aaaaaa6", "aaaaaa7"]
    for (const [i, s] of slugs.entries()) await lostInv(t, s, `JX000000200${i}`)
    for (const s of slugs.slice(0, 3)) await draft(t, s)
    const set = (slug: string, status: string) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET status = ? WHERE shipment_slug = ?", status, slug))
    await set(slugs[0]!, "paid")
    await set(slugs[1]!, "rejected")
    await set(slugs[2]!, "expired")
    // No local claim, but Mengantar already decided (or still checks) a ticket made elsewhere.
    await mirrorOnly(t, slugs[3]!, "Approved")
    await mirrorOnly(t, slugs[4]!, "Checking")
    const d = await bucket(t.cookie, "bisa_klaim")
    expect(d.rows.map((r) => r.slug).sort()).toEqual([slugs[2], slugs[4], slugs[5]])
    expect(d.counts.bisa_klaim).toBe(3)
    expect(await kendala(t)).toBe(3)
    // An appeal brings a decided one back.
    await mirrorOnly(t, slugs[3]!, "Appeal")
    expect((await bucket(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(4)
    expect(await kendala(t)).toBe(4)
  })

  it("claim_waiting: one fixed item for owner and Kasir, unread again on a new case, gone once every case is filed", async () => {
    const t = await tiketGerai("klaimbel")
    const kasir = await addCashier(t, "kasir.bel@contoh.test")
    type N = { data: { unread: number; items: Array<{ kind: string; title: string; body: string; link: string }> } }
    const bellOf = async (cookie: string) => ((await (await appGet("/notifications", cookie)).json()) as N).data
    const item = { kind: "claim_waiting", title: "Ada paket yang bisa diklaim", body: "Batas waktu tiap ekspedisi berbeda. Siapkan buktinya di Kendala & Klaim.", link: "/kiriman?tab=kendala&bucket=bisa_klaim" }
    await lostInv(t, "bbbbbb2", "JX0000003001")
    expect(await bellOf(t.cookie)).toMatchObject({ unread: 1, items: [item] })
    expect((await bellOf(kasir.cookie)).items).toMatchObject([item])
    await post("/notifications/read", t.cookie, { all: true })
    // The same status again is no news.
    await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug: "bbbbbb2", eventKey: "lost-again", source: "webhook", rawCategory: "LOST", mapped: "lost", eventAt: Date.now() + 120_000, eventAtText: null }, Date.now()))
    expect((await bellOf(t.cookie)).unread).toBe(0)
    await lostInv(t, "bbbbbb3", "JX0000003002")
    expect(await bellOf(t.cookie)).toMatchObject({ unread: 1, items: [item] })
    // A draft is not filed. One case by ticket, the other by hand (outside the API).
    const id = await draft(t, "bbbbbb3")
    expect((await post("/tickets", t.cookie, { slug: "bbbbbb2", type: "damaged", packageReceived: "not_received", message: MSG })).status).toBe(200)
    expect(await bell(t, "claim_waiting")).toHaveLength(1)
    expect((await post(`/claims/${id}/status`, t.cookie, { status: "submitted" })).status).toBe(200)
    expect(await bell(t, "claim_waiting")).toEqual([])
    // Only `delivered` beats `lost` (both final): the item goes with that scan, before any poll or list read.
    await lostInv(t, "bbbbbb5", "JX0000003004")
    expect(await bell(t, "claim_waiting")).toHaveLength(1)
    await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug: "bbbbbb5", eventKey: "found", source: "webhook", rawCategory: "DELIVERED", mapped: "delivered", eventAt: Date.now() + 120_000, eventAtText: null }, Date.now()))
    expect(await bell(t, "claim_waiting")).toEqual([])
    // Lost only after its ticket was made: nothing is left to file.
    await addInv(t, "bbbbbb4", "JX0000003003")
    await mirrorOnly(t, "bbbbbb4", "Pending")
    await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug: "bbbbbb4", eventKey: "lost-late", source: "poll", rawCategory: "LOST", mapped: "lost", eventAt: Date.now(), eventAtText: null }, Date.now()))
    expect(await bell(t, "claim_waiting")).toEqual([])
  })
})

it("Gagal Antar gives the newest failed-delivery sentence, never a transit one; a webhook-only event has none", async () => {
  const t = await tiketGerai("gagalantar")
  const at = Date.now() - 86_400_000
  const see = (slug: string, key: string, mapped: "in_transit" | "undelivery_hold", eventAt: number, statusText: string | null) =>
    runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `${slug}-${key}`, source: statusText ? "poll" : "webhook", rawCategory: mapped, statusText, mapped, eventAt, eventAtText: null }, Date.now()))
  await addInv(t, "cccccc2", "JX0000004001")
  await see("cccccc2", "1", "undelivery_hold", at, "Penerima tidak di tempat")
  await see("cccccc2", "2", "in_transit", at + 3_600_000, "Paket disimpan di gudang")
  await see("cccccc2", "3", "undelivery_hold", at + 7_200_000, "Alamat tidak lengkap")
  await see("cccccc2", "4", "undelivery_hold", at + 10_800_000, null)
  await addInv(t, "cccccc3", "JX0000004002")
  await see("cccccc3", "1", "in_transit", at, "Paket keluar gudang")
  await see("cccccc3", "2", "undelivery_hold", at + 3_600_000, null)
  await lostInv(t, "cccccc4", "JX0000004003")
  await see("cccccc4", "0", "undelivery_hold", at, "Penerima pindah")
  const notes = Object.fromEntries((await bucket(t.cookie, "gagal_antar")).rows.map((r) => [r.slug, r.courier_note]))
  expect(notes).toEqual({ cccccc2: { text: "Alamat tidak lengkap", at: at + 7_200_000 }, cccccc3: null })
  expect((await bucket(t.cookie, "bisa_klaim")).rows[0]!.courier_note).toBeNull()
})

// ---- Loss reports, return anchors, claims without a ticket, opened returns, hold time and packet (spec 04 §3) -------------

const HOUR = 3600_000
const DAY = 24 * HOUR
type Option = { kind: string; deadline_at: number | null; countdown: { label: string; expired: boolean; note: string | null } }
type Rich = Full & { reported_lost: boolean; claim_options: Option[]; hold: { until: number | null; label: string } | null; needs: string | null; billable_weight_gram: number | null; weight_appeal: { state: string; deadline?: string } | null; claim: { id: string; status: string; ticketId: string | null; refunded: boolean } | null }
const rich = async (cookie: string, b: string, more = "") => ((await (await appGet(`/exceptions?bucket=${b}${more}`, cookie)).json()) as { data: { counts: Record<string, number>; rows: Rich[] } }).data
/** One courier event as Mengantar names it: category, optional status text, and the time it happened. */
const says = (t: Pick<Gerai, "vault">, slug: string, category: string, at: number, text: string | null = null) =>
  runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `${slug}-${category}-${text}-${at}`, source: "webhook", rawCategory: category, statusText: text, mapped: mapMengantarCategory(category), eventAt: at, eventAtText: null }, Date.now()))
/** The parcel at Meja Retur, without the photo upload. */
const arrives = (t: Pick<Gerai, "vault" | "tenantId">, slug: string, condition: "baik" | "penyok_rusak" | "terbuka") =>
  runInDurableObject(t.vault, (_i, st) => {
    recordCustody(st.storage.sql, { slug, stage: "rts_at_gerai", eventKey: `intake-${slug}` }, Date.now())
    st.storage.sql.exec("INSERT INTO return_intakes (slug, tenant_id, condition, intake_by, intake_at, storage_deadline_at, claim_offered) VALUES (?, ?, ?, 'u1', ?, ?, 0)", slug, t.tenantId, condition, Date.now(), Date.now() + 14 * DAY)
  })
const claimRow = (t: Gerai, slug: string, kind: string) =>
  runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ id: string; status: string; note: string | null; paid_invoice_id: string | null }>("SELECT id, status, note, paid_invoice_id FROM shipment_claims WHERE shipment_slug = ? AND kind = ?", slug, kind).toArray()[0] ?? null)
const code = async (r: Response) => ({ status: r.status, code: ((await r.json()) as { error?: { code: string } }).error?.code ?? null })
const badge = async (cookie: string) => ((await (await appGet("/shipments?tab=kendala", cookie)).json()) as { data: { counts: Record<string, number> } }).data.counts.kendala
type Work = { failed: number; deliveryFailed: number; claimable: number }
const beranda = async (cookie: string) => ((await (await appGet("/dashboard", cookie)).json()) as { data: { data: { actions: Work } } }).data.data.actions

describe("a loss the courier reports in its own words (FACTS-14)", () => {
  it("webhook UNDELIVERED + PARCEL LOST (J&T), UNDELIVERED + MISSING (SPX) and category MISSING (Lion) are claimable; a plain UNDELIVERED is not", async () => {
    const t = await tiketGerai("hilangkata")
    const { url } = await configureWebhook(t.cookie)
    const at = Date.now() - 60_000
    const by = { ddddddd: ["JT", "UNDELIVERED", "PARCEL LOST"], eeeeeee: ["spx", "UNDELIVERED", " missing "], fffffff: ["lion", "MISSING", "Paket dalam pencarian"], ggggggg: ["JT", "UNDELIVERED", "PENERIMA TIDAK DI TEMPAT"] } as const
    let n = 0
    for (const [slug, [courier, status_category, status]] of Object.entries(by)) {
      await addInv(t, slug, `JX000001100${n++}`, courier)
      await says(t, slug, "PICKED UP", at - DAY)
      await deliver(url, { cnote_no: `JX000001100${n - 1}`, courier, status_category, status }, { ts: at })
    }
    await runInDurableObject(t.vault, async (i, st) => {
      for (const r of st.storage.sql.exec<{ event_key: string }>("SELECT event_key FROM webhook_inbox WHERE state = 'received'").toArray()) await i.applyWebhook(t.tenantId, r.event_key)
    })
    const d = await rich(t.cookie, "bisa_klaim")
    expect(d.counts).toMatchObject({ bisa_klaim: 3, gagal_antar: 1 })
    const due = Object.fromEntries(d.rows.map((r) => [r.slug, [r.claim_kind, r.reported_lost, r.deadline_at]]))
    // J&T 3×24 h and SPX 14 days from the report; Lion 30 days from the pickup.
    expect(due).toEqual({ ddddddd: ["hilang", true, at + 72 * HOUR], eeeeeee: ["hilang", true, at + 14 * DAY], fffffff: ["hilang", true, at - DAY + 30 * DAY] })
    expect((await rich(t.cookie, "gagal_antar")).rows.map((r) => r.slug)).toEqual(["ggggggg"])
    expect(await badge(t.cookie)).toBe(4)
    expect(await bell(t, "claim_waiting")).toHaveLength(1)
    // Not terminal: the poll keeps reading it, and the next movement clears it.
    await says(t, "ddddddd", "ON DELIVERY", at + 60_000)
    await says(t, "eeeeeee", "INCOMING", at + 60_000)
    await says(t, "fffffff", "RETURN IN PROGRESS", at + 60_000)
    expect((await rich(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(0)
    expect(await bell(t, "claim_waiting")).toEqual([])
  })

  it("poll: an order whose own status is PARCEL LOST or MISSING is recorded once; a claim that is open survives a later movement", async () => {
    const t = await checkoutGerai("hilangpoll")
    const wib = (at: number) => new Date(at + 7 * HOUR).toISOString().replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}).*$/, "$3-$2-$1 $4")
    const a = await issued(t)
    const b = await issued(t)
    const order = (slug: string) => [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!
    const at = Math.floor((Date.now() - 2 * HOUR) / 60_000) * 60_000
    Object.assign(order(a.slug), { status: "PARCEL LOST", history: [{ date: wib(at - HOUR), desc: "Paket diantar", code: "ON DELIVERY" }, { date: wib(at), desc: "Paket belum ditemukan", code: "U99" }] })
    Object.assign(order(b.slug), { status: "MISSING", history: [{ date: wib(at), desc: "Paket belum ditemukan", code: null }] })
    await t.vault.pollStatus(t.tenantId)
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET last_polled_at = 0"))
    await t.vault.pollStatus(t.tenantId)
    const d = await rich(t.cookie, "bisa_klaim")
    expect(d.rows.map((r) => [r.slug, r.claim_kind, r.deadline_at]).sort()).toEqual([[a.slug, "hilang", at + 72 * HOUR], [b.slug, "hilang", at + 72 * HOUR]].sort())
    const stored = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ c: string; m: string | null }>("SELECT raw_category AS c, mapped_status AS m FROM shipment_events WHERE raw_category IN ('PARCEL LOST','MISSING') ORDER BY raw_category").toArray())
    expect(stored).toEqual([{ c: "MISSING", m: null }, { c: "PARCEL LOST", m: null }])
    expect((await post(`/shipments/${a.slug}/claim`, t.cookie, { kind: "hilang" })).status).toBe(200)
    for (const x of [a, b]) await says(t, x.slug, "ON DELIVERY", at + HOUR)
    expect((await rich(t.cookie, "bisa_klaim")).rows.map((r) => [r.slug, r.claim_kind, r.reported_lost, r.deadline_at])).toEqual([[a.slug, "hilang", false, at + 72 * HOUR]])
  })
})

it("poll: a found parcel in a transit category clears the loss, and `RTS` after `RETURN IN PROGRESS` ends the return without a new history entry", async () => {
  const t = await checkoutGerai("pollkembali")
  const wib = (at: number) => new Date(at + 7 * HOUR).toISOString().replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}).*$/, "$3-$2-$1 $4")
  const at = Math.floor((Date.now() - 5 * HOUR) / 60_000) * 60_000
  const a = await issued(t)
  const b = await issued(t)
  await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET courier_code = 'spx' WHERE slug = ?", b.slug))
  const poll = async (slug: string, now: Record<string, unknown>) => {
    Object.assign([...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())!, now)
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET last_polled_at = 0"))
    await t.vault.pollStatus(t.tenantId)
  }
  const gone = { date: wib(at), desc: "Paket belum ditemukan", code: "U99" }
  await poll(a.slug, { status: "PARCEL LOST", history: [gone] })
  expect((await rich(t.cookie, "bisa_klaim")).rows.map((r) => r.slug)).toEqual([a.slug])
  await poll(a.slug, { status: "ON PROCESS", history: [gone, { date: wib(at + HOUR), desc: "Paket diproses di gudang", code: "IP3" }] })
  expect((await rich(t.cookie, "bisa_klaim")).rows).toEqual([])

  const back = [{ date: wib(at), desc: "Paket dikembalikan", code: "R10" }]
  await poll(b.slug, { status: "RETURN IN PROGRESS", history: back })
  await arrives(t, b.slug, "penyok_rusak")
  expect((await rich(t.cookie, "bisa_klaim")).rows).toMatchObject([{ slug: b.slug, deadline_at: null }])
  await poll(b.slug, { status: "RTS", history: back })
  await poll(b.slug, { status: "RTS", history: back })
  expect((await rich(t.cookie, "bisa_klaim")).rows).toMatchObject([{ slug: b.slug, deadline_at: at + 14 * DAY }])
  const ends = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("SELECT 1 FROM shipment_events WHERE slug = ? AND raw_category = 'RTS'", b.slug).toArray().length)
  expect(await ends()).toBe(1)
  // The courier sends it on after all and ends it later: that end counts, and is recorded once too.
  const on = [...back, { date: wib(at + HOUR), desc: "Paket dikirim ulang ke gerai", code: "R11" }]
  await poll(b.slug, { status: "SHIPMENT RETURN", history: on })
  expect((await rich(t.cookie, "bisa_klaim")).rows).toMatchObject([{ slug: b.slug, deadline_at: null }])
  await poll(b.slug, { status: "RTS", history: on })
  await poll(b.slug, { status: "RTS", history: on })
  expect((await rich(t.cookie, "bisa_klaim")).rows).toMatchObject([{ slug: b.slug, deadline_at: at + HOUR + 14 * DAY }])
  expect(await ends()).toBe(2)

  // A webhook of the running return that came after its end: an order that still reads the same adds nothing.
  const c = await issued(t)
  await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET courier_code = 'spx' WHERE slug = ?", c.slug))
  await says(t, c.slug, "RTS", at + HOUR)
  await says(t, c.slug, "RETURN IN PROGRESS", at + 2 * HOUR)
  await poll(c.slug, { status: "RETURN IN PROGRESS", history: back })
  expect(await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("SELECT source, raw_category AS c FROM shipment_events WHERE slug = ? AND source != 'local' AND raw_category LIKE 'R%' ORDER BY event_at", c.slug).toArray())).toEqual([{ source: "poll", c: "RETURN IN PROGRESS" }, { source: "webhook", c: "RTS" }, { source: "webhook", c: "RETURN IN PROGRESS" }])
})

describe("the return anchor and working days (FACTS-15, FACTS-02, FACTS-03, FACTS-09)", () => {
  it("SPX damage: unknown while the return runs, 14 days once it is back, late after that; the draft follows a new status", async () => {
    const t = await tiketGerai("retursp")
    const now = Date.now()
    for (const [i, slug] of ["hhhhhh2", "hhhhhh3", "hhhhhh4"].entries()) {
      await addInv(t, slug, `SPX000000200${i}`, "spx")
      await says(t, slug, "RETURN IN PROGRESS", now - 20 * DAY)
      await arrives(t, slug, "penyok_rusak")
    }
    await says(t, "hhhhhh2", "RTS", now - HOUR)
    await says(t, "hhhhhh3", "RTS", now - 15 * DAY)
    const row = async (slug: string) => (await rich(t.cookie, "bisa_klaim")).rows.find((r) => r.slug === slug)!
    expect(await row("hhhhhh2")).toMatchObject({ claim_kind: "rusak", deadline_at: now - HOUR + 14 * DAY })
    expect((await row("hhhhhh3")).countdown).toMatchObject({ expired: true })
    expect((await row("hhhhhh4")).countdown).toMatchObject({ label: "Batas dihitung setelah paket berstatus kembali.", expired: false })
    expect((await post("/shipments/hhhhhh2/claim", t.cookie, { kind: "rusak" })).status).toBe(200)
    expect(await code(await post("/shipments/hhhhhh3/claim", t.cookie, { kind: "rusak" }))).toEqual({ status: 409, code: "CLAIM_EXPIRED" })
    // A draft made before the return is known gets its date later, and an expired one comes back when the date moved.
    expect((await post("/shipments/hhhhhh4/claim", t.cookie, { kind: "rusak" })).status).toBe(200)
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET status = 'expired', deadline_at = 1 WHERE shipment_slug = 'hhhhhh4'"))
    await says(t, "hhhhhh4", "RTS", now - 2 * HOUR)
    expect(await row("hhhhhh4")).toMatchObject({ deadline_at: now - 2 * HOUR + 14 * DAY, claim: { status: "draft" } })
  })

  it("weight appeal: Lion and iDexpress `RTS` give a date; a return in progress and JNE `SHIPMENT RETURN` do not; the reserve is unchanged", async () => {
    const t = await tiketGerai("returbanding")
    const at = Date.parse("2026-11-20T10:00:00+07:00")
    const inv = [["jjjjjj2", "lion", "PREPARING FOR RTS", "RTS"], ["jjjjjj3", "iDexpress", "RETURN IN PROGRESS", "RTS"], ["jjjjjj4", "lion", "PREPARING FOR RTS", null], ["jjjjjj5", "iDexpress", "RETURN IN PROGRESS", null]] as const
    for (const [i, [slug, courier, going, back]] of inv.entries()) {
      await addInv(t, slug, `LP000000300${i}`, courier)
      await says(t, slug, going, at)
      if (back) await says(t, slug, back, at + DAY)
      await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, expected_idr, actual_idr, detail, created_at) VALUES (?1, ?1, 'adjustment', ?2, 0, 3000, 'Selisih berat', 1)", `adj-${slug}`, slug))
    }
    const got = Object.fromEntries((await rich(t.cookie, "selisih_berat")).rows.map((r) => [r.slug, r.weight_appeal!.deadline ?? r.weight_appeal!.state]))
    expect(got).toEqual({ jjjjjj2: "2026-12-05", jjjjjj3: "2026-12-05", jjjjjj4: "waiting", jjjjjj5: "waiting" })
    // The status itself is as before: Saldo Aman and the return desk still see a parcel on its way back.
    expect(await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ s: string }>("SELECT DISTINCT status AS s FROM shipments").toArray())).toEqual([{ s: "rts_in_transit" }])
  })

  it("a late working-day claim is opened and stays a draft; a late J&T claim is still refused", async () => {
    const t = await tiketGerai("harikerja")
    const old = Date.now() - 30 * DAY
    await addInv(t, "kkkkkk2", "ID0000004001", "iDexpress")
    await addInv(t, "kkkkkk3", "JX0000004002", "JT")
    for (const slug of ["kkkkkk2", "kkkkkk3"]) {
      await says(t, slug, "RETURNED", old)
      await arrives(t, slug, "penyok_rusak")
    }
    const c = await post("/shipments/kkkkkk2/claim", t.cookie, { kind: "rusak" })
    expect(c.status).toBe(200)
    expect(await code(await post("/shipments/kkkkkk3/claim", t.cookie, { kind: "rusak" }))).toEqual({ status: 409, code: "CLAIM_EXPIRED" })
    await t.vault.pollStatus(t.tenantId, Date.now())
    expect((await rich(t.cookie, "bisa_klaim")).rows.find((r) => r.slug === "kkkkkk2")).toMatchObject({ claim: { status: "draft" }, countdown: { label: "Mungkin sudah lewat", expired: false, note: "Hari libur nasional belum dihitung. Tanyakan ke Live Chat Mengantar." } })
  })
})

describe("closing a claim without a ticket (FACTS-16, DESK-05, DESK-11)", () => {
  const expiredLoss = async (t: Gerai, slug: string, awb: string) => {
    await addInv(t, slug, awb)
    await says(t, slug, "UNDELIVERED", Date.now() - 4 * DAY, "PARCEL LOST")
  }
  const put = (t: Gerai, slug: string, kind: string, status: string) =>
    runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'u1', 1, 1)", `c-${slug}-${kind}`, t.tenantId, slug, kind, status))

  it("an expired claim can be marked submitted, and a claim refund pays it; the same refund pays one claim once", async () => {
    const t = await tiketGerai("klaimtelat")
    for (const [i, slug] of ["mmmmmm2", "mmmmmm3"].entries()) {
      await expiredLoss(t, slug, `JX000000500${i}`)
      await put(t, slug, "hilang", "draft")
    }
    expect((await rich(t.cookie, "bisa_klaim")).rows.map((r) => r.claim!.status)).toEqual(["expired", "expired"])
    expect((await post("/claims/c-mmmmmm2-hilang/status", t.cookie, { status: "submitted" })).status).toBe(200)
    await rich(t.cookie, "bisa_klaim")
    expect((await claimRow(t, "mmmmmm2", "hilang"))!.status).toBe("submitted")
    const kasir = await addCashier(t, "kasir.telat@contoh.test")
    expect((await post("/claims/c-mmmmmm3-hilang/status", kasir.cookie, { status: "submitted" })).status).toBe(200)
    expect((await claimMoves(t)).map((m) => [m.actor, m.to])).toEqual([["user", "submitted"], ["user", "submitted"]])
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET status = 'expired', submitted_at = NULL WHERE shipment_slug = 'mmmmmm3'"))
    await put(t, "mmmmmm3", "rusak", "draft")
    mockInvoices.push({ _id: "reftelat", type: "typeRefund", status: "statusCleared", amount: 50_000, balanceAmount: 50_000, createdAt: iso(Date.now()), description: "Claim approved for damaged or lost order JX0000005001" })
    await t.vault.financeSync(t.tenantId, "manual")
    await t.vault.financeSync(t.tenantId, "manual")
    const paid = [await claimRow(t, "mmmmmm3", "hilang"), await claimRow(t, "mmmmmm3", "rusak")].filter((c) => c!.status === "paid")
    expect(paid).toMatchObject([{ paid_invoice_id: "reftelat" }])
  })

  it("a refund that pays a claim nobody marked as sent also takes the bell item away", async () => {
    const t = await tiketGerai("klaimlonceng")
    await addInv(t, "mmmmmm4", "JX0000005201")
    await says(t, "mmmmmm4", "UNDELIVERED", Date.now(), "PARCEL LOST")
    await put(t, "mmmmmm4", "hilang", "draft")
    expect(await bell(t, "claim_waiting")).toHaveLength(1)
    mockInvoices.push({ _id: "reflonceng", type: "typeRefund", status: "statusCleared", amount: 50_000, balanceAmount: 50_000, createdAt: iso(Date.now()), description: "Claim approved for damaged or lost order JX0000005201" })
    await t.vault.financeSync(t.tenantId, "manual")
    expect(await claimRow(t, "mmmmmm4", "hilang")).toMatchObject({ status: "paid" })
    expect(await bell(t, "claim_waiting")).toEqual([])
  })

  it("a result closes its own kind only: a rejected rusak does not hide a later loss, a rejected hilang does", async () => {
    const t = await tiketGerai("klaimjenis")
    await addInv(t, "nnnnnn2", "JX0000006001")
    await put(t, "nnnnnn2", "rusak", "rejected")
    expect((await rich(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(0)
    await says(t, "nnnnnn2", "UNDELIVERED", Date.now(), "PARCEL LOST")
    expect((await rich(t.cookie, "bisa_klaim")).rows).toMatchObject([{ slug: "nnnnnn2", claim_kind: "hilang", claim: null }])
    expect(await bell(t, "claim_waiting")).toHaveLength(1)
    await put(t, "nnnnnn2", "hilang", "rejected")
    expect((await rich(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(0)
    expect(await badge(t.cookie)).toBe(0)
  })

  it("a paid claim settles the INV: Mengantar's refund names the resi, never the kind, so an older open claim is no work any more", async () => {
    const t = await tiketGerai("klaimlunassatu")
    await addInv(t, "uuuuuu2", "JX0000006101")
    await says(t, "uuuuuu2", "UNDELIVERED", Date.now(), "PARCEL LOST")
    await put(t, "uuuuuu2", "hilang", "expired")
    await put(t, "uuuuuu2", "rusak", "approved")
    expect((await rich(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(1)
    expect((await claimRow(t, "uuuuuu2", "hilang"))!.status).toBe("draft") // the loss was reported just now, so it is not late
    mockInvoices.push({ _id: "refsatu", type: "typeRefund", status: "statusCleared", amount: 50_000, balanceAmount: 50_000, createdAt: iso(Date.now()), description: "Claim approved for damaged or lost order JX0000006101" })
    await t.vault.financeSync(t.tenantId, "manual")
    expect(await claimRow(t, "uuuuuu2", "rusak")).toMatchObject({ status: "paid", paid_invoice_id: "refsatu" })
    const d = await rich(t.cookie, "bisa_klaim")
    expect([d.counts.bisa_klaim, d.rows, await badge(t.cookie), (await beranda(t.cookie)).claimable, await bell(t, "claim_waiting")]).toEqual([0, [], 0, 0, []])
    // What was never sent is closed with it: no draft that nobody can finish, and no expiry timer.
    expect((await claimRow(t, "uuuuuu2", "hilang"))!.status).toBe("expired")
    expect(await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("SELECT 1 FROM vault_timers WHERE name = 'claim_expiry'").toArray())).toEqual([])
  })

  it("`Tutup, Tidak Diklaim`: owner only, expired only, with or without a record, and audited", async () => {
    const t = await tiketGerai("klaimtutup")
    const other = await tiketGerai("klaimtutuplain")
    const kasir = await addCashier(t, "kasir.tutup@contoh.test")
    await expiredLoss(t, "pppppp2", "JX0000007001")
    await expiredLoss(t, "pppppp3", "JX0000007002")
    await put(t, "pppppp3", "hilang", "draft")
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET note = 'Resi basah'"))
    await addInv(t, "pppppp4", "JX0000007003")
    await says(t, "pppppp4", "UNDELIVERED", Date.now(), "PARCEL LOST")
    const close = (cookie: string, slug: string, kind = "hilang") => post(`/shipments/${slug}/claim/close`, cookie, { kind })
    expect((await close(kasir.cookie, "pppppp2")).status).toBe(403)
    expect((await close(other.cookie, "pppppp2")).status).toBe(404)
    expect(await code(await close(t.cookie, "pppppp4"))).toEqual({ status: 409, code: "CLAIM_NOT_EXPIRED" })
    expect((await rich(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(3)
    for (const slug of ["pppppp2", "pppppp3"]) expect((await close(t.cookie, slug)).status).toBe(200)
    expect(await claimRow(t, "pppppp2", "hilang")).toMatchObject({ status: "rejected", note: "Tidak diklaim" })
    expect(await claimRow(t, "pppppp3", "hilang")).toMatchObject({ status: "rejected", note: "Tidak diklaim. Resi basah" })
    const d = await rich(t.cookie, "bisa_klaim")
    expect([d.counts.bisa_klaim, d.rows.map((r) => r.slug), await badge(t.cookie)]).toEqual([1, ["pppppp4"], 1])
    const audit = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ m: string }>("SELECT metadata_json AS m FROM audit_logs WHERE action = 'claim.close' ORDER BY rowid").toArray().map((a) => JSON.parse(a.m) as unknown))
    expect(audit).toEqual([{ slug: "pppppp2", kind: "hilang" }, { slug: "pppppp3", kind: "hilang" }])
    // A claim Mengantar decides is never closed by hand.
    await expiredLoss(t, "pppppp5", "JX0000007004")
    await mirrorOnly(t, "pppppp5", "Checking")
    expect(await code(await close(t.cookie, "pppppp5"))).toEqual({ status: 409, code: "CLAIM_FOLLOWS_TICKET" })
  })

  it("`Tutup, Tidak Diklaim` also ends a row whose date passed on a window the app never refuses, else it stays for good", async () => {
    const t = await tiketGerai("klaimtutuplibur")
    const now = Date.now()
    for (const [i, [slug, courier, days, condition]] of ([["sssssa2", "SiCepat", 30, "penyok_rusak"], ["sssssa3", "JNE", 30, "terbuka"], ["sssssa4", "SiCepat", 0, "penyok_rusak"]] as const).entries()) {
      await addInv(t, slug, `JX000000950${i}`, courier)
      await says(t, slug, "RTS", now - days * DAY)
      await arrives(t, slug, condition)
    }
    const close = (slug: string, kind: string) => post(`/shipments/${slug}/claim/close`, t.cookie, { kind })
    const before = await rich(t.cookie, "bisa_klaim")
    const chips = Object.fromEntries(before.rows.map((r) => [r.slug, r.claim_options.map((o) => [o.kind, o.countdown.label])]))
    expect(chips).toMatchObject({ sssssa2: [["rusak", "Mungkin sudah lewat"]], sssssa3: [["isi_kurang", "Mungkin sudah lewat"], ["rusak", "Kedaluwarsa"]] })
    expect((await beranda(t.cookie)).claimable).toBe(3)
    expect(await code(await close("sssssa4", "rusak"))).toEqual({ status: 409, code: "CLAIM_NOT_EXPIRED" })
    expect((await close("sssssa2", "rusak")).status).toBe(200)
    expect((await close("sssssa3", "isi_kurang")).status).toBe(200)
    const after = await rich(t.cookie, "bisa_klaim")
    expect([after.counts.bisa_klaim, after.rows.map((r) => r.slug), await badge(t.cookie), (await beranda(t.cookie)).claimable]).toEqual([1, ["sssssa4"], 1, 1])
  })

  it("approved without a ticket: the owner marks it paid by hand, and the row says who wrote it", async () => {
    const t = await tiketGerai("klaimtangan")
    const kasir = await addCashier(t, "kasir.tangan@contoh.test")
    await addInv(t, "qqqqqq2", "JX0000008001")
    await says(t, "qqqqqq2", "UNDELIVERED", Date.now(), "PARCEL LOST")
    await put(t, "qqqqqq2", "hilang", "approved")
    expect((await rich(t.cookie, "bisa_klaim")).rows).toMatchObject([{ claim: { status: "approved", refunded: false } }])
    expect(await code(await post("/claims/c-qqqqqq2-hilang/status", kasir.cookie, { status: "paid" }))).toEqual({ status: 403, code: "OWNER_ONLY" })
    expect((await post("/claims/c-qqqqqq2-hilang/status", t.cookie, { status: "paid" })).status).toBe(200)
    expect((await rich(t.cookie, "bisa_klaim")).counts.bisa_klaim).toBe(0)
    // The refund that arrives later is linked to this claim.
    mockInvoices.push({ _id: "reftangan", type: "typeRefund", status: "statusCleared", amount: 50_000, balanceAmount: 50_000, createdAt: iso(Date.now()), description: "Claim approved for damaged or lost order JX0000008001" })
    await t.vault.financeSync(t.tenantId, "manual")
    expect(await claimRow(t, "qqqqqq2", "hilang")).toMatchObject({ status: "paid", paid_invoice_id: "reftangan" })
  })
})

it("an opened return offers both kinds: isi_kurang is still open when rusak is late, and the filed kind is shown (DESK-07)", async () => {
  const t = await tiketGerai("returbuka")
  const now = Date.now()
  for (const [i, [slug, days, condition]] of ([["rrrrrr2", 14, "terbuka"], ["rrrrrr3", 40, "terbuka"], ["rrrrrr4", 14, "penyok_rusak"]] as const).entries()) {
    await addInv(t, slug, `JX000000900${i}`)
    await says(t, slug, "RETURNED", now - days * DAY)
    await arrives(t, slug, condition)
  }
  const row = async (slug: string) => (await rich(t.cookie, "bisa_klaim")).rows.find((r) => r.slug === slug)!
  const open = await row("rrrrrr2")
  expect(open.claim_options.map((o) => [o.kind, o.countdown.label, o.countdown.expired])).toEqual([["isi_kurang", "Mungkin sudah lewat", false], ["rusak", "Kedaluwarsa", true]])
  expect(open).toMatchObject({ claim_kind: "isi_kurang", countdown: { expired: false, note: "Isi kosong atau kurang di J&T: sampai 30 hari" } })
  expect(await code(await post("/shipments/rrrrrr2/claim", t.cookie, { kind: "rusak" }))).toEqual({ status: 409, code: "CLAIM_EXPIRED" })
  expect(await code(await post("/shipments/rrrrrr2/claim/close", t.cookie, { kind: "rusak" }))).toEqual({ status: 409, code: "CLAIM_NOT_EXPIRED" })
  expect((await post("/shipments/rrrrrr2/claim", t.cookie, { kind: "isi_kurang" })).status).toBe(200)
  expect(await row("rrrrrr2")).toMatchObject({ claim_kind: "isi_kurang", claim: { status: "draft" }, claim_options: [{ kind: "isi_kurang" }] })
  // Both windows closed: expired as a whole, and one closing is enough.
  expect((await row("rrrrrr3")).countdown!.expired).toBe(true)
  expect((await post("/shipments/rrrrrr3/claim/close", t.cookie, { kind: "isi_kurang" })).status).toBe(200)
  expect(await row("rrrrrr3")).toBeUndefined()
  expect((await row("rrrrrr4")).claim_options.map((o) => o.kind)).toEqual(["rusak"])
  // The condition was corrected after the claim was filed: the filed claim stays visible.
  await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE return_intakes SET condition = 'penyok_rusak' WHERE slug = 'rrrrrr2'"))
  expect(await row("rrrrrr2")).toMatchObject({ claim_kind: "isi_kurang", claim: { status: "draft" } })
})

describe("review of 2026-12-25: a claim is refused, paid and followed only on certain facts", () => {
  const put = (t: Gerai, slug: string, kind: string, status: string, at = 1) =>
    runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'u1', ?, ?)", `r-${slug}-${kind}`, t.tenantId, slug, kind, status, at, at))
  const refund = async (t: Gerai, id: string, awb: string) => {
    mockInvoices.push({ _id: id, type: "typeRefund", status: "statusCleared", amount: 50_000, balanceAmount: 50_000, createdAt: iso(Date.now()), description: `Claim approved for damaged or lost order ${awb}` })
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: null } })
  }
  const state = (t: Gerai, slug: string) =>
    runInDurableObject(t.vault, (_i, st) => Object.fromEntries(st.storage.sql.exec<{ kind: string; status: string; inv: string | null }>("SELECT kind, status, paid_invoice_id AS inv FROM shipment_claims WHERE shipment_slug = ?", slug).toArray().map((c) => [c.kind, [c.status, c.inv]])))
  const claim = (t: Gerai, slug: string, kind: string) => post(`/shipments/${slug}/claim`, t.cookie, { kind })

  it("F1: SAP isi_kurang is open on the day a slow return arrives, while it is under way, and at the desk before any return status", async () => {
    const t = await tiketGerai("ulasretur")
    const now = Date.now()
    for (const [i, slug] of ["ssssss2", "ssssss3", "ssssss4", "ssssss5"].entries()) await addInv(t, slug, `SAP00000010${i}`, "Sap")
    await says(t, "ssssss2", "RTS", now - 5 * DAY)
    await says(t, "ssssss2", "RETURNED", now - HOUR)
    await says(t, "ssssss3", "RTS", now - 5 * DAY)
    await says(t, "ssssss4", "UNDELIVERED", now - 5 * DAY)
    await says(t, "ssssss5", "RETURNED", now - 3 * DAY)
    for (const slug of ["ssssss2", "ssssss3", "ssssss4", "ssssss5"]) await arrives(t, slug, "terbuka")
    const made = await claim(t, "ssssss2", "isi_kurang")
    expect(await made.json()).toMatchObject({ data: { deadline_at: now - HOUR + 48 * HOUR } })
    for (const slug of ["ssssss3", "ssssss4"]) expect([slug, (await claim(t, slug, "isi_kurang")).status]).toEqual([slug, 200])
    expect(await code(await claim(t, "ssssss5", "isi_kurang"))).toEqual({ status: 409, code: "CLAIM_EXPIRED" })
  })

  it("F4: a stuck parcel nobody reported lost can be claimed and its draft does not expire; an old `lost` without a history row keeps its date", async () => {
    const t = await tiketGerai("ulashilang")
    const now = Date.now()
    await addInv(t, "tttttt2", "JX0000020001")
    await says(t, "tttttt2", "PICKED UP", now - 10 * DAY)
    expect((await claim(t, "tttttt2", "hilang")).status).toBe(200)
    await t.vault.pollStatus(t.tenantId, Date.now())
    expect(await state(t, "tttttt2")).toEqual({ hilang: ["draft", null] })
    // The parcel turned up after all: the owner can still give the draft up.
    expect((await post("/shipments/tttttt2/claim/close", t.cookie, { kind: "hilang" })).status).toBe(200)
    await addInv(t, "tttttt3", "JX0000020002")
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET status = 'lost', provider_status = 'lost', last_provider_event_at = ? WHERE slug = 'tttttt3'", now - 4 * DAY))
    expect(await code(await claim(t, "tttttt3", "hilang"))).toEqual({ status: 409, code: "CLAIM_EXPIRED" })
  })

  it("F4 siblings: a later scan without a mapped status counts as the last status, and the issue date never stands in for the pickup", async () => {
    const t = await tiketGerai("ulasjangkar")
    const now = Date.now()
    await addInv(t, "vvvvvv2", "JX0000021001")
    await says(t, "vvvvvv2", "RTS", now - 9 * DAY)
    await says(t, "vvvvvv2", "INCOMING", now - DAY)
    expect(await (await claim(t, "vvvvvv2", "rusak")).json()).toMatchObject({ data: { deadline_at: now + 4 * DAY } })
    await addInv(t, "vvvvvv3", "LP0000021002", "lion")
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET issued_at = ? WHERE slug = 'vvvvvv3'", now - 31 * DAY))
    await says(t, "vvvvvv3", "UNDELIVERED", now - 2 * DAY)
    expect(await (await claim(t, "vvvvvv3", "hilang")).json()).toMatchObject({ data: { deadline_at: now + 28 * DAY } })
  })

  it("F4 siblings: without any courier event the time of issue refuses no damage claim, and the owner may give it up after the window", async () => {
    const t = await tiketGerai("ulassenyap")
    const issuedAt = Date.now() - 10 * DAY
    for (const [i, [slug, courier]] of ([["yyyyyy2", "Sap"], ["yyyyyy3", "pos"], ["yyyyyy4", "JT"]] as const).entries()) {
      await addInv(t, slug, `JX000002500${i}`, courier)
      await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET provider_status = 'ready_for_pickup', last_provider_event_at = ?1, issued_at = ?1 WHERE slug = ?2", issuedAt, slug))
      if (courier === "JT") await says(t, slug, "PENDING PICKUP", issuedAt)
      await arrives(t, slug, "penyok_rusak")
      expect([slug, (await claim(t, slug, "rusak")).status]).toEqual([slug, 200])
      expect((await rich(t.cookie, "bisa_klaim")).rows.find((r) => r.slug === slug)).toMatchObject({ deadline_at: null, claim: { status: "draft" }, countdown: { label: "Batas tidak diketahui", expired: false } })
      expect((await post(`/shipments/${slug}/claim/close`, t.cookie, { kind: "rusak" })).status).toBe(200)
    }
  })

  it("F1 siblings: a delivery or a finished return that the courier took back starts no window; the next one does", async () => {
    const t = await tiketGerai("ulasbatal")
    const now = Date.now()
    for (const [i, slug] of ["zzzzzz2", "zzzzzz3", "zzzzzz4", "zzzzzz5"].entries()) await addInv(t, slug, `SAP00000260${i}0`, "Sap")
    for (const slug of ["zzzzzz2", "zzzzzz3"]) {
      await says(t, slug, "DELIVERED", now - 6 * DAY)
      await says(t, slug, "UNDELIVERED", now - 5 * DAY)
    }
    await says(t, "zzzzzz3", "DELIVERED", now - DAY)
    // On its way back, reported delivered, and on its way back again.
    await says(t, "zzzzzz4", "RTS", now - 7 * DAY)
    await says(t, "zzzzzz4", "DELIVERED", now - 6 * DAY)
    await says(t, "zzzzzz4", "RTS", now - 5 * DAY)
    await says(t, "zzzzzz5", "RETURNED", now - 6 * DAY)
    await says(t, "zzzzzz5", "RETURN IN PROGRESS", now - 5 * DAY)
    const deadline = async (slug: string) => ((await (await claim(t, slug, "isi_kurang")).json()) as { data?: { deadline_at: number | null } }).data?.deadline_at
    expect(await deadline("zzzzzz2")).toBeNull()
    expect(await deadline("zzzzzz3")).toBe(now + DAY)
    for (const slug of ["zzzzzz4", "zzzzzz5"]) expect([slug, typeof (await deadline(slug))]).toEqual([slug, "number"])
  })

  it("F2 sibling: a refund that came before the claim was written down pays it when it is opened, once, and leaves other refunds alone", async () => {
    const t = await tiketGerai("ulasdulu")
    await addInv(t, "xyxyxy2", "JX0000027001")
    await addInv(t, "xyxyxy3", "JX0000027002")
    await says(t, "xyxyxy2", "UNDELIVERED", Date.now(), "PARCEL LOST")
    await refund(t, "ulasdulu1", "JX0000027001")
    mockInvoices.push({ _id: "ulasdulu2", type: "typeRefund", status: "statusCleared", amount: 1_000, balanceAmount: 1_000, createdAt: iso(Date.now()), description: "Claim approved for returned order JX0000027002" })
    mockInvoices.push({ _id: "ulasdulu3", type: "typeRefund", status: "statusPending", amount: 1_000, balanceAmount: 1_000, createdAt: iso(Date.now()), description: "Claim approved for damaged or lost order JX0000027002" })
    await t.vault.financeSync(t.tenantId, "cron")
    expect((await claim(t, "xyxyxy2", "hilang")).status).toBe(200)
    expect((await claim(t, "xyxyxy3", "rusak")).status).toBe(200)
    expect(await state(t, "xyxyxy2")).toEqual({ hilang: ["paid", "ulasdulu1"] })
    expect(await state(t, "xyxyxy3")).toEqual({ rusak: ["draft", null] })
    expect((await rich(t.cookie, "bisa_klaim")).rows.map((r) => r.slug)).toEqual(["xyxyxy3"])
    expect(await code(await claim(t, "xyxyxy2", "rusak"))).toEqual({ status: 409, code: "CLAIM_SETTLED" })
  })

  it("a failed pickup and a booking code come before the pickup: they start no window, and a scan or a loss report does (review laba F2)", async () => {
    const t = await tiketGerai("ulasgagalpickup")
    const now = Date.now()
    for (const [i, [slug, courier, category, text]] of ([["yyyyzz2", "Sap", "PICKUP_FAILED_API", null], ["yyyyzz3", "pos", "MANIFESTED", null], ["yyyyzz4", "Sap", "INCOMING", null], ["yyyyzz5", "Sap", "D99", "PARCEL LOST"]] as const).entries()) {
      await addInv(t, slug, `SAP00000280${i}`, courier)
      await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET provider_status = 'ready_for_pickup', last_provider_event_at = NULL WHERE slug = ?", slug))
      await says(t, slug, "PENDING PICKUP", now - 11 * DAY)
      await says(t, slug, category, now - 10 * DAY, text)
    }
    for (const slug of ["yyyyzz2", "yyyyzz3"]) {
      expect([slug, await (await claim(t, slug, "rusak")).json()]).toEqual([slug, expect.objectContaining({ data: expect.objectContaining({ deadline_at: null }) })])
      expect([slug, await state(t, slug)]).toEqual([slug, { rusak: ["draft", null] }])
    }
    for (const slug of ["yyyyzz4", "yyyyzz5"]) expect([slug, await code(await claim(t, slug, "rusak"))]).toEqual([slug, { status: 409, code: "CLAIM_EXPIRED" }])
  })

  it("a courier without a published window: the claim is never late, and the owner may close it after 30 days, also without any date but the entry (review laba F4)", async () => {
    const t = await tiketGerai("ulastanpabatas")
    const now = Date.now()
    await addInv(t, "zzyyzz2", "NJ0000029001", "ninja")
    await addInv(t, "zzyyzz3", "NJ0000029002", "ninja")
    await says(t, "zzyyzz2", "UNDELIVERED", now - 31 * DAY, "PARCEL LOST")
    await says(t, "zzyyzz3", "UNDELIVERED", now - 29 * DAY, "PARCEL LOST")
    const close = (slug: string, kind: string) => post(`/shipments/${slug}/claim/close`, t.cookie, { kind })
    expect((await rich(t.cookie, "bisa_klaim")).rows.map((r) => [r.slug, r.countdown])).toEqual([["zzyyzz2", expect.objectContaining({ label: "Batas tidak diketahui", closable: true })], ["zzyyzz3", expect.objectContaining({ closable: false })]])
    expect(await code(await close("zzyyzz3", "hilang"))).toEqual({ status: 409, code: "CLAIM_NOT_EXPIRED" })
    expect((await close("zzyyzz2", "hilang")).status).toBe(200)
    expect((await rich(t.cookie, "bisa_klaim")).rows.map((r) => r.slug)).toEqual(["zzyyzz3"])
    // Held for balance: a resi, but no issue time and no courier event yet.
    await addInv(t, "zzyyzz4", "JX0000029003")
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET provider_status = NULL, last_provider_event_at = NULL, issued_at = NULL, created_at = ? WHERE slug = 'zzyyzz4'", now - 40 * DAY))
    expect((await claim(t, "zzyyzz4", "rusak")).status).toBe(200)
    expect((await close("zzyyzz4", "rusak")).status).toBe(200)
  })

  it("Bisa Klaim: the nearest deadline still to be filed comes first, sent claims next, expired ones last; an expired loss does not keep the bell", async () => {
    const t = await tiketGerai("ulasurut")
    const now = Date.now()
    const lost = async (slug: string, n: number, at: number, courier = "JT") => {
      await addInv(t, slug, `JX000003100${n}`, courier)
      await says(t, slug, "UNDELIVERED", at, courier === "spx" ? "MISSING" : "PARCEL LOST")
    }
    await lost("zzwwzz2", 0, now - 20 * DAY) // expired: J&T 3 days
    await lost("zzwwzz3", 1, now - 10 * DAY, "spx") // 4 days left
    await lost("zzwwzz4", 2, now - 2 * DAY) // 1 day left
    await lost("zzwwzz5", 3, now - 2.5 * DAY) // sent
    expect((await claim(t, "zzwwzz5", "hilang")).status).toBe(200)
    expect((await post(`/claims/${(await claimRow(t, "zzwwzz5", "hilang"))!.id}/status`, t.cookie, { status: "submitted" })).status).toBe(200)
    expect((await rich(t.cookie, "bisa_klaim")).rows.map((r) => r.slug)).toEqual(["zzwwzz4", "zzwwzz3", "zzwwzz5", "zzwwzz2"])
    // Both open claims are sent: only the expired loss is left, which is no work any more.
    for (const slug of ["zzwwzz3", "zzwwzz4"]) {
      expect(await bell(t, "claim_waiting")).toHaveLength(1)
      expect((await claim(t, slug, "hilang")).status).toBe(200)
      expect((await post(`/claims/${(await claimRow(t, slug, "hilang"))!.id}/status`, t.cookie, { status: "submitted" })).status).toBe(200)
    }
    expect(await bell(t, "claim_waiting")).toEqual([])
    expect((await rich(t.cookie, "bisa_klaim")).rows.at(-1)!.slug).toBe("zzwwzz2")
  })

  it("the list says when the tickets it shows could not be read", async () => {
    const t = await tiketGerai("ulassinkron")
    const read = async () => ((await (await appGet("/exceptions?bucket=bisa_klaim", t.cookie)).json()) as { data: { ticketsState: string; ticketsSyncedAt: number | null } }).data
    expect(await read()).toMatchObject({ ticketsState: "ok", ticketsSyncedAt: null })
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE ticket_sync SET state = 'failed', last_ok_at = 1234 WHERE id = 1"))
    expect(await read()).toMatchObject({ ticketsState: "failed", ticketsSyncedAt: 1234 })
  })

  it("a refund that already came settles the claim whenever it is written down: opened late, closed as not claimed, or closed before the refund (review laba F5)", async () => {
    const t = await tiketGerai("ulasterlambat")
    const lost = async (slug: string, awb: string) => {
      await addInv(t, slug, awb)
      await says(t, slug, "UNDELIVERED", Date.now() - 10 * DAY, "PARCEL LOST")
    }
    for (const [i, slug] of ["zzxxzz2", "zzxxzz3", "zzxxzz4", "zzxxzz5"].entries()) await lost(slug, `JX000003000${i}`)
    const close = (slug: string) => post(`/shipments/${slug}/claim/close`, t.cookie, { kind: "hilang" })
    await refund(t, "telat1", "JX0000030000")
    await refund(t, "telat2", "JX0000030001")
    expect((await claim(t, "zzxxzz2", "hilang")).status).toBe(200)
    expect(await state(t, "zzxxzz2")).toEqual({ hilang: ["paid", "telat1"] })
    expect((await close("zzxxzz3")).status).toBe(200)
    expect(await state(t, "zzxxzz3")).toEqual({ hilang: ["paid", "telat2"] })
    expect((await close("zzxxzz4")).status).toBe(200)
    expect(await state(t, "zzxxzz4")).toEqual({ hilang: ["rejected", null] })
    await refund(t, "telat3", "JX0000030002")
    expect(await state(t, "zzxxzz4")).toEqual({ hilang: ["paid", "telat3"] })
    // A paid claim no longer says that it was given up; the owner's own words stay.
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipment_claims SET status = 'rejected', paid_invoice_id = NULL, note = 'Tidak diklaim. Resi basah' WHERE shipment_slug = 'zzxxzz4'"))
    await refund(t, "telat3", "JX0000030002")
    expect([await claimRow(t, "zzxxzz3", "hilang"), await claimRow(t, "zzxxzz4", "hilang")]).toMatchObject([{ status: "paid", note: null }, { status: "paid", note: "Resi basah" }])
    // Without a refund the window still counts.
    expect(await code(await claim(t, "zzxxzz5", "hilang"))).toEqual({ status: 409, code: "CLAIM_EXPIRED" })
    expect((await rich(t.cookie, "bisa_klaim")).rows.map((r) => r.slug)).toEqual(["zzxxzz5"])
  })

  it("F2: a second refund of the INV pays no second claim, and a refund goes to the claim the owner marked paid first", async () => {
    const t = await tiketGerai("ulasbayar")
    await addInv(t, "wwwwww2", "JX0000022001")
    await put(t, "wwwwww2", "rusak", "approved")
    await put(t, "wwwwww2", "hilang", "draft")
    await refund(t, "ulas1", "JX0000022001")
    await bucket(t.cookie, "bisa_klaim") // closes the draft that was never sent
    await refund(t, "ulas2", "JX0000022001")
    expect(await state(t, "wwwwww2")).toEqual({ rusak: ["paid", "ulas1"], hilang: ["expired", null] })
    for (const [i, other] of ["submitted", "approved"].entries()) {
      const slug = `wwwwww${i + 3}`
      await addInv(t, slug, `JX000002201${i}`)
      await put(t, slug, "rusak", "paid")
      await put(t, slug, "hilang", other, 2)
      await refund(t, `ulas-${slug}`, `JX000002201${i}`)
      expect(await state(t, slug)).toEqual({ rusak: ["paid", `ulas-${slug}`], hilang: [other, null] })
    }
  })

  it("F3: a ticket moves no claim of a settled INV, also when the paid claim is the older one, and no other claim can be opened or paid there", async () => {
    const t = await tiketGerai("ulastiket")
    await addInv(t, "xxxxxx2", "JX0000023001")
    await put(t, "xxxxxx2", "rusak", "approved", 1)
    await put(t, "xxxxxx2", "hilang", "draft", 2)
    await refund(t, "ulas3", "JX0000023001")
    await mirrorOnly(t, "xxxxxx2", "Approved")
    await bucket(t.cookie, "bisa_klaim")
    expect(await state(t, "xxxxxx2")).toEqual({ rusak: ["paid", "ulas3"], hilang: ["expired", null] })
    expect(await claimMoves(t)).toEqual([])
    expect(await code(await claim(t, "xxxxxx2", "isi_kurang"))).toEqual({ status: 409, code: "CLAIM_SETTLED" })
    await addInv(t, "xxxxxx3", "JX0000023002")
    await put(t, "xxxxxx3", "rusak", "paid")
    await put(t, "xxxxxx3", "hilang", "approved")
    expect(await code(await post("/claims/r-xxxxxx3-hilang/status", t.cookie, { status: "paid" }))).toEqual({ status: 409, code: "CLAIM_SETTLED" })
  })
})

describe("Perlu Tindakan: paid without a resi, cancelled after handover (DESK-02, DESK-15)", () => {
  const slugs = async (cookie: string, q: string) => ((await (await appGet(`/shipments?${q}`, cookie)).json()) as { data: { items: Array<{ slug: string }> } }).data.items.map((r) => r.slug)

  it("a paid draft is in the bucket, the badge, Beranda, Semua and search until it is issued or voided; an unpaid one never", async () => {
    const t = await checkoutGerai("lunasdraf")
    const other = await checkoutGerai("lunasdraflain")
    const paid = await readyInv(t)
    const voided = await readyInv(t)
    const unpaid = await readyInv(t)
    for (const s of [paid, voided]) expect((await post(`/shipments/${s}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20000 }, `ld-${s}`)).status).toBe(200)
    const d = await rich(t.cookie, "perlu_tindakan")
    expect(d.rows.map((r) => [r.slug, r.needs]).sort()).toEqual([[paid, "paid_unissued"], [voided, "paid_unissued"]].sort())
    expect([d.counts.perlu_tindakan, await badge(t.cookie), (await beranda(t.cookie)).failed]).toEqual([2, 2, 2])
    expect((await slugs(t.cookie, "tab=semua")).sort()).toEqual([paid, voided].sort())
    expect(await slugs(t.cookie, `tab=semua&q=${paid}`)).toEqual([paid])
    expect(await slugs(t.cookie, `tab=semua&q=${unpaid}`)).toEqual([])
    // The owner's CSV has the row too, with an empty `Resi`.
    const csv = (await (await appGet(`/shipments-export.csv?q=${paid}`, t.cookie)).text()).split("\r\n")
    const resi = csv[0]!.split(",").indexOf("Resi")
    expect(resi).toBeGreaterThan(0)
    expect([csv[1]!.split(",")[0], csv[1]!.split(",")[resi], csv[2]]).toEqual([`INV ${paid.toUpperCase()}`, "", ""])
    expect([(await rich(other.cookie, "perlu_tindakan")).rows, await slugs(other.cookie, `q=${paid}`)]).toEqual([[], []])
    // A Paket Massal batch that is still ready or issuing works through its own rows.
    const batch = (state: string) =>
      runInDurableObject(t.vault, (_i, st) => {
        st.storage.sql.exec("INSERT INTO bulk_import_batches (id, tenant_id, sender_contact_id, source, state, created_by, created_at, updated_at) VALUES ('b1', ?1, 's1', 'manual', ?2, 'u1', 1, 1) ON CONFLICT(id) DO UPDATE SET state = ?2", t.tenantId, state)
        st.storage.sql.exec("UPDATE shipments SET bulk_batch_id = 'b1' WHERE slug = ?", paid)
      })
    for (const [state, n] of [["ready", 1], ["dispatching", 1], ["partially_failed", 2]] as const) {
      await batch(state)
      expect((await rich(t.cookie, "perlu_tindakan")).counts.perlu_tindakan).toBe(n)
    }
    expect((await post(`/shipments/${paid}/dispatch`, t.cookie, {})).status).toBe(200)
    expect((await post(`/shipments/${voided}/payment`, t.cookie, { op: "void_payment", reason: "salah input" }, `lv-${voided}`)).status).toBe(200)
    expect((await rich(t.cookie, "perlu_tindakan")).rows).toEqual([])
    expect(await slugs(t.cookie, "tab=semua")).toEqual([paid])
  })

  it("cancelled by the courier after handover: listed until the parcel is scanned at Meja Retur", async () => {
    const t = await checkoutGerai("batalserah")
    const x = await issued(t)
    await runInDurableObject(t.vault, (_i, st) => recordCustody(st.storage.sql, { slug: x.slug, stage: "handed_to_courier", eventKey: `serah-${x.slug}` }, Date.now()))
    expect((await rich(t.cookie, "perlu_tindakan")).rows).toEqual([])
    await says(t, x.slug, "CANCELED", Date.now() + 60_000)
    expect((await rich(t.cookie, "perlu_tindakan")).rows).toMatchObject([{ slug: x.slug, needs: "cancelled_after_handover" }])
    expect([await badge(t.cookie), (await beranda(t.cookie)).failed]).toEqual([1, 1])
    expect((await post("/returns/intake", t.cookie, { code: x.awb, condition: "baik" })).status).toBe(200)
    expect((await rich(t.cookie, "perlu_tindakan")).rows).toEqual([])
  })
})

it("the packet and the weight appeal carry the goods value, the COD total and the kilograms the order was made with (FACTS-06, PRICE-03)", async () => {
  const t = await checkoutGerai("paketnilai")
  const make = async (quote: Record<string, unknown>) => {
    const slug = await readyInv(t, quote)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    await says(t, slug, "UNDELIVERED", Date.now() + 60_000, "PARCEL LOST")
    const id = ((await (await post(`/shipments/${slug}/claim`, t.cookie, { kind: "hilang" })).json()) as { data: { id: string } }).data.id
    const read = async (cookie: string) => ((await (await appGet(`/claims/${id}/packet`, cookie)).json()) as { data: Record<string, unknown> }).data
    return { slug, packet: await read(t.cookie), read }
  }
  // 1.2 kg in 30×20×15 cm: 1.5 kg by volume, ordered and billed as 2 kg.
  const a = await make({ weightGram: 1200, lengthCm: 30, widthCm: 20, heightCm: 15, declaredValueIdr: 1_500_000 })
  expect(a.packet).toMatchObject({ declared_value_idr: 1_500_000, cod_fee_mode: "none", cod_collection_total_idr: 0, actual_weight_gram: 1200, billable_weight_gram: 2000 })
  // The Kasir reads the same facts: goods value, COD total and weight are no cost or margin.
  expect(await a.read((await addCashier({ ...t, key: "" }, "kasir.paket@contoh.test")).cookie)).toEqual(a.packet)
  const b = await make({ mode: "buyer_bears_fee", codGoodsIdr: 150_000 })
  expect(b.packet).toMatchObject({ cod_fee_mode: "buyer_bears_fee", cod_goods_amount_idr: 150_000 })
  expect(b.packet.cod_collection_total_idr as number).toBeGreaterThan(150_000)
  await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, expected_idr, actual_idr, detail, created_at) VALUES ('adj', 'adj', 'adjustment', ?, 0, 3000, 'Selisih berat', 1)", a.slug))
  expect((await rich(t.cookie, "selisih_berat")).rows).toMatchObject([{ slug: a.slug, actual_weight_gram: 1200, billable_weight_gram: 2000 }])
})

it("Gagal Antar counts the hold time from the first failure and puts the parcel that goes back first on top (FACTS-07)", async () => {
  const t = await tiketGerai("tahan")
  const now = Date.now()
  await addInv(t, "ssssss2", "JX0000012001", "JT")
  await says(t, "ssssss2", "UNDELIVERED", now - 3 * DAY, "ALAMAT TIDAK LENGKAP")
  await says(t, "ssssss2", "UNDELIVERED", now - DAY, "PENERIMA TIDAK DI TEMPAT")
  await addInv(t, "ssssss3", "ID0000012002", "iDexpress")
  await says(t, "ssssss3", "UNDELIVERED", now - 3 * DAY)
  await addInv(t, "ssssss4", "SPX0000012003", "spx")
  await says(t, "ssssss4", "UNDELIVERED", now - 9 * DAY)
  await addInv(t, "ssssss5", "JX0000012004", "JT")
  await says(t, "ssssss5", "UNDELIVERED", now - 20 * DAY)
  await addInv(t, "ssssss6", "JX0000012005", "JT")
  await says(t, "ssssss6", "UNDELIVERED", now - 2 * DAY, "PARCEL LOST")
  const d = await rich(t.cookie, "gagal_antar")
  expect(d.counts.gagal_antar).toBe(4)
  expect(d.rows.map((r) => [r.slug, r.hold!.until])).toEqual([["ssssss5", now - 13 * DAY], ["ssssss3", now + 3 * DAY], ["ssssss2", now + 4 * DAY], ["ssssss4", null]])
  expect(d.rows[0]!.hold!.label).toBe("Mungkin sudah diproses retur")
  expect(d.rows[1]!.hold!.label).toMatch(/^Perkiraan batas instruksi: \d{1,2} \S+$/)
})

describe("Perlu Tindakan holds what the courier cancelled until our own cancel finishes it (ORDER-13)", () => {
  type T = Awaited<ReturnType<typeof checkoutGerai>>
  const dispatched = async (t: T, quote: Record<string, unknown> = {}) => {
    const slug = await readyInv(t, quote)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    return { slug, order: [...mockCreated.values()].find((o) => o.destinationMark === slug.toUpperCase())! }
  }
  const byCourier = (o: { status: string; statusCategory: string; courierCanceledBeforePickup?: boolean; courier: string; history: unknown[] }) =>
    Object.assign(o, { status: "CANCELED", statusCategory: "CANCELED", courierCanceledBeforePickup: true, history: [...o.history, { date: jakarta(Date.now()), desc: "Paket: CANCELED", code: "CANCELED" }] })
  const jakarta = (at: number) => new Date(at + 7 * 3600_000).toISOString().replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}).*$/, "$3-$2-$1 $4")
  const slugs = async (cookie: string) => (await list(cookie, "perlu_tindakan")).rows.map((r) => r.slug)
  const detailOf = async (cookie: string, slug: string) => ((await (await appGet(`/shipments/${slug}`, cookie)).json()) as { data: { courier_cancelled: boolean; cancel_refused: boolean; shipment: Record<string, unknown> } }).data
  const actions = async (cookie: string) => ((await (await appGet("/dashboard", cookie)).json()) as { data: { data: { actions: { failed: number } } } }).data.data.actions.failed

  it("enters by poll, is counted on Beranda and the tab badge, leaves after a successful cancel", async () => {
    const t = await checkoutGerai("kurirbatalpoll")
    const other = await checkoutGerai("kurirbatallain")
    const { slug, order } = await dispatched(t)
    const cod = await dispatched(t, { mode: "sender_bears_fee", codGoodsIdr: 150000 })
    await dispatched(t) // still waiting for its pickup
    expect(await slugs(t.cookie)).toEqual([])
    byCourier(order)
    byCourier(cod.order)
    await t.vault.pollStatus(t.tenantId)
    const rows = (await list(t.cookie, "perlu_tindakan")).rows as Array<Row & { courier_cancelled: boolean; cod: boolean }>
    expect(rows.map((r) => [r.slug, r.courier_cancelled, r.cod]).sort()).toEqual([[slug, true, false], [cod.slug, true, true]].sort())
    expect(await actions(t.cookie)).toBe(2)
    expect(((await (await appGet("/shipments?tab=kendala", t.cookie)).json()) as { data: { counts: Record<string, number> } }).data.counts.kendala).toBe(2)
    // Another gerai sees neither the row nor the count.
    expect(await slugs(other.cookie)).toEqual([])
    expect(await actions(other.cookie)).toBe(0)
    // A Kasir gets the row and the count without any amount.
    const k = await appUser("kasir.kurirbatal@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const raw = await (await appGet("/exceptions?bucket=perlu_tindakan", k.cookie)).text()
    expect(raw).toContain(slug)
    expect(raw).not.toMatch(/saldo|balance|adjustment_idr/i)
    expect(await actions(k.cookie)).toBe(2)
    // Nothing was deleted by itself; our cancel finishes it.
    expect(mockSeller.deleteCalls).toBe(0)
    expect((await post(`/shipments/${slug}/cancel`, k.cookie, { reason: "kurir membatalkan" })).status).toBe(200)
    expect(await slugs(t.cookie)).toEqual([cod.slug])
    expect(await actions(t.cookie)).toBe(1)
  })

  it("enters by webhook; NOT_DELETED is final and only leaves a ticket; a refusal before the courier cancelled hides nothing", async () => {
    const t = await checkoutGerai("kurirbatalhook")
    const { slug, order } = await dispatched(t)
    const { url } = await configureWebhook(t.cookie)
    // Refused while the order was still active: it stays issued and is no work item.
    mockFaults.deleteOrder = "skipped"
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "terlalu cepat" })).status).toBe(409)
    expect(await slugs(t.cookie)).toEqual([])
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE dispatch_journal SET created_at = created_at - 600000 WHERE slug = ? AND op = 'cancel_order'", slug))
    await deliver(url, { cnote_no: order.cnote_no, order_id: order.ORDER_ID, courier: "JT", status_category: "CANCELLED" })
    await runInDurableObject(t.vault, async (i, s) => {
      for (const r of s.storage.sql.exec<{ event_key: string }>("SELECT event_key FROM webhook_inbox WHERE state = 'received'").toArray()) await i.applyWebhook(t.tenantId, r.event_key)
    })
    expect(await slugs(t.cookie)).toEqual([slug])
    expect((await detailOf(t.cookie, slug)).cancel_refused).toBe(false)
    // The courier canceled it, but not before pickup: Mengantar skips the delete.
    Object.assign(order, { status: "CANCELED", statusCategory: "CANCELED" })
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "kurir membatalkan" })).status).toBe(409)
    expect(await slugs(t.cookie)).toEqual([])
    const d = await detailOf(t.cookie, slug)
    expect(d).toMatchObject({ cancel_refused: true, shipment: { dispatch_state: "issued", status: "cancelled" } })
    expect(JSON.stringify(d)).not.toContain("NOT_DELETED")
  })

  it("a refusal stays final when the courier repeats its cancellation, and no other bucket asks for the cancel again", async () => {
    const t = await checkoutGerai("kurirbatalulang")
    const { slug, order } = await dispatched(t)
    // An open weight difference puts the same INV under Selisih Berat too.
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, actual_idr, created_at) VALUES ('d-ulang', 'm-ulang', 'adjustment', ?, 3000, ?)", slug, Date.now()))
    const reported = (n: number, eventAt: number) =>
      runInDurableObject(t.vault, (_i, s) => recordProviderObservation(s.storage.sql, { slug, eventKey: `wh:batal-${n}`, source: "webhook", rawCategory: "CANCELED", mapped: "cancelled", eventAt, eventAtText: null }, Date.now()))
    const asked = async () => (await list(t.cookie, "selisih_berat")).rows.map((r) => (r as Row & { courier_cancelled: boolean }).courier_cancelled)
    await reported(1, Date.now())
    expect(await slugs(t.cookie)).toEqual([slug])
    expect(await asked()).toEqual([true])
    // Not cancelled before pickup: Mengantar skips the delete.
    Object.assign(order, { status: "CANCELED", statusCategory: "CANCELED" })
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "kurir membatalkan" })).status).toBe(409)
    expect(await slugs(t.cookie)).toEqual([])
    expect(await asked()).toEqual([false])
    // Mengantar may send one status more than once, with a new send time.
    await reported(2, Date.now() + 5 * 60_000)
    expect(await slugs(t.cookie)).toEqual([])
    expect(await asked()).toEqual([false])
    expect(await detailOf(t.cookie, slug)).toMatchObject({ courier_cancelled: false, cancel_refused: true })
  })

  it("asks for no cancel the server refuses once the parcel was handed over", async () => {
    const t = await checkoutGerai("kurirbatalserah")
    const { slug, order } = await dispatched(t)
    byCourier(order)
    await t.vault.pollStatus(t.tenantId)
    expect(await slugs(t.cookie)).toEqual([slug])
    expect(await detailOf(t.cookie, slug)).toMatchObject({ courier_cancelled: true, cancel_refused: false })
    await runInDurableObject(t.vault, (_i, s) => recordCustody(s.storage.sql, { slug, stage: "handed_to_courier", eventKey: `serah-${slug}` }, Date.now()))
    // It stays listed until the gerai has it back, with another next step (DESK-15).
    expect((await list(t.cookie, "perlu_tindakan")).rows).toMatchObject([{ slug, needs: "cancelled_after_handover", courier_cancelled: false }])
    expect(await detailOf(t.cookie, slug)).toMatchObject({ courier_cancelled: false, cancel_refused: false, shipment: { dispatch_state: "issued", status: "cancelled" } })
    const refused = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "kurir membatalkan" })
    expect([refused.status, ((await refused.json()) as { error: { code: string } }).error.code]).toEqual([409, "CANNOT_CANCEL"])
    expect(mockSeller.deleteCalls).toBe(0)
  })
})
