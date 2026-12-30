// Pickup manifests (`Surat Jalan`, TASK-403, spec 04 §1, spec 01 §2.4). One open batch per courier; scan guard blocks a
// wrong courier, a cancelled INV, an INV without AWB (unpaid hold) or one already handed over; a counter-unpaid INV
// only warns, and one the courier already scanned himself (`in_transit`) still belongs on the Surat Jalan. Handover needs driver fields and a signature/photo, and records custody `handed_to_courier` per INV.
import { normalizeSlug } from "@gx/domain/slug"
import { normalizePhone08 } from "@gx/domain/contacts"
import { pickupCutoff, type PickupCutoff } from "@gx/domain/pickup"
import { FOUND_CATEGORIES, isLossReport } from "@gx/domain/status"
import { recordCustody, undoHandoverCustody } from "../status"
import { noResi } from "../dispatch/cause"
import { BILLED_GRAM_SQL } from "../exceptions"

export type PickupError = { status: number; code: string; message: string; fields?: Record<string, string> }
const err = (status: number, code: string, message: string, fields?: Record<string, string>): { ok: false; error: PickupError } => ({ ok: false, error: { status, code, message, fields } })

export type BatchRow = {
  id: string
  courier_code: string
  status: string
  driver_name: string | null
  driver_phone: string | null
  driver_vehicle_no: string | null
  signature_r2_key: string | null
  signed_manifest_photo_r2_key: string | null
  scanned_count: number
  /** Lines of `scanned_count` taken back with `Paket Masih di Gerai`; they stay on the sheet, marked. */
  undone_count: number
  handed_over_at: number | null
  handed_over_by: string | null
  created_at: number
}

/** One parcel in a list of the queue; `at` is its failed-pickup report or its booked slot. */
type Late = { slug: string; awb: string | null; at: number }
export type QueueGroup = {
  courier_code: string
  ready: number
  weight_gram: number
  vehicle: "Motor" | "Mobil"
  open_batch: string | null
  scanned: number
  unpaid: number
  /** Parcels of `ready` ordered as `Antar ke agen`: no courier comes for them. */
  drop_off: number
  /** The earliest booked slot still ahead, and how many parcels wait for it: no failed pickup, no drop-off. */
  next_slot_at: number | null
  next_slot_count: number
  pickup_cutoff: PickupCutoff | null
  /** Parcels of `ready` whose last courier news is a failed pickup, oldest first. */
  pickup_failed: Late[]
  /** Parcels of `ready` whose booked slot has passed without such news, oldest first. */
  overdue: Late[]
}

/**
 * The Mengantar pickup slot shipment `s` was booked on; `NULL` for drop-off or when not known. The INV keeps it from
 * the issue; an INV issued before that was stored still reads the shared slot row, which may be gone.
 */
const SLOT_AT = `COALESCE(json_extract(s.pickup_snapshot_json, '$.slotAt'),
                  (SELECT t.starts_at FROM dispatch_journal j JOIN pickup_time_slots t ON t.time_id = json_extract(j.request_json, '$.pickup.time_id')
                   WHERE j.slug = s.slug AND j.op = 'create_order' AND j.state = 'done' ORDER BY j.created_at DESC LIMIT 1))`
/** 1 when `s` was ordered as `dropOff`: what the order said, not the gerai's setting of today. */
const DROP_OFF = `COALESCE((SELECT json_extract(j.request_json, '$.pickup.type') = 'dropOff' FROM dispatch_journal j
                   WHERE j.slug = s.slug AND j.op = 'create_order' AND j.state = 'done' ORDER BY j.created_at DESC LIMIT 1), 0)`
const WAITING = "s.dispatch_state = 'issued' AND s.status = 'ready_for_pickup' AND s.custody_stage = 'none'"
/**
 * What may be on a Surat Jalan: still ours on paper, waiting or already scanned by the courier's own device, whose
 * `in_transit` can arrive before the driver signs here. Cancelled, delivered, returned and lost never qualify.
 */
const HANDOVER_STATUSES = ["ready_for_pickup", "in_transit"]

