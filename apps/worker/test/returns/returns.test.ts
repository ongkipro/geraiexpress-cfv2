// TASK-404 Meja Retur (spec 04 §2, ADR-0005): intake → custody `rts_at_gerai` + audited true-sender reveal → hashed
// 4-digit code → handback by code (5 wrong lock) or owner ID override → `rts_returned_to_sender`; contradictions
// (provider `delivered` while the parcel is at the gerai) surface as `Status Bertentangan` without undoing custody.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { mapMengantarCategory } from "@gx/domain/status"
import { hostCache } from "../../src/host/lookup"
import { mockAddresses, mockCreated, mockFaults, mockLog, mockScan, resetMock } from "../../src/mengantar/mock"
import { recordProviderObservation } from "../../src/do/gerai-vault/status"
import { appUser } from "../onboarding/helpers"
import { addCashier } from "../tickets/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

async function inReturn(t: Awaited<ReturnType<typeof checkoutGerai>>, quote: Record<string, unknown> = {}) {
  const slug = await readyInv(t, quote)
  await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `rt-${slug}`)
  const awb = ((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { awb: string } }).data.awb
  await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `rts-${slug}`, source: "poll", rawCategory: "RETURN", mapped: "rts_in_transit", eventAt: Date.now() + 60_000, eventAtText: null }, Date.now()))
  return { slug, awb }
}
const state = (t: Awaited<ReturnType<typeof checkoutGerai>>, slug: string) => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ status: string; custody_stage: string; conflict: number | null }>("SELECT status, custody_stage, provider_status_conflict_at AS conflict FROM shipments WHERE slug = ?", slug).one())

