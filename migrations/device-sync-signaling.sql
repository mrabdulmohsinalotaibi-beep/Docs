-- Temporary authenticated WebRTC discovery only. No document text, attachments, or backups.
CREATE TABLE IF NOT EXISTS docs_sync_presence (
 account_hash TEXT NOT NULL,
 device TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 PRIMARY KEY (account_hash, device)
);
CREATE INDEX IF NOT EXISTS docs_sync_presence_account_expiry ON docs_sync_presence(account_hash, expires_at);
CREATE INDEX IF NOT EXISTS docs_sync_presence_expiry ON docs_sync_presence(expires_at);
CREATE TABLE IF NOT EXISTS docs_sync_signals (
 account_hash TEXT NOT NULL,
 target TEXT NOT NULL,
 sender TEXT NOT NULL,
 kind TEXT NOT NULL CHECK (kind IN ('offer','answer')),
 signal_id TEXT NOT NULL,
 reply_to TEXT NOT NULL DEFAULT '',
 sdp TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 PRIMARY KEY(account_hash,target,sender,kind)
);
CREATE INDEX IF NOT EXISTS docs_sync_signals_inbox ON docs_sync_signals(account_hash, target, expires_at);
CREATE INDEX IF NOT EXISTS docs_sync_signals_expiry ON docs_sync_signals(expires_at);
