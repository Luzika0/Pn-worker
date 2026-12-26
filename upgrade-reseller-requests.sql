-- Apply once after upgrade-resellers.sql. Safe to reapply.
CREATE TABLE IF NOT EXISTS reseller_applications (
 owner TEXT PRIMARY KEY REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 request_id TEXT NOT NULL UNIQUE,
 requested_at INTEGER NOT NULL,
 declined_at INTEGER
);
CREATE INDEX IF NOT EXISTS reseller_inbox ON reseller_applications(declined_at,requested_at);
-- Both direct enrollment and application approval resolve the outstanding request.
CREATE TRIGGER IF NOT EXISTS reseller_enrolled AFTER INSERT ON portal_resellers BEGIN
 DELETE FROM reseller_applications WHERE owner=NEW.owner;
END;
