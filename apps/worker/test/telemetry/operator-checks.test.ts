// TASK-602 operator checks (OBSERVABILITY.md): each alert fires on a synthetic breach and stays quiet just below its
// threshold; the Public API hook counts outcomes without a key and alerts on IP_NOT_ALLOWED; the drill endpoint
// sends one message per alert key.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { enqueueOutbox } from "../../src/do/gerai-vault/core/outbox"
import type { HealthSnapshot } from "../../src/do/gerai-vault"
import { bulkBatchStuck, CHECKS, discountOverdue, emailFailureRate, financeSyncAge, issueFailedStreak, issueReconciliationRate, issueVolumeSpike, LOGIN_CODE_WRONG, loginCodeGuessing, publicApiAuthSpike, relayDown, REPEATING_ALERTS, webhookInboxAge } from "../../src/telemetry/checks"
import { ALERT_KEYS } from "../../src/ops/alert-drill"
import { clearMengantarConfigCache, publicClient, routeLabel } from "../../src/mengantar/factory"
import { mockFaults, resetMock } from "../../src/mengantar/mock"
import { checkoutGerai } from "../dispatch/helpers"

const NOW = 2_100_000_000_000
const base: HealthSnapshot = { oldestInboxAgeMs: null, issues30m: 0, reconciliation30m: 0, failedStreak: false, lastIssueError: null, financeLastOkAgeMs: 1000, financeEverRan: true, connected: true, issuesLastHour: 0, issuesBaselineHourly: 0, stuckBatches: 0 }
const ctx = (snaps: Array<Partial<HealthSnapshot>>, fetchImpl: typeof fetch = fetch) => ({ snapshots: async () => snaps.map((s, i) => ({ tenantId: `t${i}`, s: { ...base, ...s } })), fetchImpl })
const e = { DB: env.DB, GX_ENV: "staging" as const }

beforeEach(() => resetMock())

