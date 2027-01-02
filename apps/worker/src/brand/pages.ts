// Multi-page SSR marketing content for `geraiexpress.com` (`docs/visual/09` §4, DEC-247 Borderless White-Gallery).
// Every claim reflects real v2 product mechanics (DEC-245 / DEC-256 guards: nine couriers, partner shipping discount up
// to 25% without tying discount percentages to specific courier names, no invented counters or testimonials); every UI
// artifact on the page is synthetic example data; the demos make no network call.
import { labelSvg, type LabelData } from "@gx/thermal-print"
import { UPDATES, VERSION, type Service, type ServiceState, type UpdateKind } from "./status"
import { EMAIL_OUTBOX_KEEP_MS, PRUNE_GRACE_MS, YEAR_MS } from "../cron/prune"
import { BACKUP_KEEP_DAYS } from "../do/gerai-vault/backup"
import { DRAFT_TTL_MS } from "../do/gerai-vault/minisite"
import type { ListedGerai } from "../directory"
import { escapeHtml as e } from "../http/pages"
import { guideLinks, LAST4_NOTE, longDate, renderPanduanGuide, renderPanduanIndex, type Guide } from "./panduan"
import { contactOf, type Legal } from "./seo"
import { jenisUsahaBody, PENGADUAN, streetList, tentangBody } from "./shops-pages"
import { icon, whatsappMark, type IconName } from "./icons"
import { AWNING, benda, flow, marks, tabs, sosok, tokoh, type FlowStep, type Sosok } from "./stage"
import { HERO_SCRIPT, renderHero } from "./street"

/** The nine active Mengantar partner couriers (Ninja discontinued 2026-09-01). Ordered so a 5 + 4 wrap balances visually (sum 13.43 vs 12.28 at unit height). */
export const COURIERS: Record<string, { name: string; w: number }> = {
  jne: { name: "JNE", w: 47 },
  jt: { name: "J&T Express", w: 93 },
  sap: { name: "SAP Express", w: 29 },
  sicepat: { name: "SiCepat", w: 71 },
  pos: { name: "Pos Indonesia", w: 29 },
  lion: { name: "Lion Parcel", w: 106 },
  anteraja: { name: "Anteraja", w: 67 },
  idexpress: { name: "iDexpress", w: 24 },
  spx: { name: "SPX Express", w: 49 },
}
/** Courier logo `<img>`; `alt` empty when the name is printed beside it. */
export const courierImg = (key: string, h = 26, decorative = false) => {
  const c = COURIERS[key]!
  return `<img src="/couriers/${key}.svg" alt="${decorative ? "" : `Logo ${e(c.name)}`}" width="${Math.round((c.w * h) / 20)}" height="${h}" decoding="async">`
}

/** Synthetic parcel shared across all four moments of `/fitur` (`Tampilan Aplikasi`, TASK-914): same data as the new TASK-913 label. */
const FITUR_LABEL: LabelData = {
  inv: "8k4m2p7",
  courierCode: "jne",
  courierName: "JNE",
  serviceName: "REG",
  awb: "CGK25008194210",
  isCargo: false,
  printedAt: "02/01 09:15",
  issuedAt: "02/01/2027 09:15",
  sortingCode: null,
  destinationFallback: "TEBET 12810",
  cod: null,
  recipient: {
    name: "Rina Kartika",
    phone: "08xx-xxxx-8821",
    street: "Jl. Tebet Contoh No. 14",
    area: "Tebet Barat, Tebet, Jakarta Selatan, DKI Jakarta 12810",
  },
  sender: { name: "Toko Contoh Maju", phone: "08xx-xxxx-5678", area: "Sukodono, Sidoarjo" },
  outlet: { name: "Berkah Jaya Cell", whatsapp: "08xx-xxxx-1234" },
  content: "Kemeja katun",
  quantity: 2,
  actualWeightGram: 1000,
  billableWeightGram: 1000,
  dims: null,
  insuranceIdr: null,
  remark: "",
  trackingUrl: "berkahjaya.geraimitra.com/lacak/8k4m2p7",
  showShippingFee: true,
  stub: {
    shippingIdr: 12000,
    packingIdr: 0,
    serviceFeeIdr: 0,
    promoIdr: 0,
    totalIdr: 12000,
    payment: { status: "paid", method: "tunai", cashIdr: null, changeIdr: null },
    codGoodsIdr: null,
    senderPayableIdr: null,
    feeMode: "none",
    reprint: false,
  },
}

/** Real TASK-913 100×100 mm label rendered once at module load, zero per-request cost (< 10 KB inline SVG). */
const FITUR_LABEL_SVG = labelSvg(FITUR_LABEL, "label_10x10")
  .replace(
    /^<svg\b[^>]*>/,
    '<svg class="fsim-lbl" viewBox="0 0 100 100" role="img" aria-label="Contoh label resi JNE REG untuk Rina Kartika di Tebet, Jakarta Selatan">',
  )
  .replaceAll(' font-family="Helvetica,Arial,sans-serif"', "")
  .replaceAll(' fill="#000000"', "")
  .replaceAll('"#ffffff"', '"#fff"')

/** Rubber stamp `DIPILIH` (same geometry as DEC-403 `PickedStamp`). */
const DIPILIH_PATHS = `<path fill="currentColor" d="M20.4 2.7L49.5 2.55L77.2 2.85L89.2 2.7Q93.9 2.7 93.8 7.5L93.95 16.4L93.75 21.7L91.4 21.5L91.55 15.6L91.35 7.7Q91.35 5.15 88.8 5.2L66.8 5.08L41.2 5.25L20.3 4.95ZM91.4 23.6L93.85 23.75L93.75 28.6Q93.75 33.3 89.1 33.25L63.1 33.42L63.2 30.88L88.7 30.92Q91.4 30.9 91.35 28.2ZM60.9 30.92L61 33.3L33.4 33.15L6.8 33.3Q2.15 33.25 2.25 28.5L2.08 16.1L2.25 7.4Q2.15 2.65 6.9 2.75L18.1 2.65L18.2 5.02L7.25 5.15Q4.65 5.15 4.7 7.75L4.52 17.8L4.7 28.25Q4.7 30.88 7.3 30.88L39.6 31.05Z"/><path d="M9.1 18.2L12.4 21.7L18.2 14.2" stroke="currentColor" stroke-width="2.45" stroke-linecap="round" stroke-linejoin="round"/><path fill="currentColor" fill-rule="evenodd" d="M30.7 11.1H35C38 11.1 39.5 13.4 39.5 18C39.5 22.6 38 24.9 35 24.9H30.7ZM33.15 13.35V22.65H34.85C36.4 22.65 37.05 21.05 37.05 18C37.05 14.95 36.4 13.35 34.85 13.35ZM41.9 11.1H44.35V24.9H41.9ZM46.8 11.1H51.5C53.95 11.1 55.3 12.7 55.3 15.45C55.3 18.2 53.95 19.8 51.5 19.8H49.25V24.9H46.8ZM49.25 13.25V17.65H51.2C52.35 17.65 52.88 16.9 52.88 15.45C52.88 14 52.35 13.25 51.2 13.25ZM57.4 11.1H59.85V24.9H57.4ZM62.3 11.1H64.75V22.6H69.3V24.9H62.3ZM71.3 11.1H73.75V24.9H71.3ZM76.2 11.1H78.65V16.65H82.65V11.1H85.1V24.9H82.65V18.85H78.65V24.9H76.2Z"/>`

const FITUR_SIM: Array<{ id: string; tab: string; title: string; line: string; cls?: string; svg: string }> = [
  {
    id: "ongkir",
    tab: "Cek Ongkir",
    title: "Bandingkan Tarif",
    line: "Pilih kurir paket Anda.",
    svg: `<svg class="fsim-svg" viewBox="0 0 340 264" role="img" aria-label="Contoh pilihan tiga kurir ke Tebet 1 kg: JNE REG Rp 12.000 dipilih, J&amp;T EZ Rp 12.500, SiCepat REG Rp 13.000"><rect width="340" height="264" rx="16" fill="#fff"/><text x="20" y="34" font-size="14" font-weight="600" fill="#475569">Tebet, Jakarta Selatan · 1 kg</text><path d="M20 48h300" stroke="#E2E8F0"/><rect x="12" y="58" width="316" height="72" rx="12" fill="#EFF6FF" stroke="#0B4FE3" stroke-width="1.5"/><rect x="22" y="76" width="54" height="36" rx="8" fill="#fff"/><image href="/couriers/jne.svg" x="27" y="83" width="44" height="22" preserveAspectRatio="xMidYMid meet"/><text x="86" y="90" font-size="15" font-weight="700" fill="#0F172A">JNE · REG</text><text x="86" y="111" font-size="14" fill="#475569">2–3 hari</text><rect x="231" y="68" width="90" height="23" rx="5" fill="#FFE66B"/><text x="314" y="85" font-size="16" font-weight="700" fill="#012676" text-anchor="end">Rp 12.000</text><g class="fsim-st" transform="translate(245 96) rotate(-3) scale(0.74)" fill="none" color="#0B4FE3">${DIPILIH_PATHS}</g><rect x="22" y="148" width="54" height="36" rx="8" fill="#F4F6FA"/><image href="/couriers/jt.svg" x="26" y="156" width="46" height="20" preserveAspectRatio="xMidYMid meet"/><text x="86" y="162" font-size="15" font-weight="600" fill="#0F172A">J&amp;T · EZ</text><text x="86" y="181" font-size="14" fill="#475569">2–3 hari</text><text x="314" y="170" font-size="15" font-weight="600" fill="#0F172A" text-anchor="end">Rp 12.500</text><path d="M22 197h296" stroke="#E2E8F0"/><rect x="22" y="208" width="54" height="36" rx="8" fill="#F4F6FA"/><image href="/couriers/sicepat.svg" x="26" y="216" width="46" height="20" preserveAspectRatio="xMidYMid meet"/><text x="86" y="222" font-size="15" font-weight="600" fill="#0F172A">SiCepat · REG</text><text x="86" y="241" font-size="14" fill="#475569">1–2 hari</text><text x="314" y="230" font-size="15" font-weight="600" fill="#0F172A" text-anchor="end">Rp 13.000</text></svg>`,
  },
  {
    id: "bayar",
    tab: "Bayar",
    title: "Terima Pembayaran",
    line: "Catat tunai atau QRIS.",
    svg: `<svg class="fsim-svg" viewBox="0 0 340 264" role="img" aria-label="Contoh pembayaran loket Rp 12.000 untuk INV 8K4M2P7, pilihan Tunai dan QRIS, cap Lunas"><rect width="340" height="264" rx="16" fill="#fff"/><text x="20" y="34" font-size="14" font-weight="600" fill="#475569">INV 8K4M2P7 · JNE REG</text><path d="M20 48h300" stroke="#E2E8F0"/><text x="20" y="78" font-size="14" font-weight="600" fill="#475569">Tagihan loket</text><text x="20" y="116" font-size="30" font-weight="800" fill="#012676">Rp 12.000</text><text x="20" y="139" font-size="14" fill="#475569">Kemeja katun · 1 kg</text><g class="fsim-st" transform="rotate(-5 270 90)"><rect x="218" y="68" width="104" height="44" rx="10" fill="#DCFCE7" stroke="#15803D" stroke-width="2.2"/><path d="m231 90 5 5 10-11" fill="none" stroke="#166534" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><text x="253" y="96" font-size="16" font-weight="800" letter-spacing="1.1" fill="#166534">LUNAS</text></g><text x="20" y="178" font-size="14" font-weight="600" fill="#475569">Cara bayar</text><rect x="20" y="192" width="144" height="50" rx="12" fill="#EFF6FF" stroke="#0B4FE3" stroke-width="2"/><circle cx="46" cy="217" r="10" fill="#0B4FE3"/><path d="m41.5 217 3 3 6-6.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><text x="66" y="222" font-size="15" font-weight="700" fill="#012676">Tunai</text><rect x="176" y="192" width="144" height="50" rx="12" fill="#F4F6FA"/><g stroke="#475569" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="196" y="208" width="6" height="6" rx="1"/><rect x="208" y="208" width="6" height="6" rx="1"/><rect x="196" y="220" width="6" height="6" rx="1"/><path d="M208 220h2v2h4v4h-6z"/></g><text x="224" y="222" font-size="15" font-weight="600" fill="#475569">QRIS</text></svg>`,
  },
  {
    id: "resi",
    tab: "Resi",
    title: "Cetak Label",
    line: "Label siap ditempel.",
    cls: "fsim-pic-lbl",
    svg: FITUR_LABEL_SVG,
  },
  {
    id: "kas",
    tab: "Tutup Kas",
    title: "Cocokkan Kas",
    line: "Uang di laci pas.",
    svg: `<svg class="fsim-svg" viewBox="0 0 340 264" role="img" aria-label="Contoh tutup kas harian: kas tercatat Rp 185.000 sama dengan uang dihitung Rp 185.000, kas laci cocok"><rect width="340" height="264" rx="16" fill="#fff"/><text x="20" y="34" font-size="14" font-weight="600" fill="#475569">Tutup kas harian · 12 paket</text><path d="M20 48h300" stroke="#E2E8F0"/><rect x="16" y="60" width="308" height="48" rx="12" fill="#F4F6FA"/><text x="30" y="89" font-size="15" font-weight="600" fill="#475569">Kas tercatat</text><text x="310" y="90" font-size="17" font-weight="700" fill="#0F172A" text-anchor="end">Rp 185.000</text><rect x="16" y="120" width="308" height="48" rx="12" fill="#F4F6FA"/><text x="30" y="149" font-size="15" font-weight="600" fill="#475569">Uang dihitung</text><text x="310" y="150" font-size="17" font-weight="700" fill="#0F172A" text-anchor="end">Rp 185.000</text><circle cx="170" cy="114" r="13" fill="#fff" stroke="#CBD5E1" stroke-width="1.5"/><path d="M164 111.5h12M164 116.5h12" stroke="#0B4FE3" stroke-width="2.2" stroke-linecap="round"/><rect x="16" y="186" width="308" height="58" rx="14" fill="#DCFCE7"/><circle cx="44" cy="215" r="13" fill="#15803D"/><path d="m38.5 215 3.8 3.8 7.5-8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><text x="68" y="211" font-size="16" font-weight="700" fill="#166534">Kas laci cocok</text><text x="68" y="232" font-size="14" font-weight="500" fill="#166534">INV 8K4M2P7 ikut tercatat</text></svg>`,
  },
]

