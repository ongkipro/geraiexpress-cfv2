// TASK-302 contacts: validation in Indonesian, WA verification reset on phone change, unused deposit column stays inside, local risk
// badge, risk index lost-ack retry.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { phoneHmac } from "../../src/admin/monitor"
import { d1UpsertStatement } from "../../src/do/gerai-vault/core/outbox"
import { mockCreated } from "../../src/mengantar/mock"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { appUser } from "../onboarding/helpers"
import { checkoutGerai, DEST, post, readyInv } from "../dispatch/helpers"
import { APP, appGet, appPost, seedConnected } from "../webhooks/helpers"

const AREA = "5fc62f5df8f44b34aa4c0d8c"

async function withCashier(tenantId: string, email: string) {
  const k = await appUser(email)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(tenantId, k.id, Date.now()),
    env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(tenantId, k.id),
  ])
  return k
}

describe("Kontak › Pengirim", () => {
  it("creates with normalised phone, validates in Indonesian, resets WA verification when the phone changes", async () => {
    const o = await seedConnected("kontaksatu")
    const bad = await appPost("/contacts/senders", o.cookie, { name: "", phone: "021-5551234", senderKind: "reseller_dropship" })
    expect(bad.status).toBe(422)
    const be = (await bad.json()) as { error: { field_errors: Record<string, string> } }
    expect(be.error.field_errors).toMatchObject({ name: "Isi nama pengirim (maks. 80 huruf).", phone: "Nomor WhatsApp tidak valid. Contoh: 0812-3456-7890.", brandName: "Toko reseller wajib punya nama toko untuk label." })
    const r = await appPost("/contacts/senders", o.cookie, { name: "Ibu Siti Nisa", phone: "+62 812-3456-7890", senderKind: "reseller_dropship", brandName: "TOKO HIJAB NISA" })
    expect(r.status).toBe(201)
    const s = ((await r.json()) as { data: { item: { id: string; true_phone: string; wa_verified_at: number | null } } }).data.item
    expect(s.true_phone).toBe("081234567890")
    const v = ((await (await appPost(`/contacts/senders/${s.id}/verify-wa`, o.cookie, {})).json()) as { data: { item: { wa_verified_at: number | null; wa_verified_by: string } } }).data.item
    expect(v.wa_verified_at).not.toBeNull()
    expect(v.wa_verified_by).toBe(o.userId)
    // Name change keeps the verification; phone change clears it.
    const n = ((await (await appPost(`/contacts/senders/${s.id}`, o.cookie, { name: "Siti Nisa" })).json()) as { data: { item: { wa_verified_at: number | null } } }).data.item
    expect(n.wa_verified_at).not.toBeNull()
    const p = ((await (await appPost(`/contacts/senders/${s.id}`, o.cookie, { phone: "0813-0000-1111" })).json()) as { data: { item: { wa_verified_at: number | null; true_phone: string } } }).data.item
    expect(p).toMatchObject({ wa_verified_at: null, true_phone: "081300001111" })
    // Search by name, brand and any phone format; filter by kind.
    for (const q of ["nisa", "HIJAB", "62813 0000 1111"]) {
      const l = ((await (await appGet(`/contacts/senders?q=${encodeURIComponent(q)}`, o.cookie)).json()) as { data: { items: unknown[] } }).data.items
      expect(l, q).toHaveLength(1)
    }
    const walk = ((await (await appGet("/contacts/senders?jenis=walk_in", o.cookie)).json()) as { data: { items: unknown[]; counts: { all: number; reseller_dropship: number } } }).data
    expect(walk.items).toHaveLength(0)
    expect(walk.counts).toMatchObject({ all: 1, reseller_dropship: 1 })
  })

  it("the unused deposit column never leaves the object; a Kasir can verify WA but cannot archive", async () => {
    const o = await seedConnected("kontakdua")
    const s = ((await (await appPost("/contacts/senders", o.cookie, { name: "Pak Hendra", phone: "081211112222" })).json()) as { data: { item: { id: string } } }).data.item
    expect(s).not.toHaveProperty("deposit_balance_idr")
    // A value left by an earlier release: the owner does not get it either (list, detail, change).
    await runInDurableObject(o.vault, (_i: GeraiVaultDO, st) => void st.storage.sql.exec("UPDATE sender_contacts SET deposit_balance_idr = 125000 WHERE id = ?", s.id))
    for (const r of [await appGet("/contacts/senders", o.cookie), await appGet(`/contacts/senders/${s.id}`, o.cookie), await appPost(`/contacts/senders/${s.id}`, o.cookie, { name: "Pak Hendra W" })]) {
      expect(r.status).toBe(200)
      const text = await r.text()
      expect(text).toContain(s.id)
      expect(text).not.toContain("deposit")
    }
    const k = await withCashier(o.tenantId, "kasir.kontak@contoh.test")
    const list = await (await appGet("/contacts/senders", k.cookie)).json()
    expect(ownerOnlyKeysIn(list)).toEqual([])
    expect((await appPost(`/contacts/senders/${s.id}/verify-wa`, k.cookie, {})).status).toBe(200)
    expect((await appPost(`/contacts/senders/${s.id}/archive`, k.cookie, {})).status).toBe(403)
    expect((await appPost(`/contacts/senders/${s.id}/archive`, o.cookie, {})).status).toBe(200)
    expect(((await (await appGet("/contacts/senders", o.cookie)).json()) as { data: { items: unknown[] } }).data.items).toHaveLength(0)
  })
})

