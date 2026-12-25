// The street (DEC-328): one gerai drawn in SVG that the visitor names and follows from morning to night, and the small
// shops beside it. Same shapes and palette as the sign-in scene (`apps/web-app/src/components/auth/auth-art.tsx`), so the
// brand site and the app show one place. No canvas, no library: the page is complete before any script runs.
import { escapeHtml as e } from "../http/pages"

const NAVY = "#012676"
const BLUE = "#2e47ba"
const SKY = "#00a6ff"
const CARTON = "#e9b872"

export const STREET_ASSETS = ["/pemilik-gerai.webp", "/pelanggan-gerai.webp", "/kurir-gerai.webp"]

const parcel = (x: number, y: number, w: number, h: number) =>
  `<rect x="${x}" y="${y - h}" width="${w}" height="${h}" rx="3" fill="${CARTON}"/><rect x="${x + w / 2 - 5}" y="${y - h}" width="10" height="${Math.min(18, Math.round(h * 0.45))}" fill="#f6dcb0"/>`

const stripes = Array.from({ length: 10 }, (_, i) => `<path d="M${30 + i * 58} 108h58v44a29 22 0 0 1-58 0z" fill="${i % 2 ? "#fff" : BLUE}"/>`).join("")
const lamps = Array.from({ length: 9 }, (_, i) => `<circle class="lamp" cx="${72 + i * 62}" cy="22" r="7"/>`).join("")

type Day = { key: "pagi" | "siang" | "sore" | "malam"; name: string; title: string; text: string }
export const DAYS: Day[] = [
  { key: "pagi", name: "Pagi", title: "Loket dibuka", text: "Cukup HP atau laptop yang sudah ada di meja kasir. Tarif sembilan ekspedisi tampil di satu layar." },
  { key: "siang", name: "Siang", title: "Paket diterima", text: "Timbang, pilih kurir, terima pembayaran, lalu cetak label. Struk pelanggan memakai tarif publik." },
  { key: "sore", name: "Sore", title: "Kurir menjemput", text: "Pindai resi per kurir. Paket milik ekspedisi lain ditolak sebelum Surat Jalan ditandatangani." },
  { key: "malam", name: "Malam", title: "Kas dicocokkan", text: "Kas loket dibandingkan dengan mutasi akun Mengantar per resi. Yang belum cocok ditandai." },
]

