// `Mutasi Mengantar` and `Laba per Kiriman` (TASK-1225): rows of one WIB period, in numbered pages for the screen and
// in one owner CSV. Owner only (the API refuses Kasir). Unknown money stays NULL / an empty cell, never 0.
import type { Period } from "@gx/domain/period"
import { cell, ISSUED_WHERE, SENDER_COLUMNS, wib } from "../listing"
import { ADJUSTMENT_DEBIT_SQL } from "./debits"
import { KNOWN_TYPES, refundKind, signedAmountIdr, type RefundKind } from "./index"
import { CASH_PROFIT_SQL, COD_LOST_SQL, COD_LOST_STATUS_SQL, PAYABLE_WHERE } from "./view"

export type Range = Pick<Period, "fromMs" | "toMs">
export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number; totalPages: number }
export const PAGE_SIZE = 20
export const CSV_MAX_ROWS = 5000

export const FINANCE_KINDS = ["mutasi", "laba"] as const
export type FinanceKind = (typeof FINANCE_KINDS)[number]
/** The CSV also has `rincian`: one line per order of the same mutations. */
export const CSV_KINDS = [...FINANCE_KINDS, "rincian"] as const
export type CsvKind = (typeof CSV_KINDS)[number]

/** `?jenis=` of Mutasi Mengantar → Mengantar's type; `lainnya` is every type this app does not know. */
const JENIS = { semua: null, cod: "typeReconciliation", pembayaran: "typePayment", topup: "typeAddBalance", pengembalian: "typeRefund", penarikan: "typeWithdraw", lainnya: null } as const
export type Jenis = keyof typeof JENIS
export const isJenis = (v: string): v is Jenis => Object.hasOwn(JENIS, v)
// Both lists of literals are ours, never request text.
const typeClause = (j: Jenis) => (j === "lainnya" ? ` AND m.type NOT IN (${[...KNOWN_TYPES].map((t) => `'${t}'`).join(",")})` : JENIS[j] ? ` AND m.type = '${JENIS[j]}'` : "")

type MutationSql = { invoice_id: string; inv_number: string | null; type: string; status: string | null; amount_idr: number | null; balance_amount_idr: number | null; provider_created_at: number | null; description: string | null; link_state: string; slugs: string | null; order_count: number }
type ProfitSql = { slug: string; issued_at: number; estimated_margin_idr: number | null; cash_profit_idr: number | null; return_debit_idr: number | null; adjustment_debit_idr: number | null; cod_paid_out_idr: number | null; cod_lost: string | null; quote_drift: number }
/** `cod_lost_label`: why Laba Kas is not waiting; null when it is known or still waits. `deductions`: what was taken off it. */
type ProfitRow = Omit<ProfitSql, "cod_lost" | "return_debit_idr" | "adjustment_debit_idr" | "cod_paid_out_idr"> & { cod_lost_label: string | null; deductions: string[] }
type MutationLabels = Omit<MutationSql, "description"> & { type_label: string; status_label: string; settled: boolean }
/** `slugs`: the first three INVs of the mutation; `slug_count`: all of them. `order_count`: lines in `Rincian`. */
export type MutationRow = Omit<MutationLabels, "slugs"> & { slugs: string[]; slug_count: number }
export type FinanceRow = MutationRow | ProfitRow
type DetailSql = { slug: string | null; awb_number: string | null; cod_amount_idr: number | null; estimated_special_price_idr: number | null; amount_idr: number | null }
export type MutationDetail = DetailSql & { idx: number }

/** 1-based page clamped to the last one, so a page past the end is never an empty list. */
export function pageOf(total: number, asked: number): Omit<Paged<never>, "items"> & { offset: number } {
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(Math.max(1, Math.floor(asked) || 1), totalPages)
  return { total, page, pageSize: PAGE_SIZE, totalPages, offset: (page - 1) * PAGE_SIZE }
}

const MUTATIONS_IN = `WHERE ((m.provider_created_at >= ?1 AND m.provider_created_at < ?2)
      OR (m.provider_created_at IS NULL AND m.first_seen_at >= ?1 AND m.first_seen_at < ?2))`
