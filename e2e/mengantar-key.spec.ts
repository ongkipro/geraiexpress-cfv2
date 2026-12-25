import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// TASK-740: a new gerai whose email already has a Mengantar account is pointed to Pengaturan › Mengantar once per
// session, finds the key tutorial there, connects, then sees the key as saved; replacing it needs the emailed code.
test("API key Mengantar: arahan, tutorial, tersimpan, ganti pakai kode email", async ({ page, context, request }, info) => {
  const email = uniqueEmail("sudahada")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kunci", password: "kunci-e2e-kuat-1" } })
  const slug = `k${Date.now().toString(36)}`
  const app = await api.post(`${APP}/api/app/onboarding/application`, {
    headers: h,
    data: {
      slug,
      businessName: "Gerai Kunci",
      contactWhatsapp: "0812-3456-7890",
      sellerEmail: email,
      consentMengantar: true,
      outlet: { name: "Gerai Kunci", picName: "Bu Kunci", picPhone: "081234567890", areaId: "5fc62f5df8f44b34aa4c0d8c", areaLabel: "Dago, Coblong, Kota Bandung", streetAddress: "Jl. Contoh No. 1", postalCode: "40135" },
    },
  })
  expect(app.status(), await app.text()).toBeLessThan(300)

  // First entry: the dialog points to the settings page; dismissing keeps it away for this tab session.
  await page.goto(`${APP}/`)
  const dialog = page.getByRole("dialog", { name: "Satu langkah lagi: hubungkan Mengantar" })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Nanti" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText("Hubungkan akun Mengantar gerai")).toBeVisible()
  await page.reload()
  await expect(page.getByText("Hubungkan akun Mengantar gerai")).toBeVisible()
  await expect(dialog).toHaveCount(0)
  // The callout is the one next step: no checklist beside it, and an unconnected gerai never reads "Semua beres".
  await expect(page.getByText("Belum ada kiriman", { exact: true }).first()).toBeVisible()
  await expect(page.getByText("Semua beres", { exact: false })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Persiapan kiriman pertama" })).toHaveCount(0)
  await page.getByRole("link", { name: "Hubungkan Sekarang" }).click()
  await expect(page).toHaveURL(/\/pengaturan\/mengantar$/)
  await expect(page.getByText("Cara mengambil API Key")).toBeVisible()
  await expect(page.locator("ol").getByText(email)).toBeVisible()
  if (isPhone(info)) expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)

  await page.getByLabel("API Key Mengantar").fill("API-E2E-KUNCI-LAMA-1")
  await page.getByRole("button", { name: "Hubungkan Akun" }).click()
  // Saved: no open field, a saved row and a change action.
  await expect(page.getByText("API Key Mengantar tersimpan.", { exact: false })).toBeVisible()
  await expect(page.getByLabel("API Key Mengantar")).toHaveCount(0)
  await expect(page.getByText(/^Tersimpan/).first()).toBeVisible()

  // Replacing a working key: the code goes to the login email.
  await page.getByRole("button", { name: "Ubah API Key" }).click()
  await expect(page.getByText(`Kode verifikasi sudah dikirim ke ${email}`, { exact: false })).toBeVisible()
  await page.getByLabel("API Key baru").fill("API-E2E-KUNCI-BARU-2")
  await page.getByLabel("Kode verifikasi (6 digit)").fill((await lastMail(request, email, "mengantar_key_otp")).code)
  await page.getByRole("button", { name: "Simpan API Key Baru" }).click()
  await expect(page.getByText("API Key Mengantar tersimpan.", { exact: false })).toBeVisible()
  await expect(page.getByRole("button", { name: "Ubah API Key" })).toBeVisible()

  // Connected: the dialog and the dashboard callout are gone.
  await page.evaluate(() => sessionStorage.clear())
  await page.goto(`${APP}/`)
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible()
  await expect(page.getByText("Hubungkan akun Mengantar gerai")).toHaveCount(0)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Persiapan kiriman pertama" }).getByRole("listitem").first()).toContainText("Selesai")
})