describe("Kontak › Penerima and the COD risk badge", () => {
  it("validates address and area; badge from own counts; risk index upsert survives a lost ack", async () => {
    const o = await seedConnected("kontaktiga")
    const bad = await appPost("/contacts/recipients", o.cookie, { name: "Rina", phone: "0857", street: "Dago" })
    expect(((await bad.json()) as { error: { field_errors: Record<string, string> } }).error.field_errors).toMatchObject({ phone: expect.any(String), street: "Alamat minimal dua kata dan tanpa tautan.", areaId: "Pilih kecamatan tujuan dari daftar." })
    const r = ((await (await appPost("/contacts/recipients", o.cookie, { name: "Rina Kartika", phone: "0857-1234-8821", street: "Jl. Dago Asri No. 14", areaId: AREA, areaLabel: "Dago, Coblong", postalCode: "40135" })).json()) as { data: { item: { id: string; risk: { badge: string } } } }).data.item
    expect(r.risk.badge).toBe("baru")
    // A `Patokan` with a link is refused with a reason, never dropped; the stored one stays. Blank stays allowed.
    const save = async (note: string) => {
      const res = await appPost(`/contacts/recipients/${r.id}`, o.cookie, { note })
      const body = (await res.json()) as { data?: { item: { address_note: string | null } }; error?: { field_errors: Record<string, string> } }
      return { status: res.status, note: body.data?.item.address_note, error: body.error?.field_errors.note }
    }
    expect(await save("Rumah pagar hijau")).toMatchObject({ status: 200, note: "Rumah pagar hijau" })
    expect(await save("Rumah pagar hijau https://maps.contoh.test/x")).toMatchObject({ status: 422, error: "Patokan maksimal 200 huruf, tanpa tautan." })
    expect(((await (await appGet(`/contacts/recipients/${r.id}`, o.cookie)).json()) as { data: { item: { address_note: string | null } } }).data.item.address_note).toBe("Rumah pagar hijau")
    expect(await save("  ")).toMatchObject({ status: 200, note: null })
    // Two delivered and one RTS → 33 % → kuning.
    for (const o2 of ["delivered", "delivered", "rts"] as const) await o.vault.recordRecipientCodOutcome(o.tenantId, r.id, o2)
    const badge = ((await (await appGet("/contacts/risk-badge?phone=%2B6285712348821", o.cookie)).json()) as { data: { badge: { badge: string; delivered: number; rts: number; rtsBps: number } } }).data.badge
    expect(badge).toMatchObject({ badge: "kuning", delivered: 2, rts: 1, rtsBps: 3333 })
    // The object's alarm delivers the newest absolute row; then a lost-ack retry of an older and the same version
    // must leave D1 unchanged (versioned absolute upsert).
    const key = await phoneHmac(env.AUTH_SESSION_PEPPER, "6285712348821")
    await o.vault.flushOutbox(Date.now() + 60_000)
    const sel = () => env.DB.prepare("SELECT delivered_count, rts_count, version FROM recipient_risk_index WHERE phone_hmac = ? AND tenant_id = ?").bind(key, o.tenantId).first()
    expect(await sel()).toEqual({ delivered_count: 2, rts_count: 1, version: 3 })
    const row = (version: number, d: number, t: number) => ({ id: 0, topic: "recipient_risk_index" as const, entity_key: key, version, payload_json: JSON.stringify({ delivered_count: d, rts_count: t, last_event_at: 1 }), attempts: 0, next_attempt_at: 0 })
    await d1UpsertStatement(env.DB, o.tenantId, row(1, 1, 0)).run()
    await d1UpsertStatement(env.DB, o.tenantId, row(3, 99, 99)).run()
    expect(await sel()).toEqual({ delivered_count: 2, rts_count: 1, version: 3 })
    // No plain phone anywhere in D1.
    const leak = await env.DB.prepare("SELECT COUNT(*) AS n FROM recipient_risk_index WHERE phone_hmac LIKE '%8821%'").first<{ n: number }>()
    expect(leak!.n).toBe(0)
  })
})

