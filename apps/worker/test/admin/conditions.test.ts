// `Kondisi per Gerai` and the owner contact: a gerai that does not answer is never healthy, nothing but counts and times
// leaves the tenant object, and a contact is only read with a recent TOTP and an audit row.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { ConsoleHealth } from "../../src/do/gerai-vault"
import { maskPhone } from "../../src/admin/gerai/routes"
import { geraiConditions, troubles, type Condition } from "../../src/admin/monitor/conditions"
import { DEMO_TENANT_ID } from "../../src/demo/constants"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { ROUTES } from "../../src/api/registry"
import { adminSession, OWNER, ownerGet, ownerPost, submit } from "../onboarding/helpers"
import { seedConnected } from "../webhooks/helpers"
import "../../src/index"

const NOW = Date.now()
const HOUR = 3_600_000
beforeEach(async () => {
  resetMock()
  hostCache.clear()
  await env.DB.batch(["auth_throttle", "audit_logs"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)))
})
const fine: ConsoleHealth = { connected: true, financeOkAt: NOW, financeSince: NOW, financeError: null, oldestInboxAt: null, failedStreak: false, stuckBatches: 0, discrepancies: 0, ticketsReplied: 0, ticketsReadAt: NOW, claimsDue: 0 }
const gerai = (id: string) => ({ id, slug: id, name: id })
const auditOf = (action: string) => env.DB.prepare("SELECT reason, tenant_id, metadata_json FROM audit_logs WHERE action = ?").bind(action).all<Record<string, unknown>>()
const stale = (sign: "+" | "-") => env.DB.prepare(`UPDATE sessions SET totp_verified_at = totp_verified_at ${sign} 900001 WHERE aal = 'aal2'`).run()

describe("Kondisi per Gerai: bounded read", () => {
  it("a gerai that throws, refuses or hangs is unread, and the others still answer", async () => {
    const read = (id: string) =>
      id === "macet" ? new Promise<never>(() => undefined) : id === "rusak" ? Promise.reject(new Error("x")) : id === "tolak" ? Promise.resolve({ ok: false as const }) : Promise.resolve({ ok: true as const, value: fine })
    const out = await geraiConditions(["macet", "rusak", "tolak", "baik"].map(gerai), read, NOW, { atOnce: 2, perTenantMs: 50, totalMs: 2_000 })
    expect(out.map((c) => [c.slug, c.health === null, c.trouble])).toEqual([["macet", true, []], ["rusak", true, []], ["tolak", true, []], ["baik", false, []]])
  })
  it("stops at the total time, however many gerai hang", async () => {
    const t0 = Date.now()
    const out = await geraiConditions(Array.from({ length: 40 }, (_, i) => gerai(`g${i}`)), () => new Promise<never>(() => undefined), NOW, { atOnce: 4, perTenantMs: 100, totalMs: 250 })
    expect(Date.now() - t0).toBeLessThan(1_500)
    expect(out).toHaveLength(40)
    expect(out.every((c) => c.health === null)).toBe(true)
  })
  it("names each reason; tickets never read and a gerai without a connection give none", () => {
    expect(troubles(fine, NOW)).toEqual([])
    expect(troubles({ ...fine, financeSince: NOW - 30 * HOUR, oldestInboxAt: NOW - HOUR, failedStreak: true, stuckBatches: 1, discrepancies: 1, ticketsReplied: 2, claimsDue: 1 }, NOW)).toEqual(["keuangan", "webhook", "terbit", "massal", "selisih", "tiket", "klaim"])
    expect(troubles({ ...fine, financeSince: null }, NOW)).toEqual(["keuangan"])
    expect(troubles({ ...fine, connected: false, financeOkAt: null, financeSince: null, ticketsReadAt: null, ticketsReplied: 3 }, NOW)).toEqual([])
  })
})

describe("GET /pengawasan/kondisi", () => {
  it("counts and times only, audited, limited for all admins; an app session gets nothing", async () => {
    const g = await seedConnected("kondisisatu")
    // One draft claim due in two days counts; one due in ten days, one already late and one already sent do not.
    const at = Date.now()
    await runInDurableObject(g.vault, (_i, s) => {
      for (const [id, status, due] of [["k1", "draft", at + 48 * HOUR], ["k2", "draft", at + 240 * HOUR], ["k3", "draft", at - HOUR], ["k4", "submitted", at + 48 * HOUR]] as const)
        s.storage.sql.exec("INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, deadline_at, note, created_by, created_at, updated_at) VALUES (?, ?, ?, 'rusak', ?, ?, 'catatan klaim rahasia', 'u1', 1, 1)", id, g.tenantId, id, status, due)
    })
    // The demo gerai is in no list, also when it is active.
    await env.DB.prepare("INSERT OR IGNORE INTO tenants (id, slug, name, status, created_at, updated_at) VALUES (?, 'demo-kondisi', 'Demo', 'active', 1, 1)").bind(DEMO_TENANT_ID).run()
    const admin = await adminSession()
    const r = await ownerGet("/pengawasan/kondisi", admin)
    expect(r.status).toBe(200)
    const text = await r.text()
    expect(text).not.toMatch(/catatan klaim|KEY-/)
    const d = (JSON.parse(text) as { data: { items: Condition[]; checkedAt: number } }).data
    expect(d.items.map((x) => x.name)).not.toContain("Demo")
    const c = d.items.find((x) => x.slug === "kondisisatu")!
    expect(Object.keys(c.health!).sort()).toEqual(Object.keys(fine).sort())
    expect(c.health).toMatchObject({ connected: true, financeOkAt: null, ticketsReadAt: null, claimsDue: 1 })
    expect(c.trouble).toContain("klaim")
    // Strings are only the name, the slug and codes.
    expect(Object.values(c.health!).filter((v) => typeof v === "string")).toEqual([])
    expect((await auditOf("tenant.conditions_read")).results).toHaveLength(1)
    expect((await ownerGet("/pengawasan/kondisi", admin)).status).toBe(200)
    expect((await ownerGet("/pengawasan/kondisi", admin)).status).toBe(429)
    expect((await exports.default.fetch(`${OWNER}/api/owner/pengawasan/kondisi`, { headers: { cookie: g.cookie } })).status).toBe(401)
    expect(ROUTES.find((x) => x.path === "/pengawasan/kondisi")).toMatchObject({ context: "owner", method: "GET", auth: "owner_aal2", projection: "role" })
  })
})

