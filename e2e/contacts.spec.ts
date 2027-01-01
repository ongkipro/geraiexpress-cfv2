import { expect, test } from "./fixtures"
import { APP, lastMail, stubWorkspace, uniqueEmail, sideways } from "./helpers"

// TASK-302: add a reseller sender, confirm WhatsApp at the counter, then a recipient with area search.
test("Kontak: tambah pengirim reseller, verifikasi WA, tambah penerima", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "one viewport is enough for the flow; gates cover 390/768")
  const email = uniqueEmail("e2e-kontak")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kontak", password: "kontak-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `k${Date.now().toString(36)}`, name: "Gerai Kontak" } })).status()).toBe(201)

  await page.goto(`${APP}/kontak/pengirim`)
  await expect(page.getByText("Belum ada pengirim")).toBeVisible()
  await page.getByRole("button", { name: "Tambah Pengirim" }).first().click()
  await page.getByRole("button", { name: "Dropship", exact: true }).click()
  await page.getByLabel("Nama pengirim").fill("Ibu Siti Nisa")
  await page.getByLabel("Nomor WhatsApp").fill("0812 3456 7890")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Toko reseller wajib punya nama toko untuk label.").first()).toBeVisible()
  await page.getByLabel("Nama toko tercetak di label").fill("TOKO HIJAB NISA")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByRole("cell", { name: /TOKO HIJAB NISA/ })).toBeVisible()
  await page.getByRole("button", { name: "Ubah" }).click()
  await expect(page.getByRole("link", { name: "Kirim pesan uji" })).toHaveAttribute("href", /wa\.me\/6281234567890/)
  await page.getByRole("button", { name: "Pengirim sudah menerima" }).click()
  await expect(page.getByText("WhatsApp terverifikasi di loket")).toBeVisible()
  await page.keyboard.press("Escape")

  await page.goto(`${APP}/kontak/penerima`)
  await page.getByRole("button", { name: "Tambah Penerima" }).first().click()
  await page.getByLabel("Nama penerima").fill("Rina Kartika")
  await page.getByLabel("Nomor HP penerima").fill("+62 857-1234-8821")
  await page.getByLabel("Kecamatan", { exact: true }).fill("dago")
  // A kelurahan name fills both fields at once.
  await page.getByRole("option", { name: /Dago, Kec\. Coblong/ }).click()
  await expect(page.getByLabel("Kelurahan / desa")).toHaveValue("Dago")
  await expect(page.getByText(/Kode pos 40135/)).toBeVisible()
  await page.getByLabel("Alamat lengkap").fill("Jl. Dago Asri No. 14")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByRole("cell", { name: /085712348821/ })).toBeVisible()
  await expect(page.getByText("Riwayat baru").first()).toBeVisible()

  // Open recipient detail (full unmasked phone visible) → 1-click Buat Kiriman prefills recipient in Kasir.
  await page.getByRole("link", { name: "Rina Kartika" }).first().click()
  await expect(page).toHaveURL(/\/kontak\/penerima\/.+/)
  await expect(page.getByText("No. HP: 085712348821")).toBeVisible()
  await page.locator("main").getByRole("link", { name: "Buat Kiriman" }).first().click()
  await expect(page).toHaveURL(/\/kasir\?penerima=/)
  // The counter loads on demand, so the contact page stays for a moment after the address changed.
  await expect(page.getByRole("heading", { name: "Rina Kartika" })).toHaveCount(0)
  await expect(page.getByText("Rina Kartika", { exact: true })).toBeVisible()
  await expect(page.getByText(/085712348821 · Dago, Coblong/)).toBeVisible()
})

