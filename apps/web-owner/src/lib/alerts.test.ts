import { describe, expect, it } from "vitest"
import { alertCount, alertTarget, alertText } from "./alerts"

const scope = (slug: string | null) => ({ slug, name: slug, host: null })

describe("alert words and targets", () => {
  it("a refused key of one gerai opens that gerai; several or a deleted one open the directory", () => {
    expect(alertTarget({ base: "seller_key_rejected", scopes: [scope("contoh")] }).to).toBe("/gerai/contoh")
    expect(alertTarget({ base: "seller_key_rejected", scopes: [scope("contoh"), scope("lain")] })).toMatchObject({ to: "/gerai", search: { tab: "direktori" } })
    expect(alertTarget({ base: "seller_key_rejected", scopes: [scope(null)] }).to).toBe("/gerai")
  })
  it("each kind opens the page that handles it", () => {
    const to = (base: string) => alertTarget({ base, scopes: [] })
    expect(to("public_api_auth_spike")).toMatchObject({ to: "/sistem", hash: "api-mengantar" })
    expect(to("tenant_recovery")).toMatchObject({ to: "/gerai", search: { tab: "direktori", status: "pemulihan" } })
    expect(to("public_api_issue_volume_spike").to).toBe("/pengawasan")
    expect(to("mengantar_base_discount_changed")).toMatchObject({ to: "/tarif", search: { tab: "kebijakan" } })
    for (const k of ["partner_api_redirect", "partner_api_deactivated", "area_search_key_missing"]) expect(to(k)).toMatchObject({ to: "/sistem", search: { tab: "mengantar" } })
  })
  it("an alert whose message never arrived says that, not `0 kali`", () => {
    expect([alertCount(0), alertCount(1200)]).toEqual(["pesan gagal dikirim", "1.200 kali"])
  })
  it("a drill says so; an unknown key never shows its code", () => {
    expect(alertText({ base: "relay_down", drill: true })).toBe("Uji alert: Relay Partner tidak terjangkau")
    expect(alertText({ base: "konsol", drill: true })).toBe("Uji kirim dari konsol")
    expect(alertText({ base: "kunci_baru", drill: false })).toBe("Peringatan sistem")
  })
})
