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
    expect(lines[0]).toBe("INV,Dibuat (WIB),Terbit (WIB),Kurir,Layanan,Resi,Pengirim,Penerima,Kecamatan,Mode COD,Tagihan Loket,Total COD,Pembayaran,Cara Bayar,Status,Biaya Gerai,Estimasi Laba")
    const cells = lines[1]!.split(",")
    expect(cells[0]).toBe(`INV ${slugs[0]!.toUpperCase()}`)
    expect(cells[1]).toBe("2026-11-14 10:00")
    expect(cells[3]).toBe("JT")
    expect(res2.headers.get("content-disposition")).toBe(`attachment; filename="kiriman-listcsv-2026-11-14-2026-11-14.csv"`)
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`)
    expect(cells.slice(-5, -2)).toEqual(["Lunas", "QRIS", "Siap dijemput"])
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
      // No courier scan yet, only a booking event of yesterday: the issue time counts.
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = ?, issued_at = ? WHERE slug = ?", at - 1 * day, at - 3 * day - 60_000, stuck3)
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = ?, status = 'in_transit', provider_status = 'in_transit' WHERE slug = ?", at - 8 * day, stuck8)
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = ?, status = 'delivered' WHERE slug = ?", at - 9 * day, delivered)
    })
    await runInDurableObject(other.vault, (_i, s) => {
      s.storage.sql.exec("UPDATE shipments SET last_provider_event_at = ?, status = 'in_transit', provider_status = 'in_transit' WHERE slug = ?", Date.now() - 9 * day, otherStuck)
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
      s.storage.sql.exec("UPDATE shipments SET created_at = ?, issued_at = ?, last_provider_event_at = ?, status = 'in_transit', provider_status = 'in_transit' WHERE slug = ?", T - 10 * day, T - 10 * day, T - 3 * day, edge)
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

  const WIB_DAY = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10)
  const WIB_MIDNIGHT = () => Date.UTC(...(WIB_DAY(Date.now()).split("-").map(Number).map((n, i) => (i === 1 ? n - 1 : n)) as [number, number, number])) - 7 * 3600_000
  const set = (t: Awaited<ReturnType<typeof checkoutGerai>>, sql: string, ...p: SqlStorageValue[]) => runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec(sql, ...p))
  const slugsOf = (l: List) => l.items.map((r) => r.slug).sort()

  it("MONEY-04: ?terbit=1 lists exactly the INVs the Beranda figures count, on issue time; without it nothing changes", async () => {
    const t = await checkoutGerai("listterbit")
    const midnight = WIB_MIDNIGHT()
    const [a, cancelled, lastNight, onTheDot, before] = [await issued(t, true), await issued(t, false), await issued(t, false), await issued(t, false), await issued(t, false)]
    await set(t, "UPDATE shipments SET dispatch_state = 'cancelled', status = 'cancelled' WHERE slug = ?", cancelled)
    await set(t, "UPDATE shipments SET created_at = ? WHERE slug = ?", midnight - 60_000, lastNight)
    // Exactly 00.00 WIB is today; one millisecond earlier is yesterday, though the INV was made today.
    await set(t, "UPDATE shipments SET issued_at = ? WHERE slug = ?", midnight, onTheDot)
    await set(t, "UPDATE shipments SET issued_at = ? WHERE slug = ?", midnight - 1, before)
    const kpi = ((await (await appGet("/dashboard?periode=hari-ini", t.cookie)).json()) as { data: { data: { kpi: { shipments: number; unpaidCount: number } } } }).data.data.kpi
    expect(kpi).toMatchObject({ shipments: 3, unpaidCount: 2 })
    const all = (await list(t.cookie, "?terbit=1&periode=hari-ini")) as List & { total: number }
    expect(slugsOf(all)).toEqual([a, lastNight, onTheDot].sort())
    expect(all.total).toBe(kpi.shipments)
    expect(all.counts).toMatchObject({ semua: 3, "belum-dibayar": 2 })
    const unpaid = (await list(t.cookie, "?tab=belum-dibayar&terbit=1&periode=hari-ini")) as List & { total: number }
    expect(slugsOf(unpaid)).toEqual([lastNight, onTheDot].sort())
    expect(unpaid.total).toBe(kpi.unpaidCount)
    // The Kasir figures open the same two lists, with no cost or profit in them.
    const k = await appUser("kasir.terbit@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    const today = ((await (await appGet("/dashboard", k.cookie)).json()) as { data: { data: { today: unknown } } }).data.data.today
    expect(today).toEqual({ shipments: 3, unpaid: 2 })
    for (const [qs, want] of [["?terbit=1&periode=hari-ini", all], ["?tab=belum-dibayar&terbit=1&periode=hari-ini", unpaid]] as const) {
      const seen = (await list(k.cookie, qs)) as List & { total: number }
      expect([slugsOf(seen), seen.total]).toEqual([slugsOf(want), want.total])
      expect(ownerOnlyKeysIn(seen)).toEqual([])
    }
    // The CSV of that list holds the same INVs.
    expect((await appGet("/shipments-export.csv?terbit=1&periode=hari-ini", t.cookie)).headers.get("x-rows")).toBe("3")
    // Without the parameter: created today, cancelled included, last night's left out.
    expect(slugsOf(await list(t.cookie, "?periode=hari-ini"))).toEqual([a, cancelled, onTheDot, before].sort())
  })

  it("search is literal: %, _ and a long name find only the rows that hold them, in INV rows and pre-bookings", async () => {
    const t = await checkoutGerai("listliteral")
    const s = await issued(t, true)
    const long = "Toko Contoh Perlengkapan Bayi dan Rumah Tangga Sejahtera 100%"
    await set(t, "UPDATE recipient_contacts SET name = 'Rina 50%_a'")
    await set(t, "UPDATE sender_contacts SET true_name = ?", long)
    await set(t, `INSERT INTO minisite_drafts (slug, tenant_id, cod, sender_name, sender_phone, recipient_name, recipient_phone, recipient_area_id, recipient_street, content, weight_gram, cod_goods_idr, ip_hash, created_at, expires_at)
                  SELECT 'zzzzzz2', tenant_id, 0, ?, '08xx-xxxx-0001', 'Budi 50%_a', '08xx-xxxx-0002', '5fc64714f8f44b34aa4cdd60', 'Jl. Contoh 1', 'Baju', 1000, 0, 'x', created_at, created_at + 172800000 FROM shipments WHERE slug = ?`, long, s)
    const both = async (q: string) => [slugsOf(await list(t.cookie, `?q=${encodeURIComponent(q)}`)), slugsOf(await list(t.cookie, `?tab=draf-qr&q=${encodeURIComponent(q)}`))]
    for (const q of ["%", "_", "50%_A", long.slice(0, 60)]) expect(await both(q), q).toEqual([[s], ["zzzzzz2"]])
    await set(t, "UPDATE recipient_contacts SET name = 'Rina'")
    await set(t, "UPDATE sender_contacts SET true_name = 'Siti'")
    await set(t, "UPDATE minisite_drafts SET recipient_name = 'Budi', sender_name = 'Siti'")
    for (const q of ["%", "_", "5_0", "R%a"]) expect(await both(q), q).toEqual([[], []])
  })

  it("a masked INV is found by its printed sender or a complete phone, never by the true sender's name or shop; counts and CSV agree", async () => {
    const t = await checkoutGerai("listsamar")
    const s = await issued(t, true)
    const k = await appUser("kasir.listsamar@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    await set(t, "UPDATE sender_contacts SET display_brand_name = 'Toko Melati'")
    const found = async (q: string) => {
      const l = await list(k.cookie, `?q=${encodeURIComponent(q)}`)
      const csv = await appGet(`/shipments-export.csv?q=${encodeURIComponent(q)}`, t.cookie)
      expect([l.counts.semua, l.counts.pickup, Number(csv.headers.get("x-rows"))], q).toEqual(Array(3).fill(l.items.length))
      return l.items.length
    }
    for (const q of ["Siti", "melati", "081234567890"]) expect(await found(q), q).toBe(1)
    for (const preset of ["dropship_toko", "privasi_penerima_cod", "full_nama_gerai"]) {
      await set(t, "UPDATE shipments SET mask_preset = ?, mask_snapshot_json = ? WHERE slug = ?", preset, JSON.stringify({ sender: { name: "Gerai Berkah", phone: null } }), s)
      for (const q of ["Siti", "Ibu Siti", "melati"]) expect(await found(q), `${preset} ${q}`).toBe(0)
      for (const q of ["berkah", "rina", s, "081234567890"]) expect(await found(q), `${preset} ${q}`).toBe(1)
    }
    // Before the issue nothing is hidden yet: the counter is still working with the true sender.
    await set(t, "UPDATE shipments SET dispatch_state = 'failed' WHERE slug = ?", s)
    expect((await list(k.cookie, "?q=Siti")).items).toHaveLength(1)
  })

  it("MONEY-08: the CSV profit adds up to Keuangan; a cancelled or never-issued INV has empty cells, never 0", async () => {
    const t = await checkoutGerai("listlaba")
    await issued(t, true)
    await issued(t, false)
    await issued(t, true)
    const cancelled = await issued(t, false)
    const failed = await readyInv(t)
    await set(t, "UPDATE shipments SET dispatch_state = 'cancelled', status = 'cancelled', cod_collection_total_idr = 171200 WHERE slug = ?", cancelled)
    await set(t, "UPDATE shipments SET dispatch_state = 'failed', cod_collection_total_idr = 99000 WHERE slug = ?", failed)
    const finance = ((await (await appGet("/finance?periode=30d", t.cookie)).json()) as { data: { summary: { estimated_margin_idr: number } } }).data.summary.estimated_margin_idr
    const [head, ...rows] = (await (await appGet("/shipments-export.csv?periode=30d", t.cookie)).text()).replace(/^\uFEFF/, "").trim().split("\r\n").map((l) => l.split(","))
    const at = (r: string[], h: string) => r[head!.indexOf(h)]!
    expect(rows).toHaveLength(5)
    expect(finance).toBeGreaterThan(0)
    expect(rows.reduce((sum, r) => sum + Number(at(r, "Estimasi Laba")), 0)).toBe(finance)
    const row = (slug: string) => rows.find((r) => at(r, "INV") === `INV ${slug.toUpperCase()}`)!
    expect(["Biaya Gerai", "Estimasi Laba", "Tagihan Loket", "Total COD", "Status"].map((h) => at(row(cancelled), h))).toEqual(["", "", "", "", "Dibatalkan"])
    expect([at(row(failed), "Biaya Gerai"), at(row(failed), "Estimasi Laba"), at(row(failed), "Terbit (WIB)"), at(row(failed), "Status")]).toEqual(["", "", "", "Gagal diterbitkan"])
    expect([Number(at(row(failed), "Tagihan Loket")) > 0, at(row(failed), "Total COD")]).toEqual([true, "99000"])
    // The list marks the same INVs, so the screen shows a profit for those only.
    const marks = (await list(t.cookie)).items as Array<Row & { is_issued: number }>
    expect(marks.filter((r) => !r.is_issued).map((r) => r.slug).sort()).toEqual([cancelled, failed].sort())
  })

  it("MONEY-11: every known code is an Indonesian word in the CSV and an unknown one is never shown raw", async () => {
    const t = await checkoutGerai("listkata")
    const s = await issued(t, true)
    const cols = async () => {
      const [head, row] = (await (await appGet("/shipments-export.csv", t.cookie)).text()).trim().split("\r\n").map((l) => l.split(","))
      return ["Mode COD", "Pembayaran", "Cara Bayar", "Status"].map((h) => row![head!.indexOf(h)]!)
    }
    const known: Record<string, string[]> = {
      cod_fee_mode: ["none", "buyer_bears_fee", "sender_bears_fee", "cod_all_in", "dfod"],
      counter_payment_method: ["qris", "tunai", "transfer", "deposit"],
      counter_payment_status: ["unpaid", "not_required", "voided", "paid"],
      status: ["ready_for_pickup", "handed_to_courier", "in_transit", "undelivery_hold", "delivered", "rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender", "cancelled", "lost"],
      dispatch_state: ["issuing_in_flight", "reconciliation_needed", "provider_unpaid_hold", "failed", "cancel_in_flight", "cancel_unknown", "cancelled"],
    }
    for (const [column, codes] of Object.entries(known))
      for (const code of codes) {
        await set(t, `UPDATE shipments SET ${column} = ? WHERE slug = ?`, code, s)
        for (const c of await cols()) {
          expect(c, code).not.toMatch(/^[a-z_]+$/)
          expect(c, code).not.toBe("Status lain")
        }
      }
    await set(t, "UPDATE shipments SET dispatch_state = 'issued', status = 'provider_returned', cod_fee_mode = 'kode_baru', counter_payment_method = 'qris', counter_payment_status = 'paid' WHERE slug = ?", s)
    expect(await cols()).toEqual(["Status lain", "Lunas", "QRIS", "Retur sudah diantar kembali"])
  })

  it("MONEY-11: 5.001 INVs give 5.000 rows and a file name that says it was cut", async () => {
    const t = await checkoutGerai("listpotong")
    const s = await issued(t, true)
    const rows = async (qs = "") => {
      const r = await appGet(`/shipments-export.csv${qs}`, t.cookie)
      return [r.headers.get("x-rows"), r.headers.get("x-truncated"), /filename="([^"]+)"/.exec(r.headers.get("content-disposition")!)![1]]
    }
    await runInDurableObject(t.vault, (_i, st) => {
      const cols = st.storage.sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('shipments')").toArray().map((c) => c.name)
      const pick = cols.map((c) => (c === "slug" ? "printf('x%06d', n)" : ["awb_number", "mengantar_order_code", "mengantar_order_item_id", "payment_idempotency_key"].includes(c) ? "NULL" : `s.${c}`))
      st.storage.sql.exec(`WITH RECURSIVE k(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM k WHERE n < 4999) INSERT INTO shipments (${cols.join(",")}) SELECT ${pick.join(",")} FROM k, shipments s WHERE s.slug = ?`, s)
    })
    const span = `${WIB_DAY(Date.now() - 29 * 86_400_000)}-${WIB_DAY(Date.now())}`
    expect(await rows()).toEqual(["5000", "false", `kiriman-listpotong-${span}.csv`])
    await issued(t, true)
    expect(await rows()).toEqual(["5000", "true", `kiriman-listpotong-${span}-terpotong.csv`])
    // Belum Dibayar without a period is every open INV: the name says so instead of dates.
    expect((await rows("?tab=belum-dibayar"))[2]).toBe("kiriman-listpotong-semua-waktu.csv")
  }, 60_000)
})
