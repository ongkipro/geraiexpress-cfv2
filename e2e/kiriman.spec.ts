import { expect, test } from "./fixtures"
import { APP, lastMail, PORT, stubWorkspace, uniqueEmail, sideways } from "./helpers"
import type { Page, Route } from "@playwright/test"

// DEC-265 (TASK-737): the movement filter is the shadcn Select on every width (inside the Filter panel that unfolds in place on < 768 px).
async function stuck3(page: Page) {
  const mobile = (page.viewportSize()?.width ?? 1280) < 768
  if (mobile) await page.getByRole("button", { name: /^Filter/ }).click()
  const f = page.getByRole("combobox", { name: "Pergerakan paket" })
  await f.click()
  await page.getByRole("option", { name: "Macet ≥ 3 hari" }).click()
  if (mobile) await page.getByRole("button", { name: "Selesai" }).click()
}

// TASK-311: Kiriman list — tabs with counts, Belum Dibayar + Tandai Lunas, search, owner CSV link.
test("Kiriman: tab Belum Dibayar, Tandai Lunas, cari", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-kiriman")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kiriman", password: "kiriman-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `k${Date.now().toString(36)}`, name: "Gerai Kiriman", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
  // An unpaid draft, for its checkout bar (TASK-725).
  const draft = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${draft}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })

  await page.goto(`${APP}/kiriman`)
  await expect(page.getByRole("link", { name: /^Belum Dibayar\s*1$/ })).toBeVisible()
  if (page.viewportSize()!.width < 768) {
    // Phones: Paket Massal, Cetak Resi Massal and Ekspor CSV sit under one `⋯` (DEC-260); menu rows ≥ 44 px.
    await page.getByRole("button", { name: "Aksi lain" }).click()
    const csv = page.getByRole("menuitem", { name: "Ekspor CSV" })
    await expect(csv).toHaveAttribute("href", /\/api\/app\/shipments-export\.csv\?/)
    await expect(page.getByRole("menuitem", { name: "Cetak Resi Massal" })).toBeVisible()
    await expect.poll(async () => (await csv.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await page.keyboard.press("Escape")
  } else {
    await expect(page.getByRole("link", { name: "Ekspor CSV" })).toHaveAttribute("href", /\/api\/app\/shipments-export\.csv\?/)
  }
  // An INV the courier refused offers no payment (the server refuses it): it can only be cancelled.
  await expect(page.getByRole("button", { name: "Tandai Lunas" }).filter({ visible: true })).toHaveCount(1)
  const listUrl = /\/api\/app\/shipments\?/
  await page.route(listUrl, async (route) => {
    const res = await route.fetch()
    const body = (await res.json()) as { data: { items: Array<Record<string, unknown>> } }
    for (const r of body.data.items) Object.assign(r, { dispatch_state: "failed", status: "draft", awb_number: null, courier_refused: 1 })
    await route.fulfill({ response: res, json: body })
  })
  await page.reload()
  await expect(page.getByText("Resi belum terbit").filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Tandai Lunas" }).filter({ visible: true })).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath("refused-row.png") })
  await page.unroute(listUrl)
  await page.reload()
  await page.getByRole("link", { name: /Belum Dibayar/ }).click()
  await expect(page).toHaveURL(/tab=belum-dibayar/)
  await page.getByRole("button", { name: "Tandai Lunas" }).first().click()
  await page.getByRole("button", { name: "Simpan Lunas" }).click()
  await expect(page.getByText(`INV ${slug.toUpperCase()} ditandai lunas (QRIS).`)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole("link", { name: /^Belum Dibayar\s*0$/ })).toBeVisible()
  await expect(page.getByText("Belum ada kiriman di sini")).toBeVisible()
  // DEC-342: the drawn shopkeeper is really served by the app host, not a broken picture.
  await expect.poll(() => page.locator('main img[src*="i-point"]').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)

  await page.goto(`${APP}/kiriman`)
  await page.getByLabel("Cari INV, resi, nama, atau HP").fill("tidak-ada-xyz")
  await page.getByLabel("Cari INV, resi, nama, atau HP").press("Enter")
  await expect(page.getByText("Tidak ada yang cocok")).toBeVisible()
  await page.getByRole("button", { name: "Hapus Filter", exact: true }).click()
  await expect(page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first()).toBeVisible()

  // DEC-260 (TASK-725). Phones: a tap anywhere on the card opens the shipment, and `Cetak Label` is the bottom commit
  // bar. Every width: cancelling stays folded behind a text link until asked for.
  const phone = page.viewportSize()!.width < 768
  if (phone) {
    // A tap on the courier line (not the INV link): the card's stretched link takes it. Centred first, so neither
    // point sits under the header or the bottom navigation (codex R3).
    await page.getByRole("list", { name: "Daftar kiriman" }).getByRole("listitem").filter({ hasText: `INV ${slug.toUpperCase()}` }).evaluate((e) => e.scrollIntoView({ block: "center" }))
    const line = (await page.getByRole("list", { name: "Daftar kiriman" }).getByRole("listitem").filter({ hasText: `INV ${slug.toUpperCase()}` }).getByText(/J&T/).first().boundingBox())!
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("a")?.textContent, [line.x + line.width / 2, line.y + line.height / 2])).toBe(`INV ${slug.toUpperCase()}`)
    // The card's own padding is part of the target too (codex R2): its left edge, at the courier line's height.
    const card = (await page.getByRole("list", { name: "Daftar kiriman" }).getByRole("listitem").filter({ hasText: `INV ${slug.toUpperCase()}` }).boundingBox())!
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("a")?.textContent, [card.x + 4, line.y + line.height / 2])).toBe(`INV ${slug.toUpperCase()}`)
    await page.touchscreen.tap(card.x + 4, line.y + line.height / 2)
  } else {
    await page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first().click()
  }
  await expect(page).toHaveURL(new RegExp(`/kiriman/${slug}$`))
  const print = page.getByRole("button", { name: /^Cetak (Ulang )?Label/ })
  await expect(print).toBeVisible()
  if (phone) {
    const pb = (await print.boundingBox())!
    expect(Math.round(pb.y + pb.height)).toBeGreaterThan(page.viewportSize()!.height - 80)
    expect(pb.width).toBeGreaterThan(page.viewportSize()!.width - 40)
  }
  await expect(page.getByLabel("Alasan pembatalan")).toHaveCount(0)
  await page.getByRole("button", { name: /^Batalkan kiriman/ }).click()
  await expect(page.getByLabel("Alasan pembatalan")).toBeFocused()
  await expect(page.getByRole("button", { name: "Batalkan Kiriman" })).toBeDisabled()
  await page.getByRole("button", { name: "Tutup", exact: true }).click()
  await expect(page.getByLabel("Alasan pembatalan")).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^Batalkan kiriman/ })).toBeFocused()
  await expect(print).toBeVisible()
  if (phone) {
    // DEC-260 §1.4: the bottom bar steps aside while the keyboard is up (read from the visible area, as on iOS), and is
    // back once it closes, also when the field keeps focus (a keyboard closed without a blur; codex R2).
    await page.addInitScript(() => {
      const vv = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: innerHeight, width: innerWidth, scale: 1 })
      Object.defineProperty(window, "visualViewport", { get: () => vv })
      ;(window as unknown as { keyboard: (h: number) => void }).keyboard = (h) => {
        Object.assign(vv, { height: h })
        vv.dispatchEvent(new Event("resize"))
      }
    })
    await page.reload()
    const keyboard = (h: number) => page.evaluate((x) => (window as unknown as { keyboard: (h: number) => void }).keyboard(x), h)
    await page.getByRole("button", { name: /^Batalkan kiriman/ }).click()
    await keyboard(380)
    await expect(print).toBeHidden()
    await keyboard(page.viewportSize()!.height)
    await expect(page.getByLabel("Alasan pembatalan")).toBeFocused()
    await expect(print).toBeVisible()
    // The draft's checkout bar follows the same rule (codex R4).
    await page.goto(`${APP}/kiriman/${draft}`)
    const payBar = page.locator("[data-commit-bar]").filter({ hasText: "Total" })
    await expect(payBar).toBeVisible()
    await page.getByRole("button", { name: "Tunai" }).click()
    await page.getByLabel("Uang diterima").focus()
    await keyboard(380)
    await expect(payBar).toBeHidden()
    await keyboard(page.viewportSize()!.height)
    await expect(page.getByLabel("Uang diterima")).toBeFocused()
    await expect(payBar).toBeVisible()
  }
  await page.goto(`${APP}/kiriman`)

  // DEC-251C: `Pergerakan` → `Macet ≥ 3 hari` lands in the URL and the request; a just-issued INV is not stuck.
  const listed = page.waitForRequest((r) => r.url().includes("/api/app/shipments?") && r.url().includes("macet=3"))
  await stuck3(page)
  await listed
  await expect(page).toHaveURL(/macet=3/)
  await expect(page.getByText("Tidak ada yang cocok")).toBeVisible()
  await page.getByRole("button", { name: "Hapus Filter", exact: true }).click()
  await expect(page).not.toHaveURL(/macet=/)
  await expect(page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first()).toBeVisible()

  // Sol R1-9: a page-2 response that arrives after the `macet` filter changed is dropped, never overwriting the filtered view.
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  let sample: Record<string, unknown> | null = null
  await page.route("**/api/app/shipments?*", async (route) => {
    const url = route.request().url()
    if (url.includes("page=2")) {
      await held
      return route.fulfill({
        json: { ok: true, data: { items: [{ ...sample, slug: "zzzzzzz", awb_number: null }], page: 2, pageSize: 20, total: 21, totalPages: 2, nextCursor: null, counts: {} } },
      })
    }
    const res = await route.fetch()
    const j = (await res.json()) as { data: { items: Array<Record<string, unknown>>; page?: number; pageSize?: number; total?: number; totalPages?: number; nextCursor: string | null } }
    sample ??= j.data.items[0] ?? null
    if (!url.includes("macet=")) {
      j.data.page = 1
      j.data.pageSize = 20
      j.data.total = 21
      j.data.totalPages = 2
    }
    return route.fulfill({ response: res, json: j })
  })
  await page.goto(`${APP}/kiriman`)
  await page.getByRole("button", { name: "Halaman berikutnya" }).click()
  await stuck3(page)
  await expect(page.getByText("Tidak ada yang cocok")).toBeVisible()
  release()
  await page.waitForTimeout(800)
  await expect(page.getByRole("link", { name: "INV ZZZZZZZ" })).toHaveCount(0)
  await expect(page.getByText("Tidak ada yang cocok")).toBeVisible()
  await page.unroute("**/api/app/shipments?*")
})

