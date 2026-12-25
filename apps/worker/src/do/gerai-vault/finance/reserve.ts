// Saldo Aman (TASK-402, spec 02 §4): synced balance minus the return and dispute exposure, never freezing the whole
// balance. Return exposure per INV in return/held = publish shipping + an estimated courier return fee (the frozen
// provider net `N` of that INV, the best per-route estimate we hold) until Mengantar's return debit is reconciled.
// Dispute exposure = open `penyesuaian` adjustments from `/invoices`. Every Rupiah links to its INV.

export type ReserveRow = {
  slug: string
  kind: "retur" | "sengketa"
  status: string
  amount_idr: number
}

export function reserveOf(sql: SqlStorage): { returnExposure: number; disputeExposure: number; total: number; rows: ReserveRow[] } {
  const returns = sql
    .exec<ReserveRow>(
      `SELECT s.slug, 'retur' AS kind, s.status, s.publish_shipping_idr + COALESCE(q.provider_net_shipping_idr, 0) AS amount_idr
       FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id
       WHERE s.status IN ('rts_in_transit','undelivery_hold') AND s.reconciled_extra_adjustment_idr IS NULL ORDER BY s.slug`,
    )
    .toArray()
  const disputes = sql
    .exec<ReserveRow>(
      // One row per INV (several open adjustments of the same INV are summed).
      `SELECT d.shipment_slug AS slug, 'sengketa' AS kind, COALESCE(MAX(s.status), '') AS status, SUM(ABS(COALESCE(d.actual_idr, 0))) AS amount_idr
       FROM finance_discrepancies d LEFT JOIN shipments s ON s.slug = d.shipment_slug
       WHERE d.kind = 'adjustment' AND d.resolved_at IS NULL AND d.shipment_slug != '' GROUP BY d.shipment_slug ORDER BY MIN(d.created_at)`,
    )
    .toArray()
  const sum = (r: ReserveRow[]) => r.reduce((a, x) => a + x.amount_idr, 0)
  const returnExposure = sum(returns)
  const disputeExposure = sum(disputes)
  return { returnExposure, disputeExposure, total: returnExposure + disputeExposure, rows: [...returns, ...disputes] }
}

/** A low balance is claimed only from a value this fresh (spec 09 §3.1). */
export const BALANCE_FRESH_MS = 60_000

/**
 * Pre-flight for a Non-COD debit (spec 09 §3.1). Mengantar compares its own balance with the debit, so this compares the
 * raw balance; the return reserve only lowers Saldo Aman. `null` = no claim: unknown balance or time, unknown debit, or a low
 * value too old to be trusted (the gerai may have topped up since).
 */
export function balanceSufficient(balance: { idr: number | null; at: number | null }, debitIdr: number | null, now: number): boolean | null {
  if (balance.idr === null || balance.at === null || debitIdr === null) return null
  if (balance.idr >= debitIdr) return true
  return now - balance.at <= BALANCE_FRESH_MS ? false : null
}
