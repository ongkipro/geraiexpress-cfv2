// The street (DEC-328, DEC-334; interactive parcel day 2026-12-28): one gerai drawn in SVG that the visitor names and
// operates from morning to night, and the small shops beside it. Same shapes and palette as the sign-in scene
// (`apps/web-app/src/components/auth/auth-art.tsx`). No canvas, no library: complete before any script runs, and all
// motion uses transform/opacity/stroke-dashoffset only.
import { escapeHtml as e } from "../http/pages"

const NAVY = "#012676"
const BLUE = "#2e47ba"
const SKY = "#00a6ff"
const CARTON = "#e9b872"

export const STREET_ASSETS = ["/pemilik-gerai.webp", "/pelanggan-gerai.webp", "/kurir-gerai.webp"]

const parcel = (x: number, y: number, w: number, h: number) =>
  `<rect x="${x}" y="${y - h}" width="${w}" height="${h}" rx="3" fill="${CARTON}"/><rect x="${x + w / 2 - 5}" y="${y - h}" width="10" height="${Math.min(18, Math.round(h * 0.45))}" fill="#f6dcb0"/>`

const stripes = Array.from(
  { length: 10 },
  (_, i) => `<path d="M${30 + i * 58} 108h58v44a29 22 0 0 1-58 0z" fill="${i % 2 ? "#fff" : BLUE}"/>`,
).join("")

const lamps = Array.from(
  { length: 9 },
  (_, i) =>
    `<g class="lamp" style="--k:${i}"><circle class="lamp-halo" cx="${72 + i * 62}" cy="22" r="14"/><circle class="lamp-core" cx="${72 + i * 62}" cy="22" r="7"/></g>`,
).join("")

const DAY_ICON: Record<Day["key"], string> = {
  pagi: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v8"/><path d="m4.93 10.93 1.41 1.41"/><path d="M2 18h2"/><path d="M20 18h2"/><path d="m19.07 10.93-1.41 1.41"/><path d="M22 22H2"/><path d="M16 18a4 4 0 0 0-8 0"/></svg>',
  siang: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
  sore: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 10V2"/><path d="m4.93 10.93 1.41 1.41"/><path d="M2 18h2"/><path d="M20 18h2"/><path d="m19.07 10.93-1.41 1.41"/><path d="M22 22H2"/><path d="M16 18a4 4 0 0 0-8 0"/><path d="m8 6 4 4 4-4"/></svg>',
  malam: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
}

type Day = { key: "pagi" | "siang" | "sore" | "malam"; name: string; title: string; text: string; act: string }
export const DAYS: Day[] = [
  {
    key: "pagi",
    name: "Pagi",
    title: "Loket dibuka",
    text: "Loket siap di HP atau laptop yang sudah ada.",
    act: `<button type="button" id="h-open-btn" class="ha-btn ha-pri" aria-pressed="false">Buka loket</button><span id="h-pagi-st" class="ha-st"></span><button type="button" class="ha-go" data-go="siang">Ke Siang →</button>`,
  },
  {
    key: "siang",
    name: "Siang",
    title: "Paket diterima",
    text: "Pilih kurir contoh (Tebet 1 kg). Struk pelanggan memakai tarif publik.",
    act: `<span class="ha-grp" role="group" aria-label="Pilih kurir contoh"><button type="button" class="ha-btn" data-h-k="lion" aria-pressed="false">Lion Parcel · Rp 11.000</button><button type="button" class="ha-btn" data-h-k="jne" aria-pressed="false">JNE · Rp 12.000</button><button type="button" class="ha-btn" data-h-k="sicepat" aria-pressed="false">SiCepat · Rp 13.000</button></span><span id="h-siang-st" class="ha-st"></span><button type="button" class="ha-go" data-go="sore">Ke Sore →</button>`,
  },
  {
    key: "sore",
    name: "Sore",
    title: "Kurir menjemput",
    text: "Pindai paket per kurir sebelum Surat Jalan ditandatangani.",
    act: `<span class="ha-grp" role="group" aria-label="Pindai resi pickup"><button type="button" id="h-scan-ok" class="ha-btn">Pindai INV 8K4M · JNE</button><button type="button" id="h-scan-bad" class="ha-btn">Pindai INV 3T9B · SPX</button></span><span id="h-sore-st" class="ha-st"></span><button type="button" class="ha-go" data-go="malam">Ke Malam →</button>`,
  },
  {
    key: "malam",
    name: "Malam",
    title: "Kas dicocokkan",
    text: "Cocokkan kas loket dengan mutasi akun Mengantar; dana dipegang Mengantar.",
    act: `<span class="ha-grp" role="group" aria-label="Cocokkan baris kas"><button type="button" id="h-match-ok" class="ha-btn">Cocokkan INV 8K4M</button><button type="button" id="h-match-miss" class="ha-btn">Cocokkan INV 9P2L (COD)</button></span><span id="h-malam-st" class="ha-st"></span>`,
  },
]

const PRESETS = ["Berkah Jaya", "Melati ATK", "Warung Maju"]

