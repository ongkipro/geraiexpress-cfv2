import { expect, test } from "./fixtures"
import { APP } from "./helpers"

// TASK-502: brand site — nav, `Coba Simulasi Kasir` opens the demo without login, choosing a courier fills the
// receipt; `Daftar Gerai` goes to the app sign-up.
test("Brand site: simulasi kasir tanpa login, Daftar Gerai ke app", async ({ page }) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await page.getByRole("link", { name: "Coba Simulasi Kasir" }).click()
  await expect(page).toHaveURL(/\/simulasi-kasir$/)
  await page.getByLabel("Berat (gram)").fill("2500")
  await page.getByRole("button", { name: /^Pilih J&T Express/ }).click()
  await expect(page.locator("#struk")).toContainText("J&T Express · EZ")
  await expect(page.locator("#struk")).toContainText("Dibayar di Loket")
  await page.goto(`${apex}/`)
  await expect(page.getByRole("link", { name: "Daftar Gerai" }).first()).toHaveAttribute("href", `${APP}/daftar`)
  const cookies = await page.context().cookies(apex)
  expect(cookies).toEqual([])
})

// SITE-08: one COD amount on receipt and label; cargo from 5 kg Non-COD only, at the four couriers that have it.
test("Brand simulasi: tagihan COD sama di struk dan label, kargo hanya Non-COD", async ({ page }) => {
  const requests: string[] = []
  page.on("request", (r) => requests.push(new URL(r.url()).pathname))
  await page.goto(`${APP.replace("app.", "")}/simulasi-kasir`)
  const pickCod = async (name: RegExp) => {
    await page.locator("#cod-btn").click()
    await page.locator("#cod-list").getByRole("option", { name }).click()
  }
  const rates = page.locator("#rates")
  await pickCod(/^COD/)
  await page.getByRole("button", { name: /^Pilih J&T Express/ }).click()
  const amount = /Ditagih ke Penerima {2}(Rp [\d.]+)/.exec((await page.locator("#struk").textContent())!)![1]!
  await expect(page.locator("#lbl-meta")).toContainText(`COD ${amount}`)
  await expect(page.locator("#struk")).toContainText("Belum termasuk biaya COD (contoh)")
  await page.getByLabel("Berat (gram)").fill("12000")
  await expect(rates).not.toContainText("Cargo")
  await expect(rates).toContainText("J&T Express · EZ")
  await pickCod(/^Non-COD/)
  await expect(rates).not.toContainText(/J&T|Lion/)
  for (const name of ["JNE Cargo", "SiCepat Cargo", "SAP Cargo", "iDexpress Cargo"]) await expect(rates).toContainText(name)
  await expect(page.locator("#struk")).toHaveText("Pilih ekspedisi untuk melihat struk.")
  await page.getByRole("button", { name: /^Pilih SiCepat/ }).first().click()
  await expect(page.locator("#struk")).toContainText("SiCepat")
  // The simulation is arithmetic in the page: choosing, weighing and picking a courier calls no API and no MCP.
  expect(requests.filter((p) => p.startsWith("/api/") || p.startsWith("/mcp"))).toEqual([])
})

// DEC-328: the name typed on the first screen paints the sign and reaches the registration form of the app; the four
// parts of the day change the scene; courier logos load and the page calls no API.
test("Brand hero: nama toko tertulis di papan dan sampai ke Daftar", async ({ page }) => {
  const apex = APP.replace("app.", "")
  const requests: string[] = []
  page.on("request", (r) => requests.push(new URL(r.url()).pathname))
  await page.goto(`${apex}/`)
  await expect(page.locator("#h-sign")).toHaveText("Nama Toko Anda")
  const name = page.getByLabel("Coba tulis nama toko Anda")
  expect((await name.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  // Quick-try preset fills the input and updates the sign + readable address immediately.
  const preset = page.getByRole("button", { name: "Warung Maju" })
  await preset.click()
  await expect(preset).toHaveAttribute("aria-pressed", "true")
  await expect(name).toHaveValue("Warung Maju")
  await expect(page.locator("#h-sign")).toHaveText("Warung Maju")
  await expect(page.locator("#h-url")).toHaveText("warungmaju.geraimitra.com")
  // Keyboard ArrowRight in the day dock moves focus and switches the scene from Pagi to Siang.
  await page.getByRole("button", { name: /^Pagi/ }).focus()
  await page.keyboard.press("ArrowRight")
  await expect(page.getByRole("button", { name: /^Siang/ })).toBeFocused()
  await expect(page.locator(".hero")).toHaveAttribute("data-day", "siang")
  await page.getByRole("button", { name: /^Pagi/ }).click()
  await name.fill("Berkah & Jaya Cell")
  await expect(page.locator("#h-sign")).toHaveText("Berkah & Jaya Cell")
  await expect(page.locator("#h-addr")).toHaveText("berkahjayacell.geraimitra.com")
  await expect(page.locator("#h-url")).toBeVisible() // the same address in readable text: the sign is too small to read on a phone
  await expect(page.locator("#h-url")).toHaveText("berkahjayacell.geraimitra.com")
  await expect(page.locator(".lamp.on")).toHaveCount(9)
  for (const [part, words] of [["Siang", "Struk pelanggan memakai tarif publik"], ["Sore", "Surat Jalan"], ["Malam", "mutasi akun Mengantar"]] as const) {
    const b = page.getByRole("button", { name: new RegExp(`^${part}`) })
    await b.click()
    await expect(b).toHaveAttribute("aria-pressed", "true")
    await expect(page.locator(".hero")).toHaveAttribute("data-day", part.toLowerCase())
    await expect(page.locator(".hd p").filter({ hasText: words })).toBeVisible()
  }
  const logos = page.locator('img[src^="/couriers/"]')
  await page.locator("section.partners").scrollIntoViewIfNeeded()
  await expect.poll(() => logos.evaluateAll((els) => els.filter((i) => !((i as HTMLImageElement).naturalWidth > 0)).length)).toBe(0)
  await page.click("#h-city")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(page.locator("#h-city-val")).toContainText("Tebet")
  expect(requests.filter((p) => p.startsWith("/api/") || p.startsWith("/mcp"))).toEqual([])
  await page.getByRole("button", { name: "Daftarkan gerai ini" }).click()
  // DEC-329: the name leaves the address before the form opens, so it is in no history entry.
  await expect(page).toHaveURL(`${APP}/daftar`)
  await expect(page.getByLabel("Nama gerai")).toHaveValue("Berkah & Jaya Cell")
  await expect(page.getByText("berkahjayacell").first()).toBeAttached()
  // A reload (a phone back from the mail app) keeps the edited name.
  await page.getByLabel("Nama gerai").fill("Berkah Jaya Dua")
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("gx-daftar-draft") ?? "")).toContain("Berkah Jaya Dua")
  await page.reload()
  await expect(page.getByLabel("Nama gerai")).toHaveValue("Berkah Jaya Dua")
})

