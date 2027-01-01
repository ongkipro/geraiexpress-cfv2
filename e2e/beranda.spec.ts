import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail, sideways } from "./helpers"
import type { APIRequestContext, Page } from "@playwright/test"

// TASK-750 (DEC-276, visual 11 §3): Beranda leads with `Perlu dikerjakan` in three columns (Mendesak · Hari ini ·
// Menunggu orang lain), switched via chips on phones; an empty gerai shows one all-clear line; every row links to
// the list holding exactly those rows; then linked figures; the chart shows directly on desktop and phone alike.
// Kasir gets the same card and no money text. Phones show a compact header, `Perlu dikerjakan` first, two-tier
// `Ringkasan periode` cards (primary 2-col + swipeable secondary rail), compact single-row shortcuts, and the chart.
const COLUMNS = ["Mendesak", "Hari ini", "Menunggu orang lain"]
/** Nothing a Kasir sees waits on someone else: open claims are the owner's row. */
const KASIR_COLUMNS = COLUMNS.slice(0, 2)
const h = { origin: APP, "content-type": "application/json" }

async function signupOwner(api: APIRequestContext, request: APIRequestContext) {
  const email = uniqueEmail("e2e-beranda")
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Beranda", password: "beranda-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `b${Date.now().toString(36)}`, name: "Gerai Beranda", connect: true } })).status()).toBe(201)
}

/** One issued INV the sender has not paid yet (counter payment `unpaid`). */
async function seedUnpaid(api: APIRequestContext, n = 0) {
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: `08123456789${n}` } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: `08571234882${n}`, street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
  return slug
}

/** The queues in order: column headings side by side (desktop) or chips in one row (phone). */
async function expectColumns(page: Page, phone: boolean, columns = COLUMNS) {
  const card = page.getByRole("region", { name: "Perlu dikerjakan" })
  if (phone) {
    const chips = card.getByRole("group", { name: "Jenis antrean" }).getByRole("button")
    await expect(chips).toHaveText(columns.map((c) => new RegExp(`^${c}\\s*\\d+$`)))
    const boxes = await Promise.all(columns.map(async (_, i) => (await chips.nth(i).boundingBox())!))
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x)
    expect(boxes[0]!.height).toBeGreaterThanOrEqual(44)
    return card
  }
  const heads = card.getByRole("heading", { level: 3 })
  await expect(heads).toHaveText(columns)
  const boxes = await Promise.all(columns.map(async (_, i) => (await heads.nth(i).boundingBox())!))
  for (let i = 1; i < boxes.length; i++) {
    if (phone) expect(boxes[i]!.y).toBeGreaterThan(boxes[i - 1]!.y)
    else {
      expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x)
      expect(Math.abs(boxes[i]!.y - boxes[0]!.y)).toBeLessThan(2)
    }
  }
  return card
}

