import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, stubWorkspace, uniqueEmail, sideways } from "./helpers"

// TASK-310: settings sub-menu, Save bar only when dirty, NPWP masked after save, Akun Saya sessions list.
test("Pengaturan dan Akun Saya", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-atur")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Atur", password: "atur-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `s${Date.now().toString(36)}`, name: "Gerai Atur", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/pengaturan/data-usaha`)
  await expect(page.getByRole("heading", { name: "Data Usaha", level: 1 }).last()).toBeVisible()
  await expect(page.getByText("Belum disimpan", { exact: true })).toHaveCount(0)
  await page.getByLabel("Nama resmi").fill("UD Atur Jaya")
  await page.getByLabel("NPWP", { exact: true }).fill("01.234.567.8-901.234")
  await expect(page.getByText("Belum disimpan", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Perubahan tersimpan.")).toBeVisible()
  await expect(page.getByText("Tersimpan: •••••••••••1234")).toBeVisible()
  await expect(page.getByText("Belum disimpan", { exact: true })).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText("012345678901234")

  // A rejected save brings the wrong field into view and focus; `Batal` restores the saved form.
  const nib = page.getByLabel("NIB", { exact: true })
  // The toast repeats the first field message, so match the text under the field only.
  const nibError = page.locator("[data-slot=field-error]").filter({ hasText: "NIB terdiri dari 13 angka." })
  await nib.fill("123")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(nibError).toBeInViewport()
  await expect(nib).toBeFocused()
  await page.getByRole("button", { name: "Batal", exact: true }).click()
  await expect(nib).toHaveValue("")
  await expect(nibError).toHaveCount(0)

  // Unsaved edits survive another settings page (visual 08 §2.4 rule 3); a typed NPWP does not.
  if (info.project.name === "desktop-1280") {
    const rail = page.locator("[data-settings-rail]")
    await page.getByLabel("Nama merek").fill("Atur Kirim")
    await page.getByLabel("Ganti NPWP").fill("01.234.567.8-901.299")
    await rail.getByRole("link", { name: /Packing & Biaya/ }).click()
    await expect(page.getByRole("heading", { name: "Packing & Biaya", level: 1 })).toBeVisible()
    await rail.getByRole("link", { name: /Data Usaha/ }).click()
    await expect(page.getByLabel("Nama merek")).toHaveValue("Atur Kirim")
    await expect(page.getByLabel("Ganti NPWP")).toHaveValue("")
    await expect(page.getByText("Belum disimpan", { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "Batal", exact: true }).click()
    await expect(page.getByText("Belum disimpan", { exact: true })).toHaveCount(0)
  }

  // Headless Chrome cannot open the system print dialog; a real print() in the test-print iframe can stall the page and
  // swallow the next click. Stub it in every frame (init scripts also run in the srcdoc print iframes).
  await page.addInitScript(() => {
    window.print = () => undefined
  })
  await page.goto(`${APP}/pengaturan/printer`)
  // Roll 58 mm preview fits strictly within the paper box (zero horizontal overflow) with real SVG barcode & QR,
  // and Cetak Uji Contoh works for both Roll 58 mm (USB/system print iframe) and 10×15 PDF formats.
  await page.getByRole("radio", { name: /Roll 58 mm/ }).click()
  const rollPaper = page.locator('[aria-label="Pratinjau label 58 mm"]')
  await expect(rollPaper).toBeVisible()
  const rollMetrics = await rollPaper.evaluate((el) => {
    const imgs = [...el.querySelectorAll("img")]
    return {
      overflow: el.scrollWidth - el.clientWidth,
      barcodeOk: imgs.some((img) => img.alt.startsWith("Barcode ") && img.src.startsWith("data:image/svg+xml")),
      qrAlt: imgs.find((img) => img.alt.startsWith("QR lacak "))?.alt ?? "",
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  expect(rollMetrics.overflow).toBeLessThanOrEqual(1)
  expect(rollMetrics.docOverflow).toBeLessThanOrEqual(1)
  expect(rollMetrics.barcodeOk).toBe(true)
  expect(rollMetrics.qrAlt).toMatch(/^QR lacak https:\/\/.+\/lacak\/8k4m2p7$/)
  await page.getByRole("button", { name: "Cetak Uji Contoh" }).click()
  await expect(page.getByText(/Dialog cetak 58 mm dibuka/)).toBeVisible()
  await expect(page.locator('iframe[data-print-frame="roll58"]')).toHaveCount(1)

  await page.getByRole("radio", { name: /10×15 · Paket \+ Bukti/ }).click()
  await expect(page.getByText("100 × 150 mm")).toBeVisible()
  // The preview is the printed template: readable size, and the longest name and address the forms take stay whole.
  const preview = page.getByRole("img", { name: /^Pratinjau label 10×15/ })
  const drawn = async () => decodeURIComponent((await preview.getAttribute("src"))!)
  await page.getByRole("button", { name: "Alamat Panjang" }).click()
  await expect.poll(drawn).toContain("KEC. KEBAYORAN BARU, JAKARTA SELATAN")
  for (const t of ["Muhammad Abdurrahman Wahid Santoso Putra", "DKI Jakarta 12110"]) expect(await drawn()).toContain(t)
  expect((await preview.boundingBox())!.width).toBeGreaterThanOrEqual(page.viewportSize()!.width < 500 ? 270 : 390)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/pratinjau-${page.viewportSize()!.width}.png`, fullPage: true })
  await page.getByRole("button", { name: "Cetak Uji Contoh" }).click()
  await expect(page.getByText(/Dialog cetak 100 × 150 mm dibuka/)).toBeVisible()
  await expect(page.getByRole("link", { name: /Buka \/ Unduh PDF Uji/ })).toBeVisible()
  await expect(page.locator('iframe[data-print-frame="label"]')).toHaveCount(1)

  await page.getByRole("radio", { name: /10×10 · Paket saja/ }).click()
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Perubahan tersimpan.")).toBeVisible()

  await page.goto(`${APP}/akun`)
  await expect(page.getByRole("heading", { name: "Akun Saya", level: 1 })).toBeVisible()
  await expect(page.getByText("Perangkat ini", { exact: true })).toBeVisible()
  await page.getByLabel("Kata sandi saat ini").first().fill("salah-sekali-1")
  await page.getByLabel("Kata sandi baru").fill("sandi-baru-kuat-9")
  await page.getByRole("button", { name: "Ganti Kata Sandi" }).click()
  await expect(page.getByText("Kata sandi saat ini salah.").first()).toBeVisible()

  await page.goto(`${APP}/bantuan`)
  // DEC-402: the guides live on the public site only; this page names who to ask.
  await expect(page.getByRole("link", { name: "Buka Panduan" })).toHaveAttribute("href", /\/panduan$/)
  await expect(page.getByLabel("Cari panduan")).toHaveCount(0)
  expect(await sideways(page)).toBe(0)
  await expect(page.getByRole("link", { name: "Hubungi Bantuan" })).toHaveAttribute("href", "mailto:bantuan@geraiexpress.com")
  await page.getByRole("link", { name: "Buka Tiket" }).last().click()
  await expect(page.getByRole("heading", { name: "Tiket", level: 1 })).toBeVisible()
})

// DEC-242: the Pengaturan rail is a secondary sidebar — scrolling the form never moves it, and the rail scrolls on its
// own (wheel over it) without scrolling the page. Since DEC-243 the single-card rail fits a 1280×720 laptop, so the
// independent-scroll bound is proven on an ultra-short 1280×560 window.
test("Pengaturan: rail tetap diam saat form digulir dan bisa digulir sendiri", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "rail is desktop only (≥ 1024 px)")
  await page.setViewportSize({ width: 1280, height: 560 })
  const email = uniqueEmail("e2e-rail")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Rail", password: "rail-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `r${Date.now().toString(36)}`, name: "Gerai Rail", connect: true, api: true } })).status()).toBe(201)

  await page.goto(`${APP}/pengaturan/label-privasi`)
  await expect(page.getByRole("heading", { name: "Label & Privasi", level: 1 })).toBeVisible()
  // The h1 renders during loading; the page is only scrollable once the form is in.
  await expect(page.getByRole("switch", { name: "Aktifkan masking label" })).toBeVisible()
  const rail = page.locator("[data-settings-rail]")
  await expect(rail).toBeVisible()
  expect(await rail.evaluate((el) => { const s = getComputedStyle(el); return [s.position, s.overflowY, s.overscrollBehaviorY] })).toEqual(["sticky", "auto", "contain"])

  // 1. The form scrolls; the rail stays where it is (pinned under the topbar).
  // Wheel scrolling may animate: read positions only once the page has stopped moving.
  const settled = async () => {
    let prev = -1
    for (let i = 0; i < 40; i++) {
      const top = await page.evaluate(() => document.querySelector("[data-shell-scroll]")!.scrollTop)
      if (top === prev) return top
      prev = top
      await page.waitForTimeout(50)
    }
    return prev
  }
  await page.mouse.move(900, 500)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-shell-scroll]")!.scrollTop)).toBeGreaterThan(0)
  const first = await settled()
  const pinnedY = (await rail.boundingBox())!.y
  await page.mouse.wheel(0, 300)
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-shell-scroll]")!.scrollTop)).toBeGreaterThan(first)
  await settled()
  expect(Math.abs((await rail.boundingBox())!.y - pinnedY)).toBeLessThan(1)
  expect(pinnedY).toBeGreaterThanOrEqual(64)

  // 2. The rail is taller than this screen and scrolls by itself; the page does not move with it.
  expect(await rail.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  const pageTop = await settled()
  const box = (await rail.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 400)
  await expect.poll(() => rail.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  expect(await settled()).toBe(pageTop)
  await expect(page.getByRole("navigation", { name: "Menu pengaturan" }).getByRole("link", { name: /API & MCP/ })).toBeInViewport()

  // 3. Switching between Pengaturan sections (tall → short Mini-Site → Data Usaha) keeps the exact same rail DOM node
  //    mounted (no rail unmount/flicker) and shifts neither the rail nor the topbar search horizontally.
  const railNav = page.getByRole("navigation", { name: "Menu pengaturan" })
  const search = page.locator("[data-shell-search]")
  const beforeRailX = (await rail.boundingBox())!.x
  const beforeSearchX = (await search.boundingBox())!.x
  await rail.evaluate((el) => { (el as unknown as { __gxSameRail?: boolean }).__gxSameRail = true })
  await railNav.getByRole("link", { name: /Situs Gerai/ }).click()
  await expect(page.getByRole("heading", { name: "Situs Gerai", level: 1 })).toBeVisible()
  expect(await rail.evaluate((el) => (el as unknown as { __gxSameRail?: boolean }).__gxSameRail)).toBe(true)
  expect(Math.abs((await rail.boundingBox())!.x - beforeRailX)).toBeLessThan(1)
  expect(Math.abs((await search.boundingBox())!.x - beforeSearchX)).toBeLessThan(1)
  await railNav.getByRole("link", { name: /Data Usaha/ }).click()
  await expect(page.getByRole("heading", { name: "Data Usaha", level: 1 })).toBeVisible()
  expect(await rail.evaluate((el) => (el as unknown as { __gxSameRail?: boolean }).__gxSameRail)).toBe(true)
  expect(Math.abs((await rail.boundingBox())!.x - beforeRailX)).toBeLessThan(1)
})

const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64")

test("Profil Gerai: unggah logo 1:1 (max 2 MB) → logo gerai & favicon mini-site + sanitasi HP & alamat 3 baris", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "profile logo + input sanitisation checked once on desktop")
  const email = uniqueEmail("e2e-logo-profil")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Logo Profil", password: "logo-profil-kuat-1" } })
  const slug = `lp${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug, name: "Gerai Express 88", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/pengaturan/profil`)
  await expect(page.getByRole("heading", { name: "Logo gerai" })).toBeVisible()

  // Rejects > 2 MB client-side before upload.
  await page.getByLabel("Pilih logo gerai").setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 16, 1) })
  await expect(page.getByText("Ukuran gambar maksimal 2 MB.")).toBeVisible()

  // Uploads valid image → normalises to 1:1 JPEG → active immediately in card, sidebar, and mini-site favicon/logo.
  await page.getByLabel("Pilih logo gerai").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG_1PX })
  await expect(page.getByText("Logo terpasang.")).toBeVisible()
  await expect(page.getByRole("img", { name: "Logo Gerai Express 88" })).toBeVisible()

  // Reload confirms persistence from server.
  await page.reload()
  await expect(page.getByText("Logo terpasang.")).toBeVisible()

  // Input discipline: WhatsApp strips letters while keeping digits & dashes; Alamat lengkap is a 3-row textarea.
  const wa = page.getByLabel("WhatsApp gerai")
  await wa.fill("abc0812-3456-7890xyz")
  await expect(wa).toHaveValue("0812-3456-7890")
  const street = page.getByLabel("Alamat lengkap")
  await expect(street).toHaveJSProperty("tagName", "TEXTAREA")
  await expect(street).toHaveAttribute("rows", "3")

  // Delete logo cleanly via confirmation AlertDialog.
  await page.getByRole("button", { name: "Hapus", exact: true }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Ya, Hapus" }).click()
  await expect(page.getByText("Memakai logo bawaan. Unggah logo Anda sendiri.")).toBeVisible()
})

test("Pengaturan › Mengantar: sinkron otomatis aktif tanpa titik peringatan, sinkron API key, dan webhook opsional bisa dibuka", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "checked once on desktop + narrow resize")
  const email = uniqueEmail("e2e-mengantar")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Mengantar", password: "kunci-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `mg${Date.now().toString(36)}`, name: "Gerai Mengantar", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/pengaturan/mengantar`)
  await expect(page.getByRole("heading", { name: "Mengantar", level: 1 })).toBeVisible()
  await expect(page.getByText("Sinkron otomatis aktif")).toBeVisible()
  // No nagging amber dot on the Pengaturan rail when automatic polling handles updates.
  await expect(page.locator("[data-settings-rail] .bg-warn")).toHaveCount(0)
  // Webhook form is collapsed by default so normal sellers aren't forced to configure it.
  await expect(page.getByText("Menu Webhook belum ada?")).toHaveCount(0)

  // A Partner-registered gerai sees its key as stored (no empty field to fill), with the sync action beside it.
  await expect(page.getByRole("heading", { name: "API Key Mengantar" })).toBeVisible()
  await expect(page.getByText(/Tersimpan · Kunci v\d+/)).toBeVisible()
  await expect(page.getByLabel("API Key Mengantar")).toHaveCount(0)

  // Manual status poll + Partner API key sync both work inline.
  await page.getByRole("button", { name: "Periksa Status" }).click()
  await expect(page.getByText(/Tidak ada kiriman aktif|kiriman aktif diperiksa/)).toBeVisible()
  await page.getByRole("button", { name: "Sinkronkan API Key" }).click()
  await expect(page.getByText(/sudah sama dengan kunci aktif di Mengantar/)).toBeVisible()

  // Expand optional Webhook card and verify zero horizontal overflow on desktop & phone.
  await page.getByRole("button", { name: /Atur Webhook/i }).click()
  await expect(page.getByText("Menu Webhook belum ada?")).toBeVisible()
  expect(await sideways(page)).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await sideways(page)).toBeLessThanOrEqual(1)
})

test("Semua halaman ruang kerja terbuka tanpa error 'Ruang kerja tidak dapat dimuat' dan pulih otomatis jika chunk usang", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "full route sweep runs once on desktop")
  const email = uniqueEmail("e2e-sweep")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Sweep", password: "sweep-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `sw${Date.now().toString(36)}`, name: "Gerai Sweep", connect: true } })).status()).toBe(201)

  const pageErrors: string[] = []
  page.on("pageerror", (e) => pageErrors.push(e.message))

  const routes = [
    "/",
    "/kasir",
    "/kasir/cek-cepat",
    "/kasir/cek-resi",
    "/kasir/multi",
    "/kasir/shift",
    "/kiriman",
    "/kiriman/cetak-massal",
    "/kiriman/massal",
    "/kontak/pengirim",
    "/kontak/penerima",
    "/keuangan",
    "/notifikasi",
    "/akun",
    "/bantuan",
    "/status",
    "/pengaturan/profil",
    "/pengaturan/mini-site",
    "/pengaturan/data-usaha",
    "/pengaturan/ekspedisi",
    "/pengaturan/printer",
    "/pengaturan/label-privasi",
    "/pengaturan/packing",
    "/pengaturan/anggota",
    "/pengaturan/mengantar",
    "/pengaturan/api-mcp",
  ]
  for (const r of routes) {
    await page.goto(`${APP}${r}`, { waitUntil: "domcontentloaded" })
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText("Ruang kerja tidak dapat dimuat")).toHaveCount(0)
    await expect(page.getByText("Halaman ini gagal dimuat")).toHaveCount(0)
  }
  expect(pageErrors).toEqual([])

  // Upgraded Map system (LocationPinPicker): inline search, click-to-place, zoom, and Google Maps `,+` URL paste.
  // DEC-260 (TASK-726): one way first — `Pakai lokasi saya` and the map; search, paste and the numbers stay folded.
  await page.goto(`${APP}/pengaturan/profil`, { waitUntil: "domcontentloaded" })
  await expect(page.getByRole("button", { name: "Pakai lokasi saya" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Cari dari Wilayah" })).toHaveCount(0)
  const searchInput = page.getByLabel("Cari jalan, patokan, atau kecamatan di peta")
  await expect(searchInput).toBeHidden()
  await expect(page.locator("#latitude")).toBeHidden()
  const more = page.getByRole("button", { name: "Cari alamat atau isi koordinat" })
  await expect(more).toHaveAttribute("aria-expanded", "false")
  await more.click()
  await expect(more).toHaveAttribute("aria-expanded", "true")
  await expect(searchInput).toBeVisible()
  await searchInput.fill("Surabaya")
  await page.getByRole("button", { name: "Cari di Peta" }).click()
  await expect(page.locator("#latitude")).toHaveValue("-7.2575")
  await expect(page.locator("#longitude")).toHaveValue("112.7521")

  // Paste Google Maps URL with `,+` separator (previously broken).
  await page.getByLabel("Tempel link Google Maps atau koordinat").fill("https://maps.google.com/?q=-6.9456,+107.5703")
  await page.getByRole("button", { name: "Terapkan" }).click()
  await expect(page.locator("#latitude")).toHaveValue("-6.9456")
  await expect(page.locator("#longitude")).toHaveValue("107.5703")

  // Click off-center on map canvas moves the pin; zoom controls work.
  const mapCanvas = page.getByRole("application", { name: "Peta pilih titik koordinat gerai" })
  const box = (await mapCanvas.boundingBox())!
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25)
  await expect(page.locator("#latitude")).not.toHaveValue("-6.9456")
  await page.getByRole("button", { name: "Perbesar peta" }).click()
  await page.getByRole("button", { name: "Perkecil peta" }).click()

  // Beranda `Kiriman perlu tindakan` deep-link selects the `perlu_tindakan` bucket on Kendala.
  await page.goto(`${APP}/kiriman?tab=kendala&bucket=perlu_tindakan`, { waitUntil: "domcontentloaded" })
  await expect(page.getByRole("button", { name: /Perlu Tindakan/ })).toHaveAttribute("aria-pressed", "true")
  expect(pageErrors).toEqual([])
})

