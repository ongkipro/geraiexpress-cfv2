// `Mutasi Mengantar` and `Laba per Kiriman` (TASK-1225): rows of one WIB period, in numbered pages for the screen and
// in one owner CSV. Owner only (the API refuses Kasir). Unknown money stays NULL / an empty cell, never 0.
import type { Period } from "@gx/domain/period"
import { cell, wib } from "../listing"
import { CASH_PROFIT_SQL } from "./view"

export type Range = Pick<Period, "fromMs" | "toMs">
export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number; totalPages: number }
export const PAGE_SIZE = 20
export const CSV_MAX_ROWS = 5000

export const FINANCE_KINDS = ["mutasi", "laba"] as const
export type FinanceKind = (typeof FINANCE_KINDS)[number]

type MutationSql = { invoice_id: string; inv_number: string | null; type: string; status: string | null; amount_idr: number | null; balance_amount_idr: number | null; provider_created_at: number | null; description: string | null; link_state: string; slugs: string | null }
type ProfitSql = { slug: string; issued_at: number; estimated_margin_idr: number | null; cash_profit_idr: number | null; quote_drift: number }
export type MutationRow = Omit<MutationSql, "description"> & { type_label: string; status_label: string }
export type FinanceRow = MutationRow | ProfitSql

/** 1-based page clamped to the last one, so a page past the end is never an empty list. */
export function pageOf(total: number, asked: number): Omit<Paged<never>, "items"> & { offset: number } {
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(Math.max(1, Math.floor(asked) || 1), totalPages)
  return { total, page, pageSize: PAGE_SIZE, totalPages, offset: (page - 1) * PAGE_SIZE }
}

// Each order ends in the primary key: rows with one timestamp keep one order, so pages have no gap and no repeat.
// A mutation Mengantar sent without a date counts in the period it was first synced: it is never silently left out.
// Laba counts on the issue time, like its summary: an INV held for balance (`Menunggu Saldo`) has none yet.
const SOURCE: Record<FinanceKind, { columns: string; from: string; order: string }> = {
  mutasi: {
    columns: `m.invoice_id, m.inv_number, m.type, m.status, m.amount_idr, m.balance_amount_idr, m.provider_created_at, m.description, m.link_state,
      (SELECT GROUP_CONCAT(DISTINCT si.shipment_slug) FROM mengantar_invoice_subitems si WHERE si.invoice_id = m.invoice_id AND si.shipment_slug IS NOT NULL) AS slugs`,
    from: `FROM mengantar_invoice_mirror m WHERE (m.provider_created_at >= ?1 AND m.provider_created_at < ?2)
      OR (m.provider_created_at IS NULL AND m.first_seen_at >= ?1 AND m.first_seen_at < ?2)`,
    order: "COALESCE(m.provider_created_at, m.first_seen_at) DESC, m.invoice_id DESC",
  },
  laba: {
    columns: `s.slug, s.issued_at, q.estimated_margin_idr, ${CASH_PROFIT_SQL} AS cash_profit_idr, s.quote_drift`,
    from: `FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id
      WHERE s.dispatch_state IN ('issued','provider_unpaid_hold') AND s.issued_at >= ?1 AND s.issued_at < ?2`,
    order: "s.issued_at DESC, s.slug DESC",
  },
}
const read = <T extends Record<string, SqlStorageValue>>(sql: SqlStorage, kind: FinanceKind, r: Range, limit: number, offset: number) =>
  sql.exec<T>(`SELECT ${SOURCE[kind].columns} ${SOURCE[kind].from} ORDER BY ${SOURCE[kind].order} LIMIT ?3 OFFSET ?4`, r.fromMs, r.toMs, limit, offset).toArray()

const TYPE_LABEL: Record<string, string> = { typeAddBalance: "Top-up saldo", typePayment: "Pembayaran", typeReconciliation: "COD cair", typeRefund: "Klaim disetujui", typeWithdraw: "Penarikan ke bank" }
const STATUS_LABEL: Record<string, string> = { statusPending: "Menunggu", statusExpired: "Kedaluwarsa", statusCleared: "Selesai", statusProcessing: "Diproses", statusFailed: "Gagal" }
/** Indonesian labels for the screen and the CSV; Mengantar's own English description never leaves the server. */
function mutationRow({ description, ...m }: MutationSql): MutationRow {
  const undone = m.type === "typeRefund" && !/\bclaim\b/i.test(description ?? "") && /\bdeleted\b.*\border\b/i.test(description ?? "")
  return { ...m, type_label: undone ? "Pengembalian batal" : (TYPE_LABEL[m.type] ?? "Mutasi lainnya"), status_label: STATUS_LABEL[m.status ?? "statusCleared"] ?? "Diproses" }
}

export function financeRows(sql: SqlStorage, kind: FinanceKind, r: Range, asked: number): Paged<FinanceRow> {
  const { offset, ...p } = pageOf(sql.exec<{ n: number }>(`SELECT COUNT(*) AS n ${SOURCE[kind].from}`, r.fromMs, r.toMs).one().n, asked)
  return { ...p, items: kind === "mutasi" ? read<MutationSql>(sql, kind, r, PAGE_SIZE, offset).map(mutationRow) : read<ProfitSql>(sql, kind, r, PAGE_SIZE, offset) }
}

const inv = (slug: string) => `INV ${slug.toUpperCase()}`
const time = (ms: number | null) => (ms === null ? null : wib(ms))
const LINK_LABEL: Record<string, string> = { linked: "Cocok", partial: "Belum cocok semua", unlinked: "Belum cocok semua", unknown_type: "Tipe belum dikenali" }

/** Newest first, at most `CSV_MAX_ROWS`; `truncated` says that older rows of the period were left out. */
export function financeCsv(sql: SqlStorage, kind: FinanceKind, r: Range): { csv: string; rows: number; truncated: boolean } {
  const [head, lines] =
    kind === "mutasi"
      ? [
          ["Waktu (WIB)", "Jenis", "Referensi", "INV", "Status", "Pencocokan", "Jumlah", "Saldo"],
          read<MutationSql>(sql, kind, r, CSV_MAX_ROWS + 1, 0).map(mutationRow).map((m) => [time(m.provider_created_at), m.type_label, m.inv_number ?? m.invoice_id, m.slugs?.split(",").map(inv).join(", "), m.status_label, LINK_LABEL[m.link_state], m.amount_idr, m.balance_amount_idr]),
        ]
      : [
          ["INV", "Terbit (WIB)", "Estimasi Laba", "Laba Kas", "Status Laba Kas", "Catatan"],
          read<ProfitSql>(sql, kind, r, CSV_MAX_ROWS + 1, 0).map((p) => [inv(p.slug), time(p.issued_at), p.estimated_margin_idr, p.cash_profit_idr, p.cash_profit_idr === null ? "Menunggu" : "Cocok dengan Mengantar", p.quote_drift ? "Berbeda dari perkiraan" : null]),
        ]
  const kept = lines.slice(0, CSV_MAX_ROWS)
  return { csv: `\uFEFF${[head, ...kept].map((l) => l.map(cell).join(",")).join("\r\n")}\r\n`, rows: kept.length, truncated: lines.length > CSV_MAX_ROWS }
}
