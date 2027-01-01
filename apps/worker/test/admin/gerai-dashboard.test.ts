// `Dashboard Gerai` in the console (TASK-871, DEC-382): the figures of the gerai's own Beranda, without customer names,
// read only, audited, and never without an audit row.
import { env, SELF } from "cloudflare:test"
import { describe, expect, it } from "vitest"
import { adminSession, ownerGet } from "../onboarding/helpers"
import { tiketGerai } from "../tickets/helpers"
import { appGet } from "../webhooks/helpers"
import "../../src/index"

const OWNER = "http://owner.geraiexpress.localhost"
const audits = () => env.DB.prepare("SELECT actor_type, target_id, tenant_id FROM audit_logs WHERE action = 'tenant.dashboard.read'").all<{ actor_type: string; target_id: string; tenant_id: string }>()
type Body = { data: { name: string; slug: string; period: { preset?: string }; data: Record<string, unknown> & { kpi: { shipments: number }; recent: Array<Record<string, unknown>> } } }

describe("Dashboard Gerai", () => {
  it("shows the demo gerai's own figures without a customer name, and records the read", async () => {
    const seed = await SELF.fetch(`${OWNER}/internal/ops/seed-demo`, { method: "POST", headers: { authorization: `Bearer ${env.OPS_TOKEN}`, "content-type": "application/json" }, body: "{}" })
    expect(seed.status).toBe(201)
    const admin = await adminSession()
    const before = (await audits()).results.length
    const r = await ownerGet("/gerai/demo/dashboard?periode=30d", admin)
    expect(r.status).toBe(200)
    const b = (await r.json()) as Body
    expect(b.data.slug).toBe("demo")
    expect(b.data.data.kpi.shipments).toBeGreaterThan(0)
    expect(b.data.data.recent.length).toBeGreaterThan(0)
    for (const row of b.data.data.recent) expect(Object.keys(row).sort()).toEqual(["at", "courier", "due", "method", "payment", "slug", "status"])
    expect(b.data.data).not.toHaveProperty("topSenders")
    // `rts_returned_to_sender` is a parcel status, not a person.
    expect(JSON.stringify(b).replaceAll("rts_returned_to_sender", "")).not.toMatch(/recipient|sender|phone/i)
    const { results } = await audits()
    expect(results).toHaveLength(before + 1)
    expect(results.at(-1)).toMatchObject({ actor_type: "super_admin", tenant_id: results.at(-1)!.target_id })
  })

  it("is closed to a gerai owner and refuses an unknown gerai or period without an audit row", async () => {
    const t = await tiketGerai("dasborsatu")
    expect((await appGet("/gerai/dasborsatu/dashboard", t.cookie)).status).toBe(404)
    expect((await ownerGet("/gerai/dasborsatu/dashboard", t.cookie)).status).toBeGreaterThanOrEqual(401)
    const admin = await adminSession()
    const before = (await audits()).results.length
    expect((await ownerGet("/gerai/tidakada/dashboard", admin)).status).toBe(404)
    expect((await ownerGet("/gerai/dasborsatu/dashboard?dari=2025-01-01&sampai=2026-01-01", admin)).status).toBe(422)
    expect((await audits()).results).toHaveLength(before)
  })

  it("shows nothing when the read cannot be recorded", async () => {
    await tiketGerai("dasbordua")
    const admin = await adminSession()
    await env.DB.prepare("CREATE TRIGGER dasbor_uji BEFORE INSERT ON audit_logs WHEN NEW.action = 'tenant.dashboard.read' BEGIN SELECT RAISE(ABORT, 'uji'); END").run()
    try {
      const r = await ownerGet("/gerai/dasbordua/dashboard", admin)
      expect(r.status).toBe(500)
      expect(await r.text()).not.toContain("kpi")
    } finally {
      await env.DB.prepare("DROP TRIGGER dasbor_uji").run()
    }
  })
})
