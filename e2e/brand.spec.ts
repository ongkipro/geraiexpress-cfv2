import { expect, test } from "./fixtures"
import { APP, isPhone } from "./helpers"

// TASK-877: the hero follows the clock in Jakarta. Every test starts at 07.00 WIB, before the shop opens, unless it sets its own time.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T07:00:00+07:00"))
})

test("hero: jam WIB 24 jam, suasana dan loket ikut jam, pilihan pengunjung menang", async ({ page }) => {
  const apex = APP.replace("app.", "")
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  const hero = page.locator(".hero")
  const at = async (time: string, day: string, line: string) => {
    await page.clock.setFixedTime(new Date(time))
    await page.goto(`${apex}/`)
    await expect(hero, time).toHaveAttribute("data-day", day)
    await expect(page.locator(`.hero [data-d="${day}"]`)).toHaveAttribute("aria-pressed", "true")
    await expect(page.locator("#h-now")).toHaveText(line)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  }
  // The browser's own zone does not matter: 17.30 UTC is half past midnight in Jakarta, already the next year.
  await at("2026-12-31T17:30:00Z", "malam", "Selamat malam. Jumat, 1 Jan 2027, 00.30 WIB")
  await at("2026-12-31T04:59:00+07:00", "malam", "Selamat malam. Kamis, 31 Des 2026, 04.59 WIB")
  await at("2026-12-31T11:00:00+07:00", "siang", "Selamat siang. Kamis, 31 Des 2026, 11.00 WIB")
  await at("2026-12-31T17:59:00+07:00", "sore", "Selamat sore. Kamis, 31 Des 2026, 17.59 WIB")
  await at("2026-12-31T07:59:00+07:00", "pagi", "Selamat pagi. Kamis, 31 Des 2026, 07.59 WIB")
  await expect(page.locator('.hero [data-act="pagi"]')).toHaveText("Buka loket")
  await at("2026-12-31T08:00:00+07:00", "pagi", "Selamat pagi. Kamis, 31 Des 2026, 08.00 WIB")
  await expect(hero).toHaveAttribute("data-open", "1")
  await page.locator('.hero [data-d="malam"]').click()
  await expect(hero).toHaveAttribute("data-day", "malam")
  expect(errors).toEqual([])
})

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
  await expect(page.locator("#struk")).toContainText("J&T Express EZ")
  await expect(page.locator("#struk")).toContainText("Ongkos Kirim")
  await page.goto(`${apex}/`)
  await expect(page.getByRole("link", { name: "Daftar Gerai" }).first()).toHaveAttribute("href", `${APP}/daftar`)
  const cookies = await page.context().cookies(apex)
  expect(cookies).toEqual([])
})

