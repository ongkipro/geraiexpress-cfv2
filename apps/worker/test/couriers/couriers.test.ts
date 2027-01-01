// TASK-206: courier catalog + per-outlet preferences + area search cache.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { placeName } from "@gx/domain/geo"
import { matchKecamatan } from "../../src/couriers/kecamatan"
import { byDistrict, searchAreas, searchDistricts } from "../../src/couriers/areas"
import { mergeCouriers, pickupOptions, type CatalogService } from "../../src/couriers/catalog"
import { hostCache } from "../../src/host/lookup"
import { resetMock } from "../../src/mengantar/mock"
import { appGet, appPost, seedConnected } from "../webhooks/helpers"

beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Row = { courierCode: string; name: string; enabled: boolean; pickupMode: string; pickupOptions: string[]; services: Array<{ serviceCode: string; serviceClass: string; cod: boolean }> }
const list = async (cookie: string) => ((await (await appGet("/settings/couriers", cookie)).json()) as { data: { items: Row[] } }).data.items

describe("catalog", () => {
  it("seeded from verified rules: Ninja inactive, Anteraja pickup-only, cargo Non-COD, live rounding tolerances", async () => {
    const rows = (await env.DB.prepare("SELECT service_code, courier_code, service_class, pickup_capability, cod_supported, is_active, rounding_tolerance_gram FROM courier_service_catalog").all<Record<string, unknown>>()).results
    const by = Object.fromEntries(rows.map((r) => [r.service_code as string, r]))
    expect(by.ninja).toMatchObject({ is_active: 0 })
    expect(by.anteraja).toMatchObject({ pickup_capability: "pickup_only" })
    for (const r of rows.filter((r) => r.service_class === "cargo")) expect(r.cod_supported).toBe(0)
    expect(by.lion).toMatchObject({ rounding_tolerance_gram: 300 })
    expect(by.Sap).toMatchObject({ rounding_tolerance_gram: 299 })
    expect(by.spx).toMatchObject({ rounding_tolerance_gram: 299 })
    expect(by.JNE).toMatchObject({ rounding_tolerance_gram: 300 })
  })

  it("pickup options follow the services' capabilities", () => {
    expect(pickupOptions(["pickup_only"])).toEqual(["scheduled_pickup"])
    expect(pickupOptions(["drop_off_only"])).toEqual(["drop_off_only"])
    expect(pickupOptions(["pickup_and_drop_off", "pickup_only"])).toEqual(["scheduled_pickup", "drop_off_only"])
  })

  it("a catalog change needs no code change: a new service row appears; a deactivated courier disappears", () => {
    const base: CatalogService = { service_code: "X", courier_code: "X", courier_name: "Kurir X", display_name: "X Reguler", service_class: "regular", pickup_capability: "drop_off_only", cod_supported: 1, is_active: 1, sort_order: 1, note: null }
    const rows = mergeCouriers([base, { ...base, service_code: "XCargo", display_name: "X Cargo", service_class: "cargo", cod_supported: 0 }], [{ courier_code: "X", enabled: 0, pickup_mode: "scheduled_pickup", updated_at: 1 }])
    expect(rows).toHaveLength(1)
    // An invalid stored mode (catalog changed to drop-off only) falls back to a supported one.
    expect(rows[0]).toMatchObject({ enabled: false, pickupMode: "drop_off_only", pickupOptions: ["drop_off_only"] })
    expect(rows[0]!.services.map((s) => s.serviceCode)).toEqual(["X", "XCargo"])
  })
})

describe("Ekspedisi Aktif (instant save)", () => {
  it("defaults to all active couriers enabled; toggling persists in the tenant object with an audit row", async () => {
    const t = await seedConnected("kurir")
    const rows = await list(t.cookie)
    expect(rows.map((r) => r.courierCode)).not.toContain("ninja")
    expect(rows.every((r) => r.enabled)).toBe(true)
    expect(rows.find((r) => r.courierCode === "JNE")).toMatchObject({ note: "Antar ke agen hanya bila fitur Drop Off aktif di akun Mengantar." })
    expect(rows.find((r) => r.courierCode === "JT")).toMatchObject({ note: null })
    expect(rows.find((r) => r.courierCode === "anteraja")).toMatchObject({ pickupMode: "scheduled_pickup", pickupOptions: ["scheduled_pickup"] })
    const off = await appPost("/settings/couriers/JT", t.cookie, { enabled: false })
    expect(off.status).toBe(200)
    expect(((await off.json()) as { data: Row }).data).toMatchObject({ courierCode: "JT", enabled: false })
    expect((await list(t.cookie)).find((r) => r.courierCode === "JT")!.enabled).toBe(false)
    const mode = await appPost("/settings/couriers/JNE", t.cookie, { pickupMode: "drop_off_only" })
    expect(((await mode.json()) as { data: Row }).data).toMatchObject({ enabled: true, pickupMode: "drop_off_only" })
    const audits = await runInDurableObject(t.vault, (_i: GeraiVaultDO, s) => s.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'courier.preference_changed'").one().n)
    expect(audits).toBe(2)
  })

  it("rejects an unsupported pickup mode, an unknown or inactive courier, and cashiers", async () => {
    const t = await seedConnected("kurir2")
    const bad = await appPost("/settings/couriers/anteraja", t.cookie, { pickupMode: "drop_off_only" })
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as { error: { message: string } }).error.message).toBe("Anteraja tidak mendukung pilihan penjemputan ini.")
    expect((await appPost("/settings/couriers/ninja", t.cookie, { enabled: true })).status).toBe(404)
    expect((await appPost("/settings/couriers/JNE", t.cookie, { enabled: "ya" })).status).toBe(400)
    const k = await seedConnected("kurir3", { role: "cashier" })
    expect((await appGet("/settings/couriers", k.cookie)).status).toBe(403)
    expect((await appPost("/settings/couriers/JNE", k.cookie, { enabled: false })).status).toBe(403)
  })
})

