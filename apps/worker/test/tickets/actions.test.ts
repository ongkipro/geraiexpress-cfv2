// TASK-745 Tiket actions (spec 04 §4.4–4.5): create from an INV (courier/resi from the INV, never the body), claims
// owner-only, `claimAmountIdr` stripped for Kasir, TICKET_ALREADY_EXISTS opens the existing ticket, a lost create is
// read back, reply flips the status and is never resent, attachment checks before any upstream call.
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { mockFaults, mockLog, mockOrders, mockSeedTicket, mockTicketAnswer, mockTicketCalls, mockTickets, resetMock } from "../../src/mengantar/mock"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { MengantarError } from "@gx/mengantar-sdk"
import { ticketError, ticketTiming } from "../../src/do/gerai-vault/tickets"
import { appGet, appPost } from "../webhooks/helpers"
import { addCashier, addInv, JPEG, json, MSG, PNG, rewind, ticketTimer, tiketGerai, upload } from "./helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type TicketBody = { data: { ticket: Record<string, unknown> & { ticketId: string; status: string }; warning: string | null; existing?: boolean; messageSent?: boolean } }
type ErrBody = { error: { code: string; message: string; field_errors: Record<string, string> } }
const createdBodies = () => mockLog.filter((l) => l.path === "/ticket" && l.method === "POST").map((l) => l.body)

