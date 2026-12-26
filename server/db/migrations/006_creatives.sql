CREATE TABLE creatives (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'static_image' CHECK (type IN
    ('ugc','product_demo','problem_solution','testimonial','unboxing','lifestyle','before_after','offer_based','static_image','video_ad','founder_led')),
  media_kind  TEXT NOT NULL DEFAULT 'link' CHECK (media_kind IN ('image','video','link')),
  external_url TEXT,
  file_path   TEXT,                    -- relative to DATA_DIR/uploads
  file_mime   TEXT,
  linked_ad_name TEXT,                 -- matches ads.name in this project to pull real performance
  hook TEXT, first_three_seconds TEXT, angle TEXT, main_message TEXT, visual_style TEXT,
  product_presentation TEXT, offer TEXT, cta TEXT, audience_relevance TEXT,
  funnel_stage TEXT CHECK (funnel_stage IS NULL OR funnel_stage IN ('tof','mof','bof')),
  notes TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_creatives_project ON creatives(project_id);
