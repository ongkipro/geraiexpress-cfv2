// Daily D1 cleanup (02:00 WIB, `0 19 * * *`): sign-in rows that expired at least 30 days ago. Each table is bounded per
// run, so a backlog drains over several days instead of one long write. `email_outbox`, `invitations` and
// `known_devices` have their own periods (owner decision 2026-12-25, spec 05 §2). Kept on purpose: `owner_action_codes`
// (who confirmed what) and all audit logs.
export const PRUNE_GRACE_MS = 30 * 86_400_000
export const THROTTLE_KEEP_MS = 60 * 86_400_000
export const PRUNE_LIMIT = 5_000
export const EMAIL_OUTBOX_KEEP_MS = 90 * 86_400_000
/** "12 months" = 365 days: after an invitation expired, and after a device was last used. */
export const YEAR_MS = 365 * 86_400_000

type PrunedTable = "sessions" | "email_otps" | "login_codes" | "password_resets" | "auth_throttle" | "email_outbox" | "invitations" | "known_devices"

export async function pruneExpired(db: D1Database, now: number, limit = PRUNE_LIMIT): Promise<Record<PrunedTable, number>> {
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
    db.prepare("DELETE FROM login_codes WHERE id IN (SELECT id FROM login_codes WHERE expires_at < ?1 LIMIT ?2)").bind(cutoff, limit),
    db.prepare("DELETE FROM password_resets WHERE token_hash IN (SELECT token_hash FROM password_resets WHERE expires_at < ?1 LIMIT ?2)").bind(cutoff, limit),
    // The longest throttle window is 30 days (wrong sign-in codes, `auth/login-code.ts`): a window that began 60 days ago
    // has been over for the usual grace.
    db.prepare("DELETE FROM auth_throttle WHERE key IN (SELECT key FROM auth_throttle WHERE window_started_at < ?1 AND COALESCE(locked_until, 0) < ?2 LIMIT ?3)").bind(now - THROTTLE_KEEP_MS, cutoff, limit),
    // Terminal states only. The `app-submit:` row of an application still waiting stays: `notifyQueuedApplications`
    // sends the review emails again when it is missing.
    db
      .prepare(
        `DELETE FROM email_outbox WHERE id IN (SELECT id FROM email_outbox WHERE state IN ('sent','failed','expired','suppressed') AND created_at < ?1
           AND id NOT IN (SELECT 'app-submit:' || id || ':' || submitted_at FROM tenant_applications WHERE state = 'submitted' AND submitted_at IS NOT NULL) LIMIT ?2)`,
      )
      .bind(now - EMAIL_OUTBOX_KEEP_MS, limit),
    db.prepare("DELETE FROM invitations WHERE token_hash IN (SELECT token_hash FROM invitations WHERE expires_at < ?1 LIMIT ?2)").bind(now - YEAR_MS, limit),
    // `last_seen_at` is NULL only on a row an older Worker wrote (control 0028).
    db.prepare("DELETE FROM known_devices WHERE (user_id, device_hash) IN (SELECT user_id, device_hash FROM known_devices WHERE COALESCE(last_seen_at, first_seen_at) < ?1 LIMIT ?2)").bind(now - YEAR_MS, limit),
  ])
  const n = (i: number) => r[i]?.meta.changes ?? 0
  return { sessions: n(0), email_otps: n(1), login_codes: n(2), password_resets: n(3), auth_throttle: n(4), email_outbox: n(5), invitations: n(6), known_devices: n(7) }
}