const MUTATION_ORDER = "COALESCE(m.provider_created_at, m.first_seen_at) DESC, m.invoice_id DESC"
// Each order ends in the primary key: rows with one timestamp keep one order, so pages have no gap and no repeat.
// A mutation Mengantar sent without a date counts in the period it was first synced: it is never silently left out.
// Laba counts on the issue time, like its summary: an INV held for balance (`Menunggu Saldo`) has none yet.
const SOURCE: Record<FinanceKind, { columns: string; from: string; order: string }> = {
  mutasi: {
    columns: `m.invoice_id, m.inv_number, m.type, m.status, m.amount_idr, m.balance_amount_idr, m.provider_created_at, m.description, m.link_state,
      (SELECT GROUP_CONCAT(slug) FROM (SELECT si.shipment_slug AS slug FROM mengantar_invoice_subitems si WHERE si.invoice_id = m.invoice_id AND si.shipment_slug IS NOT NULL GROUP BY si.shipment_slug ORDER BY MIN(si.idx))) AS slugs,
      (SELECT COUNT(*) FROM mengantar_invoice_subitems si WHERE si.invoice_id = m.invoice_id) AS order_count`,
    from: `FROM mengantar_invoice_mirror m ${MUTATIONS_IN}`,
    order: MUTATION_ORDER,
  },
  laba: {
    columns: `s.slug, s.issued_at, q.estimated_margin_idr, ${CASH_PROFIT_SQL} AS cash_profit_idr, s.reconciled_extra_adjustment_idr AS return_debit_idr, ${ADJUSTMENT_DEBIT_SQL} AS adjustment_debit_idr,
      CASE WHEN s.reconciled_provider_cod_credit_idr IS NULL AND ${COD_LOST_STATUS_SQL} THEN s.sender_cod_paid_idr END AS cod_paid_out_idr, CASE WHEN ${COD_LOST_SQL} THEN s.status END AS cod_lost, s.quote_drift`,
    from: `FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id
      WHERE ${ISSUED_WHERE} AND s.issued_at >= ?1 AND s.issued_at < ?2`,
    order: "s.issued_at DESC, s.slug DESC",
  },
}
const read = <T extends Record<string, SqlStorageValue>>(sql: SqlStorage, kind: FinanceKind, r: Range, limit: number, offset: number, jenis: Jenis = "semua") =>
  sql.exec<T>(`SELECT ${SOURCE[kind].columns} ${SOURCE[kind].from}${kind === "mutasi" ? typeClause(jenis) : ""} ORDER BY ${SOURCE[kind].order} LIMIT ?3 OFFSET ?4`, r.fromMs, r.toMs, limit, offset).toArray()
const ORDER_LINES = `FROM mengantar_invoice_mirror m JOIN mengantar_invoice_subitems si ON si.invoice_id = m.invoice_id ${MUTATIONS_IN}`
/**
 * `Resi` of an order line: the one Mengantar sent, else the resi of the line's INV. A refund can name the order by its
 * number only, in either column; that number is never shown as a resi.
 */
const RESI = `COALESCE(CASE WHEN NOT EXISTS (SELECT 1 FROM shipments o WHERE o.mengantar_order_code = si.awb_number) THEN si.awb_number END,
  (SELECT s.awb_number FROM shipments s WHERE s.slug = si.shipment_slug)) AS awb_number`

const TYPE_LABEL: Record<string, string> = { typeAddBalance: "Top-up saldo", typePayment: "Pembayaran", typeReconciliation: "COD cair", typeWithdraw: "Penarikan ke bank" }
const REFUND_LABEL: Record<RefundKind, string> = { claim: "Klaim disetujui", return_claim: "Klaim retur disetujui", deleted: "Pengembalian batal", other: "Pengembalian dana" }
const STATUS_LABEL: Record<string, string> = { statusPending: "Menunggu", statusExpired: "Kedaluwarsa", statusCleared: "Selesai", statusProcessing: "Diproses", statusFailed: "Gagal" }
/** Indonesian labels for the screen and the CSV; Mengantar's own English description never leaves the server. */
const labels = (m: { type: string; status: string | null; description: string | null }) => ({
  type_label: m.type === "typeRefund" ? REFUND_LABEL[refundKind(m.description)] : (TYPE_LABEL[m.type] ?? "Mutasi lainnya"),
  // As in `applyInvoice`: only a cleared row moved the balance; a row without a status is unknown, never settled.
  status_label: m.status === null ? "Tidak diketahui" : (STATUS_LABEL[m.status] ?? "Diproses"),
  settled: m.status === "statusCleared",
})
const mutationRow = ({ description, ...m }: MutationSql): MutationLabels => ({ ...m, ...labels({ ...m, description }) })

