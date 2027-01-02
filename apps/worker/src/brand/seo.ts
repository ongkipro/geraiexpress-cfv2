// Multi-page SEO metadata, JSON-LD graph, visible breadcrumbs, and SSR shell (`docs/visual/09` §3).
import { UPDATES } from "./status"
import { escapeHtml as e } from "../http/pages"
import type { ListedGerai } from "../directory"
import { icon, type IconName, socialMark, whatsappMark } from "./icons"
import { BRAND_CSS, pageCss } from "./styles"
import { STAGE_CSS, STAGE_SCRIPT } from "./stage"
import { STREET_CSS } from "./street"
import { WORDMARK_SYMBOL, wordmark } from "./wordmark"

export type Legal = {
  legal_name: string | null
  brand_name: string | null
  nib: string | null
  registered_address: string | null
  support_email: string | null
  support_whatsapp: string | null
  privacy_contact_email: string | null
  pse_registration_number: string | null
  /** 1 when a gerai is listed: only then are `/mitra` and the map linked (DEC-404). */
  any_listed?: number
}

/** The public contact of GeraiExpress (owner 2026-12-31, TASK-860). What `Profil Perusahaan` in Super Admin holds comes first. */
export function contactOf(l: Legal | null) {
  const digits = (l?.support_whatsapp || "6282136093430").replace(/\D/g, "").replace(/^(62|0)/, "")
  return { intl: `62${digits}`, phone: `+62 ${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`, email: l?.support_email || "bantuan@geraiexpress.com" }
}

/** Our own accounts, one username everywhere (TASK-921): footer icons and `sameAs`. */
// Also the footer of every email; a new account needs its mark drawn by scripts/brand/email-tokoh.mjs.
export const SOCIAL_LINKS = [
  ["instagram", "Instagram", "https://www.instagram.com/geraiexpress.id/"],
  ["facebook", "Facebook", "https://www.facebook.com/geraiexpress.id"],
  ["threads", "Threads", "https://www.threads.com/@geraiexpress.id"],
  // TikTok: add ["tiktok", "TikTok", "https://www.tiktok.com/@geraiexpress.id"] once the account exists (2027-01-02: it does not).
] as const

export interface BrandPageMeta {
  /** Short breadcrumb & navigation name. */
  crumb: string
  /** Core page title before ` - {brand}` (calibrated so total rendered `<title>` stays 55–70 chars). */
  titleStem: string
  /** The home opens with the brand, `{brand}: {titleStem}` (DEC-374); every other page ends with it. */
  brandFirst?: true
  /** Unique 120–155 char summary ending in a full stop. */
  description: string
  /** Alt text for the Open Graph preview image (10–125 chars). */
  ogAlt: string
  /** Preview picture `/og/<name>`, 1200×630; pages without their own share the one of the home. */
  og?: string
  /** Day of the last real content change, for the sitemap; left out when it was not recorded. */
  updated?: string
  /** schema.org page type when it is more exact than WebPage. */
  type?: "AboutPage" | "ContactPage"
  /** Optional parent crumb for nested pages such as `/panduan/<id>`. */
  parent?: { path: string; crumb: string }
  /** A guide: marked up as an Article with the dates and the screenshot the page itself shows. */
  article?: { headline: string; published: string; modified: string; shot?: string }
}

/** The hero is pinned to the foot of the screen, so on a slow line it is painted once, whole (`#h-live` is its last element). */
const HERO_WHOLE = '<link rel="expect" href="#h-live" blocking="render">'
/** Link preview of a page. WebP is not in Meta's published list of formats, so the same picture follows as JPEG (DEC-367). */
export const OG_TYPES = ["webp", "jpg"] as const
/** Google asks for a time zone on every date in structured data. */
const wib = (day: string) => `${day}T00:00:00+07:00`
const ogPath = (meta: BrandPageMeta, type: (typeof OG_TYPES)[number] = "webp") => `/og/${meta.og ?? "beranda"}.${type}`

/** Linked and listed in the sitemap only while a gerai is listed (DEC-404). */
export const MITRA = "/mitra"

