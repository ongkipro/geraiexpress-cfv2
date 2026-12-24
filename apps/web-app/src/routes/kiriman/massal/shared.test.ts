import { describe, expect, it } from "vitest"
import { batchDue } from "./shared"

const row = (counter_payment_status: string | null, dispatch_state = "issued") => ({ state: "created" as const, dispatch_state, counter_payment_status, counter_due_idr: 12_000 })
const view = (rows: Array<ReturnType<typeof row>>, flag = "unpaid") => ({ batch: { counter_payment_status: flag }, totals: { due: rows.filter((r) => r.dispatch_state !== "cancelled").length * 12_000 }, rows })

describe("batchDue", () => {
  it("leaves out INVs paid one by one, so cash is never collected twice", () => {
    expect(batchDue(view([row("paid"), row("unpaid")]))).toEqual({ due: 12_000, paid: false })
    expect(batchDue(view([row("paid"), row("paid")]))).toEqual({ due: 0, paid: true })
  })

  it("an unpaid batch keeps its total; a cancelled paid INV is not subtracted", () => {
    expect(batchDue(view([row("unpaid"), row(null)]))).toEqual({ due: 24_000, paid: false })
    expect(batchDue(view([row("paid", "cancelled"), row("unpaid")]))).toEqual({ due: 12_000, paid: false })
    expect(batchDue(view([row("paid")], "paid")).paid).toBe(true)
  })
})
