-- Owner edits on catalog lakes: a new name, a chosen cover photo, or hidden from everyone.
CREATE TABLE lake_edits (
  lake_id TEXT PRIMARY KEY,
  name TEXT,
  cover TEXT,          -- a featured photo's public_id
  hidden INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
