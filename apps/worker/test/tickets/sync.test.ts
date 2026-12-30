// TASK-745 Tiket sync (spec 04 §4.3): the 5-minute gate shared by reads and `Perbarui`, the first 90-day walk and its
// cursor continuation, the header-only mirror, the 30-minute timer only while a ticket is open, `ticket_replied`,
// the workspace badge, failure keeps the mirror, cross-tenant isolation and the Super Admin counts.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { lastTicketListQuery, mockFaults, mockSeedTicket, mockTicketAnswer, mockTicketCalls, mockTickets, resetMock } from "../../src/mengantar/mock"
import { armTicketTimer, TICKET_ANSWER_WAIT_MS, TICKET_FIRST_WINDOW_MS, TICKET_MAX_WINDOW_MS, TICKET_SYNC_GAP_MS, TICKET_TIMER_MS, ticketsOf } from "../../src/do/gerai-vault/tickets"
import { adminSession, ownerGet } from "../onboarding/helpers"
import { appGet, appPost } from "../webhooks/helpers"
import { addCashier, addInv, bell, json, mirrorCount, rewind, syncRow, ticketTimer, tiketGerai } from "./helpers"
import "../../src/index"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type ListBody = { data: { items: Array<Record<string, unknown>>; counts: Record<string, number>; tab: string; page: number; pages: number; syncedAt: number | null; syncState: string } }
const iso = (ms: number) => new Date(ms).toISOString()

