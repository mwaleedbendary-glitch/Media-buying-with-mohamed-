-- Phase 5: scaling plans are stored with their inputs so Phase 7 can compare predicted vs actual.
CREATE TABLE scaling_plans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  inputs     TEXT NOT NULL,
  plan       TEXT NOT NULL,
  has_winners INTEGER NOT NULL CHECK (has_winners IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_scaling_plans_project ON scaling_plans(project_id);
