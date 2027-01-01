// Mini-site HTML (TASK-501, TASK-876, TASK-878, DEC-207, DEC-247 §2.2, DEC-387, DEC-389): server-rendered, light,
// mobile-first, < 35 KB per page. White-label per gerai: own logo or monogram, favicon tinted by SITUS_COLORS, soft
// tinted hero band, calm counter illustration when no photo is uploaded, DEC-371 soft fields on form pages only, phone
// fixed bottom bar hidden when keyboard opens, and zero personal data stored on the device. Every dynamic value is escaped.
import {
  activeNotice,
  COURIER_LOGO_SPEC,
  cutoffToday,
  DEFAULT_SITUS,
  localNow,
  mapsLink,
  SITUS_COLORS,
  situsTheme,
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
  /** Page body renders its own full-bleed tinted header band (e.g., `/kirim` brief). */
  band?: boolean
  /** Omit form CSS and constraint validation JS on read-only pages (`/` profile and `/kirim` brief). */
  noForm?: boolean
  /** Omit schema.org JSON-LD and OG tags on non-indexable POST responses (e.g., `POST /ongkir`). */
  noShare?: boolean
  /** Reference epoch ms for live open/closed status and active notice (defaults to `Date.now()`). */
  now?: number
}

// Keep default tokens parseable by scripts/field-contrast.test.mjs; per-gerai preset overrides are injected when non-blue.
const CSS = `:root{color-scheme:light;--ink:#0F172A;--body:#475569;--muted:#56657B;--faint:#94A3B8;--hr:#0f172a14;--danger:#B42318;--open-fg:#15703A;--open-bg:#EAF7EF;--closed-fg:#8A4B00;--closed-bg:#FFF4E0;--mk:#FFE66B;--field-off:#e9ecf4;--field-invalid:#fff5f5;--ph:#5B6A80;--sec-gap:48px;--sh:0 20px 48px -12px color-mix(in srgb,var(--ac) 20%,transparent),0 2px 6px -1px #0f172a0a}*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-padding:88px 0 24px}a,button,label,summary{-webkit-tap-highlight-color:transparent}body{margin:0;padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left);font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--body);background:#fff;overflow-x:clip}h1,p{overflow-wrap:anywhere}svg[aria-hidden="true"]{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}h1,h2,h3{color:var(--ink);letter-spacing:-.02em;text-wrap:balance}b,strong{font-weight:500}a{color:var(--ac);text-underline-offset:3px}a:is(:hover,:active){color:var(--ac-h)}[hidden]{display:none!important}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}button,input,select,textarea{font-family:inherit}ul,ol,.notice p,.visit p{margin:0}ul,ol{padding:0;list-style:none}.bar,.brand,.acts,.tabs a,.soc a{display:flex;align-items:center}.btn,.mbtn,.state,.cutoff,.hdr-dir,footer a{display:inline-flex;align-items:center}.brand,.btn,.tabs a,.mbtn,.mnav a,.soc a,footer a,.hdr-dir{text-decoration:none}.btn,.tabs,.tabs a,.mbtn,.state,.soc a{border-radius:999px}.brand,.btn,.mbtn,.mnav a,.soc a,footer a,.hdr-dir{min-height:44px}.btn,.tabs a,.mbtn,.hrs .htag,.soc a{line-height:1}.btn svg,.notice svg,.cutoff svg{flex:none;width:18px;height:18px}.num,.hrs li{font-variant-numeric:tabular-nums}.wrap{max-width:1040px;margin:0 auto;padding:0 16px}.hdr{-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:0 2px 12px color-mix(in srgb,var(--ac) 10%,transparent);position:sticky;top:0;z-index:20;background:#fffffff2}.bar{gap:12px;min-height:68px}.brand{gap:12px;min-width:0;flex:1;color:inherit}.brand>span{min-width:0}.bname,.brand small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bname{font-size:16px;font-weight:500;line-height:1.2;color:var(--ink)}.brand:hover .bname{color:var(--ac)}.brand small{font-size:14px;color:var(--muted)}.mark{flex:none;width:40px;height:40px;border-radius:12px;object-fit:contain;background:var(--tile)}.mono{display:grid;place-items:center;background:linear-gradient(135deg,var(--ac),var(--ac-h));color:#fff;font-weight:600}.acts{flex-wrap:wrap;gap:8px}.btn{justify-content:center;gap:8px;padding:0 16px;border:0;font-weight:600;font-size:16px;cursor:pointer;text-align:center}.btn.pri{background:var(--ac);color:#fff}.btn.pri:is(:hover,:active){background:var(--ac-h)}.btn.soft{background:var(--tint);color:var(--ac)}.btn.soft:is(:hover,:active){background:color-mix(in srgb,var(--ac) 12%,var(--tint));color:var(--ac-h)}.btn.plain,.btn.white{background:var(--tile);color:var(--ink)}.btn:is(.plain,.white):is(:hover,:active){background:var(--tile-h)}.tabs{display:none;gap:2px;padding:4px;background:var(--tile)}.tabs a{min-height:40px;padding:0 12px;color:var(--body);white-space:nowrap;font-weight:400;font-size:14px}.tabs a:hover{color:var(--ink)}.tabs a[aria-current=page]{background:#fff;box-shadow:0 1px 4px #0f172a1f;color:var(--ac);font-weight:600}.send{display:none!important}.mbtn{flex:none;gap:8px;padding:0 16px;background:var(--tint);color:var(--ac);font-weight:600;font-size:16px}.mbtn:is(:hover,:active,[aria-expanded=true]){background:var(--tile-h);color:var(--ac-h)}.mbtn i{display:grid;gap:4px;width:16px}.mbtn i::before,.mbtn i::after{content:"";height:2px;border-radius:2px;background:currentColor}.mbtn[aria-expanded=true] i::before{transform:translateY(3px) rotate(45deg)}.mbtn[aria-expanded=true] i::after{transform:translateY(-3px) rotate(-45deg)}.mnav{visibility:hidden;opacity:0;transform:translateY(-8px);position:fixed;max-height:calc(100dvh - var(--hdr-b,72px) - 16px);overflow-y:auto;left:8px;right:8px;top:calc(var(--hdr-b,72px) + 8px);padding:8px;border-radius:16px;background:#fff;box-shadow:var(--sh);z-index:30}.mnav:focus{outline:0}.hdr:has([aria-expanded=true]){z-index:31;background:#fff}@media(max-width:959px){.hdr{top:8px;margin:8px 8px 0;border-radius:16px}.hdr .wrap{padding:0 8px;min-height:60px}.notice{margin:8px 8px 0;border-radius:16px}.notice .wrap{padding:12px}}body:has(.hero-band,.sub-band){background:linear-gradient(color-mix(in srgb,var(--tint) 70%,#fff) 0 0) 0 0/100% 90px no-repeat #fff}body:has(.hero-band,.sub-band):has(.notice){background-size:100% 160px}.mnav.open,.mnav:target{visibility:visible;opacity:1;transform:none}.mnav a{display:flex;align-items:center;gap:12px;min-height:50px;padding:0 12px;border-radius:12px;color:var(--ink);font-weight:500}.mnav a svg{box-sizing:border-box;width:36px;height:36px;padding:8px;flex:none;border-radius:12px;background:var(--tint);color:var(--ac)}.mnav a[aria-current=page] svg{background:#fff}.mnav a:focus-visible{outline-offset:-3px}.mnav a:hover{background:var(--tile)}.mnav a[aria-current=page]{background:var(--tint);color:var(--ac);font-weight:600}.dim{visibility:hidden;opacity:0;position:fixed;inset:0;z-index:25;background:color-mix(in srgb,var(--ac-h) 18%,transparent);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}@media(prefers-reduced-motion:no-preference){.mnav,.dim{transition:opacity .22s ease,transform .22s ease,visibility .22s}.open{transition-property:opacity,transform!important}.mbtn,.mbtn i::before,.mbtn i::after,.mnav a{transition:transform .22s ease,background-color .22s ease,color .22s ease}}.dim.open{visibility:visible;opacity:1}.notice{background:var(--closed-bg);color:var(--ink);font-size:14px;line-height:1.45}.notice .wrap{display:flex;align-items:flex-start;gap:12px;padding-block:12px}.notice svg{margin-top:2px;color:var(--closed-fg)}.state{gap:8px;min-height:28px;padding:4px 12px;font-weight:500;font-size:14px;line-height:1.3}.state i{width:7px;height:7px;border-radius:50%;background:currentColor}.state.open{background:var(--open-bg);color:var(--open-fg)}.state.closed{background:var(--closed-bg);color:var(--closed-fg)}.cutoff{gap:8px;font-size:14px;line-height:1.45;color:var(--ink);margin:12px 0 0}.cutoff svg{color:var(--ac)}h1{font-size:24px;font-weight:700;line-height:1.15;margin:0 0 8px}h2{font-size:20px;font-weight:600;line-height:1.25;margin:0 0 16px}:focus-visible{outline:3px solid var(--ac);outline-offset:2px}.hint{color:var(--muted);font-size:14px;margin:8px 0 0;overflow-wrap:anywhere}.num{font-weight:500;color:var(--ink);white-space:nowrap}.sec,.band-visit{padding-top:var(--sec-gap)}.sec h2{max-width:28ch}.visit{display:grid;gap:24px}.visit p{margin-bottom:8px;overflow-wrap:break-word}.visit .landmark{color:var(--muted);font-size:14px}.vrow{display:flex;align-items:flex-start;gap:8px}.vrow svg{width:16px;height:16px;flex:none;margin-top:4px;color:var(--ac)}.vrow.landmark svg{color:var(--muted)}.visit-side,.visit-side .acts,.soc{display:grid;gap:12px;width:100%}.visit-side .acts .btn,.soc a{width:100%}.hrs{margin:16px -8px 0}.hrs+.cutoff{margin-top:16px}.hrs li{display:flex;justify-content:space-between;gap:12px;padding:4px 8px;border-radius:12px}.hrs li.today{background:var(--tint);color:var(--ink);font-weight:500}.hrs li.closed{color:var(--muted)}.hrs .htag{font-weight:500;font-size:12px;color:var(--ac);margin-left:8px}.soc a{justify-content:center;gap:8px;padding:0 12px;background:var(--tile);color:var(--ink);font-weight:500;font-size:14px}.soc a:hover{color:var(--ac);background:var(--tile-h)}.soc svg{width:17px;height:17px;flex:none}footer{margin-top:var(--sec-gap);background:#fff;border-top:1px solid var(--hr);padding:24px 0 calc(24px + env(safe-area-inset-bottom));font-size:14px}footer .wrap{display:flex;flex-wrap:wrap;gap:4px 24px;align-items:center;justify-content:space-between}.faddr{color:var(--muted);overflow-wrap:break-word}footer a{color:var(--body)}footer a:hover{color:var(--ac);text-decoration:underline}@media(min-width:720px){.wrap{padding:0 24px}}@media(min-width:720px) and (max-width:959px){.mnav{left:16px;right:16px}.hdr:not(#_),.notice:not(#_){margin-inline:16px}}@media(min-width:780px){.visit{grid-template-columns:1fr 1fr;align-items:start;gap:48px}.visit:not(:has(.visit-side)){grid-template-columns:1fr}.soc:has(a+a){grid-template-columns:1fr 1fr}}@media(min-width:860px){:root{--sec-gap:64px}h2{font-size:24px}}@media(min-width:960px){.bar{display:grid;grid-template-columns:1fr auto 1fr;min-height:72px;gap:16px}.hdr{top:12px;margin:12px auto 0;width:calc(100% - 32px);max-width:1040px;border-radius:16px}.notice{width:calc(100% - 32px);max-width:1040px;margin:8px auto 0;border-radius:16px}.tabs{display:flex}.send:not([hidden]){display:inline-flex!important;justify-self:end}.mbtn,.mnav,.dim{display:none!important}footer{padding:24px 0 32px}}@media(min-width:1120px){.tabs a{padding:0 16px;font-size:16px}}@media(max-height:480px){.hdr{position:relative;top:0}}`

