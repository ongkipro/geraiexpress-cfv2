// ORDER-01 `Lihat Bukti Terima` and ORDER-09 separate return address (spec 04 §2, spec 05 §3): the courier's proof links
// are read live by the order number, handed only to the member who asked, never stored; the return address itself is never
// read, only the flag that it differs.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { mapMengantarCategory } from "@gx/domain/status"
import { recordProviderObservation } from "../../src/do/gerai-vault/status"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockLog, resetMock, type MockProof } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "./helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
type Proof = { kind: string; url: string; status: string | null; date: number | null }
const code = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code
const proofs = async (r: Response) => ((await r.json()) as { data: { proofs: Proof[] } }).data.proofs
const move = (t: T, slug: string, category: string) =>
  runInDurableObject(t.vault, (_i, s) => void recordProviderObservation(s.storage.sql, { slug, eventKey: `${category}-${slug}`, source: "webhook", rawCategory: category, mapped: mapMengantarCategory(category), eventAt: Date.now() + 60_000, eventAtText: null }, Date.now()))
async function issued(t: T, serviceCode?: string) {
  // SPX takes a Non-COD parcel only with its goods value.
  const slug = await readyInv(t, serviceCode ? { serviceCode, ...(serviceCode === "spx" ? { declaredValueIdr: 100_000 } : {}) } : {})
  await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `pf-${slug}`)
  await post(`/shipments/${slug}/dispatch`, t.cookie, {})
  const order = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ o: string }>("SELECT mengantar_order_code AS o FROM shipments WHERE slug = ?", slug).one().o)
  return { slug, order: mockCreated.get(order)! }
}
async function kasir(t: T, email: string) {
  const k = await appUser(email)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
    env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
  ])
  return k
}
/** Every row of every table of the object, as text. */
const everything = (t: T) =>
  runInDurableObject(t.vault, (_i, s) =>
    s.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").toArray().map(({ name }) => JSON.stringify(s.storage.sql.exec(`SELECT * FROM "${name}"`).toArray())).join("\n"),
  )

describe("Lihat Bukti Terima (ORDER-01)", () => {
  const LINKS: MockProof[] = [
    { photo: "https://bukti.contoh.test/a.jpg", video: "", status: "DELIVERED", date: "2026-11-20T03:00:00.000Z" },
    { photo: "http://bukti.contoh.test/tanpa-tls.jpg", video: "https://bukti.contoh.test/v.mp4", status: "DELIVERED", date: "2026-11-20T03:00:00.000Z" },
    { photo: "https://bukti.contoh.test/a.jpg", status: "DELIVERED" },
    { photo: "javascript:alert(1)", video: "bukan tautan" },
  ]

  it("asks by order number, keeps only https links once, for owner and Kasir; one audit row each; nothing stored or logged", async () => {
    const t = await checkoutGerai("buktiterima")
    const k = await kasir(t, "kasir.bukti@contoh.test")
    const { slug, order } = await issued(t)
    await move(t, slug, "DELIVERED")
    order.proofHistory = LINKS
    order.history.push({ date: "20-11-2026 10:05", desc: "DELIVERED", code: "D01", proofUrl: "https://bukti.contoh.test/jne.jpg" })
    mockLog.length = 0
    const logged: string[] = []
    const spies = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logged.push(a.map(String).join(" "))))
    const r = await post(`/shipments/${slug}/proof`, t.cookie, {})
    const byKasir = await post(`/shipments/${slug}/proof`, k.cookie, {})
    for (const s of spies) s.mockRestore()
    expect(r.status).toBe(200)
    const got = await proofs(r)
    expect(got).toEqual([
      { kind: "photo", url: "https://bukti.contoh.test/a.jpg", status: "DELIVERED", date: Date.UTC(2026, 10, 20, 3) },
      { kind: "video", url: "https://bukti.contoh.test/v.mp4", status: "DELIVERED", date: Date.UTC(2026, 10, 20, 3) },
      { kind: "photo", url: "https://bukti.contoh.test/jne.jpg", status: "D01", date: Date.UTC(2026, 10, 20, 3, 5) },
    ])
    expect(await proofs(byKasir)).toEqual(got)
    expect(logged.join("\n")).not.toContain("bukti.contoh.test")
    expect(await everything(t)).not.toContain("bukti.contoh.test")
    const audit = await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ actor_id: string; metadata_json: string }>("SELECT actor_id, metadata_json FROM audit_logs WHERE action = 'shipment.proof_view' ORDER BY at, rowid").toArray())
    expect(audit).toHaveLength(2)
    expect(audit[1]).toEqual({ actor_id: k.id, metadata_json: JSON.stringify({ slug }) })
  })

  it("no proof is an empty list, and an INV without an order number is not looked up", async () => {
    const t = await checkoutGerai("buktikosong")
    const { slug } = await issued(t)
    await move(t, slug, "DELIVERED")
    expect(await proofs(await post(`/shipments/${slug}/proof`, t.cookie, {}))).toEqual([])
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE shipments SET mengantar_order_code = NULL WHERE slug = ?", slug))
    // Any read would fail: the answer proves that none was made.
    mockFaults.readBack = "timeout"
    expect(await proofs(await post(`/shipments/${slug}/proof`, t.cookie, {}))).toEqual([])
    expect(await everything(t)).not.toContain("shipment.proof_view")
  })

  it("refuses an INV that is not delivered, another gerai's INV and more than 20 reads a minute; a failed read says so", async () => {
    const t = await checkoutGerai("buktitolak")
    const other = await checkoutGerai("buktilain")
    const { slug } = await issued(t)
    const early = await post(`/shipments/${slug}/proof`, t.cookie, {})
    expect([early.status, await code(early)]).toEqual([409, "NOT_DELIVERED"])
    await move(t, slug, "DELIVERED")
    const foreign = await post(`/shipments/${slug}/proof`, other.cookie, {})
    expect([foreign.status, await code(foreign)]).toEqual([404, "SHIPMENT_NOT_FOUND"])
    mockFaults.readBack = "timeout"
    const failed = await post(`/shipments/${slug}/proof`, t.cookie, {})
    expect([failed.status, await code(failed)]).toEqual([502, "PROOF_UNAVAILABLE"])
    mockFaults.readBack = undefined
    const now = Math.ceil(Date.now() / 60_000) * 60_000 + 60_000
    for (let i = 0; i < 20; i++) expect((await t.vault.shipmentProof(t.tenantId, slug, "u1", now)).ok).toBe(true)
    expect(await t.vault.shipmentProof(t.tenantId, slug, "u1", now)).toMatchObject({ ok: false, error: { status: 429 } })
  })
})

