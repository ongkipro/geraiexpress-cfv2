// The counter shared by the public pages (DEC-342): the older shopkeepers and the courier (SVG, `/tokoh/`), the things on
// the counter (`/benda/`), and the step block that shows one step at a time. `/tokoh.js` moves them; without it every step
// is readable as a list.
import { escapeHtml as e } from "../http/pages"
import { icon, type IconName } from "./icons"

export const TOKOH = { p: "rest", i: "rest", k: "arrive" } as const
export type Tokoh = keyof typeof TOKOH
export const BENDA = [
  "timbangan", "hp", "laptop", "printer-label", "printer-struk", "pemindai", "paket", "label", "struk", "uang", "laci-kas", "surat-jalan",
  "meja-retur", "qr-rumah", "berkas-excel", "dokumen", "karung", "botol-baterai", "motor", "van",
] as const
export type Benda = (typeof BENDA)[number]
export const STAGE_ASSETS = ["/tokoh.js", "/tokoh/poses.json", ...[...Object.keys(TOKOH), "k-full", "c-full"].map((c) => `/tokoh/${c}.svg`), ...BENDA.map((b) => `/benda/${b}.svg`), ...["konter-pulsa", "fotokopi", "warung", "laundry", "koperasi", "toko-online"].map((t) => `/toko/${t}.svg`)]
/** Unfolds every step again when `/tokoh.js` does not arrive, so nothing stays behind a button that does nothing. */
const UNFOLD = `<script>addEventListener("error",function(v){if(v.target&&/tokoh\\.js/.test(v.target.src||""))[].forEach.call(document.querySelectorAll(".flow-on"),function(f){f.classList.remove("flow-on")})},true)</script>`
export const STAGE_SCRIPT = `${UNFOLD}<script src="/tokoh.js" defer></script>`
/**
 * First child of a step block: folded from its first line, also when the rest of the block arrives after a paint.
 * `/tokoh.js` comes later and would move the page (TASK-856). Until it sets `data-at`, CSS shows the first step only.
 */
const FOLD = `<script>document.currentScript.parentNode.classList.add("flow-on")</script>`

/** A figure from the waist up. Decorative: the words beside it carry the meaning. */
export const tokoh = (c: Tokoh, pose: string = TOKOH[c], cls = "", first = false) =>
  `<div class="tk tk-${c}${cls ? ` ${cls}` : ""}" data-tk="${c}" data-pose="${pose}" aria-hidden="true"><img src="/tokoh/${c}.svg" alt="" width="360" height="390"${first ? "" : ' loading="lazy"'} decoding="async"></div>`
/** `alt` only where the picture is content; beside words that say the same it stays empty. */
export const benda = (b: Benda, cls = "", alt = "") => `<img class="bd${cls ? ` ${cls}` : ""}" src="/benda/${b}.svg" alt="${e(alt)}" width="160" height="160" loading="lazy" decoding="async">`

export type FlowStep = { icon: IconName; name: string; say: string; poses: string; then?: string; things: Benda[]; id?: string }
/** Picture on top, one icon per step, one sentence. `poses`: "p:label k:arrive"; a figure not named leaves the counter; `then` follows a moment later. */
export function flow(label: string, steps: FlowStep[], cls = ""): string {
  const cast = [...new Set(steps.flatMap((s) => s.poses.split(" ").map((q) => q.split(":")[0] as Tokoh)))]
  const first = Object.fromEntries(steps[0]!.poses.split(" ").map((q) => q.split(":")))
  return `<div class="flow${cls ? ` ${cls}` : ""}" data-flow style="--n:${steps.length}">${FOLD}
<div class="fl-stage"><div class="fl-cast">${cast.map((c) => tokoh(c, first[c], first[c] ? "" : "tk-off")).join("")}</div>
<div class="fl-desk" aria-hidden="true"></div>${steps.map((s, i) => `<div class="fl-things" data-pane="${i}"${i ? " hidden" : ""} aria-hidden="true">${s.things.map((t) => benda(t)).join("")}</div>`).join("")}</div>
<ol class="fl-steps" aria-label="${e(label)}">${steps.map((s, i) => `<li><button type="button" data-step data-poses="${s.poses}"${s.then ? ` data-then="${s.then}"` : ""} aria-pressed="${i === 0}"${s.id ? ` id="${s.id}"` : ""}>${icon(s.icon)}<b>${s.name}</b></button><p class="fl-say" data-pane="${i}">${s.say}</p></li>`).join("")}</ol>
<button type="button" class="fl-next" data-next="Lanjut" data-again="Ulangi">Lanjut</button>
</div>`
}