const CARD_CSS = `.card{background:#fff;border-radius:16px;box-shadow:var(--sh);padding:16px}h3{font-size:16px;font-weight:500;margin:24px 0 0}.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:16px}.card>p,.from-line{max-width:64ch}.from-line{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;font-size:14px;line-height:1.45;color:var(--body);margin:0 0 16px}.from-line>span{display:inline-flex;align-items:flex-start;gap:8px}.from-line svg{width:16px;height:16px;flex:none;margin-top:4px;color:var(--ac)}.from-line a{padding:16px 0;text-decoration:none;font-weight:500;white-space:nowrap}.from-line a:is(:hover,:active){text-decoration:underline}@media(min-width:960px){.from-line a{display:none}}.from-line strong{color:var(--ink)}@media(min-width:720px){.card{padding:24px}}`
const SUB_CSS = `.sub-band{background:linear-gradient(color-mix(in srgb,var(--tint) 70%,#fff),#fff);padding:24px 0}${CARD_CSS}.card form+.err{margin-top:16px}@media(min-width:860px){.sub-band{padding:48px 0 32px}}`

const FORM_CSS = `@property --ff{syntax:"<color>";inherits:false;initial-value:#eff2fb}@property --fd{syntax:"<color>";inherits:false;initial-value:#d3daeb}@property --fe{syntax:"<color>";inherits:false;initial-value:#7c86a8}label,legend{display:block;color:var(--ink);font-weight:500;font-size:14px;line-height:1.4;margin:16px 0 8px;padding:0}fieldset{border:0;margin:0;padding:0;min-width:0}:where(input:not([type=radio],[type=hidden]),textarea){--ff:var(--field);--fd:var(--fs);--fe:var(--field-edge);width:100%;min-height:48px;font-size:16px;line-height:1.45;padding:8px 12px;border:1px solid transparent;border-radius:12px;color:var(--ink);background:linear-gradient(var(--ff),var(--ff)) padding-box,linear-gradient(to bottom,var(--fd) calc(100% - 6px),var(--fe) calc(100% - 1px)) border-box;&::placeholder{color:var(--ph);opacity:1}@media(hover:hover){&:hover{--ff:var(--field-hover);--fd:var(--fsh);--fe:var(--ac)}}&:focus-visible{--ff:#fff;--fd:var(--ac);--fe:var(--ac);outline:2px solid transparent;box-shadow:0 0 0 3px color-mix(in srgb,var(--ac) 24%,transparent)}&[aria-invalid=true]{--ff:var(--field-invalid);--fd:var(--danger);--fe:var(--danger)}&:is(:disabled,[readonly]){--ff:var(--field-off);--fd:var(--field-off);--fe:var(--field-off);color:var(--ph)}}.grid2{display:grid;gap:0 16px}.grid2.pair{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:12px}.dims{display:grid;grid-template-columns:1fr auto 1fr auto 1fr;gap:8px;align-items:center}.dims span{color:var(--faint)}.dims input{min-width:0;padding-inline:8px;text-align:center}@media (max-width:400px){.dims{gap:4px}.dims input{padding-inline:4px}}.seg{display:flex;gap:8px;flex-wrap:wrap}.seg label{margin:0;display:flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:999px;background:var(--tile);cursor:pointer}.seg label:is(:hover,:active){background:var(--tile-h)}.seg label:has(input:checked){background:var(--tint);color:var(--ac)}.seg input{width:18px;height:18px;margin:0;accent-color:var(--ac)}.pair>fieldset,.grid2+fieldset,fieldset+fieldset{margin-top:16px}.pair>fieldset>legend,.grid2+fieldset>legend,fieldset+fieldset>legend{margin-top:0}.seg.unit{flex-wrap:nowrap;gap:4px;padding:2px;border-radius:999px;background:var(--tile)}.seg.unit label{position:relative;flex:1;min-width:44px;justify-content:center;min-height:44px;padding:0 12px;background:transparent;font-weight:500;color:var(--body)}.seg.unit label:hover{background:transparent;color:var(--ink)}.seg.unit label:has(input:checked){background:#fff;color:var(--ac);font-weight:600}.seg.unit input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.seg.unit label:has(input:focus-visible){outline:2px solid var(--ac);outline-offset:2px}@media(forced-colors:active){.seg label{transition:none}.seg.unit label{outline:1px solid ButtonBorder;outline-offset:-1px}.seg.unit label:has(input:checked){outline:3px solid SelectedItem;outline-offset:-3px;background:SelectedItem;color:SelectedItemText;forced-color-adjust:none}.seg.unit label:has(input:focus-visible){outline:2px solid CanvasText;outline-offset:3px}}@media(max-width:639px){form .btn.pri{width:100%;min-height:48px;font-size:16px}}.ac{margin-top:8px;padding:8px;max-height:288px;overflow-y:auto;background:#fff;border-radius:12px;box-shadow:var(--sh)}.ac button{display:block;width:100%;text-align:left;min-height:44px;padding:8px 12px;background:#fff;border:0;border-radius:12px;font:inherit;color:var(--ink);cursor:pointer}.ac button:hover,.ac button.hl{background:var(--tile)}.ac .ac-msg{padding:12px;font-size:14px;color:var(--muted)}.cf-turnstile:not(:empty){margin-top:12px}.out{margin-top:24px;padding-top:16px;border-top:1px solid var(--hr)}.err{color:var(--danger);font-weight:500;font-size:14px;margin:8px 0 0}`

