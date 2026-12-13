// TASK-747: HSTS on every platform-owned host over HTTPS; never on plain HTTP or a customer's own domain.
import { env, exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { withHsts } from "../../src/http/hsts"

describe("HSTS", () => {
  it("is sent on platform hosts over HTTPS (app, owner, apex), without includeSubDomains", async () => {
    for (const host of ["app.geraiexpress.localhost", "owner.geraiexpress.localhost", "geraiexpress.localhost"]) {
      const r = await exports.default.fetch(`https://${host}/`)
      expect(r.headers.get("strict-transport-security"), host).toBe("max-age=31536000")
    }
  })

  it("is not sent over plain HTTP", async () => {
    const r = await exports.default.fetch("http://app.geraiexpress.localhost:8787/")
    expect(r.headers.get("strict-transport-security")).toBeNull()
  })

  it("leaves customer custom domains and immutable responses correct", () => {
    const own = withHsts(new URL("https://kirim.tokobudi.id/"), env, new Response("x"))
    expect(own.headers.get("strict-transport-security")).toBeNull()
    const sub = withHsts(new URL("https://toko-stg.geraimitra.localhost/"), env, new Response("x"))
    expect(sub.headers.get("strict-transport-security")).toBe("max-age=31536000")
    const immutable = Response.redirect("https://app.geraiexpress.localhost/", 302)
    const out = withHsts(new URL("https://app.geraiexpress.localhost/x"), env, immutable)
    expect(out.status).toBe(302)
    expect(out.headers.get("strict-transport-security")).toBe("max-age=31536000")
  })
})