// TASK-1225: what the INV page says after handover, after a return, and when the courier cancelled the INV.
const DETAIL = "aaaaaa2"
async function openDetail(page: Page, role: "gerai_admin" | "cashier", over: { shipment?: Record<string, unknown>; quote?: Record<string, unknown>; receipts?: unknown[]; return_intake?: unknown; cashier_may_pay_cod?: boolean } = {}) {
  await stubWorkspace(page, role)
  const shipment = { slug: DETAIL, status: "ready_for_pickup", dispatch_state: "issued", custody_stage: "none", pickup_batch_id: null, counter_payment_status: "paid", counter_payment_method: "cash", counter_due_idr: 15500, awb_number: "RESI-CONTOH", courier_code: "JT", cod_fee_mode: "none", publish_shipping_idr: 12500, packing_addon_idr: 3000, promo_discount_idr: 0, cod_collection_total_idr: 0, sender_cod_payable_idr: 0, dispatch_error: null, content_declaration_text: "Pakaian", prohibited_ack_at: 1, mask_preset: "standar_gerai", mask_snapshot_json: null, print_count: 0, created_at: Date.UTC(2026, 11, 20, 3), ...over.shipment }
  const quote = { service_code: "JT", billable_weight_gram: 1000, provider_weight_kg_text: "1", expires_at: 1, cod_fee_idr: 0, ...over.quote }
  const data = { shipment, quote, sender: null, recipient: null, receipts: over.receipts ?? [], return_intake: over.return_intake ?? null, cashier_may_pay_cod: over.cashier_may_pay_cod ?? false, events: [], serverNow: Date.now() }
  await page.route(`**/api/app/shipments/${DETAIL}`, (r) => r.fulfill({ json: { ok: true, data } }))
  await page.goto(`${APP}/kiriman/${DETAIL}`)
  await expect(page.locator("main").getByText(String(shipment.awb_number ?? `INV ${DETAIL.toUpperCase()}`)).first()).toBeVisible()
}
const paidIn = (shift_id: string | null) => [{ id: "r1", event: "mark_paid", amount_idr: 15500, method: "cash", created_at: Date.UTC(2026, 11, 20, 4), shift_id, voids_receipt_id: null }]
async function detailShot(page: Page, name: string) {
  expect(await sideways(page)).toBe(0)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}.png`, fullPage: true })
}

test("Detail Kiriman: bukti serah terima, blok Retur, berat tagihan", async ({ page }, info) => {
  const proof = page.getByRole("link", { name: "Lihat bukti serah terima" })
  await openDetail(page, "gerai_admin")
  await expect(proof).toHaveCount(0)
  await expect(page.locator("#retur")).toHaveCount(0)

  await openDetail(page, "cashier", {
    shipment: { status: "rts_returned_to_sender", custody_stage: "rts_returned_to_sender", pickup_batch_id: "b-1" },
    quote: { billable_weight_gram: 1200, provider_weight_kg_text: "2" },
    return_intake: { condition: "penyok_rusak", note: "Sudut penyok", intake_at: Date.UTC(2026, 11, 22, 3), has_photo: true, handback_at: Date.UTC(2026, 11, 23, 3), handback_method: "id_override", handback_reason: "KTP cocok dengan pengirim" },
  })
  await expect(proof).toHaveAttribute("href", "/kiriman/pickup/b-1")
  await expect(page.getByText(/^Diterima .* WIB · Kondisi Penyok \/ rusak$/)).toBeVisible()
  await expect(page.getByText(/^Diserahkan .* WIB · tanpa kode, alasan: KTP cocok dengan pengirim$/)).toBeVisible()
  await expect(page.getByRole("link", { name: "Lihat foto paket" })).toHaveAttribute("href", `/api/app/returns/${DETAIL}/foto`)
  await expect(page.locator("main")).toContainText("2 kg")
  await expect(page.locator("main")).not.toContainText("1,2 kg")
  await detailShot(page, `detail-retur-${info.project.name}`)
})

test("Detail Kiriman: Kasir tidak ditawari pembatalan yang hanya milik pemilik", async ({ page }, info) => {
  const fold = page.getByRole("button", { name: /^Batalkan kiriman atau pembayaran/ })
  const ask = page.getByText("Hanya pemilik gerai yang bisa membatalkan pembayaran ini. Minta pemilik membuka INV ini lalu menekan Batalkan Pembayaran.")
  await openDetail(page, "cashier", { receipts: paidIn(null) })
  await fold.click()
  await expect(ask).toBeVisible()
  await expect(page.getByRole("button", { name: /^Batalkan (Pembayaran|Kiriman)$/ })).toHaveCount(0)
  await detailShot(page, `detail-kasir-${info.project.name}`)
  // A payment taken within a shift, and every payment for the owner, keep both buttons.
  for (const [role, shift] of [["cashier", "s-1"], ["gerai_admin", null]] as const) {
    await openDetail(page, role, { receipts: paidIn(shift) })
    await fold.click()
    await expect(page.getByRole("button", { name: "Batalkan Pembayaran", exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Batalkan Kiriman", exact: true })).toBeVisible()
    await expect(ask).toHaveCount(0)
  }
})

test("Detail Kiriman: dibatalkan ekspedisi, langkah berikutnya jelas dan label tidak ditawarkan", async ({ page }, info) => {
  const cancelled = { status: "cancelled", provider_status: "cancelled" }
  await openDetail(page, "gerai_admin")
  await expect(page.locator("[data-commit-bar]")).toHaveCount(1)
  await openDetail(page, "gerai_admin", { shipment: cancelled, receipts: paidIn(null) })
  await expect(page.getByText("Ekspedisi membatalkan kiriman ini. Batalkan pembayaran dan kembalikan uang pelanggan, lalu tekan Batalkan Kiriman.")).toBeVisible()
  await expect(page.locator("[data-commit-bar]")).toHaveCount(0)
  await detailShot(page, `detail-batal-${info.project.name}`)

  await openDetail(page, "cashier", { shipment: cancelled, receipts: paidIn(null) })
  await expect(page.getByText("Ekspedisi membatalkan kiriman ini. Minta pemilik gerai membatalkan pembayaran lebih dulu.")).toBeVisible()

  await openDetail(page, "gerai_admin", { shipment: { ...cancelled, custody_stage: "handed_to_courier" }, receipts: paidIn(null) })
  await expect(page.getByText("Ekspedisi membatalkan kiriman ini setelah paket diserahkan. Minta paket kembali ke kurir dan tanyakan ongkirnya ke Mengantar lewat Buat Tiket. Saat paket tiba, pindai di Meja Retur.")).toBeVisible()
  const onlyVoid = async () => {
    await expect(page.locator("[data-commit-bar]")).toHaveCount(0)
    await page.getByRole("button", { name: /^Batalkan pembayaran…/ }).click()
    await expect(page.getByRole("button", { name: "Batalkan Pembayaran", exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Batalkan Kiriman", exact: true })).toHaveCount(0)
  }
  await onlyVoid()

  // The parcel came back and was scanned at Meja Retur: the status is the return's now, but the INV is still one the
  // courier cancelled, so no label and no cancel, which the server refuses both.
  await openDetail(page, "gerai_admin", { shipment: { ...cancelled, status: "rts_at_gerai", custody_stage: "rts_at_gerai" }, receipts: paidIn(null), return_intake: { condition: "baik", note: null, intake_at: Date.UTC(2026, 11, 22, 3), has_photo: false, handback_at: null, handback_method: null, handback_reason: null } })
  await expect(page.getByText(/^Diterima .* WIB · Kondisi Baik$/)).toBeVisible()
  await expect(page.getByText(/^Ekspedisi membatalkan kiriman ini/)).toHaveCount(0)
  await onlyVoid()

  // Cancelled while it still waited for its resi: nothing to pay, here or at Mengantar, only our own cancel is left.
  await openDetail(page, "gerai_admin", { shipment: { status: "provider_unpaid_hold", provider_status: "cancelled", dispatch_state: "provider_unpaid_hold", awb_number: null, counter_payment_status: "unpaid" } })
  await expect(page.getByText("Kurir membatalkan kiriman ini. Tekan Batalkan Kiriman untuk menyelesaikannya di Mengantar, lalu buat kiriman baru.")).toBeVisible()
  await expect(page.getByRole("button", { name: /Tandai Lunas|Terbitkan Resi|Periksa Lagi|Cek Saldo/ })).toHaveCount(0)
  await page.getByRole("button", { name: "Batalkan kiriman…" }).click()
  await expect(page.getByRole("button", { name: "Batalkan Kiriman", exact: true })).toBeVisible()
})

// The server refuses to cancel a parcel that left the desk: the page offers only what still works.
test("Detail Kiriman: paket yang sudah berjalan tidak menawarkan Batalkan kiriman", async ({ page }) => {
  const links = page.getByRole("button", { name: /^Batalkan/ })
  const delivered = { status: "delivered", provider_status: "delivered", custody_stage: "handed_to_courier" }
  await openDetail(page, "gerai_admin", { shipment: { ...delivered, counter_payment_status: "unpaid" } })
  await expect(page.getByRole("button", { name: "Tandai Lunas", exact: true })).toBeVisible()
  await expect(links).toHaveCount(0)
  await openDetail(page, "gerai_admin", { shipment: { status: "in_transit", provider_status: "in_transit", counter_payment_status: "unpaid" } })
  await expect(page.getByRole("button", { name: "Tandai Lunas", exact: true })).toBeVisible()
  await expect(links).toHaveCount(0)
  await openDetail(page, "gerai_admin", { shipment: delivered, receipts: paidIn(null) })
  await expect(links).toHaveText(["Batalkan pembayaran…"])
  await links.click()
  await expect(page.getByRole("button", { name: "Batalkan Pembayaran", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Batalkan Kiriman", exact: true })).toHaveCount(0)
})

test("Detail Kiriman: Buka Kendala & Klaim membuka daftar yang memuat INV ini", async ({ page }) => {
  const link = page.getByRole("link", { name: "Buka Kendala & Klaim" })
  for (const [shipment, bucket] of [
    [{ status: "undelivery_hold", provider_status: "undelivery_hold" }, "gagal_antar"],
    [{ status: "lost", provider_status: "lost" }, "bisa_klaim"],
    [{ status: "rts_at_gerai", custody_stage: "rts_at_gerai", provider_status: "delivered", provider_status_conflict_at: 5 }, "bertentangan"],
  ] as const) {
    await openDetail(page, "gerai_admin", { shipment })
    await expect(link).toHaveAttribute("href", `/kiriman?tab=kendala&bucket=${bucket}`)
  }
  // The owner settled the conflict: nothing is left to open.
  await openDetail(page, "gerai_admin", { shipment: { status: "rts_at_gerai", custody_stage: "rts_at_gerai", provider_status: "delivered", provider_status_conflict_at: 5, conflict_resolved_at: 9 } })
  await expect(page.getByRole("link", { name: "Buka Meja Retur" })).toBeVisible()
  await expect(link).toHaveCount(0)
})

test("Detail Kiriman: COD yang hilang atau retur tidak menawarkan pencairan", async ({ page }, info) => {
  const cod = { status: "lost", provider_status: "lost", custody_stage: "handed_to_courier", cod_fee_mode: "buyer_bears_fee", counter_payment_status: "not_required", counter_due_idr: 0, cod_collection_total_idr: 517_500, sender_cod_payable_idr: 500_000, sender_cod_paid_idr: 50_000, cod_credit_settled: false }
  await openDetail(page, "gerai_admin", { shipment: cod })
  await expect(page.getByText("COD tidak cair, tidak ada hak pengirim. Sudah dibayar Rp 50.000, tagih kembali ke pengirim.")).toBeVisible()
  await expect(page.getByText(/hak COD/i)).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Bayar Lebih Dulu|Cairkan ke Pengirim/ })).toHaveCount(0)
  await detailShot(page, `detail-cod-hilang-${info.project.name}`)
  // The COD came in before the parcel came back: Keuangan still lists it, so the balance stays, without a form.
  await openDetail(page, "gerai_admin", { shipment: { ...cod, status: "provider_returned", provider_status: "provider_returned", cod_credit_settled: true } })
  await expect(page.getByText("Hak COD pengirim Rp 500.000 · sudah dibayar Rp 50.000 · sisa Rp 450.000")).toBeVisible()
  await expect(page.getByText("Retur atau hilang, periksa dulu", { exact: true })).toBeVisible()
  await expect(page.getByLabel("Nominal pencairan")).toHaveCount(0)
  // A Kasir gets the form only when the owner allowed it, also once the COD money is in.
  const delivered = { ...cod, status: "delivered", provider_status: "delivered", cod_credit_settled: true }
  await openDetail(page, "cashier", { shipment: delivered })
  await expect(page.getByText("Pencairan COD ke pengirim hanya oleh pemilik gerai.")).toBeVisible()
  await expect(page.getByLabel("Nominal pencairan")).toHaveCount(0)
  await openDetail(page, "cashier", { shipment: delivered, cashier_may_pay_cod: true })
  await expect(page.getByLabel("Nominal pencairan")).toBeVisible()
})

test("Detail Kiriman: Tandai Lunas terkunci selama disimpan dan tertutup bila ekspedisi membatalkan INV", async ({ page }) => {
  await openDetail(page, "gerai_admin", { shipment: { counter_payment_status: "unpaid" } })
  let answer = () => {}
  const held = new Promise<void>((r) => (answer = r))
  await page.route(`**/api/app/shipments/${DETAIL}/payment`, async (r) => {
    await held
    return r.fulfill({ status: 409, json: { ok: false, error: { code: "COURIER_CANCELLED", message: "Ekspedisi membatalkan kiriman ini.", field_errors: {} } } })
  })
  await page.getByRole("button", { name: "Tandai Lunas", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: /^Tandai Lunas INV/ })
  await dialog.getByRole("button", { name: "Tunai" }).click()
  const cash = dialog.getByLabel("Uang diterima")
  // A scanned resi stays a readable amount.
  await cash.fill("12345678901234567890")
  await expect(cash).toHaveValue("123.456.789")
  await dialog.getByRole("button", { name: "Uang pas" }).click()
  await dialog.getByRole("button", { name: "Simpan Lunas" }).click()
  for (const name of ["QRIS", "Tunai", "Transfer", "Uang pas"]) await expect(dialog.getByRole("button", { name, exact: true })).toBeDisabled()
  await expect(cash).toBeDisabled()
  // The page reads the INV again after the refusal: the courier cancelled it meanwhile, so nothing is left to pay.
  await page.route(`**/api/app/shipments/${DETAIL}`, async (r) => r.fulfill({ json: { ok: true, data: { shipment: { slug: DETAIL, status: "cancelled", provider_status: "cancelled", dispatch_state: "issued", custody_stage: "none", counter_payment_status: "unpaid", counter_due_idr: 15500, awb_number: "RESI-CONTOH", courier_code: "JT", cod_fee_mode: "none", publish_shipping_idr: 12500, packing_addon_idr: 3000, cod_collection_total_idr: 0, sender_cod_payable_idr: 0, dispatch_error: null, content_declaration_text: "Pakaian", prohibited_ack_at: 1, mask_preset: "standar_gerai", mask_snapshot_json: null, print_count: 0 }, quote: null, sender: null, recipient: null, receipts: [], events: [], serverNow: Date.now() } } }))
  answer()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Tandai Lunas", exact: true })).toHaveCount(0)
})

// DEC-362: the page and the answer of the action stay when the read after it fails.
test("Detail Kiriman: gagal memperbarui setelah Tandai Lunas tidak menghapus halaman dan hasilnya", async ({ page }) => {
  await openDetail(page, "gerai_admin", { shipment: { counter_payment_status: "unpaid" } })
  const main = page.getByRole("main")
  const url = `**/api/app/shipments/${DETAIL}`
  const down = (r: Route) => r.fulfill({ status: 500, json: { ok: false, error: { code: "INTERNAL", message: "Server sedang sibuk.", field_errors: {} } } })
  await page.route(`${url}/payment`, (r) => r.fulfill({ json: { ok: true, data: {} } }))
  await page.route(url, down)
  await page.getByRole("button", { name: "Tandai Lunas", exact: true }).click()
  await page.getByRole("button", { name: "Simpan Lunas" }).click()
  const notice = main.getByRole("alert").filter({ hasText: "Gagal memperbarui. Data terakhir" })
  await expect(notice).toBeVisible()
  await expect(main.getByText(`INV ${DETAIL.toUpperCase()} ditandai lunas (QRIS).`)).toBeVisible()
  await expect(main.getByText("RESI-CONTOH").first()).toBeVisible()
  await page.unroute(url, down)
  await notice.getByRole("button", { name: "Coba lagi" }).click()
  await expect(notice).toHaveCount(0)
  await expect(main.getByText("RESI-CONTOH").first()).toBeVisible()
})

test("Detail Kiriman: pemeriksaan yang tidak mengubah apa pun tetap dijawab", async ({ page }) => {
  const main = page.getByRole("main")
  await openDetail(page, "gerai_admin", { shipment: { dispatch_state: "reconciliation_needed", status: "draft", awb_number: null } })
  await page.route(`**/api/app/shipments/${DETAIL}/reconcile`, (r) => r.fulfill({ json: { ok: true, data: { state: "reconciliation_needed", awb: null } } }))
  await main.getByRole("button", { name: "Periksa Status ke Mengantar" }).click()
  await expect(main.getByText("Sudah diperiksa ke Mengantar, statusnya belum pasti. Coba lagi beberapa saat lagi.")).toBeVisible()
  // Every state with `Muat Ulang Status`: being cancelled, a COD without a resi yet, and being issued (the checkout view).
  for (const shipment of [
    { dispatch_state: "cancel_in_flight", awb_number: null },
    { dispatch_state: "provider_unpaid_hold", status: "provider_unpaid_hold", awb_number: null, cod_fee_mode: "buyer_bears_fee", counter_payment_status: "not_required" },
    { dispatch_state: "issuing_in_flight", status: "draft", awb_number: null },
  ]) {
    await openDetail(page, "gerai_admin", { shipment })
    await main.getByRole("button", { name: "Muat Ulang Status" }).click()
    await expect(main.getByText("Status belum berubah.")).toBeVisible()
  }
})

// The page of a list is in the URL: Back from a row, and a reload, show the same page.
test("Riwayat Massal dan Riwayat Surat Jalan: halaman 2 tetap setelah Back dan muat ulang", async ({ page }) => {
  await stubWorkspace(page, "gerai_admin")
  const items = Array.from({ length: 25 }, (_, i) => ({ id: `b-${i}`, state: "done", created_at: Date.UTC(2026, 11, 20, 3), row_count: i + 1, ready_count: 0, failed_count: 0, mask_preset: "standar_gerai", sender_name: `Toko ${i + 1}`, total_due_idr: 10_000, paid_count: 1, unpaid_count: 0 }))
  await page.route("**/api/app/bulk", (r) => r.fulfill({ json: { ok: true, data: { items, total: items.length } } }))
  await page.route("**/api/app/pickup", (r) => r.fulfill({ json: { ok: true, data: { groups: [] } } }))
  await page.route("**/api/app/pickup/history?*", (r) => {
    const n = Number(new URL(r.request().url()).searchParams.get("page"))
    return r.fulfill({ json: { ok: true, data: { batches: [{ id: `h-${n}`, courier_code: "JT", status: "handed_over", driver_name: `Kurir ${n}`, handed_over_at: Date.UTC(2026, 11, 20, 3), created_at: Date.UTC(2026, 11, 20, 2), scanned_count: 2 }], page: n, pageSize: 20, total: 40, totalPages: 2 } } })
  })
  const main = page.getByRole("main")
  for (const [path, second, open] of [
    ["/kiriman/massal", "Toko 21", /20 Des/],
    ["/kiriman?tab=pickup", "Kurir: Kurir 2", "Surat Jalan J&T Express"],
  ] as const) {
    await page.goto(`${APP}${path}`)
    await main.getByRole("button", { name: "Halaman 2", exact: true }).click()
    const row = main.getByText(second).filter({ visible: true })
    await expect(row).toBeVisible()
    await expect(page).toHaveURL(/[?&]page=2/)
    await main.getByRole("link", { name: open }).filter({ visible: true }).first().click()
    await expect(row).toHaveCount(0)
    await page.goBack()
    await expect(row).toBeVisible()
    await page.reload()
    await expect(row).toBeVisible()
  }
})

// PRD-02: a pre-booking made on the mini-site is visible to the gerai before its QR is scanned.
test("Kiriman: Draf QR berisi pemesanan pelanggan dan membukanya di loket", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-drafqr")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Draf", password: "drafqr-e2e-kuat-1" } })
  const gerai = `q${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: gerai, name: "Gerai Draf", connect: true, masking: true } })).status()).toBe(201)
  // The store name is asked for and kept only while the gerai offers Dropship Toko.
  expect((await api.post(`${APP}/api/app/settings/masking`, { headers: h, data: { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "standar_gerai" } })).status()).toBe(200)
  const curSitus = ((await (await api.get(`${APP}/api/app/settings/situs`, { headers: h })).json()) as { data: { situs: Record<string, unknown> } }).data.situs
  expect((await api.post(`${APP}/api/app/settings/situs`, { headers: h, data: { ...curSitus, booking: true } })).status()).toBe(200)
  const form = { cod: "0", senderName: "Ibu Siti Nisa", senderPhone: "081234567890", senderStore: "Toko Contoh Nisa", recipientName: "Rina Kartika", recipientPhone: "085799998821", recipientId: "5fc64714f8f44b34aa4cdd60", recipientLabel: "Tebet Barat, Tebet, Jakarta Selatan, DKI Jakarta", recipientStreet: "Jl. Contoh Barat No. 14", content: "Pakaian", weight: "1200", "cf-turnstile-response": "ok" }
  const site = `http://${gerai}.geraimitra.localhost:${PORT}`
  const booked = await request.post(`${site}/kirim`, { headers: { origin: site }, form, maxRedirects: 0 })
  expect(booked.status()).toBe(303)
  const slug = /([a-z0-9]{7})$/.exec(booked.headers().location!)![1]!
  const inv = `INV ${slug.toUpperCase()}`

  await page.goto(`${APP}/kiriman`)
  await expect(page.getByRole("link", { name: /^Semua\s*0$/ })).toBeVisible()
  await page.getByRole("link", { name: /^Draf QR\s*1$/ }).click()
  const list = page.getByRole("region", { name: "Daftar kiriman" })
  const see = (t: string | RegExp) => list.getByText(t).filter({ visible: true }).first()
  await expect(see(inv)).toBeVisible()
  await expect(see(/Toko Contoh Nisa/)).toBeVisible()
  await expect(see(/Rina Kartika \(Tebet Barat\)/)).toBeVisible()
  await expect(see(/1,2 kg/)).toBeVisible()
  await expect(see(/^Berlaku sampai \d+ \S+, \d{2}\.\d{2}$/)).toBeVisible()
  await expect(list.getByRole("button", { name: "Tandai Lunas" })).toHaveCount(0)
  // No INV page exists yet, so the number is not a link.
  await expect(list.getByRole("link", { name: inv, exact: true })).toHaveCount(0)
  const open = list.getByRole("link", { name: `Proses di Loket ${inv}` })
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(page.viewportSize()!.width < 768 ? 44 : 32)
  expect(await sideways(page)).toBeLessThanOrEqual(0)
  await open.evaluate((e) => e.scrollIntoView({ block: "center" }))
  await page.screenshot({ path: info.outputPath("draf-qr.png") })

  await open.click()
  await expect(page.getByText(`Kiriman dari rumah ${inv}`)).toBeVisible()
  await expect(page.getByText("Rina Kartika").first()).toBeVisible()
  // Left without saving: it stays in the list, marked, and opens again.
  await page.goto(`${APP}/kiriman?tab=draf-qr`)
  await expect(see("Sudah dibuka di loket")).toBeVisible()
  await list.getByRole("link", { name: `Proses di Loket ${inv}` }).click()
  await expect(page.getByText(`Kiriman dari rumah ${inv}`)).toBeVisible()

  // Another QR scanned on that screen: the address follows it, so a refresh keeps the parcel that was on screen.
  const second = /([a-z0-9]{7})$/.exec((await request.post(`${site}/kirim`, { headers: { origin: site }, form: { ...form, recipientName: "Budi Contoh" }, maxRedirects: 0 })).headers().location!)![1]!
  await page.getByRole("textbox", { name: "Pindai QR pelanggan atau ketik INV" }).fill(second)
  await page.getByRole("button", { name: "Buka Draf" }).click()
  await expect(page.getByText(`Kiriman dari rumah INV ${second.toUpperCase()}`)).toBeVisible()
  await page.reload()
  await expect(page.getByText(`Kiriman dari rumah INV ${second.toUpperCase()}`)).toBeVisible()
  // A sidebar click or a finished parcel starts an empty screen: the link must not open the pre-booking again.
  await page.evaluate(() => window.dispatchEvent(new Event("gx:kasir-reset")))
  await expect(page).toHaveURL(/\/kasir$/)
  await expect(page.getByText(/^Kiriman dari rumah/)).toHaveCount(0)

  // Stale links: a code that is gone (or belongs to another gerai) and one whose time is up.
  await page.goto(`${APP}/kasir?qr=zzzzzz9`)
  await expect(page.getByText("INV ZZZZZZ9 tidak ditemukan. Periksa nomornya.")).toBeVisible()
  await page.route("**/minisite-drafts/*/claim", (r) => r.fulfill({ status: 410, json: { ok: false, error: { code: "DRAFT_EXPIRED", message: "Kode QR sudah lewat 48 jam. Minta pelanggan mengisi ulang.", field_errors: {} } } }))
  await page.goto(`${APP}/kasir?qr=${slug}`)
  await expect(page.getByRole("alert").filter({ hasText: "Kode QR sudah lewat 48 jam" })).toBeVisible()
  await expect(page.getByText(/^Kiriman dari rumah/)).toHaveCount(0)
})

