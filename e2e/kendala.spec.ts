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

// Spec 04 §3.3: `Selisih Berat` shows the appeal deadline per courier and a message for Mengantar Live Chat. The rows are
// stubbed so every deadline state is on one screen; the real values are proven in the worker test.
test("Selisih Berat: batas banding per ekspedisi dan pesan Live Chat", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-banding")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Banding", password: "banding-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `b${Date.now().toString(36)}`, name: "Gerai Banding", connect: true } })).status()).toBe(201)
  const row = (slug: string, courier: string, weight_appeal: unknown) => ({ slug, awb: `RESI-${slug.toUpperCase()}`, courier, status: "delivered", recipient: "Rina Kartika", last_scan_at: Date.UTC(2026, 11, 20, 3), band: null, claim_kind: null, countdown: null, claim: null, adjustment_idr: 7500, actual_weight_gram: 1200, billable_weight_gram: 2000, weight_appeal, conflict_note: null })
  const rows = [
    row("aaaaaa2", "JNE", { state: "dated", deadline: "2027-01-10", days_left: 16 }),
    row("aaaaaa3", "JT", { state: "dated", deadline: "2026-12-05", days_left: -20 }),
    row("aaaaaa4", "lion", { state: "waiting", from: "paket berstatus terkirim atau dikembalikan ke pengirim" }),
    row("aaaaaa5", "anteraja", { state: "unknown" }),
    row("aaaaaa6", "spx", { state: "waiting", from: "paket berstatus terkirim" }),
  ]
  await page.route("**/api/app/exceptions?bucket=selisih_berat*", (r) => r.fulfill({ json: { ok: true, data: { kind: "list", counts: { tidak_bergerak: 0, gagal_antar: 0, selisih_berat: rows.length, bisa_klaim: 0, bertentangan: 0, perlu_tindakan: 0 }, rows } } }))
  await page.goto(`${APP}/kiriman?tab=kendala&bucket=selisih_berat`)
  await expect(page.getByText("Batas banding 10 Jan 2027 · sisa 16 hari")).toBeVisible()
  await expect(page.getByText("Batas banding 5 Des 2026 sudah lewat")).toBeVisible()
  await expect(page.getByText("Batas dihitung setelah paket berstatus terkirim atau dikembalikan ke pengirim")).toBeVisible()
  await expect(page.getByText("Batas tidak diketahui", { exact: true })).toBeVisible()

  const open = (i: number) => page.getByRole("button", { name: "Ajukan Banding" }).nth(i)
  await open(0).click()
  const panel = page.getByRole("region", { name: "Banding selisih berat INV AAAAAA2" })
  await expect(panel.getByText("Nomor resi: RESI-AAAAAA2")).toBeVisible()
  await expect(panel.getByText(/dibaca dari Pusat Bantuan Mengantar pada \d+ \S+ \d{4}/)).toBeVisible()
  await expect(panel.getByRole("link", { name: "Panduan Banding" })).toHaveAttribute("href", /\/\/geraiexpress\.localhost(:\d+)?\/panduan#banding-berat$/)
  await expect(panel).not.toContainText("Rp")
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await panel.getByRole("button", { name: "Salin Pesan" }).click()
  await expect(panel.getByRole("button", { name: "Tersalin" })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Halo Tim Mengantar, saya ingin mengajukan banding selisih berat\.\nNomor resi: RESI-AAAAAA2\n/)
  await open(1).click()
  await expect(page.getByText("Batasnya sudah lewat. Banding masih bisa dicoba lewat Live Chat, tetapi belum tentu diproses.")).toBeVisible()
  await open(3).click()
  await expect(page.getByText("Mengantar tidak menyebut batas untuk ekspedisi ini. Sebaiknya ajukan secepatnya.")).toBeVisible()
  // A returned SPX parcel never reaches `terkirim`, so the panel explains why no date will come.
  await open(4).click()
  await expect(page.getByText("SPX: menurut Mengantar, paket yang dikembalikan ke pengirim tidak ditagih", { exact: false })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  if (info.project.name === "phone-390") for (const b of await panel.locator('[data-slot="button"], a').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/kendala-banding-${info.project.name}.png`, fullPage: true })
})
