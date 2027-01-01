// TASK-208 Super Admin Ringkasan / Pengawasan / Sistem & Audit: audited reads, risk_review permission, rotation action
// through the fence, legal profile NULL vs filled, non-impersonation scan.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { PartnerClient } from "@gx/mengantar-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { enqueueOutbox } from "../../src/do/gerai-vault/core/outbox"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { ROUTES } from "../../src/api/registry"
import { canonicalPhone, phoneHmac } from "../../src/admin/monitor"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import "../../src/index"
import { scanOwnerRoutes, scanOwnerVaultCalls } from "../../../../scripts/ci/route-scan-lib.mjs"
import { adminSession, ownerGet, ownerPost, submit } from "../onboarding/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

async function approved(slug: string) {
  const s = await submit(slug, `${slug}.seller@contoh.test`)
  const admin = await adminSession()
  expect((await ownerPost(`/gerai/applications/${s.applicationId}/approve`, admin, { reason: "data lengkap dan valid" })).status).toBe(200)
  return { ...s, admin }
}
const lastAudit = (action: string) => env.DB.prepare("SELECT actor_id, reason, target_id, metadata_json FROM audit_logs WHERE action = ? ORDER BY at DESC LIMIT 1").bind(action).first<{ actor_id: string; reason: string; target_id: string; metadata_json: string | null }>()

describe("Detail Pendaftaran (PII read)", () => {
  it("opening an application is audited with the admin, the application and its tenant", async () => {
    const s = await submit("bacasatu", "bacasatu.seller@contoh.test")
    const admin = await adminSession()
    expect((await ownerGet(`/gerai/applications/${s.applicationId}`, admin)).status).toBe(200)
    const a = await env.DB.prepare("SELECT actor_id, target_id, tenant_id FROM audit_logs WHERE action = 'application.read' ORDER BY at DESC LIMIT 1").first<{ actor_id: string; target_id: string; tenant_id: string }>()
    const app = await env.DB.prepare("SELECT tenant_id FROM tenant_applications WHERE id = ?").bind(s.applicationId).first<{ tenant_id: string }>()
    expect(a).toMatchObject({ target_id: String(s.applicationId), tenant_id: app!.tenant_id })
    expect(a!.actor_id).toBeTruthy()
  })
})

describe("Ringkasan", () => {
  it("returns KPI, a 14-day series and recent alerts without PII", async () => {
    const admin = await adminSession()
    const r = (await (await ownerGet("/overview", admin)).json()) as { data: { kpi: Record<string, unknown>; series: unknown[]; alerts: unknown[] } }
    expect(r.data.kpi).toHaveProperty("active_tenants")
    expect(r.data.kpi).toHaveProperty("pending_applications")
    expect(r.data.series).toHaveLength(14)
    expect(JSON.stringify(r.data)).not.toMatch(/@contoh\.test|08\d{8}/)
  })
})

describe("Return rate per gerai", () => {
  it("counts finished shipments of the last 30 days, with the sample size, and is null when none finished", async () => {
    const g = await approved("tingkatretur")
    const now = Date.now()
    const rate = async () => {
      const dir = (await (await ownerGet("/gerai?q=tingkatretur", g.admin)).json()) as { data: { items: Array<{ slug: string; returns: unknown }> } }
      const det = (await (await ownerGet("/gerai/tingkatretur", g.admin)).json()) as { data: { returns: unknown } }
      expect(det.data.returns).toEqual(dir.data.items[0]!.returns)
      return det.data.returns
    }
    const add = (tenant: string, rows: Array<[string, string, number]>) =>
      env.DB.batch(rows.map(([slug, status, days]) => env.DB.prepare("INSERT INTO shipment_index (tenant_id, slug, status, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, 1)").bind(tenant, slug, status, now - 60 * 86_400_000, now - days * 86_400_000)))
    await add(g.tenantId, [["rr22222", "in_transit", 1], ["rr33333", "cancelled", 1], ["rr44444", "delivered", 31]])
    expect(await rate()).toEqual({ days: 30, delivered: 0, returned: 0, rts_bps: null })
    await add(g.tenantId, [["rr55555", "delivered", 2], ["rr66666", "delivered", 29], ["rr77777", "rts_at_gerai", 1]])
    await add("gerai-lain", [["rr88888", "rts_in_transit", 1]])
    expect(await rate()).toEqual({ days: 30, delivered: 2, returned: 1, rts_bps: 3333 })
  })
})

