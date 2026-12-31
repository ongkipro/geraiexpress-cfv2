// Mini-site HTML (TASK-501, TASK-876, DEC-207, DEC-247 §2.2, DEC-387): server-rendered, light, mobile-first,
// < 35 KB per page. White-label per gerai: own logo or monogram, favicon tinted by SITUS_COLORS, soft tinted hero
// band (never stark plain white), DEC-371 soft fields, phone fixed bottom bar hidden when keyboard opens, conditional
// sections shown only when filled in, and zero personal data stored on the device. Every dynamic value is escaped.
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
  tab: "ongkir" | "kirim" | "lacak"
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
  /** Reference epoch ms for live open/closed status and active notice (defaults to `Date.now()`). */
  now?: number
}

// Keep default tokens parseable by scripts/field-contrast.test.mjs; per-gerai preset overrides are injected when non-blue.
const CSS = `:root{color-scheme:light;--ink:#0F172A;--body:#475569;--muted:#56657B;--faint:#94A3B8;--tile:#F4F6FA;--hr:rgba(15,23,42,.08);--ac:#0B4FE3;--ac-h:#083CB3;--tint:#EFF6FF;--danger:#B42318;--open-fg:#15703A;--open-bg:#EAF7EF;--closed-fg:#8A4B00;--closed-bg:#FFF4E0;--mk:#FFE66B;--field:#eff2fb;--fs:#d3daeb;--field-edge:#7c86a8;--field-hover:#e8edfa;--fsh:#8291d6;--field-off:#e9ecf4;--field-invalid:#fff5f5;--ph:#5B6A80;--sh:0 18px 44px -14px rgba(15,23,42,.1),0 2px 6px -1px rgba(15,23,42,.04)}
@property --ff{syntax:"<color>";inherits:false;initial-value:#eff2fb}
@property --fd{syntax:"<color>";inherits:false;initial-value:#d3daeb}
@property --fe{syntax:"<color>";inherits:false;initial-value:#7c86a8}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-padding:80px 0 calc(84px + env(safe-area-inset-bottom,0px))}a,button,label,summary{-webkit-tap-highlight-color:transparent}body{margin:0;font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--body);background:#fff;overflow-x:clip}
h1,h2,h3{color:var(--ink);letter-spacing:-.02em;text-wrap:balance}a{color:var(--ac);text-underline-offset:3px;transition:color .15s}a:hover,a:active{color:var(--ac-h)}[hidden]{display:none!important}
button,input,select,textarea{font-family:inherit}
.wrap{max-width:1040px;margin:0 auto;padding:0 16px}@media(min-width:720px){.wrap{padding:0 24px}}
.hdr{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.94);border-bottom:1px solid var(--hr);-webkit-backdrop-filter:saturate(1.4) blur(8px);backdrop-filter:saturate(1.4) blur(8px)}
.bar{display:flex;align-items:center;gap:10px;min-height:68px}.brand{display:flex;gap:10px;align-items:center;min-width:0;min-height:44px;flex:1;color:inherit;text-decoration:none}
.brand>span{min-width:0}.brand h1,.brand small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.brand h1{font-size:17px;line-height:1.2;margin:0;letter-spacing:-.01em}.brand:hover h1{color:var(--ac)}.brand small{display:block;font-size:13px;color:var(--muted)}
.mark{flex:none;width:42px;height:42px;border-radius:12px;object-fit:contain;background:var(--tile)}.mono{display:grid;place-items:center;background:var(--ac);color:#fff;font-weight:700}
.acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 18px;border-radius:999px;border:0;font-weight:600;font-size:15px;line-height:1;text-decoration:none;cursor:pointer;transition:.15s;text-align:center}.btn svg{flex:none;width:18px;height:18px}
.btn.pri{background:var(--ac);color:#fff}.btn.pri:hover,.btn.pri:active{background:var(--ac-h);color:#fff}
.btn.soft{background:var(--tint);color:var(--ac)}.btn.soft:hover,.btn.soft:active{background:color-mix(in srgb,var(--ac) 14%,var(--tint));color:var(--ac-h)}
.btn.plain{background:var(--tile);color:var(--ink)}.btn.plain:hover,.btn.plain:active{background:#E8ECF3;color:var(--ink)}
.btn.white{background:#fff;color:var(--ink);box-shadow:0 1px 2px rgba(15,23,42,.08)}.btn.white:hover,.btn.white:active{background:var(--tint);color:var(--ac-h)}
nav.tabs{display:none;gap:2px;padding:4px;background:var(--tile);border-radius:999px}nav.tabs a{display:flex;align-items:center;min-height:40px;padding:0 16px;border-radius:999px;color:var(--body);text-decoration:none;white-space:nowrap;font-weight:500;font-size:15px;line-height:1;transition:.15s}
nav.tabs a:hover{color:var(--ink)}nav.tabs a[aria-current=page],nav.tabs a[aria-current=page]:hover{background:#fff;color:var(--ac);font-weight:600;box-shadow:0 1px 3px rgba(15,23,42,.1)}.send{display:none!important}
.mbtn{flex:none;display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border-radius:999px;background:var(--tile);color:var(--ink);font-weight:600;font-size:15px;line-height:1;text-decoration:none}
.mbtn:hover,.mbtn:active{background:#E8ECF3;color:var(--ink)}.mbtn i{display:grid;gap:4px;width:16px}.mbtn i::before,.mbtn i::after{content:"";height:2px;border-radius:2px;background:currentColor;transition:transform .2s}.mbtn[aria-expanded=true] i::before{transform:translateY(3px) rotate(45deg)}.mbtn[aria-expanded=true] i::after{transform:translateY(-3px) rotate(-45deg)}
.mnav{display:none;position:fixed;left:16px;right:16px;top:var(--hdr-b,76px);max-width:440px;margin-left:auto;padding:8px;border-radius:20px;background:rgba(255,255,255,.98);backdrop-filter:blur(8px);box-shadow:var(--sh);z-index:30}
.mnav.open,.mnav:target{display:block}.mnav a{display:block;min-height:44px;padding:10px 14px;border-radius:12px;color:var(--ink);font-weight:600;text-decoration:none}.mnav a:hover{background:var(--tile)}.mnav a small{display:block;font-weight:400;font-size:13px;line-height:1.3;color:var(--muted)}
.mnav a[aria-current=page]{background:var(--tint);color:var(--ac)}.mnav .mwa{margin-top:6px;border-top:1px solid var(--hr);border-radius:0 0 12px 12px;color:var(--ac)}
.dim{display:none;position:fixed;inset:0;z-index:25;background:rgba(15,23,42,.18)}.dim.open{display:block}
@media(min-width:960px){.bar{display:grid;grid-template-columns:1fr auto 1fr;min-height:72px}nav.tabs{display:flex}.send{display:inline-flex!important;justify-self:end}.mbtn,.mnav,.dim,.bbar{display:none!important}}
.notice{background:var(--closed-bg);color:var(--ink);border-bottom:1px solid rgba(138,75,0,.12);font-size:14px;line-height:1.45}.notice .wrap{display:flex;align-items:flex-start;gap:10px;padding-top:10px;padding-bottom:10px}.notice svg{flex:none;width:18px;height:18px;margin-top:2px;color:var(--closed-fg)}.notice p{margin:0}
.state{display:inline-flex;align-items:center;gap:7px;min-height:28px;padding:3px 11px;border-radius:999px;font-weight:600;font-size:13px;line-height:1.3}.state i{width:7px;height:7px;border-radius:50%;background:currentColor}.state.open{background:var(--open-bg);color:var(--open-fg)}.state.closed{background:var(--closed-bg);color:var(--closed-fg)}
main{padding-bottom:8px}.main-pad{padding-top:20px;padding-bottom:8px}.stage{background:var(--tile);border-radius:22px;padding:10px}.card{background:#fff;border-radius:18px;box-shadow:var(--sh);padding:18px}
@media(min-width:720px){.stage{padding:24px}.card{padding:24px}}
h2{font-size:20px;line-height:1.25;margin:0 0 4px}h3{font-size:17px;margin:20px 0 0}
label,legend{display:block;color:var(--ink);font-weight:500;font-size:15px;line-height:1.4;margin:14px 0 6px;padding:0}fieldset{border:0;margin:0;padding:0;min-width:0}
:where(input:not([type=checkbox],[type=radio],[type=range],[type=hidden]),select,textarea){--ff:var(--field);--fd:var(--fs);--fe:var(--field-edge);width:100%;min-height:46px;font-size:16px;line-height:1.45;padding:8px 12px;border:1px solid transparent;border-radius:10px;color:var(--ink);background:linear-gradient(var(--ff),var(--ff)) padding-box,linear-gradient(to bottom,var(--fd) calc(100% - 6px),var(--fe) calc(100% - 1px)) border-box;transition:--ff .15s,--fd .15s,--fe .15s,box-shadow .15s}textarea{min-height:88px;resize:vertical}
:where(input:not([type=checkbox],[type=radio],[type=range],[type=hidden]),textarea)::placeholder{color:var(--ph);opacity:1}
@media(hover:hover){:where(input:not([type=checkbox],[type=radio],[type=range],[type=hidden]),select,textarea):hover{--ff:var(--field-hover);--fd:var(--fsh);--fe:var(--ac)}}
:is(input,select,textarea):not([type=checkbox],[type=radio],[type=range],[type=hidden]):focus-visible{--ff:#fff;--fd:var(--ac);--fe:var(--ac);outline:0;box-shadow:0 0 0 3px color-mix(in srgb,var(--ac) 24%,transparent)}
:where(input:not([type=checkbox],[type=radio],[type=range],[type=hidden]),select,textarea)[aria-invalid=true]{--ff:var(--field-invalid);--fd:var(--danger);--fe:var(--danger)}
:where(input:not([type=checkbox],[type=radio],[type=range],[type=hidden]),select,textarea):is(:disabled,[readonly]){--ff:var(--field-off);--fd:var(--field-off);--fe:var(--field-off);color:var(--ph)}
:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
.rates,.plist,.hrs,.svcs,.strip,.kprog,.steps,.ac{list-style:none;margin:0;padding:0}
.grid2{display:grid;gap:0 16px}@media(min-width:640px){.grid2{grid-template-columns:1fr 1fr}}.grid2.pair{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:10px}
.dims{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr);gap:6px;align-items:center}.dims span{color:var(--faint)}
.hint{color:var(--muted);font-size:14px;margin:6px 0 0;overflow-wrap:anywhere}.hint.sub{margin:0}.err{color:var(--danger);font-weight:500;font-size:15px;margin:6px 0 0}
.seg{display:flex;gap:8px;flex-wrap:wrap}.seg label{margin:0;display:flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border-radius:999px;background:var(--tile);cursor:pointer;transition:.15s}
.seg label:hover,.seg label:active{background:#E8ECF3}.seg label:has(input:checked),.seg label:has(input:checked):hover{background:var(--tint);color:var(--ac)}.seg input{width:18px;height:18px;margin:0;accent-color:var(--ac)}
.pair>fieldset,.grid2+fieldset,fieldset+fieldset{margin-top:14px}.pair>fieldset>legend,.grid2+fieldset>legend,fieldset+fieldset>legend{margin-top:0}.seg.unit{flex-wrap:nowrap;gap:0;border-radius:999px;background:var(--tile)}.seg.unit label{position:relative;flex:1;justify-content:center;padding:0 10px;background:transparent;font-weight:600;color:var(--muted)}
.seg.unit label:hover{background:transparent;color:var(--ink)}.seg.unit label:has(input:checked),.seg.unit label:has(input:checked):hover{background:var(--ac);color:#fff}.seg.unit input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.seg.unit label:has(input:focus-visible){outline:2px solid var(--ac);outline-offset:2px}
@media(forced-colors:active){.seg label{transition:none}.seg.unit label{outline:1px solid ButtonBorder;outline-offset:-1px}.seg.unit label:has(input:checked){outline:3px solid SelectedItem;outline-offset:-3px;background:SelectedItem;color:SelectedItemText;forced-color-adjust:none}.seg.unit label:has(input:focus-visible){outline:2px solid CanvasText;outline-offset:3px}}
@media(max-width:639px){form .btn.pri{width:100%;min-height:48px;font-size:16px}}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:18px}.out{margin-top:22px;padding-top:18px;border-top:1px solid var(--hr)}
.num{font-variant-numeric:tabular-nums;font-weight:700;color:var(--ink);white-space:nowrap}
.sec{padding-top:44px}@media(min-width:720px){.sec{padding-top:52px}}.sec h2{font-size:22px;line-height:1.18;letter-spacing:-.022em;margin:0 0 8px;max-width:26ch}.sec>p{margin:0 0 18px;max-width:54ch}
.visit{display:grid;gap:18px;padding:20px;border-radius:22px;background:var(--tile)}.visit h2{margin:0 0 6px}.visit p{margin:0 0 4px}.visit .landmark{color:var(--muted);font-size:14px}@media(min-width:780px){.visit{grid-template-columns:1.1fr .9fr;align-items:start;padding:28px;gap:28px}}
.visit-side{display:flex;flex-direction:column;gap:14px;align-items:flex-start}
.hrs{margin-top:12px;font-size:14px;max-width:340px}.hrs li{display:flex;justify-content:space-between;gap:12px;padding:5px 8px;border-radius:8px;font-variant-numeric:tabular-nums}.hrs li.today{background:var(--tint);color:var(--ink);font-weight:600}.hrs li.closed{color:var(--muted)}.hrs .htag{font-weight:600;font-size:12px;line-height:1;color:var(--ac);margin-left:6px}
.soc{display:flex;flex-wrap:wrap;gap:8px}.soc a{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 12px;border-radius:999px;background:#fff;color:var(--ink);font-weight:500;font-size:14px;line-height:1;text-decoration:none}.soc a:hover{color:var(--ac);background:var(--tint)}.soc svg{width:17px;height:17px;flex:none}
.bbar{position:fixed;left:0;right:0;bottom:0;z-index:22;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;padding:6px 6px calc(6px + env(safe-area-inset-bottom,0px));background:rgba(255,255,255,.96);border-top:1px solid var(--hr);-webkit-backdrop-filter:saturate(1.4) blur(8px);backdrop-filter:saturate(1.4) blur(8px)}
.bbar a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:48px;border-radius:12px;color:var(--body);font-weight:600;font-size:12px;line-height:1.15;text-decoration:none}.bbar a svg{width:20px;height:20px}.bbar a[aria-current=page]{background:var(--tint);color:var(--ac)}html[data-kb] .bbar{display:none}
footer{margin-top:56px;background:var(--tile);border-top:1px solid var(--hr);padding:20px 0 calc(84px + env(safe-area-inset-bottom,0px));font-size:14px}@media(min-width:960px){footer{padding:24px 0 32px}}footer .wrap{display:flex;flex-wrap:wrap;gap:0 24px;align-items:center;justify-content:space-between}footer a{display:inline-flex;align-items:center;min-height:44px;color:var(--body);text-decoration:none}footer a:hover{color:var(--ac);text-decoration:underline}
.ac{margin-top:6px;padding:6px;max-height:288px;overflow-y:auto;background:#fff;border-radius:12px;box-shadow:var(--sh)}.ac button{display:block;width:100%;text-align:left;min-height:44px;padding:8px 10px;background:#fff;border:0;border-radius:8px;font:inherit;color:var(--ink);cursor:pointer}.ac button:hover,.ac button.hl{background:var(--tile)}.ac .ac-msg{padding:10px 12px;font-size:14px;color:var(--muted)}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}`
const RATES_CSS = `.rates{margin-top:8px}.rates li{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--hr)}.rates li:first-child,.plist li:first-child{border-top:0}.clogo{flex:none;display:grid;place-items:center;width:60px;height:40px;border-radius:10px;background:var(--tile)}.clogo img{max-width:48px;max-height:22px;width:auto;height:auto}.rn{flex:1;min-width:0;color:var(--ink);font-weight:600;font-size:15px;line-height:1.35}.tag{display:block;color:var(--muted);font-weight:400;font-size:14px;line-height:1.35}.best{color:var(--ac);font-weight:600}`
const HOME_CSS = `${RATES_CSS}.hero-band{background:var(--tint);padding:20px 0 28px}@media(min-width:900px){.hero-band{padding:36px 0 44px}}.hero{display:grid;gap:20px}.lead{display:flex;flex-direction:column;gap:10px;align-items:flex-start}.lead h2{font-size:28px;line-height:1.12;letter-spacing:-.025em;margin:0;max-width:20ch}.lead p{margin:0;max-width:48ch}.cutoff{display:inline-flex;align-items:center;gap:8px;font-weight:500;font-size:15px;line-height:1.4;color:var(--ink);margin:2px 0 0}.cutoff svg{flex:none;width:18px;height:18px;color:var(--ac)}.mk{background:var(--mk);color:var(--ink);padding:0 5px;border-radius:4px;font-weight:700;white-space:nowrap}@media(min-width:720px){.lead h2{font-size:36px}}@media(min-width:900px){.hero{grid-template-columns:5fr 7fr;align-items:start;gap:40px}.lead{padding-top:16px;position:sticky;top:96px}}.hero-band .stage{background:rgba(255,255,255,.55);padding:6px}.hero-band .card{padding:18px}@media(min-width:720px){.hero-band .card{padding:24px}}.hero-band .state{background:#fff}.hero-band .fold .seg label{background:#fff}.fold{margin-top:14px;border-radius:12px;background:var(--tile);padding:0 12px}.fold>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;cursor:pointer;list-style:none;font-weight:600;font-size:15px;line-height:1.3;color:var(--ink)}.fold>summary::-webkit-details-marker,.faq-item summary::-webkit-details-marker{display:none}.fold>summary span{font-weight:400;font-size:13px;line-height:1.3;color:var(--muted);margin-left:auto}.fold>summary::after,.faq-item summary::after{content:"+";font-weight:400;font-size:19px;line-height:1;color:var(--muted);width:20px;text-align:center}.fold[open]>summary::after,.faq-item[open] summary::after{content:"−"}.fold-body{padding-bottom:12px}.photos{display:grid;gap:10px}.photos.n2,.photos.n3{grid-template-columns:1fr 1fr}.photos.n3 img:first-child{grid-column:1/3}@media(min-width:640px){.photos.n3{grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr}.photos.n3 img:first-child{grid-area:1/1/3/2;height:100%}}.photos img{display:block;width:100%;height:auto;aspect-ratio:16/10;object-fit:cover;border-radius:16px;background:var(--tile)}.svcs{margin-top:14px;display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}@media(min-width:720px){.svcs{grid-template-columns:repeat(4,minmax(0,1fr))}}.svcs li{display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:14px;background:var(--tile);color:var(--ink);font-weight:500;font-size:15px;line-height:1.35}.svcs svg{flex:none;width:20px;height:20px;color:var(--ac)}.strip{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:10px}.strip li{display:grid;place-items:center;height:60px;border-radius:14px;background:var(--tile)}.strip img{max-width:70%;max-height:24px;width:auto;height:auto}.plist{margin-top:10px;max-width:560px}.plist li{display:flex;justify-content:space-between;gap:12px;padding:11px 0;border-top:1px solid var(--hr);color:var(--ink)}.how{display:grid;gap:16px;margin:14px 0 0;padding:0;list-style:none;counter-reset:how}.how li{counter-increment:how;position:relative;padding-left:48px;min-height:36px}.how li::before{content:counter(how);position:absolute;left:0;top:2px;width:34px;height:34px;border-radius:50%;background:var(--tint);color:var(--ac);font-weight:700;display:grid;place-items:center}.how b{display:block;color:var(--ink)}@media(min-width:720px){.how{grid-template-columns:repeat(3,1fr);gap:28px}}.faqs{margin-top:8px;max-width:720px}.faqs{display:grid;gap:8px}.faq-item{border-radius:14px;background:var(--tile);padding:0 14px}.faq-item summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:48px;padding:12px 0;cursor:pointer;list-style:none;font-weight:600;color:var(--ink)}.faq-item p{margin:0 0 14px;max-width:62ch}`
const KIRIM_CSS = `.err-box{margin:14px 0 4px;padding:14px 16px;border-radius:14px;background:#FEF1F1;border-left:4px solid var(--danger)}.err-box .err{margin:0}.err-box .acts{margin-top:10px}.rules{margin:10px 0 0;padding:10px 14px;border-radius:12px;background:var(--tint);color:var(--ink);font-size:14px;line-height:1.45}.kprog{margin-top:14px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.kprog a{display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:6px 8px;border-radius:12px;background:var(--tile);color:var(--body);font-weight:600;font-size:13px;line-height:1.2;text-decoration:none;text-align:center}.kprog a b{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#fff;color:var(--ink);font-size:12px;flex:none}@media(max-width:359px){.kprog a b{display:none}}.kprog a.done{background:var(--tint);color:var(--ac)}.kprog a.done b{background:var(--ac);color:#fff}.kpart{margin-top:26px}.kpart>legend+fieldset{margin-top:10px}.kpart>legend{margin:0;font-weight:700;font-size:17px;line-height:1.3}.qr-wrap{display:grid;gap:20px}@media(min-width:720px){.qr-wrap{grid-template-columns:auto minmax(0,1fr);align-items:start;gap:28px}}.qr{width:100%;max-width:240px;margin-top:12px;padding:12px;border-radius:16px;background:var(--tile)}.qr svg{width:100%;height:auto;display:block}.inv{font:700 26px/1.2 ui-monospace,Menlo,Consolas,monospace;color:var(--ink);letter-spacing:.06em;margin:4px 0 0}.bring{margin:12px 0 0;padding-left:18px;color:var(--ink);font-size:15px}.bring li{margin:4px 0}.info-blk{margin-top:14px;padding:12px 14px;border-radius:14px;background:var(--tile);font-size:14px;color:var(--ink)}.info-blk p{margin:4px 0 0;color:var(--body)}.info-blk .acts{margin-top:10px}`
const LACAK_CSS = `${RATES_CSS}.trk{display:flex;gap:14px;align-items:center;margin-top:12px}.trk p{margin:0}.st{color:var(--ink);font-weight:700;font-size:18px;line-height:1.3}.steps{margin-top:20px}.steps li{position:relative;padding:0 0 16px 26px}.steps li::before{content:"";position:absolute;left:4px;top:7px;width:10px;height:10px;border-radius:50%;background:#CBD5E1}.steps li.done::before,.steps li[aria-current]::before{background:var(--ac)}.steps li.done,.steps li[aria-current]{color:var(--ink);font-weight:600}`
const TAB_CSS: Record<Shell["tab"], string> = { ongkir: HOME_CSS, kirim: KIRIM_CSS, lacak: LACAK_CSS }

