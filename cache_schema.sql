-- SQLite schema for ClickToClassify

CREATE TABLE IF NOT EXISTS cache (
  linkedin_hash TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  last_updated TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nonce_store (
  nonce TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  rowID TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  cacheHit INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL
);

-- Optional index for time-range queries
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log (timestamp);


