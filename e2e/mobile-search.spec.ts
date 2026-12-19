import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// DEC-260 (TASK-724, replaces the TASK-719/720 full-screen search): on phones an area search opens no layer. The
// results render in the page flow directly under the field, the field scrolls up under the header, nothing is fixed
// or locked, and a pick, Escape or focus elsewhere closes the list.
test("Phone area search: results in the page flow, no layer", async ({ page, context, request }, info) => {
  test.skip(!isPhone(info), "phone-only behaviour")
  const email = uniqueEmail("e2e-cari")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Cari", password: "cari-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `c${Date.now().toString(36)}`, name: "Gerai Cari", connect: true } })).status()).toBe(201)
  const vw = page.viewportSize()!
  const list = page.getByRole("listbox", { name: "Hasil pencarian wilayah" })
  const noLayer = async () => {
    await expect(page.locator("[data-slot=combobox-content]")).toHaveCount(0)
    expect(await page.evaluate(() => [...document.querySelectorAll("[data-search-inline], [data-search-inline] *")].some((e) => getComputedStyle(e).position === "fixed"))).toBe(false)
  }

  // On a page (Cek Ongkir): the list sits under the field, inside the page.
  await page.goto(`${APP}/kasir/cek-cepat`)
  const dest = page.getByLabel("Kecamatan tujuan")
  // A focus lift still pending when focus moves on is cancelled: the page stays where the next field put it (codex R3/R4).
  await page.setViewportSize({ width: vw.width, height: 420 })
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await dest.focus()
  // The app's own lift is a scrollIntoView; count those (WebKit reveals a focused field by itself a moment later, so
  // the scroll position alone cannot tell the two apart — TASK-728).
  await page.evaluate(() => {
    const w = window as unknown as { lifts: number }
    w.lifts = 0
    const orig = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (...a: Parameters<Element["scrollIntoView"]>) {
      w.lifts++
      return orig.apply(this, a)
    }
  })
  await page.getByLabel("Berat paket").focus()
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => (window as unknown as { lifts: number }).lifts)).toBe(0)
  await page.setViewportSize(vw)
  await page.evaluate(() => window.scrollTo(0, 0))
  await dest.tap()
  await dest.fill("tebet")
  await expect(list.getByRole("option").first()).toBeVisible()
  await noLayer()
  const fb = (await dest.boundingBox())!
  const lb = (await list.boundingBox())!
  expect(lb.y).toBeGreaterThanOrEqual(fb.y + fb.height)
  expect(lb.x).toBeGreaterThanOrEqual(0)
  expect(lb.x + lb.width).toBeLessThanOrEqual(vw.width)
  // The field came up under the header (scroll-margin), leaving room for the results above a keyboard.
  await expect.poll(async () => Math.round((await dest.boundingBox())!.y)).toBeLessThan(vw.height * 0.35)
  // Escape closes the list and keeps focus and the typed text; ↓ reopens it (the desktop keyboard contract).
  await page.keyboard.press("Escape")
  await expect(list).toHaveCount(0)
  await expect(dest).toBeFocused()
  await expect(dest).toHaveValue("tebet")
  await page.keyboard.press("ArrowDown")
  await expect(list.getByRole("option").first()).toBeVisible()
  // A tap picks: the list closes and the keyboard drops.
  await list.getByRole("option", { name: /Tebet Barat/ }).tap()
  await expect(list).toHaveCount(0)
  await expect(dest).not.toBeFocused()

  // `Penerima baru` (TASK-725): the form unfolds inside the card, no layer at all; the list in the page flow.
  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Penerima baru" }).click()
  const sheet = page.locator("[data-inline-contact]")
  await expect(sheet.getByLabel("Nama penerima")).toHaveAttribute("placeholder", "Masukkan nama penerima")
  await expect(sheet.getByLabel("Nomor HP penerima")).toHaveAttribute("placeholder", "Masukkan nomor HP / WhatsApp")
  const kec = sheet.getByLabel("Wilayah tujuan")
  await kec.tap()
  await expect(sheet.getByText(/Ketik kecamatan, kelurahan, atau kode pos/)).toBeVisible()
  await kec.fill("tebet")
  await expect(sheet.getByRole("listbox", { name: "Hasil pencarian wilayah" }).getByRole("option", { name: /Tebet Barat/ })).toBeVisible()
  await noLayer()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  // Escape closes only the list: the form and what was typed stay (codex R1).
  await sheet.getByLabel("Nama penerima").fill("Rina Kartika")
  await kec.fill("tebet")
  await expect(list.getByRole("option").first()).toBeVisible()
  await kec.press("Escape")
  await expect(list).toHaveCount(0)
  await expect(sheet).toBeVisible()
  await expect(sheet.getByLabel("Nama penerima")).toHaveValue("Rina Kartika")
  await expect(kec).toHaveValue("tebet")
  await kec.press("ArrowDown")
  await sheet.getByRole("option", { name: /Tebet Barat/ }).tap()
  await expect(list).toHaveCount(0)
  await expect(sheet.getByText(/Tebet Barat, Tebet, Jakarta Selatan/)).toBeVisible()
  // Focus moving to another field closes an open list.
  await kec.fill("tebet")
  await expect(list.getByRole("option").first()).toBeVisible()
  await sheet.getByLabel("Alamat lengkap").focus()
  await expect(list).toHaveCount(0)
  // A pending lift is cancelled with the focus move: the next field stays where the operator tapped it (codex R3/R4),
  // also when nothing was typed (only the focus lift was pending).
  await kec.focus()
  await sheet.getByLabel("Alamat lengkap").focus()
  const alamatY = (await sheet.getByLabel("Alamat lengkap").boundingBox())!.y
  await page.waitForTimeout(500)
  expect(Math.round((await sheet.getByLabel("Alamat lengkap").boundingBox())!.y)).toBe(Math.round(alamatY))
  // Batal and Simpan share one row on phones.
  const batal = (await sheet.getByRole("button", { name: "Batal" }).boundingBox())!
  const simpan = (await sheet.getByRole("button", { name: "Simpan" }).boundingBox())!
  expect(Math.round(batal.y)).toBe(Math.round(simpan.y))
  await sheet.getByRole("button", { name: "Batal" }).tap()
})

