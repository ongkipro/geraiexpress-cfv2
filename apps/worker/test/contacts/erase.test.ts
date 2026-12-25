// IAM-11 `Hapus Data Pribadi`: owner only, archived only, refused while a shipment, return, claim or COD payout still
// needs the contact; the contact keeps no personal value, finished shipments keep theirs.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { phoneHmac } from "../../src/admin/monitor"
import { checkBatch } from "../../src/bulk/service"
import { eraseContact } from "../../src/do/gerai-vault/contacts/erase"
import { enqueueOutbox } from "../../src/do/gerai-vault/core/outbox"
import { appUser } from "../onboarding/helpers"
import { checkoutGerai, DEST, post, readyInv } from "../dispatch/helpers"
import { appGet, appPost, seedConnected } from "../webhooks/helpers"

type T = Awaited<ReturnType<typeof checkoutGerai>>
const PERSONAL = ["Ibu Siti", "081234567890", "Rina Kartika", "085712348821", "Tebet", "TOKO HIJAB", "081299990000"]

const rows = <R extends Record<string, SqlStorageValue>>(t: { vault: T["vault"] }, q: string, ...p: SqlStorageValue[]) =>
  runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<R>(q, ...p).toArray())
const erase = async (t: { cookie: string }, kind: "senders" | "recipients", id: string, cookie = t.cookie) => {
  const r = await appPost(`/contacts/${kind}/${id}/erase`, cookie, {})
  const b = (await r.json()) as { data?: { erased: boolean; already: boolean }; error?: { code: string; message: string } }
  return { status: r.status, code: b.error?.code, message: b.error?.message, data: b.data }
}
const archive = (t: { cookie: string }, kind: "senders" | "recipients", id: string) => appPost(`/contacts/${kind}/${id}/archive`, t.cookie, {})
const json = async <D>(r: Response) => ((await r.json()) as { data: D }).data

async function issued(t: T) {
  const slug = await readyInv(t)
  await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 50000 }, `pay-${slug}`)
  expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
  return slug
}
const set = (t: T, slug: string, sets: string) => rows(t, `UPDATE shipments SET ${sets} WHERE slug = ? RETURNING slug`, slug)

async function cashier(tenantId: string, email: string) {
  const k = await appUser(email)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(tenantId, k.id, Date.now()),
    env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(tenantId, k.id),
  ])
  return k
}

