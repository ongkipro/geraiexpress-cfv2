// DEC-392: the REST API and MCP of a gerai are off until Super Admin turns them on (TOTP + reason, audited).
import { env, exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { adminSession, ownerPost } from "../onboarding/helpers"
import { APP, OWNER_PASSWORD, appGet, appPost, seedConnected } from "../webhooks/helpers"

const mcp = (token: string) =>
  exports.default.fetch(`${APP}/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })
const areas = (token: string) => exports.default.fetch(`${APP}/api/v1/areas?q=tebet`, { headers: { authorization: `Bearer ${token}` } })
const shown = async (cookie: string) => ((await (await appGet("/workspace", cookie)).json()) as { data: { hints: { api: boolean } } }).data.hints.api

describe("API gerai: mati dari awal, dinyalakan Super Admin", () => {
  it("a new gerai has it off, on opens keys and menu, off stops a live key at once and on brings it back", async () => {
    const admin = await adminSession()
    const t = await seedConnected("apisaklar", { api: false })
    const key = { password: OWNER_PASSWORD, name: "Toko Online", scopes: ["rates:read"] }
    expect(await shown(t.cookie)).toBe(false)
    const refused = await appPost("/api-keys", t.cookie, key)
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe("API_DISABLED")

    expect((await ownerPost("/gerai/apisaklar/api", admin, { enabled: true })).status).toBe(422)
    expect((await ownerPost("/gerai/apisaklar/api", admin, { reason: "permintaan pemilik" })).status).toBe(422)
    expect((await ownerPost("/gerai/tidak-ada/api", admin, { enabled: true, reason: "permintaan pemilik" })).status).toBe(404)
    expect((await ownerPost("/gerai/apisaklar/api", admin, { enabled: true, reason: "permintaan pemilik" })).status).toBe(200)
    expect(await shown(t.cookie)).toBe(true)
    const made = await appPost("/api-keys", t.cookie, key)
    expect(made.status).toBe(201)
    const { token } = ((await made.json()) as { data: { token: string } }).data
    expect([(await areas(token)).status, (await mcp(token)).status]).toEqual([200, 200])

    expect((await ownerPost("/gerai/apisaklar/api", admin, { enabled: false, reason: "tidak dipakai lagi" })).status).toBe(200)
    expect([(await areas(token)).status, (await mcp(token)).status]).toEqual([403, 403])
    expect((await areas("gx_live_" + "a".repeat(43))).status).toBe(401)
    expect((await ownerPost("/gerai/apisaklar/api", admin, { enabled: true, reason: "dipakai lagi" })).status).toBe(200)
    expect((await areas(token)).status).toBe(200)
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'tenant.api' AND tenant_id = ?").bind(t.tenantId).first<{ n: number }>())!.n).toBe(3)
  })

  it("the gerai cannot turn it on itself", async () => {
    const t = await seedConnected("apisendiri", { api: false })
    expect((await ownerPost("/gerai/apisendiri/api", t.cookie, { enabled: true, reason: "mau sendiri" })).status).toBeGreaterThanOrEqual(401)
    expect((await env.DB.prepare("SELECT api_enabled AS n FROM tenants WHERE id = ?").bind(t.tenantId).first<{ n: number }>())!.n).toBe(0)
  })
})
