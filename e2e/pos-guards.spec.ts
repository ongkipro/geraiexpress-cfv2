import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail, pickTebet } from "./helpers"

// DEC-237 POS money guards (GPT-6.1 Sol review R1 #1/#2, R2-A/B/C). Network responses are intercepted so the races
// and server re-prices are deterministic: an answer to a superseded quote never restores a selection; the frozen
// card is the only amount paid; a changed sender COD payout also stops for confirmation.
async function seeded(page: Page, prefix: string) {
  const api = page.context().request
  const email = uniqueEmail(prefix)
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(page.context().request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Jaga", password: "jaga-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `g${Date.now().toString(36)}`, name: "Gerai Jaga", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti Nisa", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  await api.post(`${APP}/api/app/contacts/senders/${s}/verify-wa`, { headers: h, data: {} })
  await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })
  return api
}
async function quoteJt(page: Page, cod = false) {
  await page.goto(`${APP}/kasir`)
  if (cod) await page.getByRole("button", { name: "COD Barang" }).click()
  // DEC-251A: the recipient's district is the destination; the quote runs by itself.
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  if (cod) await page.getByLabel("Harga barang (COD)").fill("150000")
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
}
async function parties(page: Page) {
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  await page.getByLabel("Isi paket", { exact: true }).fill("Pakaian")
  await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
}
const primary = (page: Page) => page.getByRole("button", { name: /Tandai Lunas & Cetak|Simpan & Cetak/ }).last()

test("an answer to a superseded quote never restores the selection (R2-A)", async ({ page }) => {
  await seeded(page, "e2e-jaga-a")
  await quoteJt(page)
  // Hold the next /quotes answer, edit the weight while it is in flight, then release it.
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/quotes", async (route) => {
    await held
    await route.continue()
  })
  await page.getByRole("main").getByRole("button", { name: "Hitung Ulang" }).click()
  await page.getByRole("button", { name: "2 kg" }).click()
  release()
  await page.waitForTimeout(1500)
  await expect(page.getByText("Pilih ekspedisi dulu.")).toBeVisible()
  await expect(primary(page)).toHaveCount(0)
})

test("the frozen card is the only amount paid; re-selecting the old card is refused (R1 #2, R2-B)", async ({ page }) => {
  const api = await seeded(page, "e2e-jaga-b")
  await quoteJt(page)
  await parties(page)
  // The server re-prices at freeze (+Rp 2.500 on the counter due: Rp 12.500 → Rp 15.000).
  await page.route("**/api/app/quotes/freeze", async (route) => {
    const res = await route.fetch()
    const j = (await res.json()) as { data: { card: { counterDueIdr: number } } }
    j.data.card.counterDueIdr += 2500
    await route.fulfill({ response: res, json: j })
  })
  await primary(page).click()
  await expect(page.getByText(/Ongkir yang terkunci berbeda: bayar di loket Rp 15\.000/)).toBeVisible()
  await expect(page.getByText("Rp 15.000").first()).toBeVisible()
  const slug = /INV ([0-9A-Z]{7})/.exec(await page.getByText(/INV [0-9A-Z]{7} · draf/).innerText())![1]!.toLowerCase()
  // Re-select the same (pre-freeze, Rp 12.500) card: the summary must stay on the frozen Rp 15.000, and the next
  // press may only proceed with that amount on screen (the payment records the INV's frozen due).
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  await expect(page.locator("dl > div").filter({ has: page.getByRole("term").filter({ hasText: /^Bayar di loket$/ }) }).getByRole("definition")).toHaveText("Rp 15.000")
  const d = ((await (await api.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: { counter_payment_status: string } } }).data
  expect(d.shipment.counter_payment_status).toBe("unpaid")
})

