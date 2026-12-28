CREATE TABLE IF NOT EXISTS tv_pair_sessions (
  pair_id TEXT PRIMARY KEY,
  secret TEXT NOT NULL,
  sealed_refresh_token TEXT,
  access_token TEXT,
  expires_in INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS tv_pair_sessions_expires_at
  ON tv_pair_sessions (expires_at);
