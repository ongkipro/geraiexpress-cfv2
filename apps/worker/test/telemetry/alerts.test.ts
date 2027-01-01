import { env, exports } from "cloudflare:workers"
import { createScheduledController, createExecutionContext, waitOnExecutionContext } from "cloudflare:test"
import { describe, expect, it, vi } from "vitest"
import { ALERT_DEDUP_MS, sendAlert } from "../../src/telemetry/alerts"
import { runChecks } from "../../src/telemetry/checks"
import worker from "../../src/index"

describe("owner alert channel (TASK-110)", () => {
  it("delivers to the webhook once per key per 30 min; logs only without a webhook", async () => {
    const sent: { url: string; body: string }[] = []
    const fake: typeof fetch = async (url, init) => {
      sent.push({ url: String(url), body: String(init?.body) })
      return new Response("ok")
    }
    const e = { DB: env.DB, GX_ENV: "staging" as const, ALERT_WEBHOOK_URL: "https://chat.example/hook" }
    const a = { key: "test_dryrun", severity: "warn" as const, text: "Uji alert (dry run)" }
    const t0 = 1_800_000_000_000
    expect(await sendAlert(e, a, t0, fake)).toBe("sent")
    expect(await sendAlert(e, a, t0 + 60_000, fake)).toBe("suppressed")
    expect(await sendAlert(e, a, t0 + ALERT_DEDUP_MS, fake)).toBe("sent")
    expect(sent).toHaveLength(2)
    expect(JSON.parse(sent[0]!.body)).toEqual({ text: "[GeraiExpress staging] Uji alert (dry run)", key: "test_dryrun", severity: "warn" })
    expect(await sendAlert({ DB: env.DB, GX_ENV: "local" as const }, { ...a, key: "test_logged" }, t0, fake)).toBe("logged")
    expect(sent).toHaveLength(2)
  })

  it("a webhook failure is reported, never thrown, and the next check retries within the window", async () => {
    const e = { DB: env.DB, GX_ENV: "staging" as const, ALERT_WEBHOOK_URL: " https://chat.example/hook " }
    expect(await sendAlert(e, { key: "test_fail", severity: "error", text: "x" }, 1, async () => new Response("no", { status: 500 }))).toBe("failed")
    expect(await sendAlert(e, { key: "test_fail", severity: "error", text: "x" }, 2, async () => new Response("ok"))).toBe("sent")
    expect(await sendAlert(e, { key: "test_throw", severity: "error", text: "x" }, 1, async () => { throw new Error("down") })).toBe("failed")
    expect(await sendAlert({ ...e, ALERT_WEBHOOK_URL: "   " }, { key: "test_blank", severity: "warn", text: "x" }, 1)).toBe("logged")
    await expect(sendAlert(e, { key: "Bad Key!", severity: "warn", text: "x" }, 1)).rejects.toThrow()
  })

  it("a Telegram bot address gets chat_id and text at sendMessage, and the token is never logged", async () => {
    const logged: string[] = []
    const spies = (["log", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a) => void logged.push(a.map(String).join(" "))))
    const sent: { url: string; body: string }[] = []
    const answer = (status: number, ok: boolean): typeof fetch => async (url, init) => {
      sent.push({ url: String(url), body: String(init?.body) })
      return Response.json({ ok }, { status })
    }
    const send = (key: string, hook: string, f: typeof fetch) => sendAlert({ DB: env.DB, GX_ENV: "staging" as const, ALERT_WEBHOOK_URL: hook }, { key, severity: "error", text: "Uji" }, 1, f)
    try {
      expect(await send("tg_ok", "https://api.telegram.org/bot1:CONTOH/sendMessage?chat_id=-100200", answer(200, true))).toBe("sent")
      expect(sent).toEqual([{ url: "https://api.telegram.org/bot1:CONTOH/sendMessage", body: JSON.stringify({ chat_id: "-100200", text: "[GeraiExpress staging] Uji" }) }])
      expect(await send("tg_short", "https://api.telegram.org/bot1:CONTOH?chat_id=@kanal", answer(200, true))).toBe("sent")
      expect(sent[1]!.url).toBe("https://api.telegram.org/bot1:CONTOH/sendMessage")
      expect(await send("tg_refused", "https://api.telegram.org/bot1:CONTOH/sendMessage?chat_id=1", answer(200, false))).toBe("failed")
      expect(await send("tg_status", "https://api.telegram.org/bot1:CONTOH/sendMessage?chat_id=1", answer(401, false))).toBe("failed")
      sent.length = 0
      expect(await send("tg_nochat", "https://api.telegram.org/bot1:CONTOH/sendMessage", answer(200, true))).toBe("failed")
      expect(await send("tg_nourl", "bukan alamat CONTOH", answer(200, true))).toBe("failed")
      expect(sent).toEqual([])
    } finally {
      spies.forEach((x) => x.mockRestore())
    }
    expect(logged.join("\n")).toContain("delivery_failed")
    expect(logged.join("\n")).not.toContain("CONTOH")
  })

  it("the webhook payload is redacted", async () => {
    let body = ""
    await sendAlert({ DB: env.DB, GX_ENV: "staging" as const, ALERT_WEBHOOK_URL: "https://chat.example/hook" }, { key: "test_redact", severity: "warn", text: "gagal untuk 081234567890 di /api/public/SELLERKEY1/order" }, 1, async (_u, init) => {
      body = String(init?.body)
      return new Response("ok")
    })
    expect(body).not.toContain("081234567890")
    expect(body).not.toContain("SELLERKEY1")
  })

  it("the recovery check fires when a tenant is in recovery", async () => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('alert-t', 'alert-t', 'A', 'active', 1, 1)"),
      env.DB.prepare("INSERT INTO tenant_schema_versions (tenant_id, schema_version, state, updated_at) VALUES ('alert-t', 1, 'recovery', 1)"),
    ])
    const sent: string[] = []
    const r = await runChecks({ DB: env.DB, GX_ENV: "staging" as const, ALERT_WEBHOOK_URL: "https://chat.example/hook" }, 2_000_000_000_000, async (_u, init) => {
      sent.push(String(init?.body))
      return new Response("ok")
    })
    expect(r).toEqual([{ key: "tenant_recovery", outcome: "sent" }])
    expect(sent[0]).toContain("pemulihan")
    await env.DB.prepare("DELETE FROM tenant_schema_versions WHERE tenant_id = 'alert-t'").run()
  })

  it("only the */5 cron runs the checks and records the alert", async () => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('cron-t', 'cron-t', 'C', 'active', 1, 1)"),
      env.DB.prepare("INSERT INTO tenant_schema_versions (tenant_id, schema_version, state, updated_at) VALUES ('cron-t', 1, 'recovery', 1)"),
      env.DB.prepare("DELETE FROM alert_state WHERE alert_key = 'tenant_recovery'"),
    ])
    try {
      const hourly = createExecutionContext()
      await worker.scheduled!(createScheduledController({ cron: "0 * * * *", scheduledTime: Date.now() }), env, hourly)
      await waitOnExecutionContext(hourly)
      expect(await env.DB.prepare("SELECT 1 FROM alert_state WHERE alert_key = 'tenant_recovery'").first()).toBeNull()
      const five = createExecutionContext()
      await worker.scheduled!(createScheduledController({ cron: "*/5 * * * *", scheduledTime: Date.now() }), env, five)
      await waitOnExecutionContext(five)
      expect(await env.DB.prepare("SELECT count FROM alert_state WHERE alert_key = 'tenant_recovery'").first()).toEqual({ count: 1 })
    } finally {
      await env.DB.prepare("DELETE FROM tenant_schema_versions WHERE tenant_id = 'cron-t'").run()
    }
    expect(exports.default).toBeDefined()
  })

  it("alerts when MENGANTAR_PUBLIC_READ_KEY is missing or placeholder in non-local mode (TASK-713c)", async () => {
    const { areaSearchKeyConfigured } = await import("../../src/telemetry/checks")
    const dummyCtx = { snapshots: async () => [], fetchImpl: fetch }
    const missing = await areaSearchKeyConfigured(
      { DB: env.DB, GX_ENV: "production", MENGANTAR_PUBLIC_ORIGIN: "https://api-public.mengantar.com" },
      1,
      dummyCtx,
    )
    expect(missing?.key).toBe("area_search_key_missing")
    const placeholder = await areaSearchKeyConfigured(
      { DB: env.DB, GX_ENV: "staging", MENGANTAR_PUBLIC_ORIGIN: "https://sandbox.mengantar.com", MENGANTAR_PUBLIC_READ_KEY: "placeholder-public-read-key" },
      1,
      dummyCtx,
    )
    expect(placeholder?.key).toBe("area_search_key_missing")
    const okReal = await areaSearchKeyConfigured(
      { DB: env.DB, GX_ENV: "production", MENGANTAR_PUBLIC_ORIGIN: "https://api-public.mengantar.com", MENGANTAR_PUBLIC_READ_KEY: "real-seller-read-key-123456" },
      1,
      dummyCtx,
    )
    expect(okReal).toBeNull()
    const okLocal = await areaSearchKeyConfigured(
      { DB: env.DB, GX_ENV: "local", MENGANTAR_PUBLIC_ORIGIN: "mock" },
      1,
      dummyCtx,
    )
    expect(okLocal).toBeNull()
  })
})
