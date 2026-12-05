-- One row per field log page read (photo -> Workers AI), for the 20-a-day limit.
-- Keeps no image and no result.
CREATE TABLE page_reads (friend_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX page_reads_friend ON page_reads (friend_id, created_at);
