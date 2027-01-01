import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// TASK-896 (DEC-404): the owner agrees in Situs Gerai, the public page shows the gerai at once; search, kota, and nearest.
test("Gerai Terdekat: izin di Situs Gerai, lalu cari, saring kota, dan urut menurut lokasi", async ({ page, context, request, browserName }, info) => {
  const email = uniqueEmail("e2e-dekat")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const call = async (path: string, data: object) => { const r = await api.post(`${APP}/api/app${path}`, { headers: h, data }); expect(r.ok(), `${path} ${await r.text()}`).toBe(true); return ((await r.json()) as { data: Record<string, string> }).data }
  const { otpId } = await call("/auth/signup/request", { email, turnstileToken: "ok" })
  const { ticket } = await call("/auth/signup/verify", { otpId, code: (await lastMail(request, email, "signup_otp")).code })
  await call("/auth/signup/complete", { ticket, name: "Bu Dekat", password: "dekat-e2e-kuat-123" })
  const run = `${Date.now().toString(36)}${info.project.name.slice(0, 1)}`
  const GERAI = [
    ["Gerai Kenanga", "Jl. Gubeng Kertajaya No. 14", "5fc63038f8f44b34aa4c1cc4", "Airlangga, Gubeng, Kota Surabaya", -7.2705, 112.7587],
    ["Toko Sinar Jaya Abadi", "Jl. Raya Panjunan No. 8, Ruko Blok B-2 dekat pasar", "5fc6474ff8f44b34aa4cdea5", "PANJUNAN, SUKODONO, SIDOARJO", -7.3986, 112.6712],
    ["Warung Bu Sri", "Jl. Sukowati No. 3", "5fc641c1f8f44b34aa4cbe15", "BALEHARJO, SUKODONO, SRAGEN", null, null],
    ["Melati Cell", "Jl. Tebet Barat Dalam No. 21", "5fc64714f8f44b34aa4cdd60", "Tebet Barat, Tebet, Jakarta Selatan", -6.2383, 106.8467],
    ["Dago Paket", "Jl. Ir. H. Juanda No. 95", "5fc62f5df8f44b34aa4c0d8c", "Dago, Coblong, Kota Bandung", -6.8848, 107.6136],
  ] as const
  for (const [i, [name, street, areaId, areaLabel, latitude, longitude]] of GERAI.entries()) {
    await call("/dev/seed-tenant", { slug: `dk${i}${run}`, name, connect: true })
    await call("/settings/profile", { name: `${name} ${run}`, whatsapp: "081200000000", street, areaId, areaLabel, latitude, longitude })
    if (i < GERAI.length - 1) await call("/settings/situs", { listed: true })
  }

  await page.goto(`${APP}/pengaturan/mini-site`)
  const sw = page.getByRole("switch", { name: "Tampilkan gerai saya" })
  await expect(sw).not.toBeChecked()
  await sw.click()
  await page.screenshot({ path: info.outputPath("atur-dekat.png") })
  await page.getByRole("button", { name: "Simpan", exact: true }).filter({ visible: true }).first().click()
  await expect(page.getByText(/tersimpan/i).first()).toBeVisible()

  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()) })
  const apex = APP.replace("app.", "")
  // Chromium only: WebKit has no position in this runner.
  const gps = browserName === "chromium"
  if (gps) { await context.grantPermissions(["geolocation"], { origin: apex }); await context.setGeolocation({ latitude: -7.4, longitude: 112.67 }) }
  await page.goto(`${apex}/gerai-terdekat`)
  const mine = page.locator("#gerai-list > li").filter({ hasText: run, visible: true })
  await expect(mine).toHaveCount(5)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot({ path: info.outputPath("dekat.png"), fullPage: true })
  const box = page.getByLabel("Cari kota, kecamatan, atau nama gerai")
  await box.fill("sukodono")
  await expect(mine).toHaveCount(2)
  await box.fill("sukodono sido")
  await expect(mine).toHaveCount(1)
  await box.fill("kab. sidoarjo")
  await expect(mine).toHaveCount(1)
  await box.fill("jakartaselatan")
  await expect(mine).toHaveCount(1)
  await box.fill("wamena")
  await expect(page.getByText("Belum ada gerai di daerah itu.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("dekat-kosong.png") })
  await page.getByRole("button", { name: /^Kota Bandung/ }).click()
  await expect(box).toHaveValue("")
  await expect(mine).toHaveCount(1)
  if (gps) {
    await page.getByRole("button", { name: "Pakai Lokasi Saya" }).click()
    await expect(mine).toHaveCount(5)
    await expect(mine.first()).toContainText("Sinar Jaya")
    await expect(mine.first()).toContainText("± 0,")
    await expect(mine.last()).toContainText("Warung Bu Sri")
    await expect(page.getByText("Lokasi Anda tidak disimpan.")).toBeVisible()
    await page.screenshot({ path: info.outputPath("dekat-lokasi.png") })
  }
  for (const c of await mine.locator("a").all()) expect((await c.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(mine.first().getByRole("link")).toHaveAttribute("href", /^https:\/\/dk\d/)
  if (isPhone(info)) { await page.evaluate(() => scrollTo(0, 0)); await page.getByRole("button", { name: /menu/i }).first().click(); await expect(page.getByRole("link", { name: "Gerai Terdekat" }).filter({ visible: true }).first()).toBeVisible() }
  expect(errors).toEqual([])
})
