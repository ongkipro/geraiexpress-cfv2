// TASK-745 ticket endpoints (Public API 2.3.0): keyed paths, query shape, multipart upload, rejection codes on
// MengantarError, the existing ticket on TICKET_ALREADY_EXISTS, and a reply timeout that is ambiguous (never resent).
import { describe, expect, it } from "vitest"
import { existingTicketOf, MengantarError, MengantarPublicClient } from "../src/public/client"
import { KEY } from "./fixtures"

type Call = { url: string; init: RequestInit }
function fake(responses: Array<{ status?: number; json?: unknown } | "timeout">) {
  const calls: Call[] = []
  let i = 0
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init })
    const r = responses[i++]
    if (r === "timeout") throw Object.assign(new Error("timed out"), { name: "TimeoutError" })
    return new Response(JSON.stringify(r?.json ?? {}), { status: r?.status ?? 200, headers: { "content-type": "application/json" } })
  }) as unknown as typeof fetch
  return { calls, client: new MengantarPublicClient({ origin: "https://sandbox-api-public.mengantar.example", apiKey: KEY, fetchImpl }) }
}

const BASE = `https://sandbox-api-public.mengantar.example/api/public/${KEY}`
const TICKET = {
  ticketId: "0712261030AB9",
  type: "order",
  courier: "JNE",
  trackingId: "CM12345678901",
  orderId: "MGR2612070001",
  priority: "High",
  status: "Open",
  isPrioritized: false,
  priorityProgress: null,
  isForceClosed: false,
  lastReplyFrom: "SELLER",
  lastReplyAt: "2026-12-07T03:30:12.098Z",
  createdAt: "2026-12-07T03:30:12.104Z",
  updatedAt: "2026-12-07T03:30:12.104Z",
  category: "RequestRedelivery",
  forceClosedReason: null,
  messages: [{ from: "SELLER", senderName: "Toko Contoh", message: "Penerima tidak di rumah kemarin, mohon dikirim ulang besok.", attachments: [], createdAt: "2026-12-07T03:30:12.098Z" }],
}

