// Mengantar area search with a KV cache (TASK-206). KV only caches this public, non-tenant lookup (ADR-0006: never
// routing or tenant data). Keys are the normalised keyword; non-empty values expire after 7 days.
import { waitUntil } from "cloudflare:workers"
import { placeName } from "@gx/domain/geo"
import { MengantarError } from "@gx/mengantar-sdk"
import { emit } from "@gx/telemetry"
import { AppError } from "../http/envelope"
import { isPlaceholderSecret, publicClient } from "../mengantar/factory"
import { matchKecamatan, MAX_KECAMATAN, sameCity, sameKecamatan, spaced, tight, type Kecamatan } from "./kecamatan"

export interface AreaItem {
  id: string
  label: string
  postalCode: string | null
  subdistrict?: string | null
  district?: string | null
  city?: string | null
  province?: string | null
}

const TTL_SECONDS = 7 * 24 * 3600
const EMPTY_TTL_SECONDS = 3600
export const normaliseKeyword = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60)

/** Mengantar answers at most this many rows, so a short word may leave out the kecamatan that was meant. */
const UPSTREAM_ROWS = 50

const complete = (rows: AreaItem[]) => rows.length < UPSTREAM_ROWS
const areaKey = (kw: string) => `area:v2:${kw}`

const words = (q: string) => q.toLowerCase().replace(/[\s,]+/g, " ").trim()
/** `kota bandung` and `kec. cicendo` without the kind of place; a name that is only that word stays as typed. */
const bareName = (kw: string) => kw.replace(/\b(kota|kab|kabupaten|kec|kecamatan)\b\.?/g, " ").replace(/\s+/g, " ").trim() || kw

/**
 * One row per kecamatan for the public Cek Ongkir (DEC-391): the first kelurahan stands for all of it, because the couriers
 * charge every kelurahan of a kecamatan the same. Only for prices: a parcel still needs its own kelurahan.
 * Rows whose kecamatan or kota carries the typed word hide the ones found through a kelurahan nobody sees here; those are
 * offered only when nothing else matches and the answer is complete.
 */
export function byDistrict(items: AreaItem[], q: string): Array<{ id: string; label: string }> {
  const kw = words(q), bare = bareName(kw), parts = bare.split(" ")
  const seen = new Map<string, { id: string; label: string; rank: number }>()
  for (const a of items) {
    if (!a.district) continue
    const province = placeName(a.province ?? "")
    const label = [placeName(a.district), placeName(a.city ?? ""), province].filter(Boolean).join(", ")
    const d = `${a.district.toLowerCase()}|${placeName(a.district).toLowerCase()}`
    const names = d.split("|"), starts = (x: string) => names.some((n) => n.startsWith(x) || (tight(x).length > 3 && tight(n).startsWith(tight(x))))
    const places = [...names, a.city ?? "", province].map(tight)
    const whole = `${d} ${a.city?.toLowerCase() ?? ""} ${province.toLowerCase()}`
    const key = [a.district, a.city, a.province].join("|")
    if (!seen.has(key)) seen.set(key, { id: a.id, label, rank: starts(kw) ? 4 : starts(bare) ? 3 : d.includes(bare) ? 2 : parts.every((x) => whole.includes(x) || (x.length > 3 && places.some((p) => p.includes(x)))) ? 1 : 0 })
  }
  const all = [...seen.values()].sort((x, y) => y.rank - x.rank)
  const named = all.filter((x) => x.rank > 0)
  return (named.length ? named : complete(items) ? all : []).map(({ id, label }) => ({ id, label }))
}

/**
 * The area search behind every field (DEC-397): the official kecamatan that begin with the typed text, each read from
 * Mengantar, then Mengantar's own answer (kelurahan, kode pos, other spellings). Its rows say `BANDUNG`, never
 * `KOTA BANDUNG`, so the bare name is asked as well. One kecamatan that cannot be read is left out, never the whole list;
 * `partial` says so, and such an answer must not be cached.
 *
 * A Worker holds six open connections and KV counts like a fetch, so the cache is read in one go and written after the answer.
 */
