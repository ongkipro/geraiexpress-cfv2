import { describe, expect, it } from "vitest"
import { dayText, dirChips, isDirStatus, volumeText } from "./directory"

describe("Direktori chips and volume", () => {
  it("shows a chip only when it lists something or is active", () => {
    const counts = { aktif: 9, dibatasi: 2, verifikasi: 0, mengirim: 4 }
    expect(dirChips(counts, undefined).map((c) => c.id)).toEqual(["dibatasi"])
    expect(dirChips(counts, "verifikasi").map((c) => [c.id, c.n])).toEqual([["dibatasi", 2], ["verifikasi", 0]])
    expect(dirChips(counts, "mengirim").map((c) => c.id)).toEqual(["dibatasi", "mengirim"])
    expect(dirChips(undefined, undefined)).toEqual([])
    expect(isDirStatus("toString")).toBe(false)
  })
  it("a gerai without figures shows a dash, one that sent nothing shows 0", () => {
    expect(volumeText({ paket_7h: null, paket_7h_sebelumnya: null })).toBe("—")
    expect(volumeText({ paket_7h: 0, paket_7h_sebelumnya: 1_200 })).toBe("0 · sebelumnya 1.200")
    expect(dayText("2026-12-24")).toBe("24 Des 2026")
    expect(dayText(null)).toBe("—")
  })
})