describe("operator checks fire on a synthetic breach (TASK-602)", () => {
  it("issue health: reconciliation > 2 % of ≥ 10 issues; failed streak", async () => {
    expect(await issueReconciliationRate(e, NOW, ctx([{ issues30m: 100, reconciliation30m: 2 }]))).toBeNull()
    expect((await issueReconciliationRate(e, NOW, ctx([{ issues30m: 100, reconciliation30m: 3 }])))!.key).toBe("issue_reconciliation_rate")
    expect((await issueFailedStreak(e, NOW, ctx([{ failedStreak: true }])))!.key).toBe("issue_failed_streak")
    // TASK-748: the alert names the gerai (slug from D1, id when unknown) and the newest refusal from the journal.
    await env.DB.prepare("INSERT OR IGNORE INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('t0', 'tokostreak', 'Toko Streak', 'active', 0, 0)").run()
    const streak = (await issueFailedStreak(e, NOW, ctx([{ failedStreak: true, lastIssueError: "ORDER_REJECTED: HTTP_400 Seller is not allowed to create order" }, { failedStreak: true }])))!
    expect(streak.text).toContain("2 gerai gagal menerbitkan resi")
    expect(streak.text).toContain("tokostreak: ORDER_REJECTED: HTTP_400 Seller is not allowed to create order")
    expect(streak.text).toContain("t1: alasan tidak tercatat")
    // Separate checks: a streak at one gerai never hides a reconciliation storm elsewhere.
    expect((await issueReconciliationRate(e, NOW, ctx([{ failedStreak: true }, { issues30m: 100, reconciliation30m: 10 }])))!.key).toBe("issue_reconciliation_rate")
  })

  it("webhook inbox older than 15 min; finance sync older than 60 min (connected, ran before)", async () => {
    expect(await webhookInboxAge(e, NOW, ctx([{ oldestInboxAgeMs: 15 * 60_000 }]))).toBeNull()
    expect((await webhookInboxAge(e, NOW, ctx([{ oldestInboxAgeMs: 15 * 60_000 + 1 }])))!.key).toBe("webhook_inbox_age")
    expect(await financeSyncAge(e, NOW, ctx([{ financeLastOkAgeMs: 60 * 60_000 }]))).toBeNull()
    expect(await financeSyncAge(e, NOW, ctx([{ financeLastOkAgeMs: 2 * 3600_000, connected: false }]))).toBeNull()
    // Connected but never synced (measured from connection time) also alerts once 60 min passed.
    expect((await financeSyncAge(e, NOW, ctx([{ financeLastOkAgeMs: 61 * 60_000, financeEverRan: false }])))!.key).toBe("finance_sync_age")
    expect((await financeSyncAge(e, NOW, ctx([{ financeLastOkAgeMs: 60 * 60_000 + 1 }])))!.key).toBe("finance_sync_age")
  })

  it("a Paket Massal that stands still names its gerai", async () => {
    await env.DB.prepare("INSERT OR IGNORE INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('t1', 'tokomacet', 'Toko Macet', 'active', 0, 0)").run()
    expect(await bulkBatchStuck(e, NOW, ctx([{}, {}]))).toBeNull()
    expect((await bulkBatchStuck(e, NOW, ctx([{}, { stuckBatches: 2 }])))!).toMatchObject({ key: "bulk_batch_stuck", severity: "warn", text: expect.stringContaining("1 gerai (tokomacet: 2 Paket Massal)") as string })
    expect(REPEATING_ALERTS.has("bulk_batch_stuck")).toBe(true)
  })

  it("issue volume > 3× baseline (floor 20/h); Public API 401/403 spike ≥ 5 per tenant per hour", async () => {
    expect(await issueVolumeSpike(e, NOW, ctx([{ issuesLastHour: 30, issuesBaselineHourly: 10 }]))).toBeNull()
    expect((await issueVolumeSpike(e, NOW, ctx([{ issuesLastHour: 31, issuesBaselineHourly: 10 }])))!.key).toBe("public_api_issue_volume_spike")
    const m = Math.floor(NOW / 60_000)
    await env.DB.prepare("INSERT INTO public_api_events (tenant_id, minute, outcome, route, count) VALUES ('spike-t', ?, 'unauthorized', '/order', 4)").bind(m - 10).run()
    expect(await publicApiAuthSpike(e, NOW, ctx([]))).toBeNull()
    await env.DB.prepare("INSERT INTO public_api_events (tenant_id, minute, outcome, route, count) VALUES ('spike-t', ?, 'forbidden', '/order', 1)").bind(m - 5).run()
    expect((await publicApiAuthSpike(e, NOW, ctx([])))!.key).toBe("public_api_auth_spike")
    // Every gerai over the limit is named (slug from D1, id when unknown), worst first: one never hides another.
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('spike-u', 'tokolonjak', 'Toko Lonjak', 'active', 0, 0)"),
      env.DB.prepare("INSERT INTO public_api_events (tenant_id, minute, outcome, route, count) VALUES ('spike-u', ?, 'forbidden', '/order', 9)").bind(m - 5),
    ])
    expect((await publicApiAuthSpike(e, NOW, ctx([])))!.text).toContain("2 gerai (tokolonjak: 9 kali; spike-t: 5 kali)")
    const volume = await issueVolumeSpike(e, NOW, ctx([{ issuesLastHour: 31, issuesBaselineHourly: 10 }, { issuesLastHour: 30, issuesBaselineHourly: 10 }, { issuesLastHour: 40, issuesBaselineHourly: 2 }]))
    expect(volume!.text).toContain("2 gerai")
    expect(volume!.text).toContain("t2: 40/jam, biasanya 2.0/jam")
    // TASK-747: the 5-minute check reads only 401/403 rows through the covering index, not every counter of the hour.
    const plan = await env.DB.prepare("EXPLAIN QUERY PLAN SELECT tenant_id, SUM(count) AS n FROM public_api_events WHERE outcome IN ('unauthorized','forbidden') AND minute >= ? GROUP BY tenant_id HAVING SUM(count) >= ? ORDER BY n DESC").bind(m - 60, 5).all<{ detail: string }>()
    expect(plan.results.map((r) => r.detail).join(" | ")).toContain("COVERING INDEX public_api_events_outcome_minute")
  })

  it("relay down ≥ 5 minutes (two checks), cleared when reachable", async () => {
    const relayEnv = { ...e, PARTNER_RELAY_URL: "https://relay.test", PARTNER_TRANSPORT: "relay" as const }
    const down = async () => new Response("no", { status: 502 })
    const up = async () => new Response('{"ok":true}')
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = 'relay_down_since'").run()
    expect(await relayDown(relayEnv, NOW, ctx([], down))).toBeNull()
    expect(await relayDown(relayEnv, NOW + 4 * 60_000, ctx([], down))).toBeNull()
    expect((await relayDown(relayEnv, NOW + 5 * 60_000, ctx([], down)))!.key).toBe("relay_down")
    expect(await relayDown(relayEnv, NOW + 6 * 60_000, ctx([], up))).toBeNull()
    expect(await relayDown(relayEnv, NOW + 7 * 60_000, ctx([], down))).toBeNull()
  })

  it("relay check probes the address saved in the console, not the deploy variable it replaced", async () => {
    const relayEnv = { ...e, PARTNER_RELAY_URL: "https://relay-lama.test", PARTNER_TRANSPORT: "relay" as const }
    const seen: string[] = []
    const onlyNew = (async (u: string) => (seen.push(String(u)), new Response("{}", { status: String(u).startsWith("https://relay-baru.test/") ? 200 : 502 }))) as unknown as typeof fetch
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = 'relay_down_since'").run()
    await env.DB.prepare("UPDATE platform_partner_config SET relay_url = 'https://relay-baru.test' WHERE id = 1").run()
    clearMengantarConfigCache()
    try {
      expect(await relayDown(relayEnv, NOW, ctx([], onlyNew))).toBeNull()
      expect(await relayDown(relayEnv, NOW + 6 * 60_000, ctx([], onlyNew))).toBeNull()
      expect(seen).toEqual(["https://relay-baru.test/healthz", "https://relay-baru.test/healthz"])
    } finally {
      await env.DB.prepare("UPDATE platform_partner_config SET relay_url = NULL WHERE id = 1").run()
      clearMengantarConfigCache()
    }
  })

  it("email failure > 5 % of ≥ 20 per hour; discount rules past 2 × SLA", async () => {
    const t = NOW - 10 * 60_000
    const ins = (i: number, state: string) => env.DB.prepare("INSERT INTO email_outbox (id, template_id, to_email_hash, state, attempts, next_attempt_at, expires_at, created_at) VALUES (?, 'signup_otp', 'h', ?, 1, 0, ?, ?)").bind(`drill-mail-${i}`, state, NOW + 1, t)
    await env.DB.batch([...Array.from({ length: 19 }, (_, i) => ins(i, "sent")), ins(19, "failed")])
    expect(await emailFailureRate(e, NOW, ctx([]))).toBeNull() // 1/20 = 5 %, not above
    await env.DB.batch([ins(20, "expired")])
    expect((await emailFailureRate(e, NOW, ctx([])))!.key).toBe("email_failure_rate")
    await env.DB.prepare("DELETE FROM email_outbox WHERE id LIKE 'drill-mail-%'").run()
    // Hard bounces per day: > 5 % of sent + bounced (min 20) alerts.
    const { emailBounceRate } = await import("../../src/telemetry/checks")
    const ins2 = (i: number, state: string, code: string | null) => env.DB.prepare("INSERT INTO email_outbox (id, template_id, to_email_hash, state, attempts, next_attempt_at, expires_at, created_at, last_error_code) VALUES (?, 'signup_otp', 'h', ?, 1, 0, ?, ?, ?)").bind(`drill-b-${i}`, state, NOW + 1, t, code)
    await env.DB.batch([...Array.from({ length: 19 }, (_, i) => ins2(i, "sent", null)), ins2(19, "suppressed", "E_DELIVERY_FAILED")])
    expect(await emailBounceRate(e, NOW, ctx([]))).toBeNull()
    await env.DB.batch([ins2(20, "suppressed", "E_DELIVERY_FAILED")])
    expect((await emailBounceRate(e, NOW, ctx([])))!.key).toBe("email_bounce_rate")
    await env.DB.prepare("DELETE FROM email_outbox WHERE id LIKE 'drill-b-%'").run()

    const g = await checkoutGerai("alertdiskon")
    await env.DB.prepare("UPDATE tenant_discount_rules SET verification_state = 'sesuai' WHERE verification_state = 'belum_diterapkan'").run()
    expect(await discountOverdue(e, NOW, ctx([]))).toBeNull()
    await env.DB.prepare("UPDATE tenant_discount_rules SET verification_state = 'belum_diterapkan', requested_at = ? WHERE tenant_id = ? AND service_code = (SELECT MIN(service_code) FROM tenant_discount_rules WHERE tenant_id = ?)").bind(NOW - 121 * 60_000, g.tenantId, g.tenantId).run()
    expect((await discountOverdue(e, NOW, ctx([])))!.key).toBe("discount_overdue")
  })

  it("a small pilot: 3 failed emails and none sent within the hour alert, long before 20 emails", async () => {
    const at = NOW + 40 * 86_400_000
    const ins = (i: number, state: string, created = at - 10 * 60_000, code: string | null = null) => env.DB.prepare("INSERT INTO email_outbox (id, template_id, to_email_hash, state, attempts, next_attempt_at, expires_at, created_at, last_error_code) VALUES (?, 'signup_otp', 'h', ?, 1, 0, ?, ?, ?)").bind(`pilot-mail-${i}`, state, at + 1, created, code)
    // Two in the hour; one older, one replaced by a newer code and one still waiting do not count.
    await env.DB.batch([ins(0, "failed"), ins(1, "expired"), ins(2, "failed", at - 61 * 60_000), ins(3, "expired", undefined, "SUPERSEDED"), ins(4, "queued")])
    expect(await emailFailureRate(e, at, ctx([]))).toBeNull()
    await ins(5, "failed").run()
    expect(await emailFailureRate(e, at, ctx([]))).toMatchObject({ key: "email_failure_rate", text: expect.stringContaining("3 dari 3 email transaksi 1 jam terakhir gagal/kedaluwarsa (tidak ada yang terkirim)") as string })
    // One that arrived proves that sending works: the rate takes over.
    await ins(6, "sent").run()
    expect(await emailFailureRate(e, at, ctx([]))).toBeNull()
    await env.DB.prepare("DELETE FROM email_outbox WHERE id LIKE 'pilot-mail-%'").run()
  })

  it("a check that crashes is reported once, by name, never with its error; the other checks go on", async () => {
    const { runChecks } = await import("../../src/telemetry/checks")
    const at = NOW + 50 * 86_400_000
    const real = env.DB
    const broken = { ...e, GX_ENV: "staging" as const, ALERT_WEBHOOK_URL: "https://chat.example/hook", DB: { prepare: (q: string) => { if (/email_outbox|login_codes/.test(q)) throw new Error("D1_ERROR rahasia 081234567890"); return real.prepare(q) } } as unknown as D1Database }
    const sent: Array<{ key: string; text: string }> = []
    const hook = (async (_u: unknown, init?: RequestInit) => (sent.push(JSON.parse(String(init?.body)) as { key: string; text: string }), new Response("ok"))) as unknown as typeof fetch
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
    try {
      const r = await runChecks(broken, at, hook)
      expect(r.filter((x) => x.outcome === "error").map((x) => x.key)).toEqual(["emailFailureRate", "emailBounceRate", "loginCodeGuessing"])
      expect(r.at(-1)).toEqual({ key: "check_failed", outcome: "sent" })
      const mine = sent.filter((x) => x.key === "check_failed")
      expect(mine).toHaveLength(1)
      expect(mine[0]!.text).toContain("Pemeriksaan otomatis gagal dijalankan: emailFailureRate, emailBounceRate, loginCodeGuessing.")
      expect(JSON.stringify(sent)).not.toMatch(/D1_ERROR|rahasia/)
      // Five minutes later it still fails: no second message.
      expect((await runChecks(broken, at + 300_000, hook)).at(-1)).toEqual({ key: "check_failed", outcome: "suppressed" })
      expect((await runChecks(e, at + 600_000, hook)).some((x) => x.key === "check_failed")).toBe(false)
      // With D1 down there is nowhere to claim the message: the run still ends normally.
      const down = { ...e, DB: { prepare: () => { throw new Error("down") } } as unknown as D1Database }
      expect((await runChecks(down, at, hook)).at(-1)).toEqual({ key: "check_failed", outcome: "error" })
    } finally {
      quiet.mockRestore()
    }
  })

  it("sign-in code guessing: 30 wrong tries in an hour or 150 in a day over all addresses; a right try is not one", async () => {
    const row = (id: string, attempts: number, consumed: number | null, created: number) =>
      env.DB.prepare("INSERT INTO login_codes (id, email_hash, code_hash, ip_hash, attempts, expires_at, consumed_at, created_at) VALUES (?1, 'gh-' || ?1, 'c', 'i', ?2, ?4, ?3, ?4)").bind(id, attempts, consumed, created)
    const recent = NOW - 10 * 60_000
    // 29 wrong: 5 codes x 5, plus 4 wrong and 1 right on a sixth; older and only-right codes do not count.
    await env.DB.batch([...[1, 2, 3, 4, 5].map((i) => row(`g${i}`, 5, null, recent)), row("g6", 5, NOW, recent), row("g7", 1, NOW, recent), row("g8", 5, null, NOW - 71 * 60_000)])
    expect(LOGIN_CODE_WRONG).toEqual({ hour: 30, day: 150 })
    expect(await loginCodeGuessing(e, NOW, ctx([]))).toBeNull()
    await row("g9", 1, null, recent).run()
    const alert = (await loginCodeGuessing(e, NOW, ctx([])))!
    expect(alert).toMatchObject({ key: "login_code_guessing", severity: "warn" })
    expect(alert.text).toContain("30 kali dalam 1 jam, 35 kali dalam 24 jam, pada 8 alamat email")
    expect(alert.text).not.toContain("gh-")
    expect(CHECKS).toContain(loginCodeGuessing)
    // The slow campaign: nothing in the last hour, 149 then 150 in the day; the day before does not count.
    const slow = NOW + 10 * 86_400_000
    await env.DB.batch([...Array.from({ length: 29 }, (_, i) => row(`s${i}`, 5, null, slow - (2 + (i % 20)) * 3600_000)), row("s29", 4, null, slow - 5 * 3600_000), row("s30", 5, null, slow - 25 * 3600_000)])
    expect(await loginCodeGuessing(e, slow, ctx([]))).toBeNull()
    await row("s31", 1, null, slow - 5 * 3600_000).run()
    expect((await loginCodeGuessing(e, slow, ctx([])))!.text).toContain("0 kali dalam 1 jam, 150 kali dalam 24 jam")
  })

  it("Public API hook: counts per tenant/minute/outcome/route without the key; IP_NOT_ALLOWED alerts at once", async () => {
    expect(routeLabel("https://x.test/api/public/SECRETKEY123/order/estimate?a=1")).toBe("/order/estimate")
    const g = await checkoutGerai("alertpublik")
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = 'public_api_ip_not_allowed'").run()
    await publicClient(env, "SECRETKEY123", g.tenantId).searchArea("tebet")
    mockFaults.publicIpNotAllowed = true
    await expect(publicClient(env, "SECRETKEY123", g.tenantId).searchArea("tebet")).rejects.toThrow()
    const rows = await env.DB.prepare("SELECT outcome, route, count FROM public_api_events WHERE tenant_id = ? ORDER BY outcome").bind(g.tenantId).all<{ outcome: string; route: string; count: number }>()
    expect(rows.results).toEqual([{ outcome: "ip_not_allowed", route: "/address/search", count: 1 }, { outcome: "ok", route: "/address/search", count: 1 }])
    expect(JSON.stringify(rows.results)).not.toContain("SECRETKEY123")
    expect(await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = 'public_api_ip_not_allowed'").first()).toEqual({ count: 1 })
  })

  it("every alert key in the code is in the drill and in OBSERVABILITY.md", () => {
    const sources = import.meta.glob("../../src/**/*.ts", { query: "?raw", import: "default", eager: true })
    const contract = Object.values(import.meta.glob("../../../../OBSERVABILITY.md", { query: "?raw", import: "default", eager: true }))[0]!
    const keys = new Set(Object.values(sources).flatMap((src) => [...src.matchAll(/key: ["`]([a-z_]+)(?:\.\$\{[^"`]*)?["`][^\n]*,\s*severity:/g)].map((x) => x[1]!)))
    keys.delete("drill")
    keys.add("public_api_ip_not_allowed") // built in @gx/telemetry
    expect([...keys].sort()).toEqual([...ALERT_KEYS].sort())
    // `Masih terjadi` needs to know which keys the five-minute checks send again: exactly the ones raised there.
    const checks = Object.entries(sources).find(([p]) => p.endsWith("/telemetry/checks.ts"))![1]
    const raised = new Set([...checks.matchAll(/key: ["`]([a-z_]+)/g)].map((x) => x[1]!))
    expect([...REPEATING_ALERTS].sort()).toEqual([...raised].sort())
    for (const k of ALERT_KEYS) expect(contract).toMatch(new RegExp(`\`${k}(\\.\\*)?\``))
    // Every key has one runbook row with a check, a mitigation and an escalation; no row is left of a removed key.
    const table = contract.slice(contract.indexOf("### Alert keys"))
    const runbook = [...table.matchAll(/^\| `([a-z_]+)(?:\.\*)?` \|([^|\n]+)\|([^|\n]+)\|([^|\n]+)\|$/gm)]
    expect(runbook.map((r) => r[1]!).sort()).toEqual([...ALERT_KEYS].sort())
    for (const [, key, ...steps] of runbook) for (const step of steps) expect(step.trim().length, `${key}: ${step}`).toBeGreaterThan(3)
  })

  it("queue consumers report each finance sync and applied webhook", async () => {
    const { consumeFinanceBatch } = await import("../../src/cron/finance")
    const { consumeWebhookBatch } = await import("../../src/webhooks/ingest")
    const vault = (o: object) => ({ ...env, GERAI_VAULT: { idFromName: (n: string) => n, get: () => o, getByName: () => o } }) as unknown as Env
    const msg = (body: unknown) => ({ messages: [{ body, ack: () => undefined, retry: () => undefined }] }) as unknown as MessageBatch<never>
    const lines: string[] = []
    const spies = (["log", "warn", "error"] as const).map((k) => vi.spyOn(console, k).mockImplementation((l) => void lines.push(String(l))))
    const run = { pages: 1, newRows: 2, error: null }
    try {
      const f = { tenant_id: "t1", trigger: "cron" }
      await consumeFinanceBatch(msg(f), vault({ financeSync: async () => ({ ok: true, value: run }) }))
      await consumeFinanceBatch(msg(f), vault({ financeSync: async () => ({ ok: true, value: { ...run, error: "HTTP_500" } }) }))
      await consumeFinanceBatch(msg(f), vault({ financeSync: async () => ({ ok: false, refused: "TENANT_NOT_READY" }) }))
      const w = { tenant_id: "t1", event_key: "a".repeat(64) }
      await consumeWebhookBatch(msg(w), vault({ applyWebhook: async () => ({ ok: true, value: { state: "applied", status: null, latencyMs: 1200 } }) }))
      await consumeWebhookBatch(msg(w), vault({ applyWebhook: async () => ({ ok: false, refused: "TENANT_NOT_READY" }) }))
    } finally {
      spies.forEach((x) => x.mockRestore())
    }
    const events = lines.map((l) => JSON.parse(l) as { event: string; labels: { outcome: string }; severity: string; attrs: Record<string, unknown> })
    expect(events.map((x) => [x.event, x.labels.outcome, x.severity])).toEqual([
      ["finance.sync", "ok", "info"], ["finance.sync", "error", "warn"], ["finance.sync", "refused", "warn"], ["webhook.inbox", "applied", "info"], ["webhook.inbox", "apply_refused", "warn"],
    ])
    expect(events[3]!.attrs).toEqual({ tenantId: "t1", latencyMs: 1200 })
  })

  it("an object that cannot write a row to D1 says so and keeps the row; its audit rows name what was acted on", async () => {
    const g = await checkoutGerai("alertoutbox")
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    try {
      const left = await runInDurableObject(g.vault, async (o, s) => {
        await o.flushOutbox()
        s.storage.sql.exec("DELETE FROM outbox")
        enqueueOutbox(s.storage.sql, "shipment_index", "x1x1x1x", 1, { status: null }, Date.now())
        await o.flushOutbox()
        return s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE attempts = 1").one().n
      })
      expect(left).toBe(1)
      const events = warned.mock.calls.map((c) => JSON.parse(String(c[0])) as { event: string; labels: unknown; attrs: Record<string, unknown> })
      expect(events.find((x) => x.event === "tenant.object")).toMatchObject({ labels: { outcome: "outbox_failed" }, attrs: { tenantId: g.tenantId, delivered: 0, failed: 1 } })
    } finally {
      warned.mockRestore()
    }
    const targets = await runInDurableObject(g.vault, (_o, s) => s.storage.sql.exec<{ action: string; target_type: string }>("SELECT DISTINCT action, target_type FROM audit_logs WHERE action LIKE 'contact.%'").toArray())
    expect(targets.length).toBeGreaterThan(0)
    expect(targets.every((x) => x.target_type === "contact")).toBe(true)
  })

  it("no complete daily export for 26 h alerts; a complete run resets it, a failed one does not", async () => {
    const { backupStale, BACKUP_LAST_OK } = await import("../../src/telemetry/checks")
    const { exportAll } = await import("../../src/cron/backup")
    const H = 3600_000
    const g = await checkoutGerai("alertbackup")
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = ?").bind(BACKUP_LAST_OK).run()
    expect(await backupStale(e, NOW, ctx([]))).toBeNull() // first check starts the clock
    expect(await backupStale(e, NOW + 26 * H, ctx([]))).toBeNull()
    expect((await backupStale(e, NOW + 26 * H + 1, ctx([])))!.key).toBe("tenant_backup_stale")
    const broken = new Proxy(env, { get: (t, k) => (k === "GERAI_VAULT" ? { idFromName: () => { throw new Error("down") }, getByName: () => { throw new Error("down") } } : Reflect.get(t, k)) }) as Env
    expect((await exportAll(broken, NOW + 27 * H)).failed).toContain(g.tenantId)
    expect((await backupStale(e, NOW + 27 * H, ctx([])))!.key).toBe("tenant_backup_stale")
    expect((await exportAll(env, NOW + 28 * H)).failed).toEqual([])
    expect(await backupStale(e, NOW + 29 * H, ctx([]))).toBeNull()
  })

  it("a gerai whose object does not answer alerts after one retry; a one-off error and an unprovisioned gerai do not", async () => {
    const { runChecks } = await import("../../src/telemetry/checks")
    const g = await checkoutGerai("alertmati")
    await env.DB.prepare("INSERT OR IGNORE INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('belum-siap', 'belumsiap', 'Belum Siap', 'active', 0, 0)").run()
    const { vaultFor } = await import("../../src/do/gerai-vault/stub")
    const run = async (failures: number, at: number) => {
      let left = failures
      const pick = (id: string) => (id === g.tenantId && left-- > 0 ? { healthSnapshot: async () => { throw new Error("overloaded") } } : vaultFor(env, id))
      const ns = { idFromName: (n: string) => n, get: pick, getByName: pick } as unknown as Env["GERAI_VAULT"]
      return (await runChecks({ DB: env.DB, GX_ENV: "local", GERAI_VAULT: ns }, at)).filter((r) => r.key === "tenant_object_unreachable")
    }
    expect(await run(0, NOW)).toEqual([])
    expect(await run(1, NOW)).toEqual([])
    expect(await run(2, NOW)).toEqual([{ key: "tenant_object_unreachable", outcome: "logged" }])
  })

  it("health snapshot from a real object; drill endpoint sends one message per alert key", async () => {
    const g = await checkoutGerai("alertsnap")
    const { vaultFor } = await import("../../src/do/gerai-vault/stub")
    const s = await vaultFor(env, g.tenantId).healthSnapshot(g.tenantId, Date.now())
    expect(s).toMatchObject({ ok: true, value: { connected: true, issues30m: 0, oldestInboxAgeMs: null } })
    const r = await exports.default.fetch("http://owner.geraiexpress.localhost:8787/internal/ops/alert-drill", { method: "POST", headers: { authorization: "Bearer test-ops-token" } })
    expect(r.status).toBe(200)
    const d = ((await r.json()) as { data: { results: Record<string, string> } }).data.results
    expect(Object.keys(d).sort()).toEqual([...ALERT_KEYS].sort())
    expect((await exports.default.fetch("http://owner.geraiexpress.localhost:8787/internal/ops/alert-drill", { method: "POST" })).status).toBe(401)
  })
})
