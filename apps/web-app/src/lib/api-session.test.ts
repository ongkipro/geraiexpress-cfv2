import { afterEach, expect, it, vi } from "vitest"
import { api, sessionEnded } from "./api"

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const OK = { ok: true, data: {} }
const ENDED = { ok: false, error: { code: "UNAUTHENTICATED", message: "Sesi Anda berakhir. Silakan masuk lagi.", field_errors: {} } }
const quiet = (p: Promise<unknown>) => p.catch(() => undefined)
afterEach(() => vi.unstubAllGlobals())

it("an ended session stays ended until a later request succeeds", async () => {
  let late!: (r: Response) => void
  const fetchMock = vi.fn().mockImplementationOnce(() => new Promise<Response>((done) => (late = done))).mockResolvedValueOnce(answer(401, ENDED))
  vi.stubGlobal("fetch", fetchMock)
  const before = quiet(api("/a"))
  await quiet(api("/b"))
  expect(sessionEnded()).toBe(true)
  // Sent before the session ended, answered after it: says nothing about now.
  late(answer(200, OK))
  await before
  expect(sessionEnded()).toBe(true)
  // A network failure or another refusal says nothing about the session either.
  fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(answer(500, { ok: false, error: { code: "INTERNAL", message: "x", field_errors: {} } }))
  await quiet(api("/c"))
  await quiet(api("/d"))
  expect(sessionEnded()).toBe(true)
  fetchMock.mockResolvedValueOnce(answer(200, OK))
  await api("/e")
  expect(sessionEnded()).toBe(false)
  // A refusal of a request sent before that success says nothing about the new session.
  fetchMock.mockImplementationOnce(() => new Promise<Response>((done) => (late = done))).mockResolvedValueOnce(answer(200, OK))
  const old = quiet(api("/f"))
  await api("/g")
  late(answer(401, ENDED))
  await old
  expect(sessionEnded()).toBe(false)
})
