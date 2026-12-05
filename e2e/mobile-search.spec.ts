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
  const kec = sheet.getByLabel("Wilayah tujuan")
  await kec.tap()
  const head = page.locator("[data-search-full]")
  await expect(head).toBeVisible()
  await expect(page.getByRole("status").filter({ hasText: "Ketik minimal 3 huruf" })).toBeVisible()
  await kec.fill("tebet")
  const list = page.getByRole("listbox", { name: "Hasil pencarian wilayah" })
  await expect(list.getByRole("option", { name: /Tebet Barat/ })).toBeVisible()
  await expect(head.getByText("Wilayah tujuan", { exact: true })).toBeVisible()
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
  await sheet.getByLabel("Alamat lengkap").focus()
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

// TASK-721: phone contact forms are short and quiet — a walk-in sender is two fields (the optional address waits behind
// `Tambah alamat`), the kind switch is a neutral segmented control, a rejected save brings the first invalid field into
// view without repeating its error in a banner, and the customer's number is never autofilled with the operator's own.
test("Phone contact form: two-field walk-in, quiet switch, first error in view", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "phone-390", "phone-only behaviour")
  const email = uniqueEmail("e2e-form")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Form", password: "form-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `f${Date.now().toString(36)}`, name: "Gerai Form", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Pengirim baru" }).click()
  const sheet = page.getByRole("dialog", { name: "Pengirim Baru" })
  await expect(sheet).toBeVisible()
  // Title and close button share one centre line.
  const t = (await sheet.getByRole("heading", { name: "Pengirim Baru" }).boundingBox())!
  const x = (await sheet.locator("[data-slot=dialog-close]").boundingBox())!
  expect(Math.abs(t.y + t.height / 2 - (x.y + x.height / 2))).toBeLessThanOrEqual(4)
  // Walk-in: name + WhatsApp only; the address opens on request.
  await expect(sheet.getByLabel("Nomor WhatsApp")).toHaveAttribute("autocomplete", "off")
  await expect(sheet.getByLabel(/^Wilayah pengirim/)).toHaveCount(0)
  // The short form still puts Batal | Simpan at the bottom of the sheet, not in the middle of the screen.
  const save = (await sheet.getByRole("button", { name: "Simpan" }).boundingBox())!
  expect(save.y + save.height).toBeGreaterThan(page.viewportSize()!.height - 60)
  const walkIn = sheet.getByRole("button", { name: "Walk-in", exact: true })
  await expect(walkIn).toHaveAttribute("aria-pressed", "true")
  expect(await walkIn.evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(255, 255, 255)")
  await sheet.getByRole("button", { name: "Tambah alamat (opsional)" }).tap()
  await expect(sheet.getByLabel(/^Wilayah pengirim/)).toBeVisible()
  // Focus moves to the opened address group instead of being lost with the button.
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("tabindex") === "-1" && !!document.activeElement.querySelector("textarea[name=street]"))).toBe(true)
  // codex TASK-722 R1: an optional address may keep only a kode pos (the API accepts it without an area).
  await sheet.getByRole("button", { name: "Isi kode pos saja" }).tap()
  await expect(sheet.getByLabel(/^Kode pos$/)).toBeFocused()
  await sheet.getByLabel(/^Kode pos$/).fill("40135")
  // codex TASK-722 R2: clearing an unfinished area search keeps that kode pos.
  await sheet.getByLabel(/^Wilayah pengirim/).fill("sukodono")
  await page.locator('button[aria-label="Hapus pencarian wilayah"]').click()
  await expect(sheet.getByLabel(/^Wilayah pengirim/)).toHaveValue("")
  await expect(sheet.getByLabel(/^Kode pos$/)).toHaveValue("40135")
  if (await page.locator("[data-search-full]").count()) await page.locator("[data-search-back]").tap()
  await sheet.getByLabel(/^Kode pos$/).fill("")
  await expect(sheet.getByLabel(/^Kode pos$/)).toBeVisible()
  // No box inside the sheet: the area fields line up with the name field.
  const labelX = async (text: RegExp) => Math.round((await sheet.locator("label").filter({ hasText: text }).first().boundingBox())!.x)
  expect(await labelX(/^Wilayah pengirim/)).toBe(await labelX(/^Nama pengirim$/))
  // Rejected save: the body scrolls back to the name field, which takes focus; its error is not repeated below.
  await sheet.locator("div.overflow-y-auto").first().evaluate((e) => e.scrollTo(0, e.scrollHeight))
  await sheet.getByRole("button", { name: "Simpan" }).tap()
  const name = sheet.getByLabel("Nama pengirim", { exact: true })
  await expect(name).toBeFocused()
  await expect(name).toBeInViewport()
  await expect(sheet.getByRole("alert")).toHaveCount(2)
  await expect(sheet.locator("p[role=alert].bg-danger-bg")).toHaveCount(0)
  // codex R1: an error on a field that is not on screen (a dropship shop number left behind after switching back to
  // walk-in) still shows in the banner.
  await sheet.getByRole("button", { name: "Dropship", exact: true }).tap()
  await sheet.getByLabel("Nomor HP tercetak di label (opsional)").fill("12")
  await sheet.getByRole("button", { name: "Walk-in", exact: true }).tap()
  await name.fill("Pak Budi Santoso")
  await sheet.getByLabel("Nomor WhatsApp").fill("081377776666")
  await sheet.getByRole("button", { name: "Simpan" }).tap()
  await expect(sheet.locator("p[role=alert].bg-danger-bg")).toBeInViewport()
  // codex R2: a shop-name error shown under its field moves to the banner once the operator switches to walk-in.
  await sheet.getByRole("button", { name: "Dropship", exact: true }).tap()
  await sheet.getByLabel("Nomor HP tercetak di label (opsional)").fill("")
  await sheet.getByRole("button", { name: "Simpan" }).tap()
  await expect(sheet.getByText("Toko reseller wajib punya nama toko untuk label.")).toBeVisible()
  await expect(sheet.locator("p[role=alert].bg-danger-bg")).toHaveCount(0)
  await sheet.getByRole("button", { name: "Walk-in", exact: true }).tap()
  // codex R3: the banner scrolls into view when it appears (the footer stays put, the banner ends the body).
  await expect(sheet.locator("p[role=alert].bg-danger-bg")).toBeInViewport()
  await sheet.getByRole("button", { name: "Batal" }).tap()

  // Penerima: the customer's number is never autofilled either.
  await page.getByRole("button", { name: "Penerima baru" }).click()
  await expect(page.getByRole("dialog", { name: "Penerima Baru" }).getByLabel("Nomor HP penerima")).toHaveAttribute("autocomplete", "off")
  await page.getByRole("dialog").getByRole("button", { name: "Batal" }).tap()

  // Period sheet: title and close share a line, the two dates split the width.
  await page.goto(`${APP}/`)
  await page.getByRole("button", { name: /^Periode:/ }).click()
  const ps = page.getByRole("dialog", { name: "Pilih periode" })
  await expect(ps).toBeVisible()
  await expect.poll(async () => {
    const a = (await ps.getByRole("heading", { name: "Pilih periode" }).boundingBox())!
    const c = (await ps.locator("[data-slot=sheet-close]").boundingBox())!
    return Math.abs(a.y + a.height / 2 - (c.y + c.height / 2)) <= 4
  }).toBe(true)
  const dari = (await ps.getByLabel("Dari").boundingBox())!
  const sampai = (await ps.getByLabel("Sampai").boundingBox())!
  expect(Math.round(dari.width)).toBe(Math.round(sampai.width))
  expect(sampai.x + sampai.width).toBeGreaterThan(page.viewportSize()!.width - 24)
})