describe("Mengantar ticket client (TASK-745)", () => {
  it("create: JSON body with category/priority for order, packageReceived for a claim; warning surfaced", async () => {
    const claim = { ...TICKET, ticketId: "0712261031KQ2", type: "damaged", claimResult: "Pending", claimAmount: 150000, packageReceived: "received", isPastDeadline: true }
    const { calls, client } = fake([{ json: { success: true, data: TICKET } }, { json: { success: true, data: claim, warning: "The claim was submitted after the courier's claim deadline." } }])
    const a = await client.createTicket({ courier: "JNE", trackingId: "CM12345678901", type: "order", category: "RequestRedelivery", priority: "High", packageReceived: "received", message: "x".repeat(30) })
    expect(calls[0]!.url).toBe(`${BASE}/ticket`)
    expect(calls[0]!.init.method).toBe("POST")
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ courier: "JNE", trackingId: "CM12345678901", type: "order", category: "RequestRedelivery", priority: "High", message: "x".repeat(30) })
    expect(a).toMatchObject({ ticket: { ticketId: "0712261030AB9", status: "Open" }, warning: null })
    const b = await client.createTicket({ courier: "SiCepat", trackingId: "004412345678", type: "damaged", category: "StuckProgress", packageReceived: "received", message: "y".repeat(30), attachments: ["https://storage.example/a.jpg"] })
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ courier: "SiCepat", trackingId: "004412345678", type: "damaged", packageReceived: "received", message: "y".repeat(30), attachments: ["https://storage.example/a.jpg"] })
    expect(b.ticket.claimAmount).toBe(150000)
    expect(b.warning).toMatch(/deadline/)
  })

  it("TICKET_ALREADY_EXISTS: code on the error and the existing ticket from the body; key never in the error", async () => {
    const { client } = fake([
      { status: 409, json: { success: false, code: "TICKET_ALREADY_EXISTS", message: `exists for /api/public/${KEY}/ticket`, data: { existingTicket: { ticketId: "0712261030AB9", status: "Open" } } } },
      { status: 422, json: { success: false, code: "STATUS_NOT_ELIGIBLE", message: "A return claim (type rts) needs the order status RTS." } },
    ])
    const input = { courier: "all" as const, trackingId: "CM1", type: "rts" as const, packageReceived: "received" as const, message: "z".repeat(30) }
    const err = await client.createTicket(input).catch((e) => e)
    expect(err).toBeInstanceOf(MengantarError)
    expect(err).toMatchObject({ kind: "http", status: 409, code: "TICKET_ALREADY_EXISTS", path: "/api/public/{API_KEY}/ticket" })
    expect(err.ambiguous).toBe(false)
    expect(existingTicketOf(err)).toEqual({ ticketId: "0712261030AB9", status: "Open" })
    expect(JSON.stringify(err.body) + err.message).not.toContain(KEY)
    const other = await client.createTicket(input).catch((e) => e)
    expect(other.code).toBe("STATUS_NOT_ELIGIBLE")
    expect(existingTicketOf(other)).toBeNull()
    expect(existingTicketOf(new Error("x"))).toBeNull()
  })

  it("list: sync query (updatedFrom, sort, asc, size, cursor, comma lists); empty nextCursor becomes null", async () => {
    const { calls, client } = fake([
      { json: { success: true, data: [{ ...TICKET, messages: undefined }], total: 7, nextCursor: "dDF8" } },
      { json: { success: true, data: [], total: 0, nextCursor: "" } },
    ])
    const p1 = await client.listTickets({ updatedFrom: "2026-12-01T00:00:00.000Z", sort: "updatedAt", asc: 1, size: 100, type: ["order", "rts"], trackingIds: ["A1", "B2"] })
    const u = new URL(calls[0]!.url)
    expect(u.pathname).toBe(`/api/public/${KEY}/ticket`)
    expect(Object.fromEntries(u.searchParams)).toEqual({ updatedFrom: "2026-12-01T00:00:00.000Z", sort: "updatedAt", asc: "1", size: "100", type: "order,rts", trackingIds: "A1,B2" })
    expect(p1).toMatchObject({ total: 7, nextCursor: "dDF8" })
    expect(p1.items[0]!.messages).toBeUndefined()
    const p2 = await client.listTickets({ updatedFrom: "2026-12-01T00:00:00.000Z", sort: "updatedAt", asc: 1, size: 100, cursor: "dDF8" })
    expect(new URL(calls[1]!.url).searchParams.get("cursor")).toBe("dDF8")
    expect(p2).toEqual({ items: [], total: 0, nextCursor: null })
  })

  it("detail by ticket number or by courier + resi + type", async () => {
    const { calls, client } = fake([{ json: { success: true, data: TICKET } }, { json: { success: true, data: TICKET } }, { status: 404, json: { success: false, code: "TICKET_NOT_FOUND", message: "Ticket not found." } }])
    expect((await client.getTicket({ ticketId: "0712261030AB9" })).messages).toHaveLength(1)
    expect(calls[0]!.url).toBe(`${BASE}/ticket/detail?ticketId=0712261030AB9`)
    await client.getTicket({ courier: "JT", trackingId: "JX1", type: "damaged" })
    expect(calls[1]!.url).toBe(`${BASE}/ticket/detail?courier=JT&trackingId=JX1&type=damaged`)
    await expect(client.getTicket({ ticketId: "nope" })).rejects.toMatchObject({ status: 404, code: "TICKET_NOT_FOUND" })
  })

  it("reply: parsed answer; a timeout is ambiguous (the caller reads back, never resends)", async () => {
    const reply = { message: { from: "SELLER", senderName: "Toko", message: "Mohon dicek lagi", attachments: [], createdAt: "2026-12-07T03:15:42.120Z" }, ticketId: "0712261015K7Q", status: "Open", claimResult: "Appeal" }
    const { calls, client } = fake([{ json: { success: true, data: reply } }, "timeout", { status: 409, json: { success: false, code: "TICKET_LOCKED", message: "locked" } }])
    const input = { courier: "JNE" as const, trackingId: "JX0000000001", type: "order" as const, message: "Mohon dicek lagi" }
    expect(await client.replyTicket(input)).toMatchObject({ ticketId: "0712261015K7Q", status: "Open", claimResult: "Appeal" })
    expect(calls[0]!.url).toBe(`${BASE}/ticket/reply`)
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual(input)
    const t = await client.replyTicket(input).catch((e) => e)
    expect(t).toMatchObject({ kind: "timeout" })
    expect(t.ambiguous).toBe(true)
    expect(await client.replyTicket(input).catch((e) => e.code)).toBe("TICKET_LOCKED")
  })

  it("attachment upload is multipart (field `file`, no JSON content-type) and returns the URL", async () => {
    const { calls, client } = fake([
      { json: { success: true, data: { url: "https://storage.googleapis.com/b/ticket_file_public/x.jpg", fileName: "foto.jpg", fileType: "image", size: 4 } } },
      { status: 413, json: { success: false, code: "FILE_TOO_LARGE", message: "too large" } },
    ])
    const out = await client.uploadTicketAttachment(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/jpeg" }), "foto.jpg")
    expect(out).toMatchObject({ url: "https://storage.googleapis.com/b/ticket_file_public/x.jpg", fileType: "image", size: 4 })
    expect(calls[0]!.url).toBe(`${BASE}/ticket/attachment`)
    expect(calls[0]!.init.body).toBeInstanceOf(FormData)
    const f = (calls[0]!.init.body as FormData).get("file") as File
    expect(f.name).toBe("foto.jpg")
    expect((calls[0]!.init.headers as Record<string, string>)["content-type"]).toBeUndefined()
    await expect(client.uploadTicketAttachment(new Blob([new Uint8Array(1)]), "x.png")).rejects.toMatchObject({ status: 413, code: "FILE_TOO_LARGE" })
  })

  it("a list item without updatedAt is an envelope error, not a silently skipped row", async () => {
    const { client } = fake([{ json: { success: true, data: [{ ticketId: "X", type: "order", status: "Open" }], total: 1, nextCursor: "" } }])
    await expect(client.listTickets({})).rejects.toMatchObject({ kind: "envelope", code: "UNEXPECTED_SHAPE" })
  })
})