// Deposit Reseller was removed: the owner sees no deposit figure on the sender list or detail page.
test("Kontak: daftar dan detail pengirim tanpa angka deposit", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-tanpa-deposit")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kontak", password: "kontak-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `d${Date.now().toString(36)}`, name: "Gerai Kontak" } })).status()).toBe(201)
  expect((await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti Nisa", phone: "081234567890", senderKind: "reseller_dropship", brandName: "TOKO HIJAB NISA" } })).status()).toBe(201)

  await page.goto(`${APP}/kontak/pengirim`)
  await expect(page.locator("main").getByText(/TOKO HIJAB NISA/).filter({ visible: true }).first()).toBeVisible()
  await expect(page.locator("main")).not.toContainText("Deposit")
  await page.locator("main").getByRole("link", { name: /Ibu Siti Nisa|TOKO HIJAB NISA/ }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/kontak\/pengirim\/.+/)
  await expect(page.getByText(/WhatsApp: 081234567890/)).toBeVisible()
  await expect(page.locator("main")).not.toContainText("Deposit")
})

// IAM-11 `Hapus Data Pribadi`: an archived contact is found under Arsip, erased after one AlertDialog, and stays unusable.
test("Kontak: hapus data pribadi dari arsip, permanen dan tidak bisa dipakai lagi", async ({ page, context, request }, info) => {
  test.skip(!["phone-390", "desktop-1280"].includes(info.project.name), "phone and desktop cover both layouts")
  const email = uniqueEmail("e2e-hapus-data")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kontak", password: "kontak-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `h${Date.now().toString(36)}`, name: "Gerai Kontak" } })).status()).toBe(201)
  const add = async (path: string, data: object) => ((await (await api.post(`${APP}/api/app/contacts/${path}`, { headers: h, data })).json()) as { data: { item: { id: string } } }).data.item.id
  const main = page.locator("main")
  const contacts = [
    { path: "senders", list: "pengirim", name: "Ibu Siti Nisa", phone: "081234567890", id: await add("senders", { name: "Ibu Siti Nisa", phone: "081234567890" }) },
    { path: "recipients", list: "penerima", name: "Rina Kartika", phone: "085712348821", id: await add("recipients", { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" }) },
  ]
  for (const c of contacts) {
    await page.goto(`${APP}/kontak/${c.list}/${c.id}`)
    await expect(main.getByText(c.phone)).toBeVisible()
    // Only an archived contact offers it.
    await expect(page.getByRole("button", { name: "Hapus Data Pribadi" })).toHaveCount(0)
    expect((await api.post(`${APP}/api/app/contacts/${c.path}/${c.id}/archive`, { headers: h, data: {} })).status()).toBe(200)

    await page.goto(`${APP}/kontak/${c.list}`)
    await expect(main.getByText(c.name)).toHaveCount(0)
    await main.getByRole("button", { name: "Arsip", exact: true }).click()
    await main.getByRole("link", { name: c.name }).filter({ visible: true }).first().click()
    await expect(main.getByText("Diarsipkan", { exact: true })).toBeVisible()

    // `Pulihkan`: a refusal is readable next to the button; then the contact is back in the list.
    const back = page.getByRole("button", { name: "Pulihkan", exact: true })
    if (info.project.name === "phone-390") expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await page.route(`**/api/app/contacts/${c.path}/${c.id}/unarchive`, (r) => r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: { code: "PHONE_IN_USE", message: "Nomor ini sudah dipakai pengirim lain yang aktif. Pakai kontak itu, atau arsipkan dulu.", field_errors: {} } }) }), { times: 1 })
    await back.click()
    await expect(main.getByRole("alert")).toHaveText("Nomor ini sudah dipakai pengirim lain yang aktif. Pakai kontak itu, atau arsipkan dulu.")
    expect(await sideways(page)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: info.outputPath(`arsip-${c.list}.png`), fullPage: true })
    await back.click()
    await expect(main.getByText("Diarsipkan", { exact: true })).toHaveCount(0)
    await expect(back).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Hapus Data Pribadi" })).toHaveCount(0)
    await page.goto(`${APP}/kontak/${c.list}`)
    await expect(main.getByText(c.name).filter({ visible: true }).first()).toBeVisible()
    expect((await api.post(`${APP}/api/app/contacts/${c.path}/${c.id}/archive`, { headers: h, data: {} })).status()).toBe(200)
    await page.goto(`${APP}/kontak/${c.list}/${c.id}`)
    await expect(main.getByText("Diarsipkan", { exact: true })).toBeVisible()
    const open = page.getByRole("button", { name: "Hapus Data Pribadi" })
    if (info.project.name === "phone-390") expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await open.click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("Nama, nomor, dan alamat di kontak ini akan dihapus permanen. Data pada kiriman lama tetap tersimpan.")
    await dialog.getByRole("button", { name: "Batal" }).click()
    await expect(main.getByText(c.phone)).toBeVisible()

    // A refusal stays readable in the dialog.
    await page.route(`**/api/app/contacts/${c.path}/${c.id}/erase`, (r) => r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: { code: "SHIPMENT_ACTIVE", message: "Kiriman INV 8K4M2P7 belum selesai.", field_errors: {} } }) }), { times: 1 })
    await open.click()
    await dialog.getByRole("button", { name: "Ya, Hapus Permanen" }).click()
    await expect(dialog.getByRole("alert")).toHaveText("Kiriman INV 8K4M2P7 belum selesai.")
    await dialog.getByRole("button", { name: "Ya, Hapus Permanen" }).click()
    await expect(main.getByText("Data pribadi di kontak ini sudah dihapus permanen.")).toBeVisible()
    await expect(main).not.toContainText(c.name)
    await expect(main).not.toContainText(c.phone)
    for (const name of ["Ubah", "Hapus Data Pribadi"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0)
    await expect(main.getByRole("link", { name: "Buat Kiriman" })).toHaveCount(0)
    expect(await sideways(page)).toBeLessThanOrEqual(0)

    await page.goto(`${APP}/kontak/${c.list}?jenis=arsip`)
    await expect(main.getByText("Arsip kosong")).toBeVisible()
  }
})