describe("Tiket list and the 5-minute sync gate", () => {
  it("a read walks once; a second read inside 5 minutes makes no upstream call; Perbarui answers 409 with retryAt", async () => {
    const t = await tiketGerai("tiketgate")
    await addInv(t, "k7p2qxa", "JX0000001234")
    const now = Date.now()
    mockSeedTicket(t.key, { ticketId: "TK0000001", trackingId: "JX0000001234", status: "Replied", lastReplyFrom: "MENGANTAR", updatedAt: iso(now - 3_600_000) })
    mockSeedTicket(t.key, { ticketId: "TK0000002", trackingId: "SP0000009999", courier: "spx", status: "Open", updatedAt: iso(now - 7_200_000) })
    const first = await json<ListBody>(await appGet("/tickets", t.cookie))
    expect(mockTicketCalls.list).toBe(1)
    // Default tab: Perlu Dibalas when it has rows.
    expect(first.data).toMatchObject({ tab: "perlu_dibalas", counts: { perlu_dibalas: 1, diproses: 1, selesai: 0, semua: 2 }, page: 1, pages: 1, total: 1, syncState: "ok" })
    expect(first.data.syncedAt).toBeGreaterThanOrEqual(now)
    expect(first.data.items.map((i) => i.ticketId)).toEqual(["TK0000001"])
    // The INV is linked by resi; a ticket of an order GeraiExpress did not create links to none.
    expect(first.data.items[0]).toMatchObject({ slug: "k7p2qxa", status: "Replied", unread: true, type: "order", courier: "JT", trackingId: "JX0000001234" })
    const all = await json<ListBody>(await appGet("/tickets?tab=semua", t.cookie))
    expect(all.data.items.find((i) => i.ticketId === "TK0000002")).toMatchObject({ slug: null })
    expect(mockTicketCalls.list).toBe(1)
    const sync = await appPost("/tickets/sync", t.cookie, {})
    expect(sync.status).toBe(409)
    const err = await json<{ error: { code: string; message: string; retryAt: number } }>(sync)
    const last = (await syncRow(t)).last_sync_at!
    expect(err.error).toMatchObject({ code: "TICKET_SYNC_TOO_SOON", retryAt: last + TICKET_SYNC_GAP_MS })
    expect(err.error.message).toMatch(/^Tiket baru saja diperbarui\. Perbarui lagi setelah pukul \d{2}\.\d{2} WIB\.$/)
    expect(Number(sync.headers.get("retry-after"))).toBeGreaterThan(0)
    expect(mockTicketCalls.list).toBe(1)
    await rewind(t)
    const again = await appPost("/tickets/sync", t.cookie, {})
    expect(again.status).toBe(200)
    expect(mockTicketCalls.list).toBe(2)
    // Filters and search over the mirror only (no upstream call).
    const q = await json<ListBody>(await appGet("/tickets?tab=semua&q=K7P2QXA", t.cookie))
    expect(q.data.items.map((i) => i.ticketId)).toEqual(["TK0000001"])
    expect((await json<ListBody>(await appGet("/tickets?tab=semua&q=SP0000009999", t.cookie))).data.items.map((i) => i.ticketId)).toEqual(["TK0000002"])
    expect((await json<ListBody>(await appGet("/tickets?tab=semua&type=klaim", t.cookie))).data.items).toEqual([])
    expect(mockTicketCalls.list).toBe(2)
  })

  it("first walk starts at now − 90 days, stops after 5 pages and keeps the cursor; the next walk continues it", async () => {
    const t = await tiketGerai("tiketwalk")
    const base = Date.now() - 30 * 86_400_000
    // Synthetic headers: 650 inside the window, one older than 90 days (never listed by the walk).
    for (let i = 0; i < 650; i++) mockSeedTicket(t.key, { ticketId: `TW${String(i).padStart(5, "0")}`, trackingId: `JX${i}`, status: "Closed", updatedAt: iso(base + i * 1000) })
    mockSeedTicket(t.key, { ticketId: "TWOLD", trackingId: "JXOLD", status: "Closed", updatedAt: iso(Date.now() - 100 * 86_400_000) })
    const before = Date.now()
    // Still walking: the newest tickets are not here yet, so the list must not claim to be up to date.
    const first = (await json<ListBody & { data: { partial: boolean } }>(await appGet("/tickets", t.cookie))).data
    expect(first).toMatchObject({ syncState: "ok", syncedAt: null, partial: true })
    expect(mockTicketCalls.list).toBe(5)
    const q0 = lastTicketListQuery[0]!
    expect(q0).toMatchObject({ sort: "updatedAt", asc: "1", size: "100" })
    expect(q0.cursor).toBeUndefined()
    const from = Date.parse(q0.updatedFrom!)
    expect(from).toBeGreaterThanOrEqual(before - TICKET_FIRST_WINDOW_MS - 1000)
    expect(from).toBeLessThanOrEqual(Date.now() - TICKET_FIRST_WINDOW_MS)
    expect(await mirrorCount(t)).toBe(500)
    const paused = await syncRow(t)
    expect(paused).toMatchObject({ mark: from, first_walk_done: 0 })
    expect(paused.cursor).toBeTruthy()
    await rewind(t)
    const second = (await json<ListBody & { data: { partial: boolean } }>(await appGet("/tickets", t.cookie))).data
    expect(second).toMatchObject({ syncState: "ok", partial: false })
    expect(second.syncedAt).toBeGreaterThanOrEqual(before)
    expect(mockTicketCalls.list).toBe(7)
    // Same filters with the kept cursor.
    expect(lastTicketListQuery[5]).toMatchObject({ updatedFrom: q0.updatedFrom, cursor: paused.cursor })
    expect(await mirrorCount(t)).toBe(650)
    const done = await syncRow(t)
    expect(done).toMatchObject({ cursor: null, walk_max: null, first_walk_done: 1, mark: base + 649 * 1000 })
    // Next walk: from the newest updatedAt read; the boundary ticket comes back unchanged and is skipped.
    await rewind(t)
    const mirroredAt = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ mirrored_at: number }>("SELECT mirrored_at FROM mengantar_tickets WHERE ticket_id = 'TW00649'").one().mirrored_at)
    await appGet("/tickets", t.cookie)
    expect(lastTicketListQuery[7]).toMatchObject({ updatedFrom: iso(base + 649 * 1000) })
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ mirrored_at: number }>("SELECT mirrored_at FROM mengantar_tickets WHERE ticket_id = 'TW00649'").one().mirrored_at)).toBe(mirroredAt)
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("SELECT ticket_id FROM mengantar_tickets WHERE ticket_id = 'TWOLD'").toArray())).toEqual([])
  })

  it("an upstream failure keeps the mirror and reports syncState; a refused key reads as forbidden", async () => {
    const t = await tiketGerai("tiketfail")
    mockSeedTicket(t.key, { ticketId: "TF0000001", trackingId: "JX1", status: "Open" })
    await appGet("/tickets", t.cookie)
    const okAt = (await syncRow(t)).last_ok_at
    mockFaults.ticketList = "error"
    await rewind(t)
    const failed = await json<ListBody>(await appGet("/tickets", t.cookie))
    expect(failed.data).toMatchObject({ syncState: "failed", syncedAt: okAt, counts: { semua: 1 } })
    expect(failed.data.items).toHaveLength(1)
    delete mockFaults.ticketList
    mockFaults.publicKeyRejected = true
    await rewind(t)
    expect((await json<ListBody>(await appGet("/tickets", t.cookie))).data).toMatchObject({ syncState: "forbidden", counts: { semua: 1 } })
  })

  it("a gerai without a stored key lists its mirror with key_missing and creates nothing", async () => {
    const t = await tiketGerai("tiketnokey")
    await addInv(t, "m3r8tzb", "JX0000005555")
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE mengantar_connections SET encrypted_api_key = NULL"))
    expect((await json<ListBody>(await appGet("/tickets", t.cookie))).data).toMatchObject({ syncState: "key_missing", items: [] })
    const r = await appPost("/tickets", t.cookie, { slug: "m3r8tzb", type: "order", category: "StuckProgress", message: "Paket belum bergerak sejak tiga hari, mohon dicek ke kurir ya." })
    expect(r.status).toBe(409)
    expect((await json<{ error: { code: string; message: string } }>(r)).error).toEqual({ code: "TICKET_KEY_MISSING", message: "Hubungkan API Key Mengantar di Pengaturan untuk memakai tiket.", field_errors: {} })
    expect(mockTicketCalls.list + mockTicketCalls.create).toBe(0)
    // The read without a key did not close the 5-minute gate: saving the key lets the next read walk at once.
    expect((await syncRow(t)).last_sync_at).toBeNull()
  })

  it("Perlu Dibalas lists the longest wait first; Semua stays newest first", async () => {
    const t = await tiketGerai("tiketorder")
    const now = Date.now()
    mockSeedTicket(t.key, { ticketId: "TK0000081", trackingId: "JX81", status: "Replied", lastReplyFrom: "MENGANTAR", lastReplyAt: iso(now - 60_000), updatedAt: iso(now - 60_000) })
    mockSeedTicket(t.key, { ticketId: "TK0000082", trackingId: "JX82", status: "Replied", lastReplyFrom: "EXPEDITION", lastReplyAt: iso(now - 7_200_000), updatedAt: iso(now - 7_200_000) })
    const queue = await json<ListBody>(await appGet("/tickets", t.cookie))
    expect(queue.data.items.map((i) => i.ticketId)).toEqual(["TK0000082", "TK0000081"])
    const all = await json<ListBody>(await appGet("/tickets?tab=semua", t.cookie))
    expect(all.data.items.map((i) => i.ticketId)).toEqual(["TK0000081", "TK0000082"])
  })

  it("a mark older than Mengantar's 6-month range is clamped, so a quiet gerai never strands its sync", async () => {
    const t = await tiketGerai("tiketmark")
    const now = Date.now()
    await appGet("/tickets", t.cookie)
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE ticket_sync SET mark = ?, last_sync_at = NULL WHERE id = 1", now - 200 * 86_400_000))
    const r = await json<ListBody>(await appGet("/tickets", t.cookie))
    expect(r.data.syncState).toBe("ok")
    expect(Date.parse(lastTicketListQuery.at(-1)!.updatedFrom!)).toBeGreaterThanOrEqual(now - TICKET_MAX_WINDOW_MS)
    expect((await syncRow(t)).mark).toBeGreaterThanOrEqual(now - TICKET_MAX_WINDOW_MS)
  })

  it("a late claim mirrored from the list gets isPastDeadline from the live detail read", async () => {
    const t = await tiketGerai("tiketlate")
    await addInv(t, "q4w8rtc", "JX0000007777", "JT", "returned")
    mockSeedTicket(t.key, { ticketId: "TK0000077", trackingId: "JX0000007777", type: "rts", status: "Open", isPastDeadline: true, updatedAt: iso(Date.now() - 60_000) })
    const list = await json<ListBody>(await appGet("/tickets?tab=semua", t.cookie))
    expect(list.data.items[0]).toMatchObject({ ticketId: "TK0000077", isPastDeadline: false })
    const d = await json<{ data: { ticket: { isPastDeadline: boolean } } }>(await appGet("/tickets/TK0000077", t.cookie))
    expect(d.data.ticket.isPastDeadline).toBe(true)
  })
})