describe("separate return address (ORDER-09)", () => {
  const snapshot = (t: T, slug: string) => runInDurableObject(t.vault, (_i, s) => JSON.parse(s.storage.sql.exec<{ j: string }>("SELECT pickup_snapshot_json AS j FROM shipments WHERE slug = ?", slug).one().j) as Record<string, unknown>)
  const elsewhere = async (t: T, slug: string) => ((await (await appGet(`/shipments/${slug}`, t.cookie)).json()) as { data: { return_elsewhere: boolean } }).data.return_elsewhere
  /** `different` undefined = Mengantar left the field out. */
  async function returning(t: T, service: string, different: boolean | undefined) {
    const { slug, order } = await issued(t, service)
    const before = await snapshot(t, slug)
    if (different !== undefined) order.isReturnAddressDifferent = different
    Object.assign(order, { RETURN_NAME: "Gudang Retur Contoh", RETURN_ADDRESS: "Jl. Retur Contoh 9" })
    expect((await post(`/shipments/${slug}/sync`, t.cookie, {})).status).toBe(200)
    expect(await elsewhere(t, slug)).toBe(false) // not on its way back yet
    await move(t, slug, "RTS")
    return { slug, before }
  }

  it("true on the four couriers that use it → the detail says so; the snapshot gains that one key and never the address", async () => {
    const t = await checkoutGerai("returlain")
    for (const courier of ["JNE", "SiCepat", "Sap", "spx"]) {
      const { slug, before } = await returning(t, courier, true)
      expect([courier, await elsewhere(t, slug)]).toEqual([courier, true])
      expect(await snapshot(t, slug)).toEqual({ ...before, isReturnAddressDifferent: true })
    }
    expect(await everything(t)).not.toMatch(/Gudang Retur Contoh|Jl\. Retur Contoh/)
  })

  it("no note for J&T, for false, or when Mengantar left the field out (snapshot untouched)", async () => {
    const t = await checkoutGerai("retursama")
    const jt = await returning(t, "JT", true)
    expect(await elsewhere(t, jt.slug)).toBe(false)
    const same = await returning(t, "SiCepat", false)
    expect(await elsewhere(t, same.slug)).toBe(false)
    const absent = await returning(t, "SiCepat", undefined)
    expect(await elsewhere(t, absent.slug)).toBe(false)
    expect(await snapshot(t, absent.slug)).toEqual(absent.before)
  })
})
