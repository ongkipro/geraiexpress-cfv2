import { describe, expect, it } from "vitest"
import { firstPreset } from "./preset-picker"

describe("firstPreset (SITE-03)", () => {
  const s = { presets: ["standar_gerai", "dropship_toko", "privasi_penerima_cod"] as const, defaultPreset: "standar_gerai" as const, quotaExhausted: false }
  const state = (over: object) => ({ ...s, presets: [...s.presets], ...over })
  it("a pre-booking with a store starts on Dropship Toko while it is offered and today's quota is left", () => {
    expect(firstPreset(state({}), "dropship_toko", true)).toBe("dropship_toko")
    expect(firstPreset(state({ quotaExhausted: true }), "dropship_toko", true)).toBe("standar_gerai")
    expect(firstPreset(state({ presets: ["standar_gerai"] }), "dropship_toko", true)).toBe("standar_gerai")
  })
  it("without a store the gerai's default stands, never one that cannot be used", () => {
    expect(firstPreset(state({ defaultPreset: "privasi_penerima_cod" }), undefined, false)).toBe("privasi_penerima_cod")
    expect(firstPreset(state({ defaultPreset: "privasi_penerima_cod", quotaExhausted: true }), undefined, false)).toBe("privasi_penerima_cod")
    expect(firstPreset(state({ defaultPreset: "dropship_toko", quotaExhausted: true }), undefined, false)).toBe("standar_gerai")
  })
})