/**
 * `pickupFailedAt` over `shipments s`: when the courier reported that it did not collect the parcel, while that is still
 * its newest courier event with a category; else NULL. A failed pickup keeps the status `ready_for_pickup` (DEC-261), so
 * without this it looks like any other waiting parcel. Only what a courier reports is known: no report is no proof.
 */
export const PICKUP_FAILED_AT = `CASE WHEN s.dispatch_state = 'issued' AND s.status = 'ready_for_pickup' AND s.custody_stage = 'none' THEN
    (SELECT CASE WHEN UPPER(TRIM(e.raw_category)) IN ('PICKUP FAILED','PICKUP_FAILED_API') THEN e.event_at END FROM shipment_events e
     WHERE e.slug = s.slug AND e.source != 'local' AND TRIM(COALESCE(e.raw_category, '')) != '' ORDER BY e.event_at DESC, e.recorded_at DESC, e.rowid DESC LIMIT 1) END`

/** How one waiting INV leaves the gerai; null once it no longer waits, or when neither a slot nor drop-off is known. */
export type BookedPickup = { drop_off: boolean; slot_at: number | null }
export function bookedPickup(sql: SqlStorage, slug: string): BookedPickup | null {
  const r = sql.exec<{ slot_at: number | null; drop_off: number }>(`SELECT ${SLOT_AT} AS slot_at, ${DROP_OFF} AS drop_off FROM shipments s WHERE s.slug = ? AND ${WAITING}`, slug).toArray()[0]
  return r && (r.drop_off || r.slot_at !== null) ? { drop_off: r.drop_off === 1, slot_at: r.slot_at } : null
}

/**
 * `Pickup & Manifest` queue: ready INVs grouped by courier with weight, vehicle hint and the open batch. A slot that has
 * passed never hides the next one: its parcels are listed apart (`overdue`). `pickup_cutoff` is the courier's published
 * same-day hour (`@gx/domain/pickup`). Missed parcels come first, then the courier that comes next. A Surat Jalan with
 * scanned parcels stays listed until it is finished, also when none of that courier's parcels waits any more (`ready`
 * 0): it would be unreachable otherwise.
 */
