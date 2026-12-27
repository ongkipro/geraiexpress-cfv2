// What the shift and sender COD payout RPCs of the vault do (TASK-307, spec 03 §1.2 and §4).
import { revokeForShift } from "../customer-display"
import type { ShiftOp, ShiftView, PayoutOp, PayoutView } from "../types"
import type { VaultHost } from "../core/host"
import { closeShift, openShift, openShiftOf, senderPayout, shiftTotals, voidSenderPayout, VARIANCE_REASON_LABEL, type ShiftError, type ShiftRow } from "./index"

/**
 * The shift this request already opened or closed (AGENTS §3.3): a retry after a lost answer gets that shift and writes
 * nothing. The audit row of the change is the record of its key, so no column is needed; a refused request leaves none
 * and may be sent again with the same key.
 * lazy: reads the audit rows of one action unindexed; give the key a column if a gerai ever has enough shifts to feel it.
 */
function priorShift(sql: SqlStorage, userId: string, op: "open" | "close", key: string, amount: unknown): { ok: true; value: ShiftRow } | { ok: false; error: ShiftError } | null {
  const row = sql
    .exec<ShiftRow & { audit_action: string }>(
      `SELECT s.*, a.action AS audit_action FROM audit_logs a JOIN cashier_shifts s ON s.id = json_extract(a.metadata_json, '$.shiftId')
       WHERE a.action IN ('shift.open', 'shift.close') AND a.actor_id = ? AND json_extract(a.metadata_json, '$.key') = ? LIMIT 1`,
      userId,
      key,
    )
    .toArray()[0]
  if (!row) return null
  const { audit_action, ...shift } = row
  if (audit_action !== `shift.${op}` || Number(amount) !== (op === "open" ? shift.opening_float_idr : shift.counted_cash_idr)) return { ok: false, error: { status: 409, code: "IDEMPOTENCY_KEY_REUSED", message: "Shift ini sudah tercatat dengan jumlah lain. Muat ulang halaman untuk melihatnya." } }
  return { ok: true, value: shift as ShiftRow }
}

