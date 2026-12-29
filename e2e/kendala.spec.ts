import { expect, test } from "./fixtures"
import { APP, lastMail, stubWorkspace, uniqueEmail } from "./helpers"

// TASK-405: Kendala & Klaim — a lost J&T parcel shows under `Bisa Klaim` with a countdown chip; `Ajukan Klaim` takes a note
// and opens a draft with a readable packet; marking it submitted moves the claim on.
test("Kendala & Klaim: paket hilang → hitung mundur → ajukan klaim", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-kendala")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kendala", password: "kendala-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `n${Date.now().toString(36)}`, name: "Gerai Kendala", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })
  await api.post(`${APP}/api/app/dev/provider-status`, { headers: h, data: { slug, category: "LOST" } })

  await page.goto(`${APP}/kiriman?tab=kendala`)
  await page.getByRole("button", { name: /^Bisa Klaim/ }).click()
  await expect(page.getByText(/^Bisa Klaim — sisa \d+ hari$/)).toBeVisible()
  // The claim takes a note (and photos) before it is drafted; the packet is readable text on the same row, never JSON.
  await page.getByRole("button", { name: "Ajukan Klaim" }).click()
  await page.getByLabel("Keterangan (opsional)").fill("Paket tidak bergerak sejak dijemput")
  await page.getByRole("button", { name: "Buat Draf Klaim" }).click()
  await expect(page.getByText("Draf klaim dibuat. Pemilik gerai mengirimnya lewat Siapkan Klaim ke Mengantar.")).toBeVisible()
  await page.getByRole("button", { name: "Paket klaim" }).click()
  const packet = page.getByRole("region", { name: `Paket klaim INV ${slug.toUpperCase()}` })
  await expect(packet.getByText("Keterangan: Paket tidak bergerak sejak dijemput")).toBeVisible()
  await expect(packet.getByRole("button", { name: "Salin Paket Klaim" })).toBeVisible()
  // Claims go through a ticket, and only the owner can send one (spec 04 §4.1).
  await expect(packet.getByText("Tempel di Pesan pada Buat Tiket (khusus pemilik gerai).")).toBeVisible()
  await page.getByRole("button", { name: "Tandai Sudah Diajukan" }).click()
  await page.getByRole("alertdialog", { name: "Klaim sudah dikirim ke Mengantar?" }).getByRole("button", { name: "Ya, Sudah Dikirim" }).click()
  await expect(page.getByText("Klaim hilang: Diajukan")).toBeVisible()
})

// TASK-749: an INV number typed in Ctrl+K opens Detail Kiriman; Beranda shows when it was read; a Beranda age link
// keeps its age on the Kendala list until "Tampilkan semua".
test("Lacak cepat: INV dari Ctrl+K membuka Detail Kiriman; Beranda menulis waktu baca; filter umur Kendala", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop palette")
  const email = uniqueEmail("e2e-lacak")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Lacak", password: "lacak-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `l${Date.now().toString(36)}`, name: "Gerai Lacak", connect: true } })).status()).toBe(201)
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug

  await page.goto(`${APP}/`)
  await expect(page.getByText(/Diperbarui \d{2}\.\d{2}/)).toBeVisible()
  await page.keyboard.press("Control+k")
  await page.getByRole("combobox", { name: "Cari menu atau tugas" }).fill(`INV-${slug.toUpperCase()}`)
  await expect(page.getByRole("option", { name: new RegExp(`Buka INV ${slug.toUpperCase()}`) })).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(new RegExp(`/kiriman/${slug}$`))

  await page.goto(`${APP}/kiriman?tab=kendala&bucket=tidak_bergerak&umur=5%2B`)
  await expect(page.getByText("Tidak bergerak 5 hari lebih")).toBeVisible()
  await page.getByRole("button", { name: "Tampilkan semua" }).click()
  await expect(page.getByText("Tidak bergerak 5 hari lebih")).toHaveCount(0)
  await expect(page).not.toHaveURL(/umur=/)
})

