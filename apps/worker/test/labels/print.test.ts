// TASK-306 printing through the API: label only with an AWB, exact-size PDF, print_count + reprint reason (audited),
// bulk ≤ 50, 58 mm bytes/text, masking resolved from the immutable snapshot.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { hostCache } from "../../src/host/lookup"
import { mockSeller, resetMock } from "../../src/mengantar/mock"
import { recordProviderObservation } from "../../src/do/gerai-vault/status"
import { APP, appGet, appPost } from "../webhooks/helpers"
import { checkoutGerai, DEST, post, readyInv } from "../dispatch/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

/** The PDF with its drawing unpacked, so its words can be read. */
async function pdfWords(r: Response): Promise<string> {
  const raw = new Uint8Array(await r.arrayBuffer())
  const text = new TextDecoder("latin1").decode(raw)
  const drawings = [...text.matchAll(/\/FlateDecode \/Length (\d+) >>\nstream\n/g)].map((m) => {
    const from = m.index + m[0].length
    return new Response(new Blob([raw.slice(from, from + Number(m[1]))]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer()
  })
  return text + (await Promise.all(drawings)).map((b) => new TextDecoder("latin1").decode(b)).join("\n")
}

const print = (cookie: string, b: unknown) => exports.default.fetch(`${APP}/api/app/print`, { method: "POST", headers: { "content-type": "application/json", origin: APP, cookie }, body: JSON.stringify(b) })

async function issued(t: Awaited<ReturnType<typeof checkoutGerai>>) {
  const slug = await readyInv(t)
  await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 20000 }, `key-${slug}-pay`)
  expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
  return slug
}

