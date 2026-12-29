import { createElement, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from "@tanstack/react-router"
import { describe, expect, it } from "vitest"
import { Forbidden } from "../../shell/states"
import { WorkspaceContext, type Workspace } from "../../shell/workspace"
import { BantuanPage } from "./page"

const workspace: Workspace = {
  user: { id: "u1", name: "Kasir Contoh", email: "kasir@contoh.test" },
  tenant: { id: "t1", name: "Gerai Contoh", slug: "contoh", miniSiteHost: "contoh.geraimitra.com" },
  role: "cashier",
  menus: ["dashboard", "buat-pengiriman", "kiriman", "kontak", "pengaturan"],
  badges: { kiriman: 0, notifications: 0 },
  hints: { mengantarWebhook: null },
  tenants: [],
}
const text = (page: ComponentType) => {
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
  const html = renderToStaticMarkup(createElement(RouterContextProvider, { router, children: createElement(WorkspaceContext, { value: workspace }, createElement(page)) }))
  return html.replace(/&amp;/g, "&")
}

describe("help texts say what the product does", () => {
  it("WORDS-06: a refused Kasir is not sent after a role change that does not exist", () => {
    const h = text(Forbidden)
    expect(h).toContain("Minta pemilik gerai membuka menu ini dari akunnya.")
    expect(h).not.toContain("mengubah peran")
  })
  it("Bantuan: the three healthy Mengantar states, the owner's void, the drop-off agent", () => {
    const h = text(BantuanPage)
    expect(h).toContain("Pastikan status di Pengaturan › Mengantar menunjukkan Status otomatis aktif, Webhook aktif, atau Sinkron otomatis aktif, lalu isi saldo Mengantar untuk kiriman Non-COD.")
    expect(h).not.toContain("setiap jam")
    expect(h).toContain("Membatalkan pembayaran, atau kiriman yang sudah dibayar, dilakukan pemilik gerai.")
    expect(h).toContain("Diantar Sendiri ke Agen")
    expect(h).toContain("Jemput ulang tidak bisa dipesan dari GeraiExpress.")
    expect(h).toContain("Pilih agen di kecamatan yang sama dengan gerai agar paket tidak tertahan di ekspedisi.")
    expect(h).not.toContain("Cabang")
  })
  it("Bantuan: goods value, COD Ongkir and the damage-claim conditions with their sources; no insurance offer", () => {
    const h = text(BantuanPage)
    expect(h).toContain("Nilai ini menjadi dasar penggantian Mengantar bila paket hilang atau rusak, tanpa biaya tambahan. Wajib diisi untuk Anteraja, Pos, dan SPX.")
    expect(h).toContain("Nilai barang tidak tercatat di Mengantar untuk COD Ongkir. Bila paket hilang, penggantian bisa hanya sebesar ongkir.")
    expect(h).toContain("Klaim paket rusak perlu video unboxing dan harus dilaporkan paling lambat 3 hari setelah paket diterima. Jika hitungan mundur di Bisa Klaim lebih singkat, ikuti hitungan mundur itu.")
    expect(h).toContain("cairan lebih dari 100 ml, tanaman hidup, dan paket yang pengemasannya tidak sesuai standar")
    expect(h).toContain("https://help.mengantar.com/id/articles/6046101-")
    expect(h).toContain("https://help.mengantar.com/id/articles/14715380-")
    expect(h).not.toMatch(/asuransi/i)
  })
})
