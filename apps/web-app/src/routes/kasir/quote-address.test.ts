import { describe, expect, it } from "vitest"
import { quoteInitial, quoteSearch, type QuoteRequest } from "./quote-model"

const AREA = { id: "a".repeat(24), label: "Tebet, Jakarta Selatan", postalCode: null }

describe("the quote form in the address", () => {
  it("comes back as it was: size, goods value, packing, fee choice", () => {
    const req: QuoteRequest = { destinationAreaId: AREA.id, mode: "none", weightGram: 2500, declaredValueIdr: 150_000, dangerousGoods: true, lengthCm: 10, widthCm: 20, heightCm: 30 }
    expect(quoteInitial(quoteSearch(req, { area: AREA, packingName: "Plastik", serviceFee: false }))).toEqual({
      area: AREA, gram: 2500, codGoodsIdr: 0, mode: "none", declaredValueIdr: 150_000, dangerousGoods: true, dims: { l: 10, w: 20, h: 30 }, packingName: "Plastik", serviceFee: false,
    })
  })
  it("a broken size is no size, and no destination is an empty form", () => {
    expect(quoteInitial({ tujuan: AREA.id, dim: "10x20" })).toMatchObject({ dims: null, gram: 1000, serviceFee: true })
    expect(quoteInitial({ berat: "2000" })).toBeUndefined()
  })
})
