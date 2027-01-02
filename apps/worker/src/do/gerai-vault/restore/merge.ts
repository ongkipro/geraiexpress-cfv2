// Repair after a point-in-time restore: puts back, from the verified pre-restore snapshot, what the gerai did with the
// outside world after the restore point. The restored value wins everywhere else.
//
// A row is taken from the snapshot only when a record of its own proves it: a provider call (`dispatch_journal`), a
// counter receipt, a new INV, a pickup or return scan, a local cancel. Rows that merely differ keep their restored value
// (that is what the restore was for) and are counted for review. Synchronous: the caller runs it in one transaction, and
// nothing here calls Mengantar.
import { readSitus } from "@gx/domain/situs"
import { enqueueOutbox } from "../core/outbox"
import { publishIndex, readShipment } from "../status"
import { b64Cell, type Cell, type TableDump } from "../backup"
import { withdrawRisk, wipeContact } from "../contacts/erase"

type Row = Record<string, Cell>
type IndexRow = { slug: string; awb_number: string | null; courier_code: string | null; status: string; version: number }
export type MergeInput = {
  snapshot: SnapshotDiff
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

/** Tables the merge puts back or replaces as a whole: small, or without a row that proves itself. */
const WHOLE = new Set(["pickup_batches", "pickup_batch_items", "return_intakes", "shipment_claims", "api_key_spend", "masking_usage", "minisite_drafts", "bulk_import_batches", "mengantar_connections"])

/**
 * The snapshot's rows that this object does not hold exactly the same, filled row by row while the file is read. Most
 * rows are older than the restore point and equal, so a large gerai fits in memory. Filled before the merge changes
 * anything: a row that is left out is the live one.
 */
export class SnapshotDiff {
  readonly tables: Record<string, TableDump> = {}
  /** INV of every shipment in the snapshot, equal or not. */
  readonly slugs = new Set<string>()
  /** Row numbers of every Paket Massal in the snapshot, equal or not. */
  readonly bulkRows = new Map<string, Set<number>>()
  /** Primary key per table; `null`: the object has no such table (some are made on first use). */
  private readonly keys = new Map<string, string[] | null>()
  constructor(private readonly sql: SqlStorage) {}

  add(table: string, columns: string[], cells: Cell[]): void {
    const t = (this.tables[table] ??= { columns, rows: [] })
    const value = (c: string) => cells[columns.indexOf(c)]
    if (table === "shipments") this.slugs.add(String(value("slug")))
    if (table === "bulk_import_rows") {
      const batch = String(value("batch_id"))
      if (!this.bulkRows.has(batch)) this.bulkRows.set(batch, new Set())
      this.bulkRows.get(batch)!.add(Number(value("row_no")))
    }
    if (WHOLE.has(table) || !this.isLive(table, columns, cells)) t.rows.push(cells)
  }

  /** The object holds exactly this row now (compared over the snapshot's columns). */
  isLive(table: string, columns: string[], cells: Cell[]): boolean {
    let key = this.keys.get(table)
    if (key === undefined) {
      const info = this.sql.exec<{ name: string; pk: number }>(`PRAGMA table_info(${q(table)})`).toArray()
      const pk = info.filter((c) => c.pk > 0).map((c) => c.name)
      key = !info.length ? null : pk.length ? pk : columns
      this.keys.set(table, key)
    }
    if (key === null) return false
    const want = JSON.stringify(cells)
    // `=` for a real key, so that SQLite takes its unique index; a table without one is compared over every column.
    const where = key.map((c) => `${q(c)} ${key === columns ? "IS" : "="} ?`).join(" AND ")
    const at = key.map((c) => cells[columns.indexOf(c)] as SqlStorageValue)
    return [...this.sql.exec(`SELECT ${columns.map(q).join(", ")} FROM ${q(table)} WHERE ${where}`, ...at).raw()].some((r) => JSON.stringify(r.map(b64Cell)) === want)
  }
}

const bulkKey = (r: Row) => `${String(r.batch_id)}|${String(r.row_no)}`
const byBulkRow = (rows: Row[]) => new Map(rows.map((r) => [bulkKey(r), r]))
const text = (v: Cell | undefined) => (typeof v === "string" ? v : null)

export function mergeSnapshot(sql: SqlStorage, input: MergeInput, now: number): { report: MergeReport; readBack: string[] } {
  const snap = (table: string): Row[] => {
    const t = input.snapshot.tables[table]
    return t ? t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i] ?? null]))) : []
  }
  const live = (table: string, key: string, value: Cell | undefined) => (sql.exec(`SELECT * FROM ${q(table)} WHERE ${q(key)} = ?`, value as SqlStorageValue).toArray() as unknown as Row[])[0]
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
    const rows = snap(table).filter((r) => !live(table, key, r[key]) && only(r))
    insert(table, rows)
    return rows
  }

  const sShip = byKey(snap("shipments"), "slug")
  /** The restored row of every INV that differs, as it was before the merge. One pass: INV alone has no index. */
  const rShip = new Map<string, Row>()
  for (const r of sql.exec("SELECT * FROM shipments") as Iterable<unknown> as Iterable<Row>) if (sShip.has(String(r.slug))) rShip.set(String(r.slug), r)
  const taken = new Set<string>()
  const readBack = new Set<string>()

  // 1. Provider calls. The snapshot's journal is the later one; its rows also keep every idempotency key taken, so the
  //    next attempt number of an INV is past every key Mengantar may still remember.
  const calls = snap("dispatch_journal").filter((j) => {
    const r = live("dispatch_journal", "idempotency_key", j.idempotency_key)
    return !r || !same(j, r)
  })
  take("dispatch_journal", "idempotency_key", calls)
  for (const j of calls) {
    const slug = String(j.slug)
    taken.add(slug)
    readBack.add(slug)
    report.providerCalls.push(`${slug} ${String(j.op)} ${String(j.state)}`)
  }

  // 2. Counter money: Mengantar cannot give these back. A receipt never changes, so a differing one is not overwritten.
  report.receiptsToReview = [
    ...new Set(
      snap("counter_receipts")
        .filter((s) => {
          const r = live("counter_receipts", "id", s.id)
          return !!r && !same(s, r)
        })
        .map((r) => String(r.shipment_slug)),
    ),
  ]
  report.receipts = missing("counter_receipts", "id").map((r) => String(r.shipment_slug))
  for (const s of report.receipts) taken.add(s)
  take(
    "cashier_shifts",
    "id",
    snap("cashier_shifts").filter((s) => {
      const r = live("cashier_shifts", "id", s.id)
      return !r || (r.state === "open" && s.state === "closed")
    }),
  )

  // 3. INV numbers, parcels in hand, and daily limits (never loosened by the restore).
  missing("inv_slugs", "slug")
  for (const s of snap("return_intakes")) {
    const r = live("return_intakes", "slug", s.slug)
    if (!r || !same(s, r)) taken.add(String(s.slug))
  }
  // One INV can stand on several manifests: on the old one its line is taken back (`undone_at`, spec 04 §1.8).
  for (const s of snap("pickup_batch_items")) {
    const r = (sql.exec("SELECT * FROM pickup_batch_items WHERE batch_id = ? AND slug = ?", s.batch_id as string, s.slug as string).toArray() as unknown as Row[])[0]
    if (!r || !same(s, r)) taken.add(String(s.slug))
  }
  // A manifest closed after the restore point moved every parcel on it.
  const closed = new Set(snap("pickup_batches").filter((b) => b.status !== "open" && live("pickup_batches", "id", b.id)?.status !== b.status).map((b) => String(b.id)))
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
  // Equal in both copies, but with a record of its own: its restored row is the snapshot's.
  for (const slug of taken) {
    if (sShip.has(slug) || !input.snapshot.slugs.has(slug)) continue
    const r = live("shipments", "slug", slug)!
    sShip.set(slug, r)
    rShip.set(slug, r)
  }
  const invs = [...taken].map((slug) => sShip.get(slug)).filter((r): r is Row => !!r)
  take("shipments", "slug", invs)
  report.invs = invs.map((s) => String(s.slug))
  report.reappeared = sql.exec<{ slug: string }>("SELECT slug FROM shipments").toArray().map((r) => r.slug).filter((slug) => !input.snapshot.slugs.has(slug))
  const kept = [...sShip].filter(([slug, s]) => !taken.has(slug) && !same(s, rShip.get(slug)!)).length
  if (kept) report.keptRestored.shipments = kept

  // What a member put away after the restore point stays put away, and a ticket brought back stays back (`handled_at` is
  // the snapshot's, also when empty); both only hide while Mengantar still says the same.
  for (const [slug, s] of sShip) if (s.return_closed_elsewhere_at != null) sql.exec("UPDATE shipments SET return_closed_elsewhere_at = ? WHERE slug = ? AND return_closed_elsewhere_at IS NULL", s.return_closed_elsewhere_at as number, slug)
  for (const m of snap("mengantar_tickets")) if (m.handled_at !== undefined) sql.exec("UPDATE mengantar_tickets SET handled_at = ? WHERE ticket_id = ?", m.handled_at as number | null, m.ticket_id as string)

  // 5. What the copied INVs refer to.
  const refs = (c: string) => new Set(invs.map((s) => text(s[c])).filter((v): v is string => !!v))
  missing("quote_snapshots", "id", (r) => taken.has(String(r.shipment_slug)))
  const senders = refs("sender_contact_id")
  const recipients = refs("recipient_contact_id")
  missing("sender_contacts", "id", (r) => senders.has(String(r.id)))
  // A recipient copied whole brings its COD counters along.
  const newRecipients = new Set(missing("recipient_contacts", "id", (r) => recipients.has(String(r.id))).map((r) => String(r.id)))
  // Personal data erased after the restore point stays erased (spec 05 §5).
  for (const r of snap("sender_contacts")) if (r.true_phone === "") wipeContact(sql, "sender", String(r.id), Number(r.updated_at))
  for (const r of snap("recipient_contacts")) if (r.phone === "") wipeContact(sql, "recipient", String(r.id), Number(r.updated_at))
  const outlets = refs("outlet_id")
  const hasDefault = sql.exec("SELECT 1 FROM tenant_outlets WHERE is_default = 1").toArray().length > 0
  for (const o of missing("tenant_outlets", "id", (r) => outlets.has(String(r.id)))) if (hasDefault) sql.exec("UPDATE tenant_outlets SET is_default = 0 WHERE id = ?", String(o.id))
  missing("shipment_events", "event_key", (r) => taken.has(String(r.slug)))
  take("minisite_drafts", "slug", snap("minisite_drafts").filter((d) => taken.has(String(d.slug))))
  // Pre-bookings made since: the customer holds the QR and nobody at the gerai has seen it yet.
  missing("minisite_drafts", "slug")
  // A Paket Massal whose rows became INVs after the restore point must not offer the same rows again.
  const inSnapshot = (r: Row) => input.snapshot.bulkRows.get(String(r.batch_id))?.has(Number(r.row_no)) ?? false
  const bulk = byBulkRow(snap("bulk_import_rows"))
  const batches = new Set<string>()
  for (const r of bulk.values()) {
    const was = sql.exec("SELECT shipment_slug, dispatch_attempted_at FROM bulk_import_rows WHERE batch_id = ? AND row_no = ?", r.batch_id as string, r.row_no as number).toArray()[0]
    if (taken.has(String(r.shipment_slug)) || (!!r.shipment_slug && r.shipment_slug !== (was?.shipment_slug ?? null)) || (r.dispatch_attempted_at !== null && !was?.dispatch_attempted_at)) batches.add(String(r.batch_id))
  }
  // A row that is equal in both copies is only here.
  for (const slug of taken) for (const r of sql.exec("SELECT batch_id, row_no FROM bulk_import_rows WHERE shipment_slug = ?", slug).toArray() as unknown as Row[]) if (inSnapshot(r) && !bulk.has(bulkKey(r))) batches.add(String(r.batch_id))
  take("bulk_import_batches", "id", snap("bulk_import_batches").filter((b) => batches.has(String(b.id))))
  for (const b of batches) {
    const equal = (sql.exec("SELECT * FROM bulk_import_rows WHERE batch_id = ?", b).toArray() as unknown as Row[]).filter((r) => inSnapshot(r) && !bulk.has(bulkKey(r)))
    sql.exec("DELETE FROM bulk_import_rows WHERE batch_id = ?", b)
    insert("bulk_import_rows", [...equal, ...[...bulk.values()].filter((r) => r.batch_id === b)])
  }

  // 6. Evidence, uploaded files, undelivered webhooks, and the current Mengantar key and webhook address.
  missing("audit_logs", "id")
  missing("media_objects", "id")
  // A number marked as spam since stays marked.
  missing("booking_numbers", "phone_hash")
  for (const r of snap("booking_numbers"))
    if (r.blocked_until !== null) sql.exec("UPDATE booking_numbers SET blocked_until = ?1, blocked_by = ?2 WHERE phone_hash = ?3 AND COALESCE(blocked_until, 0) < ?1", Number(r.blocked_until), r.blocked_by as string | null, String(r.phone_hash))
  // `Tampilkan gerai saya` switched off since stays off: a restore never puts a gerai back on the map (DEC-416). The
  // restored copy may have no row yet, and no row means shown.
  for (const r of snap("situs_settings"))
    if (!readSitus(text(r.config_json)).listed)
      sql.exec(`INSERT INTO situs_settings (id, tenant_id, config_json, updated_at) VALUES (1, ?1, '{"listed":false,"listedByOwner":true}', ?2)
        ON CONFLICT(id) DO UPDATE SET config_json = json_set(config_json, '$.listed', json('false'), '$.listedByOwner', json('true'))`, String(r.tenant_id), now)
  missing("webhook_inbox", "event_key", (r) => r.state === "received")
  // A customer display closed after the restore point must not open again; the counter opens a new one.
  sql.exec("UPDATE customer_display_sessions SET revoked_at = ? WHERE revoked_at IS NULL", now)
  sql.exec("DELETE FROM mengantar_connections")
  insert("mengantar_connections", snap("mengantar_connections"))

  // What was rolled back and stays so. The other tables are handled row by row above or are the object's own bookkeeping.
  const HANDLED = new Set(["dispatch_journal", "counter_receipts", "pickup_batches", "pickup_batch_items", "return_intakes", "shipment_claims", "api_key_spend", "masking_usage", "outbox", "vault_timers", "vault_rate", "schema_version", "vault_identity", "customer_display_sessions", "shipments"])
  for (const [t, dump] of Object.entries(input.snapshot.tables)) {
    if (HANDLED.has(t)) continue
    const n = dump.rows.filter((r) => !input.snapshot.isLive(t, dump.columns, r)).length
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
  // One pass over the table: a lookup by INV alone has no index.
  for (const s of sql.exec<{ slug: string; awb_number: string | null; courier_code: string | null; status: string; index_version: number }>("SELECT slug, awb_number, courier_code, status, index_version FROM shipments").toArray()) {
    const { slug } = s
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
  const published = new Set<string>()
  for (const [phone, d] of input.risk) {
    const r = sql.exec<{ id: string | null; d: number; t: number; v: number }>("SELECT MIN(id) AS id, COALESCE(SUM(cod_delivered_count), 0) AS d, COALESCE(SUM(cod_rts_count), 0) AS t, COALESCE(SUM(risk_version), 0) AS v FROM recipient_contacts WHERE phone = ?", phone).one()
    // No contact has this phone any more: erased since, or only made (or changed to it) after the restore point. Its row
    // would outlive every later erasure, and the restored outbox may still hold a count of it.
    if (r.id === null) withdrawRisk(sql, d.hmac, d.version, now)
    if (r.id === null || (r.v === 0 && d.version === 0)) continue
    // The per-phone version is the sum of its rows (contacts/`publishRisk`), so one row carries the lift.
    const version = Math.max(r.v, d.version) + 1
    sql.exec("UPDATE recipient_contacts SET risk_version = risk_version + ? WHERE id = ?", version - r.v, r.id)
    // What the restored outbox still holds for this phone is older; a removal among it would delete these counts.
    sql.exec("DELETE FROM outbox WHERE topic = 'recipient_risk_index' AND entity_key = ?", d.hmac)
    enqueueOutbox(sql, "recipient_risk_index", d.hmac, version, { delivered_count: r.d, rts_count: r.t, last_event_at: d.lastEventAt }, now)
    published.add(d.hmac)
  }
  // An erasure D1 has not heard of yet. The phone may be unknown to `input.risk`: it is wiped in the snapshot, and the
  // restored data may lie before its first COD outcome, or before the contact. The snapshot's outbox names it by HMAC.
  for (const o of snap("outbox")) {
    if (o.topic !== "recipient_risk_index" || published.has(String(o.entity_key)) || (JSON.parse(String(o.payload_json)) as { erased?: boolean }).erased !== true) continue
    withdrawRisk(sql, String(o.entity_key), Number(o.version), now)
  }
  for (const { day, stats } of input.daily) enqueueOutbox(sql, "tenant_daily_stats", day, now, { ...stats(), updated_at: now }, now)

  return { report, readBack: [...readBack] }
}