describe("create a ticket from an INV", () => {
  it("courier and resi come from the INV (body values ignored); response linked to the INV; validation before upstream", async () => {
    const t = await tiketGerai("tiketbuat")
    await addInv(t, "k7p2qxa", "JX0000001234", "JT")
    await addInv(t, "m3r8tzb", null, "JNE")
    const r = await appPost("/tickets", t.cookie, { slug: "INV K7P2QXA", type: "order", category: "StuckProgress", priority: "Urgent", courier: "JNE", trackingId: "OTHER999", message: `  ${MSG}  ` })
    expect(r.status).toBe(200)
    const b = await json<TicketBody>(r)
    expect(b.data).toMatchObject({ warning: null, existing: false, ticket: { slug: "k7p2qxa", courier: "JT", trackingId: "JX0000001234", type: "order", category: "StuckProgress", priority: "Urgent", status: "Open", claimAmountIdr: null, unread: false } })
    expect(createdBodies()).toEqual([{ courier: "JT", trackingId: "JX0000001234", type: "order", category: "StuckProgress", priority: "Urgent", message: MSG }])
    // Listed from the mirror and shown on the INV.
    const forInv = await json<{ data: { items: Array<{ ticketId: string }>; canCreate: Record<string, true | string> } }>(await appGet("/shipments/k7p2qxa/tickets", t.cookie))
    expect(forInv.data.items.map((i) => i.ticketId)).toEqual([b.data.ticket.ticketId])
    // `true` or the Indonesian reason; a damaged/lost claim is never blocked on the local status.
    expect(forInv.data.canCreate).toEqual({ order: "Tiket jenis ini sudah ada", rts: "Klaim retur hanya untuk status RTS", damaged: true })
    // An INV without an AWB is refused locally.
    const noAwb = await appPost("/tickets", t.cookie, { slug: "m3r8tzb", type: "order", category: "StuckProgress", message: MSG })
    expect(noAwb.status).toBe(422)
    expect((await json<ErrBody>(noAwb)).error).toMatchObject({ code: "NO_TRACKING_NUMBER", message: "INV ini belum punya resi, jadi belum bisa dibuatkan tiket." })
    expect((await json<{ data: { canCreate: Record<string, true | string> } }>(await appGet("/shipments/m3r8tzb/tickets", t.cookie))).data.canCreate).toEqual({ order: "Belum ada resi", rts: "Belum ada resi", damaged: "Belum ada resi" })
    // Field errors in Indonesian, nothing sent.
    const short = await appPost("/tickets", t.cookie, { slug: "k7p2qxa", type: "rts", packageReceived: "received", message: "terlalu pendek" })
    expect(short.status).toBe(422)
    expect((await json<ErrBody>(short)).error).toMatchObject({ code: "INVALID_TICKET", field_errors: { message: "Pesan minimal 30 karakter." } })
    expect((await json<ErrBody>(await appPost("/tickets", t.cookie, { slug: "k7p2qxa", type: "order", category: "Others", message: MSG }))).error.field_errors).toEqual({ category: "Pilih kategori masalah pengiriman." })
    expect((await json<ErrBody>(await appPost("/tickets", t.cookie, { slug: "k7p2qxa", type: "damaged", message: MSG }))).error.field_errors).toEqual({ packageReceived: "Pilih apakah paket sudah diterima." })
    expect((await appPost("/tickets", t.cookie, { slug: "zzzzzzz", type: "order", category: "StuckProgress", message: MSG })).status).toBe(404)
    expect(mockTicketCalls.create).toBe(1)
  })

  it("TICKET_ALREADY_EXISTS opens the existing ticket; a provider refusal is one Indonesian sentence", async () => {
    const t = await tiketGerai("tiketada")
    await addInv(t, "p9w4hkc", "SP0000001111", "spx")
    const first = await json<TicketBody>(await appPost("/tickets", t.cookie, { slug: "p9w4hkc", type: "order", category: "RequestRedelivery", message: MSG }))
    const again = await appPost("/tickets", t.cookie, { slug: "p9w4hkc", type: "order", category: "StuckProgress", message: MSG })
    expect(again.status).toBe(200)
    expect((await json<TicketBody>(again)).data).toMatchObject({ existing: true, warning: null, ticket: { ticketId: first.data.ticket.ticketId } })
    expect(mockTicketCalls.create).toBe(2)
    const rts = await appPost("/tickets", t.cookie, { slug: "p9w4hkc", type: "rts", packageReceived: "received", message: MSG })
    expect(rts.status).toBe(422)
    const e = (await json<ErrBody>(rts)).error
    expect(e).toMatchObject({ code: "NOT_AVAILABLE_FOR_COURIER", message: "Jenis tiket ini tidak tersedia untuk kurir kiriman ini." })
    expect(e.message).not.toMatch(/SPX Express|available/)
    mockFaults.publicKeyRejected = true
    const denied = await appPost("/tickets", t.cookie, { slug: "p9w4hkc", type: "damaged", packageReceived: "received", message: MSG })
    expect(denied.status).toBe(403)
    expect((await json<ErrBody>(denied)).error).toMatchObject({ code: "TICKET_FORBIDDEN", message: "API Key Mengantar tidak mengizinkan tiket." })
  })

  it("a ticket made on the Mengantar dashboard: the answer says the new message was not added", async () => {
    const t = await tiketGerai("tiketluar")
    await addInv(t, "p9w4hkc", "JX0000001111")
    await addInv(t, "q2x5bnd", "JX0000002222")
    mockSeedTicket(t.key, { ticketId: "TL0000001", trackingId: "JX0000001111" })
    mockSeedTicket(t.key, { ticketId: "TL0000002", trackingId: "JX0000002222" })
    const make = (slug: string) => appPost("/tickets", t.cookie, { slug, type: "order", category: "StuckProgress", message: MSG })
    expect((await json<TicketBody>(await make("p9w4hkc"))).data).toMatchObject({ existing: true, messageSent: false, ticket: { ticketId: "TL0000001" } })
    // The same when the create answer was lost and the ticket is found by the read-back.
    mockFaults.ticketCreate = "timeout_before_create"
    expect((await json<TicketBody>(await make("q2x5bnd"))).data).toMatchObject({ messageSent: false, ticket: { ticketId: "TL0000002" } })
    // An earlier attempt whose message did arrive is not reported as unsent.
    await addInv(t, "r4t6hjk", "JX0000003333")
    expect((await json<TicketBody>(await make("r4t6hjk"))).data).toMatchObject({ existing: false, messageSent: true })
    expect((await json<TicketBody>(await make("r4t6hjk"))).data).toMatchObject({ existing: true, messageSent: true })
  })

  it("a ticket just created is never reported as unsent, even when its echo differs from the request", async () => {
    const t = await tiketGerai("tiketbaru")
    await addInv(t, "k7p2qxa", "JX0000001234")
    const { url } = (await json<{ data: { url: string } }>(await upload(t.cookie, [{ name: "bukti.jpg", bytes: JPEG() }]))).data
    // The mock echoes a repeated URL twice; the conversation check counts it once.
    const r = await appPost("/tickets", t.cookie, { slug: "k7p2qxa", type: "order", category: "StuckProgress", message: MSG, attachments: [url, url] })
    expect((await json<TicketBody>(r)).data).toMatchObject({ existing: false, messageSent: true })
  })

  it("a lost create answer is read back (no second ticket); REQUEST_IN_PROGRESS is retried once", async () => {
    const t = await tiketGerai("tiketlost")
    await addInv(t, "q2x5bnd", "JX0000002222")
    await addInv(t, "r4t6hjk", "JX0000003333")
    mockFaults.ticketCreate = "timeout_after_create"
    const r = await appPost("/tickets", t.cookie, { slug: "q2x5bnd", type: "order", category: "StuckProgress", message: MSG })
    expect(r.status).toBe(200)
    expect((await json<TicketBody>(r)).data.ticket).toMatchObject({ trackingId: "JX0000002222", slug: "q2x5bnd" })
    expect(mockTicketCalls.create).toBe(1)
    expect([...mockTickets.values()].filter((x) => x.trackingId === "JX0000002222")).toHaveLength(1)
    // Lost before Mengantar made it: read back finds nothing, so it is sent once more (safe: one per resi and type).
    mockFaults.ticketCreate = "timeout_before_create"
    expect((await appPost("/tickets", t.cookie, { slug: "r4t6hjk", type: "order", category: "StuckProgress", message: MSG })).status).toBe(200)
    expect(mockTicketCalls.create).toBe(3)
    ticketTiming.inProgressRetryMs = 10
    try {
      await addInv(t, "s8v2wxy", "JX0000004444")
      mockFaults.ticketCreate = "in_progress_once"
      expect((await appPost("/tickets", t.cookie, { slug: "s8v2wxy", type: "order", category: "StuckProgress", message: MSG })).status).toBe(200)
      expect(mockTicketCalls.create).toBe(5)
    } finally {
      ticketTiming.inProgressRetryMs = 3_000
    }
  })
})

