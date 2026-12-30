import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// TASK-304 + DEC-237: walk-in checkout end to end on the single-screen POS (`/kasir`: quote → courier → sender /
// recipient → Tunai → Tandai Lunas & Cetak → AWB without leaving the page), timed from opening /kasir to the issued
// AWB: the scripted path must finish in < 45 s (spec 03 Path B). The INV page then shows the same issued shipment.
test("Checkout: kasir → INV → lunas tunai → resi terbit (< 45 s)", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-checkout")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Checkout", password: "checkout-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `c${Date.now().toString(36)}`, name: "Gerai Checkout", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti Nisa", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  await api.post(`${APP}/api/app/contacts/senders/${s}/verify-wa`, { headers: h, data: {} })
  await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })

  const started = Date.now()
  await page.goto(`${APP}/kasir`)
  // DEC-251A: 1 · 2 · 3 first — the recipient's district becomes the destination and the quote runs by itself.
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  // Supervisor pre-review: `Ganti` on the recipient drops its district, the rates and the chosen courier at once.
  await page.locator('[aria-labelledby="pihak-recipients"]').getByRole("button", { name: "Ganti" }).click()
  await expect(page.getByRole("radiogroup", { name: "Pilih ekspedisi" })).toHaveCount(0)
  await expect(page.locator('[aria-labelledby="pilih-ekspedisi"]')).not.toContainText("Tujuan:")
  // TASK-729: the panel names what keeps the quote from running and offers no manual button meanwhile.
  await expect(page.locator("[data-quote-missing]")).toHaveText("Perlu dilengkapi: tujuan.")
  await expect(page.getByRole("main").getByRole("button", { name: /^(Cek Ongkir|Hitung Ulang)$/ })).toHaveCount(0)
  await expect(page.getByText("Pilih ekspedisi dulu.")).toBeVisible()
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveAttribute("aria-checked", "true")
  await page.getByLabel("Isi paket", { exact: true }).fill("Pakaian")
  await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
  await page.getByRole("button", { name: "Tunai" }).click()
  await page.getByLabel("Uang diterima").fill("20000")
  await expect(page.getByText("Kembalian Rp 7.500")).toBeVisible()
  // DEC-237: the POS summary column (with the amount in the primary) starts at 1024 px; below it the sticky bar.
  const wide = (page.viewportSize()?.width ?? 0) >= 1024
  await page.getByRole("button", { name: wide ? /Tandai Lunas & Cetak · Rp 12\.500/ : "Tandai Lunas & Cetak" }).click()
  await expect(page.getByText("Resi terbit").first()).toBeVisible()
  await expect(page.getByText(/Resi JT\d{10}/)).toBeVisible()
  // `& Cetak` opens the print sheet by itself (first print, change in sight); closed here to go on with the page.
  const printSheet = page.getByRole("dialog", { name: /Cetak/ })
  await expect(printSheet).toBeVisible()
  await expect(printSheet.getByText("Kembalian Rp 7.500")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(printSheet).toHaveCount(0)
  await expect(page.getByText("Lunas", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Tambah Paket Pengirim Ini" })).toBeVisible()
  // The proof for the sender's WhatsApp is the same link here and on the INV page.
  const proof = page.getByRole("link", { name: "Kirim Bukti via WA" })
  const proofUrl = (await proof.getAttribute("href"))!
  expect(proofUrl).toMatch(/^https:\/\/wa\.me\/6281234567890\?text=/)
  expect(decodeURIComponent(proofUrl)).toMatch(/Resi: JT\d{10}\nTagihan di loket: Rp 12\.500 \(tercatat lunas\)\nLacak paket: https:\/\/[^/]+\/lacak\?q=[0-9A-Z]{7}$/)
  expect(Date.now() - started).toBeLessThan(45_000)
  await expect(page).toHaveURL(/\/kasir$/)
  if (wide) {
    // Kiriman Satuan in the sidebar keeps an issued, never-printed INV on screen (no blank form, no second payment).
    await page.getByRole("navigation", { name: "Menu utama" }).getByRole("link", { name: "Kiriman Satuan" }).click()
    await expect(page.getByText("Selesaikan kiriman ini dulu", { exact: false })).toBeVisible()
    await expect(page.getByText(/Resi JT\d{10}/)).toBeVisible()
  }
  await page.getByRole("link", { name: /Buka INV [0-9A-Z]{7}/ }).click()
  await expect(page).toHaveURL(/\/kiriman\/[0-9a-z]{7}$/)
  await expect(page.getByText(/^JT\d{10}$/).first()).toBeVisible()
  await expect(proof).toHaveAttribute("href", proofUrl)
})

// DEC-237 (Sol R1 #4): a brand-new sender is added and WhatsApp-verified on the POS, then a COD shipment is issued
// without leaving /kasir.

// TASK-730: on its own so the timed checkout above measures only the checkout.
test("Kasir: Detail Paket tidak bergeser saat titik jemput dan daftar kontak selesai dimuat", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-checkout")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Checkout", password: "checkout-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `c${Date.now().toString(36)}`, name: "Gerai Checkout", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti Nisa", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  await api.post(`${APP}/api/app/contacts/senders/${s}/verify-wa`, { headers: h, data: {} })
  await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })

  // TASK-730: the pickup chip arrives ~100 ms and the contact lists ~300 ms after load. `Detail Paket` below them
  // must not jump when they do (a late title, a short "Memuat…" row and a late chip moved it mid-click and taps on
  // its toggles were lost). Three recipients: the reserved space must fit a list, not just one row.
  for (const name of ["Dewi Lestari", "Agus Salim"]) await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name, phone: `0857123488${name.length}`, street: "Jl. Tebet Barat No. 15", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })
  const rows = page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button")
  await page.goto(`${APP}/kasir`)
  await expect(rows).toHaveCount(3) // first visit: this tab now knows the list sizes
  const gate = async (glob: string) => {
    let open = () => {}
    const held = new Promise<void>((r) => (open = r))
    await page.route(glob, async (route) => { await held; await route.continue() })
    return () => open()
  }
  const openPos = await gate("**/api/app/pos-config")
  const openContacts = await gate("**/api/app/contacts/*?q=")
  await page.reload()
  const top = () => page.locator("#paket-judul").evaluate((e) => e.getBoundingClientRect().top + window.scrollY)
  await expect(page.getByText("Memuat penerima…")).toBeVisible()
  await expect(page.locator("[data-pickup-chip][data-loading]")).toBeVisible()
  const t0 = await top()
  openPos()
  await expect(page.locator("[data-pickup-chip]:not([data-loading])")).toBeVisible()
  const t1 = await top()
  // On phones the address may wrap to a second line (accepted, visual 05 §1.1); from 768 px the chip is one line.
  if (!isPhone(info)) expect(Math.abs(t1 - t0)).toBeLessThanOrEqual(4)
  openContacts()
  await expect(rows).toHaveCount(3)
  await expect(page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ })).toBeVisible()
  expect(Math.abs((await top()) - t1)).toBeLessThanOrEqual(4)
})

