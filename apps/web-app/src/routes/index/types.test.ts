import { resolvePreset } from "@gx/domain/period"
import { describe, expect, it } from "vitest"
import { counterWork, dashboardState, ownerWork, parcelPlaces, peakHours, shownPeriod, shownTime, wholePct, type OwnerData, type Resp } from "./types"

const actions: OwnerData["actions"] = { unpaid: 1, unpaidHold: 1, stuck: 2, stuck2to4: 1, stuck5plus: 1, failed: 1, deliveryFailed: 1, claimable: 1, variance: 1, readyForPickup: 1, ticketsReplied: 1, claimsOpen: 1 }
const labels = (groups: ReturnType<typeof ownerWork>, title: string) => groups.find((g) => g.title === title)?.items.map((x) => x.label)

describe("Beranda work queues", () => {
  it("a ticket Mengantar answered is the gerai's own work, not someone else's", () => {
    expect(labels(ownerWork(actions), "Hari ini")).toContain("Tiket perlu dibalas")
    expect(labels(ownerWork(actions), "Menunggu orang lain")).toEqual(["Klaim sedang diproses"])
    expect(counterWork(actions).map((g) => g.title)).toEqual(["Mendesak", "Hari ini"])
    expect(labels(counterWork(actions), "Hari ini")).toContain("Tiket perlu dibalas")
  })
})

describe("Beranda refresh", () => {
  it("a failed refresh keeps the answer to the same query and hides one to another query", () => {
    const failed = { qs: "periode=7d", msg: "Gagal." }
    expect(dashboardState("periode=7d", "periode=7d", failed)).toEqual({ fresh: true, error: null, refreshFailed: true, loading: false })
    expect(dashboardState("periode=7d", "periode=30d", failed)).toEqual({ fresh: false, error: "Gagal.", refreshFailed: false, loading: false })
    expect(dashboardState("periode=30d", "periode=7d", failed)).toEqual({ fresh: false, error: null, refreshFailed: false, loading: true })
    expect(dashboardState("periode=7d", "periode=7d", null)).toEqual({ fresh: true, error: null, refreshFailed: false, loading: false })
  })
  it("names the time of the data on screen, and none above the error of another period", () => {
    const at = Date.parse("2026-12-28T13:00:00Z")
    const failed = { qs: "periode=7d", msg: "Gagal." }
    expect(shownTime(dashboardState("periode=7d", "periode=30d", failed), at)).toBeNull()
    expect(shownTime(dashboardState("periode=7d", "periode=7d", failed), at)).toBe(at)
    // The figures of the previous period stay on screen while the new ones load.
    expect(shownTime(dashboardState("periode=30d", "periode=7d", null), at)).toBe(at)
  })
  it("open past midnight WIB: the dates are those of the figures, not of the clock on this device", () => {
    const before = resolvePreset("today", Date.parse("2026-12-28T13:00:00Z")) // 28 Dec 20.00 WIB
    const after = resolvePreset("today", Date.parse("2026-12-29T01:00:00Z")) // 29 Dec 08.00 WIB
    const answer = { kind: "owner", period: after } as Resp
    expect(shownPeriod(before, answer, true).from).toBe("2026-12-29")
    // A newly chosen period shows its own dates while it loads.
    expect(shownPeriod(before, answer, false).from).toBe("2026-12-28")
  })
})

describe("Beranda below the figures", () => {
  it("a cancelled resi is not on the way, and the places still add up", () => {
    const statuses = [{ status: "in_transit", shipments: 3 }, { status: "cancelled", shipments: 2 }, { status: "delivered", shipments: 5 }]
    const places = parcelPlaces(statuses)
    expect(places.find((x) => x.label === "Di jalan")!.n).toBe(3)
    expect(places.at(-1)).toMatchObject({ label: "Dibatalkan", n: 2 })
    expect(places.reduce((a, x) => a + x.n, 0)).toBe(10)
    expect(parcelPlaces(statuses.filter((x) => x.status !== "cancelled")).map((x) => x.label)).not.toContain("Dibatalkan")
  })
  it("says 100% only for all, 0% only for none, and names every busiest hour", () => {
    expect([wholePct(0, 10), wholePct(1, 1000), wholePct(999, 1000), wholePct(10, 10)]).toEqual([0, 1, 99, 100])
    expect(peakHours([0, 4, 1, 4])).toEqual([1, 3])
    expect(peakHours([0, 0])).toEqual([])
  })
})
