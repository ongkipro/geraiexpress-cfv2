import { expect, test } from "./fixtures"
import { APP, lastMail, stubWorkspace, uniqueEmail, sideways } from "./helpers"

// TASK-404: Meja Retur — a returned parcel is received (true sender shown), `Kirim Kode Ambil` builds the WhatsApp
// message, the sender says the code and the parcel is handed back (`rts_returned_to_sender`).
test("Meja Retur: terima → Kode Ambil → serahkan", async ({ page, context, request }) => {
  const email = uniqueEmail("e2e-retur")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Retur", password: "retur-e2e-kuat-12" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `r${Date.now().toString(36)}`, name: "Gerai Retur", connect: true } })).status()).toBe(201)
  const s = ((await (await api.post(`${APP}/api/app/contacts/senders`, { headers: h, data: { name: "Ibu Siti", phone: "081234567890" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const r = ((await (await api.post(`${APP}/api/app/contacts/recipients`, { headers: h, data: { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat" } })).json()) as { data: { item: { id: string } } }).data.item.id
  const slug = ((await (await api.post(`${APP}/api/app/quotes/freeze`, { headers: h, data: { destinationAreaId: "5fc64714f8f44b34aa4cdd60", weightGram: 1000, mode: "none", serviceCode: "JT" } })).json()) as { data: { slug: string } }).data.slug
  await api.post(`${APP}/api/app/shipments/${slug}/parties`, { headers: h, data: { senderId: s, recipientId: r, content: "Pakaian", prohibitedAck: true } })
  const awb = ((await (await api.post(`${APP}/api/app/shipments/${slug}/dispatch`, { headers: h, data: {} })).json()) as { data: { awb: string } }).data.awb
  await api.post(`${APP}/api/app/dev/provider-status`, { headers: h, data: { slug, category: "RETURN" } })

  await page.goto(`${APP}/kiriman?tab=retur`)
  await expect(page.locator("li", { hasText: awb }).getByText(`INV ${slug.toUpperCase()}`)).toBeVisible()
  await page.getByLabel("Pindai resi atau INV").fill(awb)
  await page.getByRole("radio", { name: "Baik" }).click()
  await page.getByRole("button", { name: "Terima Paket Retur" }).click()
  await expect(page.getByText(`INV ${slug.toUpperCase()} diterima di gerai.`)).toBeVisible()
  await expect(page.getByText("Pengirim asli:")).toContainText("Ibu Siti")
  await page.getByRole("button", { name: "Kirim Kode Ambil" }).click()
  const link = page.getByRole("link", { name: "Buka WhatsApp" })
  await expect(link).toHaveAttribute("href", /^https:\/\/wa\.me\/6281234567890\?text=/)
  const text = decodeURIComponent((await link.getAttribute("href"))!.split("text=")[1]!)
  expect(text).toContain("Ambil paling lambat ")
  const code = /Kode Ambil: (\d{4})/.exec(text)![1]!
  await page.getByLabel("Kode Ambil").fill(code)
  await page.getByRole("button", { name: "Serahkan ke Pengirim" }).click()
  await expect(page.getByText(`INV ${slug.toUpperCase()} sudah diserahkan ke pengirim.`)).toBeVisible()
  await expect(page.getByText("Sudah diserahkan (7 hari)")).toBeVisible()
})

// Spec 04 §4.7: a damaged return leads to its claim. Only the owner is offered a return claim, and only where Mengantar
// pays the fee back: a COD order outside SPX without such a ticket.
for (const role of ["gerai_admin", "cashier"] as const) {
  test(`Meja Retur: jalan ke klaim paket rusak (${role === "gerai_admin" ? "pemilik" : "Kasir"})`, async ({ page }, info) => {
    await stubWorkspace(page, role)
    const row = (slug: string, over: Record<string, unknown>) => ({ slug, awb_number: `RESI-${slug.toUpperCase()}`, courier_code: "JT", condition: "penyok_rusak", intake_at: Date.UTC(2026, 11, 20, 3), storage_deadline_at: Date.UTC(2027, 0, 3, 3), code_issued_at: null, handback_at: null, handback_method: null, claim_offered: 1, conflict: 0, cod: 1, tickets: [], sender: "Ibu Siti", sender_brand: null, recipient: "Rina Kartika", ...over })
    const open = [
      row("aaaaaa2", {}),
      row("aaaaaa3", { courier_code: "spx" }),
      row("aaaaaa4", { cod: 0 }),
      row("aaaaaa5", { tickets: [{ ticketId: "TK0000001", type: "rts", status: "Open" }] }),
      row("aaaaaa6", { tickets: [{ ticketId: "TK0000002", type: "damaged", status: "Replied" }] }),
      row("aaaaaa7", { condition: "baik", claim_offered: 0 }),
    ]
    await page.route("**/api/app/returns?*", (r) => r.fulfill({ json: { ok: true, data: { kind: "desk", open, returned: [], incoming: [], incomingPage: { page: 1, pageSize: 20, total: 0, totalPages: 1 } } } }))
    await page.goto(`${APP}/kiriman?tab=retur`)
    const item = (slug: string) => page.locator("li", { hasText: `INV ${slug.toUpperCase()}` })
    const create = (slug: string) => item(slug).getByRole("button", { name: "Buat Tiket" })
    await expect(item("aaaaaa2").getByRole("link", { name: "Buka Bisa Klaim" })).toHaveAttribute("href", "/kiriman?tab=kendala&bucket=bisa_klaim")
    await expect(item("aaaaaa7").getByRole("link", { name: "Buka Bisa Klaim" })).toHaveCount(0)
    await expect(item("aaaaaa6").getByRole("link", { name: "Lihat Tiket · Perlu Dibalas" })).toHaveAttribute("href", "/tiket/TK0000002")
    await expect(item("aaaaaa5").getByRole("link", { name: /^Lihat Tiket · / })).toHaveAttribute("href", "/tiket/TK0000001")
    await expect(item("aaaaaa2").getByRole("link", { name: /^Lihat Tiket/ })).toHaveCount(0)
    for (const slug of ["aaaaaa3", "aaaaaa4", "aaaaaa5", "aaaaaa7"]) await expect(create(slug)).toHaveCount(0)
    await expect(create("aaaaaa2")).toHaveCount(role === "gerai_admin" ? 1 : 0)
    expect(await sideways(page)).toBe(0)
    if (info.project.name === "phone-390") for (const b of await page.locator('main li [data-slot="button"]:visible').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/retur-${role}-${info.project.name}.png`, fullPage: true })
    if (role === "cashier") return
    await page.route("**/api/app/shipments/aaaaaa2/tickets", (r) => r.fulfill({ json: { ok: true, data: { items: [], canCreate: { order: true, rts: true, damaged: true } } } }))
    await create("aaaaaa2").click()
    await expect(page.getByRole("dialog", { name: "Buat Tiket" }).getByRole("radio", { name: /Klaim Retur/ })).toBeChecked()
  })
}

// TASK-1225: the scanner's Enter never stores a parcel, no condition is assumed, and a wrong one can be corrected.
test("Meja Retur: Enter pemindai tidak menyimpan, kondisi wajib dipilih, Ubah Kondisi", async ({ page }, info) => {
  await stubWorkspace(page, "cashier")
  const shot = async (name: string) => {
    expect(await sideways(page)).toBe(0)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}-${info.project.name}.png`, fullPage: true })
  }
  const row = { slug: "aaaaaa2", awb_number: "RESI-AAAAAA2", courier_code: "JT", condition: "penyok_rusak", note: "Sudut penyok", has_photo: true, intake_at: Date.UTC(2026, 11, 20, 3), storage_deadline_at: Date.UTC(2027, 0, 3, 3), code_issued_at: null, handback_at: null, handback_method: null, claim_offered: 0, conflict: 0, cod: 0, tickets: [], sender: "Ibu Siti", sender_brand: null, recipient: "Rina Kartika" }
  await page.route("**/api/app/returns?*", (r) => {
    const n = Number(new URL(r.request().url()).searchParams.get("page"))
    const incoming = [{ slug: n === 1 ? "bbbbbb2" : "bbbbbb3", awb_number: `RESI-${n}`, courier_code: "JT", status: "rts" }]
    return r.fulfill({ json: { ok: true, data: { kind: "desk", open: [row], returned: [], incoming, incomingPage: { page: n, pageSize: 20, total: 21, totalPages: 2 } } } })
  })
  const intakes: unknown[] = []
  await page.route("**/api/app/returns/intake", (r) => {
    intakes.push(r.request().postDataJSON())
    return r.fulfill({ json: { ok: true, data: { slug: "bbbbbb2", awb: "RESI-1", conflict: false, sender: { name: "Ibu Siti", phone: "08xx-xxxx-7890", brand: null } } } })
  })
  const edits: unknown[] = []
  await page.route("**/api/app/returns/aaaaaa2/condition", (r) => {
    edits.push(r.request().postDataJSON())
    row.condition = "terbuka"
    return r.fulfill({ json: { ok: true, data: {} } })
  })
  await page.goto(`${APP}/kiriman?tab=retur`)
  await expect(page.getByRole("heading", { name: /perjalanan \(21\)/ })).toBeVisible()

  const scan = page.getByLabel("Pindai resi atau INV")
  const form = page.locator("form", { has: scan })
  const save = form.getByRole("button", { name: "Terima Paket Retur" })
  const damaged = "Jangan buka paket dulu. Rekam video saat membukanya; Mengantar mewajibkannya untuk klaim rusak."
  // Twice: the second parcel starts without the first one's condition.
  for (const n of [1, 2]) {
    await scan.fill("RESI-1")
    await scan.press("Enter")
    await expect(form.getByRole("radio", { name: "Baik" })).toBeFocused()
    // A second scan lands on the choice: it neither picks a condition nor saves.
    await page.keyboard.type("RESI-1")
    await page.keyboard.press("Enter")
    await expect(form.getByRole("radio", { checked: true })).toHaveCount(0)
    await expect(save).toBeDisabled()
    expect(intakes).toHaveLength(n - 1)
    await form.getByRole("radio", { name: "Penyok / rusak" }).click()
    await expect(form.getByText(damaged)).toBeVisible()
    if (n === 1) await shot("retur-kondisi")
    await form.getByRole("radio", { name: "Terbuka" }).click()
    await expect(form.getByText("Jangan keluarkan isinya dulu. Rekam video saat memeriksa isi paket.")).toBeVisible()
    await expect(form.getByText(damaged)).toHaveCount(0)
    await form.getByRole("radio", { name: "Baik" }).click()
    await save.click()
    await expect.poll(() => intakes.length).toBe(n)
    await expect(scan).toHaveValue("")
  }

  const item = page.locator("li", { hasText: "INV AAAAAA2" })
  await item.getByRole("button", { name: "Ubah Kondisi" }).click()
  const edit = item.getByRole("form", { name: "Ubah kondisi INV AAAAAA2" })
  await expect(edit.getByRole("radio", { name: "Penyok / rusak" })).toBeChecked()
  await expect(edit.getByLabel("Catatan (opsional)")).toHaveValue("Sudut penyok")
  await edit.getByRole("radio", { name: "Terbuka" }).click()
  if (info.project.name === "phone-390") for (const b of await edit.locator('[data-slot="button"]').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await shot("retur-ubah")
  await edit.getByRole("button", { name: "Simpan Kondisi" }).click()
  await expect(page.getByText("Kondisi paket diperbarui.")).toBeVisible()
  expect(edits).toEqual([{ condition: "terbuka", note: "Sudut penyok" }])
  await expect(edit).toHaveCount(0)

  await page.getByRole("button", { name: "Halaman berikutnya" }).click()
  await expect(page.getByText("INV BBBBBB3")).toBeVisible()
})

// DESK-14 (spec 04 §2): a finished return that went to another address leaves the list, by the owner, with a reason,
// confirmed in the row. A return still on its way is never offered it, and neither is a Kasir.
for (const role of ["gerai_admin", "cashier"] as const) {
  test(`Meja Retur: diterima di alamat retur lain (${role === "gerai_admin" ? "pemilik" : "Kasir"})`, async ({ page }, info) => {
    await stubWorkspace(page, role)
    const p = { courier_code: "JNE", sender: "Ibu Siti", sender_brand: null, recipient: "Rina Kartika" }
    let incoming = [{ ...p, slug: "bbbbbb2", awb_number: "RESI-1", status: "provider_returned", finished: true }, { ...p, slug: "bbbbbb3", awb_number: "RESI-2", status: "rts_in_transit", finished: false }]
    await page.route("**/api/app/returns?*", (r) => r.fulfill({ json: { ok: true, data: { kind: "desk", open: [], returned: [], incoming, incomingPage: { page: 1, pageSize: 20, total: incoming.length, totalPages: 1 } } } }))
    await page.route("**/api/app/returns/elsewhere", (r) => r.fulfill({ json: { ok: true, data: { elsewhere: true } } }))
    const sent: unknown[] = []
    await page.route("**/api/app/returns/bbbbbb2/elsewhere", (r) => {
      sent.push(r.request().postDataJSON())
      if (sent.length === 1) return r.fulfill({ status: 409, json: { ok: false, error: { code: "ALREADY_INTAKEN", message: "Paket retur ini sudah diterima di gerai.", field_errors: {} } } })
      incoming = incoming.slice(1)
      return r.fulfill({ json: { ok: true, data: {} } })
    })
    await page.goto(`${APP}/kiriman?tab=retur`)
    await expect(page.getByText("RESI-2")).toBeVisible()
    const close = page.getByRole("button", { name: "Diterima di Alamat Retur Lain" })
    await expect(close).toHaveCount(role === "gerai_admin" ? 1 : 0)
    // Both roles read that the courier is done with it: the desk has to look for the parcel.
    const done = "Kurir: sudah diantar kembali"
    await expect(page.locator("li", { hasText: "BBBBBB2" }).getByText(done)).toBeVisible()
    await expect(page.locator("li", { hasText: "BBBBBB3" }).getByText(done)).toHaveCount(0)
    if (role === "cashier") return
    await expect(page.locator("li", { hasText: "BBBBBB2" }).getByRole("button", { name: "Diterima di Alamat Retur Lain" })).toBeVisible()
    if (info.project.name === "phone-390") expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await close.click()
    const form = page.getByRole("form", { name: "Tutup retur INV BBBBBB2" })
    const save = form.getByRole("button", { name: "Ya, Tutup Retur" })
    await form.getByLabel(/Alasan/).fill("abc")
    await expect(save).toBeDisabled()
    await form.getByLabel(/Alasan/).fill("Dikirim ke gudang pusat")
    expect(await sideways(page)).toBe(0)
    if (info.project.name === "phone-390") for (const b of await form.getByRole("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/retur-alamat-lain-${info.project.name}.png`, fullPage: true })
    await save.click()
    await expect(form.getByText("Paket retur ini sudah diterima di gerai.")).toBeVisible()
    await save.click()
    await expect(page.getByText("INV BBBBBB2 dicatat diterima di alamat retur lain.")).toBeInViewport({ ratio: 1 })
    await expect(page.getByText("RESI-1")).toHaveCount(0)
    await expect(page.getByText("RESI-2")).toBeVisible()
    expect(sent.at(-1)).toEqual({ reason: "Dikirim ke gudang pusat" })
  })
}

// TARIF-02 (spec 04 §2): owner and Kasir read that a return may go to another address; a failed or negative read shows
// nothing, and the desk never waits for it.
for (const role of ["gerai_admin", "cashier"] as const) {
  test(`Meja Retur: peringatan alamat retur terpisah (${role === "gerai_admin" ? "pemilik" : "Kasir"})`, async ({ page }, info) => {
    await stubWorkspace(page, role)
    let answer: "yes" | "no" | "fail" = "yes"
    await page.route("**/api/app/returns?*", (r) => r.fulfill({ json: { ok: true, data: { kind: "desk", open: [], returned: [], incoming: [{ slug: "bbbbbb2", awb_number: "RESI-1", courier_code: "JNE", status: "rts" }], incomingPage: { page: 1, pageSize: 20, total: 1, totalPages: 1 } } } }))
    await page.route("**/api/app/returns/elsewhere", (r) => (answer === "fail" ? r.fulfill({ status: 503, json: { ok: false, error: { code: "TENANT_NOT_READY", message: "x", field_errors: {} } } }) : r.fulfill({ json: { ok: true, data: { elsewhere: answer === "yes" } } })))
    const banner = page.getByText("mungkin dikirim ke alamat retur lain")
    await page.goto(`${APP}/kiriman?tab=retur`)
    await expect(banner).toBeVisible()
    expect(await sideways(page)).toBe(0)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/retur-alamat-${role}-${info.project.name}.png`, fullPage: true })
    for (const next of ["no", "fail"] as const) {
      answer = next
      const read = page.waitForResponse("**/api/app/returns/elsewhere")
      await page.reload()
      await read
      await expect(page.getByText("RESI-1").first()).toBeVisible()
      await expect(banner).toHaveCount(0)
    }
  })
}

// TASK-1235: a parcel kept past its storage date is not asked for "before" a day that is over, a refused code says so in its
// own row, and a refresh that fails keeps the parcel being received.
test("Meja Retur: lewat batas simpan, gagal kirim kode di barisnya, dan gagal memperbarui tidak menghapus isian", async ({ page }, info) => {
  await stubWorkspace(page, "gerai_admin")
  const row = (slug: string, storage_deadline_at: number) => ({ slug, awb_number: `RESI-${slug.toUpperCase()}`, courier_code: "JT", condition: "baik", note: null, has_photo: false, intake_at: storage_deadline_at - 14 * 86_400_000, storage_deadline_at, code_issued_at: null, handback_at: null, handback_method: null, claim_offered: 0, conflict: 0, cod: 0, tickets: [], sender: "Ibu Siti", sender_brand: null, recipient: "Rina Kartika" })
  const open = [row("aaaaaa2", Date.UTC(2026, 11, 1, 3)), row("aaaaaa3", Date.now() + 5 * 86_400_000)]
  const coming = (slug: string) => ({ slug, awb_number: `RESI-${slug.toUpperCase()}`, courier_code: "JT", status: "rts_in_transit", finished: false, sender: "Ibu Siti", sender_brand: null, recipient: "Rina Kartika" })
  let down = false
  await page.route("**/api/app/returns?*", (r) => {
    if (down) return r.fulfill({ status: 503, json: { ok: false, error: { code: "TENANT_NOT_READY", message: "Data gerai sedang diperbarui.", field_errors: {} } } })
    const asked = Number(new URL(r.request().url()).searchParams.get("page"))
    return r.fulfill({ json: { ok: true, data: { kind: "desk", open, returned: [], incoming: [coming(asked === 2 ? "bbbbbb3" : "bbbbbb2")], incomingPage: { page: asked, pageSize: 20, total: 21, totalPages: 2 } } } })
  })
  let codes = 0
  await page.route("**/api/app/returns/aaaaaa2/code", (r) =>
    ++codes === 1 ? r.fulfill({ status: 503, json: { ok: false, error: { code: "TENANT_NOT_READY", message: "Kode belum bisa dibuat.", field_errors: {} } } }) : r.fulfill({ json: { ok: true, data: { code: "4821" } } }),
  )
  await page.route("**/api/app/shipments/aaaaaa2/reveal-sender", (r) => r.fulfill({ json: { ok: true, data: { name: "Ibu Siti", phone: "08xx-xxxx-7890", brand: null } } }))
  const item = (slug: string) => page.locator("li", { hasText: `INV ${slug.toUpperCase()}` })
  const shot = async (name: string) => {
    expect(await sideways(page)).toBe(0)
    if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/${name}-${info.project.name}.png`, fullPage: true })
  }

  await page.goto(`${APP}/kiriman?tab=retur`)
  const late = item("aaaaaa2")
  await expect(late.getByText("Lewat batas simpan 1 Des 2026")).toBeVisible()
  await expect(item("aaaaaa3").getByText(/^Simpan sampai /)).toBeVisible()
  await late.getByRole("button", { name: "Kirim Kode Ambil" }).click()
  await expect(late.getByRole("alert")).toHaveText("Kode belum bisa dibuat.")
  await late.getByRole("button", { name: "Kirim Kode Ambil" }).click()
  const link = late.getByRole("link", { name: "Buka WhatsApp" })
  await expect(link).toBeVisible()
  await expect(late.getByRole("alert")).toHaveCount(0)
  const text = decodeURIComponent((await link.getAttribute("href"))!.split("text=")[1]!)
  expect(text).toContain("Segera ambil dengan menyebutkan Kode Ambil: 4821.")
  expect(text).not.toContain("paling lambat")
  await late.getByRole("button", { name: "Tanpa kode (cek KTP)" }).click()
  if (info.project.name === "phone-390") expect((await late.getByLabel(/^Identitas yang dicek/).boundingBox())!.width).toBeGreaterThan(240)
  await shot("retur-lewat-batas")

  const scan = page.getByLabel("Pindai resi atau INV")
  await scan.fill("RESI-9")
  await page.getByRole("radio", { name: "Baik" }).click()
  down = true
  await page.getByRole("button", { name: "Perbarui", exact: true }).click()
  const stale = page.getByRole("alert").filter({ hasText: "Gagal memperbarui. Data terakhir" })
  await expect(stale).toBeVisible()
  await expect(scan).toHaveValue("RESI-9")
  await expect(page.getByRole("radio", { name: "Baik" })).toBeChecked()
  await shot("retur-gagal-memperbarui")
  down = false
  await stale.getByRole("button", { name: "Coba lagi" }).click()
  await expect(stale).toHaveCount(0)

  // A page that could not be read is asked for again by the same button.
  const next = page.getByRole("button", { name: "Halaman berikutnya" })
  down = true
  await next.click()
  await expect(stale).toBeVisible()
  await expect(item("bbbbbb2")).toBeVisible()
  down = false
  await next.click()
  await expect(item("bbbbbb3")).toBeVisible()
  await expect(stale).toHaveCount(0)
  await expect(scan).toHaveValue("RESI-9")

  // The page is in the URL: Back from the INV shows it again.
  await item("bbbbbb3").getByRole("link", { name: "INV BBBBBB3" }).click()
  await expect(page).toHaveURL(/\/kiriman\/bbbbbb3$/)
  await page.goBack()
  await expect(item("bbbbbb3")).toBeVisible()
})