// TASK-719 R1: between `sm` and `md` (640–767 px) the contact sheet still fills the screen; on desktop it stays a centred
// dialog with Batal/Simpan on the right.
test("Contact form: inline in the card below md, centred dialog on desktop", async ({ page, context, request }, info) => {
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
  // DEC-260 (TASK-725): below 768 px the form unfolds inside the card; no dialog.
  await expect(page.locator("[data-inline-contact]")).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.locator("[data-inline-contact]").getByRole("button", { name: "Batal" }).click()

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
  test.skip(!isPhone(info), "phone-only behaviour")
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
  // TASK-725: the new sender unfolds in its card (no sheet to fit above the keyboard); the first field takes focus.
  const sheet = page.locator("[data-inline-contact]")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(sheet.getByLabel("Nama pengirim", { exact: true })).toBeFocused()
  // The kind switch reads `Dropship` in full.
  const dropship = sheet.getByRole("button", { name: "Dropship", exact: true })
  await expect(dropship).toBeVisible()
  expect(await dropship.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true)
  await expect(sheet.getByRole("button", { name: "Simpan & pakai" })).toBeVisible()
  // Batal hands focus back to `Pengirim baru` (codex R1).
  await sheet.getByRole("button", { name: "Batal" }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Pengirim baru" })).toBeFocused()
  // From a search: `Daftarkan … Sekarang` → Batal brings the search back as typed (codex R4).
  await page.getByLabel("Cari penerima").fill("081999887766")
  await page.getByRole("button", { name: /Daftarkan “081999887766” Sekarang/i }).click()
  await expect(sheet.getByLabel("Nomor HP penerima")).toHaveValue("081999887766")
  await sheet.getByRole("button", { name: "Batal" }).click()
  await expect(page.getByLabel("Cari penerima")).toHaveValue("081999887766")

  // Any other dialog: with the keyboard up and the view panned to the bottom (codex R2), it sits inside what is visible.
  await page.getByRole("button", { name: /^Layar Pelanggan/ }).click()
  const plain = page.getByRole("dialog", { name: "Layar Pelanggan" })
  await expect(plain).toBeVisible()
  // ⌘K/Ctrl+K while another dialog is open does nothing; the page is still there once it closes (codex R4).
  await page.keyboard.press("ControlOrMeta+k")
  await expect(page.locator("[data-phone-search]")).toHaveCount(0)
  await keyboard(464, 380)
  await expect.poll(async () => { const b = (await plain.boundingBox())!; return b.y >= 464 && b.y + b.height <= 844 }).toBe(true)
  await keyboard(0, page.viewportSize()!.height)
  await page.keyboard.press("Escape")
  await expect(plain).toHaveCount(0)

  // Menu search on phones (TASK-727, owner iPhone review): a page in the document flow, not a layer — nothing fixed for
  // iOS to pan or scroll behind. The page under it stays mounted (hidden) and comes back where it was.
  await page.locator("#kasir-awal, main").first().evaluate(() => window.scrollTo(0, 300))
  const before = await page.evaluate(() => window.scrollY)
  expect(before).toBeGreaterThan(0)
  await page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" }).click()
  const box = page.getByRole("combobox", { name: "Cari menu atau tugas" })
  await expect(box).toBeFocused()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator("main")).toBeHidden()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  // No fixed layer on screen while searching (the header is sticky, the bottom navigation steps aside).
  expect(
    await page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => getComputedStyle(e).position === "fixed" && e.getBoundingClientRect().height > 0).map((e) => e.tagName + "." + e.className.toString().slice(0, 40))),
  ).toEqual([])
  await expect(box).toHaveCSS("font-size", "16px")
  expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  // The header and the field stay at the top while the results scroll, and follow the visual viewport when the iOS
  // keyboard pans it (`--vv-top`; owner iPhone 2026-12-09). A real keyboard cannot be opened here, so the pan is set.
  {
    const y0 = (await box.boundingBox())!.y
    await page.evaluate(() => {
      document.querySelector<HTMLElement>("[data-phone-search]")!.style.paddingBottom = "1500px"
      window.scrollTo(0, 600)
    })
    await expect.poll(async () => (await box.boundingBox())!.y).toBe(y0)
    await page.evaluate(() => document.documentElement.style.setProperty("--vv-top", "120px"))
    await expect.poll(async () => (await box.boundingBox())!.y).toBe(y0 + 120)
    expect((await page.locator("header").first().boundingBox())!.y).toBe(120)
    await page.evaluate(() => {
      document.documentElement.style.removeProperty("--vv-top")
      document.querySelector<HTMLElement>("[data-phone-search]")!.style.paddingBottom = ""
      window.scrollTo(0, 0)
    })
  }
  // Esc and Batal both bring the page back at the same scroll position.
  await box.press("Escape")
  await expect(page.locator("main")).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before)
  await page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" }).click()
  await page.getByRole("button", { name: "Batal" }).click()
  await expect(page.locator("main")).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before)
  // Focus goes back to the Cari button (codex R1).
  await expect(page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" })).toBeFocused()
  // A navigation from the header while searching (account menu) shows the new page, never a hidden one (codex R1).
  await page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" }).click()
  await page.getByRole("button", { name: /Menu akun/ }).click()
  await page.getByRole("menuitem", { name: "Profil Saya" }).click()
  await expect(page).toHaveURL(/\/akun/)
  await expect(page.locator("[data-phone-search]")).toHaveCount(0)
  await expect(page.locator("main")).toBeVisible()
  // The same link again from /akun changes no URL and still ends the search (codex R2).
  await page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" }).click()
  await page.getByRole("button", { name: /Menu akun/ }).click()
  await page.getByRole("menuitem", { name: "Profil Saya" }).click()
  await expect(page.locator("[data-phone-search]")).toHaveCount(0)
  await expect(page.locator("main")).toBeVisible()
  // Esc also works with Batal focused (codex R2).
  await page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" }).click()
  await page.getByRole("button", { name: "Batal" }).focus()
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-phone-search]")).toHaveCount(0)
  // One search session across 768 px: what was typed on the phone is still there in the desktop dialog (codex R1).
  await page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" }).click()
  await box.fill("resi")
  await page.setViewportSize({ width: 1024, height: 844 })
  await expect(page.getByRole("dialog").getByRole("combobox", { name: "Cari menu atau tugas" })).toHaveValue("resi")
  // Back on the phone with a lower row active, the first row is active again and in view (codex R6).
  await page.keyboard.press("ArrowDown")
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator("#cmdk-0")).toHaveAttribute("aria-selected", "true")
  await expect(page.locator("#cmdk-0")).toBeInViewport()
  await page.setViewportSize({ width: 1024, height: 844 })
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  // Cancel after crossing 768 px still restores the page scroll and focuses the visible desktop Cari bar (codex R2/R3).
  await page.goto("/kasir")
  await expect.poll(() => page.evaluate(() => (window.scrollTo(0, 300), window.scrollY))).toBeGreaterThan(0)
  // Read the offset and open the search in one step: the page may still shift as /kasir finishes loading.
  const kept = await page.evaluate(() => {
    const y = window.scrollY
    document.querySelector<HTMLElement>('button[aria-label="Cari menu, INV, resi, atau HP"]')!.click()
    return y
  })
  expect(kept).toBeGreaterThan(0)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.setViewportSize({ width: 1024, height: 844 })
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  // The wider layout can be shorter than the saved offset: the browser clamps it to the bottom.
  await expect
    .poll(() => page.evaluate((k) => window.scrollY - Math.min(k, document.documentElement.scrollHeight - document.documentElement.clientHeight), kept))
    .toBe(0)
  await expect(page.locator("[data-shell-search]")).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  // A result opens its page and closes the search.
  await page.getByRole("button", { name: "Cari menu, INV, resi, atau HP" }).click()
  await box.fill("cek resi")
  await page.getByRole("option", { name: /Cek Resi/ }).first().tap()
  await expect(page).toHaveURL(/\/kasir\/cek-resi/)
  await expect(page.locator("[data-phone-search]")).toHaveCount(0)
  await expect(page.locator("main")).toBeVisible()
})

