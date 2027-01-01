import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, stubWorkspace, uniqueEmail, sideways } from "./helpers"

const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64")
const refused = (code: string, message: string) => ({ status: 409, json: { ok: false, error: { code, message, field_errors: {} } } })

// TASK-403: Pickup & Manifest — start a J&T manifest, a SiCepat parcel is blocked with the red banner, the J&T parcel
// goes in with the amber unpaid warning, driver fields + signature → handed over → Surat Jalan link.
test("Pickup: pindai, salah kurir diblokir, serah terima, Surat Jalan, paket masih di gerai", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-pickup")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Pickup", password: "pickup-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `k${Date.now().toString(36)}`, name: "Gerai Pickup", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const issue = async (serviceCode: string) => {
    const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode } })).json()) as { data: { slug: string } }).data.slug
    await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
    return { slug, awb: ((await (await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).json()) as { data: { awb: string } }).data.awb }
  }
  const { slug: jtSlug, awb: jt } = await issue("JT")
  const { awb: sc } = await issue("SiCepat")

  await page.goto(`${APP}/kiriman?tab=pickup`)
  await page.getByRole("listitem").filter({ hasText: "J&T" }).getByRole("button", { name: "Mulai Pindai" }).click()
  await expect(page.getByRole("heading", { name: "Surat Jalan J&T" })).toBeVisible()
  const box = page.getByLabel("Pindai barcode resi atau QR INV")
  await box.fill(sc)
  await box.press("Enter")
  await expect(page.getByRole("alert")).toHaveText(/^SALAH KURIR! Paket ini milik SiCepat, bukan J&T Express\. \(INV [0-9A-Z]{7}\)$/)
  await box.fill(jt)
  await box.press("Enter")
  // Issued without counter payment → added with the amber warning (never blocked, DEC-220).
  await expect(page.getByRole("status").filter({ hasText: "Belum dibayar pelanggan — tagih dulu." })).toBeVisible()
  await page.getByRole("button", { name: "Serahkan ke Kurir" }).click()
  await expect(page.getByText("Nama kurir 2–60 huruf.").first()).toBeVisible()
  await page.getByLabel("Nama kurir").fill("Budi Kurir")
  await page.getByLabel("No HP kurir").fill("0812-9999-0000")
  await page.getByLabel("No. polisi").fill("d 1234 abc")
  const pad = page.getByLabel("Area tanda tangan kurir")
  const b = (await pad.boundingBox())!
  await page.mouse.move(b.x + 20, b.y + 30)
  await page.mouse.down()
  await page.mouse.move(b.x + 120, b.y + 80, { steps: 8 })
  await page.mouse.move(b.x + 200, b.y + 40, { steps: 8 })
  await page.mouse.up()
  await page.getByRole("button", { name: "Serahkan ke Kurir" }).click()
  await expect(page.getByRole("link", { name: "Cetak Surat Jalan" })).toBeVisible()
  const href = await page.getByRole("link", { name: "Cetak Surat Jalan" }).getAttribute("href")
  const pdf = await api.get(`${APP}${href}`)
  expect(pdf.headers()["content-type"]).toBe("application/pdf")

  // DESK-09: the courier signed but left the parcel. The owner takes this INV back, with a reason, on its own page.
  const shot = async (name: string) => {
    expect(await sideways(page)).toBe(0)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}-${info.project.name}.png`, fullPage: true })
  }
  const sheet = new URL(page.url()).pathname
  await page.goto(`${APP}/kiriman/${jtSlug}`)
  await page.getByRole("button", { name: "Paket Masih di Gerai" }).click()
  const form = page.getByRole("form", { name: "Paket masih di gerai" })
  const save = form.getByRole("button", { name: "Ya, Batalkan Serah Terima" })
  await form.getByLabel(/Alasan/).fill("abc")
  await expect(save).toBeDisabled()
  await form.getByLabel(/Alasan/).fill("Motor kurir penuh")
  if (isPhone(info)) for (const x of await form.getByRole("button").all()) expect((await x.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await shot("masih-di-gerai")
  await save.click()
  await expect(page.getByText("Serah terima paket ini dibatalkan. Paket bisa dipindai lagi ke Surat Jalan baru.")).toBeVisible()
  await expect(page.getByRole("link", { name: "Lihat bukti serah terima" })).toHaveCount(0)
  await expect(page.getByText("Paket masih di gerai").first()).toBeVisible()
  await shot("masih-di-gerai-selesai")
  // The signed sheet keeps its line and its count; the parcel waits for the courier again.
  await page.goto(`${APP}${sheet}`)
  await expect(page.getByRole("listitem").filter({ hasText: jt })).toContainText("dibatalkan dari serah terima")
  await expect(page.getByText(/^Diserahkan ke kurir · 1 paket · 1 dibatalkan dari serah terima/)).toBeVisible()
  await shot("surat-jalan-batal")
  await page.goto(`${APP}/kiriman?tab=pickup`)
  await expect(page.getByRole("listitem").filter({ hasText: "J&T" }).getByRole("button", { name: "Mulai Pindai" })).toBeVisible()
})

// TASK-1225: the cut-off of the courier, a half-scanned batch without waiting parcels, and a history read page by page.
test("Pickup: jadwal, batas jemput, Surat Jalan belum selesai, riwayat per halaman, pilih agen", async ({ page }, info) => {
  await stubWorkspace(page, "cashier")
  const shot = async (name: string) => {
    expect(await sideways(page)).toBe(0)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}-${info.project.name}.png`, fullPage: true })
  }
  const group = (over: Record<string, unknown>) => ({ courier_code: "JT", ready: 3, scanned: 0, weight_gram: 3000, vehicle: "Motor", unpaid: 0, drop_off: 0, next_slot_at: null, next_slot_count: 0, overdue: [], open_batch: null, pickup_cutoff: { hour: 12, late: false }, ...over })
  const slot = Date.UTC(2026, 11, 29, 7) // Selasa 14.00 WIB
  const groups = [group({ next_slot_at: slot, next_slot_count: 2, overdue: [{ slug: "aaaaaa4", awb: "JT-aaaaaa4", at: slot - 22 * 3_600_000 }] }), group({ courier_code: "lion", ready: 2, drop_off: 2, pickup_cutoff: null }), group({ courier_code: "SiCepat", ready: 1, pickup_cutoff: { hour: 12, late: true } }), group({ courier_code: "spx", ready: 0, scanned: 2, weight_gram: 0, open_batch: "b-spx", pickup_cutoff: null })]
  await page.route("**/api/app/pickup", (r) => r.fulfill({ json: { ok: true, data: { groups } } }))
  await page.route("**/api/app/pickup/history?*", (r) => {
    const n = Number(new URL(r.request().url()).searchParams.get("page"))
    const batch = (i: number) => ({ id: `h${n}-${i}`, courier_code: "JT", status: i ? "handed_over" : "dropped_at_branch", driver_name: i ? "Budi" : null, handed_over_at: Date.UTC(2026, 11, 20, 3), created_at: Date.UTC(2026, 11, 20, 2), scanned_count: n * 10 + i })
    return r.fulfill({ json: { ok: true, data: { batches: n === 1 ? [batch(0), batch(1)] : [batch(1)], page: n, pageSize: 20, total: 57, totalPages: 3 } } })
  })
  const items = ["aaaaaa2", "aaaaaa3"].map((slug) => ({ slug, awb: `SPX-${slug}`, recipient: "Rina Kartika", weight_gram: 1000, unpaid_warning: 0 }))
  const batch = { id: "b-spx", courier_code: "spx", status: "open", scanned_count: 2, driver_name: null, handed_over_at: null, items, missing: [] }
  for (const path of ["open", "b-spx"]) await page.route(`**/api/app/pickup/${path}`, (r) => r.fulfill({ json: { ok: true, data: { batch } } }))

  await page.goto(`${APP}/kiriman?tab=pickup`)
  const main = page.locator("main")
  await expect(main.getByText("Batas jemput hari ini: 12.00 WIB")).toHaveCount(1)
  await expect(main.getByText("Terbit setelah 12.00 WIB. Kurir mungkin baru datang hari berikutnya.")).toHaveCount(1)
  await expect(main.getByText(/^Jemput Sel, 29 Des 14\.00 WIB · .* · 2 paket$/)).toBeVisible()
  await expect(main.getByText("Antar ke agen, tidak dijemput kurir")).toHaveCount(1)
  await main.getByRole("button", { name: "1 paket lewat jadwal jemput" }).click()
  await expect(main.getByText("Jadwal · Sen, 28 Des 16.00 WIB")).toBeVisible()
  await expect(main.getByText(/^Jemput ulang tidak bisa dipesan dari sini\. Buat tiket pickup di Mengantar, atau antar sendiri ke agen/)).toBeVisible()
  await expect(main.getByText("Surat Jalan belum selesai: 2 paket sudah dipindai")).toBeVisible()
  await expect(main.getByText(/^0 paket/)).toHaveCount(0)
  await expect(page.getByRole("heading", { name: /Riwayat Surat Jalan \(57\)/ })).toBeVisible()
  await expect(main.getByText("Diantar ke agen", { exact: true })).toBeVisible()
  await shot("pickup")
  await page.getByRole("button", { name: "Halaman berikutnya" }).click()
  await expect(main.getByText(/^21 paket · Kurir: Budi/)).toBeVisible()

  await page.getByRole("button", { name: "Lanjutkan Pindai (2)" }).click()
  await expect(page.getByText("Diantar sendiri? Pilih agen di kecamatan yang sama dengan gerai agar paket tidak tertahan di ekspedisi.")).toBeVisible()
  const agent = page.getByRole("button", { name: "Diantar Sendiri ke Agen" })
  await agent.click()
  await expect(page.getByText("2 paket dicatat sudah diantar ke agen?")).toBeVisible()
  await expect(page.getByRole("button", { name: "Ya, Sudah Diantar" })).toBeVisible()
  await shot("pickup-batch")
  await page.getByRole("button", { name: "Batal", exact: true }).click()
  await expect(agent).toBeFocused()

  // A second scan while the first is still being answered is sent too, and a refusal stays beside the later success.
  const sent: string[] = []
  await page.route("**/api/app/pickup/b-spx/scan", async (r) => {
    const { code } = r.request().postDataJSON() as { code: string }
    sent.push(code)
    await new Promise((done) => setTimeout(done, 400))
    const scan = code === "SALAH1" ? { result: "blocked", code: "NOT_FOUND", message: "Paket ini tidak terdaftar di gerai ini.", slug: null } : { result: "added", slug: "aaaaaa3", awb: code, warning: null }
    await r.fulfill({ json: { ok: true, data: { scan, batch } } })
  })
  const box = page.getByLabel("Pindai barcode resi atau QR INV")
  for (const code of ["SALAH1", "SPX0000002"]) {
    await box.fill(code)
    await box.press("Enter")
  }
  await expect(page.getByText("Masuk Surat Jalan: SPX0000002")).toBeVisible()
  await expect(page.getByRole("alert")).toHaveText("Paket ini tidak terdaftar di gerai ini. (SALAH1)")
  expect(sent).toEqual(["SALAH1", "SPX0000002"])

  // A signature or photo covers the parcels listed when it was made: taking one out asks for it again, the driver stays.
  // The photo goes through the browser first, like every other evidence photo: what is not a small JPG or PNG becomes one.
  const photos: Array<string | undefined> = []
  await page.route("**/api/app/media?purpose=evidence", (r) => {
    photos.push(r.request().headers()["content-type"])
    return r.fulfill({ json: { ok: true, data: { id: "foto-1" } } })
  })
  await page.route("**/api/app/pickup/b-spx/unscan", (r) => r.fulfill({ json: { ok: true, data: { batch: { ...batch, scanned_count: 1, items: items.slice(1) } } } }))
  await page.getByLabel("Nama kurir").fill("Budi Kurir")
  await page.locator('input[type="file"]').setInputFiles({ name: "sj.webp", mimeType: "image/png", buffer: PNG_1PX })
  await expect(page.getByText("Foto: sj.webp")).toBeVisible()
  expect(photos).toEqual(["image/jpeg"])
  await page.getByRole("button", { name: "Keluarkan" }).first().click()
  await expect(page.getByRole("alert").filter({ hasText: "Isi Surat Jalan berubah. Minta tanda tangan atau foto ulang." })).toBeVisible()
  await expect(page.getByText("Foto: sj.webp")).toHaveCount(0)
  await expect(page.getByLabel("Nama kurir")).toHaveValue("Budi Kurir")
  // What the last scans said was about the list before it.
  await expect(page.getByText("Masuk Surat Jalan: SPX0000002")).toHaveCount(0)
  await expect(page.getByText("Paket ini tidak terdaftar di gerai ini. (SALAH1)")).toHaveCount(0)

  // Handed over on another device, or here with the answer lost: pressing again shows the closed sheet with its courier.
  await page.route("**/api/app/pickup/b-spx/handover", (r) => r.fulfill(refused("BATCH_CLOSED", "Surat Jalan ini sudah ditutup.")))
  const hand = page.getByRole("button", { name: "Serahkan ke Kurir" })
  // The re-read fails first: the sheet and what was filled in stay, with a way to try again.
  await page.route("**/api/app/pickup/b-spx", (r) => r.abort("failed"))
  await hand.click()
  const stale = page.getByRole("alert").filter({ hasText: "Gagal memperbarui." })
  await expect(stale).toBeVisible()
  await expect(hand).toBeVisible()
  await page.route("**/api/app/pickup/b-spx", (r) => r.fulfill({ json: { ok: true, data: { batch: { ...batch, status: "handed_over", driver_name: "Budi Kurir", handed_over_at: slot } } } }))
  await stale.getByRole("button", { name: "Coba lagi" }).click()
  await expect(page.getByText(/^Diserahkan ke kurir · 2 paket · Kurir: Budi Kurir/)).toBeVisible()
  await expect(page.getByRole("link", { name: "Cetak Surat Jalan" })).toBeVisible()
  await expect(hand).toHaveCount(0)
})

