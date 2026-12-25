// `Kendala & Klaim` (TASK-405, spec 04 §3): five sub-filters over this tenant's INVs, per-courier claim countdowns
// (data in `@gx/domain/claims`), claim records with a ready-to-send packet, conflict notes, and the stuck sweep.
import { claimDeadline, countdown, stuckBand, weightAppeal, type Anchors, type ClaimKind, type WeightAppeal } from "@gx/domain/claims"
import { ticketsOf, type TicketRef } from "../tickets"

export type ExceptionError = { status: number; code: string; message: string; fields?: Record<string, string> }
const err = (status: number, code: string, message: string, fields?: Record<string, string>): { ok: false; error: ExceptionError } => ({ ok: false, error: { status, code, message, fields } })

export type Bucket = "tidak_bergerak" | "gagal_antar" | "selisih_berat" | "bisa_klaim" | "bertentangan" | "perlu_tindakan"

export type ExceptionRow = {
  slug: string
  awb: string | null
  courier: string
  status: string
  provider_status: string | null
  recipient: string | null
  last_scan_at: number | null
  band: string | null
  claim_kind: ClaimKind | null
  deadline_at: number | null
  countdown: { label: string; tone: string; expired: boolean } | null
  /** `ticketId`: the INV's `damaged` ticket; the claim then follows it and is never moved by hand. */
  claim: { id: string; status: string; kind: string; ticketId: string | null } | null
  tickets: TicketRef[]
  /** Newest courier sentence of a failed delivery, only in the `gagal_antar` bucket; null = the courier sent none. */
  courier_note: { text: string; at: number } | null
  adjustment_idr: number | null
  /** Weighed and billed at the counter, frozen at issue; the courier's own weight is not reported by Mengantar. */
  actual_weight_gram: number | null
  billable_weight_gram: number | null
  /** Filing deadline of a weight appeal; only in the `selisih_berat` bucket. */
  weight_appeal: WeightAppeal | null
  conflict_note: string | null
  /** The courier cancelled it before pickup and the cancel at Mengantar still has to be finished (spec 04 §3). */
  courier_cancelled: boolean
  /** Only a Non-COD order was charged when it was created, so only its fee comes back. */
  cod: boolean
}

type Ship = {
  slug: string
  awb_number: string | null
  courier_code: string
  status: string
  provider_status: string | null
  custody_stage: string
  last_provider_event_at: number | null
  issued_at: number | null
  stuck_attention_at: number | null
  provider_status_conflict_at: number | null
  conflict_note: string | null
  conflict_resolved_at: number | null
  true_recipient_json: string | null
}

function anchorsOf(sql: SqlStorage, s: Ship): Anchors {
  const ev = sql.exec<{ mapped_status: string | null; event_at: number }>("SELECT mapped_status, event_at FROM shipment_events WHERE slug = ? AND source != 'local' ORDER BY event_at", s.slug).toArray()
  const first = (m: string[]) => ev.find((e) => e.mapped_status && m.includes(e.mapped_status))?.event_at ?? null
  const pickedUp = sql.exec<{ t: number | null }>("SELECT MIN(event_at) AS t FROM shipment_events WHERE slug = ? AND (mapped_status = 'in_transit' OR raw_category = 'handed_to_courier')", s.slug).one().t
  return { lastStatusAt: s.last_provider_event_at, lostAt: first(["lost"]), pickedUpAt: pickedUp ?? s.issued_at, deliveredOrRtsAt: first(["delivered", "rts_in_transit", "provider_returned"]) }
}

function weightAppealOf(sql: SqlStorage, s: Ship, now: number): WeightAppeal {
  // The order exists at Mengantar from its successful `create_order`; an order held for balance gets `issued_at` later.
  const created = sql.exec<{ t: number | null }>("SELECT MIN(created_at) AS t FROM dispatch_journal WHERE slug = ? AND op = 'create_order' AND state = 'done'", s.slug).one().t
  const first = (m: string) => sql.exec<{ t: number | null }>("SELECT MIN(event_at) AS t FROM shipment_events WHERE slug = ? AND source != 'local' AND mapped_status = ?", s.slug, m).one().t
  return weightAppeal(s.courier_code, { createdAt: created ?? s.issued_at, deliveredAt: first("delivered"), returnedAt: first("provider_returned") }, now)
}

