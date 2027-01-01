// `geraimitra.com` (TASK-911, DEC-404): landing page with an inline Natural Earth map of Indonesia, pale fading
// neighbor silhouettes, interactive zoom/pan camera, clustered pins that unpack into their gerai, and the list of
// gerai whose owner agreed to be listed. Zero cookies, zero third-party requests, strict SHA-256 CSP, and every
// listed gerai is in the initial HTML for crawlers and visitors without JavaScript.
import { brandCsp } from "../brand"
import { icon } from "../brand/icons"
import { fitTitle, OG_TYPES, type Legal } from "../brand/seo"
import { WORDMARK_SYMBOL, wordmark } from "../brand/wordmark"
import { directoryHostOf } from "../host/lookup"
import { escapeHtml as e, notFoundHtml } from "../http/pages"
import { ANY_LISTED_SQL, listedGerai, type ListedGerai } from "./index"
import {
  clusterPins,
  MAP_H,
  MAP_VIEW_BOUNDS,
  MAP_W,
  NEIGHBORS_D,
  REGION_LABEL,
  regionOfGerai,
  REGIONS,
  type IndonesiaRegion,
  type MapPin,
} from "./map"

const DIRECTORY_ASSETS = new Set([
  "/favicon.ico",
  "/favicon.svg",
  "/apple-touch-icon.png",
  "/logo-192.png",
  "/og/geraimitra.webp",
  "/og/geraimitra.jpg",
])

const TITLE_STEM = "Peta Gerai Kirim Paket Multi Ekspedisi Terdekat"
const DESCRIPTION =
  "Cari gerai kirim paket multi ekspedisi terdekat di peta Indonesia. Ketik kecamatan atau kota, lalu buka situs gerainya untuk cek ongkir dan resi."
const OG_ALT = "Peta Indonesia dengan sebaran gerai kirim paket multi ekspedisi GeraiExpress"

/** About 100 m precision: enough for client-side distance sorting and zoomed pin placement without exposing exact coordinates. */
const near = (n: number) => n.toFixed(3)
/** Match both with and without spaces (e.g. `jakartaselatan`, `gunungkidul`). */
const searchWords = (s: string) => `${s} ${s.replace(/\s+/g, "")}`.toLowerCase()
/** Bind the last two words so wrapped area/street lines never leave one lonely word or house number behind. */
const noWidow = (s: string) => s.trim().replace(/\s+(\S+)$/, "\u00a0$1")
const formatArea = (district: string, city: string) =>
  `<span class="gitem-seg">${e(noWidow(district))},</span> <span class="gitem-seg">${e(noWidow(city))}</span>`

const REGION_BOXES_JSON = JSON.stringify(Object.fromEntries(REGIONS.map((r) => [r.id, r.box])))
const VIEW_BOUNDS_JSON = JSON.stringify({ ...MAP_VIEW_BOUNDS, w: MAP_W, h: MAP_H })

