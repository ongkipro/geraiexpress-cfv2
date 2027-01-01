// TASK-906 (DEC-411): a button or page of the gerai workspace that failed is counted, without input, and Super Admin reads it.
import { env, exports } from "cloudflare:workers"
import { wibDay } from "@gx/domain/period"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ROUTES } from "../../src/api/registry"
import { countFailure, type Failure, failureOf, KEEP_DAYS, listFailures, PAGES, pruneFailures, recordFailure, reported } from "../../src/monitoring/action-failures"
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
const PRINT: Failure = { action: "/print", kind: "rusak", code: "INTERNAL" }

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

  it("a 500 is `rusak`, a silent service `layanan`, a refusal `ditolak`; reading counts only what broke", () => {
    expect(failureOf("POST", "/print", 500, "INTERNAL")).toMatchObject({ kind: "rusak" })
    expect(failureOf("POST", "/print", 500, "TENANT_MIGRATION_FAILED")).toMatchObject({ kind: "rusak" })
    expect(failureOf("POST", "/quotes", 503, "PROVIDER_UNAVAILABLE")).toMatchObject({ kind: "layanan" })
    expect(failureOf("POST", "/shift/open", 409, "SHIFT_OPEN")).toMatchObject({ kind: "ditolak" })
    expect(failureOf("GET", "/shipments", 500, "INTERNAL")).toEqual({ action: "baca:/shipments", kind: "rusak", code: "INTERNAL" })
    for (const f of [
      failureOf("GET", "/shipments", 404, "X"), failureOf("HEAD", "/shipments", 404, "X"), failureOf("POST", "/print", 200, ""), failureOf("POST", "/print", 429, "RATE_LIMITED"),
      failureOf("POST", "/customer-display/state", 409, "X"), failureOf("POST", "/dev/seed-tenant", 500, "X"),
    ]) expect(f).toBeNull()
  })

  it("counting never changes the answer: no context, a read body, an answer that is not JSON, a code that is no text", async () => {
    const t = await checkoutGerai("tomboltujuh")
    await env.DB.prepare("DELETE FROM action_failures").run()
    const waits: Promise<unknown>[] = []
    const wait = () => (p: Promise<unknown>) => void waits.push(p)
    const json = (b: unknown, status: number) => Response.json(b, { status })
    expect(() => countFailure(env, () => { throw new Error("no ExecutionContext") }, t.tenantId, "POST", "/print", json({}, 500))).not.toThrow()
    const used = json({ error: { code: "X" } }, 409)
    await used.text()
    expect(() => countFailure(env, wait, t.tenantId, "POST", "/print", used)).not.toThrow()
    const answer = json({ error: { code: 7 } }, 409)
    countFailure(env, wait, t.tenantId, "POST", "/shift/open", answer)
    expect(await answer.json()).toEqual({ error: { code: 7 } })
    countFailure(env, wait, t.tenantId, "POST", "/shift/close", new Response("<html>", { status: 502, headers: { "content-type": "text/html" } }))
    countFailure(env, wait, undefined, "POST", "/shift/close", { status: 500, code: "INTERNAL" })
    await Promise.all(waits)
    expect(await stored(t.tenantId)).toEqual([{ action: "/shift/close", kind: "layanan", code: "HTTP_502", count: 1 }, { action: "/shift/open", kind: "ditolak", code: "HTTP_409", count: 1 }])
  })

  it("the browser reports only a page of ours and the kind of error, and no data comes along", async () => {
    expect(reported({ kind: "jawaban", at: "/shipments/abc1234/dispatch?x=1" })).toEqual({ action: "/shipments/:slug/dispatch", kind: "rusak", code: "BAD_RESPONSE" })
    expect(reported({ kind: "jawaban", at: "/finance/discrepancies/resolve" })?.action).toBe("/finance/discrepancies/resolve")
    expect(reported({ kind: "halaman", at: "/kiriman/$slug", error: "TypeError" })).toEqual({ action: "halaman:/kiriman/$slug", kind: "rusak", code: "TypeError" })
    expect(reported({ kind: "halaman", at: "/tiket/", error: "Budi Santoso, Jl. Sudirman" })).toEqual({ action: "halaman:/tiket", kind: "rusak", code: "Error" })
    for (const b of [{}, { kind: "jawaban", at: "/nope" }, { kind: "halaman", at: "/kiriman/zzzzzzz", error: "TypeError" }, { kind: "halaman", at: "/Budi-Santoso", error: "TypeError" }, { kind: "halaman", at: "/kasir" }]) expect(reported(b)).toBeNull()

    const t = await checkoutGerai("tomboldua")
    await env.DB.prepare("DELETE FROM action_failures").run()
    for (let i = 0; i < 62; i++) await post("/monitoring/failure", t.cookie, { kind: "halaman", at: "/kasir", error: "TypeError" })
    expect(await stored(t.tenantId)).toEqual([{ action: "halaman:/kasir", kind: "rusak", code: "TypeError", count: 60 }])
  })

  it("knows every page of the workspace router", () => {
    const router = Object.values(import.meta.glob("../../../web-app/src/router.tsx", { query: "?raw", import: "default", eager: true }))[0] as string
    const base: Record<string, string> = { workspace: "", pengaturanLayout: "/pengaturan", tiketLayout: "/tiket" }
    const pages = [...router.matchAll(/getParentRoute: \(\) => (workspace|pengaturanLayout|tiketLayout)Route,\s*path: "([^"]+)"/g)].map((m) => `${base[m[1]!]}${m[2] === "/" ? "" : `/${m[2]!.replace(/^\//, "")}`}` || "/")
    expect(pages.length).toBeGreaterThan(30)
    expect([...PAGES].sort()).toEqual([...new Set(pages)].sort())
  })

  it("the demo gerai is never counted, and only a day older than the period is removed", async () => {
    const t = await checkoutGerai("tomboltiga")
    await env.DB.prepare("DELETE FROM action_failures").run()
    const now = Date.now()
    await recordFailure(env.DB, DEMO_TENANT_ID, PRINT, now)
    await recordFailure(env.DB, t.tenantId, PRINT, now - KEEP_DAYS * DAY)
    await recordFailure(env.DB, t.tenantId, PRINT, now - (KEEP_DAYS - 1) * DAY)
    await pruneFailures(env.DB, now)
    expect((await env.DB.prepare("SELECT last_at FROM action_failures").all()).results).toEqual([{ last_at: now - (KEEP_DAYS - 1) * DAY }])
  })

  it("the list: exact totals, the three gerai hit most, and what broke first even behind thousands of refusals", async () => {
    const ids = []
    for (const s of ["tombola", "tombolb", "tombolc", "tombold"]) ids.push((await checkoutGerai(s)).tenantId)
    await env.DB.prepare("DELETE FROM action_failures").run()
    const now = Date.now(), day = wibDay(now)
    const rows = (sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b)
    await env.DB.batch([
      ...ids.map((id, i) => rows("INSERT INTO action_failures VALUES (?, ?, '/print', 'rusak', 'INTERNAL', ?, ?)", day, id, i + 1, now - i)),
      rows("WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM x WHERE i < 700) INSERT INTO action_failures SELECT ?, ?, '/quotes', 'ditolak', 'K' || i, 50, ? FROM x", day, ids[0], now),
    ])
    const { items, more } = await listFailures(env.DB, 7, now)
    expect(items[0]).toEqual({ action: "/print", kind: "rusak", code: "INTERNAL", count: 10, gerai: 4, lastAt: now, top: ["tombold", "tombolc", "tombolb"].map((slug, i) => ({ slug, name: expect.any(String), count: 4 - i })) })
    expect([items.length, more]).toEqual([200, true])
  })

  it("three crashes of our own in a day raise the alert, also hours apart; old ones, refusals and one browser do not", async () => {
    const a = await checkoutGerai("tombolempat"), b = await checkoutGerai("tombollima")
    // Noon WIB, so the day cannot turn between the rows.
    const now = Math.floor(Date.now() / DAY) * DAY + 5 * 3600_000, HOUR = 3600_000
    const check = () => actionBroken(env as unknown as AlertEnv, now, {} as never)
    const count = async (...x: Array<[string, Failure, number]>) => { for (const [id, f, at] of x) await recordFailure(env.DB, id, f, at) }
    const clear = () => env.DB.prepare("DELETE FROM action_failures").run()
    await clear()
    await count(...Array.from({ length: 9 }, () => [a.tenantId, { action: "/quotes", kind: "ditolak", code: "X" }, now] as [string, Failure, number]))
    await count([a.tenantId, PRINT, now - 3 * HOUR], [b.tenantId, PRINT, now - 3 * HOUR])
    expect(await check()).toBeNull()
    await count([a.tenantId, { ...PRINT, action: "/quotes" }, now])
    expect(await check()).toMatchObject({ key: "action_broken", severity: "error", text: expect.stringContaining("3 kali hari ini di 2 gerai") })

    await clear()
    await count(...[3, 2, 1].map((h) => [a.tenantId, PRINT, now - h * HOUR] as [string, Failure, number]))
    expect(await check()).toBeNull()

    await clear()
    const crash: Failure = { action: "halaman:/kasir", kind: "rusak", code: "TypeError" }
    await count([a.tenantId, crash, now], [a.tenantId, crash, now], [a.tenantId, crash, now])
    expect(await check()).toBeNull()
    await count([b.tenantId, crash, now])
    expect(await check()).toMatchObject({ key: "action_broken" })
  })

  it("every button of the workspace has a name for the operator", () => {
    const posts = ROUTES.filter((r) => r.context === "app" && r.method === "POST" && (r.auth === "app_member" || r.auth === "app_owner"))
    expect(posts.length).toBeGreaterThan(70)
    const missing = posts.map((r) => r.path).filter((p) => !p.startsWith("/dev/") && !["/customer-display/state", "/notifications/read", "/monitoring/failure"].includes(p) && !ACTIONS[p])
    expect(missing).toEqual([])
    expect(Object.keys(ACTIONS).filter((p) => !posts.some((r) => r.path === p))).toEqual([])
    for (const p of PAGES) expect(actionLabel(`halaman:${p}`).name, p).not.toContain("/")
    expect(actionLabel("halaman:/kiriman/$slug").name).toBe("Halaman Detail Kiriman")
  })
})
