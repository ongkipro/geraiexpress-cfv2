// Spec 09 §3: why an INV has no resi, and what the Mengantar balance has to do with it. Non-COD waits for balance, COD
// never does; every other refusal is named; the balance is read on demand, bounded, and never claimed low from an old
// or failed read; a Kasir never receives a figure.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { isPickupTimeRefusal, refusalText, rejectionCopy } from "../../src/do/gerai-vault/dispatch"
import { noResi } from "../../src/do/gerai-vault/dispatch/cause"
import { checkBatch } from "../../src/bulk/service"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { hostCache } from "../../src/host/lookup"
import { mockCreated, mockFaults, mockSeller, resetMock } from "../../src/mengantar/mock"
import { appUser } from "../onboarding/helpers"
import { appGet } from "../webhooks/helpers"
import { checkoutGerai, DEST, post, readyInv } from "./helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type T = Awaited<ReturnType<typeof checkoutGerai>>
type Detail = { shipment: { dispatch_state: string; dispatch_error: string | null }; preflight: Record<string, unknown>; cause: string | null; cause_message: string | null }
const detail = async (cookie: string, slug: string) => ((await (await appGet(`/shipments/${slug}`, cookie)).json()) as { data: Detail }).data
const dispatch = async (t: T, slug: string) => {
  const r = await post(`/shipments/${slug}/dispatch`, t.cookie, {})
  return { status: r.status, ...((await r.json()) as { data?: { state: string; awb: string | null; cause: string | null }; error?: { code: string; message: string } }) }
}
const sql = <R>(t: T, f: (q: SqlStorage, st: DurableObjectState) => R) => runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => f(s.storage.sql, s))
const COD = { mode: "buyer_bears_fee", codGoodsIdr: 100_000 }
const cashier = async (t: T, email: string) => {
  const k = await appUser(email)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(t.tenantId, k.id, Date.now()),
    env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(t.tenantId, k.id),
  ])
  return k.cookie
}
/** The last known balance, read `agoMs` ago. */
const known = (t: T, idr: number, agoMs: number) =>
  sql(t, (q, s) => {
    q.exec("UPDATE mengantar_connections SET synced_balance_idr = ?, last_invoice_synced_at = ?", idr, Date.now() - agoMs)
    s.storage.kv.delete("balance_read_at")
    s.storage.kv.delete("balance_doubted_at")
    s.storage.kv.delete("balance_read_failed")
  })

