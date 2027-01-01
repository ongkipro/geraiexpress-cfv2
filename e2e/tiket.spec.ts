import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail, sideways, scrolledBy } from "./helpers"
import type { APIRequestContext, Page } from "@playwright/test"

// TASK-745 (DEC-275, spec 04 §4, visual 06 §5): Tiket against the in-memory Mengantar mock — the owner opens Tiket from
// the sidebar, raises a shipment ticket from Detail Kiriman, finds it under Diproses, opens the conversation, replies,
// and sees the `Perlu Dibalas` badge once Mengantar answers; a Kasir is never offered a claim; on a phone the
// conversation is its own page with the composer in view.
const h = { origin: APP, "content-type": "application/json" }
const MESSAGE = "Paket belum bergerak sejak tiga hari, mohon dicek ke kurir J&T."
const REPLY = "Terima kasih, kami tunggu kabarnya."

async function seedIssued(api: APIRequestContext, request: APIRequestContext, tag: string): Promise<string> {
  const email = uniqueEmail(tag)
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Tiket", password: "tiket-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `t${Date.now().toString(36)}`, name: "Gerai Tiket", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
  return slug
}

/** The sidebar `Tiket` entry; on phones the sidebar is the `Menu` sheet. */
async function openTiketFromSidebar(page: Page, phone: boolean) {
  if (phone) await page.getByRole("navigation", { name: "Navigasi utama" }).getByRole("button", { name: "Menu" }).click()
  await page.getByRole("navigation", { name: "Menu utama" }).getByRole("link", { name: /^Tiket/ }).click()
  await expect(page).toHaveURL(/\/tiket$/)
  await expect(page.getByRole("heading", { name: "Tiket", level: 1 })).toBeVisible()
}

/** `Buat Tiket` sheet: shipment ticket, category from the shadcn Select (never a platform select, DEC-260). */
async function fillShipmentTicket(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Buat Tiket" })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole("radio", { name: /Masalah Pengiriman/ })).toBeChecked()
  // As high as a phone with its keyboard open: a forgotten Kategori is above the message, and pressing Kirim shows it.
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: 440 })
  await sheet.getByLabel("Pesan *").fill(MESSAGE)
  await sheet.getByLabel("Pesan *").evaluate((el) => { const area = el.closest(".overflow-y-auto")!; area.scrollTop = area.scrollHeight })
  await expect(sheet.getByRole("combobox", { name: "Kategori" })).not.toBeInViewport()
  await sheet.getByRole("button", { name: "Kirim ke Mengantar" }).click()
  await expect(sheet.getByText("Pilih kategori kendala.")).toBeInViewport({ ratio: 1 })
  await page.setViewportSize(size)
  await sheet.getByRole("combobox", { name: "Kategori" }).click()
  await page.getByRole("option", { name: "Pengiriman tidak ada update" }).click()
  // The message counts trimmed characters and asks for 30.
  await sheet.getByLabel("Pesan *").fill("Terlalu pendek")
  await sheet.getByRole("button", { name: "Kirim ke Mengantar" }).click()
  await expect(sheet.getByText("Pesan minimal 30 karakter.")).toBeVisible()
  // A click on the page behind (wide screens only) keeps the sheet and its text.
  if (page.viewportSize()!.width >= 1024) {
    await page.mouse.click(20, 400)
    await expect(sheet.getByLabel("Pesan *")).toHaveValue("Terlalu pendek")
  }
  await sheet.getByLabel("Pesan *").fill(MESSAGE)
  await sheet.getByRole("button", { name: "Kirim ke Mengantar" }).click()
  await expect(sheet).toHaveCount(0)
}

