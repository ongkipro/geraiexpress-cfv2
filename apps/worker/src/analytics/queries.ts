// Gerai Dashboard queries (PR-18, DEC-213/221, visual 07 `/`, spec 02 §3.5). Pure SQL over the tenant object's own
// tables; the caller passes WIB-resolved bounds `[fromMs, toMs)`. A shipment counts on its issue time; drafts and
// cancelled INVs never count. `Estimasi Laba` and `Laba Kas` are separate numbers, never summed.
import { areaName, district } from "@gx/domain/geo"
import { bucketOf, bucketsOf, WIB_OFFSET_MS, type Period } from "@gx/domain/period"
import { RECIPIENT_AREA_SQL } from "../do/gerai-vault/contacts"
import { CASH_PENDING_SQL, CASH_PROFIT_SQL, COD_LOST_SQL, known } from "../do/gerai-vault/finance/view"
import { reserveOf } from "../do/gerai-vault/finance/reserve"
import { claimWork, NEEDS_ACTION_WHERE, stuckAgeCounts } from "../do/gerai-vault/exceptions"
import { TICKET_CLAIM_OPEN_SQL, TICKET_NEEDS_REPLY_SQL } from "../do/gerai-vault/tickets"
import { HOLD_WHERE, ISSUED_WHERE as ISSUED, UNPAID_WHERE } from "../do/gerai-vault/listing"

export interface OwnerDashboard {
  /** Any resi ever issued by this gerai, cancelled later or not — not period-bound. */
  hasIssued: boolean
  kpi: {
    shipments: number
    shipmentsPrev: number
    nonCod: number
    cod: number
    paidIdr: number
    paidPrevIdr: number
    /** `deposit` is retired: only receipts recorded before the removal count there. */
    paidByMethod: { qris: number; tunai: number; transfer: number; deposit: number }
    unpaidCount: number
    unpaidIdr: number
    /** Both: null = INV were issued in the period and none has a known figure yet (`known`, as in Keuangan). */
    estimated_margin_idr: number | null
    cash_profit_idr: number | null
    cashProfitPending: number
    /** COD parcels returned, lost or cancelled by the courier without a COD credit, a return debit or an early payout: not in `cashProfitPending`. */
    cashProfitReturned: number
    balance: { synced_balance_idr: number | null; reserve_idr: number; safe_balance_idr: number | null; reserveCount: number; syncedAt: number | null }
  }
  /** `prev`: all shipments of the same place in the period before. */
  chart: Array<{ bucket: string; nonCod: number; cod: number; prev: number }>
  /** Where the parcels issued in the period are now. */
  statuses: Array<{ status: string; shipments: number }>
  /** Shipments per WIB hour of the day, 0 to 23. */
  hours: number[]
  /** The five kota most parcels went to. */
  cities: Array<{ city: string; shipments: number }>
  recent: Array<{ slug: string; courier: string; recipient: string | null; due: number; payment: string; method: string | null; status: string; at: number }>
  couriers: Array<{ courier: string; shipments: number; delivered: number; rts: number; estimated_margin_idr: number }>
  topSenders: Array<{ id: string; name: string; reseller: boolean; shipments: number }>
  sources: Array<{ channel: string; shipments: number }>
  actions: { unpaid: number; unpaidHold: number; stuck: number; stuck2to4: number; stuck5plus: number; failed: number; deliveryFailed: number; claimable: number; variance: number; readyForPickup: number; ticketsReplied: number; claimsOpen: number }
}

const n = (v: unknown) => (typeof v === "number" ? v : 0)

