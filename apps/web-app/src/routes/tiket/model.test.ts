import { describe, expect, it } from "vitest"
import { agoLabel, attachmentChips, attachmentError, CATEGORIES, CATEGORY_HINT, claimDeadlines, deadlineDate, defaultTab, draftKey, filedLate, initialType, insertSnippet, isUncertainReply, joinDraft, listQuery, listTime, messageError, messageTime, parsePage, parseType, replyNotice, rowChips, senderLabel, subjectOf, suggestionFor, takenTickets, typeBlock, type CanCreate, type TicketRow } from "./model"

// 2026-12-19 10:15 WIB = 03:15 UTC.
const NOW = Date.parse("2026-12-19T03:15:00Z")

describe("WIB times", () => {
  it("today shows HH.mm, earlier days D MMM, another year adds the year", () => {
    expect(listTime(Date.parse("2026-12-19T01:05:00Z"), NOW)).toBe("08.05")
    // 23:30 WIB on the 18th is still "yesterday" although it is the 18th 16:30 UTC.
    expect(listTime(Date.parse("2026-12-18T16:30:00Z"), NOW)).toBe("18 Des")
    // 00:30 WIB on the 19th (17:30 UTC on the 18th) is today.
    expect(listTime(Date.parse("2026-12-18T17:30:00Z"), NOW)).toBe("00.30")
    expect(listTime(Date.parse("2025-12-12T03:00:00Z"), NOW)).toBe("12 Des 2025")
    expect(listTime(null, NOW)).toBe("—")
  })
  it("message time accepts ISO strings", () => {
    expect(messageTime("2026-12-18T02:12:00.000Z", NOW)).toBe("18 Des 09.12")
    expect(messageTime("2026-12-19T03:00:00.000Z", NOW)).toBe("10.00")
    expect(messageTime("bukan tanggal", NOW)).toBe("")
  })
  it("relative refresh label", () => {
    expect(agoLabel(NOW - 20_000, NOW)).toBe("Diperbarui baru saja")
    expect(agoLabel(NOW - 3 * 60_000, NOW)).toBe("Diperbarui 3 menit lalu")
    expect(agoLabel(NOW - 2 * 3_600_000, NOW)).toBe("Diperbarui 2 jam lalu")
    expect(agoLabel(null, NOW)).toBe("Belum pernah diperbarui")
  })
  it("claim deadlines from Mengantar dates", () => {
    expect(deadlineDate("2026-12-22")).toBe("22 Des 2026")
    expect(deadlineDate(null)).toBeNull()
    expect(claimDeadlines("rts", { returnClaim: "2026-12-22", lostClaim: null, damagedClaim: null })).toEqual([{ label: "Batas klaim", date: "22 Des 2026" }])
    expect(claimDeadlines("damaged", { returnClaim: null, lostClaim: "2026-12-21", damagedClaim: null })).toEqual([{ label: "Batas klaim", date: "21 Des 2026" }])
    // Both dates: which one applies depends on the order being marked lost, so both are named.
    expect(claimDeadlines("damaged", { returnClaim: null, lostClaim: "2026-12-21", damagedClaim: "2026-12-12" })).toEqual([
      { label: "Batas klaim rusak", date: "12 Des 2026" },
      { label: "Batas klaim hilang", date: "21 Des 2026" },
    ])
    expect(claimDeadlines("order", { returnClaim: "2026-12-22", lostClaim: null, damagedClaim: null })).toEqual([])
  })
})

