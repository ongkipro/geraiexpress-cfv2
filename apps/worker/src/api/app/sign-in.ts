// Sign-up, sign-in (password or email code), password reset and invitations: everything that opens or ends a session.
import { acceptInvitation, cancelInvitation, completeSignup, createInvitation, login, requestPasswordReset, requestSignupOtp, resetPassword, verifySignupOtp, viewInvitation } from "../../auth/flows"
import { requestLoginCode, verifyLoginCode } from "../../auth/login-code"
import { clearSessionCookie, isSecureRequest, setSessionCookie } from "../../auth/cookies"
import { requestDevice, revokeSession } from "../../auth/session"
import { checkTurnstile } from "../../auth/turnstile"
import { isDemoEmail, isDemoTenantSlug } from "../../demo/constants"
import { AppError, ok } from "../../http/envelope"
import { hostOrigin, ipHash } from "../../http/request"
import { dispatchDue } from "../../email/mailer"
import { type AppCtx, type Route, now, body, loadMembership } from "./context"

const turnstileOk = (c: AppCtx, token: unknown) => checkTurnstile(c.env, token, c.req.raw)

/** The answer to a successful sign-in: the session cookie, then this browser's device cookie. */
function signedIn(c: AppCtx, data: unknown, status: number, s: { sessionToken: string; maxAgeSeconds: number }, deviceCookie: string): Response {
  const res = ok(data, status, { "set-cookie": setSessionCookie("app", isSecureRequest(c.req.raw, c.env.GX_ENV), s.sessionToken, s.maxAgeSeconds) })
  res.headers.append("set-cookie", deviceCookie)
  return res
}

