import { expect, test } from "./fixtures"
import { createHmac } from "node:crypto"
import type { APIRequestContext, Locator, Page } from "@playwright/test"
import { APP, OWNER, isPhone, lastMail, opsToken, uniqueEmail, sideways } from "./helpers"

// Sistem & Audit, Pengawasan and Gerai: what the Super Admin reads and does about alerts, Mengantar, email, the audit log,
// one gerai's condition and its owner. Answers are stubbed; what they contain is proven in apps/worker/test/admin.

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
  const email = uniqueEmail("e2e-sistem")
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await request.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { code } = await lastMail(request, email, "signup_otp")
  const { ticket } = ((await (await request.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code } })).json()) as { data: { ticket: string } }).data
  await request.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Admin Sistem", password: "admin-e2e-kuat-3" } })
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

const noSideScroll = async (page: Page) => expect(await sideways(page)).toBeLessThanOrEqual(0)
/** Phone targets are at least 44 px high. */
const tall = async (...targets: Locator[]) => {
  for (const t of targets) expect((await t.boundingBox())!.height, String(t)).toBeGreaterThanOrEqual(44)
}
const ok = (data: unknown) => ({ json: { ok: true, data } })
const STALE = { status: 401, json: { ok: false, error: { code: "TOTP_RECENT_REQUIRED", message: "Konfirmasi ulang TOTP untuk melanjutkan.", field_errors: {} } } }
const collect = (page: Page) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  return errors
}

const alertRow = (base: string, o: Record<string, unknown> = {}) => ({ base, drill: false, firing: false, lastAt: Date.UTC(2026, 11, 20, 3), count: 1, scopes: [], ...o })
const ALERTS = [
  alertRow("finance_sync_age", { firing: true, count: 12 }),
  alertRow("seller_key_rejected", { count: 3, scopes: [{ slug: "contoh-a", name: "Gerai Contoh A", host: null }, { slug: null, name: null, host: null }] }),
  alertRow("hostname_moved", { scopes: [{ slug: "contoh-b", name: "Gerai Contoh B", host: "paket.contoh-b.test" }] }),
  alertRow("email_bounce_rate"),
  alertRow("discount_overdue"),
  alertRow("hostname_quota"),
  alertRow("relay_down", { drill: true }),
]
const RESOLVED = ["Antrean Kiriman", "Diskon di Mengantar", "Cadangan Harian Gerai", "Kanal Peringatan"].map((title, i) => ({ id: `s${i}`, title, since: Date.UTC(2026, 11, 19, 3), resolvedAt: Date.UTC(2026, 11, 20 - i, 3) }))
const calls = (o: Record<string, number> = {}) => ({ total: 0, ok: 0, timeout: 0, error: 0, refused: 0, ip: 0, limited: 0, rejected: 0, ...o })
const HOUR = calls({ total: 1240, ok: 1200, timeout: 10, error: 6, refused: 14, rejected: 10 })

