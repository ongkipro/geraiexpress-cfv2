import { describe, expect, it } from "vitest"
import { CLAIM_WINDOWS, claimLimit, countdown, holdLimit, isReturnFinished, stuckBand, type Anchors } from "../src/claims"

const T = Date.UTC(2026, 10, 10, 3, 0)
const H = 3600_000
const D = 24 * H
const at = (s: string) => Date.parse(`${s}:00+07:00`)
const none: Anchors = { heardAt: null, lastStatusAt: null, lostAt: null, pickedUpAt: null, deliveredAt: null, returnStartedAt: null, returnedAt: null }
/** Midnight WIB after the day of `t`: the app refuses only from there. */
const eod = (t: number) => (Math.floor((t + 7 * H) / D) + 1) * D - 7 * H
const dated = (t: number) => ({ at: t, refuseAt: eod(t), lateNote: "Hari ini hari terakhir. Ajukan sekarang." })
const limit = (courier: string, kind: "rusak" | "hilang" | "isi_kurang", a: Partial<Anchors>) => claimLimit(courier, kind, { ...none, ...a })

describe("claim deadlines (Mengantar help 8140017)", () => {
  it("calendar windows refuse from the end of the shown WIB day: J&T lost 3×24 h, damage 5 days; SiCepat lost 14 days", () => {
    expect(limit("JT", "hilang", { lastStatusAt: T - 10 * H, lostAt: T })).toEqual(dated(T + 72 * H))
    expect(limit("JT", "rusak", { lastStatusAt: T })).toEqual(dated(T + 5 * D))
    expect(limit("SiCepat", "hilang", { lostAt: T })).toEqual(dated(T + 14 * D))
  })
  it("the last day stays open until midnight WIB: J&T damage, last status 7 Dec 09.00, is on time all of 12 Dec", () => {
    const l = limit("JT", "rusak", { lastStatusAt: at("2026-12-07T09:00") })
    expect(countdown(l, at("2026-12-12T08:00"))).toMatchObject({ label: "sisa 1 jam", expired: false, closable: false })
    for (const t of ["2026-12-12T09:05", "2026-12-12T23:59"]) expect(countdown(l, at(t))).toEqual({ label: "Mungkin sudah lewat", tone: "warn", expired: false, closable: false, note: "Hari ini hari terakhir. Ajukan sekarang." })
    expect(countdown(l, at("2026-12-13T00:00"))).toMatchObject({ label: "Kedaluwarsa", expired: true, closable: true })
  })
  it("SAP and Lion lost windows run from pickup; unknown courier or anchor → no date, never refused", () => {
    expect(limit("Sap", "hilang", { lastStatusAt: T, lostAt: T, pickedUpAt: T - D }).at).toBe(T + 59 * D)
    expect(limit("lion", "hilang", { lastStatusAt: T, lostAt: T })).toMatchObject({ at: null, refuseAt: null })
    expect(limit("ninja", "hilang", { lastStatusAt: T, lostAt: T, pickedUpAt: T })).toEqual({ at: null, refuseAt: null })
  })
  it("SPX damage and contents: 7 days delivered, 14 days returned; a return in progress has no date yet", () => {
    for (const kind of ["rusak", "isi_kurang"] as const) {
      expect(limit("spx", kind, { deliveredAt: T })).toEqual(dated(T + 7 * D))
      expect(limit("spx", kind, { returnStartedAt: T - 8 * D, returnedAt: T })).toEqual(dated(T + 14 * D))
      expect(limit("spx", kind, { heardAt: T, returnStartedAt: T - 60 * D })).toEqual({ at: null, refuseAt: null, waiting: true, closeAt: T + 14 * D })
    }
    expect(countdown({ at: null, refuseAt: null, waiting: true }, T)).toMatchObject({ label: "Batas dihitung setelah paket berstatus kembali.", expired: false, closable: false })
  })
  it("JNE contents: 7 days delivered refuse; 14 days from the first RTS only warn", () => {
    expect(limit("JNE", "isi_kurang", { deliveredAt: T })).toEqual(dated(T + 7 * D))
    const back = limit("JNE", "isi_kurang", { returnStartedAt: T })
    expect(back).toMatchObject({ at: T + 14 * D, refuseAt: null })
    expect(countdown(back, T + 13 * D)).toMatchObject({ expired: false, closable: false })
    expect(countdown(back, T + 90 * D)).toMatchObject({ label: "Mungkin sudah lewat", expired: false, closable: true })
  })
  it("J&T contents show 14 or 7 days with the 30-day note, and refuse only after 30", () => {
    const back = limit("JT", "isi_kurang", { returnStartedAt: T - 3 * D, returnedAt: T })
    // Under way: the same 30 days, all of the last one, before the row may be closed, but no refusal.
    const running = limit("JT", "isi_kurang", { returnStartedAt: T })
    expect([T + 8 * D, T + 30 * D, eod(T + 30 * D)].map((t) => countdown(running, t)).map((c) => [c.label, c.expired, c.closable])).toEqual([["Mungkin sudah lewat", false, false], ["Mungkin sudah lewat", false, false], ["Mungkin sudah lewat", false, true]])
    expect(limit("JT", "isi_kurang", { deliveredAt: T })).toMatchObject({ at: T + 14 * D, refuseAt: eod(T + 30 * D) })
    expect(back).toMatchObject({ at: T + 7 * D, refuseAt: eod(T + 30 * D) })
    expect(countdown(back, T)).toMatchObject({ label: "sisa 7 hari", note: "Isi kosong atau kurang di J&T: sampai 30 hari" })
    // Between the two dates a claim for missing goods is still on time, so the row is not offered for closing.
    expect(countdown(back, T + 8 * D)).toMatchObject({ label: "Mungkin sudah lewat", expired: false, closable: false })
    expect(countdown(back, eod(T + 30 * D))).toMatchObject({ label: "Kedaluwarsa", expired: true, closable: true })
  })
  it("a slow return: the window runs from its end; while it is only under way the start of the return warns and never refuses (F1)", () => {
    const [start, back] = [T, T + 40 * D]
    expect(limit("Sap", "isi_kurang", { returnStartedAt: start, returnedAt: back })).toEqual(dated(back + 48 * H))
    expect(limit("JT", "isi_kurang", { returnStartedAt: start, returnedAt: back })).toMatchObject({ at: back + 7 * D, refuseAt: eod(back + 30 * D) })
    expect(limit("SiCepat", "isi_kurang", { returnStartedAt: at("2026-12-01T10:00"), returnedAt: at("2026-12-07T10:00") }).at).toBe(at("2026-12-09T10:00"))
    // A delivery before the return is no end of the return; one Mengantar reports after it moves the start later.
    expect(limit("Sap", "isi_kurang", { deliveredAt: T - D, returnStartedAt: start, returnedAt: back }).at).toBe(back + 48 * H)
    expect(limit("Sap", "isi_kurang", { returnStartedAt: start, returnedAt: back, deliveredAt: back + D }).refuseAt).toBe(eod(back + D + 48 * H))
    expect(limit("Sap", "isi_kurang", { returnStartedAt: start, deliveredAt: back }).refuseAt).toBe(eod(back + 48 * H))
    for (const c of ["Sap", "SiCepat", "JT"]) {
      const running = limit(c, "isi_kurang", { deliveredAt: T - D, returnStartedAt: start, lastStatusAt: start })
      expect([c, running.refuseAt]).toEqual([c, null])
      expect(countdown(running, back)).toMatchObject({ label: "Mungkin sudah lewat", expired: false, closable: true })
    }
    expect(countdown(limit("Sap", "isi_kurang", { returnStartedAt: start }), back).note).toBe("Batas dihitung sejak retur dimulai, jadi bisa lebih panjang. Tanyakan ke Live Chat Mengantar.")
  })
  it("no delivery, return or loss report yet: no date and never refused; the owner may give it up after a whole window without news (F1, F4)", () => {
    const quiet = { heardAt: T }
    for (const [c, kind, days] of [["Sap", "isi_kurang", 2], ["JT", "isi_kurang", 30], ["JNE", "isi_kurang", 14], ["JT", "hilang", 3], ["JNE", "hilang", 7], ["anteraja", "hilang", 7], ["SiCepat", "hilang", 14], ["spx", "hilang", 14], ["lion", "hilang", 30]] as const) {
      const l = limit(c, kind, quiet)
      expect([c, kind, l.at, l.refuseAt]).toEqual([c, kind, null, null])
      expect([c, kind, countdown(l, T + days * D - 1).closable]).toEqual([c, kind, false])
      expect([c, kind, countdown(l, T + days * D)]).toEqual([c, kind, expect.objectContaining({ tone: "muted", expired: false, closable: true })])
    }
  })
  it("every courier and kind: only its own event gives a date or a refusal, and whatever is known the row can be closed one day", () => {
    const states: Record<string, Partial<Anchors>> = {
      silent: {},
      moving: { lastStatusAt: T, pickedUpAt: T },
      delivered: { lastStatusAt: T, pickedUpAt: T, deliveredAt: T },
      returning: { lastStatusAt: T, pickedUpAt: T, returnStartedAt: T },
      returned: { lastStatusAt: T, pickedUpAt: T, returnStartedAt: T, returnedAt: T },
      lost: { lastStatusAt: T, pickedUpAt: T, lostAt: T },
    }
    const refusing: Record<string, string[]> = { last_status: ["moving", "delivered", "returning", "returned", "lost"], lost_status: ["lost"], picked_up: ["moving", "delivered", "returning", "returned", "lost"], delivered_or_returned: ["delivered", "returned"] }
    for (const [courier, kinds] of Object.entries(CLAIM_WINDOWS)) {
      for (const [kind, w] of Object.entries(kinds)) {
        const l = (name: string) => limit(courier, kind as "rusak", { heardAt: T, ...states[name] })
        const refused = Object.keys(states).filter((s) => l(s).refuseAt !== null)
        // JNE has no reliable end of the return, and a working-day window never refuses.
        const allowed = w.off ? [] : courier === "JNE" && w.anchor === "delivered_or_returned" ? ["delivered"] : refusing[w.anchor]
        expect([courier, kind, refused]).toEqual([courier, kind, allowed])
        for (const s of Object.keys(states)) {
          expect([courier, kind, s, countdown(l(s), T + D).closable, countdown(l(s), T + 120 * D).closable]).toEqual([courier, kind, s, false, true])
        }
      }
    }
  })
  it("a courier without a published window: no date, never refused, and closable 30 days after the last news", () => {
    for (const kind of ["rusak", "hilang", "isi_kurang"] as const) {
      const l = limit("ninja", kind, { heardAt: T, lastStatusAt: T, lostAt: T, pickedUpAt: T, deliveredAt: T, returnedAt: T })
      expect([l.at, l.refuseAt]).toEqual([null, null])
      expect([T + 30 * D - 1, T + 30 * D].map((now) => countdown(l, now))).toMatchObject([{ label: "Batas tidak diketahui", expired: false, closable: false }, { expired: false, closable: true }])
    }
  })
  it("working days in WIB: iDexpress Friday 15.00 → Tuesday 15.00, SiCepat Saturday 15.00 → Tuesday 15.00; late only warns", () => {
    // 4 December 2026 is a Friday.
    for (const kind of ["rusak", "isi_kurang"] as const) {
      expect(limit("iDexpress", kind, { lastStatusAt: at("2026-12-04T15:00"), returnedAt: at("2026-12-04T15:00") }).at).toBe(at("2026-12-08T15:00"))
      expect(limit("SiCepat", kind, { lastStatusAt: at("2026-12-05T15:00"), returnStartedAt: at("2026-12-05T15:00") }).at).toBe(at("2026-12-08T15:00"))
    }
    expect(limit("iDexpress", "hilang", { lostAt: at("2026-12-04T15:00") }).at).toBe(at("2026-12-09T15:00"))
    // A start on a day off counts from the next working day; 23.30 WIB on Saturday is still Saturday.
    expect(limit("SiCepat", "rusak", { lastStatusAt: at("2026-12-06T10:00") }).at).toBe(at("2026-12-09T00:00"))
    expect(limit("SiCepat", "rusak", { lastStatusAt: at("2026-12-05T23:30") }).at).toBe(at("2026-12-08T23:30"))
    const late = limit("iDexpress", "rusak", { lastStatusAt: at("2026-12-04T15:00") })
    // The last day counts until midnight WIB here too: the owner gives the claim up only after it.
    expect(["2026-12-08T15:01", "2026-12-08T23:59", "2026-12-09T00:00"].map((t) => countdown(late, at(t)).closable)).toEqual([false, false, true])
    expect(countdown(late, at("2026-12-20T00:00"))).toEqual({ label: "Mungkin sudah lewat", tone: "warn", expired: false, closable: true, note: "Hari libur nasional belum dihitung. Tanyakan ke Live Chat Mengantar." })
  })
  it("the return is finished at `RTS` only where a return in progress has its own category; JNE needs the exact text", () => {
    const rts = (courier: string, text: string | null = null, category = "RTS") => isReturnFinished(courier, { mapped: "rts_in_transit", category, text })
    expect(["spx", "iDexpress", "anteraja", "lion"].map((c) => rts(c))).toEqual([true, true, true, true])
    expect(["JNE", "SiCepat", "Sap", "JT", "pos"].map((c) => rts(c))).toEqual([false, false, false, false, false])
    expect([rts("JNE", " rts "), rts("JNE", "SHIPMENT RETURN"), rts("spx", null, "RETURN IN PROGRESS")]).toEqual([true, false, false])
    expect(isReturnFinished("JT", { mapped: "provider_returned", category: "RETURNED", text: null })).toBe(true)
  })
  it("how long a courier holds a failed delivery (Mengantar help 5502313)", () => {
    // Monday 21 December 2026.
    const first = at("2026-12-21T10:00")
    for (const c of ["SiCepat", "Sap", "JT", "lion", "anteraja", "pos"]) expect(holdLimit(c, first, first)).toEqual({ until: at("2026-12-28T10:00"), label: "Perkiraan batas instruksi: 28 Des", tone: "warn" })
    expect(holdLimit("iDexpress", first, first)!.until).toBe(at("2026-12-27T10:00"))
    // JNE counts Monday to Saturday, so one Sunday is skipped.
    expect(holdLimit("JNE", first, first)!.until).toBe(at("2026-12-29T10:00"))
    expect(holdLimit("JT", first, at("2026-12-28T23:59"))!.label).toBe("Perkiraan batas instruksi: 28 Des")
    expect(holdLimit("JT", first, at("2026-12-29T00:00"))!.label).toBe("Mungkin sudah diproses retur")
    expect(holdLimit("spx", first, at("2027-02-01T00:00"))).toMatchObject({ until: null, label: "SPX menahan 5 hari setelah gagal ketiga, atau sejak penerima menolak." })
    expect([holdLimit("ninja", first, first), holdLimit("JT", null, first)]).toEqual([null, null])
  })
  it("countdown chips and stuck bands", () => {
    const by = (t: number | null) => ({ at: t, refuseAt: t })
    expect(countdown(by(T + 18 * H), T)).toEqual({ label: "sisa 18 jam", tone: "danger", expired: false, closable: false, note: null })
    expect(countdown(by(T + 30 * H), T)).toEqual({ label: "sisa 30 jam", tone: "warn", expired: false, closable: false, note: null })
    expect(countdown(by(T + 5 * D), T)).toEqual({ label: "sisa 5 hari", tone: "safe", expired: false, closable: false, note: null })
    expect(countdown(by(T - 1), T)).toMatchObject({ label: "Kedaluwarsa", expired: true, closable: true })
    expect(countdown(by(null), T)).toMatchObject({ label: "Batas tidak diketahui", closable: false })
    expect(stuckBand(T - 47 * H, T)).toBeNull()
    expect(stuckBand(T - 49 * H, T)).toBe("48j-4h")
    expect(stuckBand(T - 6 * 24 * H, T)).toBe("5-14h")
    expect(stuckBand(T - 20 * 24 * H, T)).toBe("15-30h")
    expect(stuckBand(T - 31 * 24 * H, T)).toBe(">30h")
  })
})