// TASK-721: phone contact forms are short and quiet — a walk-in sender is two fields (the optional address waits behind
// `Tambah alamat`), the kind switch is a neutral segmented control, a rejected save brings the first invalid field into
// view without repeating its error in a banner, and the customer's number is never autofilled with the operator's own.
test("Phone contact form: two-field walk-in, quiet switch, first error in view", async ({ page, context, request }, info) => {
  test.skip(!isPhone(info), "phone-only behaviour")
  const email = uniqueEmail("e2e-form")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Form", password: "form-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `f${Date.now().toString(36)}`, name: "Gerai Form", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Pengirim baru" }).click()
  // TASK-725: inline in the Pengirim card, titled `Pengirim baru`.
  const sheet = page.locator("[data-inline-contact]")
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText("Pengirim baru", { exact: true })).toBeVisible()
  // Umum: name + WhatsApp only; the address opens on request.
  await expect(sheet.getByLabel("Nomor WhatsApp")).toHaveAttribute("autocomplete", "off")
  await expect(sheet.getByLabel(/^Wilayah pengirim/)).toHaveCount(0)
  const walkIn = sheet.getByRole("button", { name: "Umum", exact: true })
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
  await sheet.getByLabel(/^Kode pos$/).fill("")
  await expect(sheet.getByLabel(/^Kode pos$/)).toBeVisible()
  // No box inside the sheet: the area fields line up with the name field.
  const labelX = async (text: RegExp) => Math.round((await sheet.locator("label").filter({ hasText: text }).first().boundingBox())!.x)
  expect(await labelX(/^Wilayah pengirim/)).toBe(await labelX(/^Nama pengirim$/))
  // Rejected save: the body scrolls back to the name field, which takes focus; its error is not repeated below.
  await sheet.getByRole("button", { name: "Simpan" }).scrollIntoViewIfNeeded()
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
  await sheet.getByRole("button", { name: "Umum", exact: true }).tap()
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
  await sheet.getByRole("button", { name: "Umum", exact: true }).tap()
  // codex R3: the banner scrolls into view when it appears (the footer stays put, the banner ends the body).
  await expect(sheet.locator("p[role=alert].bg-danger-bg")).toBeInViewport()
  await sheet.getByRole("button", { name: "Batal" }).tap()

  // Penerima: the customer's number is never autofilled either.
  await page.getByRole("button", { name: "Penerima baru" }).click()
  await expect(page.locator("[data-inline-contact]").getByLabel("Nomor HP penerima")).toHaveAttribute("autocomplete", "off")
  await page.locator("[data-inline-contact]").getByRole("button", { name: "Batal" }).tap()

  // Period (DEC-265): `Tanggal tertentu…` unfolds the range calendar in place; no dialog, nothing wider than the screen.
  await page.goto(`${APP}/`)
  await page.getByRole("combobox", { name: /^Periode:/ }).click()
  await page.getByRole("option", { name: /^Tanggal tertentu/ }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator("[data-period-range]")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})