test("Beranda: Perlu dikerjakan — semua beres, tiga kolom, tautan baris, angka, grafik", async ({ page, context, request }, info) => {
  test.skip(!["desktop-1280", "phone-390"].includes(info.project.name), "390 and 1280 only")
  const phone = isPhone(info)
  const api = context.request
  await signupOwner(api, request)

  // New gerai: the first-shipment checklist stands in for the empty queue (next test).
  await page.goto(`${APP}/`)
  const card = page.getByRole("region", { name: "Perlu dikerjakan" })
  await expect(page.getByRole("region", { name: "Persiapan kiriman pertama" })).toBeVisible()
  await expect(card).toHaveCount(0)
  await expect(page.getByText(/Diperbarui \d{2}\.\d{2}/)).toBeVisible()

  // One unpaid INV: three columns in order; the row opens exactly the Belum Dibayar list.
  await seedUnpaid(api)
  await page.reload()
  await expectColumns(page, phone)
  await expect(card.getByText("Semua beres.")).toHaveCount(0)
  // Nothing waits on Mengantar in a fresh gerai: that column (phone: that chip) says so in one muted line.
  if (phone) {
    const chip = (n: string) => card.getByRole("button", { name: new RegExp(`^${n}`) })
    await expect(chip("Hari ini")).toHaveAttribute("aria-pressed", "true")
    await chip("Menunggu orang lain").click()
    await expect(card.getByText("Tidak ada", { exact: true })).toBeVisible()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await chip("Hari ini").click()
  } else await expect(card.getByRole("region", { name: "Menunggu orang lain" }).getByText("Tidak ada", { exact: true })).toBeVisible()
  const row = card.getByRole("link", { name: /^INV belum dibayar\s*1$/ })
  await expect(row).toHaveAttribute("href", "/kiriman?tab=belum-dibayar")
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(phone ? 44 : 40)

  // Figures: one row of plain figures after the card (no tiles), 24 px with a 12 px label; the unpaid figure links too.
  const figures = page.getByRole("region", { name: "Ringkasan periode" })
  await expect(figures.getByText("Estimasi Laba", { exact: true })).toBeVisible()
  await expect(figures.getByText("Laba Kas", { exact: true })).toBeVisible()
  // One issued INV that Mengantar has not settled: Laba Kas is not known yet, so it reads Menunggu (as in Keuangan), never Rp0.
  await expect(figures.getByRole("link", { name: /^Laba Kas/ })).toContainText("Menunggu")
  await expect(figures.getByRole("link", { name: /^Belum dibayar/ })).toHaveAttribute("href", "/kiriman?tab=belum-dibayar&terbit=1&periode=7d")
  await expect(figures.getByRole("link", { name: /^Kiriman/ })).toHaveAttribute("href", "/kiriman?terbit=1&periode=7d")
  expect((await figures.boundingBox())!.y).toBeGreaterThan((await card.boundingBox())!.y)
  await expect(figures.locator("[data-slot=card]")).toHaveCount(0)
  const sizes = await figures.getByRole("link", { name: /^Estimasi Laba/ }).evaluate((a) => [...a.children].filter((c) => !c.hasAttribute("aria-hidden")).map((c) => parseFloat(getComputedStyle(c).fontSize)))
  expect(sizes.slice(0, 2)).toEqual(phone ? [12, 18] : [12, 24])
  if (phone) {
    // Phones: one swipeable rail (cards side by side, wider than the screen); shortcuts above the queue.
    const links = figures.getByRole("link")
    const [a, b] = await Promise.all([0, 1].map(async (i) => (await links.nth(i).boundingBox())!))
    expect(Math.abs(a!.y - b!.y)).toBeLessThan(2)
    expect(await figures.getByRole("list").evaluate((u) => u.scrollWidth > u.clientWidth)).toBe(true)
    const nav = page.getByRole("navigation", { name: "Pintasan" })
    await expect(nav.getByRole("link", { name: "Kiriman Satuan" })).toHaveAttribute("href", "/kasir")
    await expect(nav.getByRole("link", { name: "Keuangan" })).toBeVisible()
  }

  // Chart: shown directly on desktop and phone alike (no extra tap, no overlay).
  const chart = page.getByRole("heading", { name: "Grafik pengiriman" })
  await expect(chart).toBeVisible()
  if (phone) await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Riwayat pengiriman" })).toBeVisible()
  // TASK-902: the parcels of the period in five places that add up, the busy hour, and the dashed line of the period before.
  const places = page.getByRole("region", { name: "Posisi paket" }).getByRole("listitem")
  await expect(places).toHaveCount(5)
  const counts = await places.evaluateAll((li) => li.map((x) => Number(x.lastElementChild!.textContent)))
  expect(counts.reduce((a, n) => a + n, 0)).toBe(1)
  await expect(page.getByRole("region", { name: "Riwayat pengiriman" }).getByRole("link", { name: "Semua" })).toHaveAttribute("href", "/kiriman?terbit=1&periode=7d")
  await expect(page.getByRole("region", { name: "Jam ramai" })).toContainText(/Paling ramai\s*\d\d\.00–\d\d\.00/)
  const before = page.getByRole("button", { name: /^Periode lalu/ })
  await expect(page.locator("figure .recharts-line")).toHaveCount(1)
  await before.click()
  await expect(before).toHaveAttribute("aria-pressed", "false")
  await expect(page.locator("figure .recharts-line")).toHaveCount(0)

  await row.click()
  await expect(page).toHaveURL(/\/kiriman\?tab=belum-dibayar$/)
})

