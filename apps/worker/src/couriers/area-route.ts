// `GET /area?q=` of the public hosts: the gerai sites and the brand site (`/cek-ongkir`, DEC-409).
import { hit } from "../auth/throttle"
import { AppError } from "../http/envelope"
import { ipHash } from "../http/request"
import { searchDistricts, searchPlaces } from "./areas"

/** `perKecamatan`: one row per kecamatan; otherwise kelurahan too. 60 searches a minute per visitor and `bucket`. */
export async function publicAreaSearch(env: Env, request: Request, bucket: string, perKecamatan: boolean): Promise<Response> {
  const ip = await ipHash(env.AUTH_SESSION_PEPPER, request)
  const lim = await hit(env.DB, `${bucket}:${ip}`, 60, 60_000, Date.now())
  if (!lim.allowed) return Response.json({ items: [] }, { status: 429 })
  try {
    const q = new URL(request.url).searchParams.get("q") ?? ""
    const { items, partial } = perKecamatan ? await searchDistricts(env, q) : await searchPlaces(env, q)
    // A list with a kecamatan missing must not stay in the browser for an hour.
    return Response.json({ items, ...(partial ? { partial } : {}) }, { headers: { "cache-control": partial ? "no-store" : "public, max-age=3600" } })
  } catch (err) {
    const status = err instanceof AppError ? err.status : 502
    const message = err instanceof AppError ? err.userMessage : "Pencarian wilayah sedang bermasalah. Coba lagi sebentar lagi."
    return Response.json({ items: [], error: message }, { status, headers: { "cache-control": "no-store" } })
  }
}
