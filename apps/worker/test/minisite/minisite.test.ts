// TASK-501 mini-site (DEC-207, spec 05 §3): publish-price quote with Turnstile, QR pre-booking (48 h) whose INV opens
// at the counter and keeps its slug, anonymous tracking with 0 PII (initials + district/city), the 4-digit gate,
// draft purge, robots/sitemap, and no cookies on tenant hosts.
import { situsTheme } from "@gx/domain/situs"
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { MengantarError, MengantarPublicClient } from "@gx/mengantar-sdk"
import { hostCache } from "../../src/host/lookup"
import { mockFaults, mockUnsupported, resetMock } from "../../src/mengantar/mock"
import { publicTrack } from "../../src/do/gerai-vault/minisite"
import { recordProviderObservation } from "../../src/do/gerai-vault/status"
import { checkoutGerai, openBooking, post, readyInv, DEST, ORIGIN } from "../dispatch/helpers"
import { appGet } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

async function site(slug: string) {
  const t = await checkoutGerai(slug)
  await openBooking(t)
  await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at, activated_at) VALUES (?1, ?2, 'platform_subdomain', 'active', 1, 1) ON CONFLICT DO NOTHING").bind(`${slug}.geraimitra.localhost`, t.tenantId).run()
  return { ...t, base: `http://${slug}.geraimitra.localhost:8787` }
}
const form = (o: Record<string, string>) => new URLSearchParams(o)
let ipN = 0
const ip = () => `198.51.100.${(ipN++ % 200) + 1}`
const get = (url: string) => exports.default.fetch(url, { headers: { "cf-connecting-ip": ip() } })
const postForm = (url: string, body: Record<string, string>) => exports.default.fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": ip() }, body: form(body), redirect: "manual" })

const DRAFT = { cod: "0", senderName: "Ibu Siti Nisa", senderPhone: "081234567890", senderStore: "Toko Hijab Nisa", recipientName: "Rina Kartika", recipientPhone: "085799998821", recipientId: DEST, recipientLabel: "Tebet Barat, Tebet, Jakarta Selatan, DKI Jakarta", recipientStreet: "Jl. Tebet Barat No. 14 RT 02", content: "Pakaian", weight: "1000", "cf-turnstile-response": "ok" }

/** Both masking switches on, with the store label offered (SITE-03): off for a new gerai. */
async function offerStoreLabel(t: { tenantId: string; cookie: string }) {
  await env.DB.prepare("UPDATE tenants SET masking_enabled = 1 WHERE id = ?").bind(t.tenantId).run()
  expect((await post("/settings/masking", t.cookie, { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "standar_gerai" })).status).toBe(200)
}
const OK = { "cf-turnstile-response": "ok" }
/** `courier service name → price` of a result page. */
const pricesOf = (h: string) => Object.fromEntries([...h.matchAll(/<img data-c="[a-z]+" src="\/couriers\/([a-z]+)\.svg"[^>]*><\/span><span class="rn">([^<]+)<[\s\S]*?<span class="num">Rp ([\d.]+)</g)].map((m) => [m[2]!, Number(m[3]!.replace(/\./g, ""))]))

