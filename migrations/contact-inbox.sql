-- Support mail, separate from student, record, and subscription tables.
CREATE TABLE IF NOT EXISTS docs_contact_inbox (
 id TEXT PRIMARY KEY NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('suggestion','problem','question','subscription')),
 subject TEXT NOT NULL,
 body TEXT NOT NULL,
 reply_email TEXT NOT NULL,
 source TEXT NOT NULL CHECK(source IN ('guest','account')),
 sender_key TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 read_at INTEGER,
 archived_at INTEGER
);
CREATE INDEX IF NOT EXISTS docs_contact_sender_rate ON docs_contact_inbox(sender_key,created_at);
CREATE INDEX IF NOT EXISTS docs_contact_guest_rate ON docs_contact_inbox(source,created_at);
CREATE INDEX IF NOT EXISTS docs_contact_list ON docs_contact_inbox(archived_at,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS docs_contact_unread ON docs_contact_inbox(created_at) WHERE read_at IS NULL AND archived_at IS NULL;
