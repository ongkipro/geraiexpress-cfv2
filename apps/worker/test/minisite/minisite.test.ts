// TASK-501 mini-site (DEC-207, spec 05 §3): publish-price quote with Turnstile, QR pre-booking (48 h) whose INV opens
// at the counter and keeps its slug, anonymous tracking with 0 PII (initials + district/city), the 4-digit gate,
// draft purge, robots/sitemap, and no cookies on tenant hosts.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { recordProviderObservation } from "../../src/do/gerai-vault/status"
import { checkoutGerai, post, DEST, ORIGIN } from "../dispatch/helpers"
import { appGet } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

async function site(slug: string) {
  const t = await checkoutGerai(slug)
  await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at, activated_at) VALUES (?1, ?2, 'platform_subdomain', 'active', 1, 1) ON CONFLICT DO NOTHING").bind(`${slug}.geraimitra.localhost`, t.tenantId).run()
  return { ...t, base: `http://${slug}.geraimitra.localhost:8787` }
}
const form = (o: Record<string, string>) => new URLSearchParams(o)
let ipN = 0
const ip = () => `198.51.100.${(ipN++ % 200) + 1}`
const get = (url: string) => exports.default.fetch(url, { headers: { "cf-connecting-ip": ip() } })
const postForm = (url: string, body: Record<string, string>) => exports.default.fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": ip() }, body: form(body), redirect: "manual" })

const DRAFT = { cod: "0", senderName: "Ibu Siti Nisa", senderPhone: "081234567890", senderStore: "Toko Hijab Nisa", recipientName: "Rina Kartika", recipientPhone: "085799998821", recipientId: DEST, recipientLabel: "Tebet Barat, Tebet, Jakarta Selatan, DKI Jakarta", recipientStreet: "Jl. Tebet Barat No. 14 RT 02", content: "Pakaian", weight: "1000", "cf-turnstile-response": "ok" }

