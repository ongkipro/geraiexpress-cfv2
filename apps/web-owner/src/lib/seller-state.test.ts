import { describe, expect, it } from "vitest"
import { errorHint, sellerLine } from "./seller-state"

const NOW = 1_800_000_000_000
const g = { onboarding_state: "connected", last_error_code: null, seller_kyc_status: "verified", seller_active: 1, seller_checked_at: NOW - 3_600_000 }

describe("sellerLine", () => {
  it("tells unknown from unverified, and never reads an own account", () => {
    expect(sellerLine(g, NOW)).toEqual({ text: "Verifikasi: Terverifikasi" })
    expect(sellerLine({ ...g, seller_kyc_status: "rejected" }, NOW)!.text).toBe("Verifikasi: Ditolak")
    expect(sellerLine({ ...g, seller_kyc_status: "unverified" }, NOW)!.text).toBe("Verifikasi: Belum diverifikasi")
    expect(sellerLine({ ...g, seller_kyc_status: null, seller_checked_at: null }, NOW)).toEqual({ text: "Verifikasi: Belum tersedia" })
    expect(sellerLine({ ...g, seller_active: 0 }, NOW)!.text).toBe("Dinonaktifkan Mengantar")
    expect(sellerLine({ ...g, onboarding_state: "byok_connected", seller_kyc_status: "rejected" }, NOW)).toEqual({ text: "Tidak dibaca (akun sendiri)" })
    expect(sellerLine({ ...g, onboarding_state: "not_connected", seller_kyc_status: null }, NOW)).toBeNull()
  })
  it("tells the seller's deactivation from GeraiExpress's own", () => {
    expect(errorHint("SELLER_DEACTIVATED")).toContain("Akun seller dinonaktifkan")
    expect(errorHint("PARTNER_DEACTIVATED")).toContain("Akses Partner API GeraiExpress dinonaktifkan")
    expect(errorHint("HTTP_308")).toContain("dialihkan")
    expect(errorHint("EMAIL_NOT_ALLOWED")).toContain("email lain")
    expect(errorHint("TIDAK_DIKENAL")).toBeNull()
  })
  it("dates an old read, and says that a restricted gerai is no longer read", () => {
    expect(sellerLine({ ...g, seller_checked_at: NOW - 49 * 3_600_000 }, NOW)).toEqual({ text: "Verifikasi: Terverifikasi", readAt: NOW - 49 * 3_600_000 })
    expect(sellerLine({ ...g, onboarding_state: "provider_restricted", last_error_code: "SELLER_DEACTIVATED" }, NOW)).toEqual({ text: expect.stringContaining("dinonaktifkan Mengantar"), note: "Terakhir dibaca sebelum dibatasi" })
    expect(sellerLine({ ...g, onboarding_state: "existing_account_required", seller_kyc_status: null, last_error_code: "EMAIL_ALREADY_REGISTERED" }, NOW)!.text).toContain("Email sudah punya akun Mengantar")
  })
})