/** Closing callout on every page: one quiet centered porcelain stage (title, one sentence, two actions) flowing into the footer. DEC-248 dropped the three-step pills. */
export const closing = (app: string, secondHref: string, secondLabel: string, cast: [Sosok, Sosok]) => `<section class="closing" aria-labelledby="tutup-title">${AWNING}<div class="wrap"><div class="callout" data-look>
<div class="close-cast">${cast.map((c) => sosok(c)).join("")}</div>
<h2 id="tutup-title">Buka Loket di Toko Anda</h2>
<p>Gerai aktif begitu email terverifikasi.</p>
<div class="row"><a class="cta" href="${e(app)}/daftar">Daftar Gerai</a><a class="cta ghost" href="${secondHref}">${e(secondLabel)}</a></div>
</div></div></section>`

/** Inner-page opening: the title, one sentence, and the figure who shows the way. */
export const pageHead = (h1: string, lead: string, who: Sosok | null, extra = "") => `<section class="phead" aria-labelledby="page-title"><div class="wrap head${who ? " with-tk" : ""}" data-look>
<div class="ph-t"><h1 id="page-title">${h1}</h1>
<p class="lead">${lead}</p>${extra}</div>${who ? `<div class="ph-tk">${sosok(who, true)}</div>` : ""}
</div></section>`

/** The full wording stays on the page for whoever wants it, closed by default. */
const detail = (title: string, html: string) => `<details class="rinci"><summary>${title}</summary><div>${html}</div></details>`

const HOME_SSR_ROWS = [
  ["lion", "REGPACK", "2–3 hari", 10500, '<span class="chip on">Termurah</span>'],
  ["jt", "EZ", "2–3 hari", 11500, ""],
  ["sicepat", "REG", "1–2 hari", 12000, '<span class="chip">Tercepat</span>'],
  ["jne", "REG", "2–3 hari", 12500, ""],
].map(([k, svc, eta, p, tag]) => {
  const c = COURIERS[k as string]!
  return `<li><div class="h-rate h-rate-s"><span class="clogo">${courierImg(k as string, 26, true)}</span><span class="rate-main"><span class="rate-name">${e(c.name)} · ${e(svc as string)}</span><span class="rate-meta">Estimasi ${e(eta as string)}${tag}</span></span><span class="num">Rp ${(p as number).toLocaleString("id-ID")}</span></div></li>`
}).join("")

export const HOME_SCRIPT = `${HERO_SCRIPT}<script>
(function(){
  var L={jne:["JNE",47],jt:["J&T Express",93],sicepat:["SiCepat",71],sap:["SAP Express",29],lion:["Lion Parcel",106],anteraja:["Anteraja",67],idexpress:["iDexpress",24],pos:["Pos Indonesia",29],spx:["SPX Express",49]};
  var C=["Coblong","Tebet","Gubeng","Medan Kota","Panakkukang"];
  var D=[
    {reg:[["lion","REGPACK","2–3 hari",10500],["jt","EZ","2–3 hari",11500],["sicepat","REG","1–2 hari",12000],["jne","REG","2–3 hari",12500]],cargo:[["sap","SAP Cargo","3–5 hari",42000],["jne","JNE Cargo","3–4 hari",46000],["sicepat","SiCepat Cargo","2–4 hari",48000]]},
    {reg:[["lion","REGPACK","2–3 hari",11000],["jne","REG","2–3 hari",12000],["sicepat","REG","1–2 hari",13000],["anteraja","Reguler","2–3 hari",13500]],cargo:[["sap","SAP Cargo","3–5 hari",45000],["idexpress","iDexpress Cargo","3–4 hari",49000],["jne","JNE Cargo","3–4 hari",51000]]},
    {reg:[["sap","REG","2–4 hari",14500],["jt","EZ","2–3 hari",15500],["jne","REG","1–2 hari",16000],["idexpress","STD","2–4 hari",16500]],cargo:[["sap","SAP Cargo","4–6 hari",58000],["sicepat","SiCepat Cargo","3–5 hari",62000],["jne","JNE Cargo","3–5 hari",64000]]},
    {reg:[["pos","Pos Reguler","2–4 hari",17000],["jt","EZ","2–3 hari",18000],["spx","Standard","2–4 hari",18500],["sicepat","REG","1–2 hari",19500]],cargo:[["sap","SAP Cargo","4–6 hari",71000],["jne","JNE Cargo","4–6 hari",74000],["sicepat","SiCepat Cargo","3–5 hari",77000]]},
    {reg:[["jne","REG","3–5 hari",27000],["jt","EZ","3–5 hari",28500],["lion","REGPACK","3–4 hari",29000],["pos","Pos Reguler","4–6 hari",30500]],cargo:[["jne","JNE Cargo","5–8 hari",132000],["idexpress","iDexpress Cargo","5–7 hari",139000],["sicepat","SiCepat Cargo","6–9 hari",146000]]}
  ];
  var mode="reg",city=0,wt=1,picked=null,hl=0;
  var btn=document.getElementById("h-city"),box=document.getElementById("h-city-list"),val=document.getElementById("h-city-val");
  var bReg=document.getElementById("h-reg"),bCar=document.getElementById("h-car"),wtBox=document.getElementById("h-wt"),ul=document.getElementById("h-list"),qmeta=document.getElementById("h-qmeta"),pBox=document.getElementById("h-picked"),live=document.getElementById("e-live");
  if(!btn||!box||!val||!ul)return;
  var opts=[].slice.call(box.querySelectorAll("[role=option]"));
  function rp(n){return"Rp "+n.toLocaleString("id-ID")}
  function days(t){return parseInt(t,10)}
  function say(t){if(live)live.textContent=t}
  function priceOf(r){var p=mode==="cargo"?r[3]*(wt/12):r[3]*wt;return Math.round(p/500)*500}
  function drawWt(){
    if(!wtBox)return;
    var ws=mode==="cargo"?[12,20]:[1,2,3];
    wtBox.innerHTML=ws.map(function(w){return'<button type="button" data-hw="'+w+'" aria-pressed="'+(w===wt)+'">'+w+' kg</button>'}).join("");
    wtBox.querySelectorAll("button").forEach(function(b){b.addEventListener("click",function(){wt=+b.getAttribute("data-hw");drawWt();wtBox.querySelector("[aria-pressed=true]").focus();render(true,false);say(C[city]+" "+wt+" kg diperbarui.")})});
  }
  function render(pop,keepFocus){
    var rows=(mode==="cargo"?D[city].cargo:D[city].reg).map(function(r){return[r[0],r[1],r[2],priceOf(r)]}).sort(function(a,b){return a[3]-b[3]});
    var fast=rows.reduce(function(m,r,i){return days(r[2])<days(rows[m][2])?i:m},0);
    if(picked&&!rows.some(function(r){return r[0]===picked}))picked=null;
    bReg.setAttribute("aria-pressed",mode==="reg"?"true":"false");
    bCar.setAttribute("aria-pressed",mode==="cargo"?"true":"false");
    if(qmeta)qmeta.textContent=C[city]+" · "+(mode==="cargo"?"Kargo ":"Reguler ")+wt+" kg · "+rows.length+" layanan contoh";
    ul.innerHTML="";
    rows.forEach(function(r,i){
      var c=L[r[0]],on=r[0]===picked,li=document.createElement("li"),bt=document.createElement("button");
      bt.type="button";bt.className="h-rate";bt.setAttribute("data-c",r[0]);bt.setAttribute("aria-pressed",on?"true":"false");
      var tags=(i===0?'<span class="chip on">Termurah</span>':"")+(i===fast&&i!==0?'<span class="chip">Tercepat</span>':"")+(on?'<span class="h-pick-tag">✓ Dipilih</span>':"");
      bt.innerHTML='<span class="clogo"><img src="/couriers/'+r[0]+'.svg" alt="'+c[0]+'" width="'+Math.round(c[1]*1.3)+'" height="26" decoding="async"></span>'+
        '<span class="rate-main"><span class="rate-name">'+c[0]+' · '+r[1]+'</span><span class="rate-meta">Estimasi '+r[2]+tags+'</span></span>'+
        '<span class="num">'+rp(r[3])+'</span>';
      bt.addEventListener("click",function(){
        picked=r[0];render(false,true);
        say("Dipilih "+c[0]+" "+r[1]+", "+rp(r[3])+" contoh untuk "+C[city]+" "+wt+" kg.");
        if(mode==="reg"&&(r[0]==="lion"||r[0]==="jne"||r[0]==="sicepat"))document.dispatchEvent(new CustomEvent("gx:parcel",{detail:{src:"est",courier:r[0]}}));
      });
      li.appendChild(bt);ul.appendChild(li);
    });
    if(keepFocus&&picked){var f=ul.querySelector('[data-c="'+picked+'"]');if(f)f.focus()}
    if(pBox){
      var pr=rows.filter(function(r){return r[0]===picked})[0]||rows[0];
      pBox.innerHTML='<p class="ep-row"><span>Pelanggan bayar</span><b>'+rp(pr[3])+'</b></p><p class="ep-row ep-win"><span>Untung toko sampai</span><b>'+rp(Math.floor(pr[3]*.25))+'</b></p>';
    }
    if(pop&&!matchMedia("(prefers-reduced-motion: reduce)").matches){ul.classList.remove("rates-pop");void ul.offsetWidth;ul.classList.add("rates-pop")}
  }
  function setHl(i){hl=(i+opts.length)%opts.length;opts.forEach(function(o,k){o.classList.toggle("hl",k===hl)});box.setAttribute("aria-activedescendant",opts[hl].id);opts[hl].scrollIntoView({block:"nearest"})}
  function open(){box.hidden=false;btn.setAttribute("aria-expanded","true");setHl(city);box.focus()}
  function close(refocus){box.hidden=true;btn.setAttribute("aria-expanded","false");if(refocus)btn.focus()}
  function setCity(i){city=i;opts.forEach(function(o,k){o.setAttribute("aria-selected",k===i?"true":"false")});val.innerHTML=opts[i].querySelector(".opt-text").innerHTML}
  function pick(i){setCity(i);close(true);render(true,false);say("Tujuan diubah ke "+C[i]+".")}
  btn.addEventListener("click",function(){box.hidden?open():close(true)});
  btn.addEventListener("keydown",function(e){if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();open()}});
  box.addEventListener("keydown",function(e){
    if(e.key==="ArrowDown"){e.preventDefault();setHl(hl+1)}
    else if(e.key==="ArrowUp"){e.preventDefault();setHl(hl-1)}
    else if(e.key==="Home"){e.preventDefault();setHl(0)}
    else if(e.key==="End"){e.preventDefault();setHl(opts.length-1)}
    else if(e.key==="Enter"||e.key===" "){e.preventDefault();pick(hl)}
    else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close(true)}
    else if(e.key==="Tab"){close(false)}
  });
  opts.forEach(function(o,i){o.addEventListener("mousemove",function(){if(hl!==i)setHl(i)});o.addEventListener("click",function(){pick(i)})});
  document.addEventListener("pointerdown",function(e){if(!box.hidden&&!e.target.closest(".sel"))close(false)});
  document.addEventListener("gx:parcel",function(ev){if(ev.detail&&ev.detail.src==="hero"){setCity(1);mode="reg";wt=1;picked=ev.detail.courier;drawWt();render(false,false)}});
  bReg.addEventListener("click",function(){mode="reg";wt=1;drawWt();render(true,false);say("Mode Reguler 1 kg.")});
  bCar.addEventListener("click",function(){mode="cargo";wt=12;drawWt();render(true,false);say("Mode Kargo 12 kg.")});
  drawWt();render(false,false);
})();
</script>`

const HOME_STEPS: FlowStep[] = [
  { icon: "weigh", name: "Timbang", say: "Timbang paket, harga sembilan ekspedisi langsung keluar.", poses: "p:weigh", things: ["hp", "timbangan"] },
  { icon: "print", name: "Tempel label", say: "Pelanggan bayar, label tercetak, tinggal tempel.", poses: "p:label", things: ["printer-label", "paket"] },
  { icon: "hand", name: "Serahkan", say: "Kurir datang menjemput. Pindai, lalu serahkan.", poses: "p:handover k:arrive", then: "p:rest k:receive", things: ["surat-jalan"] },
  { icon: "cash", name: "Cocokkan kas", say: "Malamnya, uang di laci dicocokkan per resi.", poses: "p:count", things: ["laci-kas", "uang"] },
]

/** One gerai: its own site, its kecamatan and kota, its street. No phone number (owner, DEC-416). */
const mitraList = (gerai: ListedGerai[], kota = true) => `<ul class="mitra-l">${gerai.map((g) => `<li><img src="${e(g.logo)}" alt="" width="48" height="48" loading="lazy" decoding="async"><h3><a href="${e(g.url)}">${e(g.name)}</a></h3><p>${e(g.district)}${kota ? `, ${e(g.city)}` : ""}</p><address>${e(g.street)}</address></li>`).join("")}</ul>`