// TASK-1235: the connection drops while the courier waits. The queue stays, with its age, until it can be read again.
test("Pickup: gagal memperbarui tidak menghapus antrean", async ({ page }) => {
  await stubWorkspace(page, "cashier")
  let down = false
  const group = { courier_code: "JT", ready: 3, scanned: 1, weight_gram: 3000, vehicle: "Motor", unpaid: 0, drop_off: 0, next_slot_at: null, next_slot_count: 0, overdue: [], open_batch: "b-jt", pickup_cutoff: null }
  await page.route("**/api/app/pickup", (r) => r.fulfill(down ? { ...refused("TENANT_NOT_READY", "Data gerai sedang diperbarui."), status: 503 } : { json: { ok: true, data: { groups: [group] } } }))
  await page.goto(`${APP}/kiriman?tab=pickup`)
  const main = page.locator("main")
  const start = main.getByRole("button", { name: "Lanjutkan Pindai (1)" })
  const notice = main.getByRole("alert").filter({ hasText: "Gagal memperbarui. Data terakhir" })
  await expect(start).toBeVisible()
  down = true
  await main.getByRole("button", { name: "Perbarui" }).click()
  await expect(notice).toBeVisible()
  await expect(start).toBeVisible()
  down = false
  await notice.getByRole("button", { name: "Coba lagi" }).click()
  await expect(notice).toHaveCount(0)
  await expect(start).toBeVisible()
})