// Spec 04 §3.3: `Selisih Berat` shows the appeal deadline per courier and a message for Mengantar Live Chat. The rows are
// stubbed so every deadline state is on one screen; the real values are proven in the worker test.
test("Selisih Berat: batas banding per ekspedisi dan pesan Live Chat", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-banding")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Banding", password: "banding-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `b${Date.now().toString(36)}`, name: "Gerai Banding", connect: true } })).status()).toBe(201)
  const row = (slug: string, courier: string, weight_appeal: unknown) => ({ slug, awb: `RESI-${slug.toUpperCase()}`, courier, status: "delivered", recipient: "Rina Kartika", last_scan_at: Date.UTC(2026, 11, 20, 3), band: null, reported_lost: false, claim_kind: null, claim_options: [], claim: null, tickets: [], courier_note: null, hold: null, needs: null, adjustment_idr: 7500, actual_weight_gram: 1200, billable_weight_gram: 2000, weight_appeal, conflict_note: null })
  const rows = [
    row("aaaaaa2", "JNE", { state: "dated", deadline: "2027-01-10", days_left: 16 }),
    row("aaaaaa3", "JT", { state: "dated", deadline: "2026-12-05", days_left: -20 }),
    row("aaaaaa4", "lion", { state: "waiting", from: "paket berstatus terkirim atau dikembalikan ke pengirim" }),
    row("aaaaaa5", "anteraja", { state: "unknown" }),
    row("aaaaaa6", "spx", { state: "waiting", from: "paket berstatus terkirim" }),
  ]
  await page.route("**/api/app/exceptions?bucket=selisih_berat*", (r) => r.fulfill({ json: { ok: true, data: { kind: "list", counts: { tidak_bergerak: 0, gagal_antar: 0, selisih_berat: rows.length, bisa_klaim: 0, bertentangan: 0, perlu_tindakan: 0 }, rows } } }))
  await page.goto(`${APP}/kiriman?tab=kendala&bucket=selisih_berat`)
  await expect(page.getByText("Batas banding 10 Jan 2027 · sisa 16 hari")).toBeVisible()
  await expect(page.getByText("Batas banding 5 Des 2026 sudah lewat")).toBeVisible()
  await expect(page.getByText("Batas dihitung setelah paket berstatus terkirim atau dikembalikan ke pengirim")).toBeVisible()
  await expect(page.getByText("Batas tidak diketahui", { exact: true })).toBeVisible()

  const open = (i: number) => page.getByRole("button", { name: "Ajukan Banding" }).nth(i)
  await open(0).click()
  const panel = page.getByRole("region", { name: "Banding selisih berat INV AAAAAA2" })
  await expect(panel.getByText("Nomor resi: RESI-AAAAAA2")).toBeVisible()
  await expect(panel.getByText(/dibaca dari Pusat Bantuan Mengantar pada \d+ \S+ \d{4}/)).toBeVisible()
  await expect(panel.getByRole("link", { name: "Panduan Banding" })).toHaveAttribute("href", /\/\/geraiexpress\.localhost(:\d+)?\/panduan#banding-berat$/)
  await expect(panel).not.toContainText("Rp")
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await panel.getByRole("button", { name: "Salin Pesan" }).click()
  await expect(panel.getByRole("button", { name: "Tersalin" })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Halo Tim Mengantar, saya ingin mengajukan banding selisih berat\.\nNomor resi: RESI-AAAAAA2\n/)
  await open(1).click()
  await expect(page.getByText("Batasnya sudah lewat. Banding masih bisa dicoba lewat Live Chat, tetapi belum tentu diproses.")).toBeVisible()
  await open(3).click()
  await expect(page.getByText("Mengantar tidak menyebut batas untuk ekspedisi ini. Sebaiknya ajukan secepatnya.")).toBeVisible()
  // A returned SPX parcel never reaches `terkirim`, so the panel explains why no date will come.
  await open(4).click()
  await expect(page.getByText("SPX: menurut Mengantar, paket yang dikembalikan ke pengirim tidak ditagih", { exact: false })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  if (info.project.name === "phone-390") for (const b of await panel.locator('[data-slot="button"], a').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/kendala-banding-${info.project.name}.png`, fullPage: true })
})

// Spec 04 §3.2 and §4.7: a row knows its Mengantar tickets. Every answer is stubbed; the server rules are proven in the
// worker tests.
test("Kendala: tiket yang sudah ada, klaim yang mengikuti tiket, keterangan kurir, dan catatan 5 karakter", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const base = { courier: "JT", status: "in_transit", recipient: "Rina Kartika", last_scan_at: Date.UTC(2026, 11, 20, 3), band: null, reported_lost: false, claim_kind: null, claim_options: [], claim: null, tickets: [], courier_note: null, hold: null, needs: null, adjustment_idr: null, actual_weight_gram: 1000, billable_weight_gram: 1000, weight_appeal: null, conflict_note: null }
  const row = (slug: string, over: Record<string, unknown>) => ({ ...base, slug, awb: `RESI-${slug.toUpperCase()}`, ...over })
  const claim_options = [{ kind: "hilang", countdown: { label: "sisa 2 hari", tone: "warn", expired: false, note: null } }]
  const byBucket: Record<string, unknown[]> = {
    gagal_antar: [
      row("aaaaaa2", { status: "undelivery_hold", tickets: [{ ticketId: "TK0000001", type: "order", status: "Replied" }], courier_note: { text: "Alamat tidak lengkap", at: Date.UTC(2026, 11, 21, 2, 30) } }),
      row("aaaaaa3", { status: "undelivery_hold", tickets: [{ ticketId: "TK0000002", type: "damaged", status: "Open" }] }),
      row("aaaaaa4", { status: "undelivery_hold", claim_kind: "rusak", claim_options: [{ kind: "rusak", countdown: { label: "sisa 2 hari", tone: "warn", expired: false, note: null } }], claim: { id: "k0", status: "submitted", ticketId: "TK0000005" }, tickets: [{ ticketId: "TK0000005", type: "damaged", status: "Open" }] }),
    ],
    bisa_klaim: [
      row("bbbbbb2", { claim_kind: "hilang", claim_options, claim: { id: "k1", status: "submitted", ticketId: "TK0000003" }, tickets: [{ ticketId: "TK0000003", type: "damaged", status: "Pending" }] }),
      row("bbbbbb3", { claim_kind: "hilang", claim_options, claim: { id: "k2", status: "submitted", ticketId: null } }),
      row("bbbbbb4", { claim_kind: "hilang", claim_options, claim: { id: "k3", status: "draft", ticketId: null } }),
      row("bbbbbb5", { claim_kind: "hilang", claim_options, tickets: [{ ticketId: "TK0000004", type: "damaged", status: "Open" }] }),
    ],
    bertentangan: [row("cccccc2", { status: "delivered" })],
  }
  await page.route("**/api/app/exceptions?*", (r) => {
    const b = new URL(r.request().url()).searchParams.get("bucket")!
    return r.fulfill({ json: { ok: true, data: { kind: "list", counts: { tidak_bergerak: 0, gagal_antar: 3, selisih_berat: 0, bisa_klaim: 4, bertentangan: 1, perlu_tindakan: 0 }, rows: byBucket[b] ?? [] } } })
  })
  const item = (slug: string) => page.locator("li", { hasText: `INV ${slug.toUpperCase()}` })
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    if (info.project.name === "phone-390") for (const b of await page.locator('main li [data-slot="button"]:visible').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/kendala-${name}-${info.project.name}.png`, fullPage: true })
  }

  await page.goto(`${APP}/kiriman?tab=kendala&bucket=gagal_antar`)
  await expect(item("aaaaaa2").getByText(/^Keterangan kurir: Alamat tidak lengkap · 21 Des/)).toBeVisible()
  await expect(item("aaaaaa2").getByRole("link", { name: "Lihat Tiket · Perlu Dibalas" })).toHaveAttribute("href", "/tiket/TK0000001")
  await expect(item("aaaaaa2").getByRole("button", { name: "Buat Tiket" })).toHaveCount(0)
  // A ticket of another type does not answer this problem.
  await expect(item("aaaaaa3").getByText("Keterangan belum dikirim ekspedisi. Buka INV lalu tekan Sinkronkan Status.")).toBeVisible()
  await expect(item("aaaaaa3").getByRole("button", { name: "Buat Tiket" })).toBeVisible()
  await expect(item("aaaaaa3").getByRole("link", { name: /^Lihat Tiket/ })).toHaveCount(0)
  await expect(item("aaaaaa4").getByRole("link", { name: "Lihat Tiket", exact: true })).toHaveAttribute("href", "/tiket/TK0000005")
  await shot("gagal-antar")

  await page.goto(`${APP}/kiriman?tab=kendala&bucket=bisa_klaim`)
  const followed = item("bbbbbb2")
  await expect(followed.getByText("Klaim hilang: Diajukan")).toBeVisible()
  await expect(followed.getByRole("link", { name: "Lihat Tiket · Sedang Diproses" })).toHaveAttribute("href", "/tiket/TK0000003")
  for (const name of ["Buat Tiket", "Disetujui", "Ditolak", "Tandai Sudah Diajukan"]) await expect(followed.getByRole("button", { name })).toHaveCount(0)
  await expect(followed.getByText(/^Bisa Klaim/)).toHaveCount(0)
  // A claim filed outside the API keeps its manual steps.
  await expect(item("bbbbbb3").getByRole("button", { name: "Disetujui" })).toBeVisible()
  await expect(item("bbbbbb3").getByRole("button", { name: "Ditolak" })).toBeVisible()
  await expect(item("bbbbbb4").getByRole("button", { name: "Tandai Sudah Diajukan" })).toBeVisible()
  await expect(item("bbbbbb5").getByRole("button", { name: "Ajukan Klaim" })).toHaveCount(0)
  await shot("bisa-klaim")

  await page.goto(`${APP}/kiriman?tab=kendala&bucket=bertentangan`)
  const note = item("cccccc2").getByLabel("Catatan pengecekan (min. 5 karakter)")
  const save = item("cccccc2").getByRole("button", { name: "Simpan & Tutup" })
  await note.fill("abcd ")
  await expect(save).toBeDisabled()
  await note.fill("abcde")
  await expect(save).toBeEnabled()
})