describe("a recipient longer than the label (name 40 letters, street and patokan 120)", () => {
  const LONG = `Jl. ${"x".repeat(176)}` // 180 letters: fine for the public API
  it("is refused when the outlet app saves it or puts it on an INV; an INV that already has it is still issued", async () => {
    const t = await checkoutGerai("alamatpanjang")
    const who = { name: "Rina Kartika", phone: "085712348822", areaId: DEST, areaLabel: "Tebet Barat" }
    const error = async (r: Response) => ({ status: r.status, ...((await r.json()) as { error: { field_errors: Record<string, string> } }).error.field_errors })
    expect(await error(await post("/contacts/recipients", t.cookie, { ...who, street: LONG }))).toEqual({ status: 422, street: "Terlalu panjang untuk label. Singkatkan 60 huruf." })
    expect(await error(await post("/contacts/recipients", t.cookie, { ...who, name: "N".repeat(45), street: "Jl. Mawar 1" }))).toEqual({ status: 422, name: "Terlalu panjang untuk label. Singkatkan 5 huruf." })
    expect(await error(await post(`/contacts/recipients/${t.recipient}`, t.cookie, { ...who, street: `Jl. ${"x".repeat(56)}`, note: "y".repeat(60) }))).toEqual({ status: 422, note: "Terlalu panjang untuk label. Singkatkan 3 huruf." })
    // What the public API does: the same object call, without the limit of the outlet app.
    const made = await t.vault.contacts(t.tenantId, { op: "create_recipient", input: { ...who, name: "N".repeat(45), street: LONG } }, "apikey:k1")
    if (!made.ok || made.value.kind !== "recipient") throw new Error("the public API contract changed")
    const long = made.value.item!.id
    const slug = await readyInv(t)
    const parties = { senderId: t.sender, recipientId: long, content: "Pakaian", prohibitedAck: true }
    expect(await error(await post(`/shipments/${slug}/parties`, t.cookie, parties))).toEqual({ status: 422, recipientId: "Nama penerima terlalu panjang untuk label. Singkatkan 5 huruf. Ubah di Kontak." })
    // A draft of the public API brings it along: the counter saves and issues it as it is.
    expect(await t.vault.setShipmentParties(t.tenantId, slug, { recipientId: long }, "apikey:k1")).toEqual({ ok: true })
    expect((await post(`/shipments/${slug}/parties`, t.cookie, parties)).status).toBe(200)
    expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `long${slug}pay`)).status).toBe(200)
    expect(((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { state: string } }).data.state).toBe("issued")
  })
})

