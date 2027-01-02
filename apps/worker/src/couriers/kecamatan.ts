// Which kecamatan a typed word can mean (DEC-397). Mengantar answers 50 loose kelurahan in no useful order, so a short word
// ("suko") misses Sukodono and Sukoharjo. The official names say what to ask for; ids always come from Mengantar.
import { KECAMATAN } from "./kecamatan-data"
import { POINTS } from "./kecamatan-points"
import { spellingOf } from "./kecamatan-spelling"

export interface Kecamatan { name: string; city: string }
/** Longest list a field shows; also the number of Mengantar reads for a word nobody typed before. */
export const MAX_KECAMATAN = 20

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
export const tight = (s: string) => plain(s).replace(/ /g, "")
/** Each word with all that follows it joined on: `Gunung Kidul` gives `gunungkidul` and `kidul`. */
const tails = (words: string[]) => words.map((_, i) => words.slice(i).join(""))
type Row = Kecamatan & { n: string; joined: string; words: string[]; tails: string[]; cityWords: string[]; cityTails: string[]; theirs?: Row }
const row = ({ name, city }: Kecamatan): Row => {
  const n = plain(name), words = n.split(" "), cityWords = plain(city).split(" ")
  return { name, city, n, joined: tight(name), words, tails: tails(words), cityWords, cityTails: tails(cityWords) }
}
let rows: Row[] | undefined
const all = () =>
  (rows ??= KECAMATAN.split("\n").flatMap((line) => {
    const [city = "", names = ""] = line.split("|")
    return names.split(";").map((name) => {
      const s = spellingOf({ name, city })
      return { ...row({ name, city }), ...(s ? { theirs: row(s) } : {}) }
    })
  }))

export const allKecamatan = (): Kecamatan[] => all().map(({ name, city }) => ({ name, city }))

/** Up to this length typed text has to fit inside one word: `ivj` across `IV Jurai` would be a chance hit. */
const ONE_WORD = 3

/**
 * Names that begin with the typed text, then names with such a word, then the kecamatan of a typed kota, then text that
 * is part name, part kota; by name within each. Mengantar's own spelling counts as well (`Ilir Barat I`). Spaces do not count (`gunungkidul`, `tanjung pinang`), but a match always begins where a word begins.
 */
export function matchKecamatan(q: string): Kecamatan[] {
  const kw = plain(q), joined = tight(q)
  if (kw.length < 3) return []
  const typed = kw.split(" ")
  const inName = (r: Row, t: string) => (t.length > ONE_WORD ? r.tails : r.words).some((w) => w.startsWith(t))
  const inCity = (r: Row, t: string) => (t.length > ONE_WORD ? r.cityTails : r.cityWords).some((w) => w.startsWith(t))
  // `wonosari gunung kidul`: the typed words up to one point are the kecamatan, the rest the kota, or the other way round.
  const halves = typed.slice(1).map((_, i) => [typed.slice(0, i + 1).join(""), typed.slice(i + 1).join("")] as const)
  const rankOf = (r: Row) => {
    if (r.joined === joined) return 5
    if (r.n.startsWith(kw) || (joined.length > ONE_WORD && r.joined.startsWith(joined))) return 4
    if (inName(r, joined)) return 3
    if (inCity(r, joined)) return 2
    if (halves.some(([a, b]) => (inName(r, a) && inCity(r, b)) || (inCity(r, a) && inName(r, b)))) return 1
    return typed.every((t) => inName(r, t) || inCity(r, t)) ? 1 : 0
  }
  return all()
    .map((r) => ({ r, rank: Math.max(rankOf(r), r.theirs ? rankOf(r.theirs) : 0) }))
    .filter((x) => x.rank > 0)
    .sort((a, b) => b.rank - a.rank || a.r.n.localeCompare(b.r.n) || a.r.city.localeCompare(b.r.city))
    .slice(0, MAX_KECAMATAN)
    .map(({ r }) => ({ name: r.name, city: r.city }))
}

/**
 * The official list joins what Mengantar writes apart (`GUNUNG KIDUL`, `PEMATANG SIANTAR`, `GEDANG SARI`), and
 * Mengantar finds nothing for the joined word. Asked apart it finds both spellings, because it looks for parts of words.
 */
export const spaced = (s: string) => s.replace(/\b(tanjung|gunung|teluk|pematang|gedang|sapto)(?=[a-z]{3})/gi, "$1 ")

/** Mengantar writes `GANTORANG/GANTARANG (GANGKING)` and `GUNUNG KIDUL`: any of its spellings, spaces aside. */
export const sameKecamatan = (k: Kecamatan, district: string | null | undefined) => !!district && [district, ...district.split(/[/()]/)].some((x) => tight(x) === tight(k.name))
export const sameCity = (k: Kecamatan, city: string | null | undefined) => {
  const a = tight(k.city), b = tight(city ?? "")
  return b.length > 2 && (b.includes(a) || a.includes(b))
}

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
const two = (s: string, i: number) => DIGITS.indexOf(s[i]!) * 64 + DIGITS.indexOf(s[i + 1]!)
type Point = { latitude: number; longitude: number }
type Placed = { city: string; theirCity: string | undefined; at: Point }
let points: Map<string, Placed[]> | undefined
/** Mengantar adds `KOTA` to the kecamatan a town is named after (`BLORA KOTA`). */
const core = (s: string) => tight(s.replace(/\bkota\b/gi, ""))

/** About the middle of a kecamatan as Mengantar writes it, null when it is unknown: never a guess from the kota alone. */
export function kecamatanPoint(district: string, city: string): Point | null {
  if (!points) {
    points = new Map()
    const rows = all()
    let i = 0
    for (const line of POINTS.split("\n"))
      for (let c = 0; c < line.length; c += 4) {
        const r = rows[i++]!
        const code = line.slice(c, c + 4)
        if (code === "....") continue
        const at = { latitude: Math.round(two(code, 0) - 1200) / 100, longitude: Math.round((two(code, 2) / 85 + 95) * 100) / 100 }
        for (const k of new Set([core(r.name), ...(r.theirs ? [core(r.theirs.name)] : [])])) points.set(k, [...(points.get(k) ?? []), { city: tight(r.city), theirCity: r.theirs && tight(r.theirs.city), at }])
      }
  }
  const want = tight(city.replace(/^(kota|kabupaten|kab\.?) /i, ""))
  for (const name of [district, ...district.split(/[/()]/)]) {
    const hit = (core(name) ? points.get(core(name)) : undefined)?.find((p) => p.city === want || p.theirCity === want)
    if (hit) return hit.at
  }
  return null
}
