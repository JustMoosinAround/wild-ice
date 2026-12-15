-- A short video (sizzle reel) on a trip report: the public id of an MP4 kept in Workers KV
-- under video:<id>. Added by the owner (wrangler), shown on the trip card. NULL when none.
ALTER TABLE reports ADD COLUMN video TEXT;
