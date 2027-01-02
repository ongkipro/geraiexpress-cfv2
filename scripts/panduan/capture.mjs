#!/usr/bin/env node
// Local only: drives the real flows on a running `wrangler dev` (mock Mengantar, synthetic data) and saves one
// screenshot per guide step. Numbered markers are drawn into the page before each shot, so the published image and
// the step text share the same numbers.
//
//   GX_OPS_TOKEN=<local ops token> node scripts/panduan/capture.mjs <state.json> <out dir>
//
// `state.json` comes from scripts/panduan/seed.mjs. Output: PNG files (converted to WebP by optimize.mjs).
// Screens are captured as Kasir wherever possible: the owner view shows cost and margin, which never appear on a
// public page (visual 09 §6.2). Owner-only screens (Pengaturan) are captured without cost, margin, discount or balance.
/* global document, window, NodeFilter, getComputedStyle -- used only inside page.evaluate() callbacks, which run in the browser */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { chromium } from "@playwright/test"

const st = JSON.parse(readFileSync(process.argv[2], "utf8"))
const portStr = String(st.port ?? "")
const portNum = Number(portStr)
if (!/^\d{1,5}$/.test(portStr) || portNum < 1 || portNum > 65535) throw new Error(`invalid local port in state.json: ${st.port}`)
if (!/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(String(st.slug ?? ""))) throw new Error(`invalid tenant slug in state.json: ${st.slug}`)
const out = process.argv[3]
mkdirSync(out, { recursive: true })
// Sentinel manifest before any PNG is written: if capture crashes mid-run (e.g. login error outside section()),
// optimize.mjs refuses to publish a stale or mixed set of screenshots from a reused output directory.
writeFileSync(`${out}/shots.json`, JSON.stringify({ inProgress: true, shots: [], failed: ["capture_incomplete"] }, null, 2))
const ops = process.env.GX_OPS_TOKEN ?? ""
const APP = `http://app.geraiexpress.localhost:${st.port}`
const OWNER = `http://owner.geraiexpress.localhost:${st.port}`
const SITE = `http://${st.slug}.geraimitra.localhost:${st.port}`
for (const origin of [APP, OWNER, SITE]) {
  if (!new URL(origin).hostname.endsWith(".localhost")) throw new Error(`refusing non-local origin: ${origin}`)
}
// GX_VIEW=phone: the same flows in a 390 px window, saved as `<name>-hp.png` (served to narrow screens).
const PHONE = process.env.GX_VIEW === "phone"
const W = PHONE ? 390 : 1440
const H = PHONE ? 844 : 900
const shots = []

const browser = await chromium.launch({ channel: "chrome", args: ["--password-store=basic"] })
// Freeze the browser clock at 09:30 WIB on today's WIB calendar day so courier rows never display "lewat batas …".
const WIB_TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(Date.now())
const MORNING_WIB_MS = Date.parse(`${WIB_TODAY}T09:30:00+07:00`)

async function open(viewport = { width: W, height: H }, ip = "198.51.100.90") {
  const ctx = await browser.newContext({ viewport, hasTouch: PHONE, deviceScaleFactor: PHONE ? 2 : 1, locale: "id-ID", timezoneId: "Asia/Jakarta", extraHTTPHeaders: { "cf-connecting-ip": ip } })
  await ctx.addInitScript((baseMs) => {
    const RealDate = Date
    const start = RealDate.now()
    const now = () => baseMs + (RealDate.now() - start)
    class FakeDate extends RealDate {
      constructor(...args) {
        super(...(args.length === 0 ? [now()] : args))
      }
      static now() { return now() }
    }
    globalThis.Date = FakeDate
  }, MORNING_WIB_MS)
  const page = await ctx.newPage()
  page.setDefaultTimeout(20_000)
  return { ctx, page }
}
async function login(page, email) {
  for (let i = 0; ; i++) {
    try {
      await page.goto(`${APP}/masuk`)
      break
    } catch (err) {
      if (i >= 5) throw err
      await page.waitForTimeout(2000)
    }
  }
  await page.getByLabel(/email/i).first().fill(email)
  await page.getByLabel(/kata sandi/i).first().fill(st.password)
  await page.getByRole("button", { name: /^masuk/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith("/masuk"))
}
/** Profit, balance and discount never appear on a public page (visual 09 §6.2): every amount becomes `Rp •••`, every rate `••%`. */
const hideMoney = (page) => page.evaluate(() => {
  const w = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT)
  while (w.nextNode()) w.currentNode.nodeValue = w.currentNode.nodeValue.replace(/Rp[\s\u00a0]*[\d.]+/g, "Rp •••").replace(/\d+([.,]\d+)?[\s\u00a0]?%/g, "••%")
})
const settle = async (page, ms = 450) => {
  await page.waitForLoadState("networkidle").catch(() => {})
  await page.waitForTimeout(ms)
}

const SPOT_FILL = "rgba(1, 38, 118, 0.38)"
const SPOT_RADIUS = 10

/**
 * Draws a single SVG spotlight mask, thin target outlines, numbered orange badges, and optional short non-overlapping
 * labels on top of the page. `marks` = [{ n, loc, side?, pad?, at?, label? }]. The overlay is fixed to the viewport,
 * so nothing may scroll between marking and the shot: card shots use a tall viewport instead (`tall`). A mark whose
 * element is missing fails closed in `shot()`.
 */