export const BRAND_PAGES: Record<string, BrandPageMeta> = {
  "/": {
    crumb: "Beranda",
    brandFirst: true,
    titleStem: "Buka Agen Multi Ekspedisi, Diskon Ongkir Sampai 25%",
    description: "Buka agen multi ekspedisi di toko Anda: daftar Rp 0, aplikasi kasir sembilan ekspedisi, diskon ongkir mitra sampai 25%, cetak resi, dan COD.",
    ogAlt: "Penjaga toko tersenyum di balik loket kirim paket, dengan tulisan Buka Agen Kirim Paket di Toko Anda",
    updated: "2027-01-02",
  },
  "/fitur": {
    crumb: "Fitur",
    titleStem: "Aplikasi Agen Ekspedisi: Cek Ongkir, Cetak Resi, COD",
    description: "Aplikasi agen ekspedisi untuk kasir toko: cek ongkir, cetak resi thermal, kiriman COD, paket massal Excel, Surat Jalan kurir, retur, dan catatan kas.",
    ogAlt: "Laptop, printer resi, dan timbangan di meja loket, dengan tulisan Satu Aplikasi untuk Loket Paket",
    og: "fitur",
    updated: "2027-01-01",
  },
  "/ekspedisi": {
    crumb: "Ekspedisi",
    titleStem: "Daftar Ekspedisi untuk Agen: Reguler, Kargo & COD",
    description: "Daftar ekspedisi untuk agen: layanan reguler, kargo, dan COD dari J&T, JNE, SiCepat, SAP, Lion Parcel, iDexpress, Anteraja, Pos Indonesia, dan SPX.",
    ogAlt: "Logo sembilan ekspedisi mitra, dengan tulisan Sembilan Ekspedisi, Satu Loket",
    og: "ekspedisi",
    updated: "2027-01-01",
  },
  "/cara-kerja": {
    crumb: "Cara Kerja",
    titleStem: "Cara Daftar Agen Multi Ekspedisi dan Alat Loketnya",
    description: "Cara daftar jadi agen multi ekspedisi dalam lima langkah: isi titik jemput, akun Mengantar, alat loket, terima paket, sampai serah terima ke kurir.",
    ogAlt: "Kurir berdiri di depan toko yang baru buka, dengan tulisan Buka Loket dalam Lima Langkah",
    og: "cara-kerja",
    updated: "2027-01-01",
  },
  "/biaya-dan-paket": {
    crumb: "Biaya & Paket",
    titleStem: "Modal & Keuntungan Agen Ekspedisi, Daftar Rp 0",
    description: "Modal dan keuntungan agen ekspedisi di GeraiExpress: daftar Rp 0, diskon ongkir mitra sampai 25%, contoh hitungan sebulan, dan opsi domain sendiri.",
    ogAlt: "Penjaga toko menghitung uang di meja loket, dengan tulisan Mulai Rp 0, diskon ongkir mitra sampai 25%",
    og: "biaya",
    updated: "2027-01-02",
  },
  "/simulasi-kasir": {
    crumb: "Simulasi Kasir",
    titleStem: "Simulasi Aplikasi Agen Ekspedisi, Coba tanpa Login",
    description: "Simulasi aplikasi agen ekspedisi tanpa login dengan data contoh: hitung ongkir per gram atau kargo, pilih layanan COD, lalu lihat struk pelanggannya.",
    ogAlt: "Layar meja kasir GeraiExpress, dengan tulisan Coba Meja Kasirnya, tanpa login",
    og: "simulasi",
    updated: "2026-12-31",
  },
  "/jenis-usaha": {
    crumb: "Jenis Usaha",
    titleStem: "Usaha Agen Paket untuk Konter, Fotokopi & Warung",
    description: "Usaha agen paket untuk konter pulsa, fotokopi, warung, laundry, koperasi, dan toko online: apa yang cocok, disiapkan, dan perlu diperhatikan.",
    ogAlt: "Tiga toko berjajar, dengan tulisan Konter, Fotokopi, atau Warung: Semua bisa jadi agen paket",
    og: "jenis-usaha",
    updated: "2026-12-31",
  },
  "/panduan": {
    crumb: "Panduan",
    titleStem: "Panduan Aplikasi Agen Ekspedisi dan Cetak Resi",
    description: "Panduan aplikasi agen ekspedisi bergambar untuk pemilik dan kasir: daftar, cek ongkir, buat kiriman, cetak resi, COD, serah ke kurir, sampai retur.",
    ogAlt: "Penjaga toko menempel label pada paket, dengan tulisan Panduan Bergambar untuk Kasir",
    og: "panduan",
    updated: "2026-12-31",
  },
  "/tanya-jawab": {
    crumb: "Tanya Jawab",
    titleStem: "Syarat Jadi Agen Ekspedisi & Tanya Jawab Mitra",
    description: "Syarat jadi agen ekspedisi di GeraiExpress: lokasi, modal, alat, keuntungan, alur dana COD, paket retur, kirim massal Excel/CSV, dan akses kasir.",
    og: "tanya-jawab",
    ogAlt: "Pemilik toko menjelaskan kepada pelanggan di loket, dengan tulisan Tanya Jawab Agen Ekspedisi",
    updated: "2027-01-02",
  },
  "/cek-ongkir": {
    crumb: "Cek Ongkir",
    titleStem: "Cek Ongkir JNE, J&T, SiCepat, SAP, POS, SPX, iDexpress",
    description: "Cek ongkir JNE, J&T, SiCepat, SAP, Pos Indonesia, SPX, iDexpress, Lion Parcel, dan Anteraja antar kecamatan, Reguler atau Kargo, dari yang termurah.",
    og: "cek-ongkir",
    ogAlt: "Kurir naik motor membawa paket, dengan tulisan Cek Ongkir dan Tarif Pengiriman serta logo ekspedisi",
    updated: "2027-01-01",
  },
  [MITRA]: {
    crumb: "Gerai Mitra",
    titleStem: "Daftar Gerai Mitra, Agen Kirim Paket per Kota",
    description: "Daftar gerai mitra GeraiExpress per kota, lengkap dengan alamatnya. Kirim paket lewat JNE, J&T, SiCepat, dan ekspedisi lain dari satu loket.",
    og: "mitra",
    ogAlt: "Mobil kurir di depan loket paket di jalan pertokoan, dengan tulisan Daftar Gerai Mitra GeraiExpress",
  },
  "/status": {
    crumb: "Status Layanan",
    titleStem: "Status Layanan Aplikasi Agen Ekspedisi Hari Ini",
    description: "Status layanan GeraiExpress saat ini: aplikasi gerai, cek ongkir, buat kiriman dan resi, status paket, email, dan pendaftaran gerai baru.",
    og: "status",
    ogAlt: "Timbangan, printer label, dan laptop di meja loket, dengan tulisan Status Layanan Hari Ini",
  },
  "/pembaruan": {
    crumb: "Pembaruan",
    titleStem: "Pembaruan Aplikasi Agen Ekspedisi: Fitur Terbaru",
    description: "Pembaruan aplikasi GeraiExpress per versi: fitur baru dan perbaikan kasir, cek ongkir, situs gerai, jam jemput, laporan keuangan, dan panduan.",
    og: "pembaruan",
    ogAlt: "Pemilik toko membuka printer label baru, dengan tulisan Yang Baru di GeraiExpress",
    updated: UPDATES[0]!.date,
  },
  "/tentang-kami": {
    crumb: "Tentang Kami",
    titleStem: "Tentang Kami, Aplikasi Agen Multi Ekspedisi",
    description: "Tentang GeraiExpress: siapa yang mengurus paket dan memegang uang, peran gerai mitra, Mengantar, dan ekspedisi, serta identitas penyelenggara.",
    og: "tentang-kami",
    ogAlt: "Mobil kurir di depan loket paket di jalan pertokoan, dengan tulisan Tentang GeraiExpress",
    type: "AboutPage",
    updated: "2027-01-01",
  },
  "/hubungi-kami": {
    crumb: "Hubungi Kami",
    titleStem: "Hubungi Kami: Daftar Mitra Agen & Bantuan Gerai",
    description: "Hubungi kami lewat WhatsApp, telepon, atau email untuk pendaftaran gerai, domain sendiri, bantuan teknis, dan layanan pengaduan konsumen.",
    og: "hubungi-kami",
    ogAlt: "Petugas bantuan dengan headset di meja kerja, dengan tulisan Hubungi Tim GeraiExpress",
    type: "ContactPage",
    updated: "2027-01-02",
  },
  "/ketentuan": {
    crumb: "Ketentuan Layanan",
    titleStem: "Ketentuan Layanan Perangkat Lunak Gerai Mitra",
    description: "Ketentuan layanan GeraiExpress untuk gerai mitra: peran perangkat lunak, kewajiban operasional gerai, keamanan akun dan akses kasir, serta pembaruan.",
    og: "ketentuan",
    ogAlt: "Dua orang berjabat tangan di atas meja loket, dengan tulisan Ketentuan Layanan",
  },
  "/privasi": {
    crumb: "Kebijakan Privasi",
    titleStem: "Kebijakan Privasi & Pelindungan Data Kiriman",
    description: "Kebijakan privasi dan pelindungan data kiriman sesuai UU PDP: jenis data yang diolah, penyamaran kontak di lacak publik, hak Anda, dan masa simpan.",
    og: "privasi",
    ogAlt: "Paket dan kotak besi bergembok di meja loket, dengan tulisan Kebijakan Privasi",
  },
}

