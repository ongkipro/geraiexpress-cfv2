// Mini-site HTML (TASK-501, TASK-876, TASK-878, DEC-207, DEC-247 §2.2, DEC-387, DEC-389): server-rendered, light,
// mobile-first, < 35 KB per page. White-label per gerai: own logo or monogram, favicon tinted by SITUS_COLORS, soft
// tinted hero band, calm counter illustration when no photo is uploaded, DEC-371 soft fields on form pages only, phone
// fixed bottom bar hidden when keyboard opens, and zero personal data stored on the device. Every dynamic value is escaped.
import {
  activeNotice,
  DEFAULT_SITUS,
  localNow,
  mapsLink,
  SITUS_COLORS,
  SITUS_DAYS,
  SITUS_SERVICES,
  socialHandle,
  type OpenState,
  type Situs,
  type SitusColor,
  type SitusService,
} from "@gx/domain/situs"
import { district } from "@gx/domain/geo"
import { escapeHtml as e } from "../http/pages"

export interface Outlet {
  name: string
  whatsapp: string | null
  openingHours: string | null
  address: string | null
  area: string | null
  postalCode: string | null
  latitude: number | null
  longitude: number | null
  /** Cache-buster for `/logo`; null = no servable logo (monogram instead). */
  logoVersion: string | null
  /** The counter can print a sender's store name now (SITE-03). */
  dropship: boolean
  /** The gerai's own counter fee per parcel, null when it asks none (SITE-04). */
  counterFeeIdr: number | null
  /** Public site customization (DEC-387). */
  situs: Situs
  /** Ready same-origin paths (`/foto/1?v=…`), first is the main photo. */
  photos: string[]
  /** Active packing prices (empty unless shown). */
  packing: Array<{ name: string; priceIdr: number }>
  /** Facts behind the automatic services and questions (`situsServices`, `situsFaq`). */
  hasPacking: boolean
  hasQris: boolean
}

export interface Shell {
  host: string
  /** Platform brand origin for the privacy link (`https://geraiexpress.com`, staging/local equivalents). */
  brandOrigin: string
  outlet: Outlet
  tab: "beranda" | "ongkir" | "kirim" | "lacak"
  title: string
  description: string
  canonical: string
  noindex?: boolean
  turnstileSiteKey: string | null
  /** The gerai WhatsApp chat (optionally prefilled), or none when the page has its own WA action (the QR card). */
  wa?: { text?: string } | false
  /** Owner decision 2026-11-18 (DEC-247B): the platform attribution shows on `*.<TENANT_ZONE>` only, never on a custom domain. */
  attribution: boolean
  /** ADR-0005: tracking a dropship shipment — no outlet mark, name, colour, photo, place, map, chat or Lokasi bar. */
  masked?: boolean
  /** Suppress the shared `#lokasi` section when the page already renders hours and directions inline (QR code card). */
  hideVisit?: boolean
  /** Suppress the 7-day hours table in `#lokasi` when the page already renders it beside `Tanya Jawab`. */
  hideVisitHours?: boolean
  /** Omit form CSS and constraint validation JS on read-only pages (`/` profile and `/kirim` brief). */
  noForm?: boolean
  /** Reference epoch ms for live open/closed status and active notice (defaults to `Date.now()`). */
  now?: number
}

// Keep default tokens parseable by scripts/field-contrast.test.mjs; per-gerai preset overrides are injected when non-blue.
const CSS = `:root{color-scheme:light;--ink:#0F172A;--body:#475569;--muted:#56657B;--faint:#94A3B8;--tile:#F4F6FA;--hr:#0f172a14;--ac:#0B4FE3;--ac-h:#083CB3;--tint:#EFF6FF;--danger:#B42318;--open-fg:#15703A;--open-bg:#EAF7EF;--closed-fg:#8A4B00;--closed-bg:#FFF4E0;--mk:#FFE66B;--field:#eff2fb;--fs:#d3daeb;--field-edge:#7c86a8;--field-hover:#e8edfa;--fsh:#8291d6;--field-off:#e9ecf4;--field-invalid:#fff5f5;--ph:#5B6A80;--sec-gap:36px;--sh:0 18px 44px -14px #0f172a1a,0 2px 6px -1px #0f172a0a}@view-transition{navigation:auto}*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-padding:80px 0 calc(84px + env(safe-area-inset-bottom,0px))}a,button,label,summary{-webkit-tap-highlight-color:transparent}body{margin:0;font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--body);background:#fff;overflow-x:clip}svg[viewBox="0 0 24 24"]{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}h1,h2,h3{color:var(--ink);letter-spacing:-.02em;text-wrap:balance}a{color:var(--ac);text-underline-offset:3px;transition:color .15s}a:is(:hover,:active){color:var(--ac-h)}[hidden]{display:none!important}button,input,select,textarea{font-family:inherit}ul,ol,.notice p,.visit p{margin:0}ul,ol{padding:0;list-style:none}.bar,.brand,.acts,.tabs a,.soc a,.bbar a{display:flex;align-items:center}.btn,.mbtn,.state,.cutoff,footer a{display:inline-flex;align-items:center}.brand,.btn,.tabs a,.mbtn,.mnav a,.soc a,.bbar a,footer a{text-decoration:none}.btn,.tabs,.tabs a,.mbtn,.state,.soc a{border-radius:999px}.brand,.btn,.mbtn,.mnav a,.soc a,footer a{min-height:44px}.btn,.tabs a,.mbtn,.hrs .htag,.soc a{line-height:1}.btn svg,.notice svg,.cutoff svg{flex:none;width:18px;height:18px}.num,.hrs li{font-variant-numeric:tabular-nums}.wrap{max-width:1040px;margin:0 auto;padding:0 16px}.hdr,.bbar{-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}.hdr{position:sticky;top:0;z-index:20;background:#fffffff0;border-bottom:1px solid var(--hr)}.bar{gap:10px;min-height:68px}.brand{gap:10px;min-width:0;flex:1;color:inherit}.brand>span{min-width:0}.bname,.brand small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bname{font-size:17px;font-weight:700;line-height:1.2;color:var(--ink);letter-spacing:-.01em}.brand:hover .bname{color:var(--ac)}.brand small{font-size:13px;color:var(--muted)}.mark{flex:none;width:42px;height:42px;border-radius:12px;object-fit:contain;background:var(--tile)}.mono{display:grid;place-items:center;background:var(--ac);color:#fff;font-weight:700}.acts{flex-wrap:wrap;gap:8px}.btn{justify-content:center;gap:8px;padding:0 18px;border:0;font-weight:600;font-size:15px;cursor:pointer;text-align:center}.btn,.scard{transition:background .15s,color .15s,transform .15s}.btn:active,.scard:active{transform:scale(.98)}.btn.pri{background:var(--ac);color:#fff}.btn.pri:is(:hover,:active){background:var(--ac-h)}.btn.soft{background:var(--tint);color:var(--ac)}.btn.soft:is(:hover,:active){background:color-mix(in srgb,var(--ac) 14%,var(--tint));color:var(--ac-h)}.btn.plain{background:var(--tile);color:var(--ink)}.btn.plain:is(:hover,:active){background:#E8ECF3}.btn.white{background:#fff;color:var(--ink);box-shadow:0 1px 2px #0f172a14}.btn.white:is(:hover,:active){background:var(--tint);color:var(--ac-h)}.btn-sm{padding:0 12px;font-size:14px}.tabs{display:none;gap:2px;padding:4px;background:var(--tile)}.tabs a{min-height:40px;padding:0 12px;color:var(--body);white-space:nowrap;font-weight:500;font-size:14px;transition:color .15s}.tabs a:hover{color:var(--ink)}.tabs a[aria-current=page]{background:#fff;color:var(--ac);font-weight:600;box-shadow:0 1px 3px #0f172a1a}.send{display:none!important}.mbtn{flex:none;gap:8px;padding:0 14px;background:var(--tile);color:var(--ink);font-weight:600;font-size:15px}.mbtn:is(:hover,:active){background:#E8ECF3;color:var(--ink)}.mbtn i{display:grid;gap:4px;width:16px}.mbtn i::before,.mbtn i::after{content:"";height:2px;border-radius:2px;background:currentColor;transition:transform .2s}.mbtn[aria-expanded=true] i::before{transform:translateY(3px) rotate(45deg)}.mbtn[aria-expanded=true] i::after{transform:translateY(-3px) rotate(-45deg)}.mnav{display:none;position:fixed;left:16px;right:16px;top:var(--hdr-b,76px);max-width:440px;margin-left:auto;padding:8px;border-radius:20px;background:#fffffffa;backdrop-filter:blur(8px);box-shadow:var(--sh);z-index:30}.mnav.open,.mnav:target{display:block}.mnav a{display:block;padding:10px 14px;border-radius:12px;color:var(--ink);font-weight:600}.mnav a:hover{background:var(--tile)}.mnav a small{display:block;font-weight:400;font-size:13px;line-height:1.3;color:var(--muted)}.mnav a[aria-current=page]{background:var(--tint);color:var(--ac)}.mnav .mwa{margin-top:6px;border-top:1px solid var(--hr);border-radius:0 0 12px 12px;color:var(--ac)}.dim{display:none;position:fixed;inset:0;z-index:25;background:#0f172a2e}.dim.open{display:block}.notice{background:var(--closed-bg);color:var(--ink);border-bottom:1px solid #8a4b001f;font-size:14px;line-height:1.45}.notice .wrap{display:flex;align-items:flex-start;gap:10px;padding-top:10px;padding-bottom:10px}.notice svg{margin-top:2px;color:var(--closed-fg)}.state{gap:7px;min-height:28px;padding:3px 11px;font-weight:600;font-size:13px;line-height:1.3}.state i{width:7px;height:7px;border-radius:50%;background:currentColor}.state.open{background:var(--open-bg);color:var(--open-fg)}.state.open i{animation:gx-p 2.4s ease-in-out infinite}.state.closed{background:var(--closed-bg);color:var(--closed-fg)}.cutoff{gap:8px;font-weight:500;font-size:15px;line-height:1.4;color:var(--ink);margin:2px 0 0}.cutoff svg{color:var(--ac)}.mk{background:var(--mk);color:var(--ink);padding:1px 4px;border-radius:4px;font-weight:700;-webkit-box-decoration-break:clone;box-decoration-break:clone}.cutoff .mk{white-space:nowrap}h1{font-size:26px;line-height:1.15;margin:0 0 6px}h2{font-size:20px;line-height:1.25;margin:0 0 4px}:focus-visible{outline:3px solid var(--ac);outline-offset:2px}.hint{color:var(--muted);font-size:14px;margin:6px 0 0;overflow-wrap:anywhere}.num{font-weight:700;color:var(--ink);white-space:nowrap}.sec{padding-top:var(--sec-gap)}.sec h2{font-size:24px;line-height:1.18;letter-spacing:-.022em;margin:0 0 10px;max-width:26ch}.band-visit{background:var(--tile);padding:var(--sec-gap) 0;margin-top:var(--sec-gap)}.visit{display:grid;gap:20px}.visit h2{margin:0 0 6px;font-size:22px}.visit p{margin-bottom:4px;overflow-wrap:break-word}.visit .landmark{color:var(--muted);font-size:14px}.visit-side{display:flex;flex-direction:column;gap:8px;width:100%}.visit-side .acts,.soc{display:grid;gap:8px;width:100%}.visit-side .acts .btn,.soc a{width:100%}.hrs{margin-top:12px;font-size:14px;max-width:360px}.hrs li{display:flex;justify-content:space-between;gap:12px;padding:5px 8px;border-radius:8px}.hrs li.today{background:var(--tint);color:var(--ink);font-weight:600}.hrs li.closed{color:var(--muted)}.hrs .htag{font-weight:600;font-size:12px;color:var(--ac);margin-left:6px}.soc a{justify-content:center;gap:6px;padding:0 12px;background:#fff;color:var(--ink);font-weight:500;font-size:14px}.soc a:hover{color:var(--ac);background:var(--tint)}.soc svg{width:17px;height:17px;flex:none}.bbar{position:fixed;left:0;right:0;bottom:0;z-index:22;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;padding:6px 6px calc(6px + env(safe-area-inset-bottom,0px));background:#fffffff5;border-top:1px solid var(--hr)}.bbar a{flex-direction:column;justify-content:center;gap:2px;min-height:48px;border-radius:12px;color:var(--body);font-weight:600;font-size:12px;line-height:1.15}.bbar a svg{width:20px;height:20px}.bbar a[aria-current=page]{background:var(--tint);color:var(--ac)}html[data-kb] .bbar{display:none}footer{margin-top:var(--sec-gap);background:var(--tile);border-top:1px solid var(--hr);padding:20px 0 calc(84px + env(safe-area-inset-bottom,0px));font-size:14px}footer.flush{margin-top:0;background:#EAEFF6}footer .wrap{display:flex;flex-wrap:wrap;gap:4px 24px;align-items:center;justify-content:space-between}.faddr{color:var(--ink);font-size:13px;overflow-wrap:break-word}footer a{color:var(--body)}footer a:hover{color:var(--ac);text-decoration:underline}@media(hover:hover) and (pointer:fine){.btn:hover{transform:translateY(-1px)}.scard:hover{transform:translateY(-2px)}}@media(min-width:720px){:root{--sec-gap:56px}.wrap{padding:0 24px}}@media(min-width:780px){.visit{grid-template-columns:1.15fr .85fr;align-items:start;gap:40px}.visit-side{max-width:280px;justify-self:end}}@media(min-width:960px){.bar{display:grid;grid-template-columns:1fr auto 1fr;min-height:72px;gap:14px}.tabs{display:flex}.send{display:inline-flex!important;justify-self:end}.mbtn,.mnav,.dim,.bbar{display:none!important}footer{padding:24px 0 32px}}@media(min-width:1120px){.tabs a{padding:0 15px;font-size:15px}}@keyframes gx-in{from{opacity:0;transform:translateY(8px)}}@keyframes gx-p{50%{opacity:.45;transform:scale(.85)}}@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}::view-transition-group(*),::view-transition-old(*),::view-transition-new(*){animation:none!important}}`