async function mark(page, marks, clipRect = null) {
  const boxes = []
  for (const m of marks) {
    const locs = Array.isArray(m.loc) ? m.loc : [m.loc]
    const parts = []
    for (const l of locs) {
      const p = await l.first().boundingBox({ timeout: 2500 }).catch(() => null)
      if (!p) continue
      // Frame the entire visual control (e.g. InputGroup icon + input + clear button), not just the inner <input>.
      const promoted = await l.first().evaluate((el) => {
        const g = el.matches?.("input, textarea, select") ? el.closest('[data-slot="input-group"]') : null
        if (!g) return null
        const r = g.getBoundingClientRect()
        return r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
      }).catch(() => null)
      parts.push(promoted ?? p)
    }
    if (parts.length !== locs.length) {
      console.warn(`  (mark ${m.n}: found ${parts.length}/${locs.length} target(s))`)
      continue
    }
    const x = Math.min(...parts.map((p) => p.x))
    const y = Math.min(...parts.map((p) => p.y))
    const b = { x, y, width: Math.max(...parts.map((p) => p.x + p.width)) - x, height: Math.max(...parts.map((p) => p.y + p.height)) - y }
    boxes.push({ n: m.n, side: m.side ?? "tr", pad: m.pad ?? 6, at: m.at ?? null, label: m.label ?? null, ...b })
  }
  return page.evaluate(({ items, clipRect, spotFill, spotRadius }) => {
    document.getElementById("gx-marks")?.remove()
    if (!items.length) return null
    const root = document.createElement("div")
    root.id = "gx-marks"
    root.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;z-index:2147483000;pointer-events:none"

    // Rectangles of everything a reader has to be able to read: every visible run of text, and every form control.
    // A badge or optional label may not sit on any of them. Measured once, before anything is drawn.
    const obstacles = []
    const vw = window.innerWidth
    const vh = window.innerHeight
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue.trim()) continue
      const style = getComputedStyle(n.parentElement)
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw) obstacles.push(r)
    }
    const ruler = document.createElement("canvas").getContext("2d")
    for (const el of document.querySelectorAll("input, textarea, select, canvas, img, svg, [data-map-surface]")) {
      if (el.tagName === "IMG" && el.closest("[data-map-surface]")) continue
      const r = el.getBoundingClientRect()
      if (!(r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < vh)) continue
      if (el.tagName === "INPUT" && !["checkbox", "radio", "file", "range"].includes(el.type)) {
        // Only the part of a one-line field that holds text (value or placeholder), plus its left padding.
        const cs = getComputedStyle(el)
        ruler.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
        const textW = ruler.measureText(el.value || el.placeholder || "").width + parseFloat(cs.paddingLeft) + 14
        obstacles.push({ left: r.left, top: r.top, right: Math.min(r.right, r.left + textW), bottom: r.bottom })
      } else obstacles.push(r)
    }

    const openings = items.map((b) => {
      const ox = Math.max(0, b.x - b.pad)
      const oy = Math.max(0, b.y - b.pad)
      const ow = Math.min(vw - ox, b.x + b.width + b.pad - ox)
      const oh = Math.min(vh - oy, b.y + b.height + b.pad - oy)
      return { ...b, ox, oy, ow, oh }
    })

    // ONE full-viewport SVG spotlight layer using <mask>: overlapping target openings stay cleanly open (no stacking
    // and no even-odd inversion). Track rings/badges/labels separately in markEls so bounds stay tight.
    const svgNs = "http://www.w3.org/2000/svg"
    const svg = document.createElementNS(svgNs, "svg")
    svg.setAttribute("xmlns", svgNs)
    svg.setAttribute("viewBox", `0 0 ${vw} ${vh}`)
    svg.style.cssText = `position:fixed;left:0;top:0;width:${vw}px;height:${vh}px;pointer-events:none;overflow:visible`
    const defs = document.createElementNS(svgNs, "defs")
    const mask = document.createElementNS(svgNs, "mask")
    mask.setAttribute("id", "gx-spot-mask")
    mask.setAttribute("maskUnits", "userSpaceOnUse")
    mask.setAttribute("x", "0")
    mask.setAttribute("y", "0")
    mask.setAttribute("width", String(vw))
    mask.setAttribute("height", String(vh))
    const maskBase = document.createElementNS(svgNs, "rect")
    maskBase.setAttribute("x", "0")
    maskBase.setAttribute("y", "0")
    maskBase.setAttribute("width", String(vw))
    maskBase.setAttribute("height", String(vh))
    maskBase.setAttribute("fill", "#ffffff")
    mask.append(maskBase)
    for (const o of openings) {
      const hole = document.createElementNS(svgNs, "rect")
      hole.setAttribute("x", String(o.ox))
      hole.setAttribute("y", String(o.oy))
      hole.setAttribute("width", String(o.ow))
      hole.setAttribute("height", String(o.oh))
      hole.setAttribute("rx", String(spotRadius))
      hole.setAttribute("ry", String(spotRadius))
      hole.setAttribute("fill", "#000000")
      mask.append(hole)
    }
    defs.append(mask)
    const backdrop = document.createElementNS(svgNs, "rect")
    backdrop.setAttribute("x", "0")
    backdrop.setAttribute("y", "0")
    backdrop.setAttribute("width", String(vw))
    backdrop.setAttribute("height", String(vh))
    backdrop.setAttribute("fill", spotFill)
    backdrop.setAttribute("mask", "url(#gx-spot-mask)")
    svg.append(defs, backdrop)
    root.append(svg)

    const SIZE = 36
    const HALF = SIZE / 2
    const labelBounds = clipRect ?? { x: 0, y: 0, width: vw, height: vh }
    const placed = []
    const placedRects = []
    const markEls = []
    let labelsWanted = 0
    let labelsPlaced = 0

    const over = (l, t, r, b, rect, pad = 0) => l < rect.right + pad && r > rect.left - pad && t < rect.bottom + pad && b > rect.top - pad
    const inBounds = (l, t, r, b, box, inset = 4) => l >= box.x + inset && t >= box.y + inset && r <= box.x + box.width - inset && b <= box.y + box.height - inset
    const hitsRect = (l, t, r, b, { avoidOpenings = false, margin = 2 } = {}) => {
      if (obstacles.some((ob) => over(l, t, r, b, ob, margin))) return true
      if (placedRects.some((pr) => over(l, t, r, b, pr, 2))) return true
      if (avoidOpenings && openings.some((op) => over(l, t, r, b, { left: op.ox, top: op.oy, right: op.ox + op.ow, bottom: op.oy + op.oh }, 2))) return true
      return false
    }
    const hitsBadge = (bx, by) => hitsRect(bx + 2, by + 2, bx + SIZE - 2, by + SIZE - 2, { margin: 0 })
    const findLabelPos = (bx, by, lw, lh) => {
      const cands = [
        [bx + SIZE + 5, by + (SIZE - lh) / 2],
        [bx - lw - 5, by + (SIZE - lh) / 2],
        [bx, by - lh - 5],
        [bx + SIZE - lw, by - lh - 5],
        [bx, by + SIZE + 5],
        [bx + SIZE - lw, by + SIZE + 5],
      ]
      for (const [lx, ly] of cands) {
        if (!inBounds(lx, ly, lx + lw, ly + lh, labelBounds, 4)) continue
        if (over(lx, ly, lx + lw, ly + lh, { left: bx, top: by, right: bx + SIZE, bottom: by + SIZE }, 1)) continue
        if (!hitsRect(lx, ly, lx + lw, ly + lh, { avoidOpenings: true, margin: 4 })) return [lx, ly]
      }
      return null
    }

    for (const o of openings) {
      const x = o.ox
      const y = o.oy
      const w = o.ow
      const h = o.oh
      const ring = document.createElement("div")
      ring.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;box-sizing:border-box;border:1.5px solid rgba(194,65,12,.85);border-radius:${spotRadius}px;box-shadow:0 0 0 1px rgba(255,255,255,.45)`
      // Candidate badge positions around the opening, requested `side` first. First one covering no text, control, or
      // earlier badge/label wins; with an optional short label, prefer a spot where the label pill also fits cleanly.
      const spots = {
        tr: [x + w - SIZE, y - SIZE + 4],
        tl: [x - 16, y - 16],
        r: [x + w + 6, y + h / 2 - HALF],
        br: [x + w - SIZE, y + h - 4],
        bl: [x + 4, y + h - 4],
        l: [x - SIZE - 6, y + h / 2 - HALF],
        t: [x + w / 2 - HALF, y - SIZE + 4],
        b: [x + w / 2 - HALF, y + h - 4],
        rt: [x + w + 6, y - 6],
        rb: [x + w + 6, y + h - SIZE + 6],
        lt: [x - SIZE - 6, y - 6],
        lb: [x - SIZE - 6, y + h - SIZE + 6],
        in: [x + w - SIZE - 8, y + h / 2 - HALF],
      }
      const order = [o.side, "tr", "r", "tl", "br", "bl", "l", "t", "b", "rt", "rb", "lt", "lb", "in"].filter((k, i, a) => spots[k] && a.indexOf(k) === i)
      const clamp = ([px, py]) => [Math.min(Math.max(2, px), vw - SIZE - 2), Math.min(Math.max(2, py), vh - SIZE - 2)]
      let lw = 0
      const lh = 30
      if (o.label) {
        labelsWanted++
        ruler.font = '600 13px -apple-system,"Segoe UI",Roboto,sans-serif'
        lw = Math.ceil(ruler.measureText(o.label).width) + 22
      }
      let pos = null
      let labelPos = null
      let covered = false
      if (o.at) {
        pos = clamp([x + w * o.at[0] - HALF, y + h * o.at[1] - HALF])
        covered = hitsBadge(pos[0], pos[1])
        if (!covered && o.label) labelPos = findLabelPos(pos[0], pos[1], lw, lh)
      } else {
        if (o.label) {
          for (const k of order) {
            const c = clamp(spots[k])
            if (hitsBadge(c[0], c[1])) continue
            if (!inBounds(c[0], c[1], c[0] + SIZE, c[1] + SIZE, labelBounds, 2)) continue
            const lp = findLabelPos(c[0], c[1], lw, lh)
            if (lp) {
              pos = c
              labelPos = lp
              break
            }
          }
        }
        if (!pos) {
          for (const k of order) {
            const c = clamp(spots[k])
            if (!hitsBadge(c[0], c[1])) {
              pos = c
              break
            }
          }
          if (!pos) {
            covered = true
            pos = clamp(spots[o.side] ?? spots.tr)
          } else if (o.label) {
            labelPos = findLabelPos(pos[0], pos[1], lw, lh)
          }
        }
      }
      placed.push({ x: pos[0], y: pos[1], n: o.n, covered })
      placedRects.push({ left: pos[0], top: pos[1], right: pos[0] + SIZE, bottom: pos[1] + SIZE })
      const dot = document.createElement("div")
      dot.textContent = String(o.n)
      dot.style.cssText = `position:absolute;left:${pos[0]}px;top:${pos[1]}px;width:32px;height:32px;border-radius:999px;background:#C2410C;color:#fff;font:700 17px/32px -apple-system,"Segoe UI",Roboto,sans-serif;text-align:center;box-shadow:0 2px 8px rgba(1,38,118,.35);border:2px solid #fff;box-sizing:content-box`
      root.append(ring, dot)
      markEls.push(ring, dot)
      if (labelPos && o.label) {
        labelsPlaced++
        placedRects.push({ left: labelPos[0], top: labelPos[1], right: labelPos[0] + lw, bottom: labelPos[1] + lh })
        const labelEl = document.createElement("div")
        labelEl.textContent = o.label
        labelEl.style.cssText = `position:absolute;left:${labelPos[0]}px;top:${labelPos[1]}px;height:26px;padding:0 9px;border-radius:999px;background:#012676;color:#fff;border:2px solid #fff;box-sizing:content-box;font:600 13px/26px -apple-system,"Segoe UI",Roboto,sans-serif;white-space:nowrap;box-shadow:0 2px 8px rgba(1,38,118,.35)`
        root.append(labelEl)
        markEls.push(labelEl)
      }
    }
    document.body.append(root)
    const rs = markEls.map((el) => el.getBoundingClientRect())
    return rs.length
      ? {
          count: items.length,
          covered: placed.filter((q) => q.covered).map((q) => q.n),
          labelsPlaced,
          labelsWanted,
          x0: Math.min(...rs.map((r) => r.left)),
          y0: Math.min(...rs.map((r) => r.top)),
          x1: Math.max(...rs.map((r) => r.right)),
          y1: Math.max(...rs.map((r) => r.bottom)),
        }
      : null
  }, { items: boxes, clipRect, spotFill: SPOT_FILL, spotRadius: SPOT_RADIUS })
}
const unmark = (page) =>
  page.evaluate(() => {
    document.getElementById("gx-marks")?.remove()
    for (const el of document.querySelectorAll("[data-gx-orig]")) {
      el.value = el.dataset.gxOrig
      delete el.dataset.gxOrig
    }
    for (const el of document.querySelectorAll("[data-gx-orig-ph]")) {
      el.placeholder = el.dataset.gxOrigPh
      delete el.dataset.gxOrigPh
    }
    for (const img of document.querySelectorAll("[data-gx-orig-svg]")) {
      img.setAttribute("src", img.dataset.gxOrigSvg)
      delete img.dataset.gxOrigSvg
    }
  })

/** Tall viewport: the whole screen fits without scrolling, so card crops and marks line up. */
const PHONE_MAX_CSS = 1300 // tallest phone picture, in CSS px (about one and a half screens)
const WN = PHONE ? 390 : 1100 // full-content shots: 256 px sidebar + 844 px content
const MS = PHONE ? 390 : 1000 // mini-site window
const tall = (page, h = 1900, w = W) => page.setViewportSize({ width: PHONE ? 390 : w, height: PHONE ? Math.round(h * 1.9) : h })
const normal = (page) => page.setViewportSize({ width: W, height: H })
const main = (page) => page.locator("main").first()
/** Page heading plus the cards under it: the content without the empty canvas below. */
const content = async (page) => {
  const m = main(page)
  const parts = [m.locator("h1").first()]
  const cards = m.locator('[data-slot="card"]')
  await cards.first().waitFor({ timeout: 6000 }).catch(() => {})
  const n = Math.min(await cards.count(), 12)
  for (let i = 0; i < n; i++) parts.push(cards.nth(i))
  return parts
}