/** `/mitra` (TASK-922): every listed gerai by kota, as plain links; the map with search is `geraimitra.com`. lazy: one page, split by province past a few hundred gerai. */
export function renderMitra(app: string, gerai: ListedGerai[], directoryOrigin: string): string {
  const kota = [...new Set(gerai.map((g) => g.city))].map((name) => [name, gerai.filter((g) => g.city === name)] as const)
  return `${pageHead("Daftar Gerai Mitra", gerai.length ? `${gerai.length} gerai kirim paket di ${kota.length} kota dan kabupaten. Pilih gerai untuk cek ongkir dan resi di situsnya.` : "Belum ada gerai yang tampil di daftar ini.", "mitra")}
${kota.length ? `<section class="sec band pertama mitra" aria-label="Gerai mitra per kota"><div class="wrap">
<div class="mitra-k">${kota.map(([name, list], i) => `<section${list.length > 4 ? ' class="lebar"' : ""} aria-labelledby="kota-${i}"><h2 id="kota-${i}">${e(name)} <span>${list.length} gerai</span></h2>${mitraList(list, false)}</section>`).join("\n")}</div>
<p class="more"><a href="${e(directoryOrigin)}/">Cari gerai terdekat di peta ${icon("right", 20)}</a></p>
</div></section>` : ""}
${closing(app, "/cara-kerja", "Lihat Cara Kerja", ["warung", "hitung"])}`
}

/** Home (DEC-342): six pictures that answer, about a third of the words it had. The full wording lives on the inner pages. */
export function renderHome(app: string, gerai: ListedGerai[]): string {
  return `${renderHero(app)}

<section class="sec est" id="ringkasan" aria-labelledby="coba-title"><div class="wrap est-grid" data-look>
<h2 id="coba-title">Berapa Untungnya?</h2>
<div class="est-in" role="group" aria-label="Hitung satu kiriman contoh">
<span class="fld-lbl" id="h-city-lbl">Kecamatan tujuan</span>
<div class="sel">
<button type="button" id="h-city" class="sel-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="h-city-list" aria-labelledby="h-city-lbl h-city-val"><span id="h-city-val" class="sel-val"><span class="opt-main">Coblong</span><span class="opt-sub">Kota Bandung, Jawa Barat</span></span><svg class="sel-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
<ul id="h-city-list" class="sel-list" role="listbox" tabindex="-1" aria-labelledby="h-city-lbl" hidden>
<li role="option" id="h-city-opt-0" aria-selected="true" class="sel-opt"><span class="opt-text"><span class="opt-main">Coblong</span><span class="opt-sub">Kota Bandung, Jawa Barat</span></span><svg class="opt-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></li>
<li role="option" id="h-city-opt-1" aria-selected="false" class="sel-opt"><span class="opt-text"><span class="opt-main">Tebet</span><span class="opt-sub">Jakarta Selatan, DKI Jakarta</span></span><svg class="opt-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></li>
<li role="option" id="h-city-opt-2" aria-selected="false" class="sel-opt"><span class="opt-text"><span class="opt-main">Gubeng</span><span class="opt-sub">Kota Surabaya, Jawa Timur</span></span><svg class="opt-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></li>
<li role="option" id="h-city-opt-3" aria-selected="false" class="sel-opt"><span class="opt-text"><span class="opt-main">Medan Kota</span><span class="opt-sub">Kota Medan, Sumatera Utara</span></span><svg class="opt-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></li>
<li role="option" id="h-city-opt-4" aria-selected="false" class="sel-opt"><span class="opt-text"><span class="opt-main">Panakkukang</span><span class="opt-sub">Kota Makassar, Sulawesi Selatan</span></span><svg class="opt-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></li>
</ul>
</div>
<div class="seg" role="group" aria-label="Jenis kiriman contoh">
<button type="button" id="h-reg" aria-pressed="true">Reguler</button>
<button type="button" id="h-car" aria-pressed="false">Kargo</button>
</div>
<div class="h-wt" id="h-wt" role="group" aria-label="Berat paket contoh"><button type="button" data-hw="1" aria-pressed="true">1 kg</button><button type="button" data-hw="2" aria-pressed="false">2 kg</button><button type="button" data-hw="3" aria-pressed="false">3 kg</button></div>
<p id="h-qmeta" class="e-meta">Coblong · Reguler 1 kg · 4 layanan contoh</p>
<ul class="rates rates-logo" id="h-list">${HOME_SSR_ROWS}</ul>
<p id="e-live" class="sr" aria-live="polite" aria-atomic="true"></p>
</div>
<div class="est-out">
<div class="est-who">${sosok("hitung")}
<div id="h-picked" class="e-pick" data-est-start><p class="ep-row"><span>Pelanggan bayar</span><b>Rp 10.500</b></p><p class="ep-row ep-win"><span>Untung toko sampai</span><b>Rp 2.625</b></p></div></div>
<p class="note">Contoh, dihitung dari diskon ongkir mitra sampai 25%. Besarnya mengikuti layanan.</p>
<p class="est-host">Situs toko Anda: <strong id="e-host">namatoko.geraimitra.com</strong></p>
</div>
</div>
<div class="wrap partners"><h3 class="sr">Sembilan Ekspedisi Mitra dalam Satu Loket</h3><div class="pband">
<ul class="mq-list" aria-label="Sembilan ekspedisi mitra Mengantar">${Object.keys(COURIERS).map((k) => `<li class="pbadge">${courierImg(k, 28)}</li>`).join("")}</ul>
</div></div></section>

<section class="sec shops" aria-labelledby="toko-title"><div class="wrap">
<h2 id="toko-title">Cocok untuk Toko Anda</h2>
${streetList()}
</div></section>

<section class="sec band" aria-labelledby="cara-title"><div class="wrap">
<h2 id="cara-title">Begini Cara Kerjanya</h2>
${flow("Satu paket di loket", HOME_STEPS)}
<p class="more"><a href="/fitur">Lihat semua fitur ${icon("right", 20)}</a></p>
</div></section>

<section class="sec price" aria-labelledby="paket-title"><div class="wrap">
<h2 id="paket-title">Mulai <strong>Rp 0</strong></h2>
${marks([["monitor", "Aplikasi kasir"], ["globe", "Situs toko sendiri"], ["users", "Akun karyawan terpisah"], ["phone", "Cukup HP Android"]])}
<div class="row"><a class="cta" href="${e(app)}/daftar">Daftar Gerai</a><a class="cta ghost" href="/biaya-dan-paket">Lihat biaya</a></div>
</div></section>

${gerai.length ? `<section class="sec mitra" aria-labelledby="mitra-home"><div class="wrap">
<h2 id="mitra-home">Gerai Mitra Kami</h2>
${mitraList([...new Map(gerai.toReversed().map((g) => [g.city, g])).values()].toReversed().slice(0, 3))}
<p class="more"><a href="/mitra">Lihat semua ${gerai.length} gerai mitra ${icon("right", 20)}</a></p>
</div></section>

` : ""}<section class="sec faq-home" aria-labelledby="faq-title"><div class="wrap">
<h2 id="faq-title">Masih Ragu?</h2>
${faqList(HOME_FAQ, false)}
<p class="more"><a href="/tanya-jawab">Semua pertanyaan ${icon("right", 20)}</a></p>
</div></section>
${closing(app, "/simulasi-kasir", "Coba Simulasi Kasir", ["kasir", "warung"])}`
}

type Pillar = { id: string; label: string; title: string; points: string[]; }

/** `/fitur`: the full wording of the six functions, shown under "Rincian semua fitur". */
const PILLARS: Pillar[] = [
  {
    id: "kasir",
    label: "Kasir loket",
    title: "Satu Layar Kasir dari Timbang sampai Resi Terbit",
    points: [
      "Di komputer, layar terbagi 60/40: pengirim, penerima, berat gram, dimensi, dan packing di kiri; tagihan dan tombol terbitkan resi tetap di kanan.",
      "Tarif semua ekspedisi aktif tampil berdampingan sehingga kasir tinggal memilih.",
      "Berat volumetrik dan batas nilai COD dihitung sebelum resi terbit.",
    ],
  },
  {
    id: "kirim-dari-rumah",
    label: "Kirim dari rumah",
    title: "Pelanggan Isi Alamat dari Rumah, Kasir Pindai QR",
    points: [
      "Nyalakan di Pengaturan › Situs Gerai. Pelanggan mengisi data paket di situs gerai Anda lalu membawa QR <code>INV</code> ke loket dalam 48 jam.",
      "Kasir memindai QR, menimbang ulang, menerima pembayaran, lalu mencetak label.",
      "Kode yang sama dipakai untuk struk dan lacak paket, jadi tidak ada antrean mengetik alamat.",
    ],
  },
  {
    id: "paket-massal",
    label: "Paket massal Excel/CSV",
    title: "Puluhan Paket Toko Online Terbit dari Satu Berkas",
    points: [
      "Kasir mengunggah berkas Excel atau CSV dari pelanggan toko online, hingga 200 baris sekaligus.",
      "Baris dengan alamat atau kecamatan yang kurang tepat ditandai untuk dibetulkan lebih dulu.",
      "Resi diterbitkan lalu dicetak massal ke label thermal 100 mm.",
    ],
  },
  {
    id: "pickup",
    label: "Pickup &amp; Surat Jalan",
    title: "Serah Terima Kurir tanpa Paket Tertukar",
    points: [
      "Saat kurir menjemput, kasir memilih ekspedisinya lalu memindai resi satu per satu.",
      "Resi milik ekspedisi lain langsung ditolak dengan bunyi peringatan.",
      "Paket yang lolos pindai masuk Surat Jalan sebelum ditandatangani kurir.",
    ],
  },
  {
    id: "retur",
    label: "Meja Retur &amp; klaim",
    title: "Paket Retur Tercatat, Diserahkan dengan Kode Ambil",
    points: [
      "Paket gagal kirim yang kembali dipindai ke Meja Retur dan dicatat kondisinya.",
      "Pengirim asli menerima Kode Ambil lewat WhatsApp untuk menjemput barangnya.",
      "Paket terlambat, rusak, atau hilang dipantau tenggat klaimnya.",
    ],
  },
  {
    id: "keuangan",
    label: "Keuangan dua buku",
    title: "Kas Loket dan Saldo Mengantar Dicocokkan per Resi",
    points: [
      "Kas loket dicatat terpisah dari mutasi akun Mengantar, lalu dicocokkan per nomor resi.",
      "Saldo Aman menyisihkan cadangan ongkir untuk paket yang sedang diretur atau tertahan.",
      "Akun Kasir hanya menerima harga jual pelanggan; modal, diskon, dan laba khusus Pemilik.",
    ],
  },
]

const CAPABILITIES: Array<[string, string]> = [
  ["Format cetak 10×15 &amp; 58 mm", "Paket + Bukti 10×15, Paket saja 10×10 atau 10×15, dan roll thermal 58 mm dari printer Bluetooth."],
  ["Audit cetak ulang beralasan", "Cetak pertama tercatat otomatis; cetak ulang meminta alasan singkat dan masuk riwayat audit loket."],
  ["Layar Pelanggan dengan QRIS", "Layar kedua di meja kasir menampilkan total tagihan dan QRIS gerai kepada pelanggan."],
  ["Buku alamat pelanggan langganan", "Kontak pengirim dan penerima tersimpan, sehingga data pelanggan langganan terisi dari pencarian nama atau nomor HP."],
  ["Riwayat COD penerima", "Saat memilih penerima di Kiriman Satuan, riwayat kiriman COD terkirim dan retur di gerai Anda tampil sebagai bahan pertimbangan."],
  ["API toko <code>/api/v1</code> &amp; konektor MCP", "Untuk cek tarif dan draf kiriman otomatis, dengan kuota harian. Diaktifkan atas permintaan gerai."],
]
/** Ids are the anchors other pages link to. */
const FITUR_STEPS: FlowStep[] = [
  { id: "kasir", icon: "weigh", name: "Kasir", say: "Tarif semua ekspedisi berdampingan.", poses: "p:weigh", things: ["laptop", "timbangan"] },
  { id: "kirim-dari-rumah", icon: "home", name: "Dari rumah", say: "Pelanggan isi, Anda pindai QR.", poses: "i:point", things: ["qr-rumah", "pemindai"] },
  { id: "paket-massal", icon: "boxes", name: "Banyak paket", say: "Sampai 200 kiriman dari satu berkas Excel.", poses: "i:label", things: ["berkas-excel", "karung"] },
  { id: "pickup", icon: "truck", name: "Pickup", say: "Resi kurir lain ditolak.", poses: "p:refuse k:refuse", things: ["surat-jalan"] },
  { id: "retur", icon: "back", name: "Retur", say: "Diambil dengan Kode Ambil.", poses: "i:handover", things: ["meja-retur", "hp"] },
  { id: "keuangan", icon: "cash", name: "Keuangan", say: "Kas cocok per resi.", poses: "p:count", things: ["laci-kas", "uang"] },
]

