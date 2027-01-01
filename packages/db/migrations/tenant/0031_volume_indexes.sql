-- TASK-912: a gerai with hundreds of thousands of parcels. The key of `shipments` starts with `tenant_id`, which is the
-- same in the whole object, so a lookup by `slug` alone read every row: each payment, resi, print and courier update.
-- SQLite has no statistics here and takes an equality before a range: `ISSUED_WHERE` therefore keeps `dispatch_state`
-- away from the planner (`+`), so a period is read by `issued_at`.
CREATE UNIQUE INDEX IF NOT EXISTS shipments_slug ON shipments(slug);
CREATE INDEX IF NOT EXISTS shipments_issued ON shipments(issued_at) WHERE issued_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS shipments_dispatch ON shipments(dispatch_state, provider_status);
CREATE INDEX IF NOT EXISTS shipments_status ON shipments(status, dispatch_state);
CREATE INDEX IF NOT EXISTS shipments_created ON shipments(created_at, slug);
CREATE INDEX IF NOT EXISTS shipments_batch ON shipments(mengantar_batch_object_id) WHERE mengantar_batch_object_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS shipments_bulk ON shipments(bulk_batch_id) WHERE bulk_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS shipments_awb_upper ON shipments(UPPER(awb_number));
-- The condition is word for word that of `pollCandidates`; SQLite uses a partial index only then.
CREATE INDEX IF NOT EXISTS shipments_poll ON shipments(COALESCE(last_polled_at, 0)) WHERE (status NOT IN ('delivered','cancelled','lost','rts_returned_to_sender','draft','issuing_in_flight','reconciliation_needed','provider_unpaid_hold') OR (dispatch_state = 'cancel_unknown' AND (awb_number IS NULL OR status != 'cancelled'))) AND (awb_number IS NOT NULL OR mengantar_order_code IS NOT NULL);
CREATE INDEX IF NOT EXISTS dispatch_journal_open ON dispatch_journal(op, updated_at) WHERE state IN ('in_flight','unknown');
CREATE INDEX IF NOT EXISTS counter_receipts_created ON counter_receipts(created_at);
