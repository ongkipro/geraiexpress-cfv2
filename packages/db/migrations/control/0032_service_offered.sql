-- TASK-867 (DEC-379): does Mengantar offer the service from the gerai's pickup point? 0 = refused on every test route,
-- NULL = not known yet. Adds one column.
ALTER TABLE tenant_discount_rules ADD COLUMN is_offered INTEGER CHECK (is_offered IN (0,1));
-- A rule nobody set by hand follows the gerai's Mengantar account (`updated_by = 'system'`). `Tarik dari Mengantar` used to
-- sign its rows with the admin, so rows that equal the account today join the rules that follow it. No rate changes here.
UPDATE tenant_discount_rules SET updated_by = 'system' WHERE verification_state = 'sesuai' AND assigned_bps = observed_bps;
-- A new gerai starts at 20 %, what a regular Mengantar account gets; the ceiling (25 %) stays for requests. A band set by
-- hand and a courier whose ceiling is lower (Pos 10 %) keep theirs. Rules of running gerai are not touched.
UPDATE platform_pricing_policy SET default_discount_bps = 2000 WHERE id = 1 AND default_discount_bps = 2500 AND min_discount_bps <= 2000;
UPDATE courier_discount_policy SET default_discount_bps = 2000
WHERE default_discount_bps = 2500 AND max_discount_bps = 2500 AND min_discount_bps <= 2000 AND (SELECT default_discount_bps FROM platform_pricing_policy WHERE id = 1) = 2000;
