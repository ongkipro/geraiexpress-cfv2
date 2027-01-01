// TASK-207 discount rules (PR-11, spec 02 §2.1, DEC-205/226/230/233).
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { mockDiscountBps, mockDiscountExtraBps, mockFaults, mockFlat, mockUnsupported, resetMock } from "../../src/mengantar/mock"
import { announceMismatches, applyScheduleBands, discountCause, observedBpsOf, recordObservations, REQUEST_LIST_LIMIT, runDiscountVerifier, updatePartnerSchedule, updatePlatformPolicy, updateRule } from "../../src/pricing/rules"
import { isFlatRate } from "../../src/pricing/quote/engine"
import { DISCOUNT_CAUSES, REQUESTABLE_CAUSES, WORK_CAUSES } from "../../src/pricing/rules/causes"
import * as consoleLib from "../../../web-owner/src/lib/discount"
import { adminSession, appUser, ownerGet, ownerPost, submit } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Rule = { service_code: string; courier_code: string; service_class: string; assigned_bps: number; verification_state: string; observed_bps: number | null; requested_at: number; next_check_at: number | null; check_step: number; band: { minBps: number; maxBps: number } }
const rules = async (admin: string, tenantId: string) => ((await (await ownerGet(`/tarif/gerai/${tenantId}`, admin)).json()) as { data: { items: Rule[] } }).data.items
/** One service's observation, as a quote records it; returns the rule's state. */
const observe = async (o: { tenantId: string; serviceCode: string; observedBps: number | null; now: number; scheduled: boolean }) =>
  (await recordObservations(env, { tenantId: o.tenantId, observed: [{ serviceCode: o.serviceCode, bps: o.observedBps }], now: o.now, scheduled: o.scheduled })).get(o.serviceCode)
const ruleOf = async (tenantId: string, service: string) => env.DB.prepare("SELECT * FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = ?").bind(tenantId, service).first<Rule>()

async function approved(slug: string) {
  const s = await submit(slug, `${slug}.seller@contoh.test`)
  const admin = await adminSession()
  const r = await ownerPost(`/gerai/applications/${s.applicationId}/approve`, admin, { reason: "data lengkap dan valid" })
  expect(r.status).toBe(200)
  return { ...s, admin }
}

/** As if an admin had asked Mengantar for the partner target: rules set by hand are compared, not followed (DEC-379). */
const askTarget = (tenantId: string) =>
  env.DB.prepare(
    `UPDATE tenant_discount_rules SET updated_by = 'admin', assigned_bps = CASE service_code WHEN 'pos' THEN 1000 ELSE 2500 END, verification_state = 'belum_diterapkan',
       verified_at = NULL, applied_at = NULL, check_step = 0, next_check_at = requested_at + 900000 WHERE tenant_id = ?`,
  ).bind(tenantId).run()

