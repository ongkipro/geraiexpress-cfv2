// What the Surat Jalan RPCs of the vault do (TASK-403, spec 04 §1).
import type { PickupOp, PickupValue, VaultResult } from "../types"
import type { VaultHost } from "../core/host"
import { batchView, handover as handoverBatch, listBatches as listPickupBatches, openBatch as openPickupBatch, pickupQueue, scan as scanParcel, undoHandover, unscan as unscanParcel, type BatchView, type PickupError } from "./index"

export async function pickupOp(host: VaultHost, tenantId: string, actorId: string, op: PickupOp): Promise<{ ok: true; value: PickupValue } | { ok: false; error: PickupError }> {
  const sql = host.storage.sql
  const now = Date.now()
  const media = (id: string | null, purpose: string) => (id && /^[0-9a-f-]{36}$/.test(id) ? (sql.exec<{ r2_key: string }>("SELECT r2_key FROM media_objects WHERE id = ? AND purpose = ?", id, purpose).toArray()[0]?.r2_key ?? null) : null)
  const out = host.storage.transactionSync((): { ok: true; value: PickupValue } | { ok: false; error: PickupError } => {
    switch (op.op) {
      case "queue":
        return { ok: true, value: { kind: "queue", groups: pickupQueue(sql, now) } }
      case "history":
        return { ok: true, value: { kind: "history", ...listPickupBatches(sql, op.page) } }
      case "open": {
        const exists = sql.exec("SELECT 1 FROM shipments WHERE courier_code = ? LIMIT 1", op.courier).toArray().length
        if (!exists) return { ok: false, error: { status: 404, code: "COURIER_NOT_FOUND", message: "Belum ada kiriman untuk ekspedisi ini." } }
        const b = openPickupBatch(sql, tenantId, op.courier, actorId, now)
        return { ok: true, value: { kind: "batch", batch: batchView(sql, b.id)! } }
      }
      case "view": {
        const v = batchView(sql, op.batchId)
        return v ? { ok: true, value: { kind: "batch", batch: v } } : { ok: false, error: { status: 404, code: "BATCH_NOT_FOUND", message: "Surat Jalan tidak ditemukan." } }
      }
      case "scan": {
        const r = scanParcel(sql, op.batchId, op.code, actorId, now)
        if (!r.ok) return r
        if (r.value.result === "blocked") host.audit(tenantId, now, "user", actorId, "pickup.scan_blocked", { batchId: op.batchId, code: r.value.code, slug: r.value.slug })
        return { ok: true, value: { kind: "scan", scan: r.value, batch: batchView(sql, op.batchId)! } }
      }
      case "unscan": {
        const r = unscanParcel(sql, op.batchId, op.slug)
        return r.ok ? { ok: true, value: { kind: "batch", batch: batchView(sql, op.batchId)! } } : r
      }
      case "handover": {
        const sig = media(op.signatureId, "signature")
        const photo = media(op.photoId, "evidence")
        const r = handoverBatch(sql, op.batchId, { driverName: op.driverName, driverPhone: op.driverPhone, vehicleNo: op.vehicleNo, signatureKey: sig, photoKey: photo, mode: op.mode, actorId, shown: op.shown }, now)
        if (!r.ok) return r
        host.audit(tenantId, now, "user", actorId, `pickup.${op.mode}`, { batchId: op.batchId, handed: r.value.handed })
        return { ok: true, value: { kind: "batch", batch: batchView(sql, op.batchId)! } }
      }
      case "undo": {
        if (op.role !== "gerai_admin") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik gerai yang bisa membatalkan serah terima paket." } }
        const r = undoHandover(sql, op.slug, op.reason, now)
        if (!r.ok) return r
        host.audit(tenantId, now, "user", actorId, "pickup.handover_undone", { slug: op.slug, batchId: r.value.batchId, reason: r.value.reason })
        return { ok: true, value: { kind: "undone", slug: op.slug } }
      }
    }
  })
  if (out.ok && (op.op === "handover" || op.op === "undo")) await host.armOutbox() // the new status goes to `shipment_index`
  return out
}

/** Surat Jalan data for the PDF (recipient initials only). */
export function manifestData(host: VaultHost, batchId: string): VaultResult<{ batch: BatchView; outlet: { name: string; address: string | null; phone: string | null } } | null> {
  const sql = host.storage.sql
  const v = batchView(sql, batchId)
  if (!v) return { ok: true, value: null }
  const o = sql.exec<{ name: string; street_address: string | null; subdistrict_name: string | null; whatsapp: string | null; pic_phone: string | null }>("SELECT name, street_address, subdistrict_name, whatsapp, pic_phone FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
  return { ok: true, value: { batch: v, outlet: { name: o?.name ?? "Gerai", address: [o?.street_address, o?.subdistrict_name].filter(Boolean).join(", ") || null, phone: o?.whatsapp ?? o?.pic_phone ?? null } } }
}