const DIRECTORY_CSS = `:root{color-scheme:light;--navy:#012676;--ink:#0F172A;--body:#475569;--slate:#526176;--action:#0B4FE3;--action-h:#083CB3;--tint:#EFF6FF;--canvas:#FFFFFF;--tile:#F4F6FA;--land-h:#7BA6E8;--land-dim:#D4E1F5;--neighbor:#D8E5F8;--shadow:0 20px 48px -18px rgba(1,38,118,.12),0 2px 8px rgba(1,38,118,.04);--ease:cubic-bezier(.16,1,.3,1);--dur-fast:150ms;--dur-base:260ms;--dur-cam:420ms}
*{box-sizing:border-box}
html{font-size:16px;-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--ink);background:var(--canvas);line-height:1.55;overflow-x:clip}
a,button{-webkit-tap-highlight-color:transparent}
a:focus-visible,button:focus-visible,input:focus-visible,[tabindex]:focus-visible{outline:3px solid #60A5FA;outline-offset:2px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.hidden,[hidden]{display:none!important}
.skip{position:absolute;left:-9999px;top:8px;z-index:70;background:var(--ink);color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:650}.skip:focus{left:16px}
.wrap{--gut:16px;max-width:1360px;margin:0 auto;padding-left:max(var(--gut),env(safe-area-inset-left,0px));padding-right:max(var(--gut),env(safe-area-inset-right,0px))}
@media(min-width:768px){.wrap{--gut:28px}}
@media(min-width:1280px){.wrap{--gut:32px}}
.hdr-wrap{background:#EBF2FC}
.band{background:linear-gradient(180deg,#EBF2FC 0%,#F5F8FE 100%);padding-bottom:28px}
@media(min-width:768px){.band{padding-bottom:36px}}
@media(min-width:1024px){.band{padding-bottom:44px}}
.hdr{padding:8px 0}@media(min-width:768px){.hdr{padding:12px 0}}
.hdr-in{display:flex;align-items:center;gap:10px}
.brand{--wm-a:#012676;--wm-b:#0B4FE3;display:inline-grid;gap:1px;align-content:center;text-decoration:none;min-height:44px;flex-shrink:0;margin-right:auto}
.brand .wm{display:block;height:21px;width:auto}@media(min-width:768px){.brand .wm{height:25px}}
.brand-by{font-size:.75rem;font-weight:600;color:var(--slate);line-height:1.1}
.hdr-lk{display:none;color:var(--navy);text-decoration:none;font-size:.9375rem;font-weight:600;min-height:44px;padding:0 12px;align-items:center;border-radius:999px;transition:background-color var(--dur-fast),color var(--dur-fast)}
.hdr-lk:hover{background:rgba(255,255,255,.78);color:var(--action)}
@media(min-width:720px){.hdr-lk{display:inline-flex}}
.cta{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 24px;border-radius:999px;background:var(--action);color:#fff;text-decoration:none;font-weight:650;font-size:1rem;border:0;cursor:pointer;white-space:nowrap;box-shadow:0 8px 20px -10px rgba(11,79,227,.55);transition:background-color var(--dur-fast),transform var(--dur-fast) var(--ease)}
.cta:hover{background:var(--action-h);color:#fff}
.cta:active{background:#062F8F;transform:scale(.98)}
.cta.sm{min-height:44px;padding:0 18px;font-size:.9375rem}
.cta.light{background:#fff;color:var(--navy);box-shadow:0 10px 24px -12px rgba(0,12,48,.45)}
.cta.light:hover{background:#EFF6FF;color:var(--action)}
.stage{display:grid;gap:12px;padding-top:4px}
.stage>*{min-width:0}
.stage-head{display:grid;gap:4px}
h1{margin:0;color:var(--navy);font-size:clamp(1.45rem,1.1rem + 1.55vw,2.2rem);font-weight:780;line-height:1.12;letter-spacing:-.022em;text-wrap:balance}
.lead{margin:0;color:var(--body);font-size:.9375rem;line-height:1.45;max-width:52ch}
@media(min-width:768px){.lead{font-size:1rem}}
.stage-search{min-width:0}
.search-box{position:relative;display:flex;align-items:center;gap:10px;min-height:48px;padding:0 10px 0 14px;border-radius:14px;background:#fff;box-shadow:inset 0 -2px 0 var(--slate),0 6px 18px -12px rgba(1,38,118,.18);transition:box-shadow var(--dur-fast)}
.search-box:focus-within{box-shadow:inset 0 -2px 0 var(--action),0 0 0 3px rgba(11,79,227,.18)}
.search-box .ic{color:var(--slate);flex-shrink:0}
.search-box input{width:100%;min-width:0;border:0;background:transparent;font:inherit;font-size:1rem;color:var(--ink);outline:none;min-height:44px}
.search-box input::placeholder{color:var(--slate);opacity:1}
.search-box input::-webkit-search-cancel-button{display:none}
.clear-btn{display:grid;place-items:center;width:40px;height:40px;flex-shrink:0;border:0;border-radius:999px;background:transparent;color:var(--slate);cursor:pointer;transition:background-color var(--dur-fast),color var(--dur-fast)}
.clear-btn:hover{background:var(--tile);color:var(--ink)}
.map-col{display:grid;gap:10px;min-width:0;align-content:start}
.map-frame{position:relative;width:100%;height:220px;border-radius:20px;overflow:hidden;background:radial-gradient(120% 105% at 48% 46%,#F7FAFF 0%,#E3EEFC 100%);user-select:none;touch-action:pan-y;isolation:isolate}
@media(min-width:390px){.map-frame{height:242px}}
@media(min-width:640px){.map-frame{height:304px}}
@media(min-width:768px){.map-frame{height:336px;border-radius:24px}}
.map-frame[data-can-pan="1"]{cursor:grab}
.map-frame[data-dragging="1"]{cursor:grabbing}
.map-cam{position:relative;width:100%;height:100%;display:grid;place-items:center;transform-origin:0 0;will-change:transform}
.map-frame[data-cam="1"] .map-cam{position:absolute;left:0;top:0;width:${MAP_W}px;height:${MAP_H}px;display:block;transition:transform var(--dur-cam) var(--ease)}
.map-frame[data-dragging="1"] .map-cam,.map-frame[data-instant="1"] .map-cam{transition:none}
.id-map{display:block;width:100%;height:100%;overflow:visible}
.map-frame[data-cam="1"] .id-map{width:${MAP_W}px;height:${MAP_H}px}
.neighbors path{fill:url(#nb-f);pointer-events:none}
.islands{filter:drop-shadow(0 2.5px 0 rgba(108,148,210,.28))}
.island path{fill:url(#id-land);transition:fill var(--dur-base) var(--ease),opacity var(--dur-base) var(--ease)}
.island.can{cursor:pointer}
.island:focus-visible{outline:none}
.island:focus-visible path{fill:var(--land-h);stroke:var(--action);stroke-width:2.5;vector-effect:non-scaling-stroke}
@media(hover:hover) and (pointer:fine){.island.can:hover path{fill:var(--land-h)}}
.island[data-selected="1"] path{fill:url(#id-land-sel)}
.map-frame[data-region] .island:not([data-selected="1"]) path{fill:var(--land-dim)}
.map-frame[data-region] .island:not([data-selected="1"]).can:hover path{fill:var(--land-h)}
.pin-layer{position:absolute;inset:0;pointer-events:none}
.mpin{position:absolute;transform:translate(-50%,-50%);width:44px;height:44px;display:grid;place-items:center;pointer-events:auto;text-decoration:none;z-index:2;transition:opacity var(--dur-base) var(--ease)}
.map-frame[data-cam="1"] .mpin{left:0!important;top:0!important;transition:transform var(--dur-cam) var(--ease),opacity var(--dur-base) var(--ease)}
.map-frame[data-dragging="1"] .mpin,.map-frame[data-instant="1"] .mpin{transition:opacity var(--dur-fast) var(--ease)}
.mpin-in{position:relative;display:grid;place-items:center;transition:transform var(--dur-fast) var(--ease)}
.mpin-in::before{content:"";position:absolute;width:30px;height:30px;border-radius:999px;background:rgba(11,79,227,.22);opacity:0;transform:scale(.55);transition:opacity var(--dur-fast) var(--ease),transform var(--dur-base) var(--ease);pointer-events:none}
.mpin-dot{position:relative;width:11px;height:11px;border-radius:999px;background:var(--action);box-shadow:0 0 0 2.5px #fff,0 3px 10px rgba(1,38,118,.32);transition:background-color var(--dur-fast) var(--ease),box-shadow var(--dur-fast) var(--ease)}
.mpin-c{position:relative;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:var(--navy);color:#fff;font-size:.6875rem;font-weight:750;font-variant-numeric:tabular-nums;line-height:1;display:grid;place-items:center;box-shadow:0 0 0 2px #fff,0 3px 10px rgba(1,38,118,.32);transition:background-color var(--dur-fast) var(--ease)}
@media(min-width:768px){.mpin-dot{width:13px;height:13px;box-shadow:0 0 0 3px #fff,0 4px 11px rgba(1,38,118,.3)}.mpin-c{min-width:25px;height:25px;padding:0 7px;font-size:.8125rem;box-shadow:0 0 0 3px #fff,0 4px 12px rgba(1,38,118,.34)}}
@media(hover:hover) and (pointer:fine){.mpin:hover{z-index:5}.mpin:hover .mpin-in{transform:scale(1.16)}.mpin:hover .mpin-in::before{opacity:1;transform:scale(1)}}
.mpin[data-hover="1"],.mpin[aria-current="true"]{z-index:6}
.mpin[data-hover="1"] .mpin-in,.mpin[aria-current="true"] .mpin-in{transform:scale(1.22)}
.mpin[data-hover="1"] .mpin-in::before,.mpin[aria-current="true"] .mpin-in::before{opacity:1;transform:scale(1.15)}
.mpin[aria-current="true"] .mpin-dot{background:var(--navy);box-shadow:0 0 0 3px #fff,0 5px 14px rgba(1,38,118,.4)}
.mpin[aria-current="true"] .mpin-c{background:var(--action)}
.mpin[data-dim="1"]{opacity:.34;z-index:1}
.mpin[data-out="1"]{opacity:0;pointer-events:none}
.mpin[data-out="1"] .mpin-in{transform:scale(.68)}
.mpin.sub .mpin-dot{background:#0B4FE3}
.mpin.sub .mpin-in{animation:subIn .24s var(--ease) 80ms both}
@keyframes subIn{from{opacity:0;transform:scale(.7)}to{opacity:1;transform:none}}
.map-hud{position:absolute;inset:0;pointer-events:none;z-index:8}
.map-back{position:absolute;top:10px;left:10px;pointer-events:auto;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border:0;border-radius:999px;background:rgba(255,255,255,.94);color:var(--navy);font:inherit;font-size:.875rem;font-weight:650;cursor:pointer;box-shadow:0 8px 22px -10px rgba(1,38,118,.28),0 1px 3px rgba(1,38,118,.08);transition:background-color var(--dur-fast),color var(--dur-fast),transform var(--dur-fast) var(--ease)}
.map-back:hover{background:#fff;color:var(--action)}
.map-back:active{transform:scale(.97)}
.map-zoom{position:absolute;right:8px;bottom:8px;pointer-events:auto;display:flex;gap:6px}
.zbtn{width:44px;height:44px;display:grid;place-items:center;border:0;border-radius:12px;background:rgba(255,255,255,.94);color:var(--navy);cursor:pointer;box-shadow:0 8px 20px -10px rgba(1,38,118,.26),0 1px 3px rgba(1,38,118,.08);transition:background-color var(--dur-fast),color var(--dur-fast),opacity var(--dur-fast)}
.zbtn:hover:not(:disabled){background:#fff;color:var(--action)}
.zbtn:disabled{opacity:.42;cursor:default}
.regions{display:flex;flex-wrap:nowrap;gap:6px;overflow-x:auto;padding:2px 0;scrollbar-width:none;min-width:0;-webkit-overflow-scrolling:touch}
.regions::-webkit-scrollbar{display:none}
@media(max-width:767px){.regions{padding-right:20px;-webkit-mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 24px),transparent 100%);mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 24px),transparent 100%)}}
.regions button{flex:none;min-height:44px;padding:0 13px;border:0;border-radius:999px;background:rgba(255,255,255,.88);color:var(--navy);font:inherit;font-size:.84375rem;font-weight:600;white-space:nowrap;cursor:pointer;transition:background-color var(--dur-fast),color var(--dur-fast)}
@media(min-width:768px) and (max-width:1023px){.regions{gap:5px}.regions button{padding:0 11px;font-size:.8125rem}}
.regions button:hover{background:#fff;color:var(--action)}
.regions button[aria-pressed="true"]{background:var(--navy);color:#fff}
.sheet{background:#fff;border-radius:20px;box-shadow:var(--shadow);padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0}
@media(min-width:768px){.sheet{padding:16px 18px;border-radius:24px;gap:12px}}
.sheet-empty{padding:24px 20px;gap:12px;align-items:flex-start;justify-content:center}
@media(min-width:768px){.sheet-empty{padding:32px 28px}}
.empty-h{margin:0;font-size:1.25rem;font-weight:750;color:var(--navy);line-height:1.26;text-wrap:balance}
.empty-p{margin:0;color:var(--body);font-size:.9375rem;line-height:1.58;max-width:38ch}
.near-btn{width:100%;min-height:44px;padding:0 14px;border-radius:12px;background:var(--tint);color:var(--action);font:inherit;font-weight:650;font-size:.9375rem;border:0;display:inline-flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;transition:background-color var(--dur-fast),color var(--dur-fast)}
.near-btn:hover{background:#DBEAFE;color:var(--action-h)}
.near-btn:disabled{opacity:.65;cursor:wait}
.sheet-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:0}
.gstatus{margin:0;font-size:.84375rem;font-weight:600;color:var(--body);line-height:1.4}
.reset-btn{flex-shrink:0;min-height:40px;padding:0 10px;border:0;border-radius:10px;background:transparent;color:var(--action);font:inherit;font-size:.84375rem;font-weight:650;cursor:pointer;white-space:nowrap;transition:background-color var(--dur-fast)}
.reset-btn:hover{background:var(--tint)}
.glist{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.js .glist:not([data-ready="1"])>li:nth-child(n+6){display:none}
.glist li{min-width:0}
.gitem{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:60px;padding:8px 12px;border-radius:14px;background:transparent;text-decoration:none;color:var(--body);transition:background-color var(--dur-fast) var(--ease)}
.gitem:hover,.gitem:focus-visible{background:var(--tile)}
.glist li[data-linked="1"] .gitem{background:var(--tint)}
.gitem-main{display:grid;gap:2px;min-width:0}
.gitem-main strong{font-size:1rem;color:var(--ink);font-weight:700;line-height:1.28;overflow-wrap:anywhere}
.gitem-area{font-size:.84375rem;font-weight:600;color:var(--action);line-height:1.34;text-wrap:balance}
.gitem-seg{display:inline-block}
.gitem-addr{font-size:.84375rem;color:var(--body);line-height:1.38;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.gitem-tail{flex-shrink:0;display:flex;align-items:center;gap:8px}
.gitem-d{padding:2px 8px;border-radius:999px;background:#FFF1C2;color:#7A4A00;font-size:.75rem;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.gitem-go{display:inline-flex;align-items:center;color:var(--action);transition:transform var(--dur-fast) var(--ease)}
.gitem:hover .gitem-go{transform:translateX(3px)}
.more-btn{width:100%;min-height:44px;padding:0 16px;border:0;border-radius:12px;background:var(--tile);color:var(--navy);font:inherit;font-size:.9375rem;font-weight:650;cursor:pointer;transition:background-color var(--dur-fast),color var(--dur-fast)}
.more-btn:hover{background:var(--tint);color:var(--action)}
.gempty{display:grid;gap:8px;justify-items:start;padding:12px 4px}
.gempty p{margin:0;color:var(--ink);font-weight:650;font-size:1rem}
.gempty .gempty-sub{font-weight:400;color:var(--body);font-size:.9375rem}
.gempty .cta{margin-top:4px}
.one-note{margin:auto 0 0;padding-top:12px;border-top:1px solid rgba(15,23,42,.07);font-size:.875rem;color:var(--body);line-height:1.48}
.one-note a{color:var(--action);font-weight:650;text-decoration:none}.one-note a:hover{text-decoration:underline}
.invite{background:var(--navy);color:#fff;padding:40px 0}@media(min-width:768px){.invite{padding:48px 0}}
.invite-in{display:flex;flex-direction:column;gap:18px;align-items:flex-start}
@media(min-width:820px){.invite-in{flex-direction:row;align-items:center;justify-content:space-between;gap:32px}}
.invite h2{margin:0;font-size:clamp(1.3rem,1.02rem + 1vw,1.75rem);font-weight:750;letter-spacing:-.022em;line-height:1.2;text-wrap:balance}
.invite p{margin:6px 0 0;color:#CBD8F5;font-size:.9375rem;line-height:1.55;max-width:52ch}
@media(min-width:768px){.invite p{font-size:1rem}}
.ftr{background:var(--canvas);padding:20px 0 32px;color:var(--slate);font-size:.875rem}
.ftr-in{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 24px}
.ftr p{margin:0;line-height:1.5}
.ftr nav{display:flex;flex-wrap:wrap;gap:4px 18px}
.ftr a{color:var(--slate);text-decoration:none;display:inline-flex;align-items:center;min-height:44px}
.ftr a:hover{color:var(--action);text-decoration:underline}
.ftr-legal{margin-top:6px;font-size:.8125rem;color:var(--slate)}
@media(min-width:768px) and (max-width:1023px){
.stage:not(.empty-stage){grid-template-columns:minmax(0,1fr) minmax(260px,.82fr);grid-template-areas:"head search" "map map" "list list";gap:14px 20px;align-items:end}
.stage-head{grid-area:head}.stage-search{grid-area:search}.map-col{grid-area:map}.sheet{grid-area:list}
}
@media(min-width:760px) and (max-height:500px){
.hdr{padding:4px 0}
.band{padding-bottom:18px}
.stage:not(.empty-stage){grid-template-columns:minmax(0,1.48fr) minmax(300px,1fr);grid-template-areas:"head search" "map list";gap:8px 16px;align-items:stretch}
.stage-head{grid-area:head}.stage-search{grid-area:search;align-self:end}.map-col{grid-area:map}.sheet{grid-area:list;height:270px;padding:10px 12px;gap:6px;overflow:hidden}
.lead{display:none}
.map-frame{height:216px}
.gitem{min-height:52px;padding:6px 10px}
.glist{overflow-y:auto;flex:1;overscroll-behavior:contain}
}
@media(min-width:1024px){
.stage{grid-template-columns:minmax(0,1fr) 368px;grid-template-areas:"head search" "map list";gap:14px 24px;align-items:end;padding-top:10px}
.stage.empty-stage{grid-template-areas:"head head" "map list";align-items:stretch}
.stage-head{grid-area:head}
.stage-search{grid-area:search}
.map-col{grid-area:map;align-self:stretch}
.sheet{grid-area:list;align-self:stretch}
.stage:not(.empty-stage) .map-frame{height:486px}
.stage.empty-stage .map-frame{height:404px}
.stage:not(.empty-stage) .sheet{height:540px}
.glist{flex:1;overflow-y:auto;padding-right:2px;overscroll-behavior:contain}
}
@media(min-width:1360px){
.stage{grid-template-columns:minmax(0,1fr) 388px;gap:16px 28px}
.stage:not(.empty-stage) .map-frame{height:500px}
.stage:not(.empty-stage) .sheet{height:554px}
}
@media(prefers-reduced-motion:no-preference){
.js .stage:not([data-intro="done"]) .neighbors{animation:fadeSoft .4s var(--ease) both}
.js .stage:not([data-intro="done"]) .island{animation:islandIn .36s var(--ease) calc(var(--i) * 45ms) both}
.js .stage:not([data-intro="done"]) .mpin[data-base="1"] .mpin-in{animation:pinIn .32s var(--ease) calc(380ms + var(--p) * 30ms) both}
.js .stage:not([data-intro="done"]) #gerai-list>li:nth-child(-n+5){animation:rowIn .32s var(--ease) calc(760ms + var(--r) * 52ms) both}
}
@keyframes fadeSoft{from{opacity:0}to{opacity:1}}
@keyframes islandIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes pinIn{from{opacity:0;transform:translateY(-12px) scale(.86)}to{opacity:1;transform:none}}
@keyframes rowIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){
html{scroll-behavior:auto}
*,*::before,*::after{animation:none!important;transition:none!important}
}
html:not(.js) .regions,html:not(.js) .stage-search,html:not(.js) .near-btn,html:not(.js) .more-btn,html:not(.js) .reset-btn,html:not(.js) .map-hud{display:none}`

