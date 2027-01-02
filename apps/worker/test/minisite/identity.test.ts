// DEC-247 §2.2 / §2.4 mini-site: the outlet's own identity (logo via `/logo` scoped to the host's tenant and purpose
// `logo`, initials favicon and monogram, never the platform mark), `Buka Peta`, the enabled-courier strip with
// same-origin courier logos, Reguler/Kargo + P×L×T quote, the COD field toggle, WhatsApp only outside the header (Lokasi card + phone menu, DEC-247B), the footer attribution rule,
// Indonesian constraint validation, < 35 KB pages and no cookies anywhere.
import { whatsappMark } from "../../src/brand/icons"
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { mockCargoMinKg, resetMock } from "../../src/mengantar/mock"
import { COURIER_LOGO_SPEC, DEFAULT_SITUS, SITUS_COLORS, situsTheme, type Situs, type SitusColor } from "@gx/domain/situs"
import { COD_SCRIPT, favicon, LOKET_SCRIPT, MENU_SCRIPT, ONGKIR_SCRIPT, page, servicesSection, shopfrontSvg, SPRITE, turnstile, TURNSTILE_SCRIPT, VALIDATION_SCRIPT, type Outlet } from "../../src/minisite/html"
import { notFoundHtml } from "../../src/http/pages"
import { checkoutGerai, openBooking, DEST, ORIGIN, post } from "../dispatch/helpers"
import { APP } from "../webhooks/helpers"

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
let ipN = 0
const ip = () => `203.0.113.${(ipN++ % 200) + 1}`
const get = (url: string, method = "GET") => exports.default.fetch(url, { method, headers: { "cf-connecting-ip": ip() } })
const postForm = (url: string, body: Record<string, string>) => exports.default.fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": ip() }, body: new URLSearchParams(body), redirect: "manual" })

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
async function upload(cookie: string, purpose: "logo" | "qris") {
  const r = await exports.default.fetch(`${APP}/api/app/media?purpose=${purpose}`, { method: "POST", headers: { origin: APP, cookie, "content-type": "application/octet-stream" }, body: PNG })
  expect(r.status).toBe(201)
  return ((await r.json()) as { data: { id: string } }).data.id
}
const PROFILE = { name: "Gerai Berkah Jaya", areaId: ORIGIN, areaLabel: "DAGO, COBLONG, KOTA BANDUNG", street: "Jl. Merdeka No. 45", whatsapp: "081234560045", openingHours: "08.00–21.00" }
const setOutlet = (t: Awaited<ReturnType<typeof site>>, sql: string, ...args: unknown[]) => runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec(sql, ...args))
const size = (s: string) => new TextEncoder().encode(s).byteLength

/** The stand-in, never an upload. */
const drawn = async (url: string) => {
  const r = await get(url)
  return r.status === 200 && r.headers.get("content-type") === "image/svg+xml" && (await r.text()).startsWith("<svg ")
}