test("a changed sender COD payout also stops for confirmation (R2-C)", async ({ page }) => {
  const api = await seeded(page, "e2e-jaga-c")
  await quoteJt(page, true)
  await parties(page)
  await page.route("**/api/app/quotes/freeze", async (route) => {
    const res = await route.fetch()
    const j = (await res.json()) as { data: { card: { senderCodPayableIdr: number } } }
    j.data.card.senderCodPayableIdr -= 1000
    await route.fulfill({ response: res, json: j })
  })
  await primary(page).click()
  await expect(page.getByText(/Ongkir yang terkunci berbeda/)).toBeVisible()
  const slug = /INV ([0-9A-Z]{7})/.exec(await page.getByText(/INV [0-9A-Z]{7} · draf/).innerText())![1]!.toLowerCase()
  const d = ((await (await api.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: { dispatch_state: string } } }).data
  expect(d.shipment.dispatch_state).toBe("draft")
})

// TASK-766: SPX stops picking up at the gerai's area after the quote (the outlet moves to Baleharjo, where the mock says
// so). Unpaid: the counter quotes again and SPX says why. Paid: never charged twice, the INV page changes the courier.
for (const paid of [false, true]) {
  test(`issue refused for no pickup, ${paid ? "after the payment" : "nothing collected"}`, async ({ page }) => {
    const api = await seeded(page, paid ? "e2e-jaga-jp" : "e2e-jaga-jb")
    await page.goto(`${APP}/kasir`)
    await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
    await page.getByLabel(/^Nilai barang/).fill("100000")
    await page.getByRole("radio", { name: /^SPX Express/ }).click()
    await parties(page)
    if (!paid) await page.getByRole("button", { name: "Bayar nanti" }).click()
    await page.route("**/api/app/shipments/*/dispatch", async (route) => {
      await api.post(`${APP}/api/app/settings/profile`, { headers: { origin: APP, "content-type": "application/json" }, data: { name: "Gerai Jaga", whatsapp: "081200000000", street: "Jl. Contoh No. 1", areaId: "5fc641c1f8f44b34aa4cbe15", areaLabel: "Baleharjo, Sukodono, Sragen" } })
      // The moved outlet alone would end the quote first (TASK-815, tested below): answered here as the server does when
      // only the coverage changed.
      await route.fulfill({ status: 409, json: { ok: false, error: { code: "PICKUP_UNAVAILABLE", message: "Tidak tersedia: kurir tidak menjemput di wilayah gerai. Kiriman belum diterbitkan.", field_errors: {} } } })
    })
    await primary(page).click()
    const alert = page.getByRole("alert").filter({ hasText: "Kiriman belum diterbitkan.", visible: true })
    await expect(alert).toContainText("Tidak tersedia: kurir tidak menjemput di wilayah gerai.")
    if (paid) await expect(alert).toContainText("Pembayaran sudah tercatat, jangan ditagih lagi.")
    else {
      await expect(alert).toContainText("Pilih ekspedisi lain.")
      await expect(page.locator("#kurir-spx")).toContainText("kurir tidak menjemput")
      await expect(primary(page)).toHaveCount(0)
    }
    await page.screenshot({ path: test.info().outputPath("tolak-jemput.png") })
  })
}

// TASK-815: the outlet moved to another area after the quote: no money and no resi at the old price.
test("a quote from the old pickup area is counted again before any money", async ({ page }) => {
  const api = await seeded(page, "e2e-jaga-pg")
  await quoteJt(page)
  await parties(page)
  await page.route("**/api/app/shipments/*/payment", async (route) => {
    await api.post(`${APP}/api/app/settings/profile`, { headers: { origin: APP, "content-type": "application/json" }, data: { name: "Gerai Jaga", whatsapp: "081200000000", street: "Jl. Contoh No. 1", areaId: "5fc641c1f8f44b34aa4cbe15", areaLabel: "Baleharjo, Sukodono, Sragen" } })
    await route.continue()
  })
  const paid = page.waitForResponse((r) => r.url().endsWith("/payment"))
  await primary(page).click()
  expect((await paid).status()).toBe(409)
  await expect(page.getByRole("alert").filter({ hasText: "dihitung ulang; pembayaran belum dicatat", visible: true })).toBeVisible()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toBeVisible()
})