test("Kesehatan: alerts of the week, the test message, calls to Mengantar and one person's emails", async ({ page, request }, info) => {
  const errors = collect(page)
  await signIn(page, request)
  await page.route("**/api/owner/overview", async (r) => {
    const res = await r.fetch()
    const b = (await res.json()) as { data: { kpi: Record<string, unknown>; alerts: unknown } }
    b.data.alerts = ALERTS
    b.data.kpi.email_failed_7d = 3
    Object.assign(b.data, { resolved: RESOLVED })
    await r.fulfill({ response: res, json: b })
  })
  await page.route("**/api/owner/sistem/kesehatan", async (r) => {
    const res = await r.fetch()
    const b = (await res.json()) as { data: Record<string, unknown> }
    b.data.resolved = RESOLVED
    await r.fulfill({ response: res, json: b })
  })
  await page.route("**/api/owner/sistem/peringatan", (r) => r.fulfill(ok({ items: ALERTS })))
  let apiReads = 0
  await page.route("**/api/owner/sistem/api-mengantar", (r) => {
    apiReads++
    return r.fulfill(ok({ hour: HOUR, day: calls({ total: 12, ok: 12 }), groups: [{ group: "ongkir", hour: HOUR, day: HOUR }, { group: "lainnya", hour: calls(), day: calls({ total: 2, ok: 2 }) }], refused: [{ slug: "contoh-a", name: "Gerai Contoh A", hour: 14, day: 20 }] }))
  })
  await page.route("**/api/owner/sistem/email", (r) =>
    r.fulfill(ok({ items: [{ template: "signup_otp", state: "sent", code: null, n: 40 }, { template: "signup_otp", state: "expired", code: "SUPERSEDED", n: 2 }, { template: "password_reset", state: "suppressed", code: "E_DELIVERY_FAILED", n: 3 }] })),
  )

  // Ringkasan: what still goes on is first; the rest is one press away.
  await page.goto(OWNER)
  const attention = page.getByRole("region", { name: "Perlu perhatian" })
  await expect(attention.getByRole("link").first()).toContainText("Sinkron keuangan terlambat")
  await expect(attention.getByRole("link").first()).toContainText("Masih terjadi")
  // What recovered stands under the work, three at most, with its time in WIB.
  const resolved = attention.getByRole("list", { name: "Sudah beres" }).getByRole("listitem")
  await expect(resolved).toHaveCount(3)
  await expect(resolved.first()).toHaveText(/Antrean Kiriman sudah beres.*20 Des 2026.*10\.00 WIB/)
  await page.screenshot({ path: info.outputPath("ringkasan.png"), fullPage: true })
  await attention.getByRole("link", { name: /3 email gagal atau terpental \(7 hari\)/ }).click()
  await expect(page).toHaveURL(/\/sistem#email$/)
  await expect(page.getByRole("heading", { name: "Email 7 hari" })).toBeInViewport()
  await page.goBack()
  await attention.getByRole("link", { name: "Lihat semua peringatan" }).click()
  const list = page.getByRole("list", { name: "Peringatan 7 hari" })
  await expect(list).toBeInViewport()
  await expect(list.getByRole("listitem")).toHaveCount(7)
  await expect(list.getByRole("listitem").first()).toContainText("Masih terjadi")
  await expect(list.getByText("Masih terjadi")).toHaveCount(1)
  await expect(list.getByText("Uji alert: Relay Partner tidak terjangkau")).toBeVisible()
  await expect(list.getByText("Gerai sudah tidak ada")).toHaveCount(1)
  await expect(list.getByText("paket.contoh-b.test")).toBeVisible()
  await expect(list.getByRole("link", { name: "Gerai Contoh A", exact: true })).toHaveAttribute("href", "/gerai/contoh-a")
  await expect(page.getByText("Pemantau luar mengirim peringatannya sendiri")).toBeVisible()
  await expect(page.getByRole("list", { name: "Sudah beres" }).getByRole("listitem")).toHaveCount(4)

  // The test message says what happened to it.
  const answers = ["sent", "suppressed", "failed", "not_configured"]
  await page.route("**/api/owner/sistem/peringatan/uji", (r) => r.fulfill(ok({ outcome: answers.shift(), waitMinutes: 30 })))
  for (const text of ["Terkirim", "Uji terakhir belum 30 menit", "Gagal dikirim", "Webhook belum dipasang"]) {
    await page.getByRole("button", { name: "Kirim Uji Peringatan" }).click()
    await page.getByRole("dialog").getByLabel(/Alasan/).fill("memastikan kanal peringatan")
    await page.getByRole("dialog").getByRole("button", { name: "Kirim uji" }).click()
    await expect(page.getByRole("status").filter({ hasText: text })).toBeVisible()
  }

  // Mengantar: refused keys and inputs are answers, a small sample gives no percentage.
  const api = page.getByRole("region", { name: "API Publik Mengantar, 1 jam terakhir" })
  await expect(api.getByText("Dijawab 98,7% dari 1.240 panggilan", { exact: true })).toBeVisible()
  await expect(api.getByText("24 jam: Belum cukup data (12 panggilan)")).toBeVisible()
  await expect(api.getByText("IP ditolak")).toHaveCount(0)
  await expect(api.getByText("Dihitung dari panggilan sistem ini, bukan status resmi Mengantar.")).toBeVisible()
  expect(apiReads).toBeLessThanOrEqual(2)

  // One person's emails: the address is in no URL and not in what waits for a TOTP step-up.
  const urls: string[] = []
  page.on("request", (q) => urls.push(q.url()))
  const mail = page.getByRole("region", { name: "Email 7 hari" })
  await expect(mail.getByText("Digantikan email yang lebih baru").filter({ visible: true })).toBeVisible()
  await expect(mail.getByText("Terpental", { exact: true }).filter({ visible: true })).toBeVisible()
  const sentAt = Date.now()
  const found = { items: [{ template: "signup_otp", state: "sent", code: null, createdAt: sentAt, sentAt }, { template: "signup_otp", state: "expired", code: "EXPIRED", createdAt: sentAt - 60_000, sentAt: null }], blockedAt: sentAt - 3_600_000 }
  await page.route("**/api/owner/sistem/email/cari", (r) => r.fulfill(ok((r.request().postDataJSON() as { email: string }).email.startsWith("kosong") ? { items: [], blockedAt: null } : found)))
  const releases: unknown[] = []
  await page.route("**/api/owner/sistem/email/buka-blokir", (r) => {
    releases.push(r.request().postDataJSON())
    return releases.length === 1 ? r.fulfill(ok({ released: true })) : r.fulfill({ status: 429, json: { ok: false, error: { code: "RELEASE_LIMITED", message: "Blokir alamat ini sudah dibuka dalam 24 jam terakhir. Coba lagi besok.", field_errors: {} } } })
  })
  const address = mail.getByLabel("Alamat email")
  const check = mail.getByRole("button", { name: "Cek Email" })
  await address.fill("orang.uji@contoh.test")
  await expect(check).toBeDisabled()
  await mail.getByLabel(/Alasan/).fill("tidak menerima kode")
  await check.click()
  await expect(mail.getByText(/^Diterima layanan email pukul \d{2}\.\d{2} WIB\. Minta cek folder spam\.$/)).toBeVisible()
  await expect(mail.getByText("Kedaluwarsa sebelum terkirim")).toBeVisible()
  await expect(mail.getByText("Alamat ini pernah terpental dan diblokir")).toBeVisible()
  await expect(mail.getByText(/Setelah dibuka, email berikutnya akan dicoba lagi\. Bila terpental, alamat ini diblokir kembali\./)).toBeVisible()
  const open = mail.getByRole("button", { name: "Buka blokir alamat ini" })
  if (isPhone(info)) await tall(check, open, address, page.getByRole("button", { name: "Kirim Uji Peringatan" }), list.getByRole("link").first(), list.getByRole("link", { name: "Gerai Contoh A", exact: true }))
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("kesehatan.png"), fullPage: true })
  await open.click()
  await expect(mail.getByRole("status").filter({ hasText: "Blokir dibuka" })).toBeVisible()
  await expect(open).toHaveCount(0)
  expect(releases[0]).toEqual({ email: "orang.uji@contoh.test", reason: "tidak menerima kode" })
  await check.click()
  await open.click()
  await expect(mail.getByRole("alert")).toContainText("dalam 24 jam terakhir")
  await address.fill("kosong@contoh.test")
  await check.click()
  await expect(mail.getByText("Tidak ada email ke alamat ini dalam 90 hari")).toBeVisible()
  await expect(mail.getByText("orang.uji@contoh.test")).toHaveCount(0)
  await page.unroute("**/api/owner/sistem/email/cari")
  await page.route("**/api/owner/sistem/email/cari", (r) => r.fulfill(STALE))
  await check.click()
  await expect(page).toHaveURL(`${OWNER}/totp?mode=required`)
  expect(await page.evaluate(() => JSON.stringify({ ...window.sessionStorage }))).not.toContain("contoh.test")
  expect(urls.filter((u) => /contoh\.test|contoh%2Etest|%40/.test(u))).toEqual([])
  expect(errors).toEqual([])
})