describe("mini-site", () => {
  it("TASK-888: an area list with a kecamatan that could not be read says so and is not kept by the browser", async () => {
    const t = await site("mswilayah")
    const real = MengantarPublicClient.prototype.searchArea
    const spy = vi.spyOn(MengantarPublicClient.prototype, "searchArea").mockImplementation(function (this: MengantarPublicClient, kw: string) {
      return kw === "sukodono sidoarjo" ? Promise.reject(new MengantarError("timeout", "/address/search", null, null, "x")) : real.call(this, kw)
    })
    const area = () => get(`${t.base}/area?per=kecamatan&q=suko`)
    const cut = await area()
    spy.mockRestore()
    expect([cut.status, cut.headers.get("cache-control")]).toEqual([200, "no-store"])
    expect(await cut.json()).toMatchObject({ partial: true })
    const whole = await area()
    expect(whole.headers.get("cache-control")).toBe("public, max-age=3600")
    const body = (await whole.json()) as { items: Array<{ label: string }> }
    expect(body).not.toHaveProperty("partial")
    expect(body.items.map((x) => x.label)).toContain("Sukodono, Sidoarjo, Jawa Timur")
  })

  it("PRICE-01: `15.000` gram is 15 kg on both forms, `1.500` kg is 1,5 kg", async () => {
    const t = await site("msberat")
    const ask = async (weight: string, unit: string) => {
      const r = await postForm(`${t.base}/ongkir`, { destId: DEST, destLabel: "Tebet", weight, unit, ...OK })
      expect(r.status, `${weight} ${unit}`).toBe(200)
      const h = await r.text()
      return { prices: pricesOf(h), link: /isi\?weight=(\d+)"/.exec(h)![1] }
    }
    const plain = await ask("15000", "g")
    expect(plain).toMatchObject({ prices: { "J&amp;T Express": 187_500 }, link: "15000" })
    expect(await ask("15.000", "g")).toEqual(plain)
    expect((await ask("1.500", "kg")).link).toBe("1500")
    expect((await ask("1000,5", "g")).link).toBe("1001")
    // Without the browser's pattern check the pre-booking reads the same rule.
    const r = await postForm(`${t.base}/kirim`, { ...DRAFT, weight: "15.000" })
    expect(r.status).toBe(303)
    expect(await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ w: number }>("SELECT weight_gram AS w FROM minisite_drafts").one().w)).toBe(15_000)
  })

  it("PRICE-02 and PRICE-03: every courier the counter sells is listed at its price, with the billed weight and the goods-value note", async () => {
    const t = await site("mslengkap")
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE tenant_outlets SET latitude = -6.9, longitude = 107.6 WHERE is_default = 1"))
    const ask = async (b: Record<string, string>) => (await postForm(`${t.base}/ongkir`, { destId: DEST, destLabel: "Tebet", weight: "1000", unit: "g", ...OK, ...b })).text()
    const counter = async (b: Record<string, unknown>) => ((await (await post("/quotes", t.cookie, { destinationAreaId: DEST, mode: "none", weightGram: 1000, ...b })).json()) as { data: { cards: Array<{ serviceCode: string; name: string; available: boolean; unavailableReason: string | null; publishShippingIdr: number; serviceClass: string }> } }).data.cards
    const h = await ask({})
    const sold = (await counter({ declaredValueIdr: 750_000 })).filter((c) => c.available && c.serviceClass === "regular")
    expect(Object.values(pricesOf(h)).sort()).toEqual(sold.map((c) => c.publishShippingIdr).sort())
    for (const k of ["anteraja", "pos", "spx"]) {
      expect(h).toContain(`<span class="clogo"><img data-c="${k}" src="/couriers/${k}.svg"`)
      expect((await counter({})).find((c) => c.serviceCode === k)).toMatchObject({ available: false, unavailableReason: "Isi Nilai Barang minimal Rp 1.000 untuk kurir ini." })
    }
    expect(h).toContain("Anteraja, Pos Indonesia, dan SPX meminta nilai barang saat paket didaftarkan di kasir.")
    // Nothing about weight when no rounding raised it.
    expect(h).not.toContain("dihitung 1 kg")
    expect(await ask({ weight: "500" })).toContain("dihitung 1 kg")
    const box = await ask({ weight: "1200", lengthCm: "30", widthCm: "20", heightCm: "15" })
    expect(box).toContain("dihitung 2 kg")
    expect(box).not.toContain("dihitung 1,5 kg")
    // Only the ones shown are named; above 50 kg none of the three is.
    mockUnsupported.add("spx")
    expect(await ask({})).toContain("Anteraja dan Pos Indonesia meminta nilai barang")
    const heavy = await ask({ weight: "51", unit: "kg" })
    expect(heavy).not.toContain("meminta nilai barang")
    expect(heavy).toContain("Rp ")
  })

  it("PRICE-06: an unread courier is never called unserved, and nobody reads about Mengantar or the gerai's key, on the page and in the public MCP", async () => {
    const t = await site("mstarifputus")
    // JNE (divisor 4000) goes at 2 kg and the others at 1 kg, so this parcel needs two estimates.
    const page = async () => { const r = await postForm(`${t.base}/ongkir`, { destId: DEST, destLabel: "Tebet", weight: "1000", unit: "g", lengthCm: "30", widthCm: "20", heightCm: "12", ...OK }); return { status: r.status, h: await r.text() } }
    const mcp = async () => ((await (await exports.default.fetch(`${t.base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "192.0.2.77" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "quote_public_shipping_rates", arguments: { destination_area_id: DEST, weight_gram: 1000, length_cm: 30, width_cm: 20, height_cm: 12 } } }) })).json()) as { result: { isError: boolean; structuredContent: unknown } }).result
    const whole = await page()
    expect(whole.h).toContain('class="best">Termurah')
    expect(whole.h).not.toContain("belum bisa diambil")
    mockFaults.estimateAnswer = (q) => (q.get("weight") === "2" ? { status: 500, body: { success: false, message: "down" } } : undefined)
    const part = await page()
    expect(part.status).toBe(200)
    expect(part.h).toContain("Sebagian tarif ekspedisi belum bisa diambil. Coba lagi sebentar lagi untuk melihat semuanya.")
    expect(part.h).not.toContain('class="best"')
    expect(await mcp()).toMatchObject({ isError: false, structuredContent: { note: expect.stringContaining("Sebagian tarif ekspedisi belum bisa diambil.") } })
    for (const k of ["SiCepat", "SAP", "iDexpress", "JT", "JTEco", "lion", "anteraja", "pos", "spx"]) mockUnsupported.add(k)
    const none = await page()
    expect(none.status).toBe(422)
    const NO_RATE = "Tarif belum bisa diambil. Coba lagi sebentar lagi atau tanya gerai."
    expect(none.h).toContain(NO_RATE)
    expect(none.h).not.toContain("Belum ada ekspedisi yang melayani")
    expect(await mcp()).toMatchObject({ isError: true, structuredContent: { error: { code: "PROVIDER_UNAVAILABLE", message: NO_RATE } } })
    // The same line when no weight is answered, and when the gerai has no usable key.
    mockFaults.estimateAnswer = () => ({ status: 500, body: { success: false, message: "down" } })
    const down = await page()
    delete mockFaults.estimateAnswer
    const rotation = (state: string) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE mengantar_connections SET rotation_state = ?", state))
    await rotation("in_flight")
    for (const p of [down, await page()]) {
      expect(p.status).toBe(422)
      expect(p.h).toContain(NO_RATE)
      expect(p.h).not.toContain("Mengantar")
    }
    expect(await mcp()).toMatchObject({ isError: true, structuredContent: { error: { code: "PROVIDER_UNAVAILABLE", message: NO_RATE } } })
    await rotation("idle")
    mockUnsupported.add("JNE")
    expect((await page()).h).toContain("Belum ada ekspedisi yang melayani rute ini dari gerai.")
  })

  it("a refused form says why at its top, where the browser lands", async () => {
    const t = await site("mstolak")
    const top = async (path: string, body: Record<string, string>) => {
      const r = await postForm(`${t.base}${path}`, body)
      expect(r.status, path).toBe(422)
      const h = await r.text()
      return h.slice(h.indexOf('<div class="card"')).split(/<label|<fieldset/)[0]!
    }
    const ask = { destId: DEST, destLabel: "Tebet", weight: "1000", unit: "g" }
    const refused = await top("/ongkir", ask)
    expect(refused).toContain('<div class="card" id="hasil">')
    expect(refused).toContain('<p class="err" role="alert">Verifikasi keamanan gagal.')
    // An area typed but not chosen is marked at its field, in the same card.
    expect(await top("/ongkir", { ...ask, destId: "", ...OK })).toContain('<div class="card" id="hasil">')
    // A refused field says so at the top as well: the browser lands there.
    expect(await top("/ongkir", { ...ask, destId: "", ...OK })).toContain("Periksa kembali isian yang ditandai.")
    const priced = await (await postForm(`${t.base}/ongkir`, { ...ask, ...OK })).text()
    expect(priced.match(/id="hasil"/g)).toHaveLength(1)
    expect(priced).toContain('<div class="out" id="hasil"><h2>Ongkir Reguler ke Tebet</h2>')
    expect(await top("/kirim", { ...DRAFT, "cf-turnstile-response": "" })).toContain("Verifikasi keamanan gagal.")
    expect(await top("/kirim", { ...DRAFT, recipientPhone: "12" })).toContain("Periksa kembali isian yang ditandai.")
  })

  it("SITE-04: the hint names the gerai's own counter fee, or only packing", async () => {
    const t = await site("msbiaya")
    const ask = async () => (await postForm(`${t.base}/ongkir`, { destId: DEST, destLabel: "Tebet", weight: "1000", unit: "g", ...OK })).text()
    const off = await ask()
    expect(off).toContain("Belum termasuk packing bila dipilih.")
    expect(off).not.toContain("biaya layanan loket")
    const save = (serviceFeeEnabled: boolean) => post("/settings/packing", t.cookie, { items: [{ name: "Kardus", priceIdr: 7777, active: true }], serviceFeeEnabled, serviceFeeIdr: 2000 })
    expect((await save(true)).status).toBe(200)
    const on = await ask()
    expect(on).toContain("Belum termasuk biaya layanan loket Rp 2.000 per paket dan packing bila dipilih.")
    // The row keeps the courier's public price; no cost, margin or packing catalogue reaches the page.
    expect(pricesOf(on)).toEqual(pricesOf(off))
    for (const x of ["Rp 10.000", "Kardus", "7.777"]) expect(on, x).not.toContain(x)
    expect((await save(false)).status).toBe(200)
    expect(await ask()).not.toContain("biaya layanan loket")
  })

  it("SITE-03: the store name is asked and stored only while the gerai can print it", async () => {
    const t = await site("mstoko")
    const stored = () => runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ s: string | null }>("SELECT sender_store AS s FROM minisite_drafts ORDER BY created_at, rowid").toArray().map((r) => r.s))
    const page = async () => (await get(`${t.base}/kirim/isi`)).text()
    expect(await page()).not.toMatch(/senderStore|Nama toko/)
    // An old open page still posts it.
    expect((await postForm(`${t.base}/kirim`, DRAFT)).status).toBe(303)
    expect(await stored()).toEqual([null])
    await offerStoreLabel(t)
    expect(await page()).toContain("Nama toko yang dicetak di label. Kasir memastikannya saat paket ditimbang.")
    expect((await postForm(`${t.base}/kirim`, DRAFT)).status).toBe(303)
    expect(await stored()).toEqual([null, "Toko Hijab Nisa"])
    // A name with a link is refused at its field: dropped silently, the label would show the sender's own name. Blank stays fine.
    const link = await postForm(`${t.base}/kirim`, { ...DRAFT, senderStore: "https://tokohijab.contoh.id" })
    expect(link.status).toBe(422)
    expect(await link.text()).toContain('<p class="err" id="senderStore-err">Nama toko maksimal 60 huruf, tanpa tautan.</p>')
    expect((await postForm(`${t.base}/kirim`, { ...DRAFT, senderStore: "  ", content: "Tas kain" })).status).toBe(303)
    expect(await stored()).toEqual([null, "Toko Hijab Nisa", null])
    // Either switch off hides it again.
    await env.DB.prepare("UPDATE tenants SET masking_enabled = 0 WHERE id = ?").bind(t.tenantId).run()
    expect(await page()).not.toContain("senderStore")
  })

  it("WORDS-03: a return is on its way to the gerai, in the status and in the history, also for a store sender", async () => {
    const t = await site("msretur")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const at = Date.now()
    const seen = (mapped: "rts_in_transit" | "provider_returned", n: number) => runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `${mapped}-${n}`, source: "webhook", rawCategory: mapped, mapped, eventAt: at + n * 60_000, eventAtText: null }, at + n * 60_000))
    const track = async () => (await get(`${t.base}/lacak?q=${slug}`)).text()
    await seen("rts_in_transit", 1)
    expect(await track()).toContain('<p class="st">Dalam perjalanan kembali ke gerai</p>')
    await seen("provider_returned", 2)
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET mask_preset = 'dropship_toko' WHERE slug = ?", slug))
    const h = await track()
    expect(h).toContain('<p class="st">Kurir melaporkan paket sudah kembali ke gerai</p>')
    expect(h).toContain('<span class="rn">Dalam perjalanan kembali ke gerai</span>')
    expect(h).toContain('<span class="rn">Kurir melaporkan paket sudah kembali ke gerai</span>')
    expect(h).not.toContain("Dikembalikan ke pengirim")
    expect(h).not.toContain("msretur</h1>")
  })

  it("the history lists a step once when webhook and poll both report it, and no hub scan, which would push the first steps out", async () => {
    const t = await site("mslangkah")
    const slug = await readyInv(t)
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const at = (hm: string) => Date.parse(`2026-12-01T${hm}:00+07:00`)
    const timeline = await runInDurableObject(t.vault, (_i, st) => {
      const see = (source: "webhook" | "poll", rawCategory: string, mapped: "in_transit" | "undelivery_hold" | "delivered" | null, eventAt: number) =>
        recordProviderObservation(st.storage.sql, { slug, eventKey: `${source}-${rawCategory}-${eventAt}`, source, rawCategory, mapped, eventAt, eventAtText: null }, Date.now())
      see("poll", "PICKED UP", "in_transit", at("08:00"))
      // A courier that repeats a step takes no line of its own.
      see("poll", "ON DELIVERY", "in_transit", at("08:30"))
      for (let n = 0; n < 25; n++) see("webhook", "OUTGOING", null, at("09:00") + n * 60_000)
      see("poll", "UNDELIVERED", "undelivery_hold", at("13:50"))
      see("webhook", "UNDELIVERED", "undelivery_hold", at("14:00"))
      // The order itself does not confirm this one, so its polled row carries no status and must not replace the other.
      see("poll", "DELIVERED", null, at("15:00"))
      see("webhook", "DELIVERED", "delivered", at("15:05"))
      return publicTrack(st.storage.sql, slug)!.timeline
    })
    expect(timeline).toEqual([
      { at: at("15:05"), label: "Terkirim" },
      { at: at("13:50"), label: "Gagal diantar, menunggu instruksi" },
      { at: at("08:00"), label: "Dalam perjalanan" },
    ])
    const h = await (await get(`${t.base}/lacak?q=${slug}`)).text()
    expect(h.match(/Gagal diantar, menunggu instruksi/g)).toHaveLength(1)
    expect(h).not.toContain("Pembaruan status")
  })

  it("home renders the outlet; quote shows publish prices only; Turnstile required; no cookies", async () => {
    const t = await site("msongkir")
    const home = await get(`${t.base}/`)
    expect(home.status).toBe(200)
    expect(home.headers.get("set-cookie")).toBeNull()
    const h = await home.text()
    expect(h).toContain('<strong class="bname">msongkir</strong>')
    expect(h).toContain("Didukung jaringan resmi GeraiExpress")
    expect(h).toContain(`--field:${situsTheme("biru").field}`)
    expect(h).toContain(`--field-edge:${situsTheme("biru").fieldEdge}`)
    expect(h).not.toMatch(/#7b879c/i)
    // A gerai that set nothing still has a complete page, from its own data (DEC-387); no masking advert (SITE-06, DEC-231).
    expect(/<ol class="how[^"]*">([\s\S]*?)<\/ol>/.exec(h)?.[1]?.match(/<li>/g)).toHaveLength(3)
    expect(h).toContain("Kirim COD")
    expect(h).not.toContain("Bayar pakai QRIS")
    expect(h).toContain("<summary>Bagaimana cara melacak paket?</summary>")
    expect(h).not.toMatch(/dropshipper|atas nama toko|Cocok untuk olshop/i)
    // DEC-389: a profile, no form and no word about the online booking, even where it is switched on.
    const main = /<main>([\s\S]*)<\/main>/.exec(h)![1]!
    expect(main).not.toMatch(/<form|<input|Kirim dari Rumah/)
    const calc = await (await get(`${t.base}/ongkir`)).text()
    // DEC-250: no raw <select> on the mini-site; the unit is a gram | kg radio toggle with the same `unit` field.
    expect(calc).not.toMatch(/<select[ >]/)
    // Sol R1: a persistent selected indicator in forced-colors mode.
    expect(calc).toContain(".seg.unit label:has(input:checked){outline:3px solid SelectedItem;outline-offset:-3px;background:SelectedItem;color:SelectedItemText;forced-color-adjust:none}.seg.unit label:has(input:focus-visible){outline:2px solid CanvasText;outline-offset:3px}}")
    expect(calc).toContain('<fieldset><legend>Satuan</legend><div class="seg unit"><label><input type="radio" name="unit" value="g" checked> gram</label><label><input type="radio" name="unit" value="kg"> kg</label></div></fieldset>')
    expect((await postForm(`${t.base}/ongkir`, { destId: DEST, destLabel: "Tebet", weight: "1000", unit: "g" })).status).toBe(422)
    const q = await postForm(`${t.base}/ongkir`, { destId: DEST, destLabel: "Tebet", weight: "1", unit: "kg", "cf-turnstile-response": "ok" })
    const body = await q.text()
    expect(q.status).toBe(200)
    expect(body).toContain('<input type="radio" name="unit" value="kg" checked> kg')
    expect(body).toMatch(/J&amp;T Express[\s\S]*Rp 12\.500/)
    // DEC-251D: the result hands the destination and weight to Kirim dari Rumah, which prefills only valid values.
    expect(body).toContain(` href="/kirim/isi?weight=1000">Isi Alamat dari Rumah</a>`)
    const pre = await (await get(`${t.base}/kirim/isi?destId=${DEST}&destLabel=Tebet%20Barat&weight=2500`)).text()
    expect(pre).toContain('value="Tebet Barat"')
    expect(pre).toContain(`name="recipientId" value="${DEST}"`)
    expect(pre).toContain('name="weight" type="text" value="2500"')
    for (const bad of [`destId=${DEST.toUpperCase()}&destLabel=X&weight=9`, `destId=x"onmouseover=1&destLabel=Tebet&weight=100001`, `destId=${DEST}&destLabel=&weight=1e3`]) {
      const h = await (await get(`${t.base}/kirim/isi?${bad}`)).text()
      expect(h).toContain('name="recipientId" value=""')
      expect(h).toContain('name="weight" type="text" value="1000"')
      expect(h).not.toContain("onmouseover")
    }
    // Never cost or margin on a public page: provider net (Rp 10.000 for J&T 1 kg at 20 %) must not appear.
    expect(body).not.toContain("Rp 10.000")
    expect(body.replace(/<style>[\s\S]*?<\/style>/, "")).not.toMatch(/laba|margin|biaya gerai/i)
    expect(await (await get(`${t.base}/robots.txt`)).text()).toContain("Disallow: /lacak")
    expect(await (await get(`${t.base}/sitemap.xml`)).text()).toContain(`<loc>https://msongkir.geraimitra.localhost/</loc>`)
    // Pages cached before the move still post to `/`.
    expect((await postForm(`${t.base}/`, { destId: DEST, destLabel: "Tebet", weight: "1", unit: "kg", "cf-turnstile-response": "ok" })).status).toBe(200)
  })

  it("QR pre-booking: 48 h draft → card with QR → counter claim keeps the INV → issue → anonymous tracking has 0 PII", async () => {
    const t = await site("msqr")
    await offerStoreLabel(t)
    const bad = await postForm(`${t.base}/kirim`, { ...DRAFT, recipientPhone: "12" })
    expect(bad.status).toBe(422)
    expect(await bad.text()).toContain("Nomor HP penerima tidak valid.")
    const r = await postForm(`${t.base}/kirim`, DRAFT)
    expect(r.status).toBe(303)
    const slug = /\/kirim\/([a-z0-9]{7})$/.exec(r.headers.get("location")!)![1]!
    const card = await (await get(`${t.base}/kirim/${slug}`)).text()
    expect(card).toContain(`INV ${slug.toUpperCase()}`)
    expect(card).toContain("<svg")
    const d = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ expires_at: number; created_at: number }>("SELECT expires_at, created_at FROM minisite_drafts WHERE slug = ?", slug).one())
    expect(d.expires_at - d.created_at).toBe(48 * 3600_000)
    // Counter: claim → quote frozen under the same INV → parties → dispatch.
    const claim = ((await (await post(`/minisite-drafts/${slug}/claim`, t.cookie, {})).json()) as { data: { senderId: string; recipientId: string; destination: { id: string }; weightGram: number } }).data
    expect(claim.destination.id).toBe(DEST)
    // Claimed but not issued yet: the customer's link keeps working (spec 06 §2) and names no outlet for a store sender.
    const claimed = await get(`${t.base}/lacak?q=${slug}`)
    expect(claimed.status).toBe(200)
    const claimedPage = await claimed.text()
    expect(claimedPage).toContain("Sedang diproses gerai")
    expect(claimedPage).toContain("R*** K******")
    expect(claimedPage).toContain('<strong class="bname">Cek Resi</strong>')
    // The QR card (it names the outlet and asks to bring the parcel) is only for an open pre-booking.
    const usedCard = async () => {
      const r = await exports.default.fetch(`${t.base}/kirim/${slug}`, { headers: { "cf-connecting-ip": ip() }, redirect: "manual" })
      return [r.status, r.headers.get("location")]
    }
    expect(await usedCard()).toEqual([302, `/lacak?q=${slug.toUpperCase()}`])
    const f = ((await (await post("/quotes/freeze", t.cookie, { slug, destinationAreaId: DEST, weightGram: claim.weightGram, mode: "none", serviceCode: "JT" })).json()) as { data: { slug: string } }).data
    expect(f.slug).toBe(slug)
    await post(`/contacts/senders/${claim.senderId}/verify-wa`, t.cookie, {})
    await post(`/shipments/${slug}/parties`, t.cookie, { senderId: claim.senderId, recipientId: claim.recipientId, content: "Pakaian", prohibitedAck: true, maskPreset: "standar_gerai" })
    const awb = ((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { awb: string } }).data.awb
    expect(awb).toMatch(/^JT/)
    const ch = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ entry_channel: string }>("SELECT entry_channel FROM shipments WHERE slug = ?", slug).one().entry_channel)
    expect(ch).toBe("minisite_qr")
    expect(await usedCard()).toEqual([302, `/lacak?q=${slug.toUpperCase()}`])
    // QR code on sender receipt/stub links straight to `/lacak/<slug>` (GET & HEAD) → 302 `/lacak?q=<SLUG>`.
    for (const method of ["GET", "HEAD"] as const) {
      const qrHit = await exports.default.fetch(`${t.base}/lacak/${slug}`, { method, headers: { "cf-connecting-ip": ip() }, redirect: "manual" })
      expect(qrHit.status, method).toBe(302)
      expect(qrHit.headers.get("location"), method).toBe(`/lacak?q=${slug.toUpperCase()}`)
    }
    for (const q of [slug.toUpperCase(), awb]) {
      const page = await (await get(`${t.base}/lacak?q=${q}`)).text()
      expect(page).toContain(`INV ${slug.toUpperCase()}`)
      expect(page).toContain("R*** K******")
      expect(page).toContain("Tebet, Jakarta Selatan")
      for (const pii of ["Rina", "Kartika", "085799998821", "8821", "Tebet Barat No. 14", "081234567890", "Siti Nisa", "Pakaian"]) expect(page, pii).not.toContain(pii)
    }
  })

  it("4-digit gate: only after delivered; wrong → refused; 5 wrong lock; right digits reveal the recipient name", async () => {
    const t = await site("msgate")
    const r = await postForm(`${t.base}/kirim`, DRAFT)
    const slug = /\/kirim\/([a-z0-9]{7})$/.exec(r.headers.get("location")!)![1]!
    const claim = ((await (await post(`/minisite-drafts/${slug}/claim`, t.cookie, {})).json()) as { data: { senderId: string; recipientId: string } }).data
    await post("/quotes/freeze", t.cookie, { slug, destinationAreaId: DEST, weightGram: 1000, mode: "none", serviceCode: "JT" })
    await post(`/shipments/${slug}/parties`, t.cookie, { senderId: claim.senderId, recipientId: claim.recipientId, content: "Pakaian", prohibitedAck: true })
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect((await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "8821", "cf-turnstile-response": "ok" })).status).toBe(400)
    await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `dl-${slug}`, source: "webhook", rawCategory: "DELIVERED", mapped: "delivered", eventAt: Date.now() + 60_000, eventAtText: null }, Date.now()))
    const before = await (await get(`${t.base}/lacak?q=${slug}`)).text()
    expect(before).toContain("4 angka terakhir No. HP penerima")
    expect(before).not.toContain("Rina")
    // The answer stands under the whole history: the browser lands on it, right or wrong.
    const gate = `<form id="rincian" method="post" action="/lacak/${slug}/buka#rincian"`
    expect(before).toContain(gate)
    const wrong = await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "0000", "cf-turnstile-response": "ok" })
    expect(wrong.status).toBe(400)
    const refused = await wrong.text()
    expect(refused).not.toContain("Rina")
    expect(refused).toContain(gate)
    // Without the human check the gate refuses (Turnstile, final Carbon pass M5 #6).
    expect((await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "8821" })).status).toBe(400)
    const ok = await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "8821", "cf-turnstile-response": "ok" })
    expect(ok.status).toBe(200)
    expect(await ok.text()).toMatch(/<p id="rincian"[^>]*><strong>Diterima oleh: Rina Kartika</)
    let last = 0
    for (let i = 0; i < 5; i++) last = (await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "1111", "cf-turnstile-response": "ok" })).status
    expect(last).toBe(429)
    expect((await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "8821", "cf-turnstile-response": "ok" })).status).toBe(429)
  })

  it("ADR-0005 (Sol R1 P1): a dropship shipment's tracking page and unlock show no outlet mark, name, place, map or chat", async () => {
    const t = await site("msmasked")
    const profile = { name: "Gerai Berkah Jaya", areaId: ORIGIN, areaLabel: "Dago, Coblong, Kota Bandung", street: "Jl. Merdeka No. 45", whatsapp: "081234560045", openingHours: "08.00–21.00" }
    expect((await post("/settings/profile", t.cookie, profile)).status).toBe(200)
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE tenant_outlets SET latitude = -6.8915, longitude = 107.6107 WHERE is_default = 1"))
    const r = await postForm(`${t.base}/kirim`, DRAFT)
    const slug = /\/kirim\/([a-z0-9]{7})$/.exec(r.headers.get("location")!)![1]!
    const claim = ((await (await post(`/minisite-drafts/${slug}/claim`, t.cookie, {})).json()) as { data: { senderId: string; recipientId: string } }).data
    await post("/quotes/freeze", t.cookie, { slug, destinationAreaId: DEST, weightGram: 1000, mode: "none", serviceCode: "JT" })
    await post(`/shipments/${slug}/parties`, t.cookie, { senderId: claim.senderId, recipientId: claim.recipientId, content: "Pakaian", prohibitedAck: true })
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    await runInDurableObject(t.vault, (_i, st) => recordProviderObservation(st.storage.sql, { slug, eventKey: `dl-${slug}`, source: "webhook", rawCategory: "DELIVERED", mapped: "delivered", eventAt: Date.now() + 60_000, eventAtText: null }, Date.now()))
    // The header's kecamatan line is outlet identity; the body's origin district (spec 05 §3) is not and stays.
    const OUTLET = ["Gerai Berkah Jaya", "Jl. Merdeka", "google.com/maps", "wa.me/62812", "/logo?v=", 'id="lokasi"', "<small>Coblong, Kota Bandung</small>", "Chat WhatsApp Gerai"]
    // Ordinary (outlet-branded) label: the outlet identity is part of the page and never flagged masked.
    const plainRes = await get(`${t.base}/lacak?q=${slug}`)
    expect(plainRes.headers.get("x-gx-masked")).toBeNull()
    const plain = await plainRes.text()
    expect(plain).not.toContain('data-masked="1"')
    for (const x of OUTLET.filter((x) => x !== "/logo?v=")) expect(plain, x).toContain(x)
    expect(plain).toContain('<img class="mark" src="/logo?v=bawaan-biru" alt="" width="42" height="42">')
    // On the gerai's own domain the 4-digit gate links to the tenant-zone page (Turnstile way out).
    await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, created_at, activated_at, probe_ok_at) VALUES ('kirim.tokonetral.id', ?1, 'custom', 'primary', 'active', 1, 1, 1)").bind(t.tenantId).run()
    const own = "http://kirim.tokonetral.id"
    expect(await (await get(`${own}/lacak?q=${slug}`)).text()).toContain(`href="http://msmasked.geraimitra.localhost/lacak?q=${slug.toUpperCase()}"`)
    // Dropship label: nothing of the outlet, on the result and on the unlock response; flagged for `/` redirect (ADR-0005).
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET mask_preset = 'dropship_toko' WHERE slug = ?", slug))
    const masked = await get(`${t.base}/lacak?q=${slug}`)
    expect(masked.status).toBe(200)
    expect(masked.headers.get("x-gx-masked")).toBe("1")
    const unlock = await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "8821", "cf-turnstile-response": "ok" })
    expect(unlock.status).toBe(200)
    expect(unlock.headers.get("x-gx-masked")).toBe("1")
    for (const h of [await masked.text(), await unlock.text()]) {
      expect(h).toContain('data-masked="1"')
      expect(h).toContain(`INV ${slug.toUpperCase()}`)
      expect(h).toContain('<strong class="bname">Cek Resi</strong>')
      expect(h).toContain('<span class="mark mono" aria-hidden="true">#</span>')
      expect(h).toContain("<title>Cek Resi</title>")
      for (const x of OUTLET) expect(h, x).not.toContain(x)
    }
    // Nor its slug on the own domain, before or after a refused human check.
    const refused = await postForm(`${own}/lacak/${slug}/buka`, { last4: "8821" })
    expect(refused.status).toBe(400)
    for (const h of [await (await get(`${own}/lacak?q=${slug}`)).text(), await refused.text()]) {
      expect(h).toContain('name="last4"')
      expect(h).not.toContain("msmasked")
    }
    expect(await (await get(`${t.base}/`)).text()).toContain('<strong class="bname">Gerai Berkah Jaya</strong>')
  })

  it("PRD-02: Draf QR lists a pre-booking before the counter saves it, once after, and only while it can be opened", async () => {
    const t = await site("msdraf")
    const other = await site("msdraflain")
    type L = { items: Array<Record<string, unknown> & { slug: string }>; total: number; counts: Record<string, number>; nextCursor: string | null }
    const tab = async (qs = "", cookie = t.cookie) => ((await (await appGet(`/shipments?tab=draf-qr${qs}`, cookie)).json()) as { data: L }).data
    const seen = async (qs = "", cookie = t.cookie) => {
      const l = await tab(qs, cookie)
      expect(l.total).toBe(l.items.length)
      expect(l.counts["draf-qr"]).toBe(l.items.length)
      return l.items.map((r) => r.slug)
    }
    const book = async (o: Partial<typeof DRAFT> = {}) => /\/kirim\/([a-z0-9]{7})$/.exec((await postForm(`${t.base}/kirim`, { ...DRAFT, ...o })).headers.get("location")!)![1]!
    const set = (sql: string, ...p: SqlStorageValue[]) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec(sql, ...p))
    const DAY = 86_400_000

    await offerStoreLabel(t)
    const slug = await book()
    const row = (await tab()).items[0]!
    expect(row).toMatchObject({ slug, sender: "Ibu Siti Nisa", sender_brand: "Toko Hijab Nisa", recipient: "Rina Kartika", recipient_area: DRAFT.recipientLabel, booking_weight_gram: 1000, booking_claimed_at: null, counter_due_idr: null, counter_payment_status: null, is_issued: 0 })
    expect(row.booking_expires_at).toBeGreaterThan(Date.now())
    expect(JSON.stringify(row)).not.toMatch(/(?<![0-9a-f-])0(812|857)/)
    for (const q of [slug, `INV ${slug.toUpperCase()}`, "siti nisa", "hijab", "KARTIKA", "0857-9999-8821", "081234567890"]) expect(await seen(`&q=${encodeURIComponent(q)}`), q).toEqual([slug])
    expect(await seen("&q=tidakada")).toEqual([])
    // Filters only an INV row can match, and the issued-only list, leave it out; so do `Semua`, the CSV and another gerai.
    for (const qs of ["&kurir=JT", "&cetak=sudah", "&macet=2", "&terbit=1"]) expect(await seen(qs), qs).toEqual([])
    expect(((await (await appGet("/shipments", t.cookie)).json()) as { data: L }).data).toMatchObject({ items: [], total: 0, counts: { semua: 0, "draf-qr": 1 } })
    expect((await appGet("/shipments-export.csv?tab=draf-qr", t.cookie)).headers.get("x-rows")).toBe("0")
    expect(await seen("", other.cookie)).toEqual([])

    // Opened at the counter and left there, also after the quote was frozen: still listed, and it can be opened again.
    const claim = ((await (await post(`/minisite-drafts/${slug}/claim`, t.cookie, {})).json()) as { data: { senderId: string; recipientId: string } }).data
    expect((await tab()).items[0]).toMatchObject({ slug, booking_claimed_at: expect.any(Number) })
    await post("/quotes/freeze", t.cookie, { slug, destinationAreaId: DEST, weightGram: 1000, mode: "none", serviceCode: "JT" })
    expect(await seen()).toEqual([slug])
    // Its 48 h no longer count; 7 days after it was opened it goes. The default period hides none of them.
    await set("UPDATE minisite_drafts SET created_at = ?, expires_at = ?, claimed_at = ? WHERE slug = ?", Date.now() - 8.9 * DAY, Date.now() - 6.9 * DAY, Date.now() - 6.95 * DAY, slug)
    expect(await seen()).toEqual([slug])
    await set("UPDATE minisite_drafts SET claimed_at = ? WHERE slug = ?", Date.now() - 8 * DAY, slug)
    expect(await seen()).toEqual([])
    await set("UPDATE minisite_drafts SET claimed_at = ? WHERE slug = ?", Date.now(), slug)

    // Parties saved: the INV row replaces the pre-booking, once.
    expect((await post(`/shipments/${slug}/parties`, t.cookie, { senderId: claim.senderId, recipientId: claim.recipientId, content: "Pakaian", prohibitedAck: true })).status).toBe(200)
    expect((await tab()).items).toMatchObject([{ slug, booking_expires_at: null, counter_payment_status: "unpaid" }])
    expect(await seen()).toEqual([slug])

    // Both kinds share one order and one set of pages.
    const more = [await book(), await book({ recipientName: "Budi Contoh" })]
    for (const [i, x] of more.entries()) await set("UPDATE minisite_drafts SET created_at = ? WHERE slug = ?", Date.now() - (2 - i) * 60_000, x)
    await set("UPDATE shipments SET created_at = ? WHERE slug = ?", Date.now() - 90_000, slug)
    const order = [more[1], slug, more[0]]
    expect(await seen()).toEqual(order)
    const paged: string[] = []
    for (const page of [1, 2, 3]) paged.push(...(await tab(`&limit=1&page=${page}`)).items.map((r) => r.slug))
    expect(paged).toEqual(order)
    const byCursor: string[] = []
    let cursor: string | null = ""
    while (cursor !== null) {
      const l: L = await tab(`&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`)
      byCursor.push(...l.items.map((r) => r.slug))
      cursor = l.nextCursor
    }
    expect(byCursor).toEqual(order)
    // Expired and never opened: gone.
    await set("UPDATE minisite_drafts SET expires_at = ? WHERE slug = ?", Date.now() - 1, more[0]!)
    expect(await seen()).toEqual([more[1], slug])
  })

  it("expired draft refused at the counter and purged by the sweep; draft from another gerai not found", async () => {
    const t = await site("msbasi")
    const other = await site("mslain")
    const r = await postForm(`${t.base}/kirim`, DRAFT)
    const slug = /\/kirim\/([a-z0-9]{7})$/.exec(r.headers.get("location")!)![1]!
    expect((await post(`/minisite-drafts/${slug}/claim`, other.cookie, {})).status).toBe(404)
    expect((await get(`${other.base}/lacak?q=${slug}`)).status).toBe(404)
    // The card of a code without a live record: one answer for expired, swept, another gerai's and never made.
    const gone = async (base: string, code: string) => { const x = await get(`${base}/kirim/${code}`); return { status: x.status, robots: x.headers.get("x-robots-tag"), body: await x.text() } }
    const never = await gone(t.base, "2345678")
    expect(never).toMatchObject({ status: 404, robots: "noindex" })
    expect(never.body).toContain("<h1>Kode tidak ditemukan atau sudah lewat 48 jam</h1>")
    expect(never.body).toContain('<a class="btn pri" href="/kirim/isi">Isi Data Lagi</a>')
    expect(never.body).not.toContain("2345678")
    expect((await gone(other.base, slug)).body).toBe((await gone(other.base, "2345678")).body)
    // A malformed code stays the plain 404.
    expect((await gone(t.base, "abc")).body).toContain("Halaman tidak ditemukan")
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE minisite_drafts SET expires_at = ? WHERE slug = ?", Date.now() - 1, slug))
    expect(((await (await post(`/minisite-drafts/${slug}/claim`, t.cookie, {})).json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: "DRAFT_EXPIRED", message: "Kode QR sudah lewat 48 jam. Minta pelanggan mengisi ulang." })
    expect(await gone(t.base, slug)).toEqual(never)
    await t.vault.pollStatus(t.tenantId, Date.now())
    expect(await gone(t.base, slug)).toEqual(never)
    const left = await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM minisite_drafts").one().n)
    expect(left).toBe(0)
    // The app session cookie is never sent to tenant hosts; API families are foreign there.
    expect((await get(`${t.base}/api/app/workspace`)).status).toBe(404)
    void appGet
  })

  it("invalid /kirim form submissions do not consume the 5/hour IP pre-booking quota", async () => {
    const t = await site("msquota")
    const sameIpPost = (body: Record<string, string>) =>
      exports.default.fetch(`${t.base}/kirim`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": "198.51.100.250" },
        body: form(body),
        redirect: "manual",
      })
    for (let i = 0; i < 6; i++) {
      const r = await sameIpPost({ ...DRAFT, recipientId: "" })
      expect(r.status).toBe(422)
      expect(await r.text()).not.toContain("Terlalu banyak pengajuan")
    }
    const ok = await sameIpPost(DRAFT)
    expect(ok.status).toBe(303)
  })
})