describe("noResi: one rule from recorded evidence", () => {
  it("names every cause, and says unknown or unrecognized when nothing was recorded", async () => {
    const t = await checkoutGerai("sebabtabel")
    const slug = await readyInv(t)
    const seen = await sql(t, (q) => {
      const at = (state: string, o: { cod?: string; order?: string | null; awb?: string | null; error?: string | null; journal?: string | null; pay?: { accepted: boolean } } = {}) => {
        q.exec("DELETE FROM dispatch_journal WHERE slug = ?", slug)
        q.exec(
          "UPDATE shipments SET dispatch_state = ?, cod_fee_mode = ?, mengantar_order_code = ?, awb_number = ?, dispatch_error = ?, mengantar_batch_object_id = 'b1' WHERE slug = ?",
          state, o.cod ?? "none", o.order ?? null, o.awb ?? null, o.error ?? null, slug,
        )
        if (o.journal !== undefined) q.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, error, created_at, updated_at) VALUES ('k1', ?, 'create_order', 'failed', ?, 1, 1)", slug, o.journal)
        if (o.pay) q.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, result_json, created_at, updated_at) VALUES ('p1', ?, 'pay_unpaid', 'unknown', '{\"batch_id\":\"b1\"}', ?, 1, 1)", slug, o.pay.accepted ? '{"accepted":true}' : null)
        return noResi(q, slug)
      }
      const failed = (code: string) => at("failed", { journal: `${code}: HTTP_400 x`, error: "Mengantar menolak kiriman: teks tersimpan." })
      return {
        issued: at("issued", { awb: "JT0000000001" }),
        balance: at("provider_unpaid_hold", { order: "M1" })?.cause,
        codHold: at("provider_unpaid_hold", { order: "M1", cod: "dfod" })?.cause,
        accepted: at("provider_unpaid_hold", { order: "M1", pay: { accepted: true } })?.cause,
        unresolved: at("provider_unpaid_hold", { order: "M1", pay: { accepted: false } })?.cause,
        reconciling: at("reconciliation_needed")?.cause,
        cancelUnknown: at("cancel_unknown")?.cause,
        draft: at("draft")?.cause,
        inFlight: at("issuing_in_flight")?.cause,
        cancelled: at("cancelled")?.cause,
        refusedOnReadBack: at("failed", { order: "M1" })?.cause,
        sentAgain: at("failed", { order: "M1", journal: "KEY_REJECTED: HTTP_403 Not allowed" })?.cause,
        noEvidence: at("failed"),
        codes: Object.fromEntries(["COURIER_REFUSED", "KEY_REJECTED", "ACCESS_BLOCKED", "DESTINATION_CLOSED", "AREA_RESTRICTED", "WEIGHT_LIMIT", "COD_BELOW_MIN", "COD_ABOVE_MAX", "POS_COD_NOT_ELIGIBLE", "PHONE_INVALID", "PICKUP_TIME_REJECTED", "PICKUP_DAY_CLOSED", "PICKUP_ADDRESS_REJECTED", "PICKUP_RETURN_ADDRESS", "PROVIDER_BUSY", "ORDER_REJECTED"].map((c) => [c, failed(c)?.cause])),
        stored: failed("WEIGHT_LIMIT")?.message,
        ip: failed("ACCESS_BLOCKED")?.message,
      }
    })
    expect(seen).toMatchObject({ issued: null, balance: "balance", codHold: "unknown", accepted: "awb_pending", unresolved: "unknown", reconciling: "unknown", cancelUnknown: "unknown", draft: "not_issued", inFlight: "in_progress", cancelled: "cancelled", refusedOnReadBack: "courier", sentAgain: "access" })
    expect(seen.noEvidence).toMatchObject({ cause: "unrecognized", message: expect.stringContaining("alasannya belum dikenali sistem") })
    expect(seen.codes).toEqual({ COURIER_REFUSED: "courier", KEY_REJECTED: "access", ACCESS_BLOCKED: "access", DESTINATION_CLOSED: "route", AREA_RESTRICTED: "route", WEIGHT_LIMIT: "limit", COD_BELOW_MIN: "cod_rule", COD_ABOVE_MAX: "cod_rule", POS_COD_NOT_ELIGIBLE: "cod_rule", PHONE_INVALID: "address_data", PICKUP_TIME_REJECTED: "pickup", PICKUP_DAY_CLOSED: "pickup", PICKUP_ADDRESS_REJECTED: "pickup", PICKUP_RETURN_ADDRESS: "pickup", PROVIDER_BUSY: "busy", ORDER_REJECTED: "unrecognized" })
    expect(seen.stored).toBe("Mengantar menolak kiriman: teks tersimpan.")
    expect(seen.ip).toBe("Akses sistem ke Mengantar sedang diblokir, bukan karena saldo. Hubungi admin GeraiExpress.")
  })

  it("Paket Massal names the same causes for a mixed batch, and reads the payment attempts once, not once per held row", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("sebabmassal")
    const HELD = "provider_unpaid_hold"
    // [state, Mengantar batch, COD, expected cause]; rows 2, 4 and 9 share the batch of the row above them.
    const rows: Array<[state: string, batch: string | null, cod: string, cause: string | null]> = [
      [HELD, "b1", "none", "balance"], [HELD, "b1", "none", "balance"], [HELD, "b2", "none", "unknown"], [HELD, "b2", "none", "unknown"], [HELD, "b3", "none", "awb_pending"],
      [HELD, "b4", "none", "unknown"], [HELD, "b5", "dfod", "unknown"], [HELD, "b6", "none", "unknown"], [HELD, "b6", "none", "unknown"], [HELD, "b7", "none", "balance"],
      [HELD, null, "none", "balance"], ["failed", null, "none", "route"], ["issued", "b8", "none", null], ["draft", null, "none", "not_issued"],
      ...Array.from({ length: 26 }, (_, i): [string, string, string, string] => [HELD, `c${i}`, "none", "balance"]),
    ]
    const csv = ["Nama Penerima,No HP,Alamat,Kecamatan/Kota,Kode Pos,Isi Paket,Berat (gram),Panjang,Lebar,Tinggi,COD (Rp),Nilai Barang (Rp),Catatan", ...rows.map((_, i) => `Penerima ${i + 1},0813${10000000 + i},Jl. Mawar No. ${i + 1},Tebet Barat,12810,Baju,1000,,,,,,`)].join("\r\n")
    const id = ((await (await post("/bulk", t.cookie, { senderId: t.sender, csv, fileName: "campur.csv", serviceCode: "JT", codFeeMode: "none" })).json()) as { data: { id: string } }).data.id
    for (let i = 0; i < 8 && (await checkBatch(env, t.tenantId, id)).more; i++);
    expect(await t.vault.bulkMaterialize(t.tenantId, id, t.userId, true)).toMatchObject({ ok: true, value: { created: rows.length } })
    const { view, reads } = await runInDurableObject(t.vault, async (o: GeraiVaultDO, s) => {
      const q = s.storage.sql
      const slugs = q.exec<{ s: string }>("SELECT shipment_slug AS s FROM bulk_import_rows WHERE batch_id = ? ORDER BY row_no", id).toArray().map((r) => r.s)
      rows.forEach(([state, batch, cod], i) => q.exec("UPDATE shipments SET dispatch_state = ?, mengantar_batch_object_id = ?, cod_fee_mode = ?, awb_number = ?, dispatch_error = 'teks tersimpan' WHERE slug = ?", state, batch, cod, state === "issued" ? "JT0000000001" : null, slugs[i]!))
      const journal = (key: string, slug: string, op: string, state: string, request: object | null, result: object | null, error: string | null = null) =>
        q.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, result_json, error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)", key, slug, op, state, request && JSON.stringify(request), result && JSON.stringify(result), error)
      journal("p2", slugs[2]!, "pay_unpaid", "in_flight", { batch_id: "b2" }, null)
      journal("p3", slugs[4]!, "pay_unpaid", "unknown", { batch_id: "b3" }, { accepted: true })
      journal("p4", slugs[5]!, "pay_unpaid", "unknown", { batch_id: "b4", partial: 1 }, { accepted: true })
      journal("p6", slugs[8]!, "pay_unpaid", "unknown", null, null) // found through its INV only
      journal("p7", slugs[9]!, "pay_unpaid", "failed", { batch_id: "b7" }, null) // closed: says nothing
      journal("c1", slugs[11]!, "create_order", "failed", null, null, "AREA_RESTRICTED: HTTP_400 x")
      const exec = q.exec.bind(q)
      const cursors: Array<{ sql: string; c: SqlStorageCursor<Record<string, SqlStorageValue>> }> = []
      q.exec = ((sql: string, ...a: unknown[]) => {
        const c = exec(sql, ...a)
        cursors.push({ sql, c })
        return c
      }) as typeof q.exec
      try {
        const view = await o.bulkView(t.tenantId, id)
        return { view, reads: { queries: cursors.length, rows: cursors.reduce((a, x) => a + x.c.rowsRead, 0), attempts: cursors.filter((x) => x.sql.includes("'pay_unpaid'")).length } }
      } finally {
        q.exec = exec
      }
    })
    if (!view.ok || !view.value) throw new Error("no view")
    expect(view.value.rows.map((r) => r.cause)).toEqual(rows.map((r) => r[3]))
    expect(view.value.rows[11]!.cause_message).toBe("teks tersimpan")
    expect(view.value.summary).toEqual({ issued: 1, waiting_balance: 30, rejected: 0, unknown: 7, not_sent: 2, cancelled: 0 })
    expect(reads.attempts).toBe(1)
  })

  it("reads the documented refusal texts in both languages from message, errors and errorsFront", () => {
    const code = (body: Record<string, unknown>) => rejectionCopy(refusalText({ message: "Error in orders", body })).code
    expect(code({ errors: ["customerPhone is not valid"] })).toBe("PHONE_INVALID")
    expect(code({ errorsFront: ["Nomor HP Siti tidak valid"] })).toBe("PHONE_INVALID")
    expect(code({ errors: ["PICKUP_PIC_PHONE is invalid"] })).toBe("ORDER_REJECTED")
    expect(code({ errors: ["COD value is less than Rp1,000 or empty"] })).toBe("COD_BELOW_MIN")
    expect(code({ errorsFront: ["Nilai COD kurang dari Rp1,000"] })).toBe("COD_BELOW_MIN")
    expect(code({ errors: ["Anteraja COD value is more than Rp2.000.000"] })).toBe("COD_ABOVE_MAX")
    expect(code({ errors: ["orders[Siti] weight max is 50"] })).toBe("WEIGHT_LIMIT")
    expect(code({})).toBe("ORDER_REJECTED")
    expect(isPickupTimeRefusal("Waktu Penjemputan harus minimal 90 menit dari sekarang")).toBe(true)
    expect(isPickupTimeRefusal("Pickup address not found")).toBe(false)
    expect(isPickupTimeRefusal("Ekspedisi Anteraja tidak mendukung penjemputan pada hari Minggu")).toBe(false)
  })
})

