// Sistem & Audit figures the operator acts on: alerts of the week and the test message, calls to Mengantar's Public API,
// one person's emails and releasing a bounced address, and what an audit row changed.
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import worker from "../../src/index"
import { ALERTS, type AlertGroup } from "../../../web-owner/src/lib/alerts"
import { backupSignal } from "../../src/admin/audit"
import { recentAlerts } from "../../src/admin/audit/alerts"
import { auditDetail } from "../../src/admin/audit/detail"
import { apiGroup, PUBLIC_API_SQL, publicApiHealth } from "../../src/admin/audit/public-api"
import { DEMO_TENANT_ID } from "../../src/demo/constants"
import { dispatchDue, type MailEnv } from "../../src/email/mailer"
import { emailHash, enqueueEmailStatement } from "../../src/email/outbox"
import { hostCache } from "../../src/host/lookup"
import { routeLabel } from "../../src/mengantar/factory"
import { resetMock } from "../../src/mengantar/mock"
import { ALERT_KEYS } from "../../src/ops/alert-drill"
import { BACKUP_LAST_OK } from "../../src/telemetry/checks"
import { adminSession, OWNER, ownerGet, ownerPost } from "../onboarding/helpers"
import { seedConnected } from "../webhooks/helpers"

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const REASON = "uji dari pemeriksaan otomatis"
type Json = Record<string, unknown>

beforeEach(async () => {
  resetMock()
  hostCache.clear()
  await env.DB.batch(["alert_state", "public_api_events", "email_outbox", "email_suppressions", "auth_throttle", "audit_logs"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)))
})

const data = async <T = Json>(r: Response) => {
  expect(r.status).toBe(200)
  return ((await r.json()) as { data: T }).data
}
const code = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code
const audits = async (action: string) => (await env.DB.prepare("SELECT target_id, reason, metadata_json FROM audit_logs WHERE action = ? ORDER BY at, id").bind(action).all<{ target_id: string | null; reason: string; metadata_json: string | null }>()).results
const stale = async (admin: string, run: () => Promise<void>) => {
  await env.DB.prepare("UPDATE sessions SET totp_verified_at = totp_verified_at - 900001 WHERE aal = 'aal2'").run()
  try {
    await run()
  } finally {
    await env.DB.prepare("UPDATE sessions SET totp_verified_at = totp_verified_at + 900001 WHERE aal = 'aal2'").run()
  }
  expect(admin).toBeTruthy()
}
const alert = (key: string, at: number, count = 1) => env.DB.prepare("INSERT INTO alert_state (alert_key, last_sent_at, count) VALUES (?, ?, ?)").bind(key, at, count).run()

/** The same Worker with one binding changed. */
const withEnv = (path: string, admin: string, e: Partial<Env>, body?: Json) =>
  (worker as unknown as { fetch: (r: Request, e: Env, c: ExecutionContext) => Promise<Response> }).fetch(
    new Request(`${OWNER}/api/owner${path}`, { headers: { "content-type": "application/json", origin: OWNER, cookie: admin }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }),
    { ...env, ...e } as Env,
    { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext,
  )

describe("Peringatan 7 hari", () => {
  it("still-firing alerts first, a one-off never `Masih terjadi`, drills last, markers and old rows absent", async () => {
    const admin = await adminSession()
    const now = Date.now()
    await alert("email_failure_rate", now - 2 * DAY, 3)
    await alert("mengantar_base_discount_changed", now - MIN)
    await alert("relay_down", now - 39 * MIN, 4)
    await alert("webhook_inbox_age", now - 41 * MIN)
    await alert("drill.relay_down", now)
    await alert("tenant_recovery", now - 8 * DAY)
    for (const m of [BACKUP_LAST_OK, "media_copy_last_ok", "relay_down_since"]) await alert(m, now)
    const { items } = await data<{ items: AlertGroup[] }>(await ownerGet("/sistem/peringatan", admin))
    expect(items.map((a) => [a.base, a.firing, a.drill])).toEqual([
      ["relay_down", true, false],
      ["mengantar_base_discount_changed", false, false],
      ["webhook_inbox_age", false, false],
      ["email_failure_rate", false, false],
      ["relay_down", false, true],
    ])
    expect(items[0]!.count).toBe(4)
    const o = await data<{ alerts: AlertGroup[] }>(await ownerGet("/overview", admin))
    expect(o.alerts).toEqual(items)
  })

  it("names the gerai or the domain of a scoped key; an unknown gerai is only `gone`, more than six kinds all come back", async () => {
    const g = await seedConnected("peringatan-satu")
    await env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at) VALUES ('paket.contoh-satu.test', ?, 'custom', 'moved', 1)").bind(g.tenantId).run()
    const now = Date.now()
    await alert(`seller_key_rejected.${g.tenantId}`, now - MIN)
    await alert("seller_key_rejected.tenant-yang-sudah-hilang", now - 2 * MIN, 2)
    await alert("hostname_moved.paket.contoh-satu.test", now - MIN)
    for (const k of ["relay_down", "tenant_recovery", "hostname_quota", "discount_overdue", "email_bounce_rate"]) await alert(k, now - DAY)
    const items = await recentAlerts(env.DB, now)
    expect(items).toHaveLength(7)
    const seller = items.find((a) => a.base === "seller_key_rejected")!
    expect(seller).toMatchObject({ count: 3, lastAt: now - MIN })
    expect(seller.scopes).toEqual([{ slug: "peringatan-satu", name: "peringatan-satu", host: null }, { slug: null, name: null, host: null }])
    expect(JSON.stringify(items)).not.toContain("tenant-yang-sudah-hilang")
    expect(items.find((a) => a.base === "hostname_moved")!.scopes).toEqual([{ slug: "peringatan-satu", name: "peringatan-satu", host: "paket.contoh-satu.test" }])
  })

  it("every alert the code can send has a label and a next step in the console", () => {
    expect(Object.keys(ALERTS).filter((k) => k !== "konsol").sort()).toEqual([...ALERT_KEYS].sort())
  })
})