export function shiftOp(host: VaultHost, tenantId: string, actor: { userId: string; role: "gerai_admin" | "cashier" }, op: ShiftOp): { ok: true; value: ShiftView } | { ok: false; error: ShiftError } {
  const sql = host.storage.sql
  const now = Date.now()
  return host.storage.transactionSync((): { ok: true; value: ShiftView } | { ok: false; error: ShiftError } => {
    if (op.op === "current") {
      const sh = openShiftOf(sql, actor.userId)
      return { ok: true, value: { shift: sh, totals: sh ? shiftTotals(sql, sh) : null, shifts: [] } }
    }
    if (op.op === "open") {
      const prior = priorShift(sql, actor.userId, "open", op.idempotencyKey, op.floatIdr)
      if (prior) return prior.ok ? { ok: true, value: { shift: prior.value, totals: shiftTotals(sql, prior.value), shifts: [] } } : prior
      const r = openShift(sql, tenantId, actor.userId, op.floatIdr, now)
      if (r.ok) host.audit(tenantId, now, "user", actor.userId, "shift.open", { shiftId: r.value.id, float: r.value.opening_float_idr, key: op.idempotencyKey })
      return r.ok ? { ok: true, value: { shift: r.value, totals: shiftTotals(sql, r.value), shifts: [] } } : r
    }
    if (op.op === "close") {
      const prior = priorShift(sql, actor.userId, "close", op.idempotencyKey, op.countedCashIdr)
      const r0 = prior ? (prior.ok ? { ok: true as const, value: { ...prior.value, totals: shiftTotals(sql, prior.value) } } : prior) : closeShift(sql, actor.userId, op, now)
      const r: { ok: true; value: ShiftView & { variance_idr: number | null; id: string; variance_reason_code: string | null; variance_note: string | null } } | { ok: false; error: ShiftError } = r0.ok
        ? { ok: true, value: { shift: r0.value, totals: r0.value.totals, shifts: [], variance_idr: r0.value.variance_idr, id: r0.value.id, variance_reason_code: r0.value.variance_reason_code, variance_note: r0.value.variance_note } }
        : r0
      if (prior) return r
      if (r.ok) host.audit(tenantId, now, "user", actor.userId, "shift.close", { shiftId: r.value.id, variance: r.value.variance_idr, reason: r.value.variance_reason_code, key: op.idempotencyKey })
      // PR-22: the customer displays paired inside this shift end with it (spec 03 §5.1).
      if (r.ok) revokeForShift(sql, r.value.id, now)
      // A non-zero variance is surfaced to the owner (Dashboard alert card + notification).
      if (r.ok && r.value.variance_idr !== 0) {
        sql.exec(
          "INSERT INTO notifications (id, tenant_id, kind, audience, title, body, link, created_at) VALUES (?, ?, 'system', 'owner', ?, ?, '/kasir/shift', ?)",
          crypto.randomUUID(),
          tenantId,
          `Selisih kas shift Rp ${Math.abs(r.value.variance_idr ?? 0).toLocaleString("id-ID")} (${(r.value.variance_idr ?? 0) > 0 ? "lebih" : "kurang"})`,
          `${VARIANCE_REASON_LABEL[r.value.variance_reason_code as keyof typeof VARIANCE_REASON_LABEL] ?? "Selisih lain"}: ${r.value.variance_note}`.slice(0, 300),
          now,
        )
      }
      return r
    }
    // Owner sees every shift; a Kasir only their own.
    const rows = sql
      .exec<ShiftRow>(`SELECT * FROM cashier_shifts ${actor.role === "gerai_admin" ? "" : "WHERE cashier_user_id = ?"} ORDER BY opened_at DESC LIMIT ?`, ...(actor.role === "gerai_admin" ? [] : [actor.userId]), Math.min(100, op.limit ?? 30))
      .toArray()
    return { ok: true, value: { shift: null, totals: null, shifts: rows.map((r) => ({ ...r, totals: shiftTotals(sql, r) })) } }
  })
}

export function payoutOp(host: VaultHost, tenantId: string, actor: { userId: string; role: "gerai_admin" | "cashier" }, op: PayoutOp): { ok: true; value: { receipt: PayoutView; replayed: boolean; remaining?: number } } | { ok: false; error: ShiftError } {
  const sql = host.storage.sql
  const now = Date.now()
  const cashierMayPay = sql.exec<{ cashier_may_pay_sender_cod: number }>("SELECT cashier_may_pay_sender_cod FROM tenant_settings LIMIT 1").toArray()[0]?.cashier_may_pay_sender_cod === 1
  return host.storage.transactionSync(() => {
    const shiftId = openShiftOf(sql, actor.userId)?.id ?? null
    if (op.op === "payout") {
      const r = senderPayout(sql, tenantId, { slug: op.slug, amountIdr: op.amountIdr, method: op.method, idempotencyKey: op.idempotencyKey, actorId: actor.userId, role: actor.role, cashierMayPay, shiftId, override: op.override }, now)
      if (r.ok && !r.replayed) host.audit(tenantId, now, "user", actor.userId, "cod.sender_payout", { slug: op.slug, amount: r.value.amount_idr, method: r.value.method, override: typeof op.override === "string" ? op.override : null })
      return r.ok ? { ok: true as const, value: { receipt: r.value, replayed: r.replayed, remaining: r.remaining } } : r
    }
    const r = voidSenderPayout(sql, tenantId, { slug: op.slug, receiptId: op.receiptId, reason: op.reason, idempotencyKey: op.idempotencyKey, actorId: actor.userId, role: actor.role, shiftId }, now)
    if (r.ok && !r.replayed) host.audit(tenantId, now, "user", actor.userId, "cod.sender_payout_void", { slug: op.slug, receiptId: op.receiptId })
    return r.ok ? { ok: true as const, value: { receipt: r.value, replayed: r.replayed } } : r
  })
}
