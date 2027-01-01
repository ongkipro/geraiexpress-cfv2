import { expect, it } from "vitest"
import guides from "../../../worker/src/brand/panduan.ts?raw"
import { GUIDE_IDS, guideFor } from "./guide-for"

it("each page opens its own guide, and every guide exists on the brand site", () => {
  expect(guideFor("/")).toBe("mengenal")
  expect([guideFor("/kasir"), guideFor("/kasir/multi"), guideFor("/kasir/cek-cepat")]).toEqual(["kirim", "massal", "cek-ongkir"])
  expect([guideFor("/kiriman"), guideFor("/kiriman", "retur"), guideFor("/kiriman", "pickup"), guideFor("/kiriman/k2k2k2k")]).toEqual(["lacak", "retur", "pickup", "bayar-batal"])
  expect(guideFor("/status")).toBeNull()
  for (const id of GUIDE_IDS) expect(guides, id).toContain(`id: "${id}"`)
})