const SUB_CSS = `.main-pad{padding-top:20px}.card{background:#fff;border-radius:18px;box-shadow:var(--sh);padding:18px}h3{font-size:17px;margin:20px 0 0}.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:18px}.from-line{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font-size:14px;line-height:1.45;color:var(--body);margin:0 0 14px}.from-line strong{color:var(--ink)}@media(min-width:720px){.main-pad{padding-top:32px}.card{padding:28px}}`

const FORM_CSS = `@property --ff{syntax:"<color>";inherits:false;initial-value:#eff2fb}@property --fd{syntax:"<color>";inherits:false;initial-value:#d3daeb}@property --fe{syntax:"<color>";inherits:false;initial-value:#7c86a8}label,legend{display:block;color:var(--ink);font-weight:500;font-size:15px;line-height:1.4;margin:14px 0 6px;padding:0}fieldset{border:0;margin:0;padding:0;min-width:0}:where(input:not([type=checkbox],[type=radio],[type=hidden]),select,textarea){--ff:var(--field);--fd:var(--fs);--fe:var(--field-edge);width:100%;min-height:46px;font-size:16px;line-height:1.45;padding:8px 12px;border:1px solid transparent;border-radius:10px;color:var(--ink);background:linear-gradient(var(--ff),var(--ff)) padding-box,linear-gradient(to bottom,var(--fd) calc(100% - 6px),var(--fe) calc(100% - 1px)) border-box;transition:--ff .15s,--fd .15s,--fe .15s,box-shadow .15s}textarea{min-height:88px;resize:vertical}:where(input:not([type=checkbox],[type=radio],[type=hidden]),textarea)::placeholder{color:var(--ph);opacity:1}@media(hover:hover){:where(input:not([type=checkbox],[type=radio],[type=hidden]),select,textarea):hover{--ff:var(--field-hover);--fd:var(--fsh);--fe:var(--ac)}}:is(input,select,textarea):not([type=checkbox],[type=radio],[type=hidden]):focus-visible{--ff:#fff;--fd:var(--ac);--fe:var(--ac);outline:0;box-shadow:0 0 0 3px color-mix(in srgb,var(--ac) 24%,transparent)}:where(input:not([type=checkbox],[type=radio],[type=hidden]),select,textarea)[aria-invalid=true]{--ff:var(--field-invalid);--fd:var(--danger);--fe:var(--danger)}:where(input:not([type=checkbox],[type=radio],[type=hidden]),select,textarea):is(:disabled,[readonly]){--ff:var(--field-off);--fd:var(--field-off);--fe:var(--field-off);color:var(--ph)}.grid2{display:grid;gap:0 16px}@media(min-width:640px){.grid2{grid-template-columns:1fr 1fr}}.grid2.pair{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:10px}.dims{display:grid;grid-template-columns:1fr auto 1fr auto 1fr;gap:6px;align-items:center}.dims span{color:var(--faint)}.seg{display:flex;gap:8px;flex-wrap:wrap}.seg label{margin:0;display:flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border-radius:999px;background:var(--tile);cursor:pointer;transition:background .15s,color .15s}.seg label:is(:hover,:active){background:#E8ECF3}.seg label:has(input:checked){background:var(--tint);color:var(--ac)}.seg input{width:18px;height:18px;margin:0;accent-color:var(--ac)}.pair>fieldset,.grid2+fieldset,fieldset+fieldset{margin-top:14px}.pair>fieldset>legend,.grid2+fieldset>legend,fieldset+fieldset>legend{margin-top:0}.seg.unit{flex-wrap:nowrap;gap:0;border-radius:999px;background:var(--tile)}.seg.unit label{position:relative;flex:1;justify-content:center;padding:0 10px;background:transparent;font-weight:600;color:var(--muted)}.seg.unit label:hover{background:transparent;color:var(--ink)}.seg.unit label:has(input:checked){background:var(--ac);color:#fff}.seg.unit input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.seg.unit label:has(input:focus-visible){outline:2px solid var(--ac);outline-offset:2px}@media(forced-colors:active){.seg label{transition:none}.seg.unit label{outline:1px solid ButtonBorder;outline-offset:-1px}.seg.unit label:has(input:checked){outline:3px solid SelectedItem;outline-offset:-3px;background:SelectedItem;color:SelectedItemText;forced-color-adjust:none}.seg.unit label:has(input:focus-visible){outline:2px solid CanvasText;outline-offset:3px}}@media(max-width:639px){form .btn.pri{width:100%;min-height:48px;font-size:16px}}.ac{margin-top:6px;padding:6px;max-height:288px;overflow-y:auto;background:#fff;border-radius:12px;box-shadow:var(--sh)}.ac button{display:block;width:100%;text-align:left;min-height:44px;padding:8px 10px;background:#fff;border:0;border-radius:8px;font:inherit;color:var(--ink);cursor:pointer}.ac button:hover,.ac button.hl{background:var(--tile)}.ac .ac-msg{padding:10px 12px;font-size:14px;color:var(--muted)}.cf-turnstile:not(:empty){margin-top:12px}.out{margin-top:22px;padding-top:18px;border-top:1px solid var(--hr)}.err{color:var(--danger);font-weight:500;font-size:15px;margin:6px 0 0}@media(prefers-reduced-motion:no-preference){@supports(interpolate-size:allow-keywords){.fold{interpolate-size:allow-keywords}.fold::details-content{transition:height .22s cubic-bezier(.16,1,.3,1),opacity .2s;overflow:clip}}}`