test("Beranda: ketukan pada grafik membuka batang itu, juga setelah periode diganti", async ({ page, context, request }, info) => {
  test.skip(!["desktop-1280", "phone-390"].includes(info.project.name), "390 and 1280 only")
  const phone = isPhone(info)
  await signupOwner(context.request, request)
  await seedUnpaid(context.request)
  await page.goto(`${APP}/`)
  const chart = page.locator("figure").filter({ has: page.getByRole("group", { name: "Tampilkan seri grafik" }) })
  // The screen-reader table has one row per bar, also for days without a parcel.
  const days = chart.getByRole("table").locator("tbody tr")
  await expect(days).toHaveCount(7)
  const axis = chart.locator(".recharts-xAxis .recharts-cartesian-axis-line")
  await expect(axis).toHaveCount(1)
  // Touch without any hover before it: the chart library's own index is one event behind there.
  const tap = async (i: number) => {
    await chart.getByRole("img").scrollIntoViewIfNeeded()
    const [plot, line] = [(await chart.getByRole("img").boundingBox())!, await axis.evaluate((l) => l.getBoundingClientRect().toJSON() as { x: number; width: number })]
    const [x, y] = [line.x + (line.width * (i + 0.5)) / 7, plot.y + plot.height / 2]
    if (phone) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
  }
  const read = chart.locator("[data-chart-selected]")
  await tap(6)
  await expect(read).toContainText("Total 1")
  const today = await read.locator("strong").first().innerText()
  await tap(2)
  await expect(read).toContainText("Total 0")
  await expect(read.locator("strong").first()).not.toHaveText(today)
  await tap(6)
  await expect(read.locator("strong").first()).toHaveText(today)
  await expect(chart).toContainText("Rata-rata 0,1/hari")
  await expect(chart.locator("svg[tabindex='0']")).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("grafik.png") })

  // The choice is that date, not the seventh bar: 30 days still shows it, `Hari ini` (hours) has no such bar.
  const choose = async (name: RegExp) => {
    if (phone) {
      await page.getByRole("combobox", { name: /^Periode:/ }).click()
      await page.getByRole("option", { name }).click()
    } else {
      await page.getByRole("button", { name: /^Periode:/ }).click()
      // The preset list comes before the calendar, which has a day named "Hari ini" too.
      await page.getByRole("button", { name }).first().click()
    }
  }
  await choose(/^30 hari terakhir/)
  await expect(days).toHaveCount(30)
  await expect(read).toContainText("Total 1")
  await expect(read.locator("strong").first()).toHaveText(today)
  await choose(/^Hari ini/)
  await expect(chart).toContainText("Rata-rata 0/jam")
  await expect(read).toHaveCount(0)
})

test("Beranda: angka membuka daftar pada periode yang sama; kartu ekspedisi menyebut jumlah terkirim", async ({ page, context, request }, info) => {
  test.skip(!["desktop-1280", "phone-390"].includes(info.project.name), "390 and 1280 only")
  const phone = isPhone(info)
  const api = context.request
  await signupOwner(api, request)
  const [delivered, returned] = [await seedUnpaid(api, 1), await seedUnpaid(api, 2), await seedUnpaid(api, 3)]
  for (const [slug, category] of [[delivered, "DELIVERED"], [returned, "RETURN"]]) expect((await api.post(`${APP}/api/app/dev/provider-status`, { headers: h, data: { slug, category } })).status()).toBe(200)

  const figures = page.getByRole("region", { name: "Ringkasan periode" })
  for (const [query, periode] of [["", "7d"], ["?periode=bulan-lalu", "bulan-lalu"]]) {
    await page.goto(`${APP}/${query}`)
    for (const label of ["Estimasi Laba", "Laba Kas"]) await expect(figures.getByRole("link", { name: new RegExp(`^${label}`) })).toHaveAttribute("href", `/keuangan?tab=laba&periode=${periode}`)
    // Unsettled INVs in the period: Menunggu. A period without any INV has nothing to wait for and shows an exact Rp0.
    const labaKas = figures.getByRole("link", { name: /^Laba Kas/ })
    if (periode === "7d") await expect(labaKas).toContainText("Menunggu")
    else await expect(labaKas).not.toContainText("Menunggu")
    if (!phone) await expect(figures.getByRole("link", { name: /^Tercatat dibayar/ })).toHaveAttribute("href", `/keuangan?tab=aktivitas&periode=${periode}`)
  }

  await page.goto(`${APP}/`)
  const card = page.getByRole("region", { name: "Performa ekspedisi" })
  await card.scrollIntoViewIfNeeded()
  if (phone) await expect(card.getByRole("listitem")).toContainText(/3 paket.*Terkirim 1.*Retur 33,3%/)
  else {
    await expect(card.getByRole("columnheader")).toHaveText(["Kurir", "Paket", "Estimasi Laba", "Terkirim", "Retur"])
    await expect(card.getByRole("row").nth(1).getByRole("cell").nth(3)).toHaveText("1")
    await expect(card.getByRole("row").nth(1).getByRole("cell").nth(4)).toHaveText("33,3%")
  }
  await card.screenshot({ path: info.outputPath("kurir.png") })
  expect(await sideways(page)).toBeLessThanOrEqual(0)

  // The figure's list: the same three INVs, the chip names the filter and stays when the tab changes, and it can go.
  await figures.getByRole("link", { name: /^Kiriman/ }).click()
  await expect(page).toHaveURL(/\/kiriman\?terbit=1&periode=7d$/)
  await expect(page.getByRole("link", { name: /^Semua\s*3$/ })).toBeVisible()
  const chip = page.getByRole("button", { name: "Hapus filter: Resi terbit pada periode ini" })
  await page.getByRole("link", { name: /^Belum Dibayar\s*3$/ }).click()
  await expect(page).toHaveURL(/terbit=1/)
  await expect(page).toHaveURL(/periode=7d/)
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(phone ? 44 : 36)
  await page.screenshot({ path: info.outputPath("terbit.png") })
  await chip.click()
  await expect(chip).toHaveCount(0)
  await expect(page).toHaveURL(/tab=belum-dibayar/)
  await expect(page).not.toHaveURL(/terbit/)
})