describe("filedLate", () => {
  const none = { returnClaim: null, lostClaim: null, damagedClaim: null }
  const made = (iso: string) => Date.parse(iso)
  it("compares the WIB day the claim was made with the latest deadline of its type", () => {
    const d = { returnClaim: "2026-12-10", lostClaim: "2026-12-15", damagedClaim: "2026-12-12" }
    // 23.30 WIB on the 15th is on time; 00.30 WIB on the 16th is not (still the 15th in UTC).
    expect(filedLate({ type: "damaged", createdAt: made("2026-12-15T16:30:00Z") }, d)).toBe(false)
    expect(filedLate({ type: "damaged", createdAt: made("2026-12-15T17:30:00Z") }, d)).toBe(true)
    expect(filedLate({ type: "rts", createdAt: made("2026-12-10T10:00:00Z") }, d)).toBe(false)
    expect(filedLate({ type: "rts", createdAt: made("2026-12-11T10:00:00Z") }, d)).toBe(true)
  })
  it("is false when a date is unknown or the ticket is no claim", () => {
    expect(filedLate({ type: "damaged", createdAt: NOW }, none)).toBe(false)
    expect(filedLate({ type: "damaged", createdAt: null }, { ...none, lostClaim: "2026-12-01" })).toBe(false)
    expect(filedLate({ type: "order", createdAt: NOW }, { ...none, lostClaim: "2026-12-01", returnClaim: "2026-12-01" })).toBe(false)
  })
})

describe("validation mirrors the server", () => {
  it("message length is counted trimmed", () => {
    expect(messageError("   ", 5)).toBe("Pesan wajib diisi.")
    expect(messageError("  abcd  ", 5)).toBe("Pesan minimal 5 karakter.")
    expect(messageError("  abcde  ", 5)).toBeNull()
    expect(messageError("x".repeat(29), 30)).toBe("Pesan minimal 30 karakter.")
    expect(messageError("x".repeat(2001), 30)).toBe("Pesan maksimal 2.000 karakter.")
  })
  it("attachments: JPG/JPEG/PNG ≤ 2 MB, MP4/MOV ≤ 10 MB", () => {
    expect(attachmentError({ name: "a.JPG", size: 2 * 1024 * 1024 })).toBeNull()
    expect(attachmentError({ name: "a.png", size: 2 * 1024 * 1024 + 1 })).toBe("Foto lebih dari 2 MB.")
    expect(attachmentError({ name: "a.mov", size: 10 * 1024 * 1024 })).toBeNull()
    expect(attachmentError({ name: "a.mp4", size: 10 * 1024 * 1024 + 1 })).toBe("Video lebih dari 10 MB.")
    expect(attachmentError({ name: "a.heic", size: 10 })).toMatch(/^Format tidak didukung/)
    expect(attachmentError({ name: "a.gif", size: 10 })).toMatch(/^Format tidak didukung/)
  })
  it("attachment chips are numbered per kind", () => {
    expect(attachmentChips(["https://x/a.jpg", "https://x/b.MP4?sig=1", "https://x/c.png"]).map((c) => c.label)).toEqual(["Foto 1", "Video 1", "Foto 2"])
  })
})

describe("create sheet eligibility", () => {
  const all: CanCreate = { order: true, rts: false, damaged: true }
  it("a Kasir never gets a claim type; no resi blocks every type", () => {
    expect(typeBlock("damaged", all, { hasAwb: true, owner: false })).toBe("Klaim hanya bisa diajukan pemilik gerai")
    expect(typeBlock("order", all, { hasAwb: false, owner: true })).toBe("Belum ada resi")
    expect(typeBlock("rts", all, { hasAwb: true, owner: true })).toBe("Klaim retur hanya untuk status RTS")
    expect(typeBlock("order", { ...all, order: "Tiket pengiriman sudah ada" }, { hasAwb: true, owner: true })).toBe("Tiket pengiriman sudah ada")
  })
  it("starts on the suggestion when allowed, else the first allowed type", () => {
    expect(initialType("damaged", all, { hasAwb: true, owner: true })).toBe("damaged")
    expect(initialType("damaged", all, { hasAwb: true, owner: false })).toBe("order")
    expect(initialType("rts", { order: false, rts: false, damaged: false }, { hasAwb: true, owner: true })).toBeNull()
  })
  it("a taken type leads to its ticket, only among the types offered", () => {
    const items = [{ ticketId: "TK1", type: "damaged" }, { ticketId: "TK2", type: "order" }] as TicketRow[]
    expect(takenTickets(["order", "rts", "damaged"], items).map((t) => t.ticketId)).toEqual(["TK2", "TK1"])
    expect(takenTickets(["order"], items).map((t) => t.ticketId)).toEqual(["TK2"])
  })
  it("Kendala & Klaim buckets suggest a type (spec 04 §4.7)", () => {
    expect(suggestionFor("tidak_bergerak")).toEqual({ type: "order", category: "StuckProgress" })
    expect(suggestionFor("gagal_antar")).toEqual({ type: "order", category: "RequestRedelivery" })
    expect(suggestionFor("bisa_klaim")).toEqual({ type: "damaged" })
    expect(suggestionFor("selisih_berat")).toEqual({ type: "order" })
  })
})

