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
