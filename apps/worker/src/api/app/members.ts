// List the gerai's members and revoke a Kasir.
import { AppError, ok } from "../../http/envelope"
import { type Route, now } from "./context"

export function mountMembers(r: Route): void {
  r("GET", "/members", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const [members, invites] = await Promise.all([
      c.env.DB.prepare(
        `SELECT u.id, u.name, u.email, m.role, m.status, m.created_at, (SELECT MAX(last_seen_at) FROM sessions s WHERE s.user_id = u.id AND s.active_tenant_id = m.tenant_id) AS last_seen_at
         FROM tenant_members m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.status = 'active' ORDER BY m.role DESC, u.name`,
      ).bind(m.tenantId).all<{ id: string; name: string; email: string; role: string; status: string; created_at: number; last_seen_at: number | null }>(),
      c.env.DB.prepare("SELECT email, role, expires_at, created_at FROM invitations WHERE tenant_id = ? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC").bind(m.tenantId, now()).all<{ email: string; role: string; expires_at: number; created_at: number }>(),
    ])
    return ok({ members: members.results, invitations: invites.results })
  })
  r("POST", "/members/:userId/revoke", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const userId = c.req.param("userId") ?? ""
    if (userId === c.get("session").user.id) throw new AppError(422, "CANNOT_REVOKE_SELF", "Anda tidak bisa mencabut akses akun sendiri.")
    const t = now()
    const res = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE tenant_members SET status = 'revoked', revoked_at = ? WHERE tenant_id = ? AND user_id = ? AND role = 'cashier' AND status = 'active'").bind(t, m.tenantId, userId),
      // The Kasir's sessions on this gerai end now (the next request has no membership).
      c.env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND active_tenant_id = ? AND revoked_at IS NULL AND changes() > 0").bind(t, userId, m.tenantId),
      // So do that person's open sign-in codes, only when this request is the one that revoked the membership.
      c.env.DB.prepare("UPDATE login_codes SET revoked_at = ?1 WHERE user_id = ?2 AND consumed_at IS NULL AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM tenant_members WHERE tenant_id = ?3 AND user_id = ?2 AND status = 'revoked' AND revoked_at = ?1)").bind(t, userId, m.tenantId),
    ])
    if ((res[0]?.meta.changes ?? 0) === 0) throw new AppError(404, "MEMBER_NOT_FOUND", "Anggota tidak ditemukan atau sudah dicabut.")
    return ok({ revoked: true })
  })
}
