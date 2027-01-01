import { deflateRawSync } from "node:zlib"
import type { APIRequestContext, BrowserContext, Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail, sideways, pickTebet } from "./helpers"

// TASK-308: Paket Massal from a CSV with good and bad rows → fix the ambiguous area inline → Buat n Kiriman →
// resi terbit → one payment for the batch; Cek Resi finds the INV and refuses a foreign AWB.
const CSV = [
  "Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram),Panjang,Lebar,Tinggi,COD (Rp),Nilai Barang (Rp),Catatan",
  "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,0,150000,",
  "Agus Salim,081355556666,Jl. Melati No. 9,Jawa,,Kaos,700,,,,,,",
].join("\r\n")

/** Signed-in gerai admin with a connected tenant and one sender (`Ibu Siti Nisa`). */
async function seedMassal(context: BrowserContext, request: APIRequestContext, opts: { masking?: boolean } = {}) {
  const email = uniqueEmail("e2e-massal")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Massal", password: "massal-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `m${Date.now().toString(36)}`, name: "Gerai Massal", connect: true, ...opts } })).status()).toBe(201)
  await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti Nisa", phone: "081234567890" } })
}

// DEC-251: a minimal real `.xlsx` (stored ZIP entries except the deflated sheet) whose phone cell is the NUMBER Excel
// keeps after dropping the leading 0.
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (b: Buffer) => {
  let c = 0xffffffff
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function zip(files: Array<{ name: string; text: string; deflate?: boolean }>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(f.name)
    const raw = Buffer.from(f.text)
    const data = f.deflate ? deflateRawSync(raw) : raw
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(f.deflate ? 8 : 0, 8)
    local.writeUInt32LE(crc32(raw), 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(f.deflate ? 8 : 0, 10)
    central.writeUInt32LE(crc32(raw), 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, data)
    centrals.push(central, name)
    offset += 30 + name.length + data.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, eocd])
}
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const str = (ref: string, t: string) => `<c r="${ref}" t="inlineStr"><is><t>${t}</t></is></c>`
const XLSX = zip([
  { name: "[Content_Types].xml", text: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
  { name: "xl/workbook.xml", text: `<?xml version="1.0"?><workbook ${NS}><sheets><sheet name="Kiriman" sheetId="1" r:id="rId1"/></sheets></workbook>` },
  { name: "xl/_rels/workbook.xml.rels", text: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
  {
    name: "xl/worksheets/sheet1.xml",
    deflate: true,
    text:
      `<?xml version="1.0"?><worksheet ${NS}><sheetData>` +
      `<row r="1">${str("A1", "Nama Penerima")}${str("B1", "No HP")}${str("C1", "Alamat")}${str("D1", "Kecamatan/Kota")}${str("E1", "Berat (gram)")}</row>` +
      `<row r="2">${str("A2", "Rina Kartika")}<c r="B2"><v>85712348821</v></c>${str("C2", "Jl. Melati No. 9")}${str("D2", "Jawa")}<c r="E2"><v>700</v></c></row>` +
      `</sheetData></worksheet>`,
  },
])

test("Paket Massal: unggah CSV, perbaiki baris, buat, bayar; Cek Resi", async ({ page, context, request }) => {
  await seedMassal(context, request)
  await page.goto(`${APP}/kasir/multi`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  await page.getByRole("radio", { name: "J&T Express" }).click()
  await page.locator('input[type="file"]').setInputFiles({ name: "paket.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) })
  await expect(page.getByText("paket.csv")).toBeVisible()
  await page.getByRole("button", { name: "Periksa Baris" }).click()
  await expect(page).toHaveURL(/\/kiriman\/massal\/[0-9a-f-]{36}$/, { timeout: 15_000 })
  await expect(page.getByRole("tab", { name: "Siap (1)" })).toBeVisible({ timeout: 20_000 })
  await page.getByRole("tab", { name: "Perlu Diperbaiki (1)" }).click()
  await expect(page.getByText("Kecamatan lebih dari satu, pilih yang benar")).toBeVisible()
  await page.getByRole("button", { name: /^Kec\. Gubeng/ }).click()
  await page.getByRole("option", { name: /Airlangga/ }).click()
  await page.getByRole("button", { name: "Simpan & Periksa" }).click()
  await expect(page.getByRole("tab", { name: "Siap (2)" })).toBeVisible({ timeout: 20_000 })
  await page.getByRole("checkbox", { name: /Isi semua paket bukan barang terlarang/ }).check()
  await page.getByRole("button", { name: "Buat 2 Kiriman" }).click()
  await expect(page.getByText("Terbit 2", { exact: true })).toBeVisible({ timeout: 30_000 })
  await page.getByRole("button", { name: /^Tandai Lunas/ }).click()
  await expect(page.getByText("Paket Massal sudah lunas", { exact: false })).toBeVisible()
  const inv = (await page.getByRole("link", { name: /^INV / }).first().textContent())!.trim()

  await page.goto(`${APP}/kasir/cek-resi`)
  await page.getByLabel("Nomor INV, resi, atau HP penerima").fill(inv)
  await page.getByRole("button", { name: "Cari", exact: true }).click()
  await expect(page.getByRole("link", { name: inv })).toBeVisible()
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/cek-resi-${page.viewportSize()!.width}.png`, fullPage: true })
  await page.getByLabel("Nomor INV, resi, atau HP penerima").fill("JX9999999999")
  await page.getByRole("button", { name: "Cari", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Resi ini bukan kiriman gerai Anda" })).toBeVisible()
  await expect(page.getByRole("link", { name: "J&T" })).toHaveAttribute("href", "https://jet.co.id/track")
  // The search lives in the address: reload and Back keep a result; the page without a search is empty.
  await page.reload()
  await expect(page.getByRole("heading", { name: "Resi ini bukan kiriman gerai Anda" })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole("link", { name: inv })).toBeVisible()
  await expect(page.getByText(/^Koli/)).toHaveCount(0)
  await page.goBack()
  await expect(page.getByLabel("Nomor INV, resi, atau HP penerima")).toHaveValue("")
  await expect(page.getByRole("link", { name: inv })).toHaveCount(0)

  // An unknown number at the scan field is answered there, not by an empty page.
  await page.goto(`${APP}/kasir`)
  await page.getByPlaceholder("QR atau INV").fill("zzzzzz9")
  await page.getByRole("button", { name: "Buka Draf", exact: true }).click()
  await expect(page.getByText("INV ZZZZZZ9 tidak ditemukan. Periksa nomornya.")).toBeVisible()
  await expect(page).toHaveURL(/\/kasir$/)
})

// The label preset goes with the batch; a row can be repaired, edited or removed before creating; what is left out is named.
test("Paket Massal: preset label, perbaiki kecamatan kosong, ubah dan hapus baris siap, baris tertinggal", async ({ page, context, request }) => {
  test.setTimeout(120_000)
  await seedMassal(context, request, { masking: true })
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const s = ((await (await api.get(`${APP}/api/app/contacts/senders`)).json()) as { data: { items: Array<{ id: string }> } }).data.items[0]!.id
  expect((await api.post(`${APP}/api/app/contacts/senders/${s}`, { headers: h, data: { senderKind: "reseller_dropship", brandName: "TOKO HIJAB NISA", brandPhone: "081299990000" } })).status()).toBe(200)
  expect((await api.post(`${APP}/api/app/contacts/senders/${s}/verify-wa`, { headers: h, data: {} })).status()).toBe(200)
  expect((await api.post(`${APP}/api/app/settings/masking`, { headers: h, data: { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "dropship_toko" } })).status()).toBe(200)
  const phone = page.viewportSize()!.width < 768
  const shot = async (name: string) => {
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}-${page.viewportSize()!.width}.png`, fullPage: true })
    expect(await sideways(page)).toBeLessThanOrEqual(0)
  }

  await page.goto(`${APP}/kasir/multi`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /TOKO HIJAB NISA/ }).click()
  await expect(page.getByRole("radio", { name: "Dropship Toko" })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByText("Tercetak di label:").locator("..")).toContainText("TOKO HIJAB NISA")
  await page.getByRole("radio", { name: "J&T Express" }).click()
  const rows = [
    CSV.split("\r\n")[0]!,
    "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,,150000,",
    "Dewi Lestari,081333334444,Jl. Tebet Barat No. 20,Tebet Barat,12810,Kaos,700,,,,,150000,",
    "Agus Salim,081355556666,Jl. Tebet Barat No. 9,,,Kaos,700,,,,,150000,",
    "Budi Santoso,081298765432,Jl. Tebet Barat No. 3,Tebet Barat,12810,Buku,500,10,,,,seratus,",
    "Siti Aminah,,Jl. Tebet Barat No. 7,Tebet Barat,12810,Sepatu,900,,,,,150000,",
  ]
  await page.locator('input[type="file"]').setInputFiles({ name: "paket.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\r\n")) })
  await expect(page.getByText("paket.csv")).toBeVisible()
  await shot("massal-preset")
  const sent = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/app/bulk")
  await page.getByRole("button", { name: "Periksa Baris" }).click()
  expect(((await sent).postDataJSON() as { maskPreset: string }).maskPreset).toBe("dropship_toko")
  await expect(page.getByRole("tab", { name: "Siap (2)" })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/^3 baris belum diperbaiki dan tidak ikut dibuat\./)).toBeVisible()

  // An empty Kecamatan and a wrong size and value can be repaired.
  await page.getByRole("tab", { name: "Perlu Diperbaiki (3)" }).click()
  await shot("massal-perbaiki")
  const row = (name: string) => page.getByRole("tabpanel").getByRole("listitem").filter({ hasText: name })
  await expect(row("Agus Salim").getByText("Kecamatan tidak diisi")).toBeVisible()
  await pickTebet(page, row("Agus Salim").getByLabel("Kecamatan tujuan"))
  await row("Agus Salim").getByRole("button", { name: "Simpan & Periksa" }).click()
  await expect(page.getByRole("tab", { name: "Siap (3)" })).toBeVisible({ timeout: 30_000 })
  await expect(row("Budi Santoso").getByText("Ukuran harus panjang, lebar, tinggi 1–300 cm")).toBeVisible()
  await expect(row("Budi Santoso").getByText("Nilai barang tidak valid")).toBeVisible()
  // The file named a district that nobody read yet; it can be corrected whatever the reason is.
  await expect(row("Budi Santoso").getByText("Tertulis: Tebet Barat · dicek saat disimpan")).toBeVisible()
  await expect(row("Budi Santoso").getByLabel("Kecamatan tujuan")).toBeVisible()
  await row("Budi Santoso").getByLabel("Lebar (cm)").fill("10")
  await row("Budi Santoso").getByLabel("Tinggi (cm)").fill("5")
  await row("Budi Santoso").getByLabel("Nilai barang (Rp)").fill("100000")
  await row("Budi Santoso").getByRole("button", { name: "Simpan & Periksa" }).click()
  await expect(page.getByRole("tab", { name: "Siap (4)" })).toBeVisible({ timeout: 30_000 })

  // A ready row: a new weight is priced again before the row is ready; another one is removed.
  await page.getByRole("tab", { name: "Siap (4)" }).click()
  const amount = async () => Number((await row("Rina Kartika").getByText(/^Rp/).first().textContent())!.replace(/\D/g, ""))
  const before = await amount()
  const edit = row("Rina Kartika").getByRole("button", { name: "Ubah baris 1" })
  if (phone) for (const b of [edit, row("Rina Kartika").getByRole("button", { name: "Hapus baris 1" })]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await edit.click()
  await expect(row("Rina Kartika").getByLabel("Kecamatan tujuan")).toHaveValue(/^Kec\. Tebet, /)
  await expect(row("Rina Kartika").getByLabel("Kelurahan / desa")).toHaveValue("Tebet Barat")
  await expect(row("Rina Kartika").getByText("Kode pos 12810")).toBeVisible()
  await page.getByRole("checkbox", { name: /Isi semua paket bukan barang terlarang/ }).check()
  await expect(page.getByText("Simpan atau batalkan dulu perubahan baris 1.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Buat 4 Kiriman" })).toBeDisabled()
  await row("Rina Kartika").getByLabel("Berat (gram)").fill("3000")
  await shot("massal-ubah")
  await row("Rina Kartika").getByRole("button", { name: "Simpan & Periksa" }).click()
  await expect(page.getByRole("tab", { name: "Siap (4)" })).toBeVisible({ timeout: 30_000 })
  await expect(row("Rina Kartika")).toContainText("3.000 g")
  expect(await amount()).toBe(before * 3)
  await row("Dewi Lestari").getByRole("button", { name: "Hapus baris 2" }).click()
  await page.waitForTimeout(600) // `ConfirmButton` ignores a press within half a second of the first one.
  await row("Dewi Lestari").getByRole("button", { name: "Ya, hapus baris 2" }).click()
  await expect(page.getByRole("tab", { name: "Siap (3)" })).toBeVisible()
  await expect(page.getByText("Dewi Lestari")).toHaveCount(0)

  await expect(page.getByText(/^1 baris belum diperbaiki dan tidak ikut dibuat\./)).toBeVisible()
  await shot("massal-siap")
  await page.getByRole("button", { name: "Buat 3 Kiriman" }).click()
  await expect(page.getByText("Terbit 3 · Tidak ikut dibuat 1", { exact: true })).toBeVisible({ timeout: 45_000 })
  const left = page.getByRole("region", { name: "1 baris tidak ikut dibuat" })
  await expect(left.getByRole("listitem")).toContainText("Siti Aminah")
  await expect(left.getByText("No HP tidak valid")).toBeVisible()
  await shot("massal-selesai")

  // The INV prints the reseller's shop, not the sender's own name or number.
  const inv = (await page.getByRole("link", { name: /^INV / }).first().textContent())!.replace("INV", "").trim().toLowerCase()
  const detail = await (await api.get(`${APP}/api/app/shipments/${inv}`)).text()
  expect(detail).toContain("TOKO HIJAB NISA")
  expect(detail).not.toMatch(/Ibu Siti Nisa|081234567890/)
})

