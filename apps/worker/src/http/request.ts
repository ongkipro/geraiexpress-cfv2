import { sha256Hex } from "../crypto"

export function clientIp(request: Request): string | null {
  return request.headers.get("cf-connecting-ip")
}

/**
 * The network one visitor holds: an IPv4 address, or the /64 of an IPv6 address (one household or server gets the whole
 * /64, so a limit per full address could be avoided by changing address). `::ffff:a.b.c.d` is the IPv4 address itself.
 * Limits only; Turnstile gets the full address.
 */
export function ipGroup(ip: string): string {
  const v4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip)
  if (v4) return v4[1]!
  if (!ip.includes(":")) return ip
  const [head = "", tail] = ip.toLowerCase().split("%")[0]!.split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
  if (groups.slice(0, 5).every((g) => /^0*$/.test(g)) && groups[5] === "ffff" && groups.length === 8) {
    const n = parseInt(groups[6]!, 16) * 65536 + parseInt(groups[7]!, 16)
    return [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".")
  }
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`
}

export async function ipHash(pepper: string, request: Request): Promise<string> {
  return sha256Hex(`${pepper}:ip:${ipGroup(clientIp(request) ?? "unknown")}`)
}

/** Origin of the current host (used for links in emails, e.g. https://app.geraiexpress.com). */
export function hostOrigin(request: Request): string {
  const url = new URL(request.url)
  // Same normalisation as the host classifier (lowercase, no trailing dot); keep a non-default port (local dev).
  const raw = (request.headers.get("host") ?? url.host).trim().toLowerCase()
  const m = /^(.*?)(?::(\d{1,5}))?$/.exec(raw)!
  const name = m[1]!.replace(/\.$/, "")
  const port = m[2] && !((url.protocol === "https:" && m[2] === "443") || (url.protocol === "http:" && m[2] === "80")) ? `:${m[2]}` : ""
  return `${url.protocol}//${name}${port}`
}