describe("Pemilik gerai", () => {
  it("a masked number always hides at least four digits", () => {
    expect(["0812-3456-7890", "0812345678", "08123456789", "0812345", "", null].map(maskPhone)).toEqual(["0812-xxxx-7890", "xxxx-xxxx-5678", "xxxx-xxxx-6789", "xxxx", "", ""])
  })

  it("phones are masked in the detail; the contact needs a recent TOTP and is recorded", async () => {
    const s = await submit("kontaksatu", "kontaksatu.seller@contoh.test")
    const admin = await adminSession()
    const detail = await (await ownerGet(`/gerai/applications/${s.applicationId}`, admin)).text()
    expect(detail).toContain("0812-xxxx-7890")
    expect(detail).not.toMatch(/0812-?3456-?7890/)
    expect((await ownerPost(`/gerai/applications/${s.applicationId}/approve`, admin, { reason: "data lengkap" })).status).toBe(200)

    await stale("-")
    const refused = await ownerGet("/gerai/kontaksatu/kontak", admin)
    await stale("+")
    expect(refused.status).toBe(401)
    expect(await refused.text()).toContain("TOTP_RECENT_REQUIRED")
    expect((await auditOf("tenant.contact_read")).results).toEqual([])

    // What cannot be recorded is not shown.
    await env.DB.prepare("CREATE TRIGGER kontak_uji BEFORE INSERT ON audit_logs WHEN NEW.action = 'tenant.contact_read' BEGIN SELECT RAISE(ABORT, 'uji'); END").run()
    const unrecorded = await ownerGet("/gerai/kontaksatu/kontak", admin)
    await env.DB.prepare("DROP TRIGGER kontak_uji").run()
    expect(unrecorded.status).toBe(500)
    expect(await unrecorded.text()).not.toContain("kontaksatu@contoh.test")

    const ok = ((await (await ownerGet("/gerai/kontaksatu/kontak", admin)).json()) as { data: { owner: Record<string, unknown> } }).data.owner
    expect(ok).toMatchObject({ name: "Ani", email: "kontaksatu@contoh.test" })
    expect(String(ok.whatsapp).replace(/\D/g, "")).toMatch(/^(0|62)8123456789\d$|^(0|62)81234567890$/)
    const rows = (await auditOf("tenant.contact_read")).results
    expect(rows).toEqual([{ reason: "lihat kontak pemilik gerai", tenant_id: s.tenantId, metadata_json: null }])
  })

  it("a gerai without an owner account or an application answers null; an unknown one 404", async () => {
    await seedConnected("tanpapemilik")
    const admin = await adminSession()
    expect(((await (await ownerGet("/gerai/tanpapemilik/kontak", admin)).json()) as { data: unknown }).data).toEqual({ owner: null })
    expect((await ownerGet("/gerai/tidak-ada/kontak", admin)).status).toBe(404)
  })

  it("Perlu Ditinjau: refused applications keep their reason and are absent from the default list", async () => {
    const s = await submit("tolaksatu", "tolaksatu.seller@contoh.test")
    const admin = await adminSession()
    const list = async (q: string) => ((await (await ownerGet(`/gerai/applications${q}`, admin)).json()) as { data: { items: Array<Record<string, unknown>> } }).data.items
    expect((await list("")).map((x) => x.slug)).toContain("tolaksatu")
    expect((await list("?state=rejected")).map((x) => x.slug)).not.toContain("tolaksatu")
    expect((await ownerPost(`/gerai/applications/${s.applicationId}/reject`, admin, { reason: "alamat jemput tidak jelas" })).status).toBe(200)
    expect((await list("")).map((x) => x.slug)).not.toContain("tolaksatu")
    const row = (await list("?state=rejected")).find((x) => x.slug === "tolaksatu")!
    expect(row).toMatchObject({ state: "rejected", decision_reason: "alamat jemput tidak jelas" })
    expect(row.decided_at).toBeGreaterThan(0)
    expect((await list("?state=all")).map((x) => x.slug)).toEqual(expect.arrayContaining(["tolaksatu", "kontaksatu"]))
  })
})
