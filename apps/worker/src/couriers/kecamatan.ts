// Which kecamatan a typed word can mean (DEC-397). Mengantar answers 50 loose kelurahan in no useful order, so a short word
// ("suko") misses Sukodono and Sukoharjo. The official names say what to ask for; ids always come from Mengantar.
import { KECAMATAN } from "./kecamatan-data"

export interface Kecamatan { name: string; city: string }
/** Longest list a field shows; also the number of Mengantar reads for a word nobody typed before. */
export const MAX_KECAMATAN = 20

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
type Row = Kecamatan & { n: string; words: string[]; cityWords: string[] }
let rows: Row[] | undefined
const all = () =>
  (rows ??= KECAMATAN.split("\n").flatMap((line) => {
    const [city = "", names = ""] = line.split("|")
    const cityWords = plain(city).split(" ")
    return names.split(";").map((name) => ({ name, city, n: plain(name), words: plain(name).split(" "), cityWords }))
  }))

/** Names that begin with the typed text, then names with such a word, then the kecamatan of a typed kota; by name within each. */
export function matchKecamatan(q: string): Kecamatan[] {
  const kw = plain(q)
  if (kw.length < 3) return []
  const typed = kw.split(" ")
  const starts = (words: string[], t: string) => words.some((w) => w.startsWith(t))
  const hits: Array<{ r: Row; rank: number }> = []
  for (const r of all()) {
    const rank = r.n === kw ? 4 : r.n.startsWith(kw) ? 3 : typed.every((t) => starts(r.words, t) || starts(r.cityWords, t)) ? (typed.some((t) => starts(r.words, t)) ? 2 : 1) : 0
    if (rank) hits.push({ r, rank })
  }
  return hits
    .sort((a, b) => b.rank - a.rank || a.r.n.localeCompare(b.r.n) || a.r.city.localeCompare(b.r.city))
    .slice(0, MAX_KECAMATAN)
    .map(({ r }) => ({ name: r.name, city: r.city }))
}

const tight = (s: string) => plain(s).replace(/ /g, "")
/** Mengantar writes `GANTORANG/GANTARANG (GANGKING)` and `GUNUNG KIDUL`: any of its spellings, spaces aside. */
export const sameKecamatan = (k: Kecamatan, district: string | null | undefined) => !!district && [district, ...district.split(/[/()]/)].some((x) => tight(x) === tight(k.name))
export const sameCity = (k: Kecamatan, city: string | null | undefined) => {
  const a = tight(k.city), b = tight(city ?? "")
  return b.length > 2 && (b.includes(a) || a.includes(b))
}
