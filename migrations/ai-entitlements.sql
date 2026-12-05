-- Additive: no joins with records, students, or document tables.
CREATE TABLE IF NOT EXISTS docs_ai_access (
 user_id TEXT PRIMARY KEY NOT NULL,
 trial_used INTEGER NOT NULL DEFAULT 0 CHECK(trial_used BETWEEN 0 AND 10),
 plan_state TEXT NOT NULL DEFAULT 'free' CHECK(plan_state IN ('free','plus','frozen','cancelled')),
 expires_at INTEGER NOT NULL DEFAULT 0,
 frozen_ms INTEGER NOT NULL DEFAULT 0,
 plan_version TEXT NOT NULL DEFAULT '',
 lease_id TEXT NOT NULL DEFAULT '',
 lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS docs_ai_admin_audit (
 operation_id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 action TEXT NOT NULL,
 changed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS docs_ai_admin_audit_user ON docs_ai_admin_audit(user_id, changed_at DESC);
