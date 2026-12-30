import { describe, expect, it } from "vitest"
import { combine, isHubScan, isLossReport, mapMengantarCategory, parseJakartaMinute, reduceCustody, reduceProvider, type CustodyStage, type ProviderObservation, type ProviderStatus } from "../src/status"

const at = (hhmmss: string) => Date.parse(`2026-11-15T${hhmmss}+07:00`)
const fold = (obs: ProviderObservation[]) => obs.reduce<ProviderObservation | null>((c, o) => reduceProvider(c, o), null)

describe("status ordering rule (spec 01 §3)", () => {
  it("webhook in_transit 10:15:40 vs poll rts_in_transit 10:15 → rts_in_transit, both orders", () => {
    const a = { status: "in_transit" as const, eventAt: at("10:15:40") }
    const b = { status: "rts_in_transit" as const, eventAt: parseJakartaMinute("15-11-2026 10:15")! }
    expect(fold([a, b])!.status).toBe("rts_in_transit")
    expect(fold([b, a])!.status).toBe("rts_in_transit")
  })
  it("local handover then a later provider ready_for_pickup → handed_to_courier", () => {
    const p = fold([{ status: "ready_for_pickup", eventAt: at("11:00:00") }])
    expect(combine(p!.status, "handed_to_courier")).toEqual({ status: "handed_to_courier", conflict: false })
  })
  it("Meja Retur intake then a later provider in_transit → rts_at_gerai", () => {
    expect(combine("in_transit", "rts_at_gerai")).toEqual({ status: "rts_at_gerai", conflict: false })
  })
  it("verified handback then provider delivered → rts_returned_to_sender + conflict", () => {
    expect(combine("delivered", "rts_returned_to_sender")).toEqual({ status: "rts_returned_to_sender", conflict: true })
  })
  it("read-back-confirmed local cancel → cancelled; conflict when provider moved on", () => {
    expect(combine(null, "cancelled_local")).toEqual({ status: "cancelled", conflict: false })
    expect(combine("in_transit", "cancelled_local")).toEqual({ status: "cancelled", conflict: true })
    // Mengantar confirming the cancellation agrees with the counter: no conflict (final Carbon pass, M2B #1).
    expect(combine("cancelled", "cancelled_local")).toEqual({ status: "cancelled", conflict: false })
  })
  it("terminal never regresses; a later non-terminal is ignored", () => {
    expect(fold([{ status: "delivered", eventAt: at("09:00:00") }, { status: "in_transit", eventAt: at("12:00:00") }])!.status).toBe("delivered")
  })
  it("J&T Manifes (docs 2.0.8): a booking PENDING PICKUP that arrives after PICKED UP never pulls the shipment back", () => {
    const booking = { status: mapMengantarCategory("PENDING PICKUP")!, eventAt: at("08:00:00") }
    const picked = { status: mapMengantarCategory("PICKED UP")!, eventAt: at("09:30:00") }
    expect(booking.status).toBe("ready_for_pickup")
    expect(fold([picked, booking])!.status).toBe("in_transit")
    expect(fold([booking, picked])!.status).toBe("in_transit")
    // The same Manifes scan after a pickup or transit scan is `OUTGOING`: history only, no observation to reduce.
    expect(mapMengantarCategory("OUTGOING")).toBeNull()
  })
  it("order status seen in production: SHIPMENT RETURN is the return leg; JNE scan codes are no categories", () => {
    expect(mapMengantarCategory("SHIPMENT RETURN")).toBe("rts_in_transit")
    for (const code of ["U05", "IP3", "D02", "R01"]) expect(mapMengantarCategory(code), code).toBeNull()
  })
  it("DEC-261: a ready_for_pickup observation with a NEWER event time never pulls a collected shipment back", () => {
    const picked = { status: mapMengantarCategory("PICKED UP")!, eventAt: at("09:30:00") }
    for (const c of ["PENDING PICKUP", "PICKUP FAILED", "ACTIVE", "ACTIVE/WAITING NEXT PROCESS"]) {
      const late = { status: mapMengantarCategory(c)!, eventAt: at("14:00:00") }
      expect(late.status, c).toBe("ready_for_pickup")
      expect(fold([picked, late]), c).toEqual(picked)
      expect(fold([late, picked]), c).toEqual(picked)
    }
  })
  it("DEC-261 leaves real progress alone: before collection time still decides, and later legs follow by time", () => {
    const late = { status: "ready_for_pickup" as const, eventAt: at("14:00:00") }
    // Still uncollected: the newest ready_for_pickup observation wins, as before.
    expect(fold([{ status: "ready_for_pickup", eventAt: at("08:00:00") }, late])).toEqual(late)
    // Forward: ready → in transit → failed delivery → delivered.
    const forward: ProviderObservation[] = [{ status: "ready_for_pickup", eventAt: at("08:00:00") }, { status: "in_transit", eventAt: at("09:30:00") }, { status: "undelivery_hold", eventAt: at("11:00:00") }]
    expect(fold(forward)!.status).toBe("undelivery_hold")
    expect(fold([...forward, { status: "delivered", eventAt: at("12:00:00") }])!.status).toBe("delivered")
    // A newer in_transit after a failed delivery (re-attempt) still wins by time.
    expect(fold([...forward, { status: "in_transit", eventAt: at("12:00:00") }])!.status).toBe("in_transit")
    // Return leg: unchanged ordering among collected statuses, in both arrival orders, with the late booking event mixed in.
    const rts = { status: "rts_in_transit" as const, eventAt: at("12:00:00") }
    const returned = { status: "provider_returned" as const, eventAt: at("13:00:00") }
    expect(fold([...forward, rts, late])!.status).toBe("rts_in_transit")
    expect(fold([late, rts, ...forward])!.status).toBe("rts_in_transit")
    expect(fold([...forward, rts, returned, late])!.status).toBe("provider_returned")
    expect(fold([late, returned, rts, ...forward])!.status).toBe("provider_returned")
  })
  it("a hub scan means the courier has the parcel, and loses to every other status it names, whatever the times", () => {
    const hub = (eventAt: number): ProviderObservation => ({ status: "in_transit", eventAt, hub: true })
    const scan = hub(at("12:00:00"))
    const both = (o: ProviderObservation) => [fold([scan, o]), fold([o, scan])]
    // The pickup scan never came: the booking event does not hold the parcel back, also when it is newer.
    for (const t of ["08:00:00", "14:00:00"]) expect(both({ status: "ready_for_pickup", eventAt: at(t) })).toEqual([scan, scan])
    // The same words are used on the way back, so an older status of the courier says more.
    for (const status of ["in_transit", "undelivery_hold", "rts_in_transit", "provider_returned", "cancelled", "lost", "delivered"] as const) {
      const named = { status, eventAt: at("09:00:00") }
      expect(both(named), status).toEqual([named, named])
    }
    expect(both(hub(at("13:00:00")))).toEqual([hub(at("13:00:00")), hub(at("13:00:00"))])
  })
  it("custody is monotone", () => {
    expect(reduceCustody("rts_at_gerai", "handed_to_courier")).toBe("rts_at_gerai")
    expect(reduceCustody("handed_to_courier", "rts_returned_to_sender")).toBe("rts_returned_to_sender")
  })
  it("property: 30,000 random permutations give one effective status per observation set", () => {
    const statuses: ProviderStatus[] = ["ready_for_pickup", "in_transit", "undelivery_hold", "rts_in_transit", "provider_returned", "cancelled", "lost", "delivered"]
    const custody: CustodyStage[] = ["none", "handed_to_courier", "rts_at_gerai", "rts_returned_to_sender", "cancelled_local"]
    const r = new Uint32Array(16)
    for (let n = 0; n < 6_000; n++) {
      crypto.getRandomValues(r)
      const count = 1 + (r[0]! % 6)
      const obs = Array.from({ length: count }, (_, i): ProviderObservation => {
        const eventAt = at("10:00:00") + (r[i + 7]! % 600) * 1000
        const status = statuses[r[i + 1]! % (statuses.length + 1)]
        return status ? { status, eventAt } : { status: "in_transit", eventAt, hub: true }
      })
      const cust: CustodyStage[] = Array.from({ length: r[13]! % 3 }, (_, i) => custody[r[14 + (i % 2)]! % custody.length]!)
      const results = new Set<string>()
      for (let p = 0; p < 5; p++) {
        const order = [...obs].sort(() => (crypto.getRandomValues(new Uint8Array(1))[0]! & 1 ? 1 : -1))
        const corder = [...cust].reverse()
        const prov = fold(order)
        const c = (p % 2 ? corder : cust).reduce<CustodyStage>((a, b) => reduceCustody(a, b), "none")
        const out = combine(prov?.status ?? null, c)
        results.add(`${out.status}|${out.conflict}`)
      }
      expect(results.size, JSON.stringify({ obs, cust })).toBe(1)
    }
  })
})