// The payment is recorded but its answer is lost: the INV is read again, so it stays the only one and is never paid twice.
test("a lost payment answer keeps the INV locked as paid", async ({ page }) => {
  await seeded(page, "e2e-jaga-hl")
  await quoteJt(page)
  await parties(page)
  await page.getByRole("button", { name: "Tunai" }).click()
  await page.getByLabel("Uang diterima").fill("20000")
  let freezes = 0
  page.on("request", (r) => void (r.url().endsWith("/api/app/quotes/freeze") && freezes++))
  await page.route("**/api/app/shipments/*/payment", async (route) => {
    await route.fetch()
    await route.abort()
  })
  await primary(page).click()
  await expect(page.getByRole("alert").filter({ hasText: "Pembayaran sudah tercatat, jangan ditagih lagi.", visible: true })).toBeVisible()
  // Another courier: locked, no second INV. Back on the paid one: the resi, with the change to hand back.
  await page.getByRole("radio", { name: /^JNE/ }).first().click()
  await expect(primary(page)).toBeDisabled()
  expect(freezes).toBe(1)
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  await page.getByRole("button", { name: /^Terbitkan/ }).last().click()
  await expect(page.getByText("Resi terbit").first()).toBeVisible()
  await expect(page.getByText("Kembalian Rp 7.500").first()).toBeVisible()
})

// The order can exist although its answer is lost: the INV is read again, so another courier never gets a second one.
test("a lost issue answer never leads to a second INV for the same parcel", async ({ page }) => {
  await seeded(page, "e2e-jaga-ht")
  await quoteJt(page)
  await parties(page)
  await page.getByRole("button", { name: "Bayar nanti" }).click()
  let freezes = 0
  page.on("request", (r) => void (r.url().endsWith("/api/app/quotes/freeze") && freezes++))
  await page.route("**/api/app/shipments/*/dispatch", async (route) => {
    await route.fetch()
    await route.abort()
  })
  await primary(page).click()
  await expect(page.getByRole("alert").filter({ hasText: "Koneksi terputus.", visible: true })).toBeVisible()
  await page.getByRole("radio", { name: /^JNE/ }).first().click()
  await primary(page).click()
  await expect(page.getByRole("alert").filter({ hasText: /Penerbitan resi sudah berjalan di INV [0-9A-Z]{7}\. Lanjutkan di halaman kiriman\./, visible: true })).toBeVisible()
  await expect(page.getByText(/^INV [0-9A-Z]{7} · diproses/)).toBeVisible()
  // Back on its own courier the same INV shows its resi.
  await page.unroute("**/api/app/shipments/*/dispatch")
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  await primary(page).click()
  await expect(page.getByText("Resi terbit").first()).toBeVisible()
  expect(freezes).toBe(1)
})

// The area name and the WhatsApp status give way; the phone number and the postcode stay whole, inside the row.
test("a long area name never cuts the phone number or the postcode of a contact row", async ({ page }) => {
  await seeded(page, "e2e-jaga-br")
  await page.route("**/api/app/contacts/senders?q=", (r) => r.fulfill({ json: { ok: true, data: { items: [{ id: "s-contoh", true_name: "Ibu Contoh", true_phone: "08xx-xxxx-1024", subdistrict_name: "Kecamatan Contoh Yang Namanya Panjang Sekali Di Ujung Kabupaten", postal_code: "40123", wa_verified_at: null }] } } }))
  await page.goto(`${APP}/kasir`)
  const row = page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Contoh/ })
  for (const part of ["08xx-xxxx-1024", "40123"]) {
    expect(await row.getByText(part, { exact: true }).evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= e.closest("button")!.getBoundingClientRect().right), part).toBe(true)
  }
  // The space in front of the dot is really drawn.
  expect(await row.getByText("WA belum diverifikasi").evaluate((e) => (e as HTMLElement).innerText)).toBe(" · WA belum diverifikasi")
})

// The fee and the packing come from the counter settings: without them no price is shown.
test("counter settings that fail to load stop the quote until they are read", async ({ page }) => {
  await seeded(page, "e2e-jaga-bl")
  await page.route("**/api/app/pos-config", (r) => r.fulfill({ status: 503, json: { ok: false, error: { code: "UNAVAILABLE", message: "Coba lagi.", field_errors: {} } } }))
  await page.goto(`${APP}/kasir`)
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await expect(page.getByText("Biaya loket gagal dimuat.")).toBeVisible()
  await expect(page.locator("[data-pickup-chip]")).toContainText("gagal dimuat")
  await page.waitForTimeout(1000)
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveCount(0)
  await page.unroute("**/api/app/pos-config")
  await page.getByRole("button", { name: "Coba lagi" }).click()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toBeVisible()
})

