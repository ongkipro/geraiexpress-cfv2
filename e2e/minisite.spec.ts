import type { APIRequestContext, Locator } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"

async function enableBooking(api: APIRequestContext, h: Record<string, string>) {
  const cur = ((await (await api.get(`${APP}/api/app/settings/situs`, { headers: h })).json()) as { data: { situs: Record<string, unknown> } }).data.situs
  const r = await api.post(`${APP}/api/app/settings/situs`, { headers: h, data: { ...cur, booking: true } })
  expect(r.status(), await r.text()).toBe(200)
}

// TASK-501, TASK-878: a customer reads the `/kirim` brief, fills `/kirim/isi`, gets the INV QR; the counter opens that INV
// (prefilled quote), issues it under the same code; the public tracking page shows only initials.
test("Mini-site: brief → QR dari rumah → kasir buka INV yang sama → lacak tanpa data pribadi", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-mini")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Mini", password: "mini-e2e-kuat-123" } })
  const tenant = `m${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Mini", connect: true } })).status()).toBe(201)
  await enableBooking(api, h)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)

  await page.goto(`${site}/kirim`)
  await expect(page.getByRole("heading", { level: 1, name: "Kirim dari Rumah" })).toBeVisible()
  await expect(page.locator("main form")).toHaveCount(0)
  await page.getByRole("link", { name: "Mulai Isi Data" }).click()
  await expect(page).toHaveURL(`${site}/kirim/isi`)
  await page.getByLabel("Nama pengirim").fill("Ibu Siti Nisa")
  await page.getByLabel("No. WhatsApp pengirim").fill("081234567890")
  await page.getByLabel("Nama penerima").fill("Rina Kartika")
  await page.getByLabel("No. HP penerima").fill("085712348821")
  await page.getByLabel("Kecamatan penerima").fill("tebet")
  await page.getByRole("option", { name: /Tebet Barat/ }).click()
  await page.getByLabel("Alamat lengkap").fill("Jl. Tebet Barat No. 14")
  await page.getByLabel("Isi paket").fill("Pakaian")
  await page.getByRole("button", { name: "Buat Kode QR" }).click()
  await expect(page).toHaveURL(/\/kirim\/[a-z0-9]{7}$/)
  const slug = page.url().split("/").pop()!
  await expect(page.getByText(`INV ${slug.toUpperCase()}`).first()).toBeVisible()

  await page.goto(`${APP}/kasir`)
  await page.getByLabel("Pindai QR pelanggan atau ketik INV").fill(`${site}/kirim/${slug}`)
  await page.getByRole("button", { name: "Buka Draf", exact: true }).click()
  await expect(page.getByText(`INV ${slug.toUpperCase()}`).first()).toBeVisible()
  // DEC-251A: the claimed destination and weight quote by themselves.
  await page.getByRole("radio", { name: /^J&T Express/ }).click()
  // The QR's sender and recipient are already on the POS (DEC-237): the counter only confirms and pays.
  await expect(page.getByText("Rina Kartika").first()).toBeVisible()

  // Issue it on the POS: the QR's INV is reused (one INV for QR, receipt and tracking).
  await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
  await page.getByRole("button", { name: "Bayar nanti" }).click()
  await page.getByRole("button", { name: /Simpan & Cetak/ }).last().click()
  await expect(page.getByText("Resi terbit").first()).toBeVisible()
  await expect(page.getByText(`INV ${slug.toUpperCase()}`).first()).toBeVisible()
  await page.goto(`${site}/lacak?q=${slug.toUpperCase()}`)
  await expect(page.getByText("R*** K******")).toBeVisible()
  await expect(page.locator("body")).not.toContainText("Rina")
  await expect(page.locator("body")).not.toContainText("085712348821")

  // A code without a record says so (never made and expired read the same) and leads back to the form.
  expect((await page.goto(`${site}/kirim/2345678`))!.status()).toBe(404)
  await expect(page.getByRole("heading", { level: 1, name: "Kode tidak ditemukan atau sudah lewat 48 jam" })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  const again = page.getByRole("link", { name: "Isi Data Lagi" })
  expect((await again.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await page.screenshot({ path: test.info().outputPath("kode-tidak-ditemukan.png"), fullPage: true })
  await again.click()
  await expect(page).toHaveURL(`${site}/kirim/isi`)
})

// SITE-03: a gerai that offers Dropship Toko asks for the store; opening that QR at the counter starts on that label.
test("Mini-site: nama toko hanya ditanyakan bila bisa dicetak, dan kasir langsung memilih Dropship Toko", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-toko")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Toko", password: "toko-e2e-kuat-123" } })
  const tenant = `t${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Toko", connect: true, masking: true } })).status()).toBe(201)
  await enableBooking(api, h)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)
  const store = page.locator('input[name="senderStore"]')

  await page.goto(`${site}/kirim/isi`)
  await expect(page.getByLabel("Nama pengirim")).toBeVisible()
  await expect(store).toHaveCount(0)
  expect((await api.post(`${APP}/api/app/settings/masking`, { headers: h, data: { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "standar_gerai" } })).status()).toBe(200)
  await page.reload()
  await expect(page.getByText("Nama toko yang dicetak di label. Kasir memastikannya saat paket ditimbang.")).toBeVisible()
  await page.getByLabel("Nama pengirim").fill("Ibu Siti Nisa")
  await page.getByLabel("No. WhatsApp pengirim").fill("081234567890")
  await store.fill("Toko Hijab Nisa")
  await page.getByLabel("Nama penerima").fill("Rina Kartika")
  await page.getByLabel("No. HP penerima").fill("085712348821")
  await page.getByLabel("Kecamatan penerima").fill("tebet")
  await page.getByRole("option", { name: /Tebet Barat/ }).click()
  await page.getByLabel("Alamat lengkap").fill("Jl. Tebet Barat No. 14")
  await page.getByLabel("Isi paket").fill("Pakaian")
  await page.screenshot({ path: test.info().outputPath("kirim-toko.png"), fullPage: true })
  await page.getByRole("button", { name: "Buat Kode QR" }).click()
  await expect(page).toHaveURL(/\/kirim\/[a-z0-9]{7}$/)
  const slug = page.url().split("/").pop()!

  await page.goto(`${APP}/kasir`)
  await page.getByLabel("Pindai QR pelanggan atau ketik INV").fill(`${site}/kirim/${slug}`)
  await page.getByRole("button", { name: "Buka Draf", exact: true }).click()
  await expect(page.getByRole("radio", { name: /Dropship Toko/ })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByText("Tercetak di label:").locator("..")).toContainText("Toko Hijab Nisa")
  await page.screenshot({ path: test.info().outputPath("kasir-toko.png"), fullPage: true })
})