test("Log Audit: details in place, period in the URL, and the filters survive the TOTP step-up", async ({ page, request }, info) => {
  const errors = collect(page)
  const secret = await signIn(page, request)
  const row = (id: string, o: Record<string, unknown>) => ({ id, at: Date.UTC(2026, 11, 20, 3), actor_type: "super_admin", actor_name: "Admin Sistem", tenant_slug: null, action: "audit.read", target_type: null, reason: null, detail: null, ...o })
  const bps = (name: string, from: number | null, to: number) => ({ key: "assignedBps", name, from, to, unit: "bps" })
  const items = [
    row("a1", { action: "pricing.rule_update", tenant_slug: "contoh-a", reason: "permintaan gerai", detail: { changes: [bps("JNE Reguler", 2500, 2200)], more: 0, fields: [], facts: [] } }),
    row("a2", { action: "pricing.rule_bulk_preset", detail: { changes: Array.from({ length: 10 }, (_, i) => bps(`Layanan ${i}`, null, 2000)), more: 4, fields: [], facts: [] } }),
    row("a3", { action: "platform.mengantar_config_updated", detail: { changes: [], more: 0, fields: ["relay_url"], facts: [] } }),
    row("a4", {}),
  ]
  const asked: string[] = []
  let stale = false
  let empty = false
  await page.route("**/api/owner/sistem/audit**", (r) => {
    asked.push(new URL(r.request().url()).search)
    if (stale) return r.fulfill(STALE)
    return r.fulfill(ok({ items: empty ? [] : items, hasMore: false }))
  })
  await page.goto(`${OWNER}/sistem?tab=audit`)
  const shown = (text: string) => page.getByText(text, { exact: true }).filter({ visible: true })
  const opener = (name: string) => page.getByRole("button", { name }).filter({ visible: true })
  await expect(opener("Lihat rincian")).toHaveCount(3)
  await expect(shown("JNE Reguler: 25% menjadi 22%")).toHaveCount(0)
  if (isPhone(info)) await tall(opener("Lihat rincian: Diskon gerai diubah"), page.getByRole("link", { name: "contoh-a" }).filter({ visible: true }), page.getByLabel("Alamat gerai"), page.getByLabel("Periode"))
  await opener("Lihat rincian: Diskon gerai diubah").click()
  await expect(shown("JNE Reguler: 25% menjadi 22%")).toBeVisible()
  await opener("Lihat rincian: Aturan Diskon diterapkan ke gerai").click()
  await expect(shown("dan 4 lainnya")).toBeVisible()
  await opener("Lihat rincian: Konfigurasi Mengantar diubah").click()
  await expect(shown("Isian yang diubah: relay_url")).toBeVisible()
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("audit.png"), fullPage: true })

  const pick = async (name: string) => {
    await page.getByLabel("Periode").click()
    await page.getByRole("option", { name, exact: true }).click()
  }
  // An address the URL cannot carry is refused, never dropped in favour of every gerai.
  const before = asked.length
  await page.getByLabel("Alamat gerai").fill("Gerai Contoh")
  await page.getByRole("button", { name: "Terapkan", exact: true }).click()
  await expect(page.getByText("Isi alamat gerai saja, misalnya berkahjaya.")).toBeVisible()
  expect(asked).toHaveLength(before)
  await pick("7 hari")
  await page.getByLabel("Alamat gerai").fill("Contoh-A")
  await page.getByRole("button", { name: "Terapkan", exact: true }).click()
  await expect(page).toHaveURL(/tab=audit.*gerai=contoh-a.*periode=7h/)
  await expect.poll(() => asked.at(-1)).toMatch(/tenant=contoh-a&dari=\d{4}-\d{2}-\d{2}&sampai=/)

  // Chosen days: the shared Calendar opens in place, never a platform date field.
  await pick("Pilih tanggal")
  await expect(page.getByRole("button", { name: "Terapkan", exact: true })).toBeDisabled()
  const grid = page.getByRole("grid")
  await expect(grid).toBeVisible()
  await expect(page.locator('input[type="date"], select:visible')).toHaveCount(0)
  await page.getByRole("button", { name: /bulan sebelumnya/i }).click()
  const day = (n: number) => grid.getByRole("gridcell").filter({ hasNot: page.locator("[data-outside]") }).getByRole("button").filter({ hasText: new RegExp(`^${n}$`) }).first()
  if (isPhone(info)) await tall(day(12))
  await day(12).click()
  await day(10).click()
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("audit-tanggal.png"), fullPage: true })
  empty = true
  await page.getByRole("button", { name: "Terapkan", exact: true }).click()
  await expect(page).toHaveURL(/dari=\d{4}-\d{2}-10&sampai=\d{4}-\d{2}-12/)
  await expect(page.getByText("Tidak ada catatan pada periode ini.")).toBeVisible()
  await expect(grid).toHaveCount(0)
  const url = page.url()

  stale = true
  await page.reload()
  await page.getByRole("button", { name: "Verifikasi TOTP" }).click()
  await expect(page).toHaveURL(`${OWNER}/totp?mode=required`)
  stale = false
  await page.getByLabel("Kode TOTP").fill(totp(secret, Date.now() + 30_000))
  await page.getByRole("button", { name: "Verifikasi" }).click()
  await expect(page).toHaveURL(url)
  await expect(page.getByLabel("Alamat gerai")).toHaveValue("contoh-a")
  expect(asked.at(-1)).toMatch(/tenant=contoh-a&dari=\d{4}-\d{2}-10&sampai=\d{4}-\d{2}-12/)
  expect(errors).toEqual([])
})

