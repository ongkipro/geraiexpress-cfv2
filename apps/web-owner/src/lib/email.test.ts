import { describe, expect, it } from "vitest"
import { emailLost, emailOutcome, emailState, type MailRow } from "./email"

const NOW = Date.UTC(2026, 11, 20, 5)
const row = (o: Partial<MailRow>): MailRow => ({ template: "signup_otp", state: "sent", code: null, createdAt: NOW, sentAt: null, ...o })

describe("Cek email seseorang", () => {
  it("says when the mail service took it, with the date when that was not today", () => {
    expect(emailOutcome(row({ sentAt: Date.UTC(2026, 11, 20, 3, 12) }), NOW)).toBe("Diterima layanan email pukul 10.12 WIB. Minta cek folder spam.")
    expect(emailOutcome(row({ sentAt: Date.UTC(2026, 11, 18, 3, 12) }), NOW)).toBe("Diterima layanan email 18 Desember 2026 pukul 10.12 WIB. Minta cek folder spam.")
  })
  it("a withdrawn mail is not a failure; an unsent one is", () => {
    expect(emailOutcome(row({ state: "expired", code: "SUPERSEDED" }), NOW)).toBe("Digantikan email yang lebih baru")
    expect(emailLost("expired", "SUPERSEDED")).toBe(false)
    expect(emailOutcome(row({ state: "expired", code: "EXPIRED" }), NOW)).toBe("Kedaluwarsa sebelum terkirim")
    expect(emailLost("expired", "EXPIRED")).toBe(true)
  })
  it("groups name the cause", () => {
    expect(emailState("suppressed", "E_DELIVERY_FAILED")).toBe("Terpental")
    expect(emailState("failed", "E_RENDER")).toBe("Gagal: isi email tidak bisa dibuat")
    expect(emailState("failed", "E_UNKNOWN")).toBe("Gagal: E_UNKNOWN")
  })
})
