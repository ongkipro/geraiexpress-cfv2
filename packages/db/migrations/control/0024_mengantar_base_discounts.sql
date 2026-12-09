-- TASK-739: Mengantar's base (regular-seller) discount per service, read daily from the keyless public estimate
-- (`GET /api/order/allEstimatePublic`) over a few fixed routes. Reference only: it never changes a gerai rule or the
-- partner default (Super Admin decides, DEC-258). min/max span the routes (some couriers differ per route).
CREATE TABLE mengantar_base_discounts (
  service_code TEXT PRIMARY KEY,
  min_bps INTEGER NOT NULL,
  max_bps INTEGER NOT NULL,
  label TEXT,                       -- provider wording of the widest route, e.g. "20+5"
  prev_min_bps INTEGER,             -- values before the last change (NULL until one happens)
  prev_max_bps INTEGER,
  changed_at INTEGER,               -- last time min/max moved
  observed_at INTEGER NOT NULL
);