const SCENE = `<svg class="gerai" viewBox="0 -14 640 704" aria-hidden="true">
<defs><clipPath id="h-door"><path d="M72 136h496v410H72z"/></clipPath></defs>
<circle class="sun" r="44"/>
<g class="stars" fill="#fff"><circle cx="-24" cy="60" r="2.500"/><circle cx="-30" cy="210" r="2"/><circle cx="700" cy="300" r="2"/><circle cx="664" cy="20" r="2.500"/><circle cx="680" cy="170" r="2"/><circle cx="760" cy="90" r="2.500"/></g>
<path class="hill" d="M-2400 628v-74h1500v-34h120v34h90v-58h130v58h110v-26h150v-60h84v86h70v-120h130v60h560V420h110v70h90v-44h120v94h90v-40h2000v128z"/>
<path class="ground" d="M-2400 628h5200v900h-5200z"/>
<rect x="40" y="96" width="560" height="532" fill="#fff"/>
<rect x="72" y="140" width="496" height="420" fill="#fff0d4"/>
<path d="M72 300h496v9H72zM72 420h496v9H72z" fill="#e3c391"/>
${parcel(88, 300, 52, 40)}${parcel(146, 300, 36, 58)}${parcel(92, 420, 74, 52)}${parcel(448, 300, 44, 52)}${parcel(498, 300, 58, 36)}${parcel(476, 420, 70, 62)}
<image class="owner" href="/pemilik-gerai.webp" x="168" y="180" width="304" height="396"/>
<g class="at siang label"><path d="M100 424h50v80h-50z" fill="#fff"/><path d="M107 434h36M107 442h24" stroke="${NAVY}" stroke-width="3"/><path d="M108 454v22M113 454v22M117 454v22M124 454v22M128 454v22M135 454v22M141 454v22" stroke="#0f172a" stroke-width="2.500"/></g>
<rect x="88" y="502" width="74" height="46" rx="8" fill="${NAVY}"/><rect x="96" y="508" width="58" height="5" rx="2.500" fill="#fff" fill-opacity=".4"/><circle cx="150" cy="534" r="4" fill="${SKY}"/>
<rect x="484" y="518" width="70" height="8" rx="4" fill="#8b97b8"/><path d="M494 526h50l6 22h-62z" fill="#dce2f7"/><rect x="506" y="531" width="26" height="10" rx="2" fill="${NAVY}"/>
<rect x="52" y="546" width="536" height="16" rx="4" fill="#fff"/><rect x="64" y="562" width="512" height="66" fill="${BLUE}"/><rect x="64" y="562" width="512" height="6" fill="${NAVY}" fill-opacity=".35"/>
<g clip-path="url(#h-door)"><g class="shut"><rect x="72" y="136" width="496" height="410" fill="#dfe5f3"/><path d="${Array.from({ length: 19 }, (_, i) => `M72 ${156 + i * 20}h496`).join("")}" stroke="#b9c3dd" stroke-width="2.500"/><rect x="72" y="530" width="496" height="16" fill="#97a4c6"/><rect x="288" y="534" width="64" height="7" rx="3.500" fill="${NAVY}"/></g></g>
<g class="plate"><path d="M476 160v26M544 160v26" stroke="#5b6788" stroke-width="2.500"/><rect x="456" y="184" width="108" height="40" rx="9"/><text class="p-on" x="510" y="211">BUKA</text><text class="p-off" x="510" y="211">TUTUP</text></g>
<g class="at malam"><rect x="150" y="196" width="284" height="132" rx="12" fill="#fff"/><g font-size="19" fill="#0f172a"><text x="172" y="234" font-weight="600">Kas loket</text><text x="172" y="268" font-weight="600">Mutasi Mengantar</text></g><path d="M172 284h240" stroke="#c6cfe6" stroke-width="2" stroke-dasharray="5 5"/><text x="172" y="312" font-size="19" font-weight="750" fill="#15803d">Cocok per resi</text><path d="m388 228 6 6 12-13M388 262l6 6 12-13M388 306l6 6 12-13" fill="none" stroke="#15803d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>
${stripes}<path d="M30 108h580v7H30z" fill="${NAVY}" fill-opacity=".25"/>
<rect x="40" y="26" width="560" height="84" rx="16" fill="${NAVY}"/><rect x="48" y="34" width="544" height="68" rx="10" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="2"/>${lamps}
<text id="h-sign" class="sign" x="320" y="72" font-size="34">Nama Toko Anda</text><text id="h-addr" class="addr" x="320" y="96">namatoko.geraimitra.com</text>
<g class="at pagi board"><path d="M-36 676 -18 540h112l18 136h-14l-4-30H-18l-4 30z" fill="#8a5a2b"/><path d="M-22 640-10 552H86l12 88z" fill="#1f2a44"/><g fill="#fff" font-size="23" font-weight="700" text-anchor="middle"><text x="38" y="580">Kirim</text><text x="38" y="605">paket</text><text x="38" y="630">di sini</text></g></g>
<g class="at siang person"><image data-href="/pelanggan-gerai.webp" x="452" y="222" width="226" height="462" preserveAspectRatio="xMidYMax meet"/></g>
<g class="at sore van"><path d="M412 574a12 12 0 0 1 12-12h134v92H412z" fill="${SKY}"/><path d="M558 586h48c6 0 11 3 14 8l20 30c2 3 3 6 3 10v20h-85z" fill="#0b7fd0"/><path d="M570 596h34c3 0 5 1 7 4l14 22h-55z" fill="#dff1ff"/>${parcel(450, 630, 56, 42)}<path d="M412 646h231v8H412z" fill="${NAVY}"/><circle cx="452" cy="656" r="21" fill="#0f1b3d"/><circle cx="452" cy="656" r="9" fill="#c6cfe6"/><circle cx="600" cy="656" r="21" fill="#0f1b3d"/><circle cx="600" cy="656" r="9" fill="#c6cfe6"/></g>
<g class="at sore walk"><image data-href="/kurir-gerai.webp" x="-52" y="222" width="230" height="462" preserveAspectRatio="xMidYMax meet"/></g>
</svg>`

