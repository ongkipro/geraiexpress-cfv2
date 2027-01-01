### R2 Independent Review — TASK-912

#### Refutation & R1 Disposition Check
- **R1 #1, #3, #4, #5, #6, #7:** Answered cleanly.
  - **`+` in `ISSUED_WHERE` (`apps/worker/src/do/gerai-vault/listing/index.ts:33`):** Semantically valid in SQLite. Unary `+` is a value no-op (does not coerce TEXT to numeric), strips column affinity without altering TEXT-to-TEXT comparison against `'issued'`/`'provider_unpaid_hold'`, binds tighter than `IN`/`AND`, and reliably disqualifies `shipments_dispatch` so period reads use `shipments_issued(issued_at)`.
  - **`shipments_poll` (`packages/db/migrations/tenant/0031_volume_indexes.sql:14`):** Predicate matches `pollCandidates` verbatim (identical boolean tree and `COALESCE(last_polled_at, 0)` key), excludes terminal/draft states so index size stays bounded by active parcels, and drift is caught by `pollStatus` in `scan.test.ts:52-53`.
  - **Index set (`0031_volume_indexes.sql`, `0038_shipment_index_volume.sql`, `packages/db/src/tenant.ts:33,72`):** `IF NOT EXISTS` is present on all tenant and D1 indexes; `shipments_slug` as `UNIQUE` is safe given `(tenant_id, slug)` PK inside a single-tenant `GeraiVaultDO`; keeping `UPPER(awb_number)` non-partial is correct for SQLite's partial-index theorem prover.
  - **`volume.test.ts:67-71`:** Creates 3 distinct parcels, pays each (checking HTTP 200), and dispatches each once (checking HTTP 200), fixing R1 #3.
- **R1 #2 (`apps/worker/test/load/scan.test.ts`):** Not fully fixed — one concrete defect remains.

---

#### Remaining Defect

1. **`scan.test.ts` never runs `EXPLAIN QUERY PLAN` on standalone `shipment_events` or `quote_snapshots` queries, and misses aliases other than `s`/`j`**
   - **Evidence:** `apps/worker/test/load/scan.test.ts:18` vs `apps/worker/test/load/scan.test.ts:23`
     - Line 18 pre-filters queries with:
       `/^\s*(SELECT|UPDATE|DELETE|WITH)/i.test(q) && /shipments|counter_receipts|dispatch_journal/.test(q)`
     - Line 23 checks `EXPLAIN QUERY PLAN` output for five tables + two aliases:
       `/^SCAN (shipments|shipment_events|quote_snapshots|counter_receipts|dispatch_journal|s|j)\b/`
   - **Failing scenarios:**
     1. **Unchecked tables (`shipment_events`, `quote_snapshots`):** The disposition claims *"any `SCAN` of five tables counts"*, and `volume.test.ts:51` seeds `shipment_events` at 4× the size of `shipments` (1.2M rows) and `quote_snapshots` at 1× (300k rows). However, any standalone query on `shipment_events` (e.g., `SELECT ... FROM shipment_events WHERE slug = ?` in `minisiteTrack`/`trackLookup`, or dedup lookups on `webhook`) or `quote_snapshots` (e.g., `SELECT ... FROM quote_snapshots WHERE shipment_slug = ?`) that does not mention `shipments`, `counter_receipts`, or `dispatch_journal` fails the regex at line 18, skips `EXPLAIN QUERY PLAN` completely, and lets `SCAN shipment_events` / `SCAN quote_snapshots` pass undetected.
     2. **Unmatched aliases:** Because SQLite 3.36+ prints `SCAN <alias>` without the base table name, a query such as `SELECT ... FROM counter_receipts r WHERE ...` (or `shipment_events e` / `quote_snapshots q`) without a usable index passes line 18 (once all five tables are included) and emits `SCAN r` / `SCAN e` / `SCAN q`, which line 23 silently ignores because only `s|j` are listed.
   - **Fix:** Add `shipment_events|quote_snapshots` to the line 18 regex, and on line 23 either match aliases extracted from the statement's `FROM`/`JOIN` clauses for those five tables or match any `^SCAN ` except explicitly allowlisted non-table/small-table/partial-index entries (`CONSTANT ROW`, `SUBQUERY`, `shipments_poll`, and any small single-row config tables).

REQUEST_CHANGES
