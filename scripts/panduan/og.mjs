#!/usr/bin/env node
// Share pictures, 1200×630, as .webp and .jpg: apps/web-app/public/og/<page>, og/panduan-<id> and og-gerai/<colour>.jpg.
//   node scripts/panduan/og.mjs [id …]     (needs Chrome and the Noto Sans font; no server; ids draw only those)
// A painted scene from scripts/panduan/art (agy, 2027-01-02) on the right, real text on the left. Titles of the guides are
// read from apps/worker/src/brand/panduan.ts, so run it after a title changes; it fails when a title does not fit.
/* global document, Image -- used only inside page.evaluate() callbacks, which run in the browser */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { chromium } from "@playwright/test"

const root = new URL("../../", import.meta.url).pathname
const pub = `${root}apps/web-app/public`
const out = `${pub}/og`
const MAX_JPG_KB = 180
const TITLE_W = 510
const TITLE_H = 250
mkdirSync(out, { recursive: true })

const src = readFileSync(`${root}apps/worker/src/brand/panduan.ts`, "utf8")
const titles = [...src.matchAll(/^ {4}id: "([a-z-]+)",\n[\s\S]*?^ {4}title: "([^"]+)",/gm)].map(([, id, title]) => ({ id, title }))
const groups = [...src.matchAll(/^ {2}\{ id: "(\w+)", label: [^\n]* ids: \[([^\]]+)\]/gm)].map(([, id, ids]) => ({ id, ids: [...ids.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]) }))
// One scene per topic; the title tells the guides apart.
const SCENE = {
  daftar: "daftar", "aktifkan-mengantar": "hp-aktif", persiapan: "status", mengenal: "masuk",
  "cek-ongkir": "timbang", kirim: "serah", cod: "cod", "cod-fiktif": "cek-masalah", "pengirim-baru": "serah", "penerima-baru": "layar", massal: "massal", cetak: "cetak", "cetak-massal": "cetak",
  "bayar-batal": "kas", pickup: "pickup", lacak: "antar", "cek-resi": "antar", retur: "retur", kendala: "cek-masalah", tiket: "hubungi-kami", "banding-berat": "timbang",
  "shift-kas": "kas", keuangan: "kas", "layar-pelanggan": "layar", "kontak-penerima": "hp-aktif",
  "ekspedisi-aktif": "pickup", packing: "packing", "privasi-label": "cetak", "situs-gerai": "situs", "domain-sendiri": "situs", "keamanan-akun": "privasi", notifikasi: "hp-aktif",
}
const guides = titles.map((g) => ({ ...g, scene: SCENE[g.id], file: `panduan-${g.id}`, sub: "[Panduan Kasir]" }))
// `[..]` gets the yellow marker.
const pages = [
  { id: "status", title: "Status Layanan [Hari Ini]" },
  { id: "pembaruan", title: "[Yang Baru] di GeraiExpress" },
  { id: "tanya-jawab", title: "[Tanya Jawab] Agen Ekspedisi" },
  { id: "tentang-kami", title: "Tentang [GeraiExpress]" },
  { id: "hubungi-kami", title: "[Hubungi] Tim GeraiExpress" },
  { id: "ketentuan", title: "[Ketentuan] Layanan" },
  { id: "privasi", title: "Kebijakan [Privasi]" },
  // The two app pages a visitor may find in search (DEC-400).
  { id: "masuk", title: "[Masuk] ke Dashboard Gerai" },
  { id: "daftar", title: "[Daftar] Gerai Ekspedisi" },
  { id: "gerai-terdekat", title: "Agen Ekspedisi [Terdekat]", scene: "tentang-kami" },
].map((g) => ({ scene: g.id, file: g.id, key: `halaman-${g.id}`, ...g }))
// A gerai without a photo or logo: its own colour, never our name.
const colors = [...readFileSync(`${root}packages/domain/src/situs/index.ts`, "utf8").matchAll(/^ {2}(\w+): \{ label: "\w+", ac: "(#\w+)", dark: "(#\w+)"/gm)]
const gerai = colors.map(([, id, ac, dark]) => ({ id: `gerai-${id}`, file: `../og-gerai/${id}`, scene: "serah", title: "Kirim Paket di Sini", sub: "Cek ongkir dan cek resi", ac, dark, jpgOnly: true }))
const listed = groups.flatMap((g) => g.ids).length
if (!guides.length || guides.length !== listed || guides.some((g) => !g.scene) || colors.length !== 6) throw new Error(`panduan.ts was not read completely: ${guides.length} titles, ${listed} listed`)

const svg = (path) => `data:image/svg+xml;base64,${readFileSync(`${pub}/${path}.svg`).toString("base64")}`
const painted = (name) => `data:image/webp;base64,${readFileSync(`${root}scripts/panduan/art/${name}.webp`).toString("base64")}`
const mark = (text) => text.replace(/\[(.+?)\]/g, '<b class="mk">$1</b>')
const html = (g) => `<!doctype html><style>*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;position:relative;overflow:hidden;background:#dcebff url(${painted(g.scene)}) ${g.ac ? "64px" : "0"} 0/1200px 630px;font-family:"Noto Sans",sans-serif;color:${g.ac ? "#fff" : "#012676"}}
.veil{position:absolute;inset:0;background:${g.ac ? `linear-gradient(120deg,${g.dark},${g.ac});clip-path:ellipse(700px 760px at -40px 50%)` : "linear-gradient(90deg,rgba(226,239,255,.94) 0,rgba(234,244,255,.86) 40%,rgba(240,246,255,.3) 54%,rgba(255,255,255,0) 64%)"}}
.logo{position:absolute;left:64px;top:56px;width:216px}
.by{position:absolute;left:66px;top:98px;font-size:15px;font-weight:600;color:#24395e}
.copy{position:absolute;left:64px;top:${g.ac ? 64 : 140}px;bottom:64px;width:${TITLE_W}px;display:grid;align-content:center;justify-items:start;gap:24px}
h1{max-height:${TITLE_H}px;font-weight:700;line-height:1.16;letter-spacing:-.022em;text-wrap:balance}
p{font-size:28px;font-weight:600}
.mk{position:relative;isolation:isolate;font-weight:inherit;white-space:nowrap}
.mk::before{content:"";position:absolute;z-index:-1;inset:12% -.16em -2% -.12em;background:#ffe66b;clip-path:polygon(1.5% 20%,9% 11%,27% 13%,46% 6%,68% 9%,87% 2%,98.5% 7%,97.4% 21%,100% 33%,98% 47%,99.4% 61%,97% 76%,98.6% 90%,82% 94%,61% 91%,39% 98%,18% 94%,2.5% 99%,.6% 84%,2.2% 69%,0 55%,1.7% 38%)}</style>
<div class="veil"></div>${g.ac ? "" : `<img class="logo" src="${svg("logo")}"><div class="by">by Mengantar</div>`}
<div class="copy"><h1><span>${mark(g.title)}</span></h1>${g.sub ? `<p>${mark(g.sub)}</p>` : ""}</div>`

// A painted scene (agy, 2027-01-01) with the title and the real courier logos set on its calm blue side.
const sceneHtml = (g) => `<!doctype html><style>*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;position:relative;overflow:hidden;background:#0b4fe3 url(data:image/webp;base64,${readFileSync(`${root}scripts/panduan/art/${g.scene}.webp`).toString("base64")}) 50% 60%/cover;font-family:"Noto Sans",sans-serif;color:#fff}
.logo{position:absolute;left:56px;top:46px;width:232px;filter:brightness(0) invert(1)}
h1{position:absolute;left:56px;top:118px;width:520px;font-weight:800;font-size:60px;line-height:1.12;letter-spacing:-.02em}
h1 b{position:relative;isolation:isolate;display:inline-block;margin:0 0 20px -4px;padding:0 14px 4px;font-size:84px;line-height:1.1;color:#012676}
h1 b::before{content:"";position:absolute;z-index:-1;inset:6px -6px -10px;background:#ffe66b;clip-path:polygon(1.5% 10%,27% 5%,46% 1%,68% 4%,98.5% 1%,97.4% 21%,100% 40%,98% 61%,99.4% 78%,97% 96%,61% 94%,39% 100%,2.5% 97%,.6% 74%,2.2% 50%,0 30%)}
h1 span{display:block}
.logos{position:absolute;left:56px;bottom:46px;width:464px;padding:20px 24px;display:grid;grid-template-columns:repeat(3,1fr);gap:16px 24px;place-items:center;border-radius:22px;background:#fff;box-shadow:0 20px 40px -16px rgba(0,16,60,.6)}
.logos img{height:31px;max-width:116px;object-fit:contain}</style>
<img class="logo" src="${svg("logo")}"><h1><span><b>${g.title[0]}</b>${g.title.slice(1).map((t) => `<br>${t}`).join("")}</span></h1>
<div class="logos">${g.logos.map((l) => `<img src="${svg(`couriers/${l}`)}">`).join("")}</div>`
const scenes = [
  { id: "cek-ongkir", file: "cek-ongkir", scene: "kurir-motor", title: ["Cek Ongkir", "dan Tarif", "Pengiriman"], logos: ["jne", "jt", "sicepat", "sap", "pos", "spx", "idexpress", "lion", "anteraja"] },
]

const browser = await chromium.launch({ channel: "chrome" })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
const only = process.argv.slice(2)
for (const g of [...guides, ...pages, ...scenes, ...gerai].filter((g) => !only.length || only.includes(g.key ?? g.id))) {
  await page.setContent(g.logos ? sceneHtml(g) : html(g))
  const size = await page.evaluate(async ({ w, h, fixed }) => {
    await document.fonts.ready
    await Promise.all([...document.images].map((i) => i.decode()))
    if (fixed) return fixed
    const box = document.querySelector("h1")
    const text = box.firstElementChild
    for (let px = 60; px >= 44; px -= 2) {
      box.style.fontSize = `${px}px`
      const r = text.getBoundingClientRect()
      if (r.width <= w && r.height <= h) return px
    }
    return 0
  }, { w: TITLE_W, h: TITLE_H, fixed: g.logos ? 84 : 0 })
  if (!size) throw new Error(`${g.id}: the title does not fit: ${g.title}`)
  const jpg = await page.screenshot({ type: "jpeg", quality: 82 })
  const png = (await page.screenshot()).toString("base64")
  const webp = await page.evaluate(async (png) => {
    const img = new Image()
    img.src = `data:image/png;base64,${png}`
    await img.decode()
    const c = document.createElement("canvas")
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    c.getContext("2d").drawImage(img, 0, 0)
    return c.toDataURL("image/webp", 0.86).split(",")[1]
  }, png)
  if (jpg.length > MAX_JPG_KB * 1024) throw new Error(`${g.id}: jpg is ${Math.round(jpg.length / 1024)} KB`)
  writeFileSync(`${out}/${g.file}.jpg`, jpg)
  if (!g.jpgOnly) writeFileSync(`${out}/${g.file}.webp`, Buffer.from(webp, "base64"))
  console.log(`${g.id.padEnd(20)} title ${size} px, jpg ${Math.round(jpg.length / 1024)} KB, webp ${Math.round(webp.length * 0.75 / 1024)} KB`)
}
await browser.close()