describe("Ringkasan and Pengawasan name what is wrong", () => {
  it("an unclear shipment is a fault on the landing page and the topbar, one that waits for balance is only listed per gerai", async () => {
    const g = await approved("tertahansatu")
    const at = Date.now() - 3600_000
    await env.DB.batch(
      ["aa11111", "aa22222"].map((slug, i) =>
        env.DB.prepare("INSERT INTO shipment_index (tenant_id, slug, status, created_at, updated_at, version) VALUES (?, ?, 'provider_unpaid_hold', ?, ?, 1)").bind(g.tenantId, slug, at, at + i),
      ),
    )
    const waiting = ((await (await ownerGet("/overview", g.admin)).json()) as { data: { kpi: Record<string, unknown>; signals: Array<{ id: string }> } }).data
    expect(waiting.kpi).toMatchObject({ health: "ok", stuck_shipments: 2 })
    expect(waiting.signals.map((s) => s.id)).toEqual(["peringatan"])
    const queue = ((await (await ownerGet("/sistem/kesehatan", g.admin)).json()) as { data: { signals: Array<{ id: string; state: string; detail: string }> } }).data.signals.find((s) => s.id === "antrean")
    expect(queue).toMatchObject({ state: "attention", detail: "2 kiriman menunggu saldo Mengantar. Pemilik gerai perlu isi saldo atau membatalkannya" })
    await env.DB.prepare("UPDATE shipment_index SET status = 'reconciliation_needed' WHERE slug = 'aa22222'").run()
    const o = ((await (await ownerGet("/overview", g.admin)).json()) as { data: { kpi: Record<string, unknown>; signals: Array<{ id: string }>; unknown_signals: number; icon: { tone: string; count: number } } }).data
    const h = ((await (await ownerGet("/sistem/kesehatan", g.admin)).json()) as { data: { icon: { count: number }; signals: Array<{ state: string }> } }).data
    expect(o.kpi).toMatchObject({ health: "attention", stuck_shipments: 2 })
    // No receiver for alerts is set here either: named, though it is no fault; what was never read is counted.
    expect(o.signals.map((s) => s.id)).toEqual(["antrean", "peringatan"])
    expect(o.unknown_signals).toBeGreaterThan(0)
    expect(o.unknown_signals).toBe(h.signals.filter((s) => s.state === "unknown").length)
    expect(o.icon.count).toBe(h.icon.count)
    await env.DB.prepare("UPDATE shipment_index SET status = 'provider_unpaid_hold' WHERE slug = 'aa22222'").run()
    const q = ((await (await ownerGet("/pengawasan/antrean", g.admin)).json()) as { data: { queues: unknown[]; tenants: unknown[] } }).data
    expect(q.queues).toContainEqual({ status: "provider_unpaid_hold", n: 2 })
    expect(q.tenants).toContainEqual({ tenant_slug: "tertahansatu", tenant_name: "Berkah Jaya Cell", status: "provider_unpaid_hold", n: 2, oldest_at: at })
  })

  it("the directory filters by frozen and pending registration", async () => {
    const a = await approved("saringbeku")
    const b = await approved("saringtunda")
    await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = ?").bind(a.tenantId).run()
    await env.DB.prepare("UPDATE tenant_onboarding SET onboarding_state = 'registration_unknown' WHERE tenant_id = ?").bind(b.tenantId).run()
    const slugs = async (status: string) => ((await (await ownerGet(`/gerai?q=saring${status}`, a.admin)).json()) as { data: { items: Array<{ slug: string }> } }).data.items.map((x) => x.slug).sort()
    expect(await slugs("")).toEqual(["saringbeku", "saringtunda"])
    expect(await slugs("&status=dibekukan")).toEqual(["saringbeku"])
    expect(await slugs("&status=tertunda")).toEqual(["saringtunda"])
  })

  it("the discount list counts regular services above the partner master, never cargo", async () => {
    const g = await approved("marginsatu")
    // The mock account gets 20 % on Pos, above the 15 % master: at the partner target nothing is above it.
    await env.DB.prepare("UPDATE tenant_discount_rules SET assigned_bps = 1000 WHERE tenant_id = ? AND service_code = 'pos'").bind(g.tenantId).run()
    const count = async () => ((await (await ownerGet("/tarif/gerai", g.admin)).json()) as { data: { items: Array<{ id: string; margin_negatif: number }> } }).data.items.find((x) => x.id === g.tenantId)!.margin_negatif
    expect(await count()).toBe(0)
    await env.DB.prepare("UPDATE tenant_discount_rules SET assigned_bps = 9000 WHERE tenant_id = ? AND service_class = 'cargo'").bind(g.tenantId).run()
    expect(await count()).toBe(0)
    await env.DB.prepare("UPDATE tenant_discount_rules SET assigned_bps = 9000 WHERE tenant_id = ? AND service_code = 'JNE'").bind(g.tenantId).run()
    expect(await count()).toBe(1)
  })
})