test("the declaration and the pay button stay at the foot of the summary card (DEC-370)", async ({ page }) => {
  test.skip(page.viewportSize()!.width < 1024, "below 1024 px the fixed bar carries the button")
  await seeded(page, "e2e-jaga-kaki")
  await page.setViewportSize({ width: 1280, height: 620 })
  await quoteJt(page)
  await parties(page)
  const card = page.locator('section[aria-labelledby="ringkasan-judul"]')
  const tick = card.getByRole("checkbox")
  const pay = card.getByRole("button", { name: /Tandai Lunas & Cetak|Simpan & Cetak/ })
  for (const top of [0, 9999]) {
    await card.evaluate((e, y) => e.scrollTo(0, y), top)
    const box = (await card.boundingBox())!
    if (top) expect(await card.evaluate((e) => e.scrollTop)).toBeGreaterThan(20)
    // The foot fills the card down to its edge: nothing shows below it, and at the end it covers nothing above it.
    const foot = (await card.locator("[data-pay-foot]").boundingBox())!
    expect(Math.abs(foot.y + foot.height - (box.y + box.height))).toBeLessThanOrEqual(2)
    if (top) {
      const above = (await card.getByText(/^Pastikan dana sudah masuk/).boundingBox())!
      expect(above.y + above.height).toBeLessThanOrEqual(foot.y)
    }
    for (const l of [tick, pay]) {
      const b = (await l.boundingBox())!
      expect(b.y).toBeGreaterThan(box.y)
      expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height)
    }
  }
})

test("contents need three letters; a declared dangerous parcel is not asked to be harmless", async ({ page }) => {
  await seeded(page, "e2e-jaga-ip")
  await quoteJt(page)
  await parties(page)
  await page.getByLabel("Isi paket", { exact: true }).fill("HP")
  await primary(page).click()
  await expect(page.getByText("Isi paket minimal 3 huruf. Contoh: HP bekas.")).toBeVisible()
  await page.getByText("Ukuran P×L×T, Packing & Opsi Lain").click()
  await page.getByRole("checkbox", { name: /^Barang berbahaya/ }).check()
  await page.getByRole("radio", { name: /^SiCepat/ }).first().click()
  await expect(page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang", exact: true })).not.toBeChecked()
})

test("keyboard: Enter picks the only match and focus goes on to the next empty field", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "keyboard flow checked once on desktop")
  await seeded(page, "e2e-jaga-kb")
  await page.goto(`${APP}/kasir`)
  await page.getByLabel("Cari pengirim").fill("Siti")
  await expect(page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button")).toHaveCount(1)
  await expect(page.getByText("Hasil pencarian · pilih satu")).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(page.getByLabel("Cari penerima")).toBeFocused()
  await page.keyboard.type("Rina")
  await expect(page.getByText("Hasil pencarian · pilih satu")).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(page.getByLabel("Isi paket", { exact: true })).toBeFocused()
})

