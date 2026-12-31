-- TASK-880 (DEC-392): the REST API and MCP of a gerai are off until Super Admin turns them on. Adds one column.
ALTER TABLE tenants ADD COLUMN api_enabled INTEGER NOT NULL DEFAULT 0 CHECK (api_enabled IN (0,1));
