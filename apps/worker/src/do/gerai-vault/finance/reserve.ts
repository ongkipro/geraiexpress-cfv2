// Saldo Aman (TASK-402, spec 02 §4): synced balance minus the return and dispute exposure, never freezing the whole
// balance. Return exposure per INV in return/held = publish shipping + an estimated courier return fee (the frozen
// provider net `N` of that INV, the best per-route estimate we hold) until Mengantar's return debit is reconciled.
// SPX returns reserve nothing: Mengantar does not bill them. Dispute exposure = `penyesuaian` adjustments Mengantar has
// not debited yet; a cleared one already lowered the balance. Every Rupiah links to its INV.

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
       WHERE s.status IN ('rts_in_transit','undelivery_hold') AND s.courier_code IS NOT 'spx' AND s.reconciled_extra_adjustment_idr IS NULL ORDER BY s.slug`,
    )
    .toArray()
  const disputes = sql
    .exec<ReserveRow>(
      // One row per INV; an invoice with several order lines counts once. No status = finished (spec 09 §4.1), and an
      // amount Mengantar did not send is not a reserve of 0.
      `SELECT x.shipment_slug AS slug, 'sengketa' AS kind, COALESCE(MAX(s.status), '') AS status, SUM(ABS(m.amount_idr)) AS amount_idr
       FROM mengantar_invoice_mirror m
       JOIN (SELECT DISTINCT invoice_id, shipment_slug FROM mengantar_invoice_subitems WHERE shipment_slug IS NOT NULL) x ON x.invoice_id = m.invoice_id
       LEFT JOIN shipments s ON s.slug = x.shipment_slug
       WHERE m.type = 'typePayment' AND LOWER(m.description) LIKE '%penyesuaian%' AND m.amount_idr IS NOT NULL
         AND m.status NOT IN ('statusCleared','statusExpired','statusFailed')
       GROUP BY x.shipment_slug ORDER BY MIN(COALESCE(m.provider_created_at, m.first_seen_at)), x.shipment_slug`,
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
