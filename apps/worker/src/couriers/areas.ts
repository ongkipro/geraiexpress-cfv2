// Mengantar area search with a KV cache (TASK-206). KV only caches this public, non-tenant lookup (ADR-0006: never
// routing or tenant data). Keys are the normalised keyword; non-empty values expire after 7 days.
import { MengantarError } from "@gx/mengantar-sdk"
import { emit } from "@gx/telemetry"
import { AppError } from "../http/envelope"
import { isPlaceholderSecret, publicClient } from "../mengantar/factory"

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

/** Mengantar's capitals as people write them: `SEI/SUNGAI BEDUK` → `Sungai Beduk`, `BOGOR BARAT - KOTA` → `Bogor Barat`, `BERAMPU (BRAMPU)` → `Berampu`. */
export const placeName = (s: string): string =>
  s.replace(/\s*\([^)]*\)/g, "").replace(/\s+-\s+kota$/i, "").replace(/^sei\//i, "").replace(/\s+/g, " ").trim().toLowerCase()
    .replace(/(^|[\s/.-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/^(dki|di)\b|\b[ivx]{2,}\b/gi, (x) => x.toUpperCase())

/** Mengantar answers at most this many rows, so a short word may leave out the kecamatan that was meant. */
const UPSTREAM_ROWS = 50

/**
 * One row per kecamatan for the public Cek Ongkir (DEC-391): the first kelurahan stands for all of it, because the couriers
 * charge every kelurahan of a kecamatan the same. Only for prices: a parcel still needs its own kelurahan.
 * Rows whose kecamatan or kota carries the typed word hide the ones found through a kelurahan nobody sees here; those are
 * offered only when nothing else matches and the answer is complete.
 */
export function byDistrict(items: AreaItem[], q: string): Array<{ id: string; label: string }> {
  const kw = q.trim().toLowerCase().replace(/\s+/g, " ")
  const seen = new Map<string, { id: string; label: string; rank: number }>()
  for (const a of items) {
    if (!a.district) continue
    const province = /^nanggroe aceh/i.test(a.province ?? "") ? "Aceh" : placeName(a.province ?? "")
    const label = [placeName(a.district), placeName(a.city ?? ""), province].filter(Boolean).join(", ")
    const d = a.district.toLowerCase()
    const key = [a.district, a.city, a.province].join("|")
    if (!seen.has(key)) seen.set(key, { id: a.id, label, rank: d.startsWith(kw) ? 3 : d.includes(kw) ? 2 : a.city?.toLowerCase().includes(kw) ? 1 : 0 })
  }
  const all = [...seen.values()].sort((x, y) => y.rank - x.rank)
  const named = all.filter((x) => x.rank > 0)
  return (named.length ? named : items.length < UPSTREAM_ROWS ? all : []).map(({ id, label }) => ({ id, label }))
}

export async function searchAreas(env: Env, q: string): Promise<{ items: AreaItem[]; cache: "hit" | "miss" | "skip" }> {
  const kw = normaliseKeyword(q)
  if (kw.length < 3) return { items: [], cache: "skip" }
  const key = `area:v2:${kw}`
  const cached = await env.CACHE_KV.get<AreaItem[]>(key, "json")
  if (cached) return { items: cached, cache: "hit" }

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
  const items = raw.slice(0, 100).map((a) => ({
    id: a._id,
    label: [a.SUBDISTRICT_NAME, a.DISTRICT_NAME, a.CITY_NAME, a.PROVINCE_NAME].filter(Boolean).join(", "),
    postalCode: a.ZIP_CODE ? String(a.ZIP_CODE) : null,
    subdistrict: a.SUBDISTRICT_NAME?.trim() || null,
    district: a.DISTRICT_NAME?.trim() || null,
    city: a.CITY_NAME?.trim() || null,
    province: a.PROVINCE_NAME?.trim() || null,
  }))
  await env.CACHE_KV.put(key, JSON.stringify(items), { expirationTtl: items.length > 0 ? TTL_SECONDS : EMPTY_TTL_SECONDS })
  return { items, cache: "miss" }
}
