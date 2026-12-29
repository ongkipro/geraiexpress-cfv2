import { describe, expect, it } from "vitest"
import { heldAdvice, syncedLabel, syncMessage, when } from "./model"

const NOW = Date.UTC(2026, 11, 29, 8) // 29 Des 2026, 15.00 WIB

describe("Keuangan times", () => {
  it("the last sync is a clock time, with the date when it is not today", () => {
    expect(syncedLabel(Date.UTC(2026, 11, 29, 7, 5), NOW)).toBe("Sinkron terakhir 14.05 WIB")
    expect(syncedLabel(Date.UTC(2026, 11, 28, 7, 5), NOW)).toBe("Sinkron terakhir 28 Des 14.05 WIB")
    expect(syncedLabel(null, NOW)).toBe("Belum pernah sinkron")
  })

  it("a row of another WIB year carries its year", () => {
    expect(when(Date.UTC(2026, 11, 1, 8, 50), NOW)).not.toContain("2026")
    expect(when(Date.UTC(2025, 11, 1, 8, 50), NOW)).toContain("2025")
    // 31 Dec 2025 18.00 UTC is already 1 Jan 2026 in WIB.
    expect(when(Date.UTC(2025, 11, 31, 18), NOW)).not.toMatch(/202[56]/)
    expect(when(null, NOW)).toBe("—")
  })
})

describe("heldAdvice", () => {
  it("asks for a top-up only when the balance is short or either figure is unknown, and promises no resi when it covers", () => {
    for (const [balance, held] of [[36_000, 36_000], [10_528_100, 36_000], [0, 0]] as const) expect(heldAdvice(balance, held)).toBe("Saldo cukup. Tekan Sinkronkan Sekarang untuk melanjutkan kiriman yang tertahan.")
    for (const [balance, held] of [[35_999, 36_000], [null, 36_000], [10_528_100, null]] as const) expect(heldAdvice(balance, held)).toContain("Isi saldo di aplikasi Mengantar")
  })
})

describe("syncMessage", () => {
  it("a refused or missing API key points to Pengaturan; only other failures ask to try again", () => {
    expect(syncMessage({ newRows: 0, error: "forbidden", keyRejected: true })).toMatchObject({ tone: "danger", key: true, text: expect.stringContaining("menolak API key") })
    expect(syncMessage({ newRows: 0, error: "NO_KEY" })).toMatchObject({ tone: "danger", key: true, text: expect.stringContaining("Pengaturan › Mengantar") })
    const down = syncMessage({ newRows: 0, error: "timeout" })
    expect(down.text).toContain("Coba lagi")
    expect(down.key).toBeUndefined()
    expect(syncMessage({ newRows: 3, error: null })).toEqual({ tone: "safe", text: "Sinkron selesai: 3 mutasi baru." })
  })
})