test("Tiket: owner raises a shipment ticket from Detail Kiriman, replies, and sees the badge", async ({ page, context, request }, info) => {
  const phone = isPhone(info)
  const api = context.request
  const slug = await seedIssued(api, request, "e2e-tiket")

  await page.goto(`${APP}/`)
  await openTiketFromSidebar(page, phone)
  await expect(page.getByText("Belum ada tiket", { exact: true })).toBeVisible()
  await expect(page.getByText("Paket bermasalah? Buat tiket di sini.")).toBeVisible()

  await page.goto(`${APP}/kiriman/${slug}`)
  const section = page.getByRole("region", { name: "Tiket", exact: true })
  await expect(section.getByText("Belum ada tiket.")).toBeVisible()
  await section.getByRole("button", { name: "Buat Tiket" }).click()
  // The owner may also raise claims; a type that does not apply to this INV is disabled with its reason.
  await expect(page.getByRole("dialog", { name: "Buat Tiket" }).getByRole("radio", { name: /Klaim Rusak\/Hilang/ })).toHaveCount(1)
  // Closed or reloaded before it was sent: the message of this INV is still there.
  await page.getByLabel("Pesan *").fill("Belum selesai ditulis")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "Buat Tiket" })).toHaveCount(0)
  await page.reload()
  await section.getByRole("button", { name: "Buat Tiket" }).click()
  await expect(page.getByLabel("Pesan *")).toHaveValue("Belum selesai ditulis")
  await fillShipmentTicket(page)

  // The sheet closes on the new ticket's conversation.
  await expect(page).toHaveURL(/\/tiket\/[^/?]+/)
  const ticketId = decodeURIComponent(new URL(page.url()).pathname.split("/").pop()!)
  const thread = page.getByRole("list", { name: "Percakapan" })
  await expect(thread.getByText(MESSAGE)).toBeVisible()
  await expect(page.getByText(ticketId).first()).toBeVisible()

  if (phone) {
    // Phones: the conversation is a page (no list beside it) and the composer is in view at the bottom.
    await expect(page.getByRole("region", { name: "Daftar tiket" })).toHaveCount(0)
    const composer = page.getByRole("form", { name: "Balas tiket" })
    await expect(composer.getByLabel("Tulis balasan")).toBeVisible()
    const box = (await composer.boundingBox())!
    expect(Math.round(box.y + box.height)).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
    expect((await composer.getByRole("button", { name: "Kirim Balasan" }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await page.getByRole("link", { name: "Semua tiket" }).click()
    await expect(page).toHaveURL(/\/tiket(\?.*)?$/)
  } else {
    await page.goto(`${APP}/tiket`)
  }

  // A new shipment ticket is `Open` (Menunggu Balasan): it is listed under Diproses.
  await page.getByRole("tab", { name: /^Diproses/ }).click()
  await expect(page).toHaveURL(/tab=diproses/)
  await page.getByRole("list", { name: "Tiket" }).getByRole("link", { name: new RegExp(ticketId) }).click()
  await expect(page).toHaveURL(new RegExp(`/tiket/${ticketId}`))
  await expect(thread.getByText(MESSAGE)).toBeVisible()

  const composer = page.getByRole("form", { name: "Balas tiket" })
  await composer.getByLabel("Tulis balasan").fill("Oke")
  await expect(composer.getByRole("button", { name: "Kirim Balasan" })).toBeDisabled()
  // A saved reply is inserted after what was typed (never over it), and the unsent draft survives a reload.
  await composer.getByRole("button", { name: "Template" }).click()
  await page.getByRole("menuitem", { name: /^Mohon dibantu cek posisi terakhir paket/ }).click()
  await expect(composer.getByLabel("Tulis balasan")).toHaveValue("Oke Mohon dibantu cek posisi terakhir paket dan perkiraan tiba di penerima.")
  await page.reload()
  await expect(page.getByRole("form", { name: "Balas tiket" }).getByLabel("Tulis balasan")).toHaveValue(/^Oke Mohon dibantu/)
  await composer.getByLabel("Tulis balasan").fill(REPLY)
  await composer.getByRole("button", { name: "Kirim Balasan" }).click()
  await expect(thread.getByText(REPLY)).toBeVisible({ timeout: 15_000 })
  await expect(composer.getByLabel("Tulis balasan")).toHaveValue("")
  await page.reload()
  await expect(page.getByRole("form", { name: "Balas tiket" }).getByLabel("Tulis balasan")).toHaveValue("")

  // Mengantar answers (mock): opening the ticket reads it live and the mirror moves to `Replied` → badge 1.
  expect((await api.post(`${APP}/api/app/dev/ticket-reply`, { headers: h, data: { ticketId, from: "MENGANTAR", message: "Sudah kami teruskan ke kurir, ditunggu." } })).ok()).toBe(true)
  expect((await api.get(`${APP}/api/app/tickets/${encodeURIComponent(ticketId)}`)).ok()).toBe(true)
  const ws = ((await (await api.get(`${APP}/api/app/workspace`)).json()) as { data: { badges: { tiket?: number } } }).data
  expect(ws.badges.tiket).toBe(1)
  await page.goto(`${APP}/tiket`)
  await expect(page.getByRole("tab", { name: /^Perlu Dibalas\s*1/ })).toBeVisible()
  if (info.project.name === "desktop-1280") {
    await expect(page.getByRole("navigation", { name: "Menu utama" }).locator('[aria-label="1 tiket perlu dibalas"]')).toBeVisible()
  }

  // TIKET-12: an answer that asks for nothing is put away here only, and can be brought back.
  const shot = async (name: string) => {
    expect(await sideways(page)).toBe(0)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}-${info.project.name}.png` })
  }
  await page.getByRole("list", { name: "Tiket" }).getByRole("link", { name: new RegExp(ticketId) }).click()
  const away = thread.getByRole("button", { name: "Tidak Perlu Dibalas" })
  await expect(away).toBeInViewport()
  await expect(thread.getByText("Hanya di GeraiExpress. Status di Mengantar tidak berubah.")).toBeVisible()
  if (phone) {
    // Not under the pinned composer.
    const b = (await away.boundingBox())!
    expect(b.height).toBeGreaterThanOrEqual(44)
    expect(b.y + b.height).toBeLessThanOrEqual((await composer.boundingBox())!.y)
  }
  await shot("tiket-perlu")
  const scrolled = await scrolledBy(page)
  const reread = page.waitForResponse("**/api/app/workspace")
  await away.click()
  await expect(thread.getByRole("button", { name: "Kembalikan ke Perlu Dibalas" })).toBeVisible()
  // The badge is read again without moving the page away from the undo.
  await reread
  await page.waitForTimeout(500)
  expect(await scrolledBy(page)).toBe(scrolled)
  await shot("tiket-tidak-perlu")
  if (info.project.name === "desktop-1280") await expect(page.locator('[aria-label="1 tiket perlu dibalas"]')).toHaveCount(0)
  await page.goto(`${APP}/tiket?tab=selesai`)
  await expect(page.getByRole("tab", { name: /^Selesai\s*1/ })).toBeVisible()
  await expect(page.getByRole("list", { name: "Tiket" }).getByText("Tidak Perlu Dibalas")).toBeVisible()
  await shot("tiket-selesai")
  await page.getByRole("list", { name: "Tiket" }).getByRole("link", { name: new RegExp(ticketId) }).click()
  await thread.getByRole("button", { name: "Kembalikan ke Perlu Dibalas" }).click()
  await expect(away).toBeVisible()
  await page.goto(`${APP}/tiket`)
  await expect(page.getByRole("tab", { name: /^Perlu Dibalas\s*1/ })).toBeVisible()
})

test("Tiket: a Kasir raises shipment tickets but is never offered a claim", async ({ context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "role projection, one width is enough")
  const api = context.request
  const slug = await seedIssued(api, request, "e2e-tiket-k")
  const kasir = uniqueEmail("e2e-tiket-kasir")
  expect((await api.post(`${APP}/api/app/members/invitations`, { headers: h, data: { email: kasir } })).status()).toBe(201)
  const { link } = await lastMail(request, kasir, "kasir_invite")
  const k = await context.browser()!.newContext()
  const kp = await k.newPage()
  await kp.goto(link!)
  await kp.getByLabel("Nama lengkap").fill("Kasir Tiket")
  await kp.getByLabel("Buat kata sandi").fill("kasir-tiket-kuat-1")
  await kp.getByRole("button", { name: "Buat Akun" }).click()
  await expect(kp.getByRole("heading", { name: "Tugas Loket Hari Ini" })).toBeVisible()

  await kp.goto(`${APP}/kiriman/${slug}`)
  await kp.getByRole("region", { name: "Tiket", exact: true }).getByRole("button", { name: "Buat Tiket" }).click()
  const sheet = kp.getByRole("dialog", { name: "Buat Tiket" })
  await expect(sheet.getByRole("radio", { name: /Masalah Pengiriman/ })).toBeChecked()
  await expect(sheet.getByRole("radio", { name: /Klaim Retur/ })).toHaveCount(0)
  await expect(sheet.getByRole("radio", { name: /Klaim Rusak\/Hilang/ })).toHaveCount(0)
  // The server refuses a Kasir's claim whatever the UI shows (spec 04 §4.1).
  expect((await kp.request.post(`${APP}/api/app/tickets`, { headers: h, data: { slug, type: "damaged", packageReceived: "not_received", message: MESSAGE } })).status()).toBe(403)
  await k.close()
})

/** A noisy photo as a phone camera makes it: a valid JPG over 2 MB. */
async function bigJpeg(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement("canvas")
    c.width = 2400
    c.height = 1800
    const ctx = c.getContext("2d")!
    const img = ctx.createImageData(c.width, c.height)
    let seed = 1
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const v = seed >>> 24
      img.data.set([v, (v * 7) & 255, (v * 13) & 255, 255], i)
    }
    ctx.putImageData(img, 0, 0)
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/jpeg", 1))
    const url = await new Promise<string>((r) => { const f = new FileReader(); f.onload = () => r(String(f.result)); f.readAsDataURL(blob) })
    return url.split(",")[1]!
  })
  return Buffer.from(b64, "base64")
}

/** A 1×1 JPG: the smallest evidence photo that decodes. */
const smallJpeg = (page: Page) => page.evaluate(async () => {
  const c = document.createElement("canvas")
  c.width = c.height = 1
  return new Promise<string>((r) => r(c.toDataURL("image/jpeg").split(",")[1]!))
}).then((b) => Buffer.from(b, "base64"))

const noSideScroll = async (page: Page) => expect(await sideways(page)).toBe(0)
const shot = async (page: Page, name: string, project: string) => { if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}-${project}.png` }) }

