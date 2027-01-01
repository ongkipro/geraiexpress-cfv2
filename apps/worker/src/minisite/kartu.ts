// The share picture of a gerai without a photo, drawn from its own name, place and colour (owner 2027-01-02, TASK-910).
// No image library: `scripts/panduan/kartu.mjs` prepares a picture of palette numbers and the letters; here the words are
// laid over it and the result is packed as a PNG. All text comes from the gerai's record, never from the address.
import { SITUS_COLORS, type SitusColor } from "@gx/domain/situs"

const W = 1200, H = 630, LEFT = 64, WIDTH = 548, MARK = 16
type Letter = [at: number, w: number, h: number, dx: number, dy: number, step: number]
type Parts = { rows: Uint8Array; ink: Uint8Array; scene: number[]; letters: Record<string, Record<string, Letter>> }
export type Kartu = { name: string; place: string | null; line: string; color: SitusColor }

const through = async (body: ReadableStream, t: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(body.pipeThrough(t as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer())

async function parts(assets: Fetcher, origin: string): Promise<Parts | null> {
  const [rows, ink, meta] = await Promise.all(["kartu.bin", "huruf.bin", "kartu.json"].map((f) => assets.fetch(new Request(new URL(`/app/og-gerai/${f}`, origin)))))
  if (!rows?.ok || !ink?.ok || !meta?.ok) return null
  const unzip = (r: Response) => through(r.body!, new DecompressionStream("deflate"))
  const [a, b, m] = await Promise.all([unzip(rows), unzip(ink), meta.json<Pick<Parts, "scene" | "letters">>()])
  return { rows: a, ink: b, ...m }
}

const wide = (set: Record<string, Letter>, s: string) => [...s].reduce((n, ch) => n + (set[ch]?.[5] ?? 0), 0)

/** Words over lines of at most `WIDTH`; null when a word is wider or more than `max` lines are needed. */
function wrap(set: Record<string, Letter>, text: string, max: number): string[] | null {
  const lines: string[] = []
  for (const w of text.split(" ").filter(Boolean)) {
    if (wide(set, w) > WIDTH) return null
    const last = lines.at(-1)
    if (last !== undefined && wide(set, `${last} ${w}`) <= WIDTH) lines[lines.length - 1] = `${last} ${w}`
    else lines.push(w)
  }
  return lines.length && lines.length <= max ? lines : null
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + 12), v = new DataView(out.buffer)
  v.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  let c = 0xffffffff
  for (let i = 4; i < data.length + 8; i++) c = CRC[(c ^ out[i]!) & 255]! ^ (c >>> 8)
  v.setUint32(data.length + 8, (c ^ 0xffffffff) >>> 0)
  return out
}

/** PNG bytes, or null when the parts are missing or the name has a letter we cannot draw (the fixed picture then stands in). */
export async function kartu(assets: Fetcher, origin: string, k: Kartu): Promise<Uint8Array<ArrayBuffer> | null> {
  const p = await parts(assets, origin)
  if (!p) return null
  const name = k.name.normalize("NFC").replace(/\s+/g, " ").trim(), place = k.place?.normalize("NFC") ?? ""
  if ([...name, ...place, ...k.line].some((ch) => !p.letters["64"]![ch])) return null
  const size = ["64", "52", "42"].find((px) => wrap(p.letters[px]!, name, px === "42" ? 4 : 3))
  if (!size) return null
  const head = wrap(p.letters[size]!, name, 4)!, sub = place ? (wrap(p.letters["30"]!, place, 2) ?? []) : []
  const px = Number(size), step = Math.round(px * 1.16)
  const draw = (set: Record<string, Letter>, text: string, x: number, base: number, from: number) => {
    for (const ch of text) {
      const [at, w, h, dx, dy, adv] = set[ch]!
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
        const ink = p.ink[at + r * w + c]!
        if (ink) p.rows[(base + dy + r) * (W + 1) + 1 + Math.round(x) + dx + c] = from + ink
      }
      x += adv
    }
  }
  // Name, place and the marked line stand together in the middle of the height.
  let y = Math.round((H - (head.length * step + (sub.length ? 18 + sub.length * 40 : 0) + 84)) / 2)
  for (const l of head) { draw(p.letters[size]!, l, LEFT, y + Math.round(px * 0.9), 0); y += step }
  if (sub.length) y += 18
  for (const l of sub) { draw(p.letters["30"]!, l, LEFT, y + 29, 0); y += 40 }
  y += 30
  const end = LEFT + Math.ceil(wide(p.letters["26"]!, k.line)) + 30
  // Brush stroke: a straight block with slanted ends.
  for (let r = 0; r < 54; r++) p.rows.fill(MARK, (y + r) * (W + 1) + 1 + LEFT + Math.round(r / 9), (y + r) * (W + 1) + 1 + end + Math.round(r / 9) - 6)
  draw(p.letters["26"]!, k.line, LEFT + 15, y + 36, MARK)

  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const plte = new Uint8Array((32 + p.scene.length) * 3)
  const ramp = (at: number, a: number[], b: number[]) => { for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) plte[(at + i) * 3 + c] = Math.round(a[c]! + ((b[c]! - a[c]!) * i) / 15) }
  ramp(0, rgb(SITUS_COLORS[k.color].ac), [255, 255, 255])
  ramp(MARK, rgb("#FFE66B"), rgb("#111827"))
  p.scene.forEach((v, i) => plte.set([v >> 16, (v >> 8) & 255, v & 255], (32 + i) * 3))
  const ihdr = new Uint8Array(13), d = new DataView(ihdr.buffer)
  d.setUint32(0, W)
  d.setUint32(4, H)
  ihdr.set([8, 3, 0, 0, 0], 8)
  const idat = await through(new Response(p.rows as Uint8Array<ArrayBuffer>).body!, new CompressionStream("deflate"))
  const list = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", ihdr), chunk("PLTE", plte), chunk("IDAT", idat), chunk("IEND", new Uint8Array())]
  const png = new Uint8Array(list.reduce((n, x) => n + x.length, 0))
  list.reduce((at, x) => (png.set(x, at), at + x.length), 0)
  return png
}

/** What the picture says, and a mark that changes with it: a shared link keeps its picture until name, place or colour change. */
export function kartuOf(page: "gerai" | "ongkir", o: { name: string; place: string | null; color: SitusColor }): Kartu & { path: string } {
  const line = page === "ongkir" ? "Cek Ongkir di Sini" : "Kirim Paket di Sini"
  let h = 0x811c9dc5
  for (const ch of `${o.name}|${o.place}|${o.color}|${line}`) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0
  return { ...o, line, path: `/bagikan/${page}.png?v=${h.toString(36)}` }
}