/** Saves a shot. `clip` = locator (or several: their union) to crop to, otherwise the viewport. */
async function shot(page, name, { clip, from, margin = 14, marks = [] } = {}) {
  await settle(page)
  // Presentation only, right before the shot: local hosts (`*.geraimitra.localhost:<port>`) read as the production
  // zone, and every phone number is written redacted (`08xx-xxxx-NNNN`, AGENTS.md "Example data policy"), including
  // inside SVG thermal-label previews (`data:image/svg+xml`).
  const leaks = await page.evaluate(async (port) => {
    const phone = /(?<![\dA-Za-z])(?:\+?62[\s-]?|0)8\d{1,2}[- ]?\d{3,4}[- ]?\d{3,5}(?!\d)/g
    const mask = (m) => `08xx-xxxx-${m.replace(/\D/g, "").slice(-4)}`
    const fix = (t) =>
      t
        .replaceAll(`.geraimitra.localhost:${port}`, ".geraimitra.com")
        .replaceAll(".geraimitra.localhost", ".geraimitra.com")
        .replaceAll(`.geraiexpress.localhost:${port}`, ".geraiexpress.com")
        .replaceAll(".geraiexpress.localhost", ".geraiexpress.com")
        // The label wraps the address after a dot, so the local host can stand on its own line.
        .replaceAll(">localhost/", ">com/")
        .replace(phone, mask)
    const pendingImgs = []
    const walk = (root) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const next = fix(n.nodeValue)
        if (next !== n.nodeValue) n.nodeValue = next
      }
      for (const el of root.querySelectorAll?.("input, textarea") ?? []) {
        if (["password", "checkbox", "radio", "file"].includes(el.type)) continue
        const next = fix(el.value)
        if (next !== el.value) {
          el.dataset.gxOrig = el.value
          el.value = next
        }
        if (el.placeholder) {
          const nextPh = fix(el.placeholder)
          if (nextPh !== el.placeholder) {
            el.dataset.gxOrigPh = el.placeholder
            el.placeholder = nextPh
          }
        }
      }
      for (const img of root.querySelectorAll?.('img[src^="data:image/svg+xml"]') ?? []) {
        const raw = img.getAttribute("src") ?? ""
        const comma = raw.indexOf(",")
        if (comma < 0) continue
        const prefix = raw.slice(0, comma + 1)
        const body = raw.slice(comma + 1)
        let decoded = body
        try {
          decoded = decodeURIComponent(body)
        } catch {
          // keep raw when not percent-encoded
        }
        const nextDecoded = fix(decoded)
        if (nextDecoded !== decoded) {
          if (!img.dataset.gxOrigSvg) img.dataset.gxOrigSvg = raw
          img.setAttribute("src", `${prefix}${encodeURIComponent(nextDecoded)}`)
          pendingImgs.push(img.decode().catch(() => {}))
        }
      }
    }
    walk(document.body)
    for (const f of document.querySelectorAll("iframe")) {
      try {
        if (f.contentDocument?.body) walk(f.contentDocument.documentElement)
      } catch {
        /* cross-origin frame: left as is */
      }
    }
    if (pendingImgs.length) await Promise.all(pendingImgs)

    // Verify zero unredacted phone numbers or `.geraimitra.localhost` remain in visible text or SVG previews.
    const found = []
    const check = (text, where) => {
      if (!text) return
      if (text.includes(".geraimitra.localhost") || text.includes(">localhost/")) found.push(`${where}:localhost`)
      const m = text.match(/(?<![\dA-Za-z])(?:\+?62[\s-]?|0)8\d{1,2}[- ]?\d{3,4}[- ]?\d{3,5}(?!\d)/)
      if (m) found.push(`${where}:phone(${m[0]})`)
    }
    check(document.body.innerText, "text")
    for (const el of document.querySelectorAll("input, textarea")) {
      if (["password", "checkbox", "radio", "file"].includes(el.type)) continue
      check(el.value, "input")
    }
    for (const img of document.querySelectorAll('img[src^="data:image/svg+xml"]')) {
      const raw = img.getAttribute("src") ?? ""
      const comma = raw.indexOf(",")
      if (comma < 0) continue
      let dec = raw.slice(comma + 1)
      try { dec = decodeURIComponent(dec) } catch { /* ignore */ }
      check(dec, "svg")
    }
    return found
  }, st.port)
  if (leaks.length) throw new Error(`${name}: redaction check failed (${leaks.join(", ")})`)

  const file = `${out}/${name}${PHONE ? "-hp" : ""}.png`
  let region
  if (clip) {
    const list = Array.isArray(clip) ? clip : [clip]
    const bs = []
    for (const c of list) {
      let b = await c.first().boundingBox({ timeout: 4000 }).catch(() => null)
      // A title is a block as wide as the page: only its words count, or the crop cuts through the card beside it.
      if (b) b = await c.first().evaluate((el) => {
        if (el.tagName !== "H1") return null
        const range = document.createRange()
        range.selectNodeContents(el)
        const q = range.getBoundingClientRect()
        return { x: q.x, y: q.y, width: q.width, height: q.height }
      }) ?? b
      if (b) bs.push(b)
    }
    if (bs.length) {
      const vp = page.viewportSize()
      const x0 = Math.max(0, Math.min(...bs.map((b) => b.x)) - margin)
      const y0 = Math.max(0, Math.min(...bs.map((b) => b.y)) - Math.min(margin, 8))
      const x1 = Math.min(vp.width, Math.max(...bs.map((b) => b.x + b.width)) + margin)
      const y1 = Math.min(vp.height, Math.max(...bs.map((b) => b.y + b.height)) + margin)
      region = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    } else console.warn(`  (clip for ${name} not found: viewport used)`)
  }
  if (from && !region) {
    const top = await from.first().boundingBox({ timeout: 4000 }).catch(() => null)
    const vp = page.viewportSize()
    if (top) region = { x: 0, y: Math.max(0, top.y - 10), width: vp.width, height: vp.height - Math.max(0, top.y - 10) }
  }
  const drawn = marks.length ? await mark(page, marks, region ?? null) : null
  if (region && drawn) {
    const vp = page.viewportSize()
    const x0 = Math.max(0, Math.min(region.x, drawn.x0 - 6))
    const y0 = Math.max(0, Math.min(region.y, drawn.y0 - 6))
    const x1 = Math.min(vp.width, Math.max(region.x + region.width, drawn.x1 + 6))
    const y1 = Math.min(vp.height, Math.max(region.y + region.height, drawn.y1 + 6))
    region = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  }
  if (PHONE && region && region.height > PHONE_MAX_CSS) {
    // A long phone screen: keep the band that holds every marker, with context above it. Without markers, the top.
    const y0 = drawn ? Math.max(region.y, Math.min(drawn.y0 - 150, drawn.y1 + 60 - PHONE_MAX_CSS)) : region.y
    const y1 = Math.min(region.y + region.height, Math.max(y0 + PHONE_MAX_CSS, drawn ? drawn.y1 + 60 : 0))
    region = { ...region, y: y0, height: y1 - y0 }
    if (region.height > PHONE_MAX_CSS + 40) console.warn(`  (${name}: markers span ${Math.round(region.height)} px, taller than one phone image)`)
  }
  // Every marker must be inside the picture (cropped region or full viewport): a badge outside is a step without a pointer.
  const bounds = region ?? { x: 0, y: 0, ...page.viewportSize() }
  if (drawn && (drawn.x0 < bounds.x - 1 || drawn.y0 < bounds.y - 1 || drawn.x1 > bounds.x + bounds.width + 1 || drawn.y1 > bounds.y + bounds.height + 1)) {
    throw new Error(`${name}: a marker falls outside the picture`)
  }
  if (marks.length && (!drawn || drawn.count !== marks.length)) throw new Error(`${name}: ${drawn?.count ?? 0} of ${marks.length} markers drawn`)
  if (drawn?.covered?.length) throw new Error(`${name}: marker ${drawn.covered.join(", ")} has no free spot and would cover text`)
  await page.screenshot({ path: file, ...(region ? { clip: region } : {}) })
  await unmark(page)
  shots.push(name)
  const lblInfo = drawn && drawn.labelsWanted ? ` (labels ${drawn.labelsPlaced}/${drawn.labelsWanted})` : ""
  console.log(`shot ${name}${lblInfo}`)
}
/** Runs one guide section; a failure is reported and the next section still runs. */
const only = (process.env.GX_ONLY ?? "").split(",").map((x) => x.trim()).filter(Boolean)
async function section(title, fn) {
  if (only.length && !only.includes(title)) return
  try {
    await fn()
  } catch (err) {
    failed.push(title)
    console.error(`SECTION FAILED: ${title}: ${String(err?.message ?? err).split("\n").slice(0, 8).join(" | ")}`)
  }
}
const failed = []

const api = (page) => async (path, data, extra = {}) => {
  const res = await page.context().request.post(`${APP}/api/app${path}`, { headers: { origin: APP, "content-type": "application/json", ...extra }, data: data ?? {} })
  const json = await res.json().catch(() => ({}))
  if (!res.ok()) throw new Error(`POST ${path} -> ${res.status()} ${JSON.stringify(json).slice(0, 160)}`)
  return json.data
}
const TEBET = "5fc64714f8f44b34aa4cdd60"
/**
 * A dev server that just (re)started has an empty Mengantar mock, so the first issue of an existing gerai is refused
 * once while it reserves a new pickup slot. One throwaway parcel through the API (retried) lets the flows start clean.
 */
async function warmUp(page) {
  const post = api(page)
  const get = async (path) => (await (await page.context().request.get(`${APP}/api/app${path}`)).json()).data
  const ids = { senderId: (await get("/contacts/senders")).items[0].id, recipientId: (await get("/contacts/recipients")).items[0].id }
  const { slug } = await post("/quotes/freeze", { destinationAreaId: TEBET, weightGram: 1000, mode: "none", serviceCode: "JT" })
  await post(`/shipments/${slug}/parties`, { ...ids, content: "Pakaian", prohibitedAck: true })
  await post(`/shipments/${slug}/payment`, { method: "qris" }, { "idempotency-key": `pdn${slug}pay01` })
  for (let i = 0; i < 3; i++) {
    try {
      await post(`/shipments/${slug}/dispatch`, {})
      await post(`/shipments/${slug}/cancel`, { reason: "paket uji panduan" }).catch(() => {})
      return
    } catch {
      // refused once while the pickup slot is renewed: try again
    }
  }
}

const card = (page, id) => page.locator(`[aria-labelledby="${id}"]`)
const pickSender = (page, name) => page.getByRole("list", { name: "Pilihan pengirim" }).getByRole("button", { name })
const pickRecipient = (page, name) => page.getByRole("list", { name: "Pilihan penerima" }).getByRole("button", { name })
const jnt = (page) => page.getByRole("radio", { name: /^J&T Express/ })

/**
 * Phones only: a normal 390×844 window where the element `last` sits just above the sticky action bar, so the bar
 * (with the primary button) and every control of the step are visible together and nothing is covered.
 */
async function phoneFrame(page, last, first) {
  await normal(page)
  const need = await last.first().evaluate((el, top) => {
    const t = top ? top.getBoundingClientRect().top : el.getBoundingClientRect().top
    return Math.ceil(el.getBoundingClientRect().bottom - t)
  }, first ? await first.first().elementHandle() : null)
  await page.setViewportSize({ width: W, height: Math.max(H, Math.min(need + 64 + 96 + 60, 1300)) })
  await last.first().evaluate((el) => {
    const bar = [...document.querySelectorAll("div.fixed")].filter((d) => d.getBoundingClientRect().bottom >= window.innerHeight - 2).pop()
    const barTop = bar ? bar.getBoundingClientRect().top : window.innerHeight
    window.scrollBy({ top: el.getBoundingClientRect().bottom - (barTop - 20), behavior: "instant" })
  })
  await settle(page, 400)
}
/** The print sheet opens by itself after an issue; closing it uncovers the result screen. */
async function closePrintSheet(page) {
  const sheet = page.getByRole("dialog", { name: "Pratinjau & Atur Cetak" })
  await sheet.waitFor()
  await sheet.getByRole("button", { name: "Tutup" }).first().click()
  await sheet.waitFor({ state: "hidden" })
}
const primary = (page, name) => (PHONE ? page.getByRole("button", { name }).last() : page.getByRole("button", { name }).first())

