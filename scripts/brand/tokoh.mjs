// Copies the drawn masters (SVG) into the served folder: node scripts/brand/tokoh.mjs <masters dir>
// - `/tokoh/<c>.svg` + poses.json (figures), `/benda/<id>.svg` (things on the counter), `/toko/<id>.svg` (shops).
// - Whitespace between tags goes; every file must be plain SVG: no script, no text, no outside reference.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"

const from = process.argv[2], pub = new URL("../../apps/web-app/public/", import.meta.url).pathname
if (!from) throw new Error("usage: node scripts/brand/tokoh.mjs <masters dir>")
// The neck of the shopkeeper is drawn long; the head sits lower over the collar in every pose.
const LOWER = { p: 13, i: 5, k: 4 }
let total = 0
for (const f of readdirSync(from).filter((f) => f.endsWith(".svg"))) {
  const m = /^(?:(benda|toko)-)?([a-z-]+)\.svg$/.exec(f)
  if (!m) throw new Error(`unexpected name ${f}`)
  const s = readFileSync(`${from}/${f}`, "utf8").replace(/<!--[\s\S]*?-->/g, "").replace(/>\s+</g, "><").trim()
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
}
console.log(`${total} B gzip`)
