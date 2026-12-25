// What the Meja Retur RPCs of the vault do (TASK-404, spec 04 §2), and where Mengantar sends returns to (ADR-0005).
import { MengantarError } from "@gx/mengantar-sdk"
import { publicClient } from "../../../mengantar/factory"
import { raiseWaiting, settleWaiting } from "../../../notifications"
import { claimUnfiled } from "../exceptions"
import { codOutcomeOf } from "../status"
import { accessRefusal, keyRefusal } from "../core/refusals"
import type { ReturnsOp, ReturnsValue, VaultResult } from "../types"
import type { VaultHost } from "../core/host"
import { changeCondition as changeReturnCondition, closeElsewhere, desk as returnDesk, findForIntake, handback as returnHandback, intake as returnIntake, issueCode as issueReturnCode, RETURN_OFF_ACTION, returnsElsewhereHint, type ReturnError } from "./index"

/** Whether Mengantar returns this gerai's parcels to another address (read live); null = unknown. */
export async function returnsElsewhere(host: VaultHost, tenantId: string): Promise<VaultResult<boolean | null>> {
  const id = host.registeredContact()?.address_id
  const key = id ? await host.sellerKey(tenantId) : null
  if (!id || !key) return { ok: true, value: null }
  return { ok: true, value: await publicClient(host.env, key.key, tenantId).returnsElsewhere(id).catch(() => null) }
}

/** Meja Retur banner: may a return of JNE, SiCepat, SAP or SPX arrive somewhere else? An unknown answer is `false`. */
export async function returnsNotice(host: VaultHost, tenantId: string, now: number): Promise<VaultResult<boolean>> {
  const hint = returnsElsewhereHint(host.storage.sql, now)
  const id = host.registeredContact()?.address_id
  if (hint !== "ask" || !id) return { ok: true, value: hint === "yes" }
  if (!host.returnsRead || host.returnsRead.id !== id || now - host.returnsRead.at > 10 * 60_000) {
    host.returnsRead = { at: now, id, value: host.returnsElsewhere(tenantId).then((r) => (r.ok ? r.value : null)) }
  }
  return { ok: true, value: (await host.returnsRead.value) === true }
}

/**
 * `Kembalikan Retur ke Gerai` (owner): the default outlet's pickup address takes returns again (ADR-0005). The app
 * never sets another return address. An unknown outcome is read back; when that fails too, the audit row is still
 * written, so the desk keeps warning about parcels that may carry the old address.
 */
export async function returnAddressOff(host: VaultHost, tenantId: string, actorId: string): Promise<{ ok: true; value: true } | { ok: false; error: { status: number; code: string; message: string } }> {
  // It only counts for orders created afterwards, which a restricted seller has none of.
  if (host.restricted()) return { ok: false, error: keyRefusal("KEY_REJECTED") }
  const id = host.registeredContact()?.address_id
  const key = id ? await host.sellerKey(tenantId) : null
  if (!id || !key) return { ok: false, error: { status: 409, code: "NO_PICKUP_ADDRESS", message: "Alamat jemput gerai belum terdaftar di Mengantar." } }
  const client = publicClient(host.env, key.key, tenantId)
  const log = (outcome: "off" | "unknown") => host.audit(tenantId, Date.now(), "user", actorId, RETURN_OFF_ACTION, { outcome })
  const failed = { ok: false as const, error: { status: 502, code: "RETURN_ADDRESS_FAILED", message: "Belum bisa diubah. Coba lagi." } }
  try {
    await client.disableReturnAddress(id)
  } catch (err) {
    const access = accessRefusal(err)
    if (access) return { ok: false, error: { status: 409, ...access } }
    if (!(err instanceof MengantarError) || !err.ambiguous) return failed
    const elsewhere = await client.returnsElsewhere(id).catch(() => null)
    if (elsewhere === null) log("unknown")
    if (elsewhere !== false) return failed
  }
  log("off")
  return { ok: true, value: true }
}

