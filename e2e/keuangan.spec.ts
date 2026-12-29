import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, stubWorkspace, uniqueEmail } from "./helpers"

// TASK-401: Keuangan — issue an INV, Mengantar mutations appear after `Sinkronkan Sekarang`, the INV is linked, an
// unknown type lands in `Selisih`, a second tap within 30 s is refused politely; the owner closes the Selisih by its tick.
test("Keuangan: sinkronkan mutasi Mengantar, Selisih", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-uang")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Uang", password: "uang-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `u${Date.now().toString(36)}`, name: "Gerai Uang", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
  expect((await api.post(`${APP}/api/app/dev/mock-invoices`, { headers: h, data: {} })).status()).toBe(201)

  await page.goto(`${APP}/keuangan`)
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  await expect(page.getByText(/Sinkron selesai: \d+ mutasi baru\./)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText("Saldo Mengantar")).toBeVisible()
  await page.getByRole("main").getByRole("link", { name: "Mutasi Mengantar" }).click()
  await expect(page.getByText(`INV ${slug.toUpperCase()}`).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole("main").getByRole("link", { name: /Selisih/ }).click()
  await expect(page.getByText("Tipe belum dikenali")).toBeVisible()
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  await expect(page.getByText("Sinkronisasi baru saja dijalankan. Coba lagi dalam 30 detik.")).toBeVisible()
  const main = page.getByRole("main")
  await main.getByRole("checkbox", { name: /Tipe belum dikenali/ }).check()
  await main.getByLabel("Alasan (dicatat)").fill("Sudah dicek di Mengantar")
  await main.getByRole("button", { name: "Selesaikan 1 Selisih" }).click()
  await expect(main.getByText("1 Selisih diselesaikan.")).toBeVisible()
  await expect(main.getByText("Tidak ada selisih")).toBeVisible()
  await page.reload()
  await expect(main.getByText("Tidak ada selisih")).toBeVisible()
})