describe("media", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
  it("uploads into t/<tenant>/…, refuses non-images and Kasir logos, serves only with a valid signature", async () => {
    const o = await seedConnected("mediasatu")
    const up = await exports.default.fetch(`${APP}/api/app/media?purpose=evidence`, { method: "POST", headers: { origin: APP, cookie: o.cookie, "content-type": "application/octet-stream" }, body: png })
    expect(up.status).toBe(201)
    const { id, url } = ((await up.json()) as { data: { id: string; url: string } }).data
    const k = await runInDurableObject(o.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ r2_key: string }>("SELECT r2_key FROM media_objects WHERE id = ?", id).one().r2_key)
    expect(k).toMatch(new RegExp(`^t/${o.tenantId}/evidence/[0-9a-f-]{36}\\.png$`))
    const get = await exports.default.fetch(`${APP}${url}`, { headers: { cookie: o.cookie } })
    expect(get.status).toBe(200)
    expect(get.headers.get("content-type")).toBe("image/png")
    expect((await exports.default.fetch(`${APP}${url.replace(/sig=[0-9a-f]+/, "sig=" + "0".repeat(64))}`, { headers: { cookie: o.cookie } })).status).toBe(403)
    const txt = await exports.default.fetch(`${APP}/api/app/media?purpose=evidence`, { method: "POST", headers: { origin: APP, cookie: o.cookie }, body: "hello, I am not a picture" })
    expect(txt.status).toBe(415)
    const kas = await withCashier(o.tenantId, "kasir.media@contoh.test")
    expect((await exports.default.fetch(`${APP}/api/app/media?purpose=logo`, { method: "POST", headers: { origin: APP, cookie: kas.cookie }, body: png })).status).toBe(403)
  })
})

describe("Contact shipment history, live counts, pagination & INV Mengantar sync", () => {
  it("computes live shipments_count, returns paginated contact history with checkpoints, and syncs live Mengantar status on INV", async () => {
    const t = await checkoutGerai("kontakriwayat")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20000 }, `pay-${slug}`)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)

    // Live shipments_count on both sender and recipient lists with 20/page pagination metadata.
    const sendersRes = ((await (await appGet("/contacts/senders?page=1&limit=20", t.cookie)).json()) as {
      data: { items: Array<{ id: string; shipments_count: number }>; page: number; pageSize: number; total: number; totalPages: number }
    }).data
    expect(sendersRes).toMatchObject({ page: 1, pageSize: 20, total: 1, totalPages: 1 })
    expect(sendersRes.items[0]!.shipments_count).toBe(1)

    const recipientsRes = ((await (await appGet("/contacts/recipients?page=1&limit=20", t.cookie)).json()) as {
      data: { items: Array<{ id: string; shipments_count: number }>; page: number; pageSize: number; total: number; totalPages: number }
    }).data
    expect(recipientsRes).toMatchObject({ page: 1, pageSize: 20, total: 1, totalPages: 1 })
    expect(recipientsRes.items[0]!.shipments_count).toBe(1)

    // Sync live status from Mengantar on INV (`POST /shipments/:slug/sync`) → persists checkpoints into shipment_events.
    const syncRes = await appPost(`/shipments/${slug}/sync`, t.cookie, {})
    expect(syncRes.status).toBe(200)
    const syncData = ((await syncRes.json()) as { data: { synced: boolean; status: string } }).data
    expect(syncData.synced).toBe(true)

    // Contact history returns the actual shipment with summary counters & latest checkpoint.
    const sHist = ((await (await appGet(`/contacts/senders/${t.sender}/shipments?page=1&limit=20`, t.cookie)).json()) as {
      data: { items: Array<{ slug: string; counterparty_id: string | null }>; summary: { total: number }; page: number; pageSize: number; total: number }
    }).data
    expect(sHist).toMatchObject({ page: 1, pageSize: 20, total: 1 })
    expect(sHist.summary.total).toBe(1)
    expect(sHist.items[0]!.slug).toBe(slug)
    expect(sHist.items[0]!.counterparty_id).toBe(t.recipient)

    const rHist = ((await (await appGet(`/contacts/recipients/${t.recipient}/shipments?page=1&limit=20`, t.cookie)).json()) as {
      data: { items: Array<{ slug: string; counterparty_id: string | null }>; summary: { total: number } }
    }).data
    expect(rHist.summary.total).toBe(1)
    expect(rHist.items[0]!.slug).toBe(slug)
    expect(rHist.items[0]!.counterparty_id).toBe(t.sender)

    // Numbered pagination on /shipments returns page/pageSize/total/totalPages.
    const listRes = ((await (await appGet("/shipments?page=1&limit=20", t.cookie)).json()) as {
      data: { items: Array<{ slug: string }>; page: number; pageSize: number; total: number; totalPages: number }
    }).data
    expect(listRes).toMatchObject({ page: 1, pageSize: 20, total: 1, totalPages: 1 })
    expect(listRes.items[0]!.slug).toBe(slug)
  })
})