/** The menu of this answer: an empty list is not linked. */
const moreNav = (l: Legal | null) => MORE_NAV.filter(([h]) => h !== MITRA || l?.any_listed)

export const PRIMARY_NAV: Array<[string, string]> = [
  ["/fitur", "Fitur"],
  ["/ekspedisi", "Ekspedisi"],
  ["/biaya-dan-paket", "Biaya & Paket"],
  ["/simulasi-kasir", "Simulasi Kasir"],
  ["/cek-ongkir", "Cek Ongkir"],
]

/** The rest of the site: behind `Lainnya` on wide screens, in the lower half of the phone menu. */
const MORE_GROUPS: Array<Array<[string, string, IconName]>> = [
  [
    ["/cara-kerja", "Cara Kerja", "choose"],
    ["/jenis-usaha", "Jenis Usaha", "store"],
    ["/panduan", "Panduan Pakai", "book"],
    ["/tanya-jawab", "Tanya Jawab", "chat"],
  ],
  [
    ["/tentang-kami", "Tentang Kami", "users"],
    ["/hubungi-kami", "Hubungi Kami", "call"],
    ["/mitra", "Gerai Mitra", "pin"],
  ],
]
export const MORE_NAV: Array<[string, string]> = MORE_GROUPS.flat().map(([h, t]) => [h, t])

