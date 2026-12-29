// Book 2 — Mengantar seller mirror (TASK-401, spec 09, DEC-216). Pure SQL helpers run inside the tenant object:
// upsert an `/invoices` row (PII stripped), reconcile it to INVs by type, and record `Selisih` findings.
// Reconciliation is idempotent: re-reading the same invoice sets (never adds) the per-INV provider amounts.

import { markClaimPaid } from "../exceptions"
import { ADJUSTMENT_WHERE, fromInvoicesOf, RETURN_DEBIT_WHERE, shareOf } from "./debits"

export const FINAL_STATUSES = new Set(["statusCleared", "statusExpired", "statusFailed"])
export const KNOWN_TYPES = new Set(["typeAddBalance", "typePayment", "typeReconciliation", "typeRefund", "typeWithdraw"])

type Raw = Record<string, unknown>
const int = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) ? v : typeof v === "string" && /^-?\d+$/.test(v.trim()) ? Number(v.trim()) : null)
const normZero = (n: number): number => (n === 0 ? 0 : n)
/**
 * Rounds a finite numeric Rupiah value (or decimal numeric string) to integer Rupiah, preserving NULL and avoiding `-0`.
 * Required for Mengantar `balanceAmount` / top-level `balance`, which carry floating-point residue from
 * internal `COD_FEE` calculations in ~68.5% of live production `/invoices` rows (TASK-604, 2026-11-26).
 */
export const roundIdr = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER ? normZero(Math.round(v)) : null
  if (typeof v === "string" && /^-?\d+(?:\.\d+)?$/.test(v.trim())) {
    const n = Number(v.trim())
    return Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? normZero(Math.round(n)) : null
  }
  return null
}

/**
 * Normalizes Mengantar's per-type `/invoices` amount into signed seller-wallet cashflow (positive = credit,
 * negative = debit, never `-0`), verified against 200 live production invoices (TASK-604, 2026-11-26):
 * - `typeAddBalance`: wallet increases by `total` (fallback `amount`), always positive.
 * - `typePayment` / `typeWithdraw`: Mengantar emits positive `amount` for debits (mock fixtures used negative) -> `-|amount|`.
 * - `typeRefund`: claim credits emit negative `amount`, deleted Non-COD returns emit positive `amount` -> `+|amount|`.
 * - `typeReconciliation` and unknown types: pass through verbatim.
 */
export function signedAmountIdr(type: string, amount: number | null, total: number | null): number | null {
  if (type === "typeAddBalance") {
    const credited = total ?? amount
    return credited === null ? null : normZero(Math.abs(credited))
  }
  if (type === "typePayment" || type === "typeWithdraw") return amount === null ? null : amount === 0 ? 0 : -Math.abs(amount)
  if (type === "typeRefund") return amount === null ? null : normZero(Math.abs(amount))
  return amount === null ? null : normZero(amount)
}
export type RefundKind = "deleted" | "return_claim" | "claim" | "other"
/**
 * What a `typeRefund` pays back, read from Mengantar's English description (spec 09 §2.2). The one rule for the sync,
 * the list and the CSV: only `claim` settles a claim of this gerai; the others credit the balance for another reason.
 */
export function refundKind(description: string | null): RefundKind {
  const d = description ?? ""
  if (/\bclaims?\b/i.test(d)) return /\breturned\s+orders?\b/i.test(d) ? "return_claim" : "claim"
  return /\bdeleted\b.*\border\b/i.test(d) ? "deleted" : "other"
}
const str = (v: unknown, max = 120): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null)
const ms = (v: unknown): number | null => {
  if (typeof v !== "string" && typeof v !== "number") return null
  const t = typeof v === "number" ? v : Date.parse(v)
  return Number.isFinite(t) ? t : null
}

