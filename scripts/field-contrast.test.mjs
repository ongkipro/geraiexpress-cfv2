import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("../apps/web-app/src/styles/theme.css", import.meta.url), "utf8")
const brandCss = readFileSync(new URL("../apps/worker/src/brand/styles.ts", import.meta.url), "utf8")
const streetCss = readFileSync(new URL("../apps/worker/src/brand/street.ts", import.meta.url), "utf8")
const miniCss = readFileSync(new URL("../apps/worker/src/minisite/html.ts", import.meta.url), "utf8")
const situsSrc = readFileSync(new URL("../packages/domain/src/situs/index.ts", import.meta.url), "utf8")
const tokenFrom = (src, name) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})\\b`, "i").exec(src)[1]
const token = (name) => tokenFrom(css, name)
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const skyStops = (day) => [...new RegExp(`\\.s-${day}\\{background:linear-gradient\\([^)]+\\)`).exec(streetCss)[0].matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0])
const groundOf = (day) => {
  const block = day === "pagi" ? /\.hero\{[^}]+/.exec(streetCss)[0] : new RegExp(`\\.hero\\[data-day=${day}\\]\\{[^}]+`).exec(streetCss)[0]
  return tokenFrom(block, "ground")
}

describe("fields stay findable and readable (AGENTS 3.6, DEC-371)", () => {
  it("the bottom edge has 3:1 on the card, on the page and on the field's own fill", () => {
    for (const under of ["#ffffff", token("color-canvas"), token("field")]) expect(contrast(token("field-edge"), under)).toBeGreaterThanOrEqual(3)
    for (const under of ["#ffffff", token("field-invalid")]) expect(contrast(token("destructive"), under)).toBeGreaterThanOrEqual(3)
  })
  it("placeholders and disabled text have 4.5:1 on every fill", () => {
    for (const fill of ["field", "field-hover", "field-off", "field-invalid"]) expect(contrast(token("muted-foreground"), token(fill))).toBeGreaterThanOrEqual(4.5)
  })
  it("checkboxes and radios keep a full 3:1 outline", () => expect(contrast(token("input"), "#ffffff")).toBeGreaterThanOrEqual(3))

  it("public site fields match DEC-371 contrast on white, tile, tint and own fills", () => {
    const bt = (n) => tokenFrom(brandCss, n)
    for (const under of ["#ffffff", bt("tile"), bt("tint"), bt("field")]) expect(contrast(bt("field-edge"), under), `edge on ${under}`).toBeGreaterThanOrEqual(3)
    for (const under of ["#ffffff", bt("field-invalid")]) expect(contrast(bt("danger"), under), `danger on ${under}`).toBeGreaterThanOrEqual(3)
    expect(contrast(bt("action"), "#ffffff")).toBeGreaterThanOrEqual(3)
    for (const fill of ["field", "field-hover", "field-off", "field-invalid"]) expect(contrast(bt("slate"), bt(fill)), `slate on ${fill}`).toBeGreaterThanOrEqual(4.5)
  })

  it("hero .h-field stays findable across all four times of day and on focus", () => {
    const bt = (n) => tokenFrom(brandCss, n)
    const edges = { pagi: bt("slate"), siang: bt("slate"), sore: bt("body"), malam: bt("field-edge") }
    for (const [day, edge] of Object.entries(edges)) {
      expect(contrast(edge, "#ffffff"), `${day} edge on white`).toBeGreaterThanOrEqual(3)
      expect(contrast(edge, groundOf(day)), `${day} edge on ground`).toBeGreaterThanOrEqual(3)
      for (const stop of skyStops(day)) {
        if (day === "malam") expect(contrast("#ffffff", stop), `malam fill on ${stop}`).toBeGreaterThanOrEqual(3)
        else expect(contrast(edge, stop), `${day} edge on ${stop}`).toBeGreaterThanOrEqual(3)
      }
    }
    expect(contrast(bt("slate"), "#ffffff")).toBeGreaterThanOrEqual(4.5)
    expect(contrast(bt("action"), "#ffffff")).toBeGreaterThanOrEqual(3)
  })

  it("mini-site fields match DEC-371 contrast on white, tile, tint and own fills", () => {
    const mt = (n) => tokenFrom(miniCss, n)
    for (const under of ["#ffffff", mt("tile"), mt("tint"), mt("field")]) expect(contrast(mt("field-edge"), under), `edge on ${under}`).toBeGreaterThanOrEqual(3)
    for (const under of ["#ffffff", mt("field-invalid")]) expect(contrast(mt("danger"), under), `danger on ${under}`).toBeGreaterThanOrEqual(3)
    expect(contrast(mt("ac"), "#ffffff")).toBeGreaterThanOrEqual(3)
    for (const fill of ["field", "field-hover", "field-off", "field-invalid"]) expect(contrast(mt("ph"), mt(fill)), `ph on ${fill}`).toBeGreaterThanOrEqual(4.5)
  })

  it("all six SITUS_COLORS presets, open/closed pills and yellow marker meet WCAG AA (DEC-387)", () => {
    const mt = (n) => tokenFrom(miniCss, n)
    const block = /export const SITUS_COLORS = \{([\s\S]*?)\} as const/.exec(situsSrc)[1]
    const presets = [...block.matchAll(/(\w+):\s*\{\s*label:\s*"[^"]+",\s*ac:\s*"(#[0-9a-f]{6})",\s*dark:\s*"(#[0-9a-f]{6})",\s*tint:\s*"(#[0-9a-f]{6})"\s*\}/gi)]
    expect(presets.length).toBe(6)
    for (const [, key, ac, dark, tint] of presets) {
      expect(contrast("#ffffff", ac), `${key} white on ac`).toBeGreaterThanOrEqual(4.5)
      expect(contrast("#ffffff", dark), `${key} white on dark`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(ac, "#ffffff"), `${key} ac on white`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(ac, mt("tile")), `${key} ac on tile`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(ac, tint), `${key} ac on tint`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(mt("field-edge"), tint), `${key} field-edge on tint`).toBeGreaterThanOrEqual(3)
      expect(contrast(mt("ink"), tint), `${key} ink on tint`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(mt("body"), tint), `${key} body on tint`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(mt("open-fg"), mt("open-bg")), "open pill").toBeGreaterThanOrEqual(4.5)
    expect(contrast(mt("closed-fg"), mt("closed-bg")), "closed pill").toBeGreaterThanOrEqual(4.5)
    expect(contrast(mt("ink"), mt("mk")), "yellow marker").toBeGreaterThanOrEqual(4.5)
  })
})