describe("seeding on approval & immediate Mengantar sync (DEC-233, DEC-258)", () => {
  it("a new gerai follows its Mengantar account at once, regular and cargo, with nothing to ask for (DEC-379)", async () => {
    // The offline mock answers 20 % for every service; the seeded start (20 %, pos 10 %) only stands until then.
    const g = await approved("tarifsatu")
    const items = await rules(g.admin, g.tenantId)
    const active = (await env.DB.prepare("SELECT COUNT(*) AS n FROM courier_service_catalog WHERE is_active = 1").first<{ n: number }>())!.n
    expect(items).toHaveLength(active)
    const bySvc = new Map(items.map((r) => [r.service_code, r]))
    expect(bySvc.get("JNE")).toMatchObject({ assigned_bps: 2000, observed_bps: 2000, verification_state: "sesuai" })
    expect(bySvc.get("pos")).toMatchObject({ assigned_bps: 2000, observed_bps: 2000, verification_state: "sesuai" })
    expect(bySvc.get("JNECargo")).toMatchObject({ assigned_bps: 2000, observed_bps: 2000, verification_state: "sesuai" })
    expect(items.map((r) => r.service_code)).not.toContain("ninja")
  })

  it("flips all services immediately to `sesuai` on approval when Mengantar already locked partner sub-seller defaults (25% reg, 10% pos, 15% cargo)", async () => {
    for (const k of ["JNE", "SiCepat", "SAP", "iDexpress", "JT", "JTEco", "lion", "anteraja", "spx"]) mockDiscountBps.set(k, 2500)
    mockDiscountBps.set("pos", 1000)
    for (const k of ["JNECargo", "SiCepatCargo", "SapCargo", "iDexpressCargo"]) mockDiscountBps.set(k, 1500)
    const g = await approved("tariflock")
    const items = await rules(g.admin, g.tenantId)
    expect(items.every((r) => r.verification_state === "sesuai")).toBe(true)
    const bySvc = new Map(items.map((r) => [r.service_code, r]))
    expect(bySvc.get("JNE")).toMatchObject({ assigned_bps: 2500, observed_bps: 2500, verification_state: "sesuai" })
    expect(bySvc.get("pos")).toMatchObject({ assigned_bps: 1000, observed_bps: 1000, verification_state: "sesuai" })
    expect(bySvc.get("JNECargo")).toMatchObject({ assigned_bps: 1500, observed_bps: 1500, verification_state: "sesuai" })
    // Verified rules move directly to daily drift cadence (~24h) instead of hitting Mengantar at +15/+60/+120 min.
    expect((bySvc.get("JNE")!.next_check_at ?? 0) - bySvc.get("JNE")!.requested_at).toBeGreaterThanOrEqual(23 * 3600_000)
    // The account changes later: the rule goes along, up or down, and one audit row by the system says so.
    const audits = async () => (await env.DB.prepare("SELECT actor_type, metadata_json FROM audit_logs WHERE action = 'pricing.sync_from_mengantar' AND tenant_id = ?").bind(g.tenantId).all<{ actor_type: string; metadata_json: string }>()).results
    expect(await audits()).toEqual([])
    expect(await observe({ tenantId: g.tenantId, serviceCode: "JNE", observedBps: 3000, now: Date.now(), scheduled: false })).toBe("sesuai")
    expect(await observe({ tenantId: g.tenantId, serviceCode: "JNE", observedBps: 3000, now: Date.now(), scheduled: false })).toBe("sesuai")
    expect(await ruleOf(g.tenantId, "JNE")).toMatchObject({ assigned_bps: 3000, observed_bps: 3000, verification_state: "sesuai" })
    const [row, ...more] = await audits()
    expect(more).toEqual([])
    expect(row!.actor_type).toBe("system")
    expect(JSON.parse(row!.metadata_json)).toEqual({ synced: 1, changes: [{ serviceCode: "JNE", fromBps: 2500, toBps: 3000 }] })
    // No answer changes nothing.
    expect(await observe({ tenantId: g.tenantId, serviceCode: "JNE", observedBps: null, now: Date.now(), scheduled: false })).toBe("sesuai")
    expect(await ruleOf(g.tenantId, "JNE")).toMatchObject({ assigned_bps: 3000 })
  })

  it("starts at 20 % (Pos 10 %) while Mengantar has not answered, asks up to 25 % by hand, and takes a special account at 30 % as it is (DEC-379)", async () => {
    mockFaults.estimate = "error"
    const g = await approved("tarifawal")
    delete mockFaults.estimate
    expect(await ruleOf(g.tenantId, "JNE")).toMatchObject({ assigned_bps: 2000, observed_bps: null })
    expect(await ruleOf(g.tenantId, "pos")).toMatchObject({ assigned_bps: 1000 })
    expect((await rules(g.admin, g.tenantId)).find((r) => r.service_code === "JNE")!.band).toEqual({ defaultBps: 2000, minBps: 2000, maxBps: 2500 })
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/lion`, g.admin, { assignedBps: 2500, reason: "minta naik ke 25" })).status).toBe(200)
    for (const s of ["JNE", "lion"]) await observe({ tenantId: g.tenantId, serviceCode: s, observedBps: 3000, now: Date.now(), scheduled: false })
    expect(await ruleOf(g.tenantId, "JNE")).toMatchObject({ assigned_bps: 3000, verification_state: "sesuai" })
    expect(await ruleOf(g.tenantId, "lion")).toMatchObject({ assigned_bps: 2500, observed_bps: 3000 })
  })

  it("a rule set by hand is never overwritten: Cargo at 30% against an asked 25% becomes Selisih", async () => {
    mockDiscountBps.set("JNECargo", 3000)
    const g = await approved("tarifkargoleak")
    await askTarget(g.tenantId)
    await runDiscountVerifier(env, (await ruleOf(g.tenantId, "JNECargo"))!.requested_at + 15 * 60_000)
    const cargo = await ruleOf(g.tenantId, "JNECargo")
    expect(cargo).toMatchObject({ assigned_bps: 2500, observed_bps: 3000, verification_state: "belum_diterapkan" })
    await runDiscountVerifier(env, cargo!.requested_at + 120 * 60_000)
    expect((await ruleOf(g.tenantId, "JNECargo"))!.verification_state).toBe("selisih")
  })

  it("advances updated_at strictly on Cargo auto-adoption (optimistic lock) and still auto-adopts never-verified Cargo after delayed onboarding (>2×SLA)", async () => {
    // Simulate a gerai whose Cargo rule escalated to `selisih` without ever being verified (`verified_at IS NULL`,
    // e.g. delayed onboarding retry > 120 min or temporary route gap).
    const g = await approved("tarifkargodelay")
    const beforeAt = 1_700_000_000_000
    await env.DB.prepare(
      "UPDATE tenant_discount_rules SET assigned_bps = 2500, observed_bps = NULL, observed_at = NULL, verified_at = NULL, verification_state = 'selisih', updated_by = 'system', updated_at = ? WHERE tenant_id = ? AND service_code = 'JNECargo'",
    )
      .bind(beforeAt, g.tenantId)
      .run()
    // Even with `now === beforeAt` (same-ms approval/verify), updated_at MUST strictly advance to invalidate stale optimistic locks.
    expect(await observe({ tenantId: g.tenantId, serviceCode: "JNECargo", observedBps: 1500, now: beforeAt, scheduled: false })).toBe("sesuai")
    const after = await env.DB.prepare("SELECT assigned_bps, observed_bps, verification_state, updated_at, verified_at FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = 'JNECargo'")
      .bind(g.tenantId)
      .first<{ assigned_bps: number; observed_bps: number; verification_state: string; updated_at: number; verified_at: number | null }>()
    expect(after).toMatchObject({ assigned_bps: 1500, observed_bps: 1500, verification_state: "sesuai" })
    expect(after!.updated_at).toBeGreaterThan(beforeAt)
    expect(after!.verified_at).toBe(beforeAt)
  })
})

describe("editing rules (TOTP + reason + audit, band per courier)", () => {
  it("rejects below 20% and above the locked 25% ceiling; a change resets to Belum diterapkan with an audit row", async () => {
    const g = await approved("tarifdua")
    const edit = (bps: unknown, reason = "permintaan pemilik") => ownerPost(`/tarif/gerai/${g.tenantId}/JNE`, g.admin, { assignedBps: bps, reason })
    expect((await edit(1999)).status).toBe(422)
    const over = await edit(2501)
    expect(over.status).toBe(422)
    expect(((await over.json()) as { error: { message: string } }).error.message).toBe("Diskon harus antara 20% dan 25%.")
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/pos`, g.admin, { assignedBps: 1001, reason: "coba naik pos" })).status).toBe(422)
    expect((await edit(2200, "")).status).toBe(422) // reason required
    await env.DB.prepare("UPDATE tenant_discount_rules SET verification_state = 'sesuai', verified_at = 1 WHERE tenant_id = ? AND service_code = 'JNE'").bind(g.tenantId).run()
    expect((await edit(2200)).status).toBe(200)
    const r = await ruleOf(g.tenantId, "JNE")
    expect(r).toMatchObject({ assigned_bps: 2200, verification_state: "belum_diterapkan", check_step: 0 })
    const audit = await env.DB.prepare("SELECT reason, metadata_json FROM audit_logs WHERE action = 'pricing.rule_update' AND tenant_id = ?").bind(g.tenantId).first<{ reason: string; metadata_json: string }>()
    expect(audit!.reason).toBe("permintaan pemilik")
    expect(JSON.parse(audit!.metadata_json)).toEqual({ from: { assignedBps: 2000 }, to: { assignedBps: 2200 } })
  })

  it("changing a courier's band needs no code change; two couriers with different bands", async () => {
    const g = await approved("tarifband")
    const pol = await ownerPost("/tarif/kebijakan/kurir/JT", g.admin, { band: { defaultBps: 2200, minBps: 2200, maxBps: 3500 }, reason: "kesepakatan baru JT" })
    expect(pol.status).toBe(200)
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/JT`, g.admin, { assignedBps: 3400, reason: "naik ke 34 persen" })).status).toBe(200)
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/JNE`, g.admin, { assignedBps: 3400, reason: "naik ke 34 persen" })).status).toBe(422)
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/JT`, g.admin, { assignedBps: 2100, reason: "turun ke 21 persen" })).status).toBe(422)
    const items = await rules(g.admin, g.tenantId)
    expect(items.find((r) => r.service_code === "JT")!.band).toMatchObject({ minBps: 2200, maxBps: 3500 })
    expect(items.find((r) => r.service_code === "JNE")!.band).toMatchObject({ minBps: 2000, maxBps: 2500 })
    // A new gerai approved after the band change starts at the courier default until Mengantar answers.
    mockFaults.estimate = "error"
    const g2 = await approved("tarifband2")
    delete mockFaults.estimate
    expect((await ruleOf(g2.tenantId, "JT"))!.assigned_bps).toBe(2200)
    expect((await ownerPost("/tarif/kebijakan/kurir/JT", g.admin, { band: { defaultBps: 1000, minBps: 2000, maxBps: 3000 }, reason: "band tidak valid" })).status).toBe(422)
    // A band that is not a whole percent is written the Indonesian way (comma decimal).
    expect((await ownerPost("/tarif/kebijakan/kurir/JT", g.admin, { band: { defaultBps: 2250, minBps: 2250, maxBps: 3550 }, reason: "band setengah persen" })).status).toBe(200)
    const half = await ownerPost(`/tarif/gerai/${g.tenantId}/JT`, g.admin, { assignedBps: 3600, reason: "di atas band" })
    expect(((await half.json()) as { error: { message: string; field_errors: Record<string, string> } }).error).toMatchObject({ message: "Diskon harus antara 22,5% dan 35,5%.", field_errors: { assignedBps: "Isi 22,5–35,5%." } })
  })
})

describe("verification (fake clock)", () => {
  it("+15/+60/+120 min: Belum diterapkan → Sesuai when Mengantar applied it; → Selisih + alert after 2 × SLA when not", { timeout: 40_000 }, async () => {
    const g = await approved("tarifcek")
    await askTarget(g.tenantId)
    const t0 = (await ruleOf(g.tenantId, "JNE"))!.requested_at
    // Mengantar applies 25 % on JNE regular, and keeps 15 % on JT (not applied).
    mockDiscountBps.set("JNE", 2500)
    mockDiscountBps.set("JT", 1500)
    await runDiscountVerifier(env, t0 + 15 * 60_000)
    expect((await ruleOf(g.tenantId, "JNE"))!.verification_state).toBe("sesuai")
    expect((await ruleOf(g.tenantId, "JT"))).toMatchObject({ verification_state: "belum_diterapkan", observed_bps: 1500 })
    await runDiscountVerifier(env, t0 + 60 * 60_000)
    expect((await ruleOf(g.tenantId, "JT"))!.verification_state).toBe("belum_diterapkan")
    await runDiscountVerifier(env, t0 + 120 * 60_000)
    const jt = await ruleOf(g.tenantId, "JT")
    expect(jt!.verification_state).toBe("selisih")
    // Next check is daily after the +120 min one.
    expect(jt!.next_check_at).toBe(t0 + 120 * 60_000 + 24 * 3600_000)
    expect(await env.DB.prepare("SELECT 1 FROM alert_state WHERE alert_key = 'discount_selisih'").first()).not.toBeNull()
  })

  it("a verified rule drifting to 1000 → Selisih; back within 1 bp → Sesuai; 2500 vs 2499 → Sesuai", async () => {
    const g = await approved("tarifgeser")
    await askTarget(g.tenantId)
    const now = Date.now()
    expect(await observe({ tenantId: g.tenantId, serviceCode: "SiCepat", observedBps: 2499, now, scheduled: false })).toBe("sesuai")
    expect(await observe({ tenantId: g.tenantId, serviceCode: "SiCepat", observedBps: 1000, now, scheduled: false })).toBe("selisih")
    expect(await observe({ tenantId: g.tenantId, serviceCode: "SiCepat", observedBps: 2501, now, scheduled: false })).toBe("sesuai")
  })

  it("an estimate's observations cost two reads and one batch, whatever the number of services; a rule edited meanwhile keeps its state", async () => {
    const g = await approved("tarifhemat")
    const services = (await rules(g.admin, g.tenantId)).map((r) => r.service_code)
    expect(services.length).toBeGreaterThan(10)
    let reads = 0
    let batches = 0
    const db = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === "prepare") return (q: string) => (q.startsWith("SELECT") && reads++, target.prepare(q))
        if (prop === "batch")
          return async (stmts: D1PreparedStatement[]) => {
            batches++
            // An admin edit lands between the read and the write.
            await target.prepare("UPDATE tenant_discount_rules SET updated_at = updated_at + 1 WHERE tenant_id = ? AND service_code = 'JNE'").bind(g.tenantId).run()
            return target.batch(stmts)
          }
        const v = Reflect.get(target, prop)
        return typeof v === "function" ? v.bind(target) : v
      },
    })
    const now = Date.now()
    await env.DB.prepare("UPDATE tenant_discount_rules SET verification_state = 'belum_diterapkan', assigned_bps = 2500, observed_bps = 2000, updated_by = 'admin' WHERE tenant_id = ?").bind(g.tenantId).run()
    const states = await recordObservations({ ...env, DB: db }, { tenantId: g.tenantId, observed: [...services, "tidak-ada"].map((serviceCode) => ({ serviceCode, bps: 2500 })), now, scheduled: false })
    expect({ reads, batches }).toEqual({ reads: 2, batches: 1 })
    expect(states.size).toBe(services.length)
    expect(states.get("JNE")).toBe("belum_diterapkan")
    expect(await ruleOf(g.tenantId, "JNE")).toMatchObject({ verification_state: "belum_diterapkan", observed_bps: 2000 })
    for (const s of services.filter((x) => x !== "JNE")) expect(await ruleOf(g.tenantId, s), s).toMatchObject({ verification_state: "sesuai", observed_bps: 2500 })
  })

  it("a cargo fixture whose regular and cargo discounts differ verifies strictly against an admin-edited cargo value", async () => {
    expect(observedBpsOf("cargo", { price: 60000, discount: 0, discountPercent: 0, cargoPrice: 60000, cargoDiscount: 15000 })).toBe(2500)
    expect(observedBpsOf("regular", { price: 60000, discount: 0, discountPercent: 0, cargoPrice: 60000, cargoDiscount: 15000 })).toBe(0)
    const g = await approved("tarifkargo")
    // Manual admin edit (`updated_by !== 'system'`) disables system auto-adoption: 1500 does not overwrite 2500.
    await ownerPost(`/tarif/gerai/${g.tenantId}/JNECargo`, g.admin, { assignedBps: 2500, reason: "kargo 25" })
    mockDiscountBps.set("JNECargo", 1500)
    const r = await ruleOf(g.tenantId, "JNECargo")
    await runDiscountVerifier(env, r!.requested_at + 15 * 60_000)
    expect((await ruleOf(g.tenantId, "JNECargo"))).toMatchObject({ assigned_bps: 2500, observed_bps: 1500, verification_state: "belum_diterapkan" })
    mockDiscountBps.set("JNECargo", 2500)
    await runDiscountVerifier(env, r!.requested_at + 60 * 60_000)
    expect((await ruleOf(g.tenantId, "JNECargo"))).toMatchObject({ verification_state: "sesuai", observed_bps: 2500 })
  })
})

describe("request list and exposure", () => {
  it("lists unapplied rules, exports CSV without formulas, and marks them requested", async () => {
    const g = await approved("tarifminta")
    const open = async () => ((await (await ownerGet("/tarif/permintaan", g.admin)).json()) as { data: { items: Array<{ tenant_id: string }> } }).data.items.some((x) => x.tenant_id === g.tenantId)
    expect(await open()).toBe(false)
    await askTarget(g.tenantId)
    const list = ((await (await ownerGet("/tarif/permintaan", g.admin)).json()) as { data: { items: Array<{ tenant_id: string; service_code: string }> } }).data.items
    expect(list.some((x) => x.tenant_id === g.tenantId)).toBe(true)
    const csv = await (await ownerGet("/tarif/permintaan.csv", g.admin)).text()
    expect(csv.split("\r\n")[0]).toBe("gerai,alamat_gerai,kode_layanan,layanan,diskon_diminta_persen,diskon_teramati_persen,status,diminta_pada,seller_id,penyebab,dibaca_pada,dikirim_pada")
    expect(csv).toContain('"25.00"')
    expect(csv).toContain('"Lebih rendah"')
    const mark = await ownerPost("/tarif/permintaan/tandai", g.admin, { keys: [{ tenantId: g.tenantId, serviceCode: "JNE" }], reason: "dikirim ke tim Mengantar" })
    expect(((await mark.json()) as { data: { marked: number } }).data.marked).toBe(1)
  })

  it("no customer or cashier DTO carries discount fields; the owner sees assigned % read-only", async () => {
    const g = await approved("tarifdto")
    const owner = await appGet("/settings/couriers", g.user.cookie)
    const body = (await owner.json()) as { data: { items: Array<{ services: Array<{ discount: unknown }> }> } }
    expect(body.data.items[0]!.services[0]!.discount).toMatchObject({ assignedBps: 2000 })
    // Cashier: no route that returns rules.
    const k = await appUser("kasir.tarif@contoh.test")
    await env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(g.tenantId, k.id, Date.now()).run()
    expect((await appGet("/settings/couriers", k.cookie)).status).toBe(403)
    // Public/tenant host: nothing.
    const site = await exports.default.fetch(`http://tarifdto.geraimitra.localhost:8787/`)
    expect(await site.text()).not.toMatch(/assigned_bps|diskon/i)
  })
})