export function mountSignIn(r: Route): void {
  // Sign-up (PR-01): email → OTP → ticket → account.
  r("POST", "/auth/signup/request", "public", "none", async (c) => {
    const b = await body(c)
    if (!(await turnstileOk(c, b.turnstileToken))) throw new AppError(400, "TURNSTILE_FAILED", "Verifikasi keamanan gagal. Muat ulang halaman lalu coba lagi.")
    const r = await requestSignupOtp(c.env, { email: b.email, ipHash: await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw), origin: hostOrigin(c.req.raw), now: now() })
    c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok({ otpId: r.otpId })
  })
  r("POST", "/auth/signup/verify", "public", "none", async (c) => {
    const b = await body(c)
    return ok(await verifySignupOtp(c.env, { otpId: b.otpId, code: b.code, ipHash: await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw), now: now() }))
  })
  r("POST", "/auth/signup/complete", "public", "self", async (c) => {
    const b = await body(c)
    const device = await requestDevice(c.env, c.req.raw, "app")
    const res = await completeSignup(c.env, { ticket: b.ticket, name: b.name, password: b.password, device, now: now() })
    return signedIn(c, { userId: res.userId }, 201, res, device.cookie)
  })

  // Login / logout / me.
  r("POST", "/auth/login", "public", "self", async (c) => {
    const b = await body(c)
    if (!(await turnstileOk(c, b.turnstileToken))) throw new AppError(400, "TURNSTILE_FAILED", "Verifikasi keamanan gagal. Muat ulang halaman lalu coba lagi.")
    const device = await requestDevice(c.env, c.req.raw, "app")
    const res = await login(c.env, {
      email: b.email,
      password: b.password,
      ctx: "app",
      ipHash: await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw),
      device,
      origin: hostOrigin(c.req.raw),
      now: now(),
    })
    if (res.newDevice) c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return signedIn(c, { userId: res.userId }, 200, res, device.cookie)
  })
  // Sign-in by email code (spec 05 §2): same answer whether or not the address has an account.
  r("POST", "/auth/login/code/request", "public", "none", async (c) => {
    const b = await body(c)
    if (!(await turnstileOk(c, b.turnstileToken))) throw new AppError(400, "TURNSTILE_FAILED", "Verifikasi keamanan gagal. Muat ulang halaman lalu coba lagi.")
    const res = await requestLoginCode(c.env, { email: b.email, ipHash: await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw), userAgent: c.req.header("user-agent") ?? null, now: now() })
    c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok({ codeId: res.codeId })
  })
  r("POST", "/auth/login/code/verify", "public", "self", async (c) => {
    const b = await body(c)
    const device = await requestDevice(c.env, c.req.raw, "app")
    const res = await verifyLoginCode(c.env, { codeId: b.codeId, code: b.code, ipHash: await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw), device, origin: hostOrigin(c.req.raw), now: now() })
    if (res.newDevice) c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return signedIn(c, { userId: res.userId }, 200, res, device.cookie)
  })
  r("POST", "/auth/logout", "app_session", "none", async (c) => {
    await revokeSession(c.env.DB, c.get("session").row.token_hash, now()).run()
    return ok({ loggedOut: true }, 200, { "set-cookie": clearSessionCookie("app", isSecureRequest(c.req.raw, c.env.GX_ENV)) })
  })
  r("GET", "/auth/me", "app_session", "self", async (c) => {
    const s = c.get("session")
    const m = await loadMembership(c.env, s)
    return ok({
      user: { id: s.user.id, name: s.user.name, email: s.user.email },
      membership: m ? { tenantId: m.tenantId, tenantName: m.tenantName, tenantSlug: m.tenantSlug, role: m.role, active: m.active } : null,
      // The public read-only demo (as the workspace reads it): the registration page ends its session (TASK-833).
      demo: isDemoTenantSlug(m?.tenantSlug) || isDemoEmail(s.user.email),
    })
  })

  // Password reset.
  r("POST", "/auth/password/forgot", "public", "none", async (c) => {
    const b = await body(c)
    if (!(await turnstileOk(c, b.turnstileToken))) throw new AppError(400, "TURNSTILE_FAILED", "Verifikasi keamanan gagal. Muat ulang halaman lalu coba lagi.")
    await requestPasswordReset(c.env, { email: b.email, ipHash: await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw), device: await requestDevice(c.env, c.req.raw, "app"), origin: hostOrigin(c.req.raw), now: now() })
    c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok({ sent: true })
  })
  r("POST", "/auth/password/reset", "public", "none", async (c) => {
    const b = await body(c)
    await resetPassword(c.env, { token: b.token, password: b.password, now: now() })
    return ok({ reset: true })
  })

  // Invitations.
  r("POST", "/members/invitations", "app_owner", "role", async (c) => {
    const b = await body(c)
    const m = c.get("membership")!
    const s = c.get("session")
    const res = await createInvitation(c.env, { tenantId: m.tenantId, tenantName: m.tenantName, inviterId: s.user.id, inviterName: s.user.name, email: b.email, origin: hostOrigin(c.req.raw), now: now() })
    c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return ok({ expiresAt: res.expiresAt }, 201)
  })
  r("POST", "/members/invitations/cancel", "app_owner", "role", async (c) => {
    await cancelInvitation(c.env, { tenantId: c.get("membership")!.tenantId, email: (await body(c)).email, now: now() })
    return ok({ cancelled: true })
  })
  // The token travels in the body, never in an API address (logs keep addresses).
  r("POST", "/auth/invitations/inspect", "public", "none", async (c) => ok(await viewInvitation(c.env, (await body(c)).token, now())))
  r("POST", "/auth/invitations/accept", "public", "self", async (c) => {
    const b = await body(c)
    const device = await requestDevice(c.env, c.req.raw, "app")
    const res = await acceptInvitation(c.env, { token: b.token, name: b.name, password: b.password, device, ipHash: await ipHash(c.env.AUTH_SESSION_PEPPER, c.req.raw), origin: hostOrigin(c.req.raw), now: now() })
    if (res.newDevice) c.executionCtx.waitUntil(dispatchDue(c.env).then(() => undefined))
    return signedIn(c, { userId: res.userId }, 201, res, device.cookie)
  })
}