// MONEY-08, MONEY-11: the profit line is for issued INVs only, and the page says when one CSV cannot hold the list.
test("Kiriman: laba hanya pada INV terbit dan peringatan CSV terpotong", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const row = { created_at: Date.now(), courier_code: "JT", service_code: "JT", awb_number: null, print_count: 0, sender: "Ibu Siti", sender_brand: null, recipient: "Rina Kartika", recipient_area: "Tebet", cod_fee_mode: "none", counter_due_idr: 15500, cod_collection_total_idr: 0, counter_payment_status: "voided", counter_payment_method: null, courier_refused: 0, estimated_margin_idr: 5500 }
  let total = 5000
  await page.route("**/api/app/shipments?*", (r) =>
    r.fulfill({ json: { ok: true, data: { items: [{ ...row, slug: "aaaaaa2", status: "ready_for_pickup", dispatch_state: "issued", is_issued: 1 }, { ...row, slug: "aaaaaa3", status: "cancelled", dispatch_state: "cancelled", is_issued: 0 }], counts: { semua: total }, total, page: 1, pageSize: 20, totalPages: 250, nextCursor: null } } }),
  )
  await page.goto(`${APP}/kiriman`)
  await expect(page.getByText("INV AAAAAA3").filter({ visible: true }).first()).toBeVisible()
  if (page.viewportSize()!.width >= 768) {
    await expect(page.getByRole("row").filter({ hasText: "INV AAAAAA2" })).toContainText(/laba Rp\s?5\.500/)
    await expect(page.getByRole("row").filter({ hasText: "INV AAAAAA3" })).not.toContainText("laba")
  }
  await expect(page.getByText("CSV akan terpotong")).toHaveCount(0)
  total = 5001
  await page.reload()
  await expect(page.getByText("CSV akan terpotong")).toBeVisible()
  await expect(page.getByText(/Daftar ini berisi 5\.001 kiriman/)).toBeVisible()
  await page.screenshot({ path: info.outputPath("csv-terpotong.png") })
})

