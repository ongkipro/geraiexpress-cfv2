-- Mengantar tickets & claims mirror (TASK-745, DEC-275, spec 04 §4.2). Ticket headers only: the conversation and its
-- attachment links are read live on open and never stored. Times are ms since epoch; NULL stays NULL.
CREATE TABLE IF NOT EXISTS mengantar_tickets (
  ticket_id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('order','rts','damaged')),
  courier TEXT,
  tracking_id TEXT,
  order_id TEXT,
  -- INV whose awb_number = tracking_id, resolved at upsert; NULL for an order GeraiExpress did not create.
  shipment_slug TEXT,
  category TEXT,
  priority TEXT,
  status TEXT NOT NULL,
  claim_result TEXT,
  -- Mengantar `claimAmount` in integer rupiah; NULL (not 0) when Mengantar gives none. Owner-only on the wire.
  claim_amount_idr INTEGER,
  priority_progress TEXT,
  is_prioritized INTEGER NOT NULL DEFAULT 0 CHECK (is_prioritized IN (0,1)),
  is_force_closed INTEGER NOT NULL DEFAULT 0 CHECK (is_force_closed IN (0,1)),
  is_past_deadline INTEGER NOT NULL DEFAULT 0 CHECK (is_past_deadline IN (0,1)),
  last_reply_from TEXT,
  last_reply_at INTEGER,
  created_at INTEGER,
  updated_at INTEGER NOT NULL,
  -- Last time a member opened the ticket (drives the unread dot against last_reply_at).
  seen_at INTEGER,
  mirrored_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mengantar_tickets_status_updated ON mengantar_tickets (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS mengantar_tickets_slug ON mengantar_tickets (shipment_slug);

-- One row: the incremental `GET /ticket` walk. `last_sync_at` is the last walk attempt (the 5-minute gate), `last_ok_at`
-- the last walk that finished without an upstream error. `mark` is the `updatedFrom` of the current walk (ms);
-- `cursor` a paused walk (same filters); `walk_max` the newest `updatedAt` read by that walk, which becomes `mark`
-- when the walk reaches its last page. `first_walk_done` turns 1 when the first (90-day) walk reached its last page:
-- only after that does a ticket first seen as `Replied` raise a notification (no burst from the backfill).
CREATE TABLE IF NOT EXISTS ticket_sync (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_sync_at INTEGER,
  last_ok_at INTEGER,
  mark INTEGER,
  cursor TEXT,
  walk_max INTEGER,
  first_walk_done INTEGER NOT NULL DEFAULT 0 CHECK (first_walk_done IN (0,1)),
  state TEXT NOT NULL DEFAULT 'ok' CHECK (state IN ('ok','key_missing','forbidden','failed'))
);
INSERT OR IGNORE INTO ticket_sync (id) VALUES (1);
