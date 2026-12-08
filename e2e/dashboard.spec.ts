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
    // DEC-265 (TASK-737): on phones the period is the shadcn Select; `Tanggal tertentu…` unfolds a one-month range
    // calendar in place with `Terapkan`. No dialog, no platform date input.
    const sel = page.getByRole("combobox", { name: /^Periode: 7 hari terakhir/ })
    await expect(sel).toBeVisible()
    expect((await sel.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    const choose = async (name: RegExp) => {
      await page.getByRole("combobox", { name: /^Periode:/ }).click()
      await page.getByRole("option", { name }).click()
    }
    await choose(/^30 hari terakhir/)
    await expect(page).toHaveURL(/\?periode=30d$/)
    await expect(page.getByRole("combobox", { name: /^Periode: 30 hari terakhir/ })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole("combobox", { name: /^Periode: 7 hari terakhir/ })).toBeVisible()
    const iso = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
    await choose(/^Tanggal tertentu/)
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(page.locator('input[type="date"]')).toHaveCount(0)
    const cal = page.locator("[data-period-range]")
    await expect(cal).toBeVisible()
    // The calendar and its days stay inside the screen, and a day is a 44 px target.
    const box = (await cal.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    const today = cal.locator('[data-today="true"] button')
    expect((await today.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    // Nothing applies until `Terapkan`; one tap on a finished range starts a new one, and the highlight is that range.
    await today.click()
    await expect(cal.locator('td[data-selected="true"]')).toHaveCount(1)
    await expect(cal.locator('td[data-today="true"][data-selected="true"]')).toHaveCount(1)
    await expect(page).not.toHaveURL(/dari=/)
    await cal.getByRole("button", { name: "Terapkan" }).click()
    await expect(page).toHaveURL(new RegExp(`\\?dari=${iso}&sampai=${iso}$`))
    await expect(cal).toBeVisible()
    // While a draft is open over a preset the field's name follows what it shows, and choosing the preset that is
    // still applied only closes the draft (no navigation).
    await page.goBack()
    await expect(page.getByRole("combobox", { name: /^Periode: 7 hari terakhir/ })).toBeVisible()
    await choose(/^Tanggal tertentu/)
    await expect(page.getByRole("combobox", { name: "Periode: Tanggal tertentu, belum diterapkan" })).toBeVisible()
    const urlBefore = page.url()
    await choose(/^7 hari terakhir/)
    await expect(cal).toHaveCount(0)
    expect(page.url()).toBe(urlBefore)
    await page.goForward()
    await expect(page).toHaveURL(new RegExp(`dari=${iso}`))
    // A range in the previous month, then Back: the calendar shows the month of the range that is applied again.
    const caption = cal.locator(".rdp-month_caption")
    const thisMonth = await caption.innerText()
    const prev = cal.getByRole("button", { name: /sebelumnya|previous/i })
    await prev.click()
    await expect(caption).not.toHaveText(thisMonth)
    // The button keeps focus across the month change (the calendar is not rebuilt), so Enter goes on.
    await expect(prev).toBeFocused()
    // Two taps make a range: the later day first, then the earlier one, applied in order.
    const days = cal.locator("td:not([data-outside]) button:not([disabled])")
    await days.nth(4).click()
    await days.nth(1).click()
    await expect(cal.locator('td[data-selected="true"]')).toHaveCount(4)
    await cal.getByRole("button", { name: "Terapkan" }).click()
    await expect(page).not.toHaveURL(new RegExp(`dari=${iso}`))
    await expect(page).toHaveURL(/dari=\d{4}-\d{2}-02&sampai=\d{4}-\d{2}-05$/)
    // The field and the calendar keep the full row after applying, and applying the same range again goes nowhere.
    expect((await page.getByRole("combobox", { name: /^Periode:/ }).boundingBox())!.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 40)
    expect((await days.first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
    const sameUrl = page.url()
    await days.nth(1).click()
    await days.nth(4).click()
    await cal.getByRole("button", { name: "Terapkan" }).click()
    expect(page.url()).toBe(sameUrl)
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`dari=${iso}`))
    await expect(caption).toHaveText(thisMonth)
    // `Ukuran Teks` 125%: the seven columns still fit the screen.
    await page.evaluate(() => { document.documentElement.style.fontSize = "125%" })
    const wide = (await cal.locator("table").boundingBox())!
    expect(wide.x + wide.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    // A 360 px phone at 125%: still inside the screen, and a day is still a 44 px target.
    const size = page.viewportSize()!
    await page.setViewportSize({ width: 360, height: size.height })
    const day = (await cal.locator("td button").first().boundingBox())!
    expect(Math.min(day.width, day.height)).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await page.getByRole("combobox", { name: /^Periode:/ }).click()
    const opt = (await page.getByRole("option", { name: /^90 hari terakhir/ }).boundingBox())!
    expect(opt.x + opt.width).toBeLessThanOrEqual(360)
    await page.keyboard.press("Escape")
    await page.setViewportSize(size)
    await page.evaluate(() => { document.documentElement.style.fontSize = "" })
    // Back / Forward across a preset applied here shows that preset, not a stale date draft (codex R2).
    await choose(/^30 hari terakhir/)
    await expect(page).toHaveURL(/\?periode=30d$/)
    await expect(cal).toHaveCount(0)
    await page.goBack()
    await expect(cal).toBeVisible()
    await page.goForward()
    await expect(page.getByRole("combobox", { name: /^Periode: 30 hari terakhir/ })).toBeVisible()
    await expect(cal).toHaveCount(0)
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