/** The cleared claim refund of an INV in the mirror, oldest first; null = none. */
export function claimRefund(sql: SqlStorage, slug: string): string | null {
  const refunds = sql
    .exec<{ id: string; description: string | null }>("SELECT m.invoice_id AS id, m.description FROM mengantar_invoice_mirror m WHERE m.type = 'typeRefund' AND m.status = 'statusCleared' AND EXISTS (SELECT 1 FROM mengantar_invoice_subitems si WHERE si.invoice_id = m.invoice_id AND si.shipment_slug = ?) ORDER BY m.provider_created_at, m.invoice_id", slug)
    .toArray()
  return refunds.find((r) => refundKind(r.description) === "claim")?.id ?? null
}

/** A cleared claim refund can be older than the claim that is written down now: it pays that claim at once. */
export function payClaimFromMirror(sql: SqlStorage, slug: string, now: number): void {
  const paid = claimRefund(sql, slug)
  if (paid) markClaimPaid(sql, slug, paid, now)
}

/** Order number of a sub-item: Mengantar documents it in `description`; `ORDER_ID` is documented on refunds only. */
const orderOf = (s: Raw): string | null => {
  const d = str(s.description, 60)
  return str(s.ORDER_ID, 60) ?? (d && /^(?=.*\d)[A-Za-z0-9-]{6,40}$/.test(d) ? d : null)
}

/** How a Selisih names a line: by its resi, else by its order number. */
const nameOf = (s: Raw): string => {
  const awb = str(s.cnote_no, 60)
  const order = orderOf(s)
  return awb || !order ? `resi ${awb ?? "?"}` : `nomor order ${order}`
}

/** Sub-item fields kept in the mirror; receiver name/phone, goods and pickup names are never stored. */
// `paymentSettings` (Public API v2.0.7): the seller's bank account name and masked number — never mirrored.
const PII = ["RECEIVER_NAME", "RECEIVER_PHONE", "RECEIVER_ADDRESS", "GOODS_DESC", "PICKUP_NAME", "PICKUP_PHONE", "PICKUP_ADDRESS", "SHIPPER_NAME", "SHIPPER_PHONE", "paymentSettings"]
export function stripPii(o: Raw): Raw {
  const out: Raw = {}
  for (const [k, v] of Object.entries(o)) {
    if (PII.includes(k) || /phone|address|receiver|shipper|pickup_name/i.test(k)) continue
    out[k] = Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? stripPii(x as Raw) : x)) : v && typeof v === "object" ? stripPii(v as Raw) : v
  }
  return out
}

export type ShipmentRef = {
  slug: string
  cod_fee_mode: string
  expected_credit: number | null
  expected_debit: number | null
}

function findSlug(sql: SqlStorage, ref: { awb?: string | null; order?: string | null }): ShipmentRef | null {
  const q = `SELECT s.slug, s.cod_fee_mode, s.expected_provider_cod_credit_idr AS expected_credit,
               (q.provider_net_shipping_idr + COALESCE(q.insurance_fee_idr, 0)) AS expected_debit
             FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id WHERE `
  if (ref.awb) {
    const r = sql.exec<ShipmentRef>(`${q} UPPER(s.awb_number) = ?`, ref.awb.toUpperCase()).toArray()[0]
    if (r) return r
  }
  if (ref.order) return sql.exec<ShipmentRef>(`${q} s.mengantar_order_code = ?`, ref.order).toArray()[0] ?? null
  return null
}

function flag(sql: SqlStorage, invoiceId: string, kind: string, slug: string | null, expected: number | null, actual: number | null, detail: string, now: number): void {
  sql.exec(
    `INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, expected_idr, actual_idr, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(invoice_id, kind, shipment_slug) DO UPDATE SET expected_idr = excluded.expected_idr, actual_idr = excluded.actual_idr, detail = excluded.detail`,
    crypto.randomUUID(),
    invoiceId,
    kind,
    slug ?? "",
    expected,
    actual,
    detail.slice(0, 300),
    now,
  )
}

/**
 * When this gerai sent its first order to Mengantar, less a minute: the two clocks may differ. A money row of an account
 * that was in use before is older than that: it can never belong to an INV here, so it opens no Selisih. A draft was
 * never sent, nor was an INV cancelled without a call in the journal; without a sent order every row is older.
 */
