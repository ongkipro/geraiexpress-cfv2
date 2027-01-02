// TASK-206: courier catalog + per-outlet preferences + area search cache.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { placeName } from "@gx/domain/geo"
import { matchKecamatan, spaced } from "../../src/couriers/kecamatan"
import { spellingOf } from "../../src/couriers/kecamatan-spelling"
import { KECAMATAN } from "../../src/couriers/kecamatan-data"
import { byDistrict, searchAreas, searchDistricts, searchPlaces } from "../../src/couriers/areas"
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
    expect((await searchDistricts(env, "Kota Bandung")).items.map((x) => x.id)).toEqual(["2", "3"])
    expect((await searchDistricts(env, "kec. cicendo")).items.map((x) => x.id)).toEqual(["3"])
    expect((await searchDistricts(env, "ko")).items).toEqual([])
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
    const labels = (await searchDistricts(env, "Suko")).items.map((x) => x.label)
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

describe("area search: joined names and reads at Mengantar (TASK-888)", () => {
  // Answers like the live search (seen 2027-01-01): every typed word is part of the row, 50 rows at most, names written
  // apart (`GUNUNG KIDUL`). Three kelurahan per kecamatan; ids are synthetic.
  const ROWS = KECAMATAN.split("\n").flatMap((line, c) => {
    const [city = "", names = ""] = line.split("|")
    return names.split(";").flatMap((name, k) =>
      ["SATU", "DUA", "TIGA"].map((x, i) => ({ _id: `${c}-${k}-${i}`, SUBDISTRICT_NAME: x, DISTRICT_NAME: spaced(name).toUpperCase(), CITY_NAME: spaced(city).toUpperCase(), PROVINCE_NAME: "PROVINSI", ZIP_CODE: "10000" })),
    )
  }).map((r) => ({ r, hay: Object.values(r).slice(1).join(" ").toLowerCase() }))
  let asked: string[] = []
  let refuse = (_keyword: string) => false
  const live = { ...env, MENGANTAR_PUBLIC_ORIGIN: "https://mengantar.test", MENGANTAR_PUBLIC_READ_KEY: "synthetic-key" } as unknown as Env
  const cacheKeys = async () => (await env.CACHE_KV.list({ prefix: "area:v2:" })).keys.map((k) => k.name)
  /** The answer is stored after it is given. */
  const stored = () => vi.waitFor(async () => expect(await cacheKeys()).toEqual(expect.arrayContaining(asked.filter((k) => !refuse(k)).map((k) => `area:v2:${k}`))))
  const labels = async (q: string) => (await searchDistricts(live, q)).items.map((x) => x.label)

  beforeEach(async () => {
    for (const k of await cacheKeys()) await env.CACHE_KV.delete(k)
    asked = []
    refuse = () => false
    vi.stubGlobal("fetch", async (url: string) => {
      const keyword = new URL(url).searchParams.get("keyword") ?? ""
      asked.push(keyword)
      if (refuse(keyword)) return Response.json({ success: false }, { status: 500 })
      const parts = keyword.toLowerCase().split(" ")
      return Response.json({ success: true, data: ROWS.filter((x) => parts.every((p) => x.hay.includes(p))).slice(0, 50).map((x) => x.r) })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it("a name matches with or without its spaces, and only where a word begins", () => {
    for (const [a, b] of [["gunungkidul", "gunung kidul"], ["tanjungpinang", "tanjung pinang"], ["bandarlampung", "bandar lampung"], ["tanjungkarang", "tanjung karang"], ["pematangsiantar", "pematang siantar"], ["wonosari gunungkidul", "wonosari gunung kidul"]] as const) {
      const hits = matchKecamatan(a)
      expect(hits.length, a).toBeGreaterThan(0)
      // Typed apart, the words may also stand the other way round (`Karang Tanjung`), at the end of the list.
      expect(matchKecamatan(b).slice(0, hits.length), b).toEqual(hits)
    }
    expect(new Set(matchKecamatan("gunungkidul").map((k) => k.city))).toEqual(new Set(["Gunungkidul"]))
    expect(matchKecamatan("tanjungpinang").map((k) => k.name)).toEqual(["Tanjung Pinang Barat", "Tanjung Pinang Kota", "Tanjung Pinang Timur", "Bukit Bestari"])
    expect(matchKecamatan("wonosari gunung kidul")).toEqual([{ name: "Wonosari", city: "Gunungkidul" }])
    expect(matchKecamatan("gunung kidul wonosari")).toEqual([{ name: "Wonosari", city: "Gunungkidul" }])
    // The kota that was typed comes before `Bandar Mataram, Lampung Tengah`.
    expect(matchKecamatan("bandar lampung").every((k) => k.city === "Bandar Lampung")).toBe(true)
    expect(matchKecamatan("ungkidul")).toEqual([])
    // Three letters stay inside one word: `IV Jurai` is found by `iv j`, not by chance.
    expect(matchKecamatan("ivj")).toEqual([])
    for (const q of ["suk", "ban", "ked", "gun", "tan", "iva"]) for (const k of matchKecamatan(q)) expect(`${k.name} ${k.city} ${spellingOf(k)?.name ?? ""} ${spellingOf(k)?.city ?? ""}`.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(q)), `${q}: ${k.name}`).toBe(true)
  })

  it("the public list shows the joined name too", async () => {
    const joined = await labels("gunungkidul")
    expect(joined).toHaveLength(18)
    expect(joined.every((l) => l.includes("Gunung Kidul"))).toBe(true)
    expect([...(await labels("gunung kidul"))].sort()).toEqual([...joined].sort())
    expect(await labels("tanjungpinang")).toHaveLength(4)
    expect((await labels("bandarlampung")).length).toBe(20)
    expect(await labels("wonosari gunungkidul")).toEqual(["Wonosari, Gunung Kidul, Provinsi"])
  })

  it("a cold word is one cache read and one read per kecamatan; the same word again reads nothing", async () => {
    const get = vi.spyOn(live.CACHE_KV, "get")
    const first = await searchPlaces(live, "mar")
    expect(first.partial).toBe(false)
    expect(asked).toHaveLength(21)
    expect(new Set(asked).size).toBe(21)
    expect(get).toHaveBeenCalledTimes(1)
    get.mockRestore()
    await stored()
    asked = []
    expect(await searchPlaces(live, "mar")).toEqual(first)
    expect(asked).toEqual([])
  })

  it("a kota Mengantar writes apart costs one read per kecamatan, not two", async () => {
    await labels("gunungkidul")
    // The typed word, the same word apart (the joined one finds nothing), and 18 kecamatan.
    expect(asked).toHaveLength(20)
    await stored()
    asked = []
    await labels("gunungkidul")
    expect(asked).toEqual([])
  })

  it("a name typed in full is answered by its own read, and a longer word reuses what a shorter one read", async () => {
    expect(await labels("sukodono")).toHaveLength(3)
    expect(asked).toEqual(["sukodono"])
    await stored()
    asked = []
    await labels("suko")
    expect(asked.some((k) => k.startsWith("sukodono"))).toBe(false)
    await stored()
    const before = new Set(await cacheKeys())
    asked = []
    await labels("sukoh")
    expect(asked.filter((k) => before.has(`area:v2:${k}`))).toEqual([])
  })

  it("a kecamatan that cannot be read is left out, reported, not stored, and read again next time", async () => {
    refuse = (k) => k.startsWith("marga ")
    const first = await searchDistricts(live, "mar")
    expect(first.partial).toBe(true)
    expect(first.items.map((x) => x.label)).toContain("Marabahan, Barito Kuala, Provinsi")
    expect(first.items.map((x) => x.label)).not.toContain("Marga, Tabanan, Provinsi")
    await stored()
    expect((await cacheKeys()).some((k) => k.startsWith("area:v2:marga "))).toBe(false)
    refuse = () => false
    asked = []
    const again = await searchDistricts(live, "mar")
    expect(again.partial).toBe(false)
    expect(again.items.map((x) => x.label)).toContain("Marga, Tabanan, Provinsi")
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every((k) => k.startsWith("marga "))).toBe(true)
    refuse = () => true
    await expect(searchDistricts(live, "ked")).rejects.toMatchObject({ code: "AREA_SEARCH_FAILED" })
  })
})

it("spaced: joined official names are asked the way Mengantar writes them, other words stay whole", () => {
  expect(["Gedangsari", "Saptosari", "Gunungkidul", "Gedangan", "Wonosari"].map(spaced)).toEqual(["Gedang sari", "Sapto sari", "Gunung kidul", "Gedangan", "Wonosari"])
})
