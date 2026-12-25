// Shared fixtures for onboarding and console tests (TASK-203, TASK-207).
import { env, exports } from "cloudflare:workers"
import { createSession } from "../../src/auth/session"
import { hashPassword } from "../../src/auth/password"
import { hotp, stepAt } from "../../src/auth/totp"
import { submitApplication } from "../../src/onboarding/service"

export const APP = "http://app.geraiexpress.localhost:8787"
export const OWNER = "http://owner.geraiexpress.localhost:8787"

export async function appUser(email: string) {
  const id = crypto.randomUUID()
  const t = Date.now()
  await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at) VALUES (?1, ?2, 'Ani', ?3, 'active', ?4, ?4, ?4, ?4)")
    .bind(id, email, await hashPassword("pemilik-kuat-1", env.AUTH_SESSION_PEPPER), t)
    .run()
  const s = await createSession(env, { userId: id, ctx: "app", activeTenantId: null, deviceHash: null, userAgent: null, now: t })
  await s.statement.run()
  return { id, cookie: `dev_ge_app=${s.token}` }
}

let adminCookie = ""
export async function adminSession() {
  if (adminCookie) return adminCookie
  const id = crypto.randomUUID()
  const t = Date.now()
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at) VALUES (?1, 'sa-onb@contoh.test', 'SA', ?2, 'active', ?3, ?3, ?3, ?3)").bind(id, await hashPassword("admin-kuat-123", env.AUTH_SESSION_PEPPER), t),
    env.DB.prepare("INSERT INTO super_admins (user_id, totp_state, status, created_at, updated_at) VALUES (?, 'pending', 'active', 1, 1)").bind(id),
  ])
  const h = { "content-type": "application/json", origin: OWNER }
  const login = await exports.default.fetch(`${OWNER}/api/owner/auth/login`, { method: "POST", headers: h, body: JSON.stringify({ email: "sa-onb@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }) })
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!
  const { secret } = ((await (await exports.default.fetch(`${OWNER}/api/owner/auth/totp/enrol`, { method: "POST", headers: { ...h, cookie }, body: "{}" })).json()) as { data: { secret: string } }).data
  const verified = await exports.default.fetch(`${OWNER}/api/owner/auth/totp/verify`, { method: "POST", headers: { ...h, cookie }, body: JSON.stringify({ code: await hotp(secret, stepAt(Date.now())) }) })
  // The second factor gives the session a new token (SEC-A06).
  adminCookie = (verified.headers.get("set-cookie") ?? "").split(";")[0]!
  return adminCookie
}

export const appPost = (path: string, cookie: string, b: unknown) => exports.default.fetch(`${APP}/api/app${path}`, { method: "POST", headers: { "content-type": "application/json", origin: APP, cookie }, body: JSON.stringify(b) })
const rawOwnerPost = (path: string, cookie: string, b: unknown) => exports.default.fetch(`${OWNER}/api/owner${path}`, { method: "POST", headers: { "content-type": "application/json", origin: OWNER, cookie }, body: JSON.stringify(b) })
/** A decision carries the version the Super Admin reviewed (`submittedAt`); like the page, this reads the stored one unless the test sends its own. */
export async function ownerPost(path: string, cookie: string, b: unknown) {
  const m = /^\/gerai\/applications\/([^/]+)\/(?:approve|reject)$/.exec(path)
  if (!m || (b && typeof b === "object" && "submittedAt" in b)) return rawOwnerPost(path, cookie, b)
  const row = await env.DB.prepare("SELECT submitted_at FROM tenant_applications WHERE id = ?").bind(m[1]).first<{ submitted_at: number }>()
  return rawOwnerPost(path, cookie, { ...(b as object), submittedAt: row?.submitted_at })
}
export const ownerGet = (path: string, cookie: string) => exports.default.fetch(`${OWNER}/api/owner${path}`, { headers: { cookie } })

export function application(slug: string, sellerEmail: string) {
  return {
    slug,
    businessName: "Berkah Jaya Cell",
    contactWhatsapp: "0812-3456-7890",
    sellerEmail,
    consentMengantar: true,
    outlet: { name: "Berkah Jaya", picName: "Ani", picPhone: "081234567890", areaId: "5fc62f5df8f44b34aa4c0d8c", areaLabel: "Dago, Coblong, Kota Bandung", streetAddress: "Jl. Dago No. 1" },
  }
}

/**
 * An application waiting in the Super Admin queue. The route activates a gerai at once (DEC-264), so the pending state
 * the review tests need comes from the service the queue fallback uses.
 */
export async function submit(slug: string, sellerEmail: string) {
  const u = await appUser(`${slug}@contoh.test`)
  const { tenantId, applicationId } = await submitApplication(env, u.id, application(slug, sellerEmail), Date.now(), APP)
  return { tenantId, applicationId, user: u }
}

