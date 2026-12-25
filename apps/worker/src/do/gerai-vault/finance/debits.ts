// What Mengantar took for one INV beside its shipping (spec 02 §3.5, §4): return shipping and `penyesuaian`, read from
// the invoice mirror. The sync, Laba Kas and Saldo Aman share these predicates, so one Rupiah is a reserve or a loss,
// never both and never neither.
const D = "LOWER(COALESCE(m.description, ''))"
export const ADJUSTMENT_WHERE = `m.type = 'typePayment' AND ${D} LIKE '%penyesuaian%'`
export const RETURN_DEBIT_WHERE = `m.type = 'typePayment' AND ${D} LIKE '%returned order%' AND ${D} NOT LIKE '%penyesuaian%'`

/** Mirror rows `m` with an order line linked to the INV in the column `slug`, each invoice once. */
export const fromInvoicesOf = (slug: string) =>
  `FROM mengantar_invoice_mirror m WHERE m.invoice_id IN (SELECT x.invoice_id FROM mengantar_invoice_subitems x WHERE x.shipment_slug = ${slug})`

/**
 * The part of invoice `m` that falls on the INV in the column `slug`, as a positive amount. One INV on every line: the
 * whole invoice, once. Several: its own lines, only when every line names an order, has an amount, and the lines add up
 * to the invoice (or Mengantar sent no total for it). Otherwise NULL: the split is unknown and is never guessed.
 */
export const shareOf = (slug: string) => `(SELECT CASE
    WHEN SUM(l.shipment_slug = ${slug}) = COUNT(*) THEN COALESCE(ABS(m.amount_idr), CASE WHEN COUNT(l.amount_idr) = COUNT(*) THEN SUM(ABS(l.amount_idr)) END)
    WHEN COUNT(l.amount_idr) = COUNT(*) AND COUNT(COALESCE(l.shipment_slug, l.awb_number, l.order_code)) = COUNT(*) AND SUM(ABS(l.amount_idr)) = COALESCE(ABS(m.amount_idr), SUM(ABS(l.amount_idr)))
      THEN SUM(CASE WHEN l.shipment_slug = ${slug} THEN ABS(l.amount_idr) END)
    END FROM mengantar_invoice_subitems l WHERE l.invoice_id = m.invoice_id)`

/**
 * Cleared `penyesuaian` debits of the INV `s`; 0 = none. NULL = Mengantar took something for it in an invoice whose
 * split is unknown (a return debit counts here only for that), so its Laba Kas is unknown too.
 */
export const ADJUSTMENT_DEBIT_SQL = `(SELECT CASE WHEN COUNT(*) = COUNT(v) THEN COALESCE(SUM(v), 0) END FROM (
    SELECT ${shareOf("s.slug")} * (${D} LIKE '%penyesuaian%') AS v ${fromInvoicesOf("s.slug")}
      AND m.status = 'statusCleared' AND ((${ADJUSTMENT_WHERE}) OR (${RETURN_DEBIT_WHERE}))))`