test("Pengawasan and Gerai: condition per gerai on request, owner contact, refused applications", async ({ page, request }, info) => {
  const errors = collect(page)
  const secret = await signIn(page, request)
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: {} })).status()).toBe(201)
  const now = Date.now()
  const health = { connected: true, financeOkAt: now, financeSince: now, financeError: null, oldestInboxAt: null, failedStreak: false, discrepancies: 0, ticketsReplied: 0, ticketsReadAt: now, claimsDue: 0 }
  let reads = 0
  await page.route("**/api/owner/pengawasan/kondisi", (r) => {
    reads++
    return r.fulfill(ok({ checkedAt: now, items: [
      { slug: "contoh-a", name: "Gerai Contoh A", trouble: ["keuangan", "tiket"], health: { ...health, financeOkAt: now - 3 * 3_600_000 - 1000, ticketsReplied: 2, ticketsReadAt: now - 30 * 60_000 } },
      { slug: "contoh-b", name: "Gerai Contoh B", trouble: [], health: null },
      { slug: "contoh-c", name: "Gerai Contoh C", trouble: [], health },
    ] }))
  })
  await page.goto(`${OWNER}/pengawasan`)
  const card = page.getByRole("region", { name: "Kondisi per Gerai" })
  await expect(card.getByText("Belum diperiksa", { exact: true })).toBeVisible()
  expect(reads).toBe(0)
  await card.getByRole("button", { name: "Periksa Kondisi Gerai" }).click()
  const seen = (text: string) => card.getByText(text, { exact: true }).filter({ visible: true })
  await expect(seen("Keuangan 3 jam lalu")).toBeVisible()
  await expect(seen("2 tiket perlu dibalas, per 30 menit lalu")).toBeVisible()
  await expect(seen("Belum terbaca")).toBeVisible()
  await expect(seen("Gerai Contoh C")).toHaveCount(0)
  await expect(card.getByRole("button", { name: "Perlu dicek (2)" })).toHaveAttribute("aria-pressed", "true")
  if (isPhone(info)) await tall(card.getByRole("button", { name: "Tiket perlu dibalas (1)" }), seen("Gerai Contoh A"), card.getByRole("button", { name: "Periksa Kondisi Gerai" }))
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("kondisi.png"), fullPage: true })
  await card.getByRole("button", { name: "Tiket perlu dibalas (1)" }).click()
  await expect(seen("Gerai Contoh B")).toHaveCount(0)
  await card.getByRole("button", { name: "Klaim mendekati batas (0)" }).click()
  // One gerai did not answer: an empty filter never reads as "all well".
  await expect(card.getByText("Tidak ada gerai di saringan ini.")).toBeVisible()
  await expect(card.getByText(/^1 gerai belum terbaca/)).toBeVisible()
  await expect(card.getByText("Tidak ada gerai yang perlu dicek.")).toHaveCount(0)

  // Contact: nothing before the press; a stale TOTP comes back to the same gerai.
  let stale = true
  let owner: unknown = { name: "Ani Contoh", email: "ani@contoh.test", whatsapp: "0812-3456-7890", approvedAt: 1 }
  await page.route("**/api/owner/gerai/demo/kontak", (r) => r.fulfill(stale ? STALE : ok({ owner })))
  await page.goto(`${OWNER}/gerai/demo`)
  const contact = page.getByRole("region").filter({ has: page.getByRole("heading", { name: "Pemilik gerai" }) })
  await expect(contact.getByRole("button", { name: "Tampilkan Kontak" })).toBeVisible()
  await expect(page.getByText("ani@contoh.test")).toHaveCount(0)
  await contact.getByRole("button", { name: "Tampilkan Kontak" }).click()
  await expect(page).toHaveURL(`${OWNER}/totp?mode=required`)
  stale = false
  await page.getByLabel("Kode TOTP").fill(totp(secret, Date.now() + 30_000))
  await page.getByRole("button", { name: "Verifikasi" }).click()
  await expect(page).toHaveURL(/\/gerai\/demo$/)
  await contact.getByRole("button", { name: "Tampilkan Kontak" }).click()
  await expect(contact.getByText("ani@contoh.test")).toBeVisible()
  await expect(contact.getByText("Nomor saat mendaftar; bisa sudah berubah.")).toBeVisible()
  await expect(contact.getByRole("link", { name: "Buka WhatsApp" })).toHaveAttribute("href", "https://wa.me/6281234567890")
  if (isPhone(info)) await tall(contact.getByRole("button", { name: "Salin email" }), contact.getByRole("button", { name: "Salin nomor" }), contact.getByRole("link", { name: "Buka WhatsApp" }))
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined }))
  await contact.getByRole("button", { name: "Salin nomor" }).click()
  await expect(page.getByText("Tidak bisa menyalin otomatis. Blok teks lalu salin.")).toBeVisible()
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("detail-kontak.png"), fullPage: true })
  owner = null
  await page.reload()
  await contact.getByRole("button", { name: "Tampilkan Kontak" }).click()
  await expect(contact.getByText("Kontak pemilik tidak tersedia.")).toBeVisible()
  await expect(page.getByRole("link", { name: "Riwayat perubahan" })).toHaveAttribute("href", /\/sistem\?tab=audit&gerai=demo/)

  // Applications: refused ones with the reason, approved ones open their gerai.
  const app = { area: "Dago", submitted_at: now - 86_400_000, decided_at: now }
  let rejected = [{ ...app, id: "p1", state: "rejected", business_name: "Gerai Ditolak", slug: "ditolak", decision_reason: "alamat jemput tidak jelas" }]
  await page.route("**/api/owner/gerai/applications**", (r) => {
    const state = new URL(r.request().url()).searchParams.get("state")
    return r.fulfill(ok({ items: state === "rejected" ? rejected : state === "all" ? [...rejected, { ...app, id: "p2", state: "approved", business_name: "Gerai Disetujui", slug: "disetujui", decision_reason: null }] : [] }))
  })
  await page.goto(`${OWNER}/gerai?tab=pengajuan`)
  await expect(page.getByText("Tidak ada pengajuan yang perlu ditinjau")).toBeVisible()
  const filters = page.getByRole("group", { name: "Saring pengajuan" })
  await filters.getByRole("button", { name: "Semua" }).click()
  await expect(page).toHaveURL(/keputusan=semua/)
  await expect(page.getByRole("link", { name: "Gerai Disetujui" }).filter({ visible: true })).toHaveAttribute("href", "/gerai/disetujui")
  await filters.getByRole("button", { name: "Ditolak" }).click()
  await expect(page.getByText("alamat jemput tidak jelas").filter({ visible: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Gerai Ditolak" }).filter({ visible: true })).toHaveAttribute("href", "/gerai/pengajuan/p1")
  if (isPhone(info)) await tall(filters.getByRole("button", { name: "Ditolak" }))
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("pengajuan-ditolak.png"), fullPage: true })
  rejected = []
  await page.reload()
  await expect(page.getByText("Belum ada pengajuan yang ditolak.")).toBeVisible()
  expect(errors).toEqual([])
})

