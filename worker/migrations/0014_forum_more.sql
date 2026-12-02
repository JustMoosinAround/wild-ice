-- Forum, Mountain Project style: topics can be tied to a lake; members flag posts for the owner.
ALTER TABLE forum_threads ADD COLUMN lake_id TEXT;
CREATE INDEX forum_threads_lake ON forum_threads (lake_id, hidden);
CREATE TABLE forum_flags (
  target_id TEXT NOT NULL,   -- a topic or a reply
  friend_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (target_id, friend_id)
);
-- old Talk categories to the new sections
UPDATE forum_threads SET cat = 'help' WHERE cat NOT IN ('conditions','gear','trips','spots','forsale','general','help');