const firstOrderAt = (sql: SqlStorage): number => {
  const { t } = sql
    .exec<{ t: number | null }>(
      `SELECT COALESCE((SELECT MIN(created_at) FROM dispatch_journal WHERE op = 'create_order'),
         (SELECT MIN(created_at) FROM shipments WHERE dispatch_state NOT IN ('draft','cancelled'))) AS t`,
    )
    .one()
  return t === null ? Number.MAX_SAFE_INTEGER : t - 60_000
}
/** A Selisih that names no INV here: none was found, or Mengantar's type is unknown. */
const namesNoInv = (kind: string, slug: string | null) => kind === "unmatched" || kind === "unknown_type" || (kind === "adjustment" && !slug)

export type Outcome = { invoiceId: string; type: string; linked: number; unlinked: number; final: boolean; status: string | null; balance: number | null; created: number | null; isNew: boolean }

/** Upsert one `/invoices` item and reconcile it. Returns what happened (for the run summary and balance). */
export function applyInvoice(sql: SqlStorage, raw: Raw, now: number): Outcome | null {
  const id = str(raw._id, 64)
  if (!id) return null
  const type = str(raw.type, 60) ?? "unknown"
  const status = str(raw.status, 40)
  const description = str(raw.description, 300)
  const subs = Array.isArray(raw.subItems) ? (raw.subItems as Raw[]) : []
  const clean = stripPii(raw)
  const rawAmount = int(raw.amount)
  const rawTotal = int(raw.total)
  const signedAmount = signedAmountIdr(type, rawAmount, rawTotal)
  const balanceAmount = roundIdr(raw.balanceAmount)
  const known = sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM mengantar_invoice_mirror WHERE invoice_id = ?", id).one().c > 0
  sql.exec(
    `INSERT INTO mengantar_invoice_mirror (invoice_id, inv_number, type, status, courier, order_code, awb_number, amount_idr, total_idr, balance_amount_idr, description, provider_created_at, provider_updated_at, raw_json, link_state, first_seen_at, last_seen_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'unlinked', ?15, ?15)
     ON CONFLICT(invoice_id) DO UPDATE SET status = ?4, amount_idr = ?8, total_idr = ?9, balance_amount_idr = ?10, description = ?11, provider_updated_at = ?13, raw_json = ?14, last_seen_at = ?15`,
    id,
    str(raw.inv_number, 60),
    type,
    status,
    str(raw.courier, 40),
    str(raw.ORDER_ID, 60),
    str(raw.cnote_no, 60),
    signedAmount,
    rawTotal,
    balanceAmount,
    description,
    ms(raw.createdAt),
    ms(raw.updatedAt),
    JSON.stringify(clean),
    now,
  )
  const linkedBefore = sql.exec<{ slug: string }>("SELECT DISTINCT shipment_slug AS slug FROM mengantar_invoice_subitems WHERE invoice_id = ? AND shipment_slug IS NOT NULL", id).toArray().map((x) => x.slug)
  sql.exec("DELETE FROM mengantar_invoice_subitems WHERE invoice_id = ?", id)
  subs.forEach((s, i) => {
    sql.exec(
      `INSERT INTO mengantar_invoice_subitems (invoice_id, idx, awb_number, order_code, batch_code, amount_idr, cod_amount_idr, estimated_price_idr, estimated_special_price_idr, cod_fee_raw_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      i,
      str(s.cnote_no, 60),
      orderOf(s),
      str(s.batch, 60),
      int(s.amount),
      int(s.COD_AMOUNT),
      int(s.estimatedPrice),
      int(s.estimatedSpecialPrice),
      s.COD_FEE === undefined || s.COD_FEE === null ? null : String(s.COD_FEE).slice(0, 40),
    )
  })
  // What this read finds. A finding of an earlier read that no longer holds (linked since, moved to another INV, failed)
  // goes away; one the owner closed stays closed. A failed or expired invoice moved nothing, so nothing has to be matched.
  const found: string[] = []
  const created = ms(raw.createdAt)
  let since: number | undefined
  const finding = (kind: string, slug: string | null, expected: number | null, actual: number | null, detail: string): void => {
    if (kind !== "unknown_type" && (status === "statusFailed" || status === "statusExpired")) return
    if (namesNoInv(kind, slug) && created !== null && created < (since ??= firstOrderAt(sql))) return
    found.push(`${kind} ${slug ?? ""}`)
    flag(sql, id, kind, slug, expected, actual, detail, now)
  }
  let linked = 0
  let unlinked = 0
  let state: string = "not_applicable"
  // Only a cleared invoice moves money on the shipments (Book 2); pending/expired rows are mirrored and linked only.
  const cleared = status === "statusCleared"
  const fromLines = () => subs.map((x) => findSlug(sql, { awb: str(x.cnote_no, 60), order: orderOf(x) })).find(Boolean) ?? null
  const link = (idx: number, ref: ShipmentRef) => sql.exec("UPDATE mengantar_invoice_subitems SET shipment_slug = ? WHERE invoice_id = ? AND idx = ?", ref.slug, id, idx)
  /**
   * Links a return or adjustment debit and returns its INVs. Each line belongs to the order it names; `ref`, the INV of
   * the whole invoice, takes the lines only when no other INV is on it. Never lends a line to another INV.
   */
  const linkDebit = (ref: ShipmentRef, awb: string | null): string[] => {
    linked++
    if (!subs.length) {
      sql.exec("INSERT INTO mengantar_invoice_subitems (invoice_id, idx, awb_number, amount_idr, shipment_slug) VALUES (?, 0, ?, ?, ?)", id, awb, signedAmount, ref.slug)
      return [ref.slug]
    }
    const own = subs.map((x) => findSlug(sql, { awb: str(x.cnote_no, 60), order: orderOf(x) }))
    const single = own.every((o) => !o || o.slug === ref.slug)
    const slugs = new Set<string>()
    subs.forEach((x, i) => {
      const named = str(x.cnote_no, 60) ?? orderOf(x)
      const r = own[i] ?? (!own.some(Boolean) || (single && !named) ? ref : null)
      if (r) {
        link(i, r)
        slugs.add(r.slug)
        return
      }
      unlinked++
      finding("unmatched", `#${i}`, null, int(x.amount), `Potongan untuk resi ${named ?? "?"} tidak ditemukan di gerai ini`)
    })
    return [...slugs]
  }

  if (!KNOWN_TYPES.has(type)) {
    state = "unknown_type"
    finding("unknown_type", null, null, signedAmount, "Jenis mutasi ini belum dikenali. Cek di aplikasi Mengantar.")
  } else if (type === "typeReconciliation") {
    subs.forEach((s, i) => {
      const ref = findSlug(sql, { awb: str(s.cnote_no, 60), order: orderOf(s) })
      const amount = int(s.amount)
      if (!ref || amount === null) {
        unlinked++
        finding("unmatched", `#${i}`, null, amount, `COD cair untuk ${nameOf(s)} tidak ditemukan di gerai ini`)
        return
      }
      linked++
      link(i, ref)
      if (!cleared) return
      sql.exec("UPDATE shipments SET reconciled_provider_cod_credit_idr = ?, payment_sync_state = 'provider_invoice_reconciled', updated_at = ? WHERE slug = ?", amount, now, ref.slug)
      if (ref.expected_credit !== null && ref.expected_credit !== amount) {
        sql.exec("UPDATE shipments SET quote_drift = 1 WHERE slug = ?", ref.slug)
        finding("cod_credit_differs", ref.slug, ref.expected_credit, amount, "COD cair berbeda dari perkiraan saat resi terbit")
      }
    })
  } else if (type === "typePayment") {
    // The predicates Laba Kas and Saldo Aman use: an invoice the sync calls a return debit is one there too.
    const debits = sql.exec<{ adjustment: number; back: number }>(`SELECT (${ADJUSTMENT_WHERE}) AS adjustment, (${RETURN_DEBIT_WHERE}) AS back FROM mengantar_invoice_mirror m WHERE m.invoice_id = ?`, id).one()
    if (debits.adjustment) {
      const awb = str(raw.cnote_no, 60) ?? subs.map((s) => str(s.cnote_no, 60)).find(Boolean) ?? null
      // The first line may be another gerai's order or carry only an order number: any known line names an INV.
      const ref = findSlug(sql, { awb, order: str(raw.ORDER_ID, 60) }) ?? fromLines()
      if (ref) {
        for (const slug of linkDebit(ref, awb)) {
          // One finding per INV with its own part; null = the split is unknown.
          const part = sql.exec<{ v: number | null }>(`SELECT ${shareOf("?2")} AS v FROM mengantar_invoice_mirror m WHERE m.invoice_id = ?1`, id, slug).one().v
          const detail = part === null ? "Penyesuaian berat/tujuan dari Mengantar untuk beberapa kiriman; bagian tiap kiriman belum diketahui" : "Penyesuaian berat/tujuan dari Mengantar"
          if (cleared) finding("adjustment", slug, null, part === null ? null : normZero(-part), detail)
        }
      } else {
        unlinked++
        if (cleared) finding("adjustment", null, null, signedAmount, "Penyesuaian berat/tujuan dari Mengantar")
      }
    } else if (debits.back) {
      // Top-level references, then sub-item AWB/order, then the description token. `returned orders` may name several
      // orders: one of them never takes the whole.
      const words = /returned order(?:\s+([A-Za-z0-9-]+)|s\s+([A-Za-z0-9-]+)\s*$)/i.exec(description ?? "")
      const token = words?.[1] ?? words?.[2] ?? null
      const ref =
        findSlug(sql, { awb: str(raw.cnote_no, 60), order: str(raw.ORDER_ID, 60) }) ??
        fromLines() ??
        findSlug(sql, { awb: token, order: token })
      // An INV that was on this invoice at an earlier read and no longer is gets its sum again too.
      const touched = new Set(linkedBefore)
      if (!ref) {
        unlinked++
        finding("unmatched", null, null, signedAmount, `Ongkir retur untuk resi ${token ?? str(raw.cnote_no, 60) ?? "?"} tidak ditemukan di gerai ini`)
      } else {
        for (const slug of linkDebit(ref, token ?? str(raw.cnote_no, 60))) touched.add(slug)
      }
      // Sum of every CLEARED return debit linked to this INV, each invoice once (`shareOf`): re-reads never double-count.
      // NULL when one part is unknown, never a sum that is too low.
      for (const slug of touched) {
        sql.exec(
          `UPDATE shipments SET reconciled_extra_adjustment_idr = (SELECT CASE WHEN COUNT(*) = COUNT(v) THEN SUM(v) END FROM (
             SELECT ${shareOf("?1")} AS v ${fromInvoicesOf("?1")} AND m.status = 'statusCleared' AND ${RETURN_DEBIT_WHERE})), updated_at = ?2 WHERE slug = ?1`,
          slug,
          now,
        )
      }
    } else {
      // Non-COD batch payment: each sub-item debits `-estimatedSpecialPrice` for one order.
      subs.forEach((s, i) => {
        const ref = findSlug(sql, { awb: str(s.cnote_no, 60), order: orderOf(s) })
        const amount = int(s.amount)
        if (!ref || amount === null) {
          unlinked++
          finding("unmatched", `#${i}`, null, amount, `Pembayaran untuk ${nameOf(s)} tidak ditemukan di gerai ini`)
          return
        }
        linked++
        link(i, ref)
        if (!cleared) return
        const debit = Math.abs(amount)
        sql.exec("UPDATE shipments SET provider_reconciled_cost_idr = ?, payment_sync_state = 'provider_invoice_reconciled', updated_at = ? WHERE slug = ?", debit, now, ref.slug)
        if (ref.expected_debit !== null && ref.expected_debit !== debit) {
          sql.exec("UPDATE shipments SET quote_drift = 1 WHERE slug = ?", ref.slug)
          finding("debit_differs", ref.slug, ref.expected_debit, debit, "Potongan ongkir berbeda dari perkiraan saat resi terbit")
        }
      })
    }
  } else if (type === "typeRefund") {
    // Every refund links to its INV; only a claim credit marks the claim paid (`refundKind`).
    const paysClaim = cleared && refundKind(description) === "claim"
    const m = /\border\s+([A-Za-z0-9_-]+)/i.exec(description ?? "")
    const refToken = str(raw.cnote_no, 60) ?? subs.map((s) => str(s.cnote_no, 60)).find(Boolean) ?? str(raw.ORDER_ID, 60) ?? m?.[1] ?? null
    if (subs.length) {
      // Each sub-item stands for its own order: resolve and link it independently (never borrow another's INV).
      // A single sub-item may rely on the invoice's own reference or its description token (spec 09 §2.2).
      const top = findSlug(sql, { awb: str(raw.cnote_no, 60), order: str(raw.ORDER_ID, 60) }) ?? (m?.[1] ? findSlug(sql, { awb: m[1], order: m[1] }) : null)
      subs.forEach((x, i) => {
        const ref = findSlug(sql, { awb: str(x.cnote_no, 60), order: orderOf(x) }) ?? (subs.length === 1 ? top : null)
        if (!ref) {
          unlinked++
          finding("unmatched", `#${i}`, null, signedAmountIdr(type, int(x.amount), null), `Pengembalian dana untuk resi ${str(x.cnote_no, 60) ?? orderOf(x) ?? "?"} tidak ditemukan di gerai ini`)
          return
        }
        linked++
        link(i, ref)
        if (paysClaim) markClaimPaid(sql, ref.slug, id, now)
      })
    } else {
      // Top-level AWB/order, then the description token (as AWB or order id).
      const ref = findSlug(sql, { awb: str(raw.cnote_no, 60), order: str(raw.ORDER_ID, 60) }) ?? (m?.[1] ? findSlug(sql, { awb: m[1], order: m[1] }) : null)
      if (ref) {
        linked++
        sql.exec("INSERT INTO mengantar_invoice_subitems (invoice_id, idx, awb_number, amount_idr, shipment_slug) VALUES (?, 0, ?, ?, ?)", id, refToken, signedAmount, ref.slug)
        if (paysClaim) markClaimPaid(sql, ref.slug, id, now)
      } else {
        unlinked++
        finding("unmatched", null, null, signedAmount, `Pengembalian dana untuk resi ${refToken ?? "?"} tidak ditemukan di gerai ini`)
      }
    }
  }
  if (state !== "unknown_type" && (type === "typeReconciliation" || type === "typePayment" || type === "typeRefund")) state = unlinked === 0 ? "linked" : linked === 0 ? "unlinked" : "partial"
  sql.exec("UPDATE mengantar_invoice_mirror SET link_state = ? WHERE invoice_id = ?", state, id)
  // `balance_gap` belongs to `settleBalance`.
  sql.exec("DELETE FROM finance_discrepancies WHERE invoice_id = ? AND resolved_at IS NULL AND kind != 'balance_gap' AND kind || ' ' || COALESCE(shipment_slug, '') NOT IN (SELECT value FROM json_each(?))", id, JSON.stringify(found))
  return { invoiceId: id, type, linked, unlinked, final: status !== null && FINAL_STATUSES.has(status), status, balance: balanceAmount, created, isNew: !known }
}

