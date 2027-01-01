import { expect, test } from "./fixtures"
import { createHmac } from "node:crypto"
import type { APIRequestContext, Page } from "@playwright/test"
import { APP, OWNER, isPhone, lastMail, opsToken, uniqueEmail, sideways } from "./helpers"

// Console figures the Super Admin acts on: Tarif › Permintaan (why a discount differs, one request, resend), Direktori
// filters and volume, and Detail Gerai. Discount rows are stubbed (the local mock always serves the asked discount);
// the counting itself is proven in apps/worker/test/pricing and test/admin.

function totp(secretB32: string, at: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const c of secretB32) bits += alphabet.indexOf(c).toString(2).padStart(5, "0")
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const mac = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(counter).digest()
  const off = mac[mac.length - 1]! & 15
  return String((mac.readUInt32BE(off) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}

async function signIn(page: Page, request: APIRequestContext): Promise<string> {
  const email = uniqueEmail("e2e-konsol")
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await request.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { code } = await lastMail(request, email, "signup_otp")
  const { ticket } = ((await (await request.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code } })).json()) as { data: { ticket: string } }).data
  await request.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Admin Konsol", password: "admin-e2e-kuat-3" } })
  const boot = await request.post(`${OWNER}/internal/ops/bootstrap-admin`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: { email } })
  expect(boot.status()).toBe(201)
  await page.goto(`${OWNER}/masuk`)
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Kata sandi").fill("admin-e2e-kuat-3")
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(page.getByRole("heading", { name: "Aktifkan TOTP" })).toBeVisible()
  const secret = (await page.locator("span.font-mono").textContent())!.trim()
  await page.getByLabel("Kode TOTP").fill(totp(secret, Date.now()))
  await page.getByRole("button", { name: "Verifikasi" }).click()
  await page.getByRole("button", { name: "Saya Sudah Menyimpan, Lanjut ke Konsol" }).click()
  await expect(page.getByRole("heading", { name: "Ringkasan" }).first()).toBeVisible()
  return secret
}

const AT = Date.UTC(2026, 11, 20, 3)
const row = (o: Record<string, unknown>) => ({
  tenant_id: "t-a", tenant_name: "Gerai Contoh A", slug: "contoh-a", seller_id: "SELLER-CONTOH-A", service_code: "JNE", service_class: "regular", display_name: "JNE Reguler", courier_code: "JNE",
  assigned_bps: 2500, observed_bps: 2000, extra_promo_bps: 0, verification_state: "selisih", cause: "lebih_rendah", observed_at: AT, requested_at: AT, request_sent_at: null, onboarding_state: "connected", ...o,
})
const ROWS = [
  row({}),
  row({ service_code: "JT", display_name: "J&T Express", courier_code: "JT", observed_bps: 3100, cause: "lebih_tinggi" }),
  row({ service_code: "lion", display_name: "Lion Parcel", courier_code: "lion", observed_bps: null, observed_at: null, verification_state: "belum_diterapkan", cause: "belum_terbaca" }),
  row({ tenant_id: "t-b", tenant_name: "Gerai Contoh B", slug: "contoh-b", seller_id: "SELLER-CONTOH-B" }),
  row({ tenant_id: "t-c", tenant_name: "Gerai Contoh C", slug: "contoh-c", seller_id: null, observed_bps: null, observed_at: null, cause: "belum_terhubung", onboarding_state: "registration_pending" }),
  row({ tenant_id: "t-b", tenant_name: "Gerai Contoh B", slug: "contoh-b", service_code: "spx", display_name: "SPX Express", courier_code: "spx", observed_bps: 3000, cause: "promo_ekstra" }),
  row({ tenant_id: "t-b", tenant_name: "Gerai Contoh B", slug: "contoh-b", service_code: "SiCepat", display_name: "SiCepat Reguler", courier_code: "SiCepat", request_sent_at: AT }),
]
const COUNTS = { lebih_rendah: 3, belum_terbaca: 1, lebih_tinggi: 1, belum_terhubung: 1, tidak_dilayani: 0, promo_ekstra: 1, akun_sendiri: 0, menunggu_cek: 0 }
const noSideScroll = async (page: Page) => expect(await sideways(page)).toBeLessThanOrEqual(0)

