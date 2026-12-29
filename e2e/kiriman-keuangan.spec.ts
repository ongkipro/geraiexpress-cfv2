import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, stubWorkspace, uniqueEmail } from "./helpers"
import type { APIRequestContext, Page, TestInfo } from "@playwright/test"

// ORDER-13 (a parcel the courier cancelled), ORDER-01 (`Lihat Bukti Terima`), ORDER-06 (failed pickup), ORDER-09
// (separate return address), TARIF-09 and TARIF-10 (Mutasi: jenis, rincian, unsettled rows). Synthetic data only.
const h = { origin: APP, "content-type": "application/json" }

async function gerai(api: APIRequestContext, request: APIRequestContext, tag: string) {
  const email = uniqueEmail(`e2e-${tag}`)
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Contoh", password: "contoh-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `${tag.slice(0, 3)}${Date.now().toString(36)}`, name: "Gerai Contoh", connect: true } })).status()).toBe(201)
  const id = async (path: string, data: unknown) => ((await (await api.post(`${APP}/api/app${path}`, { headers: h, data })).json()) as { data: { item: { id: string } } }).data.item.id
  const senderId = await id("/contacts/senders", { name: "Ibu Siti", phone: "081234567890" })
  // COD needs a verified sender number.
  expect((await api.post(`${APP}/api/app/contacts/senders/${senderId}/verify-wa`, { headers: h, data: {} })).status()).toBe(200)
  const recipientId = await id("/contacts/recipients", { name: "Rina Kartika", phone: "085712348821", street: "Jl. Contoh No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" })
  const issue = async (serviceCode = "JT", cod = false) => {
    const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: cod ? "sender_bears_fee" : "none", ...(cod ? { codGoodsIdr: 150_000 } : {}), serviceCode } })).json()) as { data: { slug: string } }).data.slug
    await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId, recipientId, content: "Pakaian", prohibitedAck: true } })
    expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
    return slug
  }
  const event = async (slug: string, category: string) => expect((await api.post(`${APP}/api/app/dev/provider-status`, { headers: h, data: { slug, category } })).status()).toBe(200)
  return { issue, event }
}
const INV = (slug: string) => `INV ${slug.toUpperCase()}`
const shot = (page: Page, info: TestInfo, name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
const CANCEL = "Kurir membatalkan kiriman ini. Tekan Batalkan Kiriman untuk menyelesaikannya di Mengantar, lalu buat kiriman baru."
const REFUND = "Ongkirnya kembali ke saldo Mengantar setelah pembatalan selesai."

test("Dibatalkan kurir: Beranda, Perlu Tindakan, detail, lalu selesai lewat Batalkan Kiriman; Kasir tanpa kalimat saldo", async ({ page, context, request, browser }, info) => {
  const g = await gerai(context.request, request, "batal")
  const slug = await g.issue()
  const cod = await g.issue("JT", true)
  await g.event(slug, "CANCELLED")
  await g.event(cod, "CANCELLED")
  const main = page.getByRole("main")

  await page.goto(`${APP}/`)
  const row = main.getByRole("link", { name: /^Kiriman perlu tindakan\s*2$/ })
  await expect(row).toHaveAttribute("href", "/kiriman?tab=kendala&bucket=perlu_tindakan")
  await shot(page, info, "beranda")
  await row.click()
  await expect(main.getByRole("button", { name: /^Perlu Tindakan\s*\(2\)/ })).toHaveAttribute("aria-pressed", "true")
  const item = (s: string) => main.getByRole("listitem").filter({ hasText: INV(s) })
  await expect(item(slug)).toContainText(`${CANCEL} ${REFUND}`)
  await expect(item(cod)).toContainText(CANCEL)
  await expect(item(cod)).not.toContainText(REFUND)
  await noSideScroll(page)
  await shot(page, info, "perlu-tindakan")

  // Kasir: the same work, no word about the balance.
  const email = uniqueEmail("e2e-batal-k")
  expect((await context.request.post(`${APP}/api/app/members/invitations`, { headers: h, data: { email } })).status()).toBe(201)
  const k = await browser.newContext({ viewport: page.viewportSize(), hasTouch: isPhone(info) })
  const kp = await k.newPage()
  await kp.goto((await lastMail(request, email, "kasir_invite")).link!)
  await kp.getByLabel("Nama lengkap").fill("Kasir Contoh")
  await kp.getByLabel("Buat kata sandi").fill("kasir-contoh-kuat-1")
  await kp.getByRole("button", { name: "Buat Akun" }).click()
  await expect(kp.getByRole("link", { name: /^Kiriman perlu tindakan\s*2$/ })).toBeVisible()
  await kp.goto(`${APP}/kiriman?tab=kendala&bucket=perlu_tindakan`)
  await expect(kp.getByText(CANCEL).first()).toBeVisible()
  await expect(kp.getByText(/saldo Mengantar setelah/)).toHaveCount(0)
  await kp.goto(`${APP}/kiriman/${slug}`)
  await expect(kp.getByText(CANCEL)).toBeVisible()
  await expect(kp.getByText(/saldo Mengantar setelah/)).toHaveCount(0)
  await k.close()

  await page.goto(`${APP}/kiriman/${slug}`)
  await expect(main.getByText(`${CANCEL} ${REFUND}`)).toBeVisible()
  await expect(main.getByText("tidak diproses oleh ekspedisi")).toHaveCount(0)
  await shot(page, info, "detail-dibatalkan-kurir")
  // Mengantar's final refusal: only a ticket helps. After a handover our cancel is refused, so the page asks for none.
  const detail = new RegExp(`/api/app/shipments/${slug}$`)
  let answer: Record<string, boolean> = { courier_cancelled: false, cancel_refused: true }
  await page.route(detail, async (route) => {
    const res = await route.fetch()
    const body = (await res.json()) as { data: Record<string, unknown> }
    expect(body.data).toMatchObject({ courier_cancelled: true, cancel_refused: false })
    Object.assign(body.data, answer)
    await route.fulfill({ response: res, json: body })
  })
  await page.reload()
  await expect(main.getByText("Mengantar tidak bisa menghapus kiriman ini. Buat Tiket untuk menanyakannya.")).toBeVisible()
  await expect(main.getByText(CANCEL)).toHaveCount(0)
  answer = { courier_cancelled: false, cancel_refused: false }
  await page.reload()
  await expect(main.getByText("tidak diproses oleh ekspedisi")).toBeVisible()
  await expect(main.getByText(CANCEL)).toHaveCount(0)
  await page.unroute(detail)
  await page.reload()
  await main.getByRole("button", { name: /^Batalkan kiriman/ }).click()
  await page.getByLabel("Alasan pembatalan").fill("Dibatalkan kurir")
  await main.getByRole("button", { name: "Batalkan Kiriman" }).click()
  await page.getByRole("button", { name: "Ya, Batalkan Kiriman" }).click()
  await expect(main.getByText("Kiriman berhasil dibatalkan.")).toBeVisible({ timeout: 15_000 })
  await expect(main.getByText("tidak diproses oleh ekspedisi")).toBeVisible()
  await expect(main.getByText(CANCEL)).toHaveCount(0)
  await page.goto(`${APP}/kiriman?tab=kendala&bucket=perlu_tindakan`)
  await expect(main.getByRole("button", { name: /^Perlu Tindakan\s*\(1\)/ })).toBeVisible()
})

test("Lihat Bukti Terima: hanya untuk yang terkirim; kosong, gagal, dan berisi", async ({ page, context, request }, info) => {
  const g = await gerai(context.request, request, "bukti")
  const slug = await g.issue()
  await page.goto(`${APP}/kiriman/${slug}`)
  await expect(page.getByRole("button", { name: "Salin Resi" })).toBeVisible()
  const ask = page.getByRole("button", { name: "Lihat Bukti Terima" })
  await expect(ask).toHaveCount(0)
  await g.event(slug, "DELIVERED")
  await page.reload()
  expect((await ask.boundingBox())!.height).toBeGreaterThanOrEqual(isPhone(info) ? 44 : 28)
  // The real route: Mengantar has no proof for this order.
  await ask.click()
  await expect(page.getByText("Bukti belum tersedia dari ekspedisi.")).toBeVisible()
  await shot(page, info, "bukti-kosong")

  const url = `**/api/app/shipments/${slug}/proof`
  let error = { status: 502, code: "PROOF_UNAVAILABLE", message: "Bukti belum bisa dimuat." }
  await page.route(url, (r) => r.fulfill({ status: error.status, json: { ok: false, error: { code: error.code, message: error.message, field_errors: {} } } }))
  await page.reload()
  await ask.click()
  await expect(page.getByText("Bukti belum bisa dimuat.")).toBeVisible()
  // Another reason is named as the server names it.
  error = { status: 429, code: "PROOF_RATE_LIMITED", message: "Terlalu banyak permintaan bukti dalam semenit. Coba lagi sebentar lagi." }
  await page.getByRole("button", { name: "Coba Lagi" }).click()
  await expect(page.getByText(error.message)).toBeVisible()
  await page.unroute(url)
  await page.route(url, async (r) => {
    await new Promise((done) => setTimeout(done, 300))
    await r.fulfill({ json: { ok: true, data: { proofs: [{ kind: "photo", url: "https://bukti.contoh.test/a.jpg", status: "DELIVERED", date: Date.UTC(2026, 10, 20, 3, 5) }, { kind: "photo", url: "https://bukti.contoh.test/b.jpg", status: "UNDELIVERED", date: null }, { kind: "video", url: "https://bukti.contoh.test/v.mp4", status: null, date: null }] } } })
  })
  await page.getByRole("button", { name: "Coba Lagi" }).click()
  await expect(page.getByText("Memuat bukti…")).toBeVisible()
  const first = page.getByRole("link", { name: "Foto 1" })
  await expect(first).toHaveAttribute("href", "https://bukti.contoh.test/a.jpg")
  await expect(first).toHaveAttribute("rel", "noopener noreferrer")
  await expect(first).toHaveAttribute("target", "_blank")
  // Each one says what it proves: the photo of a failed delivery is no proof of receipt.
  const proof = (name: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name }) })
  await expect(proof("Foto 1")).toHaveText(/^Foto 1\s*Terkirim · 20 Nov 26, 10[.:]05 WIB$/)
  await expect(proof("Foto 2")).toHaveText(/^Foto 2\s*Gagal antar$/)
  await expect(proof("Video 1")).toHaveText(/^Video 1\s*$/)
  expect((await first.boundingBox())!.height).toBeGreaterThanOrEqual(isPhone(info) ? 44 : 32)
  await noSideScroll(page)
  await shot(page, info, "bukti-berisi")
})

