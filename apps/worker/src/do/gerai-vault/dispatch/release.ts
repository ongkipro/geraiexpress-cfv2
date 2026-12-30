// The owner's way out of an unknown issue (TASK-836, DEC-338, spec 09 §5.3). An INV that stays
// `reconciliation_needed` can be neither issued nor cancelled; here the owner says what Seller Web shows, and the
// vault checks it against Mengantar before anything changes:
// - "the order exists": the typed order number is read; listed, not deleted and marked with this INV, it is recorded
//   as any read-back records it;
// - "there is no order": the order is searched once more; only when the whole list was read and holds none, and the
//   owner typed the INV number, the INV becomes a failed one that can only be cancelled (`cancelOnly`). It never
//   returns to draft: its key may have created an order no read found, so nothing is ever sent for this INV again.
// Every attempt leaves one audit row (`shipment.release`): who, when, which action, what each read answered, the end.
import type { OrderItem } from "@gx/mengantar-sdk"
import { WIB_OFFSET_MS } from "@gx/domain/period"
import { redactString } from "@gx/telemetry"
import { publicClient } from "../../../mengantar/factory"
import { keyRefusal } from "../core/refusals"
import type { VaultHost } from "../core/host"
import { readShipment, setDispatchStatus, setTimer, type ShipmentRow } from "../status"
import type { VaultRefusal } from "../types"
import { latestQuote, ORDER_DELETED_COPY, outcomeOf, recordOutcome, RELEASED_COPY, type DispatchError } from "./index"
import { findIssued, recordRefused, releaseIssueClaims, unknownCreate } from "./read-back"

/** How long after the create, and after the last time its key was sent again, the owner may release. Ours, not documented. */
export const RELEASE_AFTER_MS = 15 * 60_000
export const RELEASE_ACTION = "shipment.release"

export type ReleaseInput = { slug: string; action: unknown; orderId?: unknown; confirm?: unknown; idempotencyKey: string; actorId: string; role: string }
export type ReleaseOutcome = "recorded" | "order_noted" | "order_deleted" | "released"
export type ReleaseValue = { outcome: ReleaseOutcome; state: string; awb: string | null; message: string }
export type ReleaseResult = { ok: true; value: ReleaseValue; replayed: boolean } | { ok: false; refused?: VaultRefusal; error?: DispatchError & { fields?: Record<string, string> } }

type Inv = ShipmentRow & { dispatch_state: string; mengantar_order_code: string | null; true_recipient_json: string | null }
const ORDER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/
const sameInv = (item: OrderItem, slug: string) => (item.destinationMark ?? "").toUpperCase() === slug.toUpperCase()
const wibClock = (at: number) => new Date(Math.ceil(at / 60_000) * 60_000 + WIB_OFFSET_MS).toISOString().slice(11, 16).replace(":", ".")

/**
 * When the owner may release this INV. `null` = there is nothing to settle by hand: it is not an unknown issue, or it
 * keeps an order number, and then `Periksa Status ke Mengantar` reads that order itself. The UI shows the hour; the
 * vault enforces it.
 */
export function releaseOpensAt(sql: SqlStorage, slug: string): number | null {
  const s = readShipment(sql, slug) as Inv | null
  if (s?.dispatch_state !== "reconciliation_needed" || s.mengantar_order_code) return null
  const attempt = sql
    .exec<{ created_at: number; updated_at: number }>("SELECT created_at, updated_at FROM dispatch_journal WHERE idempotency_key = ?", unknownCreate(sql, slug, false)?.idempotency_key ?? "")
    .toArray()[0]
  // `updated_at` of an unknown attempt is when its key was last sent (`reconcileNow`): an order that resend created
  // may not be listed yet.
  return attempt ? Math.max(attempt.created_at, attempt.updated_at) + RELEASE_AFTER_MS : 0
}

