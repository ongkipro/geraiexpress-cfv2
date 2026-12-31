-- TASK-867 (DEC-379): what the gerai's account gets on a courier's flat rate, in rupiah for 1 kg. Mengantar declares 0 %
-- there and takes a fixed amount off, so it is kept apart from `observed_bps`. NULL = no flat rate seen. Adds only.
ALTER TABLE tenant_discount_rules ADD COLUMN flat_discount_idr INTEGER CHECK (flat_discount_idr IS NULL OR flat_discount_idr >= 0);
-- Does Mengantar offer the service from the gerai's pickup point? 0 = refused on every test route. NULL = not known yet.
ALTER TABLE tenant_discount_rules ADD COLUMN is_offered INTEGER CHECK (is_offered IN (0,1));
