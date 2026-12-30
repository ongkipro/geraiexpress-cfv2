// `/keuangan` read model (TASK-401, visual 06 §3, spec 02 §3.5/§4, spec 09). Owner only (the API refuses Kasir).
// The two period lists (Mutasi, Laba per Kiriman) are in `lists.ts`. Estimasi Laba and Laba Kas are computed separately with the same predicates as the dashboard; never summed.
import { resolvePreset, type Period } from "@gx/domain/period"
import { ISSUED_WHERE } from "../listing"
import { ADJUSTMENT_DEBIT_SQL } from "./debits"
import { reserveOf, type ReserveRow } from "./reserve"

export interface FinanceView {
  summary: {
    balance: number | null
    safeBalance: number | null
    reserve: number
    codWaiting: { count: number; amount: number }
    counterToday: { tunai: number; qris: number; transfer: number }
    /** `amount` is null while any held INV has no known net cost. */
    unpaidHold: { count: number; amount: number | null }
    payableToSenders: number
    /** Both: null = INV were issued in the period and none has a known figure yet; 0 only when it is a real 0. */
    estimated_margin_idr: number | null
    cash_profit_idr: number | null
    lastSync: { at: number | null; status: string | null; error: string | null }
  }
  /**
   * Internal, for the API v1 boundary only (its `unpaidHold.amount` stays the integer it always was): the held sum with
   * an unknown net cost counted as 0. The app route removes it; Keuangan shows no amount while a cost is unknown.
   */
  unpaidHoldPartialIdr: number
  /** INV of the period that Laba Kas still waits for, as on Beranda (`CASH_PENDING_SQL`); unpaid ones are not in it. */
  cashProfitPending: number
  discrepancies: Array<{ id: string; kind: string; invoice_id: string; shipment_slug: string | null; expected_idr: number | null; actual_idr: number | null; detail: string | null; created_at: number }>
  /** Every open Selisih; `discrepancies` holds the newest 100 of them. */
  discrepancyCount: number
  reserve: ReserveRow[]
  /** COD paid out to senders minus reversals, today (WIB); null = neither happened today. Never part of `counterToday`. */
  codPaidOutToday: { tunai: number; transfer: number } | null
  shifts: Array<{ id: string; opened_at: number; closed_at: number | null; variance_idr: number | null; expected_cash_idr: number | null; counted_cash_idr: number | null; state: string }>
}

const n = (v: unknown) => (typeof v === "number" ? v : 0)
/**
 * A SUM over rows that exist: NULL (no known row) stays null; no rows at all is an exact 0. The one rule for the
 * profit sums of Keuangan and Beranda (`ownerDashboard`).
 */
export const known = (rows: number, v: unknown) => (rows === 0 ? 0 : typeof v === "number" ? v : null)

/** Statuses whose COD does not come: Mengantar pays nothing for them and `senderPayout` refuses them. `cancelled` = by the courier. */
export const COD_LOST_STATUS_SQL = "s.status IN ('rts_in_transit','provider_returned','rts_at_gerai','rts_returned_to_sender','lost','cancelled')"
/**
 * A returned, lost or cancelled COD INV of which Mengantar neither paid nor took anything, and whose sender got no COD
 * early: its Laba Kas is not waiting for a reconciliation.
 */
export const COD_LOST_SQL = `(COALESCE(s.cod_fee_mode, 'none') != 'none' AND s.reconciled_provider_cod_credit_idr IS NULL AND s.reconciled_extra_adjustment_idr IS NULL AND ${ADJUSTMENT_DEBIT_SQL} IS 0
    AND COALESCE(s.sender_cod_paid_idr, 0) = 0 AND ${COD_LOST_STATUS_SQL})`