// TARIF-04: the other two pickup refusals of the issue are the courier's too, and say so before and after the payment.
for (const [code, message, paid] of [
  ["NO_PICKUP_SLOT", "SPX belum membuka jadwal jemput. Coba lagi nanti atau pilih ekspedisi lain. Pemilik bisa memilih Antar ke agen di Pengaturan › Ekspedisi Aktif.", false],
  ["PICKUP_PINPOINT_REQUIRED", "Penjemputan Pos Indonesia butuh titik koordinat gerai. Isi Latitude dan Longitude di Pengaturan › Profil Gerai.", true],
] as const) {
  test(`issue refused with ${code}, ${paid ? "after the payment" : "nothing collected"}`, async ({ page }) => {
    await seeded(page, paid ? "e2e-jaga-pt" : "e2e-jaga-sl")
    await quoteJt(page)
    await parties(page)
    if (!paid) await page.getByRole("button", { name: "Bayar nanti" }).click()
    await page.route("**/api/app/shipments/*/dispatch", (r) => r.fulfill({ status: 409, json: { ok: false, error: { code, message, field_errors: {} } } }))
    let quotes = 0
    page.on("request", (r) => void (r.method() === "POST" && r.url().endsWith("/api/app/quotes") && quotes++))
    await primary(page).click()
    const alert = page.getByRole("alert").filter({ hasText: message, visible: true })
    if (paid) {
      await expect(alert).toContainText("Pembayaran sudah tercatat, jangan ditagih lagi.")
      expect(quotes).toBe(0)
    } else {
      // Said once: the server text for a closed schedule already names the choice.
      expect((await alert.innerText()).match(/pilih ekspedisi lain/gi)).toHaveLength(1)
      await expect(primary(page)).toHaveCount(0)
      expect(quotes).toBe(1)
    }
  })
}

// TARIF-07: Mengantar's daily limit is spent only on a COD; the gerai's own history shows for every shipment.
test("the recipient's Mengantar score is asked for only in a COD mode", async ({ page }) => {
  await seeded(page, "e2e-jaga-sk")
  let asked = 0
  page.on("request", (r) => void (r.url().includes("/contacts/receiver-score") && asked++))
  await page.goto(`${APP}/kasir`)
  const local = page.waitForResponse((r) => r.url().includes("/contacts/risk-badge"))
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await local
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toBeVisible()
  await expect(page.getByText(/^Skor Mengantar/)).toHaveCount(0)
  expect(asked).toBe(0)
  await page.getByRole("button", { name: "COD Barang" }).click()
  await expect(page.getByText(/^Skor Mengantar/)).toBeVisible()
  expect(asked).toBe(1)
  await page.getByRole("button", { name: "Non-COD" }).click()
  await expect(page.getByText(/^Skor Mengantar/)).toHaveCount(0)
})

// The counter payment is recorded before the resi: whatever stops the resi, the message says not to charge again.
test("after the payment every refusal says the payment stands, also one that never reached the order", async ({ page }) => {
  await seeded(page, "e2e-jaga-tl")
  await quoteJt(page)
  await parties(page)
  const answers = [
    { status: 409, code: "PROVIDER_BUSY", message: "Mengantar masih memproses resi lain untuk kurir ini. Tekan lagi sebentar lagi." },
    { status: 502, code: "PICKUP_TIME_FAILED", message: "Jadwal jemput belum bisa dipesan ke Mengantar. Coba lagi." },
  ]
  let n = 0
  await page.route("**/api/app/shipments/*/dispatch", async (route) => {
    const a = answers[n++]
    if (!a) return route.continue()
    await route.fulfill({ status: a.status, json: { ok: false, error: { code: a.code, message: a.message, field_errors: {} } } })
  })
  const again = page.getByRole("button", { name: /^Terbitkan (Resi )?& Cetak$/ }).last()
  for (const [i, a] of answers.entries()) {
    await (i === 0 ? primary(page) : again).click()
    await expect(page.getByRole("alert").filter({ hasText: a.message, visible: true })).toContainText("Pembayaran sudah tercatat, jangan ditagih lagi.")
  }
  // The next press only issues: it does not record a second payment.
  await again.click()
  await expect(page.getByText("Resi terbit").first()).toBeVisible()
})