describe("Meja Retur", () => {
  it("intake → reveal audited → code hashed → wrong code 400 → right code → returned to sender", async () => {
    const t = await checkoutGerai("retursatu")
    const { slug, awb } = await inReturn(t)
    const bad = await post("/returns/intake", t.cookie, { code: awb, condition: "penyok_rusak" })
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("PHOTO_REQUIRED")
    const ok = ((await (await post("/returns/intake", t.cookie, { code: awb, condition: "baik" })).json()) as { data: { slug: string; sender: { name: string; phone: string } } }).data
    expect(ok).toMatchObject({ slug, sender: { name: "Ibu Siti", phone: "081234567890" } })
    expect(await state(t, slug)).toMatchObject({ status: "rts_at_gerai", custody_stage: "rts_at_gerai" })
    expect((await post("/returns/intake", t.cookie, { code: awb, condition: "baik" })).status).toBe(409)
    const audits = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ action: string }>("SELECT action FROM audit_logs WHERE action IN ('true_sender_reveal','return.intake')").toArray().map((a) => a.action))
    expect(audits.sort()).toEqual(["return.intake", "true_sender_reveal"])
    expect(((await (await post(`/returns/${slug}/handback`, t.cookie, { code: "1234" })).json()) as { error: { code: string } }).error.code).toBe("NO_CODE")
    const code = ((await (await post(`/returns/${slug}/code`, t.cookie, {})).json()) as { data: { code: string } }).data.code
    expect(code).toMatch(/^\d{4}$/)
    const stored = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ code_hash: string }>("SELECT code_hash FROM return_intakes WHERE slug = ?", slug).one().code_hash)
    expect(stored).toMatch(/^[0-9a-f]{64}$/)
    expect(stored).not.toContain(code)
    const wrong = code === "0000" ? "1111" : "0000"
    expect((await post(`/returns/${slug}/handback`, t.cookie, { code: wrong })).status).toBe(400)
    expect((await post(`/returns/${slug}/handback`, t.cookie, { code })).status).toBe(200)
    expect(await state(t, slug)).toMatchObject({ status: "rts_returned_to_sender", custody_stage: "rts_returned_to_sender" })
    // Code is single use.
    expect((await post(`/returns/${slug}/handback`, t.cookie, { code })).status).toBe(409)
  })

  it("the desk names sender and recipient; a masked parcel shows only its printed sender", async () => {
    const t = await checkoutGerai("returnama")
    const plain = await inReturn(t)
    const masked = await inReturn(t)
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE shipments SET mask_preset = 'dropship_toko', mask_snapshot_json = ? WHERE slug = ?", JSON.stringify({ sender: { name: "TOKO HIJAB NISA" } }), masked.slug))
    type Desk = { data: { open: Array<Record<string, unknown>>; incoming: Array<Record<string, unknown>> } }
    const desk = async () => ((await (await appGet("/returns", t.cookie)).json()) as Desk).data
    const before = await desk()
    expect(before.incoming.find((r) => r.slug === plain.slug)).toMatchObject({ sender: "Ibu Siti", recipient: "Rina Kartika" })
    expect(before.incoming.find((r) => r.slug === masked.slug)).toMatchObject({ sender: "TOKO HIJAB NISA", sender_brand: null, recipient: "Rina Kartika" })
    await post("/returns/intake", t.cookie, { code: masked.awb, condition: "baik" })
    const row = (await desk()).open.find((r) => r.slug === masked.slug)
    expect(row).toMatchObject({ sender: "TOKO HIJAB NISA", recipient: "Rina Kartika" })
    expect(JSON.stringify(row)).not.toContain("Siti")
  })

  it("a return that ends with category RTS can be closed as received elsewhere; one still under way, or moving again, cannot", async () => {
    const t = await checkoutGerai("returakhir")
    const { slug } = await inReturn(t)
    const sql = <R>(fn: (s: SqlStorage) => R) => runInDurableObject(t.vault, (_i, st) => fn(st.storage.sql))
    await sql((s) => void s.exec("UPDATE shipments SET courier_code = 'spx' WHERE slug = ?", slug))
    const scan = (category: string, at: number) => sql((s) => void recordProviderObservation(s, { slug, eventKey: `${category}-${at}`, source: "webhook", rawCategory: category, mapped: mapMengantarCategory(category), eventAt: at, eventAtText: null }, Date.now()))
    const incoming = async () => ((await (await appGet("/returns", t.cookie)).json()) as { data: { incoming: Array<{ slug: string; status: string; finished: boolean }> } }).data.incoming
    const kasir = await addCashier({ ...t, key: "" }, "kasir.returakhir@contoh.test")
    const detail = async () => Promise.all([t.cookie, kasir.cookie].map(async (cookie) => ((await (await appGet(`/shipments/${slug}`, cookie)).json()) as { data: { return_finished: boolean } }).data.return_finished))
    const close = () => post(`/returns/${slug}/elsewhere`, t.cookie, { reason: "Diterima gudang toko pengirim" })
    await sql((s) => void s.exec("DELETE FROM shipment_events WHERE slug = ? AND source != 'local'", slug))
    await scan("RETURN IN PROGRESS", Date.now() + 60_000)
    expect(await incoming()).toMatchObject([{ slug, status: "rts_in_transit", finished: false }])
    expect(await detail()).toEqual([false, false])
    expect((await close()).status).toBe(409)
    await scan("RTS", Date.now() + 120_000)
    expect(await incoming()).toMatchObject([{ slug, status: "rts_in_transit", finished: true }])
    expect(await detail()).toEqual([true, true])
    // The courier has it under way again: that end no longer stands.
    await scan("SHIPMENT RETURN", Date.now() + 180_000)
    expect(await incoming()).toMatchObject([{ slug, status: "rts_in_transit", finished: false }])
    expect(await detail()).toEqual([false, false])
    expect((await close()).status).toBe(409)
    await scan("RTS", Date.now() + 240_000)
    await scan("IN WAREHOUSE", Date.now() + 300_000) // names no status, so it takes nothing back
    expect(await incoming()).toMatchObject([{ slug, finished: true }])
    expect((await close()).status).toBe(200)
    expect(await incoming()).toEqual([])
  })

  it("five wrong codes lock; a Kasir cannot use the ID override; the owner can with a reason", async () => {
    const t = await checkoutGerai("returkunci")
    const { slug, awb } = await inReturn(t)
    await post("/returns/intake", t.cookie, { code: awb, condition: "baik" })
    const code = ((await (await post(`/returns/${slug}/code`, t.cookie, {})).json()) as { data: { code: string } }).data.code
    const wrong = code === "0000" ? "1111" : "0000"
    let last = 0
    for (let i = 0; i < 5; i++) last = (await post(`/returns/${slug}/handback`, t.cookie, { code: wrong })).status
    expect(last).toBe(429)
    expect((await post(`/returns/${slug}/handback`, t.cookie, { code })).status).toBe(429)
    const k = await appUser("kasir.retur@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect(((await (await post(`/returns/${slug}/handback`, k.cookie, { override: { reason: "KTP dicek" } })).json()) as { error: { code: string } }).error.code).toBe("OWNER_ONLY")
    expect((await post(`/returns/${slug}/handback`, t.cookie, { override: { reason: "x" } })).status).toBe(422)
    expect((await post(`/returns/${slug}/handback`, t.cookie, { override: { reason: "KTP pengirim dicek, sesuai nama" } })).status).toBe(200)
    expect((await state(t, slug)).custody_stage).toBe("rts_returned_to_sender")
  })

  it("custody contradictions: provider `delivered` after intake → Status Bertentangan; custody never undone; not-sent INV refused", async () => {
    const t = await checkoutGerai("returkonflik")
    const { slug, awb } = await inReturn(t)
    await post("/returns/intake", t.cookie, { code: awb, condition: "baik" })
    await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `del-${slug}`, source: "webhook", rawCategory: "DELIVERED", mapped: "delivered", eventAt: Date.now() + 120_000, eventAtText: null }, Date.now()))
    const s = await state(t, slug)
    expect(s).toMatchObject({ status: "rts_at_gerai", custody_stage: "rts_at_gerai" })
    expect(s.conflict).not.toBeNull()
    const kendala = ((await (await appGet("/shipments?tab=kendala", t.cookie)).json()) as { data: { items: Array<{ slug: string }> } }).data.items
    expect(kendala.map((x) => x.slug)).toContain(slug)
    const desk = ((await (await appGet("/returns", t.cookie)).json()) as { data: { open: Array<{ slug: string; conflict: number }> } }).data.open
    expect(desk.find((x) => x.slug === slug)?.conflict).toBe(1)
    // A ready-for-pickup INV never left the outlet: not a return.
    const fresh = await readyInv(t)
    await post(`/shipments/${fresh}/payment`, t.cookie, { method: "qris" }, `rt2-${fresh}`)
    await post(`/shipments/${fresh}/dispatch`, t.cookie, {})
    expect(((await (await post("/returns/intake", t.cookie, { code: fresh, condition: "baik" })).json()) as { error: { code: string } }).error.code).toBe("NOT_SENT")
  })

  it("a COD refusal counts once whichever comes first, the Meja Retur scan or Mengantar's return", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("returcod")
    const rts = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT cod_rts_count AS n FROM recipient_contacts WHERE id = ?", t.recipient).one().n)
    const issue = async () => {
      const slug = await readyInv(t, { mode: "buyer_bears_fee", codGoodsIdr: 100_000 })
      const awb = ((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { awb: string } }).data.awb
      return { slug, awb, order: [...mockCreated.values()].find((o) => o.cnote_no === awb)! }
    }
    const scan = (awb: string) => post("/returns/intake", t.cookie, { code: awb, condition: "baik" })
    // Scan first: the parcel was only in transit for Mengantar.
    const a = await issue()
    Object.assign(a.order, { status: "ON DELIVERY", history: [mockScan("JT", "ON DELIVERY", "15-11-2026 10:00")] })
    await t.vault.syncShipmentStatus(t.tenantId, a.slug)
    expect((await scan(a.awb)).status).toBe(200)
    expect(await rts()).toBe(1)
    Object.assign(a.order, { status: "RTS", history: [...a.order.history, mockScan("JT", "RTS", "16-11-2026 10:00")] })
    await t.vault.syncShipmentStatus(t.tenantId, a.slug)
    expect(await rts()).toBe(1)
    // Mengantar first, then the scan.
    const b = await issue()
    Object.assign(b.order, { status: "RTS", history: [mockScan("JT", "RTS", "16-11-2026 10:00")] })
    await t.vault.syncShipmentStatus(t.tenantId, b.slug)
    expect(await rts()).toBe(2)
    expect((await scan(b.awb)).status).toBe(200)
    expect(await rts()).toBe(2)
  })

  it("the desk says which tickets exist and whether it is COD, and a damaged return raises claim_waiting", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("returrusak")
    const good = await inReturn(t)
    const bad = await inReturn(t)
    const cod = await inReturn(t)
    const photo = crypto.randomUUID()
    await runInDurableObject(t.vault, (_i, st) => {
      const sql = st.storage.sql
      sql.exec("UPDATE shipments SET cod_fee_mode = 'buyer_bears_fee' WHERE slug = ?", cod.slug)
      sql.exec("INSERT INTO media_objects (id, tenant_id, purpose, r2_key, content_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, 'return_photo', ?, 'image/jpeg', 10, 'x', ?)", photo, t.tenantId, `t/${t.tenantId}/return_photo/${photo}`, Date.now())
      sql.exec("INSERT INTO mengantar_tickets (ticket_id, type, tracking_id, shipment_slug, status, claim_result, updated_at, mirrored_at) VALUES ('TR0000001', 'rts', ?, ?, 'Pending', 'Checking', 1, 1)", cod.awb, cod.slug)
    })
    const waiting = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ kind: string }>("SELECT kind FROM notifications ORDER BY kind").toArray().map((x) => x.kind))
    expect((await post("/returns/intake", t.cookie, { code: good.awb, condition: "baik" })).status).toBe(200)
    expect(await waiting()).toEqual(["return_waiting"])
    for (const r of [bad, cod]) expect((await post("/returns/intake", t.cookie, { code: r.awb, condition: "penyok_rusak", photoId: photo })).status).toBe(200)
    expect(await waiting()).toEqual(["claim_waiting", "return_waiting"])
    const open = ((await (await appGet("/returns", t.cookie)).json()) as { data: { open: Array<{ slug: string; cod: number; tickets: unknown[] }> } }).data.open
    const by = Object.fromEntries(open.map((r) => [r.slug, { cod: r.cod, tickets: r.tickets }]))
    expect(by).toEqual({
      [good.slug]: { cod: 0, tickets: [] },
      [bad.slug]: { cod: 0, tickets: [] },
      [cod.slug]: { cod: 1, tickets: [{ ticketId: "TR0000001", type: "rts", status: "Pending" }] },
    })
  })
  const photoOf = (t: Awaited<ReturnType<typeof checkoutGerai>>) => {
    const id = crypto.randomUUID()
    const key = `t/${t.tenantId}/return_photo/${id}`
    return runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("INSERT INTO media_objects (id, tenant_id, purpose, r2_key, content_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, 'return_photo', ?, 'image/jpeg', 10, 'x', ?)", id, t.tenantId, key, Date.now())
      return { id, key }
    })
  }
  const errorOf = async (r: Response) => ({ status: r.status, ...((await r.json()) as { error: { code: string; message: string } }).error })

  it("DESK-14: a finished return of another address leaves the list, by the owner with a reason; a later scan is still accepted", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("returditutup")
    const other = await checkoutGerai("returtetangga")
    const { slug, awb } = await inReturn(t)
    const k = await appUser("kasir.desk14@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const REASON = "Diterima gudang toko pengirim"
    const close = async (reason: unknown = REASON, cookie = t.cookie) => {
      const r = await post(`/returns/${slug}/elsewhere`, cookie, { reason })
      return { status: r.status, code: ((await r.json()) as { error?: { code: string } }).error?.code ?? null }
    }
    const incoming = async () => ((await (await appGet("/returns", t.cookie)).json()) as { data: { incoming: Array<{ slug: string }>; incomingPage: { total: number } } }).data
    // Still on its way: only the courier can end it.
    expect(await close()).toEqual({ status: 409, code: "RETURN_NOT_FINISHED" })
    await runInDurableObject(t.vault, (_i, st) => void recordProviderObservation(st.storage.sql, { slug, eventKey: "selesai", source: "webhook", rawCategory: "RETURNED", mapped: "provider_returned", eventAt: Date.now() + 120_000, eventAtText: null }, Date.now()))
    expect((await close(REASON, k.cookie)).status).toBe(403)
    expect(await t.vault.returnsOp(t.tenantId, { userId: k.id, role: "cashier" }, { op: "elsewhere", slug, reason: REASON })).toMatchObject({ ok: false, error: { status: 403, code: "OWNER_ONLY" } })
    expect(await close(REASON, other.cookie)).toEqual({ status: 404, code: "NOT_FOUND" })
    expect(await close(" ab c ")).toEqual({ status: 422, code: "REASON_REQUIRED" })
    const facts = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("SELECT status, custody_stage, provider_status, (SELECT COUNT(*) FROM shipment_claims) AS claims, (SELECT COUNT(*) FROM return_intakes) AS intakes FROM shipments WHERE slug = ?", slug).one())
    const before = await facts()
    expect((await incoming()).incomingPage.total).toBe(1)
    expect((await close()).status).toBe(200)
    expect(await close()).toEqual({ status: 409, code: "ALREADY_CLOSED" })
    expect(await incoming()).toMatchObject({ incoming: [], incomingPage: { total: 0 } })
    expect(await facts()).toEqual(before)
    const audits = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ m: string }>("SELECT metadata_json AS m FROM audit_logs WHERE action = 'return.closed_elsewhere'").toArray().map((x) => JSON.parse(x.m) as unknown))
    expect(audits).toEqual([{ slug, reason: REASON }])
    // It came to the gerai after all.
    expect((await post("/returns/intake", t.cookie, { code: awb, condition: "baik" })).status).toBe(200)
    expect(await state(t, slug)).toMatchObject({ status: "rts_at_gerai" })
    expect(await close()).toEqual({ status: 409, code: "ALREADY_INTAKEN" })
  })

  it("DESK-01: the condition can be corrected until handback: photo rule, audit row, claim notice and claim guard", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("returubah")
    const { slug, awb } = await inReturn(t)
    const change = (b: Record<string, unknown>, who = t.cookie) => post(`/returns/${slug}/condition`, who, b)
    expect(await errorOf(await change({ condition: "terbuka" }))).toMatchObject({ status: 404, code: "NOT_INTAKEN" })
    await post("/returns/intake", t.cookie, { code: awb, condition: "baik", note: "utuh" })
    expect(await errorOf(await change({ condition: "bagus" }))).toMatchObject({ status: 422, code: "INVALID_CONDITION" })
    expect(await errorOf(await change({ condition: "penyok_rusak" }))).toMatchObject({ status: 422, code: "PHOTO_REQUIRED" })
    const row = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ condition: string; note: string | null; photo: string | null; claim: number }>("SELECT condition, note, photo_r2_key AS photo, claim_offered AS claim FROM return_intakes WHERE slug = ?", slug).one())
    expect(await row()).toEqual({ condition: "baik", note: "utuh", photo: null, claim: 0 })
    const claimNotice = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("SELECT 1 FROM notifications WHERE kind = 'claim_waiting'").toArray().length)
    expect(await claimNotice()).toBe(0)
    const photo = await photoOf(t)
    // A Kasir may correct it, as at intake.
    const k = await appUser("kasir.kondisi@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect((await change({ condition: "penyok_rusak", note: "sudut penyok", photoId: photo.id }, k.cookie)).status).toBe(200)
    expect(await row()).toEqual({ condition: "penyok_rusak", note: "sudut penyok", photo: photo.key, claim: 1 })
    expect(await claimNotice()).toBe(1)
    // Back to Baik before any claim: the notice goes too. The photo taken stays, so no second one is asked for.
    expect((await change({ condition: "baik", note: "" })).status).toBe(200)
    expect(await row()).toEqual({ condition: "baik", note: null, photo: photo.key, claim: 0 })
    expect(await claimNotice()).toBe(0)
    expect((await change({ condition: "terbuka" })).status).toBe(200)
    const audits = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ m: string }>("SELECT metadata_json AS m FROM audit_logs WHERE action = 'return.condition_changed' ORDER BY rowid").toArray().map((a) => JSON.parse(a.m) as unknown))
    expect(audits).toEqual([{ slug, from: "baik", to: "penyok_rusak" }, { slug, from: "penyok_rusak", to: "baik" }, { slug, from: "baik", to: "terbuka" }])
    // Another gerai cannot reach it.
    const other = await checkoutGerai("returubahlain")
    expect((await change({ condition: "terbuka" }, other.cookie)).status).toBe(404)
    // Once a claim exists it stays claimable; another damaged condition is still allowed.
    expect((await post(`/shipments/${slug}/claim`, t.cookie, { kind: "rusak" })).status).toBe(200)
    expect(await errorOf(await change({ condition: "baik" }))).toEqual({ status: 409, code: "CLAIM_EXISTS", message: "Klaim untuk kiriman ini sudah dibuat, jadi kondisi tidak bisa diubah menjadi Baik.", field_errors: {} })
    expect((await change({ condition: "penyok_rusak" })).status).toBe(200)
    // After the parcel is handed back nothing changes any more.
    expect((await post(`/returns/${slug}/handback`, t.cookie, { override: { reason: "KTP pengirim dicek" } })).status).toBe(200)
    expect(await errorOf(await change({ condition: "terbuka" }))).toMatchObject({ status: 409, code: "ALREADY_RETURNED" })
    expect((await row()).condition).toBe("penyok_rusak")
  })

  it("PRD-05: days after the handback the INV still says condition, note, photo and how it was handed back, without key, hash or salt", async () => {
    const t = await checkoutGerai("returbukti")
    const { slug, awb } = await inReturn(t)
    type Detail = { data: { return_intake: Record<string, unknown> | null } }
    const detail = async () => (await appGet(`/shipments/${slug}`, t.cookie)).text()
    expect((JSON.parse(await detail()) as Detail).data.return_intake).toBeNull()
    const photo = await photoOf(t)
    await env.BUCKET.put(photo.key, new Uint8Array([0xff, 0xd8, 0xff]), { httpMetadata: { contentType: "image/jpeg" } })
    await post("/returns/intake", t.cookie, { code: awb, condition: "terbuka", note: "lakban lepas", photoId: photo.id })
    await post(`/returns/${slug}/code`, t.cookie, {})
    const open = await detail()
    expect(open).not.toMatch(/r2_key|code_hash|code_salt|return_photo/)
    const list = await (await appGet("/returns", t.cookie)).text()
    expect(list).toContain('"has_photo":true')
    expect(list).not.toMatch(/r2_key|code_hash|code_salt|return_photo/)
    await post(`/returns/${slug}/handback`, t.cookie, { override: { reason: "KTP pengirim dicek" } })
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE return_intakes SET intake_at = intake_at - ?1, handback_at = handback_at - ?1", 8 * 86_400_000))
    const text = await detail()
    expect((JSON.parse(text) as Detail).data.return_intake).toEqual({ condition: "terbuka", note: "lakban lepas", intake_at: expect.any(Number), has_photo: true, handback_at: expect.any(Number), handback_method: "id_override", handback_reason: "KTP pengirim dicek" })
    expect(text).not.toMatch(/r2_key|code_hash|code_salt|return_photo/)
    const img = await appGet(`/returns/${slug}/foto`, t.cookie)
    expect(img.headers.get("content-type")).toBe("image/jpeg")
    expect(img.headers.get("cache-control")).toBe("private, no-store")
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff]))
    const other = await checkoutGerai("returbuktilain")
    expect((await appGet(`/returns/${slug}/foto`, other.cookie)).status).toBe(404)
  })

  it("DESK-10: 51 returns under way: the true total, the longest without news first, 20 per page, masked parties masked", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("returbanyak")
    const { slug } = await inReturn(t)
    const id = (i: number) => `aaaaa${"23"[Math.floor(i / 32)]}${"0123456789abcdefghjkmnpqrstvwxyz"[i % 32]}`
    await runInDurableObject(t.vault, (_i, st) => {
      const sql = st.storage.sql
      const cols = sql.exec<{ name: string }>("PRAGMA table_info(shipments)").toArray().map((c) => c.name).filter((c) => !["slug", "awb_number", "last_provider_event_at", "mengantar_order_code", "mengantar_order_item_id"].includes(c)).join(", ")
      for (let i = 0; i < 50; i++) sql.exec(`INSERT INTO shipments (slug, awb_number, last_provider_event_at, ${cols}) SELECT ?, ?, last_provider_event_at + ?, ${cols} FROM shipments WHERE slug = ?`, id(i), `JX${i}`, (i + 1) * 60_000, slug)
      sql.exec("UPDATE shipments SET mask_preset = 'dropship_toko', mask_snapshot_json = ? WHERE slug = ?", JSON.stringify({ sender: { name: "TOKO HIJAB NISA" } }), slug)
    })
    type Desk = { incoming: Array<{ slug: string; sender: string }>; incomingPage: { page: number; pageSize: number; total: number; totalPages: number } }
    const page = async (n: number) => ((await (await appGet(`/returns?page=${n}`, t.cookie)).json()) as { data: Desk }).data
    const one = await page(1)
    expect(one.incomingPage).toEqual({ page: 1, pageSize: 20, total: 51, totalPages: 3 })
    expect(one.incoming).toHaveLength(20)
    expect(one.incoming[0]).toMatchObject({ slug, sender: "TOKO HIJAB NISA" })
    const three = await page(3)
    expect(three.incoming).toHaveLength(11)
    expect(three.incoming.at(-1)!.slug).toBe(id(49))
  })
})

