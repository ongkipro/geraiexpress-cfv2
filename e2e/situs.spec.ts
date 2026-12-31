import { deflateSync } from "node:zlib"
import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// A plain picture of the size a phone sends, made here: no file and no real place.
const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 } return ~c >>> 0 }
const chunk = (type: string, data: Buffer) => { const t = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(t)); return Buffer.concat([n, t, c]) }
function picture(rgb: [number, number, number], w = 1200, h = 750): Buffer {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from(rgb)))])
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk("IEND", Buffer.alloc(0))])
}

// TASK-876 (DEC-387): what the owner sets is what a customer sees; what is not set is not on the page.
test("Situs Gerai: isi dari pemilik tampil di situs, booking bisa ditutup, kode dibatasi per nomor", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-situs")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Situs", password: "situs-e2e-kuat-123" } })
  const tenant = `s${Date.now().toString(36)}${info.project.name.slice(0, 1)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Melati Jaya", connect: true } })).status()).toBe(201)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)
  const shot = (name: string, fullPage = true) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage })
  const flat = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  await page.goto(site)
  await expect(page.getByText("Jam buka mingguan")).toHaveCount(0)
  // Nothing set yet: services, steps and questions come from the gerai's own data; nothing is claimed without proof.
  for (const name of ["Layanan di gerai ini", "Cara kirim", "Tanya Jawab"]) await expect(page.getByRole("heading", { name })).toBeVisible()
  await expect(page.getByText("Bayar pakai QRIS")).toHaveCount(0)
  await flat()
  await shot("kosong")

  const photos: string[] = []
  for (const rgb of [[196, 214, 240], [240, 214, 180], [190, 224, 204]] as Array<[number, number, number]>) {
    const up = await api.post(`${APP}/api/app/media?purpose=photo`, { headers: { origin: APP, "content-type": "image/png" }, data: picture(rgb) })
    expect(up.status(), await up.text()).toBe(201)
    photos.push(((await up.json()) as { data: { id: string } }).data.id)
  }
  const day = { open: "00:00", close: "24:00" }
  const content = {
    color: "hijau", tagline: "Kirim paket tanpa antre", notice: { text: "Jumat tutup sebentar pukul 11.30 sampai 13.00.", until: null }, zone: "WIB",
    hours: [day, day, day, day, day, day, day], closedDates: [], cutoff: "16:00", landmark: "Seberang minimarket", services: ["packing", "cod", "kargo", "qris", "parkir"], photos,
    faq: [{ q: "Bisa bantu packing?", a: "Bisa. Pilih kardus atau bubble wrap di gerai." }], instagram: "@geraimelati.contoh", tiktok: null, mapsLink: "https://maps.app.goo.gl/contoh123", showPacking: true, showCouriers: true, booking: true,
  }
  const save = async (data: object) => { const r = await api.post(`${APP}/api/app/settings/situs`, { headers: h, data }); expect(r.status(), await r.text()).toBe(200) }
  await save(content)

  const errors: string[] = []
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  await page.goto(`${site}/?baru=1`)
  for (const words of ["Kirim paket tanpa antre", "Jumat tutup sebentar", "sebelum 16.00 WIB", "Seberang minimarket", "@geraimelati.contoh"]) await expect(page.getByText(words).first()).toBeVisible()
  await expect(page.locator(".state.open").first()).toBeVisible()
  await expect(page.locator('img[src^="/foto/"]')).toHaveCount(3)
  expect(await page.locator('img[src^="/foto/"]').first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1200)
  await expect(page.locator("html")).not.toContainText("GeraiExpress by")
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!) as { openingHoursSpecification: unknown[]; sameAs: string[] }
  expect(data.openingHoursSpecification).toHaveLength(7)
  const manifest = (await (await api.get(`${site}/manifest.webmanifest`)).json()) as { name: string; theme_color: string }
  expect(manifest).toMatchObject({ name: "Gerai Melati Jaya", theme_color: "#15703A" })
  await flat()
  if (isPhone(info)) for (const b of await page.locator(".bbar a").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await shot("beranda")
  await shot("layar-pertama", false)

  await page.goto(`${site}/kirim`)
  await flat()
  // Phones zoom into a field below 16 px; an invalid `font` shorthand once left every field and button at 13 px.
  for (const size of await page.locator("form input:not([type=hidden],[type=radio]), form textarea, form .btn").evaluateAll((all) => all.map((x) => parseFloat(getComputedStyle(x).fontSize)))) expect(size).toBeGreaterThanOrEqual(isPhone(info) ? 16 : 15)
  await shot("kirim")
  const book = async (street: string) => {
    await page.goto(`${site}/kirim`)
    await page.getByLabel("Nama pengirim").fill("Ibu Contoh")
    await page.getByLabel("No. WhatsApp pengirim").fill("081234567890")
    await page.getByLabel("Nama penerima").fill("Rina Contoh")
    await page.getByLabel("No. HP penerima").fill("085712348821")
    await page.getByLabel("Kecamatan penerima").fill("tebet")
    await page.getByRole("button", { name: /Tebet Barat/ }).click()
    await page.getByLabel("Alamat lengkap").fill(street)
    await page.getByLabel("Isi paket").fill("Pakaian")
    await page.getByRole("button", { name: "Buat Kode QR" }).click()
    await page.waitForLoadState()
  }
  await book("Jl. Contoh No. 1")
  const first = page.url()
  expect(first).toMatch(/\/kirim\/[a-z0-9]{7}$/)
  await flat()
  await shot("kode")
  await book("Jl. Contoh No. 1")
  expect(page.url()).toBe(first)
  await book("Jl. Contoh No. 2")
  await book("Jl. Contoh No. 3")
  await book("Jl. Contoh No. 4")
  await expect(page.getByText("Nomor ini belum bisa membuat kode baru.")).toBeVisible()
  await expect(page.getByLabel("Alamat lengkap")).toHaveValue("Jl. Contoh No. 4")
  await shot("ditolak")

  await save({ ...content, booking: false })
  await page.goto(`${site}/kirim?tutup=1`)
  await expect(page.locator("form")).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Kirim langsung di gerai" })).toBeVisible()
  await shot("tutup")
  await page.goto(`${site}/lacak`)
  await shot("lacak")
  expect(errors.filter((x) => !/422/.test(x))).toEqual([])
})

// The same, by hand and without stubs: the owner's page saves, the site shows it, a spam code is marked and its number let in again.
test("Situs Gerai: pemilik mengatur lewat Pengaturan, menandai spam, lalu membuka blokir", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-atur")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Atur", password: "atur-e2e-kuat-123" } })
  const tenant = `a${Date.now().toString(36)}${info.project.name.slice(0, 1)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Kenanga", connect: true } })).status()).toBe(201)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)
  const open = async (name: string) => { if (page.viewportSize()!.width < 768) await page.getByRole("button", { name, exact: true }).click() }

  await page.goto(`${APP}/pengaturan/mini-site`)
  await expect(page.getByText("2 dari 8 terisi")).toBeVisible()
  await page.screenshot({ path: info.outputPath("atur-awal.png"), fullPage: true })
  await open("Tampilan")
  await page.getByRole("radio", { name: "Ungu" }).click()
  await page.getByLabel("Kalimat singkat").fill("Kirim paket dekat rumah")
  await page.locator('input[type="file"]').first().setInputFiles({ name: "depan.png", mimeType: "image/png", buffer: picture([210, 200, 236]) })
  await expect(page.getByText("Foto utama")).toBeVisible()
  // Edits wait while the owner looks at another page.
  await page.getByRole("link", { name: "Semua Pengaturan" }).or(page.getByRole("link", { name: /^Profil Gerai/ })).filter({ visible: true }).first().click()
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toBeVisible()
  await open("Tampilan")
  await expect(page.getByLabel("Kalimat singkat")).toHaveValue("Kirim paket dekat rumah")
  await open("Layanan")
  // Already ticked from the gerai's couriers; adding one keeps it.
  await expect(page.getByRole("checkbox", { name: "Kirim COD" })).toBeChecked()
  await page.getByRole("checkbox", { name: "Bantu packing" }).check()
  await expect(page.getByRole("button", { name: "Pakai Isi Otomatis" })).toBeVisible()
  await open("Sosial")
  await page.getByLabel("Instagram").fill("bukan nama akun")
  await page.getByRole("button", { name: "Simpan", exact: true }).click()
  await expect(page.getByRole("alert").filter({ hasText: "Isi nama akun saja, contoh geraianda." })).toBeVisible()
  await page.getByLabel("Instagram").fill("@geraikenanga.contoh")
  await page.getByRole("button", { name: "Simpan", exact: true }).click()
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toHaveCount(0)
  await page.reload()
  await expect(page.getByText("5 dari 8 terisi")).toBeVisible()
  await page.screenshot({ path: info.outputPath("atur-isi.png"), fullPage: true })

  await page.goto(`${site}/?baru=1`)
  for (const words of ["Kirim paket dekat rumah", "Bantu packing", "Kirim COD", "Berapa ongkirnya?", "@geraikenanga.contoh"]) await expect(page.getByText(words).first()).toBeVisible()
  await expect(page.locator('img[src^="/foto/1"]')).toBeVisible()
  await expect(page.locator(".btn.pri").first()).toHaveCSS("background-color", "rgb(109, 40, 217)")

  const book = async (street: string) => {
    await page.goto(`${site}/kirim`)
    // The form never touches the edge of the screen.
    expect((await page.locator(".stage").first().boundingBox())!.x).toBeGreaterThanOrEqual(16)
    await page.getByLabel("Nama pengirim").fill("Pengirim Contoh")
    await page.getByLabel("No. WhatsApp pengirim").fill("081234567890")
    await page.getByLabel("Nama penerima").fill("Rina Contoh")
    await page.getByLabel("No. HP penerima").fill("085712348821")
    await page.getByLabel("Kecamatan penerima").fill("tebet")
    await page.getByRole("button", { name: /Tebet Barat/ }).click()
    await page.getByLabel("Alamat lengkap").fill(street)
    await page.getByLabel("Isi paket").fill("Pakaian")
    await page.getByRole("button", { name: "Buat Kode QR" }).click()
    await page.waitForLoadState()
  }
  await book("Jl. Contoh No. 1")
  const inv = page.url().split("/").pop()!.toUpperCase()
  await page.goto(`${APP}/kiriman?tab=draf-qr`)
  await page.getByRole("button", { name: `Tandai Spam INV ${inv}` }).filter({ visible: true }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Ya, Tandai Spam" }).click()
  await expect(page.getByRole("button", { name: `Tandai Spam INV ${inv}` })).toHaveCount(0)
  await book("Jl. Contoh No. 2")
  await expect(page.getByText("Nomor ini belum bisa membuat kode baru.")).toBeVisible()
  await page.goto(`${APP}/pengaturan/mini-site`)
  await expect(page.getByText("5 dari 8 terisi")).toBeVisible()
  await open("Kirim dari Rumah")
  await expect(page.getByText(/7890/)).toBeVisible()
  await page.getByRole("button", { name: "Buka Blokir" }).click()
  await expect(page.getByText("Belum ada nomor yang diblokir.")).toBeVisible()
  await book("Jl. Contoh No. 3")
  await expect(page).toHaveURL(/\/kirim\/[a-z0-9]{7}$/)
})