// TASK-716: a saved pickup kecamatan can be replaced by typing. The picker clears the area and then the postal code in
// one event; both patches must merge onto the latest form, or the stale area comes back and the text snaps back.
test("Profil Gerai: typing replaces a saved kecamatan, kelurahan fills the postal code", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-profil-area")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Profil", password: "profil-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `p${Date.now().toString(36)}`, name: "Gerai Profil", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/pengaturan/profil`)
  // TASK-741: the pickup address is Kecamatan, then Kelurahan / desa.
  const area = page.getByRole("combobox", { name: "Kecamatan" })
  const kel = page.getByRole("combobox", { name: "Kelurahan / desa" })
  const postal = page.getByLabel(/^Kode pos$/)
  await expect(area).toHaveValue(/^Kec\. /)
  await expect(kel).not.toHaveValue("")
  // The seeded profile has an area but no kode pos: the field asks for one (TASK-722; text once an area fills it).
  await postal.fill("40199")
  // A kode pos typed for an area without one stays editable (the input does not close once it is filled; codex R2).
  await expect(postal).toHaveValue("40199")
  await area.fill("sukodono")
  await expect(area).toHaveValue("sukodono")
  // Typing a new kecamatan drops the kelurahan and the old postal code; neither survives into the new area (R1 review).
  await expect(postal).toHaveCount(0)
  await expect(kel).toHaveCount(0)
  await page.getByRole("listbox", { name: "Hasil pencarian kecamatan" }).getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i }).click()
  await expect(kel).toBeFocused()
  // A namesake kecamatan (Sukodono, Sragen) never leaks into Sukodono, Sidoarjo's kelurahan search (R2 review).
  await kel.fill("baleharjo")
  await page.waitForTimeout(1500)
  await expect(page.getByRole("option", { name: /Baleharjo/i })).toHaveCount(0)
  await kel.fill("")
  await page.getByRole("listbox", { name: /^Kelurahan di Kec\. Sukodono/ }).getByRole("option", { name: /Panjunan/i }).click()
  await expect(kel).toHaveValue(/Panjunan/i)
  await expect(page.getByText(/Kode pos 61216/)).toBeVisible()
})

