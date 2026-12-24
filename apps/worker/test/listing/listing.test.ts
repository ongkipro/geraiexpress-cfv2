// TASK-311 Kiriman list (DEC-213/220): two-tenant isolation, Kasir projection (no cost columns, CSV 403), payment-state
// tab + `Tandai Lunas` row action, search, keyset pages, CSV snapshot with the formula-injection guard.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { hostCache } from "../../src/host/lookup"
import { mockFaults, resetMock } from "../../src/mengantar/mock"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"
import { exportCsv, listShipments, tabCounts, type ListQuery } from "../../src/do/gerai-vault/listing"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Row = { slug: string; courier_refused: number; counter_payment_status: string; awb_number: string | null; effective_gerai_cost_idr?: number; estimated_margin_idr?: number; recipient: string }
type List = { items: Row[]; nextCursor: string | null; counts: Record<string, number> }
const list = async (cookie: string, qs = "") => ((await (await appGet(`/shipments${qs}`, cookie)).json()) as { data: List }).data

async function issued(t: Awaited<ReturnType<typeof checkoutGerai>>, paid: boolean) {
  const s = await readyInv(t)
  if (paid) await post(`/shipments/${s}/payment`, t.cookie, { method: "qris" }, `l-${s}`)
  expect((await post(`/shipments/${s}/dispatch`, t.cookie, {})).status).toBe(200)
  return s
}

