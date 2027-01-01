import { beforeEach, describe, expect, it, vi } from "vitest"

const calls: Array<Record<string, unknown>> = []
beforeEach(() => {
  calls.length = 0
  vi.resetModules()
  vi.stubGlobal("fetch", vi.fn((url: string, init: { body: string }) => {
    if (!url.endsWith("/monitoring/failure")) return Promise.resolve(new Response("<html>", { status: 502 }))
    calls.push(JSON.parse(init.body))
    return Promise.resolve(new Response("{}"))
  }))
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
    expect(calls).toEqual([{ kind: "halaman", at: "/kiriman/$slug", error: "TypeError" }])
    for (let i = 0; i < 9; i++) reportAnswer(`/print${i}?n=1`)
    reportCrash(new RangeError("x"))
    expect(calls).toHaveLength(5)
  })

  it("a button whose answer is not ours is reported without its query, also when it sends no body; reading is not", async () => {
    const { api } = await import("./api")
    await expect(api("/shipments?page=1")).rejects.toThrow()
    expect(calls).toEqual([])
    await expect(api("/shift/close?x=1", { method: "POST" })).rejects.toThrow()
    expect(calls).toEqual([{ kind: "jawaban", at: "/shift/close" }])
  })
})