/** Phone menu (DEC-399): what people come for, one icon and one name each; the rest as small links under it. */
export const MENU_ROWS: Array<[string, string, IconName]> = [
  ["/fitur", "Fitur", "store"],
  ["/ekspedisi", "Ekspedisi", "truck"],
  ["/biaya-dan-paket", "Biaya & Paket", "percent"],
  ["/simulasi-kasir", "Simulasi Kasir", "laptop"],
  ["/cek-ongkir", "Cek Ongkir", "weigh"],
  ["/panduan", "Panduan Pakai", "book"],
]
/**
 * Shared page script (every brand page, inline like the page demos; the apex sends no CSP).
 * (1) Phone menu: [Masuk] [menu ⇄ ×] opens a screen-aligned card; Escape, outside click, a menu link, `pageshow`
 * and widening past 1100 px close it; `inert` + `aria-expanded` follow the state; focus moves in and back.
 * (2) Indonesian constraint validation safety net (DEC-247 §2.4): a form without `novalidate` never shows the
 * browser's English bubble; only messages this net set itself are cleared (on input, change and the next submit).
 *
 * The header lies flat on the page at the top; once the page moves it lifts off as a card of its own (DEC-398).
 * Home: at the top the header has no surface of its own, it stands in the sky of the hero (DEC-343). The browser bar and
 * the overscroll take the same colour; past the top the header is a white card.
 * "Lainnya" on wide screens: a <details> that also closes on Escape, an outside click and when focus leaves it.
 * Ownership follows who called setCustomValidity (never the text): another caller, even with the same words, owns it.
 */
