-- FACTS-11: non-blocking help-centre weight limits per courier service (Mengantar help articles 5387484 and 5502313,
-- read 2026-12-25). Hard Public API limits in `max_weight_gram` stay unchanged and keep blocking; a service without a
-- published maximum in those articles stays NULL and shows no advisory note.
ALTER TABLE courier_service_catalog ADD COLUMN advisory_max_weight_gram INTEGER CHECK (advisory_max_weight_gram IS NULL OR advisory_max_weight_gram > 0);

-- Article 5387484 (read 2026-12-25): regular maximums.
UPDATE courier_service_catalog SET advisory_max_weight_gram = 50000 WHERE service_code IN ('JNE', 'SiCepat', 'Sap', 'iDexpress', 'JT', 'pos', 'spx');
UPDATE courier_service_catalog SET advisory_max_weight_gram = 100000 WHERE service_code = 'lion';
UPDATE courier_service_catalog SET advisory_max_weight_gram = 30000 WHERE service_code = 'anteraja';

-- Article 5502313 (read 2026-12-25): cargo maximums (SAP Cargo publishes minimums only, so it stays NULL).
UPDATE courier_service_catalog SET advisory_max_weight_gram = 30000 WHERE service_code = 'JNECargo';
UPDATE courier_service_catalog SET advisory_max_weight_gram = 50000 WHERE service_code = 'SiCepatCargo';
UPDATE courier_service_catalog SET advisory_max_weight_gram = 70000 WHERE service_code = 'iDexpressCargo';