// --- A. Kasir: pickup/retur/kendala first (clean queues), then dashboard, cek ongkir, kiriman, cetak, cod, massal, bayar/batal, daftar ---
{
  const { ctx, page } = await open()
  await login(page, st.kasirEmail)
  await warmUp(page).catch((err) => console.warn(`  (warm-up skipped: ${String(err?.message ?? err).split("\n").slice(0, 8).join(" | ")})`))
  const post = api(page)
  const get = async (path) => (await (await page.context().request.get(`${APP}/api/app${path}`)).json()).data
  let ids
  const issue = async (serviceCode) => {
    ids ??= { senderId: (await get("/contacts/senders")).items[0].id, recipientId: (await get("/contacts/recipients")).items[0].id }
    const { slug } = await post("/quotes/freeze", { destinationAreaId: TEBET, weightGram: 1000, mode: "none", serviceCode })
    await post(`/shipments/${slug}/parties`, { ...ids, content: "Pakaian", prohibitedAck: true })
    await post(`/shipments/${slug}/payment`, { method: "qris" }, { "idempotency-key": `pdn${slug}pay01` })
    return { slug, awb: (await post(`/shipments/${slug}/dispatch`, {})).awb }
  }

  await section("pickup", async () => {
    // Keep exactly 1 J&T parcel + 1 SiCepat parcel so the J&T manifest stays compact (<= 1,400 CSS px on phones).
    const cur = await get("/pickup")
    const a = cur.groups?.some((g) => g.courier_code === "JT") ? null : await issue("JT")
    if (!cur.groups?.some((g) => g.courier_code === "SiCepat")) await issue("SiCepat")
    await page.goto(`${APP}/kiriman?tab=pickup`)
    await tall(page, 1700, WN)
    const start = page.getByRole("listitem").filter({ hasText: "J&T" }).getByRole("button", { name: "Mulai Pindai" })
    await start.waitFor()
    await shot(page, "pickup-1-antrean", { clip: await content(page), marks: [{ n: 1, loc: start }] })
    await start.click()
    await page.getByRole("heading", { name: "Surat Jalan J&T" }).waitFor()
    const box = page.getByLabel("Pindai barcode resi atau QR INV")
    const waiting = main(page).locator('[data-slot="card"]').filter({ hasText: "Belum dipindai" })
    const codes = new Set(a ? [a.awb] : [])
    for (const t of await waiting.getByText(/JT\d{10}/).allTextContents()) codes.add(t.match(/JT\d{10}/)[0])
    if (codes.size > 4) throw new Error(`${codes.size} J&T parcels are waiting: run the pickup section on a fresh state (see README)`)
    for (const code of codes) {
      await box.fill(code)
      await page.getByRole("button", { name: "Tambah" }).click()
      await page.waitForFunction(() => (document.getElementById("scan")?.value ?? "") === "")
      await settle(page, 450)
    }
    await page.getByRole("heading", { name: "Belum dipindai (0)" }).waitFor({ timeout: 10000 })
    await shot(page, "pickup-2-pindai", {
      clip: [main(page).locator("h1").first(), main(page).locator("form").first(), main(page).locator('[data-slot="card"]').filter({ hasText: "Belum dipindai" }).first()],
      marks: [
        { n: 2, loc: box, label: "Pindai barcode" },
      ],
    })
    await page.getByLabel("Nama kurir").fill("Budi Kurir")
    await page.getByLabel("No HP kurir").fill("0812-9999-0000")
    await page.getByLabel("No. polisi").fill("D 1234 ABC")
    const pad = page.getByLabel("Area tanda tangan kurir")
    const pb = await pad.boundingBox()
    await page.mouse.move(pb.x + 30, pb.y + pb.height * 0.6)
    await page.mouse.down()
    for (let i = 1; i <= 14; i++) await page.mouse.move(pb.x + 30 + i * 14, pb.y + pb.height * (0.55 + 0.2 * Math.sin(i * 0.9)), { steps: 3 })
    await page.mouse.up()
    const handoverCard = main(page).locator('[data-slot="card"]').filter({ hasText: "Serah terima ke kurir" }).first()
    await shot(page, "pickup-2-serah", {
      clip: handoverCard,
      marks: [
        { n: 3, loc: [page.getByLabel("Nama kurir"), page.getByLabel("No HP kurir"), page.getByLabel("No. polisi")], pad: 5, label: "Isi data kurir" },
        { n: 4, loc: pad, pad: 2, side: "r", label: "Tanda tangan" },
        { n: 5, loc: page.getByRole("button", { name: "Serahkan ke Kurir" }), label: "Tekan Serahkan" },
      ],
    })
    await page.getByRole("button", { name: "Serahkan ke Kurir" }).click()
    const sj = page.getByRole("link", { name: "Cetak Surat Jalan" })
    await sj.waitFor()
    await shot(page, "pickup-3-surat-jalan", { clip: await content(page), marks: [{ n: 6, loc: sj, side: "r" }] })
    await normal(page)
  })

  await section("retur", async () => {
    const rt = await issue("JT")
    await post("/dev/provider-status", { slug: rt.slug, category: "RETURN" })
    await page.goto(`${APP}/kiriman?tab=retur`)
    await tall(page, 2000, WN)
    await page.getByLabel("Pindai resi atau INV").fill(rt.awb)
    await page.getByRole("radio", { name: "Baik" }).click()
    await shot(page, "retur-1-terima", { clip: await content(page), marks: [{ n: 1, loc: page.getByLabel("Pindai resi atau INV") }, { n: 2, loc: page.getByRole("button", { name: "Terima Paket Retur" }), side: "r" }] })
    await page.getByRole("button", { name: "Terima Paket Retur" }).click()
    await page.getByText(`INV ${rt.slug.toUpperCase()} diterima di gerai.`).waitFor()
    await page.getByRole("button", { name: "Kirim Kode Ambil" }).click()
    await page.getByRole("link", { name: "Buka WhatsApp" }).waitFor()
    const row = main(page).locator('[data-slot="card"]').filter({ hasText: `INV ${rt.slug.toUpperCase()}` }).last()
    await shot(page, "retur-2-kode-ambil", {
      clip: await content(page),
      marks: [
        { n: 3, loc: row.getByRole("link", { name: "Buka WhatsApp" }) },
        { n: 4, loc: row.getByLabel("Kode Ambil") },
        { n: 5, loc: row.getByRole("button", { name: "Serahkan ke Pengirim" }), side: "r" },
      ],
    })
    await normal(page)
  })

  await section("kendala", async () => {
    const lost = await issue("JT")
    await post("/dev/provider-status", { slug: lost.slug, category: "LOST" })
    await page.goto(`${APP}/kiriman?tab=kendala&bucket=bisa_klaim`)
    await tall(page, 1700, WN)
    const claimBtn = page.getByRole("button", { name: "Ajukan Klaim" }).first()
    await claimBtn.waitFor()
    await settle(page, 500)
    await shot(page, "kendala-1-daftar", {
      clip: [main(page).locator("h1").first(), page.getByRole("group", { name: "Jenis kendala" }), main(page).locator('[data-slot="card"]').first()],
      margin: 6,
      marks: [
        { n: 1, loc: page.getByRole("group", { name: "Jenis kendala" }), pad: 4, side: "tr" },
        { n: 2, loc: page.getByText(/^Bisa Klaim — /).first(), pad: 4, side: "tl" },
        { n: 3, loc: claimBtn, pad: 4, side: "r" },
      ],
    })
    await normal(page)
  })

  await section("mulai", async () => {
    await page.goto(`${APP}/`)
    await page.setViewportSize({ width: WN, height: PHONE ? 920 : 700 })
    const tugasCard = page.locator('[data-slot="card"], section').filter({ has: page.getByRole("heading", { name: "Perlu dikerjakan" }) }).last()
    await tugasCard.waitFor()
    await shot(page, "mulai-dashboard", {
      marks: PHONE
        ? [
            { n: 1, loc: page.getByRole("navigation", { name: "Navigasi utama" }).getByRole("button", { name: "Buat" }), pad: 0, side: "tl" },
            { n: 2, loc: page.getByRole("navigation", { name: "Pintasan" }).getByRole("link", { name: "Cek Ongkir" }), pad: 2, side: "tl" },
            { n: 3, loc: page.getByRole("navigation", { name: "Navigasi utama" }).getByRole("link", { name: /^Kiriman/ }), pad: 0, side: "tl" },
            { n: 4, loc: tugasCard, pad: 2, side: "tl" },
          ]
        : [
            { n: 1, loc: page.getByRole("button", { name: /Buat Kiriman/ }).or(page.getByRole("link", { name: /Buat Kiriman/ })).first(), side: "tl" },
            { n: 2, loc: page.getByRole("button", { name: /Cek Ongkir & Resi/ }).or(page.getByRole("link", { name: /Cek Ongkir & Resi/ })), side: "tl" },
            { n: 3, loc: page.getByRole("button", { name: "Kiriman", exact: true }).or(page.getByRole("link", { name: "Kiriman", exact: true })), side: "tl" },
            { n: 4, loc: tugasCard, pad: 2, side: "tl" },
          ],
    })
    // Part 2 of `mengenal`: top search + account menu with Ukuran Teks (100% / 112% / 125%).
    await page.setViewportSize({ width: WN, height: PHONE ? 760 : 660 })
    // The platform has a WhatsApp number; an empty local database has none.
    await page.route("**/api/app/support", (r) => r.fulfill({ json: { ok: true, data: { whatsapp: "6281200000000", email: null } } }))
    await page.getByRole("button", { name: /^Menu akun/ }).first().click()
    const menu = page.getByRole("menu").first()
    await menu.waitFor()
    await settle(page, 350)
    const searchBtn = PHONE ? page.getByRole("button", { name: /Cari menu/i }).first() : page.locator("[data-shell-search]")
    await shot(page, "mengenal-2-akun", {
      clip: [page.locator("header").first(), menu],
      margin: 10,
      marks: [
        { n: 5, loc: searchBtn, pad: 4, side: "bl" },
        { n: 6, loc: [menu.getByText("Ukuran Teks"), menu.getByRole("menuitemradio", { name: /125%/ })], pad: 4, side: "l" },
      ],
    })
    await page.keyboard.press("Escape")
    await normal(page)
  })

  await section("cek ongkir", async () => {
    await page.goto(`${APP}/kasir/cek-cepat`)
    await tall(page, 1700, WN)
    await page.getByLabel("Kecamatan tujuan").fill("tebet")
    const hit = page.getByRole("option", { name: /Kec\. Tebet|Tebet Barat/ }).first()
    await hit.waitFor()
    await shot(page, "ongkir-1-kecamatan", {
      clip: await content(page),
      marks: [
        { n: 1, loc: page.getByLabel("Kecamatan tujuan"), label: "Ketik kecamatan" },
        { n: 2, loc: hit, pad: 2, side: "br", label: "Pilih kecamatan" },
      ],
    })
    await hit.click()
    const kel = page.getByRole("option", { name: /Tebet Barat/ }).first()
    if (await kel.isVisible({ timeout: 3000 }).catch(() => false)) await kel.click()
    const list = page.getByRole("list", { name: "Daftar ekspedisi" })
    await list.waitFor()
    await settle(page, 900)
    await shot(page, "ongkir-2-hasil", {
      clip: await content(page),
      marks: [
        { n: 3, loc: list.getByRole("listitem").first(), pad: 2, side: "tl" },
        { n: 4, loc: page.locator("#kurir-JT").getByRole("button", { name: /^Buat Kiriman/ }), side: "tl" },
      ],
    })
    await normal(page)
  })

  await section("kiriman satuan", async () => {
    await page.goto(`${APP}/kasir`)
    await tall(page, 2200)
    await settle(page)
    await shot(page, "kirim-1-pengirim-penerima", {
      clip: [card(page, "pihak-senders"), card(page, "pihak-recipients")],
      marks: [
        { n: 1, loc: page.getByRole("list", { name: "Pilihan pengirim" }), pad: 2, side: "tl" },
        { n: 2, loc: page.getByRole("list", { name: "Pilihan penerima" }), pad: 2, side: "tl" },
      ],
    })
    await pickSender(page, /Ibu Siti Nisa/).click()
    await pickRecipient(page, /Rina Kartika/).click()
    await jnt(page).waitFor()
    await page.getByLabel("Isi paket", { exact: true }).fill("Pakaian")
    await shot(page, "kirim-2-detail-paket", {
      clip: card(page, "paket-judul"),
      marks: [
        { n: 3, loc: page.getByRole("button", { name: "Non-COD" }) },
        { n: 4, loc: page.getByRole("button", { name: "1 kg", exact: true }) },
        { n: 5, loc: page.getByLabel("Isi paket", { exact: true }) },
      ],
    })
    await jnt(page).click()
    await shot(page, "kirim-3-pilih-ekspedisi", { clip: card(page, "pilih-ekspedisi"), marks: [{ n: 6, loc: jnt(page), pad: 2, side: "tl", label: "Pilih ekspedisi" }] })
    await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
    await page.getByRole("button", { name: "Tunai" }).click()
    await page.getByLabel("Uang diterima").fill("20000")
    const ack = page.locator("label", { hasText: "Isi paket bukan barang terlarang atau berbahaya" }).or(page.getByText("Isi paket bukan barang terlarang atau berbahaya")).first()
    if (PHONE) await phoneFrame(page, ack, card(page, "ringkasan-judul"))
    await shot(page, "kirim-4-bayar", {
      clip: PHONE ? undefined : card(page, "ringkasan-judul"),
      from: PHONE ? card(page, "ringkasan-judul") : undefined,
      marks: [
        { n: 7, loc: ["QRIS gerai", "Tunai", "Transfer", "Bayar nanti"].map((name) => page.getByRole("button", { name })), pad: 5 },
        { n: 8, loc: page.getByLabel("Uang diterima") },
        { n: 9, loc: ack, pad: 6, side: "r" },
        { n: 10, loc: primary(page, /Tandai Lunas & Cetak/), side: PHONE ? "tr" : "br" },
      ],
    })
    await primary(page, /Tandai Lunas & Cetak/).click()
    await page.getByText("Resi terbit").first().waitFor()
    await closePrintSheet(page)
    await normal(page)
    await shot(page, "kirim-5-resi-terbit", {
      clip: [main(page).locator("h1").first(), main(page).locator('[data-slot="card"]').first()],
      marks: [
        { n: 11, loc: page.getByText(/Resi JT\d{10}/).first() },
        { n: 12, loc: page.getByRole("button", { name: "Cetak Label" }).first(), side: "r" },
      ],
    })
  })

  await section("cetak label", async () => {
    const onIssued = await page.getByRole("button", { name: "Cetak Label" }).first().isVisible().catch(() => false)
    if (!onIssued) {
      const list = await (await page.context().request.get(`${APP}/api/app/shipments`)).json()
      await page.goto(`${APP}/kiriman/${(list.data.items ?? list.data.rows ?? [])[0].slug}`)
    }
    await page.getByRole("button", { name: /^Cetak (Ulang )?Label/ }).first().click()
    await page.getByTitle("Pratinjau label").waitFor()
    await tall(page, PHONE ? 1100 : 980) // desktop: the change notice pushes the label down
    await settle(page, 1200)
    const dlg = page.getByRole("dialog")
    await shot(page, "cetak-1-laci", {
      clip: dlg,
      margin: 0,
      marks: [
        { n: 1, loc: dlg.getByRole("button", { name: "Ganti kertas" }), pad: 4, side: "tr" },
        { n: 2, loc: dlg.getByTitle("Pratinjau label"), pad: 0, side: "br" },
        { n: 3, loc: [dlg.getByRole("button", { name: /^Cetak( Ulang)?$/ }).first(), dlg.getByRole("button", { name: "Buka PDF" })], pad: 4, side: "tr" },
      ],
    })
    await page.getByRole("button", { name: "Tutup" }).first().click()
    await normal(page)
  })

  await section("detail kiriman", async () => {
    const list = await (await page.context().request.get(`${APP}/api/app/shipments`)).json()
    const newest = (list.data.items ?? list.data.rows ?? [])[0]
    await page.goto(`${APP}/kiriman/${newest.slug}`)
    await page.waitForURL(/\/kiriman\/[0-9a-z]{7}$/)
    await tall(page, 1700)
    await settle(page, 700)
    const stages = page.locator('[aria-label="Tahapan proses pengiriman"]:visible')
    await stages.waitFor()
    const statusCard = main(page).locator('[data-slot="card"]').filter({ has: stages }).first()
    await shot(page, "lacak-1-detail-inv", {
      clip: [main(page).locator("h1").first(), statusCard],
      marks: [
        { n: 2, loc: stages, pad: 4, side: "tl" },
        { n: 3, loc: page.getByRole("button", { name: /Sinkronkan Status/ }).first(), side: "r" },
      ],
    })
    await normal(page)
  })

  await section("pengirim baru", async () => {
    await page.goto(`${APP}/kasir`)
    await tall(page, 1700)
    await settle(page)
    for (const [stem, side, name] of [["kontak-0-buka-pengirim", "pihak-senders", /Pengirim Baru/i], ["penerima-0-buka", "pihak-recipients", /Penerima Baru/i]])
      await shot(page, stem, { clip: card(page, side), marks: [{ n: 1, loc: card(page, side).getByRole("button", { name }), pad: 4, side: "l" }] })
    // The recipient form first: it is closed again without saving.
    await card(page, "pihak-recipients").getByRole("button", { name: /Penerima Baru/i }).click()
    const rbox = PHONE ? card(page, "pihak-recipients") : page.getByRole("dialog")
    await rbox.getByLabel("Nama penerima").fill("Bu Ratna Dewi")
    await rbox.getByLabel("Nomor HP penerima").fill("081366668888")
    await rbox.getByLabel("Kecamatan", { exact: true }).fill("tebet")
    await page.getByRole("option", { name: /Kec\. Tebet|Tebet/ }).first().click()
    await rbox.getByLabel("Kelurahan / desa").waitFor()
    await page.getByRole("option", { name: /Tebet Barat/ }).first().click()
    await rbox.getByText(/Kode pos \d{5}/).waitFor()
    await rbox.getByLabel("Alamat lengkap").fill("Jl. Tebet Raya No. 12, RT 03/RW 05, sebelah apotek")
    await settle(page, 500)
    await shot(page, "penerima-0-formulir", {
      clip: rbox,
      margin: PHONE ? 10 : 0,
      marks: [
        { n: 2, loc: [rbox.getByLabel("Nama penerima"), rbox.getByLabel("Nomor HP penerima")] },
        { n: 3, loc: [rbox.getByLabel("Kecamatan", { exact: true }), rbox.getByLabel("Kelurahan / desa")] },
        { n: 4, loc: rbox.getByLabel("Alamat lengkap") },
        { n: 5, loc: rbox.getByRole("button", { name: /^Simpan/ }) },
      ],
    })
    await page.goto(`${APP}/kasir`)
    await tall(page, 1700)
    await settle(page)
    await card(page, "pihak-senders").getByRole("button", { name: /Pengirim Baru/i }).click()
    // DEC-260 (TASK-725): desktop uses a dialog; phones unfold the form inline inside the Pengirim card.
    const box = PHONE ? card(page, "pihak-senders") : page.getByRole("dialog")
    const nameField = box.getByLabel(/^Nama pengirim/)
    const phoneField = box.getByLabel(/^Nomor WhatsApp/)
    const saveBtn = box.getByRole("button", { name: /^Simpan/ })
    await nameField.waitFor()
    await nameField.fill("Pak Hendra Gunawan")
    await phoneField.fill("081355557777")
    await shot(page, "kontak-1-pengirim-baru", {
      clip: box,
      margin: PHONE ? 10 : 0,
      marks: [
        { n: 2, loc: nameField },
        { n: 3, loc: phoneField, side: "br" },
        { n: 4, loc: saveBtn },
      ],
    })
    // Save the unverified sender so the counter WhatsApp verification box appears on the Pengirim card.
    await saveBtn.click()
    const sendTest = card(page, "pihak-senders").getByRole("link", { name: /Kirim pesan uji/ })
    const confirmWa = card(page, "pihak-senders").getByRole("button", { name: /Pengirim sudah menerima/ })
    await confirmWa.waitFor()
    await settle(page, 350)
    await shot(page, "kontak-2-verifikasi", {
      clip: card(page, "pihak-senders"),
      marks: [
        { n: 5, loc: sendTest, pad: 4, side: "tl" },
        { n: 6, loc: confirmWa, pad: 4, side: "br" },
      ],
    })
    await normal(page)
  })

  await section("cod", async () => {
    await page.goto(`${APP}/kasir`)
    await tall(page)
    await settle(page)
    await page.getByRole("button", { name: "COD Barang" }).click()
    await pickSender(page, /Toko Hijab Nisa/).click()
    await pickRecipient(page, /Dewi Lestari/).click()
    await page.getByLabel("Harga barang (COD)").fill("150000")
    await jnt(page).waitFor()
    await page.getByLabel("Isi paket", { exact: true }).fill("Hijab 3 pcs")
    await settle(page, 900)
    await shot(page, "cod-1-harga-barang", {
      clip: card(page, "paket-judul"),
      marks: [
        { n: 1, loc: page.getByRole("button", { name: "COD Barang" }) },
        { n: 2, loc: page.getByLabel("Harga barang (COD)") },
        { n: 3, loc: page.locator('[aria-label="Biaya COD"]'), pad: 4 },
      ],
    })
    await jnt(page).click()
    await page.getByRole("checkbox", { name: "Isi paket bukan barang terlarang atau berbahaya" }).check()
    await settle(page, 700)
    const ringkasan = card(page, "ringkasan-judul")
    if (PHONE) await phoneFrame(page, ringkasan.getByText("Isi paket bukan barang terlarang atau berbahaya"), ringkasan)
    await shot(page, "cod-2-ringkasan", {
      clip: PHONE ? undefined : ringkasan,
      from: PHONE ? ringkasan : undefined,
      marks: [
        { n: 4, loc: [ringkasan.getByText("Ditagih kurir ke penerima"), ringkasan.getByText("Estimasi cair ke pengirim"), ringkasan.getByText(/^Rp 150\.000$/)], pad: 5, side: "r", at: PHONE ? [0.63, 0.5] : null, label: "Cek nominal" },
        { n: 5, loc: primary(page, /Simpan & Cetak/), side: PHONE ? "tr" : "br", label: "Tekan Simpan" },
      ],
    })
    // Issue the COD shipment, reconcile its mock invoice as owner, then capture COD payout as Kasir (no cost/margin).
    await primary(page, /Simpan & Cetak/).click()
    await page.getByText("Resi terbit").first().waitFor()
    await closePrintSheet(page)
    const invLink = await page.getByRole("link", { name: /^Buka INV / }).getAttribute("href")
    const codSlug = invLink.split("/").pop()
    const o = await open({ width: 1280, height: 800 }, "198.51.100.94")
    await login(o.page, st.ownerEmail)
    const ownerPost = api(o.page)
    await ownerPost("/dev/mock-invoices", {})
    await ownerPost("/finance/sync", {})
    await o.ctx.close()

    await page.goto(`${APP}/kiriman/${codSlug}`)
    await tall(page, 1800)
    await page.getByLabel("Nominal pencairan").waitFor()
    await page.getByLabel("Nominal pencairan").fill("150000")
    await settle(page, 400)
    const payCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByLabel("Nominal pencairan") }).first()
    await shot(page, "cod-3-cairkan", {
      clip: payCard,
      marks: [
        { n: 6, loc: payCard.getByText(/^Hak COD pengirim/), pad: 4, side: "tl" },
        { n: 7, loc: [payCard.getByLabel("Nominal pencairan"), payCard.getByRole("button", { name: "Transfer" })], pad: 4, side: "tr" },
        { n: 8, loc: payCard.getByRole("button", { name: "Cairkan ke Pengirim" }), pad: 4, side: "r" },
      ],
    })
    await normal(page)
  })

  await section("paket massal", async () => {
    await page.goto(`${APP}/kasir/multi`)
    await tall(page, 2100, WN)
    await card(page, "baris-judul").waitFor({ timeout: 15000 })
    await settle(page, 800)
    await shot(page, "massal-1-layanan", {
      clip: [main(page).locator("h1").first(), card(page, "pengirim-judul"), card(page, "layanan-judul")],
      marks: [
        { n: 1, loc: PHONE ? page.locator("#pengirim-judul") : card(page, "pengirim-judul"), pad: PHONE ? 6 : 0, side: PHONE ? "r" : "tl" },
        { n: 2, loc: PHONE ? page.locator("#layanan-judul") : card(page, "layanan-judul"), pad: PHONE ? 6 : 0, side: PHONE ? "r" : "tl" },
      ],
    })
    await pickSender(page, /Ibu Siti Nisa/).click()
    await settle(page, 300)
    if (PHONE) {
      // `Periksa Baris` sits in a bar fixed to the bottom of the screen: a screen that ends right under the card keeps
      // the picture free of the empty canvas a tall one would leave between them.
      const cb = await card(page, "baris-judul").boundingBox()
      await page.setViewportSize({ width: 390, height: Math.ceil(cb.y + cb.height + 96) })
      await settle(page, 300)
    }
    await shot(page, "massal-2-berkas", {
      clip: [card(page, "baris-judul"), page.getByRole("button", { name: "Periksa Baris" })],
      marks: [
        { n: 5, loc: [page.getByText("Unggah Excel/CSV").first(), page.getByText("Unduh Template").first()], pad: 5, side: "tr", label: "Unggah berkas" },
        { n: 6, loc: page.getByRole("button", { name: "Periksa Baris" }), pad: 4, side: "r", label: "Periksa baris" },
      ],
    })
    // Manual multi-recipient row shot (without Excel/CSV)
    await tall(page, 2100, WN)
    const manualRow = card(page, "baris-judul").locator("ol > li").first()
    await manualRow.getByLabel("Nama penerima").fill("Rina Kartika")
    await manualRow.getByLabel("No HP").fill("085712348821")
    await manualRow.getByLabel("Alamat").fill("Jl. Tebet Barat No. 14")
    await manualRow.getByLabel("Isi paket").fill("Pakaian")
    await settle(page, 300)
    await shot(page, "massal-3-manual", {
      clip: [card(page, "baris-judul"), page.getByRole("button", { name: "Tambah Baris" })],
      marks: [
        { n: 3, loc: manualRow, pad: 4, side: "tl", label: "Isi penerima" },
        { n: 4, loc: page.getByRole("button", { name: "Tambah Baris" }), pad: 4, side: "r", label: "Tambah baris" },
      ],
    })
    await normal(page)
  })

  await section("shift kas", async () => {
    await page.goto(`${APP}/kasir/shift`)
    await tall(page, 1700, WN)
    await page.getByLabel("Modal awal laci").waitFor()
    await page.getByLabel("Modal awal laci").fill("150000")
    await settle(page, 350)
    const openCard = main(page).locator('[data-slot="card"]').filter({ hasText: "Buka shift loket" }).first()
    await shot(page, "shift-1-buka", {
      clip: [main(page).locator("h1").first(), openCard],
      marks: [
        { n: 1, loc: page.getByLabel("Modal awal laci"), pad: 4, label: "Modal awal" },
        { n: 2, loc: page.getByRole("button", { name: "Buka Shift" }), pad: 4, side: "r", label: "Buka shift" },
      ],
    })
    await page.getByRole("button", { name: "Buka Shift" }).click()
    await page.getByLabel("Uang tunai fisik dihitung").waitFor()
    await page.getByLabel("Uang tunai fisik dihitung").fill("148000")
    await settle(page, 400)
    const closeCard = main(page).locator('[data-slot="card"]').filter({ hasText: "Tutup shift" }).first()
    await shot(page, "shift-2-tutup", {
      clip: closeCard,
      marks: [
        { n: 3, loc: page.getByLabel("Uang tunai fisik dihitung"), pad: 4, label: "Uang fisik" },
        { n: 4, loc: page.getByRole("radiogroup", { name: "Alasan selisih" }).or(closeCard.locator("fieldset")).first(), pad: 4, side: "tl", label: "Alasan selisih" },
        { n: 5, loc: page.getByRole("button", { name: "Tutup Shift" }), pad: 4, side: "r", label: "Tutup shift" },
      ],
    })
    await normal(page)
  })

  await section("cek resi", async () => {
    let list = await get("/shipments")
    let newest = (list.items ?? list.rows ?? [])[0]
    if (!newest) {
      const issued = await issue("JT")
      newest = { slug: issued.slug, awb_number: issued.awb }
    }
    const query = newest.awb_number ?? newest.slug
    await page.goto(`${APP}/kasir/cek-resi`)
    await tall(page, 1700, WN)
    await page.getByLabel("Nomor INV, resi, atau HP penerima").fill(query)
    await page.getByRole("button", { name: "Cari", exact: true }).click()
    await main(page).locator('[data-slot="card"]').first().waitFor({ timeout: 10000 })
    await settle(page, 500)
    await shot(page, "cekresi-1-hasil", {
      clip: [main(page).locator("h1").first(), main(page).locator("form").first(), main(page).locator('[data-slot="card"]').first()],
      marks: [
        { n: 1, loc: page.getByLabel("Nomor INV, resi, atau HP penerima"), pad: 4, label: "Ketik resi/INV" },
        { n: 2, loc: page.getByRole("button", { name: "Cari", exact: true }), pad: 4, side: "r", label: "Cari" },
        { n: 3, loc: main(page).getByRole("link", { name: "Detail" }).first(), pad: 4, side: "l", label: "Buka detail" },
      ],
    })
    await page.getByLabel("Nomor INV, resi, atau HP penerima").fill("JP9998887776")
    await page.getByRole("button", { name: "Cari", exact: true }).click()
    await page.getByText("Resi ini bukan kiriman gerai Anda").waitFor({ timeout: 10000 })
    await settle(page, 400)
    const extCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Resi ini bukan kiriman gerai Anda" }) }).first()
    await shot(page, "cekresi-2-eksternal", {
      clip: PHONE ? [extCard] : [main(page).locator('[data-slot="card"]').first(), extCard],
      marks: [
        { n: 4, loc: page.getByRole("button", { name: "Salin Resi" }), pad: 4, side: PHONE ? "r" : "l", label: "Salin resi" },
      ],
    })
    await normal(page)
  })

  await section("cetak massal", async () => {
    await issue("JT")
    await page.goto(`${APP}/kiriman/cetak-massal`)
    await tall(page, 1700, WN)
    await page.getByRole("checkbox").first().waitFor({ timeout: 10000 })
    await settle(page, 500)
    await page.getByRole("checkbox").first().check()
    await settle(page, 300)
    const listCard = main(page).locator('[data-slot="card"]').first()
    const printBtn = page.getByRole("button", { name: /^Cetak/ }).last()
    if (PHONE) {
      const cb = await listCard.boundingBox()
      await page.setViewportSize({ width: 390, height: Math.min(1250, Math.ceil(cb.y + cb.height + 96)) })
      await settle(page, 300)
    }
    await shot(page, "cetakmassal-1-pilih", {
      clip: [main(page).locator("h1").first(), listCard, printBtn],
      marks: [
        { n: 1, loc: main(page).getByRole("navigation", { name: "Status cetak" }).or(main(page).getByRole("button", { name: "Belum Cetak" })).or(main(page).getByRole("link", { name: "Belum Cetak" })).first(), pad: 2, side: PHONE ? "in" : "tl", label: "Status cetak" },
        { n: 2, loc: main(page).getByRole("group", { name: "Format label" }), pad: 4, side: "tl", label: "Format label" },
        { n: 3, loc: main(page).getByRole("button", { name: /Pilih Semua|Batal Pilih/ }).first(), pad: 4, side: "l", label: "Pilih resi" },
        { n: 4, loc: printBtn, pad: 4, side: "r", label: "Cetak PDF" },
      ],
    })
    await normal(page)
  })

  await section("layar pelanggan", async () => {
    await page.goto(`${APP}/kasir`)
    await tall(page, 1700, WN)
    await settle(page, 500)
    const displayBtn = page.getByRole("button", { name: /^Layar Pelanggan/ }).first()
    await displayBtn.click()
    const dlg = page.getByRole("dialog")
    await dlg.waitFor()
    const pairBtn = dlg.getByRole("button", { name: /Pasangkan Layar|Buat Kode Baru/ })
    await pairBtn.waitFor()
    await pairBtn.click()
    await dlg.getByAltText("QR untuk memasangkan layar pelanggan").waitFor({ timeout: 10000 })
    const pairUrl = (await dlg.locator("code").first().textContent()).trim()
    await settle(page, 400)
    await shot(page, "layar-1-hubung", {
      clip: dlg,
      margin: 0,
      marks: [
        { n: 1, loc: dlg.getByAltText("QR untuk memasangkan layar pelanggan"), pad: 6, side: "r", label: "Pindai QR" },
      ],
    })
    await dlg.getByRole("button", { name: /Close|Tutup/i }).or(dlg.locator("button").first()).first().click().catch(() => page.keyboard.press("Escape"))
    await page.keyboard.press("Escape")
    await settle(page, 300)
    // Put a real checkout quote on /kasir so the paired customer screen shows live prices.
    await pickSender(page, /Ibu Siti Nisa/).click()
    await pickRecipient(page, /Rina Kartika/).click()
    await jnt(page).waitFor()
    await jnt(page).click()
    await settle(page, 1200)
    const disp = await open({ width: PHONE ? 390 : 1024, height: PHONE ? 844 : 680 }, "198.51.100.96")
    const targetUrl = pairUrl.replace(".geraiexpress.localhost", ".geraiexpress.localhost")
    await disp.page.goto(targetUrl)
    await disp.page.getByText("Total Bayar").waitFor({ timeout: 12000 })
    await settle(disp.page, 500)
    await shot(disp.page, "layar-2-tampil", {
      clip: disp.page.locator("main").first(),
      margin: 0,
      marks: [
        { n: 2, loc: disp.page.locator("[data-total]"), pad: 6, side: "l", label: "Total bayar" },
      ],
    })
    await disp.ctx.close()
    await normal(page)
  })

  await section("kontak penerima", async () => {
    await page.goto(`${APP}/kontak/penerima`)
    await tall(page, 1700, WN)
    await page.getByRole("link", { name: "Rina Kartika" }).first().waitFor()
    await settle(page, 500)
    await shot(page, "penerima-1-daftar", {
      clip: await content(page),
      marks: [
        { n: 1, loc: page.getByLabel("Cari nama, nomor HP atau kecamatan"), pad: 4, label: "Cari penerima" },
        { n: 2, loc: page.getByRole("button", { name: /Tambah Penerima/ }), pad: 4, side: "l", label: "Tambah baru" },
        { n: 3, loc: page.getByRole("button", { name: "Ubah" }).first(), pad: 4, side: "l", label: "Ubah data" },
      ],
    })
    await page.getByRole("link", { name: "Rina Kartika" }).first().click()
    await main(page).getByRole("link", { name: /Buat Kiriman/ }).first().waitFor()
    await settle(page, 500)
    await shot(page, "penerima-2-detail", {
      clip: [main(page).locator("h1").first(), main(page).locator('[data-slot="card"]').first()],
      marks: [
        { n: 4, loc: main(page).getByRole("link", { name: /Buat Kiriman/ }).first(), pad: 4, side: "l", label: "Buat kiriman" },
      ],
    })
    await normal(page)
  })

  await section("tiket", async () => {
    // One made-up ticket, so the list shows what a ticket looks like.
    const { slug } = await issue("JT")
    await post("/tickets", { slug, type: "order", category: "StuckProgress", message: "Paket belum bergerak sejak kemarin, mohon dibantu cek posisinya." })
    await page.goto(`${APP}/tiket`)
    await tall(page, 1500, WN)
    await page.getByRole("button", { name: /Buat Tiket/ }).first().waitFor()
    await settle(page, 500)
    await shot(page, "tiket-1-daftar", {
      clip: [main(page).locator("h1").first(), page.getByRole("region", { name: "Daftar tiket" }).getByRole("tablist"), page.getByRole("region", { name: "Daftar tiket" }).getByRole("listitem").first()],
      marks: [
        // The phone has no room for this badge beside the tabs.
        ...(PHONE ? [] : [{ n: 4, loc: page.getByRole("tab", { name: /Perlu Dibalas/ }), pad: 4, side: "tl" }]),
        { n: 1, loc: page.getByRole("button", { name: /Buat Tiket/ }).first(), pad: 4, side: "l", label: "Buat tiket" },
      ],
    })
    await normal(page)
  })

  await section("keamanan akun", async () => {
    await page.goto(`${APP}/akun`)
    await tall(page, 2100, WN)
    await page.getByRole("heading", { name: "Ganti Kata Sandi" }).waitFor()
    await settle(page, 500)
    const pwCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Ganti Kata Sandi" }) }).first()
    const sessCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Perangkat yang masuk" }) }).first()
    await shot(page, "akun-2-keamanan", {
      clip: [pwCard, sessCard],
      marks: [
        { n: 3, loc: pwCard.getByRole("button", { name: "Ganti Kata Sandi" }), pad: 4, side: "l", label: "Ganti sandi" },
        { n: 4, loc: sessCard.getByText("Perangkat ini").first(), pad: 4, side: "r", label: "Cek perangkat" },
      ],
    })
    await normal(page)
  })

  await section("notifikasi", async () => {
    await page.goto(`${APP}/notifikasi`)
    await tall(page, 1500, WN)
    await page.getByRole("heading", { name: "Notifikasi" }).first().waitFor()
    await settle(page, 500)
    await shot(page, "notifikasi-1-daftar", {
      clip: await content(page),
      marks: [{ n: 3, loc: main(page).locator('[data-slot="card"] li').first(), pad: 4, side: "tr", label: "Ketuk kabar" }],
    })
    await normal(page)
  })

  await section("bayar batal", async () => {
    ids ??= { senderId: (await get("/contacts/senders")).items[0].id, recipientId: (await get("/contacts/recipients")).items[0].id }
    const { slug } = await post("/quotes/freeze", { destinationAreaId: TEBET, weightGram: 1000, mode: "none", serviceCode: "JT" })
    await post(`/shipments/${slug}/parties`, { ...ids, content: "Sepatu", prohibitedAck: true })
    await post(`/shipments/${slug}/dispatch`, {})

    await page.goto(`${APP}/kiriman?tab=belum-dibayar`)
    await tall(page, 1700, 1240)
    await page.getByRole("button", { name: "Tandai Lunas" }).first().waitFor()
    await settle(page, 500)
    await shot(page, "batal-1-lunas", {
      clip: await content(page),
      marks: [
        { n: 1, loc: page.getByRole("link", { name: /Belum Dibayar/ }).first(), pad: 4, side: "tl" },
        { n: 2, loc: page.getByRole("button", { name: "Tandai Lunas" }).first(), pad: 4, side: "r" },
      ],
    })

    // Pay the parcel so the detail cancellation fold displays both `Batalkan Pembayaran` and `Batalkan Kiriman`.
    await post(`/shipments/${slug}/payment`, { method: "qris" }, { "idempotency-key": `pdn${slug}pay01` })
    await page.goto(`${APP}/kiriman/${slug}`)
    await tall(page, 1800)
    await page.getByRole("button", { name: /^Batalkan kiriman/ }).click()
    await page.getByLabel("Alasan pembatalan").fill("pengirim batal kirim")
    await settle(page, 400)
    const cancelCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByLabel("Alasan pembatalan") }).first()
    await shot(page, "batal-2-batalkan", {
      clip: cancelCard,
      marks: [
        { n: 5, loc: page.getByLabel("Alasan pembatalan"), pad: 4, side: "tr" },
        { n: 6, loc: page.getByRole("button", { name: "Batalkan Kiriman" }), pad: 4, side: "r" },
      ],
    })
    // Clean up this throwaway parcel so it does not crowd later queues.
    await post(`/shipments/${slug}/cancel`, { reason: "bersihkan draf panduan" }).catch(() => {})
    await normal(page)
  })

  await section("daftar kiriman", async () => {
    await page.goto(`${APP}/kiriman`)
    await tall(page, 1900, 1240)
    await settle(page, 800)
    await shot(page, "lacak-2-daftar-kiriman", {
      clip: await content(page),
      marks: [{ n: 1, loc: page.getByLabel("Cari INV, resi, nama, atau HP"), pad: 4, side: "tr" }],
    })
    await normal(page)
  })
  await ctx.close()
}