// SITE-08: one COD amount on receipt and label; cargo from 5 kg Non-COD only, at the four couriers that have it.
test("Brand simulasi: contoh transaksi, nama toko, dan kertas 100/58 mm dari pencetak asli (DEC-377)", async ({ page }) => {
  await page.goto(`${APP.replace("app.", "")}/simulasi-kasir`)
  const label = page.locator("#lbl")
  const svg = async () => decodeURIComponent((await label.getAttribute("src"))!)
  await expect(label).toHaveAttribute("alt", /JP9841205531/)
  await page.locator("#toko").fill("Warung Sari")
  await page.getByRole("button", { name: "Kerudung COD" }).click()
  await expect(page.locator("#kota-val")).toContainText("Gubeng")
  await expect(label).toHaveAttribute("alt", /004871530926, COD Rp 166\.500/)
  for (const t of ["Warung Sari", "KEC. GUBENG, KOTA SURABAYA", "Jawa Timur 60281", "COD Rp 166.500", "0048 7153 0926", "BUKTI KIRIM"]) expect(await svg()).toContain(t)
  expect(await label.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  await expect(label).toBeInViewport()
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/simulasi-${page.viewportSize()!.width}.png` })
  await page.getByRole("button", { name: "Struk 58 mm" }).click()
  await expect(label).toBeHidden()
  await expect(page.locator("#struk")).toBeVisible()
  await expect(page.locator("#struk")).toContainText("WARUNG SARI")
  expect(await page.locator("#struk").evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
})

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
  const amount = /Ditagih ke Penerima\s+(Rp [\d.]+)/.exec((await page.locator("#struk").textContent())!)![1]!
  await expect(page.locator("#lbl")).toHaveAttribute("alt", new RegExp(`COD ${amount.replace(/\./g, "\\.")}`))
  await expect(page.getByText("Belum termasuk biaya COD.")).toBeVisible()
  await page.getByLabel("Berat (gram)").fill("12000")
  await expect(rates).not.toContainText("Cargo")
  await expect(rates).toContainText("J&T Express · EZ")
  await pickCod(/^Non-COD/)
  await expect(rates).not.toContainText(/J&T|Lion/)
  for (const name of ["JNE Cargo", "SiCepat Cargo", "SAP Cargo", "iDexpress Cargo"]) await expect(rates).toContainText(name)
  await expect(page.locator("#struk")).toContainText("SAP")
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
  if (page.viewportSize()!.width >= 960) expect((await name.boundingBox())!.height).toBeGreaterThanOrEqual(50)
  // TASK-874: the outer .h-field carries the calm bottom edge & focus ring; inner input stays borderless across all 4 days.
  await name.focus()
  await expect(name).toHaveCSS("border-top-width", "0px")
  for (const day of ["pagi", "siang", "sore", "malam"] as const) {
    if (day !== "pagi") await page.getByRole("button", { name: new RegExp(`^${day}`, "i") }).click()
    await name.focus()
    expect(await name.evaluate((el) => getComputedStyle(el).borderTopWidth), day).toBe("0px")
    expect(await page.locator(".h-field").evaluate((el) => getComputedStyle(el).boxShadow), day).not.toBe("none")
  }
  await page.getByRole("button", { name: /^Pagi/ }).click()
  await name.focus()
  // What is typed stands on the sign and in the readable address at once.
  await name.fill("Warung Maju")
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
  for (const [part, words] of [["Siang", "JNE ke Tebet"], ["Sore", "Kurir menjemput"], ["Malam", "catatan Mengantar"]] as const) {
    const b = page.getByRole("button", { name: new RegExp(`^${part}`) })
    await b.click()
    await expect(b).toHaveAttribute("aria-pressed", "true")
    await expect(page.locator(".hero")).toHaveAttribute("data-day", part.toLowerCase())
    await expect(page.locator(".hd p").filter({ hasText: words })).toBeVisible()
  }
  const logos = page.locator('img[src^="/couriers/"]')
  await page.locator(".partners").scrollIntoViewIfNeeded()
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
  for (const words of ["Cukup HP atau laptop", "JNE ke Tebet", "Kurir menjemput", "catatan Mengantar"]) {
    await expect(np.locator(".hd p").filter({ hasText: words })).toBeVisible()
  }
  await expect(np.locator("#h-list li")).toHaveCount(4)
  await expect(np.locator(".hd-go").first()).toBeHidden()
  await expect(np.locator("#h-wt")).toBeHidden()
  // The example is answered by the server; every step of the day at the counter is a plain list with its sentence.
  await expect(np.locator("#h-picked")).toContainText("Rp 2.625")
  await expect(np.locator("[data-flow] .fl-say")).toHaveCount(4)
  for (const p of await np.locator("[data-flow] .fl-say").all()) await expect(p).toBeVisible()
  await expect(np.locator(".fl-next")).toBeHidden()
  await np.locator("#h-name").fill("Warung Sari")
  await np.getByRole("button", { name: "Daftarkan gerai ini" }).click()
  await expect(np).toHaveURL(/\/daftar\?nama=Warung(\+|%20)Sari$/)
  await nojs.close()
  const still = await browser.newContext({ reducedMotion: "reduce" })
  const sp = await still.newPage()
  await sp.clock.setFixedTime(new Date("2026-12-31T07:00:00+07:00"))
  await sp.goto(`${APP.replace("app.", "")}/`)
  expect(await sp.locator(".shut").evaluate((el) => [getComputedStyle(el).animationName, new DOMMatrix(getComputedStyle(el).transform).m42])).toEqual(["none", -410])
  await expect(sp.locator('[data-act="pagi"]')).toHaveText("Lanjut") // already open, so the button leads on
  await still.close()
})

test("Brand hero interaktif: satu tombol dari buka loket sampai cocokkan kas", async ({ page }, info) => {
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
    // The whole picture and the step being worked fit in one view (DEC-343: the picture takes the height that is left).
    expect(sign.y).toBeGreaterThanOrEqual(0)
    expect(work.y + work.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  }
  // DEC-344: one button per part of the day. It does the work, then leads on; the last one starts the day again.
  const go = page.locator(".hd-go:visible")
  await expect(hero).toHaveAttribute("data-open", "0")
  await expect(go).toHaveCount(1)
  await expect(go).toHaveText("Buka loket")
  expect((await go.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await go.click()
  await expect(hero).toHaveAttribute("data-open", "1")
  await expect(live).toContainText("Loket buka")
  await expect.poll(() => page.locator(".shut").evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m42))).toBe(-410)
  await expect(go).toHaveText("Lanjut")

  // The keyboard stays on the button through the whole day.
  await go.focus()
  await page.keyboard.press("Enter")
  await expect(hero).toHaveAttribute("data-day", "siang")
  await expect(go).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(hero).toHaveAttribute("data-printed", "1")
  await expect(page.locator("#hd-siang")).toHaveText("Label tercetak, tinggal tempel.")
  await page.keyboard.press("Enter")
  await expect(go).toHaveText("Pindai paket")
  await page.keyboard.press("Enter")
  await expect(hero).toHaveAttribute("data-sore-ok", "1")
  await expect(page.locator("#hd-sore")).toHaveText("Cocok dengan JNE, masuk Surat Jalan.")
  await page.keyboard.press("Enter")
  await expect(go).toHaveText("Cocokkan kas")
  await page.keyboard.press("Enter")
  // The COD row is never shown as settled: it waits for Mengantar.
  await expect(page.locator("#hd-malam")).toContainText("Paket COD menunggu Mengantar")
  await expect(page.locator("#h-rk-sum")).toHaveText("1 cocok · 1 menunggu")
  await expect(go).toHaveText("Ulangi")
  await go.click()
  await expect(hero).toHaveAttribute("data-day", "pagi")
  await expect(hero).toHaveAttribute("data-open", "0")
  await expect(go).toHaveText("Buka loket")
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  // Any order: straight to Sore, the shutter is open there without Pagi.
  await page.getByRole("button", { name: /^Sore/ }).click()
  await expect(hero).toHaveAttribute("data-day", "sore")
  await expect.poll(() => page.locator(".shut").evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m42))).toBe(-410)
})

test("Brand estimasi interaktif: berat, tujuan, pilih kurir, langkah kasir, dan sinkron dengan hero", async ({ page }, info) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/`)
  await page.locator("#h-name").fill("Melati Express")
  await expect(page.locator("#e-host")).toHaveText("melatiexpress.geraimitra.com")

  const est = page.locator("#ringkasan")
  await est.scrollIntoViewIfNeeded()
  const w2 = page.locator('[data-hw="2"]')
  if (isPhone(info)) expect((await w2.boundingBox())!.height).toBeGreaterThanOrEqual(44)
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
  await expect(picked).toContainText("Rp 24.000")
  await expect(picked).toContainText("Untung toko sampai")
  await expect(picked).toContainText("Rp 6.000") // 25% of the public price, always worded as "sampai"
  await expect(page.locator("#h-lbl-kurir")).toHaveText("JNE")

  // Switch to Kargo -> 12 kg & 20 kg chips appear and update total.
  await page.locator("#h-car").click()
  await expect(page.locator("#h-qmeta")).toContainText("Tebet · Kargo 12 kg")
  await page.locator('[data-hw="20"]').click()
  await expect(page.locator("#h-qmeta")).toContainText("Tebet · Kargo 20 kg")

  // The parcel labelled in the hero (JNE, Tebet, 1 kg) shows the same destination, weight and price here.
  await page.click('#h-city')
  await page.keyboard.press("Home")
  await page.keyboard.press("Enter")
  await page.locator('.hd>button[data-d="siang"]').click()
  await page.locator('[data-act="siang"]').click()
  await expect(page.locator("#h-qmeta")).toContainText("Tebet · Reguler 1 kg")
  await expect(page.locator("#h-city-val")).toContainText("Tebet")
  await expect(page.locator("#h-picked")).toContainText("Rp 12.000")

  // At 360 px the name card keeps its margin on both sides.
  await page.setViewportSize({ width: 360, height: 740 })
  const card = (await page.locator(".h-form").boundingBox())!
  expect(card.x).toBeGreaterThanOrEqual(12)
  expect(card.x + card.width).toBeLessThanOrEqual(348)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

// DEC-247 Borderless White-Gallery: every page with zero console/page/CSP errors and zero horizontal overflow on every
// viewport project; the product screenshot loads.
const BRAND_PAGES = ["/", "/fitur", "/ekspedisi", "/cara-kerja", "/biaya-dan-paket", "/simulasi-kasir", "/jenis-usaha", "/panduan", "/tanya-jawab", "/status", "/pembaruan", "/tentang-kami", "/hubungi-kami", "/ketentuan", "/privasi"]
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
  await page.goto(`${apex}/fitur`)
  // TASK-914: four moments of one parcel, switched with native radio controls (no dashboard screenshots).
  for (const [name, id] of [["Cek Ongkir", "ongkir"], ["Bayar", "bayar"], ["Resi", "resi"], ["Tutup Kas", "kas"]] as const) {
    await page.getByRole("radio", { name, exact: true }).check()
    const pane = page.locator(`.fsim-pane[data-tahap="${id}"]`)
    await expect(pane).toBeVisible()
    await expect(pane.locator("svg[role='img']")).toBeVisible()
  }
  expect(errors).toEqual([])
})

