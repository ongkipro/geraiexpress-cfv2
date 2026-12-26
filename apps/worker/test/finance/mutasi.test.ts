// TARIF-10 / TIKET-02 (which refund pays a claim) and TARIF-09 (`?jenis=`, `Rincian`, the order-line CSV): spec 09 §2.2, §4.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { refundKind } from "../../src/do/gerai-vault/finance"
import { hostCache } from "../../src/host/lookup"
import { mockInvoices, resetMock } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
type Row = { invoice_id: string; type_label: string; status_label: string; settled: boolean; amount_idr: number | null; link_state: string; slugs: string[]; slug_count: number; order_count: number }
type Line = { slug: string | null; awb_number: string | null; cod_amount_idr: number | null; estimated_special_price_idr: number | null; amount_idr: number | null }
type Page<R> = { items: R[]; total: number; page: number; totalPages: number; orderLines?: number }
const at = (minute: number) => new Date(Date.UTC(2026, 9, 14, 1, minute)).toISOString()
const Q = "dari=2026-10-01&sampai=2026-10-31"
const data = async <R>(r: Response) => ((await r.json()) as { data: R }).data
const list = async (t: T, more = "") => data<Page<Row>>(await appGet(`/finance/rows?kind=mutasi&${Q}${more}`, t.cookie))
const detail = async (t: T, id: string, page = 1) => data<Page<Line>>(await appGet(`/finance/mutasi/${id}?page=${page}`, t.cookie))
const csv = async (t: T, kind: string, more = "") => (await (await appGet(`/finance-export.csv?kind=${kind}&${Q}${more}`, t.cookie)).text()).replace(/^\uFEFF/, "").trimEnd().split("\r\n")
const sync = async (t: T) => expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: null } })
const inv = (id: string, type: string, minute: number, o: Record<string, unknown> = {}) => mockInvoices.push({ _id: id, inv_number: `MGT-${id}`, type, status: "statusCleared", amount: 20000, total: 20000, createdAt: at(minute), ...o })

async function issued(t: T, cod = false) {
  const slug = await readyInv(t, cod ? { mode: "sender_bears_fee", codGoodsIdr: 150000 } : {})
  await post(`/shipments/${slug}/payment`, t.cookie, { method: "qris" }, `mt-${slug}`)
  await post(`/shipments/${slug}/dispatch`, t.cookie, {})
  return runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec<{ slug: string; awb: string; order: string }>('SELECT slug, awb_number AS awb, mengantar_order_code AS "order" FROM shipments WHERE slug = ?', slug).one())
}
const claimOn = (t: T, slug: string, status = "approved") =>
  runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, created_by, created_at, updated_at) VALUES (?, ?, ?, 'hilang', ?, 'u1', 1, 1)", `klaim-${slug}`, t.tenantId, slug, status))
const claims = (t: T) => runInDurableObject(t.vault, (_i, s) => Object.fromEntries(s.storage.sql.exec<{ slug: string; status: string }>("SELECT shipment_slug AS slug, status FROM shipment_claims").toArray().map((c) => [c.slug, c.status])))