describe("sync actual Mengantar discounts per expedition (BYOK / varied discounts)", () => {
  it("pulls varied per-courier regular & cargo discounts from Mengantar, adopts them as sesuai, audits, and exposes them in GET /gerai/:slug", async () => {
    const g = await approved("tariftarik")
    mockDiscountBps.set("JNE", 2800)
    mockDiscountBps.set("JT", 1500)
    mockDiscountBps.set("SiCepat", 3200)
    mockDiscountBps.set("JNECargo", 2700)

    const res = await ownerPost(`/tarif/gerai/${g.tenantId}/tarik-mengantar`, g.admin, { reason: "sinkron diskon akun BYOK" })
    expect(res.status).toBe(200)
    const out = (await res.json()) as { data: { synced: number; skipped: number; changes: Array<{ serviceCode: string; fromBps: number; toBps: number }> } }
    expect(out.data.synced).toBeGreaterThanOrEqual(4)
    expect(out.data.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ serviceCode: "JNE", toBps: 2800 }),
        expect.objectContaining({ serviceCode: "JT", toBps: 1500 }),
        expect.objectContaining({ serviceCode: "SiCepat", toBps: 3200 }),
        expect.objectContaining({ serviceCode: "JNECargo", toBps: 2700 }),
      ]),
    )
    expect(await ruleOf(g.tenantId, "JNE")).toMatchObject({ assigned_bps: 2800, observed_bps: 2800, verification_state: "sesuai" })
    expect(await ruleOf(g.tenantId, "JT")).toMatchObject({ assigned_bps: 1500, observed_bps: 1500, verification_state: "sesuai" })
    expect(await ruleOf(g.tenantId, "SiCepat")).toMatchObject({ assigned_bps: 3200, observed_bps: 3200, verification_state: "sesuai" })
    expect(await ruleOf(g.tenantId, "JNECargo")).toMatchObject({ assigned_bps: 2700, observed_bps: 2700, verification_state: "sesuai" })

    const audit = await env.DB.prepare("SELECT action, reason FROM audit_logs WHERE action = 'pricing.sync_from_mengantar' AND tenant_id = ?").bind(g.tenantId).first<{ action: string; reason: string }>()
    expect(audit).toEqual({ action: "pricing.sync_from_mengantar", reason: "sinkron diskon akun BYOK" })

    const detail = (await (await ownerGet(`/gerai/tariftarik`, g.admin)).json()) as {
      data: { discounts: { summary: { sesuai: number; selisih: number }; items: Array<{ service_code: string; assigned_bps: number; observed_bps: number | null }> } }
    }
    expect(detail.data.discounts.summary.selisih).toBe(0)
    expect(detail.data.discounts.items.find((x) => x.service_code === "SiCepat")).toMatchObject({ assigned_bps: 3200, observed_bps: 3200 })

    // DEC-255 (TASK-708): a later manual edit on an adopted out-of-band rule is still bounded by the platform/courier band.
    const manualOob = await ownerPost(`/tarif/gerai/${g.tenantId}/JT`, g.admin, { assignedBps: 1600, reason: "coba ubah manual di luar batas" })
    expect(manualOob.status).toBe(422)
    expect(((await manualOob.json()) as { error: { code: string } }).error.code).toBe("DISCOUNT_OUT_OF_BAND")
    const manualInBand = await ownerPost(`/tarif/gerai/${g.tenantId}/JT`, g.admin, { assignedBps: 2500, reason: "ubah manual dalam batas" })
    expect(manualInBand.status).toBe(200)
  })

  it("preserves exact per-expedition Mengantar discount bps without ±1 bp rounding drift while never masking real discrepancies", () => {
    // Rp 7.500 * 12.5% = 937.5 -> Mengantar rounds discount to Rp 938; naive floor(938*10000/7500) = 1250, Rp 939 would be 1252.
    expect(
      observedBpsOf("regular", {
        price: 7500,
        discount: 938,
        discountPercent: 12.5,
        discountExtra: null,
        discountExtraPercent: null,
        cargoPrice: null,
        cargoDiscount: null,
        cargoDiscountPercent: null,
        cargoDiscountExtra: null,
        cargoDiscountExtraPercent: null,
      }),
    ).toBe(1250)
    // Rp 9.000 * 17.5% = 1575; Rp 11.500 * 22.5% = 2587.5 -> rounded to 2588 (naive floor = 2250, 2587 = 2249 -> snaps cleanly to 2250).
    expect(
      observedBpsOf("regular", {
        price: 11500,
        discount: 2587,
        discountPercent: 22.5,
        discountExtra: null,
        discountExtraPercent: null,
        cargoPrice: null,
        cargoDiscount: null,
        cargoDiscountPercent: null,
        cargoDiscountExtra: null,
        cargoDiscountExtraPercent: null,
      }),
    ).toBe(2250)
    // Base + extra promo snaps cleanly when Rupiah total matches within ±1 Rp.
    expect(
      observedBpsOf("cargo", {
        price: null,
        discount: null,
        discountPercent: null,
        discountExtra: null,
        discountExtraPercent: null,
        cargoPrice: 43_000,
        cargoDiscount: 9_675,
        cargoDiscountPercent: 22.5,
        cargoDiscountExtra: 2_150,
        cargoDiscountExtraPercent: 5,
      }),
    ).toBe(2750)
    // Real discrepancy (> 1 Rp difference between declared percent and Rupiah discount) is NEVER masked.
    expect(
      observedBpsOf("regular", {
        price: 10_000,
        discount: 2500,
        discountPercent: 20,
        discountExtra: null,
        discountExtraPercent: null,
        cargoPrice: null,
        cargoDiscount: null,
        cargoDiscountPercent: null,
        cargoDiscountExtra: null,
        cargoDiscountExtraPercent: null,
      }),
    ).toBe(2500)
    // Invalid Rupiah discount (< 0 or > price) is rejected (null), never snapped to 0 or 10000 bps.
    expect(
      observedBpsOf("regular", {
        price: 10_000,
        discount: -1,
        discountPercent: 0,
        discountExtra: null,
        discountExtraPercent: null,
        cargoPrice: null,
        cargoDiscount: null,
        cargoDiscountPercent: null,
        cargoDiscountExtra: null,
        cargoDiscountExtraPercent: null,
      }),
    ).toBeNull()
    expect(
      observedBpsOf("regular", {
        price: 10_000,
        discount: 10_001,
        discountPercent: 100,
        discountExtra: null,
        discountExtraPercent: null,
        cargoPrice: null,
        cargoDiscount: null,
        cargoDiscountPercent: null,
        cargoDiscountExtra: null,
        cargoDiscountExtraPercent: null,
      }),
    ).toBeNull()
  })
})

describe("flat rates are no discount (DEC-379)", () => {
  it("the pull adopts the percentage of a normal route, and the daily check agrees", async () => {
    const g = await approved("tarifflat")
    for (const k of ["SAP", "JNE", "SiCepat", "anteraja"]) mockFlat.set(k, 100)
    const res = await ownerPost(`/tarif/gerai/${g.tenantId}/tarik-mengantar`, g.admin, { reason: "tarik diskon tarif flat" })
    expect(res.status).toBe(200)
    for (const s of ["Sap", "JNE", "SiCepat", "anteraja"]) expect(await ruleOf(g.tenantId, s)).toMatchObject({ assigned_bps: 2000, observed_bps: 2000, verification_state: "sesuai" })
    // Cargo has its own discount and no flat rate.
    expect(await ruleOf(g.tenantId, "SapCargo")).toMatchObject({ observed_bps: 2000 })
    const item = (await rules(g.admin, g.tenantId)).find((r) => r.service_code === "Sap")
    expect(item).toMatchObject({ observed_bps: 2000 })

    // The offer ends: nothing changes.
    mockFlat.clear()
    await env.DB.prepare("UPDATE tenant_discount_rules SET next_check_at = 1 WHERE tenant_id = ?").bind(g.tenantId).run()
    await runDiscountVerifier(env, Date.now(), 1, g.tenantId)
    expect(await ruleOf(g.tenantId, "Sap")).toMatchObject({ observed_bps: 2000, verification_state: "sesuai" })
  })

  it("a service refused on every route is `tidak dilayani`, no work, with the percentage Mengantar declares; a quote that sells it ends that", async () => {
    const g = await approved("tarifluar")
    mockUnsupported.add("SiCepat")
    mockDiscountBps.set("SiCepat", 1000)
    const check = async () => {
      await env.DB.prepare("UPDATE tenant_discount_rules SET next_check_at = 1 WHERE tenant_id = ?").bind(g.tenantId).run()
      return runDiscountVerifier(env, Date.now(), 1, g.tenantId)
    }
    await check()
    expect(await ruleOf(g.tenantId, "SiCepat")).toMatchObject({ assigned_bps: 1000, observed_bps: 1000, is_offered: 0 })
    // With a target set by hand it is an open rule, and still no work.
    await env.DB.prepare("UPDATE tenant_discount_rules SET updated_by = 'admin', assigned_bps = 2500, verification_state = 'selisih' WHERE tenant_id = ? AND service_code = 'SiCepat'").bind(g.tenantId).run()
    expect((await rules(g.admin, g.tenantId)).find((r) => r.service_code === "SiCepat")).toMatchObject({ cause: "tidak_dilayani" })
    expect(WORK_CAUSES).not.toContain("tidak_dilayani")
    expect(await ruleOf(g.tenantId, "JNE")).toMatchObject({ is_offered: 1 })
    // Mengantar gives no answer: what is known stays.
    mockFaults.estimate = "error"
    await check()
    expect(await ruleOf(g.tenantId, "SiCepat")).toMatchObject({ observed_bps: 1000, is_offered: 0 })
    await recordObservations(env, { tenantId: g.tenantId, observed: [{ serviceCode: "SiCepat", bps: 2000, offered: true }], now: Date.now(), scheduled: false })
    expect(await ruleOf(g.tenantId, "SiCepat")).toMatchObject({ observed_bps: 2000, is_offered: 1 })
  })

  it("J&T ECO left out of every answer is `tidak dilayani`, not unread; a later price ends that (DEC-396)", async () => {
    const g = await approved("tanpaeco")
    mockUnsupported.add("JTEco")
    await env.DB.prepare("UPDATE tenant_discount_rules SET assigned_bps = 2500, observed_bps = NULL, observed_at = NULL, is_offered = NULL, verification_state = 'selisih' WHERE tenant_id = ? AND service_code = 'JTEco'").bind(g.tenantId).run()
    const check = async () => {
      await env.DB.prepare("UPDATE tenant_discount_rules SET next_check_at = 1 WHERE tenant_id = ?").bind(g.tenantId).run()
      return runDiscountVerifier(env, Date.now(), 1, g.tenantId)
    }
    expect((await check()).unread).toEqual([{ tenantId: g.tenantId, serviceCode: "JTEco", name: expect.any(String), reason: "Tidak dilayani di titik jemput" }])
    expect(await ruleOf(g.tenantId, "JTEco")).toMatchObject({ observed_bps: null, is_offered: 0 })
    expect((await rules(g.admin, g.tenantId)).find((r) => r.service_code === "JTEco")).toMatchObject({ cause: "tidak_dilayani" })
    mockUnsupported.delete("JTEco")
    mockDiscountBps.set("JTEco", 1000)
    await check()
    expect(await ruleOf(g.tenantId, "JTEco")).toMatchObject({ assigned_bps: 1000, observed_bps: 1000, is_offered: 1 })
  })

  it("an answer without the flag is still told by 0 % with an amount; a real 0 % is not flat", () => {
    expect(isFlatRate({ discountPercent: 0, discount: 500 })).toBe(true)
    expect(isFlatRate({ isFlat: true, discountPercent: 0, discount: 0 })).toBe(true)
    expect(isFlatRate({ isFlat: false, discountPercent: 0, discount: 0 })).toBe(false)
    expect(isFlatRate({ discountPercent: 20, discount: 2000 })).toBe(false)
  })
})

