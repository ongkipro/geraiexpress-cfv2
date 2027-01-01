// Preview and print labels and receipts, and list what still has to be printed.
import { AppError, ok } from "../../http/envelope"
import { escposBytes, labelPage, labelSvg, packedPdf, proofPage, receiptLines, renderSvg, rollLines, rollText } from "@gx/thermal-print"
import { signMediaUrl } from "../../media"
import { vaultFor } from "../../do/gerai-vault/stub"
import { isDemoTenantSlug } from "../../demo/constants"
import { type Route, now, body, vaultErr, askedPeriod, trackingHost } from "./context"

export function mountPrint(r: Route): void {
  // Printing (TASK-306, DEC-224, DEC-229): exact-size PDFs (PC-first), 58 mm ESC/POS bytes, bulk ≤ 50. The first
  // print records `first_printed_at`; reprints need a reason (audited). Label data comes from immutable snapshots.
  const FORMATS = ["label_10x15_with_stub", "label_10x10", "label_10x15", "roll_58mm"] as const
  r("GET", "/print/settings", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const vault = vaultFor(c.env, m.tenantId)
    const [r, s] = await Promise.all([vault.printSettings(m.tenantId), vault.settingsView(m.tenantId)])
    if (!r.ok) return vaultErr(r)
    const logoId = s.ok ? s.value.profile?.logoMediaId ?? null : null
    const logoUrl = logoId ? await signMediaUrl(c.env.KEK_SECRET, m.tenantId, logoId, now()) : null
    return ok({ ...r.value, logoUrl, whatsapp: s.ok ? s.value.profile?.whatsapp ?? null : null })
  })
  // The PDF is the body, so why an INV was skipped travels in a header: each text once with its INVs, URI-encoded.
  const refusedDetail = (list: Array<{ slug: string; message: string }>) => {
    const by = new Map<string, string[]>()
    for (const x of list) by.set(x.message, [...(by.get(x.message) ?? []), x.slug])
    return encodeURIComponent(JSON.stringify([...by].map(([message, slugs]) => ({ message, slugs }))))
  }
  r("POST", "/print", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const slugs = Array.isArray(b.slugs) ? [...new Set((b.slugs as unknown[]).filter((x): x is string => typeof x === "string" && /^[0-9a-hjkmnp-tv-z]{7}$/.test(x)))] : []
    const format = (FORMATS as readonly string[]).includes(String(b.format)) ? (b.format as (typeof FORMATS)[number]) : "label_10x15_with_stub"
    const preview = b.preview === true
    // `part: "proof"` = the sender's stub (100×50 mm) or 58 mm receipt alone, for a paid INV; audited, never counted as a print.
    const proof = b.part === "proof"
    const vault = vaultFor(c.env, m.tenantId)
    const r = await vault.preparePrint(m.tenantId, { slugs, reason: typeof b.reason === "string" ? b.reason : undefined, actorId: c.get("session").user.id, trackingHost: await trackingHost(c), record: !preview && !isDemoTenantSlug(m.tenantSlug), proof })
    if (!r.ok) return vaultErr(r)
    if (r.value.items.length === 0) throw new AppError(409, r.value.refused[0]?.code ?? "NOTHING_TO_PRINT", r.value.refused[0]?.message ?? "Tidak ada label yang bisa dicetak.")
    // Attach uploaded outlet logo (when present and non-dropship) so both SVG preview and 100 mm PDF show the gerai mark.
    if (format !== "roll_58mm" && !proof && r.value.items.some((it) => it.outlet !== null)) {
      const logoRef = await vault.minisiteLogo(m.tenantId).catch(() => null)
      if (logoRef?.ok && logoRef.value) {
        const obj = await c.env.BUCKET.get(logoRef.value.key).catch(() => null)
        if (obj) {
          const bytes = new Uint8Array(await obj.arrayBuffer())
          const ct = logoRef.value.contentType
          const isJpeg = ct === "image/jpeg" || ct === "image/jpg"
          let dataUrl: string | null = null
          if (b.as === "svg") {
            let bin = ""
            for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
            dataUrl = `data:${ct};base64,${btoa(bin)}`
          }
          for (const it of r.value.items) {
            if (it.outlet) {
              if (dataUrl) it.outlet.logoDataUrl = dataUrl
              if (isJpeg) it.outlet.logoJpeg = bytes
            }
          }
        }
      }
    }
    if (format === "roll_58mm") {
      const roll = proof ? receiptLines : rollLines
      if (b.as === "text") return ok({ lines: r.value.items.map((d) => rollText(d, roll(d))), styled: r.value.items.map(roll), refused: r.value.refused })
      const bytes = new Uint8Array(r.value.items.flatMap((d) => [...escposBytes(roll(d), b.density === "tebal" ? "tebal" : "normal")]))
      return new Response(bytes, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-refused": String(r.value.refused.length) } })
    }
    if (b.as === "svg") {
      const svg = proof ? renderSvg(proofPage(r.value.items[0]!)) : labelSvg(r.value.items[0]!, format)
      return new Response(svg, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "no-store", "x-refused": String(r.value.refused.length) } })
    }
    const pdf = await packedPdf(r.value.items.map((d) => (proof ? proofPage(d) : labelPage(d, format))))
    return new Response(pdf, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${proof ? "bukti" : "label"}-${slugs.length === 1 ? slugs[0] : "massal"}.pdf"`, "cache-control": "no-store", "x-refused": String(r.value.refused.length), ...(r.value.refused.length ? { "x-refused-detail": refusedDetail(r.value.refused) } : {}) } })
  })
  r("GET", "/print/list", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const status = c.req.query("status") === "sudah" ? "sudah" : c.req.query("status") === "semua" ? "semua" : "belum"
    const courier = c.req.query("courier") || null
    // No period in the URL = all time: an old label that was never printed must still show up.
    const period = askedPeriod(c, now())
    const pick = (c.req.query("pilih") ?? "").split(",").filter((x) => /^[0-9a-z]{7}$/.test(x)).slice(0, 50)
    const r = await vaultFor(c.env, m.tenantId).printableList(m.tenantId, { status, courier, fromMs: period?.fromMs ?? null, toMs: period?.toMs ?? null, pick })
    if (!r.ok) return vaultErr(r)
    return ok(r.value)
  })
}
