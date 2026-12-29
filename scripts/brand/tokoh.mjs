// Copies the drawn masters (SVG) into the served folder: node scripts/brand/tokoh.mjs <masters dir>
// - `/tokoh/<c>.svg` + poses.json (figures), `/benda/<id>.svg` (things on the counter), `/toko/<id>.svg` (shops).
// - `/tokoh/<c>-<pose>.svg`: one still pose, cropped to the figure, for the workspace (sign-in, empty and finished states).
// - Whitespace between tags goes; every file must be plain SVG: no script, no text, no outside reference.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"

const from = process.argv[2], pub = new URL("../../apps/web-app/public/", import.meta.url).pathname
if (!from) throw new Error("usage: node scripts/brand/tokoh.mjs <masters dir>")
// The neck of the shopkeeper is drawn long; the head sits lower over the collar in every pose.
const LOWER = { p: 13, i: 5, k: 4 }
const STILLS = ["p-rest", "p-point", "p-refuse", "p-count", "i-point", "i-label", "k-arrive"]
// White sleeves disappear on a white page, which leaves the hands floating: the shirts are a light blue instead.
const SHIRT = { "#F4F7FC": "#DCE7F7", "#EEF4FD": "#D0DEF3", "#D8E2F0": "#B4C7E4" }
/** The end tag that closes the `<g` starting at `i`. */
function endOf(s, i) {
  const re = /<g[\s>]|<\/g>/g
  re.lastIndex = i
  for (let m, d = 0; (m = re.exec(s)); ) if ((d += m[0] === "</g>" ? -1 : 1) === 0) return re.lastIndex
  throw new Error("unbalanced <g>")
}
function still(svg, c, p) {
  // Drop the variants this pose does not use, then write its transforms around the pivots.
  for (let m, re = new RegExp(`<g id="gx-${c}-(mouth|hand-r|hand-l|prop)-(\\w+)"[^>]*>`, "g"); (m = re.exec(svg)); ) {
    if (p.s[m[1]] === m[2]) continue
    svg = svg.slice(0, m.index) + svg.slice(endOf(svg, m.index))
    re.lastIndex = m.index
  }
  return svg
    .replace(new RegExp(`<g id="gx-${c}-([\\w-]+)"([^>]*)>`, "g"), (_, k, attrs) => {
      const pivot = /data-pivot="([-\d.]+ [-\d.]+)"/.exec(attrs)?.[1], t = p.t[k]
      return t && pivot ? `<g transform="${t.replace(/rotate\(([-\d.]+)\)/g, `rotate($1 ${pivot})`)}">` : "<g>"
    })
    .replace(/viewBox="0 0 360 390" width="360" height="390"/, 'viewBox="5 50 350 335" width="350" height="335"')
}
let total = 0
for (const f of readdirSync(from).filter((f) => f.endsWith(".svg"))) {
  const m = /^(?:(benda|toko)-)?([a-z-]+)\.svg$/.exec(f)
  if (!m) throw new Error(`unexpected name ${f}`)
  let s = readFileSync(`${from}/${f}`, "utf8").replace(/<!--[\s\S]*?-->/g, "").replace(/>\s+</g, "><").trim()
  if (f === "p.svg" || f === "i.svg") s = s.replace(/#(F4F7FC|EEF4FD|D8E2F0)/gi, (c) => SHIRT[c.toUpperCase()])
  if (/<script|<text|<image|<foreignObject|\son\w+=|url\((?!#)|href="(?!#)/i.test(s)) throw new Error(`${f}: not plain SVG`)
  const dir = m[1] ?? "tokoh"
  mkdirSync(pub + dir, { recursive: true })
  writeFileSync(`${pub}${dir}/${m[2]}.svg`, `${s}\n`)
  total += gzipSync(s).length
}
if (existsSync(`${from}/poses.json`)) {
  const poses = JSON.parse(readFileSync(`${from}/poses.json`, "utf8"))
  for (const [c, all] of Object.entries(poses))
    for (const p of Object.values(all)) {
      const t = p.t.head ?? "rotate(0)"
      p.t.head = (t.includes("translate") ? t : `translate(0 0) ${t}`).replace(/translate\(([-\d.]+) ([-\d.]+)\)/, (_, x, y) => `translate(${x} ${+y + (LOWER[c] ?? 0)})`)
    }
  writeFileSync(`${pub}tokoh/poses.json`, `${JSON.stringify(poses)}\n`)
  for (const id of STILLS) {
    const [c, pose] = id.split("-")
    writeFileSync(`${pub}tokoh/${id}.svg`, still(readFileSync(`${pub}tokoh/${c}.svg`, "utf8"), c, poses[c][pose]))
  }
}
console.log(`${total} B gzip`)
