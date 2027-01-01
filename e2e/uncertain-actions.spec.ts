import type { Page, Route } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, OWNER, lastMail, uniqueEmail } from "./helpers"

// Screens after an action whose outcome is not the one hoped for: the shipment is read again after every failure, an
// unresolved state never shows a success message, and a print never starts before the saved format is known. The answers
// are intercepted so the uncertain states are deterministic.
const h = { origin: APP, "content-type": "application/json" }
const AREA = "5fc64714f8f44b34aa4cdd60"

async function seeded(page: Page, tag: string) {
  const api = page.context().request
  const email = uniqueEmail(tag)
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(api, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Pasti", password: "pasti-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `u${Date.now().toString(36)}`, name: "Gerai Pasti", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: AREA, areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: AREA, weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
  return { api, slug }
}

const refuse = (route: Route, status: number, code: string, message: string) => route.fulfill({ status, json: { ok: false, error: { code, message, field_errors: {} } } })

/** The detail read with `state.over` laid over the shipment and `state.cause` as its cause: the test moves the INV the way the server would. */
async function overlay(page: Page, slug: string) {
  const state: { over: Record<string, unknown>; cause: string | null } = { over: {}, cause: null }
  const { data } = (await (await page.context().request.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: Record<string, unknown> } }
  await page.route(`**/api/app/shipments/${slug}`, (route) => route.fulfill({ json: { ok: true, data: { ...data, cause: state.cause, shipment: { ...data.shipment, ...state.over } } } }))
  return state
}

test("Detail Kiriman: an uncertain cancel is read again at once and is resolved through the cancellation itself", async ({ page }, info) => {
  const { slug } = await seeded(page, "e2e-batalragu")
  const state = await overlay(page, slug)
  const cancels: string[] = []
  let reconciles = 0
  await page.route(`**/api/app/shipments/${slug}/reconcile`, (route) => {
    reconciles++
    return route.fulfill({ json: { ok: true, data: { state: "cancel_unknown", awb: null } } })
  })
  await page.route(`**/api/app/shipments/${slug}/cancel`, (route) => {
    cancels.push((route.request().postDataJSON() as { reason: string }).reason)
    if (cancels.length < 3) {
      state.over = { dispatch_state: "cancel_unknown" }
      return refuse(route, 503, "CANCEL_UNKNOWN", "Hasil pembatalan belum pasti. Jangan kirim paket ini dulu; ulangi pembatalannya untuk memeriksa hasilnya.")
    }
    state.over = { dispatch_state: "cancelled", status: "cancelled", counter_payment_status: "voided" }
    return route.fulfill({ json: { ok: true, data: { state: "cancelled" } } })
  })
  await page.goto(`${APP}/kiriman/${slug}`)
  await expect(page.getByRole("button", { name: "Salin Resi" })).toBeVisible()
  await page.getByRole("button", { name: /^Batalkan kiriman/ }).click()
  await page.getByLabel("Alasan pembatalan").fill("pengirim batal")
  await page.getByRole("button", { name: "Batalkan Kiriman" }).click()
  await page.getByRole("button", { name: "Ya, Batalkan Kiriman" }).click()

  // The old resi page and its print bar are gone without a manual reload.
  await expect(page.getByRole("alert")).toContainText("Hasil pembatalan belum pasti")
  await expect(page.getByRole("button", { name: "Salin Resi" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^Cetak (Ulang )?Label/ })).toHaveCount(0)
  await expect(page.getByText("Jangan serahkan paket ini ke kurir dulu.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("cancel-unknown.png"), fullPage: true })

  // Also after opening the page fresh: the only action is the cancellation, and still unknown is never green.
  await page.reload()
  await expect(page.getByRole("button", { name: "Periksa Status ke Mengantar" })).toHaveCount(0)
  await page.getByLabel("Alasan pembatalan").fill("pengirim batal")
  const again = page.getByRole("button", { name: "Periksa & Lanjutkan Pembatalan" })
  await again.click()
  await page.getByRole("button", { name: "Ya, Lanjutkan" }).click()
  await expect(page.getByRole("alert")).toContainText("Hasil pembatalan belum pasti")
  await expect(page.locator(".text-safe[role=status]")).toHaveCount(0)
  await again.click()
  await page.getByRole("button", { name: "Ya, Lanjutkan" }).click()
  await expect(page.getByText("Kiriman berhasil dibatalkan.")).toBeVisible()
  await expect(again).toHaveCount(0)
  expect(cancels).toEqual(["pengirim batal", "pengirim batal", "pengirim batal"])
  expect(reconciles).toBe(0)
})

test("Detail Kiriman: a cancel still running shows no checkout form, and a sync on an unresolved cancel is never green", async ({ page }, info) => {
  const { slug } = await seeded(page, "e2e-bataljalan")
  const state = await overlay(page, slug)
  await page.route(`**/api/app/shipments/${slug}/cancel`, (route) => {
    state.over = { dispatch_state: "cancel_in_flight" }
    return route.abort()
  })
  await page.route(`**/api/app/shipments/${slug}/sync`, (route) => {
    state.over = { dispatch_state: "cancel_unknown" }
    return route.fulfill({ json: { ok: true, data: { synced: true, changed: false, status: "ready_for_pickup", eventsAdded: 0 } } })
  })
  await page.goto(`${APP}/kiriman/${slug}`)
  // Cancelled elsewhere meanwhile: the courier status is still shown, but not as a success.
  await page.getByRole("button", { name: "Sinkronkan Status" }).click()
  await expect(page.getByText("Jangan serahkan paket ini ke kurir dulu.")).toBeVisible()
  await expect(page.getByText(/^Status terbaru di Mengantar/)).toBeVisible()
  await expect(page.locator(".text-safe[role=status]")).toHaveCount(0)
  // The answer never arrives while Mengantar is still working on it.
  await page.getByLabel("Alasan pembatalan").fill("pengirim batal")
  await page.getByRole("button", { name: "Periksa & Lanjutkan Pembatalan" }).click()
  await page.getByRole("button", { name: "Ya, Lanjutkan" }).click()
  await expect(page.getByText("Pembatalan sedang diproses di Mengantar.")).toBeVisible()
  await expect(page.getByRole("button", { name: /Tandai Lunas|Simpan & Cetak|Pembatalan$/ })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("cancel-in-flight.png"), fullPage: true })
  state.over = { dispatch_state: "cancelled", status: "cancelled", counter_payment_status: "voided" }
  await page.getByRole("button", { name: "Muat Ulang Status" }).click()
  await expect(page.getByRole("button", { name: "Muat Ulang Status" })).toHaveCount(0)
  await expect(page.getByText("Dibatalkan").filter({ visible: true }).first()).toBeVisible()
})

test("Detail Kiriman: a check or a payment the courier refused shows the refusal, never the old state or a success", async ({ page }, info) => {
  const { slug } = await seeded(page, "e2e-ditolak")
  const state = await overlay(page, slug)
  const refusal = "Mengantar menolak kiriman: kurir menolak kiriman ini."
  let answer: "issued" | "hold" | "refused" = "hold"
  const failed = () => {
    state.over = { dispatch_state: "failed", status: "draft", awb_number: null, mengantar_order_code: "MGT-E2E", dispatch_error: refusal }
  }
  await page.route(`**/api/app/shipments/${slug}/reconcile`, (route) => {
    if (answer === "refused") {
      failed()
      return refuse(route, 422, "PROVIDER_REJECTED", refusal)
    }
    state.over = answer === "issued" ? {} : { dispatch_state: "provider_unpaid_hold", awb_number: null }
    state.cause = answer === "issued" ? null : "balance"
    return route.fulfill({ json: { ok: true, data: { state: answer === "issued" ? "issued" : "provider_unpaid_hold", awb: null } } })
  })
  await page.route(`**/api/app/shipments/${slug}/pay-unpaid`, (route) => {
    failed()
    return refuse(route, 422, "PROVIDER_REJECTED", refusal)
  })
  const check = page.getByRole("button", { name: "Periksa Status ke Mengantar" })
  const pay = page.getByRole("button", { name: "Bayar ke Mengantar & Terbitkan Resi" })
  const open = async () => {
    state.over = { dispatch_state: "reconciliation_needed", awb_number: null }
    await page.goto(`${APP}/kiriman/${slug}`)
    await check.click()
  }
  // Read back as unpaid: the page says so itself, no green message on top.
  await page.route("**/api/app/support", (route) => route.fulfill({ json: { ok: true, data: { whatsapp: "6281200000000", email: "bantuan@geraiexpress.com" } } }))
  // Help stands at the trouble, with the gerai and the INV in the text and nothing about the customer.
  const help = page.getByRole("link", { name: "Hubungi Bantuan" })
  const helpText = async () => new URL((await help.getAttribute("href"))!).searchParams.get("text")
  const asks = new RegExp(`^Halo GeraiExpress, saya dari Gerai Pasti \\(u[a-z0-9]+\\)\\. INV ${slug.toUpperCase()}\\. Kendala: $`)
  await open()
  await expect(pay).toBeVisible()
  await expect(help).toHaveAttribute("href", /^https:\/\/wa\.me\/6281200000000\?text=/)
  expect(await helpText()).toMatch(asks)
  if (info.project.name === "phone-390") expect((await help.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await page.screenshot({ path: info.outputPath("held.png"), fullPage: true })
  await expect(page.locator(".text-safe[role=status]")).toHaveCount(0)
  // The payment finds out the courier refused it.
  await pay.click()
  await expect(page.getByText(refusal).first()).toBeVisible()
  await expect(pay).toHaveCount(0)
  expect(await helpText()).toMatch(asks)
  await page.screenshot({ path: info.outputPath("refused.png"), fullPage: true })
  answer = "refused"
  await open()
  await expect(page.getByText(refusal).first()).toBeVisible()
  await expect(check).toHaveCount(0)
  answer = "issued"
  await open()
  await expect(page.getByText("Pemeriksaan selesai: resi sudah terbit.")).toBeVisible()
})

test("Detail Kiriman: a payment whose answer was lost and that was then voided never reopens its dialog nor resends its key", async ({ page }, info) => {
  const { slug } = await seeded(page, "e2e-bayarputus")
  const keys: string[] = []
  let drop = true
  await page.route(`**/api/app/shipments/${slug}/payment`, async (route) => {
    if ((route.request().postDataJSON() as { op?: string }).op === "void_payment") return route.continue()
    keys.push(route.request().headers()["idempotency-key"]!)
    // The server records the payment; the answer never reaches the page.
    const res = await route.fetch()
    if (drop) return route.abort()
    return route.fulfill({ response: res })
  })
  await page.goto(`${APP}/kiriman/${slug}`)
  const mark = page.getByRole("button", { name: "Tandai Lunas", exact: true })
  const dialog = page.getByRole("dialog", { name: /^Tandai Lunas INV/ })
  await mark.click()
  await dialog.getByRole("button", { name: "Simpan Lunas" }).click()
  await expect(page.getByText(/^Lunas · QRIS/).first()).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await page.getByRole("button", { name: /^Batalkan kiriman atau pembayaran/ }).click()
  await page.getByLabel("Alasan pembatalan").fill("salah cara bayar")
  await page.getByRole("button", { name: "Batalkan Pembayaran" }).click()
  await page.getByRole("button", { name: "Ya, Batalkan Pembayaran" }).click()
  await expect(page.getByText("Belum dibayar").first()).toBeVisible()
  await expect(dialog).toHaveCount(0)
  drop = false
  await mark.click()
  await expect(dialog.getByRole("alert")).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("pay-again.png"), fullPage: true })
  await dialog.getByRole("button", { name: "Simpan Lunas" }).click()
  await expect(page.getByText(/ditandai lunas/)).toBeVisible()
  await expect(page.getByText(/^Lunas · QRIS/).first()).toBeVisible()
  expect(new Set(keys).size).toBe(2)
  const { data } = (await (await page.context().request.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: { counter_payment_status: string } } }
  expect(data.shipment.counter_payment_status).toBe("paid")
})

test("Detail Kiriman: closing the payment dialog before the re-read still retires the key of a payment that was recorded", async ({ page }) => {
  const { slug } = await seeded(page, "e2e-bayartutup")
  const keys: string[] = []
  let release = () => {}
  let held: Promise<void> | null = null
  await page.route(`**/api/app/shipments/${slug}`, async (route) => {
    await held
    return route.continue()
  })
  await page.route(`**/api/app/shipments/${slug}/payment`, async (route) => {
    if ((route.request().postDataJSON() as { op?: string }).op === "void_payment") return route.continue()
    keys.push(route.request().headers()["idempotency-key"]!)
    if (keys.length > 1) return route.continue()
    // Recorded, but the answer is lost and the re-read is slow.
    await route.fetch()
    held = new Promise((r) => (release = r))
    return route.abort()
  })
  await page.goto(`${APP}/kiriman/${slug}`)
  const mark = page.getByRole("button", { name: "Tandai Lunas", exact: true })
  const dialog = page.getByRole("dialog", { name: /^Tandai Lunas INV/ })
  await mark.click()
  await dialog.getByRole("button", { name: "Simpan Lunas" }).click()
  await expect(dialog.getByRole("alert")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  release()
  await expect(page.getByText(/^Lunas · QRIS/).first()).toBeVisible()
  await page.getByRole("button", { name: /^Batalkan kiriman atau pembayaran/ }).click()
  await page.getByLabel("Alasan pembatalan").fill("salah cara bayar")
  await page.getByRole("button", { name: "Batalkan Pembayaran" }).click()
  await page.getByRole("button", { name: "Ya, Batalkan Pembayaran" }).click()
  await expect(page.getByText("Belum dibayar").first()).toBeVisible()
  await mark.click()
  await dialog.getByRole("button", { name: "Simpan Lunas" }).click()
  await expect(page.getByText(/ditandai lunas/)).toBeVisible()
  expect(new Set(keys).size).toBe(2)
})

// The server counts a print when it hands out the label. When the printer stops or the answer gets lost after that, the
// sheet must offer the reason that the next print needs.
for (const [what, tag] of [["stops halfway", "e2e-printerputus"], ["never gets the label", "e2e-labelhilang"]] as const) {
  test(`Cetak: a Bluetooth printer that ${what} can print again, with a reason`, async ({ page }) => {
    const { api, slug } = await seeded(page, tag)
    const lost = tag === "e2e-labelhilang"
    await page.addInitScript((broken) => {
      let n = 0
      const ch = { writeValueWithoutResponse: () => (broken && n++ === 0 ? Promise.reject(new Error("GATT Server is disconnected.")) : Promise.resolve()) }
      const server = { getPrimaryService: () => Promise.resolve({ getCharacteristic: () => Promise.resolve(ch) }) }
      Object.defineProperty(navigator, "bluetooth", { configurable: true, value: { requestDevice: () => Promise.resolve({ gatt: { connect: () => Promise.resolve(server) } }) } })
    }, !lost)
    let drop = lost
    await page.route("**/api/app/print", async (route) => {
      if (!drop || (route.request().postDataJSON() as { preview?: boolean }).preview) return route.continue()
      drop = false
      await route.fetch()
      return route.abort()
    })
    const count = async () => ((await (await api.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: { print_count: number } } }).data.shipment.print_count
    await page.goto(`${APP}/kiriman/${slug}`)
    await page.getByRole("button", { name: "Cetak Label" }).click()
    // The preview comes after the gerai's saved format, which would replace a paper picked earlier.
    await expect(page.getByTitle("Pratinjau label")).toBeVisible()
    await page.getByRole("button", { name: "Ganti kertas" }).click()
    await page.getByRole("radio", { name: /Roll 58 mm/ }).click()
    const print = page.getByRole("button", { name: /^Cetak (Ulang )?Bluetooth$/ })
    await print.click()
    await expect(page.getByText("Gagal mencetak. Coba lagi.")).toBeVisible()
    // The page cannot know that a lost answer was counted: the next press finds out.
    if (lost) {
      await print.click()
      await expect(page.getByText("Kiriman ini sudah pernah dicetak. Tulis alasan cetak ulang.")).toBeVisible()
    }
    const reason = page.getByLabel("Alasan cetak ulang (dicatat)")
    await expect(reason).toBeVisible()
    await expect(print).toBeDisabled()
    expect(await count()).toBe(1)
    await reason.fill("kertas macet")
    await print.click()
    await expect.poll(count).toBe(2)
    await expect(page.getByText("Gagal mencetak. Coba lagi.")).toHaveCount(0)
  })
}

test("Kasir: a new round after Cek Ongkir Cepat opens blank", async ({ page }) => {
  await seeded(page, "e2e-kosong")
  await page.goto(`${APP}/kasir?tujuan=${AREA}&wilayah=Tebet%20Barat&berat=2000&mode=buyer_bears_fee&cod=150000&layanan=JT`)
  const goods = page.getByLabel("Harga barang (COD)")
  await expect(goods).toHaveValue("150.000")
  await page.evaluate(() => window.dispatchEvent(new Event("gx:kasir-reset")))
  await expect(page).toHaveURL(/\/kasir$/)
  await expect(goods).toHaveCount(0)
  await expect(page.getByRole("list", { name: "Pilihan penerima" })).toBeVisible()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveCount(0)
})

// TASK-836 (DISPOSITION §16, R3): an issue that the read-back settled as not created answers 200 without a resi and
// with `cause: "not_issued"`. The counter must say so, with the payment it already took, and never that the outcome
// is still being checked.
test("Kasir: an issue that was not created says the resi was not issued, with the payment already taken", async ({ page }, info) => {
  await seeded(page, "e2e-takterbit")
  let asked = 0
  await page.route("**/api/app/shipments/*/dispatch", (route) => {
    asked++
    return route.fulfill({ json: { ok: true, data: { state: "draft", awb: null, cause: "not_issued", cause_message: "Resi belum diterbitkan. Buka INV ini, lalu terbitkan resinya." } } })
  })
  await page.goto(`${APP}/kasir`)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti/ }).click()
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  await page.getByLabel("Isi paket", { exact: true }).fill("Pakaian")
  await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
  await page.getByRole("button", { name: "Tunai" }).click()
  await page.getByLabel("Uang diterima").fill("20000")
  await page.getByRole("button", { name: /Tandai Lunas & Cetak/ }).click()

  const main = page.getByRole("main")
  await expect(main.getByText("Resi tidak terbit di ekspedisi")).toBeVisible()
  await expect(main.getByText("Belum terbit", { exact: true })).toBeVisible()
  await expect(main.getByText("Resi belum diterbitkan. Buka INV ini, lalu terbitkan resinya.")).toBeVisible()
  await expect(main.getByText("Kiriman masih tersimpan. Buka INV ini untuk langkah berikutnya. Pembayaran sudah tercatat, jangan ditagih lagi.")).toBeVisible()
  // The change is still handed back; nothing claims a resi, a print or a check that is still running.
  await expect(main.getByText("Kembalian", { exact: true })).toBeVisible()
  await expect(main.getByText("Dibayar tunai")).toBeVisible()
  await expect(main.getByText("Status penerbitan sedang dipastikan")).toHaveCount(0)
  await expect(main.getByText("Resi terbit")).toHaveCount(0)
  await expect(page.getByRole("dialog", { name: /Cetak/ })).toHaveCount(0)
  await expect(main.getByRole("link", { name: /^Buka INV [0-9A-Z]{7}$/ })).toBeVisible()
  await expect(main.getByRole("button", { name: "Buat Kiriman" })).toBeVisible()
  expect(asked).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("kasir-not-issued.png"), fullPage: true })
})