describe("ticket_sync timer, ticket_replied and badges.tiket", () => {
  it("timer only while a non-Closed ticket is mirrored; a move to Replied notifies once and raises the badge", async () => {
    const t = await tiketGerai("tikettimer")
    mockSeedTicket(t.key, { ticketId: "TT0000001", trackingId: "JX1", status: "Closed", lastReplyFrom: "MENGANTAR" })
    await appGet("/tickets", t.cookie)
    expect(await ticketTimer(t)).toBeNull()
    const open = mockSeedTicket(t.key, { ticketId: "TT0000002", trackingId: "JX2", status: "Open" })
    await rewind(t)
    const before = Date.now()
    await appGet("/tickets", t.cookie)
    const due = (await ticketTimer(t))!
    expect(due).toBeGreaterThanOrEqual(before + TICKET_TIMER_MS)
    expect(due).toBeLessThanOrEqual(Date.now() + TICKET_TIMER_MS)
    const badge = async () => (await json<{ data: { badges: { tiket: number } } }>(await appGet("/workspace", t.cookie))).data.badges.tiket
    expect(await badge()).toBe(0)
    // Mengantar answers; the timer is due; the walk (gate open) mirrors Replied and notifies.
    mockTicketAnswer(open.ticketId)
    await rewind(t)
    await runInDurableObject(t.vault, async (inst, s) => {
      s.storage.sql.exec("UPDATE vault_timers SET due_at = ? WHERE name = 'ticket_sync'", Date.now() - 1)
      expect(await inst.runTimers(Date.now())).toContain("ticket_sync")
    })
    const notes = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ kind: string; title: string; link: string; audience: string }>("SELECT kind, title, link, audience FROM notifications WHERE kind = 'ticket_replied'").toArray())
    expect(notes).toEqual([{ kind: "ticket_replied", title: "Tiket TT0000002 perlu dibalas", link: "/tiket/TT0000002", audience: "all" }])
    expect(await badge()).toBe(1)
    expect(await ticketTimer(t)).toBeGreaterThan(Date.now() + TICKET_TIMER_MS - 60_000)
    // The timer inside the 5-minute window makes no upstream call (the gate is shared).
    const calls = mockTicketCalls.list
    await runInDurableObject(t.vault, async (inst, s) => {
      s.storage.sql.exec("UPDATE vault_timers SET due_at = ? WHERE name = 'ticket_sync'", Date.now() - 1)
      await inst.runTimers(Date.now())
    })
    expect(mockTicketCalls.list).toBe(calls)
    // The same reply seen again never notifies twice; once every ticket is Closed the timer is gone.
    Object.assign(mockTickets.get(open.ticketId)!, { status: "Closed", updatedAt: new Date(Date.now() + 5).toISOString() })
    await rewind(t)
    await runInDurableObject(t.vault, async (inst, s) => {
      s.storage.sql.exec("UPDATE vault_timers SET due_at = ? WHERE name = 'ticket_sync'", Date.now() - 1)
      await inst.runTimers(Date.now())
    })
    expect(await ticketTimer(t)).toBeNull()
    expect(await badge()).toBe(0)
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'ticket_replied'").one().n)).toBe(1)
  })

  it("the first 90-day walk raises no notification for tickets already Replied (no burst)", async () => {
    const t = await tiketGerai("tiketburst")
    for (let i = 0; i < 3; i++) mockSeedTicket(t.key, { ticketId: `TB000000${i}`, trackingId: `JX${i}`, status: "Replied", lastReplyFrom: "EXPEDITION" })
    await appGet("/tickets", t.cookie)
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM notifications").one().n)).toBe(0)
    expect((await json<{ data: { badges: { tiket: number } } }>(await appGet("/workspace", t.cookie))).data.badges.tiket).toBe(3)
  })
})

