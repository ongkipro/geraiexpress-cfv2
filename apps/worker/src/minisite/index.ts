// `<slug>.geraimitra.com` mini-site (TASK-501, TASK-876, TASK-878, DEC-207, DEC-389). Routes:
//   GET  /                 gerai profile (no forms, no Kirim dari Rumah in body) — POST / kept for cached ongkir forms
//   GET  /ongkir           Cek Ongkir (publish prices only) — POST /ongkir runs the quote (Turnstile + IP limit)
//   GET  /kirim            Kirim dari Rumah brief (302 to /kirim/isi when handoff params are valid) — POST /kirim kept
//   GET  /kirim/isi        Kirim dari Rumah form (noindex) — POST /kirim/isi creates a 48 h QR pre-booking
//   GET  /kirim/:slug      the QR card for a pre-booking
//   GET  /lacak[?q=]       privacy-safe tracking — POST /lacak/:slug/buka is the 4-digit recipient-phone gate
//   GET  /area?q=          area search for the forms (KV-cached public lookup)
//   GET  /logo, /foto/:n   the outlet's own logo and photos (this host's tenant only)
//   GET  /couriers/<k>.svg courier logos from the app bundle (strict allow-list)
//   GET  /robots.txt, /sitemap.xml, /manifest.webmanifest, /favicon.ico
// Tenant comes only from the classified host (never from the request). No cookies are set or read here.
import { BOOKING_BRIEF, cutoffToday, openState, situsAbout, SITUS_COLORS, situsFaq, situsSeo, situsServices, SITUS_STEPS, situsTagline, type Situs, type SitusFacts } from "@gx/domain/situs"
import { parseWeight } from "@gx/domain/weight"
import { qrSvg } from "@gx/thermal-print"
import { platformOf } from "../bulk/service"
import { DEMO_READ_ONLY_MESSAGE, isDemoTenantSlug } from "../demo/constants"
import { vaultFor } from "../do/gerai-vault/stub"
import type { PublicTrack } from "../do/gerai-vault"
import { parseDraft } from "../do/gerai-vault/minisite"
import { publicAreaSearch } from "../couriers/area-route"
import { hit } from "../auth/throttle"
import { checkTurnstile, turnstileDev } from "../auth/turnstile"
import { ipHash } from "../http/request"
import { escapeHtml as e, notFoundHtml } from "../http/pages"
import { AppError } from "../http/envelope"
import { platformHostOf } from "../host/lookup"
import { billedWeightGram, parseQuoteInput, publicListIncomplete, runQuote } from "../pricing/quote/service"
import { CARGO_BELOW_MINIMUM, CARGO_TOO_LIGHT_MESSAGE, goodsValueNote, notIncludedNote, PUBLIC_DECLARED_VALUE_IDR, RATES_INCOMPLETE_NOTE } from "../pricing/quote/messages"
import { medals } from "../pricing/quote/engine"
import { district } from "@gx/domain/geo"
import { kartu, kartuOf } from "./kartu"
import { activeCatalog, mergeCouriers, type CourierRow } from "../couriers/catalog"
import { COD_SCRIPT, COURIER_KEYS, COURIER_LOGOS, courierImg, formatTime, hoursHtml, ICONS, KIRIM_PROGRESS_SCRIPT, LACAK_SCRIPT, LOKET_SCRIPT, mapUrl, ONGKIR_SCRIPT, onTenantZone, openStateText, page, rp, safePhotoPath, servicesSection, shopfrontSvg, splitArea, todayHoursText, turnstile, TURNSTILE_SCRIPT, wa, type Outlet, type Shell } from "./html"

// `canonicalHost` = the gerai's custom domain once active and probed, else `<slug>.<zone>` (spec 11 §5 step 6).
type Ctx = { tenantId: string; tenantSlug: string; host: string; canonicalHost?: string }

const NOINDEX = '<meta name="robots" content="noindex">'

/** Only production may be indexed: a staging or local copy of a gerai's site must never compete with the real one. A page
 *  whose own meta says noindex says the same here (visitor text is escaped, so only our markup can match). */