test("Brand hero: tanpa JavaScript formulir tetap menuju Daftar; gerak dikurangi menampilkan gerai yang sudah buka", async ({ browser }) => {
  const nojs = await browser.newContext({ javaScriptEnabled: false })
  const np = await nojs.newPage()
  await np.goto(`${APP.replace("app.", "")}/`)
  // All four day summaries and the four SSR estimate rows stay readable without JS; JS-only controls stay hidden.
  for (const words of ["Loket siap", "Struk pelanggan memakai tarif publik", "Surat Jalan", "mutasi akun Mengantar"]) {
    await expect(np.locator(".hd p").filter({ hasText: words })).toBeVisible()
  }
  await expect(np.locator("#h-list li")).toHaveCount(4)
  await expect(np.locator(".hd-act").first()).toBeHidden()
  await expect(np.locator("#h-wt")).toBeHidden()
  await expect(np.locator("#h-picked")).toBeHidden()
  await np.locator("#h-name").fill("Warung Sari")
  await np.getByRole("button", { name: "Daftarkan gerai ini" }).click()
  await expect(np).toHaveURL(/\/daftar\?nama=Warung(\+|%20)Sari$/)
  await nojs.close()
  const still = await browser.newContext({ reducedMotion: "reduce" })
  const sp = await still.newPage()
  await sp.goto(`${APP.replace("app.", "")}/`)
  expect(await sp.locator(".shut").evaluate((el) => [getComputedStyle(el).animationName, new DOMMatrix(getComputedStyle(el).transform).m42])).toEqual(["none", -410])
  await sp.locator("#h-open-btn").click()
  expect(await sp.locator(".shut").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42)).toBe(-135)
  await sp.locator("#h-open-btn").click()
  expect(await sp.locator(".shut").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42)).toBe(-410)
  await still.close()
})