// --- C. Owner settings (no cost, margin, discount or balance on these screens) ---------------------------------
{
  const { ctx, page } = await open()
  await login(page, st.ownerEmail)

  await section("aktif-1-mengantar", async () => {
    // The local gerai has no Partner record, so what Mengantar still asks for is stubbed (DEC-383).
    await page.route("**/api/app/workspace", async (r) => {
      const res = await r.fetch()
      const json = await res.json()
      json.data.hints.mengantarAccount = { email: "berkahjaya@contoh.test", password: false, kyc: "unverified", shipped: false }
      await r.fulfill({ response: res, json })
    })
    await page.goto(`${APP}/`)
    await tall(page, 1500, WN)
    const gate = page.getByRole("region", { name: "Aktifkan akun Mengantar" })
    await gate.waitFor()
    await gate.getByText("Saya sudah bisa masuk ke Mengantar").click()
    await gate.getByText("Data verifikasi sudah saya kirim").click()
    await settle(page, 500)
    await shot(page, "aktif-1-mengantar", {
      clip: [gate],
      marks: [
        { n: 1, loc: gate.getByRole("link", { name: /Buka Mengantar/ }), pad: 4, side: "tr" },
        { n: 2, loc: [gate.getByRole("checkbox").nth(0), gate.getByText("Saya sudah bisa masuk ke Mengantar")], pad: 6, side: "r" },
        { n: 3, loc: [gate.getByRole("checkbox").nth(1), gate.getByText("Data verifikasi sudah saya kirim")], pad: 6, side: "r" },
        { n: 4, loc: gate.getByRole("button", { name: "Periksa Akun" }), pad: 4, side: PHONE ? "br" : "tr" },
      ],
    })
    await normal(page)
    await page.unroute("**/api/app/workspace")
  })

  await section("siap-0-profil", async () => {
    await page.goto(`${APP}/pengaturan/profil`)
    await tall(page, 2300, WN)
    await page.getByRole("button", { name: /Pakai lokasi saya/i }).waitFor()
    await settle(page, 1000)
    const idCard = main(page).locator('[data-slot="card"]').filter({ hasText: "Identitas gerai" }).first()
    const addrCard = main(page).locator('[data-slot="card"]').filter({ hasText: "Alamat jemput" }).first()
    await shot(page, "siap-0-profil", {
      clip: PHONE ? [idCard, addrCard] : [main(page).locator("h1").first(), idCard, addrCard],
      marks: [
        { n: 1, loc: page.getByLabel("Jam buka"), pad: 4, side: "tr" },
        { n: 2, loc: page.getByRole("button", { name: /Pakai lokasi saya/i }), pad: 4, side: "tr" },
      ],
    })
    await normal(page)
  })

  await section("siap-1-mengantar", async () => {
    await page.goto(`${APP}/pengaturan/mengantar`)
    await tall(page, 2000, WN)
    await settle(page, 1000)
    const statusCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Status koneksi" }) }).first()
    const sellerWebCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Akun Seller Web Mengantar" }) }).first()
    await hideMoney(page)
    await shot(page, "siap-1-mengantar", {
      clip: PHONE ? [statusCard, sellerWebCard] : [main(page).locator("h1").first(), statusCard, sellerWebCard],
      marks: [
        { n: 3, loc: page.getByText(/Sinkron otomatis aktif|Status otomatis aktif|Webhook aktif/).first(), pad: 4, side: "br" },
        { n: 4, loc: page.getByRole("link", { name: /Buka Mengantar/ }).or(page.getByRole("button", { name: /Buka Mengantar/ })).first(), side: "r" },
      ],
    })
    await normal(page)
  })

  await section("keuangan", async () => {
    const ownerPost = api(page)
    await ownerPost("/dev/mock-invoices", { topUp: 500000 }).catch(() => {})
    await ownerPost("/finance/sync", {}).catch(() => {})
    await page.goto(`${APP}/keuangan`)
    await tall(page, 2100, WN)
    await page.getByRole("button", { name: /Sinkronkan Sekarang/ }).waitFor()
    await settle(page, 800)
    const labaCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Ringkasan laba" }) }).first()
    await hideMoney(page)
    await shot(page, "keuangan-1-ringkasan", {
      clip: [main(page).locator("h1").first(), labaCard],
      marks: [
        { n: 1, loc: page.getByRole("button", { name: /Sinkronkan Sekarang/ }), pad: 4, side: "l", label: "Sinkronkan" },
        { n: 2, loc: labaCard.getByRole("link", { name: /Lihat daftar|Tutup daftar/ }).first(), pad: 4, side: "r", label: "Utang COD" },
      ],
    })
    await page.goto(`${APP}/keuangan?tab=mutasi`)
    await tall(page, 2000, WN)
    await page.getByRole("link", { name: /Ekspor CSV/ }).first().waitFor({ timeout: 10000 })
    await settle(page, 700)
    const mutCard = main(page).locator('[data-slot="card"]').first()
    await hideMoney(page)
    await shot(page, "keuangan-2-csv", {
      clip: [main(page).locator('[role="tablist"]').or(main(page).getByRole("link", { name: "Ringkasan & Saldo" }).first()).first(), mutCard],
      marks: [
        { n: 3, loc: main(page).getByRole("button", { name: /^Periode:/ }).or(main(page).getByRole("combobox", { name: /^Periode:/ })).first(), pad: 4, side: "tl", label: "Pilih periode" },
        { n: 4, loc: main(page).getByRole("link", { name: /Ekspor CSV/ }).first(), pad: 4, side: "l", label: "Ekspor CSV" },
      ],
    })
    await normal(page)
  })

  await section("packing", async () => {
    await page.goto(`${APP}/pengaturan/packing`)
    await tall(page, 1800, WN)
    await page.getByRole("button", { name: /Tambah Item/ }).first().waitFor()
    await page.getByRole("button", { name: /Tambah Item/ }).first().click()
    await settle(page, 400)
    const nameInput = page.locator('input[aria-label^="Nama item"]:visible, input[id^="pk-n-"]:visible').last()
    await nameInput.fill("Bubble wrap")
    const priceInput = page.locator('input[aria-label^="Harga item"]:visible, input[id^="pk-p-"]:visible').last()
    await priceInput.fill("3000")
    const listCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Daftar packing" }) }).first()
    const feeCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Biaya Layanan Loket" }) }).first()
    await shot(page, "packing-1-daftar", {
      clip: [listCard, feeCard],
      marks: [
        { n: 1, loc: listCard.getByRole("button", { name: /Tambah Item/ }).first(), pad: 4, side: "l", label: "Tambah item" },
        { n: 2, loc: feeCard.getByRole("switch").first(), pad: 6, side: "l", label: "Biaya loket" },
      ],
    })
    await normal(page)
  })

  await section("ekspedisi aktif", async () => {
    await page.goto(`${APP}/pengaturan/ekspedisi`)
    await tall(page, 2100, WN)
    await page.getByRole("heading", { name: "Jam jemput utama" }).waitFor()
    await settle(page, 800)
    const hourCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Jam jemput utama" }) }).first()
    const listCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Daftar ekspedisi" }) }).first()
    const firstRow = listCard.locator("ul > li").first()
    await hideMoney(page)
    await shot(page, "ekspedisi-1-atur", {
      clip: PHONE ? [hourCard, firstRow] : [hourCard, listCard.locator("ul > li").nth(0), listCard.locator("ul > li").nth(1), listCard.locator("ul > li").nth(2)],
      marks: [
        { n: 1, loc: hourCard.getByRole("combobox", { name: "Jam jemput utama" }).or(hourCard.locator("button").first()).first(), pad: 4, side: "r", label: "Jam jemput" },
        { n: 2, loc: firstRow.getByRole("switch").first(), pad: 6, side: "l", label: "Aktifkan kurir" },
      ],
    })
    await normal(page)
  })

  await section("privasi label", async () => {
    await page.goto(`${APP}/pengaturan/label-privasi`)
    await tall(page, 2200, WN)
    await page.getByRole("heading", { name: "Masking label" }).waitFor()
    await settle(page, 600)
    const maskCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Masking label" }) }).first()
    const dropCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Dropshipper" }) }).first()
    await shot(page, "privasi-1-label", {
      clip: PHONE ? maskCard : [maskCard, dropCard],
      margin: 22,
      marks: [
        { n: 1, loc: maskCard.locator("#mask-on-t").locator("xpath=ancestor::label[1]"), pad: 3, side: "tr", label: "Nyalakan fitur" },
        { n: 2, loc: maskCard.locator("#mask-cod-t").locator("xpath=ancestor::label[1]"), pad: 3, side: "br", label: "Samarkan HP" },
      ],
    })
    await normal(page)
  })

  await section("domain sendiri", async () => {
    // Situs Gerai filled in as an owner would: the mini-site section below shows the result.
    // Open around the clock: the page tells the real time, and a picture taken at night would say `Tutup`.
    const day = { open: "00:00", close: "24:00" }
    const saved = await page.request.post(`${APP}/api/app/settings/situs`, {
      headers: { origin: APP, "content-type": "application/json" },
      data: { color: "hijau", tagline: "Kirim paket tanpa antre", hours: [day, day, day, day, day, day, null], cutoff: "16:00", landmark: "Seberang minimarket", services: ["packing", "cod", "kargo", "qris"], faq: [{ q: "Bisa bantu packing?", a: "Bisa. Pilih kardus atau bubble wrap di gerai." }], showPacking: false, showCouriers: true, booking: true },
    })
    if (!saved.ok()) throw new Error(`situs settings: ${saved.status()}`)
    await page.goto(`${APP}/pengaturan/mini-site`)
    await tall(page, PHONE ? 3000 : 7000, WN)
    await page.getByRole("heading", { name: "Warna Situs", exact: true }).waitFor()
    if (PHONE) for (const name of ["Poster QR loket", "Profil & Foto"]) await page.getByRole("button", { name, exact: true }).click()
    await page.getByLabel("Kalimat singkat").fill("Kirim paket tanpa antre, dekat rumah")
    await settle(page, 600)
    const card = (name) => main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name, exact: true }) }).first()
    await shot(page, "situs-1-atur", {
      clip: [card("Warna Situs"), card("Profil & Foto")],
      marks: [{ n: 1, loc: page.getByLabel("Kalimat singkat"), label: "Isi bagian ini" }],
    })
    await page.getByRole("button", { name: "Batal", exact: true }).click()
    await page.getByRole("heading", { name: "Domain Sendiri" }).waitFor()
    await settle(page, 600)
    const addrCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Alamat situs gerai" }) }).first()
    const qrCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Poster QR loket" }) }).first()
    const domCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Domain Sendiri" }) }).first()
    await shot(page, "domain-1-poster", {
      clip: [addrCard, qrCard],
      marks: [
        { n: 1, loc: addrCard.getByRole("link", { name: /Buka Situs Gerai/ }), pad: 4, side: "l", label: "Buka situs" },
        { n: 2, loc: qrCard.getByRole("button", { name: /Cetak Poster QR/ }), pad: 4, side: "r", label: "Cetak poster" },
      ],
    })
    await shot(page, "domain-2-dns", {
      clip: domCard,
      marks: [
        { n: 3, loc: domCard.getByLabel("Domain").or(domCard.getByRole("link", { name: /Buka Bantuan/ })).first(), pad: 4, label: "Isi domain" },
        { n: 4, loc: domCard.getByRole("button", { name: /Tambah Domain/ }).or(domCard.getByRole("link", { name: /Buka Bantuan/ })).first(), pad: 4, side: PHONE ? "r" : "br", label: "Daftarkan" },
      ],
    })
    await normal(page)
  })

  await section("siap-3-printer", async () => {
    await page.goto(`${APP}/pengaturan/printer`)
    await tall(page, 2400, WN)
    await page.getByRole("button", { name: /Cetak Uji Contoh/ }).first().waitFor()
    await settle(page, 1000)
    // Capture only the format + preview card (not the left settings rail and never the owner-only commission toggle card).
    const formatCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Format label & isi struk" }) }).first()
    await shot(page, "siap-3-printer", {
      clip: PHONE ? formatCard : [main(page).locator("h1").first(), formatCard],
      marks: [
        { n: 7, loc: [page.locator("label", { hasText: "10×15 · Paket + Bukti" }), page.locator("label", { hasText: "Roll 58 mm" })], pad: 6, side: "tr" },
        { n: 8, loc: page.getByRole("button", { name: /Cetak Uji Contoh/ }).first(), side: "tl" },
      ],
    })
    const deviceCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Printer di perangkat ini" }) }).first()
    await shot(page, "siap-4-tebal", {
      clip: deviceCard,
      marks: [
        { n: 9, loc: [deviceCard.getByRole("button", { name: "Normal", exact: true }), deviceCard.getByRole("button", { name: "Tebal", exact: true })], pad: 6, side: "tr" },
      ],
    })
    await normal(page)
  })

  await section("siap-2-anggota", async () => {
    await page.goto(`${APP}/pengaturan/anggota`)
    await tall(page, 1800, WN)
    await settle(page, 1000)
    const membersCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Daftar anggota" }) }).first()
    const inviteCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Undang kasir" }) }).first()
    const codCard = main(page).locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Pembayaran COD ke pengirim" }) }).first()
    await shot(page, "siap-2-anggota", {
      clip: PHONE ? [membersCard, inviteCard, codCard] : [main(page).locator("h1").first(), membersCard, inviteCard, codCard],
      marks: [
        { n: 11, loc: [page.getByLabel(/Email/i).first(), page.getByRole("button", { name: /Kirim Undangan/ }).first()], pad: 6, side: "tr" },
        { n: 12, loc: page.getByRole("switch", { name: /Kasir boleh bayar COD/i }).first(), pad: 6, side: "l" },
      ],
    })
    await normal(page)
  })

  await ctx.close()
}

