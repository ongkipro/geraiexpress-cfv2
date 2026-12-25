// Saldo Aman (TASK-402, spec 02 §4): synced balance minus the return and dispute exposure, never freezing the whole
// balance. Return exposure per INV in return/held = publish shipping + an estimated courier return fee (the frozen
// provider net `N` of that INV, the best per-route estimate we hold) until Mengantar's return debit is reconciled, for a
// parcel that is back at most `BACK_RESERVE_DAYS` after it came back.
// SPX returns reserve nothing: Mengantar does not bill them. Dispute exposure = `penyesuaian` adjustments Mengantar has
// not debited yet; a cleared one already lowered the balance. A return debit Mengantar already wrote but has not taken is
// reserved too when the estimate does not cover its INV (SPX, lost, later than 14 days). Every Rupiah links to its INV.
import { ADJUSTMENT_WHERE, fromInvoicesOf, RETURN_DEBIT_WHERE, shareOf } from "./debits"

/** A return Mengantar never bills must not hold balance forever (spec 02 §4). */
export const BACK_RESERVE_DAYS = 14
/** When the parcel came back: Mengantar's report, else the intake at Meja Retur; NULL = unknown. */
const BACK_AT = `COALESCE((SELECT MIN(MIN(e.event_at, e.recorded_at)) FROM shipment_events e WHERE e.slug = s.slug AND e.mapped_status = 'provider_returned'),
         (SELECT i.intake_at FROM return_intakes i WHERE i.slug = s.slug))`

/** INVs `s` whose return exposure is estimated; `?1` = `now` less `BACK_RESERVE_DAYS`. */
const ESTIMATED = `s.courier_code IS NOT 'spx' AND s.reconciled_extra_adjustment_idr IS NULL
         AND NOT EXISTS (SELECT 1 ${fromInvoicesOf("s.slug")} AND m.status = 'statusCleared' AND ${RETURN_DEBIT_WHERE})
         AND (s.status IN ('rts_in_transit','undelivery_hold')
           OR (s.status IN ('provider_returned','rts_at_gerai','rts_returned_to_sender') AND COALESCE(${BACK_AT} > ?1, 1)))`

export type ReserveRow = {
  slug: string
  /** `retur`: the estimate. `tagihan`: a return debit Mengantar wrote and has not taken. `sengketa`: such an adjustment. */
  kind: "retur" | "tagihan" | "sengketa"
  status: string
  amount_idr: number
}

export function reserveOf(sql: SqlStorage, now: number): { total: number; rows: ReserveRow[] } {
  const backSince = now - BACK_RESERVE_DAYS * 86_400_000
  const returns = sql
    .exec<ReserveRow>(
      `SELECT s.slug, 'retur' AS kind, s.status, s.publish_shipping_idr + COALESCE(q.provider_net_shipping_idr, 0) AS amount_idr
       FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id
       WHERE ${ESTIMATED} ORDER BY s.slug`,
      backSince,
    )
    .toArray()
  const invoiced = sql
    .exec<ReserveRow>(
      // One row per INV and kind. An invoice counts once: each INV its own part, or the whole on its first INV while the
      // split is unknown. No status = unknown, so reserved (spec 09 §4.1), and an amount Mengantar did not send is not a
      // reserve of 0.
      `SELECT d.slug, d.kind, COALESCE(MAX(s.status), '') AS status, SUM(d.v) AS amount_idr
       FROM (SELECT x.slug, CASE WHEN ${ADJUSTMENT_WHERE} THEN 'sengketa' ELSE 'tagihan' END AS kind, COALESCE(m.provider_created_at, m.first_seen_at) AS at,
               COALESCE(${shareOf("x.slug")}, CASE WHEN x.slug = MIN(x.slug) OVER (PARTITION BY m.invoice_id) THEN ABS(m.amount_idr) END) AS v
             FROM mengantar_invoice_mirror m
             JOIN (SELECT DISTINCT invoice_id, shipment_slug AS slug FROM mengantar_invoice_subitems WHERE shipment_slug IS NOT NULL) x ON x.invoice_id = m.invoice_id
             WHERE ((${ADJUSTMENT_WHERE}) OR (${RETURN_DEBIT_WHERE} AND x.slug NOT IN (SELECT s.slug FROM shipments s WHERE ${ESTIMATED})))
               AND COALESCE(m.status, '') NOT IN ('statusCleared','statusExpired','statusFailed')) d
       LEFT JOIN shipments s ON s.slug = d.slug
       WHERE d.v IS NOT NULL GROUP BY d.slug, d.kind ORDER BY MIN(d.at), d.slug, d.kind`,
      backSince,
    )
    .toArray()
  const rows = [...returns, ...invoiced]
  return { total: rows.reduce((a, r) => a + r.amount_idr, 0), rows }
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