test("Profil and Integrasi: the deed date is chosen in the shared Calendar, and the Partner webhook says whether it is set", async ({ page, request }, info) => {
  const errors = collect(page)
  await signIn(page, request)
  const chunks: string[] = []
  page.on("request", (q) => chunks.push(q.url()))
  await page.goto(`${OWNER}/sistem?tab=profil`)
  const field = page.getByRole("button", { name: "Tanggal akta" })
  await expect(field).toContainText("Belum diisi")
  // The calendar library is loaded only when it is opened.
  await page.waitForLoadState("networkidle")
  expect(chunks.filter((u) => /inline-calendar/.test(u))).toEqual([])
  await field.click()
  await expect(page.getByRole("grid")).toBeVisible()
  expect(chunks.filter((u) => /inline-calendar/.test(u)).length).toBeGreaterThan(0)
  await expect(page.locator('input[type="date"], select:visible')).toHaveCount(0)
  await page.getByLabel(/Pilih tahun/i).click()
  await expect(page.getByRole("option", { name: "1980" })).toHaveCount(1)
  await page.getByRole("option", { name: "2019", exact: true }).click()
  await page.getByLabel(/Pilih bulan/i).click()
  await page.getByRole("option", { name: /^Mar/ }).click()
  if (isPhone(info)) await tall(field, page.getByLabel(/Pilih tahun/i), page.getByRole("gridcell").getByRole("button").filter({ hasText: /^12$/ }).first())
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("tanggal-akta.png"), fullPage: true })
  // Keyboard: from the 11th one day right, then Enter.
  await page.getByRole("gridcell").getByRole("button").filter({ hasText: /^11$/ }).first().focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  await expect(field).toContainText("12 Maret 2019")
  await expect(field).toBeFocused()
  await expect(page.getByRole("grid")).toHaveCount(0)
  await page.getByLabel(/Alasan/).fill("isi tanggal akta")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Profil perusahaan tersimpan.").first()).toBeVisible()
  const saved = async () => ((await (await page.request.get(`${OWNER}/api/owner/sistem/profil-perusahaan`)).json()) as { data: { fields: { akta_date: string | null } } }).data.fields.akta_date
  await expect.poll(saved).toBe("2019-03-12")
  await page.reload()
  await expect(field).toContainText("12 Maret 2019")
  await page.getByRole("button", { name: "Kosongkan" }).click()
  await expect(field).toContainText("Belum diisi")
  await page.getByLabel(/Alasan/).fill("kosongkan tanggal akta")
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect.poll(saved).toBeNull()

  let set = false
  await page.route("**/api/owner/sistem/mengantar", async (r) => {
    const res = await r.fetch()
    const b = (await res.json()) as { data: Record<string, unknown> }
    b.data.partnerWebhook = set
    await r.fulfill({ response: res, json: b })
  })
  await page.goto(`${OWNER}/sistem?tab=mengantar`)
  const hook = page.getByRole("region").filter({ has: page.getByRole("heading", { name: "Webhook Partner Mengantar" }) })
  await expect(hook.getByText("Belum terpasang, status paket dibaca lewat sinkron berkala")).toBeVisible()
  await noSideScroll(page)
  set = true
  await page.reload()
  await expect(hook.getByText("Secret terpasang")).toBeVisible()
  await page.screenshot({ path: info.outputPath("integrasi.png"), fullPage: true })
  expect(errors).toEqual([])
})

