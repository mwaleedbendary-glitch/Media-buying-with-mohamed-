-- Phase 2: market intelligence. Everything is user-entered or imported from a configured provider; each row records its source.
CREATE TABLE research_profiles (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  data       TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE research_competitors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'direct' CHECK (kind IN ('direct','indirect')),
  website TEXT, facebook TEXT, instagram TEXT, tiktok TEXT,
  price REAL CHECK (price IS NULL OR price >= 0),
  offers TEXT, promotions TEXT, positioning TEXT, target_audience TEXT, strategy TEXT,
  angles TEXT, formats TEXT, strengths TEXT, weaknesses TEXT, advantages TEXT,
  source TEXT, notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_rc_project ON research_competitors(project_id);
CREATE TABLE research_ads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  competitor_id INTEGER REFERENCES research_competitors(id) ON DELETE SET NULL,
  advertiser TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'meta', format TEXT,
  hook TEXT, angle TEXT, offer TEXT, cta TEXT, start_date TEXT, landing_page TEXT, ad_link TEXT, observations TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ad_library')),
  external_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (project_id, external_id)
);
CREATE INDEX idx_ra_project ON research_ads(project_id);
CREATE TABLE research_keywords (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  keyword TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'product' CHECK (category IN ('product','commercial','buying_intent','problem','long_tail','competitor','trending')),
  volume REAL CHECK (volume IS NULL OR volume >= 0),
  competition TEXT, cpc REAL CHECK (cpc IS NULL OR cpc >= 0), intent TEXT,
  source TEXT NOT NULL,                -- required: where the figures came from
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_rk_project ON research_keywords(project_id);
