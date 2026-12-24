// Daily D1 cleanup (02:00 WIB, `0 19 * * *`): sign-in rows that expired at least 30 days ago. Each table is bounded per
// run, so a backlog drains over several days instead of one long write. Kept on purpose: `known_devices` (new-device
// alert), `invitations`, `email_outbox` and `owner_action_codes` (who was invited or confirmed what) and all audit logs.
export const PRUNE_GRACE_MS = 30 * 86_400_000
export const PRUNE_LIMIT = 5_000

export async function pruneExpired(db: D1Database, now: number, limit = PRUNE_LIMIT): Promise<Record<"sessions" | "email_otps" | "password_resets" | "auth_throttle", number>> {
  const cutoff = now - PRUNE_GRACE_MS
  const r = await db.batch([
    // The newest session per user and gerai stays: the member list reads "terakhir aktif" from it.
    db
      .prepare(
        `DELETE FROM sessions WHERE token_hash IN (SELECT s.token_hash FROM sessions s WHERE s.expires_at < ?1 AND EXISTS (
           SELECT 1 FROM sessions n WHERE n.user_id = s.user_id AND n.active_tenant_id IS s.active_tenant_id AND n.last_seen_at > s.last_seen_at) LIMIT ?2)`,
      )
      .bind(cutoff, limit),
    db.prepare("DELETE FROM email_otps WHERE id IN (SELECT id FROM email_otps WHERE expires_at < ?1 AND COALESCE(ticket_expires_at, 0) < ?1 LIMIT ?2)").bind(cutoff, limit),
    db.prepare("DELETE FROM password_resets WHERE token_hash IN (SELECT token_hash FROM password_resets WHERE expires_at < ?1 LIMIT ?2)").bind(cutoff, limit),
    // Every throttle window is at most 24 h, so a window started before the cutoff no longer limits anything.
    db.prepare("DELETE FROM auth_throttle WHERE key IN (SELECT key FROM auth_throttle WHERE window_started_at < ?1 AND COALESCE(locked_until, 0) < ?1 LIMIT ?2)").bind(cutoff, limit),
  ])
  const n = (i: number) => r[i]?.meta.changes ?? 0
  return { sessions: n(0), email_otps: n(1), password_resets: n(2), auth_throttle: n(3) }
}