describe("contact history summary", () => {
  it("every parcel is in exactly one group: held, unresolved, lost and failed ones are not left out", async () => {
    const t = await checkoutGerai("kontakringkas")
    const states = [["issued", "delivered"], ["issued", "in_transit"], ["provider_unpaid_hold", "provider_unpaid_hold"], ["reconciliation_needed", "reconciliation_needed"], ["issued", "lost"], ["issued", "rts_in_transit"], ["failed", "draft"], ["cancelled", "cancelled"]]
    for (const [dispatch, status] of states) {
      const slug = await readyInv(t)
      await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE shipments SET dispatch_state = ?, status = ? WHERE slug = ?", dispatch!, status!, slug))
    }
    const { summary } = ((await (await appGet(`/contacts/senders/${t.sender}/shipments`, t.cookie)).json()) as { data: { summary: Record<string, number> } }).data
    expect(summary).toMatchObject({ total: 8, in_progress: 3, delivered: 1, rts: 1, cancelled: 1, lost: 1, failed: 1 })
  })
})

describe("sync notes (WORDS-08)", () => {
  it("nothing new and a key being replaced are said without developer words", async () => {
    const t = await checkoutGerai("catatansinkron")
    const slug = await readyInv(t)
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const sync = async () => ((await (await appPost(`/shipments/${slug}/sync`, t.cookie, {})).json()) as { data: { synced: boolean; note?: string } }).data
    for (const o of mockCreated.values()) o.history.length = 0
    await sync()
    expect(await sync()).toMatchObject({ synced: true, note: "Belum ada kabar baru dari ekspedisi di Mengantar." })
    // The order is not listed any more: never good news, and no status changes from one empty read.
    const gone = [...mockCreated]
    mockCreated.clear()
    expect(await sync()).toMatchObject({ synced: false, changed: false, status: "ready_for_pickup", note: expect.stringContaining("Jangan serahkan paketnya dulu") as string })
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE shipments SET status = 'in_transit' WHERE slug = ?", slug))
    expect(await sync()).toMatchObject({ synced: false, status: "in_transit", note: "Kiriman ini tidak ditemukan di Mengantar. Periksa di Mengantar." })
    for (const [k, o] of gone) mockCreated.set(k, o)
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => void s.storage.sql.exec("UPDATE mengantar_connections SET rotation_state = 'in_flight'"))
    expect(await sync()).toMatchObject({ synced: false, note: "Koneksi Mengantar belum aktif atau kunci Mengantar sedang diganti." })
  })
})