// TASK-914: /fitur Tampilan Aplikasi simulation — keyboard radio switch, zero layout jump, no dashboard/profit words, no overflow.
test("Brand TASK-914: simulasi /fitur pindah lewat keyboard, tanpa kata dashboard, tanpa geser dan tanpa lompatan tinggi", async ({ page }, info) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/fitur`)
  const section = page.locator('section[aria-labelledby="layar-title"]')
  const stage = section.locator(".fsim-stage")
  await section.scrollIntoViewIfNeeded()

  // No dashboard/profit words anywhere inside the simulation section.
  const allText = (await section.evaluate((el) => el.textContent ?? "")).toLowerCase()
  for (const banned of ["laba", "modal", "selisih tarif", "saldo mengantar", "diskon"]) {
    expect(allText, banned).not.toContain(banned)
  }

  // Touch targets >= 44 px on every radio label and the /simulasi-kasir link.
  for (const label of await section.locator(".fsim label").all()) {
    const box = (await label.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  const simLink = section.getByRole("link", { name: /Coba Simulasi Kasir/ })
  await expect(simLink).toHaveAttribute("href", "/simulasi-kasir")
  expect((await simLink.boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // Keyboard switching across all four moments with zero layout jump and zero horizontal overflow.
  const baseHeight = (await stage.boundingBox())!.height
  const firstRadio = section.getByRole("radio", { name: "Cek Ongkir", exact: true })
  await firstRadio.focus()
  await expect(firstRadio).toBeChecked()

  const order = [
    ["Cek Ongkir", "ongkir", "Bandingkan Tarif"],
    ["Bayar", "bayar", "Terima Pembayaran"],
    ["Resi", "resi", "Cetak Label"],
    ["Tutup Kas", "kas", "Cocokkan Kas"],
  ] as const
  for (let i = 0; i < order.length; i++) {
    const [tab, id, heading] = order[i]!
    if (i > 0) await page.keyboard.press("ArrowRight")
    await expect(section.getByRole("radio", { name: tab, exact: true })).toBeChecked()
    const pane = section.locator(`.fsim-pane[data-tahap="${id}"]`)
    await expect(pane).toBeVisible()
    await expect(pane.locator("h3")).toHaveText(heading)
    const pic = pane.locator("svg[role='img']")
    await expect(pic).toBeVisible()
    const picBox = (await pic.boundingBox())!
    expect(picBox.width).toBeGreaterThan(180)
    expect(picBox.height).toBeGreaterThan(180)
    expect(Math.abs((await stage.boundingBox())!.height - baseHeight), tab).toBeLessThanOrEqual(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), tab).toBe(0)
  }
  // Moment 3 uses the real TASK-913 label renderer.
  await expect(section.locator('[data-tahap="resi"]')).toContainText("CGK2 5008 1942 10")

  // Extra width guard: 360 px narrow phone and 1440 px wide desktop never overflow or jump.
  if (info.project.name === "desktop-1280") {
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      const h0 = (await stage.boundingBox())!.height
      for (const [tab] of order) {
        await section.getByRole("radio", { name: tab, exact: true }).check()
        expect(Math.abs((await stage.boundingBox())!.height - h0), `${width} ${tab}`).toBeLessThanOrEqual(1)
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width} ${tab}`).toBe(0)
      }
    }
  }
})

// DEC-399: a phone header is logo, Daftar and menu; Masuk waits in the menu. The menu opens a screen-aligned card (inert toggles, focus moves in),
// closes on Escape (focus back on the button), on an outside tap and on a menu link.
test("Brand DEC-247: menu ponsel [Daftar] [Menu] buka, Escape, klik luar, fokus", async ({ page }, info) => {
  test.skip(info.project.name === "desktop-1280", "the phone menu exists below 1100 px")
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/fitur`)
  const btn = page.locator("#mnav-btn")
  const cta = page.locator(".hdr .hact .cta")
  const menu = page.locator("#mnav")
  await expect(page.locator(".dnav")).toBeHidden()
  await expect(cta).toHaveAttribute("href", `${APP}/daftar`)
  await expect(page.locator(".hdr a:visible")).toHaveCount(isPhone(info) ? 2 : 3)
  for (const b of [cta, btn]) {
    const box = (await b.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  expect((await cta.boundingBox())!.x).toBeLessThan((await btn.boundingBox())!.x)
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
  await expect(menu.locator("li a")).toHaveText(["Fitur", "Ekspedisi", "Biaya & Paket", "Simulasi Kasir", "Cek Ongkir", "Panduan Pakai"])
  await expect(menu.getByRole("link", { name: "Daftar Gerai", exact: true })).toHaveAttribute("href", `${APP}/daftar`)
  await expect(menu.getByRole("link", { name: "Masuk", exact: true })).toHaveAttribute("href", `${APP}/masuk`)
  const vw = page.viewportSize()!.width
  await expect.poll(async () => (await menu.boundingBox())!.y).toBeGreaterThan(40)
  const card = (await menu.boundingBox())!
  expect(card.x).toBeGreaterThanOrEqual(7) // in line with the header card (DEC-398)
  expect(card.x + card.width).toBeLessThanOrEqual(vw - 7)
  expect(card.width).toBeLessThanOrEqual(440)
  for (const more of ["Jenis Usaha", "Panduan Pakai", "Tanya Jawab", "Tentang Kami", "Hubungi Kami"]) expect((await menu.getByRole("link", { name: more, exact: true }).boundingBox())!.height, more).toBeGreaterThanOrEqual(44)
  // The whole menu shows at once on a small iPhone, without scrolling inside it.
  await page.setViewportSize({ width: vw, height: 664 })
  expect(await menu.evaluate((m) => m.scrollHeight - m.clientHeight)).toBeLessThanOrEqual(0)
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

// DEC-247: desktop header at 1440 px is a 3-column grid with the nav centred; hover and the current page have a line that draws in (DEC-401).
test("Brand DEC-247: header desktop 1440 tiga kolom, nav di tengah", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "one desktop project")
  await page.setViewportSize({ width: 1440, height: 900 })
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/ekspedisi`)
  const nav = page.locator(".dnav")
  await expect(nav).toBeVisible()
  await expect(page.locator("#mnav-btn")).toBeHidden()
  await expect(page.locator(".hdr .login-lk")).toBeVisible()
  await expect(page.locator(".hdr .hact .cta")).toHaveText("Daftar Gerai")
  await expect(nav.getByRole("link")).toHaveText(["Fitur", "Ekspedisi", "Biaya & Paket", "Simulasi Kasir", "Cek Ongkir"])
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
  const line = (a: Element) => [getComputedStyle(a, "::after").transform, getComputedStyle(a, "::after").height]
  const drawn = (v: string) => v === "none" || v === "matrix(1, 0, 0, 1, 0, 0)"
  expect(drawn((await link.evaluate(line))[0]!)).toBe(true)
  expect((await link.evaluate(line))[1]).toBe("2px")
  expect(drawn((await nav.getByRole("link", { name: "Ekspedisi" }).evaluate(line))[0]!), "current page").toBe(true)
  await page.mouse.move(300, 700)
  await expect.poll(async () => (await link.evaluate(line))[0]).toBe("matrix(0, 0, 0, 1, 0, 0)")
  // Same header geometry on the home .
  await page.goto(`${apex}/`)
  const home = (await page.locator(".dnav").boundingBox())!
  expect(Math.round(home.x)).toBe(Math.round(n.x))
  expect(Math.round(home.y)).toBe(Math.round(n.y))
})