describe("news from Mengantar: answers, decisions and stale headers", () => {
  const walk = async (t: Awaited<ReturnType<typeof tiketGerai>>) => {
    await rewind(t)
    await appGet("/tickets", t.cookie)
  }

  it("a second answer notifies once; a header change without a message, or a member reading it live, does not", async () => {
    const t = await tiketGerai("tiketdua")
    const a = mockSeedTicket(t.key, { ticketId: "TN0000001", trackingId: "JX1", status: "Open" })
    const b = mockSeedTicket(t.key, { ticketId: "TN0000002", trackingId: "JX2", status: "Open" })
    await appGet("/tickets", t.cookie)
    mockTicketAnswer(a.ticketId)
    await walk(t)
    expect(await bell(t, "ticket_replied")).toHaveLength(1)
    // Still `Replied`, and the courier adds a message.
    mockTicketAnswer(a.ticketId, "EXPEDITION", "Paket sudah kami temukan di gudang.")
    await walk(t)
    expect(await bell(t, "ticket_replied")).toHaveLength(2)
    await walk(t)
    Object.assign(mockTickets.get(a.ticketId)!, { priorityProgress: "IN_PROGRESS", updatedAt: iso(Date.now() + 5) })
    await walk(t)
    // Nor does a message of our own (sent from the Mengantar dashboard) while the status still reads `Replied`.
    Object.assign(mockTickets.get(a.ticketId)!, { lastReplyFrom: "SELLER", lastReplyAt: iso(Date.now() + 10), updatedAt: iso(Date.now() + 10) })
    await walk(t)
    expect(await bell(t, "ticket_replied")).toHaveLength(2)
    // Opening the ticket is reading the answer.
    mockTicketAnswer(b.ticketId)
    expect((await appGet(`/tickets/${b.ticketId}`, t.cookie)).status).toBe(200)
    await walk(t)
    expect(await bell(t, "ticket_replied")).toHaveLength(2)
  })

  it("a header older than the stored one is ignored and does not move the mark past unread changes", async () => {
    const t = await tiketGerai("tiketbasi")
    const at = Date.now() - 600_000
    mockSeedTicket(t.key, { ticketId: "TN0000011", trackingId: "JX1", status: "Replied", lastReplyFrom: "MENGANTAR", updatedAt: iso(at) })
    await appGet("/tickets", t.cookie)
    // Our reply landed locally while a list page read before it was still on its way.
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE mengantar_tickets SET status = 'Open', last_reply_from = 'SELLER', last_reply_at = ?, updated_at = ?", at + 60_000, at + 60_000))
    Object.assign(mockTickets.get("TN0000011")!, { updatedAt: iso(at + 30_000) })
    await walk(t)
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("SELECT status, last_reply_from, updated_at FROM mengantar_tickets").one())).toEqual({ status: "Open", last_reply_from: "SELLER", updated_at: at + 60_000 })
    expect((await syncRow(t)).mark).toBe(at + 30_000)
    expect(await bell(t, "ticket_replied")).toEqual([])
  })

  it("the timer waits 7 days for an answer to our last message on a Closed ticket, never on a locked one", async () => {
    const t = await tiketGerai("tikettunggu")
    const at = Date.now()
    mockSeedTicket(t.key, { ticketId: "TN0000021", trackingId: "JX1", status: "Closed", lastReplyFrom: "SELLER", updatedAt: iso(at) })
    await appGet("/tickets", t.cookie)
    expect(await ticketTimer(t)).not.toBeNull()
    const arm = (now: number) => runInDurableObject(t.vault, (_i, s) => armTicketTimer(s.storage.sql, now))
    await arm(at + TICKET_ANSWER_WAIT_MS - 1000)
    expect(await ticketTimer(t)).not.toBeNull()
    await arm(at + TICKET_ANSWER_WAIT_MS + 1000)
    expect(await ticketTimer(t)).toBeNull()
    await arm(at)
    expect(await ticketTimer(t)).not.toBeNull()
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE mengantar_tickets SET is_force_closed = 1"))
    await arm(at)
    expect(await ticketTimer(t)).toBeNull()
  })

  it("a claim decision reaches the owner once: not from the first walk, not for the owner who read it, never the Kasir", async () => {
    const t = await tiketGerai("tiketputus")
    const kasir = await addCashier(t, "kasir.putus@contoh.test")
    const claim = (id: string, resi: string, claimResult: string) => mockSeedTicket(t.key, { ticketId: id, trackingId: resi, type: "damaged", status: "Pending", claimResult })
    claim("TN0000030", "JX0", "Disapproved")
    const ids = ["TN0000031", "TN0000032", "TN0000033", "TN0000034"]
    ids.forEach((id, i) => claim(id, `JX${i + 1}`, "Checking"))
    await appGet("/tickets", t.cookie)
    expect(await bell(t, "claim_decided")).toEqual([])
    const decide = (id: string, over: Record<string, unknown>) => Object.assign(mockTickets.get(id)!, { ...over, updatedAt: iso(Date.now() + 5) })
    mockTicketAnswer(ids[0]!)
    decide(ids[0]!, { claimResult: "Disapproved" })
    decide(ids[1]!, { claimResult: "Approved", status: "Closed", isForceClosed: true })
    await walk(t)
    const two = [
      { title: "Klaim TN0000031 ditolak", link: "/tiket/TN0000031", audience: "owner" },
      { title: "Klaim TN0000032 disetujui", link: "/tiket/TN0000032", audience: "owner" },
    ]
    const sorted = async () => (await bell(t, "claim_decided")).sort((x, y) => x.title.localeCompare(y.title))
    expect(await sorted()).toEqual(two)
    // The Kasir still learns that the first one needs an answer, but not the decision.
    expect(await bell(t, "ticket_replied")).toHaveLength(1)
    const seen = await (await appGet("/notifications", kasir.cookie)).text()
    expect(seen).toContain("Tiket TN0000031 perlu dibalas")
    expect(seen).not.toMatch(/Klaim TN|claim_decided/)
    await walk(t)
    expect(await sorted()).toEqual(two)
    // Read live by the owner: no notice. Read first by the Kasir: the owner is still told.
    decide(ids[2]!, { claimResult: "Approved" })
    decide(ids[3]!, { claimResult: "Approved" })
    await appGet(`/tickets/${ids[2]}`, t.cookie)
    await appGet(`/tickets/${ids[3]}`, kasir.cookie)
    await walk(t)
    expect((await sorted()).map((x) => x.title)).toEqual([...two.map((x) => x.title), "Klaim TN0000034 disetujui"])
    // A ticket first seen after the first walk with a decision in it.
    claim("TN0000035", "JX9", "Disapproved")
    await walk(t)
    expect((await sorted()).at(-1)!.title).toBe("Klaim TN0000035 ditolak")
  })

  it("type=klaim_ditolak lists the disapproved claims only; an unknown type is ignored; tab counts stay", async () => {
    const t = await tiketGerai("tiketfilter")
    mockSeedTicket(t.key, { ticketId: "TN0000041", trackingId: "JX1", type: "rts", status: "Closed", claimResult: "Disapproved" })
    mockSeedTicket(t.key, { ticketId: "TN0000042", trackingId: "JX2", type: "damaged", status: "Replied", claimResult: "Disapproved" })
    mockSeedTicket(t.key, { ticketId: "TN0000043", trackingId: "JX3", type: "damaged", status: "Closed", claimResult: "Approved" })
    mockSeedTicket(t.key, { ticketId: "TN0000044", trackingId: "JX4", status: "Open" })
    const get = async (type: string) => (await json<ListBody>(await appGet(`/tickets?tab=semua&type=${type}`, t.cookie))).data
    const r = await get("klaim_ditolak")
    expect(r.items.map((i) => i.ticketId).sort()).toEqual(["TN0000041", "TN0000042"])
    expect(r.counts).toEqual({ perlu_dibalas: 1, diproses: 1, selesai: 2, semua: 4 })
    expect((await get("klaim")).items).toHaveLength(3)
    expect((await get("ngawur")).items).toHaveLength(4)
  })
})

