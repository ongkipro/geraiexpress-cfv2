import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"

test.describe("TASK-105 accounts", () => {
  test("account without a gerai: status page, log out, log in, reset password", async ({ page, request, context }) => {
    // The UI sign-up (gerai → titik jemput → akun + OTP) is covered in onboarding.spec.ts (TASK-739); here the account
    // is made through the same endpoints so the applicant has no gerai yet.
    const email = uniqueEmail("e2e-owner")
    const api = context.request
    const h = { origin: APP, "content-type": "application/json" }
    const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
    const { code } = await lastMail(request, email, "signup_otp")
    const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code } })).json()) as { data: { ticket: string } }).data
    expect((await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Ani Lestari", password: "sandi-e2e-kuat-1" } })).status()).toBe(201)
    // Signed in without a gerai, `/daftar` has two steps (no account step).
    await page.goto(`${APP}/daftar`)
    await expect(page.getByText("Langkah 1 / 2")).toBeVisible()
    // No gerai yet → the workspace sends the applicant to the application status page.
    await page.goto(`${APP}/`)
    await expect(page).toHaveURL(/\/daftar\/status$/)
    await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()

    await page.getByRole("button", { name: "Keluar" }).click()
    await expect(page).toHaveURL(/\/masuk$/)
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Kata sandi").fill("salah-sekali-9")
    await page.getByRole("button", { name: "Masuk" }).click()
    await expect(page.getByRole("alert")).toHaveText("Email atau kata sandi salah.")
    await page.getByLabel("Kata sandi").fill("sandi-e2e-kuat-1")
    await page.getByRole("button", { name: "Masuk" }).click()
    await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()
    // Signed in, both sign-in pages go where a sign-in goes: home, which sends an account without a gerai to its status.
    for (const path of ["/masuk", "/masuk/kode"]) {
      await page.goto(`${APP}${path}`)
      await expect(page).toHaveURL(/\/daftar\/status$/)
      await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()
    }

    await page.getByRole("button", { name: "Keluar" }).click()
    await page.getByRole("link", { name: "Lupa kata sandi?" }).click()
    await expect(page.getByRole("heading", { name: "Atur Ulang Kata Sandi" })).toBeVisible()
    await page.getByLabel("Email").fill(email)
    await page.getByRole("button", { name: "Kirim Tautan" }).click()
    await expect(page.getByText("Jika email terdaftar")).toBeVisible()
    const { link } = await lastMail(request, email, "password_reset")
    await page.goto(link)
    await page.getByLabel("Kata sandi baru", { exact: true }).fill("sandi-baru-e2e-2")
    await page.getByLabel("Ulangi kata sandi baru").fill("sandi-baru-e2e-2")
    await page.getByRole("button", { name: "Simpan" }).click()
    await expect(page.getByText("Kata sandi sudah diganti")).toBeVisible()
    // The reset link is single use.
    await page.goto(link)
    await page.getByLabel("Kata sandi baru", { exact: true }).fill("sandi-baru-e2e-3")
    await page.getByLabel("Ulangi kata sandi baru").fill("sandi-baru-e2e-3")
    await page.getByRole("button", { name: "Simpan" }).click()
    await expect(page.getByRole("alert")).toContainText("tidak berlaku atau sudah dipakai")
  })

  // A deep link (the security e-mail opens `/akun`) and a session that ends on an open page both come back to their page.
  // The path never shows in the sign-in address: request URLs are logged.
  test("signing in goes back to the page that asked for it, by password and by emailed code", async ({ page, request, context }) => {
    const email = uniqueEmail("e2e-kembali")
    const api = context.request
    const h = { origin: APP, "content-type": "application/json" }
    const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
    const { code } = await lastMail(request, email, "signup_otp")
    const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code } })).json()) as { data: { ticket: string } }).data
    expect((await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Ani Lestari", password: "sandi-e2e-kuat-1" } })).status()).toBe(201)
    expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `bal${Date.now().toString(36)}`, name: "Toko Kembali" } })).status()).toBe(201)
    const password = async () => {
      await page.getByLabel("Email").fill(email)
      await page.getByLabel("Kata sandi").fill("sandi-e2e-kuat-1")
      await page.getByRole("button", { name: "Masuk", exact: true }).click()
    }

    await context.clearCookies()
    await page.goto(`${APP}/kiriman?tab=draf-qr`)
    await expect(page).toHaveURL(`${APP}/masuk`)
    await password()
    await expect(page).toHaveURL(`${APP}/kiriman?tab=draf-qr`)

    await context.clearCookies()
    await page.goto(`${APP}/akun`)
    await expect(page).toHaveURL(`${APP}/masuk`)
    await page.getByLabel("Email").fill(email)
    await page.getByRole("link", { name: "Masuk dengan Kode Email" }).click()
    await page.getByRole("button", { name: "Kirim Kode" }).click()
    await page.getByLabel("Kode masuk").fill((await lastMail(request, email, "login_code")).code!)
    await page.getByRole("button", { name: "Masuk", exact: true }).click()
    await expect(page).toHaveURL(`${APP}/akun`)

    // The session ends while a page is open: the way in instead of a retry that cannot help, and no redirect by itself.
    await page.route("**/api/app/contacts/recipients?*", (r) => r.fulfill({ status: 401, json: { ok: false, error: { code: "UNAUTHENTICATED", message: "Sesi Anda berakhir. Silakan masuk lagi.", field_errors: {} } } }))
    await page.goto(`${APP}/kontak/penerima`)
    const ended = page.getByRole("alert").filter({ hasText: "Sesi Anda berakhir. Silakan masuk lagi." })
    await expect(ended).toBeVisible()
    await expect(page).toHaveURL(`${APP}/kontak/penerima`)
    await expect(ended.getByRole("button", { name: "Coba lagi" })).toHaveCount(0)
    await context.clearCookies()
    await page.unroute("**/api/app/contacts/recipients?*")
    await ended.getByRole("link", { name: "Masuk" }).click()
    await expect(page).toHaveURL(`${APP}/masuk`)
    await password()
    await expect(page).toHaveURL(`${APP}/kontak/penerima`)
  })

  test("invitation acceptance creates a Kasir account once", async ({ page, request, context }) => {
    // Owner signs up through the API and gets a tenant by the local seed endpoint-free path: drive the UI only for the invitee.
    const ownerEmail = uniqueEmail("e2e-inviter")
    const api = context.request
    const origin = { origin: APP, "content-type": "application/json" }
    const r1 = await api.post(`${APP}/api/app/auth/signup/request`, { headers: origin, data: { email: ownerEmail, turnstileToken: "ok" } })
    const { otpId } = ((await r1.json()) as { data: { otpId: string } }).data
    const { code } = await lastMail(request, ownerEmail, "signup_otp")
    const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: origin, data: { otpId, code } })).json()) as { data: { ticket: string } }).data
    expect((await api.post(`${APP}/api/app/auth/signup/complete`, { headers: origin, data: { ticket, name: "Pak Budi", password: "pemilik-kuat-12" } })).status()).toBe(201)
    const seed = await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: origin, data: { slug: `e2e${Date.now().toString(36)}`, name: "Toko E2E" } })
    expect(seed.status()).toBe(201)
    const kasirEmail = uniqueEmail("e2e-kasir")
    expect((await api.post(`${APP}/api/app/members/invitations`, { headers: origin, data: { email: kasirEmail } })).status()).toBe(201)
    const { link } = await lastMail(request, kasirEmail, "kasir_invite")
    await context.clearCookies()
    await page.goto(link)
    await expect(page.getByRole("heading", { name: "Gabung sebagai Kasir" })).toBeVisible()
    await expect(page.getByText("Toko E2E")).toBeVisible()
    await page.getByLabel("Nama lengkap").fill("Sari Kasir")
    await page.getByLabel("Buat kata sandi").fill("kasir-e2e-kuat-1")
    await page.getByRole("button", { name: "Buat Akun" }).click()
    // The Kasir lands in the workspace: Kasir home, no Keuangan menu.
    await expect(page.getByRole("heading", { name: "Tugas Loket Hari Ini" })).toBeVisible()
    // Below 1024 px the sidebar starts as the icon rail (visual 07 §1.2), which hides the gerai name.
    if ((page.viewportSize()?.width ?? 0) >= 1024) await expect(page.locator("[data-slot=sidebar]").getByText("Toko E2E", { exact: true })).toBeVisible()
    await expect(page.getByRole("link", { name: "Keuangan" })).toHaveCount(0)
    await context.clearCookies()
    await page.goto(link)
    await expect(page.getByRole("alert")).toContainText("Undangan tidak berlaku")
  })
})