test("Permintaan: tiles open their list, one message, clipboard refused, TOTP step-up keeps the rows, resend", async ({ page, request }, info) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  const secret = await signIn(page, request)
  const posts: Array<{ keys: Array<{ tenantId: string; serviceCode: string }>; resend: boolean; reason: string }> = []
  await page.route("**/api/owner/tarif/permintaan", (r) => r.fulfill({ json: { ok: true, data: { items: ROWS, total: 9, counts: COUNTS, work: 6 } } }))
  await page.route("**/api/owner/tarif/permintaan/tandai", (r) => {
    posts.push(r.request().postDataJSON() as (typeof posts)[number])
    // The first try needs a fresh TOTP, as after 15 minutes.
    if (posts.length === 1) return r.fulfill({ status: 403, json: { ok: false, error: { code: "TOTP_RECENT_REQUIRED", message: "Masukkan kode TOTP lagi." } } })
    return r.fulfill({ json: { ok: true, data: { marked: posts.at(-1)!.keys.length, skipped: 0 } } })
  })

  await page.goto(`${OWNER}/tarif?tab=permintaan`)
  const list = page.getByRole("list", { name: "Perlu ditindaklanjuti" })
  await expect(list.getByText("Gerai Contoh A")).toBeVisible()
  await expect(page.getByText("Menampilkan 7 dari 9")).toBeVisible()
  // Collapsed groups; inside: the badge and the read date.
  await expect(page.getByText("Lebih rendah 5 poin")).toHaveCount(0)
  await list.getByRole("button", { name: /Gerai Contoh A/ }).click()
  const detail = page.getByRole("list", { name: "Rincian Gerai Contoh A" })
  await expect(detail.getByText("Lebih rendah 5 poin")).toBeVisible()
  await expect(detail.getByText("Lebih tinggi 6 poin")).toBeVisible()
  await expect(detail.getByText("Belum pernah terbaca")).toBeVisible()
  await expect(detail.getByText(/Dibaca 20 Des 2026/).first()).toBeVisible()
  await expect(list.getByRole("button", { name: "Verifikasi Ulang" })).toBeVisible()
  await expect(list.getByRole("link", { name: "Atur Diskon" })).toBeVisible()
  const targets = [list.getByRole("button", { name: /Gerai Contoh A/ }), page.getByRole("button", { name: "Per layanan" }), list.getByRole("button", { name: "Verifikasi Ulang" }), list.getByRole("link", { name: "Atur Diskon" })]
  if (isPhone(info)) for (const b of targets) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("permintaan-gerai.png"), fullPage: true })
  await page.getByRole("button", { name: "Per layanan" }).click()
  await expect(page).toHaveURL(/tampil=layanan/)
  await expect(list.getByRole("button", { name: /JNE Reguler/ })).toContainText("3 gerai · diminta 25%, terbaca 20%, 1 belum terbaca")
  await page.getByRole("button", { name: "Per gerai" }).click()

  // A tile opens exactly its own rows.
  await page.getByRole("link", { name: /Gerai belum terhubung/ }).click()
  await expect(page).toHaveURL(/sebab=belum_terhubung/)
  const offline = page.getByRole("list", { name: "Gerai belum terhubung" })
  await expect(offline.getByRole("button", { name: /Gerai Contoh/ })).toHaveCount(1)
  await page.goto(`${OWNER}/tarif?tab=permintaan&sebab=akun_sendiri`)
  await expect(page.getByText("Tidak ada diskon di kelompok ini.")).toBeVisible()

  // The message: only the lower, unsent rows.
  await page.goto(`${OWNER}/tarif?tab=permintaan`)
  await page.getByRole("button", { name: "Siapkan Permintaan" }).click()
  const box = page.getByLabel("Isi permintaan untuk Mengantar")
  await expect(box).toHaveValue(
    "Mohon sesuaikan diskon seller berikut (partner GeraiExpress)\n\nSeller ID SELLER-CONTOH-A · Gerai Contoh A\nJNE Reguler: terbaca 20%, mohon menjadi 25%\n\nSeller ID SELLER-CONTOH-B · Gerai Contoh B\nJNE Reguler: terbaca 20%, mohon menjadi 25%",
  )
  await expect(page.getByText("2 baris tidak disertakan: 1 belum terbaca, 1 belum terhubung")).toBeVisible()
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } }))
  await page.getByRole("button", { name: "Salin", exact: true }).click()
  await expect(page.getByText("Tidak bisa menyalin otomatis. Blok teks lalu salin.")).toBeVisible()
  expect(await box.evaluate((e) => { const t = e as HTMLTextAreaElement; return t.selectionEnd - t.selectionStart === t.value.length })).toBe(true)
  await page.screenshot({ path: info.outputPath("permintaan-panel.png"), fullPage: true })

  // Pick the higher row too, then the TOTP step-up: the same three rows and the reason are back, nothing was sent.
  await list.getByRole("button", { name: /Gerai Contoh A/ }).click()
  await page.getByRole("checkbox", { name: "Pilih semua di Gerai Contoh A" }).click()
  await expect(box).toHaveValue(/J&T Express: terbaca 31%, mohon menjadi 25%/)
  await page.getByRole("button", { name: "Tandai Sudah Dikirim" }).click()
  await page.getByRole("dialog").getByLabel(/Alasan/).fill("dikirim lewat email ke Mengantar")
  await page.getByRole("dialog").getByRole("button", { name: "Tandai sekarang" }).click()
  await expect(page).toHaveURL(`${OWNER}/totp?mode=required`)
  // Only IDs and the reason wait in this tab.
  expect(await page.evaluate(() => JSON.stringify({ ...window.sessionStorage }))).not.toMatch(/Gerai Contoh|SELLER-/)
  await page.getByLabel("Kode TOTP").fill(totp(secret, Date.now() + 30_000))
  await page.getByRole("button", { name: "Verifikasi" }).click()
  await expect(page).toHaveURL(/\/tarif\?tab=permintaan/)
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByLabel(/Alasan/)).toHaveValue("dikirim lewat email ke Mengantar")
  await expect(dialog.getByText("belum dijalankan")).toBeVisible()
  expect(posts).toHaveLength(1)
  await dialog.getByRole("button", { name: "Tandai sekarang" }).click()
  await expect(page.getByText("2 diskon ditandai sudah dikirim.")).toBeVisible()
  expect(posts[1]).toMatchObject({ keys: [{ tenantId: "t-a", serviceCode: "JNE" }, { tenantId: "t-a", serviceCode: "JT" }], resend: false })
  // The panel is gone with the button that was pressed: the focus is back on the one that opened it.
  await expect(page.getByRole("button", { name: "Siapkan Permintaan" })).toBeFocused()

  // Sent, still open: only here can it be sent again.
  await page.getByRole("button", { name: /Sudah dikirim, belum berubah/ }).click()
  await page.getByRole("list", { name: "Sudah dikirim, belum berubah" }).getByRole("button", { name: /Gerai Contoh B/ }).click()
  await expect(page.getByText(/Dikirim 20 Des 2026/)).toBeVisible()
  await page.getByRole("button", { name: "Kirim lagi" }).click()
  await expect(box).toHaveValue(/SiCepat Reguler: terbaca 20%/)
  await page.getByRole("button", { name: "Tandai Sudah Dikirim" }).click()
  await page.getByRole("dialog").getByLabel(/Alasan/).fill("belum berubah sejak kemarin")
  await page.getByRole("dialog").getByRole("button", { name: "Tandai sekarang" }).click()
  await expect.poll(() => posts.length).toBe(3)
  expect(posts[2]).toMatchObject({ keys: [{ tenantId: "t-b", serviceCode: "SiCepat" }], resend: true })
  expect(errors).toEqual([])
})

