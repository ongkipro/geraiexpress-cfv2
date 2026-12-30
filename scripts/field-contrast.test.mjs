import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("../apps/web-app/src/styles/theme.css", import.meta.url), "utf8")
const token = (name) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})\\b`, "i").exec(css)[1]
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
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
})
