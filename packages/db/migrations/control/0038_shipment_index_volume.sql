-- TASK-912: Super Admin reads `shipment_index` of all gerai by day and by waiting status; without these every read is the whole table.
CREATE INDEX IF NOT EXISTS shipment_index_created ON shipment_index(created_at, tenant_id);
CREATE INDEX IF NOT EXISTS shipment_index_waiting ON shipment_index(tenant_id, status, updated_at) WHERE status IN ('reconciliation_needed','provider_unpaid_hold','issuing_in_flight');
