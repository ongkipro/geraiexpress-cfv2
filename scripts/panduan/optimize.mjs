#!/usr/bin/env node
// Converts the PNG shots from capture.mjs into the WebP files the `/panduan` page serves, and writes their sizes
// into apps/worker/src/brand/panduan-shots.json (the page reads width and height from there).
//   node scripts/panduan/optimize.mjs <desktop png dir> <phone png dir> [out dir = apps/web-app/public/panduan]
// No image library is installed in this repository, so the browser Playwright already uses does the encoding
// (canvas → WebP). Phone shots (`<name>-hp.png`, 2× in a 390 px window) are framed by capture.mjs; nothing is cut
// here. A phone picture taller than MAX_PHONE_PX is reported so its framing can be fixed at the source.
// Every phone picture also gets a 672 px copy (`<name>-hp-s.webp`) for screens that cannot show more: a 360 px phone at 2× needs 656 of them
// and a 412 px phone at 1.75× needs 665. Sharper screens keep the full 2× picture.
/* global document, Image -- used only inside page.evaluate() callbacks, which run in the browser */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { chromium } from "@playwright/test"

const args = process.argv.slice(2)
const merge = args.includes("--merge")
const positional = args.filter((a) => a !== "--merge")
const [desk, phone] = positional
const out = positional[2] ?? "apps/web-app/public/panduan"
const QUALITY = 0.82
const MAX_PHONE_PX = 2800 // 1400 CSS px at 2×: taller than this fails closed so framing is fixed at the source
const SMALL_PHONE_PX = 672
const MAX_PHONE_KB = 140 // keeps any guide page's initial phone picture <= 150 KB
mkdirSync(out, { recursive: true })

function listPngs(dir, isPhone) {
  const manifestPath = `${dir}/shots.json`
  if (!existsSync(manifestPath)) {
    throw new Error(`missing capture manifest ${manifestPath}; rerun capture.mjs before optimize.mjs`)
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
  if (manifest.inProgress) {
    throw new Error(`${manifestPath} is marked inProgress (capture did not finish cleanly)`)
  }
  if (Array.isArray(manifest.failed) && manifest.failed.length) {
    throw new Error(`${manifestPath} reports failed capture section(s): ${manifest.failed.join(", ")}`)
  }
  if (!Array.isArray(manifest.shots) || manifest.shots.length === 0) {
    throw new Error(`${manifestPath} has no captured shots`)
  }
  return [...new Set(manifest.shots)].map((stem) => `${stem}${isPhone ? "-hp" : ""}.png`).sort()
}

const browser = await chromium.launch({ channel: "chrome", args: ["--password-store=basic"] })
const page = await browser.newPage()
const sizes = merge ? JSON.parse(readFileSync("apps/worker/src/brand/panduan-shots.json", "utf8")) : {}
let total = 0
const tallPhones = []
const heavyPhones = []
/** One picture as WebP, `maxW` wide at most. */
const encode = (path, type, maxW = 0) =>
  page.evaluate(
    async ({ src, q, maxW }) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const k = maxW && img.naturalWidth > maxW ? maxW / img.naturalWidth : 1
      const c = document.createElement("canvas")
      c.width = Math.round(img.naturalWidth * k)
      c.height = Math.round(img.naturalHeight * k)
      const ctx = c.getContext("2d")
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(img, 0, 0, c.width, c.height)
      return { w: c.width, h: c.height, data: c.toDataURL("image/webp", q).split(",")[1] }
    },
    { src: `data:image/${type};base64,${readFileSync(path).toString("base64")}`, q: QUALITY, maxW },
  )
const save = (stem, r) => {
  writeFileSync(`${out}/${stem}.webp`, Buffer.from(r.data, "base64"))
  sizes[stem] = { w: r.w, h: r.h }
  return statSync(`${out}/${stem}.webp`).size
}
for (const [dir, maxH, isPhone] of [[desk, 0, false], [phone, MAX_PHONE_PX, true]]) {
  for (const f of listPngs(dir, isPhone)) {
    const stem = f.replace(/\.png$/, "")
    const r = await encode(`${dir}/${f}`, "png")
    const cut = Boolean(maxH) && r.h > maxH
    const size = save(stem, r)
    if (isPhone) total += save(`${stem}-s`, await encode(`${dir}/${f}`, "png", SMALL_PHONE_PX))
    const kb = size / 1024
    total += size
    if (cut) tallPhones.push(`${stem} (${r.h} px)`)
    if (isPhone && kb > MAX_PHONE_KB) heavyPhones.push(`${stem} (${Math.round(kb)} KB)`)
    console.log(`${stem.padEnd(36)} ${String(r.w).padStart(4)}×${String(r.h).padEnd(4)} ${String(Math.round(kb)).padStart(4)} KB${cut ? "  (TALL > 2800 px!)" : ""}${isPhone && kb > MAX_PHONE_KB ? "  (HEAVY > 140 KB!)" : ""}`)
  }
}
// Phone pictures published before the small copy existed have no PNG any more: their WebP is the source.
for (const stem of Object.keys(sizes).filter((k) => k.endsWith("-hp") && !sizes[`${k}-s`])) {
  total += save(`${stem}-s`, await encode(`${out}/${stem}.webp`, "webp", SMALL_PHONE_PX))
}
await browser.close()
writeFileSync("apps/worker/src/brand/panduan-shots.json", `${JSON.stringify(sizes, null, 2)}\n`)
console.log(`total ${Math.round(total / 1024)} KB, ${Object.keys(sizes).length} files in ${out}`)
if (tallPhones.length) {
  console.error(`ERROR: phone shots taller than ${MAX_PHONE_PX} px (1400 CSS px @2x): ${tallPhones.join(", ")}`)
  process.exitCode = 1
}
if (heavyPhones.length) {
  console.warn(`WARN: phone shots heavier than ${MAX_PHONE_KB} KB: ${heavyPhones.join(", ")}`)
}
