import { afterEach, describe, expect, it, vi } from "vitest"
import { encodeSteps, IMAGE_MAX, jpgName, needsPreparing, prepareImage } from "./prepare-image"

const file = (name: string, size: number, type: string) => new File([new Uint8Array(size)], name, { type })
afterEach(() => vi.unstubAllGlobals())

/** A browser whose encoder makes `bytes(width, quality)`; records what was drawn. */
function browser(width: number, height: number, bytes: (w: number, q: number) => number) {
  const drawn: number[][] = []
  const canvas = { width: 0, height: 0, getContext: () => ({ fillRect: () => undefined, drawImage: (_b: unknown, _x: number, _y: number, w: number, h: number) => drawn.push([w, h]) }), toBlob: (cb: (b: Blob) => void, type: string, q: number) => cb(new Blob([new Uint8Array(bytes(canvas.width, q))], { type })) }
  const decode = vi.fn(async () => ({ width, height, close: () => undefined }))
  vi.stubGlobal("createImageBitmap", decode)
  vi.stubGlobal("document", { createElement: () => canvas })
  return { drawn, decode }
}

describe("which files are prepared", () => {
  it("only an image over 2,097,152 bytes or not JPG/PNG", () => {
    const f = (name: string, size: number, type = "") => needsPreparing({ name, size, type })
    expect(f("a.jpg", IMAGE_MAX, "image/jpeg")).toBe(false)
    expect(f("a.JPEG", IMAGE_MAX + 1, "image/jpeg")).toBe(true)
    expect(f("a.png", 10, "image/png")).toBe(false)
    expect(f("a.webp", 10, "image/webp")).toBe(true)
    // Some systems give a HEIC file no type.
    expect(f("IMG_1.HEIC", 10)).toBe(true)
    expect(f("a.mp4", 20_000_000, "video/mp4")).toBe(false)
    expect(f("a.pdf", 20_000_000, "application/pdf")).toBe(false)
  })
  it("steps start at 2,560 px and quality 0.85, never enlarge, and keep the ratio", () => {
    expect(encodeSteps(5120, 3840)[0]).toEqual({ width: 2560, height: 1920, quality: 0.85 })
    expect(encodeSteps(3000, 6000)[0]).toEqual({ width: 1280, height: 2560, quality: 0.85 })
    expect(encodeSteps(800, 600).every((s) => s.width === 800 || s.width < 800)).toBe(true)
    expect(encodeSteps(800, 600)).toHaveLength(3)
  })
  it("names", () => {
    expect(jpgName("foto.paket.HEIC")).toBe("foto.paket.jpg")
    expect(jpgName(".webp")).toBe("foto.jpg")
  })
})

describe("prepareImage", () => {
  it("returns a valid small photo itself, without decoding it", async () => {
    const { decode } = browser(100, 100, () => 10)
    const f = file("a.jpg", 1000, "image/jpeg")
    expect(await prepareImage(f)).toBe(f)
    expect(decode).not.toHaveBeenCalled()
  })
  it("steps down until the JPG is under 2 MB, using the photo's own orientation", async () => {
    const { drawn, decode } = browser(4000, 3000, (w, q) => (w >= 2560 ? 3_000_000 : q > 0.8 ? 2_500_000 : 1_500_000))
    const f = file("rusak.webp", 4_000_000, "image/webp")
    const out = await prepareImage(f)
    expect([out.name, out.type, out.size]).toEqual(["rusak.jpg", "image/jpeg", 1_500_000])
    expect(drawn).toEqual([[2560, 1920], [2048, 1536]])
    expect(decode).toHaveBeenCalledWith(f, { imageOrientation: "from-image" })
  })
  it("a file the browser cannot decode comes back unchanged, and the next one still works", async () => {
    vi.stubGlobal("createImageBitmap", async () => { throw new DOMException("no", "InvalidStateError") })
    const f = file("a.heic", 100, "image/heic")
    expect(await prepareImage(f)).toBe(f)
    browser(100, 100, () => 10)
    expect((await prepareImage(file("b.webp", 100, "image/webp"))).name).toBe("b.jpg")
  })
})
