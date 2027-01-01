import { describe, expect, it } from "vitest"
import { applyText, discountBadge, gapText, groupRows, inFilter, keyOf, leftOutText, recheckAllText, recheckText, requestRows, requestText, searchRows, splitServed, stillAskable, syncText, type ReqRow } from "./discount"

const row = (o: Partial<ReqRow> = {}): ReqRow => ({
  tenant_id: "a", tenant_name: "Gerai Contoh A", slug: "contoh-a", seller_id: "S-1", service_code: "JNE", service_class: "regular", display_name: "JNE Reguler", courier_code: "JNE",
  assigned_bps: 2500, observed_bps: 2000, verification_state: "selisih", cause: "lebih_rendah", observed_at: 1, requested_at: 1, request_sent_at: null, ...o,
})

describe("discount badge", () => {
  it("names the cause and is red only after the time Mengantar has to apply it", () => {
    expect(discountBadge(row())).toEqual({ label: "Lebih rendah 5 poin", tone: "danger" })
    expect(discountBadge(row({ verification_state: "belum_diterapkan" })).tone).toBe("warn")
    expect(discountBadge(row({ cause: "lebih_tinggi", observed_bps: 3050 })).label).toBe("Lebih tinggi 5,5 poin")
    expect(discountBadge(row({ cause: "belum_terbaca", observed_bps: null }))).toEqual({ label: "Belum pernah terbaca", tone: "danger" })
    expect(discountBadge(row({ cause: "promo_ekstra" }))).toEqual({ label: "Termasuk promo ekstra", tone: "muted" })
    expect(discountBadge({ ...row(), cause: null })).toEqual({ label: "Sesuai", tone: "safe" })
  })
})

describe("request to Mengantar", () => {
  const lower = row()
  const higher = row({ service_code: "JT", display_name: "J&T Express", cause: "lebih_tinggi", observed_bps: 3000 })
  const unread = row({ service_code: "lion", cause: "belum_terbaca", observed_bps: null })
  const offline = row({ tenant_id: "b", cause: "belum_terhubung" })
  const sent = row({ tenant_id: "c", tenant_name: "Gerai Contoh C", seller_id: null, request_sent_at: 5 })
  const all = [lower, higher, unread, offline, sent]

  it("holds the lower rows; a higher one only when picked; unread, unconnected and sent ones never", () => {
    expect(requestRows(all, new Set(), false)).toEqual([lower])
    expect(requestRows(all, new Set([keyOf(higher)]), false)).toEqual([higher])
    expect(requestRows(all, new Set(all.map(keyOf)), false)).toEqual([lower, higher])
    expect(requestRows(all, new Set(), true)).toEqual([sent])
    expect(leftOutText(all)).toBe("2 baris tidak disertakan: 1 belum terbaca, 1 belum terhubung")
    expect(leftOutText([lower])).toBeNull()
  })
  it("holds only rows of the search", () => {
    expect(searchRows(all, "  ")).toBe(all)
    expect(searchRows(all, " contoh c ")).toEqual([sent])
    expect(searchRows(all, "J&T")).toEqual([higher])
    expect(requestRows(searchRows([lower, row({ tenant_id: "d", tenant_name: "Gerai Contoh D", slug: "contoh-d" })], "contoh-a"), new Set(), false)).toEqual([lower])
  })
  it("a kept request comes back with the rows that are still open, never with others", () => {
    const ids = [lower, higher, sent].map(keyOf).join(",")
    expect(stillAskable(all, ids, false)).toEqual(new Set([keyOf(lower), keyOf(higher)]))
    expect(stillAskable(all, ids, true)).toEqual(new Set([keyOf(sent)]))
    // Verified, not readable any more or marked by someone else in the meantime: nothing is left to pick.
    for (const now of [[], [{ ...lower, cause: "belum_terbaca" as const }], [{ ...lower, request_sent_at: 9 }]]) expect(stillAskable(now, keyOf(lower), false).size).toBe(0)
    expect(stillAskable(all, "", false).size).toBe(0)
  })
  it("reads as one message per seller", () => {
    expect(requestText([lower, sent, higher])).toBe(
      "Mohon sesuaikan diskon seller berikut (partner GeraiExpress)\n\nSeller ID S-1 · Gerai Contoh A\nJNE Reguler: terbaca 20%, mohon menjadi 25%\nJ&T Express: terbaca 30%, mohon menjadi 25%\n\nSeller ID belum tercatat · Gerai Contoh C\nJNE Reguler: terbaca 20%, mohon menjadi 25%",
    )
  })
  it("groups, filters and says what differs", () => {
    expect(groupRows(all, "layanan").map((g) => [g.key, g.rows.length])).toEqual([["JNE", 3], ["JT", 1], ["lion", 1]])
    expect(gapText([lower, sent])).toBe("diminta 25%, terbaca 20%")
    expect(gapText([lower, higher, unread])).toBe("diminta 25%, terbaca 20%–30%, 1 belum terbaca")
    expect(gapText([unread])).toBe("diminta 25%, belum terbaca")
    expect(all.filter((r) => inFilter(r, "semua"))).toHaveLength(5)
    expect(all.filter((r) => inFilter(r, "terkirim"))).toEqual([sent])
    expect(inFilter(row({ cause: "promo_ekstra" }), "semua")).toBe(false)
    expect(inFilter(row({ cause: "promo_ekstra" }), "lainnya")).toBe(true)
  })
})

describe("services Mengantar does not serve at the pickup point (DEC-396)", () => {
  it("are no rows and no warning, only names", () => {
    const items = [{ display_name: "JNE Reguler", is_offered: 1 }, { display_name: "J&T ECO", is_offered: 0 }, { display_name: "Lion Parcel", is_offered: null }]
    expect(splitServed(items)).toEqual({ served: [items[0], items[2]], gone: ["J&T ECO"] })
    expect(recheckText({ tenants: 1, observed: 13, unread: [{ reason: "Tidak dilayani di titik jemput" }] })).toEqual({ text: "13 layanan terbaca dari Mengantar.", warn: false })
  })
})

describe("recheck answers", () => {
  it("give the real numbers and the reason", () => {
    expect(recheckText({ tenants: 1, observed: 3, unread: [] })).toEqual({ text: "3 layanan terbaca dari Mengantar.", warn: false })
    expect(recheckText({ tenants: 1, observed: 0, unread: [{ reason: "Kunci belum ada" }, { reason: "Kunci belum ada" }] })).toEqual({ text: "2 layanan belum terbaca: Kunci belum ada.", warn: true })
    expect(recheckText({ tenants: 0, observed: 0, unread: [] })).toEqual({ text: "Pemeriksaan diskon belum selesai. Coba lagi sebentar lagi.", warn: true })
    expect(recheckAllText({ tenants: 20, observed: 9, remaining: 7 })).toBe("20 gerai diperiksa, 7 lainnya dilanjutkan otomatis tiap 5 menit.")
    expect(syncText({ synced: 3, unchanged: 9, skipped: 2 })).toBe("3 layanan disamakan, 9 tetap, 2 dilewati.")
    expect(applyText({ updated: 4, unchanged: 10 })).toBe("4 layanan diubah, 10 tetap.")
    expect(recheckAllText({ tenants: 2, observed: 9, remaining: 0 })).toBe("2 gerai diperiksa, 9 layanan terbaca dari Mengantar.")
  })
})