describe("area search cache (KV only caches area search)", () => {
  it("miss then hit for the same normalised keyword; short keywords skip both", async () => {
    await env.CACHE_KV.delete("area:v2:dago")
    expect((await searchAreas(env, "  DAGO ")).cache).toBe("miss")
    const hit = await searchAreas(env, "dago")
    expect(hit.cache).toBe("hit")
    expect(hit.items[0]).toMatchObject({ id: "5fc62f5df8f44b34aa4c0d8c", postalCode: "40135", district: "Coblong", subdistrict: "Dago", city: "Kota Bandung" })
    expect((await searchAreas(env, "da")).cache).toBe("skip")
  })

  it("refuses unconfigured non-mock area search with clean 503 instead of calling Mengantar with a fake key", async () => {
    await env.CACHE_KV.delete("area:v2:coblong")
    const liveEnv = { ...env, GX_ENV: "production" as const, MENGANTAR_PUBLIC_ORIGIN: "https://api-public.mengantar.com" as const, MENGANTAR_PUBLIC_READ_KEY: undefined }
    await expect(searchAreas(liveEnv, "coblong")).rejects.toMatchObject({ status: 503, code: "AREA_SEARCH_UNAVAILABLE" })
    expect(await env.CACHE_KV.get("area:v2:coblong")).toBeNull()
  })
})

