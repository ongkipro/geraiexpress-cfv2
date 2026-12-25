// TASK-405 Kendala & Klaim (spec 04 §3): five buckets classify correctly; per-courier deadlines are frozen on the
// claim; expired windows refuse; lifecycle draft → submitted → approved → paid (also via a `typeRefund` sync);
// conflicts take an owner note; Kasir cannot record outcomes.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockInvoices, mockSeedTicket, mockSeller, mockTickets, resetMock } from "../../src/mengantar/mock"
import { recordCustody, recordProviderObservation } from "../../src/do/gerai-vault/status"
import { appUser } from "../onboarding/helpers"
import { addCashier, addInv, bell, claimOf, MSG, rewind, tiketGerai } from "../tickets/helpers"
import { appGet, configureWebhook, deliver } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Row = { slug: string; band: string | null; claim_kind: string | null; deadline_at: number | null; countdown: { label: string; expired: boolean } | null; claim: { id: string; status: string } | null; adjustment_idr: number | null }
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
    await observe(t, lion, "delivered", at("2026-10-01T00:00:00"))
    await observe(t, rts, "rts_in_transit", at("2026-09-20T10:00:00"))
    await t.vault.financeSync(t.tenantId, "cron")
    const appeals = async (cookie: string, bucket = "selisih_berat") => Object.fromEntries(((await list(cookie, bucket)).rows as Array<Row & { weight_appeal: unknown }>).map((r) => [r.slug, r.weight_appeal]))
    const got = await appeals(t.cookie)
    expect(got[jne]).toMatchObject({ state: "dated", deadline: "2026-09-10" })
    expect(got[lion]).toMatchObject({ state: "dated", deadline: "2026-11-05" })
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
    await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("UPDATE shipment_claims SET deadline_at = ? WHERE id = ?", Date.now() - 1, c.id))
    await t.vault.pollStatus(t.tenantId, Date.now())
    const st = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ status: string }>("SELECT status FROM shipment_claims WHERE id = ?", c.id).one().status)
    expect(st).toBe("expired")
    // Conflict: handback recorded, then provider says delivered.
    const x = await issued(t)
    await observe(t, x.slug, "rts_in_transit", Date.now() + 60_000)
    await post("/returns/intake", t.cookie, { code: x.awb, condition: "baik" })
    await observe(t, x.slug, "delivered", Date.now() + 120_000)
    expect((await list(t.cookie, "bertentangan")).rows.map((r) => r.slug)).toEqual([x.slug])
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
    const deadline = Date.now() + 1000
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE shipment_claims SET deadline_at = ? WHERE id = ?", deadline, c.id)
      st.storage.sql.exec("DELETE FROM vault_timers WHERE name = 'status_poll'")
      st.storage.sql.exec("UPDATE vault_timers SET due_at = ? WHERE name = 'claim_expiry'", deadline)
    })
    await t.vault.runTimers(deadline + 1)
    expect(await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ s: string }>("SELECT status AS s FROM shipment_claims WHERE id = ?", c.id).one().s)).toBe("expired")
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

  it("is not shown once the parcel was handed over, and its detail asks for no cancel the server refuses", async () => {
    const t = await checkoutGerai("kurirbatalserah")
    const { slug, order } = await dispatched(t)
    byCourier(order)
    await t.vault.pollStatus(t.tenantId)
    expect(await slugs(t.cookie)).toEqual([slug])
    expect(await detailOf(t.cookie, slug)).toMatchObject({ courier_cancelled: true, cancel_refused: false })
    await runInDurableObject(t.vault, (_i, s) => recordCustody(s.storage.sql, { slug, stage: "handed_to_courier", eventKey: `serah-${slug}` }, Date.now()))
    expect(await slugs(t.cookie)).toEqual([])
    expect(await detailOf(t.cookie, slug)).toMatchObject({ courier_cancelled: false, cancel_refused: false, shipment: { dispatch_state: "issued", status: "cancelled" } })
    const refused = await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "kurir membatalkan" })
    expect([refused.status, ((await refused.json()) as { error: { code: string } }).error.code]).toEqual([409, "CANNOT_CANCEL"])
    expect(mockSeller.deleteCalls).toBe(0)
  })
})
