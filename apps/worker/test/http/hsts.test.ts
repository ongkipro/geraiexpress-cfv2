// TASK-747: HSTS on every platform-owned host over HTTPS; never on plain HTTP or a customer's own domain.
import { env, exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { toOneAddress, withHsts } from "../../src/http/hsts"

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

describe("one address per site on the gerai zone", () => {
  const live = { TENANT_ZONE: env.TENANT_ZONE, GX_ENV: "staging" as typeof env.GX_ENV }
  const at = (url: string, method = "GET") => toOneAddress(new Request(url, { method }), live)
  const site = `toko-stg.${env.TENANT_ZONE}`

  it("plain HTTP and www move to the gerai over https, with path and search; a form keeps its method", () => {
    for (const from of [`http://${site}`, `http://www.${site}`, `https://www.${site}`]) {
      const r = at(`${from}/kirim/isi?a=1`)!
      expect([r.status, r.headers.get("location")], from).toEqual([301, `https://${site}/kirim/isi?a=1`])
    }
    expect(at(`http://${site}/kirim/isi`, "POST")!.status).toBe(308)
  })

  it("the zone itself is the map of gerai: HTTPS stays, plain HTTP and www move to it in one step", () => {
    expect(at(`https://${env.TENANT_ZONE}/`)).toBeNull()
    for (const from of [`http://${env.TENANT_ZONE}`, `http://www.${env.TENANT_ZONE}`, `https://www.${env.TENANT_ZONE}`]) {
      const r = at(`${from}/?q=suko`)!
      expect([r.status, r.headers.get("location")], from).toEqual([301, `https://${env.TENANT_ZONE}/?q=suko`])
    }
  })

  it("leaves a gerai over https, certificate checks, its own domain and the local machine alone", () => {
    expect(at(`https://${site}/`)).toBeNull()
    expect(at(`http://${site}/.well-known/acme-challenge/x`)).toBeNull()
    expect(at("http://kirim.tokobudi.id/")).toBeNull()
    expect(at("http://www.tokobudi.id/")).toBeNull()
    expect(toOneAddress(new Request(`http://${site}/`), { ...live, GX_ENV: "local" as typeof env.GX_ENV })).toBeNull()
  })
})
