-- TASK-906 (DEC-411): buttons and pages of the gerai workspace that failed, counted per WIB day for `Pengawasan`. Names
-- of actions and codes only: never what was typed, never a message, INV or user.
CREATE TABLE action_failures (
  day TEXT NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  action TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('rusak','layanan','ditolak')),
  code TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (day, tenant_id, action, kind, code)
);
