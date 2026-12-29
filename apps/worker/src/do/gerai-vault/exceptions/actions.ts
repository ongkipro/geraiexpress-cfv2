// What the `Kendala & Klaim` RPCs of the vault do (TASK-405, spec 04 §3).
import { settleWaiting } from "../../../notifications"
import { latestQuote } from "../dispatch"
import { claimRefund, payClaimFromMirror } from "../finance"
import { readSync } from "../tickets"
import type { ExceptionsOp, ExceptionsValue, ClaimPacket, VaultResult } from "../types"
import type { VaultHost } from "../core/host"
import { BILLED_GRAM_SQL, bucketCounts, closeClaim, expireClaims, listBucket, moveClaim, noteConflict, openClaim, syncClaimsFromTickets, type ExceptionError } from "./index"

export async function exceptionsOp(host: VaultHost, tenantId: string, actor: { userId: string; role: "gerai_admin" | "cashier" }, op: ExceptionsOp): Promise<{ ok: true; value: ExceptionsValue } | { ok: false; error: ExceptionError }> {
  const now = Date.now()
  const out = exceptionsTx(host, tenantId, actor, op, now)
  // `expireClaims` may have set or moved `claim_expiry`: install the alarm so an idle object still wakes for it.
  await host.armAlarm()
  return out
}

function exceptionsTx(host: VaultHost, tenantId: string, actor: { userId: string; role: "gerai_admin" | "cashier" }, op: ExceptionsOp, now: number): { ok: true; value: ExceptionsValue } | { ok: false; error: ExceptionError } {
  const sql = host.storage.sql
  return host.storage.transactionSync((): { ok: true; value: ExceptionsValue } | { ok: false; error: ExceptionError } => {
    if (op.op === "list") {
      // Draft claims expire on read too (not only when the status poll happens to run).
      followClaimTickets(host, tenantId, now)
      expireClaims(sql, now)
      // The rows show ticket and claim states from the mirror, so the page must know when that could not be read.
      const tickets = readSync(sql)
      return { ok: true, value: { kind: "list", counts: bucketCounts(sql, now), rows: listBucket(sql, op.bucket, now, op.age, op.filing), ticketsState: tickets.state, ticketsSyncedAt: tickets.last_ok_at } }
    }
    if (op.op === "claim") {
      // Only claim evidence (never a logo or a signature) can be attached, plus the Meja Retur photo. (The
      // app stores no scale photo: a weight appeal goes through Mengantar Live Chat, spec 04 §3.3.)
      const keys = op.evidenceIds.filter((x) => /^[0-9a-f-]{36}$/.test(x)).map((x) => sql.exec<{ r2_key: string }>("SELECT r2_key FROM media_objects WHERE id = ? AND purpose IN ('claim','evidence','return_photo')", x).toArray()[0]?.r2_key).filter((k): k is string => !!k)
      const intakePhoto = sql.exec<{ photo_r2_key: string | null }>("SELECT photo_r2_key FROM return_intakes WHERE slug = ?", op.slug).toArray()[0]?.photo_r2_key
      const r = openClaim(sql, tenantId, { slug: op.slug, kind: op.kind, note: op.note, evidence: [...(intakePhoto ? [intakePhoto] : []), ...keys], actorId: actor.userId, refunded: claimRefund(sql, op.slug) !== null }, now)
      if (!r.ok) return r
      payClaimFromMirror(sql, op.slug, now)
      followClaimTickets(host, tenantId, now) // the ticket may be older than the draft
      expireClaims(sql, now) // arms `claim_expiry` for the new draft's deadline
      host.audit(tenantId, now, "user", actor.userId, "claim.open", { slug: op.slug, kind: op.kind })
      return { ok: true, value: { kind: "claim", id: r.value.id, deadline_at: r.value.deadline_at } }
    }
    if (op.op === "move") {
      if (actor.role !== "gerai_admin" && op.to !== "submitted") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik yang mencatat hasil klaim." } }
      const r = moveClaim(sql, op.id, op.to, now)
      if (!r.ok) return r
      host.audit(tenantId, now, "user", actor.userId, "claim.move", { id: op.id, to: op.to })
      settleWaiting(sql, "claim_waiting", now)
      return { ok: true, value: { kind: "moved" } }
    }
    if (op.op === "close") {
      if (actor.role !== "gerai_admin") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik yang menutup klaim." } }
      followClaimTickets(host, tenantId, now)
      expireClaims(sql, now)
      const r = closeClaim(sql, tenantId, { slug: op.slug, kind: op.kind, actorId: actor.userId }, now)
      if (!r.ok) return r
      payClaimFromMirror(sql, op.slug, now) // what Mengantar already refunded was not given up
      host.audit(tenantId, now, "user", actor.userId, "claim.close", { slug: op.slug, kind: r.value.kind })
      settleWaiting(sql, "claim_waiting", now)
      return { ok: true, value: { kind: "moved" } }
    }
    if (actor.role !== "gerai_admin") return { ok: false, error: { status: 403, code: "OWNER_ONLY", message: "Hanya pemilik yang menangani status bertentangan." } }
    const r = noteConflict(sql, op.slug, op.note, op.resolve, now)
    if (!r.ok) return r
    host.audit(tenantId, now, "user", actor.userId, "conflict.note", { slug: op.slug, resolve: op.resolve })
    return { ok: true, value: { kind: "moved" } }
  })
}

/** Claims follow their `damaged` ticket (spec 04 §3.2): every move is audited, and the bell stops asking for filed work. */
export function followClaimTickets(host: VaultHost, tenantId: string, now: number): void {
  const sql = host.storage.sql
  host.storage.transactionSync(() => {
    for (const m of syncClaimsFromTickets(sql, now)) host.audit(tenantId, now, "system", null, "claim.move", m)
    settleWaiting(sql, "claim_waiting", now)
  })
}

/** Claim packet for a Mengantar claim ticket (spec 04 §3.2): INV facts, counter weight, frozen quote, evidence links. */
export function claimPacket(host: VaultHost, id: string): VaultResult<ClaimPacket | null> {
  const sql = host.storage.sql
  host.storage.transactionSync(() => expireClaims(sql, Date.now())) // the text names a deadline that a later courier event can move
  const c = sql.exec<{ shipment_slug: string; kind: string; status: string; deadline_at: number | null; note: string | null; evidence_json: string }>("SELECT shipment_slug, kind, status, deadline_at, note, evidence_json FROM shipment_claims WHERE id = ?", id).toArray()[0]
  if (!c) return { ok: true, value: null }
  const s = sql.exec<Pick<ClaimPacket, "awb_number" | "courier_code" | "mengantar_order_code" | "actual_weight_gram" | "billable_weight_gram" | "content_declaration_text" | "cod_goods_amount_idr" | "issued_at" | "cod_fee_mode" | "cod_collection_total_idr">>(
    `SELECT s.awb_number, s.courier_code, s.mengantar_order_code, s.actual_weight_gram, ${BILLED_GRAM_SQL} AS billable_weight_gram, s.content_declaration_text, s.cod_goods_amount_idr, s.issued_at, s.cod_fee_mode, s.cod_collection_total_idr FROM shipments s WHERE s.slug = ?`,
    c.shipment_slug,
  ).one()
  return { ok: true, value: { slug: c.shipment_slug, kind: c.kind, status: c.status, deadline_at: c.deadline_at, note: c.note, evidenceKeys: JSON.parse(c.evidence_json) as string[], ...s, declared_value_idr: latestQuote(sql, c.shipment_slug)?.declared_value_idr ?? null } }
}
