-- Phase 6: per-user integration credentials (tokens encrypted at rest), project links and sync logs.
CREATE TABLE integrations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider    TEXT NOT NULL CHECK (provider IN ('meta')),
  external_user_id TEXT,
  external_name TEXT,
  token_enc   TEXT NOT NULL,           -- AES-256-GCM: iv.tag.ciphertext (base64)
  expires_at  TEXT,
  scopes      TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, provider)
);
CREATE TABLE project_meta_links (
  project_id    INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  ad_account_id TEXT NOT NULL,
  ad_account_name TEXT,
  account_currency TEXT,
  campaign_ids  TEXT NOT NULL DEFAULT '[]',   -- JSON; empty = all campaigns
  auto_sync     INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT
);
CREATE TABLE sync_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source      TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('running','success','failed','rate_limited')),
  rows        INTEGER NOT NULL DEFAULT 0,
  message     TEXT,
  date_from   TEXT, date_to TEXT,
  started_at  TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX idx_sync_logs_project ON sync_logs(project_id);