// DEC-247 §2.2/§2.4, DEC-389: profile front page, `/ongkir` calculator, `/kirim` brief, `/kirim/isi` form, `/lacak`.
const ORIGIN_AREA = "5fc62f5df8f44b34aa4c0d8c"
const DEST_AREA = "5fc64714f8f44b34aa4cdd60"

// What the server answers is on the first screen, below the sticky header, and a broad word keeps the form in reach.
test("Mini-site: alasan penolakan dan ongkir langsung terlihat, daftar kecamatan punya batas tinggi", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-tolak")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Tolak", password: "tolak-e2e-kuat-1" } })
  const tenant = `r${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Tolak", connect: true } })).status()).toBe(201)
  await enableBooking(api, h)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)
  const inSight = (l: Locator) =>
    expect(async () => {
      const box = (await l.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual((await page.locator("header.hdr").boundingBox())!.height)
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
    }).toPass({ timeout: 5000 })
  // The dev token stands in for the human check: without it the server refuses.
  const refused = async (button: string) => {
    await page.locator('input[name="cf-turnstile-response"]').evaluate((i) => i.remove())
    await page.locator('form[method="post"]').evaluate((f: HTMLFormElement) => (f.noValidate = true))
    await page.getByRole("button", { name: button }).click()
    const why = page.getByText("Verifikasi keamanan gagal.")
    await expect(why).toBeVisible()
    await inSight(why)
  }

  await page.route(/\/area\?/, (r) => r.fulfill({ json: { items: Array.from({ length: 100 }, (_, i) => ({ id: DEST_AREA, label: `Kecamatan Contoh ${i + 1}, Kota Contoh` })) } }))
  await page.goto(`${site}/ongkir`)
  await page.getByLabel("Kecamatan tujuan").fill("contoh")
  const list = page.locator("ul.ac")
  await expect(list.getByRole("option")).toHaveCount(100)
  expect((await list.boundingBox())!.height).toBeLessThanOrEqual(288)
  await list.getByRole("option", { name: "Kecamatan Contoh 100, Kota Contoh" }).click()
  await refused("Hitung Ongkir")
  await page.screenshot({ path: test.info().outputPath("ongkir-ditolak.png") })
  // The form kept its values: the next try gives the prices, and their heading is in sight too.
  await page.getByRole("button", { name: "Hitung Ongkir" }).click()
  await inSight(page.getByRole("heading", { name: "Ongkir Reguler ke Kecamatan Contoh 100, Kota Contoh" }))
  // TASK-895: every field that waits for typing says what to type, and the words fit in it, down to 320 px.
  for (const width of [320, page.viewportSize()!.width]) {
    const was = page.viewportSize()!
    await page.setViewportSize({ width, height: was.height })
    for (const route of ["/ongkir", "/lacak", "/kirim/isi"]) {
      await page.goto(`${site}${route}`)
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)))
      const bad = await page.locator("input:visible:not([type=radio]):not([type=checkbox])").evaluateAll((els) =>
        (els as HTMLInputElement[]).flatMap((x) => {
          if (!x.placeholder) return [`${x.name}: kosong`]
          const c = getComputedStyle(x), g = document.createElement("canvas").getContext("2d")!
          g.font = c.font
          const room = x.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), need = g.measureText(x.placeholder).width
          return need > room ? [`${x.name}: ${Math.round(need)} > ${Math.round(room)}`] : []
        }))
      expect(bad, `${route} ${width}`).toEqual([])
      if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/isi${route.replaceAll("/", "-")}-${width}.png`, fullPage: true })
    }
    await page.setViewportSize(was)
  }
  await page.goto(`${site}/kirim/isi`)
  await refused("Buat Kode QR")
  await page.screenshot({ path: test.info().outputPath("kirim-ditolak.png") })
})

