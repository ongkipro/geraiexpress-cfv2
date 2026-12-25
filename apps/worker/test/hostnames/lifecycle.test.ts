// TASK-505 custom-domain lifecycle (spec 11 §5–7) with a mocked Cloudflare for SaaS API and an injected clock:
// request → create before CNAME (queue, 15/min) → poll → HMAC probe → active + routing; poll cadence; 7-day reaper;
// quota alert at 80 %; Pro gate, platform names, one domain per gerai, root + www; remedies; Kasir 403.
import { env, exports } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { probeSignature } from "../../src/host/classify"
import { mayPointHere, mockDns, dnsClient } from "../../src/hostnames/dns"
import { CfError, mockCf, saasClient, type SaasClient } from "../../src/hostnames/cloudflare"
import { checkQuota, createAtCloudflare, planDomain, pollHosts, POLL_EVERY_MS, primaryHost, purgeDomain, purgeHost, reapHosts, REAP_AFTER_MS, refreshHost, releaseAt, remedyOf, requestDomain, type DomainRow } from "../../src/hostnames/service"
import { appGet, appPost, seedConnected } from "../webhooks/helpers"
import { checkoutGerai } from "../dispatch/helpers"

beforeEach(async () => {
  mockCf.reset()
  mockDns.reset()
  hostCache.clear()
  await env.DB.prepare("DELETE FROM auth_throttle WHERE key = 'cf-saas-issue'").run()
})

/** A probe that answers like this deployment would (HMAC) for the given hosts, 404 otherwise. */
const probeVia = (reachable: Set<string>) => async (url: string) => {
  const u = new URL(url)
  if (!reachable.has(u.hostname)) return new Response("nope", { status: 404 })
  return new Response(await probeSignature(env.PROBE_SECRET, u.hostname, u.pathname.split("/").pop()!))
}
const wrongProbe = async () => new Response("0".repeat(64))

async function pro(slug: string, enabled = true) {
  const t = await checkoutGerai(slug)
  await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at, activated_at) VALUES (?1, ?2, 'platform_subdomain', 'active', 1, 1)").bind(`${slug}.geraimitra.localhost`, t.tenantId).run()
  if (enabled) await env.DB.prepare("UPDATE tenants SET custom_domain_enabled = 1 WHERE id = ?").bind(t.tenantId).run()
  return t
}
const row = (h: string) => env.DB.prepare("SELECT * FROM tenant_hostnames WHERE hostname = ?").bind(h).first<DomainRow & { routing_version?: number }>()
const rv = (tenantId: string) => env.DB.prepare("SELECT routing_version FROM tenants WHERE id = ?").bind(tenantId).first<{ routing_version: number }>().then((r) => r!.routing_version)
const site = (host: string, path = "/") => exports.default.fetch(`http://${host}${path}`, { headers: { host, "cf-connecting-ip": "198.51.100.7" }, redirect: "manual" })