test("Permintaan: the message follows the search, opens in view, and a kept one never speaks for other rows", async ({ page, request }) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await signIn(page, request)
  // Enough gerai to scroll the list away from the tiles.
  let items = [...ROWS, ...Array.from({ length: 14 }, (_, i) => row({ tenant_id: `t-${i}`, tenant_name: `Gerai Uji ${i}`, slug: `uji-${i}`, seller_id: `SELLER-UJI-${i}` }))]
  let posts = 0
  await page.route("**/api/owner/tarif/permintaan", (r) => r.fulfill({ json: { ok: true, data: { items, total: items.length, counts: { ...COUNTS, lebih_rendah: 17 }, work: 20 } } }))
  await page.route("**/api/owner/tarif/permintaan/tandai", (r) => {
    posts++
    return r.fulfill({ status: 403, json: { ok: false, error: { code: "TOTP_RECENT_REQUIRED", message: "Masukkan kode TOTP lagi." } } })
  })
  const list = page.getByRole("list", { name: "Perlu ditindaklanjuti" })
  const opener = page.getByRole("button", { name: /^Siapkan Permintaan/ })
  const box = page.getByLabel("Isi permintaan untuk Mengantar")
  const dialog = page.getByRole("dialog")
  await page.goto(`${OWNER}/tarif?tab=permintaan`)

  await page.getByLabel("Cari permintaan").fill("contoh-b")
  await expect(list.getByRole("button", { name: /Gerai/ })).toHaveCount(1)
  await opener.click()
  await expect(box).toHaveValue("Mohon sesuaikan diskon seller berikut (partner GeraiExpress)\n\nSeller ID SELLER-CONTOH-B · Gerai Contoh B\nJNE Reguler: terbaca 20%, mohon menjadi 25%")
  await page.getByRole("button", { name: "Tutup", exact: true }).click()
  await expect(box).toHaveCount(0)
  await expect(opener).toBeFocused()
  // The words stand in the address: a reload keeps them.
  await expect(page).toHaveURL(/q=contoh-b/)
  await page.reload()
  await expect(page.getByLabel("Cari permintaan")).toHaveValue("contoh-b")
  await expect(list.getByRole("button", { name: /Gerai/ })).toHaveCount(1)
  await page.getByLabel("Cari permintaan").fill("")
  await expect(list.getByRole("button", { name: /Gerai Uji/ })).toHaveCount(14)

  // The panel opens above the list: brought into view with the focus in it, also when pressed again from further down.
  const down = () => opener.evaluate((e) => { const by = e.getBoundingClientRect().top - 90; window.scrollBy(0, by); document.querySelector("[data-shell-scroll]")?.scrollBy(0, by) })
  for (let i = 0; i < 2; i++) {
    await down()
    await opener.click()
    await expect(box).toBeInViewport()
    await expect(box).toBeFocused()
    // The address follows the search a moment later, and the page stays where the operator scrolled to.
    await expect(page).not.toHaveURL(/q=/)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    // A long message scrolls in its own box: what to do with it stays in reach.
    await expect(page.getByRole("button", { name: "Tandai Sudah Dikirim" })).toBeInViewport({ ratio: 1 })
  }

  // The page leaves for the TOTP; what was typed belongs to the picked rows and to nothing else.
  const mark = async () => {
    await page.getByRole("checkbox", { name: "Pilih semua di Gerai Uji 3" }).click()
    await opener.click()
    await page.getByRole("button", { name: "Tandai Sudah Dikirim" }).click()
    await dialog.getByLabel(/Alasan/).fill("dikirim lewat email ke Mengantar")
    await dialog.getByRole("button", { name: "Tandai sekarang" }).click()
    await expect(page).toHaveURL(`${OWNER}/totp?mode=required`)
  }
  await mark()
  await page.goto(`${OWNER}/tarif?tab=permintaan`)
  await expect(dialog.getByLabel(/Alasan/)).toHaveValue("dikirim lewat email ke Mengantar")
  await expect(dialog.getByText("1 diskon di 1 gerai")).toBeVisible()
  await dialog.getByRole("button", { name: "Batal" }).click()
  await page.getByRole("button", { name: /Sudah dikirim, belum berubah/ }).click()
  await expect(box).toHaveValue(/SiCepat Reguler/)
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  await expect(dialog).toHaveCount(0)

  // Mengantar corrected the row in the meantime: the other unsent rows are not offered in its place.
  await page.goto(`${OWNER}/tarif?tab=permintaan`)
  await mark()
  items = items.filter((x) => x.tenant_id !== "t-3")
  await page.goto(`${OWNER}/tarif?tab=permintaan`)
  await expect(page.getByText("Diskon yang tadi disiapkan sudah berubah, jadi belum ada yang ditandai. Periksa lagi daftarnya.")).toBeVisible()
  await expect(box).toHaveCount(0)
  await expect(dialog).toHaveCount(0)
  expect(posts).toBe(2)
  expect(errors).toEqual([])
})