// TASK-835: Profil holds `Nama gerai` to the one rule of registration, names the characters it takes, and stores the
// name the way the rule reads it.
test("Profil Gerai: the name follows the rule of registration", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-profil-nama")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Nama", password: "nama-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `n${Date.now().toString(36)}`, name: "Gerai Nama", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/pengaturan/profil`)
  const nama = page.getByLabel("Nama gerai")
  const wrong = (text: string) => page.locator("[data-slot=field-error]").filter({ hasText: text })
  await expect(nama).toHaveValue("Gerai Nama")
  await expect(page.getByText("Huruf, angka, spasi, dan tanda ' - _ . @ &. Contoh: Gerai Express 88.")).toBeVisible()
  await nama.fill("Gerai Nama (Pusat)")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(wrong("Gunakan huruf, angka, spasi, dan tanda ' - _ . @ &.")).toBeVisible()
  await expect(nama).toBeFocused()
  await nama.fill("Gerai\u3164\u3164Nama")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(wrong("Gunakan huruf, angka, spasi, dan tanda ' - _ . @ &.")).toBeVisible()
  await nama.fill("  Gerai   Nama 88 ")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Perubahan tersimpan.")).toBeVisible()
  await expect(nama).toHaveValue("Gerai Nama 88")
  await page.reload()
  await expect(nama).toHaveValue("Gerai Nama 88")
})