export const renderHero = (app: string) => `<section class="hero" data-day="pagi" aria-labelledby="h-title">
<div class="skies" aria-hidden="true"><i class="s-pagi"></i><i class="s-siang"></i><i class="s-sore"></i><i class="s-malam"></i></div>
<div class="wrap h-grid">
<div class="h-copy">
<h1 id="h-title">Buka agen kirim paket di toko Anda</h1>
<p>GeraiExpress adalah aplikasi kasir untuk melayani sembilan ekspedisi dari satu meja. Pelanggan membayar tarif publik, toko Anda mendapat selisih diskon ongkir sampai 25%.</p>
</div>
<div class="h-scene">${SCENE}</div>
<form class="h-form" action="${e(app)}/daftar" method="get">
<label for="h-name">Coba tulis nama toko Anda</label>
<div class="h-field"><input id="h-name" name="nama" type="text" maxlength="80" placeholder="Contoh: Berkah Jaya" autocomplete="organization" autocapitalize="words" enterkeyhint="go"><button class="cta" type="submit">Daftarkan gerai ini</button></div>
<p class="h-url">Halaman gerai Anda: <b id="h-url">namatoko.geraimitra.com</b></p>
<p class="h-note">Rp 0 untuk mendaftar. Tanpa biaya waralaba, tanpa sewa mesin.</p>
</form>
</div>
<div class="h-days"><div class="wrap" role="group" aria-label="Satu hari di gerai">
${DAYS.map((d, i) => `<div class="hd"><button type="button" data-d="${d.key}" aria-pressed="${i === 0}"${` aria-describedby="hd-${d.key}"`}><b>${d.name}</b><span>${d.title}</span></button><p id="hd-${d.key}">${d.text}</p></div>`).join("\n")}
</div></div>
</section>`

/** Typing paints the sign (and lights its lamps); a part of the day changes the sky and who stands at the counter. */
export const HERO_SCRIPT = `<script>
(function(){
  var h=document.querySelector(".hero"),i=document.getElementById("h-name"),s=document.getElementById("h-sign"),a=document.getElementById("h-addr"),u=document.getElementById("h-url");
  if(!h||!i||!s||!a)return;
  var lamps=h.querySelectorAll(".lamp"),days=h.querySelectorAll("[data-d]");
  function paint(){
    var n=i.value.replace(/\\s+/g," ").trim(),t=n.length>34?n.slice(0,33).trim()+"\\u2026":n;
    var g=n.normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"").slice(0,30);
    s.textContent=t||"Nama Toko Anda";s.setAttribute("font-size",Math.min(34,Math.round(900/(t.length||14))));
    a.textContent=(g||"namatoko")+".geraimitra.com";if(u)u.textContent=a.textContent;
    h.classList.toggle("named",!!n);
    lamps.forEach(function(l,k){l.classList.toggle("on",k<n.length)});
  }
  i.addEventListener("input",paint);i.addEventListener("blur",function(){i.scrollLeft=0});paint();addEventListener("pageshow",paint);
  function people(){h.querySelectorAll("image[data-href]").forEach(function(m){m.setAttribute("href",m.getAttribute("data-href"));m.removeAttribute("data-href")})}
  days.forEach(function(b){b.addEventListener("click",function(){people();h.setAttribute("data-day",b.getAttribute("data-d"));days.forEach(function(x){x.setAttribute("aria-pressed",x===b?"true":"false")})})});
  // The customer and the courier are fetched after the page itself, so the first tap already finds them.
  if(document.readyState==="complete")setTimeout(people,800);else addEventListener("load",function(){setTimeout(people,800)});
})();
</script>`