test("Diskon Ongkir › Aturan Diskon: one rule per courier, a hand-made band stands out, a save says what is above it", async ({ page, request }, info) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await signIn(page, request)
  const rule = (code: string, name: string, master: number, band: [number, number]) => ({
    courierCode: code, name, base: [],
    band: { minBps: band[0], defaultBps: band[1], maxBps: band[1] },
    schedule: { masterDiscountBps: master, extraPromoBps: code === "spx" ? 500 : 0, extraPromoNote: null, platformMarginBps: 500, targetGeraiBps: master - 500 },
  })
  await page.route("**/api/owner/tarif/kebijakan", (r) =>
    r.fulfill({ json: { ok: true, data: { platform: { minBps: 2000, defaultBps: 2500, maxBps: 2500, applySlaMinutes: 60 }, baseObservedAt: null, couriers: [
      rule("JNE", "JNE", 3000, [2000, 2500]), rule("spx", "SPX Express", 3000, [2000, 2800]), rule("pos", "Pos Indonesia", 1500, [1000, 1000]),
    ] } } }),
  )
  let sent: unknown
  await page.route("**/api/owner/tarif/kebijakan/master/spx", (r) => {
    sent = r.request().postDataJSON()
    return r.fulfill({ json: { ok: true, data: { schedule: null, band: null, aboveTarget: 4 } } })
  })
  await page.goto(`${OWNER}/tarif?tab=kebijakan`)
  await expect(page.getByRole("heading", { name: "Aturan Diskon", level: 1 })).toBeVisible()
  await expect(page.getByText(/^Minimum \d/).filter({ visible: true })).toHaveCount(2)
  await expect(page.getByText("Batas khusus", { exact: true }).filter({ visible: true })).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Kembalikan Semua ke Aturan" })).toBeVisible()
  await expect(page.getByText(/cashback/i)).toHaveCount(0)
  await noSideScroll(page)
  // The action stays on screen on every width, not behind a sideways scroll of the table.
  await expect(page.getByRole("button", { name: "Batas", exact: true }).filter({ visible: true }).first()).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath("aturan-diskon.png"), fullPage: true })
  await page.getByRole("button", { name: "Ubah", exact: true }).filter({ visible: true }).nth(1).click()
  const dialog = page.getByRole("dialog", { name: "Ubah Aturan — SPX Express" })
  await dialog.getByLabel("Diskon Mengantar (%)").fill("27")
  await expect(dialog.getByText("22%", { exact: true })).toBeVisible()
  await expect(dialog.getByText("Batas khusus 20%–28% akan diganti.")).toBeVisible()
  await dialog.getByLabel(/^Alasan/).fill("angka baru Mengantar")
  await page.screenshot({ path: info.outputPath("ubah-aturan.png") })
  await dialog.getByRole("button", { name: "Simpan Aturan" }).click()
  await expect(page.getByText("4 diskon SPX Express yang berjalan di atas aturan baru.", { exact: false })).toBeVisible()
  expect(sent).toMatchObject({ masterDiscountBps: 2700, platformMarginBps: 500 })
  expect(errors).toEqual([])
})

test("Tarif › Gerai and Sistem & Audit: the discount figures, amber and no fault", async ({ page, request }, info) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await signIn(page, request)
  const gerai = (id: string, name: string, o: Record<string, unknown>) => ({ id, slug: id, name, sesuai: 20, causes: null, perlu: 0, margin_negatif: 0, margin_kurang: 0, total: 20, ...o })
  await page.route("**/api/owner/tarif/gerai", (r) =>
    r.fulfill({
      json: { ok: true, data: { counts: COUNTS, work: 6, items: [
        gerai("contoh-a", "Gerai Contoh A", { sesuai: 1217, perlu: 3, total: 1220, causes: { ...COUNTS, lebih_rendah: 1, belum_terhubung: 0, promo_ekstra: 0 } }),
        gerai("contoh-b", "Gerai Contoh B", { margin_negatif: 1, margin_kurang: 3 }),
      ] } },
    }),
  )
  await page.goto(`${OWNER}/tarif`)
  await expect(page.getByText("1 lebih tinggi").filter({ visible: true })).toBeVisible()
  if (isPhone(info)) {
    // One condensed row above the list; every label fits its own column.
    const strip = page.locator("dl").filter({ hasText: "Gerai aktif" })
    expect((await strip.boundingBox())!.height).toBeLessThan(90)
    expect(await strip.locator("dt").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([])
  } else {
    await page.getByRole("link", { name: /Perlu ditindaklanjuti/ }).click()
    await expect(page).toHaveURL(/tab=permintaan/)
    await page.goBack()
  }
  await page.getByRole("button", { name: "Margin kurang" }).click()
  await expect(page.getByText("2 margin kurang").filter({ visible: true })).toBeVisible()
  await expect(page.getByText("Gerai Contoh A").filter({ visible: true })).toHaveCount(0)
  // Search and filter survive the editor and a reload.
  await page.getByLabel("Cari gerai").fill("contoh-b")
  await expect(page).toHaveURL(/q=contoh-b&saring=margin|saring=margin&q=contoh-b/)
  await page.locator("main").getByRole("link", { name: /^Atur( Diskon)?$/ }).filter({ visible: true }).click()
  await expect(page).toHaveURL(/\/tarif\/contoh-b/)
  await page.goBack()
  for (const again of [false, true]) {
    if (again) await page.reload()
    await expect(page.getByLabel("Cari gerai")).toHaveValue("contoh-b")
    await expect(page.getByRole("button", { name: "Margin kurang" })).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByText("Gerai Contoh B").filter({ visible: true })).toBeVisible()
  }
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("tarif-gerai.png"), fullPage: true })

  // A service Mengantar does not serve at the pickup point is no row: one line names it (DEC-396).
  const rule = (o: Record<string, unknown>) => row({ cause: null, verification_state: "sesuai", assigned_bps: 2000, is_offered: 1, band: { minBps: 2000, maxBps: 2500 }, schedule: null, ...o })
  await page.route("**/api/owner/tarif/gerai/t-a", (r) => r.fulfill({ json: { ok: true, data: { tenant: { id: "t-a", slug: "contoh-a", name: "Gerai Contoh A", status: "active" }, applySlaMinutes: 120, items: [
    rule({}), rule({ service_code: "JTEco", display_name: "J&T ECO", courier_code: "JT", observed_bps: null, is_offered: 0, verification_state: "selisih", cause: "tidak_dilayani" }),
  ] } } }))
  await page.goto(`${OWNER}/tarif/t-a`)
  await expect(page.getByText("Tidak dilayani di titik jemput: J&T ECO.")).toBeVisible()
  await expect(page.getByText("J&T ECO", { exact: true })).toHaveCount(0)
  await expect(page.getByText("JNE Reguler", { exact: true }).filter({ visible: true })).toBeVisible()
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("tarif-layanan.png"), fullPage: true })

  let signal = { state: "attention", detail: "6 diskon perlu ditindaklanjuti. Kiriman tetap berjalan dengan diskon yang terbaca." }
  let title = "1 hal perlu ditindaklanjuti"
  await page.route("**/api/owner/sistem/kesehatan", async (r) => {
    const res = await r.fetch()
    const b = (await res.json()) as { data: { signals: Array<Record<string, unknown>>; overall: Record<string, unknown> } }
    for (const x of b.data.signals) Object.assign(x, x.id === "diskon" ? signal : { state: "healthy" })
    Object.assign(b.data.overall, { tone: "healthy", title })
    await r.fulfill({ response: res, json: b })
  })
  await page.goto(`${OWNER}/sistem`)
  await expect(page.getByRole("region", { name: "1 hal perlu ditindaklanjuti" })).toHaveClass(/border-warn/)
  const card = page.getByRole("article", { name: "Diskon di Mengantar" })
  await expect(card.getByText("Perlu ditindaklanjuti", { exact: true })).toBeVisible()
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("sistem.png"), fullPage: true })
  await card.getByRole("link", { name: "Buka Permintaan ke Mengantar" }).click()
  await expect(page).toHaveURL(/\/tarif\?tab=permintaan/)

  // Nothing wrong and nothing to do, but one signal without data: the banner is not green.
  signal = { state: "unknown", detail: "Belum pernah dibaca." }
  title = "Tidak ada gangguan · 1 belum ada data"
  await page.goto(`${OWNER}/sistem`)
  await expect(page.getByRole("region", { name: title })).toHaveClass(/border-slate-200/)
  await page.screenshot({ path: info.outputPath("sistem-belum-ada-data.png"), fullPage: true })
  expect(errors).toEqual([])
})

