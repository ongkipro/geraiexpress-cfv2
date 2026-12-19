import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"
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
  await sheet.getByRole("combobox", { name: "Kategori" }).click()
  await page.getByRole("option", { name: "Pengiriman tidak ada update" }).click()
  // The message counts trimmed characters and asks for 30.
  await sheet.getByLabel("Pesan *").fill("Terlalu pendek")
  await sheet.getByRole("button", { name: "Kirim ke Mengantar" }).click()
  await expect(sheet.getByText("Pesan minimal 30 karakter.")).toBeVisible()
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
  await expect(page.getByText("Belum ada tiket. Buat tiket dari Detail Kiriman bila paket bermasalah.")).toBeVisible()

  await page.goto(`${APP}/kiriman/${slug}`)
  const section = page.getByRole("region", { name: "Tiket", exact: true })
  await expect(section.getByText(/Belum ada tiket untuk kiriman ini/)).toBeVisible()
  await section.getByRole("button", { name: "Buat Tiket" }).click()
  // The owner may also raise claims; a type that does not apply to this INV is disabled with its reason.
  await expect(page.getByRole("dialog", { name: "Buat Tiket" }).getByRole("radio", { name: /Klaim Rusak\/Hilang/ })).toHaveCount(1)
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