const SCENE = `<svg class="gerai" viewBox="0 -20 640 708" aria-hidden="true">
<defs>
<clipPath id="h-door"><path d="M72 136h496v410H72z"/></clipPath>
<clipPath id="h-sign-clip"><rect x="48" y="34" width="544" height="68" rx="10"/></clipPath>
<clipPath id="h-slot-clip"><rect x="88" y="392" width="74" height="114"/></clipPath>
<linearGradient id="h-spill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd27a" stop-opacity=".42"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></linearGradient>
<linearGradient id="h-sheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>
<g class="sun"><circle class="sun-halo2" r="88"/><circle class="sun-halo1" r="64"/><circle class="sun-core" r="42"/></g>
<g class="clouds">
<g class="cloud c1" transform="translate(10 10)"><path d="M0 24a18 18 0 0 1 17-18 24 24 0 0 1 45-4 16 16 0 0 1 20 14h6a12 12 0 0 1 0 24H14a14 14 0 0 1-14-16z"/></g>
<g class="cloud c2" transform="translate(510 14)"><path d="M0 20a14 14 0 0 1 14-14 20 20 0 0 1 38-3 14 14 0 0 1 16 12h4a10 10 0 0 1 0 20H12a12 12 0 0 1-12-15z"/></g>
</g>
<g class="stars" fill="#fff">
<circle cx="-36" cy="58" r="2.5"/><circle cx="-18" cy="212" r="2"/><circle cx="708" cy="296" r="2"/><circle cx="662" cy="18" r="2.8"/><circle cx="688" cy="166" r="2"/><circle cx="754" cy="86" r="2.6"/><circle cx="-110" cy="138" r="2.2"/><circle cx="56" cy="-6" r="1.8"/><circle cx="584" cy="-10" r="2.2"/><circle cx="728" cy="222" r="1.7"/>
</g>
<path class="hill-far" d="M-2400 628v-112h1480v-48h160v48h120v-74h180v74h110v-38h160v-78h110v116h90v-148h160v76h500V388h140v92h110v-58h150v118h100v-62h1960v150z"/>
<path class="hill" d="M-2400 628v-74h1500v-34h120v34h90v-58h130v58h110v-26h150v-60h84v86h70v-120h130v60h560V420h110v70h90v-44h120v94h90v-40h2000v128z"/>
<path class="ground" d="M-2400 628h5200v900h-5200z"/>
<ellipse cx="320" cy="634" rx="306" ry="18" fill="${NAVY}" fill-opacity=".13"/>
<rect x="40" y="96" width="560" height="532" rx="4" fill="#fff"/>
<rect x="592" y="96" width="8" height="532" fill="#e6ecf8"/>
<rect x="72" y="140" width="496" height="420" fill="#fff0d4"/>
<path d="M72 300h496v9H72zM72 420h496v9H72z" fill="#e3c391"/>
${parcel(88, 300, 52, 40)}${parcel(146, 300, 36, 58)}${parcel(92, 420, 74, 52)}${parcel(448, 300, 44, 52)}${parcel(498, 300, 58, 36)}${parcel(476, 420, 70, 62)}
<image class="owner" href="/pemilik-gerai.webp" x="168" y="180" width="304" height="396"/>
<g clip-path="url(#h-slot-clip)"><g class="at siang label"><path d="M100 424h50v80h-50z" fill="#fff" stroke="#dbe3f4" stroke-width="1.5"/><path d="M107 434h36M107 441h24" stroke="${NAVY}" stroke-width="3" stroke-linecap="round"/><path d="M108 450v21M113 450v21M117 450v21M124 450v21M128 450v21M135 450v21M141 450v21" stroke="#0f172a" stroke-width="2.5"/><text id="h-lbl-kurir" x="125" y="486" text-anchor="middle" font-size="11" font-weight="750" fill="${NAVY}">JNE</text><text x="125" y="497" text-anchor="middle" font-size="7.5" font-weight="650" fill="#475569">INV 8K4M</text></g></g>
<rect x="88" y="502" width="74" height="46" rx="8" fill="${NAVY}"/><rect x="96" y="508" width="58" height="5" rx="2.5" fill="#fff" fill-opacity=".4"/><circle class="led" cx="150" cy="534" r="4" fill="${SKY}"/>
<rect x="484" y="518" width="70" height="8" rx="4" fill="#8b97b8"/><path d="M494 526h50l6 22h-62z" fill="#dce2f7"/><rect x="502" y="529" width="34" height="14" rx="3" fill="${NAVY}"/>
<rect class="scale-bar" x="507" y="534" width="24" height="4" rx="2" fill="#94a3b8"/>
<rect x="52" y="546" width="536" height="16" rx="4" fill="#fff"/><rect x="64" y="562" width="512" height="66" fill="${BLUE}"/><rect x="64" y="562" width="512" height="6" fill="${NAVY}" fill-opacity=".35"/>
<path class="spill" d="M72 628h496l56 58H16z" fill="url(#h-spill)"/>
<g clip-path="url(#h-door)"><g class="shut"><rect x="72" y="136" width="496" height="410" fill="#dfe5f3"/><path d="${Array.from({ length: 19 }, (_, i) => `M72 ${156 + i * 20}h496`).join("")}" stroke="#b9c3dd" stroke-width="2.5"/><rect x="72" y="530" width="496" height="16" fill="#97a4c6"/><rect x="288" y="534" width="64" height="7" rx="3.5" fill="${NAVY}"/></g></g>
<g class="plate"><path d="M476 160v26M544 160v26" stroke="#5b6788" stroke-width="2.5"/><rect x="456" y="184" width="108" height="40" rx="9"/><text class="p-on" x="510" y="211">BUKA</text><text x="510" y="211" class="p-off">TUTUP</text></g>
<g class="at malam recon"><rect x="148" y="192" width="300" height="140" rx="14" fill="#fff" stroke="#dbe3f4" stroke-width="2"/><g font-size="18" fill="#0f172a" font-weight="650"><text id="h-rk1-t" x="170" y="232">INV 8K4M · JNE</text><text x="170" y="268">INV 9P2L · COD</text></g><path d="M170 286h256" stroke="#c6cfe6" stroke-width="2" stroke-dasharray="5 5"/><text id="h-rk-sum" x="170" y="314" font-size="17" font-weight="750" fill="#9a5b00">1 cocok · 1 ditandai</text><circle class="rk1-d" cx="410" cy="226" r="6" fill="#cbd5e1"/><path class="rk rk1" d="m399 226 7 7 14-14" fill="none" stroke="#15803d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle class="rk2-d" cx="410" cy="262" r="6" fill="#cbd5e1"/><g class="rk2-w"><circle cx="410" cy="262" r="12" fill="#fff4e0" stroke="#9a5b00" stroke-width="2"/><text x="410" y="267" text-anchor="middle" font-size="15" font-weight="800" fill="#9a5b00">!</text></g></g>
<rect x="36" y="148" width="568" height="8" rx="3" fill="${NAVY}" fill-opacity=".08"/>
${stripes}<path d="M30 108h580v7H30z" fill="${NAVY}" fill-opacity=".28"/>
<rect x="40" y="26" width="560" height="84" rx="16" fill="${NAVY}"/><rect x="48" y="34" width="544" height="68" rx="10" fill="none" stroke="#fff" stroke-opacity=".26" stroke-width="2"/>
<g clip-path="url(#h-sign-clip)"><rect class="sign-sheen" x="-160" y="26" width="120" height="84" fill="url(#h-sheen)"/></g>
${lamps}
<text id="h-sign" class="sign" x="320" y="72" font-size="34">Nama Toko Anda</text><text id="h-addr" class="addr" x="320" y="96">namatoko.geraimitra.com</text>
<g class="at pagi board"><ellipse cx="38" cy="676" rx="76" ry="8" fill="${NAVY}" fill-opacity=".14"/><path d="M-36 676 -18 540h112l18 136h-14l-4-30H-18l-4 30z" fill="#8a5a2b"/><path d="M-22 640-10 552H86l12 88z" fill="#1f2a44"/><g fill="#fff" font-size="23" font-weight="700" text-anchor="middle"><text x="38" y="580">Kirim</text><text x="38" y="605">paket</text><text x="38" y="630">di sini</text></g></g>
<g class="at siang person"><image data-href="/pelanggan-gerai.webp" x="452" y="222" width="226" height="462" preserveAspectRatio="xMidYMax meet"/></g>
<g class="at sore van"><ellipse cx="526" cy="675" rx="124" ry="8" fill="${NAVY}" fill-opacity=".16"/><path d="M412 574a12 12 0 0 1 12-12h134v92H412z" fill="${SKY}"/><path d="M558 586h48c6 0 11 3 14 8l20 30c2 3 3 6 3 10v20h-85z" fill="#0b7fd0"/><path d="M570 596h34c3 0 5 1 7 4l14 22h-55z" fill="#dff1ff"/>${parcel(450, 630, 56, 42)}<path d="M412 646h231v8H412z" fill="${NAVY}"/><g class="wheel w1"><circle cx="452" cy="656" r="21" fill="#0f1b3d"/><circle cx="452" cy="656" r="9" fill="#c6cfe6"/><path d="M452 647v18M443 656h18" stroke="#0f1b3d" stroke-width="2.5"/></g><g class="wheel w2"><circle cx="600" cy="656" r="21" fill="#0f1b3d"/><circle cx="600" cy="656" r="9" fill="#c6cfe6"/><path d="M600 647v18M591 656h18" stroke="#0f1b3d" stroke-width="2.5"/></g></g>
<g class="at sore walk"><image data-href="/kurir-gerai.webp" x="-52" y="222" width="230" height="462" preserveAspectRatio="xMidYMax meet"/></g>
<g class="at sore sb sb-ok"><rect x="424" y="504" width="166" height="36" rx="10" fill="#15803d"/><text x="507" y="527">✓ Surat Jalan</text></g>
<g class="at sore sb sb-bad"><rect x="44" y="160" width="154" height="36" rx="10" fill="#b91c1c"/><text x="121" y="183">✕ Kurir lain</text></g>
</svg>`