// TASK-1225: the period moves the profit summary, both lists and their CSV; pages come from the server; Aktivitas
// Anggota names who recorded a payment, a void and a cancellation. Current-state figures stay put.
test("Keuangan: periode, halaman, CSV, dan Aktivitas Anggota", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-periode")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Periode", password: "uang-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `p${Date.now().toString(36)}`, name: "Gerai Periode", connect: true } })).status()).toBe(201)
  const id = async (path: string, data: unknown) => ((await (await api.post(`${APP}/api/app${path}`, { headers: h, data })).json()) as { data: { item: { id: string } } }).data.item.id
  const senderId = await id("/contacts/senders", { name: "Ibu Siti", phone: "081234567890" })
  const recipientId = await id("/contacts/recipients", { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" })
  const step = async (path: string, data: unknown) => expect((await api.post(`${APP}/api/app/shipments/${path}`, { headers: { ...h, "idempotency-key": crypto.randomUUID() }, data })).status(), path).toBe(200)
  const newInv = async () => {
    const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
    await step(`${slug}/parties`, { senderId, recipientId, content: "Pakaian", prohibitedAck: true })
    return slug
  }
  const kept = await newInv()
  await step(`${kept}/payment`, { method: "qris" })
  await step(`${kept}/dispatch`, {})
  const gone = await newInv()
  await step(`${gone}/payment`, { method: "tunai", cashReceivedIdr: 100_000 })
  await step(`${gone}/payment`, { op: "void_payment", reason: "Salah cara bayar" })
  await step(`${gone}/cancel`, { reason: "Pelanggan batal kirim" })
  for (let i = 0; i < 22; i++) expect((await api.post(`${APP}/api/app/dev/mock-invoices`, { headers: h, data: { topUp: 50_000 } })).status()).toBe(201)

  const main = page.getByRole("main")
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
  const pick = async (preset: string) => {
    if (isPhone(info)) {
      await main.getByRole("combobox", { name: /^Periode:/ }).click()
      await page.getByRole("option", { name: new RegExp(preset) }).click()
    } else {
      await main.getByRole("button", { name: /^Periode:/ }).click()
      await page.getByRole("button", { name: preset, exact: true }).click()
    }
  }
  await page.goto(`${APP}/keuangan`)
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  await expect(page.getByText(/Sinkron selesai: \d+ mutasi baru\./)).toBeVisible({ timeout: 15_000 })
  await expect(main.getByText(/^Sinkron terakhir \d{2}\.\d{2} WIB$/)).toBeVisible()
  await shot("ringkasan")

  // Mutasi: 20 per page from the server, no row on both pages; the CSV holds the whole period.
  await main.getByRole("link", { name: "Mutasi Mengantar" }).click()
  await expect(main.getByText(/Menampilkan 1–20 dari 22 mutasi/)).toBeVisible()
  await shot("mutasi")
  const csv = main.getByRole("link", { name: "Ekspor CSV" })
  expect((await csv.boundingBox())!.height).toBeGreaterThanOrEqual(isPhone(info) ? 44 : 32)
  const [file] = await Promise.all([page.waitForEvent("download"), csv.click()])
  expect(file.suggestedFilename()).toMatch(/^mutasi-.+\.csv$/)
  await main.getByRole("button", { name: "Halaman 2" }).click()
  await expect(main.getByText(/Menampilkan 21–22 dari 22 mutasi/)).toBeVisible()
  // Another period starts on page 1 again and survives a reload and a change of tab.
  await pick("Kemarin")
  await expect(main.getByText("Tidak ada mutasi")).toBeVisible()
  await expect(csv).toHaveCount(0)
  await page.reload()
  await expect(main.getByText("Tidak ada mutasi")).toBeVisible()
  expect(page.url()).toContain("periode=kemarin")
  await main.getByRole("link", { name: "Laba per Kiriman" }).click()
  await expect(main.getByText("Tidak ada kiriman")).toBeVisible()
  await pick("Hari ini")
  await expect(main.getByRole("link", { name: `INV ${kept.toUpperCase()}` }).filter({ visible: true })).toBeVisible()
  await expect(main.getByText("menunggu").filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await shot("laba")

  // Left open past midnight WIB: the dates move with the next reading.
  const label = await main.getByRole(isPhone(info) ? "combobox" : "button", { name: /^Periode:/ }).getAttribute("aria-label")
  await page.clock.setFixedTime(Date.now() + 86_400_000)
  // Answered here: the server allows one sync per 30 seconds, and the first one of this test can be younger than that.
  await page.route("**/api/app/finance/sync", (r) => r.fulfill({ json: { ok: true, data: { rows: 0, newRows: 0, error: null } } }), { times: 1 })
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  await expect(main.getByRole(isPhone(info) ? "combobox" : "button", { name: /^Periode:/ })).not.toHaveAttribute("aria-label", label!)
  // The figures belong to the new day too, and do not stay on "…".
  await expect(page.getByText(/Sinkron selesai: \d+ mutasi baru\./)).toBeVisible({ timeout: 15_000 })
  await main.getByRole("link", { name: "Ringkasan & Saldo" }).click()
  const profit = main.getByRole("region", { name: "Ringkasan laba" })
  await expect(profit).toBeVisible()
  await expect(profit).not.toContainText("…")
  await page.clock.setFixedTime(Date.now())

  await main.getByRole("link", { name: "Aktivitas Anggota" }).click()
  await expect(main.getByText("Bu Periode").filter({ visible: true }).first()).toBeVisible()
  await expect(main.getByText("Tidak tercatat")).toHaveCount(0)
  await expect(main.getByText(/Salah cara bayar/).filter({ visible: true })).toBeVisible()
  await expect(main.getByText(/Pelanggan batal kirim/).filter({ visible: true })).toBeVisible()
  // The open tab is on screen in the phone strip (before the full-page screenshot, which resizes the page).
  await expect(main.getByRole("link", { name: "Aktivitas Anggota" })).toBeInViewport({ ratio: 1 })
  await shot("aktivitas")
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
})

// PRD-04, MONEY-05, MONEY-06, IAM-05, FACTS-08: who is owed COD money, cash paid out beside the sales figures, returned COD
// apart from `belum direkonsiliasi`, reprints and opened senders with their reason. Synthetic data only.
test("Keuangan: utang COD, COD dibayar ke pengirim, COD retur, cetak ulang", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-utang")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Utang", password: "uang-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `h${Date.now().toString(36)}`, name: "Gerai Utang", connect: true } })).status()).toBe(201)
  const post = async (path: string, data: unknown, status = 200) => {
    const res = await api.post(`${APP}/api/app${path}`, { headers: { ...h, "idempotency-key": crypto.randomUUID() }, data })
    expect(res.status(), path).toBe(status)
    // A label print answers a PDF.
    return (res.headers()["content-type"]?.includes("json") ? ((await res.json()) as { data: unknown }).data : null) as { item: { id: string }; slug: string }
  }
  const senderId = (await post("/contacts/senders", { name: "Ibu Siti", phone: "081234567890" }, 201)).item.id
  await post(`/contacts/senders/${senderId}/verify-wa`, {})
  const recipientId = (await post("/contacts/recipients", { name: "Rina Kartika", phone: "085712348821", street: "Jl. Contoh No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" }, 201)).item.id
  const cod = async () => {
    const { slug } = await post("/quotes/freeze", { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "buyer_bears_fee", codGoodsIdr: 150_000, serviceCode: "JT" }, 201)
    await post(`/shipments/${slug}/parties`, { senderId, recipientId, content: "Pakaian", prohibitedAck: true })
    await post(`/shipments/${slug}/dispatch`, {})
    return slug
  }
  const paid = await cod()
  const back = await cod()
  await post("/dev/provider-status", { slug: paid, category: "DELIVERED" })
  await post("/dev/mock-invoices", {}, 201)
  await post("/finance/sync", {})
  // Matched with Mengantar first, returned afterwards: the payout refuses it. The third one never got a COD credit.
  await post("/dev/provider-status", { slug: back, category: "RETURNED" })
  const lost = await cod()
  await post("/dev/provider-status", { slug: lost, category: "RETURNED" })
  await post(`/shipments/${paid}/cod-payout`, { amountIdr: 50_000, method: "tunai" })
  const wrong = (await post(`/shipments/${paid}/cod-payout`, { amountIdr: 10_000, method: "tunai" })) as unknown as { receipt: { id: string } }
  await post(`/shipments/${paid}/cod-payout`, { op: "void", receiptId: wrong.receipt.id, reason: "Salah orang" })
  await post("/print", { slugs: [paid], format: "label_10x15_with_stub" })
  await post("/print", { slugs: [paid], format: "label_10x15_with_stub", reason: "Label sobek" })

  const main = page.getByRole("main")
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  await page.goto(`${APP}/keuangan`)
  await expect(main.getByText("COD dibayar ke pengirim hari ini: Tunai Rp 50.000 · Transfer Rp 0")).toBeVisible()
  const open = main.getByRole("link", { name: "Lihat daftar" })
  if (isPhone(info)) expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await open.click()
  const list = main.getByRole("region", { name: "Belum dibayarkan ke pengirim" })
  const row = (slug: string) => list.locator(isPhone(info) ? "li" : "tbody tr").filter({ hasText: `INV ${slug.toUpperCase()}` })
  await expect(row(paid)).toContainText("Ibu Siti")
  await expect(row(paid)).toContainText("Rp 100.000")
  await expect(row(paid)).not.toContainText("periksa dulu")
  await expect(row(back)).toContainText("Retur atau hilang, periksa dulu")
  await expect(list.getByText(`INV ${lost.toUpperCase()}`)).toHaveCount(0)
  expect(await wide()).toBeLessThanOrEqual(0)
  await shot("utang-cod")
  // The open list survives a visit to the INV.
  await row(paid).getByRole("link", { name: `INV ${paid.toUpperCase()}` }).click()
  await expect(page).toHaveURL(new RegExp(`/kiriman/${paid}`))
  await page.goBack()
  await expect(row(paid)).toBeVisible()
  await main.getByRole("link", { name: "Tutup daftar" }).click()
  await expect(list).toHaveCount(0)

  await main.getByRole("link", { name: "Laba per Kiriman" }).click()
  await expect(main.getByText("Retur, COD tidak cair").filter({ visible: true })).toHaveCount(1)
  expect(await wide()).toBeLessThanOrEqual(0)
  await shot("laba-retur")

  await main.getByRole("link", { name: "Aktivitas Anggota" }).click()
  await expect(main.getByText("COD dibayar ke pengirim", { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(main.getByText(isPhone(info) ? "Rp 10.000 · 1 kali" : "1 kali dibatalkan", { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(main.getByRole("region", { name: "Daftar pembatalan" }).getByText("Pencairan COD dibatalkan").filter({ visible: true })).toBeVisible()
  const log = main.getByRole("region", { name: "Cetak Ulang & Buka Data Pengirim" })
  await expect(log.getByText("Cetak ulang label").filter({ visible: true })).toBeVisible()
  await expect(log.getByText(/Label sobek/).filter({ visible: true })).toBeVisible()
  expect(await wide()).toBeLessThanOrEqual(0)
  await shot("aktivitas-cetak")

  await main.getByRole("link", { name: "Cadangan Retur" }).click()
  await expect(main.getByText(/Retur SPX tidak dicadangkan karena Mengantar tidak menagih ongkirnya, sesuai ketentuan SPX\./)).toBeVisible()
  await shot("cadangan")

  await page.goto(`${APP}/`)
  if (!isPhone(info)) await expect(page.getByRole("region", { name: "Ringkasan periode" }).getByRole("link", { name: /^Laba Kas/ })).toContainText("1 COD retur, hilang, atau batal")
  await shot("beranda")
})

// MONEY-01, MONEY-09: the list names what Mengantar took off a Laba Kas, and a returned parcel that is back waits for
// its return bill. Stubbed answers; the figures themselves are proven in test/finance/return-debits.test.ts.
test("Keuangan: potongan pada Laba Kas dan cadangan paket yang sudah kembali", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const at = Date.UTC(2026, 11, 20, 3)
  const summary = { balance: 200_000, safeBalance: 155_500, reserve: 44_500, codWaiting: { count: 0, amount: 0 }, counterToday: { tunai: 0, qris: 0, transfer: 0 }, unpaidHold: { count: 0, amount: 0 }, payableToSenders: 0, estimated_margin_idr: 5_500, cash_profit_idr: -23_500, lastSync: { at, status: "ok", error: null } }
  const reserve = [
    { slug: "aaaaaa2", kind: "retur", status: "rts_at_gerai", amount_idr: 20_000 },
    { slug: "aaaaaa3", kind: "retur", status: "rts_in_transit", amount_idr: 15_500 },
    { slug: "aaaaaa5", kind: "tagihan", status: "lost", amount_idr: 9_000 },
  ]
  const profit = (slug: string, cash: number | null, deductions: string[]) => ({ slug, issued_at: at, estimated_margin_idr: 5_500, cash_profit_idr: cash, cod_lost_label: null, deductions, quote_drift: 0 })
  const items = [profit("aaaaaa2", -23_500, ["Dikurangi ongkir retur Rp 9.000", "Dikurangi penyesuaian berat Rp 20.000"]), profit("aaaaaa4", null, ["Rincian potongan Mengantar belum diketahui"])]
  await page.route(/\/api\/app\/finance(\?|$)/, (r) => r.fulfill({ json: { ok: true, data: { summary, discrepancies: [], cashProfitPending: 1, reserve, codPaidOutToday: null } } }))
  await page.route("**/api/app/finance/rows?*", (r) => r.fulfill({ json: { ok: true, data: { items, total: 2, page: 1, pageSize: 20, totalPages: 1 } } }))
  const main = page.getByRole("main")
  const row = (slug: string) => main.locator(isPhone(info) ? "li" : "tbody tr").filter({ hasText: `INV ${slug.toUpperCase()}` })
  const done = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
  }
  await page.goto(`${APP}/keuangan`)
  await expect(main.getByText("Hanya yang lunas dan cocok. 1 INV belum direkonsiliasi")).toBeVisible()
  await done("ringkasan-laba")
  await main.getByRole("link", { name: "Laba per Kiriman" }).click()
  await expect(row("aaaaaa2")).toContainText("-Rp 23.500")
  await expect(row("aaaaaa2")).toContainText("Dikurangi ongkir retur Rp 9.000")
  await expect(row("aaaaaa2")).toContainText("Dikurangi penyesuaian berat Rp 20.000")
  await expect(row("aaaaaa4")).toContainText("menunggu")
  await expect(row("aaaaaa4")).toContainText("Rincian potongan Mengantar belum diketahui")
  await done("laba-potongan")
  await main.getByRole("link", { name: "Cadangan Retur" }).click()
  await expect(row("aaaaaa2")).toContainText("Menunggu tagihan ongkir retur dari Mengantar")
  await expect(row("aaaaaa3")).toContainText("Retur (ongkir + perkiraan biaya retur)")
  await expect(row("aaaaaa5")).toContainText("Tagihan ongkir retur, belum dipotong Mengantar")
  await expect(main.getByText(/paling lama 14 hari/)).toBeVisible()
  await done("cadangan-kembali")
})

// The held parcels ask for a top-up only while the balance is short (DEC-352, as in Pengaturan › Mengantar), a refresh
// that fails keeps the figures and says how old they are, and several Selisih close with one reason, inline above the
// list. Stubbed answers; the route is proven in test/finance/period.test.ts.
test("Keuangan: saldo cukup, gagal memperbarui, dan beberapa Selisih dengan satu alasan", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const at = Date.now() - 3_600_000
  const summary = { balance: 200_000, safeBalance: 200_000, reserve: 0, codWaiting: { count: 0, amount: 0 }, counterToday: { tunai: 0, qris: 0, transfer: 0 }, unpaidHold: { count: 2, amount: 36_000 }, payableToSenders: 0, estimated_margin_idr: 5_500, cash_profit_idr: 4_500, lastSync: { at, status: "ok", error: null } }
  let open = ["s1", "s2", "s3"].map((id) => ({ id, kind: "unmatched", invoice_id: id, shipment_slug: null, expected_idr: null, actual_idr: -9_000, detail: `Mutasi contoh ${id}`, created_at: at }))
  let failing = false
  const sent: unknown[] = []
  await page.route(/\/api\/app\/finance(\?|$)/, (r) =>
    failing
      ? r.fulfill({ status: 503, json: { ok: false, error: { code: "TENANT_NOT_READY", message: "Data gerai sedang diperbarui.", field_errors: {} } } })
      : r.fulfill({ json: { ok: true, data: { summary, discrepancies: open, discrepancyCount: open.length, cashProfitPending: 0, reserve: [], codPaidOutToday: null } } }),
  )
  await page.route("**/api/app/finance/sync", (r) => r.fulfill({ json: { ok: true, data: { newRows: 2, error: null } } }))
  await page.route("**/api/app/finance/discrepancies/resolve", (r) => {
    const body = r.request().postDataJSON() as { ids: string[]; reason: string }
    sent.push(body)
    open = open.filter((x) => !body.ids.includes(x.id))
    return r.fulfill({ json: { ok: true, data: { resolved: body.ids.length } } })
  })
  const main = page.getByRole("main")
  const done = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
  }
  await page.goto(`${APP}/keuangan`)
  await expect(main.getByText("Saldo cukup. Tekan Sinkronkan Sekarang untuk melanjutkan kiriman yang tertahan.")).toBeVisible()
  await expect(main.getByText(/Isi saldo di aplikasi Mengantar/)).toHaveCount(0)

  // The sync worked, the read after it did not: the profit figures wait for the new answer (DEC-346), the rest stays.
  failing = true
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  const notice = main.getByRole("alert").filter({ hasText: "Gagal memperbarui. Data terakhir" })
  await expect(notice).toBeVisible()
  await expect(main.getByText("Sinkron selesai: 2 mutasi baru.")).toBeVisible()
  await expect(main.getByText("Rp 200.000", { exact: true }).first()).toBeVisible()
  await expect(main.getByText("Rp 5.500", { exact: true })).toHaveCount(0)
  await done("gagal-memperbarui")
  failing = false
  await notice.getByRole("button", { name: "Coba lagi" }).click()
  await expect(notice).toHaveCount(0)
  await expect(main.getByText("Rp 5.500", { exact: true })).toBeVisible()

  await main.getByRole("link", { name: /^Selisih/ }).click()
  const all = main.getByRole("checkbox", { name: "Pilih semua" })
  const finish = main.getByRole("button", { name: /^Selesaikan \d+ Selisih$/ })
  await expect(main.getByRole("checkbox", { checked: true })).toHaveCount(0)
  await expect(finish).toHaveCount(0)
  await all.check()
  await expect(main.getByText("3 dipilih")).toBeVisible()
  await main.getByRole("checkbox", { name: /Mutasi contoh s3/ }).uncheck()
  await expect(main.getByText("2 dipilih")).toBeVisible()
  await expect(all).not.toBeChecked()
  await expect(finish).toBeDisabled()
  const reason = main.getByLabel("Alasan (dicatat)")
  await reason.fill("Sudah dicek di Mengantar")
  if (isPhone(info)) for (const target of [finish, main.getByRole("button", { name: "Batal" }), reason]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await done("selisih-dipilih")
  await finish.click()
  await expect(main.getByText("2 Selisih diselesaikan.")).toBeVisible()
  expect(sent).toEqual([{ ids: ["s1", "s2"], reason: "Sudah dicek di Mengantar" }])
  await expect(main.getByText(/Mutasi contoh s[12]/)).toHaveCount(0)
  await expect(main.getByRole("checkbox")).toHaveCount(1)
  await expect(main.getByRole("checkbox")).not.toBeChecked()
})
