import { expect, test } from "./fixtures"
import { APP, lastMail, uniqueEmail } from "./helpers"
import type { Page } from "@playwright/test"

// DEC-265 (TASK-737): the movement filter is the shadcn Select on every width.
async function stuck3(page: Page) {
  const f = page.getByRole("combobox", { name: "Pergerakan paket" })
  await f.click()
  await page.getByRole("option", { name: "Macet ≥ 3 hari" }).click()
}

// TASK-311: Kiriman list — tabs with counts, Belum Dibayar + Tandai Lunas, search, owner CSV link.
test("Kiriman: tab Belum Dibayar, Tandai Lunas, cari", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-kiriman")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Kiriman", password: "kiriman-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `k${Date.now().toString(36)}`, name: "Gerai Kiriman", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)
  // An unpaid draft, for its checkout bar (TASK-725).
  const draft = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${draft}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })

  await page.goto(`${APP}/kiriman`)
  await expect(page.getByRole("link", { name: /^Belum Dibayar\s*1$/ })).toBeVisible()
  if (page.viewportSize()!.width < 768) {
    // Phones: Paket Massal, Cetak Resi Massal and Ekspor CSV sit under one `⋯` (DEC-260); menu rows ≥ 44 px.
    await page.getByRole("button", { name: "Aksi lain" }).click()
    const csv = page.getByRole("menuitem", { name: "Ekspor CSV" })
    await expect(csv).toHaveAttribute("href", /\/api\/app\/shipments-export\.csv\?/)
    await expect(page.getByRole("menuitem", { name: "Cetak Resi Massal" })).toBeVisible()
    await expect.poll(async () => (await csv.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await page.keyboard.press("Escape")
  } else {
    await expect(page.getByRole("link", { name: "Ekspor CSV" })).toHaveAttribute("href", /\/api\/app\/shipments-export\.csv\?/)
  }
  // An INV the courier refused offers no payment (the server refuses it): it can only be cancelled.
  await expect(page.getByRole("button", { name: "Tandai Lunas" }).filter({ visible: true })).toHaveCount(1)
  const listUrl = /\/api\/app\/shipments\?/
  await page.route(listUrl, async (route) => {
    const res = await route.fetch()
    const body = (await res.json()) as { data: { items: Array<Record<string, unknown>> } }
    for (const r of body.data.items) Object.assign(r, { dispatch_state: "failed", status: "draft", awb_number: null, courier_refused: 1 })
    await route.fulfill({ response: res, json: body })
  })
  await page.reload()
  await expect(page.getByText("Resi belum terbit").filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Tandai Lunas" }).filter({ visible: true })).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath("refused-row.png") })
  await page.unroute(listUrl)
  await page.reload()
  await page.getByRole("link", { name: /Belum Dibayar/ }).click()
  await expect(page).toHaveURL(/tab=belum-dibayar/)
  await page.getByRole("button", { name: "Tandai Lunas" }).first().click()
  await page.getByRole("button", { name: "Simpan Lunas" }).click()
  await expect(page.getByText(`INV ${slug.toUpperCase()} ditandai lunas (QRIS).`)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole("link", { name: /^Belum Dibayar\s*0$/ })).toBeVisible()
  await expect(page.getByText("Belum ada kiriman di sini")).toBeVisible()

  await page.goto(`${APP}/kiriman`)
  await page.getByLabel("Cari INV, resi, nama, atau HP").fill("tidak-ada-xyz")
  await page.getByLabel("Cari INV, resi, nama, atau HP").press("Enter")
  await expect(page.getByText("Tidak ada yang cocok")).toBeVisible()
  await page.getByRole("button", { name: "Hapus Filter" }).click()
  await expect(page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first()).toBeVisible()

  // DEC-260 (TASK-725). Phones: a tap anywhere on the card opens the shipment, and `Cetak Label` is the bottom commit
  // bar. Every width: cancelling stays folded behind a text link until asked for.
  const phone = page.viewportSize()!.width < 768
  if (phone) {
    // A tap on the courier line (not the INV link): the card's stretched link takes it. Centred first, so neither
    // point sits under the header or the bottom navigation (codex R3).
    await page.getByRole("list", { name: "Daftar kiriman" }).getByRole("listitem").filter({ hasText: `INV ${slug.toUpperCase()}` }).evaluate((e) => e.scrollIntoView({ block: "center" }))
    const line = (await page.getByRole("list", { name: "Daftar kiriman" }).getByRole("listitem").filter({ hasText: `INV ${slug.toUpperCase()}` }).getByText(/J&T/).first().boundingBox())!
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("a")?.textContent, [line.x + line.width / 2, line.y + line.height / 2])).toBe(`INV ${slug.toUpperCase()}`)
    // The card's own padding is part of the target too (codex R2): its left edge, at the courier line's height.
    const card = (await page.getByRole("list", { name: "Daftar kiriman" }).getByRole("listitem").filter({ hasText: `INV ${slug.toUpperCase()}` }).boundingBox())!
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("a")?.textContent, [card.x + 4, line.y + line.height / 2])).toBe(`INV ${slug.toUpperCase()}`)
    await page.touchscreen.tap(card.x + 4, line.y + line.height / 2)
  } else {
    await page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first().click()
  }
  await expect(page).toHaveURL(new RegExp(`/kiriman/${slug}$`))
  const print = page.getByRole("button", { name: /^Cetak (Ulang )?Label/ })
  await expect(print).toBeVisible()
  if (phone) {
    const pb = (await print.boundingBox())!
    expect(Math.round(pb.y + pb.height)).toBeGreaterThan(page.viewportSize()!.height - 80)
    expect(pb.width).toBeGreaterThan(page.viewportSize()!.width - 40)
  }
  await expect(page.getByLabel("Alasan pembatalan")).toHaveCount(0)
  await page.getByRole("button", { name: /^Batalkan kiriman/ }).click()
  await expect(page.getByLabel("Alasan pembatalan")).toBeFocused()
  await expect(page.getByRole("button", { name: "Batalkan Kiriman" })).toBeDisabled()
  await page.getByRole("button", { name: "Tutup", exact: true }).click()
  await expect(page.getByLabel("Alasan pembatalan")).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^Batalkan kiriman/ })).toBeFocused()
  await expect(print).toBeVisible()
  if (phone) {
    // DEC-260 §1.4: the bottom bar steps aside while the keyboard is up (read from the visible area, as on iOS), and is
    // back once it closes, also when the field keeps focus (a keyboard closed without a blur; codex R2).
    await page.addInitScript(() => {
      const vv = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: innerHeight, width: innerWidth, scale: 1 })
      Object.defineProperty(window, "visualViewport", { get: () => vv })
      ;(window as unknown as { keyboard: (h: number) => void }).keyboard = (h) => {
        Object.assign(vv, { height: h })
        vv.dispatchEvent(new Event("resize"))
      }
    })
    await page.reload()
    const keyboard = (h: number) => page.evaluate((x) => (window as unknown as { keyboard: (h: number) => void }).keyboard(x), h)
    await page.getByRole("button", { name: /^Batalkan kiriman/ }).click()
    await keyboard(380)
    await expect(print).toBeHidden()
    await keyboard(page.viewportSize()!.height)
    await expect(page.getByLabel("Alasan pembatalan")).toBeFocused()
    await expect(print).toBeVisible()
    // The draft's checkout bar follows the same rule (codex R4).
    await page.goto(`${APP}/kiriman/${draft}`)
    const payBar = page.locator("[data-commit-bar]").filter({ hasText: "Total" })
    await expect(payBar).toBeVisible()
    await page.getByRole("button", { name: "Tunai" }).click()
    await page.getByLabel("Uang diterima").focus()
    await keyboard(380)
    await expect(payBar).toBeHidden()
    await keyboard(page.viewportSize()!.height)
    await expect(page.getByLabel("Uang diterima")).toBeFocused()
    await expect(payBar).toBeVisible()
  }
  await page.goto(`${APP}/kiriman`)

  // DEC-251C: `Pergerakan` → `Macet ≥ 3 hari` lands in the URL and the request; a just-issued INV is not stuck.
  const listed = page.waitForRequest((r) => r.url().includes("/api/app/shipments?") && r.url().includes("macet=3"))
  await stuck3(page)
  await listed
  await expect(page).toHaveURL(/macet=3/)
  await expect(page.getByText("Tidak ada yang cocok")).toBeVisible()
  await page.getByRole("button", { name: "Hapus Filter" }).click()
  await expect(page).not.toHaveURL(/macet=/)
  await expect(page.getByRole("link", { name: `INV ${slug.toUpperCase()}` }).first()).toBeVisible()

  // Sol R1-9: a page-2 response that arrives after the `macet` filter changed is dropped, never overwriting the filtered view.
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  let sample: Record<string, unknown> | null = null
  await page.route("**/api/app/shipments?*", async (route) => {
    const url = route.request().url()
    if (url.includes("page=2")) {
      await held
      return route.fulfill({
        json: { ok: true, data: { items: [{ ...sample, slug: "zzzzzzz", awb_number: null }], page: 2, pageSize: 20, total: 21, totalPages: 2, nextCursor: null, counts: {} } },
      })
    }
    const res = await route.fetch()
    const j = (await res.json()) as { data: { items: Array<Record<string, unknown>>; page?: number; pageSize?: number; total?: number; totalPages?: number; nextCursor: string | null } }
    sample ??= j.data.items[0] ?? null
    if (!url.includes("macet=")) {
      j.data.page = 1
      j.data.pageSize = 20
      j.data.total = 21
      j.data.totalPages = 2
    }
    return route.fulfill({ response: res, json: j })
  })
  await page.goto(`${APP}/kiriman`)
  await page.getByRole("button", { name: "Halaman berikutnya" }).click()
  await stuck3(page)
  await expect(page.getByText("Tidak ada yang cocok")).toBeVisible()
  release()
  await page.waitForTimeout(800)
  await expect(page.getByRole("link", { name: "INV ZZZZZZZ" })).toHaveCount(0)
  await expect(page.getByText("Tidak ada yang cocok")).toBeVisible()
  await page.unroute("**/api/app/shipments?*")
})
