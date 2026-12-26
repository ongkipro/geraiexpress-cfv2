import { describe, expect, it } from "vitest"
import { cleanText, GERAI_NAME_CHARS, geraiName, normalizePhone08, riskBadge, validStreet, waNumber } from "../src/contacts"

describe("contacts", () => {
  it("normalises Indonesian mobile numbers to 08…", () => {
    for (const x of ["+62 812-3456-7890", "62812 3456 7890", "0812-3456-7890", "8123456 7890"]) expect(normalizePhone08(x)).toBe("081234567890")
    for (const x of ["021-5551234", "+1 202 555 0100", "0812", "08ab12345678", null]) expect(normalizePhone08(x)).toBeNull()
    expect(waNumber("081234567890")).toBe("6281234567890")
  })
  it("street needs ≥ 2 words, no URLs or markup", () => {
    expect(validStreet("Jl. Dago Asri No. 14")).toBe("Jl. Dago Asri No. 14")
    expect(validStreet("Dago")).toBeNull()
    expect(validStreet("Jl. <b>Dago</b> 1")).toBeNull()
    expect(validStreet("lihat https://x.y untuk alamat")).toBeNull()
    expect(cleanText("  Rina   Kartika ", 60)).toBe("Rina Kartika")
    expect(cleanText("<script>", 60)).toBeNull()
  })
  it("risk badge thresholds", () => {
    expect(riskBadge(0, 0)).toEqual({ badge: "baru", rtsBps: null })
    expect(riskBadge(6, 0)).toEqual({ badge: "hijau", rtsBps: 0 })
    expect(riskBadge(4, 1)).toEqual({ badge: "hijau", rtsBps: 2000 })
    expect(riskBadge(3, 2)).toEqual({ badge: "kuning", rtsBps: 4000 })
    expect(riskBadge(1, 2)).toEqual({ badge: "merah", rtsBps: 6666 })
  })
  it("one rule for a gerai's name: letters, digits, space and ' - _ . @ &, something to read, 2 to 80 (TASK-835)", () => {
    for (const ok of ["Berkah Jaya Cell", "Caf\u00e9 Kirim \u00c9", "A&W Cell", "D'Jaya", "CV. Maju_Jaya @Dago", "88", "Toko-Ku 24"]) expect(geraiName(ok)).toEqual({ ok: true, name: ok })
    // One name however it was typed: a gap of any kind is one space, a letter and its separate accent are one letter.
    expect(geraiName("  Toko\u00a0\u3000Berkah \t Jaya\n")).toEqual({ ok: true, name: "Toko Berkah Jaya" })
    expect(geraiName("Cafe\u0301 Kita")).toEqual({ ok: true, name: "Caf\u00e9 Kita" })
    // A phone keyboard types a curly apostrophe for the straight one the rule names.
    for (const typed of ["D\u2019Jaya", "D\u2018Jaya", "D\u02bcJaya"]) expect(geraiName(typed)).toEqual({ ok: true, name: "D'Jaya" })
    expect(geraiName("x".repeat(80))).toMatchObject({ ok: true })
    for (const [bad, message] of [
      ["", "Nama gerai wajib diisi."],
      ["   ", "Nama gerai wajib diisi."],
      [null, "Nama gerai wajib diisi."],
      [88, "Nama gerai wajib diisi."],
      ["A", "Nama gerai minimal 2 karakter."],
      ["x".repeat(81), "Nama gerai maksimal 80 karakter."],
      ["Toko (Pusat)", GERAI_NAME_CHARS],
      ["<b>Toko</b>", GERAI_NAME_CHARS],
      ["Toko https://x.y", GERAI_NAME_CHARS],
      ["Toko \u{1f600}", GERAI_NAME_CHARS],
      // Letters to Unicode, nothing to the eye: the four Hangul fillers, alone or inside a name.
      ["\u3164\u3164\u3164", GERAI_NAME_CHARS],
      ["Toko\u3164Berkah", GERAI_NAME_CHARS],
      ["\u115f\u1160", GERAI_NAME_CHARS],
      ["Toko\uffa0", GERAI_NAME_CHARS],
      // Nothing to see and no gap either: refused, never turned into a space and never dropped without a word.
      ["Toko\u200bBerkah", GERAI_NAME_CHARS],
      ["Toko\ufeffBerkah", GERAI_NAME_CHARS],
      ["\ufeffToko Berkah", GERAI_NAME_CHARS],
      ["Toko Berkah\ufeff", GERAI_NAME_CHARS],
      ["Toko\u202eBerkah", GERAI_NAME_CHARS],
      ["...", "Nama gerai harus memuat huruf atau angka."],
      ["@ & -", "Nama gerai harus memuat huruf atau angka."],
    ] as const) expect(geraiName(bad), JSON.stringify(bad)).toEqual({ ok: false, message })
  })
  it("no character that shows nothing is kept in a gerai name, whatever Unicode files it under", () => {
    const unseen = /[\p{Default_Ignorable_Code_Point}\p{C}\p{Zl}\p{Zp}]/u
    const kept: string[] = []
    let read = 0
    for (let cp = 0; cp <= 0x10ffff; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue
      const ch = String.fromCodePoint(cp)
      if (!unseen.test(ch)) continue
      read++
      // Inside a name and at either end: what is a gap (tab, line break) may end as a space or go, nothing else stays.
      for (const r of [geraiName(`Ab${ch}cd`), geraiName(`${ch}Abcd`), geraiName(`Abcd${ch}`)]) if (r.ok && unseen.test(r.name)) kept.push(cp.toString(16))
    }
    expect(read).toBeGreaterThan(100_000)
    expect(kept).toEqual([])
  })
})