/**
 * After the pages of a sync, on what is stored already. An INV that got its order number or resi after its money row was
 * read is matched now: Mengantar does not send a settled row again. And an open Selisih from before this gerai's first
 * order is dropped. Applying a stored row again sets amounts, it never adds.
 */
export function rematchStored(sql: SqlStorage, now: number): void {
  const since = firstOrderAt(sql)
  sql.exec(
    `DELETE FROM finance_discrepancies WHERE resolved_at IS NULL AND (kind IN ('unmatched','unknown_type') OR (kind = 'adjustment' AND COALESCE(shipment_slug, '') = ''))
       AND invoice_id IN (SELECT invoice_id FROM mengantar_invoice_mirror WHERE provider_created_at < ?)`,
    since,
  )
  const late = sql
    .exec<{ raw: string }>(
      `SELECT m.raw_json AS raw FROM mengantar_invoice_mirror m WHERE m.link_state IN ('unlinked','partial') AND COALESCE(m.provider_created_at, ?1) >= ?1 AND EXISTS (SELECT 1 FROM mengantar_invoice_subitems si
         WHERE si.invoice_id = m.invoice_id AND si.shipment_slug IS NULL
           AND (EXISTS (SELECT 1 FROM shipments s WHERE s.awb_number = si.awb_number) OR EXISTS (SELECT 1 FROM shipments s WHERE s.mengantar_order_code = si.order_code)))`,
      since,
    )
    .toArray()
  for (const r of late) applyInvoice(sql, JSON.parse(r.raw) as Raw, now)
}