// DEC-247: the asymmetric pricing — choosing a tier radio swaps the readout and its CTA.
test("Brand DEC-342: biaya, geser jumlah paket dengan keyboard, dua cara bermitra", async ({ page }) => {
  await page.goto(`${APP.replace("app.", "")}/biaya-dan-paket`)
  const profit = page.locator("[data-profit]")
  await expect(profit.locator("[data-out-mo]")).toHaveText("s.d. Rp 4.500.000")
  const slider = page.getByRole("slider", { name: /paket sehari/ })
  expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await slider.focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight")
  await expect(profit.locator("[data-out-vol]")).toHaveText("50")
  await expect(profit.locator("[data-out-day]")).toHaveText("s.d. Rp 250.000")
  await expect(profit.locator("[data-out-mo]")).toHaveText("s.d. Rp 7.500.000")
  await expect(profit.locator(".pile .on")).toHaveCount(10)
  const duo = page.locator(".duo > div")
  await expect(duo).toHaveCount(2)
  await expect(duo.nth(0).getByRole("link", { name: "Daftar Gerai" })).toHaveAttribute("href", `${APP}/daftar`)
  await expect(duo.nth(1).getByRole("link", { name: "Tanya harga domain" })).toHaveAttribute("href", "/hubungi-kami")
  await page.getByText("Dibanding cara lain membuka loket").click()
  await expect(page.locator("table.cmp")).toBeVisible()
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
// DEC-343: the header stands in the sky of the hero, and the hero is one small viewport high (svh, so browser bars and
// in-app browsers never cover its end).
test("Brand DEC-343: header menyatu dengan hero, hero setinggi layar di semua ukuran", async ({ page }) => {
  await page.goto(`${APP.replace("app.", "")}/`)
  const hdr = page.locator(".hdr")
  const card = () => hdr.evaluate((h) => { const s = getComputedStyle(h.querySelector(".top")!, "::before"); return `${s.opacity} ${s.backgroundColor}` })
  const bar = () => page.locator('meta[name="theme-color"]').getAttribute("content")
  await expect.poll(card).toBe("0 rgba(255, 255, 255, 0.88)")
  await page.locator('.hero [data-d="malam"]').click()
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
  await expect.poll(bar).toBe("#08123d")
  await expect(page.locator(".hdr .brand-by")).toHaveCSS("color", "rgb(255, 255, 255)")
  await page.evaluate(() => scrollTo({ top: 600, behavior: "instant" }))
  await expect.poll(card).toBe("1 rgba(255, 255, 255, 0.88)") // DEC-398: lifted off as a card
  await expect.poll(bar).toBe("#ffffff")
  await expect(page.locator(".hdr .brand-by")).not.toHaveCSS("color", "rgb(255, 255, 255)")

  // TASK-899: the logo is large at the top and small, alone and centred in the floating card; nothing beside it moves.
  const logo = () => page.evaluate(() => { const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(); const w = r(".hdr .wm"), t = r(".hdr .top"), a = r(".hdr .hact"); return { h: w.height, off: Math.abs(w.top + w.height / 2 - (t.top + t.height / 2)), room: a.left - w.right, right: a.right, tap: r(".hdr .brand").height, by: Number(getComputedStyle(document.querySelector(".hdr .brand-by")!).opacity) } })
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
    await expect.poll(async () => (await logo()).by, `${width}`).toBe(1)
    await page.waitForFunction(() => document.querySelector(".hdr")!.getAnimations({ subtree: true }).every((x) => !(x instanceof CSSTransition)))
    const big = await logo()
    await page.screenshot({ path: test.info().outputPath(`logo-${width}-atas.png`), clip: { x: 0, y: 0, width, height: 120 } })
    await page.evaluate(() => scrollTo({ top: 600, behavior: "instant" }))
    await expect.poll(async () => (await logo()).by, `${width}`).toBe(0)
    await page.waitForFunction(() => document.querySelector(".hdr")!.getAnimations({ subtree: true }).every((x) => !(x instanceof CSSTransition)))
    const small = await logo()
    await page.screenshot({ path: test.info().outputPath(`logo-${width}-melayang.png`), clip: { x: 0, y: 0, width, height: 120 } })
    expect(small.h, `${width}`).toBeLessThan(big.h * 0.82)
    expect(small.off, `${width}`).toBeLessThanOrEqual(1.5)
    expect(big.room, `${width}`).toBeGreaterThanOrEqual(8)
    expect(small.right, `${width}`).toBe(big.right)
    expect(small.tap, `${width}`).toBeGreaterThanOrEqual(44)
  }

  // 390x664 is what Safari leaves visible on a 390x844 iPhone, 360x640 a small Android; 844x340 is a phone on its side.
  for (const [width, height] of [[360, 640], [390, 664], [390, 844], [430, 932], [768, 954], [844, 340], [1280, 720], [1920, 1000]] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`${APP.replace("app.", "")}/`)
    const at = `${width}x${height}`
    const m = await page.evaluate(() => ({ hero: document.querySelector(".hero")!.getBoundingClientRect().height, cta: document.querySelector(".h-form .cta")!.getBoundingClientRect().bottom, ox: document.documentElement.scrollWidth - document.documentElement.clientWidth }))
    expect(m.hero, at).toBeGreaterThanOrEqual(height - 1)
    expect(m.cta, at).toBeLessThanOrEqual(height)
    expect(m.ox, at).toBe(0)
    if (width < 641) {
      // The last line stays on the first screen in every part of the day: any of them can be the one that opens.
      for (const d of ["siang", "sore", "malam", "pagi"]) {
        await page.locator(`.hero [data-d="${d}"]`).click()
        expect(await page.evaluate(() => document.querySelector(".h-note")!.getBoundingClientRect().bottom + scrollY), `${at} ${d}`).toBeLessThanOrEqual(height)
      }
    }
    if (width < 641 && height >= 664) {
      // The words neither stick to the header nor leave a hole above the gerai.
      const g = await page.evaluate(() => { const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(); return { top: r("#h-now").top - r(".hdr").bottom, gap: r(".gerai").top - r(".h-copy h1 + p").bottom } })
      expect(g.top, at).toBeGreaterThanOrEqual(23)
      expect(g.gap, at).toBeLessThanOrEqual(g.top)
    }
  }
})