// TASK-1235: each sheet keeps its own scans; one closed meanwhile shows as closed, with the refused parcel still named;
// Anteraja has no agent.
test("Pickup: pindah Surat Jalan saat memindai, ditutup di perangkat lain, Anteraja tanpa agen", async ({ page }) => {
  await stubWorkspace(page, "cashier")
  const sheet = (id: string, courier_code: string, slugs: string[], over: Record<string, unknown> = {}) => ({ id, courier_code, status: "open", scanned_count: slugs.length, driver_name: null, handed_over_at: null, items: slugs.map((slug) => ({ slug, awb: `RESI-${slug}`, recipient: null, weight_gram: 1000, unpaid_warning: 0 })), missing: [], ...over })
  await page.route("**/api/app/pickup/b-ant", (r) => r.fulfill({ json: { ok: true, data: { batch: sheet("b-ant", "anteraja", ["aaaaaa2"]) } } }))
  let jt = sheet("b-jt", "JT", ["aaaaaa3"])
  await page.route("**/api/app/pickup/b-jt", (r) => r.fulfill({ json: { ok: true, data: { batch: jt } } }))
  let answer = () => {}
  const held = new Promise<void>((done) => { answer = done })
  await page.route("**/api/app/pickup/b-ant/scan", async (r) => {
    await held
    await r.fulfill({ json: { ok: true, data: { scan: { result: "added", slug: "aaaaaa4", awb: "RESI-aaaaaa4", warning: null }, batch: sheet("b-ant", "anteraja", ["aaaaaa2", "aaaaaa4"]) } } })
  })
  await page.route("**/api/app/pickup/b-jt/scan", (r) => {
    jt = sheet("b-jt", "JT", ["aaaaaa3"], { status: "handed_over", driver_name: "Budi", handed_over_at: Date.UTC(2026, 11, 29, 7) })
    return r.fulfill(refused("BATCH_CLOSED", "Surat Jalan ini sudah ditutup."))
  })
  let save = () => {}
  const saved = new Promise<void>((done) => { save = done })
  await page.route("**/api/app/pickup/b-jt/handover", async (r) => {
    await saved
    await r.fulfill({ json: { ok: true, data: { batch: jt } } })
  })
  await page.goto(`${APP}/kiriman/pickup/b-ant`)
  await expect(page.getByRole("heading", { name: "Surat Jalan Anteraja" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Serahkan ke Kurir" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Diantar Sendiri ke Agen" })).toHaveCount(0)
  await expect(page.getByText(/^Diantar sendiri\?/)).toHaveCount(0)

  // Another sheet is opened while a scan is still being answered: the next code belongs to the sheet on screen.
  const box = page.getByLabel("Pindai barcode resi atau QR INV")
  const scan = async (code: string) => {
    await box.fill(code)
    await box.press("Enter")
  }
  await scan("RESI-aaaaaa4")
  await expect(page.getByRole("button", { name: "Memindai…" })).toBeVisible()
  await page.evaluate(() => window.history.pushState(null, "", "/kiriman/pickup/b-jt"))
  await expect(page.getByRole("heading", { name: "Surat Jalan J&T" })).toBeVisible()
  await page.getByRole("button", { name: "Serahkan ke Kurir" }).click()
  await scan("RESI-aaaaaa5")
  await expect(page.getByText(/^Diserahkan ke kurir · 1 paket · Kurir: Budi/)).toBeVisible()
  await expect(page.getByRole("link", { name: "Cetak Surat Jalan" })).toBeVisible()
  await expect(box).toHaveCount(0)
  // The handover is answered last: it clears what stood there when the button was pressed, never this newer refusal.
  const reread = page.waitForResponse("**/api/app/pickup/b-jt")
  save()
  await reread
  await expect(page.getByRole("alert")).toHaveText("Surat Jalan ini sudah ditutup. (RESI-aaaaaa5)")
  const late = page.waitForResponse("**/api/app/pickup/b-ant/scan")
  answer()
  await late
  await expect(page.getByRole("heading", { name: "Surat Jalan J&T" })).toBeVisible()
  await expect(page.getByText(/RESI-aaaaaa4/)).toHaveCount(0)
})
