import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"

// TASK-505: Pengaturan › Mini-Site › Domain Sendiri on the local Cloudflare fake — add a root domain (www twin),
// see the DNS records (CNAME to cname.<zone>, ownership TXT), Periksa Lagi, and remove with a typed confirmation.
test("Domain Sendiri: tambah, lihat record DNS, periksa lagi, hapus", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-domain")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Domain", password: "domain-e2e-kuat-1" } })
  const slug = `d${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug, name: "Gerai Domain", connect: true, pro: true } })).status()).toBe(201)

  const domain = `${slug}-${info.project.name.replace(/[^a-z0-9]/g, "")}.id`
  // A headless click that lands inside print() skips the page's own submit handler; the real dialog blocks such clicks.
  await page.addInitScript(() => {
    window.print = () => window.top!.document.documentElement.setAttribute("data-printed", "1")
  })
  await page.goto(`${APP}/pengaturan/mini-site`)
  await expect(page.getByRole("heading", { name: "Situs Gerai", level: 1 }).last()).toBeVisible()
  // Counter QR poster: one browser print page in the chosen paper size.
  // Phones: the section is folded until it is opened (DEC-387).
  if (page.viewportSize()!.width < 768) await page.getByRole("button", { name: "Poster QR loket", exact: true }).click()
  await page.getByRole("radio", { name: "A5" }).click()
  await page.getByRole("button", { name: "Cetak Poster QR" }).click()
  await expect(page.locator('iframe[data-print-frame="label"]')).toHaveCount(1)
  // The print frame takes the focus just before it prints; text typed earlier can land in that frame instead of the field.
  await expect(page.locator("html[data-printed]")).toHaveCount(1)
  await page.getByLabel("Domain").fill(domain)
  await expect(page.getByRole("radio", { name: new RegExp(`^${domain.replace(".", "\\.")} \\(www`) })).toHaveAttribute("aria-checked", "true")
  await page.getByRole("button", { name: "Tambah Domain" }).click()
  await expect(page.getByText("Domain didaftarkan. Pasang record DNS di bawah.")).toBeVisible()
  await expect(page.getByText("Menunggu DNS").first()).toBeVisible()
  await expect(page.getByText(`diarahkan ke ${domain}`)).toBeVisible()
  await expect(page.locator("code:visible", { hasText: "cname.geraimitra.localhost" }).first()).toBeVisible()
  // The queue creates the hostname at the (fake) Cloudflare; Periksa Lagi shows the ownership TXT.
  await expect(async () => {
    await page.getByRole("button", { name: "Periksa Lagi" }).click()
    await expect(page.locator("code:visible", { hasText: /^_cf-custom-hostname$/ })).toBeVisible({ timeout: 1500 })
  }).toPass({ timeout: 20_000 })
  // Evidence shots only on request (GX_EVIDENCE=1), so a gate run never rewrites tracked files.
  if (process.env.GX_EVIDENCE) await page.screenshot({ path: `docs/evidence/TASK-505/domain-e2e-${info.project.name}.png`, fullPage: true })

  await page.getByRole("button", { name: "Hapus Domain" }).click()
  await page.getByLabel(`Ketik ${domain} untuk konfirmasi`).fill("salah.id")
  await expect(page.getByRole("button", { name: "Ya, Hapus Domain" })).toBeDisabled()
  await page.getByLabel(`Ketik ${domain} untuk konfirmasi`).fill(domain)
  await page.getByRole("button", { name: "Ya, Hapus Domain" }).click()
  await expect(page.getByText("Domain dihapus. Situs gerai kembali memakai alamat bawaan.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Tambah Domain" })).toBeVisible()
})

// SITE-11, SITE-05: a live root whose www was never pointed. The page says which address goes, when, and that the forms
// of a new domain open later. The view is answered here because the local Cloudflare fake never activates a host.
test("Domain Sendiri: domain utama aktif, www belum: tanggal lepas, catatan formulir, tanpa lepas domain utama", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-www")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Www", password: "domain-e2e-kuat-1" } })
  const slug = `w${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug, name: "Gerai Www", connect: true, pro: true } })).status()).toBe(201)
  const host = (hostname: string, role: string, active: boolean) => ({ hostname, role, state: active ? "active" : "pending", branch: "root_primary", sslMethod: "http", cfStatus: active ? "active" : "pending", sslStatus: null, records: null, remedy: active ? null : { code: "dns", text: "Pasang record DNS di bawah di pengelola domain Anda." }, releaseAt: active ? null : Date.UTC(2027, 0, 8, 19), lastCheckedAt: null, activatedAt: active ? Date.UTC(2027, 0, 1) : null })
  let www = true
  await page.route("**/api/app/custom-domain", (r) =>
    r.fulfill({ json: { ok: true, data: { pro: true, platformHost: `${slug}.geraimitra.com`, cnameTarget: "cname.geraimitra.com", primaryHost: "tokocontoh.id", domains: [host("tokocontoh.id", "primary", true), ...(www ? [host("www.tokocontoh.id", "redirect", false)] : [])] } } }),
  )
  await page.goto(`${APP}/pengaturan/mini-site`)
  const note = page.getByText("Domain utama sudah aktif. Alamat www belum mengarah ke GeraiExpress dan dilepas otomatis pada 9 Januari 2027; domain utama tetap aktif.")
  await expect(note).toBeVisible()
  const forms = page.getByText(`Formulir di domain baru dibuka oleh tim GeraiExpress setelah domain aktif. Sebelum itu, pelanggan diarahkan ke ${slug}.geraimitra.com. Coba Cek Ongkir di domain ini sebelum mencetak poster.`)
  await expect(forms).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("www.png"), fullPage: true })
  // Once www is released the root stands alone.
  www = false
  await page.reload()
  await expect(page.getByText(/^Domain aktif sejak/)).toBeVisible()
  await expect(forms).toBeVisible()
  await expect(note).toHaveCount(0)
})