await section("keamanan akun masuk", async () => {
  const { ctx, page } = await open({ width: W, height: PHONE ? 844 : H }, "198.51.100.97")
  await page.goto(`${APP}/masuk`)
  await page.getByRole("link", { name: "Masuk dengan Kode Email" }).waitFor()
  await settle(page, 400)
  await shot(page, "akun-1-masuk", {
    clip: page.locator("[data-auth-col]").or(main(page)).first(),
    margin: 12,
    marks: [
      { n: 1, loc: page.getByRole("link", { name: "Lupa kata sandi?" }), pad: 4, side: "l", label: "Lupa sandi" },
      { n: 2, loc: page.getByRole("link", { name: "Masuk dengan Kode Email" }), pad: 4, side: "b", label: "Kode email" },
    ],
  })
  await ctx.close()
})

// --- D. Registration (new visitor) -----------------------------------------------------------------------------
await section("daftar", async () => {
  const { ctx, page } = await open({ width: W, height: PHONE ? 1500 : H }, "198.51.100.91")
  // The steps and the form, not the whole column: it is as tall as the window.
  const form = [page.locator("[data-auth-col] [data-wizard]"), page.locator("[data-auth-col] form")]
  const email = "rina.toko@contoh.test".replace("rina", `rina${Date.now().toString(36).slice(-4)}`)
  // TASK-739: gerai → titik jemput → akun + kode verifikasi.
  await page.goto(`${APP}/daftar`)
  await page.getByLabel("Nama gerai").fill(`Toko Rina Jaya ${Date.now().toString(36).slice(-2).toUpperCase()}`)
  await page.getByLabel("WhatsApp gerai").fill("081234560000")
  await page.getByLabel("Email untuk akun Mengantar").fill(email)
  await settle(page)
  await shot(page, "daftar-4-gerai", { clip: form, margin: 12, marks: [{ n: 1, loc: page.getByLabel("Nama gerai") }, { n: 2, loc: page.getByLabel("Email untuk akun Mengantar") }, { n: 3, loc: page.getByRole("button", { name: /Lanjut/ }) }] })
  await page.getByRole("button", { name: /Lanjut/ }).click()
  // TASK-741: Kecamatan, then the kelurahan of it (the kelurahan list opens by itself).
  const wilayah = page.getByRole("combobox", { name: "Kecamatan" })
  await wilayah.fill("coblong")
  await page.getByRole("option", { name: /Coblong/ }).first().click()
  await page.getByRole("option", { name: /Dago/ }).first().click()
  const kelurahan = page.getByRole("combobox", { name: "Kelurahan / desa" })
  await page.getByLabel("Alamat lengkap titik jemput").fill("Jl. Dago Asri No. 12")
  await page.getByLabel("Nama kontak jemput").fill("Bu Rina")
  await page.getByRole("checkbox").check()
  await settle(page)
  await shot(page, "daftar-5-titik-jemput", {
    clip: form,
    margin: 12,
    marks: [
      { n: 4, loc: [wilayah, kelurahan].map((l) => l.locator("xpath=ancestor::*[@data-slot='field'][1]")), pad: 5, side: "tr" },
      { n: 5, loc: page.getByLabel("Alamat lengkap titik jemput") },
      { n: 6, loc: [page.getByLabel("Nama kontak jemput"), page.getByLabel("HP kontak jemput")], pad: 5, side: "tr" },
      { n: 7, loc: page.getByRole("button", { name: "Lanjut ke Akun" }), side: "br" },
    ],
  })
  await page.getByRole("button", { name: "Lanjut ke Akun" }).click()
  await page.getByLabel("Nama lengkap").fill("Bu Rina Marlina")
  await page.getByLabel("Kata sandi").fill("contoh-kuat-123")
  await settle(page)
  await shot(page, "daftar-3-akun", { clip: form, margin: 12, marks: [{ n: 8, loc: page.locator("[data-email-row]") }, { n: 9, loc: page.getByLabel("Kata sandi") }, { n: 10, loc: page.getByRole("button", { name: "Kirim Kode" }) }] })
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await page.getByLabel("Kode verifikasi").waitFor()
  let code = ""
  for (let i = 0; i < 30 && !code; i++) {
    const r = await fetch(`${OWNER}/internal/dev/last-mail?to=${encodeURIComponent(email)}&template=signup_otp`, { headers: { authorization: `Bearer ${ops}` } })
    if (r.ok) code = (await r.json()).data.code
    else await new Promise((res) => setTimeout(res, 300))
  }
  await page.getByLabel("Kode verifikasi").fill(code)
  await shot(page, "daftar-2-kode", { clip: form, margin: 12, marks: [{ n: 11, loc: page.getByLabel("Kode verifikasi") }, { n: 12, loc: page.getByRole("button", { name: "Verifikasi & Daftarkan" }) }] })
  await page.getByRole("button", { name: "Verifikasi & Daftarkan" }).click()
  await page.getByRole("heading", { name: "Status Pendaftaran" }).waitFor()
  if (PHONE) await page.setViewportSize({ width: W, height: H })
  await shot(page, "daftar-6-status", { clip: page.locator("main").first(), margin: 0 })
  await ctx.close()
})