const DIRECTORY_SCRIPT = `<script>
setTimeout(function(){
  var d=document,stage=d.getElementById("dir-stage"),frame=d.getElementById("map-frame"),camEl=d.getElementById("map-cam"),pinLayer=d.getElementById("pin-layer");
  if(!stage||!frame||!camEl)return;
  var rm=matchMedia("(prefers-reduced-motion: reduce)").matches;
  var RBOX=${REGION_BOXES_JSON};
  var VB=${VIEW_BOUNDS_JSON};
  var RNAME={sumatra:"Sumatra",jawa:"Jawa",kalimantan:"Kalimantan","bali-nusa":"Bali & Nusa Tenggara",sulawesi:"Sulawesi",maluku:"Maluku",papua:"Papua"};
  var introTimer=0;
  function stopIntro(){if(stage.dataset.intro==="done")return;stage.dataset.intro="done";if(introTimer){clearTimeout(introTimer);introTimer=0}}
  if(rm)stopIntro();else introTimer=setTimeout(stopIntro,1420);

  var vw=0,vh=0,baseS=1,baseX=0,baseY=0,camZ=1,camX=0,camY=0;
  function measure(){
    vw=frame.clientWidth;vh=frame.clientHeight;
    if(!vw||!vh)return false;
    var px=vw<520?10:22,py=vw<520?12:20;
    baseS=Math.min((vw-px*2)/VB.w,(vh-py*2)/VB.h);
    baseX=(vw-VB.w*baseS)/2;
    baseY=(vh-VB.h*baseS)/2;
    return true;
  }
  function clampCam(z,x,y){
    var s=baseS*z;
    if(z<=1.03)return{z:1,x:baseX,y:baseY};
    var mw=VB.w*s,mh=VB.h*s,padX=vw*.22,padY=vh*.22;
    var minX=Math.min(baseX,vw-mw-padX),maxX=Math.max(baseX,padX);
    var minY=Math.min(baseY,vh-mh-padY),maxY=Math.max(baseY,padY);
    if(mw<=vw-padX*2)x=(vw-mw)/2;else x=Math.max(minX,Math.min(maxX,x));
    if(mh<=vh-padY*2)y=(vh-mh)/2;else y=Math.max(minY,Math.min(maxY,y));
    return{z:z,x:x,y:y};
  }
  function renderCam(instant){
    if(!vw)return;
    if(instant)frame.dataset.instant="1";
    var s=baseS*camZ;
    camEl.style.transform="translate3d("+camX.toFixed(1)+"px,"+camY.toFixed(1)+"px,0) scale("+s.toFixed(5)+")";
    frame.dataset.canPan=camZ>1.03?"1":"";
    positionAllPins();
    if(instant){
      requestAnimationFrame(function(){requestAnimationFrame(function(){delete frame.dataset.instant})});
    }
  }
  function setCam(z,x,y,instant){
    var c=clampCam(Math.max(1,Math.min(4.5,z)),x,y);
    camZ=c.z;camX=c.x;camY=c.y;
    renderCam(instant);
    if(zOut)zOut.disabled=camZ<=1.03;
    if(zIn)zIn.disabled=camZ>=4.45;
    if(mapReset)syncReset();
  }
  function fitBox(b,maxZ,instant){
    if(!vw)return;
    var pad=30,bw=Math.max(b.w+pad*2,96),bh=Math.max(b.h+pad*2,64);
    var z=Math.min((vw*.82)/(bw*baseS),(vh*.78)/(bh*baseS));
    z=Math.max(1,Math.min(maxZ||3.6,z));
    var s=baseS*z,mx=b.x+b.w/2,my=b.y+b.h/2;
    setCam(z,vw/2-mx*s,vh/2-my*s,instant);
  }
  function resetCam(instant){setCam(1,baseX,baseY,instant)}
  function zoomStep(factor){
    if(!vw)return;
    stopIntro();
    var nz=Math.max(1,Math.min(4.5,camZ*factor));
    if(nz<1.08){resetCam(false);refreshSubPins();syncPins();return}
    var cx=vw/2,cy=vh/2,oldS=baseS*camZ,newS=baseS*nz;
    var sx=(cx-camX)/oldS,sy=(cy-camY)/oldS;
    setCam(nz,cx-sx*newS,cy-sy*newS,false);
    refreshSubPins();
    syncPins();
  }

  var basePins=pinLayer?[].slice.call(pinLayer.querySelectorAll('.mpin[data-base="1"]')):[];
  var subPins=[];
  var islands=[].slice.call(frame.querySelectorAll(".island"));
  var zIn=d.getElementById("zoom-in"),zOut=d.getElementById("zoom-out"),mapReset=d.getElementById("map-reset");
  var ul=d.getElementById("gerai-list");
  function positionAllPins(){
    var s=baseS*camZ;
    var all=basePins.concat(subPins);
    for(var i=0;i<all.length;i++){
      var p=all[i],sx=Number(p.dataset.x),sy=Number(p.dataset.y);
      p.style.transform="translate3d("+(sx*s+camX).toFixed(1)+"px,"+(sy*s+camY).toFixed(1)+"px,0) translate(-50%,-50%)";
    }
  }
  function mountCam(){
    if(measure()){frame.dataset.cam="1";resetCam(true)}
  }
  requestAnimationFrame(mountCam);
  if(!ul){
    if(typeof ResizeObserver!=="undefined")new ResizeObserver(function(){if(measure())resetCam(true)}).observe(frame);
    return;
  }

  var INIT_LIMIT=5;
  var rows=[].slice.call(ul.children),inp=d.getElementById("gerai-cari"),clr=d.getElementById("gerai-clear"),bar=d.getElementById("gerai-bar"),info=d.getElementById("gerai-info"),resetBtn=d.getElementById("gerai-reset"),none=d.getElementById("gerai-kosong"),noneMsg=d.getElementById("gerai-kosong-msg"),nearBtn=d.getElementById("gerai-lokasi"),moreBtn=d.getElementById("gerai-more");
  var rBtns=[].slice.call(d.querySelectorAll(".regions button"));
  var region="",activePinId="",activeSubId="",activeMembers=null,sorted=false,limit=INIT_LIMIT,searchTimer=0;
  var rowByIdx={},rowPts={},pinByIdx={},pinMembers={},pinById={};
  function projPt(lat,lng){
    return{
      x:((lng-VB.minLon)/(VB.maxLon-VB.minLon))*VB.w,
      y:((VB.maxLat-lat)/(VB.maxLat-VB.minLat))*VB.h
    };
  }
  rows.forEach(function(r){
    var idx=r.dataset.idx;
    rowByIdx[idx]=r;
    if(r.dataset.pos){
      var ps=r.dataset.pos.split(",");
      var lat=Number(ps[0]),lng=Number(ps[1]);
      if(isFinite(lat)&&isFinite(lng))rowPts[idx]=projPt(lat,lng);
    }
  });
  basePins.forEach(function(p){
    var id=p.dataset.pin,ms=(p.dataset.members||"").split(",").filter(Boolean);
    pinById[id]=p;
    pinMembers[id]=ms;
    ms.forEach(function(m){pinByIdx[m]=p});
  });

  var expandedBase={};
  function clearSubPins(){
    for(var i=0;i<subPins.length;i++)subPins[i].remove();
    subPins=[];
    expandedBase={};
    activeSubId="";
  }
  function appendSubGroup(parentId,memberIdxs){
    if(!pinLayer||!memberIdxs||memberIdxs.length<2)return false;
    var s=baseS*camZ;
    var pts=[];
    for(var i=0;i<memberIdxs.length;i++){
      var idx=memberIdxs[i],pt=rowPts[idx];
      if(pt)pts.push({idx:idx,x:pt.x,y:pt.y});
    }
    if(pts.length<2)return false;
    var gs=[];
    for(var i=0;i<pts.length;i++){
      var it=pts[i],hit=null,bestD=21;
      for(var j=0;j<gs.length;j++){
        var c=gs[j],n=c.ids.length;
        var dist=Math.hypot((c.sx/n-it.x)*s,(c.sy/n-it.y)*s);
        if(dist<20&&dist<bestD){bestD=dist;hit=c}
      }
      if(hit){hit.sx+=it.x;hit.sy+=it.y;hit.ids.push(it.idx)}
      else gs.push({sx:it.x,sy:it.y,ids:[it.idx]});
    }
    if(gs.length<2)return false;
    expandedBase[parentId]=1;
    gs.sort(function(a,b){return a.sx/a.ids.length-b.sx/b.ids.length});
    gs.forEach(function(c,k){
      var n=c.ids.length,x=c.sx/n,y=c.sy/n,firstRow=rowByIdx[c.ids[0]];
      var sid=parentId+"-s"+k,a=d.createElement("a");
      a.className="mpin sub"+(n>1?" cluster":"");
      a.href="#g-"+c.ids[0];
      a.dataset.sub=sid;
      a.dataset.parent=parentId;
      a.dataset.members=c.ids.join(",");
      a.dataset.x=x.toFixed(1);
      a.dataset.y=y.toFixed(1);
      var nm=firstRow.querySelector("strong").textContent;
      var lbl=n>1?(n+" gerai di "+firstRow.dataset.kota):(nm+", "+firstRow.dataset.kota);
      a.setAttribute("aria-label",lbl);
      var inn=d.createElement("span"),dot=d.createElement("span");
      inn.className="mpin-in";
      dot.className=n>1?"mpin-c":"mpin-dot";
      if(n>1)dot.textContent=String(n);
      inn.appendChild(dot);
      a.appendChild(inn);
      a.addEventListener("click",function(ev){
        ev.preventDefault();
        stopIntro();
        if(activeSubId===sid){
          activeSubId="";
          activeMembers=activePinId?pinMembers[activePinId]:null;
        }else{
          activePinId=parentId;
          activeSubId=sid;
          activeMembers=c.ids;
          limit=Math.max(INIT_LIMIT,c.ids.length);
          var sb=boxOfIdxs(c.ids)||{x:x,y:y,w:0,h:0};
          fitBox(sb,3.8,false);
        }
        apply(true,false);
      });
      a.addEventListener("pointerenter",function(){if(!activeSubId)setLinkedSet(c.ids,true)});
      a.addEventListener("pointerleave",function(){if(!activeSubId)setLinkedSet(c.ids,false)});
      a.addEventListener("focus",function(){if(!activeSubId)setLinkedSet(c.ids,true)});
      a.addEventListener("blur",function(){if(!activeSubId)setLinkedSet(c.ids,false)});
      pinLayer.appendChild(a);
      subPins.push(a);
    });
    return true;
  }
  function refreshSubPins(){
    var keepSub=activeSubId;
    clearSubPins();
    if(activePinId&&pinMembers[activePinId]){
      appendSubGroup(activePinId,pinMembers[activePinId]);
    }else if(camZ>=1.7){
      basePins.forEach(function(p){
        var id=p.dataset.pin,ms=pinMembers[id];
        if(ms.length<2)return;
        var visMs=ms.filter(function(m){return !!lastMapMatch[m]});
        if(visMs.length>=2)appendSubGroup(id,visMs);
      });
    }
    if(keepSub&&subPins.some(function(p){return p.dataset.sub===keepSub}))activeSubId=keepSub;
    positionAllPins();
  }

  function setLinkedSet(idxs,on){
    if(!idxs)return;
    for(var i=0;i<idxs.length;i++){
      var r=rowByIdx[idxs[i]];
      if(r)r.dataset.linked=on?"1":"";
    }
  }
  function syncReset(){
    var filtered=!!((inp&&inp.value.trim())||region||activePinId||camZ>1.03);
    var showSheetReset=filtered&&!!((inp&&inp.value.trim())||region||activePinId);
    if(resetBtn)resetBtn.hidden=!showSheetReset;
    if(mapReset)mapReset.hidden=!filtered;
    if(bar)bar.hidden=!showSheetReset&&!(info&&info.textContent);
  }
  var lastMapMatch={};
  function syncPins(mapMatch){
    if(mapMatch)lastMapMatch=mapMatch;
    var mm=lastMapMatch;
    basePins.forEach(function(p){
      var id=p.dataset.pin,ms=pinMembers[id],has=false;
      for(var i=0;i<ms.length;i++){if(mm[ms[i]]){has=true;break}}
      var isOpen=activePinId===id;
      var hideForSub=!!expandedBase[id];
      var vis=has&&!hideForSub;
      p.setAttribute("aria-current",isOpen?"true":"false");
      p.dataset.out=vis?"":"1";
      p.dataset.dim=vis&&activePinId&&!isOpen?"1":"";
      p.tabIndex=vis?0:-1;
      if(vis)p.removeAttribute("aria-hidden");else p.setAttribute("aria-hidden","true");
    });
    subPins.forEach(function(p){
      var isSel=activeSubId===p.dataset.sub;
      p.setAttribute("aria-current",isSel?"true":"false");
      p.dataset.dim=activeSubId&&!isSel?"1":"";
      p.tabIndex=0;
    });
  }
  function boxOfIdxs(idxs){
    var minX=9999,minY=9999,maxX=-9999,maxY=-9999,cnt=0;
    for(var i=0;i<idxs.length;i++){
      var pt=rowPts[idxs[i]];
      if(!pt)continue;
      if(pt.x<minX)minX=pt.x;if(pt.y<minY)minY=pt.y;
      if(pt.x>maxX)maxX=pt.x;if(pt.y>maxY)maxY=pt.y;
      cnt++;
    }
    return cnt?{x:minX,y:minY,w:maxX-minX,h:maxY-minY,cnt:cnt}:null;
  }

  function apply(inter,moveCam){
    if(inter)stopIntro();
    var q=inp?inp.value.trim():"";
    if(clr)clr.hidden=!q;
    var words=q.toLowerCase().replace(/\\b(kabupaten|kab|kecamatan|kec)\\b\\.?/g," ").split(/[\\s,]+/).filter(Boolean);
    var activeMap=null;
    if(activeMembers){activeMap={};for(var k=0;k<activeMembers.length;k++)activeMap[activeMembers[k]]=1}
    var mapMatch={},matchedIdxs=[],shown=0,total=0;
    rows.forEach(function(r){
      var idx=r.dataset.idx;
      var baseOk=(!region||r.dataset.region===region)&&words.every(function(w){return r.dataset.cari.indexOf(w)>-1});
      if(baseOk)mapMatch[idx]=1;
      var ok=baseOk&&(!activeMap||!!activeMap[idx]);
      if(ok){
        matchedIdxs.push(idx);
        total++;
        var visible=total<=limit;
        r.hidden=!visible;
        if(visible)shown++;
      }else{
        r.hidden=true;
      }
      r.dataset.linked=activeMap&&activeMap[idx]?"1":"";
    });
    if(moreBtn){
      var left=total-shown;
      moreBtn.hidden=left<=0;
      if(left>0)moreBtn.textContent="Tampilkan gerai lainnya";
    }
    if(none){
      none.classList.toggle("hidden",total>0);
      if(noneMsg)noneMsg.textContent=region&&!words.length?"Belum ada gerai di "+(RNAME[region]||region)+".":"Belum ada gerai di daerah itu.";
    }
    ul.hidden=total===0;
    islands.forEach(function(g){g.dataset.selected=region&&g.dataset.region===region?"1":""});
    if(region)frame.dataset.region=region;else delete frame.dataset.region;
    rBtns.forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.region===region))});
    lastMapMatch=mapMatch;
    if(moveCam){
      if(region&&RBOX[region])fitBox(RBOX[region],3.1,false);
      else if(words.length){
        var sb=boxOfIdxs(matchedIdxs);
        if(sb)fitBox(sb,3.4,false);else resetCam(false);
      }else if(!activePinId){
        resetCam(false);
      }
      refreshSubPins();
    }
    syncPins(mapMatch);
    syncReset();
    if(info){
      var parts=[];
      if(total>0){
        if(activeSubId){
          var sp=subPins.find(function(x){return x.dataset.sub===activeSubId});
          if(sp)parts.push("Gerai terpilih: "+sp.getAttribute("aria-label")+".");
        }else if(activePinId){
          var bp=pinById[activePinId];
          if(bp)parts.push("Wilayah terpilih: "+bp.dataset.city+".");
        }else if(region){
          parts.push("Gerai di "+(RNAME[region]||region)+".");
        }else if(words.length){
          parts.push("Hasil pencarian.");
        }
        if(sorted)parts.push("Urut dari yang terdekat. Lokasi Anda tidak disimpan.");
      }
      info.textContent=parts.join(" ");
    }
    syncReset();
  }

  function setRegion(r){
    stopIntro();
    clearSubPins();
    region=region===r?"":r;
    activePinId="";activeMembers=null;
    if(inp)inp.value="";
    limit=INIT_LIMIT;
    apply(true,true);
  }
  function resetAll(restoreFocus){
    stopIntro();
    var prevPin=activePinId?pinById[activePinId]:null;
    clearSubPins();
    region="";activePinId="";activeMembers=null;limit=INIT_LIMIT;
    if(inp)inp.value="";
    apply(true,false);
    resetCam(false);
    syncPins();
    syncReset();
    if(restoreFocus){
      if(prevPin&&!prevPin.hasAttribute("aria-hidden"))prevPin.focus();
      else if(inp)inp.focus();
    }
  }
  function openPin(p,fromKey){
    stopIntro();
    var id=p.dataset.pin,ms=pinMembers[id];
    if(activePinId===id){resetAll(fromKey);return}
    clearSubPins();
    region="";
    if(inp)inp.value="";
    activePinId=id;
    activeMembers=ms;
    limit=Math.max(INIT_LIMIT,ms.length);
    var pb=boxOfIdxs(ms)||{x:Number(p.dataset.x),y:Number(p.dataset.y),w:0,h:0};
    fitBox(pb,ms.length>1?4.2:3.2,false);
    refreshSubPins();
    apply(true,false);
    if(fromKey&&subPins.length)subPins[0].focus();
  }

  if(inp)inp.addEventListener("input",function(){
    stopIntro();
    clearSubPins();
    if(inp.value){region="";activePinId="";activeMembers=null}
    limit=inp.value.trim()?16:INIT_LIMIT;
    apply(true,false);
    if(searchTimer)clearTimeout(searchTimer);
    searchTimer=setTimeout(function(){apply(true,true)},100);
  });
  if(clr)clr.addEventListener("click",function(){inp.value="";inp.focus();clearSubPins();apply(true,true)});
  if(resetBtn)resetBtn.addEventListener("click",function(){resetAll(false)});
  if(mapReset)mapReset.addEventListener("click",function(){resetAll(true)});
  if(zIn)zIn.addEventListener("click",function(){zoomStep(1.6)});
  if(zOut)zOut.addEventListener("click",function(){zoomStep(1/1.6)});
  if(moreBtn)moreBtn.addEventListener("click",function(){limit+=10;apply(true,false)});
  rBtns.forEach(function(b,i){
    b.addEventListener("click",function(){var r=b.dataset.region||"";if(!r)resetAll(false);else setRegion(r)});
    b.addEventListener("keydown",function(ev){
      var n=rBtns.length,t=-1;
      if(ev.key==="ArrowRight")t=(i+1)%n;
      else if(ev.key==="ArrowLeft")t=(i-1+n)%n;
      else if(ev.key==="Home")t=0;
      else if(ev.key==="End")t=n-1;
      if(t>=0){ev.preventDefault();rBtns[t].focus()}
    });
  });
  islands.forEach(function(g,i){
    var r=g.dataset.region;
    g.addEventListener("click",function(){setRegion(r)});
    g.addEventListener("pointerenter",function(){if(!activePinId)basePins.forEach(function(p){if(p.dataset.region===r&&p.dataset.out!=="1")p.dataset.hover="1"})});
    g.addEventListener("pointerleave",function(){basePins.forEach(function(p){if(p.dataset.region===r)p.dataset.hover=""});relight()});
    g.addEventListener("keydown",function(ev){
      if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();setRegion(r)}
      else if(ev.key==="ArrowRight"||ev.key==="ArrowDown"){ev.preventDefault();islands[(i+1)%islands.length].focus()}
      else if(ev.key==="ArrowLeft"||ev.key==="ArrowUp"){ev.preventDefault();islands[(i-1+islands.length)%islands.length].focus()}
    });
  });
  basePins.forEach(function(p){
    var id=p.dataset.pin;
    p.addEventListener("click",function(ev){ev.preventDefault();openPin(p,ev.detail===0)});
    p.addEventListener("pointerenter",function(){if(!activePinId)setLinkedSet(pinMembers[id],true)});
    p.addEventListener("pointerleave",function(){if(!activePinId)setLinkedSet(pinMembers[id],false)});
    p.addEventListener("focus",function(){if(!activePinId)setLinkedSet(pinMembers[id],true)});
    p.addEventListener("blur",function(){if(!activePinId)setLinkedSet(pinMembers[id],false)});
  });
  if(pinLayer)pinLayer.addEventListener("keydown",function(ev){
    var cur=d.activeElement;
    if(!cur||!cur.classList||!cur.classList.contains("mpin"))return;
    if(ev.key==="ArrowRight"||ev.key==="ArrowDown"||ev.key==="ArrowLeft"||ev.key==="ArrowUp"){
      var vis=[].slice.call(pinLayer.querySelectorAll(".mpin")).filter(function(el){return el.tabIndex===0&&el.dataset.out!=="1"});
      var ix=vis.indexOf(cur);
      if(ix<0||vis.length<2)return;
      ev.preventDefault();
      var step=(ev.key==="ArrowRight"||ev.key==="ArrowDown")?1:-1;
      vis[(ix+step+vis.length)%vis.length].focus();
    }else if(ev.key===" "){
      ev.preventDefault();cur.click();
    }
  });
  d.addEventListener("keydown",function(ev){
    if(ev.key==="Escape"){
      var hasState=!!((inp&&inp.value.trim())||region||activePinId||camZ>1.03);
      if(hasState){ev.preventDefault();resetAll(true)}
      return;
    }
    if(d.activeElement&&frame.contains(d.activeElement)){
      if(ev.key==="+"||ev.key==="="){ev.preventDefault();zoomStep(1.6)}
      else if(ev.key==="-"||ev.key==="_"){ev.preventDefault();zoomStep(1/1.6)}
      else if(ev.key==="0"){ev.preventDefault();resetAll(true)}
    }
  });
  function lightRow(r){
    for(var i=0;i<subPins.length;i++){
      if((subPins[i].dataset.members||"").split(",").indexOf(r.dataset.idx)>-1){subPins[i].dataset.hover="1";return}
    }
    var p=pinByIdx[r.dataset.idx];
    if(p)p.dataset.hover="1";
  }
  // The page can scroll away under a resting mouse: the row that has the keyboard focus keeps its pin lit.
  function relight(){
    var f=d.activeElement&&d.activeElement.closest("#gerai-list > li");
    if(f)lightRow(f);
  }
  rows.forEach(function(r){
    var on=function(){lightRow(r)};
    var off=function(){
      var p=pinByIdx[r.dataset.idx];
      if(p)p.dataset.hover="";
      for(var i=0;i<subPins.length;i++)subPins[i].dataset.hover="";
      relight();
    };
    r.addEventListener("pointerenter",on);
    r.addEventListener("pointerleave",off);
    r.addEventListener("focusin",on);
    r.addEventListener("focusout",off);
  });

  // Touch pinch-zoom (2 fingers ONLY; 1 finger has zero non-passive touch listener and always scrolls the page natively via touch-action: pan-y)
  var pinch=null,drag=null;
  function onPinchMove(ev){
    if(ev.touches.length===2&&pinch){
      ev.preventDefault();
      var t0=ev.touches[0],t1=ev.touches[1];
      var dist=Math.max(10,Math.hypot(t1.clientX-t0.clientX,t1.clientY-t0.clientY));
      var mx=(t0.clientX+t1.clientX)/2-pinch.rect.left;
      var my=(t0.clientY+t1.clientY)/2-pinch.rect.top;
      var nz=Math.max(1,Math.min(4.5,pinch.z*(dist/pinch.dist)));
      var oldS=baseS*pinch.z,newS=baseS*nz;
      var sx=(pinch.mx-pinch.x)/oldS,sy=(pinch.my-pinch.y)/oldS;
      setCam(nz,mx-sx*newS,my-sy*newS,false);
    }
  }
  frame.addEventListener("touchstart",function(ev){
    if(ev.touches.length===2){
      stopIntro();
      var rect=frame.getBoundingClientRect(),t0=ev.touches[0],t1=ev.touches[1];
      pinch={
        dist:Math.max(10,Math.hypot(t1.clientX-t0.clientX,t1.clientY-t0.clientY)),
        mx:(t0.clientX+t1.clientX)/2-rect.left,
        my:(t0.clientY+t1.clientY)/2-rect.top,
        z:camZ,x:camX,y:camY,rect:rect
      };
      frame.dataset.dragging="1";
      frame.addEventListener("touchmove",onPinchMove,{passive:false});
    }
  },{passive:true});
  frame.addEventListener("touchend",function(ev){
    if(pinch&&ev.touches.length<2){
      pinch=null;
      frame.removeEventListener("touchmove",onPinchMove);
      delete frame.dataset.dragging;
      if(camZ<1.06)resetCam(false);
      refreshSubPins();
      syncPins();
    }
  },{passive:true});
  frame.addEventListener("pointerdown",function(ev){
    if(ev.pointerType!=="mouse"||ev.button!==0||camZ<=1.03)return;
    if(ev.target.closest("a,button"))return;
    drag={sx:ev.clientX,sy:ev.clientY,x:camX,y:camY,moved:false};
    frame.setPointerCapture(ev.pointerId);
  });
  frame.addEventListener("pointermove",function(ev){
    if(!drag)return;
    var dx=ev.clientX-drag.sx,dy=ev.clientY-drag.sy;
    if(!drag.moved&&Math.hypot(dx,dy)<6)return;
    drag.moved=true;
    frame.dataset.dragging="1";
    setCam(camZ,drag.x+dx,drag.y+dy,false);
  });
  frame.addEventListener("pointerup",function(){if(drag){drag=null;delete frame.dataset.dragging}});
  frame.addEventListener("pointercancel",function(){if(drag){drag=null;delete frame.dataset.dragging}});

  var resizeRaf=0;
  if(typeof ResizeObserver!=="undefined"){
    new ResizeObserver(function(){
      if(resizeRaf)cancelAnimationFrame(resizeRaf);
      resizeRaf=requestAnimationFrame(function(){
        resizeRaf=0;
        var prevZ=camZ;
        if(!measure())return;
        if(prevZ<=1.03)resetCam(true);
        else if(region&&RBOX[region])fitBox(RBOX[region],3.1,true);
        else if(activePinId&&pinById[activePinId]){
          var pb=boxOfIdxs(pinMembers[activePinId]);
          if(pb)fitBox(pb,3.4,true);else resetCam(true);
        }else resetCam(true);
        refreshSubPins();
        syncPins();
      });
    }).observe(frame);
  }

  requestAnimationFrame(function(){
    ul.dataset.ready="1";
    apply(false,false);
  });
  function km(a,b){var R=Math.PI/180,x=Math.sin((b[0]-a[0])*R/2),y=Math.sin((b[1]-a[1])*R/2);return 12742*Math.asin(Math.sqrt(x*x+Math.cos(a[0]*R)*Math.cos(b[0]*R)*y*y))}
    if(nearBtn){
    if(!navigator.geolocation||!rows.some(function(r){return r.dataset.pos})){nearBtn.hidden=true}
    else nearBtn.addEventListener("click",function(){
      stopIntro();
      nearBtn.disabled=true;
      if(info)info.textContent="Mencari lokasi Anda…";
      if(bar)bar.hidden=false;
      navigator.geolocation.getCurrentPosition(function(pos){
        var me=[pos.coords.latitude,pos.coords.longitude];
        nearBtn.disabled=false;
        sorted=true;
        rows.forEach(function(r){
          r.km=r.dataset.pos?km(me,r.dataset.pos.split(",").map(Number)):Infinity;
          var badge=r.querySelector(".gitem-d");
          if(badge&&r.km<Infinity){
            badge.textContent="± "+(r.km<10?r.km.toFixed(1).replace(".",","):Math.round(r.km).toLocaleString("id-ID"))+" km";
            badge.hidden=false;
          }
        });
        var city={};
        rows.forEach(function(r){var k=r.dataset.kota;city[k]=Math.min(r.km,k in city?city[k]:Infinity)});
        var at=function(r){return r.km<Infinity?r.km:city[r.dataset.kota]+.001};
        rows.sort(function(a,b){var x=at(a),y=at(b);return x===y?0:x-y}).forEach(function(r){ul.appendChild(r)});
        clearSubPins();
        region="";activePinId="";activeMembers=null;limit=INIT_LIMIT;
        if(inp)inp.value="";
        apply(true,false);
        var nearest=rows[0]&&rowPts[rows[0].dataset.idx];
        if(nearest)fitBox({x:nearest.x,y:nearest.y,w:0,h:0},2.6,false);
      },function(){
        nearBtn.disabled=false;
        if(info)info.textContent="Lokasi tidak terbaca. Ketik kota Anda saja.";
        if(bar)bar.hidden=false;
      },{timeout:10000,maximumAge:300000});
    });
  }
},0);
</script>`

