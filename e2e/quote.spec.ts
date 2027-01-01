import type { Locator } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail, sideways, pickTebet } from "./helpers"

// TASK-303 + DEC-237 + DEC-251A + TASK-743: Cek Ongkir auto-quotes → cheapest-first courier table (Non-COD and COD
// Barang) → a row's "Buat Kiriman" prefills Kiriman Satuan with the same request and service.
test("Cek Ongkir: Non-COD, COD Barang, buat kiriman dari hasil", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-kuota")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kuota", password: "kuota-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `q${Date.now().toString(36)}`, name: "Gerai Kuota", connect: true } })).status()).toBe(201)

  // Service fee on (Sol delta B-4): offered for Non-COD, never sent for COD Barang.
  expect((await api.post(`${APP}/api/app/settings/packing`, { headers: h, data: { items: [{ name: "Plastik", priceIdr: 1000, active: true }], serviceFeeEnabled: true, serviceFeeIdr: 2000 } })).status()).toBe(200)

  await page.goto(`${APP}/kasir/cek-cepat`)
  await expect(page.getByRole("heading", { name: "Cek Ongkir", exact: true })).toBeVisible()
  // TASK-743: the goods value stays in view (it decides Anteraja, Pos, SPX); packing and the counter fee are folded away.
  await expect(page.getByLabel("Nilai barang", { exact: true })).toBeVisible()
  await expect(page.getByText("Biaya layanan loket Rp 2.000")).toBeHidden()
  // DEC-251A: no `Cek Ongkir` press — the quote runs itself once the district and weight are set.
  let quotes = 0
  page.on("request", (r) => r.url().endsWith("/api/app/quotes") && r.method() === "POST" && quotes++)
  await pickTebet(page, page.getByLabel("Kecamatan tujuan"))
  const list = page.getByRole("list", { name: "Daftar ekspedisi" })
  await expect(list.locator("#kurir-JT")).toContainText("J&T Express")
  // TASK-743: a Non-COD price is what the customer pays at the counter (J&T Rp 12.500 + counter fee Rp 2.000).
  await expect(list.getByText("Rp 14.500")).toBeVisible()
  await expect(page.getByText("Harga sudah termasuk biaya layanan loket Rp 2.000.")).toBeVisible()
  await expect(list.getByText("Termurah").first()).toBeVisible()
  // Cheapest first among the available rows; switching tabs or the margin view costs no request.
  const prices = await list.getByRole("listitem").evaluateAll((rows) => rows.filter((r) => !/(minimal|maksimal) Rp/.test(r.textContent ?? "")).map((r) => /Rp ([\d.]+)/.exec(r.textContent ?? "")?.[1]).filter(Boolean).map((v) => Number(v!.replace(/\./g, ""))))
  expect(prices.length).toBeGreaterThan(3)
  expect(prices).toEqual([...prices].sort((a, b) => a - b))
  // DEC-372: every price stands on the marker; cheap or not is said by the label.
  await expect(list.locator("[data-price].gx-stabilo")).toHaveCount(await list.locator("[data-price]").count())
  expect(quotes).toBe(1)
  // PRICE-05: a half-filled size drops the rates and waits; clearing it makes the earlier rates valid without a request.
  await page.getByText("Ukuran P×L×T, Packing & Opsi Lain").click()
  await page.getByLabel("Panjang", { exact: true }).fill("40")
  await expect(page.getByText(/ukuran \(P, L dan T, atau kosongkan\)/)).toBeVisible()
  await expect(list.locator("#kurir-JT").getByRole("button", { name: /^Buat Kiriman/ })).toHaveCount(0)
  await page.waitForTimeout(1200)
  expect(quotes).toBe(1)
  await page.screenshot({ path: test.info().outputPath("ukuran-setengah.png"), fullPage: true })
  await page.getByLabel("Panjang", { exact: true }).fill("")
  await expect(list.locator("#kurir-JT").getByRole("button", { name: /^Buat Kiriman/ })).toBeVisible()
  expect(quotes).toBe(1)
  await page.getByText("Ukuran P×L×T, Packing & Opsi Lain").click()
  await page.getByRole("button", { name: /^Kargo ≥ 5 kg/ }).click()
  await page.getByRole("button", { name: /^Reguler/ }).click()
  await page.getByRole("button", { name: /Lihat modal & margin|Sembunyikan modal/ }).click()
  await page.waitForTimeout(800)
  expect(quotes).toBe(1)

  // Non-COD handoff keeps packing and the counter-fee choice (Sol R1 #6): pick packing, turn the fee off.
  // DEC-260: a short packing catalogue is chips with the price on the chip.
  await page.getByText("Ukuran P×L×T, Packing & Opsi Lain").click()
  await page.getByRole("group", { name: "Packing (opsional)" }).getByRole("button", { name: /Plastik/ }).click()
  await page.getByRole("checkbox", { name: /Biaya layanan loket/ }).uncheck()
  // Two debounced requotes follow these two edits; under a full parallel e2e run they can take longer than 5 s.
  await expect(page.getByText(/Data paket berubah/)).toHaveCount(0, { timeout: 15_000 })
  await page.locator("#kurir-JT").getByRole("button", { name: /^Buat Kiriman J&T Express/ }).click()
  await expect(page).toHaveURL(/\/kasir\?.*packing=Plastik/)
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByRole("checkbox", { name: /Biaya layanan loket/ })).not.toBeChecked()
  // Plastik Rp 1.000 + J&T Rp 12.500, no counter fee.
  await expect(page.getByText("Rp 13.500").first()).toBeVisible()
  // The handoff opens the walk-in district mode in card 2 (no recipient yet) with Tebet Barat.
  await expect(page.locator("[data-area-only]")).toBeVisible()
  // Editing the form drops the selection (Sol R1 #1); the auto re-quote never re-selects the handed-off service.
  await page.getByRole("button", { name: "2 kg" }).click()
  await expect(page.getByText("Pilih ekspedisi dulu.")).toBeVisible()
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveAttribute("aria-checked", "false")
  // The re-quote settles (generous under host load).
  await expect(page.getByText(/Data paket berubah/)).toHaveCount(0, { timeout: 20_000 })
  await expect(page.getByText("Pilih ekspedisi dulu.")).toBeVisible()
  await page.goto(`${APP}/kasir/cek-cepat`)
  await pickTebet(page, page.getByLabel("Kecamatan tujuan"))

  await expect(list.locator("#kurir-JT")).toContainText("Rp 14.500")
  await page.getByRole("button", { name: "COD Barang" }).click()
  // TASK-743: until the COD price is typed the Non-COD rows stay as quoted (never `Rp 0` under the new kind).
  await expect(page.getByText(/Data paket berubah/)).toBeVisible()
  await expect(list.locator("#kurir-JT")).toContainText("Rp 14.500")
  await expect(list.getByText(/^Rp 0$/)).toHaveCount(0)
  // COD Barang never carries the counter fee (the option leaves the form).
  await expect(page.getByRole("checkbox", { name: /Biaya layanan loket/ })).toHaveCount(0)
  await page.getByLabel("Harga barang (COD)").fill("150000")
  await expect(list.getByText("Rp 168.097").first()).toBeVisible()

  // DEC-237: the result prefills Kiriman Satuan (no INV until the POS primary); the chosen service stays selected.
  await page.locator("#kurir-JT").getByRole("button", { name: /^Buat Kiriman J&T Express/ }).click()
  await expect(page).toHaveURL(/\/kasir\?/)
  await expect(page.getByRole("radio", { name: /^J&T Express/ })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByLabel("Harga barang (COD)")).toHaveValue("150.000")
})