// DEC-260 (TASK-726, visual 10 §2 H): the pickup point is `Pakai lokasi saya` and the map, which follows the chosen area
// without placing a pin; map search, paste and the two numbers wait behind one fold. On phones the save bar steps aside
// while the keyboard is open.
test("Profil Gerai: titik jemput — Pakai lokasi saya, peta ikut wilayah, cara lain terlipat", async ({ page, context, request }, info) => {
  const phone = info.project.name === "phone-390"
  await page.addInitScript(() => {
    const vv = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: innerHeight, width: innerWidth, scale: 1 })
    Object.defineProperty(window, "visualViewport", { get: () => vv })
    ;(window as unknown as { keyboard: (h: number) => void }).keyboard = (h) => {
      Object.assign(vv, { height: h })
      vv.dispatchEvent(new Event("resize"))
    }
  })
  const email = uniqueEmail("e2e-titik")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Titik", password: "titik-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `t${Date.now().toString(36)}`, name: "Gerai Titik", connect: true } })).status()).toBe(201)

  // No pin yet: the map centres on the saved area by itself (one geocode of the area label → zoom 15 on that point);
  // nothing is placed. The answer is pinned here so the expected tile is known.
  const at = { lat: -6.8915, lng: 107.6107 }
  const tile = (z: number, p: { lat: number; lng: number }) => {
    const n = 2 ** z
    const r = (p.lat * Math.PI) / 180
    return `tile.openstreetmap.org/${z}/${Math.floor(((p.lng + 180) / 360) * n)}/${Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)}.png`
  }
  let hold: Promise<void> = Promise.resolve()
  await page.route("**/api/app/geocode?**", async (route) => {
    await hold
    await route.fulfill({ json: { ok: true, data: { point: { ...at, label: "Dago, Coblong, Kota Bandung" } } } })
  })
  await page.goto(`${APP}/pengaturan/profil`)
  await expect(page.locator(`img[src$="${tile(15, at)}"]`)).toBeAttached()
  await expect(page.getByText("Klik atau geser peta untuk meletakkan pin lokasi gerai")).toBeVisible()
  const more = page.getByRole("button", { name: "Cari alamat atau isi koordinat" })
  await expect(more).toHaveAttribute("aria-expanded", "false")
  await expect(page.locator("#latitude")).toBeHidden()
  await expect(page.locator("#latitude")).toHaveValue("")

  // A manual zoom while the area answer is still on its way: the late answer neither re-centres nor re-zooms (codex R3).
  let free!: () => void
  hold = new Promise<void>((r) => (free = r))
  const late = page.waitForResponse((r) => r.url().includes("/api/app/geocode?q="))
  await page.reload()
  await page.getByRole("button", { name: "Perbesar peta" }).click()
  await expect(page.locator(`img[src*="tile.openstreetmap.org/12/"]`).first()).toBeAttached()
  free()
  await late
  await page.waitForTimeout(300)
  await expect(page.locator(`img[src*="tile.openstreetmap.org/12/"]`).first()).toBeAttached()
  await expect(page.locator(`img[src*="tile.openstreetmap.org/15/"]`)).toHaveCount(0)

  // A map search started while the area answer is on its way: the area answer arriving first moves nothing; the search
  // answer then places the pin (codex R4).
  let freeArea!: () => void
  hold = new Promise<void>((r) => (freeArea = r))
  const areaLate = page.waitForResponse((r) => r.url().includes("/api/app/geocode?q=") && !r.url().includes("Surabaya"))
  await page.reload()
  let freeSearch!: () => void
  const searchGate = new Promise<void>((r) => (freeSearch = r))
  await page.route("**/api/app/geocode?q=Surabaya", async (route) => {
    await searchGate
    await route.fulfill({ json: { ok: true, data: { point: { lat: -7.2575, lng: 112.7521, label: "Surabaya" } } } })
  })
  await page.getByRole("button", { name: "Cari alamat atau isi koordinat" }).click()
  await page.getByLabel("Cari jalan, patokan, atau kecamatan di peta").fill("Surabaya")
  await page.getByRole("button", { name: "Cari di Peta" }).click()
  freeArea()
  await areaLate
  // The search answer is still held: give the area answer time to land, then an instant count (a retrying one would
  // pass once the search answer hides a wrong move).
  await page.waitForTimeout(500)
  expect(await page.locator(`img[src*="tile.openstreetmap.org/15/"]`).count()).toBe(0)
  freeSearch()
  await expect(page.locator("#latitude")).toHaveValue("-7.2575")
  await expect(page.locator(`img[src*="tile.openstreetmap.org/15/"]`)).toHaveCount(0)
  await page.unroute("**/api/app/geocode?q=Surabaya")
  await page.getByRole("button", { name: "Hapus titik" }).click()
  await page.getByRole("button", { name: "Cari alamat atau isi koordinat" }).click()

  // A pin placed (GPS) and cleared again while the area answer is still on its way: the late answer moves nothing
  // (codex R1/R2) — the map stays at the GPS point, zoom 17.
  const gpsAt = { lat: -6.2088, lng: 106.8456 }
  let release!: () => void
  hold = new Promise<void>((r) => (release = r))
  const answered = page.waitForResponse((r) => r.url().includes("/api/app/geocode?q="))
  await page.reload()
  await context.grantPermissions(["geolocation"], { origin: new URL(page.url()).origin })
  await context.setGeolocation({ latitude: gpsAt.lat, longitude: gpsAt.lng })
  const gps = page.getByRole("button", { name: "Pakai lokasi saya" })
  if (phone) expect((await gps.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await gps.click()
  await expect(page.locator(`img[src$="${tile(17, gpsAt)}"]`)).toBeAttached()
  await page.getByRole("button", { name: "Hapus titik" }).click()
  release()
  await answered
  await page.waitForTimeout(300)
  await expect(page.locator(`img[src$="${tile(17, gpsAt)}"]`)).toBeAttached()
  await expect(page.locator(`img[src*="tile.openstreetmap.org/15/"]`)).toHaveCount(0)
  await page.unroute("**/api/app/geocode?**")
  await gps.click()
  await expect(page.getByRole("link", { name: /Cek di Google Maps/ })).toBeVisible()
  await more.click()
  await expect(page.locator("#latitude")).toHaveValue("-6.2088")
  await expect(page.locator("#longitude")).toHaveValue("106.8456")

  // A rejected coordinate behind a closed fold: the fold opens and focus lands on the field to fix (codex R1).
  await page.locator("#longitude").fill("")
  await more.click()
  await expect(more).toHaveAttribute("aria-expanded", "false")
  await page.getByRole("button", { name: /^Simpan/ }).last().click()
  await expect(more).toHaveAttribute("aria-expanded", "true")
  await expect(page.locator("#longitude")).toBeFocused()
  await expect(page.locator("#longitude")).toHaveAccessibleDescription(/Isi latitude dan longitude sekaligus/)
  await page.locator("#longitude").fill("106.8456")
  await page.locator("#longitude").blur()

  if (phone) {
    // The save bar (dirty form) steps aside while the keyboard is open, and is back after it closes.
    const bar = page.locator("[data-commit-bar]")
    await expect(bar).toBeVisible()
    await page.locator("#street").focus()
    await page.evaluate(() => (window as unknown as { keyboard: (h: number) => void }).keyboard(380))
    await expect(bar).toBeHidden()
    await page.evaluate(() => (window as unknown as { keyboard: (h: number) => void }).keyboard(innerHeight))
    await expect(bar).toBeVisible()
  }
})

