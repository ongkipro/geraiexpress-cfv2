-- TASK-896 (DEC-404): what `geraiexpress.com/gerai-terdekat` shows of a gerai that asked to be listed. A copy, never the
-- source: the switch, the name and the address live in the gerai's own object. Not listed = every public column is NULL.
CREATE TABLE gerai_directory (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  listed INTEGER NOT NULL DEFAULT 0 CHECK (listed IN (0,1)),
  name TEXT,
  street TEXT,
  district TEXT,
  city TEXT,
  latitude REAL,
  longitude REAL,
  updated_at INTEGER NOT NULL
);
