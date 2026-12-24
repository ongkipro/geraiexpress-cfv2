import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"

// TASK-405: Kendala & Klaim — a lost J&T parcel shows under `Bisa Klaim` with a countdown chip; `Ajukan Klaim` takes a note
// and opens a draft with a readable packet; marking it submitted moves the claim on.
test("Kendala & Klaim: paket hilang → hitung mundur → ajukan klaim", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-kendala")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kendala", password: "kendala-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `n${Date.now().toString(36)}`, name: "Gerai Kendala", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })
  await api.post(`${APP}/api/app/dev/provider-status`, { headers: h, data: { slug, category: "LOST" } })

  await page.goto(`${APP}/kiriman?tab=kendala`)
  await page.getByRole("button", { name: /^Bisa Klaim/ }).click()
  await expect(page.getByText(/^Bisa Klaim — sisa \d+ hari$/)).toBeVisible()
  // The claim takes a note (and photos) before it is drafted; the packet is readable text on the same row, never JSON.
  await page.getByRole("button", { name: "Ajukan Klaim" }).click()
  await page.getByLabel("Keterangan (opsional)").fill("Paket tidak bergerak sejak dijemput")
  await page.getByRole("button", { name: "Buat Draf Klaim" }).click()
  await expect(page.getByText("Draf klaim dibuat. Buka Paket klaim, lalu pemilik gerai mengirimnya lewat Buat Tiket.")).toBeVisible()
  await page.getByRole("button", { name: "Paket klaim" }).click()
  const packet = page.getByRole("region", { name: `Paket klaim INV ${slug.toUpperCase()}` })
  await expect(packet.getByText("Keterangan: Paket tidak bergerak sejak dijemput")).toBeVisible()
  await expect(packet.getByRole("button", { name: "Salin Paket Klaim" })).toBeVisible()
  // Claims go through a ticket, and only the owner can send one (spec 04 §4.1).
  await expect(packet.getByText("Tempel di Pesan pada Buat Tiket (khusus pemilik gerai).")).toBeVisible()
  await page.getByRole("button", { name: "Tandai Sudah Diajukan" }).click()
  await expect(page.getByText("Klaim hilang: Diajukan")).toBeVisible()
})

// TASK-749: an INV number typed in Ctrl+K opens Detail Kiriman; Beranda shows when it was read; a Beranda age link
// keeps its age on the Kendala list until "Tampilkan semua".
test("Lacak cepat: INV dari Ctrl+K membuka Detail Kiriman; Beranda menulis waktu baca; filter umur Kendala", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop palette")
  const email = uniqueEmail("e2e-lacak")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Lacak", password: "lacak-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `l${Date.now().toString(36)}`, name: "Gerai Lacak", connect: true } })).status()).toBe(201)
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug

  await page.goto(`${APP}/`)
  await expect(page.getByText(/Diperbarui \d{2}\.\d{2}/)).toBeVisible()
  await page.keyboard.press("Control+k")
  await page.getByRole("combobox", { name: "Cari menu atau tugas" }).fill(`INV-${slug.toUpperCase()}`)
  await expect(page.getByRole("option", { name: new RegExp(`Buka INV ${slug.toUpperCase()}`) })).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(new RegExp(`/kiriman/${slug}$`))

  await page.goto(`${APP}/kiriman?tab=kendala&bucket=tidak_bergerak&umur=5%2B`)
  await expect(page.getByText("Tidak bergerak 5 hari lebih")).toBeVisible()
  await page.getByRole("button", { name: "Tampilkan semua" }).click()
  await expect(page.getByText("Tidak bergerak 5 hari lebih")).toHaveCount(0)
  await expect(page).not.toHaveURL(/umur=/)
})
