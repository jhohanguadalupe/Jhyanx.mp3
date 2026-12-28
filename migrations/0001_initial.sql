CREATE TABLE IF NOT EXISTS listening_sessions (
  google_sub TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('youtube', 'local')),
  session_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (google_sub, source, session_id)
);

CREATE TABLE IF NOT EXISTS sync_accounts (
  google_sub TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS listening_sessions_account_source_started
  ON listening_sessions (google_sub, source, started_at);

CREATE TABLE IF NOT EXISTS youtube_preferences (
  google_sub TEXT PRIMARY KEY,
  updated_at INTEGER NOT NULL,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_preferences (
  google_sub TEXT PRIMARY KEY,
  updated_at INTEGER NOT NULL,
  payload TEXT NOT NULL
);
