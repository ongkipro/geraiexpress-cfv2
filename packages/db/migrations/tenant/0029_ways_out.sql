-- Three local choices of a person that Mengantar has no field for (DESK-09, DESK-14, TIKET-12). NULL = never made.
-- `Tidak Perlu Dibalas`: the time of the answer that needs no reply. A newer answer brings the ticket back.
ALTER TABLE mengantar_tickets ADD COLUMN handled_at INTEGER;
-- `Diterima di Alamat Retur Lain`: when the owner took a finished return off the Meja Retur list.
ALTER TABLE shipments ADD COLUMN return_closed_elsewhere_at INTEGER;
-- `Paket Masih di Gerai`: the line stays on the signed Surat Jalan, and the INV may enter one other manifest.
ALTER TABLE pickup_batch_items ADD COLUMN undone_at INTEGER;
DROP INDEX pickup_batch_items_slug;
CREATE UNIQUE INDEX pickup_batch_items_slug ON pickup_batch_items(slug) WHERE undone_at IS NULL;
