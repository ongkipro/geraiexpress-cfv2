// TASK-911: unit tests for Natural Earth Indonesia map projection, pale neighbor silhouettes, region classification,
// and non-overlapping agglomerative pin clustering.
import { describe, expect, it } from "vitest"
import type { ListedGerai } from "../../src/directory"
import {
  clusterPins,
  MAP_H,
  MAP_W,
  NEIGHBORS_D,
  projectIndonesia,
  regionOfCoords,
  regionOfGerai,
  REGIONS,
} from "../../src/directory/map"

const g = (
  name: string,
  district: string,
  city: string,
  latitude: number | null,
  longitude: number | null,
): ListedGerai => ({
  name,
  street: "Jl. Contoh No. 1",
  district,
  city,
  latitude,
  longitude,
  url: `https://${name.toLowerCase().replace(/[^a-z0-9]/g, "")}.geraimitra.com/`,
  logo: "/logo-gerai/contoh",
})

describe("Indonesia map geometry and projection", () => {
  it("contains all 7 Natural Earth archipelago groups, valid boxes, and pale neighbor silhouettes", () => {
    expect(REGIONS.map((r) => r.id)).toEqual(["sumatra", "jawa", "kalimantan", "bali-nusa", "sulawesi", "maluku", "papua"])
    let bytes = 0
    for (const r of REGIONS) {
      expect(r.d.startsWith("M"), r.id).toBe(true)
      expect(r.d.endsWith("Z"), r.id).toBe(true)
      expect(r.box.w, r.id).toBeGreaterThan(20)
      expect(r.box.h, r.id).toBeGreaterThan(20)
      expect(r.box.x + r.box.w, r.id).toBeLessThanOrEqual(MAP_W)
      expect(r.box.y + r.box.h, r.id).toBeLessThanOrEqual(MAP_H)
      bytes += r.d.length
    }
    expect(NEIGHBORS_D.startsWith("M")).toBe(true)
    expect(NEIGHBORS_D.endsWith("Z")).toBe(true)
    expect(bytes + NEIGHBORS_D.length).toBeLessThan(15_000)
  })

  it("projects Indonesian cities inside the viewBox with accurate geographic order", () => {
    const aceh = projectIndonesia(5.5483, 95.3238)!
    const jakarta = projectIndonesia(-6.2088, 106.8456)!
    const surabaya = projectIndonesia(-7.2575, 112.7521)!
    const kupang = projectIndonesia(-10.1772, 123.607)!
    const jayapura = projectIndonesia(-2.5916, 140.669)!

    for (const p of [aceh, jakarta, surabaya, kupang, jayapura]) {
      expect(p).not.toBeNull()
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(MAP_W)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(MAP_H)
    }
    expect(aceh.x).toBeLessThan(jakarta.x)
    expect(jakarta.x).toBeLessThan(surabaya.x)
    expect(surabaya.x).toBeLessThan(kupang.x)
    expect(kupang.x).toBeLessThan(jayapura.x)
    expect(aceh.y).toBeLessThan(jakarta.y)
    expect(jakarta.y).toBeLessThan(kupang.y)
  })

  it("rejects out-of-bounds and non-finite coordinates without inventing a point", () => {
    expect(projectIndonesia(NaN, 106.8)).toBeNull()
    expect(projectIndonesia(-6.2, Infinity)).toBeNull()
    expect(projectIndonesia(0, 0)).toBeNull()
    expect(projectIndonesia(-6.0, 143.0)).toBeNull() // Papua New Guinea outside Indonesia envelope
    expect(projectIndonesia(51.5072, -0.1276)).toBeNull()
    expect(projectIndonesia(-33.8688, 151.2093)).toBeNull()
  })

  it("classifies coordinates (including outer islands) and null-coordinate cities into the right island group", () => {
    expect(regionOfCoords(3.5952, 98.6722)).toBe("sumatra")
    expect(regionOfCoords(-6.2383, 106.8467)).toBe("jawa")
    expect(regionOfCoords(-6.91, 115.37)).toBe("jawa") // Kangean
    expect(regionOfCoords(-1.2654, 116.8312)).toBe("kalimantan")
    expect(regionOfCoords(-8.6705, 115.2126)).toBe("bali-nusa")
    expect(regionOfCoords(-5.1477, 119.4327)).toBe("sulawesi")
    expect(regionOfCoords(4.25, 126.79)).toBe("sulawesi") // Talaud
    expect(regionOfCoords(-3.6954, 128.1814)).toBe("maluku")
    expect(regionOfCoords(-2.5916, 140.669)).toBe("papua")
    expect(regionOfGerai(g("Warung Bu Sri", "Sukodono", "SRAGEN", null, null))).toBe("jawa")
    expect(regionOfGerai(g("Toko Makassar", "Panakkukang", "Kota Makassar", null, null))).toBe("sulawesi")
  })
})