const RATES_CSS = `.rates{margin-top:8px}.rates li{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--hr)}.rates li:first-child,.plist li:first-child{border-top:0}.clogo{flex:none;display:flex;align-items:center;justify-content:center;width:66px;height:32px}.clogo img{--s:.72}.rn{flex:1;min-width:0;color:var(--ink);font-weight:500;font-size:16px;line-height:1.35}.tag{display:block;color:var(--muted);font-weight:400;font-size:14px;line-height:1.35}.best{color:var(--ac);font-weight:500}`

const FOLD_CSS = `.fold{margin-top:16px;border-radius:16px;background:var(--tile);padding:0 16px}.fold>summary{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;cursor:pointer;list-style:none;font-weight:500;font-size:14px;line-height:1.3;color:var(--ink)}.fold>summary::-webkit-details-marker{display:none}.fold>summary>span{font-weight:400;font-size:14px;line-height:1.3;color:var(--muted);margin-left:auto}.fold>summary>.fsum{display:inline-flex;align-items:center;gap:8px;margin-left:0;font-weight:500;font-size:14px;color:var(--ink)}.fsum svg{width:17px;height:17px;color:var(--ac);flex:none}.fold>summary::after{content:"+";font-weight:400;font-size:20px;line-height:1;color:var(--muted);width:20px;text-align:center}.fold[open]>summary::after{content:"−"}.fold-body{padding-bottom:12px}`

const LOGO_CSS =
  `img[data-c]{--s:1;display:block;width:calc(var(--w)*var(--s));height:calc(var(--h)*var(--s));position:relative;top:calc(var(--dy,0px)*var(--s))}` +
  Object.values(COURIER_LOGO_SPEC)
    .map((c) => `img[data-c=${c.key}]{--w:${c.w}px;--h:${c.h}px${c.dy ? `;--dy:${c.dy}px` : ""}}`)
    .join("")

const BERANDA_CSS = `.mk{background:var(--mk);color:var(--ink);padding:1px 4px;border-radius:4px;font-weight:500;-webkit-box-decoration-break:clone;box-decoration-break:clone}.phero,.about-grid,.photos-sub,.svcs,.how{display:grid}.pcopy,.addr-card,.loket{display:flex;flex-direction:column}.pcopy h1,.tagline,.addr-street,.addr-line,.addr-mark,.addr-hrs,.ilust,.about-copy p{margin:0}.addr-street,.addr-line,.addr-mark{overflow-wrap:break-word}.hero-band{background:linear-gradient(color-mix(in srgb,var(--tint) 70%,#fff),#fff);padding:24px 0}.phero{gap:24px}.pcopy{gap:12px;align-items:flex-start}.pcopy h1{font-size:clamp(1.5rem,3.6vw,2.25rem);line-height:1.15;letter-spacing:-.02em;max-width:19ch}.tagline{font-size:16px;line-height:1.45;max-width:44ch}.loket{gap:12px;min-width:0}.loket-sw{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;border-radius:16px;background:var(--tile-h)}.loket-ch{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:48px;padding:8px 4px;border-radius:12px;text-decoration:none;text-align:center;font-weight:500;font-size:12px;line-height:1.2;color:var(--body);cursor:pointer}.loket-ch svg{width:16px;height:16px;flex:none}.btn.quiet{background:0;color:var(--body);font-weight:500;font-size:14px;padding:0 12px}.btn.quiet svg{width:16px;height:16px}.btn.quiet:is(:hover,:active){background:var(--tile);color:var(--ink)}.loket-ch:is([aria-current=true],[aria-selected=true]){background:#fff;color:var(--ac);font-weight:600}.loket-ch:not([aria-current=true],[aria-selected=true]):hover{color:var(--ink)}.loket-stage,.loket-pane{min-width:0}.loket-stage{position:relative}.addr-card{background:#fff;border-radius:16px;padding:16px;box-shadow:var(--sh);min-width:0;gap:12px}.addr-card .state{align-self:flex-start}.hrs-fold{margin:-12px 0}.addr-row,.addr-mark,.addr-hrs{display:flex;align-items:flex-start;gap:8px}.addr-row svg,.addr-mark svg,.addr-hrs svg{flex:none;width:16px;height:16px;margin-top:4px;color:var(--ac)}.addr-row>div{min-width:0}.addr-street{font-size:20px;font-weight:600;line-height:1.28;color:var(--ink)}.addr-line{line-height:1.4}.addr-mark{line-height:1.45;color:var(--ink)}.addr-hrs{font-weight:500;line-height:1.35;color:var(--ink)}.hrs-fold>summary.addr-hrs{align-items:center;min-height:44px;cursor:pointer;list-style:none}.hrs-fold>summary.addr-hrs svg{margin-top:0}.faq-item summary::-webkit-details-marker,.hrs-fold>summary::-webkit-details-marker{display:none}.hrs-fold>summary::after,.faq-item summary::after{content:"+";font-size:20px;line-height:1;color:var(--muted);width:20px;text-align:center}.hrs-fold>summary::after{margin-left:auto}.hrs-fold[open]>summary::after,.faq-item[open] summary::after{content:"−"}.hrs-fold .hrs{margin:2px 0 8px;background:var(--tile);border-radius:12px;padding:8px}.addr-acts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px}.addr-acts .btn.pri,.addr-acts .btn.quiet:only-child,.addr-acts .btn.pri+.btn.quiet:last-child{grid-column:1/-1}.addr-acts .btn{width:100%}.hero-media,.ilust{width:100%}.ilust{background:none}.ilust img,.hero-img,.shopfront{display:block;width:100%;border-radius:16px}.ilust img,.hero-img{object-fit:cover;background:var(--tile)}.shopfront{height:auto;background:linear-gradient(var(--tint) 88.33%,var(--tile-h) 0)}.sf-ac{color:var(--ac)}.ilust figcaption{margin-top:8px;font-size:12px;line-height:1.3;color:var(--muted)}.hero-img{height:150px}.about-grid{gap:24px}.about-copy p{font-size:16px;line-height:1.6;max-width:58ch}.about-ilust,.cara-ilust{display:none}.photos-sub{gap:12px}.photos-sub img{display:block;width:100%;height:160px;object-fit:cover;border-radius:16px;background:var(--tile)}.photos-sub.n2{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;padding-bottom:2px}.photos-sub.n2::-webkit-scrollbar{display:none}.photos-sub.n2 img{flex:0 0 84%;scroll-snap-align:start;min-width:0}.svcs{gap:12px 24px}.svcs li{display:flex;align-items:center;gap:12px;min-width:0;color:var(--ink);font-size:16px;line-height:1.4}.svcs svg{flex:none;width:20px;height:20px;color:var(--ac)}.strip{--sc:3;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 12px}.strip:is([data-n="2"],[data-n="4"]){--sc:2}.strip li{display:flex;align-items:center;justify-content:center;flex:0 0 calc((100% - (var(--sc) - 1)*12px)/var(--sc));min-height:44px}.strip[data-n="1"] li{flex:0 1 auto}.strip img{--s:1.08}.strip-hint{margin:8px 0 0;font-size:12px;color:var(--muted);text-align:center}.how{gap:16px}.how li{display:grid;grid-template-columns:20px minmax(0,1fr);column-gap:12px;align-items:start}.how i{display:grid;place-items:center;width:20px;height:20px;margin-top:2px;color:var(--ac)}.how svg{width:20px;height:20px}.how b{display:block;font-size:16px;font-weight:500;color:var(--ink)}.how span{display:block;font-size:14px;margin-top:2px}.plist li{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid var(--hr);color:var(--ink)}.plist li:first-child{border-top:0}.faqs{border-top:1px solid var(--hr)}.faq-item{border-bottom:1px solid var(--hr)}.faq-item summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:52px;padding:16px 0;cursor:pointer;list-style:none;font-weight:500;font-size:16px;color:var(--ink)}.faq-item summary:hover{color:var(--ac)}.faq-item p{margin:0 0 16px;max-width:66ch;font-size:16px;line-height:1.55}@media(min-width:520px){.loket-ch{flex-direction:row;gap:8px;min-height:44px;padding:4px 12px;font-size:14px}}@media(min-width:640px){.addr-acts{display:flex;flex-wrap:wrap;align-items:center}.addr-acts .btn{width:auto}.addr-acts .btn.quiet{padding:0 8px}.strip{gap:12px 16px}.strip li{flex:0 0 calc((100% - (var(--sc) - 1)*16px)/var(--sc))}.strip[data-n="1"] li,.strip:is([data-n="2"],[data-n="3"],[data-n="4"]) li{flex:0 0 auto}.strip:is([data-n="2"],[data-n="3"],[data-n="4"]){gap:12px 32px}.strip[data-n="5"]{--sc:5}.strip:is([data-n="7"],[data-n="8"]){--sc:4}.strip img{--s:1.3}}@media(min-width:680px){.svcs{grid-template-columns:repeat(3,1fr)}.svcs[data-n="4"]{grid-template-columns:repeat(2,1fr)}}@media(min-width:720px){.addr-card{padding:24px}.how:not(.stack){grid-template-columns:repeat(3,1fr);gap:32px}.how:not(.stack) li{display:flex;flex-direction:column;gap:8px}.plist{display:grid;grid-template-columns:1fr 1fr;gap:0 32px}.plist li:nth-child(2){border-top:0}.plist[data-n="1"]{grid-template-columns:1fr}}@media(min-width:600px) and (max-width:859px){.shopfront{height:240px}.photos-sub.n2 img{flex:1 1 0}}@media(min-width:860px){.hero-band{padding:48px 0 32px}.phero{grid-template-columns:1fr 1fr;grid-template-rows:auto minmax(160px,1fr);gap:24px 48px}.pcopy{grid-column:1;grid-row:1}.pcopy h1{max-width:none}.hero-media{grid-column:1;grid-row:2;position:relative;min-height:0}.hero-media>:is(.hero-img,.ilust){position:absolute;inset:0;height:100%}.hero-media>.ilust{display:flex;flex-direction:column}.hero-media>.ilust .shopfront{flex:1 1 0;min-height:0;height:100%}.phero:is([data-panel="ongkir"],[data-panel="resi"]) .hero-media{max-height:220px}.photos-sub img,.about-ilust img,.cara-ilust img{height:220px}.loket{grid-column:2;grid-row:1/3;align-self:start}.loket-ch{font-size:14px;padding:0 4px}.about-grid,.cara-grid{display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:start}.about-ilust,.photos-sub,.cara-ilust{display:block}.photos-sub:not(.n2){max-width:480px}.photos-sub.n2{display:grid;grid-template-columns:1fr 1fr;overflow:visible;padding-bottom:0}.photos-sub.n2 img{flex:initial}}@media(min-width:860px) and (max-width:1039px){.addr-acts{display:grid}}@media(min-width:960px){.svcs:is([data-n="4"],[data-n="7"],[data-n="8"]){grid-template-columns:repeat(4,1fr)}.strip{gap:12px 32px}.strip li{flex:0 0 auto}.strip:is([data-n="6"],[data-n="7"],[data-n="8"],[data-n="9"]){flex-wrap:nowrap;justify-content:space-between;gap:8px 12px}.strip:is([data-n="6"],[data-n="7"],[data-n="8"],[data-n="9"])+.strip-hint{text-align:left}.strip img{--s:1.12}}`

