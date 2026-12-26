-- Phase 7: alert settings, alert dismissals, decision log (recommendation vs outcome).
CREATE TABLE alert_settings (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  settings   TEXT NOT NULL DEFAULT '{}'   -- JSON overrides of DEFAULT_ALERT_SETTINGS
);
CREATE TABLE alert_dismissals (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  alert_key  TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (project_id, alert_key)
);
CREATE TABLE decisions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  product_id  INTEGER REFERENCES products(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('testing_plan','creative_tested','budget_change','scaling_decision','optimization','campaign_result','other')),
  title       TEXT NOT NULL,
  recommendation TEXT,                 -- the original recommendation, verbatim
  predicted   TEXT,                    -- JSON {metric, value, unit?}
  actual      TEXT,                    -- JSON {metric, value}
  outcome_note TEXT,
  source      TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','auto')),
  source_ref  TEXT,                    -- e.g. testing_plan:12
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  actual_recorded_at TEXT
);
CREATE INDEX idx_decisions_project ON decisions(project_id);
