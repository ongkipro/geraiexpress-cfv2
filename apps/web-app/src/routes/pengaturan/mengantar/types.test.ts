import { describe, expect, it } from "vitest"
import { nextStepMeta, type BalanceSummary, type Settings } from "./types"

const settings = { onboardingState: "connected", webhookState: "active" } as Settings
const held = (amount: number | null): BalanceSummary => ({ balance: null, safeBalance: null, reserve: 0, unpaidHold: { count: 2, amount }, lastSyncAt: null })
const ENOUGH = "Saldo cukup. Buka Keuangan, lalu tekan Sinkronkan Sekarang untuk melanjutkan kiriman yang tertahan."
const TOP_UP = "Isi saldo di Mengantar, lalu tekan Sinkronkan Sekarang di Keuangan."

describe("nextStepMeta with held parcels", () => {
  it("asks for a top-up only while the balance does not cover the hold", () => {
    expect(nextStepMeta(settings, held(36_000), 36_000)).toBe(ENOUGH)
    expect(nextStepMeta(settings, held(36_000), 35_999)).toBe(TOP_UP)
  })
  it("never calls an unknown amount or balance enough", () => {
    expect(nextStepMeta(settings, held(null), 10_000_000)).toBe(TOP_UP)
    expect(nextStepMeta(settings, held(36_000), null)).toBe(TOP_UP)
  })
  it("sends only the owner of a webhook to the webhook settings", () => {
    const paused = { ...settings, webhookState: "paused" } as Settings
    expect(nextStepMeta(paused, held(36_000), 0)).toContain("tab Webhook")
    expect(nextStepMeta({ ...paused, partnerWebhook: true }, held(36_000), 0)).toBe(TOP_UP)
  })
})