test("Tiket: an unsent creation message reaches the reply field that is already open", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024, "the split pane exists from 1024 px")
  const { slug } = await seeded(page, "e2e-draftiket")
  // The form's own hint ("already exists") can be older than the ticket, or still loading: it says here what it said
  // before the ticket was made.
  await page.route(`**/api/app/shipments/${slug}/tickets`, (route) => route.fulfill({ json: { ok: true, data: { items: [], hints: {}, canCreate: { order: true, rts: "Klaim retur hanya untuk status RTS", damaged: true } } } }))
  await page.goto(`${APP}/kiriman/${slug}`)
  const make = async (message: string) => {
    const sheet = page.getByRole("dialog", { name: "Buat Tiket" })
    await sheet.getByRole("combobox", { name: "Kategori" }).click()
    await page.getByRole("option", { name: "Pengiriman tidak ada update" }).click()
    await sheet.getByLabel("Pesan *").fill(message)
    await sheet.getByRole("button", { name: "Kirim ke Mengantar" }).click()
    await expect(sheet).toHaveCount(0)
  }
  await page.getByRole("region", { name: "Tiket", exact: true }).getByRole("button", { name: "Buat Tiket" }).click()
  await make("Paket belum bergerak sejak tiga hari, mohon dicek ke kurir.")
  await expect(page).toHaveURL(/\/tiket\/[^/?]+/)
  const url = page.url()
  const reply = page.getByRole("form", { name: "Balas tiket" }).getByLabel("Tulis balasan")
  await reply.fill("Halo.")
  // Same INV and type again, from the list beside the open conversation.
  await page.getByRole("button", { name: "Buat Tiket" }).first().click()
  const sheet = page.getByRole("dialog", { name: "Buat Tiket" })
  await sheet.getByLabel("INV *").fill(slug)
  await sheet.getByRole("list", { name: "Hasil pencarian INV" }).getByRole("button", { name: new RegExp(slug, "i") }).click()
  const second = "Kurir belum menghubungi penerima, mohon bantu ditindaklanjuti."
  await make(second)
  expect(page.url()).toBe(url)
  await expect(reply).toHaveValue(new RegExp(`^Halo\\.\\s+${second}$`))
  await reply.press("End")
  await reply.pressSequentially(" Terima kasih")
  await page.reload()
  await expect(reply).toHaveValue(new RegExp(second))
  // With the browser's storage full or blocked, the message still arrives and nothing typed is lost.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError")
    }
    sessionStorage.clear()
  })
  await reply.fill("Halo lagi.")
  await page.getByRole("button", { name: "Buat Tiket" }).first().click()
  await sheet.getByLabel("INV *").fill(slug)
  await sheet.getByRole("list", { name: "Hasil pencarian INV" }).getByRole("button", { name: new RegExp(slug, "i") }).click()
  await make(second)
  await expect(reply).toHaveValue(new RegExp(`^Halo lagi\\.\\s+${second}$`))
})

