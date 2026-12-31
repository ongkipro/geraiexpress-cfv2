// Operator health (TASK-602, OBSERVABILITY.md) and `Status Operasional` (DEC-244): read-only counts, no PII, no amount.
import { redactString } from "@gx/telemetry"
import { stuckBatches } from "../bulk"
import type { HealthSnapshot, ConsoleHealth, OrderRefusal } from "../types"

const CLAIM_DUE_MS = 3 * 86_400_000

/** Read-only counts for the 5-minute operator checks; no PII, no ids beyond this tenant. */
export function healthSnapshot(sql: SqlStorage, now: number): HealthSnapshot {
  const one = <T extends Record<string, SqlStorageValue>>(q: string, ...a: SqlStorageValue[]) => sql.exec<T>(q, ...a).one()
  const inbox = one<{ t: number | null }>("SELECT MIN(received_at) AS t FROM webhook_inbox WHERE state = 'received'")
  const win = now - 30 * 60_000
  const issues = one<{ total: number; recon: number }>(
    "SELECT COUNT(*) AS total, COALESCE(SUM(state = 'unknown' OR (state = 'in_flight' AND updated_at < ?)), 0) AS recon FROM dispatch_journal WHERE op = 'create_order' AND created_at >= ?",
    now - 5 * 60_000,
    win,
  )
  const recent = sql.exec<{ state: string; created_at: number; error: string | null }>("SELECT state, created_at, error FROM dispatch_journal WHERE op = 'create_order' ORDER BY created_at DESC LIMIT 5").toArray()
  // A streak counts only while it is current (newest attempt within 30 min): an old one never re-pages.
  const recentStates = recent.length && recent[0]!.created_at >= now - 30 * 60_000 ? recent.map((r) => r.state) : []
  const failedStreak = recentStates.length === 5 && recentStates.every((x) => x === "failed")
  const fin = one<{ ok: number | null; run: number | null }>("SELECT last_ok_at AS ok, last_run_at AS run FROM finance_sync_state WHERE id = 1")
  const connRow = sql.exec<{ s: string; t: number | null }>("SELECT onboarding_state AS s, updated_at AS t FROM mengantar_connections LIMIT 1").toArray()[0]
  const conn = connRow?.s ?? "not_connected"
  const connectedAt = connRow?.t ?? null
  const lastHour = one<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE issued_at >= ?", now - 3600_000).n
  const week = one<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE issued_at >= ? AND issued_at < ?", now - 7 * 86_400_000 - 3600_000, now - 3600_000).n
  return {
    oldestInboxAgeMs: inbox.t === null ? null : now - inbox.t,
    issues30m: issues.total,
    reconciliation30m: issues.recon,
    failedStreak,
    lastIssueError: failedStreak && recent[0]!.error ? redactString(recent[0]!.error).slice(0, 200) : null,
    // Never synced: measured from when the connection was made (a dead finance queue still alerts after 60 min).
    financeLastOkAgeMs: fin.ok !== null ? now - fin.ok : connectedAt !== null ? now - connectedAt : null,
    financeEverRan: fin.run !== null,
    connected: conn === "connected" || conn === "byok_connected",
    issuesLastHour: lastHour,
    issuesBaselineHourly: week / (7 * 24),
    stuckBatches: stuckBatches(sql, now),
  }
}

/**
 * The newest refused creates of the last 14 days for Detail Gerai (TASK-872): the counter is told the reason is recorded
 * for the admin, so the admin has to see it. Only answers of Mengantar (`HTTP_`), not our own closing notes. Validation
 * errors name the order by its receiver (`orders[<name>]`): the name is dropped.
 */
