// Public DNS as the rest of the world sees it, for the ownership proof of a custom domain (spec 11 §5). Workers have no
// resolver of their own, so this asks Cloudflare's DNS over HTTPS JSON API (developers.cloudflare.com/1.1.1.1/encryption/
// dns-over-https/make-api-requests/dns-json). A lookup that fails throws: "could not read" is never "no record".
export interface DnsClient {
  /** The records of `name`, CNAME steps left out. No such name or record: empty. */
  query(name: string, type: "A" | "TXT"): Promise<string[]>
}

const TYPE = { A: 1, TXT: 16 }
/** TXT data comes in presentation format: one or more quoted strings that belong together. */
const txt = (data: string) => (data.startsWith('"') ? [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join("") : data)

export function dnsClient(env: Pick<Env, "GX_ENV"> & { CF_SAAS_ZONE_ID: string }, fetchImpl: typeof fetch = fetch): DnsClient {
  // Same switch as `saasClient`: the local fake never leaves this process.
  if (env.CF_SAAS_ZONE_ID === "mock" && env.GX_ENV === "local") return mockDnsClient
  return {
    async query(name, type) {
      const res = await fetchImpl(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5_000) })
      if (!res.ok) throw new Error(`DNS lookup: HTTP ${res.status}`)
      const j = (await res.json()) as { Status?: number; Answer?: Array<{ type: number; data: string }> }
      // 0 = answered, 3 = no such name. Anything else (SERVFAIL, refused) says nothing about the records.
      if (j.Status !== 0 && j.Status !== 3) throw new Error(`DNS lookup: status ${j.Status}`)
      return (j.Answer ?? []).filter((a) => a.type === TYPE[type]).map((a) => (type === "TXT" ? txt(a.data) : a.data))
    },
  }
}

// https://www.cloudflare.com/ips-v4 (read 2026-12-25). lazy: a fixed list; a new range Cloudflare adds later is only
// missed here, so compare it when the SaaS zone changes.
const CLOUDFLARE_V4 = "173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22"
  .split(" ")
  .map((cidr) => {
    const [ip, bits] = cidr.split("/") as [string, string]
    const size = 2 ** (32 - Number(bits))
    return { size, block: Math.floor(v4(ip) / size) }
  })
function v4(ip: string): number {
  return ip.split(".").reduce((n, part) => n * 256 + Number(part), 0)
}

/**
 * The name already leads to us, or that cannot be ruled out. `cname.<zone>` is proxied, so a CNAME to it ends at
 * Cloudflare's addresses; so does one hidden by CNAME flattening or by the owner's own Cloudflare proxy, where the
 * target cannot be seen from outside.
 */
export async function mayPointHere(dns: DnsClient, hostname: string): Promise<boolean> {
  try {
    return (await dns.query(hostname, "A")).some((ip) => CLOUDFLARE_V4.some((r) => Math.floor(v4(ip) / r.size) === r.block))
  } catch {
    return true
  }
}

/** The TXT record is there. A failed lookup is "not found yet": the next poll asks again. */
export async function hasTxt(dns: DnsClient, name: string, value: string): Promise<boolean> {
  try {
    return (await dns.query(name, "TXT")).includes(value)
  } catch {
    return false
  }
}

/** Deterministic fake (tests + local): `"<type> <name>"` → records; `fail` = no answer. */
export const mockDns = {
  records: new Map<string, string[]>(),
  fail: false,
  reset() {
    mockDns.records.clear()
    mockDns.fail = false
  },
}
const mockDnsClient: DnsClient = {
  async query(name, type) {
    if (mockDns.fail) throw new Error("DNS lookup: unavailable")
    return mockDns.records.get(`${type} ${name}`) ?? []
  },
}
