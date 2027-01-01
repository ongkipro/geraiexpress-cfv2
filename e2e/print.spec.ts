import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// TASK-306: issued INV → print drawer → exact-size PDF requested and recorded → reprint needs a reason;
// Cetak Resi Massal lists the INV under Sudah Cetak afterwards.
test("Cetak: drawer, PDF, cetak ulang dengan alasan, cetak massal", async ({ page, context, request }, info) => {
  test.skip(isPhone(info), "drawer flow on tablet/desktop; phone covered by gates")
  const email = uniqueEmail("e2e-cetak")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Cetak", password: "cetak-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `p${Date.now().toString(36)}`, name: "Gerai Cetak", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat, Tebet, Jakarta Selatan" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  await api.post(`${APP}/api/app/shipments/${slug}/payment`, { headers: { ...h, "idempotency-key": `e2e${slug}pay01` }, data: { method: "qris" } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)

  await page.goto(`${APP}/kiriman/${slug}`)
  await page.getByRole("button", { name: "Cetak Label" }).click()
  await expect(page.getByText("Pakai kertas thermal 100×150 mm")).toBeVisible()
  await expect(page.getByTitle("Pratinjau label")).toBeVisible()
  // Headless Chrome cannot open the system print dialog; stub it so the click completes, then check the record.
  await page.evaluate(() => {
    window.print = () => undefined
    HTMLIFrameElement.prototype.focus = () => undefined
  })
  await page.getByRole("button", { name: "Buka PDF" }).click()
  await expect.poll(async () => ((await (await api.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: { print_count: number } } }).data.shipment.print_count).toBe(1)
  // The drawer itself switches to reprint mode (duplicate guard) right away.
  await expect(page.getByRole("button", { name: "Cetak Ulang", exact: true })).toBeDisabled()
  await page.getByRole("button", { name: "Tutup" }).click()
  await expect(page.getByRole("button", { name: /Cetak Ulang Label \(sudah dicetak 1×/ })).toBeVisible()
  // Paid and printed: the sender's proof can be reprinted on its own (no second parcel label).
  await expect(page.getByRole("button", { name: "Cetak Ulang Bukti" })).toBeVisible()
  await page.getByRole("button", { name: /Cetak Ulang Label/ }).click()
  await page.getByLabel("Alasan cetak ulang (dicatat)").fill("label sobek")
  await expect(page.getByRole("button", { name: "Cetak Ulang", exact: true })).toBeEnabled()
  // A USB 58 mm printer gets the 58 mm roll, not a 100 mm PDF, and the print is counted.
  const paper = page.getByRole("button", { name: "Ganti kertas" })
  await expect(page.getByRole("radio")).toHaveCount(0)
  await paper.click()
  await expect(paper).toHaveAttribute("aria-expanded", "true")
  await page.getByRole("radio", { name: /Roll 58 mm/ }).click()
  // Chosen: the choices fold away and the focus stays on their button.
  await expect(page.getByRole("radio")).toHaveCount(0)
  await expect(paper).toBeFocused()
  await page.getByRole("button", { name: "Cetak lewat Sistem" }).click()
  await expect(page.locator('iframe[data-print-frame="roll58"]')).toHaveCount(1)
  await expect.poll(async () => ((await (await api.get(`${APP}/api/app/shipments/${slug}`)).json()) as { data: { shipment: { print_count: number } } }).data.shipment.print_count).toBe(2)

  await page.goto(`${APP}/kiriman/cetak-massal`)
  await page.getByRole("button", { name: "Sudah Cetak" }).click()
  await expect(page.getByText(`INV ${slug.toUpperCase()}`)).toBeVisible()
})

// TASK-728 (DEC-260 §1.4): on phones the print sheet spans only the visible area while the keyboard is open, so the
// reprint reason and the buttons under it never sit under the keyboard; it returns to full height when it closes.
test("Cetak: on phones the print sheet fits above the keyboard", async ({ page, context, request }, info) => {
  test.skip(!isPhone(info), "phone-only behaviour")
  await page.addInitScript(() => {
    const vv = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: innerHeight, width: innerWidth, scale: 1 })
    Object.defineProperty(window, "visualViewport", { get: () => vv })
    ;(window as unknown as { keyboard: (top: number, height: number) => void }).keyboard = (top, height) => {
      Object.assign(vv, { offsetTop: top, height })
      vv.dispatchEvent(new Event("resize"))
    }
  })
  const keyboard = (top: number, height: number) => page.evaluate(([t, h]) => (window as unknown as { keyboard: (a: number, b: number) => void }).keyboard(t, h), [top, height])
  const email = uniqueEmail("e2e-cetak-hp")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Cetak", password: "cetak-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `q${Date.now().toString(36)}`, name: "Gerai Cetak", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat, Tebet, Jakarta Selatan" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  await api.post(`${APP}/api/app/shipments/${slug}/payment`, { headers: { ...h, "idempotency-key": `e2e${slug}pay01` }, data: { method: "qris" } })
  expect((await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).status()).toBe(200)

  await page.goto(`${APP}/kiriman/${slug}`)
  await page.getByRole("button", { name: "Cetak Label" }).click()
  const sheet = page.getByRole("dialog", { name: "Pratinjau & Atur Cetak" })
  await expect(sheet).toBeVisible()
  await expect.poll(async () => (await sheet.boundingBox())!.height).toBeGreaterThan(800)
  // The one thing to press is on screen without scrolling.
  await expect(sheet.getByRole("button", { name: "Cetak", exact: true })).toBeInViewport({ ratio: 1 })
  // Print once (system dialog stubbed): the sheet switches to reprint, which asks for a reason.
  await page.evaluate(() => {
    window.print = () => undefined
    HTMLIFrameElement.prototype.focus = () => undefined
  })
  await sheet.getByRole("button", { name: "Buka PDF" }).click()
  const reason = sheet.getByLabel("Alasan cetak ulang (dicatat)")
  await expect(reason).toBeVisible()
  // Keyboard up, view panned by 120 px: the sheet is exactly the visible strip.
  await reason.focus()
  await keyboard(120, 380)
  await expect.poll(async () => { const b = (await sheet.boundingBox())!; return [Math.round(b.y), Math.round(b.height)] }).toEqual([120, 380])
  // The reason and the reprint button can be reached inside that strip (the sheet scrolls).
  await reason.fill("label sobek")
  const again = sheet.getByRole("button", { name: "Cetak Ulang", exact: true })
  await again.scrollIntoViewIfNeeded()
  await expect(again).toBeEnabled()
  for (const el of [reason, again]) {
    const b = (await el.boundingBox())!
    expect(b.y).toBeGreaterThanOrEqual(120)
    expect(b.y + b.height).toBeLessThanOrEqual(500)
  }
  // Keyboard closed: full height again.
  await keyboard(0, 844)
  await expect.poll(async () => { const b = (await sheet.boundingBox())!; return [Math.round(b.y), Math.round(b.height)] }).toEqual([0, 844])
})