describe("list plumbing", () => {
  it("query string drops empty filters and page 1", () => {
    expect(listQuery({})).toBe("")
    expect(listQuery({ tab: "diproses", type: "klaim", q: "  k7p2qxa ", page: 1 })).toBe("tab=diproses&type=klaim&q=k7p2qxa")
    expect(listQuery({ page: 3 })).toBe("page=3")
  })
  it("default tab follows the server rule", () => {
    expect(defaultTab({ perlu_dibalas: 2, diproses: 0, selesai: 0, semua: 2 })).toBe("perlu_dibalas")
    expect(defaultTab({ perlu_dibalas: 0, diproses: 3, selesai: 0, semua: 3 })).toBe("semua")
    expect(defaultTab(undefined)).toBe("semua")
  })
  it("page param", () => {
    expect(parsePage("2")).toBe(2)
    expect(parsePage(0)).toBe(1)
    expect(parsePage("x")).toBe(1)
  })
  it("subject: category for shipment tickets, kind for claims", () => {
    expect(subjectOf({ type: "order", category: "StuckProgress" })).toBe("Pengiriman tidak ada update")
    expect(subjectOf({ type: "order", category: "Others" })).toBe("Lainnya")
    expect(subjectOf({ type: "damaged", category: null })).toBe("Klaim Rusak/Hilang")
  })
  it("an unknown reply outcome is never treated as a plain failure", () => {
    expect(isUncertainReply(0, "NETWORK")).toBe(true)
    expect(isUncertainReply(502, "UPSTREAM")).toBe(true)
    expect(isUncertainReply(409, "TICKET_REPLY_UNCERTAIN")).toBe(true)
    expect(isUncertainReply(400, "VALIDATION")).toBe(false)
  })
})

describe("list row chips", () => {
  const row = { type: "order" as const, status: "Open", priority: "Medium", isPrioritized: false }
  const labels = (r: Partial<typeof row> | { type: "damaged" }, tab: Parameters<typeof rowChips>[1]) => rowChips({ ...row, ...r }, tab).map((c) => c.label)
  it("the status shows in Semua and Diproses only", () => {
    expect(labels({}, "semua")).toEqual(["Menunggu Balasan"])
    expect(labels({ status: "Pending" }, "diproses")).toEqual(["Sedang Diproses"])
    expect(labels({ status: "Replied" }, "perlu_dibalas")).toEqual([])
    expect(labels({ status: "Closed" }, "selesai")).toEqual([])
  })
  it("an answer put away with Tidak Perlu Dibalas never reads Perlu Dibalas", () => {
    const put = { ...row, status: "Replied", handled: true }
    for (const tab of ["semua", "selesai"] as const) expect(rowChips(put, tab)).toEqual([{ label: "Tidak Perlu Dibalas", tone: "muted" }])
    expect(rowChips({ ...put, handled: false }, "semua")).toEqual([{ label: "Perlu Dibalas", tone: "warn" }])
  })
  it("urgency above normal for shipment tickets, and Mengantar's own priority", () => {
    expect(rowChips({ ...row, priority: "Urgent" }, "selesai")).toEqual([{ label: "Mendesak", tone: "danger" }])
    expect(labels({ priority: "High", isPrioritized: true }, "perlu_dibalas")).toEqual(["Tinggi", "Diprioritaskan"])
    expect(rowChips({ type: "damaged", status: "Replied", priority: "High", isPrioritized: false }, "perlu_dibalas")).toEqual([])
    expect(rowChips({ ...row, priority: null }, "perlu_dibalas")).toEqual([])
  })
})

