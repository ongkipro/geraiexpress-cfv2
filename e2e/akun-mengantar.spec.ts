import { expect, test } from "./fixtures"
import type { Page } from "@playwright/test"
import { APP, sideways, uniqueEmail, lastMail } from "./helpers"

// `Aktifkan akun Mengantar` (TASK-873, DEC-383). What Mengantar reports is stubbed; the rules behind it are proven in
// apps/worker/test/onboarding/account-step.test.ts.
type Step = { email: string | null; password: boolean; kyc: string | null; shipped: boolean }

async function gerai(page: Page, first: Step, answers: Array<{ read: boolean; account: Step | null }>) {
  const api = page.context().request
  const email = uniqueEmail("e2e-aktif")
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { code } = await lastMail(api, email, "signup_otp")
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Pemilik Contoh", password: "pemilik-kuat-3" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `m${Date.now().toString(36)}`, name: "Gerai Aktif", connect: true } })).status()).toBe(201)
  let step: Step | null = first
  await page.route("**/api/app/workspace", async (r) => {
    const res = await r.fetch()
    const json = (await res.json()) as { data: { hints: Record<string, unknown> } }
    json.data.hints.mengantarAccount = step
    await r.fulfill({ response: res, json })
  })
  await page.route("**/api/app/settings/mengantar/account-check", (r) => {
    const a = answers.shift()!
    step = a.account
    return r.fulfill({ json: { ok: true, data: a } })
  })
}
const NEW: Step = { email: "gerai@contoh.test", password: false, kyc: "unverified", shipped: false }

test("Akun Mengantar baru: dashboard terbuka setelah Mengantar membenarkan kedua langkah", async ({ page }, info) => {
  await gerai(page, NEW, [{ read: true, account: { ...NEW } }, { read: true, account: { ...NEW, password: true } }, { read: true, account: null }])
  await page.goto(`${APP}/`)
  const gate = page.getByRole("region", { name: "Aktifkan akun Mengantar" })
  await expect(gate).toBeVisible()
  await expect(gate.getByText("gerai@contoh.test")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Beranda", exact: true })).toHaveCount(0)
  await expect(gate.getByRole("link", { name: /Buka Mengantar/ })).toHaveAttribute("href", /^https:\/\/(sandbox|app)\.mengantar\.com$/)
  const check = gate.getByRole("button", { name: "Periksa Akun" })
  await expect(check).toBeDisabled()
  expect(await sideways(page)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: info.outputPath("aktif.png"), fullPage: true })
  await gate.getByText("Saya sudah bisa masuk ke Mengantar").click()
  await gate.getByText("Data verifikasi sudah saya kirim").click()
  // Ticked, but Mengantar says otherwise: no way past.
  await check.click()
  await expect(gate.getByText(/Belum lengkap: kata sandi Mengantar belum dibuat/)).toBeVisible()
  await expect(gate.getByRole("button", { name: /Nanti/ })).toHaveCount(0)
  // Only the verification is left: today may go on.
  await check.click()
  await expect(gate.getByText("Belum lengkap: data verifikasi belum diterima Mengantar.")).toBeVisible()
  await expect(gate.getByRole("button", { name: "Nanti, buka dashboard" })).toBeVisible()
  await check.click()
  await expect(gate).toHaveCount(0)
  await expect(page.locator("main").getByText("Persiapan kiriman pertama")).toBeVisible()
})

test("Akun Mengantar: gerai yang sudah punya resi boleh menunda sehari; Bantuan dan Pengaturan Mengantar tetap terbuka", async ({ page }, info) => {
  await gerai(page, { ...NEW, password: true, shipped: true }, [{ read: false, account: { ...NEW, password: true, shipped: true } }])
  await page.goto(`${APP}/bantuan`)
  const gate = page.getByRole("region", { name: "Aktifkan akun Mengantar" })
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible()
  await expect(gate).toHaveCount(0)
  await page.goto(`${APP}/kiriman`)
  await expect(gate).toBeVisible()
  await gate.getByText("Data verifikasi sudah saya kirim").click()
  await gate.getByRole("button", { name: "Periksa Akun" }).click()
  await expect(gate.getByText("Mengantar belum menjawab. Coba lagi beberapa menit lagi.")).toBeVisible()
  await gate.getByRole("button", { name: "Nanti, buka dashboard" }).click()
  await expect(gate).toHaveCount(0)
  await page.reload()
  await expect(page.locator("main")).toBeVisible()
  await expect(gate).toHaveCount(0)
  // Put off, not forgotten: Beranda lists what is left and leads back (DEC-396).
  await page.goto(`${APP}/`)
  const left = page.getByRole("alert").filter({ hasText: "Akun Mengantar belum lengkap" })
  await expect(left.getByRole("listitem")).toHaveText(["Kata sandi Mengantar, selesai", "Verifikasi akun (KYC), belum"])
  expect(await sideways(page)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: info.outputPath("pengingat.png") })
  await left.getByRole("button", { name: "Lengkapi" }).click()
  await expect(gate).toBeVisible()
})
