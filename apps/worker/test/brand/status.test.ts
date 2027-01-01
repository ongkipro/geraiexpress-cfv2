// `geraiexpress.com/status` and `/pembaruan` (DEC-380, DEC-405): what counts as a disturbance, and what the public page may never show.
import { env, exports } from "cloudflare:workers"
import { afterEach, describe, expect, it } from "vitest"
import { serviceStatus, UPDATES, VERSION } from "../../src/brand/status"
import { DEMO_TENANT_ID } from "../../src/demo/constants"

const now = Date.now()
const minute = Math.floor(now / 60_000)
const call = (route: string, outcome: string, count: number, at = minute - 5, tenant = "status-t") =>
  env.DB.prepare("INSERT INTO public_api_events (tenant_id, minute, outcome, route, count) VALUES (?, ?, ?, ?, ?)").bind(tenant, at, outcome, route, count).run()
const alert = (key: string, at: number) => env.DB.prepare("INSERT INTO alert_state (alert_key, last_sent_at, count) VALUES (?, ?, 1)").bind(key, at).run()
const states = async () => Object.fromEntries((await serviceStatus(env.DB, now)).map((s) => [s.name, s.state]))
const page = async (path = "/status") => {
  const r = await exports.default.fetch(`http://geraiexpress.localhost:8787${path}`, { redirect: "manual" })
  return { r, h: await r.text() }
}

afterEach(async () => {
  await env.DB.prepare("DELETE FROM public_api_events WHERE tenant_id IN ('status-t', ?)").bind(DEMO_TENANT_ID).run()
  await env.DB.prepare("DELETE FROM alert_state WHERE alert_key IN ('relay_down','email_failure_rate')").run()
})

describe("DEC-380 public status", () => {
  it("is normal without calls, with a few failures among many, with refused keys, old failures and demo calls", async () => {
    await call("/order/estimate", "ok", 20)
    await call("/order/estimate", "timeout", 5)
    await call("POST /order", "unauthorized", 9)
    await call("/order", "error", 9, minute - 45)
    await call("/order/pay-unpaid", "error", 9, minute - 5, DEMO_TENANT_ID)
    await alert("relay_down", now - 60 * 60_000)
    expect(new Set(Object.values(await states()))).toEqual(new Set(["normal"]))
  })

  it("says which service is disturbed, and only that one", async () => {
    await call("/order/estimate", "timeout", 3)
    await call("/order/estimate", "ok", 3)
    await call("POST /order", "error", 2)
    await alert("email_failure_rate", now - 10 * 60_000)
    expect(await states()).toEqual({ "Aplikasi gerai": "normal", "Cek ongkir": "terganggu", "Buat kiriman dan resi": "normal", "Status paket": "normal", "Email dan kode masuk": "terganggu", "Pendaftaran gerai baru": "normal" })
    const { r, h } = await page()
    expect(r.headers.get("cache-control")).toBe("no-store")
    expect(h).toContain('<h1 id="page-title">2 Layanan Terganggu</h1>')
    // No gerai, route, alert key or count leaves the platform.
    for (const secret of ["status-t", "/order", "email_failure_rate", "timeout", "Relay"]) expect(h).not.toContain(secret)
  })

  it("an unreadable database is a disturbance of the app and never shown as normal", async () => {
    const broken = { prepare: () => ({ bind: () => ({ all: () => Promise.reject(new Error("D1 down")) }) }) } as unknown as D1Database
    const s = await serviceStatus(broken, now)
    expect(s[0]!.state).toBe("terganggu")
    expect(s.slice(1).every((x) => x.state === "tidak_terbaca")).toBe(true)
  })

  it("/status says what works and leaves the changes to /pembaruan, newest first; /log leads there", async () => {
    const status = (await page()).h
    expect(status).toContain('<h1 id="page-title">Semua Layanan Normal</h1>')
    expect(status).toContain('href="/pembaruan"')
    expect(status).not.toContain('class="upd"')
    const log = (await page("/log")).r
    expect([log.status, log.headers.get("location")]).toEqual([301, "/pembaruan"])
    expect(UPDATES.map((u) => u.date)).toEqual(UPDATES.map((u) => u.date).sort().reverse())
    const { h } = await page("/pembaruan")
    expect(h).toContain(`Versi ${VERSION}`)
    for (const u of UPDATES) expect(h).toContain(`<time datetime="${u.date}">`)
    // Short enough to read at a glance, and every point that links leads to a page (DEC-406).
    for (const u of UPDATES) {
      expect(u.items.length, u.date).toBeLessThanOrEqual(5)
      for (const [, text, href] of u.items) {
        expect(text.length, text).toBeLessThanOrEqual(70)
        if (href === "https://geraimitra.com/") expect((await exports.default.fetch("http://geraimitra.localhost:8787/")).status, href).toBe(200)
        else if (href) expect((await page(href)).r.status, href).toBe(200)
      }
    }
  })
})