test("Beranda gerai baru: persiapan kiriman pertama hilang setelah resi pertama terbit", async ({ page, context, request }) => {
  const api = context.request
  await signupOwner(api, request)
  await page.goto(`${APP}/`)
  const first = page.getByRole("region", { name: "Persiapan kiriman pertama" })
  const rows = first.getByRole("listitem")
  await expect(rows).toHaveCount(5)
  // Ticked steps are plain text; the balance was never synced, so it reads as unknown and not as Rp 0.
  await expect(rows.nth(0)).toContainText("Selesai")
  await expect(rows.nth(1)).toContainText("Selesai")
  await expect(rows.nth(2)).toContainText("Saldo belum diketahui")
  await expect(rows.nth(2)).not.toContainText("Rp")
  await expect(first.getByRole("link")).toHaveCount(3)
  await expect(first.getByRole("link", { name: /^Coba cetak label/ })).toHaveAttribute("href", "/pengaturan/printer")
  await expect(first.getByRole("link", { name: /^Terbitkan resi pertama/ })).toHaveAttribute("href", "/kasir")
  for (const l of await first.getByRole("link").all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(page.getByText("Semua beres", { exact: false })).toHaveCount(0)
  expect(await sideways(page)).toBeLessThanOrEqual(0)

  // First resi issued: the card is gone for good; once that INV is paid and delivered the queue says all clear.
  const slug = await seedUnpaid(api)
  await page.reload()
  const card = page.getByRole("region", { name: "Perlu dikerjakan" })
  await expect(card).toBeVisible()
  await expect(first).toHaveCount(0)
  expect((await api.post(`${APP}/api/app/shipments/${slug}/payment`, { headers: { ...h, "idempotency-key": `e2eberanda${slug}` }, data: { method: "qris" } })).status()).toBe(200)
  expect((await api.post(`${APP}/api/app/dev/provider-status`, { headers: h, data: { slug, category: "DELIVERED" } })).status()).toBe(200)
  await page.reload()
  await expect(card.getByText("Semua beres.")).toBeVisible()
  await expect(first).toHaveCount(0)
})

test("Beranda: Klaim sedang diproses membuka daftar yang hanya berisi klaim", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "link target, one width is enough")
  const api = context.request
  await signupOwner(api, request)
  const slug = await seedUnpaid(api)
  const message = "Paket diterima dalam keadaan rusak, mohon dibantu klaimnya."
  const make = async (data: Record<string, unknown>) => ((await (await api.post(`${APP}/api/app/tickets`, { headers: h, data: { slug, message, ...data } })).json()) as { data: { ticket: { ticketId: string } } }).data.ticket.ticketId
  const order = await make({ type: "order", category: "StuckProgress" })
  const claim = await make({ type: "damaged", packageReceived: "received" })
  await page.goto(`${APP}/`)
  await page.getByRole("region", { name: "Perlu dikerjakan" }).getByRole("link", { name: /^Klaim sedang diproses\s*1$/ }).click()
  await expect(page).toHaveURL(/\/tiket\?tab=diproses&jenis=klaim$/)
  const list = page.getByRole("list", { name: "Tiket" })
  await expect(list.getByRole("link", { name: new RegExp(claim) })).toBeVisible()
  await expect(list.getByRole("link", { name: new RegExp(order) })).toHaveCount(0)
})