function buildDirectoryJsonLd(host: string, brand: string, legal: Legal | null, gerai: ListedGerai[]): string {
  const origin = `https://${host}`
  const org: Record<string, unknown> = {
    "@type": "Organization",
    "@id": `${origin}/#organization`,
    name: brand,
    url: `${origin}/`,
    logo: { "@type": "ImageObject", url: `${origin}/logo-192.png`, width: 192, height: 192 },
    ...(legal?.legal_name ? { legalName: legal.legal_name } : {}),
  }
  const website: Record<string, unknown> = {
    "@type": "WebSite",
    "@id": `${origin}/#website`,
    name: brand,
    url: `${origin}/`,
    inLanguage: "id-ID",
    publisher: { "@id": `${origin}/#organization` },
  }
  const page: Record<string, unknown> = {
    "@type": gerai.length ? "CollectionPage" : "WebPage",
    "@id": `${origin}/`,
    url: `${origin}/`,
    name: TITLE_STEM,
    description: DESCRIPTION,
    inLanguage: "id-ID",
    isPartOf: { "@id": `${origin}/#website` },
    publisher: { "@id": `${origin}/#organization` },
    ...(gerai.length
      ? {
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: gerai.length,
            itemListElement: gerai.map((g, i) => ({
              "@type": "ListItem",
              position: i + 1,
              item: {
                "@type": "LocalBusiness",
                "@id": `${g.url}#toko`,
                name: g.name,
                url: g.url,
                address: {
                  "@type": "PostalAddress",
                  streetAddress: g.street,
                  addressLocality: `${g.district}, ${g.city}`,
                  addressCountry: "ID",
                },
                ...(g.latitude !== null && g.longitude !== null
                  ? { geo: { "@type": "GeoCoordinates", latitude: Number(near(g.latitude)), longitude: Number(near(g.longitude)) } }
                  : {}),
              },
            })),
          },
        }
      : {}),
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": [org, website, page] }).replace(/</g, "\\u003c")
}