it("notice above the reply: appeal on a refused claim, closed otherwise, none when locked", () => {
  const t = { type: "damaged" as const, status: "Replied", claimResult: "Disapproved" as string | null }
  expect(replyNotice(t, false)).toBe("banding")
  expect(replyNotice({ ...t, status: "Closed" }, false)).toBe("banding")
  expect(replyNotice({ ...t, status: "Closed" }, true)).toBeNull()
  expect(replyNotice({ ...t, status: "Closed", claimResult: "Appeal" }, false)).toBe("ditutup")
  expect(replyNotice({ type: "order", status: "Closed", claimResult: null }, false)).toBe("ditutup")
  expect(replyNotice({ type: "order", status: "Open", claimResult: null }, false)).toBeNull()
})

it("every category says what to write", () => {
  expect(CATEGORIES.map((c) => CATEGORY_HINT[c.value])).toEqual([
    "Tulis sejak kapan paket tidak bergerak.",
    "Hubungi penerima dulu, lalu tulis kapan ia bisa menerima paket.",
    "Tulis status yang benar menurut Anda dan buktinya.",
    "Tulis siapa yang mengambil dan kapan.",
    "Untuk paket yang bermasalah di jalan dan perlu dikembalikan.",
    "Tulis sampai tanggal berapa paket ditahan.",
  ])
})

it("`Klaim Ditolak` is a type filter of its own", () => {
  expect(parseType("klaim_ditolak")).toBe("klaim_ditolak")
  expect(parseType("ditolak")).toBeUndefined()
  expect(listQuery({ tab: "semua", type: "klaim_ditolak" })).toBe("tab=semua&type=klaim_ditolak")
})

describe("insertSnippet", () => {
  it("appends to an empty draft, joins with a space, and inserts at the cursor", () => {
    expect(insertSnippet("", "Halo.")).toEqual({ text: "Halo.", caret: 5 })
    expect(insertSnippet("Paket JX1", "Mohon dicek.")).toEqual({ text: "Paket JX1 Mohon dicek.", caret: 22 })
    expect(insertSnippet("Awal akhir", "TENGAH", 5)).toEqual({ text: "Awal TENGAH akhir", caret: 11 })
  })
})

it("sender: the name Mengantar gives is shown, its fallback names are not", () => {
  expect(senderLabel("MENGANTAR", "CS - Rina")).toBe("Mengantar · CS - Rina")
  expect(senderLabel("EXPEDITION", "JNE Hub Jakarta")).toBe("Kurir · JNE Hub Jakarta")
  expect(senderLabel("MENGANTAR", "Mengantar")).toBe("Mengantar")
  expect(senderLabel("EXPEDITION", "Expedition")).toBe("Kurir")
  expect(senderLabel("MENGANTAR", null)).toBe("Mengantar")
  // The server names a gerai message; without that label it is never claimed as the viewer's own.
  expect(senderLabel("SELLER", "Toko Contoh", { label: "Gerai · Rina", isMe: false })).toBe("Gerai · Rina")
  expect(senderLabel("SELLER", "Toko Contoh")).toBe("Gerai")
})

it("a message kept as a draft never replaces an earlier draft", () => {
  expect(joinDraft("", "Pesan baru")).toBe("Pesan baru")
  expect(joinDraft("Draf lama ", "Pesan baru")).toBe("Draf lama\n\nPesan baru")
  expect(joinDraft("Pesan baru", "Pesan baru")).toBe("Pesan baru")
})

it("draft keys are per gerai and member, under the prefix `Keluar` clears (app-shell logout)", () => {
  expect(draftKey("t1", "u1", "TK1")).toBe("tiket-draft:t1:u1:TK1")
  expect(draftKey("t1", "u2", "TK1")).not.toBe(draftKey("t1", "u1", "TK1"))
})
