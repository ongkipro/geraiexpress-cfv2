import { describe, expect, it } from "vitest"
import { commandsFor } from "./app-shell"

const menus = ["dashboard", "buat-pengiriman", "kiriman", "kontak", "pengaturan"]

describe("menu search", () => {
  it("finds the words printed in `+ Buat` and on the Kiriman tabs, once each", () => {
    const all = commandsFor(menus)
    for (const [label, to] of [["Buat Tiket", "/tiket?buat=1"], ["Tambah Kontak", "/kontak/pengirim?tambah=1"], ["Belum Dibayar", "/kiriman?tab=belum-dibayar"], ["Draf QR", "/kiriman?tab=draf-qr"], ["Menunggu Saldo", "/kiriman?tab=menunggu-saldo"]]) {
      expect(all.filter((c) => c.label === label).map((c) => c.to)).toEqual([to])
    }
    expect(new Set(all.map((c) => `${c.to}-${c.label}`)).size).toBe(all.length)
    expect(all.filter((c) => c.to === "/kasir/multi")).toHaveLength(1)
    // Without the Kiriman menu none of its shortcuts appear.
    expect(commandsFor(["dashboard"]).some((c) => c.to.startsWith("/kiriman") || c.to.startsWith("/tiket"))).toBe(false)
  })
})
