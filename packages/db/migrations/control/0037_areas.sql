-- TASK-907 (DEC-412): our own copy of Mengantar's areas (kelurahan, kecamatan, kota, province, kode pos and the id a price
-- and a parcel need), so a search never waits for Mengantar. `kec` is the official kecamatan a row was read for.
CREATE TABLE areas (
  kec TEXT NOT NULL,
  id TEXT NOT NULL,
  kelurahan TEXT,
  kecamatan TEXT,
  city TEXT,
  province TEXT,
  zip TEXT,
  word TEXT NOT NULL,
  PRIMARY KEY (kec, id)
);
CREATE INDEX areas_word ON areas(word);
CREATE INDEX areas_zip ON areas(zip);
-- When each kecamatan was last read. `whole` = Mengantar had rows for it and did not cut them off. The row `*` exists
-- once every one of them has been read.
CREATE TABLE area_sync (
  kec TEXT PRIMARY KEY,
  read_at INTEGER NOT NULL,
  whole INTEGER NOT NULL
);