test("Brand hero interaktif: buka loket, pilih kurir cetak label, pindai kurir salah ditolak, cocokkan kas malam", async ({ page }, info) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/`)
  const hero = page.locator(".hero")
  const live = page.locator("#h-live")
  // Phone and tablet: the steps sit right under the picture and the name card follows; desktop keeps the card beside it.
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!
  const [sign, scene, tabs, form] = [await box(".gerai"), await box(".h-scene"), await box('.hd>button[data-d="pagi"]'), await box(".h-form")]
  const work = await box(".hd>button[aria-pressed=true]+.hd-body")
  const stepsFirst = await page.evaluate(() => Boolean(document.querySelector(".h-days")!.compareDocumentPosition(document.querySelector(".h-form")!) & Node.DOCUMENT_POSITION_FOLLOWING))
  if (info.project.name === "desktop-1280") {
    expect(form.y + form.height).toBeLessThanOrEqual(tabs.y)
    expect(stepsFirst).toBe(false)
  } else {
    expect(tabs.y - (scene.y + scene.height)).toBeLessThanOrEqual(24)
    expect(form.y).toBeGreaterThanOrEqual(work.y + work.height)
    expect(stepsFirst).toBe(true)
    // The whole picture and the step being worked fit in one view.
    expect(work.y + work.height - sign.y).toBeLessThanOrEqual(600)
    if (info.project.name === "phone-390") expect(work.y + work.height).toBeLessThanOrEqual(844)
  }
  // Pagi: starts partly closed with JS + normal motion; clicking Buka loket rolls shutter up and flips plate.
  await expect(hero).toHaveAttribute("data-open", "0")
  const openBtn = page.locator("#h-open-btn")
  if (info.project.name === "phone-390") expect((await openBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await openBtn.click()
  await expect(hero).toHaveAttribute("data-open", "1")
  await expect(openBtn).toHaveText("Tutup loket")
  await expect(live).toContainText("Loket dibuka")
  await expect.poll(() => page.locator(".shut").evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m42))).toBe(-410)
  await expect(page.locator('[data-d="pagi"]')).toHaveAttribute("data-done", "1")

  // Siang: keyboard step move + pick Lion Parcel -> label prints with LION and carries over to Sore & Malam.
  await page.locator('[data-go="siang"]').focus()
  await page.keyboard.press("Enter")
  await expect(hero).toHaveAttribute("data-day", "siang")
  const lionBtn = page.locator('[data-h-k="lion"]')
  if (info.project.name === "phone-390") expect((await lionBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await lionBtn.click()
  await expect(hero).toHaveAttribute("data-printed", "1")
  await expect(page.locator("#h-lbl-kurir")).toHaveText("LION")
  await expect(page.locator("#h-siang-st")).toContainText("Lion Parcel")
  await expect(live).toContainText("Lion Parcel")

  // Sore: matching parcel follows Siang's courier; wrong courier (SPX) is refused.
  await page.locator('[data-go="sore"]').click()
  await expect(hero).toHaveAttribute("data-day", "sore")
  const scanOk = page.locator("#h-scan-ok")
  const scanBad = page.locator("#h-scan-bad")
  await expect(scanOk).toContainText("Lion Parcel")
  await scanOk.click()
  await expect(hero).toHaveAttribute("data-sore-ok", "1")
  await expect(page.locator("#h-sore-st")).toContainText("Surat Jalan Lion Parcel")
  await scanBad.click()
  await expect(hero).toHaveAttribute("data-sore-bad", "1")
  await expect(page.locator("#h-sore-st")).toContainText("ditolak")

  // Malam: Row 1 matches; Row 2 (COD) stays marked as waiting for Mengantar mutation.
  await page.locator('[data-go="malam"]').click()
  await expect(hero).toHaveAttribute("data-day", "malam")
  await expect(page.locator("#h-rk1-t")).toContainText("Lion Parcel")
  await page.locator("#h-match-ok").click()
  await expect(hero).toHaveAttribute("data-m-ok", "1")
  await expect(page.locator("#h-malam-st")).toContainText("cocok 1:1")
  await page.locator("#h-match-miss").click()
  await expect(hero).toHaveAttribute("data-m-miss", "1")
  await expect(page.locator("#h-malam-st")).toContainText("belum cocok")
  await expect(page.locator("#h-malam-st")).toContainText("Mengantar")
  await expect(page.locator("#h-rk-sum")).toHaveText("1 cocok · 1 ditandai")
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  // Any order / skip: jump directly to Sore without opening Pagi -> shutter still opens automatically.
  await page.goto(`${apex}/`)
  await expect(hero).toHaveAttribute("data-open", "0")
  await page.getByRole("button", { name: /^Sore/ }).click()
  await expect(hero).toHaveAttribute("data-day", "sore")
  await expect.poll(() => page.locator(".shut").evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m42))).toBe(-410)
  await page.locator("#h-scan-ok").click()
  await expect(page.locator("#h-sore-st")).toContainText("JNE")
})

test("Brand estimasi interaktif: berat, tujuan, pilih kurir, langkah kasir, dan sinkron dengan hero", async ({ page }, info) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/`)
  await page.locator("#h-name").fill("Melati Express")
  await expect(page.locator("#e-host")).toHaveText("melatiexpress.geraimitra.com")

  const est = page.locator("#ringkasan")
  await est.scrollIntoViewIfNeeded()
  const w2 = page.locator('[data-hw="2"]')
  if (info.project.name === "phone-390") expect((await w2.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await w2.focus()
  await page.keyboard.press("Enter")
  await expect(page.locator("#h-qmeta")).toContainText("Coblong · Reguler 2 kg")
  await expect(w2).toBeFocused()
  await expect(page.locator('#h-list [data-c="lion"]')).toContainText("Rp 21.000")

  // Change destination to Tebet -> query caption & rates update.
  await page.click("#h-city")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(page.locator("#h-qmeta")).toContainText("Tebet · Reguler 2 kg")
  await expect(page.locator('#h-list [data-c="jne"]')).toContainText("Rp 24.000")

  // Select courier row via keyboard -> total + cashier next step + link to /simulasi-kasir, synced to hero.
  const jneRow = page.locator('#h-list [data-c="jne"]')
  await jneRow.focus()
  await page.keyboard.press("Enter")
  await expect(jneRow).toHaveAttribute("aria-pressed", "true")
  await expect(jneRow).toContainText("✓ Dipilih")
  const picked = page.locator("#h-picked")
  await expect(picked).toContainText("JNE · REG")
  await expect(picked).toContainText("Rp 24.000")
  await expect(picked).toContainText("Langkah kasir")
  await expect(picked.getByRole("link", { name: /Lanjut ke Simulasi Kasir/ })).toHaveAttribute("href", "/simulasi-kasir")
  await expect(page.locator("#h-lbl-kurir")).toHaveText("JNE")

  // Switch to Kargo -> 12 kg & 20 kg chips appear and update total.
  await page.locator("#h-car").click()
  await expect(page.locator("#h-qmeta")).toContainText("Tebet · Kargo 12 kg")
  await page.locator('[data-hw="20"]').click()
  await expect(page.locator("#h-qmeta")).toContainText("Tebet · Kargo 20 kg")

  // A courier picked in the hero (Tebet, 1 kg) shows the same destination, weight and price here.
  await page.click('#h-city')
  await page.keyboard.press("Home")
  await page.keyboard.press("Enter")
  await page.locator('.hd>button[data-d="siang"]').click()
  await page.locator('[data-h-k="sicepat"]').click()
  await expect(page.locator("#h-qmeta")).toContainText("Tebet · Reguler 1 kg")
  await expect(page.locator("#h-city-val")).toContainText("Tebet")
  await expect(page.locator("#h-picked")).toContainText("Rp 13.000")

  // At 360 px the name card keeps its margin on both sides.
  await page.setViewportSize({ width: 360, height: 740 })
  const card = (await page.locator(".h-form").boundingBox())!
  expect(card.x).toBeGreaterThanOrEqual(12)
  expect(card.x + card.width).toBeLessThanOrEqual(348)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

// DEC-247 Borderless White-Gallery: every page with zero console/page/CSP errors and zero horizontal overflow on every
// viewport project; the product screenshot loads.
const BRAND_PAGES = ["/", "/fitur", "/ekspedisi", "/cara-kerja", "/biaya-dan-paket", "/simulasi-kasir", "/jenis-usaha", "/panduan", "/tanya-jawab", "/tentang-kami", "/hubungi-kami", "/ketentuan", "/privasi"]
test("Brand DEC-247: semua halaman tanpa error konsol/CSP dan tanpa geser horizontal", async ({ page }) => {
  const apex = APP.replace("app.", "")
  const errors: string[] = []
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${page.url()} console: ${m.text()}`) })
  page.on("pageerror", (e) => errors.push(`${page.url()} pageerror: ${e.message}`))
  for (const p of BRAND_PAGES) {
    await page.goto(`${apex}${p}`)
    await page.evaluate(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP ${e.violatedDirective}`)))
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)) } })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), p).toBe(0)
    await expect(page.locator(".mnav-dim"), p).toHaveCount(1)
  }
  await page.goto(`${apex}/`)
  const shot = page.locator('img[src="/produk-kasir-loket.webp"]')
  await shot.scrollIntoViewIfNeeded()
  await expect.poll(() => shot.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(1440)
  expect(errors).toEqual([])
})