const TABS: Array<[Shell["tab"], string, string]> = [
  ["ongkir", "/", "Cek Ongkir"],
  ["kirim", "/kirim", "Kirim dari Rumah"],
  ["lacak", "/lacak", "Lacak Paket"],
]
const HINTS: Record<Shell["tab"], string> = { ongkir: "Bandingkan ongkir ekspedisi", kirim: "Isi data dari rumah, dapat QR", lacak: "Cek status kiriman Anda" }

const svg = (d: string, box = 24) => `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`

export const ICONS = {
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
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
  return c ? `<img src="/couriers/${c.key}.svg" alt="${decorative ? "" : e(c.name)}" width="${Math.round((c.w * h) / 20)}" height="${h}" decoding="async">` : ""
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
  const svgFav = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${c.ac}"/><text x="16" y="22" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="700" fill="#fff">${e(initials(name, 1))}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svgFav)}`
}

/** The outlet pin, when both coordinates are valid (never Null Island 0,0). */
const pin = (o: Pick<Outlet, "latitude" | "longitude">) =>
  typeof o.latitude === "number" && typeof o.longitude === "number" && Number.isFinite(o.latitude) && Number.isFinite(o.longitude) && !(o.latitude === 0 && o.longitude === 0) ? { latitude: o.latitude, longitude: o.longitude } : null