/** A lost parcel with a claim draft and two evidence photos. */
async function seedClaim(page: Page, api: APIRequestContext, request: APIRequestContext, tag: string): Promise<string> {
  const slug = await seedIssued(api, request, tag)
  expect((await api.post(`${APP}/api/app/dev/provider-status`, { headers: h, data: { slug, category: "LOST" } })).ok()).toBe(true)
  await page.goto(`${APP}/`)
  const photo = await smallJpeg(page)
  const ids: string[] = []
  for (let i = 0; i < 2; i++) {
    const up = await api.post(`${APP}/api/app/media?purpose=claim`, { headers: { origin: APP, "content-type": "image/jpeg" }, data: photo })
    ids.push(((await up.json()) as { data: { id: string } }).data.id)
  }
  expect((await api.post(`${APP}/api/app/shipments/${slug}/claim`, { headers: h, data: { kind: "hilang", note: "Paket tidak bergerak sejak dijemput", evidenceIds: ids } })).ok()).toBe(true)
  return slug
}

async function openPacket(page: Page, slug: string) {
  await page.goto(`${APP}/kiriman?tab=kendala&bucket=bisa_klaim`)
  await page.getByRole("button", { name: "Paket klaim" }).click()
  const packet = page.getByRole("region", { name: `Paket klaim INV ${slug.toUpperCase()}` })
  await expect(packet.getByRole("button", { name: "Salin Paket Klaim" })).toBeVisible()
  return packet
}

