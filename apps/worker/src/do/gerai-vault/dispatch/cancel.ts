// Cancelling an INV before pickup (spec 03 §1.1): `DELETE /order`, then the read-back decides (DEC-284).
import { readConnection } from "../connection"
import { publicClient } from "../../../mengantar/factory"
import { releaseApiSpend } from "../api-spend"
import type { Courier, OrderItem } from "@gx/mengantar-sdk"
import { redactString } from "@gx/telemetry"
import { latestQuote, outcomeOf, recordOutcome, type DispatchError } from "./index"
import { ACCESS_COPY, isAccessCode } from "./cause"
import { WIB_OFFSET_MS } from "@gx/domain/period"
import { isReportedLost } from "../exceptions"
import { movedByCourier, readShipment, setDispatchStatus, settleMovedCancel, type ShipmentRow } from "../status"
import type { VaultHost } from "../core/host"
import { accessRefusal, keyRefusal } from "../core/refusals"
import { codOf, fencePaidBatch, recordRefused, cancelUnknown } from "./read-back"
import type { VaultRefusal } from "../types"

/** Anteraja deletes an order only 5 minutes after it was created (delete-orders). */
const ANTERAJA_CANCEL_AFTER_MS = 5 * 60_000
/** Mengantar statuses in which an order can still be deleted (delete-orders); any other one is past pickup. */
const DELETABLE = ["", "ACTIVE", "ERROR", "PENDING PICKUP", "PICKUP FAILED", "PICKUP_FAILED_API"]

/**
 * Cancel before pickup (spec 03 §1.1): a paid INV needs its payment voided first; issued orders go through
 * `DELETE /order`. Only `deletedCount` proves the delete; anything else is read back by order number, which answers a
 * deleted order with `isDeleted: true` or not at all (`getOrder` gives null for both): after an attempted delete that is
 * the proof (unknown → `cancel_unknown`).
 */
export async function cancelShipment(host: VaultHost, tenantId: string, slug: string, actorId: string, reason: string, now: number): Promise<{ ok: true; value: { state: string } } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
  await host.adoptInterrupted(now)
  const s = readShipment(host.storage.sql, slug) as (ShipmentRow & { dispatch_state: string; mengantar_batch_object_id: string | null }) | null
  // Nothing to do at Mengantar: no turn needed.
  if (!s || s.dispatch_state === "cancelled") return cancelOwned(host, tenantId, slug, actorId, reason, now)
  const batch = s.mengantar_batch_object_id ?? slug
  const busy = host.takeTurn("cancel", batch)
  if (busy) return { ok: false, error: busy }
  try {
    return await cancelOwned(host, tenantId, slug, actorId, reason, now)
  } finally {
    host.dispatching.delete(`cancel:${batch}`)
  }
}

