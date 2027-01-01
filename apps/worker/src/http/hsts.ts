// HSTS on every host this platform owns (TASK-747). No includeSubDomains/preload: other names in the zones are not
// inventoried as HTTPS-only. Tenant custom domains are the customer's zone, so they are left alone. Browsers honour
// the header only over HTTPS, so it is sent only there.
const HSTS = "max-age=31536000"
export function withHsts(url: URL, env: Pick<Env, "PLATFORM_APEX" | "TENANT_ZONE">, res: Response): Response {
  const h = url.hostname
  const owned = [env.PLATFORM_APEX, env.TENANT_ZONE].some((z) => h === z || h.endsWith(`.${z}`))
  if (url.protocol !== "https:" || !owned || res.status === 101 || res.headers.has("strict-transport-security")) return res
  try {
    res.headers.set("strict-transport-security", HSTS)
    return res
  } catch {
    // Immutable headers (a passthrough `fetch` response): copy once.
    const out = new Response(res.body, res)
    out.headers.set("strict-transport-security", HSTS)
    return out
  }
}

/**
 * One address per site on the gerai zone (TASK-910). The zone itself and its `www` have no site and lead to the brand;
 * `www.<slug>` leads to the gerai; plain HTTP moves to HTTPS, because the booking form asks for names and phone numbers.
 * `www.<slug>` has no certificate of ours (it covers one level), so that one only ever arrives over HTTP.
 * lazy: a gerai's own domain is not redirected, because a zone of theirs that reaches us over HTTP would loop (spec 11 §6);
 * add it once that is tested with a real one.
 */
export function toOneAddress(request: Request, env: Pick<Env, "TENANT_ZONE" | "PLATFORM_APEX" | "GX_ENV">): Response | null {
  const url = new URL(request.url), zone = env.TENANT_ZONE, read = request.method === "GET" || request.method === "HEAD"
  const ours = url.hostname === zone || url.hostname.endsWith(`.${zone}`)
  if (env.GX_ENV === "local" || !ours || url.pathname.startsWith("/.well-known/")) return null
  const host = url.hostname.replace(/^www\./, "")
  if (host === zone) return read ? moved(301, `https://${env.PLATFORM_APEX}/`) : null
  if (url.protocol === "https:" && host === url.hostname) return null
  return moved(read ? 301 : 308, `https://${host}${url.pathname}${url.search}`)
}
const moved = (status: 301 | 308, location: string) => new Response(null, { status, headers: { location, "cache-control": "public, max-age=3600" } })
