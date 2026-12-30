// One finance sync of the vault (TASK-401, spec 09 §4): pages of `/invoices` into the mirror, the balance, then the recovery
// of held orders. The class serializes the runs (`financeRunning`) and decides who may start one.
import { publicClient } from "../../../mengantar/factory"
import { MengantarError } from "@gx/mengantar-sdk"
import { settleWaiting } from "../../../notifications"
import { applyInvoice, FINAL_STATUSES, rematchStored, roundIdr, settleBalance } from "./index"
import { setTimer } from "../status"
import type { VaultHost } from "../core/host"
import { isKeyRejected } from "../core/refusals"
import type { FinanceRun } from "../types"
import { followClaimTickets } from "../exceptions/actions"
import { recoverUnpaid } from "../dispatch/pay"

export async function financeRun(host: VaultHost, tenantId: string, trigger: string, now: number): Promise<FinanceRun> {
  const sql = host.storage.sql
  const key = await host.sellerKey(tenantId)
  const result: FinanceRun = { trigger, pages: 0, rows: 0, newRows: 0, linked: 0, unlinked: 0, balance: null, gaps: 0, capped: false, error: null }
  if (!key || host.restricted()) {
    result.error = "NO_KEY"
    // Restricted: only what is already paid or held is read back. Asked for although restricted, the D1 copy may be
    // behind, and `healRejectedKey` levels it without a call.
    if (host.restricted()) {
      result.keyRejected = true
      result.recovery = await recoverUnpaid(host, tenantId, Date.now())
      // The cron leaves a restricted gerai out: a payment whose AWB is still to come is asked about from here.
      if (sql.exec("SELECT 1 FROM dispatch_journal WHERE op = 'pay_unpaid' AND state IN ('in_flight','unknown') LIMIT 1").toArray().length) setTimer(sql, "finance_sync", Date.now() + 15 * 60_000, "earliest")
      await host.armOutbox()
    }
    return result
  }
  sql.exec("UPDATE finance_sync_state SET running_since = ?, last_run_at = ?, last_trigger = ? WHERE id = 1", now, now, trigger)
  const client = publicClient(host.env, key.key, tenantId)
  let topBalance: number | null = null
  followClaimTickets(host, tenantId, now) // a refund closes only a claim that is filed
  try {
    if (trigger === "pending_rescan") {
      // Changed rows only (`updatedSince`, v2.1.0; spec 09 §4): every invoice that changed since the last pass,
      // oldest change first, also one created long ago (a top-up that cleared later). The mark is the last
      // `updatedAt` read minus 5 minutes (Mengantar: a change can become visible just after a later one); rows
      // come back again, and `applyInvoice` sets amounts, never adds. An unfinished pass keeps its mark and cursor.
      // `rescan_range` holds `{ updatedSince }`; any other shape (the old date range) starts a fresh pass.
      const saved = sql.exec<{ c: string | null; r: string | null }>("SELECT rescan_cursor AS c, rescan_range AS r FROM finance_sync_state WHERE id = 1").one()
      let mark: string | null = null
      let seen: number | null = null
      try {
        const v = saved.r ? (JSON.parse(saved.r) as { updatedSince?: unknown; seen?: unknown }) : null
        if (typeof v?.updatedSince === "string" && Number.isFinite(Date.parse(v.updatedSince))) mark = v.updatedSince
        if (typeof v?.seen === "string" && Number.isFinite(Date.parse(v.seen))) seen = Date.parse(v.seen)
      } catch {
        mark = null
      }
      let cursor: string | null = mark ? saved.c : null
      if (!mark) {
        // First pass: from the oldest row not yet final (its changes cannot predate its creation), else from now.
        const lo = sql.exec<{ lo: number | null }>("SELECT MIN(provider_created_at) AS lo FROM mengantar_invoice_mirror WHERE status IS NULL OR status NOT IN ('statusCleared','statusExpired','statusFailed')").one().lo
        mark = new Date((lo ?? now) - 5 * 60_000).toISOString()
      }
      // `seen`: the newest change read so far in an unfinished pass (kept across runs, so a capped pass moves on).
      let last = cursor && seen !== null ? seen : Date.parse(mark)
      do {
        // Every change counts here (each paid batch too): 100 a page, up to 10 pages a run.
        const page = await client.invoices({ cursor, size: 100, updatedSince: mark })
        topBalance = roundIdr(page.balance) ?? topBalance
        result.pages++
        host.storage.transactionSync(() => {
          for (const item of page.data) {
            tallyInvoice(result, applyInvoice(sql, item as Record<string, unknown>, now))
            const t = Date.parse(String((item as { updatedAt?: unknown; createdAt?: unknown }).updatedAt ?? (item as { createdAt?: unknown }).createdAt ?? ""))
            if (Number.isFinite(t) && t > last) last = t
          }
        })
        cursor = page.nextCursor || null
      } while (cursor && result.pages < 10)
      result.capped = !!cursor
      const next = cursor ? { updatedSince: mark, seen: new Date(last).toISOString() } : { updatedSince: new Date(Math.max(Date.parse(mark), last - 5 * 60_000)).toISOString() }
      sql.exec("UPDATE finance_sync_state SET last_pending_rescan_at = ?, rescan_cursor = ?, rescan_range = ? WHERE id = 1", now, cursor, JSON.stringify(next))
    } else {
      // Newest first until a fully known final page; then, with the remaining page budget, continue an unfinished
      // backfill from the stored cursor (a capped history is completed over the next runs, never orphaned).
      // The place to continue is saved with each page: a page that fails later never orphans the older history.
      const readPage = async (cursor: string | null, resumeAt: (next: string | null, hasNew: boolean) => string | null) => {
        const page = await client.invoices({ cursor, size: 50 })
        topBalance = roundIdr(page.balance) ?? topBalance
        result.pages++
        let allKnownFinal = page.data.length > 0
        let hasNew = false
        host.storage.transactionSync(() => {
          for (const item of page.data) {
            const prior = sql.exec<{ status: string | null }>("SELECT status FROM mengantar_invoice_mirror WHERE invoice_id = ?", String((item as { _id?: string })._id ?? "")).toArray()[0]
            const o = applyInvoice(sql, item as Record<string, unknown>, now)
            tallyInvoice(result, o)
            if (!prior) hasNew = true
            if (!prior || !FINAL_STATUSES.has(prior.status ?? "")) allKnownFinal = false
          }
          sql.exec("UPDATE finance_sync_state SET backfill_cursor = ? WHERE id = 1", resumeAt(page.nextCursor || null, hasNew))
        })
        return { next: page.nextCursor || null, allKnownFinal }
      }
      let cursor: string | null = null
      const st = sql.exec<{ c: string | null; ok: number | null }>("SELECT backfill_cursor AS c, last_ok_at AS ok FROM finance_sync_state WHERE id = 1").one()
      let backfill = st.c
      // History complete before this run: a catch-up interrupted now may later stop at the first fully known page
      // instead of reading the whole history again. The key names the saved cursor this holds for.
      const kv = host.storage.kv
      // After a refused cursor (below) the whole history is walked again: no stop at known rows, no catch-up shortcut.
      const restart = kv.get("finance_restart") === true
      const complete = !restart && st.c === null && st.ok !== null
      for (;;) {
        // Only a page with unseen rows moves the saved place up; it then also covers any older unfinished backfill.
        const r = await readPage(cursor, (next, hasNew) => {
          if (!hasNew || !next) return backfill
          if (complete) kv.put("finance_catch_up", next)
          return next
        })
        cursor = r.next
        // Read to the last page: this run covered the whole history, so no older place to continue is left.
        if (!cursor) backfill = null
        if (!cursor || (r.allKnownFinal && !restart)) break
        if (result.pages >= 5) {
          backfill = cursor
          break
        }
      }
      // The walk now ends, or goes on from a cursor of this run. The flag goes together with the place to continue: a
      // run cut right here never leaves a finished restart next to a cursor from before it.
      host.storage.transactionSync(() => {
        if (restart) kv.delete("finance_restart")
        sql.exec("UPDATE finance_sync_state SET backfill_cursor = ? WHERE id = 1", backfill)
      })
      while (backfill && result.pages < 5) {
        const catchUp = kv.get("finance_catch_up") === backfill
        const r = await readPage(backfill, (next) => {
          if (catchUp && next) kv.put("finance_catch_up", next)
          return next
        })
        backfill = catchUp && r.allKnownFinal ? null : r.next
      }
      if (!backfill) kv.delete("finance_catch_up")
      result.capped = !!backfill
      sql.exec("UPDATE finance_sync_state SET backfill_cursor = ? WHERE id = 1", backfill)
    }
    const settled = host.storage.transactionSync(() => {
      rematchStored(sql, now)
      const b = settleBalance(sql, now)
      // Mengantar's own current balance first; a row's `balanceAmount` is the balance after that row and may be missing.
      // A balance read on demand while this run was paging is newer than the one this run started with.
      const readSince = (host.storage.kv.get<number>("balance_read_at") ?? 0) > now
      const finalBalance = readSince ? host.knownBalance().idr : (topBalance ?? b.balance)
      if (finalBalance !== null) sql.exec("UPDATE mengantar_connections SET synced_balance_idr = ?, last_invoice_synced_at = ?, last_sync_status = 'ok'", finalBalance, now)
      else sql.exec("UPDATE mengantar_connections SET last_invoice_synced_at = ?, last_sync_status = 'ok'", now)
      if (result.capped) sql.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, detail, created_at) VALUES (?, 'sync', 'balance_gap', '', 'Mutasi terlalu banyak untuk satu kali sinkronisasi; sisanya diperiksa pada sinkronisasi berikutnya.', ?) ON CONFLICT(invoice_id, kind, shipment_slug) DO UPDATE SET resolved_at = NULL", crypto.randomUUID(), now)
      else if (trigger !== "pending_rescan") sql.exec("UPDATE finance_discrepancies SET resolved_at = ? WHERE invoice_id = 'sync' AND resolved_at IS NULL", now)
      // A later run that links an earlier unmatched row (or a now-consistent balance) closes the old flag.
      sql.exec(
        `UPDATE finance_discrepancies SET resolved_at = ?1 WHERE resolved_at IS NULL AND kind = 'unmatched' AND invoice_id IN (SELECT invoice_id FROM mengantar_invoice_mirror WHERE link_state = 'linked')`,
        now,
      )
      sql.exec("UPDATE finance_sync_state SET running_since = NULL, last_ok_at = ?, last_pages = ?, last_error = NULL WHERE id = 1", now, result.pages)
      settleWaiting(sql, "claim_waiting") // a refund also pays a claim that was never marked as sent
      return { balance: finalBalance, gaps: b.gaps }
    })
    result.balance = settled.balance
    result.gaps = settled.gaps
  } catch (err) {
    result.error = err instanceof Error ? err.message.slice(0, 160) : "sync failed"
    // Any other 403 (IP_NOT_ALLOWED) has another cause and must not spend the tenant's 6 h heal slot.
    if (isKeyRejected(err)) result.keyRejected = true
    sql.exec("UPDATE finance_sync_state SET running_since = NULL, last_error = ? WHERE id = 1", result.error)
    // A refused cursor must not wedge the daily pass: the next one restarts from the same mark.
    if (trigger === "pending_rescan" && err instanceof MengantarError && err.status === 400) sql.exec("UPDATE finance_sync_state SET rescan_cursor = NULL WHERE id = 1")
    // Nor the regular one: a history cursor Mengantar no longer knows (docs "Get Invoices and Balance", error
    // responses: 400 `Invalid cursor…`, no `code`; how long a cursor lives is not documented) is dropped, and the next
    // run reads the history again from the newest row. `applyInvoice` sets amounts, so a second read adds nothing.
    // Any other 400 keeps the saved place.
    else if (trigger !== "pending_rescan" && isRefusedCursor(err)) {
      host.storage.transactionSync(() => {
        sql.exec("UPDATE finance_sync_state SET backfill_cursor = NULL WHERE id = 1")
        sql.exec("INSERT INTO finance_discrepancies (id, invoice_id, kind, shipment_slug, detail, created_at) VALUES (?, 'sync', 'balance_gap', '', 'Riwayat mutasi dibaca ulang dari awal; sisanya diperiksa pada sinkronisasi berikutnya.', ?) ON CONFLICT(invoice_id, kind, shipment_slug) DO UPDATE SET resolved_at = NULL, detail = excluded.detail", crypto.randomUUID(), now)
        host.storage.kv.delete("finance_catch_up")
        host.storage.kv.put("finance_restart", true)
      })
    }
    sql.exec("UPDATE mengantar_connections SET last_sync_status = 'error'")
  }
  if (!result.error) result.recovery = await recoverUnpaid(host, tenantId, Date.now())
  await host.armOutbox()
  return result
}

/** Mengantar's documented answer to a `cursor` it does not recognise: HTTP 400, no `code`, this message. */
const isRefusedCursor = (err: unknown): boolean => err instanceof MengantarError && err.kind === "http" && err.status === 400 && /^invalid cursor\b/i.test(err.message)

function tallyInvoice(r: FinanceRun, o: ReturnType<typeof applyInvoice>): void {
  if (!o) return
  r.rows++
  if (o.isNew) r.newRows++
  r.linked += o.linked
  r.unlinked += o.unlinked
}