const profitRow = ({ cod_lost, return_debit_idr: back, adjustment_debit_idr: adjusted, cod_paid_out_idr: paidOut, ...p }: ProfitSql): ProfitRow => ({
  ...p,
  cod_lost_label: cod_lost === null ? null : cod_lost === "lost" ? "Hilang, COD tidak cair" : cod_lost === "cancelled" ? "Dibatalkan kurir, COD tidak cair" : "Retur, COD tidak cair",
  deductions:
    // Mengantar took one amount for several INVs without saying how much for each.
    adjusted === null
      ? ["Rincian potongan Mengantar belum diketahui"]
      : p.cash_profit_idr === null
        ? []
        : [
            back ? `Dikurangi ongkir retur Rp ${back.toLocaleString("id-ID")}` : "",
            adjusted ? `Dikurangi penyesuaian berat Rp ${adjusted.toLocaleString("id-ID")}` : "",
            paidOut ? `COD sudah dibayar ke pengirim Rp ${paidOut.toLocaleString("id-ID")}` : "",
          ].filter(Boolean),
})

/** `orderLines`: order lines of all these mutations, so the page can say before the download that `rincian` will be cut. */
export function financeRows(sql: SqlStorage, kind: FinanceKind, r: Range, asked: number, jenis: Jenis = "semua"): Paged<FinanceRow> & { orderLines?: number } {
  const type = kind === "mutasi" ? typeClause(jenis) : ""
  const { offset, ...p } = pageOf(sql.exec<{ n: number }>(`SELECT COUNT(*) AS n ${SOURCE[kind].from}${type}`, r.fromMs, r.toMs).one().n, asked)
  if (kind === "laba") return { ...p, items: read<ProfitSql>(sql, kind, r, PAGE_SIZE, offset).map(profitRow) }
  const items = read<MutationSql>(sql, kind, r, PAGE_SIZE, offset, jenis).map((m) => {
    const slugs = m.slugs?.split(",") ?? []
    return { ...mutationRow(m), slugs: slugs.slice(0, 3), slug_count: slugs.length }
  })
  return { ...p, items, orderLines: sql.exec<{ n: number }>(`SELECT COUNT(*) AS n ${ORDER_LINES}${type}`, r.fromMs, r.toMs).one().n }
}