// --- E. Mini-site (what the gerai's customers see) -------------------------------------------------------------
await section("mini-site", async () => {
  const { ctx, page } = await open({ width: MS, height: PHONE ? 2600 : 1500 }, "198.51.100.92")
  await page.goto(`${SITE}/`)
  await shot(page, "minisite-0-beranda", { clip: [page.locator(".hdr"), page.locator(".hero-band")], margin: 0 })
  await page.goto(`${SITE}/ongkir`)
  await shot(page, "minisite-1-cek-ongkir", { clip: [page.locator(".hdr"), page.locator(".hero-band")], margin: 0 })
  await page.goto(`${SITE}/kirim/isi`)
  await page.getByLabel("Nama pengirim").fill("Ibu Siti Nisa")
  await page.getByLabel("No. WhatsApp pengirim").fill("081234567890")
  await page.getByLabel("Nama penerima").fill("Rina Kartika")
  await page.getByLabel("No. HP penerima").fill("085712348821")
  await page.getByLabel("Kecamatan penerima").fill("tebet")
  await page.getByRole("option", { name: /Tebet Barat/ }).click()
  await page.getByLabel("Alamat lengkap").fill("Jl. Tebet Barat No. 14")
  await page.getByLabel("Isi paket").fill("Pakaian")
  await page.setViewportSize({ width: MS, height: PHONE ? 3200 : 2200 })
  await shot(page, "minisite-2-kirim-dari-rumah", { clip: page.locator("main .card").first(), marks: [{ n: 7, loc: page.getByRole("button", { name: "Buat Kode QR" }), side: "r" }] })
  await page.getByRole("button", { name: "Buat Kode QR" }).click()
  await page.waitForURL(/\/kirim\/[0-9a-z]{7}$/)
  await page.setViewportSize({ width: MS, height: PHONE ? 1800 : 1400 })
  await shot(page, "minisite-3-kode-qr", { clip: page.locator("main .card").first() })
  await ctx.close()
})

await browser.close()
writeFileSync(`${out}/shots.json`, JSON.stringify({ inProgress: false, shots, failed }, null, 2))
console.log(`done: ${shots.length} shots, ${failed.length} failed section(s)${failed.length ? ": " + failed.join(", ") : ""}`)
if (failed.length) process.exitCode = 1
