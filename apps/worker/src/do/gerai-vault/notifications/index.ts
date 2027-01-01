// The notifications of one gerai (TASK-301): add, list and mark read. `src/notifications` holds what they say and when.
import { RESOLVED_PREFIX, safeLink, type NotificationItem, type NotificationKind } from "../../../notifications"

export function addNotification(sql: SqlStorage, tenantId: string, n: { kind: NotificationKind; audience: "all" | "owner"; title: string; body?: string | null; link?: string | null; dedupeKey?: string }, now: number): string {
  const id = n.dedupeKey ? `d:${n.dedupeKey}`.slice(0, 120) : crypto.randomUUID()
  sql.exec(
    "INSERT INTO notifications (id, tenant_id, kind, audience, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
    id,
    tenantId,
    n.kind,
    n.audience,
    n.title.slice(0, 160),
    n.body?.slice(0, 500) ?? null,
    safeLink(n.link),
    now,
  )
  // Keep the table bounded: 90 days. A `waiting:*` item (one per kind) is open work: only `settleWaiting` removes it.
  sql.exec("DELETE FROM notification_reads WHERE notification_id IN (SELECT id FROM notifications WHERE created_at < ? AND id NOT LIKE 'waiting:%')", now - 90 * 24 * 3600_000)
  sql.exec("DELETE FROM notifications WHERE created_at < ? AND id NOT LIKE 'waiting:%'", now - 90 * 24 * 3600_000)
  return id
}

/** A resolved item counts as read from the start: it must not light the badge. */
const READ_AT = `COALESCE(r.read_at, CASE WHEN n.id LIKE '${RESOLVED_PREFIX}%' THEN n.created_at END)`

/** Newest first for one user; owner-only items are excluded for cashiers at the source. */
export function listNotifications(sql: SqlStorage, viewer: { userId: string; role: "gerai_admin" | "cashier" }, limit: number): { items: NotificationItem[]; unread: number } {
  const audience = viewer.role === "gerai_admin" ? "('all','owner')" : "('all')"
  const rows = sql
    .exec<{ id: string; kind: NotificationKind; title: string; body: string | null; link: string | null; created_at: number; read_at: number | null }>(
      `SELECT n.id, n.kind, n.title, n.body, n.link, n.created_at, ${READ_AT} AS read_at FROM notifications n
       LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ?
       WHERE n.audience IN ${audience} ORDER BY n.created_at DESC LIMIT ?`,
      viewer.userId,
      Math.min(200, Math.max(1, limit)),
    )
    .toArray()
  const unread = sql
    .exec<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications n LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ? WHERE n.audience IN ${audience} AND ${READ_AT} IS NULL`, viewer.userId)
    .one().n
  return { items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, createdAt: r.created_at, readAt: r.read_at })), unread }
}

/** Marks the given ids (or all visible ones) read for this user only. */
export function markNotificationsRead(storage: DurableObjectStorage, viewer: { userId: string; role: "gerai_admin" | "cashier" }, ids: string[] | "all", now: number): number {
  const audience = viewer.role === "gerai_admin" ? "('all','owner')" : "('all')"
  let n = 0
  storage.transactionSync(() => {
    const visible = storage.sql.exec<{ id: string }>(`SELECT id FROM notifications WHERE audience IN ${audience}`).toArray().map((r) => r.id)
    const target = ids === "all" ? visible : ids.filter((id) => visible.includes(id))
    for (const id of target) n += storage.sql.exec("INSERT INTO notification_reads (notification_id, user_id, read_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING notification_id", id, viewer.userId, now).toArray().length
  })
  return n
}
