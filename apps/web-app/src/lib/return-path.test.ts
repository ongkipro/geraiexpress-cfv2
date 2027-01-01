import { describe, expect, it } from "vitest"
import { safeReturnPath } from "./return-path"

const O = "https://owner.geraiexpress.com"

describe("safeReturnPath (DEC-246 Sol R1 #3)", () => {
  it("keeps same-origin console paths with their query", () => {
    expect(safeReturnPath("/akun", O)).toBe("/akun")
    expect(safeReturnPath("/sistem?tab=audit", O)).toBe("/sistem?tab=audit")
    expect(safeReturnPath("/pengawasan?tab=risiko#x", O)).toBe("/pengawasan?tab=risiko#x")
  })
  it("refuses protocol-relative, backslash, absolute and non-path values", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "\\\\evil.example", "https://evil.example/", "javascript:alert(1)", "akun", "", undefined, 42])
      expect(safeReturnPath(bad, O), String(bad)).toBeUndefined()
  })
  it("refuses tab, CR, LF and other control or whitespace characters (browsers strip them while parsing)", () => {
    for (const bad of ["/\t/evil.example", "/\r/evil.example", "/\n/evil.example", "/\u0000/evil.example", "/\u007F/x", "/ /evil.example", "/akun\u000B"])
      expect(safeReturnPath(bad, O), JSON.stringify(bad)).toBeUndefined()
    // The decoded form of `kembali=%2F%09%2Fevil.example` is exactly the tab case.
    expect(safeReturnPath(decodeURIComponent("%2F%09%2Fevil.example"), O)).toBeUndefined()
  })
  it("refuses what only turns hostile once the URL is resolved or decoded", () => {
    for (const bad of ["/x/..//evil.example", "/.//evil.example", "/a/../..//evil.example/x", "/%2Fevil.example", "/%5Cevil.example", "/x%09y", "/%E0%A4%A", `/${"a".repeat(600)}`])
      expect(safeReturnPath(bad, O), bad).toBeUndefined()
  })
  it("never goes back to a sign-in, TOTP, registration or sign-out address", () => {
    for (const bad of ["/masuk", "/masuk/", "/masuk/kode", "/masuk?kembali=%2Fakun", "/MASUK", "/%6Dasuk", "/x/../masuk", "/totp?mode=enrol", "/daftar", "/daftar-akun", "/daftar/status", "/keluar", "/logout", "/api/app/auth/logout", "/api/owner/auth/logout", "/lupa-sandi", "/atur-sandi?token=x", "/undangan?token=x", "/x/..%2fmasuk", "/x/..%2Fapi/app/auth/logout"])
      expect(safeReturnPath(bad, O), bad).toBeUndefined()
    for (const ok of ["/", "/kiriman?tab=draf-qr", "/kiriman?q=%22a//b%22", "/gerai/pengajuan/a1", "/gerai/masuk-jaya"]) expect(safeReturnPath(ok, O)).toBe(ok)
  })
})
