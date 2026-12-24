import { describe, expect, it } from "vitest"
import { WEIGHT_APPEAL_RULES, weightAppeal } from "../src/claims"

const wib = (s: string) => Date.parse(`${s}+07:00`)
const none = { createdAt: null, deliveredAt: null, returnedAt: null }
const created = (s: string) => ({ ...none, createdAt: wib(s) })
const NOW = wib("2026-08-25T12:00:00")
const deadline = (courier: string, a: Parameters<typeof weightAppeal>[1]) => {
  const r = weightAppeal(courier, a, NOW)
  return r.state === "dated" ? r.deadline : r.state
}

describe("weight appeal deadlines (Mengantar help 14715375)", () => {
  it("counts from the order month: JNE, SiCepat, SAP the 10th; J&T the 5th", () => {
    for (const c of ["JNE", "SiCepat", "Sap"]) expect(deadline(c, created("2026-08-20T10:00:00")), c).toBe("2026-09-10")
    expect(deadline("JT", created("2026-08-20T10:00:00"))).toBe("2026-09-05")
  })

  it("counts from the final status: iDexpress and Lion delivered or returned, SPX delivered only", () => {
    const order = wib("2026-07-30T10:00:00")
    const t = wib("2026-08-20T10:00:00")
    for (const c of ["iDexpress", "lion"]) {
      expect(deadline(c, { createdAt: order, deliveredAt: t, returnedAt: null }), c).toBe("2026-09-05")
      expect(deadline(c, { createdAt: order, deliveredAt: null, returnedAt: t }), c).toBe("2026-09-05")
      expect(weightAppeal(c, { ...none, createdAt: order }, NOW)).toEqual({ state: "waiting", from: "paket berstatus terkirim atau dikembalikan ke pengirim" })
    }
    expect(deadline("spx", { createdAt: order, deliveredAt: t, returnedAt: null })).toBe("2026-09-05")
    expect(weightAppeal("spx", { createdAt: order, deliveredAt: null, returnedAt: t }, NOW)).toEqual({ state: "waiting", from: "paket berstatus terkirim" })
  })

  it("the month is the WIB month, including the year end and February", () => {
    // 23.59 WIB on the 31st is still August; one minute later (still 31 August in UTC) is September.
    expect(deadline("JNE", created("2026-08-31T23:59:59"))).toBe("2026-09-10")
    expect(deadline("JNE", created("2026-09-01T00:00:00"))).toBe("2026-10-10")
    expect(deadline("JT", created("2026-12-31T23:59:59"))).toBe("2027-01-05")
    expect(deadline("JT", created("2027-01-01T00:00:00"))).toBe("2027-02-05")
    expect(deadline("JNE", created("2027-01-31T12:00:00"))).toBe("2027-02-10")
  })

  it("the deadline day itself is on time until midnight WIB", () => {
    const left = (now: string) => weightAppeal("JNE", created("2026-08-20T10:00:00"), wib(now))
    expect(left("2026-09-09T23:59:59")).toMatchObject({ days_left: 1 })
    expect(left("2026-09-10T00:00:00")).toMatchObject({ days_left: 0 })
    expect(left("2026-09-10T23:59:59")).toMatchObject({ days_left: 0 })
    expect(left("2026-09-11T00:00:00")).toMatchObject({ days_left: -1 })
  })

  it("is unknown where the article is silent or the order date is missing", () => {
    const a = { createdAt: NOW, deliveredAt: NOW, returnedAt: null }
    for (const c of ["anteraja", "pos", "ninja"]) expect(weightAppeal(c, a, NOW), c).toEqual({ state: "unknown" })
    expect(weightAppeal("JNE", none, NOW)).toEqual({ state: "unknown" })
    expect(WEIGHT_APPEAL_RULES.flatMap((r) => r.codes)).toHaveLength(7)
  })
})
