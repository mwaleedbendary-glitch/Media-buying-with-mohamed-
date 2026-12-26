-- Phase 1: foundation. Later phases add campaigns, metrics, plans, etc. as new migrations.

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  locale        TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ar')),
  theme         TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE clients (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  brand_name          TEXT,
  industry            TEXT,
  website             TEXT,
  facebook_page       TEXT,
  instagram_account   TEXT,
  tiktok_account      TEXT,
  target_country      TEXT,
  target_market       TEXT,
  currency            TEXT NOT NULL DEFAULT 'USD',
  business_model      TEXT,
  platforms           TEXT NOT NULL DEFAULT '[]',   -- JSON array
  monthly_budget      REAL NOT NULL DEFAULT 0 CHECK (monthly_budget >= 0),
  daily_budget_limit  REAL NOT NULL DEFAULT 0 CHECK (daily_budget_limit >= 0),
  objectives          TEXT NOT NULL DEFAULT '[]',   -- JSON array
  previous_experience TEXT,
  is_demo             INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_clients_user ON clients(user_id);

CREATE TABLE projects (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id                INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name                     TEXT NOT NULL,
  status                   TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planning','active','paused','archived')),
  -- campaign settings
  campaign_platform        TEXT,
  campaign_objective       TEXT,
  conversion_event         TEXT,
  attribution_setting      TEXT,
  pixel_status             TEXT NOT NULL DEFAULT 'unknown' CHECK (pixel_status IN ('unknown','not_installed','installed','verified')),
  capi_status              TEXT NOT NULL DEFAULT 'unknown' CHECK (capi_status IN ('unknown','not_installed','installed','verified')),
  tracking_status          TEXT NOT NULL DEFAULT 'unknown' CHECK (tracking_status IN ('unknown','broken','partial','working')),
  start_date               TEXT,
  end_date                 TEXT,
  -- historical business performance (all optional; NULL = unknown)
  historical_revenue       REAL,
  historical_ad_spend      REAL,
  previous_cpa             REAL,
  previous_roas            REAL,
  previous_conversion_rate REAL CHECK (previous_conversion_rate IS NULL OR (previous_conversion_rate BETWEEN 0 AND 1)),
  is_demo                  INTEGER NOT NULL DEFAULT 0,
  created_at               TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at               TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_projects_client ON projects(client_id);

CREATE TABLE products (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id              INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name                    TEXT NOT NULL,
  category                TEXT,
  description             TEXT,
  image_urls              TEXT NOT NULL DEFAULT '[]',   -- JSON array
  variations              TEXT NOT NULL DEFAULT '[]',   -- JSON array
  landing_page_url        TEXT,
  stock                   INTEGER CHECK (stock IS NULL OR stock >= 0),
  -- price and cost structure
  price                   REAL NOT NULL CHECK (price > 0),
  product_cost            REAL NOT NULL DEFAULT 0 CHECK (product_cost >= 0),
  shipping_cost           REAL NOT NULL DEFAULT 0 CHECK (shipping_cost >= 0),
  return_shipping_cost    REAL CHECK (return_shipping_cost IS NULL OR return_shipping_cost >= 0),
  packaging_cost          REAL NOT NULL DEFAULT 0 CHECK (packaging_cost >= 0),
  payment_fee_pct         REAL NOT NULL DEFAULT 0 CHECK (payment_fee_pct BETWEEN 0 AND 1),
  payment_fee_fixed       REAL NOT NULL DEFAULT 0 CHECK (payment_fee_fixed >= 0),
  other_costs             REAL NOT NULL DEFAULT 0 CHECK (other_costs >= 0),
  aov                     REAL CHECK (aov IS NULL OR aov >= 0),
  avg_delivered_order_value REAL CHECK (avg_delivered_order_value IS NULL OR avg_delivered_order_value >= 0),
  -- funnel rates (fractions). cancellation rate = 1 - confirmation_rate (derived, not stored)
  confirmation_rate       REAL NOT NULL DEFAULT 1 CHECK (confirmation_rate BETWEEN 0 AND 1),
  delivery_rate           REAL NOT NULL DEFAULT 1 CHECK (delivery_rate BETWEEN 0 AND 1),
  return_rate             REAL CHECK (return_rate IS NULL OR (return_rate BETWEEN 0 AND 1)),
  returned_product_recovery_rate REAL NOT NULL DEFAULT 1 CHECK (returned_product_recovery_rate BETWEEN 0 AND 1),
  desired_margin          REAL NOT NULL DEFAULT 0 CHECK (desired_margin BETWEEN 0 AND 0.99),
  is_demo                 INTEGER NOT NULL DEFAULT 0,
  created_at              TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at              TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_products_project ON products(project_id);
