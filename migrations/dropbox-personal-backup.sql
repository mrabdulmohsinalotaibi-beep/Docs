-- One encrypted OAuth credential per Docs account; no student data in these tables.
CREATE TABLE IF NOT EXISTS docs_dropbox_links (
 user_id TEXT PRIMARY KEY,
 dropbox_account_id TEXT NOT NULL UNIQUE,
 refresh_sealed TEXT NOT NULL,
 link_id TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS docs_dropbox_pending (
 user_id TEXT PRIMARY KEY,
 state_hash TEXT NOT NULL UNIQUE,
 verifier_sealed TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
