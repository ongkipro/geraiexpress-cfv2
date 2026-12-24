-- Restore of a real gerai (Durable Object point-in-time recovery, docs/runbooks/backups-and-restore.md). One row per
-- restore, kept in D1 because rolling the object back would also roll back anything it recorded about the restore.
-- While a row is not `released` the gerai is on hold; at most one such row per gerai. Expand-only.
CREATE TABLE tenant_restores (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  state TEXT NOT NULL CHECK (state IN ('holding','held','restoring','restored','repaired','undoing','undone','releasing','released')),
  prior_status TEXT NOT NULL CHECK (prior_status IN ('active','suspended')),  -- tenants.status before the hold
  reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,           -- Super Admin user id
  target_at INTEGER,                    -- restore point asked for
  hold_at INTEGER,                      -- when the object accepted the hold
  snapshot_key TEXT,                    -- R2 key of the verified pre-restore snapshot
  snapshot_checksum TEXT,
  undo_bookmark TEXT,                   -- saved before the object restarts
  marker TEXT,                          -- written into the object before a restart; gone afterwards = storage rolled back
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  released_at INTEGER
);
CREATE UNIQUE INDEX tenant_restores_open ON tenant_restores(tenant_id) WHERE state != 'released';