const COUNTER_FEES = "s.packing_addon_idr + COALESCE(s.counter_service_fee_idr, 0) - COALESCE(s.promo_discount_idr, 0)"
/**
 * Laba Kas per INV (spec 02 §3.5): counter settled AND provider side reconciled, minus the return shipping and the
 * adjustments Mengantar has already taken; otherwise NULL (pending). A returned or lost COD without a COD credit is
 * known too once it cost something: a return or adjustment debit, or COD paid to the sender early. It is what the
 * counter kept, less those.
 */
export const CASH_PROFIT_SQL = `CASE WHEN s.counter_payment_status IN ('paid','not_required') THEN
    CASE WHEN s.cod_fee_mode = 'none' AND s.provider_reconciled_cost_idr IS NOT NULL THEN s.counter_due_idr - s.provider_reconciled_cost_idr
         WHEN s.cod_fee_mode != 'none' AND s.reconciled_provider_cod_credit_idr IS NOT NULL THEN s.reconciled_provider_cod_credit_idr - s.sender_cod_payable_idr + ${COUNTER_FEES}
         WHEN s.cod_fee_mode != 'none' AND (s.reconciled_extra_adjustment_idr IS NOT NULL OR ${ADJUSTMENT_DEBIT_SQL} > 0 OR COALESCE(s.sender_cod_paid_idr, 0) > 0) AND ${COD_LOST_STATUS_SQL} THEN ${COUNTER_FEES} - COALESCE(s.sender_cod_paid_idr, 0)
    END - COALESCE(s.reconciled_extra_adjustment_idr, 0) - ${ADJUSTMENT_DEBIT_SQL} END`

/** Paid (or nothing to pay) at the counter and not settled with Mengantar yet: what Laba Kas still waits for. */
export const CASH_PENDING_SQL = `(s.counter_payment_status IN ('paid','not_required') AND (${CASH_PROFIT_SQL}) IS NULL AND NOT ${COD_LOST_SQL})`

/** `Utang COD ke pengirim`: one rule for the figure and its list (`payableRows`). */
export const PAYABLE_WHERE = `s.cod_fee_mode != 'none' AND s.dispatch_state = 'issued' AND s.status != 'cancelled'
    AND (s.status = 'delivered' OR s.reconciled_provider_cod_credit_idr IS NOT NULL) AND s.sender_cod_payable_idr > COALESCE(s.sender_cod_paid_idr, 0)`

/**
 * `period` moves the profit summary only; balance, reserve, COD waiting, debt to senders and Selisih are the state at
 * `now`. API v1 and MCP pass no period: they stay on the last 30 days.
 */
