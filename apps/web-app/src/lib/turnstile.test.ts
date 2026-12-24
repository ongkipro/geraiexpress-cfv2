import { describe, expect, it } from "vitest"
import { widgetCallbacks } from "./turnstile"

describe("Turnstile widget callbacks", () => {
  it("a widget error shows the failed alert; a successful retry clears it", () => {
    let token: string | null = "lama"
    let failed = false
    const cb = widgetCallbacks((t) => (token = t), (f) => (failed = f))
    cb["error-callback"]()
    expect({ token, failed }).toEqual({ token: null, failed: true })
    cb.callback("baru")
    expect({ token, failed }).toEqual({ token: "baru", failed: false })
    cb["expired-callback"]()
    expect({ token, failed }).toEqual({ token: null, failed: false })
  })
})