// TASK-876 (DEC-387): Kasir and owner can mark a Draf QR pre-booking as spam with clear consequences in the dialog.
test("Kiriman: Tandai Spam di Draf QR membuka konfirmasi dan memanggil endpoint spam (DEC-387)", async ({ page }) => {
  await stubWorkspace(page, "cashier")
  let spammed = false
  const booking = {
    slug: "qrspam1",
    created_at: Date.now(),
    courier_code: null,
    service_code: null,
    awb_number: null,
    print_count: 0,
    sender: "Pengirim Tes",
    sender_brand: null,
    recipient: "Penerima Tes",
    recipient_area: "Tebet Barat, Tebet",
    cod_fee_mode: "none",
    counter_due_idr: 0,
    cod_collection_total_idr: 0,
    counter_payment_status: "not_required",
    counter_payment_method: null,
    courier_refused: 0,
    estimated_margin_idr: null,
    dispatch_state: "booking",
    status: "booking",
    is_issued: 0,
    booking_weight_gram: 1000,
    booking_expires_at: Date.now() + 36 * 3600_000,
    booking_claimed_at: null,
  }
  await page.route("**/api/app/shipments?*", (r) =>
    r.fulfill({ json: { ok: true, data: { items: spammed ? [] : [booking], counts: { semua: 0, "draf-qr": spammed ? 0 : 1 }, total: spammed ? 0 : 1, page: 1, pageSize: 20, totalPages: 1, nextCursor: null } } }),
  )
  await page.route("**/api/app/minisite-drafts/qrspam1/spam", (r) => {
    spammed = true
    return r.fulfill({ json: { ok: true, data: { blocked: true } } })
  })
  await page.goto(`${APP}/kiriman?tab=draf-qr`)
  const btn = page.getByRole("button", { name: "Tandai Spam INV QRSPAM1" })
  await expect(btn).toBeVisible()
  if (page.viewportSize()!.width < 768) expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await btn.click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("Kode QR ini akan dihapus")
  await expect(dialog).toContainText("90 hari")
  await expect(dialog).toContainText("tetap bisa datang langsung ke loket")
  await dialog.getByRole("button", { name: "Ya, Tandai Spam" }).click()
  await expect.poll(() => spammed).toBe(true)
  await expect(page.getByText(/INV QRSPAM1 ditandai spam/)).toBeVisible()
})

