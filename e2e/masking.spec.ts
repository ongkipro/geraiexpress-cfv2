import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"

// TASK-305: owner enables Dropship Toko in Label & Privasi → checkout shows the printed preview with the reseller brand
// → issued INV keeps the true sender behind `Lihat Pengirim Asli` (reason required).
test("Masking: Label & Privasi → Dropship Toko di kasir → lihat pengirim asli", async ({ page, context, request }, info) => {
  test.skip(info.project.name === "phone-390", "settings flow covered on tablet/desktop; phone covered by UI gates")
  const email = uniqueEmail("e2e-mask")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Mask", password: "mask-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `m${Date.now().toString(36)}`, name: "Gerai Mask", connect: true, masking: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti Nisa", phone: "081234567890", senderKind: "reseller_dropship", brandName: "TOKO HIJAB NISA" } })).json()) as { data: { item: { id: string } } }).data.item.id
  await api.post(`${APP}/api/app/contacts/senders/${s}/verify-wa`, { headers: h, data: {} })
  await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })

  await page.goto(`${APP}/pengaturan/label-privasi`)
  await page.getByText("Aktifkan masking label").click()
  await page.getByText("Dropship Toko", { exact: true }).click()
  await page.getByRole("radio", { name: "Dropship Toko" }).click()
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Pengaturan label tersimpan.")).toBeVisible()

  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await page.goto(`${APP}/kiriman/${slug}`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /TOKO HIJAB NISA/ }).click()
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await expect(page.getByRole("radio", { name: /Dropship Toko/ })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByText("Tercetak di label:").locator("..")).toContainText("TOKO HIJAB NISA")
  await page.getByLabel("Isi paket", { exact: true }).fill("Pakaian")
  await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
  await page.getByRole("button", { name: /Tandai Lunas & Cetak · Rp/ }).click()
  // The print sheet opens by itself after `& Cetak` (DEC-408): close it to read the page.
  await expect(page.getByRole("dialog", { name: "Pratinjau & Atur Cetak" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("button", { name: "Salin Resi" })).toBeVisible()
  // The WhatsApp proof of a dropship INV has no number, no true sender and no gerai address.
  const proof = decodeURIComponent((await page.getByRole("link", { name: "Kirim Bukti via WA" }).getAttribute("href"))!)
  expect(proof).toMatch(/^https:\/\/wa\.me\/\?text=Bukti kiriman INV /)
  expect(proof).not.toMatch(/81234567890|Siti|gerai|\/lacak/i)
  await page.getByRole("button", { name: "Lihat Pengirim Asli" }).click()
  await page.getByLabel("Alasan membuka data pengirim asli (dicatat)").fill("paket retur, hubungi pengirim")
  await page.getByRole("button", { name: "Buka", exact: true }).click()
  await expect(page.getByText("Pengirim asli", { exact: true }).locator("..")).toContainText("Ibu Siti Nisa")

  // Sol delta B-6: "Samarkan HP penerima untuk COD" shows in the preview under Standar Gerai exactly as it prints.
  expect((await api.post(`${APP}/api/app/settings/masking`, { headers: h, data: { offered: true, presetsEnabled: ["standar_gerai", "dropship_toko"], defaultPreset: "standar_gerai", maskRecipientOnCod: true } })).status()).toBe(200)
  const cod = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "buyer_bears_fee", codGoodsIdr: 150000, serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await page.goto(`${APP}/kiriman/${cod}`)
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await expect(page.getByText("Tercetak di label:").locator("..")).toContainText("0857****8821")
})

// Mengantar refused the Dropshipper feature earlier; the owner turned it on in Seller Web and says so here.
test("Label & Privasi: `Sudah Saya Aktifkan` only clears the refusal and keeps unsaved edits", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-dropship")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Mask", password: "mask-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `d${Date.now().toString(36)}`, name: "Gerai Dropship", connect: true, masking: true } })).status()).toBe(201)
  expect((await api.post(`${APP}/api/app/settings/masking`, { headers: h, data: { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "standar_gerai", dropshipperSync: true } })).status()).toBe(200)
  // The refusal itself needs Mengantar: only the stored state is put into the read.
  await page.route("**/api/app/settings/masking", async (route) => {
    if (route.request().method() !== "GET") return route.continue()
    const res = await route.fetch()
    const j = (await res.json()) as { data: { dropshipperState: string | null } }
    j.data.dropshipperState = "disabled"
    await route.fulfill({ response: res, json: j })
  })
  await page.goto(`${APP}/pengaturan/label-privasi`)
  await expect(page.getByText("kecuali diatur lain di Mengantar.")).toBeVisible()
  const button = page.getByRole("button", { name: "Sudah Saya Aktifkan" })
  await expect(button).toBeVisible()
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(page.viewportSize()!.width < 768 ? 44 : 36)
  await page.screenshot({ path: test.info().outputPath("dropshipper.png"), fullPage: true })
  await page.getByText("Samarkan HP penerima untuk kiriman COD").click()
  const [sent] = await Promise.all([page.waitForRequest((r) => r.url().endsWith("/settings/masking") && r.method() === "POST"), button.click()])
  expect(sent.postDataJSON()).toEqual({ dropshipperRetry: true })
  await expect(page.getByText("Akan dicoba lagi pada kiriman reseller berikutnya.")).toBeVisible()
  await expect(button).toHaveCount(0)
  await expect(page.getByRole("switch", { name: "Samarkan HP penerima untuk kiriman COD" })).toBeChecked()
  await expect(page.getByRole("button", { name: "Simpan" })).toBeVisible()
})