const ONGKIR_CSS = `.hero-band{background:linear-gradient(color-mix(in srgb,var(--tint) 70%,#fff),#fff);padding:24px 0}.hero-band+.band-visit{margin-top:0}.hero{display:grid;gap:24px}.o-head{display:flex;flex-direction:column;gap:16px}.o-head h1{font-size:clamp(1.45rem,4vw,2.25rem);margin:0}.o-facts{display:flex;flex-direction:column;align-items:flex-start;gap:12px}.o-facts .from-line,.o-facts .cutoff{margin:0}.o-facts .from-line{font-size:16px}.o-facts .cutoff svg{width:16px;height:16px}.o-now{display:flex;flex-wrap:wrap;align-items:center;gap:0 16px}.o-now a{padding:12px 0;margin:-8px 0;font-size:14px;line-height:20px;font-weight:500;text-decoration:none}@media(min-width:960px){.o-now a{display:none}}.o-meta{display:flex;flex-direction:column;gap:24px;align-items:flex-start}.hero-band .card h2{font-size:20px;margin:0}.hero-band .state,.hero-band .fold .seg label{background:#fff}.lead-pts{display:grid;gap:8px;font-size:14px;color:var(--ink)}.lead-pts li{display:flex;align-items:flex-start;gap:8px}.lead-pts svg{flex:none;width:17px;height:17px;margin-top:2px;color:var(--ac)}.lead-strip{--ls:3;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:12px;width:100%}.lead-strip:is([data-n="2"],[data-n="4"]){--ls:2}.lead-strip[data-n="8"]{--ls:4}.lead-strip li{display:flex;align-items:center;justify-content:center;flex:0 0 calc((100% - (var(--ls) - 1) * 12px) / var(--ls))}.lead-strip[data-n="1"] li{flex:0 1 auto}.lead-strip img{--s:1}.bn,.sn{margin:0 0 12px;padding:12px 16px;border-radius:12px;font-size:14px;font-weight:500}.bn{background:var(--tint);color:var(--ac)}.sn{background:var(--closed-bg);color:var(--closed-fg)}.out[data-busy]>:not(.bn),.out[data-stale] .rates{opacity:.48}button:disabled{opacity:.72;cursor:wait}@media(min-width:900px){.hero-band{padding:48px 0 32px}.hero{grid-template-columns:5fr 7fr;grid-template-rows:auto 1fr;gap:24px 48px;align-items:stretch}.o-head{grid-column:1;grid-row:1;padding-top:4px}.o-head h1{max-width:22ch}.o-meta{grid-column:1;grid-row:2;align-self:start}.hero:not(:has(.out)) .o-meta{align-self:stretch}.hero:not(:has(.out)) .lead-strip{margin-top:auto}.hero .card{grid-column:2;grid-row:1/3;padding:24px}.hero-band .card h2{margin:0 0 4px}.hero-band .fold{margin-top:16px}.hero-band .row{margin-top:16px}}`