const RATES_CSS = `.rates{margin-top:8px}.rates li{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--hr)}.rates li:first-child,.plist li:first-child{border-top:0}.clogo{flex:none;display:grid;place-items:center;width:60px;height:40px;border-radius:10px;background:var(--tile)}.clogo img{max-width:48px;max-height:22px;width:auto;height:auto}.rn{flex:1;min-width:0;color:var(--ink);font-weight:600;font-size:15px;line-height:1.35}.tag{display:block;color:var(--muted);font-weight:400;font-size:14px;line-height:1.35}.best{color:var(--ac);font-weight:600}`

const BERANDA_CSS = `.phero,.addr-acts,.shortcuts,.about-grid,.photos-sub,.svcs,.strip,.how,.faq-hrs,.faqs{display:grid}.pcopy,.addr-card,.scard span{display:flex;flex-direction:column}.addr-card,.ilust,.hero-img,.hrs-panel{border-radius:18px}.ilust,.photos-sub img,.strip li,.faq-item,.hrs-panel{background:var(--tile)}.gname,.pcopy h1,.tagline,.addr-street,.addr-line,.ilust,.about-copy p,.faq-head h2{margin:0}.addr-street,.addr-line,.addr-mark{overflow-wrap:break-word}.hero-band{background:var(--tint);padding:16px 0 28px}.phero{gap:14px}.pcopy{gap:8px;align-items:flex-start}.gname{font-size:14px;font-weight:700;line-height:1.3;color:var(--ac)}.pcopy h1{font-size:clamp(1.6rem,3.6vw,2.35rem);line-height:1.1;letter-spacing:-.026em;max-width:19ch}.tagline{font-size:15px;line-height:1.45;color:var(--body);max-width:44ch}.hero-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.hero-band .state{background:#fff}.addr-card{background:#fff;padding:16px 18px;box-shadow:var(--sh);gap:4px;min-width:0}.addr-street{font-size:18px;font-weight:700;line-height:1.28;color:var(--ink)}.addr-line{font-size:14px;line-height:1.4;color:var(--body)}.addr-mark{margin:2px 0 0;font-size:14px;line-height:1.5;color:var(--ink)}.addr-hrs{display:flex;align-items:center;gap:6px;margin:2px 0 0;font-size:14px;font-weight:600;line-height:1.35;color:var(--ink)}.addr-hrs svg{flex:none;width:16px;height:16px;color:var(--ac)}.addr-acts{grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.addr-acts .btn{width:100%}.addr-acts :is(.btn.pri,.btn:only-child,.btn.pri+.btn:last-child){grid-column:1/-1}.shortcuts{gap:10px}.scard{display:flex;align-items:center;gap:12px;min-height:64px;padding:12px 14px;border-radius:16px;background:#fff;color:var(--ink);text-decoration:none;box-shadow:0 2px 8px #0f172a0f}.scard:is(:hover,:active){background:color-mix(in srgb,var(--ac) 4%,#fff);color:var(--ink);box-shadow:0 6px 18px -6px #0f172a24}.scard i{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:var(--tint);color:var(--ac)}.scard svg,.svcs svg{width:20px;height:20px}.scard span{min-width:0;gap:2px}.scard b{font-size:15px;font-weight:700;line-height:1.2;color:var(--ink)}.scard small{font-size:13px;line-height:1.3;color:var(--muted)}.hero-media{width:100%;animation:gx-in .35s cubic-bezier(.16,1,.3,1) both}.ilust{position:relative;width:100%;overflow:hidden;box-shadow:var(--sh)}.ilust img,.hero-img{display:block;width:100%;object-fit:cover}.ilust figcaption{position:absolute;left:10px;bottom:10px;padding:3px 9px;border-radius:999px;background:#0f172ac2;color:#fff;font-size:12px;font-weight:600;line-height:1.2}.hero-img,.hero-media .ilust img{height:150px}.hero-img{box-shadow:var(--sh);object-position:center}.hero-media .ilust img{object-position:center 90%}.band-soft,.band-tint{padding:var(--sec-gap) 0;margin-top:var(--sec-gap)}.band-soft{background:var(--tile)}.band-tint{background:var(--tint)}.band-soft .sec,.band-tint .sec{padding-top:0}.about-grid{gap:24px;align-items:center}.about-copy p{font-size:17px;line-height:1.65;color:var(--body);max-width:58ch}.about-ilust,.cara-ilust{display:none}.photos-sub{gap:10px}.photos-sub.n2{grid-template-columns:1fr 1fr}.photos-sub img{display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover;border-radius:16px}.svcs{margin-top:16px;gap:14px 24px}.svcs li{display:flex;align-items:center;gap:12px;min-width:0;color:var(--ink);font-weight:500;font-size:16px;line-height:1.35}.svcs i{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:#fff;color:var(--ac)}.strip{grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:10px;margin-top:16px}.strip li{display:grid;place-items:center;height:60px;border-radius:14px}.strip img{max-width:70%;max-height:24px}.how{gap:16px;margin-top:16px;counter-reset:how}.how li{counter-increment:how;display:grid;grid-template-columns:34px minmax(0,1fr);column-gap:12px;align-items:start}.how li::before{content:"0" counter(how);font-size:22px;font-weight:700;line-height:1.15;letter-spacing:-.03em;color:var(--ac);font-variant-numeric:tabular-nums}.how b{display:block;font-size:16px;color:var(--ink)}.how span{display:block;font-size:14px;color:var(--body);margin-top:2px}.plist{margin-top:14px}.plist li{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid var(--hr);color:var(--ink)}.plist li:first-child{border-top:0}.faq-hrs{gap:var(--sec-gap)}.faq-head{margin-bottom:14px}.faqs{gap:10px;align-items:start}.faq-item{border-radius:14px;padding:0 16px}.faq-item summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:48px;padding:12px 0;cursor:pointer;list-style:none;font-weight:600;color:var(--ink)}.faq-item summary::-webkit-details-marker{display:none}.faq-item summary::after{content:"+";font-weight:400;font-size:19px;line-height:1;color:var(--muted);width:20px;text-align:center}.faq-item[open] summary::after{content:"−"}.faq-item p{margin:0 0 14px;max-width:62ch}.hrs-panel{padding:20px}.hrs-panel h2{margin:0 0 6px;font-size:20px}.hrs-panel .hrs{max-width:none;margin-top:8px}.hrs-panel .cutoff{margin-top:12px;font-size:14px}@media(max-width:440px){.scard{flex-direction:column;align-items:flex-start;gap:8px;padding:12px}}@media(min-width:360px){.shortcuts{grid-template-columns:1fr 1fr}}@media(min-width:680px){.svcs{grid-template-columns:repeat(3,1fr)}}@media(min-width:720px){.addr-card{padding:20px 22px;gap:5px}.how:not(.stack){grid-template-columns:repeat(3,1fr);gap:32px}.how:not(.stack) li{display:flex;flex-direction:column;gap:4px}.how:not(.stack) li::before{font-size:28px;margin-bottom:4px}.plist{display:grid;grid-template-columns:1fr 1fr;gap:0 36px}.plist li:nth-child(2){border-top:0}.plist[data-n="1"]{grid-template-columns:1fr;max-width:560px}}@media(min-width:780px){.faqs.full{grid-template-columns:1fr 1fr;gap:12px 16px}.faqs.full:is([data-n="1"],>details:last-child:nth-child(odd)){grid-column:1/-1}}@media(min-width:860px){.hero-band{padding:34px 0 40px}.phero{grid-template-columns:1.05fr .95fr;grid-template-rows:auto 1fr;gap:14px 36px;align-items:start}.pcopy{grid-column:1;grid-row:1;align-self:start;padding-top:2px;gap:10px}.pcopy h1{font-size:clamp(1.75rem,3.8vw,2.45rem)}.tagline{font-size:16px}.addr-card{grid-column:2;grid-row:1}.shortcuts{grid-column:1;grid-row:2;align-self:stretch}.scard{flex-direction:column;align-items:flex-start;justify-content:space-between;padding:20px}.scard i{width:52px;height:52px;border-radius:16px}.scard svg{width:26px;height:26px}.scard b{font-size:19px}.scard small{font-size:15px}.hero-media{grid-column:2;grid-row:2;align-self:end}.hero-img,.hero-media .ilust img{height:200px}.hero-media .ilust img{object-position:center 45%}.about-grid,.cara-grid{gap:40px;align-items:stretch}.about-grid{grid-template-columns:1fr 1fr}.cara-grid{display:grid;grid-template-columns:1.05fr .95fr}.about-copy,.cara-grid>div{display:flex;flex-direction:column;justify-content:center}.about-ilust,.photos-sub,.cara-ilust{display:block;align-self:stretch}.photos-sub{display:grid}.photos-sub img,.about-ilust img,.cara-ilust img{height:100%;aspect-ratio:3/2}.photos-sub img,.about-ilust img{min-height:160px;max-height:220px}.cara-ilust img{max-height:240px}.faq-hrs{grid-template-columns:1.25fr .75fr;gap:40px;align-items:stretch}.hrs-panel{display:flex;flex-direction:column;justify-content:space-between}}@media(min-width:960px){.svcs:is([data-n="4"],[data-n="7"],[data-n="8"]){grid-template-columns:repeat(4,1fr)}}@media(min-width:1000px){.addr-acts{display:flex;flex-wrap:nowrap}.addr-acts .btn{flex:1 1 0;padding:0 10px;font-size:14px;white-space:nowrap}.addr-acts .btn.pri{flex:1.35 1 0}}@media(prefers-reduced-motion:no-preference){@supports(interpolate-size:allow-keywords){.faq-item{interpolate-size:allow-keywords}.faq-item::details-content{transition:height .22s cubic-bezier(.16,1,.3,1),opacity .2s;overflow:clip}}}`

