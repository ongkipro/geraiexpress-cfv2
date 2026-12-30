import { readFileSync } from "node:fs"
import type { APIRequestContext, Locator, Page } from "@playwright/test"

export const PORT = Number(process.env.GX_E2E_PORT ?? 8787)
export const APP = `http://app.geraiexpress.localhost:${PORT}`
export const OWNER = `http://owner.geraiexpress.localhost:${PORT}`

export function opsToken(): string {
  // A `wrangler dev` started without `.dev.vars` (secrets from the environment) names its own token here.
  if (process.env.GX_E2E_OPS_TOKEN) return process.env.GX_E2E_OPS_TOKEN
  const m = readFileSync(".dev.vars", "utf8").match(/^OPS_TOKEN=(.*)$/m)
  return (m?.[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2")
}

/** Reads the last simulated email variables for an address (local only). */
export async function lastMail(request: APIRequestContext, to: string, template: string): Promise<Record<string, string>> {
  for (let i = 0; i < 20; i++) {
    const res = await request.get(`${OWNER}/internal/dev/last-mail?to=${encodeURIComponent(to)}&template=${template}`, { headers: { authorization: `Bearer ${opsToken()}` } })
    if (res.ok()) return ((await res.json()) as { data: Record<string, string> }).data
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no ${template} mail for ${to}`)
}

export const uniqueEmail = (tag: string) => `${tag}-${Date.now().toString(36)}-${Math.floor(performance.now()).toString(36)}@contoh.test`

/** Phone projects: Chromium at 390 px and WebKit with an iPhone profile (TASK-728, Safari engine on the phone specs). */
export const isPhone = (info: { project: { name: string } }) => info.project.name === "phone-390" || info.project.name === "iphone-webkit"

/** The area input (DEC-369): kecamatan first, then its kelurahan; the kode pos comes with it. */
export async function pickArea(page: Page, field: Locator, query: string, kecamatan: RegExp, kelurahan: RegExp) {
  await field.fill(query)
  await page.getByRole("listbox", { name: "Hasil pencarian kecamatan" }).getByRole("option", { name: kecamatan }).click()
  await page.getByRole("listbox", { name: /^Kelurahan di Kec\./ }).getByRole("option", { name: kelurahan }).click()
}
export const pickTebet = (page: Page, field: Locator) => pickArea(page, field, "tebet", /^Kec\. Tebet/, /Tebet Barat/)

/** How far a page can be pushed sideways, px: the document, and the page inside the shell that scrolls by itself (DEC-368). */
export const sideways = (page: Page) =>
  page.evaluate(() => Math.max(...[document.documentElement, document.querySelector("[data-shell-scroll]")].map((e) => (e ? e.scrollWidth - e.clientWidth : 0))))

/** How far the page is scrolled, px: phones scroll the document, wider screens the page inside the shell (DEC-368). */
export const scrolledBy = (page: Page) => page.evaluate(() => window.scrollY + (document.querySelector("[data-shell-scroll]")?.scrollTop ?? 0))

/**
 * A signed-in workspace with every app API answered in the page: for screens whose rows need states the mock server
 * cannot reach in one run. Routes added later win, so a spec adds its own answers after this. Synthetic data only.
 */
export async function stubWorkspace(page: Page, role: "gerai_admin" | "cashier"): Promise<void> {
  const tenant = { id: "t-contoh", name: "Gerai Contoh", slug: "contoh" }
  const workspace = { user: { id: "u-contoh", name: "Bu Contoh", email: "contoh@contoh.test" }, tenant: { ...tenant, miniSiteHost: "contoh.geraimitra.localhost", logoUrl: null }, role, menus: ["dashboard", "buat-pengiriman", "kiriman", "kontak", "pengaturan"], badges: { kiriman: 0, notifications: 0, tiket: 0 }, hints: { mengantarWebhook: null }, tenants: [tenant] }
  await page.route("**/api/app/**", (r) => r.fulfill({ status: 404, json: { ok: false, error: { code: "NOT_FOUND", message: "Tidak ada di uji ini.", field_errors: {} } } }))
  await page.route("**/api/app/workspace", (r) => r.fulfill({ json: { ok: true, data: workspace } }))
  await page.route("**/api/app/shipments?*", (r) => r.fulfill({ json: { ok: true, data: { items: [], counts: {}, total: 0, page: 1, pages: 1, nextCursor: null } } }))
}
