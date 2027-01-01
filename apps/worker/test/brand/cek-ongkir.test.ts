import { env, exports } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mockFaults, mockUnsupported } from "../../src/mengantar/mock"
import { PUBLIC_READS_PER_MINUTE } from "../../src/pricing/public-rates"

const APEX = "http://geraiexpress.localhost:8787"
let n = 0
const get = (path: string, ip = `203.0.113.${++n}`) => exports.default.fetch(`${APEX}${path}`, { headers: { "cf-connecting-ip": ip } })
const areas = async (q: string) => ((await (await get(`/area?q=${q}`)).json()) as { items: Array<{ id: string; label: string }> }).items
const ask = (v: Record<string, string>, ip?: string) => get(`/cek-ongkir?${new URLSearchParams(v)}`, ip)
const clear = async () => {
  for (const k of (await env.CACHE_KV.list({ prefix: "tarif:" })).keys) await env.CACHE_KV.delete(k.name)
  await env.DB.prepare("DELETE FROM auth_throttle").run()
}

describe("/cek-ongkir (TASK-904, DEC-409)", () => {
  let dari = ""
  beforeEach(async () => {
    await clear()
    dari = (await areas("coblong"))[0]!.label
  })
  afterEach(() => {
    delete mockFaults.estimate
    delete mockFaults.estimateAnswer
    mockUnsupported.clear()
  })

  it("lists publish prices, cheapest first, and never a seller figure; the result is not indexed or kept", async () => {
    const r = await ask({ dari, ke: dari, berat: "2" })
    const h = await r.text()
    expect(r.status).toBe(200)
    expect([r.headers.get("x-robots-tag"), r.headers.get("cache-control"), r.headers.get("set-cookie")]).toEqual(["noindex", "no-store", null])
    expect(h).toContain('<link rel="canonical" href="https://geraiexpress.localhost/cek-ongkir">')
    const out = h.slice(h.indexOf('id="hasil"'), h.indexOf('id="ck-faq"'))
    const prices = [...out.matchAll(/Rp ([\d.]+)/g)].map((m) => Number(m[1]!.replaceAll(".", "")))
    expect(prices.length).toBeGreaterThan(5)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
    expect(prices).toContain(24000) // JNE 12.000 × 2, before the 20 % of the account
    expect(prices).not.toContain(19200)
    expect(out.match(/>Termurah</g)?.length).toBe(1)
    expect(out).not.toMatch(/Kargo ·|Cargo/)
  })

  it("the same route asks Mengantar once", async () => {
    let reads = 0
    mockFaults.estimateAnswer = () => { reads++; return undefined }
    await ask({ dari, ke: dari, berat: "1" })
    const first = reads
    expect(first).toBeGreaterThan(0)
    await ask({ dari, ke: dari, berat: "1" })
    expect(reads).toBe(first)
  })

  it("Kargo lists cargo services only, from 5 kg", async () => {
    const light = await ask({ dari, ke: dari, berat: "2", layanan: "kargo" })
    expect([light.status, (await light.text()).includes("Kargo untuk paket mulai 5 kg.")]).toEqual([422, true])
    const h = await (await ask({ dari, ke: dari, berat: "10", layanan: "kargo" })).text()
    expect(h).toContain("Rp 90.000")
    expect(h).toContain("10 kg, Kargo")
  })

  it("text from the address is never shown as a place; wrong input says what to fix", async () => {
    const h = await (await ask({ dari: "<b>Hadiah</b> zzzz", ke: dari, berat: "1" })).text()
    expect(h).toContain("Kecamatan tidak ditemukan")
    expect(h).not.toContain("<b>Hadiah")
    for (const berat of ["0", "abc", "1000", "-1"]) {
      const r = await ask({ dari, ke: dari, berat })
      expect([r.status, (await r.text()).includes("500 gram ditulis 0,5")], berat).toEqual([422, true])
    }
    expect((await ask({ dari: "co", ke: dari })).status).toBe(422)
  })

  it("an outage is no empty route, and is not kept", async () => {
    mockFaults.estimate = "error"
    const h = await (await ask({ dari, ke: dari, berat: "1" })).text()
    expect(h).toContain("Tarif belum bisa diambil")
    delete mockFaults.estimate
    expect(await (await ask({ dari, ke: dari, berat: "1" })).text()).toContain("Termurah")
  })

  it("limits one visitor, and the reads of all visitors together", async () => {
    const ip = "198.51.100.7"
    for (let i = 0; i < 20; i++) expect((await ask({ dari, ke: dari, berat: "1" }, ip)).status).toBe(200)
    expect((await ask({ dari, ke: dari, berat: "1" }, ip)).status).toBe(429)
    const { hit } = await import("../../src/auth/throttle")
    for (let i = 0; i < PUBLIC_READS_PER_MINUTE; i++) await hit(env.DB, "brand-tarif", PUBLIC_READS_PER_MINUTE, 60_000, Date.now())
    const busy = await ask({ dari, ke: dari, berat: "3" })
    expect([busy.status, (await busy.text()).includes("sedang ramai")]).toEqual([429, true])
    // What is already known is still answered.
    expect((await ask({ dari, ke: dari, berat: "1" })).status).toBe(200)
  })
})