describe("mini-site identity (DEC-247)", () => {
  it("/logo serves only this host's tenant logo-purpose image; otherwise 404 and a monogram; never cookies", async () => {
    const a = await site("msidlogo")
    const b = await site("msidlain")
    const logoId = await upload(a.cookie, "logo")
    expect((await post("/settings/profile", a.cookie, { ...PROFILE, logoMediaId: logoId })).status).toBe(200)
    const res = await get(`${a.base}/logo`)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("image/png")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG)
    const home = await (await get(`${a.base}/`)).text()
    expect(home).toContain(`<img class="mark" src="/logo?v=${logoId.slice(0, 8)}" alt="Logo Gerai Berkah Jaya"`)
    expect(home).toContain(`<link rel="icon" href="/favicon.ico?v=${logoId.slice(0, 8)}"><link rel="apple-touch-icon" href="/logo?v=${logoId.slice(0, 8)}">`)
    expect(home).not.toContain(logoId)
    // Auto-favicon: `/favicon.ico` serves the uploaded 1:1 logo for this gerai (and a PNG shop in its colour for a gerai without logo).
    const fav = await get(`${a.base}/favicon.ico`)
    expect(fav.status).toBe(200)
    expect(fav.headers.get("content-type")).toBe("image/png")
    expect(new Uint8Array(await fav.arrayBuffer())).toEqual(PNG)
    const bFav = await get(`${b.base}/favicon.ico`)
    expect(bFav.status).toBe(200)
    expect(bFav.headers.get("content-type")).toBe("image/png")
    // Dedicated `/settings/logo` endpoint + workspace brand `logoUrl` + 2 MB cap enforcement.
    const logoGet = await exports.default.fetch(`${APP}/api/app/settings/logo`, { headers: { origin: APP, cookie: a.cookie } })
    expect(logoGet.status).toBe(200)
    expect(((await logoGet.json()) as { data: { hasLogo: boolean; url: string | null } }).data).toMatchObject({ hasLogo: true, url: expect.stringContaining("/api/app/media/") })
    const ws = await exports.default.fetch(`${APP}/api/app/workspace`, { headers: { origin: APP, cookie: a.cookie } })
    expect(ws.status).toBe(200)
    expect(((await ws.json()) as { data: { tenant: { logoUrl: string | null } } }).data.tenant.logoUrl).toContain("/api/app/media/")
    const tooBig = await exports.default.fetch(`${APP}/api/app/media?purpose=logo`, { method: "POST", headers: { origin: APP, cookie: a.cookie, "content-type": "image/png" }, body: new Uint8Array(2 * 1024 * 1024 + 1) })
    expect(tooBig.status).toBe(413)
    // Saving Profil Gerai without `logoMediaId` preserves the uploaded logo (regression guard).
    expect((await post("/settings/profile", a.cookie, { ...PROFILE, openingHours: "09.00–20.00" })).status).toBe(200)
    expect((await get(`${a.base}/logo`)).status).toBe(200)

    // Another gerai: no logo → the drawn mark (TASK-925); pointing its outlet at gerai A's media id still gives the mark (not in its object).
    expect(await drawn(`${b.base}/logo`)).toBe(true)
    await setOutlet(b, "UPDATE tenant_outlets SET logo_media_id = ? WHERE is_default = 1", logoId)
    expect(await drawn(`${b.base}/logo`)).toBe(true)
    expect(await drawn(`${b.base}/logo?id=${logoId}`)).toBe(true)
    const bHome = await (await get(`${b.base}/`)).text()
    expect(bHome).toContain('<img class="mark" src="/logo?v=bawaan-biru" alt="" width="42" height="42">')
    expect(bHome).not.toContain(logoId.slice(0, 8))

    // A QRIS (or any non-logo purpose) set as the logo id is never served publicly.
    const qrisId = await upload(a.cookie, "qris")
    await setOutlet(a, "UPDATE tenant_outlets SET logo_media_id = ? WHERE is_default = 1", qrisId)
    expect(await drawn(`${a.base}/logo`)).toBe(true)
    expect(await (await get(`${a.base}/`)).text()).toContain('<img class="mark" src="/logo?v=bawaan-biru" alt="" width="42" height="42">')
    expect((await get(`${a.base}/logo`, "POST")).status).toBe(404)

    // Sol R1 P2: a logo-purpose row owned by another tenant (present in this object) is never published by the shell.
    const ownId = await upload(a.cookie, "logo")
    await setOutlet(a, "UPDATE tenant_outlets SET logo_media_id = ? WHERE is_default = 1", ownId)
    expect(await (await get(`${a.base}/`)).text()).toContain(`/logo?v=${ownId.slice(0, 8)}`)
    await setOutlet(a, "UPDATE media_objects SET tenant_id = ? WHERE id = ?", b.tenantId, ownId)
    const foreign = await (await get(`${a.base}/`)).text()
    expect(foreign).not.toContain(ownId.slice(0, 8))
    expect(foreign).toContain('<img class="mark" src="/logo?v=bawaan-biru" alt="" width="42" height="42">')
    expect(await drawn(`${a.base}/logo`)).toBe(true)
  })

  it("Sol R1 P1: a name starting with a supplementary-plane letter renders (initials by code point, valid favicon)", async () => {
    const t = await site("msidkanji")
    expect((await post("/settings/profile", t.cookie, { ...PROFILE, name: "𠮷野家 Berkah" })).status).toBe(200)
    const r = await get(`${t.base}/`)
    expect(r.status).toBe(200)
    const h = await r.text()
    expect(h).toContain('<img class="mark" src="/logo?v=bawaan-biru" alt="" width="42" height="42">')
    expect(h).toContain(`href="${favicon("𠮷野家 Berkah").replace(/&/g, "&amp;")}"`)
    expect(decodeURIComponent(favicon("𠮷野家 Berkah"))).toContain(">𠮷</text>")
    for (const p of ["/kirim", "/lacak"]) expect((await get(`${t.base}${p}`)).status, p).toBe(200)
  })

  it("only production may be indexed; staging and local copies say noindex on every page", async () => {
    const t = await site("msidrobot")
    const { handleMinisite } = await import("../../src/minisite")
    const host = "msidrobot.geraimitra.localhost"
    const robots = async (gxEnv: string, path: string, tenantSlug = "msidrobot") => (await handleMinisite(new Request(`http://${host}${path}`, { headers: { "cf-connecting-ip": "192.0.2.9" } }), { ...env, GX_ENV: gxEnv } as unknown as Env, { tenantId: t.tenantId, tenantSlug, host })).headers.get("x-robots-tag")
    for (const p of ["/", "/kirim"]) expect([await robots("production", p), await robots("staging", p), await robots("local", p)], p).toEqual(["all", "noindex", "noindex"])
    expect(await robots("production", "/lacak?q=2345678")).toBe("noindex")
    for (const p of ["/", "/ongkir", "/sitemap.xml"]) expect(await robots("production", p, "demo"), `demo ${p}`).toBe("noindex")
    expect(await robots("production", "/lacak"), "a 200 page whose meta says noindex").toBe("noindex")
  })

  it("link preview and LocalBusiness carry this gerai's own shown data, only on the indexable pages", async () => {
    const t = await site("msidbagi")
    const ld = (h: string) => [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!) as Record<string, unknown>)
    const page = async (p: string) => (await get(`${t.base}${p}`)).text()
    const origin = "https://msidbagi.geraimitra.localhost"
    const logoId = await upload(t.cookie, "logo")
    expect((await post("/settings/profile", t.cookie, { ...PROFILE, logoMediaId: logoId, latitude: "-6.9456", longitude: "107.5703" })).status).toBe(200)
    const home = await page("/")
    const img = `${origin}/logo?v=${logoId.slice(0, 8)}`
    expect(home).toContain('<meta name="description" content="Gerai Berkah Jaya melayani kirim paket di Coblong, Kota Bandung lewat JNE, SiCepat, SAP Express dan 6 ekspedisi lain. Bisa COD dan Kargo.">')
    expect(home).toContain(`<meta property="og:url" content="${origin}/"><meta property="og:site_name" content="Gerai Berkah Jaya"><meta property="og:image" content="${origin}/bagikan/gerai.png?v=`)
    expect(ld(home)).toEqual([
      {
        "@context": "https://schema.org", "@type": "LocalBusiness", "@id": `${origin}/#gerai`, name: "Gerai Berkah Jaya", url: `${origin}/`, image: img, logo: img, telephone: "+6281234560045",
        address: { "@type": "PostalAddress", streetAddress: "Jl. Merdeka No. 45, Dago, Coblong", addressLocality: "Kota Bandung", addressCountry: "ID" }, hasMap: "https://www.google.com/maps/search/?api=1&query=-6.9456,107.5703", geo: { "@type": "GeoCoordinates", latitude: -6.9456, longitude: 107.5703 },
      },
      { "@context": "https://schema.org", "@type": "WebSite", "@id": `${origin}/#situs`, name: "Gerai Berkah Jaya", url: `${origin}/`, inLanguage: "id", publisher: { "@id": `${origin}/#gerai` } },
    ])
    expect(home).toContain('<meta name="robots" content="max-image-preview:large">')
    expect(home).toContain("<title>Gerai Berkah Jaya - Jasa Kirim Paket di Coblong, Kota Bandung</title>")
    const ongkir = await page("/ongkir")
    expect(ongkir).toContain("<title>Cek Ongkir Pengiriman dari Coblong, Kota Bandung - Gerai Berkah Jaya</title>")
    expect(ongkir).toContain('<meta name="description" content="Cek ongkir pengiriman dari Coblong, Kota Bandung di Gerai Berkah Jaya: JNE, SiCepat')
    // The site's name belongs to its front page only.
    expect(ongkir).not.toContain('"@type":"WebSite"')
    // No breadcrumb data: the page shows none (TASK-910). The whole page, with its couriers and form, stays in budget.
    expect(ld(ongkir)).toHaveLength(1)
    expect(size(ongkir)).toBeLessThan(33_000)
    const kirim = await page("/kirim")
    expect(kirim).toContain("Siapkan data paket sebelum ke Gerai Berkah Jaya, Coblong, Kota Bandung.")
    expect(kirim).toContain(`<meta property="og:url" content="${origin}/kirim">`)
    expect(size(home)).toBeLessThan(34_500)
    // A page that says noindex must stay open to crawlers, or they never read it.
    const closed = [...(await page("/robots.txt")).matchAll(/^Disallow: (.+)$/gm)].map((m) => m[1]!)
    for (const p of ["/", "/ongkir", "/lacak", "/lacak?q=2345678", "/kirim/2345678", "/kirim/isi"]) expect(closed.filter((x) => p.startsWith(x)), p).toEqual([])
    // Tracking pages and the answer to an unknown code never carry it.
    for (const p of ["/lacak?q=2345678", "/kirim/2345678", "/kirim/isi"]) expect(await page(p), p).not.toMatch(/ld\+json|og:(url|site_name|image)/)
    // The empty Cek Resi page shows a picture when shared, and still no data for search engines (TASK-910).
    const lacak = await page("/lacak")
    expect(lacak).toContain('<meta property="og:image" content=')
    expect(lacak).not.toContain("ld+json")
    // Nothing the gerai left empty is made up, and the platform's picture is never used.
    await setOutlet(t, "UPDATE tenant_outlets SET whatsapp = NULL, logo_media_id = NULL, latitude = NULL, longitude = NULL, street_address = NULL, subdistrict_name = NULL WHERE is_default = 1")
    const bare = await page("/")
    expect(ld(bare)).toEqual([{ "@context": "https://schema.org", "@type": "LocalBusiness", "@id": `${origin}/#gerai`, name: "Gerai Berkah Jaya", url: `${origin}/` }, expect.objectContaining({ "@type": "WebSite", name: "Gerai Berkah Jaya" })])
    // Without a photo: a card with this gerai's own name, place and colour; a change gives it a new address.
    const card = (h: string) => /og:image" content="https:\/\/[^/]+(\/bagikan\/gerai\.png\?v=\w+)"/.exec(h)![1]!
    expect(card(bare)).not.toBe(card(home))
    const drawn = await get(`${t.base}${card(bare)}`)
    expect([drawn.status, drawn.headers.get("content-type")]).toEqual([200, "image/png"])
    const png = new Uint8Array(await drawn.arrayBuffer()), at = new DataView(png.buffer)
    expect([String.fromCharCode(...png.slice(1, 4)), at.getUint32(16), at.getUint32(20)]).toEqual(["PNG", 1200, 630])
    expect(png.length).toBeLessThan(300 * 1024)
    // A letter we cannot draw: the fixed picture in the gerai's colour.
    await setOutlet(t, "UPDATE tenant_outlets SET name = ? WHERE is_default = 1", "Gerai 花")
    expect((await get(`${t.base}/bagikan/gerai.png`)).headers.get("content-type")).toBe("image/jpeg")
    expect((await get(`${t.base}/bagikan/hitam.jpg`)).status).toBe(404)
    expect(bare).toContain("<title>Gerai Berkah Jaya - Jasa Kirim Paket</title>")
    expect(bare).toContain("Gerai Berkah Jaya melayani kirim paket lewat JNE")
    // A hostile name stays text in every tag.
    const evil = `</script><script>alert(1)</script>"><img src=x onerror=alert(2)>`
    await setOutlet(t, "UPDATE tenant_outlets SET name = ? WHERE is_default = 1", evil)
    const h = await page("/")
    expect(h).not.toMatch(/<script>alert|<img src=x/)
    expect(ld(h).slice(0, 1)).toMatchObject([{ name: evil }])
  })

  it("favicon carries the outlet initial (white-label); Petunjuk Arah uses the pin, else street + area, else nothing", async () => {
    const t = await site("msidpeta")
    const h0 = await (await get(`${t.base}/`)).text()
    // checkoutGerai's outlet: street only, no coordinates → a street search.
    expect(h0).toContain(`href="https://www.google.com/maps/search/?api=1&amp;query=Jl.%20Dago%20No.%201"`)
    expect((await post("/settings/profile", t.cookie, { ...PROFILE, latitude: "-6.9456", longitude: "107.5703" })).status).toBe(200)
    const h = await (await get(`${t.base}/`)).text()
    expect(h).toContain('href="https://www.google.com/maps/search/?api=1&amp;query=-6.9456,107.5703" target="_blank" rel="noopener">Petunjuk Arah</a>')
    expect(h).toContain('<p class="vrow"><svg aria-hidden="true"><use href="/ikon.svg?9967#lokasi"/></svg><span>Jl. Merdeka No. 45, Dago, Coblong, Kota Bandung</span></p><p class="vrow"><svg aria-hidden="true"><use href="/ikon.svg?9967#clock"/></svg><span>Buka 08.00–21.00</span></p>')
    // Header line under the name: kecamatan + kota.
    expect(h).toContain('<strong class="bname">Gerai Berkah Jaya</strong><small>Coblong, Kota Bandung</small>')
    const icon = /<link rel="icon" type="image\/svg\+xml" href="([^"]+)">/.exec(h)![1]!
    expect(icon).toBe(favicon("Gerai Berkah Jaya").replace(/'/g, "&#39;"))
    expect(decodeURIComponent(icon.replace("data:image/svg+xml,", ""))).toContain(">G</text>")
    // White-label: no platform logo or favicon on the page chrome.
    expect(h).not.toMatch(/\/logo\.svg|favicon\.svg|og-geraiexpress/)
    await setOutlet(t, "UPDATE tenant_outlets SET latitude = NULL, longitude = NULL, street_address = NULL, subdistrict_name = NULL WHERE is_default = 1")
    expect(await (await get(`${t.base}/`)).text()).not.toContain("Petunjuk Arah")
  })

  it("courier strip lists only the couriers this gerai enabled; logos are same-origin, allow-listed, cookie-free", async () => {
    const t = await site("msidkurir")
    expect((await post("/settings/couriers/JT", t.cookie, { enabled: false })).status).toBe(200)
    const h = await (await get(`${t.base}/`)).text()
    const strip = /<ul class="strip" data-n="8">([\s\S]*?)<\/ul>/.exec(h)![1]!
    expect(strip).toContain('data-c="jne" src="/couriers/jne.svg" alt="JNE"')
    expect(strip).toContain('src="/couriers/spx.svg"')
    expect(strip).not.toContain("/couriers/jt.svg")
    expect(strip.match(/<img /g)).toHaveLength(8)
    const svg = await get(`${t.base}/couriers/jt.svg`)
    expect(svg.status).toBe(200)
    expect(svg.headers.get("content-type")).toBe("image/svg+xml")
    expect(svg.headers.get("x-content-type-options")).toBe("nosniff")
    expect(svg.headers.get("set-cookie")).toBeNull()
    expect(await svg.text()).toContain("<svg")
    for (const p of ["/couriers/ninja.svg", "/couriers/JT.svg", "/couriers/../index.html", "/couriers%2Fjne.svg", "/app/couriers/jne.svg", "/couriers/jne.svg.map", "/logo.svg"]) expect((await get(`${t.base}${p}`)).status, p).toBe(404)
    expect((await get(`${t.base}/couriers/jne.svg`, "POST")).status).toBe(404)
    // Courier strip carries real service names/classes/COD only — never discount, cost or margin.
    expect(strip).toContain('data-cname="JNE"')
    expect(strip).toContain('data-csvc="')
    expect(strip).not.toMatch(/discount|bps|margin|cost|laba/i)
  })

  it("TASK-878 r4: /situs/loket.js is allow-listed, cached a day, cookie-free, < 8 KB gzip; / uses Pattern B switch with zero forms", async () => {
    const t = await site("msidloket")
    const day = { open: "08:00", close: "20:00" }
    expect((await post("/settings/situs", t.cookie, { hours: [day, day, day, day, day, day, null] })).status).toBe(200)
    const home = await (await get(`${t.base}/`)).text()
    expect(size(home)).toBeLessThan(34_500)
    expect(home).toContain(LOKET_SCRIPT)
    expect(home).not.toMatch(/<form|<input|cf-turnstile/)
    expect(home).toContain('<div class="loket-sw"')
    expect(home).toContain('<a class="loket-ch" id="tab-ongkir" href="/ongkir" data-ch="ongkir"><svg aria-hidden="true"><use href="/ikon.svg?9967#ongkir"/></svg><span>Cek Ongkir</span></a>')
    expect(home).toContain('href="/lacak" data-ch="resi"><svg aria-hidden="true"><use href="/ikon.svg?9967#lacak"/></svg><span>Cek Resi</span></a>')
    expect(home).toContain('<details class="hrs-fold">')
    expect(home).not.toContain('<p class="gname">')
    expect(home).not.toContain("hrs-panel")
    expect(home).toContain('aria-label="Jam buka mingguan"')
    const js = await get(`${t.base}/situs/loket.js`)
    expect(js.status).toBe(200)
    expect(js.headers.get("content-type")).toBe("text/javascript; charset=utf-8")
    expect(js.headers.get("cache-control")).toBe("public, max-age=86400")
    expect(js.headers.get("x-content-type-options")).toBe("nosniff")
    expect(js.headers.get("set-cookie")).toBeNull()
    const body = await js.text()
    expect(size(body)).toBeLessThan(20_394)
    const gz = await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()
    expect(gz.byteLength).toBeLessThan(7_334)
    for (const p of ["/situs/../index.html", "/situs/loket.js.map", "/situs/other.js"]) expect((await get(`${t.base}${p}`)).status, p).toBe(404)
    expect((await get(`${t.base}/situs/loket.js`, "POST")).status).toBe(404)
  })

  it("Cek Ongkir: Reguler/Kargo choice + optional P×L×T; cargo only from 5 kg; courier logos on results", async () => {
    const t = await site("msidkargo")
    const h = await (await get(`${t.base}/ongkir`)).text()
    for (const x of ['name="svc" value="regular" checked', 'name="svc" value="cargo"', 'id="lengthCm" name="lengthCm"', 'id="widthCm" name="widthCm"', 'id="heightCm" name="heightCm"', "Kargo (mulai 5 kg, Non-COD)"]) expect(h).toContain(x)
    const q = (b: Record<string, string>) => postForm(`${t.base}/ongkir`, { destId: DEST, destLabel: "Tebet", unit: "kg", "cf-turnstile-response": "ok", ...b })
    const light = await (await q({ weight: "1", svc: "cargo" })).text()
    expect(light).toContain("Kargo untuk paket mulai 5 kg")
    const cargo = await q({ weight: "6", svc: "cargo" })
    expect(cargo.status).toBe(200)
    const c = await cargo.text()
    expect(c).toContain("Ongkir Kargo ke Tebet")
    expect(c).toMatch(/<span class="clogo"><img data-c="jne" src="\/couriers\/jne\.svg" alt=""[^>]*><\/span><span class="rn">JNE Cargo</)
    expect(c).toContain("Rp 66.000")
    expect(c).not.toMatch(/<span class="rn">J&amp;T/)
    // Every cargo courier's own minimum is higher: a weight problem, never "no courier serves this route".
    for (const k of ["JNECargo", "SiCepatCargo", "SapCargo", "iDexpressCargo"]) mockCargoMinKg.set(k, 10)
    const below = await (await q({ weight: "6", svc: "cargo" })).text()
    expect(below).toContain("Berat paket masih di bawah batas minimal kargo untuk rute ini.")
    expect(below).not.toContain("Belum ada ekspedisi")
    // Volumetric: a light but large parcel is billed by volume (shown per row), regular only.
    const vol = await (await q({ weight: "1", svc: "regular", lengthCm: "50", widthCm: "40", heightCm: "30" })).text()
    expect(vol).toContain("Ongkir Reguler ke Tebet")
    expect(vol).toContain("(50×40×30 cm)")
    expect(vol).toMatch(/dihitung \d+ kg/)
    expect(vol).not.toContain("JNE Cargo")
    const bad = await q({ weight: "1", svc: "regular", lengthCm: "50" })
    expect(bad.status).toBe(422)
    expect(await bad.text()).toContain("Isi panjang, lebar dan tinggi (1–300 cm) atau kosongkan semuanya.")
    // Sol R1 P2: dimensions are validated as submitted, never rewritten (`-20` → 20, `1.5` → 15) or dropped (three zeroes).
    for (const dims of [["-20", "40", "30"], ["1.5", "40", "30"], ["0", "0", "0"], ["50", "40", "0"], ["301", "40", "30"], ["50", "", "30"], ["5O", "40", "30"]]) {
      const r = await q({ weight: "1", svc: "regular", lengthCm: dims[0]!, widthCm: dims[1]!, heightCm: dims[2]! })
      expect(r.status, dims.join("x")).toBe(422)
      const h = await r.text()
      expect(h, dims.join("x")).toContain("Isi panjang, lebar dan tinggi (1–300 cm) atau kosongkan semuanya.")
      expect(h, dims.join("x")).not.toContain("Ongkir Reguler ke")
    }
    // Sol R2: the original strings are validated, not the 200-char display copy — a suffix past the cap is refused …
    const long = await q({ weight: "1", svc: "regular", lengthCm: "20" + " ".repeat(198) + "cm", widthCm: "40", heightCm: "30" })
    expect(long.status).toBe(422)
    expect(await long.text()).toContain("Isi panjang, lebar dan tinggi (1–300 cm) atau kosongkan semuanya.")
    // … and a zero-padded value the browser accepts (`020`) quotes as 20 cm.
    const padded = await q({ weight: "1", svc: "regular", lengthCm: "020", widthCm: "40", heightCm: "30" })
    expect(padded.status).toBe(200)
    expect(await padded.text()).toContain("(20×40×30 cm)")
    // Sol R3: untrimmed like the browser pattern (` 40 ` is refused), and a repeated field can never split what is
    // validated from what is redisplayed.
    const spaced = await q({ weight: "1", svc: "regular", lengthCm: "20", widthCm: " 40 ", heightCm: "30" })
    expect(spaced.status).toBe(422)
    expect(await spaced.text()).toContain("Isi panjang, lebar dan tinggi (1–300 cm) atau kosongkan semuanya.")
    const twice = new URLSearchParams({ destId: DEST, destLabel: "Tebet", unit: "kg", "cf-turnstile-response": "ok", weight: "1", svc: "regular", lengthCm: "20", widthCm: "40", heightCm: "30" })
    twice.append("lengthCm", "bad")
    const dup = await exports.default.fetch(`${t.base}/ongkir`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": ip() }, body: twice, redirect: "manual" })
    expect(dup.status).toBe(422)
    const dupHtml = await dup.text()
    expect(dupHtml).toContain("Isi panjang, lebar dan tinggi (1–300 cm) atau kosongkan semuanya.")
    expect(dupHtml).not.toContain("Ongkir Reguler ke")
    // The reverse order (a malformed value first, a valid one last) is refused too: a repeated field never quotes.
    const twice2 = new URLSearchParams(twice)
    twice2.delete("lengthCm")
    twice2.append("lengthCm", "bad")
    twice2.append("lengthCm", "20")
    const dup2 = await exports.default.fetch(`${t.base}/ongkir`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": ip() }, body: twice2, redirect: "manual" })
    expect(dup2.status).toBe(422)
    expect(await dup2.text()).not.toContain("Ongkir Reguler ke")
  })

  it("/kirim: COD price field is always in the HTML (no-JS) and toggled by the inline COD script", async () => {
    const t = await site("msidcod")
    const k = await (await get(`${t.base}/kirim/isi`)).text()
    expect(k).toMatch(/<div id="codBox"><label for="codGoods">Harga barang COD \(Rp\)<\/label><input id="codGoods" name="codGoods"/)
    expect(k).toContain('name="cod" value="0" checked')
    expect(k).toContain(COD_SCRIPT)
    expect(COD_SCRIPT).toContain("b.hidden=f.elements.cod.value!=='1'")
    // Server validation stays authoritative: COD without a price is refused in Indonesian.
    const r = await postForm(`${t.base}/kirim`, { cod: "1", senderName: "Ibu Siti Nisa", senderPhone: "081234567890", recipientName: "Rina Kartika", recipientPhone: "085799998821", recipientId: DEST, recipientLabel: "Tebet Barat, Tebet, Jakarta Selatan, DKI Jakarta", recipientStreet: "Jl. Tebet Barat No. 14", content: "Pakaian", weight: "1000", "cf-turnstile-response": "ok" })
    expect(r.status).toBe(422)
    expect(await r.text()).toContain("Harga barang COD Rp 10.000–Rp 5.000.000.")
  })

  it("WhatsApp: never in the header — in the Lokasi & Jam Buka card beside Petunjuk Arah and as the phone menu's last row; < 35 KB, no cookies", async () => {
    const t = await site("msidwa")
    expect((await post("/settings/profile", t.cookie, PROFILE)).status).toBe(200)
    const r = await postForm(`${t.base}/kirim`, { cod: "0", senderName: "Ibu Siti Nisa", senderPhone: "081234567890", recipientName: "Rina Kartika", recipientPhone: "085799998821", recipientId: DEST, recipientLabel: "Tebet Barat, Tebet, Jakarta Selatan, DKI Jakarta", recipientStreet: "Jl. Tebet Barat No. 14", content: "Pakaian", weight: "1000", "cf-turnstile-response": "ok" })
    const slug = /\/kirim\/([a-z0-9]{7})$/.exec(r.headers.get("location")!)![1]!
    const quote = postForm(`${t.base}/ongkir`, { destId: DEST, destLabel: "Tebet", weight: "1", unit: "kg", svc: "regular", "cf-turnstile-response": "ok" })
    const pages: Array<[string, Promise<Response>]> = [
      ["/", get(`${t.base}/`)],
      ["/ongkir", get(`${t.base}/ongkir`)],
      ["POST /ongkir", quote],
      ["/kirim", get(`${t.base}/kirim`)],
      ["/kirim/isi", get(`${t.base}/kirim/isi`)],
      ["/lacak", get(`${t.base}/lacak`)],
      [`/lacak?q=${slug}`, get(`${t.base}/lacak?q=${slug.toUpperCase()}`)],
    ]
    expect((await get(`${t.base}/situs/ikon.svg`)).status).toBe(200)
    const spriteRes = await get(`${t.base}/ikon.svg`)
    expect(spriteRes.status).toBe(200)
    expect(spriteRes.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8")
    expect(spriteRes.headers.get("cache-control")).toBe("public, max-age=86400")
    expect(spriteRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(spriteRes.headers.get("set-cookie")).toBeNull()
    const spriteBody = await spriteRes.text()
    // The WhatsApp button carries the real mark, the same one as on geraiexpress.com, in the colour of its button.
    const mark = /d="([^"]+)"/.exec(whatsappMark())![1]!
    expect(spriteBody).toContain(`<symbol id="wa" viewBox="-1 -1 26 26"><path fill="currentColor" stroke="none" d="${mark}"/>`)
    // A changed file gets a new address, or phones show the old one for a day.
    const tag = async (body: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 4)
    expect(SPRITE).toBe(`/ikon.svg?${await tag(spriteBody)}`)
    expect(LOKET_SCRIPT).toContain(`/situs/loket.js?${await tag(await (await get(`${t.base}/situs/loket.js`)).text())}"`)
    expect(ONGKIR_SCRIPT).toContain(`/situs/ongkir.js?${await tag(await (await get(`${t.base}/situs/ongkir.js`)).text())}"`)
    const symIds = [...spriteBody.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]!)
    expect(new Set(symIds).size).toBe(symIds.length)
    expect((await get(`${t.base}/situs/ikon.svg`, "POST")).status).toBe(404)
    expect((await get(`${t.base}/situs/ikon.svg.map`)).status).toBe(404)
    const chat = 'href="https://wa.me/6281234560045" rel="noopener">'
    for (const [name, p] of pages) {
      const res = await p
      expect(res.status, name).toBe(200)
      expect(res.headers.get("set-cookie"), name).toBeNull()
      const h = await res.text()
      const header = /<header class="hdr">([\s\S]*?)<\/header>/.exec(h)![1]!
      expect(header, name).not.toMatch(/wa\.me|WhatsApp/)
      if (name === "/") expect(header, name).toMatch(/<a class="hdr-dir send" hidden href="https:\/\/www\.google\.com\/maps[^"]*" target="_blank" rel="noopener">Petunjuk Arah<\/a>/)
      else expect(header, name).toMatch(/<a class="hdr-dir send" href="https:\/\/www\.google\.com\/maps[^"]*" target="_blank" rel="noopener">Petunjuk Arah<\/a>/)
      expect(h, `${name} em dash`).not.toContain("—")
      // DEC-390: every distance, text size and radius on the site comes from one scale (docs/visual/03 "Anatomy").
      const css = [...h.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("")
      const off = (prop: string, scale: number[]) =>
        [...css.matchAll(new RegExp(`(?<![\\w-])(?:${prop}):([^;}]+)`, "g"))].filter((m) => !m[1]!.includes("env(") && [...m[1]!.matchAll(/([\d.]+)px/g)].some((v) => !scale.includes(+v[1]!))).map((m) => m[0])
      expect(css.length, `${name} css`).toBeGreaterThan(1000)
      expect(off("(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z]+)*", [0, 1, 2, 4, 8, 12, 16, 24, 32, 48, 64]), `${name} spacing`).toEqual([])
      expect(off("font-size", [12, 14, 16, 20, 24]), `${name} text`).toEqual([])
      expect(off("border-radius", [0, 2, 4, 12, 16, 999]), `${name} radius`).toEqual([])
      expect(h, `${name} motion`).not.toMatch(/@keyframes|@view-transition|interpolate-size/)
      expect(header, name).toContain('id="mnav-btn" href="#mnav" role="button" aria-controls="mnav" aria-expanded="false" aria-label="Buka menu"><i aria-hidden="true"></i>Menu</a>')
      const visit = /<section class="band-visit" id="lokasi"[\s\S]*?<\/section>/.exec(h)![0]
      expect(visit, name).toMatch(/<h2 id="visit">Lokasi &amp; Jam Buka<\/h2>[\s\S]*>Petunjuk Arah<\/a><a class="btn soft" href="https:\/\/wa\.me\/6281234560045" rel="noopener">(?:<svg aria-hidden="true"><use href="\/ikon\.svg\?9967#wa"\/><\/svg>)?Chat WhatsApp Gerai<\/a><\/div>/)
      const menu = /<nav class="mnav" id="mnav"[^>]*>([\s\S]*?)<\/nav>/.exec(h)![1]!
      expect(menu, name).toMatch(/<a href="https:\/\/wa\.me\/6281234560045" rel="noopener"><svg aria-hidden="true"><use href="\/ikon\.svg\?9967#wa"\/><\/svg>Chat WhatsApp Gerai<\/a>$/)
      // Verify every external sprite reference resolves to a symbol in /situs/ikon.svg.
      const useIds = [...h.matchAll(/<use href="\/ikon\.svg\?9967#([^"]+)"/g)].map((m) => m[1]!)
      for (const u of useIds) expect(symIds, `${name} missing symbol ${u}`).toContain(u)
      // The front page also has it in the address card.
      expect(h.match(/https:\/\/wa\.me\//g) ?? [], name).toHaveLength(name === "/" ? 3 : 2)
      expect(size(h), name).toBeLessThan(34_500)
      if (name !== "/" && name !== "/kirim") expect(h, name).toContain(VALIDATION_SCRIPT)
      else expect(h, name).not.toContain("<form")
      expect(h, name).toContain(MENU_SCRIPT)
    }
    // The QR card's own WA action ("Kirim ke WA Saya") is its only WA link: no gerai chat in the card or the menu.
    const card = await get(`${t.base}/kirim/${slug}`)
    const ch = await card.text()
    expect(card.headers.get("set-cookie")).toBeNull()
    expect(size(ch)).toBeLessThan(34_500)
    expect(ch).toContain('href="https://wa.me/?text=Kode%20kiriman%20saya')
    expect(ch.match(/https:\/\/wa\.me\//g)).toHaveLength(1)
    expect(ch).not.toContain(chat)
  })

  it("footer attribution: shown on the tenant zone, omitted on a custom domain (pure white-label)", async () => {
    const t = await site("msidfoot")
    const zone = await (await get(`${t.base}/`)).text()
    expect(zone).toContain("<div class=\"wrap\"><div><span>Didukung jaringan resmi GeraiExpress</span>")
    await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, created_at, activated_at) VALUES ('kirim.tokoberkah.id', ?1, 'custom', 'primary', 'active', 1, 1)").bind(t.tenantId).run()
    hostCache.clear()
    for (const p of ["/", "/kirim", "/lacak"]) {
      const res = await get(`http://kirim.tokoberkah.id${p}`)
      expect(res.status, p).toBe(200)
      const h = await res.text()
      expect(h, p).toContain('<strong class="bname">msidfoot</strong>')
      expect(h, p).not.toContain("Didukung jaringan resmi GeraiExpress")
      expect(h, p).not.toMatch(/GeraiExpress/)
      expect(h, p).toContain('<div class="wrap"><div><span>msidfoot</span>')
    }
  })

  it("a refused human check on a custom domain stays refused and links to the same page on the tenant-zone host", async () => {
    const t = await site("msidwidget")
    await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, created_at, activated_at) VALUES ('kirim.tokowidget.id', ?1, 'custom', 'primary', 'active', 1, 1)").bind(t.tenantId).run()
    hostCache.clear()
    const own = "http://kirim.tokowidget.id"
    const zone = "http://msidwidget.geraimitra.localhost"
    const quote = await postForm(`${own}/ongkir`, { destId: DEST, destLabel: "Tebet", weight: "1", unit: "kg" })
    expect(quote.status).toBe(422)
    const q = await quote.text()
    expect(q).toContain("Verifikasi keamanan gagal")
    expect(q).toContain(`<div data-ts-alt><p`)
    expect(q).toContain(`href="${zone}/ongkir"`)
    const draft = await postForm(`${own}/kirim`, { recipientId: DEST, recipientLabel: "Tebet", weight: "1500", senderName: "Ibu Contoh", senderPhone: "081200001111", recipientStreet: "Jalan Rahasia 9" })
    expect(draft.status).toBe(422)
    const href = /data-ts-alt>.*?href="([^"]+)"/.exec(await draft.text())?.[1]?.replaceAll("&amp;", "&")
    expect(href).toBe(`${zone}/kirim/isi?destId=${DEST}&destLabel=Tebet&weight=1500`)
    // Before any failure the way out is there but hidden; the tenant zone never shows it.
    expect(await (await get(`${own}/ongkir`)).text()).toContain("<div data-ts-alt hidden>")
    expect(await (await postForm(`${t.base}/ongkir`, { destId: DEST, weight: "1", unit: "kg" })).text()).not.toContain("data-ts-alt>")
    // The real widget reveals it by itself when it cannot run on this hostname.
    expect(turnstile("0xKEY", `${zone}/`)).toContain('data-error-callback="gxTsError"')
    expect(TURNSTILE_SCRIPT("0xKEY").indexOf("function gxTsError")).toBeLessThan(TURNSTILE_SCRIPT("0xKEY").indexOf("api.js"))
  })

  it("Indonesian validation: the public forms are constraint-validated and the net speaks Indonesian", async () => {
    const t = await site("msidval")
    const home = await (await get(`${t.base}/ongkir`)).text()
    expect(home).toMatch(/<form method="post" action="\/ongkir#hasil">/)
    expect(home).toMatch(/id="destText" name="destText" type="text" value="" data-area="dest" autocomplete="off" placeholder="Masukkan kecamatan" required/)
    const kirim = await (await get(`${t.base}/kirim/isi`)).text()
    expect(kirim).toMatch(/<form method="post" action="\/kirim\/isi">/)
    for (const x of ['id="senderName" name="senderName" type="text" value="" placeholder="Masukkan nama pengirim" autocomplete="name" required minlength="2"', 'id="content" name="content" type="text" value="" placeholder="Contoh: baju, sepatu" required minlength="3" maxlength="60"', 'id="recipientText" name="recipientText" type="text" value="" data-area="recipient" autocomplete="off" placeholder="Masukkan kecamatan" required']) expect(kirim).toContain(x)
    expect(await (await get(`${t.base}/lacak`)).text()).toMatch(/<input id="q" name="q" type="text" value="" placeholder="Masukkan INV atau resi" required maxlength="40"/)
    for (const h of [home, kirim]) expect(h).not.toContain("novalidate")
    for (const x of ["'Kolom'+n+' wajib diisi.'", "'Minimal '+f.minLength+' karakter.'", "data-msg-invalid", "setCustomValidity(m)"]) expect(VALIDATION_SCRIPT).toContain(x)
    for (const x of ["Please", "fill out", "this field"]) expect(VALIDATION_SCRIPT).not.toContain(x)
  })

  it("DEC-387 shell: all six colours, notice expiry, hours, landmark, reviews, social, booking-off, masked isolation, escaping and < 35 KB", () => {
    const FULL_SITUS: Situs = {
      ...DEFAULT_SITUS,
      color: "hijau",
      tagline: "Cepat, ramah, dekat stasiun.",
      notice: { text: "Tutup setengah hari tanggal 1 Jan.", until: "2026-12-31" },
      zone: "WIB",
      hours: [
        { open: "08:00", close: "20:00" },
        { open: "08:00", close: "20:00" },
        { open: "08:00", close: "20:00" },
        { open: "08:00", close: "20:00" },
        { open: "08:00", close: "20:00" },
        { open: "09:00", close: "17:00" },
        null,
      ],
      closedDates: ["2027-01-01"],
      cutoff: "16:00",
      landmark: "Sebelah Apotek Sehat",
      services: ["packing", "jemput", "cod", "kargo", "cetak_resi", "titip_resi", "qris", "parkir"],
      photos: ["1", "2", "3"],
      faq: [
        { q: "Bisa bayar QRIS?", a: "Bisa, semua e-wallet." },
        { q: "Packing kena biaya?", a: "Tergantung ukuran." },
        { q: "Bisa titip paket?", a: "Bisa bila sudah berlabel." },
        { q: "Ada kargo?", a: "Mulai 5 kg Non-COD." },
        { q: "Buka hari Minggu?", a: "Minggu tutup." },
        { q: "Ada parkir?", a: "Parkir motor di depan." },
      ],
      instagram: "gerai.berkah",
      tiktok: "@gerai_berkah",
      mapsLink: "https://maps.app.goo.gl/contoh123",
      showPacking: true,
      showCouriers: true,
      booking: true,
    }
    const baseOutlet: Outlet = {
      name: "Gerai Berkah Jaya",
      whatsapp: "081234560045",
      openingHours: null,
      address: "Jl. Merdeka No. 45",
      area: "Dago, Coblong, Kota Bandung",
      postalCode: null,
      latitude: -6.8915,
      longitude: 107.6107,
      logoVersion: null,
      dropship: false,
      counterFeeIdr: null,
      situs: FULL_SITUS,
      photos: ["/foto/1?v=a1", "/foto/2?v=b2", "/foto/3?v=c3"],
      packing: [{ name: "Bubble wrap", priceIdr: 3000 }, { name: "Kardus sedang", priceIdr: 8000 }],
      hasPacking: true,
      hasQris: true,
    }
    // 2026-12-31 is Thursday (WIB 10:00).
    const thursdayOpen = Date.parse("2026-12-31T03:00:00Z")
    const render = (o: Outlet, opts: { masked?: boolean; now?: number } = {}) =>
      page(
        {
          host: "berkah.geraimitra.localhost",
          brandOrigin: "https://geraiexpress.localhost",
          outlet: o,
          tab: "ongkir",
          title: "Cek Ongkir - Gerai Berkah Jaya",
          description: "Cek ongkir.",
          canonical: "https://berkah.geraimitra.localhost/",
          turnstileSiteKey: null,
          attribution: true,
          ...opts,
        },
        `<section class="hero-band"><div class="wrap hero"><div class="lead"></div></div></section>`,
        "",
        servicesSection(o.situs.services!),
      )

    for (const key of Object.keys(SITUS_COLORS) as SitusColor[]) {
      const h = render({ ...baseOutlet, situs: { ...FULL_SITUS, color: key } }, { now: thursdayOpen })
      expect(size(h), key).toBeLessThan(34_500)
      expect(h, key).toContain(`content="${SITUS_COLORS[key].tint}"`)
      const t = situsTheme(key)
      for (const v of [`--ac:${t.ac}`, `--tile:${t.tile}`, `--field:${t.field}`, `--field-edge:${t.fieldEdge}`]) expect(h, key).toContain(v)
      expect(h, key).toContain("Tutup setengah hari tanggal 1 Jan.")
      expect(h, key).toContain("Patokan: Sebelah Apotek Sehat")
      expect(h, key).toContain('class="today"><span>Kamis<span class="htag">Hari ini</span></span><span>08.00–20.00 WIB</span>')
      expect(h, key).toContain("Libur: 1 Jan")
      expect(h, key).toContain('href="https://maps.app.goo.gl/contoh123"')
      expect(h, key).toContain("Lihat Ulasan")
      expect(h, key).toContain("https://instagram.com/gerai.berkah")
      expect(h, key).toContain("https://www.tiktok.com/@gerai_berkah")
      expect(h, key).toContain("Layanan di gerai ini")
      expect(h, key).toContain('id="lokasi"')
      expect(h, key).toContain('href="/kirim"')
    }
    const fullHome = page(
      {
        host: "berkah.geraimitra.localhost",
        brandOrigin: "https://geraiexpress.localhost",
        outlet: baseOutlet,
        tab: "beranda",
        title: "Gerai Berkah Jaya - Jasa Kirim Paket di Coblong, Kota Bandung",
        description: "Gerai Berkah Jaya melayani kirim paket di Coblong, Kota Bandung.",
        canonical: "https://berkah.geraimitra.localhost/",
        turnstileSiteKey: null,
        attribution: true,
        noForm: true,
        now: thursdayOpen,
      },
      `<section class="hero-band"><div class="wrap phero"><div class="pcopy"><h1>Kirim paket di Coblong</h1><p class="tagline">Cepat, ramah, dekat stasiun.</p></div><div class="loket" data-loket><div class="loket-sw"><a class="loket-ch" id="tab-datang" href="#panel-datang" data-ch="datang" aria-current="true">Datang ke Gerai</a><a class="loket-ch" id="tab-ongkir" href="/ongkir" data-ch="ongkir">Cek Ongkir</a><a class="loket-ch" id="tab-resi" href="/lacak" data-ch="resi">Cek Resi</a></div><div class="loket-stage"><div class="loket-pane" id="panel-datang" data-pane="datang"><div class="addr-card"><p class="addr-street">Jl. Merdeka No. 45</p></div></div></div></div></div></section>`,
      LOKET_SCRIPT,
      servicesSection(FULL_SITUS.services!),
    )
    expect(size(fullHome), "full beranda").toBeLessThan(34_500)

    // Expired notice disappears.
    expect(render(baseOutlet, { now: Date.parse("2027-01-02T03:00:00Z") })).not.toContain("Tutup setengah hari tanggal 1 Jan.")

    // Invalid mapsLink and social handles never render broken links.
    const unsafe = render({ ...baseOutlet, situs: { ...FULL_SITUS, mapsLink: "https://evil.example/maps", instagram: "bad handle!", tiktok: "javascript:alert(1)" } }, { now: thursdayOpen })
    expect(unsafe).not.toContain("Lihat Ulasan")
    expect(unsafe).not.toContain("instagram.com")
    expect(unsafe).not.toContain("tiktok.com")

    // XSS escaping in tagline, notice, landmark, and FAQ text.
    const xss = `<script>alert(9)</script>"'`
    const escaped = render({ ...baseOutlet, situs: { ...FULL_SITUS, notice: { text: xss, until: null }, landmark: xss } }, { now: thursdayOpen })
    expect(escaped).not.toContain("<script>alert(9)</script>")
    expect(escaped).toContain("&lt;script&gt;alert(9)&lt;/script&gt;")

    // booking: false removes every Kirim entry from header, phone menu and bottom bar.
    const closedBooking = render({ ...baseOutlet, situs: { ...FULL_SITUS, booking: false } }, { now: thursdayOpen })
    expect(closedBooking).not.toContain('href="/kirim"')
    expect(closedBooking).toContain('href="#lokasi"')

    // ADR-0005 masked tracking strips theme colour, notice, hours, landmark, reviews, social, WA and bottom-bar Lokasi.
    const masked = render(baseOutlet, { masked: true, now: thursdayOpen })
    for (const leak of [`--ac:${SITUS_COLORS.hijau.ac}`, `--tint:${SITUS_COLORS.hijau.tint}`, "Tutup setengah hari", "Sebelah Apotek", "Lihat Ulasan", "instagram.com", "tiktok.com", "wa.me", 'href="/#lokasi"', "08.00–20.00"]) {
      expect(masked, leak).not.toContain(leak)
    }
    expect(masked).toContain('content="#EFF6FF"')
    expect(masked).toContain('<strong class="bname">Cek Resi</strong>')
  })

  it("TASK-878 r6: shared COURIER_LOGO_SPEC matches all 9 untouched SVGs and shopfrontSvg escapes safely under 700 B", async () => {
    const specs = Object.values(COURIER_LOGO_SPEC)
    expect(specs).toHaveLength(9)
    for (const c of specs) {
      const res = await env.ASSETS.fetch(new Request(`http://local/app/couriers/${c.key}.svg`))
      expect(res.status, c.key).toBe(200)
      const svgText = await res.text()
      const vb = /viewBox="[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)"/.exec(svgText)
      expect(vb, `${c.key} viewBox`).not.toBeNull()
      const svgRatio = Number(vb![1]) / Number(vb![2])
      const specRatio = c.w / c.h
      expect(Math.abs(specRatio / svgRatio - 1), `${c.key} spec=${specRatio.toFixed(3)} svg=${svgRatio.toFixed(3)}`).toBeLessThanOrEqual(0.03)
    }
    const open = shopfrontSvg('Gerai <b>"Uji"</b>', "Coblong, Kota Bandung", { open: true, until: "20:00" })
    expect(open).toContain('class="shopfront"')
    expect(open).toContain('href="/ikon.svg?9967#toko"')
    expect(open).toContain('href="/ikon.svg?9967#toko-ac"')
    expect(open).toContain("&lt;b&gt;&quot;Uji&quot;&lt;/b&gt;")
    expect(open).not.toContain("<b>")
    expect(open).toContain(">BUKA<")
    expect(size(open)).toBeLessThan(700)
    const unset = shopfrontSvg("Gerai Tanpa Jam", null, null)
    expect(unset).not.toContain(">BUKA<")
    expect(unset).not.toContain(">TUTUP<")
    // Worst-case full `/` (9 couriers, 8 services, 6 FAQs, 7-day hours, notice, landmark, social, shopfrontSvg) stays < 34.5 KB.
    const tw = await site("msidfull")
    const day = { open: "08:00", close: "20:00" }
    expect((await post("/settings/profile", tw.cookie, PROFILE)).status).toBe(200)
    expect((await post("/settings/situs", tw.cookie, {
      color: "hijau",
      tagline: "Cepat, ramah, dekat stasiun.",
      notice: { text: "Tutup setengah hari tanggal 1 Jan.", until: null },
      zone: "WIB",
      hours: [day, day, day, day, day, day, null],
      closedDates: ["2027-01-01"],
      cutoff: "16:00",
      landmark: "Sebelah Apotek Sehat",
      services: ["packing", "jemput", "cod", "kargo", "cetak_resi", "titip_resi", "qris", "parkir"],
      photos: [],
      faq: [
        { q: "Bisa bayar QRIS?", a: "Bisa, semua e-wallet." },
        { q: "Packing kena biaya?", a: "Tergantung ukuran." },
        { q: "Bisa titip paket?", a: "Bisa bila sudah berlabel." },
        { q: "Ada kargo?", a: "Mulai 5 kg Non-COD." },
        { q: "Buka hari Minggu?", a: "Minggu tutup." },
        { q: "Ada parkir?", a: "Parkir motor di depan." },
      ],
      instagram: "gerai.berkah",
      tiktok: "@gerai_berkah",
      mapsLink: "https://maps.app.goo.gl/contoh123",
      showPacking: true,
      showCouriers: true,
      booking: false,
    })).status).toBe(200)
    const fullHtml = await (await get(`${tw.base}/`)).text()
    expect(fullHtml).toContain('class="shopfront"')
    expect(size(fullHtml), "worst-case full /").toBeLessThan(34_500)

    // DEC-390: 404 status page and preparing fallback page also obey the anatomy scale.
    const checkScale = (htmlText: string, label: string) => {
      const css = [...htmlText.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("")
      const off = (prop: string, scale: number[]) =>
        [...css.matchAll(new RegExp(`(?<![\\w-])(?:${prop}):([^;}]+)`, "g"))].filter((m) => !m[1]!.includes("env(") && [...m[1]!.matchAll(/([\d.]+)px/g)].some((v) => !scale.includes(+v[1]!))).map((m) => m[0])
      expect(off("(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z]+)*", [0, 1, 2, 4, 8, 12, 16, 24, 32, 48, 64]), `${label} spacing`).toEqual([])
      expect(off("font-size", [12, 14, 16, 20, 24]), `${label} text`).toEqual([])
      expect(off("border-radius", [0, 2, 4, 12, 16, 999]), `${label} radius`).toEqual([])
    }
    checkScale(await notFoundHtml(true).text(), "404")
    const bare = await site("msidprep")
    await setOutlet(bare, "DELETE FROM tenant_outlets")
    const prepRes = await get(`${bare.base}/`)
    expect(prepRes.status).toBe(200)
    checkScale(await prepRes.text(), "preparing")
  })
})