export type Tab = { icon: IconName; name: string; html: string; id?: string }
/** Same engine as `flow` without the counter: one choice, one answer. Every answer is readable without JS. */
export const tabs = (label: string, items: Tab[], cls = "") => `<div class="tabs${cls ? ` ${cls}` : ""}" data-flow style="--n:${items.length}">${FOLD}
<ul class="tb-list" aria-label="${e(label)}">${items.map((t, i) => `<li><button type="button" data-step aria-pressed="${i === 0}"${t.id ? ` id="${t.id}"` : ""}>${icon(t.icon, 26)}<b>${t.name}</b></button><div class="tb-pane" data-pane="${i}">${t.html}</div></li>`).join("")}</ul>
</div>`

/** The shop's own awning: it closes the day and opens the evening part of every page. */
export const AWNING = `<svg class="awn" width="100%" height="30" aria-hidden="true"><defs><pattern id="awn-c" width="96" height="30" patternUnits="userSpaceOnUse"><path d="M0 0h48v14a24 14 0 0 1-48 0z" fill="#2e47ba"/><path d="M48 0h48v14a24 14 0 0 1-48 0z" fill="#fff"/></pattern></defs><rect width="100%" height="30" fill="url(#awn-c)"/></svg>`

/** Icon and a few words, in one row on wide screens. */
export const marks = (items: Array<[IconName, string]>, cls = "") => `<ul class="marks${cls ? ` ${cls}` : ""}">${items.map(([i, t]) => `<li>${icon(i, 26)}<span>${t}</span></li>`).join("")}</ul>`

