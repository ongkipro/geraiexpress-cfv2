import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"

// TASK-719: on phones an area search is a full-screen layer — the field pins to the top, the results fill the rest of
// the screen, and the page (or the contact sheet) behind it never scrolls while the search is open.
// TASK-720: the layer is a sheet that slides up from the bottom, titled with the field label, over a dimmed page.
test("Phone area search: sheet, background locked, Tutup and backdrop close", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "phone-390", "phone-only behaviour")
  const email = uniqueEmail("e2e-cari")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Cari", password: "cari-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `c${Date.now().toString(36)}`, name: "Gerai Cari", connect: true } })).status()).toBe(201)

  const scrolled = () => page.evaluate(() => window.scrollY + [...document.querySelectorAll("[data-slot=dialog-content] *")].reduce((a, d) => a + d.scrollTop, 0))
  const vw = page.viewportSize()!

  // Inside the `Penerima Baru` sheet (full screen on phones).
  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Penerima baru" }).click()
  const sheet = page.getByRole("dialog")
  // Measured once the open animation (zoom-in) has settled.
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.height)).toBe(vw.height)
  // TASK-720: empty name and phone fields say what to type.
  await expect(sheet.getByLabel("Nama penerima")).toHaveAttribute("placeholder", "Masukkan nama penerima")
  await expect(sheet.getByLabel("Nomor HP penerima")).toHaveAttribute("placeholder", "Masukkan nomor HP / WhatsApp")
  const kec = sheet.getByLabel("Kecamatan tujuan")
  await kec.tap()
  const head = page.locator("[data-search-full]")
  await expect(head).toBeVisible()
  await expect(page.getByRole("status").filter({ hasText: "Ketik minimal 3 huruf" })).toBeVisible()
  await kec.fill("tebet")
  const list = page.getByRole("listbox", { name: "Hasil pencarian wilayah" })
  await expect(list.getByRole("option", { name: /Tebet Barat/ })).toBeVisible()
  await expect(head.getByText("Kecamatan tujuan", { exact: true })).toBeVisible()
  const hb = (await head.boundingBox())!
  // A strip of the dimmed page stays visible above the sheet.
  expect(hb.y).toBeGreaterThanOrEqual(8)
  expect(hb.y).toBeLessThan(24)
  expect(Math.round(hb.width)).toBe(vw.width)
  // Measured once the slide-up has settled: the results start under the field and reach the bottom edge.
  const popup = page.locator("[data-slot=combobox-content]")
  await expect.poll(async () => { const pb = (await popup.boundingBox())!; return [Math.round(pb.y), Math.round(pb.y + pb.height)] }).toEqual([Math.round(hb.y + hb.height), vw.height])
  const before = await scrolled()
  await page.mouse.move(vw.width / 2, vw.height - 100)
  await page.mouse.wheel(0, 600)
  await page.waitForTimeout(300)
  expect(await scrolled()).toBe(before)
  await list.getByRole("option", { name: /Tebet Barat/ }).tap()
  await expect(head).toHaveCount(0)
  await expect(sheet.getByText(/Tebet Barat, Tebet, Jakarta Selatan/)).toBeVisible()
  // A second tap on the same field reopens the search; `Tutup` and a tap on the dimmed page close it without changing
  // the choice.
  await kec.tap()
  await expect(head).toBeVisible()
  await page.locator("[data-search-back]").tap()
  await expect(head).toHaveCount(0)
  await kec.tap()
  await expect(head).toBeVisible()
  await page.locator("[data-search-backdrop]").tap({ position: { x: vw.width / 2, y: 4 } })
  await expect(head).toHaveCount(0)
  await expect(page.locator("html")).not.toHaveAttribute("data-search-lock")
  await expect(sheet.getByText(/Tebet Barat, Tebet, Jakarta Selatan/)).toBeVisible()
  // Focus moving to another field (Tab, script) ends the search and releases the page lock.
  await kec.tap()
  await expect(page.locator("html")).toHaveAttribute("data-search-lock", "")
  await sheet.getByLabel("Kode pos").focus()
  await expect(head).toHaveCount(0)
  await expect(page.locator("html")).not.toHaveAttribute("data-search-lock")
  // Batal and Simpan share one row on phones.
  const batal = (await sheet.getByRole("button", { name: "Batal" }).boundingBox())!
  const simpan = (await sheet.getByRole("button", { name: "Simpan" }).boundingBox())!
  expect(Math.round(batal.y)).toBe(Math.round(simpan.y))
  await sheet.getByRole("button", { name: "Batal" }).tap()

  // On a page (Cek Ongkir Cepat): the page behind does not scroll; Escape closes.
  await page.goto(`${APP}/kasir/cek-cepat`)
  const dest = page.getByLabel("Kecamatan tujuan")
  await dest.tap()
  await dest.fill("tebet")
  await expect(page.getByRole("listbox", { name: "Hasil pencarian wilayah" }).getByRole("option").first()).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("data-search-lock", "")
  const y0 = await scrolled()
  await page.mouse.wheel(0, 600)
  await page.waitForTimeout(300)
  expect(await scrolled()).toBe(y0)
  await page.keyboard.press("Escape")
  await expect(head).toHaveCount(0)
  await expect(page.locator("html")).not.toHaveAttribute("data-search-lock")
  // Escape keeps focus and the typed text; ↓ reopens the list (the desktop keyboard contract, quote.spec.ts).
  await expect(dest).toBeFocused()
  await expect(dest).toHaveValue("tebet")
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("listbox", { name: "Hasil pencarian wilayah" }).getByRole("option").first()).toBeVisible()
})

