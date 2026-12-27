// Why an INV has no resi (spec 09 §3.2). One rule for every surface that has to say it: the INV page, issue and pay
// answers, Paket Massal rows, label printing, the pickup scan and API v1. It reads recorded evidence only (state, COD
// mode, payment journal, code of the last refusal) and never guesses: without evidence the cause is `unknown` or
// `unrecognized`. The text is the same for both roles and never carries an amount.

/**
 * Stored as `dispatch_error` on an INV the owner released from an unknown issue (TASK-836, DEC-338). It is also the
 * mark that locks the INV (`cancelOnly`): the INV keeps no order number, and no column says "released". Never change
 * this text; a new wording needs a second constant that `cancelOnly` knows too. lazy: upgrade = a `released_at` column.
 */
export const RELEASED_COPY = "Dilepas oleh operator: tidak ada order di Mengantar. Batalkan INV ini, lalu buat kiriman baru."

export type NoResiCode =
  | "balance"
  | "awb_pending"
  | "unknown"
  | "courier"
  | "access"
  | "route"
  | "limit"
  | "cod_rule"
  | "address_data"
  | "pickup"
  | "busy"
  | "unrecognized"
  | "not_issued"
  | "in_progress"
  | "cancelled"
export type NoResi = { cause: NoResiCode; message: string }
export type CauseFields = { cause: NoResiCode | null; cause_message: string | null }

/** Mengantar refused the account or this system, not the parcel: stored and shown without the `menolak kiriman` prefix. */
export const ACCESS_COPY = {
  KEY_REJECTED: "Mengantar menolak akses akun gerai ini, bukan karena saldo atau data kiriman. Pemilik gerai perlu memeriksa Pengaturan › Mengantar, lalu resi bisa diterbitkan lagi.",
  ACCESS_BLOCKED: "Akses sistem ke Mengantar sedang diblokir, bukan karena saldo. Hubungi admin GeraiExpress.",
} as const
export type AccessCode = keyof typeof ACCESS_COPY
export const isAccessCode = (code: string): code is AccessCode => code === "KEY_REJECTED" || code === "ACCESS_BLOCKED"

export const REJECTED_PREFIX = "Mengantar menolak kiriman: "
export const UNRECOGNIZED_COPY = "alasannya belum dikenali sistem dan sudah dicatat untuk admin GeraiExpress. Jangan diulang berkali-kali; hubungi admin dengan nomor INV ini."
export const UNKNOWN_COPY = "Hasilnya belum pasti dan sedang dicocokkan dengan Mengantar. Jangan buat ulang kiriman ini; buka INV untuk memeriksa lagi."
/** A refused or failed `pay-unpaid` that is not `INSUFFICIENT_BALANCE`, which Mengantar names on its own. */
export const PAY_FAILED_COPY = "Mengantar gagal memproses pembayaran ini, bukan karena saldo kurang. Coba lagi sebentar lagi; bila tetap gagal, hubungi admin GeraiExpress."

const COPY = {
  balance: "Resi belum terbit karena saldo Mengantar gerai belum cukup. Pemilik gerai perlu mengisi saldo, lalu tekan Bayar ke Mengantar & Terbitkan Resi di INV ini. Kiriman COD tetap bisa dikirim.",
  awb_pending: "Mengantar sudah menerima pembayaran, tetapi nomor resinya belum keluar. Sistem memeriksa ulang otomatis; jangan bayar lagi.",
  unknown: UNKNOWN_COPY,
  courier: "Kurir menolak kiriman ini. Batalkan INV ini, lalu buat kiriman baru dengan kurir lain.",
  not_issued: "Resi belum diterbitkan. Buka INV ini, lalu terbitkan resinya.",
  in_progress: "Resi sedang diproses. Tunggu sebentar.",
  cancelled: "Kiriman ini sudah dibatalkan.",
} as const
const of = (cause: keyof typeof COPY): NoResi => ({ cause, message: COPY[cause] })

/** Journal code of a refused create → cause. The operator text is the one stored on the shipment at that moment. */
const BY_CODE: Record<string, NoResiCode> = {
  AREA_RESTRICTED: "route",
  DESTINATION_CLOSED: "route",
  WEIGHT_LIMIT: "limit",
  COD_BELOW_MIN: "cod_rule",
  COD_ABOVE_MAX: "cod_rule",
  POS_COD_NOT_ELIGIBLE: "cod_rule",
  COD_REJECTED: "cod_rule",
  WEIGHT_REJECTED: "limit",
  PHONE_INVALID: "address_data",
  DROPSHIPPER_REJECTED: "address_data",
  DROPSHIPPER_OFF: "address_data",
  PICKUP_RETURN_ADDRESS: "pickup",
  PICKUP_DAY_CLOSED: "pickup",
  PICKUP_TIME_REJECTED: "pickup",
  PICKUP_ADDRESS_REJECTED: "pickup",
  DROP_OFF_REFUSED: "pickup",
  PROVIDER_BUSY: "busy",
}

