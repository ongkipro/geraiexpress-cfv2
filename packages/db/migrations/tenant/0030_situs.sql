-- TASK-876 (DEC-387): what the owner sets for Situs Gerai, its photos, and the booking rules of `Kirim dari Rumah`.
CREATE TABLE situs_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  tenant_id TEXT NOT NULL,
  config_json TEXT NOT NULL CHECK (json_valid(config_json)),
  updated_at INTEGER NOT NULL
);

-- `phone_hash` ties a booking to its number after the personal data is gone; `known` = the gerai shipped for it before.
ALTER TABLE minisite_drafts ADD COLUMN phone_hash TEXT;
ALTER TABLE minisite_drafts ADD COLUMN known INTEGER NOT NULL DEFAULT 0;
CREATE INDEX minisite_drafts_phone ON minisite_drafts(phone_hash);

-- Numbers whose bookings lapsed or were marked as spam. Never the number itself: a keyed hash and its last four digits.
CREATE TABLE booking_numbers (
  phone_hash TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  last4 TEXT NOT NULL,
  missed INTEGER NOT NULL DEFAULT 0,
  missed_since INTEGER,
  blocked_until INTEGER,
  blocked_by TEXT,
  updated_at INTEGER NOT NULL
);

-- `media_objects.purpose` gains 'photo' (rebuilt as in 0024: same columns, a superset check, rows and ids kept).
CREATE TABLE media_objects_v30 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK (purpose IN ('logo','qris','evidence','return_photo','claim','signature','photo')),
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  uploaded_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
INSERT INTO media_objects_v30 (id, tenant_id, r2_key, purpose, content_type, size_bytes, uploaded_by, created_at)
  SELECT id, tenant_id, r2_key, purpose, content_type, size_bytes, uploaded_by, created_at FROM media_objects;
DROP TABLE media_objects;
ALTER TABLE media_objects_v30 RENAME TO media_objects;
