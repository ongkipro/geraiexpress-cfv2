// A gerai's logo in public places (TASK-925): its own upload, or one of six drawn marks in the colour of its site.
// The mark is a stand-in only: it is never stored, and the first upload in `Pengaturan › Profil` replaces it everywhere.
import { SITUS_COLORS, type SitusColor } from "@gx/domain/situs"
import { vaultFor } from "../do/gerai-vault/stub"
import { MARKS } from "./logo-marks"

/** Same gerai, same mark. */
export function defaultLogo(tenantId: string, color: SitusColor = "biru"): string {
  let n = 0
  for (const ch of tenantId) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  const c = SITUS_COLORS[color] ?? SITUS_COLORS.biru
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">${MARKS[n % MARKS.length]!.replaceAll("#0B4FE3", c.ac).replaceAll("#012676", c.dark).replaceAll("#DCE7F7", c.tint)}</svg>`
}

/** For the workspace, whose API answers JSON. */
export async function defaultLogoUri(env: Env, tenantId: string): Promise<string> {
  const r = await vaultFor(env, tenantId).minisiteShell(tenantId)
  return `data:image/svg+xml,${encodeURIComponent(defaultLogo(tenantId, r.ok && r.value ? r.value.situs.color : "biru"))}`
}

/** The picture itself. Only a `logo` image of this tenant, from its own R2 prefix, is ever read. */
export async function logoResponse(env: Env, tenantId: string, method: string): Promise<Response> {
  const headers = { "x-content-type-options": "nosniff", "content-disposition": "inline", "cross-origin-resource-policy": "same-origin", "cache-control": "public, max-age=3600" }
  const r = await vaultFor(env, tenantId).minisiteLogo(tenantId)
  const m = r.ok ? r.value : null
  const obj = m && m.key.startsWith(`t/${tenantId}/logo/`) ? await env.BUCKET.get(m.key) : null
  if (m && obj) return new Response(method === "HEAD" ? null : obj.body, { headers: { ...headers, "content-type": m.contentType } })
  const sh = await vaultFor(env, tenantId).minisiteShell(tenantId)
  const svg = defaultLogo(tenantId, sh.ok && sh.value ? sh.value.situs.color : "biru")
  return new Response(method === "HEAD" ? null : svg, { headers: { ...headers, "content-type": "image/svg+xml", "content-security-policy": "default-src 'none'" } })
}