// DEC-342: the step block shared by the home, /fitur and /cara-kerja, and the people behind the counter.
test("Brand DEC-342: langkah di loket berganti gambar, paket berpindah tangan, bisa lewat keyboard dan tautan", async ({ page, browser }, info) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/`)
  const flow = page.locator("[data-flow]").first()
  await flow.scrollIntoViewIfNeeded()
  const p = flow.locator('[data-tk="p"]')
  const k = flow.locator('[data-tk="k"]')
  await expect(p.locator("svg")).toHaveCount(1)
  await expect(k.locator("svg")).toHaveCount(1)
  await expect(k).toHaveClass(/tk-off/)
  const step = flow.locator("[data-step]")
  if (isPhone(info)) for (const b of await step.all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(flow.locator(".fl-say:visible")).toHaveCount(1)
  await step.nth(2).focus()
  await page.keyboard.press("Enter")
  await expect(step.nth(2)).toHaveAttribute("aria-pressed", "true")
  await expect(flow.locator(".fl-say:visible")).toContainText("Kurir datang menjemput")
  await expect(k).not.toHaveClass(/tk-off/)
  // One parcel: it leaves the shopkeeper and stands with the courier.
  const shows = (who: typeof p, c: string) => who.locator(`g[id="gx-${c}-prop-parcel"]`).evaluate((g) => (g as SVGElement).style.display !== "none")
  await expect.poll(() => shows(k, "k")).toBe(true)
  expect(await shows(p, "p")).toBe(false)
  const next = flow.getByRole("button", { name: "Lanjut" })
  await next.click()
  await expect(flow.locator(".fl-say:visible")).toContainText("dicocokkan per resi")
  await flow.getByRole("button", { name: "Ulangi" }).click()
  await expect(step.first()).toHaveAttribute("aria-pressed", "true")
  const broken = await page.locator('img[src^="/toko"], img[src^="/benda"]').evaluateAll((els) => Promise.all(els.map(async (el) => { const i = el as HTMLImageElement; i.loading = "eager"; await i.decode().catch(() => undefined); return i.naturalWidth > 0 ? "" : i.src })))
  expect(broken.filter(Boolean)).toEqual([])

  // The old anchors open their step.
  for (const [path, id, words] of [["/fitur", "retur", "Kode Ambil"], ["/cara-kerja", "langkah-4", "tempel label"]] as const) {
    await page.goto(`${apex}${path}#${id}`)
    await expect(page.locator(`#${id}`)).toHaveAttribute("aria-pressed", "true")
    await expect(page.locator(".fl-say:visible")).toContainText(words)
    await expect(page.locator(`#${id}`)).toBeInViewport()
  }
  await page.goto(`${apex}/ekspedisi`)
  await page.getByRole("button", { name: "Barang berat" }).click()
  await expect(page.locator("[data-kurir-say]")).toHaveText("Kargo mulai 5 kg, Non-COD.")
  await expect(page.locator(".klogo .off")).toHaveCount(5)
  await page.goto(`${apex}/tentang-kami`)
  await page.getByRole("button", { name: "Mengantar" }).click()
  await expect(page.locator(".tb-pane:visible")).toContainText("Memegang saldo kiriman")

  const still = await browser.newContext({ reducedMotion: "reduce", viewport: page.viewportSize()! })
  const sp = await still.newPage()
  await sp.clock.setFixedTime(new Date("2026-12-31T07:00:00+07:00"))
  await sp.goto(`${apex}/`)
  const sf = sp.locator("[data-flow]").first()
  await sf.scrollIntoViewIfNeeded()
  await expect(sf.locator('[data-tk="k"] svg')).toHaveCount(1)
  await sf.locator("[data-step]").nth(2).click()
  await expect(sf.locator('[data-tk="k"]')).toHaveAttribute("data-pose", "receive", { timeout: 500 })
  expect(await sf.locator('[data-tk="p"] g[id="gx-p-head"]').evaluate((g) => getComputedStyle(g).transitionDuration)).toBe("0s")
  await still.close()
})

test("Brand DEC-342: beranda memuat harga, tiga pertanyaan tertutup, dan penutup", async ({ page }) => {
  await page.goto(`${APP.replace("app.", "")}/`)
  await expect(page.getByRole("heading", { name: "Mulai Rp 0" })).toBeAttached()
  await expect(page.getByRole("link", { name: "Lihat biaya" })).toHaveAttribute("href", "/biaya-dan-paket")
  const faq = page.locator('section[aria-labelledby="faq-title"] details')
  await expect(faq).toHaveCount(3)
  const second = faq.nth(1)
  await expect(faq.first()).not.toHaveAttribute("open", "") // DEC-249: the home FAQ starts closed
  await second.locator("summary").click()
  await expect(second).toHaveAttribute("open", "")
  await expect(page.locator(".closing .row a")).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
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
  // TASK-874: text field and custom dropdown buttons share exact height and corner radius.
  const fieldMetrics = await Promise.all(["#toko", "#berat", "#kota-btn", "#cod-btn", "#pack-btn", "#bayar-btn"].map((sel) => page.locator(sel).evaluate((el, s) => {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return { sel: s, h: Math.round(r.height), r: cs.borderTopLeftRadius }
  }, sel)))
  const baseField = fieldMetrics[0]!
  for (const fm of fieldMetrics.slice(1)) {
    expect(Math.abs(fm.h - baseField.h), `${fm.sel} height ${fm.h} vs #toko ${baseField.h}`).toBeLessThanOrEqual(1)
    expect(fm.r, `${fm.sel} radius`).toBe(baseField.r)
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
  await expect(page.locator("#struk")).toContainText("MEDAN KOTA, KOTA MEDAN")
  await expect(page.locator("#struk")).toContainText(/Packing\s+Rp 3\.000/)
  await expect(page.locator("#struk")).toContainText("LUNAS - QRIS GERAI")
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})

// DEC-247B Part 1: /cara-kerja jump strip and pipeline (pulse only while on screen; still under reduced motion);
// /tanya-jawab pill index; the phone footer puts its two link columns side by side.
test("Brand DEC-247B: halaman dalam (indeks FAQ, footer 2 kolom, tanpa geser)", async ({ page }, info) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/tanya-jawab`)
  // Four equal tiles with a one-line name, below the heading and not squeezed beside the person.
  const tiles = await page.locator(".faq-index a").evaluateAll((els) => els.map((el) => [Math.round(el.getBoundingClientRect().width), Math.round(el.querySelector("b")!.getBoundingClientRect().height)]))
  expect(tiles).toHaveLength(4)
  expect(new Set(tiles.map(String)).size).toBe(1)
  expect(tiles[0]![1]).toBeLessThan(24)
  await page.locator('.faq-index a[href="#perangkat-cetak"]').click()
  await expect(page.locator("#perangkat-cetak-title")).toBeInViewport()

  const cols = await page.locator("footer .fcol").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
  if (info.project.name !== "desktop-1280") expect(cols[0]).toBe(cols[1])
  if (process.env.GX_SHOTS) await page.locator("footer.ftr").screenshot({ path: `${process.env.GX_SHOTS}/kaki-${page.viewportSize()!.width}.png` })
  const links = await page.locator("#peta-situs a").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
  for (const h of links) expect(h).toBeGreaterThanOrEqual(24)
  for (const p of ["/fitur", "/cara-kerja", "/tanya-jawab", "/hubungi-kami", "/ekspedisi", "/simulasi-kasir"]) {
    await page.goto(`${apex}${p}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), p).toBeLessThanOrEqual(0)
    await expect(page.locator(".phead .lead"), p).toBeVisible()
  }
})

