import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"

// TASK-309: owner dashboard with the WIB period filter (preset applies at once, URL state, custom range with
// Terapkan, 180-day limit) and the Kasir home without money.
test("Dashboard: filter periode, URL, rentang khusus", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-dasbor")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Dasbor", password: "dasbor-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `d${Date.now().toString(36)}`, name: "Gerai Dasbor", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/`)
  if (page.viewportSize()!.width < 768) {
    // DEC-260 (TASK-724): on phones the period is the platform <select>; `Tanggal tertentu…` unfolds two native date
    // inputs in place that apply once both are valid. No layer.
    const sel = page.getByRole("combobox", { name: /^Periode: 7 hari terakhir/ })
    await expect(sel).toBeVisible()
    expect((await sel.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await sel.selectOption("30d")
    await expect(page).toHaveURL(/\?periode=30d$/)
    await expect(page.getByRole("combobox", { name: /^Periode: 30 hari terakhir/ })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole("combobox", { name: /^Periode: 7 hari terakhir/ })).toBeVisible()
    const iso = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
    await page.getByRole("combobox", { name: /^Periode:/ }).selectOption("custom")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.getByLabel("Dari", { exact: true }).fill(iso)
    await page.getByLabel("Sampai", { exact: true }).fill(iso)
    await expect(page).toHaveURL(/\?dari=\d{4}-\d{2}-\d{2}&sampai=\d{4}-\d{2}-\d{2}$/)
    // Editing one end then the other keeps both as typed (codex R1): Sampai before Dari applies the swapped range, and
    // the next Dari edit uses the draft Sampai, not the applied end.
    const ago = (d: number) => new Date(Date.now() + 7 * 3600_000 - d * 86_400_000).toISOString().slice(0, 10)
    await page.getByLabel("Sampai", { exact: true }).fill(ago(6))
    await expect(page).toHaveURL(new RegExp(`dari=${ago(6)}&sampai=${iso}$`))
    await page.getByLabel("Dari", { exact: true }).fill(ago(3))
    await expect(page).toHaveURL(new RegExp(`dari=${ago(6)}&sampai=${ago(3)}$`))
    await expect(page.getByLabel("Sampai", { exact: true })).toHaveValue(ago(6))
    await page.getByLabel("Dari", { exact: true }).fill("2020-01-01")
    await expect(page.getByText("Maksimal 180 hari")).toBeVisible()
    // Back / Forward across a preset applied here shows that preset, not a stale date draft (codex R2).
    await page.getByRole("combobox", { name: /^Periode:/ }).selectOption("30d")
    await expect(page).toHaveURL(/\?periode=30d$/)
    await page.goBack()
    await expect(page.getByLabel("Sampai", { exact: true })).toHaveValue(ago(3))
    await page.goForward()
    await expect(page.getByRole("combobox", { name: /^Periode: 30 hari terakhir/ })).toHaveValue("30d")
    await expect(page.getByLabel("Dari", { exact: true })).toHaveCount(0)
    return
  }
  const trigger = page.getByRole("button", { name: /^Periode: 7 hari terakhir/ })
  await expect(trigger).toBeVisible()
  await expect(page.getByText("Estimasi Laba", { exact: true })).toBeVisible()
  await expect(page.getByText("Laba Kas", { exact: true })).toBeVisible()
  await trigger.click()
  await page.getByRole("button", { name: "30 hari terakhir" }).click()
  await expect(page).toHaveURL(/\?periode=30d$/)
  await expect(page.getByRole("button", { name: /^Periode: 30 hari terakhir/ })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole("button", { name: /^Periode: 7 hari terakhir/ })).toBeVisible()

  // Custom range typed in dd/mm/yyyy, then an over-long range is refused.
  const pad = (n: number) => String(n).padStart(2, "0")
  const wib = new Date(Date.now() + 7 * 3600_000)
  const today = `${pad(wib.getUTCDate())}/${pad(wib.getUTCMonth() + 1)}/${wib.getUTCFullYear()}`
  await page.getByRole("button", { name: /^Periode:/ }).click()
  await page.getByLabel("Dari", { exact: true }).fill(today)
  await page.getByLabel("Sampai", { exact: true }).fill(today)
  await page.getByRole("button", { name: "Terapkan" }).click()
  await expect(page).toHaveURL(/\?dari=\d{4}-\d{2}-\d{2}&sampai=\d{4}-\d{2}-\d{2}$/)
  await page.getByRole("button", { name: /^Periode:/ }).click()
  await page.getByLabel("Dari", { exact: true }).fill("01/01/2020")
  await page.getByRole("button", { name: "Terapkan" }).click()
  await expect(page.getByText("Maksimal 180 hari")).toBeVisible()
  await page.getByRole("button", { name: "Batal" }).click()

})