export function renderFitur(app: string): string {
  return `${pageHead("Aplikasi Agen Ekspedisi untuk Toko", "Cek ongkir, resi, sampai tutup kas.", null)}
<section class="sec band pertama" aria-label="Enam fitur utama"><div class="wrap">${flow("Enam fitur utama", FITUR_STEPS, "six")}</div></section>
<section class="sec" aria-labelledby="layar-title"><div class="wrap">
<h2 id="layar-title">Tampilan Aplikasi</h2>
<div class="fsim"><fieldset><legend class="sr">Tahap</legend>${FITUR_SIM.map((m, i) => `<label><input type="radio" name="tahap" value="${m.id}"${i ? "" : " checked"}>${m.tab}</label>`).join("")}</fieldset>
<div class="fsim-stage">${FITUR_SIM.map((m, i) => `<article class="fsim-pane" data-tahap="${m.id}"><div class="fsim-copy"><div class="fsim-dots" aria-hidden="true">${FITUR_SIM.map((_, j) => `<i${j === i ? ' class="on"' : ""}></i>`).join("")}</div><h3>${m.title}</h3><p>${m.line}</p></div><div class="fsim-pic${m.cls ? ` ${m.cls}` : ""}">${m.svg}</div></article>`).join("\n")}</div>
<p class="more fsim-go"><a href="/simulasi-kasir">Coba Simulasi Kasir ${icon("right", 20)}</a></p></div>
</div></section>
<section class="sec" aria-labelledby="harian-title"><div class="wrap">
<h2 id="harian-title">Dipakai Setiap Hari</h2>
${marks([["print", "Label dan struk"], ["lock", "Modal dan laba hanya untuk Pemilik"], ["monitor", "Layar Pelanggan QRIS"], ["contact", "Buku alamat"], ["history", "Riwayat COD"], ["code", "API dan MCP"]])}
${detail("Rincian semua fitur", `${PILLARS.map((p) => `<h3>${p.title}</h3><ul>${p.points.map((t) => `<li>${t}</li>`).join("")}</ul>`).join("")}<dl class="caps">${CAPABILITIES.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join("")}<div><dt>Halaman lacak publik</dt><dd>Tanpa nomor HP, alamat, &amp; COD</dd></div></dl>`)}
</div></section>
<div class="wrap gsee-w">${guideLinks(["kirim", "cetak", "massal", "pickup"], "Panduan Bergambar")}</div>
${closing(app, "/simulasi-kasir", "Coba Simulasi Kasir", ["jualan", "panduan"])}`
}

/** `/ekspedisi`: choose what is sent; the couriers that take it stay lit. */
export const EKSPEDISI_SCRIPT = `<script>
(function(){
  var k=document.querySelector("[data-kurir]");if(!k)return;
  var b=[].slice.call(k.querySelectorAll(".pick button")),say=k.querySelector("[data-kurir-say]");
  b.forEach(function(x){x.addEventListener("click",function(){
    var on=x.getAttribute("data-on").split(" ");
    b.forEach(function(y){y.setAttribute("aria-pressed",String(y===x))});
    [].forEach.call(k.querySelectorAll("[data-c]"),function(l){l.classList.toggle("off",on.indexOf(l.getAttribute("data-c"))<0)});
    say.textContent=x.getAttribute("data-t");
  })});
})();
</script>`

export function renderEkspedisi(app: string): string {
  const rows: Array<[string, string, string, string]> = [
    ["jt", "EZ (Reguler), J&T Eco (sebagian rute)", "—", "Reguler: Non-COD & COD"],
    ["jne", "REG (Reguler)", "JNE Cargo (≥ 5 kg, Non-COD)", "Reguler: Non-COD & COD"],
    ["sicepat", "REG (Reguler)", "SiCepat Cargo (≥ 5 kg, Non-COD)", "Reguler: Non-COD, COD & barang berbahaya tertentu"],
    ["sap", "REG (Reguler)", "SAP Cargo (≥ 5 kg, Non-COD)", "Reguler: Non-COD & COD"],
    ["lion", "REGPACK (Reguler)", "—", "Non-COD & COD"],
    ["idexpress", "STD (Reguler)", "iDexpress Cargo (≥ 5 kg, Non-COD)", "Reguler: Non-COD, COD & barang berbahaya tertentu"],
    ["anteraja", "Reguler (selalu dijemput kurir)", "—", "Non-COD & COD (wajib nilai barang)"],
    ["pos", "Pos Reguler", "—", "Non-COD & COD (syarat tingkat terkirim)"],
    ["spx", "Standard", "—", "Non-COD & COD (wajib nilai barang)"],
  ]
  const all = Object.keys(COURIERS)
  const kinds: Array<[IconName, string, string[], string]> = [
    ["box", "Paket biasa", all, "Sembilan ekspedisi siap menerima."],
    ["heavy", "Barang berat", ["jne", "sicepat", "sap", "idexpress"], "Kargo mulai 5 kg, Non-COD."],
    ["cod", "COD", all, "Semua bisa, dengan batas nilai tiap ekspedisi."],
    ["battery", "Baterai, cairan", ["sicepat", "idexpress"], "Hanya layanan reguler dua ekspedisi ini."],
  ]
  return `${pageHead("Daftar Ekspedisi untuk Agen: Reguler, Kargo &amp; COD", "Sembilan ekspedisi dalam satu loket. Mau kirim apa?", null)}
<section class="sec band pertama" aria-labelledby="jaringan-title"><div class="wrap kurir" data-kurir>
<h2 id="jaringan-title" class="sr">Ekspedisi Menurut Jenis Kiriman</h2>
<div class="pick" role="group" aria-label="Jenis kiriman">${kinds.map(([ic, n, on, t], i) => `<button type="button" aria-pressed="${i === 0}" data-on="${on.join(" ")}" data-t="${t}">${icon(ic, 28)}<b>${n}</b></button>`).join("")}</div>
<ul class="klogo" aria-label="Sembilan ekspedisi mitra Mengantar">${all.map((k) => `<li data-c="${k}">${courierImg(k, 30)}</li>`).join("")}</ul>
<p class="fl-say" data-kurir-say aria-live="polite">${kinds[0]![3]}</p>
</div></section>

<section class="sec" aria-labelledby="aturan-title"><div class="wrap">
<h2 id="aturan-title">Kasir Tidak Perlu Hafal Aturan</h2>
${marks([["weigh", "Berat timbangan dan volume dihitung otomatis"], ["cod", "Batas nilai COD diperiksa sebelum resi terbit"], ["battery", "Barang berbahaya hanya tampil di kurir yang menerima"]])}
${detail("Rincian layanan dan aturan", `<div class="tbl-wrap"><table class="tbl stack" role="table">
<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Ekspedisi</th><th scope="col" role="columnheader">Reguler &amp; Ekonomi</th><th scope="col" role="columnheader">Kargo</th><th scope="col" role="columnheader">Pembayaran &amp; catatan</th></tr></thead>
<tbody role="rowgroup">${rows.map(([k, reg, car, cod]) => `<tr role="row"><td role="cell"><span class="tcour"><span class="tlogo">${courierImg(k!, 24, true)}</span><strong>${e(COURIERS[k!]!.name)}</strong></span></td><td role="cell" data-col="Reguler &amp; Ekonomi">${e(reg)}</td><td role="cell" data-col="Kargo">${e(car)}</td><td role="cell" data-col="Pembayaran &amp; catatan" class="wide">${e(cod)}</td></tr>`).join("")}</tbody>
</table></div>
<h3>Berat Aktual &amp; Volumetrik</h3><p>Sistem memakai yang lebih besar antara berat timbangan dan berat volumetrik kotak (pembagi mengikuti layanan: <code>4.000</code> untuk JNE Reguler dan iDexpress Cargo, <code>6.000</code> untuk layanan lain).</p><h3>Batas Nilai COD</h3><p>Setiap ekspedisi punya batas tagihan COD dan ketentuan nilai barang, misalnya syarat tingkat terkirim untuk COD Pos Indonesia. Kasir hanya melihat layanan yang memenuhi syarat.</p><h3>Barang Berbahaya (DG)</h3><p>Kiriman berisi baterai, cairan, parfum, atau aerosol dapat ditandai di kasir sehingga hanya layanan reguler SiCepat dan iDexpress yang menerimanya yang tampil.</p><p>Ketersediaan rute dan jadwal penjemputan mengikuti cakupan aktif jaringan Mengantar pada titik jemput gerai Anda.</p>`)}
</div></section>
<div class="wrap gsee-w">${guideLinks(["cek-ongkir", "ekspedisi-aktif", "banding-berat", "kendala"], "Panduan Bergambar")}</div>
${closing(app, "/simulasi-kasir", "Coba Simulasi Kasir", ["baru", "mitra"])}`
}

type Step = { label: string; title: string; text: string; who: string; mitra: string; sistem: string }

/** `/cara-kerja` steps (adsbook `StepFlow` parity): what the partner does vs what the system does, with a synthetic card. */
const STEPS: Step[] = [
  {
    label: "Daftar &amp; Titik Jemput",
    title: "Daftar Akun &amp; Ajukan Titik Jemput",
    text: "Buat akun pemilik di GeraiExpress, pilih nama alamat gerai (misalnya <code>berkahjaya.geraimitra.com</code>), lalu isi alamat lengkap toko beserta kontak penanggung jawab penjemputan kurir.",
    who: "Calon mitra",
    mitra: "Mengisi data pemilik, alamat toko, dan kontak penjemputan kurir.",
    sistem: "Mengirim kode verifikasi email dan mencatat data titik jemput gerai.",
  },
  {
    label: "Aktif &amp; Akun",
    title: "Gerai Aktif &amp; Pembukaan Akun Mengantar",
    text: "Gerai Anda aktif begitu formulir dikirim. Akun pengiriman Mengantar dibuat dan dihubungkan secara otomatis; bila email Anda sudah punya akun Mengantar, Anda menghubungkannya sendiri dengan API key.",
    who: "Calon mitra",
    mitra: "Masuk ke beranda gerai dan memantau koneksi Mengantar.",
    sistem: "Mengaktifkan gerai, lalu membuat dan menghubungkan akun seller Mengantar atas nama usaha Anda.",
  },
  {
    label: "Profil &amp; Printer",
    title: "Atur Titik Jemput, Printer &amp; Akun Kasir",
    text: "Status paket diperbarui otomatis dari Mengantar tanpa perlu pengaturan rumit. Anda tinggal memastikan pin titik jemput toko, memilih ukuran kertas printer, dan mengundang akun kasir. <a href=\"/panduan/persiapan\">Lihat panduan bergambar →</a>",
    who: "Pemilik gerai",
    mitra: "Menentukan pin lokasi toko, memilih format label 100 mm atau roll 58 mm, dan mengundang kasir.",
    sistem: "Menghubungkan akun seller Mengantar dan memperbarui status kiriman secara otomatis.",
  },
  {
    label: "Saldo &amp; Pelanggan",
    title: "Isi Saldo Kiriman &amp; Terima Pelanggan",
    text: "Top-up saldo akun Mengantar untuk kiriman Non-COD. Pelanggan datang membawa paket (atau QR dari rumah), kasir menimbang lalu menempel label resi. Kiriman Non-COD dibayar di loket, tunai atau QRIS; pada COD Barang dan COD Ongkir, penerima membayar tagihan kurir saat paket tiba.",
    who: "Kasir",
    mitra: "Menimbang paket dan menempel label resi. Non-COD: menerima ongkir plus packing dan biaya jasa loket bila ada. COD Barang: hanya packing bila dipilih. COD Ongkir: packing dan biaya jasa loket bila ada.",
    sistem: "Menghitung berat volumetrik dan batas COD lalu menerbitkan resi. Non-COD memotong saldo sebesar ongkir bersih mitra saat resi terbit. COD tidak memotong saldo: Mengantar memotong ongkir dan biaya COD dari dana tagihan, lalu mengkreditkan sisanya ke saldo.",
  },
  {
    label: "Pickup &amp; Rekonsiliasi",
    title: "Serah Terima Pickup &amp; Rekonsiliasi",
    text: "Pindai paket per kurir di menu Pickup &amp; Surat Jalan saat kurir tiba, lalu pantau pencairan COD dan laba harian di menu Keuangan pemilik.",
    who: "Kasir &amp; pemilik",
    mitra: "Memindai paket per kurir sebelum Surat Jalan ditandatangani.",
    sistem: "Mencocokkan kas loket dengan mutasi Mengantar per resi; untuk COD, mencocokkan dana bersih yang dikreditkan Mengantar setelah ongkir dan biaya COD dipotong.",
  },
]

const PIPE: Array<[string, string]> = [
  ["Timbang &amp; Cek Tarif", "Berat aktual atau volumetrik, mana yang lebih besar, menentukan tarif tiap ekspedisi."],
  ["Terima Tunai / QRIS", "Non-COD: ongkir dibayar di loket. COD Barang dan COD Ongkir: penerima membayar tagihan kurir saat paket tiba. Biaya jasa loket hanya untuk Non-COD dan COD Ongkir."],
  ["Cetak Resi Thermal", "Resi terbit lewat akun Mengantar gerai (hanya Non-COD yang memotong saldo saat itu), lalu label 100 mm atau struk 58 mm tercetak."],
  ["Pindai Surat Jalan Kurir", "Paket dipindai per kurir saat pickup; resi ekspedisi lain ditolak."],
  ["Rekonsiliasi 1:1 &amp; COD Cair", "Kas loket dicocokkan dengan mutasi Mengantar per resi. Untuk COD, Mengantar memotong ongkir dan biaya COD dari dana tagihan, lalu mengkreditkan sisanya ke saldo."],
]

const CARA_STEPS: FlowStep[] = [
  { id: "langkah-1", icon: "store", name: "Daftar", say: "Isi nama toko, alamat, dan kontak jemput.", poses: "i:point", things: ["hp", "dokumen"] },
  { id: "langkah-2", icon: "check", name: "Aktif", say: "Email terverifikasi, gerai aktif. Akun Mengantar dibuat otomatis.", poses: "p:rest", things: ["laptop"] },
  { id: "langkah-3", icon: "print", name: "Siapkan alat", say: "HP, timbangan, printer. Merek apa pun boleh.", poses: "p:point", things: ["printer-label", "timbangan"] },
  { id: "langkah-4", icon: "box", name: "Terima paket", say: "Timbang, terima bayaran, tempel label.", poses: "p:label", things: ["timbangan", "struk"] },
  { id: "langkah-5", icon: "truck", name: "Serahkan", say: "Pindai paketnya, lalu kurir berangkat.", poses: "p:handover k:arrive", then: "p:rest k:receive", things: ["surat-jalan"] },
]
const chain = (items: Array<[IconName, string]>) => `<ol class="chain">${items.map(([i, t]) => `<li>${icon(i, 30)}<span>${t}</span></li>`).join("")}</ol>`