test("Dashboard Gerai: opens from Detail Gerai, shows the gerai's figures, offers nothing to change", async ({ page, request }, info) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await signIn(page, request)
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: {} })).status()).toBe(201)
  await page.goto(`${OWNER}/gerai/demo`)
  await page.getByRole("link", { name: "Dashboard Gerai" }).click()
  await expect(page).toHaveURL(/\/gerai\/demo\/dashboard/)
  await expect(page.getByRole("heading", { level: 1, name: "Gerai Express Demo" })).toBeVisible()
  await expect(page.getByRole("navigation", { name: "Lokasi halaman" })).toContainText("Dashboard Gerai")
  const main = page.locator("main")
  await expect(main.getByText("Hanya lihat")).toBeVisible()
  const figures = main.getByRole("region", { name: "Ringkasan periode" })
  await expect(figures.getByText("Kiriman", { exact: true })).toBeVisible()
  // Counts, not doors: no link leads into the gerai's lists, no button makes a shipment.
  await expect(figures.getByRole("link")).toHaveCount(0)
  await expect(main.getByRole("region", { name: "Perlu dikerjakan" }).getByRole("link")).toHaveCount(0)
  await expect(main.getByRole("link", { name: /Buat Kiriman/ })).toHaveCount(0)
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("dashboard-gerai.png"), fullPage: true })
  await main.getByRole("link", { name: "Detail Gerai" }).click()
  await expect(page).toHaveURL(/\/gerai\/demo$/)
  await page.goto(`${OWNER}/sistem?tab=audit`)
  await expect(page.getByText("Dashboard gerai dibuka").filter({ visible: true }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test("Detail Gerai: refused orders show Mengantar's own reason; none, no card", async ({ page, request }, info) => {
  await signIn(page, request)
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: {} })).status()).toBe(201)
  // Read once per minute-limit: this test does not ask for the return address.
  await page.route("**/api/owner/gerai/demo/alamat-retur", (r) => r.abort())
  await page.goto(`${OWNER}/gerai/demo`)
  await expect(page.getByRole("heading", { name: "Koneksi Mengantar" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Order ditolak Mengantar" })).toHaveCount(0)
  const json = (await page.evaluate(() => fetch("/api/owner/gerai/demo").then((r) => r.json()))) as { data: { readiness: Record<string, unknown> } }
  json.data.readiness.refusals = [{ at: AT, slug: "k7p2qxa", courier: "SAP", code: "ORDER_REJECTED", reason: 'HTTP_400 Error in orders | {"orders[…].service":"is not enabled for this account"}' }]
  await page.route("**/api/owner/gerai/demo", (r) => r.fulfill({ json }))
  await page.reload()
  const card = page.getByRole("region", { name: "Order ditolak Mengantar" })
  await expect(card.getByText("INV K7P2QXA")).toBeVisible()
  await expect(card.getByText("is not enabled for this account")).toBeVisible()
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("tolak.png") })
})