/** Which claim the INV qualifies for (if any): lost → hilang; damaged at Meja Retur → rusak; else any open claim. */
function claimKindOf(sql: SqlStorage, s: Ship): ClaimKind | null {
  if (s.provider_status === "lost") return "hilang"
  const intake = sql.exec<{ condition: string }>("SELECT condition FROM return_intakes WHERE slug = ?", s.slug).toArray()[0]
  if (intake && intake.condition !== "baik") return "rusak"
  // A claim opened by hand (e.g. `isi_kurang`, or `rusak` on a delivered parcel) stays visible and manageable.
  return (sql.exec<{ kind: ClaimKind }>("SELECT kind FROM shipment_claims WHERE shipment_slug = ? ORDER BY created_at DESC LIMIT 1", s.slug).toArray()[0]?.kind as ClaimKind | undefined) ?? null
}

/**
 * `Bisa Klaim` holds open work only: lost, a damaged return or a claim opened by hand, until the INV's latest claim is
 * paid or rejected or Mengantar decided its ticket. An expired claim stays: Mengantar still accepts a late one.
 */
const CLAIMABLE = `(s.provider_status = 'lost' OR s.slug IN (SELECT slug FROM return_intakes WHERE condition != 'baik') OR s.slug IN (SELECT shipment_slug FROM shipment_claims))
  AND COALESCE((SELECT k.status FROM shipment_claims k WHERE k.shipment_slug = s.slug ORDER BY k.created_at DESC, k.id DESC LIMIT 1), '') NOT IN ('rejected','paid')
  AND NOT EXISTS (SELECT 1 FROM mengantar_tickets m WHERE m.shipment_slug = s.slug AND m.type = 'damaged' AND m.claim_result IN ('Approved','Disapproved'))`
/** A claimable INV nobody filed yet: no claim from `submitted` on and no `damaged` ticket (bell kind `claim_waiting`). */
export const CLAIM_UNFILED_SQL = `SELECT 1 FROM shipments s WHERE ${CLAIMABLE}
  AND NOT EXISTS (SELECT 1 FROM shipment_claims k WHERE k.shipment_slug = s.slug AND k.status NOT IN ('draft','expired'))
  AND NOT EXISTS (SELECT 1 FROM mengantar_tickets m WHERE m.shipment_slug = s.slug AND m.type = 'damaged')`
export const claimUnfiled = (sql: SqlStorage, slug: string): boolean => sql.exec(`${CLAIM_UNFILED_SQL} AND s.slug = ?`, slug).toArray().length > 0

/**
 * The courier cancelled an issued parcel nobody handed over: Mengantar deletes the order (and returns the fee of a paid
 * one) only after our own cancel. `CANCEL_REFUSED`: Mengantar already answered such a cancel with "not deleted", which
 * is final. A refusal from before we knew of the courier's cancellation says nothing about it: that order was still
 * active. Compared with when the cancellation was first recorded: Mengantar can send it again, with a newer time.
 */
const COURIER_CANCELLED = "s.dispatch_state = 'issued' AND s.provider_status = 'cancelled' AND s.custody_stage = 'none'"
const CANCEL_REFUSED = `COALESCE((SELECT j.error GLOB 'NOT_DELETED*' AND j.created_at >= COALESCE((SELECT MIN(e.recorded_at) FROM shipment_events e WHERE e.slug = s.slug AND e.source != 'local' AND e.mapped_status = 'cancelled'), 0)
    FROM dispatch_journal j WHERE j.slug = s.slug AND j.op = 'cancel_order' ORDER BY j.created_at DESC, j.rowid DESC LIMIT 1), 0)`