export function renderCaraKerja(app: string): string {
  return `${pageHead("Cara Daftar Agen Multi Ekspedisi", "Lima langkah, dari daftar sampai kurir berangkat.", null)}
<section class="sec band pertama" aria-label="Lima langkah membuka loket"><div class="wrap">${flow("Lima langkah membuka loket", CARA_STEPS, "five")}</div></section>

<section class="sec" aria-labelledby="alur-title"><div class="wrap">
<h2 id="alur-title">Uangnya ke Mana?</h2>
${tabs("Cara bayar", [
    { icon: "cash", name: "Bayar di loket", html: chain([["user", "Pelanggan membayar ongkir di loket Anda"], ["print", "Resi terbit, saldo Mengantar terpotong"], ["percent", "Selisih diskonnya jadi untung toko"]]) },
    { icon: "cod", name: "COD", html: chain([["truck", "Penerima membayar kurir saat paket tiba"], ["shield", "Mengantar memotong ongkir dan biaya COD"], ["cash", "Sisanya masuk saldo Mengantar gerai"]]) },
  ])}
</div></section>

<section class="sec" aria-labelledby="alat-title"><div class="wrap">
<h2 id="alat-title">Alat di Meja Loket</h2>
<ul class="alat">
<li>${benda("hp", "", "HP Android untuk aplikasi kasir agen ekspedisi")}<b>HP Android</b><span>Laptop lebih leluasa</span></li>
<li>${benda("timbangan", "", "Timbangan digital untuk menimbang paket")}<b>Timbangan digital</b><span>Mulai kapasitas 10 kg</span></li>
<li>${benda("printer-struk", "", "Printer thermal 58 mm untuk mencetak struk dan resi")}<b>Printer 58 mm</b><span>Printer label 100 mm lebih cepat</span></li>
<li>${benda("pemindai", "", "Pemindai barcode untuk resi paket")}<b>Pemindai</b><span>Tidak wajib</span></li>
</ul>
${detail("Rincian langkah, uang, dan alat", `${STEPS.map((x, i) => `<h3>${i + 1}. ${x.title}</h3><p>${x.text}</p><dl class="who"><div><dt>${x.who}</dt><dd>${x.mitra}</dd></div><div><dt>Sistem GeraiExpress &amp; Mengantar</dt><dd>${x.sistem}</dd></div></dl>`).join("")}
<h3>Alur Satu Paket dari Loket sampai Saldo Cair</h3><p>Lima titik yang sama untuk Non-COD dan COD. Bedanya: siapa membayar ongkir, dan apakah saldo dipotong saat resi terbit (Non-COD) atau menerima dana COD bersih setelah dipotong Mengantar.</p><ol>${PIPE.map(([t, d]) => `<li><strong>${t}.</strong> ${d}</li>`).join("")}</ol>
<h3>Spesifikasi Peralatan</h3><div class="tbl-wrap"><table class="tbl stack" role="table">
<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Perangkat</th><th scope="col" role="columnheader">Spesifikasi minimum</th><th scope="col" role="columnheader">Rekomendasi meja kasir harian</th></tr></thead>
<tbody role="rowgroup">
<tr role="row"><td role="cell"><strong>Perangkat kasir</strong></td><td role="cell" data-col="Spesifikasi minimum">HP Android (Chrome terbaru) dengan internet stabil</td><td role="cell" data-col="Rekomendasi harian">Laptop atau PC layar ≥ 13 inci agar tampilan kasir 60/40 dan tabel kiriman leluasa</td></tr>
<tr role="row"><td role="cell"><strong>Timbangan paket</strong></td><td role="cell" data-col="Spesifikasi minimum">Timbangan digital meja kapasitas 10–30 kg</td><td role="cell" data-col="Rekomendasi harian">Timbangan duduk digital 30–50 kg (ketelitian 5–10 gram) dan meteran gulung untuk paket besar</td></tr>
<tr role="row"><td role="cell"><strong>Printer resi</strong></td><td role="cell" data-col="Spesifikasi minimum">Printer struk thermal Bluetooth 58 mm (kertas roll biasa)</td><td role="cell" data-col="Rekomendasi harian">Printer label <em>direct thermal</em> lebar 100 mm (stiker 100×150 mm, USB atau LAN)</td></tr>
<tr role="row"><td role="cell"><strong>Pemindai kode</strong></td><td role="cell" data-col="Spesifikasi minimum">Tidak wajib: nomor INV atau resi bisa diketik di aplikasi</td><td role="cell" data-col="Rekomendasi harian">Pemindai barcode/QR 2D USB atau Bluetooth untuk mempercepat pindai QR draf dan manifest pickup</td></tr>
</tbody>
</table></div>`)}
</div></section>
<div class="wrap gsee-w">${guideLinks(["daftar", "aktifkan-mengantar", "persiapan", "pickup"], "Panduan Bergambar")}</div>
${closing(app, "/biaya-dan-paket", "Lihat Biaya", ["mitra", "warung"])}`
}

const STANDARD_INCLUDES = [
  "<strong>Diskon ongkir mitra sampai 25%</strong> sesuai ketentuan layanan aktif",
  "Kasir satuan, paket massal Excel/CSV, cetak label 100 mm &amp; struk 58 mm",
  "Akun pemilik dan akun kasir terpisah (angka margin tidak bocor)",
  "Halaman publik <strong>namagerai.geraimitra.com</strong>; QR kirim dari rumah bisa diaktifkan",
  "Sinkronisasi mutasi saldo, pelacak COD cair, dan Meja Retur",
  "Kunci API toko &amp; konektor MCP berbatas kuota harian",
]
const PRO_INCLUDES = [
  "Seluruh fasilitas Mitra Gerai Standar",
  "Domain milik toko sendiri, misalnya <code>kirim.tokoberkah.com</code> atau <code>tokoberkah.id</code>",
  "Sertifikat SSL/HTTPS diterbitkan dan diperpanjang otomatis lewat Cloudflare",
  "Domain utama dan <code>www</code> dihitung satu; <code>www</code> dialihkan ke domain utama",
  "Status verifikasi domain tampil di menu Pengaturan gerai",
]
const COMPARE: Array<[string, string, string, string]> = [
  ["Bandingkan tarif kurir", "Cek aplikasi tiap ekspedisi satu per satu", "Terbatas pada kurir yang bekerja sama dengan jaringan agen", "Sembilan ekspedisi mitra Mengantar dalam satu layar"],
  ["Perangkat di meja kasir", "Tanpa sistem kasir, dicatat manual", "Perlu mesin atau aplikasi khusus dari jaringan", "Laptop, PC, atau HP Android yang sudah ada"],
  ["Struk untuk pelanggan", "Nota tulis tangan", "Mengikuti format perangkat agen", "Struk tarif publik 100 mm atau 58 mm"],
  ["Kas loket & saldo kurir", "Dicocokkan manual dari tiap akun", "Bergantung pada laporan jaringan agen", "Kas loket dan mutasi Mengantar dicocokkan per resi"],
  ["Akses karyawan kasir", "Kasir melihat semua catatan", "Bergantung pada pengaturan sistem", "Peran Kasir tidak menerima angka modal dan margin"],
  ["Paket retur", "Disimpan seadanya", "Bergantung pada prosedur jaringan", "Meja Retur dengan Kode Ambil lewat WhatsApp"],
  ["Halaman toko sendiri", "Tidak ada", "Tidak selalu tersedia", "namagerai.geraimitra.com gratis"],
]
const CMP_COLS = ["Manual ekspedisi satu-satu", "Sistem keagenan kunci perangkat", "GeraiExpress"]

/** `/biaya-dan-paket`: the visitor sets how many parcels a day; the pile and the amount follow (no network). */
export const BIAYA_SCRIPT = `<script>
(function(){
  var p=document.querySelector("[data-profit]");if(!p)return;
  var r=p.querySelector("input"),q=function(n){return p.querySelector("[data-out-"+n+"]")};
  function rp(n){return"Rp "+n.toLocaleString("id-ID")}
  function set(){
    var n=+r.value;q("vol").textContent=n;q("day").textContent="s.d. "+rp(n*5000);q("mo").textContent="s.d. "+rp(n*150000);
    r.style.setProperty("--f",(n-5)/95*100+"%");
    var k=Math.max(1,Math.round(n/5));[].forEach.call(p.querySelectorAll(".pile i"),function(b,i){b.classList.toggle("on",i<k)});
    var t=p.querySelector("[data-tk]");if(t)t.setAttribute("data-pose",n>=60?"point":"count");
  }
  r.addEventListener("input",set);set();
})();
</script>`

const incl = (items: string[], label: string) => `<ul class="incl" aria-label="${label}">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`

/** Open hairline comparison (shared by `/` and `/biaya-dan-paket`). */
function compareTable(): string {
  return `<table class="cmp"><caption class="sr">Perbandingan cara membuka loket kirim paket</caption>
<thead><tr><th scope="col">Kebutuhan loket</th><th scope="col">${CMP_COLS[0]}</th><th scope="col">${CMP_COLS[1]}</th><th scope="col" class="ours"><span class="sq" aria-hidden="true"></span>${CMP_COLS[2]}</th></tr></thead>
<tbody>${COMPARE.map(([f, a, b, c]) => `<tr><th scope="row">${e(f)}</th><td data-col="${CMP_COLS[0]}">${e(a)}</td><td data-col="${CMP_COLS[1]}">${e(b)}</td><td class="ours" data-col="${CMP_COLS[2]}">${e(c)}</td></tr>`).join("")}</tbody>
</table>`
}

export function renderBiaya(app: string): string {
  return `${pageHead("Modal &amp; Keuntungan Agen Ekspedisi", "Daftar Rp 0. Modalnya alat loket dan saldo kiriman.", null)}
<section class="sec band pertama" aria-labelledby="untung-title"><div class="wrap hitung" data-profit data-look>
<div class="hi-in"><h2 id="untung-title">Hitung Untung Toko</h2>
<label for="pkt"><b data-out-vol>30</b> paket sehari</label>
<input id="pkt" type="range" min="5" max="100" step="5" value="30">
<div class="pile" aria-hidden="true">${"<i></i>".repeat(20)}</div></div>
<div class="hi-out" aria-live="polite"><p class="ep-row"><span>Sehari</span><b data-out-day>s.d. Rp 150.000</b></p><p class="ep-row ep-win"><span>Sebulan (30 hari)</span><b data-out-mo>s.d. Rp 4.500.000</b></p>
<p class="note">Contoh, bukan jaminan pendapatan. Ongkir rata-rata Rp 20.000, diskon sampai 25% mengikuti layanan.</p></div>
<div class="hi-tk">${tokoh("p", "rest")}</div>
</div></section>

<section class="sec" aria-labelledby="paket-title"><div class="wrap">
<h2 id="paket-title">Pilih Cara Bermitra</h2>
<div class="duo">
<div><p class="duo-p">Rp 0</p><h3>Mitra Gerai Standar</h3>${marks([["percent", "Diskon ongkir mitra sampai 25%"], ["monitor", "Aplikasi kasir lengkap"], ["globe", "namagerai.geraimitra.com"], ["users", "Akun kasir terpisah"]], "one")}<div class="row"><a class="cta" href="${e(app)}/daftar">Daftar Gerai</a></div></div>
<div><p class="duo-p duo-ask">Hubungi Kami</p><h3>Mitra Gerai + Domain Sendiri (Pro)</h3>${marks([["check", "Semua isi Standar"], ["globe", "Domain toko Anda, misalnya tokoberkah.id"], ["lock", "HTTPS dipasang dan diperpanjang otomatis"]], "one")}<div class="row"><a class="cta ghost" href="/hubungi-kami">Tanya harga domain</a></div></div>
</div>
${detail("Yang didapat dan cara uang bergerak", `<h3>Mitra Gerai Standar</h3><p>Keuntungan gerai datang dari selisih diskon ongkir mitra sampai 25% (besarannya mengikuti layanan), sementara pelanggan tetap membayar tarif publik.</p>${incl(STANDARD_INCLUDES, "Termasuk di Mitra Gerai Standar")}<h3>Mitra Gerai + Domain Sendiri (Pro)</h3><p>Biaya opsi domain Pro disampaikan tim kemitraan sebelum aktivasi.</p>${incl(PRO_INCLUDES, "Termasuk di Mitra Gerai + Domain Sendiri (Pro)")}
<h3>Margin Diskon Ongkir sampai 25%</h3><p>Pelanggan di loket membayar tarif publik resmi (misalnya Rp 20.000). Akun mitra gerai Anda mendapatkan potongan diskon ongkir sampai 25% sesuai ketentuan layanan aktif, sehingga saldo yang terpotong lebih rendah dari uang yang masuk di laci kasir.</p>
<h3>Packing &amp; Biaya Layanan Loket</h3><p>Gerai bebas menetapkan harga bubble wrap, kardus, lakban, atau biaya jasa loket, dan semuanya tercantum rapi di struk pelanggan.</p>
<h3>Kiriman Non-COD</h3><p>Butuh saldo Mengantar aktif sebesar ongkir bersih mitra saat resi terbit. Uang tunai penuh dari pelanggan Anda terima di meja kasir saat itu juga. GeraiExpress tidak menahan deposit Anda.</p>
<h3>Kiriman COD</h3><p>Ongkos kirim dipotong saat dana COD cair dari kurir. Jaga Saldo Aman untuk cadangan ongkir bila ada paket retur yang ditolak penerima.</p>`)}
${detail("Dibanding cara lain membuka loket", compareTable())}
</div></section>
${closing(app, "/cara-kerja", "Lihat Cara Kerja", ["hitung", "panduan"])}`
}