function renderPin(p: MapPin, i: number): string {
  const multi = p.count > 1
  const stagger = Math.min(i, 10)
  return `<a class="mpin${multi ? " cluster" : ""}" data-base="1" href="#g-${p.indices[0]}" data-pin="${p.id}" data-members="${p.indices.join(",")}" data-region="${p.region}" data-city="${e(p.city)}" data-x="${p.x}" data-y="${p.y}" style="left:${p.leftPct}%;top:${p.topPct}%;--p:${stagger}" aria-label="${e(p.label)}"><span class="mpin-in">${multi ? `<span class="mpin-c">${p.count}</span>` : `<span class="mpin-dot"></span>`}</span></a>`
}

function renderItem(g: ListedGerai, i: number): string {
  const reg: IndonesiaRegion | "" = regionOfGerai(g) ?? ""
  const pos = g.latitude !== null && g.longitude !== null ? ` data-pos="${near(g.latitude)},${near(g.longitude)}"` : ""
  const rowStyle = i < 5 ? ` style="--r:${i}"` : ""
  return `<li id="g-${i}" data-idx="${i}" data-region="${reg}" data-kota="${e(g.city)}" data-cari="${e(searchWords(`${g.name} ${g.district} ${g.city}`))}"${pos}${rowStyle}><a class="gitem" href="${e(g.url)}"><span class="gitem-main"><strong>${e(g.name)}</strong><span class="gitem-area">${formatArea(g.district, g.city)}</span><span class="gitem-addr">${e(noWidow(g.street))}</span></span><span class="gitem-tail"><span class="gitem-d" hidden></span><span class="gitem-go" aria-hidden="true">${icon("right", 18)}</span></span></a></li>`
}