describe("Kirim Uji Peringatan", () => {
  const post = (admin: string, e: Partial<Env>, body: Json) => withEnv("/sistem/peringatan/uji", admin, e, body)
  const HOOK = "https://alert.contoh.test/hook-rahasia"

  it("says sent, too soon, failed or not set; one audit row each, and never the address of the channel", async () => {
    const admin = await adminSession()
    const calls: string[] = []
    let status = 200
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (u, init) => {
      calls.push(`${String(u)} ${String(init?.body)}`)
      return new Response(null, { status })
    })
    try {
      expect(await data(await post(admin, { ALERT_WEBHOOK_URL: " " }, { reason: REASON }))).toMatchObject({ outcome: "not_configured" })
      expect(calls).toEqual([])
      status = 500
      expect(await data(await post(admin, { ALERT_WEBHOOK_URL: HOOK }, { reason: REASON }))).toMatchObject({ outcome: "failed" })
      // A failed delivery may be tried again at once.
      status = 200
      const sent = await post(admin, { ALERT_WEBHOOK_URL: HOOK }, { reason: REASON })
      const text = await sent.clone().text()
      expect(await data(sent)).toEqual({ outcome: "sent", waitMinutes: 30 })
      expect(text).not.toContain("contoh.test")
      expect(await data(await post(admin, { ALERT_WEBHOOK_URL: HOOK }, { reason: REASON }))).toMatchObject({ outcome: "suppressed" })
      expect(calls).toHaveLength(2)
      expect(calls[1]).toContain("[UJI]")
    } finally {
      spy.mockRestore()
    }
    const rows = await audits("platform.alert_test")
    expect(rows.map((r) => (JSON.parse(r.metadata_json!) as { outcome: string }).outcome).sort()).toEqual(["failed", "not_configured", "sent", "suppressed"])
    expect(JSON.stringify(rows)).not.toContain(HOOK)
  })

  it("needs a reason and a recent TOTP, and is limited per minute", async () => {
    const admin = await adminSession()
    expect((await ownerPost("/sistem/peringatan/uji", admin, {})).status).toBe(422)
    await stale(admin, async () => expect(await code(await ownerPost("/sistem/peringatan/uji", admin, { reason: REASON }))).toBe("TOTP_RECENT_REQUIRED"))
    const seen: number[] = []
    for (let i = 0; i < 7; i++) seen.push((await ownerPost("/sistem/peringatan/uji", admin, { reason: REASON })).status)
    expect(seen).toEqual([200, 200, 200, 200, 200, 200, 429])
  })
})

