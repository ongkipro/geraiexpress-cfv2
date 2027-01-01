import { describe, expect, it } from "vitest"
import { cleanText, GERAI_NAME_CHARS, geraiName, LABEL_ADDRESS_MAX, LABEL_NAME_MAX, labelAddress, labelName, labelTooLong, normalizePhone08, riskBadge, validStreet, waNumber } from "../src/contacts"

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
  it("the label holds a name of 40 and street with patokan of 120 as printed, and says how many letters are too many", () => {
    expect([LABEL_NAME_MAX, LABEL_ADDRESS_MAX]).toEqual([40, 120])
    expect(labelName(` ${"x".repeat(40)} `)).toEqual({ length: 40, over: 0 })
    expect(labelName("x".repeat(45)).over).toBe(5)
    expect(labelAddress("x".repeat(120), "  ")).toEqual({ length: 120, over: 0 })
    expect(labelAddress("  Jl.  Dago 1 ", "pagar hijau")).toEqual({ length: "Jl. Dago 1 · pagar hijau".length, over: 0 })
    expect(labelAddress("x".repeat(70), "y".repeat(59)).over).toBe(12)
    expect(labelAddress(undefined, null)).toEqual({ length: 0, over: 0 })
    expect(labelTooLong(12)).toBe("Terlalu panjang untuk label. Singkatkan 12 huruf.")
    expect(labelTooLong(5, "Nama penerima")).toBe("Nama penerima terlalu panjang untuk label. Singkatkan 5 huruf.")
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
    // What `trim()` always took off the ends still goes: a byte-order mark there is whitespace to JavaScript.
    for (const typed of ["\ufeffToko Berkah", "Toko Berkah\ufeff", " \ufeff Toko Berkah \ufeff "]) expect(geraiName(typed)).toEqual({ ok: true, name: "Toko Berkah" })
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
      ["Toko \ufeff Berkah", GERAI_NAME_CHARS],
      ["Toko\u202eBerkah", GERAI_NAME_CHARS],
      ["\u200bToko Berkah", GERAI_NAME_CHARS],
      ["Toko Berkah\u200b", GERAI_NAME_CHARS],
      ["...", "Nama gerai harus memuat huruf atau angka."],
      ["@ & -", "Nama gerai harus memuat huruf atau angka."],
    ] as const) expect(geraiName(bad), JSON.stringify(bad)).toEqual({ ok: false, message })
  })
  it("no character that shows nothing is kept in a gerai name, whatever Unicode files it under", () => {
    const unseen = /[\p{Default_Ignorable_Code_Point}\p{C}\p{Zl}\p{Zp}]/u
    // A gap becomes a space inside a name and goes at its ends; there `trim()` takes a byte-order mark too.
    const gap = /[\t\n\v\f\r\u2028\u2029]/
    const wrong: string[] = []
    let read = 0
    for (let cp = 0; cp <= 0x10ffff; cp++) {
      const ch = String.fromCodePoint(cp)
      if (!unseen.test(ch)) continue
      read++
      const [inside, first, last] = [geraiName(`Ab${ch}cd`), geraiName(`${ch}Abcd`), geraiName(`Abcd${ch}`)]
      // Never kept, and never dropped or turned into a space without being a gap: every other one is refused.
      if (inside.ok && !(gap.test(ch) && inside.name === "Ab cd")) wrong.push(`${cp.toString(16)} inside`)
      for (const end of [first, last]) if (end.ok && !((gap.test(ch) || cp === 0xfeff) && end.name === "Abcd")) wrong.push(`${cp.toString(16)} at an end`)
    }
    expect(read).toBeGreaterThan(100_000)
    expect(wrong).toEqual([])
  })
})