function shipmentsIn(sql: SqlStorage, from: number, to: number): number {
  return n(sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ?`, from, to).one().c)
}

function paidIn(sql: SqlStorage, from: number, to: number): Array<{ method: string; total: number }> {
  return sql
    .exec<{ method: string; total: number }>(
      `SELECT method, SUM(CASE WHEN event = 'mark_paid' THEN amount_idr ELSE -amount_idr END) AS total FROM counter_receipts
       WHERE event IN ('mark_paid','void_payment') AND created_at >= ? AND created_at < ? GROUP BY method`,
      from,
      to,
    )
    .toArray()
}

export function ownerDashboard(sql: SqlStorage, p: Period, prev: Period, now: number): OwnerDashboard {
  const shipments = shipmentsIn(sql, p.fromMs, p.toMs)
  const split = sql.exec<{ cod: number; non: number }>(`SELECT SUM(cod_fee_mode != 'none') AS cod, SUM(cod_fee_mode = 'none') AS non FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ?`, p.fromMs, p.toMs).one()
  const paid = paidIn(sql, p.fromMs, p.toMs)
  const byMethod = { qris: 0, tunai: 0, transfer: 0, deposit: 0 }
  for (const r of paid) if (r.method in byMethod) byMethod[r.method as keyof typeof byMethod] = n(r.total)
  const unpaid = sql.exec<{ c: number; s: number }>(`SELECT COUNT(*) AS c, SUM(counter_due_idr) AS s FROM shipments s WHERE ${ISSUED} AND ${UNPAID_WHERE} AND issued_at >= ? AND issued_at < ?`, p.fromMs, p.toMs).one()
  const est = sql
    .exec<{ s: number }>(`SELECT SUM(q.estimated_margin_idr) AS s FROM shipments s JOIN quote_snapshots q ON q.id = s.quote_snapshot_id WHERE ${ISSUED} AND s.issued_at >= ? AND s.issued_at < ?`, p.fromMs, p.toMs)
    .one()
  // Laba Kas (spec 02 §3.5): counter paid/not required AND provider side reconciled (`/invoices`, TASK-401), minus return shipping and adjustments already taken.
  const cash = sql
    .exec<{ s: number; pending: number; returned: number }>(
      `SELECT SUM(${CASH_PROFIT_SQL}) AS s, SUM(${CASH_PENDING_SQL}) AS pending, SUM(${COD_LOST_SQL}) AS returned
       FROM shipments s WHERE ${ISSUED} AND s.issued_at >= ? AND s.issued_at < ?`,
      p.fromMs,
      p.toMs,
    )
    .one()
  const conn = sql.exec<{ synced_balance_idr: number | null; last_invoice_synced_at: number | null }>("SELECT synced_balance_idr, last_invoice_synced_at FROM mengantar_connections LIMIT 1").toArray()[0]
  // Saldo Aman (spec 02 §4): balance minus the return exposure and the adjustments not debited yet.
  const res = reserveOf(sql, now)
  const reserve = { s: res.total, c: res.rows.length }
  const balance = conn?.synced_balance_idr ?? null

  const buckets = new Map(bucketsOf(p).map((b) => [b, { bucket: b, nonCod: 0, cod: 0, prev: 0 }]))
  const hours = Array<number>(24).fill(0)
  for (const r of sql.exec<{ issued_at: number; cod_fee_mode: string }>(`SELECT issued_at, cod_fee_mode FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ?`, p.fromMs, p.toMs)) {
    const b = buckets.get(bucketOf(p, r.issued_at))
    if (b) b[r.cod_fee_mode === "none" ? "nonCod" : "cod"]++
    hours[new Date(r.issued_at + WIB_OFFSET_MS).getUTCHours()]!++
  }
  // The period before has the same number of days: moved by that distance, each of its shipments falls beside its counterpart.
  for (const r of sql.exec<{ issued_at: number }>(`SELECT issued_at FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ?`, prev.fromMs, prev.toMs)) {
    const b = buckets.get(bucketOf(p, r.issued_at + p.fromMs - prev.fromMs))
    if (b) b.prev++
  }
  const statuses = sql.exec<{ status: string; shipments: number }>(`SELECT status, COUNT(*) AS shipments FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ? GROUP BY status`, p.fromMs, p.toMs).toArray()
  const perCity = new Map<string, number>()
  for (const r of sql.exec<{ city: string | null; area: string | null; c: number }>(`SELECT r.city_name AS city, ${RECIPIENT_AREA_SQL} AS area, COUNT(*) AS c FROM shipments s JOIN recipient_contacts r ON r.id = s.recipient_contact_id WHERE ${ISSUED} AND s.issued_at >= ? AND s.issued_at < ? GROUP BY r.city_name, area`, p.fromMs, p.toMs)) {
    // A contact holds the whole area label in one text; only some rows carry the kota by itself.
    const city = r.city ?? district(areaName(r.area))?.split(", ")[1]
    if (city) perCity.set(city, (perCity.get(city) ?? 0) + r.c)
  }
  const cities = [...perCity].map(([city, shipments]) => ({ city, shipments })).sort((a, b) => b.shipments - a.shipments || a.city.localeCompare(b.city, "id")).slice(0, 5)

  const recent = sql
    .exec<{ slug: string; courier_code: string; true_recipient_json: string | null; counter_due_idr: number; counter_payment_status: string; counter_payment_method: string | null; status: string; issued_at: number }>(
      `SELECT slug, courier_code, true_recipient_json, counter_due_idr, counter_payment_status, counter_payment_method, status, issued_at FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ? ORDER BY issued_at DESC LIMIT 10`,
      p.fromMs,
      p.toMs,
    )
    .toArray()
    .map((r) => ({ slug: r.slug, courier: r.courier_code, recipient: r.true_recipient_json ? ((JSON.parse(r.true_recipient_json) as { name?: string }).name ?? null) : null, due: r.counter_due_idr, payment: r.counter_payment_status, method: r.counter_payment_method, status: r.status, at: r.issued_at }))

  const couriers = sql
    .exec<{ courier: string; shipments: number; delivered: number; rts: number; margin: number }>(
      `SELECT s.courier_code AS courier, COUNT(*) AS shipments, SUM(s.status = 'delivered') AS delivered,
              SUM(s.status IN ('rts_in_transit','provider_returned','rts_at_gerai','rts_returned_to_sender')) AS rts, SUM(q.estimated_margin_idr) AS margin
       FROM shipments s LEFT JOIN quote_snapshots q ON q.id = s.quote_snapshot_id
       WHERE ${ISSUED} AND s.issued_at >= ? AND s.issued_at < ? GROUP BY s.courier_code ORDER BY shipments DESC`,
      p.fromMs,
      p.toMs,
    )
    .toArray()
    .map((r) => ({ courier: r.courier, shipments: n(r.shipments), delivered: n(r.delivered), rts: n(r.rts), estimated_margin_idr: n(r.margin) }))

  const topSenders = sql
    .exec<{ id: string; name: string; brand: string | null; kind: string; c: number }>(
      `SELECT c.id, c.true_name AS name, c.display_brand_name AS brand, c.sender_kind AS kind, COUNT(*) AS c FROM shipments s JOIN sender_contacts c ON c.id = s.sender_contact_id
       WHERE ${ISSUED} AND s.issued_at >= ? AND s.issued_at < ? GROUP BY c.id ORDER BY c DESC LIMIT 5`,
      p.fromMs,
      p.toMs,
    )
    .toArray()
    .map((r) => ({ id: r.id, name: r.brand ?? r.name, reseller: r.kind === "reseller_dropship", shipments: r.c }))

  const sources = sql.exec<{ channel: string; shipments: number }>(`SELECT entry_channel AS channel, COUNT(*) AS shipments FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ? GROUP BY entry_channel ORDER BY shipments DESC`, p.fromMs, p.toMs).toArray()

  return {
    hasIssued: sql.exec<{ x: number }>("SELECT EXISTS (SELECT 1 FROM shipments WHERE issued_at IS NOT NULL) AS x").one().x === 1,
    kpi: {
      shipments,
      shipmentsPrev: shipmentsIn(sql, prev.fromMs, prev.toMs),
      nonCod: n(split.non),
      cod: n(split.cod),
      paidIdr: Object.values(byMethod).reduce((a, b) => a + b, 0),
      paidPrevIdr: paidIn(sql, prev.fromMs, prev.toMs).reduce((a, r) => a + n(r.total), 0),
      paidByMethod: byMethod,
      unpaidCount: n(unpaid.c),
      unpaidIdr: n(unpaid.s),
      estimated_margin_idr: known(shipments, est.s),
      cash_profit_idr: known(shipments, cash.s),
      cashProfitPending: n(cash.pending),
      cashProfitReturned: n(cash.returned),
      balance: { synced_balance_idr: balance, reserve_idr: n(reserve.s), safe_balance_idr: balance === null ? null : balance - n(reserve.s), reserveCount: n(reserve.c), syncedAt: conn?.last_invoice_synced_at ?? null },
    },
    chart: [...buckets.values()],
    statuses,
    hours,
    cities,
    recent,
    couriers,
    topSenders,
    sources,
    actions: actionsOf(sql, now),
  }
}

/** `Perlu tindakan` — counts that need a person now (not period-bound). Unpaid and hold are the Kiriman tabs' own rules. */
export function actionsOf(sql: SqlStorage, now: number): OwnerDashboard["actions"] {
  const r = sql
    .exec<{ unpaid: number; hold: number; failed: number; ready: number }>(
      `SELECT SUM(${UNPAID_WHERE}) AS unpaid, SUM(${HOLD_WHERE}) AS hold,
              SUM(${NEEDS_ACTION_WHERE}) AS failed,
              SUM(dispatch_state = 'issued' AND status = 'ready_for_pickup') AS ready
       FROM shipments s`,
    )
    .one()
  // Exactly the rows of `Keuangan › Selisih`; shift differences have no list there while Shift Loket is deferred (DEC-241).
  const variance = n(sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM finance_discrepancies WHERE resolved_at IS NULL").one().c)
  // Same predicates as the Kendala buckets (a count opens the list it counts) and the Tiket tabs.
  const age = stuckAgeCounts(sql, now)
  const claims = claimWork(sql, now)
  const t = sql.exec<{ r: number | null; k: number | null }>(`SELECT SUM(${TICKET_NEEDS_REPLY_SQL}) AS r, SUM(${TICKET_CLAIM_OPEN_SQL}) AS k FROM mengantar_tickets`).one()
  return {
    unpaid: n(r.unpaid),
    unpaidHold: n(r.hold),
    stuck: age["2-4"] + age["5+"],
    stuck2to4: age["2-4"],
    stuck5plus: age["5+"],
    failed: n(r.failed),
    deliveryFailed: claims.deliveryFailed,
    claimable: claims.claimable,
    variance,
    readyForPickup: n(r.ready),
    ticketsReplied: n(t.r),
    claimsOpen: n(t.k),
  }
}

export interface CounterHome {
  shift: { id: string; opened_at: number } | null
  today: { shipments: number; unpaid: number }
  actions: { unpaid: number; unpaidHold: number; failed: number; deliveryFailed: number; claimable: number; readyForPickup: number; ticketsReplied: number }
  drafts: Array<{ slug: string; recipient: string | null; created_at: number }>
}

/** Kasir home (`Tugas Loket Hari Ini`): counts and tasks only — no money, profit, cost or balance (DEC-213). */
export function counterHome(sql: SqlStorage, userId: string, today: Period, now: number): CounterHome {
  const shift = sql.exec<{ id: string; opened_at: number }>("SELECT id, opened_at FROM cashier_shifts WHERE cashier_user_id = ? AND state = 'open' LIMIT 1", userId).toArray()[0] ?? null
  const t = sql.exec<{ c: number; u: number }>(`SELECT COUNT(*) AS c, SUM(${UNPAID_WHERE}) AS u FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ?`, today.fromMs, today.toMs).one()
  const a = actionsOf(sql, now)
  const drafts = sql
    .exec<{ slug: string; recipient_contact_id: string | null; created_at: number }>("SELECT slug, recipient_contact_id, created_at FROM shipments WHERE dispatch_state = 'draft' AND created_at >= ? ORDER BY created_at DESC LIMIT 5", now - 2 * 86_400_000)
    .toArray()
    .map((d) => ({ slug: d.slug, created_at: d.created_at, recipient: d.recipient_contact_id ? (sql.exec<{ name: string }>("SELECT name FROM recipient_contacts WHERE id = ?", d.recipient_contact_id).toArray()[0]?.name ?? null) : null }))
  return { shift, today: { shipments: n(t.c), unpaid: n(t.u) }, actions: { unpaid: a.unpaid, unpaidHold: a.unpaidHold, failed: a.failed, deliveryFailed: a.deliveryFailed, claimable: a.claimable, readyForPickup: a.readyForPickup, ticketsReplied: a.ticketsReplied }, drafts }
}

/** Absolute per-WIB-day counters pushed to D1 `tenant_daily_stats` through the outbox (Super Admin, no PII). */
export function dailyStatsOf(sql: SqlStorage, day: Period): { shipments: number; cod_shipments: number; counter_paid_idr: number; cancelled: number } {
  const s = sql.exec<{ c: number; cod: number }>(`SELECT COUNT(*) AS c, SUM(cod_fee_mode != 'none') AS cod FROM shipments s WHERE ${ISSUED} AND issued_at >= ? AND issued_at < ?`, day.fromMs, day.toMs).one()
  const cancelled = sql.exec<{ c: number }>("SELECT COUNT(*) AS c FROM shipments WHERE dispatch_state = 'cancelled' AND cancelled_at >= ? AND cancelled_at < ?", day.fromMs, day.toMs).one()
  return { shipments: n(s.c), cod_shipments: n(s.cod), counter_paid_idr: paidIn(sql, day.fromMs, day.toMs).reduce((x, r) => x + n(r.total), 0), cancelled: n(cancelled.c) }
}