describe("Kesehatan: cadangan harian dan kanal peringatan", () => {
  it("a marker with count 0 is only the clock of the check, never a good backup", async () => {
    const now = Date.now()
    expect(await backupSignal(env.DB, now)).toMatchObject({ state: "unknown", lastAt: null })
    await alert(BACKUP_LAST_OK, now - HOUR, 0)
    expect(await backupSignal(env.DB, now)).toMatchObject({ state: "unknown", detail: "Menunggu cadangan malam ini.", lastAt: null })
    expect(await backupSignal(env.DB, now + 27 * HOUR)).toMatchObject({ state: "degraded", lastAt: null })
    await env.DB.prepare("UPDATE alert_state SET count = 1 WHERE alert_key = ?").bind(BACKUP_LAST_OK).run()
    expect(await backupSignal(env.DB, now)).toMatchObject({ state: "healthy", lastAt: now - HOUR })
    expect(await backupSignal(env.DB, now + 27 * HOUR)).toMatchObject({ state: "degraded", lastAt: now - HOUR })
  })

  it("Integrasi says whether the Partner webhook secret is set, never its value", async () => {
    const admin = await adminSession()
    const SECRET = "rahasia-webhook-uji"
    const on = await (await withEnv("/sistem/mengantar", admin, { MENGANTAR_PARTNER_WEBHOOK_SECRET: SECRET })).text()
    expect(on).toContain('"partnerWebhook":true')
    expect(on).not.toContain(SECRET)
    expect(await (await withEnv("/sistem/mengantar", admin, { MENGANTAR_PARTNER_WEBHOOK_SECRET: " " })).text()).toContain('"partnerWebhook":false')
  })

  it("Integrasi names an environment without a known name production, never local (DEC-331)", async () => {
    const admin = await adminSession()
    // Anything but `local` reads the session from the `__Host-` cookie, so the same session is sent under that name.
    const named = async (GX_ENV: string) => {
      const r = await withEnv("/sistem/mengantar", GX_ENV === "local" ? admin : admin.replace("dev_ge_owner=", "__Host-ge_owner="), { GX_ENV, PARTNER_TRANSPORT: "relay" } as unknown as Partial<Env>)
      expect(r.status, GX_ENV).toBe(200)
      return ((await r.json()) as { data: { environment: string } }).data.environment
    }
    // `staging` answers on its own host names; `envName` itself is checked for all three in `test/lib/sandbox.test.ts`.
    expect(await named("local")).toBe("local")
    expect(await named("preview")).toBe("production")
  })

  it("no alert webhook is work, not a fault", async () => {
    const h = await data<{ signals: Array<{ id: string; state: string; detail: string }> }>(await ownerGet("/sistem/kesehatan", await adminSession()))
    expect(h.signals.find((s) => s.id === "peringatan")).toMatchObject({ state: "attention", detail: expect.stringContaining("belum dipasang") as string })
  })
})

