// TASK-876 (DEC-387): the owner's content of Situs Gerai, its photos, and the booking rules of `Kirim dari Rumah`.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { BOOKING_LIMITS } from "@gx/domain/situs"
import { countMissed } from "../../src/do/gerai-vault/situs"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, openBooking, post, readyInv, DEST } from "../dispatch/helpers"
import { APP, appGet } from "../webhooks/helpers"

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
let n = 0
const send = (base: string, o: Record<string, string> = {}) =>
  exports.default.fetch(`${base}/kirim`, {
    method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": `203.0.113.${(n++ % 250) + 1}` },
    body: new URLSearchParams({ cod: "0", senderName: "Ibu Siti", senderPhone: "081234567890", recipientName: "Rina", recipientPhone: "085799998821", recipientId: DEST, recipientLabel: "Tebet", recipientStreet: "Jl. Tebet Raya 1", content: "Baju", weight: "1000", "cf-turnstile-response": "ok", ...o }),
  })
const get = (u: string) => exports.default.fetch(u, { headers: { "cf-connecting-ip": "203.0.113.251" } })
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const data = async <T,>(r: Response) => ((await r.json()) as { data: T }).data

describe("Situs Gerai content", () => {
  it("the owner saves, the page's data follows; a bad field is named and nothing is stored", async () => {
    const t = await site("situsisi")
    const bad = await post("/settings/situs", t.cookie, { tagline: "x https://a.id", color: "hijau" })
    expect(bad.status).toBe(422)
    expect(JSON.stringify(await bad.json())).toContain("tagline")
    expect((await data<{ situs: { color: string } }>(await appGet("/settings/situs", t.cookie))).situs.color).toBe("biru")
    expect((await post("/settings/situs", t.cookie, { tagline: "Dekat pasar", color: "hijau" })).status).toBe(200)
    expect((await data<{ situs: object }>(await appGet("/settings/situs", t.cookie))).situs).toMatchObject({ color: "hijau", tagline: "Dekat pasar" })
    expect(await (await get(`${t.base}/manifest.webmanifest`)).json()).toMatchObject({ theme_color: "#15703A", display: "standalone" })
  })
  it("photos: only this gerai's `photo` images are served, by place", async () => {
    const t = await site("situsfoto")
    const up = (purpose: string) => exports.default.fetch(`${APP}/api/app/media?purpose=${purpose}`, { method: "POST", headers: { cookie: t.cookie, origin: APP }, body: PNG })
    const photo = await data<{ id: string }>(await up("photo"))
    const logo = await data<{ id: string }>(await up("logo"))
    expect((await post("/settings/situs", t.cookie, { photos: [logo.id] })).status).toBe(422)
    expect((await post("/settings/situs", t.cookie, { photos: [photo.id] })).status).toBe(200)
    const r = await get(`${t.base}/foto/1`)
    expect([r.status, r.headers.get("content-type"), (await r.arrayBuffer()).byteLength]).toEqual([200, "image/png", PNG.length])
    expect((await get(`${t.base}/foto/2`)).status).toBe(404)
    const shell = await t.vault.minisiteShell(t.tenantId)
    expect(shell.ok && shell.value?.photos).toEqual([`/foto/1?v=${photo.id.slice(0, 8)}`])
    expect(JSON.stringify(shell)).not.toContain(photo.id)
    // A shared link shows the shop front.
    const home = await (await get(`${t.base}/`)).text()
    expect(home).toMatch(/<meta property="og:image" content="https:\/\/[^"]+\/foto\/1\?v=[^"]+"><meta property="og:image:alt" content="Foto /)
    expect(home).toContain('<meta name="twitter:card" content="summary_large_image">')
  })
})

describe("booking rules", () => {
  it("the same details twice give one code; a new number holds at most three", async () => {
    const t = await site("situsbatas")
    const first = await send(t.base)
    expect(first.status).toBe(303)
    expect((await send(t.base)).headers.get("location")).toBe(first.headers.get("location"))
    for (let i = 1; i < BOOKING_LIMITS.newNumber; i++) expect((await send(t.base, { content: `Baju ${i}` })).status).toBe(303)
    const over = await send(t.base, { content: "Baju lagi", senderPhone: "+62 812-3456-7890" })
    expect(over.status).toBe(422)
    expect(await over.text()).toContain("Nomor ini belum bisa membuat kode baru")
    expect((await send(t.base, { senderPhone: "081234567891" })).status).toBe(303)
  })
  it("new numbers share one ceiling per gerai and the owner is told once", async () => {
    const t = await site("situspenuh")
    await send(t.base)
    await runInDurableObject(t.vault, (_i, s) => {
      const sql = s.storage.sql
      for (let i = 1; i < BOOKING_LIMITS.newNumbersPerGerai; i++) sql.exec("INSERT INTO minisite_drafts SELECT 'x' || ?1, tenant_id, cod, sender_name, sender_phone, sender_store, recipient_name, recipient_phone, recipient_area_id, recipient_area_label, recipient_street, content, weight_gram, cod_goods_idr, ip_hash, created_at, expires_at, claimed_at, claimed_by, 'h' || ?1, 0 FROM minisite_drafts WHERE phone_hash NOT LIKE 'h%' LIMIT 1", i)
    })
    for (const p of ["081200000001", "081200000002"]) expect(await (await send(t.base, { senderPhone: p })).text()).toContain("sedang penuh")
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE id LIKE 'd:booking-full:%'").one().n)).toBe(1)
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("SELECT * FROM notifications WHERE id LIKE 'd:booking-full:%'").one())).toMatchObject({ link: "/kiriman?tab=draf-qr" })
  })
  it("three lapsed codes leave one at a time; a parcel that comes clears it", async () => {
    const t = await site("situslewat")
    for (let i = 0; i < 3; i++) await send(t.base, { content: `Baju ${i}` })
    await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE minisite_drafts SET expires_at = 1")
      countMissed(s.storage.sql, Date.now())
      s.storage.sql.exec("DELETE FROM minisite_drafts")
      expect(JSON.stringify(s.storage.sql.exec("SELECT * FROM booking_numbers").toArray())).not.toContain("081234567890")
    })
    const one = await send(t.base)
    expect(one.status).toBe(303)
    expect((await send(t.base, { content: "Baju dua" })).status).toBe(422)
    expect((await post(`/minisite-drafts/${one.headers.get("location")!.split("/").pop()}/claim`, t.cookie, {})).status).toBe(200)
    for (let i = 0; i < 3; i++) expect((await send(t.base, { content: `Tas ${i}` })).status).toBe(303)
  })
  it("codes that lapsed since the last alarm count at once; 30 days run from the last one", async () => {
    const t = await site("situslangsung")
    for (let i = 0; i < 3; i++) await send(t.base, { content: `Baju ${i}` })
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE minisite_drafts SET expires_at = 1"))
    expect((await send(t.base)).status).toBe(303)
    expect((await send(t.base, { content: "Tas" })).status).toBe(422)
    const day = 86_400_000, now = Date.now()
    await runInDurableObject(t.vault, (_i, s) => {
      const sql = s.storage.sql, left = () => sql.exec<{ missed: number }>("SELECT missed FROM booking_numbers").toArray()
      sql.exec("UPDATE minisite_drafts SET expires_at = ?", now + 28 * day)
      countMissed(sql, now + 29 * day)
      sql.exec("DELETE FROM minisite_drafts")
      countMissed(sql, now + 45 * day)
      expect(left()).toEqual([{ missed: 4 }])
      countMissed(sql, now + 60 * day)
      expect(left()).toEqual([])
    })
  })
  it("one network cannot use up the gerai's share, and a customer's own number is never cut back by somebody else", async () => {
    const t = await site("situsjaringan")
    const draft = (phone: string, content: string, ip: string) => t.vault.createMinisiteDraft(t.tenantId, { cod: false, senderName: "Ibu Siti", senderPhone: phone, senderStore: null, recipientName: "Rina", recipientPhone: "085799998821", recipientAreaId: DEST, recipientAreaLabel: "Tebet", recipientStreet: "Jl. Tebet Raya 1", content, weightGram: 1000, codGoodsIdr: 0 }, ip)
    for (let i = 0; i < BOOKING_LIMITS.newNumbersPerNetwork; i++) expect((await draft(`0812000000${10 + i}`, "Baju", "a")).ok).toBe(true)
    expect(JSON.stringify(await draft("081200000099", "Baju", "a"))).toContain("jaringan ini")
    expect((await draft("081200000099", "Baju", "b")).ok).toBe(true)
    // A sender the gerai has shipped for, whose number someone else let lapse.
    await readyInv(t)
    const phone = await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE shipments SET dispatch_state = 'issued'")
      return s.storage.sql.exec<{ p: string }>("SELECT c.true_phone AS p FROM shipments s JOIN sender_contacts c ON c.id = s.sender_contact_id LIMIT 1").one().p
    })
    expect((await draft(phone, "Satu", "a")).ok).toBe(true)
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("INSERT INTO booking_numbers (phone_hash, id, last4, missed, missed_since, updated_at) SELECT phone_hash, 'x', '0000', 9, ?1, ?1 FROM minisite_drafts WHERE sender_phone = ?2", Date.now(), phone))
    expect((await draft(phone, "Dua", "a")).ok).toBe(true)
  })
  it("the page tells browsers not to show it inside another site", async () => {
    const t = await site("situsbingkai")
    const r = await get(`${t.base}/`)
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
    expect(r.headers.get("x-content-type-options")).toBe("nosniff")
  })
  it("Tandai Spam removes the open codes of the number and blocks it until the owner lifts it", async () => {
    const t = await site("situsspam")
    const slug = (await send(t.base)).headers.get("location")!.split("/").pop()!
    await send(t.base, { content: "Tas" })
    expect((await post(`/minisite-drafts/${slug}/spam`, t.cookie, {})).status).toBe(200)
    expect((await post(`/minisite-drafts/${slug}/spam`, t.cookie, {})).status).toBe(404)
    expect(await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("SELECT 1 FROM minisite_drafts").toArray().length)).toBe(0)
    expect((await send(t.base)).status).toBe(422)
    const v = await data<{ blocked: Array<{ id: string; phone: string }> }>(await appGet("/settings/situs", t.cookie))
    expect(v.blocked.map((b) => b.phone)).toEqual(["08••••••7890"])
    expect((await post("/settings/situs/unblock", t.cookie, { id: v.blocked[0]!.id })).status).toBe(200)
    expect((await send(t.base)).status).toBe(303)
  })
  it("a gerai that set nothing takes no online bookings, on the site or over MCP", async () => {
    const t = await site("situsbawaan")
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("DELETE FROM situs_settings"))
    expect((await data<{ situs: { booking: boolean } }>(await appGet("/settings/situs", t.cookie))).situs.booking).toBe(false)
    expect((await send(t.base)).status).toBe(403)
    const r = await t.vault.createMinisiteDraft(t.tenantId, { cod: false, senderName: "Ibu Siti", senderPhone: "081234567890", senderStore: null, recipientName: "Rina", recipientPhone: "085799998821", recipientAreaId: DEST, recipientAreaLabel: "Tebet", recipientStreet: "Jl. Tebet Raya 1", content: "Baju", weightGram: 1000, codGoodsIdr: 0 }, "a")
    expect(JSON.stringify(r)).toContain("menerima paket langsung di loket")
    // The page that says so stays out of search engines and out of the sitemap.
    for (const p of ["/kirim", "/kirim/isi"]) expect(await (await exports.default.fetch(`${t.base}${p}`)).text(), p).toContain('<meta name="robots" content="noindex">')
    const map = await (await exports.default.fetch(`${t.base}/sitemap.xml`)).text()
    expect([map.includes("/ongkir</loc>"), map.includes("/kirim</loc>")]).toEqual([true, false])
  })
  it("a claimed code is not spam; bookings can be switched off", async () => {
    const t = await site("situstutup")
    const slug = (await send(t.base)).headers.get("location")!.split("/").pop()!
    await post(`/minisite-drafts/${slug}/claim`, t.cookie, {})
    expect((await post(`/minisite-drafts/${slug}/spam`, t.cookie, {})).status).toBe(409)
    expect((await post("/settings/situs", t.cookie, { booking: false })).status).toBe(200)
    expect(await (await send(t.base, { content: "Tas" })).text()).toContain("menerima paket langsung di loket")
  })
})