// Independent review 2026-12-25, F1: a name another gerai held needs a TXT proof. The page says which record and why.
test("Domain Sendiri: nama bekas gerai lain meminta bukti TXT di tabel record", async ({ page, context, browser, request }, info) => {
  const h = { origin: APP, "content-type": "application/json" }
  const seq = `${Date.now().toString(36)}${info.project.name.replace(/[^a-z0-9]/g, "")}`.slice(0, 20)
  const gerai = async (api: typeof context.request, slug: string) => {
    const email = uniqueEmail("e2e-bukti")
    const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
    const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
    await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Bukti", password: "domain-e2e-kuat-1" } })
    expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug, name: "Gerai Bukti", connect: true, pro: true } })).status()).toBe(201)
  }
  const domain = `kirim.${seq}.id`
  const before = await browser.newContext()
  await gerai(before.request, `x${seq}`)
  expect((await before.request.post(`${APP}/api/app/custom-domain`, { headers: h, data: { hostname: domain } })).status()).toBe(201)
  expect((await before.request.post(`${APP}/api/app/custom-domain/remove`, { headers: h, data: { confirm: domain } })).status()).toBe(200)
  await before.close()

  await gerai(context.request, `y${seq}`)
  await page.goto(`${APP}/pengaturan/mini-site`)
  await page.getByLabel("Domain").fill(domain)
  await page.getByRole("button", { name: "Tambah Domain" }).click()
  // Every record name in the same short form, without the domain.
  for (const name of [/^kirim$/, /^_geraiexpress\.kirim$/]) await expect(page.locator("code:visible", { hasText: name })).toBeVisible()
  await expect(page.locator("code:visible", { hasText: "geraiexpress-verify=" })).toBeVisible()
  await expect(page.getByText("Bukti domain ini milik Anda. Diminta karena nama ini pernah dipakai gerai lain.").filter({ visible: true })).toBeVisible()
  await expect(page.getByText("Pasang semua record di tabel, termasuk TXT _geraiexpress sebagai bukti domain ini milik Anda, lalu tekan Periksa Lagi.")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("bukti.png"), fullPage: true })
})