describe("Hapus Data Pribadi", () => {
  it("erases both contacts of a finished shipment for good; the shipment keeps its party data", async () => {
    const t = await checkoutGerai("hapussatu")
    await appPost(`/contacts/senders/${t.sender}`, t.cookie, { senderKind: "reseller_dropship", brandName: "TOKO HIJAB", brandPhone: "081299990000", street: "Jl. Tebet Raya No. 3", areaId: DEST, areaLabel: "Tebet Barat", postalCode: "12810" })
    await appPost(`/contacts/recipients/${t.recipient}`, t.cookie, { note: "Dekat Tebet Eco Park" })
    const slug = await issued(t)
    await set(t, slug, "status = 'delivered'")
    await rows(t, "UPDATE sender_contacts SET mengantar_dropshipper_id = 'd1', mengantar_dropshipper_key = 'TOKO HIJAB|081299990000', shipments_count = 7 WHERE id = ? RETURNING id", t.sender)
    await rows(t, "UPDATE recipient_contacts SET province_name = 'Tebet', city_name = 'Tebet', district_name = 'Tebet', linked_sender_id = ?, cod_delivered_count = 2, cod_rts_count = 1 WHERE id = ? RETURNING id", t.sender, t.recipient)
    await rows(t, "INSERT INTO receiver_score_cache (phone, state, fetched_at) VALUES ('085712348821', 'ok', ?) RETURNING phone", Date.now())

    expect(await erase(t, "senders", t.sender)).toMatchObject({ status: 409, code: "CONTACT_NOT_ARCHIVED", message: "Arsipkan kontak ini dulu, lalu hapus datanya." })
    await archive(t, "senders", t.sender)
    await archive(t, "recipients", t.recipient)
    expect(await erase(t, "senders", t.sender)).toMatchObject({ status: 200, data: { erased: true, already: false } })
    expect(await erase(t, "recipients", t.recipient)).toMatchObject({ status: 200, data: { erased: true, already: false } })

    // Nothing personal is left in either row or in the score cache; ids and counts stay.
    const s = (await rows(t, "SELECT * FROM sender_contacts WHERE id = ?", t.sender))[0]!
    const r = (await rows(t, "SELECT * FROM recipient_contacts WHERE id = ?", t.recipient))[0]!
    for (const p of PERSONAL) expect(JSON.stringify([s, r]), p).not.toContain(p)
    expect(s).toMatchObject({ true_name: "Data dihapus", true_phone: "", true_street: null, true_area_id: null, true_postal_code: null, display_brand_name: null, display_brand_phone: null, wa_verified_at: null, mengantar_dropshipper_id: null, mengantar_dropshipper_key: null, shipments_count: 7, is_archived: 1 })
    expect(r).toMatchObject({ name: "Data dihapus", phone: "", street_address: "", address_note: null, mengantar_area_id: null, linked_sender_id: null, cod_delivered_count: 2, cod_rts_count: 1, is_archived: 1 })
    expect(await rows(t, "SELECT phone FROM receiver_score_cache")).toEqual([])

    // Not findable in either contact list, active or archived.
    for (const path of ["senders", "recipients"]) for (const jenis of ["", "&jenis=arsip"]) for (const q of ["", "Rina", "Siti", "081234567890", "085712348821", "dihapus"]) {
      expect((await json<{ items: unknown[] }>(await appGet(`/contacts/${path}?q=${q}${jenis}`, t.cookie))).items, `${path} ${q} ${jenis}`).toEqual([])
    }

    // The finished shipment still shows who it was for: detail, Kiriman list and search, and the contact's history.
    const d = await json<{ sender: Record<string, unknown>; recipient: Record<string, unknown> }>(await appGet(`/shipments/${slug}`, t.cookie))
    expect(d.sender).toMatchObject({ id: t.sender, true_name: "Ibu Siti", true_phone: "081234567890", display_brand_name: "TOKO HIJAB" })
    expect(d.recipient).toMatchObject({ id: t.recipient, name: "Rina Kartika", phone: "085712348821", street_address: "Jl. Tebet Barat No. 14", subdistrict_name: "Tebet Barat" })
    for (const q of ["Rina", "Siti", "hijab"]) {
      const l = await json<{ items: Array<Record<string, unknown>> }>(await appGet(`/shipments?q=${q}`, t.cookie))
      expect(l.items, q).toMatchObject([{ slug, sender: "Ibu Siti", sender_brand: "TOKO HIJAB", recipient: "Rina Kartika", recipient_area: "Tebet Barat" }])
    }
    expect((await json<{ items: unknown[] }>(await appGet(`/contacts/senders/${t.sender}/shipments`, t.cookie))).items).toMatchObject([{ slug, counterparty_name: "Rina Kartika", counterparty_area: "Tebet Barat" }])
    expect((await json<{ items: unknown[] }>(await appGet(`/contacts/recipients/${t.recipient}/shipments`, t.cookie))).items).toMatchObject([{ slug, counterparty_name: "TOKO HIJAB" }])

    // One audit row each, without the old values; a repeat changes and records nothing.
    expect(await erase(t, "senders", t.sender)).toMatchObject({ status: 200, data: { erased: true, already: true } })
    const log = await rows(t, "SELECT * FROM audit_logs WHERE action = 'contact.erase' ORDER BY at, id")
    expect(log).toHaveLength(2)
    expect(log.map((l) => l.actor_id)).toEqual([t.userId, t.userId])
    expect(JSON.stringify(log)).toContain(t.sender)
    for (const p of PERSONAL) expect(JSON.stringify(log), p).not.toContain(p)
  })

  it("an erased contact cannot be edited, verified, or used for a new parcel", async () => {
    const t = await checkoutGerai("hapusdua")
    // A counter draft nobody paid for does not hold the contact, and can no longer be issued with it.
    const draft = await readyInv(t)
    for (const [kind, id] of [["senders", t.sender], ["recipients", t.recipient]] as const) {
      await archive(t, kind, id)
      expect((await erase(t, kind, id)).status).toBe(200)
      const edit = await appPost(`/contacts/${kind}/${id}`, t.cookie, { name: "Nama Baru", phone: "081211112222", street: "Jl. Baru No. 1", areaId: DEST, areaLabel: "Tebet Barat" })
      expect(edit.status).toBe(422)
      expect(await edit.text()).toContain("sudah dihapus, jadi tidak bisa diubah lagi")
    }
    expect((await appPost(`/contacts/senders/${t.sender}/verify-wa`, t.cookie, {})).status).toBe(404)
    expect(await rows(t, "SELECT true_name, true_phone, wa_verified_at FROM sender_contacts WHERE id = ?", t.sender)).toEqual([{ true_name: "Data dihapus", true_phone: "", wa_verified_at: null }])

    const pay = await post(`/shipments/${draft}/dispatch`, t.cookie, {})
    expect(pay.status).toBe(422)
    expect(((await pay.json()) as { error: { field_errors: object } }).error.field_errors).toMatchObject({ senderId: "Pilih pengirim.", recipientId: "Pilih penerima." })
    const parties = await appPost(`/shipments/${draft}/parties`, t.cookie, { senderId: t.sender, recipientId: t.recipient, content: "Pakaian", prohibitedAck: true })
    expect(parties.status).toBe(422)
    expect(((await parties.json()) as { error: { field_errors: object } }).error.field_errors).toMatchObject({ senderId: "Pilih pengirim dari Kontak.", recipientId: "Pilih penerima dari Kontak." })
  })

  it("a Paket Massal still waiting for `Buat Kiriman` is refused once its sender is erased, and makes no INV", async () => {
    const t = await checkoutGerai("hapusmassal")
    const csv = "Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram)\r\nBudi Santoso,081298765432,Jl. Tebet Barat No. 3,Tebet Barat,12810,Buku,500"
    const id = (await json<{ id: string }>(await post("/bulk", t.cookie, { senderId: t.sender, csv, fileName: "paket.csv", serviceCode: "JT", codFeeMode: "none" }))).id
    for (let i = 0; i < 3 && (await checkBatch(env, t.tenantId, id)).more; i++);
    expect(await rows(t, "SELECT state, ready_count FROM bulk_import_batches")).toEqual([{ state: "ready", ready_count: 1 }])
    await archive(t, "senders", t.sender)
    expect((await erase(t, "senders", t.sender)).status).toBe(200)
    const made = await post(`/bulk/${id}/create`, t.cookie, { prohibitedAck: true })
    expect(made.status).toBe(422)
    expect(((await made.json()) as { error: object }).error).toMatchObject({ code: "INVALID_SENDER", message: "Data pengirim Paket Massal ini sudah dihapus. Buat Paket Massal baru dengan pengirim lain." })
    expect(await rows(t, "SELECT slug FROM shipments")).toEqual([])
  })

  it("refuses while a shipment, return, claim or COD payout is open, and names the INV", async () => {
    const t = await checkoutGerai("hapustiga")
    const slug = await issued(t)
    await archive(t, "senders", t.sender)
    await archive(t, "recipients", t.recipient)
    const inv = `INV ${slug.toUpperCase()}`
    const refused = async (code: string, message: string) => {
      for (const [kind, id] of [["senders", t.sender], ["recipients", t.recipient]] as const) expect(await erase(t, kind, id), `${kind} ${code}`).toMatchObject({ status: 409, code, message: expect.stringContaining(`${message} ${inv}`) })
    }
    for (const st of ["ready_for_pickup", "handed_to_courier", "in_transit", "undelivery_hold"]) {
      await set(t, slug, `status = '${st}'`)
      await refused("SHIPMENT_ACTIVE", "Kiriman")
    }
    for (const ds of ["issuing_in_flight", "reconciliation_needed", "provider_unpaid_hold", "failed", "cancel_in_flight", "cancel_unknown"]) {
      await set(t, slug, `status = 'delivered', dispatch_state = '${ds}'`)
      await refused("SHIPMENT_ACTIVE", "Kiriman")
    }
    await set(t, slug, "status = 'draft', dispatch_state = 'draft', counter_payment_status = 'paid'")
    await refused("SHIPMENT_ACTIVE", "Kiriman")
    await set(t, slug, "counter_payment_status = 'unpaid', bulk_batch_id = 'b1'")
    await refused("SHIPMENT_ACTIVE", "Kiriman")
    await set(t, slug, "bulk_batch_id = NULL, counter_payment_status = 'paid', dispatch_state = 'issued'")
    for (const st of ["rts_in_transit", "provider_returned", "rts_at_gerai"]) {
      await set(t, slug, `status = '${st}'`)
      await refused("RETURN_OPEN", "Retur")
    }
    // Closed as received elsewhere (DESK-14) it is finished for the gerai; the next thing that is open refuses instead.
    await set(t, slug, "status = 'provider_returned', return_closed_elsewhere_at = 5, cod_fee_mode = 'buyer_bears_fee'")
    await rows(t, "INSERT INTO mengantar_tickets (ticket_id, type, shipment_slug, status, handled_at, updated_at, mirrored_at) VALUES ('t0', 'damaged', ?, 'Replied', 1, 1, 1) RETURNING ticket_id", slug)
    await refused("CLAIM_OPEN", "Klaim") // `Tidak Perlu Dibalas` decides no claim
    await rows(t, "DELETE FROM mengantar_tickets RETURNING ticket_id")
    await set(t, slug, "status = 'rts_in_transit'")
    await refused("RETURN_OPEN", "Retur")
    await set(t, slug, "return_closed_elsewhere_at = NULL, cod_fee_mode = 'none'")
    await set(t, slug, "status = 'delivered'")
    await rows(t, "INSERT INTO return_intakes (slug, tenant_id, condition, intake_by, intake_at, storage_deadline_at) VALUES (?, ?, 'baik', 'k1', 2, 3) RETURNING slug", slug, t.tenantId)
    await refused("RETURN_OPEN", "Retur")
    await rows(t, "UPDATE return_intakes SET handback_at = 5 RETURNING slug")
    await rows(t, "INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, created_by, created_at, updated_at) VALUES ('c1', ?, ?, 'rusak', 'draft', 'k1', 1, 1) RETURNING id", t.tenantId, slug)
    for (const st of ["draft", "submitted", "approved"]) {
      await rows(t, "UPDATE shipment_claims SET status = ? RETURNING id", st)
      await refused("CLAIM_OPEN", "Klaim")
    }
    await rows(t, "UPDATE shipment_claims SET status = 'rejected' RETURNING id")
    await rows(t, "INSERT INTO mengantar_tickets (ticket_id, type, shipment_slug, status, updated_at, mirrored_at) VALUES ('t1', 'damaged', ?, 'Replied', 1, 1) RETURNING ticket_id", slug)
    await refused("CLAIM_OPEN", "Klaim")
    // A return claim is a claim too, also while Mengantar has it `Closed` without a decision (spec 04 §4).
    await rows(t, "UPDATE mengantar_tickets SET type = 'rts', status = 'Open' RETURNING ticket_id")
    await refused("CLAIM_OPEN", "Klaim")
    await rows(t, "UPDATE mengantar_tickets SET status = 'Closed', claim_result = 'Checking' RETURNING ticket_id")
    await refused("CLAIM_OPEN", "Klaim")
    await rows(t, "UPDATE mengantar_tickets SET claim_result = 'Disapproved' RETURNING ticket_id")
    await set(t, slug, "cod_fee_mode = 'buyer_bears_fee', sender_cod_payable_idr = 100000, sender_cod_paid_idr = 40000")
    await refused("COD_PAYOUT_OPEN", "Uang COD")
    expect(await rows(t, "SELECT true_name FROM sender_contacts")).toEqual([{ true_name: "Ibu Siti" }])

    // Paid in full: nothing is left to do for either contact.
    await set(t, slug, "sender_cod_paid_idr = 100000")
    expect((await erase(t, "senders", t.sender)).status).toBe(200)
    expect((await erase(t, "recipients", t.recipient)).status).toBe(200)
  })

  it("refuses while an INV of the contact is being issued right now", async () => {
    const t = await checkoutGerai("hapuskirim")
    const slug = await readyInv(t)
    await archive(t, "senders", t.sender)
    const out = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => eraseContact(s.storage.sql, { kind: "sender", id: t.sender, phone: "081234567890", phoneHmac: "", dispatching: new Set([slug]) }, 1))
    expect(out).toMatchObject({ ok: false, error: { status: 409, code: "SHIPMENT_ACTIVE" } })
    // The phone changed between the read and the erase: nothing is guessed.
    const stale = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => eraseContact(s.storage.sql, { kind: "sender", id: t.sender, phone: "081200001111", phoneHmac: "", dispatching: new Set() }, 1))
    expect(stale).toMatchObject({ ok: false, error: { status: 409, code: "CONTACT_CHANGED" } })
  })

  it("a Kasir gets 403 and never sees the archive; another gerai cannot reach the contact", async () => {
    const t = await checkoutGerai("hapusempat")
    const other = await seedConnected("hapuslain")
    await archive(t, "senders", t.sender)
    await archive(t, "recipients", t.recipient)
    const k = await cashier(t.tenantId, "kasir.hapus@contoh.test")
    for (const [kind, id] of [["senders", t.sender], ["recipients", t.recipient]] as const) {
      expect(await erase(t, kind, id, k.cookie)).toMatchObject({ status: 403, code: "FORBIDDEN" })
      expect(await erase(t, kind, id, other.cookie)).toMatchObject({ status: 404, code: "CONTACT_NOT_FOUND" })
      const list = async (cookie: string) => (await json<{ items: Array<{ id: string }> }>(await appGet(`/contacts/${kind}?jenis=arsip`, cookie))).items.map((i) => i.id)
      expect(await list(t.cookie)).toEqual([id])
      expect(await list(k.cookie)).toEqual([])
      expect(await list(other.cookie)).toEqual([])
    }
    expect(await rows(t, "SELECT true_name FROM sender_contacts")).toEqual([{ true_name: "Ibu Siti" }])
    expect(await rows(t, "SELECT name FROM recipient_contacts")).toEqual([{ name: "Rina Kartika" }])
  })

  it("the phone leaves the platform risk index, also when a count is still waiting to be sent", async () => {
    const t = await checkoutGerai("hapuslima")
    const key = await phoneHmac(env.AUTH_SESSION_PEPPER, "6285712348821")
    const d1 = () => env.DB.prepare("SELECT delivered_count AS d, rts_count AS r, version AS v FROM recipient_risk_index WHERE tenant_id = ? AND phone_hmac = ?").bind(t.tenantId, key).first()
    const flush = (after = 3_600_000) => t.vault.flushOutbox(Date.now() + after)
    const add = async () => (await json<{ item: { id: string } }>(await appPost("/contacts/recipients", t.cookie, { name: "Rina K", phone: "085712348821", street: "Jl. Kedua No. 2", areaId: DEST, areaLabel: "Tebet Barat" }))).item.id
    const second = await add()
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "rts")
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered")
    await t.vault.recordRecipientCodOutcome(t.tenantId, second, "delivered")
    await flush()
    expect(await d1()).toEqual({ d: 2, r: 1, v: 3 })

    // Another contact still has the phone: only the erased contact's counts leave.
    await archive(t, "recipients", t.recipient)
    expect((await erase(t, "recipients", t.recipient)).status).toBe(200)
    await flush()
    expect(await d1()).toEqual({ d: 1, r: 0, v: 4 })
    // This count failed to send and waits for its retry, which comes due after the erase was published.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => enqueueOutbox(s.storage.sql, "recipient_risk_index", key, 9, { delivered_count: 9, rts_count: 9, last_event_at: 1 }, Date.now() + 5 * 3_600_000))

    // The last one: the row goes, and the count above that was not sent yet does not bring it back.
    await archive(t, "recipients", second)
    expect((await erase(t, "recipients", second)).status).toBe(200)
    await flush()
    await flush(24 * 3_600_000)
    expect(await d1()).toBeNull()
    // A late outcome counts on the erased row only, and a new contact with the same number starts afresh.
    expect(await t.vault.recordRecipientCodOutcome(t.tenantId, second, "delivered")).toEqual({ ok: true, value: null })
    await flush()
    expect(await rows(t, "SELECT cod_delivered_count AS d, cod_rts_count AS r FROM recipient_contacts WHERE id = ?", second)).toEqual([{ d: 2, r: 0 }])
    expect(await d1()).toBeNull()
    await t.vault.recordRecipientCodOutcome(t.tenantId, await add(), "delivered")
    await flush()
    expect(await d1()).toEqual({ d: 1, r: 0, v: 1 })
  })

  it("an edited recipient phone takes its COD counts along: the old number leaves the platform risk index, also while D1 does not answer", async () => {
    const t = await checkoutGerai("gantinomor")
    const [OLD, NEW] = ["085712348821", "085712340099"]
    const d1 = async (phone: string) => env.DB.prepare("SELECT delivered_count AS d, rts_count AS r FROM recipient_risk_index WHERE tenant_id = ? AND phone_hmac = ?").bind(t.tenantId, await phoneHmac(env.AUTH_SESSION_PEPPER, `62${phone.slice(1)}`)).first()
    const both = async () => [await d1(OLD), await d1(NEW)]
    // A flush that is already running (the object's own alarm) is shared, with its own clock and rows: ask until
    // nothing that is due `at` waits.
    const deliver = async (at: number) => {
      const due = () => rows(t, "SELECT id FROM outbox WHERE next_attempt_at <= ?", at)
      for (let i = 0; i < 20 && (await due()).length; i++) await t.vault.flushOutbox(at)
      expect(await due()).toEqual([])
    }
    const flush = () => deliver(Date.now() + 3_600_000)
    const drain = () => deliver(Date.now() + 24 * 3_600_000)
    const edit = async (id: string, phone: string) => expect((await appPost(`/contacts/recipients/${id}`, t.cookie, { phone })).status).toBe(200)
    const count = async (id: string, outcome: "delivered" | "rts") => expect((await t.vault.recordRecipientCodOutcome(t.tenantId, id, outcome)).ok).toBe(true)
    // D1 refuses for a while: what waits now is retried only after everything that comes later.
    const unreachable = () => rows(t, "UPDATE outbox SET attempts = attempts + 1, next_attempt_at = ? RETURNING id", Date.now() + 5 * 3_600_000)

    // Nothing published yet, so nothing moves.
    await edit(t.recipient, NEW)
    await edit(t.recipient, OLD)
    expect(await rows(t, "SELECT id FROM outbox WHERE topic = 'recipient_risk_index'")).toEqual([])

    // Another contact keeps the old number: only this one's counts leave it.
    const second = (await json<{ item: { id: string } }>(await appPost("/contacts/recipients", t.cookie, { name: "Rina K", phone: OLD, street: "Jl. Kedua No. 2", areaId: DEST, areaLabel: "Tebet Barat" }))).item.id
    await count(t.recipient, "rts")
    await count(t.recipient, "delivered")
    await count(second, "delivered")
    await flush()
    expect(await both()).toEqual([{ d: 2, r: 1 }, null])
    await edit(t.recipient, NEW)
    await flush()
    expect(await both()).toEqual([{ d: 1, r: 0 }, { d: 1, r: 1 }])

    // The last contact leaves the old number while D1 is down, and comes back before the removal was delivered.
    await edit(second, NEW)
    await unreachable()
    await edit(second, OLD)
    await flush()
    await drain()
    expect(await both()).toEqual([{ d: 1, r: 0 }, { d: 1, r: 1 }])

    // A new customer has an outcome on a number whose removal still waits: the late removal does not take it.
    await edit(second, NEW)
    await unreachable()
    const third = (await json<{ item: { id: string } }>(await appPost("/contacts/recipients", t.cookie, { name: "Budi", phone: OLD, street: "Jl. Ketiga No. 3", areaId: DEST, areaLabel: "Tebet Barat" }))).item.id
    await count(third, "rts")
    await flush()
    await drain()
    expect(await both()).toEqual([{ d: 0, r: 1 }, { d: 2, r: 1 }])

    // Erasing them all leaves neither number behind.
    for (const id of [t.recipient, second, third]) {
      await archive(t, "recipients", id)
      expect((await erase(t, "recipients", id)).status).toBe(200)
    }
    await flush()
    expect(await both()).toEqual([null, null])
  })

  it("an edit that lands while an outcome or another edit is being keyed never publishes under the wrong number", async () => {
    const t = await checkoutGerai("gantibareng")
    const edit = (i: GeraiVaultDO, phone: string) => i.contacts(t.tenantId, { op: "update_recipient", id: t.recipient, input: { phone } }, t.userId)
    /** Runs `work`, with an edit to `phone` finished right after `work` made its first HMAC. */
    const during = <R>(phone: string, work: (i: GeraiVaultDO) => Promise<R>) =>
      runInDurableObject(t.vault, async (i: GeraiVaultDO) => {
        const own = i as unknown as { phoneKey?: (p: string) => Promise<string> }
        const real = own.phoneKey!.bind(i)
        own.phoneKey = async (p) => {
          delete own.phoneKey
          const key = await real(p)
          expect((await edit(i, phone)).ok).toBe(true)
          return key
        }
        return work(i)
      })
    const published = async (phone: string, d: number, r: number) => {
      await t.vault.flushOutbox(Date.now() + 3_600_000)
      const stored = (await env.DB.prepare("SELECT phone_hmac AS k, delivered_count AS d, rts_count AS r FROM recipient_risk_index WHERE tenant_id = ?").bind(t.tenantId).all()).results
      expect(stored).toEqual([{ k: await phoneHmac(env.AUTH_SESSION_PEPPER, `62${phone.slice(1)}`), d, r }])
    }
    await t.vault.recordRecipientCodOutcome(t.tenantId, t.recipient, "rts")
    await during("085712340011", (i) => i.recordRecipientCodOutcome(t.tenantId, t.recipient, "delivered"))
    await published("085712340011", 1, 1)
    expect(await during("085712340022", (i) => edit(i, "085712340033"))).toMatchObject({ ok: true, value: { kind: "errors", errors: [{ field: "id" }] } })
    await published("085712340022", 1, 1)
  })
})