// A file uploaded twice: marked per row and counted beside the button, still creatable; the counter names the INV too.
test("Paket Massal & Kasir: paket yang mungkin sudah dibuat ditandai, tidak diblokir", async ({ page, context, request }) => {
  await seedMassal(context, request)
  const csv = [CSV.split("\r\n")[0]!, "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,0,150000,", "Dewi Lestari,081355556666,Jl. Tebet Barat No. 20,Tebet Barat,12810,Kaos,700,,,,,,"]
  const upload = async (rows: string[]) => {
    await page.goto(`${APP}/kasir/multi`)
    await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
    await page.getByRole("radio", { name: "J&T Express" }).click()
    await page.locator('input[type="file"]').setInputFiles({ name: "paket.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\r\n")) })
    await page.getByRole("button", { name: "Periksa Baris" }).click()
    await expect(page.getByRole("tab", { name: `Siap (${rows.length - 1})` })).toBeVisible({ timeout: 30_000 })
  }
  const create = async (n: number) => {
    await page.getByRole("checkbox", { name: /Isi semua paket bukan barang terlarang/ }).check()
    await page.getByRole("button", { name: `Buat ${n} Kiriman` }).click()
    await expect(page.getByText(`Terbit ${n}`, { exact: true })).toBeVisible({ timeout: 30_000 })
  }
  await upload(csv)
  await expect(page.getByText("Sudah ada")).toHaveCount(0)
  await create(2)
  await expect(page.getByText("Sudah ada")).toHaveCount(0)
  const inv = (await page.getByRole("link", { name: /^INV / }).first().textContent())!.trim()

  await upload([...csv, "Rina K.,085712348821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Buku,500,,,,,,"])
  await expect(page.getByText("Sudah ada")).toHaveCount(3)
  await expect(page.getByText("Penerima sama dengan baris #1.")).toBeVisible()
  await expect(page.getByText(/^3 dari 3 paket siap punya penerima yang sama/)).toBeVisible()
  await expect(page.getByRole("link", { name: inv }).first()).toHaveAttribute("target", "_blank")
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/massal-${page.viewportSize()!.width}.png`, fullPage: true })

  await page.goto(`${APP}/kasir`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).first().click()
  const card = page.locator('[aria-labelledby="pihak-recipients"]')
  await expect(card.getByText("untuk penerima ini dalam 24 jam terakhir.")).toBeVisible()
  const link = card.getByRole("link", { name: inv })
  if (page.viewportSize()!.width < 768) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  // A new recipient being typed is not the one the note is about.
  await card.getByRole("button", { name: "Penerima baru" }).click()
  await expect(page.getByText("untuk penerima ini dalam 24 jam terakhir.")).toHaveCount(0)
  await page.getByRole("button", { name: "Batal", exact: true }).click()
  await expect(card.getByText("untuk penerima ini dalam 24 jam terakhir.")).toBeVisible()
  // The price and the button work as before.
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  await expect(page.getByRole("button", { name: /Tandai Lunas & Cetak/ }).first()).toBeEnabled()
  if (process.env.GX_SHOTS) {
    await card.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.GX_SHOTS}/kasir-${page.viewportSize()!.width}.png` })
  }
})

