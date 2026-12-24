-- Retention (spec 05 §2 Cleanup): the daily cleanup deletes a device 12 months after its last use, so the last use is
-- stored. When existing devices were last used is unknown: they count from the day this migration runs. Expand-only:
-- the column is nullable, and a row written by an older Worker keeps NULL (the cleanup then uses `first_seen_at`).
ALTER TABLE known_devices ADD COLUMN last_seen_at INTEGER;
UPDATE known_devices SET last_seen_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000;