export const renderHero = (app: string) => `<section class="hero" data-day="pagi" data-open="1" aria-labelledby="h-title">
<div class="skies" aria-hidden="true"><i class="s-pagi"></i><i class="s-siang"></i><i class="s-sore"></i><i class="s-malam"></i></div>
<div class="h-dots" aria-hidden="true"></div>
<div class="wrap h-grid">
<div class="h-copy">
<p class="h-kicker"><span class="h-kdot" aria-hidden="true"></span>Aplikasi kasir multi-ekspedisi · 9 kurir mitra</p>
<h1 id="h-title">Buka agen kirim paket di toko Anda</h1>
<p>Layani sembilan ekspedisi dari satu meja kasir. Pelanggan membayar tarif publik, toko Anda mendapat selisih diskon ongkir sampai 25%.</p>
</div>
<div class="h-scene">${SCENE}</div>
<form class="h-form" action="${e(app)}/daftar" method="get">
<label for="h-name">Coba tulis nama toko Anda</label>
<div class="h-field"><input id="h-name" name="nama" type="text" maxlength="80" placeholder="Contoh: Berkah Jaya" autocomplete="organization" autocapitalize="words" enterkeyhint="go"><button class="cta" type="submit">Daftarkan gerai ini</button></div>
<p class="h-url">Halaman gerai Anda: <b id="h-url">namatoko.geraimitra.com</b></p>
<p class="h-note">Rp 0 untuk mendaftar. Tanpa biaya waralaba, tanpa sewa mesin.</p>
<div class="h-presets" aria-label="Contoh cepat nama toko"><span>Contoh:</span>${PRESETS.map((p) => `<button type="button" data-preset="${e(p)}">${e(p)}</button>`).join("")}</div>
</form>
</div>
<div class="h-days"><div class="wrap" role="group" aria-label="Satu hari di gerai">
${DAYS.map((d, i) => `<div class="hd"><button type="button" data-d="${d.key}" aria-pressed="${i === 0}" aria-describedby="hd-${d.key}">${DAY_ICON[d.key]}<b>${d.name}</b><span>${d.title}</span><i class="hd-tick" aria-hidden="true">✓</i></button><div class="hd-body"><p id="hd-${d.key}">${d.text}</p><div class="hd-act">${d.act}</div></div></div>`).join("\n")}
</div></div>
<p id="h-live" class="sr" aria-live="polite" aria-atomic="true"></p>
</section>`