describe("issuing with a low balance", () => {
  it("Non-COD waits for balance; COD is issued with a zero balance", async () => {
    const t = await checkoutGerai("sebabcod")
    mockSeller.balanceIdr = 0
    expect((await dispatch(t, await readyInv(t))).data).toMatchObject({ state: "provider_unpaid_hold", awb: null, cause: "balance" })
    expect((await dispatch(t, await readyInv(t, COD))).data).toMatchObject({ state: "issued", awb: expect.any(String), cause: null })
  })

  it("COD without a resi is an unknown result, never a balance hold, and leaves nothing in the balance lists", async () => {
    const t = await checkoutGerai("sebabcodbelum")
    const slug = await readyInv(t, COD)
    mockFaults.order = "cod_no_resi"
    expect(await dispatch(t, slug)).toMatchObject({ status: 503, error: { code: "RECONCILIATION_PENDING" } })
    expect(await detail(t.cookie, slug)).toMatchObject({ shipment: { dispatch_state: "reconciliation_needed" }, cause: "unknown", preflight: { balance_sufficient: null } })
    const held = ((await (await appGet("/shipments?tab=menunggu-saldo", t.cookie)).json()) as { data: { items: unknown[] } }).data.items
    expect(held).toEqual([])
    const f = ((await (await appGet("/finance", t.cookie)).json()) as { data: { summary: Record<string, unknown> } }).data.summary
    expect(f.unpaidHold).toEqual({ count: 0, amount: 0 })
    expect(await sql(t, (q) => q.exec("SELECT kind FROM notifications WHERE kind = 'provider_unpaid_hold'").toArray())).toEqual([])
    // The resi arrives later: a read-back issues it, no payment, no second order.
    Object.assign([...mockCreated.values()][0]!, { isPaid: true, cnote_no: "JT9999000555" })
    expect(await t.vault.reconcileDispatch(t.tenantId, slug)).toMatchObject({ ok: true, value: { state: "issued", awb: "JT9999000555" } })
    expect(mockSeller.createCalls).toBe(1)
    expect(mockSeller.payUnpaidCalls).toBe(0)
  })

  it("a COD order on record is read back by its number, so it is never taken for lost and sent a second time", async () => {
    const t = await checkoutGerai("sebabnomor")
    const slug = await readyInv(t, COD)
    mockFaults.order = "cod_no_resi"
    await dispatch(t, slug)
    const order = [...mockCreated.values()][0]!
    // Two days on, past the life of the key, and the search by receiver name does not find it.
    await sql(t, (q) => {
      q.exec("UPDATE shipments SET mengantar_order_code = ? WHERE slug = ?", order.ORDER_ID, slug)
      q.exec("UPDATE dispatch_journal SET created_at = created_at - 172800000 WHERE slug = ?", slug)
    })
    order.customerName = "Nama Lain"
    expect(await t.vault.reconcileDispatch(t.tenantId, slug)).toMatchObject({ ok: false, error: { code: "RECONCILIATION_PENDING" } })
    expect((await detail(t.cookie, slug)).shipment.dispatch_state).toBe("reconciliation_needed")
  })

  it("a courier refusal with enough balance blames the courier, on every surface", async () => {
    const t = await checkoutGerai("sebabkurir")
    mockFaults.currentBalance = 1_000_000
    const slug = await readyInv(t)
    mockFaults.order = "courier_refused"
    const r = await dispatch(t, slug)
    expect(r).toMatchObject({ status: 422, error: { code: "PROVIDER_REJECTED" } })
    expect(r.error!.message).not.toMatch(/saldo/i)
    expect(await detail(t.cookie, slug)).toMatchObject({ cause: "courier", cause_message: "Kurir menolak kiriman ini. Batalkan INV ini, lalu buat kiriman baru dengan kurir lain." })
    expect(await (await post("/print", t.cookie, { slugs: [slug] })).json()).toMatchObject({ error: { code: "NO_AWB", message: expect.stringMatching(/^Kurir menolak kiriman ini/) } })
    const batch = ((await (await post("/pickup/open", t.cookie, { courier: "JT" })).json()) as { data: { batch: { id: string } } }).data.batch.id
    expect(await (await post(`/pickup/${batch}/scan`, t.cookie, { code: slug })).json()).toMatchObject({ data: { scan: { result: "blocked", code: "NO_AWB", message: "Kurir menolak kiriman ini. Batalkan INV ini, lalu buat kiriman baru dengan kurir lain. Jangan serahkan ke kurir." } } })
  })
})