// Sol R1-1: while a press waits, the parties are locked; an edit that stales the quote supersedes the held freeze —
// its answer (even a re-priced one) never republishes the checkout; and no party, no freeze.
test("Sol R1-1: a superseded held freeze never republishes checkout; parties lock while pending; no recipient, no freeze", async ({ page }) => {
  await seeded(page, "e2e-jaga-d")
  await quoteJt(page)
  await parties(page)
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/quotes/freeze", async (route) => {
    await held
    const res = await route.fetch()
    const j = (await res.json()) as { data: { card: { counterDueIdr: number } } }
    j.data.card.counterDueIdr += 2500
    await route.fulfill({ response: res, json: j })
  })
  const frozenAnswer = page.waitForResponse((r) => r.url().endsWith("/api/app/quotes/freeze"), { timeout: 30_000 })
  await primary(page).click()
  await expect(page.locator('[aria-labelledby="pihak-recipients"]').getByRole("button", { name: "Ganti" })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Penerima baru" })).toBeDisabled()
  await page.getByRole("button", { name: "2 kg" }).click()
  release()
  // The held answer has fully arrived (and been ignored) before anything else is checked or the page changes.
  await frozenAnswer
  await expect(primary(page)).toHaveCount(0)
  await expect(page.getByText(/Ongkir yang terkunci berbeda/)).toHaveCount(0)
  await expect(page.getByText(/INV [0-9A-Z]{7} · draf/)).toHaveCount(0)
  // The superseded INV is never adopted: no INV badge on section 5 (it shows whenever an INV is frozen on screen).
  await expect(page.locator('[aria-labelledby="ringkasan-judul"]').getByText(/^INV [0-9A-Z]{7}$/)).toHaveCount(0)
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveAttribute("aria-checked", "false")
  await page.unroute("**/api/app/quotes/freeze")

  // No recipient (walk-in district check only): the primary asks for one and freezes nothing.
  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Cek ongkir tanpa penerima" }).click()
  await pickTebet(page, page.getByLabel("Kecamatan tujuan"))
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  let freezes = 0
  page.on("request", (r) => r.url().endsWith("/api/app/quotes/freeze") && freezes++)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Siti Nisa/ }).click()
  await primary(page).click()
  await expect(page.getByText("Lengkapi dulu: penerima, isi paket, pernyataan barang terlarang.")).toBeVisible()
  expect(freezes).toBe(0)
})

// Sol R1-2: a cleared or zero weight drops the selection and cancels a pending auto-quote (10–100,000 g bounds).
test("Sol R1-2: clearing the weight drops the courier and never sends the stale grams", async ({ page }) => {
  await seeded(page, "e2e-jaga-w")
  // A fake clock makes the 500 ms debounce deterministic under any host load.
  await page.clock.install()
  await page.goto(`${APP}/kasir`)
  await page.clock.runFor(400)
  await page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name: /Rina Kartika/ }).click()
  await page.clock.runFor(600)
  const radio = page.getByRole("radio", { name: /^J&T Express/ })
  await radio.click()
  const sent: number[] = []
  page.on("request", (r) => r.url().endsWith("/api/app/quotes") && r.method() === "POST" && sent.push((r.postDataJSON() as { weightGram: number }).weightGram))
  const weight = page.getByLabel("Berat paket")
  await weight.fill("")
  await expect(page.getByText("Pilih ekspedisi dulu.")).toBeVisible()
  await page.clock.runFor(1000)
  // Inside the debounce: 1500 g, 200 ms later 0 — nothing is sent, ever.
  await weight.fill("1500")
  await page.clock.runFor(200)
  await weight.fill("0")
  await page.clock.runFor(1000)
  expect(sent).toEqual([])
  // Back to the quoted 1000 g: the cached result is current again (no request), but the dropped courier stays dropped.
  await weight.fill("1000")
  await page.clock.runFor(1000)
  await expect(radio).not.toHaveAttribute("aria-disabled", "true")
  await expect(radio).toHaveAttribute("aria-checked", "false")
  expect(sent).toEqual([])
  // A new valid weight quotes once, with that weight.
  await weight.fill("1200")
  await page.clock.runFor(600)
  await expect.poll(() => sent).toEqual([1200])
})

