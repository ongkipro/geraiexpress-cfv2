// Brand site `geraiexpress.com` (TASK-502, DEC-202, visual 03 §2, visual 09, spec 06 §5):
// Multi-page SEO SSR, zero cookies (session cookies are host-only on app./owner.), legal footer from
// `platform_legal_profile` rendering filled fields only (DEC-218), and interactive synthetic counter demos.
import { escapeHtml as e, notFoundHtml } from "../http/pages"
import {
  BIAYA_SCRIPT,
  EKSPEDISI_SCRIPT,
  HOME_SCRIPT,
  renderBiaya,
  renderCaraKerja,
  renderEkspedisi,
  renderFitur,
  renderHome,
  renderHubungi,
  renderJenisUsaha,
  renderPanduan,
  renderPanduanDetail,
  renderKetentuan,
  renderMitra,
  renderPrivasi,
  renderSimulasi,
  renderPembaruan,
  renderStatus,
  renderTanyaJawab,
  renderTentang,
  SEL_SCRIPT,
  SIM_SCRIPT,
} from "./pages"
import { publicAreaSearch } from "../couriers/area-route"
import { ANY_LISTED_SQL, listedDay, listedGerai, listedLogo, type ListedGerai } from "../directory"
import { directoryOriginOf } from "../host/lookup"
import { GUIDE_BY_ID, GUIDES_PUBLISHED, guideShot, guideUpdated, ORDERED_GUIDES, PANDUAN_ASSETS, PANDUAN_GUIDE_SCRIPT, PANDUAN_INDEX_SCRIPT } from "./panduan"
import { ONGKIR_PATH, ONGKIR_SCRIPT, renderOngkir } from "./ongkir"
import { BRAND_PAGES, MITRA, OG_TYPES, renderShell, SOCIAL_LINKS, type BrandPageMeta, type Legal } from "./seo"
import { STAGE_ASSETS } from "./stage"
import { serviceStatus, type Service } from "./status"

const BRAND_ASSETS = new Set([
  "/cetak.js",
  "/logo.svg",
  "/favicon.svg",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/logo-192.png",
  // The wordmark on a white pill: only mails sent before TASK-865 still ask for it.
  "/logo-email.png",
  // Pictures of the transactional emails (@2x PNG < 25 KB). The three spots are only in mails sent before TASK-927.
  "/email/logo.png",
  "/email/logo-gelap.png",
  "/email/gerai-aktif.png",
  "/email/undangan-kasir.png",
  "/email/pengajuan.png",
  ...["baru", "kasir", "bantuan", "warung", "panduan"].map((n) => `/email/tokoh-${n}.png`),
  ...SOCIAL_LINKS.map(([k]) => `/email/sosmed-${k}.png`),
  // The preview of links shared before DEC-367.
  "/og-geraiexpress.png",
  ...["beranda", "masuk", "daftar", ...Object.values(BRAND_PAGES).flatMap((p) => p.og ?? []), ...ORDERED_GUIDES.map((g) => `panduan-${g.id}`)].flatMap((n) => OG_TYPES.map((t) => `/og/${n}.${t}`)),
  ...STAGE_ASSETS,
  ...["jne", "jt", "sicepat", "sap", "lion", "anteraja", "idexpress", "pos", "spx"].map((c) => `/couriers/${c}.svg`),
  // `/panduan` screenshots (WebP, produced by scripts/panduan/).
  ...PANDUAN_ASSETS,
])

