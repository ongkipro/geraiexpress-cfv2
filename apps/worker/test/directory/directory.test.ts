// TASK-896 / TASK-911 (DEC-416): `geraimitra.com` shows every connected gerai whose owner did not switch it off, on a simplified Natural Earth
// map of Indonesia, follows every change by itself, is neither linked nor indexed while empty, and `geraiexpress.com/gerai-terdekat`
// redirects permanently (301) to it.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { kecamatanPoint } from "../../src/couriers/kecamatan"
import { beforeEach, describe, expect, it } from "vitest"
import { syncAllDirectory, syncDirectory } from "../../src/directory"
import { handleDirectory } from "../../src/directory/page"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { handleBrand } from "../../src/brand"
import { resetMock } from "../../src/mengantar/mock"
import { checkoutGerai as connectedGerai, post } from "../dispatch/helpers"
import { appPost, application, appUser } from "../onboarding/helpers"

const BRAND_HOST = "geraiexpress.localhost"
const DIR_HOST = "geraimitra.localhost"
const liveBrand = (path: string) => handleBrand(new Request(`http://${BRAND_HOST}${path}`), { ...env, GX_ENV: "production" } as unknown as Env, BRAND_HOST)
const liveDir = (path = "/", host = DIR_HOST, gxEnv = "production", headers: Record<string, string> = {}) =>
  handleDirectory(new Request(`http://${host}${path}`, { headers }), { ...env, GX_ENV: gxEnv } as unknown as Env, host)