describe("print API", () => {
  it("exact 100×150 mm PDF; first print recorded; reprint needs a reason and is audited", async () => {
    const t = await checkoutGerai("cetaksatu")
    const slug = await issued(t)
    const r = await print(t.cookie, { slugs: [slug], format: "label_10x15_with_stub" })
    expect(r.status).toBe(200)
    expect(r.headers.get("content-type")).toBe("application/pdf")
    const pdf = await pdfWords(r)
    expect(pdf).toMatch(/\/MediaBox \[0 0 283\.465 425\.197\]/)
    expect(pdf).toContain("LUNAS \\267 TUNAI")
    const again = await print(t.cookie, { slugs: [slug], format: "label_10x15_with_stub" })
    expect(again.status).toBe(422)
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe("REPRINT_REASON_REQUIRED")
    expect((await print(t.cookie, { slugs: [slug], format: "label_10x10", reason: "label sobek" })).status).toBe(200)
    const s = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ print_count: number; first_printed_at: number }>("SELECT print_count, first_printed_at FROM shipments WHERE slug = ?", slug).one())
    expect(s.print_count).toBe(2)
    expect(s.first_printed_at).toBeGreaterThan(0)
    const audit = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ metadata_json: string }>("SELECT metadata_json FROM audit_logs WHERE action = 'label.reprint'").toArray())
    expect(JSON.parse(audit[0]!.metadata_json)).toMatchObject({ slug, reason: "label sobek" })
    // Preview never records (both PDF and vector SVG preview).
    expect((await print(t.cookie, { slugs: [slug], format: "label_10x10", preview: true })).status).toBe(200)
    const svgRes = await print(t.cookie, { slugs: [slug], format: "label_10x15_with_stub", preview: true, as: "svg" })
    expect(svgRes.status).toBe(200)
    expect(svgRes.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8")
    expect(await svgRes.text()).toContain('viewBox="0 0 100 150"')
    expect((await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ print_count: number }>("SELECT print_count FROM shipments WHERE slug = ?", slug).one())).print_count).toBe(2)
  })

  it("proof only: paid INV gets the stub or receipt without a parcel label, a reason or a print count; each print is audited", async () => {
    const t = await checkoutGerai("cetakbukti")
    const slug = await readyInv(t, { lengthCm: 30, widthCm: 20, heightCm: 15 })
    // `Bayar nanti`: issued and printed unpaid, no proof yet.
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    expect((await print(t.cookie, { slugs: [slug], format: "label_10x10" })).status).toBe(200)
    const early = await print(t.cookie, { slugs: [slug], part: "proof" })
    expect(early.status).toBe(409)
    expect(((await early.json()) as { error: { code: string } }).error.code).toBe("PROOF_NOT_PAID")

    await post(`/shipments/${slug}/payment`, t.cookie, { method: "tunai", cashReceivedIdr: 100000 }, `key-${slug}-late`)
    const row = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<Record<string, SqlStorageValue>>("SELECT print_count, first_printed_at, updated_at, awb_number, effective_gerai_cost_idr FROM shipments JOIN quote_snapshots q ON q.id = quote_snapshot_id WHERE slug = ?", slug).one())
    const before = await row()
    const r = await print(t.cookie, { slugs: [slug], part: "proof" })
    expect(r.status).toBe(200)
    const pdf = await pdfWords(r)
    expect(pdf).toMatch(/\/MediaBox \[0 0 283\.465 141\.732\]/)
    expect(pdf).toContain("LUNAS \\267 TUNAI")
    expect(pdf).toContain("Volume 30\\32720\\32715 / 6000 = 1,5 kg")
    expect(pdf).not.toContain("DESTINASI")
    const roll = await print(t.cookie, { slugs: [slug], part: "proof", format: "roll_58mm", as: "text" })
    const lines = ((await roll.json()) as { data: { lines: string[][] } }).data.lines[0]!
    expect(lines.join("\n")).toContain("STRUK BUKTI TERIMA KIRIMAN")
    expect(lines.join("\n")).not.toMatch(/BARCODE|PENERIMA:/)
    // Seller cost never reaches the paper, and the shipment row (print count, times) stays as it was.
    expect(lines.join("\n") + pdf).not.toContain(Number(before.effective_gerai_cost_idr).toLocaleString("id-ID"))
    expect(await row()).toEqual(before)
    expect(await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec("SELECT 1 FROM audit_logs WHERE action = 'label.reprint'").toArray())).toHaveLength(0)
    // One audit row per proof print, actor and INV only; the refused unpaid try, previews and the demo gerai leave none.
    const actor = (await env.DB.prepare("SELECT user_id FROM tenant_members WHERE tenant_id = ?").bind(t.tenantId).first<{ user_id: string }>())!.user_id
    const proofs = () => runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<Record<string, SqlStorageValue>>("SELECT actor_type, actor_id, metadata_json FROM audit_logs WHERE action = 'label.proof_reprint'").toArray())
    const printed = { actor_type: "user", actor_id: actor, metadata_json: JSON.stringify({ slug }) }
    expect(await proofs()).toEqual([printed, printed])
    expect((await print(t.cookie, { slugs: [slug], part: "proof", preview: true })).status).toBe(200)
    await env.DB.prepare("UPDATE tenants SET slug = 'demo' WHERE id = ?").bind(t.tenantId).run()
    expect((await print(t.cookie, { slugs: [slug], part: "proof" })).status).toBe(200)
    expect(await proofs()).toHaveLength(2)
  })

  it("PRICE-03: `Tagih` is the weight the resi was ordered with, from the real frozen quote", async () => {
    const t = await checkoutGerai("cetakberat")
    const slug = await readyInv(t, { weightGram: 1200, lengthCm: 30, widthCm: 20, heightCm: 15 })
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    const roll = await print(t.cookie, { slugs: [slug], format: "roll_58mm", as: "text" })
    const text = ((await roll.json()) as { data: { lines: string[][] } }).data.lines[0]!.join("\n")
    expect(text).toContain("Berat : 1.200 g (Tagih: 2.000 g)")
    expect(text).toContain("Tagih    : 2 kg")
    expect(text).not.toContain("1,5 kg)")
    const pdf = await pdfWords(await print(t.cookie, { slugs: [slug], format: "label_10x15_with_stub", preview: true }))
    expect(pdf).toContain("Berat: 2 kg")
  })

  it("the label prints the saved landmark and postcode; a reprinted receipt keeps the issue date", async () => {
    const t = await checkoutGerai("cetakalamat")
    const res = await post("/contacts/recipients", t.cookie, { name: "Rina Kartika", phone: "085712348822", street: "Jl. Dago Asri No. 14", note: "pagar hijau", areaId: DEST, areaLabel: "Dago, Coblong, Kota Bandung, Jawa Barat", postalCode: "40135" })
    const recipient = ((await res.json()) as { data: { item: { id: string } } }).data.item.id
    const slug = await readyInv({ ...t, recipient })
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(200)
    // Issued 14 Nov 2026 23.30 WIB, printed today; without a sorting code the black bar shows kecamatan and postcode.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => void st.storage.sql.exec("UPDATE shipments SET issued_at = ?, sorting_code = NULL WHERE slug = ?", Date.UTC(2026, 10, 14, 16, 30), slug))
    const text = async () => ((await (await print(t.cookie, { slugs: [slug], format: "roll_58mm", as: "text", preview: true })).json()) as { data: { lines: string[][] } }).data.lines[0]!.map((l) => l.trim())
    const lines = await text()
    expect(lines).toContain("COBLONG 40135")
    expect(lines).toContain("Jl. Dago Asri No. 14 - pagar")
    expect(lines).toContain("DAGO, COBLONG, KOTA BANDUNG,")
    expect(lines).toContain("JAWA BARAT 40135")
    expect(lines).toContain("Tanggal  : 14/11/2026 23:30 WIB")
    // An INV issued before both were stored prints as it did.
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => void st.storage.sql.exec("UPDATE shipments SET true_recipient_json = json_remove(true_recipient_json, '$.note', '$.postal') WHERE slug = ?", slug))
    const old = await text()
    expect(old).toContain("COBLONG")
    expect(old).toContain("Jl. Dago Asri No. 14")
  })

  it("no AWB → no label (draft and unpaid hold refused)", async () => {
    const t = await checkoutGerai("cetakdua")
    const draft = await readyInv(t)
    const d = await print(t.cookie, { slugs: [draft] })
    expect(d.status).toBe(409)
    expect(((await d.json()) as { error: { code: string } }).error.code).toBe("NO_AWB")
    mockSeller.balanceIdr = 0
    const hold = await readyInv(t)
    await post(`/shipments/${hold}/dispatch`, t.cookie, {})
    const h = await print(t.cookie, { slugs: [hold] })
    expect(((await h.json()) as { error: { message: string } }).error.message).toContain("Resi belum terbit karena saldo Mengantar gerai belum cukup.")
  })

  it("bulk: up to 50, merged pages, unprintable ones reported; list filters Belum/Sudah Cetak", async () => {
    const t = await checkoutGerai("cetakmassal")
    const a = await issued(t)
    const b = await issued(t)
    const draft = await readyInv(t)
    const list = ((await (await appGet("/print/list?status=belum", t.cookie)).json()) as { data: { items: Array<{ slug: string }> } }).data.items
    expect(list.map((x) => x.slug).sort()).toEqual([a, b].sort())
    const r = await print(t.cookie, { slugs: [a, b, draft], format: "label_10x10" })
    expect(r.headers.get("x-refused")).toBe("1")
    expect(JSON.parse(decodeURIComponent(r.headers.get("x-refused-detail")!))).toEqual([{ message: "Resi belum diterbitkan. Buka INV ini, lalu terbitkan resinya.", slugs: [draft] }])
    const pdf = await pdfWords(r)
    expect((pdf.match(/\/Type \/Page /g) ?? []).length).toBe(2)
    expect(((await (await appGet("/print/list?status=sudah", t.cookie)).json()) as { data: { items: unknown[] } }).data.items).toHaveLength(2)
    // 51 distinct valid slugs → refused before any work (bulk ≤ 50).
    const alphabet = "0123456789abcdefghjkmnpqrstvwxyz"
    const fiftyOne = Array.from({ length: 51 }, (_, i) => `aaaaa${alphabet[Math.floor(i / 32)]}${alphabet[i % 32]}`)
    expect(new Set(fiftyOne).size).toBe(51)
    const tooMany = await print(t.cookie, { slugs: fiftyOne })
    expect(tooMany.status).toBe(422)
    expect(((await tooMany.json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: "BULK_LIMIT", message: "Pilih 1 sampai 50 kiriman untuk dicetak." })
  })

  it("DESK-06: an INV the courier cancelled is not printable: single refused, bulk skips only it, the list leaves it out, its paid proof still prints", async () => {
    const t = await checkoutGerai("cetakdibatalkan")
    const good = await issued(t)
    const gone = await issued(t)
    await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => void recordProviderObservation(st.storage.sql, { slug: gone, eventKey: "batal-kurir", source: "poll", rawCategory: "CANCELED", mapped: "cancelled", eventAt: Date.now(), eventAtText: null }, Date.now()))
    const one = await print(t.cookie, { slugs: [gone], format: "label_10x10" })
    expect(one.status).toBe(409)
    expect(((await one.json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: "CANCELLED", message: "Kiriman sudah dibatalkan, resi tidak bisa dicetak." })
    const list = ((await (await appGet(`/print/list?status=semua&pilih=${gone}`, t.cookie)).json()) as { data: { items: Array<{ slug: string }>; total: number } }).data
    expect({ slugs: list.items.map((x) => x.slug), total: list.total }).toEqual({ slugs: [good], total: 1 })
    const bulk = await print(t.cookie, { slugs: [good, gone], format: "label_10x10" })
    expect(bulk.status).toBe(200)
    expect(JSON.parse(decodeURIComponent(bulk.headers.get("x-refused-detail")!))).toEqual([{ message: "Kiriman sudah dibatalkan, resi tidak bisa dicetak.", slugs: [gone] }])
    expect((new TextDecoder("latin1").decode(new Uint8Array(await bulk.arrayBuffer())).match(/\/Type \/Page /g) ?? []).length).toBe(1)
    expect((await print(t.cookie, { slugs: [gone], part: "proof" })).status).toBe(200)
    // Received at Meja Retur the INV shows the return's status, yet it stays unprintable and is never cancelled here:
    // the page reads both facts, `provider_status` and `custody_stage`, to offer neither.
    expect((await post("/returns/intake", t.cookie, { code: gone, condition: "baik" })).status).toBe(200)
    const d = ((await (await appGet(`/shipments/${gone}`, t.cookie)).json()) as { data: { shipment: Record<string, unknown> } }).data.shipment
    expect(d).toMatchObject({ status: "rts_at_gerai", provider_status: "cancelled", custody_stage: "rts_at_gerai", dispatch_state: "issued" })
    expect((await print(t.cookie, { slugs: [gone], format: "label_10x10" })).status).toBe(409)
    expect((await post(`/shipments/${gone}/payment`, t.cookie, { op: "void_payment", reason: "uang dikembalikan" }, `void-${gone}`)).status).toBe(200)
    const cancel = await post(`/shipments/${gone}/cancel`, t.cookie, { reason: "dibatalkan kurir" })
    expect({ status: cancel.status, code: ((await cancel.json()) as { error: { code: string } }).error.code }).toEqual({ status: 409, code: "CANNOT_CANCEL" })
  })

  it("list filters: courier, issue period, total, and INVs asked for by name outside the filters", async () => {
    const t = await checkoutGerai("cetakfilter")
    const a = await issued(t)
    const old = await issued(t)
    const { runInDurableObject } = await import("cloudflare:test")
    await runInDurableObject(t.vault, (_i, s) => s.storage.sql.exec("UPDATE shipments SET issued_at = ?, courier_code = 'JNE' WHERE slug = ?", Date.now() - 60 * 86_400_000, old))
    const get = async (qs: string) => {
      const d = ((await (await appGet(`/print/list?${qs}`, t.cookie)).json()) as { data: { items: Array<{ slug: string }>; total: number } }).data
      return { slugs: d.items.map((x) => x.slug), total: d.total }
    }
    expect(await get("status=belum")).toEqual({ slugs: [a, old], total: 2 })
    expect(await get("status=belum&courier=JNE")).toEqual({ slugs: [old], total: 1 })
    expect(await get("status=belum&periode=30d")).toEqual({ slugs: [a], total: 1 })
    expect(await get(`status=belum&periode=30d&pilih=${old},zzzzzzz`)).toEqual({ slugs: [old, a], total: 1 })
    expect((await appGet("/print/list?dari=2020-01-01&sampai=2026-01-01", t.cookie)).status).toBe(422)
  })

  it("58 mm: text lines are 32 columns and the masked Dropship receipt shows the reseller, not the outlet", async () => {
    const t = await checkoutGerai("cetakroll")
    await env.DB.prepare("UPDATE tenants SET masking_enabled = 1, masking_daily_quota = 20 WHERE id = ?").bind(t.tenantId).run()
    await appPost("/settings/masking", t.cookie, { offered: true, presetsEnabled: ["dropship_toko"], defaultPreset: "dropship_toko" })
    await appPost(`/contacts/senders/${t.sender}`, t.cookie, { senderKind: "reseller_dropship", brandName: "TOKO HIJAB NISA", brandPhone: "081299990000", phone: "081234567890" })
    await appPost(`/contacts/senders/${t.sender}/verify-wa`, t.cookie, {})
    const slug = await readyInv(t)
    await appPost(`/shipments/${slug}/parties`, t.cookie, { maskPreset: "dropship_toko" })
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    const r = await print(t.cookie, { slugs: [slug], format: "roll_58mm", as: "text", preview: true })
    const lines = ((await r.json()) as { data: { lines: string[][] } }).data.lines[0]!
    for (const l of lines) expect(l.length).toBe(32)
    const all = lines.join("\n")
    expect(all).toContain("TOKO HIJAB NISA")
    // The outlet's name and WhatsApp never print on a Dropship parcel (the tracking host is allowed, visual 04 §4:
    // the /lacak page itself shows only the reseller brand).
    const outlet = await runInDurableObject(t.vault, (_i: GeraiVaultDO, st) => st.storage.sql.exec<{ name: string; pic_phone: string }>("SELECT name, pic_phone FROM tenant_outlets WHERE is_default = 1").one())
    const withoutUrl = all.split("\n").filter((l) => !/geraimitra\.localhost|\/lacak\//.test(l)).join("\n")
    expect(withoutUrl.toUpperCase()).not.toContain(outlet.name.toUpperCase())
    expect(all).not.toContain(outlet.pic_phone)
    const bytes = await print(t.cookie, { slugs: [slug], format: "roll_58mm", preview: true })
    expect(bytes.headers.get("content-type")).toBe("application/octet-stream")
    expect([...new Uint8Array(await bytes.arrayBuffer()).slice(0, 2)]).toEqual([0x1b, 0x40])
  })
})