/** `awb`: invented numbers in each courier's own prefix and length (public tracking pages, read 2026-12-31, DEC-376/377). */
const SIM_RATES = [
  { id: "jt", name: "J&T Express · EZ", eta: "2–3 hari", base: 12500, w: 93, awb: "JP9841205531" },
  { id: "sicepat", name: "SiCepat · REG", eta: "1–2 hari", base: 13000, w: 71, awb: "004871530926" },
  { id: "jne", name: "JNE · REG", eta: "2–3 hari", base: 12000, w: 47, awb: "CGK25008194210" },
  { id: "lion", name: "Lion Parcel · REGPACK", eta: "2–3 hari", base: 11200, w: 106, awb: "11LP7308415260947" },
]
/** Cargo exists at these four couriers only (`/ekspedisi`), from 5 kg and Non-COD. Synthetic per-kg rates, 10 kg minimum. */
const SIM_CARGO = [
  { id: "jne", name: "JNE Cargo", eta: "3–5 hari", base: 4400, w: 47, awb: "110250048193726" },
  { id: "sicepat", name: "SiCepat Cargo", eta: "3–5 hari", base: 4500, w: 71, awb: "004195830274" },
  { id: "sap", name: "SAP Cargo", eta: "3–6 hari", base: 4300, w: 29, awb: "ZLR00741836250" },
  { id: "idexpress", name: "iDexpress Cargo", eta: "3–5 hari", base: 4600, w: 24, awb: "IDE704918360275" },
]
const SIM_CITIES: Array<[string, number]> = [
  ["Tebet, Jakarta Selatan", 1],
  ["Coblong, Kota Bandung", 0.9],
  ["Gubeng, Kota Surabaya", 1.25],
  ["Medan Kota, Kota Medan", 1.6],
]
/** Synthetic recipients, one per city above (AGENTS.md example data policy). */
const SIM_TO: Array<[name: string, phone: string, street: string, zip: string, kelurahan: string, provinsi: string]> = [
  ["Rina Kartika", "08xx-xxxx-8821", "Jl. Tebet Contoh No. 14", "12810", "Tebet Barat", "DKI Jakarta"],
  ["Dewi Lestari", "08xx-xxxx-4417", "Jl. Dago Contoh No. 8", "40135", "Dago", "Jawa Barat"],
  ["Agus Wibowo", "08xx-xxxx-3052", "Jl. Gubeng Contoh No. 21", "60281", "Gubeng", "Jawa Timur"],
  ["Togar Siregar", "08xx-xxxx-7730", "Jl. Medan Contoh No. 5", "20212", "Pasar Baru", "Sumatera Utara"],
]
/** One tap fills the whole form: city, grams, COD, packing, payment, courier. */
const SIM_SAMPLES: Array<{ icon: IconName; name: string; set: [kota: number, gram: number, cod: number, pack: number, bayar: number, courier: string] }> = [
  { icon: "box", name: "Baju 1 kg", set: [0, 1000, 0, 0, 0, "jt"] },
  { icon: "cod", name: "Kerudung COD", set: [2, 800, 1, 1, 0, "sicepat"] },
  { icon: "truck", name: "Sparepart 12 kg", set: [3, 12000, 0, 2, 1, "jne"] },
]

export const SIM_SCRIPT = `<script>
(function(){
  var R=${JSON.stringify(SIM_RATES)},K=${JSON.stringify(SIM_CARGO)},C=${JSON.stringify(SIM_CITIES)},T=${JSON.stringify(SIM_TO)},X=${JSON.stringify(SIM_SAMPLES.map((x) => x.set))},chosen=null;
  var rp=function(n){return"Rp "+n.toLocaleString("id-ID")};
  var el=function(id){return document.getElementById(id)};
  function gram(){return Math.max(1,parseInt((el("berat").value||"").replace(/\\D/g,""),10)||1000)}
  function offered(){return gram()>=5000&&!(+el("cod").value)?K:R}
  function calc(r){
    var kg=Math.max(1,Math.ceil(gram()/1000)),mul=C[+el("kota").value][1];
    if(K.indexOf(r)>=0){return Math.round((r.base*10+r.base*0.85*Math.max(0,kg-10))*mul/500)*500}
    return Math.round(r.base*mul*kg/500)*500;
  }
  function receipt(r,quiet){
    chosen=r;
    var tk=document.querySelector(".sim-tk [data-tk]");if(tk&&!quiet){tk.setAttribute("data-pose","label");tk.nextElementSibling.textContent="Labelnya sudah jadi. Tinggal tempel."}
    var p=calc(r),pack=+el("pack").value||0,cod=+el("cod").value||0,collect=cod>0?cod+p:0,cargo=K.indexOf(r)>=0;
    var tot=(cod>0?0:p)+pack,k=+el("kota").value,to=T[k],city=C[k][0].split(", "),toko=(el("toko").value||"").trim()||"Toko Anda";
    var kg=Math.max(cargo?10:1,Math.ceil(gram()/1000)),wib=new Date(Date.now()+252e5).toISOString(),day=wib.slice(8,10)+"/"+wib.slice(5,7),hour=wib.slice(11,16);
    var name=r.name.split(" · "),host=toko.toLowerCase().replace(/[^a-z0-9]/g,"")||"namatoko";
    var paid={status:"paid",method:el("bayar").value.toLowerCase().split(" ")[0],cashIdr:null,changeIdr:null};
    // The same data the product prints from (LabelData).
    var d={inv:"8k4m2p7",courierCode:r.id,courierName:cargo?name[0].replace(" Cargo",""):name[0],serviceName:cargo?"Cargo":name[1],awb:r.awb,isCargo:cargo,
      printedAt:day+" "+hour,issuedAt:day+"/"+wib.slice(0,4)+" "+hour,sortingCode:null,
      destinationFallback:city[0].toUpperCase()+" "+to[3],
      cod:cod>0?{collectIdr:collect}:null,recipient:{name:to[0],phone:to[1],street:to[2],area:[to[4],city[0],city[1],to[5]].join(", ")+" "+to[3]},
      sender:{name:"Toko Contoh Maju",phone:"08xx-xxxx-5678",area:"Sukodono, Sidoarjo"},outlet:{name:toko,whatsapp:"08xx-xxxx-1234"},
      content:cargo?"Sparepart motor":cod>0?"Kerudung":"Baju",quantity:cargo?1:cod>0?3:2,actualWeightGram:gram(),billableWeightGram:kg*1000,dims:null,insuranceIdr:null,remark:"",
      trackingUrl:host+".geraimitra.com/lacak/8k4m2p7",showShippingFee:true,
      stub:{shippingIdr:p,packingIdr:pack,serviceFeeIdr:0,promoIdr:0,totalIdr:tot,payment:tot>0?paid:{status:"not_required"},codGoodsIdr:cod>0?cod:null,senderPayableIdr:cod>0?cod:null,feeMode:cod>0?"buyer_bears_fee":"none",reprint:false}};
    if(typeof gxCetak==="function")gxCetak(d,el("lbl"),el("struk"));
    var say="Label "+r.name+", resi "+r.awb+", "+(cod>0?"COD "+rp(collect):"Non-COD "+rp(p));
    el("lbl").setAttribute("alt",say+", untuk "+to[0]+" di "+city.join(", "));el("sim-live").textContent=say;
    el("sim-cod").hidden=!(cod>0);
    mark();
  }
  // The chosen price stays marked; the list itself is rebuilt only when prices change.
  function mark(){var li=el("rates").children;for(var i=0;i<li.length;i++){var b=li[i].lastChild;b.setAttribute("aria-pressed",b.gxRate===chosen?"true":"false")}}
  var lastKey="";
  function draw(){
    var ul=el("rates");
    var now=offered();
    var list=now.map(function(r){return{r:r,id:r.id,name:r.name,eta:r.eta,w:r.w,p:calc(r)}}).sort(function(a,b){return a.p-b.p});
    // Rebuild only when prices change: a blur-triggered redraw must never replace the button being clicked.
    var key=list.map(function(r){return r.name+":"+r.p}).join("|");
    // A service that is no longer offered (cargo <-> regular) gives way to the cheapest one, so the paper is never empty.
    receipt(now.indexOf(chosen)>=0?chosen:chosen?list[0].r:now[0],true);
    if(key===lastKey)return;
    lastKey=key;ul.innerHTML="";
    for(var i=0;i<list.length;i++){
      (function(r,idx){
        var li=document.createElement("li");
        var tag=idx===0?' <span class="chip on">Termurah</span>':(r.eta==="1–2 hari"?' <span class="chip">Tercepat</span>':"");
        li.className="sim-row";li.innerHTML='<span class="clogo"><img src="/couriers/'+r.id+'.svg" alt="" width="'+Math.round(r.w*1.3)+'" height="26" decoding="async"></span><span class="rate-main"><span class="rate-name">'+r.name+'</span><span class="rate-meta">Estimasi '+r.eta+tag+'</span></span>';
        var b=document.createElement("button");
        b.type="button";b.textContent=rp(r.p);
        b.setAttribute("aria-label","Pilih "+r.name+" "+rp(r.p));
        b.gxRate=r.r;b.onclick=function(){receipt(r.r)};
        li.appendChild(b);ul.appendChild(li);
      })(list[i],i);
    }
    mark();
  }
  var qBtns=document.querySelectorAll("[data-w]");
  for(var j=0;j<qBtns.length;j++){
    qBtns[j].addEventListener("click",function(){el("berat").value=this.getAttribute("data-w");draw()});
  }
  el("berat").addEventListener("input",draw);
  el("toko").addEventListener("input",draw);
  var ex=document.querySelectorAll("[data-ex]");
  for(var q=0;q<ex.length;q++)ex[q].addEventListener("click",function(){
    var x=X[+this.getAttribute("data-ex")],ids=["kota","","cod","pack","bayar"];
    el("berat").value=String(x[1]);
    for(var i=0;i<5;i++)if(ids[i])el(ids[i]+"-opt-"+x[i]).click();
    draw();
    var now=offered();for(var n=0;n<now.length;n++)if(now[n].id===x[5])receipt(now[n]);
    // On one column the result is far below the button.
    if(innerWidth<920)document.querySelector(".sim-sticky").scrollIntoView();
  });
  ["kota","bayar","pack"].forEach(function(id){el(id).addEventListener("change",draw)});
  el("cod").addEventListener("change",draw);
  el("sim").addEventListener("submit",function(ev){ev.preventDefault()});
  var pp=document.querySelectorAll("[data-paper]");
  for(var m=0;m<pp.length;m++)pp[m].addEventListener("click",function(){
    for(var i=0;i<pp.length;i++){var on=pp[i]===this;pp[i].setAttribute("aria-pressed",on?"true":"false");el(pp[i].getAttribute("data-paper")).hidden=!on}
  });
  // The page opens with a finished example instead of an empty receipt.
  draw();
})();
</script>`

const CHEV = '<svg class="sel-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
const CHECK = '<svg class="opt-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'

type SelOpt = [value: string, main: string, sub?: string]
const optText = ([, main, sub]: SelOpt) => `<span class="opt-main">${e(main)}</span>${sub ? `<span class="opt-sub">${e(sub)}</span>` : ""}`

/**
 * Custom listbox dropdown (same pattern and CSS as the home `Kecamatan tujuan`): the chosen value lives in a hidden
 * input `#id`, which fires `change` on pick, so page scripts read it like a native control. Behaviour: `SEL_SCRIPT`.
 */
function selBox(id: string, label: string, opts: SelOpt[], sel = 0): string {
  return `<div class="fld"><span class="fld-lbl" id="${id}-lbl">${label}</span>
<div class="sel" data-sel><input type="hidden" id="${id}" value="${e(opts[sel]![0])}">
<button type="button" id="${id}-btn" class="sel-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-list" aria-labelledby="${id}-lbl ${id}-val"><span id="${id}-val" class="sel-val">${optText(opts[sel]!)}</span>${CHEV}</button>
<ul id="${id}-list" class="sel-list" role="listbox" tabindex="-1" aria-labelledby="${id}-lbl" hidden>${opts.map((o, i) => `<li role="option" id="${id}-opt-${i}" data-value="${e(o[0])}" aria-selected="${i === sel}" class="sel-opt"><span class="opt-text">${optText(o)}</span>${CHECK}</li>`).join("")}</ul>
</div></div>`
}