// TARIF-06 (spec 04 §1): the preferred pickup hour saves at once and comes back after a reload.
test("Ekspedisi Aktif: Jam jemput utama", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  let hour: number | null = null
  await page.route("**/api/app/settings/couriers", (r) => r.fulfill({ json: { ok: true, data: { pickupHour: hour, items: [{ courierCode: "JT", name: "J&T Express", enabled: true, pickupMode: "scheduled_pickup", pickupOptions: ["scheduled_pickup", "drop_off_only"], services: [{ serviceCode: "JT", name: "J&T Express", serviceClass: "regular", cod: true, discount: { assignedBps: 2000, observedBps: 2000, state: "sesuai" } }, { serviceCode: "JTEco", name: "J&T ECO", serviceClass: "regular", cod: true, discount: { assignedBps: 2500, observedBps: null, offered: false, state: "selisih" } }], note: null }, { courierCode: "SiCepat", name: "SiCepat", enabled: true, pickupMode: "scheduled_pickup", pickupOptions: ["scheduled_pickup"], services: [{ serviceCode: "SiCepat", name: "SiCepat Reguler", serviceClass: "regular", cod: true, discount: { assignedBps: 2000, observedBps: null, offered: false, state: "selisih" } }], note: null }] } } }))
  await page.route("**/api/app/settings/pickup-hour", (r) => {
    hour = (r.request().postDataJSON() as { hour: number | null }).hour
    return r.fulfill({ json: { ok: true, data: { pickupHour: hour } } })
  })
  await page.goto(`${APP}/pengaturan/ekspedisi`)
  const field = page.getByRole("combobox", { name: "Jam jemput utama" })
  await expect(page.getByText("diskon 20% · sesuai")).toBeVisible()
  await expect(field).toHaveText("Secepatnya")
  // Not served at the pickup point: no row and no chip, one line names the courier (DEC-396).
  await expect(page.getByText("Tidak melayani titik jemput Anda: SiCepat.")).toBeVisible()
  await expect(page.getByText("1 dari 1 aktif")).toBeVisible()
  await expect(page.getByText("J&T ECO")).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("ekspedisi.png"), fullPage: true })
  await expect(page.getByText("Dipakai bila kiriman dibuat minimal 2 jam sebelumnya. Bila tidak, dipakai jadwal terdekat berikutnya. Kurir belum tentu datang tepat pada jam itu.")).toBeVisible()
  if (isPhone(info)) expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  // In a narrow list the switch stands at the end of the courier's title row.
  if (isPhone(info)) {
    const name = (await page.getByText("J&T Express", { exact: true }).filter({ visible: true }).boundingBox())!
    const toggle = (await page.getByRole("switch", { name: "Aktifkan J&T Express" }).boundingBox())!
    expect(Math.abs(toggle.y + toggle.height / 2 - (name.y + name.height / 2))).toBeLessThanOrEqual(4)
    expect(toggle.x).toBeGreaterThan(name.x + name.width)
  }
  await field.click()
  await expect(page.getByRole("option")).toHaveCount(10)
  await page.getByRole("option", { name: "16.00 WIB" }).click()
  await expect(field).toHaveText("16.00 WIB")
  expect(hour).toBe(16)
  await page.reload()
  await expect(field).toHaveText("16.00 WIB")
  expect(await sideways(page)).toBe(0)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/jam-jemput-${info.project.name}.png`, fullPage: true })
  await field.click()
  await page.getByRole("option", { name: "Secepatnya" }).click()
  await expect(field).toHaveText("Secepatnya")
  expect(hour).toBeNull()
})

// TASK-876 (DEC-387): Pengaturan > Situs Gerai customization, live preview, inline calendar, validation, and unblock.
test("Situs Gerai: susunan bagian, contoh langsung, warna, jam, kalender, FAQ, 422, buka blokir, simpan (DEC-387)", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const wide = page.viewportSize()!.width >= 1280
  let savedSitus: Record<string, unknown> = {
    color: "biru", tagline: null, notice: null, zone: "WIB", hours: null, closedDates: [], cutoff: null,
    landmark: null, services: [], photos: [], faq: [], instagram: null, tiktok: null, mapsLink: null,
    showPacking: false, showCouriers: true, booking: true,
  }
  let blocked = [{ id: "blk-1", phone: "08••••••3344", until: Date.now() + 90 * 86_400_000 }]
  const packing = [{ name: "Bubble wrap", priceIdr: 3000 }]
  let rejectOnce = true
  let postedBody: Record<string, unknown> | null = null
  let unblockedId: string | null = null

  await page.route("**/api/app/custom-domain", (r) => r.fulfill({ json: { ok: true, data: { pro: false, platformHost: "berkah.geraimitra.localhost", cnameTarget: "proxy.geraiexpress.com", primaryHost: "berkah.geraimitra.localhost", domains: [] } } }))
  await page.route("**/api/app/settings", (r) => r.fulfill({ json: { ok: true, data: { profile: { name: "Gerai Berkah Jaya", whatsapp: "0812-3456-7890", openingHours: "Senin–Sabtu 08.00–21.00", areaId: "a1", areaLabel: "Dago, Coblong, Kota Bandung", street: "Jl. Contoh No. 12", postalCode: "40135", logoMediaId: null, latitude: null, longitude: null }, business: {}, receipt: { defaultLabelFormat: "100x150", unboxingRemark: "", showCommission: false }, packing: { items: [], serviceFeeEnabled: false, serviceFeeIdr: null }, cashierMayPay: false } } }))
  await page.route("**/api/app/settings/couriers", (r) => r.fulfill({ json: { ok: true, data: { pickupHour: null, items: [{ courierCode: "JT", name: "J&T Express", enabled: true, pickupMode: "scheduled_pickup", pickupOptions: ["scheduled_pickup"], services: [], note: null }] } } }))
  await page.route("**/api/app/settings/situs", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { ok: true, data: { situs: savedSitus, photos: [], packing, blocked } } })
    postedBody = r.request().postDataJSON() as Record<string, unknown>
    if (rejectOnce) {
      rejectOnce = false
      return r.fulfill({
        status: 422,
        json: {
          ok: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Periksa kembali isian yang ditandai.",
            field_errors: {
              "hours.0": "Jam tutup harus setelah jam buka.",
              "faq.0.a": "Isi jawaban, maksimal 240 huruf tanpa tautan.",
              "notice.until": "Tanggal tidak valid.",
            },
          },
        },
      })
    }
    savedSitus = postedBody
    return r.fulfill({ json: { ok: true, data: { situs: savedSitus, photos: [], packing, blocked } } })
  })
  await page.route("**/api/app/settings/situs/unblock", (r) => {
    unblockedId = (r.request().postDataJSON() as { id: string }).id
    blocked = []
    return r.fulfill({ json: { ok: true, data: { situs: savedSitus, photos: [], packing, blocked } } })
  })

  await page.goto(`${APP}/pengaturan/mini-site`)
  await expect(page.getByRole("heading", { name: "Situs Gerai", level: 1 })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Warna Situs", exact: true })).toBeVisible()
  await expect(page.getByText("0 dari 8 terisi")).toBeVisible()
  await expect(page.getByText("Isi berikutnya: jam buka")).toBeVisible()

  // Exact section order required by work order.
  const headings = await page.locator("main h2").allInnerTexts()
  expect(headings).toEqual([
    "Alamat situs gerai", "Poster QR loket", "Tampilan di Google", "Gerai Terdekat", "Warna Situs", "Profil & Foto", "Jam & Lokasi",
    "Layanan", "Info & Tanya Jawab", "Sosial", "Kirim dari Rumah", "Domain Sendiri",
  ])
  // No platform date input or native select.
  expect(await page.locator('input[type="date"], select').count()).toBe(0)

  // Live preview beside form on desktop, behind inline toggle on phone/tablet.
  if (wide) {
    await expect(page.locator("[data-situs-preview]").filter({ visible: true })).toHaveCount(1)
  } else {
    await expect(page.locator("[data-situs-preview]").filter({ visible: true })).toHaveCount(0)
    await page.getByRole("button", { name: "Lihat Contoh" }).click()
    await expect(page.locator("[data-situs-preview]").filter({ visible: true })).toHaveCount(1)
  }

  // Phones: every section is folded until it is opened; only the colour choice stays in view.
  if (page.viewportSize()!.width < 768) {
    await expect(page.getByRole("radio", { name: "Hijau" })).toBeVisible()
    await expect(page.getByLabel("Kalimat singkat")).toBeHidden()
    for (const name of ["Profil & Foto", "Jam & Lokasi", "Info & Tanya Jawab", "Kirim dari Rumah"]) {
      const head = page.getByRole("button", { name, exact: true })
      expect((await head.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await head.click()
      await expect(head).toHaveAttribute("aria-expanded", "true")
    }
  }

  // Edit colour + tagline → live preview & completeness update before save.
  await page.getByRole("radio", { name: "Hijau" }).click()
  await page.getByLabel("Kalimat singkat").fill("Kirim cepat & bantu packing")
  await expect(page.getByText("1 dari 8 terisi")).toBeVisible()
  await expect(page.locator("[data-situs-preview]").filter({ visible: true })).toContainText("Kirim cepat & bantu packing")
  // Pattern B switch inside settings preview works with sample data and zero extra requests.
  const pv = page.locator("[data-situs-preview]").filter({ visible: true }), psw = pv.getByRole("group", { name: "Pilihan layanan loket contoh" })
  let previewReqs = 0
  const watchReq = () => { previewReqs++ }
  page.on("request", watchReq)
  await psw.getByRole("button", { name: "Cek Ongkir" }).click()
  await pv.getByRole("button", { name: "5 kg" }).click()
  await expect(pv).toContainText("5 kg")
  await expect(pv).toContainText("Harga contoh")
  await psw.getByRole("button", { name: "Cek Resi" }).click()
  await expect(pv).toContainText("INV CONTOH1")
  await psw.getByRole("button", { name: "Datang ke Gerai" }).click()
  page.off("request", watchReq)
  expect(previewReqs).toBe(0)

  // Schedule: init → copy Monday to all days.
  await page.getByRole("button", { name: "Atur Jam per Hari" }).click()
  await expect(page.getByText("2 dari 8 terisi")).toBeVisible()
  await page.getByRole("button", { name: "Salin Senin ke semua hari" }).click()
  await expect(page.getByRole("switch", { name: "Minggu buka" })).toBeChecked()

  // Inline DayCalendar (no native date input).
  await page.getByRole("button", { name: "Tambah Tanggal Libur" }).click()
  await expect(page.locator("[data-slot=calendar]")).toBeVisible()
  await page.locator("[data-slot=calendar] button[data-day]:not([disabled])").first().click()
  await expect(page.locator("[data-slot=calendar]")).toHaveCount(0)

  // Insert example FAQ chip (empty answer) and test 422 field errors.
  await page.getByRole("button", { name: "+ Apakah bisa bantu packing?" }).click()
  await expect(page.getByText("3 dari 8 terisi")).toBeVisible()
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Jam tutup harus setelah jam buka.")).toBeVisible()
  await expect(page.getByText("Isi jawaban, maksimal 240 huruf tanpa tautan.")).toBeVisible()
  await expect(page.getByText("Tanggal tidak valid.")).toBeVisible()

  // Fill answer and save successfully.
  await page.locator("#faq-a-0").fill("Ya, kami bantu packing bubble wrap dan kardus.")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByRole("button", { name: "Simpan" })).toHaveCount(0)
  expect(postedBody?.color).toBe("hijau")
  expect(postedBody?.tagline).toBe("Kirim cepat & bantu packing")

  // Unblock masked number.
  await expect(page.getByText("08••••••3344")).toBeVisible()
  await page.getByRole("button", { name: "Buka Blokir" }).click()
  await expect.poll(() => unblockedId).toBe("blk-1")
  await expect(page.getByText("Belum ada nomor yang diblokir.")).toBeVisible()

  expect(await sideways(page), info.project.name).toBeLessThanOrEqual(0)
})

test("Pengaturan: yang diubah selama penyimpanan berjalan tidak hilang (Profil, Label & Privasi)", async ({ page }) => {
  await stubWorkspace(page, "gerai_admin")
  const settings = { profile: { name: "Gerai Contoh", whatsapp: "08xx-xxxx-0001", openingHours: "Senin 08.00", areaId: "a1", areaLabel: "Dago, Coblong, Kota Bandung", street: "Jl. Contoh No. 12", postalCode: "40135", logoMediaId: null, latitude: null, longitude: null }, business: {}, receipt: {}, packing: { items: [], serviceFeeEnabled: false, serviceFeeIdr: null }, cashierMayPay: false }
  const masking = { platformEnabled: true, offered: true, presetsEnabled: [], defaultPreset: "standar_gerai", maskRecipientOnCod: false, dropshipperSync: false, dropshipperState: null, dailyQuota: null }
  let answer = () => {}
  const held = () => new Promise<void>((r) => (answer = r))
  await page.route("**/api/app/settings", (r) => r.fulfill({ json: { ok: true, data: settings } }))
  await page.route("**/api/app/settings/profile", async (r) => {
    await held()
    Object.assign(settings.profile, { openingHours: (r.request().postDataJSON() as { openingHours: string }).openingHours })
    return r.fulfill({ json: { ok: true, data: settings } })
  })
  await page.route("**/api/app/settings/masking", async (r) => {
    if (r.request().method() === "POST") {
      await held()
      Object.assign(masking, r.request().postDataJSON())
    }
    return r.fulfill({ json: { ok: true, data: masking } })
  })
  const save = page.getByRole("button", { name: "Simpan", exact: true })
  const saving = page.getByRole("button", { name: "Menyimpan…" })

  await page.goto(`${APP}/pengaturan/profil`)
  const hours = page.getByLabel("Jam buka")
  await hours.fill("Selasa 09.00")
  await save.click()
  await expect(saving).toBeVisible()
  await hours.fill("Selasa 09.00-17.00")
  answer()
  await expect(save).toBeEnabled()
  await expect(hours).toHaveValue("Selasa 09.00-17.00")
  await save.click()
  await expect(saving).toBeVisible()
  answer()
  // Nothing typed meanwhile: saved, and the save bar goes.
  await expect(page.getByText("Belum disimpan")).toHaveCount(0)
  await expect(hours).toHaveValue("Selasa 09.00-17.00")

  await page.goto(`${APP}/pengaturan/label-privasi`)
  const cod = page.getByRole("switch", { name: "Samarkan HP penerima untuk kiriman COD" })
  const dropship = page.getByRole("switch", { name: /^Kirim nama toko reseller ke Mengantar/ })
  await cod.click()
  await save.click()
  await expect(saving).toBeVisible()
  await dropship.click()
  answer()
  await expect(save).toBeEnabled()
  await expect(cod).toBeChecked()
  await expect(dropship).toBeChecked()
})