test("Checkout COD: pengirim baru diverifikasi di layar kasir → resi terbit", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-codpos")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu COD", password: "codpos-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `k${Date.now().toString(36)}`, name: "Gerai COD", connect: true } })).status()).toBe(201)
  await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })

  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "COD Barang" }).click()
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await page.getByLabel("Harga barang (COD)").fill("150000")
  await page.getByRole("radio", { name: /^J&T Express/ }).click()

  await page.getByRole("button", { name: "Pengirim baru" }).click()
  // DEC-260 (TASK-725): on phones the new contact unfolds inside its card instead of a sheet.
  const sheet = info.project.name === "phone-390" ? page.locator("[data-inline-contact]") : page.getByRole("dialog")
  await sheet.getByLabel("Nama pengirim").fill("Pak Budi Santoso")
  await sheet.getByLabel("Nomor WhatsApp").fill("081377776666")
  await sheet.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Pak Budi Santoso").first()).toBeVisible()
  await page.getByRole("button", { name: "Pengirim sudah menerima" }).click()
  await expect(page.getByText("WhatsApp terverifikasi di loket")).toBeVisible()

  if (info.project.name === "phone-390") {
    // While a contact form is open the card's contact is being replaced: checkout waits (codex R1).
    const issue = page.locator("[data-commit-bar]").getByRole("button", { name: /Simpan & Cetak/ })
    await expect(issue).toBeEnabled()
    await page.getByRole("button", { name: "Penerima baru" }).click()
    await expect(issue).toBeVisible()
    await expect(issue).toBeDisabled()
    // The open form can be screens above the bar: the bar says why the button is grey.
    const why = page.locator("[data-commit-bar]").getByText("Simpan atau batalkan dulu formulir kontak baru.")
    await expect(why).toBeVisible()
    await page.locator("[data-inline-contact]").getByRole("button", { name: "Batal" }).click()
    await expect(issue).toBeEnabled()
    await expect(why).toHaveCount(0)
  }
  await page.getByLabel("Isi paket", { exact: true }).fill("Pakaian")
  await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
  await page.getByRole("button", { name: /Simpan & Cetak/ }).last().click()
  await expect(page.getByText("Resi terbit").first()).toBeVisible()
  await expect(page.getByText(/Resi JT\d{10}/)).toBeVisible()
  // The courier collects everything: the counter has nothing left to ask for.
  await expect(page.getByText("Tanpa tagihan", { exact: true })).toBeVisible()
})