describe("refund kinds (TARIF-10, TIKET-02)", () => {
  it("one rule reads Mengantar's description", () => {
    for (const [text, kind] of [
      ["Claim approved for damaged or lost order JX1", "claim"],
      ["Claims approved", "claim"],
      ["Claim approved for deleted item order ORD1", "claim"],
      ["Claim approved for returned order JX1", "return_claim"],
      ["Return for deleted Non-COD order ORD1 from batch B1", "deleted"],
      ["Goodwill credit", "other"],
      [null, "other"],
    ] as const) expect(refundKind(text), String(text)).toBe(kind)
  })

  it("only `claim` marks a claim paid, with and without order lines; every refund links to its INV; a paid claim stays paid", async () => {
    const t = await checkoutGerai("klaimjenis")
    const text: Record<string, (awb: string) => string> = {
      claim: (a) => `Claim approved for damaged or lost order ${a}`,
      return_claim: (a) => `Claim approved for returned order ${a}`,
      deleted: (a) => `Return for deleted Non-COD order ${a} from batch B1`,
      other: (a) => `Adjustment credit for order ${a}`,
    }
    const slugs: Record<string, string> = {}
    let minute = 0
    for (const [kind, describe_] of Object.entries(text)) {
      for (const sub of [false, true]) {
        const s = await issued(t)
        const id = `${kind}-${sub ? "baris" : "polos"}`
        slugs[id] = s.slug
        await claimOn(t, s.slug)
        inv(id, "typeRefund", ++minute, { description: describe_(s.awb), ...(sub ? { subItems: [{ cnote_no: s.awb, amount: 20000 }] } : {}) })
      }
    }
    const settledBefore = await issued(t)
    await claimOn(t, settledBefore.slug, "paid")
    inv("lama", "typeRefund", minute + 1, { description: text.return_claim!(settledBefore.awb) })
    await sync(t)
    const now = await claims(t)
    for (const [id, slug] of Object.entries(slugs)) expect([id, now[slug]]).toEqual([id, id.startsWith("claim-") ? "paid" : "approved"])
    expect(now[settledBefore.slug]).toBe("paid")
    const rows = Object.fromEntries((await list(t)).items.map((r) => [r.invoice_id, r]))
    for (const [id, slug] of Object.entries(slugs)) expect(rows[id]).toMatchObject({ link_state: "linked", slugs: [slug], slug_count: 1 })
    const label = { claim: "Klaim disetujui", return_claim: "Klaim retur disetujui", deleted: "Pengembalian batal", other: "Pengembalian dana" }
    for (const [kind, l] of Object.entries(label)) expect(rows[`${kind}-polos`]!.type_label).toBe(l)
    expect((await csv(t, "mutasi")).slice(1).map((l) => l.split(",")[1])).toEqual(expect.arrayContaining(Object.values(label)))
  })

  it("only a `statusCleared` row fills `Jumlah Selesai`; expired, failed, waiting rows and one without a status keep their amount in `Jumlah`", async () => {
    const t = await checkoutGerai("belumselesai")
    inv("a-selesai", "typeAddBalance", 1)
    inv("b-kosong", "typeAddBalance", 2, { status: undefined })
    inv("c-hangus", "typeAddBalance", 3, { status: "statusExpired" })
    inv("d-gagal", "typeWithdraw", 4, { status: "statusFailed" })
    inv("e-tunggu", "typeWithdraw", 5, { status: "statusPending" })
    await sync(t)
    expect((await list(t)).items.map((r) => [r.invoice_id, r.settled, r.status_label]).reverse()).toEqual([
      ["a-selesai", true, "Selesai"],
      ["b-kosong", false, "Tidak diketahui"],
      ["c-hangus", false, "Kedaluwarsa"],
      ["d-gagal", false, "Gagal"],
      ["e-tunggu", false, "Menunggu"],
    ])
    const [head, ...lines] = await csv(t, "mutasi")
    expect(head).toBe("Waktu (WIB),Jenis,Referensi,INV,Status,Pencocokan,Jumlah,Saldo,Jumlah Selesai")
    expect(lines.map((l) => l.split(",")).map((c) => [c[2], c[6], c[8]]).reverse()).toEqual([
      ["MGT-a-selesai", "20000", "20000"],
      ["MGT-b-kosong", "20000", ""],
      ["MGT-c-hangus", "20000", ""],
      ["MGT-d-gagal", "-20000", ""],
      ["MGT-e-tunggu", "-20000", ""],
    ])
  })
})

