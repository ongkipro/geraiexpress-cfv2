import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// TASK-896 / TASK-911 (DEC-416): every connected gerai is on the Indonesia map of geraimitra.com until its owner switches it off in Situs Gerai;
// /gerai-terdekat permanently redirects there; interactive map camera, cluster expansion, keyboard navigation,
// zoom controls, touch scroll safety, search, island filter, pagination, and nearest-by-tap all work.
test("Gerai Terdekat di geraimitra.com: pindah 301, peta Indonesia, pin, pulau, cari, zoom, keyboard, dan lokasi terdekat", async ({ page, context, request, browserName }, info) => {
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
    await call("/dev/seed-tenant", { slug: `dk${i}${run}`, name, connect: true, onboarded: true })
    await call("/settings/profile", { name: `${name} ${run}`, whatsapp: "081200000000", street, areaId, areaLabel, latitude, longitude })
    if (i === GERAI.length - 1) await call("/settings/situs", { listed: false })
  }

  await page.goto(`${APP}/pengaturan/mini-site`)
  const sw = page.getByRole("switch", { name: "Tampilkan gerai saya" })
  await expect(sw).not.toBeChecked()
  await sw.click()
  await page.screenshot({ path: info.outputPath("atur-dekat.png") })
  await page.getByRole("button", { name: "Simpan", exact: true }).filter({ visible: true }).first().click()
  await expect(page.getByText(/tersimpan/i).first()).toBeVisible()

  const apex = APP.replace("app.", "")
  const mitra = apex.replace("geraiexpress.", "geraimitra.")
  const wwwMitra = mitra.replace("://", "://www.")

  // Permanent 301 moves: /gerai-terdekat -> geraimitra and www.geraimitra -> geraimitra.
  const redir = await request.get(`${apex}/gerai-terdekat`, { maxRedirects: 0 })
  expect([redir.status(), redir.headers()["location"]]).toEqual([301, `${mitra}/`])
  const wwwRedir = await request.get(`${wwwMitra}/`, { maxRedirects: 0 })
  expect([wwwRedir.status(), wwwRedir.headers()["location"]]).toEqual([301, `${mitra}/`])

  const errors: string[] = []
  const externalReqs: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()) })
  page.on("request", (req) => {
    const u = new URL(req.url())
    if (u.origin !== new URL(mitra).origin && u.origin !== new URL(apex).origin) externalReqs.push(req.url())
  })

  // Chromium only: WebKit has no position in this runner.
  const gps = browserName === "chromium"
  if (gps) { await context.grantPermissions(["geolocation"], { origin: mitra }); await context.setGeolocation({ latitude: -7.4, longitude: 112.67 }) }

  // Following /gerai-terdekat lands on geraimitra.
  await page.goto(`${apex}/gerai-terdekat`)
  await expect(page).toHaveURL(`${mitra}/`)
  await expect(page.locator("svg.id-map")).toBeVisible()
  await expect(page.locator("svg.id-map .island")).toHaveCount(7)
  await expect(page.locator("svg.id-map .neighbors path")).toHaveCount(1)

  // Phone-first check: search and map are both visible above the fold without scrolling, and touch-action allows 1-finger page scroll.
  const box = page.getByLabel("Cari kota, kecamatan, atau nama gerai")
  const mapFrame = page.locator("#map-frame")
  if (isPhone(info)) {
    const vp = page.viewportSize()!
    const sb = (await box.boundingBox())!
    const mb = (await mapFrame.boundingBox())!
    expect(sb.y + sb.height).toBeLessThan(vp.height)
    expect(mb.y + mb.height).toBeLessThan(vp.height)
    expect(mb.height).toBeGreaterThanOrEqual(200)
    expect(await mapFrame.evaluate((el) => getComputedStyle(el).touchAction)).toBe("pan-y")
  }

  // Initial list caps at 5 rows when more than 5 exist in D1, revealing the rest via `Tampilkan gerai lainnya`.
  const allRows = page.locator("#gerai-list > li")
  const totalInDb = await allRows.count()
  const visibleRows = page.locator("#gerai-list > li:not([hidden])")
  const moreBtn = page.locator("#gerai-more")
  if (totalInDb > 5) {
    await expect(visibleRows).toHaveCount(5)
    await expect(moreBtn).toBeVisible()
    while (await moreBtn.isVisible()) await moreBtn.click()
  }
  const mine = page.locator("#gerai-list > li").filter({ hasText: run, visible: true })
  await expect(mine).toHaveCount(5)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot({ path: info.outputPath("dekat.png"), fullPage: true })

  // Every visible pin and zoom button is >= 44x44 px and carries an accessible name.
  const pins = page.locator('#map-frame .mpin[data-base="1"]')
  expect(await pins.count()).toBeGreaterThanOrEqual(2)
  for (const pin of await pins.all()) {
    const pb = await pin.boundingBox()
    expect(pb).not.toBeNull()
    expect(pb!.width).toBeGreaterThanOrEqual(44)
    expect(pb!.height).toBeGreaterThanOrEqual(44)
    expect((await pin.getAttribute("aria-label"))?.trim().length).toBeGreaterThan(5)
  }
  for (const zId of ["#zoom-in", "#zoom-out"]) {
    const zb = (await page.locator(zId).boundingBox())!
    expect(zb.width).toBeGreaterThanOrEqual(44)
    expect(zb.height).toBeGreaterThanOrEqual(44)
  }

  // Zoom buttons work and surface `Semua Indonesia` reset button.
  const baseTransform = await page.locator("#map-cam").evaluate((el) => el.style.transform)
  await page.locator("#zoom-in").click()
  await expect(page.locator("#zoom-out")).toBeEnabled()
  await expect(page.locator("#map-reset")).toBeVisible()
  expect(await page.locator("#map-cam").evaluate((el) => el.style.transform)).not.toBe(baseTransform)
  await page.locator("#map-reset").click()
  await expect(page.locator("#zoom-out")).toBeDisabled()

  // Search filtering (kecamatan, kota, space-insensitive, prefixes, empty state) also moves the map camera to results.
  await box.fill("sukodono")
  await expect(mine).toHaveCount(2)
  await expect.poll(() => page.locator("#map-cam").evaluate((el) => el.style.transform)).not.toBe(baseTransform)
  await box.fill("sukodono sido")
  await expect(mine).toHaveCount(1)
  await box.fill("kab. sidoarjo")
  await expect(mine).toHaveCount(1)
  await box.fill("jakartaselatan")
  await expect(mine).toHaveCount(1)
  await box.fill("wamena")
  await expect(page.getByText("Belum ada gerai di daerah itu.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("dekat-kosong.png") })
  await box.fill("")
  await expect(page.locator("#map-reset")).toBeHidden()

  // Tapping an island filters the list and moves the map; empty island shows honest message.
  await page.getByRole("button", { name: "Sumatra", exact: true }).click()
  await expect(page.getByText("Belum ada gerai di Sumatra.")).toBeVisible()
  await expect(page.locator("#gerai-kosong")).toBeVisible()
  await expect(page.locator("#map-reset")).toBeVisible()
  await page.locator("#map-reset").click()
  await expect(page.locator("#gerai-kosong")).toBeHidden()

  // Tapping a numbered cluster pin moves the map, opens into its member gerai, narrows the list, and Escape resets.
  const firstPin = pins.first()
  await firstPin.click()
  await expect(page.locator("#map-reset")).toBeVisible()
  await expect(mine).toHaveCount(2)
  // West Java cluster (Jakarta + Bandung) opens into distinct sub-pins when zoomed in.
  await expect(page.locator("#map-frame .mpin.sub")).toHaveCount(2)
  await page.keyboard.press("Escape")
  await expect(page.locator("#map-reset")).toBeHidden()
  await expect(page.locator("#map-frame .mpin.sub")).toHaveCount(0)

  // Keyboard ArrowRight + Enter on region chips selects Sumatra, Escape returns to all Indonesia.
  const semuaChip = page.getByRole("button", { name: "Semua", exact: true })
  await semuaChip.focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  await expect(page.getByText("Belum ada gerai di Sumatra.")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.locator("#gerai-kosong")).toBeHidden()

  // Focusing a list item highlights its matching pin on the map (expand list first if paginated).
  while (await moreBtn.isVisible()) await moreBtn.click()
  await page.mouse.move(1, 1)
  await mine.first().locator("a").focus()
  await expect(page.locator('#map-frame .mpin[data-hover="1"]')).toHaveCount(1)
  // A mouse that leaves a row or an island must not take the light from the focused one.
  await mine.first().dispatchEvent("pointerleave")
  for (const island of await page.locator("#map-frame .island").all()) await island.dispatchEvent("pointerleave")
  await expect(page.locator('#map-frame .mpin[data-hover="1"]')).toHaveCount(1)

  if (gps) {
    await page.getByRole("button", { name: "Gerai Terdekat dari Saya" }).click()
    await expect(page.getByText("Lokasi Anda tidak disimpan.")).toBeVisible()
    while (await moreBtn.isVisible()) await moreBtn.click()
    await expect(mine).toHaveCount(5)
    await expect(mine.first()).toContainText("Sinar Jaya")
    await expect(mine.first()).toContainText("± 0,")
    // No point of its own: sorted from the middle of its kecamatan, in whole km.
    await expect(mine.filter({ hasText: "Warung Bu Sri" })).toContainText(/± \d+ km/)
    await expect(mine.last()).toContainText("Melati Cell")
    await page.screenshot({ path: info.outputPath("dekat-lokasi.png") })
  }

  for (const c of await mine.locator("a").all()) expect((await c.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(mine.first().getByRole("link")).toHaveAttribute("href", /^https:\/\/dk\d/)
  // The page fills every screen and no part lies over another: phone, phone on its side, tablet, desktop, large desktop.
  const was = page.viewportSize()!
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1280, 720], [2560, 1440]] as const) {
    await page.setViewportSize({ width, height })
    const r = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect()
      const parts = [".stage-head", ".stage-search", ".map-col", ".sheet"].map(box)
      const over = parts.some((a, i) => parts.slice(i + 1).some((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1))
      const el = document.documentElement
      return { over, wide: el.scrollWidth > el.clientWidth, gap: Math.round(window.innerHeight - box(".ftr").bottom - window.scrollY) > 0 }
    })
    expect(r, `${width}x${height}`).toEqual({ over: false, wide: false, gap: false })
  }
  await page.setViewportSize(was)
  // A page for the customers of our gerai: no sign-up button (owner 2027-01-02).
  await expect(page.locator('a[href*="daftar"]')).toHaveCount(0)

  // The menu of the brand site opens the plain list once a gerai is listed; the list links to the map (TASK-922).
  if (isPhone(info)) {
    await page.goto(`${apex}/`)
    await page.evaluate(() => scrollTo(0, 0))
    await page.getByRole("button", { name: /menu/i }).first().click()
    await page.getByRole("link", { name: "Gerai Mitra", exact: true }).filter({ visible: true }).first().click()
    await expect(page.getByRole("heading", { level: 1, name: "Daftar Gerai Mitra" })).toBeVisible()
    await expect(page.getByRole("link", { name: "Cari gerai terdekat di peta" })).toHaveAttribute("href", `${mitra}/`)
  }
  expect(externalReqs).toEqual([])
  expect(errors).toEqual([])
})
