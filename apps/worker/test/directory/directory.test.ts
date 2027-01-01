// TASK-896 (DEC-404): `/gerai-terdekat` shows only gerai whose owner agreed, follows every change by itself, and is
// neither linked nor indexed while it is empty.
import { env, exports } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { syncAllDirectory, syncDirectory } from "../../src/directory"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { handleBrand } from "../../src/brand"
import { resetMock } from "../../src/mengantar/mock"
import { checkoutGerai, post } from "../dispatch/helpers"
import { appPost, application, appUser } from "../onboarding/helpers"

const HOST = "geraiexpress.localhost"
const live = (path: string) => handleBrand(new Request(`http://${HOST}${path}`), { ...env, GX_ENV: "production" } as unknown as Env, HOST)
const page = async () => (await live("/gerai-terdekat")).text()
const row = (id: string) => env.DB.prepare("SELECT listed, name, street, district, city, latitude FROM gerai_directory WHERE tenant_id = ?").bind(id).first()
const PROFILE = { name: "Gerai Melati", whatsapp: "081234567890", street: "Jl. Melati No. 2", areaId: "5fc64714f8f44b34aa4cdd60", areaLabel: "Tebet Barat, Tebet, Jakarta Selatan" }

beforeEach(async () => {
  resetMock()
  await env.DB.prepare("DELETE FROM gerai_directory").run()
})

