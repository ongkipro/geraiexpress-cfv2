-- TASK-867 (DEC-379): does Mengantar offer the service from the gerai's pickup point? 0 = refused on every test route,
-- NULL = not known yet. Adds one column.
ALTER TABLE tenant_discount_rules ADD COLUMN is_offered INTEGER CHECK (is_offered IN (0,1));
-- A rule nobody set by hand follows the gerai's Mengantar account (`updated_by = 'system'`). `Tarik dari Mengantar` used to
-- sign its rows with the admin, so rows that equal the account today join the rules that follow it. No rate changes here.
UPDATE tenant_discount_rules SET updated_by = 'system' WHERE verification_state = 'sesuai' AND assigned_bps = observed_bps;
