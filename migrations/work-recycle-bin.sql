-- Reversible, scoped to one original in the signed-in account.
CREATE TABLE IF NOT EXISTS docs_work_trash (
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('a4','guidance')),
  record_type TEXT NOT NULL,
  record_id TEXT NOT NULL,
  title TEXT,
  trashed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id,scope,record_type,record_id)
);