export const SHELL_SCRIPT = `<script>
(function(){
  var d=document,b=d.getElementById("mnav-btn"),m=d.getElementById("mnav"),k=d.getElementById("mnav-dim"),h=d.querySelector(".hdr");
  if(!b||!m||!k||!h)return;
  function isO(){return b.getAttribute("aria-expanded")==="true"}
  function set(o,back){
    b.setAttribute("aria-expanded",o?"true":"false");
    b.setAttribute("aria-label",o?"Tutup menu navigasi":"Buka menu navigasi");
    if(o)m.removeAttribute("inert");else m.setAttribute("inert","");
    m.classList.toggle("open",o);k.classList.toggle("open",o);
    if(o)h.setAttribute("data-menu-open","");else h.removeAttribute("data-menu-open");
    d.documentElement.style.overflow=o?"hidden":"";
    if(o){var a=m.querySelector("a");if(a)a.focus({preventScroll:true})}else if(back)b.focus();
  }
  b.addEventListener("click",function(){set(!isO())});
  d.addEventListener("pointerdown",function(e){if(isO()&&!m.contains(e.target)&&!b.contains(e.target))set(false)});
  d.addEventListener("keydown",function(e){if(e.key==="Escape"&&isO()){e.preventDefault();set(false,true)}});
  m.addEventListener("click",function(e){if(e.target.closest("a"))set(false)});
  m.addEventListener("focusout",function(e){var t=e.relatedTarget;if(isO()&&t&&!m.contains(t)&&t!==b)set(false)});
  addEventListener("pageshow",function(){if(isO())set(false)});
  var lift=function(){h.toggleAttribute("data-float",scrollY>8)};lift();addEventListener("scroll",lift,{passive:true});
  var hero=d.querySelector(".hero"),tc=d.querySelector("meta[name=theme-color]"),SKY={pagi:"#c5ddff",siang:"#9ec9ff",sore:"#ffce9e",malam:"#08123d"};
  if(hero&&tc){
    var paint=function(){var top=scrollY<9,day=hero.getAttribute("data-day");h.toggleAttribute("data-top",top);h.setAttribute("data-sky",day);tc.content=top?SKY[day]:"#ffffff";d.documentElement.style.backgroundColor=top?SKY[day]:"#0a1a52"};
    paint();addEventListener("scroll",paint,{passive:true});new MutationObserver(paint).observe(hero,{attributes:true,attributeFilter:["data-day"]});
  }
  var x=d.querySelector(".dmore");
  if(x){var dt=0,ho=0,ht=0,sm=x.firstElementChild;x.addEventListener("pointerenter",function(e){if(e.pointerType==="mouse"){clearTimeout(dt);if(!x.open){x.open=true;ho=1;ht=Date.now()}}});x.addEventListener("pointerleave",function(e){if(e.pointerType==="mouse"&&ho){clearTimeout(dt);dt=setTimeout(function(){x.open=false;ho=0},120)}});sm.addEventListener("click",function(e){if(ho&&Date.now()-ht<350){e.preventDefault();ho=0}else ho=0});d.addEventListener("pointerdown",function(e){if(!x.contains(e.target)){clearTimeout(dt);x.open=false;ho=0}});x.addEventListener("keydown",function(e){if(e.key==="Escape"&&x.open){clearTimeout(dt);x.open=false;ho=0;sm.focus()}});x.addEventListener("focusout",function(e){if(e.relatedTarget&&!x.contains(e.relatedTarget)){clearTimeout(dt);x.open=false;ho=0}})}
  var mq=matchMedia("(min-width:1100px)");
  if(mq.addEventListener)mq.addEventListener("change",function(e){if(e.matches&&isO())set(false)});
})();
(function(){
  var d=document,ours=new WeakSet(),wrapped=new WeakSet(),self=false;
  function isF(t){return t&&typeof t.setCustomValidity==="function"&&"validity" in t}
  function name(el){var l=el.labels&&el.labels[0];return((el.getAttribute("data-validity-label")||(l?l.textContent:"")||el.getAttribute("aria-label")||"").replace(/\\s+/g," ").replace(/[*:]+\\s*$/,"").trim()).slice(0,60)}
  function msg(el){
    var v=el.validity,k=el.tagName==="SELECT"?"select":el.tagName==="TEXTAREA"?"textarea":(el.type||"text"),n=name(el),x=n?" "+n:" ini";
    if(v.valueMissing){
      if(el.getAttribute("data-msg-missing"))return el.getAttribute("data-msg-missing");
      if(k==="checkbox")return"Centang kotak ini untuk melanjutkan.";
      if(k==="radio")return n?"Pilih salah satu "+n+".":"Pilih salah satu opsi.";
      if(k==="select")return n?"Pilih "+n+" terlebih dahulu.":"Pilih salah satu opsi terlebih dahulu.";
      return"Kolom"+x+" wajib diisi.";
    }
    var inv=el.getAttribute("data-msg-invalid");if(inv)return inv;
    if(v.badInput)return k==="number"?"Masukkan angka yang valid.":"Isian belum valid.";
    if(v.typeMismatch)return k==="email"?"Format email belum benar (contoh: nama@domain.com).":k==="url"?"Masukkan alamat URL lengkap (diawali https://).":"Format isian belum sesuai.";
    if(v.patternMismatch){var p=el.getAttribute("placeholder");return"Format"+x+" belum sesuai"+(p?" (contoh: "+p+")":"")+"."}
    if(v.tooLong)return"Maksimal "+el.maxLength+" karakter.";
    if(v.tooShort)return"Minimal "+el.minLength+" karakter.";
    if(v.rangeUnderflow)return"Nilai minimal "+el.min+".";
    if(v.rangeOverflow)return"Nilai maksimal "+el.max+".";
    if(v.stepMismatch)return"Masukkan kelipatan "+(el.step||"1")+".";
    return"Isian belum valid.";
  }
  function put(el,s){if(!wrapped.has(el)){var n=el.setCustomValidity;el.setCustomValidity=function(m){if(!self)ours.delete(el);return n.call(el,m)};wrapped.add(el)}self=true;try{el.setCustomValidity(s)}finally{self=false}if(s)ours.add(el);else ours.delete(el)}
  function release(el){if(ours.has(el))put(el,"")}
  d.addEventListener("invalid",function(e){
    var el=e.target;if(!isF(el))return;
    if(el.validity.customError&&!ours.has(el))return;
    release(el);
    if(el.validity.valid){e.preventDefault();return}
    put(el,msg(el));
  },true);
  function edit(e){if(isF(e.target))release(e.target)}
  d.addEventListener("input",edit,true);d.addEventListener("change",edit,true);
  d.addEventListener("click",function(e){var t=e.target,btn=t&&t.closest?t.closest("button,input[type=submit]"):null;if(btn&&btn.form&&btn.type==="submit")[].forEach.call(btn.form.elements,function(x){if(isF(x))release(x)})},true);
})();
</script>`

/** Owner SEO convention: rendered `<title>` is 55–70 chars with ` - {Brand}` suffix. */
export function fitTitle(stem: string, brand: string): string {
  const suffix = ` - ${brand}`
  let s = stem.trim()
  if (s.length + suffix.length > 70) {
    const maxStem = Math.max(20, 70 - suffix.length)
    s = s.slice(0, maxStem).replace(/\s+\S*$/, "").trim()
  }
  let full = `${s}${suffix}`
  if (full.length < 55) {
    const pad = " untuk Loket Pengiriman"
    if (`${s}${pad}${suffix}`.length <= 70) full = `${s}${pad}${suffix}`
  }
  return full
}

