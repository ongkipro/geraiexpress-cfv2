// Takes the app pictures of `/fitur` from the demo account (synthetic data). Runs only on request, after a look change:
//   GX_LAYAR=<folder> pnpm exec playwright test e2e/layar.spec.ts --project=desktop-1280
// then convert each PNG to `apps/web-app/public/layar/<name>.webp`.
import { test, expect } from "@playwright/test"
import { APP, OWNER, opsToken } from "./helpers"

const OUT = process.env.GX_LAYAR
const PASSWORD = "demo-e2e-kuat-1"

test("Gambar layar untuk /fitur", async ({ browser, request }, info) => {
  test.skip(!OUT || info.project.name !== "desktop-1280", "only on request")
  test.setTimeout(60_000)
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: { password: PASSWORD } })).status()).toBe(201)
  for (const phone of [false, true]) {
    const context = await browser.newContext(phone ? { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "id-ID" } : { viewport: { width: 1440, height: 900 }, locale: "id-ID" })
    expect((await context.request.post(`${APP}/api/app/auth/login`, { headers: { origin: APP, "content-type": "application/json" }, data: { email: "demo@geraiexpress.com", password: PASSWORD, turnstileToken: "ok" } })).ok()).toBe(true)
    const page = await context.newPage()
    const shot = async (name: string) => {
      // The strip belongs to the demo account, not to the product.
      await page.getByRole("status").filter({ hasText: "Mode Demo" }).evaluate((el) => el.remove())
      await page.getByText("demo.geraimitra.localhost").evaluateAll((els) => els.forEach((el) => (el.textContent = "demo.geraimitra.com")))
      await page.waitForTimeout(500)
      await page.screenshot({ path: `${OUT}/${name}${phone ? "-hp" : ""}.png` })
    }
    for (const [name, path] of [["beranda", "/"], ["kiriman", "/kiriman"], ["keuangan", "/keuangan"]] as const) {
      await page.goto(APP + path)
      await page.waitForLoadState("networkidle")
      await shot(name)
    }
    // Before every courier's cut-off, so no row carries the note of a late parcel.
    await page.clock.setFixedTime(new Date(`${new Date().toISOString().slice(0, 10)}T02:30:00Z`))
    await page.goto(`${APP}/kasir`)
    await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Butik Melati/ }).click()
    await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Anisa Rahma/ }).click()
    await page.getByLabel("Isi paket", { exact: true }).fill("Kemeja katun")
    await page.getByLabel("Nilai barang").fill("120000")
    // What a customer at the counter may see: no cost, no profit.
    await page.getByRole("button", { name: "Sembunyikan modal" }).click()
    await page.getByRole("radio", { name: /SAP Express/ }).click()
    await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
    await page.locator("[aria-labelledby='pilih-ekspedisi']").evaluate((el, top) => {
      let box = el.parentElement
      while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
      ;(box ?? document.scrollingElement)!.scrollBy({ top: el.getBoundingClientRect().top - top, behavior: "instant" })
    }, phone ? 160 : 82)
    await shot("kasir")
    await context.close()
  }
})