// Sol R1-5: a manual `Cek Ongkir` inside the debounce sends ONE request (the timer re-checks when it fires), and rows
// are not actionable while a refresh loads.
test("Sol R1-5: one request for a manual quote during the debounce; rows locked while loading", async ({ page }) => {
  await seeded(page, "e2e-jaga-t")
  let quotes = 0
  page.on("request", (r) => r.url().endsWith("/api/app/quotes") && r.method() === "POST" && quotes++)
  let release!: () => void
  let held = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/quotes", async (route) => {
    await held
    await route.continue()
  })
  await page.clock.install()
  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Cek ongkir tanpa penerima" }).click()
  await page.getByLabel("Kecamatan tujuan").fill("tebet")
  await page.clock.runFor(500)
  await page.getByRole("option", { name: /^Kec\. Tebet/ }).click()
  await page.getByRole("option", { name: /Tebet Barat/ }).click()
  await page.getByRole("main").getByRole("button", { name: "Cek Ongkir" }).click()
  // The debounce timer would have fired by now: it re-checks and sends nothing more.
  await page.clock.runFor(1000)
  await expect.poll(() => quotes).toBe(1)
  await page.waitForTimeout(300)
  expect(quotes).toBe(1)
  release()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toBeVisible()
  held = new Promise<void>((r) => (release = r))
  await page.getByRole("main").getByRole("button", { name: "Hitung Ulang" }).click()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveAttribute("aria-disabled", "true")
  await page.getByRole("radio", { name: /^J&T Express/ }).click({ force: true })
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveAttribute("aria-checked", "false")
  expect(quotes).toBe(2)
  release()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).not.toHaveAttribute("aria-disabled", "true")
  await page.unroute("**/api/app/quotes")
})