// DEC-247: phone thumb order [Masuk] [menu ⇄ ×]; the menu opens a screen-aligned card (inert toggles, focus moves in),
// closes on Escape (focus back on the button), on an outside tap and on a menu link.
test("Brand DEC-247: menu ponsel [Masuk] [Menu] buka, Escape, klik luar, fokus", async ({ page }, info) => {
  test.skip(info.project.name === "desktop-1280", "the phone menu exists below 1100 px")
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/fitur`)
  const btn = page.locator("#mnav-btn")
  const acct = page.locator(".hdr a.acct")
  const menu = page.locator("#mnav")
  await expect(page.locator(".dnav")).toBeHidden()
  await expect(acct).toHaveAttribute("href", `${APP}/masuk`)
  for (const b of [acct, btn]) {
    const box = (await b.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  expect((await acct.boundingBox())!.x).toBeLessThan((await btn.boundingBox())!.x)
  await expect(btn).toHaveAttribute("aria-expanded", "false")
  await expect(menu).toHaveAttribute("inert", "")
  await expect(menu).toBeHidden()

  await btn.click()
  await expect(btn).toHaveAttribute("aria-expanded", "true")
  await expect(btn).toHaveAttribute("aria-label", "Tutup menu navigasi")
  await expect(menu).toBeVisible()
  await expect(menu).not.toHaveAttribute("inert", "")
  await expect(page.locator("#mnav a").first()).toBeFocused()
  await expect(menu.getByRole("link", { name: /Fitur/ })).toHaveAttribute("aria-current", "page")
  await expect(menu.getByText("Sembilan kurir mitra, Reguler & Kargo")).toBeVisible()
  await expect(menu.getByRole("link", { name: "Daftar Gerai", exact: true })).toHaveAttribute("href", `${APP}/daftar`)
  await expect(menu.getByRole("link", { name: "Masuk", exact: true })).toHaveAttribute("href", `${APP}/masuk`)
  const vw = page.viewportSize()!.width
  await expect.poll(async () => (await menu.boundingBox())!.y).toBeGreaterThan(40)
  const card = (await menu.boundingBox())!
  expect(card.x).toBeGreaterThanOrEqual(15)
  expect(card.x + card.width).toBeLessThanOrEqual(vw - 15)
  expect(card.width).toBeLessThanOrEqual(440)
  for (const more of ["Jenis Usaha", "Panduan Pakai", "Tanya Jawab", "Tentang Kami", "Hubungi Kami"]) expect((await menu.getByRole("link", { name: more, exact: true }).boundingBox())!.height, more).toBeGreaterThanOrEqual(44)
  // Every row fits on one line: the hint never wraps.
  for (const hint of await menu.locator(".r-h").all()) expect((await hint.boundingBox())!.height).toBeLessThan(24)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  await page.keyboard.press("Escape")
  await expect(btn).toHaveAttribute("aria-expanded", "false")
  await expect(menu).toHaveAttribute("inert", "")
  await expect(menu).toBeHidden()
  await expect(btn).toBeFocused()

  await btn.click()
  await expect(menu).toBeVisible()
  await page.mouse.click(vw / 2, page.viewportSize()!.height - 12)
  await expect(btn).toHaveAttribute("aria-expanded", "false")
  await expect(menu).toBeHidden()
  await expect(page).toHaveURL(/\/fitur$/)

  await btn.click()
  await menu.getByRole("link", { name: /Biaya & Paket/ }).click()
  await expect(page).toHaveURL(/\/biaya-dan-paket$/)
  await expect(page.locator("#mnav-btn")).toHaveAttribute("aria-expanded", "false")
  await expect(page.locator("#mnav")).toBeHidden()
})

// DEC-247: desktop header at 1440 px is a 3-column grid with the nav centred and an underline (no weight change).
test("Brand DEC-247: header desktop 1440 tiga kolom, nav di tengah", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "one desktop project")
  await page.setViewportSize({ width: 1440, height: 900 })
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/ekspedisi`)
  const nav = page.locator(".dnav")
  await expect(nav).toBeVisible()
  await expect(page.locator("#mnav-btn")).toBeHidden()
  await expect(page.locator(".hdr a.acct")).toBeHidden()
  await expect(page.locator(".hdr .login-lk")).toBeVisible()
  await expect(page.locator(".hdr .hact .cta")).toHaveText("Daftar Gerai")
  await expect(nav.getByRole("link")).toHaveText(["Fitur", "Ekspedisi", "Cara Kerja", "Biaya & Paket", "Simulasi Kasir"])
  const more = nav.getByText("Lainnya")
  await more.click()
  await expect(nav.getByRole("link", { name: "Panduan Pakai" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(nav.getByRole("link", { name: "Panduan Pakai" })).toBeHidden()
  await more.click()
  await page.mouse.click(300, 700)
  await expect(nav.getByRole("link", { name: "Panduan Pakai" })).toBeHidden()
  await expect(nav.getByRole("link", { name: "Ekspedisi" })).toHaveAttribute("aria-current", "page")
  const n = (await nav.boundingBox())!
  expect(Math.abs(n.x + n.width / 2 - 720)).toBeLessThan(4)
  const link = nav.getByRole("link", { name: "Fitur" })
  const before = await link.evaluate((a) => [getComputedStyle(a).fontWeight, a.getBoundingClientRect().width])
  await link.hover()
  await page.waitForTimeout(350)
  expect(await link.evaluate((a) => [getComputedStyle(a).fontWeight, a.getBoundingClientRect().width])).toEqual(before)
  expect(await link.evaluate((a) => getComputedStyle(a, "::after").transform)).not.toBe("matrix(0, 0, 0, 1, 0, 0)")
  // Same header geometry on the home .
  await page.goto(`${apex}/`)
  const home = (await page.locator(".dnav").boundingBox())!
  expect(Math.round(home.x)).toBe(Math.round(n.x))
  expect(Math.round(home.y)).toBe(Math.round(n.y))
})

// DEC-247: the asymmetric pricing — choosing a tier radio swaps the readout and its CTA.
test("Brand DEC-247: radio paket mengganti panel rincian", async ({ page }) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/biaya-dan-paket`)
  const std = page.locator('.readout[data-plan="standar"]')
  const pro = page.locator('.readout[data-plan="pro"]')
  await expect(page.getByRole("radio", { name: /Mitra Gerai Standar/ })).toBeChecked()
  await expect(std).toBeVisible()
  await expect(pro).toBeHidden()
  await expect(std.getByRole("link", { name: "Daftar Gerai" })).toHaveAttribute("href", `${APP}/daftar`)
  await page.locator(".tier", { hasText: "Domain Sendiri (Pro)" }).click()
  await expect(page.getByRole("radio", { name: /Domain Sendiri \(Pro\)/ })).toBeChecked()
  await expect(pro).toBeVisible()
  await expect(std).toBeHidden()
  await expect(pro).toHaveAttribute("data-active", "")
  await expect(std).not.toHaveAttribute("data-active", "")
  await expect(pro.getByRole("link", { name: "Hubungi Kemitraan" })).toHaveAttribute("href", "/hubungi-kami")
  await expect(pro).toContainText("Seluruh fasilitas Mitra Gerai Standar")
  await page.getByRole("radio", { name: /Mitra Gerai Standar/ }).check()
  await expect(std).toBeVisible()
  await expect(pro).toBeHidden()
  // DEC-256: interactive profit estimator on /biaya-dan-paket updates daily/monthly spread with zero network calls.
  const profit = page.locator("[data-profit]")
  await expect(profit.locator("[data-out-mo]")).toHaveText("s.d. Rp 4.500.000")
  await profit.getByRole("button", { name: "50 paket/hari" }).click()
  await expect(profit.locator("[data-out-day]")).toHaveText("s.d. Rp 250.000")
  await expect(profit.locator("[data-out-mo]")).toHaveText("s.d. Rp 7.500.000")
  await profit.getByRole("button", { name: "15 paket/hari" }).click()
  await expect(profit.locator("[data-out-mo]")).toHaveText("s.d. Rp 2.250.000")
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

// DEC-247 §2.4: on an en-US browser a brand form without `novalidate` gets Indonesian constraint messages, cleared on input.
test("Brand DEC-247: validasi form berbahasa Indonesia di browser en-US", async ({ browser }) => {
  const ctx = await browser.newContext({ locale: "en-US" })
  const page = await ctx.newPage()
  await page.goto(`${APP.replace("app.", "")}/hubungi-kami`)
  const msgs = await page.evaluate(() => {
    const f = document.createElement("form")
    f.innerHTML = '<label for="v-mail">Email</label><input id="v-mail" type="email" required><label for="v-n">Jumlah</label><input id="v-n" type="number" min="1" max="9"><input id="v-p" pattern="[0-9]{4}" aria-label="PIN" placeholder="1234"><button>Kirim</button>'
    document.body.append(f)
    const mail = f.querySelector<HTMLInputElement>("#v-mail")!, n = f.querySelector<HTMLInputElement>("#v-n")!, p = f.querySelector<HTMLInputElement>("#v-p")!
    const out: string[] = []
    f.reportValidity(); out.push(mail.validationMessage)
    mail.value = "salah"; mail.dispatchEvent(new Event("input", { bubbles: true })); out.push(String(mail.validity.customError))
    f.reportValidity(); out.push(mail.validationMessage)
    mail.value = "nama@toko.id"; mail.dispatchEvent(new Event("input", { bubbles: true })); out.push(String(mail.validity.valid))
    n.value = "12"; f.reportValidity(); out.push(n.validationMessage)
    n.value = "3"; n.dispatchEvent(new Event("input", { bubbles: true })); p.value = "ab"; f.reportValidity(); out.push(p.validationMessage)
    return out
  })
  expect(msgs).toEqual([
    "Kolom Email wajib diisi.",
    "false",
    "Format email belum benar (contoh: nama@domain.com).",
    "true",
    "Nilai maksimal 9.",
    "Format PIN belum sesuai (contoh: 1234).",
  ])
  // Sol R1 P2: ownership follows the setter, not the text — a page error with the very same words survives editing.
  const same = await page.evaluate(() => {
    const f = document.createElement("form")
    f.innerHTML = '<label for="v-same">Email</label><input id="v-same" type="email" required><button>Kirim</button>'
    document.body.append(f)
    const i = f.querySelector<HTMLInputElement>("#v-same")!
    f.reportValidity()
    const ours = i.validationMessage
    i.setCustomValidity(ours)
    i.value = "nama@toko.id"
    i.dispatchEvent(new Event("input", { bubbles: true }))
    i.dispatchEvent(new Event("change", { bubbles: true }))
    return [ours, i.validationMessage, String(i.validity.customError)]
  })
  expect(same).toEqual(["Kolom Email wajib diisi.", "Kolom Email wajib diisi.", "true"])
  await ctx.close()
})

// DEC-247A (supervisor visual check): the product screenshot on the home pedestal must really load — served as
// image/webp through BRAND_ASSETS and decoded (eager since DEC-250, so a fast scroll never shows a blank pedestal).
test("Brand DEC-247: screenshot kasir di pedestal termuat (WebP, naturalWidth > 0)", async ({ page }) => {
  const apex = APP.replace("app.", "")
  const res = await page.request.get(`${apex}/produk-kasir-loket.webp`)
  expect(res.status()).toBe(200)
  expect(res.headers()["content-type"]).toBe("image/webp")
  await page.goto(`${apex}/`)
  const img = page.locator("figure.shot img")
  await img.scrollIntoViewIfNeeded()
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { timeout: 10_000 }).toBe(1440)
  expect(await img.getAttribute("alt")).toMatch(/^Layar kasir GeraiExpress/)
})

// DEC-247A home parity: the pricing radios and the FAQ rows also work on the home page.
test("Brand DEC-247: beranda memuat paket, perbandingan, FAQ dan langkah penutup", async ({ page }) => {
  const apex = APP.replace("app.", "")
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(`${apex}/`)
  const pricing = page.locator("[data-pricing]")
  await pricing.scrollIntoViewIfNeeded()
  const pro = pricing.locator('.readout[data-plan="pro"]')
  await expect(pro).toBeHidden()
  await pricing.locator(".tier", { hasText: "Domain Sendiri (Pro)" }).click()
  await expect(pro).toBeVisible()
  await expect(pricing.locator('.readout[data-plan="standar"]')).toBeHidden()
  // DEC-249: the comparison table lives on /biaya-dan-paket; the home links to it.
  await expect(page.locator("table.cmp")).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Lihat tabel perbandingan & skema diskon →" })).toHaveAttribute("href", "/biaya-dan-paket")
  const faq = page.locator('section[aria-labelledby="faq-title"] details')
  await expect(faq).toHaveCount(5)
  const second = faq.nth(1)
  await expect(faq.first()).not.toHaveAttribute("open", "") // DEC-249: the home FAQ starts closed
  await expect(second).not.toHaveAttribute("open", "")
  await second.locator("summary").click()
  await expect(second).toHaveAttribute("open", "")
  // DEC-248: the closing callout no longer lists three steps.
  await expect(page.locator(".closing .cl-steps")).toHaveCount(0)
  await expect(page.locator(".closing .row a")).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  expect(errors).toEqual([])
})


// DEC-247B Part 5: the four simulator dropdowns are custom listboxes (no native <select>): mouse pick updates the rates
// and the receipt; keyboard ArrowDown/Enter picks; Escape closes with focus back; opening one closes another; an
// outside tap closes.
test("Brand DEC-247B: dropdown custom simulasi kasir (klik, keyboard, Escape, satu terbuka, klik luar)", async ({ page }) => {
  const apex = APP.replace("app.", "")
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(`${apex}/simulasi-kasir`)
  await expect(page.locator("select")).toHaveCount(0)
  const kota = page.locator("#kota-btn"), kotaList = page.locator("#kota-list")
  const firstPrice = await page.locator("#rates button").first().textContent()
  for (const id of ["kota", "cod", "pack", "bayar"]) {
    const box = (await page.locator(`#${id}-btn`).boundingBox())!
    expect(box.height, id).toBeGreaterThanOrEqual(44)
  }
  // Sol R1 P2: 16px primary option text on phones (trigger and list).
  if ((page.viewportSize()?.width ?? 0) <= 640) {
    const px = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).fontSize)
    expect(await px("#kota-val .opt-main")).toBe("16px")
    expect(await px("#kota-list .opt-main")).toBe("16px")
  }
  await kota.click()
  await expect(kota).toHaveAttribute("aria-expanded", "true")
  await expect(kotaList).toBeVisible()
  await kotaList.getByRole("option", { name: /Medan Kota/ }).click()
  await expect(kotaList).toBeHidden()
  await expect(kota).toBeFocused()
  await expect(page.locator("#kota-val")).toContainText("Medan Kota")
  await expect(page.locator("#kota-opt-3")).toHaveAttribute("aria-selected", "true")
  await expect(page.locator("#kota")).toHaveValue("3")
  await expect.poll(() => page.locator("#rates button").first().textContent()).not.toBe(firstPrice)
  // Keyboard on another control.
  const pack = page.locator("#pack-btn")
  await pack.focus()
  await page.keyboard.press("ArrowDown")
  await expect(page.locator("#pack-list")).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(page.locator("#pack-val")).toContainText("Bubble wrap")
  await expect(pack).toBeFocused()
  // One open at a time; Escape; outside tap.
  await page.locator("#bayar-btn").click()
  await expect(page.locator("#bayar-list")).toBeVisible()
  await page.locator("#cod-btn").click()
  await expect(page.locator("#bayar-list")).toBeHidden()
  await expect(page.locator("#cod-list")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.locator("#cod-list")).toBeHidden()
  await expect(page.locator("#cod-btn")).toBeFocused()
  // Focus moved without a pointer or Tab (assistive tech): opening another listbox still closes the first.
  await page.locator("#bayar-btn").click()
  await page.locator("#kota-btn").focus()
  await page.keyboard.press("ArrowDown")
  await expect(page.locator("#kota-list")).toBeVisible()
  await expect(page.locator("#bayar-list")).toBeHidden()
  await page.keyboard.press("Escape")
  await page.locator("#bayar-btn").click()
  await page.locator("#bayar-list").getByRole("option", { name: "QRIS gerai" }).click()
  await kota.click()
  await page.locator("h1").click()
  await expect(kotaList).toBeHidden()
  // The receipt reads the hidden inputs.
  await page.getByRole("button", { name: /^Pilih J&T Express/ }).click()
  await expect(page.locator("#struk")).toContainText("Medan Kota, Kota Medan")
  await expect(page.locator("#struk")).toContainText("Packing Tambahan  Rp 3.000")
  await expect(page.locator("#struk")).toContainText("Cara Bayar: QRIS gerai")
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})

