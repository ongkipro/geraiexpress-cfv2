// `/api/app/*` on app.geraiexpress.com (Hono). Every route is registered through `register()` with an auth level and
// a projection (spec 05 §4 gate 3). Unsafe methods require same-origin (CSRF); the tenant comes only from the session.
// The routes live in one file per group under `./app/`; the order of the `mount…` calls is the order of registration.
import { Hono, type MiddlewareHandler } from "hono"
import { sameOriginOk } from "../auth/csrf"
import { readSession } from "../auth/session"
import { turnstileDev } from "../auth/turnstile"
import { AppError, fail, fromError, ok } from "../http/envelope"
import { failureOf, recordFailure } from "../monitoring/action-failures"
import { ALLOWED_MIDDLEWARE, register, type AuthLevel } from "./registry"
import { DEMO_READ_ONLY_MESSAGE, isDemoAllowedAppPost, isDemoEmail, isDemoTenantSlug } from "../demo/constants"
import { type AppCtx, type Vars, type Route, loadMembership } from "./app/context"
import { mountAccount } from "./app/account"
import { mountApiKeys } from "./app/api-keys"
import { mountBulk } from "./app/bulk"
import { mountContacts } from "./app/contacts"
import { mountCouriers } from "./app/couriers"
import { mountCustomDomain } from "./app/custom-domain"
import { mountCustomerDisplay } from "./app/customer-display"
import { mountDashboard } from "./app/dashboard"
import { mountDev } from "./app/dev"
import { mountExceptions } from "./app/exceptions"
import { mountFinance } from "./app/finance"
import { mountGeraiStatus } from "./app/gerai-status"
import { mountMasking } from "./app/masking"
import { mountMedia } from "./app/media"
import { mountMembers } from "./app/members"
import { mountMengantarSettings } from "./app/mengantar-settings"
import { mountMonitoring } from "./app/monitoring"
import { mountOnboarding } from "./app/onboarding"
import { mountOutletImages } from "./app/outlet-images"
import { mountPickup } from "./app/pickup"
import { mountPrint } from "./app/print"
import { mountQuotes } from "./app/quotes"
import { mountReturns } from "./app/returns"
import { mountSettings } from "./app/settings"
import { mountShift } from "./app/shift"
import { mountShipmentActions } from "./app/shipment-actions"
import { mountShipmentList } from "./app/shipment-list"
import { mountSignIn } from "./app/sign-in"
import { mountTickets } from "./app/tickets"
import { mountWorkspace } from "./app/workspace"

export function guard(level: AuthLevel): MiddlewareHandler<{ Bindings: Env; Variables: Vars }> {
  return async (c, next) => {
    if (!sameOriginOk(c.req.raw)) return fail(403, "CSRF", "Permintaan ditolak. Muat ulang halaman lalu coba lagi.")
    if (level === "public") return next()
    const s = await readSession(c.env, c.req.raw, "app")
    if (!s) return fail(401, "UNAUTHENTICATED", "Sesi Anda berakhir. Silakan masuk lagi.")
    c.set("session", s.session)
    if (s.setCookie) c.set("rolledCookie", s.setCookie)
    const demoUser = isDemoEmail(s.session.user.email)
    if (level === "app_session") {
      if (demoUser && c.req.method !== "GET" && !isDemoAllowedAppPost(c.req.path)) return fail(403, "DEMO_READ_ONLY", DEMO_READ_ONLY_MESSAGE)
      return next()
    }
    const m = await loadMembership(c.env, s.session)
    if (!m) return fail(403, "NO_MEMBERSHIP", "Akun Anda belum terhubung ke gerai mana pun.")
    // A gerai still under review (or rejected and being corrected) has no workspace yet: the SPA shows /daftar/status.
    // Everything its applicant needs (status, re-submission, account, help) is `app_session`.
    if (!m.active) return fail(403, "NO_MEMBERSHIP", "Gerai Anda belum aktif.")
    if (level === "app_owner" && m.role !== "gerai_admin") return fail(403, "FORBIDDEN", "Menu ini hanya untuk pemilik gerai.")
    if (level !== "app_member" && level !== "app_owner") return fail(403, "FORBIDDEN", "Akses ditolak.")
    if ((demoUser || isDemoTenantSlug(m.tenantSlug)) && c.req.method !== "GET" && !isDemoAllowedAppPost(c.req.path)) {
      return fail(403, "DEMO_READ_ONLY", DEMO_READ_ONLY_MESSAGE)
    }
    c.set("membership", m)
    return next()
  }
}

/** Runs a route and counts it when it fails (DEC-411). The answer never waits for the count and never depends on it. */
async function counted(path: string, c: AppCtx, handler: (c: AppCtx) => Promise<Response>): Promise<Response> {
  const count = (status: number, code: string) => {
    const tenantId = c.get("membership")?.tenantId
    const f = tenantId ? failureOf(c.req.method, path, status, code) : null
    if (f) c.executionCtx.waitUntil(recordFailure(c.env.DB, tenantId!, f, Date.now()).catch((e: unknown) => console.error("ACTION_FAILURE_COUNT", e instanceof Error ? e.message : "")))
  }
  try {
    const res = await handler(c)
    if (res.status >= 400) count(res.status, ((await res.clone().json().catch(() => null)) as { error?: { code?: string } } | null)?.error?.code ?? `HTTP_${res.status}`)
    return res
  } catch (err) {
    if (err instanceof AppError) count(err.status, err.code)
    else count(500, "INTERNAL")
    throw err
  }
}

export function appApi(): Hono<{ Bindings: Env; Variables: Vars }> {
  const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath("/api/app")
  // Handlers return plain Responses (envelope helpers); carry headers the guard set on the context (rolling cookie).
  const rolling: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
    await next()
    const rolled = c.get("rolledCookie")
    if (rolled && c.res) {
      const res = new Response(c.res.body, c.res)
      if (!res.headers.has("set-cookie")) res.headers.append("set-cookie", rolled)
      c.res = res
    }
  }
  ALLOWED_MIDDLEWARE.add(rolling)
  app.use(rolling)
  app.onError((err) => {
    if (!(err instanceof AppError)) console.error("APP_API_ERROR", err instanceof Error ? err.message : String(err))
    return fromError(err)
  })
  app.notFound(() => fail(404, "NOT_FOUND", "Alamat tidak ditemukan."))
  const r: Route = (method, path, auth, projection, handler) =>
    register(app, { context: "app", method, path, auth, projection }, guard, (c) => counted(path, c as AppCtx, handler))

  // Public auth page config (spec 05 §1): the Turnstile site key the browser renders; null = local test keys (no widget).
  r("GET", "/auth/config", "public", "none", async (c) => ok({ turnstileSiteKey: turnstileDev(c.env) ? null : c.env.TURNSTILE_SITE_KEY || null }))

  mountSignIn(r)
  mountOnboarding(r)
  mountWorkspace(r)
  mountQuotes(r)
  mountShift(r)
  mountExceptions(r)
  mountTickets(r)
  mountReturns(r)
  mountPickup(r)
  mountFinance(r)
  mountShipmentList(r)
  mountDashboard(r)
  mountBulk(r)
  mountCustomDomain(r)
  mountApiKeys(r)
  mountAccount(r)
  mountSettings(r)
  mountMembers(r)
  mountGeraiStatus(r)
  mountPrint(r)
  mountMasking(r)
  mountShipmentActions(r)
  mountContacts(r)
  mountMedia(r)
  mountCustomerDisplay(r)
  mountOutletImages(r)
  mountCouriers(r)
  mountMengantarSettings(r)
  mountMonitoring(r)
  mountDev(r)

  return app
}
