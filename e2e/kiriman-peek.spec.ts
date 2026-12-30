import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"
import type { APIRequestContext, BrowserContext } from "@playwright/test"

// TASK-752 (DEC-276, visual 11 §4): Kiriman list — side panel on ≥ 1024 px (`?lihat=`), bulk bar → Cetak Massal
// preselection (`?pilih=`), `Arti status`. Phones keep the full route.
async function issued(context: BrowserContext, request: APIRequestContext, tag: string): Promise<string> {
  const email = uniqueEmail(tag)
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Lihat", password: "lihat-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `v${Date.now().toString(36)}`, name: "Gerai Lihat", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1200, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
  return slug
}

test("Kiriman 1280: panel samping, Esc mengembalikan fokus, bar pilihan → Cetak Massal", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "side panel exists only at ≥ 1024 px")
  const slug = await issued(context, request, "e2e-lihat")
  const INV = `INV ${slug.toUpperCase()}`

  await page.goto(`${APP}/kiriman`)
  const row = page.getByRole("table", { name: "Daftar kiriman" }).getByRole("row").filter({ hasText: INV })
  const peekBtn = row.getByRole("button", { name: `Lihat ringkasan ${INV}` })
  await expect(peekBtn).toBeVisible()

  // A click on the row (not its INV link) opens the panel; the URL carries it.
  await row.getByText(/Rina Kartika/).filter({ visible: true }).click()
  await expect(page).toHaveURL(new RegExp(`lihat=(%22)?${slug}`))
  const panel = page.getByRole("dialog", { name: INV })
  await expect(panel).toBeVisible()
  expect(Math.round((await panel.boundingBox())!.width)).toBe(480)
  await expect(panel.getByText("Rina Kartika")).toBeVisible()
  await expect(panel.getByText("Belum dibayar")).toBeVisible()
  // J&T orders and prices 1.200 g at 1 kg: the panel says the billed weight (PRICE-03).
  await expect(panel).toContainText("Berat ditagih1 kg")
  await expect(panel).not.toContainText("1,2 kg")
  // No money or provider action in the panel.
  await expect(panel.getByRole("button", { name: /Tandai Lunas|Batalkan|Cetak|Bayar|Terbitkan/ })).toHaveCount(0)
  await panel.getByRole("tab", { name: "Riwayat" }).click()
  await expect(panel.getByRole("tab", { name: "Riwayat" })).toHaveAttribute("aria-selected", "true")
  await expect(panel.getByRole("tabpanel", { name: "Riwayat" })).toContainText(/WIB|Belum ada kabar/)

  // Esc closes it, drops `?lihat` and returns focus to the row.
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  await expect(page).not.toHaveURL(/lihat=/)
  await expect(peekBtn).toBeFocused()

  // Enter on the row's ↗ opens it again; Back closes it.
  await page.keyboard.press("Enter")
  await expect(panel).toBeVisible()
  await expect(page).toHaveURL(/lihat=/)
  await page.goBack()
  await expect(panel).toBeHidden()
  await expect(page).not.toHaveURL(/lihat=/)

  // `Buka halaman penuh` goes to the full detail; the INV link itself still does too.
  await peekBtn.click()
  await panel.getByRole("link", { name: "Buka halaman penuh" }).click()
  await expect(page).toHaveURL(new RegExp(`/kiriman/${slug}$`))
  await page.goto(`${APP}/kiriman`)
  await row.getByRole("link", { name: INV }).click()
  await expect(page).toHaveURL(new RegExp(`/kiriman/${slug}$`))

  // `Arti status` explains the pills.
  await page.goto(`${APP}/kiriman`)
  await page.getByRole("button", { name: "Arti status" }).click()
  const arti = page.getByRole("dialog", { name: "Arti status" })
  await expect(arti.getByText("Siap dijemput", { exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(arti).toBeHidden()

  // Bulk: one row selected → `1 dipilih` → `Cetak Resi` opens Cetak Massal with that INV ticked.
  await row.getByRole("checkbox", { name: `Pilih ${INV} untuk cetak` }).click()
  await expect(page).not.toHaveURL(/lihat=/)
  const bar = page.getByRole("region", { name: "Kiriman dipilih" })
  await expect(bar).toContainText("1 dipilih")
  await bar.getByRole("link", { name: "Cetak Resi" }).click()
  await expect(page).toHaveURL(new RegExp(`/kiriman/cetak-massal\\?pilih=(%22)?${slug}`))
  const item = page.getByRole("list", { name: "Kiriman siap cetak" }).getByRole("listitem").filter({ hasText: INV })
  await expect(item.getByRole("checkbox")).toBeChecked()
  await expect(page.getByText("1 / 50 dipilih")).toBeVisible()

  // The label was counted without this page knowing (a lost answer, a second device): the refusal brings the reason field
  // and keeps the tick.
  expect((await context.request.post(`${APP}/api/app/print`, { headers: { origin: APP }, data: { slugs: [slug], format: "label_10x10" } })).status()).toBe(200)
  await page.getByRole("button", { name: "Cetak (1)" }).click()
  await expect(page.getByLabel("Alasan cetak ulang (dicatat)")).toBeVisible()
  await expect(page.getByText("1 / 50 dipilih")).toBeVisible()
  await expect(item).toContainText("dicetak 1×")

  // ✕ clears the selection; a filter change clears it too.
  await page.goto(`${APP}/kiriman`)
  await row.getByRole("checkbox", { name: `Pilih ${INV} untuk cetak` }).click()
  await expect(bar).toContainText("1 dipilih")
  await bar.getByRole("button", { name: "Batal pilih" }).click()
  await expect(bar).toBeHidden()
  await row.getByRole("checkbox", { name: `Pilih ${INV} untuk cetak` }).click()
  await expect(bar).toBeVisible()
  await page.getByRole("button", { name: "Belum Cetak" }).click()
  await expect(bar).toBeHidden()
})

test("Kiriman 390: kartu membuka halaman penuh, tanpa panel samping", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "phone-390", "phone behaviour")
  expect(isPhone(info)).toBe(true)
  const slug = await issued(context, request, "e2e-lihat-m")
  const INV = `INV ${slug.toUpperCase()}`

  await page.goto(`${APP}/kiriman`)
  const card = page.getByRole("list", { name: "Daftar kiriman" }).getByRole("listitem").filter({ hasText: INV })
  await expect(card).toBeVisible()
  await expect(page.getByRole("button", { name: "Arti status" })).toBeVisible()
  // The print checkbox sits above the card's stretched link: a tap selects, it does not navigate.
  await card.getByRole("checkbox", { name: `Pilih ${INV} untuk cetak` }).tap()
  await expect(page.getByRole("region", { name: "Kiriman dipilih" })).toContainText("1 dipilih")
  // The bulk bar sits above the phone bottom navigation, never over it.
  const barBox = (await page.getByRole("region", { name: "Kiriman dipilih" }).boundingBox())!
  const navBox = (await page.getByRole("navigation", { name: "Navigasi utama" }).boundingBox())!
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(navBox.y)
  await expect(page).toHaveURL(/\/kiriman$/)
  await card.getByRole("link", { name: INV }).tap()
  await expect(page).toHaveURL(new RegExp(`/kiriman/${slug}$`))
  await expect(page.locator("[data-kiriman-peek]")).toHaveCount(0)

  // DEC-260: the filters unfold in place, no dialog; each choice applies at once and `Reset` keeps the search text.
  await page.goto(`${APP}/kiriman?q=Rina`)
  const filter = page.getByRole("button", { name: /^Filter/ })
  await filter.tap()
  await expect(filter).toHaveAttribute("aria-expanded", "true")
  const panel = page.getByRole("group", { name: "Filter kiriman" })
  await expect(panel).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await panel.getByRole("button", { name: "Belum Cetak" }).tap()
  await expect(page).toHaveURL(/cetak=belum/)
  await panel.getByRole("combobox", { name: "Pergerakan paket" }).tap()
  await page.getByRole("option", { name: "Macet ≥ 3 hari" }).tap()
  await expect(page).toHaveURL(/macet=3/)
  await expect(filter).toHaveText(/2/)
  // Every active filter is on screen, in days, and wide enough to tap.
  for (const name of ["Hapus filter: Belum Cetak", "Hapus filter: Macet ≥ 3 hari"]) await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath("filter-390.png") })
  await panel.getByRole("button", { name: "Reset" }).tap()
  await expect(page).not.toHaveURL(/cetak=|macet=/)
  await expect(page).toHaveURL(/q=Rina/)
  await panel.getByRole("button", { name: "Selesai" }).tap()
  await expect(panel).toHaveCount(0)
})

test("Kiriman: bilah filter tidak menutupi baris yang sedang difokus", async ({ page, context, request }, info) => {
  test.skip(info.project.name === "phone-390", "the toolbar exists from 768 px")
  await issued(context, request, "e2e-fokus")
  await page.goto(`${APP}/kiriman`)
  await expect(page.getByRole("table", { name: "Daftar kiriman" })).toBeVisible()
  const search = page.getByRole("search")
  // Pinned under the topbar it hid the focused row (13 of 23 stops at 820 px).
  expect(await search.evaluate((el) => {
    for (let n: Element | null = el; n && n.tagName !== "MAIN"; n = n.parentElement) if (getComputedStyle(n).position === "sticky") return n.className
    return null
  })).toBeNull()
})