// TASK-722: one Wilayah field replaces Kecamatan → Kelurahan → Kode pos. A kecamatan drills in place (chip + its
// kelurahan list, the phone sheet stays open), the chip or Backspace goes back, a kode pos lists exact areas, and the
// filled kode pos is text with `Ubah kode pos`.
test("Wilayah field: drill into a kecamatan, back out, kode pos search, kode pos as text", async ({ page, context, request }, info) => {
  test.skip(info.project.name === "tablet-768", "phone sheet and desk keyboard are covered")
  const phone = isPhone(info)
  const email = uniqueEmail("e2e-wil")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Wilayah", password: "wil-e2e-kuat-123" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `w${Date.now().toString(36)}`, name: "Gerai Wilayah", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir`)
  // The contact lists settle first: an empty gerai swaps "Memuat …" for the taller empty state, which moves the
  // Penerima card (a known one-time shift, `rememberedRows` in kiriman/detail.tsx); a tap mid-shift misses.
  await expect(page.getByText(/^Memuat (pengirim|penerima)…$/)).toHaveCount(0)
  await page.getByRole("button", { name: "Penerima baru" }).click()
  const sheet = phone ? page.locator("[data-inline-contact]") : page.getByRole("dialog", { name: "Penerima Baru" })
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
  if (phone) await expect(page.locator("[data-slot=combobox-content]")).toHaveCount(0)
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
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expect(sheet.getByText(/Kode pos 61216/)).toBeVisible()
  await expect(sheet.getByLabel(/^Kode pos$/)).toHaveCount(0)
  await sheet.getByRole("button", { name: "Ubah kode pos" }).click()
  // codex R1: the opened input takes focus, and emptying it keeps it open.
  await expect(sheet.getByLabel(/^Kode pos$/)).toBeFocused()
  await expect(sheet.getByLabel(/^Kode pos$/)).toHaveValue("61216")
  await sheet.getByLabel(/^Kode pos$/).fill("")
  await expect(sheet.getByLabel(/^Kode pos$/)).toBeVisible()
})