/** Every `[data-sel]` listbox: click/keyboard (ArrowUp/Down, Home/End, Enter/Space, Escape, Tab), outside tap closes, one open at a time. */
export const SEL_SCRIPT = `<script>
(function(){
  var list=[];
  [].forEach.call(document.querySelectorAll("[data-sel]"),function(root){
    var inp=root.querySelector("input"),btn=root.querySelector(".sel-btn"),box=root.querySelector(".sel-list"),val=root.querySelector(".sel-val");
    var opts=[].slice.call(box.querySelectorAll("[role=option]")),hl=0,me={root:root};
    function cur(){for(var i=0;i<opts.length;i++)if(opts[i].getAttribute("aria-selected")==="true")return i;return 0}
    function setHl(i){hl=(i+opts.length)%opts.length;opts.forEach(function(o,k){o.classList.toggle("hl",k===hl)});box.setAttribute("aria-activedescendant",opts[hl].id);opts[hl].scrollIntoView({block:"nearest"})}
    function open(){list.forEach(function(o){if(o!==me)o.close(false)});box.hidden=false;btn.setAttribute("aria-expanded","true");setHl(cur());box.focus()}
    me.close=function(refocus){if(box.hidden)return;box.hidden=true;btn.setAttribute("aria-expanded","false");if(refocus)btn.focus()};
    function pick(i){opts.forEach(function(o,k){o.setAttribute("aria-selected",k===i?"true":"false")});val.innerHTML=opts[i].querySelector(".opt-text").innerHTML;inp.value=opts[i].getAttribute("data-value");me.close(true);inp.dispatchEvent(new Event("change"))}
    btn.addEventListener("click",function(){box.hidden?open():me.close(true)});
    btn.addEventListener("keydown",function(ev){if(ev.key==="ArrowDown"||ev.key==="ArrowUp"){ev.preventDefault();open()}});
    box.addEventListener("keydown",function(ev){
      if(ev.key==="ArrowDown"){ev.preventDefault();setHl(hl+1)}
      else if(ev.key==="ArrowUp"){ev.preventDefault();setHl(hl-1)}
      else if(ev.key==="Home"){ev.preventDefault();setHl(0)}
      else if(ev.key==="End"){ev.preventDefault();setHl(opts.length-1)}
      else if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();pick(hl)}
      else if(ev.key==="Escape"){ev.preventDefault();ev.stopPropagation();me.close(true)}
      else if(ev.key==="Tab"){me.close(false)}
    });
    opts.forEach(function(o,i){o.addEventListener("mousemove",function(){if(hl!==i)setHl(i)});o.addEventListener("click",function(){pick(i)})});
    list.push(me);
  });
  document.addEventListener("pointerdown",function(ev){list.forEach(function(o){if(!o.root.contains(ev.target))o.close(false)})});
})();
</script>`

export function renderSimulasi(app: string): string {
  return `${pageHead("Simulasi Aplikasi Agen Ekspedisi", "Coba sendiri. Data contoh, tidak ada tagihan.", null)}
<section class="sec tight"><div class="wrap sim">
<form class="sim-stage" id="sim" aria-labelledby="sim-1">
<h2 id="sim-1">1. Rincian Paket Pelanggan</h2>
<div class="sim-fields">
<div class="fld"><span class="fld-lbl" id="ex-lbl">Transaksi contoh</span><div class="qw" role="group" aria-labelledby="ex-lbl">${SIM_SAMPLES.map((x, i) => `<button type="button" class="cta sm ghost" data-ex="${i}">${icon(x.icon, 18)}${x.name}</button>`).join("")}</div></div>
<div class="fld"><label for="toko">Nama toko</label><input id="toko" value="Berkah Jaya Cell" maxlength="28" autocomplete="off"></div>
${selBox("kota", "Kota tujuan", SIM_CITIES.map(([c], i): SelOpt => { const [main, sub] = c.split(", "); return [String(i), main!, sub] }))}
<div class="fld"><label for="berat">Berat (gram)</label><input id="berat" inputmode="numeric" value="1000">
<div class="qw">
<button type="button" class="cta sm ghost" data-w="1000">1.000 g (1 kg)</button>
<button type="button" class="cta sm ghost" data-w="2500">2.500 g (3 kg)</button>
<button type="button" class="cta sm ghost" data-w="12000">12.000 g (Kargo)</button>
</div></div>
<div class="fld-2">
${selBox("cod", "Jenis layanan", [["0", "Non-COD", "Bayar di loket"], ["150000", "COD", "Nilai barang Rp 150.000"]])}
${selBox("pack", "Packing tambahan", [["0", "Tanpa packing"], ["3000", "Bubble wrap", "+Rp 3.000"], ["7000", "Kardus baru", "+Rp 7.000"]])}
</div>
${selBox("bayar", "Cara bayar di loket", [["Tunai", "Tunai"], ["QRIS gerai", "QRIS gerai"], ["Transfer", "Transfer"]])}
</div>
<h2 class="sim-h">2. Pilih Ekspedisi</h2>
<div class="float sim-rates"><ul class="rates" id="rates"></ul></div>
</form>
<div class="sim-sticky">
<div class="sim-stage">
<h2>3. Hasil Cetak di Meja Kasir</h2>
<div class="sim-tk" data-look>${tokoh("p", "point")}<p class="sim-p">Tekan satu harga. Struk dan label langsung jadi.</p></div>
<div class="seg sim-seg" role="group" aria-label="Jenis printer"><button type="button" data-paper="lbl" aria-pressed="true">Label 100 mm</button><button type="button" data-paper="struk" aria-pressed="false">Struk 58 mm</button></div>
<img class="paper" id="lbl" src="data:," alt="Contoh label pengiriman 100 mm" width="100" height="150">
<div class="paper roll" id="struk" role="img" aria-label="Contoh label dan struk 58 mm" hidden></div>
<p class="sr" id="sim-live" aria-live="polite"></p>
<p class="sim-note">Nomor resi contoh, tidak bisa dilacak.<span id="sim-cod" hidden> Belum termasuk biaya COD.</span></p>
</div>
</div>
</div></section>
${closing(app, "/fitur", "Lihat Semua Fitur", ["mitra", "baru"])}`
}

const FAQ_GROUPS: Array<[string, string, Array<[string, string]>]> = [
  [
    "pendaftaran-lokasi",
    "Pendaftaran &amp; Lokasi",
    [
      ["Apa itu GeraiExpress?", "GeraiExpress adalah aplikasi agen multi ekspedisi untuk toko yang membuka loket kirim paket. Dari satu layar: bandingkan tarif sembilan ekspedisi, terbitkan resi, cetak label, dan catat pembayaran. Pengiriman memakai akun Mengantar milik gerai sendiri."],
      ["Apa itu agen multi ekspedisi?", "Toko yang menerima paket untuk banyak ekspedisi dari satu loket. Agen satu ekspedisi hanya melayani perusahaan itu. Dengan GeraiExpress, sembilan ekspedisi berjalan lewat satu akun Mengantar, tanpa kontrak agen dengan tiap ekspedisi."],
      ["Bagaimana cara daftar jadi agen multi ekspedisi?", "Isi nama toko, titik jemput, dan email di halaman Daftar Gerai, lalu masukkan kode dari email. Gerai langsung aktif dan akun Mengantar dibuat otomatis. Siapkan alat loket dan saldo kiriman, lalu paket pertama bisa diterima."],
      ["Berapa modal dan biaya daftar jadi agen?", "Rp 0, tanpa waralaba dan tanpa sewa mesin. Yang Anda siapkan: HP atau laptop, timbangan digital, printer thermal, dan saldo kiriman di akun Mengantar milik gerai."],
      ["Apakah harus menyewa ruko besar di jalan raya untuk mendaftar?", "Tidak wajib ruko besar. Konter pulsa, fotokopi, kelontong, koperasi, dan usaha rumahan bisa mendaftar, asalkan motor atau mobil kurir bisa masuk dan jam bukanya jelas."],
      ["Berapa lama sampai gerai bisa beroperasi?", "Gerai aktif begitu email terverifikasi dan formulir titik jemput dikirim. Akun Mengantar dibuat otomatis; paket bisa dikirim setelah akun itu terhubung. Pengajuan yang pernah ditolak kami periksa dulu."],
      ["Apa fungsi halaman namagerai.geraimitra.com yang didapat setiap mitra?", "Itu situs toko Anda sendiri, tanpa nama gerai lain. Bagikan ke grup WhatsApp: pelanggan bisa cek ongkir dan melacak resi. Bila Anda aktifkan, mereka juga bisa mengisi data paket dari rumah menjadi kode QR."],
    ],
  ],
  [
    "perangkat-cetak",
    "Perangkat &amp; Cetak Resi",
    [
      ["Apakah saya harus membeli printer atau timbangan khusus dari GeraiExpress?", "Tidak. Pakai laptop atau HP Android, timbangan digital, dan printer thermal 100 mm atau 58 mm merek apa saja, milik sendiri atau beli di toko komputer terdekat."],
      ["Format label dan struk apa saja yang bisa dicetak?", "Ada tiga pilihan: 10×15 Paket + Bukti (bagian bawah disobek untuk pelanggan), 10×10 atau 10×15 Paket saja, dan roll thermal 58 mm dari printer Bluetooth untuk label tempel dan struk."],
      ["Bagaimana jika resi perlu dicetak ulang?", "Bisa. Kasir menuliskan alasan singkat, lalu cetak ulangnya masuk riwayat audit loket. Cetak pertama tercatat otomatis."],
    ],
  ],
  [
    "saldo-cod-keuangan",
    "Saldo, Diskon Ongkir &amp; Pencairan COD",
    [
      ["Dari mana keuntungan agen ekspedisi berasal?", "Pelanggan membayar tarif publik, sedangkan saldo gerai dipotong lebih hemat dengan diskon ongkir mitra sampai 25%, mengikuti layanan yang aktif. Selisihnya, ditambah jasa packing bila ada, menjadi laba kotor loket Anda. Contoh: ongkir Rp 20.000, diskon 25%, laba Rp 5.000."],
      ["Siapa yang memegang saldo kiriman dan dana COD?", "Mengantar. Saldo kiriman dan dana COD ada di akun Mengantar milik gerai. GeraiExpress hanya mencatat dan tidak menyimpan uang."],
      ["Bagaimana alur uang untuk paket COD (Bayar di Tempat)?", "Penerima membayar kurir saat paket tiba. Biaya COD ditambahkan ke tagihan penerima atau dipotong dari hak pengirim, sesuai pilihan saat kiriman dibuat. Setelah Terkirim, dana masuk ke akun Mengantar gerai dan dicocokkan per resi."],
      ["Apa yang dimaksud dengan indikator Saldo Aman di menu Keuangan?", "Perkiraan saldo yang bebas ditarik: saldo Mengantar dikurangi ongkir pergi-pulang paket retur, tertahan, atau menunggu tagihan retur (paling lama 14 hari), dan penyesuaian berat yang belum dipotong."],
      ["Apakah karyawan kasir saya bisa melihat besaran diskon modal dan saldo pemilik?", "Tidak bisa. Akun Kasir hanya menerima tarif publik dan ringkasan pembayaran loket. Modal, diskon kurir, mutasi Mengantar, dan laba bersih khusus untuk akun Pemilik."],
    ],
  ],
  [
    "operasional-retur",
    "Operasional Harian &amp; Retur",
    [
      ["Bisakah pelanggan toko online mengirim banyak paket sekaligus?", "Bisa. Unggah berkas Excel atau CSV hingga 200 baris di menu Paket Massal. Tiap baris diperiksa sebelum resi terbit, lalu labelnya dicetak hingga 50 paket per berkas di Cetak Resi Massal."],
      ["Bagaimana jika penerima menolak paket dan kiriman dikembalikan (retur)?", "Kasir memindai paket yang kembali ke Meja Retur. Sistem mencatat kondisinya dan membuat Kode Ambil untuk pengirim, supaya penyerahannya tercatat sah."],
      ["Bagaimana cara mencegah paket salah diserahkan ke kurir ekspedisi lain?", "Pakai menu Pickup & Surat Jalan sebelum paket diserahkan. Setelah kasir memilih kurir, misalnya J&T, resi milik ekspedisi lain langsung ditolak di layar saat dipindai."],
      ["Apakah data nomor HP penerima aman pada halaman lacak publik?", `Halaman lacak publik hanya menampilkan inisial nama serta kota/kecamatan sesuai prinsip pelindungan data pribadi (UU PDP). ${LAST4_NOTE}`],
    ],
  ],
]

/** Open hairline FAQ rows (`+` turns into `×` when open). */
export const faqList = (items: Array<[string, string]>, openFirst = true) =>
  `<div class="faq">${items.map(([q, a], i) => `<details${openFirst && i === 0 ? " open" : ""}><summary>${e(q)}</summary><p class="ans">${e(a)}</p></details>`).join("")}</div>`

/** The three homepage questions, picked from the `/tanya-jawab` groups (same wording on both pages). */
const faqAt = (g: number, q: number) => FAQ_GROUPS[g]![2][q]!
const HOME_FAQ: Array<[string, string]> = [faqAt(0, 4), faqAt(1, 0), faqAt(2, 0)]

/** `/panduan`: lightweight catalogue index. Content and markup live in `./panduan`. */
export function renderPanduan(app: string): string {
  return `${pageHead("Panduan Aplikasi Agen Ekspedisi", "Pilih pekerjaan atau ketik masalahnya.", "panduan")}
${renderPanduanIndex()}
${closing(app, "/tanya-jawab", "Baca Tanya Jawab", ["kasir", "warung"])}`
}

/** `/panduan/<id>`: one light guide page with no tall hero above step 1. */
export function renderPanduanDetail(g: Guide, app: string, host: string): string {
  return `${renderPanduanGuide(g, host)}
${closing(app, "/tanya-jawab", "Baca Tanya Jawab", ["hitung", "baru"])}`
}

export function renderTanyaJawab(app: string): string {
  const tile: [IconName, string][] = [["store", "Pendaftaran"], ["print", "Alat &amp; Cetak"], ["cash", "Saldo &amp; COD"], ["back", "Harian &amp; Retur"]]
  return `${pageHead("Syarat Jadi Agen Ekspedisi &amp; Tanya Jawab", "Daftar Rp 0, cukup HP atau laptop dan printer label.", "tanya")}
<nav class="wrap faq-index" aria-label="Kelompok pertanyaan">${FAQ_GROUPS.map(([id, , items], i) => `<a href="#${id}">${icon(tile[i]![0], 26)}<span><b>${tile[i]![1]}</b><small>${items.length} pertanyaan</small></span></a>`).join("")}</nav>
<section class="sec tight"><div class="wrap fgroups">
${FAQ_GROUPS.map(([id, title, items]) => `<section class="fgroup" id="${id}" aria-labelledby="${id}-title"><h2 id="${id}-title">${title}</h2>${faqList(items)}</section>`).join("\n")}
</div></section>
<div class="wrap gsee-w">${guideLinks(["daftar", "cod", "massal", "retur"], "Panduan Bergambar")}</div>
${closing(app, "/hubungi-kami", "Hubungi Tim Kami", ["mitra", "panduan"])}`
}

