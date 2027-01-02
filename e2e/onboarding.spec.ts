import { expect, test } from "./fixtures"
import { createHmac } from "node:crypto"
import { APP, OWNER, lastMail, opsToken, uniqueEmail } from "./helpers"

function totp(secretB32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const c of secretB32) bits += alphabet.indexOf(c).toString(2).padStart(5, "0")
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const mac = createHmac("sha1", key).update(counter).digest()
  const off = mac[mac.length - 1]! & 15
  return String((mac.readUInt32BE(off) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}

// DEC-329: the name from the sign at geraiexpress.com (`/daftar?nama=…`) leaves the address at once, carries no
// character nobody can see, and never resets a registration that already moved past step 1.
test("DEC-329 nama dari papan: keluar dari alamat, tanpa karakter tak terlihat, tidak menimpa pendaftaran yang sudah berjalan", async ({ page }) => {
  const step = page.getByRole("list", { name: "Tahap pendaftaran" }).locator('[aria-current="step"]')
  const name = page.getByLabel("Nama gerai")
  const tag = Date.now().toString(36)
  // A zero-width space and a bidi override are dropped; the rest of the query stays.
  await page.goto(`${APP}/daftar?utm_source=uji&nama=Toko%20Berkah%E2%80%8B%E2%80%AE`)
  await expect(page).toHaveURL(`${APP}/daftar?utm_source=uji`)
  await expect(name).toHaveValue("Toko Berkah")
  // The sign was typed last: another name replaces the one of a registration still on step 1.
  await page.goto(`${APP}/daftar?nama=Toko+%3CSari%3E+${tag}`)
  await expect(page).toHaveURL(`${APP}/daftar`)
  await expect(name).toHaveValue(`Toko <Sari> ${tag}`)
  // Characters the server refuses are named at step 1, not after the account exists.
  await page.getByLabel("WhatsApp gerai").fill("081234560000")
  await page.getByLabel("Email untuk akun Mengantar").fill("pemilik@contoh.test")
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(page.getByText("Gunakan huruf, angka, spasi, dan tanda ' - _ . @ &.")).toBeVisible()
  await expect(step).toHaveText("1 · Gerai")
  // TASK-835: one rule with Profil. A letter that shows nothing is no letter, and a name needs something to read.
  await name.fill(`Toko\u3164${tag}`)
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(page.getByText("Gunakan huruf, angka, spasi, dan tanda ' - _ . @ &.")).toBeVisible()
  await name.fill("- . -")
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(page.getByText("Nama gerai harus memuat huruf atau angka.")).toBeVisible()
  await expect(step).toHaveText("1 · Gerai")
  await name.fill(`Toko Sari ${tag}`)
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(step).toHaveText("2 · Titik Jemput")
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("gx-daftar-draft") ?? "")).toContain('"step":2')
  // A link opened in this tab neither sends a registration on step 2 back nor renames it.
  await page.goto(`${APP}/daftar?nama=Toko+Asing`)
  await expect(page).toHaveURL(`${APP}/daftar`)
  await expect(step).toHaveText("2 · Titik Jemput")
  await page.getByRole("button", { name: "Kembali" }).click()
  await expect(name).toHaveValue(`Toko Sari ${tag}`)
})

// DEC-329: a member of an active gerai is sent to the workspace before the registration page exists, so the name of
// that link is dropped there. It must not wait in memory for a registration opened later without a page load.
test("DEC-329 nama dari papan tidak tertinggal setelah anggota gerai aktif diarahkan ke ruang kerja", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-papan")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Papan", password: "papan-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `p${Date.now().toString(36)}`, name: "Gerai Papan", connect: true } })).status()).toBe(201)
  await page.goto(`${APP}/daftar?nama=Toko+Papan`)
  await expect(page).toHaveURL(`${APP}/`)
  // The session ends elsewhere; Daftar is then opened inside the same page load.
  await context.clearCookies()
  await page.evaluate(() => {
    window.history.pushState(null, "", "/daftar")
    window.dispatchEvent(new PopStateEvent("popstate"))
  })
  await expect(page.getByRole("list", { name: "Tahap pendaftaran" }).locator('[aria-current="step"]')).toHaveText("1 · Gerai")
  await expect(page.getByLabel("Nama gerai")).toHaveValue("")
})