/** `Petunjuk Arah`: the outlet pin, else a street + area search. */
export function mapUrl(o: Pick<Outlet, "latitude" | "longitude" | "address" | "area">): string | null {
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
  return `<section class="sec" aria-labelledby="layanan"><h2 id="layanan">Layanan di gerai ini</h2><ul class="svcs">${services.map((k) => `<li>${SERVICE_ICON[k]}<span>${e(SITUS_SERVICES[k])}</span></li>`).join("")}</ul></section>`
}

/**
 * Page shell (DEC-247B, DEC-387). Header stays clean (no WhatsApp button); phones get a fixed bottom bar hidden when
 * the keyboard opens. Masked dropship tracking pages strip every gerai trace (colour, notice, hours, chat, Lokasi).
 */
export function page(s: Shell, body: string, scripts = "", after = ""): string {
  const o = s.outlet
  const situs = o.situs ?? DEFAULT_SITUS
  const masked = s.masked === true
  const now = s.now ?? Date.now()
  const colorKey: SitusColor = !masked && situs.color in SITUS_COLORS ? situs.color : "biru"
  const palette = SITUS_COLORS[colorKey]
  const themeCss = colorKey !== "biru" ? `:root{--ac:${palette.ac};--ac-h:${palette.dark};--tint:${palette.tint}}` : ""
  const booking = masked || situs.booking !== false
  const tabs = booking ? TABS : TABS.filter(([id]) => id !== "kirim")
  const noticeText = masked ? null : activeNotice(situs, now)
  const noticeHtml = noticeText ? `<div class="notice" role="status"><div class="wrap">${ICONS.notice}<p>${e(noticeText)}</p></div></div>` : ""
  const where = masked ? "" : [o.address, o.area].filter(Boolean).join(", ")
  const landmark = masked ? null : situs.landmark
  const map = masked ? null : mapUrl(o)
  const reviewHref = masked ? null : mapsLink(situs.mapsLink)
  const ig = masked ? null : socialHandle(situs.instagram, "instagram.com")
  const tt = masked ? null : socialHandle(situs.tiktok, "tiktok.com")
  const chatHref = !masked && s.wa !== false && o.whatsapp ? wa(o.whatsapp, s.wa?.text) : null
  const chat = chatHref ? `<a class="btn soft" href="${e(chatHref)}" rel="noopener">Chat WhatsApp Gerai</a>` : ""
  const hoursMarkup = masked ? "" : hoursHtml(situs, now)
  const plainHours = !masked && !hoursMarkup && o.openingHours ? `<p>Buka ${e(o.openingHours)}</p>` : ""
  const hasSocial = Boolean(ig || tt)
  const hasVisitContent = Boolean(where || landmark || hoursMarkup || plainHours || map || chat || reviewHref || hasSocial)
  const showVisit = !masked && !s.hideVisit && hasVisitContent
  const socialHtml = hasSocial
    ? `<div class="soc">${ig ? `<a href="https://instagram.com/${e(ig)}" target="_blank" rel="noopener noreferrer">${ICONS.ig}@${e(ig)}</a>` : ""}${tt ? `<a href="https://www.tiktok.com/@${e(tt)}" target="_blank" rel="noopener noreferrer">${ICONS.tt}@${e(tt)}</a>` : ""}</div>`
    : ""
  const visit = showVisit
    ? `<section class="sec" id="lokasi" aria-labelledby="visit"><div class="visit"><div><h2 id="visit">Lokasi &amp; Jam Buka</h2>${where ? `<p>${e(where)}</p>` : ""}${landmark ? `<p class="landmark">Patokan: ${e(landmark)}</p>` : ""}${hoursMarkup || plainHours}</div>${map || chat || reviewHref || hasSocial ? `<div class="visit-side"><div class="acts">${map ? `<a class="btn white" href="${e(map)}" target="_blank" rel="noopener">Petunjuk Arah</a>` : ""}${chat}${reviewHref ? `<a class="btn white" href="${e(reviewHref)}" target="_blank" rel="noopener">${ICONS.star}Lihat Ulasan</a>` : ""}</div>${socialHtml}</div>` : ""}</div></section>`
    : ""
  const mark = masked ? '<span class="mark mono" aria-hidden="true">#</span>' : o.logoVersion ? `<img class="mark" src="/logo?v=${e(o.logoVersion)}" alt="Logo ${e(o.name)}" width="42" height="42">` : `<span class="mark mono" aria-hidden="true">${e(initials(o.name))}</span>`
  const iconTags =
    !masked && o.logoVersion
      ? `<link rel="icon" href="/favicon.ico?v=${e(o.logoVersion)}"><link rel="apple-touch-icon" href="/logo?v=${e(o.logoVersion)}">`
      : `<link rel="icon" type="image/svg+xml" href="${e(favicon(masked ? "" : o.name, colorKey))}">`
  const kec = masked ? null : district(o.area)
  const shown = masked ? "Lacak Paket" : o.name
  const cur = (id: Shell["tab"]) => (s.tab === id ? ' aria-current="page"' : "")
  const bbarItems: Array<{ href: string; icon: string; label: string; active?: boolean }> = [
    { href: "/", icon: ICONS.ongkir, label: "Ongkir", active: s.tab === "ongkir" },
    ...(booking ? [{ href: "/kirim", icon: ICONS.kirim, label: "Kirim", active: s.tab === "kirim" }] : []),
    { href: "/lacak", icon: ICONS.lacak, label: "Lacak", active: s.tab === "lacak" },
    ...(showVisit ? [{ href: "#lokasi", icon: ICONS.lokasi, label: "Lokasi" }] : []),
  ]
  const bbar = `<nav class="bbar" aria-label="Navigasi cepat">${bbarItems.map((it) => `<a href="${it.href}"${it.active ? ' aria-current="page"' : ""}>${it.icon}<span>${it.label}</span></a>`).join("")}</nav>`
  const afterWrapped = after ? `<div class="wrap">${after}</div>` : ""
  const visitWrapped = visit ? `<div class="wrap">${visit}</div>` : ""
  const bodyWrapped = s.tab === "ongkir" ? body : `<div class="wrap main-pad">${body}</div>`
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(s.title)}</title>${iconTags}<meta name="description" content="${e(s.description)}"><link rel="canonical" href="${e(s.canonical)}">
${s.noindex ? '<meta name="robots" content="noindex">' : ""}<meta name="theme-color" content="${palette.tint}"><meta property="og:title" content="${e(s.title)}"><meta property="og:description" content="${e(s.description)}"><meta property="og:type" content="website">${masked || s.noindex ? "" : shareTags(s)}
<style>${CSS}${TAB_CSS[s.tab]}${themeCss}</style></head><body>
<header class="hdr"><div class="wrap bar"><a class="brand" href="/">${mark}<span><h1>${e(shown)}</h1>${kec ? `<small>${e(kec)}</small>` : ""}</span></a>
<nav class="tabs" aria-label="Menu gerai">${tabs.map(([id, href, label]) => `<a href="${href}"${cur(id)}>${label}</a>`).join("")}</nav>
${booking ? '<a class="btn pri send" href="/kirim">Kirim Paket</a>' : '<span class="send"></span>'}<a class="mbtn" id="mnav-btn" href="#mnav" role="button" aria-controls="mnav" aria-expanded="false" aria-label="Buka menu"><i aria-hidden="true"></i>Menu</a></div></header>
<nav class="mnav" id="mnav" aria-label="Menu gerai (ponsel)">${tabs.map(([id, href, label]) => `<a href="${href}"${cur(id)}>${label}<small>${HINTS[id]}</small></a>`).join("")}${chatHref ? `<a class="mwa" href="${e(chatHref)}" rel="noopener">Chat WhatsApp Gerai<small>Tanya gerai langsung</small></a>` : ""}</nav><div class="dim" id="mnav-dim"></div>
${noticeHtml}
<main>${bodyWrapped}${afterWrapped}${visitWrapped}</main>
${bbar}
<footer><div class="wrap">${s.attribution ? "<span>Didukung jaringan resmi GeraiExpress</span>" : `<span>${e(shown)}</span>`}<a href="${e(s.brandOrigin)}/privasi" rel="noopener">Kebijakan Privasi</a></div></footer>
${MENU_SCRIPT}${KB_SCRIPT}${VALIDATION_SCRIPT}${scripts}</body></html>`
}

/** Hide the fixed bottom bar while an on-screen keyboard shrinks the visible viewport (DEC-260 §1.4). */
export const KB_SCRIPT = `<script>(()=>{const v=window.visualViewport,r=document.documentElement;if(!v)return;const s=()=>r.toggleAttribute('data-kb',v.scale<=1.01&&r.clientHeight-v.height>150);v.addEventListener('resize',s);v.addEventListener('scroll',s);s()})()</script>`

/** Phone menu: [Menu ⇄ ×] opens the page list (no JS: `#mnav` via `:target`); Escape, outside click, a link, wide screens close it. */
export const MENU_SCRIPT = `<script>(()=>{const d=document,b=d.getElementById('mnav-btn'),m=d.getElementById('mnav'),k=d.getElementById('mnav-dim'),h=d.querySelector('.hdr');if(!b||!m||!k||!h)return;m.setAttribute('inert','');
const isO=()=>b.getAttribute('aria-expanded')==='true',set=(o,back)=>{if(o)d.documentElement.style.setProperty('--hdr-b',Math.round(h.getBoundingClientRect().bottom)+8+'px');b.setAttribute('aria-expanded',o?'true':'false');b.setAttribute('aria-label',o?'Tutup menu':'Buka menu');if(o)m.removeAttribute('inert');else m.setAttribute('inert','');m.classList.toggle('open',o);k.classList.toggle('open',o);if(o){const a=m.querySelector('a');if(a)a.focus({preventScroll:true})}else if(back)b.focus()};
b.addEventListener('click',ev=>{ev.preventDefault();set(!isO())});b.addEventListener('keydown',ev=>{if(ev.key===' '||ev.key==='Spacebar'){ev.preventDefault();set(!isO())}});d.addEventListener('pointerdown',ev=>{if(isO()&&!m.contains(ev.target)&&!b.contains(ev.target))set(false)});
d.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&isO()){ev.preventDefault();set(false,true)}});m.addEventListener('click',ev=>{if(ev.target.closest('a'))set(false)});addEventListener('pageshow',()=>{if(isO())set(false)});
const mq=matchMedia('(min-width:960px)');if(mq.addEventListener)mq.addEventListener('change',ev=>{if(ev.matches&&isO())set(false)})})()</script>`

