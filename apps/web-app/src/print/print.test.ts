import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchRollPreview, printRollHtml } from "./print"

afterEach(() => vi.unstubAllGlobals())

describe("fetchRollPreview", () => {
  // TASK-768: without Bluetooth `Cetak Ulang Bukti` prints these lines, so the server has to see a real, audited print.
  it("asks for a preview for the label and a real print for the proof", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true, data: { styled: [[{ text: "STRUK" }]] } }))
    vi.stubGlobal("fetch", fetch)
    const sent = (i: number) => JSON.parse(String(fetch.mock.calls[i]![1].body)) as Record<string, unknown>
    await fetchRollPreview("9m79jsr")
    expect(sent(0)).toMatchObject({ preview: true, format: "roll_58mm", as: "text" })
    expect(await fetchRollPreview("9m79jsr", { part: "proof" })).toEqual([{ text: "STRUK" }])
    expect(sent(1)).toMatchObject({ preview: false, part: "proof", format: "roll_58mm", as: "text" })
    // The 58 mm label through the system dialog is counted too, with the reprint reason.
    await fetchRollPreview("9m79jsr", { reason: "label sobek" })
    expect(sent(2)).toEqual({ slugs: ["9m79jsr"], preview: false, reason: "label sobek", format: "roll_58mm", as: "text" })
  })
  it("passes the server's refusal on, for the preview and for a print", async () => {
    const message = "Kiriman sudah dibatalkan, resi tidak bisa dicetak."
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json({ ok: false, error: { code: "CANCELLED", message } }, { status: 409 })))
    await expect(fetchRollPreview("9m79jsr")).rejects.toThrow(message)
    await expect(fetchRollPreview("9m79jsr", {})).rejects.toThrow(message)
  })
})

describe("printRollHtml", () => {
  it("prints the same words as the Bluetooth receipt: nothing under the QR, no cut text at the end", () => {
    const frame = { style: {}, dataset: {}, srcdoc: "" }
    vi.stubGlobal("document", { createElement: () => frame, body: { appendChild: () => undefined } })
    printRollHtml([{ text: "------- Potong di sini -------" }, { text: "STRUK" }, { qr: "https://contoh.geraimitra.com/lacak/8k4m2p7" }, { cut: true }], "normal")
    const words = frame.srcdoc.replace(/<style>.*?<\/style>|<title>.*?<\/title>/gs, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
    expect(words).toBe("--- Potong di sini --- STRUK")
  })
})
