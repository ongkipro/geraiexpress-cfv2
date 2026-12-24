// Fixtures for Tiket tests (TASK-745): a connected gerai whose mock seller key owns its mock tickets, INVs inserted
// straight into the object, a Kasir member, and the 5-minute gate rewound without touching the clock.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { appUser } from "../onboarding/helpers"
import { APP, seedConnected } from "../webhooks/helpers"

export const MSG = "Paket belum bergerak sejak tiga hari, mohon dicek ke kurir ya."

export async function tiketGerai(slug: string) {
  const t = await seedConnected(slug)
  return { ...t, key: `KEY-${slug}` }
}
export type Gerai = Awaited<ReturnType<typeof tiketGerai>>

export const addInv = (t: Gerai, slug: string, awb: string | null, courier = "JT", status = "in_transit") =>
  runInDurableObject(t.vault, (_i, s) => {
    s.storage.sql.exec("INSERT INTO shipments (tenant_id, slug, courier_code, awb_number, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)", t.tenantId, slug, courier, awb, status, Date.now(), Date.now())
  })

export async function addCashier(t: Gerai, email: string) {
  const k = await appUser(email)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
    env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
  ])
  return k
}

/** Moves the last walk 6 minutes into the past (the gate opens; the clock is untouched). */
export const rewind = (t: Gerai) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE ticket_sync SET last_sync_at = last_sync_at - 360000 WHERE id = 1"))

export const syncRow = (t: Gerai) =>
  runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ last_sync_at: number | null; last_ok_at: number | null; mark: number | null; cursor: string | null; walk_max: number | null; first_walk_done: number; state: string }>("SELECT * FROM ticket_sync WHERE id = 1").one())

export const mirrorCount = (t: Gerai) => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM mengantar_tickets").one().n)

export const ticketTimer = (t: Gerai) => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ due_at: number }>("SELECT due_at FROM vault_timers WHERE name = 'ticket_sync'").toArray()[0]?.due_at ?? null)

/** Bell items as stored, newest last (kind, audience, title, link). */
export const bell = (t: Gerai, kind: string) => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ title: string; link: string; audience: string }>("SELECT title, link, audience FROM notifications WHERE kind = ? ORDER BY created_at, rowid", kind).toArray())

export const claimOf = (t: Gerai, slug: string) => runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ status: string; submitted_at: number | null; decided_at: number | null }>("SELECT status, submitted_at, decided_at FROM shipment_claims WHERE shipment_slug = ? ORDER BY created_at DESC LIMIT 1", slug).toArray()[0] ?? null)

export const json = async <T = Record<string, unknown>>(r: Response): Promise<T> => (await r.json()) as T

export function upload(cookie: string, files: Array<{ name: string; bytes: Uint8Array; type?: string }>) {
  const form = new FormData()
  for (const f of files) form.append("file", new File([f.bytes], f.name, { type: f.type ?? "application/octet-stream" }))
  return exports.default.fetch(`${APP}/api/app/tickets/attachments`, { method: "POST", headers: { origin: APP, cookie }, body: form })
}

export const JPEG = (size = 64) => {
  const b = new Uint8Array(size)
  b.set([0xff, 0xd8, 0xff, 0xe0])
  return b
}
export const PNG = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