test("Tiket: a photo over 2 MB is reduced before upload, and a failed upload can be tried again", async ({ page, context, request }) => {
  const slug = await seedIssued(context.request, request, "e2e-tiket-foto")
  await page.goto(`${APP}/kiriman/${slug}`)
  await page.getByRole("region", { name: "Tiket", exact: true }).getByRole("button", { name: "Buat Tiket" }).click()
  const sheet = page.getByRole("dialog", { name: "Buat Tiket" })
  await expect(sheet.getByText("Foto besar dikecilkan otomatis. Video ≤ 10 MB (MP4, MOV) · maks. 9")).toBeVisible()
  // The category says what to write.
  await sheet.getByRole("combobox", { name: "Kategori" }).click()
  await page.getByRole("option", { name: "Permintaan tahan paket" }).click()
  await expect(sheet.getByText("Tulis sampai tanggal berapa paket ditahan.")).toBeVisible()

  const photo = await bigJpeg(page)
  expect(photo.length).toBeGreaterThan(2_097_152)
  let calls = 0
  await page.route("**/api/app/tickets/attachments", (r) => (++calls === 1 ? r.fulfill({ status: 502, json: { ok: false, error: { code: "TICKET_UPSTREAM_UNAVAILABLE", message: "Mengantar belum bisa dihubungi. Coba lagi sebentar.", field_errors: {} } } }) : r.continue()))
  await sheet.locator('input[type="file"]').setInputFiles({ name: "paket rusak.jpg", mimeType: "image/jpeg", buffer: photo })
  await expect(sheet.getByText("paket rusak.jpg: Mengantar belum bisa dihubungi. Coba lagi sebentar.")).toBeVisible({ timeout: 30_000 })
  const sent = page.waitForResponse((r) => r.url().endsWith("/tickets/attachments") && r.status() === 200)
  await sheet.getByRole("button", { name: "Coba lagi unggah paket rusak.jpg" }).click()
  const { data } = (await (await sent).json()) as { data: { fileName: string; size: number } }
  expect(data.fileName).toBe("paket rusak.jpg")
  expect(data.size).toBeLessThanOrEqual(2_097_152)
  await expect(sheet.getByText("Siap", { exact: true })).toBeVisible()
  await noSideScroll(page)
})