const ONGKIR_CSS = `${RATES_CSS}.hero-band{background:var(--tint);padding:14px 0 24px}.hero-band+.band-visit{margin-top:0}.hero{display:grid;gap:12px}.o-head{display:flex;flex-direction:column;gap:4px}.o-head .from-line{margin:0}.o-head h1{font-size:clamp(1.45rem,4vw,2.25rem);line-height:1.12;letter-spacing:-.025em;margin:0;max-width:22ch}.o-meta{display:flex;flex-direction:column;gap:10px;align-items:flex-start}.hero-band .card{padding:14px 16px}.hero-band .card h2{font-size:18px;margin:0}.hero-band form>label,.hero-band .pair>div>label,.hero-band fieldset>legend{margin:10px 0 4px}.hero-band .fold{margin-top:10px}.hero-band .row{margin-top:12px}.hero-band .state,.hero-band .fold .seg label,.lead-strip li{background:#fff}.lead-pts{display:grid;gap:8px;font-size:14px;color:var(--ink)}.lead-pts li{display:flex;align-items:flex-start;gap:8px}.lead-pts svg{flex:none;width:17px;height:17px;margin-top:2px;color:var(--ac)}.lead-strip{display:grid;grid-template-columns:repeat(auto-fill,minmax(72px,1fr));gap:6px;width:100%}.lead-strip li{display:grid;place-items:center;height:38px;border-radius:10px}.lead-strip img{max-width:78%;max-height:18px}.fold{margin-top:14px;border-radius:12px;background:var(--tile);padding:0 12px}.fold>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;cursor:pointer;list-style:none;font-weight:600;font-size:15px;line-height:1.3;color:var(--ink)}.fold>summary::-webkit-details-marker{display:none}.fold>summary span{font-weight:400;font-size:13px;line-height:1.3;color:var(--muted);margin-left:auto}.fold>summary::after{content:"+";font-weight:400;font-size:19px;line-height:1;color:var(--muted);width:20px;text-align:center}.fold[open]>summary::after{content:"−"}.fold-body{padding-bottom:12px}@media(min-width:900px){.hero-band{padding:34px 0 42px}.hero{grid-template-columns:5fr 7fr;grid-template-rows:auto 1fr;gap:10px 40px;align-items:stretch}.o-head{grid-column:1;grid-row:1;padding-top:4px}.o-meta{grid-column:1;grid-row:2;align-self:start}.hero:not(:has(.out)) .o-meta{align-self:stretch}.hero:not(:has(.out)) .lead-strip{margin-top:auto}.hero .card{grid-column:2;grid-row:1/3;padding:24px}.hero-band .card h2{font-size:20px;margin:0 0 4px}.hero-band form>label,.hero-band .pair>div>label,.hero-band fieldset>legend{margin:14px 0 6px}.hero-band .fold{margin-top:14px}.hero-band .row{margin-top:18px}}`

const KIRIM_CSS = `.brief-band{background:var(--tint);border-radius:22px;padding:24px 20px}@media(min-width:720px){.brief-band{padding:36px 32px}}.brief-band h1{font-size:clamp(1.75rem,4vw,2.25rem);margin:0 0 8px}.brief-band>p{margin:0;font-size:17px;max-width:52ch}.bsteps{display:grid;gap:18px;margin-top:24px;counter-reset:bs}@media(min-width:720px){.bsteps{grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}}.bsteps li{counter-increment:bs;display:flex;gap:12px;align-items:flex-start}.bsteps li::before{content:counter(bs);flex:none;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:#fff;color:var(--ac);font-weight:700;font-size:15px}.bsteps b{display:block;color:var(--ink);font-size:16px}.bsteps span{display:block;font-size:14px;color:var(--body);margin-top:2px}.brief-grid{display:grid;gap:16px;margin-top:20px;align-items:stretch}@media(min-width:720px){.brief-grid{grid-template-columns:1fr 1fr;gap:20px}}.brief-box{background:var(--tile);border-radius:18px;padding:20px}.brief-box h2{font-size:17px;margin:0 0 10px}.blist{display:grid;gap:8px}.blist li{display:flex;align-items:flex-start;gap:10px;font-size:15px;color:var(--ink)}.blist svg{flex:none;width:18px;height:18px;margin-top:3px;color:var(--ac)}.brief-acts{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px}@media(max-width:420px){.brief-acts .btn{width:100%}}.err-box{margin:14px 0 4px;padding:14px 16px;border-radius:14px;background:#FEF1F1;border-left:4px solid var(--danger)}.err-box .err{margin:0}.err-box .acts{margin-top:10px}.rules{margin:10px 0 0;padding:10px 14px;border-radius:12px;background:var(--tint);color:var(--ink);font-size:14px;line-height:1.45}.kprog{margin-top:14px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.kprog a{display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:6px 8px;border-radius:12px;background:var(--tile);color:var(--body);font-weight:600;font-size:13px;line-height:1.2;text-decoration:none;text-align:center}.kprog a b{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#fff;color:var(--ink);font-size:12px;flex:none}@media(max-width:359px){.kprog a b{display:none}}.kprog a.done{background:var(--tint);color:var(--ac)}.kprog a.done b{background:var(--ac);color:#fff}.kpart{margin-top:26px}.kpart>legend+fieldset{margin-top:10px}.kpart>legend{margin:0;font-weight:700;font-size:17px;line-height:1.3}.qr-wrap{display:grid;gap:20px}@media(min-width:720px){.qr-wrap{grid-template-columns:auto minmax(0,1fr);align-items:start;gap:28px}}.qr{width:100%;max-width:240px;margin-top:12px;padding:12px;border-radius:16px;background:var(--tile)}.qr svg{width:100%;height:auto;display:block}.inv{font:700 26px/1.2 ui-monospace,Menlo,Consolas,monospace;color:var(--ink);letter-spacing:.06em;margin:4px 0 0}.bring{margin:12px 0 0;padding-left:18px;list-style:disc;color:var(--ink);font-size:15px}.bring li{margin:4px 0}.info-blk{margin-top:14px;padding:12px 14px;border-radius:14px;background:var(--tile);font-size:14px;color:var(--ink)}.info-blk p{margin:4px 0 0;color:var(--body)}.info-blk .acts{margin-top:10px}`

