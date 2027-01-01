import { beforeEach, describe, expect, it, vi } from "vitest"

const calls: Array<Record<string, unknown>> = []
beforeEach(() => {
  calls.length = 0
  vi.resetModules()
  vi.stubGlobal("fetch", vi.fn((_url: string, init: { body: string }) => (calls.push(JSON.parse(init.body)), Promise.resolve(new Response("{}")))))
})

describe("report-failure", () => {
  it("sends a crash once, at most five per load, and nothing that is not our crash", async () => {
    const { reportCrash, reportAnswer, installFailureReports } = await import("./report-failure")
    const { ApiError } = await import("./api")
    installFailureReports(() => "/kiriman/$slug")
    const ext = new Error("x")
    ext.stack = "Error: x\n at chrome-extension://abc/a.js"
    for (const e of [null, "teks", ext, new ApiError(409, { code: "X", message: "Budi", field_errors: {} }), new TypeError("Failed to fetch"), new Error("ResizeObserver loop limit exceeded"), new Error("Failed to fetch dynamically imported module")]) reportCrash(e)
    expect(calls).toEqual([])
    reportCrash(new TypeError("a is not a function"))
    reportCrash(new TypeError("a is not a function"))
    expect(calls).toEqual([{ kind: "halaman", at: "/kiriman/$slug", error: "TypeError: a is not a function" }])
    for (let i = 0; i < 9; i++) reportAnswer(`/print?n=${i}`)
    for (let i = 0; i < 9; i++) reportCrash(new Error(`galat ${i}`))
    expect(calls).toHaveLength(5)
  })
})