/** One renderer per page of `BRAND_PAGES`, except `/cek-ongkir`, which reads the request (`ongkir.ts`). */
const PAGES: Record<string, (app: string, legal: Legal | null, services: Service[], directoryOrigin: string, gerai: ListedGerai[]) => { body: string; script?: string }> = {
  "/": (app, _l, _s, _dir, gerai) => ({ body: renderHome(app, gerai), script: HOME_SCRIPT }),
  "/fitur": (app) => ({ body: renderFitur(app) }),
  "/ekspedisi": (app) => ({ body: renderEkspedisi(app), script: EKSPEDISI_SCRIPT }),
  "/cara-kerja": (app) => ({ body: renderCaraKerja(app) }),
  "/biaya-dan-paket": (app) => ({ body: renderBiaya(app), script: BIAYA_SCRIPT }),
  "/simulasi-kasir": (app) => ({ body: renderSimulasi(app), script: `<script src="/cetak.js"></script>${SIM_SCRIPT}${SEL_SCRIPT}` }),
  "/jenis-usaha": (app) => ({ body: renderJenisUsaha(app) }),
  "/panduan": (app) => ({ body: renderPanduan(app), script: PANDUAN_INDEX_SCRIPT }),
  "/tanya-jawab": (app) => ({ body: renderTanyaJawab(app) }),
  [MITRA]: (app, _l, _s, dir, gerai) => ({ body: renderMitra(app, gerai, dir) }),
  "/status": (app, l, services) => ({ body: renderStatus(app, l, services, Date.now()) }),
  "/pembaruan": (app, l, _s, dir) => ({ body: renderPembaruan(app, !!l?.any_listed, dir) }),
  "/tentang-kami": (app, l) => ({ body: renderTentang(l, app) }),
  "/hubungi-kami": (app, l) => ({ body: renderHubungi(l, app) }),
  "/ketentuan": (app, l) => ({ body: renderKetentuan(l, app) }),
  "/privasi": (app, l) => ({ body: renderPrivasi(l, app) }),
}

/** Short address people type → the page (DEC-405). */
const MOVED: Record<string, string> = { "/log": "/pembaruan", "/gerai-mitra": MITRA, "/mitra-gerai": MITRA }
const GERAI_PATH = "/gerai-terdekat"

