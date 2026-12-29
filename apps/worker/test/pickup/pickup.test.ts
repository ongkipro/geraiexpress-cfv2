// TASK-403 pickup manifest (spec 04 §1): scan guard — wrong courier, cancelled and unpaid-hold block; counter-unpaid
// warns; duplicates and other batches handled; driver fields required; handover records custody `handed_to_courier`;
// Surat Jalan PDF served with initials only.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockScan, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { openClaim } from "../../src/do/gerai-vault/exceptions"
import { publicTrack } from "../../src/do/gerai-vault/minisite"
import { recordCustody, recordProviderObservation } from "../../src/do/gerai-vault/status"
import { mapMengantarCategory } from "@gx/domain/status"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Scan = { data: { scan: { result: string; code?: string; message?: string; warning?: string | null }; batch: { scanned_count: number; missing: unknown[] } } }
async function issue(t: Awaited<ReturnType<typeof checkoutGerai>>, opts: { pay?: boolean; service?: string } = {}) {
  const s = await readyInv(t, opts.service ? { serviceCode: opts.service } : {})
  if (opts.pay !== false) await post(`/shipments/${s}/payment`, t.cookie, { method: "qris" }, `pk-${s}`)
  const r = ((await (await post(`/shipments/${s}/dispatch`, t.cookie, {})).json()) as { data: { awb: string | null } }).data
  return { slug: s, awb: r.awb }
}