// TASK-833: the public demo is nobody's gerai. Its `Daftar Gerai Gratis`, and the sign of geraiexpress.com opened
// while the demo session is still there, lead to the registration, signed out of the demo.
test("Mode Demo: Daftar Gerai Gratis dan nama dari papan membuka pendaftaran, sesi demo berakhir", async ({ page, context, request }) => {
  const password = "demo-e2e-kuat-1"
  const signIn = async () =>
    expect((await context.request.post(`${APP}/api/app/auth/login`, { headers: { origin: APP, "content-type": "application/json" }, data: { email: "demo@geraiexpress.com", password, turnstileToken: "ok" } })).status()).toBe(200)
  const signedOut = async () => expect((await context.request.get(`${APP}/api/app/auth/me`)).status()).toBe(401)
  const step = page.getByRole("list", { name: "Tahap pendaftaran" }).locator('[aria-current="step"]')
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: { password } })).status()).toBe(201)
  await signIn()
  await page.goto(`${APP}/`)
  await expect(page.getByText("Mode Demo (Hanya Baca)")).toBeVisible()
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/demo-banner-${page.viewportSize()!.width}.png` })
  await page.getByRole("link", { name: "Daftar Gerai Gratis" }).click()
  await expect(page).toHaveURL(`${APP}/daftar`)
  await expect(step).toHaveText("1 · Gerai")
  await expect(page.getByLabel("Nama gerai")).toHaveValue("")
  await signedOut()
  // The same from the sign: the name arrives and the demo workspace does not come back.
  await signIn()
  await page.goto(`${APP}/daftar?nama=Toko+Papan`)
  await expect(page).toHaveURL(`${APP}/daftar`)
  await expect(step).toHaveText("1 · Gerai")
  await expect(page.getByLabel("Nama gerai")).toHaveValue("Toko Papan")
  await signedOut()
  // A link to Daftar that is only pointed at or focused is not followed: the router reads the page ahead of the
  // visit (preload on intent), and reading ahead ends no session. Following the link does.
  const scripts = () => page.evaluate(() => performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => p.startsWith("/assets/") && p.endsWith(".js")))
  const ofDaftar = await scripts()
  await signIn()
  await page.goto(`${APP}/masuk`)
  const daftar = page.getByRole("link", { name: "Daftar Sekarang" })
  await expect(daftar).toBeVisible()
  await page.waitForLoadState("networkidle")
  // The scripts of the registration page that the sign-in page has not fetched. The router fetches them only after
  // the guard of the route has answered, so one of them arriving means the read-ahead is past the guard: the wait
  // below ends on that, not on a quiet network, which can be quiet before the read-ahead has started.
  const loaded = await scripts()
  const ahead = ofDaftar.filter((p) => !loaded.includes(p))
  expect(ahead.length).toBeGreaterThan(0)
  const logouts: string[] = []
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/app/auth/logout") logouts.push(r.method())
  })
  await daftar.focus()
  await daftar.hover()
  await expect.poll(async () => (await scripts()).some((p) => ahead.includes(p))).toBe(true)
  expect(logouts).toEqual([])
  expect((await context.request.get(`${APP}/api/app/auth/me`)).status()).toBe(200)
  await daftar.click()
  await expect(page).toHaveURL(`${APP}/daftar`)
  await expect(step).toHaveText("1 · Gerai")
  await signedOut()
  expect(logouts).toEqual(["POST"])
})

// Approvals need ≥ 768 px (visual 07 §2); the applicant side runs at every width.
test("TASK-203 apply (1 · gerai → 2 · titik jemput → 3 · akun + OTP, TASK-739) → gerai active at once (DEC-264) → seller connected", async ({ page, browser, request, viewport }) => {
  test.skip((viewport?.width ?? 0) < 1280, "approval flow: desktop project (single bootstrap per environment)")
  test.setTimeout(120_000)
  const email = uniqueEmail("e2e-apply")
  const slug = `e2e${Date.now().toString(36)}`
  // Old links to the account-first page land on the wizard.
  await page.goto(`${APP}/daftar-akun`)
  await expect(page).toHaveURL(/\/daftar$/)
  await expect(page.getByRole("list", { name: "Tahap pendaftaran" }).locator('[aria-current="step"]')).toHaveText("1 · Gerai")
  await page.getByLabel("Nama gerai").fill("Toko Uji Coba")
  // DEC-250: the address follows the name in a live pill; `Ubah` opens the editor.
  await page.getByRole("button", { name: "Ubah" }).click()
  await page.getByLabel("Alamat situs gerai").fill(slug)
  await page.getByLabel("WhatsApp gerai").fill("081234560000")
  await page.getByLabel("Email untuk akun Mengantar").fill(email)
  // DEC-416: ticked from the start, and the gerai comes on the map by itself.
  await expect(page.getByRole("checkbox", { name: /peta geraimitra\.com/ })).toBeChecked()
  await page.getByRole("button", { name: "Lanjut" }).click()
  // Signed out: the area search answers before any account exists.
  // TASK-741: Kecamatan, then the kelurahan of it (with its kode pos).
  await page.getByRole("combobox", { name: "Kecamatan" }).fill("coblong")
  await page.getByRole("option", { name: /Coblong/ }).click()
  await page.getByRole("option", { name: /Dago/ }).click()
  await expect(page.getByRole("combobox", { name: "Kelurahan / desa" })).toHaveValue(/Dago/i)
  await expect(page.getByText(/Kode pos 40135/)).toBeVisible()
  await page.getByLabel("Alamat lengkap titik jemput").fill("Jl. Uji No. 1")
  await page.getByLabel("Nama kontak jemput").fill("Bu Rina")
  await expect(page.getByLabel("HP kontak jemput")).toHaveValue("081234560000") // pre-filled from WhatsApp gerai
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  // A reload (the phone left for the mail app) keeps the draft; the consent is asked again.
  await page.reload()
  await expect(page.getByLabel("Alamat lengkap titik jemput")).toHaveValue("Jl. Uji No. 1")
  await expect(page.getByRole("combobox", { name: "Kelurahan / desa" })).toHaveValue(/Dago/i)
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  await page.getByRole("button", { name: "Lanjut ke Akun" }).click()
  // Langkah 3: email defaults to the Mengantar email, name to the pickup contact.
  await expect(page.getByRole("list", { name: "Tahap pendaftaran" }).locator('[aria-current="step"]')).toHaveText("3 · Akun")
  await expect(page.locator("[data-email-row]")).toContainText(email)
  await expect(page.getByLabel("Nama lengkap")).toHaveValue("Bu Rina")
  await page.getByLabel("Kata sandi").fill("pemilik-e2e-kuat-1")
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await page.getByLabel("Kode verifikasi").fill((await lastMail(request, email, "signup_otp")).code!)
  await page.getByRole("button", { name: "Verifikasi & Daftarkan" }).click()
  await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()
  // DEC-264: no review queue — the gerai is active when the form returns.
  await expect(page.getByText("Gerai Anda sudah aktif", { exact: false })).toBeVisible()
  await expect(page.getByRole("link", { name: "Masuk ke Beranda" })).toBeVisible()
  expect(await (await request.get(`${APP.replace("app.", "")}/gerai-terdekat`)).text()).toContain(`https://${slug}.`)

  // Super Admin (first admin bootstrap in this fresh state, or reuse when another test bootstrapped already).
  const adminEmail = uniqueEmail("e2e-sa")
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await request.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email: adminEmail, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await request.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, adminEmail, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await request.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Admin Dua", password: "admin-e2e-kuat-2" } })
  const boot = await request.post(`${OWNER}/internal/ops/bootstrap-admin`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: { email: adminEmail } })
  expect(boot.status()).toBe(201)
  const ctx = await browser.newContext()
  const admin = await ctx.newPage()
  await admin.goto(`${OWNER}/masuk`)
  await admin.getByLabel("Email").fill(adminEmail)
  await admin.getByLabel("Kata sandi").fill("admin-e2e-kuat-2")
  await admin.getByRole("button", { name: "Lanjut" }).click()
  const secret = (await admin.locator("span.font-mono").textContent())!.trim()
  await admin.getByLabel("Kode TOTP").fill(totp(secret))
  await admin.getByRole("button", { name: "Verifikasi" }).click()
  // DEC-246: the first confirmation shows the recovery codes once.
  await admin.getByRole("button", { name: "Saya Sudah Menyimpan, Lanjut ke Konsol" }).click()
  await admin.getByRole("link", { name: "Gerai" }).first().click()
  // The Super Admin has nothing to approve: the gerai is already there, connected.
  await admin.goto(`${OWNER}/gerai/${slug}`)
  await expect(admin.getByText("Terhubung", { exact: true })).toBeVisible()
  await ctx.close()

  // Mini-site is live without a redeploy (PR-03).
  const site = await request.get(`http://${slug}.geraimitra.localhost:${new URL(APP).port}/`)
  expect(site.status()).toBe(200)
  await page.reload()
  await expect(page.getByText("Akun Mengantar")).toBeVisible()

  // TASK-204 (PR-02b): zero-config hourly polling is active by default; opening the optional Webhook section,
  // copying the webhook URL, saving the Webhook Secret, and receiving the first signed delivery switches to Webhook aktif.
  await page.goto(`${APP}/pengaturan/mengantar`)
  await expect(page.getByText("Sinkron otomatis aktif")).toBeVisible()
  await page.getByRole("button", { name: "Atur Webhook" }).click()
  const hookUrl = (await page.locator("code").filter({ hasText: "/webhooks/mengantar/" }).textContent())!.trim()
  expect(hookUrl).toMatch(/\/webhooks\/mengantar\/[A-Za-z0-9_-]{43}$/)
  await page.getByLabel("Webhook Secret").fill("contoh-webhook-e2e")
  await page.getByRole("button", { name: "Simpan", exact: true }).click()
  await expect(page.getByText("Webhook Secret tersimpan.", { exact: false })).toBeVisible()
  const body = JSON.stringify({ cnote_no: "BELUM-ADA", order_id: "ORD-0", courier: "JNE", status_category: "ON DELIVERY" })
  const ts = String(Date.now())
  const sig = createHmac("sha256", "contoh-webhook-e2e").update(`${ts}.${body}`).digest("hex")
  const hook = await request.post(hookUrl, { headers: { "content-type": "application/json", "x-timestamp": ts, "x-signature": sig, "x-environment": "sandbox" }, data: body })
  expect(hook.status()).toBe(200)
  await page.reload()
  await expect(page.getByText("Webhook aktif", { exact: true })).toBeVisible()

  // DEC-383: the rest of the workspace opens once Mengantar reports a password and a sent verification.
  await page.goto(`${APP}/pengaturan/ekspedisi`)
  const gate = page.getByRole("region", { name: "Aktifkan akun Mengantar" })
  await gate.getByText("Saya sudah bisa masuk ke Mengantar").click()
  await gate.getByText("Data verifikasi sudah saya kirim").click()
  await gate.getByRole("button", { name: "Periksa Akun" }).click()
  await expect(gate.getByText(/Belum lengkap: kata sandi Mengantar belum dibuat/)).toBeVisible()
  expect((await page.context().request.post(`${APP}/api/app/dev/mock-verification`, { headers: { origin: APP, "content-type": "application/json" }, data: {} })).status()).toBe(200)
  await gate.getByRole("button", { name: "Periksa Akun" }).click()
  await expect(gate).toHaveCount(0)

  // TASK-206: courier toggles save instantly with a confirmation and survive a reload.
  await page.goto(`${APP}/pengaturan/ekspedisi`)
  await page.getByRole("switch", { name: "Aktifkan J&T Express" }).click()
  await expect(page.getByText("J&T Express dinonaktifkan")).toBeVisible()
  await page.reload()
  await expect(page.getByRole("switch", { name: "Aktifkan J&T Express" })).not.toBeChecked()
  await page.getByRole("radio", { name: "Antar ke agen" }).first().click()
  await expect(page.getByText("JNE: antar ke agen")).toBeVisible()
})