async function cancelOwned(host: VaultHost, tenantId: string, slug: string, actorId: string, reason: string, now: number): ReturnType<typeof cancelShipment> {
  const sql = host.storage.sql
  const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; counter_payment_status: string; mengantar_order_code: string | null; mengantar_order_item_id: string | null; mengantar_batch_object_id: string | null }) | null
  if (!s) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
  if (s.dispatch_state === "cancelled") return { ok: true, value: { state: "cancelled" } }
  const cannotCancel = { ok: false as const, error: { status: 409, code: "CANNOT_CANCEL", message: "Kiriman sudah dijemput atau diserahkan; tidak bisa dibatalkan di sini." } }
  const voidFirst = { ok: false as const, error: { status: 409, code: "VOID_PAYMENT_FIRST", message: "Batalkan pembayaran dulu, baru kiriman bisa dibatalkan." } }
  // The courier moved a parcel whose cancel was still unknown: the order is live and the INV issued again, paid or not.
  if (host.storage.transactionSync(() => settleMovedCancel(sql, slug, now))) {
    await host.armOutbox()
    return cannotCancel
  }
  // An unknown cancel of an INV that is paid, or that the courier moved before its AWB is known here, is only read
  // back (no DELETE): the order is usually live, and then the payment stands.
  const paid = s.counter_payment_status === "paid"
  // A reported loss moves no status, but only the courier that has the parcel can lose it.
  const moved = movedByCourier(s.provider_status) || isReportedLost(sql, slug)
  const readOnly = s.dispatch_state === "cancel_unknown" && !!s.mengantar_order_code && (paid || moved)
  // What refuses the cancel for good comes before the payment: voiding it first would leave a live parcel unpaid.
  if (["issuing_in_flight", "reconciliation_needed"].includes(s.dispatch_state)) return { ok: false, error: { status: 409, code: "DISPATCH_UNRESOLVED", message: "Status penerbitan belum pasti. Tunggu pemeriksaan selesai." } }
  // A courier-canceled order stays cancellable (Public API v2.0.7: deleted and refunded once when canceled before
  // pickup; otherwise Mengantar refuses and the read-back decides). Never once it is in our or the courier's custody.
  if (s.custody_stage !== "none" || !["draft", "failed", "issued", "provider_unpaid_hold", "cancel_unknown"].includes(s.dispatch_state) || (moved && !readOnly)) return cannotCancel
  // Before the payment is touched: Anteraja refuses the delete of an order younger than 5 minutes, so voiding first
  // would leave a live, unpaid parcel. Counted from the recorded answer of the create: never before the order existed,
  // and not from the resi, which a hold gets later.
  if (s.courier_code === "anteraja" && s.mengantar_order_code && !readOnly && ["issued", "provider_unpaid_hold", "cancel_unknown"].includes(s.dispatch_state)) {
    const created = sql.exec<{ t: number | null }>("SELECT MAX(updated_at) AS t FROM dispatch_journal WHERE slug = ? AND op = 'create_order' AND state = 'done'", slug).one().t
    const from = (created ?? 0) + ANTERAJA_CANCEL_AFTER_MS
    if (now < from) {
      const at = new Date(Math.ceil(from / 60_000) * 60_000 + WIB_OFFSET_MS).toISOString().slice(11, 16).replace(":", ".")
      return { ok: false, error: { status: 409, code: "CANCEL_TOO_EARLY", message: `Anteraja baru bisa dibatalkan 5 menit setelah kiriman dibuat. Coba lagi pukul ${at} WIB. Pembayaran jangan dibatalkan dulu.` } }
    }
  }
  if (paid && !readOnly) return voidFirst
  const finishCancel = (at: number) => {
    host.storage.transactionSync(() => {
      host.scheduleFinanceSync(at)
      setDispatchStatus(sql, slug, "cancelled", at, { dispatch_state: "cancelled", cancelled_at: at, counter_payment_status: "voided", custody_stage: "cancelled_local", custody_at: at })
      releaseApiSpend(sql, slug)
      // A cancelled INV leaves any open pickup manifest it was scanned into (never handed over on a Surat Jalan).
      const open = sql.exec<{ batch_id: string }>("SELECT i.batch_id FROM pickup_batch_items i JOIN pickup_batches b ON b.id = i.batch_id WHERE i.slug = ? AND b.status = 'open'", slug).toArray()
      for (const o of open) {
        sql.exec("DELETE FROM pickup_batch_items WHERE batch_id = ? AND slug = ?", o.batch_id, slug)
        sql.exec("UPDATE pickup_batches SET scanned_count = (SELECT COUNT(*) FROM pickup_batch_items WHERE batch_id = ?1) WHERE id = ?1", o.batch_id)
      }
      host.audit(tenantId, at, "user", actorId, "shipment.cancel", { slug, reason })
    })
  }
  if (!s.mengantar_order_code) {
    finishCancel(now)
    await host.armOutbox()
    return { ok: true, value: { state: "cancelled" } }
  }
  if (!host.allowRate("cancel", 20, now)) return { ok: false, error: { status: 429, code: "CANCEL_RATE_LIMITED", message: "Terlalu banyak pembatalan dalam semenit. Coba lagi sebentar lagi." } }
  const key = await host.keyForDispatch(tenantId, true)
  if (!key.ok) return { ok: false, error: keyRefusal(key.refused) }
  const client = publicClient(host.env, key.key, tenantId)
  const idem = `gx-cancel-${slug}-${now}`
  // `ids` takes only the `_id`; an order known by its number alone goes as `orderIds`.
  const target = s.mengantar_order_item_id ? { ids: [s.mengantar_order_item_id] } : { orderIds: [s.mengantar_order_code] }
  // An unknown cancel whose own DELETE was refused has not been tried successfully: only then is it sent again.
  const lastError = sql.exec<{ error: string | null }>("SELECT error FROM dispatch_journal WHERE slug = ? AND op = 'cancel_order' AND state = 'unknown' ORDER BY created_at DESC LIMIT 1", slug).toArray()[0]?.error
  const lastRefused = !!lastError && !["read-back failed", "cancel interrupted"].includes(lastError)
  // The key lookup yields: another cancel, a payment or a scan may have run meanwhile. Claim only if nothing moved.
  const claimed = host.storage.transactionSync(() => {
    const cur = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; counter_payment_status: string }) | null
    const keyRow = readConnection(sql)
    if (!keyRow || keyRow.rotation_state !== "idle" || keyRow.key_version !== key.version) return false
    if (!cur || cur.dispatch_state !== s.dispatch_state || cur.counter_payment_status !== s.counter_payment_status || cur.custody_stage !== s.custody_stage || cur.provider_status !== s.provider_status) return false
    sql.exec("INSERT INTO dispatch_journal (idempotency_key, slug, op, state, request_json, created_at, updated_at) VALUES (?, ?, 'cancel_order', 'in_flight', ?, ?, ?)", idem, slug, JSON.stringify(target), now, now)
    setDispatchStatus(sql, slug, s.status, now, { dispatch_state: "cancel_in_flight" })
    return true
  })
  if (!claimed) return { ok: false, error: { status: 409, code: "CANCEL_IN_PROGRESS", message: "Kiriman ini sedang diproses. Muat ulang lalu coba lagi." } }
  host.maybeInFlight = true
  await host.armAlarm()
  // Courier-canceled before our cancel: the read-back says CANCELED either way, so only our own accepted DELETE
  // proves Mengantar deleted (and refunded) it. A retry of an unknown outcome therefore sends DELETE again, as does
  // one whose last DELETE was refused for certain (nothing was deleted by it).
  const courierCanceled = s.provider_status === "cancelled"
  const finished = async (at: number) => {
    host.storage.transactionSync(() => sql.exec("UPDATE dispatch_journal SET state = 'done', updated_at = ? WHERE idempotency_key = ?", at, idem))
    finishCancel(at)
    await host.armOutbox()
    return { ok: true as const, value: { state: "cancelled" } }
  }
  // Only read back: the last DELETE keeps its answer, so an unlisted order after a refused one still proves nothing.
  let refusedByProvider: string | null = readOnly && lastRefused ? lastError : null
  if (!readOnly && (s.dispatch_state !== "cancel_unknown" || courierCanceled || lastRefused)) {
    try {
      const res = await client.deleteOrders(s.courier_code as Courier, target)
      if ((res.deletedCount ?? 0) >= 1) return await finished(Date.now())
      // Found but skipped (past pickup, too soon for the courier): nothing was deleted or returned. Without a count
      // (`success: false`, "Orders already deleted") nothing matched: the read-back tells.
      // The courier's reasons go to the journal after the code (redacted, bounded); the operator never sees them.
      if (res.success && res.deletedCount === 0) refusedByProvider = `NOT_DELETED${res.errorMessages?.length ? `: ${redactString(res.errorMessages.join(" | ")).slice(0, 240)}` : ""}`
    } catch (err) {
      const e = err as { ambiguous?: boolean; code?: string | null; message?: string; status?: number | null }
      // Stored as a code only: the text of an error answer never reaches the journal or the operator.
      // Only a 4xx answer is a refusal; the read-back below decides everything else.
      // `There is no order to delete` (lion, anteraja, pos, spx) is their "already deleted": read back too.
      if (!e.ambiguous && typeof e.status === "number" && e.status >= 400 && e.status < 500 && !/no order to delete/i.test(e.message ?? "")) refusedByProvider = accessRefusal(err)?.code ?? (e.code && /^[A-Z0-9_]{1,40}$/.test(e.code) ? e.code : "REFUSED")
    }
  }
  // Read back. A failed read (nothing known) is not an empty one (Mengantar does not list the order any more).
  let item: OrderItem | null = null
  let unlisted = false
  try {
    item = await client.getOrder({ orderId: String(s.mengantar_order_code) })
    unlisted = item === null
  } catch {
    item = null
  }
  const at = Date.now()
  const cat = (item?.statusCategory ?? item?.status ?? "").toUpperCase()
  // Only an unlisted order after a DELETE that was not refused is deleted (DEC-284). One still listed as CANCELED was
  // canceled by the courier and not refunded: it needs our accepted DELETE, so the next press sends it (again).
  if (!refusedByProvider && unlisted && !paid) return await finished(at)
  // A courier-canceled order whose DELETE was not confirmed stays unresolved (refused: as before; ambiguous: unknown).
  const known = item !== null && !(courierCanceled && !refusedByProvider)
  // A refused account fails the read-back as well, but its DELETE did nothing: the INV stays what it was.
  const denied = item === null && !unlisted && !readOnly && !!refusedByProvider && isAccessCode(refusedByProvider) && s.dispatch_state !== "cancel_unknown"
  host.storage.transactionSync(() => {
    sql.exec("UPDATE dispatch_journal SET state = ?, error = ?, updated_at = ? WHERE idempotency_key = ?", known || denied ? "failed" : "unknown", refusedByProvider ?? (known ? `still ${cat}` : "read-back failed"), at, idem)
    if (denied) return void setDispatchStatus(sql, slug, readShipment(sql, slug)!.status, at, { dispatch_state: s.dispatch_state })
    if (!known) {
      cancelUnknown(host, slug, at)
      if (item && !s.awb_number) fencePaidBatch(host, slug, s.mengantar_batch_object_id, item, at)
      return
    }
    // Read back and still active: the order is issued (or unpaid) again — never left in `cancel_unknown`. `status` is
    // the current one: a scan may have been recorded while Mengantar was answering.
    const cod = codOf(sql, slug)
    const hold = ["cancel_unknown", "provider_unpaid_hold"].includes(s.dispatch_state)
    const restored = item!.cnote_no ? "issued" : hold ? (cod ? "reconciliation_needed" : "provider_unpaid_hold") : s.dispatch_state
    setDispatchStatus(sql, slug, readShipment(sql, slug)!.status, at, { dispatch_state: restored })
    // Without an AWB of our own, the read-back is recorded like any other: paid meanwhile (its AWB is stored), still
    // unpaid, or refused by the courier.
    const seen = !s.awb_number ? outcomeOf(item!, s.mengantar_batch_object_id, item!.batch ?? null, cod) : null
    if (seen?.kind === "issued" || seen?.kind === "unpaid") recordOutcome(sql, slug, "", seen, latestQuote(sql, slug)?.cod_fee_idr ?? 0, at)
    else if (seen?.kind === "ambiguous" && cod && hold) recordOutcome(sql, slug, "", seen, 0, at)
    else if (seen?.kind === "ambiguous" && hold && item!.isPaid === true) host.scheduleFinanceSync(at)
    else if (seen?.kind === "rejected" && s.status !== "draft") recordRefused(host, slug, "", seen, at)
    else if (seen?.kind === "rejected") setDispatchStatus(sql, slug, "draft", at, { dispatch_state: "failed" })
    if (seen?.kind === "issued") host.scheduleFinanceSync(at)
    if (seen && hold) fencePaidBatch(host, slug, s.mengantar_batch_object_id, item!, at)
  })
  await host.armOutbox()
  const after = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
  if (after?.dispatch_state === "issued" && (movedByCourier(after.provider_status) || isReportedLost(sql, slug))) return cannotCancel
  // Deleted, or canceled by the courier, while the counter holds its payment: the money is given back first.
  if (!known && paid && (item || unlisted)) return voidFirst
  // The account was refused, not this cancel: nothing was deleted, and the next press sends it again.
  if (!readOnly && refusedByProvider && isAccessCode(refusedByProvider)) return { ok: false, error: { status: 409, code: refusedByProvider, message: refusedByProvider === "KEY_REJECTED" ? "Mengantar menolak akses akun gerai ini, jadi kiriman belum dibatalkan. Pemilik gerai perlu memeriksa Pengaturan › Mengantar, lalu batalkan lagi." : ACCESS_COPY.ACCESS_BLOCKED } }
  if (!known) return { ok: false, error: { status: 503, code: "CANCEL_UNKNOWN", message: "Hasil pembatalan belum pasti. Jangan kirim paket ini dulu; ulangi pembatalannya untuk memeriksa hasilnya." } }
  // Nothing was refused: the earlier request did not reach Mengantar (or did not apply) and the order is still listed.
  if (!refusedByProvider && (cat === "CANCELED" || cat === "CANCELLED")) return { ok: false, error: { status: 409, code: "CANCEL_NOT_APPLIED", message: "Kurir sudah membatalkan kiriman ini, tetapi pembatalan di Mengantar belum selesai. Tekan Batalkan sekali lagi untuk menyelesaikannya." } }
  if (!refusedByProvider) return { ok: false, error: { status: 409, code: "CANCEL_NOT_APPLIED", message: "Pembatalan belum diterapkan di Mengantar; kiriman masih aktif. Tekan Batalkan sekali lagi bila masih ingin membatalkan." } }
  // The order read back tells which: still deletable, so the courier did not take it yet; anything else is past pickup.
  if (DELETABLE.includes(cat)) return { ok: false, error: { status: 409, code: "CANCEL_REFUSED", message: "Kurir belum menerima pembatalan ini. Coba lagi beberapa menit lagi; bila tetap ditolak, Buat Tiket." } }
  return { ok: false, error: { status: 409, code: "CANCEL_REFUSED", message: "Mengantar menolak pembatalan. Kiriman mungkin sudah dijemput kurir; periksa status terbarunya." } }
}