/** The courier cancelled it and our own cancel still has to finish it. */
const CANCEL_WAITS = `(${COURIER_CANCELLED} AND NOT ${CANCEL_REFUSED})`
/** `Perlu Tindakan` over `shipments s`: the bucket, the tab badge and the Beranda count that opens it. */
export const NEEDS_ACTION_WHERE = `(s.dispatch_state IN ('failed','reconciliation_needed','cancel_unknown') OR ${CANCEL_WAITS})`
/** The same two answers for one INV: our cancel still has to finish it, or Mengantar refused and only a ticket helps. */
export function courierCancel(sql: SqlStorage, slug: string): { courier_cancelled: boolean; cancel_refused: boolean } {
  const r = sql.exec<{ waits: number | null; refused: number | null }>(`SELECT ${CANCEL_WAITS} AS waits, (${COURIER_CANCELLED} AND ${CANCEL_REFUSED}) AS refused FROM shipments s WHERE s.slug = ?`, slug).toArray()[0]
  return { courier_cancelled: r?.waits === 1, cancel_refused: r?.refused === 1 }
}

const BUCKET_WHERE: Record<Bucket, string> = {
  tidak_bergerak: "s.status IN ('in_transit','handed_to_courier') AND s.last_provider_event_at IS NOT NULL AND s.last_provider_event_at < ?",
  gagal_antar: "s.status = 'undelivery_hold'",
  selisih_berat: "s.slug IN (SELECT shipment_slug FROM finance_discrepancies WHERE kind = 'adjustment' AND resolved_at IS NULL)",
  bisa_klaim: CLAIMABLE,
  bertentangan: "s.provider_status_conflict_at IS NOT NULL AND s.conflict_resolved_at IS NULL",
  // Issuing/cancelling problems that need a person (also counted in the `Kendala & Klaim` tab badge).
  perlu_tindakan: NEEDS_ACTION_WHERE,
}

/**
 * The tab badge uses exactly the union of the bucket predicates with the same live 48-hour cut-off as the buckets
 * (an integer literal for `now − 48 h`, so the composed listing SQL needs no extra bound parameter).
 */
export function kendalaWhere(now: number): string {
  const cutoff = Math.trunc(now - 48 * 3600_000)
  return `(${(Object.keys(BUCKET_WHERE) as Bucket[]).map((b) => (b === "tidak_bergerak" ? BUCKET_WHERE[b].replace("?", String(cutoff)) : BUCKET_WHERE[b])).map((w) => `(${w})`).join(" OR ")})`
}

export function bucketCounts(sql: SqlStorage, now: number): Record<Bucket, number> {
  const out = {} as Record<Bucket, number>
  for (const b of Object.keys(BUCKET_WHERE) as Bucket[]) {
    out[b] = sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments s WHERE ${BUCKET_WHERE[b]}`, ...(b === "tidak_bergerak" ? [now - 48 * 3600_000] : [])).one().c
  }
  return out
}

/**
 * Age of a `tidak_bergerak` row, on the bands of `stuckBand` (@gx/domain/claims): `2-4` = 2 to 4 days without a scan,
 * `5+` = 5 days or more. Beranda counts and the Kendala list use this same predicate, so a count equals its list.
 */
export type StuckAge = "2-4" | "5+"
export const STUCK_AGES: readonly StuckAge[] = ["2-4", "5+"]
const AGE_SQL: Record<StuckAge, string> = { "2-4": " AND s.last_provider_event_at >= ?", "5+": " AND s.last_provider_event_at < ?" }
/** Both bands split at 5 days without a scan. */
const fiveDays = (now: number) => now - 5 * 86_400_000

export function stuckAgeCounts(sql: SqlStorage, now: number): Record<StuckAge, number> {
  const out = {} as Record<StuckAge, number>
  for (const a of STUCK_AGES) out[a] = sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments s WHERE ${BUCKET_WHERE.tidak_bergerak}${AGE_SQL[a]}`, now - 48 * 3600_000, fiveDays(now)).one().c
  return out
}

