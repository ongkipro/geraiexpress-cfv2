import { env } from "cloudflare:test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { kecKey, PER_RUN, REFRESH_MS, storedAreas, syncAreas, type Reading } from "../../src/couriers/area-store"
import { refreshAreas, searchAreas, searchDistricts, searchPlaces, type AreaItem } from "../../src/couriers/areas"
import { spellingOf } from "../../src/couriers/kecamatan-spelling"
import { allKecamatan, type Kecamatan } from "../../src/couriers/kecamatan"

// TASK-907 (DEC-412): our own copy of Mengantar's areas. Every id is synthetic.
const db = env.DB
const K = (name: string, city: string): Kecamatan => ({ name, city })
const area = (id: string, kel: string, kec: string, city: string, zip: string): AreaItem => ({ id, label: `${kel}, ${kec}, ${city}, JAWA BARAT`, postalCode: zip, subdistrict: kel, district: kec, city, province: "JAWA BARAT" })
const COBLONG = K("Coblong", "Bandung"), CICENDO = K("Cicendo", "Bandung")
const ROWS: Record<string, AreaItem[]> = {
  Coblong: [area("c2", "LEBAK GEDE", "COBLONG", "BANDUNG", "40132"), area("c1", "DAGO", "COBLONG", "BANDUNG", "40135")],
  Cicendo: [area("d1", "ARJUNA", "CICENDO", "BANDUNG", "40172")],
}
const whole = async (k: Kecamatan): Promise<Reading> => ({ items: ROWS[k.name] ?? [], cut: false })
const NOW = 1_800_000_000_000
const ids = (x: AreaItem[] | null) => x?.map((a) => a.id) ?? null

beforeEach(async () => {
  await db.batch([db.prepare("DELETE FROM areas"), db.prepare("DELETE FROM area_sync")])
  vi.unstubAllGlobals()
})