describe("Cek Ongkir publik per kecamatan (DEC-391)", () => {
  const a = (id: string, subdistrict: string, district: string | null, city: string, province: string) => ({ id, label: "", postalCode: "1", subdistrict, district, city, province })
  it("one row per kecamatan, no kelurahan or kode pos; a match on a kelurahan nobody sees is left out", () => {
    const rows = byDistrict(
      [a("1", "TEBET", "PASAR X", "KAB. CONTOH", "DI YOGYAKARTA"), a("5", "Q", "KEC TEBET JAYA", "Y", "NANGGROE ACEH DARUSSALAM (NAD)"), a("2", "TEBET BARAT", "TEBET", "JAKARTA SELATAN", "DKI JAKARTA"), a("3", "TEBET TIMUR", "TEBET", "JAKARTA SELATAN", "DKI JAKARTA"), a("4", "X", null, "Y", "Z")],
      " tebet ",
    )
    expect(rows).toEqual([{ id: "2", label: "Tebet, Jakarta Selatan, DKI Jakarta" }, { id: "5", label: "Kec Tebet Jaya, Y, Aceh" }])
  })
  it("a kelurahan or kode pos finds its kecamatan, unless the answer was cut off at 50 rows", () => {
    const dago = a("1", "DAGO", "COBLONG", "BANDUNG", "JAWA BARAT")
    expect(byDistrict([dago], "dago")).toEqual([{ id: "1", label: "Coblong, Bandung, Jawa Barat" }])
    expect(byDistrict(Array.from({ length: 50 }, () => dago), "dag")).toEqual([])
  })
  it("kota and kecamatan together find the place, also in an answer of 50 rows", () => {
    const rows = Array.from({ length: 50 }, (_, i) => a(String(i), `K${i}`, i < 25 ? "COBLONG" : "CICENDO", "BANDUNG", "JAWA BARAT"))
    const names = (q: string) => byDistrict(rows, q).map((x) => x.label)
    expect(names("kota bandung")).toEqual(["Coblong, Bandung, Jawa Barat", "Cicendo, Bandung, Jawa Barat"])
    expect(names("coblong, bandung")).toEqual(["Coblong, Bandung, Jawa Barat"])
    expect(names("coblong bandung")).toEqual(["Coblong, Bandung, Jawa Barat"])
    expect(names("kec. cicendo")).toEqual(["Cicendo, Bandung, Jawa Barat"])
    expect(byDistrict([a("3", "X", "PASAR BARU LAMA", "KOTA X", "JAMBI"), a("2", "X", "BARU", "JAMBI", "JAMBI"), a("1", "X", "KOTA BARU", "JAMBI", "JAMBI")], "kota baru").map((x) => x.id)).toEqual(["1", "2", "3"])
  })
  it("asks for the bare name too: Mengantar finds little or nothing for `kota …` and `kec. …`", async () => {
    const put = (kw: string, rows: unknown[]) => env.CACHE_KV.put(`area:v2:${kw}`, JSON.stringify(rows))
    await put("kota bandung", [a("1", "RENGAS BANDUNG", "JAMBI LUAR KOTA", "MUARO JAMBI", "JAMBI")])
    await put("bandung", [a("2", "TAMANSARI", "BANDUNG WETAN", "BANDUNG", "JAWA BARAT"), a("3", "ARJUNA", "CICENDO", "BANDUNG", "JAWA BARAT")])
    await put("kec. cicendo", [])
    await put("cicendo", [a("3", "ARJUNA", "CICENDO", "BANDUNG", "JAWA BARAT")])
    expect((await searchDistricts(env, "Kota Bandung")).map((x) => x.id)).toEqual(["2", "3"])
    expect((await searchDistricts(env, "kec. cicendo")).map((x) => x.id)).toEqual(["3"])
    expect(await searchDistricts(env, "ko")).toEqual([])
  })
  it("three letters list the kecamatan that begin with them, also those Mengantar's 50 rows leave out (DEC-397)", async () => {
    const names = matchKecamatan("suko").map((k) => k.name)
    expect(names).toHaveLength(20)
    expect(names.every((n) => n.startsWith("Suko"))).toBe(true)
    expect(names.filter((n) => n === "Sukodono")).toHaveLength(3)
    expect(names.filter((n) => n === "Sukoharjo").length).toBeGreaterThan(1)
    expect(matchKecamatan("sukodono sragen")).toEqual([{ name: "Sukodono", city: "Sragen" }])
    expect(matchKecamatan("kartasura")[0]).toEqual({ name: "Kartasura", city: "Sukoharjo" })
    expect(matchKecamatan("su")).toEqual([])
    const put = (kw: string, rows: unknown[]) => env.CACHE_KV.put(`area:v2:${kw}`, JSON.stringify(rows))
    await put("suko", Array.from({ length: 50 }, (_, i) => a(`l${i}`, `K${i}`, "LHOKSUKON", "ACEH UTARA", "ACEH")))
    await put("sukoharjo wonosobo", [a("w1", "SUKOHARJO", "SUKOHARJO", "WONOSOBO", "JAWA TENGAH")])
    await put("sukodono lumajang", [])
    await put("sukodono", [a("m1", "X", "SUKODONO", "KAB LUMAJANG", "JAWA TIMUR"), a("m2", "X", "SUKODONO", "SIDOARJO", "JAWA TIMUR")])
    const labels = (await searchDistricts(env, "Suko")).map((x) => x.label)
    expect(labels).toEqual(expect.arrayContaining(["Sukoharjo, Wonosobo, Jawa Tengah", "Sukodono, Sragen, Jawa Tengah", "Sukodono, Sidoarjo, Jawa Timur"]))
    expect(labels.some((l) => l.startsWith("Sukodono") && l.includes("Lumajang"))).toBe(true)
    expect(labels.at(-1)).toBe("Lhoksukon, Aceh Utara, Aceh")
  })
  it("tidies the names Mengantar writes", () => {
    const want = { "SEI/SUNGAI BEDUK": "Sungai Beduk", "BOGOR BARAT - KOTA": "Bogor Barat", "BERAMPU (BRAMPU)": "Berampu", "MADANG SUKU III": "Madang Suku III", "XIII KOTO KAMPAR": "XIII Koto Kampar", "BIRU-BIRU": "Biru-Biru", "PALENGA'AN": "Palenga'an", "KEP. BALA BALAKANG": "Kep. Bala Balakang", "NUSA TENGGARA TIMUR (NTT)": "Nusa Tenggara Timur", "DI YOGYAKARTA": "DI Yogyakarta", "Kota Bandung": "Kota Bandung" }
    expect(Object.fromEntries(Object.keys(want).map((k) => [k, placeName(k)]))).toEqual(want)
  })
  it("the same kecamatan name in two kabupaten stays two rows", () => {
    expect(byDistrict([a("1", "A", "SUKODONO", "SIDOARJO", "JAWA TIMUR"), a("2", "B", "SUKODONO", "SRAGEN", "JAWA TENGAH")], "sukodono")).toHaveLength(2)
  })
})