/** `Rincian`: the order lines of one mutation, signed like the mutation itself. Null when this gerai has no such one. */
export function mutationDetail(sql: SqlStorage, invoiceId: string, asked: number): Paged<MutationDetail> | null {
  const m = sql.exec<{ type: string }>("SELECT type FROM mengantar_invoice_mirror WHERE invoice_id = ?", invoiceId).toArray()[0]
  if (!m) return null
  const { offset, ...p } = pageOf(sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM mengantar_invoice_subitems WHERE invoice_id = ?", invoiceId).one().n, asked)
  const items = sql
    .exec<MutationDetail>(`SELECT si.idx, si.shipment_slug AS slug, ${RESI}, si.cod_amount_idr, si.estimated_special_price_idr, si.amount_idr FROM mengantar_invoice_subitems si WHERE si.invoice_id = ? ORDER BY si.idx LIMIT ? OFFSET ?`, invoiceId, PAGE_SIZE, offset)
    .toArray()
    .map((x) => ({ ...x, amount_idr: signedAmountIdr(m.type, x.amount_idr, null) }))
  return { ...p, items }
}

/** `matched`: the COD credit came from Mengantar. `blocked`: returned or lost since, so `senderPayout` refuses it. */
export type PayableRow = { slug: string; sender: string | null; sender_brand: string | null; status: string; payable_idr: number; paid_idr: number; remaining_idr: number; matched: boolean; blocked: boolean }
/** Who is owed COD money now, oldest INV first: exactly the INVs behind `Utang COD ke pengirim`. */
export function payableRows(sql: SqlStorage, asked: number): Paged<PayableRow> {
  const { offset, ...p } = pageOf(sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM shipments s WHERE ${PAYABLE_WHERE}`).one().n, asked)
  const items = sql
    .exec<Omit<PayableRow, "matched" | "blocked"> & { matched: number; blocked: number }>(
      `SELECT s.slug, ${SENDER_COLUMNS}, s.status, s.sender_cod_payable_idr AS payable_idr, COALESCE(s.sender_cod_paid_idr, 0) AS paid_idr,
              s.sender_cod_payable_idr - COALESCE(s.sender_cod_paid_idr, 0) AS remaining_idr, s.reconciled_provider_cod_credit_idr IS NOT NULL AS matched, ${COD_LOST_STATUS_SQL} AS blocked
       FROM shipments s LEFT JOIN sender_contacts c ON c.id = s.sender_contact_id
       WHERE ${PAYABLE_WHERE} ORDER BY COALESCE(s.issued_at, s.created_at), s.slug LIMIT ? OFFSET ?`,
      p.pageSize,
      offset,
    )
    .toArray()
    .map((r) => ({ ...r, matched: r.matched === 1, blocked: r.blocked === 1 }))
  return { ...p, items }
}

const inv = (slug: string) => `INV ${slug.toUpperCase()}`
const time = (ms: number | null) => (ms === null ? null : wib(ms))
const LINK_LABEL: Record<string, string> = { linked: "Cocok", partial: "Belum cocok semua", unlinked: "Belum cocok semua", unknown_type: "Tipe belum dikenali" }

const NO_INV = "Tidak cocok dengan INV"
type OrderLineSql = DetailSql & { invoice_id: string; inv_number: string | null; type: string; status: string | null; description: string | null; provider_created_at: number | null }

const CSV: Record<CsvKind, { head: string[]; lines: (sql: SqlStorage, r: Range, jenis: Jenis) => Array<Array<string | number | null | undefined>> }> = {
  mutasi: {
    head: ["Waktu (WIB)", "Jenis", "Referensi", "INV", "Status", "Pencocokan", "Jumlah", "Saldo", "Jumlah Selesai"],
    lines: (sql, r, jenis) =>
      read<MutationSql>(sql, "mutasi", r, CSV_MAX_ROWS + 1, 0, jenis)
        .map(mutationRow)
        .map((m) => [time(m.provider_created_at), m.type_label, m.inv_number ?? m.invoice_id, m.slugs?.split(",").map(inv).join(", "), m.status_label, LINK_LABEL[m.link_state], m.amount_idr, m.balance_amount_idr, m.settled ? m.amount_idr : null]),
  },
  rincian: {
    head: ["Waktu (WIB)", "Jenis", "Referensi", "Status", "INV", "Resi", "Nilai COD", "Potongan Mengantar", "Jumlah", "Jumlah Selesai"],
    lines: (sql, r, jenis) =>
      sql
        .exec<OrderLineSql>(
          `SELECT m.invoice_id, m.inv_number, m.type, m.status, m.description, m.provider_created_at, si.shipment_slug AS slug, ${RESI}, si.cod_amount_idr, si.estimated_special_price_idr, si.amount_idr
           ${ORDER_LINES}${typeClause(jenis)} ORDER BY ${MUTATION_ORDER}, si.idx LIMIT ?3`,
          r.fromMs, r.toMs, CSV_MAX_ROWS + 1,
        )
        .toArray()
        .map((x) => {
          const l = labels(x)
          const amount = signedAmountIdr(x.type, x.amount_idr, null)
          return [time(x.provider_created_at), l.type_label, x.inv_number ?? x.invoice_id, l.status_label, x.slug ? inv(x.slug) : NO_INV, x.awb_number, x.cod_amount_idr, x.estimated_special_price_idr, amount, l.settled ? amount : null]
        }),
  },
  laba: {
    head: ["INV", "Terbit (WIB)", "Estimasi Laba", "Laba Kas", "Status Laba Kas", "Catatan"],
    lines: (sql, r) =>
      read<ProfitSql>(sql, "laba", r, CSV_MAX_ROWS + 1, 0).map(profitRow).map((p) => [inv(p.slug), time(p.issued_at), p.estimated_margin_idr, p.cash_profit_idr, p.cash_profit_idr === null ? (p.cod_lost_label ?? "Menunggu") : "Cocok dengan Mengantar", [...p.deductions, ...(p.quote_drift ? ["Berbeda dari perkiraan"] : [])].join("; ") || null]),
  },
}

/** Newest first, at most `CSV_MAX_ROWS`; `truncated` says that older rows of the period were left out. */
export function financeCsv(sql: SqlStorage, kind: CsvKind, r: Range, jenis: Jenis = "semua"): { csv: string; rows: number; truncated: boolean } {
  const { head } = CSV[kind]
  const lines = CSV[kind].lines(sql, r, jenis)
  const kept = lines.slice(0, CSV_MAX_ROWS)
  return { csv: `\uFEFF${[head, ...kept].map((l) => l.map(cell).join(",")).join("\r\n")}\r\n`, rows: kept.length, truncated: lines.length > CSV_MAX_ROWS }
}
