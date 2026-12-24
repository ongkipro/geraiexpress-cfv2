import { afterEach, expect, it, vi } from "vitest"
import { readEvidence } from "./evidence"

afterEach(() => vi.unstubAllGlobals())

it("evidence becomes bukti-n files; a link that fails is missing, a file that is no photo is unusable", async () => {
  const answers: Record<string, Response | Error> = {
    "/a": new Response(new Blob([new Uint8Array(9)], { type: "image/jpeg" })),
    "/b": new Response("kedaluwarsa", { status: 403 }),
    "/c": new Response(new Blob([new Uint8Array(9)], { type: "application/pdf" })),
    "/d": new Response(new Blob([new Uint8Array(9)], { type: "image/png" })),
    "/e": new Error("offline"),
  }
  vi.stubGlobal("fetch", async (u: string) => {
    const a = answers[u]!
    if (a instanceof Error) throw a
    return a
  })
  const links = ["/a", "/b", "/c", "/d", "/e"]
  const r = await readEvidence(links, [1, 2, 3, 4, 5], new AbortController().signal)
  expect(r.ready.map((f) => [f.name, f.type])).toEqual([["bukti-1.jpg", "image/jpeg"], ["bukti-4.png", "image/png"]])
  expect([r.missing, r.unusable]).toEqual([[2, 5], 1])
  // A retry reads only what is missing, from fresh links, and keeps the number.
  answers["/b2"] = new Response(new Blob([new Uint8Array(9)], { type: "image/jpeg" }))
  expect((await readEvidence(["/a", "/b2"], [2], new AbortController().signal)).ready[0]!.name).toBe("bukti-2.jpg")
})