// TASK-722: one Wilayah field replaces Kecamatan → Kelurahan → Kode pos. A kecamatan drills in place (chip + its
// kelurahan list, the phone sheet stays open), the chip or Backspace goes back, a kode pos lists exact areas, and the
// filled kode pos is text with `Ubah kode pos`.
test("Wilayah field: drill into a kecamatan, back out, kode pos search, kode pos as text", async ({ page, context, request }, info) => {
  test.skip(info.project.name === "tablet-768", "phone sheet and desk keyboard are covered")
  const phone = info.project.name === "phone-390"
  const email = uniqueEmail("e2e-wil")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Wilayah", password: "wil-e2e-kuat-123" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `w${Date.now().toString(36)}`, name: "Gerai Wilayah", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Penerima baru" }).click()
  const sheet = page.getByRole("dialog", { name: "Penerima Baru" })
  const area = sheet.getByLabel("Wilayah tujuan")
  const wilayah = page.getByRole("listbox", { name: "Hasil pencarian wilayah" })
  const kelurahan = page.getByRole("listbox", { name: "Hasil pencarian kelurahan" })
  // Hidden from the accessibility tree while the list is open (Base UI); a pointer shortcut.
  const chip = page.locator('button[aria-label="Ganti kecamatan (Kec. Sukodono)"]')
  // No separate Kelurahan or Kode pos field.
  await expect(sheet.getByLabel(/^Kelurahan/)).toHaveCount(0)
  await expect(sheet.getByLabel(/^Kode pos$/)).toHaveCount(0)
  await (phone ? area.tap() : area.click())
  await area.fill("sukodono")
  // Namesakes stay distinct: Sukodono, Sidoarjo (2 kelurahan) and Sukodono, Sragen (1, listed as its area).
  await expect(wilayah.getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i })).toBeVisible()
  await expect(wilayah.getByRole("option", { name: /Baleharjo, Sukodono/i })).toBeVisible()
  await wilayah.getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i }).click()
  // Drilled in: same field, empty, focused, chip shown, its kelurahan listed; the phone sheet is still open.
  await expect(kelurahan.getByRole("option")).toHaveCount(2)
  await expect(area).toBeFocused()
  await expect(area).toHaveValue("")
  await expect(chip).toBeVisible()
  if (phone) await expect(page.locator("[data-search-full]")).toBeVisible()
  // codex R1: the field's ✕ clears only the kelurahan filter; the kecamatan stays.
  await area.fill("panj")
  await expect(kelurahan.getByRole("option")).toHaveCount(1)
  await page.locator('button[aria-label="Hapus pencarian kelurahan"]').click()
  await expect(area).toHaveValue("")
  await expect(chip).toBeVisible()
  await expect(kelurahan.getByRole("option")).toHaveCount(2)
  // codex R2: the list's own (screen-reader) way back works too.
  // It is in the accessibility tree while the list is open, and works from the keyboard.
  const back = page.getByRole("button", { name: "Ganti kecamatan (Kec. Sukodono)" })
  await back.focus()
  await expect(back).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(area).toHaveValue("sukodono")
  await wilayah.getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i }).click()
  // Back out with the chip: the typed kecamatan search returns.
  await chip.click()
  await expect(area).toHaveValue("sukodono")
  await expect(wilayah.getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i })).toBeVisible()
  if (!phone) {
    // Backspace on the empty drilled-in field does the same.
    await wilayah.getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i }).click()
    await expect(chip).toBeVisible()
    await area.press("Backspace")
    await expect(chip).toHaveCount(0)
    await expect(area).toHaveValue("sukodono")
  }
  // A kode pos lists the exact area.
  await area.fill("61216")
  await wilayah.getByRole("option", { name: /Panjunan, Sukodono/i }).click()
  await expect(area).toHaveValue(/Panjunan, Sukodono, Sidoarjo/i)
  if (phone) await expect(page.locator("[data-search-full]")).toHaveCount(0)
  await expect(sheet.getByText(/Kode pos 61216/)).toBeVisible()
  await expect(sheet.getByLabel(/^Kode pos$/)).toHaveCount(0)
  await sheet.getByRole("button", { name: "Ubah kode pos" }).click()
  // codex R1: the opened input takes focus, and emptying it keeps it open.
  await expect(sheet.getByLabel(/^Kode pos$/)).toBeFocused()
  await expect(sheet.getByLabel(/^Kode pos$/)).toHaveValue("61216")
  await sheet.getByLabel(/^Kode pos$/).fill("")
  await expect(sheet.getByLabel(/^Kode pos$/)).toBeVisible()
})