// DEC-247B Part 1: /cara-kerja jump strip and pipeline (pulse only while on screen; still under reduced motion);
// /tanya-jawab pill index; the phone footer puts its two link columns side by side.
test("Brand DEC-247B: halaman dalam (lompat langkah, pipeline, indeks FAQ, footer 2 kolom)", async ({ page, browser }, info) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/cara-kerja`)
  await page.locator('.jump a[href="#langkah-4"]').click()
  await expect(page).toHaveURL(/#langkah-4$/)
  await expect(page.locator("#langkah-4-title")).toBeInViewport()
  const pipe = page.locator("[data-pipeline]")
  await pipe.scrollIntoViewIfNeeded()
  await expect(pipe).toHaveClass(/is-playing/)
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(pipe).not.toHaveClass(/is-playing/)
  const still = await browser.newContext({ reducedMotion: "reduce", viewport: page.viewportSize()! })
  const sp = await still.newPage()
  await sp.goto(`${apex}/cara-kerja`)
  await sp.locator("[data-pipeline]").scrollIntoViewIfNeeded()
  await sp.waitForTimeout(400)
  await expect(sp.locator("[data-pipeline]")).not.toHaveClass(/is-playing/)
  await expect(sp.locator(".pulse")).toBeHidden()
  expect(await sp.locator(".node").first().evaluate((n) => getComputedStyle(n).backgroundColor)).toBe("rgb(11, 79, 227)")
  await still.close()

  await page.goto(`${apex}/tanya-jawab`)
  await page.locator('.faq-index a[href="#perangkat-cetak"]').click()
  await expect(page.locator("#perangkat-cetak-title")).toBeInViewport()

  const cols = await page.locator("footer .fcol").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
  if (info.project.name !== "desktop-1280") expect(cols[0]).toBe(cols[1])
  const links = await page.locator("#peta-situs a").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
  for (const h of links) expect(h).toBeGreaterThanOrEqual(24)
  for (const p of ["/fitur", "/cara-kerja", "/tanya-jawab", "/hubungi-kami", "/ekspedisi", "/simulasi-kasir"]) {
    await page.goto(`${apex}${p}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), p).toBeLessThanOrEqual(0)
    await expect(page.locator(".phead .eyebrow"), p).toBeVisible()
  }
})

