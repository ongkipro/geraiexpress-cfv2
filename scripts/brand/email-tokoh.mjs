// People of the emails (TASK-927): busts of `/tokoh/<name>.svg` as small @2x palette PNGs in `/email/`, because Gmail and
// Outlook do not draw SVG; and the social marks of the footer. Run `node scripts/brand/email-tokoh.mjs` after a drawing changes.
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
// sharp comes with wrangler (miniflare); it is not a dependency of its own.
const up = (from, name) => createRequire(createRequire(from).resolve(name))
const sharp = up(createRequire(join(ROOT, "package.json")).resolve("wrangler/package.json"), "miniflare")("sharp")
/** Shown height; the lower edge is cut straight so the person stands on the edge of the header band. */
const H = 104, CUT = 336

const browser = await chromium.launch({ channel: "chrome" })
const page = await browser.newPage({ viewport: { width: 1440, height: 1560 } })
for (const name of ["baru", "kasir", "bantuan", "warung", "panduan"]) {
  const svg = readFileSync(join(ROOT, `apps/web-app/public/tokoh/${name}.svg`), "utf8").replace(/<g id="[a-z-]+-shadow">.*?<\/g>/s, "")
  await page.setContent(`<style>*{margin:0}svg{display:block;width:1440px;height:auto}</style>${svg}`)
  const shot = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 1440, height: CUT * 4 } })
  const bust = await sharp(shot).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).toBuffer()
  const out = await sharp(bust).resize({ height: H * 2 }).png({ palette: true, colours: 96, effort: 10, compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
  writeFileSync(join(ROOT, `apps/web-app/public/email/tokoh-${name}.png`), out.data)
  console.log(name, `${out.info.width / 2}x${out.info.height / 2}`, `${out.data.length} B`)
}
// The social marks of the footer, from the same paths as the site (`brand/icons.ts`). One grey that reads on the light and on
// the dark page: 4.3:1 and 3.7:1.
const icons = readFileSync(join(ROOT, "apps/worker/src/brand/icons.ts"), "utf8")
for (const name of ["instagram", "facebook", "threads"]) {
  const d = new RegExp(`^  ${name}: "([^"]+)"`, "m").exec(icons)[1]
  const out = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="-1 -1 26 26"><path fill="#64748B" d="${d}"/></svg>`)).png({ palette: true, colours: 32, effort: 10, compressionLevel: 9 }).toBuffer()
  writeFileSync(join(ROOT, `apps/web-app/public/email/sosmed-${name}.png`), out)
  console.log(name, `${out.length} B`)
}
await browser.close()