export function financeView(sql: SqlStorage, now: number, period: Pick<Period, "fromMs" | "toMs"> = resolvePreset("30d", now)): FinanceView {
  const conn = sql.exec<{ synced_balance_idr: number | null; last_invoice_synced_at: number | null; last_sync_status: string | null }>("SELECT synced_balance_idr, last_invoice_synced_at, last_sync_status FROM mengantar_connections LIMIT 1").toArray()[0]
  const st = sql.exec<{ last_error: string | null }>("SELECT last_error FROM finance_sync_state WHERE id = 1").toArray()[0]
  const res = reserveOf(sql, now)
  const reserve = res.total
  const codWaiting = sql.exec<{ c: number; s: number }>(`SELECT COUNT(*) AS c, SUM(s.expected_provider_cod_credit_idr) AS s FROM shipments s WHERE s.cod_fee_mode != 'none' AND s.dispatch_state = 'issued' AND s.reconciled_provider_cod_credit_idr IS NULL AND NOT ${COD_LOST_STATUS_SQL}`).one()
  const today = resolvePreset("today", now)
  const counter = { tunai: 0, qris: 0, transfer: 0 }
  for (const r of sql.exec<{ method: string; total: number }>("SELECT method, SUM(CASE WHEN event = 'mark_paid' THEN amount_idr WHEN event = 'void_payment' THEN -amount_idr ELSE 0 END) AS total FROM counter_receipts WHERE created_at >= ? AND created_at < ? GROUP BY method", today.fromMs, today.toMs)) {
    if (r.method in counter) counter[r.method as keyof typeof counter] = n(r.total)
  }
  const paidOut = sql
    .exec<{ c: number; tunai: number | null; transfer: number | null }>(
      `SELECT COUNT(*) AS c, SUM(CASE WHEN method = 'tunai' THEN v END) AS tunai, SUM(CASE WHEN method = 'transfer' THEN v END) AS transfer
       FROM (SELECT method, CASE WHEN event = 'sender_cod_payout' THEN amount_idr ELSE -amount_idr END AS v FROM counter_receipts
             WHERE event IN ('sender_cod_payout','void_sender_payout') AND created_at >= ? AND created_at < ?)`,
      today.fromMs,
      today.toMs,
    )
    .one()
  const hold = sql.exec<{ c: number; k: number; s: number | null; p: number | null }>("SELECT COUNT(*) AS c, COUNT(COALESCE(q.provider_net_shipping_idr, s.gerai_shipping_cost_idr)) AS k, SUM(COALESCE(q.provider_net_shipping_idr, s.gerai_shipping_cost_idr) + COALESCE(s.insurance_fee_idr, 0)) AS s, SUM(COALESCE(q.provider_net_shipping_idr, s.gerai_shipping_cost_idr, 0) + COALESCE(s.insurance_fee_idr, 0)) AS p FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id WHERE s.dispatch_state = 'provider_unpaid_hold'").one()
  const payable = n(sql.exec<{ s: number }>(`SELECT SUM(s.sender_cod_payable_idr - COALESCE(s.sender_cod_paid_idr, 0)) AS s FROM shipments s WHERE ${PAYABLE_WHERE}`).one().s)
  const profit = sql
    .exec<{ c: number; est: number | null; cash: number | null; pending: number | null }>(
      `SELECT COUNT(*) AS c, SUM(q.estimated_margin_idr) AS est, SUM(${CASH_PROFIT_SQL}) AS cash, SUM(${CASH_PENDING_SQL}) AS pending FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id
       WHERE ${ISSUED_WHERE} AND s.issued_at >= ? AND s.issued_at < ?`,
      period.fromMs,
      period.toMs,
    )
    .one()
  const balance = conn?.synced_balance_idr ?? null
  return {
    summary: {
      balance,
      safeBalance: balance === null ? null : balance - reserve,
      reserve,
      codWaiting: { count: n(codWaiting.c), amount: n(codWaiting.s) },
      counterToday: counter,
      unpaidHold: { count: n(hold.c), amount: hold.k === hold.c ? known(hold.c, hold.s) : null },
      payableToSenders: payable,
      estimated_margin_idr: known(profit.c, profit.est),
      cash_profit_idr: known(profit.c, profit.cash),
      lastSync: { at: conn?.last_invoice_synced_at ?? null, status: conn?.last_sync_status ?? null, error: st?.last_error ?? null },
    },
    unpaidHoldPartialIdr: n(hold.p),
    cashProfitPending: n(profit.pending),
    discrepancies: sql
      .exec<FinanceView["discrepancies"][number]>("SELECT id, kind, invoice_id, NULLIF(shipment_slug, '') AS shipment_slug, expected_idr, actual_idr, detail, created_at FROM finance_discrepancies WHERE resolved_at IS NULL ORDER BY created_at DESC LIMIT 100")
      .toArray(),
    discrepancyCount: sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM finance_discrepancies WHERE resolved_at IS NULL").one().c,
    reserve: res.rows,
    codPaidOutToday: paidOut.c ? { tunai: n(paidOut.tunai), transfer: n(paidOut.transfer) } : null,
    shifts: sql.exec<FinanceView["shifts"][number]>("SELECT id, opened_at, closed_at, variance_idr, expected_cash_idr, counted_cash_idr, state FROM cashier_shifts ORDER BY opened_at DESC LIMIT 30").toArray(),
  }
}
