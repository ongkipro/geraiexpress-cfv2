// `geraiexpress.com/gerai-terdekat` (TASK-896, DEC-404): gerai that asked to be listed, by kota. D1 holds a copy of what
// their own public site already shows; the gerai's object stays the source (ADR-0006), read again after every save that
// can change it and once a day for all.
import { areaName, district } from "@gx/domain/geo"
import { DEMO_TENANT_ID } from "../demo/constants"
import { vaultFor } from "../do/gerai-vault/stub"
import { platformHostOf } from "../host/lookup"

/** What the object answers: null = not listed. */
export type DirectoryEntry = { name: string; street: string; area: string | null; latitude: number | null; longitude: number | null }
export type ListedGerai = { name: string; street: string; district: string; city: string; latitude: number | null; longitude: number | null; url: string }

/** An address without a kecamatan and a kota cannot be placed on the page, so it is not listed. */
function place(e: DirectoryEntry | null) {
  const [kecamatan, kota] = (district(areaName(e?.area ?? null)) ?? "").split(", ")
  return e && e.street && kecamatan && kota ? { ...e, kecamatan, kota } : null
}

/** Absolute and versioned: an older answer that arrives later changes nothing. */
export async function syncDirectory(env: Env, tenantId: string): Promise<void> {
  const r = await vaultFor(env, tenantId).directoryEntry(tenantId)
  if (!r.ok) throw new Error("directory entry refused")
  const p = place(r.value.entry)
  await env.DB.prepare(
    `INSERT INTO gerai_directory (tenant_id, listed, name, street, district, city, latitude, longitude, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
     ON CONFLICT(tenant_id) DO UPDATE SET listed = ?2, name = ?3, street = ?4, district = ?5, city = ?6, latitude = ?7, longitude = ?8, updated_at = ?9 WHERE ?9 >= updated_at`,
  )
    .bind(tenantId, p ? 1 : 0, p?.name ?? null, p?.street ?? null, p?.kecamatan ?? null, p?.kota ?? null, p?.latitude ?? null, p?.longitude ?? null, r.value.at)
    .run()
}

/** Daily: a save whose copy failed, a restored gerai. lazy: one object after another; fan out through a queue past a few thousand gerai. */
export async function syncAllDirectory(env: Env): Promise<void> {
  const rows = await env.DB.prepare("SELECT t.id, d.tenant_id IS NULL AS first FROM tenants t LEFT JOIN gerai_directory d ON d.tenant_id = t.id WHERE t.status = 'active' AND t.id != ? ORDER BY t.id").bind(DEMO_TENANT_ID).all<{ id: string; first: number }>()
  const one = async (t: { id: string; first: number }) => {
    // A gerai without a row was never asked: its owner hears about the page once, before the row exists.
    if (t.first) {
      const r = await vaultFor(env, t.id).inviteToDirectory(t.id, Date.now())
      if (!r.ok) throw new Error("directory invitation refused")
    }
    await syncDirectory(env, t.id)
  }
  for (const t of rows.results) await one(t).catch((err: unknown) => console.error("DIRECTORY_SYNC_FAILED", err instanceof Error ? err.name : "unknown"))
}

/** SQL: a row a visitor may see. A suspended gerai leaves with its site. */
const SHOWN = `gerai_directory d JOIN tenants t ON t.id = d.tenant_id WHERE d.listed = 1 AND t.status = 'active' AND t.id != '${DEMO_TENANT_ID}'`
/** Links to the page exist only while it has something to show. */
export const ANY_LISTED_SQL = `EXISTS (SELECT 1 FROM ${SHOWN})`

export async function listedGerai(env: Env): Promise<ListedGerai[]> {
  const rows = await env.DB.prepare(
    `SELECT d.name, d.street, d.district, d.city, d.latitude, d.longitude, t.slug,
       (SELECT hostname FROM tenant_hostnames h WHERE h.tenant_id = t.id AND h.kind = 'custom' AND h.role = 'primary' AND h.state = 'active' AND h.probe_ok_at IS NOT NULL LIMIT 1) AS custom
     FROM ${SHOWN} ORDER BY d.city, d.district, d.name`,
  ).all<Omit<ListedGerai, "url"> & { slug: string; custom: string | null }>()
  return rows.results.map(({ slug, custom, ...g }) => ({ ...g, url: `https://${custom ?? platformHostOf(env, slug)}/` }))
}