type Gerai = Awaited<ReturnType<typeof checkoutGerai>>
const openJt = async (cookie: string) => ((await (await post("/pickup/open", cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
const observe = (t: Gerai, slug: string, mapped: "in_transit" | "cancelled" | "lost") =>
  runInDurableObject(t.vault, (_i, st) => void recordProviderObservation(st.storage.sql, { slug, eventKey: `${mapped}-${slug}`, source: "poll", rawCategory: mapped.toUpperCase(), mapped, eventAt: Date.now(), eventAtText: null }, Date.now()))
const setSlot = (t: Gerai, slug: string, at: number) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET pickup_snapshot_json = json_set(pickup_snapshot_json, '$.slotAt', ?) WHERE slug = ?", at, slug))

describe("pickup manifest", () => {
  it("scan guard: JT batch accepts JT, blocks SiCepat/cancelled/no-AWB, warns on counter-unpaid, dedupes", async () => {
    const t = await checkoutGerai("pickupscan")
    const jt = await issue(t)
    const jtUnpaid = await issue(t, { pay: false })
    const sc = await issue(t, { service: "SiCepat" })
    const cancelled = await issue(t, { pay: false })
    await post(`/shipments/${cancelled.slug}/cancel`, t.cookie, { reason: "salah alamat" })
    mockSeller.balanceIdr = 0
    const held = await issue(t)
    mockSeller.balanceIdr = 1_000_000
    const q = ((await (await appGet("/pickup", t.cookie)).json()) as { data: { groups: Array<{ courier_code: string; ready: number; unpaid: number }> } }).data.groups
    expect(q.find((g) => g.courier_code === "JT")).toMatchObject({ ready: 2, unpaid: 1 })
    const open = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    expect(((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id).toBe(open)
    const scan = async (code: string) => ((await (await post(`/pickup/${open}/scan`, t.cookie, { code })).json()) as Scan).data
    expect((await scan(jt.awb!)).scan).toMatchObject({ result: "added", warning: null })
    expect((await scan(jt.awb!)).scan.result).toBe("duplicate")
    expect((await scan(`INV ${jtUnpaid.slug.toUpperCase()}`)).scan).toMatchObject({ result: "added", warning: "Belum dibayar pelanggan — tagih dulu." })
    expect((await scan(sc.awb!)).scan).toMatchObject({ result: "blocked", code: "WRONG_COURIER", message: "SALAH KURIR! Paket ini milik SiCepat, bukan J&T Express." })
    expect((await scan(cancelled.slug)).scan).toMatchObject({ result: "blocked", code: "CANCELLED" })
    expect((await scan(held.slug)).scan).toMatchObject({ result: "blocked", code: "NO_AWB", message: expect.stringMatching(/^Resi belum terbit karena saldo Mengantar.* Jangan serahkan ke kurir\.$/) })
    // The QR on our own label is a link to the tracking page; the host may be a long custom domain.
    expect((await scan(`https://lacak.${"toko-contoh-panjang-".repeat(3)}example.co.id/lacak/${jt.slug}`)).scan).toMatchObject({ result: "duplicate", slug: jt.slug })
    expect((await scan(`https://contoh.geraimitra.com/kirim/${jt.slug}`)).scan.result).toBe("duplicate")
    expect((await scan(`https://contoh.geraimitra.com/lain/${jt.slug}`)).scan).toMatchObject({ result: "blocked", code: "NOT_FOUND" })
    expect((await scan("JX0000000000")).scan).toMatchObject({ result: "blocked", code: "NOT_FOUND" })
    const v = await scan(jt.awb!)
    expect(v.batch.scanned_count).toBe(2)
  })

  it("scan guard: a parcel whose cancel is not settled is refused at the scan, not only at handover", async () => {
    const t = await checkoutGerai("pickupragu")
    const p = await issue(t, { pay: false })
    mockFaults.deleteOrder = "timeout_before_delete"
    mockFaults.readBack = "timeout"
    await post(`/shipments/${p.slug}/cancel`, t.cookie, { reason: "salah alamat" })
    const open = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    const r = ((await (await post(`/pickup/${open}/scan`, t.cookie, { code: p.awb })).json()) as Scan).data
    expect(r.scan).toMatchObject({ result: "blocked", code: "CANCEL_UNRESOLVED" })
    expect(r.batch.scanned_count).toBe(0)
  })

  it("handover: driver fields required in Indonesian; custody handed_to_courier; no second manifest; Surat Jalan PDF", async () => {
    const t = await checkoutGerai("pickuphand")
    const a = await issue(t)
    const open = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    expect(((await (await post(`/pickup/${open}/handover`, t.cookie, { driverName: "Budi" })).json()) as { error: { code: string } }).error.code).toBe("EMPTY_BATCH")
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.awb })
    const bad = await post(`/pickup/${open}/handover`, t.cookie, { driverName: "B", driverPhone: "021", vehicleNo: "??" })
    expect(((await bad.json()) as { error: { field_errors: Record<string, string> } }).error.field_errors).toEqual({
      driverName: "Nama kurir 2–60 huruf.",
      driverPhone: "Nomor HP kurir tidak valid.",
      vehicleNo: "Nomor polisi tidak valid (contoh: D 1234 ABC).",
      signature: "Minta tanda tangan kurir atau foto Surat Jalan yang sudah ditandatangani.",
    })
    // Upload a signature PNG through the media route.
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const { exports } = await import("cloudflare:workers")
    const { APP } = await import("../webhooks/helpers")
    const up = await exports.default.fetch(`${APP}/api/app/media?purpose=signature`, { method: "POST", headers: { origin: APP, cookie: t.cookie, "content-type": "image/png" }, body: png })
    expect(up.status).toBe(201)
    const sig = ((await up.json()) as { data: { id: string } }).data.id
    const ok = await post(`/pickup/${open}/handover`, t.cookie, { driverName: "Budi Kurir", driverPhone: "0812-9999-0000", vehicleNo: "d 1234 abc", signatureId: sig })
    expect(ok.status).toBe(200)
    const s = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ custody_stage: string; status: string; pickup_batch_id: string }>("SELECT custody_stage, status, pickup_batch_id FROM shipments WHERE slug = ?", a.slug).one())
    expect(s).toEqual({ custody_stage: "handed_to_courier", status: "handed_to_courier", pickup_batch_id: open })
    const b = ((await (await appGet(`/pickup/${open}`, t.cookie)).json()) as { data: { batch: { status: string; driver_vehicle_no: string; driver_phone: string } } }).data.batch
    expect(b).toMatchObject({ status: "handed_over", driver_vehicle_no: "D 1234 ABC", driver_phone: "081299990000" })
    // Closed: scanning again refused; a fresh batch can be opened; the handed INV is blocked there.
    expect((await post(`/pickup/${open}/scan`, t.cookie, { code: a.awb })).status).toBe(409)
    const next = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    expect(next).not.toBe(open)
    expect(((await (await post(`/pickup/${next}/scan`, t.cookie, { code: a.awb })).json()) as Scan).data.scan).toMatchObject({ result: "blocked", code: "ALREADY_HANDED" })
    // The courier's signature can be opened again by this gerai only.
    const hist = ((await (await appGet("/pickup/history", t.cookie)).json()) as { data: { batches: Array<Record<string, unknown>> } }).data.batches[0]!
    expect(hist).toMatchObject({ has_signature: true, has_signed_manifest_photo: false })
    const proof = await appGet(`/pickup/${open}/bukti/tanda-tangan`, t.cookie)
    expect(proof.headers.get("content-type")).toBe("image/png")
    expect(new Uint8Array(await proof.arrayBuffer())).toEqual(png)
    expect((await appGet(`/pickup/${open}/bukti/foto`, t.cookie)).status).toBe(404)
    const other = await checkoutGerai("pickuplain")
    expect((await appGet(`/pickup/${open}/bukti/tanda-tangan`, other.cookie)).status).toBe(404)
    const pdf = await appGet(`/pickup/${open}/surat-jalan.pdf`, t.cookie)
    expect(pdf.headers.get("content-type")).toBe("application/pdf")
    const text = new TextDecoder("latin1").decode(await pdf.arrayBuffer())
    expect(text).toContain("SURAT JALAN")
    expect(text).toContain("Nama: Budi Kurir")
    expect(text).toContain("Sudah ditandatangani di layar")
    expect(text).not.toContain("Rina")
  })

  it("queue, scan list and Surat Jalan show the weight of the label, not the one before the courier rounds", async () => {
    const t = await checkoutGerai("pickupberat")
    const slug = await readyInv(t, { weightGram: 1450 })
    const awb = ((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { awb: string } }).data.awb
    const { groups } = ((await (await appGet("/pickup", t.cookie)).json()) as { data: { groups: Array<{ weight_gram: number }> } }).data
    expect(groups[0]!.weight_gram).toBe(2000)
    const open = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    const scanned = ((await (await post(`/pickup/${open}/scan`, t.cookie, { code: awb })).json()) as { data: { batch: { items: Array<{ weight_gram: number }> } } }).data.batch
    expect(scanned.items[0]!.weight_gram).toBe(2000)
    const text = new TextDecoder("latin1").decode(await (await appGet(`/pickup/${open}/surat-jalan.pdf`, t.cookie)).arrayBuffer())
    expect(text).toContain("Total 1 paket \\267 2 kg")
  })

  it("paper path: the open sheet carries no handover time; an evidence photo alone completes the handover", async () => {
    const t = await checkoutGerai("pickupfoto")
    const a = await issue(t)
    const open = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.awb })
    const sheet = async () => new TextDecoder("latin1").decode(await (await appGet(`/pickup/${open}/surat-jalan.pdf`, t.cookie)).arrayBuffer())
    const before = await sheet()
    expect(before).toContain("sebelum serah terima")
    expect(before).toContain("Waktu serah: ________________")
    const { exports } = await import("cloudflare:workers")
    const { APP } = await import("../webhooks/helpers")
    const upload = async (purpose: string) => {
      const up = await exports.default.fetch(`${APP}/api/app/media?purpose=${purpose}`, { method: "POST", headers: { origin: APP, cookie: t.cookie, "content-type": "image/jpeg" }, body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]) })
      return ((await up.json()) as { data: { id: string } }).data.id
    }
    const driver = { driverName: "Budi Kurir", driverPhone: "0812-9999-0000", vehicleNo: "D 1234 ABC" }
    // Media of another purpose is not proof of a signed sheet.
    expect((await post(`/pickup/${open}/handover`, t.cookie, { ...driver, photoId: await upload("return_photo") })).status).toBe(422)
    expect((await post(`/pickup/${open}/handover`, t.cookie, { ...driver, photoId: await upload("evidence") })).status).toBe(200)
    const b = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ status: string; signature_r2_key: string | null; photo: string | null }>("SELECT status, signature_r2_key, signed_manifest_photo_r2_key AS photo FROM pickup_batches WHERE id = ?", open).one())
    expect(b).toMatchObject({ status: "handed_over", signature_r2_key: null })
    expect(b.photo).toContain("/evidence/")
    expect(await sheet()).not.toContain("sebelum serah terima")
  })

  type Group = { courier_code: string; ready: number; drop_off: number; next_slot_at: number | null; next_slot_count: number; overdue: Array<{ slug: string; at: number }> }
  const groupsOf = async (cookie: string) => ((await (await appGet("/pickup", cookie)).json()) as { data: { groups: Group[] } }).data.groups

  it("queue: the next booked slot with its count; a passed one is listed apart and hides nothing; the courier that comes first is first", async () => {
    const t = await checkoutGerai("pickupslot")
    const [a, b, c, sc] = [await issue(t), await issue(t), await issue(t), await issue(t, { service: "SiCepat" })]
    const now = Date.now()
    const H = 3_600_000
    await setSlot(t, a.slug, now + 6 * H)
    await setSlot(t, b.slug, now + 6 * H)
    await setSlot(t, c.slug, now + 8 * H)
    await setSlot(t, sc.slug, now + 2 * H)
    // The slot rows are shared by couriers and are deleted (refused for one, a day old): the INV keeps its own time.
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("DELETE FROM pickup_time_slots"))
    let g = await groupsOf(t.cookie)
    expect(g.map((x) => x.courier_code)).toEqual(["SiCepat", "JT"])
    expect(g[1]).toMatchObject({ ready: 3, next_slot_at: now + 6 * H, next_slot_count: 2, overdue: [] })
    await setSlot(t, a.slug, now - 41 * H)
    g = await groupsOf(t.cookie)
    expect(g.map((x) => x.courier_code)).toEqual(["JT", "SiCepat"])
    expect(g[0]).toMatchObject({ next_slot_at: now + 6 * H, next_slot_count: 1, overdue: [{ slug: a.slug, at: now - 41 * H }] })
    await setSlot(t, b.slug, now - 1 * H)
    await setSlot(t, c.slug, now - 1 * H)
    expect((await groupsOf(t.cookie))[0]).toMatchObject({ next_slot_at: null, next_slot_count: 0 })
  })

  it("the booked slot is on the issue answer and the detail until handover; an INV issued before it was stored reads the slot row", async () => {
    const t = await checkoutGerai("pickupjadwal")
    type P = { pickup: { drop_off: boolean; slot_at: number | null } | null }
    const detail = async (slug: string) => ((await (await appGet(`/shipments/${slug}`, t.cookie)).json()) as { data: P }).data.pickup
    const s = await readyInv(t, {})
    await post(`/shipments/${s}/payment`, t.cookie, { method: "qris" }, `pk-${s}`)
    const issued = ((await (await post(`/shipments/${s}/dispatch`, t.cookie, {})).json()) as { data: P }).data.pickup
    const booked = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ at: number }>("SELECT starts_at AS at FROM pickup_time_slots").one().at)
    expect(issued).toEqual({ drop_off: false, slot_at: booked })
    expect(await detail(s)).toEqual(issued)
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET pickup_snapshot_json = json_remove(pickup_snapshot_json, '$.slotAt') WHERE slug = ?", s))
    expect(await detail(s)).toEqual(issued)
    const open = await openJt(t.cookie)
    await post(`/pickup/${open}/scan`, t.cookie, { code: s })
    await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })
    expect(await detail(s)).toBeNull()
  })

  it("drop-off parcels are counted as the order was made, not as the setting stands today", async () => {
    const t = await checkoutGerai("pickupantar")
    const mode = (m: string) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("INSERT INTO tenant_courier_prefs (tenant_id, courier_code, enabled, pickup_mode, updated_at, updated_by) VALUES (?, 'SiCepat', 1, ?, 1, 'test') ON CONFLICT(tenant_id, courier_code) DO UPDATE SET pickup_mode = excluded.pickup_mode", t.tenantId, m))
    await mode("drop_off_only")
    const a = await issue(t, { service: "SiCepat" })
    expect((await groupsOf(t.cookie))[0]).toMatchObject({ courier_code: "SiCepat", ready: 1, drop_off: 1, next_slot_at: null })
    await mode("scheduled_pickup")
    await issue(t, { service: "SiCepat" })
    expect((await groupsOf(t.cookie))[0]).toMatchObject({ ready: 2, drop_off: 1, next_slot_count: 1 })
    expect(((await (await appGet(`/shipments/${a.slug}`, t.cookie)).json()) as { data: { pickup: unknown } }).data.pickup).toEqual({ drop_off: true, slot_at: null })
    // Nobody comes for it, whatever slot its record still holds: neither the next slot nor a missed one.
    const later = (await groupsOf(t.cookie))[0]!.next_slot_at
    for (const at of [Date.now() + 60_000, Date.now() - 60_000]) {
      await setSlot(t, a.slug, at)
      expect((await groupsOf(t.cookie))[0]).toMatchObject({ drop_off: 1, next_slot_at: later, next_slot_count: 1, overdue: [] })
    }
  })

  it("a handover signs only for the parcels on its screen: another device's scan refuses it and records nothing", async () => {
    const t = await checkoutGerai("pickupduahp")
    const [a, b] = [await issue(t), await issue(t)]
    const open = await openJt(t.cookie)
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.slug })
    await post(`/pickup/${open}/scan`, t.cookie, { code: b.slug }) // the other device
    const send = async (slugs: string[]) => post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch", slugs })
    const r = await send([a.slug])
    expect(r.status).toBe(409)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("BATCH_CHANGED")
    // One taken out and another added: the count is equal, the parcels are not.
    expect((await send([a.slug, "zzzzzz2"])).status).toBe(409)
    expect(((await (await appGet(`/pickup/${open}`, t.cookie)).json()) as { data: { batch: { status: string } } }).data.batch.status).toBe("open")
    // Every parcel taken out elsewhere is a changed sheet too, so the signed screen reads it again.
    const refusal = async (slugs: string[]) => { const x = await send(slugs); return [x.status, ((await x.json()) as { error: { code: string } }).error.code] }
    for (const x of [a, b]) await post(`/pickup/${open}/unscan`, t.cookie, { slug: x.slug })
    expect(await refusal([a.slug, b.slug])).toEqual([409, "BATCH_CHANGED"])
    expect(await refusal([])).toEqual([422, "EMPTY_BATCH"])
    for (const x of [a, b]) await post(`/pickup/${open}/scan`, t.cookie, { code: x.slug })
    expect((await send([b.slug, a.slug])).status).toBe(200)
  })

  it("branch drop-off needs no driver fields and still records custody", async () => {
    const t = await checkoutGerai("pickupcabang")
    const a = await issue(t)
    const open = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.slug })
    expect((await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })).status).toBe(200)
    const s = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ custody_stage: string }>("SELECT custody_stage FROM shipments WHERE slug = ?", a.slug).one().custody_stage)
    expect(s).toBe("handed_to_courier")
  })

  it("an INV cancelled after scanning leaves the open manifest; one the courier cancelled blocks handover until it is taken out", async () => {
    const t = await checkoutGerai("pickupbatal")
    const a = await issue(t, { pay: false })
    const b = await issue(t)
    const c = await issue(t)
    const open = await openJt(t.cookie)
    for (const x of [a, b, c]) await post(`/pickup/${open}/scan`, t.cookie, { code: x.slug })
    expect((await post(`/shipments/${a.slug}/cancel`, t.cookie, { reason: "batal kirim" })).status).toBe(200)
    const items = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ slug: string }>("SELECT slug FROM pickup_batch_items WHERE batch_id = ?", open).toArray().map((r) => r.slug))
    expect(items.sort()).toEqual([b.slug, c.slug].sort())
    await observe(t, b.slug, "cancelled")
    const h = await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })
    expect(h.status).toBe(409)
    expect(((await h.json()) as { error: { code: string; message: string } }).error).toMatchObject({
      code: "ITEM_NOT_READY",
      message: `INV ${b.slug.toUpperCase()} sudah dibatalkan atau statusnya berubah. Tekan Keluarkan di sebelah INV itu, lalu selesaikan Surat Jalan.`,
    })
    await post(`/pickup/${open}/unscan`, t.cookie, { slug: b.slug })
    expect((await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })).status).toBe(200)
  })

  it("DESK-03: the courier's own scan may come first; the parcel can still be scanned and handed over", async () => {
    const t = await checkoutGerai("pickupduluan")
    const a = await issue(t)
    const b = await issue(t)
    const lost = await issue(t)
    const open = await openJt(t.cookie)
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.awb })
    await observe(t, a.slug, "in_transit")
    await observe(t, b.slug, "in_transit")
    await observe(t, lost.slug, "lost")
    const scan = async (code: string | null) => ((await (await post(`/pickup/${open}/scan`, t.cookie, { code })).json()) as Scan).data.scan
    expect(await scan(b.awb)).toMatchObject({ result: "added" })
    expect(await scan(lost.awb)).toMatchObject({ result: "blocked", code: "NOT_READY" })
    expect((await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })).status).toBe(200)
    const rows = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ status: string; custody_stage: string; pickup_batch_id: string }>("SELECT status, custody_stage, pickup_batch_id FROM shipments WHERE slug IN (?, ?)", a.slug, b.slug).toArray())
    expect(rows).toEqual([1, 2].map(() => ({ status: "in_transit", custody_stage: "handed_to_courier", pickup_batch_id: open })))
    const pdf = new TextDecoder("latin1").decode(await (await appGet(`/pickup/${open}/surat-jalan.pdf`, t.cookie)).arrayBuffer())
    expect(pdf).toContain(a.awb!)
    expect(pdf).toContain(b.awb!)
  })

  it("DESK-04: an unfinished Surat Jalan stays in the queue when none of its courier's parcels waits any more", async () => {
    const t = await checkoutGerai("pickupsisa")
    const a = await issue(t)
    const sc = await issue(t, { service: "SiCepat" })
    const open = await openJt(t.cookie)
    await post("/pickup/open", t.cookie, { courier: "SiCepat" }) // nothing scanned: adds no group
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.awb })
    await observe(t, a.slug, "in_transit")
    await observe(t, sc.slug, "in_transit")
    const groups = ((await (await appGet("/pickup", t.cookie)).json()) as { data: { groups: Array<Record<string, unknown>> } }).data.groups
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ courier_code: "JT", ready: 0, weight_gram: 0, open_batch: open, scanned: 1, next_slot_at: null, pickup_cutoff: null })
  })

  it("DESK-13: `belum dibayar` follows the payment while the batch is open and is frozen at handover", async () => {
    const t = await checkoutGerai("pickupbayar")
    const a = await issue(t, { pay: false })
    const open = await openJt(t.cookie)
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.awb })
    const unpaid = async () => ((await (await appGet(`/pickup/${open}`, t.cookie)).json()) as { data: { batch: { items: Array<{ unpaid_warning: number }> } } }).data.batch.items[0]!.unpaid_warning
    expect(await unpaid()).toBe(1)
    await post(`/shipments/${a.slug}/payment`, t.cookie, { method: "qris" }, `pk-${a.slug}-1`)
    expect(await unpaid()).toBe(0)
    await post(`/shipments/${a.slug}/payment`, t.cookie, { op: "void_payment", reason: "salah cara bayar" }, `pk-${a.slug}-2`)
    expect(await unpaid()).toBe(1)
    await post(`/shipments/${a.slug}/payment`, t.cookie, { method: "qris" }, `pk-${a.slug}-3`)
    expect((await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })).status).toBe(200)
    await post(`/shipments/${a.slug}/payment`, t.cookie, { op: "void_payment", reason: "salah cara bayar" }, `pk-${a.slug}-4`)
    expect(await unpaid()).toBe(0)
  })

  it("DESK-08: the INV names its Surat Jalan, and the history pages on the server with the true total", async () => {
    const t = await checkoutGerai("pickuparsip")
    const a = await issue(t)
    const open = await openJt(t.cookie)
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.awb })
    await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })
    const at = Date.now() + 1000
    // 30 newer ones, all at the same instant: the id decides the order, so no row is repeated or lost between pages.
    await runInDurableObject(t.vault, (_i, st) => {
      for (let i = 0; i < 30; i++) st.storage.sql.exec("INSERT INTO pickup_batches (id, tenant_id, courier_code, status, scanned_count, handed_over_at, created_by, created_at) VALUES (?, ?, 'JT', 'handed_over', 1, ?, 'x', ?)", crypto.randomUUID(), t.tenantId, at, at)
    })
    const page = async (n: number) => ((await (await appGet(`/pickup/history?page=${n}`, t.cookie)).json()) as { data: { batches: Array<{ id: string }>; total: number; page: number; pageSize: number; totalPages: number } }).data
    const [one, two] = [await page(1), await page(2)]
    expect(one).toMatchObject({ total: 31, page: 1, pageSize: 20, totalPages: 2 })
    expect(one.batches).toHaveLength(20)
    expect(two.batches.at(-1)!.id).toBe(open)
    expect(new Set([...one.batches, ...two.batches].map((b) => b.id)).size).toBe(31)
    expect((await page(9)).page).toBe(2)
    const d = ((await (await appGet(`/shipments/${a.slug}`, t.cookie)).json()) as { data: { shipment: { pickup_batch_id: string } } }).data
    expect(d.shipment.pickup_batch_id).toBe(open)
    expect((await appGet(`/pickup/${open}`, t.cookie)).status).toBe(200)
    const other = await checkoutGerai("pickuparsiplain")
    expect((await appGet(`/pickup/${open}`, other.cookie)).status).toBe(404)
    expect(((await (await appGet("/pickup/history", other.cookie)).json()) as { data: { total: number } }).data.total).toBe(0)
  })

  it("FACTS-04: the queue says when a parcel was issued after the courier's same-day cut-off", async () => {
    const t = await checkoutGerai("pickupbatas")
    const sc = await issue(t, { service: "SiCepat" })
    const wib = (ms: number, hour: number) => Math.floor((ms + 7 * 3_600_000) / 86_400_000) * 86_400_000 + (hour - 7) * 3_600_000
    const now = Date.now()
    const set = (issuedAt: number, slotAt: number) =>
      runInDurableObject(t.vault, (_i, st) => {
        st.storage.sql.exec("UPDATE shipments SET issued_at = ?, pickup_snapshot_json = json_set(pickup_snapshot_json, '$.slotAt', ?) WHERE slug = ?", issuedAt, slotAt, sc.slug)
      })
    const cutoff = async () => ((await (await appGet("/pickup", t.cookie)).json()) as { data: { groups: Array<{ pickup_cutoff: unknown }> } }).data.groups[0]!.pickup_cutoff
    await set(wib(now, 13), wib(now, 15))
    expect(await cutoff()).toEqual({ hour: 12, late: true })
    await set(wib(now, 13), wib(now, 15) + 86_400_000)
    expect(await cutoff()).toBeNull()
    await set(wib(now, 13), wib(now, 15))
    // Nobody waits for that slot any more once its pickup failed: the list below the line says so.
    await runInDurableObject(t.vault, (_i, st) => void recordProviderObservation(st.storage.sql, { slug: sc.slug, eventKey: `gagal-${sc.slug}`, source: "webhook", rawCategory: "PICKUP FAILED", mapped: mapMengantarCategory("PICKUP FAILED"), eventAt: now, eventAtText: null }, now))
    expect(await cutoff()).toBeNull()
  })
})

