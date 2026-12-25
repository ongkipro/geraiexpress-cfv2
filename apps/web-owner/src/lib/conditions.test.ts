import { describe, expect, it } from "vitest"
import { conditionChips, matchesCondition, type Condition, type GeraiHealth } from "./conditions"

const NOW = Date.UTC(2026, 11, 20, 5)
const H = 3_600_000
const health = (o: Partial<GeraiHealth>): GeraiHealth => ({ connected: true, financeOkAt: NOW, financeSince: NOW, financeError: null, oldestInboxAt: null, failedStreak: false, stuckBatches: 0, discrepancies: 0, ticketsReplied: 0, ticketsReadAt: NOW, claimsDue: 0, ...o })
const gerai = (h: GeraiHealth | null, trouble: Condition["trouble"] = []): Condition => ({ slug: "contoh", name: "Gerai Contoh", health: h, trouble })
const texts = (c: Condition) => conditionChips(c, NOW).map((x) => x.text)

describe("Kondisi per Gerai", () => {
  it("no answer is something to check, never healthy, and never a claim about tickets", () => {
    const silent = gerai(null)
    expect(matchesCondition(silent, "cek")).toBe(true)
    expect(matchesCondition(silent, "tiket")).toBe(false)
    expect(texts(silent)).toEqual(["Belum terbaca"])
    expect(matchesCondition(gerai(health({})), "cek")).toBe(false)
  })
  it("says how old each figure is", () => {
    expect(texts(gerai(health({ financeOkAt: NOW - 3 * H, ticketsReplied: 2, ticketsReadAt: NOW - H / 2 }), ["keuangan", "tiket"]))).toEqual(["Keuangan 3 jam lalu", "2 tiket perlu dibalas, per 30 menit lalu"])
  })
  it("counts the Paket Massal that stand still", () => {
    expect(texts(gerai(health({ stuckBatches: 2 }), ["massal"]))).toContain("2 Paket Massal berhenti")
  })
  it("tickets never read are a dash", () => {
    expect(texts(gerai(health({ ticketsReadAt: null })))[1]).toBe("Tiket —")
  })
})