export function listBucket(sql: SqlStorage, bucket: Bucket, now: number, age?: StuckAge): ExceptionRow[] {
  const aged = bucket === "tidak_bergerak" && age ? age : null
  const rows = sql
    .exec<Ship & Pick<ExceptionRow, "actual_weight_gram" | "billable_weight_gram"> & { cancel_waits: number | null; cod_fee_mode: string | null }>(
      `SELECT s.slug, s.awb_number, s.courier_code, s.status, s.provider_status, s.custody_stage, s.last_provider_event_at, s.issued_at, s.stuck_attention_at,
              s.provider_status_conflict_at, s.conflict_note, s.conflict_resolved_at, s.true_recipient_json, s.actual_weight_gram, s.billable_weight_gram, ${CANCEL_WAITS} AS cancel_waits, s.cod_fee_mode
       FROM shipments s WHERE ${BUCKET_WHERE[bucket]}${aged ? AGE_SQL[aged] : ""} ORDER BY COALESCE(s.last_provider_event_at, s.issued_at) LIMIT 200`,
      ...(bucket === "tidak_bergerak" ? [now - 48 * 3600_000] : []),
      ...(aged ? [fiveDays(now)] : []),
    )
    .toArray()
  const tickets = ticketsOf(sql, rows.map((s) => s.slug))
  return rows.map((s) => {
    const kind = claimKindOf(sql, s)
    const claim = kind ? (sql.exec<{ id: string; status: string; kind: string; deadline_at: number | null }>("SELECT id, status, kind, deadline_at FROM shipment_claims WHERE shipment_slug = ? AND kind = ?", s.slug, kind).toArray()[0] ?? null) : null
    const deadline = kind ? (claim?.deadline_at ?? claimDeadline(s.courier_code, kind, anchorsOf(sql, s))) : null
    const adj = sql.exec<{ a: number | null }>("SELECT SUM(ABS(COALESCE(actual_idr, 0))) AS a FROM finance_discrepancies WHERE shipment_slug = ? AND kind = 'adjustment' AND resolved_at IS NULL", s.slug).one().a
    const mine = tickets.get(s.slug) ?? []
    // Only a failed-delivery entry: an older transit sentence would read as the reason.
    const note =
      bucket === "gagal_antar"
        ? (sql.exec<{ text: string; at: number }>("SELECT status_text AS text, event_at AS at FROM shipment_events WHERE slug = ? AND mapped_status = 'undelivery_hold' AND status_text IS NOT NULL ORDER BY event_at DESC, recorded_at DESC LIMIT 1", s.slug).toArray()[0] ?? null)
        : null
    return {
      slug: s.slug,
      awb: s.awb_number,
      courier: s.courier_code,
      status: s.status,
      provider_status: s.provider_status,
      recipient: s.true_recipient_json ? ((JSON.parse(s.true_recipient_json) as { name?: string }).name ?? null) : null,
      last_scan_at: s.last_provider_event_at,
      band: stuckBand(s.last_provider_event_at, now),
      claim_kind: kind,
      deadline_at: deadline,
      countdown: kind ? countdown(deadline, now) : null,
      claim: claim ? { id: claim.id, status: claim.status, kind: claim.kind, ticketId: mine.find((t) => t.type === "damaged")?.ticketId ?? null } : null,
      tickets: mine,
      courier_note: note,
      adjustment_idr: adj,
      actual_weight_gram: s.actual_weight_gram,
      billable_weight_gram: s.billable_weight_gram,
      weight_appeal: bucket === "selisih_berat" ? weightAppealOf(sql, s, now) : null,
      conflict_note: s.conflict_note,
      courier_cancelled: s.cancel_waits === 1,
      cod: (s.cod_fee_mode ?? "none") !== "none",
    }
  })
}

