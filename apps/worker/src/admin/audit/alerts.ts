// Alerts of the last seven days for the console (`Peringatan 7 hari`, Ringkasan): `alert_state` keeps the key, the last
// time and a count, so this names the gerai or domain in a scoped key and says whether a repeating check still fires.
import { BACKUP_LAST_OK, MEDIA_COPY_LAST_OK, RELAY_DOWN_SINCE, REPEATING_ALERTS } from "../../telemetry/checks"

/** 30 min per key plus the 5-minute cron and its delay. */
const STILL_FIRING_MS = 40 * 60_000
const DAYS = 7
// A function: `checks.ts` imports this module's sibling, so its constants may not be set yet while this file loads.
const markers = () => [BACKUP_LAST_OK, MEDIA_COPY_LAST_OK, RELAY_DOWN_SINCE]
/** `hostname_*` keys carry the first 60 characters of the host (`hostKey`). */
const HOST_KEY_LENGTH = 60

/** What a scoped key is about. `slug` is null when that gerai or domain is no longer known. */
export interface AlertScope { slug: string | null; name: string | null; host: string | null }
export interface AlertGroup {
  /** The key without `drill.` and without its scope. */
  base: string
  drill: boolean
  firing: boolean
  lastAt: number
  count: number
  scopes: AlertScope[]
}

export async function recentAlerts(db: D1Database, now: number): Promise<AlertGroup[]> {
  const rows = (
    await db
      .prepare(`SELECT alert_key, last_sent_at, count FROM alert_state WHERE last_sent_at >= ? AND alert_key NOT IN (${markers().map(() => "?").join(",")}) ORDER BY last_sent_at DESC LIMIT 500`)
      .bind(now - DAYS * 86_400_000, ...markers())
      .all<{ alert_key: string; last_sent_at: number; count: number }>()
  ).results
  const groups = new Map<string, { group: AlertGroup; keys: string[] }>()
  for (const r of rows) {
    const drill = r.alert_key.startsWith("drill.")
    const key = drill ? r.alert_key.slice(6) : r.alert_key
    const dot = key.indexOf(".")
    const base = dot < 0 ? key : key.slice(0, dot)
    const id = `${drill}|${base}`
    const g = groups.get(id) ?? { group: { base, drill, firing: false, lastAt: r.last_sent_at, count: 0, scopes: [] }, keys: [] }
    g.group.count += r.count
    // Newest first, so the first row of a group carries its last time.
    if (!drill && REPEATING_ALERTS.has(base) && now - r.last_sent_at <= STILL_FIRING_MS) g.group.firing = true
    if (dot >= 0) g.keys.push(key.slice(dot + 1))
    groups.set(id, g)
  }
  const scoped = [...groups.values()].filter((g) => g.keys.length)
  if (scoped.length) {
    const list = JSON.stringify([...new Set(scoped.flatMap((g) => g.keys))])
    const [tenants, hosts] = await Promise.all([
      db.prepare("SELECT id, slug, name FROM tenants WHERE id IN (SELECT value FROM json_each(?))").bind(list).all<{ id: string; slug: string; name: string }>(),
      db
        .prepare(`SELECT h.hostname, t.slug, t.name FROM tenant_hostnames h JOIN tenants t ON t.id = h.tenant_id WHERE h.kind = 'custom' AND substr(h.hostname, 1, ${HOST_KEY_LENGTH}) IN (SELECT value FROM json_each(?))`)
        .bind(list)
        .all<{ hostname: string; slug: string; name: string }>(),
    ])
    const byTenant = new Map(tenants.results.map((t) => [t.id, t]))
    const byHost = new Map(hosts.results.map((h) => [h.hostname.slice(0, HOST_KEY_LENGTH), h]))
    for (const { group, keys } of scoped) {
      group.scopes = keys.map((k) => {
        if (group.base.startsWith("hostname_")) {
          const h = byHost.get(k)
          return { slug: h?.slug ?? null, name: h?.name ?? null, host: h?.hostname ?? k }
        }
        // An unknown id is never returned: the page only says that the gerai is gone.
        const t = byTenant.get(k)
        return { slug: t?.slug ?? null, name: t?.name ?? null, host: null }
      })
    }
  }
  const rank = (g: AlertGroup) => (g.firing ? 0 : g.drill ? 2 : 1)
  return [...groups.values()].map((g) => g.group).sort((a, b) => rank(a) - rank(b) || b.lastAt - a.lastAt)
}