describe("refusals that are not about this parcel", () => {
  it("a rejected key is named on the pickup lookup and on the order itself, and starts one key read-back", async () => {
    const t = await checkoutGerai("sebabkey")
    const first = await readyInv(t)
    mockFaults.publicKeyRejected = true
    const reads = mockSeller.keyReadCalls
    // No address registered yet: the first keyed call is refused before any order.
    expect(await dispatch(t, first)).toMatchObject({ status: 409, error: { code: "KEY_REJECTED", message: expect.stringContaining("bukan karena saldo") } })
    expect((await detail(t.cookie, first)).shipment.dispatch_state).toBe("draft")
    await expect.poll(() => mockSeller.keyReadCalls).toBe(reads + 1)
    delete mockFaults.publicKeyRejected
    expect((await dispatch(t, first)).data?.state).toBe("issued")
    // With the address and slot cached, the order is the first call that meets the refusal.
    const second = await readyInv(t)
    mockFaults.orderRefusal = { status: 403, body: { success: false, message: "Not allowed" } }
    expect(await dispatch(t, second)).toMatchObject({ status: 409, error: { code: "KEY_REJECTED" } })
    expect(await detail(t.cookie, second)).toMatchObject({ cause: "access", cause_message: expect.stringContaining("Pengaturan › Mengantar") })
    // At most once per 6 h.
    expect(mockSeller.keyReadCalls).toBe(reads + 1)
    expect((await dispatch(t, second)).data?.state).toBe("issued")
  })

  it("an IP block sends the operator to the admin and never spends the key read-back", async () => {
    const t = await checkoutGerai("sebabip")
    const slug = await readyInv(t)
    const reads = mockSeller.keyReadCalls
    mockFaults.publicIpNotAllowed = true
    expect(await dispatch(t, slug)).toMatchObject({ status: 409, error: { code: "ACCESS_BLOCKED", message: "Akses sistem ke Mengantar sedang diblokir, bukan karena saldo. Hubungi admin GeraiExpress." } })
    expect(mockSeller.keyReadCalls).toBe(reads)
    // The same on the order itself, once the address and the slot are cached.
    delete mockFaults.publicIpNotAllowed
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
    const next = await readyInv(t)
    mockFaults.orderRefusal = { status: 403, body: { success: false, code: "IP_NOT_ALLOWED", message: "IP not allowed" } }
    expect(await dispatch(t, next)).toMatchObject({ status: 409, error: { code: "ACCESS_BLOCKED" } })
    expect((await detail(t.cookie, next)).cause).toBe("access")
    expect(mockSeller.keyReadCalls).toBe(reads)
  })

  it("429 and an uncoded 409 say wait; a create still running under this key is read back, not re-sent", { timeout: 30_000 }, async () => {
    const t = await checkoutGerai("sebabsibuk")
    const slug = await readyInv(t)
    mockFaults.order = "rate_limited"
    expect(await dispatch(t, slug)).toMatchObject({ status: 409, error: { code: "PROVIDER_BUSY" } })
    mockFaults.orderRefusal = { status: 409, body: { success: false, message: "Sedang ada proses pembuatan order JT Premium yang berjalan" } }
    expect(await dispatch(t, slug)).toMatchObject({ status: 409, error: { code: "PROVIDER_BUSY" } })
    expect((await detail(t.cookie, slug)).cause).toBe("busy")
    mockFaults.orderRefusal = { status: 409, body: { success: false, code: "IDEMPOTENCY_REQUEST_IN_PROGRESS", message: "in progress" } }
    mockFaults.readBack = "timeout"
    expect(await dispatch(t, slug)).toMatchObject({ status: 503, error: { code: "RECONCILIATION_PENDING" } })
    expect((await detail(t.cookie, slug)).cause).toBe("unknown")
  })

  it("a read-back and a cancel name why there is no key: none stored, or one being replaced", async () => {
    const t = await checkoutGerai("sebabtanpakunci")
    const held = await readyInv(t)
    mockSeller.balanceIdr = 0
    expect((await dispatch(t, held)).data?.state).toBe("provider_unpaid_hold")
    const unsure = await readyInv(t)
    await sql(t, (q) => void q.exec("UPDATE shipments SET dispatch_state = 'reconciliation_needed' WHERE slug = ?", unsure))
    const both = async () => {
      const error = async (path: string, b: unknown) => ((await (await post(path, t.cookie, b)).json()) as { error?: { code: string; message: string } }).error
      return [await error(`/shipments/${unsure}/reconcile`, {}), await error(`/shipments/${held}/cancel`, { reason: "batal" })]
    }
    await sql(t, (q) => void q.exec("UPDATE mengantar_connections SET rotation_state = 'in_flight'"))
    const rotating = { code: "KEY_ROTATING", message: "Kunci Mengantar sedang diganti. Coba lagi sebentar lagi." }
    expect(await both()).toMatchObject([rotating, rotating])
    await sql(t, (q) => void q.exec("UPDATE mengantar_connections SET rotation_state = 'idle', encrypted_api_key = NULL"))
    const none = { code: "NO_KEY", message: "Gerai belum terhubung ke Mengantar." }
    expect(await both()).toMatchObject([none, none])
    expect(await sql(t, (q) => q.exec<{ s: string }>("SELECT dispatch_state AS s FROM shipments ORDER BY dispatch_state").toArray().map((r) => r.s))).toEqual(["provider_unpaid_hold", "reconciliation_needed"])
  })

  it("a refused pickup slot is forgotten, so the next issue books a new one", async () => {
    const t = await checkoutGerai("sebabslot")
    await dispatch(t, await readyInv(t))
    const slots = () => sql(t, (q) => q.exec<{ id: string }>("SELECT time_id AS id FROM pickup_time_slots").toArray().map((x) => x.id))
    const before = await slots()
    expect(before).toHaveLength(1)
    const slug = await readyInv(t)
    mockFaults.orderRefusal = { status: 400, body: { success: false, message: "Waktu Penjemputan harus minimal 90 menit dari sekarang" } }
    expect(await dispatch(t, slug)).toMatchObject({ status: 422, error: { message: expect.stringContaining("jadwal jemput ditolak") } })
    expect((await detail(t.cookie, slug)).cause).toBe("pickup")
    expect(await slots()).toEqual([])
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
  })

  it("pay-unpaid: a payment that failed for another reason says it is not the balance", async () => {
    const t = await checkoutGerai("sebabgagalbayar")
    mockSeller.balanceIdr = 0
    const slug = await readyInv(t)
    await dispatch(t, slug)
    mockFaults.payUnpaid = "failed_before_pay"
    expect(await (await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).json()).toMatchObject({ error: { code: "PAY_UNPAID_FAILED", message: expect.stringContaining("bukan karena saldo kurang") } })
  })

  it("pay-unpaid: a 403 NOT_ALLOWED is an access problem, not a low balance", async () => {
    const t = await checkoutGerai("sebabbayar")
    mockSeller.balanceIdr = 0
    const slug = await readyInv(t)
    await dispatch(t, slug)
    mockFaults.payUnpaid = "not_allowed"
    const r = await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ error: { code: "KEY_REJECTED" } })
    expect((await detail(t.cookie, slug)).cause).toBe("balance")
    mockSeller.balanceIdr = 100_000
    expect(await (await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).json()).toMatchObject({ data: { state: "issued", cause: null } })
  })
})

