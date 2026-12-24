import { describe, expect, it } from "vitest"
import { shareProofUrl, type ShareProof } from "./share-proof"

const base: ShareProof = { slug: "8k4m2p7", courier: "J&T Express", awb: "JT0000000001", dueIdr: 12500, paymentStatus: "paid", preset: "standar_gerai", senderPhone: "081200000001", miniSiteHost: "gerai-contoh.geraimitra.com" }
const open = (p: Partial<ShareProof> = {}) => {
  const u = new URL(shareProofUrl({ ...base, ...p }))
  return { to: u.pathname, text: u.searchParams.get("text") }
}

describe("shareProofUrl", () => {
  it("addresses the sender of a standard INV with the counter amount and the tracking link", () => {
    expect(open()).toEqual({
      to: "/6281200000001",
      text: "Bukti kiriman INV 8K4M2P7\nEkspedisi: J&T Express\nResi: JT0000000001\nTagihan di loket: Rp 12.500 (tercatat lunas)\nLacak paket: https://gerai-contoh.geraimitra.com/lacak?q=8K4M2P7",
    })
  })
  it("says an unpaid bill is unpaid, and leaves the line out when nothing is billed or the amount is unknown", () => {
    expect(open({ paymentStatus: "unpaid" }).text).toContain("Tagihan di loket: Rp 12.500 (belum dibayar)")
    for (const dueIdr of [0, null]) expect(open({ dueIdr, paymentStatus: "not_required" }).text).not.toContain("Tagihan")
  })
  it("never carries the true sender's number on a masked INV, even when the caller has it", () => {
    for (const preset of ["dropship_toko", "privasi_penerima_cod", "full_nama_gerai"] as const) {
      expect(open({ preset }).to, preset).toBe("/")
      expect(decodeURIComponent(shareProofUrl({ ...base, preset })), preset).not.toMatch(/81200000001/)
    }
  })
  it("never names the gerai when the label may hide it, its web address included", () => {
    for (const preset of ["dropship_toko", "privasi_penerima_cod"] as const) {
      expect(open({ preset }).text, preset).toBe("Bukti kiriman INV 8K4M2P7\nEkspedisi: J&T Express\nResi: JT0000000001\nTagihan di loket: Rp 12.500 (tercatat lunas)\nLacak paket dengan nomor resi di situs ekspedisi.")
      expect(shareProofUrl({ ...base, preset }), preset).not.toMatch(/gerai/i)
    }
    expect(open({ preset: "full_nama_gerai" }).text).toContain("gerai-contoh.geraimitra.com/lacak?q=8K4M2P7")
  })
  it("lets the operator pick the chat when the number is missing or not a mobile number", () => {
    for (const senderPhone of [null, "", "021555"]) expect(open({ senderPhone }).to).toBe("/")
  })
})
