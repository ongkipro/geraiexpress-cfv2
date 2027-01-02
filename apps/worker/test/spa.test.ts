import { env, exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { serveSpa } from "../src/assets/spa"

// Requires `pnpm build` first (pnpm check builds before test:worker).
const APP = "http://app.geraiexpress.localhost:8787"
const OWNER = "http://owner.geraiexpress.localhost:8787"

async function bundlePath(origin: string): Promise<string> {
  const html = await (await exports.default.fetch(`${origin}/`)).text()
  const m = html.match(/src="(\/assets\/[^"]+\.js)"/)
  if (!m?.[1]) throw new Error("no bundle script in shell")
  return m[1]
}

describe("SPA shells via ASSETS (spec 07 §3.1)", () => {
  it("each host serves its own shell for / and deep links, with no-cache", async () => {
    for (const [origin, title] of [
      [APP, "<title>GeraiExpress</title>"],
      [OWNER, "<title>GeraiExpress · Super Admin</title>"],
    ] as const) {
      for (const p of ["/", "/kiriman/8k4m2p7", "/gerai/kirim.tokobudi.id", "/index.html"]) {
        const res = await exports.default.fetch(`${origin}${p}`)
        expect(res.status, `${origin}${p}`).toBe(200)
        expect(res.headers.get("cache-control")).toBe("no-cache")
        expect(res.headers.get("x-frame-options")).toBe("DENY")
        expect(res.headers.get("x-robots-tag")).toBe("noindex")
        const html = await res.text()
        expect(html).toContain(title)
        expect(html).toMatch(/<meta name="robots" content="noindex" ?\/?>/)
      }
    }
  })

  it("TASK-926: the gerai app has a sitemap with its two searchable pages, in production only; the owner host has none", async () => {
    const at = (spa: "app" | "owner", path: string, production: boolean) => serveSpa(new Request(`https://${spa}.geraiexpress.com${path}`), (env as unknown as Env).ASSETS, spa, production)
    const live = await at("app", "/sitemap.xml", true)
    expect([live.headers.get("content-type"), live.headers.get("x-robots-tag")]).toEqual(["application/xml; charset=utf-8", null])
    const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)/g)].map((m) => m[1])
    expect(locs(await live.text())).toEqual(["https://app.geraiexpress.com/masuk", "https://app.geraiexpress.com/daftar"])
    const copy = await at("app", "/sitemap.xml", false)
    expect([copy.headers.get("x-robots-tag"), locs(await copy.text())]).toEqual(["noindex", []])
    expect(await (await at("app", "/robots.txt", true)).text()).toBe("User-agent: *\nAllow: /\nSitemap: https://app.geraiexpress.com/sitemap.xml\n")
    expect(await (await at("owner", "/sitemap.xml", true)).text()).not.toContain("<urlset")
  })

  it("DEC-400: only Masuk and Daftar of the gerai app may be indexed, and only in production", async () => {
    const at = (spa: "app" | "owner", path: string, production: boolean, init?: RequestInit) =>
      serveSpa(new Request(`https://${spa}.geraiexpress.com${path}`, init), (env as unknown as Env).ASSETS, spa, production)
    for (const p of ["/masuk", "/daftar"]) {
      const res = await at("app", `${p}?dari=iklan`, true)
      const html = await res.text()
      expect(res.headers.get("x-robots-tag"), p).toBeNull()
      expect(html, p).not.toContain("noindex")
      expect(html, p).toContain(`<link rel="canonical" href="https://app.geraiexpress.com${p}" />`)
      expect(html, p).toContain(`content="https://geraiexpress.com/og${p}.jpg"`)
      expect(html.match(/<title>/g), p).toHaveLength(1)
      const title = /<title>([^<]*)/.exec(html)![1]!
      const text = /name="description" content="([^"]*)/.exec(html)![1]!
      expect([title.length >= 55 && title.length <= 70, text.length >= 120 && text.length <= 155], `${p} ${title.length} ${text.length}`).toEqual([true, true])
      expect(html, p).toMatch(/<div id="root"><\/div><noscript><h1>[^<]+<\/h1><p>[^<]+<\/p><p><a href="https:\/\/geraiexpress\.com\/cara-kerja">/)
      expect((await at("app", p, true, { method: "HEAD" })).headers.get("x-robots-tag"), `HEAD ${p}`).toBeNull()
      // A wide-mode browser gets both rewrites.
      expect(await (await at("app", p, true, { headers: { cookie: "gx_wide=1" } })).text()).toMatch(/data-shell-wide="1"[\s\S]*rel="canonical"/)
    }
    const closed: ["app" | "owner", string, boolean][] = [
      ...["/", "/kasir", "/kiriman", "/keuangan", "/pengaturan", "/masuk/kode", "/daftar/status", "/lupa-sandi", "/atur-sandi", "/undangan", "/constructor"].map((p): ["app", string, boolean] => ["app", p, true]),
      ...["/", "/masuk", "/daftar"].map((p): ["owner", string, boolean] => ["owner", p, true]),
      ["app", "/masuk", false],
      ["app", "/daftar", false],
    ]
    for (const [spa, p, production] of closed) {
      const res = await at(spa, p, production)
      expect(res.headers.get("x-robots-tag"), `${spa} ${p}`).toBe("noindex")
      expect(await res.text(), `${spa} ${p}`).toMatch(/<meta name="robots" content="noindex" ?\/?>/)
    }
  })

  it("serves a host's own bundle but never the other host's bundle", async () => {
    const appJs = await bundlePath(APP)
    const ownerJs = await bundlePath(OWNER)
    expect(appJs).not.toBe(ownerJs)
    const own = await exports.default.fetch(`${APP}${appJs}`)
    expect(own.status).toBe(200)
    expect(own.headers.get("cache-control")).toContain("immutable")
    expect((await exports.default.fetch(`${OWNER}${appJs}`)).status).toBe(404)
    expect((await exports.default.fetch(`${APP}${ownerJs}`)).status).toBe(404)
  })

  it("refuses source maps, traversal and encoded variants", async () => {
    const appJs = await bundlePath(APP)
    for (const p of [`${appJs}.map`, `${appJs}.MAP`, `${appJs}%2Emap`, "/assets/..%2F..%2Fowner%2Findex.html", "/%E0%A4%A", "/assets/x\\y.js"]) {
      expect((await exports.default.fetch(`${APP}${p}`)).status, p).toBe(404)
    }
  })

  it("non-SPA platform hosts never serve a shell", async () => {
    for (const h of ["geraiexpress.localhost", "hooks.geraiexpress.localhost", "berkahjaya.geraimitra.localhost"]) {
      const res = await exports.default.fetch(`http://${h}:8787/`)
      expect(await res.text()).not.toContain('<div id="root">')
    }
  })

  it("rejects unsafe methods on SPA hosts", async () => {
    expect((await exports.default.fetch(`${APP}/`, { method: "POST" })).status).toBe(405)
  })

  it("DEC-244 brand files: white favicon on app, navy favicon on owner, logo on both and on the brand apex", async () => {
    const appFav = await (await exports.default.fetch(`${APP}/favicon.svg`)).text()
    const ownerFav = await (await exports.default.fetch(`${OWNER}/favicon.svg`)).text()
    expect(appFav).toContain('fill="#fff"')
    expect(ownerFav).toContain('fill="#012676"')
    for (const origin of [APP, OWNER, "http://geraiexpress.localhost:8787"]) {
      const logo = await exports.default.fetch(`${origin}/logo.svg`)
      expect(logo.status, origin).toBe(200)
      expect(await logo.text()).toContain('viewBox="59 -757 6259 957"')
      expect((await exports.default.fetch(`${origin}/favicon.ico`)).status, origin).toBe(200)
    }
    const shell = await (await exports.default.fetch(`${APP}/`)).text()
    expect(shell).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2"')
    const brand = await (await exports.default.fetch("http://geraiexpress.localhost:8787/")).text()
    expect(brand).toContain('<use href="#gx-wm"') // DEC-328: the drawn wordmark replaces the mark in the header
    expect(brand).not.toContain("data:image/svg+xml")
  })

  it("app CSP allows same-origin blob: PDF frames, map tiles, and geolocation=(self) while owner stays strict", async () => {
    const appRes = await exports.default.fetch(`${APP}/`)
    const ownerRes = await exports.default.fetch(`${OWNER}/`)
    const appCsp = appRes.headers.get("content-security-policy") ?? ""
    const ownerCsp = ownerRes.headers.get("content-security-policy") ?? ""
    expect(appCsp).toContain("frame-src blob: https://challenges.cloudflare.com")
    expect(appCsp).toContain("object-src blob:")
    expect(appCsp).toContain("https://tile.openstreetmap.org")
    expect(appCsp).toContain("frame-ancestors 'none'")
    expect(appRes.headers.get("permissions-policy")).toContain("geolocation=(self)")
    expect(ownerCsp).not.toContain("frame-src blob:")
    expect(ownerCsp).not.toContain("openstreetmap.org")
    expect(ownerCsp).toContain("frame-ancestors 'none'")
    expect(ownerRes.headers.get("permissions-policy")).toContain("geolocation=()")
  })

  it("SSR wide-mode: stamps data-shell-wide=1 on <html> only when host cookie gx_wide=1 is set", async () => {
    const appJs = await bundlePath(APP)
    const staticAsset = await exports.default.fetch(`${APP}${appJs}`)
    expect(staticAsset.headers.get("vary")).toBeNull()

    for (const origin of [APP, OWNER]) {
      const def = await exports.default.fetch(`${origin}/`)
      expect(def.headers.get("vary")).toContain("Cookie")
      expect(await def.text()).not.toContain("data-shell-wide=")

      for (const cookie of ["gx_wide=1", "other=foo; gx_wide=1; sidebar_state=true"]) {
        const wide = await exports.default.fetch(`${origin}/`, { headers: { cookie } })
        expect(wide.status).toBe(200)
        expect(wide.headers.get("cache-control")).toBe("no-cache")
        expect(wide.headers.get("vary")).toContain("Cookie")
        expect(await wide.text()).toContain('<html data-shell-wide="1" lang="id">')
      }

      // HEAD with gx_wide=1 returns empty body and does not leak stale non-wide ETag / Content-Length.
      const headWide = await exports.default.fetch(`${origin}/`, { method: "HEAD", headers: { cookie: "gx_wide=1" } })
      expect(headWide.status).toBe(200)
      expect(headWide.headers.get("vary")).toContain("Cookie")
      expect(headWide.headers.get("etag")).toBeNull()
      expect(await headWide.text()).toBe("")

      // Invalid, substring, or falsy values never trigger wide mode and never echo cookie text into HTML.
      for (const cookie of ['gx_wide=0; evil="><script>', "not_gx_wide=1", "gx_wide=10"]) {
        const bad = await exports.default.fetch(`${origin}/`, { headers: { cookie } })
        const badHtml = await bad.text()
        expect(badHtml, cookie).not.toContain("data-shell-wide=")
        expect(badHtml, cookie).not.toContain("evil")
      }
    }
  })
})
