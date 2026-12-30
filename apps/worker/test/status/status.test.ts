// DEC-244 `Status Operasional`: the verdict separates setup from faults; the routes are owner-only (Kasir 403), the
// recheck is rate-limited, and the payload carries no money amounts or PII.
import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { buildGeraiStatus, firstShipmentSteps, type StatusInputs } from "../../src/status/gerai"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { appUser } from "../onboarding/helpers"
import { appGet, appPost, configureWebhook, seedConnected } from "../webhooks/helpers"
import "../../src/index"

const NOW = 1_800_000_000_000
const base: StatusInputs = {
  now: NOW,
  onboardingState: "connected",
  webhookState: "active",
  webhookLastEventAt: NOW - 60_000,
  health: { oldestInboxAgeMs: null, issues30m: 3, reconciliation30m: 0, failedStreak: false, lastIssueError: null, financeLastOkAgeMs: 60_000, financeEverRan: true, connected: true, issuesLastHour: 1, issuesBaselineHourly: 1, stuckBatches: 0 },
  counts: { reconciliationNeeded: 0, unpaidHold: 0, failed24h: 0, discrepancies: 0, financeLastOkAt: NOW - 60_000, financeLastRunAt: NOW - 60_000, financeLastError: null, printFormat: "label_10x15_with_stub", outletReady: true, hasCoordinates: true },
  miniSiteHost: "sinarjaya.geraimitra.com",
  domains: [],
}

describe("buildGeraiStatus", () => {
  it("all green → healthy, icon count 0", () => {
    const s = buildGeraiStatus(base)
    expect(s.overall.tone).toBe("healthy")
    expect(s.icon).toEqual({ tone: "healthy", label: "Status operasional: Tidak ada gangguan", count: 0 })
    expect(s.signals.map((x) => x.state)).toEqual(["healthy", "healthy", "healthy", "healthy"])
  })
  it("an unfinished setup is `setup`, never a fault", () => {
    // The webhook is optional: not a setup step, and an unset one never makes the gerai "not ready".
    const s = buildGeraiStatus({ ...base, webhookState: "awaiting_seller_setup" })
    expect(s.overall.tone).toBe("healthy")
    expect(s.setupSteps.map((x) => x.id)).toEqual(["mengantar", "profil", "printer", "minisite"])
    expect(s.signals.find((x) => x.id === "webhook")!.state).toBe("unknown")
    // Copy states what is known: a schedule without a webhook, the webhook when it is active, and never a sync promise
    // for a gerai that is not connected.
    expect(s.signals.find((x) => x.id === "webhook")!.detail).toContain("dijadwalkan diperiksa tiap jam")
    expect(buildGeraiStatus(base).signals.find((x) => x.id === "webhook")!.detail).toBe("Webhook aktif.")
    for (const webhookState of [null, "unconfigured", "awaiting_seller_setup"] as const) {
      const off = buildGeraiStatus({ ...base, onboardingState: "not_connected", webhookState, health: null })
      expect(off.signals.find((x) => x.id === "webhook")).toMatchObject({ state: "unknown", detail: "Belum terhubung ke Mengantar." })
      expect(JSON.stringify(off)).not.toContain("tiap jam")
    }
    // The label format always has a default, so the printer step is never open; the address step names what it checks.
    const d = buildGeraiStatus({ ...base, counts: { ...base.counts!, printFormat: null, hasCoordinates: false } })
    expect(d.setupSteps.find((x) => x.id === "printer")!.done).toBe(true)
    expect(d.setupSteps.find((x) => x.id === "profil")).toMatchObject({ done: true, label: "Alamat titik jemput terisi", detail: expect.stringContaining("Pos Indonesia") as string })
    // A finished step repeats nothing; only the missing map pin above still says what it is for.
    expect(buildGeraiStatus(base).setupSteps.map((x) => [x.done, x.detail])).toEqual([[true, ""], [true, ""], [true, ""], [true, ""]])
    expect(buildGeraiStatus({ ...base, counts: { ...base.counts!, outletReady: false } }).overall.tone).toBe("setup")
    const n = buildGeraiStatus({ ...base, onboardingState: "not_connected", webhookState: null, health: null })
    expect(n.overall.tone).toBe("setup")
    expect(n.signals.every((x) => x.state !== "degraded")).toBe(true)
  })
  it("faults win over setup: secret mismatch, unpaid hold, stale finance, broken domain", () => {
    expect(buildGeraiStatus({ ...base, webhookState: "secret_mismatch" }).overall.tone).toBe("problem")
    const hold = buildGeraiStatus({ ...base, counts: { ...base.counts!, unpaidHold: 2 } })
    expect(hold.overall).toMatchObject({ tone: "problem", title: "1 hal perlu ditangani" })
    expect(hold.signals[0]).toMatchObject({ state: "degraded", actionTo: "/kiriman?tab=menunggu-saldo" })
    expect(buildGeraiStatus({ ...base, counts: { ...base.counts!, financeLastOkAt: NOW - 2 * 3600_000 } }).signals[2]!.state).toBe("degraded")
    // `Sinkronkan Saldo` is offered for a failed or stale sync only: it does not settle an open Selisih.
    const finance = (counts: Partial<NonNullable<StatusInputs["counts"]>>) => buildGeraiStatus({ ...base, counts: { ...base.counts!, ...counts } }).signals[2]!
    expect(finance({ discrepancies: 2 })).toMatchObject({ state: "degraded", actionLabel: "Buka Selisih" })
    expect(finance({ discrepancies: 2 }).recheck).toBeUndefined()
    expect(finance({ discrepancies: 2, financeLastError: "TIMEOUT" }).recheck).toBe("finance_sync")
    expect(finance({ financeLastOkAt: NOW - 2 * 3600_000 }).recheck).toBe("finance_sync")
    const dom = buildGeraiStatus({ ...base, domains: [{ hostname: "kirim.toko.id", state: "moved", lastCheckedAt: NOW }] })
    expect(dom.icon).toMatchObject({ tone: "problem", count: 1 })
    expect(dom.signals[3]).toMatchObject({ state: "degraded", recheck: "domain_check" })
  })
})