/** One unresolved `pay_unpaid` attempt: the batch it named, the batch of its INV, and what Mengantar answered so far. */
export type OpenPay = { batch: string | null; slug_batch: string | null; accepted: number | null; partial: number | null }
/** Every unresolved attempt of the gerai. A caller that asks about many INVs in one go reads them once and passes them on. */
export const openPays = (sql: SqlStorage): OpenPay[] =>
  sql
    .exec<OpenPay>(
      `SELECT json_extract(j.request_json, '$.batch_id') AS batch, s.mengantar_batch_object_id AS slug_batch, json_extract(j.result_json, '$.accepted') AS accepted, json_extract(j.request_json, '$.partial') AS partial
         FROM dispatch_journal j LEFT JOIN shipments s ON s.slug = j.slug WHERE j.op = 'pay_unpaid' AND j.state IN ('in_flight','unknown')`,
    )
    .toArray()
const ofBatch = (pays: OpenPay[], batchId: string | null) => (batchId === null ? [] : pays.filter((p) => p.batch === batchId || p.slug_batch === batchId))

/**
 * Mengantar answered 2xx to a `pay-unpaid` of this batch and no AWB has been read back yet. Such a batch is never paid
 * again: a read-back without an AWB does not prove "unpaid" (Mengantar's order view can lag behind its payment).
 * lazy: if the AWB never appears the INV stays held; the operator's way out is Batalkan, then a new INV.
 * A run that failed midway accepted nothing for the batch as a whole (`halfPaidBatch`), whatever was marked meanwhile.
 */
export const acceptedBatchPay = (sql: SqlStorage, batchId: string | null, pays = openPays(sql)): boolean => !halfPaidBatch(sql, batchId, pays) && ofBatch(pays, batchId).some((p) => p.accepted === 1)

/** True when any INV of the Mengantar batch has an unresolved `pay_unpaid` attempt (the batch is paid as one). */
export const unresolvedBatchPay = (sql: SqlStorage, batchId: string | null, pays = openPays(sql)): boolean => ofBatch(pays, batchId).length > 0

/**
 * Mengantar answered that a `pay-unpaid` run of this batch failed midway (`PAY_UNPAID_FAILED`) and the attempt is still
 * open: an INV read back as paid then says nothing about the others, which may be paid again after a clean read-back.
 */
export const halfPaidBatch = (sql: SqlStorage, batchId: string | null, pays = openPays(sql)): boolean => ofBatch(pays, batchId).some((p) => p.partial === 1 && p.batch === batchId)

/**
 * The last payment sent for this batch failed midway and its attempt is closed already (its read-back lagged): an INV
 * that shows up as paid now is explained by that run, and still says nothing about the others. A refusal paid nothing.
 */
export function lastRunHalfPaid(sql: SqlStorage, batchId: string): boolean {
  return (
    sql
      .exec<{ half: number | null }>(
        `SELECT json_extract(request_json, '$.partial') AS half FROM dispatch_journal WHERE op = 'pay_unpaid' AND json_extract(request_json, '$.batch_id') = ?
           AND json_extract(request_json, '$.readBackOnly') = 0 AND json_extract(request_json, '$.refused') IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1`,
        batchId,
      )
      .toArray()[0]?.half === 1
  )
}

/**
 * A read-back showed an INV of the batch paid (`isPaid` or an AWB): every open attempt of the batch keeps that as an
 * accepted payment, so a later view that lags cannot close it as unpaid. No open attempt, nothing to mark.
 */
export function acceptBatchPay(sql: SqlStorage, batchId: string | null): void {
  if (halfPaidBatch(sql, batchId)) return
  sql.exec(
    `UPDATE dispatch_journal SET result_json = json_set(COALESCE(result_json, '{}'), '$.accepted', json('true')) WHERE op = 'pay_unpaid' AND state IN ('in_flight','unknown')
       AND (json_extract(request_json, '$.batch_id') = ?1 OR slug IN (SELECT slug FROM shipments WHERE mengantar_batch_object_id = ?1))`,
    batchId,
  )
}

/**
 * One Non-COD INV of a batch as Mengantar just showed it: `paid` = without a resi yet, `unread` = no usable answer,
 * `cancelling` = not asked, its cancel here is still unknown. A COD INV and one the courier refused never count.
 */
export type PayRead = "resi" | "paid" | "unpaid" | "unread" | "cancelling"
export const payRead = (item: { cnote_no?: string | null; isPaid?: boolean } | null): PayRead => (!item ? "unread" : item.cnote_no ? "resi" : item.isPaid === true ? "paid" : item.isPaid === false ? "unpaid" : "unread")

/** What the open attempts of a batch say: an answer that never came, a payment Mengantar took, or a run that failed midway. */
export type PayAttempt = "open" | "accepted" | "half"
export const payAttempt = (sql: SqlStorage, batchId: string | null, accepted: boolean): PayAttempt => (halfPaidBatch(sql, batchId) ? "half" : accepted || acceptedBatchPay(sql, batchId) ? "accepted" : "open")