test("Detail Gerai: a failed reload after an action keeps the page, says so and can be tried again", async ({ page, request }, info) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await signIn(page, request)
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: {} })).status()).toBe(201)
  let down = false
  let held: Promise<void> | null = null
  await page.route("**/api/owner/gerai/demo", async (r) => {
    await held
    return down ? r.fulfill({ status: 503, json: { ok: false, error: { code: "UNAVAILABLE", message: "Server sedang sibuk.", field_errors: {} } } }) : r.fallback()
  })
  await page.route("**/api/owner/gerai/demo/custom-domain", (r) => {
    down = true
    return r.fulfill({ json: { ok: true, data: { customDomainEnabled: false } } })
  })
  await page.goto(`${OWNER}/gerai/demo`)
  // `Kontrol` is far down the page on a phone: the line has to be seen from there.
  const action = page.getByRole("button", { name: "Cabut izin domain sendiri" })
  await action.click()
  const dialog = page.getByRole("dialog", { name: "Cabut izin domain sendiri" })
  await dialog.getByLabel(/Alasan/).fill("permintaan pemilik gerai")
  await dialog.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Berhasil: Cabut izin domain sendiri.")).toBeVisible()
  const notice = page.getByRole("alert").filter({ hasText: "Gagal memuat data terbaru. Server sedang sibuk." })
  await expect(notice).toBeInViewport({ ratio: 1 })
  await expect(action).toBeInViewport()
  // Each masking action sends the other masking value along, and that one may be old now.
  const quota = page.getByRole("button", { name: "Ubah kuota" })
  await expect(quota).toBeDisabled()
  const again = notice.getByRole("button", { name: "Coba lagi" })
  if (isPhone(info)) expect((await again.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("detail-gagal-muat.png") })
  // What gets keyboard focus is never scrolled under the line (DEC-280).
  await expect(action).toHaveCSS("scroll-margin-top", "192px")
  // The line is away while a retry runs: a masking dialog opened then cannot be sent once the retry has failed.
  let fail!: () => void
  held = new Promise<void>((done) => (fail = done))
  await again.click()
  await quota.click()
  const masking = page.getByRole("dialog", { name: "Ubah kuota" })
  const save = masking.getByRole("button", { name: "Simpan kuota" })
  await masking.getByLabel(/Alasan/).fill("permintaan pemilik gerai")
  await expect(save).toBeEnabled()
  fail()
  await expect(save).toBeDisabled()
  await masking.getByRole("button", { name: "Batal" }).click()
  down = false
  await again.click()
  await expect(notice).toHaveCount(0)
  await expect(quota).toBeEnabled()
  expect(errors).toEqual([])
})

