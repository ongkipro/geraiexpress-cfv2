// The support contact, and the signed-in user's own profile, password, email and sessions.
import { isSuperAdmin } from "../../auth/flows"
import { AppError, ok } from "../../http/envelope"
import { ipHash } from "../../http/request"
import { dispatchDue, REPLY_TO } from "../../email/mailer"
import { changePassword, confirmEmailChange, listSessions, requestEmailChange, revokeSessions, updateProfile } from "../../auth/account"
import { type AppCtx, type Route, now, body } from "./context"

export function mountAccount(r: Route): void {
  // Bantuan (TASK-310): platform support contact set by the Super Admin (`Sistem › Profil Legal`).
  r("GET", "/support", "app_session", "none", async (c) => {
    const p = await c.env.DB.prepare("SELECT support_whatsapp, support_email FROM platform_legal_profile WHERE id = 1").first<{ support_whatsapp: string | null; support_email: string | null }>()
    const wa = p?.support_whatsapp ? p.support_whatsapp.replace(/\D/g, "").replace(/^0/, "62") : null
    return ok({ whatsapp: wa, email: p?.support_email || REPLY_TO })
  })

  // Akun Saya (TASK-310, DEC-229): every signed-in user, own account only. This session needs no TOTP and writes no
  // audit row, so a Super Admin's profile, password and email change only in the console (DEC-246, `/akun` on owner.).
  const refuseSuperAdmin = async (c: AppCtx) => {
    if (await isSuperAdmin(c.env, c.get("session").user.id)) throw new AppError(403, "SUPER_ADMIN_ACCOUNT", "Akun Super Admin hanya bisa diubah dari konsol Super Admin, menu Profil Saya.")
  }
  r("GET", "/account", "app_session", "self", async (c) => {
    const s = c.get("session")
    const u = await c.env.DB.prepare("SELECT name, email, phone FROM users WHERE id = ?").bind(s.user.id).first<{ name: string; email: string; phone: string | null }>()
    return ok({ profile: u, sessions: await listSessions(c.env, s.user.id, s.row.token_hash, now()) })
  })
  r("POST", "/account/profile", "app_session", "self", async (c) => {
    await refuseSuperAdmin(c)
    return ok(await updateProfile(c.env, c.get("session").user.id, await body(c), now()))
  })
  r("POST", "/account/password", "app_session", "self", async (c) => {
    await refuseSuperAdmin(c)
    const s = c.get("session")
    await changePassword(c.env, s.user.id, s.row.token_hash, await body(c), now())
    return ok({ changed: true })
  })
  r("POST", "/account/email/request", "app_session", "self", async (c) => {
    await refuseSuperAdmin(c)
    const r = await requestEmailChange(c.env, c.get("session").user.id, await body(c), await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw), now())
    c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok(r)
  })
  r("POST", "/account/email/confirm", "app_session", "self", async (c) => {
    await refuseSuperAdmin(c)
    const s = c.get("session")
    return ok(await confirmEmailChange(c.env, s.user.id, s.row.token_hash, await body(c), await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw), now()))
  })
  r("POST", "/account/sessions/revoke", "app_session", "self", async (c) => {
    const s = c.get("session")
    return ok(await revokeSessions(c.env, s.user.id, s.row.token_hash, await body(c), now()))
  })
}