test("Beranda Kasir: kartu yang sama tanpa uang", async ({ page, context, request, browser }, info) => {
  test.skip(!["desktop-1280", "phone-390"].includes(info.project.name), "390 and 1280 only")
  const phone = isPhone(info)
  const api = context.request
  await signupOwner(api, request)
  await seedUnpaid(api)
  await page.goto(`${APP}/`)

  const kasir = uniqueEmail("e2e-beranda-k")
  expect((await api.post(`${APP}/api/app/members/invitations`, { headers: h, data: { email: kasir } })).status()).toBe(201)
  const { link } = await lastMail(request, kasir, "kasir_invite")
  const k = await browser.newContext({ viewport: page.viewportSize(), hasTouch: phone })
  const kp = await k.newPage()
  await kp.goto(link!)
  await kp.getByLabel("Nama lengkap").fill("Kasir Beranda")
  await kp.getByLabel("Buat kata sandi").fill("kasir-beranda-kuat-1")
  await kp.getByRole("button", { name: "Buat Akun" }).click()
  await expect(kp.getByRole("heading", { name: "Tugas Loket Hari Ini" })).toBeVisible()

  const card = await expectColumns(kp, phone, KASIR_COLUMNS)
  await expect(card.getByRole("link", { name: /^INV belum dibayar\s*1$/ })).toHaveAttribute("href", "/kiriman?tab=belum-dibayar")
  if (phone) {
    // Phone hero carries the counts; the Kasir shortcuts have no Keuangan.
    await expect(kp.getByRole("region", { name: "Tugas Loket Hari Ini" })).toContainText("Kiriman hari ini")
    const nav = kp.getByRole("navigation", { name: "Pintasan" })
    await expect(nav.getByRole("link", { name: "Kendala" })).toBeVisible()
    await expect(nav.getByRole("link", { name: "Keuangan" })).toHaveCount(0)
    await expect(kp.getByRole("main")).not.toContainText(/Rp\s?\d|Laba/)
    await k.close()
    return
  }
  const figures = kp.getByRole("region", { name: "Angka hari ini" })
  await expect(figures.getByText("Kiriman hari ini", { exact: true })).toBeVisible()
  await expect(figures.getByRole("link", { name: /^Belum dibayar hari ini/ })).toHaveAttribute("href", "/kiriman?tab=belum-dibayar&terbit=1&periode=hari-ini")
  await expect(figures.getByRole("link", { name: /^Kiriman hari ini/ })).toHaveAttribute("href", "/kiriman?terbit=1&periode=hari-ini")
  await expect(figures.getByRole("link", { name: /^Siap dijemput kurir/ })).toHaveAttribute("href", "/kiriman?tab=pickup")
  // No money on the Kasir Beranda (server projection; nothing added in the UI).
  await expect(kp.getByRole("main")).not.toContainText(/Rp\s?\d|Laba/)
  await k.close()
})

