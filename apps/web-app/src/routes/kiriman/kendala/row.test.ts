import { describe, expect, it } from "vitest"
import { conflictText, movedText, stateText, ticketNotice, when } from "./row"

const SCAN = Date.UTC(2026, 11, 10, 2) // 10 Dec 09.00 WIB
const AT = /10 Des,? 09\.00 WIB/

describe("what a Kendala row says", () => {
  it("a refused or uncertain INV names its state in Perlu Tindakan; every other row keeps its scan", () => {
    expect(["failed", "reconciliation_needed", "cancel_unknown"].map((s) => stateText("perlu_tindakan", s))).toEqual(["Gagal diterbitkan", "Status belum pasti — sedang diperiksa", "Pembatalan belum pasti"])
    // `issued` = cancelled by the courier; no state = an answer of an older server.
    expect([stateText("perlu_tindakan", "issued"), stateText("perlu_tindakan", undefined), stateText("tidak_bergerak", "cancel_unknown")]).toEqual([null, null, null])
  })

  it("says how long a parcel stands still only in Tidak Bergerak: elsewhere it may have arrived", () => {
    const r = { last_scan_at: SCAN, band: "15-30h" }
    expect(movedText("tidak_bergerak", r)).toMatch(/^Pindai terakhir 10 Des,? 09\.00 WIB · tidak bergerak 15–30 hari$/)
    for (const b of ["gagal_antar", "selisih_berat", "bisa_klaim", "bertentangan", "perlu_tindakan"] as const) expect(movedText(b, r), b).toMatch(/^Pindai terakhir 10 Des,? 09\.00 WIB$/)
    expect(movedText("tidak_bergerak", { ...r, handed_over_at: SCAN, last_scan_at: null })).toMatch(/^Diserahkan ke kurir 10 Des,? 09\.00 WIB · tidak bergerak/)
  })

  it("names both statuses that contradict each other", () => {
    expect(conflictText({ status: "rts_at_gerai", provider_status: "delivered" })).toBe("Mengantar: Terkirim · Gerai: Retur di gerai")
    expect(conflictText({ status: "cancelled", provider_status: "in_transit" })).toBe("Mengantar: Dalam perjalanan · Gerai: Dibatalkan")
  })

  it("a time ends in WIB once; an unknown one stays a dash", () => {
    expect(when(SCAN)).toMatch(new RegExp(`^${AT.source}$`))
    expect(when(null)).toBe("—")
  })
})

describe("the ticket notice", () => {
  const read = (ticketsState: "ok" | "failed" | "forbidden" | "key_missing", ticketsSyncedAt: number | null, tickets: unknown[] = []) => ({ ticketsState, ticketsSyncedAt, rows: [{ tickets }] })
  it("Bisa Klaim says that tickets could not be read, also without a ticket in the list and without an earlier read", () => {
    for (const state of ["failed", "forbidden"] as const) {
      expect(ticketNotice("bisa_klaim", read(state, SCAN))).toMatch(/^Status tiket terakhir dibaca 10 Des,? 09\.00 WIB\.$/)
      expect(ticketNotice("bisa_klaim", read(state, null))).toBe("Status tiket belum bisa dibaca.")
      expect(ticketNotice("bisa_klaim", { ...read(state, SCAN), rows: [] })).toMatch(AT)
    }
  })
  it("another list says it only for the ticket states it shows; a good read says nothing", () => {
    expect(ticketNotice("gagal_antar", read("failed", SCAN))).toBeNull()
    expect(ticketNotice("gagal_antar", read("failed", SCAN, [{}]))).toMatch(AT)
    expect([ticketNotice("bisa_klaim", read("ok", SCAN, [{}])), ticketNotice("bisa_klaim", { rows: [] }), ticketNotice("bisa_klaim", null)]).toEqual([null, null, null])
  })
})
