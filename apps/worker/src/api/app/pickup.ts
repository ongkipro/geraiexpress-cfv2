// Scan parcels into a pickup, hand them to the courier and print the Surat Jalan.
import { AppError, ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import { initials, suratJalanPdf } from "@gx/thermal-print"
import type { GeraiVaultDO } from "../../do/gerai-vault"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, body, withoutStorageKeys, slugParam, vaultErr, pageParam, evidence } from "./context"

const COURIER_NAMES: Record<string, string> = { JT: "J&T", JNE: "JNE", SiCepat: "SiCepat", Sap: "SAP Express", iDexpress: "iDexpress", lion: "Lion Parcel", anteraja: "Anteraja", pos: "Pos Indonesia", spx: "SPX", ninja: "Ninja Xpress" }

export function mountPickup(r: Route): void {
  // Pickup & Manifest / Surat Jalan (TASK-403, spec 04 §1): Kasir and owner; scans and handover run in the object.
  const pickup = async (c: AppCtx, op: Parameters<GeraiVaultDO["pickupOp"]>[2]) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).pickupOp(m.tenantId, c.get("session").user.id, op)
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, withoutStorageKeys(r.value)))
  }
  const batchId = (c: AppCtx) => {
    const v = c.req.param("batch") ?? ""
    if (!/^[0-9a-f-]{36}$/.test(v)) throw new AppError(404, "BATCH_NOT_FOUND", "Surat Jalan tidak ditemukan.")
    return v
  }
  r("GET", "/pickup", "app_member", "role", (c) => pickup(c, { op: "queue" }))
  r("GET", "/pickup/history", "app_member", "role", (c) => pickup(c, { op: "history", page: pageParam(c) }))
  r("POST", "/pickup/open", "app_member", "role", async (c) => pickup(c, { op: "open", courier: String((await body(c)).courier ?? "").slice(0, 20) }))
  r("GET", "/pickup/:batch", "app_member", "role", (c) => pickup(c, { op: "view", batchId: batchId(c) }))
  r("POST", "/pickup/:batch/scan", "app_member", "role", async (c) => pickup(c, { op: "scan", batchId: batchId(c), code: String((await body(c)).code ?? "").slice(0, 60) }))
  r("POST", "/pickup/:batch/unscan", "app_member", "role", async (c) => pickup(c, { op: "unscan", batchId: batchId(c), slug: String((await body(c)).slug ?? "").slice(0, 7) }))
  r("POST", "/pickup/:batch/handover", "app_member", "role", async (c) => {
    const b = await body(c)
    return pickup(c, { op: "handover", batchId: batchId(c), driverName: b.driverName, driverPhone: b.driverPhone, vehicleNo: b.vehicleNo, signatureId: typeof b.signatureId === "string" ? b.signatureId : null, photoId: typeof b.photoId === "string" ? b.photoId : null, mode: b.mode === "dropped_at_branch" ? "dropped_at_branch" : "handed_over" })
  })
  r("POST", "/shipments/:slug/still-here", "app_owner", "role", async (c) => pickup(c, { op: "undo", slug: slugParam(c), reason: (await body(c)).reason, role: c.get("membership")!.role }))
  // The handover evidence the courier left (spec 04 §1.4): the on-screen signature or the photo of the signed paper.
  r("GET", "/pickup/:batch/bukti/:jenis", "app_member", "none", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).pickupOp(m.tenantId, c.get("session").user.id, { op: "view", batchId: batchId(c) })
    if (!r.ok) return vaultErr(r)
    const v = r.value.kind === "batch" ? r.value.batch : null
    const jenis = c.req.param("jenis")
    return evidence(c, (jenis === "tanda-tangan" ? v?.signature_r2_key : jenis === "foto" ? v?.signed_manifest_photo_r2_key : null) ?? null, "Bukti serah terima tidak ditemukan.")
  })
  r("GET", "/pickup/:batch/surat-jalan.pdf", "app_member", "none", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).manifestData(m.tenantId, batchId(c))
    if (!r.ok) return vaultErr(r)
    if (!r.value) throw new AppError(404, "BATCH_NOT_FOUND", "Surat Jalan tidak ditemukan.")
    const v = r.value.batch
    const fmt = (ms: number) => `${new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms)} WIB`
    const pdf = suratJalanPdf({
      outlet: r.value.outlet,
      courierName: COURIER_NAMES[v.courier_code] ?? v.courier_code,
      batchId: v.id,
      handedOverAt: v.handed_over_at === null ? null : fmt(v.handed_over_at),
      printedAt: fmt(Date.now()),
      driver: { name: v.driver_name, phone: v.driver_phone, vehicleNo: v.driver_vehicle_no },
      signed: v.signature_r2_key ? "screen" : v.signed_manifest_photo_r2_key ? "paper" : null,
      mode: v.status === "dropped_at_branch" ? "dropped_at_branch" : "handed_over",
      items: v.items.map((i) => ({ inv: i.slug, awb: i.awb ?? "-", recipientInitials: initials(i.recipient), weightGram: i.weight_gram, undone: i.undone_at !== null })),
    })
    return new Response(pdf, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="surat-jalan-${v.courier_code}.pdf"`, "cache-control": "no-store" } })
  })
}