const LACAK_CSS = `${RATES_CSS}.trk{display:flex;gap:14px;align-items:center;margin-top:12px}.trk p{margin:0}.st{color:var(--ink);font-weight:700;font-size:18px;line-height:1.3}.steps{margin-top:20px}.steps li{position:relative;padding:0 0 16px 26px}.steps li::before{content:"";position:absolute;left:4px;top:7px;width:10px;height:10px;border-radius:50%;background:#CBD5E1}.steps li.done::before,.steps li[aria-current]::before{background:var(--ac)}.steps li.done,.steps li[aria-current]{color:var(--ink);font-weight:600}`

const TAB_CSS: Record<Shell["tab"], string> = { beranda: BERANDA_CSS, ongkir: ONGKIR_CSS, kirim: KIRIM_CSS, lacak: LACAK_CSS }

const TABS: Array<[Shell["tab"], string, string]> = [
  ["beranda", "/", "Beranda"],
  ["ongkir", "/ongkir", "Cek Ongkir"],
  ["lacak", "/lacak", "Cek Resi"],
  ["kirim", "/kirim", "Kirim dari Rumah"],
]
const HINTS: Record<Shell["tab"], string> = {
  beranda: "Alamat & layanan",
  ongkir: "Bandingkan tarif",
  lacak: "Cek status paket",
  kirim: "Isi data, dapat QR",
}

const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`

export const ICONS = {
  home: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  check: svg('<path d="m5 12.5 4.2 4.2L19 7"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
  notice: svg('<path d="M12 9v4m0 4h.01M10.3 3.9 2.4 17.5a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>'),
  ongkir: svg('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h4"/>'),
  kirim: svg('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>'),
  lacak: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  lokasi: svg('<path d="M12 21s-7-5.7-7-11a7 7 0 1 1 14 0c0 5.3-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/>'),
  star: svg('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.2 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3Z"/>'),
  ig: svg('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>'),
  tt: svg('<path d="M14 4v11.2a3.8 3.8 0 1 1-3-3.7M14 4c.4 2.4 2.2 4.2 5 4.5"/>'),
}

const SERVICE_ICON: Record<SitusService, string> = {
  packing: svg('<path d="m7.5 4.3 9 5.1M21 8l-9 5-9-5m9 5v9M3 8v8l9 5 9-5V8l-9-5-9 5Z"/>'),
  jemput: svg('<path d="M3 16V7h11v9M14 10h4l3 3v3h-7"/><circle cx="7.5" cy="17.5" r="2"/><circle cx="17.5" cy="17.5" r="2"/>'),
  cod: svg('<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>'),
  kargo: svg('<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M8 7V5h8v2M3 13h18"/>'),
  cetak_resi: svg('<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7"/>'),
  titip_resi: svg('<path d="m9 12 2 2 4-4"/><rect x="4" y="4" width="16" height="16" rx="3"/>'),
  qris: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM21 14v2M14 21h2"/>'),
  parkir: svg('<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M9 17V7h4a3 3 0 1 1 0 6H9"/>'),
}

export const wa = (phone: string, text?: string) => `https://wa.me/62${phone.replace(/\D/g, "").replace(/^(?:0|62)/, "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`
export const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`.replace(/\u00a0/g, " ")
export const formatTime = (hhmm: string) => hhmm.replace(":", ".")

/** Human label for live open/closed state (DEC-387). */
export function openStateText(st: OpenState): string {
  if (st.open && st.until === "24:00") return "Buka sampai tengah malam"
  if (st.open) return `Buka sampai ${formatTime(st.until)}`
  if (!st.next) return "Sedang tutup"
  const when = st.next.inDays === 0 ? "hari ini" : st.next.inDays === 1 ? "besok" : SITUS_DAYS[st.next.day]!
  return `Tutup, buka ${when} ${formatTime(st.next.at)}`
}

/** Allow only same-origin `/foto/...` paths emitted by the server. */
export const safePhotoPath = (p: string): string | null => (/^\/foto\/[0-9A-Za-z-]+(?:\?v=[A-Za-z0-9._-]+)?$/.test(p) ? p : null)

/** Courier code (catalog `courier_code`) → logo served same-origin at `/couriers/<key>.svg`; `w` = width at 20 px tall. */
export const COURIER_LOGOS: Record<string, { key: string; name: string; w: number }> = {
  JNE: { key: "jne", name: "JNE", w: 47 },
  JT: { key: "jt", name: "J&T Express", w: 93 },
  SiCepat: { key: "sicepat", name: "SiCepat", w: 71 },
  Sap: { key: "sap", name: "SAP Express", w: 29 },
  lion: { key: "lion", name: "Lion Parcel", w: 106 },
  anteraja: { key: "anteraja", name: "Anteraja", w: 67 },
  iDexpress: { key: "idexpress", name: "iDexpress", w: 24 },
  pos: { key: "pos", name: "Pos Indonesia", w: 29 },
  spx: { key: "spx", name: "SPX Express", w: 49 },
}
export const COURIER_KEYS = new Set(Object.values(COURIER_LOGOS).map((c) => c.key))

/** `<img>` for a courier code; `alt` empty when the name is printed beside it. Unknown codes render nothing. */
export function courierImg(code: string | null, decorative = false, h = 22): string {
  const c = code ? COURIER_LOGOS[code] : undefined
  return c ? `<img src="/couriers/${c.key}.svg" alt="${decorative ? "" : e(c.name)}" width="${Math.round((c.w * h) / 20)}" height="${h}">` : ""
}

/** Up to two initials of the outlet name (`Gerai Berkah Jaya` → `GB`); `#` when it has no letter or digit. */
export function initials(name: string, n = 2): string {
  const words = name.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []
  // The first code point, not the first UTF-16 unit: `𠮷` is two units, and a lone surrogate breaks encodeURIComponent.
  return words.slice(0, n).map((w) => Array.from(w)[0]!.toUpperCase()).join("") || "#"
}

/** White-label favicon: the outlet initial on the gerai's chosen preset colour (never the platform mark). */
export function favicon(name: string, color: SitusColor = "biru"): string {
  const c = SITUS_COLORS[color] ?? SITUS_COLORS.biru
  const svgFav = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${c.ac}"/><text x="16" y="22" text-anchor="middle" font-size="18" font-weight="700" fill="#fff">${e(initials(name, 1))}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svgFav)}`
}

/** The outlet pin, when both coordinates are valid (never Null Island 0,0). */
const pin = (o: Pick<Outlet, "latitude" | "longitude">) =>
  typeof o.latitude === "number" && typeof o.longitude === "number" && Number.isFinite(o.latitude) && Number.isFinite(o.longitude) && !(o.latitude === 0 && o.longitude === 0) ? { latitude: o.latitude, longitude: o.longitude } : null

/** `Petunjuk Arah`: owner's Google Maps link first, then the outlet pin, else a street + area search. */
export function mapUrl(o: Pick<Outlet, "latitude" | "longitude" | "address" | "area"> & { situs?: Pick<Situs, "mapsLink"> }): string | null {
  const saved = o.situs ? mapsLink(o.situs.mapsLink) : null
  if (saved) return saved
  const base = "https://www.google.com/maps/search/?api=1&query="
  const p = pin(o)
  if (p) return `${base}${p.latitude},${p.longitude}`
  const q = [o.address, o.area].filter(Boolean).join(", ")
  return q ? `${base}${encodeURIComponent(q)}` : null
}

/** Schema.org address: kelurahan and kecamatan belong to the street line, the kota is the locality, the province the region. */
function postalAddress(o: Pick<Outlet, "address" | "area" | "postalCode">): object | null {
  const parts = (o.area ?? "").split(",").map((x) => x.trim()).filter(Boolean)
  const [sub, city, region] = parts.length >= 3 ? [parts.slice(0, 2), parts[2], parts[3]] : [[], district(o.area), null]
  const street = [o.address, ...sub].filter(Boolean).join(", ")
  if (!street && !city) return null
  return { "@type": "PostalAddress", ...(street ? { streetAddress: street } : {}), ...(city ? { addressLocality: city } : {}), ...(region ? { addressRegion: region } : {}), ...(o.postalCode ? { postalCode: o.postalCode } : {}), addressCountry: "ID" }
}