test("Detail Kiriman: terbit dengan `& Cetak` langsung membuka lembar cetak; INV batal tidak menyuruh sinkron", async ({ page }) => {
  const contact = { id: "c-1", true_name: "Ibu Contoh", name: "Budi Contoh", true_phone: "081200000000", phone: "081200000001", subdistrict_name: "Tebet Barat", mengantar_area_id: "a".repeat(24), street_address: "Jl. Contoh 1" }
  const draft = { dispatch_state: "draft", status: "draft", awb_number: null, counter_payment_status: "paid" }
  await openDetail(page, "gerai_admin", { shipment: draft, quote: { expires_at: Date.now() + 3_600_000 } })
  let issued = false
  await page.route(`**/api/app/shipments/${DETAIL}`, async (r) => {
    const base = { slug: DETAIL, custody_stage: "none", pickup_batch_id: null, counter_due_idr: 15500, courier_code: "JT", cod_fee_mode: "none", publish_shipping_idr: 12500, packing_addon_idr: 3000, promo_discount_idr: 0, cod_collection_total_idr: 0, sender_cod_payable_idr: 0, dispatch_error: null, content_declaration_text: "Pakaian", prohibited_ack_at: 1, mask_preset: "standar_gerai", mask_snapshot_json: null, print_count: 0, created_at: Date.UTC(2026, 11, 20, 3) }
    const shipment = issued ? { ...base, dispatch_state: "issued", status: "ready_for_pickup", awb_number: "RESI-CONTOH", counter_payment_status: "paid", counter_payment_method: "qris" } : { ...base, ...draft }
    await r.fulfill({ json: { ok: true, data: { shipment, quote: { service_code: "JT", billable_weight_gram: 1000, provider_weight_kg_text: "1", expires_at: Date.now() + 3_600_000, cod_fee_idr: 0 }, sender: contact, recipient: contact, receipts: [], return_intake: null, events: [], serverNow: Date.now() } } })
  })
  await page.route(`**/api/app/shipments/${DETAIL}/parties`, (r) => r.fulfill({ json: { ok: true, data: {} } }))
  await page.route(`**/api/app/shipments/${DETAIL}/dispatch`, (r) => ((issued = true), r.fulfill({ json: { ok: true, data: { state: "issued", awb: "RESI-CONTOH" } } })))
  await page.reload()
  await page.getByRole("button", { name: /^Terbitkan (Resi )?& Cetak/ }).last().click()
  await expect(page.getByRole("dialog", { name: "Pratinjau & Atur Cetak" })).toBeVisible()
  // Opened again later, the page stays a page.
  await page.reload()
  await expect(page.getByRole("main").getByText("RESI-CONTOH").first()).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await openDetail(page, "gerai_admin", { shipment: { dispatch_state: "cancelled", status: "cancelled", awb_number: null } })
  await expect(page.getByText("Kiriman dibatalkan sebelum ada kabar dari ekspedisi.")).toBeVisible()
  await expect(page.getByText("Sinkronkan Status")).toHaveCount(0)
})