describe("roles: claims and claimAmountIdr are owner-only", () => {
  it("Kasir may create a shipment ticket but not a claim; Kasir never receives claimAmountIdr; the owner does", async () => {
    const t = await tiketGerai("tiketrole")
    await addInv(t, "k7p2qxa", "JX0000001234", "JT", "delivered")
    const k = await addCashier(t, "kasir.tiket@contoh.test")
    const claim = await appPost("/tickets", k.cookie, { slug: "k7p2qxa", type: "damaged", packageReceived: "received", message: MSG })
    expect(claim.status).toBe(403)
    expect((await json<ErrBody>(claim)).error).toMatchObject({ code: "CLAIM_OWNER_ONLY", message: "Klaim retur dan klaim rusak/hilang hanya bisa diajukan pemilik gerai." })
    expect(mockTicketCalls.create).toBe(0)
    expect((await appPost("/tickets", k.cookie, { slug: "k7p2qxa", type: "order", category: "StuckProgress", message: MSG })).status).toBe(200)
    mockFaults.ticketPastDeadline = true
    const owner = await json<TicketBody>(await appPost("/tickets", t.cookie, { slug: "k7p2qxa", type: "damaged", packageReceived: "received", message: MSG }))
    expect(owner.data).toMatchObject({ warning: "Diajukan setelah batas waktu kurir; Mengantar bisa menolak.", ticket: { claimAmountIdr: 150_000, claimResult: "Pending", isPastDeadline: true } })
    const id = owner.data.ticket.ticketId
    for (const path of ["/tickets?tab=semua", `/tickets/${id}`, "/shipments/k7p2qxa/tickets"]) {
      const kb = await json<{ data: unknown }>(await appGet(path, k.cookie))
      expect(ownerOnlyKeysIn(kb.data), path).toEqual([])
      expect(JSON.stringify(kb)).not.toContain("claimAmount")
    }
    const ownerDetail = await json<{ data: { ticket: { claimAmountIdr: number }; deadlines: Record<string, string | null>; canReply: boolean; messages: Array<{ from: string; message: string; createdAt: number }> } }>(await appGet(`/tickets/${id}`, t.cookie))
    expect(ownerDetail.data).toMatchObject({ ticket: { claimAmountIdr: 150_000 }, deadlines: { returnClaim: null, lostClaim: "2026-12-21", damagedClaim: "2026-12-12" }, canReply: true })
    expect(ownerDetail.data.messages[0]).toMatchObject({ from: "SELLER", message: MSG })
    expect(typeof ownerDetail.data.messages[0]!.createdAt).toBe("number")
    const kasirFor = await json<{ data: { canCreate: Record<string, true | string> } }>(await appGet("/shipments/k7p2qxa/tickets", k.cookie))
    expect(kasirFor.data.canCreate).toEqual({ order: "Tiket jenis ini sudah ada", rts: "Klaim hanya untuk pemilik gerai", damaged: "Tiket jenis ini sudah ada" })
  })
})

