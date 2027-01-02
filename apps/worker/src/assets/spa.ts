// Serves one SPA from the shared ASSETS binding, strictly by verified host (spec 07 §3.1): the app host only ever
// reads `/app/*`, the owner host only `/owner/*`. Source maps are refused even if one slipped into the build (DEC-210).
export type SpaName = "app" | "owner"

const BASE_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  // Origin only: a path or filter reaches no other request, new link tokens travel in the fragment (never in a
  // Referer), and the Turnstile frame may need the origin.
  "referrer-policy": "strict-origin",
  "x-frame-options": "DENY",
  // The workspaces are never search results: the same answer as the shell's robots meta, on every file (TASK-859).
  // Only the pages in SEARCHABLE drop it.
  "x-robots-tag": "noindex",
}

// `app` allows geolocation=(self) for the outlet map pin picker ("Lokasi Saya"); `owner` stays strictly disabled.
const PERMISSIONS_POLICY: Record<SpaName, string> = {
  app: "camera=(self), bluetooth=(self), geolocation=(self), microphone=()",
  owner: "camera=(self), bluetooth=(self), geolocation=(), microphone=()",
}

// `app` needs `frame-src blob:` and `object-src blob:` for the PrintDrawer PDF print iframe, and OpenStreetMap raster
// tiles for the interactive outlet LocationPinPicker; `owner` stays stricter.
const CSP: Record<SpaName, string> = {
  app: "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; connect-src 'self'; frame-src blob: https://challenges.cloudflare.com; object-src blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  owner: "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
}

// Static files the SPA build emits; everything else is a client-side route and gets the shell.
const STATIC_FILE = /^\/(?:assets\/[A-Za-z0-9._-]+|[A-Za-z0-9._-]+\.(?:ico|png|svg|webp|txt|webmanifest|json))$/

// DEC-400: the two pages a visitor without an account opens may be found in search, in production only. Exact paths:
// what lies under them (`/masuk/kode`, `/daftar/status`) and every owner page stay out. The client route is the same.
const SEARCHABLE: Record<string, { title: string; description: string; card: string }> = {
  "/masuk": {
    card: "Pemilik toko membuka pintu tokonya, dengan tulisan Masuk ke Dashboard Gerai",
    title: "Masuk ke Dashboard Gerai dan Kasir Kiriman - GeraiExpress",
    description: "Masuk ke dashboard GeraiExpress untuk membuat kiriman, mencetak resi, mengatur pickup, dan memantau COD gerai Anda dari HP atau komputer.",
  },
  "/daftar": {
    card: "Suami istri di depan toko mereka, dengan tulisan Daftar Gerai Ekspedisi",
    title: "Daftar Gerai Ekspedisi, Satu Loket Banyak Kurir - GeraiExpress",
    description: "Daftar gerai ekspedisi di GeraiExpress: isi nama dan alamat gerai, pilih alamat situs, lalu layani kiriman banyak kurir dari satu loket.",
  },
}

/** The shell's head for a page that may be indexed: `noindex` out, its own title, description, canonical and share card in. */
function searchableHead(html: string, origin: string, path: string, page: { title: string; description: string; card: string }): string {
  const image = `${origin.replace("://app.", "://")}/og${path}.jpg`
  const head = [
    `<title>${page.title}</title>`,
    `<meta name="description" content="${page.description}" />`,
    `<link rel="canonical" href="${origin}${path}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="GeraiExpress" />`,
    `<meta property="og:locale" content="id_ID" />`,
    `<meta property="og:title" content="${page.title}" />`,
    `<meta property="og:description" content="${page.description}" />`,
    `<meta property="og:url" content="${origin}${path}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${page.card}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ")
  // What a crawler without JavaScript can read; the page itself is drawn by the app.
  const text = `<noscript><h1>${page.title.replace(" - GeraiExpress", "")}</h1><p>${page.description}</p><p><a href="${origin.replace("://app.", "://")}/cara-kerja">Cara kerja GeraiExpress</a></p><p>Aktifkan JavaScript untuk mengisi formulir.</p></noscript>`
  return html.replace('<div id="root"></div>', () => `<div id="root"></div>${text}`).replace(/\s*<meta name="robots"[^>]*>/, "").replace(/<title>[^<]*<\/title>/, head)
}

const WIDE_COOKIE = /(?:^|;\s*)gx_wide=1(?:;|$)/

function withHeaders(res: Response, cache: string, spa: SpaName, varyCookie = false): Response {
  const out = new Response(res.body, res)
  for (const [k, v] of Object.entries(BASE_HEADERS)) out.headers.set(k, v)
  out.headers.set("permissions-policy", PERMISSIONS_POLICY[spa])
  out.headers.set("content-security-policy", CSP[spa])
  out.headers.set("cache-control", cache)
  if (varyCookie) out.headers.append("vary", "Cookie")
  return out
}

const notFound = () => new Response("Tidak ditemukan", { status: 404, headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } })

export async function serveSpa(request: Request, assets: Fetcher, spa: SpaName, production = false): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Metode tidak diizinkan", { status: 405, headers: { allow: "GET, HEAD" } })
  }
  const url = new URL(request.url)
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return notFound()
  }
  const lower = path.toLowerCase()
  if (lower.endsWith(".map") || path.includes("..") || path.includes("\\") || path.includes("\0")) return notFound()

  // The two searchable pages in a sitemap of their own host; without a day, because none is recorded for them. Nothing is
  // disallowed: a crawler has to read `noindex` on the other pages.
  if (spa === "app" && (path === "/sitemap.xml" || path === "/robots.txt")) {
    const headers = { "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff", ...(production ? {} : { "x-robots-tag": "noindex" }) }
    const [type, text] = path === "/robots.txt"
      ? ["text/plain", `User-agent: *\nAllow: /\nSitemap: ${url.origin}/sitemap.xml\n`]
      : ["application/xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${production ? Object.keys(SEARCHABLE).map((p) => `<url><loc>${url.origin}${p}</loc></url>`).join("") : ""}</urlset>\n`]
    return new Response(request.method === "HEAD" ? null : text, { headers: { ...headers, "content-type": `${type}; charset=utf-8` } })
  }

  if (path !== "/index.html" && STATIC_FILE.test(path)) {
    const res = await assets.fetch(new Request(new URL(`/${spa}${path}`, url.origin), { method: request.method }))
    if (res.status !== 200) return notFound()
    return withHeaders(res, path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "public, max-age=300", spa)
  }
  if (path.startsWith("/assets/")) return notFound()

  // Client-side route (incl. `/` and `/index.html`): always the shell, never cached long.
  // SSR wide-mode: stamp `data-shell-wide="1"` on `<html>` when the host-only `gx_wide=1` cookie is set so first paint
  // has zero layout shift from 1440 px to full width. Both GET and HEAD use the rewritten response so ETag/length match.
  const isWide = WIDE_COOKIE.test(request.headers.get("cookie") ?? "")
  const page = production && spa === "app" && Object.hasOwn(SEARCHABLE, path) ? SEARCHABLE[path] : undefined
  const rewrite = isWide || page !== undefined
  const shell = await assets.fetch(new Request(new URL(`/${spa}/index.html`, url.origin), { method: rewrite ? "GET" : request.method }))
  if (shell.status !== 200) return new Response("Aplikasi belum dibangun", { status: 503, headers: { "cache-control": "no-store" } })
  if (rewrite) {
    let html = await shell.text()
    if (isWide && !html.includes("data-shell-wide=")) html = html.replace(/<html(?=[\s>])/i, '$& data-shell-wide="1"')
    if (page) html = searchableHead(html, url.origin, path, page)
    const headers = new Headers({ "content-type": shell.headers.get("content-type") ?? "text/html; charset=utf-8" })
    const res = withHeaders(new Response(request.method === "HEAD" ? null : html, { status: 200, headers }), "no-cache", spa, true)
    if (page) res.headers.delete("x-robots-tag")
    return res
  }
  return withHeaders(shell, "no-cache", spa, true)
}