/**
 * Indonesian constraint validation (DEC-247 §2.4): on `invalid` a field gets an Indonesian message worded from its label
 * (`data-msg-missing` / `data-msg-invalid` override it), and only messages this net set are cleared.
 */
export const VALIDATION_SCRIPT = `<script>(()=>{const d=document,ours=new WeakSet,wr=new WeakSet;let me=false;const isF=t=>t&&typeof t.setCustomValidity==='function'&&'validity' in t,
lab=f=>((f.getAttribute('data-validity-label')||(f.labels&&f.labels[0]&&f.labels[0].textContent)||f.getAttribute('aria-label')||'').replace(/\\s+/g,' ').replace(/[*:]+\\s*$/,'').trim()).slice(0,60),
msg=f=>{const v=f.validity,l=lab(f),n=l?' '+l:' ini',t=f.tagName==='SELECT'?'select':f.type;
if(v.valueMissing)return f.getAttribute('data-msg-missing')||(t==='checkbox'?'Centang kotak ini untuk melanjutkan.':t==='radio'?(l?'Pilih salah satu '+l+'.':'Pilih salah satu opsi.'):t==='select'?'Pilih'+n+' terlebih dahulu.':'Kolom'+n+' wajib diisi.');
const inv=f.getAttribute('data-msg-invalid');if(inv)return inv;if(v.badInput)return 'Masukkan angka yang valid.';
if(v.typeMismatch)return t==='email'?'Format email belum benar (contoh: nama@domain.com).':t==='url'?'Masukkan alamat URL lengkap (diawali https://).':'Format isian belum sesuai.';
if(v.patternMismatch)return 'Format'+n+' belum sesuai'+(f.placeholder?' (contoh: '+f.placeholder+')':'')+'.';
if(v.tooLong)return 'Maksimal '+f.maxLength+' karakter.';if(v.tooShort)return 'Minimal '+f.minLength+' karakter.';
if(v.rangeUnderflow)return 'Nilai minimal '+f.min+'.';if(v.rangeOverflow)return 'Nilai maksimal '+f.max+'.';
if(v.stepMismatch)return 'Masukkan kelipatan '+(f.step||'1')+'.';return 'Isian belum valid.'},
put=(f,m)=>{if(!wr.has(f)){const n=f.setCustomValidity;f.setCustomValidity=x=>{if(!me)ours.delete(f);n.call(f,x)};wr.add(f)}me=true;try{f.setCustomValidity(m)}finally{me=false}if(m)ours.add(f);else ours.delete(f)},rel=f=>{if(ours.has(f))put(f,'')};
d.addEventListener('invalid',ev=>{const f=ev.target;if(!isF(f))return;if(f.validity.customError&&!ours.has(f))return;rel(f);if(f.validity.valid){ev.preventDefault();return}put(f,msg(f))},true);
for(const t of['input','change'])d.addEventListener(t,ev=>{if(isF(ev.target))rel(ev.target)},true);
d.addEventListener('click',ev=>{const x=ev.target&&ev.target.closest?ev.target.closest('button,input[type=submit]'):null;if(x&&x.form&&x.type==='submit')for(const f of x.form.elements)if(isF(f))rel(f)},true)})()</script>`