export function pickupQueue(sql: SqlStorage, now: number): QueueGroup[] {
  const parcels = sql
    .exec<{ courier_code: string; slug: string; awb: string | null; issuedAt: number | null; slotAt: number | null; dropOff: number; failedAt: number | null }>(
      `SELECT s.courier_code, s.slug, s.awb_number AS awb, s.issued_at AS issuedAt, ${SLOT_AT} AS slotAt, ${DROP_OFF} AS dropOff, ${PICKUP_FAILED_AT} AS failedAt FROM shipments s WHERE ${WAITING}`,
    )
    .toArray()
  const late = (of: typeof parcels, at: (p: (typeof parcels)[number]) => number | null): Late[] =>
    of.flatMap((p) => { const t = at(p); return t === null ? [] : [{ slug: p.slug, awb: p.awb, at: t }] }).sort((a, b) => a.at - b.at || a.slug.localeCompare(b.slug))
  const missed = (g: QueueGroup) => (g.pickup_failed.length || g.overdue.length ? 0 : 1)
  const groups = sql
    .exec<{ courier_code: string; ready: number; weight_gram: number; unpaid: number; open_batch: string | null; scanned: number | null }>(
      `SELECT s.courier_code, COUNT(*) AS ready, SUM(COALESCE(${BILLED_GRAM_SQL}, 0)) AS weight_gram, SUM(s.counter_payment_status = 'unpaid') AS unpaid,
              (SELECT id FROM pickup_batches b WHERE b.courier_code = s.courier_code AND b.status = 'open') AS open_batch,
              (SELECT scanned_count FROM pickup_batches b WHERE b.courier_code = s.courier_code AND b.status = 'open') AS scanned
       FROM shipments s WHERE ${WAITING}
       GROUP BY s.courier_code`,
    )
    .toArray()
    .map((g): QueueGroup => {
      const own = parcels.filter((p) => p.courier_code === g.courier_code)
      // Only these still wait for their slot: a failed pickup is listed as such, and nobody comes for a drop-off parcel.
      const booked = own.filter((p) => p.failedAt === null && !p.dropOff)
      const ahead = booked.flatMap((p) => (p.slotAt !== null && p.slotAt >= now ? [p.slotAt] : []))
      const next = ahead.length ? Math.min(...ahead) : null
      return {
        ...g,
        scanned: g.scanned ?? 0,
        // Rule of thumb: 20 kg (where Mengantar's own volume also turns to a car) or more than 25 parcels.
        vehicle: g.weight_gram >= 20_000 || g.ready > 25 ? "Mobil" : "Motor",
        drop_off: own.filter((p) => p.dropOff).length,
        next_slot_at: next,
        next_slot_count: ahead.filter((t) => t === next).length,
        pickup_cutoff: pickupCutoff(g.courier_code, booked, now),
        pickup_failed: late(own, (p) => p.failedAt),
        overdue: late(booked, (p) => (p.slotAt !== null && p.slotAt < now ? p.slotAt : null)),
      }
    })
    .sort((a, b) => missed(a) - missed(b) || (a.next_slot_at ?? Infinity) - (b.next_slot_at ?? Infinity) || b.ready - a.ready)
  const listed = new Set(groups.map((g) => g.courier_code))
  const unfinished = sql
    .exec<{ id: string; courier_code: string; scanned_count: number }>("SELECT id, courier_code, scanned_count FROM pickup_batches WHERE status = 'open' AND scanned_count > 0 ORDER BY created_at")
    .toArray()
    .filter((b) => !listed.has(b.courier_code))
  return [...groups, ...unfinished.map((b): QueueGroup => ({ courier_code: b.courier_code, ready: 0, weight_gram: 0, vehicle: "Motor", open_batch: b.id, scanned: b.scanned_count, unpaid: 0, drop_off: 0, next_slot_at: null, next_slot_count: 0, pickup_cutoff: null, pickup_failed: [], overdue: [] }))]
}

const UNDONE_COUNT = "(SELECT COUNT(*) FROM pickup_batch_items i WHERE i.batch_id = b.id AND i.undone_at IS NOT NULL) AS undone_count"

export function readBatch(sql: SqlStorage, id: string): BatchRow | null {
  return sql.exec<BatchRow>(`SELECT b.*, ${UNDONE_COUNT} FROM pickup_batches b WHERE b.id = ?`, id).toArray()[0] ?? null
}