export type Shop = { id: string; name: string; sign: string; color: string; goods: string }
const box = (x: number, y: number, w: number, h: number, c: string, r = 3) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`
export const SHOPS: Shop[] = [
  { id: "konter-pulsa", name: "Konter pulsa", sign: "PULSA", color: "#0b7fd0", goods: [40, 66, 92].map((x) => box(x, 92, 18, 34, "#1f2a44", 4) + box(x + 2, 95, 14, 26, "#bfe3ff", 2)).join("") + box(128, 96, 32, 30, "#ffd27a") + box(132, 102, 24, 4, "#fff") },
  { id: "fotokopi", name: "Fotokopi & ATK", sign: "FOTOKOPI", color: "#5b4bc4", goods: box(40, 84, 62, 44, "#dce2f7", 5) + box(46, 78, 50, 9, "#97a4c6", 2) + box(50, 100, 42, 6, "#fff") + box(116, 88, 10, 40, "#e5484d", 2) + box(128, 94, 10, 34, "#2f8f6b", 2) + box(140, 82, 10, 46, "#ffd27a", 2) + box(152, 90, 10, 38, BLUE, 2) },
  { id: "warung", name: "Warung & kelontong", sign: "WARUNG", color: "#2f8f6b", goods: [44, 70, 96].map((x, i) => `<circle cx="${x + 8}" cy="116" r="11" fill="${["#e5484d", "#f59e0b", "#2f8f6b"][i]}"/>`).join("") + [122, 136, 150].map((x) => box(x, 98, 10, 30, "#b7e4d0", 3) + box(x + 2, 92, 6, 8, "#2f8f6b", 1)).join("") + `<path d="M46 80v14M72 80v10M98 80v14" stroke="#e5484d" stroke-width="9" stroke-linecap="round"/>` },
  { id: "laundry", name: "Laundry & ruko jasa", sign: "LAUNDRY", color: "#0e8a94", goods: [42, 88].map((x) => box(x, 82, 40, 46, "#eef2fb", 5) + `<circle cx="${x + 20}" cy="108" r="13" fill="#97a4c6"/><circle cx="${x + 20}" cy="108" r="9" fill="#bfe3ff"/>`).join("") + box(136, 112, 30, 7, "#ffd27a") + box(136, 104, 30, 7, "#e5484d") + box(136, 120, 30, 8, BLUE) },
  { id: "koperasi", name: "Koperasi & BUMDes", sign: "KOPERASI", color: "#b45309", goods: [40, 78].map((x) => `<path d="M${x} 128v-26c0-8 6-10 6-16h20c0 6 6 8 6 16v26z" fill="#f1e3c8"/>` + box(x + 7, 106, 18, 12, "#b45309", 2)).join("") + parcel(120, 128, 44, 30) + parcel(126, 98, 30, 20) },
  { id: "toko-online", name: "Toko online & gudang", sign: "TOKO ONLINE", color: "#be3a5e", goods: parcel(38, 128, 44, 28) + parcel(44, 100, 32, 22) + parcel(90, 128, 36, 44) + box(134, 88, 34, 24, "#1f2a44", 3) + box(137, 91, 28, 17, "#bfe3ff", 1) + box(148, 112, 6, 8, "#97a4c6", 0) + box(140, 120, 22, 6, "#97a4c6", 2) },
]
/** A small shop front that also takes parcels: its own trade in the window, the blue parcel plate at the door. */
export const shopArt = (s: Shop) => `<svg viewBox="0 0 220 196" aria-hidden="true"><path d="M0 184h220v12H0z" fill="#ced7f1"/>
${box(18, 30, 172, 154, "#fff", 4)}<path d="M18 30h172v154H18z" fill="none" stroke="#c6cfe6" stroke-width="2"/>
${box(30, 72, 148, 60, "#fff0d4", 2)}${s.goods}${box(26, 128, 156, 8, "#e3c391", 2)}${box(30, 136, 148, 48, s.color, 0)}<path d="M30 136h148v5H30z" fill="#000" fill-opacity=".15"/>
${Array.from({ length: 8 }, (_, i) => `<path d="M${12 + i * 23} 44h23v18a11.500 9 0 0 1-23 0z" fill="${i % 2 ? "#fff" : s.color}" stroke="${s.color}" stroke-width="1"/>`).join("")}
${box(18, 14, 172, 32, "#1f2a44", 6)}<text x="104" y="36" text-anchor="middle" fill="#fff" font-size="17" font-weight="750" letter-spacing="1">${s.sign}</text>
<path d="M190 84h14" stroke="#5b6788" stroke-width="3"/>${box(184, 88, 34, 40, BLUE, 5)}<path d="M192 100h18v18h-18z" fill="#fff"/><path d="M199 100h4v7h-4z" fill="${BLUE}"/></svg>`

export const STREET_CSS = `
/* The gerai of the first screen (DEC-328): the sky, the counter and the people follow the chosen part of the day */
.hero{--h-ink:#012676;--h-text:#26375c;--ground:#b9c6e6;--hill:#c3d6f5;--sun:#ffd27a;position:relative;isolation:isolate;overflow:hidden;padding-top:var(--hdr-h);display:flex;flex-direction:column;background:var(--ground);color:var(--h-text)}
.hero[data-day=siang]{--ground:#b3c3e8;--hill:#a9caf5;--sun:#fff1b8}
.hero[data-day=sore]{--ground:#d9b9b4;--hill:#f2b49c;--sun:#ff8a5c;--h-text:#3a2b45}
.hero[data-day=malam]{--h-ink:#fff;--h-text:#dbe4ff;--ground:#101f63;--hill:#1a2c80;--sun:#f4e8c8}
.skies,.skies i{position:absolute;inset:0;z-index:-1}.skies i{opacity:0;transition:opacity .8s ease}
.s-pagi{background:linear-gradient(#cfe3ff,#fdf1de 78%)}.s-siang{background:linear-gradient(#b5d6ff,#e6f1ff 78%)}.s-sore{background:linear-gradient(#ffdcb8,#ffc9ac 78%)}.s-malam{background:linear-gradient(#0c1a55,#24399a 78%)}
[data-day=pagi] .s-pagi,[data-day=siang] .s-siang,[data-day=sore] .s-sore,[data-day=malam] .s-malam{opacity:1}
.h-copy h1{margin:0;color:var(--h-ink);font-size:clamp(2.125rem,1.2rem + 3.7vw,4rem);line-height:1.04;letter-spacing:-.02em;font-weight:800;text-wrap:balance;transition:color .8s}
.h-copy p{margin:14px 0 0;font-size:clamp(1rem,.93rem + .4vw,1.1875rem);line-height:1.5;max-width:50ch;font-weight:500;transition:color .8s}
.h-grid{display:grid;width:100%}
.h-copy{padding-top:18px;position:relative;z-index:1}
.h-scene{display:flex;justify-content:center;margin-top:8px}
.gerai{display:block;width:min(62vw,330px);height:auto;overflow:visible}
.ground,.hill,.sun{transition:fill .8s ease,transform 1s var(--ease)}.ground{fill:var(--ground)}.hill{fill:var(--hill)}.sun{fill:var(--sun);transform:translate(-48px,150px)}
[data-day=siang] .sun{transform:translate(690px,40px)}[data-day=sore] .sun{transform:translate(706px,360px)}[data-day=malam] .sun{transform:translate(690px,70px) scale(.8)}
.stars{opacity:0;transition:opacity .8s}[data-day=malam] .stars{opacity:.9}
.shut{transform:translateY(-410px);transition:transform .9s var(--ease);animation:h-open 1.2s .15s var(--ease) backwards}[data-day=malam] .shut{transform:translateY(-120px)}
.owner{transition:opacity .5s}[data-day=malam] .owner{opacity:0}
@keyframes h-open{from{transform:translateY(-70px)}}
.plate rect{fill:#15803d;transition:fill .4s}.plate text{fill:#fff;font-size:20px;font-weight:700;letter-spacing:1.5px;text-anchor:middle}.p-off{display:none}
[data-day=malam] .plate rect{fill:#475569}[data-day=malam] .p-on{display:none}[data-day=malam] .p-off{display:inline}
.sign{fill:#fff;font-weight:750;letter-spacing:-.5px;text-anchor:middle}.addr{fill:#fff;fill-opacity:.88;font:500 16px var(--mono);text-anchor:middle}
.lamp{fill:#4a62b0;transition:fill .25s}.lamp.on,[data-day=malam] .lamp{fill:#ffd27a}
.at{opacity:0;visibility:hidden;transform:translateX(60px);transition:opacity .5s ease,transform .8s var(--ease),visibility 0s .5s}
.at.pagi,.at.walk{transform:translateX(-60px)}.at.van{transform:translateX(360px)}.at.label{transform:translateY(70px)}.at.malam{transform:none}
[data-day=pagi] .at.pagi,[data-day=siang] .at.siang,[data-day=sore] .at.sore,[data-day=malam] .at.malam{opacity:1;visibility:visible;transform:none;transition-delay:0s}
.h-form{position:relative;z-index:1;padding:10px 0 6px}
.h-form label{display:block;margin:0 0 6px;font-weight:700;color:var(--h-ink);font-size:1rem}
.h-field{display:grid;gap:8px}
.h-field input{width:100%;min-width:0;min-height:54px;padding:0 18px;border:2px solid var(--navy);border-radius:14px;background:#fff;color:var(--ink);font:600 1.125rem/1.2 inherit;font-family:inherit}
.h-field input::placeholder{color:#64748B;font-weight:500;opacity:1}
.h-field input:focus{outline:3px solid #60A5FA;outline-offset:2px}
.h-field .cta{min-height:54px;border-radius:14px;font-size:1.0625rem}
.h-note{margin:8px 0 0;font-size:.9375rem;font-weight:500}
.h-url{display:none;margin:8px 0 0;font-size:.9375rem;font-weight:500;overflow-wrap:anywhere}.h-url b{font-family:var(--mono);font-weight:600;color:var(--h-ink)}.hero.named .h-url{display:block}.hero.named .h-note{display:none}
.h-days{position:relative;z-index:1;background:var(--ground);transition:background-color .8s}
.h-days .wrap{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0 6px;padding-top:12px;padding-bottom:22px}
.hd{display:contents}
.hd button{min-height:46px;padding:0 4px;border:0;border-radius:12px;background:rgba(255,255,255,.5);color:#0F172A;font:inherit;font-size:1rem;cursor:pointer;transition:background-color .2s,color .2s}
.hd button b{font-weight:700}.hd button span{display:none}
.hd button:hover{background:rgba(255,255,255,.75)}.hd button:active{background:#fff}.hd button[aria-pressed=true]{background:#fff;color:var(--action)}
[data-day=malam] .hd button[aria-pressed=false]{background:rgba(255,255,255,.14);color:#fff}[data-day=malam] .hd button[aria-pressed=false]:hover{background:rgba(255,255,255,.24)}
.hd p{order:1;grid-column:1/-1;display:none;margin:10px 0 0;font-size:1rem;line-height:1.5;color:var(--h-text);min-height:3em}
.hd button[aria-pressed=true]+p{display:block}
@media(min-width:560px) and (max-width:959px){.h-field{grid-template-columns:minmax(0,1fr) auto}}
@media(min-width:960px){
.hero{min-height:max(640px,min(100svh,900px))}
.h-grid{flex:1;min-height:0;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:minmax(20px,1fr) auto auto minmax(28px,1.15fr);column-gap:40px}
.h-copy{grid-area:2/1;padding:0}.h-form{grid-area:3/1;padding:26px 0 0}
.h-scene{grid-area:1/2/5/3;position:relative;margin:0}
.gerai{position:absolute;inset:14px 0 0;width:100%;height:calc(100% - 14px)}
.h-field{grid-template-columns:minmax(0,1fr) auto;gap:6px;padding:6px;border:2px solid var(--navy);border-radius:18px;background:#fff;max-width:560px}
.h-field input{border:0;min-height:52px;padding:0 14px}.h-field input:focus{outline:0}.h-field:focus-within{outline:3px solid #60A5FA;outline-offset:2px}
.h-field .cta{min-height:52px}
.h-days .wrap{gap:0 14px;padding-top:4px;padding-bottom:24px}
.hd{display:grid;align-content:start;position:relative;border-radius:16px;background:rgba(255,255,255,.42);transition:background-color .2s}
.hd:hover{background:rgba(255,255,255,.66)}.hd:has([aria-pressed=true]){background:#fff}
[data-day=malam] .hd{background:rgba(255,255,255,.1)}[data-day=malam] .hd:hover{background:rgba(255,255,255,.18)}[data-day=malam] .hd:has([aria-pressed=true]){background:#fff}
.hd button,.hd button:hover,.hd button:active,.hd button[aria-pressed=true],[data-day=malam] .hd button[aria-pressed=false],[data-day=malam] .hd button[aria-pressed=false]:hover{display:flex;align-items:baseline;gap:10px;padding:12px 16px 2px;min-height:0;background:none;text-align:left}
.hd button::after{content:"";position:absolute;inset:0;border-radius:16px}
.hd button:focus-visible{outline:0}.hd button:focus-visible::after{outline:3px solid #60A5FA;outline-offset:2px}
.hd button b{color:inherit}.hd button span{display:inline;font-weight:600;font-size:.9375rem}
.hd p{display:block;order:0;min-height:0;margin:0;padding:0 16px 14px;font-size:.9375rem;line-height:1.42}
.hd:has([aria-pressed=true]) p{color:#334155}
}
@media(min-width:960px) and (max-width:1139px){.h-field{grid-template-columns:1fr}}
/* The street of shops */
.street{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 12px}
@media(min-width:700px){.street{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(min-width:1040px){.street{grid-template-columns:repeat(6,minmax(0,1fr));gap:0}}
.street a{display:grid;gap:8px;color:var(--ink);text-decoration:none;text-align:center;font-weight:650;font-size:1rem;line-height:1.3}
.street svg{display:block;width:100%;height:auto;transition:transform .3s var(--ease);transform-origin:50% 100%}
.street a:hover{color:var(--action)}.street a:hover svg{transform:scale(1.04)}.street a:active{color:var(--action-h)}
.shop-stage{display:grid;place-items:end center;padding:24px 24px 0;overflow:hidden}.shop-stage svg{display:block;width:min(100%,420px);height:auto}
`
