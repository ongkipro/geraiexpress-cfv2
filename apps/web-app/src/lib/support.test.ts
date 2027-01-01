import { describe, expect, it } from "vitest"
import { supportLink } from "./support"

const tenant = { name: "Gerai Contoh & Co", slug: "contoh" }
const wa = { whatsapp: "6281200000000", email: "tolong@contoh.test" }
const text = (href: string) => new URL(href).searchParams.get("text")

describe("Hubungi Bantuan", () => {
  it("WhatsApp opens with the gerai, and the INV where there is one", () => {
    const link = supportLink(wa, tenant)
    expect(link.href).toMatch(/^https:\/\/wa\.me\/6281200000000\?text=/)
    expect(link).toMatchObject({ target: "_blank", rel: "noopener noreferrer" })
    expect(text(link.href)).toBe("Halo GeraiExpress, saya dari Gerai Contoh & Co (contoh). Kendala: ")
    expect(text(supportLink(wa, tenant, "k2k2k2k").href)).toBe("Halo GeraiExpress, saya dari Gerai Contoh & Co (contoh). INV K2K2K2K. Kendala: ")
  })
  it("without a WhatsApp number it stays the support email", () => {
    expect(supportLink({ whatsapp: null, email: "tolong@contoh.test" }, tenant, "k2k2k2k")).toEqual({ href: "mailto:tolong@contoh.test" })
    expect(supportLink(null, tenant)).toEqual({ href: "mailto:bantuan@geraiexpress.com" })
  })
})