// A refresh that fails keeps the work list and the figures it already has, and says how old they are; past midnight WIB
// the dates move together with the figures (the server resolves `Hari ini` when it reads).
test("Beranda: gagal memperbarui tidak menghapus data; tanggal ikut data yang dibaca", async ({ page, context, request }, info) => {
  test.skip(!["desktop-1280", "phone-390"].includes(info.project.name), "390 and 1280 only")
  await signupOwner(context.request, request)
  await seedUnpaid(context.request)
  let mode: "ok" | "fail" | "yesterday" | "slow" = "yesterday"
  let release = () => {}
  const day = (n: number) => new Date(Date.now() + 7 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10)
  await page.route("**/api/app/dashboard*", async (route) => {
    if (mode === "fail") return route.fulfill({ status: 503, json: { ok: false, error: { code: "TENANT_NOT_READY", message: "Data gerai sedang diperbarui." } } })
    if (mode === "slow") await new Promise<void>((done) => (release = done))
    const response = await route.fetch()
    const json = await response.json()
    if (mode === "yesterday") Object.assign(json.data.period, { from: day(1), to: day(1) })
    await route.fulfill({ response, json })
  })
  const label = (d: string) => new RegExp(`Hari ini.*\\b${Number(d.slice(8))} \\S+ ${d.slice(0, 4)}`)
  const field = page.getByRole(isPhone(info) ? "combobox" : "button", { name: /^Periode:/ })
  const back = async () => {
    await page.clock.setFixedTime(Date.now() + 6 * 60_000)
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  }
  await page.goto(`${APP}/?periode=hari-ini`)
  const work = page.getByRole("region", { name: "Perlu dikerjakan" })
  await expect(work).toBeVisible()
  await expect(field).toHaveAttribute("aria-label", label(day(1)))

  mode = "fail"
  await back()
  const notice = page.getByRole("alert").filter({ hasText: "Gagal memperbarui. Data terakhir" })
  await expect(notice).toBeVisible()
  await expect(work).toBeVisible()
  await expect(field).toHaveAttribute("aria-label", label(day(1)))
  mode = "ok"
  await notice.getByRole("button", { name: "Coba lagi" }).click()
  await expect(notice).toHaveCount(0)
  await expect(field).toHaveAttribute("aria-label", label(day(0)))

  // While another period loads, the figures keep the dates they belong to: here one day, so one bar an hour.
  const pick = async (name: RegExp) => {
    await field.click()
    if (isPhone(info)) await page.getByRole("option", { name }).click()
    else await page.getByRole("button", { name }).first().click()
  }
  const main = page.getByRole("main")
  mode = "slow"
  await pick(/^30 hari terakhir/)
  await expect(field).toHaveAttribute("aria-label", /30 hari terakhir/)
  await expect(main.getByText("Per jam", { exact: true })).toBeVisible()
  await expect(main.getByText("Per hari", { exact: true })).toHaveCount(0)
  release()
  await expect(main.getByText("Per hari", { exact: true })).toBeVisible()

  // Another period that cannot be read shows its error, without the time of the figures it took the place of.
  const time = page.getByRole("main").getByText(/Diperbarui \d{2}\.\d{2}/)
  await expect(time.first()).toBeVisible()
  mode = "fail"
  await pick(/^7 hari terakhir/)
  await expect(page.getByText("Data gerai sedang diperbarui.")).toBeVisible()
  await expect(time).toHaveCount(0)
})

// TASK-839: `Ukuran Teks` 125% on a phone. Figures of a busy gerai, the period and the three queues are read in full;
// nothing ends in "…" and the page never scrolls sideways.
test("Ukuran Teks 125% di ponsel: nominal, periode, dan antrean Beranda serta filter Kiriman terbaca utuh", async ({ page, context, request }, info) => {
  test.skip(!isPhone(info), "phone layout")
  await signupOwner(context.request, request)
  await seedUnpaid(context.request)
  await page.addInitScript(() => localStorage.setItem("gx-text-size", "sangat-besar"))
  await page.route("**/api/app/dashboard*", async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    const kpi = json?.data?.data?.kpi
    if (kpi) Object.assign(kpi, { shipments: 1248, nonCod: 910, cod: 338, paidIdr: 128_450_000, unpaidCount: 14, unpaidIdr: 12_875_000 })
    await route.fulfill({ response, json })
  })
  /** Texts wider than their own clipping box, or a page that scrolls sideways. */
  const cut = () => page.evaluate(() => {
    const out = document.documentElement.scrollWidth > innerWidth ? [`page ${document.documentElement.scrollWidth}`] : []
    for (const el of document.querySelectorAll("main *")) {
      const st = getComputedStyle(el)
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())
      if (own && !el.closest(".sr-only") && el.clientWidth > 1 && ["hidden", "clip"].includes(st.overflowX) && el.scrollWidth > el.clientWidth + 1) out.push(el.textContent!.trim().slice(0, 60))
    }
    return out
  })
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`${APP}/`)
    const work = page.getByRole("region", { name: "Perlu dikerjakan" })
    await expect(work).toBeVisible()
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("20px")
    await expect(page.getByText("Rp 128.450.000")).toBeVisible()
    for (const chip of await work.getByRole("group", { name: "Jenis antrean" }).getByRole("button").all()) {
      const b = (await chip.boundingBox())!
      expect(b.x + b.width, `queue chip off screen at ${width}`).toBeLessThanOrEqual(width)
    }
    expect(await cut(), `Beranda at ${width}`).toEqual([])
    await page.goto(`${APP}/kiriman`)
    await page.getByRole("button", { name: /^Filter/ }).click()
    await expect(page.getByRole("group", { name: "Filter kiriman" }).getByRole("combobox", { name: /^Periode/ })).toBeVisible()
    expect(await cut(), `Kiriman at ${width}`).toEqual([])
  }
})
