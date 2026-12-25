import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP } from "./helpers"

// A paid INV that is not issued yet and costs more today (spec 03 §1.1): the owner may let the gerai bear the difference,
// a Kasir is told to ask the owner. The answers are intercepted, in the shapes of the worker tests (`dispatch.test.ts`).
const SLUG = "k7m3xq9"
type Role = "gerai_admin" | "cashier"

async function open(page: Page, role: Role) {
  const owner = role === "gerai_admin"
  const calls: Array<Record<string, unknown>> = []
  const over: { shipment: Record<string, unknown>; expires: number } = { shipment: {}, expires: 1 }
  const fail: { next: null | { code: string; message: string } } = { next: null }
  const ok = (data: unknown) => ({ json: { ok: true, data } })
  const card = (serviceCode: string, name: string, price: number) => ({
    serviceCode, courierCode: serviceCode, courierName: name, name, serviceClass: "regular", billableWeightGram: 1000, billedWeightGram: 1000, volumetricDivisor: 6000, eta: "2-3 hari", dropOffOnly: false, minipack: false,
    available: true, unavailableReason: null, publishShippingIdr: price, codFeeIdr: 0, counterDueIdr: price + 3000, codCollectionTotalIdr: 0, senderCodPayableIdr: 0,
    ...(owner ? { estimatedProfitIdr: price * 0.2 + 3000 } : {}),
  })
  await page.route("**/api/app/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/app", "")
    if (path === "/auth/me") return route.fulfill(ok({ user: { id: "u1", name: "Bu Selisih", email: "selisih@contoh.test" }, next: null }))
    if (path === "/workspace")
      return route.fulfill(ok({ user: { id: "u1", name: "Bu Selisih", email: "selisih@contoh.test" }, tenant: { id: "t1", name: "Gerai Contoh", slug: "gerai-contoh", miniSiteHost: "gerai-contoh.geraimitra.com", logoUrl: null }, role, menus: ["dashboard", "buat-pengiriman", "kiriman", "kontak", ...(owner ? ["keuangan"] : []), "pengaturan"], badges: { kiriman: 0, notifications: 0, tiket: 0 }, hints: { mengantarWebhook: null }, tenants: [] }))
    if (path === `/shipments/${SLUG}`)
      return route.fulfill(
        ok({
          shipment: { slug: SLUG, status: "draft", dispatch_state: "draft", counter_payment_status: "paid", counter_payment_method: "qris", counter_due_idr: 15500, awb_number: null, courier_code: "JT", cod_fee_mode: "none", publish_shipping_idr: 12500, packing_addon_idr: 3000, promo_discount_idr: 0, cod_collection_total_idr: 0, sender_cod_payable_idr: 0, dispatch_error: null, content_declaration_text: "Pakaian", prohibited_ack_at: 1, mask_preset: "standar_gerai", mask_snapshot_json: null, created_at: Date.now() - 3_600_000, ...over.shipment },
          quote: { service_code: "JT", billable_weight_gram: 1000, expires_at: over.expires, cod_fee_idr: 0 },
          sender: null, recipient: null, receipts: [], events: [], serverNow: Date.now(),
        }),
      )
    if (path === `/shipments/${SLUG}/requote`) {
      const b = route.request().postDataJSON() as Record<string, unknown>
      if (!b.serviceCode) return route.fulfill(ok({ cards: [card("JNE", "JNE Reguler", 12000), card("JT", "J&T Express", 12500), card("SiCepat", "SiCepat Reguler", 13000), card("anteraja", "AnterAja Reguler", 32500)], serviceCode: "JT", paidIdr: 15500, expiresAt: Date.now() + 1_800_000 }))
      calls.push(b)
      if (fail.next) {
        const error = { ...fail.next, field_errors: {} }
        fail.next = null
        return route.fulfill({ status: 409, json: { ok: false, error } })
      }
      over.shipment = { courier_code: "SiCepat", publish_shipping_idr: 13000, promo_discount_idr: 500 }
      over.expires = Date.now() + 1_800_000
      return route.fulfill(ok({}))
    }
    if (path.startsWith("/contacts/")) return route.fulfill(ok({ items: [] }))
    return route.fulfill({ status: 404, json: { ok: false, error: { code: "NOT_FOUND", message: "Tidak ada.", field_errors: {} } } })
  })
  await page.goto(`${APP}/kiriman/${SLUG}`)
  await page.getByRole("button", { name: "Hitung Ulang Ongkir" }).click()
  await expect(page.getByRole("list", { name: "Ekspedisi yang tersedia" })).toBeVisible()
  return { calls, fail }
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test("Selisih ongkir: pemilik menanggung selisih dengan nominal yang terlihat, tidak pernah otomatis", async ({ page }, info) => {
  const { calls, fail } = await open(page, "gerai_admin")
  const list = page.getByRole("list", { name: "Ekspedisi yang tersedia" })
  // Equal: used directly. Lower: as before, only through the void flow.
  await expect(list.getByRole("button", { name: "Pakai J&T Express" })).toBeEnabled()
  await expect(list.getByRole("button", { name: "Pakai JNE Reguler" })).toBeDisabled()
  await expect(list.getByText("Lebih Rp 500 dari yang sudah dibayar")).toBeVisible()

  const ask = list.getByRole("button", { name: "Tanggung selisih SiCepat Reguler" })
  await ask.click()
  const group = list.getByRole("group", { name: "Gerai tanggung selisih SiCepat Reguler" })
  await expect(group).toContainText("bukti bayarnya tetap Rp 15.500")
  await expect(group).toContainText("Rp 5.600 − Rp 500 = Rp 5.100")
  const confirm = group.getByRole("button", { name: "Gerai tanggung selisih Rp 500", exact: true })
  expect(calls).toEqual([])
  if (info.project.name === "phone-390") for (const b of [ask, confirm, group.getByRole("button", { name: "Tidak jadi" })]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await noSideScroll(page)).toBe(true)
  await group.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("selisih-pemilik.png"), fullPage: true })

  // A loss is said before the click, and `Tidak jadi` changes nothing.
  await list.getByRole("button", { name: "Tanggung selisih AnterAja Reguler" }).click()
  await expect(group).toHaveCount(0)
  await expect(list.getByText("Rp 9.500 − Rp 20.000 = -Rp 10.500. Gerai rugi di INV ini.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("selisih-rugi.png"), fullPage: true })
  await list.getByRole("button", { name: "Tidak jadi" }).click()
  await expect(list.getByRole("button", { name: "Tanggung selisih AnterAja Reguler" })).toBeFocused()
  expect(calls).toEqual([])

  // The price moved between the list and the click: nothing is used, the owner computes again.
  fail.next = { code: "PRICE_CHANGED", message: "Ongkir baru saja berubah dan belum dipakai. Hitung ulang lalu pilih lagi." }
  await ask.click()
  await confirm.click()
  await expect(page.getByRole("alert").filter({ hasText: "Ongkir baru saja berubah" })).toBeVisible()
  await expect(list).toHaveCount(0)

  await page.getByRole("button", { name: "Hitung Ulang Ongkir" }).click()
  await ask.click()
  await confirm.click()
  await expect(page.getByText("Ongkir diperbarui: SiCepat Reguler. Selisih Rp 500 ditanggung gerai, pelanggan tidak ditagih lagi.")).toBeVisible()
  const sent = { serviceCode: "SiCepat", counterDueIdr: 16000, codCollectionTotalIdr: 0, senderCodPayableIdr: 0, absorbIdr: 500 }
  expect(calls).toEqual([sent, sent])
  await expect(page.getByText("Pembayaran Rp 15.500 sudah tercatat lunas.")).toBeVisible()
  await expect(page.getByText("−Rp 500", { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath("selisih-selesai.png"), fullPage: true })
})

test("Selisih ongkir: Kasir diarahkan ke pemilik dan tidak melihat laba", async ({ page }, info) => {
  const { calls } = await open(page, "cashier")
  const list = page.getByRole("list", { name: "Ekspedisi yang tersedia" })
  await expect(page.getByText("minta pemilik gerai menanggung selisihnya dari halaman ini")).toBeVisible()
  await expect(list.getByText("Kurang Rp 500 dari yang sudah dibayar")).toBeVisible()
  await expect(list.getByRole("button", { name: "Pakai SiCepat Reguler" })).toBeDisabled()
  await expect(page.getByRole("button", { name: /^Tanggung selisih/ })).toHaveCount(0)
  await expect(page.getByText(/laba/i)).toHaveCount(0)
  expect(await noSideScroll(page)).toBe(true)
  await page.screenshot({ path: info.outputPath("selisih-kasir.png"), fullPage: true })
  expect(calls).toEqual([])
})