test("Mini-site DEC-247/DEC-389: profil beranda, logo, peta, ekspedisi aktif, /ongkir kargo + volume, brief & handoff 302, COD, lacak berlogo, validasi Indonesia", async ({ page, context, request }) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const loaded = (sel: string) => expect.poll(() => page.locator(sel).first().evaluate((i: HTMLImageElement) => (i.complete ? i.naturalWidth : 0))).toBeGreaterThan(0)

  const api = context.request
  const email = uniqueEmail("e2e-mini2")
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Berkah", password: "berkah-e2e-kuat-1" } })
  const tenant = `b${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Berkah Jaya", connect: true } })).status()).toBe(201)
  await enableBooking(api, h)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)

  // A synthetic PNG logo (rendered here), the outlet profile with a pin, and SPX switched off for this gerai.
  await page.setContent(`<div id="l" style="width:160px;height:160px;display:grid;place-items:center;background:#FDF2E9;color:#C2410C;font:800 64px system-ui">BJ</div>`)
  const png = await page.locator("#l").screenshot()
  const up = await api.post(`${APP}/api/app/media?purpose=logo`, { headers: { origin: APP, "content-type": "application/octet-stream" }, data: png })
  expect(up.status()).toBe(201)
  const logoMediaId = ((await up.json()) as { data: { id: string } }).data.id
  const profile = { name: "Gerai Berkah Jaya", areaId: ORIGIN_AREA, areaLabel: "Dago, Coblong, Kota Bandung", street: "Jl. Merdeka No. 45", whatsapp: "081234560045", openingHours: "setiap hari 08.00–21.00", logoMediaId, latitude: "-6.8915", longitude: "107.6107" }
  expect((await api.post(`${APP}/api/app/settings/profile`, { headers: h, data: profile })).status()).toBe(200)
  expect((await api.post(`${APP}/api/app/settings/couriers/spx`, { headers: h, data: { enabled: false } })).status()).toBe(200)

  // Home (`/`): profile only, own logo, Petunjuk Arah, strip of enabled couriers, zero form fields, zero Kirim dari Rumah in main.
  await page.goto(`${site}/`)
  await expect(page.locator("h1")).toHaveCount(1)
  await expect(page.getByRole("heading", { level: 1, name: "Kirim paket di Coblong, Kota Bandung" })).toBeVisible()
  await expect(page.getByAltText("Logo Gerai Berkah Jaya")).toBeVisible()
  await loaded("img.mark")
  await expect(page.locator("#lokasi").getByRole("link", { name: "Petunjuk Arah" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=-6.8915,107.6107")
  await expect(page.locator("#lokasi")).toContainText("Buka setiap hari 08.00–21.00")
  await expect(page.locator("header .brand small")).toHaveText("Coblong, Kota Bandung")
  await expect(page.locator("footer")).toContainText("Jl. Merdeka No. 45, Coblong, Kota Bandung")
  await expect(page.locator("main form, main input, .cf-turnstile")).toHaveCount(0)
  await expect(page.locator("main")).not.toContainText(/Kirim dari Rumah/i)
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "Gerai Berkah Jaya")
  const shared = new URL((await page.locator('meta[property="og:image"]').getAttribute("content"))!)
  expect((await request.get(`${site}${shared.pathname}${shared.search}`)).headers()["content-type"]).toBe("image/png")
  expect(JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!)).toMatchObject({ "@type": "LocalBusiness", name: "Gerai Berkah Jaya", telephone: "+6281234560045" })
  await expect(page.locator('header a[href*="wa.me"]')).toHaveCount(0)
  await expect(page.locator("header")).not.toContainText("WhatsApp")
  const visitWa = page.locator('#lokasi a[href^="https://wa.me/"]')
  await expect(visitWa).toHaveText("Chat WhatsApp Gerai")
  await expect(page.locator("#lokasi .acts a").first()).toHaveText("Petunjuk Arah")
  await expect(page.locator("footer")).toContainText("Didukung jaringan resmi GeraiExpress")
  const wide = (page.viewportSize()?.width ?? 0) >= 960
  const menuBtn = page.getByRole("button", { name: "Buka menu" })
  if (wide) {
    const bar = (await page.locator("header.hdr").boundingBox())!
    // One floating card on every width; its edges line up with the content column.
    expect([bar.x, bar.width]).toEqual([((await page.evaluate(() => document.documentElement.clientWidth)) - 1040) / 2, 1040])
    await expect(page.locator("header").getByRole("link", { name: "Petunjuk Arah" })).toBeHidden()
    await expect(page.locator(".addr-card").getByRole("link", { name: "Petunjuk Arah" })).toBeVisible()
    await expect(page.locator("header").getByRole("link", { name: "Kirim Paket" })).toHaveCount(0)
    await expect(menuBtn).toBeHidden()
    expect(await page.locator("header nav.tabs a").allInnerTexts()).toEqual(["Beranda", "Cek Ongkir", "Cek Resi", "Kirim dari Rumah"])
  } else {
    await expect(page.locator("header").getByRole("link", { name: "Petunjuk Arah" })).toBeHidden()
    await expect(page.locator("nav.bbar")).toHaveCount(0)
    const menu = page.locator("#mnav")
    await expect(menu).toBeHidden()
    await menuBtn.click()
    await expect(menu).toBeVisible()
    // A tap puts focus on the panel, so no link wears a ring; header and menu are two floating cards of one width, 8 px apart.
    await expect(menu).toBeFocused()
    expect(await menu.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none")
    const bar = (await page.locator("header.hdr").boundingBox())!
    await expect.poll(async () => Math.abs((await menu.boundingBox())!.y - (bar.y + bar.height) - 8), { message: "menu settles 8 px under the header" }).toBeLessThanOrEqual(1)
    const sheet = (await menu.boundingBox())!
    expect(bar.x).toBeGreaterThanOrEqual(8)
    expect([sheet.x, sheet.width]).toEqual([bar.x, bar.width])
    await expect(page.getByRole("button", { name: "Tutup menu" })).toHaveAttribute("aria-expanded", "true")
    await expect(menu.getByRole("link", { name: /^Cek Resi/ })).toBeVisible()
    const last = menu.locator("a").last()
    // Only the current page is tinted: a second tinted row reads as a second active page.
    const tinted = await menu.locator("a").evaluateAll((els) => els.filter((el) => getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)").map((el) => el.getAttribute("aria-current")))
    expect(tinted).toEqual(["page"])
    await expect(last).toHaveAttribute("href", "https://wa.me/6281234560045")
    await expect(last).toBeVisible()
    expect(await overflow()).toBe(0)
    await page.keyboard.press("Escape")
    await expect(menu).toBeHidden()
    await expect(menuBtn).toBeFocused()
    // Same after a key was used: the panel itself never wears a ring.
    await menuBtn.click()
    expect(await menu.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none")
    await page.keyboard.press("Escape")
    const y = await page.evaluate(() => scrollY)
    await page.keyboard.press(" ")
    await expect(menu).toBeVisible()
    await expect(menu.locator("a").first()).toBeFocused()
    await expect(page.getByRole("button", { name: "Tutup menu" })).toHaveAttribute("aria-expanded", "true")
    await page.getByRole("button", { name: "Tutup menu" }).focus()
    await page.keyboard.press(" ")
    await expect(menu).toBeHidden()
    expect(await page.evaluate(() => scrollY)).toBe(y)
  }
  expect(await page.locator('link[rel="icon"]').getAttribute("href")).toMatch(/^\/favicon\.ico\?v=[0-9a-f]{8}$/)
  expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute("href")).toMatch(/^\/logo\?v=[0-9a-f]{8}$/)
  const strip = page.locator("ul.strip img")
  await expect(strip).toHaveCount(8)
  await expect(page.locator('ul.strip img[src="/couriers/spx.svg"]')).toHaveCount(0)
  await strip.last().scrollIntoViewIfNeeded()
  for (const src of await strip.evaluateAll((els) => els.map((i) => (i as HTMLImageElement).getAttribute("src")))) await loaded(`ul.strip img[src="${src}"]`)
  expect(await overflow()).toBe(0)

  // `/ongkir`: calculator with zero raw <select>, forced-colors toggle, folded P×L×T & Kargo, and handoff to `/kirim/isi`.
  await page.goto(`${site}/ongkir`)
  if (wide) await expect(page.locator("header").getByRole("link", { name: "Petunjuk Arah" })).toBeVisible()
  await expect(page.locator("h1")).toHaveCount(1)
  await expect(page.locator(".from-line")).toContainText("Dari:")
  await expect(page.locator(".o-now a")).toHaveText("Petunjuk Arah")
  await expect(page.locator("select")).toHaveCount(0)
  await expect(page.getByRole("group", { name: "Satuan" }).getByRole("radio", { name: "gram", exact: true })).toBeChecked()
  await page.emulateMedia({ forcedColors: "active" })
  const picked = await page.locator(".seg.unit label:has(input:checked)").evaluate((el) => { const c = getComputedStyle(el); return [c.outlineStyle, c.outlineWidth] })
  expect(picked).toEqual(["solid", "3px"])
  const other = await page.locator(".seg.unit label:not(:has(input:checked))").evaluate((el) => getComputedStyle(el).outlineWidth)
  expect(other).toBe("1px")
  const pickedLabel = page.locator(".seg.unit label:has(input:checked)")
  const ring = () => pickedLabel.evaluate((el) => { const c = getComputedStyle(el); return [c.outlineStyle, c.outlineWidth, c.outlineOffset, c.backgroundColor] })
  const idle = await ring()
  await page.getByLabel("Berat paket").focus()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("radio", { name: "gram", exact: true })).toBeFocused()
  const focused = await ring()
  expect(focused.slice(0, 3)).toEqual(["solid", "2px", "3px"])
  expect(focused[3]).toBe(idle[3])
  await page.keyboard.press("Tab")
  await expect(page.getByRole("radio", { name: "gram", exact: true })).not.toBeFocused()
  expect(await ring()).toEqual(idle)
  await page.emulateMedia({ forcedColors: "none" })
  const fold = page.locator("details.fold")
  await expect(fold).not.toHaveAttribute("open", "")
  await fold.locator("summary").click()
  await expect(fold).toHaveAttribute("open", "")
  await page.getByLabel("Kecamatan tujuan").fill("tebet")
  await page.getByRole("option", { name: "Tebet, Jakarta Selatan, DKI Jakarta", exact: true }).click()
  await page.getByLabel("Berat paket").fill("6")
  await page.getByRole("radio", { name: "kg", exact: true }).check()
  await page.getByLabel("Panjang (cm)").fill("40")
  await page.getByLabel("Lebar (cm)").fill("30")
  await page.getByLabel("Tinggi (cm)").fill("20")
  await page.getByLabel("Kargo (mulai 5 kg, Non-COD)").check()
  // TASK-909: only the result changes, the page itself stays.
  await page.evaluate(() => { (window as unknown as { tetap?: boolean }).tetap = true })
  await page.getByRole("button", { name: "Hitung Ongkir" }).click()
  await expect(page.getByRole("heading", { name: "Ongkir Kargo ke Tebet, Jakarta Selatan, DKI Jakarta" })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { tetap?: boolean }).tetap)).toBe(true)
  await expect(page.locator(".rates li").first()).toContainText("Cargo")
  await loaded(".rates .clogo img")
  expect(await overflow()).toBe(0)
  await page.getByLabel("Reguler").check()
  await page.getByLabel("Berat paket").fill("1")
  await page.getByLabel("Panjang (cm)").fill("50")
  await page.getByLabel("Lebar (cm)").fill("40")
  await page.getByLabel("Tinggi (cm)").fill("30")
  await page.getByRole("button", { name: "Hitung Ongkir" }).click()
  await expect(page.getByRole("heading", { name: "Ongkir Reguler ke Tebet, Jakarta Selatan, DKI Jakarta" })).toBeVisible()
  await expect(page.getByText(/dihitung \d+ kg/).first()).toBeVisible()
  await page.screenshot({ path: test.info().outputPath("cek-ongkir.png"), fullPage: true })
  await expect(page.locator('.rates img[src="/couriers/jt.svg"]').first()).toBeVisible()
  expect(await overflow()).toBe(0)
  // DEC-251D / DEC-389: `Isi Alamat dari Rumah` goes to `/kirim/isi` with the weight, and `GET /kirim` with valid handoff 302s there too.
  const actual = await page.locator("#weight").inputValue()
  const handoffLink = page.getByRole("link", { name: "Isi Alamat dari Rumah" })
  await expect(handoffLink).not.toHaveClass(/\bpri\b/)
  await handoffLink.click()
  await expect(page).toHaveURL(/\/kirim\/isi\?weight=\d+$/)
  // DEC-391: a price is per kecamatan, a parcel is not: the form asks for the kelurahan itself.
  await expect(page.locator("#recipientId")).toHaveValue("")
  expect(await page.locator("#weight").inputValue()).toBe(String(Math.round(Number(actual.replace(",", ".")) * 1000)))
  expect(await overflow()).toBe(0)
  const redir = await request.get(`${site}/kirim?destId=${DEST_AREA}&destLabel=Tebet+Barat&weight=1500`, { maxRedirects: 0 })
  expect(redir.status()).toBe(302)
  expect(redir.headers().location).toContain("/kirim/isi?destId=")
  // Backward-compat: cached forms posting to `/` still get the calculator response.
  const compatQuote = await request.post(`${site}/`, { form: { destId: DEST_AREA, destLabel: "Tebet Barat", weight: "1000", unit: "g", "cf-turnstile-response": "dev-token" } })
  expect(compatQuote.status()).toBe(200)
  expect(await compatQuote.text()).toContain("Ongkir Reguler ke Tebet Barat")

  // Indonesian constraint validation on `/ongkir`: an empty Kecamatan never shows the browser's English bubble.
  await page.goto(`${site}/ongkir`)
  await page.getByRole("button", { name: "Hitung Ongkir" }).click()
  expect(await page.locator("#destText").evaluate((i: HTMLInputElement) => i.validationMessage)).toBe("Kolom Kecamatan tujuan wajib diisi.")
  await page.getByLabel("Berat paket").fill("satu")
  expect(await page.locator("#weight").evaluate((i: HTMLInputElement) => (i.reportValidity(), i.validationMessage))).toBe("Isi berat dengan angka, contoh 1000 atau 1,5.")
  await expect(page).toHaveURL(`${site}/ongkir`)

  // `/kirim/isi`: empty submit → Indonesian message on the first field; too short → Indonesian minimum.
  await page.goto(`${site}/kirim/isi`)
  await page.getByRole("button", { name: "Buat Kode QR" }).click()
  expect(await page.locator("#senderName").evaluate((i: HTMLInputElement) => i.validationMessage)).toBe("Kolom Nama pengirim wajib diisi.")
  await page.getByLabel("Isi paket").fill("ab")
  expect(await page.locator("#content").evaluate((i: HTMLInputElement) => (i.reportValidity(), i.validationMessage))).toBe("Minimal 3 karakter.")
  await expect(page).toHaveURL(`${site}/kirim/isi`)

  // `/kirim/isi`: COD reveals the goods price at once, without a reload; Non-COD hides it again.
  await page.goto(`${site}/kirim/isi`)
  const cod = page.getByLabel("Harga barang COD (Rp)")
  await expect(cod).toBeHidden()
  await page.evaluate(() => ((window as unknown as { __same: number }).__same = 1))
  await page.getByLabel("COD (bayar di tempat)").check()
  await expect(cod).toBeVisible()
  await cod.fill("150000")
  expect(await page.evaluate(() => (window as unknown as { __same?: number }).__same)).toBe(1)
  await page.getByLabel("Non-COD").check()
  await expect(cod).toBeHidden()
  expect(await overflow()).toBe(0)

  // `/lacak`: an empty required search never shows the browser's English bubble.
  await page.goto(`${site}/lacak`)
  await expect(page.locator("h1")).toHaveCount(1)
  await page.getByRole("button", { name: "Cek Resi", exact: true }).click()
  expect(await page.locator("#q").evaluate((i: HTMLInputElement) => i.validationMessage)).toBe("Kolom Nomor INV atau resi wajib diisi.")
  await expect(page).toHaveURL(`${site}/lacak`)
  await page.locator("#q").fill("X")
  expect(await page.locator("#q").evaluate((i: HTMLInputElement) => i.validationMessage)).toBe("")
  expect(
    await page.locator("#q").evaluate((i: HTMLInputElement) => {
      i.value = ""
      i.form!.reportValidity()
      const ours = i.validationMessage
      i.setCustomValidity(ours)
      i.value = "INV1234"
      i.dispatchEvent(new Event("input", { bubbles: true }))
      const kept = i.validationMessage
      i.setCustomValidity("")
      return [ours, kept]
    }),
  ).toEqual(["Kolom Nomor INV atau resi wajib diisi.", "Kolom Nomor INV atau resi wajib diisi."])

  // An issued J&T INV (QR draft via backward-compat POST `/kirim` → counter API): `/lacak` shows the courier logo.
  const draft = await request.post(`${site}/kirim`, { form: { cod: "0", senderName: "Ibu Siti Nisa", senderPhone: "081234567890", recipientName: "Rina Kartika", recipientPhone: "085799998821", recipientId: DEST_AREA, recipientLabel: "Tebet Barat, Tebet, Jakarta Selatan, DKI Jakarta", recipientStreet: "Jl. Tebet Barat No. 14", content: "Pakaian", weight: "1000", "cf-turnstile-response": "dev-token" }, maxRedirects: 0 })
  expect(draft.status()).toBe(303)
  const slug = draft.headers().location!.split("/").pop()!
  const claim = ((await (await api.post(`${APP}/api/app/minisite-drafts/${slug}/claim`, { headers: h, data: {} })).json()) as { data: { senderId: string; recipientId: string } }).data
  expect((await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { slug, destinationAreaId: DEST_AREA, weightGram: 1000, mode: "none", serviceCode: "JT" } })).status()).toBe(201)
  await api.post(`${APP}/api/app/contacts/senders/${claim.senderId}/verify-wa`, { headers: h, data: {} })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: claim.senderId, recipientId: claim.recipientId, content: "Pakaian", prohibitedAck: true } })).status()).toBe(200)
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).ok()).toBe(true)
  // `/kirim/isi`: 3-part progress strip stays visible and highlights as fields are filled.
  await page.goto(`${site}/kirim/isi`)
  await expect(page.locator(".kprog a")).toHaveCount(3)
  await page.getByLabel("Nama pengirim").fill("Ibu Siti Nisa")
  await page.getByLabel("No. WhatsApp pengirim").fill("081234567890")
  await expect(page.locator('.kprog a[data-p="1"]')).toHaveClass(/done/)
  // No sideways scroll and >= 16 px side padding even at 320 px.
  const origVp = page.viewportSize()!
  await page.setViewportSize({ width: 320, height: 740 })
  for (const route of ["/", "/ongkir", "/kirim", "/kirim/isi", "/lacak"]) {
    await page.goto(`${site}${route}`)
    expect(await overflow(), route).toBe(0)
    const pad = await page.locator("main .wrap").first().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))
    expect(pad, route).toBeGreaterThanOrEqual(16)
  }
  await page.setViewportSize(origVp)
  // DEC-412: only the result changes, the page itself is never loaded again; its address opens the same result.
  await page.goto(`${site}/lacak`)
  await page.evaluate(() => { (window as unknown as { same: number }).same = 1 })
  const find = async (text: string) => { await page.locator("#q").fill(text); await page.getByRole("button", { name: "Cek Resi", exact: true }).click() }
  await find("JX0000000000")
  await expect(page.locator("main").getByText("Kiriman tidak ditemukan di gerai ini.")).toBeVisible()
  // The browser notes the 404 of that number by itself; nothing else may be in the console.
  expect(errors.splice(0)).toEqual(["Failed to load resource: the server responded with a status of 404 (Not Found)"])
  await find(slug.toUpperCase())
  await expect(page.locator(".trk")).toContainText("J&T Express")
  await expect(page.locator("main").getByText("Kiriman tidak ditemukan di gerai ini.")).toBeHidden()
  await expect(page).toHaveURL(`${site}/lacak?q=${slug.toUpperCase()}`)
  expect(await page.evaluate(() => (window as unknown as { same?: number }).same)).toBe(1)
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/lacak-${test.info().project.name}.png`, fullPage: true })
  await page.reload()
  await expect(page.locator(".trk")).toContainText("J&T Express")
  await expect(page.locator('.trk img[src="/couriers/jt.svg"]')).toBeVisible()
  await loaded(".trk img")
  await expect(page.getByRole("list", { name: "Tahap pengiriman" })).toBeVisible()
  await expect(page.locator("body")).not.toContainText("Rina")
  await expect(page.locator('#lokasi a[href^="https://wa.me/"]')).toHaveAttribute("href", /text=Halo%20Gerai%20Berkah%20Jaya/)
  await expect(page.locator('header a[href*="wa.me"]')).toHaveCount(0)
  expect(await overflow()).toBe(0)
  expect(errors).toEqual([])
})