describe("firstShipmentSteps", () => {
  const ready = { onboardingState: "connected", outletReady: true, hasCoordinates: true, balanceIdr: 50_000 }
  const saldo = (balanceIdr: number | null, onboardingState = "connected") => firstShipmentSteps({ ...ready, onboardingState, balanceIdr }).find((x) => x.id === "saldo")!
  it("five steps; the test print and the first resi are never ticked", () => {
    expect(firstShipmentSteps(ready).map((x) => [x.id, x.done])).toEqual([["mengantar", true], ["profil", true], ["saldo", true], ["cetak", null], ["kiriman", false]])
    expect(firstShipmentSteps({ ...ready, onboardingState: null, outletReady: false }).slice(0, 2).map((x) => x.done)).toEqual([false, false])
  })
  it("a NULL balance is unknown, never an empty balance; no amount is printed", () => {
    expect(saldo(null)).toMatchObject({ done: null, detail: expect.stringContaining("belum diketahui") as string })
    expect(saldo(null, "not_connected").detail).toContain("setelah akun Mengantar terhubung")
    expect(saldo(0)).toMatchObject({ done: false, detail: expect.stringContaining("Belum ada saldo") as string })
    expect(saldo(-1).done).toBe(false)
    expect(JSON.stringify(firstShipmentSteps(ready))).not.toMatch(/Rp|50/)
  })
})

describe("GET /status, POST /status/recheck", () => {
  it("owner gets the verdict; Kasir is refused; recheck answers the fresh view and is rate-limited", async () => {
    const o = await seedConnected("statuspemilik")
    const r = (await (await appGet("/status", o.cookie)).json()) as { data: ReturnType<typeof buildGeraiStatus> }
    expect(r.data.overall.tone).toBe("setup") // the seeded gerai has no pickup address yet
    expect(r.data.setupSteps.map((x) => x.id)).toEqual(["mengantar", "profil", "printer", "minisite"])
    expect(ownerOnlyKeysIn(r.data)).toEqual([])
    await configureWebhook(o.cookie)
    const k = await appUser("kasir.status@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(o.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(o.tenantId, k.id),
    ])
    expect((await appGet("/status", k.cookie)).status).toBe(403)
    expect((await appPost("/status/recheck", k.cookie, {})).status).toBe(403)
    const re = await appPost("/status/recheck", o.cookie, {})
    expect(re.status).toBe(200)
    expect(((await re.json()) as { data: { signals: unknown[] } }).data.signals).toHaveLength(4)
    for (let i = 0; i < 5; i++) await appPost("/status/recheck", o.cookie, {})
    const limited = await appPost("/status/recheck", o.cookie, {})
    expect(limited.status).toBe(429)
    expect(((await limited.json()) as { error: { code: string } }).error.code).toBe("RECHECK_RATE_LIMITED")
  })
})