describe("pin clustering", () => {
  it("merges nearby gerai into one numbered pin, skips null coordinates, and orders west-to-east", () => {
    const items = [
      g("Gerai Jayapura", "Abepura", "Kota Jayapura", -2.6012, 140.6691),
      g("Gerai Kenanga", "Gubeng", "Kota Surabaya", -7.2705, 112.7587),
      g("Toko Sinar Jaya", "Sukodono", "Sidoarjo", -7.3986, 112.6712),
      g("Warung Bu Sri", "Sukodono", "Sragen", null, null),
      g("Gerai Medan", "Medan Petisah", "Kota Medan", 3.5952, 98.6722),
      g("Gerai Wonokromo", "Wonokromo", "Kota Surabaya", -7.3025, 112.7351),
    ]
    const pins = clusterPins(items)
    expect(pins).toHaveLength(3)
    expect(pins[0]!.x).toBeLessThan(pins[1]!.x)
    expect(pins[1]!.x).toBeLessThan(pins[2]!.x)
    expect(pins[0]).toMatchObject({ count: 1, region: "sumatra", indices: [4], label: "Gerai Medan, Medan Petisah, Kota Medan" })
    expect(pins[1]).toMatchObject({ count: 3, region: "jawa", indices: [1, 2, 5], city: "Kota Surabaya", label: "3 gerai di sekitar Kota Surabaya" })
    expect(pins[2]).toMatchObject({ count: 1, region: "papua", indices: [0] })
  })

  it("guarantees no two overview pins overlap closer than the clustering radius across dense Java hubs", () => {
    const javaItems = [
      g("Tebet", "Tebet", "Jakarta Selatan", -6.2383, 106.8467),
      g("Bekasi", "Bekasi Selatan", "Kota Bekasi", -6.2615, 106.9896),
      g("Bandung", "Coblong", "Kota Bandung", -6.8848, 107.6136),
      g("Semarang", "Semarang Tengah", "Kota Semarang", -6.9898, 110.4229),
      g("Jogja", "Gondokusuman", "Kota Yogyakarta", -7.7829, 110.3895),
      g("Surabaya", "Gubeng", "Kota Surabaya", -7.2705, 112.7587),
      g("Sidoarjo", "Sukodono", "Sidoarjo", -7.3986, 112.6712),
      g("Denpasar", "Denpasar Selatan", "Kota Denpasar", -8.6705, 115.2126),
      g("Mataram", "Selaparang", "Kota Mataram", -8.5833, 116.1167),
    ]
    const radius = 72
    const pins = clusterPins(javaItems, radius)
    expect(pins.length).toBeGreaterThanOrEqual(2)
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 1; j < pins.length; j++) {
        expect(Math.hypot(pins[i]!.x - pins[j]!.x, pins[i]!.y - pins[j]!.y)).toBeGreaterThanOrEqual(radius)
      }
    }
  })

  it("returns zero pins when all gerai lack coordinates or list is empty", () => {
    expect(clusterPins([])).toEqual([])
    expect(clusterPins([g("Tanpa Pin", "Coblong", "Kota Bandung", null, null)])).toEqual([])
  })
})