// DEC-352 on the contact lists: a failed refresh keeps the rows and says how old they are; a failed search shows its
// error, never the rows of the list before it.
test("Kontak: gagal memperbarui tidak menghapus daftar, pencarian yang gagal tidak memakai daftar lama", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const sender = { id: "s-contoh", sender_kind: "walk_in", true_name: "Ibu Contoh Satu", true_phone: "08xx-xxxx-0001", wa_verified_at: null, true_street: null, true_area_id: null, true_area_label: null, display_brand_name: null, display_brand_phone: null, hide_gerai_branding: 0, shipments_count: 3 }
  let down = false
  await page.route("**/api/app/contacts/senders?*", (r) =>
    down
      ? r.fulfill({ status: 503, json: { ok: false, error: { code: "TENANT_NOT_READY", message: "Data gerai sedang diperbarui.", field_errors: {} } } })
      : r.fulfill({ json: { ok: true, data: { items: [sender], counts: { all: 1, reseller_dropship: 0, walk_in: 1 }, total: 1, page: 1, pageSize: 20, totalPages: 1 } } }),
  )
  const main = page.getByRole("main")
  const row = main.getByRole("link", { name: "Ibu Contoh Satu" })
  const time = main.getByText(/^Diperbarui \d{2}\.\d{2} WIB$/)
  const notice = main.getByRole("alert").filter({ hasText: "Gagal memperbarui. Data terakhir" })
  await page.goto(`${APP}/kontak/pengirim`)
  await expect(row).toBeVisible()

  down = true
  await page.clock.setFixedTime(Date.now() + 6 * 60_000)
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  await expect(notice).toBeVisible()
  await expect(row).toBeVisible()
  await expect(time).toBeVisible()
  await page.screenshot({ path: info.outputPath("kontak-gagal-memperbarui.png") })

  await main.getByRole("searchbox").fill("contoh dua")
  await expect(main.getByText("Data gerai sedang diperbarui.")).toBeVisible()
  await expect(row).toHaveCount(0)
  await expect(notice).toHaveCount(0)
  await expect(time).toHaveCount(0)

  down = false
  await main.getByRole("button", { name: "Coba lagi" }).click()
  await expect(row).toBeVisible()
  await expect(time).toBeVisible()
})

test("Kontak: halaman riwayat tetap setelah Back, dan tautan kembali tetap ke daftar asal", async ({ page }) => {
  await stubWorkspace(page, "gerai_admin")
  const sender = { id: "s-contoh", sender_kind: "walk_in", true_name: "Ibu Contoh Satu", true_phone: "08xx-xxxx-0001", wa_verified_at: null, true_street: null, true_area_id: null, true_area_label: null, display_brand_name: null, display_brand_phone: null, hide_gerai_branding: 0, is_archived: 0, shipments_count: 21 }
  await page.route("**/api/app/contacts/senders?*", (r) => r.fulfill({ json: { ok: true, data: { items: [sender], counts: { all: 1, reseller_dropship: 0, walk_in: 1 }, total: 1, page: 1, pageSize: 20, totalPages: 1 } } }))
  await page.route("**/api/app/contacts/senders/s-contoh", (r) => r.fulfill({ json: { ok: true, data: { item: sender } } }))
  await page.route("**/api/app/contacts/senders/s-contoh/shipments?*", (r) => {
    const n = Number(new URL(r.request().url()).searchParams.get("page"))
    const item = { slug: `aaaaaa${n + 1}`, created_at: Date.UTC(2026, 11, 20, 3), courier_code: "JT", awb_number: `RESI-${n}`, status: "in_transit", dispatch_state: "issued", counter_due_idr: 15_500, counter_payment_status: "paid", counter_payment_method: "qris", counterparty_id: null, counterparty_name: "Rina Kartika", counterparty_area: null, latest_event_text: null, latest_event_category: null, latest_event_status: null, latest_event_at: null }
    return r.fulfill({ json: { ok: true, data: { items: [item], summary: { total: 21, in_progress: 21, delivered: 0, rts: 0, cancelled: 0, lost: 0, failed: 0, total_due_idr: 0, last_shipment_at: null }, total: 21, page: n, pageSize: 20, totalPages: 2 } } })
  })
  const main = page.getByRole("main")
  await page.goto(`${APP}/kontak/pengirim?q=contoh`)
  await main.getByRole("link", { name: "Ibu Contoh Satu" }).click()
  await main.getByRole("button", { name: "Halaman 2", exact: true }).click()
  const row = main.getByRole("link", { name: "INV AAAAAA3" }).filter({ visible: true })
  await row.click()
  await expect(page).toHaveURL(/\/kiriman\/aaaaaa3$/)
  await page.goBack()
  await expect(row).toBeVisible()
  await main.getByRole("link", { name: "Kembali ke Data Pengirim" }).click()
  await expect(page).toHaveURL(/\/kontak\/pengirim\?q=contoh$/)
})