describe("Kiriman list", () => {
  it("two tenants never see each other's INVs, even by exact INV or AWB search", async () => {
    const a = await checkoutGerai("listaa")
    const b = await checkoutGerai("listbb")
    const sa = await issued(a, true)
    const sb = await issued(b, true)
    const la = await list(a.cookie)
    expect(la.items.map((r) => r.slug)).toEqual([sa])
    const awbB = (await list(b.cookie)).items[0]!.awb_number!
    expect((await list(a.cookie, `?q=${sb}`)).items).toHaveLength(0)
    expect((await list(a.cookie, `?q=${awbB}`)).items).toHaveLength(0)
    expect((await list(b.cookie, `?q=INV%20${sb.toUpperCase()}`)).items.map((r) => r.slug)).toEqual([sb])
  })

  it("Belum Dibayar tab + Tandai Lunas row action moves the INV out of the tab; counts follow", async () => {
    const t = await checkoutGerai("listbayar")
    const paid = await issued(t, true)
    const unpaid = await issued(t, false)
    const draft = await readyInv(t)
    void draft
    const all = await list(t.cookie)
    expect(all.items.map((r) => r.slug).sort()).toEqual([paid, unpaid].sort())
    expect(all.counts).toMatchObject({ semua: 2, "belum-dibayar": 1, pickup: 2 })
    expect((await list(t.cookie, "?tab=belum-dibayar")).items.map((r) => r.slug)).toEqual([unpaid])
    expect((await post(`/shipments/${unpaid}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20000 }, `row-${unpaid}`)).status).toBe(200)
    const after = await list(t.cookie, "?tab=belum-dibayar")
    expect(after.items).toHaveLength(0)
    expect(after.counts["belum-dibayar"]).toBe(0)
  })

  it("marks the INVs the courier refused: exactly those the counter payment refuses", async () => {
    const t = await checkoutGerai("listtolak")
    const fine = await issued(t, false)
    const refused = await readyInv(t)
    mockFaults.order = "courier_refused"
    expect((await post(`/shipments/${refused}/dispatch`, t.cookie, {})).status).toBe(422)
    // Failed without an order at Mengantar: it can still be paid and issued again.
    const failed = await readyInv(t)
    await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("UPDATE shipments SET dispatch_state = 'failed' WHERE slug = ?", failed))
    const marks = Object.fromEntries((await list(t.cookie)).items.map((r) => [r.slug, r.courier_refused]))
    expect(marks).toEqual({ [fine]: 0, [refused]: 1, [failed]: 0 })
    for (const slug of [fine, refused, failed]) expect((await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `tolak-${slug}`)).status).toBe(slug === refused ? 409 : 200)
  })

  it("backlog tabs: without a period every open INV is listed and equals the Beranda count; a chosen period still bounds it", async () => {
    const t = await checkoutGerai("listbacklog")
    const old = await issued(t, false)
    const fresh = await issued(t, false)
    // Not issued yet but already owed: the tab always listed it, so the Beranda count must too.
    const pending = await issued(t, false)
    await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE shipments SET created_at = ? WHERE slug = ?", Date.now() - 45 * 86_400_000, old)
      s.storage.sql.exec("UPDATE shipments SET dispatch_state = 'provider_unpaid_hold' WHERE slug = ?", pending)
    })
    const actions = ((await (await appGet("/dashboard", t.cookie)).json()) as { data: { data: { actions: { unpaid: number; unpaidHold: number } } } }).data.data.actions
    const open = await list(t.cookie, "?tab=belum-dibayar")
    expect(open.items.map((r) => r.slug).sort()).toEqual([old, fresh, pending].sort())
    expect(actions).toMatchObject({ unpaid: 3, unpaidHold: 1 })
    expect(open.counts).toMatchObject({ semua: 2, "belum-dibayar": 3, "menunggu-saldo": 1 })
    // The badge on another tab says what a click opens.
    expect((await list(t.cookie)).counts["belum-dibayar"]).toBe(3)
    const month = await list(t.cookie, "?tab=belum-dibayar&periode=30d")
    expect(month.items.map((r) => r.slug).sort()).toEqual([fresh, pending].sort())
    expect(month.counts["belum-dibayar"]).toBe(2)
  })

  it("an unpaid INV the courier refused is not money due: absent from the tab, its count and Beranda; a local failure still counts", async () => {
    const t = await checkoutGerai("listtolakdua")
    const refused = await issued(t, false)
    const local = await issued(t, false)
    await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE shipments SET dispatch_state = 'failed', status = 'draft', awb_number = NULL WHERE slug IN (?, ?)", refused, local)
      s.storage.sql.exec("UPDATE shipments SET mengantar_order_code = NULL WHERE slug = ?", local)
    })
    const open = await list(t.cookie, "?tab=belum-dibayar")
    expect(open.items.map((r) => r.slug)).toEqual([local])
    expect(open.counts["belum-dibayar"]).toBe(1)
    const actions = ((await (await appGet("/dashboard", t.cookie)).json()) as { data: { data: { actions: { unpaid: number; failed: number } } } }).data.data.actions
    expect(actions).toMatchObject({ unpaid: 1, failed: 2 })
    // `Semua` still shows it, marked so the row offers no payment.
    const all = (await list(t.cookie)).items as Array<{ slug: string; courier_refused?: number }>
    expect(Object.fromEntries(all.map((r) => [r.slug, r.courier_refused]))).toEqual({ [refused]: 1, [local]: 0 })
  })

  it("Kasir: no cost or margin keys in rows; CSV export 403", async () => {
    const t = await checkoutGerai("listkasir")
    await issued(t, true)
    const k = await appUser("kasir.list@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const kl = await list(k.cookie)
    expect(kl.items).toHaveLength(1)
    expect(ownerOnlyKeysIn(kl)).toEqual([])
    expect(kl.items[0]).not.toHaveProperty("estimated_margin_idr")
    expect((await list(t.cookie)).items[0]).toHaveProperty("estimated_margin_idr")
    expect((await appGet("/shipments-export.csv", k.cookie)).status).toBe(403)
  })

  it("search by recipient name/phone, keyset pagination, and the owner CSV snapshot", async () => {
    const t = await checkoutGerai("listcsv")
    const slugs = [await issued(t, true), await issued(t, true), await issued(t, false)]
    expect((await list(t.cookie, "?q=rina")).items).toHaveLength(3)
    expect((await list(t.cookie, "?q=0857-1234-8821")).items).toHaveLength(3)
    expect((await list(t.cookie, "?q=tidakada")).items).toHaveLength(0)
    const p1 = await list(t.cookie, "?limit=2")
    expect(p1.items).toHaveLength(2)
    const p2 = await list(t.cookie, `?limit=2&cursor=${encodeURIComponent(p1.nextCursor!)}`)
    expect(p2.items).toHaveLength(1)
    expect(p2.nextCursor).toBeNull()
    expect(new Set([...p1.items, ...p2.items].map((r) => r.slug))).toEqual(new Set(slugs))

    // Fix times and a hostile recipient name for a stable snapshot.
    await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE shipments SET created_at = ? WHERE slug = ?", Date.UTC(2026, 10, 14, 3, 0), slugs[0]!)
      s.storage.sql.exec("UPDATE recipient_contacts SET name = '=HYPERLINK(\"x\")'")
    })
    const res2 = await appGet(`/shipments-export.csv?dari=2026-11-14&sampai=2026-11-14&q=${slugs[0]}`, t.cookie)
    expect(res2.status).toBe(200)
    expect(res2.headers.get("content-type")).toContain("text/csv")
    const csv = (await res2.text()).replace(/^\uFEFF/, "")
    const lines = csv.trim().split("\r\n")
    expect(lines[0]).toBe("INV,Dibuat (WIB),Kurir,Layanan,Resi,Pengirim,Penerima,Kecamatan,Mode COD,Tagihan Loket,Total COD,Pembayaran,Cara Bayar,Status,Biaya Gerai,Estimasi Laba")
    const cells = lines[1]!.split(",")
    expect(cells[0]).toBe(`INV ${slugs[0]!.toUpperCase()}`)
    expect(cells[1]).toBe("2026-11-14 10:00")
    expect(cells[2]).toBe("JT")
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`)
    expect(cells.slice(-5, -2)).toEqual(["paid", "qris", "ready_for_pickup"])
    expect(Number(cells.at(-1))).toBeGreaterThan(0)
  })

  it("DEC-251C Paket Macet: ?macet=N keeps issued, still-moving INVs without a courier scan for N days (tenant-bound)", async () => {
    const t = await checkoutGerai("listmacet")
    const other = await checkoutGerai("listmacet2")
    const fresh = await issued(t, true)
    const stuck3 = await issued(t, true)
    const stuck8 = await issued(t, true)
    const delivered = await issued(t, true)
    const otherStuck = await issued(other, true)
    const day = 86_400_000
    await runInDurableObject(t.vault, (_i, s) => {
      const at = Date.now()
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = ? WHERE slug = ?", at - 1 * day, fresh)
      // No courier scan yet: the issue time counts.
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = NULL, issued_at = ? WHERE slug = ?", at - 3 * day - 60_000, stuck3)
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = ?, status = 'in_transit' WHERE slug = ?", at - 8 * day, stuck8)
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = ?, status = 'delivered' WHERE slug = ?", at - 9 * day, delivered)
    })
    await runInDurableObject(other.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = ? WHERE slug = ?", Date.now() - 9 * day, otherStuck)
    })
    const slugs = async (qs: string) => (await list(t.cookie, qs)).items.map((r) => r.slug).sort()
    expect(await slugs("")).toEqual([fresh, stuck3, stuck8, delivered].sort())
    expect(await slugs("?macet=2")).toEqual([stuck3, stuck8].sort())
    expect(await slugs("?macet=3")).toEqual([stuck3, stuck8].sort())
    expect(await slugs("?macet=5")).toEqual([stuck8])
    expect(await slugs("?macet=7")).toEqual([stuck8])
    // Unknown values mean no filter; the other gerai's stuck INV never shows.
    expect(await slugs("?macet=4")).toEqual([fresh, stuck3, stuck8, delivered].sort())
    expect((await list(t.cookie, "?macet=7")).counts.semua).toBe(1)
    expect((await list(other.cookie, "?macet=7")).items.map((r) => r.slug)).toEqual([otherStuck])
  })

  it("Sol R1-8: one timestamp per request — the cut-off is inclusive to the millisecond, counts match rows, CSV matches the list", async () => {
    const t = await checkoutGerai("listnow")
    const edge = await issued(t, true)
    const day = 86_400_000
    const T = Date.UTC(2026, 10, 19, 5, 0, 0)
    const q: ListQuery = { tab: "semua", q: "", fromMs: 0, toMs: T + day, courier: null, printed: "semua", cursor: null, limit: 50, stuckDays: 3 }
    await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE shipments SET created_at = ?, issued_at = ?, last_provider_event_at = ? WHERE slug = ?", T - 10 * day, T - 10 * day, T - 3 * day, edge)
      const sql = s.storage.sql
      // Exactly 3 days old at T: stuck. One millisecond earlier: not yet.
      expect(listShipments(sql, q, T).items.map((r) => r.slug)).toEqual([edge])
      expect(tabCounts(sql, q, T).semua).toBe(1)
      expect(listShipments(sql, q, T - 1).items).toHaveLength(0)
      expect(tabCounts(sql, q, T - 1).semua).toBe(0)
      // The export uses the same cut-off on every page.
      const csv = exportCsv(sql, q, T)
      expect(csv.rows).toBe(1)
      expect(csv.csv).toContain(`INV ${edge.toUpperCase()}`)
      expect(exportCsv(sql, q, T - 1).rows).toBe(0)
    })
  })
})