describe("Penjemputan gagal (ORDER-06)", () => {
  type T = Awaited<ReturnType<typeof checkoutGerai>>
  const event = (t: T, slug: string, category: string, at: number, source: "webhook" | "poll" = "webhook") =>
    runInDurableObject(t.vault, (_i, s) => void recordProviderObservation(s.storage.sql, { slug, eventKey: `${category}-${slug}-${at}`, source, rawCategory: category, mapped: mapMengantarCategory(category), eventAt: at, eventAtText: null }, Date.now()))
  type Failed = { slug: string; awb: string | null; at: number }
  const queue = async (cookie: string) => ((await (await appGet("/pickup", cookie)).json()) as { data: { groups: Array<{ courier_code: string; ready: number; pickup_failed: Failed[] }> } }).data.groups
  const chips = async (cookie: string) => ((await (await appGet("/shipments?tab=pickup", cookie)).json()) as { data: { items: Array<{ slug: string; status: string; pickup_failed_at: number | null }> } }).data.items.filter((r) => r.pickup_failed_at !== null)

  it("the newest courier event decides, in any order of arrival; the count equals the chips; other gerai see nothing", async () => {
    const t = await checkoutGerai("jemputgagal")
    const other = await checkoutGerai("jemputlain")
    await issue(other)
    const [a, b, c, d, sc] = [await issue(t), await issue(t), await issue(t), await issue(t), await issue(t, { service: "SiCepat" })]
    const now = Date.now()
    await event(t, a.slug, "PICKUP FAILED", now + 60_000)
    // Out of order: the older "waiting" news arrives after the failure, and has no say.
    await event(t, b.slug, "pickup_failed_api", now + 120_000)
    await event(t, b.slug, "PENDING PICKUP", now + 60_000)
    // A newer booking, or the parcel collected, clears it; also when that news arrived first.
    await event(t, c.slug, "PENDING PICKUP", now + 180_000)
    await event(t, c.slug, "PICKUP FAILED", now + 60_000)
    await event(t, d.slug, "PICKUP FAILED", now + 60_000)
    await event(t, d.slug, "PICKED UP", now + 180_000)
    await event(t, sc.slug, "PICKUP FAILED", now + 60_000)
    const q = await queue(t.cookie)
    expect(q.find((g) => g.courier_code === "JT")).toMatchObject({ ready: 3, pickup_failed: [{ slug: a.slug, awb: a.awb, at: now + 60_000 }, { slug: b.slug, awb: b.awb, at: now + 120_000 }] })
    expect(q.find((g) => g.courier_code === "SiCepat")!.pickup_failed.map((f) => f.slug)).toEqual([sc.slug])
    const rows = await chips(t.cookie)
    expect(rows.map((r) => [r.slug, r.pickup_failed_at]).sort()).toEqual(q.flatMap((g) => g.pickup_failed.map((f) => [f.slug, f.at])).sort())
    // The status mapping stays (DEC-261).
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(["ready_for_pickup"]))
    expect((await queue(other.cookie)).flatMap((g) => g.pickup_failed)).toEqual([])
  })

  it("a pickup that failed before its booked hour no longer counts for the next slot", async () => {
    const t = await checkoutGerai("jemputawal")
    const [a, b] = [await issue(t), await issue(t)]
    const now = Date.now()
    const H = 3_600_000
    await setSlot(t, a.slug, now + H)
    await setSlot(t, b.slug, now + 5 * H)
    expect((await queue(t.cookie))[0]).toMatchObject({ next_slot_at: now + H, next_slot_count: 1, pickup_failed: [] })
    await event(t, a.slug, "PICKUP FAILED", now)
    expect((await queue(t.cookie))[0]).toMatchObject({ ready: 2, next_slot_at: now + 5 * H, next_slot_count: 1, pickup_failed: [{ slug: a.slug, at: now }], overdue: [] })
    await event(t, b.slug, "PICKUP FAILED", now)
    expect((await queue(t.cookie))[0]).toMatchObject({ next_slot_at: null, next_slot_count: 0 })
    // A new booking is waited for again.
    await event(t, a.slug, "PENDING PICKUP", now + 60_000)
    expect((await queue(t.cookie))[0]).toMatchObject({ next_slot_at: now + H, next_slot_count: 1 })
  })

  it("polled news: the order's own status names the newest scan, also for couriers that send their own codes or none", async () => {
    const t = await checkoutGerai("jemputpoll")
    const base = Date.now()
    const wib = (at: number) => new Date(at + 7 * 3600_000).toISOString().replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}).*$/, "$3-$2-$1 $4")
    const order = async (service: string) => {
      const { slug, awb } = await issue(t, { service })
      return { slug, order: [...mockCreated.values()].find((o) => o.cnote_no === awb)! }
    }
    const news = (o: { order: { status: string; courier: string; history: unknown[] } }, category: string, at: number, scan = true) => {
      Object.assign(o.order, { status: category, statusCategory: category })
      if (scan) o.order.history.push(mockScan(o.order.courier, category, wib(at)))
    }
    const [jne, idx, sicepat, silent] = [await order("JNE"), await order("iDexpress"), await order("SiCepat"), await order("SiCepat")]
    news(jne, "PICKUP FAILED", base + 10 * 60_000)
    news(idx, "PICKUP FAILED", base + 10 * 60_000)
    news(sicepat, "PICKUP_FAILED_API", base + 10 * 60_000)
    // The order's status changed without a scan: nothing says when, so the list says nothing.
    news(silent, "PICKUP FAILED", base, false)
    await t.vault.pollStatus(t.tenantId, base + 15 * 60_000)
    expect((await chips(t.cookie)).map((r) => r.slug).sort()).toEqual([jne.slug, idx.slug, sicepat.slug].sort())
    // JNE took a new booking.
    news(jne, "PENDING PICKUP", base + 20 * 60_000)
    await t.vault.pollStatus(t.tenantId, base + 25 * 60_000)
    expect((await chips(t.cookie)).map((r) => r.slug).sort()).toEqual([idx.slug, sicepat.slug].sort())
  })

  it("an event without a category is no news; the handover clears it", async () => {
    const t = await checkoutGerai("jemputserah")
    const a = await issue(t)
    const now = Date.now()
    await event(t, a.slug, "PICKUP FAILED", now + 60_000)
    await event(t, a.slug, " ", now + 120_000, "poll")
    expect((await chips(t.cookie)).map((r) => r.slug)).toEqual([a.slug])
    await runInDurableObject(t.vault, (_i, s) => void recordCustody(s.storage.sql, { slug: a.slug, stage: "handed_to_courier", eventKey: `serah-${a.slug}` }, Date.now()))
    expect(await queue(t.cookie)).toEqual([])
    expect(((await (await appGet("/shipments", t.cookie)).json()) as { data: { items: Array<{ pickup_failed_at: number | null }> } }).data.items).toMatchObject([{ pickup_failed_at: null }])
  })

  it("a hub scan takes the INV out of the pickup queue and ends the cancel; `ON PROCESS`, which SiCepat sends for a booking, does neither", async () => {
    const t = await checkoutGerai("jemputhub")
    const [seen, booked] = [await issue(t, { pay: false }), await issue(t, { pay: false })]
    await event(t, seen.slug, "IN WAREHOUSE", Date.now() + 60_000)
    await event(t, booked.slug, "ON PROCESS", Date.now() + 60_000)
    expect(await queue(t.cookie)).toMatchObject([{ courier_code: "JT", ready: 1 }])
    const waiting = ((await (await appGet("/shipments?tab=pickup", t.cookie)).json()) as { data: { items: Array<{ slug: string }> } }).data.items
    expect(waiting.map((r) => r.slug)).toEqual([booked.slug])
    const cancel = async (slug: string) => (await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "batal kirim" })).status
    expect([await cancel(seen.slug), await cancel(booked.slug)]).toEqual([409, 200])
  })
})