export function orderRefusals(sql: SqlStorage, now: number): OrderRefusal[] {
  return sql
    .exec<{ at: number; slug: string; courier: string; error: string }>(
      `SELECT j.updated_at AS at, j.slug, s.courier_code AS courier, j.error FROM dispatch_journal j JOIN shipments s ON s.slug = j.slug
        WHERE j.op = 'create_order' AND j.state = 'failed' AND instr(j.error, 'HTTP_') > 0 AND j.updated_at >= ? ORDER BY j.updated_at DESC, j.rowid DESC LIMIT 5`,
      now - 14 * 86_400_000,
    )
    .toArray()
    .map(({ error, ...r }) => {
      const code = /^([A-Z][A-Z0-9_]+): /.exec(error)?.[1] ?? "ORDER_REJECTED"
      return { ...r, code, reason: redactString(error.replace(/^[A-Z][A-Z0-9_]+: /, "").replace(/orders\[[^\]]*(\]|$)/g, "orders[…]")).slice(0, 240) }
    })
}

/**
 * Counts for the owner's `Status Operasional` page (DEC-244): stuck shipments, open finance discrepancies, finance
 * sync state and print-setting review. No PII, no money amounts; the role guard sits on the route.
 */
export function statusCounts(sql: SqlStorage): { reconciliationNeeded: number; unpaidHold: number; failed24h: number; discrepancies: number; financeLastOkAt: number | null; financeLastRunAt: number | null; financeLastError: string | null; printFormat: string | null; outletReady: boolean; hasCoordinates: boolean } {
  const one = <T extends Record<string, SqlStorageValue>>(q: string, ...a: SqlStorageValue[]) => sql.exec<T>(q, ...a).one()
  const ship = one<{ recon: number; hold: number; failed: number }>(
    "SELECT COALESCE(SUM(dispatch_state = 'reconciliation_needed'), 0) AS recon, COALESCE(SUM(dispatch_state = 'provider_unpaid_hold'), 0) AS hold, COALESCE(SUM(dispatch_state = 'failed' AND updated_at >= ?), 0) AS failed FROM shipments",
    Date.now() - 24 * 3600_000,
  )
  const disc = one<{ n: number }>("SELECT COUNT(*) AS n FROM finance_discrepancies WHERE resolved_at IS NULL").n
  const fin = sql.exec<{ ok: number | null; run: number | null; err: string | null }>("SELECT last_ok_at AS ok, last_run_at AS run, last_error AS err FROM finance_sync_state WHERE id = 1").toArray()[0]
  const print = sql.exec<{ f: string | null }>("SELECT default_label_format AS f FROM tenant_settings LIMIT 1").toArray()[0]
  const o = sql.exec<{ area: string | null; street: string | null; lat: number | null; lng: number | null }>("SELECT mengantar_area_id AS area, street_address AS street, latitude AS lat, longitude AS lng FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
  return {
    reconciliationNeeded: ship.recon,
    unpaidHold: ship.hold,
    failed24h: ship.failed,
    discrepancies: disc,
    financeLastOkAt: fin?.ok ?? null,
    financeLastRunAt: fin?.run ?? null,
    financeLastError: fin?.err ?? null,
    printFormat: print?.f ?? null,
    outletReady: !!(o?.area && o.street),
    hasCoordinates: o?.lat != null && o?.lng != null,
  }
}

/** `Kondisi per Gerai` from the two counts above and the ticket mirror. */
export function consoleHealth(sql: SqlStorage, now: number, health: HealthSnapshot, counts: ReturnType<typeof statusCounts>, tickets: { perlu_dibalas: number; syncedAt: number | null }): ConsoleHealth {
  const { oldestInboxAgeMs, failedStreak, stuckBatches, connected, financeLastOkAgeMs } = health
  const code = counts.financeLastError
  return {
    connected,
    financeOkAt: counts.financeLastOkAt,
    financeSince: financeLastOkAgeMs === null ? null : now - financeLastOkAgeMs,
    financeError: code === null ? null : /^[A-Z][A-Z0-9_]{1,39}$/.test(code) ? code : "OTHER",
    oldestInboxAt: oldestInboxAgeMs === null ? null : now - oldestInboxAgeMs,
    failedStreak,
    stuckBatches,
    discrepancies: counts.discrepancies,
    ticketsReplied: tickets.perlu_dibalas,
    ticketsReadAt: tickets.syncedAt,
    claimsDue: sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipment_claims WHERE status = 'draft' AND deadline_at > ? AND deadline_at <= ?", now, now + CLAIM_DUE_MS).one().n,
  }
}