describe("Radar Risiko COD (risk_review + recent TOTP + audited read)", () => {
  it("phone is hashed server-side; counts per tenant; the read is audited with the reason and no phone", async () => {
    const g = await approved("risikosatu")
    const key = await phoneHmac(env.AUTH_SESSION_PEPPER, canonicalPhone("0812-3456-7890")!)
    // The tenant object publishes absolute counts through its outbox; a stale version never overwrites.
    await runInDurableObject(vaultFor(env, g.tenantId), (_i: GeraiVaultDO, s) => {
      enqueueOutbox(s.storage.sql, "recipient_risk_index", key, 2, { delivered_count: 3, rts_count: 2, last_event_at: Date.now() }, 0)
      enqueueOutbox(s.storage.sql, "recipient_risk_index", key, 1, { delivered_count: 99, rts_count: 99, last_event_at: 1 }, 0)
    })
    await vaultFor(env, g.tenantId).flushOutbox(Date.now() + 1000)
    expect(await env.DB.prepare("SELECT delivered_count, rts_count, version FROM recipient_risk_index WHERE phone_hmac = ?").bind(key).first()).toEqual({ delivered_count: 3, rts_count: 2, version: 2 })
    // The test admin has no risk_review yet → 403.
    expect((await ownerPost("/pengawasan/risiko", g.admin, { phone: "0812-3456-7890", reason: "cek penerima COD" })).status).toBe(403)
    await env.DB.prepare("UPDATE super_admins SET risk_review = 1").run()
    expect((await ownerPost("/pengawasan/risiko", g.admin, { phone: "0812", reason: "cek penerima COD" })).status).toBe(422)
    expect((await ownerPost("/pengawasan/risiko", g.admin, { phone: "081234567890" })).status).toBe(422) // reason required
    const r = await ownerPost("/pengawasan/risiko", g.admin, { phone: "+62 812-3456-7890", reason: "cek penerima COD" })
    const body = (await r.json()) as { data: { items: Array<{ tenant_id: string; rts_count: number }>; total: { delivered: number; rts: number; rtsBps: number } } }
    expect(body.data.total).toEqual({ delivered: 3, rts: 2, rtsBps: 4000 })
    const audit = await lastAudit("risk.read")
    expect(audit).toMatchObject({ reason: "cek penerima COD", target_id: key.slice(0, 12) })
    expect(JSON.stringify(audit)).not.toContain("3456")
  })
})