// PRICE-03, PRICE-05, FACTS-01, FACTS-17: the size on Kiriman Satuan, the billed weight, and the goods-value notices.
test("Kiriman Satuan: ukuran setengah terisi, berat ditagih, dan catatan nilai barang", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-ukuran")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Ukuran", password: "ukuran-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `u${Date.now().toString(36)}`, name: "Gerai Ukuran", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir`)
  // WORDS-04: no QRIS image yet, so the pairing dialog quotes what the display will say.
  await page.getByRole("button", { name: /^Layar Pelanggan/ }).click()
  await expect(page.getByRole("dialog", { name: "Layar Pelanggan" })).toContainText("“Pindai kode QRIS gerai di meja kasir”")
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Cek ongkir tanpa penerima" }).click()
  await pickTebet(page, page.getByLabel("Kecamatan tujuan"))
  const jt = page.getByRole("radio", { name: /^J&T Express/ })
  const note = page.locator("[data-goods-value-note]")
  await jt.click()
  await expect(note).toHaveText("Nilai barang belum diisi. Penggantian bila hilang bisa ditolak atau tidak sesuai.")

  await page.getByText("Ukuran P×L×T, Packing & Opsi Lain").click()
  await page.getByLabel("Panjang", { exact: true }).fill("30")
  await expect(jt).toHaveAttribute("aria-checked", "false")
  await expect(note).toHaveCount(0)
  await page.getByLabel("Lebar", { exact: true }).fill("20")
  await page.getByLabel("Tinggi", { exact: true }).fill("14,5")
  await page.getByLabel("Berat paket").fill("1200")
  await expect(page.locator("#kurir-JT-info")).toContainText("tagih 2 kg", { timeout: 15_000 })
  await expect(page.getByText(/Data paket berubah/)).toHaveCount(0, { timeout: 15_000 })
  await jt.click()
  await expect(page.getByText(/ke Tebet Barat/)).toBeVisible()
  await expect(page.getByText(/Berat tagih 2 kg/)).toBeVisible()
  await page.screenshot({ path: test.info().outputPath("berat-ditagih.png"), fullPage: true })

  await page.getByLabel("Nilai barang", { exact: true }).fill("750000")
  await expect(page.getByText(/tawarkan asuransi/i)).toHaveCount(0)
  await expect(page.getByText(/Data paket berubah/)).toHaveCount(0, { timeout: 15_000 })
  await jt.click()
  await expect(jt).toHaveAttribute("aria-checked", "true")
  await expect(note).toHaveCount(0)

  await page.getByRole("button", { name: "COD Ongkir" }).click()
  await expect(note).toHaveCount(1)
  await expect(note).toContainText("Nilai barang tidak tercatat di Mengantar untuk COD Ongkir.")
  await page.screenshot({ path: test.info().outputPath("cod-ongkir.png"), fullPage: true })
  await page.getByRole("button", { name: "COD Barang" }).click()
  await expect(note).toHaveCount(0)
  expect(await sideways(page)).toBe(0)
})

