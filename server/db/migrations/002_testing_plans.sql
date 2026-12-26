-- Stores each generated testing plan with the exact inputs, so predicted vs actual can be compared later (Phase 7).
CREATE TABLE testing_plans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  inputs     TEXT NOT NULL,   -- JSON: engine inputs actually used
  plan       TEXT NOT NULL,   -- JSON: full engine output (the original recommendation)
  feasible   INTEGER NOT NULL CHECK (feasible IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_testing_plans_product ON testing_plans(product_id);