describe("our own copy of the areas", () => {
  it("answers by kecamatan, start of a kelurahan, and kode pos, in the order of the list", async () => {
    expect(await storedAreas(db, "coblong", [COBLONG], true)).toBeNull()
    expect(await syncAreas(db, [COBLONG, CICENDO], whole, NOW)).toEqual({ read: 2, failed: 0, left: 0 })
    expect(await storedAreas(db, "cob", [COBLONG], false)).toEqual([ROWS.Coblong![1], ROWS.Coblong![0]])
    expect(ids(await storedAreas(db, "c", [CICENDO, COBLONG], false))).toBeNull()
    expect(ids(await storedAreas(db, "ban", [CICENDO, COBLONG], false))).toEqual(["d1", "c1", "c2"])
    expect(ids(await storedAreas(db, "lebakg", [], false))).toEqual(["c2"])
    expect(ids(await storedAreas(db, "lebak gede", [], false))).toEqual(["c2"])
    expect(ids(await storedAreas(db, "4013", [], false))).toEqual(["c2", "c1"])
    expect(await storedAreas(db, "gede", [], false)).toBeNull()
    expect(await storedAreas(db, "...", [], false)).toBeNull()
  })

  it("a kelurahan is answered only once every kecamatan was read; a kecamatan as soon as its own was", async () => {
    await syncAreas(db, [COBLONG, CICENDO], whole, NOW, 1)
    const first = (await db.prepare("SELECT kec FROM area_sync").first<{ kec: string }>())!.kec.startsWith("coblong") ? COBLONG : CICENDO
    const other = first === COBLONG ? CICENDO : COBLONG
    expect(await storedAreas(db, "xxx", [first], true)).not.toBeNull()
    expect(await storedAreas(db, "xxx", [first], false)).toBeNull()
    expect(await storedAreas(db, "xxx", [first, other], true)).toBeNull()
    await syncAreas(db, [COBLONG, CICENDO], whole, NOW, 1)
    expect(await storedAreas(db, "xxx", [first, other], false)).toHaveLength(3)
  })

  it("a kecamatan without rows, or cut off at 50, is never the whole answer for a parcel's own kelurahan", async () => {
    await syncAreas(db, [COBLONG, CICENDO], async (k) => (k === CICENDO ? { items: [], cut: false } : whole(k)), NOW)
    expect(ids(await storedAreas(db, "ban", [CICENDO, COBLONG], true))).toEqual(["c1", "c2"])
    expect(await storedAreas(db, "cicendo", [CICENDO], true)).toBeNull()
    expect(await storedAreas(db, "ban", [CICENDO, COBLONG], false)).toBeNull()
    await db.prepare("DELETE FROM area_sync").run()
    await syncAreas(db, [COBLONG], async (k) => ({ ...(await whole(k)), cut: true }), NOW)
    expect(await storedAreas(db, "coblong", [COBLONG], false)).toBeNull()
    expect(await storedAreas(db, "coblong", [COBLONG], true)).toHaveLength(2)
  })

  it("reads again after 30 days, drops what is gone, and keeps the rows when the new answer is empty", async () => {
    await syncAreas(db, [COBLONG], whole, NOW)
    const read = vi.fn(whole)
    await syncAreas(db, [COBLONG], read, NOW + REFRESH_MS - 1)
    expect(read).not.toHaveBeenCalled()
    const later = NOW + REFRESH_MS + 1
    await syncAreas(db, [COBLONG], async () => ({ items: [], cut: false }), later)
    expect(ids(await storedAreas(db, "coblong", [COBLONG], true))).toEqual(["c1", "c2"])
    await syncAreas(db, [COBLONG], async () => ({ items: [ROWS.Coblong![0]!], cut: false }), later + 8 * 86_400_000)
    expect(ids(await storedAreas(db, "coblong", [COBLONG], false))).toEqual(["c2"])
  })

  it("a kelurahan that many places share is left to Mengantar", async () => {
    await syncAreas(db, [COBLONG], async () => ({ items: Array.from({ length: 101 }, (_, i) => area(`s${i}`, `SUKA ${i}`, "COBLONG", "BANDUNG", "40100")), cut: false }), NOW)
    expect(await storedAreas(db, "suka", [], false)).toBeNull()
    expect(await storedAreas(db, "suka 10", [], false)).toHaveLength(2)
  })

  it("an area that always fails does not stop the next round of the others", async () => {
    const all = Array.from({ length: 12 }, (_, i) => K(`K${i}`, "X"))
    const ok = async () => ({ items: [], cut: false })
    await syncAreas(db, all, ok, NOW)
    const bad = new Set(["K0", "K1", "K2"]), seen = new Set<string>()
    for (let t = 0; t < 12; t++) await syncAreas(db, all, async (k) => { if (bad.has(k.name)) throw new Error("x"); seen.add(k.name); return ok() }, NOW + 31 * 86_400_000 + t * 300_000)
    expect(seen.size).toBe(9)
  })

  it("stops after a few failures, keeps what it read, and the next run starts elsewhere", async () => {
    const all = Array.from({ length: 300 }, (_, i) => K(`K${i}`, "X"))
    const down = vi.fn(async (): Promise<Reading> => { throw new Error("down") })
    const r = await syncAreas(db, all, down, NOW)
    expect(r.left).toBe(300)
    expect(down.mock.calls.length).toBeLessThanOrEqual(4)
    const seen: string[] = []
    const note = async (k: Kecamatan) => (seen.push(k.name), { items: [], cut: false })
    await syncAreas(db, all, note, NOW + 300_000)
    expect(seen).toHaveLength(PER_RUN)
    expect(seen).not.toContain((down.mock.calls as unknown as [Kecamatan][])[0]![0].name)
  })

  it("a kecamatan Mengantar spells differently is found through its kelurahan, in the same kota only", async () => {
    const live = { ...env, MENGANTAR_PUBLIC_ORIGIN: "https://mengantar.test", MENGANTAR_PUBLIC_READ_KEY: "synthetic-key" } as unknown as Env
    const row = (id: string, city: string, district: string) => ({ _id: id, SUBDISTRICT_NAME: "TUMINTING", DISTRICT_NAME: district, CITY_NAME: city, PROVINCE_NAME: "SULAWESI UTARA", ZIP_CODE: "95239" })
    vi.stubGlobal("fetch", async (url: string) => {
      const kw = new URL(url).searchParams.get("keyword")!
      return Response.json({ success: true, data: kw === "tuminting" ? [row("t1", "MANADO", "TUMINITING"), row("t2", "LAIN", "LAIN")] : [] })
    })
    await db.prepare("INSERT OR IGNORE INTO area_sync (kec, read_at, whole) SELECT value, ?1, 1 FROM json_each(?2)").bind(NOW, JSON.stringify(allKecamatan().map(kecKey).filter((k) => k !== "tuminting|manado"))).run()
    expect(await refreshAreas(live, NOW)).toMatchObject({ read: 1, failed: 0, left: 0 })
    vi.stubGlobal("fetch", async () => { throw new Error("not asked") })
    expect((await searchDistricts(live, "tuminting")).items).toEqual([{ id: "t1", label: "Tuminiting, Manado, Sulawesi Utara" }])
  })

  it("a kecamatan the official list writes as one word is read by its first letters, never as its neighbour", async () => {
    const live = { ...env, MENGANTAR_PUBLIC_ORIGIN: "https://mengantar.test", MENGANTAR_PUBLIC_READ_KEY: "synthetic-key" } as unknown as Env
    const row = (id: string, district: string, city = "BEKASI") => ({ _id: id, SUBDISTRICT_NAME: "JATI", DISTRICT_NAME: district, CITY_NAME: city, PROVINCE_NAME: "JAWA BARAT", ZIP_CODE: "17411" })
    vi.stubGlobal("fetch", async (url: string) => {
      const kw = new URL(url).searchParams.get("keyword")!
      return Response.json({ success: true, data: kw === "pond bekasi" ? [row("p1", "PONDOK GEDE"), row("p2", "PONDOK MELATI"), row("p3", "PONDOK GEDE", "LAIN")] : [] })
    })
    await db.prepare("INSERT OR IGNORE INTO area_sync (kec, read_at, whole) SELECT value, ?1, 1 FROM json_each(?2)").bind(NOW, JSON.stringify(allKecamatan().map(kecKey).filter((k) => k !== "pondokgede|bekasi"))).run()
    expect(await refreshAreas(live, NOW)).toMatchObject({ read: 1, failed: 0, left: 0 })
    vi.stubGlobal("fetch", async () => { throw new Error("not asked") })
    for (const q of ["pondokgede", "Pondok Gede"]) expect((await searchDistricts(live, q)).items).toEqual([{ id: "p1", label: "Pondok Gede, Bekasi, Jawa Barat" }])
    expect(await storedAreas(db, "pondokgede", [K("Pondokgede", "Bekasi")], false)).toHaveLength(1)
  })

  it("every line of the spelling table belongs to one official kecamatan and asks something Mengantar can search", () => {
    const found = allKecamatan().flatMap((k) => spellingOf(k) ?? [])
    expect(found).toHaveLength(161)
    for (const s of found) {
      expect(s.ask.length).toBeGreaterThan(0)
      for (const w of s.ask) expect(w, s.name).toMatch(/^[a-z0-9][a-z0-9'./ -]{2,}$/)
    }
  })

  it("a kecamatan written differently is read under Mengantar's spelling and found under both", async () => {
    const live = { ...env, MENGANTAR_PUBLIC_ORIGIN: "https://mengantar.test", MENGANTAR_PUBLIC_READ_KEY: "synthetic-key" } as unknown as Env
    const row = (id: string, district: string, city = "PALEMBANG") => ({ _id: id, SUBDISTRICT_NAME: "JATI", DISTRICT_NAME: district, CITY_NAME: city, PROVINCE_NAME: "SUMATERA SELATAN", ZIP_CODE: "30100" })
    vi.stubGlobal("fetch", async (url: string) => {
      const kw = new URL(url).searchParams.get("keyword")!
      return Response.json({ success: true, data: kw === "ilir barat i palembang" ? [row("i1", "ILIR BARAT I"), row("i2", "ILIR BARAT II"), row("i3", "ILIR BARAT I", "LAIN")] : [] })
    })
    await db.prepare("INSERT OR IGNORE INTO area_sync (kec, read_at, whole) SELECT value, ?1, 1 FROM json_each(?2)").bind(NOW, JSON.stringify(allKecamatan().map(kecKey).filter((k) => k !== "ilirbaratsatu|palembang"))).run()
    expect(await refreshAreas(live, NOW)).toMatchObject({ read: 1, failed: 0, left: 0 })
    vi.stubGlobal("fetch", async () => { throw new Error("not asked") })
    for (const q of ["ilir barat satu", "Ilir Barat I"]) expect((await searchDistricts(live, q)).items, q).toEqual([{ id: "i1", label: "Ilir Barat I, Palembang, Sumatera Selatan" }])
    // Whole, so the counter reads it from the copy too.
    expect(ids((await storedAreas(db, "ilir barat satu", [K("Ilir Barat Satu", "Palembang")], false))!)).toEqual(["i1"])
  })

  it("one found only through a kelurahan serves the public prices, never the counter", async () => {
    const live = { ...env, MENGANTAR_PUBLIC_ORIGIN: "https://mengantar.test", MENGANTAR_PUBLIC_READ_KEY: "synthetic-key" } as unknown as Env
    vi.stubGlobal("fetch", async (url: string) => Response.json({ success: true, data: new URL(url).searchParams.get("keyword") === "lamno" ? [{ _id: "j1", SUBDISTRICT_NAME: "LAMNO", DISTRICT_NAME: "JAYA", CITY_NAME: "ACEH JAYA", PROVINCE_NAME: "ACEH", ZIP_CODE: "23657" }] : [] }))
    await db.prepare("INSERT OR IGNORE INTO area_sync (kec, read_at, whole) SELECT value, ?1, 1 FROM json_each(?2)").bind(NOW, JSON.stringify(allKecamatan().map(kecKey).filter((k) => k !== "jaya|acehjaya"))).run()
    await refreshAreas(live, NOW)
    expect(await storedAreas(db, "jaya aceh jaya", [K("Jaya", "Aceh Jaya")], true)).toHaveLength(1)
    expect(await storedAreas(db, "jaya aceh jaya", [K("Jaya", "Aceh Jaya")], false)).toBeNull()
  })

  it("the search fields never ask Mengantar for what the copy knows", async () => {
    await syncAreas(db, [COBLONG], whole, NOW)
    const live = { ...env, MENGANTAR_PUBLIC_ORIGIN: "https://mengantar.test", MENGANTAR_PUBLIC_READ_KEY: "synthetic-key" } as unknown as Env
    const asked = vi.fn(async () => Response.json({ success: false }, { status: 500 }))
    vi.stubGlobal("fetch", asked)
    expect((await searchDistricts(live, "Kec. Coblong")).items).toEqual([{ id: "c1", label: "Coblong, Bandung, Jawa Barat" }])
    expect(ids((await searchPlaces(live, "coblong bandung")).items)).toEqual(["c1", "c2"])
    expect(asked).not.toHaveBeenCalled()
    // Paket Massal decides without a person: always Mengantar's own answer.
    await expect(searchAreas(live, "coblong")).rejects.toMatchObject({ code: "AREA_SEARCH_FAILED" })
  })
})