export async function handleBrand(request: Request, env: Env, host: string): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, "") || "/"
  if (request.method !== "GET" && request.method !== "HEAD") return notFoundHtml()

  const apex = env.PLATFORM_APEX
  // One canonical brand host: `www.` redirects permanently to the apex.
  if (host === `www.${apex}`) {
    return new Response(null, {
      status: 301,
      headers: { location: `https://${apex}${url.pathname}${url.search}`, "cache-control": "public, max-age=86400" },
    })
  }

  if (MOVED[path]) return new Response(null, { status: 301, headers: { location: MOVED[path], "cache-control": "public, max-age=86400" } })
  const directoryOrigin = directoryOriginOf(env, url)
  // TASK-911: the directory moved to `geraimitra.com` (one page for one search).
  if (path === GERAI_PATH) return new Response(null, { status: 301, headers: { location: `${directoryOrigin}/`, "cache-control": "public, max-age=86400" } })

  // Serve shared brand static assets from the app SPA bundle directory (`/app/<asset>`).
  if (BRAND_ASSETS.has(path)) {
    const res = await env.ASSETS.fetch(new Request(new URL(`/app${path}`, url.origin), { method: request.method }))
    if (res.status !== 200) return notFoundHtml()
    const out = new Response(res.body, res)
    out.headers.set("cache-control", "public, max-age=86400")
    out.headers.set("x-content-type-options", "nosniff")
    return out
  }

  const appOrigin =
    env.GX_ENV === "local"
      ? `${url.protocol}//app.${apex}${url.port ? `:${url.port}` : ""}`
      : `https://app${env.GX_ENV === "staging" ? "-staging" : ""}.${apex}`

  // Only production may be indexed (as the mini-site does): a staging or local copy says so in the page and in a
  // header, which also covers the sitemap. Production sends no robots header, so header and page cannot disagree.
  const copy = env.GX_ENV !== "production"
  const robots: Record<string, string> = copy ? { "x-robots-tag": "noindex" } : {}

  if (path === "/robots.txt") {
    return new Response(`User-agent: *\nAllow: /\nSitemap: https://${host}/sitemap.xml\n`, {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
    })
  }

  if (path === "/sitemap.xml") {
    const safeHost = e(host)
    const listed = await listedDay(env)
    const brandUrls = Object.entries(BRAND_PAGES)
      .filter(([p]) => p !== MITRA || listed)
      .map(([p, m]) => [p, p === MITRA ? listed : m.updated] as const)
      .map(([p, day]) => `<url><loc>https://${safeHost}${p}</loc>${day ? `<lastmod>${day}</lastmod>` : ""}</url>`)
      .join("")
    const guideUrls = ORDERED_GUIDES.map((g) => `<url><loc>https://${safeHost}/panduan/${e(g.id)}</loc><lastmod>${guideUpdated(g)}</lastmod>${guideShot(g) ? `<image:image><image:loc>https://${safeHost}${guideShot(g)}</image:loc></image:image>` : ""}</url>`).join("")
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${brandUrls}${guideUrls}</urlset>\n`, {
      headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600", ...robots },
    })
  }

  if (path.startsWith("/logo-gerai/")) return (await listedLogo(env, path, request.method)) ?? notFoundHtml()
  if (path === "/area") return publicAreaSearch(env, request, "brand-area", true)

  const guide = path.startsWith("/panduan/") ? GUIDE_BY_ID.get(path.slice("/panduan/".length)) : undefined
  const meta: BrandPageMeta | undefined = guide
    ? {
        crumb: guide.nav,
        titleStem: guide.titleStem,
        description: guide.description,
        ogAlt: `Lukisan suasana loket paket, dengan tulisan ${guide.title}`,
        og: `panduan-${guide.id}`,
        article: { headline: guide.title, published: GUIDES_PUBLISHED, modified: guideUpdated(guide), shot: guideShot(guide) },
        parent: { path: "/panduan", crumb: "Panduan" },
      }
    : BRAND_PAGES[path]
  if (!meta) return notFoundHtml()

  const isStatus = path === "/status"
  const profile = env.DB.prepare(
    `SELECT legal_name, brand_name, nib, registered_address, support_email, support_whatsapp, privacy_contact_email, pse_registration_number, ${ANY_LISTED_SQL} AS any_listed FROM platform_legal_profile WHERE id = 1`,
  ).first<Legal>()
  // The status page must open while the database does not answer; the contact then falls back to the published one.
  const [legal, services] = await Promise.all([isStatus ? profile.catch(() => null) : profile, isStatus ? serviceStatus(env.DB, Date.now()) : []])
  const ongkir = path === ONGKIR_PATH ? await renderOngkir(env, request, appOrigin, !!legal?.any_listed, directoryOrigin) : null
  // A result is one of endless addresses of the same page, and it ages: never indexed, never kept.
  const gerai = legal?.any_listed && (path === "/" || path === MITRA) ? await listedGerai(env) : []
  // An empty list is no page to find (DEC-404).
  const noindex = copy || !!ongkir?.asked || (path === MITRA && !gerai.length)

  const { body, script } = ongkir
    ? { body: ongkir.body, script: ONGKIR_SCRIPT }
    : guide
    ? { body: renderPanduanDetail(guide, appOrigin, host), script: PANDUAN_GUIDE_SCRIPT }
    : PAGES[path]!(appOrigin, legal, services, directoryOrigin, gerai)
  const html = renderShell({
    path,
    meta,
    host,
    appOrigin,
    directoryOrigin,
    legal,
    body,
    script,
    noindex,
    gerai,
  })

  return new Response(html, {
    status: ongkir?.status ?? 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": isStatus || ongkir?.asked ? "no-store" : "public, max-age=300",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-frame-options": "DENY",
      "content-security-policy": await brandCsp(html, appOrigin),
      ...(noindex ? { "x-robots-tag": "noindex" } : {}),
    },
  })
}

// TASK-747: the brand pages carry a few static inline scripts. Each is allowed by its SHA-256 instead of
// 'unsafe-inline', so an injected <script> or event-handler attribute does not run. JSON-LD (`type=` set) is data,
// not script, and `src` scripts load from 'self'.
const INLINE_SCRIPT = /<script>([\s\S]*?)<\/script>/g
const hashCache = new Map<string, string>()

async function sha256(src: string): Promise<string> {
  let h = hashCache.get(src)
  if (!h) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(src)))
    h = `'sha256-${btoa(String.fromCharCode(...d))}'`
    if (hashCache.size > 64) hashCache.clear() // lazy: scripts are static per deploy; the bound only guards drift.
    hashCache.set(src, h)
  }
  return h
}

/** `appOrigin`: the name typed on the first screen is submitted to the registration form of the app. */
export async function brandCsp(html: string, appOrigin: string): Promise<string> {
  const hashes = await Promise.all([...html.matchAll(INLINE_SCRIPT)].map((m) => sha256(m[1]!)))
  return [
    "default-src 'self'",
    `script-src 'self' ${[...new Set(hashes)].join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    `form-action 'self' ${appOrigin}`,
  ].join("; ")
}