export async function returnsOp(host: VaultHost, tenantId: string, actor: { userId: string; role: "gerai_admin" | "cashier" }, op: ReturnsOp): Promise<{ ok: true; value: ReturnsValue } | { ok: false; error: ReturnError }> {
  const sql = host.storage.sql
  const now = Date.now()
  if (op.op === "desk") return { ok: true, value: { kind: "desk", ...returnDesk(sql, now, op.page, op.pageSize) } }
  const photoOf = (id: string | null) => (id && /^[0-9a-f-]{36}$/.test(id) ? (sql.exec<{ r2_key: string }>("SELECT r2_key FROM media_objects WHERE id = ? AND purpose IN ('return_photo','evidence')", id).toArray()[0]?.r2_key ?? null) : null)
  if (op.op === "condition") {
    return host.storage.transactionSync((): { ok: true; value: ReturnsValue } | { ok: false; error: ReturnError } => {
      const r = changeReturnCondition(sql, { slug: op.slug, condition: op.condition, photoKey: photoOf(op.photoId), note: op.note })
      if (!r.ok) return r
      host.audit(tenantId, now, "user", actor.userId, "return.condition_changed", r.value)
      // Newly damaged asks for a claim, as at intake; back to Baik may leave nothing to claim.
      if (r.value.from === "baik" && r.value.to !== "baik" && claimUnfiled(sql, op.slug)) raiseWaiting(sql, tenantId, "claim_waiting", now)
      else settleWaiting(sql, "claim_waiting")
      return { ok: true, value: { kind: "condition", slug: op.slug, condition: r.value.to } }
    })
  }
  if (op.op === "elsewhere") {
    if (actor.role !== "gerai_admin") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik gerai yang bisa menutup retur ini." } }
    return host.storage.transactionSync((): { ok: true; value: ReturnsValue } | { ok: false; error: ReturnError } => {
      const r = closeElsewhere(sql, op.slug, op.reason, now)
      if (!r.ok) return r
      host.audit(tenantId, now, "user", actor.userId, "return.closed_elsewhere", { slug: op.slug, reason: r.value.reason })
      return { ok: true, value: { kind: "closed_elsewhere", slug: op.slug } }
    })
  }
  if (op.op === "intake") {
    const photo = photoOf(op.photoId)
    const { r, refusedCodBy } = host.storage.transactionSync(() => {
      const before = findForIntake(sql, op.code)
      const r = returnIntake(sql, tenantId, { code: op.code, condition: op.condition, photoKey: photo, note: op.note, actorId: actor.userId }, now)
      // The parcel came back before Mengantar reported it: this scan is the terminal COD outcome, and the later
      // provider return finds a terminal status and does not count again (spec 01 §2.6).
      const cod = r.ok && before && codOutcomeOf(before.status) === null ? sql.exec<{ id: string | null; mode: string | null }>("SELECT recipient_contact_id AS id, cod_fee_mode AS mode FROM shipments WHERE slug = ?", before.slug).one() : null
      return { r, refusedCodBy: cod?.mode && cod.mode !== "none" ? cod.id : null }
    })
    if (!r.ok) return r
    if (refusedCodBy) await host.recordRecipientCodOutcome(tenantId, refusedCodBy, "rts", now)
    // The true sender is revealed for the WhatsApp notice: always audited (ADR-0005).
    const s = sql.exec<{ true_sender_json: string | null; mask_preset: string | null; awb_number: string | null }>("SELECT true_sender_json, mask_preset, awb_number FROM shipments WHERE slug = ?", r.value.slug).one()
    host.storage.transactionSync(() => {
      host.audit(tenantId, now, "user", actor.userId, "return.intake", { slug: r.value.slug })
      raiseWaiting(sql, tenantId, "return_waiting", now)
      if (op.condition !== "baik" && claimUnfiled(sql, r.value.slug)) raiseWaiting(sql, tenantId, "claim_waiting", now)
      else settleWaiting(sql, "claim_waiting") // a parcel reported lost is here after all
      host.audit(tenantId, now, "user", actor.userId, "true_sender_reveal", { slug: r.value.slug, reason: "Meja Retur", preset: s.mask_preset })
    })
    await host.armOutbox()
    const sender = s.true_sender_json ? (JSON.parse(s.true_sender_json) as { name: string; phone: string; brand?: string | null }) : null
    return { ok: true, value: { kind: "intake", slug: r.value.slug, conflict: r.value.conflict, sender: sender ? { name: sender.name, phone: sender.phone, brand: sender.brand ?? null } : null, awb: s.awb_number } }
  }
  if (op.op === "code") {
    const r = await issueReturnCode(sql, op.slug, now)
    if (!r.ok) return r
    host.storage.transactionSync(() => host.audit(tenantId, now, "user", actor.userId, "return.code_issued", { slug: op.slug }))
    return { ok: true, value: { kind: "code", code: r.value.code } }
  }
  const r = await returnHandback(sql, { slug: op.slug, code: op.code, override: op.override, role: actor.role, actorId: actor.userId, storage: host.storage }, now)
  if (!r.ok) return r
  host.storage.transactionSync(() => host.audit(tenantId, now, "user", actor.userId, "return.handback", { slug: op.slug, method: r.value.method }))
  settleWaiting(sql, "return_waiting")
  await host.armOutbox()
  return { ok: true, value: { kind: "handback", method: r.value.method } }
}

/** Storage key of the photo taken at Meja Retur, for the Worker to stream; it never leaves the Worker. */
export function returnPhotoKey(host: VaultHost, slug: string): VaultResult<string | null> {
  return { ok: true, value: host.storage.sql.exec<{ k: string | null }>("SELECT photo_r2_key AS k FROM return_intakes WHERE slug = ?", slug).toArray()[0]?.k ?? null }
}