test("Ringkasan, Direktori and Detail Gerai: restricted gerai, volume, demo badge, ticket sync and readiness", async ({ page, request }, info) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await signIn(page, request)
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: {} })).status()).toBe(201)

  // The demo gerai is real data here: badge, note, dash for tickets never read, readiness without an address.
  await page.goto(`${OWNER}/gerai?tab=direktori`)
  const visible = (text: string) => page.getByText(text).filter({ visible: true }).first()
  // Direktori shows pages of 20, newest first: in a run that made more gerai, the demo one is found by its slug.
  await page.getByRole("textbox", { name: "Cari gerai" }).fill("demo")
  await expect(visible("Data contoh, tidak dihitung di Ringkasan.")).toBeVisible()
  await expect(visible("Paket yang sudah terbit resi; diperbarui dalam beberapa menit.")).toBeVisible()
  await noSideScroll(page)
  await page.goto(`${OWNER}/gerai/demo`)
  const ready = page.getByRole("region", { name: "Kesiapan kirim" })
  await expect(ready.getByText("Alamat jemput")).toBeVisible()
  await expect(ready.getByText("Belum terbaca")).toBeVisible()
  await expect(ready.getByRole("button")).toHaveCount(0)
  await expect(page.getByText("Dibaca saat gerai membuka Tiket, atau tiap 30 menit selama ada tiket berjalan.")).toBeVisible()
  await expect(page.getByText("Klaim diproses")).toBeVisible()
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("detail-demo.png"), fullPage: true })

  // A row on Ringkasan opens its own filter.
  const statuses = { aktif: 3, tertunda: 0, dibatasi: 1, akun_sendiri_perlu: 0, verifikasi: 2, verifikasi_ditolak: 1, belum_mulai: 1, sepi: 0, mengirim: 1, dibekukan: 0, pemulihan: 1 }
  await page.route("**/api/owner/overview", async (r) => {
    const res = await r.fetch()
    const b = (await res.json()) as { data: { kpi: Record<string, unknown>; volume: unknown } }
    Object.assign(b.data.kpi, { restricted: 1, kyc_rejected: 1, tenants_in_recovery: 1, health: "ok" })
    Object.assign(b.data, { signals: [{ id: "peringatan", title: "Kanal Peringatan", detail: "Webhook peringatan belum dipasang." }] })
    b.data.volume = { mengirim: 1, sepi: 0, belum_mulai: 1 }
    await r.fulfill({ response: res, json: b })
  })
  await page.route("**/api/owner/gerai/summary", (r) => r.fulfill({ json: { ok: true, data: { pending: 0, active: 3, suspended: 0, onboarding: 0, statuses } } }))
  const asked: string[] = []
  await page.route("**/api/owner/gerai?**", (r) => {
    asked.push(new URL(r.request().url()).search)
    const g = { status: "active", masking_enabled: 0, approved_at: AT, returns: { days: 30, delivered: 0, returned: 0, rts_bps: null }, last_error_code: null, seller_kyc_status: "verified", seller_active: 1, seller_checked_at: Date.now(), baru: false }
    return r.fulfill({
      json: { ok: true, data: { items: [
        { ...g, id: "1", slug: "contoh-a", name: "Gerai Contoh A", onboarding_state: "provider_restricted", last_error_code: "API_KEY_DISABLED", seller_checked_at: AT, paket_7h: 42, paket_7h_sebelumnya: 30, terakhir_kirim: "2026-12-24" },
        { ...g, id: "2", slug: "contoh-b", name: "Gerai Contoh B", onboarding_state: "byok_connected", paket_7h: null, paket_7h_sebelumnya: null, terakhir_kirim: null },
      ], page: Number(new URL(r.request().url()).searchParams.get("page")), pageSize: 20, total: 45, totalPages: 3 } },
    })
  })
  await page.goto(OWNER)
  await expect(page.getByRole("link", { name: "1 gerai mengirim minggu ini" })).toBeVisible()
  // Work named under `Perlu perhatian` is never "Baik" in the figure above it.
  await expect(page.getByRole("link", { name: /Kesehatan sinkron & relay.*Perlu dicek/ })).toBeVisible()
  await page.screenshot({ path: info.outputPath("ringkasan.png"), fullPage: true })
  await expect(page.getByRole("link", { name: /1 gerai ditolak verifikasinya/ })).toBeVisible()
  await expect(page.getByRole("link", { name: /1 gerai dalam pemulihan data/ })).toHaveAttribute("href", "/gerai?tab=direktori&status=pemulihan")
  await page.getByRole("link", { name: /1 gerai dibatasi Mengantar/ }).click()
  await expect(page).toHaveURL(/status=dibatasi/)
  await expect(page.getByRole("button", { name: /Dibatasi Mengantar/ })).toHaveAttribute("aria-pressed", "true")
  expect(asked.at(-1)).toContain("status=dibatasi")
  // A chip without gerai is not offered.
  await expect(page.getByRole("button", { name: "Sepi 7 hari" })).toHaveCount(0)
  await expect(visible("Terakhir dibaca sebelum dibatasi")).toBeVisible()
  await expect(visible("Tidak dibaca (akun sendiri)")).toBeVisible()
  await expect(page.getByText(/42 · sebelumnya 30/).filter({ visible: true })).toBeVisible()
  await page.getByRole("button", { name: "Paket terbanyak" }).click()
  await expect(page).toHaveURL(/sort=volume/)
  expect(asked.at(-1)).toContain("sort=volume")
  // The page is in the address: `Kembali` from a gerai returns to it, and another list starts at its first page.
  const pages = page.getByRole("navigation", { name: "Navigasi halaman gerai" })
  await expect(pages.getByText("Menampilkan 1–20 dari 45 gerai")).toBeVisible()
  await pages.getByRole("button", { name: "Halaman berikutnya" }).click()
  await expect(page).toHaveURL(/halaman=2/)
  await expect(pages.getByText("Menampilkan 21–40 dari 45 gerai")).toBeVisible()
  expect(asked.at(-1)).toMatch(/page=2&.*status=dibatasi.*sort=volume/)
  await page.screenshot({ path: info.outputPath("direktori-halaman.png"), fullPage: true })
  await page.getByRole("link", { name: "Gerai Contoh A", exact: true }).filter({ visible: true }).click()
  await expect(page).toHaveURL(/\/gerai\/contoh-a/)
  await page.goBack()
  await expect(page).toHaveURL(/halaman=2/)
  await page.getByLabel("Cari gerai").fill("contoh")
  await expect(page).not.toHaveURL(/halaman=/)
  await expect(pages.getByText("Menampilkan 1–20 dari 45 gerai")).toBeVisible()
  expect(asked.at(-1)).toMatch(/page=1&q=contoh&status=dibatasi&sort=volume/)
  // The words are in the address too: page 2 of the search, then Back and a reload give the same list.
  await expect(page).toHaveURL(/q=contoh/)
  await pages.getByRole("button", { name: "Halaman berikutnya" }).click()
  await expect(page).toHaveURL(/halaman=2/)
  await page.getByRole("link", { name: "Gerai Contoh A", exact: true }).filter({ visible: true }).click()
  await expect(page).toHaveURL(/\/gerai\/contoh-a/)
  await page.goBack()
  for (const again of [false, true]) {
    if (again) await page.reload()
    await expect(page.getByLabel("Cari gerai")).toHaveValue("contoh")
    await expect(pages.getByText("Menampilkan 21–40 dari 45 gerai")).toBeVisible()
    expect(asked.at(-1)).toMatch(/page=2&q=contoh&status=dibatasi&sort=volume/)
  }
  // Another filter keeps the words; emptying the field empties the address.
  await page.getByLabel("Cari gerai").fill("")
  await expect(page).not.toHaveURL(/q=/)
  await expect(page).toHaveURL(/status=dibatasi/)
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("direktori.png"), fullPage: true })
  expect(errors).toEqual([])
})