describe("Sistem & Audit", () => {
  it("audit viewer filters and audits the read; health has no secrets", async () => {
    const admin = await adminSession()
    const r = await ownerGet("/sistem/audit?action=tenant.", admin)
    expect(r.status).toBe(200)
    const items = ((await r.json()) as { data: { items: Array<{ action: string }> } }).data.items
    expect(items.every((x) => x.action.startsWith("tenant."))).toBe(true)
    expect(await lastAudit("audit.read")).not.toBeNull()
    // Underscores are literal (escaped), not stripped: `risk_review` finds `admin.risk_review_*` only.
    const { env } = await import("cloudflare:workers")
    await env.DB.prepare("INSERT INTO audit_logs (id, at, actor_type, actor_id, action, reason) VALUES ('a-us', ?, 'system', 'x', 'admin.risk_review_grant', 'uji')").bind(Date.now()).run()
    const u = ((await (await ownerGet("/sistem/audit?action=admin.risk_review", admin)).json()) as { data: { items: Array<{ action: string }> } }).data.items
    expect(u.map((x) => x.action)).toContain("admin.risk_review_grant")
    const none = ((await (await ownerGet("/sistem/audit?action=admin.riskxreview", admin)).json()) as { data: { items: unknown[] } }).data.items
    expect(none).toEqual([])
    const h = await (await ownerGet("/sistem/kesehatan", admin)).text()
    expect(h).not.toMatch(/test-relay-secret|test-partner-secret|KEY-|MOCK-/)
  })

  it("older audit pages neither skip nor repeat rows written in the same millisecond", async () => {
    const admin = await adminSession()
    const t = Date.now() - 1000
    const ids = ["p-1", "p-2", "p-3", "p-4", "p-5"]
    await env.DB.batch(ids.map((id) => env.DB.prepare("INSERT INTO audit_logs (id, at, actor_type, actor_id, action, reason) VALUES (?, ?, 'system', 'x', 'uji.halaman', 'uji')").bind(id, t)))
    type Page = { items: Array<{ id: string; at: number }>; hasMore: boolean }
    const seen: string[] = []
    let cursor = ""
    for (let i = 0; i < 3; i++) {
      const p = ((await (await ownerGet(`/sistem/audit?action=uji.halaman&limit=2${cursor}`, admin)).json()) as { data: Page }).data
      seen.push(...p.items.map((x) => x.id))
      expect(p.hasMore).toBe(i < 2)
      cursor = `&before=${p.items.at(-1)!.at}&before_id=${p.items.at(-1)!.id}`
    }
    expect(seen).toEqual([...ids].reverse())
  })

  it("Rotasi Kunci Seller needs a reason, uses the fence and audits", async () => {
    const g = await approved("rotasiadmin")
    expect((await ownerPost("/sistem/rotasi-kunci/rotasiadmin", g.admin, {})).status).toBe(422)
    const before = await vaultFor(env, g.tenantId).connectionView(g.tenantId)
    const r = await ownerPost("/sistem/rotasi-kunci/rotasiadmin", g.admin, { reason: "dugaan kebocoran kunci" })
    expect(r.status).toBe(200)
    expect(((await r.json()) as { data: { state: string } }).data.state).toBe("rotated")
    const after = await vaultFor(env, g.tenantId).connectionView(g.tenantId)
    expect(after.ok && before.ok && after.value!.keyVersion).toBe(before.ok ? before.value!.keyVersion + 1 : -1)
    expect(await lastAudit("seller_key.rotate")).toMatchObject({ reason: "dugaan kebocoran kunci" })
  })

  it("a Rotasi Kunci that throws is audited as failed with its code, never the error text", async () => {
    const g = await approved("rotasigagal")
    // A rotation is already fenced: the route refuses by throwing.
    expect((await vaultFor(env, g.tenantId).beginKeyRotation(g.tenantId, { actorId: "sa", reason: "uji", now: Date.now() })).ok).toBe(true)
    const r = await ownerPost("/sistem/rotasi-kunci/rotasigagal", g.admin, { reason: "percobaan saat terkunci" })
    expect(r.status).toBe(409)
    const failed = await lastAudit("seller_key.rotate")
    expect(failed).toMatchObject({ reason: "percobaan saat terkunci", target_id: g.tenantId })
    expect(JSON.parse(failed!.metadata_json!)).toEqual({ state: "failed", code: "ROTATION_IN_PROGRESS" })
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'seller_key.rotate' AND tenant_id = ?").bind(g.tenantId).first<{ n: number }>())?.n).toBe(1)
  })

  it("a Rotasi Kunci that throws something else is audited as unknown/EXCEPTION, never the error text", async () => {
    const g = await approved("rotasilempar")
    // Not a refusal: the call to Mengantar itself throws, so the request may or may not have arrived.
    const spy = vi.spyOn(PartnerClient.prototype, "regenerate").mockImplementationOnce(async () => {
      throw new Error("fetch failed: https://partner.contoh.test/sellers/rahasia")
    })
    try {
      const r = await ownerPost("/sistem/rotasi-kunci/rotasilempar", g.admin, { reason: "percobaan yang terputus" })
      expect(r.status).toBe(500)
      expect(await r.text()).not.toMatch(/partner\.contoh|rahasia/)
      expect(spy).toHaveBeenCalledTimes(1)
    } finally {
      spy.mockRestore()
    }
    const rows = (await env.DB.prepare("SELECT reason, target_id, metadata_json FROM audit_logs WHERE action = 'seller_key.rotate' AND tenant_id = ?").bind(g.tenantId).all<{ reason: string; target_id: string; metadata_json: string }>()).results
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ reason: "percobaan yang terputus", target_id: g.tenantId })
    expect(JSON.parse(rows[0]!.metadata_json)).toEqual({ state: "unknown", code: "EXCEPTION" })
    expect(rows[0]!.metadata_json).not.toMatch(/partner\.contoh|rahasia|fetch failed/)
  })

  it("risk_review grant is audited and never self-service", async () => {
    const admin = await adminSession()
    const list = ((await (await ownerGet("/sistem/admin", admin)).json()) as { data: { items: Array<{ user_id: string }>; me: string } }).data
    expect((await ownerPost(`/sistem/admin/${list.me}/risk-review`, admin, { enabled: true, reason: "izin radar" })).status).toBe(409)
    // An account that is no Super Admin: refused, and no grant is recorded.
    expect((await ownerPost("/sistem/admin/bukan-admin/risk-review", admin, { enabled: true, reason: "izin radar" })).status).toBe(404)
    expect(await env.DB.prepare("SELECT 1 FROM audit_logs WHERE target_id = 'bukan-admin'").first()).toBeNull()
  })
})