describe("dev hook (mock only, never production)", () => {
  it("POST /dev/ticket-reply answers a mock ticket, resets the gate and walks at once (badge 1)", async () => {
    const t = await tiketGerai("tiketdev")
    mockSeedTicket(t.key, { ticketId: "TD0000001", trackingId: "JX1", status: "Open" })
    const other = await tiketGerai("tiketdevb")
    mockSeedTicket(other.key, { ticketId: "TD0000009", trackingId: "JX9", status: "Open" })
    await appGet("/tickets", t.cookie)
    const r = await appPost("/dev/ticket-reply", t.cookie, { ticketId: "TD0000001", from: "MENGANTAR", message: "Sudah kami cek ke kurir." })
    expect(r.status).toBe(200)
    expect((await json<{ data: { ticket: { status: string; unread: boolean } } }>(r)).data.ticket).toMatchObject({ status: "Replied", unread: true })
    expect(mockTicketCalls.list).toBe(2)
    expect((await json<{ data: { badges: { tiket: number } } }>(await appGet("/workspace", t.cookie))).data.badges.tiket).toBe(1)
    // Another gerai's ticket is not found through this gerai's key.
    expect((await appPost("/dev/ticket-reply", t.cookie, { ticketId: "TD0000009" })).status).toBe(404)
  })
})