describe("Mengantar mapping and dates", () => {
  it("handles both cancellation spellings and unknown categories", () => {
    expect(mapMengantarCategory("CANCELED")).toBe("cancelled")
    expect(mapMengantarCategory("cancelled")).toBe("cancelled")
    expect(mapMengantarCategory("DELIVERED")).toBe("delivered")
    expect(mapMengantarCategory("SOMETHING NEW")).toBeNull()
    // Order Status Reference Sheet 2026-12-03: forward-only pickup scans and return-leg categories.
    for (const c of ["PICKED", "ORIGIN GATEWAY", "HANDOVER COURIER"]) expect(mapMengantarCategory(c), c).toBe("in_transit")
    for (const c of ["RETURN IN PROGRESS", "PREPARING FOR RTS", "DELIVERY RETURN"]) expect(mapMengantarCategory(c), c).toBe("rts_in_transit")
    // Middle-mile names also appear on the return leg, so they name no status; they only tell that the pickup is behind.
    for (const c of ["OUTGOING", "INCOMING", "IN WAREHOUSE", "ON TRANSIT", "GATEWAY PROCESS", "inbound process "]) expect([c, mapMengantarCategory(c), isHubScan(c)]).toEqual([c, null, true])
    // SiCepat files its booking scan `MANIFESTED` under `ON PROCESS`: the parcel may still be at the gerai.
    for (const c of ["ON PROCESS", "PICKUP REQUESTED", "U05", "", null]) expect([c, mapMengantarCategory(c), isHubScan(c)]).toEqual([c, null, false])
    // A failed delivery under its own name (JNE, Lion, Anteraja); the other problem categories say less and stay history.
    expect(mapMengantarCategory("DELIVERY PROBLEM")).toBe("undelivery_hold")
    for (const c of ["SHIPPING PROBLEM", "SHIPMENT PROBLEM", "SHIPMENT ISSUE"]) expect(mapMengantarCategory(c), c).toBeNull()
  })
  it("a loss report is a category or status text and never the terminal `lost`", () => {
    expect([isLossReport("UNDELIVERED", " parcel lost "), isLossReport("MISSING"), isLossReport("UNDELIVERED", "missing"), isLossReport("LOST", null)]).toEqual([true, true, true, true])
    expect([isLossReport("UNDELIVERED", null), isLossReport("UNDELIVERED", "PAKET LOST CONTACT"), isLossReport(null, undefined)]).toEqual([false, false, false])
    for (const c of ["MISSING", "PARCEL LOST"]) expect(mapMengantarCategory(c), c).toBeNull()
  })
  it("parses DD-MM-YYYY HH:mm in Asia/Jakarta", () => {
    expect(parseJakartaMinute("15-11-2026 10:15")).toBe(Date.parse("2026-11-15T03:15:00Z"))
    expect(parseJakartaMinute("31-02-2026 10:15")).toBeNull()
    expect(parseJakartaMinute("2026-11-15 10:15")).toBeNull()
  })
})