/** The page of a batch with one ready row, made through the API. */
async function openReadyBatch(page: Page) {
  const api = page.context().request
  const h = { origin: APP, "content-type": "application/json" }
  const senderId = ((await (await api.get(`${APP}/api/app/contacts/senders`)).json()) as { data: { items: Array<{ id: string }> } }).data.items[0]!.id
  const made = await api.post(`${APP}/api/app/bulk`, { headers: h, data: { senderId, serviceCode: "JT", csv: CSV.split("\r\n").slice(0, 2).join("\r\n") } })
  const { id } = ((await made.json()) as { data: { id: string } }).data
  await page.goto(`${APP}/kiriman/massal/${id}`)
  await expect(page.getByRole("tab", { name: "Siap (1)" })).toBeVisible({ timeout: 20_000 })
  return id
}

// A bad connection around `Buat n Kiriman`: the rows stay with the time they are from, and a read from before the create
// that arrives after it does not put the batch back to `Siap`.
test("Paket Massal: koneksi putus saat membuat kiriman; jawaban lama tidak menimpa hasilnya", async ({ page, context, request }) => {
  await seedMassal(context, request)
  await openReadyBatch(page)
  await page.getByRole("checkbox", { name: /Isi semua paket bukan barang terlarang/ }).check()
  const create = page.getByRole("button", { name: /^Buat 1 Kiriman/ })
  const notice = page.getByRole("alert").filter({ hasText: /^Gagal memperbarui\. Data terakhir \d\d\.\d\d WIB\./ })
  await page.route("**/api/app/bulk/*/create", (route) => route.abort(), { times: 1 })
  await page.route("**/api/app/bulk/*", (route) => route.abort(), { times: 1 })
  await create.click()
  await expect(notice).toBeVisible()
  await expect(page.getByRole("tab", { name: "Siap (1)" })).toBeVisible()

  let answered!: () => void
  let release!: () => void
  const before = new Promise<void>((r) => (answered = r))
  const held = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/bulk/*", async (route) => {
    const response = await route.fetch()
    answered()
    await held
    await route.fulfill({ response })
  }, { times: 1 })
  await notice.getByRole("button", { name: "Coba lagi" }).click()
  await before
  await create.click()
  await expect(page.getByText(/^(\d+ dari \d+ resi siap|Terbit \d)/)).toBeVisible()
  await expect(notice).toHaveCount(0)
  release()
  await expect(page.getByText("Terbit 1", { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(create).toHaveCount(0)
})

// More than 50 labels: one file per press, since a second print dialog may never open. Labels whose answer got lost were
// counted all the same: they stay the ones to print, now with a reason, and the new ones after them ask for none.
test("Paket Massal: lebih dari 50 label dicetak per 50, alasan hanya untuk bagian yang pernah dicetak", async ({ page, context, request }) => {
  await seedMassal(context, request)
  const id = await openReadyBatch(page)
  const { data } = (await (await context.request.get(`${APP}/api/app/bulk/${id}`)).json()) as { data: { batch: Record<string, unknown>; rows: Array<Record<string, unknown>> } }
  const printed = new Set<string>()
  const slugs = Array.from({ length: 60 }, (_, i) => `nv${String(i + 1).padStart(5, "0")}`)
  await page.route("**/api/app/bulk/*", (route) =>
    route.fulfill({ json: { ok: true, data: { ...data, batch: { ...data.batch, state: "done" }, rows: slugs.map((slug, i) => ({ ...data.rows[0], row_no: i + 1, state: "created", shipment_slug: slug, dispatch_state: "issued", awb_number: `JX88${i + 1}`, print_count: printed.has(slug) ? 1 : 0 })) } } }),
  )
  const asked: Array<{ first: string; n: number; reason?: string }> = []
  let cancelled = false
  await page.route("**/api/app/print", (route) => {
    const b = route.request().postDataJSON() as { slugs: string[]; reason?: string }
    if (cancelled && b.slugs[0] === slugs[50]) return route.fulfill({ status: 409, json: { ok: false, error: { code: "CANCELLED", message: "Kiriman sudah dibatalkan, resi tidak bisa dicetak.", field_errors: {} } } })
    asked.push({ first: b.slugs[0]!, n: b.slugs.length, reason: b.reason })
    for (const slug of b.slugs) printed.add(slug)
    return asked.length === 1 ? route.abort() : route.fulfill({ contentType: "text/plain", body: "label" })
  })
  // No system print dialog here, also not in the frame that holds the file.
  await page.addInitScript(() => { window.print = () => undefined })
  await page.reload()
  const part = (name: string) => page.getByRole("button", { name, exact: true })
  const reason = page.getByLabel("Alasan cetak ulang (dicatat)")
  await expect(reason).toHaveCount(0)
  await part("Cetak 50 Label Baru").click()
  await expect(page.getByText("Gagal menyiapkan label.")).toBeVisible()
  await expect(part("Coba Cetak Lagi (50)")).toBeDisabled()
  await reason.fill("label tidak keluar")
  await part("Coba Cetak Lagi (50)").click()
  await expect(page.getByText("50 label disiapkan.")).toBeVisible()
  await expect(reason).toHaveCount(0)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/massal-cetak-bagian-${page.viewportSize()!.width}.png` })
  await expect(page.getByText("50 dari 60 label sudah dicetak")).toBeVisible()
  await part("Cetak 10 Label Baru").click()
  await expect(page.getByText("10 label disiapkan.")).toBeVisible()
  // All of them printed: only `Cetak Ulang` is left, with a reason.
  await expect(page.getByRole("button", { name: /Label Baru$/ })).toHaveCount(0)
  await part("Cetak Ulang").click()
  await expect(part("Cetak Ulang 1–50")).toBeDisabled()
  expect(asked).toEqual([
    { first: slugs[0], n: 50, reason: undefined },
    { first: slugs[0], n: 50, reason: "label tidak keluar" },
    { first: slugs[50], n: 10, reason: undefined },
  ])
  // Every INV of the last part cancelled since: its refusal does not keep the page on that part.
  cancelled = true
  // The frame that holds the last file takes the focus when it has loaded, and with it what is typed at that moment.
  await expect(async () => {
    await reason.fill("label sobek")
    await expect(reason).toHaveValue("label sobek", { timeout: 500 })
  }).toPass()
  await part("Cetak Ulang 1–50").click()
  await expect(page.getByText("50 label disiapkan.")).toBeVisible()
  await expect(part("Cetak Ulang 51–60")).toBeDisabled()
  await expect(async () => {
    await reason.fill("label sobek")
    await expect(reason).toHaveValue("label sobek", { timeout: 500 })
  }).toPass()
  await part("Cetak Ulang 51–60").click()
  await expect(page.getByText("Kiriman sudah dibatalkan, resi tidak bisa dicetak.")).toBeVisible()
  await expect(part("Coba Cetak Lagi (10)")).toHaveCount(0)
  await expect(part("Cetak Ulang")).toBeEnabled()
})

test("Paket Massal: kargo hanya Non-COD; unggah .xlsx mengembalikan 0 di No HP", async ({ page, context, request }) => {
  await seedMassal(context, request)
  await page.goto(`${APP}/kasir/multi`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  const group = page.getByRole("radiogroup", { name: "Ekspedisi untuk semua baris" })
  await group.getByRole("radio", { name: "J&T Express" }).click()
  await page.getByRole("button", { name: "COD · dibayar penerima" }).click()
  await expect(page.getByRole("button", { name: "COD · dibayar penerima" })).toHaveAttribute("aria-pressed", "true")

  // Cargo card → COD locked to Non-COD with the reason shown.
  await page.getByRole("button", { name: "Kargo ≥ 5 kg (Non-COD)" }).click()
  const cargo = group.getByRole("radio").first()
  await expect(cargo).toContainText("Cargo")
  await cargo.click()
  await expect(cargo).toHaveAttribute("aria-checked", "true")
  await expect(page.getByRole("button", { name: "Non-COD", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("button", { name: "COD · dibayar penerima" })).toBeDisabled()
  await expect(page.getByText("Kargo hanya Non-COD.")).toBeVisible()

  await page.getByRole("button", { name: "Reguler", exact: true }).click()
  await group.getByRole("radio", { name: "J&T Express" }).click()
  await expect(page.getByRole("button", { name: "COD · dibayar penerima" })).toBeEnabled()
  await page.locator('input[type="file"]').setInputFiles({ name: "kiriman.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: XLSX })
  await expect(page.getByText("kiriman.xlsx")).toBeVisible()
  const sent = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/app/bulk")
  await page.getByRole("button", { name: "Periksa Baris" }).click()
  const body = (await sent).postDataJSON() as { csv: string; serviceCode: string; codFeeMode: string }
  expect(body.csv).toBe("Nama Penerima,No HP,Alamat,Kecamatan/Kota,Berat (gram)\r\nRina Kartika,085712348821,Jl. Melati No. 9,Jawa,700")
  expect(body.codFeeMode).toBe("none")
  await expect(page).toHaveURL(/\/kiriman\/massal\/[0-9a-f-]{36}$/, { timeout: 15_000 })
  await page.getByRole("tab", { name: "Perlu Diperbaiki (1)" }).click()
  await expect(page.getByText("Kecamatan lebih dari satu, pilih yang benar")).toBeVisible({ timeout: 20_000 })
  await expect(page.getByLabel("No HP")).toHaveValue("085712348821")
  // The kecamatan that match the text of the file are offered; another one can be searched in the same field.
  await expect(page.getByText("Tertulis: Jawa")).toBeVisible()
  const near = page.getByRole("group", { name: "Kecamatan yang mirip" })
  const kec = page.getByLabel("Kecamatan tujuan")
  const kel = page.getByLabel("Kelurahan / desa")
  await expect(near.getByRole("button", { name: /^Kec\. Coblong/ })).toBeVisible()
  await pickTebet(page, kec)
  await expect(kec).toHaveValue(/^Kec\. Tebet, /)
  await expect(kel).toHaveValue("Tebet Barat")
  await expect(page.getByText("Kode pos 12810")).toBeVisible()
  await expect(near).toHaveCount(0)
  if (process.env.GX_SHOTS) {
    await page.waitForTimeout(400) // the card's colour transition
    await page.screenshot({ path: `${process.env.GX_SHOTS}/massal-kecamatan-lain-${page.viewportSize()!.width}.png`, fullPage: true })
  }
  // Back to a match of the file: the searched area leaves the row whole, its postal code included, and the match brings
  // its own. The save is cut off here, so the same row can still be saved with the searched area below.
  await page.getByRole("button", { name: "Ganti kecamatan" }).click()
  await expect(kel).toHaveCount(0)
  await near.getByRole("button", { name: /^Kec\. Coblong/ }).click()
  await expect(kel).toBeFocused()
  await page.getByRole("option", { name: /Dago/ }).click()
  let listed: { cells: Record<string, string>; areaLabel: string } | undefined
  await page.route("**/api/app/bulk/*/rows/*", async (route) => {
    listed = route.request().postDataJSON() as typeof listed
    await route.abort()
  }, { times: 1 })
  await page.getByRole("button", { name: "Simpan & Periksa" }).click()
  await expect(page.getByText("Koneksi terputus. Periksa internet lalu coba lagi.")).toBeVisible()
  expect(listed?.areaLabel).not.toMatch(/Tebet/)
  expect(listed?.cells.areaText).toBe(listed?.areaLabel)
  const batch = (await (await context.request.get(`${APP}/api/app/bulk/${page.url().split("/").pop()}`)).json()) as { data: { rows: Array<{ candidates: Array<{ label: string; postalCode: string | null }> }> } }
  const own = batch.data.rows[0]!.candidates.find((c) => c.label === listed?.areaLabel)?.postalCode
  expect(own).toMatch(/^\d{5}$/)
  expect(own).not.toBe("12810")
  expect(listed?.cells.postalCode).toBe(own)
  await pickTebet(page, kec)
  await page.getByRole("button", { name: "Simpan & Periksa" }).click()
  await expect(page.getByRole("tab", { name: "Siap (1)" })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText(/Tebet Barat/).first()).toBeVisible()
})

// Sol R1-4 / R1-7: a replacement upload wins over a slower earlier one, a rejected replacement drops the old file,
// and an empty Cargo tab keeps no hidden Reguler choice (Non-COD forced, `Periksa Baris` off).
test("Paket Massal: berkas pengganti selalu menang; tab Cargo kosong tanpa pilihan tersembunyi", async ({ page, context, request }) => {
  await seedMassal(context, request)
  // `lambat.xlsx` takes 1.5 s to read, so it is still in flight when the next file is picked.
  await page.addInitScript(() => {
    const orig = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = function (this: File) {
      const p = orig.call(this)
      return this.name === "lambat.xlsx" ? p.then((b) => new Promise<ArrayBuffer>((r) => setTimeout(() => r(b), 1500))) : p
    }
  })
  // Every cargo courier switched off for this gerai: the Cargo tab is empty.
  await page.route("**/api/app/bulk/services", async (route) => {
    const res = await route.fetch()
    const j = (await res.json()) as { data: { items: Array<{ cargo: boolean }> } }
    j.data.items = j.data.items.filter((i) => !i.cargo)
    await route.fulfill({ response: res, json: j })
  })
  await page.goto(`${APP}/kasir/multi`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  const group = page.getByRole("radiogroup", { name: "Ekspedisi untuk semua baris" })
  await group.getByRole("radio", { name: "J&T Express" }).click()
  await page.getByRole("button", { name: "COD · dibayar penerima" }).click()
  await page.getByRole("button", { name: "Kargo ≥ 5 kg (Non-COD)" }).click()
  await expect(group.getByRole("radio")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Non-COD", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("button", { name: "COD · dibayar penerima" })).toBeDisabled()
  await expect(page.getByText("Kargo hanya Non-COD.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Periksa Baris" })).toBeDisabled()
  await page.getByRole("button", { name: "Reguler", exact: true }).click()
  await group.getByRole("radio", { name: "J&T Express" }).click()
  await expect(page.getByRole("button", { name: "Periksa Baris" })).toBeEnabled()

  const input = page.locator('input[type="file"]')
  await input.setInputFiles({ name: "lambat.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: XLSX })
  await expect(page.getByRole("button", { name: "Membaca berkas…" })).toBeDisabled()
  const csv = "Nama Penerima,No HP,Alamat,Kecamatan/Kota,Berat (gram)\r\nDewi Lestari,081311112222,Jl. Dago No. 9,Coblong,500"
  await input.setInputFiles({ name: "cepat.csv", mimeType: "text/csv", buffer: Buffer.from(csv) })
  await expect(page.getByText("cepat.csv")).toBeVisible()
  await page.waitForTimeout(1800)
  await expect(page.getByText("cepat.csv")).toBeVisible()
  await expect(page.getByText("lambat.xlsx")).toHaveCount(0)

  // A rejected replacement drops the previous file: nothing of `cepat.csv` is sent anymore.
  await input.setInputFiles({ name: "catatan.txt", mimeType: "text/plain", buffer: Buffer.from("halo") })
  await expect(page.getByText("Pilih berkas Excel .xlsx atau .csv.")).toBeVisible()
  await expect(page.getByText("cepat.csv")).toHaveCount(0)
  const sent = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/app/bulk")
  await page.getByRole("button", { name: "Periksa Baris" }).click()
  expect(((await sent).postDataJSON() as { csv?: string }).csv).toBeUndefined()
})

// Hosted CI 2026-12-28: the pickup address arrived between aim and click, the description took a third line and the
// form moved 16 px, so a tap on the Cargo tab landed beside it.
test("Paket Massal: alamat titik jemput yang datang belakangan tidak menggeser formulir", async ({ page, context, request }, info) => {
  test.skip(info.project.name === "phone-390", "a phone wraps the whole address on purpose")
  await seedMassal(context, request)
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/pos-config", async (route) => {
    await held
    await route.continue()
  })
  await page.goto(`${APP}/kasir/multi`)
  const tab = page.getByRole("button", { name: "Kargo ≥ 5 kg (Non-COD)" })
  await expect(page.locator("[data-pickup-chip][data-loading]")).toBeVisible()
  const before = (await tab.boundingBox())!.y
  release()
  await expect(page.locator("[data-pickup-chip]:not([data-loading])")).toBeVisible()
  expect((await tab.boundingBox())!.y).toBe(before)
})

// Sol R2-3 / R2-4: a rejected file picked while another is still being read ends `Membaca berkas…`; services that
// load after the Cargo tab was opened default to a cargo service (never a hidden Reguler one).
test("Paket Massal: berkas ditolak saat yang lain masih dibaca; layanan terlambat mengikuti tab Cargo", async ({ page, context, request }) => {
  await seedMassal(context, request)
  await page.addInitScript(() => {
    const orig = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = function (this: File) {
      const p = orig.call(this)
      return this.name === "lambat.xlsx" ? p.then((b) => new Promise<ArrayBuffer>((r) => setTimeout(() => r(b), 1500))) : p
    }
  })
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/bulk/services", async (route) => {
    await held
    await route.continue()
  })
  await page.goto(`${APP}/kasir/multi`)
  await page.getByRole("button", { name: "Kargo ≥ 5 kg (Non-COD)" }).click()
  release()
  const group = page.getByRole("radiogroup", { name: "Ekspedisi untuk semua baris" })
  await expect(group.locator('[role=radio][aria-checked="true"]')).toContainText("Cargo")
  await expect(page.getByRole("button", { name: "Non-COD", exact: true })).toHaveAttribute("aria-pressed", "true")

  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  const input = page.locator('input[type="file"]')
  await input.setInputFiles({ name: "lambat.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: XLSX })
  await expect(page.getByRole("button", { name: "Membaca berkas…" })).toBeVisible()
  await input.setInputFiles({ name: "catatan.txt", mimeType: "text/plain", buffer: Buffer.from("halo") })
  await expect(page.getByText("Pilih berkas Excel .xlsx atau .csv.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Membaca berkas…" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Periksa Baris" })).toBeEnabled()
  // The slow read finishing later publishes nothing.
  await page.waitForTimeout(1800)
  await expect(page.getByText("lambat.xlsx")).toHaveCount(0)
})

// TASK-903: typed rows outlive a reload and a look at another page, in this tab only; `Mulai Baru` and a sent list end them.
test("Paket Massal: isian yang belum dikirim kembali setelah muat ulang", async ({ page, context, request }) => {
  await seedMassal(context, request)
  await page.goto(`${APP}/kasir/multi`)
  await expect(page.getByRole("radio", { name: "J&T Express" })).toBeVisible()
  await page.reload()
  const back = page.getByText("Isian terakhir dikembalikan.")
  await expect(page.getByRole("radio", { name: "J&T Express" })).toBeVisible()
  await expect(back).toHaveCount(0)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  await page.getByLabel("Nama penerima").fill("Rina Contoh")
  await page.goto(`${APP}/kiriman`)
  await page.goto(`${APP}/kasir/multi`)
  await expect(back).toBeVisible()
  await expect(page.getByLabel("Nama penerima")).toHaveValue("Rina Contoh")
  await expect(page.getByText("Ibu Siti Nisa").first()).toBeVisible()
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/massal-kembali-${test.info().project.name}.png` })
  await page.getByRole("button", { name: "Mulai Baru" }).click()
  await expect(back).toHaveCount(0)
  await expect(page.getByLabel("Nama penerima")).toHaveValue("")
  await expect(page.getByRole("list", { name: "Pilihan pengirim" })).toBeVisible()
  await page.reload()
  await expect(page.getByRole("radio", { name: "J&T Express" })).toBeVisible()
  await expect(back).toHaveCount(0)
})
