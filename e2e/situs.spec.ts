import { deflateSync } from "node:zlib"
import { situsTheme } from "../packages/domain/src/situs"
import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// A plain picture of the size a phone sends, made here: no file and no real place.
const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 } return ~c >>> 0 }
const chunk = (type: string, data: Buffer) => { const t = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(t)); return Buffer.concat([n, t, c]) }
function picture(rgb: [number, number, number], w = 1200, h = 750): Buffer {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from(rgb)))])
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk("IEND", Buffer.alloc(0))])
}

// TASK-876, TASK-878 (DEC-387, DEC-389): `/` is a short profile without forms or Kirim dari Rumah in its body;
// `/ongkir` holds the calculator; `/kirim` is the brief; `/kirim/isi` holds the form.
test("Situs Gerai: profil di beranda, kalkulator di /ongkir, brief di /kirim, form di /kirim/isi, booking bisa ditutup", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-situs")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Situs", password: "situs-e2e-kuat-123" } })
  const tenant = `s${Date.now().toString(36)}${info.project.name.slice(0, 1)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Melati Jaya", connect: true } })).status()).toBe(201)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)
  const shot = (name: string, fullPage = true) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage })
  const flat = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  const oneH1 = async () => expect(await page.locator("h1").count()).toBe(1)

  await page.goto(site)
  await oneH1()
  await expect(page.getByRole("heading", { level: 1, name: /^Kirim paket (di |dari )/ })).toBeVisible()
  await expect(page.locator("main form, main input, .cf-turnstile")).toHaveCount(0)
  await expect(page.locator("main")).not.toContainText(/Kirim dari Rumah/i)
  await expect(page.locator("main")).not.toContainText(/Hal yang sering ditanyakan|Pilih yang paling cocok/i)
  await expect(page.locator(".hero-media figure.ilust svg.shopfront")).toBeVisible()
  await expect(page.locator(".hero-media figure.ilust svg.shopfront")).toContainText("Gerai Melati Jaya")
  await expect(page.locator(".hero-media figure.ilust figcaption")).toHaveText("Ilustrasi")
  expect((await page.locator('script[type="application/ld+json"]').allTextContents()).join("\n")).not.toContain("/gambar/")
  expect(await page.locator(".hero-band").getByRole("link", { name: "Petunjuk Arah" }).count()).toBeLessThanOrEqual(1)
  const sw = page.locator(".loket-sw")
  await expect(sw.getByRole("tab", { name: "Datang ke Gerai" })).toHaveAttribute("aria-selected", "true")
  await expect(sw.getByRole("tab", { name: "Cek Ongkir" })).toHaveAttribute("href", "/ongkir")
  await expect(sw.getByRole("tab", { name: "Cek Resi" })).toHaveAttribute("href", "/lacak")
  if (isPhone(info)) {
    const fold = page.viewportSize()!.height
    const card = (await page.locator(".addr-card").boundingBox())!
    const dir = (await page.locator(".addr-card").getByRole("link", { name: "Petunjuk Arah" }).boundingBox())!
    expect(card.y + card.height).toBeLessThanOrEqual(fold)
    expect(dir.y + dir.height).toBeLessThanOrEqual(fold)
  }
  await expect(page.getByText("Jam buka mingguan")).toHaveCount(0)
  for (const name of ["Layanan di gerai ini", "Cara kirim", "Tentang gerai", "Tanya Jawab"]) await expect(page.getByRole("heading", { name })).toBeVisible()
  await expect(page.getByText("Bayar pakai QRIS")).toHaveCount(0)
  // Check untouched default booking flag (integrator switches DEFAULT_SITUS.booking to false).
  const initSitus = ((await (await api.get(`${APP}/api/app/settings/situs`, { headers: h })).json()) as { data: { situs: { booking: boolean } } }).data.situs
  if (!initSitus.booking) {
    await expect(page.locator('a[href^="/kirim"]')).toHaveCount(0)
    await page.goto(`${site}/kirim`)
    await expect(page.getByRole("heading", { level: 1, name: "Kirim langsung di gerai" })).toBeVisible()
    await page.goto(site)
  }
  await flat()
  await shot("kosong")

  const photos: string[] = []
  for (const rgb of [[196, 214, 240], [240, 214, 180], [190, 224, 204]] as Array<[number, number, number]>) {
    const up = await api.post(`${APP}/api/app/media?purpose=photo`, { headers: { origin: APP, "content-type": "image/png" }, data: picture(rgb) })
    expect(up.status(), await up.text()).toBe(201)
    photos.push(((await up.json()) as { data: { id: string } }).data.id)
  }
  const day = { open: "00:00", close: "24:00" }
  const content = {
    color: "hijau", tagline: "Kirim paket tanpa antre", about: null, notice: { text: "Jumat tutup sebentar pukul 11.30 sampai 13.00.", until: null }, zone: "WIB",
    hours: [day, day, day, day, day, day, day], closedDates: [], cutoff: "16:00", landmark: "Seberang minimarket", services: ["packing", "cod", "kargo", "qris", "parkir"], photos,
    faq: [{ q: "Bisa bantu packing?", a: "Bisa. Pilih kardus atau bubble wrap di gerai." }], instagram: "@geraimelati.contoh", tiktok: null, mapsLink: "https://maps.app.goo.gl/contoh123", showPacking: true, showCouriers: true, booking: false,
  }
  const save = async (data: object) => { const r = await api.post(`${APP}/api/app/settings/situs`, { headers: h, data }); expect(r.status(), await r.text()).toBe(200) }
  // Test the normal state (booking: false) FIRST (work-4.md).
  await save(content)

  const errors: string[] = []
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  await page.goto(`${site}/?baru=1`)
  await oneH1()
  for (const words of ["Kirim paket tanpa antre", "Jumat tutup sebentar", "sebelum 16.00 WIB", "Seberang minimarket", "@geraimelati.contoh"]) await expect(page.getByText(words).first()).toBeVisible()
  await expect(page.locator("mark.mk")).toHaveCount(1)
  await expect(page.locator("mark.mk")).toHaveText("Seberang minimarket")
  await expect(page.locator(".addr-card").getByRole("link", { name: "Petunjuk Arah" })).toHaveAttribute("href", "https://maps.app.goo.gl/contoh123")
  await expect(page.locator(".hero-band").getByRole("link", { name: "Petunjuk Arah" })).toHaveCount(1)
  await expect(page.locator(".state.open").first()).toBeVisible()
  await expect(page.locator("svg.shopfront")).toHaveCount(0)
  await expect(page.locator('img[src^="/foto/"]')).toHaveCount(3)
  await expect(page.locator("#suasana img[src^=\"/foto/\"]")).toHaveCount(2)
  expect(await page.locator('img[src^="/foto/"]').first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1200)
  await expect(page.locator("main form, main input")).toHaveCount(0)
  await expect(page.locator("main")).not.toContainText(/Kirim dari Rumah/i)
  await expect(page.locator('a[href^="/kirim"]')).toHaveCount(0)
  await expect(page.locator("html")).not.toContainText("GeraiExpress by")
  // Verify section order (round 5: separate Jam buka panel dropped, hours live in addr-card fold and #lokasi).
  const order = await page.locator("main section h2").evaluateAll((els) => els.map((x) => x.textContent?.trim()))
  // DEC-390: the anatomy as it is seen, not as it is written.
  const anatomy = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    const card = document.querySelector(".addr-card")!
    const kids = [...card.children].map((k) => k.getBoundingClientRect())
    const range = document.createRange()
    range.selectNodeContents(document.querySelector(".loket-ch span") ?? document.querySelector(".loket-ch")!.lastChild!)
    return {
      pad: Math.round(kids[0]!.left - card.getBoundingClientRect().left),
      top: Math.round(kids[0]!.top - card.getBoundingClientRect().top),
      cardGap: Math.round(kids[1]!.top - kids[0]!.bottom),
      switchToCard: Math.round(r(".addr-card").top - r(".loket-sw").bottom),
      chipLines: range.getClientRects().length,
      headings: [...document.querySelectorAll("main section:not(.hero-band) h2")].map((h) => (h.nextElementSibling ? Math.round(h.nextElementSibling.getBoundingClientRect().top - h.getBoundingClientRect().bottom) : 16)),
    }
  })
  const pad = page.viewportSize()!.width >= 720 ? 24 : 16
  expect(anatomy).toMatchObject({ pad, top: pad, cardGap: 12, switchToCard: 12, chipLines: 1 })
  expect(new Set(anatomy.headings)).toEqual(new Set([16]))
  expect(order).toEqual([
    "Ekspedisi di gerai ini",
    "Layanan di gerai ini",
    "Suasana gerai",
    "Cara kirim",
    "Tentang gerai",
    "Tanya Jawab",
    "Lokasi & Jam Buka",
  ])
  await expect(page.locator("#lokasi ul.hrs")).toBeVisible()
  await expect(page.locator("#lokasi")).toContainText("sebelum 16.00 WIB")
  await expect(page.locator(".hrs-panel, .gname")).toHaveCount(0)
  // Salin Alamat progressive enhancement.
  const copyBtn = page.getByRole("button", { name: "Salin Alamat" })
  await expect(copyBtn).toBeVisible()
  await copyBtn.click().catch(() => {})
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!) as { openingHoursSpecification: unknown[]; sameAs: string[]; image: string[] }
  expect(data.image).toHaveLength(3)
  expect(data.openingHoursSpecification).toHaveLength(7)
  const manifestOff = (await (await api.get(`${site}/manifest.webmanifest`)).json()) as { name: string; theme_color: string; shortcuts: Array<{ url: string }> }
  expect(manifestOff).toMatchObject({ name: "Gerai Melati Jaya", theme_color: "#15703A" })
  expect(manifestOff.shortcuts.map((x) => x.url)).toEqual(["/ongkir", "/lacak"])
  const sitemapOff = await (await api.get(`${site}/sitemap.xml`)).text()
  expect(sitemapOff).toContain("/ongkir")
  expect(sitemapOff.match(/<image:loc>https:\/\/[^<]+\/foto\/[123][^<]*<\/image:loc>/g)).toHaveLength(3)
  expect(sitemapOff).not.toContain("/kirim")
  await flat()
  if (isPhone(info)) {
    const fold = page.viewportSize()!.height
    const card = (await page.locator(".addr-card").boundingBox())!
    const dir = (await page.locator(".addr-card").getByRole("link", { name: "Petunjuk Arah" }).boundingBox())!
    expect(card.y + card.height).toBeLessThanOrEqual(fold)
    expect(dir.y + dir.height).toBeLessThanOrEqual(fold)
    // DEC-394: a landing page, not an app. Nothing is pinned to the bottom; the Menu holds every page and the place.
    expect(await page.evaluate(() => [...document.querySelectorAll("body *")].filter((el) => getComputedStyle(el).position === "fixed" && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden").length)).toBe(0)
    await page.locator("#mnav-btn").click()
    expect(await page.locator("#mnav a").allInnerTexts()).toEqual(["Beranda", "Cek Ongkir", "Cek Resi", "Lokasi & Jam Buka"])
    await page.waitForTimeout(300)
    await shot("menu", false)
    await page.locator("#mnav a", { hasText: "Lokasi" }).click()
    await expect(page.locator("#mnav")).toBeHidden()
    await expect(page.locator("#visit")).toBeInViewport()
    const clear = await page.evaluate(() => document.querySelector("#visit")!.getBoundingClientRect().top - document.querySelector("header.hdr")!.getBoundingClientRect().bottom)
    expect(clear).toBeGreaterThanOrEqual(8)
    await page.evaluate(() => window.scrollTo(0, 0))
    // DEC-390 r7: 1 quiet action (Salin Alamat without WhatsApp) is balanced and matches Petunjuk Arah width.
    const salin = (await page.locator(".addr-acts button").boundingBox())!
    expect(Math.abs(salin.x - dir.x)).toBeLessThanOrEqual(2)
    expect(Math.abs(salin.width - dir.width)).toBeLessThanOrEqual(2)
    // With WhatsApp added (2 quiet actions: Salin Alamat + WhatsApp), verify equal 50/50 row on phone.
    const prevProf = ((await (await api.get(`${APP}/api/app/settings`, { headers: h })).json()) as { data: { profile: Record<string, unknown> } }).data.profile
    expect((await api.post(`${APP}/api/app/settings/profile`, { headers: h, data: { ...prevProf, whatsapp: "081234560045" } })).status()).toBe(200)
    await page.goto(`${site}/?wa=1`)
    const dir2 = (await page.locator(".addr-card").getByRole("link", { name: "Petunjuk Arah" }).boundingBox())!
    const qBtns = await page.locator(".addr-acts .btn.quiet").all()
    expect(qBtns).toHaveLength(2)
    const qb0 = (await qBtns[0]!.boundingBox())!
    const qb1 = (await qBtns[1]!.boundingBox())!
    expect(Math.abs(qb0.y - qb1.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(qb0.width - qb1.width)).toBeLessThanOrEqual(2)
    expect(Math.abs(qb0.x - dir2.x)).toBeLessThanOrEqual(2)
    expect(Math.abs((qb1.x + qb1.width) - (dir2.x + dir2.width))).toBeLessThanOrEqual(2)
    // The two stay side by side at every width; WhatsApp never drops to a row of its own.
    const phoneSize = page.viewportSize()!
    for (const width of [640, 860, 1000, 1040, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      const [a, b] = await Promise.all(qBtns.map(async (q) => (await q.boundingBox())!))
      expect(Math.abs(a!.y - b!.y), `${width}px`).toBeLessThanOrEqual(1)
    }
    await page.setViewportSize(phoneSize)
    expect((await api.post(`${APP}/api/app/settings/profile`, { headers: h, data: { ...prevProf, whatsapp: null } })).status()).toBe(200)
    await page.goto(`${site}/?baru=1`)
    // No strip of empty space is kept under the footer for a bar that is not there.
    const under = await page.evaluate(() => document.querySelector("footer")!.getBoundingClientRect().bottom - document.querySelector("footer .wrap")!.getBoundingClientRect().bottom)
    expect(under).toBeLessThanOrEqual(24)
  } else if (page.viewportSize()!.width >= 960) {
    expect(await page.locator("header nav.tabs a").allInnerTexts()).toEqual(["Beranda", "Cek Ongkir", "Cek Resi"])
    // DEC-390 r7: desktop hero column bottoms level without stretching empty space inside .addr-card.
    const heroGeom = await page.evaluate(() => {
      const media = document.querySelector(".hero-media")!.getBoundingClientRect()
      const cardEl = document.querySelector(".addr-card")!
      const card = cardEl.getBoundingClientRect()
      const cs = getComputedStyle(cardEl)
      const padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)
      const gap = parseFloat(cs.rowGap) || 0
      const kids = [...cardEl.children].filter((el) => getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden")
      const naturalH = padV + kids.reduce((s, el) => s + el.getBoundingClientRect().height, 0) + gap * Math.max(0, kids.length - 1)
      return { diffBottom: Math.abs(media.bottom - card.bottom), cardSlack: card.height - naturalH }
    })
    expect(heroGeom.diffBottom).toBeLessThanOrEqual(2)
    expect(heroGeom.cardSlack).toBeLessThanOrEqual(10)
    // Desktop Tanya Jawab & Lokasi & Jam Buka meet left & right page edges cleanly.
    const gridEdges = await page.evaluate(() => {
      const inner = (el: Element) => {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return { l: r.left + parseFloat(cs.paddingLeft), r: r.right - parseFloat(cs.paddingRight) }
      }
      const faqs = document.querySelector(".faqs")!.getBoundingClientRect()
      const faqWrap = inner(document.querySelector(".faqs")!.closest(".wrap")!)
      const visitEl = document.querySelector("#lokasi .visit")!
      const visitWrap = inner(visitEl.closest(".wrap")!)
      const leftCol = visitEl.firstElementChild!.getBoundingClientRect()
      const rightCol = document.querySelector("#lokasi .visit-side")!.getBoundingClientRect()
      const hrs = document.querySelector("#lokasi .hrs")!.getBoundingClientRect()
      return {
        faqLeft: Math.abs(faqs.left - faqWrap.l),
        faqRight: Math.abs(faqs.right - faqWrap.r),
        visitLeft: Math.abs(leftCol.left - visitWrap.l),
        visitRight: Math.abs(rightCol.right - visitWrap.r),
        visitTop: Math.abs(leftCol.top - rightCol.top),
        visitGap: rightCol.left - hrs.right,
      }
    })
    expect(gridEdges.faqLeft).toBeLessThanOrEqual(2)
    expect(gridEdges.faqRight).toBeLessThanOrEqual(2)
    expect(gridEdges.visitLeft).toBeLessThanOrEqual(2)
    expect(gridEdges.visitRight).toBeLessThanOrEqual(2)
    expect(gridEdges.visitTop).toBeLessThanOrEqual(2)
    expect(gridEdges.visitGap).toBeLessThanOrEqual(64)
  }
  // DEC-390 r7: phone/tablet notice sits clear of the floating header card and scrolls away underneath it.
  if (page.viewportSize()!.width < 960) {
    const noticeGeom = await page.evaluate(() => {
      const hdr = document.querySelector("header.hdr")!.getBoundingClientRect()
      const n = document.querySelector(".notice")!.getBoundingClientRect()
      return { gap: n.top - hdr.bottom, dx: Math.abs(n.left - hdr.left), dw: Math.abs(n.width - hdr.width) }
    })
    expect(noticeGeom.gap).toBeGreaterThanOrEqual(8)
    expect(noticeGeom.dx).toBeLessThanOrEqual(1)
    expect(noticeGeom.dw).toBeLessThanOrEqual(1)
    await page.evaluate(() => window.scrollTo(0, 240))
    const afterScroll = await page.evaluate(() => ({
      hdrTop: document.querySelector("header.hdr")!.getBoundingClientRect().top,
      noticeTop: document.querySelector(".notice")!.getBoundingClientRect().top,
    }))
    expect(afterScroll.hdrTop).toBeLessThanOrEqual(12)
    expect(afterScroll.noticeTop).toBeLessThan(afterScroll.hdrTop)
    await page.evaluate(() => window.scrollTo(0, 0))
  }
  await shot("beranda")
  await shot("layar-pertama", false)

  // Save baseline start line of `/` main band for cross-page comparison.
  const startTop = async () => page.evaluate(() => {
    const hdr = document.querySelector("header.hdr")!.getBoundingClientRect()
    const notice = document.querySelector(".notice")?.getBoundingClientRect()
    const topAnchor = notice ? notice.bottom : hdr.bottom
    const band = document.querySelector("main > :first-child")!
    const innerTop = band.getBoundingClientRect().top + parseFloat(getComputedStyle(band).paddingTop)
    return Math.round(innerTop - topAnchor)
  })
  const homeStart = await startTop()
  expect(homeStart).toBeGreaterThanOrEqual(24)
  // The top of a page breathes like the rest of it: title, its facts, and the card below are separate groups (docs/visual/03 "Anatomy").
  const between = (a: string, b: string) => page.evaluate(([x, y]) => Math.round(document.querySelector(y!)!.getBoundingClientRect().top - document.querySelector(x!)!.getBoundingClientRect().bottom), [a, b])
  if (page.viewportSize()!.width < 860) {
    expect(await between(".pcopy", ".loket")).toBe(24)
    expect(await between(".loket", ".hero-media")).toBe(24)
  }
  expect(await between(".pcopy h1", ".tagline")).toBe(12)

  await page.goto(`${site}/ongkir?tutup=1`)
  await oneH1()
  await expect(page.getByRole("heading", { level: 1, name: /^Cek ongkir pengiriman/ })).toBeVisible()
  await expect(page.locator("h1")).not.toContainText("Gerai Melati Jaya")
  await expect(page.locator("main")).not.toContainText("Harga publik, dari")
  await expect(page.locator(".from-line")).toContainText("Dari:")
  // Petunjuk Arah sits beside the opening state on one line, with a 44 px target, and never inside the address.
  await expect(page.locator(".from-line a")).toHaveCount(0)
  if (page.viewportSize()!.width < 960) {
    const now = await page.locator(".o-now").evaluate((el) => {
      const mid = (x: Element) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2 }
      const a = el.querySelector("a")!
      return { off: Math.abs(mid(a) - mid(el.querySelector(".state")!)), link: a.getBoundingClientRect().height }
    })
    expect(now.off).toBeLessThanOrEqual(1)
    expect(now.link).toBeGreaterThanOrEqual(44)
  }
  await expect(page.locator('a[href^="/kirim"]')).toHaveCount(0)
  const ongkirStart = await startTop()
  expect(await between(".o-head h1", ".o-facts")).toBe(16)
  // Facts a visitor comes for are body size: address here, address and hours under Lokasi.
  for (const fact of [".from-line strong", "#lokasi .vrow:not(.landmark)", "#lokasi .hrs li"]) expect(await page.locator(fact).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize)), fact).toBeGreaterThanOrEqual(16)
  expect(await between(".o-facts .state", ".o-facts .cutoff")).toBe(12)
  if (page.viewportSize()!.width < 900) {
    expect(await between(".o-head", ".hero .card")).toBe(24)
    expect(await between(".hero .card", ".o-meta")).toBe(24)
  }
  expect(Math.abs(ongkirStart - homeStart)).toBeLessThanOrEqual(2)
  if (isPhone(info)) {
    const fold = page.viewportSize()!.height
    for (const loc of [page.locator("#destText"), page.locator("#weight"), page.getByRole("button", { name: "Hitung Ongkir" })]) {
      const box = (await loc.boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(fold)
    }
    const factsGeom = await page.evaluate(() => {
      const card = document.querySelector(".hero .card")!.getBoundingClientRect()
      const from = document.querySelector(".o-facts .from-line")!.getBoundingClientRect()
      const st = document.querySelector(".o-facts .state")!.getBoundingClientRect()
      const cut = document.querySelector(".o-facts .cutoff")!.getBoundingClientRect()
      const link = document.querySelector(".o-now a") as HTMLAnchorElement | null
      return { maxBottom: Math.max(from.bottom, st.bottom, cut.bottom), cardTop: card.top, linkDeco: link ? getComputedStyle(link).textDecorationLine : "none" }
    })
    expect(factsGeom.maxBottom).toBeLessThanOrEqual(factsGeom.cardTop)
    expect(factsGeom.linkDeco).toBe("none")
  }
  await flat()
  await shot("ongkir")

  await page.goto(`${site}/lacak?tutup=1`)
  await oneH1()
  await expect(page.getByRole("heading", { level: 1, name: "Cek resi" })).toBeVisible()
  await expect(page.locator('a[href^="/kirim"]')).toHaveCount(0)
  const lacakStart = await startTop()
  expect(Math.abs(lacakStart - homeStart)).toBeLessThanOrEqual(2)
  // The white card reads against the tinted band behind it, not by a line around it.
  expect(await page.locator(".sub-band").evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("linear-gradient")
  await shot("lacak")

  await page.goto(`${site}/kirim?tutup=1`)
  await expect(page.locator("form")).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1, name: "Kirim langsung di gerai" })).toBeVisible()
  await page.goto(`${site}/kirim/isi?tutup=1`)
  await expect(page.locator("form")).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1, name: "Kirim langsung di gerai" })).toBeVisible()
  // Layout rules hold at every width and with long or missing content, not only at the three test sizes (docs/visual/03 "Anatomy").
  if (isPhone(info)) {
    const size = page.viewportSize()!
    const wrong: string[] = []
    for (const path of ["/", "/ongkir", "/lacak"]) for (const kind of ["long", "bare"] as const) {
      await page.goto(`${site}${path}?sapu=${kind}`)
      await page.evaluate((k) => {
        const text = "Jl. Raya Perumahan Griya Permata Indah Lestari Blok AA12 No. 128 RT 004 RW 015, Kabupaten Kepulauan Siau Tagulandang Biaro"
        if (k === "long") document.querySelectorAll(".bname,.from-line strong,.addr-street,.tagline").forEach((el) => { el.textContent = text })
        else document.querySelectorAll("main .state,main .cutoff,.tagline,.hero-media,.hrs").forEach((el) => el.remove())
      }, kind)
      for (let width = 320; width <= 1920; width += 40) {
        await page.setViewportSize({ width, height: 844 })
        wrong.push(...(await page.evaluate(() => {
          const d = document.documentElement, q = (x: string) => document.querySelector(x)?.getBoundingClientRect(), out: string[] = []
          if (d.scrollWidth > d.clientWidth) out.push("sideways scroll")
          const top = document.querySelector("main > :first-child")!
          if (parseFloat(getComputedStyle(top).paddingTop) < 24) out.push("tight top")
          const h = q(".o-head h1"), facts = q(".o-facts"), head = q(".o-head"), card = q(".hero .card")
          if (h && facts && head && card && card.left < head.right && card.top - head.bottom <= facts.top - h.bottom) out.push("card closer than the facts")
          return out
        })).map((x) => `${path} ${kind} ${width}: ${x}`))
      }
    }
    expect(wrong).toEqual([])
    // A phone on its side is short: the header scrolls away.
    await page.setViewportSize({ width: 844, height: 390 })
    await page.evaluate(() => window.scrollTo(0, 400))
    expect(await page.locator("header.hdr").evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0)
    await page.setViewportSize(size)
    await page.goto(`${site}/kirim/isi?tutup=1`)
  }
  // A line of running text stays readable on a wide screen: at most about 75 characters.
  expect(await page.locator("main .card > p").first().evaluate((el) => el.getBoundingClientRect().width / parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(37.5)
  const closedPost = await request.post(`${site}/kirim/isi`, { form: { senderName: "Ibu Contoh" } })
  expect(closedPost.status()).toBe(403)
  await shot("tutup")

  // Switch booking ON to verify brief, /kirim/isi, QR booking, limits, manifest & sitemap.
  await save({ ...content, booking: true })
  const manifest = (await (await api.get(`${site}/manifest.webmanifest`)).json()) as { shortcuts: Array<{ url: string }> }
  expect(manifest.shortcuts.map((x) => x.url)).toEqual(["/ongkir", "/lacak", "/kirim"])
  const sitemap = await (await api.get(`${site}/sitemap.xml`)).text()
  expect(sitemap).toContain("/ongkir")
  expect(sitemap).toContain("/kirim")
  expect(sitemap).not.toContain("/kirim/isi")
  await page.goto(`${site}/?buka=1`)
  if (isPhone(info)) {
    const fold = page.viewportSize()!.height
    const card = (await page.locator(".addr-card").boundingBox())!
    const dir = (await page.locator(".addr-card").getByRole("link", { name: "Petunjuk Arah" }).boundingBox())!
    expect(card.y + card.height).toBeLessThanOrEqual(fold)
    expect(dir.y + dir.height).toBeLessThanOrEqual(fold)
    expect((await page.locator("#mnav a").allTextContents()).slice(0, 4)).toEqual(["Beranda", "Cek Ongkir", "Cek Resi", "Kirim dari Rumah"])
  } else if (page.viewportSize()!.width >= 960) {
    expect(await page.locator("header nav.tabs a").allInnerTexts()).toEqual(["Beranda", "Cek Ongkir", "Cek Resi", "Kirim dari Rumah"])
  }

  await page.goto(`${site}/kirim`)
  await oneH1()
  await expect(page.getByRole("heading", { level: 1, name: "Kirim dari Rumah" })).toBeVisible()
  await expect(page.locator(".from-line")).toContainText("Dari:")
  await expect(page.locator("main form, main input")).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Yang perlu disiapkan" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Mulai Isi Data" })).toHaveAttribute("href", "/kirim/isi")
  await flat()
  await shot("kirim-brief")

  await page.goto(`${site}/kirim/isi`)
  await oneH1()
  await flat()
  // Phones zoom into a field below 16 px; an invalid `font` shorthand once left every field and button at 13 px.
  for (const size of await page.locator("form input:not([type=hidden],[type=radio]), form textarea, form .btn").evaluateAll((all) => all.map((x) => parseFloat(getComputedStyle(x).fontSize)))) expect(size).toBeGreaterThanOrEqual(isPhone(info) ? 16 : 15)
  await shot("kirim")
  const book = async (street: string) => {
    await page.goto(`${site}/kirim/isi`)
    await page.getByLabel("Nama pengirim").fill("Ibu Contoh")
    await page.getByLabel("No. WhatsApp pengirim").fill("081234567890")
    await page.getByLabel("Nama penerima").fill("Rina Contoh")
    await page.getByLabel("No. HP penerima").fill("085712348821")
    await page.getByLabel("Kecamatan penerima").fill("tebet")
    await page.getByRole("option", { name: /Tebet Barat/ }).click()
    await page.getByLabel("Alamat lengkap").fill(street)
    await page.getByLabel("Isi paket").fill("Pakaian")
    await page.getByRole("button", { name: "Buat Kode QR" }).click()
    await page.waitForLoadState()
  }
  await book("Jl. Contoh No. 1")
  const first = page.url()
  expect(first).toMatch(/\/kirim\/[a-z0-9]{7}$/)
  await oneH1()
  await flat()
  await shot("kode")
  await book("Jl. Contoh No. 1")
  expect(page.url()).toBe(first)
  await book("Jl. Contoh No. 2")
  await book("Jl. Contoh No. 3")
  await book("Jl. Contoh No. 4")
  await expect(page.getByText("Nomor ini belum bisa membuat kode baru.")).toBeVisible()
  await expect(page.getByLabel("Alamat lengkap")).toHaveValue("Jl. Contoh No. 4")
  await shot("ditolak")
  expect(errors.filter((x) => !/422/.test(x))).toEqual([])
})

// The same, by hand and without stubs: the owner's page saves, the site shows it, a spam code is marked and its number let in again.
test("Situs Gerai: pemilik mengatur lewat Pengaturan, menandai spam, lalu membuka blokir", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-atur")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Atur", password: "atur-e2e-kuat-123" } })
  const tenant = `a${Date.now().toString(36)}${info.project.name.slice(0, 1)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Kenanga", connect: true } })).status()).toBe(201)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)
  const open = async (name: string) => { if (page.viewportSize()!.width < 768) await page.getByRole("button", { name, exact: true }).click() }

  await page.goto(`${APP}/pengaturan/mini-site`)
  await expect(page.getByText("2 dari 8 terisi")).toBeVisible()
  await page.screenshot({ path: info.outputPath("atur-awal.png"), fullPage: true })
  await page.getByRole("radio", { name: "Ungu" }).click()
  await open("Profil & Foto")
  await page.getByLabel("Kalimat singkat").fill("Kirim paket dekat rumah")
  await page.locator('input[type="file"]').first().setInputFiles({ name: "depan.png", mimeType: "image/png", buffer: picture([210, 200, 236]) })
  await expect(page.getByText("Foto utama")).toBeVisible()
  // Edits wait while the owner looks at another page.
  await page.getByRole("link", { name: "Semua Pengaturan" }).or(page.getByRole("link", { name: /^Profil Gerai/ })).filter({ visible: true }).first().click()
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toBeVisible()
  await open("Profil & Foto")
  await expect(page.getByLabel("Kalimat singkat")).toHaveValue("Kirim paket dekat rumah")
  await open("Layanan")
  // Already ticked from the gerai's couriers; adding one keeps it.
  await expect(page.getByRole("checkbox", { name: "Kirim COD" })).toBeChecked()
  await page.getByRole("checkbox", { name: "Bantu packing" }).check()
  await expect(page.getByRole("button", { name: "Pakai Isi Otomatis" })).toBeVisible()
  await open("Sosial")
  await page.getByLabel("Instagram").fill("bukan nama akun")
  await page.getByRole("button", { name: "Simpan", exact: true }).click()
  await expect(page.getByRole("alert").filter({ hasText: "Isi nama akun saja, contoh geraianda." })).toBeVisible()
  await page.getByLabel("Instagram").fill("@geraikenanga.contoh")
  await open("Kirim dari Rumah")
  const bookingSw = page.getByRole("switch", { name: "Terima Kirim dari Rumah" })
  if (!(await bookingSw.isChecked())) await bookingSw.click()
  await page.getByRole("button", { name: "Simpan", exact: true }).click()
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toHaveCount(0)
  await page.reload()
  await expect(page.getByText("5 dari 8 terisi")).toBeVisible()
  await page.screenshot({ path: info.outputPath("atur-isi.png"), fullPage: true })

  await page.goto(`${site}/?baru=1`)
  for (const words of ["Kirim paket dekat rumah", "Bantu packing", "Kirim COD", "Berapa ongkirnya?", "@geraikenanga.contoh"]) await expect(page.getByText(words).first()).toBeVisible()
  await expect(page.locator('img[src^="/foto/1"]')).toBeVisible()
  await expect(page.locator(".btn.pri").first()).toHaveCSS("background-color", "rgb(109, 40, 217)")
  // DEC-395: one choice reaches the surfaces and the fields too, not only the buttons.
  const theme = situsTheme("ungu")
  await page.goto(`${site}/ongkir`)
  expect(await page.evaluate(() => { const s = getComputedStyle(document.documentElement); return ["--tile", "--field", "--field-edge"].map((k) => s.getPropertyValue(k).trim()) })).toEqual([theme.tile, theme.field, theme.fieldEdge])

  const book = async (street: string) => {
    await page.goto(`${site}/kirim/isi`)
    // The form never touches the edge of the screen.
    expect((await page.locator(".card").first().boundingBox())!.x).toBeGreaterThanOrEqual(16)
    await page.getByLabel("Nama pengirim").fill("Pengirim Contoh")
    await page.getByLabel("No. WhatsApp pengirim").fill("081234567890")
    await page.getByLabel("Nama penerima").fill("Rina Contoh")
    await page.getByLabel("No. HP penerima").fill("085712348821")
    await page.getByLabel("Kecamatan penerima").fill("tebet")
    await page.getByRole("option", { name: /Tebet Barat/ }).click()
    await page.getByLabel("Alamat lengkap").fill(street)
    await page.getByLabel("Isi paket").fill("Pakaian")
    await page.getByRole("button", { name: "Buat Kode QR" }).click()
    await page.waitForLoadState()
  }
  await book("Jl. Contoh No. 1")
  const inv = page.url().split("/").pop()!.toUpperCase()
  await page.goto(`${APP}/kiriman?tab=draf-qr`)
  await page.getByRole("button", { name: `Tandai Spam INV ${inv}` }).filter({ visible: true }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Ya, Tandai Spam" }).click()
  await expect(page.getByRole("button", { name: `Tandai Spam INV ${inv}` })).toHaveCount(0)
  await book("Jl. Contoh No. 2")
  await expect(page.getByText("Nomor ini belum bisa membuat kode baru.")).toBeVisible()
  await page.goto(`${APP}/pengaturan/mini-site`)
  await expect(page.getByText("5 dari 8 terisi")).toBeVisible()
  await open("Kirim dari Rumah")
  await expect(page.getByText(/7890/)).toBeVisible()
  await page.getByRole("button", { name: "Buka Blokir" }).click()
  await expect(page.getByText("Belum ada nomor yang diblokir.")).toBeVisible()
  await book("Jl. Contoh No. 3")
  await expect(page).toHaveURL(/\/kirim\/[a-z0-9]{7}$/)
})

