-- Talk: a members' discussion board (threads in categories, flat replies, upvotes).
CREATE TABLE forum_threads (
  id TEXT PRIMARY KEY,
  cat TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_at TEXT NOT NULL,     -- newest reply (or created_at): the Active sort
  replies INTEGER NOT NULL DEFAULT 0,
  votes INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX forum_threads_last ON forum_threads (hidden, last_at);
CREATE TABLE forum_posts (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  body TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  votes INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX forum_posts_thread ON forum_posts (thread_id, created_at);
CREATE TABLE forum_votes (
  target_id TEXT NOT NULL,   -- a thread or a reply
  friend_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (target_id, friend_id)
);
