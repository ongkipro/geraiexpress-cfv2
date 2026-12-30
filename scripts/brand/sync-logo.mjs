// Regenerate all GeraiExpress SVG, PNG, and ICO brand assets from the single canonical source
// (`packages/domain/src/brand/logo.ts`). Uses headless Chromium via `@playwright/test` for 1:1 SVG rasterization
// and ImageMagick `magick` to pack multi-size ICO files (16, 32, 48).
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"
import { renderEmailWordmarkSvg, renderFaviconSvg, renderWordmarkSvg } from "../../packages/domain/src/brand/logo.ts"

const ROOT = resolve(import.meta.dirname, "../..")

const wordmarkSvg = renderWordmarkSvg("light")
const favLightSvg = renderFaviconSvg("light")
const favNavySvg = renderFaviconSvg("navy")

// iOS cuts the corners itself and paints transparent ones black: its icon fills the whole square, without the hairline.
const touchIcon = (svg) => svg.replace('rx="112"', 'rx="0"')

// 1. Standalone SVGs (zero <text>, pure outlined paths + accessible <title>)
writeFileSync(join(ROOT, "docs/visual/logo-teks.svg"), wordmarkSvg)
writeFileSync(join(ROOT, "apps/web-app/public/logo.svg"), wordmarkSvg)
writeFileSync(join(ROOT, "apps/web-owner/public/logo.svg"), wordmarkSvg)
writeFileSync(join(ROOT, "apps/web-app/public/favicon.svg"), favLightSvg)
writeFileSync(join(ROOT, "apps/web-owner/public/favicon.svg"), favNavySvg)

// 2. Rasterize PNGs & ICOs from the exact SVG strings above
const tmp = mkdtempSync(join(tmpdir(), "gx-logo-sync-"))
try {
  const browser = await chromium.launch({ channel: "chrome", args: ["--password-store=basic"] })
  const ctx = await browser.newContext({ deviceScaleFactor: 1 })
  const page = await ctx.newPage()

  async function renderPng(svg, width, height, outPath) {
    await page.setViewportSize({ width, height })
    await page.setContent(
      `<!doctype html><style>html,body{margin:0;padding:0;background:transparent;width:${width}px;height:${height}px;overflow:hidden}svg{display:block;width:${width}px;height:${height}px}</style>${svg}`,
    )
    await page.screenshot({ path: outPath, omitBackground: true })
  }

  // App / brand apex square icons
  await renderPng(touchIcon(favLightSvg), 180, 180, join(ROOT, "apps/web-app/public/apple-touch-icon.png"))
  await renderPng(favLightSvg, 192, 192, join(ROOT, "apps/web-app/public/logo-192.png"))
  await renderPng(favLightSvg, 16, 16, join(tmp, "app-16.png"))
  await renderPng(favLightSvg, 32, 32, join(tmp, "app-32.png"))
  await renderPng(favLightSvg, 48, 48, join(tmp, "app-48.png"))

  // Email header wordmark, transparent, 3x. `/logo-email.png` (the white pill) stays for mails already sent.
  mkdirSync(join(ROOT, "apps/web-app/public/email"), { recursive: true })
  await renderPng(renderEmailWordmarkSvg("light"), 516, 84, join(ROOT, "apps/web-app/public/email/logo.png"))
  await renderPng(renderEmailWordmarkSvg("dark"), 516, 84, join(ROOT, "apps/web-app/public/email/logo-gelap.png"))

  // Owner console square icons
  await renderPng(touchIcon(favNavySvg), 180, 180, join(ROOT, "apps/web-owner/public/apple-touch-icon.png"))
  await renderPng(favNavySvg, 16, 16, join(tmp, "owner-16.png"))
  await renderPng(favNavySvg, 32, 32, join(tmp, "owner-32.png"))
  await renderPng(favNavySvg, 48, 48, join(tmp, "owner-48.png"))

  await browser.close()

  execFileSync("magick", [join(tmp, "app-16.png"), join(tmp, "app-32.png"), join(tmp, "app-48.png"), join(ROOT, "apps/web-app/public/favicon.ico")])
  execFileSync("magick", [join(tmp, "owner-16.png"), join(tmp, "owner-32.png"), join(tmp, "owner-48.png"), join(ROOT, "apps/web-owner/public/favicon.ico")])

  console.log("Synced all GeraiExpress SVG, PNG, and ICO brand assets from packages/domain/src/brand/logo.ts")
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