export function openBatch(sql: SqlStorage, tenantId: string, courier: string, actorId: string, now: number): BatchRow {
  const cur = sql.exec<{ id: string }>("SELECT id FROM pickup_batches WHERE courier_code = ? AND status = 'open'", courier).toArray()[0]
  if (cur) return readBatch(sql, cur.id)!
  const id = crypto.randomUUID()
  const outlet = sql.exec<{ id: string }>("SELECT id FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]?.id ?? null
  sql.exec("INSERT INTO pickup_batches (id, tenant_id, outlet_id, courier_code, status, created_by, created_at) VALUES (?, ?, ?, ?, 'open', ?, ?)", id, tenantId, outlet, courier, actorId, now)
  return readBatch(sql, id)!
}

export type ScanResult =
  | { result: "added"; slug: string; awb: string; warning: string | null }
  | { result: "duplicate"; slug: string; awb: string; warning: null }
  | { result: "blocked"; code: "WRONG_COURIER" | "CANCELLED" | "CANCEL_UNRESOLVED" | "NO_AWB" | "NOT_FOUND" | "ALREADY_HANDED" | "IN_OTHER_BATCH" | "NOT_READY"; message: string; slug: string | null }

const COURIER_NAME: Record<string, string> = { JT: "J&T Express", JNE: "JNE", SiCepat: "SiCepat", Sap: "SAP Express", iDexpress: "iDexpress", lion: "Lion Parcel", anteraja: "Anteraja", pos: "Pos Indonesia", spx: "SPX Express", ninja: "Ninja Xpress" }
export const courierName = (c: string) => COURIER_NAME[c] ?? c

/** The QR on our label and on a pre-booking is a link: `…/lacak/<slug>`, `…/lacak?q=<slug>` or `…/kirim/<slug>`. */
const QR_LINK = /^https?:\/\/[^/]+\/(?:lacak\/|lacak\?q=|kirim\/)([^/?#&]+)/i

/** One scan (AWB barcode or INV QR/slug). Blocks never add the parcel; warnings add it with a flag. */
export function scan(sql: SqlStorage, batchId: string, code: string, actorId: string, now: number): { ok: true; value: ScanResult } | { ok: false; error: PickupError } {
  const b = readBatch(sql, batchId)
  if (!b) return err(404, "BATCH_NOT_FOUND", "Surat Jalan tidak ditemukan.")
  if (b.status !== "open") return err(409, "BATCH_CLOSED", "Surat Jalan ini sudah ditutup.")
  const raw = code.trim()
  const slug = normalizeSlug(QR_LINK.exec(raw)?.[1] ?? raw)
  const s = sql
    .exec<{ slug: string; courier_code: string; awb_number: string | null; dispatch_state: string; status: string; custody_stage: string; counter_payment_status: string }>(
      "SELECT slug, courier_code, awb_number, dispatch_state, status, custody_stage, counter_payment_status FROM shipments WHERE slug = ? OR UPPER(awb_number) = ? LIMIT 1",
      slug ?? "~",
      raw.replace(/\s+/g, "").toUpperCase(),
    )
    .toArray()[0]
  if (!s) return { ok: true, value: { result: "blocked", code: "NOT_FOUND", message: "Paket ini tidak terdaftar di gerai ini.", slug: null } }
  if (s.dispatch_state === "cancelled" || s.status === "cancelled") return { ok: true, value: { result: "blocked", code: "CANCELLED", message: "Kiriman ini sudah dibatalkan. Jangan serahkan ke kurir.", slug: s.slug } }
  if (s.dispatch_state === "cancel_in_flight" || s.dispatch_state === "cancel_unknown") return { ok: true, value: { result: "blocked", code: "CANCEL_UNRESOLVED", message: "Pembatalan paket ini belum pasti. Jangan serahkan ke kurir dulu, periksa di halaman kirimannya.", slug: s.slug } }
  if (s.dispatch_state === "provider_unpaid_hold" || !s.awb_number) return { ok: true, value: { result: "blocked", code: "NO_AWB", message: `${noResi(sql, s.slug)?.message ?? "Resi belum terbit."} Jangan serahkan ke kurir.`, slug: s.slug } }
  if (s.courier_code !== b.courier_code) return { ok: true, value: { result: "blocked", code: "WRONG_COURIER", message: `SALAH KURIR! Paket ini milik ${courierName(s.courier_code)}, bukan ${courierName(b.courier_code)}.`, slug: s.slug } }
  if (s.custody_stage !== "none") return { ok: true, value: { result: "blocked", code: "ALREADY_HANDED", message: "Paket ini sudah diserahkan ke kurir sebelumnya.", slug: s.slug } }
  if (!HANDOVER_STATUSES.includes(s.status)) return { ok: true, value: { result: "blocked", code: "NOT_READY", message: "Paket ini tidak sedang menunggu penjemputan.", slug: s.slug } }
  const inBatch = sql.exec<{ batch_id: string }>("SELECT batch_id FROM pickup_batch_items WHERE slug = ? AND undone_at IS NULL", s.slug).toArray()[0]
  if (inBatch && inBatch.batch_id === batchId) return { ok: true, value: { result: "duplicate", slug: s.slug, awb: s.awb_number, warning: null } }
  if (inBatch) return { ok: true, value: { result: "blocked", code: "IN_OTHER_BATCH", message: "Paket ini sudah ada di Surat Jalan lain.", slug: s.slug } }
  const unpaid = s.counter_payment_status === "unpaid"
  sql.exec("INSERT INTO pickup_batch_items (batch_id, slug, scanned_at, scanned_by, unpaid_warning) VALUES (?, ?, ?, ?, ?)", batchId, s.slug, now, actorId, unpaid ? 1 : 0)
  sql.exec("UPDATE pickup_batches SET scanned_count = (SELECT COUNT(*) FROM pickup_batch_items WHERE batch_id = ?) WHERE id = ?", batchId, batchId)
  return { ok: true, value: { result: "added", slug: s.slug, awb: s.awb_number, warning: unpaid ? "Belum dibayar pelanggan — tagih dulu." : null } }
}

export function unscan(sql: SqlStorage, batchId: string, slug: string): { ok: true } | { ok: false; error: PickupError } {
  const b = readBatch(sql, batchId)
  if (!b || b.status !== "open") return err(409, "BATCH_CLOSED", "Surat Jalan ini sudah ditutup.")
  sql.exec("DELETE FROM pickup_batch_items WHERE batch_id = ? AND slug = ?", batchId, slug)
  sql.exec("UPDATE pickup_batches SET scanned_count = (SELECT COUNT(*) FROM pickup_batch_items WHERE batch_id = ?) WHERE id = ?", batchId, batchId)
  return { ok: true }
}

export type BatchView = BatchRow & { items: Array<{ slug: string; awb: string | null; recipient: string | null; weight_gram: number | null; unpaid_warning: number; scanned_at: number; undone_at: number | null }>; missing: Array<{ slug: string; awb: string | null; recipient: string | null }> }

/** `weight_gram` is the weight on the label (PRICE-03). `unpaid_warning` is the live payment state while the batch is open, and the state at handover once it is closed. */
export function batchView(sql: SqlStorage, id: string): BatchView | null {
  const b = readBatch(sql, id)
  if (!b) return null
  const items = sql
    .exec<BatchView["items"][number]>(
      `SELECT i.slug, s.awb_number AS awb, json_extract(s.true_recipient_json, '$.name') AS recipient, ${BILLED_GRAM_SQL} AS weight_gram,
              CASE WHEN ? = 'open' THEN s.counter_payment_status = 'unpaid' ELSE i.unpaid_warning END AS unpaid_warning, i.scanned_at, i.undone_at
       FROM pickup_batch_items i JOIN shipments s ON s.slug = i.slug WHERE i.batch_id = ? ORDER BY i.scanned_at`,
      b.status,
      id,
    )
    .toArray()
  const missing =
    b.status === "open"
      ? sql
          .exec<BatchView["missing"][number]>(
            `SELECT s.slug, s.awb_number AS awb, json_extract(s.true_recipient_json, '$.name') AS recipient FROM shipments s
             WHERE s.courier_code = ? AND ${WAITING}
               AND s.slug NOT IN (SELECT slug FROM pickup_batch_items WHERE undone_at IS NULL) ORDER BY s.issued_at`,
            b.courier_code,
          )
          .toArray()
      : []
  return { ...b, items, missing }
}

const PLATE = /^[A-Z]{1,2}\s?\d{1,4}\s?[A-Z]{0,3}$/

/** Driver handover: fields validated in Indonesian; every scanned INV moves to custody `handed_to_courier`. */
export function handover(
  sql: SqlStorage,
  batchId: string,
  p: { driverName: unknown; driverPhone: unknown; vehicleNo: unknown; signatureKey: string | null; photoKey: string | null; mode: "handed_over" | "dropped_at_branch"; actorId: string; /** The INVs on the screen that was signed. */ shown?: string[] | null },
  now: number,
): { ok: true; value: { handed: number } } | { ok: false; error: PickupError } {
  const b = readBatch(sql, batchId)
  if (!b) return err(404, "BATCH_NOT_FOUND", "Surat Jalan tidak ditemukan.")
  if (b.status !== "open") return err(409, "BATCH_CLOSED", "Surat Jalan ini sudah ditutup.")
  // One open batch is shared by every device: the signature stands only for the parcels its screen showed. Tested before
  // an empty batch, so a screen whose last parcel was taken out elsewhere reads the sheet again too.
  if (p.shown) {
    const inBatch = sql.exec<{ slug: string }>("SELECT slug FROM pickup_batch_items WHERE batch_id = ?", batchId).toArray()
    const shown = new Set(p.shown)
    if (inBatch.length !== shown.size || inBatch.some((i) => !shown.has(i.slug))) return err(409, "BATCH_CHANGED", "Isi Surat Jalan berubah dari perangkat lain. Periksa daftarnya, lalu selesaikan lagi.")
  }
  if (b.scanned_count === 0) return err(422, "EMPTY_BATCH", "Belum ada paket yang dipindai.")
  const fields: Record<string, string> = {}
  const name = typeof p.driverName === "string" ? p.driverName.replace(/\s+/g, " ").trim() : ""
  const phone = normalizePhone08(p.driverPhone)
  const plate = typeof p.vehicleNo === "string" ? p.vehicleNo.toUpperCase().replace(/\s+/g, " ").trim() : ""
  if (p.mode === "handed_over") {
    if (name.length < 2 || name.length > 60) fields.driverName = "Nama kurir 2–60 huruf."
    if (!phone) fields.driverPhone = "Nomor HP kurir tidak valid."
    if (plate.length < 3 || plate.length > 12 || !PLATE.test(plate)) fields.vehicleNo = "Nomor polisi tidak valid (contoh: D 1234 ABC)."
    if (!p.signatureKey && !p.photoKey) fields.signature = "Minta tanda tangan kurir atau foto Surat Jalan yang sudah ditandatangani."
  }
  if (Object.keys(fields).length) return err(422, "INVALID_HANDOVER", Object.values(fields)[0]!, fields)
  // Re-check every scanned INV at handover: one cancelled or changed since scanning blocks the manifest.
  const bad = sql
    .exec<{ slug: string }>(
      `SELECT i.slug FROM pickup_batch_items i JOIN shipments s ON s.slug = i.slug
       WHERE i.batch_id = ? AND NOT (s.dispatch_state = 'issued' AND s.status IN (${HANDOVER_STATUSES.map((x) => `'${x}'`).join(",")}) AND s.custody_stage = 'none') LIMIT 3`,
      batchId,
    )
    .toArray()
  if (bad.length) return err(409, "ITEM_NOT_READY", `INV ${bad.map((b) => b.slug.toUpperCase()).join(", ")} sudah dibatalkan atau statusnya berubah. Tekan Keluarkan di sebelah INV itu, lalu selesaikan Surat Jalan.`)
  sql.exec(
    "UPDATE pickup_batches SET status = ?, driver_name = ?, driver_phone = ?, driver_vehicle_no = ?, signature_r2_key = ?, signed_manifest_photo_r2_key = ?, handed_over_at = ?, handed_over_by = ? WHERE id = ?",
    p.mode,
    name || null,
    phone,
    plate || null,
    p.signatureKey,
    p.photoKey,
    now,
    p.actorId,
    batchId,
  )
  sql.exec("UPDATE pickup_batch_items SET unpaid_warning = (SELECT s.counter_payment_status = 'unpaid' FROM shipments s WHERE s.slug = pickup_batch_items.slug) WHERE batch_id = ?", batchId)
  const slugs = sql.exec<{ slug: string }>("SELECT slug FROM pickup_batch_items WHERE batch_id = ?", batchId).toArray()
  for (const { slug } of slugs) {
    recordCustody(sql, { slug, stage: "handed_to_courier", eventKey: `custody:${batchId}:${slug}` }, now)
    sql.exec("UPDATE shipments SET pickup_batch_id = ? WHERE slug = ?", batchId, slug)
  }
  return { ok: true, value: { handed: slugs.length } }
}

/**
 * `Paket Masih di Gerai` (owner, spec 04 §1.8): the parcel was signed for but never left. Only while Mengantar still
 * waits for the pickup and no courier scan is known, also one that moves no status (`FOUND_CATEGORIES`, or a loss: only
 * the courier that has a parcel can lose it). The caller runs
 * it in one transaction, so a scan recorded first wins. The line stays on its sheet; the INV waits for a pickup again.
 */
export function undoHandover(sql: SqlStorage, slug: string, reason: unknown, now: number): { ok: true; value: { batchId: string | null; reason: string } } | { ok: false; error: PickupError } {
  const s = sql.exec<{ dispatch_state: string; provider_status: string | null; custody_stage: string; pickup_batch_id: string | null; awb_number: string | null; mengantar_order_code: string | null }>("SELECT dispatch_state, provider_status, custody_stage, pickup_batch_id, awb_number, mengantar_order_code FROM shipments WHERE slug = ?", slug).toArray()[0]
  if (!s) return err(404, "NOT_FOUND", "Paket ini tidak terdaftar di gerai ini.")
  const why = typeof reason === "string" ? reason.replace(/\s+/g, " ").trim() : ""
  if (why.length < 5 || why.length > 200) return err(422, "REASON_REQUIRED", "Tulis alasannya, 5 sampai 200 karakter.", { reason: "Tulis alasannya, 5 sampai 200 karakter." })
  if (s.custody_stage !== "handed_to_courier") return err(409, "NOT_HANDED", "Paket ini tidak sedang tercatat di kurir.")
  if (s.dispatch_state !== "issued" || s.provider_status !== "ready_for_pickup") return err(409, "COURIER_HAS_IT", "Mengantar sudah tidak mencatat paket ini menunggu penjemputan, jadi serah terimanya tidak bisa dibatalkan.")
  const news = sql.exec<{ c: string | null; t: string | null }>("SELECT raw_category AS c, status_text AS t FROM shipment_events WHERE slug = ? AND source != 'local'", slug).toArray()
  if (news.some((e) => isLossReport(e.c, e.t))) return err(409, "COURIER_HAS_IT", "Kurir sudah melaporkan paket ini hilang, jadi serah terimanya tidak bisa dibatalkan.")
  if (news.some((e) => (FOUND_CATEGORIES as readonly string[]).includes((e.c ?? "").trim().toUpperCase()))) return err(409, "COURIER_HAS_IT", "Kurir sudah memindai paket ini, jadi serah terimanya tidak bisa dibatalkan.")
  // A webhook is stored first and applied a moment later: news of this parcel that still waits may be that scan.
  if (sql.exec("SELECT 1 FROM webhook_inbox WHERE state = 'received' AND (instr(raw_body, ?) > 0 OR instr(raw_body, ?) > 0) LIMIT 1", s.awb_number, s.mengantar_order_code).toArray().length) return err(409, "COURIER_NEWS_PENDING", "Ada kabar baru dari Mengantar untuk paket ini yang sedang diproses. Coba lagi sebentar lagi.")
  sql.exec("UPDATE pickup_batch_items SET undone_at = ? WHERE slug = ? AND undone_at IS NULL", now, slug)
  undoHandoverCustody(sql, slug, `custody:${s.pickup_batch_id}:${slug}`, now)
  return { ok: true, value: { batchId: s.pickup_batch_id, reason: why } }
}

const HISTORY_PAGE = 20

/** Every closed Surat Jalan, newest first; the id breaks ties, so a page never repeats or loses one. */
export function listBatches(sql: SqlStorage, page: number): { batches: BatchRow[]; page: number; pageSize: number; total: number; totalPages: number } {
  const total = sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM pickup_batches WHERE status != 'open'").one().c
  const totalPages = Math.max(1, Math.ceil(total / HISTORY_PAGE))
  const at = Math.min(page, totalPages)
  const batches = sql.exec<BatchRow>(`SELECT b.*, ${UNDONE_COUNT} FROM pickup_batches b WHERE b.status != 'open' ORDER BY b.handed_over_at DESC, b.id DESC LIMIT ? OFFSET ?`, HISTORY_PAGE, (at - 1) * HISTORY_PAGE).toArray()
  return { batches, page: at, pageSize: HISTORY_PAGE, total, totalPages }
}