// TASK-719 R1: between `sm` and `md` (640–767 px) the contact sheet still fills the screen; on desktop it stays a centred
// dialog with Batal/Simpan on the right.
test("Contact sheet: full screen up to md, centred dialog on desktop", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "sets its own viewport sizes")
  const email = uniqueEmail("e2e-sheet")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Sheet", password: "sheet-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `s${Date.now().toString(36)}`, name: "Gerai Sheet", connect: true } })).status()).toBe(201)

  await page.setViewportSize({ width: 700, height: 900 })
  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Penerima baru" }).click()
  await expect.poll(async () => { const b = (await page.getByRole("dialog").boundingBox())!; return [b.x, b.y, b.width, b.height].map(Math.round) }).toEqual([0, 0, 700, 900])
  await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click()

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole("button", { name: "Penerima baru" }).click()
  const dlg = page.getByRole("dialog")
  const d = (await dlg.boundingBox())!
  expect(d.width).toBeLessThan(700)
  const simpan = (await dlg.getByRole("button", { name: "Simpan" }).boundingBox())!
  expect(Math.round(d.x + d.width - (simpan.x + simpan.width))).toBeLessThan(40)
})

// TASK-720: with the iOS keyboard open the visual viewport shrinks and pans; a `fixed` + `100dvh` sheet then slid under
// the keyboard and the page behind it showed and scrolled. Playwright has no OS keyboard, so the visual viewport is
// replaced by a controllable one and moved the way Safari moves it.
test("Phone keyboard: contact sheet and menu search fit the visible area", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "phone-390", "phone-only behaviour")
  await page.addInitScript(() => {
    const vv = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: innerHeight, width: innerWidth, scale: 1 })
    Object.defineProperty(window, "visualViewport", { get: () => vv })
    ;(window as unknown as { keyboard: (top: number, height: number) => void }).keyboard = (top, height) => {
      Object.assign(vv, { offsetTop: top, height })
      vv.dispatchEvent(new Event("resize"))
    }
  })
  const keyboard = (top: number, height: number) => page.evaluate(([t, h]) => (window as unknown as { keyboard: (a: number, b: number) => void }).keyboard(t, h), [top, height])
  const email = uniqueEmail("e2e-kb")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Keyboard", password: "kb-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `k${Date.now().toString(36)}`, name: "Gerai Keyboard", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Pengirim baru" }).click()
  const sheet = page.getByRole("dialog")
  // The kind switch reads `Dropship` in full; the description is for screen readers only on phones.
  const dropship = sheet.getByRole("button", { name: "Dropship", exact: true })
  await expect(dropship).toBeVisible()
  expect(await dropship.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true)
  await expect(sheet.getByText("Tersimpan ke buku kontak dan langsung dipakai untuk kiriman ini.")).toHaveClass(/sr-only/)
  // Keyboard open: 380 px visible, panned 300 px down. The sheet covers exactly that, Simpan sits right above the keys.
  await keyboard(300, 380)
  await expect.poll(async () => { const b = (await sheet.boundingBox())!; return [Math.round(b.y), Math.round(b.height)] }).toEqual([300, 380])
  const simpan = (await sheet.getByRole("button", { name: "Simpan" }).boundingBox())!
  expect(simpan.y + simpan.height).toBeLessThanOrEqual(680)
  expect(simpan.y + simpan.height).toBeGreaterThan(600)
  await keyboard(0, page.viewportSize()!.height)
  await sheet.getByRole("button", { name: "Batal" }).click()
  await expect(sheet).toHaveCount(0)

  // Any other dialog: with the keyboard up and the view panned to the bottom (codex R2), it sits inside what is visible.
  await page.getByRole("button", { name: /^Layar Pelanggan/ }).click()
  const plain = page.getByRole("dialog", { name: "Layar Pelanggan" })
  await expect(plain).toBeVisible()
  await keyboard(464, 380)
  await expect.poll(async () => { const b = (await plain.boundingBox())!; return b.y >= 464 && b.y + b.height <= 844 }).toBe(true)
  await keyboard(0, page.viewportSize()!.height)
  await page.keyboard.press("Escape")
  await expect(plain).toHaveCount(0)

  // Menu search (⌘K): only its list scrolls, and it ends above the keyboard; a drag on the backdrop moves nothing.
  await page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" }).click()
  const palette = page.getByRole("dialog")
  await expect(palette.getByRole("combobox", { name: "Cari menu atau tugas" })).toBeFocused()
  await keyboard(0, 420)
  await expect.poll(async () => { const b = (await palette.boundingBox())!; return Math.round(b.y + b.height) }).toBeLessThanOrEqual(420)
  expect(await page.locator("[data-slot=dialog-overlay]").evaluate((e) => getComputedStyle(e).touchAction)).toBe("pinch-zoom")
})