describe("the balance, read on demand", () => {
  it("an enough balance costs no call; an old low one is read again; the return reserve does not count", async () => {
    const t = await checkoutGerai("saldobaca")
    const slug = await readyInv(t)
    await known(t, 50_000, 3_600_000)
    // A parcel in return lowers Saldo Aman only: Mengantar compares its own balance with the debit.
    const back = await readyInv(t)
    await dispatch(t, back)
    await sql(t, (q) => void q.exec("UPDATE shipments SET status = 'rts_in_transit', publish_shipping_idr = 900000 WHERE slug = ?", back))
    const calls = mockSeller.invoiceCalls
    expect((await detail(t.cookie, slug)).preflight).toMatchObject({ balance_sufficient: true, synced_balance_idr: 50_000 })
    expect(mockSeller.invoiceCalls).toBe(calls)
    // Low an hour ago, topped up since: the page never repeats the old value.
    await known(t, 1_000, 3_600_000)
    mockFaults.currentBalance = 75_000
    const p = (await detail(t.cookie, slug)).preflight
    expect(p).toMatchObject({ balance_sufficient: true, synced_balance_idr: 75_000 })
    expect(Date.now() - (p.balance_at as number)).toBeLessThan(60_000)
    expect(mockSeller.invoiceCalls).toBe(calls + 1)
    // The finance sync keeps its own mark: an on-demand read is not a sync.
    expect(await sql(t, (q) => q.exec<{ t: number }>("SELECT last_invoice_synced_at AS t FROM mengantar_connections").one().t)).toBeLessThan(Date.now() - 3_000_000)
  })

  it("a hold is never answered with 'enough' from a balance read before it, however young or old", async () => {
    const t = await checkoutGerai("saldobasi")
    const slug = await readyInv(t)
    mockSeller.balanceIdr = 0
    mockFaults.currentBalance = 500
    // Read seconds ago, before another parcel took the balance.
    await known(t, 50_000, 2_000)
    await dispatch(t, slug)
    expect((await detail(t.cookie, slug)).preflight).toMatchObject({ balance_sufficient: false, synced_balance_idr: 500 })
    // An old covering balance is read again; when that fails, nothing is claimed.
    await known(t, 50_000, 3_600_000)
    mockFaults.invoices = "timeout"
    expect((await detail(t.cookie, slug)).preflight).toMatchObject({ balance_sufficient: null, balance_note: expect.any(String) })
    // The same after a refused payment.
    await known(t, 50_000, 2_000)
    expect((await post(`/shipments/${slug}/pay-unpaid`, t.cookie, {})).status).toBe(402)
    expect((await detail(t.cookie, slug)).preflight).toMatchObject({ balance_sufficient: false, synced_balance_idr: 500 })
  })

  it("a finance sync that began before an on-demand read does not put its older balance back", async () => {
    const t = await checkoutGerai("saldobalap")
    await sql(t, (q, s) => {
      q.exec("UPDATE mengantar_connections SET synced_balance_idr = 90000")
      s.storage.kv.put("balance_read_at", Date.now() + 5_000)
    })
    mockFaults.currentBalance = 1_000
    expect(await t.vault.financeSync(t.tenantId, "cron")).toMatchObject({ ok: true, value: { error: null, balance: 90_000 } })
    expect(await sql(t, (q) => q.exec<{ b: number }>("SELECT synced_balance_idr AS b FROM mengantar_connections").one().b)).toBe(90_000)
  })

  it("the steps on the way to a resi never wait for a balance read", async () => {
    const t = await checkoutGerai("saldolaju")
    const slug = await readyInv(t)
    await known(t, 1_000, 3_600_000)
    const calls = mockSeller.invoiceCalls
    expect((await post(`/shipments/${slug}/parties`, t.cookie, { senderId: t.sender, recipientId: t.recipient, content: "Pakaian", prohibitedAck: true })).status).toBe(200)
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
    expect(mockSeller.invoiceCalls).toBe(calls)
  })

  it("a fresh low balance is reused, and simultaneous readers share one call", async () => {
    const t = await checkoutGerai("saldosama")
    const slug = await readyInv(t)
    await known(t, 1_000, 3_600_000)
    mockFaults.currentBalance = 2_000
    const calls = mockSeller.invoiceCalls
    const seen = await Promise.all([1, 2, 3].map(() => detail(t.cookie, slug)))
    expect(seen.map((x) => x.preflight.balance_sufficient)).toEqual([false, false, false])
    await detail(t.cookie, slug)
    expect(mockSeller.invoiceCalls).toBe(calls + 1)
  })

  it("a read that fails claims nothing, is not repeated at once, and issuing goes on", async () => {
    const t = await checkoutGerai("saldogagal")
    const slug = await readyInv(t)
    await known(t, 1_000, 3_600_000)
    mockFaults.invoices = "timeout"
    const calls = mockSeller.invoiceCalls
    expect((await detail(t.cookie, slug)).preflight).toMatchObject({ balance_sufficient: null, synced_balance_idr: 1_000, balance_note: "Saldo belum bisa dibaca dari Mengantar. Coba lagi sebentar lagi." })
    await detail(t.cookie, slug)
    expect(mockSeller.invoiceCalls).toBe(calls + 1)
    expect((await dispatch(t, slug)).data?.state).toBe("issued")
  })

  it("Cek Saldo is the owner's: it names a missing permission and a Kasir is refused", async () => {
    const t = await checkoutGerai("saldocek")
    mockFaults.invoices = "forbidden"
    expect(await (await post("/balance/refresh", t.cookie, {})).json()).toMatchObject({ ok: true, data: { synced_balance_idr: null, balance_note: "Saldo belum bisa dibaca: periksa izin Check balance pada API key di Mengantar." } })
    expect((await post("/balance/refresh", await cashier(t, "kasir.cek@contoh.test"), {})).status).toBe(403)
  })

  it("a hold compares the whole held batch; a Kasir gets the cause and the yes/no, never a figure or a time", async () => {
    const t = await checkoutGerai("saldokasir")
    mockSeller.balanceIdr = 0
    mockFaults.currentBalance = 500
    const slug = await readyInv(t)
    await dispatch(t, slug)
    const owner = await detail(t.cookie, slug)
    expect(owner).toMatchObject({ cause: "balance", preflight: { balance_sufficient: false, synced_balance_idr: 500, estimated_debit_idr: expect.any(Number), balance_at: expect.any(Number) } })
    const k = await cashier(t, "kasir.saldo@contoh.test")
    const seen = await detail(k, slug)
    expect(ownerOnlyKeysIn(seen)).toEqual([])
    expect(seen.preflight).toEqual({ balance_sufficient: false })
    expect(seen).toMatchObject({ cause: "balance", cause_message: owner.cause_message })
    expect(seen.cause_message).not.toMatch(/\d/)
    const quote = async (cookie: string, body: Record<string, unknown>) => ((await (await post("/quotes", cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none", ...body })).json()) as { data: { cards: Array<{ available: boolean; balanceSufficient: boolean | null }>; balance: unknown } }).data
    const q = await quote(k, {})
    expect(ownerOnlyKeysIn(q)).toEqual([])
    expect(q.cards.filter((c) => c.available).every((c) => c.balanceSufficient === false)).toBe(true)
    expect(q.balance).toEqual({})
    expect((await quote(t.cookie, {})).balance).toMatchObject({ synced_balance_idr: 500 })
    expect((await quote(k, COD)).cards.every((c) => c.balanceSufficient === null)).toBe(true)
  })
})