test("Penjemputan gagal: chip di daftar, baris per kurir di Pickup; alamat retur terpisah di detail", async ({ page, context, request }, info) => {
  const g = await gerai(context.request, request, "jemput")
  const [a, b] = [await g.issue(), await g.issue()]
  await g.issue("SiCepat")
  await g.event(a, "PICKUP FAILED")
  await g.event(b, "PICKUP FAILED")
  const main = page.getByRole("main")
  await page.goto(`${APP}/kiriman`)
  await expect(main.getByText(/^Penjemputan gagal · .+ WIB$/).filter({ visible: true })).toHaveCount(2)
  await noSideScroll(page)
  await shot(page, info, "daftar-penjemputan-gagal")

  await page.goto(`${APP}/kiriman?tab=pickup`)
  const line = main.getByRole("button", { name: "2 paket gagal dijemput" })
  await expect(line).toBeVisible()
  await expect(main.getByRole("button", { name: /gagal dijemput/ })).toHaveCount(1)
  if (isPhone(info)) expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await line.click()
  await expect(main.getByText(/^Penjemputan gagal · .+ WIB$/)).toHaveCount(2)
  await noSideScroll(page)
  await shot(page, info, "pickup-gagal")
  await main.getByRole("link", { name: INV(b) }).click()
  await expect(page).toHaveURL(new RegExp(`/kiriman/${b}$`))
  await expect(main.getByText("Penjemputan gagal").first()).toBeVisible()

  await g.event(b, "RTS")
  await page.reload()
  await expect(main.getByText(/Paket sedang kembali ke gerai\./).filter({ visible: true })).toBeVisible()
  await page.route(new RegExp(`/api/app/shipments/${b}$`), async (route) => {
    const res = await route.fetch()
    const body = (await res.json()) as { data: Record<string, unknown> }
    body.data.return_elsewhere = true
    await route.fulfill({ response: res, json: body })
  })
  await page.reload()
  await expect(main.getByText(/Retur paket ini dikirim ke alamat retur terpisah, bukan ke gerai\./).filter({ visible: true })).toBeVisible()

  // DESK-14: a finished return the owner closed says the same, and no longer asks to receive it at Meja Retur.
  await page.unrouteAll({ behavior: "wait" })
  await g.event(b, "RETURNED")
  await page.reload()
  await expect(main.getByText(/Terima paket di Meja Retur\./).filter({ visible: true })).toBeVisible()
  await page.goto(`${APP}/kiriman?tab=retur`)
  await main.getByRole("button", { name: "Diterima di Alamat Retur Lain" }).click()
  await main.getByLabel(/Alasan menutup/).fill("Diterima gudang toko")
  await main.getByRole("button", { name: "Ya, Tutup Retur" }).click()
  await expect(main.getByText(/dicatat diterima di alamat retur lain/)).toBeVisible()
  await page.goto(`${APP}/kiriman/${b}`)
  await expect(main.getByText(/^Ditutup .* diterima di alamat retur lain\./)).toBeVisible()
  await expect(main.getByText(/Retur paket ini dikirim ke alamat retur terpisah, bukan ke gerai\./).filter({ visible: true })).toBeVisible()
  await expect(main.getByText(/Terima paket di Meja Retur\./).filter({ visible: true })).toHaveCount(0)
  await shot(page, info, "retur-ditutup")
})

