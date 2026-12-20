-- The Municipality's status for the places it maintains (rinks, the oval, the forest trail,
-- maintained lakes), pasted in by the owner from the Muni's winter maintenance page.
CREATE TABLE muni_status (
  place_id TEXT PRIMARY KEY,
  condition TEXT,            -- the Muni's own words
  depth_in REAL,             -- measured ice depth, lakes only
  muni_day TEXT NOT NULL,    -- the page's "Updated" date, YYYY-MM-DD
  source TEXT NOT NULL CHECK (source IN ('muni', 'owner')),
  facts TEXT,                -- owner's facts line (hours, lights...), overrides the site file
  updated_at TEXT NOT NULL
);