function buildJsonLd(path: string, meta: BrandPageMeta, host: string, brand: string, legal: Legal | null, gerai: ListedGerai[]): string {
  const origin = `https://${host}`
  const canonical = `${origin}${path === "/" ? "/" : path}`
  const contact = contactOf(legal)
  const org: Record<string, unknown> = {
    "@type": "Organization",
    "@id": `${origin}/#organization`,
    name: brand,
    alternateName: "Gerai Express",
    url: `${origin}/`,
    description: "Aplikasi agen multi ekspedisi untuk toko yang membuka loket kirim paket di Indonesia.",
    areaServed: "ID",
    logo: {
      "@type": "ImageObject",
      url: `${origin}/logo-192.png`,
      width: 192,
      height: 192,
    },
    ...(legal?.legal_name ? { legalName: legal.legal_name } : {}),
    email: contact.email,
    sameAs: SOCIAL_LINKS.map(([, , url]) => url),
    contactPoint: { "@type": "ContactPoint", contactType: "customer support", telephone: `+${contact.intl}`, email: contact.email, areaServed: "ID", availableLanguage: "id" },
  }

  const graph: Array<Record<string, unknown>> = [org]
  if (path === "/") {
    graph.push(
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        name: brand,
        alternateName: ["Gerai Express", "Aplikasi Kasir GeraiExpress"],
        url: `${origin}/`,
        inLanguage: "id-ID",
        publisher: { "@id": `${origin}/#organization` },
      },
      {
        "@type": "SoftwareApplication",
        name: brand,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Aplikasi kasir agen multi ekspedisi",
        operatingSystem: "Web, Windows, macOS, Android",
        description: meta.description,
        url: `${origin}/`,
        image: `${origin}${ogPath(meta)}`,
        inLanguage: "id-ID",
        // Rp 0 is the standard plan as shown in the pricing block of this same page.
        offers: { "@type": "Offer", price: "0", priceCurrency: "IDR", url: `${origin}/biaya-dan-paket` },
        featureList: ["Cek ongkir sembilan ekspedisi", "Terbit dan cetak resi thermal", "Kiriman COD dan Non-COD", "Paket massal Excel dan CSV", "Surat Jalan pickup kurir", "Meja Retur", "Rekonsiliasi kas loket per resi"],
        publisher: { "@id": `${origin}/#organization` },
      },
    )
  } else {
    const a = meta.article
    graph.push(a ? {
      // `Article` is the type Google documents; its subtypes (TechArticle, HowTo) have no result of their own.
      "@type": "Article",
      "@id": `${canonical}#article`,
      mainEntityOfPage: canonical,
      headline: a.headline,
      description: meta.description,
      inLanguage: "id-ID",
      image: [...(a.shot ? [a.shot] : []), ogPath(meta)].map((p) => origin + p),
      datePublished: wib(a.published),
      dateModified: wib(a.modified),
      author: { "@type": "Organization", "@id": `${origin}/#organization`, name: brand, url: `${origin}/` },
      publisher: { "@id": `${origin}/#organization` },
    } : {
      "@type": path === MITRA ? "CollectionPage" : meta.type ?? "WebPage",
      "@id": canonical,
      ...(path === MITRA && gerai.length ? { mainEntity: { "@id": `${canonical}#daftar` } } : {}),
      url: canonical,
      name: meta.crumb,
      description: meta.description,
      inLanguage: "id-ID",
      isPartOf: { "@id": `${origin}/#website` },
      publisher: { "@id": `${origin}/#organization` },
      ...(meta.updated ? { dateModified: wib(meta.updated) } : {}),
    }, ...(path === MITRA && gerai.length ? [{
      "@type": "ItemList",
      "@id": `${canonical}#daftar`,
      numberOfItems: gerai.length,
      itemListElement: gerai.map((g, i) => ({ "@type": "ListItem", position: i + 1, name: g.name, url: g.url })),
    }] : []), {
      "@type": "BreadcrumbList",
      itemListElement: meta.parent
        ? [
            { "@type": "ListItem", position: 1, name: "Beranda", item: `${origin}/` },
            { "@type": "ListItem", position: 2, name: meta.parent.crumb, item: `${origin}${meta.parent.path}` },
            { "@type": "ListItem", position: 3, name: meta.crumb, item: canonical },
          ]
        : [
            { "@type": "ListItem", position: 1, name: "Beranda", item: `${origin}/` },
            { "@type": "ListItem", position: 2, name: meta.crumb, item: canonical },
          ],
    })
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")
}