describe("DEC-256 partner master schedule, margin split, and standard presets", () => {
  it("exposes seeded DEC-256 partner master rates on /tarif/kebijakan and /tarif/gerai/:tenantId", async () => {
    const g = await approved("tarifdec256")
    const pol = (await (await ownerGet("/tarif/kebijakan", g.admin)).json()) as {
      data: { couriers: Array<{ courierCode: string; schedule: { masterDiscountBps: number; extraPromoBps: number; platformMarginBps: number; targetGeraiBps: number } | null }> }
    }
    const byCode = new Map(pol.data.couriers.map((c) => [c.courierCode, c.schedule]))
    expect(byCode.get("JNE")).toMatchObject({ masterDiscountBps: 3000, extraPromoBps: 0, platformMarginBps: 500, targetGeraiBps: 2500 })
    expect(byCode.get("spx")).toMatchObject({ masterDiscountBps: 3000, extraPromoBps: 500, platformMarginBps: 500, targetGeraiBps: 2500 })
    expect(byCode.get("JT")).toMatchObject({ masterDiscountBps: 3000, extraPromoBps: 500, platformMarginBps: 500, targetGeraiBps: 2500 })
    expect(byCode.get("pos")).toMatchObject({ masterDiscountBps: 1500, extraPromoBps: 0, platformMarginBps: 500, targetGeraiBps: 1000 })

    const geraiRules = (await (await ownerGet(`/tarif/gerai/${g.tenantId}`, g.admin)).json()) as {
      data: { items: Array<{ courier_code: string; schedule: { masterDiscountBps: number; platformMarginBps: number; targetGeraiBps: number } | null }> }
    }
    expect(geraiRules.data.items.find((x) => x.courier_code === "pos")?.schedule).toMatchObject({ masterDiscountBps: 1500, platformMarginBps: 500, targetGeraiBps: 1000 })
  })

  it("edits a courier partner master rate with validation + audit, applies DEC-256 bands (unlocking pos 10%), and bulk-applies defaults to a gerai", async () => {
    const g = await approved("tarifpreset")
    // Margin > master is rejected.
    expect(
      (await ownerPost("/tarif/kebijakan/master/pos", g.admin, { masterDiscountBps: 1500, extraPromoBps: 0, platformMarginBps: 1600, reason: "margin tidak valid" })).status,
    ).toBe(422)
    // Valid master update succeeds and is audited.
    expect(
      (await ownerPost("/tarif/kebijakan/master/lion", g.admin, { masterDiscountBps: 3200, extraPromoBps: 0, platformMarginBps: 500, reason: "revisi master lion" })).status,
    ).toBe(200)
    const masterAudit = await env.DB.prepare("SELECT action, target_id, reason FROM audit_logs WHERE action = 'pricing.partner_schedule_update' AND target_id = 'lion'").first()
    expect(masterAudit).toEqual({ action: "pricing.partner_schedule_update", target_id: "lion", reason: "revisi master lion" })

    // Applying standard DEC-256/258 courier bands locks ceiling to Target Gerai (pos 1000/1000/1000, regulars 2000/2000/2500, lion 2000/2000/2700).
    const applyBands = await ownerPost("/tarif/kebijakan/terapkan-standar", g.admin, { reason: "aktifkan batas standar DEC-258" })
    expect(applyBands.status).toBe(200)
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/pos`, g.admin, { assignedBps: 1000, reason: "sesuai target pos 10 persen" })).status).toBe(200)
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/pos`, g.admin, { assignedBps: 1100, reason: "coba di atas plafon pos" })).status).toBe(422)
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/spx`, g.admin, { assignedBps: 2600, reason: "coba di atas plafon spx" })).status).toBe(422)
    expect((await ruleOf(g.tenantId, "pos"))?.assigned_bps).toBe(1000)

    // Bulk apply standard policy defaults to the gerai: JNE and lion back to the 20 % start (DEC-379), pos at 1000,
    // preserves JNECargo's already-observed rate (2000), brings Cargo above the start back to it (SiCepatCargo 3000 -> 2000),
    // and keeps `updated_by = 'system'` on unobserved Cargo (SapCargo) so first-observation auto-adoption still works.
    await env.DB.prepare("UPDATE tenant_discount_rules SET assigned_bps = 2500 WHERE tenant_id = ? AND service_code IN ('JNE', 'lion')").bind(g.tenantId).run()
    await env.DB.prepare("UPDATE tenant_discount_rules SET assigned_bps = 3000, observed_bps = 3000, verification_state = 'sesuai' WHERE tenant_id = ? AND service_code = 'SiCepatCargo'").bind(g.tenantId).run()
    await env.DB.prepare("UPDATE tenant_discount_rules SET assigned_bps = 2500, observed_bps = NULL, observed_at = NULL, verified_at = NULL, verification_state = 'belum_diterapkan', updated_by = 'system' WHERE tenant_id = ? AND service_code = 'SapCargo'").bind(g.tenantId).run()
    const bulk = await ownerPost(`/tarif/gerai/${g.tenantId}/terapkan-standar`, g.admin, { reason: "terapkan target standar gerai" })
    expect(bulk.status).toBe(200)
    const bulkOut = (await bulk.json()) as { data: { updated: number; unchanged: number } }
    expect(bulkOut.data.updated).toBeGreaterThanOrEqual(4)
    expect((await ruleOf(g.tenantId, "JNE"))).toMatchObject({ assigned_bps: 2000, verification_state: "belum_diterapkan" })
    expect((await ruleOf(g.tenantId, "lion"))).toMatchObject({ assigned_bps: 2000, verification_state: "belum_diterapkan" })
    expect((await ruleOf(g.tenantId, "pos"))).toMatchObject({ assigned_bps: 1000 })
    expect((await ruleOf(g.tenantId, "JNECargo"))).toMatchObject({ assigned_bps: 2000, verification_state: "sesuai" })
    expect((await ruleOf(g.tenantId, "SiCepatCargo"))).toMatchObject({ assigned_bps: 2000, verification_state: "belum_diterapkan" })
    const sapCargo = await env.DB.prepare("SELECT assigned_bps, updated_by FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = 'SapCargo'").bind(g.tenantId).first<{ assigned_bps: number; updated_by: string | null }>()
    expect(sapCargo).toEqual({ assigned_bps: 2000, updated_by: "system" })
    expect(await observe({ tenantId: g.tenantId, serviceCode: "SapCargo", observedBps: 1500, now: Date.now(), scheduled: false })).toBe("sesuai")
    expect((await ruleOf(g.tenantId, "SapCargo"))).toMatchObject({ assigned_bps: 1500, observed_bps: 1500, verification_state: "sesuai" })
  })
})

describe("DEC-325 one rule per courier: the ceiling follows the Mengantar discount", () => {
  type Pol = { data: { couriers: Array<{ courierCode: string; band: unknown }> } }
  const bandOf = async (admin: Awaited<ReturnType<typeof approved>>["admin"], code: string) =>
    ((await (await ownerGet("/tarif/kebijakan", admin)).json()) as Pol).data.couriers.find((c) => c.courierCode === code)!.band

  it("a lower Mengantar discount lowers the ceiling in the same save, keeps running rules, and says how many are above it", async () => {
    const g = await approved("aturansatu")
    await askTarget(g.tenantId)
    const save = async (master: number) => {
      const res = await ownerPost("/tarif/kebijakan/master/JNE", g.admin, { masterDiscountBps: master, extraPromoBps: 0, platformMarginBps: 500, reason: "revisi dari Mengantar" })
      expect(res.status).toBe(200)
      return ((await res.json()) as { data: { band: unknown; aboveTarget: number } }).data
    }
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'connected' WHERE tenant_id = ?").bind(g.tenantId).run()
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM courier_service_catalog WHERE courier_code = 'JNE' AND is_active = 1 AND service_class = 'regular'").first()).toEqual({ n: 1 })
    const row = async () =>
      ((await (await ownerGet("/tarif/gerai", g.admin)).json()) as { data: { items: Array<{ id: string; margin_negatif: number; margin_kurang: number }> } }).data.items.find((x) => x.id === g.tenantId)!
    expect(await row()).toMatchObject({ margin_negatif: 0, margin_kurang: 0 })
    const lower = await save(2700)
    expect(lower.band).toEqual({ defaultBps: 2000, minBps: 2000, maxBps: 2200 })
    // The count of the save and the list name the same rows: every other gerai's share is the same before and after.
    const others = lower.aboveTarget - 1
    expect(others).toBeGreaterThanOrEqual(0)
    expect(await bandOf(g.admin, "JNE")).toEqual({ defaultBps: 2000, minBps: 2000, maxBps: 2200 })
    expect((await ruleOf(g.tenantId, "JNE"))!.assigned_bps).toBe(2500)
    expect(await row()).toMatchObject({ margin_negatif: 0, margin_kurang: 1 })
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/JNE`, g.admin, { assignedBps: 2300, reason: "di atas aturan baru" })).status).toBe(422)
    // A gerai on its own Mengantar account carries no partner margin.
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'byok_connected' WHERE tenant_id = ?").bind(g.tenantId).run()
    expect(await row()).toMatchObject({ margin_kurang: 0 })
    expect((await save(2700)).aboveTarget).toBe(others)
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'connected' WHERE tenant_id = ?").bind(g.tenantId).run()
    expect((await save(2700)).aboveTarget).toBe(others + 1)
    // Neither counts a service that is switched off, a cargo rule, or a gerai that is not active.
    for (const [off, on] of [
      ["UPDATE courier_service_catalog SET is_active = 0 WHERE service_code = 'JNE'", "UPDATE courier_service_catalog SET is_active = 1 WHERE service_code = 'JNE'"],
      [`UPDATE tenant_discount_rules SET service_class = 'cargo' WHERE service_code = 'JNE' AND tenant_id = '${g.tenantId}'`, `UPDATE tenant_discount_rules SET service_class = 'regular' WHERE service_code = 'JNE' AND tenant_id = '${g.tenantId}'`],
      [`UPDATE tenants SET status = 'suspended' WHERE id = '${g.tenantId}'`, `UPDATE tenants SET status = 'active' WHERE id = '${g.tenantId}'`],
    ] as const) {
      await env.DB.prepare(off).run()
      const [n, listed] = [(await save(2700)).aboveTarget, off.includes("tenants SET") ? 0 : (await row()).margin_kurang]
      await env.DB.prepare(on).run()
      // JNE is the courier's one regular service, so switched off it leaves no row of any gerai.
      expect([n, listed], off).toEqual([off.includes("is_active") ? 0 : others, 0])
    }
    expect([(await save(2700)).aboveTarget, (await row()).margin_kurang]).toEqual([others + 1, 1])
    await save(3000)
  })

  it("a new platform minimum moves the bands that follow their rule and leaves a hand-made one", async () => {
    const g = await approved("aturanmin")
    const platform = (minBps: number) => ownerPost("/tarif/kebijakan/platform", g.admin, { band: { minBps, defaultBps: 2500, maxBps: 2500 }, applySlaMinutes: 60, reason: "minimum baru" })
    expect((await ownerPost("/tarif/kebijakan/kurir/JT", g.admin, { band: { defaultBps: 2400, minBps: 2000, maxBps: 2600 }, reason: "batas khusus JT" })).status).toBe(200)
    expect((await platform(2200)).status).toBe(200)
    expect(await bandOf(g.admin, "JNE")).toEqual({ defaultBps: 2500, minBps: 2200, maxBps: 2500 })
    expect(await bandOf(g.admin, "pos")).toEqual({ defaultBps: 1000, minBps: 1000, maxBps: 1000 })
    expect(await bandOf(g.admin, "JT")).toEqual({ defaultBps: 2400, minBps: 2000, maxBps: 2600 })
    await platform(2000)
    await ownerPost("/tarif/kebijakan/kurir/JT", g.admin, { band: null, reason: "kembali ke aturan" })
  })

  it("saves at the same moment never leave a ceiling above the stored rule, and a courier without a band is pinned", async () => {
    const g = await approved("aturanbalap")
    const stored = () =>
      env.DB.prepare(
        `SELECT s.courier_code, c.max_discount_bps AS max, c.min_discount_bps AS min, s.master_discount_bps - s.platform_margin_bps AS target, p.min_discount_bps AS floor
         FROM partner_discount_schedule s JOIN platform_pricing_policy p ON p.id = 1 LEFT JOIN courier_discount_policy c ON c.courier_code = s.courier_code WHERE s.courier_code = 'JNE'`,
      ).first<{ max: number; min: number; target: number; floor: number }>()
    const master = (bps: number) => ownerPost("/tarif/kebijakan/master/JNE", g.admin, { masterDiscountBps: bps, extraPromoBps: 0, platformMarginBps: 500, reason: "simpan bersamaan" })
    const platform = (minBps: number, maxBps = 2500) => ownerPost("/tarif/kebijakan/platform", g.admin, { band: { minBps, defaultBps: 2500, maxBps }, applySlaMinutes: 60, reason: "simpan bersamaan" })
    const reset = () => ownerPost("/tarif/kebijakan/kurir/JNE", g.admin, { band: null, reason: "simpan bersamaan" })
    for (const [bps, min] of [[2700, 1800], [3000, 2000], [2600, 1900]] as const) {
      const res = await Promise.all([platform(min), master(bps), reset(), ownerPost("/tarif/kebijakan/terapkan-standar", g.admin, { reason: "simpan bersamaan" })])
      expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200])
      const s = (await stored())!
      expect(s).toMatchObject({ target: bps - 500, max: bps - 500, floor: min, min: Math.min(min, bps - 500) })
    }
    await env.DB.prepare("DELETE FROM courier_discount_policy WHERE courier_code = 'JNE'").run()
    await master(3000)
    expect(await stored()).toMatchObject({ max: 2500, min: 1900, floor: 1900, target: 2500 })
    await env.DB.prepare("DELETE FROM courier_discount_policy WHERE courier_code = 'JNE'").run()
    expect((await platform(2000, 3000)).status).toBe(200)
    expect(await stored()).toMatchObject({ max: 2500, target: 2500 })
    await platform(2000)
  })

  it("a save that lands between the read and the write of another: the stored band, the audit row and the answer agree", async () => {
    const g = await approved("aturanselip")
    const band = () => env.DB.prepare("SELECT default_discount_bps AS defaultBps, min_discount_bps AS minBps, max_discount_bps AS maxBps FROM courier_discount_policy WHERE courier_code = 'JNE'").first()
    const audit = async (action: string) => JSON.parse((await env.DB.prepare("SELECT metadata_json FROM audit_logs WHERE action = ? ORDER BY rowid DESC LIMIT 1").bind(action).first<{ metadata_json: string }>())!.metadata_json) as { from: Record<string, unknown>; to: Record<string, unknown>; bands: Record<string, unknown> }
    // The other save commits right before this one's batch, after every read this one made.
    const withBefore = (other: () => Promise<unknown>) =>
      new Proxy(env.DB, {
        get(target, prop) {
          if (prop === "batch") return async (stmts: D1PreparedStatement[]) => (await other(), target.batch(stmts))
          const v = Reflect.get(target, prop) as unknown
          return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v
        },
      })
    const rule = (db: D1Database, master: number) => updatePartnerSchedule({ ...env, DB: db } as Env, { courierCode: "JNE", masterDiscountBps: master, extraPromoBps: 0, extraPromoNote: null, platformMarginBps: 500, actorId: "admin-uji", reason: "simpan bersamaan", now: Date.now() })
    const platform = async (minBps: number) => expect((await ownerPost("/tarif/kebijakan/platform", g.admin, { band: { minBps, defaultBps: 2500, maxBps: 2500 }, applySlaMinutes: 60, reason: "simpan bersamaan" })).status).toBe(200)
    await platform(2000)
    await rule(env.DB, 3000)
    // A platform minimum saved in between: the band takes the minimum stored at the commit, and so do the row and the answer.
    let r = await rule(withBefore(() => platform(1800)), 2800)
    expect(await band()).toEqual({ defaultBps: 2300, minBps: 1800, maxBps: 2300 })
    expect(r.band).toEqual({ defaultBps: 2300, minBps: 1800, maxBps: 2300 })
    expect((await audit("pricing.partner_schedule_update")).to).toMatchObject({ masterDiscountBps: 2800, platformMarginBps: 500, targetGeraiBps: 2300, defaultBps: 2300, minBps: 1800, maxBps: 2300 })
    // A `Batas Khusus` saved in between is replaced, and the row names the band that was replaced.
    r = await rule(withBefore(() => ownerPost("/tarif/kebijakan/kurir/JNE", g.admin, { band: { defaultBps: 2300, minBps: 1800, maxBps: 2800 }, reason: "batas khusus JNE" })), 2900)
    expect([await band(), r.band]).toEqual([{ defaultBps: 2400, minBps: 1800, maxBps: 2400 }, { defaultBps: 2400, minBps: 1800, maxBps: 2400 }])
    expect(await audit("pricing.partner_schedule_update")).toMatchObject({ from: { masterDiscountBps: 2800, targetGeraiBps: 2300, defaultBps: 2300, minBps: 1800, maxBps: 2800 }, to: { masterDiscountBps: 2900, maxBps: 2400 } })
    // Another rule saved in between: the later commit wins, with its own band.
    r = await rule(withBefore(() => rule(env.DB, 2600)), 3000)
    expect([await band(), r.band]).toEqual([{ defaultBps: 2500, minBps: 1800, maxBps: 2500 }, { defaultBps: 2500, minBps: 1800, maxBps: 2500 }])
    expect((await audit("pricing.partner_schedule_update")).from).toMatchObject({ masterDiscountBps: 2600, maxBps: 2100 })
    // `Terapkan standar` with a platform minimum saved in between: its row lists the bands as stored.
    await applyScheduleBands({ ...env, DB: withBefore(() => platform(2000)) } as Env, { actorId: "admin-uji", reason: "simpan bersamaan", now: Date.now() })
    expect(await band()).toEqual({ defaultBps: 2500, minBps: 2000, maxBps: 2500 })
    expect((await audit("pricing.courier_policy_preset_apply")).bands.JNE).toEqual({ defaultBps: 2500, minBps: 2000, maxBps: 2500 })
    // Two saves of the platform policy: the later row names the minimum it replaced, not the one it had read (TASK-858).
    const own = { band: { minBps: 1700, defaultBps: 2500, maxBps: 2500 }, applySlaMinutes: 90, actorId: "admin-uji", reason: "simpan bersamaan", now: Date.now() }
    await updatePlatformPolicy({ ...env, DB: withBefore(() => platform(1900)) } as Env, own)
    expect(await audit("pricing.platform_policy_update")).toEqual({ from: { defaultBps: 2500, minBps: 1900, maxBps: 2500, applySlaMinutes: 60 }, to: { ...own.band, applySlaMinutes: 90 } })
    await platform(2000)
  })

  it("a gerai discount is held to the ceiling stored at its commit, and a refused save writes no audit row", async () => {
    const g = await approved("aturanbataskomit")
    const ceiling = async (maxBps: number) => expect((await ownerPost("/tarif/kebijakan/kurir/JNE", g.admin, { band: { defaultBps: Math.min(maxBps, 2300), minBps: 2000, maxBps }, reason: "batas khusus JNE" })).status).toBe(200)
    const save = (assignedBps: number, other: () => Promise<unknown> = async () => {}, now = Date.now()) => {
      const DB = new Proxy(env.DB, {
        get(target, prop) {
          if (prop === "batch") return async (stmts: D1PreparedStatement[]) => (await other(), target.batch(stmts))
          const v = Reflect.get(target, prop) as unknown
          return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v
        },
      })
      return updateRule({ ...env, DB } as Env, { tenantId: g.tenantId, serviceCode: "JNE", assignedBps, actorId: "admin-uji", reason: "simpan bersamaan", now })
    }
    const audits = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'pricing.rule_update' AND tenant_id = ?").bind(g.tenantId).first<{ n: number }>())!.n
    await ceiling(2800)
    expect(await save(2600)).toMatchObject({ assigned_bps: 2600 })
    expect(await audits()).toBe(1)
    // The ceiling drops after this save read it: refused with the new limits, nothing written.
    await expect(save(2700, () => ceiling(2400))).rejects.toMatchObject({ status: 422, code: "DISCOUNT_OUT_OF_BAND", userMessage: "Diskon harus antara 20% dan 24%." })
    expect([(await ruleOf(g.tenantId, "JNE"))!.assigned_bps, await audits()]).toEqual([2600, 1])
    // The rule itself changed in between, in the same millisecond as the version this save read: the other save stays,
    // and only its audit row exists.
    const at = (await env.DB.prepare("SELECT updated_at AS at FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = 'JNE'").bind(g.tenantId).first<{ at: number }>())!.at
    await expect(save(2100, () => save(2200, undefined, at), at)).rejects.toMatchObject({ status: 409, code: "RULE_CHANGED" })
    expect([(await ruleOf(g.tenantId, "JNE"))!.assigned_bps, await audits()]).toEqual([2200, 2])
    // Without a band of its own the courier is held to the platform band.
    await ceiling(2800)
    const dropBand = () => env.DB.prepare("DELETE FROM courier_discount_policy WHERE courier_code = 'JNE'").run()
    await expect(save(2600, dropBand)).rejects.toMatchObject({ status: 422, code: "DISCOUNT_OUT_OF_BAND", userMessage: "Diskon harus antara 20% dan 25%." })
    expect([(await ruleOf(g.tenantId, "JNE"))!.assigned_bps, await audits()]).toEqual([2200, 2])
    expect(await save(2500)).toMatchObject({ assigned_bps: 2500 })
    expect((await ownerPost("/tarif/kebijakan/kurir/JNE", g.admin, { band: null, reason: "kembali ke aturan" })).status).toBe(200)
  })

  it("`Ubah Aturan` replaces a `Batas Khusus`; no rule, band or platform save rewrites a gerai's discount; a courier without a rule resets to no band", async () => {
    const g = await approved("aturanganti")
    const assigned = async () => (await env.DB.prepare("SELECT service_code, assigned_bps, updated_at FROM tenant_discount_rules WHERE tenant_id = ? ORDER BY service_code").bind(g.tenantId).all()).results
    expect((await ownerPost("/tarif/kebijakan/platform", g.admin, { band: { minBps: 2000, defaultBps: 2500, maxBps: 2500 }, applySlaMinutes: 60, reason: "minimum awal" })).status).toBe(200)
    const before = await assigned()
    expect(before.length).toBeGreaterThan(10)
    const jt = (await env.DB.prepare("SELECT master_discount_bps, extra_promo_bps, extra_promo_note, platform_margin_bps FROM partner_discount_schedule WHERE courier_code = 'JT'").first<{ master_discount_bps: number; extra_promo_bps: number; extra_promo_note: string | null; platform_margin_bps: number }>())!
    expect((await ownerPost("/tarif/kebijakan/kurir/JT", g.admin, { band: { defaultBps: 2400, minBps: 2000, maxBps: 2700 }, reason: "batas khusus JT" })).status).toBe(200)
    // Only the promo note changes: the band is still the one of the rule afterwards.
    const res = await ownerPost("/tarif/kebijakan/master/JT", g.admin, { masterDiscountBps: 3000, extraPromoBps: 0, extraPromoNote: "catatan", platformMarginBps: 500, reason: "catatan promo" })
    expect(((await res.json()) as { data: { band: unknown } }).data.band).toEqual({ defaultBps: 2500, minBps: 2000, maxBps: 2500 })
    expect(await bandOf(g.admin, "JT")).toEqual({ defaultBps: 2500, minBps: 2000, maxBps: 2500 })
    const row = JSON.parse((await env.DB.prepare("SELECT metadata_json FROM audit_logs WHERE action = 'pricing.partner_schedule_update' AND target_id = 'JT' ORDER BY at DESC, rowid DESC LIMIT 1").first<{ metadata_json: string }>())!.metadata_json) as { from: unknown; to: unknown }
    expect(row).toMatchObject({ from: { defaultBps: 2400, minBps: 2000, maxBps: 2700 }, to: { defaultBps: 2500, minBps: 2000, maxBps: 2500, extraPromoNote: "catatan" } })
    expect((await ownerPost("/tarif/kebijakan/master/JT", g.admin, { masterDiscountBps: jt.master_discount_bps, extraPromoBps: jt.extra_promo_bps, extraPromoNote: jt.extra_promo_note, platformMarginBps: jt.platform_margin_bps, reason: "kembali seperti semula" })).status).toBe(200)
    // A ceiling below and a minimum above running rules: they stay as they are, nothing is clamped.
    expect((await ownerPost("/tarif/kebijakan/kurir/JT", g.admin, { band: { defaultBps: 2200, minBps: 2000, maxBps: 2300 }, reason: "batas khusus sempit" })).status).toBe(200)
    expect((await ownerPost("/tarif/kebijakan/platform", g.admin, { band: { minBps: 2200, defaultBps: 2500, maxBps: 2500 }, applySlaMinutes: 60, reason: "minimum baru" })).status).toBe(200)
    expect((await ownerPost("/tarif/kebijakan/terapkan-standar", g.admin, { reason: "terapkan standar" })).status).toBe(200)
    expect((await ownerPost("/tarif/kebijakan/platform", g.admin, { band: { minBps: 2000, defaultBps: 2500, maxBps: 2500 }, applySlaMinutes: 60, reason: "minimum lama" })).status).toBe(200)
    expect(await assigned()).toEqual(before)
    // A courier without a rule: its hand-made band is deleted by the reset, and the platform band applies again.
    const kept = await env.DB.prepare("SELECT * FROM partner_discount_schedule WHERE courier_code = 'lion'").first<Record<string, unknown>>()
    await env.DB.batch([env.DB.prepare("DELETE FROM partner_discount_schedule WHERE courier_code = 'lion'"), env.DB.prepare("DELETE FROM courier_discount_policy WHERE courier_code = 'lion'")])
    expect((await ownerPost("/tarif/kebijakan/kurir/lion", g.admin, { band: { defaultBps: 2200, minBps: 2000, maxBps: 2400 }, reason: "batas khusus lion" })).status).toBe(200)
    const reset = await ownerPost("/tarif/kebijakan/kurir/lion", g.admin, { band: null, reason: "kembali ke platform" })
    expect([reset.status, ((await reset.json()) as { data: { band: unknown } }).data.band]).toEqual([200, null])
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM courier_discount_policy WHERE courier_code = 'lion'").first()).toEqual({ n: 0 })
    if (kept) {
      const cols = Object.keys(kept)
      await env.DB.prepare(`INSERT INTO partner_discount_schedule (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).bind(...cols.map((k) => kept[k])).run()
      await ownerPost("/tarif/kebijakan/kurir/lion", g.admin, { band: null, reason: "kembali ke aturan" })
    }
  })

  it("the retired cashback column is in no answer of the console (DEC-325)", async () => {
    const g = await approved("aturantanpa")
    const band = (await rules(g.admin, g.tenantId)).find((r) => r.service_code === "JNE")!.band
    const list = await (await ownerGet(`/tarif/gerai/${g.tenantId}`, g.admin)).text()
    const saved = await (await ownerPost(`/tarif/gerai/${g.tenantId}/JNE`, g.admin, { assignedBps: band.minBps, reason: "turun sedikit" })).text()
    expect([list.includes("assigned_bps"), list.includes("cashback"), saved.includes("assigned_bps"), saved.includes("cashback")]).toEqual([true, false, true, false])
  })

  it("resetting a hand-made band returns to the courier's rule, never to a platform ceiling above what Mengantar gives", async () => {
    const g = await approved("aturanpos")
    expect((await ownerPost("/tarif/kebijakan/kurir/pos", g.admin, { band: { defaultBps: 1000, minBps: 1000, maxBps: 1200 }, reason: "batas khusus pos" })).status).toBe(200)
    expect((await ownerPost("/tarif/kebijakan/kurir/pos", g.admin, { band: null, reason: "kembali ke aturan" })).status).toBe(200)
    expect(await bandOf(g.admin, "pos")).toEqual({ defaultBps: 1000, minBps: 1000, maxBps: 1000 })
  })
})

// KONSOL-01, KONSOL-02, KONSOL-04: why a discount differs, one request, one count, one alert.
type ReqItem = { tenant_id: string; service_code: string; cause: string; service_class: string; observed_at: number | null; onboarding_state: string; seller_id: string | null; request_sent_at: number | null }
type ReqList = { items: Array<ReqItem & consoleLib.ReqRow>; total: number; counts: consoleLib.CauseCounts; work: number }
const requests = async (admin: string) => ((await (await ownerGet("/tarif/permintaan", admin)).json()) as { data: ReqList }).data
const quiet = () => env.DB.prepare("UPDATE tenant_discount_rules SET verification_state = 'sesuai', alerted_at = NULL, request_sent_at = NULL").run()
const setRule = (tenantId: string, service: string, v: { state: string; observed: number | null; assigned?: number }) =>
  env.DB.prepare("UPDATE tenant_discount_rules SET verification_state = ?, observed_bps = ?, assigned_bps = ?, updated_by = 'admin' WHERE tenant_id = ? AND service_code = ?").bind(v.state, v.observed, v.assigned ?? 2500, tenantId, service).run()

describe("discountCause: the reason, first match wins", () => {
  const at = (o: Partial<Parameters<typeof discountCause>[0]>) => discountCause({ onboarding_state: "connected", assigned_bps: 2500, observed_bps: 2500, is_offered: null, extra_promo_bps: null, ...o })
  it("names every cause in its order", () => {
    // An own account wins over everything, also when it was never read.
    expect(at({ onboarding_state: "byok_connected", observed_bps: null })).toBe("akun_sendiri")
    for (const state of [null, "provider_restricted", "registration_pending", "existing_account_required"]) expect(at({ onboarding_state: state, observed_bps: null }), String(state)).toBe("belum_terhubung")
    expect(at({ onboarding_state: "provider_restricted", observed_bps: 2000 })).toBe("belum_terhubung")
    expect(at({ observed_bps: null, extra_promo_bps: 500 })).toBe("belum_terbaca")
    expect(at({ observed_bps: null, is_offered: 0 })).toBe("tidak_dilayani")
    expect(at({ observed_bps: 1000, is_offered: 0 })).toBe("tidak_dilayani")
    expect(at({ observed_bps: 2000, is_offered: 1 })).toBe("lebih_rendah")
    // 0 is a value Mengantar gave, not "unread".
    expect(at({ observed_bps: 0 })).toBe("lebih_rendah")
    expect(at({ observed_bps: 3000, extra_promo_bps: 500 })).toBe("promo_ekstra")
    expect(at({ observed_bps: 2999, extra_promo_bps: 500 })).toBe("promo_ekstra")
    expect(at({ observed_bps: 2998, extra_promo_bps: 500 })).toBe("lebih_tinggi")
    expect(at({ observed_bps: 3000, extra_promo_bps: 0 })).toBe("lebih_tinggi")
    expect(at({ observed_bps: 2000 })).toBe("lebih_rendah")
    expect(at({ observed_bps: 2499 })).toBe("menunggu_cek")
    expect(at({ observed_bps: 2498 })).toBe("lebih_rendah")
  })
})

describe("Permintaan: the list, the counts and the request", () => {
  it("the promo of SPX and J&T is no work, an inactive service is not listed, and every figure equals its list", async () => {
    const g = await approved("konsoldaftar")
    await quiet()
    await setRule(g.tenantId, "spx", { state: "selisih", observed: 3000 })
    await setRule(g.tenantId, "JT", { state: "selisih", observed: 3000 })
    await setRule(g.tenantId, "JNE", { state: "selisih", observed: 3000 })
    await setRule(g.tenantId, "SiCepat", { state: "belum_diterapkan", observed: 2000 })
    await setRule(g.tenantId, "lion", { state: "selisih", observed: null })
    await setRule(g.tenantId, "anteraja", { state: "belum_diterapkan", observed: 2500 })
    const list = await requests(g.admin)
    const cause = Object.fromEntries(list.items.map((x) => [x.service_code, x.cause]))
    expect(cause).toEqual({ spx: "promo_ekstra", JT: "promo_ekstra", JNE: "lebih_tinggi", SiCepat: "lebih_rendah", lion: "belum_terbaca", anteraja: "menunggu_cek" })
    expect(list.items.find((x) => x.service_code === "SiCepat")).toMatchObject({ service_class: "regular", onboarding_state: "connected" })
    expect(list.total).toBe(6)
    expect(list.work).toBe(3)
    // The console filters the rows itself: the list behind each tile and the default list hold what the server counted.
    for (const k of DISCOUNT_CAUSES) expect(list.items.filter((x) => consoleLib.inFilter(x, k)), k).toHaveLength(list.counts[k])
    expect(list.items.filter((x) => consoleLib.inFilter(x, "semua"))).toHaveLength(list.work)
    expect([consoleLib.WORK_CAUSES, DISCOUNT_CAUSES.filter(consoleLib.requestable), Object.keys(consoleLib.CAUSE_TILE).sort()]).toEqual([WORK_CAUSES, REQUESTABLE_CAUSES, [...DISCOUNT_CAUSES].sort()])
    // The same number on every other screen.
    const data = async (path: string) => ((await (await ownerGet(path, g.admin)).json()) as { data: Record<string, unknown> }).data
    expect((await data("/overview")).kpi).toMatchObject({ discount_mismatch: 3 })
    expect(await data("/pengawasan/antrean")).toMatchObject({ discountMismatch: 3 })
    const tarif = (await data("/tarif/gerai")) as unknown as { work: number; items: Array<{ id: string; perlu: number }> }
    expect(tarif.work).toBe(3)
    expect(tarif.items.find((x) => x.id === g.tenantId)!.perlu).toBe(3)
    // A service taken out of the catalog leaves the list and the count together.
    await env.DB.prepare("UPDATE courier_service_catalog SET is_active = 0 WHERE service_code = 'SiCepat'").run()
    try {
      const less = await requests(g.admin)
      expect(less.items.map((x) => x.service_code)).not.toContain("SiCepat")
      expect(less.work).toBe(2)
    } finally {
      await env.DB.prepare("UPDATE courier_service_catalog SET is_active = 1 WHERE service_code = 'SiCepat'").run()
    }
    // A frozen gerai is in no figure.
    await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = ?").bind(g.tenantId).run()
    expect(await requests(g.admin)).toMatchObject({ items: [], total: 0, work: 0 })
    expect((await data("/overview")).kpi).toMatchObject({ discount_mismatch: 0 })
  })

  it("says how many rows there are when the list is cut", async () => {
    const g = await approved("konsolpenuh")
    await quiet()
    const n = REQUEST_LIST_LIMIT + 3
    // One gerai per row on one service: the list stops at the limit, the count does not.
    await env.DB.batch([
      env.DB.prepare("WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ?1) INSERT INTO tenants (id, slug, name, contact_whatsapp, status, owner_user_id, created_at, updated_at) SELECT 'penuh-' || i, 'penuh-' || i, 'Penuh ' || i, '', 'active', ?2, 1, 1 FROM k").bind(n, g.user.id),
      env.DB.prepare(
        "INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, effective_from, requested_at, verification_state, updated_at) SELECT id, 'JNE', 'JNE', 'regular', 2500, 1, 1, 'selisih', 1 FROM tenants WHERE id LIKE 'penuh-%'",
      ),
    ])
    try {
      const list = await requests(g.admin)
      expect(list.items).toHaveLength(REQUEST_LIST_LIMIT)
      expect(list.total).toBe(n)
      expect(list.counts.belum_terhubung).toBe(n)
    } finally {
      await env.DB.batch([env.DB.prepare("DELETE FROM tenant_discount_rules WHERE tenant_id LIKE 'penuh-%'"), env.DB.prepare("DELETE FROM tenants WHERE id LIKE 'penuh-%'")])
    }
  })

  it("marks only what Mengantar can correct, audits the keys really marked, and allows a resend", async () => {
    const g = await approved("konsolkirim")
    await quiet()
    await setRule(g.tenantId, "JNE", { state: "selisih", observed: 2000 })
    await setRule(g.tenantId, "SiCepat", { state: "selisih", observed: 3000 })
    await setRule(g.tenantId, "lion", { state: "selisih", observed: null })
    await setRule(g.tenantId, "spx", { state: "selisih", observed: 3000 })
    const key = (serviceCode: string) => ({ tenantId: g.tenantId, serviceCode })
    const mark = async (body: Record<string, unknown>) => ((await (await ownerPost("/tarif/permintaan/tandai", g.admin, { reason: "dikirim ke tim Mengantar", ...body })).json()) as { data: { marked: number; skipped: number } }).data
    const lastAudit = async () => JSON.parse((await env.DB.prepare("SELECT metadata_json AS m FROM audit_logs WHERE action = 'pricing.request_sent' ORDER BY at DESC, rowid DESC LIMIT 1").first<{ m: string }>())!.m) as { count: number; keys: string[]; resend: boolean }
    // JNE twice, an unread row, a promo row, a settled row and an unknown one: only the two real gaps are marked.
    expect(await mark({ keys: [key("JNE"), key("JNE"), key("SiCepat"), key("lion"), key("spx"), key("JT"), key("tidak-ada")] })).toEqual({ marked: 2, skipped: 4 })
    const audit = await lastAudit()
    expect(audit).toMatchObject({ count: 2, resend: false })
    expect(audit.keys.sort()).toEqual([`${g.tenantId}:JNE`, `${g.tenantId}:SiCepat`])
    // Sent before: a second mark is refused, a resend renews the date.
    expect(await mark({ keys: [key("JNE")] })).toEqual({ marked: 0, skipped: 1 })
    expect((await lastAudit()).count).toBe(0)
    await env.DB.prepare("UPDATE tenant_discount_rules SET request_sent_at = 5 WHERE tenant_id = ? AND service_code = 'JNE'").bind(g.tenantId).run()
    expect(await mark({ keys: [key("JNE")], resend: true })).toEqual({ marked: 1, skipped: 0 })
    const sent = async () => (await env.DB.prepare("SELECT request_sent_at AS t FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = 'JNE'").bind(g.tenantId).first<{ t: number | null }>())!.t
    expect(await sent()).toBeGreaterThan(5)
    // A gerai with its own account or without a connection is never asked for.
    for (const state of ["byok_connected", "provider_restricted"]) {
      await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = ? WHERE tenant_id = ?").bind(state, g.tenantId).run()
      expect(await mark({ keys: [key("JNE")], resend: true }), state).toEqual({ marked: 0, skipped: 1 })
    }
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'connected' WHERE tenant_id = ?").bind(g.tenantId).run()
    expect((await ownerPost("/tarif/permintaan/tandai", g.admin, { keys: [key("JNE")] })).status).toBe(422) // reason required
    expect((await ownerPost("/tarif/permintaan/tandai", g.user.cookie, { keys: [key("JNE")], reason: "bukan admin" })).status).toBe(401)
    expect((await ownerGet("/tarif/permintaan", g.user.cookie)).status).toBe(401)
  })

  it("sent → sesuai → drift is open for a new request; a gap that never settled keeps its sent date", async () => {
    const g = await approved("konsolulang")
    await quiet()
    const sentAt = async (s: string) => (await env.DB.prepare("SELECT request_sent_at AS t FROM tenant_discount_rules WHERE tenant_id = ? AND service_code = ?").bind(g.tenantId, s).first<{ t: number | null }>())!.t
    const send = (s: string) => env.DB.prepare("UPDATE tenant_discount_rules SET request_sent_at = 7 WHERE tenant_id = ? AND service_code = ?").bind(g.tenantId, s).run()
    const now = Date.now()
    const seen = (s: string, bps: number) => observe({ tenantId: g.tenantId, serviceCode: s, observedBps: bps, now, scheduled: false })
    await setRule(g.tenantId, "JNE", { state: "selisih", observed: 2000 })
    await send("JNE")
    await seen("JNE", 2100)
    expect(await sentAt("JNE")).toBe(7)
    expect(await seen("JNE", 2500)).toBe("sesuai")
    expect(await sentAt("JNE")).toBeNull()
    // A row settled by an older release still carries its date: the drift clears it.
    await send("JNE")
    expect(await seen("JNE", 2000)).toBe("selisih")
    expect(await sentAt("JNE")).toBeNull()
    // Cargo adoption and `Tarik dari Mengantar` settle a rule too.
    await env.DB.prepare("UPDATE tenant_discount_rules SET verification_state = 'belum_diterapkan', verified_at = NULL, updated_by = 'system', assigned_bps = 2500 WHERE tenant_id = ? AND service_code = 'JNECargo'").bind(g.tenantId).run()
    await send("JNECargo")
    expect(await seen("JNECargo", 1500)).toBe("sesuai")
    expect(await sentAt("JNECargo")).toBeNull()
    await send("JT")
    expect((await ownerPost(`/tarif/gerai/${g.tenantId}/tarik-mengantar`, g.admin, { reason: "samakan dengan akun" })).status).toBe(200)
    expect(await sentAt("JT")).toBeNull()
  })

  it("the CSV names the seller, the reason and the dates, and still neutralises formulas", async () => {
    const g = await approved("konsolcsv")
    await quiet()
    await setRule(g.tenantId, "JNE", { state: "selisih", observed: 2000 })
    await env.DB.batch([
      env.DB.prepare("UPDATE tenants SET name = '=1+1' WHERE id = ?").bind(g.tenantId),
      env.DB.prepare("UPDATE tenant_onboarding SET seller_id = '@seller' WHERE tenant_id = ?").bind(g.tenantId),
      env.DB.prepare("UPDATE tenant_discount_rules SET observed_at = 0, request_sent_at = 86400000 WHERE tenant_id = ? AND service_code = 'JNE'").bind(g.tenantId),
    ])
    const line = (await (await ownerGet("/tarif/permintaan.csv", g.admin)).text()).split("\r\n")[1]!
    expect(line.startsWith(`"'=1+1","konsolcsv","JNE"`)).toBe(true)
    expect(line.endsWith(`"'@seller","Lebih rendah","1970-01-01T00:00:00.000Z","1970-01-02T00:00:00.000Z"`)).toBe(true)
  })
})

describe("a check that could not read says why", () => {
  it("Mengantar without an answer is not `belum terhubung`, for the sync and for the recheck", async () => {
    const g = await approved("konsoldiam")
    mockFaults.estimate = "error"
    const sync = await ownerPost(`/tarif/gerai/${g.tenantId}/tarik-mengantar`, g.admin, { reason: "samakan dengan akun" })
    expect(sync.status).toBe(503)
    expect(((await sync.json()) as { error: { message: string } }).error.message).toBe("Mengantar belum menjawab. Coba lagi.")
    const recheck = async () => ((await (await ownerPost("/tarif/verifikasi-ulang", g.admin, { tenantId: g.tenantId })).json()) as { data: { observed: number; unread: Array<{ serviceCode: string; name: string; reason: string }> } }).data
    const reasons = (d: Awaited<ReturnType<typeof recheck>>) => [...new Set(d.unread.map((x) => x.reason))]
    expect(reasons(await recheck())).toEqual(["Mengantar belum menjawab"])
    delete mockFaults.estimate
    // Refused everywhere, and Mengantar declares no percentage for it either.
    mockUnsupported.add("lion")
    mockDiscountBps.set("lion", 0)
    expect((await recheck()).unread).toEqual([{ serviceCode: "lion", name: expect.any(String), reason: "Tidak dilayani di titik jemput" }])
    await runInDurableObject(vaultFor(env, g.tenantId), (_i, s) => void s.storage.sql.exec("UPDATE mengantar_connections SET encrypted_api_key = NULL"))
    expect(reasons(await recheck())).toEqual(["Kunci belum ada"])
    expect(((await (await ownerPost(`/tarif/gerai/${g.tenantId}/tarik-mengantar`, g.admin, { reason: "samakan dengan akun" })).json()) as { error: { code: string } }).error.code).toBe("NOT_CONNECTED")
    await env.DB.prepare("UPDATE tenant_applications SET outlet_json = json_remove(outlet_json, '$.areaId') WHERE tenant_id = ?").bind(g.tenantId).run()
    await runInDurableObject(vaultFor(env, g.tenantId), (_i, s) => void s.storage.sql.exec("UPDATE tenant_outlets SET mengantar_area_id = NULL"))
    expect(reasons(await recheck())).toEqual(["Titik jemput belum diatur"])
  })
})

describe("one alert per verifier run", () => {
  const alertRow = () => env.DB.prepare("SELECT last_sent_at, count FROM alert_state WHERE alert_key = 'discount_selisih'").first<{ last_sent_at: number; count: number }>()
  const waiting = async (id: string) => (await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_discount_rules WHERE tenant_id = ? AND verification_state = 'selisih' AND alerted_at IS NULL").bind(id).first<{ n: number }>())!.n
  const clean = async () => {
    await quiet()
    await env.DB.prepare("UPDATE tenant_discount_rules SET next_check_at = NULL").run()
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key LIKE 'discount_selisih%'").run()
  }

  it("many drifts found by a quote wait for the next run and are told once; a suppressed or failed alert is tried again", async () => {
    const g = await approved("konsolalarm")
    await clean()
    const now = Date.now()
    const drift = (services: string[], bps: number, at: number) => recordObservations(env, { tenantId: g.tenantId, observed: services.map((serviceCode) => ({ serviceCode, bps })), now: at, scheduled: false })
    await env.DB.prepare("UPDATE tenant_discount_rules SET assigned_bps = 2500, observed_bps = 2500, updated_by = 'admin' WHERE tenant_id = ?").bind(g.tenantId).run()
    await drift(["JNE", "SiCepat", "JT"], 1000, now)
    // The quote itself sends nothing.
    expect(await alertRow()).toBeNull()
    expect(await waiting(g.tenantId)).toBe(3)
    const sent: string[] = []
    let up = false
    const hook = async (_u: RequestInfo | URL, init?: RequestInit) => {
      sent.push((JSON.parse(String(init?.body)) as { text: string }).text)
      return new Response(null, { status: up ? 200 : 500 })
    }
    const realFetch = globalThis.fetch
    globalThis.fetch = hook as typeof fetch
    try {
      const e = { ...env, ALERT_WEBHOOK_URL: "https://alert.contoh.test/hook" } as Env
      await runDiscountVerifier(e, now)
      expect(await waiting(g.tenantId), "delivery failed").toBe(3)
      up = true
      await runDiscountVerifier(e, now + 1)
      expect(await waiting(g.tenantId)).toBe(0)
      expect(sent).toHaveLength(2)
      expect(sent[1]).toContain("3 diskon di 1 gerai lebih rendah dari yang diminta. Buka Diskon Ongkir › Permintaan.")
      // Within 30 minutes of the last one: suppressed, so it is still owed, and sent after that.
      await drift(["lion"], 1000, now + 2)
      await runDiscountVerifier(e, now + 5 * 60_000)
      expect(sent).toHaveLength(2)
      expect(await waiting(g.tenantId)).toBe(1)
      await runDiscountVerifier(e, now + 31 * 60_000)
      expect(sent).toHaveLength(3)
      expect(sent[2]).toContain("1 diskon di 1 gerai lebih rendah")
      // Nothing new: no further alert.
      await runDiscountVerifier(e, now + 70 * 60_000)
      expect(sent).toHaveLength(3)
    } finally {
      globalThis.fetch = realFetch
    }
    // Settled, then drifted again: owed again.
    await drift(["JNE"], 2500, now + 3)
    await drift(["JNE"], 1000, now + 4)
    expect(await waiting(g.tenantId)).toBe(1)
  })

  it("a promo, an own account, an unconnected or frozen gerai raises none", async () => {
    const g = await approved("konsoltenang")
    await clean()
    await setRule(g.tenantId, "spx", { state: "selisih", observed: 3000 })
    await announceMismatches(env, Date.now())
    expect(await alertRow()).toBeNull()
    await setRule(g.tenantId, "JNE", { state: "selisih", observed: 1000 })
    for (const state of ["byok_connected", "registration_pending"]) {
      await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = ? WHERE tenant_id = ?").bind(state, g.tenantId).run()
      await announceMismatches(env, Date.now())
      expect(await alertRow(), state).toBeNull()
    }
    await env.DB.batch([env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'connected' WHERE tenant_id = ?").bind(g.tenantId), env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = ?").bind(g.tenantId)])
    await announceMismatches(env, Date.now())
    expect(await alertRow()).toBeNull()
    await env.DB.prepare("UPDATE tenants SET status = 'active' WHERE id = ?").bind(g.tenantId).run()
    await announceMismatches(env, Date.now())
    expect(await alertRow()).not.toBeNull()
  })

  it("the promo that Mengantar really serves is read as promo_ekstra", async () => {
    mockDiscountBps.set("spx", 2500)
    mockDiscountExtraBps.set("spx", 500)
    const g = await approved("konsolpromo")
    await askTarget(g.tenantId)
    expect((await requests(g.admin)).items.find((x) => x.tenant_id === g.tenantId && x.service_code === "spx")).toMatchObject({ cause: "promo_ekstra" })
  })

  it("a cargo discount is read without the promo: the same gap there is a real one, on every screen", async () => {
    const g = await approved("konsolcargo")
    await quiet()
    await env.DB.prepare("UPDATE partner_discount_schedule SET extra_promo_bps = 500 WHERE courier_code = 'JNE'").run()
    try {
      for (const s of ["JNE", "JNECargo"]) await setRule(g.tenantId, s, { state: "selisih", observed: 2000, assigned: 1500 })
      const list = await requests(g.admin)
      expect(list).toMatchObject({ work: 1, counts: { promo_ekstra: 1, lebih_tinggi: 1 } })
      const detail = ((await (await ownerGet("/gerai/konsolcargo", g.admin)).json()) as { data: { discounts: { items: ReqItem[] } } }).data.discounts.items
      for (const items of [list.items, await rules(g.admin, g.tenantId), detail] as ReqItem[][]) {
        expect(items.filter((x) => x.service_code === "JNE" || x.service_code === "JNECargo").map((x) => [x.service_code, x.cause])).toEqual([["JNE", "promo_ekstra"], ["JNECargo", "lebih_tinggi"]])
      }
    } finally {
      await env.DB.prepare("UPDATE partner_discount_schedule SET extra_promo_bps = 0 WHERE courier_code = 'JNE'").run()
    }
  })
})