// `frame-ancestors`: no other site may show the gerai's forms inside its own page.
const PAGE_HEADERS = { "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "content-security-policy": "frame-ancestors 'none'; base-uri 'none'; object-src 'none'" }
const html = (env: Env, body: string, status = 200, cache = "no-store", extra?: Record<string, string>) => new Response(body, { status, headers: { ...PAGE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": cache, "x-robots-tag": env.GX_ENV === "production" && status === 200 && !body.includes(NOINDEX) ? "all" : "noindex", ...extra } })

/** On a gerai's own domain, the same page on its tenant-zone host (always covered by the Turnstile widget); null there. Both
 *  names come from the classified D1 host row, never from the request. */
function altPage(env: Env, c: Ctx, path: string): string | null {
  if (onTenantZone(c.host, env.TENANT_ZONE)) return null
  const port = env.GX_ENV === "local" && c.host.includes(":") ? `:${c.host.split(":")[1]}` : ""
  return `${env.GX_ENV === "local" ? "http" : "https"}://${platformHostOf(env, c.tenantSlug)}${port}${path}`
}

/** The tracking page there. ADR-0005: never for a dropship shipment, because the gerai's slug would name the outlet. */
const altTrack = (env: Env, c: Ctx, t: PublicTrack): string | null => (t.maskedOutlet ? null : altPage(env, c, `/lacak?q=${t.inv.toUpperCase()}`))

/** Routed, active gerai without a public profile yet (no outlet, or the object is not provisioned): a neutral page. */
async function preparing(env: Env, c: Ctx): Promise<Response> {
  const t = await env.DB.prepare("SELECT name FROM tenants WHERE id = ?").bind(c.tenantId).first<{ name: string }>()
  const name = e(t?.name ?? c.tenantSlug)
  return html(
    env,
    `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${NOINDEX}<title>Gerai ${name}</title>
<style>html{font-size:16px;color-scheme:light}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0F172A;background:#fff;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}main{max-width:440px;text-align:center}h1{font-size:24px;font-weight:700;line-height:1.15;letter-spacing:-.02em;margin:0 0 8px}p{font-size:16px;color:#475569;line-height:1.5;margin:0}@media(min-width:720px){body{padding:24px}}</style>
</head><body><main><h1>Gerai ${name}</h1><p>Halaman gerai ini sedang disiapkan. Silakan datang langsung ke gerai.</p></main></body></html>`,
  )
}

async function shell(env: Env, c: Ctx, tab: Shell["tab"], title: string, description: string | ((place: string) => string), path: string, noindex = false): Promise<Shell | null> {
  const p = await vaultFor(env, c.tenantId).minisiteShell(c.tenantId, (await platformOf(env, c.tenantId)).maskingEnabled)
  if (!p.ok || !p.value) return null
  const outlet: Outlet = p.value
  const apex = env.PLATFORM_APEX
  const area = district(outlet.area)
  const place = [outlet.name, area].filter(Boolean).join(", ")
  return {
    host: c.host,
    brandOrigin: env.GX_ENV === "local" ? `http://${apex}${c.host.includes(":") ? `:${c.host.split(":")[1]}` : ""}` : `https://${env.GX_ENV === "staging" ? `staging.${apex}` : apex}`,
    outlet,
    tab,
    title: `${title} - ${outlet.name}`,
    description: typeof description === "string" ? description : description(place),
    canonical: `https://${c.canonicalHost ?? c.host}${path}`,
    noindex,
    // Locally with Cloudflare's always-pass test keys the widget adds nothing: render a dev token instead, so the
    // pages work offline and in e2e (whose per-client header breaks the third-party script's CORS preflight).
    turnstileSiteKey: turnstileDev(env) ? null : env.TURNSTILE_SITE_KEY || null,
    // Owner 2026-11-18 (DEC-247B): "Didukung jaringan resmi GeraiExpress" on the tenant zone only; a custom domain is pure white-label.
    attribution: onTenantZone(c.host, env.TENANT_ZONE),
    now: Date.now(),
  }
}

/** Title and description of `/` and `/ongkir` from the gerai's own data, the same text the owner sees in `Tampilan di Google`. */
const withSeo = (s: Shell, name: "beranda" | "ongkir", couriers: Awaited<ReturnType<typeof enabledCouriers>>): Shell => {
  const { outlet: o } = s
  const f = factsOf(o, couriers)
  return { ...s, ...situsSeo(name, { name: o.name, area: o.area, street: o.address, couriers: couriers.map((x) => x.name), cod: f.cod, kargo: f.kargo }) }
}

const DIMS_MSG = "Isi panjang, lebar dan tinggi (1–300 cm) atau kosongkan semuanya."

const field = (name: string, label: string, opts: { value?: string; type?: string; hint?: string; error?: string; attrs?: string } = {}) =>
  `<label for="${name}">${label}</label><input id="${name}" name="${name}" type="${opts.type ?? "text"}" value="${e(opts.value ?? "")}"${opts.attrs ?? ""}${opts.error ? ` aria-invalid="true" aria-describedby="${name}-err"` : ""}>${opts.error ? `<p class="err" id="${name}-err">${e(opts.error)}</p>` : opts.hint ? `<p class="hint">${e(opts.hint)}</p>` : ""}`

const areaField = (prefix: string, label: string, v: Record<string, string>, error?: string) =>
  `${field(`${prefix}Text`, label, { value: v[`${prefix}Label`] ?? v[`${prefix}Text`] ?? "", hint: "Ketik minimal 3 huruf, lalu pilih dari daftar.", error, attrs: ` data-area="${prefix}" autocomplete="off" placeholder="Masukkan kecamatan" required` })}<input type="hidden" id="${prefix}Id" name="${prefix}Id" value="${e(v[`${prefix}Id`] ?? "")}"><input type="hidden" id="${prefix}Label" name="${prefix}Label" value="${e(v[`${prefix}Label`] ?? "")}">`

/** Couriers this gerai actually offers (catalog active ∩ not disabled in its prefs), with a known logo. */
async function enabledCouriers(env: Env, tenantId: string): Promise<CourierRow[]> {
  const [catalog, prefs] = await Promise.all([activeCatalog(env.DB), vaultFor(env, tenantId).courierPrefs(tenantId)])
  if (!prefs.ok) return []
  return mergeCouriers(catalog, prefs.value).filter((c) => c.enabled && COURIER_LOGOS[c.courierCode])
}

const factsOf = (o: Outlet, couriers: CourierRow[]): SitusFacts => {
  const offers = couriers.flatMap((x) => x.services)
  return { packing: o.hasPacking, qris: o.hasQris, cod: offers.some((x) => x.cod), kargo: offers.some((x) => x.serviceClass === "cargo") }
}

const cutoffLineOf = (situs: Situs, now: number) => {
  const cutoff = cutoffToday(situs, now)
  if (!cutoff) return ""
  return `<p class="cutoff">${ICONS.clock}<span>Diantar sebelum ${formatTime(cutoff)} ${situs.zone}, berangkat hari itu juga</span></p>`
}

const fromLine = (o: Outlet, map: string | null) => {
  const label = [o.address, district(o.area)].filter(Boolean).join(", ") || o.name
  return `<p class="from-line"><span>${ICONS.lokasi}<span>Dari: <strong>${e(label)}</strong>${map ? ` <a href="${e(map)}" target="_blank" rel="noopener">Petunjuk Arah</a>` : ""}</span></span></p>`
}

const ilustImg = (name: "loket" | "packing" | "serah", alt: string, opts: { eager?: boolean; cls?: string; sizes: string }) =>
  `<figure class="ilust${opts.cls ? ` ${opts.cls}` : ""}"><img src="/gambar/${name}-640.webp" srcset="/gambar/${name}-640.webp 640w,/gambar/${name}-1200.webp 1200w" sizes="${opts.sizes}" width="640" height="427" alt="${e(alt)}"${opts.eager ? ' fetchpriority="high"' : ' loading="lazy"'}><figcaption>Ilustrasi</figcaption></figure>`

// ---- Beranda (DEC-389: local profile, address card, Cek Ongkir & Cek Resi shortcuts; zero forms, zero Kirim in body) ---

async function beranda(env: Env, c: Ctx): Promise<Response> {
  const [base, couriers] = await Promise.all([
    shell(env, c, "beranda", "Profil Gerai", "", "/"),
    enabledCouriers(env, c.tenantId),
  ])
  if (!base) return preparing(env, c)
  const s = withSeo(base, "beranda", couriers)
  const o = s.outlet
  const situs = o.situs
  const facts = factsOf(o, couriers)
  const now = s.now ?? Date.now()
  const st = openState(situs, now)
  const kec = district(o.area)
  const areaParts = splitArea(o.area)
  const map = mapUrl(o)
  const stateBadge = st ? `<span class="state ${st.open ? "open" : "closed"}"><i aria-hidden="true"></i>${e(openStateText(st))}</span>` : ""
  const h1 = kec ? `Kirim paket di ${kec}` : `Kirim paket dari ${o.name}`
  const weekHours = hoursHtml(situs, now)
  const hoursLine = todayHoursText(situs, o.openingHours, now)
  const hrsBlock = hoursLine
    ? weekHours
      ? `<details class="hrs-fold"><summary class="addr-hrs">${ICONS.clock}<span>${e(hoursLine)}</span></summary>${weekHours}</details>`
      : `<p class="addr-hrs">${ICONS.clock}<span>${e(hoursLine)}</span></p>`
    : ""
  const copyAddr = [o.address, o.area].filter(Boolean).join(", ")
  const hasAddrCard = Boolean(o.address || areaParts.sub || areaParts.city || situs.landmark || hoursLine || map || o.whatsapp)
  const addrLines = o.address || areaParts.sub || areaParts.city
    ? `<div class="addr-row">${ICONS.lokasi}<div>${o.address ? `<p class="addr-street">${e(o.address)}</p>` : ""}${areaParts.sub ? `<p class="addr-line">${e(areaParts.sub)}</p>` : ""}${areaParts.city ? `<p class="addr-line">${e(areaParts.city)}</p>` : ""}</div></div>`
    : ""
  const addrCard = hasAddrCard
    ? `<div class="addr-card" role="group" aria-label="Alamat gerai">${stateBadge}${addrLines}${situs.landmark ? `<p class="addr-mark">${ICONS.flag}<span>Patokan: <mark class="mk">${e(situs.landmark)}</mark></span></p>` : ""}${hrsBlock}${map || copyAddr || o.whatsapp ? `<div class="addr-acts"${copyAddr ? ` data-copy-addr="${e(copyAddr)}"` : ""}>${map ? `<a class="btn pri" href="${e(map)}" target="_blank" rel="noopener">${ICONS.lokasi}Petunjuk Arah</a>` : ""}${o.whatsapp ? `<a class="btn quiet" href="${e(wa(o.whatsapp))}" rel="noopener">${ICONS.wa}WhatsApp</a>` : ""}</div>` : ""}</div>`
    : `<div class="addr-card" role="group" aria-label="Alamat gerai">${stateBadge}<p class="addr-street">${e(o.name)}</p><p class="addr-line">Alamat gerai belum dilengkapi. Cek ongkir atau cek resi langsung dari papan di atas.</p></div>`
  const safePhotos = o.photos.map(safePhotoPath).filter((x): x is string => Boolean(x)).slice(0, 3)
  const heroMedia = safePhotos[0]
    ? `<img class="hero-img" src="${e(safePhotos[0])}" alt="Foto ${e(o.name)}" width="800" height="500" fetchpriority="high">`
    : `<figure class="ilust">${shopfrontSvg(o.name, kec, st)}<figcaption>Ilustrasi</figcaption></figure>`
  const loket = `<div class="loket" data-loket><div class="loket-sw" role="group" aria-label="Pilihan layanan loket"><a class="loket-ch" id="tab-datang" href="#panel-datang" data-ch="datang" aria-current="true">${ICONS.lokasi}<span>Datang ke Gerai</span></a><a class="loket-ch" id="tab-ongkir" href="/ongkir" data-ch="ongkir">${ICONS.ongkir}<span>Cek Ongkir</span></a><a class="loket-ch" id="tab-resi" href="/lacak" data-ch="resi">${ICONS.lacak}<span>Cek Resi</span></a></div><div class="loket-stage"><div class="loket-pane" id="panel-datang" data-pane="datang">${addrCard}</div></div></div>`
  const hero = `<section class="hero-band"><div class="wrap phero"><div class="pcopy"><h1>${e(h1)}</h1><p class="tagline">${e(situsTagline(situs))}</p></div>${loket}<div class="hero-media">${heroMedia}</div></div></section>`
  const svcData = (x: CourierRow) => x.services.map((sv) => `${sv.name}|${sv.serviceClass === "cargo" ? "K" : "R"}|${sv.cod ? "1" : "0"}`).join(";")
  const strip = situs.showCouriers !== false && couriers.length
    ? `<div class="wrap"><section class="sec" aria-labelledby="eksp"><h2 id="eksp">Ekspedisi di gerai ini</h2><ul class="strip" data-n="${couriers.length}">${couriers.map((x) => `<li data-cname="${e(x.name)}" data-csvc="${e(svcData(x))}">${courierImg(x.courierCode)}</li>`).join("")}</ul></section></div>`
    : ""
  const servicesList = servicesSection(situsServices(situs, facts))
  const services = servicesList ? `<div class="wrap">${servicesList}</div>` : ""
  const hasOwnerPhotos = safePhotos.length > 0
  const howIcons = [ICONS.kirim, ICONS.compare, ICONS.scale]
  const howList = `<ol class="how${hasOwnerPhotos ? "" : " stack"}">${SITUS_STEPS.map((x, i) => `<li><i>${howIcons[i]}</i><div><b>${x.t}</b><span>${x.d}</span></div></li>`).join("")}</ol>`
  const how = hasOwnerPhotos
    ? `<div class="wrap"><section class="sec" aria-labelledby="cara"><h2 id="cara">Cara kirim</h2>${howList}</section></div>`
    : `<div class="wrap"><section class="sec" aria-labelledby="cara"><div class="cara-grid"><div><h2 id="cara">Cara kirim</h2>${howList}</div>${ilustImg("serah", "Ilustrasi: pelanggan menyerahkan paket di loket", { cls: "cara-ilust", sizes: "(min-width:860px) 460px,1px" })}</div></section></div>`
  const otherPhotos = safePhotos.slice(1)
  const aboutText = situsAbout(situs, { name: o.name, place: kec, couriers: couriers.map((x) => x.name), kargo: facts.kargo })
  // The gerai's own photos are what a visitor recognises on arrival: their own section, right after the services.
  const gallery = otherPhotos.length
    ? `<div class="wrap"><section class="sec" id="suasana" aria-labelledby="suasana-h"><h2 id="suasana-h">Suasana gerai</h2><div class="photos-sub n${otherPhotos.length}">${otherPhotos.map((src, i) => `<img src="${e(src)}" alt="Foto ${e(o.name)} ${i + 2}" width="800" height="500" loading="lazy">`).join("")}</div></section></div>`
    : ""
  const aboutMedia = ilustImg("packing", "Ilustrasi: petugas membungkus paket", { cls: "about-ilust", sizes: "(min-width:820px) 480px,1px" })
  const about = `<div class="wrap"><section class="sec" id="tentang" aria-labelledby="tentang-h"><div class="about-grid"><div class="about-copy"><h2 id="tentang-h">Tentang gerai</h2><p>${e(aboutText)}</p></div>${aboutMedia}</div></section></div>`
  const packing = situs.showPacking && o.packing.length
    ? `<div class="wrap"><section class="sec" aria-labelledby="pack-h"><h2 id="pack-h">Harga packing</h2><ul class="plist" data-n="${o.packing.length}">${o.packing.map((it) => `<li><span>${e(it.name)}</span><span class="num">${rp(it.priceIdr)}</span></li>`).join("")}</ul></section></div>`
    : ""
  const questions = situsFaq(situs, facts)
  const faqSection = questions.length
    ? `<div class="wrap"><section class="sec" aria-labelledby="faq-h"><h2 id="faq-h">Tanya Jawab</h2><div class="faqs">${questions.map((it) => `<details class="faq-item"><summary>${e(it.q)}</summary><p>${e(it.a)}</p></details>`).join("")}</div></section></div>`
    : ""
  return html(
    env,
    page({ ...s, noForm: true }, hero, LOKET_SCRIPT, strip + services + gallery + how + about + packing + faqSection),
    200,
    couriers.length ? `public, max-age=${st ? 60 : 300}` : "no-store",
  )
}

// ---- Cek Ongkir -----------------------------------------------------------------------------------------------

const dimField = (name: string, label: string, v: Record<string, string>) => `<input id="${name}" name="${name}" value="${e(v[name] ?? "")}" inputmode="numeric" maxlength="3" pattern="[0-9]{1,3}" data-msg-invalid="Isi ukuran dalam cm, 1–300." aria-label="${label}" placeholder="${label[0]}">`

async function ongkir(env: Env, c: Ctx, request: Request): Promise<Response> {
  const [base, couriers] = await Promise.all([
    shell(env, c, "ongkir", "Cek Ongkir", "", "/ongkir"),
    enabledCouriers(env, c.tenantId),
  ])
  if (!base) return preparing(env, c)
  const s = withSeo(base, "ongkir", couriers)
  let v: Record<string, string> = { weight: "1000", svc: "regular" }
  let result = ""
  let errors: Record<string, string> = {}
  let refused = false
  if (request.method === "POST") {
    const f = await request.formData()
    // One lookup for everything (last value wins); only the redisplayed copy is capped at 200 characters.
    const raw: Record<string, string> = Object.fromEntries([...f.entries()].map(([k, x]) => [k, String(x)]))
    v = Object.fromEntries(Object.entries(raw).map(([k, x]) => [k, x.slice(0, 200)]))
    refused = !(await checkTurnstile(env, f.get("cf-turnstile-response"), request))
    if (refused) errors.form = "Verifikasi keamanan gagal. Muat ulang halaman lalu coba lagi."
    else {
      const ip = await ipHash(env.AUTH_SESSION_PEPPER, request)
      const lim = await hit(env.DB, `ms-quote:${ip}`, 20, 60_000, Date.now())
      if (!lim.allowed) errors.form = "Terlalu banyak cek ongkir. Coba lagi sebentar lagi."
      else {
        const o = await vaultFor(env, c.tenantId).defaultOutlet(c.tenantId)
        const origin = o.ok ? o.value?.areaId : null
        if (!origin) errors.form = "Gerai ini belum siap menerima cek ongkir online."
        else {
          try {
            const svc = v.svc === "cargo" ? "cargo" : "regular"
            // P×L×T exactly as submitted (untrimmed, uncapped, the browser's `[0-9]{1,3}`): none, or all three 1..300.
            // `020` is 20; ` 40 `, `-20`, `1.5`, `0`, a suffix past the display cap and a repeated field are refused.
            const keys = ["lengthCm", "widthCm", "heightCm"] as const
            const dims = keys.map((k) => raw[k] ?? "")
            const repeated = keys.some((k) => f.getAll(k).length > 1)
            if (repeated || (dims.some(Boolean) && !dims.every((x) => /^\d{1,3}$/.test(x) && Number(x) >= 1 && Number(x) <= 300))) throw new AppError(422, "INVALID_QUOTE", DIMS_MSG, { dims: DIMS_MSG })
            const input = parseQuoteInput({ destinationAreaId: v.destId, weightGram: parseWeight(v.weight ?? "", v.unit === "kg" ? "kg" : "gram"), mode: "none", declaredValueIdr: PUBLIC_DECLARED_VALUE_IDR, lengthCm: dims[0] ? Number(dims[0]) : "", widthCm: dims[1] ? Number(dims[1]) : "", heightCm: dims[2] ? Number(dims[2]) : "" }, origin)
            const q = await runQuote(env, c.tenantId, input, Date.now(), { rateKey: `ms-quote:${c.tenantId}`, perMinute: 60, publicPage: true })
            const ofClass = q.cards.filter((x) => x.serviceClass === svc)
            const incomplete = publicListIncomplete(ofClass)
            const cards = ofClass.filter((x) => x.available).sort((a, b) => a.flow.counterDueIdr - b.flow.counterDueIdr)
            // No badge for a lone courier, nor while a cheaper or faster one may be missing from the list.
            const best = cards.length > 1 && !incomplete ? medals(cards, "none") : null
            const ask = goodsValueNote(cards.map((x) => x.courierCode))
            const kg = (g: number) => `${(g / 1000).toLocaleString("id-ID")} kg`
            const tooLight = svc === "cargo" && !cards.length && ofClass.some((x) => x.unavailableReason === CARGO_TOO_LIGHT_MESSAGE)
            const belowMin = svc === "cargo" && !cards.length && ofClass.some((x) => x.unavailableReason?.startsWith(CARGO_BELOW_MINIMUM))
            result = `<div class="out" id="hasil">${
              cards.length
                ? `<h2>Ongkir ${svc === "cargo" ? "Kargo" : "Reguler"} ke ${e(v.destLabel ?? "")}</h2><ul class="rates">${cards
                    .map((x) => {
                      const tags = [x.eta ?? "", billedWeightGram(x) > input.actualWeightGram ? `dihitung ${kg(billedWeightGram(x))}` : ""].filter(Boolean).map((t) => e(t))
                      if (best?.termurah === x.serviceCode) tags.push('<span class="best">Termurah</span>')
                      if (best?.tercepat === x.serviceCode) tags.push('<span class="best">Tercepat</span>')
                      return `<li><span class="clogo">${courierImg(x.courierCode, true)}</span><span class="rn">${e(x.name.startsWith(x.courierName.split(" ")[0]!) ? x.name : `${x.courierName} · ${x.name}`)}<span class="tag">${tags.join(" · ")}</span></span><span class="num">${rp(x.P)}</span></li>`
                    })
                    .join("")}</ul><p class="hint">Harga publik ekspedisi untuk ${kg(input.actualWeightGram)}${input.dims ? ` (${input.dims.lengthCm}×${input.dims.widthCm}×${input.dims.heightCm} cm)` : ""}. ${notIncludedNote(s.outlet.counterFeeIdr)}${ask ? ` ${ask}` : ""}${incomplete ? ` ${RATES_INCOMPLETE_NOTE}` : ""} Harga akhir dihitung ulang di kasir saat paket ditimbang.</p>${s.outlet.situs.booking === true ? `<div class="row"><a class="btn soft" href="/kirim/isi?weight=${input.actualWeightGram}">Isi Alamat dari Rumah</a></div>` : ""}`
                : `<p class="err">${tooLight ? "Kargo untuk paket mulai 5 kg (berat asli atau berat volume). Pilih Reguler untuk paket lebih ringan." : belowMin ? "Berat paket masih di bawah batas minimal kargo untuk rute ini. Pilih Reguler untuk paket ini." : "Belum ada ekspedisi yang melayani rute ini dari gerai."}</p>`
            }</div>`
          } catch (err) {
            if (err instanceof AppError) errors = { ...err.fieldErrors, form: Object.keys(err.fieldErrors).length ? "" : err.userMessage }
            else errors.form = "Cek ongkir gagal. Coba lagi."
          }
        }
      }
    }
  }
  const radio = (name: string, value: string, label: string, on: boolean) => `<label><input type="radio" name="${name}" value="${value}"${on ? " checked" : ""}> ${label}</label>`
  const situs: Situs = s.outlet.situs
  const facts = factsOf(s.outlet, couriers)
  const now = s.now ?? Date.now()
  const st = openState(situs, now)
  const stateBadge = st ? `<span class="state ${st.open ? "open" : "closed"}"><i aria-hidden="true"></i>${e(openStateText(st))}</span>` : ""
  const largeOpen = Boolean(v.lengthCm || v.widthCm || v.heightCm || errors.dims || v.svc === "cargo")
  // The form posts to `/ongkir#hasil`: the prices, or without them this card, whose top says why.
  const map = mapUrl(s.outlet)
  const form = `<div class="card"${result ? "" : ' id="hasil"'}><form method="post" action="/ongkir#hasil">
<h2>Data paket</h2>
${errors.form ? `<p class="err" role="alert">${e(errors.form)}</p>` : Object.values(errors).some(Boolean) ? `<p class="err" role="alert">Periksa kembali isian yang ditandai.</p>` : ""}
${areaField("dest", "Kecamatan tujuan", v, errors.destinationAreaId)}
<div class="grid2 pair"><div>${field("weight", "Berat paket", { value: v.weight, attrs: ' placeholder="Isi berat" inputmode="decimal" required pattern="[0-9]+([.,][0-9]+)?" data-msg-invalid="Isi berat dengan angka, contoh 1000 atau 1,5."', error: errors.weightGram })}</div>
<fieldset><legend>Satuan</legend><div class="seg unit">${radio("unit", "g", "gram", v.unit !== "kg")}${radio("unit", "kg", "kg", v.unit === "kg")}</div></fieldset></div>
<details class="fold"${largeOpen ? " open" : ""}><summary><span class="fsum">${ICONS.ruler}Paket besar?</span> <span>Ukuran${facts.kargo ? " &amp; Kargo" : ""}</span></summary><div class="fold-body">
<fieldset><legend>Ukuran paket, P × L × T cm (opsional)</legend><div class="dims">${dimField("lengthCm", "Panjang (cm)", v)}<span aria-hidden="true">×</span>${dimField("widthCm", "Lebar (cm)", v)}<span aria-hidden="true">×</span>${dimField("heightCm", "Tinggi (cm)", v)}</div>
${errors.dims ? `<p class="err" role="alert">${e(errors.dims)}</p>` : `<p class="hint">Untuk paket besar tapi ringan: ongkir memakai berat volume bila lebih besar.</p>`}</fieldset>
${facts.kargo ? `<fieldset><legend>Layanan</legend><div class="seg">${radio("svc", "regular", "Reguler", v.svc !== "cargo")}${radio("svc", "cargo", "Kargo (mulai 5 kg, Non-COD)", v.svc === "cargo")}</div></fieldset>` : ""}
</div></details>
<div class="row"><button class="btn pri" type="submit">Hitung Ongkir</button></div>
${turnstile(s.turnstileSiteKey, altPage(env, c, "/ongkir"), refused)}</form>
${result}</div>`
  const kec = district(s.outlet.area)
  const ongkirH1 = kec ? `Cek ongkir pengiriman dari ${kec}` : "Cek ongkir pengiriman"
  const leadPts = `<ul class="lead-pts"><li>${ICONS.check}<span>Harga publik resmi dari ekspedisi</span></li>${facts.kargo ? `<li>${ICONS.check}<span>Tersedia Reguler dan Kargo (mulai 5 kg)</span></li>` : ""}<li>${ICONS.check}<span>Harga akhir dihitung ulang di loket</span></li></ul>`
  const leadStrip = situs.showCouriers !== false && couriers.length ? `<ul class="lead-strip" data-n="${couriers.length}" aria-label="Ekspedisi yang tersedia">${couriers.map((x) => `<li>${courierImg(x.courierCode)}</li>`).join("")}</ul>` : ""
  const oHead = `<div class="o-head"><h1>${e(ongkirH1)}</h1><div class="o-facts">${fromLine(s.outlet, null)}${stateBadge || map ? `<div class="o-now">${stateBadge}${map ? `<a href="${e(map)}" target="_blank" rel="noopener">Petunjuk Arah</a>` : ""}</div>` : ""}${cutoffLineOf(situs, now)}</div></div>`
  const oMeta = `<div class="o-meta">${leadPts}${leadStrip}</div>`
  const body = `<section class="hero-band"><div class="wrap hero">${oHead}${form}${oMeta}</div></section>`
  return html(env, page(request.method === "POST" ? { ...s, noShare: true } : s, body, LOKET_SCRIPT + ONGKIR_SCRIPT + TURNSTILE_SCRIPT(s.turnstileSiteKey)), errors.form || Object.keys(errors).length ? 422 : 200, request.method === "GET" && couriers.length ? `public, max-age=${st ? 60 : 300}` : "no-store")
}

// ---- Kirim dari Rumah -----------------------------------------------------------------------------------------

/**
 * DEC-251D: `Isi Alamat dari Rumah` from a Cek Ongkir result carries the destination and weight. Only well-formed values
 * prefill the form (a 24-hex Mengantar area id with its label, ≤ 120 chars; 10..100000 g); anything else is ignored.
 */
export function handoff(q: URLSearchParams): { weight: string; recipientId: string; recipientLabel: string } {
  const id = q.get("destId") ?? ""
  const label = (q.get("destLabel") ?? "").trim().slice(0, 120)
  const okArea = /^[0-9a-f]{24}$/.test(id) && label !== ""
  const w = q.get("weight") ?? ""
  const okWeight = /^[1-9][0-9]{1,5}$/.test(w) && Number(w) >= 10 && Number(w) <= 100_000
  return { weight: okWeight ? w : "1000", recipientId: okArea ? id : "", recipientLabel: okArea ? label : "" }
}

function kirimClosed(env: Env, s: Shell, status: number): Response {
  const o = s.outlet
  const st = openState(o.situs, s.now ?? Date.now())
  const where = [o.address, o.area].filter(Boolean).join(", ")
  const map = mapUrl(o)
  const body = `<div class="card"><h1>Kirim langsung di gerai</h1><p>Gerai ini menerima paket langsung di loket. Silakan bawa paket Anda ke ${e(o.name)}.</p>${st ? `<p><span class="state ${st.open ? "open" : "closed"}"><i aria-hidden="true"></i>${e(openStateText(st))}</span></p>` : ""}${where ? `<p><strong>${e(where)}</strong>${o.situs.landmark ? `<br><span class="hint">Patokan: ${e(o.situs.landmark)}</span>` : ""}</p>` : ""}${!st && o.openingHours ? `<p class="hint">Buka ${e(o.openingHours)}</p>` : ""}<div class="row">${map ? `<a class="btn pri" href="${e(map)}" target="_blank" rel="noopener">${ICONS.lokasi}Petunjuk Arah</a>` : ""}${o.whatsapp ? `<a class="btn soft" href="${e(wa(o.whatsapp))}" rel="noopener">${ICONS.wa}Chat WhatsApp Gerai</a>` : ""}<a class="btn plain" href="/ongkir">Cek Ongkir</a></div></div>`
  // Booking is off here: no search engine should list a page about a service this gerai does not offer.
  return html(env, page({ ...s, noForm: true, noindex: true, title: `Kirim Langsung di Gerai - ${o.name}`, description: `Bawa paket langsung ke ${o.name}. Paket diterima di loket.`, wa: false }, body), status)
}

async function kirimBrief(env: Env, c: Ctx, url: URL): Promise<Response> {
  const s = await shell(env, c, "kirim", BOOKING_BRIEF.title, (at) => `${BOOKING_BRIEF.line} Siapkan data paket sebelum ke ${at}.`, "/kirim")
  if (!s) return preparing(env, c)
  if (s.outlet.situs.booking !== true) return kirimClosed(env, s, 200)
  const carry = handoff(url.searchParams)
  if (carry.recipientId) {
    const qs = new URLSearchParams({ destId: carry.recipientId, destLabel: carry.recipientLabel, weight: carry.weight })
    return new Response(null, { status: 302, headers: { location: `/kirim/isi?${qs}`, "cache-control": "no-store" } })
  }
  const map = mapUrl(s.outlet)
  const steps = `<ol class="bsteps" aria-label="Langkah kirim dari rumah">${BOOKING_BRIEF.steps.map((x) => `<li><div><b>${e(x.t)}</b><span>${e(x.d)}</span></div></li>`).join("")}</ol>`
  const prepare = `<section class="brief-box" aria-labelledby="prep-h"><h2 id="prep-h">Yang perlu disiapkan</h2><ul class="blist">${BOOKING_BRIEF.prepare.map((x) => `<li>${ICONS.check}<span>${e(x)}</span></li>`).join("")}</ul></section>`
  const notes = `<section class="brief-box" aria-labelledby="note-h"><h2 id="note-h">Catatan penting</h2><ul class="blist">${BOOKING_BRIEF.notes.map((x) => `<li>${ICONS.info}<span>${e(x)}</span></li>`).join("")}</ul></section>`
  const body = `<section class="hero-band brief-band"><div class="wrap">${fromLine(s.outlet, map)}<h1>${e(BOOKING_BRIEF.title)}</h1><p>${e(BOOKING_BRIEF.line)}</p>${steps}<div class="brief-acts"><a class="btn pri" href="/kirim/isi">${e(BOOKING_BRIEF.start)}</a><a class="btn white" href="/ongkir">Cek Ongkir</a></div></div></section><div class="wrap"><div class="brief-grid">${prepare}${notes}</div></div>`
  return html(env, page({ ...s, noForm: true, band: true }, body))
}

async function kirimForm(env: Env, c: Ctx, request: Request, url: URL): Promise<Response> {
  const s = await shell(env, c, "kirim", "Kirim dari Rumah", (at) => `Isi data paket dari rumah, dapatkan kode QR, lalu tunjukkan ke kasir ${at}.`, "/kirim/isi", true)
  if (!s) return preparing(env, c)
  if (s.outlet.situs.booking !== true) return kirimClosed(env, s, request.method === "POST" ? 403 : 200)
  let v: Record<string, string> = { ...handoff(url.searchParams), cod: "0" }
  let errors: Record<string, string> = {}
  let refused = false
  if (request.method === "POST") {
    const f = await request.formData()
    v = Object.fromEntries([...f.entries()].map(([k, x]) => [k, String(x).slice(0, 300)]))
    if (isDemoTenantSlug(c.tenantSlug)) {
      errors.form = DEMO_READ_ONLY_MESSAGE
    } else {
    const draftInput = {
      cod: v.cod === "1",
      senderName: v.senderName,
      senderPhone: v.senderPhone,
      // Only a gerai that can print the store takes its name (SITE-03): the sender must not count on it.
      senderStore: s.outlet.dropship ? v.senderStore : null,
      recipientName: v.recipientName,
      recipientPhone: v.recipientPhone,
      recipientAreaId: v.recipientId,
      recipientAreaLabel: v.recipientLabel,
      recipientStreet: v.recipientStreet,
      content: v.content,
      weightGram: parseWeight(v.weight ?? "", "gram"),
      codGoodsIdr: Number((v.codGoods ?? "").replace(/\D/g, "")),
    }
    refused = !(await checkTurnstile(env, f.get("cf-turnstile-response"), request))
    if (refused) errors.form = "Verifikasi keamanan gagal. Muat ulang halaman lalu coba lagi."
    else {
      // Validate form fields BEFORE spending the per-IP creation quota so a customer typo doesn't lock them out.
      const precheck = parseDraft(draftInput)
      if (!precheck.ok) errors = precheck.errors
      else {
        const ip = await ipHash(env.AUTH_SESSION_PEPPER, request)
        const lim = await hit(env.DB, `ms-draft:${ip}`, 5, 3600_000, Date.now())
        if (!lim.allowed) errors.form = "Terlalu banyak pengajuan dari jaringan ini. Coba lagi nanti atau langsung datang ke gerai."
        else {
          const r = await vaultFor(env, c.tenantId).createMinisiteDraft(c.tenantId, draftInput, ip)
          if (r.ok) return new Response(null, { status: 303, headers: { location: `/kirim/${r.value.slug}`, "cache-control": "no-store" } })
          errors = r.errors ?? { form: "Gerai sedang tidak bisa menerima pengajuan. Coba lagi nanti." }
        }
      }
    }
    }
  }
  // The other host gets only the destination area and weight (the Cek Ongkir handoff): never names, phones or a street.
  const carry = handoff(new URLSearchParams({ destId: v.recipientId ?? "", destLabel: v.recipientLabel ?? "", weight: String(parseWeight(v.weight ?? "", "gram")) }))
  const alt = altPage(env, c, `/kirim/isi?${new URLSearchParams({ ...(carry.recipientId ? { destId: carry.recipientId, destLabel: carry.recipientLabel } : {}), weight: carry.weight })}`)
  const map = mapUrl(s.outlet)
  const formErrBox = errors.form
    ? `<div class="err-box" role="alert"><p class="err">${e(errors.form)}</p>${s.outlet.whatsapp || map ? `<div class="acts">${s.outlet.whatsapp ? `<a class="btn soft" href="${e(wa(s.outlet.whatsapp))}" rel="noopener">Chat WhatsApp Gerai</a>` : ""}${map ? `<a class="btn white" href="${e(map)}" target="_blank" rel="noopener">Petunjuk Arah</a>` : ""}</div>` : ""}</div>`
    : Object.keys(errors).length
      ? `<p class="err" role="alert">Periksa kembali isian yang ditandai.</p>`
      : ""
  const body = `<div class="card"><form method="post" action="/kirim/isi">
${fromLine(s.outlet, map)}
<h1>Kirim dari Rumah</h1>
<p class="rules"><b>Gratis.</b> Kode berlaku 48 jam, bayar di kasir saat paket ditimbang.</p>
${formErrBox}
<ol class="kprog" aria-label="Bagian formulir"><li><a href="#bagian-1" data-p="1"><b>1</b><span>Pengirim</span></a></li><li><a href="#bagian-2" data-p="2"><b>2</b><span>Penerima</span></a></li><li><a href="#bagian-3" data-p="3"><b>3</b><span>Paket</span></a></li></ol>
<fieldset class="kpart" id="bagian-1"><legend>1. Pengirim</legend><div class="grid2">
<div>${field("senderName", "Nama pengirim", { value: v.senderName, error: errors.senderName, attrs: ' placeholder="Masukkan nama pengirim" autocomplete="name" required minlength="2" maxlength="80"' })}</div>
<div>${field("senderPhone", "No. WhatsApp pengirim", { value: v.senderPhone, error: errors.senderPhone, type: "tel", attrs: ' placeholder="Contoh: 0812-3456-7890" inputmode="tel" autocomplete="tel" required maxlength="20" pattern="[0-9+\\s\\-\\(\\).]{9,20}" data-msg-invalid="Masukkan nomor HP Indonesia, contoh 0812-3456-7890."' })}</div></div>
${s.outlet.dropship ? field("senderStore", "Nama toko (opsional)", { value: v.senderStore, error: errors.senderStore, hint: "Nama toko yang dicetak di label. Kasir memastikannya saat paket ditimbang.", attrs: ' placeholder="Masukkan nama toko" maxlength="60"' }) : ""}</fieldset>
<fieldset class="kpart" id="bagian-2"><legend>2. Penerima</legend><div class="grid2">
<div>${field("recipientName", "Nama penerima", { value: v.recipientName, error: errors.recipientName, attrs: ' placeholder="Masukkan nama penerima" required minlength="2" maxlength="80"' })}</div>
<div>${field("recipientPhone", "No. HP penerima", { value: v.recipientPhone, error: errors.recipientPhone, type: "tel", attrs: ' placeholder="Contoh: 0857-1234-5678" inputmode="tel" required maxlength="20" pattern="[0-9+\\s\\-\\(\\).]{9,20}" data-msg-invalid="Masukkan nomor HP Indonesia, contoh 0857-1234-5678."' })}</div></div>
${areaField("recipient", "Kecamatan penerima", v, errors.recipientAreaId)}
<label for="recipientStreet">Alamat lengkap</label><textarea id="recipientStreet" name="recipientStreet" rows="3" required minlength="5" maxlength="200" placeholder="Nama jalan, nomor rumah, RT/RW, patokan"${errors.recipientStreet ? ' aria-invalid="true" aria-describedby="recipientStreet-err"' : ""}>${e(v.recipientStreet ?? "")}</textarea>${errors.recipientStreet ? `<p class="err" id="recipientStreet-err">${e(errors.recipientStreet)}</p>` : ""}</fieldset>
<fieldset class="kpart" id="bagian-3"><legend>3. Paket</legend>
<fieldset><legend>Jenis kiriman</legend><div class="seg">
<label><input type="radio" name="cod" value="0"${v.cod !== "1" ? " checked" : ""}> Non-COD</label><label><input type="radio" name="cod" value="1"${v.cod === "1" ? " checked" : ""}> COD (bayar di tempat)</label></div></fieldset>
<div class="grid2"><div>${field("content", "Isi paket", { value: v.content, error: errors.content, attrs: ' placeholder="Contoh: baju, sepatu" required minlength="3" maxlength="60"' })}</div>
<div>${field("weight", "Perkiraan berat (gram)", { value: v.weight, error: errors.weightGram, attrs: ' placeholder="Contoh: 1000" inputmode="numeric" required maxlength="6" pattern="[0-9]{2,6}" data-msg-invalid="Isi berat dalam gram, contoh 1000."' })}</div></div>
<div id="codBox">${field("codGoods", "Harga barang COD (Rp)", { value: v.codGoods, error: errors.codGoodsIdr, hint: "Isi hanya untuk kiriman COD: harga barang yang ditagih ke penerima.", attrs: ' placeholder="Contoh: 150000" inputmode="numeric"' })}</div></fieldset>
<div class="row"><button class="btn pri" type="submit">Buat Kode QR</button></div>
${turnstile(s.turnstileSiteKey, alt, refused)}</form></div>`
  return html(env, page(s, body, COD_SCRIPT + KIRIM_PROGRESS_SCRIPT + LOKET_SCRIPT + TURNSTILE_SCRIPT(s.turnstileSiteKey)), Object.keys(errors).length ? 422 : 200)
}

async function kirimCard(env: Env, c: Ctx, slug: string): Promise<Response> {
  const s = await shell(env, c, "kirim", `INV ${slug.toUpperCase()}`, "Kode QR pre-booking kiriman. Tunjukkan ke kasir gerai.", `/kirim/${slug}`, true)
  if (!s) return notFoundHtml(true)
  const t = await vaultFor(env, c.tenantId).minisiteTrack(c.tenantId, slug)
  if (!t.ok) return notFoundHtml(true)
  // Never made, expired and swept codes get the same answer: it does not tell whether this code ever existed.
  if (!t.value)
    return html(
      env,
      page(
        { ...s, noForm: true, canonical: s.canonical.slice(0, s.canonical.lastIndexOf("/")), title: `Kode tidak ditemukan - ${s.outlet.name}`, description: "Kode kiriman tidak ditemukan atau sudah lewat 48 jam." },
        `<div class="card"><h1>Kode tidak ditemukan atau sudah lewat 48 jam</h1><p>Kode QR dari Kirim dari Rumah hanya berlaku 48 jam. Periksa kembali kodenya, atau isi data paket sekali lagi untuk mendapat kode baru.</p><div class="row"><a class="btn pri" href="/kirim/isi">Isi Data Lagi</a></div></div>`,
      ),
      404,
    )
  const inv = slug.toUpperCase()
  // Once the counter has the parcel the QR has done its job. The card also names the outlet, which a store sender's
  // buyer must not see (ADR-0005), so every other INV goes to the tracking page.
  if (!t.value.openPreBooking) return new Response(null, { status: 302, headers: { location: `/lacak?q=${inv}`, "cache-control": "no-store" } })
  const share = `Kode kiriman saya di ${s.outlet.name}: INV ${inv}. Lacak: https://${c.canonicalHost ?? c.host}/lacak?q=${inv}`
  const o = s.outlet
  const st = openState(o.situs, s.now ?? Date.now())
  const where = [o.address, o.area].filter(Boolean).join(", ")
  const map = mapUrl(o)
  const visitInline = where || st || o.openingHours || map
    ? `<div class="info-blk"><div class="info-head"><strong>${e(o.name)}</strong>${st ? `<span class="state ${st.open ? "open" : "closed"}"><i aria-hidden="true"></i>${e(openStateText(st))}</span>` : ""}</div>${where ? `<p>${e(where)}${o.situs.landmark ? ` (Patokan: ${e(o.situs.landmark)})` : ""}</p>` : ""}${!st && o.openingHours ? `<p>Buka ${e(o.openingHours)}</p>` : ""}${map ? `<div class="acts"><a class="btn white" href="${e(map)}" target="_blank" rel="noopener">${ICONS.lokasi}Petunjuk Arah</a></div>` : ""}</div>`
    : ""
  // The page's one WhatsApp CTA is "send it to my own WA" (no recipient: the visitor picks the chat), so no gerai chat.
  const body = `<div class="card"><div class="qr-wrap"><div><p class="inv">INV ${e(inv)}</p><div class="qr">${qrSvg(`https://${c.canonicalHost ?? c.host}/kirim/${slug}`, { title: `QR INV ${inv}` })}</div></div>
<div><h1>Kode QR kiriman Anda</h1><p>Tunjukkan QR <strong>INV ${e(inv)}</strong> ini ke kasir ${e(o.name)} dalam 48 jam. Kode ini juga dipakai untuk struk dan cek resi.</p>
<h3>Yang perlu dibawa</h3><ul class="bring"><li>Paket yang akan dikirim</li><li>Kode QR ini di HP Anda</li><li>Ongkir dibayar di kasir saat paket ditimbang</li></ul>
${visitInline}
<div class="row"><a class="btn pri" href="https://wa.me/?text=${e(encodeURIComponent(share))}" rel="noopener">${ICONS.wa}Kirim ke WA Saya</a><a class="btn plain" href="/lacak?q=${e(inv)}">Cek Resi</a></div>
<p class="hint">Simpan gambar: tekan lama pada QR lalu pilih Simpan, atau ambil tangkapan layar.</p></div></div></div>`
  return html(env, page({ ...s, noForm: true, wa: false, hideVisit: true }, body))
}

// ---- Lacak ---------------------------------------------------------------------------------------------------

const STEPS = ["Diterima gerai", "Diserahkan ke kurir", "Dalam perjalanan", "Terkirim"]
const NO_STEPPER = new Set(["draft", "cancelled", "lost", "rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender"])
const stepOf = (status: string) => (status === "delivered" ? 3 : ["in_transit", "undelivery_hold"].includes(status) ? 2 : ["handed_to_courier"].includes(status) ? 1 : 0)

function trackBody(t: PublicTrack, host: string, unlocked?: { recipientName: string; note: string | null }, gateError?: string, siteKey: string | null = null, alt: string | null = null, refused = false): string {
  const when = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)
  const step = stepOf(t.status)
  const courier = t.courier ? (COURIER_LOGOS[t.courier]?.name ?? t.courier) : null
  const logo = courierImg(t.courier, true)
  return `<div class="out" id="hasil"><h2>INV ${e(t.inv.toUpperCase())}${t.awb ? ` · ${e(t.awb)}` : ""}</h2>
<div class="trk">${logo ? `<span class="clogo">${logo}</span>` : ""}<div><p class="st">${e(t.statusLabel)}</p>${courier ? `<p class="tag">${e(courier)}</p>` : ""}</div></div>
${t.sender || t.recipient ? `<p>${t.sender ? `Dari ${e(t.sender)}` : ""}${t.originArea ? ` (${e(t.originArea)})` : ""}${t.recipient ? ` → ${e(t.recipient)}` : ""}${t.destinationArea ? ` (${e(t.destinationArea)})` : ""}</p>` : ""}
${NO_STEPPER.has(t.status) ? "" : `<ol class="steps" aria-label="Tahap pengiriman">${STEPS.map((x, i) => `<li${i === step ? ' aria-current="step"' : i < step ? ' class="done"' : ""}>${x}</li>`).join("")}</ol>`}
${t.timeline.length ? `<h3>Riwayat</h3><ul class="rates">${t.timeline.map((x) => `<li><span class="rn">${e(x.label)}</span><span class="tag">${when(x.at)}</span></li>`).join("")}</ul>` : ""}
${
  t.delivered
    ? unlocked
      ? `<p id="rincian" role="status" style="margin-top:16px"><strong>Diterima oleh: ${e(unlocked.recipientName)}</strong>${unlocked.note ? `<br>${e(unlocked.note)}` : ""}</p>`
      : `<form id="rincian" method="post" action="/lacak/${e(t.inv)}/buka#rincian" style="margin-top:16px"><label for="last4">Masukkan 4 angka terakhir No. HP penerima untuk membuka rincian penerima</label><input id="last4" name="last4" placeholder="4 angka" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" required data-msg-invalid="Masukkan 4 angka terakhir No. HP penerima." style="max-width:160px"${gateError ? ' aria-invalid="true" aria-describedby="last4-err"' : ""}>${gateError ? `<p class="err" id="last4-err" role="alert">${e(gateError)}</p>` : ""}<div class="row"><button class="btn plain" type="submit">Buka Rincian</button></div>${turnstile(siteKey, alt, refused)}</form>`
    : ""
}
<p class="hint" style="margin-top:16px">${unlocked ? "Nama penerima hanya tampil di halaman ini setelah 4 angka terakhir No. HP-nya cocok. Nomor HP, alamat, serta nilai COD tidak pernah ditampilkan." : "Untuk keamanan, nama ditampilkan sebagai inisial dan nomor HP, alamat, serta nilai COD tidak pernah ditampilkan."} <a href="https://${e(host)}/lacak?q=${e(t.inv.toUpperCase())}">Tautan cek resi ini</a></p></div>`
}

/**
 * The shell for a tracking result. ADR-0005: a dropship (masked) shipment shows no outlet mark, name, place or chat
 * (the label printed the reseller's store, not this gerai). Otherwise the WhatsApp action asks about this INV.
 */
const trackWa = (s: Shell, t: PublicTrack | null | undefined): Shell =>
  t?.maskedOutlet
    ? { ...s, masked: true, wa: false, title: "Cek Resi", description: "Cek status kiriman dengan nomor INV atau resi." }
    : t?.outletContact?.whatsapp
      ? { ...s, wa: { text: `Halo ${t.outletContact.name}, saya ingin menanyakan kiriman INV ${t.inv.toUpperCase()}.` } }
      : s

const trackPage = (q: string, result: string) =>
  `<div class="card"><form class="find" method="get" action="/lacak" role="search"><h1>Cek resi</h1>${field("q", "Nomor INV atau resi", { value: q, hint: "Contoh: INV 8K4M2P7 atau nomor resi ekspedisi.", attrs: ' placeholder="Masukkan INV atau resi" required maxlength="40" autocomplete="off"' })}<div class="row"><button class="btn pri" type="submit">Cek Resi</button></div></form>${result}</div>`

async function lacak(env: Env, c: Ctx, request: Request, url: URL): Promise<Response> {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 40)
  // The page and the search do not need each other: asked together, the limit still before the search.
  const search = async () => {
    const lim = await hit(env.DB, `ms-track:${await ipHash(env.AUTH_SESSION_PEPPER, request)}`, 30, 60_000, Date.now())
    return lim.allowed ? vaultFor(env, c.tenantId).minisiteTrack(c.tenantId, q) : null
  }
  const [s, t] = await Promise.all([
    shell(env, c, "lacak", "Cek Resi", (at) => `Cek resi kiriman dari ${at} dengan nomor INV atau resi. Data penerima dilindungi.`, "/lacak", true),
    q ? search() : undefined,
  ])
  if (!s) return preparing(env, c)
  let result = ""
  let status = 200
  let found: PublicTrack | null = null
  const shareHost = c.canonicalHost ?? c.host
  if (t === null) {
    result = `<p class="err" role="alert">Terlalu banyak pencarian. Coba lagi sebentar lagi.</p>`
    status = 429
  } else if (t?.ok && t.value) result = trackBody((found = t.value), shareHost, undefined, undefined, s.turnstileSiteKey, altTrack(env, c, t.value))
  else if (t) {
    result = `<p class="err" role="alert">Kiriman tidak ditemukan di gerai ini. Periksa kembali nomor INV atau resi.</p>`
    status = 404
  }
  const tracked = trackWa(s, found)
  return html(env, page(q ? tracked : { ...tracked, preview: true }, trackPage(q, result), LACAK_SCRIPT + TURNSTILE_SCRIPT(s.turnstileSiteKey)), status, "no-store", tracked.masked ? { "x-gx-masked": "1" } : undefined)
}

async function unlockGate(env: Env, c: Ctx, request: Request, slug: string): Promise<Response> {
  const s = await shell(env, c, "lacak", "Cek Resi", (at) => `Cek resi kiriman dari ${at}.`, "/lacak", true)
  if (!s) return notFoundHtml(true)
  const ip = await ipHash(env.AUTH_SESSION_PEPPER, request)
  const lim = await hit(env.DB, `ms-unlock:${ip}`, 10, 3600_000, Date.now())
  const f = await request.formData()
  const t = await vaultFor(env, c.tenantId).minisiteTrack(c.tenantId, slug)
  if (!t.ok || !t.value) return notFoundHtml(true)
  const k = s.turnstileSiteKey
  const found = t.value
  const shareHost = c.canonicalHost ?? c.host
  const alt = altTrack(env, c, found)
  const view = (body: string, status = 200) => {
    const tracked = trackWa(s, found)
    return html(env, page(tracked, trackPage(found.inv.toUpperCase(), body), LACAK_SCRIPT + TURNSTILE_SCRIPT(k)), status, "no-store", tracked.masked ? { "x-gx-masked": "1" } : undefined)
  }
  if (!lim.allowed) return view(trackBody(t.value, shareHost, undefined, "Terlalu banyak percobaan dari jaringan ini. Coba lagi nanti.", k, alt), 429)
  // The recipient-name gate is a human check too (no scripted guessing across INVs).
  if (!(await checkTurnstile(env, f.get("cf-turnstile-response"), request))) return view(trackBody(t.value, shareHost, undefined, "Verifikasi keamanan gagal. Muat ulang halaman lalu coba lagi.", k, alt, true), 400)
  const u = await vaultFor(env, c.tenantId).minisiteUnlock(c.tenantId, slug, String(f.get("last4") ?? "").trim())
  if (!u.ok) return notFoundHtml(true)
  if (u.value.ok) return view(trackBody(t.value, shareHost, u.value.value))
  const msg = u.value.code === "LOCKED" ? "Terlalu banyak angka salah. Coba lagi dalam 15 menit." : u.value.code === "NOT_DELIVERED" ? "Rincian penerima hanya bisa dibuka setelah paket terkirim." : "Angka tidak cocok."
  return view(trackBody(t.value, shareHost, undefined, msg, k, alt), u.value.code === "LOCKED" ? 429 : 400)
}

// ---- Static identity: outlet logo + courier logos (DEC-247) ----------------------------------------------------

const STATIC_HEADERS = { "x-content-type-options": "nosniff", "content-disposition": "inline", "cross-origin-resource-policy": "same-origin" }

/** The outlet's uploaded logo: only purpose `logo` (image types) of THIS host's tenant, from its own R2 prefix. */
async function logo(env: Env, c: Ctx, method: string): Promise<Response> {
  const r = await vaultFor(env, c.tenantId).minisiteLogo(c.tenantId)
  const m = r.ok ? r.value : null
  const obj = m && m.key.startsWith(`t/${c.tenantId}/logo/`) ? await env.BUCKET.get(m.key) : null
  if (!m || !obj) return notFoundHtml(true)
  // `/logo?v=<media prefix>` changes with every new logo, so an hour of browser cache never shows a stale one for long.
  return new Response(method === "HEAD" ? null : obj.body, { headers: { ...STATIC_HEADERS, "content-type": m.contentType, "cache-control": "public, max-age=3600" } })
}

/** A photo the owner put on the site, by its place; `?v=` changes with the picture. */
async function photo(env: Env, c: Ctx, place: number, method: string): Promise<Response> {
  const r = await vaultFor(env, c.tenantId).minisitePhoto(c.tenantId, place)
  const m = r.ok ? r.value : null
  const obj = m && m.key.startsWith(`t/${c.tenantId}/photo/`) ? await env.BUCKET.get(m.key) : null
  if (!m || !obj) return notFoundHtml(true)
  return new Response(method === "HEAD" ? null : obj.body, { headers: { ...STATIC_HEADERS, "content-type": m.contentType, "cache-control": "public, max-age=3600" } })
}

/** Lets a phone keep the gerai's site on its home screen, under the gerai's own name and logo. */
async function manifest(env: Env, c: Ctx): Promise<Response> {
  const r = await vaultFor(env, c.tenantId).minisiteShell(c.tenantId)
  const o = r.ok ? r.value : null
  if (!o) return notFoundHtml(true)
  const icons = o.logoVersion ? [{ src: `/logo?v=${o.logoVersion}`, sizes: "any" }] : [{ src: "/favicon.ico", sizes: "any", type: "image/svg+xml" }]
  const shortcuts = [
    { name: "Cek Ongkir", url: "/ongkir" },
    { name: "Cek Resi", url: "/lacak" },
    ...(o.situs.booking === true ? [{ name: "Kirim dari Rumah", url: "/kirim" }] : []),
  ]
  return Response.json(
    { name: o.name, short_name: o.name.slice(0, 24), description: situsTagline(o.situs), lang: "id", start_url: "/", scope: "/", display: "standalone", background_color: "#FFFFFF", theme_color: SITUS_COLORS[o.situs.color].ac, icons, shortcuts },
    { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } },
  )
}

/** Mini-site `/favicon.ico`: auto-serves the outlet's uploaded 1:1 logo, or a shop in its own colour when unset (PNG: Google lists no SVG). */
async function faviconIco(env: Env, c: Ctx, url: URL, method: string): Promise<Response> {
  const r = await vaultFor(env, c.tenantId).minisiteLogo(c.tenantId)
  const m = r.ok ? r.value : null
  const obj = m && m.key.startsWith(`t/${c.tenantId}/logo/`) ? await env.BUCKET.get(m.key) : null
  if (m && obj) {
    return new Response(method === "HEAD" ? null : obj.body, { headers: { ...STATIC_HEADERS, "content-type": m.contentType, "cache-control": "public, max-age=3600" } })
  }
  const sh = await vaultFor(env, c.tenantId).minisiteShell(c.tenantId)
  const color = sh.ok && sh.value ? sh.value.situs.color : "biru"
  const res = await env.ASSETS.fetch(new Request(new URL(`/app/og-gerai/${color}.png`, url.origin)))
  if (res.status !== 200) return notFoundHtml(true)
  return new Response(method === "HEAD" ? null : res.body, { headers: { ...STATIC_HEADERS, "content-type": "image/png", "cache-control": "public, max-age=3600" } })
}

const COURIER_PATH = /^\/couriers\/([a-z]+)\.svg$/
const GAMBAR_PATH = /^\/gambar\/(loket|packing|serah)-(640|1200)\.webp$/

/** Courier logos from the app bundle (`/app/couriers/*.svg`), same-origin on the mini-site; strict allow-list. */
async function courierLogo(env: Env, url: URL, path: string): Promise<Response> {
  const key = COURIER_PATH.exec(path)?.[1]
  if (!key || !COURIER_KEYS.has(key)) return notFoundHtml(true)
  const res = await env.ASSETS.fetch(new Request(new URL(`/app/couriers/${key}.svg`, url.origin)))
  if (res.status !== 200) return notFoundHtml(true)
  return new Response(res.body, { headers: { ...STATIC_HEADERS, "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } })
}

/** Labelled illustration WebP photos from `/app/situs/` (`work-7.md`); strict allow-list, 1-day cache. */
async function gambarAsset(env: Env, url: URL, path: string, method: string): Promise<Response> {
  const m = GAMBAR_PATH.exec(path)
  if (!m) return notFoundHtml(true)
  const res = await env.ASSETS.fetch(new Request(new URL(`/app/situs/${m[1]}-${m[2]}.webp`, url.origin)))
  if (res.status !== 200) return notFoundHtml(true)
  return new Response(method === "HEAD" ? null : res.body, { headers: { ...STATIC_HEADERS, "content-type": "image/webp", "cache-control": "public, max-age=86400" } })
}

const SCRIPT_PATH = /^\/situs\/(?:loket|ongkir)\.js$/
/** Progressive scripts served from `/app/situs/`; strict allow-list, 1-day cache. */
async function situsScript(env: Env, url: URL, path: string, method: string): Promise<Response> {
  const res = await env.ASSETS.fetch(new Request(new URL(`/app${path}`, url.origin)))
  if (res.status !== 200) return notFoundHtml(true)
  return new Response(method === "HEAD" ? null : res.body, { headers: { ...STATIC_HEADERS, "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=86400" } })
}

/** Shared mini-site SVG icon sprite served from `/app/situs/ikon.svg`; strict allow-list, 1-day cache. */
async function ikonSprite(env: Env, url: URL, method: string): Promise<Response> {
  const res = await env.ASSETS.fetch(new Request(new URL("/app/situs/ikon.svg", url.origin)))
  if (res.status !== 200) return notFoundHtml(true)
  return new Response(method === "HEAD" ? null : res.body, { headers: { ...STATIC_HEADERS, "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400" } })
}

// ---- Router ----------------------------------------------------------------------------------------------------

/** Neutral share picture in the gerai's colour, for a gerai without photo and logo (`scripts/og-gerai`). */
const SHARE_PATH = /^\/bagikan\/([a-z]+)\.jpg$/
async function shareCard(env: Env, c: Ctx, url: URL, page: "gerai" | "ongkir", method: string): Promise<Response> {
  const sh = await vaultFor(env, c.tenantId).minisiteShell(c.tenantId)
  if (!sh.ok || !sh.value) return notFoundHtml(true)
  const k = kartuOf(page, { name: sh.value.name, place: district(sh.value.area), color: sh.value.situs.color })
  const key = new Request(`${url.origin}${k.path}`)
  const kept = await caches.default.match(key)
  if (kept) return new Response(method === "HEAD" ? null : kept.body, kept)
  const png = await kartu(env.ASSETS, url.origin, k)
  if (!png) return sharePicture(env, url, k.color, method)
  const res = new Response(png, { headers: { ...STATIC_HEADERS, "content-type": "image/png", "cache-control": "public, max-age=86400" } })
  await caches.default.put(key, res.clone())
  return method === "HEAD" ? new Response(null, res) : res
}

async function sharePicture(env: Env, url: URL, key: string, method: string): Promise<Response> {
  if (!Object.hasOwn(SITUS_COLORS, key)) return notFoundHtml(true)
  const res = await env.ASSETS.fetch(new Request(new URL(`/app/og-gerai/${key}.jpg`, url.origin)))
  if (res.status !== 200) return notFoundHtml(true)
  if (method === "HEAD") await res.body?.cancel()
  return new Response(method === "HEAD" ? null : res.body, { headers: { ...STATIC_HEADERS, "content-type": "image/jpeg", "cache-control": "public, max-age=86400" } })
}

/** The demo gerai has a made-up address: no search engine may list it as a real counter. */
export async function handleMinisite(request: Request, env: Env, c: Ctx): Promise<Response> {
  const res = await route(request, env, c)
  if (!isDemoTenantSlug(c.tenantSlug)) return res
  const demo = new Response(res.body, res)
  demo.headers.set("x-robots-tag", "noindex")
  return demo
}

async function route(request: Request, env: Env, c: Ctx): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, "") || "/"
  const m = request.method
  // `/lacak`, `/kirim/isi` and the QR cards say noindex themselves: a crawler that may not open them never reads that.
  // Only the redirect and phone gate under `/lacak/` stay closed; OBSERVABILITY.md's probe looks for `Disallow: /lacak`.
  if (path === "/robots.txt" && (m === "GET" || m === "HEAD")) return new Response(`User-agent: *\nAllow: /\nDisallow: /lacak/\nSitemap: https://${c.canonicalHost ?? c.host}/sitemap.xml\n`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } })
  if (path === "/sitemap.xml" && (m === "GET" || m === "HEAD")) {
    const sh = await vaultFor(env, c.tenantId).minisiteShell(c.tenantId)
    // A failed read or an unfinished gerai must not leave a short list in caches for an hour.
    if (!sh.ok || !sh.value) return new Response(null, { status: 503, headers: { "cache-control": "no-store", "retry-after": "300" } })
    const booking = sh.value.situs.booking === true
    const host = c.canonicalHost ?? c.host
    const photos = sh.value.photos.map(safePhotoPath).filter(Boolean).map((x) => `<image:image><image:loc>https://${host}${x}</image:loc></image:image>`).join("")
    const urls = ["/", "/ongkir", ...(booking ? ["/kirim"] : [])].map((p) => `<url><loc>https://${host}${p}</loc>${p === "/" ? photos : ""}</url>`).join("")
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${photos ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ""}>${urls}</urlset>\n`, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } })
  }
  if (path === "/area" && m === "GET") return publicAreaSearch(env, request, "ms-area", url.searchParams.get("per") === "kecamatan")
  const place = /^\/foto\/([1-3])$/.exec(path)
  if (place && (m === "GET" || m === "HEAD")) return photo(env, c, Number(place[1]), m)
  const drawn = /^\/bagikan\/(gerai|ongkir)\.png$/.exec(path)
  if (drawn && (m === "GET" || m === "HEAD")) return shareCard(env, c, url, drawn[1] as "gerai" | "ongkir", m)
  const share = SHARE_PATH.exec(path)
  if (share && (m === "GET" || m === "HEAD")) return sharePicture(env, url, share[1]!, m)
  if (path === "/manifest.webmanifest" && m === "GET") return manifest(env, c)
  if (path === "/favicon.ico" && (m === "GET" || m === "HEAD")) return faviconIco(env, c, url, m)
  if (GAMBAR_PATH.test(path) && (m === "GET" || m === "HEAD")) return gambarAsset(env, url, path, m)
  if (SCRIPT_PATH.test(path) && (m === "GET" || m === "HEAD")) return situsScript(env, url, path, m)
  // The short address keeps the pages small; pages a browser still holds ask for the long one.
  if ((path === "/ikon.svg" || path === "/situs/ikon.svg") && (m === "GET" || m === "HEAD")) return ikonSprite(env, url, m)
  if ((path === "/logo" || COURIER_PATH.test(path)) && (m === "GET" || m === "HEAD")) return path === "/logo" ? logo(env, c, m) : courierLogo(env, url, path)
  if (path === "/" && m === "POST") return ongkir(env, c, request)
  if (path === "/" && (m === "GET" || m === "HEAD")) return beranda(env, c)
  if (path === "/ongkir" && (m === "GET" || m === "HEAD" || m === "POST")) return ongkir(env, c, request)
  if (path === "/kirim" && m === "POST") return kirimForm(env, c, request, url)
  if (path === "/kirim" && (m === "GET" || m === "HEAD")) return kirimBrief(env, c, url)
  if (path === "/kirim/isi" && (m === "GET" || m === "HEAD" || m === "POST")) return kirimForm(env, c, request, url)
  const card = /^\/kirim\/([23456789abcdefghjkmnpqrstvwxyz]{7})$/.exec(path.toLowerCase())
  if (card && m === "GET") return kirimCard(env, c, card[1]!)
  if (path === "/lacak" && (m === "GET" || m === "HEAD")) return lacak(env, c, request, url)
  const lacakSlug = /^\/lacak\/([23456789abcdefghjkmnpqrstvwxyz]{7})$/.exec(path.toLowerCase())
  if (lacakSlug && (m === "GET" || m === "HEAD")) return new Response(null, { status: 302, headers: { location: `/lacak?q=${lacakSlug[1]!.toUpperCase()}` } })
  const gate = /^\/lacak\/([23456789abcdefghjkmnpqrstvwxyz]{7})\/buka$/.exec(path.toLowerCase())
  if (gate && m === "POST") return unlockGate(env, c, request, gate[1]!)
  return notFoundHtml(true)
}