test("Klaim: a draft opens as a filled-in ticket with its photos; closing sends nothing", async ({ page, context, request }, info) => {
  const api = context.request
  const slug = await seedClaim(page, api, request, "e2e-tiket-klaim")
  const packet = await openPacket(page, slug)
  const start = packet.getByRole("button", { name: "Siapkan Klaim ke Mengantar" })
  await start.click()
  const sheet = page.getByRole("dialog", { name: "Buat Tiket" })
  await expect(sheet.getByRole("radio", { name: /Klaim Rusak\/Hilang/ })).toBeChecked()
  await expect(sheet.getByRole("radio", { name: "Belum diterima" })).toBeChecked()
  await expect(sheet.getByText("Foto bukti diunggah ke server Mengantar.")).toBeVisible()
  await expect(sheet.getByText("Siap", { exact: true })).toHaveCount(2)
  await expect(sheet.getByText("bukti-1.jpg")).toBeVisible()
  await expect(sheet.getByText("Diajukan setelah batas waktu kurir; Mengantar bisa menolak.")).toHaveCount(0)
  await noSideScroll(page)
  await shot(page, "tiket-klaim-siap", info.project.name)

  // Closing the sheet creates no ticket.
  await sheet.getByRole("button", { name: "Batal" }).click()
  await expect(sheet).toHaveCount(0)
  const items = async () => ((await (await api.get(`${APP}/api/app/shipments/${slug}/tickets`)).json()) as { data: { items: unknown[] } }).data.items
  expect(await items()).toEqual([])

  await start.click()
  const text = sheet.getByLabel("Pesan *")
  await expect(text).toHaveValue(/Klaim paket hilang\n[\s\S]*Keterangan: Paket tidak bergerak sejak dijemput\nFoto bukti: 2 lampiran, dikirim bersama pesan ini$/)
  // Removing a photo corrects the line, until the owner edits the text.
  await sheet.getByRole("button", { name: "Hapus lampiran bukti-2.jpg" }).click()
  await expect(text).toHaveValue(/Foto bukti: 1 lampiran, dikirim bersama pesan ini$/)
  await sheet.getByRole("button", { name: "Kirim ke Mengantar" }).click()
  await expect(page).toHaveURL(/\/tiket\/[^/?]+/)
  const thread = page.getByRole("list", { name: "Percakapan" })
  await expect(thread.getByText(/Klaim paket hilang/)).toBeVisible()
  await expect(thread.getByText(/^Anda · /)).toBeVisible()
  await expect(thread.getByRole("link", { name: "Foto 1" })).toBeVisible()
  await expect(thread.getByRole("link", { name: "Foto 2" })).toHaveCount(0)
  await expect(page.getByText("Paket: belum diterima")).toBeVisible()
  await expect(page.getByRole("link", { name: "Tutup atau prioritaskan di Mengantar" })).toHaveAttribute("href", "https://sandbox.mengantar.com")
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await page.getByRole("button", { name: "Salin nomor tiket" }).click()
  await expect(page.getByText("Tersalin", { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(decodeURIComponent(new URL(page.url()).pathname.split("/").pop()!))
  if (isPhone(info)) for (const name of ["Salin nomor tiket", "Salin resi"]) expect((await page.getByRole("button", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await noSideScroll(page)
  await shot(page, "tiket-klaim-percakapan", info.project.name)

  // The claim has its ticket now: it cannot be prepared twice, and the create sheet leads to that ticket.
  const again = await openPacket(page, slug)
  await expect(again.getByRole("button", { name: "Siapkan Klaim ke Mengantar" })).toHaveCount(0)
  await page.goto(`${APP}/kiriman/${slug}`)
  await page.getByRole("region", { name: "Tiket", exact: true }).getByRole("button", { name: "Buat Tiket" }).click()
  await sheet.getByRole("link", { name: /^Buka tiket / }).click()
  await expect(page).toHaveURL(/\/tiket\/[^/?]+/)
})

test("Klaim: a claim past its deadline warns and may continue; a Kasir reads the packet but cannot send it", async ({ page, context, request }, info) => {
  const api = context.request
  const slug = await seedClaim(page, api, request, "e2e-tiket-lewat")
  await page.route("**/api/app/claims/*/packet", async (r) => {
    const res = await r.fetch()
    const body = (await res.json()) as { data: object }
    await r.fulfill({ response: res, json: { ...body, data: { ...body.data, status: "expired" } } })
  })
  await (await openPacket(page, slug)).getByRole("button", { name: "Siapkan Klaim ke Mengantar" }).click()
  const sheet = page.getByRole("dialog", { name: "Buat Tiket" })
  await expect(sheet.getByText("Diajukan setelah batas waktu kurir; Mengantar bisa menolak.")).toBeVisible()
  await expect(sheet.getByRole("button", { name: "Kirim ke Mengantar" })).toBeEnabled()

  if (info.project.name !== "desktop-1280") return
  const kasir = uniqueEmail("e2e-tiket-kasir2")
  expect((await api.post(`${APP}/api/app/members/invitations`, { headers: h, data: { email: kasir } })).status()).toBe(201)
  const { link } = await lastMail(request, kasir, "kasir_invite")
  const k = await context.browser()!.newContext()
  const kp = await k.newPage()
  await kp.goto(link!)
  await kp.getByLabel("Nama lengkap").fill("Kasir Klaim")
  await kp.getByLabel("Buat kata sandi").fill("kasir-klaim-kuat-1")
  await kp.getByRole("button", { name: "Buat Akun" }).click()
  await expect(kp.getByRole("heading", { name: "Tugas Loket Hari Ini" })).toBeVisible()
  const packet = await openPacket(kp, slug)
  await expect(packet.getByText("Klaim dikirim pemilik gerai.")).toBeVisible()
  await expect(packet.getByRole("button", { name: "Siapkan Klaim ke Mengantar" })).toHaveCount(0)
  await k.close()
})

test("Tiket: list chips, `Klaim Ditolak`, the appeal banner and the closed notice", async ({ page, context, request }, info) => {
  await seedIssued(context.request, request, "e2e-tiket-banding")
  const now = Date.now()
  const base = { type: "damaged", courier: "JT", trackingId: "JX0000001234", slug: null, category: null, priority: "Medium", status: "Replied", claimResult: "Disapproved", claimAmountIdr: 150_000, isPrioritized: false, priorityProgress: null, isForceClosed: false, isPastDeadline: false, lastReplyFrom: "MENGANTAR", lastReplyAt: now, createdAt: now, updatedAt: now, unread: false }
  const rows = {
    TB0000001: base,
    TB0000002: { ...base, claimResult: "Approved", status: "Closed", isForceClosed: true },
    TB0000003: { ...base, type: "order", claimResult: null, category: "StuckProgress", status: "Closed", priority: "Urgent", isPrioritized: true },
  }
  const row = (id: string) => ({ ticketId: id, ...rows[id as keyof typeof rows] })
  const asked: string[] = []
  await page.route(/\/api\/app\/tickets\?/, (r) => {
    asked.push(new URL(r.request().url()).search)
    const only = new URL(r.request().url()).searchParams.get("type") === "klaim_ditolak"
    return r.fulfill({ json: { ok: true, data: { items: Object.keys(rows).filter((id) => !only || id === "TB0000001").map(row), counts: { perlu_dibalas: 0, diproses: 0, selesai: 2, semua: 3 }, page: 1, pages: 1, total: 3, syncedAt: now, syncState: "ok" } } })
  })
  await page.route(/\/api\/app\/tickets\/TB\d+$/, (r) => {
    const id = r.request().url().split("/").pop()!
    const t = row(id)
    return r.fulfill({ json: { ok: true, data: { ticket: t, messages: [{ from: "SELLER", senderName: "Toko Mock", message: "Mohon dicek.", attachments: [], createdAt: now, author: { label: "Gerai · Rina", isMe: false } }], deadlines: { returnClaim: null, lostClaim: null, damagedClaim: null }, canReply: !t.isForceClosed, packageReceived: true, environment: "sandbox" } } })
  })
  await page.route("**/api/app/tickets/TB0000001/reply", (r) => r.fulfill({ json: { ok: true, data: { ticket: { ...row("TB0000001"), status: "Open", claimResult: "Appeal" }, warning: null } } }))

  await page.goto(`${APP}/tiket?tab=semua`)
  const list = page.getByRole("list", { name: "Tiket" })
  const urgent = list.getByRole("link", { name: /TB0000003/ })
  for (const chip of ["Ditutup", "Mendesak", "Diprioritaskan"]) await expect(urgent.getByText(chip, { exact: true })).toBeVisible()
  await expect(list.getByRole("link", { name: /TB0000001/ }).getByText("Perlu Dibalas", { exact: true })).toBeVisible()
  await noSideScroll(page)
  await shot(page, "tiket-daftar", info.project.name)
  await page.goto(`${APP}/tiket?tab=selesai`)
  await expect(urgent.getByText("Mendesak", { exact: true })).toBeVisible()
  await expect(urgent.getByText("Ditutup", { exact: true })).toHaveCount(0)
  await page.getByRole("group", { name: "Jenis tiket" }).getByRole("button", { name: "Klaim Ditolak" }).click()
  await expect(page).toHaveURL(/tab=semua/)
  await expect(list.getByRole("link")).toHaveCount(1)
  expect(asked.at(-1)).toBe("?tab=semua&type=klaim_ditolak")

  const BANDING = "Klaim ditolak. Balas dengan alasan dan bukti baru untuk mengajukan banding."
  const DITUTUP = "Tiket sudah ditutup. Anda masih bisa membalas."
  await page.goto(`${APP}/tiket/TB0000001`)
  await expect(page.getByText(BANDING)).toBeVisible()
  await expect(page.getByText(/^Gerai · Rina/)).toBeVisible()
  await noSideScroll(page)
  await shot(page, "tiket-banding", info.project.name)
  await page.getByLabel("Tulis balasan").fill("Kami ajukan banding, foto terlampir.")
  await page.getByRole("button", { name: "Kirim Banding" }).click()
  await expect(page.getByText("Banding terkirim ke Mengantar.")).toBeVisible()

  await page.goto(`${APP}/tiket/TB0000002`)
  await expect(page.getByText("Tiket ditutup karena klaim disetujui penuh.")).toBeVisible()
  for (const t of [BANDING, DITUTUP]) await expect(page.getByText(t)).toHaveCount(0)
  await page.goto(`${APP}/tiket/TB0000003`)
  await expect(page.getByText(DITUTUP)).toBeVisible()
  await expect(page.getByRole("button", { name: "Kirim Balasan" })).toBeVisible()
  await expect(page.getByText(BANDING)).toHaveCount(0)
})