describe("reply", () => {
  it("opening a Replied ticket marks it seen; a reply flips it to Open and updates the mirror; locked refused", async () => {
    const t = await tiketGerai("tiketbalas")
    await addInv(t, "k7p2qxa", "JX0000001234")
    const id = (await json<TicketBody>(await appPost("/tickets", t.cookie, { slug: "k7p2qxa", type: "order", category: "StuckProgress", message: MSG }))).data.ticket.ticketId
    mockTicketAnswer(id, "EXPEDITION", "Paket tertahan di gudang transit.")
    const d = await json<{ data: { ticket: { status: string; unread: boolean }; messages: Array<{ from: string }> } }>(await appGet(`/tickets/${id}`, t.cookie))
    expect(d.data.ticket.status).toBe("Replied")
    // Opened just now: no longer unread.
    expect(d.data.ticket.unread).toBe(false)
    expect(d.data.messages.map((m) => m.from)).toEqual(["SELLER", "EXPEDITION"])
    expect((await json<{ data: { badges: { tiket: number } } }>(await appGet("/workspace", t.cookie))).data.badges.tiket).toBe(1)
    const short = await appPost(`/tickets/${id}/reply`, t.cookie, { message: " ok " })
    expect(short.status).toBe(422)
    expect((await json<ErrBody>(short)).error.field_errors).toEqual({ message: "Pesan minimal 5 karakter." })
    expect(mockTicketCalls.reply).toBe(0)
    const r = await appPost(`/tickets/${id}/reply`, t.cookie, { message: "Baik, mohon dikirim ulang besok siang." })
    expect(r.status).toBe(200)
    expect((await json<TicketBody>(r)).data).toMatchObject({ warning: null, ticket: { ticketId: id, status: "Open", lastReplyFrom: "SELLER" } })
    expect(mockLog.filter((l) => l.path === "/ticket/reply").map((l) => l.body)).toEqual([{ courier: "JT", trackingId: "JX0000001234", type: "order", message: "Baik, mohon dikirim ulang besok siang." }])
    expect((await json<{ data: { badges: { tiket: number } } }>(await appGet("/workspace", t.cookie))).data.badges.tiket).toBe(0)
    mockTickets.get(id)!.isForceClosed = true
    const locked = await appPost(`/tickets/${id}/reply`, t.cookie, { message: "Mohon dicek kembali." })
    expect(locked.status).toBe(409)
    expect((await json<ErrBody>(locked)).error).toMatchObject({ code: "TICKET_LOCKED", message: "Tiket ditutup karena klaim disetujui penuh, jadi tidak bisa dibalas." })
  })

  it("an appeal on a delivered parcel comes back Closed but stays Diproses, keeps the timer and counts on Beranda", async () => {
    const t = await tiketGerai("tiketbanding")
    mockOrders.set("JX0000007001", { cnote_no: "JX0000007001", ORDER_ID: "ORD-b1", statusCategory: "DELIVERED", history: [] })
    mockSeedTicket(t.key, { ticketId: "TA0000001", trackingId: "JX0000007001", type: "damaged", status: "Replied", claimResult: "Disapproved", lastReplyFrom: "MENGANTAR" })
    type L = { data: { items: Array<{ ticketId: string }>; counts: Record<string, number> } }
    const tab = async (id: string) => (await json<L>(await appGet(`/tickets?tab=${id}`, t.cookie))).data
    const claimsOpen = async () => (await json<{ data: { data: { actions: { claimsOpen: number } } } }>(await appGet("/dashboard?periode=30d", t.cookie))).data.data.actions.claimsOpen
    await tab("semua")
    const r = await json<TicketBody>(await appPost("/tickets/TA0000001/reply", t.cookie, { message: "Kami ajukan banding, foto terlampir." }))
    expect(r.data.ticket).toMatchObject({ status: "Closed", claimResult: "Appeal" })
    const open = await tab("diproses")
    expect(open.items.map((i) => i.ticketId)).toEqual(["TA0000001"])
    expect(open.counts).toEqual({ perlu_dibalas: 0, diproses: 1, selesai: 0, semua: 1 })
    expect((await tab("selesai")).items).toEqual([])
    expect(await claimsOpen()).toBe(1)
    expect(await ticketTimer(t)).not.toBeNull()
    // Decided: done, and the background sync stops.
    Object.assign(mockTickets.get("TA0000001")!, { claimResult: "Approved", isForceClosed: true, updatedAt: new Date(Date.now() + 5).toISOString() })
    await rewind(t)
    expect((await tab("selesai")).counts).toEqual({ perlu_dibalas: 0, diproses: 0, selesai: 1, semua: 1 })
    expect(await claimsOpen()).toBe(0)
    expect(await ticketTimer(t)).toBeNull()
  })

  it("an unknown reply outcome is read back and never resent", async () => {
    const t = await tiketGerai("tiketragu")
    const seeded = mockSeedTicket(t.key, { ticketId: "TR0000001", trackingId: "JX0000009999", courier: "JNE", status: "Replied", lastReplyFrom: "MENGANTAR" })
    void seeded
    await appGet("/tickets", t.cookie)
    mockFaults.ticketReply = "timeout_after_reply"
    const landed = await appPost("/tickets/TR0000001/reply", t.cookie, { message: "Penerima ada di rumah setelah jam lima." })
    expect(landed.status).toBe(200)
    expect((await json<TicketBody>(landed)).data).toMatchObject({ warning: null, ticket: { status: "Open" } })
    expect(mockTicketCalls.reply).toBe(1)
    expect(mockTickets.get("TR0000001")!.messages.filter((m) => m.from === "SELLER")).toHaveLength(1)
    const detailCalls = mockTicketCalls.detail
    mockFaults.ticketReply = "timeout_before_reply"
    const unsure = await appPost("/tickets/TR0000001/reply", t.cookie, { message: "Mohon dikirim ulang hari Senin." })
    expect(unsure.status).toBe(502)
    expect((await json<ErrBody>(unsure)).error).toMatchObject({ code: "TICKET_REPLY_UNCERTAIN", message: "Balasan belum pasti terkirim — periksa percakapan" })
    expect(mockTicketCalls.reply).toBe(2)
    expect(mockTicketCalls.detail).toBe(detailCalls + 1)
    expect(mockTickets.get("TR0000001")!.messages.filter((m) => m.from === "SELLER")).toHaveLength(1)
  })
})