/** Typing paints the sign and syncs #e-host; day steps run one parcel (INV 8K4M) through open -> label -> pickup -> recon. */
export const HERO_SCRIPT = `<script>
(function(){
  var h=document.querySelector(".hero"),i=document.getElementById("h-name"),s=document.getElementById("h-sign"),a=document.getElementById("h-addr"),u=document.getElementById("h-url"),eh=document.getElementById("e-host"),live=document.getElementById("h-live");
  if(!h||!i||!s||!a)return;
  // Below 960 px the steps sit under the picture (CSS); the node moves too, so Tab follows what is seen.
  var hd=h.querySelector(".h-days"),nw=matchMedia("(max-width:959px)"),put=function(){nw.matches?i.form.before(hd):i.form.parentNode.after(hd)};
  put();nw.addEventListener("change",put);
  var lamps=h.querySelectorAll(".lamp"),days=[].slice.call(h.querySelectorAll("[data-d]")),presets=h.querySelectorAll("[data-preset]");
  var C={lion:{n:"Lion Parcel",k:"LION",p:"Rp 11.000"},jne:{n:"JNE",k:"JNE",p:"Rp 12.000"},sicepat:{n:"SiCepat",k:"SICEPAT",p:"Rp 13.000"}};
  var cur="jne",wasNamed=false,rm=matchMedia("(prefers-reduced-motion: reduce)").matches;
  var openBtn=document.getElementById("h-open-btn"),pagiSt=document.getElementById("h-pagi-st"),siangSt=document.getElementById("h-siang-st"),soreSt=document.getElementById("h-sore-st"),malamSt=document.getElementById("h-malam-st");
  var scanOk=document.getElementById("h-scan-ok"),scanBad=document.getElementById("h-scan-bad"),mOk=document.getElementById("h-match-ok"),mMiss=document.getElementById("h-match-miss");
  var lblK=document.getElementById("h-lbl-kurir"),rk1=document.getElementById("h-rk1-t"),rkSum=document.getElementById("h-rk-sum"),shut=h.querySelector(".shut");
  var kBtns=[].slice.call(h.querySelectorAll("[data-h-k]"));
  var st={open:rm,printed:false,sOk:false,sBad:false,mOk:false,mMiss:false};
  function say(t){if(live)live.textContent=t}
  function note(el,t,cls){if(!el)return;el.textContent=t;el.className="ha-st"+(cls?" "+cls:"")}
  function done(k){var b=h.querySelector('[data-d="'+k+'"]');if(b)b.setAttribute("data-done","1")}
  function paint(){
    var n=i.value.replace(/\\s+/g," ").trim(),t=n.length>34?n.slice(0,33).trim()+"\\u2026":n;
    var g=n.normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"").slice(0,30);
    s.textContent=t||"Nama Toko Anda";s.setAttribute("font-size",Math.min(34,Math.round(900/(t.length||14))));
    a.textContent=(g||"namatoko")+".geraimitra.com";if(u)u.textContent=a.textContent;if(eh)eh.textContent=a.textContent;
    var isNamed=!!n;
    h.classList.toggle("named",isNamed);
    if(isNamed&&!wasNamed){h.classList.remove("sheen-go");void h.offsetWidth;h.classList.add("sheen-go")}
    wasNamed=isNamed;
    lamps.forEach(function(l,k){l.classList.toggle("on",k<n.length)});
    presets.forEach(function(b){b.setAttribute("aria-pressed",n.toLowerCase()===(b.getAttribute("data-preset")||"").toLowerCase()?"true":"false")});
  }
  function setOpen(o,quiet){
    st.open=o;h.setAttribute("data-open",o?"1":"0");
    if(openBtn){openBtn.textContent=o?"Tutup loket":"Buka loket";openBtn.setAttribute("aria-pressed",o?"true":"false")}
    if(o){done("pagi");note(pagiSt,"✓ Loket buka — siap terima paket.","ok");if(!quiet)say("Loket dibuka dan siap menerima paket.")}
    else{note(pagiSt,"Pintu tertutup — tekan Buka loket.");if(!quiet)say("Loket ditutup.")}
  }
  function updateRecon(){
    var t=st.mOk&&st.mMiss?"1 cocok · 1 ditandai":st.mOk?"1 cocok · 1 belum":st.mMiss?"0 cocok · 1 ditandai":"Menunggu pencocokan";
    if(rkSum){rkSum.textContent=t;rkSum.setAttribute("fill",st.mMiss?"#9a5b00":st.mOk?"#15803d":"#475569")}
  }
  function pickCourier(code,fromEst){
    if(!C[code])return;cur=code;st.printed=true;st.sOk=false;st.sBad=false;
    h.setAttribute("data-printed","1");h.removeAttribute("data-sore-ok");h.removeAttribute("data-sore-bad");
    var c=C[code];
    if(lblK)lblK.textContent=c.k;
    if(scanOk)scanOk.textContent="Pindai INV 8K4M · "+c.n;
    if(rk1)rk1.textContent="INV 8K4M · "+c.n;
    kBtns.forEach(function(b){b.setAttribute("aria-pressed",b.getAttribute("data-h-k")===code?"true":"false")});
    done("siang");note(siangSt,"✓ Label INV 8K4M · "+c.n+" ("+c.p+") tercetak.","ok");
    note(soreSt,"");
    if(!fromEst){say("Label INV 8K4M untuk "+c.n+" tercetak, tarif contoh "+c.p+".");document.dispatchEvent(new CustomEvent("gx:parcel",{detail:{src:"hero",courier:code}}))}
  }
  function people(){h.querySelectorAll("image[data-href]").forEach(function(m){m.setAttribute("href",m.getAttribute("data-href"));m.removeAttribute("data-href")})}
  function setDay(b,focus){people();h.setAttribute("data-day",b.getAttribute("data-d"));days.forEach(function(x){x.setAttribute("aria-pressed",x===b?"true":"false")});if(focus)b.focus()}
  i.addEventListener("input",paint);i.addEventListener("blur",function(){i.scrollLeft=0});paint();addEventListener("pageshow",paint);
  presets.forEach(function(b){b.addEventListener("click",function(){i.value=b.getAttribute("data-preset")||"";paint();i.focus()})});
  if(openBtn)openBtn.addEventListener("click",function(){setOpen(!st.open,false)});
  if(shut)shut.addEventListener("click",function(){if(h.getAttribute("data-day")==="pagi")setOpen(!st.open,false)});
  kBtns.forEach(function(b){b.addEventListener("click",function(){pickCourier(b.getAttribute("data-h-k"),false)})});
  if(scanOk)scanOk.addEventListener("click",function(){st.sOk=true;h.setAttribute("data-sore-ok","1");done("sore");var m="✓ INV 8K4M masuk Surat Jalan "+C[cur].n+".";note(soreSt,m,"ok");say(m)});
  if(scanBad)scanBad.addEventListener("click",function(){st.sBad=true;h.setAttribute("data-sore-bad","1");done("sore");var m="✕ INV 3T9B (SPX) ditolak — milik kurir lain.";note(soreSt,m,"err");say(m)});
  if(mOk)mOk.addEventListener("click",function(){st.mOk=true;h.setAttribute("data-m-ok","1");done("malam");updateRecon();var m="✓ INV 8K4M cocok 1:1 dengan mutasi Mengantar.";note(malamSt,m,"ok");say(m)});
  if(mMiss)mMiss.addEventListener("click",function(){st.mMiss=true;h.setAttribute("data-m-miss","1");done("malam");updateRecon();var m="! INV 9P2L belum cocok — menunggu mutasi Mengantar.";note(malamSt,m,"warn");say(m)});
  h.querySelectorAll("[data-go]").forEach(function(b){b.addEventListener("click",function(){var t=h.querySelector('[data-d="'+b.getAttribute("data-go")+'"]');if(t)setDay(t,true)})});
  document.addEventListener("gx:parcel",function(ev){if(ev.detail&&ev.detail.src==="est"&&C[ev.detail.courier])pickCourier(ev.detail.courier,true)});
  days.forEach(function(b,idx){
    b.addEventListener("click",function(){setDay(b,false)});
    b.addEventListener("keydown",function(e){
      var next=-1;
      if(e.key==="ArrowRight")next=(idx+1)%days.length;
      else if(e.key==="ArrowLeft")next=(idx-1+days.length)%days.length;
      else if(e.key==="Home")next=0;
      else if(e.key==="End")next=days.length-1;
      if(next>=0){e.preventDefault();setDay(days[next],true)}
    });
  });
  setOpen(rm,true);updateRecon();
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
${Array.from({ length: 8 }, (_, i) => `<path d="M${12 + i * 23} 44h23v18a11.5 9 0 0 1-23 0z" fill="${i % 2 ? "#fff" : s.color}" stroke="${s.color}" stroke-width="1"/>`).join("")}
${box(18, 14, 172, 32, "#1f2a44", 6)}<text x="104" y="36" text-anchor="middle" fill="#fff" font-size="17" font-weight="750" letter-spacing="1">${s.sign}</text>
<path d="M190 84h14" stroke="#5b6788" stroke-width="3"/>${box(184, 88, 34, 40, BLUE, 5)}<path d="M192 100h18v18h-18z" fill="#fff"/><path d="M199 100h4v7h-4z" fill="${BLUE}"/></svg>`

export const STREET_CSS = `.hero{--h-ink:#012676;--h-text:#26375c;--ground:#b9c6e6;--hill:#c3d6f5;--hill-far:#d5e2f9;--sun:#ffd27a;--sun-h:#fff0bf;--cloud:#fff;--cloud-o:.72;--dock-bg:rgba(255,255,255,.64);--dock-hv:rgba(255,255,255,.88);--dock-tx:#0f172a;--dock-bd:rgba(1,38,118,.1);position:relative;isolation:isolate;overflow:hidden;padding-top:var(--hdr-h);display:flex;flex-direction:column;background:var(--ground);color:var(--h-text)}
.hero[data-day=siang]{--ground:#b3c3e8;--hill:#a9caf5;--hill-far:#c4dbf9;--sun:#fff1b8;--sun-h:#ffffff;--cloud-o:.85}
.hero[data-day=sore]{--ground:#d9b9b4;--hill:#f2b49c;--hill-far:#f6cbba;--sun:#ff8a5c;--sun-h:#ffc99e;--h-text:#3a2b45;--cloud:#ffe7d6;--cloud-o:.68;--dock-bd:rgba(58,43,69,.12)}
.hero[data-day=malam]{--h-ink:#fff;--h-text:#dbe4ff;--ground:#101f63;--hill:#1a2c80;--hill-far:#13236b;--sun:#f4e8c8;--sun-h:#b7c9ff;--cloud-o:0;--dock-bg:rgba(255,255,255,.14);--dock-hv:rgba(255,255,255,.24);--dock-tx:#fff;--dock-bd:rgba(255,255,255,.16)}
.skies,.skies i,.h-dots{position:absolute;inset:0;z-index:-1;pointer-events:none}.skies i{opacity:0;transition:opacity .7s ease}
.s-pagi{background:linear-gradient(180deg,#c5ddff 0%,#e5efff 52%,#fdf1de 86%)}.s-siang{background:linear-gradient(180deg,#9ec9ff 0%,#d7ecff 56%,#eef6ff 86%)}.s-sore{background:linear-gradient(180deg,#ffce9e 0%,#ffbfa1 54%,#f29ca8 86%)}.s-malam{background:linear-gradient(180deg,#08123d 0%,#142670 55%,#24399a 86%)}
[data-day=pagi] .s-pagi,[data-day=siang] .s-siang,[data-day=sore] .s-sore,[data-day=malam] .s-malam{opacity:1}
.h-dots{background-image:radial-gradient(rgba(1,38,118,.08) 1px,transparent 1.3px);background-size:22px 22px;-webkit-mask-image:radial-gradient(ellipse 68% 64% at 32% 28%,#000 0%,transparent 76%);mask-image:radial-gradient(ellipse 68% 64% at 32% 28%,#000 0%,transparent 76%);transition:opacity .7s}
[data-day=malam] .h-dots{opacity:.25}
.h-grid{display:grid;width:100%;grid-template-columns:minmax(0,1fr)}
.h-copy{padding-top:8px;position:relative;z-index:1}
.h-kicker{display:inline-flex;align-items:center;gap:7px;margin:0 0 4px;font-size:.8125rem;font-weight:650;color:var(--h-ink);transition:color .7s}
.h-kdot{width:7px;height:7px;border-radius:999px;background:var(--action);flex-shrink:0}
[data-day=malam] .h-kdot{background:#60a5fa}
.h-copy h1{margin:0;color:var(--h-ink);font-size:clamp(1.75rem,1.05rem + 3.4vw,3.6rem);line-height:1.05;letter-spacing:-.025em;font-weight:800;text-wrap:balance;transition:color .7s}
.h-copy>p:not(.h-kicker){margin:6px 0 0;font-size:clamp(.9375rem,.9rem + .3vw,1.1rem);line-height:1.42;max-width:48ch;font-weight:500;transition:color .7s}
.h-scene{display:flex;justify-content:center;margin-top:4px;position:relative}
.gerai{display:block;width:min(58vw,236px);height:auto;overflow:visible}
.ground,.hill,.hill-far{transition:fill .7s ease}
.ground{fill:var(--ground)}.hill{fill:var(--hill)}.hill-far{fill:var(--hill-far)}
.sun{transform:translate(642px,178px) scale(.86);transition:transform .9s var(--ease)}
[data-day=siang] .sun{transform:translate(668px,34px)}[data-day=sore] .sun{transform:translate(696px,332px)}[data-day=malam] .sun{transform:translate(668px,64px) scale(.78)}
.sun-core{fill:var(--sun);transition:fill .7s ease}.sun-halo1{fill:var(--sun-h);opacity:.36;transition:fill .7s}.sun-halo2{fill:var(--sun-h);opacity:.18;transition:fill .7s}
.clouds{opacity:var(--cloud-o);transition:opacity .7s}.cloud path{fill:var(--cloud)}.cloud{transition:transform 1s var(--ease)}
[data-day=siang] .c1{transform:translate(46px,4px)}[data-day=siang] .c2{transform:translate(476px,12px)}[data-day=sore] .c1{transform:translate(82px,16px)}[data-day=sore] .c2{transform:translate(432px,30px)}
.stars{opacity:0;transition:opacity .7s}[data-day=malam] .stars{opacity:.92}
.spill{opacity:0;transition:opacity .7s}[data-day=sore] .spill{opacity:.45}[data-day=malam] .spill{opacity:1}
.shut{transform:translateY(-410px);transition:transform .85s var(--ease)}
[data-day=pagi][data-open="0"] .shut{transform:translateY(-135px);cursor:pointer}
[data-day=malam] .shut{transform:translateY(-120px)}
.owner{transition:opacity .45s ease}[data-day=malam] .owner{opacity:0}
.led{opacity:.55;transition:opacity .35s}[data-open="1"] .led,[data-day=siang] .led,[data-day=sore] .led{opacity:1}
.scale-bar{opacity:.5;transition:opacity .3s,fill .3s}[data-day=siang][data-printed="1"] .scale-bar{opacity:1;fill:#7dd3fc}
.plate{transform-box:fill-box;transform-origin:50% 0%}
.plate rect{fill:#15803d;transition:fill .35s}.plate text{fill:#fff;font-size:20px;font-weight:700;letter-spacing:1.5px;text-anchor:middle}.p-off{display:none}
[data-day=malam] .plate rect,[data-day=pagi][data-open="0"] .plate rect{fill:#475569}
[data-day=malam] .p-on,[data-day=pagi][data-open="0"] .p-on{display:none}
[data-day=malam] .p-off,[data-day=pagi][data-open="0"] .p-off{display:inline}
.sign{fill:#fff;font-weight:750;letter-spacing:-.5px;text-anchor:middle}.addr{fill:#fff;fill-opacity:.9;font:500 16px var(--mono);text-anchor:middle}
.sign-sheen{transform:translateX(0);opacity:0;pointer-events:none}
.hero.sheen-go .sign-sheen{opacity:1;animation:h-sheen .75s var(--ease) forwards}
@keyframes h-sheen{from{transform:translateX(-40px);opacity:0}25%{opacity:1}to{transform:translateX(820px);opacity:0}}
.lamp-core{fill:#4a62b0;transition:fill .25s}.lamp-halo{fill:#ffd27a;opacity:0;transform-box:fill-box;transform-origin:center;transform:scale(.5);transition:opacity .3s,transform .35s var(--ease)}
.lamp.on .lamp-core,[data-day=malam] .lamp-core{fill:#ffd27a}.lamp.on .lamp-halo,[data-day=malam] .lamp-halo{opacity:.38;transform:scale(1)}
.rk{stroke-dasharray:34;stroke-dashoffset:34;transition:stroke-dashoffset .45s var(--ease)}.rk1-d,.rk2-d{transition:opacity .25s}.rk2-w{opacity:0;transition:opacity .3s}
[data-m-ok="1"] .rk1{stroke-dashoffset:0}[data-m-ok="1"] .rk1-d{opacity:0}
[data-m-miss="1"] .rk2-w{opacity:1}[data-m-miss="1"] .rk2-d{opacity:0}
.sb text{fill:#fff;font-size:15px;font-weight:700;text-anchor:middle}
.sb-ok,.sb-bad{opacity:0!important;transform:translateY(6px)!important;transition:opacity .3s,transform .35s var(--ease)}
[data-day=sore][data-sore-ok="1"] .sb-ok,[data-day=sore][data-sore-bad="1"] .sb-bad{opacity:1!important;transform:none!important}
.wheel{transform-box:fill-box;transform-origin:center;transition:transform .85s var(--ease);transform:rotate(-240deg)}[data-day=sore] .wheel{transform:rotate(0deg)}
.at{opacity:0;visibility:hidden;transform:translateX(48px);transition:opacity .45s ease,transform .75s var(--ease),visibility 0s .45s}
.at.pagi,.at.walk{transform:translateX(-48px)}.at.van{transform:translateX(300px)}.at.label{transform:translateY(60px)}.at.malam{transform:translateY(16px)}
[data-day=pagi] .at.pagi,[data-day=siang] .at.siang,[data-day=sore] .at.sore,[data-day=malam] .at.malam{opacity:1;visibility:visible;transform:none}
[data-day=siang]:not([data-printed="1"]) .at.label{transform:translateY(48px);opacity:.7}
html:not(.js) .at.label{transform:none;opacity:1}
.h-form{position:relative;z-index:2;margin-top:4px;padding:10px 12px;border-radius:18px;background:#fff;box-shadow:0 18px 40px -16px rgba(1,38,118,.22),0 2px 6px rgba(15,23,42,.06);border:1px solid rgba(1,38,118,.08)}
.h-form label{display:block;margin:0 0 5px;font-weight:700;color:var(--navy);font-size:.9375rem}
.h-field{display:grid;gap:8px}
.h-field input{width:100%;min-width:0;min-height:46px;padding:0 14px;border:1.5px solid #64748b;border-radius:12px;background:#f8fafc;color:var(--ink);font:600 1rem/1.2 inherit;font-family:inherit;transition:border-color .15s,background-color .15s,box-shadow .15s}
.h-field input::placeholder{color:#64748b;font-weight:500;opacity:1}
.h-field input:focus{outline:0;border-color:var(--action);background:#fff;box-shadow:0 0 0 3px rgba(11,79,227,.18)}
.h-field .cta{min-height:46px;border-radius:12px;font-size:1rem;padding:0 20px}
.h-note,.h-url{margin:5px 0 0;font-size:.8125rem;line-height:1.35;font-weight:500;color:#475569}
.h-url{display:none;color:#334155;overflow-wrap:anywhere}.h-url b{font-family:var(--mono);font-weight:650;color:var(--navy)}.hero.named .h-url{display:block}.hero.named .h-note{display:none}
.h-presets{display:flex;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;align-items:center;gap:4px 5px;margin-top:4px;padding-top:4px;border-top:1px solid rgba(15,23,42,.07);font-size:.75rem;color:#475569}
.h-presets::-webkit-scrollbar{display:none}.h-presets span{flex-shrink:0}
.h-presets button{min-height:44px;padding:0 9px;border:0;border-radius:999px;background:none;color:var(--action);font:600 .75rem/1 inherit;cursor:pointer;white-space:nowrap}
.h-presets button:hover,.h-presets button[aria-pressed=true]{background:var(--tint);color:var(--action)}.h-presets button[aria-pressed=true]{box-shadow:inset 0 0 0 1px rgba(11,79,227,.35)}
html:not(.js) .h-presets{display:none}
html:not(.js) .hd-act{display:none}
.h-days{position:relative;z-index:1;background:var(--ground);transition:background-color .7s ease}
.h-days .wrap{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding-top:10px;padding-bottom:14px}
.hd{display:contents}
.hd>button{display:inline-flex;align-items:center;justify-content:center;gap:3px;min-height:44px;padding:0 2px;border:1px solid var(--dock-bd);border-radius:12px;background:var(--dock-bg);color:var(--dock-tx);font:inherit;font-size:.8125rem;cursor:pointer;transition:background-color .18s,color .18s,box-shadow .18s,border-color .18s;min-width:0}
.hd>button svg{flex-shrink:0;opacity:.8}.hd>button b{font-weight:700}.hd>button span,.hd-tick{display:none}
.hd>button:hover{background:var(--dock-hv)}.hd>button[aria-pressed=true]{background:#fff;border-color:#fff;color:var(--action);box-shadow:0 8px 18px -10px rgba(1,38,118,.32)}.hd>button[aria-pressed=true] svg{opacity:1}
.hd>button[data-done="1"] .hd-tick{display:inline-grid;place-items:center;width:14px;height:14px;border-radius:999px;background:#15803d;color:#fff;font-style:normal;font-size:.625rem;font-weight:800;flex-shrink:0}
.hd-body{order:1;grid-column:1/-1;display:none;flex-direction:column;gap:8px;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.95);color:#1e293b;box-shadow:0 10px 24px -16px rgba(1,38,118,.3)}
.hd>button[aria-pressed=true]+.hd-body{display:flex}
.hd-body p{margin:0;font-size:.9rem;line-height:1.42}
.hd-act{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.ha-grp{display:flex;flex-wrap:wrap;gap:6px}
.ha-btn,.ha-go{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:44px;padding:0 12px;border-radius:10px;font:650 .875rem/1.1 inherit;cursor:pointer;white-space:nowrap;transition:background-color .15s,border-color .15s,color .15s}
.ha-btn{border:1px solid #94a3b8;background:#fff;color:#0f172a}.ha-btn:hover{border-color:var(--action);color:var(--action);background:var(--tint)}
.ha-btn.ha-pri,.ha-btn[aria-pressed=true]{border-color:var(--action);background:var(--action);color:#fff}.ha-btn.ha-pri:hover,.ha-btn[aria-pressed=true]:hover{background:var(--action-h)}
.ha-go{border:0;background:var(--tint);color:var(--action);margin-left:auto}.ha-go:hover{background:#dbeafe}
.ha-st{order:3;flex-basis:100%;font-size:.875rem;font-weight:650;color:#334155;line-height:1.35}.ha-st.ok{color:#15803d}.ha-st.err{color:#b91c1c}.ha-st.warn{color:#9a5b00}.ha-st:empty{display:none}
html:not(.js) .h-days .wrap{grid-template-columns:1fr}
html:not(.js) .hd{display:grid;gap:4px}html:not(.js) .hd-body{display:block;order:0}
@media(max-width:959px){.h-grid{display:contents}.h-copy,.h-form{margin-left:16px;margin-right:16px}.js .h-form{order:1;margin:0 16px 16px}.js .h-days{box-shadow:0 0 0 100vmax var(--ground);clip-path:inset(0 0 -100vmax);transition:background-color .7s ease,box-shadow .7s ease}.js .h-days .wrap{padding-bottom:10px}}
@media(min-width:768px) and (max-width:959px){.h-copy,.js .h-form,.h-form{margin-left:32px;margin-right:32px}}
@media(min-width:560px) and (max-width:959px){.h-field{grid-template-columns:minmax(0,1fr) auto}}
@media(min-width:960px){
.hero{min-height:max(620px,min(100svh,790px))}
.h-grid{flex:1;min-height:0;grid-template-columns:minmax(0,1.02fr) minmax(0,.98fr);grid-template-rows:minmax(12px,1fr) auto auto minmax(14px,1fr);column-gap:40px}
.h-copy{grid-area:2/1;padding:0}.h-kicker{font-size:.875rem;margin:0 0 8px}.h-copy>p:not(.h-kicker){margin:10px 0 0;line-height:1.48}
.h-form{grid-area:3/1;margin-top:20px;padding:16px;max-width:560px;border-radius:22px}.h-note,.h-url{margin:8px 0 0;font-size:.875rem}
.h-scene{grid-area:1/2/5/3;position:relative;margin:0}
.gerai{position:absolute;inset:8px 0 0;width:100%;height:calc(100% - 8px)}
.h-field{grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:6px;border:1.5px solid #cbd5e1;border-radius:16px;background:#f8fafc}
.h-field:focus-within{border-color:var(--action);background:#fff;box-shadow:0 0 0 3px rgba(11,79,227,.18)}
.h-field input{border:0;background:transparent;min-height:48px;padding:0 12px;font-size:1.0625rem}.h-field input:focus{outline:0;box-shadow:none;background:transparent}
.h-field .cta{min-height:48px;border-radius:11px;padding:0 22px}
.h-presets{margin-top:8px;padding-top:8px;font-size:.8125rem;gap:4px 8px}.h-presets button{min-height:32px;padding:0 11px;font-size:.8125rem}
.h-days .wrap{gap:8px 10px;padding-top:4px;padding-bottom:18px}
.hd>button{justify-content:flex-start;gap:8px;min-height:48px;padding:0 14px;border-radius:14px;font-size:.9375rem}
.hd>button[data-done="1"] .hd-tick{width:16px;height:16px;font-size:.6875rem;margin-left:2px}
.hd>button span{display:inline;font-weight:600;font-size:.875rem;opacity:.85}.hd>button[aria-pressed=true] span{color:#334155;opacity:1}
.hd-body{flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;padding:11px 16px}
.ha-btn,.ha-go{min-height:36px;padding:0 12px;font-size:.8125rem}
.ha-st{order:0;flex-basis:auto}
.ha-go{margin-left:auto}
html:not(.js) .h-days .wrap{grid-template-columns:repeat(4,minmax(0,1fr))}
}
@media(min-width:960px) and (max-width:1139px){.h-field{grid-template-columns:1fr}.hd>button span{display:none}}
@media(prefers-reduced-motion:reduce){.hero .shut,.led,.plate,.hero.sheen-go .sign-sheen,.sb-ok,.sb-bad,.rk,.at,.sun,.cloud,.wheel{animation:none!important;transition:none!important}.wheel{transform:none!important}}
.street{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 12px}
@media(min-width:700px){.street{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(min-width:1040px){.street{grid-template-columns:repeat(6,minmax(0,1fr));gap:0}}
.street a{display:grid;gap:8px;color:var(--ink);text-decoration:none;text-align:center;font-weight:650;font-size:1rem;line-height:1.3}
.street svg{display:block;width:100%;height:auto;transition:transform .3s var(--ease);transform-origin:50% 100%}
.street a:hover{color:var(--action)}.street a:hover svg{transform:scale(1.04)}.street a:active{color:var(--action-h)}
.shop-stage{display:grid;place-items:end center;padding:24px 24px 0;overflow:hidden}.shop-stage svg{display:block;width:min(100%,420px);height:auto}
`
