// Repair after a point-in-time restore: puts back, from the verified pre-restore snapshot, what the gerai did with the
// outside world after the restore point. The restored value wins everywhere else.
//
// A row is taken from the snapshot only when a record of its own proves it: a provider call (`dispatch_journal`), a
// counter receipt, a new INV, a pickup or return scan, a local cancel. Rows that merely differ keep their restored value
// (that is what the restore was for) and are counted for review. Synchronous: the caller runs it in one transaction, and
// nothing here calls Mengantar.
import { enqueueOutbox } from "../core/outbox"
import { publishIndex, readShipment } from "../status"
import type { Cell, TableDump } from "../backup"
import { contactPhone, withdrawRisk, wipeContact } from "../contacts/erase"

type Row = Record<string, Cell>
type IndexRow = { slug: string; awb_number: string | null; courier_code: string | null; status: string; version: number }
export type MergeInput = {
  snapshot: Record<string, TableDump>
  /** D1 `shipment_index` of this gerai. */
  index: IndexRow[]
  /** D1 `recipient_risk_index` versions of this gerai by phone, and the phone's HMAC. */
  risk: Map<string, { hmac: string; version: number; lastEventAt: number }>
  /** Daily figures to push again: every WIB day from the restore point to today. */
  daily: Array<{ day: string; stats: () => Record<string, number> }>
  codOutcomeOf: (status: string | null) => "delivered" | "rts" | null
  recordCodOutcome: (recipientId: string, outcome: "delivered" | "rts") => void
}
export type MergeReport = {
  /** Rows put back from the snapshot, per table. */
  copied: Record<string, number>
  /** INV rows taken from the snapshot. */
  invs: string[]
  /** Provider calls made after the restore point, as `INV operation state`. */
  providerCalls: string[]
  /** INV of every counter receipt put back. */
  receipts: string[]
  /** INV whose receipt differs between the two copies: the restored receipt is kept, a person must look. */
  receiptsToReview: string[]
  /** Rows that differ and kept their restored value, per table. */
  keptRestored: Record<string, number>
  /** INV that only the restored data has (they were gone before the restore). */
  reappeared: string[]
  /** `shipment_index` rows published again. */
  republished: number
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`
const text = (v: Cell | undefined) => (typeof v === "string" ? v : null)

export function mergeSnapshot(sql: SqlStorage, input: MergeInput, now: number): { report: MergeReport; readBack: string[] } {
  const snap = (table: string): Row[] => {
    const t = input.snapshot[table]
    return t ? t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i] ?? null]))) : []
  }
  const live = (table: string): Row[] => sql.exec(`SELECT * FROM ${q(table)}`).toArray() as unknown as Row[]
  const byKey = (rows: Row[], key: string) => new Map(rows.map((r) => [String(r[key]), r]))
  // Compared over the snapshot's columns: a column added since then has only its default in the restored row.
  const same = (a: Row, b: Row) => Object.keys(a).every((c) => JSON.stringify(a[c]) === JSON.stringify(b[c] ?? null))
  const report: MergeReport = { copied: {}, invs: [], providerCalls: [], receipts: [], receiptsToReview: [], keptRestored: {}, reappeared: [], republished: 0 }
  const insert = (table: string, rows: Row[]) => {
    for (const r of rows) {
      const cols = Object.keys(r)
      sql.exec(`INSERT INTO ${q(table)} (${cols.map(q).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => r[c] as SqlStorageValue))
    }
    if (rows.length) report.copied[table] = (report.copied[table] ?? 0) + rows.length
  }
  /** Snapshot rows replace the restored rows with the same key. Deleted first, all of them: unique indexes may move. */
  const take = (table: string, key: string, rows: Row[]) => {
    for (const r of rows) sql.exec(`DELETE FROM ${q(table)} WHERE ${q(key)} = ?`, r[key] as SqlStorageValue)
    insert(table, rows)
  }
  const missing = (table: string, key: string, only: (r: Row) => boolean = () => true) => {
    const have = byKey(live(table), key)
    const rows = snap(table).filter((r) => !have.has(String(r[key])) && only(r))
    insert(table, rows)
    return rows
  }

  const sShip = byKey(snap("shipments"), "slug")
  const rShip = byKey(live("shipments"), "slug")
  const taken = new Set<string>()
  const readBack = new Set<string>()

  // 1. Provider calls. The snapshot's journal is the later one; its rows also keep every idempotency key taken, so the
  //    next attempt number of an INV is past every key Mengantar may still remember.
  const rJournal = byKey(live("dispatch_journal"), "idempotency_key")
  const calls = snap("dispatch_journal").filter((j) => !rJournal.has(String(j.idempotency_key)) || !same(j, rJournal.get(String(j.idempotency_key))!))
  take("dispatch_journal", "idempotency_key", calls)
  for (const j of calls) {
    const slug = String(j.slug)
    taken.add(slug)
    readBack.add(slug)
    report.providerCalls.push(`${slug} ${String(j.op)} ${String(j.state)}`)
  }

  // 2. Counter money: Mengantar cannot give these back. A receipt never changes, so a differing one is not overwritten.
  const rReceipts = byKey(live("counter_receipts"), "id")
  report.receiptsToReview = [...new Set(snap("counter_receipts").filter((r) => rReceipts.has(String(r.id)) && !same(r, rReceipts.get(String(r.id))!)).map((r) => String(r.shipment_slug)))]
  report.receipts = missing("counter_receipts", "id").map((r) => String(r.shipment_slug))
  for (const s of report.receipts) taken.add(s)
  const rShifts = byKey(live("cashier_shifts"), "id")
  take("cashier_shifts", "id", snap("cashier_shifts").filter((s) => !rShifts.has(String(s.id)) || (rShifts.get(String(s.id))!.state === "open" && s.state === "closed")))

  // 3. INV numbers, parcels in hand, and daily limits (never loosened by the restore).
  missing("inv_slugs", "slug")
  for (const table of ["pickup_batch_items", "return_intakes"] as const) {
    const have = byKey(live(table), "slug")
    for (const r of snap(table)) if (!have.has(String(r.slug)) || !same(r, have.get(String(r.slug))!)) taken.add(String(r.slug))
  }
  // A manifest closed after the restore point moved every parcel on it.
  const rManifests = byKey(live("pickup_batches"), "id")
  const closed = new Set(snap("pickup_batches").filter((b) => b.status !== "open" && rManifests.get(String(b.id))?.status !== b.status).map((b) => String(b.id)))
  for (const i of snap("pickup_batch_items")) if (closed.has(String(i.batch_id))) taken.add(String(i.slug))
  // An item scanned out of a manifest after the restore point belongs to no manifest, so these two are the snapshot's.
  for (const table of ["pickup_batch_items", "pickup_batches", "api_key_spend", "masking_usage"]) {
    sql.exec(`DELETE FROM ${q(table)}`)
    insert(table, snap(table))
  }
  take("return_intakes", "slug", snap("return_intakes"))
  take("shipment_claims", "id", snap("shipment_claims"))

  // 4. INV rows.
  for (const [slug, s] of sShip) {
    const r = rShip.get(slug)
    if (!r) taken.add(slug)
    // Cancelled before it ever reached Mengantar: there is no provider call to show for it.
    else if (s.dispatch_state === "cancelled" && r.dispatch_state !== "cancelled" && !s.mengantar_order_code && !r.mengantar_order_code) taken.add(slug)
    // A provider fact without a call of its own (e.g. a batch paid together): the restored row stays, Mengantar decides.
    if (["dispatch_state", "awb_number", "mengantar_order_code"].some((c) => (r?.[c] ?? null) !== (s[c] ?? null))) readBack.add(slug)
  }
  const invs = [...taken].map((slug) => sShip.get(slug)).filter((r): r is Row => !!r)
  take("shipments", "slug", invs)
  report.invs = invs.map((s) => String(s.slug))
  report.reappeared = [...rShip.keys()].filter((slug) => !sShip.has(slug))
  const kept = [...sShip].filter(([slug, s]) => !taken.has(slug) && !same(s, rShip.get(slug)!)).length
  if (kept) report.keptRestored.shipments = kept

  // 5. What the copied INVs refer to.
  const refs = (c: string) => new Set(invs.map((s) => text(s[c])).filter((v): v is string => !!v))
  missing("quote_snapshots", "id", (r) => taken.has(String(r.shipment_slug)))
  const senders = refs("sender_contact_id")
  const recipients = refs("recipient_contact_id")
  missing("sender_contacts", "id", (r) => senders.has(String(r.id)))
  // A recipient copied whole brings its COD counters along.
  const newRecipients = new Set(missing("recipient_contacts", "id", (r) => recipients.has(String(r.id))).map((r) => String(r.id)))
  // Personal data erased after the restore point stays erased (spec 05 §5).
  const erasedPhones = new Set<string>()
  for (const r of snap("sender_contacts")) if (r.true_phone === "") wipeContact(sql, "sender", String(r.id), Number(r.updated_at))
  for (const r of snap("recipient_contacts")) {
    if (r.phone !== "") continue
    erasedPhones.add(contactPhone(sql, "recipient", String(r.id)) ?? "")
    wipeContact(sql, "recipient", String(r.id), Number(r.updated_at))
  }
  const outlets = refs("outlet_id")
  const hasDefault = sql.exec("SELECT 1 FROM tenant_outlets WHERE is_default = 1").toArray().length > 0
  for (const o of missing("tenant_outlets", "id", (r) => outlets.has(String(r.id)))) if (hasDefault) sql.exec("UPDATE tenant_outlets SET is_default = 0 WHERE id = ?", String(o.id))
  missing("shipment_events", "event_key", (r) => taken.has(String(r.slug)))
  take("minisite_drafts", "slug", snap("minisite_drafts").filter((d) => taken.has(String(d.slug))))
  // Pre-bookings made since: the customer holds the QR and nobody at the gerai has seen it yet.
  missing("minisite_drafts", "slug")
  // A Paket Massal whose rows became INVs after the restore point must not offer the same rows again.
  const rRows = new Map(live("bulk_import_rows").map((r) => [`${String(r.batch_id)}|${String(r.row_no)}`, r]))
  const batches = new Set(
    snap("bulk_import_rows")
      .filter((r) => {
        const was = rRows.get(`${String(r.batch_id)}|${String(r.row_no)}`)
        return taken.has(String(r.shipment_slug)) || (!!r.shipment_slug && r.shipment_slug !== (was?.shipment_slug ?? null)) || (r.dispatch_attempted_at !== null && !was?.dispatch_attempted_at)
      })
      .map((r) => String(r.batch_id)),
  )
  take("bulk_import_batches", "id", snap("bulk_import_batches").filter((b) => batches.has(String(b.id))))
  for (const b of batches) sql.exec("DELETE FROM bulk_import_rows WHERE batch_id = ?", b)
  insert("bulk_import_rows", snap("bulk_import_rows").filter((r) => batches.has(String(r.batch_id))))

  // 6. Evidence, uploaded files, undelivered webhooks, and the current Mengantar key and webhook address.
  missing("audit_logs", "id")
  missing("media_objects", "id")
  missing("webhook_inbox", "event_key", (r) => r.state === "received")
  // A customer display closed after the restore point must not open again; the counter opens a new one.
  sql.exec("UPDATE customer_display_sessions SET revoked_at = ? WHERE revoked_at IS NULL", now)
  sql.exec("DELETE FROM mengantar_connections")
  insert("mengantar_connections", snap("mengantar_connections"))

  // What was rolled back and stays so. The other tables are handled row by row above or are the object's own bookkeeping.
  const HANDLED = new Set(["dispatch_journal", "counter_receipts", "pickup_batches", "pickup_batch_items", "return_intakes", "shipment_claims", "api_key_spend", "masking_usage", "outbox", "vault_timers", "vault_rate", "schema_version", "vault_identity", "customer_display_sessions", "shipments"])
  for (const [t, dump] of Object.entries(input.snapshot)) {
    if (HANDLED.has(t)) continue
    const present = new Set(live(t).map((r) => JSON.stringify(dump.columns.map((c) => r[c] ?? null))))
    const n = dump.rows.filter((r) => !present.has(JSON.stringify(r))).length
    if (n) report.keptRestored[t] = n
  }

  // An INV without an order number whose create was answered or never settled may have an order at Mengantar.
  for (const r of sql.exec<{ slug: string }>("SELECT DISTINCT j.slug FROM dispatch_journal j JOIN shipments s ON s.slug = j.slug WHERE j.op = 'create_order' AND j.state != 'failed' AND s.mengantar_order_code IS NULL AND s.dispatch_state != 'cancelled'").toArray()) readBack.add(r.slug)

  // 7. COD outcomes that came with a copied INV count once for its recipient; every other INV is counted when polled.
  for (const s of invs) {
    const outcome = input.codOutcomeOf(text(s.status))
    if (outcome && s.recipient_contact_id && !newRecipients.has(String(s.recipient_contact_id)) && s.cod_fee_mode && s.cod_fee_mode !== "none" && !input.codOutcomeOf(text(rShip.get(String(s.slug))?.status))) input.recordCodOutcome(String(s.recipient_contact_id), outcome)
  }

  // 8. D1 copies: a row there is replaced only by a higher version, and it still holds the newer numbers.
  const d1 = new Map(input.index.map((r) => [r.slug, r]))
  for (const { slug } of sql.exec<{ slug: string }>("SELECT slug FROM shipments").toArray()) {
    const s = readShipment(sql, slug)!
    const i = d1.get(slug)
    const floor = Math.max(s.index_version, Number(sShip.get(slug)?.index_version ?? 0), i?.version ?? 0)
    if (i && i.awb_number === s.awb_number && i.courier_code === s.courier_code && i.status === s.status) {
      if (floor > s.index_version) sql.exec("UPDATE shipments SET index_version = ? WHERE slug = ?", floor, slug)
      continue
    }
    sql.exec("UPDATE shipments SET index_version = ? WHERE slug = ?", floor + 1, slug)
    publishIndex(sql, readShipment(sql, slug)!, now)
    report.republished++
  }
  for (const [phone, d] of input.risk) {
    const r = sql.exec<{ id: string | null; d: number; t: number; v: number }>("SELECT MIN(id) AS id, COALESCE(SUM(cod_delivered_count), 0) AS d, COALESCE(SUM(cod_rts_count), 0) AS t, COALESCE(SUM(risk_version), 0) AS v FROM recipient_contacts WHERE phone = ?", phone).one()
    // The restored outbox may still hold a count of a phone erased since.
    if (r.id === null && erasedPhones.has(phone)) withdrawRisk(sql, d.hmac, d.version, now)
    if (r.id === null || (r.v === 0 && d.version === 0)) continue
    // The per-phone version is the sum of its rows (contacts/`recordCodOutcome`), so one row carries the lift.
    const version = Math.max(r.v, d.version) + 1
    sql.exec("UPDATE recipient_contacts SET risk_version = risk_version + ? WHERE id = ?", version - r.v, r.id)
    enqueueOutbox(sql, "recipient_risk_index", d.hmac, version, { delivered_count: r.d, rts_count: r.t, last_event_at: d.lastEventAt }, now)
  }
  for (const { day, stats } of input.daily) enqueueOutbox(sql, "tenant_daily_stats", day, now, { ...stats(), updated_at: now }, now)

  return { report, readBack: [...readBack] }
}
