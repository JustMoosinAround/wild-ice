-- Uploaded GPS tracks, kept whole (owner's choice), aggregated into the public heatmap
-- (approaches included: they show where a lake is reached from). ice: the on-ice runs.
CREATE TABLE tracks (
  report_id TEXT PRIMARY KEY,
  friend_id TEXT NOT NULL,
  lake_id TEXT NOT NULL,
  day TEXT NOT NULL,
  pts TEXT NOT NULL,      -- JSON [[lat, lon, unix s], ...], at most 2000
  ice TEXT NOT NULL,      -- JSON [[first, last], ...]
  created_at TEXT NOT NULL
);
CREATE INDEX tracks_friend ON tracks (friend_id);