// TASK-744: a Lion parcel of at most 300 g is priced at Lion Minipack and the row says so, with the weight limit.
test("Cek Ongkir: Lion Minipack for a 250 g parcel", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-mini")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Mini", password: "mini-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `m${Date.now().toString(36)}`, name: "Gerai Mini", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir/cek-cepat`)
  await page.getByLabel("Berat paket").fill("250")
  await pickTebet(page, page.getByLabel("Kecamatan tujuan"))
  const list = page.getByRole("list", { name: "Daftar ekspedisi" })
  const lion = list.locator("#kurir-lion")
  await expect(lion).toContainText("Rp 8.000")
  await expect(lion).toContainText("Minipack")
  await expect(lion).toContainText("Maks. 0,3 kg, lebih berat dibatalkan Lion")
  await expect(list.locator("#kurir-JT")).not.toContainText("Minipack")
  await page.screenshot({ path: test.info().outputPath("minipack.png"), fullPage: true })
  // The answered request stands in the address: a reload keeps the destination, the weight and the rates.
  await expect(page).toHaveURL(/berat=250/)
  await page.reload()
  await expect(page.getByLabel("Berat paket")).toHaveValue("250")
  await expect(lion).toContainText("Rp 8.000")
})

// TASK-766: SPX does not pick up at this gerai's area (the mock answers so for Baleharjo, Sragen). It is not sold, the
// open INV that uses it says why, and the owner's own `Antar ke agen` brings it back.
test("courier without pickup at the gerai's area: tidak tersedia, unless the gerai chose Antar ke agen", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-jemput")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const post = (path: string, data: unknown) => api.post(`${APP}/api/app${path}`, { headers: h, data })
  const { otpId } = ((await (await post("/auth/signup/request", { email, turnstileToken: "ok" })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await post("/auth/signup/verify", { otpId, code: (await lastMail(request, email, "signup_otp")).code })).json()) as { data: { ticket: string } }).data
  await post("/auth/signup/complete", { ticket, name: "Bu Contoh", password: "jemput-e2e-kuat-1" })
  expect((await post("/dev/seed-tenant", { slug: `j${Date.now().toString(36)}`, name: "Gerai Contoh", connect: true })).status()).toBe(201)
  const tebet = "5fc64714f8f44b34aa4cdd60"
  const inv = ((await (await post("/quotes/freeze", { destinationAreaId: tebet, weightGram: 1000, mode: "none", serviceCode: "spx", declaredValueIdr: 100_000 })).json()) as { data: { slug: string } }).data.slug
  expect((await post("/settings/profile", { name: "Gerai Contoh", whatsapp: "081200000000", street: "Jl. Contoh No. 1", areaId: "5fc641c1f8f44b34aa4cbe15", areaLabel: "Baleharjo, Sukodono, Sragen" })).status()).toBe(200)

  const quote = async () => {
    await page.goto(`${APP}/kasir/cek-cepat`)
    await page.getByLabel("Nilai barang", { exact: true }).fill("100000")
    await pickTebet(page, page.getByLabel("Kecamatan tujuan"))
    await expect(page.locator("#kurir-JT")).toContainText("Rp 12.500")
    return page.locator("#kurir-spx")
  }
  const reason = "Tidak tersedia: kurir tidak menjemput di wilayah gerai."
  let spx = await quote()
  await expect(spx).toContainText(reason)
  await expect(spx.getByRole("button")).toHaveCount(0)
  await expect(spx).not.toContainText("Rp ")
  await page.screenshot({ path: test.info().outputPath("tidak-dijemput.png"), fullPage: true })
  expect(await sideways(page)).toBe(0)

  await page.goto(`${APP}/kiriman/${inv}`)
  await page.getByRole("button", { name: "Hitung Ulang Ongkir" }).click()
  const card = page.getByRole("region", { name: "Hitung ulang ongkir" })
  await expect(card).toContainText("SPX Express · dipakai sekarang")
  await expect(card).toContainText(reason)
  await expect(card.getByRole("button", { name: "Pakai SPX Express" })).toHaveCount(0)
  await expect(card.getByRole("button", { name: "Pakai J&T Express" })).toBeVisible()
  await card.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath("hitung-ulang.png"), fullPage: true })

  await page.goto(`${APP}/pengaturan/ekspedisi`)
  // `force`: the radio's own enlarged hit area covers its label, so the tap lands on the radio.
  await page.getByRole("radiogroup", { name: "Penjemputan SPX Express" }).getByText("Antar ke agen").click({ force: true })
  await expect(page.getByText("SPX Express: antar ke agen")).toBeVisible()
  spx = await quote()
  await expect(spx).toContainText("Rp 11.800")
  await expect(spx).toContainText("Antar ke agen")
  await page.screenshot({ path: test.info().outputPath("antar-ke-agen.png"), fullPage: true })
})