export function renderShell(o: {
  path: string
  meta: BrandPageMeta
  host: string
  appOrigin: string
  directoryOrigin: string
  legal: Legal | null
  body: string
  script?: string
  noindex?: boolean
  gerai?: ListedGerai[]
}): string {
  const l = o.legal
  const brand = l?.brand_name || "GeraiExpress"
  const publisher = l?.legal_name || brand
  const contact = contactOf(l)
  const title = o.meta.brandFirst ? `${brand}: ${o.meta.titleStem}` : fitTitle(o.meta.titleStem, brand)
  const canonical = `https://${o.host}${o.path === "/" ? "/" : o.path}`
  const origin = `https://${o.host}`
  const legalLines = [
    l?.legal_name,
    l?.nib ? `NIB ${l.nib}` : null,
    l?.pse_registration_number ? `Terdaftar PSE ${l.pse_registration_number}` : null,
    l?.registered_address,
  ].filter(Boolean) as string[]

  const breadcrumbHtml =
    o.path === "/"
      ? ""
      : o.meta.parent
        ? `<nav class="wrap crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Beranda</a></li><li aria-hidden="true">/</li><li><a href="${e(o.meta.parent.path)}">${e(o.meta.parent.crumb)}</a></li><li aria-hidden="true">/</li><li aria-current="page">${e(o.meta.crumb)}</li></ol></nav>`
        : `<nav class="wrap crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Beranda</a></li><li aria-hidden="true">/</li><li aria-current="page">${e(o.meta.crumb)}</li></ol></nav>`
  const navCur = (h: string) => (o.path === h || (h === "/panduan" && o.path.startsWith("/panduan/")) ? ' aria-current="page"' : "")

  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${o.path === "/" ? '<meta name="theme-color" content="#c5ddff">' : ""}<script>document.documentElement.className="js"</script>${o.path === "/" ? HERO_WHOLE : ""}
<title>${e(title)}</title>
<meta name="description" content="${e(o.meta.description)}">
<meta name="author" content="${e(brand)}">
<meta name="publisher" content="${e(publisher)}">
<link rel="canonical" href="${e(canonical)}">
<link rel="icon" href="/favicon.ico?v=2" sizes="48x48">
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
${o.noindex ? '<meta name="robots" content="noindex">' : '<meta name="robots" content="max-image-preview:large">'}
<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(o.meta.description)}">
<meta property="og:type" content="${o.meta.article ? "article" : "website"}">
<meta property="og:url" content="${e(canonical)}">
<meta property="og:site_name" content="${e(brand)}">
<meta property="og:locale" content="id_ID">
${OG_TYPES.map((type) => `<meta property="og:image" content="${e(origin + ogPath(o.meta, type))}">
<meta property="og:image:type" content="image/${type === "jpg" ? "jpeg" : type}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${e(o.meta.ogAlt)}">`).join("\n")}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${e(origin + ogPath(o.meta, "jpg"))}">
<meta name="twitter:image:alt" content="${e(o.meta.ogAlt)}">${o.meta.article ? `
<meta property="article:published_time" content="${wib(o.meta.article.published)}">
<meta property="article:modified_time" content="${wib(o.meta.article.modified)}">` : ""}
<script type="application/ld+json">${buildJsonLd(o.path, o.meta, o.host, brand, l, o.gerai ?? [])}</script>
<style>${BRAND_CSS}${o.path === "/" ? STREET_CSS : ""}${STAGE_CSS}${pageCss(o.path)}</style></head><body${o.path === "/" ? ' data-home="1"' : ""}>
${WORDMARK_SYMBOL}
<a class="skip" href="#konten-utama">Langsung ke isi utama</a>
<header class="hdr"${o.path === "/" ? ' data-top data-sky="pagi"' : ""}><div class="wrap top">
<a class="brand" href="/" aria-label="${e(brand)}, by Mengantar, ke beranda">${wordmark(28)}<span class="brand-by">by Mengantar</span></a>
<nav class="dnav" aria-label="Menu utama">${PRIMARY_NAV.map(([h, t]) => `<a href="${h}"${navCur(h)}>${e(t)}</a>`).join("")}<details class="dmore"><summary>Lainnya</summary><div class="dm-p"><svg class="dm-tip" width="32" height="10" viewBox="0 0 32 10" aria-hidden="true"><path d="M0 10C9 10 12 1 16 1s7 9 16 9Z" fill="#fff"/></svg>${MORE_GROUPS.map((g) => `<div class="dm-g">${g.filter(([h]) => h !== MITRA || l?.any_listed).map(([h, t, i]) => `<div class="dm-r"><span class="r-i">${icon(i, 18)}</span><a href="${h}"${navCur(h)}>${e(t)}</a></div>`).join("")}</div>`).join("")}</div></details></nav>
<div class="hact">
<a class="login-lk" href="${e(o.appOrigin)}/masuk">Masuk</a>
<a class="cta sm" href="${e(o.appOrigin)}/daftar">Daftar<span> Gerai</span></a>
<button type="button" id="mnav-btn" class="hround burger" aria-label="Buka menu navigasi" aria-expanded="false" aria-controls="mnav"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path class="bar bar-t" d="M4 7H16" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/><path class="bar bar-b" d="M4 13H16" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/></svg></button>
<a class="hround nojs-menu" href="#peta-situs" aria-label="Lihat semua halaman"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 7H16M4 13H16" stroke="currentColor" stroke-width="1.7" stroke-linecap="square"/></svg></a>
</div>
</div></header>
<div id="mnav-dim" class="mnav-dim" aria-hidden="true"></div>
<nav id="mnav" class="mnav" aria-label="Menu navigasi" inert>
<ul>${MENU_ROWS.map(([h, t, i]) => `<li><a href="${h}"${navCur(h)}><span class="r-i">${icon(i)}</span>${e(t)}</a></li>`).join("")}</ul>
<div class="mnav-more">${moreNav(l).filter(([h]) => h !== "/panduan").map(([h, t]) => `<a href="${h}"${navCur(h)}>${e(t)}</a>`).join("")}</div>
<div class="mnav-foot"><a class="mnav-sec" href="${e(o.appOrigin)}/masuk">${icon("user")}Masuk</a><a class="cta" href="${e(o.appOrigin)}/daftar">Daftar Gerai</a></div>
</nav>
${breadcrumbHtml}
<main id="konten-utama">${o.body}</main>
<footer class="ftr"><svg class="awn" width="100%" height="30" aria-hidden="true"><defs><pattern id="awn-p" width="96" height="30" patternUnits="userSpaceOnUse"><path d="M0 0h48v14a24 14 0 0 1-48 0z" fill="#2e47ba"/><path d="M48 0h48v14a24 14 0 0 1-48 0z" fill="#fff"/></pattern></defs><rect width="100%" height="30" fill="url(#awn-p)"/></svg>
<div class="wrap">
<div class="fgrid">
<div class="fbrand"><a class="brand" href="/" aria-label="${e(brand)}, by Mengantar, ke beranda">${wordmark(40)}<span class="brand-by">by Mengantar</span></a>
<p class="fbrand-p">Aplikasi agen multi ekspedisi untuk toko, sembilan ekspedisi dari satu meja.</p>
<ul class="fcontact" aria-label="Kontak"><li><a href="tel:+${contact.intl}">${icon("call", 18)}<span>${e(contact.phone)}</span></a></li><li><a href="https://wa.me/${contact.intl}" rel="noopener">${whatsappMark(18)}<span>WhatsApp</span></a></li><li><a href="mailto:${e(contact.email)}">${icon("mail", 18)}<span>${e(contact.email)}</span></a></li></ul>
<ul class="fsoc" aria-label="Media sosial">${SOCIAL_LINKS.map(([k, t, url]) => `<li><a href="${url}" target="_blank" rel="noopener" aria-label="${t} GeraiExpress" title="${t}">${socialMark(k, 22)}</a></li>`).join("")}</ul></div>
<nav class="fcol" id="peta-situs" aria-labelledby="ft-produk"><h2 id="ft-produk">Aplikasi</h2><ul>
${PRIMARY_NAV.map(([h, t]) => `<li><a href="${h}">${e(t)}</a></li>`).join("\n")}
</ul></nav>
<nav class="fcol" aria-labelledby="ft-mitra"><h2 id="ft-mitra">Jadi Mitra</h2><ul>
<li><a href="/cara-kerja">Cara Kerja</a></li>
<li><a href="/jenis-usaha">Jenis Usaha</a></li>
<li><a href="/tentang-kami">Tentang Kami</a></li>
${l?.any_listed ? `<li><a href="${MITRA}">Gerai Mitra</a></li>
` : ""}<li><a href="${e(o.appOrigin)}/daftar">Daftar Gerai</a></li>
<li><a href="${e(o.appOrigin)}/masuk">Masuk</a></li>
</ul></nav>
<nav class="fcol fcol-w" aria-labelledby="ft-bantuan"><h2 id="ft-bantuan">Bantuan</h2><ul>
<li><a href="/panduan">Panduan Pakai</a></li>
<li><a href="/tanya-jawab">Tanya Jawab</a></li>
<li><a href="/hubungi-kami">Hubungi Kami</a></li>
<li><a href="/status">Status Layanan</a></li>
<li><a href="/pembaruan">Pembaruan</a></li>
${l?.any_listed ? `<li><a href="${e(o.directoryOrigin)}/">Gerai Terdekat</a></li>
` : ""}</ul></nav>
</div>
<div class="flegal">
<p>© ${new Date().getUTCFullYear()} ${e(brand)}</p>
<nav aria-label="Legal"><a href="/ketentuan">Ketentuan Layanan</a><a href="/privasi">Kebijakan Privasi</a><a href="/hubungi-kami#pengaduan">Pengaduan Konsumen</a></nav>
${legalLines.length ? `<p class="fco">${legalLines.map(e).join(" · ")}</p>` : ""}
</div>
</div></footer>${SHELL_SCRIPT}${o.script ?? ""}${STAGE_SCRIPT}</body></html>`
}
