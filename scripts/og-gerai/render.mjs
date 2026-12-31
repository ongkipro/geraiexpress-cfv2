// Pictures for shared links of a gerai that has no photo and no logo yet: one per accent colour, no name and no platform
// brand (custom domains are white-label). Run: node scripts/og-gerai/render.mjs (needs Chrome).
import { mkdirSync, readFileSync } from "node:fs"
import { chromium } from "@playwright/test"

const out = new URL("../../apps/web-app/public/og-gerai/", import.meta.url).pathname
mkdirSync(out, { recursive: true })
const source = readFileSync(new URL("../../packages/domain/src/situs/index.ts", import.meta.url), "utf8")
const colors = [...source.matchAll(/^ {2}(\w+): \{ label: "\w+", ac: "(#\w{6})", dark: "#\w{6}", tint: "(#\w{6})" \}/gm)].map(([, key, ac, tint]) => ({ key, ac, tint }))
if (colors.length !== 6) throw new Error(`expected 6 colours, found ${colors.length}`)
const parcel = (x, y, w, h, fill) => `<g transform="translate(${x} ${y})"><rect width="${w}" height="${h}" rx="10" fill="${fill}"/><rect x="${w / 2 - 12}" width="24" height="${Math.min(44, h / 2)}" fill="#000" opacity=".12"/><rect x="16" y="${h - 46}" width="${w * 0.42}" height="30" rx="5" fill="#fff"/><path d="M24 ${h - 35}h${w * 0.28}M24 ${h - 26}h${w * 0.18}" stroke="#64748B" stroke-width="3" stroke-linecap="round"/></g>`
const browser = await chromium.launch({ channel: "chrome" })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
for (const c of colors) {
  await page.setContent(`<style>*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;background:${c.tint};font-family:Arial,"Liberation Sans",sans-serif;color:#0B1220;position:relative;overflow:hidden}
h1{position:absolute;left:80px;top:205px;font-size:84px;line-height:1.05;letter-spacing:-.02em}p{position:absolute;left:80px;top:425px;font-size:36px;color:#334155}
;color:#fff;font-size:32px;padding:18px 34px;border-radius:99px}svg{position:absolute;right:0;top:0}</style>
<h1>Kirim paket<br>di sini</h1><p>Cek ongkir dan cek resi</p>
<svg width="600" height="630" viewBox="0 0 600 630" fill="none"><rect x="40" y="455" width="560" height="175" fill="#fff"/><rect x="20" y="430" width="580" height="30" rx="15" fill="${c.ac}"/>
${parcel(90, 270, 190, 160, c.ac)}${parcel(300, 310, 200, 120, "#FFFFFF")}${parcel(330, 205, 140, 105, "#FFE066")}${parcel(515, 240, 150, 190, "#CBD5E1")}</svg>`)
  await page.screenshot({ path: `${out}${c.key}.jpg`, type: "jpeg", quality: 84 })
}
await browser.close()