export async function releaseUnknownIssue(host: VaultHost, tenantId: string, p: ReleaseInput, now: number): Promise<ReleaseResult> {
  const sql = host.storage.sql
  const { slug } = p
  const action = p.action === "order_exists" || p.action === "no_order" ? p.action : null
  const orderId = typeof p.orderId === "string" ? p.orderId.trim() : ""
  // The audit row keeps a typed number only when it has the shape of an order number, and never a phone number in
  // full (a customer's number pasted into the field): the telemetry redaction keeps its last four digits.
  const loggedId = action === "order_exists" && ORDER_ID.test(orderId) ? redactString(orderId) : ""
  const reads: string[] = []
  const log = (outcome: string, changed: boolean, value?: ReleaseValue) =>
    host.audit(tenantId, Math.max(now, Date.now()), "user", p.actorId, RELEASE_ACTION, { slug, action: action ?? "invalid", key: p.idempotencyKey, ...(loggedId ? { orderId: loggedId } : {}), reads, outcome, changed: changed ? 1 : 0, ...(value ? { value } : {}) })
  const refuse = (status: number, code: string, message: string, fields?: Record<string, string>): ReleaseResult => {
    log(code, false)
    return { ok: false, error: { status, code, message, ...(fields ? { fields } : {}) } }
  }

  // The gerai's owner only (AGENTS §3.4: never a Super Admin, who has no membership here; never the cashier), and
  // before anything else: a used key answers nobody else either.
  if (p.role !== "gerai_admin") return refuse(403, "FORBIDDEN", "Hanya pemilik gerai yang bisa memastikan INV ini.")
  // One key commits once in this vault: the audit row of what it changed is its record.
  const committed = () => sql.exec<{ m: string }>("SELECT metadata_json AS m FROM audit_logs WHERE action = ? AND json_extract(metadata_json, '$.key') = ? AND json_extract(metadata_json, '$.changed') = 1 LIMIT 1", RELEASE_ACTION, p.idempotencyKey).toArray()[0]
  const reused: ReleaseResult = { ok: false, error: { status: 409, code: "IDEMPOTENCY_KEY_REUSED", message: "Permintaan ini sudah dipakai untuk tindakan lain." } }
  // The same request sent again answers with what it changed, and reads nothing.
  const prior = committed()
  if (prior) {
    const m = JSON.parse(prior.m) as { slug: string; action: string; orderId?: string; value: ReleaseValue }
    if (m.slug !== slug || m.action !== action || (action === "order_exists" && (m.orderId ?? "") !== loggedId)) return reused
    return { ok: true, value: m.value, replayed: true }
  }
  if (!action) return refuse(422, "RELEASE_ACTION_INVALID", "Pilih salah satu: order ada di Mengantar, atau tidak ada order di Mengantar.")
  const cur = readShipment(sql, slug) as Inv | null
  if (!cur) return { ok: false, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
  if (cur.dispatch_state !== "reconciliation_needed") return refuse(409, "NOT_UNKNOWN", "INV ini tidak sedang menunggu kepastian dari Mengantar. Muat ulang halaman ini.")
  // Never beside a read-back or resend of the same INV (alarm, `Periksa Status ke Mengantar`): one at a time.
  // An order number on record is this INV's order: a typed number never replaces it, and it is never released.
  if (cur.mengantar_order_code) return refuse(409, "RELEASE_HAS_ORDER", "INV ini sudah punya nomor order Mengantar. Tekan Periksa Status ke Mengantar; INV ini tidak bisa dilepas.")
  if (host.dispatching.has(slug)) return refuse(409, "DISPATCH_IN_PROGRESS", "INV ini sedang diperiksa ke Mengantar. Tunggu sebentar, lalu coba lagi.")
  // Nor beside the same key on another INV: both would pass the look above before either commits.
  const fence = `release-key:${p.idempotencyKey}`
  if (host.dispatching.has(fence)) {
    log("IDEMPOTENCY_KEY_REUSED", false)
    return reused
  }
  host.dispatching.add(slug)
  host.dispatching.add(fence)
  try {
    const opensAt = releaseOpensAt(sql, slug) ?? 0
    if (now < opensAt) return refuse(409, "RELEASE_TOO_EARLY", `Permintaan terakhir ke Mengantar masih bisa dijawab. Coba lagi pukul ${wibClock(opensAt)} WIB.`)
    if (action === "order_exists" && !ORDER_ID.test(orderId)) return refuse(422, "ORDER_ID_INVALID", "Isi nomor order Mengantar seperti yang tertulis di Seller Web.", { orderId: "Nomor order belum benar." })
    const key = await host.keyForDispatch(tenantId, true)
    if (!key.ok) {
      log(key.refused, false)
      return { ok: false, error: keyRefusal(key.refused) }
    }
    const client = publicClient(host.env, key.key, tenantId)
    const attempt = unknownCreate(sql, slug, false)
    const noAnswer = () => refuse(503, "RELEASE_NO_ANSWER", "Mengantar belum menjawab, jadi tidak ada yang diubah. Coba lagi sebentar lagi.")
    /** The order of this INV that the search by receiver name lists; `undefined` = the search has no answer. */
    const search = async (): Promise<OrderItem | null | undefined> => {
      try {
        const hit = await findIssued(client, slug, attempt, cur.true_recipient_json, Math.max(now, Date.now()))
        reads.push(hit ? "search:found" : "search:none")
        return hit
      } catch {
        reads.push("search:no_answer")
        return undefined
      }
    }

    let live: OrderItem | null = null
    let deleted: OrderItem | null = null
    if (action === "order_exists") {
      let item: OrderItem | null
      try {
        item = await client.readOrder({ orderId })
      } catch {
        reads.push("read_order:no_answer")
        return noAnswer()
      }
      if (!item) {
        reads.push("read_order:not_listed")
        return refuse(409, "ORDER_NOT_LISTED", "Nomor order itu tidak ditemukan di akun Mengantar gerai ini. Periksa lagi nomornya di Seller Web; tidak ada yang diubah.", { orderId: "Tidak ditemukan di Mengantar." })
      }
      if (!item.ORDER_ID || !sameInv(item, slug)) {
        reads.push("read_order:other_inv")
        return refuse(409, "ORDER_OF_OTHER_INV", `Order itu bukan milik INV ${slug.toUpperCase()}; tidak ada yang diubah. Cari order yang kolom tanda tujuannya ${slug.toUpperCase()}.`, { orderId: "Bukan order INV ini." })
      }
      if (item.isDeleted === true) {
        reads.push("read_order:deleted")
        // Another order of this INV may live (a later attempt): that one is recorded, not the deleted one.
        const other = await search()
        if (other === undefined) return noAnswer()
        if (other) live = other
        else deleted = item
      } else {
        reads.push("read_order:listed")
        live = item
      }
    } else {
      const hit = await search()
      if (hit === undefined) return noAnswer()
      live = hit
      if (!live && (typeof p.confirm !== "string" || p.confirm.trim().toUpperCase() !== slug.toUpperCase())) {
        return refuse(422, "CONFIRM_REQUIRED", `Ketik nomor INV ini untuk memastikan: ${slug.toUpperCase()}.`, { confirm: "Nomor INV belum sama." })
      }
    }

    const q = latestQuote(sql, slug)
    const outcome = live ? outcomeOf(live, live.batch_id ?? null, live.batch ?? null, (q?.cod_fee_mode ?? "none") !== "none") : null
    const at = Math.max(now, Date.now())
    let value: ReleaseValue | null = null
    let lost = false
    host.storage.transactionSync(() => {
      // The key may have committed while Mengantar was read (another INV, before a restart of this object took the
      // fence away): then nothing changes here.
      if ((lost = committed() !== undefined)) return
      // The state may have moved while Mengantar was read.
      if (sql.exec<{ d: string }>("SELECT dispatch_state AS d FROM shipments WHERE slug = ?", slug).toArray()[0]?.d !== "reconciliation_needed") return
      const journalKey = attempt?.idempotency_key ?? ""
      let end: ReleaseOutcome
      let message: string
      if (live && outcome) {
        const found = action === "no_order" || deleted !== null || live.ORDER_ID !== orderId ? `Ternyata ada order${live.ORDER_ID ? ` ${live.ORDER_ID}` : ""} untuk INV ini di Mengantar, jadi order itu yang dicatat.` : "Order itu milik INV ini dan sudah dicatat."
        if (outcome.kind === "rejected") {
          recordRefused(host, slug, journalKey, outcome, at)
          end = "recorded"
          message = `${found} Kurir menolaknya: batalkan INV ini, lalu buat kiriman baru.`
        } else if (outcome.kind === "ambiguous") {
          // The order is this INV's, but it says neither resi, unpaid nor refused yet: its number is kept, so every
          // later read is by that number and the INV is never sent again.
          sql.exec("UPDATE shipments SET mengantar_order_code = ?, mengantar_order_item_id = ?, mengantar_batch_object_id = ?, mengantar_batch_code = ?, updated_at = ? WHERE slug = ?", live.ORDER_ID ?? null, live._id ?? null, live.batch_id ?? null, live.batch ?? null, at, slug)
          // Past 23 hours the vault had stopped reading this INV (no timer left): with a number it is read again.
          setTimer(sql, "status_poll", at + 60_000, "earliest")
          end = "order_noted"
          message = `${found} Resinya belum terbit di Mengantar; sistem memeriksanya lagi secara berkala.`
        } else {
          recordOutcome(sql, slug, journalKey, outcome, q?.cod_fee_idr ?? 0, at)
          end = "recorded"
          message = outcome.kind === "issued" ? `${found} Resi sudah terbit.` : `${found} Resinya menunggu saldo Mengantar.`
        }
      } else if (deleted) {
        // Way 2 of spec 09 §5.3: the order of this INV is deleted at Mengantar. The INV keeps its number: cancel only.
        setDispatchStatus(sql, slug, "draft", at, { dispatch_state: "failed", dispatch_error: ORDER_DELETED_COPY, payment_sync_state: "unissued", mengantar_order_code: deleted.ORDER_ID ?? null, mengantar_order_item_id: deleted._id ?? null, mengantar_batch_object_id: deleted.batch_id ?? null, mengantar_batch_code: deleted.batch ?? null })
        sql.exec("UPDATE dispatch_journal SET state = 'failed', error = 'ORDER_DELETED: deleted at Mengantar', updated_at = ? WHERE idempotency_key = ?", at, journalKey)
        releaseIssueClaims(host, slug, at)
        end = "order_deleted"
        message = "Order itu sudah dihapus di Mengantar. INV ini hanya bisa dibatalkan; buat kiriman baru bila paket tetap dikirim."
      } else {
        // No order found and the owner confirmed: failed for good, never draft. No parcel leaves under this INV.
        setDispatchStatus(sql, slug, "draft", at, { dispatch_state: "failed", dispatch_error: RELEASED_COPY, payment_sync_state: "unissued" })
        sql.exec("UPDATE dispatch_journal SET state = 'failed', error = 'OPERATOR_RELEASED: no order found at Mengantar', updated_at = ? WHERE idempotency_key = ?", at, journalKey)
        releaseIssueClaims(host, slug, at)
        end = "released"
        message = "INV ini dilepas: tidak ada order di Mengantar. INV ini hanya bisa dibatalkan; buat kiriman baru bila paket tetap dikirim."
      }
      const after = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string }) | null
      value = { outcome: end, state: after?.dispatch_state ?? "failed", awb: after?.awb_number ?? null, message }
      log(end, true, value)
    })
    await host.armOutbox()
    if (lost) {
      log("IDEMPOTENCY_KEY_REUSED", false)
      return reused
    }
    if (!value) return refuse(409, "NOT_UNKNOWN", "Status INV ini baru saja berubah. Muat ulang halaman ini.")
    return { ok: true, value, replayed: false }
  } finally {
    host.dispatching.delete(slug)
    host.dispatching.delete(fence)
  }
}