// DEC-249 + 2026-12-26 addendum: slim home (<= 4,400px at 1440), balanced static courier logos (5+4 below 1024px,
// 1 row of 9 at >= 1024px, no clipping or horizontal scroll across 320–1440).
test("Brand DEC-249: beranda ramping, logo ekspedisi 1/2 baris rapi", async ({ page, browser }, info) => {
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
    // DEC-342: <= 4,400 px at 1440.
    // The partner gerai are there only while some are listed (an earlier run may have left them): three, one row.
    expect(await page.evaluate(() => document.documentElement.scrollHeight - (document.querySelector(".sec.mitra")?.getBoundingClientRect().height ?? 0))).toBeLessThanOrEqual(4400)
    expect(await page.evaluate(() => document.querySelector(".sec.mitra")?.getBoundingClientRect().height ?? 0)).toBeLessThanOrEqual(400)
  }
  await expect(page.locator(".street a")).toHaveCount(6)
  await expect(page.locator(".mq-pause")).toHaveCount(0)
  await expect(page.locator('.mq-list[aria-hidden="true"]')).toHaveCount(0)

  const widths: Array<[number, number[]]> = isPhone(info)
    ? [[320, [5, 4]], [360, [5, 4]], [390, [5, 4]]]
    : [[768, [5, 4]], [1024, [9]], [1280, [9]], [1440, [9]]]
  for (const [vw, rows] of widths) {
    await checkLogos("/", "ul.mq-list", vw, rows)
  }

  // Without JavaScript: all nine logos remain visible.
  const nojs = await browser.newContext({ javaScriptEnabled: false, viewport: isPhone(info) ? { width: 320, height: 740 } : { width: 1280, height: 800 } })
  const np = await nojs.newPage()
  await np.goto(`${apex}/`)
  await expect(np.locator(".mq-list img")).toHaveCount(9)
  for (const img of await np.locator(".mq-list img").all()) await expect(img).toBeVisible()
  expect(await np.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await nojs.close()

  expect(errors).toEqual([])
})

// DEC-250: the phone pass — stacked table cards never scroll sideways, the shops stand two to a row, and /simulasi-kasir ends in a single closing CTA.
test("Brand DEC-250: tabel bertumpuk tanpa geser di 390, toko 2 kolom, satu CTA penutup", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390", "the phone layout")
  const apex = APP.replace("app.", "")
  for (const path of ["/ekspedisi", "/cara-kerja"]) {
    await page.goto(`${apex}${path}`)
    await page.getByText(/^Rincian /).click()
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
  // DEC-342: about two thirds of the height it had (8,000 px at 390).
  expect(await page.evaluate(() => document.documentElement.scrollHeight - (document.querySelector(".sec.mitra")?.getBoundingClientRect().height ?? 0))).toBeLessThanOrEqual(5_600)
  expect(await page.evaluate(() => document.querySelector(".sec.mitra")?.getBoundingClientRect().height ?? 0)).toBeLessThanOrEqual(700)
  const lefts = await page.locator(".street li").evaluateAll((els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().left)))])
  expect(lefts).toHaveLength(2)
  await page.goto(`${apex}/simulasi-kasir`)
  await expect(page.getByRole("link", { name: "Daftar Gerai Sekarang" })).toHaveCount(0)
  await expect(page.locator("main").getByRole("link", { name: "Lihat Semua Fitur" })).toHaveCount(1)
})