describe("API Publik Mengantar", () => {
  const add = (tenant: string, route: string, outcome: string, count: number, minutesAgo = 1, now = Date.now()) =>
    env.DB.prepare("INSERT INTO public_api_events (tenant_id, minute, outcome, route, count) VALUES (?, ?, ?, ?, ?)").bind(tenant, Math.floor(now / MIN) - minutesAgo, outcome, route, count).run()

  it("a refused input is not an outage; groups follow method and path; unknown routes are `lainnya`; the demo is absent", async () => {
    const g = await seedConnected("apipublik")
    await add(g.tenantId, "/order/estimate", "ok", 90)
    await add(g.tenantId, "/order/estimate", "rejected", 5)
    await add(g.tenantId, "/order/estimate", "error", 3)
    await add(g.tenantId, "/order/estimate", "timeout", 2)
    await add(g.tenantId, "POST /order", "unauthorized", 4)
    await add(g.tenantId, "/order", "ok", 7, 120)
    await add(g.tenantId, "DELETE /address/5fc62f5df8f44b34aa4c0d8c", "ok", 1)
    await add(g.tenantId, "/sesuatu/baru", "ok", 1)
    await add(g.tenantId, "/order/estimate", "ok", 1000, 25 * 60)
    await add(DEMO_TENANT_ID, "/order/estimate", "error", 500)
    const r = await ownerGet("/sistem/api-mengantar", await adminSession())
    const text = await r.clone().text()
    const d = await data<{ hour: Json; day: Json; groups: Array<{ group: string; hour: { total: number }; day: { total: number } }>; refused: Json[] }>(r)
    expect(d.hour).toEqual({ total: 106, ok: 92, timeout: 2, error: 3, refused: 4, ip: 0, limited: 0, rejected: 5 })
    expect(d.day.total).toBe(113)
    expect(d.groups.map((x) => [x.group, x.hour.total, x.day.total])).toEqual([["ongkir", 100, 100], ["buat_kiriman", 4, 4], ["status_paket", 0, 7], ["wilayah_gerai", 1, 1], ["lainnya", 1, 1]])
    expect(d.refused).toEqual([{ slug: "apipublik", name: "apipublik", hour: 4, day: 4 }])
    expect(text).not.toMatch(/5fc62f5d|KEY-|https?:|sesuatu|wh-apipublik/)
  })

  it("creating, reading and cancelling an order are told apart; the key is in no label", () => {
    const u = "https://x.test/api/public/SECRETKEY123/order"
    expect([routeLabel(u, "POST"), routeLabel(u), routeLabel(u, "DELETE")]).toEqual(["POST /order", "/order", "DELETE /order"])
    expect([apiGroup("POST /order"), apiGroup("/order"), apiGroup("DELETE /order"), apiGroup("POST /order/pay-unpaid"), apiGroup("/invoices")]).toEqual(["buat_kiriman", "status_paket", "lainnya", "bayar", "keuangan"])
  })

  it("reads the day through the minute index", async () => {
    const plan = await env.DB.prepare(`EXPLAIN QUERY PLAN ${PUBLIC_API_SQL}`).bind(1, 2, DEMO_TENANT_ID).all<{ detail: string }>()
    expect(plan.results.map((r) => r.detail).join("\n")).toContain("public_api_events_minute (minute>?)")
    expect((await publicApiHealth(env.DB, Date.now())).hour.total).toBe(0)
  })
})