test("Cetak: proof and bulk print wait for the gerai's saved format", async ({ page }) => {
  const { api, slug } = await seeded(page, "e2e-format")
  await api.post(`${APP}/api/app/shipments/${slug}/payment`, { headers: { ...h, "idempotency-key": `e2e${slug}pay01` }, data: { method: "qris" } })
  const state = await overlay(page, slug)
  state.over = { print_count: 1 }
  let release = () => {}
  let gate = new Promise<void>((r) => (release = r))
  let format = "roll_58mm"
  await page.route("**/api/app/print/settings", async (route) => {
    await gate
    await route.fulfill({ json: { ok: true, data: { format, remark: "" } } })
  })
  await page.goto(`${APP}/kiriman/${slug}`)
  const proof = page.getByRole("button", { name: "Cetak Ulang Bukti" })
  await expect(proof).toBeVisible()
  await expect(proof).toBeDisabled()
  release()
  await expect(proof).toBeEnabled()

  format = "label_10x10"
  gate = new Promise<void>((r) => (release = r))
  await page.goto(`${APP}/kiriman/cetak-massal?pilih=${slug}`)
  const print = page.getByRole("button", { name: "Cetak (1)" })
  await expect(print).toBeVisible()
  await expect(print).toBeDisabled()
  release()
  await expect(print).toBeEnabled()
  await expect(page.getByRole("button", { name: "10×10", exact: false })).toHaveAttribute("aria-pressed", "true")
})

