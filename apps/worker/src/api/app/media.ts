// Upload a photo or file, and read it back through a signed link.
import { AppError, ok } from "../../http/envelope"
import { LOGO_MAX_BYTES, MEDIA_MAX_BYTES, MEDIA_PURPOSES, MEDIA_TYPES, mediaKeyFor, OWNER_MEDIA, PHOTO_MAX_BYTES, QRIS_MAX_BYTES, signMediaUrl, sniffType, verifyMediaSignature, type MediaPurpose } from "../../media"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type Route, now } from "./context"

export function mountMedia(r: Route): void {
  // Media (TASK-302): upload into `t/<tenant>/…`, read through a short-lived signed URL bound to the tenant.
  r("POST", "/media", "app_member", "self", async (c) => {
    const m = c.get("membership")!
    const purpose = c.req.query("purpose") as MediaPurpose
    if (!MEDIA_PURPOSES.includes(purpose)) throw new AppError(422, "INVALID_PURPOSE", "Jenis berkas tidak dikenal.")
    if (OWNER_MEDIA.includes(purpose) && m.role !== "gerai_admin") throw new AppError(403, "FORBIDDEN", purpose === "qris" ? "QRIS gerai hanya bisa diganti pemilik." : purpose === "photo" ? "Foto situs gerai hanya bisa diganti pemilik." : "Logo gerai hanya bisa diganti pemilik.")
    const max = purpose === "qris" ? QRIS_MAX_BYTES : purpose === "logo" ? LOGO_MAX_BYTES : purpose === "photo" ? PHOTO_MAX_BYTES : MEDIA_MAX_BYTES
    const tooLarge = () => new AppError(413, "FILE_TOO_LARGE", `Ukuran berkas maksimal ${max / 1024 / 1024} MB.`)
    if (Number(c.req.header("content-length") ?? "0") > max) throw tooLarge()
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    if (bytes.byteLength === 0) throw new AppError(422, "EMPTY_FILE", "Berkas kosong.")
    if (bytes.byteLength > max) throw tooLarge()
    const type = sniffType(bytes)
    if (!type) throw new AppError(415, "UNSUPPORTED_FILE", "Hanya foto JPG, PNG, WEBP atau PDF.")
    if (purpose === "qris" && !type.startsWith("image/")) throw new AppError(415, "UNSUPPORTED_FILE", "QRIS harus berupa gambar JPG, PNG atau WEBP.")
    if (purpose === "logo" && !type.startsWith("image/")) throw new AppError(415, "UNSUPPORTED_FILE", "Logo gerai harus berupa gambar JPG, PNG atau WEBP.")
    if (purpose === "photo" && !type.startsWith("image/")) throw new AppError(415, "UNSUPPORTED_FILE", "Foto harus berupa gambar JPG, PNG atau WEBP.")
    const id = crypto.randomUUID()
    const key = mediaKeyFor(m.tenantId, purpose, id, MEDIA_TYPES[type]!)
    await c.env.BUCKET.put(key, bytes, { httpMetadata: { contentType: type }, customMetadata: { tenant: m.tenantId } })
    const reg = await vaultFor(c.env, m.tenantId).registerMedia(m.tenantId, { key, purpose, contentType: type, sizeBytes: bytes.byteLength, uploadedBy: c.get("session").user.id })
    if (!reg.ok) {
      await c.env.BUCKET.delete(key)
      throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    }
    return ok({ id: reg.value, url: await signMediaUrl(c.env.KEK_SECRET, m.tenantId, reg.value, now()) }, 201)
  })
  r("GET", "/media/:id", "app_member", "self", async (c) => {
    const m = c.get("membership")!
    const id = c.req.param("id") ?? ""
    const valid = await verifyMediaSignature(c.env.KEK_SECRET, m.tenantId, id, Number(c.req.query("exp")), c.req.query("sig") ?? "", now())
    if (!valid) throw new AppError(403, "MEDIA_LINK_EXPIRED", "Tautan berkas sudah kedaluwarsa. Muat ulang halaman.")
    const k = await vaultFor(c.env, m.tenantId).mediaKey(m.tenantId, id)
    if (!k.ok || !k.value || !k.value.key.startsWith(`t/${m.tenantId}/`)) throw new AppError(404, "NOT_FOUND", "Berkas tidak ditemukan.")
    const obj = await c.env.BUCKET.get(k.value.key)
    if (!obj) throw new AppError(404, "NOT_FOUND", "Berkas tidak ditemukan.")
    return new Response(obj.body, { headers: { "content-type": k.value.contentType, "cache-control": "private, max-age=300", "x-content-type-options": "nosniff", "content-disposition": "inline" } })
  })
}