describe("Profil Perusahaan (DEC-218)", () => {
  it("renders NULL until filled; validates; NPWP stored encrypted and shown masked; audit names fields only", async () => {
    const admin = await adminSession()
    const empty = ((await (await ownerGet("/sistem/profil-perusahaan", admin)).json()) as { data: { fields: Record<string, string | null>; npwpMasked: string | null } }).data
    expect(empty.fields.legal_name).toBeNull()
    expect(empty.npwpMasked).toBeNull()
    const bad = await ownerPost("/sistem/profil-perusahaan", admin, { fields: { nib: "123", support_email: "x" }, reason: "isi profil" })
    expect(bad.status).toBe(422)
    expect(((await bad.json()) as { error: { field_errors: Record<string, string> } }).error.field_errors).toMatchObject({ nib: "NIB terdiri dari 13 angka.", support_email: "Email tidak valid." })
    const okRes = await ownerPost("/sistem/profil-perusahaan", admin, { fields: { legal_name: "PT Contoh Ekspres Indonesia", nib: "1234567890123", npwp: "01.234.567.8-901.000" }, reason: "isi profil" })
    expect(okRes.status).toBe(200)
    const filled = ((await (await ownerGet("/sistem/profil-perusahaan", admin)).json()) as { data: { fields: Record<string, string | null>; npwpMasked: string } }).data
    expect(filled.fields.legal_name).toBe("PT Contoh Ekspres Indonesia")
    expect(filled.npwpMasked).toMatch(/^•+1000$/)
    const raw = await env.DB.prepare("SELECT encrypted_npwp FROM platform_legal_profile WHERE id = 1").first<{ encrypted_npwp: string }>()
    expect(raw!.encrypted_npwp).not.toContain("012345678901000")
    const audit = await lastAudit("legal_profile.update")
    expect(JSON.parse(audit!.metadata_json!)).toEqual({ fields: ["legal_name", "nib", "encrypted_npwp"] })
  })
})

describe("non-impersonation scan (DEC-209)", () => {
  it("no owner route names a shipment/payment action and owner code calls only read/admin vault RPCs", () => {
    expect(scanOwnerRoutes(ROUTES)).toEqual([])
    expect(scanOwnerRoutes([{ context: "owner", method: "POST", path: "/gerai/:slug/kiriman" }])).toHaveLength(1)
    // The source scan of owner-side modules runs in Node (scripts/ci/non-impersonation.test.mjs).
    expect(scanOwnerVaultCalls([{ path: "fixture.ts", source: "const v = vaultFor(env, id)\nawait v.payUnpaid()" }])).toHaveLength(1)
  })

  it("owner host never serves app or tenant-mutating APIs", async () => {
    for (const p of ["/api/app/settings/couriers", "/api/owner/kiriman", "/api/owner/gerai/x/kiriman"]) {
      expect((await exports.default.fetch(`http://owner.geraiexpress.localhost:8787${p}`, { method: "POST" })).status).toBe(404)
    }
  })
})
