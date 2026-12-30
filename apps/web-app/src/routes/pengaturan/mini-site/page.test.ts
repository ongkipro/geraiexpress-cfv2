import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from "@tanstack/react-router"
import { describe, expect, it } from "vitest"
import { WorkspaceContext, type Workspace } from "../../../shell/workspace"
import { writeSettingsCache } from "../index/shared"
import { MiniSitePage } from "./page"

const workspace: Workspace = {
  user: { id: "u1", name: "Bu Contoh", email: "pemilik@contoh.test" },
  tenant: { id: "t1", name: "Gerai Contoh", slug: "contoh", miniSiteHost: "contoh.geraimitra.com" },
  role: "gerai_admin",
  menus: ["dashboard", "buat-pengiriman", "kiriman", "kontak", "pengaturan"],
  badges: { kiriman: 0, notifications: 0 },
  hints: { mengantarWebhook: null },
  tenants: [],
}
const CNAME = "cname.geraimitra.com"
/** A pending name with every TXT record the server can ask for. */
const host = (hostname: string, branch: string, role = "primary") => ({
  hostname, role, branch, state: "pending", sslMethod: "txt", cfStatus: "pending", sslStatus: null, remedy: null, releaseAt: null, lastCheckedAt: null, activatedAt: null,
  records: {
    ownership: { name: `_cf-custom-hostname.${hostname}`, value: "milik" },
    ssl: [{ txt_name: `_acme-challenge.${hostname}`, txt_value: "sertifikat", http_url: null }],
    ...(role === "primary" ? { owner_proof: { name: `_geraiexpress.${hostname}`, value: "bukti", reason: "held", verified_at: null } } : {}),
  },
})
const page = (domains: Array<ReturnType<typeof host>>, pro = true) => {
  writeSettingsCache("custom-domain:t1", { pro, platformHost: "contoh.geraimitra.com", cnameTarget: CNAME, primaryHost: "contoh.geraimitra.com", domains })
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
  return renderToStaticMarkup(createElement(RouterContextProvider, { router, children: createElement(WorkspaceContext, { value: workspace }, createElement(MiniSitePage)) }))
}
/** `[name, value]` of every record, on the phone list and in the table. */
const records = (h: string) => {
  const of = (tag: string) => {
    const codes = [...h.slice(h.indexOf(`<${tag} `), h.indexOf(`</${tag}>`)).matchAll(/<code[^>]*>([^<]*)<\/code>/g)].map((m) => m[1]!)
    return codes.flatMap((name, i) => (i % 2 ? [] : [[name, codes[i + 1]]]))
  }
  expect(of("dl")).toEqual(of("table"))
  return of("table")
}

describe("Domain Sendiri", () => {
  it("names every DNS record in the same short form, without the domain", () => {
    expect(records(page([host("kirim.tokoanda.id", "subdomain")]))).toEqual([["kirim", CNAME], ["_geraiexpress.kirim", "bukti"], ["_cf-custom-hostname.kirim", "milik"], ["_acme-challenge.kirim", "sertifikat"]])
    expect(records(page([host("tokoanda.co.id", "root_primary"), host("www.tokoanda.co.id", "root_primary", "redirect")]))).toEqual([
      ["@", CNAME], ["_geraiexpress", "bukti"], ["_cf-custom-hostname", "milik"], ["_acme-challenge", "sertifikat"],
      ["www", CNAME], ["_cf-custom-hostname.www", "milik"], ["_acme-challenge.www", "sertifikat"],
    ])
    expect(records(page([host("www.tokoanda.id", "www_primary")])).map(([name]) => name)).toEqual(["www", "_geraiexpress.www", "_cf-custom-hostname.www", "_acme-challenge.www"])
  })

  it("a domain outlives the Pro switch: its owner still sees, checks and removes it", () => {
    const moved = page([{ ...host("kirim.tokoanda.id", "subdomain"), state: "moved" }], false)
    for (const x of ["kirim.tokoanda.id", "DNS berubah", "Periksa Lagi", "Hapus Domain"]) expect(moved, x).toContain(x)
    expect(moved).not.toMatch(/Paket Pro|tersedia untuk gerai Pro/)
    const none = page([], false)
    for (const x of ["Paket Pro", "Domain sendiri tersedia untuk gerai Pro."]) expect(none, x).toContain(x)
    expect(none).not.toMatch(/Tambah Domain|Hapus Domain/)
    const pro = page([])
    expect(pro).toContain("Tambah Domain")
    expect(pro).not.toContain("Paket Pro")
  })
})