// Spec 04 §3 (FACTS-02 to FACTS-16, DESK-02 to DESK-15): what each row says and offers. Stubbed rows; the rules behind them
// are proven in the worker tests.
test("Kendala: laporan hilang, batas lewat, retur terbuka, lunas tanpa resi, batal setelah diserahkan, waktu tahan", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const cd = (label: string, tone: string, expired = false, note: string | null = null, closable = expired) => ({ label, tone, expired, closable, note })
  const LATE = cd("Kedaluwarsa", "danger", true)
  const base = { courier: "JT", status: "undelivery_hold", recipient: "Rina Kartika", last_scan_at: Date.UTC(2026, 11, 20, 3), band: null, reported_lost: false, claim_kind: null, claim_options: [], claim: null, tickets: [], courier_note: null, hold: null, needs: null, adjustment_idr: null, actual_weight_gram: 1000, billable_weight_gram: 1000, weight_appeal: null, conflict_note: null }
  const row = (slug: string, over: Record<string, unknown>) => ({ ...base, slug, awb: `RESI-${slug.toUpperCase()}`, ...over })
  const one = (kind: string, countdown: unknown) => ({ claim_kind: kind, claim_options: [{ kind, countdown }] })
  const lost = row("aaaaaa2", { reported_lost: true, ...one("hilang", cd("sisa 2 hari", "safe")) })
  const byBucket: Record<string, unknown[]> = {
    bisa_klaim: [
      lost,
      row("aaaaaa3", { ...one("hilang", LATE), claim: { id: "k3", status: "expired", ticketId: null, refunded: false } }),
      row("aaaaaa4", { status: "rts_at_gerai", claim_kind: "isi_kurang", claim_options: [{ kind: "isi_kurang", countdown: cd("Mungkin sudah lewat", "warn", false, "Isi kosong atau kurang di J&T: sampai 30 hari") }, { kind: "rusak", countdown: LATE }] }),
      row("aaaaaa5", { ...one("hilang", cd("sisa 2 hari", "safe")), claim: { id: "k5", status: "approved", ticketId: null, refunded: false } }),
      row("aaaaaa6", { courier: "spx", ...one("rusak", cd("Batas dihitung setelah paket berstatus kembali.", "muted")) }),
      row("aaaaaa7", { ...one("hilang", LATE) }),
      row("aaaaaa8", { courier: "SiCepat", status: "rts_at_gerai", ...one("rusak", cd("Mungkin sudah lewat", "warn", false, "Hari libur nasional belum dihitung. Tanyakan ke Live Chat Mengantar.", true)) }),
    ],
    gagal_antar: [
      row("bbbbbb2", { hold: { until: 1, label: "Perkiraan batas instruksi: 28 Des", tone: "warn" } }),
      row("bbbbbb4", { ...one("rusak", LATE), claim: { id: "k8", status: "paid", ticketId: null, refunded: false } }),
      row("bbbbbb5", { ...one("rusak", LATE), claim: { id: "k9", status: "paid", ticketId: null, refunded: true } }),
      row("bbbbbb3", { courier: "spx", hold: { until: null, label: "SPX menahan 5 hari setelah gagal ketiga, atau sejak penerima menolak.", tone: "muted" } }),
    ],
    perlu_tindakan: [row("cccccc2", { status: "draft", awb: null, last_scan_at: null, needs: "paid_unissued" }), row("cccccc3", { status: "cancelled", needs: "cancelled_after_handover" })],
  }
  const sent: Array<{ path: string; body: unknown }> = []
  await page.route("**/api/app/exceptions?*", (r) => {
    const q = new URL(r.request().url()).searchParams
    const rows = q.get("perlu") === "ajukan" ? [lost] : (byBucket[q.get("bucket")!] ?? [])
    return r.fulfill({ json: { ok: true, data: { kind: "list", counts: { tidak_bergerak: 0, gagal_antar: 2, selisih_berat: 0, bisa_klaim: 7, bertentangan: 0, perlu_tindakan: 2 }, rows } } })
  })
  for (const glob of ["**/api/app/claims/*/status", "**/api/app/shipments/*/claim", "**/api/app/shipments/*/claim/close"])
    await page.route(glob, (r) => {
      sent.push({ path: new URL(r.request().url()).pathname.replace("/api/app", ""), body: r.request().postDataJSON() })
      return r.fulfill({ json: { ok: true, data: { kind: "moved" } } })
    })
  const item = (slug: string) => page.locator("li", { hasText: `INV ${slug.toUpperCase()}` })
  const confirm = (name: string) => page.getByRole("alertdialog").getByRole("button", { name }).click()
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    if (info.project.name === "phone-390") for (const b of await page.locator('main li [data-slot="button"]:visible').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/kendala-${name}-${info.project.name}.png`, fullPage: true })
  }

  // Beranda opens exactly the claims that still have to be filed; `Tampilkan semua` opens the whole bucket.
  await page.goto(`${APP}/kiriman?tab=kendala&bucket=bisa_klaim&perlu=ajukan`)
  await expect(page.getByText("Klaim belum diajukan", { exact: true })).toBeVisible()
  await expect(item("aaaaaa2").getByText("Kurir melaporkan paket hilang. Ajukan klaim sebelum batas waktunya.")).toBeVisible()
  await expect(item("aaaaaa3")).toHaveCount(0)
  await page.getByRole("button", { name: "Tampilkan semua" }).click()
  await expect(page).not.toHaveURL(/perlu=/)

  const late = item("aaaaaa3")
  await expect(late.getByText("Batas waktu sudah lewat. Tandai hanya bila tiket klaim sudah dikirim ke Mengantar.")).toBeVisible()
  await late.getByRole("button", { name: "Tandai Sudah Diajukan" }).click()
  await confirm("Ya, Sudah Dikirim")
  await expect.poll(() => sent.at(-1)).toEqual({ path: "/claims/k3/status", body: { status: "submitted" } })

  // Never claimed and late: only closing is left (and `Buat Tiket`).
  await expect(item("aaaaaa7").getByRole("button", { name: "Ajukan Klaim" })).toHaveCount(0)
  await item("aaaaaa7").getByRole("button", { name: "Tutup, Tidak Diklaim" }).click()
  await confirm("Ya, Tutup")
  await expect.poll(() => sent.at(-1)).toEqual({ path: "/shipments/aaaaaa7/claim/close", body: { kind: "hilang" } })

  // Perhaps late (working days): it can still be filed, and the owner may end it.
  await expect(item("aaaaaa8").getByText("Hari libur nasional belum dihitung. Tanyakan ke Live Chat Mengantar.")).toBeVisible()
  await expect(item("aaaaaa8").getByRole("button", { name: "Ajukan Klaim" })).toBeVisible()
  await item("aaaaaa8").getByRole("button", { name: "Tutup, Tidak Diklaim" }).click()
  await expect(page.getByText("Batas waktu klaim INV AAAAAA8 mungkin sudah lewat. Kiriman ini dicatat Tidak diklaim dan keluar dari Bisa Klaim.")).toBeVisible()
  await confirm("Ya, Tutup")
  await expect.poll(() => sent.at(-1)).toEqual({ path: "/shipments/aaaaaa8/claim/close", body: { kind: "rusak" } })

  await item("aaaaaa5").getByRole("button", { name: "Tandai Sudah Dibayar" }).click()
  await expect(page.getByText("Catat bahwa ganti rugi INV AAAAAA5 sudah diterima di saldo Mengantar. Catatan ini tidak mengubah saldo.")).toBeVisible()
  await confirm("Ya, Sudah Dibayar")
  await expect.poll(() => sent.at(-1)).toEqual({ path: "/claims/k5/status", body: { status: "paid" } })

  const opened = item("aaaaaa4")
  await expect(opened.getByText("Isi Kurang — Mungkin sudah lewat")).toBeVisible()
  await expect(opened.getByText("Rusak — Kedaluwarsa")).toBeVisible()
  await expect(opened.getByText("Isi kosong atau kurang di J&T: sampai 30 hari")).toBeVisible()
  await expect(opened.getByRole("button", { name: "Rusak" })).toHaveCount(0)
  await expect(opened.getByRole("button", { name: "Tutup, Tidak Diklaim" })).toHaveCount(0)
  await shot("klaim-batas")
  await opened.getByRole("button", { name: "Isi Kurang" }).click()
  await expect(opened.getByText(/video unboxing/)).toHaveCount(0)
  await opened.getByRole("button", { name: "Buat Draf Klaim" }).click()
  await expect.poll(() => sent.at(-1)).toEqual({ path: "/shipments/aaaaaa4/claim", body: { kind: "isi_kurang", evidenceIds: [] } })

  await expect(item("aaaaaa6").getByText("Batas dihitung setelah paket berstatus kembali.")).toBeVisible()
  await item("aaaaaa6").getByRole("button", { name: "Ajukan Klaim" }).click()
  await expect(item("aaaaaa6").getByText("Laporkan paling lambat 3 hari setelah paket diterima. Siapkan video unboxing (MP4/MOV, maks. 10 MB) untuk dilampirkan di Buat Tiket.")).toBeVisible()
  await shot("klaim-rusak")

  await page.goto(`${APP}/kiriman?tab=kendala&bucket=gagal_antar`)
  await expect(item("bbbbbb2").getByText("Perkiraan batas instruksi: 28 Des")).toBeVisible()
  await expect(item("bbbbbb3").getByText("SPX menahan 5 hari setelah gagal ketiga, atau sejak penerima menolak.")).toBeVisible()
  // Paid by the owner's own note never looks like Mengantar's refund.
  await expect(item("bbbbbb4").getByText("Klaim rusak: Dibayar (dicatat pemilik)", { exact: true })).toBeVisible()
  await expect(item("bbbbbb5").getByText("Klaim rusak: Dibayar", { exact: true })).toBeVisible()
  await shot("waktu-tahan")

  await page.goto(`${APP}/kiriman?tab=kendala&bucket=perlu_tindakan`)
  await expect(item("cccccc2").getByText("Sudah dibayar, resi belum terbit")).toBeVisible()
  await expect(item("cccccc2").getByRole("link", { name: "Buka & Terbitkan" })).toHaveAttribute("href", "/kiriman/cccccc2")
  await expect(item("cccccc3").getByText(/^Ekspedisi membatalkan kiriman ini setelah paket diserahkan\..* pindai di Meja Retur\.$/)).toBeVisible()
  await expect(item("cccccc3").getByRole("button", { name: "Buat Tiket" })).toBeVisible()
  await shot("perlu-tindakan")
})

// PRD-01 / DESK-02 with real rows: Beranda counts the lost parcel, the failed
// delivery and the paid INV without a resi, and each row opens its list.
test("Beranda: klaim belum diajukan, gagal diantar dan lunas tanpa resi membuka daftarnya", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-mendesak")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Mendesak", password: "mendesak-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `m${Date.now().toString(36)}`, name: "Gerai Mendesak", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const inv = async () => {
    const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
    await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
    return slug
  }
  for (const category of ["LOST", "UNDELIVERED"]) {
    const slug = await inv()
    await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })
    await api.post(`${APP}/api/app/dev/provider-status`, { headers: h, data: { slug, category } })
  }
  const paid = await inv()
  expect((await api.post(`${APP}/api/app/shipments/${paid}/payment`, { headers: { ...h, "idempotency-key": `e2e-${paid}` }, data: { method: "qris" } })).status()).toBe(200)

  await page.goto(`${APP}/`)
  await expect(page.getByText("Semua beres", { exact: false })).toHaveCount(0)
  await expect(page.getByRole("link", { name: /^Klaim belum diajukan\s*1$/ })).toHaveAttribute("href", /bucket=bisa_klaim&perlu=ajukan/)
  await expect(page.getByRole("link", { name: /^Gagal diantar\s*1$/ })).toHaveAttribute("href", /bucket=gagal_antar/)
  await expect(page.getByRole("link", { name: /^Kiriman perlu tindakan\s*1$/ })).toBeVisible()
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/beranda-mendesak-${info.project.name}.png`, fullPage: true })
  await page.getByRole("link", { name: /^Klaim belum diajukan/ }).click()
  await expect(page.locator("main li", { hasText: "INV " })).toHaveCount(1)
  await page.goto(`${APP}/kiriman?tab=semua`)
  await expect(page.getByText("Sudah dibayar, resi belum terbit").filter({ visible: true })).toHaveCount(1)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/kiriman-lunas-${info.project.name}.png`, fullPage: true })
})