const KIRIM_CSS = `textarea{min-height:88px;resize:vertical}@media(min-width:640px){.grid2:not(.pair){grid-template-columns:1fr 1fr}}.brief-band{background:linear-gradient(color-mix(in srgb,var(--tint) 70%,#fff),#fff);padding:24px 0}@media(min-width:860px){.brief-band{padding:48px 0 32px}}.brief-band h1{font-size:clamp(1.65rem,4vw,2.25rem);font-weight:700;margin:0 0 12px}.brief-band .wrap>p{margin:0;font-size:16px;max-width:52ch}.brief-band .wrap .from-line{font-size:14px;margin:0 0 16px}.bsteps{display:grid;gap:16px;margin-top:24px;counter-reset:bs}@media(min-width:720px){.bsteps{grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}}.bsteps li{counter-increment:bs;display:grid;grid-template-columns:26px minmax(0,1fr);column-gap:12px;align-items:baseline}.bsteps li::before{content:"0" counter(bs);font-size:14px;font-weight:500;line-height:1.4;letter-spacing:.04em;color:var(--muted);font-variant-numeric:tabular-nums}.bsteps b{display:block;color:var(--ink);font-size:16px;font-weight:500}.bsteps span{display:block;font-size:14px;color:var(--body);margin-top:2px}.brief-grid{display:grid;gap:24px;margin-top:24px;align-items:start}@media(min-width:720px){.brief-grid{grid-template-columns:1fr 1fr;gap:32px}}.brief-box h2{font-size:20px;font-weight:600;margin:0 0 12px}.blist{display:grid;gap:8px}.blist li{display:flex;align-items:flex-start;gap:12px;font-size:16px;color:var(--ink)}.blist svg{flex:none;width:18px;height:18px;margin-top:4px;color:var(--ac)}.brief-acts{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}@media(max-width:639px){.brief-acts .btn,.card>.row .btn,.qr-wrap .row .btn{width:100%}}.err-box{margin:16px 0 4px;padding:16px;border-radius:16px;background:#FEF1F1;border-left:4px solid var(--danger)}.err-box .err{margin:0}.err-box .acts{margin-top:12px}.rules{margin:12px 0 0;padding:12px 16px;border-radius:16px;background:var(--tint);color:var(--ink);font-size:14px;line-height:1.45}.kprog{margin-top:16px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.kprog a{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:8px;border-radius:12px;background:var(--tile);color:var(--body);font-weight:500;font-size:14px;line-height:1.2;text-decoration:none;text-align:center}.kprog a b{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#fff;color:var(--ink);font-size:12px;font-weight:500;flex:none}@media(max-width:359px){.kprog a b{display:none}}.kprog a.done{background:var(--tint);color:var(--ac);font-weight:600}.kprog a.done b{background:#fff;color:var(--ac)}.kpart{margin-top:24px}.kpart>legend+fieldset{margin-top:12px}.kpart>legend{margin:0;font-weight:600;font-size:16px;line-height:1.3}.qr-wrap{display:grid;gap:24px}@media(min-width:720px){.qr-wrap{grid-template-columns:auto minmax(0,1fr);align-items:start;gap:24px}}.qr{width:100%;max-width:240px;margin:12px auto 0;padding:12px;border-radius:16px;background:var(--tile)}@media(min-width:720px){.qr{margin:12px 0 0}}.qr svg{width:100%;height:auto;display:block}.inv{font:600 24px/1.2 ui-monospace,Menlo,Consolas,monospace;color:var(--ink);letter-spacing:.06em;margin:4px 0 0}.bring{margin:12px 0 0;padding-left:16px;list-style:disc;color:var(--ink);font-size:16px}.bring li{margin:4px 0}.info-blk{margin-top:16px;padding:12px 16px;border-radius:16px;background:var(--tile);font-size:14px;color:var(--ink)}.info-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.info-blk p{margin:4px 0 0;color:var(--body)}.info-blk .acts{margin-top:12px}`

const LACAK_CSS = `@media (min-width:768px){.find{display:grid;grid-template-columns:1fr auto;column-gap:12px}.find>*{grid-column:1/-1}.find>input{grid-column:1}.find>.row{grid-column:2;grid-row:3;margin:0}}.trk{display:flex;gap:16px;align-items:center;margin-top:12px}.trk p{margin:0}.trk .clogo{width:76px;height:34px}.trk .clogo img{--s:.84}.st{color:var(--ink);font-weight:600;font-size:20px;line-height:1.3}.steps{margin-top:24px}.steps li{position:relative;padding:0 0 16px 24px}.steps li:last-child{padding-bottom:0}.steps li::before{content:"";position:absolute;left:4px;top:7px;width:10px;height:10px;border-radius:50%;background:#CBD5E1}.steps li:not(:last-child)::after{content:"";position:absolute;left:8px;top:17px;bottom:0;width:2px;background:#CBD5E1}.steps li.done::after{background:var(--ac)}.steps li.done::before,.steps li[aria-current]::before{background:var(--ac)}.steps li.done,.steps li[aria-current]{color:var(--ink);font-weight:500}.busy-note{margin:0;padding:12px 16px;border-radius:12px;background:var(--tint);color:var(--ac);font-size:14px;font-weight:500}.out[data-busy="1"]>:not(.busy-note){opacity:.48}.out[data-busy="1"] .busy-note+*{margin-top:12px}.card button.btn:disabled{opacity:.72;cursor:wait}`

const TAB_CSS: Record<Shell["tab"], string> = { beranda: BERANDA_CSS, ongkir: ONGKIR_CSS, kirim: KIRIM_CSS, lacak: LACAK_CSS }

const TABS: Array<[Shell["tab"], string, string]> = [
  ["beranda", "/", "Beranda"],
  ["ongkir", "/ongkir", "Cek Ongkir"],
  ["lacak", "/lacak", "Cek Resi"],
  ["kirim", "/kirim", "Kirim dari Rumah"],
]

// Browsers keep these files for a day: the address carries the start of their SHA-256, so a changed file is fetched at once.
// `identity.test.ts` fails when a file changes and its address does not.
export const SPRITE = "/ikon.svg?9967"
const useIcon = (id: string) => `<svg aria-hidden="true"><use href="${SPRITE}#${id}"/></svg>`

const ICON_KEYS = ["home", "clock", "check", "info", "notice", "ongkir", "kirim", "lacak", "lokasi", "star", "ig", "tt", "wa", "flag", "compare", "scale", "ruler"] as const
type IconName = (typeof ICON_KEYS)[number]

export const ICONS = Object.fromEntries(ICON_KEYS.map((k) => [k, useIcon(k)])) as Record<IconName, string>

const TAB_ICON: Record<Shell["tab"], IconName> = { beranda: "home", ongkir: "ongkir", lacak: "lacak", kirim: "kirim" }

const clampText = (s: string, max: number) => {
  const chars = Array.from(s.trim())
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : chars.join("")
}

/** Crisp architectural shopfront SVG in the gerai's own accent colour; static geometry lives in `/situs/ikon.svg`. */
export function shopfrontSvg(name: string, area: string | null, st: OpenState | null): string {
  const label = clampText(name, 34)
  const sub = area ? clampText(area, 38) : ""
  const fs = Math.min(16, Math.max(12, Math.floor(300 / Math.max(Array.from(label).length, 12))))
  const badge = st
    ? st.open
      ? '<rect x="332" y="135" width="46" height="18" rx="9" fill="#EAF7EF"/><text x="355" y="147.5" font-size="10" font-weight="600" fill="#15703A">BUKA</text>'
      : '<rect x="328" y="135" width="52" height="18" rx="9" fill="#FFF4E0"/><text x="354" y="147.5" font-size="10" font-weight="600" fill="#8A4B00">TUTUP</text>'
    : ""
  return `<svg class="shopfront" viewBox="0 0 480 240" role="img" aria-label="Ilustrasi tampak depan ${e(name)}"><use href="${SPRITE}#toko"/><use class="sf-ac" href="${SPRITE}#toko-ac"/><g text-anchor="middle"><text x="240" y="${sub ? 69 : 75}" font-size="${fs}" font-weight="600" fill="#fff">${e(label)}</text>${sub ? `<text x="240" y="83" font-size="10.5" fill="#cbd5e1">${e(sub)}</text>` : ""}${badge}</g></svg>`
}

