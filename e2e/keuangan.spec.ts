import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// TASK-401: Keuangan — issue an INV, Mengantar mutations appear after `Sinkronkan Sekarang`, the INV is linked, an
// unknown type lands in `Selisih`, a second tap within 30 s is refused politely.
test("Keuangan: sinkronkan mutasi Mengantar, Selisih", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-uang")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Uang", password: "uang-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `u${Date.now().toString(36)}`, name: "Gerai Uang", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
  expect((await api.post(`${APP}/api/app/dev/mock-invoices`, { headers: h, data: {} })).status()).toBe(201)

  await page.goto(`${APP}/keuangan`)
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  await expect(page.getByText(/Sinkron selesai: \d+ mutasi baru\./)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText("Saldo Mengantar")).toBeVisible()
  await page.getByRole("main").getByRole("link", { name: "Mutasi Mengantar" }).click()
  await expect(page.getByText(`INV ${slug.toUpperCase()}`).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole("main").getByRole("link", { name: /Selisih/ }).click()
  await expect(page.getByText("Tipe belum dikenali")).toBeVisible()
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  await expect(page.getByText("Sinkronisasi baru saja dijalankan. Coba lagi dalam 30 detik.")).toBeVisible()
})

// TASK-1225: the period moves the profit summary, both lists and their CSV; pages come from the server; Aktivitas
// Anggota names who recorded a payment, a void and a cancellation. Current-state figures stay put.
test("Keuangan: periode, halaman, CSV, dan Aktivitas Anggota", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-periode")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Periode", password: "uang-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `p${Date.now().toString(36)}`, name: "Gerai Periode", connect: true } })).status()).toBe(201)
  const id = async (path: string, data: unknown) => ((await (await api.post(`${APP}/api/app${path}`, { headers: h, data })).json()) as { data: { item: { id: string } } }).data.item.id
  const senderId = await id("/contacts/senders", { name: "Ibu Siti", phone: "081234567890" })
  const recipientId = await id("/contacts/recipients", { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" })
  const step = async (path: string, data: unknown) => expect((await api.post(`${APP}/api/app/shipments/${path}`, { headers: { ...h, "idempotency-key": crypto.randomUUID() }, data })).status(), path).toBe(200)
  const newInv = async () => {
    const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
    await step(`${slug}/parties`, { senderId, recipientId, content: "Pakaian", prohibitedAck: true })
    return slug
  }
  const kept = await newInv()
  await step(`${kept}/payment`, { method: "qris" })
  await step(`${kept}/dispatch`, {})
  const gone = await newInv()
  await step(`${gone}/payment`, { method: "tunai", cashReceivedIdr: 100_000 })
  await step(`${gone}/payment`, { op: "void_payment", reason: "Salah cara bayar" })
  await step(`${gone}/cancel`, { reason: "Pelanggan batal kirim" })
  for (let i = 0; i < 22; i++) expect((await api.post(`${APP}/api/app/dev/mock-invoices`, { headers: h, data: { topUp: 50_000 } })).status()).toBe(201)

  const main = page.getByRole("main")
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
  const pick = async (preset: string) => {
    if (isPhone(info)) {
      await main.getByRole("combobox", { name: /^Periode:/ }).click()
      await page.getByRole("option", { name: new RegExp(preset) }).click()
    } else {
      await main.getByRole("button", { name: /^Periode:/ }).click()
      await page.getByRole("button", { name: preset, exact: true }).click()
    }
  }
  await page.goto(`${APP}/keuangan`)
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  await expect(page.getByText(/Sinkron selesai: \d+ mutasi baru\./)).toBeVisible({ timeout: 15_000 })
  await expect(main.getByText("Angka di atas adalah posisi saat ini dan tidak mengikuti periode yang dipilih.")).toBeVisible()
  await shot("ringkasan")

  // Mutasi: 20 per page from the server, no row on both pages; the CSV holds the whole period.
  await main.getByRole("link", { name: "Mutasi Mengantar" }).click()
  await expect(main.getByText(/Menampilkan 1–20 dari 22 mutasi/)).toBeVisible()
  await shot("mutasi")
  const csv = main.getByRole("link", { name: "Ekspor CSV" })
  expect((await csv.boundingBox())!.height).toBeGreaterThanOrEqual(isPhone(info) ? 44 : 32)
  const [file] = await Promise.all([page.waitForEvent("download"), csv.click()])
  expect(file.suggestedFilename()).toMatch(/^mutasi-.+\.csv$/)
  await main.getByRole("button", { name: "Halaman 2" }).click()
  await expect(main.getByText(/Menampilkan 21–22 dari 22 mutasi/)).toBeVisible()
  // Another period starts on page 1 again and survives a reload and a change of tab.
  await pick("Kemarin")
  await expect(main.getByText("Tidak ada mutasi")).toBeVisible()
  await expect(csv).toHaveCount(0)
  await page.reload()
  await expect(main.getByText("Tidak ada mutasi")).toBeVisible()
  expect(page.url()).toContain("periode=kemarin")
  await main.getByRole("link", { name: "Laba per Kiriman" }).click()
  await expect(main.getByText("Tidak ada kiriman")).toBeVisible()
  await pick("Hari ini")
  await expect(main.getByRole("link", { name: `INV ${kept.toUpperCase()}` }).filter({ visible: true })).toBeVisible()
  await expect(main.getByText("menunggu").filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await shot("laba")

  await main.getByRole("link", { name: "Aktivitas Anggota" }).click()
  await expect(main.getByText("Bu Periode").filter({ visible: true }).first()).toBeVisible()
  await expect(main.getByText("Tidak tercatat")).toHaveCount(0)
  await expect(main.getByText(/Salah cara bayar/).filter({ visible: true })).toBeVisible()
  await expect(main.getByText(/Pelanggan batal kirim/).filter({ visible: true })).toBeVisible()
  // The open tab is on screen in the phone strip (before the full-page screenshot, which resizes the page).
  await expect(main.getByRole("link", { name: "Aktivitas Anggota" })).toBeInViewport({ ratio: 1 })
  await shot("aktivitas")
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
})