describe("Pulihkan (spec 05 §5.1)", () => {
  const read = <R extends Record<string, SqlStorageValue>>(t: { vault: DurableObjectStub<GeraiVaultDO> }, q: string, ...p: SqlStorageValue[]) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...p).toArray())
  const act = async (cookie: string, kind: string, id: string, action: string) => {
    const r = await appPost(`/contacts/${kind}/${id}/${action}`, cookie, {})
    const b = (await r.json()) as { data?: unknown; error?: { code: string; message: string } }
    return { status: r.status, data: b.data, code: b.error?.code, message: b.error?.message }
  }
  const names = async (cookie: string, kind: string, q = "") => ((await (await appGet(`/contacts/${kind}?q=${q}`, cookie)).json()) as { data: { items: Array<{ id: string }> } }).data.items.map((x) => x.id)

  it("the owner brings an archived sender and recipient back once, with one audit row; nobody else can", async () => {
    const t = await checkoutGerai("pulihsatu")
    const other = await checkoutGerai("pulihlain")
    const kasir = await withCashier(t.tenantId, "kasir.pulih@contoh.test")
    for (const [kind, id] of [["senders", t.sender], ["recipients", t.recipient]] as const) {
      expect((await act(t.cookie, kind, id, "archive")).status).toBe(200)
      expect(await names(t.cookie, kind)).toEqual([])
      expect((await act(kasir.cookie, kind, id, "unarchive")).status).toBe(403)
      expect(await act(other.cookie, kind, id, "unarchive")).toMatchObject({ status: 404, code: "CONTACT_NOT_FOUND" })
      expect(await names(t.cookie, kind)).toEqual([])
      expect(await act(t.cookie, kind, id, "unarchive")).toMatchObject({ status: 200, data: { unarchived: true, already: false } })
      expect(await names(t.cookie, kind)).toEqual([id])
      expect(await act(t.cookie, kind, id, "unarchive")).toMatchObject({ status: 200, data: { unarchived: true, already: true } })
    }
    const log = await read<{ actor_id: string; j: string }>(t, "SELECT actor_id, json_object('row', target_id) AS j FROM audit_logs WHERE action = 'contact.unarchive' ORDER BY at, id")
    expect(log.map((x) => x.actor_id)).toEqual([t.userId, t.userId])
    expect(await read(other, "SELECT 1 AS n FROM audit_logs WHERE action = 'contact.unarchive'")).toEqual([])
  })

  it("refuses an erased contact and a phone an active contact of that list has, and changes nothing", async () => {
    const t = await checkoutGerai("pulihdua")
    const phones = { senders: "081234567890", recipients: "085712348821" }
    for (const [kind, id] of [["senders", t.sender], ["recipients", t.recipient]] as const) {
      await act(t.cookie, kind, id, "archive")
      const made = await appPost(`/contacts/${kind}`, t.cookie, { name: "Kontak Baru", phone: phones[kind], street: "Jl. Baru No. 1", areaId: AREA, areaLabel: "Dago" })
      expect(made.status).toBe(201)
      const fresh = ((await made.json()) as { data: { item: { id: string } } }).data.item.id
      expect(await act(t.cookie, kind, id, "unarchive")).toMatchObject({ status: 409, code: "PHONE_IN_USE", message: expect.stringContaining("Nomor ini sudah dipakai") as string })
      expect(await names(t.cookie, kind)).toEqual([fresh])
      // Once the other one is archived too, the number is free again.
      await act(t.cookie, kind, fresh, "archive")
      expect((await act(t.cookie, kind, id, "unarchive")).status).toBe(200)
      await act(t.cookie, kind, id, "archive")
      expect((await act(t.cookie, kind, id, "erase")).status).toBe(200)
      expect(await act(t.cookie, kind, id, "unarchive")).toMatchObject({ status: 409, code: "CONTACT_ERASED" })
      expect(await names(t.cookie, kind)).toEqual([])
    }
  })
})
