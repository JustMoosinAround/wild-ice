-- Replies under Home feed posts: a trip report, a featured photo or a lake comment.
-- target is "report:<reports.id>", "photo:<photos.public_id>" or "comment:<comments.id>".
-- Members only; the owner can hide one.
CREATE TABLE replies (
  id TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX replies_target ON replies(target, hidden, created_at);
CREATE INDEX replies_friend ON replies(friend_id, created_at);