describe("isolation and Super Admin", () => {
  it("tenant B cannot read, reply to or list tenant A's ticket", async () => {
    const a = await tiketGerai("tiketisoa")
    const b = await tiketGerai("tiketisob")
    await addInv(a, "p9w4hkc", "JX0000007777")
    const created = await json<{ data: { ticket: { ticketId: string } } }>(await appPost("/tickets", a.cookie, { slug: "p9w4hkc", type: "order", category: "StuckProgress", message: "Paket belum bergerak sejak tiga hari, mohon dicek ke kurir ya." }))
    const id = created.data.ticket.ticketId
    expect((await appGet(`/tickets/${id}`, a.cookie)).status).toBe(200)
    const read = await appGet(`/tickets/${id}`, b.cookie)
    expect(read.status).toBe(404)
    expect((await json<{ error: { code: string; message: string } }>(read)).error).toMatchObject({ code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
    expect((await appPost(`/tickets/${id}/reply`, b.cookie, { message: "Halo, mohon dicek" })).status).toBe(404)
    expect((await json<ListBody>(await appGet("/tickets?tab=semua", b.cookie))).data.items).toEqual([])
    expect(await mirrorCount(b)).toBe(0)
    // B's INV namespace is its own: A's slug is not found for B.
    expect((await appGet("/shipments/p9w4hkc/tickets", b.cookie)).status).toBe(404)
  })

  it("Detail Gerai shows mirror counts only, and the read is audited", async () => {
    const t = await tiketGerai("tiketsa")
    mockSeedTicket(t.key, { ticketId: "TS0000001", trackingId: "JX1", status: "Replied", type: "damaged", claimAmount: 150_000 })
    mockSeedTicket(t.key, { ticketId: "TS0000002", trackingId: "JX2", status: "Pending" })
    mockSeedTicket(t.key, { ticketId: "TS0000003", trackingId: "JX3", status: "Open" })
    mockSeedTicket(t.key, { ticketId: "TS0000004", trackingId: "JX4", status: "Closed" })
    await appGet("/tickets", t.cookie)
    const admin = await adminSession()
    const r = await ownerGet("/gerai/tiketsa/tickets", admin)
    expect(r.status).toBe(200)
    const body = await json<{ data: unknown }>(r)
    const h = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ at: number }>("SELECT COALESCE(last_reply_at, updated_at) AS at FROM mengantar_tickets WHERE ticket_id = 'TS0000001'").one())
    expect(body.data).toEqual({ perlu_dibalas: 1, diproses: 2, selesai: 1, syncState: "ok", syncedAt: (await syncRow(t)).last_ok_at, oldestWaitingAt: h.at, claimsOpen: 0 })
    expect((await ownerGet("/gerai/tidakada/tickets", admin)).status).toBe(404)
    expect(JSON.stringify(body)).not.toMatch(/claimAmount|claim_amount|TS000000/)
    const audit = await env.DB.prepare("SELECT tenant_id, target_id, actor_type FROM audit_logs WHERE action = 'tenant.ticket_counts.read' ORDER BY at DESC LIMIT 1").first()
    expect(audit).toEqual({ tenant_id: t.tenantId, target_id: t.tenantId, actor_type: "super_admin" })
  })

  it("Detail Gerai tells a broken or never read mirror from an empty one, without an upstream call", async () => {
    const t = await tiketGerai("tiketsinkron")
    const admin = await adminSession()
    const read = async () => (await json<{ data: Record<string, unknown> }>(await ownerGet("/gerai/tiketsinkron/tickets", admin))).data
    // Never read: zeros in the mirror, but no time to trust them by.
    expect(await read()).toEqual({ perlu_dibalas: 0, diproses: 0, selesai: 0, syncState: "ok", syncedAt: null, oldestWaitingAt: null, claimsOpen: 0 })
    mockSeedTicket(t.key, { ticketId: "TS0000011", trackingId: "JX11", status: "Pending", type: "rts" })
    mockSeedTicket(t.key, { ticketId: "TS0000012", trackingId: "JX12", status: "Open" })
    await appGet("/tickets", t.cookie)
    const ok = await read()
    expect(ok).toMatchObject({ syncState: "ok", diproses: 2, claimsOpen: 1, oldestWaitingAt: null })
    expect(ok.syncedAt).toEqual(expect.any(Number))
    // A later failure keeps the figures and the time of the last good read.
    const run = (q: string, ...b: unknown[]) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec(q, ...b))
    for (const state of ["forbidden", "failed"]) {
      await run("UPDATE ticket_sync SET state = ? WHERE id = 1", state)
      expect(await read(), state).toEqual({ ...ok, syncState: state })
    }
    // `key_missing` is what the last walk found. The key was saved since: the card must not still ask for it.
    await run("UPDATE ticket_sync SET state = 'key_missing' WHERE id = 1")
    expect(await read()).toEqual({ ...ok, syncState: "ok" })
    // The other way round: no key, whatever the last walk said.
    await run("UPDATE ticket_sync SET state = 'ok' WHERE id = 1")
    await run("UPDATE mengantar_connections SET encrypted_api_key = NULL")
    expect(await read()).toEqual({ ...ok, syncState: "key_missing" })
    expect(mockTicketCalls.list).toBe(1)
    expect((await ownerGet("/gerai/tiketsinkron/tickets", t.cookie)).status).toBe(401)
  })
})