// DEC-249 + 2026-12-26 addendum: slim home (<= 6,300px at 1440), balanced static courier logos (5+4 below 1024px,
// 1 row of 9 at >= 1024px, no clipping or horizontal scroll across 320–1440), and /fitur opens with the moved showcase.
test("Brand DEC-249: beranda ramping, logo ekspedisi 1/2 baris rapi, dan /fitur diperkaya", async ({ page, browser }, info) => {
  const apex = APP.replace("app.", "")
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  const checkLogos = async (path: string, sel: string, vw: number, expectedRows: number[]) => {
    await page.setViewportSize({ width: vw, height: 800 })
    await page.goto(`${apex}${path}`)
    const band = page.locator(sel)
    await band.scrollIntoViewIfNeeded()
    await expect.poll(() => band.locator("img").evaluateAll((els) => els.filter((i) => !((i as HTMLImageElement).naturalWidth > 0)).length)).toBe(0)
    const m = await page.evaluate((s) => {
      const ul = document.querySelector(s)!
      const pband = ul.closest(".pband")!
      const cw = document.documentElement.clientWidth
      const sw = document.documentElement.scrollWidth
      const pr = pband.getBoundingClientRect()
      const imgs = [...ul.querySelectorAll("img")].map((i) => {
        const r = i.getBoundingClientRect()
        return { alt: (i as HTMLImageElement).alt, x: r.x, y: r.y, r: r.right, h: r.height }
      })
      const rows: Array<{ cy: number; n: number }> = []
      for (const im of imgs) {
        const cy = im.y + im.h / 2
        const hit = rows.find((rr) => Math.abs(rr.cy - cy) < 12)
        if (hit) hit.n++
        else rows.push({ cy, n: 1 })
      }
      const hs = imgs.map((i) => Math.round(i.h))
      const outside = imgs.filter((i) => i.x < -0.5 || i.r > cw + 0.5 || i.x < pr.left - 1 || i.r > pr.right + 1).map((i) => i.alt)
      return { overflow: sw - cw, count: imgs.length, rows: rows.map((r) => r.n), minH: Math.min(...hs), maxH: Math.max(...hs), outside }
    }, sel)
    expect(m.count, `${path}@${vw}`).toBe(9)
    expect(m.overflow, `${path}@${vw} overflow`).toBe(0)
    expect(m.outside, `${path}@${vw} outside`).toEqual([])
    expect(m.maxH - m.minH, `${path}@${vw} height spread`).toBeLessThanOrEqual(1)
    expect(m.rows, `${path}@${vw} rows`).toEqual(expectedRows)
  }

  await page.goto(`${apex}/`)
  if (info.project.name === "desktop-1280") {
    await page.setViewportSize({ width: 1440, height: 900 })
    // <= 6,300 px at 1440.
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(6300)
  }
  await expect(page.locator(".street a")).toHaveCount(6)
  await expect(page.locator(".mq-pause")).toHaveCount(0)
  await expect(page.locator('.mq-list[aria-hidden="true"]')).toHaveCount(0)

  const widths: Array<[number, number[]]> = info.project.name === "phone-390"
    ? [[320, [5, 4]], [360, [5, 4]], [390, [5, 4]]]
    : [[768, [5, 4]], [1024, [9]], [1280, [9]], [1440, [9]]]
  for (const [vw, rows] of widths) {
    await checkLogos("/", "ul.mq-list", vw, rows)
    await checkLogos("/ekspedisi", "ul.pgrid", vw, rows)
  }

  // Without JavaScript: all nine logos remain visible and presets stay hidden.
  const nojs = await browser.newContext({ javaScriptEnabled: false, viewport: info.project.name === "phone-390" ? { width: 320, height: 740 } : { width: 1280, height: 800 } })
  const np = await nojs.newPage()
  await np.goto(`${apex}/`)
  await expect(np.locator(".h-presets")).toBeHidden()
  await expect(np.locator(".mq-list img")).toHaveCount(9)
  for (const img of await np.locator(".mq-list img").all()) await expect(img).toBeVisible()
  expect(await np.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await nojs.close()

  // /fitur: the showcase and the proof band sit between the page head and the six pillars.
  await page.goto(`${apex}/fitur`)
  const order = await page.evaluate(() => ["satu-layar-title", "bukti-title", "kasir-title"].map((id) => document.getElementById(id)!.getBoundingClientRect().top + scrollY))
  expect(order[0]).toBeLessThan(order[1]!)
  expect(order[1]).toBeLessThan(order[2]!)
  expect(errors).toEqual([])
})

// DEC-250: the phone pass — stacked table cards never scroll sideways, the shops stand two to a row, and /simulasi-kasir ends in a single closing CTA.
test("Brand DEC-250: tabel bertumpuk tanpa geser di 390, toko 2 kolom, satu CTA penutup", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390", "the phone layout")
  const apex = APP.replace("app.", "")
  for (const path of ["/ekspedisi", "/cara-kerja"]) {
    await page.goto(`${apex}${path}`)
    const wrap = page.locator(".tbl-wrap")
    await expect(wrap).toHaveCount(1)
    expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth), path).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBe(0)
    // Sol R1: the stacked cards keep the table semantics (headers only visually hidden).
    await expect(page.getByRole("table")).toHaveCount(1)
    await expect(page.getByRole("columnheader")).toHaveCount(path === "/ekspedisi" ? 4 : 3)
    expect(await page.getByRole("cell").count()).toBeGreaterThanOrEqual(path === "/ekspedisi" ? 36 : 12)
    const label = await page.locator(".tbl.stack td[data-col]").first().evaluate((el) => getComputedStyle(el, "::before").content)
    expect(label, path).toBe(path === "/ekspedisi" ? '"Reguler & Ekonomi"' : '"Spesifikasi minimum"')
  }
  await page.goto(`${apex}/`)
  // Supervisor pre-review: the bento is a horizontal scroll-snap track (next card peeking) that never scrolls the page,
  // takes keyboard focus, and brings `/` to ~7,800 px at 390 (was 10,499 on main).
  const bento = page.locator("[data-bento]")
  const t = await bento.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, snap: getComputedStyle(el).scrollSnapType, first: el.firstElementChild!.getBoundingClientRect().width }))
  expect(t.sw).toBeGreaterThan(t.cw)
  expect(t.snap).toBe("x mandatory")
  expect(t.first).toBeLessThan(t.cw)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await bento.focus()
  await expect(bento).toBeFocused()
  await page.keyboard.press("ArrowRight")
  await expect.poll(() => bento.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(8_000)
  expect(await page.locator("figure.shot img").first().getAttribute("loading")).toBeNull()
  const lefts = await page.locator(".street li").evaluateAll((els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().left)))])
  expect(lefts).toHaveLength(2)
  await page.goto(`${apex}/simulasi-kasir`)
  await expect(page.getByRole("link", { name: "Daftar Gerai Sekarang" })).toHaveCount(0)
  await expect(page.locator("main").getByRole("link", { name: "Lihat Semua Fitur" })).toHaveCount(1)
})