describe("Mutasi: jenis and rincian (TARIF-09)", () => {
  it("a COD payout equals the sum of its lines; payment and refund lines carry the sign of the mutation; an unmatched line stays visible", async () => {
    const t = await checkoutGerai("rincianuang")
    const [a, b, c] = [await issued(t, true), await issued(t), await issued(t)]
    inv("cair", "typeReconciliation", 1, { amount: 190000, total: 190000, subItems: [
      { cnote_no: a.awb, amount: 140000, COD_AMOUNT: 155000, COD_FEE: 4995.5, estimatedSpecialPrice: 10000, RECEIVER_NAME: "Penerima Contoh", RECEIVER_PHONE: "08xx-xxxx-0001", GOODS_DESC: "Barang Contoh" },
      { cnote_no: "JXBUKANKAMI", amount: 50000, COD_AMOUNT: 60000 },
    ] })
    inv("bayar", "typePayment", 2, { description: "Payment for Non-COD batch B1", subItems: [{ cnote_no: b.awb, amount: 10000, estimatedSpecialPrice: 10000 }, { cnote_no: c.awb, amount: -10000 }] })
    inv("klaim", "typeRefund", 3, { amount: -20000, description: `Claim approved for lost order ${b.awb}`, subItems: [{ cnote_no: b.awb, amount: -20000 }] })
    inv("topup", "typeAddBalance", 4)
    await sync(t)
    const cair = await detail(t, "cair")
    expect(cair.items).toEqual([
      { idx: 0, slug: a.slug, awb_number: a.awb, cod_amount_idr: 155000, estimated_special_price_idr: 10000, amount_idr: 140000 },
      { idx: 1, slug: null, awb_number: "JXBUKANKAMI", cod_amount_idr: 60000, estimated_special_price_idr: null, amount_idr: 50000 },
    ])
    const rows = Object.fromEntries((await list(t)).items.map((r) => [r.invoice_id, r]))
    expect(cair.items.reduce((n, x) => n + x.amount_idr!, 0)).toBe(rows.cair!.amount_idr)
    expect(rows.cair).toMatchObject({ link_state: "partial", slugs: [a.slug], slug_count: 1, order_count: 2 })
    expect((await detail(t, "bayar")).items.map((x) => x.amount_idr)).toEqual([-10000, -10000])
    expect((await detail(t, "klaim")).items.map((x) => x.amount_idr)).toEqual([20000])
    expect(await detail(t, "topup")).toMatchObject({ items: [], total: 0 })
    const [head, ...lines] = await csv(t, "rincian")
    expect(head).toBe("Waktu (WIB),Jenis,Referensi,Status,INV,Resi,Nilai COD,Potongan Mengantar,Jumlah,Jumlah Selesai")
    expect(lines).toEqual([
      `2026-10-14 08:03,Klaim disetujui,MGT-klaim,Selesai,INV ${b.slug.toUpperCase()},${b.awb},,,20000,20000`,
      `2026-10-14 08:02,Pembayaran,MGT-bayar,Selesai,INV ${b.slug.toUpperCase()},${b.awb},,10000,-10000,-10000`,
      `2026-10-14 08:02,Pembayaran,MGT-bayar,Selesai,INV ${c.slug.toUpperCase()},${c.awb},,,-10000,-10000`,
      `2026-10-14 08:01,COD cair,MGT-cair,Selesai,INV ${a.slug.toUpperCase()},${a.awb},155000,10000,140000,140000`,
      "2026-10-14 08:01,COD cair,MGT-cair,Selesai,Tidak cocok dengan INV,JXBUKANKAMI,60000,,50000,50000",
    ])
    // The resi and INV codes are random and may hold the same digits by chance: they are taken out before the search.
    const own = [a, b, c].flatMap((x) => [x.awb, x.slug, x.slug.toUpperCase()])
    expect(own.reduce((text, code) => text.replaceAll(code, ""), JSON.stringify(cair) + lines.join())).not.toMatch(/Penerima Contoh|0001|Barang Contoh|4995/)
  })

  it("a refund that names the order by its number only shows the resi of its INV, never the order number", async () => {
    const t = await checkoutGerai("resipesanan")
    const a = await issued(t)
    inv("batal", "typeRefund", 1, { description: `Return for deleted Non-COD order ${a.order} from batch B1` })
    await sync(t)
    expect((await detail(t, "batal")).items).toMatchObject([{ slug: a.slug, awb_number: a.awb }])
    expect((await csv(t, "rincian"))[1]!.split(",")[5]).toBe(a.awb)
  })

  it("F6: a line without a resi shows the resi of its INV, a line with its own keeps it, and an order number is never shown as a resi", async () => {
    const t = await checkoutGerai("resibaris")
    const [a, b, c] = [await issued(t), await issued(t), await issued(t)]
    inv("nomor", "typeRefund", 1, { description: "Goodwill credit", subItems: [{ ORDER_ID: a.order, amount: 20000 }] })
    inv("sesuai", "typePayment", 2, { description: "Biaya penyesuaian berat", cnote_no: a.awb, subItems: [{ cnote_no: a.awb, amount: 1000 }, { cnote_no: b.awb, amount: 1000 }] })
    inv("tanparesi", "typeRefund", 3, { description: `Return for deleted Non-COD order ${c.order} from batch B1` })
    await runInDurableObject(t.vault, (_i, s) => void s.storage.sql.exec("UPDATE shipments SET awb_number = NULL WHERE slug = ?", c.slug))
    await sync(t)
    const resi = async (id: string) => (await detail(t, id)).items.map((x) => [x.slug, x.awb_number])
    expect(await resi("nomor")).toEqual([[a.slug, a.awb]])
    // Mengantar's own resi of the line stays, and each line belongs to the INV that carries it.
    expect(await resi("sesuai")).toEqual([[a.slug, a.awb], [b.slug, b.awb]])
    expect(await resi("tanparesi")).toEqual([[c.slug, null]])
    expect((await csv(t, "rincian")).slice(1).map((l) => l.split(",")[5])).toEqual(["", a.awb, b.awb, a.awb])
  })

  it("the filter holds for the list, the count, both CSVs and only inside the period; the detail is paged", async () => {
    const t = await checkoutGerai("jenismutasi")
    const one = { cod: "typeReconciliation", pembayaran: "typePayment", topup: "typeAddBalance", pengembalian: "typeRefund", penarikan: "typeWithdraw", lainnya: "typeMismatchP" }
    await runInDurableObject(t.vault, (_i, s) => {
      const add = (id: string, type: string, created: number | null, seen: number) => s.storage.sql.exec("INSERT INTO mengantar_invoice_mirror (invoice_id, type, status, amount_idr, provider_created_at, raw_json, link_state, first_seen_at, last_seen_at) VALUES (?, ?, 'statusCleared', 1, ?, '{}', 'linked', ?, ?)", id, type, created, seen, seen)
      const inside = Date.UTC(2026, 9, 14)
      const outside = Date.UTC(2026, 8, 1)
      for (const [jenis, type] of Object.entries(one)) {
        add(`${jenis}-dalam`, type, inside, inside)
        add(`${jenis}-tanpa-tanggal`, type, null, inside)
        add(`${jenis}-luar`, type, outside, inside)
      }
      for (let i = 0; i < 25; i++) s.storage.sql.exec("INSERT INTO mengantar_invoice_subitems (invoice_id, idx, awb_number, amount_idr) VALUES ('cod-dalam', ?, ?, 1)", i, i === 0 ? '=HYPERLINK("x")' : `JX${i}`)
    })
    expect((await list(t)).total).toBe(12)
    expect((await list(t, "&jenis=semua")).total).toBe(12)
    for (const jenis of Object.keys(one)) {
      const r = await list(t, `&jenis=${jenis}`)
      expect([jenis, r.total, r.items.map((x) => x.invoice_id).sort()]).toEqual([jenis, 2, [`${jenis}-dalam`, `${jenis}-tanpa-tanggal`]])
      expect(r.orderLines).toBe(jenis === "cod" ? 25 : 0)
      expect(await csv(t, "mutasi", `&jenis=${jenis}`)).toHaveLength(3)
      expect(await csv(t, "rincian", `&jenis=${jenis}`)).toHaveLength(jenis === "cod" ? 26 : 1)
    }
    expect((await csv(t, "rincian", "&jenis=cod"))[1]).toContain(`"'=HYPERLINK(""x"")"`)
    const file = await appGet(`/finance-export.csv?kind=rincian&jenis=cod&${Q}`, t.cookie)
    expect(file.headers.get("content-disposition")).toContain('"rincian-cod-jenismutasi-2026-10-01-2026-10-31.csv"')
    const [p1, p2] = [await detail(t, "cod-dalam"), await detail(t, "cod-dalam", 2)]
    expect([p1.items.length, p2.items.length, p2.total, p2.totalPages]).toEqual([20, 5, 25, 2])
    expect(p2.items[0]).toMatchObject({ awb_number: "JX20" })
    for (const bad of ["typePayment", "toString", "' OR 1=1"]) {
      expect((await appGet(`/finance/rows?kind=mutasi&jenis=${encodeURIComponent(bad)}`, t.cookie)).status).toBe(422)
      expect((await appGet(`/finance-export.csv?kind=rincian&jenis=${encodeURIComponent(bad)}`, t.cookie)).status).toBe(422)
    }
    expect((await appGet("/finance/rows?kind=rincian", t.cookie)).status).toBe(422)
  })

  it("the list cell carries the first three INVs in Mengantar's order and the count of all", async () => {
    const t = await checkoutGerai("tigainv")
    await runInDurableObject(t.vault, (_i, s) => {
      s.storage.sql.exec("INSERT INTO mengantar_invoice_mirror (invoice_id, type, provider_created_at, raw_json, link_state, first_seen_at, last_seen_at) VALUES ('m', 'typeReconciliation', ?, '{}', 'linked', 1, 1)", Date.UTC(2026, 9, 14))
      ;["zzzzzz9", "aaaaaa2", "mmmmmm3", "aaaaaa2", "bbbbbb4", "cccccc5"].forEach((slug, i) => s.storage.sql.exec("INSERT INTO mengantar_invoice_subitems (invoice_id, idx, amount_idr, shipment_slug) VALUES ('m', ?, 1, ?)", i, slug))
    })
    expect((await list(t)).items[0]).toMatchObject({ slugs: ["zzzzzz9", "aaaaaa2", "mmmmmm3"], slug_count: 5, order_count: 6 })
    expect((await csv(t, "mutasi"))[1]).toContain('"INV ZZZZZZ9, INV AAAAAA2, INV MMMMMM3, INV BBBBBB4, INV CCCCCC5"')
  })

  it("Kasir gets 403; another gerai's mutation and an unknown one are 404", async () => {
    const t = await checkoutGerai("rinciankasir")
    const other = await checkoutGerai("rincianlain")
    inv("punyaku", "typeWithdraw", 1)
    await sync(t)
    const k = await appUser("kasir.rincian@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
    ])
    expect((await appGet("/finance/mutasi/punyaku", t.cookie)).status).toBe(200)
    for (const path of ["/finance/mutasi/punyaku", "/finance-export.csv?kind=rincian", "/finance/rows?kind=mutasi&jenis=cod"]) expect((await appGet(path, k.cookie)).status, path).toBe(403)
    expect((await appGet("/finance/mutasi/punyaku", other.cookie)).status).toBe(404)
    expect((await appGet("/finance/mutasi/tidakada", t.cookie)).status).toBe(404)
  })
})