test("signed out on a deep link, and a session that ends on an open page: both come back to the page after TOTP", async ({ page, request, context }) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  const secret = await signIn(page, request)
  const me = ((await (await page.request.get(`${OWNER}/api/owner/auth/me`)).json()) as { data: { user: { email: string } } }).data.user.email
  await page.route("**/api/owner/gerai/applications/a1", (r) =>
    r.fulfill({ json: { ok: true, data: { id: "a1", state: "rejected", business_name: "Gerai Contoh A", contact_whatsapp: "08xx-xxxx-0001", seller_email: "contoh-a@contoh.test", slug: "contoh-a", applicant_name: "Bu Contoh", applicant_email: "contoh-a@contoh.test", submitted_at: AT, decided_at: AT, decision_reason: "Data belum lengkap", slugReady: true, partnerTransport: "relay", outlet: { name: "Contoh", picName: "Bu Contoh", picPhone: "08xx-xxxx-0001", areaLabel: "Tebet", streetAddress: "Jl. Contoh 1", areaId: "x" } } } }),
  )
  await context.clearCookies()
  await page.goto(`${OWNER}/gerai/pengajuan/a1`)
  // The path is not in the address of the sign-in: request URLs are logged.
  await expect(page).toHaveURL(`${OWNER}/masuk`)
  await page.getByLabel("Email").fill(me)
  await page.getByLabel("Kata sandi").fill("admin-e2e-kuat-3")
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(page).toHaveURL(`${OWNER}/totp?mode=required`)
  await page.getByLabel("Kode TOTP").fill(totp(secret, Date.now() + 30_000))
  await page.getByRole("button", { name: "Verifikasi" }).click()
  await expect(page).toHaveURL(`${OWNER}/gerai/pengajuan/a1`)
  await expect(page.getByRole("heading", { level: 1, name: "Gerai Contoh A" })).toBeVisible()

  // `Semua Pengajuan` lists the rejected one that was just open.
  await page.getByRole("link", { name: "Semua Pengajuan" }).click()
  await expect(page).toHaveURL(/keputusan=semua/)

  // The session ends while the page is open: a check and a page both offer the way in, never a useless retry.
  const gone = { status: 401, json: { ok: false, error: { code: "UNAUTHENTICATED", message: "Sesi Anda berakhir. Silakan masuk lagi.", field_errors: {} } } }
  await page.goto(`${OWNER}/sistem`)
  await page.route("**/api/owner/sistem/kesehatan/periksa", (r) => r.fulfill(gone))
  await page.route("**/api/owner/tarif/gerai", (r) => r.fulfill(gone))
  await page.getByRole("button", { name: "Periksa Ulang Semua Sinyal" }).click()
  await expect(page.getByRole("button", { name: "Masuk", exact: true })).toBeVisible()
  await page.goto(`${OWNER}/tarif?saring=perlu`)
  const ended = page.getByRole("alert").filter({ hasText: "Sesi Anda berakhir. Silakan masuk lagi." })
  await expect(ended).toBeVisible()
  await expect(ended.getByRole("button", { name: "Coba lagi" })).toHaveCount(0)
  await ended.getByRole("link", { name: "Masuk" }).click()
  await expect(page).toHaveURL(`${OWNER}/masuk`)
  expect(await page.evaluate(() => (window.history.state as { kembali?: string }).kembali)).toBe("/tarif?saring=perlu")
  expect(errors).toEqual([])
})

test("Kesehatan: a gerai in recovery and a pending registration each have their own list", async ({ page, request }) => {
  await signIn(page, request)
  let pending = 0
  await page.route("**/api/owner/sistem/kesehatan", async (r) => {
    const res = await r.fetch()
    const b = (await res.json()) as { data: { tenantsInRecovery: number; onboarding: unknown[]; signals: Array<Record<string, unknown>> } }
    Object.assign(b.data, { tenantsInRecovery: 1, onboarding: pending ? [{ onboarding_state: "registration_pending", n: pending }] : [] })
    Object.assign(b.data.signals.find((s) => s.id === "onboarding")!, { state: "degraded", detail: "1 gerai dalam pemulihan data" })
    await r.fulfill({ response: res, json: b })
  })
  await page.goto(`${OWNER}/sistem`)
  const card = page.getByRole("article", { name: "Onboarding & Pemulihan Gerai" })
  await expect(card.getByRole("link")).toHaveText(["Lihat gerai dalam pemulihan"])
  pending = 2
  await page.reload()
  await expect(card.getByRole("link")).toHaveText(["Lihat gerai dalam pemulihan", "Lihat pendaftaran tertunda"])
  await card.getByRole("link", { name: "Lihat gerai dalam pemulihan" }).click()
  await expect(page).toHaveURL(/status=pemulihan/)
  await expect(page.getByRole("button", { name: /^Dalam pemulihan data/ })).toHaveAttribute("aria-pressed", "true")
})

test("Tombol Bermasalah: names, causes and gerai; filter and period stay in the address", async ({ page, request }, info) => {
  await signIn(page, request)
  const g = (o: Record<string, unknown>) => ({ action: "/print", kind: "rusak", code: "INTERNAL", count: 4, gerai: 1, lastAt: AT, top: [{ slug: "contoh-a", name: "Gerai Contoh A", count: 4 }], ...o })
  const items = [
    g({}),
    g({ action: "halaman:/kiriman/$slug", code: "TypeError: Cannot read properties of undefined", count: 2 }),
    g({ action: "/shipments/:slug/dispatch", kind: "layanan", code: "PROVIDER_UNAVAILABLE", count: 12, gerai: 5, top: [{ slug: "contoh-a", name: "Gerai Contoh A", count: 6 }, { slug: "contoh-b", name: "Gerai Contoh B Cabang Pasar Lama", count: 4 }, { slug: "contoh-c", name: "Gerai Contoh C", count: 1 }] }),
    g({ action: "/shift/close", kind: "ditolak", code: "CASH_REASON_REQUIRED", count: 31, gerai: 3 }),
  ]
  const asked: string[] = []
  await page.route("**/api/owner/pengawasan/tombol?*", (r) => (asked.push(new URL(r.request().url()).search), r.fulfill({ json: { ok: true, data: { items } } })))
  await page.goto(`${OWNER}/pengawasan`)
  await page.getByRole("tab", { name: "Tombol Bermasalah" }).click()
  const card = page.getByRole("region", { name: "Tombol Bermasalah" }).or(page.locator("#tombol-bermasalah")).first()
  for (const t of ["Cetak label atau struk", "Halaman Detail Kiriman", "Terbitkan resi", "Tutup shift"]) await expect(page.getByText(t, { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByText("+2 gerai").filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText("20 Des 2026, 10.00 WIB").filter({ visible: true })).toHaveCount(4)
  if (!isPhone(info)) await expect(page.locator("header").first()).toContainText("Tombol Bermasalah")
  expect(asked[0]).toBe("?hari=7")
  await noSideScroll(page)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/tombol-${page.viewportSize()!.width}.png`, fullPage: true })
  await page.getByRole("button", { name: /^Layanan/ }).click()
  await expect(page.getByText("Tutup shift", { exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Hari ini" }).click()
  await expect(page).toHaveURL(/hari=1/)
  await page.reload()
  await expect(page.getByRole("button", { name: /^Layanan/ })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText("Terbitkan resi", { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(card).toBeVisible()
})