describe("Cek email seseorang", () => {
  const WHO = "Penerima.Uji@Contoh.test"
  const NORMAL = "penerima.uji@contoh.test"
  const hash = () => emailHash(env.AUTH_SESSION_PEPPER, NORMAL)
  const mail = async (id: string, state: string, errorCode: string | null, ago = MIN) =>
    env.DB.prepare("INSERT INTO email_outbox (id, template_id, to_email_hash, to_email_encrypted, payload_encrypted, expires_at, state, next_attempt_at, created_at, sent_at, last_error_code) VALUES (?, 'signup_otp', ?, 'sandi-alamat', 'sandi-isi', 1, ?, 1, ?, ?, ?)")
      .bind(id, await hash(), state, Date.now() - ago, state === "sent" ? Date.now() - ago : null, errorCode)
      .run()
  const seek = (admin: string, email: string) => ownerPost("/sistem/email/cari", admin, { email, reason: REASON })

  it("finds the address however it is typed; neither answer nor audit holds it or the content", async () => {
    const admin = await adminSession()
    await mail("m1", "expired", "SUPERSEDED", 3 * MIN)
    await mail("m2", "sent", null, MIN)
    const r = await seek(admin, ` ${WHO} `)
    const text = await r.clone().text()
    const d = await data<{ items: Json[]; blockedAt: number | null }>(r)
    expect(d.items.map((x) => [x.state, x.code])).toEqual([["sent", null], ["expired", "SUPERSEDED"]])
    expect(d.blockedAt).toBeNull()
    expect(text).not.toMatch(/contoh\.test|sandi-|hash/i)
    const [row] = await audits("email.lookup")
    expect(row).toEqual({ target_id: (await hash()).slice(0, 12), reason: REASON, metadata_json: null })
  })

  it("an unknown address is an empty answer, still audited; bad input and a missing reason are refused before the audit", async () => {
    const admin = await adminSession()
    expect(await data(await seek(admin, "tidak-ada@contoh.test"))).toEqual({ items: [], blockedAt: null })
    expect((await seek(admin, "bukan email")).status).toBe(422)
    expect((await ownerPost("/sistem/email/cari", admin, { email: WHO })).status).toBe(422)
    expect(await audits("email.lookup")).toHaveLength(1)
    await stale(admin, async () => expect(await code(await seek(admin, WHO))).toBe("TOTP_RECENT_REQUIRED"))
    const seen: number[] = []
    for (let i = 0; i < 10; i++) seen.push((await seek(admin, WHO)).status)
    expect(seen.at(-1)).toBe(429)
  })

  it("an address or number typed in the reason does not reach the audit log", async () => {
    const admin = await adminSession()
    expect((await ownerPost("/sistem/email/cari", admin, { email: WHO, reason: `cek ${WHO} nomor 081234567890` })).status).toBe(200)
    expect((await audits("email.lookup")).map((r) => r.reason)).toEqual(["cek [EMAIL] nomor 08xx-xxxx-7890"])
  })

  it("bounces and expired mails count as lost, one withdrawn for a newer mail does not; Ringkasan shows the same number", async () => {
    const admin = await adminSession()
    await mail("m1", "failed", "E_RENDER")
    await mail("m2", "suppressed", "E_DELIVERY_FAILED")
    await mail("m3", "suppressed", "E_RECIPIENT_SUPPRESSED")
    await mail("m4", "expired", "EXPIRED")
    await mail("m5", "expired", "SUPERSEDED")
    await mail("m6", "sent", null)
    await mail("m7", "failed", "E_RENDER", 8 * DAY)
    const h = await data<{ emailLost: number; signals: Array<{ id: string; detail: string }> }>(await ownerGet("/sistem/kesehatan", admin))
    expect(h.emailLost).toBe(3)
    expect(h.signals.find((s) => s.id === "email")!.detail).toBe("3 email gagal atau terpental dari 4 yang diproses.")
    expect((await data<{ kpi: Json }>(await ownerGet("/overview", admin))).kpi.email_failed_7d).toBe(3)
    const { items } = await data<{ items: Array<{ code: string | null; n: number }> }>(await ownerGet("/sistem/email", admin))
    expect(items.reduce((n, x) => n + x.n, 0)).toBe(6)
  })

  describe("Buka blokir alamat ini", () => {
    const release = (admin: string, email = WHO) => ownerPost("/sistem/email/buka-blokir", admin, { email, reason: REASON })
    const blocked = async () => Boolean(await env.DB.prepare("SELECT 1 FROM email_suppressions WHERE to_email_hash = ?").bind(await hash()).first())
    const bounce = { send: async () => { throw Object.assign(new Error("x"), { code: "E_DELIVERY_FAILED" }) } } as unknown as SendEmail
    const tryMail = async (id: string) => {
      const now = Date.now()
      await (await enqueueEmailStatement(env, { id, templateId: "signup_otp", toEmail: WHO, vars: { code: "482915" }, expiresAt: now + 10 * MIN, now })).statement.run()
      return dispatchDue({ DB: env.DB, EMAIL: bounce, KEK_SECRET: env.KEK_SECRET, MAIL_FROM: env.MAIL_FROM, GX_ENV: "local" } as MailEnv, now)
    }

    it("forgets the block, sends nothing, is audited without the address, and works once per 24 hours", async () => {
      const admin = await adminSession()
      await tryMail("b1")
      expect(await blocked()).toBe(true)
      expect((await data<{ blockedAt: number | null }>(await seek(admin, WHO))).blockedAt).toBeGreaterThan(0)
      const before = (await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox").first<{ n: number }>())!.n
      expect(await data(await release(admin))).toEqual({ released: true })
      expect(await blocked()).toBe(false)
      expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox").first<{ n: number }>())!.n).toBe(before)
      const rows = await audits("email.release")
      expect(rows).toEqual([{ target_id: (await hash()).slice(0, 12), reason: REASON, metadata_json: null }])
      // The next mail is tried again; its bounce blocks the address again, and that block stays for today.
      expect(await tryMail("b2")).toMatchObject({ suppressed: 1 })
      expect((await env.DB.prepare("SELECT last_error_code FROM email_outbox WHERE id = 'b2'").first<{ last_error_code: string }>())!.last_error_code).toBe("E_DELIVERY_FAILED")
      expect(await blocked()).toBe(true)
      const again = await release(admin)
      expect(again.status).toBe(429)
      expect(await code(again)).toBe("RELEASE_LIMITED")
      expect(await blocked()).toBe(true)
      expect(await audits("email.release")).toHaveLength(1)
    })

    it("an address that is not blocked is refused and does not use up the day; TOTP and a reason are required", async () => {
      const admin = await adminSession()
      expect(await code(await release(admin))).toBe("EMAIL_NOT_BLOCKED")
      await tryMail("b3")
      expect((await ownerPost("/sistem/email/buka-blokir", admin, { email: WHO })).status).toBe(422)
      await stale(admin, async () => expect(await code(await release(admin))).toBe("TOTP_RECENT_REQUIRED"))
      expect(await blocked()).toBe(true)
      expect((await release(admin)).status).toBe(200)
    })
  })
})

describe("Log Audit: rincian dan periode", () => {
  const names = { service: (c: string) => (c === "JNE" ? "JNE Reguler" : c), courier: (c: string) => c }
  const row = (id: string, at: number, action: string, meta: Json | null = null, target: string | null = null) =>
    env.DB.prepare("INSERT INTO audit_logs (id, at, actor_type, actor_id, action, target_id, metadata_json) VALUES (?, ?, 'system', 'x', ?, ?, ?)").bind(id, at, action, target, meta ? JSON.stringify(meta) : null).run()
  type Page = { items: Array<{ id: string; at: number; detail: unknown } & Json>; hasMore: boolean }
  const page = async (admin: string, q: string) => data<Page>(await ownerGet(`/sistem/audit?${q}`, admin))

  it("old and new discount with the service name; an unlisted key, action or value never leaves", async () => {
    await row("d1", Date.now(), "pricing.rule_update", { from: { assignedBps: 2500, rahasia: 1 }, to: { assignedBps: 2200, rahasia: 2 }, catatan: "teks bebas 081234567890" }, "t1:JNE")
    await row("d2", Date.now(), "platform.mengantar_config_updated", { fields: ["relay_url", "nilai dengan spasi"], relay_url: "https://rahasia.test" })
    await row("d3", Date.now(), "aksi.baru", { isi: "bocor" })
    const p = await page(await adminSession(), "limit=10")
    const by = (id: string) => p.items.find((x) => x.id === id)!.detail
    expect(by("d1")).toEqual({ changes: [{ key: "assignedBps", name: expect.stringContaining("JNE") as string, from: 2500, to: 2200, unit: "bps" }], more: 0, fields: [], facts: [] })
    expect(by("d2")).toEqual({ changes: [], more: 0, fields: ["relay_url"], facts: [] })
    expect(by("d3")).toBeNull()
    expect(JSON.stringify(p)).not.toMatch(/rahasia|bocor|teks bebas|metadata_json|(?<![0-9a-f-])0812/)
  })

  it("a discount that was never set is not 0, and a bulk change shows ten", () => {
    expect(auditDetail("pricing.rule_update", "t1:JNE", JSON.stringify({ from: null, to: { assignedBps: 2200 } }), names)!.changes).toEqual([{ key: "assignedBps", name: "JNE Reguler", from: null, to: 2200, unit: "bps" }])
    const changes = Array.from({ length: 13 }, (_, i) => ({ serviceCode: `S${i}`, fromBps: 1000, toBps: 2000 }))
    const d = auditDetail("pricing.rule_bulk_preset", null, JSON.stringify({ changes, updated: 13 }), names)!
    expect([d.changes.length, d.more, d.facts]).toEqual([10, 3, [{ key: "updated", value: 13 }]])
    expect(auditDetail("pricing.rule_update", "t1:JNE", "{rusak", names)).toBeNull()
  })

  it("days are WIB with both midnights right, and the cursor keeps the period", async () => {
    const admin = await adminSession()
    const start = Date.parse("2026-12-05T00:00:00+07:00")
    await row("p0", start - 1, "uji.periode")
    await row("p1", start, "uji.periode")
    await row("p2", start + HOUR, "uji.periode")
    await row("p3", start + 2 * DAY - 1, "uji.periode")
    await row("p4", start + 2 * DAY, "uji.periode")
    const q = "action=uji.periode&dari=2026-12-05&sampai=2026-12-06"
    expect((await page(admin, q)).items.map((x) => x.id)).toEqual(["p3", "p2", "p1"])
    const first = await page(admin, `${q}&limit=2`)
    expect(first.hasMore).toBe(true)
    const last = first.items.at(-1)!
    const rest = await page(admin, `${q}&limit=2&before=${last.at}&before_id=${last.id}`)
    expect([rest.items.map((x) => x.id), rest.hasMore]).toEqual([["p1"], false])
    for (const bad of ["dari=2026-02-30", "dari=2026-12-06&sampai=2026-12-05", "sampai=kemarin"]) expect(await code(await ownerGet(`/sistem/audit?${bad}`, admin))).toBe("INVALID_PERIOD")
  })
})