test("Kiriman: an INV the courier refused, or whose cancel is not settled, does not offer Tandai Lunas", async ({ page }, info) => {
  const { slug } = await seeded(page, "e2e-tolakdaftar")
  let refused = false
  let state = "failed"
  let status = ""
  await page.route("**/api/app/shipments?*", async (route) => {
    const res = await route.fetch()
    const j = (await res.json()) as { data: { items: Array<Record<string, unknown>> } }
    for (const r of j.data.items) if (r.slug === slug) Object.assign(r, { dispatch_state: state, awb_number: null, courier_refused: refused ? 1 : 0, ...(status ? { status } : {}) })
    await route.fulfill({ response: res, json: j })
  })
  await page.goto(`${APP}/kiriman`)
  await expect(page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Tandai Lunas" }).filter({ visible: true })).toHaveCount(1)
  refused = true
  await page.reload()
  await expect(page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Tandai Lunas" })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("list-refused.png"), fullPage: true })
  // Neither does one whose cancel is not settled.
  refused = false
  state = "cancel_unknown"
  await page.reload()
  await expect(page.getByText("Pembatalan belum pasti").filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Tandai Lunas" })).toHaveCount(0)
  // Nor one the courier cancelled.
  state = "issued"
  status = "cancelled"
  await page.reload()
  await expect(page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Tandai Lunas" })).toHaveCount(0)
})

test("Super Admin: after the TOTP step-up the dialog belongs to the button on screen and gives focus back to it", async ({ page }) => {
  const ok = (data: unknown) => ({ json: { ok: true, data } })
  await page.route(`${OWNER}/api/owner/**`, (route) => {
    const p = new URL(route.request().url()).pathname.replace("/api/owner", "")
    if (p === "/auth/me") return route.fulfill(ok({ user: { id: "a", name: "Admin Contoh", email: "admin@contoh.test" }, aal: "aal2", totpRecentUntil: 0, sessionExpiresAt: Date.now() + 3600_000 }))
    if (p === "/gerai/summary") return route.fulfill(ok({ pending: 0, active: 1, onboarding: 0, suspended: 0 }))
    if (p === "/domains") return route.fulfill(ok({ items: [{ hostname: "toko.contoh.test", role: "primary", state: "active", cf_status: "active", cf_ssl_status: "active", created_at: 1, last_checked_at: 1, probe_ok_at: 1, probe_failures: 0, slug: "contoh", name: "Gerai Contoh" }], quota: null }))
    return route.fulfill(ok({}))
  })
  await page.addInitScript(() => {
    sessionStorage.setItem("gx:step-up:owner:v1", JSON.stringify({ key: ["/domains/toko.contoh.test/delete", "toko.contoh.test (Gerai Contoh)", "null"].join("|"), values: { reason: "domain tidak dipakai" }, at: Date.now() }))
  })
  await page.goto(`${OWNER}/gerai?tab=domain`)
  const dialog = page.getByRole("dialog", { name: "Hapus" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel(/^Alasan/)).toHaveValue("domain tidak dipakai")
  await dialog.getByRole("button", { name: "Batal" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Hapus" }).filter({ visible: true })).toBeFocused()
})

// TASK-836: the owner settles an unknown issue by what Seller Web shows. Both actions sit behind a dialog, the release
// needs the INV number typed, and each answer of the server is shown as it came. The rule itself is tested in the vault.
test("Detail Kiriman: the owner confirms an unknown issue through the two dialogs", async ({ page }, info) => {
  const { slug } = await seeded(page, "e2e-lepas")
  const INV = slug.toUpperCase()
  const RELEASED = "Dilepas oleh operator: tidak ada order di Mengantar. Batalkan INV ini, lalu buat kiriman baru."
  const { data } = (await (await page.context().request.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: Record<string, unknown>; serverNow: number } }
  const unknown = { dispatch_state: "reconciliation_needed", status: "reconciliation_needed", awb_number: null }
  const state: { over: Record<string, unknown>; opensAt: number | null; cause: string | null } = { over: unknown, opensAt: 0, cause: "unknown" }
  await page.route(`**/api/app/shipments/${slug}`, (route) => route.fulfill({ json: { ok: true, data: { ...data, cause: state.cause, release_opens_at: state.opensAt, shipment: { ...data.shipment, ...state.over } } } }))
  const sent: Array<{ key: string; body: Record<string, unknown> }> = []
  let answer: "lost" | "not_listed" | "recorded" | "released" = "lost"
  await page.route(`**/api/app/shipments/${slug}/release`, async (route) => {
    sent.push({ key: (await route.request().headerValue("idempotency-key")) ?? "", body: route.request().postDataJSON() as Record<string, unknown> })
    if (answer === "lost") return route.abort()
    if (answer === "not_listed") return refuse(route, 409, "ORDER_NOT_LISTED", "Nomor order itu tidak ditemukan di akun Mengantar gerai ini. Periksa lagi nomornya di Seller Web; tidak ada yang diubah.")
    if (answer === "recorded") {
      state.over = {}
      state.opensAt = null
      state.cause = null
      return route.fulfill({ json: { ok: true, data: { outcome: "recorded", state: "issued", awb: data.shipment.awb_number, message: "Order itu milik INV ini dan sudah dicatat. Resi sudah terbit.", replayed: false } } })
    }
    state.over = { dispatch_state: "failed", status: "draft", awb_number: null, cancel_only: true, dispatch_error: RELEASED }
    state.opensAt = null
    state.cause = "courier"
    return route.fulfill({ json: { ok: true, data: { outcome: "released", state: "failed", awb: null, message: "INV ini dilepas: tidak ada order di Mengantar. INV ini hanya bisa dibatalkan; buat kiriman baru bila paket tetap dikirim.", replayed: false } } })
  })
  const exists = page.getByRole("button", { name: "Order Ada di Mengantar" })
  const none = page.getByRole("button", { name: "Tidak Ada Order di Mengantar" })
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // Not yet: the last request to Mengantar may still be answered.
  state.opensAt = data.serverNow + 10 * 60_000
  await page.goto(`${APP}/kiriman/${slug}`)
  await expect(page.getByText(/Bisa dipakai mulai pukul \d\d\.\d\d WIB\./)).toBeVisible()
  await expect(exists).toBeDisabled()
  await expect(none).toBeDisabled()
  // When the hour passes, the two actions open without a reload.
  state.opensAt = data.serverNow + 4_000
  await page.reload()
  await expect(exists).toBeDisabled()
  await expect(exists).toBeEnabled({ timeout: 10_000 })
  await expect(none).toBeEnabled()
  await expect(page.getByText(/Bisa dipakai mulai pukul/)).toHaveCount(0)
  // Without the field the server sends only to the owner, neither action is there.
  state.opensAt = null
  await page.reload()
  await expect(page.getByRole("button", { name: "Periksa Status ke Mengantar" })).toBeVisible()
  await expect(exists).toHaveCount(0)
  await expect(none).toHaveCount(0)

  // "The order exists": a number, a refusal shown as it came, then the order recorded.
  state.opensAt = 0
  await page.reload()
  await exists.click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Order ada di Mengantar" })).toBeVisible()
  await expect(dialog).toContainText(`Ketik nomor order INV ${INV}`)
  const record = dialog.getByRole("button", { name: "Periksa dan Catat" })
  await expect(record).toBeDisabled()
  // An answer lost on the way: the same press again goes out under the same key; another order number is another
  // request and takes a new one.
  await dialog.getByLabel("Nomor order Mengantar").fill("MGT-00000009")
  await record.click()
  await expect(dialog.getByRole("alert")).toContainText("Koneksi terputus")
  await record.click()
  await expect.poll(() => sent.length).toBe(2)
  await expect(record).toBeEnabled()
  await dialog.getByLabel("Nomor order Mengantar").fill("MGT-00000008")
  await record.click()
  await expect.poll(() => sent.length).toBe(3)
  await expect(record).toBeEnabled()
  expect(sent[1]!.key).toBe(sent[0]!.key)
  expect(sent[2]!.key).not.toBe(sent[1]!.key)
  sent.length = 0
  answer = "not_listed"
  await dialog.getByLabel("Nomor order Mengantar").fill("MGT-00000000")
  await fits()
  await page.screenshot({ path: info.outputPath("release-order-exists.png") })
  await record.click()
  // The dialog stays open with what the server said; nothing changed behind it.
  await expect(dialog.getByRole("alert")).toContainText("tidak ditemukan di akun Mengantar gerai ini")
  answer = "recorded"
  await dialog.getByLabel("Nomor order Mengantar").fill("MGT-12345678")
  await record.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText("Order itu milik INV ini dan sudah dicatat. Resi sudah terbit.")).toBeVisible()
  await expect(page.getByText(/^Resi · /)).toBeVisible()
  await expect(exists).toHaveCount(0)
  expect(sent.map((s) => s.body)).toEqual([{ action: "order_exists", orderId: "MGT-00000000" }, { action: "order_exists", orderId: "MGT-12345678" }])
  // A refusal changed nothing, so the next press is a new attempt under a new key.
  expect(sent[0]!.key).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  expect(sent[1]!.key).not.toBe(sent[0]!.key)

  // "There is no order": only with the INV number typed; the released INV says so and can only be cancelled.
  state.over = unknown
  state.opensAt = 0
  state.cause = "unknown"
  answer = "released"
  await page.reload()
  await none.click()
  await expect(dialog.getByRole("heading", { name: "Tidak ada order di Mengantar" })).toBeVisible()
  await expect(dialog).toContainText("tidak bisa diterbitkan lagi dan hanya bisa dibatalkan")
  const let_go = dialog.getByRole("button", { name: "Lepas INV Ini" })
  await expect(let_go).toBeDisabled()
  await dialog.getByLabel("Ketik nomor INV ini untuk memastikan").fill("bukan-inv")
  await expect(let_go).toBeDisabled()
  await dialog.getByLabel("Ketik nomor INV ini untuk memastikan").fill(slug)
  await expect(let_go).toBeEnabled()
  await fits()
  await page.screenshot({ path: info.outputPath("release-no-order.png") })
  await let_go.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(RELEASED).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Periksa Status ke Mengantar" })).toHaveCount(0)
  await expect(none).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^Batalkan kiriman/ })).toBeVisible()
  expect(sent.at(-1)!.body).toEqual({ action: "no_order", confirm: slug })
  await fits()
  await page.screenshot({ path: info.outputPath("released.png"), fullPage: true })
})