describe("mini-site", () => {
  it("home renders the outlet; quote shows publish prices only; Turnstile required; no cookies", async () => {
    const t = await site("msongkir")
    const home = await get(`${t.base}/`)
    expect(home.status).toBe(200)
    expect(home.headers.get("set-cookie")).toBeNull()
    const h = await home.text()
    expect(h).toContain("<h1>msongkir</h1>")
    expect(h).toContain("Didukung jaringan resmi GeraiExpress")
    // SITE-06 (DEC-231): the mini-site home page does not advertise sender/label masking; all three `why` tiles show proven features.
    const why = /<ul class="why">([\s\S]*?)<\/ul>/.exec(h)?.[1] ?? ""
    expect(why.match(/<li><b>/g)).toHaveLength(3)
    expect(h).not.toMatch(/dropshipper|atas nama toko|Cocok untuk olshop/i)
    expect(why).toContain("<li><b>Lacak paket dengan aman</b>Pantau perjalanan paket lewat nomor INV atau resi tanpa menampilkan nomor HP dan alamat.</li>")
    // DEC-250: no raw <select> on the mini-site; the unit is a gram | kg radio toggle with the same `unit` field.
    expect(h).not.toMatch(/<select[ >]/)
    // Sol R1: a persistent selected indicator in forced-colors mode.
    expect(h).toContain(".seg.unit label:has(input:checked){outline:3px solid SelectedItem;outline-offset:-3px;background:SelectedItem;color:SelectedItemText;forced-color-adjust:none}.seg.unit label:has(input:focus-visible){outline:2px solid CanvasText;outline-offset:3px}}")
    expect(h).toContain('<fieldset><legend>Satuan</legend><div class="seg unit"><label><input type="radio" name="unit" value="g" checked> gram</label><label><input type="radio" name="unit" value="kg"> kg</label></div></fieldset>')
    expect((await postForm(`${t.base}/`, { destId: DEST, destLabel: "Tebet", weight: "1000", unit: "g" })).status).toBe(422)
    const q = await postForm(`${t.base}/`, { destId: DEST, destLabel: "Tebet", weight: "1", unit: "kg", "cf-turnstile-response": "ok" })
    const body = await q.text()
    expect(q.status).toBe(200)
    expect(body).toContain('<input type="radio" name="unit" value="kg" checked> kg')
    expect(body).toMatch(/J&amp;T Express[\s\S]*Rp 12\.500/)
    // DEC-251D: the result hands the destination and weight to Kirim dari Rumah, which prefills only valid values.
    expect(body).toContain(`<a class="btn pri" href="/kirim?destId=${DEST}&amp;destLabel=Tebet&amp;weight=1000">Isi Alamat dari Rumah</a>`)
    const pre = await (await get(`${t.base}/kirim?destId=${DEST}&destLabel=Tebet%20Barat&weight=2500`)).text()
    expect(pre).toContain('value="Tebet Barat"')
    expect(pre).toContain(`name="recipientId" value="${DEST}"`)
    expect(pre).toContain('name="weight" type="text" value="2500"')
    for (const bad of [`destId=${DEST.toUpperCase()}&destLabel=X&weight=9`, `destId=x"onmouseover=1&destLabel=Tebet&weight=100001`, `destId=${DEST}&destLabel=&weight=1e3`]) {
      const h = await (await get(`${t.base}/kirim?${bad}`)).text()
      expect(h).toContain('name="recipientId" value=""')
      expect(h).toContain('name="weight" type="text" value="1000"')
      expect(h).not.toContain("onmouseover")
    }
    // Never cost or margin on a public page: provider net (Rp 10.000 for J&T 1 kg at 20 %) must not appear.
    expect(body).not.toContain("Rp 10.000")
    expect(body.replace(/<style>[\s\S]*?<\/style>/, "")).not.toMatch(/laba|margin|biaya gerai/i)
    expect(await (await get(`${t.base}/robots.txt`)).text()).toContain("Disallow: /lacak")
    expect(await (await get(`${t.base}/sitemap.xml`)).text()).toContain(`<loc>https://msongkir.geraimitra.localhost/</loc>`)
  })

  it("QR pre-booking: 48 h draft → card with QR → counter claim keeps the INV → issue → anonymous tracking has 0 PII", async () => {
    const t = await site("msqr")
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
    expect(claimedPage).toContain("<h1>Lacak Paket</h1>")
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
    const wrong = await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "0000", "cf-turnstile-response": "ok" })
    expect(wrong.status).toBe(400)
    expect(await wrong.text()).not.toContain("Rina")
    // Without the human check the gate refuses (Turnstile, final Carbon pass M5 #6).
    expect((await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "8821" })).status).toBe(400)
    const ok = await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "8821", "cf-turnstile-response": "ok" })
    expect(ok.status).toBe(200)
    expect(await ok.text()).toContain("Diterima oleh: Rina Kartika")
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
    // Ordinary (outlet-branded) label: the outlet identity is part of the page.
    const plain = await (await get(`${t.base}/lacak?q=${slug}`)).text()
    for (const x of OUTLET.filter((x) => x !== "/logo?v=")) expect(plain, x).toContain(x)
    expect(plain).toContain('<span class="mark mono" aria-hidden="true">GB</span>')
    // On the gerai's own domain the 4-digit gate links to the tenant-zone page (Turnstile way out).
    await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, created_at, activated_at, probe_ok_at) VALUES ('kirim.tokonetral.id', ?1, 'custom', 'primary', 'active', 1, 1, 1)").bind(t.tenantId).run()
    const own = "http://kirim.tokonetral.id"
    expect(await (await get(`${own}/lacak?q=${slug}`)).text()).toContain(`href="http://msmasked.geraimitra.localhost/lacak?q=${slug.toUpperCase()}"`)
    // Dropship label: nothing of the outlet, on the result and on the unlock response.
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET mask_preset = 'dropship_toko' WHERE slug = ?", slug))
    const masked = await get(`${t.base}/lacak?q=${slug}`)
    expect(masked.status).toBe(200)
    const unlock = await postForm(`${t.base}/lacak/${slug}/buka`, { last4: "8821", "cf-turnstile-response": "ok" })
    expect(unlock.status).toBe(200)
    for (const h of [await masked.text(), await unlock.text()]) {
      expect(h).toContain(`INV ${slug.toUpperCase()}`)
      expect(h).toContain("<h1>Lacak Paket</h1>")
      expect(h).toContain('<span class="mark mono" aria-hidden="true">#</span>')
      expect(h).toContain("<title>Lacak Paket</title>")
      for (const x of OUTLET) expect(h, x).not.toContain(x)
    }
    // Nor its slug on the own domain, before or after a refused human check.
    const refused = await postForm(`${own}/lacak/${slug}/buka`, { last4: "8821" })
    expect(refused.status).toBe(400)
    for (const h of [await (await get(`${own}/lacak?q=${slug}`)).text(), await refused.text()]) {
      expect(h).toContain('name="last4"')
      expect(h).not.toContain("msmasked")
    }
    expect(await (await get(`${t.base}/`)).text()).toContain("<h1>Gerai Berkah Jaya</h1>")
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

    const slug = await book()
    const row = (await tab()).items[0]!
    expect(row).toMatchObject({ slug, sender: "Ibu Siti Nisa", sender_brand: "Toko Hijab Nisa", recipient: "Rina Kartika", recipient_area: DRAFT.recipientLabel, booking_weight_gram: 1000, booking_claimed_at: null, counter_due_idr: null, counter_payment_status: null, is_issued: 0 })
    expect(row.booking_expires_at).toBeGreaterThan(Date.now())
    expect(JSON.stringify(row)).not.toMatch(/0812|0857/)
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
    await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec("UPDATE minisite_drafts SET expires_at = ? WHERE slug = ?", Date.now() - 1, slug))
    expect(((await (await post(`/minisite-drafts/${slug}/claim`, t.cookie, {})).json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: "DRAFT_EXPIRED", message: "Kode QR sudah lewat 48 jam. Minta pelanggan mengisi ulang." })
    await t.vault.pollStatus(t.tenantId, Date.now())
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