// /panduan (index) and /panduan/<id> (lightweight guide pages): index has no steps/pictures, phone opens only first
// group, desktop opens all 5, synonym search works, legacy #<id> redirects cleanly, guide page shows sticky progress
// marker, WhatsApp share, print CSS, native <dialog> lightbox, prefetch on hover, <= 150 KB first image on phone.
test("Brand /panduan: indeks ringan, redirect hash lama, halaman panduan, lightbox & cetak", async ({ page, browser }, info) => {
  const apex = APP.replace("app.", "")
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()) })

  await page.goto(`${apex}/panduan`)
  await expect(page.locator("figure.gshot")).toHaveCount(0)
  await expect(page.locator("ol.gsteps")).toHaveCount(0)
  await expect(page.locator(".gpop-lk")).toHaveCount(6)
  await expect(page.locator("details.ggrp")).toHaveCount(5)
  if (isPhone(info)) {
    expect(await page.locator("details.ggrp[open]").count()).toBe(1)
    for (const a of await page.locator(".gpop-lk, .ggrp summary, .groles button").all()) {
      expect((await a.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    await expect(page.locator(".gtabs")).toBeHidden()
  } else {
    // DEC-386: the picture tiles show one group at a time.
    await expect(page.locator("details.ggrp:visible")).toHaveCount(1)
    const tile = page.getByRole("button", { name: /^Kas & pelanggan/ })
    await tile.click()
    await expect(tile).toHaveAttribute("aria-pressed", "true")
    await expect(page.locator('li[data-g-id="shift-kas"]')).toBeVisible()
    await expect(page.locator('li[data-g-id="daftar"]')).toBeHidden()
  }
  await expect(page.locator("#gscore")).toBeHidden()

  // Hover/focus prefetch attaches <link rel="prefetch"> without navigating.
  const firstGuideLink = page.locator("a.gpop-lk").first()
  const targetHref = (await firstGuideLink.getAttribute("href"))!
  await firstGuideLink.focus()
  await expect(page.locator(`head link[rel="prefetch"][href="${targetHref}"]`)).toHaveCount(1)

  // Everyday synonym search & role filter (multi-word search matches guides containing all typed words).
  await page.getByLabel("Cari pertanyaan atau topik panduan").fill("balikan")
  await expect(page.locator('li[data-g-id="retur"]')).toBeVisible()
  expect(await page.locator("li[data-g-id]:not(.hidden)").count()).toBeLessThan(10)
  await page.getByLabel("Cari pertanyaan atau topik panduan").fill("J&T")
  expect(await page.locator("li[data-g-id]:not(.hidden)").count()).toBeGreaterThan(0)
  await page.getByLabel("Cari pertanyaan atau topik panduan").fill("kurir belum datang")
  await expect(page.locator('li[data-g-id="pickup"]')).toBeVisible()
  expect(await page.locator("li[data-g-id]:not(.hidden)").count()).toBeLessThan(10)
  await page.getByLabel("Cari pertanyaan atau topik panduan").fill("")
  await page.getByRole("button", { name: "Pelanggan", exact: true }).click()
  await expect(page.locator("li[data-g-id]:not(.hidden)")).toHaveCount(1)
  await page.getByRole("button", { name: /^Semua/ }).click()
  await expect(page.locator("li[data-g-id]:not(.hidden)")).toHaveCount(32)
  await page.getByLabel("Cari pertanyaan atau topik panduan").fill("tidak-akan-pernah-ada-xyz")
  await expect(page.locator("#panduan-empty")).toBeVisible()
  await page.getByRole("button", { name: "Tampilkan semua panduan" }).click()
  await expect(page.locator("li[data-g-id]:not(.hidden)")).toHaveCount(32)

  // Sideways scroll check at 360 and current viewport.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  if (isPhone(info)) {
    await page.setViewportSize({ width: 360, height: 740 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await page.setViewportSize({ width: 390, height: 844 })
  }

  // Legacy `/panduan#<id>` redirects cleanly to `/panduan/<id>`.
  await page.goto(`${apex}/panduan#banding-berat`)
  await expect(page).toHaveURL(/\/panduan\/banding-berat$/)
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Banding Selisih Berat")

  // Visit representative guide pages; check `/panduan/kirim` thoroughly.
  await page.goto(`${apex}/panduan/kirim`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(page.locator("#gprog")).toBeVisible()
  await expect(page.locator("#gprog-txt")).toContainText("Langkah 1 dari")
  await expect(page.getByRole("link", { name: "Kirim ke WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/)
  await expect(page.getByRole("button", { name: "Cetak panduan" })).toBeVisible()
  if (isPhone(info)) {
    await expect(page.locator(".gside")).toBeHidden()
  } else if (info.project.name === "desktop-1280") {
    await expect(page.locator(".gside")).toBeVisible()
    await expect(page.locator('.gsnav a[href="/panduan/kirim"]')).toHaveAttribute("aria-current", "page")
  }

  // DEC-386: tick what is ready, jump between parts, mark the guide as understood (kept on this device).
  await expect(page.locator(".gneed-ok")).toBeHidden()
  for (const box of await page.locator(".gneed").getByRole("checkbox").all()) await box.check()
  await expect(page.locator(".gneed-ok")).toBeVisible()
  await page.getByRole("button", { name: "Bagian berikutnya" }).click()
  await expect(page.locator("#gprog-txt")).toHaveText("Langkah 3 dari 13")
  await expect(page.locator('li[data-step-n="3"]')).toHaveClass(/\bon\b/)
  // The marker holds the chosen step while the page is still scrolling to it.
  const shown = () => page.evaluate(() => new Promise<string[]>((done) => {
    const seen = new Set<string>(), end = performance.now() + 900
    const look = () => { seen.add(document.getElementById("gprog-txt")!.textContent!); if (performance.now() < end) requestAnimationFrame(look); else done([...seen]) }
    look()
  }))
  await page.getByRole("button", { name: "Bagian sebelumnya" }).click()
  expect(await shown()).toEqual(["Langkah 1 dari 13"])
  await page.getByRole("button", { name: "Bagian berikutnya" }).click()
  expect(await shown()).toEqual(["Langkah 3 dari 13"])
  await page.getByRole("button", { name: "Bagian sebelumnya" }).click()
  await expect(page.locator("#gprog-txt")).toHaveText("Langkah 1 dari 13")
  // The page still glides up to step 1: a tap during that can miss the button (seen once on iPhone WebKit).
  await page.evaluate(() => new Promise<void>((done) => {
    let y = scrollY, still = 0
    const look = () => { still = scrollY === y ? still + 1 : 0; y = scrollY; if (still > 15) done(); else requestAnimationFrame(look) }
    look()
  }))
  await page.getByRole("button", { name: "Sudah Paham" }).click()
  await expect(page.locator("#gdone-t")).toContainText("1 dari 32 panduan")
  await page.goto(`${apex}/panduan`)
  await expect(page.locator("#gscore-n")).toContainText("1 dari 32")
  await expect(page.locator('.gpop-lk[data-done="kirim"]')).toHaveClass(/is-done/)
  await page.goto(`${apex}/panduan/kirim`)
  await page.getByRole("button", { name: "Batalkan Tanda" }).click()
  await expect(page.getByRole("button", { name: "Sudah Paham" })).toBeVisible()

  const firstLink = page.locator("figure.gshot a").first()
  const firstHref = await firstLink.getAttribute("href")
  if (isPhone(info)) {
    expect(firstHref).toMatch(/-hp\.webp$/)
    // First phone image stays strictly <= 150 KB before scrolling.
    const r = await page.request.get(`${apex}${firstHref}`)
    expect((await r.body()).byteLength).toBeLessThanOrEqual(150 * 1024)
  } else {
    expect(firstHref).toMatch(/(?<!-hp)\.webp$/)
  }

  // Lightbox <dialog> opens, displays the matching source, Escape closes and restores focus.
  await firstLink.click()
  const lightbox = page.locator("#glight")
  await expect(lightbox).toBeVisible()
  await expect(page.locator("#glight-img")).toHaveAttribute("src", firstHref!)
  await page.keyboard.press("Escape")
  await expect(lightbox).toBeHidden()
  await expect(firstLink).toBeFocused()

  // Scroll to load every lazy image on /panduan/kirim and verify none is broken.
  await page.evaluate(async () => {
    for (const img of document.querySelectorAll("figure.gshot img")) {
      img.scrollIntoView({ behavior: "instant", block: "center" })
      await new Promise((r) => setTimeout(r, 25))
    }
  })
  await expect.poll(
    () => page.locator("figure.gshot img").evaluateAll((els) => {
      const missing = els.filter((i) => !((i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))
      missing[0]?.scrollIntoView({ behavior: "instant", block: "center" })
      return missing.length
    }),
    { timeout: 15_000 },
  ).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  // Print view hides page chrome.
  await page.emulateMedia({ media: "print" })
  await expect(page.locator(".hdr")).toBeHidden()
  await expect(page.locator(".gside")).toBeHidden()
  await expect(page.locator(".gfoot")).toBeHidden()
  await page.emulateMedia({ media: "screen" })

  // Extra spot-check of new guide routes for zero overflow / errors.
  for (const p of ["/panduan/pickup", "/panduan/cod", "/panduan/massal", "/panduan/keuangan", "/panduan/shift-kas", "/panduan/domain-sendiri"]) {
    await page.goto(`${apex}${p}`)
    await expect(page.getByRole("heading", { level: 1 }), p).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), p).toBe(0)
  }

  // Without JavaScript: index links, guide steps, pictures, and WhatsApp share all work cleanly; JS-only controls stay hidden.
  const nojs = await browser.newContext({ javaScriptEnabled: false, viewport: page.viewportSize()! })
  const np = await nojs.newPage()
  await np.goto(`${apex}/panduan`)
  await expect(np.locator(".gpop-lk")).toHaveCount(6)
  await expect(np.locator("details.ggrp")).toHaveCount(5)
  await expect(np.locator(".gtools")).toBeHidden()
  await np.locator("a.gpop-lk").first().click()
  await expect(np).toHaveURL(/\/panduan\/[a-z-]+$/)
  await np.goto(`${apex}/panduan/kirim`)
  await expect(np.getByRole("heading", { level: 1 })).toBeVisible()
  expect(await np.locator("ol.gsteps li").count()).toBeGreaterThan(0)
  await expect(np.locator("figure.gshot img").first()).toBeVisible()
  await expect(np.getByRole("link", { name: "Kirim ke WhatsApp" })).toBeVisible()
  await expect(np.locator("#gprint")).toBeHidden()
  await expect(np.locator("#gprog")).toBeHidden()
  await expect(np.locator("#gdone")).toBeHidden()
  await nojs.close()

  expect(errors).toEqual([])
})


// TASK-856: a step block is folded while the page is read, so its late script does not move the page (Core Web Vitals, CLS).
test("Brand: blok langkah dan tab tidak menggeser halaman; tanpa skripnya semua langkah tetap terbaca", async ({ page }, info) => {
  const apex = APP.replace("app.", "")
  // The script arrives well after the first paint, as on a slow phone.
  await page.route("**/tokoh.js", async (r) => { await new Promise((ok) => setTimeout(ok, 600)); await r.continue() })
  // A slow line paints a page before all of it has arrived.
  if (info.project.name !== "iphone-webkit") {
    const net = await page.context().newCDPSession(page)
    await net.send("Network.enable")
    await net.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 40_000, uploadThroughput: 40_000 })
  }
  for (const path of ["/", "/fitur", "/cara-kerja", "/tentang-kami", "/jenis-usaha"]) {
    await page.goto(`${apex}${path}`)
    if (await page.locator("[data-flow]").count()) await expect(page.locator("[data-flow][data-at]").first()).toBeAttached()
    // WebKit has no layout-shift entries; the fold itself is checked below on every engine.
    if (info.project.name !== "iphone-webkit") {
      const cls = await page.evaluate(() => new Promise<number>((done) => {
        let sum = 0
        new PerformanceObserver((l) => { for (const x of l.getEntries() as unknown as { value: number }[]) sum += x.value }).observe({ type: "layout-shift", buffered: true })
        setTimeout(() => done(sum), 300)
      }))
      expect(cls, path).toBeLessThan(0.02)
    }
  }
  await page.unroute("**/tokoh.js")
  await page.route("**/tokoh.js", (r) => r.abort())
  await page.goto(`${apex}/cara-kerja`)
  await expect(page.locator(".flow-on")).toHaveCount(0)
  for (const p of await page.locator("[data-flow] .fl-say").all()) await expect(p).toBeVisible()
})

test("menu Lainnya: baris yang disorot berbeda dari halaman aktif dan tidak menempel", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop header only")
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/tentang-kami`)
  await page.locator("details.dmore summary").click()
  const row = (name: string) => page.locator("details.dmore").getByRole("link", { name, exact: true })
  await row("Tanya Jawab").hover()
  const look = (name: string) => row(name).evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, ink: getComputedStyle(el).color }))
  await expect.poll(async () => (await look("Tanya Jawab")).bg).toBe("rgb(234, 238, 245)")
  const [hover, current] = [await look("Tanya Jawab"), await look("Tentang Kami")]
  expect(current.bg).toBe("rgba(0, 0, 0, 0)")
  expect(current.ink).not.toBe(hover.ink)
  // Two columns (TASK-909): rows of one column keep their distance, and so do the columns.
  const [a, b, c] = [(await row("Panduan Pakai").boundingBox())!, (await row("Tanya Jawab").boundingBox())!, (await row("Tentang Kami").boundingBox())!]
  expect(b.y - (a.y + a.height)).toBeGreaterThanOrEqual(4)
  expect(c.x - (b.x + b.width)).toBeGreaterThanOrEqual(8)
  await page.screenshot({ path: info.outputPath("menu.png"), clip: { x: 480, y: 0, width: 800, height: 360 } })
})

// DEC-398: flat at the top, a floating card once the page moves, on every page and without moving the page itself.
test("Brand DEC-398: header lepas jadi kartu melayang saat halaman digulir", async ({ page }) => {
  for (const path of ["/", "/biaya-dan-paket", "/panduan/kirim"]) {
    await page.goto(`${APP.replace("app.", "")}${path}`)
    const card = () => page.locator(".hdr .top").evaluate((t) => ({ on: getComputedStyle(t, "::before").opacity, top: Math.round(t.getBoundingClientRect().top) }))
    await expect.poll(card, path).toEqual({ on: "0", top: 0 })
    await page.evaluate(() => scrollTo({ top: 500, behavior: "instant" }))
    await expect.poll(card, path).toEqual({ on: "1", top: 6 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBe(0)
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
    await expect.poll(card, path).toEqual({ on: "0", top: 0 })
  }
})

// TASK-927: the people of the page heads are drawn inline once in view, make one gesture, and repeat it on a touch.
test("Brand TASK-927: tokoh kepala halaman bergerak sekali, lagi saat disentuh, diam bila gerak dikurangi", async ({ page }) => {
  const apex = APP.replace("app.", "")
  await page.goto(`${apex}/hubungi-kami`)
  const who = page.locator(".ph-tk [data-sk]")
  await expect(who.locator("svg")).toBeVisible()
  await expect(who.locator("img")).toHaveCount(0)
  await expect(who.locator("[data-iris]")).toHaveCount(1)
  const running = () => who.evaluate((el) => el.getAnimations({ subtree: true }).length)
  await expect.poll(running).toBeGreaterThan(0)
  await expect.poll(running, { timeout: 6_000 }).toBe(0)
  await who.dispatchEvent("pointerdown", { bubbles: true })
  expect(await running()).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.reload()
  await expect(who.locator("img")).toBeVisible()
  await expect(who.locator("svg")).toHaveCount(0)
})