/** Split an area label into kelurahan+kecamatan and kota+provinsi for unambiguous address lines. */
export function splitArea(area: string | null): { sub: string | null; city: string | null } {
  const parts = (area ?? "").split(",").map((x) => x.trim()).filter(Boolean)
  if (parts.length >= 4) return { sub: parts.slice(0, 2).join(", "), city: parts.slice(2).join(", ") }
  if (parts.length === 3) return { sub: parts.slice(0, 2).join(", "), city: parts[2]! }
  if (parts.length === 2) return { sub: parts[0]!, city: parts[1]! }
  return { sub: null, city: parts[0] ?? null }
}

/** Single-line hours summary for today (or the free-text fallback while weekly hours are unset). */
export function todayHoursText(situs: Situs, fallback: string | null, now: number): string | null {
  if (situs.hours && situs.hours.length === 7) {
    const t = localNow(situs.zone, now)
    if (situs.closedDates.includes(t.date)) return "Hari ini: Tutup"
    const h = situs.hours[t.day]
    if (!h) return "Hari ini: Tutup"
    if (h.open === "00:00" && h.close === "24:00") return "Hari ini: Buka 24 jam"
    return `Hari ini: ${formatTime(h.open)}–${formatTime(h.close)} ${situs.zone}`
  }
  return fallback ? `Buka ${fallback}` : null
}

/** Mini-site host is on the platform tenant zone (`<slug>.geraimitra.com`), not a gerai's own custom domain. */
export const onTenantZone = (host: string, zone: string) => host.split(":")[0]!.toLowerCase().endsWith(`.${zone.toLowerCase()}`)

function formatShortDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number)
  if (!y || !m || !d) return ymd
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d))
}

/** Clean 7-day hours schedule marking today and upcoming closed dates. */
export function hoursHtml(situs: Situs, now: number): string {
  if (!situs.hours || situs.hours.length !== 7) return ""
  const t = localNow(situs.zone, now)
  const off = situs.closedDates.filter((d) => d >= t.date).slice(0, 4)
  const rows = situs.hours
    .map((d, i) => {
      const isToday = i === t.day
      const cls = [isToday ? "today" : "", !d ? "closed" : ""].filter(Boolean).join(" ")
      const val = d?.open === "00:00" && d.close === "24:00" ? "24 jam" : d ? `${formatTime(d.open)}–${formatTime(d.close)} ${situs.zone}` : "Tutup"
      return `<li${cls ? ` class="${cls}"` : ""}><span>${SITUS_DAYS[i]}${isToday ? '<span class="htag">Hari ini</span>' : ""}</span><span>${val}</span></li>`
    })
    .join("")
  const offNote = off.length ? `<p class="hint">Libur: ${off.map(formatShortDate).join(", ")}</p>` : ""
  return `<ul class="hrs" aria-label="Jam buka mingguan">${rows}</ul>${offNote}`
}

const SCHEMA_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

/** Link preview and `LocalBusiness` data of an indexable page: only what the gerai filled in and the page shows. */
function shareTags(s: Shell): string {
  const o = s.outlet
  const origin = new URL(s.canonical).origin
  const logo = o.logoVersion ? `${origin}/logo?v=${encodeURIComponent(o.logoVersion)}` : null
  // The shop front tells a person which counter it is; the logo stands in until there is a photo.
  const photo = o.photos.map(safePhotoPath).find(Boolean)
  const image = photo ? `${origin}${photo}` : logo
  const at = pin(o)
  const address = postalAddress(o), map = o.situs.mapsLink ?? mapUrl(o)
  const instagram = socialHandle(o.situs.instagram, "instagram.com"), tiktok = socialHandle(o.situs.tiktok, "tiktok.com")
  const social = [instagram && `https://instagram.com/${instagram}`, tiktok && `https://www.tiktok.com/@${tiktok}`].filter(Boolean)
  const data = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${origin}/#gerai`,
    name: o.name,
    url: `${origin}/`,
    ...(image ? { image } : {}),
    ...(logo ? { logo } : {}),
    ...(o.whatsapp ? { telephone: `+${wa(o.whatsapp).slice("https://wa.me/".length)}` } : {}),
    ...(address ? { address } : {}),
    ...(map ? { hasMap: map } : {}),
    ...(at ? { geo: { "@type": "GeoCoordinates", ...at } } : {}),
    ...(o.situs.hours ? { openingHoursSpecification: o.situs.hours.flatMap((d, i) => (d ? [{ "@type": "OpeningHoursSpecification", dayOfWeek: SCHEMA_DAYS[i], opens: d.open, closes: d.close === "24:00" ? "23:59" : d.close }] : [])) } : {}),
    ...(o.situs.hours && o.situs.closedDates.length ? { specialOpeningHoursSpecification: o.situs.closedDates.map((d) => ({ "@type": "OpeningHoursSpecification", validFrom: d, validThrough: d, opens: "00:00", closes: "00:00" })) } : {}),
    ...(social.length ? { sameAs: social } : {}),
  }
  // The front page names the site; without this a search engine may show the name of the shared parent domain.
  const site = new URL(s.canonical).pathname === "/" ? { "@context": "https://schema.org", "@type": "WebSite", "@id": `${origin}/#situs`, name: o.name, url: `${origin}/`, inLanguage: "id" } : null
  return `<link rel="manifest" href="/manifest.webmanifest"><meta property="og:url" content="${e(s.canonical)}"><meta property="og:site_name" content="${e(o.name)}"><meta property="og:image" content="${e(image ?? `${origin}/bagikan/${o.situs.color}.jpg`)}"><meta property="og:image:alt" content="${image ? `${photo ? "Foto" : "Logo"} ${e(o.name)}` : "Paket di loket pengiriman"}"><meta property="og:locale" content="id_ID"><meta name="twitter:card" content="${photo || !logo ? "summary_large_image" : "summary"}">
${[data, site].filter(Boolean).map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("")}`
}

/** Public services list (inline SVG icons + exact Indonesian labels from SITUS_SERVICES). */
export function servicesSection(services: SitusService[]): string {
  if (!services.length) return ""
  return `<section class="sec" aria-labelledby="layanan"><h2 id="layanan">Layanan di gerai ini</h2><ul class="svcs" data-n="${services.length}">${services.map((k) => `<li><i>${SERVICE_ICON[k]}</i><span>${e(SITUS_SERVICES[k])}</span></li>`).join("")}</ul></section>`
}

/**
 * Page shell (DEC-247B, DEC-387, DEC-389). Header stays clean (desktop shows `Petunjuk Arah` if mapped).
 * Normal navigation is `Beranda · Cek Ongkir · Cek Resi`; phone bar shows `Lokasi` in slot 4 until `booking` is on.
 * Masked dropship tracking pages strip every gerai trace (name, colour, notice, hours, map, chat, address, Lokasi).
 */
