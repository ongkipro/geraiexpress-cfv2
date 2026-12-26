import { describe, expect, it } from "vitest"
import { cleanName, parseArrivingName, takesArrivingName } from "./arriving-name"

describe("the gerai name that arrives from the sign (DEC-329)", () => {
  it("drops what nobody can see in an input and keeps what the visitor typed", () => {
    expect(cleanName("  Berkah \t Jaya\n")).toBe("Berkah Jaya")
    // Zero-width space, NUL, a bidi override, a soft hyphen and a byte-order mark.
    expect(cleanName("Toko\u200b Ber\u0000kah \u202eayaJ\u00ad\ufeff")).toBe("Toko Berkah ayaJ")
    expect(cleanName("\u200b\u200d\u2060")).toBe("")
    expect(cleanName("Toko \u200b Berkah")).toBe("Toko Berkah")
    // Visible characters the server refuses stay: the form names the allowed ones.
    expect(cleanName("Toko <Berkah> (Cabang 2)!")).toBe("Toko <Berkah> (Cabang 2)!")
    expect(cleanName("Warung Bu Sri & Anak")).toBe("Warung Bu Sri & Anak")
    expect(cleanName(`${"a".repeat(79)} b`)).toBe("a".repeat(79))
  })
  it("leaves nothing unseen that the name rule would refuse", () => {
    // The rule of step 1 and of the server: letters, digits, space and ' - _ . @ &.
    const rule = /^[\p{L}\p{N} '\-_.@&]+$/u
    // A variation selector, a combining grapheme joiner, an unassigned tag character and a Hangul filler.
    for (const unseen of ["\ufe0f", "\u034f", "\u{e0000}", "\u3164"]) {
      expect(cleanName(`Toko${unseen} Berkah`)).toBe("Toko Berkah")
      expect(cleanName(`${unseen}Toko`)).toBe("Toko")
    }
    // A letter typed as `e` plus a separate accent is the letter `é` the rule accepts.
    expect(cleanName("Cafe\u0301 Kita")).toBe("Caf\u00e9 Kita")
    expect(rule.test(cleanName("Cafe\u0301 Kita"))).toBe(true)
    // An unseen character between the letter and its accent does not keep the two apart.
    expect(cleanName("Cafe\u200b\u0301 Kita")).toBe("Caf\u00e9 Kita")
    expect(rule.test(cleanName("Cafe\u034f\u0301 Kita"))).toBe(true)
    // A byte-order mark counts as whitespace in JavaScript, but it shows nothing: it is no word break.
    expect(cleanName("Cafe\ufeff\u0301 Kita")).toBe("Caf\u00e9 Kita")
    expect(cleanName("Toko\ufeffBerkah")).toBe("TokoBerkah")
    // A line break is still the break between two words, and half a character leaves no second space behind.
    expect(cleanName("Toko\nBerkah\u0000Jaya")).toBe("Toko BerkahJaya")
    expect(cleanName("Toko \ud800 Jaya")).toBe("Toko Jaya")
    // The limit of 80 falls inside a character of two units: no half of it stays.
    const cut = cleanName(`${"a".repeat(79)}\u{10400}`)
    expect(cut).toBe("a".repeat(79))
    expect(rule.test(cut)).toBe(true)
    expect(cleanName(`${"a".repeat(78)}\u{10400}b`)).toBe(`${"a".repeat(78)}\u{10400}`)
    expect(cleanName("Toko\ud800Jaya")).toBe("TokoJaya")
  })
  it("takes `nama` out of the registration address and leaves the rest of it", () => {
    expect(parseArrivingName("/daftar", "?nama=Berkah+Jaya", "")).toEqual({ name: "Berkah Jaya", url: "/daftar" })
    expect(parseArrivingName("/daftar/", "?utm_source=wa&nama=Berkah%20Jaya%E2%80%8B&x=1", "#a")).toEqual({ name: "Berkah Jaya", url: "/daftar/?utm_source=wa&x=1#a" })
    // An empty or invisible name still leaves the address.
    expect(parseArrivingName("/daftar", "?nama=%E2%80%8B", "")).toEqual({ name: "", url: "/daftar" })
    expect(parseArrivingName("/daftar", "?nama=", "")).toEqual({ name: "", url: "/daftar" })
  })
  it("replaces the name of a registration on step 1 only, and never for a signed-in applicant", () => {
    expect(takesArrivingName({}, false)).toBe(true)
    expect(takesArrivingName({ step: 1, slugEdited: false }, false)).toBe(true)
    expect(takesArrivingName({ step: 2, slugEdited: false }, false)).toBe(false)
    expect(takesArrivingName({ step: 1, slugEdited: true }, false)).toBe(false)
    expect(takesArrivingName({}, true)).toBe(false)
  })
  it("leaves every other address alone", () => {
    expect(parseArrivingName("/daftar", "", "")).toBeNull()
    expect(parseArrivingName("/daftar", "?name=Berkah", "")).toBeNull()
    for (const path of ["/", "/masuk", "/daftar/status", "/daftar/akun", "/kontak"]) expect(parseArrivingName(path, "?nama=Berkah", "")).toBeNull()
  })
})