test("Mutasi: jenis, rincian per kiriman, dan mutasi yang tidak mengubah saldo", async ({ page, context, request }, info) => {
  const g = await gerai(context.request, request, "mutasi")
  const non = await g.issue()
  const cod = await g.issue("JT", true)
  expect((await context.request.post(`${APP}/api/app/dev/mock-invoices`, { headers: h, data: {} })).status()).toBe(201)
  const main = page.getByRole("main")
  await page.goto(`${APP}/keuangan?tab=mutasi`)
  await page.getByRole("button", { name: "Sinkronkan Sekarang" }).click()
  await expect(page.getByText(/Sinkron selesai: \d+ mutasi baru\./)).toBeVisible({ timeout: 15_000 })
  await expect(main.getByText(/dari 4 mutasi/)).toBeVisible()
  const pick = async (label: string) => {
    await main.getByRole("combobox", { name: "Jenis mutasi" }).click()
    await page.getByRole("option", { name: label, exact: true }).click()
  }
  await pick("COD cair")
  await expect(page).toHaveURL(/jenis=cod/)
  await expect(main.getByText(/dari 1 mutasi/)).toBeVisible()
  await expect(main.getByRole("link", { name: "Ekspor Rincian" })).toHaveAttribute("href", /kind=rincian&.*jenis=cod/)
  const open = main.getByRole("button", { name: new RegExp(`^Rincian \\(1 kiriman\\), INV-MGT-${cod}`, "i") }).filter({ visible: true })
  if (isPhone(info)) for (const target of [open, main.getByRole("combobox", { name: "Jenis mutasi" })]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await open.click()
  await expect(open).toHaveAttribute("aria-expanded", "true")
  await expect(main.getByRole("link", { name: INV(cod) }).filter({ visible: true })).toBeVisible()
  await expect(main.getByText(/Nilai COD/).filter({ visible: true })).toBeVisible()
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await noSideScroll(page)
  await shot(page, info, "rincian-cod")
  await page.reload()
  await expect(main.getByText(/dari 1 mutasi/)).toBeVisible()
  await pick("Top-up")
  await expect(main.getByText("Top-up saldo").filter({ visible: true })).toHaveCount(1)
  await expect(main.getByRole("button", { name: /^Rincian/ })).toHaveCount(0)

  // Rows the mock cannot send: expired, failed, waiting, a claim for a returned order, many INVs, no order lines.
  const row = (id: string, over: Record<string, unknown>) => ({ invoice_id: id, inv_number: `MGT-${id}`, type: "typeRefund", type_label: "Klaim retur disetujui", status: "statusCleared", status_label: "Selesai", settled: true, amount_idr: 36_999, balance_amount_idr: 500_000, provider_created_at: Date.UTC(2026, 11, 20, 3), link_state: "linked", slugs: [non], slug_count: 1, order_count: 1, ...over })
  const rows = [
    row("RETUR", {}),
    row("HANGUS", { type: "typeAddBalance", type_label: "Top-up saldo", status: "statusExpired", status_label: "Kedaluwarsa", settled: false, slugs: [], slug_count: 0, order_count: 0, link_state: "not_applicable" }),
    row("GAGAL", { type: "typeWithdraw", type_label: "Penarikan ke bank", status: "statusFailed", status_label: "Gagal", settled: false, amount_idr: -50_000, slugs: [], slug_count: 0, order_count: 0, link_state: "not_applicable" }),
    row("TUNGGU", { type: "typeAddBalance", type_label: "Top-up saldo", status: "statusPending", status_label: "Menunggu", settled: false, slugs: [], slug_count: 0, order_count: 0, link_state: "not_applicable" }),
    row("CAIR", { type: "typeReconciliation", type_label: "COD cair", slugs: ["aaaaaa2", "aaaaaa3", "aaaaaa4"], slug_count: 41, order_count: 42, link_state: "partial" }),
    row("KOSONG", { type: "typePayment", type_label: "Pembayaran", amount_idr: -10_000, slugs: [], slug_count: 0, order_count: 0, link_state: "unlinked" }),
  ]
  await page.route("**/api/app/finance/rows?kind=mutasi*", (r) => r.fulfill({ json: { ok: true, data: { items: rows, total: 6, page: 1, pageSize: 20, totalPages: 1, orderLines: 6001 } } }))
  await page.route("**/api/app/finance/mutasi/KOSONG?*", (r) => r.fulfill({ json: { ok: true, data: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 } } }))
  let fail = true
  await page.route("**/api/app/finance/mutasi/CAIR?*", (r) => {
    if (fail) return r.fulfill({ status: 503, json: { ok: false, error: { code: "TENANT_NOT_READY", message: "Rincian belum bisa dimuat.", field_errors: {} } } })
    const p = Number(new URL(r.request().url()).searchParams.get("page"))
    const line = (i: number) => ({ idx: i, slug: i === 0 ? null : non, awb_number: `JX000000${i}`, cod_amount_idr: i === 0 ? null : 155_000, estimated_special_price_idr: 10_000, amount_idr: 140_000 })
    return r.fulfill({ json: { ok: true, data: { items: p === 1 ? Array.from({ length: 20 }, (_, i) => line(i)) : [line(20)], total: 21, page: p, pageSize: 20, totalPages: 2 } } })
  })
  await page.goto(`${APP}/keuangan?tab=mutasi`)
  const see = (t: string | RegExp) => main.getByText(t).filter({ visible: true })
  await expect(see("Klaim retur disetujui")).toBeVisible()
  await expect(see(/tidak mengubah saldo/)).toHaveCount(2)
  await expect(see(/^\+Rp/)).toHaveCount(2)
  await expect(see(/\+38 lainnya/)).toBeVisible()
  await expect(see("CSV rincian akan terpotong")).toBeVisible()
  await shot(page, info, "mutasi-status")
  const toggle = (id: string) => main.getByRole("button", { name: new RegExp(`^Rincian.*, MGT-${id}$`) }).filter({ visible: true })
  await toggle("KOSONG").click()
  await expect(see("Mengantar tidak mengirim rincian untuk mutasi ini.")).toBeVisible()
  await toggle("CAIR").click()
  await expect(see("Rincian belum bisa dimuat.")).toBeVisible()
  await expect(see("Mengantar tidak mengirim rincian untuk mutasi ini.")).toHaveCount(0)
  fail = false
  await main.getByRole("button", { name: "Coba Lagi" }).filter({ visible: true }).click()
  await expect(see("Tidak cocok dengan INV")).toBeVisible()
  await shot(page, info, "rincian-halaman")
  await noSideScroll(page)
  await main.getByRole("button", { name: "Halaman 2" }).filter({ visible: true }).click()
  await expect(see(/JX00000020$/)).toBeVisible()
})