// TASK-878 round 5: Pattern B "Papan loket" interactive switch, quick weight choices, stale quote,
// offline error handling, Cek Resi in-panel, ADR-0005 masked dropship redirect, courier services, hours fold, photo snap.
test("Situs Gerai: papan loket interaktif (switch, pilihan berat, harga lama, offline, masked redirect, sentuh bawah)", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-loket")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Loket", password: "loket-e2e-kuat-123" } })
  const tenant = `l${Date.now().toString(36)}${info.project.name.slice(0, 1)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Papan Loket", connect: true, masking: true } })).status()).toBe(201)
  expect((await api.post(`${APP}/api/app/settings/masking`, { headers: h, data: { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "standar_gerai" } })).status()).toBe(200)
  const photos: string[] = []
  for (const rgb of [[196, 214, 240], [240, 214, 180], [190, 224, 204]] as Array<[number, number, number]>) {
    const up = await api.post(`${APP}/api/app/media?purpose=photo`, { headers: { origin: APP, "content-type": "image/png" }, data: picture(rgb) })
    expect(up.status()).toBe(201)
    photos.push(((await up.json()) as { data: { id: string } }).data.id)
  }
  const day = { open: "08:00", close: "20:00" }
  const curSitus = ((await (await api.get(`${APP}/api/app/settings/situs`, { headers: h })).json()) as { data: { situs: Record<string, unknown> } }).data.situs
  expect((await api.post(`${APP}/api/app/settings/situs`, { headers: h, data: { ...curSitus, hours: [day, day, day, day, day, day, null], photos, booking: true } })).status()).toBe(200)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)
  const DEST = "5fc64714f8f44b34aa4cdd60"

  const issue = async (preset: "standar_gerai" | "dropship_toko", content: string, store?: string) => {
    const r = await request.post(`${site}/kirim`, { form: { cod: "0", senderName: "Ibu Siti Nisa", senderPhone: "081234567890", ...(store ? { senderStore: store } : {}), recipientName: "Rina Kartika", recipientPhone: "085799998821", recipientId: DEST, recipientLabel: "Tebet Barat, Tebet, Jakarta Selatan, DKI Jakarta", recipientStreet: "Jl. Tebet Barat No. 14", content, weight: "1000", "cf-turnstile-response": "dev-token" }, maxRedirects: 0 })
    expect(r.status()).toBe(303)
    const slug = r.headers().location!.split("/").pop()!
    const claim = ((await (await api.post(`${APP}/api/app/minisite-drafts/${slug}/claim`, { headers: h, data: {} })).json()) as { data: { senderId: string; recipientId: string } }).data
    expect((await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { slug, destinationAreaId: DEST, weightGram: 1000, mode: "none", serviceCode: "JT" } })).status()).toBe(201)
    await api.post(`${APP}/api/app/contacts/senders/${claim.senderId}/verify-wa`, { headers: h, data: {} })
    expect((await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: claim.senderId, recipientId: claim.recipientId, content, prohibitedAck: true, maskPreset: preset } })).status()).toBe(200)
    expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).ok()).toBe(true)
    return slug.toUpperCase()
  }
  const plainInv = await issue("standar_gerai", "Pakaian")
  const maskedInv = await issue("dropship_toko", "Sepatu", "Toko Hijab Nisa")

  let quotePosts = 0
  page.on("request", (req) => { if (req.method() === "POST" && new URL(req.url()).pathname === "/ongkir") quotePosts++ })

  await page.goto(`${site}/`)
  await expect(page.locator("h1")).toHaveCount(1)
  const sw = page.getByRole("tablist", { name: "Pilihan layanan loket" })
  const tabDatang = sw.getByRole("tab", { name: "Datang ke Gerai" })
  const tabOngkir = sw.getByRole("tab", { name: "Cek Ongkir" })
  const tabResi = sw.getByRole("tab", { name: "Cek Resi" })
  const swY0 = (await sw.boundingBox())!.y

  // Below-the-fold touches: opening hours fold, courier logo services, photo scroll-snap on phones.
  await expect(page.locator(".hrs-fold .hrs")).toBeHidden()
  await page.locator(".hrs-fold > summary").click()
  await expect(page.locator(".hrs-fold .hrs")).toBeVisible()
  await page.locator("ul.strip button.cbtn").first().click()
  await expect(page.locator("#eksp-info")).toBeVisible()
  await expect(page.locator("#eksp-info .svc-pills span").first()).toContainText(/Reguler|Kargo/)
  await expect(page.locator("#eksp-info")).not.toContainText(/Rp\s|\bhari\b/i)
  if (isPhone(info)) {
    const snap = await page.locator(".photos-sub.n2").evaluate((el) => getComputedStyle(el).scrollSnapType)
    expect(snap).toContain("x")
  }
  await page.evaluate(() => window.scrollTo(0, 0))

  // Arrow-key navigation & Back button & switch position stability & header Petunjuk Arah visibility on desktop.
  const wide = (page.viewportSize()?.width ?? 0) >= 960
  if (wide) await expect(page.locator("header a.hdr-dir")).toBeHidden()
  await tabDatang.focus()
  await page.keyboard.press("ArrowRight")
  await expect(tabOngkir).toHaveAttribute("aria-selected", "true")
  await expect(tabOngkir).toBeFocused()
  await expect(page.locator("#panel-ongkir #weight")).toBeVisible()
  if (wide) await expect(page.locator("header a.hdr-dir")).toBeVisible()
  expect(Math.abs((await sw.boundingBox())!.y - swY0)).toBeLessThanOrEqual(2)
  await page.keyboard.press("End")
  await expect(tabResi).toHaveAttribute("aria-selected", "true")
  await expect(page.locator("#panel-resi #q")).toBeVisible()
  await expect(page.locator("h1")).toHaveCount(1)
  if (wide) await expect(page.locator("header a.hdr-dir")).toBeVisible()
  await page.keyboard.press("Home")
  await expect(tabDatang).toHaveAttribute("aria-selected", "true")
  if (wide) await expect(page.locator("header a.hdr-dir")).toBeHidden()
  await page.goBack()
  await expect(tabResi).toHaveAttribute("aria-selected", "true")
  await page.goBack()
  await expect(tabOngkir).toHaveAttribute("aria-selected", "true")

  // Quick weight choices (1/2/3/5 kg) ↔ #weight two-way sync + zero slider/parcel + ZERO POST on tap.
  await expect(page.locator("#lw-r, #l-pkg")).toHaveCount(0)
  const qw = page.locator("#panel-ongkir .qw")
  const qw1 = qw.getByRole("button", { name: "1 kg" })
  const qw2 = qw.getByRole("button", { name: "2 kg" })
  const qw3 = qw.getByRole("button", { name: "3 kg" })
  const qw5 = qw.getByRole("button", { name: "5 kg" })
  await expect(qw1).toHaveAttribute("aria-pressed", "true")
  await qw5.click()
  await expect(page.locator("#panel-ongkir #weight")).toHaveValue("5000")
  await expect(qw5).toHaveAttribute("aria-pressed", "true")
  await expect(qw1).toHaveAttribute("aria-pressed", "false")
  await page.locator("#panel-ongkir").getByRole("radio", { name: "kg", exact: true }).check()
  await page.locator("#panel-ongkir #weight").fill("3")
  await expect(qw3).toHaveAttribute("aria-pressed", "true")
  await page.locator("#panel-ongkir #weight").fill("2.5")
  for (const b of [qw1, qw2, qw3, qw5]) await expect(b).toHaveAttribute("aria-pressed", "false")
  await qw2.click()
  await expect(page.locator("#panel-ongkir #weight")).toHaveValue("2")
  await expect(qw2).toHaveAttribute("aria-pressed", "true")
  expect(quotePosts).toBe(0)

  // Quote opens in-panel, cheapest marked yellow, outdated on weight change + Hitung Ulang.
  await page.locator("#panel-ongkir #destText").fill("tebet")
  await page.locator("#panel-ongkir .ac").getByRole("option", { name: /^Tebet, Jakarta Selatan/ }).click()
  await page.locator("#panel-ongkir").getByRole("button", { name: "Hitung Ongkir" }).click()
  await expect(page.locator("#panel-ongkir .loket-res .rates li").first()).toBeVisible()
  expect(quotePosts).toBe(1)
  await expect(page.locator('#panel-ongkir .rates li[data-cheapest="1"] mark.mk')).toBeVisible()
  await qw5.click()
  await expect(page.locator("#panel-ongkir .loket-res")).toHaveAttribute("data-stale", "1")
  await expect(page.locator("#panel-ongkir .stale-note")).toBeVisible()
  await expect(page.locator("#panel-ongkir").getByRole("button", { name: "Hitung Ulang" })).toBeVisible()
  expect(quotePosts).toBe(1)
  await page.locator("#panel-ongkir").getByRole("button", { name: "Hitung Ulang" }).click()
  await expect(page.locator("#panel-ongkir .stale-note")).toHaveCount(0)
  expect(quotePosts).toBe(2)

  // A weight changed while the answer is on its way: the prices that arrive are marked as the old ones.
  let free = () => {}
  const held = new Promise<void>((ok) => { free = ok })
  await page.route(`${site}/ongkir`, async (r) => { if (r.request().method() === "POST") await held; await r.continue() })
  await page.locator("#panel-ongkir").getByRole("button", { name: "Hitung Ongkir" }).click()
  await expect(page.locator("#panel-ongkir").getByRole("button", { name: "Menghitung…" })).toBeVisible()
  await qw1.click()
  await expect(page.locator("#panel-ongkir .stale-note")).toBeVisible()
  const third = page.waitForResponse((r) => new URL(r.url()).pathname === "/ongkir" && r.request().method() === "POST")
  free()
  await (await third).finished()
  expect(quotePosts).toBe(3)
  await page.waitForTimeout(150)
  await expect(page.locator("#panel-ongkir .loket-res h2")).toBeVisible()
  await expect(page.locator("#panel-ongkir").getByRole("button", { name: "Hitung Ulang" })).toBeVisible()
  await expect(page.locator("#panel-ongkir .stale-note")).toBeVisible()
  await page.unroute(`${site}/ongkir`)
  await page.locator("#panel-ongkir").getByRole("button", { name: "Hitung Ulang" }).click()
  await expect(page.locator("#panel-ongkir .stale-note")).toHaveCount(0)

  // Keyboard: the choice under the arrow keys is the one read out; Escape keeps a late answer from opening the list again.
  const dest = page.locator("#panel-ongkir #destText"), list = page.locator("#panel-ongkir .ac")
  await dest.fill("tebet")
  await expect(list.getByRole("option").first()).toBeVisible()
  await dest.press("ArrowDown")
  await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected", "true")
  await expect(dest).toHaveAttribute("aria-activedescendant", (await list.getByRole("option").first().getAttribute("id"))!)
  await dest.press("Enter")
  await expect(dest).toHaveValue(/^Tebet, Jakarta Selatan/)
  let answer = () => {}
  const waits = new Promise<void>((ok) => { answer = ok })
  await page.route(/\/area\?q=coblong/, async (r) => { await waits; await r.continue() })
  const asked = page.waitForRequest(/\/area\?q=coblong/), answered = page.waitForResponse(/\/area\?q=coblong/)
  await dest.fill("coblong")
  await asked
  await dest.press("Escape")
  answer()
  await (await answered).finished()
  await page.waitForTimeout(150)
  await expect(list).toBeHidden()
  await dest.fill("tebet")
  await list.getByRole("option", { name: /^Tebet, Jakarta Selatan/ }).click()

  // Offline error inside panel shows way-out link to full `/ongkir`.
  await page.route(`${site}/ongkir`, (r) => r.request().method() === "POST" ? r.abort("failed") : r.continue())
  await page.locator("#panel-ongkir").getByRole("button", { name: "Hitung Ulang" }).click()
  await expect(page.locator("#panel-ongkir .way-out a")).toHaveAttribute("href", "/ongkir")
  await page.unroute(`${site}/ongkir`)

  // Ordinary tracking renders inside `#panel-resi` without leaving `/`.
  await tabResi.click()
  await page.locator("#panel-resi #q").fill(plainInv)
  await page.locator("#panel-resi").getByRole("button", { name: "Cek Resi" }).click()
  await expect(page.locator("#panel-resi .loket-res")).toContainText(`INV ${plainInv}`)
  await expect(page).toHaveURL(/\/#panel=resi$/)

  // Masked dropship shipment (ADR-0005) redirects to `/lacak?q=` under neutral `Cek Resi` chrome.
  await page.locator("#panel-resi #q").fill(maskedInv)
  await page.locator("#panel-resi").getByRole("button", { name: "Cek Resi" }).click()
  await expect(page).toHaveURL(new RegExp(`/lacak\\?q=${maskedInv}$`))
  // The same from the page itself: nothing of this gerai may stay around a masked parcel.
  await page.goto(`${site}/lacak`)
  await page.locator("#q").fill(maskedInv)
  await page.getByRole("button", { name: "Cek Resi", exact: true }).click()
  await expect(page.locator("html[data-masked]")).toHaveCount(1)
  await expect(page).toHaveURL(new RegExp(`/lacak\\?q=${maskedInv}$`))
  await expect(page.locator("header .bname")).toHaveText("Cek Resi")
  await expect(page.locator("body")).not.toContainText("Gerai Papan Loket")
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

// TASK-878 round 6: courier logo real-ink precision check (rendered ink height, area, optical center, orphan-free grid, tap hint).
test("Situs Gerai: logo ekspedisi presisi (luas tinta, tinggi, pusat optik, grid tanpa yatim)", async ({ page, context, request }, info) => {
  const email = uniqueEmail("e2e-logo")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Logo", password: "logo-e2e-kuat-123" } })
  const tenant = `g${Date.now().toString(36)}${info.project.name.slice(0, 1)}`
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: tenant, name: "Gerai Presisi Logo", connect: true } })).status()).toBe(201)
  const site = APP.replace("app.geraiexpress", `${tenant}.geraimitra`)

  await page.goto(`${site}/`)
  await expect(page.locator("ul.strip img")).toHaveCount(9)
  await expect(page.getByText("Ketuk logo untuk lihat layanan")).toBeVisible()
  await page.locator("ul.strip").scrollIntoViewIfNeeded()

  const measured = await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>("ul.strip img")]
    const out: Array<{ key: string; w: number; h: number; inkW: number; inkH: number; inkArea: number; optCy: number; rowTop: number }> = []
    for (const img of imgs) {
      await img.decode()
      const r = img.getBoundingClientRect()
      const scale = 2
      const cw = Math.max(1, Math.round(r.width * scale))
      const ch = Math.max(1, Math.round(r.height * scale))
      const cv = document.createElement("canvas")
      cv.width = cw
      cv.height = ch
      const ctx = cv.getContext("2d")!
      ctx.drawImage(img, 0, 0, cw, ch)
      const data = ctx.getImageData(0, 0, cw, ch).data
      let minX = cw, maxX = -1, minY = ch, maxY = -1, count = 0, sumY = 0
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const i = (y * cw + x) * 4
          const a = data[i + 3]!
          if (a > 24 && !(data[i]! > 245 && data[i + 1]! > 245 && data[i + 2]! > 245)) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
            count++
            sumY += y
          }
        }
      }
      const inkW = (maxX - minX + 1) / scale
      const inkH = (maxY - minY + 1) / scale
      const inkArea = count / (scale * scale)
      const optCy = r.top + (sumY / count) / scale
      const liTop = img.closest("li")!.getBoundingClientRect().top
      out.push({ key: img.dataset.c ?? "", w: +r.width.toFixed(1), h: +r.height.toFixed(1), inkW: +inkW.toFixed(1), inkH: +inkH.toFixed(1), inkArea: Math.round(inkArea), optCy: +optCy.toFixed(2), rowTop: Math.round(liTop) })
    }
    return out
  })

  const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }
  const areas = measured.map((m) => m.inkArea)
  const medArea = med(areas)
  const minArea = Math.min(...areas)
  const maxArea = Math.max(...areas)
  console.log(`[logo-metrics ${info.project.name}] medArea=${medArea} min=${minArea} max=${maxArea} ratio=${(maxArea / minArea).toFixed(2)}`, JSON.stringify(measured))

  for (const m of measured) {
    expect(m.inkH, `${m.key} inkH`).toBeGreaterThanOrEqual(12)
    expect(m.inkH, `${m.key} inkH`).toBeLessThanOrEqual(39)
    expect(Math.abs(m.inkArea - medArea) / medArea, `${m.key} inkArea=${m.inkArea} med=${medArea}`).toBeLessThanOrEqual(0.20)
  }
  expect(maxArea / minArea).toBeLessThanOrEqual(1.40)

  // Group into visual rows by li top and verify zero orphans + optical vertical center <= 3 px from row median.
  const rows: typeof measured[] = []
  for (const m of measured) {
    const row = rows.find((g) => Math.abs(g[0]!.rowTop - m.rowTop) <= 12)
    if (row) row.push(m)
    else rows.push([m])
  }
  const vw = page.viewportSize()!.width
  if (vw < 960) expect(rows.map((r) => r.length)).toEqual([3, 3, 3])
  else expect(rows.map((r) => r.length)).toEqual([9])
  for (const row of rows) {
    const rowMedCy = med(row.map((x) => x.optCy))
    for (const m of row) {
      expect(Math.abs(m.optCy - rowMedCy), `${m.key} optCy=${m.optCy} rowMed=${rowMedCy}`).toBeLessThanOrEqual(3)
    }
  }

  // DEC-390 r7: courier strip + hint edges/centering hold across every count 9..1.
  const codes = ["spx", "pos", "anteraja", "lion", "JT", "iDexpress", "Sap", "SiCepat"]
  for (let n = 9; n >= 1; n--) {
    if (n < 9) {
      const code = codes[9 - n - 1]!
      expect((await api.post(`${APP}/api/app/settings/couriers/${code}`, { headers: h, data: { enabled: false } })).status()).toBe(200)
    }
    await page.goto(`${site}/?n=${n}`)
    await expect(page.locator(`ul.strip[data-n="${n}"] img`)).toHaveCount(n)
    const stripGeom = await page.evaluate(() => {
      const ul = document.querySelector("ul.strip")!
      const wrap = ul.closest(".wrap")!
      const wcs = getComputedStyle(wrap)
      const wr = wrap.getBoundingClientRect()
      const wl = wr.left + parseFloat(wcs.paddingLeft)
      const wrEdge = wr.right - parseFloat(wcs.paddingRight)
      const items = [...ul.querySelectorAll("li")].map((li) => {
        const lr = li.getBoundingClientRect()
        const img = li.querySelector("img")!.getBoundingClientRect()
        return { top: Math.round(lr.top), l: img.left, r: img.right, liL: lr.left, liR: lr.right }
      })
      const rows: Array<typeof items> = []
      for (const it of items) {
        const g = rows.find((r) => Math.abs(r[0]!.top - it.top) <= 12)
        if (g) g.push(it)
        else rows.push([it])
      }
      const hintAlign = getComputedStyle(document.querySelector(".strip-hint")!).textAlign
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth
      return {
        overflow,
        hintAlign,
        rows: rows.map((r) => ({
          leftGap: Math.min(...r.map((x) => x.l)) - wl,
          rightGap: wrEdge - Math.max(...r.map((x) => x.r)),
          cellLeftGap: Math.min(...r.map((x) => x.liL)) - wl,
          cellRightGap: wrEdge - Math.max(...r.map((x) => x.liR)),
        })),
      }
    })
    expect(stripGeom.overflow, `n=${n} overflow`).toBe(0)
    if (vw >= 960 && n >= 6) {
      expect(stripGeom.hintAlign, `n=${n} hintAlign`).toBe("left")
      expect(stripGeom.rows[0]!.leftGap, `n=${n} leftEdge`).toBeLessThanOrEqual(4)
      expect(stripGeom.rows[0]!.rightGap, `n=${n} rightEdge`).toBeLessThanOrEqual(4)
    } else {
      expect(stripGeom.hintAlign, `n=${n} hintAlign`).toBe("center")
      for (const [ri, rg] of stripGeom.rows.entries()) {
        expect(Math.abs(rg.cellLeftGap - rg.cellRightGap), `n=${n} row=${ri} cellL=${rg.cellLeftGap.toFixed(1)} cellR=${rg.cellRightGap.toFixed(1)}`).toBeLessThanOrEqual(2)
      }
    }
  }
})
