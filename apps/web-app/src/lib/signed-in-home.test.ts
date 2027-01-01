import { isRedirect } from "@tanstack/react-router"
import { afterEach, describe, expect, it, vi } from "vitest"
import { signedInGoesHome } from "./signed-in-home"

const answer = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })))
const me = (extra: object = {}) => ({ ok: true, data: { user: { id: "u-contoh", name: "Bu Contoh", email: "contoh@contoh.test" }, membership: null, ...extra } })

afterEach(() => vi.unstubAllGlobals())

describe("signedInGoesHome (/masuk and /masuk/kode)", () => {
  it("sends a signed-in operator home, replacing the sign-in page in history", async () => {
    answer(200, me())
    const thrown = await signedInGoesHome({ preload: false }).then(() => null, (e: unknown) => e)
    expect(isRedirect(thrown)).toBe(true)
    expect((thrown as { options: { to: string; replace?: boolean } }).options).toMatchObject({ to: "/", replace: true })
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toEqual(["/api/app/auth/me"])
  })

  it("goes back to the page that asked for the sign-in, and only to one of ours", async () => {
    vi.stubGlobal("window", { location: { origin: "https://app.contoh.test" } })
    const to = async (kembali: string) => {
      answer(200, me())
      return ((await signedInGoesHome({ preload: false, location: { state: { kembali } } }).then(() => null, (e: unknown) => e)) as { options: { href?: string; to?: string } }).options
    }
    expect(await to("/kiriman?tab=draf-qr")).toMatchObject({ href: "/kiriman?tab=draf-qr", replace: true })
    expect(await to("//evil.example")).toMatchObject({ to: "/" })
  })

  it("leaves the page usable when nobody is signed in or the read fails", async () => {
    answer(401, { ok: false, error: { code: "UNAUTHENTICATED", message: "Sesi Anda berakhir. Silakan masuk lagi.", field_errors: {} } })
    await expect(signedInGoesHome({ preload: false })).resolves.toBeUndefined()
    answer(500, "bukan json")
    await expect(signedInGoesHome({ preload: false })).resolves.toBeUndefined()
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))))
    await expect(signedInGoesHome({ preload: false })).resolves.toBeUndefined()
  })

  it("stops waiting after 3 s: a read that hangs never keeps the form away", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)))
    const done = signedInGoesHome({ preload: false })
    await vi.advanceTimersByTimeAsync(3000)
    await expect(done).resolves.toBeUndefined()
    vi.useRealTimers()
  })

  it("asks nothing when the router only reads ahead, and keeps the demo visitor on the page", async () => {
    answer(200, me())
    await expect(signedInGoesHome({ preload: true })).resolves.toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
    answer(200, me({ demo: true }))
    await expect(signedInGoesHome({ preload: false })).resolves.toBeUndefined()
  })
})