const MINUS_ICON =
  '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/></svg>'
const BACK_ARROW =
  '<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>'

export function renderDirectoryHtml(o: {
  host: string
  brandOrigin: string
  appOrigin: string
  legal: Legal | null
  gerai: ListedGerai[]
  noindex: boolean
}): string {
  const brand = o.legal?.brand_name || "GeraiExpress"
  const publisher = o.legal?.legal_name || brand
  const title = fitTitle(TITLE_STEM, brand)
  const origin = `https://${o.host}`
  const canonical = `${origin}/`
  const signupUrl = `${o.appOrigin}/daftar-akun`
  const pins = clusterPins(o.gerai)
  const hasGerai = o.gerai.length > 0
  const legalLines = [
    o.legal?.legal_name,
    o.legal?.nib ? `NIB ${o.legal.nib}` : null,
    o.legal?.pse_registration_number ? `Terdaftar PSE ${o.legal.pse_registration_number}` : null,
    o.legal?.registered_address,
  ].filter(Boolean) as string[]

  const mapMarkup = `<div class="map-frame" id="map-frame">
<div class="map-cam" id="map-cam">
<svg class="id-map" viewBox="0 0 ${MAP_W} ${MAP_H}" role="img" aria-label="Peta sebaran gerai di Indonesia">
<defs>
<linearGradient id="id-land" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#B3CCF0"/><stop offset="100%" stop-color="#96B7E6"/></linearGradient>
<linearGradient id="id-land-sel" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2266EE"/><stop offset="100%" stop-color="#0B4FE3"/></linearGradient>
<linearGradient id="nb-f" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${MAP_W}" y2="0"><stop offset="0%" stop-color="#D8E5F8" stop-opacity=".78"/><stop offset="91%" stop-color="#D8E5F8" stop-opacity=".78"/><stop offset="96.5%" stop-color="#D8E5F8" stop-opacity=".28"/><stop offset="100%" stop-color="#D8E5F8" stop-opacity="0"/></linearGradient>
</defs>
<g class="neighbors" aria-hidden="true"><path d="${NEIGHBORS_D}"/></g>
<g class="islands">${REGIONS.map((r, i) => `<g class="island${hasGerai ? " can" : ""}" data-region="${r.id}" style="--i:${i}"${hasGerai ? ` tabindex="0" role="button" aria-label="Saring gerai di ${e(r.label)}"` : ""}><path id="r-${r.id}" d="${r.d}"/></g>`).join("")}</g>
</svg>
</div>
${pins.length ? `<div class="pin-layer" id="pin-layer">${pins.map(renderPin).join("")}</div>` : ""}
${hasGerai ? `<div class="map-hud"><button type="button" class="map-back" id="map-reset" hidden>${BACK_ARROW}Semua Indonesia</button><div class="map-zoom" role="group" aria-label="Perbesar atau perkecil peta"><button type="button" class="zbtn" id="zoom-out" aria-label="Perkecil peta" disabled>${MINUS_ICON}</button><button type="button" class="zbtn" id="zoom-in" aria-label="Perbesar peta">${icon("plus", 20)}</button></div></div>` : ""}
</div>`

  const regionChips = hasGerai
    ? `<div class="regions" role="group" aria-label="Saring menurut pulau"><button type="button" data-region="" aria-pressed="true">Semua</button>${REGIONS.map((r) => `<button type="button" data-region="${r.id}" aria-pressed="false">${e(REGION_LABEL[r.id])}</button>`).join("")}</div>`
    : ""

  const searchBar = hasGerai
    ? `<div class="stage-search" role="search" aria-label="Cari gerai"><div class="search-box">${icon("search", 20)}<label class="sr" for="gerai-cari">Cari kota, kecamatan, atau nama gerai</label><input id="gerai-cari" type="search" placeholder="Ketik kecamatan atau kota" autocomplete="off"><button type="button" class="clear-btn" id="gerai-clear" hidden aria-label="Hapus pencarian">${icon("no", 16)}</button></div></div>`
    : ""

  const hasGeo = o.gerai.some((g) => g.latitude !== null && g.longitude !== null)
  const sheetMarkup = hasGerai
    ? `<section class="sheet" aria-labelledby="gerai-title">
${hasGeo ? `<button type="button" class="near-btn" id="gerai-lokasi">${icon("pin", 18)}Gerai Terdekat dari Saya</button>` : ""}
<div class="sheet-bar" id="gerai-bar" hidden><p class="gstatus" id="gerai-info" aria-live="polite"></p><button type="button" class="reset-btn" id="gerai-reset" hidden>Lihat semua</button></div>
<h2 id="gerai-title" class="sr">Daftar Gerai</h2>
<ul class="glist" id="gerai-list">${o.gerai.map(renderItem).join("\n")}</ul>
<button type="button" class="more-btn" id="gerai-more"${o.gerai.length > 5 ? "" : " hidden"}>Tampilkan gerai lainnya</button>
<div class="gempty hidden" id="gerai-kosong"><p id="gerai-kosong-msg" role="status">Belum ada gerai di daerah itu.</p><p class="gempty-sub">Punya toko di sana? Jadilah yang pertama.</p><a class="cta sm" href="${e(signupUrl)}">Buka Gerai di Sini</a></div>
${o.gerai.length === 1 ? `<p class="one-note">Belum ada gerai di kecamatan Anda? <a href="${e(signupUrl)}">Buka gerai di toko Anda</a>.</p>` : ""}
</section>`
    : `<section class="sheet sheet-empty" aria-labelledby="gerai-kosong-title">
<h2 id="gerai-kosong-title" class="empty-h">Belum ada gerai yang tampil di halaman ini.</h2>
<p class="empty-p">Punya konter, fotokopi, warung, atau toko? Jadilah gerai kirim paket pertama di kota Anda.</p>
<a class="cta" href="${e(signupUrl)}">Buka Gerai di Toko Anda</a>
</section>`

  const inviteBand = hasGerai
    ? `<section class="invite" aria-labelledby="invite-title"><div class="wrap invite-in"><div><h2 id="invite-title">Belum Ada Gerai di Kecamatan Anda?</h2><p>Buka loket kirim paket sembilan ekspedisi di toko Anda. Daftar Rp 0, aktif setelah email terverifikasi.</p></div><a class="cta light" href="${e(signupUrl)}">Buka Gerai di Toko Anda</a></div></section>`
    : ""

  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script>document.documentElement.className="js"</script>
<title>${e(title)}</title>
<meta name="description" content="${e(DESCRIPTION)}">
<meta name="author" content="${e(brand)}">
<meta name="publisher" content="${e(publisher)}">
<link rel="canonical" href="${e(canonical)}">
<link rel="icon" href="/favicon.ico?v=2" sizes="48x48">
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
${o.noindex ? '<meta name="robots" content="noindex">' : '<meta name="robots" content="max-image-preview:large">'}
<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(DESCRIPTION)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${e(canonical)}">
<meta property="og:site_name" content="${e(brand)}">
<meta property="og:locale" content="id_ID">
${OG_TYPES.map((t) => `<meta property="og:image" content="${e(`${origin}/og/geraimitra.${t}`)}">
<meta property="og:image:type" content="image/${t === "jpg" ? "jpeg" : t}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${e(OG_ALT)}">`).join("\n")}
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${buildDirectoryJsonLd(o.host, brand, o.legal, o.gerai)}</script>
<style>${DIRECTORY_CSS}</style></head><body>
${WORDMARK_SYMBOL}
<a class="skip" href="#konten-utama">Langsung ke isi utama</a>
<div class="hdr-wrap">
<header class="hdr"><div class="wrap hdr-in">
<a class="brand" href="/" aria-label="${e(brand)}, by Mengantar">${wordmark(26)}<span class="brand-by">by Mengantar</span></a>
<a class="hdr-lk" href="${e(o.brandOrigin)}/">Tentang ${e(brand)}</a>
<a class="cta sm" href="${e(signupUrl)}">Daftar Gerai</a>
</div></header>
</div>
<main id="konten-utama">
<section class="band" aria-labelledby="page-title"><div class="wrap stage${hasGerai ? "" : " empty-stage"}" id="dir-stage">
<div class="stage-head">
<h1 id="page-title">Cari Gerai Kirim Paket Terdekat</h1>
<p class="lead">${hasGerai ? "Pilih pulau atau pin di peta, atau ketik kecamatan Anda." : "Peta jaringan gerai kirim paket multi ekspedisi di Indonesia."}</p>
</div>
${searchBar}
<div class="map-col">
${mapMarkup}
${regionChips}
</div>
${sheetMarkup}
</div></section>
${inviteBand}
</main>
<footer class="ftr"><div class="wrap"><div class="ftr-in">
<p>© ${new Date().getUTCFullYear()} ${e(brand)} · Peta: Natural Earth (domain publik)</p>
<nav aria-label="Tautan terkait"><a href="${e(o.brandOrigin)}/">${e(brand)}</a><a href="${e(o.brandOrigin)}/ketentuan">Ketentuan</a><a href="${e(o.brandOrigin)}/privasi">Privasi</a></nav>
</div>${legalLines.length ? `<p class="ftr-legal">${legalLines.map(e).join(" · ")}</p>` : ""}</div></footer>${DIRECTORY_SCRIPT}</body></html>`
}

export async function handleDirectory(request: Request, env: Env, host: string): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, "") || "/"
  if (request.method !== "GET" && request.method !== "HEAD") return notFoundHtml()

  // Canonical host: `www.geraimitra.com` redirects permanently to `geraimitra.com`.
  if (host === `www.${env.TENANT_ZONE}`) {
    const target =
      env.GX_ENV === "local"
        ? `${url.protocol}//${env.TENANT_ZONE}${url.port ? `:${url.port}` : ""}${url.pathname}${url.search}`
        : `https://${directoryHostOf(env)}${url.pathname}${url.search}`
    return new Response(null, {
      status: 301,
      headers: { location: target, "cache-control": "public, max-age=86400" },
    })
  }

  if (DIRECTORY_ASSETS.has(path)) {
    const res = await env.ASSETS.fetch(new Request(new URL(`/app${path}`, url.origin), { method: request.method }))
    if (res.status !== 200) return notFoundHtml()
    const out = new Response(res.body, res)
    out.headers.set("cache-control", "public, max-age=86400")
    out.headers.set("x-content-type-options", "nosniff")
    return out
  }

  const copy = env.GX_ENV !== "production"
  const robots: Record<string, string> = copy ? { "x-robots-tag": "noindex" } : {}

  if (path === "/robots.txt") {
    return new Response(`User-agent: *\nAllow: /\nSitemap: https://${host}/sitemap.xml\n`, {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
    })
  }

  if (path === "/sitemap.xml") {
    const anyListed = await env.DB.prepare(`SELECT ${ANY_LISTED_SQL} AS n`).first<{ n: number }>()
    const entry = anyListed?.n ? `<url><loc>https://${e(host)}/</loc></url>` : ""
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entry}</urlset>\n`, {
      headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600", ...robots },
    })
  }

  if (path !== "/") return notFoundHtml()

  const apex = env.PLATFORM_APEX
  const appOrigin =
    env.GX_ENV === "local"
      ? `${url.protocol}//app.${apex}${url.port ? `:${url.port}` : ""}`
      : `https://app${env.GX_ENV === "staging" ? "-staging" : ""}.${apex}`
  const brandOrigin =
    env.GX_ENV === "local"
      ? `${url.protocol}//${apex}${url.port ? `:${url.port}` : ""}`
      : `https://${env.GX_ENV === "staging" ? `staging.${apex}` : apex}`

  const [legal, gerai] = await Promise.all([
    env.DB.prepare("SELECT legal_name, brand_name, nib, registered_address, pse_registration_number FROM platform_legal_profile WHERE id = 1").first<Legal>(),
    listedGerai(env),
  ])
  const noindex = copy || !gerai.length
  const html = renderDirectoryHtml({ host, brandOrigin, appOrigin, legal, gerai, noindex })

  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-frame-options": "DENY",
      "content-security-policy": await brandCsp(html, appOrigin),
      ...(noindex ? { "x-robots-tag": "noindex" } : {}),
    },
  })
}
