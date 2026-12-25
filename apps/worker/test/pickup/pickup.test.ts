// TASK-403 pickup manifest (spec 04 §1): scan guard — wrong courier, cancelled and unpaid-hold block; counter-unpaid
// warns; duplicates and other batches handled; driver fields required; handover records custody `handed_to_courier`;
// Surat Jalan PDF served with initials only.
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockScan, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appGet } from "../webhooks/helpers"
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
    expect((await scan(sc.awb!)).scan).toMatchObject({ result: "blocked", code: "WRONG_COURIER", message: "SALAH KURIR! Paket ini milik SiCepat, bukan J&T." })
    expect((await scan(cancelled.slug)).scan).toMatchObject({ result: "blocked", code: "CANCELLED" })
    expect((await scan(held.slug)).scan).toMatchObject({ result: "blocked", code: "NO_AWB", message: expect.stringMatching(/^Resi belum terbit karena saldo Mengantar.* Jangan serahkan ke kurir\.$/) })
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
    expect(text).not.toContain("Rina")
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

  it("queue shows the earliest slot the waiting INVs were booked on, never an unrelated slot; drop-off has none", async () => {
    const t = await checkoutGerai("pickupslot")
    const slot = async () => ((await (await appGet("/pickup", t.cookie)).json()) as { data: { groups: Array<{ courier_code: string; next_slot_at: number | null }> } }).data.groups
    const sql = <T>(fn: (s: SqlStorage) => T) => runInDurableObject(t.vault, (_i, st) => fn(st.storage.sql))
    const a = await issue(t)
    const booked = await sql((s) => s.exec<{ starts_at: number; time_id: string }>("SELECT starts_at, time_id FROM pickup_time_slots").one())
    // A reserved slot no waiting INV uses, earlier than the booked one, must not be shown.
    await sql((s) => s.exec("INSERT INTO pickup_time_slots (address_id, slot_date, slot_time, time_id, starts_at, created_at) VALUES ('other', '01-01-2026', '09:00', 'unused', 1000, 1)"))
    expect((await slot()).find((g) => g.courier_code === "JT")!.next_slot_at).toBe(booked.starts_at)
    // A second INV booked on a later slot leaves the earliest in place; once the first is handed over the later one shows.
    const b = await issue(t)
    const later = booked.starts_at + 3_600_000
    await sql((s) => {
      s.exec("INSERT INTO pickup_time_slots (address_id, slot_date, slot_time, time_id, starts_at, created_at) VALUES ('other', '01-01-2026', '10:00', 'later', ?, 1)", later)
      s.exec("UPDATE dispatch_journal SET request_json = json_set(request_json, '$.pickup.time_id', 'later') WHERE slug = ?", b.slug)
    })
    expect((await slot()).find((g) => g.courier_code === "JT")!.next_slot_at).toBe(booked.starts_at)
    const open = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.slug })
    await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })
    expect((await slot()).find((g) => g.courier_code === "JT")!.next_slot_at).toBe(later)
    await sql((s) => s.exec("INSERT INTO tenant_courier_prefs (tenant_id, courier_code, enabled, pickup_mode, updated_at, updated_by) VALUES (?, 'SiCepat', 1, 'drop_off_only', 1, 'test') ON CONFLICT(tenant_id, courier_code) DO UPDATE SET pickup_mode = 'drop_off_only'", t.tenantId))
    await issue(t, { service: "SiCepat" })
    expect((await slot()).find((g) => g.courier_code === "SiCepat")!.next_slot_at).toBeNull()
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

  it("an INV cancelled after scanning leaves the open manifest; a changed one blocks handover", async () => {
    const t = await checkoutGerai("pickupbatal")
    const a = await issue(t, { pay: false })
    const b = await issue(t)
    const open = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    await post(`/pickup/${open}/scan`, t.cookie, { code: a.slug })
    await post(`/pickup/${open}/scan`, t.cookie, { code: b.slug })
    expect((await post(`/shipments/${a.slug}/cancel`, t.cookie, { reason: "batal kirim" })).status).toBe(200)
    const items = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ slug: string }>("SELECT slug FROM pickup_batch_items WHERE batch_id = ?", open).toArray().map((r) => r.slug))
    expect(items).toEqual([b.slug])
    // A scanned INV whose state changed underneath (e.g. a provider status) blocks the manifest.
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE shipments SET status = 'in_transit' WHERE slug = ?", b.slug))
    const h = await post(`/pickup/${open}/handover`, t.cookie, { mode: "dropped_at_branch" })
    expect(h.status).toBe(409)
    expect(((await h.json()) as { error: { code: string } }).error.code).toBe("ITEM_NOT_READY")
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
})