// TARIF-02 (spec 04 §2): Mengantar can send returns to another address. The owner brings them back, and the desk warns
// while a parcel with the old address may still be under way.
describe("separate return address", () => {
  type T = Awaited<ReturnType<typeof checkoutGerai>>
  const DAY = 86_400_000
  const addressOf = (t: T) => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ id: string }>("SELECT mengantar_address_id AS id FROM tenant_outlets WHERE is_default = 1").one().id)
  const setElsewhere = async (t: T, on: boolean) => void (mockAddresses.get(await addressOf(t))!.isReturnDifferentFromPickup = on)
  const off = (cookie: string) => post("/settings/mengantar/return-address/off", cookie, {})
  const banner = async (cookie: string) => ((await (await appGet("/returns/elsewhere", cookie)).json()) as { data: { elsewhere: boolean } }).data.elsewhere
  const notice = async (t: T, now: number) => (await t.vault.returnsNotice(t.tenantId, now)) as { ok: true; value: boolean }
  const audits = (t: T) => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ outcome: string }>("SELECT json_extract(metadata_json, '$.outcome') AS outcome FROM audit_logs WHERE action = 'mengantar.return_address_off'").toArray().map((a) => a.outcome))
  const reads = () => mockLog.filter((l) => l.path === "/address" && l.method === "GET").length
  const puts = () => mockLog.filter((l) => l.method === "PUT")
  const kasirOf = async (t: T, email: string) => {
    const k = await appUser(email)
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    return k.cookie
  }

  it("the owner switches it off with only the flag; a Kasir cannot; another gerai is untouched", async () => {
    const t = await checkoutGerai("returmati")
    const other = await checkoutGerai("returlain")
    await inReturn(t, { serviceCode: "JNE" })
    await inReturn(other, { serviceCode: "JNE" })
    await setElsewhere(t, true)
    await setElsewhere(other, true)
    const kasir = await kasirOf(t, "kasir.returmati@contoh.test")
    expect((await off(kasir)).status).toBe(403)
    expect(puts()).toEqual([])
    expect(await banner(kasir)).toBe(true)
    const r = await off(t.cookie)
    expect(r.status).toBe(200)
    expect(puts()).toEqual([{ path: `/address/${await addressOf(t)}`, method: "PUT", body: { isReturnDifferentFromPickup: false } }])
    expect(await audits(t)).toEqual(["off"])
    expect(mockAddresses.get(await addressOf(other))!.isReturnDifferentFromPickup).toBe(true)
    expect(await audits(other)).toEqual([])
    // Parcels already issued keep the old address: the desk warns for 60 days more, without asking Mengantar.
    const before = reads()
    expect(await banner(kasir)).toBe(true)
    expect(await notice(t, Date.now() + 59 * DAY)).toMatchObject({ value: true })
    expect(reads()).toBe(before)
    expect(await notice(t, Date.now() + 61 * DAY)).toMatchObject({ value: false })
  })

  it("an unknown outcome is read back; what stays unknown is not a success but keeps the warning", async () => {
    const t = await checkoutGerai("returragu")
    await inReturn(t, { serviceCode: "SiCepat" })
    await setElsewhere(t, true)
    mockFaults.addressPut = "timeout_before_apply"
    const failed = await off(t.cookie)
    expect(failed.status).toBe(502)
    expect(((await failed.json()) as { error: { message: string } }).error.message).toBe("Belum bisa diubah. Coba lagi.")
    expect(await audits(t)).toEqual([])
    mockFaults.addressPut = "timeout_after_apply"
    mockFaults.addressList = "timeout"
    expect((await off(t.cookie)).status).toBe(502)
    expect(await audits(t)).toEqual(["unknown"])
    delete mockFaults.addressList
    expect(await banner(t.cookie)).toBe(true)
    mockFaults.addressPut = "timeout_after_apply"
    expect((await off(t.cookie)).status).toBe(200)
    expect(await audits(t)).toEqual(["unknown", "off"])
  })

  it("the desk asks Mengantar once in 10 minutes, only for the four couriers, and a failed read shows nothing", async () => {
    const t = await checkoutGerai("returbanner")
    await inReturn(t)
    await setElsewhere(t, true)
    const t0 = Date.now()
    expect(await notice(t, t0)).toMatchObject({ value: false }) // only J&T is under way
    expect(reads()).toBe(0)
    const jne = await inReturn(t, { serviceCode: "JNE" })
    expect((await Promise.all([notice(t, t0), notice(t, t0 + 9 * 60_000)])).map((x) => x.value)).toEqual([true, true])
    expect(reads()).toBe(1)
    await setElsewhere(t, false)
    expect(await notice(t, t0 + 11 * 60_000)).toMatchObject({ value: false })
    expect(reads()).toBe(2)
    await setElsewhere(t, true)
    mockFaults.addressList = "timeout"
    expect(await notice(t, t0 + 22 * 60_000)).toMatchObject({ value: false })
    delete mockFaults.addressList
    expect(await notice(t, t0 + 33 * 60_000)).toMatchObject({ value: true })
    // Received at the desk: nothing is under way any more.
    await post("/returns/intake", t.cookie, { code: jne.awb, condition: "baik" })
    expect(await notice(t, t0 + 34 * 60_000)).toMatchObject({ value: false })
  })
})