/** Opens (or returns) a claim with the deadline frozen at creation; refused when the window already closed. */
export function openClaim(sql: SqlStorage, tenantId: string, p: { slug: string; kind: unknown; note: unknown; evidence: string[]; actorId: string }, now: number): { ok: true; value: { id: string; deadline_at: number | null } } | { ok: false; error: ExceptionError } {
  const s = sql.exec<Ship>("SELECT slug, awb_number, courier_code, status, provider_status, custody_stage, last_provider_event_at, issued_at, stuck_attention_at, provider_status_conflict_at, conflict_note, conflict_resolved_at, true_recipient_json FROM shipments WHERE slug = ?", p.slug).toArray()[0]
  if (!s) return err(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
  const kind = (["rusak", "hilang", "isi_kurang"] as const).find((k) => k === p.kind)
  if (!kind) return err(422, "INVALID_KIND", "Pilih jenis klaim.", { kind: "Pilih jenis klaim." })
  if (!s.awb_number) return err(409, "NO_AWB", "Kiriman ini belum punya resi.")
  const existing = sql.exec<{ id: string; deadline_at: number | null }>("SELECT id, deadline_at FROM shipment_claims WHERE shipment_slug = ? AND kind = ?", p.slug, kind).toArray()[0]
  if (existing) return { ok: true, value: existing }
  const deadline = claimDeadline(s.courier_code, kind, anchorsOf(sql, s))
  if (deadline !== null && deadline <= now) return err(409, "CLAIM_EXPIRED", "Batas waktu klaim untuk ekspedisi ini sudah lewat.")
  const note = typeof p.note === "string" ? p.note.replace(/\s+/g, " ").trim().slice(0, 500) || null : null
  const id = crypto.randomUUID()
  sql.exec(
    "INSERT INTO shipment_claims (id, tenant_id, shipment_slug, kind, status, deadline_at, note, evidence_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)",
    id,
    tenantId,
    p.slug,
    kind,
    deadline,
    note,
    JSON.stringify(p.evidence.slice(0, 10)),
    p.actorId,
    now,
    now,
  )
  return { ok: true, value: { id, deadline_at: deadline } }
}

const NEXT: Record<string, string[]> = { draft: ["submitted"], submitted: ["approved", "rejected"], approved: ["paid"], rejected: [], paid: [], expired: [] }

export function moveClaim(sql: SqlStorage, id: string, to: unknown, now: number): { ok: true } | { ok: false; error: ExceptionError } {
  const c = sql.exec<{ shipment_slug: string; status: string; deadline_at: number | null }>("SELECT shipment_slug, status, deadline_at FROM shipment_claims WHERE id = ?", id).toArray()[0]
  if (!c) return err(404, "CLAIM_NOT_FOUND", "Klaim tidak ditemukan.")
  if (ticketsOf(sql, [c.shipment_slug]).get(c.shipment_slug)?.some((t) => t.type === "damaged")) return err(409, "CLAIM_FOLLOWS_TICKET", "Status klaim ini mengikuti tiket Mengantar.")
  const target = String(to)
  if (!NEXT[c.status]?.includes(target)) return err(409, "INVALID_TRANSITION", "Status klaim tidak bisa diubah ke tahap ini.")
  if (target === "submitted" && c.deadline_at !== null && c.deadline_at <= now) {
    sql.exec("UPDATE shipment_claims SET status = 'expired', updated_at = ? WHERE id = ?", now, id)
    return err(409, "CLAIM_EXPIRED", "Batas waktu klaim untuk ekspedisi ini sudah lewat.")
  }
  sql.exec(
    `UPDATE shipment_claims SET status = ?, submitted_at = CASE WHEN ? = 'submitted' THEN ? ELSE submitted_at END, decided_at = CASE WHEN ? IN ('approved','rejected') THEN ? ELSE decided_at END, updated_at = ? WHERE id = ?`,
    target,
    target,
    now,
    target,
    now,
    now,
    id,
  )
  return { ok: true }
}

export type ClaimMove = { id: string; from: string; to: "submitted" | "approved" | "rejected"; ticketId: string }

/**
 * The claim of an INV follows its `damaged` ticket (Mengantar decides, spec 04 §3.2): the newest claim that is not paid
 * becomes `approved`, `rejected`, or `submitted` while Mengantar has not decided (also from `expired`, and from
 * `rejected` on an appeal). One idempotent pass over the whole mirror: it also repairs rows older than this rule and
 * replies that bypass `upsertTicket`. Returns the moves; the caller writes the audit.
 */
export function syncClaimsFromTickets(sql: SqlStorage, now: number): ClaimMove[] {
  const moves = sql
    .exec<ClaimMove & { filed_at: number | null; ticket_at: number }>(
      `WITH t AS (
         SELECT shipment_slug, ticket_id, created_at, updated_at, CASE claim_result WHEN 'Approved' THEN 'approved' WHEN 'Disapproved' THEN 'rejected' ELSE 'submitted' END AS target,
                ROW_NUMBER() OVER (PARTITION BY shipment_slug ORDER BY updated_at DESC, ticket_id DESC) AS n
         FROM mengantar_tickets WHERE type = 'damaged' AND shipment_slug IS NOT NULL
       ), c AS (
         SELECT id, shipment_slug, status, ROW_NUMBER() OVER (PARTITION BY shipment_slug ORDER BY created_at DESC, id DESC) AS n
         FROM shipment_claims WHERE status != 'paid'
       )
       SELECT c.id, c.status AS "from", t.target AS "to", t.ticket_id AS ticketId, t.created_at AS filed_at, t.updated_at AS ticket_at
       FROM c JOIN t ON t.shipment_slug = c.shipment_slug AND t.n = 1 WHERE c.n = 1 AND c.status != t.target`,
    )
    .toArray()
  for (const m of moves) {
    sql.exec("UPDATE shipment_claims SET status = ?, submitted_at = COALESCE(submitted_at, ?), decided_at = ?, updated_at = ? WHERE id = ?", m.to, m.filed_at ?? now, m.to === "submitted" ? null : m.ticket_at, now, m.id)
  }
  return moves.map((m) => ({ id: m.id, from: m.from, to: m.to, ticketId: m.ticketId }))
}

/** Marks the approved/submitted claim of an INV paid. The sync calls it only for a refund of kind `claim` (`refundKind`, spec 09 §2.2). */
export function markClaimPaid(sql: SqlStorage, slug: string, invoiceId: string, now: number): number {
  return sql.exec("UPDATE shipment_claims SET status = 'paid', paid_invoice_id = ?, decided_at = COALESCE(decided_at, ?), updated_at = ? WHERE shipment_slug = ? AND status IN ('submitted','approved') RETURNING id", invoiceId, now, now, slug).toArray().length
}

/** Owner note on a `Status Bertentangan` item; `resolve` closes it (custody stays as verified). */
export function noteConflict(sql: SqlStorage, slug: string, note: unknown, resolve: boolean, now: number): { ok: true } | { ok: false; error: ExceptionError } {
  const n = typeof note === "string" ? note.replace(/\s+/g, " ").trim() : ""
  if (n.length < 5 || n.length > 300) return err(422, "NOTE_REQUIRED", "Tulis catatan hasil pengecekan (min. 5 huruf).", { note: "Wajib diisi." })
  const r = sql.exec("UPDATE shipments SET conflict_note = ?, conflict_resolved_at = ? WHERE slug = ? AND provider_status_conflict_at IS NOT NULL RETURNING slug", n, resolve ? now : null, slug).toArray()
  return r.length ? { ok: true } : err(404, "NO_CONFLICT", "Kiriman ini tidak sedang bertentangan.")
}

/** Expires drafts whose window closed (daily sweep alongside `flagStuck`). */
export function expireClaims(sql: SqlStorage, now: number): number {
  const n = sql.exec("UPDATE shipment_claims SET status = 'expired', updated_at = ? WHERE status = 'draft' AND deadline_at IS NOT NULL AND deadline_at <= ? RETURNING id", now, now).toArray().length
  // Draft claims expire on their own deadline even in an idle gerai (no poll, no reads): one timer at the next one.
  const next = sql.exec<{ at: number | null }>("SELECT MIN(deadline_at) AS at FROM shipment_claims WHERE status = 'draft' AND deadline_at IS NOT NULL").one().at
  if (next !== null) sql.exec("INSERT INTO vault_timers (name, due_at) VALUES ('claim_expiry', ?) ON CONFLICT(name) DO UPDATE SET due_at = excluded.due_at", next)
  else sql.exec("DELETE FROM vault_timers WHERE name = 'claim_expiry'")
  return n
}