// TASK-716: the area search is a shadcn Combobox (Base UI) — combobox/listbox/option semantics, keyboard pick, and Esc
// closes the list without rewriting what the operator typed.
test("area search: combobox semantics, ↓ + Enter picks, Esc keeps the typed text", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-combo")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Combo", password: "combo-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `c${Date.now().toString(36)}`, name: "Gerai Combo", connect: true } })).status()).toBe(201)

  await page.goto(`${APP}/kasir/cek-cepat`)
  // By label: while the kelurahan list is open the rest of the page is hidden from the accessibility tree.
  const input = page.getByLabel("Kecamatan tujuan")
  const list = page.getByRole("listbox", { name: "Hasil pencarian kecamatan" })
  const kel = page.getByRole("combobox", { name: "Kelurahan / desa" })
  const kels = page.getByRole("listbox", { name: /^Kelurahan di Kec\./ })
  await expect(kel).toHaveCount(0)
  await input.fill("tebet")
  await expect(list.getByRole("option").first()).toBeVisible()
  await expect(input).toHaveAttribute("aria-expanded", "true")
  await page.keyboard.press("Escape")
  await expect(list).toBeHidden()
  await expect(input).toHaveValue("tebet")
  await page.keyboard.press("ArrowDown")
  await expect(list).toBeVisible()
  await expect(list.getByRole("option", { name: /^Kec\. Tebet/ })).toHaveAttribute("data-highlighted", "")
  // DEC-369: Enter takes the kecamatan, its kelurahan open by themselves, ↓ + Enter takes one, the kode pos is there.
  await page.keyboard.press("Enter")
  await expect(input).toHaveValue("Kec. Tebet, Jakarta Selatan")
  await expect(kel).toBeFocused()
  // Nothing is highlighted by itself: a second Enter must not pick a kelurahan nobody looked at.
  await expect(kels.getByRole("option", { name: /Tebet Barat/ })).toBeVisible()
  await expect(kels.locator("[data-highlighted]")).toHaveCount(0)
  await page.keyboard.press("ArrowDown")
  await expect(kels.getByRole("option", { name: /Tebet Barat/ })).toHaveAttribute("data-highlighted", "")
  await page.keyboard.press("Enter")
  await expect(kel).toHaveValue("Tebet Barat")
  await expect(page.getByText("Kode pos 12810")).toBeVisible()
  // Side by side the two columns stand level: Kecamatan with Jenis kiriman, Kelurahan with Berat paket.
  if (page.viewportSize()!.width >= 1280) {
    const y = async (l: Locator) => Math.round((await l.boundingBox())!.y)
    const kind = page.getByRole("button", { name: "Non-COD" })
    expect(Math.abs((await y(input)) - (await y(kind)))).toBeLessThanOrEqual(1)
    expect(Math.abs((await y(kel)) - (await y(page.getByLabel("Berat paket"))))).toBeLessThanOrEqual(1)
  }
  // Namesakes are one row each, told apart by their kabupaten; a new kecamatan drops the old kelurahan.
  await input.fill("sukodono")
  await expect(kel).toHaveCount(0)
  await expect(list.getByRole("option")).toHaveText([/Kec\. Sukodono.*Sidoarjo/, /Kec\. Sukodono.*Sragen/])
  await list.getByRole("option", { name: /Sidoarjo/ }).click()
  await expect(kels.getByRole("option")).toHaveCount(2)
  await kels.getByRole("option", { name: /Bangsri/ }).click()
  await expect(page.getByText("Kode pos 61258")).toBeVisible()
  // A kode pos means its kelurahan: one press fills both fields.
  await input.fill("61216")
  await list.getByRole("option", { name: /Panjunan, Kec\. Sukodono/ }).click()
  await expect(kel).toHaveValue("Panjunan")
  await expect(page.getByText("Kode pos 61216")).toBeVisible()
  // Results that land after the operator tabbed away must not open under the field they left (R1 review).
  await input.fill("gubeng")
  await page.keyboard.press("Tab")
  await page.waitForTimeout(1500)
  await expect(list).toBeHidden()
  await expect(input).toHaveAttribute("aria-expanded", "false")
  // Same for Escape pressed before the results arrive: focus stays, the typed text stays, the list stays closed.
  await input.fill("airlangga")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(1500)
  await expect(list).toBeHidden()
  await expect(input).toHaveValue("airlangga")
})