describe("TIKET-12 Tidak Perlu Dibalas", () => {
  const wait = async (slug: string) => {
    const t = await tiketGerai(slug)
    const at = Date.now() - 3_600_000
    mockSeedTicket(t.key, { ticketId: "TK0000001", trackingId: "JX1", status: "Replied", lastReplyFrom: "MENGANTAR", lastReplyAt: iso(at), updatedAt: iso(at) })
    await appGet("/tickets", t.cookie)
    return { t, at }
  }
  const mark = async (cookie: string, handled: boolean, answerAt?: number) => {
    const r = await appPost("/tickets/TK0000001/handled", cookie, { handled, answerAt })
    const b = await json<{ data?: { ticket: { handled: boolean; status: string } }; error?: { code: string } }>(r)
    return { status: r.status, handled: b.data?.ticket.handled ?? null, code: b.error?.code ?? null, provider: b.data?.ticket.status ?? null }
  }
  /** Every place that counts the ticket: badge, tab, Beranda, Super Admin (Detail Gerai and Kondisi per Gerai). */
  const counter = async (t: Awaited<ReturnType<typeof tiketGerai>>, slug: string) => {
    const admin = await adminSession()
    return async () => {
      const badge = (await json<{ data: { badges: { tiket: number } } }>(await appGet("/workspace", t.cookie))).data.badges.tiket
      const list = (await json<ListBody>(await appGet("/tickets?tab=perlu_dibalas", t.cookie))).data
      const beranda = (await json<{ data: { data: { actions: { ticketsReplied: number } } } }>(await appGet("/dashboard", t.cookie))).data.data.actions.ticketsReplied
      const owner = (await json<{ data: { perlu_dibalas: number; oldestWaitingAt: number | null } }>(await ownerGet(`/gerai/${slug}/tickets`, admin))).data
      return { badge, tab: list.items.length, count: list.counts.perlu_dibalas, beranda, owner: owner.perlu_dibalas, waiting: owner.oldestWaitingAt !== null }
    }
  }
  const all = (n: number) => ({ badge: n, tab: n, count: n, beranda: n, owner: n, waiting: n > 0 })

  it("a Kasir puts it away everywhere at once without a call to Mengantar; a newer answer brings it back; undo too; audited", async () => {
    const { t, at } = await wait("tiketbiar")
    const counts = await counter(t, "tiketbiar")
    const kasir = await addCashier(t, "kasir.biar@contoh.test")
    expect(await counts()).toEqual(all(1))
    const calls = JSON.stringify(mockTicketCalls)
    expect(await mark(kasir.cookie, true, at)).toEqual({ status: 200, handled: true, code: null, provider: "Replied" })
    expect(await mark(kasir.cookie, true, at)).toMatchObject({ status: 200, handled: true }) // a second press writes nothing
    expect(JSON.stringify(mockTicketCalls)).toBe(calls)
    expect(await counts()).toEqual(all(0))
    // Kendala & Klaim and Meja Retur name the ticket the same way.
    const refs = await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE mengantar_tickets SET shipment_slug = 'aaaaaa2'")
      return ticketsOf(s.storage.sql, ["aaaaaa2"]).get("aaaaaa2")
    })
    expect(refs).toMatchObject([{ ticketId: "TK0000001", status: "Replied", handled: true }])
    const done = (await json<ListBody>(await appGet("/tickets?tab=selesai", t.cookie))).data
    expect(done.items).toMatchObject([{ ticketId: "TK0000001", status: "Replied", handled: true }])
    expect(done.counts).toEqual({ perlu_dibalas: 0, diproses: 0, selesai: 1, semua: 1 })
    // The time of the answer that was read is kept, not the time of the press: an answer from that same second still counts.
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("SELECT handled_at FROM mengantar_tickets").one())).toEqual({ handled_at: at })
    // Mengantar still waits, so the background walk goes on and finds the next answer.
    expect(await ticketTimer(t)).not.toBeNull()
    // Other news of the ticket is no answer.
    Object.assign(mockTickets.get("TK0000001")!, { priorityProgress: "IN_PROGRESS", updatedAt: iso(Date.now() + 5) })
    await rewind(t)
    await appGet("/tickets", t.cookie)
    expect(await counts()).toEqual(all(0))
    mockTicketAnswer("TK0000001")
    await rewind(t)
    await appGet("/tickets", t.cookie)
    expect(await counts()).toEqual(all(1))
    // Undo by the owner.
    const newest = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ at: number }>("SELECT last_reply_at AS at FROM mengantar_tickets").one().at)
    expect((await mark(t.cookie, true, newest)).handled).toBe(true)
    expect(await counts()).toEqual(all(0))
    expect((await mark(t.cookie, false)).handled).toBe(false)
    expect(await counts()).toEqual(all(1))
    const audits = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ a: string; m: string }>("SELECT actor_id AS a, metadata_json AS m FROM audit_logs WHERE action = 'ticket.handled' ORDER BY rowid").toArray().map((x) => [x.a === kasir.id, JSON.parse(x.m) as unknown]))
    expect(audits).toEqual([[true, { ticketId: "TK0000001", handled: true }], [false, { ticketId: "TK0000001", handled: true }], [false, { ticketId: "TK0000001", handled: false }]])
  })

  it.each([
    // [type, claim result, locked, tab after `Tidak Perlu Dibalas`]
    ["damaged", null, false, "diproses"],
    ["rts", "Pending", false, "diproses"],
    ["damaged", "Checking", false, "diproses"],
    ["damaged", "Waiting", false, "diproses"],
    ["rts", "Appeal", false, "diproses"],
    ["damaged", "Approved", false, "selesai"],
    ["damaged", "Disapproved", false, "selesai"],
    ["damaged", "Pending", true, "selesai"],
    ["order", null, false, "selesai"],
  ] as const)("a %s ticket (%s, locked %s) put away stands in %s only, and every count equals its list", async (type, claimResult, isForceClosed, tab) => {
    const slug = `tiketklaim${type.length}${(claimResult ?? "kosong").toLowerCase()}${isForceClosed ? "k" : ""}`
    const { t, at } = await wait(slug)
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE mengantar_tickets SET type = ?, claim_result = ?, is_force_closed = ?", type, claimResult, isForceClosed ? 1 : 0))
    const admin = await adminSession()
    const claims = async () => {
      const list = (await json<ListBody>(await appGet("/tickets?tab=diproses&type=klaim", t.cookie))).data.items.length
      const beranda = (await json<{ data: { data: { actions: { claimsOpen: number } } } }>(await appGet("/dashboard", t.cookie))).data.data.actions.claimsOpen
      const owner = (await json<{ data: { claimsOpen: number; diproses: number; selesai: number } }>(await ownerGet(`/gerai/${slug}/tickets`, admin))).data
      return { list, beranda, owner: owner.claimsOpen, diproses: owner.diproses, selesai: owner.selesai }
    }
    expect((await mark(t.cookie, true, at)).handled).toBe(true)
    for (const x of ["perlu_dibalas", "diproses", "selesai"] as const) {
      const r = (await json<ListBody>(await appGet(`/tickets?tab=${x}`, t.cookie))).data
      expect([r.items.length, r.counts[x]], x).toEqual(x === tab ? [1, 1] : [0, 0])
    }
    const n = tab === "diproses" ? 1 : 0
    expect(await claims()).toEqual({ list: n, beranda: n, owner: n, diproses: n, selesai: 1 - n })
    // The next answer brings it back.
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE mengantar_tickets SET last_reply_at = last_reply_at + 1"))
    expect((await json<ListBody>(await appGet("/tickets?tab=perlu_dibalas", t.cookie))).data.counts).toEqual({ perlu_dibalas: 1, diproses: 0, selesai: 0, semua: 1 })
  })

  it("an answer the member has not seen is never put away; only a waiting ticket of this gerai can be", async () => {
    const { t, at } = await wait("tiketbiardua")
    const counts = await counter(t, "tiketbiardua")
    const other = await tiketGerai("tiketbiarlain")
    expect(await mark(t.cookie, true, at - 1)).toMatchObject({ status: 409, code: "TICKET_NEWER_ANSWER" })
    expect(await mark(t.cookie, true)).toMatchObject({ status: 409, code: "TICKET_NEWER_ANSWER" })
    expect((await appPost("/tickets/TK0000001/handled", t.cookie, { answerAt: at })).status).toBe(422)
    expect(await mark(other.cookie, true, at)).toMatchObject({ status: 404, code: "TICKET_NOT_FOUND" })
    expect(await counts()).toEqual(all(1))
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE mengantar_tickets SET status = 'Pending'"))
    expect(await mark(t.cookie, true, at)).toMatchObject({ status: 409, code: "TICKET_NOT_WAITING" })
    // Mengantar gives no answer time: the header's own time stands in, on both sides.
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE mengantar_tickets SET status = 'Replied', last_reply_at = NULL"))
    expect(await mark(t.cookie, true, at)).toMatchObject({ status: 200, handled: true })
    expect(await counts()).toEqual(all(0))
  })
})
