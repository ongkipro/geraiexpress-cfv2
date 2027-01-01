#!/usr/bin/env node
// Parts of the share picture a gerai gets from its own name, place and colour (apps/worker/src/minisite/kartu.ts):
//   og-gerai/kartu.bin  zlib of 630 rows (one zero byte, then 1200 palette numbers): flat panel, white arc, painted scene
//   og-gerai/huruf.bin  zlib of the letters, one byte per pixel, 0..15
//   og-gerai/kartu.json colours of the scene and the place of every letter
//   node scripts/panduan/kartu.mjs     (needs Chrome, the Noto Sans font and ImageMagick)
// Palette: 0..15 run from the gerai's colour to white, 16..31 from marker yellow to navy, the rest is the scene.
/* global document, OffscreenCanvas -- used only inside page.evaluate() callbacks, which run in the browser */
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { deflateSync } from "node:zlib"
import { chromium } from "@playwright/test"

const root = new URL("../../", import.meta.url).pathname
const out = `${root}apps/web-app/public/og-gerai`
const W = 1200, H = 630, SCENE = 32, COLORS = 200
const CHARS = [...Array(95).keys()].map((i) => String.fromCharCode(32 + i)).join("") + "ÀÁÂÄÇÈÉÊËÌÍÎÏÑÒÓÔÖÙÚÛÜàáâäçèéêëìíîïñòóôöùúûü’‘“”–—·&°"
const SIZES = [[64, 700], [52, 700], [42, 700], [30, 600], [26, 700]]

const scene = `${root}scripts/panduan/art/serah.webp`
// Moved to the right so the panel does not cut the customer; what wraps around lies under the panel.
const rgb = execFileSync("magick", [scene, "-resize", `${W}x${H}^`, "-gravity", "center", "-extent", `${W}x${H}`, "-roll", "+64+0", "+dither", "-colors", String(COLORS), "-depth", "8", "rgb:-"], { maxBuffer: 1 << 24 })
const palette = new Map()
const rows = Buffer.alloc((W + 1) * H)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  // Edge of the panel: an ellipse; then a white arc of 10 px, soft on the side of the panel.
  const edge = -40 + 700 * Math.sqrt(1 - ((y - H / 2) / 760) ** 2) - x
  let v
  if (edge > 0) v = Math.round(15 * Math.max(0, 1 - edge))
  else if (edge > -10) v = 15
  else {
    const i = (y * W + x) * 3, key = (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2]
    if (!palette.has(key)) palette.set(key, SCENE + palette.size)
    v = palette.get(key)
  }
  rows[y * (W + 1) + 1 + x] = v
}
if (SCENE + palette.size > 256) throw new Error(`${palette.size} colours in the scene`)

const browser = await chromium.launch({ channel: "chrome" })
const page = await browser.newPage()
const fonts = await page.evaluate(async ({ sizes, chars }) => {
  await document.fonts.ready
  const bytes = [], sets = {}
  for (const [px, weight] of sizes) {
    const c = new OffscreenCanvas(px * 2, px * 2), g = c.getContext("2d", { willReadFrequently: true })
    g.font = `${weight} ${px}px "Noto Sans"`
    const set = {}
    for (const ch of new Set(chars)) {
      g.clearRect(0, 0, c.width, c.height)
      g.fillText(ch, px / 2, px * 1.3)
      const d = g.getImageData(0, 0, c.width, c.height).data
      let x0 = c.width, x1 = -1, y0 = c.height, y1 = -1
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
      const w = Math.max(0, x1 - x0 + 1), h = w ? y1 - y0 + 1 : 0
      // place in the file, width, height, offset from the pen and from the baseline, step to the next letter
      set[ch] = [bytes.length, w, h, w ? x0 - px / 2 : 0, w ? Math.round(y0 - px * 1.3) : 0, Math.round((g.measureText(ch).width - (px > 40 ? px * 0.018 : 0)) * 100) / 100]
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) bytes.push(Math.round(d[((y0 + y) * c.width + x0 + x) * 4 + 3] / 17))
    }
    sets[px] = set
  }
  return { bytes, sets }
}, { sizes: SIZES, chars: CHARS })
await browser.close()
writeFileSync(`${out}/kartu.bin`, deflateSync(rows, { level: 9 }))
writeFileSync(`${out}/huruf.bin`, deflateSync(Buffer.from(fonts.bytes), { level: 9 }))
writeFileSync(`${out}/kartu.json`, JSON.stringify({ scene: [...palette.keys()], letters: fonts.sets }))
for (const f of ["kartu.bin", "huruf.bin", "kartu.json"]) console.log(f, Math.round(readFileSync(`${out}/${f}`).length / 1024), "KB")
