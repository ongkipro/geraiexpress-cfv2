// TASK-906 (DEC-411): a button or page of the gerai workspace that failed is counted, without input, and Super Admin reads it.
import { env, exports } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ROUTES } from "../../src/api/registry"
import { failureOf, KEEP_DAYS, pruneFailures, recordFailure, reported } from "../../src/monitoring/action-failures"
import { DEMO_TENANT_ID } from "../../src/demo/constants"
import { resetMock } from "../../src/mengantar/mock"
import { actionBroken } from "../../src/telemetry/checks"
import type { AlertEnv } from "../../src/telemetry/checks"
import "../../src/index"
import { ACTIONS, actionLabel } from "../../../web-owner/src/lib/action-labels"
import { checkoutGerai, post } from "../dispatch/helpers"
import { adminSession, APP, ownerGet } from "../onboarding/helpers"

const stored = async (tenantId: string) => (await env.DB.prepare("SELECT action, kind, code, count FROM action_failures WHERE tenant_id = ? ORDER BY action, code").bind(tenantId).all()).results
const DAY = 86_400_000

beforeEach(async () => {
  resetMock()
  await env.DB.prepare("DELETE FROM action_failures").run()
})

describe("Tombol Bermasalah", () => {
  it("a refused button is counted by its route, never with the INV or what was typed; a button that worked is not", async () => {
    const t = await checkoutGerai("tombolsatu")
    await env.DB.prepare("DELETE FROM action_failures").run()
    for (let i = 0; i < 2; i++) expect((await post("/shipments/zzzzzzz/cancel", t.cookie, { reason: "Budi 081234567890" })).status).toBe(404)
    expect((await post("/settings/situs", t.cookie, { listed: false })).status).toBe(200)
    expect((await exports.default.fetch(`${APP}/api/app/shipments/zzzzzzz`, { headers: { cookie: t.cookie } })).status).toBe(404)
    await vi.waitFor(async () => expect(await stored(t.tenantId)).toEqual([{ action: "/shipments/:slug/cancel", kind: "ditolak", code: "SHIPMENT_NOT_FOUND", count: 2 }]))

    const admin = await adminSession()
    const r = await ownerGet("/pengawasan/tombol?hari=1", admin)
    const { items } = ((await r.json()) as { data: { items: unknown[] } }).data
    expect(items).toMatchObject([{ action: "/shipments/:slug/cancel", kind: "ditolak", count: 2, gerai: 1, top: [{ slug: "tombolsatu", count: 2 }] }])
    expect(JSON.stringify(items)).not.toMatch(/zzzzzzz|Budi|08\d{8}/)
    expect((await ownerGet("/pengawasan/tombol", t.cookie)).status).toBe(401)
  })

  it("ours is `rusak`, a silent service `layanan`, a refusal `ditolak`; reading counts only what broke", () => {
    expect(failureOf("POST", "/print", 500, "INTERNAL")).toMatchObject({ kind: "rusak" })
    expect(failureOf("POST", "/quotes", 503, "PROVIDER_UNAVAILABLE")).toMatchObject({ kind: "layanan" })
    expect(failureOf("POST", "/shift/open", 409, "SHIFT_OPEN")).toMatchObject({ kind: "ditolak" })
    expect(failureOf("GET", "/shipments", 500, "INTERNAL")).toEqual({ action: "baca:/shipments", kind: "rusak", code: "INTERNAL" })
    for (const f of [failureOf("GET", "/shipments", 404, "X"), failureOf("POST", "/print", 200, ""), failureOf("POST", "/customer-display/state", 409, "X"), failureOf("POST", "/dev/seed-tenant", 500, "X")]) expect(f).toBeNull()
  })

  it("the browser reports only a crashed page or a foreign answer, and no data comes along", async () => {
    expect(reported({ kind: "jawaban", at: "/shipments/abc1234/dispatch?x=1" })).toEqual({ action: "/shipments/:slug/dispatch", kind: "rusak", code: "BAD_RESPONSE" })
    expect(reported({ kind: "jawaban", at: "/finance/discrepancies/resolve" })?.action).toBe("/finance/discrepancies/resolve")
    const crash = reported({ kind: "halaman", at: "/kiriman/$slug", error: 'SyntaxError: "Budi Santoso" is not valid JSON at 081234567890' })!
    expect(crash).toMatchObject({ action: "halaman:/kiriman/$slug", kind: "rusak" })
    expect(crash.code).not.toMatch(/Budi|\d{3}/)
    for (const b of [{}, { kind: "jawaban", at: "/nope" }, { kind: "halaman", at: "/kiriman/abc1234", error: "x" }, { kind: "halaman", at: "/kasir" }, { kind: "halaman", at: "<b>", error: "x" }]) expect(reported(b)).toBeNull()

    const t = await checkoutGerai("tomboldua")
    await env.DB.prepare("DELETE FROM action_failures").run()
    for (let i = 0; i < 62; i++) await post("/monitoring/failure", t.cookie, { kind: "halaman", at: "/kasir", error: "TypeError: x is not a function" })
    expect(await stored(t.tenantId)).toEqual([{ action: "halaman:/kasir", kind: "rusak", code: "TypeError: x is not a function", count: 60 }])
  })

  it("the demo gerai is never counted, and a day older than the period is removed", async () => {
    const t = await checkoutGerai("tomboltiga")
    await env.DB.prepare("DELETE FROM action_failures").run()
    const now = Date.now()
    const f = { action: "/print", kind: "rusak", code: "INTERNAL" } as const
    await recordFailure(env.DB, DEMO_TENANT_ID, f, now)
    await recordFailure(env.DB, t.tenantId, f, now - KEEP_DAYS * DAY)
    await recordFailure(env.DB, t.tenantId, f, now - (KEEP_DAYS - 1) * DAY)
    await pruneFailures(env.DB, now)
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM action_failures").first()).toEqual({ n: 1 })
  })

  it("three crashes of our own raise one alert, refusals never do", async () => {
    const t = await checkoutGerai("tombolempat")
    await env.DB.prepare("DELETE FROM action_failures").run()
    // Noon WIB, so the day cannot turn between the rows.
    const now = Math.floor(Date.now() / DAY) * DAY + 5 * 3600_000
    const check = () => actionBroken(env as unknown as AlertEnv, now, {} as never)
    for (let i = 0; i < 9; i++) await recordFailure(env.DB, t.tenantId, { action: "/quotes", kind: "ditolak", code: "X" }, now)
    for (let i = 0; i < 2; i++) await recordFailure(env.DB, t.tenantId, { action: "/print", kind: "rusak", code: "INTERNAL" }, now)
    expect(await check()).toBeNull()
    await recordFailure(env.DB, t.tenantId, { action: "/print", kind: "rusak", code: "INTERNAL" }, now)
    expect(await check()).toMatchObject({ key: "action_broken", severity: "error" })
  })

  it("every button of the workspace has a name for the operator", () => {
    const posts = ROUTES.filter((r) => r.context === "app" && r.method === "POST" && (r.auth === "app_member" || r.auth === "app_owner"))
    expect(posts.length).toBeGreaterThan(70)
    const missing = posts.map((r) => r.path).filter((p) => !p.startsWith("/dev/") && !["/customer-display/state", "/notifications/read", "/monitoring/failure"].includes(p) && !ACTIONS[p])
    expect(missing).toEqual([])
    expect(Object.keys(ACTIONS).filter((p) => !posts.some((r) => r.path === p))).toEqual([])
    expect(actionLabel("halaman:/kiriman/$slug").name).toBe("Halaman Detail Kiriman")
  })
})