// The width of the card decides between table and list, not the screen: beside the sidebar a 1024 px screen leaves 44rem,
// and 31.5rem at Ukuran Teks 125%. Every fact shows once and inside the card, with the longest labels too.
test("Kiriman dan Mutasi: status dan jumlah di dalam kartu pada setiap lebar, tanpa fakta ganda", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "sets its own widths")
  await stubWorkspace(page, "gerai_admin")
  const at = Date.UTC(2026, 11, 20, 3)
  const shipment = { slug: "aaaaaa2", created_at: at, courier_code: "JT", service_code: "JT", awb_number: "JX0000000001", print_count: 1, sender: "Ibu Siti Rahmawati", sender_brand: null, recipient: "Rina Kartika Wulandari", recipient_area: "Tebet Barat, Tebet", cod_fee_mode: "sender_bears_fee", counter_due_idr: 15_500, cod_collection_total_idr: 155_000, counter_payment_status: "unpaid", counter_payment_method: null, status: "ready_for_pickup", dispatch_state: "issued", courier_refused: 0, is_issued: 1, estimated_margin_idr: 5_500 }
  const mutation = { invoice_id: "KLAIM", inv_number: "MGT-KLAIM", type: "typeRefund", type_label: "Klaim retur disetujui", status: "statusCleared", status_label: "Selesai", settled: true, amount_idr: 2_500_000, balance_amount_idr: 10_528_100, provider_created_at: at, link_state: "partial", slugs: ["aaaaaa2", "aaaaaa3", "aaaaaa4"], slug_count: 41, order_count: 42 }
  const summary = { balance: 200_000, safeBalance: 200_000, reserve: 0, codWaiting: { count: 0, amount: 0 }, counterToday: { tunai: 0, qris: 0, transfer: 0 }, unpaidHold: { count: 0, amount: 0 }, payableToSenders: 0, estimated_margin_idr: 5_500, cash_profit_idr: null, lastSync: { at, status: "ok", error: null } }
  const one = { total: 1, page: 1, pageSize: 20, totalPages: 1 }
  await page.route("**/api/app/shipments?*", (r) => r.fulfill({ json: { ok: true, data: { ...one, items: [shipment], counts: { semua: 1 }, nextCursor: null } } }))
  await page.route(/\/api\/app\/finance(\?|$)/, (r) => r.fulfill({ json: { ok: true, data: { summary, discrepancies: [], cashProfitPending: 0, reserve: [], codPaidOutToday: null } } }))
  await page.route("**/api/app/finance/rows?*", (r) => r.fulfill({ json: { ok: true, data: { ...one, items: [mutation], orderLines: 42 } } }))

  // Stored from a loaded page, and read at the next load: several init scripts would have no defined order.
  await page.goto(`${APP}/kiriman`)
  for (const [width, text, tables] of [[390, "normal", 0], [1024, "normal", 1], [1024, "sangat-besar", 0], [1280, "normal", 1]] as const) {
    await page.setViewportSize({ width, height: 800 })
    await page.evaluate((v) => localStorage.setItem("gx-text-size", v), text)
    for (const [path, name, facts] of [
      ["/kiriman", "Daftar kiriman", ["Rina Kartika Wulandari", "Rp 15.500", "Belum dibayar", "Siap dijemput"]],
      ["/keuangan?tab=mutasi", "Mutasi Mengantar", ["Klaim retur disetujui", "Belum cocok semua", "+Rp 2.500.000", "Rp 10.528.100"]],
    ] as const) {
      await page.goto(`${APP}${path}`)
      const card = page.getByRole("region", { name })
      await expect(card).toBeVisible()
      await expect(card.getByRole("table"), `${name} ${width}px ${text}`).toHaveCount(tables)
      const frame = (await card.boundingBox())!
      for (const fact of facts) {
        const shown = card.getByText(fact).filter({ visible: true })
        await expect(shown, `${fact} ${width}px ${text}`).toHaveCount(1)
        const box = (await shown.boundingBox())!
        expect(box.x + box.width, `${fact} ${width}px ${text}`).toBeLessThanOrEqual(frame.x + frame.width)
      }
      await noSideScroll(page)
      await shot(page, info, `${name}-${width}-${text}`)
      if (path !== "/kiriman") continue
      // `Arti status` is there once: beside the time over a list, in the Status header of a table.
      const meaning = card.getByRole("button", { name: "Arti status" })
      await expect(meaning).toHaveCount(1)
      if (tables) continue
      const [link, time] = [(await meaning.boundingBox())!, (await card.getByText(/^Diperbarui \d{2}\.\d{2} WIB$/).boundingBox())!]
      expect(Math.abs(link.y + link.height / 2 - (time.y + time.height / 2))).toBeLessThanOrEqual(3)
      if (width === 390) expect(link.height).toBeGreaterThanOrEqual(44)
    }
  }
})
