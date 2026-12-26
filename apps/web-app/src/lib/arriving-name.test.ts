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