// /panduan (visual 09 §7): TOC navigation, search & role filter, native <dialog> lightbox, 40 screenshots loaded
// without broken images, zoom links match the active viewport source (-hp.webp at <= 700px, desktop .webp above),
// and zero horizontal overflow.
test("Brand /panduan: daftar isi, cari & filter peran, lightbox, gambar termuat", async ({ page }, info) => {
  const apex = APP.replace("app.", "")
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()) })
  await page.goto(`${apex}/panduan`)
  await expect(page.locator("section.guide")).toHaveCount(18)
  await expect(page.locator("figure.gshot")).toHaveCount(40)
  // Zoom href matches the displayed picture source on phone vs desktop.
  const firstLink = page.locator("figure.gshot a").first()
  const firstHref = await firstLink.getAttribute("href")
  if (info.project.name === "phone-390") expect(firstHref).toMatch(/-hp\.webp$/)
  else expect(firstHref).toMatch(/(?<!-hp)\.webp$/)
  // Clicking a screenshot opens the in-page lightbox <dialog>; Escape closes it and returns focus.
  await firstLink.click()
  const lightbox = page.locator("#glight")
  await expect(lightbox).toBeVisible()
  await expect(page.locator("#glight-img")).toHaveAttribute("src", firstHref!)
  await page.keyboard.press("Escape")
  await expect(lightbox).toBeHidden()
  await expect(firstLink).toBeFocused()
  // Role filter & instant search hide non-matching guides and sync the TOC, then reset cleanly.
  await page.getByRole("button", { name: "Pelanggan", exact: true }).click()
  await expect(page.locator("section.guide:not(.hidden)")).toHaveCount(1)
  await expect(page.locator(".gtoc li[data-toc-id]:not(.hidden)")).toHaveCount(1)
  await page.getByRole("button", { name: /^Semua/ }).click()
  await expect(page.locator("section.guide:not(.hidden)")).toHaveCount(18)
  await page.getByLabel("Cari topik panduan").fill("tidak-akan-pernah-ada-xyz")
  await expect(page.locator("#panduan-empty")).toBeVisible()
  await page.getByRole("button", { name: "Tampilkan semua panduan" }).click()
  await expect(page.locator("section.guide:not(.hidden)")).toHaveCount(18)
  // Clicking a TOC link scrolls that guide into view and highlights it.
  await page.locator('.gtoc a[href="#kirim"]').click()
  await expect(page).toHaveURL(/#kirim$/)
  await expect(page.locator("#kirim-title")).toBeInViewport()
  await expect(page.locator('.gtoc a[href="#kirim"]')).toHaveAttribute("aria-current", "location")
  // Scroll through to load lazy screenshots and verify none is broken.
  await page.evaluate(async () => {
    for (const img of document.querySelectorAll("figure.gshot img")) {
      img.scrollIntoView({ behavior: "instant", block: "center" })
      await new Promise((r) => setTimeout(r, 25))
    }
  })
  await expect.poll(
    () => page.locator("figure.gshot img").evaluateAll((els) => els.filter((i) => !((i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)).length),
    { timeout: 15_000 },
  ).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  expect(errors).toEqual([])
})