export const STAGE_CSS = `.ic{flex-shrink:0}
.tk{position:relative;aspect-ratio:360/390;transition:opacity .35s var(--ease),transform .45s var(--ease)}
.tk>img,.tk>svg{display:block;width:100%;height:100%;overflow:visible}
.tk-on g[data-pivot]{transition:transform .5s cubic-bezier(.3,1.2,.5,1)}.tk-on g[id$="-pupils"]{transition-duration:.2s}
.tk-off{opacity:0;transform:translateX(48px)}
.band{position:relative;background:linear-gradient(180deg,#fff 0,#e8f1ff 34%,#dbe8ff 100%)}
.flow{display:grid;gap:14px}
.fl-stage{position:relative;height:clamp(270px,72vw,430px);overflow:hidden;border-radius:28px 28px 0 0;background:radial-gradient(ellipse 60% 70% at 42% 40%,#fff4dc 0,rgba(255,244,220,0) 100%)}
.fl-cast{position:absolute;inset:0 0 21%;display:flex;justify-content:center;align-items:flex-end;gap:2%}
.fl-cast .tk{height:100%;width:auto;flex:0 1 auto;min-width:0}.fl-cast .tk>svg,.fl-cast .tk>img{object-fit:contain;object-position:50% 100%}
.fl-cast .tk-off{position:absolute;right:8%}
.fl-desk{position:absolute;left:0;right:0;bottom:0;height:22%;background:linear-gradient(180deg,#f3dfba 0 26%,#0b4fe3 26% 32%,#012676 32%)}
.fl-things{position:absolute;left:4%;right:4%;bottom:15%;display:flex;justify-content:space-between;align-items:flex-end;pointer-events:none}.fl-things[hidden]{display:none}
.fl-things .bd{width:clamp(84px,21vw,132px);height:auto}
.fl-steps{list-style:none;margin:0;padding:0;display:grid;gap:8px 6px}
.fl-steps button{display:grid;justify-items:center;align-content:center;gap:5px;width:100%;min-height:72px;padding:8px 4px;border:0;border-radius:18px;background:none;color:var(--body);font:inherit;font-size:.875rem;line-height:1.2;cursor:pointer;transition:background-color .2s,color .2s}
.fl-steps button b{font-weight:700}.fl-steps button:hover{background:rgba(255,255,255,.6);color:var(--ink)}
.fl-steps button[data-past]{color:var(--action)}
.fl-say{margin:0;font-size:1.0625rem;font-weight:600;line-height:1.4;color:var(--navy);text-align:center;text-wrap:balance}
.fl-next{display:none}
.flow-on:not([data-at]) li:not(:first-child)>:is(.fl-say,.tb-pane){display:none}
.flow-on .fl-steps{grid-template-columns:repeat(var(--n),minmax(0,1fr))}.flow-on .fl-steps>li{display:contents}
.flow-on .fl-steps button{grid-row:1}.flow-on .fl-steps button[aria-pressed=true]{background:var(--action);color:#fff}
.flow-on .fl-say{grid-row:2;grid-column:1/-1;min-height:3em;padding:8px 8px 0}
.flow-on .fl-next{display:inline-flex;align-items:center;justify-self:center;min-height:44px;padding:0 24px;border:0;border-radius:999px;background:#fff;color:var(--action);font:inherit;font-weight:700;cursor:pointer}.fl-next:hover{background:var(--tint)}
.layar{display:block;width:100%;height:auto;border-radius:16px;box-shadow:0 18px 50px rgba(1,38,118,.16)}
.screens fieldset{display:flex;gap:4px;width:fit-content;max-width:100%;margin:0 auto 20px;padding:4px;border:0;border-radius:999px;background:var(--tint)}
.screens label{position:relative;display:flex;align-items:center;min-height:44px;padding:0 clamp(11px,3.2vw,22px);border-radius:999px;color:var(--body);font-size:.9375rem;font-weight:650;cursor:pointer}.screens label:hover{color:var(--ink)}
.screens input{position:absolute;inset:0;margin:0;opacity:0;cursor:pointer}.screens label:has(:checked){background:var(--action);color:#fff}.screens label:has(:focus-visible){outline:3px solid var(--action);outline-offset:2px}
.screens picture{display:none}.screens:has([value=kasir]:checked) [data-layar=kasir],.screens:has([value=beranda]:checked) [data-layar=beranda],.screens:has([value=kiriman]:checked) [data-layar=kiriman],.screens:has([value=keuangan]:checked) [data-layar=keuangan]{display:block}
@media(max-width:700px){.screens .layar{width:min(100%,340px);margin:0 auto;border-radius:24px}}
.marks{list-style:none;margin:0;padding:0;display:grid;gap:18px 24px;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))}
.marks li{display:flex;align-items:center;gap:12px;font-weight:650;line-height:1.35}.marks .ic{color:var(--action)}
.est-grid{display:grid;gap:20px}.est-grid h2{margin:0}
.est-who{display:grid;grid-template-columns:minmax(120px,34%) minmax(0,1fr);align-items:center;gap:8px}
.e-pick{display:grid;gap:14px;background:none;padding:0;margin:0}
.ep-row{margin:0;display:grid;gap:0}.ep-row span{font-size:.9375rem;font-weight:600;color:var(--body)}.ep-row b{font-size:1.5rem;line-height:1.15;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.ep-win b{font-size:clamp(2rem,1.5rem + 2.6vw,3rem);color:#15803d}
.est-host{margin:6px 0 0;font-size:.9375rem;color:var(--body);overflow-wrap:anywhere}.est-host strong{color:var(--navy)}
.est-in{padding:20px;border-radius:28px;background:var(--tint);min-width:0}
.est-in .seg{background:#fff}.est-in .seg button[aria-pressed=true]{background:var(--action);color:#fff;box-shadow:none}
.est-in ul.rates li{border:0;padding:0}.est-in .clogo{background:none}
.partners{margin-top:44px}
.price h2 strong{color:var(--action)}
.closing{padding:0 0 28px;background:#0a1a52;color:#fff}.closing .callout{background:none;padding:28px 0 8px;gap:4px}
.closing h2{color:#fff}.closing p{color:#c9d4f5}.close-cast{display:flex;justify-content:center;height:min(190px,46vw);margin-top:-26px}.close-cast .tk{height:100%}
.closing .cta.ghost{background:rgba(255,255,255,.12);color:#fff;box-shadow:none}.closing .cta.ghost:hover{background:rgba(255,255,255,.2)}
main:has(>.closing:last-child)+.ftr .awn{display:none}
.band{padding-bottom:56px!important}section.sec.band{padding-top:56px}section.sec+section.sec.band{padding-top:56px}section.band+section.sec{padding-top:64px!important}
.faq,.faq details{border:0}
.more .ic{margin-left:4px}
@media(min-width:900px){.est-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 56px}.est-grid h2{align-self:end}.est-in{grid-area:1/2/3}.est-out{align-self:start}.close-cast{height:240px}}
.phead .head{justify-items:start;text-align:left}.phead{padding:32px 0 28px;background:none}
.head.with-tk{grid-template-columns:minmax(0,1fr) 112px;align-items:end;gap:12px;min-height:121px}.ph-t{display:grid;gap:10px;min-width:0}.ph-tk{align-self:end}
section.sec.band.pertama{padding-top:20px;background:linear-gradient(180deg,#fff 0,#e8f1ff 22%,#dbe8ff 100%)}
.tb-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.tb-list button{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:56px;padding:8px 12px;border:0;border-radius:18px;background:var(--tint);color:var(--ink);font:inherit;font-weight:700;cursor:pointer;transition:background-color .2s,color .2s}
.tb-list button:hover{color:var(--action)}
.flow-on .tb-list{grid-template-columns:repeat(var(--n),minmax(0,1fr))}.flow-on .tb-list>li{display:contents}.flow-on .tb-list button{grid-row:1}.flow-on .tb-list button[aria-pressed=true]{background:var(--action);color:#fff}
.flow-on .tb-pane{grid-row:2;grid-column:1/-1;padding-top:22px}.tb-pane[hidden]{display:none}
.chain{list-style:none;margin:0;padding:0;display:grid;gap:20px}.chain li{display:flex;align-items:center;gap:14px;font-size:1.0625rem;font-weight:600;line-height:1.4}.chain .ic{box-sizing:border-box;width:56px;height:56px;padding:13px;border-radius:50%;background:var(--tint);color:var(--action)}
.alat{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px 16px}.alat li{display:grid;justify-items:center;text-align:center;gap:2px}.alat .bd{width:min(100%,128px);height:auto}.alat span{color:var(--body);font-size:.9375rem;line-height:1.4}
.rinci{margin-top:28px}.rinci+.rinci{margin-top:4px}
.rinci>summary{display:inline-flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;color:var(--action);font-weight:700;list-style:none}.rinci>summary::-webkit-details-marker{display:none}.rinci>summary::after{content:"+";font-size:1.3rem;font-weight:500;line-height:1}.rinci[open]>summary::after{content:"–"}
.rinci>div{padding-top:8px;max-width:76ch;color:var(--body)}.rinci h3{margin:22px 0 6px;font-size:1.0625rem;color:var(--ink)}.rinci p{margin:0 0 8px}.rinci ul,.rinci ol{margin:0;padding-left:1.2em;display:grid;gap:6px}.rinci dl{margin:8px 0 0;display:grid;gap:10px}.rinci dt{font-weight:700;color:var(--ink)}.rinci dd{margin:0}
.pick{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.pick button{display:grid;justify-items:center;align-content:center;gap:6px;min-height:88px;padding:10px;border:0;border-radius:18px;background:#fff;color:var(--ink);font:inherit;cursor:pointer;transition:background-color .2s,color .2s}.pick button:hover{color:var(--action)}.pick button[aria-pressed=true]{background:var(--action);color:#fff}
.klogo{list-style:none;margin:28px 0 8px;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.klogo li{display:grid;place-items:center;min-height:60px;transition:opacity .3s,transform .3s var(--ease)}.klogo img{max-width:100%}.klogo .off{opacity:.16;transform:scale(.9)}
.hitung{display:grid;gap:24px;align-items:end}.hi-in{display:grid;gap:12px}.hi-in label{margin:0;font-size:1.125rem;font-weight:600}.hi-in label b{font-size:2rem;color:var(--navy);font-variant-numeric:tabular-nums}
.hi-in input{appearance:none;-webkit-appearance:none;width:100%;height:44px;min-height:44px;padding:0;border:0;background:linear-gradient(var(--action),var(--action)) 0 50%/var(--f,26%) 10px no-repeat,linear-gradient(#fff,#fff) 0 50%/100% 10px no-repeat;cursor:pointer}
.hi-in input::-webkit-slider-thumb{-webkit-appearance:none;width:34px;height:34px;border:5px solid #fff;border-radius:50%;background:var(--action);box-shadow:0 2px 8px rgba(1,38,118,.35)}.hi-in input::-moz-range-thumb{width:24px;height:24px;border:5px solid #fff;border-radius:50%;background:var(--action);box-shadow:0 2px 8px rgba(1,38,118,.35)}
.pile{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:5px;max-width:420px}.pile i{aspect-ratio:1;border-radius:5px;background:linear-gradient(90deg,transparent 40%,#f3dfba 40% 60%,transparent 60%),#c98f4e;opacity:.14;transition:opacity .25s}.pile .on{opacity:1}
.hi-out{display:grid;gap:12px}.hi-out .ep-win b{font-size:clamp(1.9rem,1.5rem + 1.4vw,2.4rem);white-space:nowrap}.hi-tk{max-width:220px;margin:0 auto}
.duo{display:grid;gap:44px}.duo h3{margin:0 0 18px;font-size:1.125rem}.duo-p{margin:0;font-size:clamp(2.25rem,1.6rem + 2.8vw,3.25rem);font-weight:800;letter-spacing:-.03em;line-height:1.1;color:var(--action)}.duo-p.duo-ask{color:var(--navy);font-size:clamp(1.75rem,1.4rem + 1.6vw,2.5rem)}
.marks.one{grid-template-columns:1fr;gap:14px}
.sim-tk{display:grid;grid-template-columns:96px minmax(0,1fr);align-items:center;gap:12px}.sim-tk .sim-p{font-weight:650;color:var(--navy)}
.usaha{display:grid;gap:56px}.usaha article{display:grid;gap:18px;align-items:center;scroll-margin-top:calc(var(--hdr-h) + 20px)}.usaha .toko{width:100%;height:auto;display:block}.usaha h2{margin:0 0 8px;font-size:clamp(1.4rem,1.2rem + .8vw,1.8rem)}.usaha p{margin:0 0 16px}.hati{color:#8a4b00}.marks .hati .ic{color:#b45309}
.dua{display:grid;gap:44px}.dua h2{margin:0 0 8px}.dua p{margin:0 0 14px}.dua .marks{margin-bottom:18px}
.crumbs ol{justify-content:flex-start}.phead .faq-index{justify-content:flex-start}.faq-index a{gap:8px;background:var(--tint)}.faq-index .ic{width:22px;height:22px;color:var(--action)}
.open-cols>div{padding-top:0;border:0}.channels div{border:0;padding:6px 0}
@media(min-width:900px){.phead{padding-top:8px}.head.with-tk{grid-template-columns:minmax(0,1fr) 220px;align-items:center;min-height:210px}.ph-tk{margin-bottom:-28px}.chain{grid-template-columns:repeat(3,minmax(0,1fr));gap:28px}.alat{grid-template-columns:repeat(4,minmax(0,1fr))}.pick{grid-template-columns:repeat(4,minmax(0,1fr))}.klogo{grid-template-columns:repeat(9,minmax(0,1fr))}.hitung{grid-template-columns:minmax(0,5fr) minmax(0,4fr) 200px;gap:44px}.duo,.dua{grid-template-columns:repeat(2,minmax(0,1fr));gap:64px}.usaha{gap:72px}.usaha article{grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:56px}.usaha article:nth-child(even) .us-t{order:2}}
@media(max-width:560px){.tabs.four.flow-on .tb-list{grid-template-columns:repeat(2,minmax(0,1fr))}.tabs.four.flow-on .tb-list button{grid-row:auto}.tabs.four.flow-on .tb-pane{grid-row:3}}
@media(min-width:900px){.chain.duo-c{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:560px){.flow.six.flow-on .fl-steps,.flow.five.flow-on .fl-steps{grid-template-columns:repeat(3,minmax(0,1fr))}.flow.six.flow-on .fl-steps button,.flow.five.flow-on .fl-steps button{grid-row:auto}.flow.six.flow-on .fl-say,.flow.five.flow-on .fl-say{grid-row:3}}
@media(prefers-reduced-motion:reduce){.tk,.tk-on g[data-pivot],.klogo li,.pile i{transition:none}}
@media(max-width:420px){.fl-steps button{font-size:.8125rem}}
@media(min-width:900px){.fl-steps button{min-height:84px;font-size:1rem}.flow-on .fl-say{font-size:1.25rem}}
`
