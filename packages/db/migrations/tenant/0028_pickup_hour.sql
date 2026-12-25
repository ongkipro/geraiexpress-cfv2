-- Jam jemput utama (TARIF-06): the hour (WIB) the gerai prefers for a scheduled pickup. NULL = the earliest slot.
ALTER TABLE tenant_settings ADD COLUMN pickup_hour INTEGER CHECK (pickup_hour IS NULL OR pickup_hour BETWEEN 10 AND 18);