const page = async () => (await liveDir("/")).text()
const row = (id: string) => env.DB.prepare("SELECT listed, name, street, district, city, latitude FROM gerai_directory WHERE tenant_id = ?").bind(id).first()
/** A connected gerai as the control plane records it. */
async function checkoutGerai(slug: string) {
  const t = await connectedGerai(slug)
  await env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', ?1, 1) ON CONFLICT(tenant_id) DO UPDATE SET onboarding_state = 'connected'").bind(t.tenantId).run()
  return t
}
const PROFILE = { name: "Gerai Melati", whatsapp: "081234567890", street: "Jl. Melati No. 2", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat, Tebet, Jakarta Selatan", latitude: -6.2383, longitude: 106.8467 }

beforeEach(async () => {
  resetMock()
  await env.DB.prepare("DELETE FROM gerai_directory").run()
})

describe("Gerai Terdekat on geraimitra.com (TASK-911, DEC-404)", () => {
  it("empty: shows map + honest line, no sign-up button, noindex, out of both sitemaps, and unlinked from brand", async () => {
    const r = await liveDir("/")
    expect([r.status, r.headers.get("x-robots-tag"), r.headers.get("set-cookie")]).toEqual([200, "noindex", null])
    const h = await r.text()
    expect(h).toContain('<meta name="robots" content="noindex">')
    expect(h).toContain("Belum ada gerai yang tampil di halaman ini.")
    expect(h).toContain('class="id-map"')
    expect(h).not.toContain('class="mpin')
    expect(h).not.toContain("daftar-akun")
    // Without its own areas the map lay over the title on tablets and on phones held sideways (seen live 2027-01-02).
    expect(h.match(/\.stage\.empty-stage\{[^}]*grid-template-areas/g)).toHaveLength(3)
    expect(await (await liveDir("/sitemap.xml")).text()).not.toContain(`<loc>https://${DIR_HOST}/</loc>`)
    expect(await (await liveBrand("/")).text()).not.toContain(DIR_HOST)
    expect(await (await liveBrand("/sitemap.xml")).text()).not.toContain("/gerai-terdekat")
  })

  it("geraiexpress.com/gerai-terdekat 301-redirects to geraimitra.com and www.geraimitra.com 301-redirects to apex", async () => {
    const moved = await liveBrand("/gerai-terdekat")
    expect([moved.status, moved.headers.get("location")]).toEqual([301, `https://${DIR_HOST}/`])
    const movedLocal = await exports.default.fetch(`http://${BRAND_HOST}:8787/gerai-terdekat`, { redirect: "manual" })
    expect([movedLocal.status, movedLocal.headers.get("location")]).toEqual([301, `http://${DIR_HOST}:8787/`])
    const wwwProd = await liveDir("/?utm=1", `www.${DIR_HOST}`, "production")
    expect([wwwProd.status, wwwProd.headers.get("location")]).toEqual([301, `https://${DIR_HOST}/?utm=1`])
    const wwwLocal = await exports.default.fetch(`http://www.${DIR_HOST}:8787/`, { redirect: "manual" })
    expect([wwwLocal.status, wwwLocal.headers.get("location")]).toEqual([301, `http://${DIR_HOST}:8787/`])
  })

  it("staging preview uses staging-stg.<tenantZone> with noindex and staging /gerai-terdekat points there", async () => {
    const moved = await handleBrand(new Request("https://staging.geraiexpress.com/gerai-terdekat"), { ...env, GX_ENV: "staging", PLATFORM_APEX: "geraiexpress.com", TENANT_ZONE: "geraimitra.com" } as unknown as Env, "staging.geraiexpress.com")
    expect([moved.status, moved.headers.get("location")]).toEqual([301, "https://staging-stg.geraimitra.com/"])
    const stg = await handleDirectory(new Request("https://staging-stg.geraimitra.com/"), { ...env, GX_ENV: "staging", PLATFORM_APEX: "geraiexpress.com", TENANT_ZONE: "geraimitra.com" } as unknown as Env, "staging-stg.geraimitra.com")
    expect([stg.status, stg.headers.get("x-robots-tag")]).toEqual([200, "noindex"])
    expect(await stg.text()).toContain('<meta name="robots" content="noindex">')
  })

  it("the switch decides; SEO metadata, strict CSP, zero cookies, sitemap, brand links, rename and opt-out follow", async () => {
    const t = await checkoutGerai("dekatsatu")
    expect((await post("/settings/profile", t.cookie, PROFILE)).status).toBe(200)
    // Nobody switched anything on: an address is enough (DEC-416).
    expect(await row(t.tenantId)).toMatchObject({ listed: 1, name: "Gerai Melati", district: "Tebet", city: "Jakarta Selatan" })
    const r = await liveDir("/", DIR_HOST, "production", { cookie: "dev_ge_app=whatever" })
    expect([r.status, r.headers.get("x-robots-tag"), r.headers.get("set-cookie")]).toEqual([200, null, null])
    const csp = r.headers.get("content-security-policy") ?? ""
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toMatch(/script-src 'self' 'sha256-/)
    expect(csp).not.toContain("'unsafe-inline'; style-src")
    const h = await r.text()
    expect(h).toContain("Gerai Melati")
    expect(h).toContain("Tebet, Jakarta Selatan")
    expect(h).toContain("Jl. Melati No. 2")
    expect(h).toMatch(/href="https:\/\/dekatsatu\.[^"]+\/"/)
    expect(h).not.toContain("081234567890")
    expect(h).toContain(`<link rel="canonical" href="https://${DIR_HOST}/">`)
    expect(h).toContain(`<meta property="og:image" content="https://${DIR_HOST}/og/geraimitra.webp">`)
    expect(h).toContain(`<meta property="og:image" content="https://${DIR_HOST}/og/geraimitra.jpg">`)
    expect(h).toContain("Gerai Terdekat dari Saya")
    expect(h).not.toContain("daftar-akun")
    const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(h)![1]!) as { "@graph": Array<{ "@type": string; mainEntity?: { numberOfItems: number } }> }
    expect(ld["@graph"].find((g) => g["@type"] === "CollectionPage")?.mainEntity?.numberOfItems).toBe(1)
    const t2 = /<title>([^<]+)<\/title>/.exec(h)![1]!
    const d = /<meta name="description" content="([^"]+)">/.exec(h)![1]!
    expect([t2.length >= 55 && t2.length <= 70, d.length >= 120 && d.length <= 155, d.endsWith("."), h.match(/<h1[\s>]/g)?.length]).toEqual([true, true, true, 1])
    // Brand site links to geraimitra.com now, and keeps /gerai-terdekat out of brand sitemap.
    expect(await (await liveBrand("/")).text()).toContain(`<a href="https://${DIR_HOST}/">Gerai Terdekat</a>`)
    expect(await (await liveBrand("/sitemap.xml")).text()).not.toContain("/gerai-terdekat")
    // Directory sitemap lists its canonical home; robots points to it.
    expect(await (await liveDir("/sitemap.xml")).text()).toContain(`<loc>https://${DIR_HOST}/</loc>`)
    expect(await (await liveDir("/robots.txt")).text()).toBe(`User-agent: *\nAllow: /\nSitemap: https://${DIR_HOST}/sitemap.xml\n`)
    // OG images and favicon are served from the directory host allowlist, nothing else.
    for (const asset of ["/og/geraimitra.webp", "/og/geraimitra.jpg", "/favicon.svg", "/logo-192.png"]) {
      const a = await exports.default.fetch(`http://${DIR_HOST}:8787${asset}`)
      expect(a.status, asset).toBe(200)
      expect(a.headers.get("set-cookie"), asset).toBeNull()
      await a.body?.cancel()
    }
    for (const blocked of ["/index.html", "/tokoh.js", "/cetak.js", "/couriers/jne.svg", "/app/logo.svg", "/tidak-ada"]) {
      const b = await exports.default.fetch(`http://${DIR_HOST}:8787${blocked}`)
      expect(b.status, blocked).toBe(404)
      await b.body?.cancel()
    }

    expect((await post("/settings/profile", t.cookie, { ...PROFILE, name: "Mawar & Anak", street: "Jl. Mawar No. 9" })).status).toBe(200)
    const renamed = await page()
    expect(renamed).toContain("Jl. Mawar No. 9")
    expect(renamed).toContain("<strong>Mawar &amp; Anak</strong>")
    expect(renamed).not.toContain("Gerai Melati")

    await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = ?").bind(t.tenantId).run()
    expect(await page()).not.toContain("Jl. Mawar No. 9")
    await env.DB.prepare("UPDATE tenants SET status = 'active' WHERE id = ?").bind(t.tenantId).run()

    await post("/settings/situs", t.cookie, { listed: false })
    expect(await row(t.tenantId)).toEqual({ listed: 0, name: null, street: null, district: null, city: null, latitude: null })
  })

  it("a gerai without its own point stands in the middle of its kecamatan, as an estimate; an unknown kecamatan has none", async () => {
    const near = (d: string, c: string, lat: number, lng: number) => {
      const p = kecamatanPoint(d, c)
      expect(p, `${d}, ${c}`).not.toBeNull()
      expect(Math.abs(p!.latitude - lat) + Math.abs(p!.longitude - lng), `${d}, ${c}`).toBeLessThan(0.1)
    }
    near("GUBENG", "SURABAYA", -7.28, 112.76)
    near("TANAH ABANG", "JAKARTA PUSAT", -6.21, 106.81)
    near("BLORA KOTA", "BLORA", -6.96, 111.43)
    near("KEDUNGKANDANG", "MALANG", -7.99, 112.66)
    near("Coblong", "Kota Bandung", -6.89, 107.61)
    expect([kecamatanPoint("TIDAK ADA", "SURABAYA"), kecamatanPoint("GUBENG", "MEDAN"), kecamatanPoint("KOTA", "")]).toEqual([null, null, null])

    const t = await checkoutGerai("dekatkira")
    await post("/settings/profile", t.cookie, PROFILE)
    await env.DB.prepare("UPDATE gerai_directory SET latitude = NULL, longitude = NULL WHERE tenant_id = ?").bind(t.tenantId).run()
    const h = await page()
    expect(h).toMatch(/data-pos="[^"]+" data-kira/)
    expect(h).toMatch(/class="mpin[ "]/)
    expect(h).not.toContain("GeoCoordinates")
  })

  it("TASK-923: a release fills the list at its last batch; a dry run does not", async () => {
    const t = await checkoutGerai("dekatrilis")
    await post("/settings/profile", t.cookie, PROFILE)
    await env.DB.prepare("DELETE FROM gerai_directory").run()
    const release = async (body: object) =>
      (await exports.default.fetch("http://owner.geraiexpress.localhost:8787/internal/ops/do-migrate", { method: "POST", headers: { authorization: "Bearer test-ops-token", "content-type": "application/json" }, body: JSON.stringify({ batch: 100, ...body }) })).json<{ data: { listed?: number } }>()
    expect((await release({ dryRun: true })).data.listed).toBeUndefined()
    expect(await row(t.tenantId)).toBeNull()
    expect((await release({})).data.listed).toBeGreaterThanOrEqual(1)
    expect(await row(t.tenantId)).toMatchObject({ listed: 1 })
  })

  it("TASK-922: /mitra lists the gerai by kota without a map or a phone number; empty it is neither linked nor indexed", async () => {
    const empty = await liveBrand("/mitra")
    expect([empty.status, empty.headers.get("x-robots-tag")]).toEqual([200, "noindex"])
    expect(await (await liveBrand("/sitemap.xml")).text()).not.toContain("/mitra<")
    for (const p of ["/", "/fitur"]) expect(await (await liveBrand(p)).text(), p).not.toContain('"/mitra"')

    const t = await checkoutGerai("dekatdaftar")
    await post("/settings/profile", t.cookie, PROFILE)
    const r = await liveBrand("/mitra")
    const h = await r.text()
    expect(r.headers.get("x-robots-tag")).toBeNull()
    expect(h).toContain('<meta name="robots" content="max-image-preview:large">')
    const name = /<ul class="mitra-l"><li><img [^>]+><h3><a href="(https?:[^"]+)">([^<]+)<\/a><\/h3><p>([^<,]+)<\/p>/.exec(h)!
    expect(name[1]).toContain("dekatdaftar.")
    const { city } = (await row(t.tenantId)) as { city: string }
    expect(h).toContain(`<h2 id="kota-0">${city} <span>1 gerai</span></h2>`)
    expect(h).toContain('"@type":"ItemList"')
    expect(h).toMatch(/"@type":"CollectionPage"[^}]*"mainEntity":\{"@id":"[^"]+\/mitra#daftar"\}/)
    expect(await page()).toMatch(/<a href="[^"]+\/mitra">Daftar Gerai<\/a>/)
    // "Kota Surabaya" stands at the S, not at the K; the home shows one gerai per kota.
    const add = (id: string, city: string) => env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES (?1, ?1, ?1, 'active', 1, 1)").bind(id),
      env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', ?1, 1)").bind(id),
      env.DB.prepare("INSERT INTO gerai_directory (tenant_id, listed, name, street, district, city, updated_at) VALUES (?1, 1, ?1, 'Jl. Contoh 1', 'Contoh', ?2, 1)").bind(id, city),
    ])
    for (const [id, c] of [["urut-a", "Kota Surabaya"], ["urut-e", "Blora"], ["urut-c", "Blora"], ["urut-d", "Sidoarjo"]] as const) await add(id, c)
    const order = [...(await (await liveBrand("/mitra")).text()).matchAll(/<h2 id="kota-\d+">([^<]+) <span>/g)].map((m) => m[1]!).filter((c) => c !== city)
    expect(order).toEqual(["Blora", "Sidoarjo", "Kota Surabaya"])
    const front = await (await liveBrand("/")).text()
    expect(front).toContain("urut-c")
    expect(front).not.toContain("urut-e")
    expect(front.slice(front.indexOf('class="mitra-l"'), front.indexOf("Lihat semua 5 gerai mitra")).match(/<li>/g)).toHaveLength(3)
    expect(h).not.toContain("mpin")
    expect(h.slice(h.indexOf('class="mitra-l"'), h.indexOf('class="closing"'))).not.toMatch(/08\d\d|wa\.me|tel:/)
    expect(await (await liveBrand("/sitemap.xml")).text()).toContain("/mitra</loc>")
    const home = await (await liveBrand("/")).text()
    expect(home).toContain("Gerai Mitra Kami")
    expect(home.match(/href="\/mitra"/g)!.length).toBeGreaterThanOrEqual(3)
    expect((await liveBrand("/gerai-mitra")).headers.get("location")).toBe("/mitra")
  })

  it("TASK-925: a listed gerai shows its logo, or a drawn mark in the colour of its site; nobody else's can be asked for", async () => {
    const t = await checkoutGerai("dekatlogo")
    expect((await liveBrand("/logo-gerai/dekatlogo")).status).toBe(404)
    await post("/settings/profile", t.cookie, PROFILE)
    await post("/settings/situs", t.cookie, { color: "hijau" })
    for (const at of [liveBrand, liveDir]) {
      const r = await at("/logo-gerai/dekatlogo")
      expect([r.status, r.headers.get("content-type")]).toEqual([200, "image/svg+xml"])
      const svg = await r.text()
      expect(svg).toContain("#15703A")
      expect(svg).not.toContain("#0B4FE3")
      expect(await (await at(at === liveBrand ? "/mitra" : "/")).text()).toContain('src="/logo-gerai/dekatlogo"')
      for (const p of ["/logo-gerai/demo", "/logo-gerai/tidak-ada", "/logo-gerai/../x", "/logo-gerai/"]) expect((await at(p)).status, p).toBe(404)
    }
  })

  it("only a gerai with a working Mengantar account shows; a stored `false` that nobody chose does not hide it", async () => {
    const t = await checkoutGerai("dekatakun")
    await runInDurableObject(vaultFor(env, t.tenantId), (_i, s) => { s.storage.sql.exec("INSERT INTO situs_settings (id, tenant_id, config_json, updated_at) VALUES (1, ?, '{\"listed\":false,\"tagline\":\"Lama\"}', 1)", t.tenantId) })
    await post("/settings/profile", t.cookie, PROFILE)
    expect(await page()).toContain("Gerai Melati")
    const set = (sql: string) => env.DB.prepare(`UPDATE tenant_onboarding SET ${sql} WHERE tenant_id = ?`).bind(t.tenantId).run()
    for (const [off, on] of [["onboarding_state = 'registration_pending'", "onboarding_state = 'byok_connected'"], ["seller_kyc_status = 'rejected'", "seller_kyc_status = 'unverified'"], ["seller_active = 0", "seller_active = 1"]] as const) {
      await set(off)
      expect(await page(), off).not.toContain("Gerai Melati")
      await set(on)
      expect(await page(), on).toContain("Gerai Melati")
    }
  })

  it("stays well under 40,000 B gzip with 15 listed gerai across Indonesia", async () => {
    const sample = [
      ["Medan", "Medan Petisah", "Kota Medan", 3.5952, 98.6722],
      ["Palembang", "Ilir Timur I", "Kota Palembang", -2.9761, 104.7754],
      ["Tebet", "Tebet", "Jakarta Selatan", -6.2383, 106.8467],
      ["Bekasi", "Bekasi Selatan", "Kota Bekasi", -6.2615, 106.9896],
      ["Bandung", "Coblong", "Kota Bandung", -6.8848, 107.6136],
      ["Semarang", "Semarang Tengah", "Kota Semarang", -6.9898, 110.4229],
      ["Jogja", "Gondokusuman", "Kota Yogyakarta", -7.7829, 110.3895],
      ["Surabaya", "Gubeng", "Kota Surabaya", -7.2705, 112.7587],
      ["Sidoarjo", "Sukodono", "Sidoarjo", -7.3986, 112.6712],
      ["Denpasar", "Denpasar Selatan", "Kota Denpasar", -8.6705, 115.2126],
      ["Mataram", "Selaparang", "Kota Mataram", -8.5833, 116.1167],
      ["Pontianak", "Pontianak Kota", "Kota Pontianak", -0.0263, 109.3425],
      ["Balikpapan", "Balikpapan Selatan", "Kota Balikpapan", -1.2654, 116.8312],
      ["Makassar", "Panakkukang", "Kota Makassar", -5.1477, 119.4327],
      ["Jayapura", "Abepura", "Kota Jayapura", -2.6012, 140.6691],
    ] as const
    const now = Date.now()
    await env.DB.batch(
      sample.flatMap(([k, kec, kota, lat, lng], i) => [
        env.DB.prepare("INSERT OR REPLACE INTO tenants (id, slug, name, status, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?)").bind(`sz-${i}`, `sz${i}gerai`, `Gerai ${k}`, now, now),
        env.DB.prepare("INSERT OR REPLACE INTO tenant_onboarding (tenant_id, environment, onboarding_state, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', ?1, 1)").bind(`sz-${i}`),
        env.DB.prepare("INSERT OR REPLACE INTO gerai_directory (tenant_id, listed, name, street, district, city, latitude, longitude, updated_at) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)").bind(`sz-${i}`, `Gerai ${k}`, `Jl. Raya ${k} No. ${i + 1}`, kec, kota, lat, lng, now),
      ]),
    )
    const html = await page()
    const gz = await new Response(new Blob([html]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()
    expect(gz.byteLength).toBeLessThan(40_000)
    // Nearby gerai cluster into numbered pins while keeping all 15 in the HTML list.
    expect(html.match(/<li id="g-\d+"/g)?.length).toBe(15)
    expect(html).toContain('class="mpin cluster"')
    await env.DB.prepare("DELETE FROM gerai_directory WHERE tenant_id LIKE 'sz-%'").run()
    await env.DB.prepare("DELETE FROM tenant_onboarding WHERE tenant_id LIKE 'sz-%'").run()
    await env.DB.prepare("DELETE FROM tenants WHERE id LIKE 'sz-%'").run()
  })

  it("a form that does not name the switch never moves it; a copy that fails is said, not hidden", async () => {
    const t = await checkoutGerai("dekatenam")
    await post("/settings/profile", t.cookie, PROFILE)
    await post("/settings/situs", t.cookie, { listed: true })
    await post("/settings/situs", t.cookie, { tagline: "Dekat pasar" })
    expect(await row(t.tenantId)).toMatchObject({ listed: 1 })
    await env.DB.prepare("ALTER TABLE gerai_directory RENAME TO gerai_directory_x").run()
    const r = await post("/settings/situs", t.cookie, { listed: false })
    await env.DB.prepare("ALTER TABLE gerai_directory_x RENAME TO gerai_directory").run()
    expect([r.status, await r.text()]).toEqual([503, expect.stringContaining("belum ikut berubah")])
    await post("/settings/situs", t.cookie, { tagline: "Dekat stasiun" })
    expect(await row(t.tenantId)).toMatchObject({ listed: 0, name: null })
  })

  it("a late older answer changes nothing; the daily run repairs a copy that was missed", async () => {
    const t = await checkoutGerai("dekatdua")
    await post("/settings/profile", t.cookie, PROFILE)
    await post("/settings/situs", t.cookie, { listed: true })
    await env.DB.prepare("UPDATE gerai_directory SET name = 'Nama Lebih Baru', updated_at = ? WHERE tenant_id = ?").bind(Date.now() + 60_000, t.tenantId).run()
    await syncDirectory(env, t.tenantId)
    expect(await row(t.tenantId)).toMatchObject({ name: "Nama Lebih Baru" })
    // A run that finds nothing new leaves the day in the sitemaps alone; a change moves it.
    await env.DB.prepare("UPDATE gerai_directory SET name = 'Gerai Melati', updated_at = ? WHERE tenant_id = ?").bind(Date.parse("2026-05-01T20:00:00Z"), t.tenantId).run()
    await syncDirectory(env, t.tenantId)
    expect(await (await liveBrand("/sitemap.xml")).text()).toContain("/mitra</loc><lastmod>2026-05-02</lastmod>")
    expect(await (await liveDir("/sitemap.xml")).text()).toContain("/</loc><lastmod>2026-05-02</lastmod>")
    await env.DB.prepare("UPDATE gerai_directory SET name = 'Lama' WHERE tenant_id = ?").bind(t.tenantId).run()
    await syncDirectory(env, t.tenantId)
    expect(await (await liveDir("/sitemap.xml")).text()).not.toContain("2026-05-02")
    await env.DB.prepare("DELETE FROM gerai_directory").run()
    await syncAllDirectory(env)
    expect(await row(t.tenantId)).toMatchObject({ listed: 1, name: "Gerai Melati" })
  })

  it("an owner who chose nothing is told once that the gerai is on the map; one who chose is not", async () => {
    const quiet = await checkoutGerai("dekatundang")
    const on = await checkoutGerai("dekatsudah")
    for (const t of [quiet, on]) await post("/settings/profile", t.cookie, PROFILE)
    const off = await checkoutGerai("dekatmati")
    await post("/settings/situs", on.cookie, { listed: true })
    await post("/settings/situs", off.cookie, { listed: false })
    await post("/settings/profile", off.cookie, PROFILE)
    await env.DB.prepare("DELETE FROM gerai_directory").run()
    const notices = async (id: string) => {
      const r = await vaultFor(env, id).listNotifications(id, { userId: "u", role: "gerai_admin" }, 200)
      return r.ok ? r.value.items.filter((n) => n.title.includes("geraimitra.com")).map((n) => n.link) : null
    }
    await syncAllDirectory(env)
    await syncAllDirectory(env)
    expect(await notices(quiet.tenantId)).toEqual(["/pengaturan/mini-site"])
    expect(await notices(off.tenantId)).toEqual([])
    expect([await row(quiet.tenantId), await row(off.tenantId)]).toMatchObject([{ listed: 1 }, { listed: 0, name: null }])
  })

  it("registration: on the map by itself, unless the tick was taken away", async () => {
    for (const [slug, tick] of [["dekattiga", true], ["dekatempat", undefined], ["dekatlima", false]] as const) {
      const u = await appUser(`${slug}@contoh.test`)
      const r = await appPost("/onboarding/application", u.cookie, { ...application(slug, `${slug}@contoh.test`), showInDirectory: tick })
      expect(r.status, slug).toBe(201)
    }
    const h = await page()
    expect(h).toMatch(/https:\/\/dekattiga\./)
    expect(h).toContain("Kota Bandung")
    expect(h).toMatch(/https:\/\/dekatempat\./)
    expect(h).not.toMatch(/https:\/\/dekatlima\./)
  })

  it("the demo gerai never appears", async () => {
    const { DEMO_TENANT_ID } = await import("../../src/demo/constants")
    await env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES (?1, 'contohdemo', 'Gerai Demo', 'active', 1, 1) ON CONFLICT DO NOTHING").bind(DEMO_TENANT_ID).run()
    await env.DB.prepare("INSERT INTO gerai_directory (tenant_id, listed, name, street, district, city, updated_at) VALUES (?, 1, 'Gerai Demo', 'Jl. Demo', 'Coblong', 'Kota Bandung', 1)").bind(DEMO_TENANT_ID).run()
    expect(await page()).not.toContain("Jl. Demo")
  })

  it("GET/HEAD only and foreign API families stay 404 on geraimitra.com", async () => {
    expect((await exports.default.fetch(`http://${DIR_HOST}:8787/`, { method: "POST" })).status).toBe(404)
    expect((await exports.default.fetch(`http://${BRAND_HOST}:8787/gerai-terdekat`, { method: "POST" })).status).toBe(404)
    for (const p of ["/api/app/workspace", "/api/owner/overview", "/mcp", "/webhooks/mengantar/x", "/internal/ops/do-migrate"]) {
      expect((await exports.default.fetch(`http://${DIR_HOST}:8787${p}`)).status, p).toBe(404)
    }
  })
})
