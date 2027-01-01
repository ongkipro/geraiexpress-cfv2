import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail, sideways } from "./helpers"

// TASK-309: owner dashboard with the WIB period filter (preset applies at once, URL state, custom range with
// Terapkan, 180-day limit) and the Kasir home without money.
test("Beranda: filter periode, URL, rentang khusus", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-dasbor")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Dasbor", password: "dasbor-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `d${Date.now().toString(36)}`, name: "Gerai Dasbor", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/`)
  if (page.viewportSize()!.width < 768) {
    // On-screen keyboard open (`data-kb`, set by the shell from the visual viewport; a real keyboard cannot be opened
    // here): the fixed bottom navigation steps aside instead of floating over the form (owner iPhone 2026-12-09).
    const bottom = page.getByRole("navigation", { name: "Navigasi utama" })
    await expect(bottom).toBeVisible()
    await page.evaluate(() => document.documentElement.setAttribute("data-kb", ""))
    await expect(bottom).toBeHidden()
    await page.evaluate(() => document.documentElement.removeAttribute("data-kb"))
    await expect(bottom).toBeVisible()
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
    expect(await sideways(page)).toBeLessThanOrEqual(0)
    const today = cal.locator('[data-today="true"] button')
    expect((await today.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    // Nothing applies until `Terapkan`; one tap on a finished range starts a new one, and the highlight is that range.
    await today.click()
    await expect(cal.locator('td[data-selected="true"]')).toHaveCount(1)
    await expect(cal.locator('td[data-today="true"][data-selected="true"]')).toHaveCount(1)
    await expect(page).not.toHaveURL(/dari=/)
    await cal.getByRole("button", { name: "Terapkan" }).click()
    await expect(page).toHaveURL(new RegExp(`\\?dari=${iso}&sampai=${iso}$`))
    // `Terapkan` closes the calendar (owner 2026-12-09); the field shows the applied dates.
    await expect(cal).toHaveCount(0)
    await expect(page.getByRole("combobox", { name: /^Periode:/ })).not.toContainText("Tanggal tertentu")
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
    // An applied range reopens from the list, which never stays open over the calendar.
    await expect(cal).toHaveCount(0)
    await choose(/^Tanggal tertentu/)
    await expect(cal).toBeVisible()
    await expect(page.getByRole("listbox")).toHaveCount(0)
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
    // The field keeps the full row after applying; reopening shows the applied range, and applying it again goes nowhere.
    await expect(cal).toHaveCount(0)
    expect((await page.getByRole("combobox", { name: /^Periode:/ }).boundingBox())!.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 40)
    const sameUrl = page.url()
    await choose(/^Tanggal tertentu/)
    await expect(cal.locator('td[data-selected="true"]')).toHaveCount(4)
    expect((await days.first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await days.nth(1).click()
    await days.nth(4).click()
    await cal.getByRole("button", { name: "Terapkan" }).click()
    await expect(cal).toHaveCount(0)
    expect(page.url()).toBe(sameUrl)
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`dari=${iso}`))
    await choose(/^Tanggal tertentu/)
    await expect(caption).toHaveText(thisMonth)
    // `Ukuran Teks` 125%: the seven columns still fit the screen.
    await page.evaluate(() => { document.documentElement.style.fontSize = "125%" })
    const wide = (await cal.locator("table").boundingBox())!
    expect(wide.x + wide.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(await sideways(page)).toBeLessThanOrEqual(0)
    // A 360 px phone at 125%: still inside the screen, and a day is still a 44 px target.
    const size = page.viewportSize()!
    await page.setViewportSize({ width: 360, height: size.height })
    // The resize settles over a frame or two (hosted CI 2026-12-10 measured mid-reflow): poll; a real overflow still fails.
    await expect.poll(() => sideways(page)).toBeLessThanOrEqual(0)
    const day = (await cal.locator("td button").first().boundingBox())!
    expect(Math.min(day.width, day.height)).toBeGreaterThanOrEqual(44)
    await page.getByRole("combobox", { name: /^Periode:/ }).click()
    // In the page before it is shown, an option has no box yet (hosted CI 2026-12-30).
    const last = page.getByRole("option", { name: /^90 hari terakhir/ })
    await expect(last).toBeVisible()
    const opt = (await last.boundingBox())!
    expect(opt.x + opt.width).toBeLessThanOrEqual(360)
    // Escape right after opening can land before the list takes keyboard focus (hosted CI 2026-12-09: the list stayed
    // open and the next option click waited out the test). Press until it is closed.
    await expect(async () => {
      await page.keyboard.press("Escape")
      await expect(page.getByRole("listbox")).toHaveCount(0, { timeout: 1_000 })
    }).toPass({ timeout: 10_000 })
    await page.setViewportSize(size)
    await page.evaluate(() => { document.documentElement.style.fontSize = "" })
    // Back / Forward across a preset applied here shows that preset, not a stale date draft (codex R2).
    await choose(/^30 hari terakhir/)
    await expect(page).toHaveURL(/\?periode=30d$/)
    await expect(cal).toHaveCount(0)
    await page.goBack()
    // Back to the applied range: the field shows its dates, the calendar stays closed.
    await expect(page).toHaveURL(/dari=/)
    await expect(page.getByRole("combobox", { name: /^Periode:/ })).not.toContainText("hari terakhir")
    await expect(cal).toHaveCount(0)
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
  // Owner 2027-01-01: two months were too big. One month, and nothing cut off.
  const pop = page.locator("[data-slot=popover-content]")
  await expect(pop.locator(".rdp-month")).toHaveCount(1)
  await expect.poll(async () => Math.round((await pop.boundingBox())!.width)).toBeLessThanOrEqual(440)
  expect(await pop.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: test.info().outputPath("periode.png") })
  await page.getByLabel("Dari", { exact: true }).fill(today)
  await page.getByLabel("Sampai", { exact: true }).fill(today)
  await page.getByRole("button", { name: "Terapkan" }).click()
  await expect(page).toHaveURL(/\?dari=\d{4}-\d{2}-\d{2}&sampai=\d{4}-\d{2}-\d{2}$/)
  await page.getByRole("button", { name: /^Periode:/ }).click()
  await page.getByLabel("Dari", { exact: true }).fill("01/01/2020")
  await page.getByRole("button", { name: "Terapkan" }).click()
  await expect(page.getByText("Maksimal 180 hari")).toBeVisible()
  await page.keyboard.press("Escape")

})
