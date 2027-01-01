#!/usr/bin/env node
// Share pictures of the guides: apps/web-app/public/og/panduan-<id>.webp and .jpg, 1200×630.
//   node scripts/panduan/og.mjs            (needs Chrome and the Noto Sans font; no server)
// Title, drawing and group colour are read from apps/worker/src/brand/panduan.ts, so run it after a title changes.
// WhatsApp may show only the middle square: wordmark, title and the guide's drawing stay inside the middle 630 px, and the
// run fails when a title does not fit there. Same input and same Chrome give the same pictures.
/* global document, Image -- used only inside page.evaluate() callbacks, which run in the browser */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { chromium } from "@playwright/test"

const root = new URL("../../", import.meta.url).pathname
const pub = `${root}apps/web-app/public`
const out = `${pub}/og`
const MAX_JPG_KB = 120
const TITLE_W = 580 // inside the middle square of 630 px
const TITLE_H = 232
mkdirSync(out, { recursive: true })

const src = readFileSync(`${root}apps/worker/src/brand/panduan.ts`, "utf8")
const css = readFileSync(`${root}apps/worker/src/brand/styles.ts`, "utf8")
const titles = [...src.matchAll(/^ {4}id: "([a-z-]+)",\n[\s\S]*?^ {4}title: "([^"]+)",/gm)].map(([, id, title]) => ({ id, title }))
const groups = [...src.matchAll(/^ {2}\{ id: "(\w+)", label: [^\n]* ids: \[([^\]]+)\]/gm)].map(([, id, ids]) => ({ id, ids: [...ids.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]) }))
const art = Object.fromEntries([...(/const ART: [^\n]+\n([\s\S]*?)\n\}/.exec(src)?.[1] ?? "").matchAll(/"?([a-z-]+)"?: "([a-z-]+)"/g)].map(([, id, file]) => [id, file]))
const guides = titles.map((g) => ({ ...g, art: art[g.id], tint: new RegExp(`\\.gt-${groups.find((x) => x.ids.includes(g.id))?.id}\\{--gt:(#\\w+)`).exec(css)?.[1] }))
// Brand pages that share this look.
const pages = [
  { id: "gerai-terdekat", file: "gerai-terdekat", title: "Gerai kirim paket terdekat", art: "motor", tint: "#dceaff" },
  { id: "status", file: "status", title: "Status layanan hari ini", art: "laptop", tint: "#dceaff" },
  { id: "pembaruan", file: "pembaruan", title: "Yang baru di GeraiExpress", art: "hp", tint: "#dceaff" },
]
const listed = groups.flatMap((g) => g.ids).length
if (!guides.length || guides.length !== listed || guides.some((g) => !g.art || !g.tint)) throw new Error(`panduan.ts was not read completely: ${guides.length} titles, ${listed} listed`)

const svg = (path) => `data:image/svg+xml;base64,${readFileSync(`${pub}/${path}.svg`).toString("base64")}`
const html = (g) => `<!doctype html><style>*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;position:relative;overflow:hidden;background:linear-gradient(180deg,#fff 0,${g.tint} 78%);font-family:"Noto Sans",sans-serif}
.desk{position:absolute;inset:auto 0 0;height:156px;background:linear-gradient(180deg,#f3dfba 0 58%,#0b4fe3 58% 63%,#012676 63%)}
img{position:absolute;display:block}
.keeper{left:-26px;bottom:112px;width:390px}
.things{right:40px;bottom:66px;width:230px}
.logo{left:465px;top:40px;width:270px}
h1{position:absolute;left:${(1200 - TITLE_W) / 2}px;top:104px;width:${TITLE_W}px;height:${TITLE_H}px;display:grid;place-content:center;text-align:center;text-wrap:balance;font-weight:700;line-height:1.14;letter-spacing:-.02em;color:#012676}
.art{left:490px;bottom:72px;width:220px}</style>
<img class="keeper" src="${svg("tokoh/i")}"><div class="desk"></div>
<img class="things" src="${svg(g.art === "paket" ? "benda/printer-label" : "benda/paket")}">
<img class="logo" src="${svg("logo")}"><h1><span>${g.title}</span></h1><img class="art" src="${svg(`benda/${g.art}`)}">`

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
for (const g of [...guides, ...pages, ...scenes]) {
  await page.setContent(g.scene ? sceneHtml(g) : html(g))
  const size = await page.evaluate(async ({ w, h, fixed }) => {
    await document.fonts.ready
    await Promise.all([...document.images].map((i) => i.decode()))
    if (fixed) return fixed
    const box = document.querySelector("h1")
    const text = box.firstElementChild
    for (let px = 68; px >= 44; px -= 2) {
      box.style.fontSize = `${px}px`
      const r = text.getBoundingClientRect()
      if (r.width <= w && r.height <= h) return px
    }
    return 0
  }, { w: TITLE_W, h: TITLE_H, fixed: g.scene ? 84 : 0 })
  if (!size) throw new Error(`${g.id}: the title does not fit the middle square: ${g.title}`)
  const jpg = await page.screenshot({ type: "jpeg", quality: g.scene ? 82 : 88 })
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
  writeFileSync(`${out}/${g.file ?? `panduan-${g.id}`}.jpg`, jpg)
  writeFileSync(`${out}/${g.file ?? `panduan-${g.id}`}.webp`, Buffer.from(webp, "base64"))
  console.log(`${g.id.padEnd(20)} title ${size} px, jpg ${Math.round(jpg.length / 1024)} KB, webp ${Math.round(webp.length * 0.75 / 1024)} KB`)
}
await browser.close()