/**
 * The one rule for a batch with an open `pay_unpaid` attempt, after a read-back (table in spec 09 §3 item 2):
 * - `settled`: no INV waits for a resi any more; the attempt closes.
 * - `unpaid`: what is left is proven unpaid; the attempt closes and the batch may be paid again.
 * - `accepted`: Mengantar has the money of this batch; only read back until each resi comes or the INV is cancelled.
 * - `open`: not proven either way; only read back.
 */
export function payVerdict(attempt: PayAttempt, reads: PayRead[]): "settled" | "unpaid" | "accepted" | "open" {
  const has = (r: PayRead) => reads.includes(r)
  // Paid as one: one INV with money or a resi speaks for all, unless the run failed midway.
  if (attempt !== "half" && (attempt === "accepted" || has("resi") || has("paid"))) return reads.every((r) => r === "resi") ? "settled" : "accepted"
  if (has("unread") || has("paid")) return "open"
  return has("unpaid") ? "unpaid" : "settled"
}

/** The Non-COD INVs of a batch that have no resi here and may still be waiting for one. */
export const waitingForResi = (sql: SqlStorage, batchId: string | null): Array<{ slug: string; dispatch_state: string }> =>
  sql.exec<{ slug: string; dispatch_state: string }>("SELECT slug, dispatch_state FROM shipments WHERE mengantar_batch_object_id = ? AND awb_number IS NULL AND COALESCE(cod_fee_mode, 'none') = 'none' AND dispatch_state IN ('provider_unpaid_hold','cancel_unknown','cancel_in_flight')", batchId).toArray()

/** The cause for one INV without a resi; `null` when it has one (or does not exist). `pays` = `openPays`, already read. */
export function noResi(sql: SqlStorage, slug: string, pays?: OpenPay[]): NoResi | null {
  const s = sql
    .exec<{ dispatch_state: string; awb_number: string | null; cod_fee_mode: string | null; mengantar_order_code: string | null; mengantar_batch_object_id: string | null; dispatch_error: string | null }>(
      "SELECT dispatch_state, awb_number, cod_fee_mode, mengantar_order_code, mengantar_batch_object_id, dispatch_error FROM shipments WHERE slug = ?",
      slug,
    )
    .toArray()[0]
  if (!s || s.awb_number) return null
  if (s.dispatch_state === "provider_unpaid_hold") {
    const open = pays ?? openPays(sql)
    if (acceptedBatchPay(sql, s.mengantar_batch_object_id, open)) return of("awb_pending")
    // Mengantar does not charge a COD order at creation, so an old COD hold never was about the balance.
    if ((s.cod_fee_mode ?? "none") !== "none" || unresolvedBatchPay(sql, s.mengantar_batch_object_id, open)) return of("unknown")
    return of("balance")
  }
  if (s.dispatch_state === "cancelled") return of("cancelled")
  if (s.dispatch_state === "issuing_in_flight" || s.dispatch_state === "cancel_in_flight") return of("in_progress")
  // A draft that a read-back freed says why (deleted at Mengantar, or never created there).
  if (s.dispatch_state === "draft") return { cause: "not_issued", message: s.dispatch_error ?? COPY.not_issued }
  if (s.dispatch_state !== "failed") return of("unknown")
  // Released by the owner: the same step as a refused order (cancel, new shipment), with its own reason.
  if (s.dispatch_error === RELEASED_COPY) return { cause: "courier", message: RELEASED_COPY }
  const error = sql.exec<{ error: string | null }>("SELECT error FROM dispatch_journal WHERE slug = ? AND op = 'create_order' ORDER BY created_at DESC, rowid DESC LIMIT 1", slug).toArray()[0]?.error
  const code = /^([A-Z][A-Z0-9_]+): /.exec(error ?? "")?.[1] ?? ""
  if (code === "COURIER_REFUSED") return of("courier")
  // Its order was deleted at Mengantar: the same step as a refused one (cancel, new shipment), with its own reason.
  if (code === "ORDER_DELETED" && s.mengantar_order_code && s.dispatch_error) return { cause: "courier", message: s.dispatch_error }
  if (isAccessCode(code)) return { cause: "access", message: ACCESS_COPY[code] }
  const cause = BY_CODE[code]
  if (cause && s.dispatch_error) return { cause, message: s.dispatch_error }
  // An order that exists at Mengantar under a failed INV is one the courier refused (it may have been seen on a
  // read-back). After the named refusals: an INV sent again can carry the number of an earlier order.
  if (s.mengantar_order_code) return of("courier")
  return { cause: "unrecognized", message: REJECTED_PREFIX + UNRECOGNIZED_COPY }
}

/** `noResi` as the two flat fields every response uses. */
export function causeFields(sql: SqlStorage, slug: string, pays?: OpenPay[]): CauseFields {
  const r = noResi(sql, slug, pays)
  return { cause: r?.cause ?? null, cause_message: r?.message ?? null }
}
