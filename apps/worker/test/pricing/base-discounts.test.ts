// TASK-739: Mengantar's public base discount per service — read over fixed routes, stored as min/max, a change is
// flagged (previous value + time) and alerted once; the console shows it per courier and nothing else is written.
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { mockFlat, mockPublicBps, resetMock } from "../../src/mengantar/mock"
import { baseBpsOf, readBaseDiscounts, refreshBaseDiscounts } from "../../src/pricing/base-discounts"
import { adminSession, ownerGet, ownerPost } from "../onboarding/helpers"

beforeEach(async () => {
  resetMock()
  await env.DB.prepare("DELETE FROM mengantar_base_discounts").run()
})

describe("Mengantar base discount monitor", () => {
  it("maps public keys to service codes and reads cargo services from the cargo fields", () => {
    const m = baseBpsOf(
      {
        SAP: { price: 9000, discount: 0, discountPercent: 0 },
        JT: { price: 11000, discount: 2200, discountPercent: 20, discountExtra: 550, discountExtraPercent: 5 },
        JNECargo: { price: 45000, discount: 9000, discountPercent: 20, cargoPrice: 45000, cargoDiscount: 2250, cargoDiscountPercent: 5 },
        JTEco: { unsupported: true, price: 0, discountPercent: 10 },
      },
      new Set(["JNECargo"]),
    )
    expect(m.get("Sap")).toEqual({ bps: 0, label: "0" })
    expect(m.get("JT")).toEqual({ bps: 2500, label: "20+5" })
    expect(m.get("JNECargo")).toEqual({ bps: 500, label: "5" })
    expect(m.has("JTEco")).toBe(false)
  })

  it("stores the range over routes, flags a change once with the previous value, and changes no gerai rule", async () => {
    const rulesBefore = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(assigned_bps), 0) AS s FROM tenant_discount_rules").first()
    const t0 = Date.now()
    const first = await refreshBaseDiscounts(env, t0)
    expect(first.routes).toBe(4)
    expect(first.changed).toEqual([])
    const jne = (await readBaseDiscounts(env.DB)).find((b) => b.serviceCode === "JNE")!
    expect(jne).toMatchObject({ minBps: 2000, maxBps: 2000, changedAt: null })
    // SiCepat drops to 0 % at Mengantar.
    mockPublicBps.set("SiCepat", 0)
    const second = await refreshBaseDiscounts(env, t0 + 1000)
    expect(second.changed).toEqual(["SiCepat 20% → 0%"])
    const sc = (await readBaseDiscounts(env.DB)).find((b) => b.serviceCode === "SiCepat")!
    expect(sc).toMatchObject({ minBps: 0, maxBps: 0, prevMinBps: 2000, prevMaxBps: 2000, changedAt: t0 + 1000 })
    // The same value again is not a new change.
    expect((await refreshBaseDiscounts(env, t0 + 2000)).changed).toEqual([])
    expect((await readBaseDiscounts(env.DB)).find((b) => b.serviceCode === "SiCepat")!.changedAt).toBe(t0 + 1000)
    expect(await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(assigned_bps), 0) AS s FROM tenant_discount_rules").first()).toEqual(rulesBefore)
  })

  it("a flat rate is no discount: the percentage comes from the route without one (DEC-379)", async () => {
    for (const k of ["SAP", "JNE"]) mockFlat.set(k, 100)
    await refreshBaseDiscounts(env, 1000)
    const base = await readBaseDiscounts(env.DB)
    expect(base.find((b) => b.serviceCode === "Sap")).toMatchObject({ minBps: 2000, maxBps: 2000, label: "20" })
    expect(base.find((b) => b.serviceCode === "JNE")).toMatchObject({ minBps: 2000, maxBps: 2000 })
  })

  it("a route that fails is skipped; all failing writes nothing", async () => {
    const down: typeof fetch = async () => new Response("<html>502</html>", { status: 502 })
    expect(await refreshBaseDiscounts(env, Date.now(), down)).toEqual({ routes: 0, services: 0, changed: [] })
    expect(await readBaseDiscounts(env.DB)).toEqual([])
  })

  it("the unkeyed estimate read never follows a redirect: it asks with redirect manual and a 3xx is a failed route", async () => {
    const asked: Array<RequestInit["redirect"]> = []
    const moved: typeof fetch = async (_input, init) => {
      asked.push(init?.redirect)
      return new Response(null, { status: 302, headers: { location: "https://elsewhere.example/" } })
    }
    expect(await refreshBaseDiscounts(env, Date.now(), moved)).toEqual({ routes: 0, services: 0, changed: [] })
    expect(asked.length).toBeGreaterThan(0)
    expect(new Set(asked)).toEqual(new Set(["manual"]))
  })

  it("a run that misses one route stores nothing (a route-dependent range never narrows into a false change)", async () => {
    await refreshBaseDiscounts(env, 1000)
    const before = await readBaseDiscounts(env.DB)
    let n = 0
    const flaky: typeof fetch = async (input, init) => (n++ < 2 ? (await import("../../src/mengantar/mock")).mockFetch(input, init) : new Response("<html>502</html>", { status: 502 }))
    mockPublicBps.set("JNE", 0)
    expect(await refreshBaseDiscounts(env, 2000, flaky)).toEqual({ routes: 1, services: 0, changed: [] })
    expect(await readBaseDiscounts(env.DB)).toEqual(before)
  })

  it("console: Kebijakan lists the base per service of each courier; Cek Sekarang reads now and is audited", async () => {
    const admin = await adminSession()
    const before = (await (await ownerGet("/tarif/kebijakan", admin)).json()) as { data: { baseObservedAt: number | null } }
    expect(before.data.baseObservedAt).toBeNull()
    const r = await ownerPost("/tarif/kebijakan/dasar-mengantar", admin, {})
    expect(r.status).toBe(200)
    const after = (await (await ownerGet("/tarif/kebijakan", admin)).json()) as { data: { baseObservedAt: number; couriers: Array<{ courierCode: string; base: Array<{ serviceCode: string; minBps?: number }> }> } }
    expect(after.data.baseObservedAt).toBeGreaterThan(0)
    const jt = after.data.couriers.find((c) => c.courierCode === "JT")!
    expect(jt.base.map((b) => b.serviceCode)).toEqual(expect.arrayContaining(["JT"]))
    expect(jt.base.find((b) => b.serviceCode === "JT")!.minBps).toBe(2000)
    expect(await env.DB.prepare("SELECT reason FROM audit_logs WHERE action = 'pricing.base_discount_check' ORDER BY at DESC LIMIT 1").first("reason")).toBe("Cek diskon dasar Mengantar")
  })
})
