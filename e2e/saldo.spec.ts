import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"

// Spec 09 §3: the operator can tell a low Mengantar balance from any other reason a resi is missing. Runs at 390 and
// 1280: the advice before issuing (never for COD), the hold with `Cek Saldo`, the pickup scan and the Paket Massal summary.
const h = { origin: APP, "content-type": "application/json" }
const AREA = "5fc64714f8f44b34aa4cdd60"

/** A connected gerai with one sender and recipient and a Mengantar balance of Rp5.000: less than one Non-COD parcel. */
async function lowBalance(page: Page) {
  const api = page.context().request
  const data = async <T>(path: string, body: unknown) => ((await (await api.post(`${APP}/api/app${path}`, { headers: h, data: body })).json()) as { data: T }).data
  const email = uniqueEmail("e2e-saldo")
  const { otpId } = await data<{ otpId: string }>("/auth/signup/request", { email, turnstileToken: "ok" })
  const { ticket } = await data<{ ticket: string }>("/auth/signup/verify", { otpId, code: (await lastMail(api, email, "signup_otp")).code })
  await data("/auth/signup/complete", { ticket, name: "Bu Saldo", password: "saldo-e2e-kuat-12" })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `s${Date.now().toString(36)}`, name: "Gerai Saldo", connect: true } })).status()).toBe(201)
  const topUp = (idr: number) => data("/dev/mock-invoices", { topUp: idr })
  await topUp(5_000)
  const sender = (await data<{ item: { id: string } }>("/contacts/senders", { name: "Ibu Siti Nisa", phone: "081234567890" })).item.id
  const recipient = (await data<{ item: { id: string } }>("/contacts/recipients", { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: AREA, areaLabel: "Tebet Barat" })).item.id
  const dispatch = async (expected: Record<string, unknown>) => {
    const { slug } = await data<{ slug: string }>("/quotes/freeze", { destinationAreaId: AREA, weightGram: 1000, mode: "none", serviceCode: "JT" })
    await data(`/shipments/${slug}/parties`, { senderId: sender, recipientId: recipient, content: "Pakaian", prohibitedAck: true })
    expect(await data(`/shipments/${slug}/dispatch`, {})).toMatchObject(expected)
    return slug
  }
  return { topUp, hold: () => dispatch({ state: "provider_unpaid_hold", cause: "balance" }), issue: () => dispatch({ state: "issued" }) }
}

// The mock seller balance is shared by every gerai on the dev server.
test.afterEach(async ({ page }) => {
  await page.context().request.post(`${APP}/api/app/dev/mock-invoices`, { headers: h, data: { sellerBalance: 1_000_000 } })
})

const advice = (page: Page) => page.getByRole("status").filter({ hasText: "Saldo Mengantar Rp 5.000 (dicek " }).filter({ visible: true })
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)

test("Kasir: saldo kurang diberi tahu sebelum resi dibuat, dan tidak untuk COD", async ({ page }, info) => {
  await lowBalance(page)
  await page.goto(`${APP}/kasir`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  await expect(advice(page)).toContainText("Kiriman COD tetap bisa dikirim.")
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("saldo-kasir.png"), fullPage: true })
  await page.getByRole("button", { name: "COD Barang" }).click()
  await page.getByLabel("Harga barang (COD)").fill("150000")
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByText(/^Saldo Mengantar Rp/)).toHaveCount(0)
})

test("Kiriman tertahan: sebab saldo jelas, Cek Saldo setelah isi saldo, lalu resi terbit", async ({ page }, info) => {
  const { topUp, hold } = await lowBalance(page)
  const slug = await hold()
  await page.goto(`${APP}/kiriman/${slug}`)
  await expect(page.getByText("Menunggu saldo Mengantar").first()).toBeVisible()
  await expect(advice(page)).toBeVisible()
  const check = page.getByRole("button", { name: "Cek Saldo" })
  if (info.project.name === "phone-390") expect((await check.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("saldo-tertahan.png"), fullPage: true })
  await topUp(200_000)
  // A reading younger than 10 s is reused, so an early click may still show the old one.
  await expect(async () => {
    await check.click()
    await expect(page.getByText("Saldo sudah cukup: tekan Bayar ke Mengantar & Terbitkan Resi.")).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 25_000 })
  await page.getByRole("button", { name: "Bayar ke Mengantar & Terbitkan Resi" }).click()
  await expect(page.getByText(/^JT\d{10}$/).first()).toBeVisible()
})

test("Pickup: paket tanpa resi ditolak dengan sebabnya", async ({ page }) => {
  const { topUp, hold, issue } = await lowBalance(page)
  const slug = await hold()
  // The courier is listed once a parcel with a resi waits for pickup; the held one stays unpaid until somebody pays it.
  await topUp(200_000)
  await issue()
  const { data } = (await (await page.context().request.post(`${APP}/api/app/pickup/open`, { headers: h, data: { courier: "JT" } })).json()) as { data: { batch: { id: string } } }
  expect(data.batch.id).toBeTruthy()
  await page.goto(`${APP}/kiriman?tab=pickup`)
  await page.getByRole("listitem").filter({ hasText: "J&T" }).getByRole("button", { name: /Pindai/ }).click()
  const box = page.getByLabel("Pindai barcode resi atau QR INV")
  await box.fill(slug)
  await box.press("Enter")
  await expect(page.getByRole("alert")).toContainText(/saldo.*Jangan serahkan ke kurir\./i)
})

test("Paket Massal: saran saldo sebelum dibuat, lalu ringkasan membedakan terbit dan menunggu saldo", async ({ page }, info) => {
  await lowBalance(page)
  const csv = [
    "Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram),Panjang,Lebar,Tinggi,COD (Rp),Nilai Barang (Rp),Catatan",
    "Rina Kartika,0857-1234-8821,Jl. Tebet Barat No. 14,Tebet Barat,12810,Pakaian,1000,,,,0,150000,",
    "Dewi Lestari,081355556666,Jl. Tebet Barat No. 20,Tebet Barat,12810,Kaos,700,,,,,,",
  ]
  await page.goto(`${APP}/kasir/multi`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  await page.getByRole("radio", { name: "J&T Express" }).click()
  await page.locator('input[type="file"]').setInputFiles({ name: "paket.csv", mimeType: "text/csv", buffer: Buffer.from(csv.join("\r\n")) })
  await page.getByRole("button", { name: "Periksa Baris" }).click()
  await expect(page.getByRole("tab", { name: "Siap (2)" })).toBeVisible({ timeout: 30_000 })
  await expect(advice(page)).toBeVisible()
  await page.getByRole("checkbox", { name: /Isi semua paket bukan barang terlarang/ }).check()
  await page.getByRole("button", { name: "Buat 2 Kiriman" }).click()
  await expect(page.getByText("Terbit 0 · Menunggu saldo 2", { exact: true })).toBeVisible({ timeout: 30_000 })
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("saldo-massal.png"), fullPage: true })
})