export async function searchPlaces(env: Env, q: string): Promise<{ items: AreaItem[]; partial: boolean }> {
  const kw = normaliseKeyword(words(q)), bare = bareName(kw), apart = normaliseKeyword(spaced(bare))
  if (kw.length < 3) return { items: [], partial: false }
  const listed = matchKecamatan(bare)
  const fullName = (k: Kecamatan) => normaliseKeyword(`${spaced(k.name)} ${spaced(k.city)}`)
  // At most 3 + 2 × MAX_KECAMATAN keys; one KV read takes 100.
  const keys = [...new Set([kw, bare, apart, ...listed.flatMap((k) => [fullName(k), normaliseKeyword(k.name)])])].filter((x) => x.length >= 3)
  const cached = await env.CACHE_KV.get<AreaItem[]>(keys.map(areaKey), "json")
  const fresh = new Map<string, AreaItem[]>()
  const reads = new Map<string, Promise<AreaItem[]>>()
  const read = (word: string): Promise<AreaItem[]> => {
    if (word.length < 3) return Promise.resolve([])
    let p = reads.get(word)
    if (!p) {
      const hit = cached.get(areaKey(word))
      p = hit ? Promise.resolve(hit) : fetchAreas(env, word).then((rows) => (fresh.set(word, rows), rows))
      reads.set(word, p)
    }
    return p
  }
  /** Keywords Mengantar has no rows for because it spells the kota differently: as lasting as any other answer. */
  const otherSpelling = new Set<string>()
  const kelurahanOf = async (k: Kecamatan): Promise<AreaItem[]> => {
    const name = normaliseKeyword(k.name), full = fullName(k)
    const byName = async () => (await read(name)).filter((a) => sameKecamatan(k, a.district) && sameCity(k, a.city))
    // The name alone is already there (typed in full, or cached): an answer that was not cut off holds all its kelurahan.
    if ((reads.has(name) || cached.get(areaKey(name))) && complete(await read(name))) {
      const rows = await byName()
      if (rows.length) return rows
    }
    const both = (await read(full)).filter((a) => sameKecamatan(k, a.district))
    if (both.length) return both
    const rows = await byName()
    if (rows.length) otherSpelling.add(full)
    return rows
  }
  // Started first: `kelurahanOf` looks at the reads under way.
  const typed = Promise.all([...new Set([kw, bare])].map(read)).then(async (x) => {
    const rows = x.flat()
    return rows.length || apart === bare ? rows : read(apart)
  })
  const [own, found] = await Promise.all([typed, Promise.allSettled(listed.map(kelurahanOf))])
  if (fresh.size) waitUntil(Promise.allSettled([...fresh].map(([word, rows]) => store(env, word, rows, otherSpelling.has(word)))))
  const items = [...found.flatMap((x) => (x.status === "fulfilled" ? x.value : [])), ...own]
  return { items: [...new Map(items.map((a) => [a.id, a])).values()], partial: found.some((x) => x.status === "rejected") }
}

/** One row per kecamatan of `searchPlaces`. */
export async function searchDistricts(env: Env, q: string) {
  const { items, partial } = await searchPlaces(env, q)
  return { items: byDistrict(items, q).slice(0, MAX_KECAMATAN), partial }
}

const store = (env: Env, kw: string, items: AreaItem[], lasting = false) =>
  env.CACHE_KV.put(areaKey(kw), JSON.stringify(items), { expirationTtl: items.length > 0 || lasting ? TTL_SECONDS : EMPTY_TTL_SECONDS })

export async function searchAreas(env: Env, q: string): Promise<{ items: AreaItem[]; cache: "hit" | "miss" | "skip" }> {
  const kw = normaliseKeyword(q)
  if (kw.length < 3) return { items: [], cache: "skip" }
  const cached = await env.CACHE_KV.get<AreaItem[]>(areaKey(kw), "json")
  if (cached) return { items: cached, cache: "hit" }
  const items = await fetchAreas(env, kw)
  await store(env, kw, items)
  return { items, cache: "miss" }
}

/** One read at Mengantar, never cached here. */
async function fetchAreas(env: Env, kw: string): Promise<AreaItem[]> {
  const mock = env.MENGANTAR_PUBLIC_ORIGIN === "mock"
  const readKey = env.MENGANTAR_PUBLIC_READ_KEY?.trim()
  // Mengantar Public API v2 validates the seller key on GET /address/search (403 Not allowed otherwise).
  // Local/test mock mode uses a synthetic key; staging and production require MENGANTAR_PUBLIC_READ_KEY.
  const apiKey = readKey && !isPlaceholderSecret(readKey) ? readKey : mock ? "platform-area-search" : ""
  if (!apiKey) {
    emit("mengantar.public_api", { route: "/address/search", status: 0, outcome: "unconfigured" }, {}, { env: env.GX_ENV, severity: "error" })
    throw new AppError(503, "AREA_SEARCH_UNAVAILABLE", "Pencarian wilayah belum dikonfigurasi. Hubungi admin GeraiExpress.")
  }

  let raw
  try {
    raw = await publicClient(env, apiKey).searchArea(kw)
  } catch (err) {
    if (err instanceof MengantarError) {
      const status = err.status === 401 || err.status === 403 || err.kind === "timeout" || err.kind === "network" ? 503 : 502
      throw new AppError(status, "AREA_SEARCH_FAILED", "Pencarian wilayah sedang bermasalah. Coba lagi sebentar lagi.")
    }
    throw err
  }
  return raw.slice(0, 100).map((a) => ({
    id: a._id,
    label: [a.SUBDISTRICT_NAME, a.DISTRICT_NAME, a.CITY_NAME, a.PROVINCE_NAME].filter(Boolean).join(", "),
    postalCode: a.ZIP_CODE ? String(a.ZIP_CODE) : null,
    subdistrict: a.SUBDISTRICT_NAME?.trim() || null,
    district: a.DISTRICT_NAME?.trim() || null,
    city: a.CITY_NAME?.trim() || null,
    province: a.PROVINCE_NAME?.trim() || null,
  }))
}