describe("Gerai Terdekat", () => {
  it("empty: says so, noindex, no link anywhere and not in the sitemap", async () => {
    const r = await live("/gerai-terdekat")
    expect([r.status, r.headers.get("x-robots-tag")]).toEqual([200, "noindex"])
    const h = await r.text()
    expect(h).toContain('<meta name="robots" content="noindex">')
    expect(h).toContain("Belum ada gerai yang tampil di halaman ini.")
    expect(await (await live("/")).text()).not.toContain("/gerai-terdekat")
    expect(await (await live("/sitemap.xml")).text()).not.toContain("/gerai-terdekat")
  })

  it("the switch decides; name, address and status follow; off removes every public column", async () => {
    const t = await checkoutGerai("dekatsatu")
    expect((await post("/settings/profile", t.cookie, PROFILE)).status).toBe(200)
    expect(await row(t.tenantId)).toMatchObject({ listed: 0, name: null, street: null })
    expect(await page()).not.toContain("Gerai Melati")

    expect((await post("/settings/situs", t.cookie, { listed: true })).status).toBe(200)
    expect(await row(t.tenantId)).toMatchObject({ listed: 1, name: "Gerai Melati", district: "Tebet", city: "Jakarta Selatan" })
    const r = await live("/gerai-terdekat")
    expect(r.headers.get("x-robots-tag")).toBeNull()
    const h = await r.text()
    expect(h).toContain("Gerai Melati")
    expect(h).toContain("Jl. Melati No. 2, Tebet")
    expect(h).toMatch(/href="https:\/\/dekatsatu\.[^"]+\/"/)
    expect(h).not.toContain("081234567890")
    const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(h)![1]!) as { "@graph": Array<{ "@type": string; mainEntity?: { numberOfItems: number } }> }
    expect(ld["@graph"].find((g) => g["@type"] === "CollectionPage")?.mainEntity?.numberOfItems).toBe(1)
    const t2 = /<title>([^<]+)<\/title>/.exec(h)![1]!
    const d = /<meta name="description" content="([^"]+)">/.exec(h)![1]!
    expect([t2.length >= 55 && t2.length <= 70, d.length >= 120 && d.length <= 155, h.match(/<h1[\s>]/g)?.length]).toEqual([true, true, 1])
    expect(await (await live("/")).text()).toContain('<a href="/gerai-terdekat">Gerai Terdekat</a>')
    expect(await (await live("/sitemap.xml")).text()).toContain(`<loc>https://${HOST}/gerai-terdekat</loc>`)

    expect((await post("/settings/profile", t.cookie, { ...PROFILE, name: "Mawar & Anak", street: "Jl. Mawar No. 9" })).status).toBe(200)
    const renamed = await page()
    expect(renamed).toContain("Jl. Mawar No. 9")
    expect(renamed).toContain("<strong>Mawar &amp; Anak</strong>")
    expect(renamed).not.toContain("Gerai Melati")

    await env.DB.prepare("UPDATE tenants SET status = 'suspended' WHERE id = ?").bind(t.tenantId).run()
    expect(await page()).not.toContain("Jl. Mawar No. 9")
    await env.DB.prepare("UPDATE tenants SET status = 'active' WHERE id = ?").bind(t.tenantId).run()

    await post("/settings/situs", t.cookie, { listed: false })
    expect(await row(t.tenantId)).toEqual({ listed: 0, name: null, street: null, district: null, city: null, latitude: null })
  })

  it("a form that does not name the consent never changes it; a copy that fails is said, not hidden", async () => {
    const t = await checkoutGerai("dekatenam")
    await post("/settings/profile", t.cookie, PROFILE)
    await post("/settings/situs", t.cookie, { listed: true })
    await post("/settings/situs", t.cookie, { tagline: "Dekat pasar" })
    expect(await row(t.tenantId)).toMatchObject({ listed: 1 })
    await env.DB.prepare("ALTER TABLE gerai_directory RENAME TO gerai_directory_x").run()
    const r = await post("/settings/situs", t.cookie, { listed: false })
    await env.DB.prepare("ALTER TABLE gerai_directory_x RENAME TO gerai_directory").run()
    expect([r.status, await r.text()]).toEqual([503, expect.stringContaining("belum ikut berubah")])
    await post("/settings/situs", t.cookie, { tagline: "Dekat stasiun" })
    expect(await row(t.tenantId)).toMatchObject({ listed: 0, name: null })
  })

  it("a late older answer changes nothing; the daily run repairs a copy that was missed", async () => {
    const t = await checkoutGerai("dekatdua")
    await post("/settings/profile", t.cookie, PROFILE)
    await post("/settings/situs", t.cookie, { listed: true })
    await env.DB.prepare("UPDATE gerai_directory SET name = 'Nama Lebih Baru', updated_at = ? WHERE tenant_id = ?").bind(Date.now() + 60_000, t.tenantId).run()
    await syncDirectory(env, t.tenantId)
    expect(await row(t.tenantId)).toMatchObject({ name: "Nama Lebih Baru" })
    await env.DB.prepare("DELETE FROM gerai_directory").run()
    await syncAllDirectory(env)
    expect(await row(t.tenantId)).toMatchObject({ listed: 1, name: "Gerai Melati" })
  })

  it("the daily run tells an owner who has not agreed about the page once, never one who has", async () => {
    const quiet = await checkoutGerai("dekatundang")
    const on = await checkoutGerai("dekatsudah")
    for (const t of [quiet, on]) await post("/settings/profile", t.cookie, PROFILE)
    await post("/settings/situs", on.cookie, { listed: true })
    await env.DB.prepare("DELETE FROM gerai_directory").run()
    const notices = async (id: string) => {
      const r = await vaultFor(env, id).listNotifications(id, { userId: "u", role: "gerai_admin" }, 200)
      return r.ok ? r.value.items.filter((n) => n.title.includes("Gerai Terdekat")).map((n) => n.link) : null
    }
    await syncAllDirectory(env)
    await syncAllDirectory(env)
    expect(await notices(quiet.tenantId)).toEqual(["/pengaturan/mini-site"])
    expect(await notices(on.tenantId)).toEqual([])
    expect(await row(quiet.tenantId)).toMatchObject({ listed: 0 })
  })

  it("registration: listed only with the tick, without anyone else doing anything", async () => {
    for (const [slug, tick] of [["dekattiga", true], ["dekatempat", undefined], ["dekatlima", "ya"]] as const) {
      const u = await appUser(`${slug}@contoh.test`)
      const r = await appPost("/onboarding/application", u.cookie, { ...application(slug, `${slug}@contoh.test`), showInDirectory: tick })
      expect(r.status, slug).toBe(201)
    }
    const h = await page()
    expect(h).toMatch(/https:\/\/dekattiga\./)
    expect(h).toContain("Kota Bandung")
    expect(h).not.toMatch(/https:\/\/dekat(empat|lima)\./)
  })

  it("the demo gerai never appears", async () => {
    const { DEMO_TENANT_ID } = await import("../../src/demo/constants")
    await env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES (?1, 'contohdemo', 'Gerai Demo', 'active', 1, 1) ON CONFLICT DO NOTHING").bind(DEMO_TENANT_ID).run()
    await env.DB.prepare("INSERT INTO gerai_directory (tenant_id, listed, name, street, district, city, updated_at) VALUES (?, 1, 'Gerai Demo', 'Jl. Demo', 'Coblong', 'Kota Bandung', 1)").bind(DEMO_TENANT_ID).run()
    expect(await page()).not.toContain("Jl. Demo")
  })

  it("GET only", async () => {
    expect((await exports.default.fetch(`http://${HOST}:8787/gerai-terdekat`, { method: "POST" })).status).toBe(404)
  })
})
