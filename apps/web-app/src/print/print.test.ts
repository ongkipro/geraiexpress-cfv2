import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchRollPreview } from "./print"

afterEach(() => vi.unstubAllGlobals())

describe("fetchRollPreview", () => {
  // TASK-768: without Bluetooth `Cetak Ulang Bukti` prints these lines, so the server has to see a real, audited print.
  it("asks for a preview for the label and a real print for the proof", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true, data: { styled: [[{ text: "STRUK" }]] } }))
    vi.stubGlobal("fetch", fetch)
    const sent = (i: number) => JSON.parse(String(fetch.mock.calls[i]![1].body)) as Record<string, unknown>
    await fetchRollPreview("9m79jsr")
    expect(sent(0)).toMatchObject({ preview: true, format: "roll_58mm", as: "text" })
    expect(await fetchRollPreview("9m79jsr", "proof")).toEqual([{ text: "STRUK" }])
    expect(sent(1)).toMatchObject({ preview: false, part: "proof", format: "roll_58mm", as: "text" })
  })
})