const SERVICE_ICON: Record<SitusService, string> = {
  packing: useIcon("packing"),
  jemput: useIcon("jemput"),
  cod: useIcon("cod"),
  kargo: useIcon("kargo"),
  cetak_resi: useIcon("cetak_resi"),
  titip_resi: useIcon("titip_resi"),
  qris: useIcon("qris"),
  parkir: useIcon("parkir"),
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

/** Courier code (catalog `courier_code`) → logo served same-origin at `/couriers/<key>.svg`, sized from the shared ink-area table. */
export const COURIER_LOGOS: Readonly<Record<string, { readonly key: string; readonly name: string; readonly w: number; readonly h: number; readonly dy: number }>> = COURIER_LOGO_SPEC
export const COURIER_KEYS = new Set<string>(Object.values(COURIER_LOGO_SPEC).map((c) => c.key))

/** `<img>` for a courier code; `alt` empty when the name is printed beside it. Unknown codes render nothing. */
export function courierImg(code: string | null, decorative = false): string {
  const c = code && Object.prototype.hasOwnProperty.call(COURIER_LOGOS, code) ? COURIER_LOGOS[code] : undefined
  return c ? `<img data-c="${c.key}" src="/couriers/${c.key}.svg" alt="${decorative ? "" : e(c.name)}" width="${c.w}" height="${c.h}">` : ""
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
  const offNote = off.length ? `<p class="hint">Libur: ${off.map((d) => e(formatShortDate(d))).join(", ")}</p>` : ""
  return `<ul class="hrs" aria-label="Jam buka mingguan">${rows}</ul>${offNote}`
}

const SCHEMA_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

/** Link preview and `LocalBusiness` data of an indexable page: only what the gerai filled in and the page shows. */
function shareTags(s: Shell): string {
  const o = s.outlet
  const origin = new URL(s.canonical).origin
  const logo = o.logoVersion ? `${origin}/logo?v=${encodeURIComponent(o.logoVersion)}` : null
  // The shop front tells a person which counter it is; the logo stands in until there is a photo.
  const photos = o.photos.map(safePhotoPath).filter(Boolean)
  const photo = photos[0]
  const image = photo ? `${origin}${photo}` : logo
  const at = pin(o)
  const address = postalAddress(o), map = mapUrl(o)
  const instagram = socialHandle(o.situs.instagram, "instagram.com"), tiktok = socialHandle(o.situs.tiktok, "tiktok.com")
  const social = [instagram && `https://instagram.com/${instagram}`, tiktok && `https://www.tiktok.com/@${tiktok}`].filter(Boolean)
  const data = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${origin}/#gerai`,
    name: o.name,
    url: `${origin}/`,
    ...(image ? { image: photos.length > 1 ? photos.map((x) => `${origin}${x}`) : image } : {}),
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
  const site = new URL(s.canonical).pathname === "/" ? { "@context": "https://schema.org", "@type": "WebSite", "@id": `${origin}/#situs`, name: o.name, url: `${origin}/`, inLanguage: "id", publisher: { "@id": `${origin}/#gerai` } } : {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [["Beranda", `${origin}/`], [TABS.find(([id]) => id === s.tab)![2], s.canonical]].map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
  }
  return `<link rel="manifest" href="/manifest.webmanifest"><meta property="og:url" content="${e(s.canonical)}"><meta property="og:site_name" content="${e(o.name)}"><meta property="og:image" content="${e(image ?? `${origin}/bagikan/${o.situs.color}.jpg`)}"><meta property="og:image:alt" content="${image ? `${photo ? "Foto" : "Logo"} ${e(o.name)}` : "Paket di loket pengiriman"}"><meta property="og:locale" content="id_ID"><meta name="twitter:card" content="${photo || !logo ? "summary_large_image" : "summary"}">
${[data, site].map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("")}`
}

/** Public services list (inline SVG icons + exact Indonesian labels from SITUS_SERVICES). */
export function servicesSection(services: SitusService[]): string {
  if (!services.length) return ""
  return `<section class="sec" aria-labelledby="layanan"><h2 id="layanan">Layanan di gerai ini</h2><ul class="svcs" data-n="${services.length}">${services.map((k) => `<li>${SERVICE_ICON[k]}<span>${e(SITUS_SERVICES[k])}</span></li>`).join("")}</ul></section>`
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
  const palette = situsTheme(colorKey)
  const themeCss = `:root{--ac:${palette.ac};--ac-h:${palette.dark};--tint:${palette.tint};--tile:${palette.tile};--tile-h:${palette.tileHover};--field:${palette.field};--field-hover:${palette.fieldHover};--fs:${palette.fieldSide};--fsh:${palette.fieldSideHover};--field-edge:${palette.fieldEdge}}`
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
  const chat = chatHref ? `<a class="btn soft" href="${e(chatHref)}" rel="noopener">${ICONS.wa}Chat WhatsApp Gerai</a>` : ""
  const hoursMarkup = masked ? "" : hoursHtml(situs, now)
  const plainHours = !masked && !hoursMarkup && o.openingHours ? `<p class="vrow">${ICONS.clock}<span>Buka ${e(o.openingHours)}</span></p>` : ""
  const cutoff = !masked && s.tab === "beranda" ? cutoffToday(situs, now) : null
  const cutoffMarkup = cutoff ? `<p class="cutoff">${ICONS.clock}<span>Diantar sebelum ${formatTime(cutoff)} ${situs.zone}, berangkat hari itu juga</span></p>` : ""
  const hasSocial = Boolean(ig || tt)
  const hasVisitContent = Boolean(where || landmark || hoursMarkup || plainHours || cutoffMarkup || map || chat || reviewHref || hasSocial)
  const showVisit = !masked && !s.hideVisit && hasVisitContent
  const socialHtml = hasSocial
    ? `<div class="soc">${ig ? `<a href="https://instagram.com/${e(ig)}" target="_blank" rel="noopener noreferrer">${ICONS.ig}@${e(ig)}</a>` : ""}${tt ? `<a href="https://www.tiktok.com/@${e(tt)}" target="_blank" rel="noopener noreferrer">${ICONS.tt}@${e(tt)}</a>` : ""}</div>`
    : ""
  const visit = showVisit
    ? `<section class="band-visit" id="lokasi" aria-labelledby="visit"><div class="wrap"><h2 id="visit">Lokasi &amp; Jam Buka</h2><div class="visit"><div>${where ? `<p class="vrow">${ICONS.lokasi}<span>${e(where)}</span></p>` : ""}${landmark ? `<p class="vrow landmark">${ICONS.flag}<span>Patokan: ${e(landmark)}</span></p>` : ""}${hoursMarkup || plainHours}${cutoffMarkup}</div>${map || chat || reviewHref || hasSocial ? `<div class="visit-side"><div class="acts">${map ? `<a class="btn white" href="${e(map)}" target="_blank" rel="noopener">${ICONS.lokasi}Petunjuk Arah</a>` : ""}${chat}${reviewHref ? `<a class="btn white" href="${e(reviewHref)}" target="_blank" rel="noopener">${ICONS.star}Lihat Ulasan</a>` : ""}</div>${socialHtml}</div>` : ""}</div></div></section>`
    : ""
  const mark = masked ? '<span class="mark mono" aria-hidden="true">#</span>' : o.logoVersion ? `<img class="mark" src="/logo?v=${e(o.logoVersion)}" alt="Logo ${e(o.name)}" width="42" height="42">` : `<span class="mark mono" aria-hidden="true">${e(initials(o.name))}</span>`
  const iconTags =
    !masked && o.logoVersion
      ? `<link rel="icon" href="/favicon.ico?v=${e(o.logoVersion)}"><link rel="apple-touch-icon" href="/logo?v=${e(o.logoVersion)}">`
      : `<link rel="icon" type="image/svg+xml" href="${e(favicon(masked ? "" : o.name, colorKey))}">`
  const kec = masked ? null : district(o.area)
  const shown = masked ? "Cek Resi" : o.name
  const cur = (id: Shell["tab"]) => (s.tab === id ? ' aria-current="page"' : "")
  const afterWrapped = after ? (s.tab === "beranda" ? after : `<div class="wrap">${after}</div>`) : ""
  const bodyWrapped = s.tab === "beranda" || s.tab === "ongkir" || s.band ? body : `<div class="sub-band"><div class="wrap">${body}</div></div>`
  const headerCta = !masked && map ? `<a class="hdr-dir send"${s.tab === "beranda" ? " hidden" : ""} href="${e(map)}" target="_blank" rel="noopener">Petunjuk Arah</a>` : '<span class="send"></span>'
  const subCss = s.tab === "beranda" ? "" : s.tab === "ongkir" ? CARD_CSS : SUB_CSS
  const formCss = s.noForm ? "" : s.tab === "ongkir" || s.tab === "lacak" ? `/*gx-form*/${FORM_CSS}${RATES_CSS}${FOLD_CSS}/*gx-end*/` : FORM_CSS
  const tabCss = s.tab === "lacak" ? `/*gx-lacak*/${LACAK_CSS}/*gx-lacak-end*/` : TAB_CSS[s.tab]
  const valJs = s.noForm ? "" : VALIDATION_SCRIPT
  const logoCss = s.tab === "beranda" || s.tab === "ongkir" || s.tab === "lacak" ? LOGO_CSS : ""
  const mnavHtml = `<nav class="mnav" id="mnav" tabindex="-1" aria-label="Menu gerai (ponsel)">${tabs.map(([id, href, label]) => `<a href="${href}"${cur(id)}>${ICONS[TAB_ICON[id]]}${label}</a>`).join("")}${!masked && hasVisitContent ? `<a href="${showVisit ? "" : "/"}#lokasi">${ICONS.lokasi}Lokasi &amp; Jam Buka</a>` : ""}${chatHref ? `<a href="${e(chatHref)}" rel="noopener">${ICONS.wa}Chat WhatsApp Gerai</a>` : ""}</nav>`
  const contentHtml = `<header class="hdr"><div class="wrap bar"><a class="brand" href="/">${mark}<span><strong class="bname">${e(shown)}</strong>${kec ? `<small>${e(kec)}</small>` : ""}</span></a><nav class="tabs" aria-label="Menu gerai">${tabs.map(([id, href, label]) => `<a href="${href}"${cur(id)}>${label}</a>`).join("")}</nav>${headerCta}<a class="mbtn" id="mnav-btn" href="#mnav" role="button" aria-controls="mnav" aria-expanded="false" aria-label="Buka menu"><i aria-hidden="true"></i>Menu</a></div></header>${mnavHtml}<div class="dim" id="mnav-dim"></div>${noticeHtml}<main>${bodyWrapped}${afterWrapped}${visit}</main><footer><div class="wrap"><div>${s.attribution ? "<span>Didukung jaringan resmi GeraiExpress</span>" : `<span>${e(shown)}</span>`}${shortAddr ? `<br><span class="faddr">${e(shortAddr)}</span>` : ""}</div><a href="${e(s.brandOrigin)}/privasi" rel="noopener">Kebijakan Privasi</a></div></footer>`
  return `<!doctype html><html lang="id"${masked ? ' data-masked="1"' : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${e(s.title)}</title>${iconTags}<meta name="description" content="${e(s.description)}"><link rel="canonical" href="${e(s.canonical)}">${`<meta name="robots" content="${s.noindex ? "noindex" : "max-image-preview:large"}">`}<meta name="theme-color" content="${palette.tint}"><meta property="og:title" content="${e(s.title)}"><meta property="og:description" content="${e(s.description)}"><meta property="og:type" content="website">${masked || s.noindex || s.noShare ? "" : shareTags(s)}<style>${CSS}${subCss}${logoCss}${formCss}${tabCss}${themeCss}</style></head><body>${contentHtml}${MENU_SCRIPT}${valJs}${scripts}</body></html>`
}

/** Static progressive script for `/`, `/ongkir`, and `/kirim/isi` (area search, 3-way loket switch, lazy forms, quick weights, masked redirect, Salin Alamat, courier services). */
export const LOKET_SCRIPT = '<script src="/situs/loket.js?6b55" defer></script>'

/** Phone menu: [Menu ⇄ ×] opens the page list (no JS: `#mnav` via `:target`); Escape, outside click, a link, wide screens close it. */
export const MENU_SCRIPT = `<script>(()=>{const d=document,g=i=>d.getElementById(i),on=(t,e,f)=>t.addEventListener(e,f),b=g('mnav-btn'),m=g('mnav'),k=g('mnav-dim'),h=d.querySelector('.hdr'),A='aria-expanded',C='open';if(!b||!m||!k||!h)return;m.inert=true;const o=()=>b.getAttribute(A)==='true',s=(x,r,y)=>{if(x)d.documentElement.style.setProperty('--hdr-b',Math.round(h.getBoundingClientRect().bottom)+'px');b.setAttribute(A,x);b.setAttribute('aria-label',x?'Tutup menu':'Buka menu');m.inert=!x;m.classList.toggle(C,x);k.classList.toggle(C,x);if(x){(y&&m.querySelector('a')||m).focus({preventScroll:true})}else if(r)b.focus()};b.onclick=e=>{e.preventDefault();s(!o(),false,!e.detail)};b.onkeydown=e=>{if(e.key===' '||e.key==='Spacebar'){e.preventDefault();s(!o(),false,true)}};on(d,'pointerdown',e=>{o()&&!m.contains(e.target)&&!b.contains(e.target)&&s(false)});on(d,'keydown',e=>{if(e.key==='Escape'&&o()){e.preventDefault();s(false,true)}});m.onclick=e=>{e.target.closest('a')&&s(false)};on(window,'pageshow',()=>o()&&s(false));const q=matchMedia('(min-width:960px)');q.addEventListener&&on(q,'change',e=>e.matches&&o()&&s(false))})()</script>`

/**
 * Indonesian constraint validation (DEC-247 §2.4): on `invalid` a field gets an Indonesian message worded from its label
 * (`data-msg-missing` / `data-msg-invalid` override it), and only messages this net set are cleared.
 */
export const VALIDATION_SCRIPT = `<script>(()=>{const d=document,on=(e,f)=>d.addEventListener(e,f,true),ga=(f,k)=>f.getAttribute(k),ours=new WeakSet,wr=new WeakSet;let me=false;const isF=t=>t&&typeof t.setCustomValidity==='function'&&'validity'in t,lab=f=>((ga(f,'data-validity-label')||(f.labels&&f.labels[0]&&f.labels[0].textContent)||ga(f,'aria-label')||'').replace(/\\s+/g,' ').replace(/[*:]+\\s*$/,'').trim()).slice(0,60),msg=f=>{const v=f.validity,l=lab(f),n=l?' '+l:' ini',t=f.tagName==='SELECT'?'select':f.type;if(v.valueMissing)return ga(f,'data-msg-missing')||(t==='checkbox'?'Centang kotak ini untuk melanjutkan.':t==='radio'?(l?'Pilih salah satu '+l+'.':'Pilih salah satu opsi.'):t==='select'?'Pilih'+n+' terlebih dahulu.':'Kolom'+n+' wajib diisi.');const inv=ga(f,'data-msg-invalid');if(inv)return inv;if(v.badInput)return'Masukkan angka yang valid.';if(v.typeMismatch)return t==='email'?'Format email belum benar (contoh: nama@domain.com).':t==='url'?'Masukkan alamat URL lengkap (diawali https://).':'Format isian belum sesuai.';if(v.patternMismatch)return'Format'+n+' belum sesuai'+(f.placeholder?' (contoh: '+f.placeholder+')':'')+'.';if(v.tooLong)return'Maksimal '+f.maxLength+' karakter.';if(v.tooShort)return'Minimal '+f.minLength+' karakter.';if(v.rangeUnderflow)return'Nilai minimal '+f.min+'.';if(v.rangeOverflow)return'Nilai maksimal '+f.max+'.';if(v.stepMismatch)return'Masukkan kelipatan '+(f.step||'1')+'.';return'Isian belum valid.'},put=(f,m)=>{if(!wr.has(f)){const n=f.setCustomValidity;f.setCustomValidity=x=>{if(!me)ours.delete(f);n.call(f,x)};wr.add(f)}me=true;try{f.setCustomValidity(m)}finally{me=false}m?ours.add(f):ours.delete(f)},rel=f=>{ours.has(f)&&put(f,'')};on('invalid',ev=>{const f=ev.target;if(!isF(f)||(f.validity.customError&&!ours.has(f)))return;rel(f);if(f.validity.valid){ev.preventDefault();return}put(f,msg(f))});for(const t of['input','change'])on(t,ev=>{isF(ev.target)&&rel(ev.target)});on('click',ev=>{const x=ev.target&&ev.target.closest?ev.target.closest('button,input[type=submit]'):null;if(x&&x.form&&x.type==='submit')for(const f of x.form.elements)isF(f)&&rel(f)})})()</script>`

/**
 * `/lacak`: a search changes only what stands under the form (DEC-412). A masked parcel wears another page around it, so
 * that one, and every failure, loads the address as the form would without JavaScript.
 */
export const LACAK_SCRIPT = `<script>(()=>{const d=document,F='form[action="/lacak"]',f=d.querySelector(F);if(!f)return;const box=f.parentElement,b=f.querySelector('[type=submit]'),label=b.innerHTML,idle=()=>{b.disabled=false;b.style.minWidth='';b.innerHTML=label;box.removeAttribute('aria-busy')},say=d.createElement('p');say.className='sr-only';say.setAttribute('role','status');box.after(say);let n=0,ab;const wa=r=>[...r.querySelectorAll('a[href*="//wa.me/"]')].filter(a=>!a.closest('#hasil'));f.addEventListener('submit',async ev=>{ev.preventDefault();const me=++n,u='/lacak?q='+encodeURIComponent(f.elements.q.value.trim());ab?.abort();ab=new AbortController();b.style.minWidth=b.offsetWidth+'px';b.disabled=true;b.textContent='Mencari\u2026';box.setAttribute('aria-busy','true');const prev=box.querySelector('#hasil.out');if(prev){prev.style.minHeight=Math.round(prev.getBoundingClientRect().height)+'px';prev.dataset.busy='1';if(!prev.querySelector('.busy-note')){const p=d.createElement('p');p.className='busy-note';p.setAttribute('role','status');p.textContent='Mencari status kiriman\u2026';prev.prepend(p)}}else{while(f.nextSibling)f.nextSibling.remove();const p=d.createElement('div');p.className='out';p.id='hasil';p.dataset.busy='1';p.innerHTML='<p class="busy-note" role="status">Mencari status kiriman\u2026</p>';box.append(p)}try{const x=new DOMParser().parseFromString(await(await fetch(u,{signal:ab.signal})).text(),'text/html');if(me!==n)return;const g=x.querySelector(F);if(!g||x.documentElement.dataset.masked||d.documentElement.dataset.masked)throw 0;while(f.nextSibling)f.nextSibling.remove();while(g.nextSibling)box.append(d.adoptNode(g.nextSibling));const w=wa(x);wa(d).forEach((a,i)=>{if(w[i])a.href=w[i].href});history.replaceState(null,'',u);idle();box.querySelectorAll('.cf-turnstile').forEach(t=>window.turnstile&&turnstile.render(t,{sitekey:t.dataset.sitekey,language:'id',appearance:'interaction-only','error-callback':gxTsError}));const tg=box.querySelector('#hasil h2, .err');if(tg){const hb=(d.querySelector('.hdr')?.getBoundingClientRect().bottom||76)+8,r=tg.getBoundingClientRect();if(r.top<hb||r.bottom>innerHeight)tg.scrollIntoView({block:'nearest'})}say.textContent=[...box.querySelectorAll('#hasil h2,#hasil .st')].map(e=>e.textContent).join(' ')}catch(er){if(er?.name==='AbortError')return;if(me===n)location.assign(u)}});addEventListener('pageshow',idle)})()</script>`

/**
 * `/ongkir`: submit updates only the result block and form errors (like LACAK_SCRIPT), keeping Turnstile, stale prices,
 * and no-JS POST working. Does not touch loket.js.
 */
export const ONGKIR_SCRIPT = `<script>(()=>{let d=document,q=(s,r=d)=>r.querySelector(s),Q=(s,r=d)=>[...r.querySelectorAll(s)],F='form[action^="/ongkir"]',f=q(F);if(!f)return;let x=f.parentElement,b=q('[type=submit]',f),lb=b.textContent,A='aria-invalid',D='aria-describedby',O='#hasil.out',T='[name=cf-turnstile-response]',E='p.err',w=m=>d.adoptNode(m),P=(o,c,t)=>o.insertAdjacentHTML('afterbegin','<p class='+c+' role=status>'+t+'</p>'),n=0,r=0,u=0,a,I=()=>{u=0;b.disabled=0;b.textContent=lb;b.style.minWidth='';x.removeAttribute('aria-busy')},S=()=>{let o=q(O,x);o&&q('.rates',o)&&!o.dataset.busy&&(o.dataset.stale=1,q('.sn',o)||P(o,'sn','Data berubah. Tekan Hitung Ongkir lagi.'))},K=()=>{r++;u||S()};f.oninput=f.onchange=K;f.onclick=e=>e.target.closest?.('.qw button')&&K();f.onsubmit=async e=>{e.preventDefault();a?.abort();a=new AbortController;let m=++n,v=r,o=q(O,x);u=1;b.style.minWidth=b.offsetWidth+'px';b.disabled=1;b.textContent='Menghitung\u2026';x.setAttribute('aria-busy','true');o?(o.style.minHeight=o.offsetHeight+'px',q('.sn',o)?.remove(),delete o.dataset.stale):(x.id='',f.insertAdjacentHTML('afterend','<div class=out id=hasil></div>'),o=q(O,x));o.dataset.busy=1;q('.bn',o)||P(o,'bn','Menghitung ongkir\u2026');try{let p=new DOMParser().parseFromString(await(await fetch('/ongkir',{method:'POST',body:new URLSearchParams(new FormData(f)),signal:a.signal})).text(),'text/html');if(m!==n)return;let nf=q(F,p),no=q(O,p);if(!nf)throw 0;Q(E,f).map(z=>z.remove());Q('['+A+']',f).map(z=>(z.removeAttribute(A),z.removeAttribute(D)));let t=q(':scope>'+E,nf);t&&q('h2',f).after(w(t));Q('['+A+']',nf).map(s=>{let i=q('[name='+s.name+']',f),c=q('#'+s.id+'-err',nf);i&&(i.setAttribute(A,'true'),c&&(i.setAttribute(D,c.id),i.after(w(c))))});let ds=q('fieldset:has(.dims)',f),de=q('fieldset:has(.dims) '+E,nf);q('details.fold',nf)?.open&&(q('details.fold',f).open=1);de&&ds?.append(w(de));let na=q('[data-ts-alt]',nf),al=q('[data-ts-alt]',f),nt=q(T,nf);al&&na&&(al.hidden=na.hidden);q('.cf-turnstile',f)&&window.turnstile?turnstile.reset():nt&&!q(T,f)&&f.append(w(nt));o.remove();no?(x.id='',x.append(w(no)),v!==r&&S()):x.id='hasil';I();(q(E,f)||q('#hasil h2,#hasil .err',x))?.scrollIntoView({block:'nearest'})}catch(z){if(z?.name!=='AbortError'&&m===n){I();delete o.dataset.busy;o.style.minHeight='';o.innerHTML='<p class=err role=alert>Koneksi bermasalah. Coba lagi.</p>'}}};addEventListener('pageshow',I)})()</script>`

/** `/kirim/isi`: the COD price field follows the Non-COD/COD choice at once. Without JS the field simply stays visible. */
export const COD_SCRIPT = `<script>(()=>{const b=document.getElementById('codBox'),f=b&&b.closest('form');if(!f)return;const s=()=>{b.hidden=f.elements.cod.value!=='1'};f.addEventListener('change',ev=>{if(ev.target.name==='cod')s()});s()})()</script>`

/** `/kirim/isi`: highlight each of the 3 progress pills once its required fields are filled (never hides any field). */
export const KIRIM_PROGRESS_SCRIPT = `<script>(()=>{const d=document,p=d.querySelector('.kprog');if(!p)return;const req={1:['senderName','senderPhone'],2:['recipientName','recipientPhone','recipientId','recipientStreet'],3:['content','weight']},sync=()=>{for(const n of[1,2,3]){const a=p.querySelector('[data-p="'+n+'"]');a&&a.classList.toggle('done',req[n].every(id=>{const el=d.getElementById(id);return el&&String(el.value||'').trim().length>0}))}};d.addEventListener('input',sync,true);d.addEventListener('change',sync,true);sync()})()</script>`

/** Turnstile widget (with custom-domain fallback link when the widget fails or the server refuses the check). */
export const turnstile = (siteKey: string | null, alt: string | null = null, failed = false) => widget(siteKey) + (alt ? `<div data-ts-alt${failed ? "" : " hidden"}><p class="hint" role="status">Bila verifikasi keamanan tidak berjalan di alamat ini, lanjutkan di alamat gerai berikut.</p><div class="row"><a class="btn plain" rel="nofollow" href="${e(alt)}">Buka ${e(new URL(alt).host)}</a></div></div>` : "")
const widget = (siteKey: string | null) => (siteKey ? `<div class="cf-turnstile" data-sitekey="${e(siteKey)}" data-language="id" data-appearance="interaction-only" data-error-callback="gxTsError"></div>` : `<input type="hidden" name="cf-turnstile-response" value="dev-token">`)
export const TURNSTILE_SCRIPT = (siteKey: string | null) => (siteKey ? `<script>function gxTsError(){document.querySelectorAll("[data-ts-alt]").forEach(function(x){x.hidden=false})}</script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : "")