describe("attachments", () => {
  it("count, type (name and content) and size are checked before the upload; a valid file returns its URL", async () => {
    const t = await tiketGerai("tiketfile")
    await addInv(t, "k7p2qxa", "JX0000001234")
    const gif = await upload(t.cookie, [{ name: "a.gif", bytes: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]) }])
    expect(gif.status).toBe(415)
    expect((await json<ErrBody>(gif)).error).toMatchObject({ code: "UNSUPPORTED_FILE_TYPE", message: "Jenis file tidak didukung. Kirim foto JPG/PNG atau video MP4/MOV." })
    expect((await upload(t.cookie, [{ name: "foto.jpg", bytes: PNG() }])).status).toBe(415)
    const big = await upload(t.cookie, [{ name: "besar.jpg", bytes: JPEG(2_097_153) }])
    expect(big.status).toBe(413)
    expect((await json<ErrBody>(big)).error.code).toBe("FILE_TOO_LARGE")
    expect((await upload(t.cookie, [{ name: "a.jpg", bytes: JPEG() }, { name: "b.jpg", bytes: JPEG() }])).status).toBe(422)
    const mp4 = new Uint8Array(16)
    mp4.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])
    expect((await upload(t.cookie, [{ name: "video.mp4", bytes: mp4 }])).status).toBe(200)
    expect(mockTicketCalls.upload).toBe(1)
    const ok = await upload(t.cookie, [{ name: "paket rusak.jpg", bytes: JPEG(), type: "image/jpeg" }])
    expect(ok.status).toBe(200)
    const up = await json<{ data: { url: string; fileName: string; fileType: string; size: number } }>(ok)
    expect(up.data).toMatchObject({ fileName: "paket rusak.jpg", fileType: "image", size: 64 })
    expect(up.data.url).toMatch(/^https:\/\/storage\.googleapis\.com\//)
    // At most 9 attachments, refused before the create call.
    const ten = await appPost("/tickets", t.cookie, { slug: "k7p2qxa", type: "order", category: "StuckProgress", message: MSG, attachments: Array(10).fill(up.data.url) })
    expect(ten.status).toBe(422)
    expect((await json<ErrBody>(ten)).error.field_errors).toEqual({ attachments: "Lampiran paling banyak 9 file." })
    expect(mockTicketCalls.create).toBe(0)
    const withFile = await appPost("/tickets", t.cookie, { slug: "k7p2qxa", type: "order", category: "StuckProgress", message: MSG, attachments: [up.data.url] })
    expect(withFile.status).toBe(200)
    expect(createdBodies()[0]!.attachments).toEqual([up.data.url])
  })
})

it("the upload limit says how long to wait (Retry-After), in WIB", () => {
  const now = Date.parse("2026-12-24T07:10:20Z") // 14.10 WIB
  const limit = (s: number | null) => ticketError(new MengantarError("http", "/ticket/attachment", 429, "TOO_MANY_REQUESTS", "Too many requests.", s), now)
  expect(limit(42)).toEqual({ status: 429, code: "TOO_MANY_REQUESTS", message: "Terlalu banyak unggahan ke Mengantar. Coba lagi dalam 42 detik.", retryAt: now + 42_000 })
  expect(limit(7_200)).toMatchObject({ message: "Batas unggahan ke Mengantar tercapai. Coba lagi setelah pukul 16.11 WIB.", retryAt: now + 7_200_000 })
  expect(limit(72_000).message).toBe("Batas unggahan ke Mengantar tercapai. Coba lagi setelah pukul 10.11 WIB besok.")
  expect(limit(null)).toEqual({ status: 429, code: "TOO_MANY_REQUESTS", message: "Terlalu banyak unggahan ke Mengantar. Tunggu sebentar lalu coba lagi." })
})