// Sol R2-1: the recipient's district changes while the freeze is held — `/parties` refuses it before any payment.
test("Sol R2-1: a recipient moved to another district during the freeze is refused at /parties, never paid", async ({ page }) => {
  const api = await seeded(page, "e2e-jaga-p")
  await quoteJt(page)
  await parties(page)
  const rid = ((await (await api.get(`${APP}/api/app/contacts/recipients?q=Rina`)).json()) as { data: { items: Array<{ id: string }> } }).data.items[0]!.id
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/quotes/freeze", async (route) => {
    await held
    await route.continue()
  })
  let payments = 0
  page.on("request", (r) => /\/api\/app\/shipments\/[0-9a-z]{7}\/payment$/.test(r.url()) && payments++)
  const frozen = page.waitForResponse((r) => r.url().endsWith("/api/app/quotes/freeze"))
  await primary(page).click()
  // Another counter moves the recipient to Dago, Coblong (ORIGIN area) while this press waits.
  expect((await api.post(`${APP}/api/app/contacts/recipients/${rid}`, { headers: { origin: APP, "content-type": "application/json" }, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Dago No. 1", areaId: "5fc62f5df8f44b34aa4c0d8c", areaLabel: "Dago" } })).status()).toBe(200)
  release()
  const slug = ((await (await frozen).json()) as { data: { slug: string } }).data.slug
  await expect(page.getByText("Kecamatan penerima berbeda dengan tujuan ongkir. Cek ongkir lagi.").first()).toBeVisible()
  expect(payments).toBe(0)
  const d = ((await (await api.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: { counter_payment_status: string; dispatch_state: string } } }).data
  expect(d.shipment).toMatchObject({ counter_payment_status: "unpaid", dispatch_state: "draft" })
  await page.unroute("**/api/app/quotes/freeze")
})

// Sol R2-2 / R3: the add form saves once (a second click while the POST is held sends nothing) and the POS picks the
// contact straight from the POST answer — no second GET, the sheet closes as soon as the save lands.
test("Sol R3: a new sender is saved once and picked from the POST answer (no second GET)", async ({ page }, info) => {
  const phone = info.project.name === "phone-390"
  await seeded(page, "e2e-jaga-s")
  await page.goto(`${APP}/kasir`)
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  let posts = 0
  let gets = 0
  page.on("request", (r) => {
    const u = new URL(r.url()).pathname
    if (u === "/api/app/contacts/senders" && r.method() === "POST") posts++
    if (/^\/api\/app\/contacts\/senders\/[^/]+$/.test(u) && r.method() === "GET") gets++
  })
  await page.route("**/api/app/contacts/senders", async (route) => {
    if (route.request().method() === "POST") await held
    await route.continue()
  })
  await page.getByRole("button", { name: "Pengirim baru" }).click()
  // DEC-260 (TASK-725): on phones the form unfolds inside the card instead of a sheet.
  const sheet = phone ? page.locator("[data-inline-contact]") : page.getByRole("dialog")
  await sheet.getByLabel("Nama pengirim").fill("Pak Budi Santoso")
  await sheet.getByLabel("Nomor WhatsApp").fill("081377776666")
  await sheet.getByRole("button", { name: "Simpan" }).click()
  const saving = sheet.getByRole("button", { name: "Menyimpan…" })
  await expect(saving).toBeDisabled()
  if (phone) {
    // Phones (codex R3): `Pengirim Baru` stays on screen beside the inline form; pressing it mid-save keeps the form,
    // what was typed, and the save in flight.
    await page.getByRole("button", { name: "Pengirim baru" }).click()
    await expect(sheet.getByLabel("Nama pengirim")).toHaveValue("Pak Budi Santoso")
    await expect(saving).toBeVisible()
  }
  await saving.click({ force: true })
  await sheet.getByLabel("Nama pengirim").press("Enter")
  // A programmatic submit bypasses the disabled button; the form's own single-save guard still sends nothing.
  await sheet.locator("form").first().evaluate((f: HTMLFormElement) => f.requestSubmit())
  await page.waitForTimeout(300)
  expect(posts).toBe(1)
  release()
  await expect(sheet).toBeHidden()
  await expect(page.locator('[aria-labelledby="pihak-senders"]')).toContainText("Pak Budi Santoso")
  expect(posts).toBe(1)
  expect(gets).toBe(0)
  await page.unroute("**/api/app/contacts/senders")

  // Supervisor pre-review: a save from a sheet that was closed (Escape) answers to an old sheet — it neither closes the
  // reopened sheet nor picks its contact. Phones have no sheet to close mid-save (the inline form's Batal waits).
  if (phone) return
  await page.locator('[aria-labelledby="pihak-senders"]').getByRole("button", { name: "Ganti" }).click()
  let release2!: () => void
  const held2 = new Promise<void>((r) => (release2 = r))
  await page.route("**/api/app/contacts/senders", async (route) => {
    if (route.request().method() === "POST") await held2
    await route.continue()
  })
  await page.getByRole("button", { name: "Pengirim baru" }).click()
  await sheet.getByLabel("Nama pengirim").fill("Bu Ratna Dewi")
  await sheet.getByLabel("Nomor WhatsApp").fill("081322223333")
  const posted = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/app/contacts/senders" && r.request().method() === "POST")
  await sheet.getByRole("button", { name: "Simpan" }).click()
  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()
  await page.getByRole("button", { name: "Pengirim baru" }).click()
  await expect(sheet).toBeVisible()
  release2()
  await posted
  await page.waitForTimeout(500)
  await expect(sheet).toBeVisible()
  await expect(sheet.getByLabel("Nama pengirim")).toHaveValue("")
  await expect(page.locator('[aria-labelledby="pihak-senders"]')).not.toContainText("Bu Ratna Dewi")
  await page.unroute("**/api/app/contacts/senders")
})

// Sol R3: verifying the SAME sender's WhatsApp while a Non-COD checkout is pending updates the card and does not
// supersede the press: the shipment is issued.
test("Sol R3: WA verification of the same sender never cancels a pending Non-COD checkout", async ({ page }) => {
  const api = await seeded(page, "e2e-jaga-v")
  await api.post(`${APP}/api/app/contacts/senders`, { headers: { origin: APP, "content-type": "application/json" }, data: { name: "Ibu Wulan Sari", phone: "081355554444" } })
  await quoteJt(page)
  await page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name: /Ibu Wulan Sari/ }).click()
  await page.getByLabel("Isi paket", { exact: true }).fill("Pakaian")
  await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/quotes/freeze", async (route) => {
    await held
    await route.continue()
  })
  await primary(page).click()
  await page.getByRole("button", { name: "Pengirim sudah menerima" }).click()
  await expect(page.getByText("WhatsApp terverifikasi di loket")).toBeVisible()
  release()
  await expect(page.getByText("Resi terbit").first()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/Resi JT\d{10}/)).toBeVisible()
  await page.unroute("**/api/app/quotes/freeze")
})

