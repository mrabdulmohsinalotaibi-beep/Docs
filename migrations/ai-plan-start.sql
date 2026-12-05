-- Apply once after checking PRAGMA table_info(docs_ai_access) on DOCS_DB.
ALTER TABLE docs_ai_access ADD COLUMN plan_start_at INTEGER NOT NULL DEFAULT 0;