test("Kasir popup Tambah Penerima: tidak tutup saat klik luar, Batal menutup, cari kecamatan → kelurahan → kode pos otomatis", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "modal + 2-col sticky flow checked once on desktop")
  const email = uniqueEmail("e2e-kasir-popup")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Popup", password: "popup-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `p${Date.now().toString(36)}`, name: "Gerai Popup", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir`)
  // 2-column layout: right sticky summary sits beside the left input column on desktop (x > left column's x).
  const leftBox = (await page.locator('[aria-labelledby="pihak-senders"]').boundingBox())!
  const rightBox = (await page.locator('[aria-labelledby="ringkasan-judul"]').boundingBox())!
  expect(rightBox.x).toBeGreaterThan(leftBox.x + leftBox.width - 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  // Open Tambah Penerima popup, fill partial data, click outside backdrop → popup MUST stay open & preserve data.
  await page.getByRole("button", { name: "Penerima baru" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("Nama penerima").fill("Dian Kusuma")
  await dialog.getByLabel("Nomor HP penerima").fill("085611223344")
  await page.mouse.click(8, 8)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel("Nama penerima")).toHaveValue("Dian Kusuma")

  // Explicit Batal closes the popup.
  await dialog.getByRole("button", { name: "Batal" }).click()
  await expect(dialog).toBeHidden()

  // Reopen, search Kecamatan ("sukodono") → pick Sidoarjo group (2 kelurahan) → narrow Kelurahan ("panj") → Kode pos auto-fills 61216!
  await page.getByRole("button", { name: "Penerima baru" }).click()
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("Nama penerima").fill("Dian Kusuma")
  await dialog.getByLabel("Nomor HP penerima").fill("085611223344")
  // TASK-722: one Wilayah field — the kecamatan becomes a chip in it and its kelurahan are listed in place.
  const areaInput = dialog.getByLabel("Wilayah tujuan")
  await areaInput.fill("sukodono")
  await page.getByRole("listbox", { name: "Hasil pencarian wilayah" }).getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i }).click()
  await expect(areaInput).toBeFocused()
  await expect(page.locator('button[aria-label="Ganti kecamatan (Kec. Sukodono)"]')).toBeVisible()
  await areaInput.fill("panj")
  await page.getByRole("listbox", { name: "Hasil pencarian kelurahan" }).getByRole("option", { name: /Panjunan/i }).click()
  await expect(areaInput).toHaveValue(/Panjunan/i)
  await expect(dialog.getByText(/Kode pos 61216/)).toBeVisible()
  await dialog.getByLabel("Alamat lengkap").fill("Jl. Raya Panjunan No. 22 RT 02 RW 01")
  await dialog.getByRole("button", { name: "Simpan" }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[aria-labelledby="pihak-recipients"]')).toContainText("Dian Kusuma")
  await expect(page.locator('[aria-labelledby="pihak-recipients"]')).toContainText("61216")
  // Auto-quote runs for the newly added recipient's exact subdistrict.
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toBeVisible({ timeout: 20_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  // Zero-match search in Pengirim / Penerima offers 1-click create CTA that prefills name or phone into ContactDialog.
  await page.getByLabel("Cari pengirim").fill("Toko Baru Nusantara")
  await expect(page.getByText(/belum tercatat di gerai/i)).toBeVisible()
  await page.getByRole("button", { name: /Daftarkan “Toko Baru Nusantara” Sekarang/i }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel("Nama pengirim")).toHaveValue("Toko Baru Nusantara")
  await dialog.getByRole("button", { name: "Batal" }).click()
  await expect(dialog).toBeHidden()

  await page.locator('[aria-labelledby="pihak-recipients"]').getByRole("button", { name: "Ganti" }).click()
  await page.getByLabel("Cari penerima").fill("081999887766")
  await page.getByRole("button", { name: /Daftarkan “081999887766” Sekarang/i }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel("Nomor HP penerima")).toHaveValue("081999887766")

  // Rotating to a phone width keeps the open form where it is, with what was typed (codex R1: no remount mid-entry);
  // zero horizontal overflow.
  await page.setViewportSize({ width: 390, height: 700 })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel("Nomor HP penerima")).toHaveValue("081999887766")
  await expect(page.locator("[data-inline-contact]")).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  await dialog.getByRole("button", { name: "Batal" }).click()
  // Opened at phone width, the next one unfolds in the card.
  await page.getByRole("button", { name: "Penerima baru" }).click()
  await expect(page.locator("[data-inline-contact]")).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await page.locator("[data-inline-contact]").getByRole("button", { name: "Batal" }).click()
  await expect(page.locator("[data-inline-contact]")).toHaveCount(0)
  // Folding it away returns focus to the `Penerima Baru` button (codex R1).
  await expect(page.getByRole("button", { name: "Penerima baru" })).toBeFocused()
})