describe("DESK-09 Paket Masih di Gerai", () => {
  const REASON = "Kurir meninggalkan paket besar"
  const undo = async (t: Gerai, slug: string, reason: unknown = REASON, cookie = t.cookie) => {
    const r = await post(`/shipments/${slug}/still-here`, cookie, { reason })
    return { status: r.status, code: ((await r.json()) as { error?: { code: string } }).error?.code ?? null }
  }
  const handed = async (t: Gerai, n: number) => {
    const invs = []
    for (let i = 0; i < n; i++) invs.push(await issue(t, { pay: false }))
    const open = await openJt(t.cookie)
    for (const x of invs) await post(`/pickup/${open}/scan`, t.cookie, { code: x.awb })
    expect((await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })).status).toBe(200)
    return { invs, open }
  }
  const ship = (t: Gerai, slug: string) => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ status: string; custody_stage: string; pickup_batch_id: string | null }>("SELECT status, custody_stage, pickup_batch_id FROM shipments WHERE slug = ?", slug).one())
  const HOME = { status: "ready_for_pickup", custody_stage: "none", pickup_batch_id: null }

  it("the INV waits again and can be scanned or cancelled; the signed sheet keeps its line and count; audited", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("masihgerai")
    const { invs: [a, b, c], open } = await handed(t, 3)
    expect(await undo(t, a!.slug, "besar")).toMatchObject({ status: 200 }) // exactly five characters
    expect(await undo(t, b!.slug)).toMatchObject({ status: 200 })
    expect(await ship(t, a!.slug)).toEqual(HOME)
    expect(await undo(t, a!.slug)).toEqual({ status: 409, code: "NOT_HANDED" })
    const batch = async (id: string) => ((await (await appGet(`/pickup/${id}`, t.cookie)).json()) as { data: { batch: { scanned_count: number; undone_count: number; items: Array<{ slug: string; undone_at: number | null }>; missing: Array<{ slug: string }> } } }).data.batch
    const old = await batch(open)
    expect(old).toMatchObject({ scanned_count: 3, undone_count: 2 })
    expect(old.items.filter((i) => i.undone_at !== null).map((i) => i.slug).sort()).toEqual([a!.slug, b!.slug].sort())
    const pdf = new TextDecoder("latin1").decode(await (await appGet(`/pickup/${open}/surat-jalan.pdf`, t.cookie)).arrayBuffer())
    for (const x of [a, b, c]) expect(pdf).toContain(x!.awb!)
    expect(pdf).toContain("Total 3 paket")
    expect(pdf.match(/dibatalkan dari serah terima/g)).toHaveLength(3) // two lines and the note under the total
    // A second manifest takes it, once.
    const next = await openJt(t.cookie)
    expect((await batch(next)).missing.map((m) => m.slug).sort()).toEqual([a!.slug, b!.slug].sort())
    expect(((await (await post(`/pickup/${next}/scan`, t.cookie, { code: a!.awb })).json()) as Scan).data.scan.result).toBe("added")
    expect((await batch(next)).missing.map((m) => m.slug)).toEqual([b!.slug])
    expect((await post(`/shipments/${b!.slug}/cancel`, t.cookie, { reason: "batal kirim" })).status).toBe(200)
    expect((await post(`/pickup/${next}/handover`, t.cookie, { mode: "dropped_at_branch" })).status).toBe(200)
    expect(await ship(t, a!.slug)).toEqual({ status: "handed_to_courier", custody_stage: "handed_to_courier", pickup_batch_id: next })
    expect((await batch(open)).scanned_count).toBe(3)
    expect(((await (await appGet("/pickup/history", t.cookie)).json()) as { data: { batches: Array<{ id: string; undone_count: number }> } }).data.batches.find((x) => x.id === open)?.undone_count).toBe(2)
    const audits = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ m: string }>("SELECT metadata_json AS m FROM audit_logs WHERE action = 'pickup.handover_undone' ORDER BY rowid").toArray().map((x) => JSON.parse(x.m) as unknown))
    expect(audits).toEqual([{ slug: a!.slug, batchId: open, reason: "besar" }, { slug: b!.slug, batchId: open, reason: REASON }])
  })

  it("owner only, with a reason, in its own gerai: route and object refuse a Kasir; another gerai knows no such INV", async () => {
    const t = await checkoutGerai("masihhak")
    const other = await checkoutGerai("masihlain")
    const { invs: [a] } = await handed(t, 1)
    const k = await appUser("kasir.masih@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect((await undo(t, a!.slug, REASON, k.cookie)).status).toBe(403)
    expect(await t.vault.pickupOp(t.tenantId, k.id, { op: "undo", slug: a!.slug, reason: REASON, role: "cashier" })).toMatchObject({ ok: false, error: { status: 403, code: "OWNER_ONLY" } })
    for (const bad of [null, "  abc ", "x".repeat(201)]) expect(await undo(t, a!.slug, bad)).toEqual({ status: 422, code: "REASON_REQUIRED" })
    expect(await undo(other, a!.slug)).toEqual({ status: 404, code: "NOT_FOUND" })
    expect((await ship(t, a!.slug)).custody_stage).toBe("handed_to_courier")
  })

  it("refused once the courier has it: a mapped scan, a hub scan, a transit scan that moves no status, a cancellation", async () => {
    const t = await checkoutGerai("masihkurir")
    const { invs: [a, b, c, d] } = await handed(t, 4)
    await observe(t, a!.slug, "in_transit")
    const scan = (slug: string, rawCategory: string) => runInDurableObject(t.vault, (_i, st) => void recordProviderObservation(st.storage.sql, { slug, eventKey: `gudang-${slug}`, source: "webhook", rawCategory, mapped: null, eventAt: Date.now(), eventAtText: null }, Date.now()))
    await scan(b!.slug, "In Warehouse")
    await scan(d!.slug, "On Process")
    await observe(t, c!.slug, "cancelled")
    for (const x of [a, b, c, d]) expect(await undo(t, x!.slug)).toEqual({ status: 409, code: "COURIER_HAS_IT" })
    expect(await ship(t, b!.slug)).toMatchObject({ status: "in_transit", custody_stage: "handed_to_courier" })
    expect(await ship(t, d!.slug)).toMatchObject({ status: "handed_to_courier", custody_stage: "handed_to_courier" })
  })

  it.each([
    ["category", "MISSING", null],
    ["category", " parcel lost ", null],
    ["text", "UNDELIVERED", "PARCEL LOST"],
  ])("refused once the courier reported the parcel lost, as %s %s, also when a booking status follows", async (_as, rawCategory, statusText) => {
    const t = await checkoutGerai(`masihhilang${rawCategory.trim().length}${statusText ? "t" : ""}`)
    const { invs: [a] } = await handed(t, 1)
    const see = (eventKey: string, category: string, text: string | null, mapped: "ready_for_pickup" | null, eventAt: number) =>
      runInDurableObject(t.vault, (_i, st) => void recordProviderObservation(st.storage.sql, { slug: a!.slug, eventKey, source: "webhook", rawCategory: category, statusText: text, mapped, eventAt, eventAtText: null }, Date.now()))
    await see("hilang", rawCategory, statusText, null, Date.now())
    expect(await undo(t, a!.slug)).toEqual({ status: 409, code: "COURIER_HAS_IT" })
    await see("antre", "PENDING PICKUP", null, "ready_for_pickup", Date.now() + 60_000)
    expect(await undo(t, a!.slug)).toEqual({ status: 409, code: "COURIER_HAS_IT" })
    expect((await ship(t, a!.slug)).custody_stage).toBe("handed_to_courier")
  })

  it("a paid INV the courier reported lost before our handover: the cancel says no before the payment is touched", async () => {
    const t = await checkoutGerai("hilangbatal")
    const a = await issue(t)
    await runInDurableObject(t.vault, (_i, st) => void recordProviderObservation(st.storage.sql, { slug: a.slug, eventKey: "hilang", source: "webhook", rawCategory: "MISSING", mapped: null, eventAt: Date.now(), eventAtText: null }, Date.now()))
    const r = await post(`/shipments/${a.slug}/cancel`, t.cookie, { reason: "batal kirim" })
    expect([r.status, ((await r.json()) as { error: { code: string } }).error.code]).toEqual([409, "CANNOT_CANCEL"])
  })

  it("a courier scan and the owner's press at the same moment: the first one in decides, and the INV never ends between two states", async () => {
    const t = await checkoutGerai("masihbalap")
    const { invs: [a, b] } = await handed(t, 2)
    // The scan is in the object before the press.
    const [, first] = await Promise.all([observe(t, a!.slug, "in_transit"), undo(t, a!.slug)])
    expect(first).toEqual({ status: 409, code: "COURIER_HAS_IT" })
    expect(await ship(t, a!.slug)).toMatchObject({ status: "in_transit", custody_stage: "handed_to_courier" })
    // The press comes first: the later scan still moves the INV, and it may still go on a Surat Jalan (DESK-03).
    expect((await undo(t, b!.slug)).status).toBe(200)
    await observe(t, b!.slug, "in_transit")
    expect(await ship(t, b!.slug)).toEqual({ status: "in_transit", custody_stage: "none", pickup_batch_id: null })
    expect(((await (await post(`/pickup/${await openJt(t.cookie)}/scan`, t.cookie, { code: b!.awb })).json()) as Scan).data.scan.result).toBe("added")
  })

  it("a courier webhook that is stored but not applied yet also comes first; news of another parcel does not matter", async () => {
    const t = await checkoutGerai("masihantre")
    const { invs: [a, b] } = await handed(t, 2)
    await runInDurableObject(t.vault, (_i, st) =>
      void st.storage.sql.exec("INSERT INTO webhook_inbox (event_key, provider_timestamp_raw, provider_event_at, received_at, raw_body, state) VALUES ('w1', '1', ?1, ?1, ?2, 'received')", Date.now(), JSON.stringify({ cnote_no: a!.awb, status_category: "PICKED UP", status: "PICKED UP" })))
    expect(await undo(t, a!.slug)).toEqual({ status: 409, code: "COURIER_NEWS_PENDING" })
    expect((await undo(t, b!.slug)).status).toBe(200)
    expect(await t.vault.applyWebhook(t.tenantId, "w1")).toMatchObject({ ok: true, value: { state: "applied", status: "in_transit" } })
    expect(await undo(t, a!.slug)).toEqual({ status: 409, code: "COURIER_HAS_IT" })
  })

  it("the customer page and the claim clock forget the handover that did not happen", async () => {
    const t = await checkoutGerai("masihlacak")
    const { invs: [a, b] } = await handed(t, 2)
    const labels = (slug: string) => runInDurableObject(t.vault, (_i, st) => publicTrack(st.storage.sql, slug)?.timeline.map((e) => e.label) ?? [])
    expect(await labels(a!.slug)).toContain("Sudah diserahkan ke kurir")
    await undo(t, a!.slug)
    expect(await labels(a!.slug)).toEqual([])
    expect(await labels(b!.slug)).toContain("Sudah diserahkan ke kurir")
    // SAP counts a lost parcel from the pickup: without one, no window runs yet.
    const deadline = (slug: string) =>
      runInDurableObject(t.vault, (_i, st) => {
        st.storage.sql.exec("UPDATE shipments SET courier_code = 'Sap', issued_at = issued_at - 5 * 86400000 WHERE slug = ?", slug)
        const r = openClaim(st.storage.sql, t.tenantId, { slug, kind: "hilang", note: null, evidence: [], actorId: "u" }, Date.now())
        return r.ok ? r.value.deadline_at : 0
      })
    expect(await deadline(a!.slug)).toBeNull()
    expect(await deadline(b!.slug)).toBeGreaterThan(Date.now())
  })
})