test("Mini-site DEC-387/DEC-389: profil, brief, /ongkir, dan /kirim/isi 3 bagian jalan tanpa JavaScript", async ({ browser, context, request }) => {
  const email = uniqueEmail("e2e-nojs")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Nojs", password: "nojs-e2e-kuat-1" } })
  const tenant = `n${Date.now().toString(36)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Nojs", connect: true } })).status()).toBe(201)
  await enableBooking(api, h)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)
  const ctx = await browser.newContext({ javaScriptEnabled: false })
  const np = await ctx.newPage()
  await np.goto(`${site}/`)
  await expect(np.locator("main form")).toHaveCount(0)
  await expect(np.getByRole("heading", { name: "Tentang gerai" })).toBeVisible()
  await expect(np.getByRole("button", { name: "Salin Alamat" })).toHaveCount(0)
  await expect(np.locator(".loket-sw a", { hasText: "Cek Ongkir" })).toHaveAttribute("href", "/ongkir")
  await expect(np.locator(".loket-sw a", { hasText: "Cek Resi" })).toHaveAttribute("href", "/lacak")
  await np.locator(".loket-sw a", { hasText: "Cek Ongkir" }).click()
  await expect(np).toHaveURL(`${site}/ongkir`)
  await expect(np.locator("details.fold summary")).toContainText("Paket besar?")
  await np.goto(`${site}/kirim`)
  await expect(np.locator("main form")).toHaveCount(0)
  await expect(np.getByRole("link", { name: "Mulai Isi Data" })).toHaveAttribute("href", "/kirim/isi")
  await np.goto(`${site}/kirim/isi`)
  await expect(np.locator(".kprog a")).toHaveCount(3)
  await expect(np.locator("fieldset.kpart")).toHaveCount(3)
  await expect(np.getByLabel("Nama pengirim")).toBeVisible()
  await expect(np.getByLabel("Alamat lengkap")).toBeVisible()
  await expect(np.getByLabel("Isi paket")).toBeVisible()
  await expect(np.getByText("Gratis. Kode berlaku 48 jam, bayar di kasir saat paket ditimbang.")).toBeVisible()
  await ctx.close()
})