/**
 * Newest `statusCleared` row's balance (the fallback when Mengantar sends no current `balance`, spec 09 §4) and a
 * running-balance check: `previous balance + signed amount` must equal `balanceAmount` within ±Rp1 (absorbs Mengantar's
 * verified float `COD_FEE` balance residue without masking any real missing mutation ≥ Rp2). A row can clear long after
 * it was created (a late top-up), so a gap is recorded only when it shows both in creation order and in last-change
 * order; a neighbour without `balanceAmount` proves nothing. Gaps are recorded once as `balance_gap`, none of them in
 * the history from before this gerai's first order.
 */
export function settleBalance(sql: SqlStorage, now: number): { balance: number | null; gaps: number } {
  type Row = { invoice_id: string; amount_idr: number | null; balance_amount_idr: number | null; provider_created_at: number | null }
  const cleared = (order: string) =>
    sql.exec<Row>(`SELECT invoice_id, amount_idr, balance_amount_idr, provider_created_at FROM mengantar_invoice_mirror WHERE status = 'statusCleared' ORDER BY ${order}`).toArray()
  const rows = cleared("provider_created_at, invoice_id")
  /** Rows that do not follow from the row before them → the balance expected there. */
  const breaks = (list: Row[]) => {
    const out = new Map<string, number>()
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1]!
      const cur = list[i]!
      if (cur.amount_idr === null || prev.balance_amount_idr === null || cur.balance_amount_idr === null) continue
      const expected = prev.balance_amount_idr + cur.amount_idr
      if (Math.abs(expected - cur.balance_amount_idr) > 1) out.set(cur.invoice_id, expected)
    }
    return out
  }
  const byCreated = breaks(rows)
  const byChange = byCreated.size ? breaks(cleared("COALESCE(provider_updated_at, provider_created_at), provider_created_at, invoice_id")) : byCreated
  const since = byCreated.size ? firstOrderAt(sql) : 0
  const open = new Set<string>()
  for (const cur of rows) {
    const expected = byCreated.get(cur.invoice_id)
    if (expected === undefined || !byChange.has(cur.invoice_id)) continue
    if (cur.provider_created_at !== null && cur.provider_created_at < since) continue
    open.add(cur.invoice_id)
    flag(sql, cur.invoice_id, "balance_gap", null, expected, cur.balance_amount_idr, "Saldo berjalan tidak cocok dengan mutasi sebelumnya", now)
  }
  // A gap that no longer appears (the missing row arrived later) is closed, never left open forever.
  for (const g of sql.exec<{ invoice_id: string }>("SELECT invoice_id FROM finance_discrepancies WHERE kind = 'balance_gap' AND invoice_id != 'sync' AND resolved_at IS NULL").toArray()) {
    if (!open.has(g.invoice_id)) sql.exec("UPDATE finance_discrepancies SET resolved_at = ? WHERE kind = 'balance_gap' AND invoice_id = ?", now, g.invoice_id)
  }
  const newest = rows.filter((r) => r.balance_amount_idr !== null).at(-1)
  return { balance: newest?.balance_amount_idr ?? null, gaps: open.size }
}