const STATE_WORD: Record<ServiceState, string> = { normal: "Normal", terganggu: "Terganggu", tidak_terbaca: "Belum terbaca" }
const STATE_ICON: Record<ServiceState, IconName> = { normal: "check", terganggu: "alert", tidak_terbaca: "clock" }

/** Status now (DEC-380, DEC-405). A disturbance is said in the title, not only by a colour. */
export function renderStatus(app: string, l: Legal | null, services: Service[], now: number): string {
  const c = contactOf(l)
  const down = services.filter((s) => s.state === "terganggu")
  const unread = services.some((s) => s.state === "tidak_terbaca")
  const title = down.length ? `${down.length} Layanan Terganggu` : unread ? "Sebagian Status Belum Terbaca" : "Semua Layanan Normal"
  const at = new Date(now).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })
  return `${pageHead(title, `Dibaca pukul ${at} WIB.`, down.length || unread ? "bantuan" : "status", `<p class="upd-d"><a class="cta soft" href="/status">${icon("history", 18)}Muat Ulang</a></p>`)}
<section class="sec band pertama" id="layanan" aria-labelledby="layanan-title"><div class="wrap"><h2 id="layanan-title" class="sr">Status Layanan</h2>
<ul class="svc">${services.map((s) => `<li${s.state === "terganggu" ? ' class="bad"' : ""}><span class="r-i">${icon(s.icon, 20)}</span><span>${e(s.name)}</span><b class="svc-${s.state}">${icon(STATE_ICON[s.state], 14)}${STATE_WORD[s.state]}</b></li>`).join("")}</ul>
</div></section>
<section class="sec tight"><div class="wrap"><div class="svc">
<div class="card"><h3>Ada Kendala di Loket Anda?</h3><p>Normal berarti tidak ada gangguan yang tercatat.</p><p class="more"><a href="https://wa.me/${c.intl}" rel="noopener">${whatsappMark(18)}<span>&nbsp;Hubungi lewat WhatsApp</span></a></p></div>
<div class="card"><h3>Versi ${VERSION}</h3><p>Diperbarui ${longDate(UPDATES[0]!.date)}.</p><p class="more"><a href="/pembaruan">Lihat pembaruan${icon("right", 18)}</a></p></div>
</div></div></section>
${closing(app, "/hubungi-kami", "Hubungi Tim Kami", ["kasir", "baru"])}`
}

const KIND_CLASS: Record<UpdateKind, string> = { Baru: "baru", "Lebih Baik": "baik", Diperbaiki: "fix" }

/** What changed, in one short list per version, newest first (DEC-405, DEC-406). */
export function renderPembaruan(app: string, anyListed: boolean, directoryOrigin: string): string {
  const link = (href?: string) => (href === "https://geraimitra.com/" ? (anyListed ? `${directoryOrigin}/` : null) : href ?? null)
  const version = (u: (typeof UPDATES)[number], i: number) => {
    const v = u.date.replaceAll("-", ".")
    return `<article id="v${v}" aria-labelledby="t${v}"><h2 id="t${v}">Versi ${v}${i === 0 ? ' <span class="chip on">Terbaru</span>' : ""}</h2><p class="upd-d"><time datetime="${u.date}">${longDate(u.date)}</time></p>
<div class="upd-g">${(Object.keys(KIND_CLASS) as UpdateKind[]).map((k) => [k, u.items.filter((x) => x[0] === k)] as const).filter(([, list]) => list.length).map(([k, list]) => `<section><h3 class="k-${KIND_CLASS[k]}">${k}</h3><ul>${list.map(([, text, href]) => { const to = link(href); return `<li>${to ? `<a href="${e(to)}">${e(text)}</a>` : e(text)}</li>` }).join("")}</ul></section>`).join("")}</div></article>`
  }
  return `${pageHead("Pembaruan Aplikasi", "Yang baru dan yang dibuat lebih baik di GeraiExpress.", "baru")}
<section class="sec band pertama" aria-label="Daftar versi"><div class="wrap"><div class="upd">${UPDATES.map(version).join("\n")}</div></div></section>
${closing(app, "/status", "Lihat Status Layanan", ["hitung", "warung"])}`
}

export function renderHubungi(l: Legal | null, app: string): string {
  const c = contactOf(l)
  return `${pageHead("Hubungi Kami", "Mau buka gerai, atau mencari paket?", "bantuan")}
<section class="sec band pertama"><div class="wrap dua">
<section aria-labelledby="mitra-title">
<h2 id="mitra-title">Mau Buka Gerai</h2>
<p>Tanya pendaftaran, domain sendiri, atau bantuan teknis.</p>
<ul class="reach">
<li><a href="https://wa.me/${c.intl}" rel="noopener">${whatsappMark()}<span><b>WhatsApp</b>${e(c.phone)}</span></a></li>
<li><a href="tel:+${c.intl}">${icon("call")}<span><b>Telepon</b>${e(c.phone)}</span></a></li>
<li><a href="mailto:${e(c.email)}">${icon("mail")}<span><b>Email</b>${e(c.email)}</span></a></li>
</ul>
${l?.privacy_contact_email || l?.legal_name || l?.registered_address ? `<dl class="channels">
${l?.privacy_contact_email ? `<div><dt>Kontak pelindungan data pribadi</dt><dd><a href="mailto:${e(l.privacy_contact_email)}">${e(l.privacy_contact_email)}</a></dd></div>` : ""}
${l?.legal_name ? `<div><dt>Penyelenggara</dt><dd>${e(l.legal_name)}</dd></div>` : ""}
${l?.registered_address ? `<div><dt>Alamat terdaftar</dt><dd>${e(l.registered_address)}</dd></div>` : ""}
</dl>` : ""}
<div class="row"><a class="cta" href="${e(app)}/daftar">Daftar Gerai</a></div>
<p class="cp-note">Sudah punya gerai? <a href="${e(app)}/masuk">Masuk ke Beranda Gerai</a>.</p>
</section>
<section aria-labelledby="pengirim-title">
<h2 id="pengirim-title">Paket Saya di Mana?</h2>
<p>Hubungi gerai tempat Anda mengirim. Data kirimannya ada di sana.</p>
${marks([["search", "Buka <strong>Cek Resi</strong> di situs gerai, masukkan nomor resi"], ["phone", LAST4_NOTE], ["shield", "Permintaan data pribadi (UU PDP) kami teruskan ke gerai terkait"]], "one")}
</section>
</div></section>
${PENGADUAN}
${closing(app, "/tanya-jawab", "Baca Tanya Jawab", ["jualan", "warung"])}`
}

export function renderKetentuan(l: Legal | null, app: string): string {
  const brand = l?.brand_name || "GeraiExpress"
  return `${pageHead("Ketentuan Layanan Perangkat Lunak Gerai Mitra", "Mengatur hak dan tanggung jawab operasional antara penyelenggara platform dan pemilik gerai mitra.", null)}
<section class="sec tight"><div class="wrap prose">
<p>Ketentuan ini mengatur penggunaan layanan ${e(brand)}${l?.legal_name ? `, dioperasikan oleh ${e(l.legal_name)}` : ""}, oleh gerai mitra terdaftar.</p>
<h2>1. Peran Perangkat Lunak</h2>
<p>${e(brand)} menyediakan perangkat lunak meja kasir, pencetakan label/struk, halaman publik gerai, serta alat bantu rekonsiliasi data kiriman. Pengangkutan fisik paket dilakukan oleh perusahaan ekspedisi melalui akun seller Mengantar milik masing-masing gerai. Pembayaran ongkos kirim dari pelanggan loket diterima langsung oleh gerai; ${e(brand)} hanya menyediakan sistem pencatatannya.</p>
<h2>2. Kewajiban Operasional Gerai</h2>
<p>Pemilik gerai dan petugas kasir wajib memastikan fisik paket ditimbang dan diukur secara benar, isi kiriman bukan barang terlarang menurut hukum maupun aturan ekspedisi, identitas pengirim dan penerima dicatat akurat, serta tanda terima serah kurir disimpan secara tertib.</p>
<h2>3. Keamanan Akun dan Akses Kasir</h2>
<p>Pemilik gerai bertanggung jawab menjaga kerahasiaan kata sandi, kunci API toko, dan Webhook Secret, serta segera mencabut akses anggota kasir yang sudah tidak bertugas di gerai.</p>
<h2>4. Pembaruan Ketentuan</h2>
<p>Ketentuan layanan dapat disesuaikan mengikuti perkembangan regulasi pos, pelindungan data, dan fitur sistem. Versi yang berlaku selalu dipublikasikan secara terbuka pada halaman ini.</p>
</div></section>
${closing(app, "/hubungi-kami", "Hubungi Tim Kami", ["mitra", "kasir"])}`
}

// The retention periods come from the jobs that apply them, so the page cannot promise another one.
const days = (ms: number) => ms / 86_400_000
/** `YEAR_MS` is 365 days and is written as 12 months, as in spec 05 §2. */
const months = (ms: number) => (days(ms) / 365) * 12

export function renderPrivasi(l: Legal | null, app: string): string {
  const contact = l?.privacy_contact_email || l?.support_email || "bantuan@geraiexpress.com"
  return `${pageHead("Kebijakan Privasi &amp; Pelindungan Data Kiriman", "Komitmen pengelolaan dan penyamaran data pribadi sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP).", null)}
<section class="sec tight"><div class="wrap prose">
<p>Kami mengolah data pribadi pengirim, penerima paket, pemilik gerai, dan staf kasir semata-mata untuk menyelenggarakan pengiriman paket, penagihan COD, pengembalian barang retur, keamanan sistem, dan pemenuhan kewajiban hukum di Indonesia.</p>
<h2>1. Jenis Data yang Diolah</h2>
<p>Data meliputi nama dan kredensial akun mitra, alamat titik jemput gerai, NPWP gerai bila diisi, nama, nomor telepon, dan alamat lengkap penerima, nama dan nomor telepon pengirim serta alamatnya bila diisi, isi dan nilai barang, nilai COD, catatan pembayaran loket, data serta tanda terima kurir (nama, nomor HP, nomor kendaraan, tanda tangan, dan foto) pada Surat Jalan, foto paket untuk retur atau klaim, serta data teknis untuk mencegah penyalahgunaan.</p>
<p>Data yang diperlukan untuk pengiriman diteruskan ke Mengantar dan perusahaan ekspedisi yang dipilih agar paket dapat diantar.</p>
<h2>2. Pelacakan Publik yang Aman Privasi</h2>
<p>Halaman lacak resi publik pada domain gerai mitra hanya menampilkan inisial nama serta kota/kecamatan. ${LAST4_NOTE}</p>
<h2>3. Penyimpanan dan Pengamanan</h2>
<p>Data operasional tiap gerai diisolasi dalam basis data terpisah per gerai, rahasia kunci API dienkripsi dengan standar kriptografi terautentikasi (AEAD), dan sesi ruang kerja dilindungi cookie khusus host.</p>
<h2>4. Hak Subjek Data</h2>
<p>Anda dapat meminta akses, perbaikan, penghentian pemrosesan, penghapusan, atau menarik persetujuan. Permintaan dipenuhi sepanjang tidak bertentangan dengan kewajiban hukum dan penyelesaian kiriman.</p>
<p>Untuk permintaan itu atau pertanyaan terkait pemrosesan data pribadi, silakan hubungi petugas kami melalui <a href="mailto:${e(contact)}">${e(contact)}</a>.</p>
<h2>5. Masa Penyimpanan</h2>
<ul>
<li>Data masuk (sesi, kode verifikasi, dan tautan atur ulang kata sandi): dihapus ${days(PRUNE_GRACE_MS)} hari setelah kedaluwarsa, kecuali sesi terakhir tiap akun.</li>
<li>Catatan email yang kami kirim: ${days(EMAIL_OUTBOX_KEEP_MS)} hari.</li>
<li>Undangan kasir: ${months(YEAR_MS)} bulan setelah kedaluwarsa.</li>
<li>Perangkat dikenal: ${months(YEAR_MS)} bulan setelah terakhir dipakai.</li>
<li>Cadangan harian data gerai: ${BACKUP_KEEP_DAYS} hari.</li>
<li>Isian Kirim dari Rumah yang tidak diproses di loket: berlaku ${DRAFT_TTL_MS / 3_600_000} jam, lalu dihapus saat sistem memeriksa status kiriman gerai berikutnya.</li>
<li>Data kiriman, kontak pengirim dan penerima, serta fotonya: disimpan selama gerai memakai layanan; belum ada penghapusan otomatis.</li>
</ul>
</div></section>
${closing(app, "/hubungi-kami", "Hubungi Tim Kami", ["hitung", "panduan"])}`
}

export function renderJenisUsaha(app: string): string {
  return `${pageHead("Usaha Agen Paket di Toko Anda", "Loketnya menumpang di toko yang sudah berjalan.", "warung")}
${jenisUsahaBody()}
${closing(app, "/cara-kerja", "Lihat Cara Kerja", ["mitra", "jualan"])}`
}

export function renderTentang(l: Legal | null, app: string): string {
  return `${pageHead("Tentang GeraiExpress", "Aplikasi agen multi ekspedisi untuk toko. Uang kiriman dipegang Mengantar.", "sama-sama")}
${tentangBody(l)}
${closing(app, "/hubungi-kami", "Hubungi Tim Kami", ["kasir", "panduan"])}`
}
