import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, stubWorkspace, uniqueEmail } from "./helpers"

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

// TARIF-02 and TARIF-07 (spec 04 §2, spec 03 §1): the owner brings returns back to the gerai and asks for the COD
// recipient score again, both inline on the page.
test("Pengaturan Mengantar: Kembalikan Retur ke Gerai dan Skor penerima COD", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const settings = { webhookUrl: null, webhookState: "active", hasSecret: false, lastEventAt: null, lastFailureAt: null, lastPolledAt: null, lastSyncStatus: "ok", onboardingState: "connected", sellerId: "s-contoh", sellerEmail: "contoh@contoh.test", environment: "production", keyVersion: 1, rotationState: "idle", canSyncKey: false, canManualPoll: false, partnerWebhook: true, verification: null, correction: null, connectWait: null, receiverScore: "forbidden" }
  await page.route("**/api/app/settings/mengantar", (r) => r.fulfill({ json: { ok: true, data: settings } }))
  await page.route("**/api/app/settings/mengantar/return-address", (r) => r.fulfill({ json: { ok: true, data: { different: true } } }))
  const posts: Array<{ path: string; body: string | null }> = []
  await page.route("**/api/app/settings/mengantar/return-address/off", (r) => {
    posts.push({ path: "off", body: r.request().postData() })
    return posts.length === 1
      ? r.fulfill({ status: 502, json: { ok: false, error: { code: "RETURN_ADDRESS_FAILED", message: "Belum bisa diubah. Coba lagi.", field_errors: {} } } })
      : r.fulfill({ json: { ok: true, data: { different: false } } })
  })
  await page.route("**/api/app/settings/mengantar/receiver-score/retry", (r) => r.fulfill({ json: { ok: true, data: { receiverScore: "unknown" } } }))
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}-${info.project.name}.png`, fullPage: true })
  }
  const tall = async (name: string) => isPhone(info) && expect((await page.getByRole("button", { name, exact: true }).boundingBox())!.height, name).toBeGreaterThanOrEqual(44)

  await page.goto(`${APP}/pengaturan/mengantar`)
  const score = page.locator("[data-receiver-score]")
  await expect(score).toContainText("Belum aktif")
  await expect(score).toContainText("Minta akses skor penerima ke CS Mengantar, lalu tekan Cek Lagi.")
  await expect(page.getByText("tidak tiba di Meja Retur gerai")).toBeVisible()
  await tall("Cek Lagi")
  await tall("Kembalikan Retur ke Gerai")
  await shot("mengantar-awal")
  await score.getByRole("button", { name: "Cek Lagi" }).click()
  await expect(score).toContainText("Akan dicek pada penerima COD berikutnya.")
  await expect(score).toContainText("Belum dicek")

  await page.getByRole("button", { name: "Kembalikan Retur ke Gerai" }).click()
  await expect(page.getByText("Berlaku untuk kiriman berikutnya. Kiriman yang sudah terbit tetap memakai alamat retur lama.")).toBeVisible()
  expect(posts).toEqual([])
  await tall("Ya, Kembalikan")
  await page.getByRole("button", { name: "Ya, Kembalikan" }).click()
  await expect(page.getByText("Belum bisa diubah. Coba lagi.")).toBeVisible()
  await shot("mengantar-konfirmasi")
  await page.getByRole("button", { name: "Ya, Kembalikan" }).click()
  await expect(page.getByText("Alamat retur dikembalikan ke gerai.")).toBeVisible()
  await expect(page.getByText("tidak tiba di Meja Retur gerai")).toHaveCount(0)
  expect(posts.map((p) => p.body)).toEqual([null, null])
  await shot("mengantar-selesai")
})