/** `/kirim`: the COD price field follows the Non-COD/COD choice at once. Without JS the field simply stays visible. */
export const COD_SCRIPT = `<script>(()=>{const b=document.getElementById('codBox'),f=b&&b.closest('form');if(!f)return;const s=()=>{b.hidden=f.elements.cod.value!=='1'};f.addEventListener('change',ev=>{if(ev.target.name==='cod')s()});s()})()</script>`

/** `/kirim`: highlight each of the 3 progress pills once its required fields are filled (never hides any field). */
export const KIRIM_PROGRESS_SCRIPT = `<script>(()=>{const p=document.querySelector('.kprog');if(!p)return;const req={1:['senderName','senderPhone'],2:['recipientName','recipientPhone','recipientId','recipientStreet'],3:['content','weight']};const sync=()=>{for(const n of[1,2,3]){const a=p.querySelector('[data-p="'+n+'"]');if(!a)continue;const ok=req[n].every(id=>{const el=document.getElementById(id);return el&&String(el.value||'').trim().length>0});a.classList.toggle('done',ok)}};document.addEventListener('input',sync,true);document.addEventListener('change',sync,true);sync()})()</script>`

/** Area search enhancement for a `<input data-area>` + hidden id/label inputs (works without JS via `/area?q=`). */
export const AREA_SCRIPT = `<script>
for(const box of document.querySelectorAll('[data-area]')){const id=document.getElementById(box.dataset.area+'Id'),lab=document.getElementById(box.dataset.area+'Label'),list=document.createElement('ul');list.className='ac';list.hidden=true;list.setAttribute('role','listbox');box.setAttribute('role','combobox');box.setAttribute('aria-autocomplete','list');box.setAttribute('aria-expanded','false');box.after(list);let t,gen=0,hl=-1,btns=[];
const hide=()=>{list.hidden=true;box.setAttribute('aria-expanded','false');hl=-1};
const mark=n=>{hl=n;btns.forEach((b,i)=>{b.classList.toggle('hl',i===hl);if(i===hl)b.scrollIntoView({block:'nearest'})})};
const msg=s=>{list.innerHTML='';btns=[];const li=document.createElement('li');li.className='ac-msg';li.textContent=s;list.append(li);list.hidden=false;box.setAttribute('aria-expanded','true')};
box.addEventListener('input',()=>{id.value='';lab.value='';clearTimeout(t);const q=box.value.trim(),g=++gen;if(q.length<3){hide();return}t=setTimeout(async()=>{try{msg('Mencari wilayah…');const r=await fetch('/area?q='+encodeURIComponent(q));if(g!==gen)return;if(!r.ok)throw 0;const j=await r.json();if(g!==gen)return;list.innerHTML='';btns=[];hl=-1;if(!j.items||!j.items.length){msg('Wilayah tidak ditemukan. Coba ketik nama kecamatan atau kode pos.');return}for(const a of j.items){const li=document.createElement('li'),b=document.createElement('button');b.type='button';b.textContent=a.label;b.onclick=()=>{id.value=a.id;lab.value=a.label;box.value=a.label;id.dispatchEvent(new Event('change',{bubbles:true}));hide()};li.append(b);list.append(li);btns.push(b)}list.hidden=false;box.setAttribute('aria-expanded','true')}catch{if(g===gen)msg('Gagal memuat wilayah. Periksa koneksi lalu coba lagi.')}},250)});
box.addEventListener('keydown',ev=>{if(list.hidden||!btns.length){if(ev.key==='Escape')hide();return}if(ev.key==='ArrowDown'){ev.preventDefault();mark((hl+1)%btns.length)}else if(ev.key==='ArrowUp'){ev.preventDefault();mark(hl<=0?btns.length-1:hl-1)}else if(ev.key==='Enter'&&hl>=0){ev.preventDefault();btns[hl].click()}else if(ev.key==='Escape'){ev.preventDefault();hide()}});
document.addEventListener('pointerdown',ev=>{if(!list.hidden&&ev.target!==box&&!list.contains(ev.target))hide()})}
</script>`

/** Turnstile widget (with custom-domain fallback link when the widget fails or the server refuses the check). */
export const turnstile = (siteKey: string | null, alt: string | null = null, failed = false) => widget(siteKey) + (alt ? `<div data-ts-alt${failed ? "" : " hidden"}><p class="hint" role="status">Bila verifikasi keamanan tidak berjalan di alamat ini, lanjutkan di alamat gerai berikut.</p><div class="row"><a class="btn plain" rel="nofollow" href="${e(alt)}">Buka ${e(new URL(alt).host)}</a></div></div>` : "")
const widget = (siteKey: string | null) => (siteKey ? `<div class="cf-turnstile" data-sitekey="${e(siteKey)}" data-language="id" data-appearance="interaction-only" data-error-callback="gxTsError" style="margin-top:12px"></div>` : `<input type="hidden" name="cf-turnstile-response" value="dev-token">`)
export const TURNSTILE_SCRIPT = (siteKey: string | null) => (siteKey ? `<script>function gxTsError(){document.querySelectorAll("[data-ts-alt]").forEach(function(x){x.hidden=false})}</script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : "")