test("Tambah Admin: a wrong email is marked on its own field, not on Alasan", async ({ page, request }, info) => {
  const errors = collect(page)
  await signIn(page, request)
  await page.goto(`${OWNER}/sistem?tab=admin`)
  const opener = page.getByRole("button", { name: "Tambah Admin" })
  await opener.click()
  const dialog = page.getByRole("dialog", { name: "Tambah Admin" })
  const email = dialog.getByLabel("Email akun")
  const reason = dialog.getByLabel(/Alasan/)
  const wrong = dialog.getByText("Isi email yang valid.")
  const send = dialog.getByRole("button", { name: "Beri akses" })
  await reason.fill("admin kedua untuk cadangan")
  await email.fill("admin.baru")
  await send.click()
  await expect(wrong).toBeVisible()
  await expect(email).toHaveAttribute("aria-invalid", "true")
  await expect(email).toBeFocused()
  await expect(reason).not.toHaveAttribute("aria-invalid", "true")
  if (isPhone(info)) await tall(email, send)
  await noSideScroll(page)
  await page.screenshot({ path: info.outputPath("tambah-admin.png") })
  // An edit clears the mark, and so does closing the dialog.
  await email.fill("admin.baru@")
  await expect(wrong).toHaveCount(0)
  await send.click()
  await expect(wrong).toBeVisible()
  await dialog.getByRole("button", { name: "Batal" }).click()
  await opener.click()
  await expect(email).toBeVisible()
  await expect(wrong).toHaveCount(0)
  expect(errors).toEqual([])
})