describe("custom domain lifecycle", () => {
  it("planDomain: normalises, refuses platform names, root → root + www, www/subdomain branches", () => {
    const e = { TENANT_ZONE: "geraimitra.localhost", PLATFORM_APEX: "geraiexpress.localhost" }
    expect(planDomain(e, "  https://Kirim.TokoBudi.id/ ", null)).toEqual({ hosts: [{ hostname: "kirim.tokobudi.id", role: "primary" }], branch: "subdomain" })
    expect(planDomain(e, "tokobudi.id", null)).toEqual({ hosts: [{ hostname: "tokobudi.id", role: "primary" }, { hostname: "www.tokobudi.id", role: "redirect" }], branch: "root_primary" })
    expect(planDomain(e, "tokobudi.co.id", "www_primary")).toEqual({ hosts: [{ hostname: "www.tokobudi.co.id", role: "primary" }], branch: "www_primary" })
    expect(planDomain(e, "www.tokobudi.co.id", null).branch).toBe("www_primary")
    expect(planDomain(e, "kirim.tokobudi.co.id", null).branch).toBe("subdomain")
    for (const bad of ["budi.geraimitra.com", "geraimitra.com", "app.geraiexpress.com", "x.geraimitra.localhost", "127.0.0.1", "tokobudi", "", "xn--mnchen-3ya.de"]) expect(() => planDomain(e, bad, null), bad).toThrow()
  })

  it("request → create at Cloudflare first (queue) → pending 404 → active+ssl → probe → active, routing bump, canonical switch", async () => {
    const t = await pro("cdhidup")
    const r = await appPost("/custom-domain", t.cookie, { hostname: "kirim.tokohidup.id" })
    expect(r.status).toBe(201)
    let h = (await row("kirim.tokohidup.id"))!
    expect(h.state).toBe("pending")
    // The queue may or may not have run yet; run the create step explicitly (idempotent).
    await createAtCloudflare(env, "kirim.tokohidup.id", Date.now())
    await createAtCloudflare(env, "kirim.tokohidup.id", Date.now())
    expect(mockCf.calls.filter((c) => c.startsWith("create")).length).toBe(1)
    h = (await row("kirim.tokohidup.id"))!
    expect(h.cf_custom_hostname_id).toBeTruthy()
    expect(JSON.parse(h.dns_records_json!).ownership.name).toBe("_cf-custom-hostname.kirim.tokohidup.id")
    // Pending host: every path but the probe is a neutral 404.
    expect((await site("kirim.tokohidup.id")).status).toBe(404)
    const view = (await (await appGet("/custom-domain", t.cookie)).json()) as { data: { cnameTarget: string; domains: Array<{ state: string; remedy: { code: string } }> } }
    expect(view.data.cnameTarget).toBe("cname.geraimitra.localhost")
    expect(view.data.domains[0]!.remedy.code).toBe("dns")

    const before = await rv(t.tenantId)
    const now = Date.now()
    // Cloudflare active but the host does not reach us → stays pending, remedy "probe".
    mockCf.advance("kirim.tokohidup.id", "active", "active")
    await refreshHost(env, "kirim.tokohidup.id", now, { probeFetch: wrongProbe })
    h = (await row("kirim.tokohidup.id"))!
    expect(h.state).toBe("pending")
    expect(remedyOf(h)!.code).toBe("probe")
    expect(await primaryHost(env, t.tenantId, "cdhidup")).toBe("cdhidup.geraimitra.localhost")
    // Probe matches → active.
    await refreshHost(env, "kirim.tokohidup.id", now + 1, { probeFetch: probeVia(new Set(["kirim.tokohidup.id"])) })
    h = (await row("kirim.tokohidup.id"))!
    expect(h.state).toBe("active")
    expect(h.probe_ok_at).toBe(now + 1)
    expect(await rv(t.tenantId)).toBe(before + 1)
    expect(await primaryHost(env, t.tenantId, "cdhidup")).toBe("kirim.tokohidup.id")
    hostCache.clear()
    const home = await site("kirim.tokohidup.id", "/")
    expect(home.status).toBe(200)
    expect(await home.text()).toContain('rel="canonical" href="https://kirim.tokohidup.id/"')
    // The platform subdomain keeps working and points canonical at the custom host.
    expect(await (await site("cdhidup.geraimitra.localhost", "/")).text()).toContain('href="https://kirim.tokohidup.id/"')
  })

  it("root_primary: www redirects to the root once active; one domain per gerai; taken by another gerai; Pro gate; Kasir 403", async () => {
    const a = await pro("cdakar")
    expect((await appPost("/custom-domain", a.cookie, { hostname: "tokoakar.id" })).status).toBe(201)
    expect((await appPost("/custom-domain", a.cookie, { hostname: "lain.tokoakar.id" })).status).toBe(409)
    const b = await pro("cdlain")
    const taken = await appPost("/custom-domain", b.cookie, { hostname: "www.tokoakar.id" })
    expect(taken.status).toBe(409)
    expect(((await taken.json()) as { error: { message: string } }).error.message).toBe("Domain ini sudah dipakai gerai lain.")
    const free = await pro("cdgratis", false)
    expect((await appPost("/custom-domain", free.cookie, { hostname: "tokogratis.id" })).status).toBe(403)
    const kasir = await seedConnected("cdkasir", { role: "cashier" })
    expect((await appGet("/custom-domain", kasir.cookie)).status).toBe(403)

    for (const h of ["tokoakar.id", "www.tokoakar.id"]) {
      await createAtCloudflare(env, h, Date.now())
      mockCf.advance(h, "active", "active")
      await refreshHost(env, h, Date.now(), { probeFetch: probeVia(new Set(["tokoakar.id", "www.tokoakar.id"])) })
    }
    hostCache.clear()
    const w = await site("www.tokoakar.id", "/lacak?q=ABC")
    expect(w.status).toBe(301)
    expect(w.headers.get("location")).toBe("https://tokoakar.id/lacak?q=ABC")
    expect((await site("tokoakar.id", "/")).status).toBe(200)
  })

  it("poll cadence: only hosts not checked for ~10 min are polled; a probe failure on an active host alerts after 3", async () => {
    const t = await pro("cdpoll")
    await appPost("/custom-domain", t.cookie, { hostname: "kirim.tokopoll.id" })
    await createAtCloudflare(env, "kirim.tokopoll.id", Date.now())
    const t0 = Date.now()
    await env.DB.prepare("UPDATE tenant_hostnames SET last_checked_at = ? WHERE hostname = 'kirim.tokopoll.id'").bind(t0).run()
    const id = (await row("kirim.tokopoll.id"))!.cf_custom_hostname_id!
    mockCf.calls = []
    await pollHosts(env, t0 + 5 * 60_000, wrongProbe)
    expect(mockCf.calls).not.toContain(`get ${id}`)
    expect((await row("kirim.tokopoll.id"))!.last_checked_at).toBe(t0)
    await pollHosts(env, t0 + POLL_EVERY_MS, wrongProbe)
    expect(mockCf.calls.filter((c) => c === `get ${id}`).length).toBe(1)
    expect((await row("kirim.tokopoll.id"))!.last_checked_at).toBe(t0 + POLL_EVERY_MS)
    // Active host failing its probe 3× in a row raises one alert (deduped key).
    mockCf.advance("kirim.tokopoll.id", "active", "active")
    await refreshHost(env, "kirim.tokopoll.id", t0 + POLL_EVERY_MS * 2, { probeFetch: probeVia(new Set(["kirim.tokopoll.id"])) })
    expect((await row("kirim.tokopoll.id"))!.state).toBe("active")
    for (let i = 3; i <= 5; i++) await refreshHost(env, "kirim.tokopoll.id", t0 + POLL_EVERY_MS * i, { probeFetch: wrongProbe })
    expect((await row("kirim.tokopoll.id"))!.probe_failures).toBe(3)
    expect(await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = 'hostname_probe.kirim.tokopoll.id'").first()).toMatchObject({ count: 1 })
    // Customer removed the CNAME: Cloudflare reports moved → stops routing.
    mockCf.advance("kirim.tokopoll.id", "moved", "active")
    await refreshHost(env, "kirim.tokopoll.id", t0 + POLL_EVERY_MS * 6, { probeFetch: wrongProbe })
    expect((await row("kirim.tokopoll.id"))!.state).toBe("moved")
    hostCache.clear()
    expect((await site("kirim.tokopoll.id")).status).toBe(404)
  })

  it("a host whose create message was lost is queued again by the poll after 10 minutes; a 429 from Cloudflare is not a refusal", async () => {
    const t = await pro("cdhilang")
    const t0 = Date.now()
    const add = (h: string, state: string, at: number) =>
      env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, ssl_method, created_at, state_changed_at, probe_failures) VALUES (?, ?, 'custom', 'primary', ?, 'http', ?, ?, 0)").bind(h, t.tenantId, state, at, at).run()
    await add("hilang.tokopoll.id", "pending", t0 - POLL_EVERY_MS)
    await add("baru.tokopoll.id", "pending", t0 - POLL_EVERY_MS + 1)
    await add("ditolak.tokopoll.id", "failed", t0 - POLL_EVERY_MS)
    const sent: Array<{ kind: string; hostname: string }> = []
    await pollHosts({ ...env, HOSTNAME_QUEUE: { send: async (m: (typeof sent)[number]) => void sent.push(m) } } as unknown as Env, t0, wrongProbe)
    const mine = sent.map((m) => m.hostname)
    expect(sent).toContainEqual({ kind: "create", hostname: "hilang.tokopoll.id" })
    expect(mine).not.toContain("baru.tokopoll.id")
    expect(mine).not.toContain("ditolak.tokopoll.id")
    const busy = { create: async () => Promise.reject(new CfError(429, [], "rate limited")) } as unknown as SaasClient
    await expect(createAtCloudflare(env, "hilang.tokopoll.id", t0, busy)).rejects.toThrow("rate limited")
    expect((await row("hilang.tokopoll.id"))!.state).toBe("pending")
    const removed: string[] = []
    // Two deliveries of one create: the other stored its id while ours was refused as a duplicate.
    const duplicate = {
      create: async () => {
        await env.DB.prepare("UPDATE tenant_hostnames SET cf_custom_hostname_id = 'cf-lain' WHERE hostname = 'hilang.tokopoll.id'").run()
        throw new CfError(409, [1406], "Duplicate custom hostname found.")
      },
      find: async () => ({ id: "cf-lain", hostname: "hilang.tokopoll.id", status: "pending", ssl: { status: "initializing", method: "http" } }),
      remove: async (id: string) => void removed.push(id),
    } as unknown as SaasClient
    expect(await createAtCloudflare(env, "hilang.tokopoll.id", t0, duplicate)).toBe("skipped")
    expect(removed).toEqual([])
    expect(await row("hilang.tokopoll.id")).toMatchObject({ state: "pending", cf_custom_hostname_id: "cf-lain", verification_errors_json: null })
  })

  it("a create whose reply was lost takes over the hostname already in our zone; one held elsewhere is refused", async () => {
    const t = await pro("cdbalas")
    const at = Date.now()
    const add = (h: string) =>
      env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, ssl_method, created_at, state_changed_at, probe_failures) VALUES (?, ?, 'custom', 'primary', 'pending', 'http', ?, ?, 0)").bind(h, t.tenantId, at, at).run()
    const removed: string[] = []
    const cf = (found: (h: string) => Promise<unknown>) =>
      ({ create: async () => Promise.reject(new CfError(409, [1406], "Duplicate custom hostname found.")), find: found, remove: async (id: string) => void removed.push(id) }) as unknown as SaasClient
    const mine = async (hostname: string) => ({ id: `cf-${hostname}`, hostname, status: "pending", ssl: { status: "pending_validation", method: "http", validation_records: [] } })
    await add("balas.tokobalas.id")
    // The lookup fails: the message is delivered again and the row stays as it was.
    await expect(createAtCloudflare(env, "balas.tokobalas.id", at, cf(async () => Promise.reject(new CfError(503, [], "unavailable"))))).rejects.toThrow("unavailable")
    expect((await row("balas.tokobalas.id"))!.state).toBe("pending")
    expect(await createAtCloudflare(env, "balas.tokobalas.id", at, cf(mine))).toBe("created")
    expect(await row("balas.tokobalas.id")).toMatchObject({ state: "pending", cf_custom_hostname_id: "cf-balas.tokobalas.id", verification_errors_json: null })
    await add("orang.tokobalas.id")
    expect(await createAtCloudflare(env, "orang.tokobalas.id", at, cf(async () => null))).toBe("skipped")
    expect(await row("orang.tokobalas.id")).toMatchObject({ state: "failed", cf_custom_hostname_id: null })
    // Removed by the owner while the lookup ran: no row holds the id, so it is deleted at Cloudflare.
    await add("batal.tokobalas.id")
    const late = async (h: string) => {
      await env.DB.prepare("UPDATE tenant_hostnames SET state = 'purged' WHERE hostname = ?").bind(h).run()
      return mine(h)
    }
    expect(await createAtCloudflare(env, "batal.tokobalas.id", at, cf(late))).toBe("skipped")
    expect(removed).toEqual(["cf-batal.tokobalas.id"])
  })

  it("reaper: pending/failed ≥ 7 days and moved are deleted at Cloudflare and purged; younger pending and active stay", async () => {
    const t = await pro("cdreap")
    const t0 = Date.now()
    await appPost("/custom-domain", t.cookie, { hostname: "lama.tokoreap.id" })
    await createAtCloudflare(env, "lama.tokoreap.id", t0)
    await env.DB.prepare("UPDATE tenant_hostnames SET state_changed_at = ? WHERE hostname = 'lama.tokoreap.id'").bind(t0 + 6 * 86_400_000 - REAP_AFTER_MS).run()
    const u = await pro("cdbaru")
    await appPost("/custom-domain", u.cookie, { hostname: "baru.tokoreap.id" })
    await createAtCloudflare(env, "baru.tokoreap.id", t0)
    const idOld = (await row("lama.tokoreap.id"))!.cf_custom_hostname_id!
    // Six days later: only the 7-day-old pending host goes; the 6-day-old one stays.
    const reaped = await reapHosts(env, t0 + 6 * 86_400_000)
    expect(reaped).toContain("lama.tokoreap.id")
    expect(reaped).not.toContain("baru.tokoreap.id")
    expect(mockCf.calls).toContain(`delete ${idOld}`)
    expect(mockCf.hosts.has(idOld)).toBe(false)
    expect((await row("lama.tokoreap.id"))!.state).toBe("purged")
    expect((await row("baru.tokoreap.id"))!.state).toBe("pending")
    // A purged name can be requested again (row reused).
    expect((await appPost("/custom-domain", t.cookie, { hostname: "lama.tokoreap.id" })).status).toBe(201)
  })

  it("quota: snapshot stored daily; alert at ≥ 80 % of allocated, not below", async () => {
    mockCf.quota.allocated = 10
    const sent: string[] = []
    const hook = async (_u: RequestInfo | URL, init?: RequestInit) => (sent.push(String(init?.body)), new Response("ok"))
    const envWithHook = { ...env, ALERT_WEBHOOK_URL: "https://alerts.test/hook" } as Env
    for (let i = 0; i < 7; i++) mockCf.hosts.set(`q${i}`, { id: `q${i}`, hostname: `q${i}.test`, status: "active", ssl: { status: "active", method: "http" } })
    let q = await checkQuota(envWithHook, Date.now(), undefined, hook as typeof fetch)
    expect(q).toEqual({ used: 7, allocated: 10, alerted: false })
    mockCf.hosts.set("q7", { id: "q7", hostname: "q7.test", status: "active", ssl: { status: "active", method: "http" } })
    q = await checkQuota(envWithHook, Date.now(), undefined, hook as typeof fetch)
    expect(q.alerted).toBe(true)
    expect(sent.join()).toContain("8/10")
    expect(await env.DB.prepare("SELECT used, allocated FROM custom_hostname_quota WHERE id = 1").first()).toEqual({ used: 8, allocated: 10 })
  })

  it("issuance is throttled to 15 per minute (queue retries the rest)", async () => {
    const t = await pro("cdantre")
    const now = Date.now()
    const out: string[] = []
    for (let i = 0; i < 17; i++) {
      const h = `k${i}.tokoantre.id`
      await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, ssl_method, created_at, state_changed_at) VALUES (?, ?, 'custom', 'primary', 'pending', 'http', ?, ?)").bind(h, t.tenantId, now, now).run()
      out.push(await createAtCloudflare(env, h, now))
    }
    // Queue consumers from earlier tests may still take a slot of the same per-minute budget: never more than 15.
    const created = out.filter((x) => x === "created").length
    expect(created).toBeLessThanOrEqual(15)
    expect(created).toBeGreaterThanOrEqual(12)
    expect(out.slice(-2)).toEqual(["throttled", "throttled"])
  })

  it("Periksa Lagi restarts validation with PATCH; switching to TXT shows TXT records; remove deletes at Cloudflare", async () => {
    const t = await pro("cdcek")
    await appPost("/custom-domain", t.cookie, { hostname: "kirim.tokocek.id" })
    await createAtCloudflare(env, "kirim.tokocek.id", Date.now())
    mockCf.calls = []
    const r = await appPost("/custom-domain/check", t.cookie, { method: "txt" })
    expect(r.status).toBe(200)
    expect(mockCf.calls.some((c) => c.startsWith("patch") && c.endsWith(" txt"))).toBe(true)
    const v = (await r.json()) as { data: { domains: Array<{ sslMethod: string; records: { ssl: Array<{ txt_name: string }> } }> } }
    expect(v.data.domains[0]!.sslMethod).toBe("txt")
    expect(v.data.domains[0]!.records.ssl[0]!.txt_name).toBe("_acme-challenge.kirim.tokocek.id")
    expect((await appPost("/custom-domain/remove", t.cookie, { confirm: "salah.id" })).status).toBe(422)
    const id = (await row("kirim.tokocek.id"))!.cf_custom_hostname_id!
    expect((await appPost("/custom-domain/remove", t.cookie, { confirm: "kirim.tokocek.id" })).status).toBe(200)
    expect(mockCf.hosts.has(id)).toBe(false)
    expect((await row("kirim.tokocek.id"))!.state).toBe("purged")
  })

  it("a moved host recovers through the real probe path (classify answers it again)", async () => {
    const t = await pro("cdpulih")
    await appPost("/custom-domain", t.cookie, { hostname: "kirim.tokopulih.id" })
    await createAtCloudflare(env, "kirim.tokopulih.id", Date.now())
    // The probe goes through the Worker itself (no shortcut): the host must be probe-able in its current state.
    const viaWorker = async (url: string) => {
      const u = new URL(url)
      return exports.default.fetch(`http://${u.hostname}${u.pathname}`, { headers: { host: u.hostname } })
    }
    mockCf.advance("kirim.tokopulih.id", "active", "active")
    await refreshHost(env, "kirim.tokopulih.id", Date.now(), { probeFetch: viaWorker })
    expect((await row("kirim.tokopulih.id"))!.state).toBe("active")
    mockCf.advance("kirim.tokopulih.id", "moved", "active")
    await refreshHost(env, "kirim.tokopulih.id", Date.now(), { probeFetch: viaWorker })
    expect((await row("kirim.tokopulih.id"))!.state).toBe("moved")
    hostCache.clear()
    mockCf.advance("kirim.tokopulih.id", "active", "active")
    await refreshHost(env, "kirim.tokopulih.id", Date.now(), { probeFetch: viaWorker })
    expect((await row("kirim.tokopulih.id"))!.state).toBe("active")
  })

  it("root_primary: www never 301s to the platform subdomain before the root is active; deleting one deletes both", async () => {
    const t = await pro("cdsetengah")
    await appPost("/custom-domain", t.cookie, { hostname: "tokosetengah.id" })
    for (const h of ["tokosetengah.id", "www.tokosetengah.id"]) await createAtCloudflare(env, h, Date.now())
    mockCf.advance("www.tokosetengah.id", "active", "active")
    await refreshHost(env, "www.tokosetengah.id", Date.now(), { probeFetch: probeVia(new Set(["www.tokosetengah.id"])) })
    hostCache.clear()
    const w = await site("www.tokosetengah.id", "/")
    expect(w.status).toBe(200)
    // Reaping the stale root purges the www twin too (no orphan the owner cannot remove).
    await env.DB.prepare("UPDATE tenant_hostnames SET state_changed_at = ? WHERE hostname = 'tokosetengah.id'").bind(Date.now() - REAP_AFTER_MS - 1).run()
    await reapHosts(env, Date.now())
    expect((await row("www.tokosetengah.id"))!.state).toBe("purged")
  })

  describe("a domain that may belong to someone else needs a TXT proof before it goes live (F1)", () => {
    type Proof = { name: string; value: string; reason: string; verified_at: number | null }
    const proof = async (h: string) => (JSON.parse((await row(h))!.dns_records_json ?? "{}") as { owner_proof?: Proof }).owner_proof
    const add = async (t: { cookie: string }, hostname: string) => expect((await appPost("/custom-domain", t.cookie, { hostname })).status).toBe(201)
    const ready = async (h: string) => (await createAtCloudflare(env, h, Date.now()), mockCf.advance(h, "active", "active"))
    /** Everything the lingering CNAME proves is true: Cloudflare is ready and the host answers the probe. */
    const poll = (h: string) => refreshHost(env, h, Date.now(), { probeFetch: probeVia(new Set([h])) })

    it("a name another gerai gave up stays closed until its owner's TXT is there, also after removing and adding it again", async () => {
      const a = await pro("cdasal")
      await add(a, "kirim.tokoasal.id")
      await ready("kirim.tokoasal.id")
      expect((await poll("kirim.tokoasal.id"))!.state).toBe("active")
      expect(await proof("kirim.tokoasal.id")).toBeUndefined() // an honest first owner is asked for nothing
      await purgeHost(env, "kirim.tokoasal.id", Date.now())

      const b = await pro("cdserobot")
      for (let round = 0; round < 2; round++) {
        await add(b, "kirim.tokoasal.id")
        await ready("kirim.tokoasal.id")
        expect((await poll("kirim.tokoasal.id"))!.state).toBe("pending")
        expect(await proof("kirim.tokoasal.id")).toMatchObject({ name: "_geraiexpress.kirim.tokoasal.id", reason: "held", verified_at: null })
        hostCache.clear()
        expect((await site("kirim.tokoasal.id")).status).toBe(404)
        if (round === 0) await purgeHost(env, "kirim.tokoasal.id", Date.now())
      }
      const view = (await (await appGet("/custom-domain", b.cookie)).json()) as { data: { domains: Array<{ remedy: { code: string; text: string }; records: { owner_proof: Proof } }> } }
      expect(view.data.domains[0]!.remedy).toMatchObject({ code: "owner_txt", text: expect.stringContaining("TXT _geraiexpress") })
      expect(view.data.domains[0]!.records.owner_proof.value).toMatch(/^geraiexpress-verify=[0-9a-f]{64}$/)

      // The value of the first owner proves nothing for the second; a failed lookup proves nothing either.
      const right = (await proof("kirim.tokoasal.id"))!.value
      mockDns.records.set("TXT _geraiexpress.kirim.tokoasal.id", [`geraiexpress-verify=${"0".repeat(64)}`])
      expect((await poll("kirim.tokoasal.id"))!.state).toBe("pending")
      mockDns.records.set("TXT _geraiexpress.kirim.tokoasal.id", ["v=spf1 -all", right])
      mockDns.fail = true
      expect((await poll("kirim.tokoasal.id"))!.state).toBe("pending")
      mockDns.fail = false
      expect((await poll("kirim.tokoasal.id"))!.state).toBe("active")
      // Found once is enough: the record may be deleted afterwards.
      mockDns.reset()
      expect((await poll("kirim.tokoasal.id"))!.state).toBe("active")

      // Another gerai's proof has another value.
      await purgeHost(env, "kirim.tokoasal.id", Date.now())
      await add(a, "kirim.tokoasal.id")
      expect((await proof("kirim.tokoasal.id"))!.value).not.toBe(right)
    })

    it("a name whose DNS already leads here, or cannot be read, needs the proof; any other address does not", async () => {
      const t = await pro("cdsudah")
      const at = async (h: string, ips: string[]) => {
        mockDns.records.set(`A ${h}`, ips)
        await add(t, h)
        const p = await proof(h)
        await purgeHost(env, h, Date.now())
        return p?.reason
      }
      expect(await at("a.tokosudah.id", ["104.21.7.9"])).toBe("dns")
      expect(await at("b.tokosudah.id", ["203.0.113.9", "172.67.1.2"])).toBe("dns")
      expect(await at("c.tokosudah.id", ["203.0.113.9"])).toBeUndefined()
      expect(await at("d.tokosudah.id", [])).toBeUndefined()
      mockDns.fail = true
      expect(await at("e.tokosudah.id", [])).toBe("dns")
      mockDns.fail = false
      // Removing it and pointing the DNS away in between does not drop the debt.
      expect(await at("a.tokosudah.id", [])).toBe("dns")
    })

    it("root + www share one record at the root name, also when only www leads here", async () => {
      const t = await pro("cdduasatu")
      mockDns.records.set("A www.tokoduasatu.id", ["104.16.0.1"])
      await add(t, "tokoduasatu.id")
      const p = (await proof("tokoduasatu.id"))!
      expect(p.name).toBe("_geraiexpress.tokoduasatu.id")
      expect(await proof("www.tokoduasatu.id")).toEqual(p)
      mockDns.records.set(`TXT ${p.name}`, [p.value])
      for (const h of ["tokoduasatu.id", "www.tokoduasatu.id"]) {
        await ready(h)
        expect((await poll(h))!.state).toBe("active")
      }
    })

    it("a TXT found by one check is not lost to a slower check that read before it was there", async () => {
      const t = await pro("cdsusul")
      mockDns.records.set("A kirim.tokosusul.id", ["104.16.0.1"])
      await add(t, "kirim.tokosusul.id")
      await ready("kirim.tokosusul.id")
      const p = (await proof("kirim.tokosusul.id"))!
      const slow = {
        query: async () => {
          mockDns.records.set(`TXT ${p.name}`, [p.value])
          expect((await poll("kirim.tokosusul.id"))!.state).toBe("active")
          return []
        },
      }
      await refreshHost(env, "kirim.tokosusul.id", Date.now(), { probeFetch: probeVia(new Set(["kirim.tokosusul.id"])), dns: slow })
      expect(await row("kirim.tokosusul.id")).toMatchObject({ state: "active" })
      expect(await proof("kirim.tokosusul.id")).toEqual({ ...p, verified_at: expect.any(Number) })
    })

    it("a name another gerai took and gave up during the check is not handed over without a proof", async () => {
      const a = await pro("cdsela")
      const b = await pro("cdselb")
      const dns = {
        query: async () => {
          await env.DB.prepare("INSERT OR IGNORE INTO tenant_hostnames (hostname, tenant_id, kind, role, state, created_at) VALUES ('kirim.tokosela.id', ?, 'custom', 'primary', 'purged', 1)").bind(a.tenantId).run()
          return []
        },
      }
      await expect(requestDomain(env, b.tenantId, "kirim.tokosela.id", null, Date.now(), dns)).rejects.toMatchObject({ code: "DOMAIN_TAKEN" })
      expect(await row("kirim.tokosela.id")).toMatchObject({ tenant_id: a.tenantId, state: "purged" })
    })

    it("asks DNS over HTTPS as documented, joins split TXT strings, and never reads a failure as no record", async () => {
      const asked: string[] = []
      const via = (body: unknown, status = 200) =>
        dnsClient({ GX_ENV: "production", CF_SAAS_ZONE_ID: "0".repeat(32) } as unknown as Env, (async (u: string, init: RequestInit) => (asked.push(`${u} ${new Headers(init.headers).get("accept")}`), Response.json(body, { status }))) as unknown as typeof fetch)
      expect(await via({ Status: 0, Answer: [{ type: 5, data: "x.contoh.id." }, { type: 16, data: '"geraiexpress-" "verify=ab"' }] }).query("_geraiexpress.contoh.id", "TXT")).toEqual(["geraiexpress-verify=ab"])
      expect(asked).toEqual(["https://cloudflare-dns.com/dns-query?name=_geraiexpress.contoh.id&type=TXT application/dns-json"])
      expect(await mayPointHere(via({ Status: 0, Answer: [{ type: 5, data: "cname.geraimitra.com." }, { type: 1, data: "188.114.96.3" }] }), "contoh.id")).toBe(true)
      expect(await mayPointHere(via({ Status: 3 }), "contoh.id")).toBe(false)
      expect(await mayPointHere(via({ Status: 2 }), "contoh.id")).toBe(true)
      expect(await mayPointHere(via({}, 503), "contoh.id")).toBe(true)
    })
  })

  describe("an answer from Cloudflare never lands on a registration made since (F4)", () => {
    /** The first gerai removes the name while Cloudflare is asked, and a second one registers it. */
    async function handover(first: string, second: string, h: string) {
      const a = await pro(first)
      const b = await pro(second)
      const old = Date.now() - 60_000
      await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, ssl_method, cf_custom_hostname_id, created_at, state_changed_at, probe_failures) VALUES (?, ?, 'custom', 'primary', 'pending', 'http', NULL, ?, ?, 0)").bind(h, a.tenantId, old, old).run()
      const change = async () => {
        await env.DB.prepare("UPDATE tenant_hostnames SET state = 'purged', cf_custom_hostname_id = NULL WHERE hostname = ?").bind(h).run()
        // Written straight to the table: the queue must not create it in the middle of the test.
        await env.DB.prepare("UPDATE tenant_hostnames SET tenant_id = ?, state = 'pending', created_at = ?, state_changed_at = ?, dns_records_json = NULL WHERE hostname = ?").bind(b.tenantId, old + 1, old + 1, h).run()
        return row(h)
      }
      return { change }
    }
    const ready = (h: string) => ({ id: "cf-a", hostname: h, status: "active", ssl: { status: "active", method: "http" as const } })

    it("while the hostname is created, or its creation is refused", async () => {
      for (const [i, refused] of [false, true].entries()) {
        const h = `buat${i}.tokoserah.id`
        const { change } = await handover(`cdserah${i}a`, `cdserah${i}b`, h)
        const removed: string[] = []
        let fresh: unknown
        const cf = { create: async () => ((fresh = await change()), refused ? Promise.reject(new CfError(400, [1], "no")) : ready(h)), remove: async (id: string) => void removed.push(id) } as unknown as SaasClient
        expect(await createAtCloudflare(env, h, Date.now(), cf)).toBe("skipped")
        expect(await row(h)).toEqual(fresh)
        expect(removed).toEqual(refused ? [] : ["cf-a"])
      }
    })

    it("while root + www are removed one after the other, or checked again by the gerai that had them", async () => {
      const h = "tokolepas.id"
      const { change } = await handover("cdlepasa", "cdlepasb", h)
      const a = (await row(h))!.tenant_id
      await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, ssl_method, cf_custom_hostname_id, created_at, probe_failures) VALUES (?, ?, 'custom', 'redirect', 'pending', 'http', 'cf-www', 1, 0)").bind(`www.${h}`, a).run()
      let fresh: unknown
      await purgeDomain(env, a, Date.now(), { remove: async () => void (fresh = await change()) } as unknown as SaasClient)
      expect((await row(`www.${h}`))!.state).toBe("purged")
      expect(fresh).toMatchObject({ state: "pending" })
      expect(await row(h)).toEqual(fresh)
      await env.DB.prepare("UPDATE tenant_hostnames SET cf_custom_hostname_id = 'cf-b' WHERE hostname = ?").bind(h).run()
      const asked: string[] = []
      expect(await refreshHost(env, h, Date.now(), { tenantId: a, method: "txt", probeFetch: wrongProbe, saas: { patch: async () => (asked.push("patch"), ready(h)) } as unknown as SaasClient })).toBeNull()
      expect(asked).toEqual([])
    })

    it("while the hostname is polled, validated again, or probed", async () => {
      for (const [i, step] of (["get", "gone", "patch", "probe"] as const).entries()) {
        const h = `periksa${i}.tokoserah.id`
        const { change } = await handover(`cdcek${i}a`, `cdcek${i}b`, h)
        await env.DB.prepare("UPDATE tenant_hostnames SET cf_custom_hostname_id = 'cf-a' WHERE hostname = ?").bind(h).run()
        let fresh: unknown
        const cf = {
          get: async () => (step === "probe" ? ready(h) : ((fresh = await change()), step === "gone" ? null : ready(h))),
          patch: async () => ((fresh = await change()), ready(h)),
        } as unknown as SaasClient
        await refreshHost(env, h, Date.now(), {
          saas: cf,
          method: step === "patch" ? "txt" : undefined,
          probeFetch: async (url) => {
            if (step === "probe") fresh = await change()
            return probeVia(new Set([h]))(url)
          },
        })
        expect(await row(h), step).toEqual(fresh)
      }
    })
  })

  describe("a working domain is never released without a word (SITE-02, SITE-11, SITE-05)", () => {
    const DAY = 86_400_000
    const alerts = async (key: string) => (await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = ?").bind(key).first<{ count: number }>())?.count ?? 0
    const notes = async (t: { cookie: string }) =>
      ((await (await appGet("/notifications", t.cookie)).json()) as { data: { items: Array<{ kind: string; title: string; body: string | null; link: string | null }> } }).data.items.filter((n) => n.link === "/pengaturan/mini-site").map((n) => [n.title, n.body])
    /** Registers `domain` and activates the given hosts at `at`. */
    async function domain(t: { cookie: string }, name: string, active: string[], at: number) {
      expect((await appPost("/custom-domain", t.cookie, { hostname: name })).status).toBe(201)
      const hosts = (await env.DB.prepare("SELECT hostname FROM tenant_hostnames WHERE hostname IN (?1, 'www.' || ?1)").bind(name).all<{ hostname: string }>()).results.map((r) => r.hostname)
      await env.DB.prepare("UPDATE tenant_hostnames SET created_at = ?1, state_changed_at = ?1 WHERE hostname IN (?2, 'www.' || ?2)").bind(at, name).run()
      for (const h of hosts) await createAtCloudflare(env, h, at)
      for (const h of active) {
        mockCf.advance(h, "active", "active")
        await refreshHost(env, h, at, { probeFetch: probeVia(new Set([h])) })
        expect((await row(h))!.state).toBe("active")
      }
    }
    const poll = (h: string, at: number) => refreshHost(env, h, at, { probeFetch: probeVia(new Set([h])) })
    const gone = async (h: string) => mockCf.hosts.delete((await row(h))!.cf_custom_hostname_id!)
    // 2027-01-01 10.00 WIB: seven days later the first reaper run (02.00 WIB) is on 9 January.
    const T0 = Date.UTC(2027, 0, 1, 3)
    const run = (day: number) => Date.UTC(2027, 0, day - 1, 19, 0, 5)

    it("root active, www never pointed: only www goes after 7 days, the root keeps working, the owner can still remove it", async () => {
      const t = await pro("cdwww")
      await domain(t, "tokowww.id", ["tokowww.id"], T0)
      const v = (await (await appGet("/custom-domain", t.cookie)).json()) as { data: { domains: Array<{ hostname: string; releaseAt: number | null }> } }
      expect(v.data.domains.map((d) => [d.hostname, d.releaseAt])).toEqual([["tokowww.id", null], ["www.tokowww.id", expect.any(Number)]])
      expect(await reapHosts(env, run(8))).not.toContain("www.tokowww.id")
      expect(await reapHosts(env, run(9))).toContain("www.tokowww.id")
      expect(await row("www.tokowww.id")).toMatchObject({ state: "purged" })
      expect(await row("tokowww.id")).toMatchObject({ state: "active" })
      expect(await primaryHost(env, t.tenantId, "cdwww")).toBe("tokowww.id")
      hostCache.clear()
      expect((await site("tokowww.id", "/")).status).toBe(200)
      expect(await notes(t)).toEqual([["Alamat www.tokowww.id dilepas karena belum mengarah ke GeraiExpress", "Domain utama tetap aktif."]])
      expect(await alerts("hostname_purged.www.tokowww.id")).toBe(0)
      await reapHosts(env, run(10))
      expect(await notes(t)).toHaveLength(1)
      // Owner removal: the widget alert, no notification.
      expect((await appPost("/custom-domain/remove", t.cookie, { confirm: "tokowww.id" })).status).toBe(200)
      expect(await notes(t)).toHaveLength(1)
      expect(await alerts("hostname_purged.tokowww.id")).toBe(1)
    })

    it("a stale www never takes a root that is moved but still has time", async () => {
      const t = await pro("cdwwwpindah")
      await domain(t, "tokowwwpindah.id", ["tokowwwpindah.id"], T0)
      mockCf.advance("tokowwwpindah.id", "moved", "active")
      await poll("tokowwwpindah.id", T0 + 6 * DAY)
      await reapHosts(env, run(9))
      expect(await row("www.tokowwwpindah.id")).toMatchObject({ state: "purged" })
      expect(await row("tokowwwpindah.id")).toMatchObject({ state: "moved" })
      expect((await notes(t)).find((n) => n[0]!.startsWith("Alamat www."))![1]).toBeNull()
    })

    it("moved: one notification with the last day, kept 7 days, then released with one more; the slug host serves again", async () => {
      const t = await pro("cdpindah")
      const h = "kirim.tokopindah.id"
      await domain(t, h, [h], T0)
      mockCf.advance(h, "moved", "active")
      for (const at of [T0, T0 + POLL_EVERY_MS, T0 + DAY]) await poll(h, at)
      const moved = [`Domain ${h} tidak lagi mengarah ke GeraiExpress`, "Pasang kembali record DNS sebelum 9 Januari 2027, atau domain dilepas otomatis."]
      expect(await notes(t)).toEqual([moved])
      expect(await alerts(`hostname_moved.${h}`)).toBe(1)
      const r = (await row(h))!
      expect(r.state_changed_at).toBe(T0)
      expect(releaseAt(r, T0 + DAY)).toBe(Date.UTC(2027, 0, 8, 19))
      expect(remedyOf(r, T0 + DAY)!.text).toContain("sebelum 9 Januari 2027")
      expect(await reapHosts(env, run(8))).not.toContain(h)
      expect((await row(h))!.state).toBe("moved")
      expect(await reapHosts(env, run(9))).toContain(h)
      expect((await row(h))!.state).toBe("purged")
      const released = [`Domain ${h} dilepas karena DNS tidak mengarah ke GeraiExpress selama 7 hari`, "Situs gerai kembali memakai cdpindah.geraimitra.localhost. Daftarkan lagi bila masih dipakai."]
      expect((await notes(t)).sort()).toEqual([moved, released].sort())
      expect(await primaryHost(env, t.tenantId, "cdpindah")).toBe("cdpindah.geraimitra.localhost")
    })

    it("a DNS record restored inside the week makes the domain active again; a later move is a new event", async () => {
      const t = await pro("cdbalik")
      const h = "kirim.tokobalik.id"
      await domain(t, h, [h], T0)
      expect(await alerts(`hostname_active.${h}`)).toBe(1)
      mockCf.advance(h, "moved", "active")
      await poll(h, T0 + DAY)
      mockCf.advance(h, "active", "active")
      await poll(h, T0 + 6 * DAY)
      expect((await row(h))!.state).toBe("active")
      expect(await reapHosts(env, run(9))).not.toContain(h)
      mockCf.advance(h, "moved", "active")
      await poll(h, T0 + 20 * DAY)
      expect(await notes(t)).toHaveLength(2)
      // The widget still has the host: neither the recovery nor a later poll asks for it again.
      expect(await alerts(`hostname_active.${h}`)).toBe(1)
    })

    it("gone at Cloudflare: no clock reset or routing bump on later polls, Periksa Lagi still answers, purged on the next run", async () => {
      const t = await pro("cdlenyap")
      const h = "kirim.tokolenyap.id"
      await domain(t, h, [h], T0)
      await gone(h)
      await poll(h, T0 + DAY)
      const version = await rv(t.tenantId)
      await poll(h, T0 + DAY + POLL_EVERY_MS)
      expect(await row(h)).toMatchObject({ state: "moved", cf_status: "deleted", state_changed_at: T0 + DAY, last_checked_at: T0 + DAY + POLL_EVERY_MS })
      expect(await rv(t.tenantId)).toBe(version)
      expect((await appPost("/custom-domain/check", t.cookie, {})).status).toBe(200)
      expect(await reapHosts(env, run(3))).toContain(h)
      expect((await notes(t)).sort()).toEqual([
        [`Domain ${h} dilepas karena DNS tidak mengarah ke GeraiExpress`, "Situs gerai kembali memakai cdlenyap.geraimitra.localhost. Daftarkan lagi bila masih dipakai."],
        [`Domain ${h} tidak lagi mengarah ke GeraiExpress`, "Domain dilepas otomatis pada 3 Januari 2027. Daftarkan lagi bila masih dipakai."],
      ])
    })

    it("moved, then gone at Cloudflare: the first clock stays and the next run purges it", async () => {
      const t = await pro("cdduakali")
      const h = "kirim.tokoduakali.id"
      await domain(t, h, [h], T0)
      mockCf.advance(h, "moved", "active")
      await poll(h, T0)
      await gone(h)
      await poll(h, T0 + 2 * DAY)
      expect(await row(h)).toMatchObject({ state: "moved", cf_status: "deleted", state_changed_at: T0 })
      expect(await notes(t)).toHaveLength(1)
      expect(await reapHosts(env, run(4))).toContain(h)
    })

    it("a gerai suspended for 30 days loses the whole domain, with its own reason", async () => {
      const t = await pro("cdbeku")
      await domain(t, "tokobeku.id", ["tokobeku.id", "www.tokobeku.id"], T0)
      await env.DB.prepare("UPDATE tenants SET status = 'suspended', updated_at = ? WHERE id = ?").bind(T0, t.tenantId).run()
      expect(await reapHosts(env, T0 + 29 * DAY)).not.toContain("tokobeku.id")
      expect(await reapHosts(env, T0 + 30 * DAY)).toEqual(expect.arrayContaining(["tokobeku.id", "www.tokobeku.id"]))
      await env.DB.prepare("UPDATE tenants SET status = 'active' WHERE id = ?").bind(t.tenantId).run()
      expect(await notes(t)).toEqual([["Domain tokobeku.id dilepas karena gerai dibekukan lebih dari 30 hari", expect.stringContaining("cdbeku.geraimitra.localhost")]])
    })

    it("Turnstile alert: once on the first activation of the primary; none for www or on later polls", async () => {
      const t = await pro("cdwidget")
      await domain(t, "tokowidget.id", ["tokowidget.id", "www.tokowidget.id"], T0)
      for (const h of ["tokowidget.id", "www.tokowidget.id"]) await poll(h, T0 + 6 * POLL_EVERY_MS)
      expect(await alerts("hostname_active.tokowidget.id")).toBe(1)
      expect(await alerts("hostname_active.www.tokowidget.id")).toBe(0)
      expect(await notes(t)).toEqual([])
    })

    it("a release whose notification fails keeps the row, and the next run tells the owner once", async () => {
      const t = await pro("cdulang")
      const h = "kirim.tokoulang.id"
      await domain(t, h, [], T0)
      const broken = { ...env, GERAI_VAULT: { getByName: () => ({ addNotification: async () => Promise.reject(new Error("vault down")) }) } } as unknown as Env
      expect(await reapHosts(broken, run(9))).not.toContain(h)
      expect((await row(h))!.state).toBe("pending")
      expect(await reapHosts(env, run(10))).toContain(h)
      expect(await notes(t)).toHaveLength(1)
      // Never active, so never added to the widget.
      expect(await alerts(`hostname_purged.${h}`)).toBe(0)
    })
  })

  describe("the reaper, a poll and the owner at the same time; Cloudflare failing half way", () => {
    const DAY = 86_400_000
    const T0 = Date.UTC(2027, 2, 1, 3)
    const ok = (h: string) => ({ probeFetch: probeVia(new Set([h])) })
    /** Registers `name` as if at `at`, created at Cloudflare. */
    async function registered(t: { tenantId: string }, name: string, at = T0) {
      const rows = await requestDomain(env, t.tenantId, name, null, at)
      for (const r of rows) await createAtCloudflare(env, r.hostname, at)
      return rows.map((r) => r.hostname)
    }
    const live = async (h: string, at = T0) => {
      mockCf.advance(h, "active", "active")
      expect((await refreshHost(env, h, at, ok(h)))!.state).toBe("active")
    }
    /** The real fake, with `before` run ahead of every DELETE. */
    const saas = (before: (id: string) => Promise<void>): SaasClient => ({ ...saasClient(env), remove: async (id) => (await before(id), saasClient(env).remove(id)) })

    it("a domain that comes back while the reaper works through its list is not released", async () => {
      const hosts = ["kirim.balapsatu.id", "kirim.balapdua.id"]
      for (const [i, h] of hosts.entries()) await registered(await pro(`cdbalap${i}`), h)
      let other = ""
      const reaped = await reapHosts(env, T0 + 8 * DAY, saas(async (id) => {
        if (other) return
        other = hosts.find((h) => h !== mockCf.hosts.get(id)?.hostname)!
        await live(other, T0 + 8 * DAY)
      }))
      expect(hosts).toContain(other)
      expect(reaped).not.toContain(other)
      expect(await row(other)).toMatchObject({ state: "active" })
    })

    it("a failed DELETE never leaves an active www without its root: the next run finishes the domain", async () => {
      const t = await pro("cdpatah")
      await registered(t, "tokopatah.id")
      await live("www.tokopatah.id")
      const failFor = (role: string) => saas(async (id) => {
        if (mockCf.hosts.get(id)?.hostname === role) throw new CfError(500, [], "boom")
      })
      await reapHosts(env, T0 + 8 * DAY, failFor("www.tokopatah.id"))
      expect((await row("tokopatah.id"))!.state).toBe("pending")
      await reapHosts(env, T0 + 9 * DAY, failFor("tokopatah.id"))
      expect((await row("tokopatah.id"))!.state).toBe("pending")
      expect(await reapHosts(env, T0 + 10 * DAY)).toContain("tokopatah.id")
      for (const h of ["tokopatah.id", "www.tokopatah.id"]) expect((await row(h))!.state).toBe("purged")
    })

    it("a slow purge or poll of an old registration never touches the next gerai's registration of the same name", async () => {
      const [a, b] = [await pro("cdlamaa"), await pro("cdlamab")]
      const h = "kirim.tokolama.id"
      const handOver = async () => {
        await purgeHost(env, h, T0 + DAY)
        await registered(b, h, T0 + DAY)
      }
      await registered(a, h)
      let once = false
      await purgeHost(env, h, T0 + DAY, saas(async () => {
        if (once) return
        once = true
        await handOver()
      }))
      expect(await row(h)).toMatchObject({ tenant_id: b.tenantId, state: "pending" })
      expect((await row(h))!.cf_custom_hostname_id).toBeTruthy()
      // The poll read the old Cloudflare id; its 404 says nothing about the new one.
      await refreshHost(env, h, T0 + 2 * DAY, {
        ...ok(h),
        saas: { ...saasClient(env), get: async () => {
          await purgeHost(env, h, T0 + 2 * DAY)
          await registered(a, h, T0 + 2 * DAY)
          return null
        } },
      })
      expect(await row(h)).toMatchObject({ tenant_id: a.tenantId, state: "pending" })
    })

    it("an id stored while the row is purged is deleted at Cloudflare too, so nothing stays billed", async () => {
      const t = await pro("cdyatim")
      const h = "kirim.tokoyatim.id"
      await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, ssl_method, created_at, state_changed_at) VALUES (?, ?, 'custom', 'primary', 'pending', 'http', ?, ?)").bind(h, t.tenantId, T0, T0).run()
      await purgeHost(env, h, T0 + DAY, undefined, async () => void (await createAtCloudflare(env, h, T0 + DAY)))
      expect((await row(h))!.state).toBe("purged")
      expect([...mockCf.hosts.values()].filter((x) => x.hostname === h)).toEqual([])
    })

    it("two domains requested at once: the gerai gets one", async () => {
      const t = await pro("cdganda")
      const res = await Promise.allSettled(["kirim.gandasatu.id", "gandadua.id", "kirim.gandatiga.id"].map((h) => requestDomain(env, t.tenantId, h, null, T0)))
      expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1)
      expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_hostnames WHERE tenant_id = ? AND kind = 'custom' AND role = 'primary' AND state != 'purged'").bind(t.tenantId).first())).toEqual({ n: 1 })
    })

    it("a suspended gerai raises no probe alert, and releasing its stale www does not restart the 30 days", async () => {
      const t = await pro("cdbekuwww")
      await registered(t, "tokobekuwww.id")
      await live("tokobekuwww.id")
      await env.DB.prepare("UPDATE tenants SET status = 'suspended', updated_at = ? WHERE id = ?").bind(T0, t.tenantId).run()
      for (let i = 1; i <= 4; i++) await refreshHost(env, "tokobekuwww.id", T0 + i * POLL_EVERY_MS, { probeFetch: wrongProbe })
      expect(await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = 'hostname_probe.tokobekuwww.id'").first()).toBeNull()
      await reapHosts(env, T0 + 8 * DAY)
      expect([(await row("www.tokobekuwww.id"))!.state, (await row("tokobekuwww.id"))!.state]).toEqual(["purged", "active"])
      expect(await reapHosts(env, T0 + 30 * DAY)).toContain("tokobekuwww.id")
    })

    it("removed and active again within 30 minutes: the operator hears about the new activation", async () => {
      const t = await pro("cdulangcepat")
      const h = "kirim.ulangcepat.id"
      await registered(t, h)
      await live(h)
      await purgeHost(env, h, T0 + 60_000)
      await registered(t, h, T0 + 120_000)
      await live(h, T0 + 180_000)
      expect(await env.DB.prepare("SELECT last_sent_at FROM alert_state WHERE alert_key = ?").bind(`hostname_active.${h}`).first()).toEqual({ last_sent_at: T0 + 180_000 })
    })
  })

  it("a lost race undoes only this request's rows, never a concurrent winner's (same ms) (Sol delta C-8)", async () => {
    const t = await pro("tokobalap")
    const winner = await pro("tokobalapan")
    const now = Date.now()
    // A concurrent request of another gerai commits `www.tokobalap.id` between our precheck and our batch.
    const realBatch = env.DB.batch.bind(env.DB)
    let injected = false
    const db = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === "batch") {
          return async (stmts: D1PreparedStatement[]) => {
            if (!injected) {
              injected = true
              await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, dns_branch, ssl_method, created_at, state_changed_at, probe_failures, request_id) VALUES ('www.tokobalap.id', ?1, 'custom', 'primary', 'pending', 'www_primary', 'http', ?2, ?2, 0, 'pemenang')").bind(winner.tenantId, now).run()
            }
            return realBatch(stmts)
          }
        }
        const v = Reflect.get(target, prop)
        return typeof v === "function" ? v.bind(target) : v
      },
    })
    await expect(requestDomain({ ...env, DB: db }, t.tenantId, "tokobalap.id", "root_primary", now)).rejects.toMatchObject({ code: "DOMAIN_TAKEN" })
    expect(await row("www.tokobalap.id")).toMatchObject({ state: "pending", request_id: "pemenang", tenant_id: winner.tenantId })
    expect((await row("tokobalap.id"))!.state).toBe("purged")
  })

  it("staging refuses custom-domain creation with zero D1 writes and zero Cloudflare API calls (TASK-709, DEC-255)", async () => {
    const t = await pro("cdstaging")
    const now = Date.now()
    let cfCalls = 0
    const stagingEnv = {
      ...env,
      GX_ENV: "staging" as const,
      CF_SAAS_ZONE_ID: "b7f7b727dd2c0a81dce48509f25e7fcd" as const,
      CF_SAAS_API_TOKEN: "should-never-be-used-in-staging",
    }
    await expect(requestDomain(stagingEnv, t.tenantId, "kirim.tokostaging.id", undefined, now)).rejects.toMatchObject({
      status: 403,
      code: "CUSTOM_DOMAIN_DISABLED_IN_STAGING",
    })
    expect(await row("kirim.tokostaging.id")).toBeNull()
    // Defense in depth: even if a queue message or direct saasClient call ran in staging, zero Cloudflare calls go out.
    const spySaas = {
      create: async () => {
        cfCalls++
        throw new Error("should not call create")
      },
      get: async () => null,
      find: async () => null,
      patch: async () => {
        throw new Error("should not call patch")
      },
      remove: async () => undefined,
      quota: async () => {
        throw new Error("should not call quota")
      },
    }
    expect(await createAtCloudflare(stagingEnv, "kirim.tokostaging.id", now, spySaas)).toBe("skipped")
    expect(cfCalls).toBe(0)
    await expect(
      saasClient(stagingEnv, async () => {
        cfCalls++
        return new Response("unexpected", { status: 500 })
      }).create("kirim.tokostaging.id", "http"),
    ).rejects.toThrow(/not configured/i)
    expect(cfCalls).toBe(0)
  })
})
