-- Phase 4: advertising entities and daily metrics (ad-level grain; higher levels are aggregated on read).
CREATE TABLE imports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source      TEXT NOT NULL CHECK (source IN ('csv','meta')),
  filename    TEXT,
  rows_ok     INTEGER NOT NULL DEFAULT 0,
  rows_failed INTEGER NOT NULL DEFAULT 0,
  errors      TEXT NOT NULL DEFAULT '[]',   -- JSON: first 50 row errors
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_imports_project ON imports(project_id);

CREATE TABLE campaigns (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  UNIQUE (project_id, name)
);
CREATE TABLE ad_sets (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  UNIQUE (campaign_id, name)
);
CREATE TABLE ads (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  ad_set_id INTEGER NOT NULL REFERENCES ad_sets(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  UNIQUE (ad_set_id, name)
);

-- One row per ad per day. Re-importing the same ad/day replaces it (latest import wins).
CREATE TABLE metrics_daily (
  ad_id       INTEGER NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  import_id   INTEGER NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  spend       REAL NOT NULL DEFAULT 0 CHECK (spend >= 0),
  impressions REAL NOT NULL DEFAULT 0,
  reach       REAL NOT NULL DEFAULT 0,
  clicks      REAL NOT NULL DEFAULT 0,
  lpv         REAL NOT NULL DEFAULT 0,
  vc          REAL NOT NULL DEFAULT 0,
  atc         REAL NOT NULL DEFAULT 0,
  ic          REAL NOT NULL DEFAULT 0,
  purchases   REAL NOT NULL DEFAULT 0,
  revenue     REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (ad_id, date)
);
CREATE INDEX idx_metrics_date ON metrics_daily(date);
CREATE INDEX idx_metrics_import ON metrics_daily(import_id);