// TARIF-04 (spec 04 §1): a card names its pickup when that is not today, or when the same-day cut-off has passed.
test("Cek Ongkir: jemput pada hari lain dan lewat batas jemput disebut di kartu", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-jemput")
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await context.request.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await context.request.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await context.request.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Jemput", password: "jemput-e2e-kuat-1" } })
  expect((await context.request.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `j${Date.now().toString(36)}`, name: "Gerai Jemput", connect: true } })).status()).toBe(201)
  await page.clock.setFixedTime(new Date("2026-12-05T10:00:00Z")) // Saturday 17:00 WIB
  await page.route("**/api/app/quotes", async (route) => {
    const res = await route.fetch()
    const j = (await res.json()) as { data: { cards: Array<{ serviceCode: string; nextPickupAt: number | null }> } }
    for (const c of j.data.cards) c.nextPickupAt = c.serviceCode === "JNE" ? Date.UTC(2026, 11, 7, 3) : c.serviceCode === "JT" ? Date.UTC(2026, 11, 5, 11) : null
    await route.fulfill({ response: res, json: j })
  })
  await page.goto(`${APP}/kasir/cek-cepat`)
  await pickTebet(page, page.getByLabel("Kecamatan tujuan"))
  const list = page.getByRole("list", { name: "Daftar ekspedisi" })
  await expect(list.locator("#kurir-JNE")).toContainText("jemput Sen, 7 Des 10.00 WIB")
  // 17.00 WIB, past J&T's 12.00 cut-off, with a slot still today.
  await expect(list.locator("#kurir-JT")).toContainText("lewat batas 12.00 WIB, mungkin tidak dijemput hari ini")
  expect(await sideways(page)).toBe(0)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/cek-ongkir-jemput-${info.project.name}.png`, fullPage: true })
})
