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
  it("Bantuan: names the contact and sends to the one set of guides", () => {
    const h = text(BantuanPage)
    expect(h).toContain("Hubungi Bantuan")
    expect(h).toMatch(/href="[^"]*\/panduan"/)
    expect(h).not.toContain("langkah")
  })
})