export function page(s: Shell, body: string, scripts = "", after = ""): string {
  const o = s.outlet
  const situs = o.situs ?? DEFAULT_SITUS
  const masked = s.masked === true
  const now = s.now ?? Date.now()
  const colorKey: SitusColor = !masked && situs.color in SITUS_COLORS ? situs.color : "biru"
  const palette = SITUS_COLORS[colorKey]
  const themeCss = colorKey !== "biru" ? `:root{--ac:${palette.ac};--ac-h:${palette.dark};--tint:${palette.tint}}` : ""
  const booking = !masked && situs.booking === true
  const tabs = booking ? TABS : TABS.filter(([id]) => id !== "kirim")
  const noticeText = masked ? null : activeNotice(situs, now)
  const noticeHtml = noticeText ? `<div class="notice" role="status"><div class="wrap">${ICONS.notice}<p>${e(noticeText)}</p></div></div>` : ""
  const where = masked ? "" : [o.address, o.area].filter(Boolean).join(", ")
  const shortAddr = masked ? "" : [o.address, district(o.area)].filter(Boolean).join(", ")
  const landmark = masked ? null : situs.landmark
  const map = masked ? null : mapUrl(o)
  const reviewHref = masked ? null : mapsLink(situs.mapsLink)
  const ig = masked ? null : socialHandle(situs.instagram, "instagram.com")
  const tt = masked ? null : socialHandle(situs.tiktok, "tiktok.com")
  const chatHref = !masked && s.wa !== false && o.whatsapp ? wa(o.whatsapp, s.wa?.text) : null
  const chat = chatHref ? `<a class="btn soft" href="${e(chatHref)}" rel="noopener">Chat WhatsApp Gerai</a>` : ""
  const hoursMarkup = masked || s.hideVisitHours ? "" : hoursHtml(situs, now)
  const plainHours = !masked && !hoursMarkup && !s.hideVisitHours && o.openingHours ? `<p>Buka ${e(o.openingHours)}</p>` : ""
  const hasSocial = Boolean(ig || tt)
  const hasVisitContent = Boolean(where || landmark || hoursMarkup || plainHours || map || chat || reviewHref || hasSocial)
  const showVisit = !masked && !s.hideVisit && hasVisitContent
  const socialHtml = hasSocial
    ? `<div class="soc">${ig ? `<a href="https://instagram.com/${e(ig)}" target="_blank" rel="noopener noreferrer">${ICONS.ig}@${e(ig)}</a>` : ""}${tt ? `<a href="https://www.tiktok.com/@${e(tt)}" target="_blank" rel="noopener noreferrer">${ICONS.tt}@${e(tt)}</a>` : ""}</div>`
    : ""
  const visit = showVisit
    ? `<section class="band-visit" id="lokasi" aria-labelledby="visit"><div class="wrap visit"><div><h2 id="visit">Lokasi &amp; Jam Buka</h2>${where ? `<p>${e(where)}</p>` : ""}${landmark ? `<p class="landmark">Patokan: ${e(landmark)}</p>` : ""}${hoursMarkup || plainHours}</div>${map || chat || reviewHref || hasSocial ? `<div class="visit-side"><div class="acts">${map ? `<a class="btn white" href="${e(map)}" target="_blank" rel="noopener">Petunjuk Arah</a>` : ""}${chat}${reviewHref ? `<a class="btn white" href="${e(reviewHref)}" target="_blank" rel="noopener">${ICONS.star}Lihat Ulasan</a>` : ""}</div>${socialHtml}</div>` : ""}</div></section>`
    : ""
  const mark = masked ? '<span class="mark mono" aria-hidden="true">#</span>' : o.logoVersion ? `<img class="mark" src="/logo?v=${e(o.logoVersion)}" alt="Logo ${e(o.name)}" width="42" height="42">` : `<span class="mark mono" aria-hidden="true">${e(initials(o.name))}</span>`
  const iconTags =
    !masked && o.logoVersion
      ? `<link rel="icon" href="/favicon.ico?v=${e(o.logoVersion)}"><link rel="apple-touch-icon" href="/logo?v=${e(o.logoVersion)}">`
      : `<link rel="icon" type="image/svg+xml" href="${e(favicon(masked ? "" : o.name, colorKey))}">`
  const kec = masked ? null : district(o.area)
  const shown = masked ? "Cek Resi" : o.name
  const cur = (id: Shell["tab"]) => (s.tab === id ? ' aria-current="page"' : "")
  const bbarItems: Array<{ href: string; icon: string; label: string; active?: boolean }> = [
    { href: "/", icon: ICONS.home, label: "Beranda", active: s.tab === "beranda" },
    { href: "/ongkir", icon: ICONS.ongkir, label: "Ongkir", active: s.tab === "ongkir" },
    { href: "/lacak", icon: ICONS.lacak, label: "Cek Resi", active: s.tab === "lacak" },
    ...(booking
      ? [{ href: "/kirim", icon: ICONS.kirim, label: "Kirim", active: s.tab === "kirim" }]
      : !masked && hasVisitContent
        ? [{ href: "/#lokasi", icon: ICONS.lokasi, label: "Lokasi" }]
        : []),
  ]
  const bbar = `<nav class="bbar" aria-label="Navigasi cepat">${bbarItems.map((it) => `<a href="${it.href}"${it.active ? ' aria-current="page"' : ""}>${it.icon}<span>${it.label}</span></a>`).join("")}</nav>`
  const afterWrapped = after ? (s.tab === "beranda" ? after : `<div class="wrap">${after}</div>`) : ""
  const bodyWrapped = s.tab === "beranda" || s.tab === "ongkir" ? body : `<div class="wrap main-pad">${body}</div>`
  const headerCta = !masked && map ? `<a class="btn soft send" href="${e(map)}" target="_blank" rel="noopener">${ICONS.lokasi}Petunjuk Arah</a>` : '<span class="send"></span>'
  const subCss = s.tab === "beranda" ? "" : SUB_CSS
  const formCss = s.noForm ? "" : FORM_CSS
  const valJs = s.noForm ? "" : VALIDATION_SCRIPT
  const kbJs = s.noForm ? "" : KB_SCRIPT
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${e(s.title)}</title>${iconTags}<meta name="description" content="${e(s.description)}"><link rel="canonical" href="${e(s.canonical)}">${s.noindex ? '<meta name="robots" content="noindex">' : ""}<meta name="theme-color" content="${palette.tint}"><meta property="og:title" content="${e(s.title)}"><meta property="og:description" content="${e(s.description)}"><meta property="og:type" content="website">${masked || s.noindex ? "" : shareTags(s)}<style>${CSS}${subCss}${formCss}${TAB_CSS[s.tab]}${themeCss}</style></head><body><header class="hdr"><div class="wrap bar"><a class="brand" href="/">${mark}<span><strong class="bname">${e(shown)}</strong>${kec ? `<small>${e(kec)}</small>` : ""}</span></a><nav class="tabs" aria-label="Menu gerai">${tabs.map(([id, href, label]) => `<a href="${href}"${cur(id)}>${label}</a>`).join("")}</nav>${headerCta}<a class="mbtn" id="mnav-btn" href="#mnav" role="button" aria-controls="mnav" aria-expanded="false" aria-label="Buka menu"><i aria-hidden="true"></i>Menu</a></div></header><nav class="mnav" id="mnav" aria-label="Menu gerai (ponsel)">${tabs.map(([id, href, label]) => `<a href="${href}"${cur(id)}>${label}<small>${HINTS[id]}</small></a>`).join("")}${chatHref ? `<a class="mwa" href="${e(chatHref)}" rel="noopener">Chat WhatsApp Gerai<small>Tanya langsung</small></a>` : ""}</nav><div class="dim" id="mnav-dim"></div>${noticeHtml}<main>${bodyWrapped}${afterWrapped}${visit}</main>${bbar}<footer${showVisit ? ' class="flush"' : ""}><div class="wrap"><div>${s.attribution ? "<span>Didukung jaringan resmi GeraiExpress</span>" : `<span>${e(shown)}</span>`}${shortAddr ? `<br><span class="faddr">${e(shortAddr)}</span>` : ""}</div><a href="${e(s.brandOrigin)}/privasi" rel="noopener">Kebijakan Privasi</a></div></footer>${MENU_SCRIPT}${kbJs}${valJs}${scripts}</body></html>`
}

/** Progressive enhancement on `/`: injects `Salin Alamat` button right after `.btn.pri` only when JS runs; flips to `Tersalin`. */
export const COPY_ADDR_SCRIPT = `<script>(()=>{const d=document,c=t=>d.createElement(t);for(const g of d.querySelectorAll('[data-copy-addr]')){const x=g.dataset.copyAddr;if(!x)continue;const b=c('button');b.type='button';b.className='btn plain btn-sm';b.textContent='Salin Alamat';let t;b.onclick=async()=>{try{await navigator.clipboard.writeText(x)}catch{const a=c('textarea');a.value=x;a.style.cssText='position:fixed;opacity:0';d.body.append(a);a.select();d.execCommand('copy');a.remove()}b.textContent='Tersalin';clearTimeout(t);t=setTimeout(()=>b.textContent='Salin Alamat',2500)};const p=g.querySelector('.btn.pri');p?p.after(b):g.prepend(b)}})()</script>`

/** Hide the fixed bottom bar while an on-screen keyboard shrinks the visible viewport (DEC-260 §1.4). */
export const KB_SCRIPT = `<script>(()=>{const v=visualViewport,r=document.documentElement;if(!v)return;const s=()=>r.toggleAttribute('data-kb',v.scale<=1.01&&r.clientHeight-v.height>150);v.addEventListener('resize',s);v.addEventListener('scroll',s);s()})()</script>`

/** Phone menu: [Menu ⇄ ×] opens the page list (no JS: `#mnav` via `:target`); Escape, outside click, a link, wide screens close it. */
export const MENU_SCRIPT = `<script>(()=>{const d=document,g=i=>d.getElementById(i),on=(t,e,f)=>t.addEventListener(e,f),b=g('mnav-btn'),m=g('mnav'),k=g('mnav-dim'),h=d.querySelector('.hdr'),A='aria-expanded',C='open';if(!b||!m||!k||!h)return;m.inert=true;const o=()=>b.getAttribute(A)==='true',s=(x,r)=>{if(x)d.documentElement.style.setProperty('--hdr-b',Math.round(h.getBoundingClientRect().bottom)+8+'px');b.setAttribute(A,x);b.setAttribute('aria-label',x?'Tutup menu':'Buka menu');m.inert=!x;m.classList.toggle(C,x);k.classList.toggle(C,x);if(x){const a=m.querySelector('a');a&&a.focus({preventScroll:true})}else if(r)b.focus()};b.onclick=e=>{e.preventDefault();s(!o())};b.onkeydown=e=>{if(e.key===' '||e.key==='Spacebar'){e.preventDefault();s(!o())}};on(d,'pointerdown',e=>{o()&&!m.contains(e.target)&&!b.contains(e.target)&&s(false)});on(d,'keydown',e=>{if(e.key==='Escape'&&o()){e.preventDefault();s(false,true)}});m.onclick=e=>{e.target.closest('a')&&s(false)};on(window,'pageshow',()=>o()&&s(false));const q=matchMedia('(min-width:960px)');q.addEventListener&&on(q,'change',e=>e.matches&&o()&&s(false))})()</script>`

/**
 * Indonesian constraint validation (DEC-247 §2.4): on `invalid` a field gets an Indonesian message worded from its label
 * (`data-msg-missing` / `data-msg-invalid` override it), and only messages this net set are cleared.
 */
export const VALIDATION_SCRIPT = `<script>(()=>{const d=document,on=(e,f)=>d.addEventListener(e,f,true),ga=(f,k)=>f.getAttribute(k),ours=new WeakSet,wr=new WeakSet;let me=false;const isF=t=>t&&typeof t.setCustomValidity==='function'&&'validity'in t,lab=f=>((ga(f,'data-validity-label')||(f.labels&&f.labels[0]&&f.labels[0].textContent)||ga(f,'aria-label')||'').replace(/\\s+/g,' ').replace(/[*:]+\\s*$/,'').trim()).slice(0,60),msg=f=>{const v=f.validity,l=lab(f),n=l?' '+l:' ini',t=f.tagName==='SELECT'?'select':f.type;if(v.valueMissing)return ga(f,'data-msg-missing')||(t==='checkbox'?'Centang kotak ini untuk melanjutkan.':t==='radio'?(l?'Pilih salah satu '+l+'.':'Pilih salah satu opsi.'):t==='select'?'Pilih'+n+' terlebih dahulu.':'Kolom'+n+' wajib diisi.');const inv=ga(f,'data-msg-invalid');if(inv)return inv;if(v.badInput)return'Masukkan angka yang valid.';if(v.typeMismatch)return t==='email'?'Format email belum benar (contoh: nama@domain.com).':t==='url'?'Masukkan alamat URL lengkap (diawali https://).':'Format isian belum sesuai.';if(v.patternMismatch)return'Format'+n+' belum sesuai'+(f.placeholder?' (contoh: '+f.placeholder+')':'')+'.';if(v.tooLong)return'Maksimal '+f.maxLength+' karakter.';if(v.tooShort)return'Minimal '+f.minLength+' karakter.';if(v.rangeUnderflow)return'Nilai minimal '+f.min+'.';if(v.rangeOverflow)return'Nilai maksimal '+f.max+'.';if(v.stepMismatch)return'Masukkan kelipatan '+(f.step||'1')+'.';return'Isian belum valid.'},put=(f,m)=>{if(!wr.has(f)){const n=f.setCustomValidity;f.setCustomValidity=x=>{if(!me)ours.delete(f);n.call(f,x)};wr.add(f)}me=true;try{f.setCustomValidity(m)}finally{me=false}m?ours.add(f):ours.delete(f)},rel=f=>{ours.has(f)&&put(f,'')};on('invalid',ev=>{const f=ev.target;if(!isF(f)||(f.validity.customError&&!ours.has(f)))return;rel(f);if(f.validity.valid){ev.preventDefault();return}put(f,msg(f))});for(const t of['input','change'])on(t,ev=>{isF(ev.target)&&rel(ev.target)});on('click',ev=>{const x=ev.target&&ev.target.closest?ev.target.closest('button,input[type=submit]'):null;if(x&&x.form&&x.type==='submit')for(const f of x.form.elements)isF(f)&&rel(f)})})()</script>`

/** `/kirim/isi`: the COD price field follows the Non-COD/COD choice at once. Without JS the field simply stays visible. */
export const COD_SCRIPT = `<script>(()=>{const b=document.getElementById('codBox'),f=b&&b.closest('form');if(!f)return;const s=()=>{b.hidden=f.elements.cod.value!=='1'};f.addEventListener('change',ev=>{if(ev.target.name==='cod')s()});s()})()</script>`

/** `/kirim/isi`: highlight each of the 3 progress pills once its required fields are filled (never hides any field). */
export const KIRIM_PROGRESS_SCRIPT = `<script>(()=>{const d=document,p=d.querySelector('.kprog');if(!p)return;const req={1:['senderName','senderPhone'],2:['recipientName','recipientPhone','recipientId','recipientStreet'],3:['content','weight']},sync=()=>{for(const n of[1,2,3]){const a=p.querySelector('[data-p="'+n+'"]');a&&a.classList.toggle('done',req[n].every(id=>{const el=d.getElementById(id);return el&&String(el.value||'').trim().length>0}))}};d.addEventListener('input',sync,true);d.addEventListener('change',sync,true);sync()})()</script>`

/** Area search enhancement for a `<input data-area>` + hidden id/label inputs (works without JS via `/area?q=`). */
export const AREA_SCRIPT = `<script>(()=>{const d=document,g=i=>d.getElementById(i),c=t=>d.createElement(t),sa=(el,k,v)=>el.setAttribute(k,v);for(const box of d.querySelectorAll('[data-area]')){const id=g(box.dataset.area+'Id'),lab=g(box.dataset.area+'Label'),list=c('ul');list.className='ac';list.hidden=true;sa(list,'role','listbox');sa(box,'role','combobox');sa(box,'aria-autocomplete','list');sa(box,'aria-expanded','false');box.after(list);let t,gen=0,hl=-1,btns=[];const hide=()=>{list.hidden=true;sa(box,'aria-expanded','false');hl=-1},mark=n=>{hl=n;btns.forEach((b,i)=>{b.classList.toggle('hl',i===hl);i===hl&&b.scrollIntoView({block:'nearest'})})},msg=s=>{list.innerHTML='';btns=[];const li=c('li');li.className='ac-msg';li.textContent=s;list.append(li);list.hidden=false;sa(box,'aria-expanded','true')};box.addEventListener('input',()=>{id.value='';lab.value='';clearTimeout(t);const q=box.value.trim(),g2=++gen;if(q.length<3){hide();return}t=setTimeout(async()=>{try{msg('Mencari wilayah…');const r=await fetch('/area?q='+encodeURIComponent(q));if(g2!==gen)return;if(!r.ok)throw 0;const j=await r.json();if(g2!==gen)return;list.innerHTML='';btns=[];hl=-1;if(!j.items||!j.items.length){msg('Wilayah tidak ditemukan. Coba ketik nama kecamatan atau kode pos.');return}for(const a of j.items){const li=c('li'),b=c('button');b.type='button';b.textContent=a.label;b.onclick=()=>{id.value=a.id;lab.value=a.label;box.value=a.label;id.dispatchEvent(new Event('change',{bubbles:true}));hide()};li.append(b);list.append(li);btns.push(b)}list.hidden=false;sa(box,'aria-expanded','true')}catch{if(g2===gen)msg('Gagal memuat wilayah. Periksa koneksi lalu coba lagi.')}},250)});box.addEventListener('keydown',ev=>{if(list.hidden||!btns.length){ev.key==='Escape'&&hide();return}if(ev.key==='ArrowDown'){ev.preventDefault();mark((hl+1)%btns.length)}else if(ev.key==='ArrowUp'){ev.preventDefault();mark(hl<=0?btns.length-1:hl-1)}else if(ev.key==='Enter'&&hl>=0){ev.preventDefault();btns[hl].click()}else if(ev.key==='Escape'){ev.preventDefault();hide()}});d.addEventListener('pointerdown',ev=>{!list.hidden&&ev.target!==box&&!list.contains(ev.target)&&hide()})}})()</script>`

/** Turnstile widget (with custom-domain fallback link when the widget fails or the server refuses the check). */
export const turnstile = (siteKey: string | null, alt: string | null = null, failed = false) => widget(siteKey) + (alt ? `<div data-ts-alt${failed ? "" : " hidden"}><p class="hint" role="status">Bila verifikasi keamanan tidak berjalan di alamat ini, lanjutkan di alamat gerai berikut.</p><div class="row"><a class="btn plain" rel="nofollow" href="${e(alt)}">Buka ${e(new URL(alt).host)}</a></div></div>` : "")
const widget = (siteKey: string | null) => (siteKey ? `<div class="cf-turnstile" data-sitekey="${e(siteKey)}" data-language="id" data-appearance="interaction-only" data-error-callback="gxTsError"></div>` : `<input type="hidden" name="cf-turnstile-response" value="dev-token">`)
export const TURNSTILE_SCRIPT = (siteKey: string | null) => (siteKey ? `<script>function gxTsError(){document.querySelectorAll("[data-ts-alt]").forEach(function(x){x.hidden=false})}</script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : "")
